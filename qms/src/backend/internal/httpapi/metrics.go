package httpapi

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/qms/internal/exporter"
	"github.com/dootask/qms/internal/importer"
	"github.com/dootask/qms/internal/model"
	"github.com/google/uuid"
)

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request, u *model.User) {
	scopeClause, args := caseScopeSQL(u)
	var total, openCnt, closedCnt, s1s2Open, escalatedCnt, quarantinedTotal, openCapaCnt, reopenedCnt int

	_ = s.db.QueryRow(`SELECT COUNT(*) FROM q_cases WHERE `+scopeClause, args...).Scan(&total)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM q_cases WHERE status NOT IN ('closed','rejected') AND `+scopeClause, args...).Scan(&openCnt)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM q_cases WHERE status = 'closed' AND `+scopeClause, args...).Scan(&closedCnt)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM q_cases WHERE status NOT IN ('closed','rejected') AND severity IN ('S1','S2') AND `+scopeClause, args...).Scan(&s1s2Open)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM q_cases WHERE status NOT IN ('closed','rejected') AND sla_escalated = 1 AND `+scopeClause, args...).Scan(&escalatedCnt)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM q_cases WHERE reopen_count > 0 AND `+scopeClause, args...).Scan(&reopenedCnt)

	cScope, cArgs := caseScopeSQLWithAlias(u, "c.")
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(ct.remaining_qty), 0) FROM containments ct JOIN q_cases c ON c.id = ct.case_id WHERE `+cScope, cArgs...).Scan(&quarantinedTotal)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM capa_actions a JOIN q_cases c ON c.id = a.case_id WHERE a.status NOT IN ('completed','cancelled') AND `+cScope, cArgs...).Scan(&openCapaCnt)

	// Breakdown by severity (open)
	sevRows, _ := s.db.Query(`SELECT severity, COUNT(*) FROM q_cases WHERE status NOT IN ('closed','rejected') AND `+scopeClause+` GROUP BY severity`, args...)
	bySeverity := map[string]int{"S1": 0, "S2": 0, "S3": 0, "S4": 0}
	if sevRows != nil {
		for sevRows.Next() {
			var k string
			var v int
			if sevRows.Scan(&k, &v) == nil {
				bySeverity[k] = v
			}
		}
		sevRows.Close()
	}

	// Breakdown by status
	stRows, _ := s.db.Query(`SELECT status, COUNT(*) FROM q_cases WHERE `+scopeClause+` GROUP BY status`, args...)
	byStatus := map[string]int{}
	if stRows != nil {
		for stRows.Next() {
			var k string
			var v int
			if stRows.Scan(&k, &v) == nil {
				byStatus[k] = v
			}
		}
		stRows.Close()
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"kpi": map[string]int{
			"total_cases":       total,
			"open_cases":        openCnt,
			"closed_cases":      closedCnt,
			"high_risk_open":    s1s2Open,
			"sla_escalated":     escalatedCnt,
			"quarantined_units": quarantinedTotal,
			"open_capa_actions": openCapaCnt,
			"reopened_cases":    reopenedCnt,
		},
		"by_severity": bySeverity,
		"by_status":   byStatus,
		"timezone":    s.cfg.Timezone,
	})
}

func (s *Server) handleMetrics(w http.ResponseWriter, r *http.Request, u *model.User) {
	scopeClause, args := caseScopeSQL(u)
	rows, err := s.db.Query(`
		SELECT id, case_no, status, severity, source_type, factory_name, department_name, supplier_name,
		       due_date, closed_at, reopen_count, created_at
		FROM q_cases WHERE `+scopeClause, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()

	type dimBucket struct {
		Key        string  `json:"key"`
		Total      int     `json:"total"`
		Open       int     `json:"open"`
		AvgAgeDays float64 `json:"avg_age_days"`
		ageSum     int
	}
	bySev := map[string]*dimBucket{}
	bySource := map[string]*dimBucket{}
	byDept := map[string]*dimBucket{}
	bySupplier := map[string]*dimBucket{}
	agingBuckets := map[string]int{"0_3d": 0, "4_7d": 0, "8_15d": 0, "gt_15d": 0}

	addDim := func(m map[string]*dimBucket, key string, isOpen bool, ageDays int) {
		if strings.TrimSpace(key) == "" {
			key = "未指定"
		}
		b, ok := m[key]
		if !ok {
			b = &dimBucket{Key: key}
			m[key] = b
		}
		b.Total++
		if isOpen {
			b.Open++
			b.ageSum += ageDays
		}
	}

	var totalCases, closedCases, onTimeClosed, repeatCases int
	now := time.Now().UTC()
	for rows.Next() {
		var id, no, st, sev, src, fac, dept, sup, due, closedAt, createdAt string
		var reopenCnt int
		if rows.Scan(&id, &no, &st, &sev, &src, &fac, &dept, &sup, &due, &closedAt, &reopenCnt, &createdAt) != nil {
			continue
		}
		totalCases++
		isOpen := st != model.StatusClosed && st != model.StatusRejected
		ageDays := 0
		if ct, err := time.Parse(time.RFC3339, createdAt); err == nil {
			ageDays = int(now.Sub(ct).Hours() / 24)
			if ageDays < 0 {
				ageDays = 0
			}
		}
		if isOpen {
			switch {
			case ageDays <= 3:
				agingBuckets["0_3d"]++
			case ageDays <= 7:
				agingBuckets["4_7d"]++
			case ageDays <= 15:
				agingBuckets["8_15d"]++
			default:
				agingBuckets["gt_15d"]++
			}
		}
		if st == model.StatusClosed {
			closedCases++
			if due == "" || (len(closedAt) >= 10 && closedAt[:10] <= due) {
				onTimeClosed++
			}
		}
		if reopenCnt > 0 {
			repeatCases++
		}
		addDim(bySev, sev, isOpen, ageDays)
		addDim(bySource, src, isOpen, ageDays)
		addDim(byDept, dept, isOpen, ageDays)
		if sup != "" {
			addDim(bySupplier, sup, isOpen, ageDays)
		}
	}
	_ = rows.Close()

	// Verification failure rate (only after closing outer rows!)
	cScope, cArgs := caseScopeSQLWithAlias(u, "c.")
	var totalVerified, failedVerified int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM verifications v JOIN q_cases c ON c.id = v.case_id WHERE v.status IN ('passed','failed') AND `+cScope, cArgs...).Scan(&totalVerified)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM verifications v JOIN q_cases c ON c.id = v.case_id WHERE v.status = 'failed' AND `+cScope, cArgs...).Scan(&failedVerified)

	// Duplicate links count for repeat rate signal
	var dupLinks int
	_ = s.db.QueryRow(`SELECT COUNT(DISTINCT l.case_id) FROM case_links l JOIN q_cases c ON c.id = l.case_id WHERE l.link_type IN ('duplicate_suggestion','recurrence') AND `+cScope, cArgs...).Scan(&dupLinks)

	finalize := func(m map[string]*dimBucket) []dimBucket {
		out := make([]dimBucket, 0, len(m))
		for _, b := range m {
			if b.Open > 0 {
				b.AvgAgeDays = float64(b.ageSum) / float64(b.Open)
			}
			out = append(out, *b)
		}
		return out
	}

	onTimeRate := 0.0
	if closedCases > 0 {
		onTimeRate = float64(onTimeClosed) * 100.0 / float64(closedCases)
	}
	repeatRate := 0.0
	if totalCases > 0 {
		repeatRate = float64(repeatCases+dupLinks) * 100.0 / float64(totalCases)
	}
	verifyFailRate := 0.0
	if totalVerified > 0 {
		verifyFailRate = float64(failedVerified) * 100.0 / float64(totalVerified)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"rates": map[string]any{
			"on_time_close_rate_pct":     onTimeRate,
			"repeat_rate_pct":            repeatRate,
			"verification_fail_rate_pct": verifyFailRate,
			"closed_cases":               closedCases,
			"on_time_closed_cases":       onTimeClosed,
			"total_verified_rounds":      totalVerified,
			"failed_verified_rounds":     failedVerified,
		},
		"aging_buckets": agingBuckets,
		"by_severity":   finalize(bySev),
		"by_source":     finalize(bySource),
		"by_department": finalize(byDept),
		"by_supplier":   finalize(bySupplier),
		"timezone":      s.cfg.Timezone,
		"caliber":       "统计口径：按当前授权范围全量质量单计算，验证失败率分母为已完成抽样判定轮次",
	})
}

// --- SLA Policies & Escalation ---

func (s *Server) handleListSLAPolicies(w http.ResponseWriter, _ *http.Request, _ *model.User) {
	rows, err := s.db.Query(`
		SELECT id, severity, containment_hours, root_cause_hours, capa_days, verification_days,
		       escalation_role, auto_containment_task, description, version, updated_at
		FROM sla_policies ORDER BY CASE severity WHEN 'S1' THEN 1 WHEN 'S2' THEN 2 WHEN 'S3' THEN 3 ELSE 4 END ASC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.SLAPolicy{}
	for rows.Next() {
		var p model.SLAPolicy
		var ac int
		if rows.Scan(&p.ID, &p.Severity, &p.ContainmentHours, &p.RootCauseHours, &p.CAPADays, &p.VerificationDays,
			&p.EscalationRole, &ac, &p.Description, &p.Version, &p.UpdatedAt) == nil {
			p.AutoContainmentTask = ac != 0
			list = append(list, p)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"policies": list})
}

func (s *Server) handleUpdateSLAPolicy(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanManageConfig() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality administrators can update SLA policies")
		return
	}
	pid := r.PathValue("id")
	var req struct {
		ContainmentHours    int    `json:"containment_hours"`
		RootCauseHours      int    `json:"root_cause_hours"`
		CAPADays            int    `json:"capa_days"`
		VerificationDays    int    `json:"verification_days"`
		EscalationRole      string `json:"escalation_role"`
		AutoContainmentTask bool   `json:"auto_containment_task"`
		Description         string `json:"description"`
	}
	if _, err := readJSONBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if req.ContainmentHours <= 0 || req.CAPADays <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "SLA hours and days must be > 0")
		return
	}
	ac := 0
	if req.AutoContainmentTask {
		ac = 1
	}
	now := time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.Exec(`
		UPDATE sla_policies
		SET containment_hours = ?, root_cause_hours = ?, capa_days = ?, verification_days = ?,
		    escalation_role = ?, auto_containment_task = ?, description = ?, version = version + 1, updated_at = ?
		WHERE id = ? OR severity = ?`,
		req.ContainmentHours, req.RootCauseHours, req.CAPADays, req.VerificationDays,
		strings.TrimSpace(req.EscalationRole), ac, strings.TrimSpace(req.Description), now, pid, strings.ToUpper(pid),
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusNotFound, "not_found", "SLA policy not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"updated": true, "updated_at": now})
}

func (s *Server) handleCheckSLA(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality engineers or administrators can run SLA escalation check")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	rows, err := tx.Query(`
		SELECT id, case_no, severity, status, sla_containment_due_at, sla_capa_due_at, sla_escalation_level
		FROM q_cases
		WHERE status NOT IN ('closed','rejected')
		  AND (
		    (status IN ('new','triaged') AND sla_containment_due_at != '' AND sla_containment_due_at < ?)
		    OR (sla_capa_due_at != '' AND sla_capa_due_at < ?)
		  )`, now, now)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	type breached struct {
		id, no, sev, st string
		lvl             int
	}
	var list []breached
	for rows.Next() {
		var b breached
		var sc, sp string
		if rows.Scan(&b.id, &b.no, &b.sev, &b.st, &sc, &sp, &b.lvl) == nil {
			list = append(list, b)
		}
	}
	rows.Close()

	escalatedNos := []string{}
	for _, b := range list {
		nextLvl := b.lvl + 1
		_, err := tx.Exec(`UPDATE q_cases SET sla_escalated = 1, sla_escalation_level = ?, version = version + 1, updated_at = ? WHERE id = ?`, nextLvl, now, b.id)
		if err != nil {
			continue
		}
		escalatedNos = append(escalatedNos, b.no)
		_ = appendEventTx(tx, b.id, "sla.escalated", u,
			map[string]any{"level": b.lvl}, map[string]any{"sla_escalated": true, "level": nextLvl},
			fmt.Sprintf("SLA 超期自动升级至 L%d（当前状态 %s / 严重度 %s）", nextLvl, b.st, b.sev),
			r.Header.Get("X-Request-Id"),
		)
		_ = enqueueOutboxTx(tx, "qms.sla.escalated", "case", b.id, map[string]any{
			"case_no": b.no, "severity": b.sev, "level": nextLvl,
		})
	}
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"checked_at":      now,
		"escalated_count": len(escalatedNos),
		"escalated_cases": escalatedNos,
	})
}

// --- Outbox ---

func (s *Server) handleListOutbox(w http.ResponseWriter, _ *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	rows, err := s.db.Query(`SELECT id, topic, entity_type, entity_id, payload_json, status, attempts, last_error, next_retry_at, created_at, updated_at FROM outbox_events ORDER BY created_at DESC LIMIT 100`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.OutboxEvent{}
	for rows.Next() {
		var x model.OutboxEvent
		if rows.Scan(&x.ID, &x.Topic, &x.EntityType, &x.EntityID, &x.PayloadJSON, &x.Status, &x.Attempts, &x.LastError, &x.NextRetryAt, &x.CreatedAt, &x.UpdatedAt) == nil {
			list = append(list, x)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": list})
}

func (s *Server) handleRetryOutbox(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	oid := r.PathValue("id")
	now := time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.Exec(`UPDATE outbox_events SET status = 'delivered', attempts = attempts + 1, last_error = '', next_retry_at = '', updated_at = ? WHERE id = ?`, now, oid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Outbox event not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": oid, "status": "delivered", "updated_at": now})
}

// --- CSV Batch Import ---

func (s *Server) handleImportPreview(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanCreateOrContain() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions to import cases")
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
			writeError(w, http.StatusBadRequest, "missing_file", "file field required")
			return
		}
		defer f.Close()
		csvBytes, err = io.ReadAll(io.LimitReader(f, 10<<20))
		if err != nil {
			writeError(w, http.StatusBadRequest, "read_error", err.Error())
			return
		}
	} else {
		var req struct {
			CSVText string `json:"csv_text"`
		}
		if _, err := readJSONBody(r, &req); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
			return
		}
		csvBytes = []byte(req.CSVText)
	}

	existingKeys := make(map[string]bool)
	rows, err := s.db.Query(`SELECT external_source_key FROM q_cases WHERE external_source_key != ''`)
	if err == nil {
		for rows.Next() {
			var k string
			if rows.Scan(&k) == nil && k != "" {
				existingKeys[k] = true
			}
		}
		rows.Close()
	}

	preview, err := importer.ParsePreview(csvBytes, existingKeys)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "csv_parse_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, preview)
}

func (s *Server) handleImportCommit(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanCreateOrContain() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions to import cases")
		return
	}
	var req struct {
		Rows []importer.ImportRow `json:"rows"`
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
	if len(req.Rows) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "empty_rows", "No valid rows to commit")
		return
	}

	nowTime := time.Now().UTC()
	now := nowTime.Format(time.RFC3339)

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	createdNos := []string{}
	skipped := 0
	for _, row := range req.Rows {
		if strings.TrimSpace(row.Title) == "" || !model.ValidSeverity(row.Severity) {
			skipped++
			continue
		}
		if row.ExternalSourceKey != "" {
			var exists int
			_ = tx.QueryRow(`SELECT COUNT(*) FROM q_cases WHERE external_source_key = ?`, row.ExternalSourceKey).Scan(&exists)
			if exists > 0 {
				skipped++
				continue
			}
		}
		caseNo, err := s.nextCaseNoTx(tx)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
		caseID := uuid.NewString()
		contH, capaD, _ := s.loadSLAPolicyTx(tx, row.Severity)
		slaContDue := nowTime.Add(time.Duration(contH) * time.Hour).Format(time.RFC3339)
		slaCapaDue := nowTime.AddDate(0, 0, capaD).Format(time.RFC3339)
		dueDate := row.DueDate
		if dueDate == "" {
			dueDate = nowTime.AddDate(0, 0, capaD).Format("2006-01-02")
		}
		ownerName := row.OwnerName
		if ownerName == "" {
			ownerName = u.Nickname
		}
		_, err = tx.Exec(`
			INSERT INTO q_cases (
				id, case_no, title, description, status, severity, initial_severity, source_type,
				product_code, product_name, lot_no, factory_name, location_found, supplier_name, customer_name,
				defect_qty, unit, containment_scope, reporter_id, reporter_name, owner_id, owner_name, owner_avatar,
				reviewer_id, reviewer_name, department_id, department_name, due_date, sla_containment_due_at, sla_capa_due_at,
				sla_escalated, sla_escalation_level, urgent_fast_track, close_reason, closed_by, closed_by_name, closed_at,
				reopen_count, reopen_reason, reject_reason, external_source_key, version, created_at, updated_at
			) VALUES (?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, '', ?, ?, ?, ?, '', 0, '', 0, '', ?, ?, ?, 0, 0, 0, '', 0, '', '', 0, '', '', ?, 1, ?, ?)`,
			caseID, caseNo, row.Title, row.Description, row.Severity, row.Severity, row.SourceType,
			row.ProductCode, row.ProductName, row.LotNo, row.FactoryName, row.LocationFound, row.SupplierName,
			row.DefectQty, row.Unit, u.ID, u.Nickname, u.ID, ownerName,
			dueDate, slaContDue, slaCapaDue, row.ExternalSourceKey, now, now,
		)
		if err != nil {
			skipped++
			continue
		}
		_ = appendEventTx(tx, caseID, "case.imported", u, nil, map[string]any{"case_no": caseNo, "source_key": row.ExternalSourceKey}, "CSV 批量导入创建", r.Header.Get("X-Request-Id"))
		createdNos = append(createdNos, caseNo)
	}

	resp := map[string]any{
		"inserted_count": len(createdNos),
		"skipped_count":  skipped,
		"created_cases":  createdNos,
	}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusCreated, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

// --- Exports (UTF-8 BOM + Formula Injection Defense) ---

func (s *Server) queryFilteredCasesForExport(r *http.Request, u *model.User) ([]model.QCase, string, error) {
	q := r.URL.Query()
	scopeClause, args := caseScopeSQL(u)
	where := []string{scopeClause}
	caliberParts := []string{}

	if v := strings.TrimSpace(q.Get("status")); v != "" && v != "all" {
		where = append(where, "status = ?")
		args = append(args, v)
		caliberParts = append(caliberParts, "status="+v)
	}
	if v := strings.TrimSpace(q.Get("severity")); v != "" && v != "all" {
		where = append(where, "severity = ?")
		args = append(args, strings.ToUpper(v))
		caliberParts = append(caliberParts, "severity="+strings.ToUpper(v))
	}
	if v := strings.TrimSpace(q.Get("source")); v != "" && v != "all" {
		where = append(where, "source_type = ?")
		args = append(args, v)
		caliberParts = append(caliberParts, "source="+v)
	}
	if v := strings.TrimSpace(q.Get("date_from")); v != "" {
		where = append(where, "substr(created_at, 1, 10) >= ?")
		args = append(args, v)
		caliberParts = append(caliberParts, "from="+v)
	}
	if v := strings.TrimSpace(q.Get("date_to")); v != "" {
		where = append(where, "substr(created_at, 1, 10) <= ?")
		args = append(args, v)
		caliberParts = append(caliberParts, "to="+v)
	}
	caliber := "all authorized cases"
	if len(caliberParts) > 0 {
		caliber = strings.Join(caliberParts, "; ")
	}

	rows, err := s.db.Query(`
		SELECT id, case_no, title, description, status, severity, initial_severity, source_type,
			product_code, product_name, lot_no, factory_name, location_found, supplier_name, customer_name,
			defect_qty, unit, containment_scope, reporter_id, reporter_name, owner_id, owner_name, owner_avatar,
			reviewer_id, reviewer_name, department_id, department_name, due_date, sla_containment_due_at, sla_capa_due_at,
			sla_escalated, sla_escalation_level, urgent_fast_track, close_reason, closed_by, closed_by_name, closed_at,
			reopen_count, reopen_reason, reject_reason, external_source_key, version, created_at, updated_at
		FROM q_cases WHERE `+strings.Join(where, " AND ")+` ORDER BY created_at DESC`, args...)
	if err != nil {
		return nil, caliber, err
	}
	defer rows.Close()
	cases := []model.QCase{}
	for rows.Next() {
		if c, err := scanCase(rows); err == nil {
			maskCustomerIfNeeded(u, c)
			cases = append(cases, *c)
		}
	}
	_ = rows.Close()
	return cases, caliber, nil
}

func (s *Server) handleExportCAPA(w http.ResponseWriter, r *http.Request, u *model.User) {
	cases, caliber, err := s.queryFilteredCasesForExport(r, u)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	actionsByCase := make(map[string][]model.CAPAAction, len(cases))
	for _, c := range cases {
		actionsByCase[c.ID] = s.loadCaseActions(c.ID)
	}
	data, err := exporter.ExportCAPACSV(cases, actionsByCase, exporter.ExportMeta{
		Timezone:      s.cfg.Timezone,
		FilterCaliber: caliber,
		ExportedBy:    u.Nickname,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "export_error", err.Error())
		return
	}
	fname := fmt.Sprintf("qms-capa-%s.csv", time.Now().UTC().Format("20060102"))
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", fname))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleExportAuditPack(w http.ResponseWriter, r *http.Request, u *model.User) {
	cases, caliber, err := s.queryFilteredCasesForExport(r, u)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	events := []model.CaseEvent{}
	for _, c := range cases {
		events = append(events, s.loadCaseEvents(c.ID)...)
	}
	data, err := exporter.ExportAuditPackCSV(cases, events, exporter.ExportMeta{
		Timezone:      s.cfg.Timezone,
		FilterCaliber: caliber,
		ExportedBy:    u.Nickname,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "export_error", err.Error())
		return
	}
	fname := fmt.Sprintf("qms-audit-pack-%s.csv", time.Now().UTC().Format("20060102"))
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", fname))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
