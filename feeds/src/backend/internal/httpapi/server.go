package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/feeds/internal/auth"
	"github.com/dootask/feeds/internal/config"
	"github.com/dootask/feeds/internal/model"
	"github.com/dootask/feeds/internal/service"
	"github.com/dootask/feeds/internal/static"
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

	// Health
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /health", s.handleHealth)

	// Authenticated API
	mux.Handle("GET /api/me", s.requireAuth(s.handleMe))
	mux.Handle("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))
	mux.Handle("GET /api/departments", s.requireAuth(s.handleDepartments))
	mux.Handle("GET /api/dashboard", s.requireAuth(s.handleDashboard))

	// Channels
	mux.Handle("GET /api/channels", s.requireAuth(s.handleListChannels))
	mux.Handle("POST /api/channels", s.requireAuth(s.handleCreateChannel))
	mux.Handle("PUT /api/channels/{id}", s.requireAuth(s.handleUpdateChannel))
	mux.Handle("DELETE /api/channels/{id}", s.requireAuth(s.handleDeleteChannel))
	mux.Handle("POST /api/channels/{id}/clone", s.requireAuth(s.handleCloneChannel))

	// Sources
	mux.Handle("GET /api/sources", s.requireAuth(s.handleListSources))
	mux.Handle("GET /api/sources/health", s.requireAuth(s.handleSourceHealth))
	mux.Handle("POST /api/sources", s.requireAuth(s.handleCreateSource))
	mux.Handle("POST /api/sources/preflight", s.requireAuth(s.handlePreflightSource))
	mux.Handle("POST /api/sources/batch", s.requireAuth(s.handleBatchSources))
	mux.Handle("PUT /api/sources/{id}", s.requireAuth(s.handleUpdateSource))
	mux.Handle("DELETE /api/sources/{id}", s.requireAuth(s.handleDeleteSource))
	mux.Handle("POST /api/sources/{id}/fetch", s.requireAuth(s.handleFetchSource))
	mux.Handle("POST /api/sources/{id}/retest", s.requireAuth(s.handleRetestSource))

	// OPML
	mux.Handle("POST /api/opml/preview", s.requireAuth(s.handlePreviewOPML))
	mux.Handle("POST /api/opml/import", s.requireAuth(s.handleImportOPML))
	mux.Handle("GET /api/opml/export", s.requireAuth(s.handleExportOPML))

	// Entries & Personal Read / Team Triage
	mux.Handle("GET /api/entries", s.requireAuth(s.handleListEntries))
	mux.Handle("GET /api/entries/unread", s.requireAuth(s.handleListUnread))
	mux.Handle("GET /api/entries/export.csv", s.requireAuth(s.handleExportCSV))
	mux.Handle("POST /api/entries/mark-all-read", s.requireAuth(s.handleMarkAllRead))
	mux.Handle("GET /api/entries/{id}", s.requireAuth(s.handleGetEntry))
	mux.Handle("POST /api/entries/{id}/read", s.requireAuth(s.handleSetRead))
	mux.Handle("POST /api/entries/{id}/star", s.requireAuth(s.handleSetStar))
	mux.Handle("POST /api/entries/{id}/note", s.requireAuth(s.handleSetNote))
	mux.Handle("POST /api/entries/{id}/triage", s.requireAuth(s.handleUpdateTriage))
	mux.Handle("POST /api/entries/{id}/link-task", s.requireAuth(s.handleLinkTask))
	mux.Handle("POST /api/entries/{id}/public-approve", s.requireAuth(s.handlePublicApprove))
	mux.Handle("GET /api/clusters/{id}", s.requireAuth(s.handleGetCluster))

	// Filter Rules
	mux.Handle("GET /api/rules", s.requireAuth(s.handleListRules))
	mux.Handle("POST /api/rules", s.requireAuth(s.handleCreateRule))
	mux.Handle("POST /api/rules/preview", s.requireAuth(s.handlePreviewRule))
	mux.Handle("PUT /api/rules/{id}", s.requireAuth(s.handleUpdateRule))
	mux.Handle("DELETE /api/rules/{id}", s.requireAuth(s.handleDeleteRule))

	// Digests
	mux.Handle("GET /api/digests", s.requireAuth(s.handleListDigests))
	mux.Handle("POST /api/digests/draft", s.requireAuth(s.handleDraftDigest))
	mux.Handle("PUT /api/digests/{id}", s.requireAuth(s.handleUpdateDigest))
	mux.Handle("POST /api/digests/{id}/send", s.requireAuth(s.handleSendDigest))
	mux.Handle("DELETE /api/digests/{id}", s.requireAuth(s.handleDeleteDigest))

	// Share Grants (authenticated management)
	mux.Handle("GET /api/shares", s.requireAuth(s.handleListShares))
	mux.Handle("POST /api/shares", s.requireAuth(s.handleCreateShare))
	mux.Handle("POST /api/shares/{id}/revoke", s.requireAuth(s.handleRevokeShare))

	// Public Curated Share (token-gated, unauthenticated, strict link-only projection)
	mux.HandleFunc("GET /api/public/share/{token}", s.handleGetPublicShare)
	mux.HandleFunc("POST /api/public/share/{token}/verify", s.handleVerifyPublicShare)

	// Analytics, Audit, Saved Views, Maintenance
	mux.Handle("GET /api/analytics", s.requireAuth(s.handleAnalytics))
	mux.Handle("GET /api/audit", s.requireAuth(s.handleAudit))
	mux.Handle("GET /api/saved-views", s.requireAuth(s.handleListSavedViews))
	mux.Handle("POST /api/saved-views", s.requireAuth(s.handleCreateSavedView))
	mux.Handle("DELETE /api/saved-views/{id}", s.requireAuth(s.handleDeleteSavedView))
	mux.Handle("POST /api/maintenance/cleanup", s.requireAuth(s.handleCleanup))

	// Static SPA fallback
	mux.Handle("/", s.static)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rawPath := r.URL.RawPath
		if rawPath == "" {
			rawPath = r.URL.Path
		}
		if static.HasPathTraversal(rawPath) {
			http.Error(w, "Bad Request", http.StatusBadRequest)
			return
		}
		// Strip /apps/feeds prefix if reached directly without nginx rewrite
		if strings.HasPrefix(r.URL.Path, "/apps/feeds/api/") {
			r2 := r.Clone(r.Context())
			r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/feeds")
			mux.ServeHTTP(w, r2)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func (s *Server) requireAuth(next func(http.ResponseWriter, *http.Request, *model.User)) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := s.auth.ResolveRequestUser(r)
		if u == nil {
			writeErr(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		next(w, r.WithContext(auth.WithUser(r.Context(), u)), u)
	})
}

func reqIDFrom(r *http.Request) string {
	if id := strings.TrimSpace(r.Header.Get("X-Request-Id")); id != "" {
		return id
	}
	return uuid.NewString()[:12]
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]string{
		"error":   code,
		"message": msg,
	})
}

func mapServiceErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, service.ErrNotFound):
		writeErr(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, service.ErrForbidden):
		writeErr(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, service.ErrConflict):
		writeErr(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, service.ErrInvalidInput):
		writeErr(w, http.StatusUnprocessableEntity, "invalid_request", err.Error())
	case errors.Is(err, service.ErrRateLimited):
		writeErr(w, http.StatusTooManyRequests, "rate_limited", err.Error())
	default:
		writeErr(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func decodeBody(r *http.Request, dst any) error {
	defer r.Body.Close()
	limited := io.LimitReader(r.Body, 4*1024*1024)
	dec := json.NewDecoder(limited)
	return dec.Decode(dst)
}

// ---------- Handlers ----------

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "feeds",
		"version": s.cfg.Version,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, _ *http.Request, u *model.User) {
	writeJSON(w, http.StatusOK, map[string]any{
		"user":            u,
		"version":         s.cfg.Version,
		"retention_days":  s.cfg.RetentionDays,
		"default_poll_min": s.cfg.DefaultPollMinutes,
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

	res, err := s.svc.UnifiedSearch(u, term, limit, offset, isEN)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleDepartments(w http.ResponseWriter, _ *http.Request, u *model.User) {
	depts := s.auth.FetchDepartments(u.Token, u)
	writeJSON(w, http.StatusOK, map[string]any{"departments": depts})
}

func (s *Server) handleDashboard(w http.ResponseWriter, _ *http.Request, u *model.User) {
	sum, err := s.svc.GetDashboard(u)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sum)
}

func (s *Server) handleListChannels(w http.ResponseWriter, _ *http.Request, u *model.User) {
	list, err := s.svc.ListChannels(u)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"channels": list})
}

func (s *Server) handleCreateChannel(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ChannelInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ch, err := s.svc.CreateChannel(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, ch)
}

func (s *Server) handleUpdateChannel(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ChannelInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ch, err := s.svc.UpdateChannel(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ch)
}

func (s *Server) handleDeleteChannel(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.DeleteChannel(u, r.PathValue("id"), reqIDFrom(r)); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleCloneChannel(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		Name string `json:"name"`
	}
	_ = decodeBody(r, &body)
	ch, err := s.svc.CloneChannel(u, r.PathValue("id"), body.Name, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, ch)
}

func (s *Server) handleListSources(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	list, err := s.svc.ListSources(u, q.Get("channel_id"), q.Get("status"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sources": list})
}

func (s *Server) handleSourceHealth(w http.ResponseWriter, r *http.Request, u *model.User) {
	sum, err := s.svc.GetSourceHealth(u, r.URL.Query().Get("channel_id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sum)
}

func (s *Server) handleCreateSource(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.SourceInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	src, err := s.svc.CreateSource(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, src)
}

func (s *Server) handleUpdateSource(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.SourceInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	src, err := s.svc.UpdateSource(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, src)
}

func (s *Server) handleDeleteSource(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.DeleteSource(u, r.PathValue("id"), reqIDFrom(r)); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handlePreflightSource(w http.ResponseWriter, r *http.Request, _ *model.User) {
	var body struct {
		FeedURL string `json:"feed_url"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	res, err := s.svc.PreflightSource(r.Context(), body.FeedURL)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleBatchSources(w http.ResponseWriter, r *http.Request, u *model.User) {
	var req service.BatchSourceRequest
	if err := decodeBody(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	res, err := s.svc.BatchUpdateSources(u, req, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleFetchSource(w http.ResponseWriter, r *http.Request, u *model.User) {
	res, err := s.svc.FetchSource(r.Context(), u, r.PathValue("id"), false)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleRetestSource(w http.ResponseWriter, r *http.Request, u *model.User) {
	res, err := s.svc.FetchSource(r.Context(), u, r.PathValue("id"), true)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handlePreviewOPML(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		ChannelID string `json:"channel_id"`
		OPML      string `json:"opml"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	res, err := s.svc.PreviewOPML(u, body.ChannelID, []byte(body.OPML))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleImportOPML(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		ChannelID string `json:"channel_id"`
		Scope     string `json:"scope"`
		OPML      string `json:"opml"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	res, err := s.svc.ImportOPML(u, body.ChannelID, body.Scope, []byte(body.OPML), reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleExportOPML(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	includePrivate := q.Get("include_private") == "true" || q.Get("include_private") == "1"
	xmlBytes, err := s.svc.ExportOPML(u, q.Get("channel_id"), includePrivate)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/x-opml+xml; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="team-feeds-subscriptions.opml"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(xmlBytes)
}

func parseEntryQuery(r *http.Request) service.EntryQuery {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	offset, _ := strconv.Atoi(q.Get("offset"))
	assigneeID, _ := strconv.ParseInt(q.Get("assignee_id"), 10, 64)
	return service.EntryQuery{
		ChannelID:    q.Get("channel_id"),
		SourceID:     q.Get("source_id"),
		ClusterID:    q.Get("cluster_id"),
		UnreadOnly:   q.Get("unread_only") == "true" || q.Get("unread_only") == "1",
		StarredOnly:  q.Get("starred_only") == "true" || q.Get("starred_only") == "1",
		TriageStatus: q.Get("triage_status"),
		Priority:     q.Get("priority"),
		AssigneeID:   assigneeID,
		PublicOnly:   q.Get("public_only") == "true" || q.Get("public_only") == "1",
		Language:     q.Get("language"),
		Query:        q.Get("q"),
		DateFrom:     q.Get("date_from"),
		DateTo:       q.Get("date_to"),
		Sort:         q.Get("sort"),
		Limit:        limit,
		Offset:       offset,
	}
}

func (s *Server) handleListEntries(w http.ResponseWriter, r *http.Request, u *model.User) {
	res, err := s.svc.ListEntries(u, parseEntryQuery(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListUnread(w http.ResponseWriter, r *http.Request, u *model.User) {
	eq := parseEntryQuery(r)
	eq.UnreadOnly = true
	res, err := s.svc.ListEntries(u, eq)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleGetEntry(w http.ResponseWriter, r *http.Request, u *model.User) {
	ent, err := s.svc.GetEntry(u, r.PathValue("id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ent)
}

func (s *Server) handleGetCluster(w http.ResponseWriter, r *http.Request, u *model.User) {
	attrs, err := s.svc.GetClusterSources(u, r.PathValue("id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sources": attrs})
}

func (s *Server) handleSetRead(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		IsRead bool `json:"is_read"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ent, err := s.svc.SetRead(u, r.PathValue("id"), body.IsRead)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ent)
}

func (s *Server) handleSetStar(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		IsStarred bool `json:"is_starred"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ent, err := s.svc.SetStarred(u, r.PathValue("id"), body.IsStarred)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ent)
}

func (s *Server) handleSetNote(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		Note string `json:"note"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ent, err := s.svc.SetPersonalNote(u, r.PathValue("id"), body.Note)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ent)
}

func (s *Server) handleMarkAllRead(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.MarkAllReadInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	n, err := s.svc.MarkAllRead(u, in)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"marked_count": n})
}

func (s *Server) handleUpdateTriage(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.TriageInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ent, err := s.svc.UpdateTriage(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ent)
}

func (s *Server) handleLinkTask(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		TaskID   int64  `json:"task_id"`
		TaskName string `json:"task_name"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ent, err := s.svc.LinkTask(u, r.PathValue("id"), body.TaskID, body.TaskName, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ent)
}

func (s *Server) handlePublicApprove(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		Approved      bool   `json:"approved"`
		ApprovedTitle string `json:"approved_title"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ent, err := s.svc.SetPublicApproval(u, r.PathValue("id"), body.Approved, body.ApprovedTitle, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ent)
}

func (s *Server) handleExportCSV(w http.ResponseWriter, r *http.Request, u *model.User) {
	csvBytes, err := s.svc.ExportEntriesCSV(u, parseEntryQuery(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="team-feeds-export.csv"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(csvBytes)
}

func (s *Server) handleListRules(w http.ResponseWriter, r *http.Request, u *model.User) {
	list, err := s.svc.ListRules(u, r.URL.Query().Get("channel_id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rules": list})
}

func (s *Server) handleCreateRule(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.RuleInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	rule, err := s.svc.CreateRule(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, rule)
}

func (s *Server) handleUpdateRule(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.RuleInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	rule, err := s.svc.UpdateRule(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, rule)
}

func (s *Server) handleDeleteRule(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.DeleteRule(u, r.PathValue("id"), reqIDFrom(r)); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handlePreviewRule(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.RuleInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	res, err := s.svc.PreviewRule(u, in)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListDigests(w http.ResponseWriter, r *http.Request, u *model.User) {
	list, err := s.svc.ListDigests(u, r.URL.Query().Get("channel_id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"digests": list})
}

func (s *Server) handleDraftDigest(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.DraftDigestInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	dig, err := s.svc.DraftDigest(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, dig)
}

func (s *Server) handleUpdateDigest(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.DraftDigestInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	dig, err := s.svc.UpdateDigest(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, dig)
}

func (s *Server) handleSendDigest(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		Force bool `json:"force"`
	}
	_ = decodeBody(r, &body)
	dig, err := s.svc.SendDigest(u, r.PathValue("id"), body.Force, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, dig)
}

func (s *Server) handleDeleteDigest(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.DeleteDigest(u, r.PathValue("id"), reqIDFrom(r)); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleListShares(w http.ResponseWriter, r *http.Request, u *model.User) {
	list, err := s.svc.ListShareGrants(u, r.URL.Query().Get("channel_id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"shares": list})
}

func (s *Server) handleCreateShare(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ShareGrantInput
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	g, err := s.svc.CreateShareGrant(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, g)
}

func (s *Server) handleRevokeShare(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.RevokeShareGrant(u, r.PathValue("id"), reqIDFrom(r)); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"revoked": true})
}

func (s *Server) handleGetPublicShare(w http.ResponseWriter, r *http.Request) {
	s.servePublicShare(w, r, r.PathValue("token"), "")
}

func (s *Server) handleVerifyPublicShare(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Passcode string `json:"passcode"`
	}
	_ = decodeBody(r, &body)
	s.servePublicShare(w, r, r.PathValue("token"), body.Passcode)
}

func (s *Server) servePublicShare(w http.ResponseWriter, r *http.Request, token, passcode string) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store, private")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")

	ipHash := sha256.Sum256([]byte(r.RemoteAddr + ":" + token))
	rateKey := "pub:" + hex.EncodeToString(ipHash[:8])
	if !s.svc.CheckRateLimit(rateKey, 30, time.Minute) {
		writeErr(w, http.StatusTooManyRequests, "rate_limited", "Too many requests, please retry later")
		return
	}

	payload, err := s.svc.GetPublicShare(token, passcode)
	if err != nil {
		if errors.Is(err, service.ErrForbidden) {
			writeErr(w, http.StatusForbidden, "invalid_passcode", "Passcode verification failed")
			return
		}
		// Neutral response for invalid, expired, or revoked share tokens
		writeErr(w, http.StatusNotFound, "share_unavailable", "This curated share link is unavailable or has expired")
		return
	}
	if payload.AllowedOrigins != "" {
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'self' "+payload.AllowedOrigins)
	}
	writeJSON(w, http.StatusOK, payload)
}

func (s *Server) handleAnalytics(w http.ResponseWriter, _ *http.Request, u *model.User) {
	res, err := s.svc.GetAnalytics(u)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleAudit(w http.ResponseWriter, r *http.Request, u *model.User) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := s.svc.ListAuditEvents(u, limit)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": list})
}

func (s *Server) handleListSavedViews(w http.ResponseWriter, r *http.Request, u *model.User) {
	list, err := s.svc.ListSavedViews(u, r.URL.Query().Get("tab"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"views": list})
}

func (s *Server) handleCreateSavedView(w http.ResponseWriter, r *http.Request, u *model.User) {
	var body struct {
		Tab        string `json:"tab"`
		Name       string `json:"name"`
		FilterJSON string `json:"filter_json"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	v, err := s.svc.CreateSavedView(u, body.Tab, body.Name, body.FilterJSON)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, v)
}

func (s *Server) handleDeleteSavedView(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.DeleteSavedView(u, r.PathValue("id")); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleCleanup(w http.ResponseWriter, _ *http.Request, u *model.User) {
	res, err := s.svc.RunRetentionCleanup(u)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}
