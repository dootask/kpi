package httpapi

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/trade-docs/internal/auth"
	"github.com/dootask/trade-docs/internal/db"
	"github.com/dootask/trade-docs/internal/docengine"
	"github.com/dootask/trade-docs/internal/exporter"
	"github.com/dootask/trade-docs/internal/model"
	"github.com/google/uuid"
)

func genDocNumbers() (shipNo, ciNo, plNo, siNo string) {
	suffix := time.Now().Format("20060102") + "-" + strings.ToUpper(uuid.NewString()[:4])
	return "SHP-" + suffix, "CI-" + suffix, "PL-" + suffix, "SI-" + suffix
}

func (s *Server) handleListShipments(w http.ResponseWriter, r *http.Request) {
	statusFilter := strings.TrimSpace(r.URL.Query().Get("status"))
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))

	query := `SELECT id FROM shipments`
	var args []any
	if statusFilter != "" && statusFilter != "all" {
		query += ` WHERE status = ?`
		args = append(args, statusFilter)
	}
	query += ` ORDER BY updated_at DESC`

	rows, err := s.db.Query(query, args...)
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

	items := make([]model.Shipment, 0, len(ids))
	for _, id := range ids {
		detail, err := db.LoadShipmentDetail(s.db, id)
		if err != nil {
			continue
		}
		sh := detail.Shipment
		if q != "" {
			hay := strings.ToLower(sh.ShipmentNo + " " + sh.InvoiceNo + " " + sh.ContainerNo + " " + sh.ShipperName + " " + sh.ConsigneeName + " " + sh.DestinationCountry)
			if !strings.Contains(hay, q) {
				continue
			}
		}
		items = append(items, sh)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "total": len(items)})
}

type createShipmentReq struct {
	IdempotencyKey     string `json:"idempotency_key"`
	ShipperID          string `json:"shipper_id"`
	ConsigneeID        string `json:"consignee_id"`
	NotifyPartyID      string `json:"notify_party_id"`
	DepartmentID       int    `json:"department_id"`
	Incoterm           string `json:"incoterm"`
	IncotermVersion    string `json:"incoterm_version"`
	IncotermPlace      string `json:"incoterm_place"`
	PortOfLoading      string `json:"port_of_loading"`
	PortOfDischarge    string `json:"port_of_discharge"`
	FinalDestination   string `json:"final_destination"`
	DestinationCountry string `json:"destination_country"`
	TransportMode      string `json:"transport_mode"`
	VesselVoyage       string `json:"vessel_voyage"`
	ContainerNo        string `json:"container_no"`
	SealNo             string `json:"seal_no"`
	Currency           string `json:"currency"`
	RoundingDecimals   int    `json:"rounding_decimals"`
	PaymentTerms       string `json:"payment_terms"`
	ShippingMarks      string `json:"shipping_marks"`
	ETD                string `json:"etd"`
	ETA                string `json:"eta"`
	CutoffDate         string `json:"cutoff_date"`
	InvoiceDate        string `json:"invoice_date"`
	ReviewerUserID     int64  `json:"reviewer_user_id"`
	InternalNotes      string `json:"internal_notes"`
	TemplateID         string `json:"template_id"`
	Allocations        []struct {
		OrderLineID  string `json:"order_line_id"`
		AllocatedQty string `json:"allocated_qty"`
	} `json:"allocations"`
}

func (s *Server) handleCreateShipment(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions to create shipments")
		return
	}
	var req createShipmentReq
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}

	// Optional idempotency check
	idemKey := strings.TrimSpace(req.IdempotencyKey)
	if idemKey == "" {
		idemKey = strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	}
	var payloadHash string
	if idemKey != "" {
		b, _ := json.Marshal(req)
		sum := sha256.Sum256(b)
		payloadHash = hex.EncodeToString(sum[:])
		var existingHash, respBody string
		var respStatus int
		err := s.db.QueryRow(`SELECT payload_hash, response_status, response_body FROM idempotency_keys WHERE idem_key = ?`, idemKey).Scan(&existingHash, &respStatus, &respBody)
		if err == nil {
			if existingHash != payloadHash {
				writeError(w, http.StatusConflict, "idempotency_mismatch", "Idempotency key already used with different payload")
				return
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(respStatus)
			_, _ = w.Write([]byte(respBody))
			return
		}
	}

	shipNo, ciNo, plNo, siNo := genDocNumbers()
	id := "shp-" + uuid.NewString()[:8]
	now := time.Now().UTC().Format(time.RFC3339)
	today := time.Now().Format("2006-01-02")

	incoterm := defaultStr(req.Incoterm, "FOB")
	incotermVer := defaultStr(req.IncotermVersion, "Incoterms 2020")
	currency := strings.ToUpper(defaultStr(req.Currency, "USD"))
	mode := strings.ToUpper(defaultStr(req.TransportMode, "SEA"))
	invDate := defaultStr(req.InvoiceDate, today)
	rounding := req.RoundingDecimals
	if rounding <= 0 || rounding > 4 {
		rounding = 2
	}
	tplID := defaultStr(req.TemplateID, "tpl-bilingual-std")

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`
		INSERT INTO shipments (
			id, shipment_no, invoice_no, packing_list_no, si_no, status,
			shipper_id, consignee_id, notify_party_id, department_id,
			incoterm, incoterm_version, incoterm_place,
			port_of_loading, port_of_discharge, final_destination, destination_country,
			transport_mode, vessel_voyage, container_no, seal_no,
			currency, rounding_decimals, payment_terms, shipping_marks,
			etd, eta, cutoff_date, invoice_date,
			reviewer_user_id, owner_user_id, internal_notes, signature_label,
			dirty_docs_json, doc_overrides_json, current_revision, template_id, version, created_by, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '[]', '{}', 0, ?, 1, ?, ?, ?)`,
		id, shipNo, ciNo, plNo, siNo,
		req.ShipperID, req.ConsigneeID, req.NotifyPartyID, req.DepartmentID,
		incoterm, incotermVer, strings.TrimSpace(req.IncotermPlace),
		strings.TrimSpace(req.PortOfLoading), strings.TrimSpace(req.PortOfDischarge),
		strings.TrimSpace(req.FinalDestination), strings.TrimSpace(req.DestinationCountry),
		mode, strings.TrimSpace(req.VesselVoyage), strings.TrimSpace(req.ContainerNo), strings.TrimSpace(req.SealNo),
		currency, rounding, defaultStr(req.PaymentTerms, "T/T 30 DAYS"), defaultStr(req.ShippingMarks, "N/M"),
		req.ETD, req.ETA, req.CutoffDate, invDate,
		req.ReviewerUserID, user.ID, req.InternalNotes, tplID, user.ID, now, now,
	); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	// Process optional initial order allocations with strict split-shipment cap enforcement
	for idx, aReq := range req.Allocations {
		if err := insertAllocationTx(tx, id, aReq.OrderLineID, aReq.AllocatedQty, "", idx+1, now); err != nil {
			if capErr, ok := err.(*allocationCapError); ok {
				writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
					"error": map[string]any{
						"code":          "OVER_ALLOCATION",
						"message":       capErr.Error(),
						"ordered_qty":   capErr.OrderedQty,
						"allocated_qty": capErr.AlreadyAllocated,
						"requested_qty": capErr.RequestedQty,
						"remaining_qty": capErr.RemainingQty,
					},
				})
				return
			}
			writeError(w, http.StatusUnprocessableEntity, "allocation_error", err.Error())
			return
		}
	}

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	detail, err := db.LoadShipmentDetail(s.db, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "load_error", err.Error())
		return
	}

	if idemKey != "" {
		respBytes, _ := json.Marshal(detail)
		_, _ = s.db.Exec(`INSERT OR IGNORE INTO idempotency_keys (idem_key, payload_hash, response_status, response_body, created_at) VALUES (?, ?, ?, ?, ?)`,
			idemKey, payloadHash, http.StatusCreated, string(respBytes), now)
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "shipment_created", "shipment", id, "Created draft shipment "+shipNo, "", "draft")
	writeJSON(w, http.StatusCreated, detail)
}

func (s *Server) handleGetShipment(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	detail, err := db.LoadShipmentDetail(s.db, id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (s *Server) handleUpdateShipment(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	id := r.PathValue("id")
	existing, err := db.LoadShipmentDetail(s.db, id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	var req model.Shipment
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if req.Version > 0 && req.Version != existing.Shipment.Version {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": map[string]any{
				"code":            "version_conflict",
				"message":         "Shipment was updated by another user; please review latest state",
				"current_version": existing.Shipment.Version,
			},
			"current": existing,
		})
		return
	}

	// Determine affected draft documents automatically
	dirty := map[string]bool{}
	sh := existing.Shipment
	if req.ShipperID != sh.ShipperID || req.ConsigneeID != sh.ConsigneeID || req.NotifyPartyID != sh.NotifyPartyID {
		for _, d := range model.AllDocTypes {
			dirty[d] = true
		}
	}
	if req.Incoterm != sh.Incoterm || req.IncotermPlace != sh.IncotermPlace || req.Currency != sh.Currency || req.PaymentTerms != sh.PaymentTerms {
		dirty[model.DocTypeCI] = true
		dirty[model.DocTypeSI] = true
	}
	if req.PortOfLoading != sh.PortOfLoading || req.PortOfDischarge != sh.PortOfDischarge || req.VesselVoyage != sh.VesselVoyage || req.ContainerNo != sh.ContainerNo || req.ETD != sh.ETD {
		dirty[model.DocTypeSI] = true
		dirty[model.DocTypePL] = true
	}
	if req.ShippingMarks != sh.ShippingMarks {
		dirty[model.DocTypeCI] = true
		dirty[model.DocTypePL] = true
		dirty[model.DocTypeSI] = true
	}
	dirtyList := make([]string, 0, len(dirty))
	for _, d := range model.AllDocTypes {
		if dirty[d] {
			dirtyList = append(dirtyList, d)
		}
	}
	dirtyJSON, _ := json.Marshal(dirtyList)
	ovJSON, _ := json.Marshal(req.DocOverrides)
	now := time.Now().UTC().Format(time.RFC3339)

	rounding := req.RoundingDecimals
	if rounding <= 0 || rounding > 4 {
		rounding = sh.RoundingDecimals
	}
	nextStatus := sh.Status
	if sh.Status == model.ShipmentStatusIssued || sh.Status == model.ShipmentStatusRevised {
		// Editing an issued shipment's working draft marks it as revised draft while leaving issued doc_versions untouched!
		nextStatus = model.ShipmentStatusDraft
	}

	_, err = s.db.Exec(`
		UPDATE shipments
		SET shipper_id=?, consignee_id=?, notify_party_id=?, department_id=?,
		    incoterm=?, incoterm_version=?, incoterm_place=?,
		    port_of_loading=?, port_of_discharge=?, final_destination=?, destination_country=?,
		    transport_mode=?, vessel_voyage=?, container_no=?, seal_no=?,
		    currency=?, rounding_decimals=?, payment_terms=?, shipping_marks=?,
		    etd=?, eta=?, cutoff_date=?, invoice_date=?,
		    reviewer_user_id=?, internal_notes=?, signature_label=?,
		    dirty_docs_json=?, doc_overrides_json=?, template_id=?, status=?, version=version+1, updated_at=?
		WHERE id=?`,
		defaultStr(req.ShipperID, sh.ShipperID), defaultStr(req.ConsigneeID, sh.ConsigneeID), req.NotifyPartyID, req.DepartmentID,
		defaultStr(req.Incoterm, sh.Incoterm), defaultStr(req.IncotermVersion, sh.IncotermVersion), req.IncotermPlace,
		req.PortOfLoading, req.PortOfDischarge, req.FinalDestination, req.DestinationCountry,
		defaultStr(req.TransportMode, sh.TransportMode), req.VesselVoyage, req.ContainerNo, req.SealNo,
		strings.ToUpper(defaultStr(req.Currency, sh.Currency)), rounding, req.PaymentTerms, req.ShippingMarks,
		req.ETD, req.ETA, req.CutoffDate, defaultStr(req.InvoiceDate, sh.InvoiceDate),
		req.ReviewerUserID, req.InternalNotes, req.SignatureLabel,
		string(dirtyJSON), string(ovJSON), defaultStr(req.TemplateID, sh.TemplateID), nextStatus, now, id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	updated, err := db.LoadShipmentDetail(s.db, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "load_error", err.Error())
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "shipment_updated", "shipment", id, "Updated shipment "+updated.Shipment.ShipmentNo, sh.Status, updated.Shipment.Status)
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleSyncOverrides(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	id := r.PathValue("id")
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := s.db.Exec(`UPDATE shipments SET doc_overrides_json = '{}', dirty_docs_json = '[]', version = version + 1, updated_at = ? WHERE id = ?`, now, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	detail, err := db.LoadShipmentDetail(s.db, id)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "overrides_synced", "shipment", id, "Cleared conflicting cross-document overrides", "", "")
	writeJSON(w, http.StatusOK, detail)
}

func (s *Server) handleDeleteShipment(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanVoid() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	id := r.PathValue("id")
	var currentRev int
	if err := s.db.QueryRow(`SELECT current_revision FROM shipments WHERE id = ?`, id).Scan(&currentRev); err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	if currentRev > 0 {
		writeError(w, http.StatusConflict, "cannot_delete_issued", "Issued shipments cannot be deleted; void the revision instead")
		return
	}
	_, err := s.db.Exec(`DELETE FROM shipments WHERE id = ?`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "shipment_deleted", "shipment", id, "Deleted draft shipment "+id, "", "")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// handleCopyShipment duplicates a shipment's header/terms/ports/marks while STRICTLY resetting:
// - shipment_no, invoice_no, packing_list_no, si_no (new unique numbers)
// - invoice_date (today), ETD/ETA/cutoff_date (cleared for new sailing)
// - status = 'draft', current_revision = 0
// - signature_label = '' (NEVER inherited from another shipment!)
func (s *Server) handleCopyShipment(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	srcID := r.PathValue("id")
	src, err := db.LoadShipmentDetail(s.db, srcID)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "not_found", "Source shipment not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	newID := "shp-" + uuid.NewString()[:8]
	shipNo, ciNo, plNo, siNo := genDocNumbers()
	now := time.Now().UTC().Format(time.RFC3339)
	today := time.Now().Format("2006-01-02")
	sh := src.Shipment

	_, err = s.db.Exec(`
		INSERT INTO shipments (
			id, shipment_no, invoice_no, packing_list_no, si_no, status,
			shipper_id, consignee_id, notify_party_id, department_id,
			incoterm, incoterm_version, incoterm_place,
			port_of_loading, port_of_discharge, final_destination, destination_country,
			transport_mode, vessel_voyage, container_no, seal_no,
			currency, rounding_decimals, payment_terms, shipping_marks,
			etd, eta, cutoff_date, invoice_date,
			reviewer_user_id, owner_user_id, internal_notes, signature_label,
			dirty_docs_json, doc_overrides_json, current_revision, template_id, version, created_by, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', ?, ?, ?, ?, '', '', '', ?, ?, ?, '', '', '[]', '{}', 0, ?, 1, ?, ?, ?)`,
		newID, shipNo, ciNo, plNo, siNo,
		sh.ShipperID, sh.ConsigneeID, sh.NotifyPartyID, sh.DepartmentID,
		sh.Incoterm, sh.IncotermVersion, sh.IncotermPlace,
		sh.PortOfLoading, sh.PortOfDischarge, sh.FinalDestination, sh.DestinationCountry,
		sh.TransportMode,
		sh.Currency, sh.RoundingDecimals, sh.PaymentTerms, sh.ShippingMarks,
		today, sh.ReviewerUserID, user.ID, sh.TemplateID, user.ID, now, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	copied, err := db.LoadShipmentDetail(s.db, newID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "load_error", err.Error())
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "shipment_copied", "shipment", newID,
		fmt.Sprintf("Copied from %s -> %s (doc numbers, dates, and signature reset)", sh.ShipmentNo, shipNo), "", "draft")
	writeJSON(w, http.StatusCreated, copied)
}

// ==================== ORDER ALLOCATIONS (SPLIT-SHIPMENT CAP GUARD) ====================

type allocationCapError struct {
	SKU              string
	OrderedQty       string
	AlreadyAllocated string
	RequestedQty     string
	RemainingQty     string
}

func (e *allocationCapError) Error() string {
	return fmt.Sprintf("Allocation for %s exceeds order quantity: ordered=%s, already_allocated=%s, requested=%s, remaining=%s",
		e.SKU, e.OrderedQty, e.AlreadyAllocated, e.RequestedQty, e.RemainingQty)
}

func insertAllocationTx(tx *sql.Tx, shipmentID, orderLineID, qtyStr, customUnitPrice string, sortOrder int, now string) error {
	reqQty, err := docengine.ParseRat(qtyStr)
	if err != nil || reqQty.Sign() <= 0 {
		return fmt.Errorf("allocated_qty must be a positive number")
	}

	var orderID, orderNo, goodsID, sku, nameEN, nameZH, hsCode, origin, unit, orderedStr, priceStr, costStr, currency string
	err = tx.QueryRow(`
		SELECT l.order_id, o.order_no, l.goods_id, l.sku, l.name_en, l.name_zh, l.hs_code, l.origin_country, l.unit, l.ordered_qty, l.unit_price, l.internal_cost, o.currency
		FROM source_order_lines l
		JOIN source_orders o ON o.id = l.order_id
		WHERE l.id = ?`, orderLineID).Scan(
		&orderID, &orderNo, &goodsID, &sku, &nameEN, &nameZH, &hsCode, &origin, &unit, &orderedStr, &priceStr, &costStr, &currency,
	)
	if err != nil {
		return fmt.Errorf("source order line not found: %s", orderLineID)
	}

	orderedQty := docengine.MustRat(orderedStr)

	// Sum all existing non-voided allocations for this order_line_id inside the same transaction!
	rows, err := tx.Query(`
		SELECT sa.allocated_qty
		FROM source_allocations sa
		JOIN shipments sh ON sh.id = sa.shipment_id
		WHERE sa.order_line_id = ? AND sh.status != 'voided'`, orderLineID)
	if err != nil {
		return err
	}
	alreadyAllocated := new(big.Rat)
	for rows.Next() {
		var q string
		if rows.Scan(&q) == nil {
			alreadyAllocated.Add(alreadyAllocated, docengine.MustRat(q))
		}
	}
	rows.Close()

	newTotal := new(big.Rat).Add(alreadyAllocated, reqQty)
	if newTotal.Cmp(orderedQty) > 0 {
		rem := new(big.Rat).Sub(orderedQty, alreadyAllocated)
		if rem.Sign() < 0 {
			rem = new(big.Rat)
		}
		return &allocationCapError{
			SKU:              sku,
			OrderedQty:       docengine.FormatQty(orderedQty),
			AlreadyAllocated: docengine.FormatQty(alreadyAllocated),
			RequestedQty:     docengine.FormatQty(reqQty),
			RemainingQty:     docengine.FormatQty(rem),
		}
	}

	usePrice := priceStr
	if strings.TrimSpace(customUnitPrice) != "" {
		usePrice = strings.TrimSpace(customUnitPrice)
	}

	allocID := "alloc-" + uuid.NewString()[:8]
	_, err = tx.Exec(`
		INSERT INTO source_allocations (id, shipment_id, order_id, order_line_id, order_no, goods_id, sku, name_en, name_zh, hs_code, origin_country, unit, allocated_qty, unit_price, currency, internal_cost, sort_order, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		allocID, shipmentID, orderID, orderLineID, orderNo, goodsID, sku, nameEN, nameZH, hsCode, origin, unit, docengine.FormatQty(reqQty), usePrice, currency, costStr, sortOrder, now, now,
	)
	return err
}

func (s *Server) handleAddAllocation(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	shipmentID := r.PathValue("id")
	var req struct {
		OrderLineID  string `json:"order_line_id"`
		GoodsID      string `json:"goods_id"`
		SKU          string `json:"sku"`
		NameEN       string `json:"name_en"`
		NameZH       string `json:"name_zh"`
		HSCode       string `json:"hs_code"`
		OriginCountry string `json:"origin_country"`
		Unit         string `json:"unit"`
		AllocatedQty string `json:"allocated_qty"`
		UnitPrice    string `json:"unit_price"`
		Currency     string `json:"currency"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer tx.Rollback()

	var maxSort int
	_ = tx.QueryRow(`SELECT COALESCE(MAX(sort_order), 0) FROM source_allocations WHERE shipment_id = ?`, shipmentID).Scan(&maxSort)

	if strings.TrimSpace(req.OrderLineID) != "" {
		if err := insertAllocationTx(tx, shipmentID, req.OrderLineID, req.AllocatedQty, req.UnitPrice, maxSort+1, now); err != nil {
			if capErr, ok := err.(*allocationCapError); ok {
				writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
					"error": map[string]any{
						"code":          "OVER_ALLOCATION",
						"message":       capErr.Error(),
						"ordered_qty":   capErr.OrderedQty,
						"allocated_qty": capErr.AlreadyAllocated,
						"requested_qty": capErr.RequestedQty,
						"remaining_qty": capErr.RemainingQty,
					},
				})
				return
			}
			writeError(w, http.StatusUnprocessableEntity, "allocation_error", err.Error())
			return
		}
	} else {
		// Ad-hoc allocation from goods catalog
		q, err := docengine.ParseRat(req.AllocatedQty)
		if err != nil || q.Sign() <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "validation_error", "allocated_qty must be positive")
			return
		}
		sku := strings.TrimSpace(req.SKU)
		nameEN := strings.TrimSpace(req.NameEN)
		nameZH := strings.TrimSpace(req.NameZH)
		hsCode := strings.TrimSpace(req.HSCode)
		origin := defaultStr(req.OriginCountry, "CN")
		unit := defaultStr(req.Unit, "PCS")
		price := strings.TrimSpace(req.UnitPrice)
		cur := strings.ToUpper(defaultStr(req.Currency, "USD"))
		cost := "0.00"
		if req.GoodsID != "" {
			var gSKU, gEN, gZH, gHS, gOrg, gUnit, gCur, gPrice, gCost string
			if tx.QueryRow(`SELECT sku, name_en, name_zh, hs_code, origin_country, unit, default_currency, default_unit_price, internal_cost FROM goods WHERE id = ?`, req.GoodsID).Scan(&gSKU, &gEN, &gZH, &gHS, &gOrg, &gUnit, &gCur, &gPrice, &gCost) == nil {
				if sku == "" {
					sku = gSKU
				}
				if nameEN == "" {
					nameEN = gEN
				}
				if nameZH == "" {
					nameZH = gZH
				}
				if hsCode == "" {
					hsCode = gHS
				}
				origin = gOrg
				unit = gUnit
				if price == "" {
					price = gPrice
				}
				cur = gCur
				cost = gCost
			}
		}
		if sku == "" || nameEN == "" || docengine.MustRat(price).Sign() <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "validation_error", "sku, name_en, and positive unit_price are required")
			return
		}
		_, err = tx.Exec(`
			INSERT INTO source_allocations (id, shipment_id, order_id, order_line_id, order_no, goods_id, sku, name_en, name_zh, hs_code, origin_country, unit, allocated_qty, unit_price, currency, internal_cost, sort_order, created_at, updated_at)
			VALUES (?, ?, '', '', 'MANUAL', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			"alloc-"+uuid.NewString()[:8], shipmentID, req.GoodsID, sku, nameEN, nameZH, hsCode, origin, unit, docengine.FormatQty(q), price, cur, cost, maxSort+1, now, now,
		)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
	}

	_, _ = tx.Exec(`UPDATE shipments SET dirty_docs_json = '["CI","PL","PD"]', version = version + 1, updated_at = ? WHERE id = ?`, now, shipmentID)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	detail, err := db.LoadShipmentDetail(s.db, shipmentID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "load_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, detail)
}

func (s *Server) handleUpdateAllocation(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	shipmentID := r.PathValue("id")
	allocID := r.PathValue("allocId")
	var req struct {
		AllocatedQty string `json:"allocated_qty"`
		UnitPrice    string `json:"unit_price"`
		NameEN       string `json:"name_en"`
		HSCode       string `json:"hs_code"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	reqQty, err := docengine.ParseRat(req.AllocatedQty)
	if err != nil || reqQty.Sign() <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "allocated_qty must be positive")
		return
	}

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer tx.Rollback()

	var orderLineID, sku string
	if err := tx.QueryRow(`SELECT order_line_id, sku FROM source_allocations WHERE id = ? AND shipment_id = ?`, allocID, shipmentID).Scan(&orderLineID, &sku); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Allocation not found")
		return
	}

	if orderLineID != "" {
		var orderedStr string
		if err := tx.QueryRow(`SELECT ordered_qty FROM source_order_lines WHERE id = ?`, orderLineID).Scan(&orderedStr); err == nil {
			orderedQty := docengine.MustRat(orderedStr)
			otherAlloc := new(big.Rat)
			rows, err := tx.Query(`
				SELECT sa.allocated_qty FROM source_allocations sa
				JOIN shipments sh ON sh.id = sa.shipment_id
				WHERE sa.order_line_id = ? AND sa.id != ? AND sh.status != 'voided'`, orderLineID, allocID)
			if err == nil {
				for rows.Next() {
					var q string
					if rows.Scan(&q) == nil {
						otherAlloc.Add(otherAlloc, docengine.MustRat(q))
					}
				}
				rows.Close()
			}
			if new(big.Rat).Add(otherAlloc, reqQty).Cmp(orderedQty) > 0 {
				rem := new(big.Rat).Sub(orderedQty, otherAlloc)
				if rem.Sign() < 0 {
					rem = new(big.Rat)
				}
				writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
					"error": map[string]any{
						"code":          "OVER_ALLOCATION",
						"message":       fmt.Sprintf("Updated allocation for %s exceeds order quantity (remaining %s)", sku, docengine.FormatQty(rem)),
						"ordered_qty":   docengine.FormatQty(orderedQty),
						"allocated_qty": docengine.FormatQty(otherAlloc),
						"requested_qty": docengine.FormatQty(reqQty),
						"remaining_qty": docengine.FormatQty(rem),
					},
				})
				return
			}
		}
	}

	now := time.Now().UTC().Format(time.RFC3339)
	_, err = tx.Exec(`
		UPDATE source_allocations SET allocated_qty=?, unit_price=COALESCE(NULLIF(?,''), unit_price), name_en=COALESCE(NULLIF(?,''), name_en), hs_code=COALESCE(NULLIF(?,''), hs_code), updated_at=?
		WHERE id=? AND shipment_id=?`,
		docengine.FormatQty(reqQty), strings.TrimSpace(req.UnitPrice), strings.TrimSpace(req.NameEN), strings.TrimSpace(req.HSCode), now, allocID, shipmentID,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_, _ = tx.Exec(`UPDATE shipments SET dirty_docs_json = '["CI","PL","PD"]', version = version + 1, updated_at = ? WHERE id = ?`, now, shipmentID)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	detail, _ := db.LoadShipmentDetail(s.db, shipmentID)
	writeJSON(w, http.StatusOK, detail)
}

func (s *Server) handleDeleteAllocation(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	shipmentID := r.PathValue("id")
	allocID := r.PathValue("allocId")
	now := time.Now().UTC().Format(time.RFC3339)
	_, _ = s.db.Exec(`DELETE FROM source_allocations WHERE id = ? AND shipment_id = ?`, allocID, shipmentID)
	_, _ = s.db.Exec(`UPDATE shipments SET dirty_docs_json = '["CI","PL","PD"]', version = version + 1, updated_at = ? WHERE id = ?`, now, shipmentID)
	detail, err := db.LoadShipmentDetail(s.db, shipmentID)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

// ==================== PACKAGES & MIXED CARTONS ====================

type packageUpsertReq struct {
	CartonNoFrom  int                 `json:"carton_no_from"`
	CartonNoTo    int                 `json:"carton_no_to"`
	PackageType   string              `json:"package_type"`
	PalletNo      string              `json:"pallet_no"`
	ContainerNo   string              `json:"container_no"`
	SealNo        string              `json:"seal_no"`
	LengthCm      string              `json:"length_cm"`
	WidthCm       string              `json:"width_cm"`
	HeightCm      string              `json:"height_cm"`
	TareWeightKg  string              `json:"tare_weight_kg"`
	NetWeightKg   string              `json:"net_weight_kg"`
	GrossWeightKg string              `json:"gross_weight_kg"`
	ShippingMarks string              `json:"shipping_marks"`
	Remarks       string              `json:"remarks"`
	Lines         []model.PackageLine `json:"lines"`
}

func checkCartonOverlapTx(tx *sql.Tx, shipmentID, excludePkgID string, fromNo, toNo int) (bool, string) {
	rows, err := tx.Query(`SELECT id, carton_no_from, carton_no_to FROM packages WHERE shipment_id = ?`, shipmentID)
	if err != nil {
		return false, ""
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var f, t int
		if rows.Scan(&id, &f, &t) == nil {
			if id == excludePkgID {
				continue
			}
			if fromNo <= t && toNo >= f {
				return true, fmt.Sprintf("Carton range %d-%d overlaps existing carton range %d-%d", fromNo, toNo, f, t)
			}
		}
	}
	return false, ""
}

func (s *Server) handleAddPackage(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	shipmentID := r.PathValue("id")
	var req packageUpsertReq
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if req.CartonNoFrom <= 0 || req.CartonNoTo < req.CartonNoFrom {
		writeError(w, http.StatusUnprocessableEntity, "invalid_carton_range", "carton_no_from must be >= 1 and carton_no_to >= carton_no_from")
		return
	}
	if docengine.MustRat(req.LengthCm).Sign() <= 0 || docengine.MustRat(req.WidthCm).Sign() <= 0 || docengine.MustRat(req.HeightCm).Sign() <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "invalid_dimensions", "L/W/H dimensions (cm) must be positive")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer tx.Rollback()

	if overlap, msg := checkCartonOverlapTx(tx, shipmentID, "", req.CartonNoFrom, req.CartonNoTo); overlap {
		writeError(w, http.StatusUnprocessableEntity, "DUPLICATE_CARTON_NO", msg)
		return
	}

	// Auto-sum net weight from lines if not explicitly provided
	netRat := docengine.MustRat(req.NetWeightKg)
	if netRat.Sign() == 0 {
		for _, ln := range req.Lines {
			netRat.Add(netRat, docengine.MustRat(ln.NetWeightKg))
		}
		req.NetWeightKg = docengine.FormatRat(netRat, 3)
	}

	pkgID := "pkg-" + uuid.NewString()[:8]
	pkgCount := req.CartonNoTo - req.CartonNoFrom + 1
	var maxSort int
	_ = tx.QueryRow(`SELECT COALESCE(MAX(sort_order), 0) FROM packages WHERE shipment_id = ?`, shipmentID).Scan(&maxSort)

	_, err = tx.Exec(`
		INSERT INTO packages (id, shipment_id, carton_no_from, carton_no_to, package_count, package_type, pallet_no, container_no, seal_no,
		                      length_cm, width_cm, height_cm, tare_weight_kg, net_weight_kg, gross_weight_kg, shipping_marks, remarks, sort_order, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		pkgID, shipmentID, req.CartonNoFrom, req.CartonNoTo, pkgCount, defaultStr(req.PackageType, "CTN"),
		req.PalletNo, req.ContainerNo, req.SealNo,
		req.LengthCm, req.WidthCm, req.HeightCm,
		defaultStr(req.TareWeightKg, "0.000"), defaultStr(req.NetWeightKg, "0.000"), defaultStr(req.GrossWeightKg, "0.000"),
		req.ShippingMarks, req.Remarks, maxSort+1, now, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	for i, ln := range req.Lines {
		if strings.TrimSpace(ln.SKU) == "" {
			continue
		}
		_, err = tx.Exec(`
			INSERT INTO package_lines (id, package_id, shipment_id, allocation_id, sku, name_en, name_zh, hs_code, qty, unit, net_weight_kg, sort_order, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			"pkgl-"+uuid.NewString()[:8], pkgID, shipmentID, ln.AllocationID, strings.TrimSpace(ln.SKU), strings.TrimSpace(ln.NameEN), strings.TrimSpace(ln.NameZH),
			strings.TrimSpace(ln.HSCode), defaultStr(ln.Qty, "0"), defaultStr(ln.Unit, "PCS"), defaultStr(ln.NetWeightKg, "0.000"), i+1, now,
		)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
	}

	_, _ = tx.Exec(`UPDATE shipments SET dirty_docs_json = '["PL","SI","PD"]', version = version + 1, updated_at = ? WHERE id = ?`, now, shipmentID)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	detail, err := db.LoadShipmentDetail(s.db, shipmentID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "load_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, detail)
}

func (s *Server) handleUpdatePackage(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	shipmentID := r.PathValue("id")
	pkgID := r.PathValue("pkgId")
	var req packageUpsertReq
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if req.CartonNoFrom <= 0 || req.CartonNoTo < req.CartonNoFrom {
		writeError(w, http.StatusUnprocessableEntity, "invalid_carton_range", "Invalid carton range")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer tx.Rollback()

	if overlap, msg := checkCartonOverlapTx(tx, shipmentID, pkgID, req.CartonNoFrom, req.CartonNoTo); overlap {
		writeError(w, http.StatusUnprocessableEntity, "DUPLICATE_CARTON_NO", msg)
		return
	}

	pkgCount := req.CartonNoTo - req.CartonNoFrom + 1
	res, err := tx.Exec(`
		UPDATE packages
		SET carton_no_from=?, carton_no_to=?, package_count=?, package_type=?, pallet_no=?, container_no=?, seal_no=?,
		    length_cm=?, width_cm=?, height_cm=?, tare_weight_kg=?, net_weight_kg=?, gross_weight_kg=?, shipping_marks=?, remarks=?, updated_at=?
		WHERE id=? AND shipment_id=?`,
		req.CartonNoFrom, req.CartonNoTo, pkgCount, defaultStr(req.PackageType, "CTN"),
		req.PalletNo, req.ContainerNo, req.SealNo,
		req.LengthCm, req.WidthCm, req.HeightCm,
		defaultStr(req.TareWeightKg, "0.000"), defaultStr(req.NetWeightKg, "0.000"), defaultStr(req.GrossWeightKg, "0.000"),
		req.ShippingMarks, req.Remarks, now, pkgID, shipmentID,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Package not found")
		return
	}

	if req.Lines != nil {
		_, _ = tx.Exec(`DELETE FROM package_lines WHERE package_id = ?`, pkgID)
		for i, ln := range req.Lines {
			if strings.TrimSpace(ln.SKU) == "" {
				continue
			}
			_, err = tx.Exec(`
				INSERT INTO package_lines (id, package_id, shipment_id, allocation_id, sku, name_en, name_zh, hs_code, qty, unit, net_weight_kg, sort_order, created_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				"pkgl-"+uuid.NewString()[:8], pkgID, shipmentID, ln.AllocationID, strings.TrimSpace(ln.SKU), strings.TrimSpace(ln.NameEN), strings.TrimSpace(ln.NameZH),
				strings.TrimSpace(ln.HSCode), defaultStr(ln.Qty, "0"), defaultStr(ln.Unit, "PCS"), defaultStr(ln.NetWeightKg, "0.000"), i+1, now,
			)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "db_error", err.Error())
				return
			}
		}
	}

	_, _ = tx.Exec(`UPDATE shipments SET dirty_docs_json = '["PL","SI","PD"]', version = version + 1, updated_at = ? WHERE id = ?`, now, shipmentID)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	detail, _ := db.LoadShipmentDetail(s.db, shipmentID)
	writeJSON(w, http.StatusOK, detail)
}

func (s *Server) handleDeletePackage(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	shipmentID := r.PathValue("id")
	pkgID := r.PathValue("pkgId")
	now := time.Now().UTC().Format(time.RFC3339)
	_, _ = s.db.Exec(`DELETE FROM packages WHERE id = ? AND shipment_id = ?`, pkgID, shipmentID)
	_, _ = s.db.Exec(`UPDATE shipments SET dirty_docs_json = '["PL","SI","PD"]', version = version + 1, updated_at = ? WHERE id = ?`, now, shipmentID)
	detail, err := db.LoadShipmentDetail(s.db, shipmentID)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

// ==================== TOTALS, VALIDATE, ISSUE SNAPSHOT, VOID, DIFF, EXPORT ====================

func (s *Server) loadVersionSnapshot(shipmentID string, rev int) (*model.DocVersion, error) {
	var dv model.DocVersion
	var snapJSON string
	err := s.db.QueryRow(`
		SELECT id, shipment_id, revision_no, status, reason, issued_by, issued_by_name, issued_at, voided_at, void_reason, snapshot_hash, snapshot_json
		FROM doc_versions WHERE shipment_id = ? AND revision_no = ?`, shipmentID, rev).Scan(
		&dv.ID, &dv.ShipmentID, &dv.RevisionNo, &dv.Status, &dv.Reason, &dv.IssuedBy, &dv.IssuedByName, &dv.IssuedAt, &dv.VoidedAt, &dv.VoidReason, &dv.SnapshotHash, &snapJSON,
	)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(snapJSON), &dv.Snapshot); err != nil {
		return nil, err
	}
	dv.ShipmentNo = dv.Snapshot.ShipmentNo
	dv.InvoiceNo = dv.Snapshot.InvoiceNo
	dv.TotalAmount = dv.Snapshot.Totals.TotalAmount
	dv.Currency = dv.Snapshot.Totals.Currency
	dv.TotalCBM = dv.Snapshot.Totals.TotalCBM
	return &dv, nil
}

func (s *Server) handleGetShipmentTotals(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if revStr := strings.TrimSpace(r.URL.Query().Get("revision")); revStr != "" {
		if rev, err := strconv.Atoi(revStr); err == nil && rev > 0 {
			ver, err := s.loadVersionSnapshot(id, rev)
			if err != nil {
				writeError(w, http.StatusNotFound, "version_not_found", "Issued revision not found")
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"shipment_id":   id,
				"revision_no":   ver.RevisionNo,
				"source":        "immutable_snapshot",
				"snapshot_hash": ver.SnapshotHash,
				"shipper_name":  ver.Snapshot.Shipper.NameEN,
				"totals":        ver.Snapshot.Totals,
			})
			return
		}
	}

	detail, err := db.LoadShipmentDetail(s.db, id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"shipment_id":  id,
		"revision_no":  0,
		"source":       "live_draft",
		"shipper_name": detail.Shipment.ShipperName,
		"totals":       detail.Totals,
	})
}

func (s *Server) handleValidateDocumentSet(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	detail, err := db.LoadShipmentDetail(s.db, id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	// Persist status hint for drafts
	if detail.Shipment.Status == model.ShipmentStatusDraft || detail.Shipment.Status == model.ShipmentStatusValidationFailed || detail.Shipment.Status == model.ShipmentStatusPendingReview {
		nextStatus := model.ShipmentStatusPendingReview
		if !detail.Validation.Valid {
			nextStatus = model.ShipmentStatusValidationFailed
		}
		_, _ = s.db.Exec(`UPDATE shipments SET status = ?, updated_at = ? WHERE id = ?`, nextStatus, time.Now().UTC().Format(time.RFC3339), id)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"shipment_id": id,
		"shipment_no": detail.Shipment.ShipmentNo,
		"totals":      detail.Totals,
		"validation":  detail.Validation,
	})
}

func (s *Server) handleIssueVersion(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanIssueOrShare() {
		writeError(w, http.StatusForbidden, "forbidden", "Only Document Supervisors or Admins can issue snapshots")
		return
	}
	id := r.PathValue("id")
	var req struct {
		Reason         string `json:"reason"`
		SignatureLabel string `json:"signature_label"`
	}
	_ = decodeJSON(r, &req)

	detail, err := db.LoadShipmentDetail(s.db, id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	// STRICT BLOCKING VALIDATION GATE (gross < net, qty mismatch, duplicate carton, etc.)
	if !detail.Validation.Valid {
		_, _ = s.db.Exec(`UPDATE shipments SET status = 'validation_failed', updated_at = ? WHERE id = ?`, time.Now().UTC().Format(time.RFC3339), id)
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error": map[string]any{
				"code":    "VALIDATION_FAILED",
				"message": "Cannot issue document set while blocking validation errors exist",
			},
			"validation": detail.Validation,
		})
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	if strings.TrimSpace(req.SignatureLabel) != "" {
		detail.Shipment.SignatureLabel = strings.TrimSpace(req.SignatureLabel)
	}
	nextRev := detail.Shipment.CurrentRevision + 1

	snap, snapHash, err := docengine.BuildSnapshot(detail, nextRev, false, user.Nickname, now)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "snapshot_error", err.Error())
		return
	}
	snapBytes, err := json.Marshal(snap)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "snapshot_error", err.Error())
		return
	}

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer tx.Rollback()

	// Mark prior issued revisions as superseded when revising
	if nextRev > 1 {
		_, _ = tx.Exec(`UPDATE doc_versions SET status = 'superseded' WHERE shipment_id = ? AND status = 'issued'`, id)
	}

	verID := "ver-" + uuid.NewString()[:8]
	_, err = tx.Exec(`
		INSERT INTO doc_versions (id, shipment_id, revision_no, status, reason, issued_by, issued_by_name, issued_at, snapshot_json, snapshot_hash)
		VALUES (?, ?, ?, 'issued', ?, ?, ?, ?, ?, ?)`,
		verID, id, nextRev, defaultStr(req.Reason, fmt.Sprintf("Issued revision #%d", nextRev)), user.ID, user.Nickname, now, string(snapBytes), snapHash,
	)
	if err != nil {
		writeError(w, http.StatusConflict, "revision_conflict", err.Error())
		return
	}

	shipStatus := model.ShipmentStatusIssued
	if nextRev > 1 {
		shipStatus = model.ShipmentStatusRevised
	}
	_, err = tx.Exec(`
		UPDATE shipments SET status = ?, current_revision = ?, signature_label = ?, dirty_docs_json = '[]', version = version + 1, updated_at = ?
		WHERE id = ?`,
		shipStatus, nextRev, detail.Shipment.SignatureLabel, now, id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	db.InsertAuditLog(s.db, user.ID, user.Nickname, "version_issued", "doc_version", verID,
		fmt.Sprintf("Issued %s Rev #%d (hash %s)", detail.Shipment.ShipmentNo, nextRev, snapHash[:12]), detail.Shipment.Status, shipStatus)

	ver, _ := s.loadVersionSnapshot(id, nextRev)
	updated, _ := db.LoadShipmentDetail(s.db, id)
	writeJSON(w, http.StatusCreated, map[string]any{
		"version":  ver,
		"shipment": updated,
	})
}

func (s *Server) handleGetVersion(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	rev, err := strconv.Atoi(r.PathValue("rev"))
	if err != nil || rev <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_revision", "Revision must be a positive integer")
		return
	}
	ver, err := s.loadVersionSnapshot(id, rev)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "not_found", "Issued revision not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, ver)
}

func (s *Server) handleVoidVersion(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanVoid() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions to void revisions")
		return
	}
	id := r.PathValue("id")
	rev, err := strconv.Atoi(r.PathValue("rev"))
	if err != nil || rev <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_revision", "Invalid revision")
		return
	}
	var req struct {
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &req)
	reason := strings.TrimSpace(req.Reason)
	if reason == "" {
		reason = "Voided by supervisor"
	}
	now := time.Now().UTC().Format(time.RFC3339)

	res, err := s.db.Exec(`UPDATE doc_versions SET status = 'voided', voided_at = ?, void_reason = ? WHERE shipment_id = ? AND revision_no = ?`, now, reason, id, rev)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Revision not found")
		return
	}

	// Revoke any active share grants pointing to the voided revision
	_, _ = s.db.Exec(`UPDATE share_grants SET revoked_at = ?, revoked_by = ? WHERE shipment_id = ? AND revision_no = ? AND revoked_at = ''`, now, user.ID, id, rev)

	// If no active issued revisions remain, mark shipment draft/voided appropriately
	var activeIssued int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM doc_versions WHERE shipment_id = ? AND status = 'issued'`, id).Scan(&activeIssued)
	if activeIssued == 0 {
		_, _ = s.db.Exec(`UPDATE shipments SET status = 'voided', updated_at = ? WHERE id = ?`, now, id)
	}

	db.InsertAuditLog(s.db, user.ID, user.Nickname, "version_voided", "doc_version", fmt.Sprintf("%s#r%d", id, rev), reason, "issued", "voided")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "shipment_id": id, "revision_no": rev, "status": "voided"})
}

func (s *Server) handleDiffRevisions(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	detail, err := db.LoadShipmentDetail(s.db, id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	fromRev, _ := strconv.Atoi(r.URL.Query().Get("from_rev"))
	toRev, _ := strconv.Atoi(r.URL.Query().Get("to_rev"))

	if fromRev <= 0 {
		if detail.Shipment.CurrentRevision >= 2 && toRev == 0 {
			fromRev = detail.Shipment.CurrentRevision - 1
			toRev = detail.Shipment.CurrentRevision
		} else if detail.Shipment.CurrentRevision >= 1 {
			fromRev = detail.Shipment.CurrentRevision
			toRev = 0 // compare latest issued vs live draft
		} else {
			writeJSON(w, http.StatusOK, model.RevisionDiff{
				ShipmentID: id,
				FromLabel:  "Draft",
				ToLabel:    "Draft",
				Changed:    false,
				Changes:    []model.DiffEntry{},
			})
			return
		}
	}

	fromVer, err := s.loadVersionSnapshot(id, fromRev)
	if err != nil {
		writeError(w, http.StatusNotFound, "from_version_not_found", "Base revision not found")
		return
	}
	fromLabel := fmt.Sprintf("Rev #%d", fromRev)

	var toSnap *model.DocSnapshot
	var toLabel string
	if toRev > 0 {
		toVer, err := s.loadVersionSnapshot(id, toRev)
		if err != nil {
			writeError(w, http.StatusNotFound, "to_version_not_found", "Target revision not found")
			return
		}
		toSnap = &toVer.Snapshot
		toLabel = fmt.Sprintf("Rev #%d", toRev)
	} else {
		draftSnap, _, err := docengine.BuildSnapshot(detail, 0, true, "", "")
		if err != nil {
			writeError(w, http.StatusInternalServerError, "snapshot_error", err.Error())
			return
		}
		toSnap = &draftSnap
		toLabel = "Current Draft"
	}

	diff := docengine.DiffSnapshots(id, &fromVer.Snapshot, toSnap, fromRev, toRev, fromLabel, toLabel)
	writeJSON(w, http.StatusOK, diff)
}

func (s *Server) handleExportShipment(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	format := strings.ToLower(defaultStr(r.URL.Query().Get("format"), "xlsx"))
	rev, _ := strconv.Atoi(r.URL.Query().Get("revision"))
	docsRaw := strings.TrimSpace(r.URL.Query().Get("docs"))
	var docTypes []string
	if docsRaw != "" {
		for _, p := range strings.Split(docsRaw, ",") {
			p = strings.ToUpper(strings.TrimSpace(p))
			if p != "" {
				docTypes = append(docTypes, p)
			}
		}
	}

	var snap *model.DocSnapshot
	var verID string
	if rev > 0 {
		ver, err := s.loadVersionSnapshot(id, rev)
		if err != nil {
			writeError(w, http.StatusNotFound, "version_not_found", "Issued revision not found")
			return
		}
		snap = &ver.Snapshot
		verID = ver.ID
	} else {
		detail, err := db.LoadShipmentDetail(s.db, id)
		if err != nil {
			writeError(w, http.StatusNotFound, "not_found", "Shipment not found")
			return
		}
		draftSnap, _, err := docengine.BuildSnapshot(detail, 0, true, user.Nickname, "")
		if err != nil {
			writeError(w, http.StatusInternalServerError, "snapshot_error", err.Error())
			return
		}
		snap = &draftSnap
	}

	revTag := "DRAFT"
	if !snap.IsDraft {
		revTag = fmt.Sprintf("rev%d", snap.RevisionNo)
	}

	// Log dispatch record automatically when exporting an issued version
	if verID != "" {
		channel := "xlsx_export"
		if format == "zip" {
			channel = "zip_pack"
		}
		dtJSON, _ := json.Marshal(defaultDocTypes(docTypes))
		_, _ = s.db.Exec(`
			INSERT INTO dispatches (id, shipment_id, doc_version_id, revision_no, channel, recipient_name, recipient_email, doc_types_json, notes, dispatched_by, dispatched_by_name, dispatched_at)
			VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)`,
			"dsp-"+uuid.NewString()[:8], id, verID, snap.RevisionNo, channel, user.Nickname, string(dtJSON), "Exported "+strings.ToUpper(format)+" from snapshot", user.ID, user.Nickname, time.Now().UTC().Format(time.RFC3339),
		)
	}

	if format == "zip" {
		data, err := exporter.ExportSnapshotZIP(snap, docTypes)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "export_error", err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s_%s_pack.zip"`, snap.ShipmentNo, revTag))
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(data)
		return
	}

	data, err := exporter.ExportSnapshotXLSX(snap, docTypes)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "export_error", err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s_%s_docs.xlsx"`, snap.ShipmentNo, revTag))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(data)
}

func defaultDocTypes(in []string) []string {
	if len(in) == 0 {
		return model.AllDocTypes
	}
	return in
}
