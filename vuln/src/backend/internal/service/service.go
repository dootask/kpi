package service

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/dootask/vuln/internal/config"
	"github.com/dootask/vuln/internal/model"
	"github.com/dootask/vuln/internal/parser"
	"github.com/google/uuid"
)

type Service struct {
	db    *sql.DB
	cfg   *config.Config
	NowFn func() time.Time
	mu    sync.Mutex // serializes SQLite write transactions cleanly under high concurrency
}

func New(db *sql.DB, cfg *config.Config) *Service {
	return &Service{
		db:    db,
		cfg:   cfg,
		NowFn: func() time.Time { return time.Now().UTC() },
	}
}

func (s *Service) Now() time.Time {
	if s.NowFn != nil {
		return s.NowFn().UTC()
	}
	return time.Now().UTC()
}

func (s *Service) NowISO() string {
	return s.Now().Format(time.RFC3339)
}

func (s *Service) TodayInTZ(tz string) string {
	loc, err := time.LoadLocation(tz)
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
	}
	return s.Now().In(loc).Format("2006-01-02")
}

func (s *Service) CheckHealth() error {
	var mode string
	return s.db.QueryRow(`PRAGMA journal_mode`).Scan(&mode)
}

func (s *Service) ResolveStaffRole(userID int64) (string, []string, bool) {
	var role, sysJSON string
	err := s.db.QueryRow(
		`SELECT role, system_ids_json FROM role_bindings WHERE workspace_id = ? AND user_id = ? AND status = 'active' LIMIT 1`,
		model.DefaultWorkspaceID, userID,
	).Scan(&role, &sysJSON)
	if err != nil {
		return "", nil, false
	}
	var sysIDs []string
	_ = json.Unmarshal([]byte(sysJSON), &sysIDs)
	return role, sysIDs, true
}

type sqlQuerier interface {
	Query(query string, args ...any) (*sql.Rows, error)
}

func (s *Service) authorizedSystemIDsQ(q sqlQuerier, user *model.User) (all bool, ids []string) {
	if user == nil {
		return false, nil
	}
	if user.Permissions.CanReadAllSystems {
		return true, nil
	}
	set := make(map[string]struct{})
	for _, id := range user.ScopedSystems {
		if t := strings.TrimSpace(id); t != "" {
			set[t] = struct{}{}
		}
	}
	// Also include systems where user is owner_id
	rows, err := q.Query(
		`SELECT id FROM systems WHERE workspace_id = ? AND owner_id = ? AND status = 'active'`,
		model.DefaultWorkspaceID, user.ID,
	)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var sid string
			if rows.Scan(&sid) == nil && sid != "" {
				set[sid] = struct{}{}
			}
		}
	}
	out := make([]string, 0, len(set))
	for id := range set {
		out = append(out, id)
	}
	slices.Sort(out)
	return false, out
}

func (s *Service) AuthorizedSystemIDs(user *model.User) (all bool, ids []string) {
	return s.authorizedSystemIDsQ(s.db, user)
}

func (s *Service) CanAccessSystem(user *model.User, systemID string) bool {
	return s.canAccessSystemQ(s.db, user, systemID)
}

func (s *Service) canAccessSystemQ(q sqlQuerier, user *model.User, systemID string) bool {
	if user == nil {
		return false
	}
	all, ids := s.authorizedSystemIDsQ(q, user)
	if all {
		return true
	}
	return slices.Contains(ids, systemID)
}

// IdempotencyCheck checks an Idempotency-Key for a scope + request payload hash.
// Returns (cachedStatus, cachedBody, hit, err). If same key has different hash, returns 409 Conflict.
func (s *Service) IdempotencyCheck(scope, key string, payload []byte) (int, string, bool, error) {
	key = strings.TrimSpace(key)
	if key == "" {
		return 0, "", false, nil
	}
	h := sha256.Sum256(payload)
	reqHash := hex.EncodeToString(h[:])

	var storedHash, respBody string
	var respStatus int
	err := s.db.QueryRow(
		`SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE key = ? AND scope = ?`,
		key, scope,
	).Scan(&storedHash, &respStatus, &respBody)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, "", false, nil
	}
	if err != nil {
		return 0, "", false, err
	}
	if storedHash != reqHash {
		return 0, "", false, model.NewError(409, "idempotency_conflict", "Idempotency-Key was already used with a different request payload")
	}
	return respStatus, respBody, true, nil
}

func (s *Service) IdempotencySave(scope, key string, payload []byte, status int, body any) {
	key = strings.TrimSpace(key)
	if key == "" {
		return
	}
	h := sha256.Sum256(payload)
	reqHash := hex.EncodeToString(h[:])
	b, _ := json.Marshal(body)
	_, _ = s.db.Exec(
		`INSERT OR IGNORE INTO idempotency_keys(key, scope, workspace_id, request_hash, response_status, response_body, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		key, scope, model.DefaultWorkspaceID, reqHash, status, string(b), s.NowISO(),
	)
}

func (s *Service) recordAuditTx(tx *sql.Tx, user *model.User, entityType, entityID, action string, beforeObj, afterObj any, reason, reqID string) error {
	var beforeStr, afterStr string
	if beforeObj != nil {
		b, _ := json.Marshal(beforeObj)
		beforeStr, _, _ = parser.RedactSensitive(string(b))
	}
	if afterObj != nil {
		b, _ := json.Marshal(afterObj)
		afterStr, _, _ = parser.RedactSensitive(string(b))
	}
	cleanReason, _, _ := parser.RedactSensitive(reason)
	var actorID int64
	var actorName, actorRole string
	if user != nil {
		actorID = user.ID
		actorName = user.Nickname
		actorRole = user.Role
	}
	_, err := tx.Exec(
		`INSERT INTO audit_events(id, workspace_id, domain_id, entity_type, entity_id, action, actor_id, actor_name, actor_role, before_json, after_json, reason, source, request_id, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'api', ?, ?)`,
		uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID,
		entityType, entityID, action, actorID, actorName, actorRole,
		beforeStr, afterStr, cleanReason, reqID, s.NowISO(),
	)
	return err
}

func (s *Service) recordOutboxTx(tx *sql.Tx, eventType, dedupKey, recipientKey string, payload any) error {
	b, _ := json.Marshal(payload)
	cleanPayload, _, _ := parser.RedactSensitive(string(b))
	now := s.NowISO()
	_, err := tx.Exec(
		`INSERT OR IGNORE INTO outbox(id, workspace_id, domain_id, event_type, dedup_key, channel, recipient_key, payload_json, status, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, 'app_message', ?, ?, 'pending', ?, ?)`,
		uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID,
		eventType, dedupKey, recipientKey, cleanPayload, now, now,
	)
	return err
}

// SweepExpiredExceptions transitions approved accepted_risk exceptions past expires_at -> expired
// and returns the linked instance to status='triaged' with audit history.
func (s *Service) SweepExpiredExceptions() (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	nowISO := s.NowISO()
	today := s.TodayInTZ(s.cfg.Timezone)

	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	rows, err := tx.Query(
		`SELECT e.id, e.instance_id, e.expires_at, i.status, i.cycle_no
		 FROM exceptions e
		 JOIN instances i ON i.id = e.instance_id
		 WHERE e.workspace_id = ? AND e.type = 'accepted_risk' AND e.status = 'approved'
		   AND e.expires_at != '' AND substr(e.expires_at, 1, 10) < ?`,
		model.DefaultWorkspaceID, today,
	)
	if err != nil {
		return 0, err
	}
	type expItem struct {
		excID      string
		instID     string
		expiresAt  string
		instStatus string
		cycleNo    int
	}
	var expired []expItem
	for rows.Next() {
		var it expItem
		if err := rows.Scan(&it.excID, &it.instID, &it.expiresAt, &it.instStatus, &it.cycleNo); err == nil {
			expired = append(expired, it)
		}
	}
	rows.Close()

	if len(expired) == 0 {
		return 0, nil
	}

	for _, it := range expired {
		_, err := tx.Exec(
			`UPDATE exceptions SET status = 'expired', row_version = row_version + 1, updated_at = ? WHERE id = ?`,
			nowISO, it.excID,
		)
		if err != nil {
			return 0, err
		}
		if it.instStatus == "accepted_risk" {
			_, err = tx.Exec(
				`UPDATE instances SET status = 'triaged', row_version = row_version + 1, updated_at = ? WHERE id = ?`,
				nowISO, it.instID,
			)
			if err != nil {
				return 0, err
			}
			_, err = tx.Exec(
				`UPDATE instance_cycles SET outcome = 'open' WHERE instance_id = ? AND cycle_no = ? AND outcome = 'accepted_risk'`,
				it.instID, it.cycleNo,
			)
			if err != nil {
				return 0, err
			}
			_, err = tx.Exec(
				`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
				 VALUES (?, ?, ?, ?, ?, 'accepted_risk', 'triaged', 'exception_expired', ?, 0, 'System Scheduler', ?)`,
				uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, it.instID, it.cycleNo,
				"Risk acceptance expired on "+it.expiresAt, nowISO,
			)
			if err != nil {
				return 0, err
			}
			_ = s.recordAuditTx(tx, nil, "exception", it.excID, "expire",
				map[string]any{"status": "approved"},
				map[string]any{"status": "expired", "instance_status": "triaged"},
				"Risk acceptance expired on "+it.expiresAt, "scheduler",
			)
			_ = s.recordOutboxTx(tx, "exception_expired", "exc-exp-"+it.excID, "security_ops",
				map[string]any{"exception_id": it.excID, "instance_id": it.instID, "expired_on": it.expiresAt},
			)
		}
	}

	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return len(expired), nil
}

// GetSettings returns workspace SLA & storage settings.
func (s *Service) GetSettings() (*model.Settings, error) {
	st := &model.Settings{
		OrgName:  s.cfg.OrgName,
		Timezone: s.cfg.Timezone,
		SLADaysByPriority: map[string]int{
			"critical": 3,
			"high":     7,
			"medium":   30,
			"low":      90,
		},
		MaxUploadMB:         s.cfg.MaxUploadMB,
		WorkspaceQuotaBytes: s.cfg.WorkspaceQuota,
		StorageWarnPct:      80,
		RetentionDays:       365,
		LegalHoldEnabled:    false,
	}

	var valJSON string
	err := s.db.QueryRow(`SELECT value_json FROM settings WHERE key = 'vuln_policy'`).Scan(&valJSON)
	if err == nil && valJSON != "" {
		var saved model.Settings
		if json.Unmarshal([]byte(valJSON), &saved) == nil {
			if saved.OrgName != "" {
				st.OrgName = saved.OrgName
			}
			if saved.Timezone != "" {
				st.Timezone = saved.Timezone
			}
			if len(saved.SLADaysByPriority) > 0 {
				for k, v := range saved.SLADaysByPriority {
					if v > 0 {
						st.SLADaysByPriority[k] = v
					}
				}
			}
			if saved.RetentionDays > 0 {
				st.RetentionDays = saved.RetentionDays
			}
			st.LegalHoldEnabled = saved.LegalHoldEnabled
		}
	}
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(size_bytes), 0) FROM files WHERE workspace_id = ?`, model.DefaultWorkspaceID).Scan(&st.UsedStorageBytes)
	return st, nil
}

func (s *Service) UpdateSettings(user *model.User, req model.Settings, reqID string) (*model.Settings, error) {
	if !user.Permissions.CanManageSettings {
		return nil, model.NewError(403, "forbidden", "only security administrators can update settings")
	}
	cur, err := s.GetSettings()
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.OrgName) != "" {
		cur.OrgName = strings.TrimSpace(req.OrgName)
	}
	if strings.TrimSpace(req.Timezone) != "" {
		if _, err := time.LoadLocation(req.Timezone); err != nil {
			return nil, model.NewError(422, "invalid_timezone", "invalid IANA timezone")
		}
		cur.Timezone = req.Timezone
	}
	for k, v := range req.SLADaysByPriority {
		if v > 0 && v <= 3650 {
			cur.SLADaysByPriority[k] = v
		}
	}
	if req.RetentionDays > 0 {
		cur.RetentionDays = req.RetentionDays
	}
	cur.LegalHoldEnabled = req.LegalHoldEnabled

	b, _ := json.Marshal(cur)
	now := s.NowISO()
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(
		`INSERT INTO settings(key, workspace_id, domain_id, value_json, row_version, created_at, updated_at)
		 VALUES ('vuln_policy', ?, ?, ?, 1, ?, ?)
		 ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, row_version = row_version + 1, updated_at = excluded.updated_at`,
		model.DefaultWorkspaceID, model.DefaultDomainID, string(b), now, now,
	)
	if err != nil {
		return nil, err
	}
	if err := s.recordAuditTx(tx, user, "settings", "vuln_policy", "update", nil, cur, "policy updated", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return cur, nil
}

func (s *Service) ListRoleBindings(user *model.User) ([]model.RoleBinding, error) {
	if !user.Permissions.CanManageSettings && !user.Permissions.CanViewAudit {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to list role bindings")
	}
	rows, err := s.db.Query(
		`SELECT id, workspace_id, domain_id, user_id, display_name, role, system_ids_json, status, updated_by, created_at, updated_at
		 FROM role_bindings WHERE workspace_id = ? ORDER BY updated_at DESC`,
		model.DefaultWorkspaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.RoleBinding{}
	for rows.Next() {
		var rb model.RoleBinding
		var sysJSON string
		if err := rows.Scan(&rb.ID, &rb.WorkspaceID, &rb.DomainID, &rb.UserID, &rb.DisplayName, &rb.Role, &sysJSON, &rb.Status, &rb.UpdatedBy, &rb.CreatedAt, &rb.UpdatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(sysJSON), &rb.SystemIDs)
		if rb.SystemIDs == nil {
			rb.SystemIDs = []string{}
		}
		out = append(out, rb)
	}
	return out, nil
}

func (s *Service) UpsertRoleBinding(user *model.User, targetUserID int64, displayName, role string, systemIDs []string, status, reqID string) (*model.RoleBinding, error) {
	if !user.Permissions.CanManageSettings {
		return nil, model.NewError(403, "forbidden", "only security administrators can manage role bindings")
	}
	if targetUserID <= 0 {
		return nil, model.NewError(422, "invalid_user", "user_id must be positive")
	}
	validRoles := []string{"security_admin", "security_ops", "system_owner", "fixer", "verifier", "auditor", "viewer"}
	if !slices.Contains(validRoles, role) {
		return nil, model.NewError(422, "invalid_role", "unsupported role: "+role)
	}
	if status == "" {
		status = "active"
	}
	if systemIDs == nil {
		systemIDs = []string{}
	}
	sysJSON, _ := json.Marshal(systemIDs)
	now := s.NowISO()
	id := uuid.NewString()

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(
		`INSERT INTO role_bindings(id, workspace_id, domain_id, user_id, display_name, role, system_ids_json, status, updated_by, row_version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
		 ON CONFLICT(workspace_id, domain_id, user_id) DO UPDATE SET
		   display_name = excluded.display_name,
		   role = excluded.role,
		   system_ids_json = excluded.system_ids_json,
		   status = excluded.status,
		   updated_by = excluded.updated_by,
		   row_version = row_version + 1,
		   updated_at = excluded.updated_at`,
		id, model.DefaultWorkspaceID, model.DefaultDomainID, targetUserID, strings.TrimSpace(displayName), role, string(sysJSON), status, user.ID, now, now,
	)
	if err != nil {
		return nil, err
	}
	rb := &model.RoleBinding{
		ID:          id,
		WorkspaceID: model.DefaultWorkspaceID,
		DomainID:    model.DefaultDomainID,
		UserID:      targetUserID,
		DisplayName: strings.TrimSpace(displayName),
		Role:        role,
		SystemIDs:   systemIDs,
		Status:      status,
		UpdatedBy:   user.ID,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	_ = s.recordAuditTx(tx, user, "role_binding", fmt.Sprintf("%d", targetUserID), "upsert", nil, rb, "role updated", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return rb, nil
}

// Templates management (C5)
func (s *Service) ListTemplates() ([]model.TemplateItem, error) {
	rows, err := s.db.Query(
		`SELECT t.id, t.code, t.name, t.format, t.latest_version, COALESCE(tv.mapping_json, '{}'), COALESCE(tv.sample_content, ''), t.status, t.created_at, t.updated_at
		 FROM templates t
		 LEFT JOIN template_versions tv ON tv.template_id = t.id AND tv.version_no = t.latest_version
		 WHERE t.workspace_id = ? ORDER BY t.code ASC`,
		model.DefaultWorkspaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.TemplateItem{}
	for rows.Next() {
		var it model.TemplateItem
		if err := rows.Scan(&it.ID, &it.Code, &it.Name, &it.Format, &it.LatestVersion, &it.MappingJSON, &it.SampleContent, &it.Status, &it.CreatedAt, &it.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, nil
}

func (s *Service) CreateTemplate(user *model.User, code, name, format, mappingJSON, sampleContent, reqID string) (*model.TemplateItem, error) {
	if !user.Permissions.CanManageSettings {
		return nil, model.NewError(403, "forbidden", "only security administrators can create templates")
	}
	code = strings.TrimSpace(code)
	name = strings.TrimSpace(name)
	if code == "" || name == "" {
		return nil, model.NewError(422, "invalid_template", "code and name are required")
	}
	if !slices.Contains([]string{"csv", "json", "sarif"}, format) {
		return nil, model.NewError(422, "invalid_format", "format must be csv, json, or sarif")
	}
	if mappingJSON == "" {
		mappingJSON = "{}"
	}
	now := s.NowISO()
	id := uuid.NewString()

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(
		`INSERT INTO templates(id, workspace_id, domain_id, code, name, format, latest_version, status, row_version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, 1, 'draft', 1, ?, ?)`,
		id, model.DefaultWorkspaceID, model.DefaultDomainID, code, name, format, now, now,
	)
	if err != nil {
		return nil, model.NewError(409, "template_exists", "template code already exists")
	}
	_, err = tx.Exec(
		`INSERT INTO template_versions(id, template_id, version_no, mapping_json, sample_content, created_by, created_at)
		 VALUES (?, ?, 1, ?, ?, ?, ?)`,
		uuid.NewString(), id, mappingJSON, sampleContent, user.ID, now,
	)
	if err != nil {
		return nil, err
	}
	it := &model.TemplateItem{
		ID: id, Code: code, Name: name, Format: format, LatestVersion: 1,
		MappingJSON: mappingJSON, SampleContent: sampleContent, Status: "draft",
		CreatedAt: now, UpdatedAt: now,
	}
	_ = s.recordAuditTx(tx, user, "template", id, "create", nil, it, "template created", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return it, nil
}

func (s *Service) CreateTemplateVersion(user *model.User, templateID, mappingJSON, sampleContent, reqID string) (*model.TemplateItem, error) {
	if !user.Permissions.CanManageSettings {
		return nil, model.NewError(403, "forbidden", "only security administrators can publish template versions")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var it model.TemplateItem
	err = tx.QueryRow(
		`SELECT id, code, name, format, latest_version, status, created_at FROM templates WHERE id = ? AND workspace_id = ?`,
		templateID, model.DefaultWorkspaceID,
	).Scan(&it.ID, &it.Code, &it.Name, &it.Format, &it.LatestVersion, &it.Status, &it.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, model.NewError(404, "not_found", "template not found")
	}
	if err != nil {
		return nil, err
	}
	nextVer := it.LatestVersion + 1
	now := s.NowISO()
	_, err = tx.Exec(
		`INSERT INTO template_versions(id, template_id, version_no, mapping_json, sample_content, created_by, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		uuid.NewString(), templateID, nextVer, mappingJSON, sampleContent, user.ID, now,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`UPDATE templates SET latest_version = ?, status = 'active', row_version = row_version + 1, updated_at = ? WHERE id = ?`,
		nextVer, now, templateID,
	)
	if err != nil {
		return nil, err
	}
	it.LatestVersion = nextVer
	it.MappingJSON = mappingJSON
	it.SampleContent = sampleContent
	it.Status = "active"
	it.UpdatedAt = now
	_ = s.recordAuditTx(tx, user, "template", templateID, "new_version", nil, it, "template version created", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &it, nil
}

// File upload & authorized download (C4)
func (s *Service) UploadFile(user *model.User, filename string, data []byte, entityType, entityID, systemID, reqID string) (*model.StoredFile, error) {
	if user == nil || (!user.Permissions.CanImportScans && !user.Permissions.CanRemediate && !user.Permissions.CanVerifyRetest && !user.Permissions.CanRequestException) {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to upload files")
	}
	maxBytes := s.cfg.MaxUploadMB * 1024 * 1024
	if int64(len(data)) > maxBytes {
		return nil, model.NewError(413, "file_too_large", fmt.Sprintf("file exceeds %d MB limit", s.cfg.MaxUploadMB))
	}
	if len(data) == 0 {
		return nil, model.NewError(422, "empty_file", "uploaded file is empty")
	}

	var used int64
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(size_bytes), 0) FROM files WHERE workspace_id = ?`, model.DefaultWorkspaceID).Scan(&used)
	if used+int64(len(data)) > s.cfg.WorkspaceQuota {
		return nil, model.NewError(413, "quota_exceeded", "workspace attachment storage quota exceeded")
	}

	// Safe magic-byte + extension validation (no executable scripts)
	ext := strings.ToLower(filepath.Ext(filename))
	allowedExts := []string{".csv", ".json", ".sarif", ".txt", ".log", ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".md"}
	if ext != "" && !slices.Contains(allowedExts, ext) {
		return nil, model.NewError(422, "unsupported_file_type", "unsupported file extension: "+ext)
	}
	sniffed := http.DetectContentType(data)
	if strings.Contains(sniffed, "text/html") || strings.Contains(sniffed, "application/x-executable") {
		return nil, model.NewError(422, "unsafe_file_type", "disallowed file content type: "+sniffed)
	}
	if systemID != "" && !s.CanAccessSystem(user, systemID) {
		return nil, model.NewError(404, "not_found", "target system not found")
	}

	sum := sha256.Sum256(data)
	hashHex := hex.EncodeToString(sum[:])
	fileKey := uuid.NewString() + ext
	blobPath := filepath.Join(s.cfg.DataDir, "blobs", fileKey)
	if err := os.WriteFile(blobPath, data, 0o600); err != nil {
		return nil, fmt.Errorf("write blob: %w", err)
	}

	now := s.NowISO()
	id := uuid.NewString()
	cleanName := filepath.Base(strings.TrimSpace(filename))
	if cleanName == "" || cleanName == "." {
		cleanName = "upload" + ext
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO files(id, workspace_id, domain_id, file_key, sha256, filename, content_type, size_bytes, uploaded_by, uploaded_by_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, model.DefaultWorkspaceID, model.DefaultDomainID, fileKey, hashHex, cleanName, sniffed, int64(len(data)), user.ID, user.Nickname, now,
	)
	if err != nil {
		return nil, err
	}
	if entityType != "" && entityID != "" {
		_, err = tx.Exec(
			`INSERT INTO file_refs(id, workspace_id, domain_id, file_id, entity_type, entity_id, system_id, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, id, entityType, entityID, systemID, now,
		)
		if err != nil {
			return nil, err
		}
	}
	sf := &model.StoredFile{
		ID: id, FileKey: fileKey, SHA256: hashHex, Filename: cleanName,
		ContentType: sniffed, SizeBytes: int64(len(data)), EntityType: entityType,
		EntityID: entityID, UploadedBy: user.ID, UploadedByName: user.Nickname, CreatedAt: now,
	}
	_ = s.recordAuditTx(tx, user, "file", id, "upload", nil, map[string]any{"filename": cleanName, "size": len(data), "sha256": hashHex}, "file uploaded", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return sf, nil
}

func (s *Service) DownloadFile(user *model.User, fileID string) (*model.StoredFile, []byte, error) {
	if user == nil {
		return nil, nil, model.NewError(401, "unauthorized", "authentication required")
	}
	var sf model.StoredFile
	err := s.db.QueryRow(
		`SELECT id, file_key, sha256, filename, content_type, size_bytes, uploaded_by, uploaded_by_name, created_at
		 FROM files WHERE id = ? AND workspace_id = ?`,
		fileID, model.DefaultWorkspaceID,
	).Scan(&sf.ID, &sf.FileKey, &sf.SHA256, &sf.Filename, &sf.ContentType, &sf.SizeBytes, &sf.UploadedBy, &sf.UploadedByName, &sf.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, model.NewError(404, "not_found", "file not found")
	}
	if err != nil {
		return nil, nil, err
	}

	// Verify system scope if file is linked to a system
	var sysID string
	_ = s.db.QueryRow(`SELECT system_id FROM file_refs WHERE file_id = ? AND system_id != '' LIMIT 1`, fileID).Scan(&sysID)
	if sysID != "" && !s.CanAccessSystem(user, sysID) {
		return nil, nil, model.NewError(404, "not_found", "file not found")
	}

	blobPath := filepath.Join(s.cfg.DataDir, "blobs", sf.FileKey)
	data, err := os.ReadFile(blobPath)
	if err != nil {
		return nil, nil, model.NewError(404, "file_missing", "stored blob is unavailable")
	}
	return &sf, data, nil
}

// DeleteDraft supports C5 whitelisted unreferenced draft deletion only.
func (s *Service) DeleteDraft(user *model.User, kind, id, reqID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	switch kind {
	case "remediation_plan":
		if !user.Permissions.CanRemediate && !user.Permissions.CanAssign && !user.Permissions.CanManageSettings {
			return model.NewError(403, "forbidden", "insufficient permissions to delete remediation plan draft")
		}
		var status string
		err := tx.QueryRow(`SELECT status FROM remediation_plans WHERE id = ? AND workspace_id = ?`, id, model.DefaultWorkspaceID).Scan(&status)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "draft not found")
		}
		if err != nil {
			return err
		}
		if status != "draft" {
			return model.NewError(409, "not_a_draft", "only unactivated draft plans can be deleted")
		}
		if _, err := tx.Exec(`DELETE FROM remediation_plans WHERE id = ?`, id); err != nil {
			return err
		}
	case "template":
		if !user.Permissions.CanManageSettings {
			return model.NewError(403, "forbidden", "only security administrators can delete template drafts")
		}
		var status string
		err := tx.QueryRow(`SELECT status FROM templates WHERE id = ? AND workspace_id = ?`, id, model.DefaultWorkspaceID).Scan(&status)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "draft not found")
		}
		if err != nil {
			return err
		}
		if status != "draft" {
			return model.NewError(409, "not_a_draft", "only draft templates can be deleted")
		}
		if _, err := tx.Exec(`DELETE FROM templates WHERE id = ?`, id); err != nil {
			return err
		}
	default:
		return model.NewError(422, "invalid_draft_kind", "draft kind must be remediation_plan or template")
	}

	_ = s.recordAuditTx(tx, user, kind, id, "delete_draft", nil, nil, "unreferenced draft deleted", reqID)
	return tx.Commit()
}

func (s *Service) GetJob(user *model.User, jobID string) (*model.JobRecord, error) {
	if user == nil {
		return nil, model.NewError(401, "unauthorized", "authentication required")
	}
	var j model.JobRecord
	err := s.db.QueryRow(
		`SELECT id, kind, dedup_key, status, payload_json, result_json, attempts, last_error, created_at, updated_at
		 FROM jobs WHERE id = ? AND workspace_id = ?`,
		jobID, model.DefaultWorkspaceID,
	).Scan(&j.ID, &j.Kind, &j.DedupKey, &j.Status, &j.PayloadJSON, &j.ResultJSON, &j.Attempts, &j.LastError, &j.CreatedAt, &j.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, model.NewError(404, "not_found", "job not found")
	}
	if err != nil {
		return nil, err
	}
	return &j, nil
}

// Saved views
func (s *Service) ListSavedViews(user *model.User, tab string) ([]model.SavedView, error) {
	q := `SELECT id, user_id, tab, name, filter_json, created_at FROM saved_views WHERE workspace_id = ? AND user_id = ?`
	args := []any{model.DefaultWorkspaceID, user.ID}
	if tab != "" {
		q += ` AND tab = ?`
		args = append(args, tab)
	}
	q += ` ORDER BY created_at DESC`
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.SavedView{}
	for rows.Next() {
		var v model.SavedView
		if err := rows.Scan(&v.ID, &v.UserID, &v.Tab, &v.Name, &v.FilterJSON, &v.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, nil
}

func (s *Service) CreateSavedView(user *model.User, tab, name, filterJSON string) (*model.SavedView, error) {
	name = strings.TrimSpace(name)
	if tab == "" || name == "" {
		return nil, model.NewError(422, "invalid_view", "tab and name are required")
	}
	v := &model.SavedView{
		ID: uuid.NewString(), UserID: user.ID, Tab: tab, Name: name, FilterJSON: filterJSON, CreatedAt: s.NowISO(),
	}
	_, err := s.db.Exec(
		`INSERT INTO saved_views(id, workspace_id, user_id, tab, name, filter_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		v.ID, model.DefaultWorkspaceID, v.UserID, v.Tab, v.Name, v.FilterJSON, v.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return v, nil
}

func (s *Service) DeleteSavedView(user *model.User, id string) error {
	res, err := s.db.Exec(`DELETE FROM saved_views WHERE id = ? AND user_id = ?`, id, user.ID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return model.NewError(404, "not_found", "saved view not found")
	}
	return nil
}

// Task links (associating external host addTask ID without replacing vulnerability status)
func (s *Service) LinkTask(user *model.User, entityType, entityID, externalTaskID, taskTitle, projectID, assigneeName, reqID string) (*model.TaskLink, error) {
	if strings.TrimSpace(externalTaskID) == "" || strings.TrimSpace(entityID) == "" {
		return nil, model.NewError(422, "invalid_task_link", "entity_id and external_task_id are required")
	}
	if entityType == "" {
		entityType = "instance"
	}
	if entityType == "instance" {
		var sysID string
		if err := s.db.QueryRow(`SELECT system_id FROM instances WHERE id = ?`, entityID).Scan(&sysID); err != nil {
			return nil, model.NewError(404, "not_found", "instance not found")
		}
		if !s.CanAccessSystem(user, sysID) {
			return nil, model.NewError(404, "not_found", "instance not found")
		}
	}
	tl := &model.TaskLink{
		ID: uuid.NewString(), EntityType: entityType, EntityID: entityID,
		ExternalTaskID: strings.TrimSpace(externalTaskID), TaskTitle: strings.TrimSpace(taskTitle),
		ProjectID: strings.TrimSpace(projectID), AssigneeName: strings.TrimSpace(assigneeName),
		CreatedBy: user.ID, CreatedByName: user.Nickname, CreatedAt: s.NowISO(),
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(
		`INSERT OR IGNORE INTO task_links(id, workspace_id, domain_id, entity_type, entity_id, external_task_id, task_title, project_id, assignee_name, created_by, created_by_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		tl.ID, model.DefaultWorkspaceID, model.DefaultDomainID, tl.EntityType, tl.EntityID,
		tl.ExternalTaskID, tl.TaskTitle, tl.ProjectID, tl.AssigneeName, tl.CreatedBy, tl.CreatedByName, tl.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	_ = s.recordAuditTx(tx, user, entityType, entityID, "link_task", nil, tl, "linked workspace task", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return tl, nil
}

// StartBackgroundWorker periodically sweeps expired exceptions and expired temporary export bundles (24h).
func (s *Service) StartBackgroundWorker(ctx context.Context) {
	go func() {
		ticker := time.NewTicker(5 * time.Minute)
		defer ticker.Stop()
		_, _ = s.SweepExpiredExceptions()
		s.cleanupExpiredExports()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				_, _ = s.SweepExpiredExceptions()
				s.cleanupExpiredExports()
			}
		}
	}()
}

func (s *Service) cleanupExpiredExports() {
	now := s.NowISO()
	rows, err := s.db.Query(`SELECT id, file_path FROM export_runs WHERE status = 'completed' AND expires_at < ?`, now)
	if err != nil {
		return
	}
	type exp struct{ id, fp string }
	var expired []exp
	for rows.Next() {
		var e exp
		if rows.Scan(&e.id, &e.fp) == nil {
			expired = append(expired, e)
		}
	}
	rows.Close()
	for _, e := range expired {
		if e.fp != "" {
			_ = os.Remove(e.fp)
		}
		_, _ = s.db.Exec(`UPDATE export_runs SET status = 'expired' WHERE id = ?`, e.id)
	}
}

func ReadLimitedBody(r io.Reader, maxBytes int64) ([]byte, error) {
	lr := io.LimitReader(r, maxBytes+1)
	b, err := io.ReadAll(lr)
	if err != nil {
		return nil, err
	}
	if int64(len(b)) > maxBytes {
		return nil, model.NewError(413, "payload_too_large", "request body exceeds maximum allowed size")
	}
	return b, nil
}
