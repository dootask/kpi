package httpapi

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/trace/internal/importer"
	"github.com/dootask/trace/internal/model"
	"github.com/google/uuid"
)

func scanLot(row interface{ Scan(...any) error }) (*model.Lot, error) {
	var l model.Lot
	err := row.Scan(
		&l.ID, &l.LotNo, &l.Scope, &l.LotType, &l.ItemCode, &l.ItemName, &l.Spec,
		&l.SupplierName, &l.FactoryName, &l.MfgDate, &l.ExpiryDate, &l.UOM, &l.Precision,
		&l.OpeningQty, &l.ReceivedQty, &l.ProducedQty, &l.ReturnedQty,
		&l.ConsumedQty, &l.ShippedQty, &l.ScrappedQty, &l.ClosingQty,
		&l.Status, &l.DataQuality, &l.IncompleteReason,
		&l.SourceSystem, &l.ExternalID, &l.SourceVersion,
		&l.ParentLotID, &l.QuarantineReason, &l.Version,
		&l.CreatedBy, &l.CreatedByName, &l.CreatedAt, &l.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	l.Conserved = l.CheckConservation()
	return &l, nil
}

const lotSelectCols = `
	l.id, l.lot_no, l.scope, l.lot_type, l.item_code, l.item_name, l.spec,
	l.supplier_name, l.factory_name, l.mfg_date, l.expiry_date, l.uom, l.precision,
	l.opening_qty, l.received_qty, l.produced_qty, l.returned_qty,
	l.consumed_qty, l.shipped_qty, l.scrapped_qty, l.closing_qty,
	l.status, l.data_quality, l.incomplete_reason,
	l.source_system, l.external_id, l.source_version,
	l.parent_lot_id, l.quarantine_reason, l.version,
	l.created_by, l.created_by_name, l.created_at, l.updated_at`

func (s *Server) getLotByIDOrNo(idOrNo string) (*model.Lot, error) {
	idOrNo = strings.TrimSpace(idOrNo)
	row := s.db.QueryRow(`SELECT `+lotSelectCols+` FROM lots l WHERE l.id = ? OR l.lot_no = ? LIMIT 1`, idOrNo, idOrNo)
	return scanLot(row)
}

func (s *Server) getLotTx(tx *sql.Tx, idOrNo string) (*model.Lot, error) {
	idOrNo = strings.TrimSpace(idOrNo)
	row := tx.QueryRow(`SELECT `+lotSelectCols+` FROM lots l WHERE l.id = ? OR l.lot_no = ? LIMIT 1`, idOrNo, idOrNo)
	return scanLot(row)
}

func computeLotStatus(currentStatus string, closingUnits, totalInUnits int64) string {
	if currentStatus == model.LotStatusQuarantined || currentStatus == model.LotStatusScrapped {
		return currentStatus
	}
	if closingUnits <= 0 {
		return model.LotStatusConsumed
	}
	if closingUnits < totalInUnits {
		return model.LotStatusPartiallyConsumed
	}
	if currentStatus == model.LotStatusReleased {
		return model.LotStatusReleased
	}
	return model.LotStatusOpen
}

func (s *Server) handleListLots(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	scopeSQL, args := lotScopeSQL(u, "l")
	where := []string{scopeSQL}

	if v := strings.TrimSpace(q.Get("lot_no")); v != "" {
		where = append(where, "(l.lot_no LIKE ? OR l.item_code LIKE ? OR l.item_name LIKE ?)")
		pat := "%" + v + "%"
		args = append(args, pat, pat, pat)
	}
	if v := strings.TrimSpace(q.Get("serial_no")); v != "" {
		where = append(where, "EXISTS (SELECT 1 FROM serials sr WHERE sr.lot_id = l.id AND sr.serial_no LIKE ?)")
		args = append(args, "%"+v+"%")
	}
	if v := strings.TrimSpace(q.Get("item_code")); v != "" {
		where = append(where, "l.item_code LIKE ?")
		args = append(args, "%"+v+"%")
	}
	if v := strings.TrimSpace(q.Get("lot_type")); v != "" && v != "all" {
		where = append(where, "l.lot_type = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("status")); v != "" && v != "all" {
		where = append(where, "l.status = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("source_system")); v != "" && v != "all" {
		where = append(where, "l.source_system = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("supplier")); v != "" {
		where = append(where, "l.supplier_name LIKE ?")
		args = append(args, "%"+v+"%")
	}
	if v := strings.TrimSpace(q.Get("factory")); v != "" {
		where = append(where, "l.factory_name = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("data_quality")); v != "" && v != "all" {
		where = append(where, "l.data_quality = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("date_from")); v != "" {
		where = append(where, "l.mfg_date >= ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("date_to")); v != "" {
		where = append(where, "l.mfg_date <= ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("as_of")); v != "" {
		where = append(where, "l.created_at <= ?")
		args = append(args, normalizeUTC(v))
	}

	whereSQL := strings.Join(where, " AND ")
	var total int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM lots l WHERE `+whereSQL, args...).Scan(&total)

	page, pageSize := parsePageParams(r, 50)
	offset := (page - 1) * pageSize
	queryArgs := append(append([]any{}, args...), pageSize, offset)

	rows, err := s.db.Query(
		`SELECT `+lotSelectCols+` FROM lots l WHERE `+whereSQL+` ORDER BY l.created_at DESC, l.lot_no ASC LIMIT ? OFFSET ?`,
		queryArgs...,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()

	lots := []model.Lot{}
	for rows.Next() {
		l, err := scanLot(rows)
		if err != nil {
			continue
		}
		lots = append(lots, *l)
	}
	rows.Close()

	for i := range lots {
		_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(missing_flag),0) FROM serials WHERE lot_id = ?`, lots[i].ID).
			Scan(&lots[i].SerialCount, &lots[i].MissingSerials)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"lots":      lots,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
	})
}

func (s *Server) handleCreateLot(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "当前角色无权创建批次")
		return
	}
	var req struct {
		LotNo            string  `json:"lot_no"`
		LotType          string  `json:"lot_type"`
		ItemCode         string  `json:"item_code"`
		ItemName         string  `json:"item_name"`
		Spec             string  `json:"spec"`
		SupplierName     string  `json:"supplier_name"`
		FactoryName      string  `json:"factory_name"`
		MfgDate          string  `json:"mfg_date"`
		ExpiryDate       string  `json:"expiry_date"`
		UOM              string  `json:"uom"`
		Precision        *int    `json:"precision"`
		Qty              float64 `json:"qty"`
		SourceSystem     string  `json:"source_system"`
		ExternalID       string  `json:"external_id"`
		SourceVersion    string  `json:"source_version"`
		DataQuality      string  `json:"data_quality"`
		IncompleteReason string  `json:"incomplete_reason"`
		OccurredAt       string  `json:"occurred_at"`
	}
	raw, err := readJSONBody(r, &req)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	idemKey, idemHash, handled := s.checkIdempotency(w, r, u, raw)
	if handled {
		return
	}

	req.LotNo = strings.TrimSpace(req.LotNo)
	req.ItemCode = strings.TrimSpace(req.ItemCode)
	req.ItemName = strings.TrimSpace(req.ItemName)
	req.UOM = strings.TrimSpace(req.UOM)
	if req.LotNo == "" || req.ItemCode == "" || req.ItemName == "" || req.UOM == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "批次号、物料编码、物料名称与单位均为必填项")
		return
	}
	if req.Qty <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "初始数量必须大于 0")
		return
	}
	if req.LotType == "" {
		req.LotType = model.LotTypeIncoming
	}
	switch req.LotType {
	case model.LotTypeIncoming, model.LotTypeSubcontract, model.LotTypeWIP, model.LotTypeFinished, model.LotTypeRework, model.LotTypeSplit, model.LotTypeMerged:
	default:
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "无效的批次类型: "+req.LotType)
		return
	}
	if req.FactoryName == "" {
		req.FactoryName = "深圳一厂"
	}
	if req.MfgDate == "" {
		req.MfgDate = time.Now().UTC().Format("2006-01-02")
	}
	prec := 2
	if req.Precision != nil && *req.Precision >= 0 && *req.Precision <= 4 {
		prec = *req.Precision
	}
	if req.SourceSystem == "" {
		req.SourceSystem = "manual"
	}
	if req.SourceVersion == "" {
		req.SourceVersion = "1"
	}
	dq := model.DataQualityComplete
	if req.DataQuality == model.DataQualityIncomplete || strings.TrimSpace(req.IncompleteReason) != "" {
		dq = model.DataQualityIncomplete
	}

	qty := model.RoundPrecision(req.Qty, prec)
	now := time.Now().UTC().Format(time.RFC3339)
	occurredAt := normalizeUTC(req.OccurredAt)

	// Check source deduplication by (source_system, external_id, source_version)
	payloadCanonical, _ := json.Marshal(map[string]any{
		"lot_no": req.LotNo, "item_code": req.ItemCode, "qty": qty, "uom": req.UOM, "supplier": req.SupplierName,
	})
	payloadHash := hashBytes(payloadCanonical)

	if strings.TrimSpace(req.ExternalID) != "" {
		var existingID, existingEntityID, existingHash, existingStatus string
		err := s.db.QueryRow(
			`SELECT id, entity_id, payload_hash, status FROM source_records WHERE source_system = ? AND external_id = ? AND source_version = ?`,
			req.SourceSystem, req.ExternalID, req.SourceVersion,
		).Scan(&existingID, &existingEntityID, &existingHash, &existingStatus)
		if err == nil {
			if existingHash == payloadHash {
				existingLot, err2 := s.getLotByIDOrNo(existingEntityID)
				if err2 == nil {
					resp := map[string]any{"lot": existingLot, "deduplicated": true}
					writeJSON(w, http.StatusOK, resp)
					return
				}
			}
			// Same source key with DIFFERENT payload -> log conflict and return 409 without overwriting!
			conflictReason := fmt.Sprintf("重复来源键 (%s/%s/v%s) 载荷与既有记录不一致，拒绝覆盖", req.SourceSystem, req.ExternalID, req.SourceVersion)
			_, _ = s.db.Exec(`UPDATE source_records SET status = 'conflict', conflict_reason = ? WHERE id = ?`, conflictReason, existingID)
			if existingEntityID != "" {
				_, _ = s.db.Exec(`UPDATE lots SET data_quality = 'conflict', incomplete_reason = ?, updated_at = ? WHERE id = ?`, conflictReason, now, existingEntityID)
			}
			writeError(w, http.StatusConflict, "source_conflict", conflictReason)
			return
		}
	}

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	// Check if lot_no already exists
	var existingLotID string
	if tx.QueryRow(`SELECT id FROM lots WHERE lot_no = ?`, req.LotNo).Scan(&existingLotID) == nil {
		// If external_id differs from existing lot's source, queue conflict record rather than silently overwriting!
		if strings.TrimSpace(req.ExternalID) != "" {
			srcID := uuid.NewString()
			reason := fmt.Sprintf("批次 %s 已存在，新来源 (%s/%s/v%s) 进入冲突队列待人工裁决", req.LotNo, req.SourceSystem, req.ExternalID, req.SourceVersion)
			_, _ = tx.Exec(`
				INSERT OR IGNORE INTO source_records (id, source_system, external_id, source_version, priority, entity_type, entity_id, lot_no, payload_hash, payload_json, status, conflict_reason, created_at)
				VALUES (?, ?, ?, ?, ?, 'lot', ?, ?, ?, ?, 'conflict', ?, ?)`,
				srcID, req.SourceSystem, req.ExternalID, req.SourceVersion, sourcePriority(req.SourceSystem),
				existingLotID, req.LotNo, payloadHash, string(payloadCanonical), reason, now,
			)
			_, _ = tx.Exec(`UPDATE lots SET data_quality = 'conflict', incomplete_reason = ?, updated_at = ? WHERE id = ?`, reason, now, existingLotID)
			_ = tx.Commit()
			writeError(w, http.StatusConflict, "source_conflict", reason)
			return
		}
		writeError(w, http.StatusConflict, "duplicate_lot", "批次号已存在: "+req.LotNo)
		return
	}

	lotID := uuid.NewString()
	var openingQty, receivedQty, producedQty float64
	switch req.LotType {
	case model.LotTypeIncoming:
		receivedQty = qty
	case model.LotTypeSubcontract, model.LotTypeWIP, model.LotTypeFinished, model.LotTypeRework:
		producedQty = qty
	default:
		openingQty = qty
	}

	_, err = tx.Exec(`
		INSERT INTO lots (
			id, lot_no, scope, lot_type, item_code, item_name, spec, supplier_name, factory_name,
			mfg_date, expiry_date, uom, precision,
			opening_qty, received_qty, produced_qty, returned_qty,
			consumed_qty, shipped_qty, scrapped_qty, closing_qty,
			status, data_quality, incomplete_reason, source_system, external_id, source_version,
			parent_lot_id, quarantine_reason, version, created_by, created_by_name, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, 'open', ?, ?, ?, ?, ?, '', '', 1, ?, ?, ?, ?)`,
		lotID, req.LotNo, req.FactoryName, req.LotType, req.ItemCode, req.ItemName, strings.TrimSpace(req.Spec),
		strings.TrimSpace(req.SupplierName), req.FactoryName, req.MfgDate, strings.TrimSpace(req.ExpiryDate),
		req.UOM, prec, openingQty, receivedQty, producedQty, qty,
		dq, strings.TrimSpace(req.IncompleteReason), req.SourceSystem, strings.TrimSpace(req.ExternalID), req.SourceVersion,
		u.ID, u.Nickname, occurredAt, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	if strings.TrimSpace(req.ExternalID) != "" {
		_, _ = tx.Exec(`
			INSERT OR IGNORE INTO source_records (id, source_system, external_id, source_version, priority, entity_type, entity_id, lot_no, payload_hash, payload_json, status, created_at)
			VALUES (?, ?, ?, ?, ?, 'lot', ?, ?, ?, ?, 'applied', ?)`,
			uuid.NewString(), req.SourceSystem, strings.TrimSpace(req.ExternalID), req.SourceVersion,
			sourcePriority(req.SourceSystem), lotID, req.LotNo, payloadHash, string(payloadCanonical), now,
		)
	}

	_ = appendEventTx(tx, lotID, "lot.created", "in", qty, req.UOM, "lot", lotID, false, u, occurredAt, "新建批次 "+req.LotNo, nil, map[string]any{
		"lot_no": req.LotNo, "qty": qty, "uom": req.UOM, "source_system": req.SourceSystem,
	}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.lot.created", "lot", lotID, map[string]any{"lot_no": req.LotNo, "qty": qty, "uom": req.UOM})

	createdLot, err := s.getLotTx(tx, lotID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	resp := map[string]any{"lot": createdLot, "deduplicated": false}
	saveIdempotencyTx(tx, idemKey, r.Method, r.URL.Path, u.ID, idemHash, http.StatusCreated, resp)

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleGetLot(w http.ResponseWriter, r *http.Request, u *model.User) {
	lot, err := s.getLotByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "批次不存在")
		return
	}
	if !canAccessLot(u, lot) {
		writeError(w, http.StatusForbidden, "forbidden", "当前账号无权查看该批次（受供应商/工厂范围隔离）")
		return
	}

	// Serials
	serials := []model.Serial{}
	if rows, err := s.db.Query(`
		SELECT s.id, s.serial_no, s.lot_id, s.pack_unit_id, COALESCE(p.pack_no,''), s.shipment_id, COALESCE(sh.shipment_no,''),
		       s.status, s.missing_flag, s.notes, s.created_at, s.updated_at
		FROM serials s
		LEFT JOIN pack_units p ON p.id = s.pack_unit_id
		LEFT JOIN shipments sh ON sh.id = s.shipment_id
		WHERE s.lot_id = ?
		ORDER BY s.serial_no ASC LIMIT 200`, lot.ID); err == nil {
		for rows.Next() {
			var sr model.Serial
			var miss int
			if rows.Scan(&sr.ID, &sr.SerialNo, &sr.LotID, &sr.PackUnitID, &sr.PackNo, &sr.ShipmentID, &sr.ShipmentNo,
				&sr.Status, &miss, &sr.Notes, &sr.CreatedAt, &sr.UpdatedAt) == nil {
				sr.Missing = miss == 1
				sr.LotNo = lot.LotNo
				serials = append(serials, sr)
			}
		}
		rows.Close()
	}
	lot.SerialCount = len(serials)
	for _, sr := range serials {
		if sr.Missing {
			lot.MissingSerials++
		}
	}

	// Pack Units
	packs := []model.PackUnit{}
	if rows, err := s.db.Query(`SELECT id, pack_no, pack_type, lot_id, serial_count, expected_count, missing_count, status, created_at, updated_at FROM pack_units WHERE lot_id = ? ORDER BY pack_no ASC`, lot.ID); err == nil {
		for rows.Next() {
			var p model.PackUnit
			if rows.Scan(&p.ID, &p.PackNo, &p.PackType, &p.LotID, &p.SerialCount, &p.ExpectedCount, &p.MissingCount, &p.Status, &p.CreatedAt, &p.UpdatedAt) == nil {
				p.LotNo = lot.LotNo
				packs = append(packs, p)
			}
		}
		rows.Close()
	}

	// Immediate upstream & downstream edges
	upstreamEdges := s.queryEdgesByOutput(lot.ID)
	downstreamEdges := s.queryEdgesByInput(lot.ID)

	// Shipments
	shipments := s.queryShipmentsByLot(lot.ID, u.IsSupplierOnly())

	// Immutable ledger events
	events := []model.LotEvent{}
	if rows, err := s.db.Query(`
		SELECT id, event_no, lot_id, event_type, direction, qty_delta, uom, ref_type, ref_id, is_rework,
		       actor_id, actor_name, occurred_at, reason, before_json, after_json, request_id, created_at
		FROM lot_events WHERE lot_id = ? ORDER BY occurred_at DESC, created_at DESC LIMIT 100`, lot.ID); err == nil {
		for rows.Next() {
			var ev model.LotEvent
			var rwk int
			if rows.Scan(&ev.ID, &ev.EventNo, &ev.LotID, &ev.EventType, &ev.Direction, &ev.QtyDelta, &ev.UOM,
				&ev.RefType, &ev.RefID, &rwk, &ev.ActorID, &ev.ActorName, &ev.OccurredAt, &ev.Reason,
				&ev.BeforeJSON, &ev.AfterJSON, &ev.RequestID, &ev.CreatedAt) == nil {
				ev.IsRework = rwk == 1
				ev.LotNo = lot.LotNo
				events = append(events, ev)
			}
		}
		rows.Close()
	}

	// Source records
	sources := []model.SourceRecord{}
	if rows, err := s.db.Query(`
		SELECT id, source_system, external_id, source_version, priority, entity_type, entity_id, lot_no,
		       payload_hash, payload_json, status, conflict_reason, resolution_note, resolved_by, resolved_by_name, resolved_at, created_at
		FROM source_records WHERE entity_id = ? OR lot_no = ? ORDER BY created_at DESC`, lot.ID, lot.LotNo); err == nil {
		for rows.Next() {
			var sr model.SourceRecord
			if rows.Scan(&sr.ID, &sr.SourceSystem, &sr.ExternalID, &sr.SourceVersion, &sr.Priority, &sr.EntityType, &sr.EntityID, &sr.LotNo,
				&sr.PayloadHash, &sr.PayloadJSON, &sr.Status, &sr.ConflictReason, &sr.ResolutionNote, &sr.ResolvedBy, &sr.ResolvedByName, &sr.ResolvedAt, &sr.CreatedAt) == nil {
				sources = append(sources, sr)
			}
		}
		rows.Close()
	}

	attachments := s.loadEntityAttachments("lot", lot.ID)

	writeJSON(w, http.StatusOK, map[string]any{
		"lot":              lot,
		"serials":          serials,
		"pack_units":       packs,
		"upstream_edges":   upstreamEdges,
		"downstream_edges": downstreamEdges,
		"shipments":        shipments,
		"events":           events,
		"sources":          sources,
		"attachments":      attachments,
	})
}

func (s *Server) handleSplitLot(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "当前角色无权拆分批次")
		return
	}
	var req struct {
		Version    int     `json:"version"`
		ChildLotNo string  `json:"child_lot_no"`
		SplitQty   float64 `json:"split_qty"`
		Reason     string  `json:"reason"`
		OccurredAt string  `json:"occurred_at"`
	}
	raw, err := readJSONBody(r, &req)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	idemKey, idemHash, handled := s.checkIdempotency(w, r, u, raw)
	if handled {
		return
	}

	if req.SplitQty <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "拆分数量必须大于 0")
		return
	}

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	parent, err := s.getLotTx(tx, r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "父批次不存在")
		return
	}
	if !canAccessLot(u, parent) {
		writeError(w, http.StatusForbidden, "forbidden", "无权操作该批次")
		return
	}
	if req.Version > 0 && parent.Version != req.Version {
		writeError(w, http.StatusConflict, "version_conflict", "批次版本已变更，请刷新后重试")
		return
	}
	if parent.Status == model.LotStatusQuarantined || parent.Status == model.LotStatusScrapped {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "已隔离或报废批次禁止拆批")
		return
	}

	splitUnits := model.ToUnits(req.SplitQty, parent.Precision)
	closingUnits := model.ToUnits(parent.ClosingQty, parent.Precision)
	if splitUnits <= 0 || splitUnits > closingUnits {
		writeError(w, http.StatusUnprocessableEntity, "insufficient_balance", fmt.Sprintf("拆分数量 (%.2f %s) 超过父批可用结存 (%.2f %s)", req.SplitQty, parent.UOM, parent.ClosingQty, parent.UOM))
		return
	}

	childNo := strings.TrimSpace(req.ChildLotNo)
	if childNo == "" {
		childNo = fmt.Sprintf("%s-S%s", parent.LotNo, strings.ToUpper(uuid.NewString()[:4]))
	}
	var dup string
	if tx.QueryRow(`SELECT id FROM lots WHERE lot_no = ?`, childNo).Scan(&dup) == nil {
		writeError(w, http.StatusConflict, "duplicate_lot", "子批次号已存在: "+childNo)
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	occurredAt := normalizeUTC(req.OccurredAt)
	splitQty := model.FromUnits(splitUnits, parent.Precision)
	newParentConsumed := model.FromUnits(model.ToUnits(parent.ConsumedQty, parent.Precision)+splitUnits, parent.Precision)
	newParentClosing := model.FromUnits(closingUnits-splitUnits, parent.Precision)
	totalInUnits := model.ToUnits(parent.OpeningQty, parent.Precision) + model.ToUnits(parent.ReceivedQty, parent.Precision) +
		model.ToUnits(parent.ProducedQty, parent.Precision) + model.ToUnits(parent.ReturnedQty, parent.Precision)
	newParentStatus := computeLotStatus(parent.Status, closingUnits-splitUnits, totalInUnits)

	res, err := tx.Exec(
		`UPDATE lots SET consumed_qty = ?, closing_qty = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`,
		newParentConsumed, newParentClosing, newParentStatus, now, parent.ID, parent.Version,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "version_conflict", "并发更新冲突")
		return
	}

	childID := uuid.NewString()
	_, err = tx.Exec(`
		INSERT INTO lots (
			id, lot_no, scope, lot_type, item_code, item_name, spec, supplier_name, factory_name,
			mfg_date, expiry_date, uom, precision,
			opening_qty, received_qty, produced_qty, returned_qty,
			consumed_qty, shipped_qty, scrapped_qty, closing_qty,
			status, data_quality, incomplete_reason, source_system, external_id, source_version,
			parent_lot_id, quarantine_reason, version, created_by, created_by_name, created_at, updated_at
		) VALUES (?, ?, ?, 'split', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, ?, 'open', ?, ?, 'manual', ?, '1', ?, '', 1, ?, ?, ?, ?)`,
		childID, childNo, parent.Scope, parent.ItemCode, parent.ItemName, parent.Spec,
		parent.SupplierName, parent.FactoryName, parent.MfgDate, parent.ExpiryDate, parent.UOM, parent.Precision,
		splitQty, splitQty, parent.DataQuality, parent.IncompleteReason, "SPLIT-"+parent.LotNo,
		parent.ID, u.ID, u.Nickname, occurredAt, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	trID := uuid.NewString()
	trNo := "TR-SPL-" + strings.ToUpper(trID[:6])
	inJSON, _ := json.Marshal([]model.TransformItem{{LotID: parent.ID, LotNo: parent.LotNo, Qty: splitQty, UOM: parent.UOM}})
	outJSON, _ := json.Marshal([]model.TransformItem{{LotID: childID, LotNo: childNo, Qty: splitQty, UOM: parent.UOM}})
	reason := strings.TrimSpace(req.Reason)
	if reason == "" {
		reason = fmt.Sprintf("从父批 %s 拆出 %.2f %s 至 %s", parent.LotNo, splitQty, parent.UOM, childNo)
	}

	_, err = tx.Exec(`
		INSERT INTO transformations (id, transform_no, transform_type, vendor_name, work_order_no, inputs_json, outputs_json, scrap_qty, uom, is_rework, source_system, external_id, source_version, occurred_at, actor_id, actor_name, notes, created_at)
		VALUES (?, ?, 'split', '', '', ?, ?, 0, ?, 0, 'manual', ?, '1', ?, ?, ?, ?, ?)`,
		trID, trNo, string(inJSON), string(outJSON), parent.UOM, trNo, occurredAt, u.ID, u.Nickname, reason, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	_, err = tx.Exec(`
		INSERT INTO consumptions (id, transform_id, edge_type, input_lot_id, output_lot_id, work_order_no, process_step, qty, uom, is_rework, source_system, external_id, source_version, occurred_at, operator_id, operator_name, notes, created_at)
		VALUES (?, ?, 'split', ?, ?, '', '批次拆分', ?, ?, 0, 'manual', ?, '1', ?, ?, ?, ?, ?)`,
		uuid.NewString(), trID, parent.ID, childID, splitQty, parent.UOM, trNo, occurredAt, u.ID, u.Nickname, reason, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	_ = appendEventTx(tx, parent.ID, "lot.split", "out", -splitQty, parent.UOM, "transformation", trID, false, u, occurredAt, reason,
		map[string]any{"closing_qty": parent.ClosingQty, "consumed_qty": parent.ConsumedQty},
		map[string]any{"closing_qty": newParentClosing, "consumed_qty": newParentConsumed, "child_lot_no": childNo}, r.Header.Get("X-Request-Id"))
	_ = appendEventTx(tx, childID, "lot.created", "in", splitQty, parent.UOM, "transformation", trID, false, u, occurredAt, reason,
		nil, map[string]any{"opening_qty": splitQty, "closing_qty": splitQty, "parent_lot_no": parent.LotNo}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.lot.split", "lot", parent.ID, map[string]any{"parent_lot": parent.LotNo, "child_lot": childNo, "qty": splitQty})

	updatedParent, _ := s.getLotTx(tx, parent.ID)
	createdChild, _ := s.getLotTx(tx, childID)
	resp := map[string]any{
		"parent_lot":   updatedParent,
		"child_lot":    createdChild,
		"transform_no": trNo,
	}
	saveIdempotencyTx(tx, idemKey, r.Method, r.URL.Path, u.ID, idemHash, http.StatusCreated, resp)

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleMergePreview(w http.ResponseWriter, r *http.Request, u *model.User) {
	var req struct {
		TargetLotNo string `json:"target_lot_no"`
		Inputs      []struct {
			LotID string  `json:"lot_id"`
			Qty   float64 `json:"qty"`
		} `json:"inputs"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if len(req.Inputs) < 2 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "合批预览至少需要选择 2 个输入批次")
		return
	}

	var uom string
	var prec int
	var totalUnits int64
	var itemCode, itemName string
	items := []map[string]any{}
	warnings := []string{}
	seen := map[string]bool{}

	for _, inp := range req.Inputs {
		if inp.Qty <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "validation_error", "每个输入批次的合并数量必须大于 0")
			return
		}
		lot, err := s.getLotByIDOrNo(inp.LotID)
		if err != nil {
			writeError(w, http.StatusNotFound, "not_found", "输入批次不存在: "+inp.LotID)
			return
		}
		if !canAccessLot(u, lot) {
			writeError(w, http.StatusForbidden, "forbidden", "无权访问输入批次: "+lot.LotNo)
			return
		}
		if seen[lot.ID] {
			writeError(w, http.StatusUnprocessableEntity, "duplicate_input", "合批输入中存在重复批次: "+lot.LotNo)
			return
		}
		seen[lot.ID] = true
		if lot.Status == model.LotStatusQuarantined || lot.Status == model.LotStatusScrapped {
			writeError(w, http.StatusUnprocessableEntity, "invalid_state", "已隔离或报废批次不可参与合批: "+lot.LotNo)
			return
		}
		if uom == "" {
			uom = lot.UOM
			prec = lot.Precision
			itemCode = lot.ItemCode
			itemName = lot.ItemName
		} else if lot.UOM != uom {
			writeError(w, http.StatusUnprocessableEntity, "uom_mismatch", fmt.Sprintf("单位不一致：%s (%s) 与基准单位 (%s) 不可直接合批", lot.LotNo, lot.UOM, uom))
			return
		}
		if lot.ItemCode != itemCode {
			warnings = append(warnings, fmt.Sprintf("批次 %s 物料编码 (%s) 与首项 (%s) 不同，请确认是否为同规格替代料合批", lot.LotNo, lot.ItemCode, itemCode))
		}
		if lot.DataQuality != model.DataQualityComplete {
			warnings = append(warnings, fmt.Sprintf("批次 %s 存在数据完整性提醒 (%s)", lot.LotNo, lot.DataQuality))
		}
		reqU := model.ToUnits(inp.Qty, prec)
		availU := model.ToUnits(lot.ClosingQty, prec)
		if reqU > availU {
			writeError(w, http.StatusUnprocessableEntity, "insufficient_balance", fmt.Sprintf("批次 %s 可用结存不足 (需要 %.2f %s, 结存 %.2f %s)", lot.LotNo, inp.Qty, lot.UOM, lot.ClosingQty, lot.UOM))
			return
		}
		totalUnits += reqU
		items = append(items, map[string]any{
			"lot_id":            lot.ID,
			"lot_no":            lot.LotNo,
			"item_code":         lot.ItemCode,
			"item_name":         lot.ItemName,
			"qty":               model.FromUnits(reqU, prec),
			"current_closing":   lot.ClosingQty,
			"projected_closing": model.FromUnits(availU-reqU, prec),
			"uom":               lot.UOM,
		})
	}

	targetNo := strings.TrimSpace(req.TargetLotNo)
	if targetNo == "" {
		targetNo = "LOT-MRG-" + time.Now().UTC().Format("060102") + "-" + strings.ToUpper(uuid.NewString()[:4])
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"valid":         true,
		"target_lot_no": targetNo,
		"item_code":     itemCode,
		"item_name":     itemName,
		"uom":           uom,
		"precision":     prec,
		"merged_qty":    model.FromUnits(totalUnits, prec),
		"inputs":        items,
		"warnings":      warnings,
	})
}

func (s *Server) handleQuarantineLot(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanApproveRecallOrQuarantine() {
		writeError(w, http.StatusForbidden, "forbidden", "仅质量负责人或管理员可执行批次隔离冻结")
		return
	}
	var req struct {
		Version int    `json:"version"`
		Reason  string `json:"reason"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.Reason) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "请填写隔离原因")
		return
	}

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	lot, err := s.getLotTx(tx, r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "批次不存在")
		return
	}
	if req.Version > 0 && lot.Version != req.Version {
		writeError(w, http.StatusConflict, "version_conflict", "批次版本冲突，请刷新重试")
		return
	}
	if lot.Status == model.LotStatusScrapped {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "已报废批次不可隔离")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	_, err = tx.Exec(`UPDATE lots SET status = 'quarantined', quarantine_reason = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`,
		strings.TrimSpace(req.Reason), now, lot.ID, lot.Version)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_ = appendEventTx(tx, lot.ID, "lot.quarantined", "neutral", 0, lot.UOM, "lot", lot.ID, false, u, now, strings.TrimSpace(req.Reason),
		map[string]any{"status": lot.Status}, map[string]any{"status": "quarantined"}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.lot.quarantined", "lot", lot.ID, map[string]any{"lot_no": lot.LotNo, "reason": req.Reason})

	updated, _ := s.getLotTx(tx, lot.ID)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"lot": updated})
}

func (s *Server) handleReleaseLot(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanApproveRecallOrQuarantine() {
		writeError(w, http.StatusForbidden, "forbidden", "仅质量负责人或管理员可放行隔离批次")
		return
	}
	var req struct {
		Version int    `json:"version"`
		Reason  string `json:"reason"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.Reason) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "请填写放行依据")
		return
	}

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	lot, err := s.getLotTx(tx, r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "批次不存在")
		return
	}
	if req.Version > 0 && lot.Version != req.Version {
		writeError(w, http.StatusConflict, "version_conflict", "批次版本冲突")
		return
	}
	if lot.Status != model.LotStatusQuarantined {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "仅处于隔离状态的批次可执行放行")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	nextStatus := model.LotStatusReleased
	if model.ToUnits(lot.ClosingQty, lot.Precision) <= 0 {
		nextStatus = model.LotStatusConsumed
	}
	_, err = tx.Exec(`UPDATE lots SET status = ?, quarantine_reason = '', version = version + 1, updated_at = ? WHERE id = ? AND version = ?`,
		nextStatus, now, lot.ID, lot.Version)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_ = appendEventTx(tx, lot.ID, "lot.released", "neutral", 0, lot.UOM, "lot", lot.ID, false, u, now, strings.TrimSpace(req.Reason),
		map[string]any{"status": "quarantined"}, map[string]any{"status": nextStatus}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.lot.released", "lot", lot.ID, map[string]any{"lot_no": lot.LotNo, "reason": req.Reason})

	updated, _ := s.getLotTx(tx, lot.ID)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"lot": updated})
}

func (s *Server) handleScrapLot(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanApproveRecallOrQuarantine() {
		writeError(w, http.StatusForbidden, "forbidden", "仅质量负责人或管理员可执行批次报废")
		return
	}
	var req struct {
		Version int     `json:"version"`
		Qty     float64 `json:"qty"`
		Reason  string  `json:"reason"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if req.Qty <= 0 || strings.TrimSpace(req.Reason) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "报废数量须大于 0 且必须填写原因")
		return
	}

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	lot, err := s.getLotTx(tx, r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "批次不存在")
		return
	}
	if req.Version > 0 && lot.Version != req.Version {
		writeError(w, http.StatusConflict, "version_conflict", "批次版本冲突")
		return
	}
	scrapU := model.ToUnits(req.Qty, lot.Precision)
	closeU := model.ToUnits(lot.ClosingQty, lot.Precision)
	if scrapU > closeU {
		writeError(w, http.StatusUnprocessableEntity, "insufficient_balance", "报废数量超过可用结存")
		return
	}
	newScrapped := model.FromUnits(model.ToUnits(lot.ScrappedQty, lot.Precision)+scrapU, lot.Precision)
	newClosing := model.FromUnits(closeU-scrapU, lot.Precision)
	newStatus := lot.Status
	if closeU-scrapU == 0 {
		newStatus = model.LotStatusScrapped
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = tx.Exec(`UPDATE lots SET scrapped_qty = ?, closing_qty = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`,
		newScrapped, newClosing, newStatus, now, lot.ID, lot.Version)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_ = appendEventTx(tx, lot.ID, "lot.scrapped", "out", -model.FromUnits(scrapU, lot.Precision), lot.UOM, "lot", lot.ID, false, u, now, req.Reason,
		map[string]any{"closing_qty": lot.ClosingQty}, map[string]any{"scrapped_qty": newScrapped, "closing_qty": newClosing}, r.Header.Get("X-Request-Id"))
	updated, _ := s.getLotTx(tx, lot.ID)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"lot": updated})
}

func (s *Server) handleReturnLot(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	var req struct {
		Version int     `json:"version"`
		Qty     float64 `json:"qty"`
		Reason  string  `json:"reason"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if req.Qty <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "退回数量须大于 0")
		return
	}
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	lot, err := s.getLotTx(tx, r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "批次不存在")
		return
	}
	if req.Version > 0 && lot.Version != req.Version {
		writeError(w, http.StatusConflict, "version_conflict", "批次版本冲突")
		return
	}
	retU := model.ToUnits(req.Qty, lot.Precision)
	newReturned := model.FromUnits(model.ToUnits(lot.ReturnedQty, lot.Precision)+retU, lot.Precision)
	newClosing := model.FromUnits(model.ToUnits(lot.ClosingQty, lot.Precision)+retU, lot.Precision)
	newStatus := lot.Status
	if newStatus == model.LotStatusConsumed {
		newStatus = model.LotStatusPartiallyConsumed
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = tx.Exec(`UPDATE lots SET returned_qty = ?, closing_qty = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`,
		newReturned, newClosing, newStatus, now, lot.ID, lot.Version)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_ = appendEventTx(tx, lot.ID, "lot.returned", "in", model.FromUnits(retU, lot.Precision), lot.UOM, "lot", lot.ID, false, u, now, strings.TrimSpace(req.Reason),
		map[string]any{"closing_qty": lot.ClosingQty}, map[string]any{"returned_qty": newReturned, "closing_qty": newClosing}, r.Header.Get("X-Request-Id"))
	updated, _ := s.getLotTx(tx, lot.ID)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"lot": updated})
}

func (s *Server) handleImportPreview(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	var csvBytes []byte
	ct := r.Header.Get("Content-Type")
	if strings.HasPrefix(ct, "multipart/form-data") {
		if err := r.ParseMultipartForm(4 << 20); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_multipart", err.Error())
			return
		}
		f, _, err := r.FormFile("file")
		if err != nil {
			writeError(w, http.StatusBadRequest, "missing_file", "请上传 CSV 文件")
			return
		}
		defer f.Close()
		csvBytes, err = io.ReadAll(io.LimitReader(f, 5<<20))
		if err != nil {
			writeError(w, http.StatusBadRequest, "read_error", err.Error())
			return
		}
	} else {
		var body struct {
			CSV string `json:"csv"`
		}
		raw, err := readJSONBody(r, &body)
		if err == nil && body.CSV != "" {
			csvBytes = []byte(body.CSV)
		} else {
			csvBytes = raw
		}
	}

	preview, err := importer.ParseLotsCSV(csvBytes)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "csv_parse_error", err.Error())
		return
	}

	// Cross-check DB duplicates by lot_no or (source_system, external_id, source_version)
	for i := range preview.Rows {
		row := &preview.Rows[i]
		if row.Status != "valid" {
			continue
		}
		var exists string
		if row.ExternalID != "" && s.db.QueryRow(`SELECT id FROM source_records WHERE source_system = ? AND external_id = ? AND source_version = ?`,
			row.SourceSystem, row.ExternalID, row.SourceVersion).Scan(&exists) == nil {
			row.Status = "duplicate"
			row.Error = "来源键已存在，将按去重规则跳过"
			preview.ValidCount--
			preview.DupCount++
			continue
		}
		if s.db.QueryRow(`SELECT id FROM lots WHERE lot_no = ?`, row.LotNo).Scan(&exists) == nil {
			row.Status = "duplicate"
			row.Error = "批次号已存在于系统台账，将跳过"
			preview.ValidCount--
			preview.DupCount++
		}
	}

	writeJSON(w, http.StatusOK, preview)
}

func (s *Server) handleImportCommit(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	var req struct {
		Rows []importer.LotImportRow `json:"rows"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	now := time.Now().UTC().Format(time.RFC3339)
	created := 0
	skipped := 0
	for _, row := range req.Rows {
		if row.Status != "valid" || row.LotNo == "" || row.Qty <= 0 {
			skipped++
			continue
		}
		var dup string
		if tx.QueryRow(`SELECT id FROM lots WHERE lot_no = ?`, row.LotNo).Scan(&dup) == nil {
			skipped++
			continue
		}
		if row.ExternalID != "" && tx.QueryRow(`SELECT id FROM source_records WHERE source_system = ? AND external_id = ? AND source_version = ?`,
			row.SourceSystem, row.ExternalID, row.SourceVersion).Scan(&dup) == nil {
			skipped++
			continue
		}
		lotID := uuid.NewString()
		qty := model.RoundPrecision(row.Qty, row.Precision)
		mfg := row.MfgDate
		if mfg == "" {
			mfg = time.Now().UTC().Format("2006-01-02")
		}
		var openQ, recQ, prodQ float64
		if row.LotType == model.LotTypeIncoming {
			recQ = qty
		} else if row.LotType == model.LotTypeSplit || row.LotType == model.LotTypeMerged {
			openQ = qty
		} else {
			prodQ = qty
		}
		dq := row.DataQuality
		if dq == "" {
			dq = model.DataQualityComplete
		}
		_, err := tx.Exec(`
			INSERT INTO lots (
				id, lot_no, scope, lot_type, item_code, item_name, spec, supplier_name, factory_name,
				mfg_date, expiry_date, uom, precision,
				opening_qty, received_qty, produced_qty, returned_qty,
				consumed_qty, shipped_qty, scrapped_qty, closing_qty,
				status, data_quality, incomplete_reason, source_system, external_id, source_version,
				parent_lot_id, quarantine_reason, version, created_by, created_by_name, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, 'open', ?, ?, ?, ?, ?, '', '', 1, ?, ?, ?, ?)`,
			lotID, row.LotNo, row.FactoryName, row.LotType, row.ItemCode, row.ItemName, row.Spec,
			row.SupplierName, row.FactoryName, mfg, row.UOM, row.Precision, openQ, recQ, prodQ, qty,
			dq, row.IncompleteReason, row.SourceSystem, row.ExternalID, row.SourceVersion, u.ID, u.Nickname, now, now,
		)
		if err != nil {
			skipped++
			continue
		}
		if row.ExternalID != "" {
			pJSON, _ := json.Marshal(row)
			_, _ = tx.Exec(`
				INSERT OR IGNORE INTO source_records (id, source_system, external_id, source_version, priority, entity_type, entity_id, lot_no, payload_hash, payload_json, status, created_at)
				VALUES (?, ?, ?, ?, ?, 'lot', ?, ?, ?, ?, 'applied', ?)`,
				uuid.NewString(), row.SourceSystem, row.ExternalID, row.SourceVersion, sourcePriority(row.SourceSystem),
				lotID, row.LotNo, hashBytes(pJSON), string(pJSON), now,
			)
		}
		_ = appendEventTx(tx, lotID, "lot.created", "in", qty, row.UOM, "csv_import", lotID, false, u, now, "CSV 批量导入批次 "+row.LotNo, nil, map[string]any{"qty": qty}, r.Header.Get("X-Request-Id"))
		created++
	}

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"created": created, "skipped": skipped})
}
