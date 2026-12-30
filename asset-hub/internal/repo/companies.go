package repo

import (
	"database/sql"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

type CompanyPayload struct {
	Name        string
	Code        string
	Description *string
}

func (s *Store) ListCompanies() ([]model.Company, error) {
	rows, err := s.DB.Query(`SELECT id, name, code, description, created_at FROM companies ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.Company{}
	for rows.Next() {
		var c model.Company
		var desc sql.NullString
		if err := rows.Scan(&c.ID, &c.Name, &c.Code, &desc, &c.CreatedAt); err != nil {
			return nil, err
		}
		c.Description = nullStrPtr(desc)
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) GetCompanyByID(id string) (*model.Company, error) {
	var c model.Company
	var desc sql.NullString
	err := s.DB.QueryRow(`SELECT id, name, code, description, created_at FROM companies WHERE id = ?`, id).
		Scan(&c.ID, &c.Name, &c.Code, &desc, &c.CreatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	c.Description = nullStrPtr(desc)
	return &c, nil
}

func (s *Store) GetCompanyByCode(code string) (*model.Company, error) {
	var c model.Company
	var desc sql.NullString
	err := s.DB.QueryRow(`SELECT id, name, code, description, created_at FROM companies WHERE code = ?`, code).
		Scan(&c.ID, &c.Name, &c.Code, &desc, &c.CreatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	c.Description = nullStrPtr(desc)
	return &c, nil
}

func (s *Store) CreateCompany(payload CompanyPayload) (*model.Company, error) {
	id := "COMP-" + strings.ToUpper(shortUUID(6))
	var desc any
	if payload.Description != nil && strings.TrimSpace(*payload.Description) != "" {
		d := strings.TrimSpace(*payload.Description)
		desc = d
	}
	if _, err := s.DB.Exec(
		`INSERT INTO companies (id, name, code, description, created_at, updated_at)
		 VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, payload.Name, payload.Code, desc,
	); err != nil {
		return nil, err
	}
	return s.GetCompanyByID(id)
}

func (s *Store) UpdateCompany(id string, payload CompanyPayload) (*model.Company, error) {
	existing, err := s.GetCompanyByID(id)
	if err != nil || existing == nil {
		return nil, err
	}
	var desc any
	if payload.Description != nil && strings.TrimSpace(*payload.Description) != "" {
		d := strings.TrimSpace(*payload.Description)
		desc = d
	}
	if _, err := s.DB.Exec(
		`UPDATE companies SET name = ?, code = ?, description = ?, updated_at = datetime('now') WHERE id = ?`,
		payload.Name, payload.Code, desc, id,
	); err != nil {
		return nil, err
	}
	return s.GetCompanyByID(id)
}

func (s *Store) DeleteCompany(id string) (bool, error) {
	res, err := s.DB.Exec(`DELETE FROM companies WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (s *Store) CountAssetsForCompany(code string) (int, error) {
	var count int
	err := s.DB.QueryRow(`SELECT COUNT(1) FROM assets WHERE company_code = ? AND deleted_at IS NULL`, code).Scan(&count)
	return count, err
}

func (s *Store) CountConsumablesForCompany(code string) (int, error) {
	var count int
	err := s.DB.QueryRow(`SELECT COUNT(1) FROM consumables WHERE company_code = ? AND deleted_at IS NULL`, code).Scan(&count)
	return count, err
}
