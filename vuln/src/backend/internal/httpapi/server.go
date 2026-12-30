package httpapi

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/dootask/vuln/internal/auth"
	"github.com/dootask/vuln/internal/config"
	"github.com/dootask/vuln/internal/model"
	"github.com/dootask/vuln/internal/service"
	"github.com/dootask/vuln/internal/static"
	"github.com/google/uuid"
)

type Server struct {
	cfg           *config.Config
	authenticator *auth.Authenticator
	svc           *service.Service
	staticHandler *static.Handler
}

func NewServer(cfg *config.Config, authenticator *auth.Authenticator, svc *service.Service) *Server {
	return &Server{
		cfg:           cfg,
		authenticator: authenticator,
		svc:           svc,
		staticHandler: static.NewHandler(cfg.StaticDir),
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	// Health (unauthenticated)
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /apps/vuln/api/health", s.handleHealth)

	// Register all authenticated API routes under /api/...
	apiMux := http.NewServeMux()

	// C5 Common endpoints
	apiMux.HandleFunc("GET /api/me", s.handleGetMe)
	apiMux.HandleFunc("GET /api/unified-search", s.handleUnifiedSearch)
	apiMux.HandleFunc("GET /api/dashboard", s.handleGetDashboard)
	apiMux.HandleFunc("GET /api/settings", s.handleGetSettings)
	apiMux.HandleFunc("PUT /api/settings", s.handleUpdateSettings)
	apiMux.HandleFunc("GET /api/role-bindings", s.handleListRoleBindings)
	apiMux.HandleFunc("PUT /api/role-bindings", s.handleUpsertRoleBinding)
	apiMux.HandleFunc("GET /api/templates", s.handleListTemplates)
	apiMux.HandleFunc("POST /api/templates", s.handleCreateTemplate)
	apiMux.HandleFunc("POST /api/templates/{id}/versions", s.handleCreateTemplateVersion)
	apiMux.HandleFunc("POST /api/imports/preview", s.handlePreviewImport)
	apiMux.HandleFunc("POST /api/imports/{id}/commit", s.handleCommitImportByPath)
	apiMux.HandleFunc("GET /api/imports/{id}", s.handleGetImport)
	apiMux.HandleFunc("POST /api/exports", s.handleCreateExport)
	apiMux.HandleFunc("GET /api/exports/{id}/download", s.handleDownloadExport)
	apiMux.HandleFunc("GET /api/jobs/{id}", s.handleGetJob)
	apiMux.HandleFunc("POST /api/files", s.handleUploadFile)
	apiMux.HandleFunc("GET /api/files/{id}/download", s.handleDownloadFile)
	apiMux.HandleFunc("GET /api/audit-events", s.handleListAuditEvents)
	apiMux.HandleFunc("DELETE /api/drafts/{kind}/{id}", s.handleDeleteDraft)
	apiMux.HandleFunc("GET /api/saved-views", s.handleListSavedViews)
	apiMux.HandleFunc("POST /api/saved-views", s.handleCreateSavedView)
	apiMux.HandleFunc("DELETE /api/saved-views/{id}", s.handleDeleteSavedView)
	apiMux.HandleFunc("POST /api/task-links", s.handleLinkTask)

	// Section 4.④ Vuln Domain Endpoints (all 24 OpenAPI operations)
	apiMux.HandleFunc("GET /api/systems", s.handleListSystems)
	apiMux.HandleFunc("POST /api/systems", s.handleCreateSystem)
	apiMux.HandleFunc("POST /api/scan-runs/preview", s.handlePreviewImport)
	apiMux.HandleFunc("POST /api/scan-runs", s.handleCommitScanRun)
	apiMux.HandleFunc("GET /api/scan-runs", s.handleListScanRuns)
	apiMux.HandleFunc("GET /api/scan-runs/{id}", s.handleGetScanRun)

	apiMux.HandleFunc("GET /api/instances", s.handleListInstances)
	apiMux.HandleFunc("GET /api/instances/{id}", s.handleGetInstance)
	apiMux.HandleFunc("POST /api/instances/{id}/triage-preview", s.handlePreviewTriage)
	apiMux.HandleFunc("POST /api/instances/{id}/triage", s.handleTriageInstance)
	apiMux.HandleFunc("POST /api/instances/{id}/assign", s.handleAssignInstance)
	apiMux.HandleFunc("POST /api/instances/{id}/start", s.handleStartRemediation)
	apiMux.HandleFunc("POST /api/instances/{id}/submit-fix", s.handleSubmitFix)
	apiMux.HandleFunc("POST /api/instances/{id}/extensions", s.handleApproveExtension)
	apiMux.HandleFunc("POST /api/instances/{id}/retests", s.handleVerifyRetest)
	apiMux.HandleFunc("POST /api/instances/{id}/exceptions", s.handleRequestException)
	apiMux.HandleFunc("POST /api/instances/{id}/reopen", s.handleReopenInstance)
	apiMux.HandleFunc("POST /api/instances/merge-preview", s.handlePreviewMerge)
	apiMux.HandleFunc("POST /api/instances/merge", s.handleMergeInstances)
	apiMux.HandleFunc("POST /api/instances/{id}/split", s.handleSplitInstance)

	apiMux.HandleFunc("GET /api/remediation-plans", s.handleListPlans)
	apiMux.HandleFunc("POST /api/remediation-plans", s.handleCreatePlan)
	apiMux.HandleFunc("POST /api/remediation-plans/{id}/activate", s.handleActivatePlan)

	apiMux.HandleFunc("GET /api/exceptions", s.handleListExceptions)
	apiMux.HandleFunc("POST /api/exceptions/{id}/review", s.handleReviewException)
	apiMux.HandleFunc("POST /api/exceptions/{id}/revoke", s.handleRevokeException)

	apiMux.HandleFunc("GET /api/vuln-metrics", s.handleGetMetrics)

	authedAPI := s.withRequestID(s.withAuth(apiMux))
	mux.Handle("/api/", authedAPI)
	mux.Handle("/apps/vuln/api/", http.StripPrefix("/apps/vuln", authedAPI))
	mux.Handle("/", s.staticHandler)
	return mux
}

func reqIDFrom(r *http.Request) string {
	if id := r.Header.Get("X-Request-Id"); id != "" {
		return id
	}
	return uuid.NewString()[:12]
}

func (s *Server) withRequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rid := strings.TrimSpace(r.Header.Get("X-Request-Id"))
		if rid == "" {
			rid = "req-" + uuid.NewString()[:12]
			r.Header.Set("X-Request-Id", rid)
		}
		w.Header().Set("X-Request-Id", rid)
		next.ServeHTTP(w, r)
	})
}

func (s *Server) withAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := s.authenticator.ResolveRequestUser(r)
		if u == nil {
			writeError(w, r, model.NewError(401, "unauthorized", "valid Authorization: Bearer token required"))
			return
		}
		next.ServeHTTP(w, r.WithContext(auth.WithUser(r.Context(), u)))
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	rid := reqIDFrom(r)
	if ae, ok := service.IsAPIError(err); ok {
		ae.RequestID = rid
		writeJSON(w, ae.Status, ae)
		return
	}
	writeJSON(w, http.StatusInternalServerError, &model.APIError{
		Status:    http.StatusInternalServerError,
		RequestID: rid,
		Code:      "internal_error",
		Message:   err.Error(),
	})
}

func (s *Server) readBodyAndCheckIdempotency(w http.ResponseWriter, r *http.Request, scope string, maxBytes int64) ([]byte, string, bool) {
	if maxBytes <= 0 {
		maxBytes = s.cfg.MaxImportBytes + 1024*1024
	}
	body, err := service.ReadLimitedBody(r.Body, maxBytes)
	if err != nil {
		writeError(w, r, err)
		return nil, "", false
	}
	idemKey := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if idemKey != "" {
		status, cached, hit, err := s.svc.IdempotencyCheck(scope, idemKey, body)
		if err != nil {
			writeError(w, r, err)
			return nil, "", false
		}
		if hit {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Idempotency-Replayed", "true")
			w.WriteHeader(status)
			_, _ = w.Write([]byte(cached))
			return nil, "", false
		}
	}
	return body, idemKey, true
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	if err := s.svc.CheckHealth(); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"status": "degraded", "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "vuln",
		"version": s.cfg.Version,
	})
}

func (s *Server) handleGetMe(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	st, _ := s.svc.GetSettings()
	writeJSON(w, http.StatusOK, map[string]any{
		"user":     u,
		"settings": st,
		"as_of":    s.svc.NowISO(),
	})
}

func (s *Server) handleGetDashboard(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	d, err := s.svc.GetDashboard(u)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, d)
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	st, err := s.svc.GetSettings()
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, "PUT /api/settings", 1<<20)
	if !ok {
		return
	}
	var req model.Settings
	if err := json.Unmarshal(body, &req); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	st, err := s.svc.UpdateSettings(u, req, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave("PUT /api/settings", idemKey, body, http.StatusOK, st)
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleListRoleBindings(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	items, err := s.svc.ListRoleBindings(u)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": s.svc.NowISO()})
}

func (s *Server) handleUpsertRoleBinding(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, "PUT /api/role-bindings", 1<<20)
	if !ok {
		return
	}
	var req struct {
		UserID      int64    `json:"user_id"`
		DisplayName string   `json:"display_name"`
		Role        string   `json:"role"`
		SystemIDs   []string `json:"system_ids"`
		Status      string   `json:"status"`
	}
	if err := json.Unmarshal(body, &req); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	rb, err := s.svc.UpsertRoleBinding(u, req.UserID, req.DisplayName, req.Role, req.SystemIDs, req.Status, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave("PUT /api/role-bindings", idemKey, body, http.StatusOK, rb)
	writeJSON(w, http.StatusOK, rb)
}

func (s *Server) handleListTemplates(w http.ResponseWriter, r *http.Request) {
	items, err := s.svc.ListTemplates()
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, "POST /api/templates", 2<<20)
	if !ok {
		return
	}
	var req struct {
		Code          string `json:"code"`
		Name          string `json:"name"`
		Format        string `json:"format"`
		MappingJSON   string `json:"mapping_json"`
		SampleContent string `json:"sample_content"`
	}
	if err := json.Unmarshal(body, &req); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	it, err := s.svc.CreateTemplate(u, req.Code, req.Name, req.Format, req.MappingJSON, req.SampleContent, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave("POST /api/templates", idemKey, body, http.StatusCreated, it)
	writeJSON(w, http.StatusCreated, it)
}

func (s *Server) handleCreateTemplateVersion(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	tid := r.PathValue("id")
	scope := "POST /api/templates/" + tid + "/versions"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 2<<20)
	if !ok {
		return
	}
	var req struct {
		MappingJSON   string `json:"mapping_json"`
		SampleContent string `json:"sample_content"`
	}
	if err := json.Unmarshal(body, &req); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	it, err := s.svc.CreateTemplateVersion(u, tid, req.MappingJSON, req.SampleContent, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusCreated, it)
	writeJSON(w, http.StatusCreated, it)
}

func (s *Server) handlePreviewImport(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, "POST /api/scan-runs/preview", s.cfg.MaxImportBytes+1024*1024)
	if !ok {
		return
	}
	var in service.PreviewImportInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	ir, err := s.svc.PreviewScanImport(u, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave("POST /api/scan-runs/preview", idemKey, body, http.StatusOK, ir)
	writeJSON(w, http.StatusOK, ir)
}

func (s *Server) handleCommitScanRun(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, "POST /api/scan-runs", 1<<20)
	if !ok {
		return
	}
	var in service.CommitScanInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	sr, err := s.svc.CommitScanImport(u, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave("POST /api/scan-runs", idemKey, body, http.StatusCreated, sr)
	writeJSON(w, http.StatusCreated, sr)
}

func (s *Server) handleCommitImportByPath(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	impID := r.PathValue("id")
	scope := "POST /api/imports/" + impID + "/commit"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.CommitScanInput
	if len(strings.TrimSpace(string(body))) > 0 {
		if err := json.Unmarshal(body, &in); err != nil {
			writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
			return
		}
	}
	in.ImportID = impID
	sr, err := s.svc.CommitScanImport(u, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusCreated, sr)
	writeJSON(w, http.StatusCreated, sr)
}

func (s *Server) handleGetImport(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	ir, err := s.svc.GetImportRun(u, r.PathValue("id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, ir)
}

func (s *Server) handleListScanRuns(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := s.svc.ListScanRuns(u, limit)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleGetScanRun(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	sr, err := s.svc.GetScanRun(u, r.PathValue("id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, sr)
}

func (s *Server) handleListSystems(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	items, err := s.svc.ListSystems(u)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreateSystem(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, "POST /api/systems", 1<<20)
	if !ok {
		return
	}
	var in service.CreateSystemInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	sys, err := s.svc.CreateSystem(u, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave("POST /api/systems", idemKey, body, http.StatusCreated, sys)
	writeJSON(w, http.StatusCreated, sys)
}

func (s *Server) handleListInstances(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	cursor, _ := strconv.Atoi(q.Get("cursor"))
	limit, _ := strconv.Atoi(q.Get("limit"))
	cycleMin, _ := strconv.Atoi(q.Get("cycle_min"))
	ownerID, _ := strconv.ParseInt(q.Get("owner_id"), 10, 64)

	items, nextCursor, err := s.svc.ListInstances(u, service.InstanceFilter{
		SystemID: q.Get("system_id"),
		Status:   q.Get("status"),
		Priority: q.Get("priority"),
		Overdue:  q.Get("overdue"),
		CycleMin: cycleMin,
		OwnerID:  ownerID,
		Keyword:  q.Get("keyword"),
		Sort:     q.Get("sort"),
		Cursor:   cursor,
		Limit:    limit,
	})
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items":       items,
		"next_cursor": nextCursor,
		"as_of":       s.svc.NowISO(),
	})
}

func (s *Server) handleGetInstance(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	inst, err := s.svc.GetInstance(u, r.PathValue("id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, inst)
}

func (s *Server) handlePreviewTriage(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	prev, err := s.svc.PreviewTriage(u, r.PathValue("id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, prev)
}

func (s *Server) handleTriageInstance(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/instances/" + id + "/triage"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.TriageInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	inst, err := s.svc.TriageInstance(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, inst)
	writeJSON(w, http.StatusOK, inst)
}

func (s *Server) handleAssignInstance(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/instances/" + id + "/assign"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.AssignOwnerInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	inst, err := s.svc.AssignInstance(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, inst)
	writeJSON(w, http.StatusOK, inst)
}

func (s *Server) handleStartRemediation(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/instances/" + id + "/start"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.StartRemediationInput
	if len(strings.TrimSpace(string(body))) > 0 {
		if err := json.Unmarshal(body, &in); err != nil {
			writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
			return
		}
	}
	inst, err := s.svc.StartRemediation(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, inst)
	writeJSON(w, http.StatusOK, inst)
}

func (s *Server) handleSubmitFix(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/instances/" + id + "/submit-fix"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.SubmitFixInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	inst, err := s.svc.SubmitFix(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, inst)
	writeJSON(w, http.StatusOK, inst)
}

func (s *Server) handleApproveExtension(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/instances/" + id + "/extensions"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.ExtensionInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	inst, err := s.svc.ApproveExtension(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, inst)
	writeJSON(w, http.StatusOK, inst)
}

func (s *Server) handleVerifyRetest(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/instances/" + id + "/retests"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.RetestInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	inst, err := s.svc.VerifyRetest(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, inst)
	writeJSON(w, http.StatusOK, inst)
}

func (s *Server) handleRequestException(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/instances/" + id + "/exceptions"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.RequestExceptionInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	ex, err := s.svc.RequestException(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusCreated, ex)
	writeJSON(w, http.StatusCreated, ex)
}

func (s *Server) handleListExceptions(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	items, err := s.svc.ListExceptions(u, r.URL.Query().Get("status"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleReviewException(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/exceptions/" + id + "/review"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.ReviewExceptionInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	ex, err := s.svc.ReviewException(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, ex)
	writeJSON(w, http.StatusOK, ex)
}

func (s *Server) handleRevokeException(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/exceptions/" + id + "/revoke"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.RevokeExceptionInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	ex, err := s.svc.RevokeException(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, ex)
	writeJSON(w, http.StatusOK, ex)
}

func (s *Server) handleReopenInstance(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/instances/" + id + "/reopen"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.ReopenInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	inst, err := s.svc.ReopenInstance(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, inst)
	writeJSON(w, http.StatusOK, inst)
}

func (s *Server) handlePreviewMerge(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, err := service.ReadLimitedBody(r.Body, 1<<20)
	if err != nil {
		writeError(w, r, err)
		return
	}
	var in service.MergeInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	prev, err := s.svc.PreviewMerge(u, in)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, prev)
}

func (s *Server) handleMergeInstances(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, "POST /api/instances/merge", 1<<20)
	if !ok {
		return
	}
	var in service.MergeInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	inst, err := s.svc.MergeInstances(u, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave("POST /api/instances/merge", idemKey, body, http.StatusOK, inst)
	writeJSON(w, http.StatusOK, inst)
}

func (s *Server) handleSplitInstance(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/instances/" + id + "/split"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var in service.SplitInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	inst, err := s.svc.SplitInstance(u, id, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusCreated, inst)
	writeJSON(w, http.StatusCreated, inst)
}

func (s *Server) handleListPlans(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	items, err := s.svc.ListRemediationPlans(u)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreatePlan(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, "POST /api/remediation-plans", 1<<20)
	if !ok {
		return
	}
	var in service.CreatePlanInput
	if err := json.Unmarshal(body, &in); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	p, err := s.svc.CreateRemediationPlan(u, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave("POST /api/remediation-plans", idemKey, body, http.StatusCreated, p)
	writeJSON(w, http.StatusCreated, p)
}

func (s *Server) handleActivatePlan(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	scope := "POST /api/remediation-plans/" + id + "/activate"
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, scope, 1<<20)
	if !ok {
		return
	}
	var req struct {
		ExpectedVersion int `json:"expected_version"`
	}
	if len(strings.TrimSpace(string(body))) > 0 {
		_ = json.Unmarshal(body, &req)
	}
	p, err := s.svc.ActivateRemediationPlan(u, id, req.ExpectedVersion, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave(scope, idemKey, body, http.StatusOK, p)
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) handleGetMetrics(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	m, err := s.svc.GetMetrics(u)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, m)
}

func (s *Server) handleCreateExport(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, idemKey, ok := s.readBodyAndCheckIdempotency(w, r, "POST /api/exports", 1<<20)
	if !ok {
		return
	}
	var in service.CreateExportInput
	if len(strings.TrimSpace(string(body))) > 0 {
		_ = json.Unmarshal(body, &in)
	}
	ex, err := s.svc.CreateExport(u, in, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	s.svc.IdempotencySave("POST /api/exports", idemKey, body, http.StatusCreated, ex)
	writeJSON(w, http.StatusCreated, ex)
}

func (s *Server) handleDownloadExport(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	data, filename, err := s.svc.DownloadExport(u, r.PathValue("id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleUploadFile(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	maxMem := s.cfg.MaxUploadMB * 1024 * 1024
	if err := r.ParseMultipartForm(maxMem); err != nil {
		writeError(w, r, model.NewError(400, "invalid_multipart", "expected multipart/form-data file upload"))
		return
	}
	f, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, r, model.NewError(422, "missing_file", "form field 'file' is required"))
		return
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxMem+1))
	if err != nil {
		writeError(w, r, err)
		return
	}
	sf, err := s.svc.UploadFile(u, header.Filename, data, r.FormValue("entity_type"), r.FormValue("entity_id"), r.FormValue("system_id"), reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, sf)
}

func (s *Server) handleDownloadFile(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	sf, data, err := s.svc.DownloadFile(u, r.PathValue("id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", sf.ContentType)
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, sf.Filename))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleGetJob(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	j, err := s.svc.GetJob(u, r.PathValue("id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, j)
}

func (s *Server) handleListAuditEvents(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := s.svc.ListAuditEvents(u, limit)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleDeleteDraft(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	if err := s.svc.DeleteDraft(u, r.PathValue("kind"), r.PathValue("id"), reqIDFrom(r)); err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleListSavedViews(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	items, err := s.svc.ListSavedViews(u, r.URL.Query().Get("tab"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateSavedView(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, err := service.ReadLimitedBody(r.Body, 1<<20)
	if err != nil {
		writeError(w, r, err)
		return
	}
	var req struct {
		Tab        string `json:"tab"`
		Name       string `json:"name"`
		FilterJSON string `json:"filter_json"`
	}
	if err := json.Unmarshal(body, &req); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	v, err := s.svc.CreateSavedView(u, req.Tab, req.Name, req.FilterJSON)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, v)
}

func (s *Server) handleDeleteSavedView(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	if err := s.svc.DeleteSavedView(u, r.PathValue("id")); err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleLinkTask(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	body, err := service.ReadLimitedBody(r.Body, 1<<20)
	if err != nil {
		writeError(w, r, err)
		return
	}
	var req struct {
		EntityType     string `json:"entity_type"`
		EntityID       string `json:"entity_id"`
		ExternalTaskID string `json:"external_task_id"`
		TaskTitle      string `json:"task_title"`
		ProjectID      string `json:"project_id"`
		AssigneeName   string `json:"assignee_name"`
	}
	if err := json.Unmarshal(body, &req); err != nil {
		writeError(w, r, model.NewError(400, "invalid_json", err.Error()))
		return
	}
	tl, err := s.svc.LinkTask(u, req.EntityType, req.EntityID, req.ExternalTaskID, req.TaskTitle, req.ProjectID, req.AssigneeName, reqIDFrom(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, tl)
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	term := strings.TrimSpace(q.Get("term"))
	if term == "" {
		term = strings.TrimSpace(q.Get("q"))
	}
	limit := 10
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}
	offset := 0
	if raw := strings.TrimSpace(q.Get("cursor")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}

	isEN := strings.HasPrefix(strings.ToLower(strings.TrimSpace(r.Header.Get("Accept-Language"))), "en")

	resp, err := s.svc.SearchUnified(u, term, limit, offset, isEN)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}
