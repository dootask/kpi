package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/esign/internal/auth"
	"github.com/dootask/esign/internal/config"
	"github.com/dootask/esign/internal/db"
	"github.com/dootask/esign/internal/service"
	"github.com/dootask/esign/internal/static"
)

type Server struct {
	cfg     *config.Config
	svc     *service.Service
	auth    *auth.Authenticator
	staticH *static.Handler
	mux     *http.ServeMux
}

func NewServer(cfg *config.Config, svc *service.Service, authenticator *auth.Authenticator) *Server {
	s := &Server{
		cfg:     cfg,
		svc:     svc,
		auth:    authenticator,
		staticH: static.NewHandler(cfg.StaticDir),
		mux:     http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Normalize optional /apps/esign prefix for API routes
	if strings.HasPrefix(r.URL.Path, static.BasePath+"/api/") {
		r2 := r.Clone(r.Context())
		r2.URL.Path = strings.TrimPrefix(r.URL.Path, static.BasePath)
		r = r2
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if strings.HasPrefix(r.URL.Path, "/api/") {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		s.mux.ServeHTTP(w, r)
		return
	}
	s.staticH.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Public / health
	s.mux.HandleFunc("GET /api/health", s.handleHealth)
	s.mux.HandleFunc("GET /api/public/keys", s.handlePublicKeys)
	s.mux.HandleFunc("POST /api/public/verify", s.handlePublicVerify)

	// External token signing
	s.mux.HandleFunc("GET /api/ext/sign/{token}", s.handleExtGetSession)
	s.mux.HandleFunc("GET /api/ext/sign/{token}/pdf", s.handleExtGetPDF)
	s.mux.HandleFunc("POST /api/ext/sign/{token}/otp", s.handleExtRequestOTP)
	s.mux.HandleFunc("POST /api/ext/sign/{token}/draft", s.handleExtSaveDraft)
	s.mux.HandleFunc("POST /api/ext/sign/{token}/submit", s.handleExtSubmitSign)
	s.mux.HandleFunc("POST /api/ext/sign/{token}/decline", s.handleExtDecline)

	// Authenticated workspace API
	s.mux.HandleFunc("GET /api/me", s.requireUser(s.handleMe))
	s.mux.HandleFunc("GET /api/dashboard", s.requireUser(s.handleDashboard))
	s.mux.HandleFunc("GET /api/unified-search", s.requireUser(s.handleUnifiedSearch))

	// Templates
	s.mux.HandleFunc("GET /api/templates", s.requireUser(s.handleListTemplates))
	s.mux.HandleFunc("POST /api/templates", s.requireUser(s.handleCreateTemplate))
	s.mux.HandleFunc("GET /api/templates/{id}", s.requireUser(s.handleGetTemplate))
	s.mux.HandleFunc("PUT /api/templates/{id}", s.requireUser(s.handleUpdateTemplate))
	s.mux.HandleFunc("POST /api/templates/{id}/version", s.requireUser(s.handleCloneTemplateVersion))
	s.mux.HandleFunc("POST /api/templates/{id}/status", s.requireUser(s.handleTemplateStatus))
	s.mux.HandleFunc("POST /api/templates/{id}/validate", s.requireUser(s.handleValidateTemplate))
	s.mux.HandleFunc("GET /api/templates/{id}/pdf", s.requireUser(s.handleTemplatePDF))

	// Envelopes
	s.mux.HandleFunc("GET /api/envelopes", s.requireUser(s.handleListEnvelopes))
	s.mux.HandleFunc("POST /api/envelopes", s.requireUser(s.handleCreateEnvelope))
	s.mux.HandleFunc("GET /api/envelopes/{id}", s.requireUser(s.handleGetEnvelope))
	s.mux.HandleFunc("POST /api/envelopes/{id}/send", s.requireUser(s.handleSendEnvelope))
	s.mux.HandleFunc("POST /api/envelopes/{id}/draft", s.requireUser(s.handleSaveInternalDraft))
	s.mux.HandleFunc("POST /api/envelopes/{id}/sign", s.requireUser(s.handleInternalSign))
	s.mux.HandleFunc("POST /api/envelopes/{id}/decline", s.requireUser(s.handleInternalDecline))
	s.mux.HandleFunc("POST /api/envelopes/{id}/void", s.requireUser(s.handleVoidEnvelope))
	s.mux.HandleFunc("POST /api/envelopes/{id}/remind", s.requireUser(s.handleRemindEnvelope))
	s.mux.HandleFunc("POST /api/envelopes/{id}/reinvite", s.requireUser(s.handleReinviteEnvelope))
	s.mux.HandleFunc("POST /api/envelopes/{id}/finalize", s.requireUser(s.handleFinalizeEnvelope))
	s.mux.HandleFunc("GET /api/envelopes/{id}/pdf", s.requireUser(s.handleEnvelopePDF))
	s.mux.HandleFunc("GET /api/envelopes/{id}/evidence.zip", s.requireUser(s.handleEvidenceZIP))

	// Seals & digest-bound grants
	s.mux.HandleFunc("GET /api/seals", s.requireUser(s.handleListSeals))
	s.mux.HandleFunc("POST /api/seals", s.requireUser(s.handleCreateSeal))
	s.mux.HandleFunc("GET /api/seal-grants", s.requireUser(s.handleListSealGrants))
	s.mux.HandleFunc("POST /api/seal-grants", s.requireUser(s.handleRequestSealGrant))
	s.mux.HandleFunc("POST /api/seal-grants/{id}/decide", s.requireUser(s.handleDecideSealGrant))

	// Organization Ed25519 keys & RBAC
	s.mux.HandleFunc("GET /api/keys", s.requireUser(s.handleListKeys))
	s.mux.HandleFunc("POST /api/keys/rotate", s.requireUser(s.handleRotateKey))
	s.mux.HandleFunc("POST /api/keys/{keyId}/toggle", s.requireUser(s.handleToggleKey))
	s.mux.HandleFunc("GET /api/roles", s.requireUser(s.handleListRoles))
	s.mux.HandleFunc("POST /api/roles", s.requireUser(s.handleUpsertRole))
	s.mux.HandleFunc("DELETE /api/roles/{id}", s.requireUser(s.handleDeleteRole))

	// CSV Batch Envelopes
	s.mux.HandleFunc("GET /api/batches", s.requireUser(s.handleListBatches))
	s.mux.HandleFunc("POST /api/batches/preview", s.requireUser(s.handlePreviewBatch))
	s.mux.HandleFunc("POST /api/batches/execute", s.requireUser(s.handleExecuteBatch))
	s.mux.HandleFunc("POST /api/batches/{id}/retry", s.requireUser(s.handleRetryBatch))
}

type authedHandler func(w http.ResponseWriter, r *http.Request, u *service.UserContext)

func (s *Server) requireUser(fn authedHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rawUser := s.auth.Resolve(r)
		if rawUser == nil {
			writeError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required")
			return
		}
		uCtx, err := s.svc.ResolveUserContext(rawUser)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		fn(w, r, uCtx)
	}
}

// --- Handlers ---

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	keys, _ := s.svc.ListSigningKeys()
	activeKey := ""
	for _, k := range keys {
		if k.Enabled && k.Status == "active" {
			activeKey = k.KeyID
			break
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":         "ok",
		"version":        s.cfg.Version,
		"orgName":        s.cfg.OrgName,
		"journalMode":    db.JournalMode(s.svc.DB()),
		"maxUploadMb":    s.cfg.MaxUploadMB,
		"activeKeyId":    activeKey,
		"signingEnabled": activeKey != "",
	})
}

func (s *Server) handlePublicKeys(w http.ResponseWriter, _ *http.Request) {
	keys, err := s.svc.ListSigningKeys()
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"orgName": s.cfg.OrgName,
		"keys":    keys,
	})
}

func (s *Server) handlePublicVerify(w http.ResponseWriter, r *http.Request) {
	ct := strings.ToLower(r.Header.Get("Content-Type"))
	var pdfBytes []byte
	var verifyCode, shaInput string

	if strings.HasPrefix(ct, "multipart/form-data") {
		if err := r.ParseMultipartForm(s.cfg.MaxUploadBytes() + (2 << 20)); err != nil {
			writeError(w, http.StatusBadRequest, "BAD_MULTIPART", "Invalid upload payload")
			return
		}
		verifyCode = r.FormValue("verifyCode")
		shaInput = r.FormValue("sha256")
		if file, _, err := r.FormFile("file"); err == nil {
			defer file.Close()
			b, err := io.ReadAll(io.LimitReader(file, s.cfg.MaxUploadBytes()+1))
			if err != nil {
				writeError(w, http.StatusBadRequest, "READ_FAILED", "Failed to read file")
				return
			}
			if int64(len(b)) > s.cfg.MaxUploadBytes() {
				writeError(w, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", "File exceeds maximum upload limit")
				return
			}
			pdfBytes = b
		}
	} else {
		var body struct {
			VerifyCode string `json:"verifyCode"`
			SHA256     string `json:"sha256"`
		}
		if err := decodeJSON(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
			return
		}
		verifyCode = body.VerifyCode
		shaInput = body.SHA256
	}

	res, err := s.svc.VerifyPublicDocument(pdfBytes, verifyCode, shaInput)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleMe(w http.ResponseWriter, _ *http.Request, u *service.UserContext) {
	stats, _ := s.svc.GetDashboardStats(u)
	keys, _ := s.svc.ListSigningKeys()
	activeKey := ""
	for _, k := range keys {
		if k.Enabled && k.Status == "active" {
			activeKey = k.KeyID
			break
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user":           u,
		"stats":          stats,
		"orgName":        s.cfg.OrgName,
		"maxUploadMb":    s.cfg.MaxUploadMB,
		"activeKeyId":    activeKey,
		"signingEnabled": activeKey != "",
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, _ *http.Request, u *service.UserContext) {
	stats, err := s.svc.GetDashboardStats(u)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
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

	resp := service.UnifiedSearchResponse{
		Entries:     []service.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	kw := strings.ToLower(term)
	all := make([]service.UnifiedSearchEntry, 0, 16)

	// 1. Envelopes (visibility enforced by ListEnvelopes: admin/auditor see all; others see sender or recipient)
	envelopes, err := s.svc.ListEnvelopes(u, "all", "all", "")
	if err != nil {
		writeServiceError(w, err)
		return
	}
	for _, env := range envelopes {
		var hayParts []string
		hayParts = append(hayParts, env.Title, env.EnvelopeNo, env.VerifyCode, env.Message, env.SenderName)
		recipientNames := make([]string, 0, len(env.Recipients))
		pendingMySign := false
		for _, rec := range env.Recipients {
			hayParts = append(hayParts, rec.Name, rec.Email, rec.RoleLabel)
			if rec.Name != "" {
				recipientNames = append(recipientNames, rec.Name)
			}
			if rec.UserID == u.UserID && rec.RoleType == "signer" && rec.Status == "pending" {
				pendingMySign = true
			}
		}
		if !strings.Contains(strings.ToLower(strings.Join(hayParts, " ")), kw) {
			continue
		}

		tags := make([]service.UnifiedSearchTag, 0, 3)
		typeLabel := "签约信封"
		if isEN {
			typeLabel = "Envelope"
		}
		tags = append(tags, service.UnifiedSearchTag{Name: typeLabel, Tone: "info"})
		stLabel, stTone := envelopeStatusTag(env.Status, isEN)
		tags = append(tags, service.UnifiedSearchTag{Name: stLabel, Tone: stTone})
		if pendingMySign && len(tags) < 3 {
			actLabel := "待我签署"
			if isEN {
				actLabel = "Action Needed"
			}
			tags = append(tags, service.UnifiedSearchTag{Name: actLabel, Tone: "warning"})
		}

		descParts := make([]string, 0, 4)
		if env.EnvelopeNo != "" {
			descParts = append(descParts, env.EnvelopeNo)
		}
		if len(recipientNames) > 0 {
			if len(recipientNames) > 3 {
				descParts = append(descParts, strings.Join(recipientNames[:3], ", ")+"…")
			} else {
				descParts = append(descParts, strings.Join(recipientNames, ", "))
			}
		}
		if msg := strings.TrimSpace(env.Message); msg != "" {
			descParts = append(descParts, truncateRunes(msg, 60))
		}

		all = append(all, service.UnifiedSearchEntry{
			ID:       env.ID,
			Title:    env.Title,
			Desc:     strings.Join(descParts, " · "),
			Activity: formatActivityTime(env.UpdatedAt),
			Icon:     "",
			Tags:     tags,
			Open: &service.UnifiedSearchOpen{
				Key:   "home",
				Query: map[string]any{"envelope_id": env.ID},
			},
		})
	}

	// 2. Active Templates
	templates, err := s.svc.ListTemplates(u, false)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	for _, tpl := range templates {
		hay := strings.ToLower(strings.Join([]string{tpl.Code, tpl.Name, tpl.Description, tpl.CreatedByName}, " "))
		if !strings.Contains(hay, kw) {
			continue
		}
		tags := make([]service.UnifiedSearchTag, 0, 3)
		tplLabel := "签约模板"
		if isEN {
			tplLabel = "Template"
		}
		tags = append(tags, service.UnifiedSearchTag{Name: tplLabel, Tone: "info"})
		tags = append(tags, service.UnifiedSearchTag{Name: fmt.Sprintf("v%d", tpl.Version), Tone: "muted"})
		if tpl.PageCount > 0 && len(tags) < 3 {
			pageLabel := fmt.Sprintf("%d 页", tpl.PageCount)
			if isEN {
				pageLabel = fmt.Sprintf("%d pages", tpl.PageCount)
			}
			tags = append(tags, service.UnifiedSearchTag{Name: pageLabel, Tone: "muted"})
		}

		descParts := []string{tpl.Code, fmt.Sprintf("v%d", tpl.Version)}
		if d := strings.TrimSpace(tpl.Description); d != "" {
			descParts = append(descParts, truncateRunes(d, 60))
		}

		all = append(all, service.UnifiedSearchEntry{
			ID:       tpl.ID,
			Title:    tpl.Name,
			Desc:     strings.Join(descParts, " · "),
			Activity: formatActivityTime(tpl.UpdatedAt),
			Icon:     "",
			Tags:     tags,
			Open: &service.UnifiedSearchOpen{
				Key:   "home",
				Query: map[string]any{"tab": "templates", "template_id": tpl.ID},
			},
		})
	}

	if offset >= len(all) {
		writeJSON(w, http.StatusOK, resp)
		return
	}
	end := offset + limit
	if end < len(all) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(all)
	}
	resp.Entries = all[offset:end]
	writeJSON(w, http.StatusOK, resp)
}

func envelopeStatusTag(status string, isEN bool) (string, string) {
	switch status {
	case "completed":
		if isEN {
			return "Completed", "success"
		}
		return "已完成", "success"
	case "sent", "in_progress", "synthesizing":
		if isEN {
			return "In Progress", "warning"
		}
		return "签署中", "warning"
	case "declined":
		if isEN {
			return "Declined", "danger"
		}
		return "已拒签", "danger"
	case "expired":
		if isEN {
			return "Expired", "danger"
		}
		return "已过期", "danger"
	case "voided":
		if isEN {
			return "Voided", "muted"
		}
		return "已撤回", "muted"
	default:
		if isEN {
			return "Draft", "muted"
		}
		return "草稿", "muted"
	}
}

func formatActivityTime(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.Format("2006-01-02 15:04:05")
	}
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t.Format("2006-01-02 15:04:05")
	}
	return s
}

func truncateRunes(s string, max int) string {
	cleaned := strings.TrimSpace(strings.NewReplacer("\r", " ", "\n", " ").Replace(s))
	runes := []rune(cleaned)
	if len(runes) <= max {
		return cleaned
	}
	return string(runes[:max]) + "…"
}

// --- Templates ---

func (s *Server) handleListTemplates(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	includeDisabled := r.URL.Query().Get("includeDisabled") == "true"
	list, err := s.svc.ListTemplates(u, includeDisabled)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	if err := r.ParseMultipartForm(s.cfg.MaxUploadBytes() + (2 << 20)); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_MULTIPART", "Multipart form with PDF file required")
		return
	}
	file, hdr, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "FILE_REQUIRED", "PDF file is required")
		return
	}
	defer file.Close()

	pdfBytes, err := io.ReadAll(io.LimitReader(file, s.cfg.MaxUploadBytes()+1))
	if err != nil {
		writeError(w, http.StatusBadRequest, "READ_FAILED", "Failed to read PDF file")
		return
	}
	if int64(len(pdfBytes)) > s.cfg.MaxUploadBytes() {
		writeError(w, http.StatusRequestEntityTooLarge, "FILE_TOO_LARGE", "PDF exceeds maximum upload size")
		return
	}

	name := strings.TrimSpace(r.FormValue("name"))
	if name == "" && hdr != nil {
		name = strings.TrimSuffix(hdr.Filename, ".pdf")
	}
	desc := r.FormValue("description")
	parentID := r.FormValue("parentId")

	var roles []service.TemplateRole
	if raw := strings.TrimSpace(r.FormValue("roles")); raw != "" {
		_ = json.Unmarshal([]byte(raw), &roles)
	}
	var vars []service.TemplateVariable
	if raw := strings.TrimSpace(r.FormValue("variables")); raw != "" {
		_ = json.Unmarshal([]byte(raw), &vars)
	}

	tpl, err := s.svc.CreateTemplate(u, name, desc, pdfBytes, roles, vars, parentID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, tpl)
}

func (s *Server) handleGetTemplate(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	tpl, err := s.svc.GetTemplate(u, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, tpl)
}

func (s *Server) handleUpdateTemplate(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Name        string                     `json:"name"`
		Description string                     `json:"description"`
		Roles       []service.TemplateRole     `json:"roles"`
		Variables   []service.TemplateVariable `json:"variables"`
		Fields      []service.TemplateField    `json:"fields"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	tpl, err := s.svc.UpdateTemplateDesigner(u, r.PathValue("id"), body.Name, body.Description, body.Roles, body.Variables, body.Fields)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, tpl)
}

func (s *Server) handleCloneTemplateVersion(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Name string `json:"name"`
	}
	_ = decodeJSON(r, &body)
	tpl, err := s.svc.CloneTemplateNewVersion(u, r.PathValue("id"), body.Name)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, tpl)
}

func (s *Server) handleTemplateStatus(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Status string `json:"status"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	if err := s.svc.SetTemplateStatus(u, r.PathValue("id"), body.Status); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleValidateTemplate(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	res, err := s.svc.ValidateTemplate(u, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleTemplatePDF(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	data, name, err := s.svc.GetTemplatePDFBytes(u, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", `inline; filename="`+safeHeaderFilename(name+".pdf")+`"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

// --- Envelopes ---

func (s *Server) handleListEnvelopes(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	scope := r.URL.Query().Get("scope")
	status := r.URL.Query().Get("status")
	q := r.URL.Query().Get("q")
	list, err := s.svc.ListEnvelopes(u, scope, status, q)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateEnvelope(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var in service.CreateEnvelopeInput
	ct := strings.ToLower(r.Header.Get("Content-Type"))

	if strings.HasPrefix(ct, "multipart/form-data") {
		if err := r.ParseMultipartForm(s.cfg.MaxUploadBytes() + (2 << 20)); err != nil {
			writeError(w, http.StatusBadRequest, "BAD_MULTIPART", "Invalid multipart payload")
			return
		}
		meta := r.FormValue("payload")
		if meta != "" {
			if err := json.Unmarshal([]byte(meta), &in); err != nil {
				writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid payload JSON")
				return
			}
		}
		if file, _, err := r.FormFile("file"); err == nil {
			defer file.Close()
			b, err := io.ReadAll(io.LimitReader(file, s.cfg.MaxUploadBytes()+1))
			if err != nil {
				writeError(w, http.StatusBadRequest, "READ_FAILED", "Failed to read PDF")
				return
			}
			in.SourcePDF = b
		}
	} else {
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
			return
		}
	}

	env, err := s.svc.CreateEnvelope(u, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, env)
}

func (s *Server) handleGetEnvelope(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	env, err := s.svc.GetEnvelope(u, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleSendEnvelope(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	env, err := s.svc.SendDraftEnvelope(u, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleSaveInternalDraft(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Values []service.FieldValueInput `json:"values"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	env, err := s.svc.SaveInternalDraft(u, r.PathValue("id"), body.Values)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleInternalSign(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var in service.SubmitSignInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	in.IP = clientIP(r)
	in.UserAgent = r.UserAgent()
	env, err := s.svc.SubmitInternalSign(r.Context(), u, r.PathValue("id"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleInternalDecline(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Reason string `json:"reason"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	env, err := s.svc.DeclineInternal(u, r.PathValue("id"), body.Reason, clientIP(r))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleVoidEnvelope(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &body)
	env, err := s.svc.VoidEnvelope(u, r.PathValue("id"), body.Reason)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleRemindEnvelope(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	env, err := s.svc.RemindEnvelope(u, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleReinviteEnvelope(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		ExpiresAt string `json:"expiresAt"`
	}
	_ = decodeJSON(r, &body)
	env, err := s.svc.ReinviteEnvelope(u, r.PathValue("id"), body.ExpiresAt)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleFinalizeEnvelope(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	if _, err := s.svc.GetEnvelope(u, r.PathValue("id")); err != nil {
		writeServiceError(w, err)
		return
	}
	env, err := s.svc.FinalizeEnvelope(r.Context(), r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleEnvelopePDF(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	kind := r.URL.Query().Get("kind")
	if kind == "" {
		kind = "source"
	}
	data, filename, err := s.svc.GetEnvelopePDF(u, r.PathValue("id"), kind)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	disp := "inline"
	if r.URL.Query().Get("download") == "1" {
		disp = "attachment"
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", disp+`; filename="`+safeHeaderFilename(filename)+`"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleEvidenceZIP(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	data, filename, err := s.svc.GetEvidenceZIP(u, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="`+safeHeaderFilename(filename)+`"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

// --- External Token Signing Handlers ---

func (s *Server) handleExtGetSession(w http.ResponseWriter, r *http.Request) {
	env, rec, requiresChallenge, err := s.svc.GetExternalSigningSession(r.PathValue("token"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"envelope":          env,
		"recipient":         rec,
		"requiresChallenge": requiresChallenge,
		"orgName":           s.cfg.OrgName,
	})
}

func (s *Server) handleExtGetPDF(w http.ResponseWriter, r *http.Request) {
	data, filename, err := s.svc.GetExternalEnvelopePDF(r.PathValue("token"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", `inline; filename="`+safeHeaderFilename(filename)+`"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleExtRequestOTP(w http.ResponseWriter, r *http.Request) {
	code, exp, err := s.svc.RequestExternalOTP(r.PathValue("token"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	// In self-hosted zero-SMS mode, return masked hint + dev/manual dispatch code to sender/channel;
	// here we return expiresAt and masked delivery status (and code for self-hosted out-of-band relay).
	writeJSON(w, http.StatusOK, map[string]any{
		"sent":      true,
		"expiresAt": exp,
		"demoCode":  code,
	})
}

func (s *Server) handleExtSaveDraft(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Values []service.FieldValueInput `json:"values"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	if err := s.svc.SaveExternalDraft(r.PathValue("token"), body.Values); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleExtSubmitSign(w http.ResponseWriter, r *http.Request) {
	var in service.SubmitSignInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	in.IP = clientIP(r)
	in.UserAgent = r.UserAgent()
	env, err := s.svc.SubmitExternalSign(r.Context(), r.PathValue("token"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, env)
}

func (s *Server) handleExtDecline(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Reason string `json:"reason"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	if err := s.svc.DeclineExternal(r.PathValue("token"), body.Reason, clientIP(r)); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- Seals & Grants ---

func (s *Server) handleListSeals(w http.ResponseWriter, _ *http.Request, u *service.UserContext) {
	list, err := s.svc.ListSeals(u)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateSeal(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Name            string `json:"name"`
		DepartmentID    string `json:"departmentId"`
		CustodianUserID int64  `json:"custodianUserId"`
		CustodianName   string `json:"custodianName"`
		ImageDataURL    string `json:"imageDataUrl"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	seal, err := s.svc.CreateSeal(u, body.Name, body.DepartmentID, body.CustodianUserID, body.CustodianName, body.ImageDataURL)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, seal)
}

func (s *Server) handleListSealGrants(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	list, err := s.svc.ListSealGrants(u, r.URL.Query().Get("envelopeId"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleRequestSealGrant(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		EnvelopeID  string `json:"envelopeId"`
		SealID      string `json:"sealId"`
		RecipientID string `json:"recipientId"`
		Note        string `json:"note"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	g, err := s.svc.RequestSealGrant(u, body.EnvelopeID, body.SealID, body.RecipientID, body.Note)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, g)
}

func (s *Server) handleDecideSealGrant(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Decision string `json:"decision"`
		Note     string `json:"note"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	g, err := s.svc.DecideSealGrant(u, r.PathValue("id"), body.Decision, body.Note)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, g)
}

// --- Keys & Roles ---

func (s *Server) handleListKeys(w http.ResponseWriter, _ *http.Request, _ *service.UserContext) {
	keys, err := s.svc.ListSigningKeys()
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": keys})
}

func (s *Server) handleRotateKey(w http.ResponseWriter, _ *http.Request, u *service.UserContext) {
	k, err := s.svc.RotateSigningKey(u)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, k)
}

func (s *Server) handleToggleKey(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	if err := s.svc.SetSigningKeyEnabled(u, r.PathValue("keyId"), body.Enabled); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleListRoles(w http.ResponseWriter, _ *http.Request, u *service.UserContext) {
	list, err := s.svc.ListRoles(u)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleUpsertRole(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		UserID       int64  `json:"userId"`
		UserName     string `json:"userName"`
		Role         string `json:"role"`
		DepartmentID string `json:"departmentId"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	rb, err := s.svc.UpsertRole(u, body.UserID, body.UserName, body.Role, body.DepartmentID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, rb)
}

func (s *Server) handleDeleteRole(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	if err := s.svc.DeleteRole(u, r.PathValue("id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- CSV Batches ---

func (s *Server) handleListBatches(w http.ResponseWriter, _ *http.Request, u *service.UserContext) {
	list, err := s.svc.ListCSVBatches(u)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handlePreviewBatch(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var templateID string
	var csvBytes []byte
	ct := strings.ToLower(r.Header.Get("Content-Type"))

	if strings.HasPrefix(ct, "multipart/form-data") {
		if err := r.ParseMultipartForm(12 << 20); err != nil {
			writeError(w, http.StatusBadRequest, "BAD_MULTIPART", "Invalid upload")
			return
		}
		templateID = r.FormValue("templateId")
		file, _, err := r.FormFile("file")
		if err != nil {
			writeError(w, http.StatusBadRequest, "FILE_REQUIRED", "CSV file is required")
			return
		}
		defer file.Close()
		csvBytes, _ = io.ReadAll(io.LimitReader(file, 10<<20))
	} else {
		var body struct {
			TemplateID string `json:"templateId"`
			CSVText    string `json:"csvText"`
		}
		if err := decodeJSON(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
			return
		}
		templateID = body.TemplateID
		csvBytes = []byte(body.CSVText)
	}

	rows, err := s.svc.PreviewCSVBatch(u, templateID, csvBytes)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	validCount := 0
	for _, row := range rows {
		if row.Valid {
			validCount++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"totalRows":  len(rows),
		"validRows":  validCount,
		"failedRows": len(rows) - validCount,
		"rows":       rows,
	})
}

func (s *Server) handleExecuteBatch(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		TemplateID string                `json:"templateId"`
		ExpiresAt  string                `json:"expiresAt"`
		Rows       []service.CSVBatchRow `json:"rows"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload")
		return
	}
	batch, err := s.svc.ExecuteCSVBatch(u, body.TemplateID, body.ExpiresAt, body.Rows)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, batch)
}

func (s *Server) handleRetryBatch(w http.ResponseWriter, r *http.Request, u *service.UserContext) {
	var body struct {
		Rows []service.CSVBatchRow `json:"rows"`
	}
	_ = decodeJSON(r, &body)
	batch, err := s.svc.RetryCSVBatchFailed(u, r.PathValue("id"), body.Rows)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, batch)
}

// --- Response Helpers ---

func decodeJSON(r *http.Request, dst any) error {
	defer r.Body.Close()
	dec := json.NewDecoder(io.LimitReader(r.Body, 16<<20))
	return dec.Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"error": map[string]string{
			"code":    code,
			"message": message,
		},
	})
}

func writeServiceError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, service.ErrNotFound):
		writeError(w, http.StatusNotFound, "NOT_FOUND", err.Error())
	case errors.Is(err, service.ErrForbidden):
		writeError(w, http.StatusForbidden, "FORBIDDEN", err.Error())
	case errors.Is(err, service.ErrConflict):
		writeError(w, http.StatusConflict, "CONFLICT", err.Error())
	case errors.Is(err, service.ErrGone):
		writeError(w, http.StatusGone, "GONE", err.Error())
	case errors.Is(err, service.ErrUnauthorizedChallenge):
		writeError(w, http.StatusForbidden, "CHALLENGE_FAILED", err.Error())
	case errors.Is(err, service.ErrSigningKeyUnavailable):
		writeError(w, http.StatusServiceUnavailable, "SIGNING_KEY_UNAVAILABLE", err.Error())
	case errors.Is(err, service.ErrSealNotApproved):
		writeError(w, http.StatusForbidden, "SEAL_NOT_APPROVED", err.Error())
	case errors.Is(err, service.ErrValidation):
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
	}
}

func clientIP(r *http.Request) string {
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		if idx := strings.Index(xff, ","); idx >= 0 {
			return strings.TrimSpace(xff[:idx])
		}
		return xff
	}
	if xri := strings.TrimSpace(r.Header.Get("X-Real-IP")); xri != "" {
		return xri
	}
	return r.RemoteAddr
}

func safeHeaderFilename(name string) string {
	r := strings.NewReplacer(`"`, "", "\r", "", "\n", "", "/", "_", "\\", "_")
	out := strings.TrimSpace(r.Replace(name))
	if out == "" {
		return "document.pdf"
	}
	return out
}
