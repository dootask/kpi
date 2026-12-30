package service

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/dootask/newsletter/internal/config"
	"github.com/dootask/newsletter/internal/model"
	"github.com/dootask/newsletter/internal/smtpclient"
	"github.com/google/uuid"
)

type AppError struct {
	Status      int               `json:"-"`
	Code        string            `json:"code"`
	Message     string            `json:"message"`
	FieldErrors map[string]string `json:"field_errors,omitempty"`
}

func (e *AppError) Error() string {
	return e.Message
}

func NewErr(status int, code, msg string) *AppError {
	return &AppError{Status: status, Code: code, Message: msg}
}

func NewFieldErr(status int, code, msg string, fields map[string]string) *AppError {
	return &AppError{Status: status, Code: code, Message: msg, FieldErrors: fields}
}

type rateWindow struct {
	count   int
	resetAt time.Time
}

type Service struct {
	db        *sql.DB
	cfg       *config.Config
	transport *smtpclient.DefaultTransport

	rateMu  sync.Mutex
	buckets map[string]rateWindow
}

func New(sqlDB *sql.DB, cfg *config.Config) *Service {
	return &Service{
		db:        sqlDB,
		cfg:       cfg,
		transport: smtpclient.NewDefaultTransport(),
		buckets:   make(map[string]rateWindow),
	}
}

func (s *Service) Transport() *smtpclient.DefaultTransport {
	return s.transport
}

func (s *Service) DB() *sql.DB {
	return s.db
}

func (s *Service) CheckRateLimit(key string, maxCount int, window time.Duration) bool {
	s.rateMu.Lock()
	defer s.rateMu.Unlock()
	now := time.Now()
	w, ok := s.buckets[key]
	if !ok || now.After(w.resetAt) {
		s.buckets[key] = rateWindow{count: 1, resetAt: now.Add(window)}
		return true
	}
	if w.count >= maxCount {
		return false
	}
	w.count++
	s.buckets[key] = w
	return true
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func newID(prefix string) string {
	return prefix + "-" + uuid.NewString()[:12]
}

func randomToken(byteLen int) string {
	b := make([]byte, byteLen)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func sha256Hex(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func (s *Service) hasAnyRole(u *model.User, allowed ...string) bool {
	if u == nil {
		return false
	}
	if u.IsAdmin || slices.Contains(u.Roles, "admin") {
		return true
	}
	for _, want := range allowed {
		if slices.Contains(u.Roles, want) {
			return true
		}
	}
	return false
}

// requireHuman guards H-class endpoints: AI callers are strictly forbidden.
func (s *Service) requireHuman(u *model.User, roles ...string) error {
	if u == nil {
		return NewErr(http.StatusUnauthorized, "unauthorized", "authentication required")
	}
	if u.IsAI {
		return NewErr(http.StatusForbidden, "ai_forbidden", "this high-impact operation requires human confirmation in the workspace UI and cannot be executed by AI")
	}
	if len(roles) > 0 && !s.hasAnyRole(u, roles...) {
		return NewErr(http.StatusForbidden, "forbidden", "insufficient role permissions for this action")
	}
	return nil
}

func (s *Service) recordAudit(txOrDB interface {
	Exec(query string, args ...any) (sql.Result, error)
}, ws, dom string, actorID int64, actorName, action, targetKind, targetID, reason, source, reqID string, before, after any) {
	bBytes, _ := json.Marshal(before)
	aBytes, _ := json.Marshal(after)
	if len(bBytes) == 0 || string(bBytes) == "null" {
		bBytes = []byte("{}")
	}
	if len(aBytes) == 0 || string(aBytes) == "null" {
		aBytes = []byte("{}")
	}
	_, _ = txOrDB.Exec(
		`INSERT INTO audit_events (id, workspace_id, domain_id, actor_id, actor_name, action, target_kind, target_id, reason, source, request_id, before_json, after_json, occurred_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		newID("aud"), ws, dom, actorID, actorName, action, targetKind, targetID, reason, source, reqID, string(bBytes), string(aBytes), nowUTC(),
	)
}

// CheckIdempotency checks for a cached idempotent response; returns (found, statusCode, rawJSON, err).
// Returns 409 Conflict if the same key was used with a different payload hash.
func (s *Service) CheckIdempotency(ws, dom, idemKey, method, path, payloadHash string) (bool, int, string, error) {
	if strings.TrimSpace(idemKey) == "" {
		return false, 0, "", nil
	}
	var savedHash string
	var statusCode int
	var respJSON string
	err := s.db.QueryRow(
		`SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE workspace_id=? AND domain_id=? AND idem_key=? AND method=? AND path=?`,
		ws, dom, idemKey, method, path,
	).Scan(&savedHash, &statusCode, &respJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return false, 0, "", nil
	}
	if err != nil {
		return false, 0, "", err
	}
	if savedHash != payloadHash {
		return false, 0, "", NewErr(http.StatusConflict, "idempotency_conflict", "Idempotency-Key already used with a different request payload")
	}
	return true, statusCode, respJSON, nil
}

func (s *Service) SaveIdempotency(ws, dom, idemKey, method, path, payloadHash string, statusCode int, respJSON string) {
	if strings.TrimSpace(idemKey) == "" {
		return
	}
	_, _ = s.db.Exec(
		`INSERT OR IGNORE INTO idempotency_keys (id, workspace_id, domain_id, idem_key, method, path, payload_hash, status_code, response_json, created_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?)`,
		newID("idem"), ws, dom, idemKey, method, path, payloadHash, statusCode, respJSON, nowUTC(),
	)
}

func (s *Service) GetSettingString(ws, dom, key, fallback string) string {
	var raw string
	err := s.db.QueryRow(
		`SELECT value_json FROM settings WHERE workspace_id=? AND domain_id=? AND key=?`,
		ws, dom, key,
	).Scan(&raw)
	if err != nil {
		return fallback
	}
	var str string
	if err := json.Unmarshal([]byte(raw), &str); err == nil && str != "" {
		return str
	}
	return fallback
}

func (s *Service) GetSettings(u *model.User) (map[string]any, error) {
	rows, err := s.db.Query(`SELECT key, value_json FROM settings WHERE workspace_id=? AND domain_id=?`, u.WorkspaceID, u.DomainID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]any{
		"publication_name":         "青杉设计周刊",
		"privacy_policy_version":   "2027-01",
		"default_timezone":         s.cfg.Timezone,
		"public_subscribe_enabled": true,
	}
	for rows.Next() {
		var k, raw string
		if err := rows.Scan(&k, &raw); err == nil {
			var v any
			if err := json.Unmarshal([]byte(raw), &v); err == nil {
				out[k] = v
			}
		}
	}
	return out, nil
}

func (s *Service) UpdateSettings(u *model.User, reqID string, updates map[string]any) (map[string]any, error) {
	if err := s.requireHuman(u, "admin", "ops"); err != nil {
		return nil, err
	}
	now := nowUTC()
	for k, v := range updates {
		if k == "" {
			continue
		}
		b, err := json.Marshal(v)
		if err != nil {
			continue
		}
		_, err = s.db.Exec(
			`INSERT INTO settings (workspace_id, domain_id, key, value_json, updated_by, updated_at)
			 VALUES (?,?,?,?,?,?)
			 ON CONFLICT(workspace_id, domain_id, key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
			u.WorkspaceID, u.DomainID, k, string(b), u.ID, now,
		)
		if err != nil {
			return nil, err
		}
	}
	s.recordAudit(s.db, u.WorkspaceID, u.DomainID, u.ID, u.Nickname, "settings.update", "settings", "workspace", "update settings", "api", reqID, nil, updates)
	return s.GetSettings(u)
}

func (s *Service) GetDashboard(u *model.User) (*model.DashboardSummary, error) {
	ws, dom := u.WorkspaceID, u.DomainID
	d := &model.DashboardSummary{
		PublicationName: s.GetSettingString(ws, dom, "publication_name", "青杉设计周刊"),
		DefaultTimezone: s.GetSettingString(ws, dom, "default_timezone", s.cfg.Timezone),
		AsOf:            nowUTC(),
	}
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM subscribers WHERE workspace_id=? AND domain_id=?`, ws, dom).Scan(&d.TotalSubscribers)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM subscribers WHERE workspace_id=? AND domain_id=? AND status='active'`, ws, dom).Scan(&d.ActiveSubscribers)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM subscribers WHERE workspace_id=? AND domain_id=? AND status='pending'`, ws, dom).Scan(&d.PendingSubscribers)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM subscribers WHERE workspace_id=? AND domain_id=? AND status='quarantined'`, ws, dom).Scan(&d.QuarantinedSubscribers)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM suppression_entries WHERE workspace_id=? AND domain_id=? AND active=1`, ws, dom).Scan(&d.SuppressedCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM campaigns WHERE workspace_id=? AND domain_id=?`, ws, dom).Scan(&d.TotalCampaigns)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM campaigns WHERE workspace_id=? AND domain_id=? AND status IN ('scheduled','sending','paused')`, ws, dom).Scan(&d.ScheduledCampaigns)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM deliveries WHERE workspace_id=? AND domain_id=? AND status='uncertain'`, ws, dom).Scan(&d.UncertainDeliveries)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM simulated_inbox WHERE workspace_id=? AND domain_id=?`, ws, dom).Scan(&d.SimulatedInboxCount)
	var smtpCnt int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM smtp_channels WHERE workspace_id=? AND domain_id=? AND mode='smtp' AND status='active'`, ws, dom).Scan(&smtpCnt)
	d.HasExternalSMTP = smtpCnt > 0
	return d, nil
}

func (s *Service) ListAuditEvents(u *model.User, limit int) ([]model.AuditEvent, error) {
	if err := s.requireHuman(u, "admin", "ops", "reviewer", "list_admin"); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.db.Query(
		`SELECT id, actor_id, actor_name, action, target_kind, target_id, reason, source, request_id, before_json, after_json, occurred_at
		 FROM audit_events WHERE workspace_id=? AND domain_id=? ORDER BY occurred_at DESC LIMIT ?`,
		u.WorkspaceID, u.DomainID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.AuditEvent, 0)
	for rows.Next() {
		var e model.AuditEvent
		var bRaw, aRaw string
		if err := rows.Scan(&e.ID, &e.ActorID, &e.ActorName, &e.Action, &e.TargetKind, &e.TargetID, &e.Reason, &e.Source, &e.RequestID, &bRaw, &aRaw, &e.OccurredAt); err == nil {
			_ = json.Unmarshal([]byte(bRaw), &e.Before)
			_ = json.Unmarshal([]byte(aRaw), &e.After)
			out = append(out, e)
		}
	}
	return out, nil
}

func (s *Service) ListTemplates(u *model.User) ([]model.Template, error) {
	rows, err := s.db.Query(
		`SELECT id, code, name, description, created_at FROM templates WHERE workspace_id=? AND domain_id=? ORDER BY created_at DESC`,
		u.WorkspaceID, u.DomainID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.Template, 0)
	for rows.Next() {
		var tpl model.Template
		if err := rows.Scan(&tpl.ID, &tpl.Code, &tpl.Name, &tpl.Description, &tpl.CreatedAt); err == nil {
			out = append(out, tpl)
		}
	}
	rows.Close()
	for i := range out {
		vRows, err := s.db.Query(
			`SELECT id, template_id, version_no, subject, html, text_body, created_at FROM template_versions WHERE workspace_id=? AND domain_id=? AND template_id=? ORDER BY version_no DESC`,
			u.WorkspaceID, u.DomainID, out[i].ID,
		)
		if err == nil {
			for vRows.Next() {
				var v model.TemplateVersion
				if err := vRows.Scan(&v.ID, &v.TemplateID, &v.VersionNo, &v.Subject, &v.HTML, &v.TextBody, &v.CreatedAt); err == nil {
					out[i].Versions = append(out[i].Versions, v)
				}
			}
			vRows.Close()
		}
	}
	return out, nil
}

func (s *Service) CreateTemplate(u *model.User, reqID, code, name, desc, subject, htmlBody, textBody string) (*model.Template, error) {
	if err := s.requireHuman(u, "admin", "editor"); err != nil {
		return nil, err
	}
	code = strings.TrimSpace(code)
	name = strings.TrimSpace(name)
	if code == "" || name == "" {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_input", "template code and name are required")
	}
	now := nowUTC()
	id := newID("tpl")
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(
		`INSERT INTO templates (id, workspace_id, domain_id, code, name, description, created_at, updated_at, row_version) VALUES (?,?,?,?,?,?,?,?,1)`,
		id, u.WorkspaceID, u.DomainID, code, name, desc, now, now,
	); err != nil {
		return nil, NewErr(http.StatusConflict, "duplicate_template", "template code already exists")
	}
	vid := newID("tplv")
	if _, err := tx.Exec(
		`INSERT INTO template_versions (id, workspace_id, domain_id, template_id, version_no, subject, html, text_body, created_by, created_at) VALUES (?,?,?,?,1,?,?,?,?,?)`,
		vid, u.WorkspaceID, u.DomainID, id, subject, htmlBody, textBody, u.ID, now,
	); err != nil {
		return nil, err
	}
	s.recordAudit(tx, u.WorkspaceID, u.DomainID, u.ID, u.Nickname, "template.create", "template", id, "", "api", reqID, nil, map[string]any{"code": code})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.Template{
		ID: id, Code: code, Name: name, Description: desc, CreatedAt: now,
		Versions: []model.TemplateVersion{{ID: vid, TemplateID: id, VersionNo: 1, Subject: subject, HTML: htmlBody, TextBody: textBody, CreatedAt: now}},
	}, nil
}

func (s *Service) CreateTemplateVersion(u *model.User, reqID, templateID, subject, htmlBody, textBody string) (*model.TemplateVersion, error) {
	if err := s.requireHuman(u, "admin", "editor"); err != nil {
		return nil, err
	}
	var maxVer int
	if err := s.db.QueryRow(
		`SELECT COALESCE(MAX(version_no), 0) FROM template_versions WHERE workspace_id=? AND domain_id=? AND template_id=?`,
		u.WorkspaceID, u.DomainID, templateID,
	).Scan(&maxVer); err != nil {
		return nil, err
	}
	if maxVer == 0 {
		return nil, NewErr(http.StatusNotFound, "not_found", "template not found")
	}
	nextVer := maxVer + 1
	vid := newID("tplv")
	now := nowUTC()
	if _, err := s.db.Exec(
		`INSERT INTO template_versions (id, workspace_id, domain_id, template_id, version_no, subject, html, text_body, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
		vid, u.WorkspaceID, u.DomainID, templateID, nextVer, subject, htmlBody, textBody, u.ID, now,
	); err != nil {
		return nil, err
	}
	s.recordAudit(s.db, u.WorkspaceID, u.DomainID, u.ID, u.Nickname, "template.version.create", "template", templateID, "", "api", reqID, nil, map[string]any{"version_no": nextVer})
	return &model.TemplateVersion{ID: vid, TemplateID: templateID, VersionNo: nextVer, Subject: subject, HTML: htmlBody, TextBody: textBody, CreatedAt: now}, nil
}

func (s *Service) GetJob(u *model.User, jobID string) (*model.Job, error) {
	var j model.Job
	var pRaw string
	err := s.db.QueryRow(
		`SELECT id, kind, target_id, status, attempts, last_error, payload_json, created_at, updated_at
		 FROM jobs WHERE workspace_id=? AND domain_id=? AND id=?`,
		u.WorkspaceID, u.DomainID, jobID,
	).Scan(&j.ID, &j.Kind, &j.TargetID, &j.Status, &j.Attempts, &j.LastError, &pRaw, &j.CreatedAt, &j.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewErr(http.StatusNotFound, "not_found", "job not found")
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(pRaw), &j.Payload)
	return &j, nil
}

func (s *Service) SaveFile(u *model.User, filename, contentType string, data []byte) (map[string]any, error) {
	if err := s.requireHuman(u, "admin", "editor", "ops", "list_admin"); err != nil {
		return nil, err
	}
	const maxBytes = 20 * 1024 * 1024
	if len(data) == 0 || len(data) > maxBytes {
		return nil, NewErr(http.StatusRequestEntityTooLarge, "file_too_large", "file must be between 1 byte and 20 MB")
	}
	id := newID("file")
	storageKey := uuid.NewString() + filepath.Ext(filename)
	fullPath := filepath.Join(s.cfg.DataDir, "files", storageKey)
	if err := os.WriteFile(fullPath, data, 0o600); err != nil {
		return nil, err
	}
	digest := sha256Hex(string(data))
	now := nowUTC()
	if _, err := s.db.Exec(
		`INSERT INTO files (id, workspace_id, domain_id, storage_key, filename, content_type, size_bytes, sha256, uploaded_by, created_at, updated_at, row_version)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`,
		id, u.WorkspaceID, u.DomainID, storageKey, filename, contentType, len(data), digest, u.ID, now, now,
	); err != nil {
		return nil, err
	}
	return map[string]any{
		"id":           id,
		"filename":     filename,
		"content_type": contentType,
		"size_bytes":   len(data),
		"sha256":       digest,
		"created_at":   now,
	}, nil
}

func (s *Service) ReadFile(u *model.User, fileID string) (filename, contentType string, data []byte, err error) {
	if err := s.requireHuman(u, "admin", "editor", "ops", "list_admin", "reviewer"); err != nil {
		return "", "", nil, err
	}
	var storageKey string
	err = s.db.QueryRow(
		`SELECT storage_key, filename, content_type FROM files WHERE workspace_id=? AND domain_id=? AND id=?`,
		u.WorkspaceID, u.DomainID, fileID,
	).Scan(&storageKey, &filename, &contentType)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", nil, NewErr(http.StatusNotFound, "not_found", "file not found")
	}
	if err != nil {
		return "", "", nil, err
	}
	data, err = os.ReadFile(filepath.Join(s.cfg.DataDir, "files", storageKey))
	if err != nil {
		return "", "", nil, NewErr(http.StatusNotFound, "file_missing", "stored file not found")
	}
	return filename, contentType, data, nil
}

func (s *Service) DeleteDraft(u *model.User, reqID, kind, id string) error {
	if err := s.requireHuman(u, "admin", "editor"); err != nil {
		return err
	}
	if kind != "campaign" {
		return NewErr(http.StatusUnprocessableEntity, "invalid_draft_kind", "only unreferenced draft campaigns can be deleted via /api/drafts")
	}
	var status string
	err := s.db.QueryRow(
		`SELECT status FROM campaigns WHERE workspace_id=? AND domain_id=? AND id=?`,
		u.WorkspaceID, u.DomainID, id,
	).Scan(&status)
	if errors.Is(err, sql.ErrNoRows) {
		return NewErr(http.StatusNotFound, "not_found", "draft not found")
	}
	if err != nil {
		return err
	}
	if status != "draft" {
		return NewErr(http.StatusConflict, "not_a_draft", "only draft campaigns can be deleted; active or historical campaigns cannot be deleted")
	}
	var delCount int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM deliveries WHERE workspace_id=? AND domain_id=? AND campaign_id=?`, u.WorkspaceID, u.DomainID, id).Scan(&delCount)
	if delCount > 0 {
		return NewErr(http.StatusConflict, "referenced_draft", "campaign has delivery records and cannot be deleted")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`DELETE FROM campaigns WHERE workspace_id=? AND domain_id=? AND id=?`, u.WorkspaceID, u.DomainID, id); err != nil {
		return err
	}
	s.recordAudit(tx, u.WorkspaceID, u.DomainID, u.ID, u.Nickname, "draft.delete", kind, id, "deleted unreferenced draft", "api", reqID, map[string]any{"status": status}, nil)
	return tx.Commit()
}

func (s *Service) PublicBaseURL(hostFallback string) string {
	if s.cfg.PublicBaseURL != "" {
		return s.cfg.PublicBaseURL
	}
	if hostFallback != "" {
		return strings.TrimRight(hostFallback, "/") + "/apps/newsletter"
	}
	return "https://workspace.local/apps/newsletter"
}
