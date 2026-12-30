package httpapi

import (
	"database/sql"
	"encoding/json"
	"io"
	"math/big"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/trade-docs/internal/auth"
	"github.com/dootask/trade-docs/internal/db"
	"github.com/dootask/trade-docs/internal/docengine"
	"github.com/dootask/trade-docs/internal/importer"
	"github.com/dootask/trade-docs/internal/model"
	"github.com/google/uuid"
)

// ==================== PARTIES ====================

func (s *Server) handleListParties(w http.ResponseWriter, r *http.Request) {
	partyType := strings.TrimSpace(r.URL.Query().Get("party_type"))
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))

	query := `SELECT id, party_type, code, name_en, name_zh, address_en, address_zh, country_code, country_name,
	                 contact_name, phone, email, tax_id, bank_info, department_id, is_active, version, created_at, updated_at
	          FROM parties WHERE is_active = 1`
	var args []any
	if partyType != "" {
		query += ` AND party_type = ?`
		args = append(args, partyType)
	}
	query += ` ORDER BY party_type ASC, code ASC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()

	items := []model.Party{}
	for rows.Next() {
		var p model.Party
		var active int
		if err := rows.Scan(
			&p.ID, &p.PartyType, &p.Code, &p.NameEN, &p.NameZH, &p.AddressEN, &p.AddressZH, &p.CountryCode, &p.CountryName,
			&p.ContactName, &p.Phone, &p.Email, &p.TaxID, &p.BankInfo, &p.DepartmentID, &active, &p.Version, &p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			continue
		}
		p.IsActive = active != 0
		if q != "" {
			hay := strings.ToLower(p.Code + " " + p.NameEN + " " + p.NameZH + " " + p.CountryName)
			if !strings.Contains(hay, q) {
				continue
			}
		}
		items = append(items, p)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateParty(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions to manage parties")
		return
	}
	var req model.Party
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	req.Code = strings.TrimSpace(req.Code)
	req.NameEN = strings.TrimSpace(req.NameEN)
	req.PartyType = strings.ToLower(strings.TrimSpace(req.PartyType))
	if req.PartyType == "" {
		req.PartyType = "consignee"
	}
	if req.Code == "" || req.NameEN == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "code and name_en are required")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	req.ID = "pty-" + uuid.NewString()[:8]
	req.IsActive = true
	req.Version = 1
	req.CreatedAt = now
	req.UpdatedAt = now

	_, err := s.db.Exec(`
		INSERT INTO parties (id, party_type, code, name_en, name_zh, address_en, address_zh, country_code, country_name,
		                     contact_name, phone, email, tax_id, bank_info, department_id, is_active, version, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
		req.ID, req.PartyType, req.Code, req.NameEN, req.NameZH, req.AddressEN, req.AddressZH, req.CountryCode, req.CountryName,
		req.ContactName, req.Phone, req.Email, req.TaxID, req.BankInfo, req.DepartmentID, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "duplicate_code", "Party code already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "party_created", "party", req.ID, "Created "+req.PartyType+" "+req.Code+" ("+req.NameEN+")", "", "")
	writeJSON(w, http.StatusCreated, req)
}

func (s *Server) handleUpdateParty(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions to update parties")
		return
	}
	id := r.PathValue("id")
	existing, err := db.LoadParty(s.db, id)
	if err != nil || existing == nil {
		writeError(w, http.StatusNotFound, "not_found", "Party not found")
		return
	}
	var req model.Party
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.NameEN) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "name_en is required")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	code := strings.TrimSpace(req.Code)
	if code == "" {
		code = existing.Code
	}
	pType := strings.ToLower(strings.TrimSpace(req.PartyType))
	if pType == "" {
		pType = existing.PartyType
	}
	_, err = s.db.Exec(`
		UPDATE parties
		SET party_type=?, code=?, name_en=?, name_zh=?, address_en=?, address_zh=?, country_code=?, country_name=?,
		    contact_name=?, phone=?, email=?, tax_id=?, bank_info=?, department_id=?, version=version+1, updated_at=?
		WHERE id=?`,
		pType, code, strings.TrimSpace(req.NameEN), strings.TrimSpace(req.NameZH),
		strings.TrimSpace(req.AddressEN), strings.TrimSpace(req.AddressZH),
		strings.TrimSpace(req.CountryCode), strings.TrimSpace(req.CountryName),
		strings.TrimSpace(req.ContactName), strings.TrimSpace(req.Phone), strings.TrimSpace(req.Email),
		strings.TrimSpace(req.TaxID), strings.TrimSpace(req.BankInfo), req.DepartmentID, now, id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	// Flag draft shipments referencing this party as having affected draft docs (NEVER mutates issued doc_versions!)
	_, _ = s.db.Exec(`
		UPDATE shipments SET dirty_docs_json = '["CI","PL","SI","PD"]', updated_at = ?
		WHERE status IN ('draft','validation_failed','pending_review') AND (shipper_id = ? OR consignee_id = ? OR notify_party_id = ?)`,
		now, id, id, id,
	)

	updated, _ := db.LoadParty(s.db, id)
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "party_updated", "party", id,
		"Updated party "+code+" (issued snapshots remain immutable)", existing.NameEN, updated.NameEN)
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteParty(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	id := r.PathValue("id")
	res, err := s.db.Exec(`UPDATE parties SET is_active = 0, updated_at = ? WHERE id = ?`, time.Now().UTC().Format(time.RFC3339), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Party not found")
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "party_deactivated", "party", id, "Deactivated party "+id, "", "")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ==================== GOODS ====================

func (s *Server) handleListGoods(w http.ResponseWriter, r *http.Request) {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	rows, err := s.db.Query(`
		SELECT id, sku, name_en, name_zh, description_en, hs_code, origin_country, unit, default_currency,
		       default_unit_price, internal_cost, unit_net_weight_kg, unit_gross_weight_kg,
		       carton_length_cm, carton_width_cm, carton_height_cm, pcs_per_carton, is_active, version, created_at, updated_at
		FROM goods WHERE is_active = 1 ORDER BY sku ASC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	items := []model.Goods{}
	for rows.Next() {
		var g model.Goods
		var active int
		if err := rows.Scan(
			&g.ID, &g.SKU, &g.NameEN, &g.NameZH, &g.DescriptionEN, &g.HSCode, &g.OriginCountry, &g.Unit, &g.DefaultCurrency,
			&g.DefaultUnitPrice, &g.InternalCost, &g.UnitNetWeightKg, &g.UnitGrossWeightKg,
			&g.CartonLengthCm, &g.CartonWidthCm, &g.CartonHeightCm, &g.PcsPerCarton, &active, &g.Version, &g.CreatedAt, &g.UpdatedAt,
		); err != nil {
			continue
		}
		g.IsActive = active != 0
		if q != "" && !strings.Contains(strings.ToLower(g.SKU+" "+g.NameEN+" "+g.NameZH+" "+g.HSCode), q) {
			continue
		}
		items = append(items, g)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateGoods(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	var req model.Goods
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	req.SKU = strings.TrimSpace(req.SKU)
	req.NameEN = strings.TrimSpace(req.NameEN)
	if req.SKU == "" || req.NameEN == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "sku and name_en are required")
		return
	}
	if req.OriginCountry == "" {
		req.OriginCountry = "CN"
	}
	if req.Unit == "" {
		req.Unit = "PCS"
	}
	if req.DefaultCurrency == "" {
		req.DefaultCurrency = "USD"
	}
	if req.DefaultUnitPrice == "" {
		req.DefaultUnitPrice = "0.00"
	}
	if req.InternalCost == "" {
		req.InternalCost = "0.00"
	}
	if req.UnitNetWeightKg == "" {
		req.UnitNetWeightKg = "0.500"
	}
	if req.UnitGrossWeightKg == "" {
		req.UnitGrossWeightKg = "0.550"
	}
	if req.CartonLengthCm == "" {
		req.CartonLengthCm = "50"
	}
	if req.CartonWidthCm == "" {
		req.CartonWidthCm = "40"
	}
	if req.CartonHeightCm == "" {
		req.CartonHeightCm = "30"
	}
	if req.PcsPerCarton <= 0 {
		req.PcsPerCarton = 10
	}
	now := time.Now().UTC().Format(time.RFC3339)
	req.ID = "gds-" + uuid.NewString()[:8]
	req.IsActive = true
	req.Version = 1
	req.CreatedAt = now
	req.UpdatedAt = now

	_, err := s.db.Exec(`
		INSERT INTO goods (id, sku, name_en, name_zh, description_en, hs_code, origin_country, unit, default_currency,
		                   default_unit_price, internal_cost, unit_net_weight_kg, unit_gross_weight_kg,
		                   carton_length_cm, carton_width_cm, carton_height_cm, pcs_per_carton, is_active, version, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
		req.ID, req.SKU, req.NameEN, req.NameZH, req.DescriptionEN, importer.PreserveLongIdentifier(req.HSCode),
		req.OriginCountry, req.Unit, req.DefaultCurrency, req.DefaultUnitPrice, req.InternalCost,
		req.UnitNetWeightKg, req.UnitGrossWeightKg, req.CartonLengthCm, req.CartonWidthCm, req.CartonHeightCm, req.PcsPerCarton, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "duplicate_sku", "SKU already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "goods_created", "goods", req.ID, "Created SKU "+req.SKU, "", "")
	writeJSON(w, http.StatusCreated, req)
}

func (s *Server) handleUpdateGoods(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	id := r.PathValue("id")
	var req model.Goods
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.NameEN) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "name_en is required")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.Exec(`
		UPDATE goods SET name_en=?, name_zh=?, description_en=?, hs_code=?, origin_country=?, unit=?, default_currency=?,
		                 default_unit_price=?, internal_cost=?, unit_net_weight_kg=?, unit_gross_weight_kg=?,
		                 carton_length_cm=?, carton_width_cm=?, carton_height_cm=?, pcs_per_carton=?, version=version+1, updated_at=?
		WHERE id=?`,
		strings.TrimSpace(req.NameEN), strings.TrimSpace(req.NameZH), strings.TrimSpace(req.DescriptionEN),
		importer.PreserveLongIdentifier(req.HSCode), strings.TrimSpace(req.OriginCountry), strings.TrimSpace(req.Unit),
		strings.TrimSpace(req.DefaultCurrency), strings.TrimSpace(req.DefaultUnitPrice), strings.TrimSpace(req.InternalCost),
		strings.TrimSpace(req.UnitNetWeightKg), strings.TrimSpace(req.UnitGrossWeightKg),
		strings.TrimSpace(req.CartonLengthCm), strings.TrimSpace(req.CartonWidthCm), strings.TrimSpace(req.CartonHeightCm),
		req.PcsPerCarton, now, id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Goods item not found")
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "goods_updated", "goods", id, "Updated goods "+req.SKU, "", "")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id})
}

func (s *Server) handleDeleteGoods(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	id := r.PathValue("id")
	_, err := s.db.Exec(`UPDATE goods SET is_active = 0, updated_at = ? WHERE id = ?`, time.Now().UTC().Format(time.RFC3339), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ==================== BOX TEMPLATES ====================

func (s *Server) handleListBoxTemplates(w http.ResponseWriter, _ *http.Request) {
	rows, err := s.db.Query(`
		SELECT id, code, name, length_cm, width_cm, height_cm, tare_weight_kg, max_gross_weight_kg, package_type, is_active, created_at, updated_at
		FROM box_templates WHERE is_active = 1 ORDER BY code ASC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	items := []model.BoxTemplate{}
	for rows.Next() {
		var b model.BoxTemplate
		var active int
		if rows.Scan(&b.ID, &b.Code, &b.Name, &b.LengthCm, &b.WidthCm, &b.HeightCm, &b.TareWeightKg, &b.MaxGrossWeightKg, &b.PackageType, &active, &b.CreatedAt, &b.UpdatedAt) == nil {
			b.IsActive = active != 0
			items = append(items, b)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateBoxTemplate(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	var req model.BoxTemplate
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.Code) == "" || strings.TrimSpace(req.Name) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "code and name are required")
		return
	}
	if docengine.MustRat(req.LengthCm).Sign() <= 0 || docengine.MustRat(req.WidthCm).Sign() <= 0 || docengine.MustRat(req.HeightCm).Sign() <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "positive L/W/H dimensions (cm) are required")
		return
	}
	if req.PackageType == "" {
		req.PackageType = "CTN"
	}
	now := time.Now().UTC().Format(time.RFC3339)
	req.ID = "box-" + uuid.NewString()[:8]
	req.IsActive = true
	req.CreatedAt = now
	req.UpdatedAt = now
	_, err := s.db.Exec(`
		INSERT INTO box_templates (id, code, name, length_cm, width_cm, height_cm, tare_weight_kg, max_gross_weight_kg, package_type, is_active, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
		req.ID, strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), req.LengthCm, req.WidthCm, req.HeightCm, req.TareWeightKg, req.MaxGrossWeightKg, req.PackageType, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "duplicate_code", "Box template code already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, req)
}

func (s *Server) handleUpdateBoxTemplate(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	id := r.PathValue("id")
	var req model.BoxTemplate
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := s.db.Exec(`
		UPDATE box_templates SET name=?, length_cm=?, width_cm=?, height_cm=?, tare_weight_kg=?, max_gross_weight_kg=?, package_type=?, updated_at=?
		WHERE id=?`,
		strings.TrimSpace(req.Name), req.LengthCm, req.WidthCm, req.HeightCm, req.TareWeightKg, req.MaxGrossWeightKg, req.PackageType, now, id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleDeleteBoxTemplate(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	id := r.PathValue("id")
	_, _ = s.db.Exec(`UPDATE box_templates SET is_active = 0, updated_at = ? WHERE id = ?`, time.Now().UTC().Format(time.RFC3339), id)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ==================== SOURCE ORDERS ====================

func (s *Server) handleListOrders(w http.ResponseWriter, _ *http.Request) {
	rows, err := s.db.Query(`
		SELECT id, order_no, customer_name, currency, total_amount, order_date, internal_notes, status, created_at, updated_at
		FROM source_orders ORDER BY order_date DESC, order_no ASC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()

	orders := []model.SourceOrder{}
	orderIdx := map[string]int{}
	for rows.Next() {
		var o model.SourceOrder
		if rows.Scan(&o.ID, &o.OrderNo, &o.CustomerName, &o.Currency, &o.TotalAmount, &o.OrderDate, &o.InternalNotes, &o.Status, &o.CreatedAt, &o.UpdatedAt) == nil {
			o.Lines = []model.SourceOrderLine{}
			orderIdx[o.ID] = len(orders)
			orders = append(orders, o)
		}
	}

	// Compute live allocated qty per order_line_id across all non-voided shipments
	allocMap := map[string]*big.Rat{}
	aRows, err := s.db.Query(`
		SELECT sa.order_line_id, sa.allocated_qty
		FROM source_allocations sa
		JOIN shipments sh ON sh.id = sa.shipment_id
		WHERE sh.status != 'voided' AND sa.order_line_id != ''`)
	if err == nil {
		for aRows.Next() {
			var lineID, qty string
			if aRows.Scan(&lineID, &qty) == nil {
				if allocMap[lineID] == nil {
					allocMap[lineID] = new(big.Rat)
				}
				allocMap[lineID].Add(allocMap[lineID], docengine.MustRat(qty))
			}
		}
		aRows.Close()
	}

	lRows, err := s.db.Query(`
		SELECT id, order_id, line_no, goods_id, sku, name_en, name_zh, hs_code, origin_country, unit, ordered_qty, unit_price, internal_cost, created_at
		FROM source_order_lines ORDER BY order_id ASC, line_no ASC`)
	if err == nil {
		defer lRows.Close()
		for lRows.Next() {
			var ln model.SourceOrderLine
			if lRows.Scan(&ln.ID, &ln.OrderID, &ln.LineNo, &ln.GoodsID, &ln.SKU, &ln.NameEN, &ln.NameZH, &ln.HSCode, &ln.OriginCountry, &ln.Unit, &ln.OrderedQty, &ln.UnitPrice, &ln.InternalCost, &ln.CreatedAt) == nil {
				ordered := docengine.MustRat(ln.OrderedQty)
				allocated := allocMap[ln.ID]
				if allocated == nil {
					allocated = new(big.Rat)
				}
				remaining := new(big.Rat).Sub(ordered, allocated)
				if remaining.Sign() < 0 {
					remaining = new(big.Rat)
				}
				ln.AllocatedQty = docengine.FormatQty(allocated)
				ln.RemainingQty = docengine.FormatQty(remaining)
				if idx, ok := orderIdx[ln.OrderID]; ok {
					ln.OrderNo = orders[idx].OrderNo
					orders[idx].Lines = append(orders[idx].Lines, ln)
				}
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{"items": orders})
}

func (s *Server) handleCreateOrder(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	var req model.SourceOrder
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	req.OrderNo = importer.PreserveLongIdentifier(req.OrderNo)
	if req.OrderNo == "" || strings.TrimSpace(req.CustomerName) == "" || len(req.Lines) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "order_no, customer_name, and at least one line are required")
		return
	}
	if req.Currency == "" {
		req.Currency = "USD"
	}
	if req.OrderDate == "" {
		req.OrderDate = time.Now().Format("2006-01-02")
	}

	totalRat := new(big.Rat)
	for i := range req.Lines {
		q, err := docengine.ParseRat(req.Lines[i].OrderedQty)
		if err != nil || q.Sign() <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "validation_error", "ordered_qty must be positive")
			return
		}
		p, err := docengine.ParseRat(req.Lines[i].UnitPrice)
		if err != nil || p.Sign() <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "validation_error", "unit_price must be positive")
			return
		}
		totalRat.Add(totalRat, new(big.Rat).Mul(q, p))
	}
	req.TotalAmount = docengine.FormatRat(totalRat, 2)
	req.ID = "ord-" + uuid.NewString()[:8]
	req.Status = "open"
	now := time.Now().UTC().Format(time.RFC3339)

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`
		INSERT INTO source_orders (id, order_no, customer_name, currency, total_amount, order_date, internal_notes, status, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
		req.ID, req.OrderNo, strings.TrimSpace(req.CustomerName), strings.ToUpper(req.Currency), req.TotalAmount, req.OrderDate, req.InternalNotes, now, now,
	); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "duplicate_order_no", "Order number already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	for i := range req.Lines {
		ln := &req.Lines[i]
		ln.ID = "ol-" + uuid.NewString()[:8]
		ln.OrderID = req.ID
		ln.OrderNo = req.OrderNo
		ln.LineNo = i + 1
		if ln.Unit == "" {
			ln.Unit = "PCS"
		}
		if ln.OriginCountry == "" {
			ln.OriginCountry = "CN"
		}
		ln.HSCode = importer.PreserveLongIdentifier(ln.HSCode)
		if _, err := tx.Exec(`
			INSERT INTO source_order_lines (id, order_id, line_no, goods_id, sku, name_en, name_zh, hs_code, origin_country, unit, ordered_qty, unit_price, internal_cost, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			ln.ID, ln.OrderID, ln.LineNo, ln.GoodsID, strings.TrimSpace(ln.SKU), strings.TrimSpace(ln.NameEN), strings.TrimSpace(ln.NameZH),
			ln.HSCode, ln.OriginCountry, ln.Unit, ln.OrderedQty, ln.UnitPrice, ln.InternalCost, now,
		); err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
		ln.AllocatedQty = "0"
		ln.RemainingQty = ln.OrderedQty
	}

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "order_created", "source_order", req.ID, "Created source order "+req.OrderNo, "", "")
	writeJSON(w, http.StatusCreated, req)
}

// ==================== TEMPLATES ====================

func (s *Server) handleListTemplates(w http.ResponseWriter, _ *http.Request) {
	rows, err := s.db.Query(`
		SELECT id, code, name, doc_type, lang, header_title, footer_note, show_logo, columns_json, custom_labels_json,
		       is_default, is_active, version, created_at, updated_at
		FROM doc_templates WHERE is_active = 1 ORDER BY is_default DESC, code ASC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	items := []model.DocTemplate{}
	for rows.Next() {
		var t model.DocTemplate
		var showLogo, isDefault, isActive int
		var colsJSON, labelsJSON string
		if rows.Scan(&t.ID, &t.Code, &t.Name, &t.DocType, &t.Lang, &t.HeaderTitle, &t.FooterNote, &showLogo, &colsJSON, &labelsJSON, &isDefault, &isActive, &t.Version, &t.CreatedAt, &t.UpdatedAt) == nil {
			t.ShowLogo = showLogo != 0
			t.IsDefault = isDefault != 0
			t.IsActive = isActive != 0
			_ = json.Unmarshal([]byte(colsJSON), &t.Columns)
			_ = json.Unmarshal([]byte(labelsJSON), &t.CustomLabels)
			if t.Columns == nil {
				t.Columns = []string{}
			}
			if t.CustomLabels == nil {
				t.CustomLabels = map[string]string{}
			}
			items = append(items, t)
		}
	}
	whitelist := make([]string, 0, len(docengine.WhitelistedTemplateVars))
	for k := range docengine.WhitelistedTemplateVars {
		whitelist = append(whitelist, k)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items":              items,
		"variable_whitelist": whitelist,
	})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	var req model.DocTemplate
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.Code) == "" || strings.TrimSpace(req.Name) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "code and name are required")
		return
	}
	if secErrs := docengine.ValidateTemplateSecurity(&req); len(secErrs) > 0 {
		writeError(w, http.StatusUnprocessableEntity, "template_security_violation", strings.Join(secErrs, "; "))
		return
	}
	if req.DocType == "" {
		req.DocType = "ALL"
	}
	if req.Lang == "" {
		req.Lang = "bilingual"
	}
	now := time.Now().UTC().Format(time.RFC3339)
	req.ID = "tpl-" + uuid.NewString()[:8]
	req.IsActive = true
	req.Version = 1
	colsB, _ := json.Marshal(req.Columns)
	labelsB, _ := json.Marshal(req.CustomLabels)
	showLogo := 0
	if req.ShowLogo {
		showLogo = 1
	}
	_, err := s.db.Exec(`
		INSERT INTO doc_templates (id, code, name, doc_type, lang, header_title, footer_note, show_logo, columns_json, custom_labels_json, is_default, is_active, version, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 1, ?, ?)`,
		req.ID, strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), req.DocType, req.Lang, req.HeaderTitle, req.FooterNote, showLogo, string(colsB), string(labelsB), now, now,
	)
	if err != nil {
		writeError(w, http.StatusConflict, "duplicate_code", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, req)
}

func (s *Server) handleUpdateTemplate(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	id := r.PathValue("id")
	var req model.DocTemplate
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if secErrs := docengine.ValidateTemplateSecurity(&req); len(secErrs) > 0 {
		writeError(w, http.StatusUnprocessableEntity, "template_security_violation", strings.Join(secErrs, "; "))
		return
	}
	colsB, _ := json.Marshal(req.Columns)
	labelsB, _ := json.Marshal(req.CustomLabels)
	showLogo := 0
	if req.ShowLogo {
		showLogo = 1
	}
	_, err := s.db.Exec(`
		UPDATE doc_templates SET name=?, doc_type=?, lang=?, header_title=?, footer_note=?, show_logo=?, columns_json=?, custom_labels_json=?, version=version+1, updated_at=?
		WHERE id=?`,
		strings.TrimSpace(req.Name), req.DocType, req.Lang, req.HeaderTitle, req.FooterNote, showLogo, string(colsB), string(labelsB), time.Now().UTC().Format(time.RFC3339), id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ==================== CSV / XLSX IMPORT ====================

func (s *Server) readImportPayload(r *http.Request) (string, string, []byte, error) {
	if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data") {
		if err := r.ParseMultipartForm(12 << 20); err != nil {
			return "", "", nil, err
		}
		target := strings.TrimSpace(r.FormValue("target_type"))
		file, hdr, err := r.FormFile("file")
		if err != nil {
			return "", "", nil, err
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, 11<<20))
		return target, hdr.Filename, data, err
	}
	var req struct {
		TargetType string `json:"target_type"`
		Filename   string `json:"filename"`
		Content    string `json:"content"`
	}
	if err := decodeJSON(r, &req); err != nil {
		return "", "", nil, err
	}
	return strings.TrimSpace(req.TargetType), req.Filename, []byte(req.Content), nil
}

func (s *Server) handleImportPreview(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	target, filename, data, err := s.readImportPayload(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload", err.Error())
		return
	}
	if target == "" {
		target = "goods"
	}
	preview, err := importer.PreviewImport(target, filename, data)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "parse_error", err.Error())
		return
	}

	// Mark existing keys as "update" vs "create"
	for i := range preview.Rows {
		if preview.Rows[i].Action == "error" {
			continue
		}
		var exists int
		if target == "goods" {
			_ = s.db.QueryRow(`SELECT COUNT(*) FROM goods WHERE sku = ?`, preview.Rows[i].Key).Scan(&exists)
		} else if target == "parties" {
			_ = s.db.QueryRow(`SELECT COUNT(*) FROM parties WHERE code = ?`, preview.Rows[i].Key).Scan(&exists)
		}
		if exists > 0 {
			preview.Rows[i].Action = "update"
		}
	}
	writeJSON(w, http.StatusOK, preview)
}

func (s *Server) handleImportCommit(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanManageMasters() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	target, filename, data, err := s.readImportPayload(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload", err.Error())
		return
	}
	if target == "" {
		target = "goods"
	}
	preview, err := importer.PreviewImport(target, filename, data)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "parse_error", err.Error())
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer tx.Rollback()

	created, updated := 0, 0
	for _, row := range preview.Rows {
		if row.Action == "error" {
			continue
		}
		f := row.Fields
		if target == "goods" {
			var existingID string
			err := tx.QueryRow(`SELECT id FROM goods WHERE sku = ?`, row.Key).Scan(&existingID)
			if err == sql.ErrNoRows {
				unit := f["unit"]
				if unit == "" {
					unit = "PCS"
				}
				origin := f["origin_country"]
				if origin == "" {
					origin = "CN"
				}
				cur := f["default_currency"]
				if cur == "" {
					cur = "USD"
				}
				price := f["default_unit_price"]
				if price == "" {
					price = "0.00"
				}
				cost := f["internal_cost"]
				if cost == "" {
					cost = "0.00"
				}
				_, err = tx.Exec(`
					INSERT INTO goods (id, sku, name_en, name_zh, description_en, hs_code, origin_country, unit, default_currency, default_unit_price, internal_cost, unit_net_weight_kg, unit_gross_weight_kg, is_active, version, created_at, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
					"gds-"+uuid.NewString()[:8], row.Key, f["name_en"], f["name_zh"], f["description_en"], f["hs_code"],
					origin, unit, cur, price, cost, defaultStr(f["unit_net_weight_kg"], "0.500"), defaultStr(f["unit_gross_weight_kg"], "0.550"), now, now,
				)
				if err == nil {
					created++
				}
			} else if err == nil {
				_, err = tx.Exec(`
					UPDATE goods SET name_en=?, name_zh=?, hs_code=?, origin_country=?, unit=?, default_unit_price=?, is_active=1, version=version+1, updated_at=?
					WHERE id=?`,
					f["name_en"], f["name_zh"], f["hs_code"], defaultStr(f["origin_country"], "CN"),
					defaultStr(f["unit"], "PCS"), defaultStr(f["default_unit_price"], "0.00"), now, existingID,
				)
				if err == nil {
					updated++
				}
			}
		} else if target == "parties" {
			var existingID string
			err := tx.QueryRow(`SELECT id FROM parties WHERE code = ?`, row.Key).Scan(&existingID)
			if err == sql.ErrNoRows {
				_, err = tx.Exec(`
					INSERT INTO parties (id, party_type, code, name_en, name_zh, address_en, address_zh, country_code, country_name, contact_name, phone, email, tax_id, bank_info, is_active, version, created_at, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
					"pty-"+uuid.NewString()[:8], defaultStr(f["party_type"], "consignee"), row.Key, f["name_en"], f["name_zh"],
					f["address_en"], f["address_zh"], f["country_code"], f["country_name"], f["contact_name"], f["phone"], f["email"], f["tax_id"], f["bank_info"], now, now,
				)
				if err == nil {
					created++
				}
			} else if err == nil {
				_, err = tx.Exec(`
					UPDATE parties SET name_en=?, name_zh=?, address_en=?, address_zh=?, country_name=?, contact_name=?, phone=?, email=?, is_active=1, version=version+1, updated_at=?
					WHERE id=?`,
					f["name_en"], f["name_zh"], f["address_en"], f["address_zh"], f["country_name"], f["contact_name"], f["phone"], f["email"], now, existingID,
				)
				if err == nil {
					updated++
				}
			}
		}
	}

	runID := "imp-" + uuid.NewString()[:8]
	_, _ = tx.Exec(`
		INSERT INTO import_runs (id, target_type, filename, total_rows, created_rows, updated_rows, error_rows, actor_id, actor_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		runID, target, filename, preview.TotalRows, created, updated, preview.ErrorRows, user.ID, user.Nickname, now,
	)

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "import_committed", target, runID,
		"Imported "+filename+" ("+target+")", "", "")
	writeJSON(w, http.StatusOK, map[string]any{
		"run_id":        runID,
		"target_type":   target,
		"total_rows":    preview.TotalRows,
		"created_rows":  created,
		"updated_rows":  updated,
		"error_rows":    preview.ErrorRows,
		"formula_fixed": preview.FormulaFixed,
	})
}

func defaultStr(v, fb string) string {
	if strings.TrimSpace(v) == "" {
		return fb
	}
	return strings.TrimSpace(v)
}
