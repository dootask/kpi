package httpapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/dootask/bookmarks/internal/auth"
	"github.com/dootask/bookmarks/internal/config"
	"github.com/dootask/bookmarks/internal/db"
	"github.com/dootask/bookmarks/internal/healthcheck"
	"github.com/dootask/bookmarks/internal/meta"
	"github.com/dootask/bookmarks/internal/model"
	"github.com/dootask/bookmarks/internal/netguard"
	"github.com/dootask/bookmarks/internal/portability"
	"github.com/dootask/bookmarks/internal/repo"
	"github.com/dootask/bookmarks/internal/static"
)

const (
	maxJSONBodyBytes   = 1 * 1024 * 1024 // 1 MiB
	maxImportBodyBytes = 6 * 1024 * 1024 // 6 MiB for large browser HTML exports
)

type Server struct {
	appCtx   context.Context
	cfg      *config.Config
	database *sql.DB
	auth     *auth.Authenticator
	repo     *repo.Repository
	meta     *meta.Fetcher
	checker  *healthcheck.Checker
	static   *static.Handler
	mux      *http.ServeMux
}

func NewServer(
	appCtx context.Context,
	cfg *config.Config,
	database *sql.DB,
	authenticator *auth.Authenticator,
	repository *repo.Repository,
	metaFetcher *meta.Fetcher,
	checker *healthcheck.Checker,
	staticHandler *static.Handler,
) *Server {
	if appCtx == nil {
		appCtx = context.Background()
	}
	s := &Server{
		appCtx:   appCtx,
		cfg:      cfg,
		database: database,
		auth:     authenticator,
		repo:     repository,
		meta:     metaFetcher,
		checker:  checker,
		static:   staticHandler,
		mux:      http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rawPath := r.URL.RawPath
		if rawPath == "" {
			rawPath = r.URL.Path
		}
		if static.HasPathTraversal(rawPath) {
			http.Error(w, "Bad Request", http.StatusBadRequest)
			return
		}
		// Allow direct /apps/bookmarks/api/... calls in dev as well as nginx-stripped /api/...
		if strings.HasPrefix(r.URL.Path, static.BasePath+"/api/") || r.URL.Path == static.BasePath+"/api" {
			r2 := r.Clone(r.Context())
			r2.URL.Path = strings.TrimPrefix(r.URL.Path, static.BasePath)
			s.mux.ServeHTTP(w, r2)
			return
		}
		s.mux.ServeHTTP(w, r)
	})
}

func (s *Server) registerRoutes() {
	// Public health check & public collection share endpoints (no auth required)
	s.mux.HandleFunc("GET /api/health", s.handleHealth)
	s.mux.HandleFunc("GET /api/public/collections/{token}", s.handleGetPublicCollection)
	s.mux.HandleFunc("POST /api/public/collections/{token}/click/{bookmarkId}", s.handlePublicCollectionClick)

	// Authenticated API routes
	s.mux.HandleFunc("GET /api/me", s.requireAuth(s.handleMe))
	s.mux.HandleFunc("GET /api/departments", s.requireAuth(s.handleListDepartments))

	s.mux.HandleFunc("GET /api/folders", s.requireAuth(s.handleListFolders))
	s.mux.HandleFunc("POST /api/folders", s.requireAuth(s.handleCreateFolder))
	s.mux.HandleFunc("PUT /api/folders/{id}", s.requireAuth(s.handleUpdateFolder))
	s.mux.HandleFunc("DELETE /api/folders/{id}", s.requireAuth(s.handleDeleteFolder))

	s.mux.HandleFunc("GET /api/tags", s.requireAuth(s.handleListTags))
	s.mux.HandleFunc("POST /api/tags", s.requireAuth(s.handleCreateTag))
	s.mux.HandleFunc("DELETE /api/tags/{id}", s.requireAuth(s.handleDeleteTag))

	s.mux.HandleFunc("GET /api/bookmarks", s.requireAuth(s.handleListBookmarks))
	s.mux.HandleFunc("POST /api/bookmarks", s.requireAuth(s.handleCreateBookmark))
	s.mux.HandleFunc("POST /api/bookmarks/import/preview", s.requireAuth(s.handleImportPreview))
	s.mux.HandleFunc("POST /api/bookmarks/import", s.requireAuth(s.handleImportCommit))
	s.mux.HandleFunc("GET /api/bookmarks/export", s.requireAuth(s.handleExportBookmarks))
	s.mux.HandleFunc("POST /api/bookmarks/batch", s.requireAuth(s.handleBatchBookmarks))
	s.mux.HandleFunc("POST /api/bookmarks/broken/cleanup", s.requireAuth(s.handleCleanupBroken))
	s.mux.HandleFunc("GET /api/bookmarks/duplicates/check", s.requireAuth(s.handleCheckDuplicateURL))
	s.mux.HandleFunc("GET /api/bookmarks/duplicates", s.requireAuth(s.handleListDuplicates))
	s.mux.HandleFunc("POST /api/bookmarks/duplicates/merge", s.requireAuth(s.handleMergeDuplicates))
	s.mux.HandleFunc("GET /api/bookmarks/{id}", s.requireAuth(s.handleGetBookmark))
	s.mux.HandleFunc("PUT /api/bookmarks/{id}", s.requireAuth(s.handleUpdateBookmark))
	s.mux.HandleFunc("DELETE /api/bookmarks/{id}", s.requireAuth(s.handleDeleteBookmark))
	s.mux.HandleFunc("POST /api/bookmarks/{id}/click", s.requireAuth(s.handleClickBookmark))
	s.mux.HandleFunc("POST /api/bookmarks/{id}/pin", s.requireAuth(s.handleTogglePin))
	s.mux.HandleFunc("POST /api/bookmarks/{id}/archive", s.requireAuth(s.handleToggleArchive))
	s.mux.HandleFunc("POST /api/bookmarks/{id}/check", s.requireAuth(s.handleCheckSingleBookmark))

	s.mux.HandleFunc("GET /api/collections", s.requireAuth(s.handleListCollections))
	s.mux.HandleFunc("POST /api/collections", s.requireAuth(s.handleCreateCollection))
	s.mux.HandleFunc("GET /api/collections/{id}", s.requireAuth(s.handleGetCollection))
	s.mux.HandleFunc("PUT /api/collections/{id}", s.requireAuth(s.handleUpdateCollection))
	s.mux.HandleFunc("DELETE /api/collections/{id}", s.requireAuth(s.handleDeleteCollection))
	s.mux.HandleFunc("POST /api/collections/{id}/share", s.requireAuth(s.handleShareCollection))

	s.mux.HandleFunc("POST /api/meta/fetch", s.requireAuth(s.handleFetchMeta))
	s.mux.HandleFunc("GET /api/meta/fetch", s.requireAuth(s.handleFetchMeta))

	s.mux.HandleFunc("GET /api/health-check/status", s.requireAuth(s.handleHealthCheckStatus))
	s.mux.HandleFunc("POST /api/health-check/run", s.requireAuth(s.handleTriggerHealthCheck))

	s.mux.HandleFunc("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))

	// Reject unknown /api/* with JSON 404
	s.mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "API endpoint not found")
	})

	// Static SPA fallback
	s.mux.Handle("/", s.static)
}

func (s *Server) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := s.auth.ResolveRequestUser(r)
		if user == nil {
			writeError(w, http.StatusUnauthorized, "Authentication required")
			return
		}
		next(w, r.WithContext(auth.WithUser(r.Context(), user)))
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func decodeJSON(r *http.Request, dst any) error {
	return decodeJSONLimit(r, dst, maxJSONBodyBytes)
}

func decodeJSONLimit(r *http.Request, dst any, limit int64) error {
	defer r.Body.Close()
	limited := io.LimitReader(r.Body, limit)
	dec := json.NewDecoder(limited)
	if err := dec.Decode(dst); err != nil {
		return err
	}
	return nil
}

func mapRepoError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, repo.ErrNotFound):
		writeError(w, http.StatusNotFound, "Resource not found")
	case errors.Is(err, repo.ErrForbidden):
		writeError(w, http.StatusForbidden, "Permission denied")
	case errors.Is(err, repo.ErrInvalid):
		writeError(w, http.StatusBadRequest, "Invalid request parameters")
	default:
		writeError(w, http.StatusInternalServerError, "Internal server error")
	}
}

// -------------------------------------------------------------------------
// Handlers
// -------------------------------------------------------------------------

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"wal":     db.CheckWAL(s.database),
		"version": s.cfg.Version,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	stats, err := s.repo.ComputeStats(user)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user":  user,
		"stats": stats,
	})
}

func (s *Server) handleListDepartments(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	depts := s.auth.FetchDepartments(user.Token, user)
	writeJSON(w, http.StatusOK, map[string]any{
		"departments": depts,
	})
}

func (s *Server) handleListFolders(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	folders, err := s.repo.ListFolders(user)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"folders": folders})
}

func (s *Server) handleCreateFolder(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in repo.CreateFolderInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	folder, err := s.repo.CreateFolder(user, in)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"folder": folder})
}

func (s *Server) handleUpdateFolder(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	var in repo.CreateFolderInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	folder, err := s.repo.UpdateFolder(user, id, in)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"folder": folder})
}

func (s *Server) handleDeleteFolder(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	if err := s.repo.DeleteFolder(user, id); err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleListTags(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	tags, err := s.repo.ListTags(user)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tags": tags})
}

func (s *Server) handleCreateTag(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name  string `json:"name"`
		Color string `json:"color"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	tag, err := s.repo.EnsureTag(in.Name, in.Color)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"tag": tag})
}

func (s *Server) handleDeleteTag(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if err := s.repo.DeleteTag(user, r.PathValue("id")); err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleListBookmarks(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	filter := repo.BookmarkFilter{
		Query:      q.Get("q"),
		FolderID:   q.Get("folder_id"),
		Tag:        q.Get("tag"),
		Visibility: q.Get("visibility"),
		Health:     q.Get("health"),
		Pinned:     q.Get("pinned"),
		Archived:   q.Get("archived"),
		Sort:       q.Get("sort"),
	}
	list, stats, err := s.repo.ListBookmarks(user, filter)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"bookmarks": list,
		"stats":     stats,
	})
}

func (s *Server) handleCreateBookmark(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in repo.CreateBookmarkInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	b, err := s.repo.CreateBookmark(user, in)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"bookmark": b})
}

func (s *Server) handleGetBookmark(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	b, err := s.repo.GetBookmark(user, r.PathValue("id"))
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmark": b})
}

func (s *Server) handleUpdateBookmark(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in repo.CreateBookmarkInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	b, err := s.repo.UpdateBookmark(user, r.PathValue("id"), in)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmark": b})
}

func (s *Server) handleDeleteBookmark(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if err := s.repo.DeleteBookmark(user, r.PathValue("id")); err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleClickBookmark(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	count, err := s.repo.RecordClick(user, r.PathValue("id"))
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"click_count": count})
}

func (s *Server) handleTogglePin(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	b, err := s.repo.TogglePin(user, r.PathValue("id"))
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmark": b})
}

func (s *Server) handleToggleArchive(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	b, err := s.repo.ToggleArchive(user, r.PathValue("id"))
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmark": b})
}

func (s *Server) handleCheckSingleBookmark(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	b, err := s.checker.CheckSingle(r.Context(), user, r.PathValue("id"))
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmark": b})
}

func (s *Server) handleFetchMeta(w http.ResponseWriter, r *http.Request) {
	var targetURL string
	if r.Method == http.MethodGet {
		targetURL = strings.TrimSpace(r.URL.Query().Get("url"))
	} else {
		var in struct {
			URL string `json:"url"`
		}
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "Invalid JSON payload")
			return
		}
		targetURL = strings.TrimSpace(in.URL)
	}
	if targetURL == "" {
		writeError(w, http.StatusBadRequest, "URL is required")
		return
	}

	result, err := s.meta.Fetch(r.Context(), targetURL)
	if err != nil {
		switch {
		case errors.Is(err, netguard.ErrInvalidURL),
			errors.Is(err, netguard.ErrUnsupportedScheme),
			errors.Is(err, netguard.ErrBlockedHost),
			errors.Is(err, netguard.ErrBlockedIP):
			writeError(w, http.StatusBadRequest, err.Error())
		default:
			writeError(w, http.StatusBadGateway, "Unable to fetch URL metadata: "+err.Error())
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"meta": result})
}

func (s *Server) handleHealthCheckStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.repo.GetHealthStatus(s.checker.IsRunning(), s.checker.IntervalMinutes())
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleTriggerHealthCheck(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.IsAdmin {
		writeError(w, http.StatusForbidden, "Administrator permission required")
		return
	}
	runID, started := s.checker.RunAsync(s.appCtx, "manual")
	st, _ := s.repo.GetHealthStatus(true, s.checker.IntervalMinutes())
	status := http.StatusAccepted
	if !started {
		status = http.StatusOK
	}
	writeJSON(w, status, map[string]any{
		"started": started,
		"run_id":  runID,
		"status":  st,
	})
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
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

	isEN := strings.HasPrefix(strings.ToLower(r.Header.Get("Accept-Language")), "en")

	resp := model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	matches, _, err := s.repo.ListBookmarks(user, repo.BookmarkFilter{
		Query:    term,
		Archived: "false",
		Sort:     "pinned_recent",
	})
	if err != nil {
		mapRepoError(w, err)
		return
	}

	if offset >= len(matches) {
		writeJSON(w, http.StatusOK, resp)
		return
	}
	end := offset + limit
	if end < len(matches) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(matches)
	}

	for _, b := range matches[offset:end] {
		tags := make([]model.UnifiedSearchTag, 0, 3)
		if b.FolderName != "" {
			tags = append(tags, model.UnifiedSearchTag{Name: b.FolderName, Tone: "info"})
		}
		if b.IsPinned && len(tags) < 3 {
			label := "置顶"
			if isEN {
				label = "Pinned"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: label, Tone: "success"})
		}
		if b.HealthStatus == model.HealthBroken && len(tags) < 3 {
			label := "失效"
			if isEN {
				label = "Broken"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: label, Tone: "danger"})
		}
		desc := b.Description
		if desc == "" {
			desc = formatHost(b.URL)
		}
		resp.Entries = append(resp.Entries, model.UnifiedSearchEntry{
			ID:       b.ID,
			Title:    b.Title,
			Desc:     desc,
			Activity: b.UpdatedAt,
			Icon:     b.Favicon,
			Tags:     tags,
			Open: &model.UnifiedSearchOpen{
				Key:   "home",
				Query: map[string]any{"bookmark_id": b.ID},
			},
		})
	}
	writeJSON(w, http.StatusOK, resp)
}

func formatHost(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return raw
	}
	return u.Host
}

// -------------------------------------------------------------------------
// Import / Export Handlers
// -------------------------------------------------------------------------

func (s *Server) handleImportPreview(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in struct {
		Format  string `json:"format"`
		Content string `json:"content"`
	}
	if err := decodeJSONLimit(r, &in, maxImportBodyBytes); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	res, err := s.repo.PreviewImport(user, in.Format, in.Content)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleImportCommit(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in repo.ImportCommitInput
	if err := decodeJSONLimit(r, &in, maxImportBodyBytes); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	res, err := s.repo.CommitImport(user, in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleExportBookmarks(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	format := strings.ToLower(strings.TrimSpace(q.Get("format")))
	if format == "" {
		format = "netscape"
	}
	filter := repo.BookmarkFilter{
		Query:      q.Get("q"),
		FolderID:   q.Get("folder_id"),
		Tag:        q.Get("tag"),
		Visibility: q.Get("visibility"),
		Health:     q.Get("health"),
		Pinned:     q.Get("pinned"),
		Archived:   q.Get("archived"),
		Sort:       q.Get("sort"),
	}
	list, _, err := s.repo.ListBookmarks(user, filter)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	folders, err := s.repo.ListFolders(user)
	if err != nil {
		mapRepoError(w, err)
		return
	}

	var (
		data        []byte
		contentType string
		filename    string
	)
	switch format {
	case "netscape", "html":
		data = portability.ExportNetscapeHTML(folders, list)
		contentType = "text/html; charset=utf-8"
		filename = "bookmarks-export.html"
	case "json":
		data, err = portability.ExportJSON(folders, list)
		contentType = "application/json; charset=utf-8"
		filename = "bookmarks-export.json"
	case "csv":
		data, err = portability.ExportCSV(folders, list)
		contentType = "text/csv; charset=utf-8"
		filename = "bookmarks-export.csv"
	default:
		writeError(w, http.StatusBadRequest, "Unsupported export format")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Export failed")
		return
	}

	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

// -------------------------------------------------------------------------
// Batch Operations & Broken Cleanup Handlers
// -------------------------------------------------------------------------

func (s *Server) handleBatchBookmarks(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in repo.BatchActionInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	res, err := s.repo.BatchOperateBookmarks(user, in)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCleanupBroken(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in struct {
		Mode string `json:"mode"`
	}
	_ = decodeJSON(r, &in)
	res, err := s.repo.CleanupBrokenBookmarks(user, in.Mode)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// -------------------------------------------------------------------------
// Duplicate Detection & Merge Handlers
// -------------------------------------------------------------------------

func (s *Server) handleCheckDuplicateURL(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	rawURL := strings.TrimSpace(r.URL.Query().Get("url"))
	excludeID := strings.TrimSpace(r.URL.Query().Get("exclude_id"))
	matches, err := s.repo.CheckDuplicateURL(user, rawURL, excludeID)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"duplicates": matches})
}

func (s *Server) handleListDuplicates(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	groups, err := s.repo.ListDuplicateGroups(user)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"groups": groups})
}

func (s *Server) handleMergeDuplicates(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in repo.MergeDuplicatesInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	kept, removed, err := s.repo.MergeDuplicates(user, in)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"bookmark": kept,
		"removed":  removed,
	})
}

// -------------------------------------------------------------------------
// Collections & Public Share Handlers
// -------------------------------------------------------------------------

func (s *Server) handleListCollections(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	list, err := s.repo.ListCollections(user)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"collections": list})
}

func (s *Server) handleGetCollection(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	col, err := s.repo.GetCollection(user, r.PathValue("id"))
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"collection": col})
}

func (s *Server) handleCreateCollection(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in repo.SaveCollectionInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	col, err := s.repo.CreateCollection(user, in)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"collection": col})
}

func (s *Server) handleUpdateCollection(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in repo.SaveCollectionInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	col, err := s.repo.UpdateCollection(user, r.PathValue("id"), in)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"collection": col})
}

func (s *Server) handleDeleteCollection(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if err := s.repo.DeleteCollection(user, r.PathValue("id")); err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleShareCollection(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var in struct {
		IsPublic   bool `json:"is_public"`
		Regenerate bool `json:"regenerate"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	col, err := s.repo.ToggleCollectionShare(user, r.PathValue("id"), in.IsPublic, in.Regenerate)
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"collection": col})
}

func (s *Server) handleGetPublicCollection(w http.ResponseWriter, r *http.Request) {
	view, err := s.repo.GetPublicCollection(r.PathValue("token"))
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"collection": view})
}

func (s *Server) handlePublicCollectionClick(w http.ResponseWriter, r *http.Request) {
	count, err := s.repo.RecordPublicCollectionClick(r.PathValue("token"), r.PathValue("bookmarkId"))
	if err != nil {
		mapRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"click_count": count})
}
