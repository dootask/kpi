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

	"github.com/dootask/analytics/internal/auth"
	"github.com/dootask/analytics/internal/config"
	"github.com/dootask/analytics/internal/engine"
	"github.com/dootask/analytics/internal/model"
	"github.com/dootask/analytics/internal/repo"
	"github.com/dootask/analytics/internal/sdk"
	"github.com/dootask/analytics/internal/static"
)

type Server struct {
	cfg   *config.Config
	store *repo.Store
	auth  *auth.Authenticator
	spa   *static.Handler
	mux   *http.ServeMux
}

func NewServer(cfg *config.Config, store *repo.Store, authenticator *auth.Authenticator) http.Handler {
	s := &Server{
		cfg:   cfg,
		store: store,
		auth:  authenticator,
		spa:   static.NewHandler(cfg.StaticDir),
		mux:   http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Strip /apps/analytics prefix if routed directly without nginx rewrite
	if strings.HasPrefix(r.URL.Path, "/apps/analytics/api/") ||
		strings.HasPrefix(r.URL.Path, "/apps/analytics/sdk/") ||
		strings.HasPrefix(r.URL.Path, "/apps/analytics/collect/") ||
		r.URL.Path == "/apps/analytics/healthz" {
		r2 := r.Clone(r.Context())
		r2.URL.Path = strings.TrimPrefix(r.URL.Path, "/apps/analytics")
		s.mux.ServeHTTP(w, r2)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	s.mux.HandleFunc("/healthz", s.handleHealth)
	s.mux.HandleFunc("/sdk/pa.js", sdk.ServeScript)
	s.mux.HandleFunc("/collect/v1/events", s.handleCollect)
	s.mux.HandleFunc("/api/public/shares/", s.handlePublicShares)
	s.mux.HandleFunc("/api/me", s.handleMe)
	s.mux.HandleFunc("/api/dashboard", s.handleDashboard)
	s.mux.HandleFunc("/api/sites", s.handleSitesRoot)
	s.mux.HandleFunc("/api/sites/", s.handleSitesSub)
	s.mux.Handle("/", s.spa)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func decodeBody(r *http.Request, dst any, maxBytes int64) error {
	if maxBytes <= 0 {
		maxBytes = 2 << 20
	}
	defer r.Body.Close()
	lim := io.LimitReader(r.Body, maxBytes)
	dec := json.NewDecoder(lim)
	return dec.Decode(dst)
}

func mapRepoErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, repo.ErrNotFound):
		writeErr(w, http.StatusNotFound, "Resource not found")
	case errors.Is(err, repo.ErrForbidden):
		writeErr(w, http.StatusForbidden, "Permission denied")
	case errors.Is(err, repo.ErrConflict):
		writeErr(w, http.StatusConflict, err.Error())
	case errors.Is(err, repo.ErrInvalid):
		writeErr(w, http.StatusUnprocessableEntity, err.Error())
	default:
		writeErr(w, http.StatusInternalServerError, "Internal server error")
	}
}

func parseSuppressParam(r *http.Request, defaultVal bool) bool {
	raw := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("suppress")))
	if raw == "" {
		return defaultVal
	}
	return raw != "false" && raw != "0" && raw != "no"
}

func (s *Server) requireUser(w http.ResponseWriter, r *http.Request) *model.User {
	u := s.auth.ResolveRequestUser(r)
	if u == nil {
		writeErr(w, http.StatusUnauthorized, "Authentication required")
		return nil
	}
	return u
}

func (s *Server) requireSiteAccess(w http.ResponseWriter, user *model.User, siteIDOrSlug string, minRole string) (*model.Site, string) {
	site, err := s.store.GetSiteByIDOrSlug(siteIDOrSlug)
	if err != nil {
		mapRepoErr(w, err)
		return nil, ""
	}
	role := s.store.ResolveUserRole(user, site.ID)
	if role == "" {
		writeErr(w, http.StatusForbidden, "No access to this site")
		return nil, ""
	}
	rank := map[string]int{"operator": 1, "analyst": 2, "admin": 3}
	if rank[role] < rank[minRole] {
		writeErr(w, http.StatusForbidden, "Insufficient site permissions")
		return nil, ""
	}
	site.Role = role
	return site, role
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "analytics",
		"version": s.cfg.Version,
	})
}

// Public ingestion endpoint (/collect/v1/events)
func (s *Server) handleCollect(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if origin != "" {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
	} else {
		w.Header().Set("Access-Control-Allow-Origin", "*")
	}
	w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	w.Header().Set("Cache-Control", "no-store")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	var payload model.IngestPayload
	if err := decodeBody(r, &payload, 64*1024); err != nil {
		writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	if strings.TrimSpace(payload.SiteKey) == "" {
		writeErr(w, http.StatusBadRequest, "siteKey is required")
		return
	}

	originHost := origin
	if originHost == "" {
		originHost = r.Header.Get("Referer")
	}
	res, err := s.store.IngestEvent(payload, r.UserAgent(), originHost, time.Now().UTC())
	if err != nil {
		if errors.Is(err, repo.ErrNotFound) {
			writeErr(w, http.StatusNotFound, "Unknown siteKey")
			return
		}
		writeErr(w, http.StatusInternalServerError, "Failed to persist event")
		return
	}

	status := http.StatusOK
	if !res.Accepted {
		if res.FilterReason == "daily_quota_exceeded" {
			status = http.StatusTooManyRequests
		} else {
			status = http.StatusForbidden
		}
	}
	writeJSON(w, status, res)
}

// Public frozen share endpoints (/api/public/shares/{token} and /export.csv)
func (s *Server) handlePublicShares(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	if r.Method != http.MethodGet {
		writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}
	rest := strings.TrimPrefix(r.URL.Path, "/api/public/shares/")
	parts := strings.Split(strings.Trim(rest, "/"), "/")
	if len(parts) == 0 || parts[0] == "" {
		writeErr(w, http.StatusNotFound, "Report link is invalid or expired")
		return
	}
	token := parts[0]
	isCSV := len(parts) == 2 && parts[1] == "export.csv"
	passcode := r.Header.Get("X-Share-Passcode")
	if passcode == "" {
		passcode = r.URL.Query().Get("passcode")
	}

	grant, needPasscode, err := s.store.ResolvePublicShare(token, passcode, !isCSV)
	if err != nil {
		// Unified neutral message for nonexistent, revoked, expired, or view-exhausted links
		writeErr(w, http.StatusNotFound, "Report link is unavailable or has expired")
		return
	}
	if needPasscode {
		writeJSON(w, http.StatusUnauthorized, map[string]any{
			"passcodeRequired": true,
			"title":            grant.Title,
			"error":            "Passcode required",
		})
		return
	}

	if isCSV {
		if grant.Snapshot == nil {
			writeErr(w, http.StatusNotFound, "Report link is unavailable or has expired")
			return
		}
		// Public export ALWAYS enforces k-anonymity (<10) suppression
		csvBytes := engine.BuildChannelsCSV(
			grant.Snapshot.Channels,
			true,
			grant.Snapshot.SiteName,
			grant.Snapshot.DateFrom,
			grant.Snapshot.DateTo,
			grant.Snapshot.Timezone,
		)
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="analytics-frozen-report.csv"`)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(csvBytes)
		return
	}

	writeJSON(w, http.StatusOK, grant)
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}
	user := s.requireUser(w, r)
	if user == nil {
		return
	}
	sites, _ := s.store.ListSitesForUser(user)
	writeJSON(w, http.StatusOK, map[string]any{
		"user":      user,
		"version":   s.cfg.Version,
		"siteCount": len(sites),
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}
	user := s.requireUser(w, r)
	if user == nil {
		return
	}
	dash, err := s.store.GetDashboard(user)
	if err != nil {
		mapRepoErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, dash)
}

func (s *Server) handleSitesRoot(w http.ResponseWriter, r *http.Request) {
	user := s.requireUser(w, r)
	if user == nil {
		return
	}
	switch r.Method {
	case http.MethodGet:
		sites, err := s.store.ListSitesForUser(user)
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"sites": sites})
	case http.MethodPost:
		var in repo.SiteInput
		if err := decodeBody(r, &in, 1<<20); err != nil {
			writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
			return
		}
		site, err := s.store.CreateSite(in, user)
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		site.Role = "admin"
		writeJSON(w, http.StatusCreated, site)
	default:
		writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
	}
}

func (s *Server) handleSitesSub(w http.ResponseWriter, r *http.Request) {
	user := s.requireUser(w, r)
	if user == nil {
		return
	}

	rest := strings.TrimPrefix(r.URL.Path, "/api/sites/")
	parts := strings.Split(strings.Trim(rest, "/"), "/")
	if len(parts) == 0 || parts[0] == "" {
		writeErr(w, http.StatusNotFound, "Site not specified")
		return
	}
	siteID := parts[0]

	if len(parts) == 1 {
		switch r.Method {
		case http.MethodGet:
			site, _ := s.requireSiteAccess(w, user, siteID, "operator")
			if site == nil {
				return
			}
			writeJSON(w, http.StatusOK, site)
		case http.MethodPatch, http.MethodPut:
			site, _ := s.requireSiteAccess(w, user, siteID, "admin")
			if site == nil {
				return
			}
			var in repo.SiteInput
			if err := decodeBody(r, &in, 1<<20); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			updated, err := s.store.UpdateSite(site.ID, in, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			updated.Role = "admin"
			writeJSON(w, http.StatusOK, updated)
		case http.MethodDelete:
			site, _ := s.requireSiteAccess(w, user, siteID, "admin")
			if site == nil {
				return
			}
			if err := s.store.DeleteSite(site.ID, user); err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
		default:
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		}
		return
	}

	sub := parts[1]
	switch sub {
	case "members":
		site, _ := s.requireSiteAccess(w, user, siteID, "admin")
		if site == nil {
			return
		}
		if r.Method != http.MethodPut {
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
			return
		}
		var body struct {
			Members []model.SiteMember `json:"members"`
		}
		if err := decodeBody(r, &body, 1<<20); err != nil {
			writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
			return
		}
		members, err := s.store.ReplaceSiteMembers(site.ID, body.Members, user)
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"members": members})

	case "summary":
		site, _ := s.requireSiteAccess(w, user, siteID, "operator")
		if site == nil {
			return
		}
		if r.Method != http.MethodGet {
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
			return
		}
		from := r.URL.Query().Get("from")
		to := r.URL.Query().Get("to")
		// Default suppress=true so OpenAPI / read callers obey k-anonymity (<10) by default
		suppress := parseSuppressParam(r, true)
		sum, err := s.store.GetSiteSummary(site.ID, from, to, suppress)
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, sum)

	case "ingest-health":
		site, _ := s.requireSiteAccess(w, user, siteID, "operator")
		if site == nil {
			return
		}
		if r.Method != http.MethodGet {
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
			return
		}
		health, err := s.store.GetIngestHealth(site.ID, r.URL.Query().Get("from"), r.URL.Query().Get("to"))
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, health)

	case "events":
		site, _ := s.requireSiteAccess(w, user, siteID, "operator")
		if site == nil {
			return
		}
		if r.Method != http.MethodGet {
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
			return
		}
		specs, _ := s.store.ListEventSpecs(site.ID)
		lim, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		recent, _ := s.store.ListRecentEvents(
			site.ID,
			r.URL.Query().Get("eventName"),
			r.URL.Query().Get("from"),
			r.URL.Query().Get("to"),
			lim,
		)
		writeJSON(w, http.StatusOK, map[string]any{
			"specs":  specs,
			"recent": recent,
		})

	case "event-specs":
		if len(parts) == 2 && r.Method == http.MethodPost {
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			var sp model.EventSpec
			if err := decodeBody(r, &sp, 512*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			created, err := s.store.UpsertEventSpec(site.ID, sp, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusCreated, created)
			return
		}
		if len(parts) == 3 {
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			specID := parts[2]
			switch r.Method {
			case http.MethodPatch, http.MethodPut:
				var sp model.EventSpec
				if err := decodeBody(r, &sp, 512*1024); err != nil {
					writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
					return
				}
				sp.ID = specID
				updated, err := s.store.UpsertEventSpec(site.ID, sp, user)
				if err != nil {
					mapRepoErr(w, err)
					return
				}
				writeJSON(w, http.StatusOK, updated)
			case http.MethodDelete:
				if err := s.store.DeleteEventSpec(site.ID, specID, user); err != nil {
					mapRepoErr(w, err)
					return
				}
				writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
			default:
				writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
			}
			return
		}
		writeErr(w, http.StatusNotFound, "Not found")

	case "funnels":
		s.handleFunnels(w, r, user, siteID, parts[2:])

	case "cohorts":
		site, _ := s.requireSiteAccess(w, user, siteID, "operator")
		if site == nil {
			return
		}
		if r.Method != http.MethodGet {
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
			return
		}
		suppress := parseSuppressParam(r, true)
		coh, err := s.store.GetCohort(site.ID, r.URL.Query().Get("from"), r.URL.Query().Get("to"), suppress)
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, coh)

	case "debug":
		if len(parts) == 3 && parts[2] == "send-event" && r.Method == http.MethodPost {
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			var body struct {
				Payload    model.IngestPayload `json:"payload"`
				UserAgent  string              `json:"userAgent"`
				OriginHost string              `json:"originHost"`
			}
			if err := decodeBody(r, &body, 64*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			body.Payload.SiteKey = site.SiteKey
			ua := strings.TrimSpace(body.UserAgent)
			if ua == "" {
				ua = r.UserAgent()
			}
			oh := strings.TrimSpace(body.OriginHost)
			if oh == "" && len(site.DomainAllowlist) > 0 {
				oh = site.DomainAllowlist[0]
			}
			res, err := s.store.IngestEvent(body.Payload, ua, oh, time.Now().UTC())
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, res)
			return
		}
		writeErr(w, http.StatusNotFound, "Not found")

	case "historical-imports":
		switch r.Method {
		case http.MethodGet:
			site, _ := s.requireSiteAccess(w, user, siteID, "operator")
			if site == nil {
				return
			}
			runs, err := s.store.ListImportRuns(site.ID)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"runs": runs})
		case http.MethodPost:
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			var body struct {
				Filename string `json:"filename"`
				CSV      string `json:"csv"`
				DryRun   bool   `json:"dryRun"`
			}
			if err := decodeBody(r, &body, 10<<20); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			run, err := s.store.ImportHistoricalCSV(site.ID, body.Filename, body.CSV, body.DryRun, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, run)
		default:
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		}

	case "erasure":
		switch r.Method {
		case http.MethodGet:
			site, _ := s.requireSiteAccess(w, user, siteID, "admin")
			if site == nil {
				return
			}
			jobs, err := s.store.ListErasureJobs(site.ID)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"jobs": jobs})
		case http.MethodPost:
			site, _ := s.requireSiteAccess(w, user, siteID, "admin")
			if site == nil {
				return
			}
			var body struct {
				VisitorID string `json:"visitorId"`
			}
			if err := decodeBody(r, &body, 64*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			job, err := s.store.EraseVisitorData(site.ID, body.VisitorID, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, job)
		default:
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		}

	case "alerts":
		s.handleAlerts(w, r, user, siteID, parts[2:])

	case "shares":
		s.handleShares(w, r, user, siteID, parts[2:])

	case "export":
		if len(parts) == 3 && parts[2] == "channels.csv" && r.Method == http.MethodGet {
			site, _ := s.requireSiteAccess(w, user, siteID, "operator")
			if site == nil {
				return
			}
			// Default suppress=true so small samples (<10 sessions) are protected!
			suppress := parseSuppressParam(r, true)
			sum, err := s.store.GetSiteSummary(site.ID, r.URL.Query().Get("from"), r.URL.Query().Get("to"), suppress)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			csvBytes := engine.BuildChannelsCSV(sum.Channels, suppress, site.Name, sum.DateFrom, sum.DateTo, site.Timezone)
			w.Header().Set("Content-Type", "text/csv; charset=utf-8")
			w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-channels-%s.csv"`, site.Slug, sum.DateTo))
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(csvBytes)
			return
		}
		writeErr(w, http.StatusNotFound, "Not found")

	case "notify":
		if len(parts) == 3 && parts[2] == "weekly-digest" && r.Method == http.MethodPost {
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			var body struct {
				DialogID int    `json:"dialogId"`
				DateFrom string `json:"dateFrom"`
				DateTo   string `json:"dateTo"`
			}
			if err := decodeBody(r, &body, 64*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			dialogID := body.DialogID
			if dialogID <= 0 {
				dialogID = site.NotifyDialogID
			}
			sum, err := s.store.GetSiteSummary(site.ID, body.DateFrom, body.DateTo, true)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			md := fmt.Sprintf(
				"**转化分析周摘要 · %s**\n统计周期：%s ~ %s（%s）\n- 页面浏览（PV）：%d\n- 会话数：%d\n- 独立访客：%d\n- 目标转化：%d\n- 过滤机器人流量：%d\n> 数据已启用小样本（<10 会话）隐私抑制保护。",
				site.Name, sum.DateFrom, sum.DateTo, site.Timezone,
				int(sum.Pageviews.Current), int(sum.Sessions.Current), int(sum.Visitors.Current), int(sum.GoalConversions.Current),
				sum.FilterTotals.TotalBotFiltered,
			)
			sent := false
			if dialogID > 0 && user.Token != "" {
				if err := s.auth.SendGroupNotice(user.Token, dialogID, md); err == nil {
					sent = true
				}
			}
			s.store.LogAudit(site.ID, "digest", site.ID, "weekly_digest", user.ID, user.Nickname, fmt.Sprintf("dialog=%d sent=%v", dialogID, sent))
			writeJSON(w, http.StatusOK, map[string]any{
				"sent":     sent,
				"dialogId": dialogID,
				"markdown": md,
			})
			return
		}
		writeErr(w, http.StatusNotFound, "Not found")

	case "views":
		switch r.Method {
		case http.MethodGet:
			site, _ := s.requireSiteAccess(w, user, siteID, "operator")
			if site == nil {
				return
			}
			views, err := s.store.ListSavedViews(site.ID)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"views": views})
		case http.MethodPost:
			site, _ := s.requireSiteAccess(w, user, siteID, "operator")
			if site == nil {
				return
			}
			var v model.SavedView
			if err := decodeBody(r, &v, 64*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			created, err := s.store.CreateSavedView(site.ID, v, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusCreated, created)
		case http.MethodDelete:
			site, _ := s.requireSiteAccess(w, user, siteID, "operator")
			if site == nil {
				return
			}
			if len(parts) < 3 {
				writeErr(w, http.StatusNotFound, "View ID required")
				return
			}
			if err := s.store.DeleteSavedView(site.ID, parts[2]); err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
		default:
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		}

	default:
		writeErr(w, http.StatusNotFound, "Unknown API route")
	}
}

func (s *Server) handleFunnels(w http.ResponseWriter, r *http.Request, user *model.User, siteID string, tail []string) {
	if len(tail) == 0 {
		switch r.Method {
		case http.MethodGet:
			site, _ := s.requireSiteAccess(w, user, siteID, "operator")
			if site == nil {
				return
			}
			list, err := s.store.ListFunnels(site.ID)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"funnels": list})
		case http.MethodPost:
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			var f model.FunnelSpec
			if err := decodeBody(r, &f, 512*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			created, err := s.store.CreateFunnel(site.ID, f, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusCreated, created)
		default:
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		}
		return
	}

	if tail[0] == "preview" && r.Method == http.MethodPost {
		site, _ := s.requireSiteAccess(w, user, siteID, "operator")
		if site == nil {
			return
		}
		var body struct {
			Name     string                 `json:"name"`
			Steps    []model.FunnelStepSpec `json:"steps"`
			DateFrom string                 `json:"dateFrom"`
			DateTo   string                 `json:"dateTo"`
			Suppress *bool                  `json:"suppress"`
		}
		if err := decodeBody(r, &body, 512*1024); err != nil {
			writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
			return
		}
		suppress := true
		if body.Suppress != nil {
			suppress = *body.Suppress
		}
		res, err := s.store.RunFunnel(model.FunnelSpec{
			ID:     "preview",
			SiteID: site.ID,
			Name:   body.Name,
			Steps:  body.Steps,
		}, body.DateFrom, body.DateTo, suppress)
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
		return
	}

	funnelID := tail[0]
	if len(tail) == 2 && tail[1] == "run" {
		site, _ := s.requireSiteAccess(w, user, siteID, "operator")
		if site == nil {
			return
		}
		fn, err := s.store.GetFunnel(site.ID, funnelID)
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		from := r.URL.Query().Get("from")
		to := r.URL.Query().Get("to")
		suppress := parseSuppressParam(r, true)
		if r.Method == http.MethodPost {
			var body struct {
				DateFrom string `json:"dateFrom"`
				DateTo   string `json:"dateTo"`
				Suppress *bool  `json:"suppress"`
			}
			_ = decodeBody(r, &body, 64*1024)
			if body.DateFrom != "" {
				from = body.DateFrom
			}
			if body.DateTo != "" {
				to = body.DateTo
			}
			if body.Suppress != nil {
				suppress = *body.Suppress
			}
		} else if r.Method != http.MethodGet {
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
			return
		}
		res, err := s.store.RunFunnel(*fn, from, to, suppress)
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
		return
	}

	if len(tail) == 1 {
		switch r.Method {
		case http.MethodPatch, http.MethodPut:
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			var f model.FunnelSpec
			if err := decodeBody(r, &f, 512*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			updated, err := s.store.UpdateFunnel(site.ID, funnelID, f, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, updated)
		case http.MethodDelete:
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			if err := s.store.DeleteFunnel(site.ID, funnelID, user); err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
		default:
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		}
		return
	}
	writeErr(w, http.StatusNotFound, "Not found")
}

func (s *Server) handleAlerts(w http.ResponseWriter, r *http.Request, user *model.User, siteID string, tail []string) {
	if len(tail) == 0 {
		switch r.Method {
		case http.MethodGet:
			site, _ := s.requireSiteAccess(w, user, siteID, "operator")
			if site == nil {
				return
			}
			rules, err := s.store.ListAlertRules(site.ID)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"alerts": rules})
		case http.MethodPost:
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			var rule model.AlertRule
			if err := decodeBody(r, &rule, 256*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			saved, err := s.store.SaveAlertRule(site.ID, rule, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusCreated, saved)
		default:
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		}
		return
	}

	alertID := tail[0]
	if len(tail) == 2 && tail[1] == "evaluate" && r.Method == http.MethodPost {
		site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
		if site == nil {
			return
		}
		eval, err := s.store.EvaluateAlertRule(site.ID, alertID)
		if err != nil {
			mapRepoErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, eval)
		return
	}
	if len(tail) == 1 {
		site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
		if site == nil {
			return
		}
		switch r.Method {
		case http.MethodPatch, http.MethodPut:
			var rule model.AlertRule
			if err := decodeBody(r, &rule, 256*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			rule.ID = alertID
			saved, err := s.store.SaveAlertRule(site.ID, rule, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, saved)
		case http.MethodDelete:
			if err := s.store.DeleteAlertRule(site.ID, alertID, user); err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
		default:
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		}
		return
	}
	writeErr(w, http.StatusNotFound, "Not found")
}

func (s *Server) handleShares(w http.ResponseWriter, r *http.Request, user *model.User, siteID string, tail []string) {
	if len(tail) == 0 {
		switch r.Method {
		case http.MethodGet:
			site, _ := s.requireSiteAccess(w, user, siteID, "operator")
			if site == nil {
				return
			}
			grants, err := s.store.ListReportGrants(site.ID)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"shares": grants})
		case http.MethodPost:
			site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
			if site == nil {
				return
			}
			var in repo.CreateShareInput
			if err := decodeBody(r, &in, 256*1024); err != nil {
				writeErr(w, http.StatusBadRequest, "Invalid JSON payload")
				return
			}
			grant, err := s.store.CreateReportGrant(site.ID, in, user)
			if err != nil {
				mapRepoErr(w, err)
				return
			}
			writeJSON(w, http.StatusCreated, grant)
		default:
			writeErr(w, http.StatusMethodNotAllowed, "Method not allowed")
		}
		return
	}

	if len(tail) == 2 && tail[1] == "revoke" && r.Method == http.MethodPost {
		site, _ := s.requireSiteAccess(w, user, siteID, "analyst")
		if site == nil {
			return
		}
		if err := s.store.RevokeReportGrant(site.ID, tail[0], user); err != nil {
			mapRepoErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"revoked": true})
		return
	}
	writeErr(w, http.StatusNotFound, "Not found")
}
