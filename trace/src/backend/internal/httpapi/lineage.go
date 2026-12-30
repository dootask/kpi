package httpapi

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/trace/internal/exporter"
	"github.com/dootask/trace/internal/model"
	"github.com/google/uuid"
)

// hasPathBetween checks if targetLotID can already reach startLotID via existing edges (cycle detection).
func hasPathBetween(tx *sql.Tx, startLotID, targetLotID string) bool {
	if startLotID == targetLotID {
		return true
	}
	visited := map[string]bool{startLotID: true}
	queue := []string{startLotID}
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		rows, err := tx.Query(`SELECT output_lot_id FROM consumptions WHERE input_lot_id = ?`, cur)
		if err != nil {
			continue
		}
		var nexts []string
		for rows.Next() {
			var nxt string
			if rows.Scan(&nxt) == nil {
				nexts = append(nexts, nxt)
			}
		}
		rows.Close()
		for _, nxt := range nexts {
			if nxt == targetLotID {
				return true
			}
			if !visited[nxt] {
				visited[nxt] = true
				queue = append(queue, nxt)
			}
		}
	}
	return false
}

func (s *Server) queryEdgesByInput(lotID string) []model.ConsumptionEdge {
	rows, err := s.db.Query(`
		SELECT c.id, c.transform_id, c.edge_type, c.input_lot_id, COALESCE(li.lot_no,''), c.output_lot_id, COALESCE(lo.lot_no,''),
		       c.work_order_no, c.process_step, c.qty, c.uom, c.is_rework, c.source_system, c.external_id, c.source_version,
		       c.occurred_at, c.operator_id, c.operator_name, c.notes, c.created_at
		FROM consumptions c
		LEFT JOIN lots li ON li.id = c.input_lot_id
		LEFT JOIN lots lo ON lo.id = c.output_lot_id
		WHERE c.input_lot_id = ?
		ORDER BY c.occurred_at ASC`, lotID)
	if err != nil {
		return []model.ConsumptionEdge{}
	}
	defer rows.Close()
	out := []model.ConsumptionEdge{}
	for rows.Next() {
		var e model.ConsumptionEdge
		var rwk int
		if rows.Scan(&e.ID, &e.TransformID, &e.EdgeType, &e.InputLotID, &e.InputLotNo, &e.OutputLotID, &e.OutputLotNo,
			&e.WorkOrderNo, &e.ProcessStep, &e.Qty, &e.UOM, &rwk, &e.SourceSystem, &e.ExternalID, &e.SourceVersion,
			&e.OccurredAt, &e.OperatorID, &e.OperatorName, &e.Notes, &e.CreatedAt) == nil {
			e.IsRework = rwk == 1
			out = append(out, e)
		}
	}
	return out
}

func (s *Server) queryEdgesByOutput(lotID string) []model.ConsumptionEdge {
	rows, err := s.db.Query(`
		SELECT c.id, c.transform_id, c.edge_type, c.input_lot_id, COALESCE(li.lot_no,''), c.output_lot_id, COALESCE(lo.lot_no,''),
		       c.work_order_no, c.process_step, c.qty, c.uom, c.is_rework, c.source_system, c.external_id, c.source_version,
		       c.occurred_at, c.operator_id, c.operator_name, c.notes, c.created_at
		FROM consumptions c
		LEFT JOIN lots li ON li.id = c.input_lot_id
		LEFT JOIN lots lo ON lo.id = c.output_lot_id
		WHERE c.output_lot_id = ?
		ORDER BY c.occurred_at ASC`, lotID)
	if err != nil {
		return []model.ConsumptionEdge{}
	}
	defer rows.Close()
	out := []model.ConsumptionEdge{}
	for rows.Next() {
		var e model.ConsumptionEdge
		var rwk int
		if rows.Scan(&e.ID, &e.TransformID, &e.EdgeType, &e.InputLotID, &e.InputLotNo, &e.OutputLotID, &e.OutputLotNo,
			&e.WorkOrderNo, &e.ProcessStep, &e.Qty, &e.UOM, &rwk, &e.SourceSystem, &e.ExternalID, &e.SourceVersion,
			&e.OccurredAt, &e.OperatorID, &e.OperatorName, &e.Notes, &e.CreatedAt) == nil {
			e.IsRework = rwk == 1
			out = append(out, e)
		}
	}
	return out
}

func (s *Server) queryShipmentsByLot(lotID string, maskCustomer bool) []model.Shipment {
	rows, err := s.db.Query(`
		SELECT sh.id, sh.shipment_no, sh.sales_order_no, sh.customer_name, sh.customer_code, sh.destination, sh.carrier_ref,
		       sh.shipped_at, sh.lot_id, COALESCE(l.lot_no,''), COALESCE(l.item_code,''), COALESCE(l.item_name,''),
		       sh.qty, sh.uom, sh.serial_count, sh.status, sh.source_system, sh.external_id, sh.source_version,
		       sh.created_by, sh.created_by_name, sh.created_at
		FROM shipments sh
		LEFT JOIN lots l ON l.id = sh.lot_id
		WHERE sh.lot_id = ?
		ORDER BY sh.shipped_at DESC`, lotID)
	if err != nil {
		return []model.Shipment{}
	}
	defer rows.Close()
	out := []model.Shipment{}
	for rows.Next() {
		var sh model.Shipment
		if rows.Scan(&sh.ID, &sh.ShipmentNo, &sh.SalesOrderNo, &sh.CustomerName, &sh.CustomerCode, &sh.Destination, &sh.CarrierRef,
			&sh.ShippedAt, &sh.LotID, &sh.LotNo, &sh.ItemCode, &sh.ItemName, &sh.Qty, &sh.UOM, &sh.SerialCount,
			&sh.Status, &sh.SourceSystem, &sh.ExternalID, &sh.SourceVersion, &sh.CreatedBy, &sh.CreatedByName, &sh.CreatedAt) == nil {
			if maskCustomer {
				sh.CustomerName = exporter.MaskName(sh.CustomerName)
			}
			out = append(out, sh)
		}
	}
	return out
}

func (s *Server) handleCreateConsumption(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	var req struct {
		InputLotID    string  `json:"input_lot_id"`
		OutputLotID   string  `json:"output_lot_id"`
		Qty           float64 `json:"qty"`
		WorkOrderNo   string  `json:"work_order_no"`
		ProcessStep   string  `json:"process_step"`
		IsRework      bool    `json:"is_rework"`
		SourceSystem  string  `json:"source_system"`
		ExternalID    string  `json:"external_id"`
		SourceVersion string  `json:"source_version"`
		OccurredAt    string  `json:"occurred_at"`
		Notes         string  `json:"notes"`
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
	if req.Qty <= 0 || strings.TrimSpace(req.InputLotID) == "" || strings.TrimSpace(req.OutputLotID) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "输入批次、输出批次与消耗数量（>0）均为必填")
		return
	}
	if req.SourceSystem == "" {
		req.SourceSystem = "shopfloor"
	}
	if req.SourceVersion == "" {
		req.SourceVersion = "1"
	}

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	inLot, err := s.getLotTx(tx, req.InputLotID)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "输入批次不存在")
		return
	}
	outLot, err := s.getLotTx(tx, req.OutputLotID)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "输出批次不存在")
		return
	}
	if !canAccessLot(u, inLot) || !canAccessLot(u, outLot) {
		writeError(w, http.StatusForbidden, "forbidden", "无权操作指定范围外的批次")
		return
	}
	if inLot.Status == model.LotStatusQuarantined || inLot.Status == model.LotStatusScrapped {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "已隔离或报废批次禁止投入消耗")
		return
	}

	// Cycle guard: non-rework cycle is forbidden; explicit rework edge is permitted!
	if !req.IsRework && hasPathBetween(tx, outLot.ID, inLot.ID) {
		writeError(w, http.StatusUnprocessableEntity, "cycle_not_allowed", fmt.Sprintf("检测到谱系循环 (%s -> %s)，常规消耗禁止成环；若为返工请显式勾选返工标记 (is_rework)", inLot.LotNo, outLot.LotNo))
		return
	}

	// Source dedup check
	payloadCanon, _ := json.Marshal(map[string]any{"in": inLot.ID, "out": outLot.ID, "qty": req.Qty, "is_rework": req.IsRework})
	payloadHash := hashBytes(payloadCanon)
	if strings.TrimSpace(req.ExternalID) != "" {
		var sID, sEntityID, sHash string
		if tx.QueryRow(`SELECT id, entity_id, payload_hash FROM source_records WHERE source_system = ? AND external_id = ? AND source_version = ?`,
			req.SourceSystem, req.ExternalID, req.SourceVersion).Scan(&sID, &sEntityID, &sHash) == nil {
			if sHash == payloadHash {
				writeJSON(w, http.StatusOK, map[string]any{"id": sEntityID, "deduplicated": true})
				return
			}
			writeError(w, http.StatusConflict, "source_conflict", "相同来源版本存在冲突消耗载荷")
			return
		}
	}

	reqU := model.ToUnits(req.Qty, inLot.Precision)
	availU := model.ToUnits(inLot.ClosingQty, inLot.Precision)
	// For rework re-entry where lot already consumed, allow explicit rework linkage only if balance covers or if rework qty <= produced
	if !req.IsRework && reqU > availU {
		writeError(w, http.StatusUnprocessableEntity, "insufficient_balance", fmt.Sprintf("输入批次 %s 可用结存不足（需 %.2f %s，结存 %.2f %s）", inLot.LotNo, req.Qty, inLot.UOM, inLot.ClosingQty, inLot.UOM))
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	occurredAt := normalizeUTC(req.OccurredAt)
	qtyVal := model.FromUnits(reqU, inLot.Precision)

	if reqU <= availU {
		newConsumed := model.FromUnits(model.ToUnits(inLot.ConsumedQty, inLot.Precision)+reqU, inLot.Precision)
		newClosing := model.FromUnits(availU-reqU, inLot.Precision)
		totalIn := model.ToUnits(inLot.OpeningQty, inLot.Precision) + model.ToUnits(inLot.ReceivedQty, inLot.Precision) +
			model.ToUnits(inLot.ProducedQty, inLot.Precision) + model.ToUnits(inLot.ReturnedQty, inLot.Precision)
		newStatus := computeLotStatus(inLot.Status, availU-reqU, totalIn)
		_, err = tx.Exec(`UPDATE lots SET consumed_qty = ?, closing_qty = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ?`,
			newConsumed, newClosing, newStatus, now, inLot.ID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
	}

	edgeID := uuid.NewString()
	edgeType := "consumption"
	rwkFlag := 0
	if req.IsRework {
		edgeType = "rework"
		rwkFlag = 1
	}
	_, err = tx.Exec(`
		INSERT INTO consumptions (id, transform_id, edge_type, input_lot_id, output_lot_id, work_order_no, process_step, qty, uom, is_rework, source_system, external_id, source_version, occurred_at, operator_id, operator_name, notes, created_at)
		VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		edgeID, edgeType, inLot.ID, outLot.ID, strings.TrimSpace(req.WorkOrderNo), strings.TrimSpace(req.ProcessStep),
		qtyVal, inLot.UOM, rwkFlag, req.SourceSystem, strings.TrimSpace(req.ExternalID), req.SourceVersion,
		occurredAt, u.ID, u.Nickname, strings.TrimSpace(req.Notes), now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	if strings.TrimSpace(req.ExternalID) != "" {
		_, _ = tx.Exec(`
			INSERT OR IGNORE INTO source_records (id, source_system, external_id, source_version, priority, entity_type, entity_id, lot_no, payload_hash, payload_json, status, created_at)
			VALUES (?, ?, ?, ?, ?, 'consumption', ?, ?, ?, ?, 'applied', ?)`,
			uuid.NewString(), req.SourceSystem, strings.TrimSpace(req.ExternalID), req.SourceVersion,
			sourcePriority(req.SourceSystem), edgeID, inLot.LotNo, payloadHash, string(payloadCanon), now,
		)
	}

	evType := "lot.consumed"
	if req.IsRework {
		evType = "lot.rework"
	}
	_ = appendEventTx(tx, inLot.ID, evType, "out", -qtyVal, inLot.UOM, "consumption", edgeID, req.IsRework, u, occurredAt,
		fmt.Sprintf("消耗投入至 %s (%s)", outLot.LotNo, req.ProcessStep),
		map[string]any{"closing_qty": inLot.ClosingQty}, map[string]any{"output_lot_no": outLot.LotNo, "qty": qtyVal, "is_rework": req.IsRework}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.consumption.recorded", "consumption", edgeID, map[string]any{"input": inLot.LotNo, "output": outLot.LotNo, "qty": qtyVal, "is_rework": req.IsRework})

	resp := map[string]any{
		"consumption": model.ConsumptionEdge{
			ID: edgeID, EdgeType: edgeType, InputLotID: inLot.ID, InputLotNo: inLot.LotNo,
			OutputLotID: outLot.ID, OutputLotNo: outLot.LotNo, WorkOrderNo: req.WorkOrderNo,
			ProcessStep: req.ProcessStep, Qty: qtyVal, UOM: inLot.UOM, IsRework: req.IsRework,
			OccurredAt: occurredAt, OperatorID: u.ID, OperatorName: u.Nickname, Notes: req.Notes, CreatedAt: now,
		},
	}
	saveIdempotencyTx(tx, idemKey, r.Method, r.URL.Path, u.ID, idemHash, http.StatusCreated, resp)

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleListTransformations(w http.ResponseWriter, _ *http.Request, _ *model.User) {
	rows, err := s.db.Query(`
		SELECT id, transform_no, transform_type, vendor_name, work_order_no, inputs_json, outputs_json,
		       scrap_qty, uom, is_rework, source_system, external_id, source_version, occurred_at, actor_id, actor_name, notes, created_at
		FROM transformations ORDER BY occurred_at DESC, created_at DESC LIMIT 100`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.Transformation{}
	for rows.Next() {
		var tr model.Transformation
		var inJ, outJ string
		var rwk int
		if rows.Scan(&tr.ID, &tr.TransformNo, &tr.TransformType, &tr.VendorName, &tr.WorkOrderNo, &inJ, &outJ,
			&tr.ScrapQty, &tr.UOM, &rwk, &tr.SourceSystem, &tr.ExternalID, &tr.SourceVersion,
			&tr.OccurredAt, &tr.ActorID, &tr.ActorName, &tr.Notes, &tr.CreatedAt) == nil {
			tr.IsRework = rwk == 1
			_ = json.Unmarshal([]byte(inJ), &tr.Inputs)
			_ = json.Unmarshal([]byte(outJ), &tr.Outputs)
			list = append(list, tr)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"transformations": list})
}

func (s *Server) handleCreateTransformation(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTransformOrSnapshot() {
		writeError(w, http.StatusForbidden, "forbidden", "仅工程师、质量负责人或管理员可登记加工转换与合流装配")
		return
	}
	var req struct {
		TransformType string `json:"transform_type"`
		VendorName    string `json:"vendor_name"`
		WorkOrderNo   string `json:"work_order_no"`
		IsRework      bool   `json:"is_rework"`
		ScrapQty      float64 `json:"scrap_qty"`
		SourceSystem  string `json:"source_system"`
		ExternalID    string `json:"external_id"`
		SourceVersion string `json:"source_version"`
		OccurredAt    string `json:"occurred_at"`
		Notes         string `json:"notes"`
		Inputs        []struct {
			LotID string  `json:"lot_id"`
			Qty   float64 `json:"qty"`
		} `json:"inputs"`
		Output struct {
			LotNo        string  `json:"lot_no"`
			LotType      string  `json:"lot_type"`
			ItemCode     string  `json:"item_code"`
			ItemName     string  `json:"item_name"`
			Spec         string  `json:"spec"`
			FactoryName  string  `json:"factory_name"`
			Qty          float64 `json:"qty"`
			UOM          string  `json:"uom"`
			Precision    *int    `json:"precision"`
			SerialPrefix string  `json:"serial_prefix"`
			SerialStart  int     `json:"serial_start"`
			SerialCount  int     `json:"serial_count"`
		} `json:"output"`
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
	if len(req.Inputs) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "合流转换必须至少列明一个输入批次")
		return
	}
	req.Output.LotNo = strings.TrimSpace(req.Output.LotNo)
	if req.Output.LotNo == "" || req.Output.ItemCode == "" || req.Output.ItemName == "" || req.Output.Qty <= 0 || req.Output.UOM == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "输出批次号、物料编码、物料名称、数量（>0）与单位为必填项")
		return
	}
	if req.TransformType == "" {
		req.TransformType = "assembly"
	}
	if req.SourceSystem == "" {
		if req.TransformType == "subcontract" {
			req.SourceSystem = "subcontract"
		} else {
			req.SourceSystem = "shopfloor"
		}
	}
	if req.SourceVersion == "" {
		req.SourceVersion = "1"
	}
	prec := 2
	if req.Output.Precision != nil && *req.Output.Precision >= 0 && *req.Output.Precision <= 4 {
		prec = *req.Output.Precision
	}
	outLotType := req.Output.LotType
	if outLotType == "" {
		switch req.TransformType {
		case "subcontract":
			outLotType = model.LotTypeSubcontract
		case "merge":
			outLotType = model.LotTypeMerged
		case "rework":
			outLotType = model.LotTypeRework
			req.IsRework = true
		default:
			outLotType = model.LotTypeFinished
		}
	}

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	// Validate all inputs
	type resolvedInput struct {
		lot *model.Lot
		qty float64
		u   int64
	}
	inputs := make([]resolvedInput, 0, len(req.Inputs))
	var parentID string
	for _, inp := range req.Inputs {
		if inp.Qty <= 0 {
			writeError(w, http.StatusUnprocessableEntity, "validation_error", "输入数量必须大于 0")
			return
		}
		l, err := s.getLotTx(tx, inp.LotID)
		if err != nil {
			writeError(w, http.StatusNotFound, "not_found", "输入批次不存在: "+inp.LotID)
			return
		}
		if !canAccessLot(u, l) {
			writeError(w, http.StatusForbidden, "forbidden", "无权操作批次: "+l.LotNo)
			return
		}
		if l.Status == model.LotStatusQuarantined || l.Status == model.LotStatusScrapped {
			writeError(w, http.StatusUnprocessableEntity, "invalid_state", "隔离或报废批次不可投入转换: "+l.LotNo)
			return
		}
		reqU := model.ToUnits(inp.Qty, l.Precision)
		availU := model.ToUnits(l.ClosingQty, l.Precision)
		if reqU > availU {
			writeError(w, http.StatusUnprocessableEntity, "insufficient_balance", fmt.Sprintf("输入批次 %s 可用余额不足", l.LotNo))
			return
		}
		if parentID == "" {
			parentID = l.ID
		}
		inputs = append(inputs, resolvedInput{lot: l, qty: model.FromUnits(reqU, l.Precision), u: reqU})
	}

	var dup string
	if tx.QueryRow(`SELECT id FROM lots WHERE lot_no = ?`, req.Output.LotNo).Scan(&dup) == nil {
		writeError(w, http.StatusConflict, "duplicate_lot", "输出批次号已存在: "+req.Output.LotNo)
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	occurredAt := normalizeUTC(req.OccurredAt)
	outQty := model.RoundPrecision(req.Output.Qty, prec)
	outID := uuid.NewString()
	factory := strings.TrimSpace(req.Output.FactoryName)
	if factory == "" {
		factory = inputs[0].lot.FactoryName
	}
	supName := strings.TrimSpace(req.VendorName)
	if supName == "" {
		supName = factory + "生产车间"
	}

	// Deduct each input lot
	trInputs := make([]model.TransformItem, 0, len(inputs))
	for _, ri := range inputs {
		l := ri.lot
		newCons := model.FromUnits(model.ToUnits(l.ConsumedQty, l.Precision)+ri.u, l.Precision)
		newCloseU := model.ToUnits(l.ClosingQty, l.Precision) - ri.u
		newClose := model.FromUnits(newCloseU, l.Precision)
		totalIn := model.ToUnits(l.OpeningQty, l.Precision) + model.ToUnits(l.ReceivedQty, l.Precision) +
			model.ToUnits(l.ProducedQty, l.Precision) + model.ToUnits(l.ReturnedQty, l.Precision)
		newStatus := computeLotStatus(l.Status, newCloseU, totalIn)
		if _, err := tx.Exec(`UPDATE lots SET consumed_qty = ?, closing_qty = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ?`,
			newCons, newClose, newStatus, now, l.ID); err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
		trInputs = append(trInputs, model.TransformItem{LotID: l.ID, LotNo: l.LotNo, Qty: ri.qty, UOM: l.UOM})
	}

	// Create output lot
	_, err = tx.Exec(`
		INSERT INTO lots (
			id, lot_no, scope, lot_type, item_code, item_name, spec, supplier_name, factory_name,
			mfg_date, expiry_date, uom, precision,
			opening_qty, received_qty, produced_qty, returned_qty,
			consumed_qty, shipped_qty, scrapped_qty, closing_qty,
			status, data_quality, incomplete_reason, source_system, external_id, source_version,
			parent_lot_id, quarantine_reason, version, created_by, created_by_name, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 0, 0, ?, 0, 0, 0, 0, ?, 'open', 'complete', '', ?, ?, ?, ?, '', 1, ?, ?, ?, ?)`,
		outID, req.Output.LotNo, factory, outLotType, req.Output.ItemCode, req.Output.ItemName, strings.TrimSpace(req.Output.Spec),
		supName, factory, occurredAt[:10], req.Output.UOM, prec, outQty, outQty,
		req.SourceSystem, strings.TrimSpace(req.ExternalID), req.SourceVersion, parentID, u.ID, u.Nickname, occurredAt, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	trID := uuid.NewString()
	trNo := "TR-" + time.Now().UTC().Format("060102") + "-" + strings.ToUpper(trID[:4])
	trOutputs := []model.TransformItem{{LotID: outID, LotNo: req.Output.LotNo, Qty: outQty, UOM: req.Output.UOM}}
	inJ, _ := json.Marshal(trInputs)
	outJ, _ := json.Marshal(trOutputs)
	rwkFlag := 0
	if req.IsRework {
		rwkFlag = 1
	}

	_, err = tx.Exec(`
		INSERT INTO transformations (id, transform_no, transform_type, vendor_name, work_order_no, inputs_json, outputs_json, scrap_qty, uom, is_rework, source_system, external_id, source_version, occurred_at, actor_id, actor_name, notes, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		trID, trNo, req.TransformType, strings.TrimSpace(req.VendorName), strings.TrimSpace(req.WorkOrderNo),
		string(inJ), string(outJ), req.ScrapQty, req.Output.UOM, rwkFlag,
		req.SourceSystem, strings.TrimSpace(req.ExternalID), req.SourceVersion, occurredAt, u.ID, u.Nickname, strings.TrimSpace(req.Notes), now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	// Create directed edges from every input lot to the output lot
	for _, ri := range inputs {
		_, err = tx.Exec(`
			INSERT INTO consumptions (id, transform_id, edge_type, input_lot_id, output_lot_id, work_order_no, process_step, qty, uom, is_rework, source_system, external_id, source_version, occurred_at, operator_id, operator_name, notes, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			uuid.NewString(), trID, req.TransformType, ri.lot.ID, outID, strings.TrimSpace(req.WorkOrderNo),
			req.TransformType, ri.qty, ri.lot.UOM, rwkFlag, req.SourceSystem, strings.TrimSpace(req.ExternalID), req.SourceVersion,
			occurredAt, u.ID, u.Nickname, strings.TrimSpace(req.Notes), now,
		)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
		_ = appendEventTx(tx, ri.lot.ID, "lot.transformed", "out", -ri.qty, ri.lot.UOM, "transformation", trID, req.IsRework, u, occurredAt,
			fmt.Sprintf("转换 %s 投入产出 %s", trNo, req.Output.LotNo), nil, map[string]any{"output_lot_no": req.Output.LotNo, "qty": ri.qty}, r.Header.Get("X-Request-Id"))
	}

	// Optional auto-generated serial numbers
	serialsCreated := 0
	if req.Output.SerialPrefix != "" && req.Output.SerialCount > 0 && req.Output.SerialCount <= 500 {
		start := req.Output.SerialStart
		if start <= 0 {
			start = 1
		}
		for i := 0; i < req.Output.SerialCount; i++ {
			sn := fmt.Sprintf("%s%06d", strings.TrimSpace(req.Output.SerialPrefix), start+i)
			_, err := tx.Exec(`
				INSERT OR IGNORE INTO serials (id, serial_no, lot_id, pack_unit_id, shipment_id, status, missing_flag, notes, created_at, updated_at)
				VALUES (?, ?, ?, '', '', 'active', 0, '', ?, ?)`,
				uuid.NewString(), sn, outID, occurredAt, now,
			)
			if err == nil {
				serialsCreated++
			}
		}
	}

	_ = appendEventTx(tx, outID, "lot.created", "in", outQty, req.Output.UOM, "transformation", trID, req.IsRework, u, occurredAt,
		fmt.Sprintf("转换 %s 产出批次 %s", trNo, req.Output.LotNo), nil, map[string]any{"produced_qty": outQty, "serials_created": serialsCreated}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.transformation.recorded", "transformation", trID, map[string]any{"transform_no": trNo, "output_lot": req.Output.LotNo})

	outLot, _ := s.getLotTx(tx, outID)
	resp := map[string]any{
		"transform_no":    trNo,
		"output_lot":      outLot,
		"inputs":          trInputs,
		"serials_created": serialsCreated,
	}
	saveIdempotencyTx(tx, idemKey, r.Method, r.URL.Path, u.ID, idemHash, http.StatusCreated, resp)

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleListSerials(w http.ResponseWriter, r *http.Request, _ *model.User) {
	q := r.URL.Query()
	where := []string{"1=1"}
	args := []any{}
	if v := strings.TrimSpace(q.Get("serial_no")); v != "" {
		where = append(where, "s.serial_no LIKE ?")
		args = append(args, "%"+v+"%")
	}
	if v := strings.TrimSpace(q.Get("lot_id")); v != "" {
		where = append(where, "(s.lot_id = ? OR l.lot_no = ?)")
		args = append(args, v, v)
	}
	if v := strings.TrimSpace(q.Get("status")); v != "" && v != "all" {
		where = append(where, "s.status = ?")
		args = append(args, v)
	}
	if q.Get("missing_only") == "1" || q.Get("missing_only") == "true" {
		where = append(where, "s.missing_flag = 1")
	}

	page, pageSize := parsePageParams(r, 80)
	offset := (page - 1) * pageSize
	whereSQL := strings.Join(where, " AND ")
	var total int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM serials s LEFT JOIN lots l ON l.id = s.lot_id WHERE `+whereSQL, args...).Scan(&total)

	qArgs := append(append([]any{}, args...), pageSize, offset)
	rows, err := s.db.Query(`
		SELECT s.id, s.serial_no, s.lot_id, COALESCE(l.lot_no,''), s.pack_unit_id, COALESCE(p.pack_no,''),
		       s.shipment_id, COALESCE(sh.shipment_no,''), s.status, s.missing_flag, s.notes, s.created_at, s.updated_at
		FROM serials s
		LEFT JOIN lots l ON l.id = s.lot_id
		LEFT JOIN pack_units p ON p.id = s.pack_unit_id
		LEFT JOIN shipments sh ON sh.id = s.shipment_id
		WHERE `+whereSQL+`
		ORDER BY s.serial_no ASC LIMIT ? OFFSET ?`, qArgs...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()

	list := []model.Serial{}
	for rows.Next() {
		var sr model.Serial
		var miss int
		if rows.Scan(&sr.ID, &sr.SerialNo, &sr.LotID, &sr.LotNo, &sr.PackUnitID, &sr.PackNo,
			&sr.ShipmentID, &sr.ShipmentNo, &sr.Status, &miss, &sr.Notes, &sr.CreatedAt, &sr.UpdatedAt) == nil {
			sr.Missing = miss == 1
			list = append(list, sr)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"serials": list, "total": total, "page": page, "page_size": pageSize})
}

func (s *Server) handleBindSerials(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	var req struct {
		LotID       string   `json:"lot_id"`
		PackNo      string   `json:"pack_no"`
		PackType    string   `json:"pack_type"`
		SerialNos   []string `json:"serial_nos"`
		MarkMissing bool     `json:"mark_missing"`
		Notes       string   `json:"notes"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if len(req.SerialNos) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "请提供至少一个序列号")
		return
	}
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	lot, err := s.getLotTx(tx, req.LotID)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "批次不存在")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)

	var packID string
	if strings.TrimSpace(req.PackNo) != "" {
		if tx.QueryRow(`SELECT id FROM pack_units WHERE pack_no = ?`, strings.TrimSpace(req.PackNo)).Scan(&packID) != nil {
			packID = uuid.NewString()
			pType := req.PackType
			if pType == "" {
				pType = "carton"
			}
			_, _ = tx.Exec(`INSERT INTO pack_units (id, pack_no, pack_type, lot_id, serial_count, expected_count, missing_count, status, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, 0, 'sealed', ?, ?)`,
				packID, strings.TrimSpace(req.PackNo), pType, lot.ID, len(req.SerialNos), now, now)
		}
	}

	bound := 0
	for _, rawSN := range req.SerialNos {
		sn := strings.TrimSpace(rawSN)
		if sn == "" {
			continue
		}
		status := "packed"
		missFlag := 0
		if req.MarkMissing {
			status = "missing_review"
			missFlag = 1
		}
		var existingID string
		if tx.QueryRow(`SELECT id FROM serials WHERE serial_no = ?`, sn).Scan(&existingID) == nil {
			_, _ = tx.Exec(`UPDATE serials SET pack_unit_id = ?, status = ?, missing_flag = ?, notes = ?, updated_at = ? WHERE id = ?`,
				packID, status, missFlag, strings.TrimSpace(req.Notes), now, existingID)
		} else {
			_, _ = tx.Exec(`INSERT INTO serials (id, serial_no, lot_id, pack_unit_id, shipment_id, status, missing_flag, notes, created_at, updated_at) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?)`,
				uuid.NewString(), sn, lot.ID, packID, status, missFlag, strings.TrimSpace(req.Notes), now, now)
		}
		bound++
	}

	if packID != "" {
		_, _ = tx.Exec(`UPDATE pack_units SET serial_count = (SELECT COUNT(*) FROM serials WHERE pack_unit_id = ?), missing_count = (SELECT COALESCE(SUM(missing_flag),0) FROM serials WHERE pack_unit_id = ?), updated_at = ? WHERE id = ?`,
			packID, packID, now, packID)
	}

	evType := "serial.bound"
	if req.MarkMissing {
		evType = "serial.missing_flagged"
	}
	_ = appendEventTx(tx, lot.ID, evType, "neutral", 0, lot.UOM, "lot", lot.ID, false, u, now,
		fmt.Sprintf("处理 %d 个序列号（包装 %s）", bound, req.PackNo), nil, map[string]any{"count": bound, "missing": req.MarkMissing}, r.Header.Get("X-Request-Id"))

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bound": bound, "pack_unit_id": packID})
}

func (s *Server) handleListShipments(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	where := []string{"1=1"}
	args := []any{}
	if v := strings.TrimSpace(q.Get("lot_id")); v != "" {
		where = append(where, "(sh.lot_id = ? OR l.lot_no = ?)")
		args = append(args, v, v)
	}
	if v := strings.TrimSpace(q.Get("customer")); v != "" {
		where = append(where, "sh.customer_name LIKE ?")
		args = append(args, "%"+v+"%")
	}
	if v := strings.TrimSpace(q.Get("as_of")); v != "" {
		where = append(where, "sh.shipped_at <= ?")
		args = append(args, normalizeUTC(v))
	}
	rows, err := s.db.Query(`
		SELECT sh.id, sh.shipment_no, sh.sales_order_no, sh.customer_name, sh.customer_code, sh.destination, sh.carrier_ref,
		       sh.shipped_at, sh.lot_id, COALESCE(l.lot_no,''), COALESCE(l.item_code,''), COALESCE(l.item_name,''),
		       sh.qty, sh.uom, sh.serial_count, sh.status, sh.source_system, sh.external_id, sh.source_version,
		       sh.created_by, sh.created_by_name, sh.created_at
		FROM shipments sh
		LEFT JOIN lots l ON l.id = sh.lot_id
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY sh.shipped_at DESC LIMIT 200`, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.Shipment{}
	mask := u.IsSupplierOnly()
	for rows.Next() {
		var sh model.Shipment
		if rows.Scan(&sh.ID, &sh.ShipmentNo, &sh.SalesOrderNo, &sh.CustomerName, &sh.CustomerCode, &sh.Destination, &sh.CarrierRef,
			&sh.ShippedAt, &sh.LotID, &sh.LotNo, &sh.ItemCode, &sh.ItemName, &sh.Qty, &sh.UOM, &sh.SerialCount,
			&sh.Status, &sh.SourceSystem, &sh.ExternalID, &sh.SourceVersion, &sh.CreatedBy, &sh.CreatedByName, &sh.CreatedAt) == nil {
			if mask {
				sh.CustomerName = exporter.MaskName(sh.CustomerName)
			}
			list = append(list, sh)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"shipments": list})
}

func (s *Server) handleLinkShipment(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	var req struct {
		ShipmentNo    string   `json:"shipment_no"`
		SalesOrderNo  string   `json:"sales_order_no"`
		CustomerName  string   `json:"customer_name"`
		CustomerCode  string   `json:"customer_code"`
		Destination   string   `json:"destination"`
		CarrierRef    string   `json:"carrier_ref"`
		LotID         string   `json:"lot_id"`
		Qty           float64  `json:"qty"`
		SerialNos     []string `json:"serial_nos"`
		ShippedAt     string   `json:"shipped_at"`
		SourceSystem  string   `json:"source_system"`
		ExternalID    string   `json:"external_id"`
		SourceVersion string   `json:"source_version"`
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
	req.ShipmentNo = strings.TrimSpace(req.ShipmentNo)
	req.SalesOrderNo = strings.TrimSpace(req.SalesOrderNo)
	req.CustomerName = strings.TrimSpace(req.CustomerName)
	if req.ShipmentNo == "" || req.SalesOrderNo == "" || req.CustomerName == "" || req.LotID == "" || req.Qty <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "出货单号、销售订单号、客户名称、批次与出货数量（>0）为必填项")
		return
	}
	if req.SourceSystem == "" {
		req.SourceSystem = "inventory"
	}
	if req.SourceVersion == "" {
		req.SourceVersion = "1"
	}

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	lot, err := s.getLotTx(tx, req.LotID)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "出货批次不存在")
		return
	}
	if !canAccessLot(u, lot) {
		writeError(w, http.StatusForbidden, "forbidden", "无权操作该批次")
		return
	}
	if lot.Status == model.LotStatusQuarantined || lot.Status == model.LotStatusScrapped {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "已隔离或报废批次禁止出货")
		return
	}

	shipU := model.ToUnits(req.Qty, lot.Precision)
	availU := model.ToUnits(lot.ClosingQty, lot.Precision)
	if shipU > availU {
		writeError(w, http.StatusUnprocessableEntity, "insufficient_balance", fmt.Sprintf("出货数量 (%.2f %s) 超过批次可用结存 (%.2f %s)", req.Qty, lot.UOM, lot.ClosingQty, lot.UOM))
		return
	}

	var dup string
	if tx.QueryRow(`SELECT id FROM shipments WHERE shipment_no = ?`, req.ShipmentNo).Scan(&dup) == nil {
		writeError(w, http.StatusConflict, "duplicate_shipment", "出货单号已存在: "+req.ShipmentNo)
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	shippedAt := normalizeUTC(req.ShippedAt)
	qtyVal := model.FromUnits(shipU, lot.Precision)
	newShipped := model.FromUnits(model.ToUnits(lot.ShippedQty, lot.Precision)+shipU, lot.Precision)
	newClosing := model.FromUnits(availU-shipU, lot.Precision)
	totalIn := model.ToUnits(lot.OpeningQty, lot.Precision) + model.ToUnits(lot.ReceivedQty, lot.Precision) +
		model.ToUnits(lot.ProducedQty, lot.Precision) + model.ToUnits(lot.ReturnedQty, lot.Precision)
	newStatus := computeLotStatus(lot.Status, availU-shipU, totalIn)

	_, err = tx.Exec(`UPDATE lots SET shipped_qty = ?, closing_qty = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ?`,
		newShipped, newClosing, newStatus, now, lot.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	shipID := uuid.NewString()
	_, err = tx.Exec(`
		INSERT INTO shipments (id, shipment_no, sales_order_no, customer_name, customer_code, destination, carrier_ref, shipped_at, lot_id, qty, uom, serial_count, status, source_system, external_id, source_version, created_by, created_by_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'shipped', ?, ?, ?, ?, ?, ?)`,
		shipID, req.ShipmentNo, req.SalesOrderNo, req.CustomerName, strings.TrimSpace(req.CustomerCode),
		strings.TrimSpace(req.Destination), strings.TrimSpace(req.CarrierRef), shippedAt, lot.ID,
		qtyVal, lot.UOM, len(req.SerialNos), req.SourceSystem, strings.TrimSpace(req.ExternalID), req.SourceVersion,
		u.ID, u.Nickname, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	for _, rawSN := range req.SerialNos {
		sn := strings.TrimSpace(rawSN)
		if sn == "" {
			continue
		}
		_, _ = tx.Exec(`UPDATE serials SET shipment_id = ?, status = 'shipped', missing_flag = 0, updated_at = ? WHERE serial_no = ? AND lot_id = ?`,
			shipID, now, sn, lot.ID)
	}

	_ = appendEventTx(tx, lot.ID, "lot.shipped", "out", -qtyVal, lot.UOM, "shipment", shipID, false, u, shippedAt,
		fmt.Sprintf("关联出货 %s (订单 %s / 客户 %s)", req.ShipmentNo, req.SalesOrderNo, req.CustomerName),
		map[string]any{"closing_qty": lot.ClosingQty}, map[string]any{"shipped_qty": newShipped, "closing_qty": newClosing}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.shipment.linked", "shipment", shipID, map[string]any{"shipment_no": req.ShipmentNo, "lot_no": lot.LotNo, "qty": qtyVal})

	updatedLot, _ := s.getLotTx(tx, lot.ID)
	resp := map[string]any{
		"shipment": model.Shipment{
			ID: shipID, ShipmentNo: req.ShipmentNo, SalesOrderNo: req.SalesOrderNo, CustomerName: req.CustomerName,
			CustomerCode: req.CustomerCode, Destination: req.Destination, CarrierRef: req.CarrierRef,
			ShippedAt: shippedAt, LotID: lot.ID, LotNo: lot.LotNo, Qty: qtyVal, UOM: lot.UOM,
			SerialCount: len(req.SerialNos), Status: "shipped", CreatedBy: u.ID, CreatedByName: u.Nickname, CreatedAt: now,
		},
		"lot": updatedLot,
	}
	saveIdempotencyTx(tx, idemKey, r.Method, r.URL.Path, u.ID, idemHash, http.StatusCreated, resp)

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}
