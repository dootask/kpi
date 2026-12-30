package repo

import (
	"context"
	"database/sql"
	"fmt"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

type AlertSnapshot struct {
	ConsumableID     string
	ConsumableName   string
	Keeper           string
	Status           string
	Quantity         int
	ReservedQuantity int
}

type ConsumableAlertSyncResult struct {
	Created  *model.ConsumableAlert
	Resolved []model.ConsumableAlert
}

const alertCols = `id, consumable_id, consumable_name, keeper, level, status, message, quantity, reserved_quantity, external_todo_id, created_at, updated_at, resolved_at`

func scanAlert(scanner interface{ Scan(dest ...any) error }) (*model.ConsumableAlert, error) {
	var a model.ConsumableAlert
	var keeper, msg, extTodo, resolvedAt sql.NullString
	if err := scanner.Scan(
		&a.ID, &a.ConsumableID, &a.ConsumableName, &keeper, &a.Level, &a.Status,
		&msg, &a.Quantity, &a.ReservedQuantity, &extTodo, &a.CreatedAt, &a.UpdatedAt, &resolvedAt,
	); err != nil {
		return nil, err
	}
	a.Keeper = nullStrPtr(keeper)
	a.Message = nullStrPtr(msg)
	a.ExternalTodoID = nullStrPtr(extTodo)
	a.ResolvedAt = nullStrPtr(resolvedAt)
	return &a, nil
}

func buildAlertMessage(level string, snap AlertSnapshot) string {
	if level == "out-of-stock" {
		return fmt.Sprintf("当前库存 %d，耗材已缺货。", snap.Quantity)
	}
	return fmt.Sprintf("库存低于安全阈值，当前库存 %d，预留 %d。", snap.Quantity, snap.ReservedQuantity)
}

func (s *Store) GetAlertByID(id string) (*model.ConsumableAlert, error) {
	a, err := scanAlert(s.DB.QueryRow(`SELECT `+alertCols+` FROM consumable_alerts WHERE id = ? LIMIT 1`, id))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return a, err
}

func (s *Store) ListConsumableAlerts(statuses []string) ([]model.ConsumableAlert, error) {
	where := ""
	args := []any{}
	if len(statuses) > 0 {
		lim := statuses
		if len(lim) > 5 {
			lim = lim[:5]
		}
		ph := make([]string, len(lim))
		for i, st := range lim {
			ph[i] = "?"
			args = append(args, st)
		}
		where = "WHERE status IN (" + strings.Join(ph, ", ") + ")"
	}
	rows, err := s.DB.Query(
		`SELECT `+alertCols+` FROM consumable_alerts `+where+` ORDER BY status = 'open' DESC, datetime(created_at) DESC`,
		args...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.ConsumableAlert{}
	for rows.Next() {
		a, err := scanAlert(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *a)
	}
	return out, rows.Err()
}

func (s *Store) SyncConsumableAlertSnapshot(snap AlertSnapshot) *ConsumableAlertSyncResult {
	if !s.GetSystemBooleanSetting("consumableAlertsEnabled", true) {
		return nil
	}
	var level string
	switch snap.Status {
	case "low-stock":
		level = "low-stock"
	case "out-of-stock":
		level = "out-of-stock"
	}
	if level == "" {
		resolved := s.ResolveAlertsForConsumable(snap.ConsumableID)
		if len(resolved) > 0 {
			return &ConsumableAlertSyncResult{Resolved: resolved}
		}
		return nil
	}

	var existingID string
	err := s.DB.QueryRow(`SELECT id FROM consumable_alerts WHERE consumable_id = ? AND status = 'open' LIMIT 1`, snap.ConsumableID).Scan(&existingID)
	msg := buildAlertMessage(level, snap)
	if err == nil && existingID != "" {
		_, _ = s.DB.Exec(
			`UPDATE consumable_alerts SET level = ?, message = ?, quantity = ?, reserved_quantity = ?, updated_at = datetime('now') WHERE id = ?`,
			level, msg, snap.Quantity, snap.ReservedQuantity, existingID,
		)
		return nil
	}

	id := "CAL-" + strings.ToUpper(shortUUID(8))
	var keeperVal any
	if strings.TrimSpace(snap.Keeper) != "" {
		keeperVal = snap.Keeper
	}
	_, _ = s.DB.Exec(
		`INSERT INTO consumable_alerts (id, consumable_id, consumable_name, keeper, level, status, message, quantity, reserved_quantity, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, datetime('now'), datetime('now'))`,
		id, snap.ConsumableID, snap.ConsumableName, keeperVal, level, msg, snap.Quantity, snap.ReservedQuantity,
	)
	created, _ := s.GetAlertByID(id)
	return &ConsumableAlertSyncResult{Created: created}
}

func (s *Store) ResolveAlertsForConsumable(consumableID string) []model.ConsumableAlert {
	rows, err := s.DB.Query(`SELECT id FROM consumable_alerts WHERE consumable_id = ? AND status = 'open'`, consumableID)
	if err != nil {
		return nil
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	var resolved []model.ConsumableAlert
	for _, id := range ids {
		if _, err := s.DB.Exec(`UPDATE consumable_alerts SET status = 'resolved', resolved_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`, id); err == nil {
			if a, _ := s.GetAlertByID(id); a != nil {
				resolved = append(resolved, *a)
			}
		}
	}
	return resolved
}

func (s *Store) ResolveConsumableAlertByID(id string) (*model.ConsumableAlert, error) {
	existing, err := s.GetAlertByID(id)
	if err != nil || existing == nil || existing.Status == "resolved" {
		return nil, err
	}
	if _, err := s.DB.Exec(`UPDATE consumable_alerts SET status = 'resolved', resolved_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`, id); err != nil {
		return nil, err
	}
	return s.GetAlertByID(id)
}

func (s *Store) SetConsumableAlertExternalTodo(alertID, externalID string) {
	_, _ = s.DB.Exec(`UPDATE consumable_alerts SET external_todo_id = ?, updated_at = datetime('now') WHERE id = ?`, externalID, alertID)
}

func (s *Store) PropagateConsumableAlertResult(res *ConsumableAlertSyncResult) {
	if res == nil || s.Todos == nil {
		return
	}
	ctx := context.Background()
	if res.Created != nil && s.GetSystemBooleanSetting("consumableAlertsPushEnabled", true) {
		if todoID := s.Todos.CreateConsumableAlertTodo(ctx, res.Created); todoID != "" {
			s.SetConsumableAlertExternalTodo(res.Created.ID, todoID)
		}
	}
	for i := range res.Resolved {
		s.Todos.ResolveConsumableAlertTodo(ctx, &res.Resolved[i])
	}
}

func (s *Store) PropagateAlertResolution(alert *model.ConsumableAlert) {
	if alert == nil || s.Todos == nil {
		return
	}
	s.Todos.ResolveConsumableAlertTodo(context.Background(), alert)
}
