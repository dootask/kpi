package service

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/planogram/internal/config"
	"github.com/dootask/planogram/internal/model"
	"github.com/google/uuid"
)

type AppError struct {
	Status      int          `json:"-"`
	Code        string       `json:"code"`
	Message     string       `json:"message"`
	FieldErrors []FieldError `json:"field_errors,omitempty"`
}

type FieldError struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

func (e *AppError) Error() string {
	return e.Message
}

func errBadRequest(code, msg string, fields ...FieldError) *AppError {
	return &AppError{Status: http.StatusBadRequest, Code: code, Message: msg, FieldErrors: fields}
}

func errForbidden(code, msg string) *AppError {
	return &AppError{Status: http.StatusForbidden, Code: code, Message: msg}
}

func errNotFound(msg string) *AppError {
	return &AppError{Status: http.StatusNotFound, Code: "not_found", Message: msg}
}

func errConflict(code, msg string) *AppError {
	return &AppError{Status: http.StatusConflict, Code: code, Message: msg}
}

func errUnprocessable(code, msg string, fields ...FieldError) *AppError {
	return &AppError{Status: http.StatusUnprocessableEntity, Code: code, Message: msg, FieldErrors: fields}
}

func errPayloadTooLarge(code, msg string) *AppError {
	return &AppError{Status: http.StatusRequestEntityTooLarge, Code: code, Message: msg}
}

type Service struct {
	db  *sql.DB
	cfg *config.Config
}

func New(sqlDB *sql.DB, cfg *config.Config) *Service {
	return &Service{db: sqlDB, cfg: cfg}
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func newID(prefix string) string {
	return prefix + "-" + strings.ReplaceAll(uuid.New().String(), "-", "")[:16]
}

func wsDom(u *model.User) (string, string) {
	ws, dom := "default", "default"
	if u != nil {
		if u.WorkspaceID != "" {
			ws = u.WorkspaceID
		}
		if u.DomainID != "" {
			dom = u.DomainID
		}
	}
	return ws, dom
}

func roundPctFromBP(bp int) float64 {
	return math.Round(float64(bp)) / 100.0
}

func computeBP(passed, applicable int) int {
	if applicable <= 0 {
		return 0
	}
	return int(math.Round(float64(passed) * 10000.0 / float64(applicable)))
}

func marshalJSON(v any) string {
	if v == nil {
		return "{}"
	}
	b, err := json.Marshal(v)
	if err != nil {
		return "{}"
	}
	return string(b)
}

func (s *Service) recordAuditTx(tx *sql.Tx, u *model.User, entityType, entityID, action string, beforeObj, afterObj any, reason, reqID string) error {
	ws, dom := wsDom(u)
	actorID := int64(0)
	actorName := ""
	if u != nil {
		actorID = u.ID
		actorName = u.Nickname
	}
	beforeStr := ""
	if beforeObj != nil {
		beforeStr = marshalJSON(beforeObj)
	}
	afterStr := ""
	if afterObj != nil {
		afterStr = marshalJSON(afterObj)
	}
	_, err := tx.Exec(
		`INSERT INTO audit_events(id, workspace_id, domain_id, entity_type, entity_id, action, actor_id, actor_name, before_json, after_json, reason, source, request_id, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'api', ?, ?)`,
		newID("aud"), ws, dom, entityType, entityID, action, actorID, actorName, beforeStr, afterStr, reason, reqID, nowUTC(),
	)
	return err
}

func (s *Service) CheckIdempotency(key, scope string, rawBody []byte) (hit bool, status int, body string, err error) {
	key = strings.TrimSpace(key)
	if key == "" {
		return false, 0, "", nil
	}
	sum := sha256.Sum256(rawBody)
	reqHash := hex.EncodeToString(sum[:])

	var savedHash string
	var savedStatus int
	var savedBody string
	qerr := s.db.QueryRow(
		`SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE key = ? AND scope = ?`,
		key, scope,
	).Scan(&savedHash, &savedStatus, &savedBody)
	if errors.Is(qerr, sql.ErrNoRows) {
		return false, 0, "", nil
	}
	if qerr != nil {
		return false, 0, "", qerr
	}
	if savedHash != reqHash {
		return false, 0, "", errConflict("idempotency_payload_mismatch", "Idempotency-Key already used with a different request payload")
	}
	return true, savedStatus, savedBody, nil
}

func (s *Service) SaveIdempotency(key, scope string, rawBody []byte, status int, respBody string) {
	key = strings.TrimSpace(key)
	if key == "" {
		return
	}
	sum := sha256.Sum256(rawBody)
	reqHash := hex.EncodeToString(sum[:])
	_, _ = s.db.Exec(
		`INSERT OR IGNORE INTO idempotency_keys(key, scope, request_hash, response_status, response_body, created_at)
		 VALUES(?, ?, ?, ?, ?, ?)`,
		key, scope, reqHash, status, respBody, nowUTC(),
	)
}

func sanitizeCSVCell(v string) string {
	trimmed := strings.TrimLeft(v, " \t\r\n")
	if len(trimmed) > 0 {
		switch trimmed[0] {
		case '=', '+', '-', '@':
			return "'" + v
		}
	}
	return v
}

func (s *Service) ListAuditEvents(u *model.User, limit int) ([]model.AuditEvent, error) {
	if !u.HasRole("admin") && !u.HasRole("supervisor") {
		return nil, errForbidden("forbidden", "Audit events require administrator or supervisor privileges")
	}
	ws, dom := wsDom(u)
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.db.Query(
		`SELECT id, entity_type, entity_id, action, actor_id, actor_name, before_json, after_json, reason, source, request_id, created_at
		 FROM audit_events WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at DESC LIMIT ?`,
		ws, dom, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.AuditEvent, 0)
	for rows.Next() {
		var e model.AuditEvent
		if err := rows.Scan(&e.ID, &e.EntityType, &e.EntityID, &e.Action, &e.ActorID, &e.ActorName, &e.BeforeJSON, &e.AfterJSON, &e.Reason, &e.Source, &e.RequestID, &e.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, nil
}

func (s *Service) DeleteDraft(u *model.User, kind, id, reqID string) error {
	ws, dom := wsDom(u)
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	switch kind {
	case "plan_version":
		var status string
		err := tx.QueryRow(`SELECT status FROM plan_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?`, id, ws, dom).Scan(&status)
		if errors.Is(err, sql.ErrNoRows) {
			return errNotFound("Draft not found")
		}
		if err != nil {
			return err
		}
		if status != "draft" {
			return errConflict("not_a_draft", "Only draft plan versions can be deleted")
		}
		var refs int
		_ = tx.QueryRow(`SELECT COUNT(1) FROM plan_assignments WHERE version_id = ?`, id).Scan(&refs)
		if refs > 0 {
			return errConflict("draft_referenced", "Draft is referenced by assignments")
		}
		if _, err := tx.Exec(`DELETE FROM plan_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?`, id, ws, dom); err != nil {
			return err
		}
		if err := s.recordAuditTx(tx, u, "plan_version", id, "delete_draft", map[string]string{"status": status}, nil, "draft deleted", reqID); err != nil {
			return err
		}
	case "visit_schedule":
		var status string
		err := tx.QueryRow(`SELECT status FROM visit_schedules WHERE id = ? AND workspace_id = ? AND domain_id = ?`, id, ws, dom).Scan(&status)
		if errors.Is(err, sql.ErrNoRows) {
			return errNotFound("Schedule not found")
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM visit_schedules WHERE id = ? AND workspace_id = ? AND domain_id = ?`, id, ws, dom); err != nil {
			return err
		}
		if err := s.recordAuditTx(tx, u, "visit_schedule", id, "delete_draft", map[string]string{"status": status}, nil, "schedule deleted", reqID); err != nil {
			return err
		}
	default:
		return errBadRequest("invalid_draft_kind", fmt.Sprintf("Unsupported draft kind: %s", kind))
	}

	return tx.Commit()
}
