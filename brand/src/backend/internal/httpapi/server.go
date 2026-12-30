package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/dootask/brand/internal/auth"
	"github.com/dootask/brand/internal/config"
	"github.com/dootask/brand/internal/model"
	"github.com/dootask/brand/internal/service"
	"github.com/dootask/brand/internal/static"
	"github.com/google/uuid"
)

type Server struct {
	cfg           *config.Config
	authenticator *auth.Authenticator
	svc           *service.Service
	staticHandler *static.Handler
	mux           *http.ServeMux
}

func NewServer(cfg *config.Config, authenticator *auth.Authenticator, svc *service.Service) *Server {
	s := &Server{
		cfg:           cfg,
		authenticator: authenticator,
		svc:           svc,
		staticHandler: static.NewHandler(cfg.StaticDir),
		mux:           http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqID := strings.TrimSpace(r.Header.Get("X-Request-Id"))
		if reqID == "" {
			reqID = "req_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
		}
		w.Header().Set("X-Request-Id", reqID)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		s.mux.ServeHTTP(w, r)
	})
}

func (s *Server) registerRoutes() {
	// Health
	s.mux.HandleFunc("GET /api/health", s.handleHealth)

	// Public brand portal endpoints (C7: no login required; strict token/session/quota checks)
	s.mux.HandleFunc("GET /public/brand/{token}", s.handleGetSharedBrandCollection)
	s.mux.HandleFunc("POST /public/brand/{token}/download", s.handleDownloadSharedBrandAsset)
	// Also serve SPA page if browser directly navigates to /public/brand/{token} accepting text/html
	// (handled inside handleGetSharedBrandCollection via Accept header negotiation when not API JSON)

	// Common C5 endpoints
	s.mux.HandleFunc("GET /api/me", s.requireAuth(s.handleMe))
	s.mux.HandleFunc("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))
	s.mux.HandleFunc("GET /api/dashboard", s.requireAuth(s.handleDashboard))
	s.mux.HandleFunc("GET /api/departments", s.requireAuth(s.handleDepartments))
	s.mux.HandleFunc("GET /api/audit-events", s.requireAuth(s.handleListAuditEvents))
	s.mux.HandleFunc("GET /api/settings", s.requireAuth(s.handleGetSettings))
	s.mux.HandleFunc("PUT /api/settings", s.requireAuth(s.handleUpdateSettings))
	s.mux.HandleFunc("GET /api/templates", s.requireAuth(s.handleListTemplates))
	s.mux.HandleFunc("POST /api/templates", s.requireAuth(s.handleCreateTemplate))
	s.mux.HandleFunc("POST /api/templates/{id}/versions", s.requireAuth(s.handleCreateTemplateVersion))
	s.mux.HandleFunc("DELETE /api/drafts/{kind}/{id}", s.requireAuth(s.handleDeleteDraft))

	// Imports / Exports / Jobs / Files
	s.mux.HandleFunc("POST /api/imports/preview", s.requireAuth(s.handlePreviewImport))
	s.mux.HandleFunc("POST /api/imports/{id}/commit", s.requireAuth(s.handleCommitImport))
	s.mux.HandleFunc("GET /api/imports/{id}", s.requireAuth(s.handleGetImport))
	s.mux.HandleFunc("GET /api/exports", s.requireAuth(s.handleListExports))
	s.mux.HandleFunc("POST /api/exports", s.requireAuth(s.handleCreateExport))
	s.mux.HandleFunc("GET /api/jobs", s.requireAuth(s.handleListJobs))
	s.mux.HandleFunc("GET /api/jobs/{id}", s.requireAuth(s.handleGetJob))
	s.mux.HandleFunc("POST /api/files", s.requireAuth(s.handleUploadFile))
	s.mux.HandleFunc("GET /api/files/{id}/download", s.requireAuth(s.handleDownloadFile))
	s.mux.HandleFunc("GET /api/files/{id}/preview", s.requireAuth(s.handlePreviewFile))

	// Brands & Assets (§3 ④)
	s.mux.HandleFunc("GET /api/brands", s.requireAuth(s.handleListBrands))
	s.mux.HandleFunc("POST /api/brands", s.requireAuth(s.handleCreateBrand))
	s.mux.HandleFunc("GET /api/assets", s.requireAuth(s.handleListAssets))
	s.mux.HandleFunc("POST /api/assets", s.requireAuth(s.handleCreateAssetDraft))
	s.mux.HandleFunc("GET /api/assets/{id}", s.requireAuth(s.handleGetAsset))
	s.mux.HandleFunc("POST /api/assets/{id}/versions", s.requireAuth(s.handleCreateAssetVersion))
	s.mux.HandleFunc("POST /api/assets/{id}/download-grants", s.requireAuth(s.handleRequestDownload))
	s.mux.HandleFunc("GET /api/download-grants", s.requireAuth(s.handleListDownloadHistory))

	// Version workflow
	s.mux.HandleFunc("POST /api/asset-versions/{id}/submit", s.requireAuth(s.handleSubmitVersion))
	s.mux.HandleFunc("POST /api/asset-versions/{id}/review", s.requireAuth(s.handleReviewVersion))
	s.mux.HandleFunc("POST /api/asset-versions/{id}/activate", s.requireAuth(s.handleActivateVersion))
	s.mux.HandleFunc("POST /api/asset-versions/{id}/withdraw", s.requireAuth(s.handleWithdrawVersion))
	s.mux.HandleFunc("PUT /api/asset-versions/{id}/licenses", s.requireAuth(s.handleAssignLicenses))
	s.mux.HandleFunc("POST /api/asset-versions/{id}/font-policy", s.requireAuth(s.handleConfigureFontPolicy))
	s.mux.HandleFunc("POST /api/asset-versions/{id}/renditions/preview", s.requireAuth(s.handlePreviewRendition))
	s.mux.HandleFunc("POST /api/asset-versions/{id}/renditions", s.requireAuth(s.handleCreateRendition))

	// Guidelines
	s.mux.HandleFunc("GET /api/guidelines", s.requireAuth(s.handleListGuidelines))
	s.mux.HandleFunc("POST /api/guidelines", s.requireAuth(s.handleCreateGuidelineDraft))
	s.mux.HandleFunc("POST /api/guidelines/{id}/publish", s.requireAuth(s.handlePublishGuideline))

	// Licenses & Alerts
	s.mux.HandleFunc("GET /api/licenses", s.requireAuth(s.handleListLicenses))
	s.mux.HandleFunc("POST /api/licenses", s.requireAuth(s.handleCreateLicenseDraft))
	s.mux.HandleFunc("POST /api/licenses/{id}/verify", s.requireAuth(s.handleVerifyLicense))
	s.mux.HandleFunc("POST /api/licenses/{id}/revoke", s.requireAuth(s.handleRevokeLicense))
	s.mux.HandleFunc("GET /api/license-alerts", s.requireAuth(s.handleListLicenseAlerts))

	// Rendition Presets & Renditions
	s.mux.HandleFunc("GET /api/rendition-presets", s.requireAuth(s.handleListPresets))
	s.mux.HandleFunc("POST /api/rendition-presets", s.requireAuth(s.handleCreatePreset))
	s.mux.HandleFunc("GET /api/renditions", s.requireAuth(s.handleListRenditions))

	// Collections & Share Grants
	s.mux.HandleFunc("GET /api/collections", s.requireAuth(s.handleListCollections))
	s.mux.HandleFunc("POST /api/collections", s.requireAuth(s.handleCreateCollection))
	s.mux.HandleFunc("PUT /api/collections/{id}/items", s.requireAuth(s.handleUpdateCollectionItems))
	s.mux.HandleFunc("POST /api/collections/{id}/shares/preview", s.requireAuth(s.handlePreviewShare))
	s.mux.HandleFunc("POST /api/collections/{id}/shares", s.requireAuth(s.handleCreateShare))
	s.mux.HandleFunc("GET /api/shares", s.requireAuth(s.handleListShares))
	s.mux.HandleFunc("DELETE /api/shares/{id}", s.requireAuth(s.handleRevokeShare))

	// Static SPA fallback
	s.mux.Handle("/", s.staticHandler)
}

func (s *Server) requireAuth(next func(http.ResponseWriter, *http.Request, *model.User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := s.authenticator.ResolveRequestUser(r)
		if u == nil {
			s.writeError(w, r, &model.APIError{
				Status:  http.StatusUnauthorized,
				Code:    "UNAUTHORIZED",
				Message: "Valid Authorization: Bearer token is required",
			})
			return
		}
		next(w, r, u)
	}
}

func (s *Server) writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func (s *Server) writeError(w http.ResponseWriter, r *http.Request, err error) {
	reqID := w.Header().Get("X-Request-Id")
	var ae *model.APIError
	if errors.As(err, &ae) {
		if ae.RequestID == "" {
			ae.RequestID = reqID
		}
		status := ae.Status
		if status == 0 {
			status = http.StatusBadRequest
		}
		s.writeJSON(w, status, ae)
		return
	}
	s.writeJSON(w, http.StatusInternalServerError, &model.APIError{
		RequestID: reqID,
		Code:      "INTERNAL_ERROR",
		Message:   err.Error(),
	})
}

func decodeJSONBody(r *http.Request, dst any) (string, error) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 12*1024*1024))
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(raw)
	hash := hex.EncodeToString(sum[:])
	if len(bytes.TrimSpace(raw)) == 0 {
		return hash, nil
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return hash, &model.APIError{
			Status:  http.StatusBadRequest,
			Code:    "INVALID_JSON",
			Message: "Malformed JSON request body: " + err.Error(),
		}
	}
	return hash, nil
}

func (s *Server) withIdempotency(w http.ResponseWriter, r *http.Request, u *model.User, payloadHash string, fn func() (int, any, error)) {
	idemKey := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if idemKey != "" {
		found, status, body, err := s.svc.CheckIdempotency(r.Context(), u, idemKey, r.Method, r.URL.Path, payloadHash)
		if err != nil {
			s.writeError(w, r, err)
			return
		}
		if found {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Idempotency-Replayed", "true")
			w.WriteHeader(status)
			_, _ = w.Write([]byte(body))
			return
		}
	}
	status, data, err := fn()
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	rawResp, _ := json.Marshal(data)
	if idemKey != "" && status >= 200 && status < 300 {
		s.svc.SaveIdempotency(r.Context(), u, idemKey, r.Method, r.URL.Path, payloadHash, status, string(rawResp))
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(rawResp)
}

func queryInt(r *http.Request, name string, def int) int {
	raw := strings.TrimSpace(r.URL.Query().Get(name))
	if raw == "" {
		return def
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return def
	}
	return v
}

func contentDispositionAttachment(filename string) string {
	safe := strings.NewReplacer("\"", "", "\r", "", "\n", "", "\\", "").Replace(filename)
	if safe == "" {
		safe = "download.bin"
	}
	return fmt.Sprintf(`attachment; filename="%s"; filename*=UTF-8''%s`, safe, url.PathEscape(safe))
}

// === Handlers ===

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	s.writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "brand",
		"version": s.cfg.Version,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, _ *http.Request, u *model.User) {
	s.writeJSON(w, http.StatusOK, map[string]any{
		"user":    u,
		"version": s.cfg.Version,
	})
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, u *model.User) {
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

	res, err := s.svc.UnifiedSearch(r.Context(), u, term, limit, offset, isEN)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request, u *model.User) {
	sum, err := s.svc.GetDashboard(r.Context(), u)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, sum)
}

func (s *Server) handleDepartments(w http.ResponseWriter, _ *http.Request, u *model.User) {
	depts := s.authenticator.FetchDepartments(u.Token)
	s.writeJSON(w, http.StatusOK, map[string]any{"items": depts, "as_of": s.svc.NowISO()})
}

func (s *Server) handleListAuditEvents(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListAuditEvents(r.Context(), u, r.URL.Query().Get("entity_kind"), queryInt(r, "limit", 50))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request, u *model.User) {
	cfg, err := s.svc.GetSettings(r.Context(), u)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, cfg)
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in model.WorkspaceSettings
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.UpdateSettings(r.Context(), u, in, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleListTemplates(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListTemplates(r.Context(), u)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Code       string `json:"code"`
		Title      string `json:"title"`
		Kind       string `json:"kind"`
		SchemaJSON string `json:"schema_json"`
	}
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateTemplate(r.Context(), u, in.Code, in.Title, in.Kind, in.SchemaJSON, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleCreateTemplateVersion(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		SchemaJSON string `json:"schema_json"`
	}
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateTemplateVersion(r.Context(), u, r.PathValue("id"), in.SchemaJSON, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleDeleteDraft(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.DeleteDraft(r.Context(), u, r.PathValue("kind"), r.PathValue("id"), w.Header().Get("X-Request-Id")); err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handlePreviewImport(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		FileName   string `json:"file_name"`
		CSVContent string `json:"csv_content"`
	}
	if _, err := decodeJSONBody(r, &in); err != nil {
		s.writeError(w, r, err)
		return
	}
	res, err := s.svc.PreviewImport(r.Context(), u, in.FileName, in.CSVContent, w.Header().Get("X-Request-Id"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCommitImport(w http.ResponseWriter, r *http.Request, u *model.User) {
	s.withIdempotency(w, r, u, r.PathValue("id"), func() (int, any, error) {
		res, err := s.svc.CommitImport(r.Context(), u, r.PathValue("id"), w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleGetImport(w http.ResponseWriter, r *http.Request, u *model.User) {
	res, err := s.svc.GetImport(r.Context(), u, r.PathValue("id"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListExports(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListExports(r.Context(), u)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreateExport(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Kind string `json:"kind"`
	}
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateExport(r.Context(), u, in.Kind, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleListJobs(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListJobs(r.Context(), u, queryInt(r, "limit", 50))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleGetJob(w http.ResponseWriter, r *http.Request, u *model.User) {
	j, err := s.svc.GetJob(r.Context(), u, r.PathValue("id"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, j)
}

func (s *Server) handleUploadFile(w http.ResponseWriter, r *http.Request, u *model.User) {
	maxMem := min(s.cfg.MaxUploadBytes+1024*1024, 64*1024*1024)
	if err := r.ParseMultipartForm(maxMem); err != nil {
		s.writeError(w, r, &model.APIError{Status: http.StatusBadRequest, Code: "INVALID_MULTIPART", Message: "Expected multipart/form-data with 'file' field"})
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		s.writeError(w, r, &model.APIError{Status: http.StatusBadRequest, Code: "MISSING_FILE", Message: "Missing form file field 'file'"})
		return
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, s.cfg.MaxUploadBytes+1))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	category := strings.TrimSpace(r.FormValue("category"))
	rec, isDup, dupCode, err := s.svc.UploadFile(r.Context(), u, header.Filename, data, category, w.Header().Get("X-Request-Id"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusCreated, map[string]any{
		"file":                 rec,
		"duplicate_digest":     isDup,
		"duplicate_asset_code": dupCode,
	})
}

func (s *Server) handleDownloadFile(w http.ResponseWriter, r *http.Request, u *model.User) {
	rec, err := s.svc.GetFileRecord(r.Context(), u.WorkspaceID, u.DomainID, r.PathValue("id"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	data, err := s.svc.ReadFileBytes(rec)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", rec.MimeType)
	w.Header().Set("Content-Disposition", contentDispositionAttachment(rec.OriginalName))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, no-store")
	if rec.DetectedKind == "svg" {
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handlePreviewFile(w http.ResponseWriter, r *http.Request, u *model.User) {
	rec, err := s.svc.GetFileRecord(r.Context(), u.WorkspaceID, u.DomainID, r.PathValue("id"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	data, err := s.svc.ReadFileBytes(rec)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=300")
	// Only browser-safe raster images & pre-validated safe SVGs are allowed inline preview
	if rec.DetectedKind == "png" || rec.DetectedKind == "jpeg" {
		w.Header().Set("Content-Type", rec.MimeType)
		w.Header().Set("Content-Disposition", "inline")
	} else if rec.DetectedKind == "svg" {
		w.Header().Set("Content-Type", "image/svg+xml")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
		w.Header().Set("Content-Disposition", "inline")
	} else {
		w.Header().Set("Content-Type", rec.MimeType)
		w.Header().Set("Content-Disposition", contentDispositionAttachment(rec.OriginalName))
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

// === Brands & Assets ===

func (s *Server) handleListBrands(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListBrands(r.Context(), u)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreateBrand(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateBrandInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateBrand(r.Context(), u, in, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleListAssets(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	items, err := s.svc.ListAssets(r.Context(), u, service.AssetFilter{
		BrandID:       q.Get("brand_id"),
		Type:          q.Get("type"),
		Status:        q.Get("status"),
		LicenseStatus: q.Get("license_status"),
		Query:         q.Get("q"),
		Limit:         queryInt(r, "limit", 50),
	})
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreateAssetDraft(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateAssetDraftInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateAssetDraft(r.Context(), u, in, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleGetAsset(w http.ResponseWriter, r *http.Request, u *model.User) {
	res, err := s.svc.GetAsset(r.Context(), u, r.PathValue("id"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCreateAssetVersion(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateAssetVersionInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateAssetVersion(r.Context(), u, r.PathValue("id"), in, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleSubmitVersion(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		ExpectedVersion int `json:"expected_version"`
	}
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.SubmitAssetVersion(r.Context(), u, r.PathValue("id"), in.ExpectedVersion, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleReviewVersion(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		service.ReviewVersionInput
		ExpectedVersion int `json:"expected_version"`
	}
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.ReviewAssetVersion(r.Context(), u, r.PathValue("id"), in.ReviewVersionInput, in.ExpectedVersion, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleActivateVersion(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		ExpectedVersion int `json:"expected_version"`
	}
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.ActivateAssetVersion(r.Context(), u, r.PathValue("id"), in.ExpectedVersion, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleWithdrawVersion(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.WithdrawVersionInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.WithdrawAssetVersion(r.Context(), u, r.PathValue("id"), in, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

// === Guidelines ===

func (s *Server) handleListGuidelines(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListGuidelines(r.Context(), u, r.URL.Query().Get("brand_id"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreateGuidelineDraft(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateGuidelineInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateGuidelineDraft(r.Context(), u, in, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handlePublishGuideline(w http.ResponseWriter, r *http.Request, u *model.User) {
	s.withIdempotency(w, r, u, r.PathValue("id"), func() (int, any, error) {
		res, err := s.svc.PublishGuideline(r.Context(), u, r.PathValue("id"), w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

// === Licenses, Font Policies, Download Grants & Alerts ===

func (s *Server) handleListLicenses(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListLicenses(r.Context(), u, r.URL.Query().Get("status"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreateLicenseDraft(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateLicenseInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateLicenseDraft(r.Context(), u, in, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleVerifyLicense(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Reason string `json:"reason"`
	}
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.VerifyLicense(r.Context(), u, r.PathValue("id"), in.Reason, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleRevokeLicense(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Reason string `json:"reason"`
	}
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		lic, affected, err := s.svc.RevokeLicense(r.Context(), u, r.PathValue("id"), in.Reason, w.Header().Get("X-Request-Id"))
		if err != nil {
			return 0, nil, err
		}
		return http.StatusOK, map[string]any{"license": lic, "affected_assets": affected, "offline_notice": service.OfflineCopyNotice}, nil
	})
}

func (s *Server) handleAssignLicenses(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.AssignAssetLicensesInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.AssignAssetLicenses(r.Context(), u, r.PathValue("id"), in, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleConfigureFontPolicy(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ConfigureFontPolicyInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.ConfigureFontUsagePolicy(r.Context(), u, r.PathValue("id"), in, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleRequestDownload(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.RequestDownloadInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.RequestInternalDownload(r.Context(), u, r.PathValue("id"), in, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handleListDownloadHistory(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListDownloadHistory(r.Context(), u, r.URL.Query().Get("asset_id"))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleListLicenseAlerts(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListLicenseAlerts(r.Context(), u)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

// === Rendition Presets & Renditions ===

func (s *Server) handleListPresets(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListRenditionPresets(r.Context(), u)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreatePreset(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreatePresetInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateRenditionPreset(r.Context(), u, in, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleListRenditions(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListRenditions(r.Context(), u, queryInt(r, "limit", 50))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handlePreviewRendition(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.RenditionRequestInput
	if _, err := decodeJSONBody(r, &in); err != nil {
		s.writeError(w, r, err)
		return
	}
	res, err := s.svc.PreviewRendition(r.Context(), u, r.PathValue("id"), in.PresetID)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCreateRendition(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.RenditionRequestInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		rend, job, deduped, err := s.svc.CreateRendition(r.Context(), u, r.PathValue("id"), in.PresetID, w.Header().Get("X-Request-Id"))
		if err != nil {
			return 0, nil, err
		}
		status := http.StatusAccepted
		if deduped || (rend != nil && rend.Status == "ready") {
			status = http.StatusOK
		}
		return status, map[string]any{"rendition": rend, "job": job, "deduplicated": deduped}, nil
	})
}

// === Collections & Share Grants ===

func (s *Server) handleListCollections(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListCollections(r.Context(), u)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleCreateCollection(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateCollectionInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateCollectionDraft(r.Context(), u, in, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleUpdateCollectionItems(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Items []service.CollectionItemInput `json:"items"`
	}
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.UpdateCollectionItems(r.Context(), u, r.PathValue("id"), in.Items, w.Header().Get("X-Request-Id"))
		return http.StatusOK, res, err
	})
}

func (s *Server) handlePreviewShare(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.SharePreviewInput
	if _, err := decodeJSONBody(r, &in); err != nil {
		s.writeError(w, r, err)
		return
	}
	res, err := s.svc.PreviewShare(r.Context(), u, r.PathValue("id"), in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCreateShare(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateShareInput
	hash, err := decodeJSONBody(r, &in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.withIdempotency(w, r, u, hash, func() (int, any, error) {
		res, err := s.svc.CreateShare(r.Context(), u, r.PathValue("id"), in, w.Header().Get("X-Request-Id"))
		return http.StatusCreated, res, err
	})
}

func (s *Server) handleListShares(w http.ResponseWriter, r *http.Request, u *model.User) {
	items, err := s.svc.ListShares(r.Context(), u)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": s.svc.NowISO()})
}

func (s *Server) handleRevokeShare(w http.ResponseWriter, r *http.Request, u *model.User) {
	reason := strings.TrimSpace(r.URL.Query().Get("reason"))
	if err := s.svc.RevokeShare(r.Context(), u, r.PathValue("id"), reason, w.Header().Get("X-Request-Id")); err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]any{"revoked": true, "offline_notice": service.OfflineCopyNotice})
}

// === Public Brand Portal ===

func (s *Server) handleGetSharedBrandCollection(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "private, no-store")

	// If navigated directly in a browser expecting HTML (and not explicitly requesting format=json), serve SPA portal UI
	accept := strings.ToLower(r.Header.Get("Accept"))
	if r.URL.Query().Get("format") != "json" && strings.Contains(accept, "text/html") && !strings.Contains(accept, "application/json") {
		s.staticHandler.ServeHTTP(w, r)
		return
	}

	token := r.PathValue("token")
	sess := strings.TrimSpace(r.Header.Get("X-Brand-Share-Session"))
	portal, err := s.svc.GetSharedBrandCollection(r.Context(), token, sess)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writeJSON(w, http.StatusOK, portal)
}

func (s *Server) handleDownloadSharedBrandAsset(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	var in service.PublicDownloadInput
	if _, err := decodeJSONBody(r, &in); err != nil {
		s.writeError(w, r, err)
		return
	}
	if in.SessionToken == "" {
		in.SessionToken = strings.TrimSpace(r.Header.Get("X-Brand-Share-Session"))
	}
	if in.RequestKey == "" {
		in.RequestKey = strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	}

	art, err := s.svc.DownloadSharedBrandAsset(r.Context(), r.PathValue("token"), in)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	if art.SessionToken != "" {
		w.Header().Set("X-Brand-Share-Session", art.SessionToken)
	}
	// Password unlock-only call returns JSON without consuming download count
	if len(art.Data) == 0 {
		s.writeJSON(w, http.StatusOK, map[string]any{
			"unlocked":      true,
			"session_token": art.SessionToken,
		})
		return
	}

	w.Header().Set("Content-Type", art.MimeType)
	w.Header().Set("Content-Disposition", contentDispositionAttachment(art.FileName))
	w.Header().Set("X-Download-Request-Key", art.RequestKey)
	w.Header().Set("X-Download-Remaining", strconv.Itoa(art.Remaining))
	if art.Reused {
		w.Header().Set("X-Download-Reused", "true")
	}
	if art.MimeType == "image/svg+xml" {
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(art.Data)
}
