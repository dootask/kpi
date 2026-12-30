package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/dootask/l10n/internal/auth"
	"github.com/dootask/l10n/internal/config"
	"github.com/dootask/l10n/internal/format"
	"github.com/dootask/l10n/internal/model"
	"github.com/dootask/l10n/internal/qa"
	"github.com/dootask/l10n/internal/repo"
	"github.com/dootask/l10n/internal/static"
)

type Server struct {
	cfg    *config.Config
	store  *repo.Store
	auth   *auth.Authenticator
	static *static.Handler
	mux    *http.ServeMux
}

func NewServer(cfg *config.Config, store *repo.Store, authenticator *auth.Authenticator) *Server {
	s := &Server{
		cfg:    cfg,
		store:  store,
		auth:   authenticator,
		static: static.NewHandler(cfg.StaticDir),
		mux:    http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Strip /apps/l10n prefix if hit directly without nginx stripping
	if strings.HasPrefix(r.URL.Path, "/apps/l10n/api/") {
		r2 := r.Clone(r.Context())
		r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/l10n")
		s.mux.ServeHTTP(w, r2)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Public health probe
	s.mux.HandleFunc("GET /api/health", s.handleHealth)

	// Authenticated endpoints
	s.mux.HandleFunc("GET /api/me", s.requireUser(s.handleMe))
	s.mux.HandleFunc("GET /api/dashboard", s.requireUser(s.handleDashboard))
	s.mux.HandleFunc("GET /api/unified-search", s.requireUser(s.handleUnifiedSearch))

	// Projects
	s.mux.HandleFunc("GET /api/projects", s.requireUser(s.handleListProjects))
	s.mux.HandleFunc("POST /api/projects", s.requireUser(s.handleCreateProject))
	s.mux.HandleFunc("GET /api/projects/{projectId}", s.requireUser(s.handleGetProject))
	s.mux.HandleFunc("PUT /api/projects/{projectId}", s.requireUser(s.handleUpdateProject))

	// Project Members & RBAC
	s.mux.HandleFunc("GET /api/projects/{projectId}/members", s.requireUser(s.handleListMembers))
	s.mux.HandleFunc("POST /api/projects/{projectId}/members", s.requireUser(s.handleUpsertMember))
	s.mux.HandleFunc("DELETE /api/projects/{projectId}/members/{userId}", s.requireUser(s.handleDeleteMember))

	// Components & Lossless Import
	s.mux.HandleFunc("GET /api/projects/{projectId}/components", s.requireUser(s.handleListComponents))
	s.mux.HandleFunc("POST /api/projects/{projectId}/components", s.requireUser(s.handleCreateComponent))
	s.mux.HandleFunc("POST /api/components/{componentId}/import/preview", s.requireUser(s.handlePreviewImport))
	s.mux.HandleFunc("POST /api/components/{componentId}/import/confirm", s.requireUser(s.handleConfirmImport))
	s.mux.HandleFunc("GET /api/components/{componentId}/export", s.requireUser(s.handleExportComponent))

	// Units, Translations, History, Comments, Batch Claim
	s.mux.HandleFunc("GET /api/projects/{projectId}/units", s.requireUser(s.handleListUnits))
	s.mux.HandleFunc("GET /api/projects/{projectId}/missing-units", s.requireUser(s.handleListMissingUnits))
	s.mux.HandleFunc("PATCH /api/units/{unitId}", s.requireUser(s.handleUpdateUnitMeta))
	s.mux.HandleFunc("PUT /api/units/{unitId}/translations/{locale}", s.requireUser(s.handleSaveTranslation))
	s.mux.HandleFunc("GET /api/units/{unitId}/history", s.requireUser(s.handleListHistory))
	s.mux.HandleFunc("GET /api/units/{unitId}/comments", s.requireUser(s.handleListComments))
	s.mux.HandleFunc("POST /api/units/{unitId}/comments", s.requireUser(s.handleAddComment))
	s.mux.HandleFunc("POST /api/projects/{projectId}/batch-claim", s.requireUser(s.handleBatchClaim))

	// QA Check (read-only validation, also exposed to OpenAPI AI)
	s.mux.HandleFunc("POST /api/qa/check", s.requireUser(s.handleCheckTranslation))

	// Glossary & Project-Isolated Translation Memory
	s.mux.HandleFunc("GET /api/projects/{projectId}/glossary", s.requireUser(s.handleListGlossary))
	s.mux.HandleFunc("POST /api/projects/{projectId}/glossary", s.requireUser(s.handleCreateGlossary))
	s.mux.HandleFunc("PUT /api/projects/{projectId}/glossary/{termId}", s.requireUser(s.handleUpdateGlossary))
	s.mux.HandleFunc("DELETE /api/projects/{projectId}/glossary/{termId}", s.requireUser(s.handleDeleteGlossary))
	s.mux.HandleFunc("GET /api/projects/{projectId}/glossary/export.csv", s.requireUser(s.handleExportGlossaryCSV))

	s.mux.HandleFunc("GET /api/projects/{projectId}/memory", s.requireUser(s.handleListMemory))
	s.mux.HandleFunc("POST /api/projects/{projectId}/memory/suggest", s.requireUser(s.handleSuggestMemory))

	// Coverage, Releases, Export ZIP, Missing Report, Host Group Notification, Audit
	s.mux.HandleFunc("GET /api/projects/{projectId}/coverage", s.requireUser(s.handleGetCoverage))
	s.mux.HandleFunc("GET /api/projects/{projectId}/releases", s.requireUser(s.handleListReleases))
	s.mux.HandleFunc("POST /api/projects/{projectId}/releases", s.requireUser(s.handleCreateRelease))
	s.mux.HandleFunc("PUT /api/releases/{releaseId}", s.requireUser(s.handleUpdateRelease))
	s.mux.HandleFunc("GET /api/projects/{projectId}/export/zip", s.requireUser(s.handleExportZip))
	s.mux.HandleFunc("GET /api/projects/{projectId}/reports/missing.csv", s.requireUser(s.handleExportMissingCSV))
	s.mux.HandleFunc("POST /api/projects/{projectId}/notify-blockers", s.requireUser(s.handleNotifyBlockers))
	s.mux.HandleFunc("GET /api/projects/{projectId}/audit", s.requireUser(s.handleListAudit))

	// SPA Static fallback
	s.mux.Handle("/", s.static)
}

type authedHandler func(w http.ResponseWriter, r *http.Request, user *model.User)

func (s *Server) requireUser(next authedHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := s.auth.ResolveRequestUser(r)
		if user == nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		next(w, r, user)
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "l10n",
		"version": s.cfg.Version,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, _ *http.Request, user *model.User) {
	dash, _ := s.store.GetDashboard(user)
	writeJSON(w, http.StatusOK, map[string]any{
		"user":      user,
		"dashboard": dash,
		"version":   s.cfg.Version,
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, _ *http.Request, user *model.User) {
	dash, err := s.store.GetDashboard(user)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	projects, err := s.store.ListProjects(user)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"stats":    dash,
		"projects": projects,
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
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	matches, err := s.store.SearchUnits(user, term)
	if err != nil {
		handleStoreErr(w, err)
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

	for _, m := range matches[offset:end] {
		tags := make([]model.UnifiedSearchTag, 0, 3)
		if m.ProjectName != "" {
			tags = append(tags, model.UnifiedSearchTag{Name: m.ProjectName, Tone: "info"})
		}
		if m.ComponentName != "" && len(tags) < 3 {
			tags = append(tags, model.UnifiedSearchTag{Name: m.ComponentName, Tone: "muted"})
		}
		if len(tags) < 3 {
			tags = append(tags, buildSearchStatusTag(m, isEN))
		}

		title := m.KeyPath
		if title == "" {
			title = trimSearchSnippet(m.SourceText, 80)
		}

		desc := buildSearchDesc(m)

		openQuery := map[string]any{
			"project": m.ProjectID,
			"unit":    m.UnitID,
		}
		if m.MatchedLocale != "" {
			openQuery["locale"] = m.MatchedLocale
		}

		resp.Entries = append(resp.Entries, model.UnifiedSearchEntry{
			ID:       m.UnitID,
			Title:    title,
			Desc:     desc,
			Activity: m.Activity,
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

func buildSearchStatusTag(m repo.UnifiedSearchMatch, isEN bool) model.UnifiedSearchTag {
	if m.UnitStatus == "deprecated" {
		if isEN {
			return model.UnifiedSearchTag{Name: "Deprecated", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "已废弃", Tone: "muted"}
	}
	if m.HardErrorCount > 0 {
		if isEN {
			return model.UnifiedSearchTag{Name: "QA Error", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "质检阻断", Tone: "danger"}
	}
	switch m.TranslationStatus {
	case "approved":
		if isEN {
			return model.UnifiedSearchTag{Name: "Approved", Tone: "success"}
		}
		return model.UnifiedSearchTag{Name: "已通过", Tone: "success"}
	case "pending_review":
		if isEN {
			return model.UnifiedSearchTag{Name: "Pending Review", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "待校对", Tone: "warning"}
	case "needs_update":
		if isEN {
			return model.UnifiedSearchTag{Name: "Needs Update", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "源文变更", Tone: "warning"}
	case "rejected":
		if isEN {
			return model.UnifiedSearchTag{Name: "Rejected", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "已打回", Tone: "danger"}
	case "draft":
		if isEN {
			return model.UnifiedSearchTag{Name: "Draft", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "草稿", Tone: "info"}
	default:
		if isEN {
			return model.UnifiedSearchTag{Name: "Untranslated", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "未翻译", Tone: "muted"}
	}
}

func buildSearchDesc(m repo.UnifiedSearchMatch) string {
	src := trimSearchSnippet(m.SourceText, 72)
	tr := trimSearchSnippet(m.MatchedText, 72)
	ctx := trimSearchSnippet(m.Context, 56)

	if src != "" && tr != "" && m.MatchedLocale != "" {
		return fmt.Sprintf("%s → [%s] %s", src, m.MatchedLocale, tr)
	}
	if tr != "" && m.MatchedLocale != "" {
		return fmt.Sprintf("[%s] %s", m.MatchedLocale, tr)
	}
	if src != "" && ctx != "" {
		return fmt.Sprintf("%s · %s", src, ctx)
	}
	if src != "" {
		return src
	}
	if ctx != "" {
		return ctx
	}
	return m.ComponentName
}

func trimSearchSnippet(s string, maxRunes int) string {
	s = strings.Join(strings.Fields(s), " ")
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	if maxRunes <= 1 {
		return string(runes[:maxRunes])
	}
	return string(runes[:maxRunes-1]) + "…"
}

func (s *Server) handleListProjects(w http.ResponseWriter, _ *http.Request, user *model.User) {
	projects, err := s.store.ListProjects(user)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"projects": projects})
}

func (s *Server) handleCreateProject(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in repo.CreateProjectInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	proj, err := s.store.CreateProject(user, in)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"project": proj})
}

func (s *Server) handleGetProject(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	if !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this localization project")
		return
	}
	proj.MyRole = string(acc.Role)
	if acc.AllLocales {
		proj.MyLocales = proj.TargetLocales
	} else {
		proj.MyLocales = acc.AllowedLocales
	}
	comps, _ := s.store.ListComponents(proj.ID)
	members, _ := s.store.ListProjectMembers(proj.ID)
	var filterLocs []string
	if !acc.AllLocales {
		filterLocs = acc.AllowedLocales
	}
	cov, _ := s.store.GetReleaseCoverage(proj.ID, filterLocs)
	writeJSON(w, http.StatusOK, map[string]any{
		"project":    proj,
		"components": comps,
		"members":    members,
		"coverage":   cov,
	})
}

func (s *Server) handleUpdateProject(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.CanManageProject() {
		writeError(w, http.StatusForbidden, "forbidden", "Project administrator role required")
		return
	}
	var in repo.CreateProjectInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	updated, err := s.store.UpdateProject(user, proj.ID, in)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"project": updated})
}

func (s *Server) handleListMembers(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	members, err := s.store.ListProjectMembers(proj.ID)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"members": members})
}

func (s *Server) handleUpsertMember(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.CanManageProject() {
		writeError(w, http.StatusForbidden, "forbidden", "Project administrator role required")
		return
	}
	var in repo.UpsertMemberInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	m, err := s.store.UpsertProjectMember(user, proj.ID, in)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"member": m})
}

func (s *Server) handleDeleteMember(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.CanManageProject() {
		writeError(w, http.StatusForbidden, "forbidden", "Project administrator role required")
		return
	}
	uid, err := strconv.ParseInt(r.PathValue("userId"), 10, 64)
	if err != nil || uid <= 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "Invalid userId")
		return
	}
	if err := s.store.DeleteProjectMember(user, proj.ID, uid); err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleListComponents(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	comps, err := s.store.ListComponents(proj.ID)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"components": comps})
}

func (s *Server) handleCreateComponent(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.CanImportSource() {
		writeError(w, http.StatusForbidden, "forbidden", "Admin or developer role required")
		return
	}
	var in repo.CreateComponentInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	comp, err := s.store.CreateComponent(user, proj.ID, in)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"component": comp})
}

type importPayload struct {
	Filename  string            `json:"filename"`
	Format    string            `json:"format"`
	Content   string            `json:"content"`
	RenameMap map[string]string `json:"renameMap"`
}

func (s *Server) handlePreviewImport(w http.ResponseWriter, r *http.Request, user *model.User) {
	cid := r.PathValue("componentId")
	comp, err := s.store.GetComponent(cid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, comp.ProjectID)
	if err != nil || !acc.CanImportSource() {
		writeError(w, http.StatusForbidden, "forbidden", "Admin or developer role required to import source files")
		return
	}
	var in importPayload
	if err := decodeJSONLimit(r, &in, format.MaxPayloadBytes+64*1024); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	diff, err := s.store.PreviewSourceImport(comp.ID, in.Filename, in.Format, []byte(in.Content))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"diff": diff})
}

func (s *Server) handleConfirmImport(w http.ResponseWriter, r *http.Request, user *model.User) {
	cid := r.PathValue("componentId")
	comp, err := s.store.GetComponent(cid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, comp.ProjectID)
	if err != nil || !acc.CanImportSource() {
		writeError(w, http.StatusForbidden, "forbidden", "Admin or developer role required to import source files")
		return
	}
	var in importPayload
	if err := decodeJSONLimit(r, &in, format.MaxPayloadBytes+64*1024); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	res, err := s.store.ConfirmSourceImport(user, comp.ID, repo.ConfirmImportInput{
		Filename:   in.Filename,
		FormatHint: in.Format,
		Raw:        []byte(in.Content),
		RenameMap:  in.RenameMap,
	})
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleExportComponent(w http.ResponseWriter, r *http.Request, user *model.User) {
	cid := r.PathValue("componentId")
	comp, err := s.store.GetComponent(cid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	proj, err := s.store.GetProject(comp.ProjectID)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, comp.ProjectID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	locale := strings.TrimSpace(r.URL.Query().Get("locale"))
	if locale == "" {
		locale = proj.SourceLocale
	}
	// Strictly check locale authorization (source locale allowed for admin/dev only, target locale must be authorized)
	if locale == proj.SourceLocale {
		if !acc.AllLocales {
			writeError(w, http.StatusForbidden, "forbidden", "Unauthorized to export source locale")
			return
		}
	} else if !acc.CanExportLocale(locale) {
		writeError(w, http.StatusForbidden, "forbidden", fmt.Sprintf("Unauthorized to export locale %q", locale))
		return
	}

	fb := strings.TrimSpace(r.URL.Query().Get("fallbackPolicy"))
	approvedOnly := r.URL.Query().Get("includeDrafts") != "true"
	fname, data, err := s.store.ExportComponentLocale(comp.ID, locale, fb, approvedOnly)
	if err != nil {
		handleStoreErr(w, err)
		return
	}

	ct := "application/octet-stream"
	switch comp.Format {
	case format.FormatJSON:
		ct = "application/json; charset=utf-8"
	case format.FormatYAML:
		ct = "application/yaml; charset=utf-8"
	case format.FormatPO:
		ct = "text/x-gettext-translation; charset=utf-8"
	case format.FormatXLIFF:
		ct = "application/xliff+xml; charset=utf-8"
	}
	baseName := fname
	if idx := strings.LastIndex(baseName, "/"); idx >= 0 {
		baseName = baseName[idx+1:]
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, baseName))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleListUnits(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	q := r.URL.Query()
	locale := strings.TrimSpace(q.Get("locale"))
	if locale == "" {
		if acc.AllLocales && len(proj.TargetLocales) > 0 {
			locale = proj.TargetLocales[0]
		} else if len(acc.AllowedLocales) > 0 {
			locale = acc.AllowedLocales[0]
		}
	}
	if locale != "" && !acc.CanAccessLocale(locale) {
		writeError(w, http.StatusForbidden, "forbidden", fmt.Sprintf("Unauthorized locale %q", locale))
		return
	}

	limit, _ := strconv.Atoi(q.Get("limit"))
	offset, _ := strconv.Atoi(q.Get("offset"))
	units, total, err := s.store.ListUnits(repo.ListUnitsFilter{
		ProjectID:   proj.ID,
		ComponentID: q.Get("componentId"),
		Locale:      locale,
		Status:      q.Get("status"),
		Query:       q.Get("q"),
		Limit:       limit,
		Offset:      offset,
	})
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"units":  units,
		"total":  total,
		"locale": locale,
	})
}

func (s *Server) handleListMissingUnits(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	q := r.URL.Query()
	reqLocale := strings.TrimSpace(q.Get("locale"))
	var locales []string
	if reqLocale != "" {
		if !acc.CanAccessLocale(reqLocale) {
			writeError(w, http.StatusForbidden, "forbidden", fmt.Sprintf("Unauthorized locale %q", reqLocale))
			return
		}
		locales = []string{reqLocale}
	} else if !acc.AllLocales {
		locales = acc.AllowedLocales
	}

	cov, err := s.store.GetReleaseCoverage(proj.ID, locales)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"projectId":       proj.ID,
		"totalActive":     cov.TotalActiveUnits,
		"overallCoverage": cov.OverallCoverage,
		"missingCount":    len(cov.Blockers),
		"items":           cov.Blockers,
	})
}

func (s *Server) handleUpdateUnitMeta(w http.ResponseWriter, r *http.Request, user *model.User) {
	uid := r.PathValue("unitId")
	u, err := s.store.GetUnit(uid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, u.ProjectID)
	if err != nil || !acc.CanImportSource() {
		writeError(w, http.StatusForbidden, "forbidden", "Admin or developer role required")
		return
	}
	var in repo.UpdateUnitMetaInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	updated, err := s.store.UpdateUnitMeta(user, uid, in)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"unit": updated})
}

func (s *Server) handleSaveTranslation(w http.ResponseWriter, r *http.Request, user *model.User) {
	uid := r.PathValue("unitId")
	locale := r.PathValue("locale")
	u, err := s.store.GetUnit(uid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, u.ProjectID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	var in repo.SaveTranslationInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	in.Locale = locale
	tr, err := s.store.SaveTranslation(user, acc, uid, in)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"translation": tr})
}

func (s *Server) handleListHistory(w http.ResponseWriter, r *http.Request, user *model.User) {
	uid := r.PathValue("unitId")
	u, err := s.store.GetUnit(uid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, u.ProjectID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	loc := strings.TrimSpace(r.URL.Query().Get("locale"))
	if loc != "" && !acc.CanAccessLocale(loc) {
		writeError(w, http.StatusForbidden, "forbidden", "Unauthorized locale")
		return
	}
	hist, err := s.store.ListTranslationHistory(uid, loc)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"history": hist})
}

func (s *Server) handleListComments(w http.ResponseWriter, r *http.Request, user *model.User) {
	uid := r.PathValue("unitId")
	u, err := s.store.GetUnit(uid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, u.ProjectID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	cmts, err := s.store.ListUnitComments(uid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"comments": cmts})
}

func (s *Server) handleAddComment(w http.ResponseWriter, r *http.Request, user *model.User) {
	uid := r.PathValue("unitId")
	u, err := s.store.GetUnit(uid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, u.ProjectID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	var in struct {
		Locale string `json:"locale"`
		Body   string `json:"body"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	cmt, err := s.store.AddUnitComment(user, uid, in.Locale, in.Body)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"comment": cmt})
}

func (s *Server) handleBatchClaim(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	var in struct {
		Locale       string   `json:"locale"`
		UnitIDs      []string `json:"unitIds"`
		AssigneeID   int64    `json:"assigneeId"`
		AssigneeName string   `json:"assigneeName"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if !acc.CanEditLocale(in.Locale) {
		writeError(w, http.StatusForbidden, "forbidden", fmt.Sprintf("Unauthorized to claim locale %q", in.Locale))
		return
	}
	count, err := s.store.BatchClaim(user, proj.ID, in.Locale, in.UnitIDs, in.AssigneeID, in.AssigneeName)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"claimed": count})
}

func (s *Server) handleCheckTranslation(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in struct {
		ProjectID     string            `json:"projectId"`
		Source        string            `json:"source"`
		PluralSource  string            `json:"pluralSource"`
		Target        string            `json:"target"`
		PluralTargets map[string]string `json:"pluralTargets"`
		Locale        string            `json:"locale"`
		MaxLength     int               `json:"maxLength"`
		Rules         *qa.RuleConfig    `json:"rules"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	rules := qa.DefaultRuleConfig()
	var glossaryRules []qa.GlossaryRule
	if strings.TrimSpace(in.ProjectID) != "" {
		proj, err := s.store.GetProject(in.ProjectID)
		if err != nil {
			handleStoreErr(w, err)
			return
		}
		acc, err := s.store.ResolveAccess(user, proj.ID)
		if err != nil || !acc.Allowed {
			writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
			return
		}
		rules = proj.QARules
		terms, _ := s.store.ListGlossary(proj.ID, in.Locale, "")
		for _, g := range terms {
			glossaryRules = append(glossaryRules, qa.GlossaryRule{
				Term:           g.Term,
				Target:         g.Translation,
				DoNotTranslate: g.DoNotTranslate,
				Forbidden:      g.Forbidden,
			})
		}
	}
	if in.Rules != nil {
		rules = *in.Rules
	}
	res := qa.Evaluate(qa.CheckInput{
		Source:        in.Source,
		PluralSource:  in.PluralSource,
		Target:        in.Target,
		PluralTargets: in.PluralTargets,
		Locale:        in.Locale,
		MaxLength:     in.MaxLength,
		Rules:         rules,
		Glossary:      glossaryRules,
	})
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListGlossary(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	q := r.URL.Query()
	terms, err := s.store.ListGlossary(proj.ID, q.Get("locale"), q.Get("q"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"terms": terms})
}

func (s *Server) handleCreateGlossary(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	var in repo.GlossaryInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if in.TargetLocale != "" && in.TargetLocale != "*" && !acc.CanEditLocale(in.TargetLocale) {
		writeError(w, http.StatusForbidden, "forbidden", "Unauthorized locale for glossary")
		return
	}
	term, err := s.store.CreateGlossaryTerm(user, proj.ID, in)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"term": term})
}

func (s *Server) handleUpdateGlossary(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	tid := r.PathValue("termId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	var in repo.GlossaryInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	term, err := s.store.UpdateGlossaryTerm(user, proj.ID, tid, in)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"term": term})
}

func (s *Server) handleDeleteGlossary(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	tid := r.PathValue("termId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !(acc.CanManageProject() || acc.Role == model.RoleReviewer) {
		writeError(w, http.StatusForbidden, "forbidden", "Admin or reviewer role required")
		return
	}
	if err := s.store.DeleteGlossaryTerm(user, proj.ID, tid); err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleExportGlossaryCSV(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	data, err := s.store.ExportGlossaryCSV(proj.ID)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-glossary.csv"`, proj.Slug))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleListMemory(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	q := r.URL.Query()
	loc := strings.TrimSpace(q.Get("locale"))
	if loc != "" && loc != "all" && !acc.CanAccessLocale(loc) {
		writeError(w, http.StatusForbidden, "forbidden", "Unauthorized locale")
		return
	}
	entries, err := s.store.ListTMEntries(proj.ID, loc, q.Get("q"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	// If translator has subset of locales and requested "all", filter strictly to allowed locales
	if !acc.AllLocales {
		filtered := make([]model.TMEntry, 0, len(entries))
		for _, e := range entries {
			if slices.Contains(acc.AllowedLocales, e.TargetLocale) {
				filtered = append(filtered, e)
			}
		}
		entries = filtered
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries})
}

func (s *Server) handleSuggestMemory(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	var in struct {
		Locale     string `json:"locale"`
		SourceText string `json:"sourceText"`
		Limit      int    `json:"limit"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if !acc.CanAccessLocale(in.Locale) {
		writeError(w, http.StatusForbidden, "forbidden", fmt.Sprintf("Unauthorized locale %q", in.Locale))
		return
	}
	suggestions, err := s.store.SuggestMemory(proj.ID, in.Locale, in.SourceText, in.Limit)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"suggestions": suggestions})
}

func (s *Server) handleGetCoverage(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	var filter []string
	if !acc.AllLocales {
		filter = acc.AllowedLocales
	}
	cov, err := s.store.GetReleaseCoverage(proj.ID, filter)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, cov)
}

func (s *Server) handleListReleases(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	rels, err := s.store.ListReleases(proj.ID)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"releases": rels})
}

func (s *Server) handleCreateRelease(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.CanManageProject() {
		writeError(w, http.StatusForbidden, "forbidden", "Project administrator role required to freeze a release")
		return
	}
	var in repo.CreateReleaseInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	rel, err := s.store.CreateAndFreezeRelease(user, proj.ID, in)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"release": rel})
}

func (s *Server) handleUpdateRelease(w http.ResponseWriter, r *http.Request, user *model.User) {
	rid := r.PathValue("releaseId")
	rel, err := s.store.GetRelease(rid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, rel.ProjectID)
	if err != nil || !acc.CanManageProject() {
		writeError(w, http.StatusForbidden, "forbidden", "Project administrator role required")
		return
	}
	if err := s.store.UpdateRelease(rid); err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleExportZip(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	q := r.URL.Query()
	rawLocales := strings.TrimSpace(q.Get("locales"))
	var reqLocales []string
	if rawLocales == "" {
		// Bulk export of ALL project locales requires authorization for every target locale!
		reqLocales = proj.TargetLocales
	} else {
		for _, part := range strings.Split(rawLocales, ",") {
			if p := strings.TrimSpace(part); p != "" {
				reqLocales = append(reqLocales, p)
			}
		}
	}
	for _, loc := range reqLocales {
		if !acc.CanExportLocale(loc) {
			writeError(w, http.StatusForbidden, "forbidden",
				fmt.Sprintf("Unauthorized to batch export locale %q", loc))
			return
		}
	}

	data, err := s.store.ExportProjectZip(proj.ID, reqLocales, q.Get("releaseId"), q.Get("fallbackPolicy"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-l10n-bundle.zip"`, proj.Slug))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleExportMissingCSV(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	var locales []string
	if loc := strings.TrimSpace(r.URL.Query().Get("locale")); loc != "" {
		if !acc.CanExportLocale(loc) {
			writeError(w, http.StatusForbidden, "forbidden", fmt.Sprintf("Unauthorized locale %q", loc))
			return
		}
		locales = []string{loc}
	} else if !acc.AllLocales {
		locales = acc.AllowedLocales
	}
	data, err := s.store.ExportMissingReportCSV(proj.ID, locales)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-missing-report.csv"`, proj.Slug))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleNotifyBlockers(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.CanManageProject() {
		writeError(w, http.StatusForbidden, "forbidden", "Project administrator role required")
		return
	}
	var in struct {
		DialogID int `json:"dialogId"`
	}
	_ = decodeJSON(r, &in)
	dialogID := in.DialogID
	if dialogID <= 0 {
		dialogID = proj.NotifyDialogID
	}
	if dialogID <= 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "Target notification group is not configured")
		return
	}
	cov, err := s.store.GetReleaseCoverage(proj.ID, nil)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	var lines []string
	lines = append(lines, fmt.Sprintf("**[%s] 多语翻译阻断进度播报**", proj.Name))
	lines = append(lines, fmt.Sprintf("总覆盖率：%.1f%%（有效键 %d 条）", cov.OverallCoverage, cov.TotalActiveUnits))
	for _, lc := range cov.Locales {
		missing := lc.TotalActive - lc.Approved
		lines = append(lines, fmt.Sprintf("- `%s`: 覆盖率 %.1f%% | 缺译/待审 %d | 质检硬错 %d", lc.Locale, lc.CoveragePercent, missing, lc.HardErrors))
	}
	msg := strings.Join(lines, "\n")
	if err := s.auth.SendGroupNotice(user.Token, dialogID, msg); err != nil {
		writeError(w, http.StatusBadGateway, "notify_failed", "Failed to send group notification: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": true, "dialogId": dialogID, "message": msg})
}

func (s *Server) handleListAudit(w http.ResponseWriter, r *http.Request, user *model.User) {
	pid := r.PathValue("projectId")
	proj, err := s.store.GetProject(pid)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	acc, err := s.store.ResolveAccess(user, proj.ID)
	if err != nil || !acc.Allowed {
		writeError(w, http.StatusForbidden, "forbidden", "No access to this project")
		return
	}
	events, err := s.store.ListAuditEvents(proj.ID, 50)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": events})
}

// --- JSON & Error Helpers ---

func decodeJSON(r *http.Request, dst any) error {
	return decodeJSONLimit(r, dst, 2*1024*1024)
}

func decodeJSONLimit(r *http.Request, dst any, maxBytes int64) error {
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBytes+1))
	if err != nil {
		return err
	}
	if int64(len(body)) > maxBytes {
		return errors.New("request payload too large")
	}
	if len(body) == 0 {
		return nil
	}
	return json.Unmarshal(body, dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{
		"error":   code,
		"message": msg,
	})
}

func handleStoreErr(w http.ResponseWriter, err error) {
	var confErr *repo.ConflictError
	if errors.As(err, &confErr) {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":    "conflict",
			"message":  confErr.Diff.Message,
			"conflict": confErr.Diff,
		})
		return
	}
	var qaErr *repo.QABlockedError
	if errors.As(err, &qaErr) {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":   "qa_blocked",
			"message": qaErr.Message,
			"issues":  qaErr.Issues,
		})
		return
	}
	var relErr *repo.ReleaseBlockedError
	if errors.As(err, &relErr) {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":    "release_blocked",
			"message":  relErr.Message,
			"blockers": relErr.Blockers,
		})
		return
	}
	switch {
	case errors.Is(err, repo.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, repo.ErrForbidden):
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions for this operation or locale")
	case errors.Is(err, repo.ErrReleaseFrozen):
		writeError(w, http.StatusConflict, "release_frozen", err.Error())
	case errors.Is(err, repo.ErrInvalidTransition), errors.Is(err, repo.ErrValidation):
		writeError(w, http.StatusUnprocessableEntity, "validation_error", err.Error())
	default:
		if strings.Contains(strings.ToLower(err.Error()), "unique constraint") {
			writeError(w, http.StatusConflict, "already_exists", "Duplicate record already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}
