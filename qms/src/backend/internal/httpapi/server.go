package httpapi

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/qms/internal/auth"
	"github.com/dootask/qms/internal/config"
	"github.com/dootask/qms/internal/db"
	"github.com/dootask/qms/internal/model"
	"github.com/dootask/qms/internal/static"
	"github.com/google/uuid"
)

type Server struct {
	cfg           *config.Config
	db            *sql.DB
	authenticator *auth.Authenticator
	staticHandler *static.Handler
	mux           *http.ServeMux
}

func NewServer(cfg *config.Config, database *sql.DB, authenticator *auth.Authenticator) *Server {
	s := &Server{
		cfg:           cfg,
		db:            database,
		authenticator: authenticator,
		staticHandler: static.NewHandler(cfg.StaticDir),
		mux:           http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	reqID := r.Header.Get("X-Request-Id")
	if reqID == "" {
		reqID = uuid.NewString()
	}
	w.Header().Set("X-Request-Id", reqID)
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Health (unauthenticated)
	s.mux.HandleFunc("GET /api/health", s.handleHealth)

	// Authenticated API
	s.mux.HandleFunc("GET /api/me", s.requireAuth(s.handleMe))
	s.mux.HandleFunc("GET /api/departments", s.requireAuth(s.handleDepartments))
	s.mux.HandleFunc("GET /api/roles", s.requireAuth(s.handleListRoles))
	s.mux.HandleFunc("PUT /api/roles/{userId}", s.requireAuth(s.handleUpsertRole))

	s.mux.HandleFunc("GET /api/dashboard", s.requireAuth(s.handleDashboard))
	s.mux.HandleFunc("GET /api/metrics", s.requireAuth(s.handleMetrics))

	// Cases
	s.mux.HandleFunc("GET /api/cases", s.requireAuth(s.handleListCases))
	s.mux.HandleFunc("POST /api/cases", s.requireAuth(s.handleCreateCase))
	s.mux.HandleFunc("POST /api/cases/import-preview", s.requireAuth(s.handleImportPreview))
	s.mux.HandleFunc("POST /api/cases/import-commit", s.requireAuth(s.handleImportCommit))
	s.mux.HandleFunc("GET /api/cases/{id}", s.requireAuth(s.handleGetCase))
	s.mux.HandleFunc("POST /api/cases/{id}/triage", s.requireAuth(s.handleTriageCase))
	s.mux.HandleFunc("POST /api/cases/{id}/containments", s.requireAuth(s.handleCreateContainment))
	s.mux.HandleFunc("POST /api/cases/{id}/root-causes", s.requireAuth(s.handleCreateRootCause))
	s.mux.HandleFunc("POST /api/cases/{id}/actions", s.requireAuth(s.handleCreateAction))
	s.mux.HandleFunc("POST /api/cases/{id}/verification-plan", s.requireAuth(s.handleCreateVerificationPlan))
	s.mux.HandleFunc("POST /api/cases/{id}/verify", s.requireAuth(s.handleVerifyCase))
	s.mux.HandleFunc("POST /api/cases/{id}/close", s.requireAuth(s.handleCloseCase))
	s.mux.HandleFunc("POST /api/cases/{id}/reopen", s.requireAuth(s.handleReopenCase))
	s.mux.HandleFunc("POST /api/cases/{id}/reject", s.requireAuth(s.handleRejectCase))
	s.mux.HandleFunc("POST /api/cases/{id}/comments", s.requireAuth(s.handleCreateComment))
	s.mux.HandleFunc("POST /api/cases/{id}/links", s.requireAuth(s.handleCreateLink))
	s.mux.HandleFunc("GET /api/cases/{id}/attachments", s.requireAuth(s.handleListAttachments))
	s.mux.HandleFunc("POST /api/cases/{id}/attachments", s.requireAuth(s.handleUploadAttachment))

	// Containments & CAPA Actions
	s.mux.HandleFunc("GET /api/containments", s.requireAuth(s.handleListContainments))
	s.mux.HandleFunc("POST /api/containments/{id}/release", s.requireAuth(s.handleReleaseContainment))
	s.mux.HandleFunc("GET /api/actions", s.requireAuth(s.handleListActions))
	s.mux.HandleFunc("POST /api/actions/{id}/complete", s.requireAuth(s.handleCompleteAction))

	// Attachments download (authenticated + per-case scope check)
	s.mux.HandleFunc("GET /api/attachments/{id}", s.requireAuth(s.handleDownloadAttachment))

	// SLA Policies & Escalation Check
	s.mux.HandleFunc("GET /api/sla-policies", s.requireAuth(s.handleListSLAPolicies))
	s.mux.HandleFunc("PUT /api/sla-policies/{id}", s.requireAuth(s.handleUpdateSLAPolicy))
	s.mux.HandleFunc("POST /api/sla/check", s.requireAuth(s.handleCheckSLA))

	// Outbox
	s.mux.HandleFunc("GET /api/outbox", s.requireAuth(s.handleListOutbox))
	s.mux.HandleFunc("POST /api/outbox/{id}/retry", s.requireAuth(s.handleRetryOutbox))

	// Exports
	s.mux.HandleFunc("GET /api/exports/capa", s.requireAuth(s.handleExportCAPA))
	s.mux.HandleFunc("GET /api/exports/audit-pack", s.requireAuth(s.handleExportAuditPack))

	// Unified Federated Search
	s.mux.HandleFunc("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))

	// API 404 guard (prevent falling through to SPA index.html)
	s.mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "not_found", "API endpoint not found")
	})

	// Static SPA fallback
	s.mux.Handle("/", s.staticHandler)
}

func (s *Server) requireAuth(next func(http.ResponseWriter, *http.Request, *model.User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := s.authenticator.ResolveRequestUser(r)
		if u == nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Missing or invalid Bearer token")
			return
		}
		next(w, r.WithContext(auth.WithUser(r.Context(), u)), u)
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "qms",
		"version": s.cfg.Version,
		"wal":     db.CheckWAL(s.db),
		"time":    time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request, u *model.User) {
	var openCases, highRisk, overdueSLA int
	scopeClause, scopeArgs := caseScopeSQL(u)
	_ = s.db.QueryRow(
		`SELECT COUNT(*) FROM q_cases WHERE status NOT IN ('closed','rejected') AND `+scopeClause,
		scopeArgs...,
	).Scan(&openCases)
	_ = s.db.QueryRow(
		`SELECT COUNT(*) FROM q_cases WHERE status NOT IN ('closed','rejected') AND severity IN ('S1','S2') AND `+scopeClause,
		scopeArgs...,
	).Scan(&highRisk)
	_ = s.db.QueryRow(
		`SELECT COUNT(*) FROM q_cases WHERE status NOT IN ('closed','rejected') AND sla_escalated = 1 AND `+scopeClause,
		scopeArgs...,
	).Scan(&overdueSLA)

	writeJSON(w, http.StatusOK, map[string]any{
		"user": u,
		"permissions": map[string]bool{
			"can_manage_config":    u.CanManageConfig(),
			"can_triage_verify":    u.CanTriageAndVerify(),
			"can_work_capa":        u.CanWorkCAPA(),
			"can_create_contain":   u.CanCreateOrContain(),
			"is_supplier_only":     u.IsSupplierOnly(),
		},
		"summary": map[string]int{
			"open_cases":  openCases,
			"high_risk":   highRisk,
			"overdue_sla": overdueSLA,
		},
		"timezone": s.cfg.Timezone,
		"version":  s.cfg.Version,
	})
}

func (s *Server) handleDepartments(w http.ResponseWriter, _ *http.Request, u *model.User) {
	depts := s.authenticator.FetchDepartments(u.Token, u)
	writeJSON(w, http.StatusOK, map[string]any{"departments": depts})
}

func (s *Server) handleListRoles(w http.ResponseWriter, _ *http.Request, u *model.User) {
	if !u.CanManageConfig() && !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	rows, err := s.db.Query(`SELECT user_id, user_name, roles_json, supplier_scope, updated_at FROM role_bindings ORDER BY updated_at DESC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.RoleBinding{}
	for rows.Next() {
		var rb model.RoleBinding
		var rj string
		if err := rows.Scan(&rb.UserID, &rb.UserName, &rj, &rb.SupplierScope, &rb.UpdatedAt); err == nil {
			_ = json.Unmarshal([]byte(rj), &rb.Roles)
			if rb.Roles == nil {
				rb.Roles = []string{}
			}
			list = append(list, rb)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"roles": list})
}

func (s *Server) handleUpsertRole(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanManageConfig() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality administrators can update role bindings")
		return
	}
	uidStr := r.PathValue("userId")
	var uid int64
	if _, err := fmt.Sscanf(uidStr, "%d", &uid); err != nil || uid <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_user_id", "Invalid userId")
		return
	}
	var req struct {
		UserName      string   `json:"user_name"`
		Roles         []string `json:"roles"`
		SupplierScope string   `json:"supplier_scope"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	validRoles := []string{}
	for _, role := range req.Roles {
		switch role {
		case model.RoleAdmin, model.RoleQuality, model.RoleEngineer, model.RoleOperator, model.RoleSupplierContact:
			validRoles = append(validRoles, role)
		}
	}
	rj, _ := json.Marshal(validRoles)
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := s.db.Exec(
		`INSERT INTO role_bindings (user_id, user_name, roles_json, supplier_scope, updated_at)
		 VALUES (?, ?, ?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET user_name=excluded.user_name, roles_json=excluded.roles_json, supplier_scope=excluded.supplier_scope, updated_at=excluded.updated_at`,
		uid, strings.TrimSpace(req.UserName), string(rj), strings.TrimSpace(req.SupplierScope), now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user_id":        uid,
		"user_name":      strings.TrimSpace(req.UserName),
		"roles":          validRoles,
		"supplier_scope": strings.TrimSpace(req.SupplierScope),
		"updated_at":     now,
	})
}

// --- Shared Helpers ---

func caseScopeSQL(u *model.User) (string, []any) {
	return caseScopeSQLWithAlias(u, "")
}

func caseScopeSQLWithAlias(u *model.User, prefix string) (string, []any) {
	if u == nil {
		return "1 = 0", nil
	}
	if u.HasAnyRole(model.RoleAdmin, model.RoleQuality, model.RoleEngineer) {
		return "1 = 1", nil
	}
	if u.IsSupplierOnly() {
		if u.SupplierScope == "" {
			return "1 = 0", nil
		}
		return prefix + "supplier_name = ?", []any{u.SupplierScope}
	}
	// Operator sees cases they reported, own, or belong to their department (or workspace public dept=0)
	return fmt.Sprintf("(%sreporter_id = ? OR %sowner_id = ? OR %sdepartment_id = 0)", prefix, prefix, prefix), []any{u.ID, u.ID}
}

func (s *Server) canAccessCase(u *model.User, c *model.QCase) bool {
	if u == nil || c == nil {
		return false
	}
	if u.HasAnyRole(model.RoleAdmin, model.RoleQuality, model.RoleEngineer) {
		return true
	}
	if u.IsSupplierOnly() {
		return u.SupplierScope != "" && c.SupplierName == u.SupplierScope
	}
	return c.ReporterID == u.ID || c.OwnerID == u.ID || c.DepartmentID == 0
}

func maskCustomerIfNeeded(u *model.User, c *model.QCase) {
	if c == nil || c.CustomerName == "" {
		return
	}
	if u.IsSupplierOnly() {
		runes := []rune(c.CustomerName)
		if len(runes) <= 2 {
			c.CustomerName = "***"
		} else {
			c.CustomerName = string(runes[:2]) + "***" + string(runes[len(runes)-1:])
		}
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"error":   code,
		"message": message,
	})
}

func readJSONBody(r *http.Request, dst any) ([]byte, error) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return raw, nil
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return raw, err
	}
	return raw, nil
}

func hashPayload(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// checkIdempotency checks Idempotency-Key header.
// Returns (handled=true) if a replayed response or 409 conflict was written.
func (s *Server) checkIdempotency(w http.ResponseWriter, r *http.Request, u *model.User, rawBody []byte) (idemKey string, payloadHash string, handled bool) {
	key := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if key == "" {
		return "", "", false
	}
	ph := hashPayload(rawBody)
	var storedHash, respJSON, method, path string
	var statusCode int
	err := s.db.QueryRow(
		`SELECT payload_hash, status_code, response_json, method, path FROM idempotency_keys WHERE key = ? AND user_id = ?`,
		key, u.ID,
	).Scan(&storedHash, &statusCode, &respJSON, &method, &path)
	if err == nil {
		if storedHash != ph || method != r.Method || path != r.URL.Path {
			writeError(w, http.StatusConflict, "idempotency_conflict", "Idempotency-Key already used with a different request payload")
			return key, ph, true
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("X-Idempotency-Replayed", "true")
		w.WriteHeader(statusCode)
		_, _ = w.Write([]byte(respJSON))
		return key, ph, true
	}
	return key, ph, false
}

func (s *Server) saveIdempotencyTx(tx *sql.Tx, key string, u *model.User, r *http.Request, payloadHash string, status int, payload any) error {
	if key == "" {
		return nil
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	_, err = tx.Exec(
		`INSERT OR IGNORE INTO idempotency_keys (key, user_id, method, path, payload_hash, status_code, response_json, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		key, u.ID, r.Method, r.URL.Path, payloadHash, status, string(b), time.Now().UTC().Format(time.RFC3339),
	)
	return err
}

func beginImmediate(database *sql.DB) (*sql.Tx, error) {
	tx, err := database.Begin()
	if err != nil {
		return nil, err
	}
	return tx, nil
}

func appendEventTx(tx *sql.Tx, caseID, eventType string, u *model.User, beforeObj, afterObj any, reason, reqID string) error {
	var bJSON, aJSON string
	if beforeObj != nil {
		if b, err := json.Marshal(beforeObj); err == nil {
			bJSON = string(b)
		}
	}
	if afterObj != nil {
		if a, err := json.Marshal(afterObj); err == nil {
			aJSON = string(a)
		}
	}
	var actorID int64
	actorName := "System"
	if u != nil {
		actorID = u.ID
		actorName = u.Nickname
	}
	_, err := tx.Exec(
		`INSERT INTO case_events (id, case_id, event_type, actor_id, actor_name, before_json, after_json, reason, request_id, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		uuid.NewString(), caseID, eventType, actorID, actorName, bJSON, aJSON, reason, reqID, time.Now().UTC().Format(time.RFC3339),
	)
	return err
}

func enqueueOutboxTx(tx *sql.Tx, topic, entityType, entityID string, payload any) error {
	pJSON := "{}"
	if payload != nil {
		if b, err := json.Marshal(payload); err == nil {
			pJSON = string(b)
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := tx.Exec(
		`INSERT INTO outbox_events (id, topic, entity_type, entity_id, payload_json, status, attempts, last_error, next_retry_at, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, 'delivered', 1, '', '', ?, ?)`,
		uuid.NewString(), topic, entityType, entityID, pJSON, now, now,
	)
	return err
}

var errVersionConflict = errors.New("version_conflict")

func bumpCaseVersionTx(tx *sql.Tx, caseID string, expectedVersion int, newStatus string, now string) error {
	if expectedVersion > 0 {
		res, err := tx.Exec(
			`UPDATE q_cases SET status = COALESCE(NULLIF(?, ''), status), version = version + 1, updated_at = ? WHERE id = ? AND version = ?`,
			newStatus, now, caseID, expectedVersion,
		)
		if err != nil {
			return err
		}
		aff, _ := res.RowsAffected()
		if aff == 0 {
			return errVersionConflict
		}
		return nil
	}
	_, err := tx.Exec(
		`UPDATE q_cases SET status = COALESCE(NULLIF(?, ''), status), version = version + 1, updated_at = ? WHERE id = ?`,
		newStatus, now, caseID,
	)
	return err
}
