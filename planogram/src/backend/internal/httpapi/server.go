package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/planogram/internal/auth"
	"github.com/dootask/planogram/internal/config"
	"github.com/dootask/planogram/internal/model"
	"github.com/dootask/planogram/internal/service"
	"github.com/dootask/planogram/internal/static"
	"github.com/google/uuid"
)

type Server struct {
	cfg     *config.Config
	auth    *auth.Authenticator
	svc     *service.Service
	staticH *static.Handler
	mux     *http.ServeMux
}

func NewServer(cfg *config.Config, authenticator *auth.Authenticator, svc *service.Service) *Server {
	s := &Server{
		cfg:     cfg,
		auth:    authenticator,
		svc:     svc,
		staticH: static.NewHandler(cfg.StaticDir),
		mux:     http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqID := strings.TrimSpace(r.Header.Get("X-Request-Id"))
		if reqID == "" {
			reqID = "req-" + strings.ReplaceAll(uuid.New().String(), "-", "")[:12]
		}
		w.Header().Set("X-Request-Id", reqID)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")

		// Strip /apps/planogram prefix if forwarded without trailing slash rewrite
		if r.URL.Path == "/apps/planogram" {
			r2 := r.Clone(r.Context())
			r2.URL.Path = "/"
			s.mux.ServeHTTP(w, r2)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/apps/planogram/") {
			r2 := r.Clone(r.Context())
			r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/planogram")
			s.mux.ServeHTTP(w, r2)
			return
		}
		s.mux.ServeHTTP(w, r)
	})
}

func (s *Server) registerRoutes() {
	s.mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "service": "planogram", "version": s.cfg.Version})
	})

	// Common C5 endpoints (NO global search: protocol!)
	s.mux.HandleFunc("GET /api/me", s.requireAuth(s.handleGetMe))
	s.mux.HandleFunc("GET /api/dashboard", s.requireAuth(s.handleDashboard))
	s.mux.HandleFunc("GET /api/settings", s.requireAuth(s.handleGetSettings))
	s.mux.HandleFunc("PUT /api/settings", s.requireAuth(s.handleUpdateSettings))
	s.mux.HandleFunc("GET /api/templates", s.requireAuth(s.handleListTemplates))
	s.mux.HandleFunc("POST /api/templates", s.requireAuth(s.handleCreateTemplate))
	s.mux.HandleFunc("POST /api/templates/{id}/versions", s.requireAuth(s.handleCreateTemplateVersion))
	s.mux.HandleFunc("POST /api/imports/preview", s.requireAuth(s.handlePreviewImport))
	s.mux.HandleFunc("POST /api/imports/{id}/commit", s.requireAuth(s.handleCommitImport))
	s.mux.HandleFunc("GET /api/imports/{id}", s.requireAuth(s.handleGetImport))
	s.mux.HandleFunc("POST /api/exports", s.requireAuth(s.handleCreateExport))
	s.mux.HandleFunc("GET /api/jobs/{id}", s.requireAuth(s.handleGetJob))
	s.mux.HandleFunc("POST /api/files", s.requireAuth(s.handleUploadFile))
	s.mux.HandleFunc("GET /api/files/{id}/download", s.requireAuth(s.handleDownloadFile))
	s.mux.HandleFunc("GET /api/audit-events", s.requireAuth(s.handleListAuditEvents))
	s.mux.HandleFunc("DELETE /api/drafts/{kind}/{id}", s.requireAuth(s.handleDeleteDraft))

	// Stores & Fixtures
	s.mux.HandleFunc("GET /api/stores", s.requireAuth(s.handleListStores))
	s.mux.HandleFunc("POST /api/stores", s.requireAuth(s.handleCreateStore))
	s.mux.HandleFunc("PUT /api/stores/{id}/fixtures", s.requireAuth(s.handleConfigureFixtures))

	// Display Items
	s.mux.HandleFunc("GET /api/items", s.requireAuth(s.handleListItems))
	s.mux.HandleFunc("POST /api/items", s.requireAuth(s.handleCreateItem))

	// Plans & Assignments
	s.mux.HandleFunc("GET /api/plans", s.requireAuth(s.handleListPlans))
	s.mux.HandleFunc("POST /api/plans", s.requireAuth(s.handleCreatePlan))
	s.mux.HandleFunc("GET /api/plan-versions/{id}", s.requireAuth(s.handleGetPlanVersion))
	s.mux.HandleFunc("PUT /api/plan-versions/{id}/placements", s.requireAuth(s.handleSavePlacements))
	s.mux.HandleFunc("POST /api/plan-versions/{id}/validate", s.requireAuth(s.handleValidatePlan))
	s.mux.HandleFunc("POST /api/plan-versions/{id}/submit", s.requireAuth(s.handleSubmitPlan))
	s.mux.HandleFunc("POST /api/plan-versions/{id}/review", s.requireAuth(s.handleReviewPlan))
	s.mux.HandleFunc("POST /api/plan-versions/{id}/publish", s.requireAuth(s.handlePublishPlan))
	s.mux.HandleFunc("POST /api/plan-versions/{id}/withdraw", s.requireAuth(s.handleWithdrawPlan))
	s.mux.HandleFunc("GET /api/plan-assignments", s.requireAuth(s.handleListAssignments))
	s.mux.HandleFunc("POST /api/plan-assignments/preview", s.requireAuth(s.handlePreviewAssignments))
	s.mux.HandleFunc("POST /api/plan-assignments", s.requireAuth(s.handleAssignStores))

	// Visits, Schedules, Remediation & Verification
	s.mux.HandleFunc("GET /api/visit-schedules", s.requireAuth(s.handleListSchedules))
	s.mux.HandleFunc("POST /api/visit-schedules", s.requireAuth(s.handleConfigureSchedule))
	s.mux.HandleFunc("GET /api/visits", s.requireAuth(s.handleListVisits))
	s.mux.HandleFunc("GET /api/visits/{id}", s.requireAuth(s.handleGetVisit))
	s.mux.HandleFunc("POST /api/visits/{id}/start", s.requireAuth(s.handleStartVisit))
	s.mux.HandleFunc("PUT /api/visits/{id}/checks", s.requireAuth(s.handleSaveChecks))
	s.mux.HandleFunc("POST /api/visits/{id}/submit", s.requireAuth(s.handleSubmitVisit))
	s.mux.HandleFunc("POST /api/visits/{id}/review", s.requireAuth(s.handleReviewVisit))
	s.mux.HandleFunc("POST /api/visits/{id}/reassign", s.requireAuth(s.handleReassignVisit))

	s.mux.HandleFunc("GET /api/display-exemptions", s.requireAuth(s.handleListExemptions))
	s.mux.HandleFunc("POST /api/visit-checks/{id}/exemptions", s.requireAuth(s.handleRequestExemption))
	s.mux.HandleFunc("POST /api/display-exemptions/{id}/review", s.requireAuth(s.handleReviewExemption))

	s.mux.HandleFunc("GET /api/display-issues", s.requireAuth(s.handleListIssues))
	s.mux.HandleFunc("POST /api/display-issues/{id}/submit-fix", s.requireAuth(s.handleSubmitFix))
	s.mux.HandleFunc("POST /api/display-issues/{id}/verify", s.requireAuth(s.handleVerifyFix))

	// Metrics
	s.mux.HandleFunc("GET /api/planogram-metrics", s.requireAuth(s.handleMetrics))

	// Static SPA fallback
	s.mux.Handle("/", s.staticH)
}

func (s *Server) requireAuth(next func(http.ResponseWriter, *http.Request, *model.User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := s.auth.ResolveRequestUser(r)
		if u == nil {
			writeErr(w, r, &service.AppError{
				Status:  http.StatusUnauthorized,
				Code:    "unauthorized",
				Message: "Authentication required via Bearer token",
			})
			return
		}
		next(w, r.WithContext(auth.WithUser(r.Context(), u)), u)
	}
}

func reqIDFrom(w http.ResponseWriter) string {
	return w.Header().Get("X-Request-Id")
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, _ *http.Request, err error) {
	reqID := reqIDFrom(w)
	var ae *service.AppError
	if errors.As(err, &ae) {
		writeJSON(w, ae.Status, map[string]any{
			"request_id":   reqID,
			"code":         ae.Code,
			"message":      ae.Message,
			"field_errors": ae.FieldErrors,
		})
		return
	}
	writeJSON(w, http.StatusInternalServerError, map[string]any{
		"request_id": reqID,
		"code":       "internal_error",
		"message":    err.Error(),
	})
}

func decodeJSONBody(r *http.Request, dst any) ([]byte, error) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		return nil, &service.AppError{Status: http.StatusBadRequest, Code: "read_body_failed", Message: "Failed to read request body"}
	}
	if len(bytes.TrimSpace(raw)) == 0 {
		return raw, nil
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return raw, &service.AppError{Status: http.StatusBadRequest, Code: "invalid_json", Message: "Invalid JSON payload: " + err.Error()}
	}
	return raw, nil
}

func (s *Server) withIdempotency(w http.ResponseWriter, r *http.Request, scope string, rawBody []byte, fn func() (int, any, error)) {
	idemKey := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if idemKey != "" {
		hit, st, body, err := s.svc.CheckIdempotency(idemKey, scope, rawBody)
		if err != nil {
			writeErr(w, r, err)
			return
		}
		if hit {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Idempotency-Replayed", "true")
			w.WriteHeader(st)
			_, _ = w.Write([]byte(body))
			return
		}
	}
	status, payload, err := fn()
	if err != nil {
		writeErr(w, r, err)
		return
	}
	encoded, _ := json.Marshal(payload)
	if idemKey != "" {
		s.svc.SaveIdempotency(idemKey, scope, rawBody, status, string(encoded))
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(encoded)
}

func (s *Server) handleGetMe(w http.ResponseWriter, _ *http.Request, u *model.User) {
	writeJSON(w, http.StatusOK, map[string]any{
		"user":             u,
		"version":          s.cfg.Version,
		"max_upload_mb":    s.cfg.MaxUploadMB,
		"workspace_quota_mb": s.cfg.WorkspaceQuotaMB,
		"offline_queue_mb": 100,
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request, u *model.User) {
	metrics, err := s.svc.GetPlanogramMetrics(u, r.URL.Query().Get("region_id"), r.URL.Query().Get("store_id"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, metrics)
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request, u *model.User) {
	res, err := s.svc.GetSettings(u)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.UpdateSettingsInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.withIdempotency(w, r, "update_settings", raw, func() (int, any, error) {
		res, err := s.svc.UpdateSettings(u, in, reqIDFrom(w))
		if err == nil {
			s.auth.InvalidateCache()
		}
		return http.StatusOK, res, err
	})
}

func (s *Server) handleListTemplates(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListTemplates(u)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateTemplateInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.withIdempotency(w, r, "create_template", raw, func() (int, any, error) {
		tpl, err := s.svc.CreateTemplate(u, in, reqIDFrom(w))
		return http.StatusCreated, tpl, err
	})
}

func (s *Server) handleCreateTemplateVersion(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		SchemaJSON string `json:"schema_json"`
	}
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "create_template_ver:"+id, raw, func() (int, any, error) {
		tv, err := s.svc.CreateTemplateVersion(u, id, in.SchemaJSON, reqIDFrom(w))
		return http.StatusCreated, tv, err
	})
}

func (s *Server) handlePreviewImport(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.PreviewImportInput
	if _, err := decodeJSONBody(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	run, err := s.svc.PreviewImport(u, in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleCommitImport(w http.ResponseWriter, r *http.Request, u *model.User) {
	id := r.PathValue("id")
	s.withIdempotency(w, r, "commit_import:"+id, []byte(id), func() (int, any, error) {
		run, err := s.svc.CommitImport(u, id, reqIDFrom(w))
		return http.StatusOK, run, err
	})
}

func (s *Server) handleGetImport(w http.ResponseWriter, r *http.Request, u *model.User) {
	run, err := s.svc.GetImport(u, r.PathValue("id"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleCreateExport(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateExportInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.withIdempotency(w, r, "create_export", raw, func() (int, any, error) {
		job, err := s.svc.CreateExport(u, in, reqIDFrom(w))
		return http.StatusAccepted, job, err
	})
}

func (s *Server) handleGetJob(w http.ResponseWriter, r *http.Request, u *model.User) {
	job, err := s.svc.GetJob(u, r.PathValue("id"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func (s *Server) handleUploadFile(w http.ResponseWriter, r *http.Request, u *model.User) {
	maxMem := (s.cfg.MaxUploadMB + 2) << 20
	if err := r.ParseMultipartForm(maxMem); err != nil {
		writeErr(w, r, &service.AppError{Status: http.StatusBadRequest, Code: "invalid_multipart", Message: "Expected multipart/form-data upload"})
		return
	}
	f, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, r, &service.AppError{Status: http.StatusBadRequest, Code: "missing_file", Message: "Form field 'file' is required"})
		return
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, (s.cfg.MaxUploadMB+1)<<20))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	rec, err := s.svc.UploadFile(
		u,
		header.Filename,
		raw,
		r.FormValue("store_id"),
		r.FormValue("region_id"),
		r.FormValue("captured_at"),
		r.FormValue("captured_source"),
		reqIDFrom(w),
	)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, rec)
}

func (s *Server) handleDownloadFile(w http.ResponseWriter, r *http.Request, u *model.User) {
	variant := strings.TrimSpace(r.URL.Query().Get("variant"))
	if variant == "" {
		variant = "derivative"
	}
	fullPath, ct, name, err := s.svc.ResolveDownloadFile(u, r.PathValue("id"), variant)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	f, err := os.Open(fullPath)
	if err != nil {
		writeErr(w, r, &service.AppError{Status: http.StatusNotFound, Code: "not_found", Message: "File missing"})
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		writeErr(w, r, err)
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s"`, filepath.Base(name)))
	http.ServeContent(w, r, filepath.Base(name), st.ModTime(), f)
}

func (s *Server) handleListAuditEvents(w http.ResponseWriter, r *http.Request, u *model.User) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := s.svc.ListAuditEvents(u, limit)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleDeleteDraft(w http.ResponseWriter, r *http.Request, u *model.User) {
	err := s.svc.DeleteDraft(u, r.PathValue("kind"), r.PathValue("id"), reqIDFrom(w))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleListStores(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListStores(u, r.URL.Query().Get("region_id"), r.URL.Query().Get("store_type"), r.URL.Query().Get("q"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleCreateStore(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateStoreInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.withIdempotency(w, r, "create_store", raw, func() (int, any, error) {
		st, err := s.svc.CreateStore(u, in, reqIDFrom(w))
		return http.StatusCreated, st, err
	})
}

func (s *Server) handleConfigureFixtures(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ConfigureFixturesInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "config_fixtures:"+id, raw, func() (int, any, error) {
		fx, err := s.svc.ConfigureStoreFixtures(u, id, in, reqIDFrom(w))
		return http.StatusOK, map[string]any{"fixtures": fx}, err
	})
}

func (s *Server) handleListItems(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListDisplayItems(u, r.URL.Query().Get("q"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleCreateItem(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateDisplayItemInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.withIdempotency(w, r, "create_item", raw, func() (int, any, error) {
		it, err := s.svc.CreateDisplayItem(u, in, reqIDFrom(w))
		return http.StatusCreated, it, err
	})
}

func (s *Server) handleListPlans(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListPlanVersions(u, r.URL.Query().Get("store_type"), r.URL.Query().Get("status"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleCreatePlan(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreatePlanDraftInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.withIdempotency(w, r, "create_plan", raw, func() (int, any, error) {
		pv, err := s.svc.CreatePlanDraft(u, in, reqIDFrom(w))
		return http.StatusCreated, pv, err
	})
}

func (s *Server) handleGetPlanVersion(w http.ResponseWriter, r *http.Request, u *model.User) {
	pv, err := s.svc.GetPlanVersion(u, r.PathValue("id"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, pv)
}

func (s *Server) handleSavePlacements(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.SavePlacementsInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "save_placements:"+id, raw, func() (int, any, error) {
		pv, err := s.svc.SavePlanPlacements(u, id, in, reqIDFrom(w))
		return http.StatusOK, pv, err
	})
}

func (s *Server) handleValidatePlan(w http.ResponseWriter, r *http.Request, u *model.User) {
	res, err := s.svc.ValidatePlanVersion(u, r.PathValue("id"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleSubmitPlan(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.VersionActionInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "submit_plan:"+id, raw, func() (int, any, error) {
		pv, err := s.svc.SubmitPlanVersion(u, id, in, reqIDFrom(w))
		return http.StatusOK, pv, err
	})
}

func (s *Server) handleReviewPlan(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.VersionActionInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "review_plan:"+id, raw, func() (int, any, error) {
		pv, err := s.svc.ReviewPlanVersion(u, id, in, reqIDFrom(w))
		return http.StatusOK, pv, err
	})
}

func (s *Server) handlePublishPlan(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.VersionActionInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "publish_plan:"+id, raw, func() (int, any, error) {
		pv, err := s.svc.PublishPlanVersion(u, id, in, reqIDFrom(w))
		return http.StatusOK, pv, err
	})
}

func (s *Server) handleWithdrawPlan(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.VersionActionInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "withdraw_plan:"+id, raw, func() (int, any, error) {
		res, err := s.svc.WithdrawPlanVersion(u, id, in, reqIDFrom(w))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleListAssignments(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListAssignments(u, r.URL.Query().Get("store_id"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handlePreviewAssignments(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.AssignStoresInput
	if _, err := decodeJSONBody(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	res, err := s.svc.PreviewAssignments(u, in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleAssignStores(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.AssignStoresInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.withIdempotency(w, r, "assign_stores", raw, func() (int, any, error) {
		res, err := s.svc.AssignPlanogramStores(u, in, reqIDFrom(w))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleListSchedules(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListVisitSchedules(u)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleConfigureSchedule(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ConfigureScheduleInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.withIdempotency(w, r, "config_schedule", raw, func() (int, any, error) {
		sc, err := s.svc.ConfigureVisitSchedule(u, in, reqIDFrom(w))
		return http.StatusCreated, sc, err
	})
}

func (s *Server) handleListVisits(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListVisits(u, r.URL.Query().Get("region_id"), r.URL.Query().Get("store_id"), r.URL.Query().Get("status"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleGetVisit(w http.ResponseWriter, r *http.Request, u *model.User) {
	v, err := s.svc.GetVisit(u, r.PathValue("id"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func (s *Server) handleStartVisit(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.VersionActionInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "start_visit:"+id, raw, func() (int, any, error) {
		v, err := s.svc.StartVisit(u, id, in, reqIDFrom(w))
		return http.StatusOK, v, err
	})
}

func (s *Server) handleSaveChecks(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.SaveChecksInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "save_checks:"+id, raw, func() (int, any, error) {
		v, err := s.svc.SaveVisitChecks(u, id, in, reqIDFrom(w))
		return http.StatusOK, v, err
	})
}

func (s *Server) handleSubmitVisit(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.VersionActionInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "submit_visit:"+id, raw, func() (int, any, error) {
		v, err := s.svc.SubmitVisit(u, id, in, reqIDFrom(w))
		return http.StatusOK, v, err
	})
}

func (s *Server) handleReviewVisit(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ReviewVisitInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "review_visit:"+id, raw, func() (int, any, error) {
		v, err := s.svc.ReviewVisit(u, id, in, reqIDFrom(w))
		return http.StatusOK, v, err
	})
}

func (s *Server) handleReassignVisit(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ReassignVisitInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "reassign_visit:"+id, raw, func() (int, any, error) {
		res, err := s.svc.ReassignVisit(u, id, in, reqIDFrom(w))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleListExemptions(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListDisplayExemptions(u, r.URL.Query().Get("status"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleRequestExemption(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.RequestExemptionInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "req_exemption:"+id, raw, func() (int, any, error) {
		ex, err := s.svc.RequestDisplayExemption(u, id, in, reqIDFrom(w))
		return http.StatusCreated, ex, err
	})
}

func (s *Server) handleReviewExemption(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ReviewExemptionInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "rev_exemption:"+id, raw, func() (int, any, error) {
		ex, err := s.svc.ReviewDisplayExemption(u, id, in, reqIDFrom(w))
		return http.StatusOK, ex, err
	})
}

func (s *Server) handleListIssues(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListDisplayIssues(u, r.URL.Query().Get("region_id"), r.URL.Query().Get("status"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleSubmitFix(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.SubmitFixInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "submit_fix:"+id, raw, func() (int, any, error) {
		iss, err := s.svc.SubmitDisplayFix(u, id, in, reqIDFrom(w))
		return http.StatusOK, iss, err
	})
}

func (s *Server) handleVerifyFix(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.VerifyFixInput
	raw, err := decodeJSONBody(r, &in)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.withIdempotency(w, r, "verify_fix:"+id, raw, func() (int, any, error) {
		iss, err := s.svc.VerifyDisplayFix(u, id, in, reqIDFrom(w))
		return http.StatusOK, iss, err
	})
}

func (s *Server) handleMetrics(w http.ResponseWriter, r *http.Request, u *model.User) {
	m, err := s.svc.GetPlanogramMetrics(u, r.URL.Query().Get("region_id"), r.URL.Query().Get("store_id"))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, m)
}
