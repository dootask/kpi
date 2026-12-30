package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/trace/internal/exporter"
	"github.com/dootask/trace/internal/model"
	"github.com/google/uuid"
)

func (s *Server) resolveLotOrSerial(idOrNoOrSerial string) (*model.Lot, string, error) {
	q := strings.TrimSpace(idOrNoOrSerial)
	if lot, err := s.getLotByIDOrNo(q); err == nil {
		return lot, "", nil
	}
	var lotID, sn string
	if err := s.db.QueryRow(`SELECT lot_id, serial_no FROM serials WHERE serial_no = ? LIMIT 1`, q).Scan(&lotID, &sn); err == nil {
		lot, err := s.getLotByIDOrNo(lotID)
		if err == nil {
			return lot, sn, nil
		}
	}
	return nil, "", fmt.Errorf("not found")
}

func (s *Server) lotToTraceNode(l *model.Lot, depth int) model.TraceNode {
	var serCnt, missCnt int
	_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(missing_flag),0) FROM serials WHERE lot_id = ?`, l.ID).Scan(&serCnt, &missCnt)
	return model.TraceNode{
		LotID:            l.ID,
		LotNo:            l.LotNo,
		LotType:          l.LotType,
		ItemCode:         l.ItemCode,
		ItemName:         l.ItemName,
		SupplierName:     l.SupplierName,
		FactoryName:      l.FactoryName,
		Status:           l.Status,
		UOM:              l.UOM,
		ClosingQty:       l.ClosingQty,
		ShippedQty:       l.ShippedQty,
		ProducedQty:      l.ProducedQty,
		ReceivedQty:      l.ReceivedQty,
		Depth:            depth,
		DataQuality:      l.DataQuality,
		IncompleteReason: l.IncompleteReason,
		SourceSystem:     l.SourceSystem,
		SerialCount:      serCnt,
		MissingSerials:   missCnt,
	}
}

// computeTrace executes a rework-safe, depth-bounded, time-bounded (occurred_at <= as_of), scope-filtered BFS traversal.
func (s *Server) computeTrace(u *model.User, root *model.Lot, matchedSerial, direction, asOf string, maxDepth, page, pageSize int, maskCustomers bool) (*model.TraceResult, map[string][]string) {
	if maxDepth <= 0 {
		maxDepth = 10
	}
	if maxDepth > 20 {
		maxDepth = 20
	}
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 {
		pageSize = 100
	}
	if pageSize > 500 {
		pageSize = 500
	}
	asOfUTC := normalizeUTC(asOf)
	computedAt := time.Now().UTC().Format(time.RFC3339)

	type qItem struct {
		lotID string
		depth int
	}

	rootNode := s.lotToTraceNode(root, 0)
	visited := map[string]int{root.ID: 0}
	allNodes := []model.TraceNode{rootNode}
	allEdges := []model.ConsumptionEdge{}
	seenEdge := map[string]bool{}
	pathMap := map[string][]string{root.ID: {root.LotNo}}

	queue := []qItem{{lotID: root.ID, depth: 0}}
	depthTruncated := false
	reworkCycles := 0

	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]

		var edgeQuery string
		if direction == "upstream" {
			edgeQuery = `
				SELECT c.id, c.transform_id, c.edge_type, c.input_lot_id, COALESCE(li.lot_no,''), c.output_lot_id, COALESCE(lo.lot_no,''),
				       c.work_order_no, c.process_step, c.qty, c.uom, c.is_rework, c.source_system, c.external_id, c.source_version,
				       c.occurred_at, c.operator_id, c.operator_name, c.notes, c.created_at
				FROM consumptions c
				LEFT JOIN lots li ON li.id = c.input_lot_id
				LEFT JOIN lots lo ON lo.id = c.output_lot_id
				WHERE c.output_lot_id = ? AND c.occurred_at <= ?
				ORDER BY c.occurred_at ASC`
		} else {
			edgeQuery = `
				SELECT c.id, c.transform_id, c.edge_type, c.input_lot_id, COALESCE(li.lot_no,''), c.output_lot_id, COALESCE(lo.lot_no,''),
				       c.work_order_no, c.process_step, c.qty, c.uom, c.is_rework, c.source_system, c.external_id, c.source_version,
				       c.occurred_at, c.operator_id, c.operator_name, c.notes, c.created_at
				FROM consumptions c
				LEFT JOIN lots li ON li.id = c.input_lot_id
				LEFT JOIN lots lo ON lo.id = c.output_lot_id
				WHERE c.input_lot_id = ? AND c.occurred_at <= ?
				ORDER BY c.occurred_at ASC`
		}

		rows, err := s.db.Query(edgeQuery, cur.lotID, asOfUTC)
		if err != nil {
			continue
		}
		var edges []model.ConsumptionEdge
		for rows.Next() {
			var e model.ConsumptionEdge
			var rwk int
			if rows.Scan(&e.ID, &e.TransformID, &e.EdgeType, &e.InputLotID, &e.InputLotNo, &e.OutputLotID, &e.OutputLotNo,
				&e.WorkOrderNo, &e.ProcessStep, &e.Qty, &e.UOM, &rwk, &e.SourceSystem, &e.ExternalID, &e.SourceVersion,
				&e.OccurredAt, &e.OperatorID, &e.OperatorName, &e.Notes, &e.CreatedAt) == nil {
				e.IsRework = rwk == 1
				edges = append(edges, e)
			}
		}
		rows.Close()

		for _, e := range edges {
			nextLotID := e.OutputLotID
			if direction == "upstream" {
				nextLotID = e.InputLotID
			}

			// Rework cycle or already-visited node detection: record edge cleanly and NEVER loop infinitely!
			if _, already := visited[nextLotID]; already {
				if e.IsRework {
					e.CycleDetected = true
					reworkCycles++
				}
				if !seenEdge[e.ID] {
					seenEdge[e.ID] = true
					allEdges = append(allEdges, e)
				}
				continue
			}

			if cur.depth >= maxDepth {
				depthTruncated = true
				continue
			}

			nextLot, err := s.getLotByIDOrNo(nextLotID)
			if err != nil || !canAccessLot(u, nextLot) {
				continue
			}

			if !seenEdge[e.ID] {
				seenEdge[e.ID] = true
				allEdges = append(allEdges, e)
			}

			nextDepth := cur.depth + 1
			visited[nextLotID] = nextDepth
			node := s.lotToTraceNode(nextLot, nextDepth)
			allNodes = append(allNodes, node)

			parentPath := pathMap[cur.lotID]
			newPath := make([]string, len(parentPath)+1)
			copy(newPath, parentPath)
			newPath[len(parentPath)] = nextLot.LotNo
			pathMap[nextLotID] = newPath

			queue = append(queue, qItem{lotID: nextLotID, depth: nextDepth})
		}
	}

	// Collect shipments, suppliers, customers, data sources, warnings strictly within as_of!
	lotIDs := make([]string, 0, len(allNodes))
	sourceSet := map[string]bool{}
	supplierSet := map[string]bool{}
	customerSet := map[string]bool{}
	warnings := []model.IncompleteWarning{}
	var totalWIP, totalFG, totalShipped float64

	for i := range allNodes {
		n := &allNodes[i]
		lotIDs = append(lotIDs, n.LotID)
		if n.SourceSystem != "" {
			sourceSet[n.SourceSystem] = true
		}
		if n.SupplierName != "" && (n.LotType == model.LotTypeIncoming || n.LotType == model.LotTypeSubcontract) {
			supplierSet[n.SupplierName] = true
		}
		if n.DataQuality == model.DataQualityIncomplete {
			msg := n.IncompleteReason
			if msg == "" {
				msg = "批次缺少上游来源凭证，数据不完整"
			}
			warnings = append(warnings, model.IncompleteWarning{
				Severity: "warning", Code: "incomplete_lot", LotID: n.LotID, LotNo: n.LotNo, Message: msg,
			})
		} else if n.DataQuality == model.DataQualityConflict {
			msg := n.IncompleteReason
			if msg == "" {
				msg = "批次存在待裁决的来源冲突记录"
			}
			warnings = append(warnings, model.IncompleteWarning{
				Severity: "warning", Code: "source_conflict", LotID: n.LotID, LotNo: n.LotNo, Message: msg,
			})
		}
		if n.MissingSerials > 0 {
			warnings = append(warnings, model.IncompleteWarning{
				Severity: "warning", Code: "missing_serial", LotID: n.LotID, LotNo: n.LotNo,
				Message: fmt.Sprintf("批次 %s 存在 %d 个缺失包装/出货绑定的序列号，待核查", n.LotNo, n.MissingSerials),
			})
		}
		if n.LotType == model.LotTypeWIP || n.LotType == model.LotTypeSubcontract {
			totalWIP += n.ClosingQty
		}
	}

	if depthTruncated {
		warnings = append(warnings, model.IncompleteWarning{
			Severity: "warning", Code: "depth_truncated",
			Message: fmt.Sprintf("谱系层级超过当前最大深度上限 (%d)，部分深层节点已被截断", maxDepth),
		})
	}

	// Shipments filtered by shipped_at <= asOfUTC for point-in-time accuracy!
	shipments := []model.Shipment{}
	shippedByLot := map[string]float64{}
	if len(lotIDs) > 0 {
		placeholders := make([]string, len(lotIDs))
		qArgs := make([]any, 0, len(lotIDs)+1)
		for i, id := range lotIDs {
			placeholders[i] = "?"
			qArgs = append(qArgs, id)
		}
		qArgs = append(qArgs, asOfUTC)
		rows, err := s.db.Query(`
			SELECT sh.id, sh.shipment_no, sh.sales_order_no, sh.customer_name, sh.customer_code, sh.destination, sh.carrier_ref,
			       sh.shipped_at, sh.lot_id, COALESCE(l.lot_no,''), COALESCE(l.item_code,''), COALESCE(l.item_name,''),
			       sh.qty, sh.uom, sh.serial_count, sh.status, sh.source_system, sh.external_id, sh.source_version,
			       sh.created_by, sh.created_by_name, sh.created_at
			FROM shipments sh
			LEFT JOIN lots l ON l.id = sh.lot_id
			WHERE sh.lot_id IN (`+strings.Join(placeholders, ",")+`) AND sh.shipped_at <= ?
			ORDER BY sh.shipped_at ASC`, qArgs...)
		if err == nil {
			for rows.Next() {
				var sh model.Shipment
				if rows.Scan(&sh.ID, &sh.ShipmentNo, &sh.SalesOrderNo, &sh.CustomerName, &sh.CustomerCode, &sh.Destination, &sh.CarrierRef,
					&sh.ShippedAt, &sh.LotID, &sh.LotNo, &sh.ItemCode, &sh.ItemName, &sh.Qty, &sh.UOM, &sh.SerialCount,
					&sh.Status, &sh.SourceSystem, &sh.ExternalID, &sh.SourceVersion, &sh.CreatedBy, &sh.CreatedByName, &sh.CreatedAt) == nil {
					if sh.SourceSystem != "" {
						sourceSet[sh.SourceSystem] = true
					}
					if maskCustomers {
						sh.CustomerName = exporter.MaskName(sh.CustomerName)
					}
					if sh.CustomerName != "" {
						customerSet[sh.CustomerName] = true
					}
					totalShipped += sh.Qty
					shippedByLot[sh.LotID] += sh.Qty
					shipments = append(shipments, sh)
				}
			}
			rows.Close()
			for i := range shipments {
				var minSN, maxSN string
				if s.db.QueryRow(`SELECT COALESCE(MIN(serial_no),''), COALESCE(MAX(serial_no),'') FROM serials WHERE shipment_id = ?`, shipments[i].ID).Scan(&minSN, &maxSN) == nil && minSN != "" {
					if minSN == maxSN {
						shipments[i].SerialSample = []string{minSN}
					} else {
						shipments[i].SerialSample = []string{minSN, maxSN}
					}
				}
			}
		}
	}

	// Adjust node shipped_qty & FG closing_qty as of asOfUTC
	for i := range allNodes {
		n := &allNodes[i]
		if n.LotType == model.LotTypeFinished {
			asOfShipped := shippedByLot[n.LotID]
			n.ShippedQty = asOfShipped
			if n.ProducedQty >= asOfShipped {
				n.ClosingQty = n.ProducedQty - asOfShipped
			}
			totalFG += n.ClosingQty
		}
	}

	suppliers := make([]string, 0, len(supplierSet))
	for k := range supplierSet {
		suppliers = append(suppliers, k)
	}
	slices.Sort(suppliers)
	customers := make([]string, 0, len(customerSet))
	for k := range customerSet {
		customers = append(customers, k)
	}
	slices.Sort(customers)
	sources := make([]string, 0, len(sourceSet))
	for k := range sourceSet {
		sources = append(sources, k)
	}
	slices.Sort(sources)

	// Paginate nodes for large graphs
	totalNodes := len(allNodes)
	start := (page - 1) * pageSize
	if start > totalNodes {
		start = totalNodes
	}
	end := start + pageSize
	if end > totalNodes {
		end = totalNodes
	}
	pagedNodes := allNodes[start:end]

	res := &model.TraceResult{
		RootLot:            rootNode,
		MatchedSerial:      matchedSerial,
		Direction:          direction,
		AsOf:               asOfUTC,
		ComputedAt:         computedAt,
		MaxDepth:           maxDepth,
		DepthTruncated:     depthTruncated,
		ReworkCyclesFound:  reworkCycles,
		Page:               page,
		PageSize:           pageSize,
		TotalNodes:         totalNodes,
		Nodes:              pagedNodes,
		Edges:              allEdges,
		Shipments:          shipments,
		TotalShippedQty:    totalShipped,
		TotalShippedOrders: len(shipments),
		TotalWIPQty:        totalWIP,
		TotalFinishedQty:   totalFG,
		Suppliers:          suppliers,
		Customers:          customers,
		DataSources:        sources,
		IncompleteWarnings: warnings,
	}
	return res, pathMap
}

func (s *Server) handleTraceDispatch(w http.ResponseWriter, r *http.Request, u *model.User) {
	seg1 := r.PathValue("seg1")
	seg2 := r.PathValue("seg2")
	if seg1 == "snapshots" {
		s.handleGetSnapshotByID(w, r, u, seg2)
		return
	}
	if seg2 == "upstream" {
		s.handleTraceCommon(w, r, u, seg1, "upstream")
		return
	}
	if seg2 == "downstream" {
		s.handleTraceCommon(w, r, u, seg1, "downstream")
		return
	}
	writeError(w, http.StatusNotFound, "not_found", "API endpoint not found")
}

func (s *Server) handleTraceCommon(w http.ResponseWriter, r *http.Request, u *model.User, lotIDParam, direction string) {
	lot, matchedSN, err := s.resolveLotOrSerial(lotIDParam)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "未找到对应的批次号或序列号")
		return
	}
	if !canAccessLot(u, lot) {
		writeError(w, http.StatusForbidden, "forbidden", "无权追溯该范围外的批次")
		return
	}
	q := r.URL.Query()
	asOf := q.Get("as_of")
	maxDepth, _ := strconv.Atoi(q.Get("max_depth"))
	page, pageSize := parsePageParams(r, 100)
	mask := u.IsSupplierOnly() || q.Get("masked") == "1" || q.Get("masked") == "true"

	res, _ := s.computeTrace(u, lot, matchedSN, direction, asOf, maxDepth, page, pageSize, mask)
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListSnapshots(w http.ResponseWriter, r *http.Request, _ *model.User) {
	lotFilter := strings.TrimSpace(r.URL.Query().Get("root_lot_id"))
	where := "1=1"
	args := []any{}
	if lotFilter != "" {
		where = "(root_lot_id = ? OR root_lot_no = ?)"
		args = append(args, lotFilter, lotFilter)
	}
	rows, err := s.db.Query(`
		SELECT id, snapshot_no, root_lot_id, root_lot_no, direction, as_of, max_depth, computed_at,
		       node_count, edge_count, shipped_units, affected_customers,
		       incomplete_warnings_json, data_sources_json, sha256, created_by, created_by_name, created_at
		FROM trace_snapshots WHERE `+where+` ORDER BY created_at DESC LIMIT 100`, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()

	list := []model.TraceSnapshot{}
	for rows.Next() {
		var sn model.TraceSnapshot
		var warnJ, srcJ string
		if rows.Scan(&sn.ID, &sn.SnapshotNo, &sn.RootLotID, &sn.RootLotNo, &sn.Direction, &sn.AsOf, &sn.MaxDepth, &sn.ComputedAt,
			&sn.NodeCount, &sn.EdgeCount, &sn.ShippedUnits, &sn.AffectedCustomers,
			&warnJ, &srcJ, &sn.SHA256, &sn.CreatedBy, &sn.CreatedByName, &sn.CreatedAt) == nil {
			_ = json.Unmarshal([]byte(warnJ), &sn.IncompleteWarnings)
			_ = json.Unmarshal([]byte(srcJ), &sn.DataSources)
			if sn.IncompleteWarnings == nil {
				sn.IncompleteWarnings = []model.IncompleteWarning{}
			}
			if sn.DataSources == nil {
				sn.DataSources = []string{}
			}
			list = append(list, sn)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"snapshots": list})
}

func (s *Server) handleCreateSnapshot(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	var req struct {
		RootLotID string `json:"root_lot_id"`
		Direction string `json:"direction"`
		AsOf      string `json:"as_of"`
		MaxDepth  int    `json:"max_depth"`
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
	lot, matchedSN, err := s.resolveLotOrSerial(req.RootLotID)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "目标批次或序列号不存在")
		return
	}
	if !canAccessLot(u, lot) {
		writeError(w, http.StatusForbidden, "forbidden", "无权为该批次创建快照")
		return
	}
	dir := strings.ToLower(strings.TrimSpace(req.Direction))
	if dir != "upstream" && dir != "downstream" {
		dir = "downstream"
	}
	if req.MaxDepth <= 0 {
		req.MaxDepth = 10
	}

	res, _ := s.computeTrace(u, lot, matchedSN, dir, req.AsOf, req.MaxDepth, 1, 500, u.IsSupplierOnly())
	resJSON, _ := json.Marshal(res)
	warnJSON, _ := json.Marshal(res.IncompleteWarnings)
	srcJSON, _ := json.Marshal(res.DataSources)
	digest := hashBytes(resJSON)

	snapID := uuid.NewString()
	now := time.Now().UTC().Format(time.RFC3339)
	snapNo := "SNP-" + time.Now().UTC().Format("060102") + "-" + strings.ToUpper(snapID[:4])

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`
		INSERT INTO trace_snapshots (
			id, snapshot_no, root_lot_id, root_lot_no, direction, as_of, max_depth, computed_at,
			node_count, edge_count, shipped_units, affected_customers,
			incomplete_warnings_json, data_sources_json, result_json, sha256,
			created_by, created_by_name, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		snapID, snapNo, lot.ID, lot.LotNo, dir, res.AsOf, res.MaxDepth, res.ComputedAt,
		res.TotalNodes, len(res.Edges), res.TotalShippedQty, len(res.Customers),
		string(warnJSON), string(srcJSON), string(resJSON), digest,
		u.ID, u.Nickname, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_ = appendEventTx(tx, lot.ID, "snapshot.created", "neutral", 0, lot.UOM, "snapshot", snapID, false, u, now,
		fmt.Sprintf("冻结截至 %s 的 %s 谱系快照 %s", res.AsOf, dir, snapNo), nil, map[string]any{"snapshot_no": snapNo, "sha256": digest}, r.Header.Get("X-Request-Id"))

	snap := model.TraceSnapshot{
		ID: snapID, SnapshotNo: snapNo, RootLotID: lot.ID, RootLotNo: lot.LotNo,
		Direction: dir, AsOf: res.AsOf, MaxDepth: res.MaxDepth, ComputedAt: res.ComputedAt,
		NodeCount: res.TotalNodes, EdgeCount: len(res.Edges), ShippedUnits: res.TotalShippedQty,
		AffectedCustomers: len(res.Customers), IncompleteWarnings: res.IncompleteWarnings,
		DataSources: res.DataSources, Result: res, SHA256: digest,
		CreatedBy: u.ID, CreatedByName: u.Nickname, CreatedAt: now,
	}
	resp := map[string]any{"snapshot": snap}
	saveIdempotencyTx(tx, idemKey, r.Method, r.URL.Path, u.ID, idemHash, http.StatusCreated, resp)

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleGetSnapshotByID(w http.ResponseWriter, _ *http.Request, _ *model.User, idOrNo string) {
	var sn model.TraceSnapshot
	var warnJ, srcJ, resJ string
	err := s.db.QueryRow(`
		SELECT id, snapshot_no, root_lot_id, root_lot_no, direction, as_of, max_depth, computed_at,
		       node_count, edge_count, shipped_units, affected_customers,
		       incomplete_warnings_json, data_sources_json, result_json, sha256,
		       created_by, created_by_name, created_at
		FROM trace_snapshots WHERE id = ? OR snapshot_no = ? LIMIT 1`, idOrNo, idOrNo).
		Scan(&sn.ID, &sn.SnapshotNo, &sn.RootLotID, &sn.RootLotNo, &sn.Direction, &sn.AsOf, &sn.MaxDepth, &sn.ComputedAt,
			&sn.NodeCount, &sn.EdgeCount, &sn.ShippedUnits, &sn.AffectedCustomers,
			&warnJ, &srcJ, &resJ, &sn.SHA256, &sn.CreatedBy, &sn.CreatedByName, &sn.CreatedAt)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "快照不存在")
		return
	}
	_ = json.Unmarshal([]byte(warnJ), &sn.IncompleteWarnings)
	_ = json.Unmarshal([]byte(srcJ), &sn.DataSources)
	var tr model.TraceResult
	if json.Unmarshal([]byte(resJ), &tr) == nil {
		sn.Result = &tr
	}
	writeJSON(w, http.StatusOK, map[string]any{"snapshot": sn})
}
