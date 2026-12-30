package service

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dootask/paperless/internal/model"
)

// Dashboard, Expiring Renewals, OCR Queue & Reports

func (s *Service) GetDashboard(user *model.User) (*model.DashboardStats, error) {
	docs, _, err := s.ListDocuments(user, DocumentFilter{Page: 1, PageSize: 1000})
	if err != nil {
		return nil, err
	}
	stats := &model.DashboardStats{
		Storage: s.GetStorageStatus(),
	}
	for _, d := range docs {
		stats.TotalDocuments++
		switch d.Status {
		case model.DocStatusInbox:
			stats.InboxCount++
		case model.DocStatusPendingReview:
			stats.PendingReview++
		case model.DocStatusActive:
			stats.ActiveCount++
		case model.DocStatusExpired:
			stats.ExpiredCount++
		}
		if d.DaysUntilExpiry != nil {
			days := *d.DaysUntilExpiry
			if days < 0 && d.Status != model.DocStatusExpired {
				stats.ExpiredCount++
			} else if days >= 0 && days <= 7 {
				stats.Expiring7Days++
				stats.Expiring30Days++
				stats.Expiring60Days++
			} else if days > 7 && days <= 30 {
				stats.Expiring30Days++
				stats.Expiring60Days++
			} else if days > 30 && days <= 60 {
				stats.Expiring60Days++
			}
		}
		if d.CustodyStatus == model.CustodyCheckedOut || d.CustodyStatus == model.CustodyPendingInspect {
			stats.CheckedOutCount++
		}
		stats.ActiveHolds += d.ActiveHoldCount
		stats.TotalPages += d.TotalPages
		stats.IndexedPages += d.IndexedPages
		if d.IndexedPages < d.TotalPages {
			stats.OCRQueueCount++
		}
	}
	if stats.TotalPages > 0 {
		stats.OCRCoveragePct = float64(int(float64(stats.IndexedPages)/float64(stats.TotalPages)*1000)) / 10.0
	}

	now := nowUTC()
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM loans WHERE status = 'overdue' OR (status = 'active' AND due_at < ?)`, now).Scan(&stats.OverdueLoans)
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM access_grants WHERE revoked_at = '' AND expires_at > ?`, now).Scan(&stats.ActiveGrants)
	return stats, nil
}

type ExpiringGroup struct {
	Expired    []model.Document `json:"expired"`
	Within7d   []model.Document `json:"within_7d"`
	Within30d  []model.Document `json:"within_30d"`
	Within60d  []model.Document `json:"within_60d"`
	Permanent  []model.Document `json:"permanent"`
	SampleNote string           `json:"sample_note"`
}

func (s *Service) ListExpiring(user *model.User, fondID string, withinDays int) (*ExpiringGroup, error) {
	docs, _, err := s.ListDocuments(user, DocumentFilter{
		FondID:   fondID,
		Sort:     "expiry_asc",
		Page:     1,
		PageSize: 500,
	})
	if err != nil {
		return nil, err
	}
	grp := &ExpiringGroup{
		Expired:    []model.Document{},
		Within7d:   []model.Document{},
		Within30d:  []model.Document{},
		Within60d:  []model.Document{},
		Permanent:  []model.Document{},
		SampleNote: "Excludes archived and superseded records; based on UTC calendar date comparison.",
	}
	for _, d := range docs {
		if d.Status == model.DocStatusArchived || d.Status == model.DocStatusSuperseded {
			continue
		}
		if d.IsPermanent {
			grp.Permanent = append(grp.Permanent, d)
			continue
		}
		if d.Status == model.DocStatusExpired || (d.DaysUntilExpiry != nil && *d.DaysUntilExpiry < 0) {
			grp.Expired = append(grp.Expired, d)
			continue
		}
		if d.DaysUntilExpiry == nil {
			continue
		}
		days := *d.DaysUntilExpiry
		if withinDays > 0 && days > withinDays {
			continue
		}
		switch {
		case days <= 7:
			grp.Within7d = append(grp.Within7d, d)
		case days <= 30:
			grp.Within30d = append(grp.Within30d, d)
		case days <= 60:
			grp.Within60d = append(grp.Within60d, d)
		}
	}
	return grp, nil
}

type OCRQueueItem struct {
	DocumentID   string `json:"document_id"`
	RevisionID   string `json:"revision_id"`
	DocNo        string `json:"doc_no"`
	Title        string `json:"title"`
	FondName     string `json:"fond_name"`
	Status       string `json:"status"`
	TotalPages   int    `json:"total_pages"`
	IndexedPages int    `json:"indexed_pages"`
	OCRStatus    string `json:"ocr_status"`
	MissingPages []int  `json:"missing_pages"`
}

func (s *Service) ListOCRQueue(user *model.User) ([]OCRQueueItem, error) {
	docs, _, err := s.ListDocuments(user, DocumentFilter{Sort: "ocr_asc", Page: 1, PageSize: 500})
	if err != nil {
		return nil, err
	}
	out := []OCRQueueItem{}
	for _, d := range docs {
		if d.IndexedPages >= d.TotalPages {
			continue
		}
		missing := []int{}
		if rows, qErr := s.Store.DB.Query(
			`SELECT page_no FROM page_text WHERE revision_id = ? AND TRIM(text_content) = '' ORDER BY page_no ASC`,
			d.CurrentRevisionID,
		); qErr == nil {
			for rows.Next() {
				var p int
				if rows.Scan(&p) == nil {
					missing = append(missing, p)
				}
			}
			rows.Close()
		}
		out = append(out, OCRQueueItem{
			DocumentID:   d.ID,
			RevisionID:   d.CurrentRevisionID,
			DocNo:        d.DocNo,
			Title:        d.Title,
			FondName:     d.FondName,
			Status:       d.Status,
			TotalPages:   d.TotalPages,
			IndexedPages: d.IndexedPages,
			OCRStatus:    d.OCRStatus,
			MissingPages: missing,
		})
	}
	return out, nil
}

// Fonds, Templates, Tags, Role Bindings, Saved Views & Audit Logs

func (s *Service) ListFonds(user *model.User) ([]model.Fond, error) {
	sc := s.ResolveScope(user)
	rows, err := s.Store.DB.Query(
		`SELECT f.id, f.code, f.name, f.legal_entity, f.department_id, f.department_name, f.default_retention_years,
		        f.description, f.is_active, f.version, f.created_at, f.updated_at,
		        (SELECT COUNT(*) FROM documents d WHERE d.fond_id = f.id) as doc_cnt
		 FROM fonds f ORDER BY f.created_at ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Fond{}
	for rows.Next() {
		var f model.Fond
		var active int
		if rows.Scan(&f.ID, &f.Code, &f.Name, &f.LegalEntity, &f.DepartmentID, &f.DepartmentName, &f.DefaultRetentionYears,
			&f.Description, &active, &f.Version, &f.CreatedAt, &f.UpdatedAt, &f.DocCount) == nil {
			f.IsActive = active == 1
			if !sc.IsAdmin && !sc.IsArchivist {
				// Avoid leaking hidden doc counts to restricted users
				f.DocCount = 0
			}
			out = append(out, f)
		}
	}
	return out, nil
}

type CreateFondInput struct {
	Code                  string `json:"code"`
	Name                  string `json:"name"`
	LegalEntity           string `json:"legal_entity"`
	DepartmentID          int    `json:"department_id"`
	DepartmentName        string `json:"department_name"`
	DefaultRetentionYears int    `json:"default_retention_years"`
	Description           string `json:"description"`
}

func (s *Service) CreateFond(user *model.User, in CreateFondInput) (*model.Fond, error) {
	sc := s.ResolveScope(user)
	if !sc.IsAdmin && !sc.IsArchivist {
		return nil, NewAppError(403, "forbidden", "Only administrators or archivists can manage fonds")
	}
	in.Name = strings.TrimSpace(in.Name)
	in.LegalEntity = strings.TrimSpace(in.LegalEntity)
	if in.Name == "" || in.LegalEntity == "" {
		return nil, NewAppError(422, "invalid_request", "Fond name and legal entity are required")
	}
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	if code == "" {
		code = "FND-" + strings.ToUpper(randomHex(3))
	}
	if in.DefaultRetentionYears <= 0 {
		in.DefaultRetentionYears = 10
	}
	id := newID("fond")
	now := nowUTC()
	if _, err := s.Store.DB.Exec(
		`INSERT INTO fonds(id, code, name, legal_entity, department_id, department_name, default_retention_years, description, is_active, version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
		id, code, in.Name, in.LegalEntity, in.DepartmentID, strings.TrimSpace(in.DepartmentName), in.DefaultRetentionYears, strings.TrimSpace(in.Description), now, now,
	); err != nil {
		return nil, NewAppError(409, "duplicate_code", "Fond code already exists")
	}
	s.RecordAudit(nil, user, "fond.create", "fond", id, code+" "+in.Name, "", "active", in.LegalEntity, "ui", "")
	return &model.Fond{
		ID:                    id,
		Code:                  code,
		Name:                  in.Name,
		LegalEntity:           in.LegalEntity,
		DepartmentID:          in.DepartmentID,
		DepartmentName:        strings.TrimSpace(in.DepartmentName),
		DefaultRetentionYears: in.DefaultRetentionYears,
		Description:           strings.TrimSpace(in.Description),
		IsActive:              true,
		Version:               1,
		CreatedAt:             now,
		UpdatedAt:             now,
	}, nil
}

func (s *Service) ListTemplates() ([]model.Template, error) {
	rows, err := s.Store.DB.Query(
		`SELECT id, code, name, category, default_security_level, default_retention_years, reminder_days_json, required_fields_json, is_active, version, created_at, updated_at
		 FROM templates ORDER BY created_at ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Template{}
	for rows.Next() {
		var t model.Template
		var remJSON, reqJSON string
		var active int
		if rows.Scan(&t.ID, &t.Code, &t.Name, &t.Category, &t.DefaultSecurityLevel, &t.DefaultRetentionYears, &remJSON, &reqJSON, &active, &t.Version, &t.CreatedAt, &t.UpdatedAt) == nil {
			t.IsActive = active == 1
			_ = json.Unmarshal([]byte(remJSON), &t.ReminderDays)
			_ = json.Unmarshal([]byte(reqJSON), &t.RequiredFields)
			out = append(out, t)
		}
	}
	return out, nil
}

type CreateTemplateInput struct {
	Code                  string   `json:"code"`
	Name                  string   `json:"name"`
	Category              string   `json:"category"`
	DefaultSecurityLevel  string   `json:"default_security_level"`
	DefaultRetentionYears int      `json:"default_retention_years"`
	ReminderDays          []int    `json:"reminder_days"`
	RequiredFields        []string `json:"required_fields"`
}

func (s *Service) CreateTemplate(user *model.User, in CreateTemplateInput) (*model.Template, error) {
	sc := s.ResolveScope(user)
	if !sc.IsAdmin && !sc.IsArchivist {
		return nil, NewAppError(403, "forbidden", "Only administrators or archivists can manage templates")
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Category = strings.TrimSpace(in.Category)
	if in.Name == "" || in.Category == "" {
		return nil, NewAppError(422, "invalid_request", "Template name and category are required")
	}
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	if code == "" {
		code = "TPL-" + strings.ToUpper(randomHex(3))
	}
	if !model.IsValidSecurityLevel(in.DefaultSecurityLevel) {
		in.DefaultSecurityLevel = model.SecurityInternal
	}
	if in.DefaultRetentionYears <= 0 {
		in.DefaultRetentionYears = 10
	}
	if len(in.ReminderDays) == 0 {
		in.ReminderDays = []int{60, 30, 7, 1}
	}
	if len(in.RequiredFields) == 0 {
		in.RequiredFields = []string{"cert_no", "issuer", "expiry_date"}
	}
	remJSON, _ := json.Marshal(in.ReminderDays)
	reqJSON, _ := json.Marshal(in.RequiredFields)
	id := newID("tpl")
	now := nowUTC()
	if _, err := s.Store.DB.Exec(
		`INSERT INTO templates(id, code, name, category, default_security_level, default_retention_years, reminder_days_json, required_fields_json, is_active, version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
		id, code, in.Name, in.Category, in.DefaultSecurityLevel, in.DefaultRetentionYears, string(remJSON), string(reqJSON), now, now,
	); err != nil {
		return nil, NewAppError(409, "duplicate_code", "Template code already exists")
	}
	s.RecordAudit(nil, user, "template.create", "template", id, code+" "+in.Name, "", "active", in.Category, "ui", "")
	return &model.Template{
		ID:                    id,
		Code:                  code,
		Name:                  in.Name,
		Category:              in.Category,
		DefaultSecurityLevel:  in.DefaultSecurityLevel,
		DefaultRetentionYears: in.DefaultRetentionYears,
		ReminderDays:          in.ReminderDays,
		RequiredFields:        in.RequiredFields,
		IsActive:              true,
		Version:               1,
		CreatedAt:             now,
		UpdatedAt:             now,
	}, nil
}

func (s *Service) ListTags() ([]model.Tag, error) {
	rows, err := s.Store.DB.Query(
		`SELECT t.id, t.name, t.color, t.created_at,
		        (SELECT COUNT(*) FROM document_tags dt WHERE dt.tag_id = t.id) AS cnt
		 FROM tags t ORDER BY cnt DESC, t.name ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Tag{}
	for rows.Next() {
		var t model.Tag
		if rows.Scan(&t.ID, &t.Name, &t.Color, &t.CreatedAt, &t.UsageCount) == nil {
			out = append(out, t)
		}
	}
	return out, nil
}

func (s *Service) ListRoleBindings(user *model.User) ([]model.RoleBinding, error) {
	sc := s.ResolveScope(user)
	if !sc.IsAdmin && !sc.IsArchivist {
		return []model.RoleBinding{}, nil
	}
	rows, err := s.Store.DB.Query(
		`SELECT rb.id, rb.user_id, rb.user_name, rb.role, rb.fond_id, COALESCE(f.name,''), rb.max_security_level, rb.department_id, rb.created_at
		 FROM role_bindings rb LEFT JOIN fonds f ON f.id = rb.fond_id ORDER BY rb.created_at DESC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.RoleBinding{}
	for rows.Next() {
		var r model.RoleBinding
		if rows.Scan(&r.ID, &r.UserID, &r.UserName, &r.Role, &r.FondID, &r.FondName, &r.MaxSecurityLevel, &r.DepartmentID, &r.CreatedAt) == nil {
			out = append(out, r)
		}
	}
	return out, nil
}

type UpsertRoleBindingInput struct {
	UserID           int64  `json:"user_id"`
	UserName         string `json:"user_name"`
	Role             string `json:"role"`
	FondID           string `json:"fond_id"`
	MaxSecurityLevel string `json:"max_security_level"`
	DepartmentID     int    `json:"department_id"`
}

func (s *Service) UpsertRoleBinding(user *model.User, in UpsertRoleBindingInput) (*model.RoleBinding, error) {
	sc := s.ResolveScope(user)
	if !sc.IsAdmin {
		return nil, NewAppError(403, "forbidden", "Only vault administrators can manage role bindings")
	}
	if in.UserID <= 0 {
		return nil, NewAppError(422, "invalid_request", "Member is required")
	}
	validRoles := map[string]bool{
		model.RoleAdmin: true, model.RoleArchivist: true, model.RoleOwner: true,
		model.RoleViewer: true, model.RoleExporter: true, model.RoleAuditor: true,
	}
	if !validRoles[in.Role] {
		return nil, NewAppError(422, "invalid_request", "Invalid role")
	}
	if !model.IsValidSecurityLevel(in.MaxSecurityLevel) {
		in.MaxSecurityLevel = model.SecurityInternal
	}
	if strings.TrimSpace(in.UserName) == "" {
		in.UserName = fmt.Sprintf("Member #%d", in.UserID)
	}
	id := newID("rb")
	now := nowUTC()
	if _, err := s.Store.DB.Exec(
		`INSERT INTO role_bindings(id, user_id, user_name, role, fond_id, max_security_level, department_id, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user_id, role, fond_id) DO UPDATE SET user_name=excluded.user_name, max_security_level=excluded.max_security_level, department_id=excluded.department_id`,
		id, in.UserID, in.UserName, in.Role, in.FondID, in.MaxSecurityLevel, in.DepartmentID, now,
	); err != nil {
		return nil, err
	}
	s.RecordAudit(nil, user, "role_binding.upsert", "role_binding", id, fmt.Sprintf("%s -> %s (%s)", in.UserName, in.Role, in.MaxSecurityLevel), "", in.Role, "role binding updated", "ui", "")
	return &model.RoleBinding{
		ID:               id,
		UserID:           in.UserID,
		UserName:         in.UserName,
		Role:             in.Role,
		FondID:           in.FondID,
		MaxSecurityLevel: in.MaxSecurityLevel,
		DepartmentID:     in.DepartmentID,
		CreatedAt:        now,
	}, nil
}

func (s *Service) DeleteRoleBinding(user *model.User, id string) error {
	sc := s.ResolveScope(user)
	if !sc.IsAdmin {
		return NewAppError(403, "forbidden", "Only vault administrators can remove role bindings")
	}
	res, err := s.Store.DB.Exec(`DELETE FROM role_bindings WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		return NewAppError(404, "not_found", "Role binding not found")
	}
	s.RecordAudit(nil, user, "role_binding.delete", "role_binding", id, id, "active", "deleted", "role revoked", "ui", "")
	return nil
}

func (s *Service) ListSavedViews(user *model.User) ([]model.SavedView, error) {
	rows, err := s.Store.DB.Query(
		`SELECT id, name, filters_json, owner_id, created_at FROM saved_views WHERE owner_id = ? ORDER BY created_at DESC`,
		user.ID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.SavedView{}
	for rows.Next() {
		var sv model.SavedView
		var fJSON string
		if rows.Scan(&sv.ID, &sv.Name, &fJSON, &sv.OwnerID, &sv.CreatedAt) == nil {
			_ = json.Unmarshal([]byte(fJSON), &sv.Filters)
			out = append(out, sv)
		}
	}
	return out, nil
}

func (s *Service) CreateSavedView(user *model.User, name string, filters map[string]string) (*model.SavedView, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, NewAppError(422, "invalid_request", "View name is required")
	}
	id := newID("view")
	now := nowUTC()
	fJSON, _ := json.Marshal(filters)
	if _, err := s.Store.DB.Exec(
		`INSERT INTO saved_views(id, name, filters_json, owner_id, created_at) VALUES(?, ?, ?, ?, ?)`,
		id, name, string(fJSON), user.ID, now,
	); err != nil {
		return nil, err
	}
	return &model.SavedView{ID: id, Name: name, Filters: filters, OwnerID: user.ID, CreatedAt: now}, nil
}

func (s *Service) DeleteSavedView(user *model.User, id string) error {
	_, err := s.Store.DB.Exec(`DELETE FROM saved_views WHERE id = ? AND owner_id = ?`, id, user.ID)
	return err
}

func (s *Service) ListAuditEvents(user *model.User, limit int) ([]model.AuditEvent, error) {
	sc := s.ResolveScope(user)
	if !sc.IsAdmin && !sc.IsArchivist && !sc.IsAuditorOnly {
		return nil, NewAppError(403, "forbidden", "Insufficient permission to inspect audit trail")
	}
	if limit <= 0 || limit > 200 {
		limit = 80
	}
	rows, err := s.Store.DB.Query(
		`SELECT id, actor_id, actor_name, action, object_type, object_id, object_label, before_state, after_state, reason, source, request_id, created_at
		 FROM audit_events ORDER BY created_at DESC LIMIT ?`,
		limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.AuditEvent{}
	for rows.Next() {
		var a model.AuditEvent
		if rows.Scan(&a.ID, &a.ActorID, &a.ActorName, &a.Action, &a.ObjectType, &a.ObjectID, &a.ObjectLabel,
			&a.BeforeState, &a.AfterState, &a.Reason, &a.Source, &a.RequestID, &a.CreatedAt) == nil {
			if sc.IsAuditorOnly {
				// Independent auditor sees masked details only
				a.Reason = "[masked]"
			}
			out = append(out, a)
		}
	}
	return out, nil
}

// RunPeriodicMaintenance updates overdue physical loans and expired active documents cleanly.
func (s *Service) RunPeriodicMaintenance() {
	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)
	today := now.Format("2006-01-02")

	_, _ = s.Store.DB.Exec(
		`UPDATE loans SET status = 'overdue', updated_at = ? WHERE status = 'active' AND due_at < ?`,
		nowStr, nowStr,
	)
	_, _ = s.Store.DB.Exec(
		`UPDATE documents SET status = 'expired', updated_at = ? WHERE status = 'active' AND is_permanent = 0 AND expiry_date != '' AND expiry_date < ?`,
		nowStr, today,
	)
}

func (s *Service) GetRetentionHolds(user *model.User) ([]model.RetentionHold, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return []model.RetentionHold{}, nil
	}
	rows, err := s.Store.DB.Query(
		`SELECT h.id, h.document_id, d.doc_no, d.title, d.fond_id, d.security_level, d.owner_id,
		        h.reason, h.hold_until, h.status, h.created_by, h.created_by_name, h.released_by, h.released_at, h.created_at
		 FROM retention_holds h JOIN documents d ON d.id = h.document_id
		 ORDER BY CASE WHEN h.status = 'active' THEN 0 ELSE 1 END, h.created_at DESC`,
	)
	if err != nil {
		return nil, err
	}
	type rawHold struct {
		h       model.RetentionHold
		fondID  string
		sec     string
		ownerID int64
	}
	var rawList []rawHold
	for rows.Next() {
		var rh rawHold
		if rows.Scan(&rh.h.ID, &rh.h.DocumentID, &rh.h.DocNo, &rh.h.DocTitle, &rh.fondID, &rh.sec, &rh.ownerID,
			&rh.h.Reason, &rh.h.HoldUntil, &rh.h.Status, &rh.h.CreatedBy, &rh.h.CreatedByName, &rh.h.ReleasedBy, &rh.h.ReleasedAt, &rh.h.CreatedAt) == nil {
			rawList = append(rawList, rh)
		}
	}
	rows.Close()
	out := []model.RetentionHold{}
	for _, rh := range rawList {
		if !s.CanViewDoc(user, sc, rh.fondID, rh.sec, rh.ownerID, rh.h.DocumentID) {
			continue
		}
		out = append(out, rh.h)
	}
	return out, nil
}

func (s *Service) GetCSVTemplate() []byte {
	var b strings.Builder
	b.Write([]byte{0xEF, 0xBB, 0xBF})
	b.WriteString("title,cert_no,fond_code,category,security_level,expiry_date,cabinet_code,folder_no,issuer\n")
	b.WriteString("示例：特种设备使用登记证,TS2026310018,FND-HQ,industry_license,internal,2029-12-31,A-03,F-015,上海市市场监督管理局\n")
	return []byte(b.String())
}

// Helper for checking error types
func IsAppError(err error) (*AppError, bool) {
	var ae *AppError
	if errors.As(err, &ae) {
		return ae, true
	}
	return nil, false
}
