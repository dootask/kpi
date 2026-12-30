package service

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/dootask/brand/internal/config"
	"github.com/dootask/brand/internal/imgproc"
	"github.com/dootask/brand/internal/model"
	"github.com/google/uuid"
)

const OfflineCopyNotice = "撤销外链或版权到期仅阻止后续新请求，已离线下载的副本无法远程收回，请向接收方同步合规通知。"

type Service struct {
	db      *sql.DB
	cfg     *config.Config
	mu      sync.RWMutex
	quotaMu sync.Mutex
	nowFn   func() time.Time
}

func New(sqlDB *sql.DB, cfg *config.Config) *Service {
	return &Service{
		db:    sqlDB,
		cfg:   cfg,
		nowFn: func() time.Time { return time.Now().UTC() },
	}
}

func (s *Service) SetNowFunc(fn func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if fn == nil {
		s.nowFn = func() time.Time { return time.Now().UTC() }
	} else {
		s.nowFn = fn
	}
}

func (s *Service) Now() time.Time {
	s.mu.RLock()
	fn := s.nowFn
	s.mu.RUnlock()
	return fn().UTC()
}

func (s *Service) NowISO() string {
	return s.Now().Format(time.RFC3339)
}

func (s *Service) TodayDate() string {
	return s.Now().Format("2006-01-02")
}

func newID(prefix string) string {
	return prefix + "_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:16]
}

func sha256Hex(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func randomToken(byteLen int) string {
	b := make([]byte, byteLen)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func apiErr(status int, code, msg string, fieldErrors ...model.FieldError) *model.APIError {
	return &model.APIError{
		Status:      status,
		Code:        code,
		Message:     msg,
		FieldErrors: fieldErrors,
	}
}

func wsDom(u *model.User) (string, string) {
	if u == nil {
		return "default", "default"
	}
	ws := u.WorkspaceID
	if ws == "" {
		ws = "default"
	}
	dom := u.DomainID
	if dom == "" {
		dom = "default"
	}
	return ws, dom
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func parseStringSliceJSON(raw string) []string {
	var out []string
	if strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &out)
	}
	if out == nil {
		out = []string{}
	}
	return out
}

func sanitizeCSVCell(v string) string {
	if len(v) > 0 {
		switch v[0] {
		case '=', '+', '-', '@', '\t', '\r':
			return "'" + v
		}
	}
	return v
}

func (s *Service) RecordAudit(ctx context.Context, exec interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}, u *model.User, action, entityKind, entityID string, beforeVer, afterVer int, reason, requestID string, detail any) {
	ws, dom := wsDom(u)
	actorID := int64(0)
	actorName := "system"
	if u != nil {
		actorID = u.ID
		actorName = u.Nickname
	}
	detailBytes, _ := json.Marshal(detail)
	if len(detailBytes) == 0 || string(detailBytes) == "null" {
		detailBytes = []byte("{}")
	}
	_, _ = exec.ExecContext(ctx, `
		INSERT INTO audit_events (id, workspace_id, domain_id, actor_id, actor_name, action, entity_kind, entity_id, before_version, after_version, reason, source, request_id, detail_json, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'api', ?, ?, ?)
	`, newID("aud"), ws, dom, actorID, actorName, action, entityKind, entityID, beforeVer, afterVer, reason, requestID, string(detailBytes), s.NowISO())
}

// CheckIdempotency looks up an existing idempotency response for the given key.
// Returns (found, statusCode, body, err). Returns 409 APIError if payload hash differs.
func (s *Service) CheckIdempotency(ctx context.Context, u *model.User, key, method, path, payloadHash string) (bool, int, string, error) {
	if strings.TrimSpace(key) == "" {
		return false, 0, "", nil
	}
	ws, dom := wsDom(u)
	var storedHash string
	var statusCode int
	var respBody string
	err := s.db.QueryRowContext(ctx, `
		SELECT payload_hash, status_code, response_body
		FROM idempotency_keys
		WHERE workspace_id = ? AND domain_id = ? AND idem_key = ? AND method = ? AND path = ?
	`, ws, dom, key, method, path).Scan(&storedHash, &statusCode, &respBody)
	if errors.Is(err, sql.ErrNoRows) {
		return false, 0, "", nil
	}
	if err != nil {
		return false, 0, "", err
	}
	if storedHash != payloadHash {
		return true, http.StatusConflict, "", apiErr(http.StatusConflict, "IDEMPOTENCY_CONFLICT", "Idempotency-Key reused with different request payload")
	}
	return true, statusCode, respBody, nil
}

func (s *Service) SaveIdempotency(ctx context.Context, u *model.User, key, method, path, payloadHash string, statusCode int, respBody string) {
	if strings.TrimSpace(key) == "" {
		return
	}
	ws, dom := wsDom(u)
	_, _ = s.db.ExecContext(ctx, `
		INSERT OR IGNORE INTO idempotency_keys (id, workspace_id, domain_id, idem_key, method, path, payload_hash, status_code, response_body, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, newID("idm"), ws, dom, key, method, path, payloadHash, statusCode, respBody, s.NowISO())
}

// === Files & Storage ===

func (s *Service) UploadFile(ctx context.Context, u *model.User, filename string, data []byte, category string, requestID string) (*model.FileRecord, bool, string, error) {
	ws, dom := wsDom(u)
	if int64(len(data)) == 0 {
		return nil, false, "", apiErr(http.StatusBadRequest, "EMPTY_FILE", "File content is empty")
	}
	if int64(len(data)) > s.cfg.MaxUploadBytes {
		return nil, false, "", apiErr(http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", fmt.Sprintf("File exceeds single upload limit (%d MB)", s.cfg.MaxUploadBytes/(1024*1024)))
	}

	// Check workspace quota
	var usedBytes int64
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(byte_size), 0) FROM files WHERE workspace_id = ? AND domain_id = ?`, ws, dom).Scan(&usedBytes)
	if usedBytes+int64(len(data)) > s.cfg.WorkspaceQuota {
		return nil, false, "", apiErr(http.StatusRequestEntityTooLarge, "QUOTA_EXCEEDED", "Workspace storage quota exceeded; read and export remain available")
	}

	insp, err := imgproc.InspectFile(filename, data)
	if err != nil {
		if errors.Is(err, imgproc.ErrUnsafeSVG) {
			return nil, false, "", apiErr(http.StatusUnprocessableEntity, "UNSAFE_SVG", err.Error())
		}
		return nil, false, "", apiErr(http.StatusUnprocessableEntity, "INVALID_FILE", err.Error())
	}

	if category == "" {
		category = "original"
	}
	switch category {
	case "original", "preview", "rendition", "license", "export", "guideline":
	default:
		category = "original"
	}

	// Same-domain digest deduplication hint (never crosses workspace/domain boundaries)
	var dupAssetCode string
	_ = s.db.QueryRowContext(ctx, `
		SELECT a.code
		FROM asset_versions av
		JOIN assets a ON a.id = av.asset_id
		WHERE av.workspace_id = ? AND av.domain_id = ? AND av.digest = ?
		ORDER BY av.created_at DESC LIMIT 1
	`, ws, dom, insp.SHA256).Scan(&dupAssetCode)

	fileID := newID("fil")
	ext := strings.ToLower(filepath.Ext(filename))
	if len(ext) > 12 {
		ext = ""
	}
	storageKey := fileID + ext
	fullPath := filepath.Join(s.cfg.DataDir, "files", storageKey)
	if err := os.MkdirAll(filepath.Dir(fullPath), 0o755); err != nil {
		return nil, false, "", err
	}
	if err := os.WriteFile(fullPath, data, 0o600); err != nil {
		return nil, false, "", err
	}

	now := s.NowISO()
	rec := &model.FileRecord{
		ID:           fileID,
		WorkspaceID:  ws,
		DomainID:     dom,
		OriginalName: filepath.Base(filename),
		MimeType:     insp.MimeType,
		DetectedKind: insp.DetectedKind,
		ByteSize:     int64(len(data)),
		SHA256:       insp.SHA256,
		Width:        insp.Width,
		Height:       insp.Height,
		StorageKey:   storageKey,
		Category:     category,
		UploadedBy:   u.ID,
		CreatedAt:    now,
	}

	_, err = s.db.ExecContext(ctx, `
		INSERT INTO files (id, workspace_id, domain_id, original_name, mime_type, detected_kind, byte_size, sha256, width, height, storage_key, category, uploaded_by, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
	`, rec.ID, rec.WorkspaceID, rec.DomainID, rec.OriginalName, rec.MimeType, rec.DetectedKind, rec.ByteSize, rec.SHA256, rec.Width, rec.Height, rec.StorageKey, rec.Category, rec.UploadedBy, now, now)
	if err != nil {
		_ = os.Remove(fullPath)
		return nil, false, "", err
	}

	s.RecordAudit(ctx, s.db, u, "file.upload", "file", rec.ID, 0, 1, "", requestID, map[string]any{
		"name":     rec.OriginalName,
		"kind":     rec.DetectedKind,
		"size":     rec.ByteSize,
		"category": rec.Category,
		"dup_code": dupAssetCode,
	})
	return rec, dupAssetCode != "", dupAssetCode, nil
}

func (s *Service) GetFileRecord(ctx context.Context, ws, dom, fileID string) (*model.FileRecord, error) {
	var rec model.FileRecord
	err := s.db.QueryRowContext(ctx, `
		SELECT id, workspace_id, domain_id, original_name, mime_type, detected_kind, byte_size, sha256, width, height, storage_key, category, uploaded_by, created_at
		FROM files WHERE id = ? AND workspace_id = ? AND domain_id = ?
	`, fileID, ws, dom).Scan(
		&rec.ID, &rec.WorkspaceID, &rec.DomainID, &rec.OriginalName, &rec.MimeType, &rec.DetectedKind,
		&rec.ByteSize, &rec.SHA256, &rec.Width, &rec.Height, &rec.StorageKey, &rec.Category, &rec.UploadedBy, &rec.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "FILE_NOT_FOUND", "File not found")
	}
	if err != nil {
		return nil, err
	}
	return &rec, nil
}

func (s *Service) ReadFileBytes(rec *model.FileRecord) ([]byte, error) {
	fullPath := filepath.Join(s.cfg.DataDir, "files", rec.StorageKey)
	return os.ReadFile(fullPath)
}

func (s *Service) SaveGeneratedFile(ctx context.Context, ws, dom string, uploadedBy int64, origName, mimeType, kind, category string, width, height int, data []byte) (*model.FileRecord, error) {
	fileID := newID("fil")
	ext := strings.ToLower(filepath.Ext(origName))
	storageKey := fileID + ext
	fullPath := filepath.Join(s.cfg.DataDir, "files", storageKey)
	if err := os.MkdirAll(filepath.Dir(fullPath), 0o755); err != nil {
		return nil, err
	}
	if err := os.WriteFile(fullPath, data, 0o600); err != nil {
		return nil, err
	}
	now := s.NowISO()
	rec := &model.FileRecord{
		ID:           fileID,
		WorkspaceID:  ws,
		DomainID:     dom,
		OriginalName: origName,
		MimeType:     mimeType,
		DetectedKind: kind,
		ByteSize:     int64(len(data)),
		SHA256:       sha256Hex(data),
		Width:        width,
		Height:       height,
		StorageKey:   storageKey,
		Category:     category,
		UploadedBy:   uploadedBy,
		CreatedAt:    now,
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO files (id, workspace_id, domain_id, original_name, mime_type, detected_kind, byte_size, sha256, width, height, storage_key, category, uploaded_by, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
	`, rec.ID, ws, dom, rec.OriginalName, rec.MimeType, rec.DetectedKind, rec.ByteSize, rec.SHA256, rec.Width, rec.Height, rec.StorageKey, rec.Category, uploadedBy, now, now)
	if err != nil {
		_ = os.Remove(fullPath)
		return nil, err
	}
	return rec, nil
}

// === Dashboard, Settings, Templates, Audit, Jobs, Draft Delete ===

func (s *Service) GetDashboard(ctx context.Context, u *model.User) (*model.DashboardSummary, error) {
	ws, dom := wsDom(u)
	sum := &model.DashboardSummary{
		QuotaBytes: s.cfg.WorkspaceQuota,
		AsOf:       s.NowISO(),
	}
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE workspace_id = ? AND domain_id = ?`, ws, dom).Scan(&sum.TotalAssets)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE workspace_id = ? AND domain_id = ? AND status = 'active'`, ws, dom).Scan(&sum.ActiveAssets)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM asset_versions WHERE workspace_id = ? AND domain_id = ? AND status = 'reviewing'`, ws, dom).Scan(&sum.ReviewingVersions)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM licenses WHERE workspace_id = ? AND domain_id = ? AND status = 'verified' AND valid_to >= ?`, ws, dom, s.TodayDate()).Scan(&sum.VerifiedLicenses)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM share_grants WHERE workspace_id = ? AND domain_id = ? AND revoked_at = '' AND expires_at >= ?`, ws, dom, s.NowISO()).Scan(&sum.ActiveShares)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM renditions WHERE workspace_id = ? AND domain_id = ? AND status = 'ready'`, ws, dom).Scan(&sum.ReadyRenditions)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM renditions WHERE workspace_id = ? AND domain_id = ? AND status = 'failed'`, ws, dom).Scan(&sum.FailedRenditions)
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(byte_size), 0) FROM files WHERE workspace_id = ? AND domain_id = ? AND category = 'original'`, ws, dom).Scan(&sum.OriginalBytes)
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(byte_size), 0) FROM files WHERE workspace_id = ? AND domain_id = ? AND category = 'rendition'`, ws, dom).Scan(&sum.RenditionBytes)
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(byte_size), 0) FROM files WHERE workspace_id = ? AND domain_id = ?`, ws, dom).Scan(&sum.TotalBytes)

	if sum.QuotaBytes > 0 {
		sum.QuotaPercent = float64(sum.TotalBytes*10000/sum.QuotaBytes) / 100.0
		sum.QuotaWarning = sum.QuotaPercent >= 80.0
	}

	alerts, err := s.ListLicenseAlerts(ctx, u)
	if err == nil {
		sum.ExpiringAlerts = len(alerts)
		if len(alerts) > 6 {
			sum.TopAlerts = alerts[:6]
		} else {
			sum.TopAlerts = alerts
		}
	}
	if sum.TopAlerts == nil {
		sum.TopAlerts = []model.LicenseAlert{}
	}
	return sum, nil
}

func (s *Service) ListAuditEvents(ctx context.Context, u *model.User, entityKind string, limit int) ([]model.AuditEvent, error) {
	ws, dom := wsDom(u)
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	q := `SELECT id, actor_id, actor_name, action, entity_kind, entity_id, before_version, after_version, reason, source, request_id, detail_json, created_at
		FROM audit_events WHERE workspace_id = ? AND domain_id = ?`
	args := []any{ws, dom}
	if entityKind != "" {
		q += ` AND entity_kind = ?`
		args = append(args, entityKind)
	}
	q += ` ORDER BY created_at DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.AuditEvent{}
	for rows.Next() {
		var e model.AuditEvent
		if err := rows.Scan(&e.ID, &e.ActorID, &e.ActorName, &e.Action, &e.EntityKind, &e.EntityID, &e.BeforeVersion, &e.AfterVersion, &e.Reason, &e.Source, &e.RequestID, &e.DetailJSON, &e.CreatedAt); err == nil {
			out = append(out, e)
		}
	}
	return out, nil
}

func (s *Service) GetSettings(ctx context.Context, u *model.User) (*model.WorkspaceSettings, error) {
	ws, dom := wsDom(u)
	def := &model.WorkspaceSettings{
		MaxUploadMB:         s.cfg.MaxUploadBytes / (1024 * 1024),
		WorkspaceQuotaMB:    s.cfg.WorkspaceQuota / (1024 * 1024),
		MaxPixels:           s.cfg.MaxPixels,
		ExpiryWarningDays:   90,
		DefaultWatermark:    "none",
		RequirePurposeInput: true,
		UpdatedAt:           s.NowISO(),
	}
	var raw, upd string
	err := s.db.QueryRowContext(ctx, `SELECT settings_json, updated_at FROM workspace_settings WHERE workspace_id = ? AND domain_id = ?`, ws, dom).Scan(&raw, &upd)
	if err == nil && raw != "" {
		_ = json.Unmarshal([]byte(raw), def)
		def.UpdatedAt = upd
	}
	return def, nil
}

func (s *Service) UpdateSettings(ctx context.Context, u *model.User, next model.WorkspaceSettings, requestID string) (*model.WorkspaceSettings, error) {
	if !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Administrator role required")
	}
	ws, dom := wsDom(u)
	if next.MaxUploadMB < 1 || next.MaxUploadMB > 100 {
		next.MaxUploadMB = 20
	}
	if next.MaxPixels < 1_000_000 {
		next.MaxPixels = 25_000_000
	}
	if next.ExpiryWarningDays < 7 || next.ExpiryWarningDays > 365 {
		next.ExpiryWarningDays = 90
	}
	now := s.NowISO()
	next.UpdatedAt = now
	b, _ := json.Marshal(next)
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO workspace_settings (id, workspace_id, domain_id, settings_json, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, 1)
		ON CONFLICT(workspace_id, domain_id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at, row_version = row_version + 1
	`, newID("set"), ws, dom, string(b), now, now)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, s.db, u, "settings.update", "settings", ws, 0, 1, "", requestID, next)
	return &next, nil
}

func (s *Service) ListTemplates(ctx context.Context, u *model.User) ([]model.Template, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, code, title, kind, current_version, schema_json, created_at, updated_at
		FROM templates WHERE workspace_id = ? AND domain_id = ? ORDER BY code ASC
	`, ws, dom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Template{}
	for rows.Next() {
		var t model.Template
		if err := rows.Scan(&t.ID, &t.Code, &t.Title, &t.Kind, &t.CurrentVersion, &t.SchemaJSON, &t.CreatedAt, &t.UpdatedAt); err == nil {
			out = append(out, t)
		}
	}
	return out, nil
}

func (s *Service) CreateTemplate(ctx context.Context, u *model.User, code, title, kind, schemaJSON, requestID string) (*model.Template, error) {
	if !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Administrator role required")
	}
	ws, dom := wsDom(u)
	if strings.TrimSpace(code) == "" || strings.TrimSpace(title) == "" {
		return nil, apiErr(http.StatusBadRequest, "VALIDATION_ERROR", "code and title are required")
	}
	if kind == "" {
		kind = "asset_import"
	}
	if schemaJSON == "" {
		schemaJSON = "{}"
	}
	now := s.NowISO()
	id := newID("tpl")
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO templates (id, workspace_id, domain_id, code, title, kind, current_version, schema_json, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 1)
	`, id, ws, dom, code, title, kind, schemaJSON, now, now)
	if err != nil {
		return nil, apiErr(http.StatusConflict, "TEMPLATE_EXISTS", "Template code already exists")
	}
	_, _ = s.db.ExecContext(ctx, `
		INSERT INTO template_versions (id, workspace_id, domain_id, template_id, version_no, schema_json, created_by, created_at)
		VALUES (?, ?, ?, ?, 1, ?, ?, ?)
	`, newID("tpv"), ws, dom, id, schemaJSON, u.ID, now)
	s.RecordAudit(ctx, s.db, u, "template.create", "template", id, 0, 1, "", requestID, map[string]any{"code": code})
	return &model.Template{ID: id, Code: code, Title: title, Kind: kind, CurrentVersion: 1, SchemaJSON: schemaJSON, CreatedAt: now, UpdatedAt: now}, nil
}

func (s *Service) CreateTemplateVersion(ctx context.Context, u *model.User, templateID, schemaJSON, requestID string) (*model.Template, error) {
	if !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Administrator role required")
	}
	ws, dom := wsDom(u)
	var t model.Template
	err := s.db.QueryRowContext(ctx, `SELECT id, code, title, kind, current_version, schema_json, created_at, updated_at FROM templates WHERE id = ? AND workspace_id = ? AND domain_id = ?`, templateID, ws, dom).
		Scan(&t.ID, &t.Code, &t.Title, &t.Kind, &t.CurrentVersion, &t.SchemaJSON, &t.CreatedAt, &t.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "NOT_FOUND", "Template not found")
	}
	if err != nil {
		return nil, err
	}
	nextVer := t.CurrentVersion + 1
	now := s.NowISO()
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO template_versions (id, workspace_id, domain_id, template_id, version_no, schema_json, created_by, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, newID("tpv"), ws, dom, t.ID, nextVer, schemaJSON, u.ID, now)
	if err != nil {
		return nil, err
	}
	_, _ = s.db.ExecContext(ctx, `UPDATE templates SET current_version = ?, schema_json = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?`, nextVer, schemaJSON, now, t.ID)
	t.CurrentVersion = nextVer
	t.SchemaJSON = schemaJSON
	t.UpdatedAt = now
	s.RecordAudit(ctx, s.db, u, "template.new_version", "template", t.ID, nextVer-1, nextVer, "", requestID, nil)
	return &t, nil
}

func (s *Service) ListJobs(ctx context.Context, u *model.User, limit int) ([]model.Job, error) {
	ws, dom := wsDom(u)
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, kind, ref_id, status, attempts, error_message, payload_json, result_json, created_by, created_at, updated_at
		FROM jobs WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at DESC LIMIT ?
	`, ws, dom, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Job{}
	for rows.Next() {
		var j model.Job
		if err := rows.Scan(&j.ID, &j.Kind, &j.RefID, &j.Status, &j.Attempts, &j.ErrorMsg, &j.PayloadJSON, &j.ResultJSON, &j.CreatedBy, &j.CreatedAt, &j.UpdatedAt); err == nil {
			out = append(out, j)
		}
	}
	return out, nil
}

func (s *Service) GetJob(ctx context.Context, u *model.User, jobID string) (*model.Job, error) {
	ws, dom := wsDom(u)
	var j model.Job
	err := s.db.QueryRowContext(ctx, `
		SELECT id, kind, ref_id, status, attempts, error_message, payload_json, result_json, created_by, created_at, updated_at
		FROM jobs WHERE id = ? AND workspace_id = ? AND domain_id = ?
	`, jobID, ws, dom).Scan(&j.ID, &j.Kind, &j.RefID, &j.Status, &j.Attempts, &j.ErrorMsg, &j.PayloadJSON, &j.ResultJSON, &j.CreatedBy, &j.CreatedAt, &j.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "JOB_NOT_FOUND", "Job not found")
	}
	if err != nil {
		return nil, err
	}
	return &j, nil
}

func (s *Service) DeleteDraft(ctx context.Context, u *model.User, kind, id, requestID string) error {
	ws, dom := wsDom(u)
	switch kind {
	case "asset":
		var status string
		err := s.db.QueryRowContext(ctx, `SELECT status FROM assets WHERE id = ? AND workspace_id = ? AND domain_id = ?`, id, ws, dom).Scan(&status)
		if errors.Is(err, sql.ErrNoRows) {
			return apiErr(http.StatusNotFound, "NOT_FOUND", "Draft asset not found")
		}
		if status != "draft" {
			return apiErr(http.StatusConflict, "NOT_A_DRAFT", "Only unreferenced draft assets can be deleted; active assets must be archived")
		}
		var refs int
		_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM collection_items ci JOIN asset_versions av ON av.id = ci.asset_version_id WHERE av.asset_id = ?`, id).Scan(&refs)
		if refs > 0 {
			return apiErr(http.StatusConflict, "DRAFT_REFERENCED", "Asset is referenced by a collection and cannot be deleted")
		}
		_, _ = s.db.ExecContext(ctx, `DELETE FROM asset_versions WHERE asset_id = ? AND status = 'draft'`, id)
		_, err = s.db.ExecContext(ctx, `DELETE FROM assets WHERE id = ? AND status = 'draft'`, id)
		if err != nil {
			return apiErr(http.StatusConflict, "DELETE_BLOCKED", "Asset has existing version or audit references")
		}
		s.RecordAudit(ctx, s.db, u, "draft.delete", "asset", id, 1, 0, "unreferenced draft deleted", requestID, nil)
		return nil
	case "guideline":
		res, err := s.db.ExecContext(ctx, `DELETE FROM guideline_versions WHERE id = ? AND workspace_id = ? AND domain_id = ? AND status = 'draft'`, id, ws, dom)
		if err != nil {
			return apiErr(http.StatusConflict, "DELETE_BLOCKED", "Guideline draft is referenced")
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			return apiErr(http.StatusNotFound, "NOT_FOUND", "Draft guideline not found or already published")
		}
		s.RecordAudit(ctx, s.db, u, "draft.delete", "guideline", id, 1, 0, "", requestID, nil)
		return nil
	case "collection":
		var shareCnt int
		_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM share_grants WHERE collection_id = ?`, id).Scan(&shareCnt)
		if shareCnt > 0 {
			return apiErr(http.StatusConflict, "DRAFT_REFERENCED", "Collection has share grants and cannot be deleted")
		}
		res, err := s.db.ExecContext(ctx, `DELETE FROM collections WHERE id = ? AND workspace_id = ? AND domain_id = ? AND status = 'draft'`, id, ws, dom)
		if err != nil {
			return apiErr(http.StatusConflict, "DELETE_BLOCKED", "Collection cannot be deleted")
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			return apiErr(http.StatusNotFound, "NOT_FOUND", "Draft collection not found")
		}
		s.RecordAudit(ctx, s.db, u, "draft.delete", "collection", id, 1, 0, "", requestID, nil)
		return nil
	default:
		return apiErr(http.StatusBadRequest, "INVALID_DRAFT_KIND", "Unsupported draft kind; allowed: asset, guideline, collection")
	}
}

// === CSV Import Preview & Commit (C4) ===

func (s *Service) PreviewImport(ctx context.Context, u *model.User, fileName, csvContent, requestID string) (*model.ImportRun, error) {
	ws, dom := wsDom(u)
	raw := strings.TrimPrefix(csvContent, "\ufeff")
	if strings.TrimSpace(raw) == "" {
		return nil, apiErr(http.StatusBadRequest, "EMPTY_CSV", "CSV content is empty")
	}
	if len(raw) > 10*1024*1024 {
		return nil, apiErr(http.StatusRequestEntityTooLarge, "CSV_TOO_LARGE", "CSV exceeds 10MB limit")
	}
	reader := csv.NewReader(strings.NewReader(raw))
	reader.TrimLeadingSpace = true
	records, err := reader.ReadAll()
	if err != nil || len(records) < 2 {
		return nil, apiErr(http.StatusBadRequest, "INVALID_CSV", "CSV must contain header row and at least one data row")
	}
	if len(records)-1 > 10000 {
		return nil, apiErr(http.StatusRequestEntityTooLarge, "TOO_MANY_ROWS", "CSV exceeds 10,000 rows limit")
	}

	headers := make([]string, len(records[0]))
	for i, h := range records[0] {
		headers[i] = strings.ToLower(strings.TrimSpace(h))
	}

	runID := newID("imp")
	now := s.NowISO()
	run := &model.ImportRun{
		ID:        runID,
		Kind:      "assets",
		FileName:  fileName,
		Status:    "previewed",
		CreatedBy: u.ID,
		CreatedAt: now,
		UpdatedAt: now,
	}

	validTypes := map[string]bool{
		"logo": true, "photo": true, "poster": true, "font": true,
		"guideline": true, "vector": true, "source_file": true, "other": true,
	}

	seenCodes := map[string]bool{}
	for idx, rec := range records[1:] {
		rowNo := idx + 2
		rowMap := map[string]string{}
		for ci, h := range headers {
			if ci < len(rec) {
				rowMap[h] = strings.TrimSpace(rec[ci])
			}
		}
		code := rowMap["code"]
		title := rowMap["title"]
		atype := strings.ToLower(rowMap["type"])
		if atype == "" {
			atype = "photo"
			rowMap["type"] = atype
		}
		sourceKey := rowMap["source_key"]
		if sourceKey == "" {
			sourceKey = code
		}
		rr := model.ImportRowResult{
			RowNo:     rowNo,
			SourceKey: sourceKey,
			Data:      rowMap,
		}
		if code == "" || title == "" {
			rr.Status = "error"
			rr.Error = "code and title are required"
			run.ErrorRows++
		} else if !validTypes[atype] {
			rr.Status = "error"
			rr.Error = fmt.Sprintf("unsupported asset type: %s", atype)
			run.ErrorRows++
		} else if seenCodes[code] {
			rr.Status = "duplicate"
			rr.Error = "duplicate code within CSV batch"
			run.SkippedRows++
		} else {
			seenCodes[code] = true
			var exists int
			_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE workspace_id = ? AND domain_id = ? AND code = ?`, ws, dom, code).Scan(&exists)
			if exists > 0 {
				rr.Status = "duplicate"
				rr.Error = "asset code already exists in domain"
				run.SkippedRows++
			} else {
				rr.Status = "valid"
				run.ValidRows++
			}
		}
		run.TotalRows++
		run.Rows = append(run.Rows, rr)
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO import_runs (id, workspace_id, domain_id, kind, file_name, status, total_rows, valid_rows, error_rows, created_rows, skipped_rows, created_by, created_at, updated_at, row_version)
		VALUES (?, ?, ?, 'assets', ?, 'previewed', ?, ?, ?, 0, ?, ?, ?, ?, 1)
	`, run.ID, ws, dom, run.FileName, run.TotalRows, run.ValidRows, run.ErrorRows, run.SkippedRows, u.ID, now, now)
	if err != nil {
		return nil, err
	}
	for _, rr := range run.Rows {
		jb, _ := json.Marshal(rr.Data)
		_, err = tx.ExecContext(ctx, `
			INSERT INTO import_rows (id, workspace_id, domain_id, import_run_id, row_no, source_key, status, error_message, row_json, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, newID("imr"), ws, dom, run.ID, rr.RowNo, rr.SourceKey, rr.Status, rr.Error, string(jb), now)
		if err != nil {
			return nil, err
		}
	}
	s.RecordAudit(ctx, tx, u, "import.preview", "import_run", run.ID, 0, 1, "", requestID, map[string]any{"total": run.TotalRows, "valid": run.ValidRows, "errors": run.ErrorRows})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return run, nil
}

func (s *Service) GetImport(ctx context.Context, u *model.User, runID string) (*model.ImportRun, error) {
	ws, dom := wsDom(u)
	var run model.ImportRun
	err := s.db.QueryRowContext(ctx, `
		SELECT id, kind, file_name, status, total_rows, valid_rows, error_rows, created_rows, skipped_rows, created_by, created_at, updated_at
		FROM import_runs WHERE id = ? AND workspace_id = ? AND domain_id = ?
	`, runID, ws, dom).Scan(&run.ID, &run.Kind, &run.FileName, &run.Status, &run.TotalRows, &run.ValidRows, &run.ErrorRows, &run.CreatedRows, &run.SkippedRows, &run.CreatedBy, &run.CreatedAt, &run.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "IMPORT_NOT_FOUND", "Import run not found")
	}
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT row_no, source_key, status, error_message, row_json FROM import_rows WHERE import_run_id = ? ORDER BY row_no ASC`, run.ID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var rr model.ImportRowResult
			var raw string
			if err := rows.Scan(&rr.RowNo, &rr.SourceKey, &rr.Status, &rr.Error, &raw); err == nil {
				_ = json.Unmarshal([]byte(raw), &rr.Data)
				run.Rows = append(run.Rows, rr)
			}
		}
	}
	return &run, nil
}

func (s *Service) CommitImport(ctx context.Context, u *model.User, runID, requestID string) (*model.ImportRun, error) {
	if !u.HasRole("designer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Insufficient role to commit imports")
	}
	ws, dom := wsDom(u)
	run, err := s.GetImport(ctx, u, runID)
	if err != nil {
		return nil, err
	}
	if run.Status == "committed" {
		return run, nil
	}
	if run.ErrorRows > 0 {
		return nil, apiErr(http.StatusUnprocessableEntity, "IMPORT_HAS_ERRORS", "Fix invalid CSV rows before committing; failed batch leaves no partial records")
	}

	// Ensure default brand exists
	var defaultBrandID string
	_ = s.db.QueryRowContext(ctx, `SELECT id FROM brands WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at ASC LIMIT 1`, ws, dom).Scan(&defaultBrandID)
	if defaultBrandID == "" {
		return nil, apiErr(http.StatusUnprocessableEntity, "NO_BRAND", "Create at least one brand before importing assets")
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := s.NowISO()
	created := 0
	for _, rr := range run.Rows {
		if rr.Status != "valid" {
			continue
		}
		brandID := defaultBrandID
		if bc := strings.TrimSpace(rr.Data["brand_code"]); bc != "" {
			var found string
			if err := tx.QueryRowContext(ctx, `SELECT id FROM brands WHERE workspace_id = ? AND domain_id = ? AND code = ?`, ws, dom, bc).Scan(&found); err == nil && found != "" {
				brandID = found
			}
		}
		tags := []string{}
		if rawTags := strings.TrimSpace(rr.Data["tags"]); rawTags != "" {
			for _, p := range strings.Split(rawTags, "|") {
				if t := strings.TrimSpace(p); t != "" {
					tags = append(tags, t)
				}
			}
		}
		tagsJSON, _ := json.Marshal(tags)
		aid := newID("ast")
		_, err := tx.ExecContext(ctx, `
			INSERT INTO assets (id, workspace_id, domain_id, brand_id, code, type, title, series, campaign_tag, tags_json, locale, color_mode, author_name, source_origin, owner_id, owner_name, status, current_version_id, created_at, updated_at, row_version)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', '', ?, ?, 1)
		`, aid, ws, dom, brandID, rr.Data["code"], rr.Data["type"], rr.Data["title"], rr.Data["series"], rr.Data["campaign_tag"], string(tagsJSON),
			fallbackStr(rr.Data["locale"], "zh-CN"), fallbackStr(rr.Data["color_mode"], "RGB"), fallbackStr(rr.Data["author_name"], u.Nickname),
			fallbackStr(rr.Data["source_origin"], "csv_import"), u.ID, u.Nickname, now, now)
		if err != nil {
			return nil, apiErr(http.StatusConflict, "IMPORT_CONFLICT", fmt.Sprintf("Row %d (%s) conflict: %v", rr.RowNo, rr.Data["code"], err))
		}
		if extKey := strings.TrimSpace(rr.Data["external_key"]); extKey != "" {
			_, _ = tx.ExecContext(ctx, `
				INSERT OR IGNORE INTO asset_relations (id, workspace_id, domain_id, asset_id, source, external_key, relation, created_at)
				VALUES (?, ?, ?, ?, ?, ?, 'product_media', ?)
			`, newID("rel"), ws, dom, aid, fallbackStr(rr.Data["external_source"], "catalog"), extKey, now)
		}
		_, _ = tx.ExecContext(ctx, `UPDATE import_rows SET status = 'committed' WHERE import_run_id = ? AND row_no = ?`, run.ID, rr.RowNo)
		created++
	}

	_, err = tx.ExecContext(ctx, `UPDATE import_runs SET status = 'committed', created_rows = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?`, created, now, run.ID)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, tx, u, "import.commit", "import_run", run.ID, 1, 2, "", requestID, map[string]any{"created": created})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetImport(ctx, u, runID)
}

func fallbackStr(v, def string) string {
	if strings.TrimSpace(v) == "" {
		return def
	}
	return strings.TrimSpace(v)
}

// === Export Runs (Licenses CSV / Assets CSV / Compliance ZIP) ===

func (s *Service) ListExports(ctx context.Context, u *model.User) ([]model.ExportRun, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, kind, status, COALESCE(file_id,''), file_name, byte_size, created_by, created_at
		FROM export_runs WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at DESC LIMIT 50
	`, ws, dom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.ExportRun{}
	for rows.Next() {
		var er model.ExportRun
		if err := rows.Scan(&er.ID, &er.Kind, &er.Status, &er.FileID, &er.FileName, &er.ByteSize, &er.CreatedBy, &er.CreatedAt); err == nil {
			if er.FileID != "" {
				er.DownloadURL = "/api/files/" + er.FileID + "/download"
			}
			out = append(out, er)
		}
	}
	return out, nil
}

func (s *Service) CreateExport(ctx context.Context, u *model.User, kind, requestID string) (*model.ExportRun, error) {
	ws, dom := wsDom(u)
	if kind == "" {
		kind = "licenses_csv"
	}
	var payload []byte
	var fileName, mimeType string

	switch kind {
	case "licenses_csv":
		licenses, err := s.ListLicenses(ctx, u, "")
		if err != nil {
			return nil, err
		}
		var buf bytes.Buffer
		buf.Write([]byte{0xEF, 0xBB, 0xBF}) // UTF-8 BOM
		cw := csv.NewWriter(&buf)
		_ = cw.Write([]string{"code", "title", "holder", "status", "valid_from", "valid_to", "territory", "media", "redistribution_allowed", "embedding_allowed", "seat_limit", "seats_used", "renewal_owner"})
		for _, lic := range licenses {
			_ = cw.Write([]string{
				sanitizeCSVCell(lic.Code),
				sanitizeCSVCell(lic.Title),
				sanitizeCSVCell(lic.Holder),
				lic.Status,
				lic.ValidFrom,
				lic.ValidTo,
				strings.Join(lic.Territory, "|"),
				strings.Join(lic.Media, "|"),
				fmt.Sprintf("%t", lic.RedistributionAllowed),
				fmt.Sprintf("%t", lic.EmbeddingAllowed),
				fmt.Sprintf("%d", lic.SeatLimit),
				fmt.Sprintf("%d", lic.SeatsUsed),
				sanitizeCSVCell(lic.RenewalOwnerName),
			})
		}
		cw.Flush()
		payload = buf.Bytes()
		fileName = fmt.Sprintf("brand-licenses-%s.csv", s.Now().Format("20060102-150405"))
		mimeType = "text/csv; charset=utf-8"

	case "assets_csv":
		assets, err := s.ListAssets(ctx, u, AssetFilter{Limit: 100})
		if err != nil {
			return nil, err
		}
		var buf bytes.Buffer
		buf.Write([]byte{0xEF, 0xBB, 0xBF})
		cw := csv.NewWriter(&buf)
		_ = cw.Write([]string{"code", "brand", "type", "title", "status", "current_version", "license_status", "external_allowed", "width", "height", "author"})
		for _, a := range assets {
			_ = cw.Write([]string{
				sanitizeCSVCell(a.Code),
				sanitizeCSVCell(a.BrandTitle),
				a.Type,
				sanitizeCSVCell(a.Title),
				a.Status,
				fmt.Sprintf("v%d", a.CurrentVersionNo),
				a.LicenseStatus,
				fmt.Sprintf("%t", a.ExternalAllowed),
				fmt.Sprintf("%d", a.Width),
				fmt.Sprintf("%d", a.Height),
				sanitizeCSVCell(a.AuthorName),
			})
		}
		cw.Flush()
		payload = buf.Bytes()
		fileName = fmt.Sprintf("brand-assets-%s.csv", s.Now().Format("20060102-150405"))
		mimeType = "text/csv; charset=utf-8"

	case "guideline_bundle":
		guidelines, _ := s.ListGuidelines(ctx, u, "")
		licenses, _ := s.ListLicenses(ctx, u, "")
		var buf bytes.Buffer
		zw := zip.NewWriter(&buf)
		if f, err := zw.Create("guidelines.json"); err == nil {
			b, _ := json.MarshalIndent(guidelines, "", "  ")
			_, _ = f.Write(b)
		}
		if f, err := zw.Create("licenses-manifest.json"); err == nil {
			b, _ := json.MarshalIndent(licenses, "", "  ")
			_, _ = f.Write(b)
		}
		if f, err := zw.Create("NOTICE.txt"); err == nil {
			_, _ = io.WriteString(f, OfflineCopyNotice+"\nExported At: "+s.NowISO()+"\n")
		}
		_ = zw.Close()
		payload = buf.Bytes()
		fileName = fmt.Sprintf("brand-compliance-bundle-%s.zip", s.Now().Format("20060102-150405"))
		mimeType = "application/zip"

	default:
		return nil, apiErr(http.StatusBadRequest, "INVALID_EXPORT_KIND", "Supported export kinds: licenses_csv, assets_csv, guideline_bundle")
	}

	frec, err := s.SaveGeneratedFile(ctx, ws, dom, u.ID, fileName, mimeType, "other", "export", 0, 0, payload)
	if err != nil {
		return nil, err
	}
	now := s.NowISO()
	eid := newID("exp")
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO export_runs (id, workspace_id, domain_id, kind, status, file_id, file_name, byte_size, created_by, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?, ?, 1)
	`, eid, ws, dom, kind, frec.ID, fileName, frec.ByteSize, u.ID, now, now)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, s.db, u, "export.create", "export_run", eid, 0, 1, "", requestID, map[string]any{"kind": kind, "file_id": frec.ID})
	return &model.ExportRun{
		ID:          eid,
		Kind:        kind,
		Status:      "ready",
		FileID:      frec.ID,
		FileName:    fileName,
		ByteSize:    frec.ByteSize,
		DownloadURL: "/api/files/" + frec.ID + "/download",
		CreatedBy:   u.ID,
		CreatedAt:   now,
	}, nil
}

func (s *Service) ResumePendingJobs() int {
	ctx := context.Background()
	rows, err := s.db.QueryContext(ctx, `SELECT id, workspace_id, domain_id, ref_id FROM jobs WHERE kind = 'rendition' AND status IN ('queued','processing')`)
	if err != nil {
		return 0
	}
	defer rows.Close()
	type pending struct{ jobID, ws, dom, rendID string }
	var list []pending
	for rows.Next() {
		var p pending
		if err := rows.Scan(&p.jobID, &p.ws, &p.dom, &p.rendID); err == nil {
			list = append(list, p)
		}
	}
	for _, p := range list {
		_ = s.executeRenditionJob(ctx, p.ws, p.dom, p.jobID, p.rendID)
	}
	return len(list)
}
