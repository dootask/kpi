package repo

import (
	"database/sql"
	"fmt"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

const consumableNoMaxLength = 64

type ConsumableQuery struct {
	Search      string
	Status      []string
	Category    string
	CompanyCode string
	Page        int
	PageSize    int
	MaxPageSize int
}

type ConsumableListResult struct {
	Items    []model.Consumable `json:"items"`
	Total    int                `json:"total"`
	Page     int                `json:"page"`
	PageSize int                `json:"pageSize"`
}

type ConsumablePayload struct {
	ConsumableNo          *string
	HasConsumableNo       bool
	Name                  string
	SpecModel             *string
	HasSpecModel          bool
	Category              string
	Status                string
	CompanyCode           string
	Quantity              int
	ReservedQuantity      *int
	Unit                  string
	Keeper                string
	Location              string
	SafetyStock           int
	PurchasePriceCents    *int64
	HasPurchasePriceCents bool
	PurchaseCurrency      *string
	HasPurchaseCurrency   bool
	Description           *string
	Metadata              map[string]any
}

const consumableCols = `id, consumable_no, name, spec_model, category, status, company_code, quantity, reserved_quantity, unit, keeper, location, safety_stock, purchase_price_cents, purchase_currency, description, metadata, deleted_at, deleted_by, delete_reason, restored_at, restored_by`

func scanConsumable(scanner interface{ Scan(dest ...any) error }) (*model.Consumable, error) {
	var c model.Consumable
	var no, spec, comp, currency, desc, meta sql.NullString
	var priceCents sql.NullInt64
	var deletedAt, deletedBy, deleteReason, restoredAt, restoredBy sql.NullString
	if err := scanner.Scan(
		&c.ID, &no, &c.Name, &spec, &c.Category, &c.Status, &comp,
		&c.Quantity, &c.ReservedQuantity, &c.Unit, &c.Keeper, &c.Location, &c.SafetyStock,
		&priceCents, &currency, &desc, &meta,
		&deletedAt, &deletedBy, &deleteReason, &restoredAt, &restoredBy,
	); err != nil {
		return nil, err
	}
	c.ConsumableNo = nullStrPtr(no)
	c.SpecModel = nullStrPtr(spec)
	c.CompanyCode = nullStrPtr(comp)
	c.PurchasePriceCents = nullInt64Ptr(priceCents)
	c.PurchaseCurrency = nullStrPtr(currency)
	c.Description = nullStrPtr(desc)
	c.Metadata = parseJSONMap(meta)
	c.DeletedAt = nullStrPtr(deletedAt)
	c.DeletedBy = nullStrPtr(deletedBy)
	c.DeleteReason = nullStrPtr(deleteReason)
	c.RestoredAt = nullStrPtr(restoredAt)
	c.RestoredBy = nullStrPtr(restoredBy)
	return &c, nil
}

func (s *Store) listConsumablesInternal(query ConsumableQuery, deleted bool) (*ConsumableListResult, error) {
	page := query.Page
	if page < 1 {
		page = 1
	}
	maxSize := query.MaxPageSize
	if maxSize <= 0 {
		maxSize = 100
	}
	pageSize := query.PageSize
	if pageSize <= 0 {
		pageSize = 10
	}
	if pageSize > maxSize {
		pageSize = maxSize
	}
	offset := (page - 1) * pageSize

	where := []string{}
	args := []any{}
	if deleted {
		where = append(where, "deleted_at IS NOT NULL")
	} else {
		where = append(where, "deleted_at IS NULL")
	}

	if q := strings.TrimSpace(query.Search); q != "" {
		like := "%" + q + "%"
		where = append(where, "(name LIKE ? OR keeper LIKE ? OR location LIKE ? OR id LIKE ? OR consumable_no LIKE ? OR spec_model LIKE ?)")
		args = append(args, like, like, like, like, like, like)
	}
	if cat := strings.TrimSpace(query.Category); cat != "" {
		where = append(where, "category = ?")
		args = append(args, cat)
	}
	if comp := strings.TrimSpace(query.CompanyCode); comp != "" {
		where = append(where, "company_code = ?")
		args = append(args, comp)
	}
	if len(query.Status) > 0 {
		stList := query.Status
		if len(stList) > 5 {
			stList = stList[:5]
		}
		ph := make([]string, len(stList))
		for i, st := range stList {
			ph[i] = "?"
			args = append(args, st)
		}
		where = append(where, "status IN ("+strings.Join(ph, ", ")+")")
	}

	whereClause := "WHERE " + strings.Join(where, " AND ")
	var total int
	if err := s.DB.QueryRow("SELECT COUNT(1) FROM consumables "+whereClause, args...).Scan(&total); err != nil {
		return nil, err
	}

	orderBy := "updated_at DESC"
	if deleted {
		orderBy = "deleted_at DESC"
	}
	qArgs := append(append([]any{}, args...), pageSize, offset)
	rows, err := s.DB.Query(
		fmt.Sprintf("SELECT %s FROM consumables %s ORDER BY %s LIMIT ? OFFSET ?", consumableCols, whereClause, orderBy),
		qArgs...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []model.Consumable{}
	for rows.Next() {
		c, err := scanConsumable(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, *c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return &ConsumableListResult{
		Items:    items,
		Total:    total,
		Page:     page,
		PageSize: pageSize,
	}, nil
}

func (s *Store) ListConsumables(query ConsumableQuery) (*ConsumableListResult, error) {
	return s.listConsumablesInternal(query, false)
}

func (s *Store) ListDeletedConsumables(query ConsumableQuery) (*ConsumableListResult, error) {
	return s.listConsumablesInternal(query, true)
}

func (s *Store) GetConsumableByID(id string, includeDeleted bool) (*model.Consumable, error) {
	q := "SELECT " + consumableCols + " FROM consumables WHERE id = ?"
	if !includeDeleted {
		q += " AND deleted_at IS NULL"
	}
	c, err := scanConsumable(s.DB.QueryRow(q, id))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return c, err
}

func (s *Store) IsConsumableNoInUse(no, excludeID string) (bool, error) {
	norm := strings.TrimSpace(no)
	if norm == "" {
		return false, nil
	}
	var id string
	var err error
	if excludeID != "" {
		err = s.DB.QueryRow(`SELECT id FROM consumables WHERE consumable_no = ? AND deleted_at IS NULL AND id <> ? LIMIT 1`, norm, excludeID).Scan(&id)
	} else {
		err = s.DB.QueryRow(`SELECT id FROM consumables WHERE consumable_no = ? AND deleted_at IS NULL LIMIT 1`, norm).Scan(&id)
	}
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return id != "", nil
}

func (s *Store) nextConsumableNoSeq(prefix string) (int, error) {
	tx, err := s.DB.Begin()
	if err != nil {
		return 0, err
	}
	defer func() {
		if tx != nil {
			_ = tx.Rollback()
		}
	}()

	if _, err := tx.Exec(`INSERT INTO consumable_no_counters(prefix, next_seq) VALUES (?, 1) ON CONFLICT(prefix) DO NOTHING`, prefix); err != nil {
		return 0, err
	}
	likePattern := prefix + "-%"
	start := len(prefix) + 2
	var maxSeq sql.NullInt64
	if err := tx.QueryRow(
		`SELECT MAX(CAST(SUBSTR(consumable_no, ?) AS INTEGER))
		 FROM consumables
		 WHERE consumable_no LIKE ? AND SUBSTR(consumable_no, ?) GLOB '[0-9]*' AND deleted_at IS NULL`,
		start, likePattern, start,
	).Scan(&maxSeq); err != nil {
		return 0, err
	}
	minNext := int(maxSeq.Int64) + 1
	if !maxSeq.Valid {
		minNext = 1
	}
	if _, err := tx.Exec(
		`UPDATE consumable_no_counters SET next_seq = CASE WHEN next_seq < ? THEN ? ELSE next_seq END WHERE prefix = ?`,
		minNext, minNext, prefix,
	); err != nil {
		return 0, err
	}
	var current int
	if err := tx.QueryRow(`SELECT next_seq FROM consumable_no_counters WHERE prefix = ?`, prefix).Scan(&current); err != nil {
		current = minNext
	}
	if _, err := tx.Exec(`UPDATE consumable_no_counters SET next_seq = next_seq + 1 WHERE prefix = ?`, prefix); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	tx = nil
	return current, nil
}

func (s *Store) resolveConsumableNoForCreate(payload ConsumablePayload, fallbackID string) (string, error) {
	if payload.ConsumableNo != nil && strings.TrimSpace(*payload.ConsumableNo) != "" {
		return strings.TrimSpace(*payload.ConsumableNo), nil
	}
	cat, err := s.GetConsumableCategoryByCode(payload.Category)
	if err != nil {
		return "", err
	}
	if cat == nil || cat.ConsumableNoPrefix == nil {
		return fallbackID, nil
	}
	prefix := strings.ToUpper(strings.TrimSpace(*cat.ConsumableNoPrefix))
	if !prefixPattern.MatchString(prefix) {
		return fallbackID, nil
	}
	seq, err := s.nextConsumableNoSeq(prefix)
	if err != nil {
		return "", err
	}
	if seq < 0 {
		seq = 0
	}
	return fmt.Sprintf("%s-%06d", prefix, seq), nil
}

func (s *Store) CreateConsumable(payload ConsumablePayload) (*model.Consumable, error) {
	id := "CON-" + strings.ToUpper(shortUUID(6))
	consNo, err := s.resolveConsumableNoForCreate(payload, id)
	if err != nil {
		return nil, err
	}
	var specVal, priceVal, descVal any
	if payload.SpecModel != nil && strings.TrimSpace(*payload.SpecModel) != "" {
		specVal = strings.TrimSpace(*payload.SpecModel)
	}
	if payload.PurchasePriceCents != nil {
		priceVal = *payload.PurchasePriceCents
	}
	if payload.Description != nil && strings.TrimSpace(*payload.Description) != "" {
		descVal = strings.TrimSpace(*payload.Description)
	}
	currency := "CNY"
	if payload.PurchaseCurrency != nil && strings.TrimSpace(*payload.PurchaseCurrency) != "" {
		currency = strings.TrimSpace(*payload.PurchaseCurrency)
	}
	reserved := 0
	if payload.ReservedQuantity != nil {
		reserved = *payload.ReservedQuantity
	}

	if _, err := s.DB.Exec(
		`INSERT INTO consumables (
		   id, consumable_no, name, spec_model, category, status, company_code,
		   quantity, reserved_quantity, unit, keeper, location, safety_stock,
		   purchase_price_cents, purchase_currency, description, metadata, created_at, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, consNo, payload.Name, specVal, payload.Category, payload.Status, payload.CompanyCode,
		payload.Quantity, reserved, payload.Unit, payload.Keeper, payload.Location, payload.SafetyStock,
		priceVal, currency, descVal, marshalJSONNullable(payload.Metadata),
	); err != nil {
		return nil, err
	}
	created, err := s.GetConsumableByID(id, false)
	if err != nil || created == nil {
		return created, err
	}
	res := s.SyncConsumableAlertSnapshot(AlertSnapshot{
		ConsumableID:     created.ID,
		ConsumableName:   created.Name,
		Keeper:           created.Keeper,
		Status:           created.Status,
		Quantity:         created.Quantity,
		ReservedQuantity: created.ReservedQuantity,
	})
	go s.PropagateConsumableAlertResult(res)
	return created, nil
}

func (s *Store) UpdateConsumable(id string, payload ConsumablePayload) (*model.Consumable, error) {
	existing, err := s.GetConsumableByID(id, false)
	if err != nil || existing == nil {
		return nil, err
	}
	consNo := existing.ConsumableNo
	if payload.HasConsumableNo {
		if payload.ConsumableNo != nil && strings.TrimSpace(*payload.ConsumableNo) != "" {
			v := strings.TrimSpace(*payload.ConsumableNo)
			consNo = &v
		} else {
			consNo = nil
		}
	}
	spec := existing.SpecModel
	if payload.HasSpecModel {
		if payload.SpecModel != nil && strings.TrimSpace(*payload.SpecModel) != "" {
			v := strings.TrimSpace(*payload.SpecModel)
			spec = &v
		} else {
			spec = nil
		}
	}
	price := existing.PurchasePriceCents
	if payload.HasPurchasePriceCents {
		price = payload.PurchasePriceCents
	}
	currency := "CNY"
	if existing.PurchaseCurrency != nil && *existing.PurchaseCurrency != "" {
		currency = *existing.PurchaseCurrency
	}
	if payload.HasPurchaseCurrency && payload.PurchaseCurrency != nil && strings.TrimSpace(*payload.PurchaseCurrency) != "" {
		currency = strings.TrimSpace(*payload.PurchaseCurrency)
	}
	reserved := existing.ReservedQuantity
	if payload.ReservedQuantity != nil {
		reserved = *payload.ReservedQuantity
	}

	var noVal, specVal, priceVal, descVal any
	if consNo != nil {
		noVal = *consNo
	}
	if spec != nil {
		specVal = *spec
	}
	if price != nil {
		priceVal = *price
	}
	if payload.Description != nil && strings.TrimSpace(*payload.Description) != "" {
		descVal = strings.TrimSpace(*payload.Description)
	}

	if _, err := s.DB.Exec(
		`UPDATE consumables
		 SET consumable_no = ?, name = ?, spec_model = ?, category = ?, status = ?, company_code = ?,
		     quantity = ?, reserved_quantity = ?, unit = ?, keeper = ?, location = ?, safety_stock = ?,
		     purchase_price_cents = ?, purchase_currency = ?, description = ?, metadata = ?, updated_at = datetime('now')
		 WHERE id = ? AND deleted_at IS NULL`,
		noVal, payload.Name, specVal, payload.Category, payload.Status, payload.CompanyCode,
		payload.Quantity, reserved, payload.Unit, payload.Keeper, payload.Location, payload.SafetyStock,
		priceVal, currency, descVal, marshalJSONNullable(payload.Metadata), id,
	); err != nil {
		return nil, err
	}
	updated, err := s.GetConsumableByID(id, false)
	if err == nil && updated != nil {
		res := s.SyncConsumableAlertSnapshot(AlertSnapshot{
			ConsumableID:     updated.ID,
			ConsumableName:   updated.Name,
			Keeper:           updated.Keeper,
			Status:           updated.Status,
			Quantity:         updated.Quantity,
			ReservedQuantity: updated.ReservedQuantity,
		})
		go s.PropagateConsumableAlertResult(res)
	}
	return updated, err
}

func (s *Store) SoftDeleteConsumable(id, deletedBy, deleteReason string) (bool, error) {
	existing, err := s.GetConsumableByID(id, false)
	if err != nil || existing == nil {
		return false, err
	}
	var noVal any
	if existing.ConsumableNo != nil && strings.TrimSpace(*existing.ConsumableNo) != "" {
		noVal = appendDeleteSuffix(strings.TrimSpace(*existing.ConsumableNo), consumableNoMaxLength)
	}
	tx, err := s.DB.Begin()
	if err != nil {
		return false, err
	}
	res, err := tx.Exec(
		`UPDATE consumables
		 SET consumable_no = ?, deleted_at = datetime('now'), deleted_by = ?, delete_reason = ?,
		     restored_at = NULL, restored_by = NULL, updated_at = datetime('now')
		 WHERE id = ? AND deleted_at IS NULL`,
		noVal, deletedBy, deleteReason, id,
	)
	if err != nil {
		_ = tx.Rollback()
		return false, err
	}
	if _, err := tx.Exec(
		`UPDATE consumable_operations
		 SET deleted_at = datetime('now'), deleted_by = ?, delete_reason = ?,
		     restored_at = NULL, restored_by = NULL, updated_at = datetime('now')
		 WHERE consumable_id = ? AND deleted_at IS NULL`,
		deletedBy, deleteReason, id,
	); err != nil {
		_ = tx.Rollback()
		return false, err
	}
	if _, err := tx.Exec(
		`UPDATE asset_approval_requests
		 SET deleted_at = datetime('now'), deleted_by = ?, delete_reason = ?,
		     restored_at = NULL, restored_by = NULL, updated_at = datetime('now')
		 WHERE consumable_id = ? AND deleted_at IS NULL`,
		deletedBy, deleteReason, id,
	); err != nil {
		_ = tx.Rollback()
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		resolved := s.ResolveAlertsForConsumable(id)
		if len(resolved) > 0 {
			go s.PropagateConsumableAlertResult(&ConsumableAlertSyncResult{Resolved: resolved})
		}
	}
	return n > 0, nil
}

func (s *Store) RestoreConsumable(id, restoredBy string) (*model.Consumable, error) {
	existing, err := s.GetConsumableByID(id, true)
	if err != nil || existing == nil || existing.DeletedAt == nil {
		return nil, err
	}
	var restoredNoVal any
	if existing.ConsumableNo != nil && strings.TrimSpace(*existing.ConsumableNo) != "" {
		cand := stripDeleteSuffix(strings.TrimSpace(*existing.ConsumableNo))
		inUse, err := s.IsConsumableNoInUse(cand, id)
		if err != nil {
			return nil, err
		}
		if inUse {
			cand = appendRestoreSuffix(cand, consumableNoMaxLength)
		}
		restoredNoVal = cand
	}

	tx, err := s.DB.Begin()
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(
		`UPDATE consumables
		 SET consumable_no = ?, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
		     restored_at = datetime('now'), restored_by = ?, updated_at = datetime('now')
		 WHERE id = ?`,
		restoredNoVal, restoredBy, id,
	); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.Exec(
		`UPDATE consumable_operations
		 SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
		     restored_at = datetime('now'), restored_by = ?, updated_at = datetime('now')
		 WHERE consumable_id = ? AND deleted_at IS NOT NULL`,
		restoredBy, id,
	); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.Exec(
		`UPDATE asset_approval_requests
		 SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
		     restored_at = datetime('now'), restored_by = ?, updated_at = datetime('now')
		 WHERE consumable_id = ? AND deleted_at IS NOT NULL`,
		restoredBy, id,
	); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	restored, err := s.GetConsumableByID(id, false)
	if err == nil && restored != nil {
		res := s.SyncConsumableAlertSnapshot(AlertSnapshot{
			ConsumableID:     restored.ID,
			ConsumableName:   restored.Name,
			Keeper:           restored.Keeper,
			Status:           restored.Status,
			Quantity:         restored.Quantity,
			ReservedQuantity: restored.ReservedQuantity,
		})
		go s.PropagateConsumableAlertResult(res)
	}
	return restored, err
}

func (s *Store) PermanentlyDeleteConsumable(id string) (bool, error) {
	resolved := s.ResolveAlertsForConsumable(id)
	res, err := s.DB.Exec(`DELETE FROM consumables WHERE id = ? AND deleted_at IS NOT NULL`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	if n > 0 && len(resolved) > 0 {
		go s.PropagateConsumableAlertResult(&ConsumableAlertSyncResult{Resolved: resolved})
	}
	return n > 0, nil
}

func (s *Store) UpdateConsumablePurchasePrice(id string, cents int64, currency string) (*model.Consumable, error) {
	existing, err := s.GetConsumableByID(id, false)
	if err != nil || existing == nil {
		return nil, err
	}
	cur := strings.TrimSpace(currency)
	if cur == "" {
		if existing.PurchaseCurrency != nil && *existing.PurchaseCurrency != "" {
			cur = *existing.PurchaseCurrency
		} else {
			cur = "CNY"
		}
	}
	if _, err := s.DB.Exec(
		`UPDATE consumables SET purchase_price_cents = ?, purchase_currency = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`,
		cents, cur, id,
	); err != nil {
		return nil, err
	}
	return s.GetConsumableByID(id, false)
}

func (s *Store) GetConsumableStockStats() model.ConsumableStockStats {
	rows, err := s.DB.Query(`SELECT status, COUNT(1) FROM consumables WHERE deleted_at IS NULL GROUP BY status`)
	if err != nil {
		return model.ConsumableStockStats{}
	}
	defer rows.Close()
	var st model.ConsumableStockStats
	for rows.Next() {
		var status string
		var cnt int
		if err := rows.Scan(&status, &cnt); err != nil {
			continue
		}
		st.Total += cnt
		switch status {
		case "in-stock":
			st.InStock += cnt
		case "low-stock":
			st.LowStock += cnt
		case "out-of-stock":
			st.OutOfStock += cnt
		case "reserved":
			st.Reserved += cnt
		case "archived":
			st.Archived += cnt
		}
	}
	return st
}
