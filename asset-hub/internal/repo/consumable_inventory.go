package repo

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

type CreateConsumableInventoryTaskPayload struct {
	Name        string
	Scope       string
	Filters     map[string]any
	Owner       string
	Status      string
	Description string
}

type UpdateConsumableInventoryEntryInput struct {
	ID                string
	HasActualQuantity bool
	ActualQuantity    *int
	HasActualReserved bool
	ActualReserved    *int
	HasNote           bool
	Note              *string
}

type UpdateConsumableInventoryTaskPayload struct {
	Status  string
	Actor   string
	Entries []UpdateConsumableInventoryEntryInput
}

func (s *Store) ListConsumableInventoryTasks() ([]model.ConsumableInventoryTaskSummary, error) {
	rows, err := s.DB.Query(
		`SELECT t.id, t.name, t.scope, t.filters, t.owner, t.status, t.description, t.created_at, t.updated_at,
		        COUNT(e.id) AS total_entries,
		        SUM(CASE WHEN e.status = 'recorded' THEN 1 ELSE 0 END) AS recorded_entries,
		        SUM(CASE WHEN IFNULL(e.variance_quantity, 0) != 0 OR IFNULL(e.variance_reserved, 0) != 0 THEN 1 ELSE 0 END) AS variance_entries
		 FROM consumable_inventory_tasks t
		 LEFT JOIN consumable_inventory_entries e ON e.task_id = t.id
		 GROUP BY t.id
		 ORDER BY datetime(t.created_at) DESC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.ConsumableInventoryTaskSummary{}
	for rows.Next() {
		var item model.ConsumableInventoryTaskSummary
		var scope, filters, owner, desc sql.NullString
		var tot, rec, vari sql.NullInt64
		if err := rows.Scan(
			&item.ID, &item.Name, &scope, &filters, &owner, &item.Status, &desc, &item.CreatedAt, &item.UpdatedAt,
			&tot, &rec, &vari,
		); err != nil {
			return nil, err
		}
		item.Scope = nullStrPtr(scope)
		item.Filters = parseJSONMap(filters)
		item.Owner = nullStrPtr(owner)
		item.Description = nullStrPtr(desc)
		item.Stats = model.ConsumableInventoryStats{
			TotalEntries:    int(tot.Int64),
			RecordedEntries: int(rec.Int64),
			VarianceEntries: int(vari.Int64),
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func (s *Store) GetConsumableInventoryTask(id string) (*model.ConsumableInventoryTaskDetail, error) {
	var t model.ConsumableInventoryTask
	var scope, filters, owner, desc sql.NullString
	err := s.DB.QueryRow(
		`SELECT id, name, scope, filters, owner, status, description, created_at, updated_at
		 FROM consumable_inventory_tasks WHERE id = ? LIMIT 1`,
		id,
	).Scan(&t.ID, &t.Name, &scope, &filters, &owner, &t.Status, &desc, &t.CreatedAt, &t.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	t.Scope = nullStrPtr(scope)
	t.Filters = parseJSONMap(filters)
	t.Owner = nullStrPtr(owner)
	t.Description = nullStrPtr(desc)

	rows, err := s.DB.Query(
		`SELECT id, task_id, consumable_id, consumable_name, category, keeper,
		        expected_quantity, expected_reserved, actual_quantity, actual_reserved,
		        variance_quantity, variance_reserved, note, status, created_at, updated_at
		 FROM consumable_inventory_entries WHERE task_id = ? ORDER BY consumable_name`,
		id,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	entries := []model.ConsumableInventoryEntry{}
	stats := model.ConsumableInventoryStats{}
	for rows.Next() {
		var e model.ConsumableInventoryEntry
		var cat, keeper, note sql.NullString
		var actQ, actR, varQ, varR sql.NullInt64
		if err := rows.Scan(
			&e.ID, &e.TaskID, &e.ConsumableID, &e.ConsumableName, &cat, &keeper,
			&e.ExpectedQuantity, &e.ExpectedReserved, &actQ, &actR, &varQ, &varR,
			&note, &e.Status, &e.CreatedAt, &e.UpdatedAt,
		); err != nil {
			return nil, err
		}
		e.Category = nullStrPtr(cat)
		e.Keeper = nullStrPtr(keeper)
		e.ActualQuantity = nullIntPtr(actQ)
		e.ActualReserved = nullIntPtr(actR)
		e.VarianceQuantity = nullIntPtr(varQ)
		e.VarianceReserved = nullIntPtr(varR)
		e.Note = nullStrPtr(note)
		entries = append(entries, e)

		if e.Status == "recorded" {
			stats.RecordedEntries++
		}
		vq := 0
		if e.VarianceQuantity != nil {
			vq = *e.VarianceQuantity
		}
		vr := 0
		if e.VarianceReserved != nil {
			vr = *e.VarianceReserved
		}
		if vq != 0 || vr != 0 {
			stats.VarianceEntries++
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	stats.TotalEntries = len(entries)
	return &model.ConsumableInventoryTaskDetail{
		ConsumableInventoryTask: t,
		Entries:                 entries,
		Stats:                   stats,
	}, nil
}

func (s *Store) CreateConsumableInventoryTask(payload CreateConsumableInventoryTaskPayload) (*model.ConsumableInventoryTaskDetail, error) {
	where := []string{"deleted_at IS NULL"}
	args := []any{}
	if payload.Filters != nil {
		if rawCats, ok := payload.Filters["categories"].([]any); ok {
			var cats []string
			for _, rc := range rawCats {
				if str, ok := rc.(string); ok && strings.TrimSpace(str) != "" {
					cats = append(cats, strings.TrimSpace(str))
				}
			}
			if len(cats) > 0 {
				ph := make([]string, len(cats))
				for i, c := range cats {
					ph[i] = "?"
					args = append(args, c)
				}
				where = append(where, "category IN ("+strings.Join(ph, ", ")+")")
			}
		} else if cats, ok := payload.Filters["categories"].([]string); ok && len(cats) > 0 {
			ph := make([]string, len(cats))
			for i, c := range cats {
				ph[i] = "?"
				args = append(args, c)
			}
			where = append(where, "category IN ("+strings.Join(ph, ", ")+")")
		}
		if keeper, ok := payload.Filters["keeper"].(string); ok && strings.TrimSpace(keeper) != "" {
			where = append(where, "keeper = ?")
			args = append(args, strings.TrimSpace(keeper))
		}
	}

	type snapRow struct {
		id, name string
		cat, kpr sql.NullString
		qty, res int
	}
	rows, err := s.DB.Query(
		`SELECT id, name, category, keeper, quantity, reserved_quantity FROM consumables WHERE `+strings.Join(where, " AND ")+` ORDER BY name`,
		args...,
	)
	if err != nil {
		return nil, err
	}
	var items []snapRow
	for rows.Next() {
		var r snapRow
		if err := rows.Scan(&r.id, &r.name, &r.cat, &r.kpr, &r.qty, &r.res); err != nil {
			rows.Close()
			return nil, err
		}
		items = append(items, r)
	}
	rows.Close()
	if len(items) == 0 {
		return nil, errors.New("匹配范围内没有可盘点的耗材，无法创建任务。")
	}

	id := "CINV-" + strings.ToUpper(shortUUID(6))
	status := payload.Status
	if status == "" {
		status = "draft"
	}
	var scopeVal, ownerVal, descVal any
	if payload.Scope != "" {
		scopeVal = payload.Scope
	}
	if payload.Owner != "" {
		ownerVal = payload.Owner
	}
	if payload.Description != "" {
		descVal = payload.Description
	}

	tx, err := s.DB.Begin()
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(
		`INSERT INTO consumable_inventory_tasks (id, name, scope, filters, owner, status, description, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, payload.Name, scopeVal, marshalJSONNullable(payload.Filters), ownerVal, status, descVal,
	); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	stmt, err := tx.Prepare(
		`INSERT INTO consumable_inventory_entries (
		   id, task_id, consumable_id, consumable_name, category, keeper, expected_quantity, expected_reserved, status, created_at, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', datetime('now'), datetime('now'))`,
	)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	defer stmt.Close()
	for _, it := range items {
		eid := "CINE-" + strings.ToUpper(shortUUID(8))
		var catVal, kprVal any
		if it.cat.Valid {
			catVal = it.cat.String
		}
		if it.kpr.Valid {
			kprVal = it.kpr.String
		}
		if _, err := stmt.Exec(eid, id, it.id, it.name, catVal, kprVal, it.qty, it.res); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetConsumableInventoryTask(id)
}

func (s *Store) UpdateConsumableInventoryTask(id string, payload UpdateConsumableInventoryTaskPayload) (*model.ConsumableInventoryTaskDetail, error) {
	tx, err := s.DB.Begin()
	if err != nil {
		return nil, err
	}

	var taskName, curTaskStatus string
	var taskOwner sql.NullString
	err = tx.QueryRow(
		`SELECT name, owner, status FROM consumable_inventory_tasks WHERE id = ? LIMIT 1`,
		id,
	).Scan(&taskName, &taskOwner, &curTaskStatus)
	if err == sql.ErrNoRows {
		_ = tx.Rollback()
		return nil, nil
	}
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}

	if curTaskStatus == "completed" && len(payload.Entries) > 0 {
		_ = tx.Rollback()
		return nil, errors.New("盘点任务已完成，无法修改盘点条目。")
	}

	for _, entry := range payload.Entries {
		var taskID, curStatus string
		var expQ, expR int
		var curActQ, curActR sql.NullInt64
		var curNote sql.NullString
		err := tx.QueryRow(
			`SELECT task_id, expected_quantity, expected_reserved, actual_quantity, actual_reserved, note, status
			 FROM consumable_inventory_entries WHERE id = ? LIMIT 1`,
			entry.ID,
		).Scan(&taskID, &expQ, &expR, &curActQ, &curActR, &curNote, &curStatus)
		if err == sql.ErrNoRows {
			_ = tx.Rollback()
			return nil, errors.New("盘点记录不存在")
		}
		if err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		if taskID != id {
			_ = tx.Rollback()
			return nil, errors.New("记录不属于当前盘点任务")
		}

		nextActQ := nullIntPtr(curActQ)
		if entry.HasActualQuantity {
			if entry.ActualQuantity != nil && *entry.ActualQuantity < 0 {
				_ = tx.Rollback()
				return nil, errors.New("实盘数量不可为负数")
			}
			nextActQ = entry.ActualQuantity
		}
		nextActR := nullIntPtr(curActR)
		if entry.HasActualReserved {
			if entry.ActualReserved != nil && *entry.ActualReserved < 0 {
				_ = tx.Rollback()
				return nil, errors.New("实盘预留数量不可为负数")
			}
			nextActR = entry.ActualReserved
		}
		nextNote := nullStrPtr(curNote)
		if entry.HasNote {
			if entry.Note != nil && strings.TrimSpace(*entry.Note) != "" {
				trimmed := strings.TrimSpace(*entry.Note)
				nextNote = &trimmed
			} else {
				nextNote = nil
			}
		}

		var actQVal, actRVal, varQVal, varRVal, noteVal any
		if nextActQ != nil {
			actQVal = *nextActQ
			varQVal = *nextActQ - expQ
		}
		if nextActR != nil {
			actRVal = *nextActR
			varRVal = *nextActR - expR
		}
		if nextNote != nil {
			noteVal = *nextNote
		}
		nextStatus := "pending"
		if nextActQ != nil {
			nextStatus = "recorded"
		}
		if _, err := tx.Exec(
			`UPDATE consumable_inventory_entries
			 SET actual_quantity = ?, actual_reserved = ?, variance_quantity = ?, variance_reserved = ?,
			     note = ?, status = ?, updated_at = datetime('now')
			 WHERE id = ?`,
			actQVal, actRVal, varQVal, varRVal, noteVal, nextStatus, entry.ID,
		); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}

	var unrecordedCount int
	if err := tx.QueryRow(
		`SELECT COUNT(1) FROM consumable_inventory_entries WHERE task_id = ? AND actual_quantity IS NULL`,
		id,
	).Scan(&unrecordedCount); err != nil {
		_ = tx.Rollback()
		return nil, err
	}

	nextTaskStatus := curTaskStatus
	if payload.Status != "" {
		nextTaskStatus = payload.Status
	} else if len(payload.Entries) > 0 && curTaskStatus != "completed" && unrecordedCount == 0 {
		nextTaskStatus = "completed"
	}

	var alertSnapshots []AlertSnapshot
	if curTaskStatus != "completed" && nextTaskStatus == "completed" {
		if unrecordedCount > 0 {
			_ = tx.Rollback()
			return nil, fmt.Errorf("仍有 %d 条耗材未录入实盘数量，无法标记为已完成。", unrecordedCount)
		}

		type invEntryRow struct {
			id           string
			consumableID string
			expQ, expR   int
			actQ         int
			actR         sql.NullInt64
			varQ         sql.NullInt64
			note         sql.NullString
		}
		rows, err := tx.Query(
			`SELECT id, consumable_id, expected_quantity, expected_reserved, actual_quantity, actual_reserved, variance_quantity, note
			 FROM consumable_inventory_entries WHERE task_id = ? ORDER BY id`,
			id,
		)
		if err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		var allEntries []invEntryRow
		for rows.Next() {
			var r invEntryRow
			if err := rows.Scan(&r.id, &r.consumableID, &r.expQ, &r.expR, &r.actQ, &r.actR, &r.varQ, &r.note); err != nil {
				rows.Close()
				_ = tx.Rollback()
				return nil, err
			}
			allEntries = append(allEntries, r)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			_ = tx.Rollback()
			return nil, err
		}
		rows.Close()

		actor := strings.TrimSpace(payload.Actor)
		if actor == "" && taskOwner.Valid {
			actor = strings.TrimSpace(taskOwner.String)
		}
		if actor == "" {
			actor = "system"
		}

		for _, e := range allEntries {
			var liveName, liveStatus string
			var liveQty, liveRes, safety int
			var liveKeeper sql.NullString
			err := tx.QueryRow(
				`SELECT name, quantity, reserved_quantity, safety_stock, status, keeper
				 FROM consumables WHERE id = ? AND deleted_at IS NULL`,
				e.consumableID,
			).Scan(&liveName, &liveQty, &liveRes, &safety, &liveStatus, &liveKeeper)
			if err == sql.ErrNoRows {
				continue
			}
			if err != nil {
				_ = tx.Rollback()
				return nil, err
			}

			targetQty := e.actQ
			targetRes := liveRes
			if e.actR.Valid {
				targetRes = int(e.actR.Int64)
				if targetRes > targetQty {
					_ = tx.Rollback()
					return nil, fmt.Errorf("耗材 %s 的实盘预留数量不可超过实盘库存", liveName)
				}
			} else if targetRes > targetQty {
				targetRes = targetQty
			}

			varQ := targetQty - e.expQ
			hasVariance := varQ != 0 || (e.actR.Valid && int(e.actR.Int64) != e.expR)
			qtyDelta := targetQty - liveQty
			resDelta := targetRes - liveRes
			if !hasVariance && qtyDelta == 0 && resDelta == 0 {
				continue
			}

			// Idempotency guard: skip if this inventory entry was already reconciled
			var existingOps int
			if err := tx.QueryRow(
				`SELECT COUNT(1) FROM consumable_operations
				 WHERE consumable_id = ? AND type = 'adjust' AND deleted_at IS NULL AND metadata LIKE ?`,
				e.consumableID, `%"inventoryEntryId":"`+e.id+`"%`,
			).Scan(&existingOps); err != nil {
				_ = tx.Rollback()
				return nil, err
			}
			if existingOps > 0 {
				continue
			}

			opID := "COP-" + strings.ToUpper(shortUUID(8))
			desc := fmt.Sprintf("盘点核销（任务：%s）", taskName)
			if e.note.Valid && strings.TrimSpace(e.note.String) != "" {
				desc = desc + " - " + strings.TrimSpace(e.note.String)
			}
			meta := map[string]any{
				"source":           "consumable_inventory",
				"inventoryTaskId":  id,
				"inventoryEntryId": e.id,
				"expectedQuantity": e.expQ,
				"actualQuantity":   targetQty,
				"expectedReserved": e.expR,
				"actualReserved":   targetRes,
			}
			if _, err := tx.Exec(
				`INSERT INTO consumable_operations (
				   id, consumable_id, type, description, actor, status, quantity_delta, reserved_delta, metadata, created_at, updated_at
				 ) VALUES (?, ?, 'adjust', ?, ?, 'done', ?, ?, ?, datetime('now'), datetime('now'))`,
				opID, e.consumableID, desc, actor, qtyDelta, resDelta, marshalJSONNullable(meta),
			); err != nil {
				_ = tx.Rollback()
				return nil, err
			}

			nextConsStatus := resolveConsumableStatus(liveStatus, targetQty, targetRes, safety)
			if _, err := tx.Exec(
				`UPDATE consumables
				 SET quantity = ?, reserved_quantity = ?, status = ?, updated_at = datetime('now')
				 WHERE id = ? AND deleted_at IS NULL`,
				targetQty, targetRes, nextConsStatus, e.consumableID,
			); err != nil {
				_ = tx.Rollback()
				return nil, err
			}

			alertSnapshots = append(alertSnapshots, AlertSnapshot{
				ConsumableID:     e.consumableID,
				ConsumableName:   liveName,
				Keeper:           liveKeeper.String,
				Status:           nextConsStatus,
				Quantity:         targetQty,
				ReservedQuantity: targetRes,
			})
		}
	}

	if nextTaskStatus != curTaskStatus {
		if _, err := tx.Exec(`UPDATE consumable_inventory_tasks SET status = ?, updated_at = datetime('now') WHERE id = ?`, nextTaskStatus, id); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	for _, snap := range alertSnapshots {
		alertRes := s.SyncConsumableAlertSnapshot(snap)
		if alertRes != nil && s.Todos != nil {
			go s.PropagateConsumableAlertResult(alertRes)
		}
	}

	return s.GetConsumableInventoryTask(id)
}
