package httpapi

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/asset-hub/internal/auth"
	"github.com/dootask/asset-hub/internal/config"
	"github.com/dootask/asset-hub/internal/dootask"
	"github.com/dootask/asset-hub/internal/repo"
	"github.com/dootask/asset-hub/internal/service"
	"github.com/dootask/asset-hub/internal/static"
)

const apiBasePath = "/apps/asset-hub"

type Server struct {
	cfg       *config.Config
	store     *repo.Store
	auth      *auth.Authenticator
	botSvc    *service.NotifyBotService
	downloads *service.DownloadLinkManager
	staticH   http.Handler
	mux       *http.ServeMux
	handler   http.Handler
}

func NewServer(cfg *config.Config, store *repo.Store, authenticator *auth.Authenticator, botSvc *service.NotifyBotService) *Server {
	s := &Server{
		cfg:       cfg,
		store:     store,
		auth:      authenticator,
		botSvc:    botSvc,
		downloads: service.NewDownloadLinkManager(),
		staticH:   static.NewHandler(cfg.StaticDir),
		mux:       http.NewServeMux(),
	}
	s.registerRoutes()
	s.handler = s.wrapMiddleware(s.mux)
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.handler.ServeHTTP(w, r)
}

func (s *Server) isPublicAPIPath(method, apiPath string) bool {
	if method == http.MethodGet && apiPath == "/api/health" {
		return true
	}
	if method == http.MethodGet && strings.HasPrefix(apiPath, "/api/downloads/") {
		return true
	}
	if method == http.MethodGet && strings.HasPrefix(apiPath, "/api/uploads/") {
		return true
	}
	if method == http.MethodPost && apiPath == "/api/assets/borrows/overdue" {
		return true // verified inside handler via cron secret or admin token
	}
	return false
}

func (s *Server) wrapMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origPath := r.URL.Path
		apiPath := ""
		if strings.HasPrefix(origPath, apiBasePath+"/api/") || origPath == apiBasePath+"/api" {
			apiPath = strings.TrimPrefix(origPath, apiBasePath)
		} else if strings.HasPrefix(origPath, "/api/") || origPath == "/api" {
			apiPath = origPath
		}

		if apiPath != "" {
			// Rewrite URL path to canonical /api/... for the ServeMux
			r2 := r.Clone(r.Context())
			r2.URL.Path = apiPath
			if r2.URL.RawPath != "" && strings.HasPrefix(r2.URL.RawPath, apiBasePath) {
				r2.URL.RawPath = strings.TrimPrefix(r2.URL.RawPath, apiBasePath)
			}

			if !s.isPublicAPIPath(r2.Method, apiPath) {
				user := s.auth.ResolveRequestUser(r2)
				if user == nil {
					writeError(w, http.StatusUnauthorized, "UNAUTHORIZED", "缺少用户身份信息，请在工作台中打开资产管理。")
					return
				}
				r2 = r2.WithContext(auth.WithUser(r2.Context(), user))
			}
			next.ServeHTTP(w, r2)
			return
		}

		// Non-API requests go to static / SPA handler
		s.staticH.ServeHTTP(w, r)
	})
}

func (s *Server) registerRoutes() {
	// Health & Me & Unified Search
	s.mux.HandleFunc("GET /api/health", s.handleHealth)
	s.mux.HandleFunc("GET /api/me", s.handleMe)
	s.mux.HandleFunc("GET /api/unified-search", s.handleUnifiedSearch)

	// Downloads & Uploads
	s.mux.HandleFunc("POST /api/downloads", s.handleCreateDownloadLink)
	s.mux.HandleFunc("GET /api/downloads/{id}", s.handleServeDownloadLink)
	s.mux.HandleFunc("POST /api/uploads", s.handleUpload)
	s.mux.HandleFunc("GET /api/uploads/{id}", s.handleGetUpload)

	// Assets (dispatched cleanly to avoid ServeMux wildcard conflicts)
	s.mux.HandleFunc("GET /api/assets", s.handleListAssets)
	s.mux.HandleFunc("POST /api/assets", s.handleCreateAsset)
	s.mux.HandleFunc("/api/assets/", s.dispatchAssets)

	// Approvals
	s.mux.HandleFunc("GET /api/approvals", s.handleListApprovals)
	s.mux.HandleFunc("POST /api/approvals", s.handleCreateApproval)
	s.mux.HandleFunc("/api/approvals/", s.dispatchApprovals)

	// Consumables (dispatched cleanly to avoid ServeMux wildcard conflicts)
	s.mux.HandleFunc("GET /api/consumables", s.handleListConsumables)
	s.mux.HandleFunc("POST /api/consumables", s.handleCreateConsumable)
	s.mux.HandleFunc("/api/consumables/", s.dispatchConsumables)

	// Config & Reports
	s.mux.HandleFunc("GET /api/config/approvals", s.handleListActionConfigs)
	s.mux.HandleFunc("GET /api/config/approvals/{id}", s.handleGetActionConfig)
	s.mux.HandleFunc("PUT /api/config/approvals/{id}", s.handleUpdateActionConfig)
	s.mux.HandleFunc("GET /api/config/operations", s.handleListOperationTemplates)
	s.mux.HandleFunc("GET /api/config/operations/{type}", s.handleGetOperationTemplate)
	s.mux.HandleFunc("PUT /api/config/operations/{type}", s.handleUpdateOperationTemplate)
	s.mux.HandleFunc("GET /api/reports/overview", s.handleReportsOverview)
	s.mux.HandleFunc("GET /api/reports/summary", s.handleReportsSummary)

	// System
	s.mux.HandleFunc("GET /api/system/config", s.handleSystemConfig)
	s.mux.HandleFunc("GET /api/system/version", s.handleSystemVersion)
	s.mux.HandleFunc("GET /api/system/settings/alerts", s.handleGetAlertSettings)
	s.mux.HandleFunc("PUT /api/system/settings/alerts", s.handleUpdateAlertSettings)
	s.mux.HandleFunc("GET /api/system/companies", s.handleListCompanies)
	s.mux.HandleFunc("POST /api/system/companies", s.handleCreateCompany)
	s.mux.HandleFunc("GET /api/system/companies/{id}", s.handleGetCompany)
	s.mux.HandleFunc("PUT /api/system/companies/{id}", s.handleUpdateCompany)
	s.mux.HandleFunc("DELETE /api/system/companies/{id}", s.handleDeleteCompany)
	s.mux.HandleFunc("GET /api/system/roles", s.handleListRoles)
	s.mux.HandleFunc("POST /api/system/roles", s.handleCreateRole)
	s.mux.HandleFunc("GET /api/system/roles/{id}", s.handleGetRole)
	s.mux.HandleFunc("PUT /api/system/roles/{id}", s.handleUpdateRole)
	s.mux.HandleFunc("DELETE /api/system/roles/{id}", s.handleDeleteRole)
	s.mux.HandleFunc("GET /api/system/backups", s.handleListBackups)
	s.mux.HandleFunc("POST /api/system/backups", s.handleCreateBackup)
	s.mux.HandleFunc("DELETE /api/system/backups/{id}", s.handleDeleteBackup)
	s.mux.HandleFunc("GET /api/system/backups/{id}/download", s.handleDownloadBackup)
	s.mux.HandleFunc("POST /api/system/backups/{id}/restore", s.handleRestoreBackup)
	s.mux.HandleFunc("GET /api/system/report-views", s.handleListReportViews)
	s.mux.HandleFunc("POST /api/system/report-views", s.handleCreateReportView)
	s.mux.HandleFunc("PUT /api/system/report-views/{id}", s.handleUpdateReportView)
	s.mux.HandleFunc("DELETE /api/system/report-views/{id}", s.handleDeleteReportView)
	s.mux.HandleFunc("GET /api/system/report-views/{id}/run", s.handleRunReportView)

	// Catch-all unknown /api/* route returns 404 JSON
	s.mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "接口不存在。")
	})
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

func writeXlsx(w http.ResponseWriter, filename string, data []byte) {
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func decodeJSONMap(r *http.Request) (map[string]any, error) {
	defer r.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return map[string]any{}, nil
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil, errors.New("请求体必须是 JSON 对象")
	}
	if m == nil {
		return nil, errors.New("请求体必须是 JSON 对象")
	}
	return m, nil
}

func (s *Server) requireAdmin(w http.ResponseWriter, r *http.Request, message string) (*auth.RequestUser, bool) {
	user := auth.UserFromContext(r.Context())
	if user == nil {
		writeError(w, http.StatusUnauthorized, "UNAUTHORIZED", "缺少用户身份信息，请在工作台中打开资产管理。")
		return nil, false
	}
	if !s.auth.IsAdmin(user) {
		if message == "" {
			message = "只有系统管理员可以访问该接口。"
		}
		writeError(w, http.StatusForbidden, "FORBIDDEN", message)
		return nil, false
	}
	return user, true
}

func (s *Server) dooTaskClientFromRequest(r *http.Request) *dootask.Client {
	user := auth.UserFromContext(r.Context())
	if user == nil || user.Token == "" {
		return nil
	}
	server := dootask.ResolveServerFromRequest(r, s.cfg.Env, s.cfg.DooTaskServerURL)
	return dootask.NewClient(user.Token, server)
}

func (s *Server) isCronRequest(r *http.Request) bool {
	expected := s.cfg.CronSecret
	provided := r.Header.Get("X-Cron-Secret")
	if expected == "" || provided == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(provided), []byte(expected)) == 1
}

func parseIntParam(raw string, fallback int) int {
	if strings.TrimSpace(raw) == "" {
		return fallback
	}
	v, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil {
		return fallback
	}
	return v
}

func parseCSVQueryParams(r *http.Request, key string, allow func(string) bool) []string {
	rawVals := r.URL.Query()[key]
	seen := map[string]bool{}
	var out []string
	for _, rv := range rawVals {
		for _, tok := range strings.Split(rv, ",") {
			s := strings.TrimSpace(tok)
			if s == "" || seen[s] {
				continue
			}
			if allow == nil || allow(s) {
				seen[s] = true
				out = append(out, s)
			}
		}
	}
	return out
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":    "ok",
		"service":   "asset-hub",
		"timestamp": time.Now().UTC().Format("2006-01-02T15:04:05.000Z"),
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if user == nil {
		writeError(w, http.StatusUnauthorized, "UNAUTHORIZED", "缺少用户身份信息，请在工作台中打开资产管理。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data": map[string]any{
			"id":            user.NumericID,
			"nickname":      user.Nickname,
			"email":         user.Email,
			"isAdmin":       s.auth.IsAdmin(user),
			"isApprover":    s.auth.IsApprover(user),
			"isSystemAdmin": user.IsSystemAdmin,
		},
	})
}
