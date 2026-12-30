package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/newsletter/internal/auth"
	"github.com/dootask/newsletter/internal/config"
	"github.com/dootask/newsletter/internal/model"
	"github.com/dootask/newsletter/internal/sanitize"
	"github.com/dootask/newsletter/internal/service"
	"github.com/dootask/newsletter/internal/static"
	"github.com/google/uuid"
)

type Server struct {
	cfg    *config.Config
	auth   *auth.Authenticator
	svc    *service.Service
	static *static.Handler
	mux    *http.ServeMux
}

func NewServer(cfg *config.Config, authenticator *auth.Authenticator, svc *service.Service) *Server {
	s := &Server{
		cfg:    cfg,
		auth:   authenticator,
		svc:    svc,
		static: static.NewHandler(cfg.StaticDir),
		mux:    http.NewServeMux(),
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
			writeJSON(w, http.StatusBadRequest, map[string]any{
				"request_id": uuid.NewString(),
				"code":       "bad_request",
				"message":    "invalid path",
			})
			return
		}
		// Strip /apps/newsletter prefix if accessed directly without nginx rewrite
		if strings.HasPrefix(r.URL.Path, static.BasePath+"/") {
			r2 := r.Clone(r.Context())
			r2.URL.Path = strings.TrimPrefix(r.URL.Path, static.BasePath)
			s.mux.ServeHTTP(w, r2)
			return
		}
		s.mux.ServeHTTP(w, r)
	})
}

func (s *Server) registerRoutes() {
	// Health
	s.mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "version": s.cfg.Version})
	})

	// Public routes (C7: strict no-store, no-referrer, rate-limited)
	s.mux.HandleFunc("GET /public/info", s.handlePublicInfo)
	s.mux.HandleFunc("POST /public/subscribe", s.handlePublicSubscribe)
	s.mux.HandleFunc("GET /public/confirm", s.handlePublicConfirmGet)
	s.mux.HandleFunc("POST /public/confirm", s.handlePublicConfirmPost)
	s.mux.HandleFunc("GET /public/unsubscribe", s.handlePublicUnsubscribeGet)
	s.mux.HandleFunc("POST /public/unsubscribe", s.handlePublicUnsubscribePost)

	// Signed external delivery event webhook (HMAC-SHA256 verified, replay-protected)
	s.mux.HandleFunc("POST /api/callbacks/delivery-events", s.handleDeliveryEventCallback)

	// Common C5 endpoints
	s.mux.HandleFunc("GET /api/me", s.withAuth(s.handleGetMe))
	s.mux.HandleFunc("GET /api/dashboard", s.withAuth(s.handleGetDashboard))
	s.mux.HandleFunc("GET /api/settings", s.withAuth(s.handleGetSettings))
	s.mux.HandleFunc("PUT /api/settings", s.withAuth(s.handleUpdateSettings))
	s.mux.HandleFunc("GET /api/templates", s.withAuth(s.handleListTemplates))
	s.mux.HandleFunc("POST /api/templates", s.withAuth(s.handleCreateTemplate))
	s.mux.HandleFunc("POST /api/templates/{id}/versions", s.withAuth(s.handleCreateTemplateVersion))
	s.mux.HandleFunc("POST /api/imports/preview", s.withAuth(s.handlePreviewSubscriberImport))
	s.mux.HandleFunc("POST /api/imports/{id}/commit", s.withAuth(s.handleCommitImportByID))
	s.mux.HandleFunc("GET /api/imports/{id}", s.withAuth(s.handleGetImport))
	s.mux.HandleFunc("POST /api/exports", s.withAuth(s.handleCreateExport))
	s.mux.HandleFunc("GET /api/jobs/{id}", s.withAuth(s.handleGetJob))
	s.mux.HandleFunc("POST /api/files", s.withAuth(s.handleUploadFile))
	s.mux.HandleFunc("GET /api/files/{id}/download", s.withAuth(s.handleDownloadFile))
	s.mux.HandleFunc("GET /api/audit-events", s.withAuth(s.handleListAuditEvents))
	s.mux.HandleFunc("DELETE /api/drafts/{kind}/{id}", s.withAuth(s.handleDeleteDraft))

	// Newsletter §2.4 Domain Endpoints
	s.mux.HandleFunc("GET /api/subscribers", s.withAuth(s.handleListSubscribers))
	s.mux.HandleFunc("GET /api/subscribers/{id}/consent-events", s.withAuth(s.handleListConsentEvents))
	s.mux.HandleFunc("POST /api/subscribers/{id}/privacy-delete", s.withAuth(s.handlePrivacyDeleteSubscriber))
	s.mux.HandleFunc("POST /api/subscribers/import-preview", s.withAuth(s.handlePreviewSubscriberImport))
	s.mux.HandleFunc("POST /api/subscribers/import", s.withAuth(s.handleCommitSubscriberImport))

	s.mux.HandleFunc("GET /api/lists", s.withAuth(s.handleListLists))
	s.mux.HandleFunc("GET /api/tags", s.withAuth(s.handleListTags))
	s.mux.HandleFunc("GET /api/segments", s.withAuth(s.handleListSegments))
	s.mux.HandleFunc("POST /api/segments/preview", s.withAuth(s.handlePreviewSegment))
	s.mux.HandleFunc("POST /api/segments", s.withAuth(s.handleSaveSegment))

	s.mux.HandleFunc("GET /api/suppressions", s.withAuth(s.handleListSuppressions))
	s.mux.HandleFunc("POST /api/suppressions", s.withAuth(s.handleAddSuppression))

	s.mux.HandleFunc("GET /api/campaigns", s.withAuth(s.handleListCampaigns))
	s.mux.HandleFunc("POST /api/campaigns", s.withAuth(s.handleCreateCampaign))
	s.mux.HandleFunc("GET /api/campaigns/{id}", s.withAuth(s.handleGetCampaign))
	s.mux.HandleFunc("PATCH /api/campaigns/{id}", s.withAuth(s.handleUpdateCampaign))
	s.mux.HandleFunc("POST /api/campaigns/{id}/preview", s.withAuth(s.handlePreviewCampaign))
	s.mux.HandleFunc("GET /api/campaigns/{id}/eml", s.withAuth(s.handleExportCampaignEML))
	s.mux.HandleFunc("POST /api/campaigns/{id}/test", s.withAuth(s.handleSendCampaignTest))
	s.mux.HandleFunc("POST /api/campaigns/{id}/submit", s.withAuth(s.handleSubmitCampaign))
	s.mux.HandleFunc("POST /api/campaigns/{id}/review", s.withAuth(s.handleReviewCampaign))
	s.mux.HandleFunc("POST /api/campaigns/{id}/schedule", s.withAuth(s.handleScheduleCampaign))
	s.mux.HandleFunc("POST /api/campaigns/{id}/dispatch", s.withAuth(s.handleDispatchCampaign))
	s.mux.HandleFunc("POST /api/campaigns/{id}/pause", s.withAuth(s.handlePauseCampaign))
	s.mux.HandleFunc("POST /api/campaigns/{id}/resume", s.withAuth(s.handleResumeCampaign))
	s.mux.HandleFunc("POST /api/campaigns/{id}/cancel", s.withAuth(s.handleCancelCampaign))
	s.mux.HandleFunc("GET /api/campaigns/{id}/deliveries", s.withAuth(s.handleListDeliveries))
	s.mux.HandleFunc("GET /api/campaigns/{id}/metrics", s.withAuth(s.handleGetCampaignMetrics))

	s.mux.HandleFunc("POST /api/deliveries/{id}/retry-uncertain", s.withAuth(s.handleRetryUncertain))
	s.mux.HandleFunc("POST /api/bounces/import", s.withAuth(s.handleImportBounces))

	s.mux.HandleFunc("GET /api/sender-identities", s.withAuth(s.handleListSenderIdentities))
	s.mux.HandleFunc("GET /api/smtp-channels", s.withAuth(s.handleListSMTPChannels))
	s.mux.HandleFunc("POST /api/smtp-channels", s.withAuth(s.handleConfigureSMTP))
	s.mux.HandleFunc("POST /api/smtp-channels/{id}/test", s.withAuth(s.handleTestSMTP))
	s.mux.HandleFunc("GET /api/simulated-inbox", s.withAuth(s.handleListSimulatedInbox))

	// Federated search (§1.5)
	s.mux.HandleFunc("GET /api/unified-search", s.withAuth(s.handleUnifiedSearch))

	// Static SPA fallback
	s.mux.Handle("/", s.static)
}

type authedHandler func(w http.ResponseWriter, r *http.Request, u *model.User, reqID string)

func (s *Server) withAuth(next authedHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		reqID := strings.TrimSpace(r.Header.Get("X-Request-Id"))
		if reqID == "" {
			reqID = uuid.NewString()
		}
		w.Header().Set("X-Request-Id", reqID)
		w.Header().Set("Cache-Control", "no-store")

		u := s.auth.ResolveRequestUser(r)
		if u == nil {
			writeJSON(w, http.StatusUnauthorized, map[string]any{
				"request_id": reqID,
				"code":       "unauthorized",
				"message":    "valid Bearer application token is required",
			})
			return
		}
		next(w, r, u, reqID)
	}
}

func (s *Server) deriveBaseURL(r *http.Request) string {
	scheme := "https"
	if p := strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")); p != "" {
		scheme = p
	} else if r.TLS == nil && strings.HasPrefix(r.Host, "127.0.0.1") || strings.HasPrefix(r.Host, "localhost") {
		scheme = "http"
	}
	host := strings.TrimSpace(r.Host)
	if host == "" {
		return s.svc.PublicBaseURL("")
	}
	return s.svc.PublicBaseURL(scheme + "://" + host)
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, reqID string, err error) {
	var appErr *service.AppError
	if errors.As(err, &appErr) {
		payload := map[string]any{
			"request_id": reqID,
			"code":       appErr.Code,
			"message":    appErr.Message,
		}
		if len(appErr.FieldErrors) > 0 {
			payload["field_errors"] = appErr.FieldErrors
		}
		writeJSON(w, appErr.Status, payload)
		return
	}
	writeJSON(w, http.StatusInternalServerError, map[string]any{
		"request_id": reqID,
		"code":       "internal_error",
		"message":    "unexpected server error",
	})
}

func readBodyAndIdem(r *http.Request) ([]byte, string, string, error) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 12*1024*1024))
	if err != nil {
		return nil, "", "", err
	}
	sum := sha256.Sum256(raw)
	return raw, hex.EncodeToString(sum[:]), strings.TrimSpace(r.Header.Get("Idempotency-Key")), nil
}

func wantsJSON(r *http.Request) bool {
	if r.URL.Query().Get("format") == "json" {
		return true
	}
	accept := strings.ToLower(r.Header.Get("Accept"))
	return strings.Contains(accept, "application/json") && !strings.Contains(accept, "text/html")
}

func setPublicSecurityHeaders(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store, private")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
}

// ============================================================
// Public Handlers
// ============================================================

func (s *Server) handlePublicInfo(w http.ResponseWriter, r *http.Request) {
	setPublicSecurityHeaders(w)
	ws, dom := "default", "default"
	writeJSON(w, http.StatusOK, map[string]any{
		"publication_name":       s.svc.GetSettingString(ws, dom, "publication_name", "青杉设计周刊"),
		"privacy_policy_version": s.svc.GetSettingString(ws, dom, "privacy_policy_version", "2027-01"),
		"privacy_policy_summary": s.svc.GetSettingString(ws, dom, "privacy_policy_summary", "我们仅将邮箱用于自愿订阅刊物投递，支持随时一键退订。"),
		"as_of":                  time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handlePublicSubscribe(w http.ResponseWriter, r *http.Request) {
	setPublicSecurityHeaders(w)
	reqID := uuid.NewString()
	var in service.PublicSubscribeInput
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&in); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON payload"))
		return
	}
	clientIP := r.Header.Get("X-Real-IP")
	if clientIP == "" {
		clientIP = r.RemoteAddr
	}
	res, err := s.svc.RequestSubscription(clientIP, s.deriveBaseURL(r), in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusAccepted, res)
}

func (s *Server) handlePublicConfirmGet(w http.ResponseWriter, r *http.Request) {
	setPublicSecurityHeaders(w)
	if !wantsJSON(r) {
		s.static.ServeHTTP(w, r)
		return
	}
	reqID := uuid.NewString()
	tok := r.URL.Query().Get("token")
	res, err := s.svc.PreviewConfirmation(tok)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handlePublicConfirmPost(w http.ResponseWriter, r *http.Request) {
	setPublicSecurityHeaders(w)
	reqID := uuid.NewString()
	var body struct {
		Token string `json:"token"`
	}
	ct := strings.ToLower(r.Header.Get("Content-Type"))
	if strings.Contains(ct, "application/x-www-form-urlencoded") {
		_ = r.ParseForm()
		body.Token = r.FormValue("token")
	} else {
		_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	}
	if body.Token == "" {
		body.Token = r.URL.Query().Get("token")
	}
	res, err := s.svc.ConfirmSubscription(body.Token)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handlePublicUnsubscribeGet(w http.ResponseWriter, r *http.Request) {
	setPublicSecurityHeaders(w)
	if !wantsJSON(r) {
		s.static.ServeHTTP(w, r)
		return
	}
	tok := r.URL.Query().Get("token")
	info := s.svc.GetUnsubscribePageInfo(tok)
	writeJSON(w, http.StatusOK, info)
}

// handlePublicUnsubscribePost supports both browser form POST and RFC 8058 one-click POST
// (`List-Unsubscribe=One-Click` form body + `?token=...`) without requiring login, cookies, or CSRF.
func (s *Server) handlePublicUnsubscribePost(w http.ResponseWriter, r *http.Request) {
	setPublicSecurityHeaders(w)
	reqID := uuid.NewString()
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	source := "web_one_click"

	ct := strings.ToLower(r.Header.Get("Content-Type"))
	if strings.Contains(ct, "application/json") {
		var body struct {
			Token string `json:"token"`
		}
		if json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body) == nil && body.Token != "" {
			token = strings.TrimSpace(body.Token)
		}
	} else {
		_ = r.ParseForm()
		if v := strings.TrimSpace(r.FormValue("token")); v != "" {
			token = v
		}
		if strings.EqualFold(strings.TrimSpace(r.FormValue("List-Unsubscribe")), "One-Click") {
			source = "rfc8058_one_click"
		}
	}

	res, err := s.svc.UnsubscribeByToken(token, source)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// ============================================================
// Signed Callback Handler
// ============================================================

func (s *Server) handleDeliveryEventCallback(w http.ResponseWriter, r *http.Request) {
	reqID := uuid.NewString()
	raw, err := io.ReadAll(io.LimitReader(r.Body, 2*1024*1024))
	if err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "read_error", "failed to read body"))
		return
	}
	var in service.CallbackEventInput
	if err := json.Unmarshal(raw, &in); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON payload"))
		return
	}
	sig := r.Header.Get("X-Newsletter-Signature")
	res, err := s.svc.ReceiveDeliveryEvent(raw, sig, in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// ============================================================
// Common C5 Handlers
// ============================================================

func (s *Server) handleGetMe(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	writeJSON(w, http.StatusOK, map[string]any{
		"user":    u,
		"version": s.cfg.Version,
		"as_of":   time.Now().UTC().Format(time.RFC3339),
	})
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

	isEN := isEnglishAcceptLanguage(r.Header.Get("Accept-Language"))

	resp, err := s.svc.UnifiedSearch(u, term, limit, offset, isEN)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func isEnglishAcceptLanguage(header string) bool {
	h := strings.TrimSpace(strings.ToLower(header))
	if h == "" {
		return false
	}
	// Inspect the highest-priority (first) language tag in Accept-Language
	first := h
	if idx := strings.Index(first, ","); idx >= 0 {
		first = strings.TrimSpace(first[:idx])
	}
	if idx := strings.Index(first, ";"); idx >= 0 {
		first = strings.TrimSpace(first[:idx])
	}
	return first == "en" || strings.HasPrefix(first, "en-")
}

func (s *Server) handleGetDashboard(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	dash, err := s.svc.GetDashboard(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, dash)
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	st, err := s.svc.GetSettings(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body map[string]any
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	st, err := s.svc.UpdateSettings(u, reqID, body)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleListTemplates(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListTemplates(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		Code        string `json:"code"`
		Name        string `json:"name"`
		Description string `json:"description"`
		Subject     string `json:"subject"`
		HTML        string `json:"html"`
		Text        string `json:"text"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	tpl, err := s.svc.CreateTemplate(u, reqID, body.Code, body.Name, body.Description, body.Subject, body.HTML, body.Text)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusCreated, tpl)
}

func (s *Server) handleCreateTemplateVersion(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	id := r.PathValue("id")
	var body struct {
		Subject string `json:"subject"`
		HTML    string `json:"html"`
		Text    string `json:"text"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	v, err := s.svc.CreateTemplateVersion(u, reqID, id, body.Subject, body.HTML, body.Text)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusCreated, v)
}

func (s *Server) handleGetImport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	run, err := s.svc.GetImportRun(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleCommitImportByID(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		ConfirmSourceProof bool `json:"confirm_source_proof"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	run, err := s.svc.CommitSubscriberImport(u, reqID, r.PathValue("id"), body.ConfirmSourceProof)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleCreateExport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		Kind       string `json:"kind"` // consent_proofs_csv | campaign_metrics_csv
		CampaignID string `json:"campaign_id"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	if u.IsAI {
		writeError(w, reqID, service.NewErr(http.StatusForbidden, "ai_forbidden", "bulk data export is restricted to authorized human operators"))
		return
	}
	if body.Kind == "campaign_metrics_csv" && body.CampaignID != "" {
		m, err := s.svc.GetCampaignMetrics(u, body.CampaignID)
		if err != nil {
			writeError(w, reqID, err)
			return
		}
		var buf bytes.Buffer
		buf.WriteString("\uFEFF")
		cw := csv.NewWriter(&buf)
		_ = cw.Write([]string{"campaign_code", "status", "frozen_eligible", "queued", "submitted_to_relay", "delivered", "failed", "uncertain", "suppressed", "cancelled", "eml_exports", "as_of"})
		_ = cw.Write([]string{
			sanitize.NeutralizeCSVFormula(m.CampaignCode), m.CampaignStatus,
			strconv.Itoa(m.FrozenEligibleBaseline), strconv.Itoa(m.QueuedCount),
			strconv.Itoa(m.SubmittedToRelayCount), strconv.Itoa(m.DeliveredCount),
			strconv.Itoa(m.FailedCount), strconv.Itoa(m.UncertainCount),
			strconv.Itoa(m.SuppressedCount), strconv.Itoa(m.CancelledCount),
			strconv.Itoa(m.EMLExportCount), m.AsOf,
		})
		cw.Flush()
		writeJSON(w, http.StatusOK, map[string]any{"kind": body.Kind, "filename": m.CampaignCode + "-metrics.csv", "csv": buf.String()})
		return
	}

	subs, err := s.svc.ListSubscribers(u, "all", "all", "all", "", false, 100)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	var buf bytes.Buffer
	buf.WriteString("\uFEFF")
	cw := csv.NewWriter(&buf)
	_ = cw.Write([]string{"subscriber_id", "email_masked", "display_name", "status", "consent_generation", "policy_version", "source", "proof_ref", "updated_at"})
	for _, sub := range subs {
		_ = cw.Write([]string{
			sanitize.NeutralizeCSVFormula(sub.ID),
			sanitize.NeutralizeCSVFormula(sub.EmailMasked),
			sanitize.NeutralizeCSVFormula(sub.DisplayName),
			sub.Status,
			strconv.Itoa(sub.ConsentGeneration),
			sanitize.NeutralizeCSVFormula(sub.PolicyVersion),
			sanitize.NeutralizeCSVFormula(sub.Source),
			sanitize.NeutralizeCSVFormula(sub.ProofRef),
			sub.UpdatedAt,
		})
	}
	cw.Flush()
	writeJSON(w, http.StatusOK, map[string]any{"kind": "consent_proofs_csv", "filename": "newsletter-consent-proofs.csv", "csv": buf.String()})
}

func (s *Server) handleGetJob(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	j, err := s.svc.GetJob(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, j)
}

func (s *Server) handleUploadFile(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	if err := r.ParseMultipartForm(21 << 20); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_multipart", "multipart form required"))
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "missing_file", "file field is required"))
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, 21<<20))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	ct := http.DetectContentType(data)
	meta, err := s.svc.SaveFile(u, header.Filename, ct, data)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusCreated, meta)
}

func (s *Server) handleDownloadFile(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	name, ct, data, err := s.svc.ReadFile(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", name))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleListAuditEvents(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	lim, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := s.svc.ListAuditEvents(u, lim)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleDeleteDraft(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	if err := s.svc.DeleteDraft(u, reqID, r.PathValue("kind"), r.PathValue("id")); err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// ============================================================
// Subscribers, Segments & Suppressions Handlers
// ============================================================

func (s *Server) handleListSubscribers(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	reveal := q.Get("reveal") == "true" || q.Get("reveal") == "1"
	items, err := s.svc.ListSubscribers(u, q.Get("status"), q.Get("list"), q.Get("tag"), q.Get("q"), reveal, limit)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleListConsentEvents(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.GetSubscriberConsentEvents(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handlePrivacyDeleteSubscriber(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		Reason string `json:"reason"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	if err := s.svc.PrivacyDeleteSubscriber(u, reqID, r.PathValue("id"), body.Reason); err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "suppression_digest_retained": true})
}

func (s *Server) handlePreviewSubscriberImport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.ImportPreviewInput
	if err := json.NewDecoder(io.LimitReader(r.Body, 11<<20)).Decode(&in); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON payload"))
		return
	}
	run, err := s.svc.PreviewSubscriberImport(u, in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleCommitSubscriberImport(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	raw, hash, idemKey, err := readBodyAndIdem(r)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	if hit, code, cached, iErr := s.svc.CheckIdempotency(u.WorkspaceID, u.DomainID, idemKey, r.Method, r.URL.Path, hash); iErr != nil {
		writeError(w, reqID, iErr)
		return
	} else if hit {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(code)
		_, _ = w.Write([]byte(cached))
		return
	}

	var body struct {
		ImportID           string `json:"import_id"`
		ConfirmSourceProof bool   `json:"confirm_source_proof"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON payload"))
		return
	}
	run, err := s.svc.CommitSubscriberImport(u, reqID, body.ImportID, body.ConfirmSourceProof)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	b, _ := json.Marshal(run)
	s.svc.SaveIdempotency(u.WorkspaceID, u.DomainID, idemKey, r.Method, r.URL.Path, hash, http.StatusOK, string(b))
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleListLists(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListLists(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleListTags(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListTags(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleListSegments(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListSegments(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handlePreviewSegment(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		SegmentID string            `json:"segment_id"`
		Rule      model.SegmentRule `json:"rule"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	res, err := s.svc.PreviewSegment(u, body.Rule, body.SegmentID)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleSaveSegment(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.SaveSegmentInput
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&in); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	seg, err := s.svc.SaveSegment(u, reqID, in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusCreated, seg)
}

func (s *Server) handleListSuppressions(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListSuppressions(u, r.URL.Query().Get("reason"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleAddSuppression(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		Email  string `json:"email"`
		Reason string `json:"reason"`
		Note   string `json:"note"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	entry, err := s.svc.AddSuppression(u, reqID, body.Email, body.Reason, body.Note)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusCreated, entry)
}

// ============================================================
// Campaigns, Deliveries & Channels Handlers
// ============================================================

func (s *Server) handleListCampaigns(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListCampaigns(u, r.URL.Query().Get("status"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleCreateCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	raw, hash, idemKey, err := readBodyAndIdem(r)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	if hit, code, cached, iErr := s.svc.CheckIdempotency(u.WorkspaceID, u.DomainID, idemKey, r.Method, r.URL.Path, hash); iErr != nil {
		writeError(w, reqID, iErr)
		return
	} else if hit {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(code)
		_, _ = w.Write([]byte(cached))
		return
	}
	var in service.CreateCampaignInput
	if err := json.Unmarshal(raw, &in); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	c, err := s.svc.CreateCampaignDraft(u, reqID, in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	b, _ := json.Marshal(c)
	s.svc.SaveIdempotency(u.WorkspaceID, u.DomainID, idemKey, r.Method, r.URL.Path, hash, http.StatusCreated, string(b))
	writeJSON(w, http.StatusCreated, c)
}

func (s *Server) handleGetCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	c, err := s.svc.GetCampaign(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleUpdateCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.UpdateCampaignInput
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&in); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	c, err := s.svc.UpdateCampaignDraft(u, reqID, r.PathValue("id"), in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handlePreviewCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		SampleName string `json:"sample_name"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	res, err := s.svc.PreviewCampaign(u, r.PathValue("id"), body.SampleName, s.deriveBaseURL(r))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleExportCampaignEML(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	sampleName := r.URL.Query().Get("sample_name")
	fname, eml, err := s.svc.ExportCampaignEML(u, reqID, r.PathValue("id"), sampleName, s.deriveBaseURL(r))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	if wantsJSON(r) {
		writeJSON(w, http.StatusOK, map[string]any{"filename": fname, "eml": eml, "counted_as_relay_submission": false})
		return
	}
	w.Header().Set("Content-Type", "message/rfc822; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", fname))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(eml))
}

func (s *Server) handleSendCampaignTest(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		RecipientEmail string `json:"recipient_email"`
		SampleName     string `json:"sample_name"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	item, err := s.svc.SendCampaignTest(u, reqID, r.PathValue("id"), body.RecipientEmail, body.SampleName, s.deriveBaseURL(r))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (s *Server) handleSubmitCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		ExpectedVersion int `json:"expected_version"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	c, err := s.svc.SubmitCampaignReview(u, reqID, r.PathValue("id"), body.ExpectedVersion)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleReviewCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		Decision        string `json:"decision"`
		Note            string `json:"note"`
		ExpectedVersion int    `json:"expected_version"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	c, err := s.svc.ReviewCampaign(u, reqID, r.PathValue("id"), body.Decision, body.Note, body.ExpectedVersion)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleScheduleCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.ScheduleCampaignInput
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&in)
	c, err := s.svc.ScheduleCampaign(u, reqID, r.PathValue("id"), in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleDispatchCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		MaxBatch int `json:"max_batch"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	res, err := s.svc.ProcessCampaignQueue(r.Context(), u, r.PathValue("id"), s.deriveBaseURL(r), body.MaxBatch)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handlePauseCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	c, err := s.svc.PauseCampaign(u, reqID, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleResumeCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	c, err := s.svc.ResumeCampaign(u, reqID, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleCancelCampaign(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		Reason string `json:"reason"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	c, err := s.svc.CancelCampaign(u, reqID, r.PathValue("id"), body.Reason)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleListDeliveries(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListCampaignDeliveries(u, r.PathValue("id"), r.URL.Query().Get("status"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": "", "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleGetCampaignMetrics(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	m, err := s.svc.GetCampaignMetrics(u, r.PathValue("id"))
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, m)
}

func (s *Server) handleRetryUncertain(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.RetryUncertainInput
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&in); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	d, err := s.svc.RetryUncertainDelivery(r.Context(), u, reqID, r.PathValue("id"), s.deriveBaseURL(r), in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, d)
}

func (s *Server) handleImportBounces(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		Items []service.BounceImportItem `json:"items"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	res, err := s.svc.ImportBounces(u, reqID, body.Items)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListSenderIdentities(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListSenderIdentities(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleListSMTPChannels(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	items, err := s.svc.ListSMTPChannels(u)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}

func (s *Server) handleConfigureSMTP(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var in service.ConfigureSMTPInput
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&in); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	ch, err := s.svc.ConfigureSMTPChannel(u, reqID, in)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, ch)
}

func (s *Server) handleTestSMTP(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	var body struct {
		TestRecipient string `json:"test_recipient"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		writeError(w, reqID, service.NewErr(http.StatusBadRequest, "invalid_json", "invalid JSON"))
		return
	}
	res, err := s.svc.TestSMTPChannel(r.Context(), u, reqID, r.PathValue("id"), body.TestRecipient)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListSimulatedInbox(w http.ResponseWriter, r *http.Request, u *model.User, reqID string) {
	lim, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := s.svc.ListSimulatedInbox(u, lim)
	if err != nil {
		writeError(w, reqID, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "as_of": time.Now().UTC().Format(time.RFC3339)})
}
