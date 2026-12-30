package httpapi

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/trade-docs/internal/auth"
	"github.com/dootask/trade-docs/internal/config"
	"github.com/dootask/trade-docs/internal/db"
	"github.com/dootask/trade-docs/internal/docengine"
	"github.com/dootask/trade-docs/internal/model"
	"github.com/dootask/trade-docs/internal/static"
)

type Server struct {
	cfg           *config.Config
	db            *sql.DB
	authenticator *auth.Authenticator
	staticHandler *static.Handler
	mux           *http.ServeMux
}

func NewServer(cfg *config.Config, database *sql.DB, authenticator *auth.Authenticator) *Server {
	s := &Server{
		cfg:           cfg,
		db:            database,
		authenticator: authenticator,
		staticHandler: static.NewHandler(cfg.StaticDir),
		mux:           http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Strip /apps/trade-docs prefix if called directly without nginx rewrite
	if strings.HasPrefix(r.URL.Path, static.BasePath+"/api/") {
		r2 := r.Clone(r.Context())
		r2.URL.Path = strings.TrimPrefix(r.URL.Path, static.BasePath)
		s.mux.ServeHTTP(w, r2)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Public endpoints (no bearer auth)
	s.mux.HandleFunc("GET /api/health", s.handleHealth)
	s.mux.HandleFunc("GET /api/public/share/{token}", s.handlePublicShareGet)
	s.mux.HandleFunc("GET /api/public/share/{token}/export", s.handlePublicShareExport)

	// Authenticated system endpoints
	s.mux.Handle("GET /api/me", s.requireAuth(s.handleGetMe))
	s.mux.Handle("GET /api/dashboard", s.requireAuth(s.handleGetDashboard))
	s.mux.Handle("GET /api/departments", s.requireAuth(s.handleGetDepartments))
	s.mux.Handle("GET /api/audit-logs", s.requireAuth(s.handleListAuditLogs))
	s.mux.Handle("GET /api/unified-search", s.requireAuth(s.handleUnifiedSearch))

	// Master data & templates & import
	s.mux.Handle("GET /api/parties", s.requireAuth(s.handleListParties))
	s.mux.Handle("POST /api/parties", s.requireAuth(s.handleCreateParty))
	s.mux.Handle("PUT /api/parties/{id}", s.requireAuth(s.handleUpdateParty))
	s.mux.Handle("DELETE /api/parties/{id}", s.requireAuth(s.handleDeleteParty))

	s.mux.Handle("GET /api/goods", s.requireAuth(s.handleListGoods))
	s.mux.Handle("POST /api/goods", s.requireAuth(s.handleCreateGoods))
	s.mux.Handle("PUT /api/goods/{id}", s.requireAuth(s.handleUpdateGoods))
	s.mux.Handle("DELETE /api/goods/{id}", s.requireAuth(s.handleDeleteGoods))

	s.mux.Handle("GET /api/box-templates", s.requireAuth(s.handleListBoxTemplates))
	s.mux.Handle("POST /api/box-templates", s.requireAuth(s.handleCreateBoxTemplate))
	s.mux.Handle("PUT /api/box-templates/{id}", s.requireAuth(s.handleUpdateBoxTemplate))
	s.mux.Handle("DELETE /api/box-templates/{id}", s.requireAuth(s.handleDeleteBoxTemplate))

	s.mux.Handle("GET /api/orders", s.requireAuth(s.handleListOrders))
	s.mux.Handle("POST /api/orders", s.requireAuth(s.handleCreateOrder))

	s.mux.Handle("GET /api/templates", s.requireAuth(s.handleListTemplates))
	s.mux.Handle("POST /api/templates", s.requireAuth(s.handleCreateTemplate))
	s.mux.Handle("PUT /api/templates/{id}", s.requireAuth(s.handleUpdateTemplate))

	s.mux.Handle("POST /api/import/preview", s.requireAuth(s.handleImportPreview))
	s.mux.Handle("POST /api/import/commit", s.requireAuth(s.handleImportCommit))

	// Shipments, allocations, packages, validation, snapshots, diff, exports
	s.mux.Handle("GET /api/shipments", s.requireAuth(s.handleListShipments))
	s.mux.Handle("POST /api/shipments", s.requireAuth(s.handleCreateShipment))
	s.mux.Handle("POST /api/shipments/draft", s.requireAuth(s.handleCreateShipment))
	s.mux.Handle("GET /api/shipments/{id}", s.requireAuth(s.handleGetShipment))
	s.mux.Handle("PUT /api/shipments/{id}", s.requireAuth(s.handleUpdateShipment))
	s.mux.Handle("DELETE /api/shipments/{id}", s.requireAuth(s.handleDeleteShipment))
	s.mux.Handle("POST /api/shipments/{id}/copy", s.requireAuth(s.handleCopyShipment))
	s.mux.Handle("POST /api/shipments/{id}/sync-overrides", s.requireAuth(s.handleSyncOverrides))

	s.mux.Handle("POST /api/shipments/{id}/allocations", s.requireAuth(s.handleAddAllocation))
	s.mux.Handle("PUT /api/shipments/{id}/allocations/{allocId}", s.requireAuth(s.handleUpdateAllocation))
	s.mux.Handle("DELETE /api/shipments/{id}/allocations/{allocId}", s.requireAuth(s.handleDeleteAllocation))

	s.mux.Handle("POST /api/shipments/{id}/packages", s.requireAuth(s.handleAddPackage))
	s.mux.Handle("PUT /api/shipments/{id}/packages/{pkgId}", s.requireAuth(s.handleUpdatePackage))
	s.mux.Handle("DELETE /api/shipments/{id}/packages/{pkgId}", s.requireAuth(s.handleDeletePackage))

	s.mux.Handle("GET /api/shipments/{id}/totals", s.requireAuth(s.handleGetShipmentTotals))
	s.mux.Handle("GET /api/shipments/{id}/validate", s.requireAuth(s.handleValidateDocumentSet))
	s.mux.Handle("POST /api/shipments/{id}/issue", s.requireAuth(s.handleIssueVersion))
	s.mux.Handle("GET /api/shipments/{id}/versions/{rev}", s.requireAuth(s.handleGetVersion))
	s.mux.Handle("POST /api/shipments/{id}/versions/{rev}/void", s.requireAuth(s.handleVoidVersion))
	s.mux.Handle("GET /api/shipments/{id}/diff", s.requireAuth(s.handleDiffRevisions))
	s.mux.Handle("GET /api/shipments/{id}/export", s.requireAuth(s.handleExportShipment))

	// Versions ledger, dispatches, shares
	s.mux.Handle("GET /api/versions", s.requireAuth(s.handleListVersions))
	s.mux.Handle("GET /api/dispatches", s.requireAuth(s.handleListDispatches))
	s.mux.Handle("POST /api/dispatches", s.requireAuth(s.handleCreateDispatch))
	s.mux.Handle("GET /api/shares", s.requireAuth(s.handleListShares))
	s.mux.Handle("POST /api/shares", s.requireAuth(s.handleCreateShare))
	s.mux.Handle("POST /api/shares/{id}/revoke", s.requireAuth(s.handleRevokeShare))

	// Static SPA handler (must be last)
	s.mux.Handle("/", s.staticHandler)
}

func (s *Server) requireAuth(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := s.authenticator.ResolveRequestUser(r)
		if user == nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		next(w, r.WithContext(auth.WithUser(r.Context(), user)))
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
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

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 10<<20))
	return dec.Decode(dst)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "trade-docs",
		"version": s.cfg.Version,
		"wal":     db.CheckWAL(s.db),
		"time":    time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleGetMe(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	var draftCount, failedCount, issuedCount, activeShares int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM shipments WHERE status IN ('draft','pending_review')`).Scan(&draftCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM shipments WHERE status = 'validation_failed'`).Scan(&failedCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM shipments WHERE status IN ('issued','revised')`).Scan(&issuedCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM share_grants WHERE revoked_at = '' AND expires_at > ?`, time.Now().UTC().Format(time.RFC3339)).Scan(&activeShares)

	writeJSON(w, http.StatusOK, map[string]any{
		"user": user,
		"permissions": map[string]bool{
			"can_manage_masters": user.CanManageMasters(),
			"can_draft_shipment": user.CanDraftShipment(),
			"can_issue_or_share": user.CanIssueOrShare(),
			"can_void":           user.CanVoid(),
		},
		"counters": map[string]int{
			"draft_shipments":     draftCount,
			"validation_failed":   failedCount,
			"issued_shipments":    issuedCount,
			"active_share_grants": activeShares,
		},
	})
}

func (s *Server) handleGetDepartments(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	depts := s.authenticator.FetchDepartments(user.Token, user)
	writeJSON(w, http.StatusOK, map[string]any{
		"departments": depts,
	})
}

func (s *Server) handleListAuditLogs(w http.ResponseWriter, r *http.Request) {
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 200 {
			limit = n
		}
	}
	rows, err := s.db.Query(`
		SELECT id, actor_id, actor_name, action, entity_type, entity_id, summary, before_state, after_state, created_at
		FROM audit_logs ORDER BY created_at DESC LIMIT ?`, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	logs := []model.AuditLog{}
	for rows.Next() {
		var item model.AuditLog
		if err := rows.Scan(&item.ID, &item.ActorID, &item.ActorName, &item.Action, &item.EntityType, &item.EntityID, &item.Summary, &item.BeforeState, &item.AfterState, &item.CreatedAt); err == nil {
			logs = append(logs, item)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": logs})
}

func (s *Server) handleGetDashboard(w http.ResponseWriter, r *http.Request) {
	currencyFilter := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("currency")))
	countryFilter := strings.TrimSpace(r.URL.Query().Get("country"))

	rows, err := s.db.Query(`SELECT id FROM shipments WHERE status != 'voided' ORDER BY updated_at DESC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	type countryCurrencyStat struct {
		Country       string `json:"country"`
		Currency      string `json:"currency"`
		ShipmentCount int    `json:"shipment_count"`
		TotalAmount   string `json:"total_amount"`
		TotalPackages int    `json:"total_packages"`
		TotalCBM      string `json:"total_cbm"`
		IssuedCount   int    `json:"issued_count"`
		ErrorCount    int    `json:"error_count"`
	}
	type deadlineItem struct {
		ShipmentID         string `json:"shipment_id"`
		ShipmentNo         string `json:"shipment_no"`
		ConsigneeName      string `json:"consignee_name"`
		DestinationCountry string `json:"destination_country"`
		Status             string `json:"status"`
		CutoffDate         string `json:"cutoff_date"`
		ETD                string `json:"etd"`
		ValidationErrors   int    `json:"validation_errors"`
		TotalAmount        string `json:"total_amount"`
		Currency           string `json:"currency"`
	}

	type accKey struct{ country, currency string }
	type accVal struct {
		count    int
		issued   int
		errors   int
		packages int
		amt      string
		cbm      string
	}
	grouped := map[accKey]*accVal{}
	deadlines := []deadlineItem{}

	totalShipments := 0
	issuedShipments := 0
	draftShipments := 0
	failedShipments := 0
	totalPackages := 0
	totalMixedCartons := 0
	totalCBM := docengine.MustRat("0")
	totalValueByCurrency := map[string]string{}
	valueRats := map[string]*struct{ sum string }{}
	_ = valueRats
	curRatMap := map[string]string{}

	amtAcc := map[accKey]string{}
	cbmAcc := map[accKey]string{}

	for _, id := range ids {
		detail, err := db.LoadShipmentDetail(s.db, id)
		if err != nil {
			continue
		}
		ship := detail.Shipment
		if currencyFilter != "" && !strings.EqualFold(ship.Currency, currencyFilter) {
			continue
		}
		if countryFilter != "" && !strings.Contains(strings.ToLower(ship.DestinationCountry), strings.ToLower(countryFilter)) {
			continue
		}

		totalShipments++
		if ship.Status == model.ShipmentStatusIssued || ship.Status == model.ShipmentStatusRevised {
			issuedShipments++
		} else if !detail.Validation.Valid || ship.Status == model.ShipmentStatusValidationFailed {
			failedShipments++
		} else {
			draftShipments++
		}

		totalPackages += detail.Totals.TotalPackages
		totalMixedCartons += detail.Totals.MixedCartonCount
		totalCBM.Add(totalCBM, docengine.MustRat(detail.Totals.TotalCBMExact4))

		prevCur := docengine.MustRat(curRatMap[ship.Currency])
		prevCur.Add(prevCur, docengine.MustRat(detail.Totals.TotalAmount))
		curRatMap[ship.Currency] = docengine.FormatRat(prevCur, 2)

		country := strings.TrimSpace(ship.DestinationCountry)
		if country == "" {
			country = "Unspecified"
		}
		k := accKey{country: country, currency: ship.Currency}
		if grouped[k] == nil {
			grouped[k] = &accVal{}
		}
		g := grouped[k]
		g.count++
		g.packages += detail.Totals.TotalPackages
		if ship.Status == model.ShipmentStatusIssued || ship.Status == model.ShipmentStatusRevised {
			g.issued++
		}
		if !detail.Validation.Valid {
			g.errors++
		}
		rAmt := docengine.MustRat(amtAcc[k])
		rAmt.Add(rAmt, docengine.MustRat(detail.Totals.TotalAmount))
		amtAcc[k] = docengine.FormatRat(rAmt, 2)

		rCBM := docengine.MustRat(cbmAcc[k])
		rCBM.Add(rCBM, docengine.MustRat(detail.Totals.TotalCBMExact4))
		cbmAcc[k] = docengine.FormatRat(rCBM, 3)

		if ship.ETD != "" || ship.CutoffDate != "" {
			deadlines = append(deadlines, deadlineItem{
				ShipmentID:         ship.ID,
				ShipmentNo:         ship.ShipmentNo,
				ConsigneeName:      ship.ConsigneeName,
				DestinationCountry: country,
				Status:             ship.Status,
				CutoffDate:         ship.CutoffDate,
				ETD:                ship.ETD,
				ValidationErrors:   detail.Validation.ErrorCount,
				TotalAmount:        detail.Totals.TotalAmount,
				Currency:           ship.Currency,
			})
		}
	}

	for cur, v := range curRatMap {
		totalValueByCurrency[cur] = v
	}

	breakdown := make([]countryCurrencyStat, 0, len(grouped))
	for k, v := range grouped {
		breakdown = append(breakdown, countryCurrencyStat{
			Country:       k.country,
			Currency:      k.currency,
			ShipmentCount: v.count,
			TotalAmount:   amtAcc[k],
			TotalPackages: v.packages,
			TotalCBM:      cbmAcc[k],
			IssuedCount:   v.issued,
			ErrorCount:    v.errors,
		})
	}

	missingDocRate := "—"
	if totalShipments > 0 {
		unissued := totalShipments - issuedShipments
		pct := float64(unissued) * 100.0 / float64(totalShipments)
		missingDocRate = strconv.FormatFloat(pct, 'f', 1, 64) + "%"
	}

	var activeShares, totalVersions int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM doc_versions`).Scan(&totalVersions)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM share_grants WHERE revoked_at = '' AND expires_at > ?`, time.Now().UTC().Format(time.RFC3339)).Scan(&activeShares)

	writeJSON(w, http.StatusOK, map[string]any{
		"scope": map[string]any{
			"excluded_statuses": []string{"voided"},
			"currency_filter":   currencyFilter,
			"country_filter":    countryFilter,
		},
		"kpis": map[string]any{
			"total_shipments":         totalShipments,
			"issued_shipments":        issuedShipments,
			"draft_shipments":         draftShipments,
			"validation_failed":       failedShipments,
			"missing_doc_rate":        missingDocRate,
			"total_packages":          totalPackages,
			"mixed_cartons":           totalMixedCartons,
			"total_cbm":               docengine.FormatRat(totalCBM, 3),
			"total_value_by_currency": totalValueByCurrency,
			"total_versions":          totalVersions,
			"active_share_grants":     activeShares,
		},
		"by_country_currency": breakdown,
		"upcoming_deadlines":  deadlines,
	})
}
