package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/dootask/fieldservice/internal/auth"
	"github.com/dootask/fieldservice/internal/config"
	"github.com/dootask/fieldservice/internal/service"
	"github.com/dootask/fieldservice/internal/static"
)

type Server struct {
	cfg           *config.Config
	svc           *service.Service
	authenticator *auth.Authenticator
	staticHandler *static.Handler
}

func NewServer(cfg *config.Config, svc *service.Service, authenticator *auth.Authenticator) *Server {
	return &Server{
		cfg:           cfg,
		svc:           svc,
		authenticator: authenticator,
		staticHandler: static.NewHandler(cfg.StaticDir),
	}
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{
		"error": map[string]any{
			"code":    code,
			"message": msg,
		},
	})
}

func handleServiceError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, service.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, service.ErrForbidden):
		writeError(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, service.ErrConflict), errors.Is(err, service.ErrOnlineRequired):
		writeError(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, service.ErrValidation):
		writeError(w, http.StatusUnprocessableEntity, "validation_error", err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func decodeJSON(r *http.Request, dst any) error {
	defer r.Body.Close()
	lim := io.LimitReader(r.Body, 4<<20)
	dec := json.NewDecoder(lim)
	if err := dec.Decode(dst); err != nil {
		if errors.Is(err, io.EOF) {
			return nil
		}
		return err
	}
	return nil
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	if strings.HasPrefix(p, static.BasePath+"/api/") || p == static.BasePath+"/api" {
		p = strings.TrimPrefix(p, static.BasePath)
	}

	if strings.HasPrefix(p, "/api/") || p == "/api" {
		s.serveAPI(w, r, p)
		return
	}
	s.staticHandler.ServeHTTP(w, r)
}

func (s *Server) serveAPI(w http.ResponseWriter, r *http.Request, p string) {
	// Public endpoints (no auth token required)
	if p == "/api/health" && r.Method == http.MethodGet {
		writeJSON(w, http.StatusOK, map[string]any{
			"status":  "ok",
			"service": "fieldservice",
			"version": s.cfg.Version,
		})
		return
	}

	if strings.HasPrefix(p, "/api/public/share/") && r.Method == http.MethodGet {
		token := strings.TrimPrefix(p, "/api/public/share/")
		token = strings.Trim(token, "/")
		if token == "" || strings.Contains(token, "/") {
			writeError(w, http.StatusNotFound, "not_found", "invalid share token")
			return
		}
		view, err := s.svc.GetPublicShare(r.Context(), token)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, view)
		return
	}

	// All other API routes require verified Bearer app token
	user := s.authenticator.Resolve(r)
	if user == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized", "valid Bearer token is required")
		return
	}

	switch {
	case p == "/api/me" && r.Method == http.MethodGet:
		dash, _ := s.svc.GetDashboard(r.Context(), user)
		writeJSON(w, http.StatusOK, map[string]any{
			"user":            user,
			"orgName":         s.cfg.OrgName,
			"defaultTimezone": s.cfg.DefaultTimezone,
			"maxUploadMb":     s.cfg.MaxUploadMB,
			"version":         s.cfg.Version,
			"templates":       service.BuiltinTemplates(),
			"dashboard":       dash,
		})
		return

	case p == "/api/dashboard" && r.Method == http.MethodGet:
		dash, err := s.svc.GetDashboard(r.Context(), user)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, dash)
		return

	case p == "/api/unified-search" && r.Method == http.MethodGet:
		s.handleUnifiedSearch(w, r, user)
		return

	case p == "/api/sla-metrics" && r.Method == http.MethodGet:
		q := r.URL.Query()
		metrics, err := s.svc.GetSLAMetrics(r.Context(), user, q.Get("customer"), q.Get("site"), q.Get("from"), q.Get("to"))
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, metrics)
		return

	case p == "/api/offline/sync" && r.Method == http.MethodPost:
		var in service.OfflineSyncInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		res, err := s.svc.SyncOfflineEvents(r.Context(), user, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
		return

	case p == "/api/ai/checklist-draft" && r.Method == http.MethodPost:
		var in struct {
			EquipmentCode string `json:"equipmentCode"`
			ServiceType   string `json:"serviceType"`
		}
		_ = decodeJSON(r, &in)
		writeJSON(w, http.StatusOK, s.svc.AIDraftChecklist(r.Context(), in.EquipmentCode, in.ServiceType))
		return

	case p == "/api/service-orders/export" && r.Method == http.MethodGet:
		f := parseOrderFilter(r)
		csvBytes, err := s.svc.ExportOrdersCSV(r.Context(), user, f)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="fieldservice-orders.csv"`)
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(csvBytes)
		return

	case p == "/api/service-orders/import" && r.Method == http.MethodPost:
		dryRun := r.URL.Query().Get("dryRun") == "true" || r.URL.Query().Get("dryRun") == "1"
		var rawCSV []byte
		ct := strings.ToLower(r.Header.Get("Content-Type"))
		if strings.HasPrefix(ct, "multipart/form-data") {
			if err := r.ParseMultipartForm(10 << 20); err != nil {
				writeError(w, http.StatusBadRequest, "bad_multipart", err.Error())
				return
			}
			file, _, err := r.FormFile("file")
			if err != nil {
				writeError(w, http.StatusBadRequest, "missing_file", "file field is required")
				return
			}
			defer file.Close()
			rawCSV, err = io.ReadAll(io.LimitReader(file, 5<<20))
			if err != nil {
				writeError(w, http.StatusBadRequest, "read_error", err.Error())
				return
			}
		} else {
			var in struct {
				CSV    string `json:"csv"`
				DryRun *bool  `json:"dryRun"`
			}
			if err := decodeJSON(r, &in); err != nil {
				writeError(w, http.StatusBadRequest, "bad_json", err.Error())
				return
			}
			if in.DryRun != nil {
				dryRun = *in.DryRun
			}
			rawCSV = []byte(in.CSV)
		}
		res, err := s.svc.ImportOrdersCSV(r.Context(), user, rawCSV, dryRun)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
		return

	case p == "/api/service-orders" && r.Method == http.MethodGet:
		f := parseOrderFilter(r)
		res, err := s.svc.ListOrders(r.Context(), user, f)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
		return

	case p == "/api/service-orders" && r.Method == http.MethodPost:
		idemKey := r.Header.Get("Idempotency-Key")
		if status, body, ok := s.svc.CheckIdempotency(idemKey, "create_order"); ok {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(status)
			_, _ = w.Write([]byte(body))
			return
		}
		var in service.CreateOrderInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.CreateOrder(r.Context(), user, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		raw, _ := json.Marshal(detail)
		s.svc.SaveIdempotency(idemKey, "create_order", http.StatusCreated, string(raw))
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write(raw)
		return

	case strings.HasPrefix(p, "/api/service-orders/"):
		s.handleServiceOrderSubroute(w, r, user, strings.TrimPrefix(p, "/api/service-orders/"))
		return

	case strings.HasPrefix(p, "/api/tasks/"):
		s.handleTaskSubroute(w, r, user, strings.TrimPrefix(p, "/api/tasks/"))
		return

	case p == "/api/reports" && r.Method == http.MethodGet:
		reps, err := s.svc.ListReports(r.Context(), user)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": reps})
		return

	case strings.HasPrefix(p, "/api/reports/"):
		s.handleReportSubroute(w, r, user, strings.TrimPrefix(p, "/api/reports/"))
		return

	case strings.HasPrefix(p, "/api/attachments/") && r.Method == http.MethodGet:
		attID := strings.Trim(strings.TrimPrefix(p, "/api/attachments/"), "/")
		att, data, err := s.svc.DownloadAttachment(r.Context(), user, attID)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		w.Header().Set("Content-Type", att.MimeType)
		w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s"`, strings.ReplaceAll(att.Filename, `"`, "")))
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "private, max-age=300")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(data)
		return

	case strings.HasPrefix(p, "/api/share-links/") && r.Method == http.MethodPatch:
		token := strings.Trim(strings.TrimPrefix(p, "/api/share-links/"), "/")
		var in struct {
			Enabled bool `json:"enabled"`
		}
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		sl, err := s.svc.ToggleShareLink(r.Context(), user, token, in.Enabled)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, sl)
		return
	}

	writeError(w, http.StatusNotFound, "not_found", "endpoint not found")
}

func (s *Server) handleServiceOrderSubroute(w http.ResponseWriter, r *http.Request, user *auth.User, rest string) {
	parts := strings.Split(strings.Trim(rest, "/"), "/")
	if len(parts) == 1 && parts[0] != "" && r.Method == http.MethodGet {
		detail, err := s.svc.GetOrderDetail(r.Context(), user, parts[0])
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
		return
	}
	if len(parts) == 2 && parts[1] == "assign" && r.Method == http.MethodPost {
		var in service.AssignInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.AssignOrder(r.Context(), user, parts[0], in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
		return
	}
	writeError(w, http.StatusNotFound, "not_found", "service-order route not found")
}

func (s *Server) handleTaskSubroute(w http.ResponseWriter, r *http.Request, user *auth.User, rest string) {
	parts := strings.Split(strings.Trim(rest, "/"), "/")
	if len(parts) < 2 {
		writeError(w, http.StatusNotFound, "not_found", "task route not found")
		return
	}
	taskID := parts[0]
	action := parts[1]

	switch {
	case len(parts) == 2 && action == "depart" && r.Method == http.MethodPost:
		var in service.CheckinInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.DepartTask(r.Context(), user, taskID, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
		return

	case len(parts) == 2 && action == "arrive" && r.Method == http.MethodPost:
		var in service.CheckinInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, deduplicated, err := s.svc.ArriveTask(r.Context(), user, taskID, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"deduplicated": deduplicated,
			"detail":       detail,
		})
		return

	case len(parts) == 2 && action == "checklist" && r.Method == http.MethodPost:
		var in service.SubmitChecklistInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.SubmitChecklist(r.Context(), user, taskID, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
		return

	case len(parts) == 2 && action == "materials" && r.Method == http.MethodPost:
		var in service.RecordMaterialsInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		res, err := s.svc.RecordMaterials(r.Context(), user, taskID, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
		return

	case len(parts) == 4 && action == "materials" && parts[3] == "approve" && r.Method == http.MethodPost:
		matID := parts[2]
		var in struct {
			Approve bool   `json:"approve"`
			Notes   string `json:"notes"`
		}
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.ApproveExtraMaterial(r.Context(), user, taskID, matID, in.Approve, in.Notes)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
		return

	case len(parts) == 2 && action == "signoff" && r.Method == http.MethodPost:
		var in service.SignoffInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.SignoffTask(r.Context(), user, taskID, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
		return

	case len(parts) == 2 && action == "complete" && r.Method == http.MethodPost:
		var in service.CompleteInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.CompleteTask(r.Context(), user, taskID, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
		return

	case len(parts) == 2 && action == "revisit" && r.Method == http.MethodPost:
		var in service.RevisitInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.CreateRevisit(r.Context(), user, taskID, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, detail)
		return

	case len(parts) == 2 && action == "cancel" && r.Method == http.MethodPost:
		var in struct {
			Reason string `json:"reason"`
		}
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.CancelTask(r.Context(), user, taskID, in.Reason)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
		return

	case len(parts) == 2 && action == "mute-sla" && r.Method == http.MethodPost:
		var in struct {
			Hours int `json:"hours"`
		}
		_ = decodeJSON(r, &in)
		detail, err := s.svc.MuteSLA(r.Context(), user, taskID, in.Hours)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, detail)
		return

	case len(parts) == 2 && action == "attachments" && r.Method == http.MethodPost:
		maxBytes := s.cfg.MaxUploadMB << 20
		if err := r.ParseMultipartForm(maxBytes + (1 << 20)); err != nil {
			writeError(w, http.StatusBadRequest, "bad_multipart", err.Error())
			return
		}
		file, header, err := r.FormFile("file")
		if err != nil {
			writeError(w, http.StatusBadRequest, "missing_file", "file field is required")
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, maxBytes+1))
		if err != nil {
			writeError(w, http.StatusBadRequest, "read_error", err.Error())
			return
		}
		category := r.FormValue("category")
		att, err := s.svc.UploadAttachment(r.Context(), user, taskID, category, header.Filename, data)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, att)
		return

	case len(parts) == 2 && action == "share-links" && r.Method == http.MethodPost:
		var in struct {
			Enabled     bool `json:"enabled"`
			ExpireHours int  `json:"expireHours"`
		}
		_ = decodeJSON(r, &in)
		sl, err := s.svc.CreateOrUpdateShareLink(r.Context(), user, taskID, in.Enabled, in.ExpireHours)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, sl)
		return
	}

	writeError(w, http.StatusNotFound, "not_found", "task subroute not found")
}

func (s *Server) handleReportSubroute(w http.ResponseWriter, r *http.Request, user *auth.User, rest string) {
	parts := strings.Split(strings.Trim(rest, "/"), "/")
	if len(parts) == 1 && parts[0] != "" && r.Method == http.MethodGet {
		rep, _, err := s.svc.GetReport(r.Context(), user, parts[0])
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, rep)
		return
	}
	if len(parts) == 2 && parts[1] == "pdf" && r.Method == http.MethodGet {
		rep, pdfBytes, err := s.svc.GetReport(r.Context(), user, parts[0])
		if err != nil {
			handleServiceError(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s-v%d.pdf"`, rep.OrderNo, rep.Version))
		w.Header().Set("Cache-Control", "private, max-age=300")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(pdfBytes)
		return
	}
	if len(parts) == 2 && parts[1] == "revise" && r.Method == http.MethodPost {
		var in struct {
			RevisionReason string `json:"revisionReason"`
			Summary        string `json:"summary"`
		}
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		rep, err := s.svc.ReviseReport(r.Context(), user, parts[0], in.RevisionReason, in.Summary)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, rep)
		return
	}
	writeError(w, http.StatusNotFound, "not_found", "report subroute not found")
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, user *auth.User) {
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

	if term == "" {
		writeJSON(w, http.StatusOK, service.UnifiedSearchResponse{
			Entries:     []service.UnifiedSearchEntry{},
			IsPaginated: false,
			Cursor:      "",
		})
		return
	}

	resp, err := s.svc.UnifiedSearch(r.Context(), user, service.UnifiedSearchOptions{
		Term:   term,
		Limit:  limit,
		Offset: offset,
		Lang:   r.Header.Get("Accept-Language"),
	})
	if err != nil {
		handleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func parseOrderFilter(r *http.Request) service.OrderFilter {
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	pageSize, _ := strconv.Atoi(q.Get("pageSize"))
	techID, _ := strconv.ParseInt(q.Get("techId"), 10, 64)
	return service.OrderFilter{
		Customer:    q.Get("customer"),
		Site:        q.Get("site"),
		Skill:       q.Get("skill"),
		Status:      q.Get("status"),
		ServiceType: q.Get("serviceType"),
		TechID:      techID,
		From:        q.Get("from"),
		To:          q.Get("to"),
		Page:        page,
		PageSize:    pageSize,
	}
}
