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
	"time"

	"github.com/dootask/clinic/internal/auth"
	"github.com/dootask/clinic/internal/config"
	"github.com/dootask/clinic/internal/model"
	"github.com/dootask/clinic/internal/service"
	"github.com/dootask/clinic/internal/static"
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

	// Identity & Dashboard & Operations Metrics
	mux.Handle("GET /api/me", s.requireAuth(s.handleMe))
	mux.Handle("GET /api/dashboard", s.requireAuth(s.handleDashboard))
	mux.Handle("GET /api/operations-metrics", s.requireAuth(s.handleOperationsMetrics))

	// Providers & Slots
	mux.Handle("GET /api/providers", s.requireAuth(s.handleListProviders))
	mux.Handle("POST /api/providers", s.requireAuth(s.handleCreateProvider))
	mux.Handle("PUT /api/providers/{id}", s.requireAuth(s.handleUpdateProvider))
	mux.Handle("GET /api/slots", s.requireAuth(s.handleListSlots))
	mux.Handle("POST /api/slots", s.requireAuth(s.handleCreateSlot))

	// Patients & Consents (authenticated, explicit authorized filters only — NO global search:)
	mux.Handle("GET /api/patients", s.requireAuth(s.handleListPatients))
	mux.Handle("POST /api/patients", s.requireAuth(s.handleCreatePatient))
	mux.Handle("GET /api/patients/{id}/consents", s.requireAuth(s.handleListConsents))
	mux.Handle("POST /api/patients/{id}/consents", s.requireAuth(s.handleGrantConsent))
	mux.Handle("POST /api/consents/{id}/revoke", s.requireAuth(s.handleRevokeConsent))

	// Appointments
	mux.Handle("GET /api/appointments", s.requireAuth(s.handleListAppointments))
	mux.Handle("POST /api/appointments", s.requireAuth(s.handleCreateAppointment))
	mux.Handle("POST /api/appointments/{id}/confirm", s.requireAuth(s.handleConfirmAppointment))
	mux.Handle("POST /api/appointments/{id}/cancel", s.requireAuth(s.handleCancelAppointment))
	mux.Handle("POST /api/appointments/{id}/no-show", s.requireAuth(s.handleNoShowAppointment))
	mux.Handle("POST /api/appointments/{id}/reschedule", s.requireAuth(s.handleRescheduleAppointment))
	mux.Handle("POST /api/appointments/{id}/billing-ref", s.requireAuth(s.handleBillingRef))

	// Check-ins, Waiting Queue & Anonymous Waiting Screen
	mux.Handle("GET /api/checkins", s.requireAuth(s.handleListQueue))
	mux.Handle("POST /api/checkins", s.requireAuth(s.handleCreateCheckin))
	mux.Handle("GET /api/queue", s.requireAuth(s.handleListQueue))
	mux.Handle("POST /api/queue/{id}/call", s.requireAuth(s.handleQueueCall))
	mux.Handle("GET /api/queue/{id}/calls", s.requireAuth(s.handleListQueueCalls))
	mux.Handle("GET /api/queue/screen", s.requireAuth(s.handleWaitingScreen))

	// Short-lived Kiosk Waiting Screen Tokens (default disabled until issued)
	mux.Handle("GET /api/kiosk-tokens", s.requireAuth(s.handleListKioskTokens))
	mux.Handle("POST /api/kiosk-tokens", s.requireAuth(s.handleCreateKioskToken))
	mux.Handle("POST /api/kiosk-tokens/{id}/revoke", s.requireAuth(s.handleRevokeKioskToken))
	mux.HandleFunc("GET /api/public/screen/{token}", s.handlePublicWaitingScreen)

	// Encounters, Clinical Notes, Vitals, Sign & Amend
	mux.Handle("GET /api/encounters", s.requireAuth(s.handleListEncounters))
	mux.Handle("POST /api/encounters", s.requireAuth(s.handleCreateEncounter))
	mux.Handle("GET /api/encounters/{id}", s.requireAuth(s.handleGetEncounter))
	mux.Handle("POST /api/encounters/{id}/notes", s.requireAuth(s.handleSaveEncounterNote))
	mux.Handle("POST /api/encounters/{id}/vitals", s.requireAuth(s.handleRecordVitals))
	mux.Handle("POST /api/encounters/{id}/sign", s.requireAuth(s.handleSignEncounter))
	mux.Handle("POST /api/encounters/{id}/amend", s.requireAuth(s.handleAmendEncounter))

	// Follow-ups & Outbox
	mux.Handle("GET /api/followups", s.requireAuth(s.handleListFollowups))
	mux.Handle("POST /api/followups", s.requireAuth(s.handleCreateFollowup))
	mux.Handle("POST /api/followups/{id}/complete", s.requireAuth(s.handleCompleteFollowup))
	mux.Handle("POST /api/followups/{id}/cancel", s.requireAuth(s.handleCancelFollowup))
	mux.Handle("GET /api/outbox", s.requireAuth(s.handleListOutbox))
	mux.Handle("POST /api/outbox/{id}/retry", s.requireAuth(s.handleRetryOutbox))

	// Attachments (secondary auth + consent check)
	mux.Handle("GET /api/attachments", s.requireAuth(s.handleListAttachments))
	mux.Handle("POST /api/attachments", s.requireAuth(s.handleUploadAttachment))
	mux.Handle("GET /api/attachments/{id}/download", s.requireAuth(s.handleDownloadAttachment))

	// CSV Import / Desensitized Exports
	mux.Handle("POST /api/import/csv-preview", s.requireAuth(s.handleCSVPreview))
	mux.Handle("POST /api/import/csv-commit", s.requireAuth(s.handleCSVCommit))
	mux.Handle("GET /api/export/operations.csv", s.requireAuth(s.handleExportOperationsCSV))
	mux.Handle("GET /api/export/clinical.csv", s.requireAuth(s.handleExportClinicalCSV))

	// Audit, Saved Views, Staff Roles
	mux.Handle("GET /api/audit", s.requireAuth(s.handleListAudit))
	mux.Handle("GET /api/saved-views", s.requireAuth(s.handleListSavedViews))
	mux.Handle("POST /api/saved-views", s.requireAuth(s.handleCreateSavedView))
	mux.Handle("DELETE /api/saved-views/{id}", s.requireAuth(s.handleDeleteSavedView))
	mux.Handle("GET /api/staff-roles", s.requireAuth(s.handleListStaffRoles))
	mux.Handle("PUT /api/staff-roles/{user_id}", s.requireAuth(s.handleUpsertStaffRole))

	// Federated Unified Search (§1.5)
	mux.Handle("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))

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
		// Strip /apps/clinic prefix when accessed directly without nginx rewrite
		if strings.HasPrefix(r.URL.Path, "/apps/clinic/api/") {
			r2 := r.Clone(r.Context())
			r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/clinic")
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
	var se *service.ServiceError
	if errors.As(err, &se) {
		switch {
		case errors.Is(se, service.ErrBadRequest):
			writeErr(w, http.StatusBadRequest, se.Code, se.Message)
		case errors.Is(se, service.ErrNotFound):
			writeErr(w, http.StatusNotFound, se.Code, se.Message)
		case errors.Is(se, service.ErrConflict):
			writeErr(w, http.StatusConflict, se.Code, se.Message)
		case errors.Is(se, service.ErrForbidden), errors.Is(se, service.ErrConsentRevoked):
			writeErr(w, http.StatusForbidden, se.Code, se.Message)
		default:
			writeErr(w, http.StatusInternalServerError, se.Code, se.Message)
		}
		return
	}
	writeErr(w, http.StatusInternalServerError, "internal_error", err.Error())
}

func readJSONBody(r *http.Request, dst any) ([]byte, error) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 2<<20))
	if err != nil {
		return nil, err
	}
	if len(bytes.TrimSpace(raw)) == 0 {
		return raw, nil
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return raw, err
	}
	return raw, nil
}

func hashPayload(raw []byte) string {
	sum := sha256.Sum256(bytes.TrimSpace(raw))
	return hex.EncodeToString(sum[:])
}

// ==================== Handlers ====================

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "clinic",
		"version": s.cfg.Version,
		"time":    time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleMe(w http.ResponseWriter, _ *http.Request, u *model.User) {
	writeJSON(w, http.StatusOK, map[string]any{
		"user": u,
		"config": map[string]any{
			"clinic_name":   s.cfg.ClinicName,
			"timezone":      s.cfg.Timezone,
			"max_upload_mb": s.cfg.MaxUploadMB,
			"today":         s.svc.TodayLocal(),
			"version":       s.cfg.Version,
		},
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request, u *model.User) {
	dept := r.URL.Query().Get("department")
	metrics, err := s.svc.GetOperationsMetrics("", "", dept)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	queue, _ := s.svc.ListQueue(dept, "")
	followups, _ := s.svc.ListFollowups("scheduled", "", "")
	writeJSON(w, http.StatusOK, map[string]any{
		"metrics":           metrics,
		"active_queue":      queue,
		"upcoming_followups": followups,
		"clinical_access":   u.Permissions.ClinicalRead,
	})
}

func (s *Server) handleOperationsMetrics(w http.ResponseWriter, r *http.Request, _ *model.User) {
	q := r.URL.Query()
	m, err := s.svc.GetOperationsMetrics(q.Get("date_from"), q.Get("date_to"), q.Get("department"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, m)
}

func (s *Server) handleListProviders(w http.ResponseWriter, r *http.Request, _ *model.User) {
	q := r.URL.Query()
	list, err := s.svc.ListProviders(q.Get("department"), q.Get("status"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateProvider(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ProviderInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	p, err := s.svc.CreateProvider(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

func (s *Server) handleUpdateProvider(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.ProviderInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	p, err := s.svc.UpdateProvider(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) handleListSlots(w http.ResponseWriter, r *http.Request, _ *model.User) {
	q := r.URL.Query()
	list, err := s.svc.ListSlots(q.Get("date"), q.Get("department"), q.Get("provider_id"), q.Get("status"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateSlot(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.SlotInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	sl, err := s.svc.CreateSlot(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, sl)
}

func (s *Server) handleListPatients(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	list, err := s.svc.ListPatients(u, q.Get("patient_code"), q.Get("appointment_no"), q.Get("phone_last4"), q.Get("consent_status"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreatePatient(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.PatientInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	p, err := s.svc.CreatePatient(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

func (s *Server) handleListConsents(w http.ResponseWriter, r *http.Request, _ *model.User) {
	list, err := s.svc.ListConsents(r.PathValue("id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleGrantConsent(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		ConsentType string `json:"consent_type"`
		ScopeDesc   string `json:"scope_desc"`
	}
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	c, err := s.svc.GrantConsent(u, r.PathValue("id"), in.ConsentType, in.ScopeDesc, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleRevokeConsent(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Reason string `json:"reason"`
	}
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	c, err := s.svc.RevokeConsent(u, r.PathValue("id"), in.Reason, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleListAppointments(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	list, err := s.svc.ListAppointments(u, q.Get("date"), q.Get("department"), q.Get("provider_id"), q.Get("status"), q.Get("q"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateAppointment(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateAppointmentInput
	raw, err := readJSONBody(r, &in)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	idempKey := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	reqHash := hashPayload(raw)
	if idempKey != "" {
		found, st, body, err := s.svc.CheckIdempotency(idempKey, "POST:/appointments", reqHash)
		if err != nil {
			mapServiceErr(w, err)
			return
		}
		if found {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Idempotent-Replay", "true")
			w.WriteHeader(st)
			_, _ = w.Write([]byte(body))
			return
		}
	}

	appt, err := s.svc.CreateAppointment(u, in, idempKey, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	b, _ := json.Marshal(appt)
	if idempKey != "" {
		s.svc.SaveIdempotency(idempKey, "POST:/appointments", reqHash, http.StatusCreated, string(b))
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusCreated)
	_, _ = w.Write(b)
}

func (s *Server) handleConfirmAppointment(w http.ResponseWriter, r *http.Request, u *model.User) {
	appt, err := s.svc.ConfirmAppointment(u, r.PathValue("id"), reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, appt)
}

func (s *Server) handleCancelAppointment(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Reason string `json:"reason"`
	}
	_, _ = readJSONBody(r, &in)
	appt, err := s.svc.CancelAppointment(u, r.PathValue("id"), in.Reason, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, appt)
}

func (s *Server) handleNoShowAppointment(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Reason string `json:"reason"`
	}
	_, _ = readJSONBody(r, &in)
	appt, err := s.svc.MarkNoShow(u, r.PathValue("id"), in.Reason, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, appt)
}

func (s *Server) handleRescheduleAppointment(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		NewSlotID string `json:"new_slot_id"`
		Reason    string `json:"reason"`
	}
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	appt, err := s.svc.RescheduleAppointment(u, r.PathValue("id"), in.NewSlotID, in.Reason, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, appt)
}

func (s *Server) handleBillingRef(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		BillingStatusRef   string `json:"billing_status_ref"`
		BillingExternalRef string `json:"billing_external_ref"`
	}
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	appt, err := s.svc.UpdateBillingRef(u, r.PathValue("id"), in.BillingStatusRef, in.BillingExternalRef, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, appt)
}

func (s *Server) handleCreateCheckin(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CheckinInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	chk, err := s.svc.CreateCheckin(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, chk)
}

func (s *Server) handleListQueue(w http.ResponseWriter, r *http.Request, _ *model.User) {
	q := r.URL.Query()
	list, err := s.svc.ListQueue(q.Get("department"), q.Get("status"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleQueueCall(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.QueueCallInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	chk, err := s.svc.QueueAction(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, chk)
}

func (s *Server) handleListQueueCalls(w http.ResponseWriter, r *http.Request, _ *model.User) {
	list, err := s.svc.ListQueueCalls(r.PathValue("id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleWaitingScreen(w http.ResponseWriter, r *http.Request, _ *model.User) {
	payload, err := s.svc.GetWaitingScreen(r.URL.Query().Get("department"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, payload)
}

func (s *Server) handleListKioskTokens(w http.ResponseWriter, _ *http.Request, u *model.User) {
	list, err := s.svc.ListKioskTokens(u)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateKioskToken(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Name       string `json:"name"`
		Department string `json:"department"`
		TTLHours   int    `json:"ttl_hours"`
	}
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	kt, err := s.svc.CreateKioskToken(u, in.Name, in.Department, in.TTLHours, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, kt)
}

func (s *Server) handleRevokeKioskToken(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.RevokeKioskToken(u, r.PathValue("id"), reqIDFrom(r)); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handlePublicWaitingScreen(w http.ResponseWriter, r *http.Request) {
	payload, err := s.svc.GetPublicWaitingScreen(r.PathValue("token"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, payload)
}

func (s *Server) handleListEncounters(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	list, err := s.svc.ListEncounters(u, q.Get("department"), q.Get("provider_id"), q.Get("status"), q.Get("q"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items":           list,
		"clinical_access": u.Permissions.ClinicalRead,
	})
}

func (s *Server) handleCreateEncounter(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.CreateEncounterInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	enc, err := s.svc.CreateEncounter(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, enc)
}

func (s *Server) handleGetEncounter(w http.ResponseWriter, r *http.Request, u *model.User) {
	enc, err := s.svc.GetEncounter(u, r.PathValue("id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, enc)
}

func (s *Server) handleSaveEncounterNote(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.SaveNoteInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	enc, err := s.svc.SaveEncounterNote(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, enc)
}

func (s *Server) handleRecordVitals(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.VitalInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	enc, err := s.svc.RecordVitals(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, enc)
}

func (s *Server) handleSignEncounter(w http.ResponseWriter, r *http.Request, u *model.User) {
	enc, err := s.svc.SignEncounter(u, r.PathValue("id"), reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, enc)
}

func (s *Server) handleAmendEncounter(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.AmendNoteInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	enc, err := s.svc.AmendEncounter(u, r.PathValue("id"), in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, enc)
}

func (s *Server) handleListFollowups(w http.ResponseWriter, r *http.Request, _ *model.User) {
	q := r.URL.Query()
	list, err := s.svc.ListFollowups(q.Get("status"), q.Get("channel"), q.Get("encounter_id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateFollowup(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in service.FollowupInput
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	fup, err := s.svc.CreateFollowup(u, in, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, fup)
}

func (s *Server) handleCompleteFollowup(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.UpdateFollowupStatus(u, r.PathValue("id"), "completed", reqIDFrom(r)); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleCancelFollowup(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.UpdateFollowupStatus(u, r.PathValue("id"), "cancelled", reqIDFrom(r)); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleListOutbox(w http.ResponseWriter, r *http.Request, _ *model.User) {
	list, err := s.svc.ListOutbox(r.URL.Query().Get("status"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleRetryOutbox(w http.ResponseWriter, r *http.Request, u *model.User) {
	o, err := s.svc.RetryOutbox(u, r.PathValue("id"), reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, o)
}

func (s *Server) handleListAttachments(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	list, err := s.svc.ListAttachments(u, q.Get("patient_id"), q.Get("encounter_id"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleUploadAttachment(w http.ResponseWriter, r *http.Request, u *model.User) {
	maxMem := (s.cfg.MaxUploadMB + 2) * 1024 * 1024
	if err := r.ParseMultipartForm(maxMem); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_multipart", "Expected multipart/form-data upload")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "file_required", "Form field 'file' is required")
		return
	}
	defer file.Close()

	att, err := s.svc.UploadAttachment(
		u,
		r.FormValue("patient_id"),
		r.FormValue("encounter_id"),
		r.FormValue("sensitivity"),
		header.Filename,
		header.Header.Get("Content-Type"),
		file,
		reqIDFrom(r),
	)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, att)
}

func (s *Server) handleDownloadAttachment(w http.ResponseWriter, r *http.Request, u *model.User) {
	att, data, err := s.svc.DownloadAttachment(u, r.PathValue("id"), reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	w.Header().Set("Content-Type", att.ContentType)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename*=UTF-8''%s", url.PathEscape(att.Filename)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleCSVPreview(w http.ResponseWriter, r *http.Request, _ *model.User) {
	var in struct {
		Kind    string `json:"kind"`
		CSVText string `json:"csv_text"`
	}
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	res, err := s.svc.PreviewCSVImport(in.Kind, in.CSVText)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCSVCommit(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Kind    string `json:"kind"`
		CSVText string `json:"csv_text"`
	}
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	res, err := s.svc.CommitCSVImport(u, in.Kind, in.CSVText, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleExportOperationsCSV(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	data, err := s.svc.ExportOperationsCSV(u, q.Get("date"), q.Get("department"), q.Get("status"), reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="clinic-operations-masked.csv"`)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleExportClinicalCSV(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	data, err := s.svc.ExportClinicalCSV(u, q.Get("department"), q.Get("status"), reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="clinic-clinical-desensitized.csv"`)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleListAudit(w http.ResponseWriter, r *http.Request, _ *model.User) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := s.svc.ListAudit(r.URL.Query().Get("entity_type"), limit)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleListSavedViews(w http.ResponseWriter, r *http.Request, u *model.User) {
	list, err := s.svc.ListSavedViews(u.ID, r.URL.Query().Get("tab"))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateSavedView(w http.ResponseWriter, r *http.Request, u *model.User) {
	var in struct {
		Tab        string `json:"tab"`
		Name       string `json:"name"`
		FilterJSON string `json:"filter_json"`
	}
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	v, err := s.svc.CreateSavedView(u.ID, in.Tab, in.Name, in.FilterJSON)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, v)
}

func (s *Server) handleDeleteSavedView(w http.ResponseWriter, r *http.Request, u *model.User) {
	if err := s.svc.DeleteSavedView(u.ID, r.PathValue("id")); err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleListStaffRoles(w http.ResponseWriter, _ *http.Request, u *model.User) {
	list, err := s.svc.ListStaffRoles(u)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleUpsertStaffRole(w http.ResponseWriter, r *http.Request, u *model.User) {
	uid, err := strconv.ParseInt(r.PathValue("user_id"), 10, 64)
	if err != nil || uid <= 0 {
		writeErr(w, http.StatusBadRequest, "invalid_user_id", "Valid user_id is required")
		return
	}
	var in struct {
		DisplayName       string `json:"display_name"`
		Role              string `json:"role"`
		CanExportClinical bool   `json:"can_export_clinical"`
		ProviderID        string `json:"provider_id"`
	}
	if _, err := readJSONBody(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON payload")
		return
	}
	sr, err := s.svc.UpsertStaffRole(u, uid, in.DisplayName, in.Role, in.CanExportClinical, in.ProviderID, reqIDFrom(r))
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sr)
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

	resp, err := s.svc.UnifiedSearch(u, term, limit, offset, isEN)
	if err != nil {
		mapServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}
