package repo

import (
	"database/sql"
	"encoding/json"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

type ReportViewPayload struct {
	Name       string
	DataSource string
	Fields     []string
	Filters    map[string]any
}

func scanReportView(scanner interface{ Scan(dest ...any) error }) (*model.ReportView, error) {
	var r model.ReportView
	var fieldsRaw string
	var filters sql.NullString
	if err := scanner.Scan(&r.ID, &r.Name, &r.DataSource, &fieldsRaw, &filters, &r.CreatedAt); err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(fieldsRaw), &r.Fields)
	if r.Fields == nil {
		r.Fields = []string{}
	}
	r.Filters = parseJSONMap(filters)
	return &r, nil
}

func (s *Store) ListReportViews() ([]model.ReportView, error) {
	rows, err := s.DB.Query(`SELECT id, name, data_source, fields, filters, created_at FROM report_views ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.ReportView{}
	for rows.Next() {
		r, err := scanReportView(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *r)
	}
	return out, rows.Err()
}

func (s *Store) GetReportViewByID(id string) (*model.ReportView, error) {
	r, err := scanReportView(s.DB.QueryRow(`SELECT id, name, data_source, fields, filters, created_at FROM report_views WHERE id = ? LIMIT 1`, id))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return r, err
}

func (s *Store) CreateReportView(payload ReportViewPayload) (*model.ReportView, error) {
	id := "RV-" + strings.ToUpper(shortUUID(6))
	fieldsJSON, _ := json.Marshal(payload.Fields)
	if _, err := s.DB.Exec(
		`INSERT INTO report_views (id, name, data_source, fields, filters, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, payload.Name, payload.DataSource, string(fieldsJSON), marshalJSONNullable(payload.Filters),
	); err != nil {
		return nil, err
	}
	return s.GetReportViewByID(id)
}

func (s *Store) UpdateReportView(id string, payload ReportViewPayload) (*model.ReportView, error) {
	existing, err := s.GetReportViewByID(id)
	if err != nil || existing == nil {
		return nil, err
	}
	fieldsJSON, _ := json.Marshal(payload.Fields)
	if _, err := s.DB.Exec(
		`UPDATE report_views SET name = ?, data_source = ?, fields = ?, filters = ?, updated_at = datetime('now') WHERE id = ?`,
		payload.Name, payload.DataSource, string(fieldsJSON), marshalJSONNullable(payload.Filters), id,
	); err != nil {
		return nil, err
	}
	return s.GetReportViewByID(id)
}

func (s *Store) DeleteReportView(id string) (bool, error) {
	res, err := s.DB.Exec(`DELETE FROM report_views WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}
