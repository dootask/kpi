package httpapi

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/catalog/internal/auth"
	"github.com/dootask/catalog/internal/config"
	"github.com/dootask/catalog/internal/model"
	"github.com/dootask/catalog/internal/service"
	"github.com/dootask/catalog/internal/static"
	"github.com/google/uuid"
)

type Server struct {
	cfg     *config.Config
	auth    *auth.Authenticator
	svc     *service.Service
	static  *static.Handler
	handler http.Handler
}

func NewServer(cfg *config.Config, authenticator *auth.Authenticator, svc *service.Service) *Server {
	s := &Server{
		cfg:    cfg,
		auth:   authenticator,
		svc:    svc,
		static: static.NewHandler(cfg.StaticDir),
	}
	s.handler = s.buildRouter()
	return s
}

func (s *Server) Handler() http.Handler {
	return s.handler
}

func (s *Server) buildRouter() http.Handler {
	mux := http.NewServeMux()

	// Health (unauthenticated)
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "version": s.cfg.Version})
	})

	// Public product projection endpoints (C7: no Referer leakage, no public cache, neutral 404)
	mux.HandleFunc("GET /api/public/products/{token}", s.handleGetSharedProductJSON)
	mux.HandleFunc("GET /public/products/{token}/media/{mediaId}", s.handleGetSharedProductMedia)
	mux.HandleFunc("GET /public/products/{token}", s.handleGetSharedProduct)

	// Authenticated API endpoints
	mux.HandleFunc("GET /api/me", s.requireAuth(s.handleGetMe))
	mux.HandleFunc("GET /api/dashboard", s.requireAuth(s.handleGetDashboard))
	mux.HandleFunc("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))
	mux.HandleFunc("GET /api/gaps", s.requireAuth(s.handleListGaps))
	mux.HandleFunc("GET /api/duplicates", s.requireAuth(s.handleListDuplicates))

	// Categories & Attributes
	mux.HandleFunc("GET /api/categories", s.requireAuth(s.handleListCategories))
	mux.HandleFunc("POST /api/categories", s.requireAuth(s.handleCreateCategory))
	mux.HandleFunc("GET /api/categories/{id}/attributes", s.requireAuth(s.handleListCategoryAttributes))
	mux.HandleFunc("PUT /api/categories/{id}/attributes", s.requireAuth(s.handleConfigureCategoryAttributes))
	mux.HandleFunc("GET /api/attributes", s.requireAuth(s.handleListAttributes))
	mux.HandleFunc("POST /api/attributes", s.requireAuth(s.handleCreateAttribute))

	// Products, SKUs, Variants, Locales, Media
	mux.HandleFunc("GET /api/products", s.requireAuth(s.handleListProducts))
	mux.HandleFunc("POST /api/products", s.requireAuth(s.handleCreateProductDraft))
	mux.HandleFunc("GET /api/products/{id}", s.requireAuth(s.handleGetProduct))
	mux.HandleFunc("PATCH /api/products/{id}", s.requireAuth(s.handleUpdateProductDraft))
	mux.HandleFunc("POST /api/products/{id}/variants/preview", s.requireAuth(s.handlePreviewVariants))
	mux.HandleFunc("POST /api/products/{id}/variants", s.requireAuth(s.handleCommitVariants))
	mux.HandleFunc("POST /api/products/{id}/skus", s.requireAuth(s.handleCreateSKU))
	mux.HandleFunc("PUT /api/products/{id}/locales/{locale}", s.requireAuth(s.handleSaveLocale))
	mux.HandleFunc("PUT /api/products/{id}/media", s.requireAuth(s.handleAssignMedia))
	mux.HandleFunc("POST /api/products/{id}/validate", s.requireAuth(s.handleValidateProduct))
	mux.HandleFunc("POST /api/products/{id}/submit", s.requireAuth(s.handleSubmitRevision))
	mux.HandleFunc("GET /api/products/{id}/revisions", s.requireAuth(s.handleListRevisions))
	mux.HandleFunc("POST /api/products/{id}/archive", s.requireAuth(s.handleArchiveProduct))
	mux.HandleFunc("POST /api/products/{id}/tasks", s.requireAuth(s.handleLinkProductTask))

	// Revisions & Shares
	mux.HandleFunc("POST /api/product-revisions/{id}/review", s.requireAuth(s.handleReviewRevision))
	mux.HandleFunc("POST /api/product-revisions/{id}/publish", s.requireAuth(s.handlePublishRevision))
	mux.HandleFunc("POST /api/product-revisions/{id}/shares", s.requireAuth(s.handleCreateShare))
	mux.HandleFunc("GET /api/product-shares", s.requireAuth(s.handleListShares))
	mux.HandleFunc("DELETE /api/product-shares/{id}", s.requireAuth(s.handleRevokeShare))

	// Channel Rules & Exports & Receipts
	mux.HandleFunc("GET /api/channel-rules", s.requireAuth(s.handleListChannelRules))
	mux.HandleFunc("POST /api/channel-rules", s.requireAuth(s.handleCreateChannelRuleDraft))
	mux.HandleFunc("POST /api/channel-rules/{id}/publish", s.requireAuth(s.handlePublishChannelRule))
	mux.HandleFunc("POST /api/channel-exports/preview", s.requireAuth(s.handlePreviewChannelExport))
	mux.HandleFunc("POST /api/channel-exports", s.requireAuth(s.handleCreateChannelExport))
	mux.HandleFunc("GET /api/channel-exports", s.requireAuth(s.handleListChannelExports))
	mux.HandleFunc("GET /api/channel-exports/{id}", s.requireAuth(s.handleGetChannelExport))
	mux.HandleFunc("POST /api/channel-exports/{id}/receipts", s.requireAuth(s.handleRecordReceipt))

	// Common C5 endpoints: Imports, Exports, Jobs, Files, Audit, Settings, Templates, Drafts
	mux.HandleFunc("POST /api/imports/preview", s.requireAuth(s.handlePreviewImport))
	mux.HandleFunc("POST /api/imports/{id}/commit", s.requireAuth(s.handleCommitImport))
	mux.HandleFunc("GET /api/imports/{id}", s.requireAuth(s.handleGetImport))
	mux.HandleFunc("POST /api/exports", s.requireAuth(s.handleCreateChannelExport))
	mux.HandleFunc("GET /api/jobs/{id}", s.requireAuth(s.handleGetJob))
	mux.HandleFunc("POST /api/files", s.requireAuth(s.handleUploadFile))
	mux.HandleFunc("GET /api/files/{id}/download", s.requireAuth(s.handleDownloadFile))
	mux.HandleFunc("GET /api/audit-events", s.requireAuth(s.handleListAuditEvents))
	mux.HandleFunc("GET /api/settings", s.requireAuth(s.handleGetSettings))
	mux.HandleFunc("PUT /api/settings", s.requireAuth(s.handleUpdateSettings))
	mux.HandleFunc("GET /api/templates", s.requireAuth(s.handleListTemplates))
	mux.HandleFunc("POST /api/templates", s.requireAuth(s.handleCreateTemplate))
	mux.HandleFunc("POST /api/templates/{id}/versions", s.requireAuth(s.handleCreateTemplateVersion))
	mux.HandleFunc("DELETE /api/drafts/{kind}/{id}", s.requireAuth(s.handleDeleteDraft))

	// Static SPA fallback
	mux.Handle("/", s.static)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Strip /apps/catalog prefix if accessed directly without nginx strip
		if strings.HasPrefix(r.URL.Path, "/apps/catalog/") {
			r2 := r.Clone(r.Context())
			r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/catalog")
			mux.ServeHTTP(w, r2)
			return
		}
		if r.URL.Path == "/apps/catalog" {
			r2 := r.Clone(r.Context())
			r2.URL.Path = "/"
			mux.ServeHTTP(w, r2)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func requestID(r *http.Request) string {
	if id := strings.TrimSpace(r.Header.Get("X-Request-Id")); id != "" {
		return id
	}
	return "req_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, reqID string, err error) {
	var appErr *service.AppError
	if errors.As(err, &appErr) {
		resp := map[string]any{
			"request_id": reqID,
			"code":       appErr.Code,
			"message":    appErr.Message,
		}
		if len(appErr.FieldErrors) > 0 {
			resp["field_errors"] = appErr.FieldErrors
		}
		if appErr.Details != nil {
			resp["details"] = appErr.Details
		}
		writeJSON(w, appErr.Status, resp)
		return
	}
	writeJSON(w, http.StatusInternalServerError, map[string]any{
		"request_id": reqID,
		"code":       "internal_error",
		"message":    err.Error(),
	})
}

func (s *Server) requireAuth(next func(w http.ResponseWriter, r *http.Request, u *model.User, reqID string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		reqID := requestID(r)
		w.Header().Set("X-Request-Id", reqID)
		u := s.auth.ResolveRequestUser(r)
		if u == nil {
			writeError(w, reqID, service.NewError(http.StatusUnauthorized, "unauthorized", "Valid workspace Bearer application token required"))
			return
		}
		next(w, r, u, reqID)
	}
}

func readBodyAndHash(r *http.Request, maxBytes int64) ([]byte, string, error) {
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBytes))
	if err != nil {
		return nil, "", err
	}
	sum := sha256.Sum256(body)
	return body, hex.EncodeToString(sum[:]), nil
}

func (s *Server) withIdempotency(w http.ResponseWriter, r *http.Request, scope string, reqID string, run func(body []byte) (int, any, error)) {
	raw, reqHash, err := readBodyAndHash(r, 12*1024*1024)
	if err != nil {
		writeError(w, reqID, service.NewError(http.StatusBadRequest, "read_body_failed", "Failed to read request body"))
		return
	}
	idemKey := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if idemKey != "" {
		found, st, savedBody, iErr := s.svc.CheckIdempotency(idemKey, scope, reqHash)
		if iErr != nil {
			writeError(w, reqID, iErr)
			return
		}
		if found {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Idempotent-Replay", "true")
			w.WriteHeader(st)
			_, _ = w.Write([]byte(savedBody))
			return
		}
	}
	status, payload, runErr := run(raw)
	if runErr != nil {
		writeError(w, reqID, runErr)
		return
	}
	respBytes, _ := json.Marshal(payload)
	if idemKey != "" {
		s.svc.SaveIdempotency(idemKey, scope, reqHash, status, string(respBytes))
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write(respBytes)
}

// ---------- Handlers ----------

func (s *Server) handleGetMe(w http.ResponseWriter, r *http.Request, u *model.User, _ string) {
	writeJSON(w, http.StatusOK, map[string]any{
		"user":           u,
		"default_locale": s.cfg.DefaultLocale,
		"version":        s.cfg.Version,
	})
}

func (s *Server) handleGetDashboard(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	d, err := s.svc.GetDashboard(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, d)
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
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

	resp, err := s.svc.UnifiedSearch(u, term, limit, offset, isEN)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleListGaps(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListGaps(u, r.URL.Query().Get("channel_code"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleListDuplicates(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListDuplicates(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleListCategories(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListCategories(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateCategory(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	s.withIdempotency(w, r, "create_category", reqID, func(raw []byte) (int, any, error) {
		var in service.CreateCategoryInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		}
		c, err := s.svc.CreateCategory(u, in, reqID)
		return http.StatusCreated, c, err
	})
}

func (s *Server) handleListCategoryAttributes(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListCategoryAttributes(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleConfigureCategoryAttributes(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	catID := r.PathValue("id")
	s.withIdempotency(w, r, "config_cat_attrs:"+catID, reqID, func(raw []byte) (int, any, error) {
		var body struct {
			Items []service.CategoryAttrInput `json:"items"`
		}
		if err := json.Unmarshal(raw, &body); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		items, err := s.svc.ConfigureCategoryAttributes(u, catID, body.Items, reqID)
		return http.StatusOK, map[string]any{"items": items}, err
	})
}

func (s *Server) handleListAttributes(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListAttributes(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateAttribute(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	s.withIdempotency(w, r, "create_attribute", reqID, func(raw []byte) (int, any, error) {
		var in service.CreateAttributeInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		a, err := s.svc.CreateAttribute(u, in, reqID)
		return http.StatusCreated, a, err
	})
}

func (s *Server) handleListProducts(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	items, err := s.svc.ListProducts(u, service.ProductListFilter{
		CategoryID:  q.Get("category_id"),
		Status:      q.Get("status"),
		Locale:      q.Get("locale"),
		MissingOnly: q.Get("missing_only") == "true" || q.Get("missing_only") == "1",
		Query:       q.Get("q"),
		Limit:       limit,
		Cursor:      q.Get("cursor"),
	})
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items":       items,
		"next_cursor": "",
		"as_of":       time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleCreateProductDraft(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	s.withIdempotency(w, r, "create_product", reqID, func(raw []byte) (int, any, error) {
		var in service.CreateProductInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		p, err := s.svc.CreateProductDraft(u, in, reqID)
		return http.StatusCreated, p, err
	})
}

func (s *Server) handleGetProduct(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	detail, err := s.svc.GetProductDetail(u, r.PathValue("id"), r.URL.Query().Get("preview_locale"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (s *Server) handleUpdateProductDraft(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	pid := r.PathValue("id")
	s.withIdempotency(w, r, "update_product:"+pid, reqID, func(raw []byte) (int, any, error) {
		var in service.UpdateProductInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		detail, err := s.svc.UpdateProductDraft(u, pid, in, reqID)
		return http.StatusOK, detail, err
	})
}

func (s *Server) handlePreviewVariants(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.VariantSpecInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, reqID, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON"))
		return
	}
	res, err := s.svc.PreviewProductVariants(u, r.PathValue("id"), in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCommitVariants(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	pid := r.PathValue("id")
	s.withIdempotency(w, r, "commit_variants:"+pid, reqID, func(raw []byte) (int, any, error) {
		var in service.VariantSpecInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		skus, err := s.svc.CommitProductVariants(u, pid, in, reqID)
		return http.StatusCreated, map[string]any{"items": skus}, err
	})
}

func (s *Server) handleCreateSKU(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	pid := r.PathValue("id")
	s.withIdempotency(w, r, "create_sku:"+pid, reqID, func(raw []byte) (int, any, error) {
		var in service.CreateSKUInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		sk, err := s.svc.CreateSingleSKU(u, pid, in, reqID)
		return http.StatusCreated, sk, err
	})
}

func (s *Server) handleSaveLocale(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	pid := r.PathValue("id")
	loc := r.PathValue("locale")
	s.withIdempotency(w, r, "save_locale:"+pid+":"+loc, reqID, func(raw []byte) (int, any, error) {
		var in service.SaveLocaleInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		pl, err := s.svc.SaveProductLocaleDraft(u, pid, loc, in, reqID)
		return http.StatusOK, pl, err
	})
}

func (s *Server) handleAssignMedia(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	pid := r.PathValue("id")
	s.withIdempotency(w, r, "assign_media:"+pid, reqID, func(raw []byte) (int, any, error) {
		var body struct {
			Items   []service.AssignMediaItem `json:"items"`
			Replace bool                      `json:"replace"`
		}
		if err := json.Unmarshal(raw, &body); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		items, err := s.svc.AssignProductMedia(u, pid, body.Items, body.Replace, reqID)
		return http.StatusOK, map[string]any{"items": items}, err
	})
}

func (s *Server) handleValidateProduct(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.ValidateProductInput
	_ = json.NewDecoder(r.Body).Decode(&in)
	res, err := s.svc.ValidateProduct(u, r.PathValue("id"), in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleSubmitRevision(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	pid := r.PathValue("id")
	s.withIdempotency(w, r, "submit_rev:"+pid, reqID, func(raw []byte) (int, any, error) {
		var body struct {
			Note string `json:"note"`
		}
		_ = json.Unmarshal(raw, &body)
		rev, err := s.svc.SubmitProductRevision(u, pid, body.Note, reqID)
		return http.StatusCreated, rev, err
	})
}

func (s *Server) handleListRevisions(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListProductRevisions(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleReviewRevision(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	rid := r.PathValue("id")
	s.withIdempotency(w, r, "review_rev:"+rid, reqID, func(raw []byte) (int, any, error) {
		var in service.ReviewRevisionInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		rev, err := s.svc.ReviewProductRevision(u, rid, in, reqID)
		return http.StatusOK, rev, err
	})
}

func (s *Server) handlePublishRevision(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	rid := r.PathValue("id")
	s.withIdempotency(w, r, "publish_rev:"+rid, reqID, func(raw []byte) (int, any, error) {
		var body struct {
			ExpectedVersion int `json:"expected_version"`
		}
		_ = json.Unmarshal(raw, &body)
		rev, err := s.svc.PublishProductRevision(u, rid, body.ExpectedVersion, reqID)
		return http.StatusOK, rev, err
	})
}

func (s *Server) handleArchiveProduct(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	pid := r.PathValue("id")
	s.withIdempotency(w, r, "archive_prod:"+pid, reqID, func(raw []byte) (int, any, error) {
		var body struct {
			Reason string `json:"reason"`
		}
		_ = json.Unmarshal(raw, &body)
		p, err := s.svc.ArchiveProduct(u, pid, body.Reason, reqID)
		return http.StatusOK, p, err
	})
}

func (s *Server) handleLinkProductTask(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		TaskID   int64  `json:"task_id"`
		TaskName string `json:"task_name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, reqID, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON"))
		return
	}
	tl, err := s.svc.LinkTask(u, "product", r.PathValue("id"), body.TaskID, body.TaskName, reqID)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusCreated, tl)
}

func (s *Server) handleListChannelRules(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListChannelRules(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateChannelRuleDraft(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	s.withIdempotency(w, r, "create_channel_rule", reqID, func(raw []byte) (int, any, error) {
		var in service.CreateChannelRuleInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		rv, err := s.svc.CreateChannelRuleDraft(u, in, reqID)
		return http.StatusCreated, rv, err
	})
}

func (s *Server) handlePublishChannelRule(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	rid := r.PathValue("id")
	rv, err := s.svc.PublishChannelRule(u, rid, reqID)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, rv)
}

func (s *Server) handlePreviewChannelExport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.ExportRequestInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, reqID, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON"))
		return
	}
	res, err := s.svc.PreviewChannelExport(u, in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCreateChannelExport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	idemKey := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	s.withIdempotency(w, r, "create_channel_export", reqID, func(raw []byte) (int, any, error) {
		var in service.ExportRequestInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		exp, err := s.svc.CreateChannelExport(u, in, idemKey, reqID)
		return http.StatusCreated, exp, err
	})
}

func (s *Server) handleListChannelExports(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListChannelExports(u, r.URL.Query().Get("product_id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleGetChannelExport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	exp, err := s.svc.GetChannelExport(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, exp)
}

func (s *Server) handleRecordReceipt(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	eid := r.PathValue("id")
	s.withIdempotency(w, r, "record_receipt:"+eid, reqID, func(raw []byte) (int, any, error) {
		var in service.RecordReceiptInput
		if err := json.Unmarshal(raw, &in); err != nil {
			return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
		}
		rc, err := s.svc.RecordChannelReceipt(u, eid, in, reqID)
		return http.StatusCreated, rc, err
	})
}

func (s *Server) handleListShares(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListProductShares(u, r.URL.Query().Get("product_id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateShare(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	rid := r.PathValue("id")
	s.withIdempotency(w, r, "create_share:"+rid, reqID, func(raw []byte) (int, any, error) {
		var in service.CreateShareInput
		if len(raw) > 0 {
			if err := json.Unmarshal(raw, &in); err != nil {
				return 0, nil, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON")
			}
		}
		sh, err := s.svc.CreateProductShare(u, rid, in, reqID)
		return http.StatusCreated, sh, err
	})
}

func (s *Server) handleRevokeShare(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	if err := s.svc.RevokeProductShare(u, r.PathValue("id"), reqID); err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"revoked": true})
}

func (s *Server) handleGetSharedProduct(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	accept := r.Header.Get("Accept")
	if strings.Contains(accept, "application/json") || r.URL.Query().Get("format") == "json" {
		s.handleGetSharedProductJSON(w, r)
		return
	}
	// Serve SPA index.html so browser renders the PublicProductPage cleanly
	r2 := r.Clone(r.Context())
	r2.URL.Path = "/"
	s.static.ServeHTTP(w, r2)
}

func (s *Server) handleGetSharedProductJSON(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	reqID := requestID(r)
	view, err := s.svc.GetSharedProduct(r.PathValue("token"), r.URL.Query().Get("lang"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, view)
}

func (s *Server) handleGetSharedProductMedia(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	reqID := requestID(r)
	fpath, meta, err := s.svc.GetSharedProductMedia(r.PathValue("token"), r.PathValue("mediaId"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	f, err := os.Open(fpath)
	if err != nil {
		writeError(w, reqID, service.NewError(http.StatusNotFound, "not_found", "Media not found"))
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", meta.MimeType)
	w.Header().Set("Content-Disposition", `inline; filename="`+meta.OrigName+`"`)
	_, _ = io.Copy(w, f)
}

func (s *Server) handlePreviewImport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.ImportPreviewInput
	if err := json.NewDecoder(io.LimitReader(r.Body, 12*1024*1024)).Decode(&in); err != nil {
		writeError(w, reqID, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON"))
		return
	}
	run, err := s.svc.PreviewImport(u, in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleCommitImport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	iid := r.PathValue("id")
	s.withIdempotency(w, r, "commit_import:"+iid, reqID, func(_ []byte) (int, any, error) {
		run, err := s.svc.CommitImport(u, iid, reqID)
		return http.StatusOK, run, err
	})
}

func (s *Server) handleGetImport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	run, err := s.svc.GetImport(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleGetJob(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	job, err := s.svc.GetJob(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func (s *Server) handleUploadFile(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	ct := r.Header.Get("Content-Type")
	var origName string
	var data []byte
	var err error

	if strings.HasPrefix(ct, "multipart/form-data") {
		if err := r.ParseMultipartForm(s.cfg.MaxUploadBytes + 1024*1024); err != nil {
			writeError(w, reqID, service.NewError(http.StatusBadRequest, "invalid_multipart", err.Error()))
			return
		}
		file, header, fErr := r.FormFile("file")
		if fErr != nil {
			writeError(w, reqID, service.NewError(http.StatusBadRequest, "missing_file", "Form field 'file' is required"))
			return
		}
		defer file.Close()
		origName = header.Filename
		data, err = io.ReadAll(io.LimitReader(file, s.cfg.MaxUploadBytes+1))
	} else {
		var body struct {
			Filename   string `json:"filename"`
			ContentB64 string `json:"content_base64"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, s.cfg.MaxUploadBytes*2)).Decode(&body); err != nil {
			writeError(w, reqID, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON upload payload"))
			return
		}
		origName = body.Filename
		data, err = base64.StdEncoding.DecodeString(body.ContentB64)
	}
	if err != nil {
		writeError(w, reqID, service.NewError(http.StatusBadRequest, "read_failed", err.Error()))
		return
	}
	fm, err := s.svc.UploadFile(u, origName, data, reqID)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusCreated, fm)
}

func (s *Server) handleDownloadFile(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	fpath, meta, err := s.svc.GetFileForDownload(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	f, err := os.Open(fpath)
	if err != nil {
		writeError(w, reqID, service.NewError(http.StatusNotFound, "not_found", "File not found"))
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", meta.MimeType)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	disp := "attachment"
	if strings.HasPrefix(meta.MimeType, "image/") && r.URL.Query().Get("download") != "1" {
		disp = "inline"
	}
	w.Header().Set("Content-Disposition", disp+`; filename="`+meta.OrigName+`"`)
	_, _ = io.Copy(w, f)
}

func (s *Server) handleListAuditEvents(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := s.svc.ListAuditEvents(u, r.URL.Query().Get("entity_type"), r.URL.Query().Get("entity_id"), limit)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	res, err := s.svc.GetSettings(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, reqID, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON"))
		return
	}
	res, err := s.svc.UpdateSettings(u, body, reqID)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListTemplates(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListTemplates(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		Code   string         `json:"code"`
		Name   string         `json:"name"`
		Kind   string         `json:"kind"`
		Schema map[string]any `json:"schema"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, reqID, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON"))
		return
	}
	t, err := s.svc.CreateTemplate(u, body.Code, body.Name, body.Kind, body.Schema, reqID)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusCreated, t)
}

func (s *Server) handleCreateTemplateVersion(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		Schema map[string]any `json:"schema"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, reqID, service.NewError(http.StatusBadRequest, "invalid_json", "Invalid JSON"))
		return
	}
	tv, err := s.svc.CreateTemplateVersion(u, r.PathValue("id"), body.Schema, reqID)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusCreated, tv)
}

func (s *Server) handleDeleteDraft(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	if err := s.svc.DeleteDraft(u, r.PathValue("kind"), r.PathValue("id"), reqID); err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
