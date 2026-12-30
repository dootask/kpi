package httpapi

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/reconcile/internal/auth"
	"github.com/dootask/reconcile/internal/config"
	"github.com/dootask/reconcile/internal/db"
	"github.com/dootask/reconcile/internal/importer"
	"github.com/dootask/reconcile/internal/model"
	"github.com/dootask/reconcile/internal/static"
	"github.com/google/uuid"
)

type Server struct {
	cfg    *config.Config
	db     *sql.DB
	auth   *auth.Authenticator
	static *static.Handler
	mux    *http.ServeMux
}

func NewServer(cfg *config.Config, database *sql.DB, authenticator *auth.Authenticator) *Server {
	s := &Server{
		cfg:    cfg,
		db:     database,
		auth:   authenticator,
		static: static.NewHandler(cfg.StaticDir),
		mux:    http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Normalize /apps/reconcile/api/* -> /api/* so OpenAPI callers and direct proxy both work
	if strings.HasPrefix(r.URL.Path, static.BasePath+"/api/") {
		r2 := r.Clone(r.Context())
		u := *r.URL
		u.Path = strings.TrimPrefix(r.URL.Path, static.BasePath)
		r2.URL = &u
		s.mux.ServeHTTP(w, r2)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Public health endpoint
	s.mux.HandleFunc("GET /api/health", s.handleHealth)

	// Authenticated system & dashboard
	s.mux.HandleFunc("GET /api/me", s.requireAuth(s.handleMe))
	s.mux.HandleFunc("GET /api/departments", s.requireAuth(s.handleDepartments))
	s.mux.HandleFunc("GET /api/dashboard", s.requireAuth(s.handleDashboard))
	s.mux.HandleFunc("GET /api/audit-logs", s.requireAuth(s.handleAuditLogs))

	// Accounts & Role bindings
	s.mux.HandleFunc("GET /api/accounts", s.requireAuth(s.handleListAccounts))
	s.mux.HandleFunc("POST /api/accounts", s.requireAuth(s.withIdempotency(s.handleCreateAccount)))
	s.mux.HandleFunc("PUT /api/accounts/{id}", s.requireAuth(s.handleUpdateAccount))
	s.mux.HandleFunc("GET /api/roles", s.requireAuth(s.handleListRoles))
	s.mux.HandleFunc("PUT /api/roles/{userId}", s.requireAuth(s.handleUpsertRole))

	// Mapping templates & Rules
	s.mux.HandleFunc("GET /api/templates", s.requireAuth(s.handleListTemplates))
	s.mux.HandleFunc("POST /api/templates", s.requireAuth(s.handleCreateTemplate))
	s.mux.HandleFunc("DELETE /api/templates/{id}", s.requireAuth(s.handleDeleteTemplate))
	s.mux.HandleFunc("GET /api/rules", s.requireAuth(s.handleListRules))
	s.mux.HandleFunc("POST /api/rules", s.requireAuth(s.handleCreateRule))
	s.mux.HandleFunc("PUT /api/rules/{id}", s.requireAuth(s.handleUpdateRule))
	s.mux.HandleFunc("DELETE /api/rules/{id}", s.requireAuth(s.handleDeleteRule))
	s.mux.HandleFunc("POST /api/rules/test", s.requireAuth(s.handleTestRules))

	// Imports
	s.mux.HandleFunc("GET /api/imports/sample", s.requireAuth(s.handleImportSample))
	s.mux.HandleFunc("GET /api/imports/runs", s.requireAuth(s.handleListImportRuns))
	s.mux.HandleFunc("POST /api/imports/preview", s.requireAuth(s.handleImportPreview))
	s.mux.HandleFunc("POST /api/imports/commit", s.requireAuth(s.withIdempotency(s.handleImportCommit)))

	// Bank lines & Open items
	s.mux.HandleFunc("GET /api/bank-lines", s.requireAuth(s.handleListBankLines))
	s.mux.HandleFunc("GET /api/bank-lines/{id}", s.requireAuth(s.handleGetBankLine))
	s.mux.HandleFunc("POST /api/bank-lines/{id}/assign", s.requireAuth(s.handleAssignBankLine))
	s.mux.HandleFunc("POST /api/bank-lines/{id}/claim", s.requireAuth(s.handleClaimBankLine))
	s.mux.HandleFunc("POST /api/bank-lines/{id}/carry-over", s.requireAuth(s.handleCarryOverBankLine))
	s.mux.HandleFunc("POST /api/bank-lines/{id}/task-link", s.requireAuth(s.handleLinkBankLineTask))

	s.mux.HandleFunc("GET /api/open-items", s.requireAuth(s.handleListOpenItems))
	s.mux.HandleFunc("POST /api/open-items", s.requireAuth(s.withIdempotency(s.handleCreateOpenItem)))
	s.mux.HandleFunc("DELETE /api/open-items/{id}", s.requireAuth(s.handleVoidOpenItem))

	// Unmatched & Matching & Allocations & Adjustments
	s.mux.HandleFunc("GET /api/unmatched", s.requireAuth(s.handleListUnmatched))
	s.mux.HandleFunc("GET /api/matches/suggest", s.requireAuth(s.handleSuggestMatches))
	s.mux.HandleFunc("POST /api/allocations/preview", s.requireAuth(s.handlePreviewAllocation))
	s.mux.HandleFunc("GET /api/allocations", s.requireAuth(s.handleListAllocations))
	s.mux.HandleFunc("POST /api/allocations", s.requireAuth(s.withIdempotency(s.handleCreateAllocation)))
	s.mux.HandleFunc("POST /api/allocations/batch-confirm", s.requireAuth(s.withIdempotency(s.handleBatchConfirm)))
	s.mux.HandleFunc("POST /api/allocations/internal-transfer", s.requireAuth(s.withIdempotency(s.handleInternalTransfer)))
	s.mux.HandleFunc("POST /api/allocations/{id}/reverse", s.requireAuth(s.withIdempotency(s.handleReverseAllocation)))
	s.mux.HandleFunc("POST /api/adjustments", s.requireAuth(s.withIdempotency(s.handleCreateAdjustment)))
	s.mux.HandleFunc("POST /api/adjustments/{id}/reverse", s.requireAuth(s.withIdempotency(s.handleReverseAdjustment)))

	// Periods & Balance Reconciliation & Exports
	s.mux.HandleFunc("GET /api/periods", s.requireAuth(s.handleListPeriods))
	s.mux.HandleFunc("POST /api/periods", s.requireAuth(s.handleCreatePeriod))
	s.mux.HandleFunc("GET /api/periods/{id}/variance", s.requireAuth(s.handleGetPeriodVariance))
	s.mux.HandleFunc("PUT /api/periods/{id}", s.requireAuth(s.handleUpdatePeriod))
	s.mux.HandleFunc("POST /api/periods/{id}/close", s.requireAuth(s.withIdempotency(s.handleClosePeriod)))
	s.mux.HandleFunc("POST /api/periods/{id}/reopen", s.requireAuth(s.withIdempotency(s.handleReopenPeriod)))
	s.mux.HandleFunc("GET /api/exports/lines", s.requireAuth(s.handleExportLines))
	s.mux.HandleFunc("GET /api/exports/period/{id}", s.requireAuth(s.handleExportPeriod))

	// SPA static fallback
	s.mux.Handle("/", s.static)
}

func (s *Server) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := s.auth.ResolveRequestUser(r)
		if user == nil {
			writeError(w, http.StatusUnauthorized, "UNAUTHORIZED", "valid bearer token is required")
			return
		}
		next(w, r.WithContext(auth.WithUser(r.Context(), user)))
	}
}

type captureWriter struct {
	http.ResponseWriter
	status int
	buf    bytes.Buffer
}

func (c *captureWriter) WriteHeader(code int) {
	c.status = code
	c.ResponseWriter.WriteHeader(code)
}

func (c *captureWriter) Write(p []byte) (int, error) {
	c.buf.Write(p)
	return c.ResponseWriter.Write(p)
}

func (s *Server) withIdempotency(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idemKey := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
		if idemKey == "" {
			next(w, r)
			return
		}
		user := auth.UserFromContext(r.Context())
		if user == nil {
			next(w, r)
			return
		}
		bodyBytes, err := io.ReadAll(io.LimitReader(r.Body, importer.MaxImportBytes+1024))
		if err != nil {
			writeError(w, http.StatusBadRequest, "BAD_REQUEST", "failed to read request body")
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(bodyBytes))
		sum := sha256.Sum256(bodyBytes)
		payloadHash := hex.EncodeToString(sum[:])

		scopedKey := fmt.Sprintf("%d:%s:%s:%s", user.ID, r.Method, r.URL.Path, idemKey)
		var existingHash, existingResp string
		var existingStatus int
		err = s.db.QueryRow(
			`SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE key = ?`,
			scopedKey,
		).Scan(&existingHash, &existingStatus, &existingResp)
		if err == nil {
			if existingHash != payloadHash {
				writeError(w, http.StatusConflict, "IDEMPOTENCY_CONFLICT", "idempotency key reused with a different payload")
				return
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Idempotency-Replayed", "true")
			w.WriteHeader(existingStatus)
			_, _ = w.Write([]byte(existingResp))
			return
		}

		cw := &captureWriter{ResponseWriter: w, status: http.StatusOK}
		next(cw, r)
		if cw.status >= 200 && cw.status < 300 {
			_, _ = s.db.Exec(
				`INSERT OR IGNORE INTO idempotency_keys (key, user_id, method, path, payload_hash, status_code, response_json, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				scopedKey, user.ID, r.Method, r.URL.Path, payloadHash, cw.status, cw.buf.String(), time.Now().UTC().Format(time.RFC3339),
			)
		}
	}
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, code, message string, details ...any) {
	payload := map[string]any{
		"error": map[string]any{
			"code":    code,
			"message": message,
		},
	}
	if len(details) > 0 && details[0] != nil {
		payload["error"].(map[string]any)["details"] = details[0]
	}
	writeJSON(w, status, payload)
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 2*1024*1024))
	return dec.Decode(dst)
}

func (s *Server) logAudit(tx *sql.Tx, user *model.User, action, entityType, entityID, beforeJSON, afterJSON, reason string) {
	var uid int64
	uname := "System"
	if user != nil {
		uid = user.ID
		uname = user.Nickname
	}
	now := time.Now().UTC().Format(time.RFC3339)
	id := "aud-" + uuid.NewString()[:12]
	if tx != nil {
		_, _ = tx.Exec(
			`INSERT INTO audit_logs (id, request_id, user_id, user_name, action, entity_type, entity_id, before_json, after_json, reason, source, created_at)
			 VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, 'api', ?)`,
			id, uid, uname, action, entityType, entityID, beforeJSON, afterJSON, reason, now,
		)
		return
	}
	_, _ = s.db.Exec(
		`INSERT INTO audit_logs (id, request_id, user_id, user_name, action, entity_type, entity_id, before_json, after_json, reason, source, created_at)
		 VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, 'api', ?)`,
		id, uid, uname, action, entityType, entityID, beforeJSON, afterJSON, reason, now,
	)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"service": "reconcile",
		"version": s.cfg.Version,
		"wal":     db.CheckWAL(s.db),
		"time":    time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var accCount, openCount, unmatchedCount, claimingCount int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM accounts WHERE status = 'active'`).Scan(&accCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM open_items WHERE status IN ('open','partial')`).Scan(&openCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM bank_lines WHERE remaining_cents > 0 AND status NOT IN ('reconciled','locked')`).Scan(&unmatchedCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM bank_lines WHERE status = 'claiming' AND remaining_cents > 0`).Scan(&claimingCount)

	writeJSON(w, http.StatusOK, map[string]any{
		"user": user,
		"permissions": map[string]bool{
			"can_import":    user.CanImport(),
			"can_reconcile": user.CanReconcile(),
			"can_close":     user.CanClose(),
			"can_manage":    user.CanManage(),
		},
		"summary": map[string]int{
			"accounts":        accCount,
			"open_items":      openCount,
			"unmatched_lines": unmatchedCount,
			"claiming_lines":  claimingCount,
		},
		"version": s.cfg.Version,
	})
}

func (s *Server) handleDepartments(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	depts := s.auth.FetchDepartments(user.Token, user)
	writeJSON(w, http.StatusOK, map[string]any{"departments": depts})
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	accountID := strings.TrimSpace(r.URL.Query().Get("account_id"))
	periodKey := strings.TrimSpace(r.URL.Query().Get("period_key"))

	where := []string{"1=1"}
	args := []any{}
	if accountID != "" {
		where = append(where, "account_id = ?")
		args = append(args, accountID)
	}
	if periodKey != "" {
		where = append(where, "period_key = ?")
		args = append(args, periodKey)
	}
	if !user.CanReconcile() && !user.CanImport() {
		where = append(where, "assignee_id = ?")
		args = append(args, user.ID)
	}
	cond := strings.Join(where, " AND ")

	var totalLines, reconciledLines, unmatchedLines, claimingLines, suspectedDupLines, internalTransferLines int
	var unmatchedInCents, unmatchedOutCents, reconciledCents, totalAdjustmentsCents int64

	_ = s.db.QueryRow(`SELECT
		COUNT(*),
		SUM(CASE WHEN status IN ('reconciled','locked') THEN 1 ELSE 0 END),
		SUM(CASE WHEN remaining_cents > 0 AND status NOT IN ('reconciled','locked') THEN 1 ELSE 0 END),
		SUM(CASE WHEN status = 'claiming' AND remaining_cents > 0 THEN 1 ELSE 0 END),
		SUM(CASE WHEN suspected_duplicate = 1 THEN 1 ELSE 0 END),
		SUM(CASE WHEN is_internal_transfer = 1 THEN 1 ELSE 0 END),
		COALESCE(SUM(CASE WHEN remaining_cents > 0 AND direction = 'in' THEN remaining_cents ELSE 0 END), 0),
		COALESCE(SUM(CASE WHEN remaining_cents > 0 AND direction = 'out' THEN remaining_cents ELSE 0 END), 0),
		COALESCE(SUM(allocated_cents), 0),
		COALESCE(SUM(adjusted_cents), 0)
	FROM bank_lines WHERE `+cond, args...).Scan(
		&totalLines, &reconciledLines, &unmatchedLines, &claimingLines, &suspectedDupLines,
		&internalTransferLines, &unmatchedInCents, &unmatchedOutCents, &reconciledCents, &totalAdjustmentsCents,
	)

	var openPeriods, closedPeriods int
	_ = s.db.QueryRow(`SELECT
		COALESCE(SUM(CASE WHEN status != 'closed' THEN 1 ELSE 0 END), 0),
		COALESCE(SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END), 0)
	FROM periods`).Scan(&openPeriods, &closedPeriods)

	writeJSON(w, http.StatusOK, map[string]any{
		"total_lines":             totalLines,
		"reconciled_lines":        reconciledLines,
		"unmatched_lines":         unmatchedLines,
		"claiming_lines":          claimingLines,
		"suspected_dup_lines":     suspectedDupLines,
		"internal_transfer_lines": internalTransferLines,
		"unmatched_in_cents":      unmatchedInCents,
		"unmatched_out_cents":     unmatchedOutCents,
		"reconciled_cents":        reconciledCents,
		"total_adjustments_cents": totalAdjustmentsCents,
		"open_periods":            openPeriods,
		"closed_periods":          closedPeriods,
	})
}

func (s *Server) handleAuditLogs(w http.ResponseWriter, r *http.Request) {
	limit := 50
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && v > 0 && v <= 200 {
		limit = v
	}
	rows, err := s.db.Query(
		`SELECT id, request_id, user_id, user_name, action, entity_type, entity_id, before_json, after_json, reason, source, created_at
		 FROM audit_logs ORDER BY created_at DESC LIMIT ?`, limit,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer rows.Close()
	logs := []model.AuditLog{}
	for rows.Next() {
		var a model.AuditLog
		if rows.Scan(&a.ID, &a.RequestID, &a.UserID, &a.UserName, &a.Action, &a.EntityType, &a.EntityID, &a.BeforeJSON, &a.AfterJSON, &a.Reason, &a.Source, &a.CreatedAt) == nil {
			logs = append(logs, a)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"logs": logs})
}

// Accounts CRUD
func (s *Server) handleListAccounts(w http.ResponseWriter, _ *http.Request) {
	rows, err := s.db.Query(
		`SELECT id, entity_name, name, bank_name, account_no, account_type, currency, minor_unit, opening_balance_cents, status, department_id, version, created_at, updated_at
		 FROM accounts ORDER BY status ASC, currency ASC, name ASC`,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer rows.Close()
	accounts := []model.Account{}
	for rows.Next() {
		var a model.Account
		if rows.Scan(&a.ID, &a.EntityName, &a.Name, &a.BankName, &a.AccountNo, &a.AccountType, &a.Currency, &a.MinorUnit, &a.OpeningBalanceCents, &a.Status, &a.DepartmentID, &a.Version, &a.CreatedAt, &a.UpdatedAt) == nil {
			a.AccountNoMasked = model.MaskAccountNo(a.AccountNo)
			a.AccountNo = "" // never expose full account number in list API
			accounts = append(accounts, a)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"accounts": accounts})
}

func (s *Server) handleCreateAccount(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManage() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "admin or supervisor role required")
		return
	}
	var req struct {
		EntityName          string `json:"entity_name"`
		Name                string `json:"name"`
		BankName            string `json:"bank_name"`
		AccountNo           string `json:"account_no"`
		AccountType         string `json:"account_type"`
		Currency            string `json:"currency"`
		OpeningBalanceCents int64  `json:"opening_balance_cents"`
		DepartmentID        int    `json:"department_id"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON payload")
		return
	}
	req.EntityName = strings.TrimSpace(req.EntityName)
	req.Name = strings.TrimSpace(req.Name)
	if req.EntityName == "" || req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "entity_name and name are required")
		return
	}
	if req.AccountType == "" {
		req.AccountType = "bank"
	}
	req.Currency = strings.ToUpper(strings.TrimSpace(req.Currency))
	if req.Currency == "" {
		req.Currency = "CNY"
	}
	minor := model.CurrencyMinorUnit(req.Currency)
	now := time.Now().UTC().Format(time.RFC3339)
	acc := model.Account{
		ID:                  "acc-" + uuid.NewString()[:12],
		EntityName:          req.EntityName,
		Name:                req.Name,
		BankName:            strings.TrimSpace(req.BankName),
		AccountNoMasked:     model.MaskAccountNo(req.AccountNo),
		AccountType:         req.AccountType,
		Currency:            req.Currency,
		MinorUnit:           minor,
		OpeningBalanceCents: req.OpeningBalanceCents,
		Status:              "active",
		DepartmentID:        req.DepartmentID,
		Version:             1,
		CreatedAt:           now,
		UpdatedAt:           now,
	}
	_, err := s.db.Exec(
		`INSERT INTO accounts (id, entity_name, name, bank_name, account_no, account_type, currency, minor_unit, opening_balance_cents, status, department_id, version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 1, ?, ?)`,
		acc.ID, acc.EntityName, acc.Name, acc.BankName, strings.TrimSpace(req.AccountNo), acc.AccountType, acc.Currency, acc.MinorUnit, acc.OpeningBalanceCents, acc.DepartmentID, now, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	s.logAudit(nil, user, "account.create", "account", acc.ID, "", fmt.Sprintf(`{"name":%q,"currency":%q}`, acc.Name, acc.Currency), "Created account")
	writeJSON(w, http.StatusCreated, map[string]any{"account": acc})
}

func (s *Server) handleUpdateAccount(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManage() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "admin or supervisor role required")
		return
	}
	id := r.PathValue("id")
	var req struct {
		EntityName          *string `json:"entity_name"`
		Name                *string `json:"name"`
		BankName            *string `json:"bank_name"`
		AccountNo           *string `json:"account_no"`
		OpeningBalanceCents *int64  `json:"opening_balance_cents"`
		Status              *string `json:"status"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	var cur model.Account
	err := s.db.QueryRow(
		`SELECT id, entity_name, name, bank_name, account_no, account_type, currency, minor_unit, opening_balance_cents, status, department_id, version, created_at, updated_at
		 FROM accounts WHERE id = ?`, id,
	).Scan(&cur.ID, &cur.EntityName, &cur.Name, &cur.BankName, &cur.AccountNo, &cur.AccountType, &cur.Currency, &cur.MinorUnit, &cur.OpeningBalanceCents, &cur.Status, &cur.DepartmentID, &cur.Version, &cur.CreatedAt, &cur.UpdatedAt)
	if err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "account not found")
		return
	}
	if req.EntityName != nil && strings.TrimSpace(*req.EntityName) != "" {
		cur.EntityName = strings.TrimSpace(*req.EntityName)
	}
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		cur.Name = strings.TrimSpace(*req.Name)
	}
	if req.BankName != nil {
		cur.BankName = strings.TrimSpace(*req.BankName)
	}
	if req.AccountNo != nil && strings.TrimSpace(*req.AccountNo) != "" {
		cur.AccountNo = strings.TrimSpace(*req.AccountNo)
	}
	if req.OpeningBalanceCents != nil {
		cur.OpeningBalanceCents = *req.OpeningBalanceCents
	}
	if req.Status != nil && (*req.Status == "active" || *req.Status == "archived") {
		cur.Status = *req.Status
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = s.db.Exec(
		`UPDATE accounts SET entity_name=?, name=?, bank_name=?, account_no=?, opening_balance_cents=?, status=?, version=version+1, updated_at=? WHERE id=?`,
		cur.EntityName, cur.Name, cur.BankName, cur.AccountNo, cur.OpeningBalanceCents, cur.Status, now, cur.ID,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	cur.AccountNoMasked = model.MaskAccountNo(cur.AccountNo)
	cur.AccountNo = ""
	cur.Version++
	cur.UpdatedAt = now
	s.logAudit(nil, user, "account.update", "account", cur.ID, "", fmt.Sprintf(`{"name":%q,"status":%q}`, cur.Name, cur.Status), "Updated account")
	writeJSON(w, http.StatusOK, map[string]any{"account": cur})
}

func (s *Server) handleListRoles(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManage() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "admin or supervisor role required")
		return
	}
	rows, err := s.db.Query(`SELECT user_id, user_name, roles_json, updated_at FROM role_bindings ORDER BY updated_at DESC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer rows.Close()
	list := []model.RoleBinding{}
	for rows.Next() {
		var rb model.RoleBinding
		var rj string
		if rows.Scan(&rb.UserID, &rb.UserName, &rj, &rb.UpdatedAt) == nil {
			_ = json.Unmarshal([]byte(rj), &rb.Roles)
			list = append(list, rb)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"roles": list})
}

func (s *Server) handleUpsertRole(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManage() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "admin or supervisor role required")
		return
	}
	uid, err := strconv.ParseInt(r.PathValue("userId"), 10, 64)
	if err != nil || uid <= 0 {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid userId")
		return
	}
	var req struct {
		UserName string   `json:"user_name"`
		Roles    []string `json:"roles"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	validRoles := []string{model.RoleAdmin, model.RoleSupervisor, model.RoleAccountant, model.RoleCashier, model.RoleSales}
	cleaned := []string{}
	for _, role := range req.Roles {
		if slices.Contains(validRoles, role) && !slices.Contains(cleaned, role) {
			cleaned = append(cleaned, role)
		}
	}
	rj, _ := json.Marshal(cleaned)
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = s.db.Exec(
		`INSERT INTO role_bindings (user_id, user_name, roles_json, updated_at) VALUES (?, ?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET user_name=excluded.user_name, roles_json=excluded.roles_json, updated_at=excluded.updated_at`,
		uid, strings.TrimSpace(req.UserName), string(rj), now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	s.logAudit(nil, user, "role.upsert", "role_binding", strconv.FormatInt(uid, 10), "", string(rj), "Updated role binding")
	writeJSON(w, http.StatusOK, map[string]any{"role_binding": model.RoleBinding{UserID: uid, UserName: req.UserName, Roles: cleaned, UpdatedAt: now}})
}

// Templates CRUD
func (s *Server) handleListTemplates(w http.ResponseWriter, _ *http.Request) {
	rows, err := s.db.Query(
		`SELECT id, name, source_type, skip_rows, encoding, amount_mode, date_format, column_map_json, clean_patterns_json, is_system, version, created_at, updated_at
		 FROM mapping_templates ORDER BY is_system DESC, name ASC`,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer rows.Close()
	list := []model.MappingTemplate{}
	for rows.Next() {
		var t model.MappingTemplate
		var colJSON, cleanJSON string
		var isSys int
		if rows.Scan(&t.ID, &t.Name, &t.SourceType, &t.SkipRows, &t.Encoding, &t.AmountMode, &t.DateFormat, &colJSON, &cleanJSON, &isSys, &t.Version, &t.CreatedAt, &t.UpdatedAt) == nil {
			t.IsSystem = isSys == 1
			_ = json.Unmarshal([]byte(colJSON), &t.ColumnMap)
			_ = json.Unmarshal([]byte(cleanJSON), &t.CleanPatterns)
			if t.ColumnMap == nil {
				t.ColumnMap = map[string]string{}
			}
			if t.CleanPatterns == nil {
				t.CleanPatterns = []string{}
			}
			list = append(list, t)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"templates": list})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanImport() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "cashier/accountant role required")
		return
	}
	var req model.MappingTemplate
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "template name is required")
		return
	}
	if req.SourceType == "" {
		req.SourceType = "bank"
	}
	if req.Encoding == "" {
		req.Encoding = "auto"
	}
	if req.AmountMode == "" {
		req.AmountMode = "dual_dc"
	}
	if req.DateFormat == "" {
		req.DateFormat = "auto"
	}
	if req.ColumnMap == nil {
		req.ColumnMap = map[string]string{}
	}
	if req.CleanPatterns == nil {
		req.CleanPatterns = []string{}
	}
	colJSON, _ := json.Marshal(req.ColumnMap)
	cleanJSON, _ := json.Marshal(req.CleanPatterns)
	now := time.Now().UTC().Format(time.RFC3339)
	req.ID = "tpl-" + uuid.NewString()[:12]
	req.IsSystem = false
	req.Version = 1
	req.CreatedAt = now
	req.UpdatedAt = now

	_, err := s.db.Exec(
		`INSERT INTO mapping_templates (id, name, source_type, skip_rows, encoding, amount_mode, date_format, column_map_json, clean_patterns_json, is_system, version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
		req.ID, req.Name, req.SourceType, req.SkipRows, req.Encoding, req.AmountMode, req.DateFormat, string(colJSON), string(cleanJSON), now, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"template": req})
}

func (s *Server) handleDeleteTemplate(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManage() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "admin or supervisor role required")
		return
	}
	id := r.PathValue("id")
	res, err := s.db.Exec(`DELETE FROM mapping_templates WHERE id = ? AND is_system = 0`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "template not found or is built-in")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// Rules CRUD & Dry-Run
func (s *Server) loadRules() []model.Rule {
	rows, err := s.db.Query(
		`SELECT id, name, priority, enabled, rule_type, match_field, pattern, target_value, date_window_days, fee_max_cents, created_by, created_at, updated_at
		 FROM rules ORDER BY priority ASC, created_at ASC`,
	)
	if err != nil {
		return []model.Rule{}
	}
	defer rows.Close()
	out := []model.Rule{}
	for rows.Next() {
		var rl model.Rule
		var en int
		if rows.Scan(&rl.ID, &rl.Name, &rl.Priority, &en, &rl.RuleType, &rl.MatchField, &rl.Pattern, &rl.TargetValue, &rl.DateWindowDays, &rl.FeeMaxCents, &rl.CreatedBy, &rl.CreatedAt, &rl.UpdatedAt) == nil {
			rl.Enabled = en == 1
			out = append(out, rl)
		}
	}
	return out
}

func (s *Server) handleListRules(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"rules": s.loadRules()})
}

func (s *Server) handleCreateRule(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant/supervisor role required")
		return
	}
	var req model.Rule
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Pattern = strings.TrimSpace(req.Pattern)
	if req.Name == "" || req.Pattern == "" || req.RuleType == "" {
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "name, rule_type, and pattern are required")
		return
	}
	if req.Priority <= 0 {
		req.Priority = 50
	}
	if req.MatchField == "" {
		req.MatchField = "counterparty"
	}
	if req.DateWindowDays <= 0 {
		req.DateWindowDays = 14
	}
	now := time.Now().UTC().Format(time.RFC3339)
	req.ID = "rule-" + uuid.NewString()[:12]
	req.Enabled = true
	req.CreatedBy = user.ID
	req.CreatedAt = now
	req.UpdatedAt = now
	_, err := s.db.Exec(
		`INSERT INTO rules (id, name, priority, enabled, rule_type, match_field, pattern, target_value, date_window_days, fee_max_cents, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		req.ID, req.Name, req.Priority, req.RuleType, req.MatchField, req.Pattern, req.TargetValue, req.DateWindowDays, req.FeeMaxCents, req.CreatedBy, now, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	s.logAudit(nil, user, "rule.create", "rule", req.ID, "", fmt.Sprintf(`{"name":%q,"type":%q}`, req.Name, req.RuleType), "Created matching rule")
	writeJSON(w, http.StatusCreated, map[string]any{"rule": req})
}

func (s *Server) handleUpdateRule(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant/supervisor role required")
		return
	}
	id := r.PathValue("id")
	var req struct {
		Name           *string `json:"name"`
		Priority       *int    `json:"priority"`
		Enabled        *bool   `json:"enabled"`
		Pattern        *string `json:"pattern"`
		TargetValue    *string `json:"target_value"`
		DateWindowDays *int    `json:"date_window_days"`
		FeeMaxCents    *int64  `json:"fee_max_cents"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	var cur model.Rule
	var en int
	err := s.db.QueryRow(
		`SELECT id, name, priority, enabled, rule_type, match_field, pattern, target_value, date_window_days, fee_max_cents, created_by, created_at, updated_at
		 FROM rules WHERE id = ?`, id,
	).Scan(&cur.ID, &cur.Name, &cur.Priority, &en, &cur.RuleType, &cur.MatchField, &cur.Pattern, &cur.TargetValue, &cur.DateWindowDays, &cur.FeeMaxCents, &cur.CreatedBy, &cur.CreatedAt, &cur.UpdatedAt)
	if err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "rule not found")
		return
	}
	cur.Enabled = en == 1
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		cur.Name = strings.TrimSpace(*req.Name)
	}
	if req.Priority != nil {
		cur.Priority = *req.Priority
	}
	if req.Enabled != nil {
		cur.Enabled = *req.Enabled
	}
	if req.Pattern != nil && strings.TrimSpace(*req.Pattern) != "" {
		cur.Pattern = strings.TrimSpace(*req.Pattern)
	}
	if req.TargetValue != nil {
		cur.TargetValue = strings.TrimSpace(*req.TargetValue)
	}
	if req.DateWindowDays != nil && *req.DateWindowDays > 0 {
		cur.DateWindowDays = *req.DateWindowDays
	}
	if req.FeeMaxCents != nil && *req.FeeMaxCents >= 0 {
		cur.FeeMaxCents = *req.FeeMaxCents
	}
	enInt := 0
	if cur.Enabled {
		enInt = 1
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = s.db.Exec(
		`UPDATE rules SET name=?, priority=?, enabled=?, pattern=?, target_value=?, date_window_days=?, fee_max_cents=?, updated_at=? WHERE id=?`,
		cur.Name, cur.Priority, enInt, cur.Pattern, cur.TargetValue, cur.DateWindowDays, cur.FeeMaxCents, now, cur.ID,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	cur.UpdatedAt = now
	writeJSON(w, http.StatusOK, map[string]any{"rule": cur})
}

func (s *Server) handleDeleteRule(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManage() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "admin or supervisor role required")
		return
	}
	id := r.PathValue("id")
	res, err := s.db.Exec(`DELETE FROM rules WHERE id = ?`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "rule not found")
		return
	}
	s.logAudit(nil, user, "rule.delete", "rule", id, "", "", "Deleted matching rule")
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleTestRules(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Counterparty string `json:"counterparty"`
		Memo         string `json:"memo"`
		BankTxNo     string `json:"bank_tx_no"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	rules := s.loadRules()
	cp := strings.TrimSpace(req.Counterparty)
	memo := strings.TrimSpace(req.Memo)
	var hits []map[string]any
	for _, rl := range rules {
		if !rl.Enabled {
			continue
		}
		fieldVal := cp
		if rl.MatchField == "memo" {
			fieldVal = memo
		} else if rl.MatchField == "bank_tx_no" {
			fieldVal = req.BankTxNo
		}
		matched := rl.Pattern == "*" || strings.Contains(strings.ToLower(fieldVal), strings.ToLower(rl.Pattern))
		if !matched {
			continue
		}
		if rl.RuleType == "alias" {
			cp = rl.TargetValue
		} else if rl.RuleType == "ignore_noise" {
			memo = strings.TrimSpace(strings.ReplaceAll(memo, rl.Pattern, ""))
		}
		hits = append(hits, map[string]any{
			"rule_id":      rl.ID,
			"rule_name":    rl.Name,
			"rule_type":    rl.RuleType,
			"target_value": rl.TargetValue,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"normalized_counterparty": cp,
		"normalized_memo":         memo,
		"extracted_ref":           importer.ExtractBusinessRef(memo, req.BankTxNo),
		"matched_rules":           hits,
	})
}
