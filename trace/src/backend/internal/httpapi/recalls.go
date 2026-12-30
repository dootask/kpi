package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/trace/internal/exporter"
	"github.com/dootask/trace/internal/model"
	"github.com/google/uuid"
)

func (s *Server) getRecallByIDOrNo(idOrNo string) (*model.RecallCase, error) {
	var rc model.RecallCase
	var impactJ, warnJ string
	err := s.db.QueryRow(`
		SELECT id, recall_no, title, reason, severity, mode, status,
		       root_lot_id, root_lot_no, as_of,
		       affected_lots_count, affected_wip_qty, affected_fg_qty, affected_shipped_qty,
		       affected_serials_count, affected_customers_count,
		       impact_json, notice_draft, incomplete_warnings_json,
		       created_by, created_by_name, assessed_by, assessed_by_name, assessed_at,
		       approved_by, approved_by_name, approved_at, approval_note,
		       executed_at, closed_at, close_reason, version, created_at, updated_at
		FROM recall_cases WHERE id = ? OR recall_no = ? LIMIT 1`, idOrNo, idOrNo).
		Scan(&rc.ID, &rc.RecallNo, &rc.Title, &rc.Reason, &rc.Severity, &rc.Mode, &rc.Status,
			&rc.RootLotID, &rc.RootLotNo, &rc.AsOf,
			&rc.AffectedLotsCount, &rc.AffectedWIPQty, &rc.AffectedFGQty, &rc.AffectedShippedQty,
			&rc.AffectedSerialsCount, &rc.AffectedCustomersCount,
			&impactJ, &rc.NoticeDraft, &warnJ,
			&rc.CreatedBy, &rc.CreatedByName, &rc.AssessedBy, &rc.AssessedByName, &rc.AssessedAt,
			&rc.ApprovedBy, &rc.ApprovedByName, &rc.ApprovedAt, &rc.ApprovalNote,
			&rc.ExecutedAt, &rc.ClosedAt, &rc.CloseReason, &rc.Version, &rc.CreatedAt, &rc.UpdatedAt)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(warnJ), &rc.IncompleteWarnings)
	if rc.IncompleteWarnings == nil {
		rc.IncompleteWarnings = []model.IncompleteWarning{}
	}
	if impactJ != "" && impactJ != "{}" {
		var imp model.RecallImpact
		if json.Unmarshal([]byte(impactJ), &imp) == nil && imp.RootLotNo != "" {
			rc.Impact = &imp
		}
	}
	return &rc, nil
}

func (s *Server) handleListRecalls(w http.ResponseWriter, r *http.Request, _ *model.User) {
	q := r.URL.Query()
	where := []string{"1=1"}
	args := []any{}
	if v := strings.TrimSpace(q.Get("status")); v != "" && v != "all" {
		where = append(where, "status = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("mode")); v != "" && v != "all" {
		where = append(where, "mode = ?")
		args = append(args, v)
	}
	rows, err := s.db.Query(`
		SELECT id, recall_no, title, reason, severity, mode, status,
		       root_lot_id, root_lot_no, as_of,
		       affected_lots_count, affected_wip_qty, affected_fg_qty, affected_shipped_qty,
		       affected_serials_count, affected_customers_count,
		       notice_draft, incomplete_warnings_json,
		       created_by, created_by_name, assessed_by, assessed_by_name, assessed_at,
		       approved_by, approved_by_name, approved_at, approval_note,
		       executed_at, closed_at, close_reason, version, created_at, updated_at
		FROM recall_cases WHERE `+strings.Join(where, " AND ")+` ORDER BY created_at DESC LIMIT 100`, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.RecallCase{}
	for rows.Next() {
		var rc model.RecallCase
		var warnJ string
		if rows.Scan(&rc.ID, &rc.RecallNo, &rc.Title, &rc.Reason, &rc.Severity, &rc.Mode, &rc.Status,
			&rc.RootLotID, &rc.RootLotNo, &rc.AsOf,
			&rc.AffectedLotsCount, &rc.AffectedWIPQty, &rc.AffectedFGQty, &rc.AffectedShippedQty,
			&rc.AffectedSerialsCount, &rc.AffectedCustomersCount,
			&rc.NoticeDraft, &warnJ,
			&rc.CreatedBy, &rc.CreatedByName, &rc.AssessedBy, &rc.AssessedByName, &rc.AssessedAt,
			&rc.ApprovedBy, &rc.ApprovedByName, &rc.ApprovedAt, &rc.ApprovalNote,
			&rc.ExecutedAt, &rc.ClosedAt, &rc.CloseReason, &rc.Version, &rc.CreatedAt, &rc.UpdatedAt) == nil {
			_ = json.Unmarshal([]byte(warnJ), &rc.IncompleteWarnings)
			if rc.IncompleteWarnings == nil {
				rc.IncompleteWarnings = []model.IncompleteWarning{}
			}
			list = append(list, rc)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"recalls": list})
}

func (s *Server) handleCreateRecall(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "当前角色无权创建召回草稿")
		return
	}
	var req struct {
		Title     string `json:"title"`
		RootLotID string `json:"root_lot_id"`
		Reason    string `json:"reason"`
		Severity  string `json:"severity"`
		Mode      string `json:"mode"`
		AsOf      string `json:"as_of"`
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
	req.Title = strings.TrimSpace(req.Title)
	req.Reason = strings.TrimSpace(req.Reason)
	if req.Title == "" || req.Reason == "" || strings.TrimSpace(req.RootLotID) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "召回标题、疑似根批次与原因为必填项")
		return
	}
	lot, _, err := s.resolveLotOrSerial(req.RootLotID)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "疑似根批次不存在")
		return
	}
	if !canAccessLot(u, lot) {
		writeError(w, http.StatusForbidden, "forbidden", "无权访问目标批次")
		return
	}
	sev := strings.ToUpper(strings.TrimSpace(req.Severity))
	if sev != "S1" && sev != "S2" && sev != "S3" {
		sev = "S2"
	}
	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if mode != "formal" {
		mode = "sandbox"
	}
	asOf := normalizeUTC(req.AsOf)
	now := time.Now().UTC().Format(time.RFC3339)
	rcID := uuid.NewString()
	rcNo := "RC-" + time.Now().UTC().Format("2006") + "-" + strings.ToUpper(rcID[:4])

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`
		INSERT INTO recall_cases (
			id, recall_no, title, reason, severity, mode, status,
			root_lot_id, root_lot_no, as_of,
			impact_json, notice_draft, incomplete_warnings_json,
			created_by, created_by_name, version, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, '{}', '', '[]', ?, ?, 1, ?, ?)`,
		rcID, rcNo, req.Title, req.Reason, sev, mode, lot.ID, lot.LotNo, asOf, u.ID, u.Nickname, now, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_ = appendEventTx(tx, lot.ID, "recall.created", "neutral", 0, lot.UOM, "recall", rcID, false, u, now,
		fmt.Sprintf("创建%s召回草稿 %s：%s", mode, rcNo, req.Title), nil, map[string]any{"recall_no": rcNo, "mode": mode}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.recall.created", "recall", rcID, map[string]any{"recall_no": rcNo, "root_lot_no": lot.LotNo, "mode": mode})

	rc := model.RecallCase{
		ID: rcID, RecallNo: rcNo, Title: req.Title, Reason: req.Reason, Severity: sev, Mode: mode,
		Status: model.RecallStatusDraft, RootLotID: lot.ID, RootLotNo: lot.LotNo, AsOf: asOf,
		IncompleteWarnings: []model.IncompleteWarning{}, CreatedBy: u.ID, CreatedByName: u.Nickname,
		Version: 1, CreatedAt: now, UpdatedAt: now,
	}
	resp := map[string]any{"recall": rc}
	saveIdempotencyTx(tx, idemKey, r.Method, r.URL.Path, u.ID, idemHash, http.StatusCreated, resp)

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleGetRecall(w http.ResponseWriter, r *http.Request, u *model.User) {
	rc, err := s.getRecallByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "召回单不存在")
		return
	}
	if u.IsSupplierOnly() && rc.Impact != nil {
		maskImpact(rc.Impact)
	}
	writeJSON(w, http.StatusOK, map[string]any{"recall": rc})
}

func maskImpact(imp *model.RecallImpact) {
	imp.Masked = true
	for i := range imp.AffectedShipments {
		imp.AffectedShipments[i].CustomerName = exporter.MaskName(imp.AffectedShipments[i].CustomerName)
	}
	for i := range imp.EvidenceChain {
		if imp.EvidenceChain[i].CustomerName != "" {
			imp.EvidenceChain[i].CustomerName = exporter.MaskName(imp.EvidenceChain[i].CustomerName)
		}
	}
}

func (s *Server) handleAssessRecall(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	rc, err := s.getRecallByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "召回单不存在")
		return
	}
	if rc.Status == model.RecallStatusClosed {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "已关闭召回单不可重新评估")
		return
	}

	var req struct {
		AsOf     string `json:"as_of"`
		MaxDepth int    `json:"max_depth"`
	}
	_, _ = readJSONBody(r, &req)
	asOf := rc.AsOf
	if strings.TrimSpace(req.AsOf) != "" {
		asOf = normalizeUTC(req.AsOf)
	}
	maxDepth := req.MaxDepth
	if maxDepth <= 0 {
		maxDepth = 10
	}

	rootLot, err := s.getLotByIDOrNo(rc.RootLotID)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "根批次不存在")
		return
	}

	tr, pathMap := s.computeTrace(u, rootLot, "", "downstream", asOf, maxDepth, 1, 500, false)

	totalSerials := 0
	for _, n := range tr.Nodes {
		totalSerials += n.SerialCount
	}

	evidence := make([]model.RecallEvidence, 0, len(tr.Shipments)+len(tr.Nodes))
	for _, sh := range tr.Shipments {
		snRange := ""
		if len(sh.SerialSample) == 1 {
			snRange = sh.SerialSample[0]
		} else if len(sh.SerialSample) >= 2 {
			snRange = sh.SerialSample[0] + " ~ " + sh.SerialSample[1]
		}
		path := pathMap[sh.LotID]
		if len(path) == 0 {
			path = []string{rootLot.LotNo, sh.LotNo}
		}
		evidence = append(evidence, model.RecallEvidence{
			EvidenceType: "shipment",
			RefID:        sh.ID,
			RefNo:        sh.ShipmentNo,
			LotID:        sh.LotID,
			LotNo:        sh.LotNo,
			SalesOrderNo: sh.SalesOrderNo,
			CustomerName: sh.CustomerName,
			Qty:          sh.Qty,
			UOM:          sh.UOM,
			OccurredAt:   sh.ShippedAt,
			PathLotNos:   path,
			SerialRange:  snRange,
			Summary:      fmt.Sprintf("客户订单 %s 已发运 %.0f %s，谱系链直溯 %s", sh.SalesOrderNo, sh.Qty, sh.UOM, rootLot.LotNo),
		})
	}
	for _, n := range tr.Nodes {
		if n.ClosingQty > 0 {
			evidence = append(evidence, model.RecallEvidence{
				EvidenceType: "lot",
				RefID:        n.LotID,
				RefNo:        n.LotNo,
				LotID:        n.LotID,
				LotNo:        n.LotNo,
				Qty:          n.ClosingQty,
				UOM:          n.UOM,
				OccurredAt:   tr.AsOf,
				PathLotNos:   pathMap[n.LotID],
				Summary:      fmt.Sprintf("在库/在制结存 %.2f %s（状态 %s）", n.ClosingQty, n.UOM, n.Status),
			})
		}
	}

	impact := model.RecallImpact{
		RootLotNo:          rootLot.LotNo,
		AsOf:               tr.AsOf,
		ComputedAt:         tr.ComputedAt,
		AffectedLotsCount:  tr.TotalNodes,
		AffectedWIPQty:     tr.TotalWIPQty,
		AffectedFGQty:      tr.TotalFinishedQty,
		AffectedShippedQty: tr.TotalShippedQty,
		AffectedSerials:    totalSerials,
		AffectedCustomers:  len(tr.Customers),
		AffectedLots:       tr.Nodes,
		AffectedShipments:  tr.Shipments,
		EvidenceChain:      evidence,
		DataSources:        tr.DataSources,
		IncompleteWarnings: tr.IncompleteWarnings,
		Masked:             false,
	}

	modeTag := "沙盒演练通知草稿"
	if rc.Mode == "formal" {
		modeTag = "正式召回通知草稿"
	}
	notice := fmt.Sprintf("【%s｜待质量负责人复核】\n召回单号：%s\n问题根批次：%s（%s）\n评估截止时刻：%s\n影响范围：关联批次 %d 个，已出货 %.0f 件/台（涉及 %d 笔客户订单 / %d 家客户），成品在库 %.0f，在制 %.2f。\n原因说明：%s\n注：本草稿仅用于质量团队复核，正式冻结与对外通知须经授权质量负责人审批。",
		modeTag, rc.RecallNo, rootLot.LotNo, rootLot.ItemName, tr.AsOf,
		impact.AffectedLotsCount, impact.AffectedShippedQty, len(tr.Shipments), impact.AffectedCustomers,
		impact.AffectedFGQty, impact.AffectedWIPQty, rc.Reason)

	impactJ, _ := json.Marshal(impact)
	warnJ, _ := json.Marshal(tr.IncompleteWarnings)
	now := time.Now().UTC().Format(time.RFC3339)

	nextStatus := rc.Status
	if nextStatus == model.RecallStatusDraft {
		nextStatus = model.RecallStatusAssessed
	}

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`
		UPDATE recall_cases SET
			status = ?, as_of = ?,
			affected_lots_count = ?, affected_wip_qty = ?, affected_fg_qty = ?, affected_shipped_qty = ?,
			affected_serials_count = ?, affected_customers_count = ?,
			impact_json = ?, notice_draft = ?, incomplete_warnings_json = ?,
			assessed_by = ?, assessed_by_name = ?, assessed_at = ?,
			version = version + 1, updated_at = ?
		WHERE id = ?`,
		nextStatus, tr.AsOf,
		impact.AffectedLotsCount, impact.AffectedWIPQty, impact.AffectedFGQty, impact.AffectedShippedQty,
		impact.AffectedSerials, impact.AffectedCustomers,
		string(impactJ), notice, string(warnJ),
		u.ID, u.Nickname, now, now, rc.ID,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_ = appendEventTx(tx, rootLot.ID, "recall.assessed", "neutral", 0, rootLot.UOM, "recall", rc.ID, false, u, now,
		fmt.Sprintf("完成召回影响评估 %s（已出货 %.0f / 涉及客户 %d）", rc.RecallNo, impact.AffectedShippedQty, impact.AffectedCustomers),
		nil, map[string]any{"shipped_qty": impact.AffectedShippedQty, "customers": impact.AffectedCustomers}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.recall.assessed", "recall", rc.ID, map[string]any{"recall_no": rc.RecallNo, "shipped_qty": impact.AffectedShippedQty})

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	updated, _ := s.getRecallByIDOrNo(rc.ID)
	writeJSON(w, http.StatusOK, map[string]any{"recall": updated, "impact": impact})
}

func (s *Server) handleGetRecallImpact(w http.ResponseWriter, r *http.Request, u *model.User) {
	rc, err := s.getRecallByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "召回单不存在")
		return
	}
	if rc.Impact == nil {
		writeError(w, http.StatusUnprocessableEntity, "not_assessed", "该召回单尚未执行影响评估")
		return
	}
	imp := *rc.Impact
	masked := u.IsSupplierOnly() || r.URL.Query().Get("masked") == "1" || r.URL.Query().Get("masked") == "true"
	if masked {
		maskImpact(&imp)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"recall_no":    rc.RecallNo,
		"mode":         rc.Mode,
		"status":       rc.Status,
		"notice_draft": rc.NoticeDraft,
		"impact":       imp,
	})
}

func (s *Server) handleApproveRecall(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanApproveRecallOrQuarantine() {
		writeError(w, http.StatusForbidden, "forbidden", "正式召回审批与批次冻结必须由授权质量负责人或管理员执行")
		return
	}
	var req struct {
		Version            int    `json:"version"`
		ApprovalNote       string `json:"approval_note"`
		QuarantineOpenLots bool   `json:"quarantine_open_lots"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.ApprovalNote) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "请填写审批复核意见")
		return
	}
	rc, err := s.getRecallByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "召回单不存在")
		return
	}
	if req.Version > 0 && rc.Version != req.Version {
		writeError(w, http.StatusConflict, "version_conflict", "召回单版本已变更，请刷新重试")
		return
	}
	if rc.Status != model.RecallStatusAssessed {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "仅处于已评估 (assessed) 状态的召回单可审批")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`
		UPDATE recall_cases SET status = 'approved', approved_by = ?, approved_by_name = ?, approved_at = ?, approval_note = ?, version = version + 1, updated_at = ?
		WHERE id = ? AND version = ?`,
		u.ID, u.Nickname, now, strings.TrimSpace(req.ApprovalNote), now, rc.ID, rc.Version)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	quarantinedCount := 0
	if req.QuarantineOpenLots && rc.Impact != nil {
		for _, n := range rc.Impact.AffectedLots {
			res, err := tx.Exec(`UPDATE lots SET status = 'quarantined', quarantine_reason = ?, version = version + 1, updated_at = ? WHERE id = ? AND status IN ('open','partially_consumed','released')`,
				fmt.Sprintf("召回单 %s 审批联动冻结：%s", rc.RecallNo, req.ApprovalNote), now, n.LotID)
			if err == nil {
				if aff, _ := res.RowsAffected(); aff > 0 {
					quarantinedCount++
					_ = appendEventTx(tx, n.LotID, "lot.quarantined", "neutral", 0, n.UOM, "recall", rc.ID, false, u, now,
						fmt.Sprintf("召回 %s 审批联动冻结", rc.RecallNo), nil, map[string]any{"status": "quarantined"}, r.Header.Get("X-Request-Id"))
				}
			}
		}
	}

	_ = appendEventTx(tx, rc.RootLotID, "recall.approved", "neutral", 0, "", "recall", rc.ID, false, u, now,
		strings.TrimSpace(req.ApprovalNote), map[string]any{"status": "assessed"}, map[string]any{"status": "approved", "quarantined_lots": quarantinedCount}, r.Header.Get("X-Request-Id"))
	enqueueOutboxTx(tx, "trace.recall.approved", "recall", rc.ID, map[string]any{"recall_no": rc.RecallNo, "quarantined_lots": quarantinedCount})

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	updated, _ := s.getRecallByIDOrNo(rc.ID)
	writeJSON(w, http.StatusOK, map[string]any{"recall": updated, "quarantined_lots": quarantinedCount})
}

func (s *Server) handleExecuteRecall(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanApproveRecallOrQuarantine() {
		writeError(w, http.StatusForbidden, "forbidden", "仅质量负责人或管理员可执行召回")
		return
	}
	rc, err := s.getRecallByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "召回单不存在")
		return
	}
	if rc.Status != model.RecallStatusApproved {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "仅已批准的召回单可进入执行状态")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = s.db.Exec(`UPDATE recall_cases SET status = 'executing', executed_at = ?, version = version + 1, updated_at = ? WHERE id = ?`, now, now, rc.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	updated, _ := s.getRecallByIDOrNo(rc.ID)
	writeJSON(w, http.StatusOK, map[string]any{"recall": updated})
}

func (s *Server) handleCloseRecall(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanApproveRecallOrQuarantine() {
		writeError(w, http.StatusForbidden, "forbidden", "仅质量负责人或管理员可关闭召回单")
		return
	}
	var req struct {
		CloseReason string `json:"close_reason"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.CloseReason) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "请填写关闭理由与复盘结论")
		return
	}
	rc, err := s.getRecallByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "召回单不存在")
		return
	}
	if rc.Status == model.RecallStatusClosed {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "召回单已关闭")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = s.db.Exec(`UPDATE recall_cases SET status = 'closed', closed_at = ?, close_reason = ?, version = version + 1, updated_at = ? WHERE id = ?`,
		now, strings.TrimSpace(req.CloseReason), now, rc.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	updated, _ := s.getRecallByIDOrNo(rc.ID)
	writeJSON(w, http.StatusOK, map[string]any{"recall": updated})
}

// --- Cross-system Source Deduplication & Conflict Queue ---

func (s *Server) handleListSources(w http.ResponseWriter, r *http.Request, _ *model.User) {
	q := r.URL.Query()
	where := []string{"1=1"}
	args := []any{}
	if v := strings.TrimSpace(q.Get("status")); v != "" && v != "all" {
		where = append(where, "status = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("source_system")); v != "" && v != "all" {
		where = append(where, "source_system = ?")
		args = append(args, v)
	}
	rows, err := s.db.Query(`
		SELECT id, source_system, external_id, source_version, priority, entity_type, entity_id, lot_no,
		       payload_hash, payload_json, status, conflict_reason, resolution_note, resolved_by, resolved_by_name, resolved_at, created_at
		FROM source_records WHERE `+strings.Join(where, " AND ")+` ORDER BY CASE WHEN status='conflict' THEN 0 ELSE 1 END, created_at DESC LIMIT 200`, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.SourceRecord{}
	for rows.Next() {
		var sr model.SourceRecord
		if rows.Scan(&sr.ID, &sr.SourceSystem, &sr.ExternalID, &sr.SourceVersion, &sr.Priority, &sr.EntityType, &sr.EntityID, &sr.LotNo,
			&sr.PayloadHash, &sr.PayloadJSON, &sr.Status, &sr.ConflictReason, &sr.ResolutionNote, &sr.ResolvedBy, &sr.ResolvedByName, &sr.ResolvedAt, &sr.CreatedAt) == nil {
			list = append(list, sr)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"sources": list})
}

func (s *Server) handleIngestSource(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "权限不足")
		return
	}
	var req struct {
		SourceSystem  string         `json:"source_system"`
		ExternalID    string         `json:"external_id"`
		SourceVersion string         `json:"source_version"`
		EntityType    string         `json:"entity_type"`
		LotNo         string         `json:"lot_no"`
		Payload       map[string]any `json:"payload"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if req.SourceSystem == "" || req.ExternalID == "" || req.SourceVersion == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "source_system, external_id, source_version 为必填项")
		return
	}
	if req.EntityType == "" {
		req.EntityType = "lot"
	}
	pBytes, _ := json.Marshal(req.Payload)
	pHash := hashBytes(pBytes)
	now := time.Now().UTC().Format(time.RFC3339)

	var existingID, existingHash, existingStatus string
	err := s.db.QueryRow(`SELECT id, payload_hash, status FROM source_records WHERE source_system = ? AND external_id = ? AND source_version = ?`,
		req.SourceSystem, req.ExternalID, req.SourceVersion).Scan(&existingID, &existingHash, &existingStatus)
	if err == nil {
		if existingHash == pHash {
			writeJSON(w, http.StatusOK, map[string]any{"id": existingID, "status": "duplicate_ignored", "deduplicated": true})
			return
		}
		reason := fmt.Sprintf("离线补录冲突：相同来源键 (%s/%s/v%s) 载荷与原记录不一致，已保留原账并挂起冲突", req.SourceSystem, req.ExternalID, req.SourceVersion)
		_, _ = s.db.Exec(`UPDATE source_records SET status = 'conflict', conflict_reason = ? WHERE id = ?`, reason, existingID)
		if req.LotNo != "" {
			_, _ = s.db.Exec(`UPDATE lots SET data_quality = 'conflict', incomplete_reason = ?, updated_at = ? WHERE lot_no = ?`, reason, now, req.LotNo)
		}
		writeJSON(w, http.StatusConflict, map[string]any{
			"id": existingID, "status": "conflict", "error": map[string]any{"code": "source_conflict", "message": reason},
		})
		return
	}

	// Check if same (source_system, external_id) with another version already exists for this lot -> queue conflict for review
	var prevID string
	status := model.SourceStatusApplied
	conflictReason := ""
	if s.db.QueryRow(`SELECT id FROM source_records WHERE source_system = ? AND external_id = ?`, req.SourceSystem, req.ExternalID).Scan(&prevID) == nil {
		status = model.SourceStatusConflict
		conflictReason = fmt.Sprintf("新版本 (%s/%s/v%s) 与既有版本并存，按来源优先级 (%d) 挂起等待核对", req.SourceSystem, req.ExternalID, req.SourceVersion, sourcePriority(req.SourceSystem))
		if req.LotNo != "" {
			_, _ = s.db.Exec(`UPDATE lots SET data_quality = 'conflict', incomplete_reason = ?, updated_at = ? WHERE lot_no = ?`, conflictReason, now, req.LotNo)
		}
	}

	recID := uuid.NewString()
	_, err = s.db.Exec(`
		INSERT INTO source_records (id, source_system, external_id, source_version, priority, entity_type, entity_id, lot_no, payload_hash, payload_json, status, conflict_reason, created_at)
		VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)`,
		recID, req.SourceSystem, req.ExternalID, req.SourceVersion, sourcePriority(req.SourceSystem),
		req.EntityType, req.LotNo, pHash, string(pBytes), status, conflictReason, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	code := http.StatusCreated
	if status == model.SourceStatusConflict {
		code = http.StatusConflict
	}
	writeJSON(w, code, map[string]any{"id": recID, "status": status, "conflict_reason": conflictReason})
}

func (s *Server) handleResolveSource(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanApproveRecallOrQuarantine() {
		writeError(w, http.StatusForbidden, "forbidden", "仅质量负责人或管理员可裁决来源冲突")
		return
	}
	var req struct {
		ResolutionNote string `json:"resolution_note"`
		ClearLotAlert  bool   `json:"clear_lot_alert"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.ResolutionNote) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "请填写裁决说明")
		return
	}
	id := r.PathValue("id")
	var lotNo, entityID string
	if err := s.db.QueryRow(`SELECT lot_no, entity_id FROM source_records WHERE id = ?`, id).Scan(&lotNo, &entityID); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "来源记录不存在")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`UPDATE source_records SET status = 'resolved', resolution_note = ?, resolved_by = ?, resolved_by_name = ?, resolved_at = ? WHERE id = ?`,
		strings.TrimSpace(req.ResolutionNote), u.ID, u.Nickname, now, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if req.ClearLotAlert && (lotNo != "" || entityID != "") {
		var remaining int
		_ = tx.QueryRow(`SELECT COUNT(*) FROM source_records WHERE status = 'conflict' AND (lot_no = ? OR entity_id = ?)`, lotNo, entityID).Scan(&remaining)
		if remaining == 0 {
			_, _ = tx.Exec(`UPDATE lots SET data_quality = 'complete', incomplete_reason = '', updated_at = ? WHERE lot_no = ? OR id = ?`, now, lotNo, entityID)
		}
	}
	if entityID != "" {
		_ = appendEventTx(tx, entityID, "source.resolved", "neutral", 0, "", "source_record", id, false, u, now, strings.TrimSpace(req.ResolutionNote), nil, map[string]any{"status": "resolved"}, r.Header.Get("X-Request-Id"))
	}
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "status": "resolved", "resolved_at": now})
}
