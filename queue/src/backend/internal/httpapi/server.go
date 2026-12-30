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

	"github.com/dootask/queue/internal/auth"
	"github.com/dootask/queue/internal/config"
	"github.com/dootask/queue/internal/model"
	"github.com/dootask/queue/internal/service"
	"github.com/dootask/queue/internal/static"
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
		// Support both direct /api/... and prefixed /apps/queue/api/...
		if strings.HasPrefix(r.URL.Path, "/apps/queue/api/") || r.URL.Path == "/apps/queue/healthz" {
			r2 := r.Clone(r.Context())
			r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/queue")
			s.mux.ServeHTTP(w, r2)
			return
		}
		s.mux.ServeHTTP(w, r)
	})
}

func (s *Server) registerRoutes() {
	// Health
	s.mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "app": "queue", "version": s.cfg.Version})
	})

	// Authenticated workspace APIs
	s.mux.HandleFunc("GET /api/me", s.requireAuth(s.handleMe))
	s.mux.HandleFunc("GET /api/departments", s.requireAuth(s.handleDepartments))
	s.mux.HandleFunc("GET /api/dashboard", s.requireAuth(s.handleDashboard))

	// Sites
	s.mux.HandleFunc("GET /api/sites", s.requireAuth(s.handleListSites))
	s.mux.HandleFunc("POST /api/sites", s.requireAuth(s.handleCreateSite))
	s.mux.HandleFunc("PUT /api/sites/{siteId}", s.requireAuth(s.handleUpdateSite))
	s.mux.HandleFunc("POST /api/sites/{siteId}/clone", s.requireAuth(s.handleCloneSite))
	s.mux.HandleFunc("GET /api/sites/{siteId}/load", s.requireAuth(s.handleSiteLoad))
	s.mux.HandleFunc("GET /api/sites/{siteId}/windows/stats", s.requireAuth(s.handleWindowStats))
	s.mux.HandleFunc("GET /api/sites/{siteId}/summary", s.requireAuth(s.handleDaySummary))
	s.mux.HandleFunc("POST /api/sites/{siteId}/handover", s.requireAuth(s.handleHandover))
	s.mux.HandleFunc("GET /api/sites/{siteId}/audit", s.requireAuth(s.handleAudit))
	s.mux.HandleFunc("GET /api/sites/{siteId}/events", s.requireAuth(s.handleListEvents))
	s.mux.HandleFunc("GET /api/sites/{siteId}/stream", s.requireAuth(s.handleSiteStream))

	// CSV Import / Export
	s.mux.HandleFunc("GET /api/sites/{siteId}/export/shift.csv", s.requireAuth(s.handleExportShiftCSV))
	s.mux.HandleFunc("GET /api/sites/{siteId}/export/config.csv", s.requireAuth(s.handleExportConfigCSV))
	s.mux.HandleFunc("POST /api/sites/{siteId}/import/config", s.requireAuth(s.handleImportConfigCSV))

	// Queues
	s.mux.HandleFunc("GET /api/sites/{siteId}/queues", s.requireAuth(s.handleListQueues))
	s.mux.HandleFunc("POST /api/sites/{siteId}/queues", s.requireAuth(s.handleCreateQueue))
	s.mux.HandleFunc("PUT /api/queues/{queueId}", s.requireAuth(s.handleUpdateQueue))
	s.mux.HandleFunc("GET /api/queues/{queueId}/estimate", s.requireAuth(s.handleEstimateWait))

	// Windows
	s.mux.HandleFunc("GET /api/sites/{siteId}/windows", s.requireAuth(s.handleListWindows))
	s.mux.HandleFunc("POST /api/sites/{siteId}/windows", s.requireAuth(s.handleCreateWindow))
	s.mux.HandleFunc("PUT /api/windows/{windowId}", s.requireAuth(s.handleUpdateWindow))
	s.mux.HandleFunc("POST /api/windows/{windowId}/status", s.requireAuth(s.handleWindowStatus))
	s.mux.HandleFunc("POST /api/windows/{windowId}/call-next", s.requireAuth(s.handleCallNext))
	s.mux.HandleFunc("POST /api/windows/{windowId}/recall", s.requireAuth(s.handleRecall))
	s.mux.HandleFunc("POST /api/windows/{windowId}/serve", s.requireAuth(s.handleStartServing))
	s.mux.HandleFunc("POST /api/windows/{windowId}/complete", s.requireAuth(s.handleComplete))
	s.mux.HandleFunc("POST /api/windows/{windowId}/missed", s.requireAuth(s.handleMarkMissed))
	s.mux.HandleFunc("POST /api/windows/{windowId}/recall-missed", s.requireAuth(s.handleRecallMissed))

	// Tickets
	s.mux.HandleFunc("GET /api/sites/{siteId}/tickets", s.requireAuth(s.handleListTickets))
	s.mux.HandleFunc("POST /api/sites/{siteId}/tickets", s.requireAuth(s.handleIssueTicket))
	s.mux.HandleFunc("POST /api/tickets/{ticketId}/cancel", s.requireAuth(s.handleCancelTicket))
	s.mux.HandleFunc("POST /api/tickets/{ticketId}/requeue", s.requireAuth(s.handleRequeueMissed))
	s.mux.HandleFunc("POST /api/tickets/{ticketId}/transfer", s.requireAuth(s.handleTransferTicket))
	s.mux.HandleFunc("POST /api/tickets/{ticketId}/priority", s.requireAuth(s.handleAdjustPriority))

	// Screen & Kiosk Grants
	s.mux.HandleFunc("GET /api/sites/{siteId}/grants", s.requireAuth(s.handleListGrants))
	s.mux.HandleFunc("POST /api/sites/{siteId}/grants", s.requireAuth(s.handleCreateGrant))
	s.mux.HandleFunc("POST /api/grants/{grantId}/revoke", s.requireAuth(s.handleRevokeGrant))

	// Saved Views
	s.mux.HandleFunc("GET /api/sites/{siteId}/views", s.requireAuth(s.handleListViews))
	s.mux.HandleFunc("POST /api/sites/{siteId}/views", s.requireAuth(s.handleCreateView))
	s.mux.HandleFunc("DELETE /api/views/{viewId}", s.requireAuth(s.handleDeleteView))

	// Public / External Channels (strictly token-scoped, no-store cache, zero internal data leak)
	s.mux.HandleFunc("GET /api/public/screen/{token}", s.handlePublicScreen)
	s.mux.HandleFunc("GET /api/public/screen/{token}/events", s.handlePublicScreenEvents)
	s.mux.HandleFunc("GET /api/public/screen/{token}/stream", s.handlePublicScreenStream)
	s.mux.HandleFunc("GET /api/public/kiosk/{token}", s.handlePublicKiosk)
	s.mux.HandleFunc("POST /api/public/kiosk/{token}/take", s.handlePublicKioskTake)
	s.mux.HandleFunc("GET /api/public/ticket/{token}", s.handlePublicTicket)
	s.mux.HandleFunc("POST /api/public/ticket/{token}/cancel", s.handlePublicTicketCancel)

	// Static SPA fallback
	s.mux.Handle("/", s.static)
}

func (s *Server) requireAuth(next func(http.ResponseWriter, *http.Request, *model.User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := s.auth.ResolveRequestUser(r)
		if user == nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		next(w, r, user)
	}
}

func (s *Server) handleMe(w http.ResponseWriter, _ *http.Request, user *model.User) {
	sites, err := s.svc.ListSites(user)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user":    user,
		"sites":   sites,
		"version": s.cfg.Version,
	})
}

func (s *Server) handleDepartments(w http.ResponseWriter, _ *http.Request, user *model.User) {
	depts := s.auth.FetchDepartments(user.Token, user)
	writeJSON(w, http.StatusOK, map[string]any{"departments": depts})
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request, user *model.User) {
	sites, err := s.svc.ListSites(user)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	siteID := strings.TrimSpace(r.URL.Query().Get("site_id"))
	var targetSites []model.Site
	for _, st := range sites {
		if st.IsTemplate {
			continue
		}
		if siteID == "" || st.ID == siteID {
			targetSites = append(targetSites, st)
		}
	}
	totalWaiting := 0
	totalOpenWin := 0
	totalWin := 0
	totalIssued := 0
	totalCompleted := 0
	totalMissed := 0
	for _, st := range targetSites {
		totalWaiting += st.WaitingCount
		totalOpenWin += st.OpenWindows
		totalWin += st.TotalWindows
		if sum, err := s.svc.GetDaySummary(st.ID, ""); err == nil {
			totalIssued += sum.TotalIssued
			totalCompleted += sum.CompletedCount
			totalMissed += sum.MissedCount + sum.ExpiredCount
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"site_count":      len(targetSites),
		"waiting_count":   totalWaiting,
		"open_windows":    totalOpenWin,
		"total_windows":   totalWin,
		"issued_today":    totalIssued,
		"completed_today": totalCompleted,
		"missed_today":    totalMissed,
	})
}

func (s *Server) handleListSites(w http.ResponseWriter, _ *http.Request, user *model.User) {
	sites, err := s.svc.ListSites(user)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sites": sites})
}

func (s *Server) handleCreateSite(w http.ResponseWriter, r *http.Request, user *model.User) {
	var in service.SiteInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	site, err := s.svc.CreateSite(user, in)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"site": site})
}

func (s *Server) handleUpdateSite(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	var in service.SiteInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	site, err := s.svc.UpdateSite(user, siteID, in)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"site": site})
}

func (s *Server) handleCloneSite(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	var in struct {
		Name string `json:"name"`
		Code string `json:"code"`
	}
	_ = decodeJSON(r, &in)
	site, err := s.svc.CloneSiteTemplate(user, siteID, in.Name, in.Code)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"site": site})
}

func (s *Server) handleSiteLoad(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	queues, err := s.svc.ListQueues(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"site_id":      site.ID,
		"site_name":    site.Name,
		"service_date": site.ServiceDate,
		"queues":       queues,
	})
}

func (s *Server) handleWindowStats(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	stats, serviceDate, err := s.svc.GetWindowStats(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"site_id":      siteID,
		"service_date": serviceDate,
		"windows":      stats,
	})
}

func (s *Server) handleDaySummary(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	date := strings.TrimSpace(r.URL.Query().Get("date"))
	sum, err := s.svc.GetDaySummary(siteID, date)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sum)
}

func (s *Server) handleHandover(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	var in struct {
		ServiceDate string `json:"service_date"`
		Note        string `json:"note"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	day, err := s.svc.HandoverServiceDay(user, siteID, in.ServiceDate, in.Note)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"service_day": day})
}

func (s *Server) handleAudit(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	events, err := s.svc.ListAuditEvents(siteID, 80)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": events})
}

func (s *Server) handleListEvents(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	sinceSeq, _ := strconv.ParseInt(r.URL.Query().Get("since_seq"), 10, 64)
	zone := strings.TrimSpace(r.URL.Query().Get("zone"))
	events, err := s.svc.ListCallEventsSince(siteID, zone, sinceSeq, 100)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": events})
}

func (s *Server) handleSiteStream(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	zone := strings.TrimSpace(r.URL.Query().Get("zone"))
	s.streamSSE(w, r, siteID, zone)
}

func (s *Server) handleExportShiftCSV(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	date := strings.TrimSpace(r.URL.Query().Get("date"))
	data, err := s.svc.ExportShiftCSV(siteID, date)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	fname := fmt.Sprintf("queue-shift-%s-%s.csv", site.Code, defaultStr(date, site.ServiceDate))
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, fname))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(data)
}

func (s *Server) handleExportConfigCSV(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	data, err := s.svc.ExportConfigCSV(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="queue-config-%s.csv"`, site.Code))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(data)
}

func (s *Server) handleImportConfigCSV(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	var in struct {
		CSV    string `json:"csv"`
		DryRun bool   `json:"dry_run"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	if len(in.CSV) > 2*1024*1024 {
		writeError(w, http.StatusRequestEntityTooLarge, "too_large", "CSV payload exceeds 2 MB limit")
		return
	}
	res, err := s.svc.ImportConfigCSV(user, siteID, in.CSV, in.DryRun)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// --- Queues ---

func (s *Server) handleListQueues(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	queues, err := s.svc.ListQueues(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"queues": queues})
}

func (s *Server) handleCreateQueue(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	var in service.QueueInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	q, err := s.svc.CreateQueue(user, siteID, in)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"queue": q})
}

func (s *Server) handleUpdateQueue(w http.ResponseWriter, r *http.Request, user *model.User) {
	queueID := r.PathValue("queueId")
	var in service.QueueInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	q, err := s.svc.UpdateQueue(user, queueID, in)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"queue": q})
}

func (s *Server) handleEstimateWait(w http.ResponseWriter, r *http.Request, user *model.User) {
	queueID := r.PathValue("queueId")
	q, err := s.svc.GetQueueByID(queueID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	site, err := s.svc.GetSiteByID(q.SiteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	var aheadPtr *int
	if raw := strings.TrimSpace(r.URL.Query().Get("ahead")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			aheadPtr = &n
		}
	}
	est, err := s.svc.EstimateWait(queueID, aheadPtr)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, est)
}

// --- Windows ---

func (s *Server) handleListWindows(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	wins, err := s.svc.ListWindows(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"windows": wins})
}

func (s *Server) handleCreateWindow(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	var in service.WindowInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	win, err := s.svc.CreateWindow(user, siteID, in)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"window": win})
}

func (s *Server) handleUpdateWindow(w http.ResponseWriter, r *http.Request, user *model.User) {
	windowID := r.PathValue("windowId")
	var in service.WindowInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	win, err := s.svc.UpdateWindow(user, windowID, in)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"window": win})
}

func (s *Server) handleWindowStatus(w http.ResponseWriter, r *http.Request, user *model.User) {
	windowID := r.PathValue("windowId")
	var in struct {
		Status string `json:"status"`
		Reason string `json:"reason"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	win, err := s.svc.SetWindowStatus(user, windowID, in.Status, in.Reason)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"window": win})
}

func (s *Server) handleCallNext(w http.ResponseWriter, r *http.Request, user *model.User) {
	windowID := r.PathValue("windowId")
	var in struct {
		QueueID string `json:"queue_id"`
	}
	_ = decodeJSON(r, &in)
	ticket, ev, err := s.svc.CallNext(user, windowID, in.QueueID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": ticket, "event": ev})
}

func (s *Server) handleRecall(w http.ResponseWriter, r *http.Request, user *model.User) {
	windowID := r.PathValue("windowId")
	var in struct {
		TicketID string `json:"ticket_id"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	ticket, ev, err := s.svc.RecallTicket(user, windowID, in.TicketID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": ticket, "event": ev})
}

func (s *Server) handleStartServing(w http.ResponseWriter, r *http.Request, user *model.User) {
	windowID := r.PathValue("windowId")
	var in struct {
		TicketID string `json:"ticket_id"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	ticket, err := s.svc.StartServing(user, windowID, in.TicketID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": ticket})
}

func (s *Server) handleComplete(w http.ResponseWriter, r *http.Request, user *model.User) {
	windowID := r.PathValue("windowId")
	var in struct {
		TicketID string `json:"ticket_id"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	ticket, err := s.svc.CompleteTicket(user, windowID, in.TicketID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": ticket})
}

func (s *Server) handleMarkMissed(w http.ResponseWriter, r *http.Request, user *model.User) {
	windowID := r.PathValue("windowId")
	var in struct {
		TicketID string `json:"ticket_id"`
		Reason   string `json:"reason"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	ticket, err := s.svc.MarkMissed(user, windowID, in.TicketID, in.Reason)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": ticket})
}

func (s *Server) handleRecallMissed(w http.ResponseWriter, r *http.Request, user *model.User) {
	windowID := r.PathValue("windowId")
	var in struct {
		TicketID string `json:"ticket_id"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	ticket, ev, err := s.svc.RecallMissed(user, windowID, in.TicketID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": ticket, "event": ev})
}

// --- Tickets ---

func (s *Server) handleListTickets(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	site, err := s.svc.GetSiteByID(siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	if !s.svc.CanAccessSite(user, site) {
		writeServiceErr(w, service.ErrForbidden)
		return
	}
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	offset, _ := strconv.Atoi(q.Get("offset"))
	tickets, total, err := s.svc.ListTickets(service.TicketFilter{
		SiteID:      siteID,
		QueueID:     q.Get("queue_id"),
		Status:      q.Get("status"),
		Priority:    q.Get("priority"),
		ServiceDate: q.Get("service_date"),
		Query:       q.Get("q"),
		Limit:       limit,
		Offset:      offset,
	})
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tickets": tickets, "total": total})
}

func (s *Server) handleIssueTicket(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	var in service.IssueTicketInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	in.SiteID = siteID
	if in.Source == "" {
		in.Source = "desk"
	}
	res, err := s.svc.IssueTicket(user, in)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	code := http.StatusCreated
	if res.Deduplicated {
		code = http.StatusOK
	}
	writeJSON(w, code, res)
}

func (s *Server) handleCancelTicket(w http.ResponseWriter, r *http.Request, user *model.User) {
	ticketID := r.PathValue("ticketId")
	var in struct {
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &in)
	t, err := s.svc.CancelTicket(user, ticketID, in.Reason, "desk")
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": t})
}

func (s *Server) handleRequeueMissed(w http.ResponseWriter, r *http.Request, user *model.User) {
	ticketID := r.PathValue("ticketId")
	var in struct {
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &in)
	t, err := s.svc.RequeueMissed(user, ticketID, in.Reason)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": t})
}

func (s *Server) handleTransferTicket(w http.ResponseWriter, r *http.Request, user *model.User) {
	ticketID := r.PathValue("ticketId")
	var in service.TransferInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	t, err := s.svc.TransferTicket(user, ticketID, in)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": t})
}

func (s *Server) handleAdjustPriority(w http.ResponseWriter, r *http.Request, user *model.User) {
	ticketID := r.PathValue("ticketId")
	var in struct {
		Priority string `json:"priority"`
		Reason   string `json:"reason"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	t, err := s.svc.AdjustPriority(user, ticketID, in.Priority, in.Reason)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": t})
}

// --- Grants & Saved Views ---

func (s *Server) handleListGrants(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	grants, err := s.svc.ListScreenGrants(user, siteID)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"grants": grants})
}

func (s *Server) handleCreateGrant(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	var in service.CreateGrantInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	g, err := s.svc.CreateScreenGrant(user, siteID, in)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"grant": g})
}

func (s *Server) handleRevokeGrant(w http.ResponseWriter, r *http.Request, user *model.User) {
	grantID := r.PathValue("grantId")
	if err := s.svc.RevokeScreenGrant(user, grantID); err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleListViews(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	tab := defaultStr(r.URL.Query().Get("tab"), "tickets")
	views, err := s.svc.ListSavedViews(user.ID, siteID, tab)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"views": views})
}

func (s *Server) handleCreateView(w http.ResponseWriter, r *http.Request, user *model.User) {
	siteID := r.PathValue("siteId")
	var in struct {
		Tab        string `json:"tab"`
		Name       string `json:"name"`
		FilterJSON string `json:"filter_json"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	v, err := s.svc.CreateSavedView(user.ID, siteID, in.Tab, in.Name, in.FilterJSON)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"view": v})
}

func (s *Server) handleDeleteView(w http.ResponseWriter, r *http.Request, user *model.User) {
	viewID := r.PathValue("viewId")
	if err := s.svc.DeleteSavedView(user.ID, viewID); err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- Public / External Channels ---

func setPublicHeaders(w http.ResponseWriter, allowedOrigins string) {
	w.Header().Set("Cache-Control", "no-store, private")
	w.Header().Set("Referrer-Policy", "no-referrer")
	if strings.TrimSpace(allowedOrigins) != "" {
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'self' "+strings.TrimSpace(allowedOrigins))
	}
}

func (s *Server) handlePublicScreen(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.Header.Get("X-Queue-Passcode")
	grant, site, err := s.svc.ResolveGrant(token, "screen", passcode)
	if err != nil {
		if errors.Is(err, service.ErrPasscodeRequired) {
			writeError(w, http.StatusForbidden, "passcode_required", "Passcode is required to access this display")
			return
		}
		writeError(w, http.StatusNotFound, "invalid_grant", "This link is invalid, expired, or revoked")
		return
	}
	setPublicHeaders(w, grant.AllowedOrigins)
	snap, err := s.svc.GetPublicScreenSnapshot(site, grant.Zone)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, snap)
}

func (s *Server) handlePublicScreenEvents(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.Header.Get("X-Queue-Passcode")
	grant, site, err := s.svc.ResolveGrant(token, "screen", passcode)
	if err != nil {
		writeError(w, http.StatusNotFound, "invalid_grant", "This link is invalid, expired, or revoked")
		return
	}
	setPublicHeaders(w, grant.AllowedOrigins)
	sinceSeq, _ := strconv.ParseInt(r.URL.Query().Get("since_seq"), 10, 64)
	events, err := s.svc.ListCallEventsSince(site.ID, grant.Zone, sinceSeq, 100)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	// Strip internal actor info from public events
	publicEvs := make([]map[string]any, 0, len(events))
	for _, ev := range events {
		publicEvs = append(publicEvs, map[string]any{
			"seq":         ev.Seq,
			"ticket_no":   ev.TicketNo,
			"queue_name":  ev.QueueName,
			"window_name": ev.WindowName,
			"zone":        ev.Zone,
			"event_type":  ev.EventType,
			"created_at":  ev.CreatedAt,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": publicEvs})
}

func (s *Server) handlePublicScreenStream(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.URL.Query().Get("passcode")
	if passcode == "" {
		passcode = r.Header.Get("X-Queue-Passcode")
	}
	grant, site, err := s.svc.ResolveGrant(token, "screen", passcode)
	if err != nil {
		writeError(w, http.StatusNotFound, "invalid_grant", "This link is invalid, expired, or revoked")
		return
	}
	setPublicHeaders(w, grant.AllowedOrigins)
	s.streamSSE(w, r, site.ID, grant.Zone)
}

func (s *Server) handlePublicKiosk(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcode := r.Header.Get("X-Queue-Passcode")
	grant, site, err := s.svc.ResolveGrant(token, "kiosk", passcode)
	if err != nil {
		if errors.Is(err, service.ErrPasscodeRequired) {
			writeError(w, http.StatusForbidden, "passcode_required", "Passcode is required")
			return
		}
		writeError(w, http.StatusNotFound, "invalid_grant", "This link is invalid, expired, or revoked")
		return
	}
	setPublicHeaders(w, grant.AllowedOrigins)
	info, err := s.svc.GetPublicKioskInfo(site)
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, info)
}

func (s *Server) handlePublicKioskTake(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	passcodeHeader := r.Header.Get("X-Queue-Passcode")
	grant, site, err := s.svc.ResolveGrant(token, "kiosk", passcodeHeader)
	if err != nil {
		writeError(w, http.StatusNotFound, "invalid_grant", "This link is invalid, expired, or revoked")
		return
	}
	setPublicHeaders(w, grant.AllowedOrigins)
	var in struct {
		QueueID     string `json:"queue_id"`
		Source      string `json:"source"` // kiosk | qr
		DeviceKey   string `json:"device_key"`
		CustomerTag string `json:"customer_tag"`
		Passcode    string `json:"passcode"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	src := in.Source
	if src != "qr" {
		src = "kiosk"
	}
	res, err := s.svc.IssueTicket(nil, service.IssueTicketInput{
		SiteID:      site.ID,
		QueueID:     in.QueueID,
		Source:      src,
		Priority:    model.PriorityNormal,
		DeviceKey:   in.DeviceKey,
		CustomerTag: in.CustomerTag,
		Passcode:    in.Passcode,
	})
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	status, _, _ := s.svc.GetPublicTicketByToken(res.Ticket.PublicToken)
	writeJSON(w, http.StatusCreated, map[string]any{
		"ticket_token": res.Ticket.PublicToken,
		"deduplicated": res.Deduplicated,
		"ticket":       status,
	})
}

func (s *Server) handlePublicTicket(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	setPublicHeaders(w, "")
	status, _, err := s.svc.GetPublicTicketByToken(token)
	if err != nil {
		writeError(w, http.StatusNotFound, "invalid_ticket", "Ticket link is invalid or expired")
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *Server) handlePublicTicketCancel(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	setPublicHeaders(w, "")
	_, t, err := s.svc.GetPublicTicketByToken(token)
	if err != nil {
		writeError(w, http.StatusNotFound, "invalid_ticket", "Ticket link is invalid or expired")
		return
	}
	_, err = s.svc.CancelTicket(nil, t.ID, "Customer left queue", "guest")
	if err != nil {
		writeServiceErr(w, err)
		return
	}
	status, _, _ := s.svc.GetPublicTicketByToken(token)
	writeJSON(w, http.StatusOK, status)
}

// --- SSE Streaming with Monotonic Sequence & Last-Event-ID Catch-up ---

func (s *Server) streamSSE(w http.ResponseWriter, r *http.Request, siteID, zone string) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "sse_unsupported", "Streaming unsupported")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	// Determine since_seq from Last-Event-ID header or ?since_seq query param.
	// Only events with seq > sinceSeq are sent (guarantees reconnect never replays old announcements!).
	var sinceSeq int64
	if raw := strings.TrimSpace(r.Header.Get("Last-Event-ID")); raw != "" {
		sinceSeq, _ = strconv.ParseInt(raw, 10, 64)
	}
	if sinceSeq == 0 {
		if raw := strings.TrimSpace(r.URL.Query().Get("since_seq")); raw != "" {
			sinceSeq, _ = strconv.ParseInt(raw, 10, 64)
		}
	}

	sub, cancel := s.svc.Hub().Subscribe(siteID, zone)
	defer cancel()

	// Emit initial ready comment and catch up any missed events strictly > sinceSeq
	_, _ = fmt.Fprintf(w, ": connected\n\n")
	flusher.Flush()

	if sinceSeq > 0 {
		missed, err := s.svc.ListCallEventsSince(siteID, zone, sinceSeq, 100)
		if err == nil {
			for _, ev := range missed {
				writeSSEEvent(w, ev)
				if ev.Seq > sinceSeq {
					sinceSeq = ev.Seq
				}
			}
			flusher.Flush()
		}
	}

	heartbeat := time.NewTicker(20 * time.Second)
	defer heartbeat.Stop()

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case <-heartbeat.C:
			_, _ = fmt.Fprintf(w, ": ping %d\n\n", time.Now().Unix())
			flusher.Flush()
		case ev, ok := <-sub.Ch:
			if !ok {
				return
			}
			if ev.Seq <= sinceSeq {
				continue
			}
			sinceSeq = ev.Seq
			writeSSEEvent(w, ev)
			flusher.Flush()
		}
	}
}

func writeSSEEvent(w http.ResponseWriter, ev model.CallEvent) {
	payload, _ := json.Marshal(map[string]any{
		"seq":         ev.Seq,
		"site_id":     ev.SiteID,
		"ticket_id":   ev.TicketID,
		"ticket_no":   ev.TicketNo,
		"queue_id":    ev.QueueID,
		"queue_name":  ev.QueueName,
		"window_id":   ev.WindowID,
		"window_name": ev.WindowName,
		"zone":        ev.Zone,
		"event_type":  ev.EventType,
		"created_at":  ev.CreatedAt,
	})
	_, _ = fmt.Fprintf(w, "id: %d\nevent: call\ndata: %s\n\n", ev.Seq, payload)
}

// --- JSON & Error Helpers ---

func decodeJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return nil
	}
	defer r.Body.Close()
	lim := io.LimitReader(r.Body, 4*1024*1024)
	dec := json.NewDecoder(lim)
	err := dec.Decode(dst)
	if errors.Is(err, io.EOF) {
		return nil
	}
	return err
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"error": code, "message": msg})
}

func writeServiceErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, service.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, service.ErrForbidden):
		writeError(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, service.ErrInvalidInput):
		writeError(w, http.StatusUnprocessableEntity, "invalid_input", err.Error())
	case errors.Is(err, service.ErrInvalidState):
		writeError(w, http.StatusConflict, "invalid_state", err.Error())
	case errors.Is(err, service.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, service.ErrNoWaitingTicket):
		writeError(w, http.StatusNotFound, "no_waiting_ticket", "No waiting ticket available for this window")
	case errors.Is(err, service.ErrRateLimited):
		writeError(w, http.StatusTooManyRequests, "rate_limited", "Too many requests, please wait a moment")
	case errors.Is(err, service.ErrRemoteDisabled):
		writeError(w, http.StatusForbidden, "remote_disabled", "Remote ticketing is disabled at this site")
	case errors.Is(err, service.ErrPasscodeRequired):
		writeError(w, http.StatusForbidden, "passcode_required", "Valid passcode is required")
	case errors.Is(err, service.ErrQueueFull):
		writeError(w, http.StatusConflict, "queue_full", "Queue waiting capacity reached")
	case errors.Is(err, service.ErrGraceExpired):
		writeError(w, http.StatusConflict, "grace_expired", "Missed ticket grace period has expired")
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func defaultStr(v, fb string) string {
	v = strings.TrimSpace(v)
	if v == "" {
		return fb
	}
	return v
}
