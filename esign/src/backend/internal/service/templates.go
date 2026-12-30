package service

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"

	ecrypto "github.com/dootask/esign/internal/crypto"
	"github.com/dootask/esign/internal/pdfengine"
	"github.com/google/uuid"
)

var defaultRolePalette = []string{"#2F7AE5", "#84C56A", "#F5A524", "#9B51E0", "#F04A4A", "#0EA5E9"}

func (s *Service) CreateTemplate(u *UserContext, name, description string, pdfBytes []byte, roles []TemplateRole, variables []TemplateVariable, parentID string) (*Template, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, fmt.Errorf("%w: template name is required", ErrValidation)
	}
	if int64(len(pdfBytes)) > s.cfg.MaxUploadBytes() {
		return nil, fmt.Errorf("%w: PDF exceeds maximum upload size (%d MB)", ErrValidation, s.cfg.MaxUploadMB)
	}

	report, err := pdfengine.ValidateAndInspectPDF(pdfBytes)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrValidation, err)
	}

	code := "TPL-" + strings.ToUpper(uuid.NewString()[:8])
	version := 1
	var copyFields []TemplateField

	if parentID != "" {
		parent, err := s.GetTemplate(u, parentID)
		if err != nil {
			return nil, err
		}
		code = parent.Code
		var maxVer int
		if err := s.db.QueryRow(`SELECT COALESCE(MAX(version), 0) FROM templates WHERE code = ?`, code).Scan(&maxVer); err != nil {
			return nil, err
		}
		version = maxVer + 1
		if len(roles) == 0 {
			roles = parent.Roles
		}
		if len(variables) == 0 {
			variables = parent.Variables
		}
		copyFields = parent.Fields
	}

	if len(roles) == 0 {
		roles = []TemplateRole{
			{RoleKey: "signer_1", RoleLabel: "Signer 1", RoleType: "signer", StepOrder: 1, Color: defaultRolePalette[0]},
		}
	}
	for i := range roles {
		if roles[i].RoleKey == "" {
			roles[i].RoleKey = fmt.Sprintf("role_%d", i+1)
		}
		if roles[i].RoleLabel == "" {
			roles[i].RoleLabel = roles[i].RoleKey
		}
		if roles[i].RoleType != "cc" {
			roles[i].RoleType = "signer"
		}
		if roles[i].StepOrder <= 0 {
			roles[i].StepOrder = 1
		}
		if roles[i].Color == "" {
			roles[i].Color = defaultRolePalette[i%len(defaultRolePalette)]
		}
	}

	id := uuid.NewString()
	sha := ecrypto.SHA256Hex(pdfBytes)
	relPath, err := s.writeStorageFile("templates", id+".pdf", pdfBytes)
	if err != nil {
		return nil, err
	}

	pagesJSON, _ := json.Marshal(report.Pages)
	varsJSON, _ := json.Marshal(variables)
	rolesJSON, _ := json.Marshal(roles)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(`
		INSERT INTO templates (
			id, code, name, description, version, parent_id, status,
			pdf_path, pdf_sha256, page_count, pages_meta_json, variables_json, roles_json,
			created_by, created_by_name, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, id, code, name, strings.TrimSpace(description), version, parentID,
		relPath, sha, report.PageCount, string(pagesJSON), string(varsJSON), string(rolesJSON),
		u.UserID, u.Nickname, now, now)
	if err != nil {
		return nil, err
	}

	for idx, f := range copyFields {
		if f.Page > report.PageCount {
			continue
		}
		reqInt := 0
		if f.Required {
			reqInt = 1
		}
		_, err = tx.Exec(`
			INSERT INTO template_fields (
				id, template_id, role_key, role_label, role_color, field_type, label,
				page, x, y, w, h, required, max_length, prefill_var, default_value, sort_order
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, uuid.NewString(), id, f.RoleKey, f.RoleLabel, f.RoleColor, f.FieldType, f.Label,
			f.Page, f.X, f.Y, f.W, f.H, reqInt, f.MaxLength, f.PrefillVar, f.DefaultValue, idx)
		if err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return s.GetTemplate(u, id)
}

func (s *Service) ListTemplates(u *UserContext, includeDisabled bool) ([]Template, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	query := `
		SELECT id, code, name, description, version, parent_id, status,
		       pdf_sha256, page_count, pages_meta_json, variables_json, roles_json,
		       created_by, created_by_name, created_at, updated_at
		FROM templates
	`
	if !includeDisabled {
		query += ` WHERE status = 'active'`
	}
	query += ` ORDER BY updated_at DESC`

	rows, err := s.db.Query(query)
	if err != nil {
		return nil, err
	}

	out := make([]Template, 0)
	for rows.Next() {
		t, err := scanTemplateRow(rows)
		if err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, *t)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	for i := range out {
		fields, err := s.listTemplateFields(out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Fields = fields
	}
	return out, nil
}

func (s *Service) GetTemplate(u *UserContext, id string) (*Template, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	row := s.db.QueryRow(`
		SELECT id, code, name, description, version, parent_id, status,
		       pdf_sha256, page_count, pages_meta_json, variables_json, roles_json,
		       created_by, created_by_name, created_at, updated_at
		FROM templates WHERE id = ?
	`, id)
	t, err := scanTemplateSingle(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	fields, err := s.listTemplateFields(t.ID)
	if err != nil {
		return nil, err
	}
	t.Fields = fields
	return t, nil
}

func (s *Service) GetTemplatePDFBytes(u *UserContext, id string) ([]byte, string, error) {
	if u == nil {
		return nil, "", ErrForbidden
	}
	var pdfPath, name string
	if err := s.db.QueryRow(`SELECT pdf_path, name FROM templates WHERE id = ?`, id).Scan(&pdfPath, &name); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, "", ErrNotFound
		}
		return nil, "", err
	}
	data, err := s.readStorageFile(pdfPath)
	return data, name, err
}

func (s *Service) UpdateTemplateDesigner(u *UserContext, id, name, description string, roles []TemplateRole, variables []TemplateVariable, fields []TemplateField) (*Template, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	tpl, err := s.GetTemplate(u, id)
	if err != nil {
		return nil, err
	}
	if !u.HasRole("admin") && !u.HasRole("template_admin") && tpl.CreatedBy != u.UserID {
		return nil, ErrForbidden
	}

	if strings.TrimSpace(name) == "" {
		name = tpl.Name
	}
	if len(roles) == 0 {
		roles = tpl.Roles
	}

	roleColorMap := make(map[string]TemplateRole, len(roles))
	for i := range roles {
		if roles[i].Color == "" {
			roles[i].Color = defaultRolePalette[i%len(defaultRolePalette)]
		}
		if roles[i].StepOrder <= 0 {
			roles[i].StepOrder = 1
		}
		if roles[i].RoleType != "cc" {
			roles[i].RoleType = "signer"
		}
		roleColorMap[roles[i].RoleKey] = roles[i]
	}

	rolesJSON, _ := json.Marshal(roles)
	varsJSON, _ := json.Marshal(variables)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`
		UPDATE templates SET name = ?, description = ?, roles_json = ?, variables_json = ?, updated_at = ?
		WHERE id = ?
	`, strings.TrimSpace(name), strings.TrimSpace(description), string(rolesJSON), string(varsJSON), now, id); err != nil {
		return nil, err
	}

	if _, err := tx.Exec(`DELETE FROM template_fields WHERE template_id = ?`, id); err != nil {
		return nil, err
	}

	for idx, f := range fields {
		if !isValidFieldType(f.FieldType) {
			return nil, fmt.Errorf("%w: invalid field type %q", ErrValidation, f.FieldType)
		}
		if f.Page < 1 || f.Page > tpl.PageCount {
			return nil, fmt.Errorf("%w: field page %d out of range 1..%d", ErrValidation, f.Page, tpl.PageCount)
		}
		fid := strings.TrimSpace(f.ID)
		if fid == "" {
			fid = uuid.NewString()
		}
		roleInfo := roleColorMap[f.RoleKey]
		roleLabel := f.RoleLabel
		if roleLabel == "" {
			roleLabel = roleInfo.RoleLabel
		}
		roleColor := f.RoleColor
		if roleColor == "" {
			roleColor = roleInfo.Color
		}
		if roleColor == "" {
			roleColor = defaultRolePalette[0]
		}
		reqInt := 0
		if f.Required {
			reqInt = 1
		}
		maxLen := f.MaxLength
		if maxLen <= 0 {
			maxLen = 120
		}
		_, err := tx.Exec(`
			INSERT INTO template_fields (
				id, template_id, role_key, role_label, role_color, field_type, label,
				page, x, y, w, h, required, max_length, prefill_var, default_value, sort_order
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, fid, id, f.RoleKey, roleLabel, roleColor, f.FieldType, strings.TrimSpace(f.Label),
			f.Page, f.X, f.Y, f.W, f.H, reqInt, maxLen, strings.TrimSpace(f.PrefillVar), strings.TrimSpace(f.DefaultValue), idx)
		if err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetTemplate(u, id)
}

func (s *Service) SetTemplateStatus(u *UserContext, id, status string) error {
	if u == nil {
		return ErrForbidden
	}
	if status != "active" && status != "disabled" {
		return fmt.Errorf("%w: invalid status", ErrValidation)
	}
	tpl, err := s.GetTemplate(u, id)
	if err != nil {
		return err
	}
	if !u.HasRole("admin") && !u.HasRole("template_admin") && tpl.CreatedBy != u.UserID {
		return ErrForbidden
	}
	_, err = s.db.Exec(`UPDATE templates SET status = ?, updated_at = ? WHERE id = ?`, status, nowUTC(), id)
	return err
}

func (s *Service) CloneTemplateNewVersion(u *UserContext, parentID, newName string) (*Template, error) {
	parent, err := s.GetTemplate(u, parentID)
	if err != nil {
		return nil, err
	}
	pdfBytes, _, err := s.GetTemplatePDFBytes(u, parentID)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(newName)
	if name == "" {
		name = parent.Name
	}
	return s.CreateTemplate(u, name, parent.Description, pdfBytes, parent.Roles, parent.Variables, parentID)
}

// ValidateTemplate checks missing signer fields, out-of-bounds geometry, and field overlaps.
func (s *Service) ValidateTemplate(u *UserContext, id string) (*TemplateValidationResult, error) {
	tpl, err := s.GetTemplate(u, id)
	if err != nil {
		return nil, err
	}
	return ValidateTemplateObject(tpl), nil
}

func ValidateTemplateObject(tpl *Template) *TemplateValidationResult {
	res := &TemplateValidationResult{
		Valid:    true,
		Errors:   make([]ValidationIssue, 0),
		Warnings: make([]ValidationIssue, 0),
	}

	signerRoles := make(map[string]TemplateRole)
	for _, r := range tpl.Roles {
		if r.RoleType == "signer" {
			signerRoles[r.RoleKey] = r
		}
	}
	if len(signerRoles) == 0 {
		res.Errors = append(res.Errors, ValidationIssue{
			Severity: "error",
			Code:     "NO_SIGNER_ROLE",
			Message:  "At least one signer role must be defined",
		})
	}

	roleFieldCount := make(map[string]int)
	for _, f := range tpl.Fields {
		roleFieldCount[f.RoleKey]++
		if f.Page < 1 || f.Page > tpl.PageCount {
			res.Errors = append(res.Errors, ValidationIssue{
				Severity: "error",
				Code:     "PAGE_OUT_OF_RANGE",
				FieldID:  f.ID,
				Page:     f.Page,
				Message:  fmt.Sprintf("Field %q references invalid page %d", f.Label, f.Page),
			})
		}
		if f.X < 0 || f.Y < 0 || f.W <= 0.01 || f.H <= 0.01 || f.X+f.W > 1.001 || f.Y+f.H > 1.001 {
			res.Errors = append(res.Errors, ValidationIssue{
				Severity: "error",
				Code:     "FIELD_OUT_OF_BOUNDS",
				FieldID:  f.ID,
				Page:     f.Page,
				Message:  fmt.Sprintf("Field %q on page %d exceeds page bounds [0..1]", f.Label, f.Page),
			})
		}
	}

	for rk, role := range signerRoles {
		if roleFieldCount[rk] == 0 {
			res.Errors = append(res.Errors, ValidationIssue{
				Severity: "error",
				Code:     "ROLE_MISSING_FIELDS",
				Message:  fmt.Sprintf("Signer role %q (%s) has no assigned fields", role.RoleLabel, rk),
			})
		}
	}

	// Check pairwise overlaps on the same page
	for i := 0; i < len(tpl.Fields); i++ {
		for j := i + 1; j < len(tpl.Fields); j++ {
			a, b := tpl.Fields[i], tpl.Fields[j]
			if a.Page != b.Page {
				continue
			}
			overlapW := math.Min(a.X+a.W, b.X+b.W) - math.Max(a.X, b.X)
			overlapH := math.Min(a.Y+a.H, b.Y+b.H) - math.Max(a.Y, b.Y)
			if overlapW > 0.005 && overlapH > 0.005 {
				res.Warnings = append(res.Warnings, ValidationIssue{
					Severity: "warning",
					Code:     "FIELD_OVERLAP",
					FieldID:  a.ID,
					Page:     a.Page,
					Message:  fmt.Sprintf("Fields %q and %q overlap on page %d", a.Label, b.Label, a.Page),
				})
			}
		}
	}

	res.Valid = len(res.Errors) == 0
	return res
}

func (s *Service) listTemplateFields(templateID string) ([]TemplateField, error) {
	rows, err := s.db.Query(`
		SELECT id, template_id, role_key, role_label, role_color, field_type, label,
		       page, x, y, w, h, required, max_length, prefill_var, default_value, sort_order
		FROM template_fields
		WHERE template_id = ?
		ORDER BY page ASC, sort_order ASC
	`, templateID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]TemplateField, 0)
	for rows.Next() {
		var f TemplateField
		var req int
		if err := rows.Scan(&f.ID, &f.TemplateID, &f.RoleKey, &f.RoleLabel, &f.RoleColor, &f.FieldType, &f.Label,
			&f.Page, &f.X, &f.Y, &f.W, &f.H, &req, &f.MaxLength, &f.PrefillVar, &f.DefaultValue, &f.SortOrder); err != nil {
			return nil, err
		}
		f.Required = req == 1
		out = append(out, f)
	}
	return out, nil
}

func scanTemplateRow(rows *sql.Rows) (*Template, error) {
	var t Template
	var pagesJSON, varsJSON, rolesJSON string
	if err := rows.Scan(
		&t.ID, &t.Code, &t.Name, &t.Description, &t.Version, &t.ParentID, &t.Status,
		&t.PDFSHA256, &t.PageCount, &pagesJSON, &varsJSON, &rolesJSON,
		&t.CreatedBy, &t.CreatedByName, &t.CreatedAt, &t.UpdatedAt,
	); err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(pagesJSON), &t.Pages)
	_ = json.Unmarshal([]byte(varsJSON), &t.Variables)
	_ = json.Unmarshal([]byte(rolesJSON), &t.Roles)
	if t.Pages == nil {
		t.Pages = []pdfengine.PageMeta{}
	}
	if t.Variables == nil {
		t.Variables = []TemplateVariable{}
	}
	if t.Roles == nil {
		t.Roles = []TemplateRole{}
	}
	return &t, nil
}

func scanTemplateSingle(row *sql.Row) (*Template, error) {
	var t Template
	var pagesJSON, varsJSON, rolesJSON string
	if err := row.Scan(
		&t.ID, &t.Code, &t.Name, &t.Description, &t.Version, &t.ParentID, &t.Status,
		&t.PDFSHA256, &t.PageCount, &pagesJSON, &varsJSON, &rolesJSON,
		&t.CreatedBy, &t.CreatedByName, &t.CreatedAt, &t.UpdatedAt,
	); err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(pagesJSON), &t.Pages)
	_ = json.Unmarshal([]byte(varsJSON), &t.Variables)
	_ = json.Unmarshal([]byte(rolesJSON), &t.Roles)
	if t.Pages == nil {
		t.Pages = []pdfengine.PageMeta{}
	}
	if t.Variables == nil {
		t.Variables = []TemplateVariable{}
	}
	if t.Roles == nil {
		t.Roles = []TemplateRole{}
	}
	return &t, nil
}

func isValidFieldType(ft string) bool {
	switch ft {
	case "signature", "name", "date", "text", "checkbox", "seal":
		return true
	default:
		return false
	}
}
