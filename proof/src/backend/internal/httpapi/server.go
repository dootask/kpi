package httpapi

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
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

	"github.com/dootask/proof/internal/auth"
	"github.com/dootask/proof/internal/config"
	"github.com/dootask/proof/internal/media"
	"github.com/dootask/proof/internal/model"
	"github.com/dootask/proof/internal/repo"
	"github.com/dootask/proof/internal/static"
)

type Server struct {
	cfg     *config.Config
	auth    *auth.Authenticator
	repo    *repo.Repo
	static  *static.Handler
	handler http.Handler
}

func NewServer(cfg *config.Config, authenticator *auth.Authenticator, r *repo.Repo, staticHandler *static.Handler) *Server {
	s := &Server{
		cfg:    cfg,
		auth:   authenticator,
		repo:   r,
		static: staticHandler,
	}
	s.handler = s.buildRouter()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.handler.ServeHTTP(w, r)
}

func (s *Server) buildRouter() http.Handler {
	mux := http.NewServeMux()

	// Health
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /api/ping", s.withAuth(s.handlePing))

	// Identity, Departments, Dashboard, Storage & Templates
	mux.HandleFunc("GET /api/me", s.withAuth(s.handleMe))
	mux.HandleFunc("GET /api/departments", s.withAuth(s.handleDepartments))
	mux.HandleFunc("GET /api/dashboard", s.withAuth(s.handleDashboard))
	mux.HandleFunc("GET /api/storage", s.withAuth(s.handleStorage))
	mux.HandleFunc("POST /api/storage/cleanup", s.withAuth(s.handleStorageCleanup))
	mux.HandleFunc("GET /api/round-templates", s.withAuth(s.handleListRoundTemplates))
	mux.HandleFunc("GET /api/audit-logs", s.withAuth(s.handleAuditLogs))

	// Projects & Folders
	mux.HandleFunc("GET /api/projects", s.withAuth(s.handleListProjects))
	mux.HandleFunc("POST /api/projects", s.withAuth(s.handleCreateProject))
	mux.HandleFunc("GET /api/projects/{id}", s.withAuth(s.handleGetProject))
	mux.HandleFunc("PATCH /api/projects/{id}", s.withAuth(s.handleUpdateProject))
	mux.HandleFunc("GET /api/projects/{id}/folders", s.withAuth(s.handleListFolders))
	mux.HandleFunc("POST /api/projects/{id}/folders", s.withAuth(s.handleCreateFolder))
	mux.HandleFunc("GET /api/projects/{id}/export-bundle", s.withAuth(s.handleExportProjectBundle))

	// Assets & Versions
	mux.HandleFunc("GET /api/assets", s.withAuth(s.handleListAssets))
	mux.HandleFunc("GET /api/assets/{id}", s.withAuth(s.handleGetAsset))
	mux.HandleFunc("POST /api/assets/batch-archive", s.withAuth(s.handleBatchArchiveAssets))

	// Chunked Resumable Uploads
	mux.HandleFunc("POST /api/uploads/init", s.withAuth(s.handleUploadInit))
	mux.HandleFunc("GET /api/uploads/{id}", s.withAuth(s.handleGetUploadSession))
	mux.HandleFunc("PUT /api/uploads/{id}/chunks/{index}", s.withAuth(s.handleUploadChunk))
	mux.HandleFunc("POST /api/uploads/{id}/complete", s.withAuth(s.handleUploadComplete))

	// Versions: Media (Range-capable with per-request auth), Decisions, Carry-over, Exports
	mux.HandleFunc("GET /api/versions/{id}/media", s.handleVersionMedia)
	mux.HandleFunc("GET /api/versions/{id}/decisions", s.withAuth(s.handleVersionDecisions))
	mux.HandleFunc("POST /api/versions/{id}/carry-over", s.withAuth(s.handleCarryOver))
	mux.HandleFunc("GET /api/versions/{id}/annotations", s.withAuth(s.handleListAnnotations))
	mux.HandleFunc("POST /api/versions/{id}/annotations", s.withAuth(s.handleCreateAnnotation))
	mux.HandleFunc("GET /api/versions/{id}/annotations/export", s.withAuth(s.handleExportAnnotationsCSV))

	// Annotations & Replies
	mux.HandleFunc("PATCH /api/annotations/{id}", s.withAuth(s.handleUpdateAnnotation))
	mux.HandleFunc("POST /api/annotations/{id}/replies", s.withAuth(s.handleAddReply))
	mux.HandleFunc("POST /api/annotations/batch-assign", s.withAuth(s.handleBatchAssignAnnotations))

	// Review Rounds & Decisions
	mux.HandleFunc("GET /api/rounds", s.withAuth(s.handleListRounds))
	mux.HandleFunc("POST /api/rounds", s.withAuth(s.handleCreateRound))
	mux.HandleFunc("POST /api/rounds/draft", s.withAuth(s.handleDraftRound))
	mux.HandleFunc("GET /api/rounds/{id}", s.withAuth(s.handleGetRound))
	mux.HandleFunc("POST /api/rounds/{id}/decision", s.withAuth(s.handleRoundDecision))
	mux.HandleFunc("POST /api/rounds/{id}/lock", s.withAuth(s.handleLockRound))

	// Share Links (internal management)
	mux.HandleFunc("GET /api/share-links", s.withAuth(s.handleListShareLinks))
	mux.HandleFunc("POST /api/share-links", s.withAuth(s.handleCreateShareLink))
	mux.HandleFunc("POST /api/share-links/{id}/revoke", s.withAuth(s.handleRevokeShareLink))

	// Federated Unified Search
	mux.HandleFunc("GET /api/unified-search", s.withAuth(s.handleUnifiedSearch))

	// External Guest Share Endpoints (strictly external visibility, per-request revocation check)
	mux.HandleFunc("GET /api/public/share/{token}", s.handlePublicShareDetail)
	mux.HandleFunc("GET /api/public/share/{token}/media", s.handlePublicShareMedia)
	mux.HandleFunc("GET /api/public/share/{token}/annotations", s.handlePublicShareAnnotations)
	mux.HandleFunc("POST /api/public/share/{token}/annotations", s.handlePublicCreateAnnotation)
	mux.HandleFunc("POST /api/public/share/{token}/annotations/{annId}/replies", s.handlePublicAddReply)
	mux.HandleFunc("GET /api/public/share/{token}/export", s.handlePublicExportAnnotations)

	// Static SPA fallback
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Strip /apps/proof prefix if hit directly without nginx stripping
		if strings.HasPrefix(r.URL.Path, "/apps/proof/api/") {
			r2 := r.Clone(r.Context())
			r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/proof")
			mux.ServeHTTP(w, r2)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			mux.ServeHTTP(w, r)
			return
		}
		if s.static != nil {
			s.static.ServeHTTP(w, r)
			return
		}
		http.NotFound(w, r)
	})
}

func (s *Server) withAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := s.auth.ResolveRequestUser(r)
		if user == nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		next(w, r.WithContext(auth.WithUser(r.Context(), user)))
	}
}

func writeJSON(w http.ResponseWriter, code int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, code int, errCode, msg string) {
	writeJSON(w, code, map[string]any{
		"error":   errCode,
		"message": msg,
	})
}

func writeRepoError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, repo.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, repo.ErrForbidden):
		writeError(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, repo.ErrShareRevoked):
		writeError(w, http.StatusGone, "share_revoked", "This review link is no longer available.")
	case errors.Is(err, repo.ErrPasscodeRequired):
		writeError(w, http.StatusForbidden, "passcode_required", "Valid passcode required.")
	case errors.Is(err, repo.ErrQuotaExceeded), errors.Is(err, repo.ErrFileTooLarge):
		writeError(w, http.StatusRequestEntityTooLarge, "quota_exceeded", err.Error())
	case errors.Is(err, repo.ErrVersionLocked):
		writeError(w, http.StatusConflict, "version_locked", err.Error())
	case errors.Is(err, repo.ErrStaleVersion):
		writeError(w, http.StatusConflict, "stale_version", err.Error())
	case errors.Is(err, repo.ErrLockGateFailed):
		writeError(w, http.StatusConflict, "lock_gate_failed", err.Error())
	case errors.Is(err, repo.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, repo.ErrBadRequest), errors.Is(err, media.ErrActiveContentRejected), errors.Is(err, media.ErrUnsupportedMediaType):
		writeError(w, http.StatusUnprocessableEntity, "invalid_request", err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func decodeJSON(r *http.Request, dst any) error {
	defer r.Body.Close()
	dec := json.NewDecoder(io.LimitReader(r.Body, 4*1024*1024))
	return dec.Decode(dst)
}

func (s *Server) decorateVersionMediaURL(v *model.Version, userID int64) {
	if v == nil {
		return
	}
	ticket := s.auth.SignMediaTicket(userID, v.ID, 30*time.Minute)
	v.MediaURL = fmt.Sprintf("/apps/proof/api/versions/%s/media?ticket=%s", v.ID, ticket)
}

// --- Handlers ---

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"app":     "proof",
		"version": s.cfg.Version,
	})
}

func (s *Server) handlePing(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"user_id": u.ID,
		"name":    u.Nickname,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	st, _ := s.repo.GetStorageStatus()
	writeJSON(w, http.StatusOK, map[string]any{
		"user":    u,
		"storage": st,
		"version": s.cfg.Version,
	})
}

func (s *Server) handleDepartments(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	depts := s.auth.FetchDepartments(u.Token, u)
	writeJSON(w, http.StatusOK, map[string]any{"departments": depts})
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	stats, err := s.repo.GetDashboard(u)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

func (s *Server) handleStorage(w http.ResponseWriter, _ *http.Request) {
	st, err := s.repo.GetStorageStatus()
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleStorageCleanup(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	if !u.IsAdmin {
		writeError(w, http.StatusForbidden, "forbidden", "Admin privileges required")
		return
	}
	expired, orphans := s.repo.CleanupExpiredUploadsAndOrphans()
	st, _ := s.repo.GetStorageStatus()
	writeJSON(w, http.StatusOK, map[string]any{
		"expired_sessions_removed": expired,
		"orphan_blobs_removed":     orphans,
		"storage":                  st,
	})
}

func (s *Server) handleListRoundTemplates(w http.ResponseWriter, _ *http.Request) {
	list, err := s.repo.ListRoundTemplates()
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"templates": list})
}

func (s *Server) handleAuditLogs(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	pid := r.URL.Query().Get("project_id")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	logs, err := s.repo.ListAuditLogs(u, pid, limit)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"logs": logs})
}

// --- Projects & Folders ---

func (s *Server) handleListProjects(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	status := r.URL.Query().Get("status")
	list, err := s.repo.ListProjects(u, status)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"projects": list})
}

func (s *Server) handleCreateProject(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		Name             string                `json:"name"`
		Description      string                `json:"description"`
		DepartmentIDs    []int                 `json:"department_ids"`
		WatermarkEnabled bool                  `json:"watermark_enabled"`
		WatermarkText    string                `json:"watermark_text"`
		DownloadPolicy   string                `json:"download_policy"`
		StorageQuotaMB   int64                 `json:"storage_quota_mb"`
		Members          []model.ProjectMember `json:"members"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	p, err := s.repo.CreateProject(u, repo.CreateProjectInput{
		Name:             body.Name,
		Description:      body.Description,
		DepartmentIDs:    body.DepartmentIDs,
		WatermarkEnabled: body.WatermarkEnabled,
		WatermarkText:    body.WatermarkText,
		DownloadPolicy:   body.DownloadPolicy,
		StorageQuotaMB:   body.StorageQuotaMB,
		Members:          body.Members,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"project": p})
}

func (s *Server) handleGetProject(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	p, err := s.repo.GetProject(u, r.PathValue("id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	folders, _ := s.repo.ListFolders(u, p.ID)
	assets, _ := s.repo.ListAssets(u, p.ID, "", "", "", "")
	writeJSON(w, http.StatusOK, map[string]any{
		"project": p,
		"folders": folders,
		"assets":  assets,
	})
}

func (s *Server) handleUpdateProject(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		Name             *string                `json:"name"`
		Description      *string                `json:"description"`
		DepartmentIDs    *[]int                 `json:"department_ids"`
		WatermarkEnabled *bool                  `json:"watermark_enabled"`
		WatermarkText    *string                `json:"watermark_text"`
		DownloadPolicy   *string                `json:"download_policy"`
		StorageQuotaMB   *int64                 `json:"storage_quota_mb"`
		Status           *string                `json:"status"`
		Members          *[]model.ProjectMember `json:"members"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	p, err := s.repo.UpdateProject(u, r.PathValue("id"), repo.UpdateProjectInput{
		Name:             body.Name,
		Description:      body.Description,
		DepartmentIDs:    body.DepartmentIDs,
		WatermarkEnabled: body.WatermarkEnabled,
		WatermarkText:    body.WatermarkText,
		DownloadPolicy:   body.DownloadPolicy,
		StorageQuotaMB:   body.StorageQuotaMB,
		Status:           body.Status,
		Members:          body.Members,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"project": p})
}

func (s *Server) handleListFolders(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	list, err := s.repo.ListFolders(u, r.PathValue("id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"folders": list})
}

func (s *Server) handleCreateFolder(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		ParentID string `json:"parent_id"`
		Name     string `json:"name"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	f, err := s.repo.CreateFolder(u, r.PathValue("id"), body.ParentID, body.Name)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"folder": f})
}

func (s *Server) handleExportProjectBundle(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	proj, err := s.repo.GetProject(u, r.PathValue("id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	assets, err := s.repo.ListAssets(u, proj.ID, "", "", "all", "")
	if err != nil {
		writeRepoError(w, err)
		return
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	includeOriginals := proj.DownloadPolicy != model.DownloadDisabled || s.repo.CanManageProject(u, proj.ID)

	for _, a := range assets {
		full, err := s.repo.GetAsset(u, a.ID)
		if err != nil {
			continue
		}
		for _, v := range full.Versions {
			anns, _ := s.repo.ListAnnotations(v.ID, true, "", "", 0)
			if jf, err := zw.Create(fmt.Sprintf("%s_v%d_annotations.json", a.Code, v.VersionNum)); err == nil {
				_ = json.NewEncoder(jf).Encode(anns)
			}
			if includeOriginals {
				if raw, err := os.ReadFile(s.repo.BlobPath(v.FileKey)); err == nil {
					if af, err := zw.Create(fmt.Sprintf("originals/%s_v%d_%s", a.Code, v.VersionNum, filepath.Base(v.OriginalFilename))); err == nil {
						_, _ = af.Write(raw)
					}
				}
			}
		}
	}
	_ = zw.Close()

	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-proofing-bundle.zip"`, proj.Code))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buf.Bytes())
}

// --- Assets ---

func (s *Server) handleListAssets(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	list, err := s.repo.ListAssets(u, q.Get("project_id"), q.Get("folder_id"), q.Get("media_kind"), q.Get("status"), q.Get("q"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"assets": list})
}

func (s *Server) handleGetAsset(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.repo.GetAsset(u, r.PathValue("id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	for i := range a.Versions {
		s.decorateVersionMediaURL(&a.Versions[i], u.ID)
	}
	proj, _ := s.repo.GetProject(u, a.ProjectID)
	rounds, _ := s.repo.ListReviewRounds(u, a.ProjectID, a.ID, "all", "", 0)
	writeJSON(w, http.StatusOK, map[string]any{
		"asset":   a,
		"project": proj,
		"rounds":  rounds,
	})
}

func (s *Server) handleBatchArchiveAssets(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		AssetIDs []string `json:"asset_ids"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	n, err := s.repo.ArchiveAssetsBatch(u, body.AssetIDs)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"archived": n})
}

// --- Chunked Uploads ---

func (s *Server) handleUploadInit(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		ProjectID      string `json:"project_id"`
		FolderID       string `json:"folder_id"`
		AssetID        string `json:"asset_id"`
		Filename       string `json:"filename"`
		MimeType       string `json:"mime_type"`
		TotalSize      int64  `json:"total_size"`
		ChunkSize      int64  `json:"chunk_size"`
		ExpectedSHA256 string `json:"expected_sha256"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	sess, err := s.repo.InitUploadSession(u, repo.InitUploadInput{
		ProjectID:      body.ProjectID,
		FolderID:       body.FolderID,
		AssetID:        body.AssetID,
		Filename:       body.Filename,
		MimeType:       body.MimeType,
		TotalSize:      body.TotalSize,
		ChunkSize:      body.ChunkSize,
		ExpectedSHA256: body.ExpectedSHA256,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"session": sess})
}

func (s *Server) handleGetUploadSession(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	sess, err := s.repo.GetUploadSession(u, r.PathValue("id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"session": sess})
}

func (s *Server) handleUploadChunk(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	idx, err := strconv.Atoi(r.PathValue("index"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_index", "Chunk index must be an integer")
		return
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, 11*1024*1024))
	if err != nil {
		writeError(w, http.StatusBadRequest, "read_error", "Failed to read chunk")
		return
	}
	sess, err := s.repo.UploadChunk(u, r.PathValue("id"), idx, data)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"session": sess})
}

func (s *Server) handleUploadComplete(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		AttachAssetID string              `json:"attach_asset_id"`
		AssetName     string              `json:"asset_name"`
		FolderID      string              `json:"folder_id"`
		Notes         string              `json:"notes"`
		DurationMS    int64               `json:"duration_ms"`
		Width         int                 `json:"width"`
		Height        int                 `json:"height"`
		PDFMeta       []model.PDFPageMeta `json:"pdf_meta"`
		CarryOverOpen bool                `json:"carry_over_open"`
	}
	_ = decodeJSON(r, &body)
	asset, ver, err := s.repo.CompleteUploadSession(u, r.PathValue("id"), repo.CompleteUploadInput{
		AttachAssetID: body.AttachAssetID,
		AssetName:     body.AssetName,
		FolderID:      body.FolderID,
		Notes:         body.Notes,
		DurationMS:    body.DurationMS,
		Width:         body.Width,
		Height:        body.Height,
		PDFMeta:       body.PDFMeta,
		CarryOverOpen: body.CarryOverOpen,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	s.decorateVersionMediaURL(ver, u.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"asset":   asset,
		"version": ver,
	})
}

// --- Media Serving (Range-capable, Per-Request Auth) ---

func (s *Server) handleVersionMedia(w http.ResponseWriter, r *http.Request) {
	verID := r.PathValue("id")
	var user *model.User
	if auth.ExtractBearerToken(r) != "" {
		user = s.auth.ResolveRequestUser(r)
	}
	v, projectID, err := s.repo.GetVersionByID(verID)
	if err != nil {
		writeRepoError(w, err)
		return
	}

	if user != nil {
		if ok, _ := s.repo.HasProjectAccess(user, projectID); !ok {
			writeError(w, http.StatusForbidden, "forbidden", "Access denied")
			return
		}
	} else {
		ticket := r.URL.Query().Get("ticket")
		uid, ok := s.auth.VerifyMediaTicket(ticket, verID)
		if !ok {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Valid authorization or media ticket required")
			return
		}
		synthetic := &model.User{ID: uid}
		if allowed, _ := s.repo.HasProjectAccess(synthetic, projectID); !allowed {
			writeError(w, http.StatusForbidden, "forbidden", "Access denied")
			return
		}
	}

	isDownload := r.URL.Query().Get("download") == "1"
	if isDownload && user != nil {
		proj, err := s.repo.GetProject(user, projectID)
		if err == nil && proj.DownloadPolicy == model.DownloadDisabled && !s.repo.CanManageProject(user, projectID) {
			writeError(w, http.StatusForbidden, "download_disabled", "Downloading original assets is disabled for this project")
			return
		}
	}

	s.serveBlobWithRange(w, r, v, isDownload)
}

func (s *Server) serveBlobWithRange(w http.ResponseWriter, r *http.Request, v *model.Version, asAttachment bool) {
	fullPath := s.repo.BlobPath(v.FileKey)
	f, err := os.Open(fullPath)
	if err != nil {
		writeError(w, http.StatusNotFound, "media_missing", "Media file not found")
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		writeError(w, http.StatusNotFound, "media_missing", "Media file not found")
		return
	}
	w.Header().Set("Content-Type", v.MimeType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	if asAttachment {
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filepath.Base(v.OriginalFilename)))
	}
	http.ServeContent(w, r, filepath.Base(v.OriginalFilename), st.ModTime(), f)
}

// --- Annotations & Decisions ---

func (s *Server) handleVersionDecisions(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	v, projectID, err := s.repo.GetVersionByID(r.PathValue("id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if ok, _ := s.repo.HasProjectAccess(u, projectID); !ok {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	logs, err := s.repo.ListDecisionLogs(v.ID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	rounds, _ := s.repo.ListReviewRounds(u, projectID, v.AssetID, "all", "", 0)
	writeJSON(w, http.StatusOK, map[string]any{
		"version":   v,
		"decisions": logs,
		"rounds":    rounds,
	})
}

func (s *Server) handleCarryOver(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		SourceVersionID string `json:"source_version_id"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	anns, err := s.repo.CarryOverAnnotations(u, r.PathValue("id"), body.SourceVersionID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"annotations": anns})
}

func (s *Server) handleListAnnotations(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	verID := r.PathValue("id")
	_, projectID, err := s.repo.GetVersionByID(verID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if ok, _ := s.repo.HasProjectAccess(u, projectID); !ok {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	q := r.URL.Query()
	assigneeID, _ := strconv.ParseInt(q.Get("assignee_id"), 10, 64)
	list, err := s.repo.ListAnnotations(verID, true, q.Get("status"), q.Get("visibility"), assigneeID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"annotations": list,
		"total":       len(list),
	})
}

func (s *Server) handleCreateAnnotation(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	verID := r.PathValue("id")
	_, projectID, err := s.repo.GetVersionByID(verID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if ok, _ := s.repo.HasProjectAccess(u, projectID); !ok {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	var body struct {
		RoundID        string        `json:"round_id"`
		Visibility     string        `json:"visibility"`
		ShapeType      string        `json:"shape_type"`
		PageNum        int           `json:"page_num"`
		X              float64       `json:"x"`
		Y              float64       `json:"y"`
		W              float64       `json:"w"`
		H              float64       `json:"h"`
		Points         []model.Point `json:"points"`
		PDFRotation    int           `json:"pdf_rotation"`
		PDFCropBox     []float64     `json:"pdf_crop_box"`
		TimeStartMS    *int64        `json:"time_start_ms"`
		TimeEndMS      *int64        `json:"time_end_ms"`
		Body           string        `json:"body"`
		IsBlocking     bool          `json:"is_blocking"`
		AssigneeID     int64         `json:"assignee_id"`
		AssigneeName   string        `json:"assignee_name"`
		AttachmentName string        `json:"attachment_name"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ann, err := s.repo.CreateAnnotation(u.ID, u.Nickname, u.Avatar, false, repo.CreateAnnotationInput{
		VersionID:      verID,
		RoundID:        body.RoundID,
		Visibility:     body.Visibility,
		ShapeType:      body.ShapeType,
		PageNum:        body.PageNum,
		X:              body.X,
		Y:              body.Y,
		W:              body.W,
		H:              body.H,
		Points:         body.Points,
		PDFRotation:    body.PDFRotation,
		PDFCropBox:     body.PDFCropBox,
		TimeStartMS:    body.TimeStartMS,
		TimeEndMS:      body.TimeEndMS,
		Body:           body.Body,
		IsBlocking:     body.IsBlocking,
		AssigneeID:     body.AssigneeID,
		AssigneeName:   body.AssigneeName,
		AttachmentName: body.AttachmentName,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"annotation": ann})
}

func (s *Server) handleUpdateAnnotation(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		Body            *string  `json:"body"`
		Status          *string  `json:"status"`
		Visibility      *string  `json:"visibility"`
		IsBlocking      *bool    `json:"is_blocking"`
		AssigneeID      *int64   `json:"assignee_id"`
		AssigneeName    *string  `json:"assignee_name"`
		LinkedTaskID    *int64   `json:"linked_task_id"`
		X               *float64 `json:"x"`
		Y               *float64 `json:"y"`
		W               *float64 `json:"w"`
		H               *float64 `json:"h"`
		TimeStartMS     *int64   `json:"time_start_ms"`
		TimeEndMS       *int64   `json:"time_end_ms"`
		NeedsReposition *bool    `json:"needs_reposition"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	ann, err := s.repo.UpdateAnnotation(u, r.PathValue("id"), repo.UpdateAnnotationInput{
		Body:            body.Body,
		Status:          body.Status,
		Visibility:      body.Visibility,
		IsBlocking:      body.IsBlocking,
		AssigneeID:      body.AssigneeID,
		AssigneeName:    body.AssigneeName,
		LinkedTaskID:    body.LinkedTaskID,
		X:               body.X,
		Y:               body.Y,
		W:               body.W,
		H:               body.H,
		TimeStartMS:     body.TimeStartMS,
		TimeEndMS:       body.TimeEndMS,
		NeedsReposition: body.NeedsReposition,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"annotation": ann})
}

func (s *Server) handleBatchAssignAnnotations(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		AnnotationIDs []string `json:"annotation_ids"`
		AssigneeID    int64    `json:"assignee_id"`
		AssigneeName  string   `json:"assignee_name"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	n, err := s.repo.BatchAssignAnnotations(u, body.AnnotationIDs, body.AssigneeID, body.AssigneeName)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"updated": n})
}

func (s *Server) handleAddReply(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	ann, err := s.repo.GetAnnotationByID(r.PathValue("id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	_, projectID, err := s.repo.GetVersionByID(ann.VersionID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if ok, _ := s.repo.HasProjectAccess(u, projectID); !ok {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	var body struct {
		Body     string  `json:"body"`
		Mentions []int64 `json:"mentions"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	rep, err := s.repo.AddAnnotationReply(u.ID, u.Nickname, u.Avatar, false, ann.ID, body.Body, body.Mentions)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"reply": rep})
}

func (s *Server) handleExportAnnotationsCSV(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	verID := r.PathValue("id")
	v, projectID, err := s.repo.GetVersionByID(verID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if ok, _ := s.repo.HasProjectAccess(u, projectID); !ok {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	// Optional external_only=1 export strips internal comments & counts completely
	includeInternal := r.URL.Query().Get("external_only") != "1"
	list, err := s.repo.ListAnnotations(verID, includeInternal, r.URL.Query().Get("status"), "", 0)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeAnnotationsCSV(w, v, list, includeInternal)
}

func writeAnnotationsCSV(w http.ResponseWriter, v *model.Version, list []model.Annotation, includeVisibilityCol bool) {
	var buf bytes.Buffer
	// UTF-8 BOM for Excel compatibility
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	cw := csv.NewWriter(&buf)
	header := []string{"#", "Status", "Blocking", "Page", "TimeStartMS", "TimeEndMS", "Author", "Assignee", "NeedsReposition", "Body", "CreatedAt"}
	if includeVisibilityCol {
		header = append(header, "Visibility")
	}
	_ = cw.Write(header)
	for _, a := range list {
		t0, t1 := "", ""
		if a.TimeStartMS != nil {
			t0 = strconv.FormatInt(*a.TimeStartMS, 10)
		}
		if a.TimeEndMS != nil {
			t1 = strconv.FormatInt(*a.TimeEndMS, 10)
		}
		row := []string{
			strconv.Itoa(a.Number),
			a.Status,
			strconv.FormatBool(a.IsBlocking),
			strconv.Itoa(a.PageNum),
			t0,
			t1,
			media.SanitizeCSVCell(a.AuthorName),
			media.SanitizeCSVCell(a.AssigneeName),
			strconv.FormatBool(a.NeedsReposition),
			media.SanitizeCSVCell(a.Body),
			a.CreatedAt,
		}
		if includeVisibilityCol {
			row = append(row, a.Visibility)
		}
		_ = cw.Write(row)
	}
	cw.Flush()

	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="proof-v%d-annotations.csv"`, v.VersionNum))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buf.Bytes())
}

// --- Review Rounds ---

func (s *Server) handleListRounds(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	var pendingUID int64
	if q.Get("mine") == "1" || q.Get("pending_me") == "1" {
		pendingUID = u.ID
	}
	list, err := s.repo.ListReviewRounds(u, q.Get("project_id"), q.Get("asset_id"), q.Get("status"), q.Get("stage"), pendingUID)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rounds": list})
}

func (s *Server) handleCreateRound(w http.ResponseWriter, r *http.Request) {
	s.createRoundImpl(w, r, model.StatusInReview)
}

func (s *Server) handleDraftRound(w http.ResponseWriter, r *http.Request) {
	s.createRoundImpl(w, r, "draft")
}

func (s *Server) createRoundImpl(w http.ResponseWriter, r *http.Request, defaultStatus string) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		ProjectID       string               `json:"project_id"`
		AssetID         string               `json:"asset_id"`
		VersionID       string               `json:"version_id"`
		Name            string               `json:"name"`
		Stage           string               `json:"stage"`
		StageOrder      int                  `json:"stage_order"`
		DueAt           string               `json:"due_at"`
		Status          string               `json:"status"`
		ExternalSummary string               `json:"external_summary"`
		Reviewers       []repo.ReviewerInput `json:"reviewers"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	st := body.Status
	if st == "" || defaultStatus == "draft" {
		st = defaultStatus
	}
	rr, err := s.repo.CreateReviewRound(u, repo.CreateRoundInput{
		ProjectID:       body.ProjectID,
		AssetID:         body.AssetID,
		VersionID:       body.VersionID,
		Name:            body.Name,
		Stage:           body.Stage,
		StageOrder:      body.StageOrder,
		DueAt:           body.DueAt,
		Status:          st,
		ExternalSummary: body.ExternalSummary,
		Reviewers:       body.Reviewers,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"round": rr})
}

func (s *Server) handleGetRound(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	rr, err := s.repo.GetReviewRound(u, r.PathValue("id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	v, _, _ := s.repo.GetVersionByID(rr.VersionID)
	s.decorateVersionMediaURL(v, u.ID)
	decisions, _ := s.repo.ListDecisionLogs(rr.VersionID)
	shares, _ := s.repo.ListShareLinks(u, rr.ProjectID, rr.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"round":       rr,
		"version":     v,
		"decisions":   decisions,
		"share_links": shares,
	})
}

func (s *Server) handleRoundDecision(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		VersionID string `json:"version_id"`
		Action    string `json:"action"`
		Note      string `json:"note"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	rr, err := s.repo.SubmitDecision(u, r.PathValue("id"), body.VersionID, body.Action, body.Note)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"round": rr})
}

func (s *Server) handleLockRound(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		Note string `json:"note"`
	}
	_ = decodeJSON(r, &body)
	rr, err := s.repo.LockReviewRound(u, r.PathValue("id"), body.Note)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"round": rr})
}

// --- Share Links (Internal Management) ---

func (s *Server) handleListShareLinks(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	list, err := s.repo.ListShareLinks(u, r.URL.Query().Get("project_id"), r.URL.Query().Get("round_id"))
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"share_links": list})
}

func (s *Server) handleCreateShareLink(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var body struct {
		RoundID        string `json:"round_id"`
		Label          string `json:"label"`
		AllowComment   bool   `json:"allow_comment"`
		AllowDownload  bool   `json:"allow_download"`
		SingleUse      bool   `json:"single_use"`
		Passcode       string `json:"passcode"`
		ExpiresInHours int    `json:"expires_in_hours"`
		AllowedOrigins string `json:"allowed_origins"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	link, err := s.repo.CreateShareLink(u, repo.CreateShareLinkInput{
		RoundID:        body.RoundID,
		Label:          body.Label,
		AllowComment:   body.AllowComment,
		AllowDownload:  body.AllowDownload,
		SingleUse:      body.SingleUse,
		Passcode:       body.Passcode,
		ExpiresInHours: body.ExpiresInHours,
		AllowedOrigins: body.AllowedOrigins,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"share_link": link})
}

func (s *Server) handleRevokeShareLink(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	if err := s.repo.RevokeShareLink(u, r.PathValue("id")); err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"revoked": true})
}

// --- Public External Share Endpoints (Zero Internal Leakage & Immediate Revocation Enforcement) ---

func applyPublicSecurityHeaders(w http.ResponseWriter, allowedOrigins string) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	if strings.TrimSpace(allowedOrigins) != "" {
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'self' "+strings.TrimSpace(allowedOrigins))
	}
}

func (s *Server) handlePublicShareDetail(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.Header.Get("X-Share-Passcode")
	if passcode == "" {
		passcode = r.URL.Query().Get("passcode")
	}
	link, rr, v, proj, err := s.repo.ValidateShareToken(token, passcode, true)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	applyPublicSecurityHeaders(w, link.AllowedOrigins)

	// Strictly query ONLY external annotations — never compute or expose internal counts!
	extAnns, err := s.repo.ListAnnotations(v.ID, false, "", "", 0)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	openExt := 0
	for _, a := range extAnns {
		if a.Status == "open" {
			openExt++
		}
	}

	mediaURL := fmt.Sprintf("/apps/proof/api/public/share/%s/media", token)
	if passcode != "" {
		mediaURL += "?passcode=" + passcode
	}

	// Minimal safe projection (no internal member directory, no department IDs, no internal counts)
	writeJSON(w, http.StatusOK, map[string]any{
		"share": map[string]any{
			"label":          link.Label,
			"allow_comment":  link.AllowComment,
			"allow_download": link.AllowDownload,
			"expires_at":     link.ExpiresAt,
		},
		"project": map[string]any{
			"name":              proj.Name,
			"watermark_enabled": proj.WatermarkEnabled,
			"watermark_text":    proj.WatermarkText,
		},
		"round": map[string]any{
			"code":             rr.Code,
			"name":             rr.Name,
			"stage":            rr.Stage,
			"status":           rr.Status,
			"due_at":           rr.DueAt,
			"external_summary": rr.ExternalSummary,
			"asset_name":       rr.AssetName,
			"version_num":      rr.VersionNum,
		},
		"version": map[string]any{
			"id":                v.ID,
			"version_num":       v.VersionNum,
			"original_filename": v.OriginalFilename,
			"mime_type":         v.MimeType,
			"media_kind":        v.MediaKind,
			"width":             v.Width,
			"height":            v.Height,
			"duration_ms":       v.DurationMS,
			"page_count":        v.PageCount,
			"pdf_meta":          v.PDFMeta,
			"status":            v.Status,
			"media_url":         mediaURL,
		},
		"annotations": extAnns,
		"summary": map[string]any{
			"total_annotations": len(extAnns),
			"open_annotations":  openExt,
		},
	})
}

func (s *Server) handlePublicShareMedia(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.Header.Get("X-Share-Passcode")
	if passcode == "" {
		passcode = r.URL.Query().Get("passcode")
	}
	// Re-validate link on EVERY media / Range request without consuming single-use counter
	link, _, v, _, err := s.repo.ValidateShareToken(token, passcode, false)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	isDownload := r.URL.Query().Get("download") == "1"
	if isDownload && !link.AllowDownload {
		writeError(w, http.StatusForbidden, "download_disabled", "Downloading original media is not permitted on this review link")
		return
	}
	s.serveBlobWithRange(w, r, v, isDownload)
}

func (s *Server) handlePublicShareAnnotations(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.Header.Get("X-Share-Passcode")
	if passcode == "" {
		passcode = r.URL.Query().Get("passcode")
	}
	link, _, v, _, err := s.repo.ValidateShareToken(token, passcode, false)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	applyPublicSecurityHeaders(w, link.AllowedOrigins)
	list, err := s.repo.ListAnnotations(v.ID, false, r.URL.Query().Get("status"), "", 0)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"annotations": list,
		"total":       len(list),
	})
}

func (s *Server) handlePublicCreateAnnotation(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.Header.Get("X-Share-Passcode")
	if passcode == "" {
		passcode = r.URL.Query().Get("passcode")
	}
	link, rr, v, _, err := s.repo.ValidateShareToken(token, passcode, false)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if !link.AllowComment {
		writeError(w, http.StatusForbidden, "comments_disabled", "Commenting is disabled for this share link")
		return
	}
	var body struct {
		GuestName   string        `json:"guest_name"`
		ShapeType   string        `json:"shape_type"`
		PageNum     int           `json:"page_num"`
		X           float64       `json:"x"`
		Y           float64       `json:"y"`
		W           float64       `json:"w"`
		H           float64       `json:"h"`
		Points      []model.Point `json:"points"`
		PDFRotation int           `json:"pdf_rotation"`
		PDFCropBox  []float64     `json:"pdf_crop_box"`
		TimeStartMS *int64        `json:"time_start_ms"`
		TimeEndMS   *int64        `json:"time_end_ms"`
		Body        string        `json:"body"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	guestName := strings.TrimSpace(body.GuestName)
	if guestName == "" {
		guestName = "External Guest"
	}
	ann, err := s.repo.CreateAnnotation(0, guestName+" (Unverified)", "", true, repo.CreateAnnotationInput{
		VersionID:   v.ID,
		RoundID:     rr.ID,
		Visibility:  model.VisibilityExternal, // forced external
		ShapeType:   body.ShapeType,
		PageNum:     body.PageNum,
		X:           body.X,
		Y:           body.Y,
		W:           body.W,
		H:           body.H,
		Points:      body.Points,
		PDFRotation: body.PDFRotation,
		PDFCropBox:  body.PDFCropBox,
		TimeStartMS: body.TimeStartMS,
		TimeEndMS:   body.TimeEndMS,
		Body:        body.Body,
	})
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"annotation": ann})
}

func (s *Server) handlePublicAddReply(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.Header.Get("X-Share-Passcode")
	if passcode == "" {
		passcode = r.URL.Query().Get("passcode")
	}
	link, _, v, _, err := s.repo.ValidateShareToken(token, passcode, false)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if !link.AllowComment {
		writeError(w, http.StatusForbidden, "comments_disabled", "Commenting is disabled for this share link")
		return
	}
	ann, err := s.repo.GetAnnotationByID(r.PathValue("annId"))
	if err != nil || ann.VersionID != v.ID || ann.Visibility != model.VisibilityExternal {
		writeError(w, http.StatusNotFound, "not_found", "Annotation not found")
		return
	}
	var body struct {
		GuestName string `json:"guest_name"`
		Body      string `json:"body"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
		return
	}
	guestName := strings.TrimSpace(body.GuestName)
	if guestName == "" {
		guestName = "External Guest"
	}
	rep, err := s.repo.AddAnnotationReply(0, guestName+" (Unverified)", "", true, ann.ID, body.Body, nil)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"reply": rep})
}

func (s *Server) handlePublicExportAnnotations(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.Header.Get("X-Share-Passcode")
	if passcode == "" {
		passcode = r.URL.Query().Get("passcode")
	}
	_, _, v, _, err := s.repo.ValidateShareToken(token, passcode, false)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	// Strictly external annotations ONLY — zero internal annotations or internal counts
	list, err := s.repo.ListAnnotations(v.ID, false, "", "", 0)
	if err != nil {
		writeRepoError(w, err)
		return
	}
	if r.URL.Query().Get("format") == "json" {
		writeJSON(w, http.StatusOK, map[string]any{
			"version_num": v.VersionNum,
			"total":       len(list),
			"annotations": list,
		})
		return
	}
	writeAnnotationsCSV(w, v, list, false)
}
