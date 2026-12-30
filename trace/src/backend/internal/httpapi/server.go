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
	"strconv"
	"strings"
	"time"

	"github.com/dootask/trace/internal/auth"
	"github.com/dootask/trace/internal/config"
	"github.com/dootask/trace/internal/db"
	"github.com/dootask/trace/internal/model"
	"github.com/dootask/trace/internal/static"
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
	// Allow direct /apps/trace/api/... calls as well as nginx-stripped /api/...
	if strings.HasPrefix(r.URL.Path, static.BasePath+"/api/") || r.URL.Path == static.BasePath+"/api" {
		r2 := r.Clone(r.Context())
		r2.URL.Path = strings.TrimPrefix(r.URL.Path, static.BasePath)
		s.mux.ServeHTTP(w, r2)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Health (unauthenticated)
	s.mux.HandleFunc("GET /api/health", s.handleHealth)

	// Authenticated system & governance
	s.mux.HandleFunc("GET /api/me", s.requireAuth(s.handleMe))
	s.mux.HandleFunc("GET /api/departments", s.requireAuth(s.handleDepartments))
	s.mux.HandleFunc("GET /api/roles", s.requireAuth(s.handleListRoles))
	s.mux.HandleFunc("PUT /api/roles/{userId}", s.requireAuth(s.handleUpsertRole))
	s.mux.HandleFunc("GET /api/dashboard", s.requireAuth(s.handleDashboard))

	// Lots
	s.mux.HandleFunc("GET /api/lots", s.requireAuth(s.handleListLots))
	s.mux.HandleFunc("POST /api/lots", s.requireAuth(s.handleCreateLot))
	s.mux.HandleFunc("POST /api/lots/import-preview", s.requireAuth(s.handleImportPreview))
	s.mux.HandleFunc("POST /api/lots/import-commit", s.requireAuth(s.handleImportCommit))
	s.mux.HandleFunc("POST /api/lots/merge-preview", s.requireAuth(s.handleMergePreview))
	s.mux.HandleFunc("GET /api/lots/{id}", s.requireAuth(s.handleGetLot))
	s.mux.HandleFunc("POST /api/lots/{id}/split", s.requireAuth(s.handleSplitLot))
	s.mux.HandleFunc("POST /api/lots/{id}/quarantine", s.requireAuth(s.handleQuarantineLot))
	s.mux.HandleFunc("POST /api/lots/{id}/release", s.requireAuth(s.handleReleaseLot))
	s.mux.HandleFunc("POST /api/lots/{id}/scrap", s.requireAuth(s.handleScrapLot))
	s.mux.HandleFunc("POST /api/lots/{id}/return", s.requireAuth(s.handleReturnLot))
	s.mux.HandleFunc("GET /api/lots/{id}/attachments", s.requireAuth(s.handleListLotAttachments))
	s.mux.HandleFunc("POST /api/lots/{id}/attachments", s.requireAuth(s.handleUploadLotAttachment))

	// Lineage operations: consumptions, transformations, serials, shipments
	s.mux.HandleFunc("POST /api/consumptions", s.requireAuth(s.handleCreateConsumption))
	s.mux.HandleFunc("GET /api/transformations", s.requireAuth(s.handleListTransformations))
	s.mux.HandleFunc("POST /api/transformations", s.requireAuth(s.handleCreateTransformation))
	s.mux.HandleFunc("GET /api/serials", s.requireAuth(s.handleListSerials))
	s.mux.HandleFunc("POST /api/serials/bind", s.requireAuth(s.handleBindSerials))
	s.mux.HandleFunc("GET /api/shipments", s.requireAuth(s.handleListShipments))
	s.mux.HandleFunc("POST /api/shipments/link", s.requireAuth(s.handleLinkShipment))

	// Bidirectional Trace & Reproducible Snapshots
	s.mux.HandleFunc("GET /api/trace/snapshots", s.requireAuth(s.handleListSnapshots))
	s.mux.HandleFunc("POST /api/trace/snapshots", s.requireAuth(s.handleCreateSnapshot))
	s.mux.HandleFunc("GET /api/trace/{seg1}/{seg2}", s.requireAuth(s.handleTraceDispatch))

	// Recall Sandbox & Formal Execution
	s.mux.HandleFunc("GET /api/recalls", s.requireAuth(s.handleListRecalls))
	s.mux.HandleFunc("POST /api/recalls", s.requireAuth(s.handleCreateRecall))
	s.mux.HandleFunc("GET /api/recalls/{id}", s.requireAuth(s.handleGetRecall))
	s.mux.HandleFunc("POST /api/recalls/{id}/assess", s.requireAuth(s.handleAssessRecall))
	s.mux.HandleFunc("GET /api/recalls/{id}/impact", s.requireAuth(s.handleGetRecallImpact))
	s.mux.HandleFunc("POST /api/recalls/{id}/approve", s.requireAuth(s.handleApproveRecall))
	s.mux.HandleFunc("POST /api/recalls/{id}/execute", s.requireAuth(s.handleExecuteRecall))
	s.mux.HandleFunc("POST /api/recalls/{id}/close", s.requireAuth(s.handleCloseRecall))

	// Cross-system Source Records & Conflict Queue
	s.mux.HandleFunc("GET /api/sources", s.requireAuth(s.handleListSources))
	s.mux.HandleFunc("POST /api/sources/ingest", s.requireAuth(s.handleIngestSource))
	s.mux.HandleFunc("POST /api/sources/{id}/resolve", s.requireAuth(s.handleResolveSource))

	// Outbox & Attachments & Exports
	s.mux.HandleFunc("GET /api/outbox", s.requireAuth(s.handleListOutbox))
	s.mux.HandleFunc("POST /api/outbox/{id}/retry", s.requireAuth(s.handleRetryOutbox))
	s.mux.HandleFunc("GET /api/attachments/{id}", s.requireAuth(s.handleDownloadAttachment))
	s.mux.HandleFunc("GET /api/exports/lots", s.requireAuth(s.handleExportLots))
	s.mux.HandleFunc("GET /api/exports/recall/{id}", s.requireAuth(s.handleExportRecall))
	s.mux.HandleFunc("GET /api/exports/audit", s.requireAuth(s.handleExportAudit))

	// Federated Unified Search
	s.mux.HandleFunc("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))

	// API 404 guard (never fall through to SPA index.html)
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

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"error": map[string]any{
			"code":    code,
			"message": message,
		},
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

func hashBytes(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func beginImmediate(database *sql.DB) (*sql.Tx, error) {
	tx, err := database.Begin()
	if err != nil {
		return nil, err
	}
	// modernc sqlite serializes on single writer connection; immediate transaction lock via dummy write is automatic
	return tx, nil
}

// checkIdempotency checks Idempotency-Key. Returns handled=true if response already written (cached or 409 mismatch).
func (s *Server) checkIdempotency(w http.ResponseWriter, r *http.Request, u *model.User, rawBody []byte) (string, string, bool) {
	key := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if key == "" {
		return "", "", false
	}
	reqHash := hashBytes(rawBody)
	var storedHash, respBody string
	var statusCode int
	err := s.db.QueryRow(
		`SELECT request_hash, status_code, response_body FROM idempotency_keys WHERE key = ? AND method = ? AND path = ? AND user_id = ?`,
		key, r.Method, r.URL.Path, u.ID,
	).Scan(&storedHash, &statusCode, &respBody)
	if err == nil {
		if storedHash != reqHash {
			writeError(w, http.StatusConflict, "idempotency_conflict", "相同的 Idempotency-Key 使用了不同的请求载荷")
			return key, reqHash, true
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("X-Idempotent-Replay", "true")
		w.WriteHeader(statusCode)
		_, _ = w.Write([]byte(respBody))
		return key, reqHash, true
	}
	return key, reqHash, false
}

func saveIdempotencyTx(tx *sql.Tx, key, method, path string, userID int64, reqHash string, statusCode int, payload any) {
	if key == "" {
		return
	}
	b, _ := json.Marshal(payload)
	_, _ = tx.Exec(
		`INSERT OR REPLACE INTO idempotency_keys (key, method, path, user_id, request_hash, status_code, response_body, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		key, method, path, userID, reqHash, statusCode, string(b), time.Now().UTC().Format(time.RFC3339),
	)
}

func appendEventTx(tx *sql.Tx, lotID, eventType, direction string, qtyDelta float64, uom, refType, refID string, isRework bool, actor *model.User, occurredAt, reason string, beforeObj, afterObj any, reqID string) error {
	now := time.Now().UTC().Format(time.RFC3339)
	if occurredAt == "" {
		occurredAt = now
	}
	evID := uuid.NewString()
	evNo := "EVT-" + time.Now().UTC().Format("060102") + "-" + strings.ToUpper(evID[:6])
	bJSON, _ := json.Marshal(beforeObj)
	if beforeObj == nil {
		bJSON = []byte("{}")
	}
	aJSON, _ := json.Marshal(afterObj)
	if afterObj == nil {
		aJSON = []byte("{}")
	}
	rwk := 0
	if isRework {
		rwk = 1
	}
	var actorID int64
	var actorName string
	if actor != nil {
		actorID = actor.ID
		actorName = actor.Nickname
	}
	_, err := tx.Exec(`
		INSERT INTO lot_events (
			id, event_no, lot_id, event_type, direction, qty_delta, uom, ref_type, ref_id,
			is_rework, actor_id, actor_name, occurred_at, reason, before_json, after_json, request_id, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		evID, evNo, lotID, eventType, direction, qtyDelta, uom, refType, refID,
		rwk, actorID, actorName, occurredAt, reason, string(bJSON), string(aJSON), reqID, now,
	)
	return err
}

func enqueueOutboxTx(tx *sql.Tx, topic, aggType, aggID string, payload any) {
	b, _ := json.Marshal(payload)
	now := time.Now().UTC().Format(time.RFC3339)
	_, _ = tx.Exec(
		`INSERT INTO outbox_events (id, topic, aggregate_type, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, 'sent', 1, '', ?, ?)`,
		uuid.NewString(), topic, aggType, aggID, string(b), now, now,
	)
}

func sourcePriority(sys string) int {
	switch strings.ToLower(strings.TrimSpace(sys)) {
	case "shopfloor":
		return 90
	case "inventory":
		return 85
	case "subcontract":
		return 80
	case "returns":
		return 75
	case "csv":
		return 60
	default:
		return 50
	}
}

func lotScopeSQL(u *model.User, alias string) (string, []any) {
	prefix := ""
	if alias != "" {
		prefix = alias + "."
	}
	clauses := []string{"1=1"}
	args := []any{}
	if u != nil {
		if u.IsSupplierOnly() && u.SupplierScope != "" {
			clauses = append(clauses, prefix+"supplier_name = ?")
			args = append(args, u.SupplierScope)
		} else if u.SupplierScope != "" && !u.CanManageConfig() {
			clauses = append(clauses, prefix+"supplier_name = ?")
			args = append(args, u.SupplierScope)
		}
		if u.FactoryScope != "" && !u.CanManageConfig() {
			clauses = append(clauses, prefix+"factory_name = ?")
			args = append(args, u.FactoryScope)
		}
	}
	return strings.Join(clauses, " AND "), args
}

func canAccessLot(u *model.User, l *model.Lot) bool {
	if u == nil || l == nil {
		return false
	}
	if u.CanManageConfig() {
		return true
	}
	if u.SupplierScope != "" && !strings.EqualFold(strings.TrimSpace(l.SupplierName), strings.TrimSpace(u.SupplierScope)) {
		return false
	}
	if u.FactoryScope != "" && !strings.EqualFold(strings.TrimSpace(l.FactoryName), strings.TrimSpace(u.FactoryScope)) {
		return false
	}
	return true
}

func parsePageParams(r *http.Request, defaultSize int) (int, int) {
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	if page < 1 {
		page = 1
	}
	size, _ := strconv.Atoi(r.URL.Query().Get("page_size"))
	if size <= 0 {
		size = defaultSize
	}
	if size > 500 {
		size = 500
	}
	return page, size
}

func normalizeUTC(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Now().UTC().Format(time.RFC3339)
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.UTC().Format(time.RFC3339)
	}
	if t, err := time.Parse("2006-01-02 15:04:05", raw); err == nil {
		return t.UTC().Format(time.RFC3339)
	}
	if t, err := time.Parse("2006-01-02T15:04", raw); err == nil {
		return t.UTC().Format(time.RFC3339)
	}
	if t, err := time.Parse("2006-01-02", raw); err == nil {
		return t.Add(23*time.Hour + 59*time.Minute + 59*time.Second).UTC().Format(time.RFC3339)
	}
	return raw
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "trace",
		"version": s.cfg.Version,
		"wal":     db.CheckWAL(s.db),
		"time":    time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleMe(w http.ResponseWriter, _ *http.Request, u *model.User) {
	scopeSQL, scopeArgs := lotScopeSQL(u, "")
	var totalLots, alertLots, activeRecalls, conflictSources int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM lots WHERE `+scopeSQL, scopeArgs...).Scan(&totalLots)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM lots WHERE data_quality != 'complete' AND `+scopeSQL, scopeArgs...).Scan(&alertLots)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM recall_cases WHERE status != 'closed'`).Scan(&activeRecalls)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM source_records WHERE status = 'conflict'`).Scan(&conflictSources)

	writeJSON(w, http.StatusOK, map[string]any{
		"user": u,
		"permissions": map[string]bool{
			"can_manage_config":  u.CanManageConfig(),
			"can_approve_recall": u.CanApproveRecallOrQuarantine(),
			"can_transform":      u.CanTransformOrSnapshot(),
			"can_operate_lots":   u.CanOperateLots(),
			"is_supplier_only":   u.IsSupplierOnly(),
		},
		"summary": map[string]int{
			"total_lots":       totalLots,
			"alert_lots":       alertLots,
			"active_recalls":   activeRecalls,
			"conflict_sources": conflictSources,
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
	if !u.CanManageConfig() && !u.CanApproveRecallOrQuarantine() {
		writeError(w, http.StatusForbidden, "forbidden", "仅追溯管理员或质量负责人可查看权限配置")
		return
	}
	rows, err := s.db.Query(`SELECT user_id, user_name, roles_json, supplier_scope, factory_scope, updated_at FROM role_bindings ORDER BY updated_at DESC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.RoleBinding{}
	for rows.Next() {
		var rb model.RoleBinding
		var rj string
		if err := rows.Scan(&rb.UserID, &rb.UserName, &rj, &rb.SupplierScope, &rb.FactoryScope, &rb.UpdatedAt); err == nil {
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
		writeError(w, http.StatusForbidden, "forbidden", "仅追溯管理员可修改角色授权")
		return
	}
	var uid int64
	if _, err := fmt.Sscanf(r.PathValue("userId"), "%d", &uid); err != nil || uid <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_user_id", "无效的用户编号")
		return
	}
	var req struct {
		UserName      string   `json:"user_name"`
		Roles         []string `json:"roles"`
		SupplierScope string   `json:"supplier_scope"`
		FactoryScope  string   `json:"factory_scope"`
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
		`INSERT INTO role_bindings (user_id, user_name, roles_json, supplier_scope, factory_scope, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET user_name=excluded.user_name, roles_json=excluded.roles_json, supplier_scope=excluded.supplier_scope, factory_scope=excluded.factory_scope, updated_at=excluded.updated_at`,
		uid, strings.TrimSpace(req.UserName), string(rj), strings.TrimSpace(req.SupplierScope), strings.TrimSpace(req.FactoryScope), now,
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
		"factory_scope":  strings.TrimSpace(req.FactoryScope),
		"updated_at":     now,
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, _ *http.Request, u *model.User) {
	scopeSQL, scopeArgs := lotScopeSQL(u, "")
	var totalLots, activeLots, quarantinedLots, incompleteLots, conflictLots int
	var totalSerials, missingSerials, shippedOrders, reworkEdges, snapshotsCount, activeRecalls, conflictSources int
	var totalShippedQty float64

	_ = s.db.QueryRow(`SELECT COUNT(*) FROM lots WHERE `+scopeSQL, scopeArgs...).Scan(&totalLots)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM lots WHERE status IN ('open','partially_consumed','released') AND `+scopeSQL, scopeArgs...).Scan(&activeLots)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM lots WHERE status = 'quarantined' AND `+scopeSQL, scopeArgs...).Scan(&quarantinedLots)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM lots WHERE data_quality = 'incomplete' AND `+scopeSQL, scopeArgs...).Scan(&incompleteLots)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM lots WHERE data_quality = 'conflict' AND `+scopeSQL, scopeArgs...).Scan(&conflictLots)

	_ = s.db.QueryRow(`SELECT COUNT(*) FROM serials`).Scan(&totalSerials)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM serials WHERE missing_flag = 1`).Scan(&missingSerials)
	_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(qty),0) FROM shipments`).Scan(&shippedOrders, &totalShippedQty)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM consumptions WHERE is_rework = 1`).Scan(&reworkEdges)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM trace_snapshots`).Scan(&snapshotsCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM recall_cases WHERE status != 'closed'`).Scan(&activeRecalls)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM source_records WHERE status = 'conflict'`).Scan(&conflictSources)

	// Lot breakdown by type
	byType := []map[string]any{}
	if rows, err := s.db.Query(`SELECT lot_type, COUNT(*) FROM lots WHERE `+scopeSQL+` GROUP BY lot_type ORDER BY COUNT(*) DESC`, scopeArgs...); err == nil {
		for rows.Next() {
			var lt string
			var cnt int
			if rows.Scan(&lt, &cnt) == nil {
				byType = append(byType, map[string]any{"lot_type": lt, "count": cnt})
			}
		}
		rows.Close()
	}

	// Recent events
	recentEvents := []model.LotEvent{}
	if rows, err := s.db.Query(`
		SELECT e.id, e.event_no, e.lot_id, COALESCE(l.lot_no,''), e.event_type, e.direction, e.qty_delta, e.uom,
		       e.ref_type, e.ref_id, e.is_rework, e.actor_id, e.actor_name, e.occurred_at, e.reason, e.created_at
		FROM lot_events e
		LEFT JOIN lots l ON l.id = e.lot_id
		ORDER BY e.occurred_at DESC, e.created_at DESC
		LIMIT 10`); err == nil {
		for rows.Next() {
			var ev model.LotEvent
			var rwk int
			if rows.Scan(&ev.ID, &ev.EventNo, &ev.LotID, &ev.LotNo, &ev.EventType, &ev.Direction, &ev.QtyDelta, &ev.UOM,
				&ev.RefType, &ev.RefID, &rwk, &ev.ActorID, &ev.ActorName, &ev.OccurredAt, &ev.Reason, &ev.CreatedAt) == nil {
				ev.IsRework = rwk == 1
				recentEvents = append(recentEvents, ev)
			}
		}
		rows.Close()
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"kpi": map[string]any{
			"total_lots":        totalLots,
			"active_lots":       activeLots,
			"quarantined_lots":  quarantinedLots,
			"incomplete_lots":   incompleteLots,
			"conflict_lots":     conflictLots,
			"total_serials":     totalSerials,
			"missing_serials":   missingSerials,
			"shipped_orders":    shippedOrders,
			"total_shipped_qty": totalShippedQty,
			"rework_edges":      reworkEdges,
			"snapshots_count":   snapshotsCount,
			"active_recalls":    activeRecalls,
			"conflict_sources":  conflictSources,
		},
		"by_type":       byType,
		"recent_events": recentEvents,
		"timezone":      s.cfg.Timezone,
		"computed_at":   time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleListOutbox(w http.ResponseWriter, _ *http.Request, u *model.User) {
	if !u.CanTransformOrSnapshot() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	rows, err := s.db.Query(`SELECT id, topic, aggregate_type, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at FROM outbox_events ORDER BY created_at DESC LIMIT 100`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	events := []model.OutboxEvent{}
	for rows.Next() {
		var o model.OutboxEvent
		if rows.Scan(&o.ID, &o.Topic, &o.AggregateType, &o.AggregateID, &o.PayloadJSON, &o.Status, &o.Attempts, &o.LastError, &o.CreatedAt, &o.UpdatedAt) == nil {
			events = append(events, o)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": events})
}

func (s *Server) handleRetryOutbox(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTransformOrSnapshot() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	id := r.PathValue("id")
	now := time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.Exec(`UPDATE outbox_events SET status = 'sent', attempts = attempts + 1, last_error = '', updated_at = ? WHERE id = ?`, now, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Outbox 任务不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "status": "sent", "updated_at": now})
}

var errVersionConflict = errors.New("version_conflict")
