package repo

import (
	"database/sql"
	"encoding/json"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

type RolePayload struct {
	Name        string
	Scope       string
	Description *string
	Members     []string
}

func parseRoleMembers(raw sql.NullString) []string {
	out := []string{}
	if !raw.Valid || strings.TrimSpace(raw.String) == "" {
		return out
	}
	var arr []string
	if err := json.Unmarshal([]byte(raw.String), &arr); err != nil {
		return out
	}
	for _, entry := range arr {
		if trimmed := strings.TrimSpace(entry); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func (s *Store) ListRoles() ([]model.Role, error) {
	rows, err := s.DB.Query(`SELECT id, name, scope, description, created_at, member_user_ids FROM roles ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.Role{}
	for rows.Next() {
		var r model.Role
		var desc, members sql.NullString
		if err := rows.Scan(&r.ID, &r.Name, &r.Scope, &desc, &r.CreatedAt, &members); err != nil {
			return nil, err
		}
		r.Description = nullStrPtr(desc)
		r.Members = parseRoleMembers(members)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) GetRoleByID(id string) (*model.Role, error) {
	var r model.Role
	var desc, members sql.NullString
	err := s.DB.QueryRow(`SELECT id, name, scope, description, created_at, member_user_ids FROM roles WHERE id = ?`, id).
		Scan(&r.ID, &r.Name, &r.Scope, &desc, &r.CreatedAt, &members)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	r.Description = nullStrPtr(desc)
	r.Members = parseRoleMembers(members)
	return &r, nil
}

func (s *Store) CreateRole(payload RolePayload) (*model.Role, error) {
	id := "ROLE-" + strings.ToUpper(shortUUID(6))
	var membersJSON any
	if len(payload.Members) > 0 {
		b, _ := json.Marshal(payload.Members)
		membersJSON = string(b)
	}
	var desc any
	if payload.Description != nil && strings.TrimSpace(*payload.Description) != "" {
		desc = strings.TrimSpace(*payload.Description)
	}
	if _, err := s.DB.Exec(
		`INSERT INTO roles (id, name, scope, description, member_user_ids, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, payload.Name, payload.Scope, desc, membersJSON,
	); err != nil {
		return nil, err
	}
	return s.GetRoleByID(id)
}

func (s *Store) UpdateRole(id string, payload RolePayload) (*model.Role, error) {
	existing, err := s.GetRoleByID(id)
	if err != nil || existing == nil {
		return nil, err
	}
	var membersJSON any
	if len(payload.Members) > 0 {
		b, _ := json.Marshal(payload.Members)
		membersJSON = string(b)
	}
	var desc any
	if payload.Description != nil && strings.TrimSpace(*payload.Description) != "" {
		desc = strings.TrimSpace(*payload.Description)
	}
	if _, err := s.DB.Exec(
		`UPDATE roles SET name = ?, scope = ?, description = ?, member_user_ids = ?, updated_at = datetime('now') WHERE id = ?`,
		payload.Name, payload.Scope, desc, membersJSON, id,
	); err != nil {
		return nil, err
	}
	return s.GetRoleByID(id)
}

func (s *Store) DeleteRole(id string) (bool, error) {
	res, err := s.DB.Exec(`DELETE FROM roles WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (s *Store) IsUserInAnyRole(userID string) (bool, error) {
	target := strings.TrimSpace(userID)
	if target == "" {
		return false, nil
	}
	roles, err := s.ListRoles()
	if err != nil {
		return false, err
	}
	for _, r := range roles {
		for _, m := range r.Members {
			if strings.TrimSpace(m) == target {
				return true, nil
			}
		}
	}
	return false, nil
}
