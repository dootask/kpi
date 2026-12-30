package repo

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

type CreateConsumableOperationPayload struct {
	Type          string
	Description   string
	Actor         string
	Status        string
	QuantityDelta int
	ReservedDelta int
	Metadata      map[string]any
}

type ConsumableOperationAuditQuery struct {
	Types        []string
	Statuses     []string
	ConsumableID string
	Keeper       string
	Actor        string
	Keyword      string
	DateFrom     string
	DateTo       string
	Page         int
	PageSize     int
	All          bool
}

type ConsumableOperationAuditResult struct {
	Items    []model.ConsumableOperationAuditEntry `json:"items"`
	Total    int                                   `json:"total"`
	Page     int                                   `json:"page"`
	PageSize int                                   `json:"pageSize"`
	Summary  model.ConsumableOperationAuditSummary `json:"summary"`
}

func scanConsumableOp(scanner interface{ Scan(dest ...any) error }) (*model.ConsumableOperation, error) {
	var op model.ConsumableOperation
	var desc, meta sql.NullString
	if err := scanner.Scan(&op.ID, &op.ConsumableID, &op.Type, &desc, &op.Actor, &op.Status, &op.QuantityDelta, &op.ReservedDelta, &meta, &op.CreatedAt); err != nil {
		return nil, err
	}
	op.Description = desc.String
	op.Metadata = parseJSONMap(meta)
	return &op, nil
}

func resolveConsumableStatus(currentStatus string, quantity, reserved, safetyStock int) string {
	if currentStatus == "archived" {
		return "archived"
	}
	if quantity <= 0 {
		return "out-of-stock"
	}
	if reserved >= quantity {
		return "reserved"
	}
	if safetyStock > 0 && quantity <= safetyStock {
		return "low-stock"
	}
	return "in-stock"
}

func (s *Store) applyConsumableOpEffects(op *model.ConsumableOperation) error {
	var id, name, status string
	var qty, resQty, safety int
	var keeper sql.NullString
	err := s.DB.QueryRow(
		`SELECT id, name, quantity, reserved_quantity, safety_stock, status, keeper
		 FROM consumables WHERE id = ? AND deleted_at IS NULL`,
		op.ConsumableID,
	).Scan(&id, &name, &qty, &resQty, &safety, &status, &keeper)
	if err == sql.ErrNoRows {
		return fmt.Errorf("Consumable %s not found when applying operation", op.ConsumableID)
	}
	if err != nil {
		return err
	}
	nextQty := qty + op.QuantityDelta
	if nextQty < 0 {
		return errors.New("耗材库存不足，无法完成本次操作")
	}
	nextRes := resQty + op.ReservedDelta
	if nextRes < 0 {
		return errors.New("耗材预留数量不可为负")
	}
	if nextRes > nextQty {
		return errors.New("预留数量不可超过当前库存")
	}
	nextStatus := resolveConsumableStatus(status, nextQty, nextRes, safety)
	if _, err := s.DB.Exec(
		`UPDATE consumables SET quantity = ?, reserved_quantity = ?, status = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`,
		nextQty, nextRes, nextStatus, id,
	); err != nil {
		return err
	}
	alertRes := s.SyncConsumableAlertSnapshot(AlertSnapshot{
		ConsumableID:     id,
		ConsumableName:   name,
		Keeper:           keeper.String,
		Status:           nextStatus,
		Quantity:         nextQty,
		ReservedQuantity: nextRes,
	})
	go s.PropagateConsumableAlertResult(alertRes)
	return nil
}

func (s *Store) ListOperationsForConsumable(consumableID string) ([]model.ConsumableOperation, error) {
	rows, err := s.DB.Query(
		`SELECT id, consumable_id, type, description, actor, status, quantity_delta, reserved_delta, metadata, created_at
		 FROM consumable_operations
		 WHERE consumable_id = ? AND deleted_at IS NULL
		 ORDER BY created_at DESC`,
		consumableID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.ConsumableOperation{}
	for rows.Next() {
		op, err := scanConsumableOp(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *op)
	}
	return out, rows.Err()
}

func (s *Store) GetConsumableOperationByID(opID string) (*model.ConsumableOperation, error) {
	op, err := scanConsumableOp(s.DB.QueryRow(
		`SELECT id, consumable_id, type, description, actor, status, quantity_delta, reserved_delta, metadata, created_at
		 FROM consumable_operations WHERE id = ? AND deleted_at IS NULL`,
		opID,
	))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return op, err
}

func (s *Store) CreateConsumableOperation(consumableID string, payload CreateConsumableOperationPayload) (*model.ConsumableOperation, error) {
	id := "COP-" + strings.ToUpper(shortUUID(8))
	status := payload.Status
	if status == "" {
		status = "done"
	}
	if _, err := s.DB.Exec(
		`INSERT INTO consumable_operations (
		   id, consumable_id, type, description, actor, status, quantity_delta, reserved_delta, metadata, created_at, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, consumableID, payload.Type, payload.Description, payload.Actor, status,
		payload.QuantityDelta, payload.ReservedDelta, marshalJSONNullable(payload.Metadata),
	); err != nil {
		return nil, err
	}
	inserted, err := s.GetConsumableOperationByID(id)
	if err != nil || inserted == nil {
		_, _ = s.DB.Exec(`DELETE FROM consumable_operations WHERE id = ?`, id)
		return nil, err
	}
	if status == "done" {
		if err := s.applyConsumableOpEffects(inserted); err != nil {
			_, _ = s.DB.Exec(`DELETE FROM consumable_operations WHERE id = ?`, id)
			return nil, err
		}
	}
	return inserted, nil
}

func (s *Store) UpdateConsumableOperationStatus(opID, status string) (*model.ConsumableOperation, error) {
	existing, err := s.GetConsumableOperationByID(opID)
	if err != nil || existing == nil {
		return nil, err
	}
	if existing.Status == status {
		return existing, nil
	}
	if existing.Status == "done" && status != "done" {
		return nil, errors.New("已完成的耗材操作无法回退状态")
	}
	if _, err := s.DB.Exec(
		`UPDATE consumable_operations SET status = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`,
		status, opID,
	); err != nil {
		return nil, err
	}
	updated, err := s.GetConsumableOperationByID(opID)
	if err != nil || updated == nil {
		return nil, err
	}
	if existing.Status != "done" && status == "done" {
		if err := s.applyConsumableOpEffects(updated); err != nil {
			_, _ = s.DB.Exec(`UPDATE consumable_operations SET status = ?, updated_at = datetime('now') WHERE id = ?`, existing.Status, opID)
			return nil, err
		}
	}
	return updated, nil
}

func (s *Store) QueryConsumableOperations(query ConsumableOperationAuditQuery) (*ConsumableOperationAuditResult, error) {
	shouldPaginate := !query.All
	page := query.Page
	if page < 1 {
		page = 1
	}
	pageSize := query.PageSize
	if pageSize <= 0 {
		pageSize = 20
	}
	if shouldPaginate && pageSize > 200 {
		pageSize = 200
	}
	offset := (page - 1) * pageSize

	where := []string{"co.deleted_at IS NULL", "c.deleted_at IS NULL"}
	args := []any{}
	if len(query.Types) > 0 {
		lim := query.Types
		if len(lim) > 8 {
			lim = lim[:8]
		}
		ph := make([]string, len(lim))
		for i, t := range lim {
			ph[i] = "?"
			args = append(args, t)
		}
		where = append(where, "co.type IN ("+strings.Join(ph, ", ")+")")
	}
	if len(query.Statuses) > 0 {
		lim := query.Statuses
		if len(lim) > 8 {
			lim = lim[:8]
		}
		ph := make([]string, len(lim))
		for i, st := range lim {
			ph[i] = "?"
			args = append(args, st)
		}
		where = append(where, "co.status IN ("+strings.Join(ph, ", ")+")")
	}
	if query.ConsumableID != "" {
		where = append(where, "co.consumable_id = ?")
		args = append(args, query.ConsumableID)
	}
	if query.Keeper != "" {
		where = append(where, "c.keeper LIKE ?")
		args = append(args, "%"+strings.TrimSpace(query.Keeper)+"%")
	}
	if query.Actor != "" {
		where = append(where, "co.actor LIKE ?")
		args = append(args, "%"+strings.TrimSpace(query.Actor)+"%")
	}
	if query.Keyword != "" {
		like := "%" + strings.TrimSpace(query.Keyword) + "%"
		where = append(where, "(c.name LIKE ? OR co.description LIKE ? OR co.id LIKE ?)")
		args = append(args, like, like, like)
	}
	if query.DateFrom != "" {
		where = append(where, "datetime(co.created_at) >= datetime(?)")
		args = append(args, query.DateFrom)
	}
	if query.DateTo != "" {
		where = append(where, "datetime(co.created_at) <= datetime(?)")
		args = append(args, query.DateTo)
	}

	baseFrom := `FROM consumable_operations co JOIN consumables c ON c.id = co.consumable_id WHERE ` + strings.Join(where, " AND ")

	var total int
	if err := s.DB.QueryRow("SELECT COUNT(1) "+baseFrom, args...).Scan(&total); err != nil {
		return nil, err
	}

	var sumTotal int
	var sumPend, sumIn, sumOut, sumNet sql.NullInt64
	_ = s.DB.QueryRow(
		`SELECT COUNT(1),
		        SUM(CASE WHEN co.status = 'pending' THEN 1 ELSE 0 END),
		        SUM(CASE WHEN co.quantity_delta > 0 THEN co.quantity_delta ELSE 0 END),
		        SUM(CASE WHEN co.quantity_delta < 0 THEN ABS(co.quantity_delta) ELSE 0 END),
		        SUM(co.quantity_delta) `+baseFrom,
		args...,
	).Scan(&sumTotal, &sumPend, &sumIn, &sumOut, &sumNet)

	selectSQL := `SELECT co.id, co.consumable_id, co.type, co.description, co.actor, co.status,
	                     co.quantity_delta, co.reserved_delta, co.metadata, co.created_at,
	                     c.name, c.category, c.status, c.keeper, c.location ` + baseFrom + ` ORDER BY datetime(co.created_at) DESC`
	qArgs := append([]any{}, args...)
	if shouldPaginate {
		selectSQL += " LIMIT ? OFFSET ?"
		qArgs = append(qArgs, pageSize, offset)
	}
	rows, err := s.DB.Query(selectSQL, qArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []model.ConsumableOperationAuditEntry{}
	for rows.Next() {
		var e model.ConsumableOperationAuditEntry
		var desc, meta, keeper, loc sql.NullString
		if err := rows.Scan(
			&e.ID, &e.ConsumableID, &e.Type, &desc, &e.Actor, &e.Status,
			&e.QuantityDelta, &e.ReservedDelta, &meta, &e.CreatedAt,
			&e.ConsumableName, &e.ConsumableCategory, &e.ConsumableStatus, &keeper, &loc,
		); err != nil {
			return nil, err
		}
		e.Description = desc.String
		e.Metadata = parseJSONMap(meta)
		e.Keeper = nullStrPtr(keeper)
		e.Location = nullStrPtr(loc)
		items = append(items, e)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	outPage := page
	outPageSize := pageSize
	if !shouldPaginate {
		outPage = 1
		if len(items) > 0 {
			outPageSize = len(items)
		}
	}
	return &ConsumableOperationAuditResult{
		Items:    items,
		Total:    total,
		Page:     outPage,
		PageSize: outPageSize,
		Summary: model.ConsumableOperationAuditSummary{
			TotalOperations:   sumTotal,
			PendingOperations: int(sumPend.Int64),
			InboundQuantity:   int(sumIn.Int64),
			OutboundQuantity:  int(sumOut.Int64),
			NetQuantity:       int(sumNet.Int64),
		},
	}, nil
}
