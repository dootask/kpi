package httpapi

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dootask/paperless/internal/auth"
	"github.com/dootask/paperless/internal/config"
	"github.com/dootask/paperless/internal/model"
	"github.com/dootask/paperless/internal/service"
	"github.com/dootask/paperless/internal/static"
)

type Server struct {
	svc    *service.Service
	auth   *auth.Authenticator
	cfg    *config.Config
	static *static.Handler

	rlMu sync.Mutex
	rl   map[string][]time.Time
}

func NewServer(svc *service.Service, authenticator *auth.Authenticator, cfg *config.Config) *Server {
	return &Server{
		svc:    svc,
		auth:   authenticator,
		cfg:    cfg,
		static: static.NewHandler(cfg.StaticDir),
		rl:     make(map[string][]time.Time),
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	// Health
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{
			"status":  "ok",
			"app":     "paperless",
			"version": s.cfg.Version,
			"fts5":    s.svc.Store.HasFTS5,
		})
	})

	// Public Share View (no auth required, rate-limited, no-store, no-referrer)
	mux.HandleFunc("GET /api/public/shares/{token}", s.handlePublicShareGet)
	mux.HandleFunc("POST /api/public/shares/{token}/verify", s.handlePublicShareVerify)

	// Authenticated API
	mux.HandleFunc("GET /api/me", s.requireAuth(s.handleMe))
	mux.HandleFunc("GET /api/dashboard", s.requireAuth(s.handleDashboard))
	mux.HandleFunc("GET /api/departments", s.requireAuth(s.handleDepartments))

	// Search & OCR
	mux.HandleFunc("GET /api/search", s.requireAuth(s.handleSearch))
	mux.HandleFunc("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))
	mux.HandleFunc("GET /api/ocr/queue", s.requireAuth(s.handleOCRQueue))

	// Documents & Revisions
	mux.HandleFunc("GET /api/documents", s.requireAuth(s.handleListDocuments))
	mux.HandleFunc("POST /api/documents", s.requireAuth(s.handleCreateDocument))
	mux.HandleFunc("GET /api/documents/{id}", s.requireAuth(s.handleGetDocument))
	mux.HandleFunc("PATCH /api/documents/{id}", s.requireAuth(s.handleUpdateDocument))
	mux.HandleFunc("POST /api/documents/{id}/revisions", s.requireAuth(s.handleCreateRevision))
	mux.HandleFunc("POST /api/documents/{id}/transfer-owner", s.requireAuth(s.handleTransferOwner))
	mux.HandleFunc("POST /api/documents/{id}/renewal-task", s.requireAuth(s.handleLinkRenewalTask))
	mux.HandleFunc("POST /api/documents/{id}/holds", s.requireAuth(s.handleCreateHold))
	mux.HandleFunc("POST /api/documents/{id}/destroy", s.requireAuth(s.handleDestroyDocument))

	// Page Text & Index
	mux.HandleFunc("GET /api/revisions/{id}/pages", s.requireAuth(s.handleListPages))
	mux.HandleFunc("PUT /api/revisions/{id}/pages/{pageNo}", s.requireAuth(s.handleSavePageText))
	mux.HandleFunc("POST /api/revisions/{id}/reindex", s.requireAuth(s.handleReindexRevision))

	// Inbox & Files
	mux.HandleFunc("POST /api/inbox/upload", s.requireAuth(s.handleInboxUpload))
	mux.HandleFunc("POST /api/inbox/merge", s.requireAuth(s.handleInboxMerge))
	mux.HandleFunc("POST /api/inbox/check-duplicate", s.requireAuth(s.handleCheckDuplicate))
	mux.HandleFunc("GET /api/files/{id}/preview", s.requireAuth(s.handleFilePreview))
	mux.HandleFunc("GET /api/files/{id}/download", s.requireAuth(s.handleFileDownload))

	// Expiring Renewals
	mux.HandleFunc("GET /api/expiring", s.requireAuth(s.handleExpiring))

	// Custody & Loans
	mux.HandleFunc("GET /api/custody", s.requireAuth(s.handleListCustody))
	mux.HandleFunc("POST /api/custody/checkout", s.requireAuth(s.handleCheckout))
	mux.HandleFunc("POST /api/loans/{id}/renew", s.requireAuth(s.handleRenewLoan))
	mux.HandleFunc("POST /api/loans/{id}/return", s.requireAuth(s.handleReturnLoan))
	mux.HandleFunc("POST /api/loans/{id}/loss", s.requireAuth(s.handleLossLoan))

	// Electronic Access Grants & External Shares & Holds
	mux.HandleFunc("GET /api/access-grants", s.requireAuth(s.handleListAccessGrants))
	mux.HandleFunc("POST /api/access-grants", s.requireAuth(s.handleCreateAccessGrant))
	mux.HandleFunc("POST /api/access-grants/{id}/revoke", s.requireAuth(s.handleRevokeAccessGrant))
	mux.HandleFunc("POST /api/shares", s.requireAuth(s.handleCreateShare))
	mux.HandleFunc("POST /api/shares/{id}/revoke", s.requireAuth(s.handleRevokeShare))
	mux.HandleFunc("GET /api/holds", s.requireAuth(s.handleListHolds))
	mux.HandleFunc("POST /api/holds/{id}/release", s.requireAuth(s.handleReleaseHold))

	// Qualification Bundles
	mux.HandleFunc("POST /api/bundles/preview", s.requireAuth(s.handlePreviewBundle))
	mux.HandleFunc("GET /api/bundles", s.requireAuth(s.handleListBundles))
	mux.HandleFunc("POST /api/bundles", s.requireAuth(s.handleCreateBundle))
	mux.HandleFunc("GET /api/bundles/{id}/download", s.requireAuth(s.handleDownloadBundle))

	// Settings, Metadata, Import/Export & Audit
	mux.HandleFunc("GET /api/fonds", s.requireAuth(s.handleListFonds))
	mux.HandleFunc("POST /api/fonds", s.requireAuth(s.handleCreateFond))
	mux.HandleFunc("GET /api/templates", s.requireAuth(s.handleListTemplates))
	mux.HandleFunc("POST /api/templates", s.requireAuth(s.handleCreateTemplate))
	mux.HandleFunc("GET /api/tags", s.requireAuth(s.handleListTags))
	mux.HandleFunc("GET /api/role-bindings", s.requireAuth(s.handleListRoleBindings))
	mux.HandleFunc("POST /api/role-bindings", s.requireAuth(s.handleUpsertRoleBinding))
	mux.HandleFunc("DELETE /api/role-bindings/{id}", s.requireAuth(s.handleDeleteRoleBinding))
	mux.HandleFunc("GET /api/saved-views", s.requireAuth(s.handleListSavedViews))
	mux.HandleFunc("POST /api/saved-views", s.requireAuth(s.handleCreateSavedView))
	mux.HandleFunc("DELETE /api/saved-views/{id}", s.requireAuth(s.handleDeleteSavedView))
	mux.HandleFunc("GET /api/audit", s.requireAuth(s.handleAudit))
	mux.HandleFunc("GET /api/exports/documents.csv", s.requireAuth(s.handleExportCSV))
	mux.HandleFunc("GET /api/imports/csv/template", s.requireAuth(s.handleCSVTemplate))
	mux.HandleFunc("POST /api/imports/csv/preview", s.requireAuth(s.handleCSVPreview))
	mux.HandleFunc("POST /api/imports/csv/commit", s.requireAuth(s.handleCSVCommit))
	mux.HandleFunc("POST /api/storage/cleanup", s.requireAuth(s.handleStorageCleanup))

	// Static SPA fallback
	mux.Handle("/", s.static)

	return s.stripBasePath(mux)
}

func (s *Server) stripBasePath(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/apps/paperless/api/") {
			r2 := r.Clone(r.Context())
			r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/paperless")
			next.ServeHTTP(w, r2)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) requireAuth(fn func(http.ResponseWriter, *http.Request, *model.User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := s.auth.ResolveRequestUser(r)
		if user == nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{
				"error":   "unauthorized",
				"message": "Authentication required",
			})
			return
		}
		s.svc.EnrichUser(user)
		fn(w, r, user)
	}
}

func (s *Server) allowRateLimit(key string, limit int, window time.Duration) bool {
	now := time.Now()
	cutoff := now.Add(-window)
	s.rlMu.Lock()
	defer s.rlMu.Unlock()
	list := s.rl[key]
	kept := list[:0]
	for _, t := range list {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= limit {
		s.rl[key] = kept
		return false
	}
	s.rl[key] = append(kept, now)
	return true
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, err error) {
	if ae, ok := service.IsAppError(err); ok {
		writeJSON(w, ae.Status, ae)
		return
	}
	writeJSON(w, http.StatusInternalServerError, map[string]string{
		"error":   "internal_error",
		"message": err.Error(),
	})
}

func decodeJSON(r *http.Request, dst any) ([]byte, error) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 4*1024*1024))
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 {
		return raw, nil
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return raw, service.NewAppError(400, "invalid_json", "Invalid JSON request body")
	}
	return raw, nil
}

// Handlers

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request, user *model.User) {
	fonds, _ := s.svc.ListFonds(user)
	templates, _ := s.svc.ListTemplates()
	writeJSON(w, 200, map[string]any{
		"user":      user,
		"fonds":     fonds,
		"templates": templates,
		"storage":   s.svc.GetStorageStatus(),
		"version":   s.cfg.Version,
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request, user *model.User) {
	stats, err := s.svc.GetDashboard(user)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, stats)
}

func (s *Server) handleDepartments(w http.ResponseWriter, r *http.Request, user *model.User) {
	depts := s.auth.FetchDepartments(user.Token, user)
	writeJSON(w, 200, map[string]any{"departments": depts})
}

func parseDocFilter(r *http.Request) service.DocumentFilter {
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	pageSize, _ := strconv.Atoi(q.Get("page_size"))
	var tags []string
	if rawTags := strings.TrimSpace(q.Get("tags")); rawTags != "" {
		for _, p := range strings.Split(rawTags, ",") {
			if s := strings.TrimSpace(p); s != "" {
				tags = append(tags, s)
			}
		}
	}
	return service.DocumentFilter{
		Query:         q.Get("q"),
		Status:        q.Get("status"),
		FondID:        q.Get("fond_id"),
		Category:      q.Get("category"),
		SecurityLevel: q.Get("security_level"),
		ExpiryBucket:  q.Get("expiry_bucket"),
		OCRStatus:     q.Get("ocr_status"),
		CabinetCode:   q.Get("cabinet_code"),
		Tags:          tags,
		TagMode:       q.Get("tag_mode"),
		Sort:          q.Get("sort"),
		Page:          page,
		PageSize:      pageSize,
	}
}

func (s *Server) handleListDocuments(w http.ResponseWriter, r *http.Request, user *model.User) {
	f := parseDocFilter(r)
	docs, total, err := s.svc.ListDocuments(user, f)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{
		"documents": docs,
		"total":     total,
		"page":      max(1, f.Page),
	})
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request, user *model.User) {
	f := parseDocFilter(r)
	metadataOnly := strings.EqualFold(r.URL.Query().Get("metadata_only"), "true") || r.URL.Query().Get("metadata_only") == "1"
	hits, total, err := s.svc.SearchAuthorizedDocs(user, f.Query, f, metadataOnly)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{
		"query": f.Query,
		"hits":  hits,
		"total": total,
	})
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
		Cursor:      nil,
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	hits, _, err := s.svc.SearchAuthorizedDocs(user, term, service.DocumentFilter{
		Page:     1,
		PageSize: 200,
	}, false)
	if err != nil {
		writeErr(w, err)
		return
	}

	if offset >= len(hits) {
		writeJSON(w, http.StatusOK, resp)
		return
	}
	end := offset + limit
	if end < len(hits) {
		resp.IsPaginated = true
		nextCursor := strconv.Itoa(end)
		resp.Cursor = &nextCursor
	} else {
		end = len(hits)
	}

	for _, hit := range hits[offset:end] {
		d := hit.Document
		tags := make([]model.UnifiedSearchTag, 0, 3)

		if d.FondName != "" {
			tags = append(tags, model.UnifiedSearchTag{Name: d.FondName, Tone: "info"})
		}

		// Secondary status / clearance / expiry tag
		if d.SecurityLevel == model.SecuritySecret {
			lbl := "绝密"
			if isEN {
				lbl = "Secret"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "danger"})
		} else if d.SecurityLevel == model.SecurityConfidential {
			lbl := "机密"
			if isEN {
				lbl = "Confidential"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "warning"})
		} else if d.Status == model.DocStatusExpired || (d.DaysUntilExpiry != nil && *d.DaysUntilExpiry < 0) {
			lbl := "已过期"
			if isEN {
				lbl = "Expired"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "danger"})
		} else if d.DaysUntilExpiry != nil && *d.DaysUntilExpiry <= 30 {
			lbl := "即将到期"
			if isEN {
				lbl = "Expiring Soon"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "warning"})
		} else {
			stLabel, stTone := paperlessStatusTag(d.Status, isEN)
			tags = append(tags, model.UnifiedSearchTag{Name: stLabel, Tone: stTone})
		}

		// Optional 3rd tag: full-text match or doc number
		if len(tags) < 3 {
			if hit.MatchType == "fulltext" || hit.MatchType == "both" {
				lbl := "正文命中"
				if isEN {
					lbl = "Full-Text"
				}
				tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "info"})
			} else if d.DocNo != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: d.DocNo, Tone: "muted"})
			}
		}

		desc := buildPaperlessSearchDesc(hit)
		openQuery := map[string]any{"doc_id": d.ID}
		if len(hit.PageMatches) > 0 && hit.PageMatches[0].PageNo > 0 {
			openQuery["tab"] = "pages"
			openQuery["page"] = hit.PageMatches[0].PageNo
		}

		resp.Entries = append(resp.Entries, model.UnifiedSearchEntry{
			ID:       d.ID,
			Title:    d.Title,
			Desc:     desc,
			Activity: formatUnifiedActivity(d.UpdatedAt),
			Icon:     "",
			Tags:     tags,
			Open: &model.UnifiedSearchOpen{
				Key:   "home",
				Query: openQuery,
			},
		})
	}

	writeJSON(w, http.StatusOK, resp)
}

func paperlessStatusTag(status string, isEN bool) (string, string) {
	switch status {
	case model.DocStatusActive:
		if isEN {
			return "Active", "success"
		}
		return "有效", "success"
	case model.DocStatusInbox:
		if isEN {
			return "Inbox", "info"
		}
		return "待编目", "info"
	case model.DocStatusPendingReview:
		if isEN {
			return "Pending Review", "warning"
		}
		return "待复核", "warning"
	case model.DocStatusSuperseded:
		if isEN {
			return "Superseded", "muted"
		}
		return "已换证", "muted"
	case model.DocStatusArchived:
		if isEN {
			return "Archived", "muted"
		}
		return "已归档", "muted"
	default:
		if isEN {
			return "Archived", "muted"
		}
		return "档案", "muted"
	}
}

func buildPaperlessSearchDesc(hit model.SearchHit) string {
	if len(hit.PageMatches) > 0 && strings.TrimSpace(hit.PageMatches[0].Snippet) != "" {
		sn := strings.Join(strings.Fields(hit.PageMatches[0].Snippet), " ")
		if hit.PageMatches[0].PageNo > 0 {
			return truncateRunes(fmt.Sprintf("P%d: %s", hit.PageMatches[0].PageNo, sn), 150)
		}
		return truncateRunes(sn, 150)
	}
	d := hit.Document
	parts := make([]string, 0, 4)
	if d.DocNo != "" {
		parts = append(parts, d.DocNo)
	}
	if d.CertNo != "" {
		parts = append(parts, d.CertNo)
	}
	if d.Issuer != "" {
		parts = append(parts, d.Issuer)
	}
	if loc := strings.TrimSpace(d.CabinetCode + " " + d.FolderNo); loc != "" {
		parts = append(parts, loc)
	}
	if len(parts) == 0 && d.Notes != "" {
		parts = append(parts, strings.Join(strings.Fields(d.Notes), " "))
	}
	return truncateRunes(strings.Join(parts, " · "), 150)
}

func truncateRunes(s string, maxLen int) string {
	runes := []rune(strings.TrimSpace(s))
	if len(runes) <= maxLen {
		return string(runes)
	}
	return string(runes[:maxLen]) + "..."
}

func formatUnifiedActivity(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.Format("2006-01-02 15:04:05")
	}
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t.Format("2006-01-02 15:04:05")
	}
	return raw
}

func (s *Server) handleOCRQueue(w http.ResponseWriter, r *http.Request, user *model.User) {
	items, err := s.svc.ListOCRQueue(user)
	if err != nil {
		writeErr(w, err)
		return
	}
	stats, _ := s.svc.GetDashboard(user)
	writeJSON(w, 200, map[string]any{
		"items":            items,
		"ocr_coverage_pct": stats.OCRCoveragePct,
		"indexed_pages":    stats.IndexedPages,
		"total_pages":      stats.TotalPages,
	})
}

func (s *Server) handleCreateDocument(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.CreateDocInput
	raw, err := decodeJSON(r, &in)
	if err != nil {
		writeErr(w, err)
		return
	}
	idemKey := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if found, code, body, iErr := s.svc.CheckIdempotency(idemKey, user.ID, raw); iErr != nil {
		writeErr(w, iErr)
		return
	} else if found {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(code)
		_, _ = w.Write([]byte(body))
		return
	}
	doc, err := s.svc.CreateDocument(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	resp := map[string]any{"document": doc}
	s.svc.SaveIdempotency(idemKey, user.ID, raw, 201, resp)
	writeJSON(w, 201, resp)
}

func (s *Server) handleGetDocument(w http.ResponseWriter, r *http.Request, user *model.User) {
	det, err := s.svc.GetDocumentDetail(user, r.PathValue("id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, det)
}

func (s *Server) handleUpdateDocument(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.UpdateDocInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	doc, err := s.svc.UpdateDocument(user, r.PathValue("id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"document": doc})
}

func (s *Server) handleCreateRevision(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.CreateRevisionInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	rev, err := s.svc.CreateRevision(user, r.PathValue("id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"revision": rev})
}

func (s *Server) handleTransferOwner(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in struct {
		OwnerID   int64  `json:"owner_id"`
		OwnerName string `json:"owner_name"`
		Reason    string `json:"reason"`
	}
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	doc, err := s.svc.TransferOwner(user, r.PathValue("id"), in.OwnerID, in.OwnerName, in.Reason)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"document": doc})
}

func (s *Server) handleLinkRenewalTask(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in struct {
		TaskID int64 `json:"task_id"`
	}
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	if err := s.svc.LinkRenewalTask(user, r.PathValue("id"), in.TaskID); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "task_id": in.TaskID})
}

func (s *Server) handleListPages(w http.ResponseWriter, r *http.Request, user *model.User) {
	pages, err := s.svc.ListRevisionPages(user, r.PathValue("id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	indexed := 0
	for _, p := range pages {
		if strings.TrimSpace(p.TextContent) != "" {
			indexed++
		}
	}
	writeJSON(w, 200, map[string]any{
		"pages":         pages,
		"total_pages":   len(pages),
		"indexed_pages": indexed,
	})
}

func (s *Server) handleSavePageText(w http.ResponseWriter, r *http.Request, user *model.User) {
	pageNo, err := strconv.Atoi(r.PathValue("pageNo"))
	if err != nil || pageNo < 1 {
		writeErr(w, service.NewAppError(422, "invalid_request", "Invalid page number"))
		return
	}
	var in service.SavePageTextInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	res, err := s.svc.SavePageText(user, r.PathValue("id"), pageNo, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, res)
}

func (s *Server) handleReindexRevision(w http.ResponseWriter, r *http.Request, user *model.User) {
	total, indexed, status, err := s.svc.ReindexRevision(user, r.PathValue("id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{
		"total_pages":   total,
		"indexed_pages": indexed,
		"ocr_status":    status,
	})
}

func (s *Server) handleInboxUpload(w http.ResponseWriter, r *http.Request, user *model.User) {
	maxMem := s.cfg.MaxFileBytes + 2*1024*1024
	if err := r.ParseMultipartForm(maxMem); err != nil {
		writeErr(w, service.NewAppError(400, "invalid_multipart", "Failed to parse multipart form"))
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, service.NewAppError(422, "missing_file", "Form field 'file' is required"))
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, s.cfg.MaxFileBytes+1))
	if err != nil {
		writeErr(w, err)
		return
	}
	fondID := strings.TrimSpace(r.FormValue("fond_id"))
	docID := strings.TrimSpace(r.FormValue("document_id"))
	res, err := s.svc.UploadInboxFile(user, fondID, docID, header.Filename, data)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, res)
}

func (s *Server) handleInboxMerge(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.MergePagesInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	fr, err := s.svc.MergeArchiveCopy(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"file": fr})
}

func (s *Server) handleCheckDuplicate(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in struct {
		SHA256 string `json:"sha256"`
		CertNo string `json:"cert_no"`
	}
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	hint, err := s.svc.CheckDuplicate(user, in.SHA256, in.CertNo)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, hint)
}

func (s *Server) handleFilePreview(w http.ResponseWriter, r *http.Request, user *model.User) {
	fr, fullPath, err := s.svc.GetAuthorizedFilePath(user, r.PathValue("id"), false)
	if err != nil {
		writeErr(w, err)
		return
	}
	raw, err := os.ReadFile(fullPath)
	if err != nil {
		writeErr(w, err)
		return
	}
	w.Header().Set("Content-Type", fr.MimeType)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s"`, strings.ReplaceAll(fr.OrigName, `"`, "")))
	w.WriteHeader(200)
	_, _ = w.Write(raw)
}

func (s *Server) handleFileDownload(w http.ResponseWriter, r *http.Request, user *model.User) {
	fr, fullPath, err := s.svc.GetAuthorizedFilePath(user, r.PathValue("id"), true)
	if err != nil {
		writeErr(w, err)
		return
	}
	raw, err := os.ReadFile(fullPath)
	if err != nil {
		writeErr(w, err)
		return
	}
	w.Header().Set("Content-Type", fr.MimeType)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, strings.ReplaceAll(fr.OrigName, `"`, "")))
	w.WriteHeader(200)
	_, _ = w.Write(raw)
}

func (s *Server) handleExpiring(w http.ResponseWriter, r *http.Request, user *model.User) {
	fondID := r.URL.Query().Get("fond_id")
	within, _ := strconv.Atoi(r.URL.Query().Get("within_days"))
	grp, err := s.svc.ListExpiring(user, fondID, within)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, grp)
}

func (s *Server) handleListCustody(w http.ResponseWriter, r *http.Request, user *model.User) {
	custList, loans, err := s.svc.ListCustodyAndLoans(user, r.URL.Query().Get("q"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{
		"custody": custList,
		"loans":   loans,
	})
}

func (s *Server) handleCheckout(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.CheckoutInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	loan, err := s.svc.CheckoutPhysical(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"loan": loan})
}

func (s *Server) handleRenewLoan(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in struct {
		ExtraDays int    `json:"extra_days"`
		Reason    string `json:"reason"`
	}
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	loan, err := s.svc.RenewLoan(user, r.PathValue("id"), in.ExtraDays, in.Reason)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"loan": loan})
}

func (s *Server) handleReturnLoan(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.ReturnLoanInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	loan, err := s.svc.ReturnLoan(user, r.PathValue("id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"loan": loan})
}

func (s *Server) handleLossLoan(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in struct {
		Disposition string `json:"disposition"`
	}
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	loan, err := s.svc.ReportLoanLoss(user, r.PathValue("id"), in.Disposition)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"loan": loan})
}

func (s *Server) handleListAccessGrants(w http.ResponseWriter, r *http.Request, user *model.User) {
	grants, err := s.svc.ListAccessGrants(user)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"grants": grants})
}

func (s *Server) handleCreateAccessGrant(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.CreateAccessGrantInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	g, err := s.svc.CreateAccessGrant(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"grant": g})
}

func (s *Server) handleRevokeAccessGrant(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in struct {
		Reason string `json:"reason"`
	}
	_, _ = decodeJSON(r, &in)
	if err := s.svc.RevokeAccessGrant(user, r.PathValue("id"), in.Reason); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleCreateShare(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.CreateShareInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	sg, err := s.svc.CreateShareGrant(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"share": sg})
}

func (s *Server) handleRevokeShare(w http.ResponseWriter, r *http.Request, user *model.User) {
	if err := s.svc.RevokeShareGrant(user, r.PathValue("id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handlePublicShareGet(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	ip := r.RemoteAddr
	if !s.allowRateLimit("pub:"+ip, 60, time.Minute) {
		writeJSON(w, 429, map[string]string{"error": "rate_limited", "message": "Too many requests"})
		return
	}
	isEmbed := r.URL.Query().Get("embed") == "1"
	view, err := s.svc.ResolvePublicShare(r.PathValue("token"), r.URL.Query().Get("passcode"), isEmbed)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, view)
}

func (s *Server) handlePublicShareVerify(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	ip := r.RemoteAddr
	if !s.allowRateLimit("pubv:"+ip, 20, time.Minute) {
		writeJSON(w, 429, map[string]string{"error": "rate_limited", "message": "Too many verification attempts"})
		return
	}
	var in struct {
		Passcode string `json:"passcode"`
		Embed    bool   `json:"embed"`
	}
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	view, err := s.svc.ResolvePublicShare(r.PathValue("token"), in.Passcode, in.Embed)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, view)
}

func (s *Server) handleListHolds(w http.ResponseWriter, r *http.Request, user *model.User) {
	holds, err := s.svc.GetRetentionHolds(user)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"holds": holds})
}

func (s *Server) handleCreateHold(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.CreateHoldInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	hold, err := s.svc.CreateRetentionHold(user, r.PathValue("id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"hold": hold})
}

func (s *Server) handleReleaseHold(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in struct {
		Reason string `json:"reason"`
	}
	_, _ = decodeJSON(r, &in)
	if err := s.svc.ReleaseRetentionHold(user, r.PathValue("id"), in.Reason); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleDestroyDocument(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.DestroyDocInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	if err := s.svc.DestroyDocument(user, r.PathValue("id"), in); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handlePreviewBundle(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.BundlePreviewInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	b, err := s.svc.PreviewBundle(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"bundle": b})
}

func (s *Server) handleListBundles(w http.ResponseWriter, r *http.Request, user *model.User) {
	bundles, err := s.svc.ListBundles(user)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"bundles": bundles})
}

func (s *Server) handleCreateBundle(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.BundlePreviewInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	b, err := s.svc.CreateBundle(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"bundle": b})
}

func (s *Server) handleDownloadBundle(w http.ResponseWriter, r *http.Request, user *model.User) {
	filename, data, err := s.svc.BuildBundleZIP(user, r.PathValue("id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	w.WriteHeader(200)
	_, _ = w.Write(data)
}

func (s *Server) handleListFonds(w http.ResponseWriter, r *http.Request, user *model.User) {
	fonds, err := s.svc.ListFonds(user)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"fonds": fonds})
}

func (s *Server) handleCreateFond(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.CreateFondInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	f, err := s.svc.CreateFond(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"fond": f})
}

func (s *Server) handleListTemplates(w http.ResponseWriter, r *http.Request, user *model.User) {
	tpls, err := s.svc.ListTemplates()
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"templates": tpls})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.CreateTemplateInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	t, err := s.svc.CreateTemplate(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"template": t})
}

func (s *Server) handleListTags(w http.ResponseWriter, r *http.Request, user *model.User) {
	tags, err := s.svc.ListTags()
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"tags": tags})
}

func (s *Server) handleListRoleBindings(w http.ResponseWriter, r *http.Request, user *model.User) {
	list, err := s.svc.ListRoleBindings(user)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"role_bindings": list})
}

func (s *Server) handleUpsertRoleBinding(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.UpsertRoleBindingInput
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	rb, err := s.svc.UpsertRoleBinding(user, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"role_binding": rb})
}

func (s *Server) handleDeleteRoleBinding(w http.ResponseWriter, r *http.Request, user *model.User) {
	if err := s.svc.DeleteRoleBinding(user, r.PathValue("id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleListSavedViews(w http.ResponseWriter, r *http.Request, user *model.User) {
	views, err := s.svc.ListSavedViews(user)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"views": views})
}

func (s *Server) handleCreateSavedView(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in struct {
		Name    string            `json:"name"`
		Filters map[string]string `json:"filters"`
	}
	if _, err := decodeJSON(r, &in); err != nil {
		writeErr(w, err)
		return
	}
	v, err := s.svc.CreateSavedView(user, in.Name, in.Filters)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"view": v})
}

func (s *Server) handleDeleteSavedView(w http.ResponseWriter, r *http.Request, user *model.User) {
	if err := s.svc.DeleteSavedView(user, r.PathValue("id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleAudit(w http.ResponseWriter, r *http.Request, user *model.User) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	events, err := s.svc.ListAuditEvents(user, limit)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"events": events})
}

func (s *Server) handleExportCSV(w http.ResponseWriter, r *http.Request, user *model.User) {
	data, err := s.svc.ExportDocumentsCSV(user, parseDocFilter(r))
	if err != nil {
		writeErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Disposition", `attachment; filename="document-vault-export.csv"`)
	w.WriteHeader(200)
	_, _ = w.Write(data)
}

func (s *Server) handleCSVTemplate(w http.ResponseWriter, r *http.Request, user *model.User) {
	data := s.svc.GetCSVTemplate()
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="document-vault-template.csv"`)
	w.WriteHeader(200)
	_, _ = w.Write(data)
}

func (s *Server) handleCSVPreview(w http.ResponseWriter, r *http.Request, user *model.User) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 11*1024*1024))
	if err != nil {
		writeErr(w, err)
		return
	}
	res, err := s.svc.PreviewCSVImport(user, raw)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, res)
}

func (s *Server) handleCSVCommit(w http.ResponseWriter, r *http.Request, user *model.User) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 11*1024*1024))
	if err != nil {
		writeErr(w, err)
		return
	}
	fn := r.URL.Query().Get("filename")
	if fn == "" {
		fn = "batch-import.csv"
	}
	res, err := s.svc.CommitCSVImport(user, fn, raw)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, res)
}

func (s *Server) handleStorageCleanup(w http.ResponseWriter, r *http.Request, user *model.User) {
	sc := s.svc.ResolveScope(user)
	if !sc.IsAdmin && !sc.IsArchivist {
		writeErr(w, service.NewAppError(403, "forbidden", "Only administrators or archivists can run storage cleanup"))
		return
	}
	deleted, err := s.svc.RunStorageCleanup(user)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{
		"orphans_deleted": deleted,
		"storage":         s.svc.GetStorageStatus(),
	})
}
