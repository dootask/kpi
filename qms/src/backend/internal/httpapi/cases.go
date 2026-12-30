package httpapi

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/qms/internal/model"
	"github.com/google/uuid"
)

func (s *Server) getCaseByIDOrNo(idOrNo string) (*model.QCase, error) {
	row := s.db.QueryRow(`
		SELECT id, case_no, title, description, status, severity, initial_severity, source_type,
			product_code, product_name, lot_no, factory_name, location_found, supplier_name, customer_name,
			defect_qty, unit, containment_scope, reporter_id, reporter_name, owner_id, owner_name, owner_avatar,
			reviewer_id, reviewer_name, department_id, department_name, due_date, sla_containment_due_at, sla_capa_due_at,
			sla_escalated, sla_escalation_level, urgent_fast_track, close_reason, closed_by, closed_by_name, closed_at,
			reopen_count, reopen_reason, reject_reason, external_source_key, version, created_at, updated_at
		FROM q_cases WHERE id = ? OR case_no = ?`, idOrNo, idOrNo)
	return scanCase(row)
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanCase(sc rowScanner) (*model.QCase, error) {
	var c model.QCase
	var slaEsc, fastTrack int
	err := sc.Scan(
		&c.ID, &c.CaseNo, &c.Title, &c.Description, &c.Status, &c.Severity, &c.InitialSeverity, &c.SourceType,
		&c.ProductCode, &c.ProductName, &c.LotNo, &c.FactoryName, &c.LocationFound, &c.SupplierName, &c.CustomerName,
		&c.DefectQty, &c.Unit, &c.ContainmentScope, &c.ReporterID, &c.ReporterName, &c.OwnerID, &c.OwnerName, &c.OwnerAvatar,
		&c.ReviewerID, &c.ReviewerName, &c.DepartmentID, &c.DepartmentName, &c.DueDate, &c.SLAContainmentDueAt, &c.SLACapaDueAt,
		&slaEsc, &c.SLAEscalationLevel, &fastTrack, &c.CloseReason, &c.ClosedBy, &c.ClosedByName, &c.ClosedAt,
		&c.ReopenCount, &c.ReopenReason, &c.RejectReason, &c.ExternalSourceKey, &c.Version, &c.CreatedAt, &c.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	c.SLAEscalated = slaEsc != 0
	c.UrgentFastTrack = fastTrack != 0
	if t, parseErr := time.Parse(time.RFC3339, c.CreatedAt); parseErr == nil {
		end := time.Now().UTC()
		if c.ClosedAt != "" {
			if ct, err2 := time.Parse(time.RFC3339, c.ClosedAt); err2 == nil {
				end = ct
			}
		}
		days := int(end.Sub(t).Hours() / 24)
		if days < 0 {
			days = 0
		}
		c.OpenAgeDays = days
	}
	return &c, nil
}

func (s *Server) nextCaseNoTx(tx *sql.Tx) (string, error) {
	year := time.Now().UTC().Year()
	prefix := fmt.Sprintf("Q-%d-", year)
	var maxNo sql.NullString
	_ = tx.QueryRow(`SELECT MAX(case_no) FROM q_cases WHERE case_no LIKE ?`, prefix+"%").Scan(&maxNo)
	seq := 1
	if maxNo.Valid && strings.HasPrefix(maxNo.String, prefix) {
		if parsed, err := strconv.Atoi(strings.TrimPrefix(maxNo.String, prefix)); err == nil && parsed >= seq {
			seq = parsed + 1
		}
	}
	return fmt.Sprintf("%s%04d", prefix, seq), nil
}

func (s *Server) loadSLAPolicyTx(tx *sql.Tx, severity string) (contH int, capaD int, autoCont bool) {
	contH, capaD, autoCont = 24, 30, false
	var ac int
	if err := tx.QueryRow(`SELECT containment_hours, capa_days, auto_containment_task FROM sla_policies WHERE severity = ?`, severity).Scan(&contH, &capaD, &ac); err == nil {
		autoCont = ac != 0
	}
	return
}

func (s *Server) handleListCases(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	scopeClause, args := caseScopeSQL(u)
	where := []string{scopeClause}

	if v := strings.TrimSpace(q.Get("status")); v != "" && v != "all" {
		if v == "open" {
			where = append(where, "status NOT IN ('closed','rejected')")
		} else {
			where = append(where, "status = ?")
			args = append(args, v)
		}
	}
	if v := strings.TrimSpace(q.Get("severity")); v != "" && v != "all" {
		where = append(where, "severity = ?")
		args = append(args, strings.ToUpper(v))
	}
	if v := strings.TrimSpace(q.Get("source")); v != "" && v != "all" {
		where = append(where, "source_type = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("owner")); v != "" {
		if oid, err := strconv.ParseInt(v, 10, 64); err == nil && oid > 0 {
			where = append(where, "owner_id = ?")
			args = append(args, oid)
		} else {
			where = append(where, "owner_name LIKE ?")
			args = append(args, "%"+v+"%")
		}
	}
	if v := strings.TrimSpace(q.Get("factory")); v != "" && v != "all" {
		where = append(where, "factory_name = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("product")); v != "" {
		where = append(where, "(product_code LIKE ? OR product_name LIKE ?)")
		args = append(args, "%"+v+"%", "%"+v+"%")
	}
	if v := strings.TrimSpace(q.Get("lot")); v != "" {
		where = append(where, "lot_no LIKE ?")
		args = append(args, "%"+v+"%")
	}
	if v := strings.TrimSpace(q.Get("date_from")); v != "" {
		where = append(where, "substr(created_at, 1, 10) >= ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("date_to")); v != "" {
		where = append(where, "substr(created_at, 1, 10) <= ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("keyword")); v != "" {
		like := "%" + v + "%"
		where = append(where, "(case_no LIKE ? OR title LIKE ? OR product_code LIKE ? OR lot_no LIKE ? OR supplier_name LIKE ? OR owner_name LIKE ?)")
		args = append(args, like, like, like, like, like, like)
	}
	if strings.TrimSpace(q.Get("escalated")) == "true" {
		where = append(where, "sla_escalated = 1")
	}

	page := 1
	pageSize := 50
	if p, err := strconv.Atoi(q.Get("page")); err == nil && p > 0 {
		page = p
	}
	if ps, err := strconv.Atoi(q.Get("page_size")); err == nil && ps > 0 && ps <= 200 {
		pageSize = ps
	}
	offset := (page - 1) * pageSize

	whereSQL := strings.Join(where, " AND ")
	var total int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM q_cases WHERE `+whereSQL, args...).Scan(&total); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	listSQL := `
		SELECT id, case_no, title, description, status, severity, initial_severity, source_type,
			product_code, product_name, lot_no, factory_name, location_found, supplier_name, customer_name,
			defect_qty, unit, containment_scope, reporter_id, reporter_name, owner_id, owner_name, owner_avatar,
			reviewer_id, reviewer_name, department_id, department_name, due_date, sla_containment_due_at, sla_capa_due_at,
			sla_escalated, sla_escalation_level, urgent_fast_track, close_reason, closed_by, closed_by_name, closed_at,
			reopen_count, reopen_reason, reject_reason, external_source_key, version, created_at, updated_at
		FROM q_cases WHERE ` + whereSQL + `
		ORDER BY
			CASE WHEN status IN ('closed','rejected') THEN 1 ELSE 0 END ASC,
			CASE severity WHEN 'S1' THEN 1 WHEN 'S2' THEN 2 WHEN 'S3' THEN 3 ELSE 4 END ASC,
			created_at DESC
		LIMIT ? OFFSET ?`
	qArgs := append(append([]any{}, args...), pageSize, offset)
	rows, err := s.db.Query(listSQL, qArgs...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	items := []model.QCase{}
	for rows.Next() {
		c, err := scanCase(rows)
		if err != nil {
			continue
		}
		maskCustomerIfNeeded(u, c)
		items = append(items, *c)
	}
	_ = rows.Close()

	// Enrich aggregate counters only AFTER closing the outer sql.Rows (prevents MaxOpenConns(1) deadlock).
	for i := range items {
		_ = s.db.QueryRow(`SELECT COALESCE(SUM(remaining_qty), 0) FROM containments WHERE case_id = ?`, items[i].ID).Scan(&items[i].QuarantinedRemaining)
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM capa_actions WHERE case_id = ? AND status NOT IN ('completed','cancelled')`, items[i].ID).Scan(&items[i].OpenCAPACount)
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM capa_actions WHERE case_id = ? AND status != 'cancelled'`, items[i].ID).Scan(&items[i].TotalCAPACount)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"cases":     items,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
	})
}

func (s *Server) handleCreateCase(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanCreateOrContain() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient role to create quality case")
		return
	}
	var req struct {
		Title             string `json:"title"`
		Description       string `json:"description"`
		Severity          string `json:"severity"`
		SourceType        string `json:"source_type"`
		ProductCode       string `json:"product_code"`
		ProductName       string `json:"product_name"`
		LotNo             string `json:"lot_no"`
		FactoryName       string `json:"factory_name"`
		LocationFound     string `json:"location_found"`
		SupplierName      string `json:"supplier_name"`
		CustomerName      string `json:"customer_name"`
		DefectQty         int    `json:"defect_qty"`
		Unit              string `json:"unit"`
		ContainmentScope  string `json:"containment_scope"`
		OwnerID           int64  `json:"owner_id"`
		OwnerName         string `json:"owner_name"`
		OwnerAvatar       string `json:"owner_avatar"`
		DepartmentID      int    `json:"department_id"`
		DepartmentName    string `json:"department_name"`
		DueDate           string `json:"due_date"`
		UrgentFastTrack   bool   `json:"urgent_fast_track"`
		ExternalSystem    string `json:"external_system"`
		ExternalRefID     string `json:"external_ref_id"`
		ExternalVersion   string `json:"external_version"`
		ExternalSourceKey string `json:"external_source_key"`
	}
	rawBody, err := readJSONBody(r, &req)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	idemKey, payloadHash, handled := s.checkIdempotency(w, r, u, rawBody)
	if handled {
		return
	}

	req.Title = strings.TrimSpace(req.Title)
	if req.Title == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "title is required")
		return
	}
	sev := strings.ToUpper(strings.TrimSpace(req.Severity))
	if sev == "" {
		sev = model.SeverityS3
	}
	if !model.ValidSeverity(sev) {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "severity must be S1, S2, S3, or S4")
		return
	}
	src := strings.ToLower(strings.TrimSpace(req.SourceType))
	if src == "" {
		src = model.SourceManual
	}
	if !model.ValidSourceType(src) {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "invalid source_type")
		return
	}
	if req.DefectQty < 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "defect_qty must be >= 0")
		return
	}
	unit := strings.TrimSpace(req.Unit)
	if unit == "" {
		unit = "件"
	}

	ownerID := req.OwnerID
	ownerName := strings.TrimSpace(req.OwnerName)
	if ownerID <= 0 && ownerName == "" {
		ownerID = u.ID
		ownerName = u.Nickname
	}

	nowTime := time.Now().UTC()
	now := nowTime.Format(time.RFC3339)

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	contH, capaD, autoCont := s.loadSLAPolicyTx(tx, sev)
	slaContDue := nowTime.Add(time.Duration(contH) * time.Hour).Format(time.RFC3339)
	slaCapaDue := nowTime.AddDate(0, 0, capaD).Format(time.RFC3339)
	dueDate := strings.TrimSpace(req.DueDate)
	if dueDate == "" {
		dueDate = nowTime.AddDate(0, 0, capaD).Format("2006-01-02")
	}

	caseID := uuid.NewString()
	caseNo, err := s.nextCaseNoTx(tx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	status := model.StatusNew
	if req.UrgentFastTrack {
		status = model.StatusContained
	}
	fastTrackInt := 0
	if req.UrgentFastTrack {
		fastTrackInt = 1
	}

	_, err = tx.Exec(`
		INSERT INTO q_cases (
			id, case_no, title, description, status, severity, initial_severity, source_type,
			product_code, product_name, lot_no, factory_name, location_found, supplier_name, customer_name,
			defect_qty, unit, containment_scope, reporter_id, reporter_name, owner_id, owner_name, owner_avatar,
			reviewer_id, reviewer_name, department_id, department_name, due_date, sla_containment_due_at, sla_capa_due_at,
			sla_escalated, sla_escalation_level, urgent_fast_track, close_reason, closed_by, closed_by_name, closed_at,
			reopen_count, reopen_reason, reject_reason, external_source_key, version, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?, ?, ?, 0, 0, ?, '', 0, '', '', 0, '', '', ?, 1, ?, ?)`,
		caseID, caseNo, req.Title, strings.TrimSpace(req.Description), status, sev, sev, src,
		strings.TrimSpace(req.ProductCode), strings.TrimSpace(req.ProductName), strings.TrimSpace(req.LotNo),
		strings.TrimSpace(req.FactoryName), strings.TrimSpace(req.LocationFound), strings.TrimSpace(req.SupplierName), strings.TrimSpace(req.CustomerName),
		req.DefectQty, unit, strings.TrimSpace(req.ContainmentScope), u.ID, u.Nickname, ownerID, ownerName, strings.TrimSpace(req.OwnerAvatar),
		req.DepartmentID, strings.TrimSpace(req.DepartmentName), dueDate, slaContDue, slaCapaDue,
		fastTrackInt, strings.TrimSpace(req.ExternalSourceKey), now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "duplicate_source_key", "External source key already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	if strings.TrimSpace(req.ExternalRefID) != "" {
		extSys := strings.TrimSpace(req.ExternalSystem)
		if extSys == "" {
			extSys = src
		}
		extVer := strings.TrimSpace(req.ExternalVersion)
		if extVer == "" {
			extVer = "v1"
		}
		_, _ = tx.Exec(
			`INSERT OR IGNORE INTO case_sources (id, case_id, source_system, external_id, external_version, summary, payload_json, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, '{}', ?)`,
			uuid.NewString(), caseID, extSys, strings.TrimSpace(req.ExternalRefID), extVer, req.Title, now,
		)
	}

	// Auto-generate containment task for S1/S2 (or policy auto_containment_task)
	var autoContainment *model.Containment
	if autoCont || sev == model.SeverityS1 || sev == model.SeverityS2 {
		scopeObj := strings.TrimSpace(req.ContainmentScope)
		if scopeObj == "" {
			parts := []string{}
			if strings.TrimSpace(req.LotNo) != "" {
				parts = append(parts, "批次 "+strings.TrimSpace(req.LotNo))
			}
			if strings.TrimSpace(req.ProductCode) != "" {
				parts = append(parts, "产品 "+strings.TrimSpace(req.ProductCode))
			}
			if strings.TrimSpace(req.FactoryName) != "" {
				parts = append(parts, strings.TrimSpace(req.FactoryName))
			}
			if len(parts) > 0 {
				scopeObj = strings.Join(parts, " · ")
			} else {
				scopeObj = "待核定现场受影响在制与库存批次"
			}
		}
		qty := req.DefectQty
		if qty <= 0 {
			qty = 1
		}
		cid := uuid.NewString()
		_, err = tx.Exec(`
			INSERT INTO containments (
				id, case_id, action_type, scope_object, scope_detail,
				quarantined_qty, released_qty, scrapped_qty, remaining_qty, unit,
				owner_id, owner_name, status, evidence_note, due_at, version,
				created_by, created_by_name, created_at, updated_at
			) VALUES (?, ?, 'freeze_lot', ?, ?, ?, 0, 0, ?, ?, ?, ?, 'active', ?, ?, 1, ?, ?, ?, ?)`,
			cid, caseID, scopeObj, fmt.Sprintf("%s 严重度自动触发立即遏制任务", sev),
			qty, qty, unit, ownerID, ownerName, "系统按 SLA 策略自动创建遏制任务", slaContDue,
			u.ID, u.Nickname, now, now,
		)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
		autoContainment = &model.Containment{
			ID: cid, CaseID: caseID, ActionType: model.ContainmentFreezeLot, ScopeObject: scopeObj,
			QuarantinedQty: qty, RemainingQty: qty, Unit: unit, OwnerID: ownerID, OwnerName: ownerName,
			Status: "active", DueAt: slaContDue, Version: 1, CreatedAt: now, UpdatedAt: now,
		}
		_ = enqueueOutboxTx(tx, "qms.containment.auto_created", "case", caseID, map[string]any{
			"case_no": caseNo, "severity": sev, "containment_id": cid, "quarantined_qty": qty,
		})
	}

	// Duplicate detection (suggestion only, never auto-merge!)
	dupSuggestions := []model.CaseLink{}
	prodCode := strings.TrimSpace(req.ProductCode)
	lotNo := strings.TrimSpace(req.LotNo)
	if prodCode != "" || lotNo != "" {
		dupRows, dupErr := tx.Query(`
			SELECT id, case_no, title, status FROM q_cases
			WHERE id != ? AND status != 'rejected'
			  AND ((? != '' AND product_code = ? AND ? != '' AND lot_no = ?)
			    OR (? != '' AND product_code = ? AND status NOT IN ('closed','rejected')))
			ORDER BY created_at DESC LIMIT 5`,
			caseID, prodCode, prodCode, lotNo, lotNo, prodCode, prodCode,
		)
		if dupErr == nil {
			type cand struct{ id, no, title, st string }
			var cands []cand
			for dupRows.Next() {
				var x cand
				if dupRows.Scan(&x.id, &x.no, &x.title, &x.st) == nil {
					cands = append(cands, x)
				}
			}
			dupRows.Close()
			for _, x := range cands {
				lid := uuid.NewString()
				reason := fmt.Sprintf("检测到同产品/同批次未闭环或历史问题 %s（仅建议关联，不自动合并原始记录）", x.no)
				_, _ = tx.Exec(
					`INSERT OR IGNORE INTO case_links (id, case_id, linked_case_id, link_type, reason, confirmed, created_by, created_by_name, created_at)
					 VALUES (?, ?, ?, 'duplicate_suggestion', ?, 0, 0, 'System', ?)`,
					lid, caseID, x.id, reason, now,
				)
				dupSuggestions = append(dupSuggestions, model.CaseLink{
					ID: lid, CaseID: caseID, LinkedCaseID: x.id, LinkedCaseNo: x.no,
					LinkedTitle: x.title, LinkedStatus: x.st, LinkType: "duplicate_suggestion",
					Reason: reason, Confirmed: false, CreatedByName: "System", CreatedAt: now,
				})
			}
		}
	}

	_ = appendEventTx(tx, caseID, "case.created", u, nil, map[string]any{
		"case_no": caseNo, "severity": sev, "status": status, "auto_containment": autoContainment != nil,
		"duplicate_suggestions": len(dupSuggestions),
	}, "创建质量问题单", r.Header.Get("X-Request-Id"))
	_ = enqueueOutboxTx(tx, "qms.case.created", "case", caseID, map[string]any{
		"case_no": caseNo, "severity": sev, "owner_name": ownerName,
	})

	createdCase := &model.QCase{
		ID: caseID, CaseNo: caseNo, Title: req.Title, Description: strings.TrimSpace(req.Description),
		Status: status, Severity: sev, InitialSeverity: sev, SourceType: src,
		ProductCode: prodCode, ProductName: strings.TrimSpace(req.ProductName), LotNo: lotNo,
		FactoryName: strings.TrimSpace(req.FactoryName), LocationFound: strings.TrimSpace(req.LocationFound),
		SupplierName: strings.TrimSpace(req.SupplierName), CustomerName: strings.TrimSpace(req.CustomerName),
		DefectQty: req.DefectQty, Unit: unit, ContainmentScope: strings.TrimSpace(req.ContainmentScope),
		ReporterID: u.ID, ReporterName: u.Nickname, OwnerID: ownerID, OwnerName: ownerName,
		DueDate: dueDate, SLAContainmentDueAt: slaContDue, SLACapaDueAt: slaCapaDue,
		UrgentFastTrack: req.UrgentFastTrack, Version: 1, CreatedAt: now, UpdatedAt: now,
	}

	resp := map[string]any{
		"case":                  createdCase,
		"auto_containment":      autoContainment,
		"duplicate_suggestions": dupSuggestions,
	}
	if err := s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusCreated, resp); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleGetCase(w http.ResponseWriter, r *http.Request, u *model.User) {
	c, err := s.getCaseByIDOrNo(r.PathValue("id"))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Quality case not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied to this quality case")
		return
	}
	maskCustomerIfNeeded(u, c)

	sources := s.loadCaseSources(c.ID)
	containments := s.loadCaseContainments(c.ID)
	rootCauses := s.loadCaseRootCauses(c.ID)
	actions := s.loadCaseActions(c.ID)
	verifications := s.loadCaseVerifications(c.ID)
	links := s.loadCaseLinks(c.ID)
	comments := s.loadCaseComments(c.ID)
	events := s.loadCaseEvents(c.ID)
	attachments := s.loadCaseAttachments(c.ID)

	for _, ct := range containments {
		c.QuarantinedRemaining += ct.RemainingQty
	}
	for _, a := range actions {
		if a.Status != model.CAPAStatusCancelled {
			c.TotalCAPACount++
			if a.Status != model.CAPAStatusCompleted {
				c.OpenCAPACount++
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"case":          c,
		"sources":       sources,
		"containments":  containments,
		"root_causes":   rootCauses,
		"actions":       actions,
		"verifications": verifications,
		"links":         links,
		"comments":      comments,
		"events":        events,
		"attachments":   attachments,
	})
}

func (s *Server) handleTriageCase(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality engineers or administrators can triage cases")
		return
	}
	c, err := s.getCaseByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Quality case not found")
		return
	}
	if !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	if c.Status == model.StatusClosed || c.Status == model.StatusRejected {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "Closed or rejected cases cannot be triaged without reopening")
		return
	}

	var req struct {
		Severity         string `json:"severity"`
		DowngradeReason  string `json:"downgrade_reason"`
		OwnerID          int64  `json:"owner_id"`
		OwnerName        string `json:"owner_name"`
		ReviewerID       int64  `json:"reviewer_id"`
		ReviewerName     string `json:"reviewer_name"`
		ContainmentScope string `json:"containment_scope"`
		DueDate          string `json:"due_date"`
		Version          int    `json:"version"`
		Note             string `json:"note"`
	}
	rawBody, err := readJSONBody(r, &req)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	idemKey, payloadHash, handled := s.checkIdempotency(w, r, u, rawBody)
	if handled {
		return
	}

	newSev := c.Severity
	if strings.TrimSpace(req.Severity) != "" {
		cand := strings.ToUpper(strings.TrimSpace(req.Severity))
		if !model.ValidSeverity(cand) {
			writeError(w, http.StatusUnprocessableEntity, "validation_error", "Invalid severity")
			return
		}
		// Severity downgrade guard: rank increases (e.g. S2 rank 2 -> S3 rank 3)
		if model.SeverityRank(cand) > model.SeverityRank(c.Severity) {
			if strings.TrimSpace(req.DowngradeReason) == "" {
				writeError(w, http.StatusUnprocessableEntity, "downgrade_reason_required", "Severity downgrade requires an independent downgrade_reason")
				return
			}
			if u.ID == c.ReporterID && !u.CanManageConfig() {
				writeError(w, http.StatusForbidden, "independent_review_required", "Severity downgrade requires an independent quality reviewer distinct from reporter")
				return
			}
		}
		newSev = cand
	}

	nextStatus := c.Status
	if c.Status == model.StatusNew || c.Status == model.StatusReopened {
		nextStatus = model.StatusTriaged
	}
	ownerID := c.OwnerID
	ownerName := c.OwnerName
	if req.OwnerID > 0 {
		ownerID = req.OwnerID
	}
	if strings.TrimSpace(req.OwnerName) != "" {
		ownerName = strings.TrimSpace(req.OwnerName)
	}
	reviewerID := c.ReviewerID
	reviewerName := c.ReviewerName
	if req.ReviewerID > 0 {
		reviewerID = req.ReviewerID
	}
	if strings.TrimSpace(req.ReviewerName) != "" {
		reviewerName = strings.TrimSpace(req.ReviewerName)
	}
	scope := c.ContainmentScope
	if strings.TrimSpace(req.ContainmentScope) != "" {
		scope = strings.TrimSpace(req.ContainmentScope)
	}
	dueDate := c.DueDate
	if strings.TrimSpace(req.DueDate) != "" {
		dueDate = strings.TrimSpace(req.DueDate)
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	if req.Version > 0 && req.Version != c.Version {
		writeError(w, http.StatusConflict, "version_conflict", "Case was modified by another request")
		return
	}

	res, err := tx.Exec(`
		UPDATE q_cases
		SET status = ?, severity = ?, owner_id = ?, owner_name = ?, reviewer_id = ?, reviewer_name = ?,
		    containment_scope = ?, due_date = ?, version = version + 1, updated_at = ?
		WHERE id = ? AND version = ?`,
		nextStatus, newSev, ownerID, ownerName, reviewerID, reviewerName, scope, dueDate, now, c.ID, c.Version,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "version_conflict", "Case version conflict")
		return
	}

	// If escalated to S1/S2 and no active containment exists, auto-create containment
	if (newSev == model.SeverityS1 || newSev == model.SeverityS2) && model.SeverityRank(newSev) < model.SeverityRank(c.Severity) {
		var cnt int
		_ = tx.QueryRow(`SELECT COUNT(*) FROM containments WHERE case_id = ?`, c.ID).Scan(&cnt)
		if cnt == 0 {
			qty := c.DefectQty
			if qty <= 0 {
				qty = 1
			}
			scopeObj := scope
			if scopeObj == "" {
				scopeObj = fmt.Sprintf("批次 %s · %s", c.LotNo, c.ProductCode)
			}
			_, _ = tx.Exec(`
				INSERT INTO containments (
					id, case_id, action_type, scope_object, scope_detail,
					quarantined_qty, released_qty, scrapped_qty, remaining_qty, unit,
					owner_id, owner_name, status, evidence_note, due_at, version,
					created_by, created_by_name, created_at, updated_at
				) VALUES (?, ?, 'freeze_lot', ?, '严重度升级自动触发遏制任务', ?, 0, 0, ?, ?, ?, ?, 'active', '', ?, 1, ?, ?, ?, ?)`,
				uuid.NewString(), c.ID, scopeObj, qty, qty, c.Unit, ownerID, ownerName, c.SLAContainmentDueAt, u.ID, u.Nickname, now, now,
			)
		}
	}

	reason := strings.TrimSpace(req.Note)
	if req.DowngradeReason != "" {
		reason = "严重度降级理由: " + strings.TrimSpace(req.DowngradeReason)
	}
	if reason == "" {
		reason = fmt.Sprintf("分诊定级 %s -> %s", c.Severity, newSev)
	}
	_ = appendEventTx(tx, c.ID, "case.triaged", u,
		map[string]any{"status": c.Status, "severity": c.Severity, "owner": c.OwnerName},
		map[string]any{"status": nextStatus, "severity": newSev, "owner": ownerName},
		reason, r.Header.Get("X-Request-Id"),
	)

	resp := map[string]any{
		"id":       c.ID,
		"case_no":  c.CaseNo,
		"status":   nextStatus,
		"severity": newSev,
		"version":  c.Version + 1,
	}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusOK, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleCloseCase(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality reviewers or administrators can close quality cases")
		return
	}
	c, err := s.getCaseByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Quality case not found")
		return
	}
	if !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}

	var req struct {
		CloseReason string `json:"close_reason"`
		Version     int    `json:"version"`
	}
	rawBody, err := readJSONBody(r, &req)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	idemKey, payloadHash, handled := s.checkIdempotency(w, r, u, rawBody)
	if handled {
		return
	}

	if c.Status == model.StatusClosed {
		writeError(w, http.StatusConflict, "already_closed", "Case is already closed")
		return
	}
	// Hard invariant: Reporter CANNOT self-review & close!
	if c.ReporterID > 0 && u.ID == c.ReporterID {
		writeError(w, http.StatusForbidden, "self_close_forbidden", "发起人不可自审关闭质量问题，须由独立质量复核人完成关闭")
		return
	}
	reason := strings.TrimSpace(req.CloseReason)
	if reason == "" {
		writeError(w, http.StatusUnprocessableEntity, "close_reason_required", "close_reason is required")
		return
	}

	// Must have latest verification passed
	var latestStatus string
	err = s.db.QueryRow(`SELECT status FROM verifications WHERE case_id = ? ORDER BY round_no DESC LIMIT 1`, c.ID).Scan(&latestStatus)
	if err != nil || latestStatus != model.VerifyPassed {
		writeError(w, http.StatusUnprocessableEntity, "verification_not_passed", "最新一轮效果验证尚未通过，禁止关闭质量单")
		return
	}

	// Ensure all active CAPA actions are completed
	var openCAPA int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM capa_actions WHERE case_id = ? AND status NOT IN ('completed','cancelled')`, c.ID).Scan(&openCAPA)
	if openCAPA > 0 {
		writeError(w, http.StatusUnprocessableEntity, "open_capa_remaining", "仍有未完成的 CAPA 行动，禁止关闭")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	if req.Version > 0 && req.Version != c.Version {
		writeError(w, http.StatusConflict, "version_conflict", "Case version conflict")
		return
	}
	res, err := tx.Exec(`
		UPDATE q_cases
		SET status = 'closed', close_reason = ?, closed_by = ?, closed_by_name = ?, closed_at = ?,
		    reviewer_id = ?, reviewer_name = ?, version = version + 1, updated_at = ?
		WHERE id = ? AND version = ?`,
		reason, u.ID, u.Nickname, now, u.ID, u.Nickname, now, c.ID, c.Version,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "version_conflict", "Case version conflict")
		return
	}

	_ = appendEventTx(tx, c.ID, "case.closed", u,
		map[string]any{"status": c.Status},
		map[string]any{"status": model.StatusClosed, "closed_by": u.Nickname, "close_reason": reason},
		reason, r.Header.Get("X-Request-Id"),
	)
	_ = enqueueOutboxTx(tx, "qms.case.closed", "case", c.ID, map[string]any{
		"case_no": c.CaseNo, "closed_by": u.Nickname, "close_reason": reason,
	})

	resp := map[string]any{
		"id":             c.ID,
		"case_no":        c.CaseNo,
		"status":         model.StatusClosed,
		"closed_by":      u.ID,
		"closed_by_name": u.Nickname,
		"closed_at":      now,
		"close_reason":   reason,
		"version":        c.Version + 1,
	}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusOK, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleReopenCase(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality engineers or administrators can reopen closed cases")
		return
	}
	c, err := s.getCaseByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Quality case not found")
		return
	}
	if !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	if c.Status != model.StatusClosed && c.Status != model.StatusRejected {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "Only closed or rejected cases can be reopened")
		return
	}

	var req struct {
		ReopenReason string `json:"reopen_reason"`
		Version      int    `json:"version"`
	}
	rawBody, err := readJSONBody(r, &req)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	idemKey, payloadHash, handled := s.checkIdempotency(w, r, u, rawBody)
	if handled {
		return
	}
	reason := strings.TrimSpace(req.ReopenReason)
	if reason == "" {
		writeError(w, http.StatusUnprocessableEntity, "reopen_reason_required", "reopen_reason is required")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	if req.Version > 0 && req.Version != c.Version {
		writeError(w, http.StatusConflict, "version_conflict", "Case version conflict")
		return
	}
	res, err := tx.Exec(`
		UPDATE q_cases
		SET status = 'reopened', reopen_count = reopen_count + 1, reopen_reason = ?,
		    close_reason = '', closed_by = 0, closed_by_name = '', closed_at = '',
		    version = version + 1, updated_at = ?
		WHERE id = ? AND version = ?`,
		reason, now, c.ID, c.Version,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "version_conflict", "Case version conflict")
		return
	}

	_ = appendEventTx(tx, c.ID, "case.reopened", u,
		map[string]any{"status": c.Status, "reopen_count": c.ReopenCount},
		map[string]any{"status": model.StatusReopened, "reopen_count": c.ReopenCount + 1, "reopen_reason": reason},
		reason, r.Header.Get("X-Request-Id"),
	)
	_ = enqueueOutboxTx(tx, "qms.case.reopened", "case", c.ID, map[string]any{
		"case_no": c.CaseNo, "reopen_count": c.ReopenCount + 1, "reason": reason,
	})

	resp := map[string]any{
		"id":            c.ID,
		"case_no":       c.CaseNo,
		"status":        model.StatusReopened,
		"reopen_count":  c.ReopenCount + 1,
		"reopen_reason": reason,
		"version":       c.Version + 1,
	}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusOK, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleRejectCase(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality engineers or administrators can reject cases")
		return
	}
	c, err := s.getCaseByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Quality case not found")
		return
	}
	if !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	if c.Status != model.StatusNew && c.Status != model.StatusTriaged {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "Only new or triaged cases can be rejected")
		return
	}
	var req struct {
		RejectReason string `json:"reject_reason"`
		Version      int    `json:"version"`
	}
	rawBody, err := readJSONBody(r, &req)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	idemKey, payloadHash, handled := s.checkIdempotency(w, r, u, rawBody)
	if handled {
		return
	}
	reason := strings.TrimSpace(req.RejectReason)
	if reason == "" {
		writeError(w, http.StatusUnprocessableEntity, "reject_reason_required", "reject_reason is required")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()
	if req.Version > 0 && req.Version != c.Version {
		writeError(w, http.StatusConflict, "version_conflict", "Case version conflict")
		return
	}
	res, err := tx.Exec(`UPDATE q_cases SET status = 'rejected', reject_reason = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`,
		reason, now, c.ID, c.Version)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "version_conflict", "Case version conflict")
		return
	}
	_ = appendEventTx(tx, c.ID, "case.rejected", u, map[string]any{"status": c.Status}, map[string]any{"status": "rejected"}, reason, r.Header.Get("X-Request-Id"))
	resp := map[string]any{"id": c.ID, "case_no": c.CaseNo, "status": model.StatusRejected, "reject_reason": reason, "version": c.Version + 1}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusOK, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleCreateComment(w http.ResponseWriter, r *http.Request, u *model.User) {
	c, err := s.getCaseByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Quality case not found")
		return
	}
	if !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	var req struct {
		Content string `json:"content"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	content := strings.TrimSpace(req.Content)
	if content == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "content is required")
		return
	}
	id := uuid.NewString()
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = s.db.Exec(
		`INSERT INTO case_comments (id, case_id, content, author_id, author_name, author_avatar, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		id, c.ID, content, u.ID, u.Nickname, u.Avatar, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"comment": model.CaseComment{
			ID: id, CaseID: c.ID, Content: content, AuthorID: u.ID, AuthorName: u.Nickname, AuthorAvatar: u.Avatar, CreatedAt: now,
		},
	})
}

func (s *Server) handleCreateLink(w http.ResponseWriter, r *http.Request, u *model.User) {
	c, err := s.getCaseByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Quality case not found")
		return
	}
	if !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	var req struct {
		LinkedCaseID string `json:"linked_case_id"`
		LinkType     string `json:"link_type"`
		Reason       string `json:"reason"`
		Confirmed    bool   `json:"confirmed"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	target, err := s.getCaseByIDOrNo(strings.TrimSpace(req.LinkedCaseID))
	if err != nil {
		writeError(w, http.StatusNotFound, "linked_not_found", "Linked case not found")
		return
	}
	if target.ID == c.ID {
		writeError(w, http.StatusUnprocessableEntity, "self_link", "Cannot link a case to itself")
		return
	}
	lt := strings.TrimSpace(req.LinkType)
	if lt == "" {
		lt = "related"
	}
	id := uuid.NewString()
	now := time.Now().UTC().Format(time.RFC3339)
	conf := 0
	if req.Confirmed {
		conf = 1
	}
	_, err = s.db.Exec(
		`INSERT INTO case_links (id, case_id, linked_case_id, link_type, reason, confirmed, created_by, created_by_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(case_id, linked_case_id, link_type) DO UPDATE SET confirmed=excluded.confirmed, reason=excluded.reason`,
		id, c.ID, target.ID, lt, strings.TrimSpace(req.Reason), conf, u.ID, u.Nickname, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"link": model.CaseLink{
			ID: id, CaseID: c.ID, LinkedCaseID: target.ID, LinkedCaseNo: target.CaseNo,
			LinkedTitle: target.Title, LinkedStatus: target.Status, LinkType: lt,
			Reason: strings.TrimSpace(req.Reason), Confirmed: req.Confirmed,
			CreatedBy: u.ID, CreatedByName: u.Nickname, CreatedAt: now,
		},
	})
}

// --- Sub-resource Loaders ---

func (s *Server) loadCaseSources(caseID string) []model.CaseSource {
	rows, err := s.db.Query(`SELECT id, case_id, source_system, external_id, external_version, summary, payload_json, created_at FROM case_sources WHERE case_id = ? ORDER BY created_at DESC`, caseID)
	if err != nil {
		return []model.CaseSource{}
	}
	defer rows.Close()
	out := []model.CaseSource{}
	for rows.Next() {
		var x model.CaseSource
		if rows.Scan(&x.ID, &x.CaseID, &x.SourceSystem, &x.ExternalID, &x.ExternalVersion, &x.Summary, &x.PayloadJSON, &x.CreatedAt) == nil {
			out = append(out, x)
		}
	}
	return out
}

func (s *Server) loadCaseContainments(caseID string) []model.Containment {
	rows, err := s.db.Query(`
		SELECT id, case_id, action_type, scope_object, scope_detail, quarantined_qty, released_qty, scrapped_qty, remaining_qty,
			unit, owner_id, owner_name, status, evidence_note, due_at, version, created_by, created_by_name, created_at, updated_at
		FROM containments WHERE case_id = ? ORDER BY created_at ASC`, caseID)
	if err != nil {
		return []model.Containment{}
	}
	defer rows.Close()
	out := []model.Containment{}
	for rows.Next() {
		var x model.Containment
		if rows.Scan(&x.ID, &x.CaseID, &x.ActionType, &x.ScopeObject, &x.ScopeDetail, &x.QuarantinedQty, &x.ReleasedQty, &x.ScrappedQty, &x.RemainingQty,
			&x.Unit, &x.OwnerID, &x.OwnerName, &x.Status, &x.EvidenceNote, &x.DueAt, &x.Version, &x.CreatedBy, &x.CreatedByName, &x.CreatedAt, &x.UpdatedAt) == nil {
			out = append(out, x)
		}
	}
	return out
}

func (s *Server) loadCaseRootCauses(caseID string) []model.RootCauseFinding {
	rows, err := s.db.Query(`
		SELECT id, case_id, method, category, summary, whys_json, measurements_json, interviews_json, evidence_refs_json,
			revision, is_confirmed, created_by, created_by_name, created_at, updated_at
		FROM root_cause_findings WHERE case_id = ? ORDER BY created_at DESC`, caseID)
	if err != nil {
		return []model.RootCauseFinding{}
	}
	defer rows.Close()
	out := []model.RootCauseFinding{}
	for rows.Next() {
		var x model.RootCauseFinding
		var wj, mj, ij, ej string
		var conf int
		if rows.Scan(&x.ID, &x.CaseID, &x.Method, &x.Category, &x.Summary, &wj, &mj, &ij, &ej,
			&x.Revision, &conf, &x.CreatedBy, &x.CreatedByName, &x.CreatedAt, &x.UpdatedAt) == nil {
			_ = json.Unmarshal([]byte(wj), &x.Whys)
			_ = json.Unmarshal([]byte(mj), &x.Measurements)
			_ = json.Unmarshal([]byte(ij), &x.Interviews)
			_ = json.Unmarshal([]byte(ej), &x.EvidenceRefs)
			if x.Whys == nil {
				x.Whys = []string{}
			}
			if x.Measurements == nil {
				x.Measurements = []string{}
			}
			if x.Interviews == nil {
				x.Interviews = []string{}
			}
			if x.EvidenceRefs == nil {
				x.EvidenceRefs = []string{}
			}
			x.IsConfirmed = conf != 0
			out = append(out, x)
		}
	}
	return out
}

func (s *Server) loadCaseActions(caseID string) []model.CAPAAction {
	rows, err := s.db.Query(`
		SELECT id, case_id, action_no, action_type, title, description, depends_on_ids_json,
			owner_id, owner_name, due_date, status, completion_note, evidence_note,
			completed_by, completed_by_name, completed_at, version, created_by, created_at, updated_at
		FROM capa_actions WHERE case_id = ? ORDER BY action_no ASC, created_at ASC`, caseID)
	if err != nil {
		return []model.CAPAAction{}
	}
	defer rows.Close()
	out := []model.CAPAAction{}
	for rows.Next() {
		var x model.CAPAAction
		var dj string
		if rows.Scan(&x.ID, &x.CaseID, &x.ActionNo, &x.ActionType, &x.Title, &x.Description, &dj,
			&x.OwnerID, &x.OwnerName, &x.DueDate, &x.Status, &x.CompletionNote, &x.EvidenceNote,
			&x.CompletedBy, &x.CompletedByName, &x.CompletedAt, &x.Version, &x.CreatedBy, &x.CreatedAt, &x.UpdatedAt) == nil {
			_ = json.Unmarshal([]byte(dj), &x.DependsOnIDs)
			if x.DependsOnIDs == nil {
				x.DependsOnIDs = []string{}
			}
			out = append(out, x)
		}
	}
	return out
}

func (s *Server) loadCaseVerifications(caseID string) []model.Verification {
	rows, err := s.db.Query(`
		SELECT id, case_id, round_no, plan_sample_size, observation_window_days, pass_threshold_bps,
			sampling_method, criteria_note, status, observed_qty, pass_qty, fail_qty, invalid_qty,
			pass_rate_bps, result_note, verifier_id, verifier_name, planned_by, planned_at, verified_at
		FROM verifications WHERE case_id = ? ORDER BY round_no DESC`, caseID)
	if err != nil {
		return []model.Verification{}
	}
	defer rows.Close()
	out := []model.Verification{}
	for rows.Next() {
		var x model.Verification
		if rows.Scan(&x.ID, &x.CaseID, &x.RoundNo, &x.PlanSampleSize, &x.ObservationWindowDays, &x.PassThresholdBps,
			&x.SamplingMethod, &x.CriteriaNote, &x.Status, &x.ObservedQty, &x.PassQty, &x.FailQty, &x.InvalidQty,
			&x.PassRateBps, &x.ResultNote, &x.VerifierID, &x.VerifierName, &x.PlannedBy, &x.PlannedAt, &x.VerifiedAt) == nil {
			x.PassThresholdPct = float64(x.PassThresholdBps) / 100.0
			x.PassRatePct = float64(x.PassRateBps) / 100.0
			out = append(out, x)
		}
	}
	return out
}

func (s *Server) loadCaseLinks(caseID string) []model.CaseLink {
	rows, err := s.db.Query(`
		SELECT l.id, l.case_id, l.linked_case_id, c.case_no, c.title, c.status, l.link_type, l.reason, l.confirmed, l.created_by, l.created_by_name, l.created_at
		FROM case_links l
		JOIN q_cases c ON c.id = l.linked_case_id
		WHERE l.case_id = ?
		UNION ALL
		SELECT l.id, l.linked_case_id, l.case_id, c.case_no, c.title, c.status, l.link_type, l.reason, l.confirmed, l.created_by, l.created_by_name, l.created_at
		FROM case_links l
		JOIN q_cases c ON c.id = l.case_id
		WHERE l.linked_case_id = ?
		ORDER BY created_at DESC`, caseID, caseID)
	if err != nil {
		return []model.CaseLink{}
	}
	defer rows.Close()
	out := []model.CaseLink{}
	for rows.Next() {
		var x model.CaseLink
		var conf int
		if rows.Scan(&x.ID, &x.CaseID, &x.LinkedCaseID, &x.LinkedCaseNo, &x.LinkedTitle, &x.LinkedStatus,
			&x.LinkType, &x.Reason, &conf, &x.CreatedBy, &x.CreatedByName, &x.CreatedAt) == nil {
			x.Confirmed = conf != 0
			out = append(out, x)
		}
	}
	return out
}

func (s *Server) loadCaseComments(caseID string) []model.CaseComment {
	rows, err := s.db.Query(`SELECT id, case_id, content, author_id, author_name, author_avatar, created_at FROM case_comments WHERE case_id = ? ORDER BY created_at ASC`, caseID)
	if err != nil {
		return []model.CaseComment{}
	}
	defer rows.Close()
	out := []model.CaseComment{}
	for rows.Next() {
		var x model.CaseComment
		if rows.Scan(&x.ID, &x.CaseID, &x.Content, &x.AuthorID, &x.AuthorName, &x.AuthorAvatar, &x.CreatedAt) == nil {
			out = append(out, x)
		}
	}
	return out
}

func (s *Server) loadCaseEvents(caseID string) []model.CaseEvent {
	rows, err := s.db.Query(`SELECT id, case_id, event_type, actor_id, actor_name, before_json, after_json, reason, request_id, created_at FROM case_events WHERE case_id = ? ORDER BY created_at DESC LIMIT 100`, caseID)
	if err != nil {
		return []model.CaseEvent{}
	}
	defer rows.Close()
	out := []model.CaseEvent{}
	for rows.Next() {
		var x model.CaseEvent
		if rows.Scan(&x.ID, &x.CaseID, &x.EventType, &x.ActorID, &x.ActorName, &x.BeforeJSON, &x.AfterJSON, &x.Reason, &x.RequestID, &x.CreatedAt) == nil {
			out = append(out, x)
		}
	}
	return out
}

func (s *Server) loadCaseAttachments(caseID string) []model.Attachment {
	rows, err := s.db.Query(`SELECT id, case_id, entity_type, entity_id, file_name, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, created_at FROM attachments WHERE case_id = ? ORDER BY created_at DESC`, caseID)
	if err != nil {
		return []model.Attachment{}
	}
	defer rows.Close()
	out := []model.Attachment{}
	for rows.Next() {
		var x model.Attachment
		if rows.Scan(&x.ID, &x.CaseID, &x.EntityType, &x.EntityID, &x.FileName, &x.MimeType, &x.SizeBytes, &x.SHA256, &x.UploadedBy, &x.UploadedByName, &x.CreatedAt) == nil {
			out = append(out, x)
		}
	}
	return out
}
