package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/errors/internal/auth"
	"github.com/dootask/errors/internal/config"
	"github.com/dootask/errors/internal/model"
	"github.com/dootask/errors/internal/repo"
	"github.com/dootask/errors/internal/static"
)

type Server struct {
	cfg   *config.Config
	store *repo.Store
	auth  *auth.Authenticator
	spa   *static.Handler
	mux   *http.ServeMux
}

func NewServer(cfg *config.Config, store *repo.Store, authenticator *auth.Authenticator) *Server {
	s := &Server{
		cfg:   cfg,
		store: store,
		auth:  authenticator,
		spa:   static.NewHandler(cfg.StaticDir),
		mux:   http.NewServeMux(),
	}
	s.routes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Normalize optional /apps/errors prefix so both direct container calls (doo app call)
	// and nginx-proxied calls work seamlessly.
	if strings.HasPrefix(r.URL.Path, "/apps/errors/api/") || strings.HasPrefix(r.URL.Path, "/apps/errors/ingest/") {
		r2 := r.Clone(r.Context())
		r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/errors")
		s.mux.ServeHTTP(w, r2)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) routes() {
	// Health
	s.mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":      true,
			"service": "errors",
			"version": s.cfg.AppVersion,
		})
	})

	// Standalone write-only event ingestion endpoint (project key auth, no user Bearer)
	s.mux.HandleFunc("OPTIONS /ingest/v1/events", s.handleIngestOptions)
	s.mux.HandleFunc("POST /ingest/v1/events", s.handleIngestEvent)

	// Authenticated workspace APIs
	s.mux.HandleFunc("GET /api/me", s.requireAuth(s.handleGetMe))
	s.mux.HandleFunc("GET /api/dashboard", s.requireAuth(s.handleGetDashboard))

	s.mux.HandleFunc("GET /api/projects", s.requireAuth(s.handleListProjects))
	s.mux.HandleFunc("POST /api/projects", s.requireAuth(s.handleCreateProject))
	s.mux.HandleFunc("PATCH /api/projects/{id}", s.requireAuth(s.handleUpdateProject))
	s.mux.HandleFunc("POST /api/projects/{id}/rotate-key", s.requireAuth(s.handleRotateKey))

	s.mux.HandleFunc("GET /api/issues", s.requireAuth(s.handleListIssues))
	s.mux.HandleFunc("GET /api/issues/export.csv", s.requireAuth(s.handleExportCSV))
	s.mux.HandleFunc("POST /api/issues/merge", s.requireAuth(s.handleMergeIssues))
	s.mux.HandleFunc("GET /api/issues/{issueId}", s.requireAuth(s.handleGetIssueDetail))
	s.mux.HandleFunc("PATCH /api/issues/{issueId}", s.requireAuth(s.handleUpdateIssue))
	s.mux.HandleFunc("POST /api/issues/{issueId}/split", s.requireAuth(s.handleSplitIssue))
	s.mux.HandleFunc("GET /api/issues/{issueId}/trend", s.requireAuth(s.handleGetIssueTrend))
	s.mux.HandleFunc("GET /api/issues/{issueId}/sample", s.requireAuth(s.handleGetRedactedSample))
	s.mux.HandleFunc("GET /api/issues/{issueId}/samples", s.requireAuth(s.handleListIssueSamples))
	s.mux.HandleFunc("POST /api/issues/{issueId}/notify", s.requireAuth(s.handleNotifyIssue))

	s.mux.HandleFunc("GET /api/trends", s.requireAuth(s.handleGetProjectTrends))

	s.mux.HandleFunc("GET /api/releases", s.requireAuth(s.handleListReleases))
	s.mux.HandleFunc("POST /api/releases", s.requireAuth(s.handleCreateRelease))
	s.mux.HandleFunc("GET /api/releases/compare", s.requireAuth(s.handleCompareReleases))

	s.mux.HandleFunc("GET /api/sourcemaps", s.requireAuth(s.handleListSourceMaps))
	s.mux.HandleFunc("POST /api/sourcemaps", s.requireAuth(s.handleUploadSourceMap))
	s.mux.HandleFunc("DELETE /api/sourcemaps/{id}", s.requireAuth(s.handleDeleteSourceMap))

	s.mux.HandleFunc("GET /api/ignore-rules", s.requireAuth(s.handleListIgnoreRules))
	s.mux.HandleFunc("POST /api/ignore-rules", s.requireAuth(s.handleCreateIgnoreRule))
	s.mux.HandleFunc("PATCH /api/ignore-rules/{id}", s.requireAuth(s.handleToggleIgnoreRule))
	s.mux.HandleFunc("DELETE /api/ignore-rules/{id}", s.requireAuth(s.handleDeleteIgnoreRule))

	s.mux.HandleFunc("GET /api/setup/quota", s.requireAuth(s.handleGetQuota))
	s.mux.HandleFunc("POST /api/setup/test-event", s.requireAuth(s.handleSendTestEvent))
	s.mux.HandleFunc("POST /api/setup/import-batch", s.requireAuth(s.handleImportBatch))
	s.mux.HandleFunc("POST /api/setup/cleanup", s.requireAuth(s.handleRetentionCleanup))

	s.mux.HandleFunc("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))

	// Fallback: static SPA
	s.mux.Handle("/", s.spa)
}

type authedHandler func(w http.ResponseWriter, r *http.Request, user *model.User)

func (s *Server) requireAuth(next authedHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := s.auth.ResolveRequestUser(r)
		if user == nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		next(w, r, user)
	}
}

func (s *Server) extractIngestKey(r *http.Request) string {
	if k := strings.TrimSpace(r.Header.Get("X-Errors-Key")); k != "" {
		return k
	}
	if k := strings.TrimSpace(r.Header.Get("X-Project-Key")); k != "" {
		return k
	}
	h := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(h) > 10 && strings.EqualFold(h[:10], "ErrorsKey ") {
		return strings.TrimSpace(h[10:])
	}
	return ""
}

func (s *Server) handleIngestOptions(w http.ResponseWriter, r *http.Request) {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin != "" {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
	}
	w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Errors-Key, X-Project-Key, Authorization")
	w.Header().Set("Access-Control-Max-Age", "600")
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleIngestEvent(w http.ResponseWriter, r *http.Request) {
	key := s.extractIngestKey(r)
	projCfg, err := s.store.ResolveProjectByIngestKey(key)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_ingest_key", "Missing or invalid project ingest key")
		return
	}

	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin != "" {
		if !repo.CheckOriginAllowed(projCfg.AllowedOrigins, origin) {
			s.store.RecordIngestRejection(projCfg.ID)
			writeError(w, http.StatusForbidden, "origin_not_allowed", "Request origin is not in project allowlist")
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
	}

	maxBytes := projCfg.MaxEventBytes
	if maxBytes <= 0 || maxBytes > s.cfg.MaxEventBytes {
		maxBytes = s.cfg.MaxEventBytes
	}

	limited := io.LimitReader(r.Body, int64(maxBytes)+1)
	rawBody, err := io.ReadAll(limited)
	if err != nil {
		writeError(w, http.StatusBadRequest, "read_error", "Failed to read request body")
		return
	}
	if len(rawBody) > maxBytes {
		s.store.RecordIngestRejection(projCfg.ID)
		writeError(w, http.StatusRequestEntityTooLarge, "payload_too_large", fmt.Sprintf("Event payload exceeds %d bytes limit", maxBytes))
		return
	}

	var payload model.IncomingEventPayload
	if err := json.Unmarshal(rawBody, &payload); err != nil {
		s.store.RecordIngestRejection(projCfg.ID)
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid JSON event payload")
		return
	}

	res, err := s.store.IngestEvent(projCfg.ID, payload)
	if err != nil {
		if errors.Is(err, repo.ErrQuotaExceeded) {
			w.Header().Set("Retry-After", "3600")
			writeError(w, http.StatusTooManyRequests, "quota_exceeded", "Project daily event quota exceeded")
			return
		}
		writeRepoError(w, err)
		return
	}

	status := http.StatusAccepted
	if res.Status == "deduped" {
		status = http.StatusOK
	}
	// Write-only ingestion contract: return minimal acknowledgement only (never echo sensitive data)
	writeJSON(w, status, res)
}

func (s *Server) handleGetMe(w http.ResponseWriter, r *http.Request, user *model.User) {
	dash, err := s.store.GetDashboard(user, "")
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user":      user,
		"version":   s.cfg.AppVersion,
		"dashboard": dash,
	})
}

func (s *Server) handleGetDashboard(w http.ResponseWriter, r *http.Request, user *model.User) {
	proj := strings.TrimSpace(r.URL.Query().Get("projectId"))
	dash, err := s.store.GetDashboard(user, proj)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, dash)
}

func (s *Server) handleListProjects(w http.ResponseWriter, r *http.Request, user *model.User) {
	list, err := s.store.ListProjects(user)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"projects": list})
}

func (s *Server) handleCreateProject(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in repo.CreateProjectInput
	if err := decodeJSON(r, &in, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	p, rawKey, err := s.store.CreateProject(user, in)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"project":   p,
		"ingestKey": rawKey, // shown once only
	})
}

func (s *Server) handleUpdateProject(w http.ResponseWriter, r *http.Request, user *model.User) {
	id := r.PathValue("id")
	pid, err := s.store.ResolveProjectID(id)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	var in repo.CreateProjectInput
	if err := decodeJSON(r, &in, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	p, err := s.store.UpdateProject(user, pid, in)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"project": p})
}

func (s *Server) handleRotateKey(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid, err := s.store.ResolveProjectID(r.PathValue("id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	rawKey, prefix, err := s.store.RotateIngestKey(user, pid)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ingestKey":       rawKey,
		"ingestKeyPrefix": prefix,
	})
}

func (s *Server) handleListIssues(w http.ResponseWriter, r *http.Request, user *model.User) {
	q := r.URL.Query()
	assigneeID, _ := strconv.ParseInt(q.Get("assigneeId"), 10, 64)
	limit, _ := strconv.Atoi(q.Get("limit"))
	offset, _ := strconv.Atoi(q.Get("offset"))

	issues, total, err := s.store.ListIssues(user, repo.IssueFilter{
		ProjectID:   q.Get("projectId"),
		Environment: q.Get("environment"),
		Status:      q.Get("status"),
		Priority:    q.Get("priority"),
		Release:     q.Get("release"),
		AssigneeID:  assigneeID,
		Query:       q.Get("q"),
		Sort:        q.Get("sort"),
		Limit:       limit,
		Offset:      offset,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"issues": issues,
		"total":  total,
	})
}

func (s *Server) handleExportCSV(w http.ResponseWriter, r *http.Request, user *model.User) {
	q := r.URL.Query()
	assigneeID, _ := strconv.ParseInt(q.Get("assigneeId"), 10, 64)
	var buf bytes.Buffer
	err := s.store.ExportIssuesCSV(user, repo.IssueFilter{
		ProjectID:   q.Get("projectId"),
		Environment: q.Get("environment"),
		Status:      q.Get("status"),
		Priority:    q.Get("priority"),
		Release:     q.Get("release"),
		AssigneeID:  assigneeID,
		Query:       q.Get("q"),
		Sort:        q.Get("sort"),
	}, &buf)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="errors-issues-redacted.csv"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buf.Bytes())
}

func (s *Server) handleGetIssueDetail(w http.ResponseWriter, r *http.Request, user *model.User) {
	id := r.PathValue("issueId")
	limit, _ := strconv.Atoi(r.URL.Query().Get("sampleLimit"))
	detail, err := s.store.GetIssueDetail(user, id, limit)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (s *Server) handleUpdateIssue(w http.ResponseWriter, r *http.Request, user *model.User) {
	id := r.PathValue("issueId")
	var in repo.UpdateIssueInput
	if err := decodeJSON(r, &in, 256*1024); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	is, err := s.store.UpdateIssue(user, id, in)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"issue": is})
}

func (s *Server) handleMergeIssues(w http.ResponseWriter, r *http.Request, user *model.User) {
	var body struct {
		TargetIssueID  string   `json:"targetIssueId"`
		SourceIssueIDs []string `json:"sourceIssueIds"`
	}
	if err := decodeJSON(r, &body, 256*1024); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	is, err := s.store.MergeIssues(user, body.TargetIssueID, body.SourceIssueIDs)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"issue": is})
}

func (s *Server) handleSplitIssue(w http.ResponseWriter, r *http.Request, user *model.User) {
	id := r.PathValue("issueId")
	var body struct {
		Fingerprint string `json:"fingerprint"`
	}
	if err := decodeJSON(r, &body, 64*1024); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	is, err := s.store.SplitIssue(user, id, body.Fingerprint)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"issue": is})
}

func (s *Server) handleGetIssueTrend(w http.ResponseWriter, r *http.Request, user *model.User) {
	id := r.PathValue("issueId")
	hours, _ := strconv.Atoi(r.URL.Query().Get("hours"))
	if hours <= 0 {
		hours = 168
	}
	is, err := s.store.GetIssue(user, id)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	buckets, err := s.store.GetIssueTrend(user, is.ID, hours)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	breakdown := s.store.GetIssueReleaseBreakdown(is.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"issueId":          is.ID,
		"shortCode":        is.ShortCode,
		"status":           is.Status,
		"totalEvents":      is.EventCount,
		"storedSamples":    is.SampleCount,
		"hours":            hours,
		"buckets":          buckets,
		"releaseBreakdown": breakdown,
	})
}

func (s *Server) handleGetRedactedSample(w http.ResponseWriter, r *http.Request, user *model.User) {
	id := r.PathValue("issueId")
	samples, err := s.store.ListIssueSamples(user, id, 1)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if len(samples) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{
			"issueId":  id,
			"redacted": true,
			"sample":   nil,
			"note":     "No samples currently stored (samples may have been purged while hourly counts are preserved).",
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"issueId":  samples[0].IssueID,
		"redacted": true,
		"sample":   samples[0],
	})
}

func (s *Server) handleListIssueSamples(w http.ResponseWriter, r *http.Request, user *model.User) {
	id := r.PathValue("issueId")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	samples, err := s.store.ListIssueSamples(user, id, limit)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"samples": samples})
}

func (s *Server) handleNotifyIssue(w http.ResponseWriter, r *http.Request, user *model.User) {
	id := r.PathValue("issueId")
	is, err := s.store.GetIssue(user, id)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	var body struct {
		DialogID int `json:"dialogId"`
	}
	if err := decodeJSON(r, &body, 64*1024); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	dialogID := body.DialogID
	if dialogID <= 0 {
		if proj, err := s.store.GetProject(user, is.ProjectID); err == nil {
			dialogID = proj.NotifyDialogID
		}
	}
	if dialogID <= 0 {
		writeError(w, http.StatusBadRequest, "missing_dialog", "Target group dialogId is required")
		return
	}
	// Strictly sanitized group notice: ONLY error category, code, count, and release — NEVER raw stack trace!
	codePart := ""
	if is.ErrorCode != "" {
		codePart = fmt.Sprintf(" (`%s`)", is.ErrorCode)
	}
	relPart := is.LastRelease
	if relPart == "" {
		relPart = "unversioned"
	}
	msg := fmt.Sprintf(
		"**[异常提醒] %s · %s%s**\n- 状态：%s ｜ 优先级：%s\n- 累计次数：%d（受影响匿名用户：%d）\n- 最近版本：%s ｜ 环境：%s\n> 为保护敏感信息，群通知仅包含异常类别与统计计数，请登录异常追踪工作台查看脱敏详情。",
		is.ShortCode, is.ErrorType, codePart, is.Status, strings.ToUpper(is.Priority),
		is.EventCount, is.AffectedUsers, relPart, is.Environment,
	)
	if err := s.auth.SendGroupNotice(user.Token, dialogID, msg); err != nil {
		writeError(w, http.StatusBadGateway, "notify_failed", "Failed to deliver group notification: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": true, "dialogId": dialogID})
}

func (s *Server) handleGetProjectTrends(w http.ResponseWriter, r *http.Request, user *model.User) {
	q := r.URL.Query()
	projectID := q.Get("projectId")
	if projectID == "" {
		projs, err := s.store.ListProjects(user)
		if err != nil || len(projs) == 0 {
			writeJSON(w, http.StatusOK, map[string]any{"buckets": []any{}, "releases": []any{}, "topIssues": []any{}})
			return
		}
		projectID = projs[0].ID
	}
	hours, _ := strconv.Atoi(q.Get("hours"))
	if hours <= 0 {
		hours = 168
	}
	env := q.Get("environment")
	buckets, err := s.store.GetProjectTrend(user, projectID, env, hours)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	releases, _ := s.store.ListReleases(user, projectID)
	topIssues, _, _ := s.store.ListIssues(user, repo.IssueFilter{
		ProjectID:   projectID,
		Environment: env,
		Sort:        "events",
		Limit:       10,
	})
	quota, _ := s.store.GetQuotaStatus(user, projectID)
	writeJSON(w, http.StatusOK, map[string]any{
		"projectId": projectID,
		"hours":     hours,
		"buckets":   buckets,
		"releases":  releases,
		"topIssues": topIssues,
		"quota":     quota,
	})
}

func (s *Server) handleListReleases(w http.ResponseWriter, r *http.Request, user *model.User) {
	projectID := r.URL.Query().Get("projectId")
	if projectID == "" {
		projs, _ := s.store.ListProjects(user)
		if len(projs) == 0 {
			writeJSON(w, http.StatusOK, map[string]any{"releases": []any{}})
			return
		}
		projectID = projs[0].ID
	}
	list, err := s.store.ListReleases(user, projectID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"releases": list})
}

func (s *Server) handleCreateRelease(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in repo.CreateReleaseInput
	if err := decodeJSON(r, &in, 256*1024); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	rel, err := s.store.CreateRelease(user, in)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"release": rel})
}

func (s *Server) handleCompareReleases(w http.ResponseWriter, r *http.Request, user *model.User) {
	q := r.URL.Query()
	projectID := q.Get("projectId")
	if projectID == "" {
		projs, _ := s.store.ListProjects(user)
		if len(projs) == 0 {
			writeError(w, http.StatusNotFound, "not_found", "No accessible projects")
			return
		}
		projectID = projs[0].ID
	}
	res, err := s.store.CompareReleases(user, projectID, q.Get("from"), q.Get("to"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListSourceMaps(w http.ResponseWriter, r *http.Request, user *model.User) {
	q := r.URL.Query()
	projectID := q.Get("projectId")
	if projectID == "" {
		projs, _ := s.store.ListProjects(user)
		if len(projs) == 0 {
			writeJSON(w, http.StatusOK, map[string]any{"sourcemaps": []any{}})
			return
		}
		projectID = projs[0].ID
	}
	list, err := s.store.ListSourceMaps(user, projectID, q.Get("releaseVersion"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sourcemaps": list})
}

func (s *Server) handleUploadSourceMap(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in repo.UploadSourceMapInput
	if err := decodeJSON(r, &in, 10<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	am, err := s.store.UploadSourceMap(user, in)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"sourcemap": am})
}

func (s *Server) handleDeleteSourceMap(w http.ResponseWriter, r *http.Request, user *model.User) {
	if err := s.store.DeleteSourceMap(user, r.PathValue("id")); err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleListIgnoreRules(w http.ResponseWriter, r *http.Request, user *model.User) {
	projectID := r.URL.Query().Get("projectId")
	if projectID == "" {
		projs, _ := s.store.ListProjects(user)
		if len(projs) == 0 {
			writeJSON(w, http.StatusOK, map[string]any{"rules": []any{}})
			return
		}
		projectID = projs[0].ID
	}
	list, err := s.store.ListIgnoreRules(user, projectID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rules": list})
}

func (s *Server) handleCreateIgnoreRule(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in repo.CreateIgnoreRuleInput
	if err := decodeJSON(r, &in, 128*1024); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	rule, err := s.store.CreateIgnoreRule(user, in)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"rule": rule})
}

func (s *Server) handleToggleIgnoreRule(w http.ResponseWriter, r *http.Request, user *model.User) {
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if err := decodeJSON(r, &body, 16*1024); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if err := s.store.ToggleIgnoreRule(user, r.PathValue("id"), body.Enabled); err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"updated": true})
}

func (s *Server) handleDeleteIgnoreRule(w http.ResponseWriter, r *http.Request, user *model.User) {
	if err := s.store.DeleteIgnoreRule(user, r.PathValue("id")); err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleGetQuota(w http.ResponseWriter, r *http.Request, user *model.User) {
	projectID := r.URL.Query().Get("projectId")
	if projectID == "" {
		projs, _ := s.store.ListProjects(user)
		if len(projs) == 0 {
			writeError(w, http.StatusNotFound, "not_found", "No projects found")
			return
		}
		projectID = projs[0].ID
	}
	st, err := s.store.GetQuotaStatus(user, projectID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleSendTestEvent(w http.ResponseWriter, r *http.Request, user *model.User) {
	var body struct {
		ProjectID   string `json:"projectId"`
		Environment string `json:"environment"`
		Release     string `json:"release"`
	}
	if err := decodeJSON(r, &body, 64*1024); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	p, err := s.store.GetProject(user, body.ProjectID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if p.Role == "auditor" {
		writeError(w, http.StatusForbidden, "forbidden", "Auditor role cannot send test events")
		return
	}
	env := body.Environment
	if env == "" {
		env = "production"
	}
	rel := body.Release
	if rel == "" {
		rels, _ := s.store.ListReleases(user, p.ID)
		if len(rels) > 0 {
			rel = rels[0].Version
		} else {
			rel = "v1.0.0"
		}
	}
	tTrue := true
	ev := model.IncomingEventPayload{
		EventID:     fmt.Sprintf("selftest-%d", time.Now().UnixNano()),
		Environment: env,
		Release:     rel,
		ErrorType:   "SelfTestException",
		ErrorCode:   "ERR_SELFTEST_200",
		Message:     fmt.Sprintf("ERR_SELFTEST_200: connectivity check from %s (Authorization: Bearer selftest-secret-stripped)", p.Slug),
		OccurredAt:  time.Now().UTC().Format(time.RFC3339),
		UserID:      fmt.Sprintf("user-%d", user.ID),
		Frames: []model.IncomingFrame{
			{Filename: "src/selftest/check.ts", Function: "verifyIngestPipeline", Line: 18, Column: 6, InApp: &tTrue, ContextLine: "throw new SelfTestException('ERR_SELFTEST_200')"},
		},
		Tags:    map[string]any{"service": p.Slug, "module": "selftest", "sdk": "lightweight-json-v1"},
		Context: map[string]any{"url_path": "/selftest/ping?token=redacted-demo-token", "http_method": "POST", "status_code": 200},
		Headers: map[string]any{"Authorization": "Bearer selftest-header-token", "Cookie": "session=selftest-cookie"},
	}
	res, err := s.store.IngestEvent(p.ID, ev)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleImportBatch(w http.ResponseWriter, r *http.Request, user *model.User) {
	var body struct {
		ProjectID string                       `json:"projectId"`
		Events    []model.IncomingEventPayload `json:"events"`
	}
	if err := decodeJSON(r, &body, 8<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	p, err := s.store.GetProject(user, body.ProjectID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if p.Role == "auditor" {
		writeError(w, http.StatusForbidden, "forbidden", "Auditor role cannot import events")
		return
	}
	if len(body.Events) == 0 {
		writeError(w, http.StatusBadRequest, "empty_batch", "events array must not be empty")
		return
	}
	if len(body.Events) > 1000 {
		writeError(w, http.StatusBadRequest, "batch_too_large", "Offline batch import supports at most 1000 events per request")
		return
	}

	var accepted, deduped, ignored, failed int
	var firstErr string
	for _, ev := range body.Events {
		raw, _ := json.Marshal(ev)
		if len(raw) > p.MaxEventBytes {
			s.store.RecordIngestRejection(p.ID)
			failed++
			if firstErr == "" {
				firstErr = "one or more events exceeded 64KB size limit"
			}
			continue
		}
		res, err := s.store.IngestEvent(p.ID, ev)
		if err != nil {
			failed++
			if firstErr == "" {
				firstErr = err.Error()
			}
			continue
		}
		switch res.Status {
		case "accepted":
			accepted++
		case "deduped":
			deduped++
		case "ignored":
			ignored++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"total":      len(body.Events),
		"accepted":   accepted,
		"deduped":    deduped,
		"ignored":    ignored,
		"failed":     failed,
		"firstError": firstErr,
	})
}

func (s *Server) handleRetentionCleanup(w http.ResponseWriter, r *http.Request, user *model.User) {
	var opts repo.CleanupOptions
	if err := decodeJSON(r, &opts, 64*1024); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	run, err := s.store.CleanupRetention(user, opts)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"run": run})
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, user *model.User) {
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

	resp := model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	matches, err := s.store.SearchUnified(user, term)
	if err != nil {
		writeRepoError(w, err)
		return
	}

	allEntries := make([]model.UnifiedSearchEntry, 0, len(matches.Issues)+len(matches.Projects))
	for _, is := range matches.Issues {
		title := is.Title
		if is.ShortCode != "" {
			title = is.ShortCode + " · " + is.Title
		}
		var descParts []string
		if is.Culprit != "" {
			descParts = append(descParts, is.Culprit)
		} else if is.ErrorType != "" {
			descParts = append(descParts, is.ErrorType)
		}
		if is.LastRelease != "" {
			descParts = append(descParts, is.LastRelease)
		}
		if is.EventCount > 0 {
			if isEN {
				descParts = append(descParts, fmt.Sprintf("%d events", is.EventCount))
			} else {
				descParts = append(descParts, fmt.Sprintf("%d 次", is.EventCount))
			}
		}
		activity := is.LastSeenAt
		if activity == "" {
			activity = is.FirstSeenAt
		}
		tags := make([]model.UnifiedSearchTag, 0, 3)
		if stTag, ok := issueStatusTag(is.Status, isEN); ok {
			tags = append(tags, stTag)
		}
		if pTag, ok := issuePriorityTag(is.Priority); ok && len(tags) < 3 {
			tags = append(tags, pTag)
		}
		if len(tags) < 3 {
			if is.ProjectName != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: is.ProjectName, Tone: "muted"})
			} else if is.Environment != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: is.Environment, Tone: "muted"})
			}
		}
		allEntries = append(allEntries, model.UnifiedSearchEntry{
			ID:       is.ID,
			Title:    title,
			Desc:     strings.Join(descParts, " · "),
			Activity: activity,
			Icon:     "",
			Tags:     tags,
			Open: &model.UnifiedSearchOpen{
				Key:   "home",
				Query: map[string]any{"issue": is.ID},
			},
		})
	}

	for _, p := range matches.Projects {
		desc := strings.TrimSpace(p.Description)
		if desc == "" {
			desc = p.Slug
		}
		activity := p.UpdatedAt
		if activity == "" {
			activity = p.CreatedAt
		}
		projLabel := "项目"
		if isEN {
			projLabel = "Project"
		}
		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{Name: projLabel, Tone: "info"})
		if p.Platform != "" && len(tags) < 3 {
			tags = append(tags, model.UnifiedSearchTag{Name: p.Platform, Tone: "muted"})
		}
		if len(tags) < 3 {
			if p.RegressedCount > 0 {
				label := fmt.Sprintf("%d 回归", p.RegressedCount)
				if isEN {
					label = fmt.Sprintf("%d Regressed", p.RegressedCount)
				}
				tags = append(tags, model.UnifiedSearchTag{Name: label, Tone: "danger"})
			} else if p.OpenIssueCount > 0 {
				label := fmt.Sprintf("%d 待处理", p.OpenIssueCount)
				if isEN {
					label = fmt.Sprintf("%d Open", p.OpenIssueCount)
				}
				tags = append(tags, model.UnifiedSearchTag{Name: label, Tone: "warning"})
			} else {
				label := "正常"
				if isEN {
					label = "Healthy"
				}
				tags = append(tags, model.UnifiedSearchTag{Name: label, Tone: "success"})
			}
		}
		allEntries = append(allEntries, model.UnifiedSearchEntry{
			ID:       "project:" + p.ID,
			Title:    p.Name,
			Desc:     desc,
			Activity: activity,
			Icon:     "",
			Tags:     tags,
			Open: &model.UnifiedSearchOpen{
				Key:   "home",
				Query: map[string]any{"project": p.ID},
			},
		})
	}

	if offset >= len(allEntries) {
		writeJSON(w, http.StatusOK, resp)
		return
	}
	end := offset + limit
	if end < len(allEntries) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(allEntries)
	}
	resp.Entries = allEntries[offset:end]
	writeJSON(w, http.StatusOK, resp)
}

func issueStatusTag(status string, isEN bool) (model.UnifiedSearchTag, bool) {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "regressed":
		if isEN {
			return model.UnifiedSearchTag{Name: "Regressed", Tone: "danger"}, true
		}
		return model.UnifiedSearchTag{Name: "回归", Tone: "danger"}, true
	case "open":
		if isEN {
			return model.UnifiedSearchTag{Name: "Open", Tone: "warning"}, true
		}
		return model.UnifiedSearchTag{Name: "待处理", Tone: "warning"}, true
	case "in_progress":
		if isEN {
			return model.UnifiedSearchTag{Name: "In Progress", Tone: "info"}, true
		}
		return model.UnifiedSearchTag{Name: "处理中", Tone: "info"}, true
	case "resolved":
		if isEN {
			return model.UnifiedSearchTag{Name: "Resolved", Tone: "success"}, true
		}
		return model.UnifiedSearchTag{Name: "已解决", Tone: "success"}, true
	case "snoozed":
		if isEN {
			return model.UnifiedSearchTag{Name: "Snoozed", Tone: "muted"}, true
		}
		return model.UnifiedSearchTag{Name: "已延后", Tone: "muted"}, true
	default:
		return model.UnifiedSearchTag{}, false
	}
}

func issuePriorityTag(priority string) (model.UnifiedSearchTag, bool) {
	switch strings.ToLower(strings.TrimSpace(priority)) {
	case "p0":
		return model.UnifiedSearchTag{Name: "P0", Tone: "danger"}, true
	case "p1":
		return model.UnifiedSearchTag{Name: "P1", Tone: "warning"}, true
	case "p2":
		return model.UnifiedSearchTag{Name: "P2", Tone: "info"}, true
	case "p3":
		return model.UnifiedSearchTag{Name: "P3", Tone: "muted"}, true
	default:
		return model.UnifiedSearchTag{}, false
	}
}

func decodeJSON(r *http.Request, dst any, maxBytes int64) error {
	defer r.Body.Close()
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBytes+1))
	if err != nil {
		return err
	}
	if int64(len(body)) > maxBytes {
		return errors.New("request body too large")
	}
	if len(bytes.TrimSpace(body)) == 0 {
		return nil
	}
	return json.Unmarshal(body, dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{
		"error":   code,
		"message": msg,
	})
}

func writeRepoError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, repo.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, repo.ErrForbidden):
		writeError(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, repo.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, repo.ErrQuotaExceeded):
		writeError(w, http.StatusTooManyRequests, "quota_exceeded", err.Error())
	case errors.Is(err, repo.ErrBadRequest):
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}
