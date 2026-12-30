package repo

import (
	"database/sql"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

type CreateInventoryTaskPayload struct {
	Name        string
	Scope       string
	Filters     map[string]any
	Owner       string
	Status      string
	Description string
}

func scanInventoryTask(scanner interface{ Scan(dest ...any) error }) (*model.InventoryTask, error) {
	var t model.InventoryTask
	var scope, filters, owner, desc sql.NullString
	if err := scanner.Scan(&t.ID, &t.Name, &scope, &filters, &owner, &t.Status, &desc, &t.CreatedAt); err != nil {
		return nil, err
	}
	t.Scope = nullStrPtr(scope)
	t.Filters = parseJSONMap(filters)
	t.Owner = nullStrPtr(owner)
	t.Description = nullStrPtr(desc)
	return &t, nil
}

func (s *Store) ListInventoryTasks() ([]model.InventoryTask, error) {
	rows, err := s.DB.Query(`SELECT id, name, scope, filters, owner, status, description, created_at FROM asset_inventory_tasks ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.InventoryTask{}
	for rows.Next() {
		t, err := scanInventoryTask(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *t)
	}
	return out, rows.Err()
}

func (s *Store) GetInventoryTaskByID(id string) (*model.InventoryTask, error) {
	t, err := scanInventoryTask(s.DB.QueryRow(`SELECT id, name, scope, filters, owner, status, description, created_at FROM asset_inventory_tasks WHERE id = ? LIMIT 1`, id))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return t, err
}

func (s *Store) CreateInventoryTask(payload CreateInventoryTaskPayload) (*model.InventoryTask, error) {
	id := "INV-" + strings.ToUpper(shortUUID(6))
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
	if _, err := s.DB.Exec(
		`INSERT INTO asset_inventory_tasks (id, name, scope, filters, owner, status, description, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, payload.Name, scopeVal, marshalJSONNullable(payload.Filters), ownerVal, status, descVal,
	); err != nil {
		return nil, err
	}
	return s.GetInventoryTaskByID(id)
}

func (s *Store) UpdateInventoryTaskStatus(id, status string) (*model.InventoryTask, error) {
	existing, err := s.GetInventoryTaskByID(id)
	if err != nil || existing == nil {
		return nil, err
	}
	if _, err := s.DB.Exec(`UPDATE asset_inventory_tasks SET status = ?, updated_at = datetime('now') WHERE id = ?`, status, id); err != nil {
		return nil, err
	}
	return s.GetInventoryTaskByID(id)
}
