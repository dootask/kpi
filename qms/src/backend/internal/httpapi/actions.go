package httpapi

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/qms/internal/model"
	"github.com/google/uuid"
)

// --- Containments ---

func (s *Server) handleListContainments(w http.ResponseWriter, r *http.Request, u *model.User) {
	scopeClause, args := caseScopeSQLWithAlias(u, "c.")
	where := []string{"(" + scopeClause + ")"}
	if st := strings.TrimSpace(r.URL.Query().Get("status")); st != "" && st != "all" {
		where = append(where, "ct.status = ?")
		args = append(args, st)
	}
	query := `
		SELECT ct.id, ct.case_id, c.case_no, c.title, ct.action_type, ct.scope_object, ct.scope_detail,
			ct.quarantined_qty, ct.released_qty, ct.scrapped_qty, ct.remaining_qty, ct.unit,
			ct.owner_id, ct.owner_name, ct.status, ct.evidence_note, ct.due_at, ct.version,
			ct.created_by, ct.created_by_name, ct.created_at, ct.updated_at
		FROM containments ct
		JOIN q_cases c ON c.id = ct.case_id
		WHERE ` + strings.Join(where, " AND ") + `
		ORDER BY CASE WHEN ct.remaining_qty > 0 THEN 0 ELSE 1 END ASC, ct.updated_at DESC`
	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.Containment{}
	for rows.Next() {
		var x model.Containment
		if rows.Scan(&x.ID, &x.CaseID, &x.CaseNo, &x.CaseTitle, &x.ActionType, &x.ScopeObject, &x.ScopeDetail,
			&x.QuarantinedQty, &x.ReleasedQty, &x.ScrappedQty, &x.RemainingQty, &x.Unit,
			&x.OwnerID, &x.OwnerName, &x.Status, &x.EvidenceNote, &x.DueAt, &x.Version,
			&x.CreatedBy, &x.CreatedByName, &x.CreatedAt, &x.UpdatedAt) == nil {
			list = append(list, x)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"containments": list})
}

func (s *Server) handleCreateContainment(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanCreateOrContain() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient role to add containment")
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
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "Cannot add containment to closed or rejected case")
		return
	}

	var req struct {
		ActionType     string `json:"action_type"`
		ScopeObject    string `json:"scope_object"`
		ScopeDetail    string `json:"scope_detail"`
		QuarantinedQty int    `json:"quarantined_qty"`
		Unit           string `json:"unit"`
		OwnerID        int64  `json:"owner_id"`
		OwnerName      string `json:"owner_name"`
		EvidenceNote   string `json:"evidence_note"`
		DueAt          string `json:"due_at"`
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

	scopeObj := strings.TrimSpace(req.ScopeObject)
	if scopeObj == "" {
		writeError(w, http.StatusUnprocessableEntity, "scope_required", "遏制动作必须关联至少一个明确的范围对象(scope_object)")
		return
	}
	if req.QuarantinedQty <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "invalid_qty", "quarantined_qty must be > 0")
		return
	}
	aType := strings.TrimSpace(req.ActionType)
	if aType == "" {
		aType = model.ContainmentFreezeLot
	}
	if !model.ValidContainmentType(aType) {
		writeError(w, http.StatusUnprocessableEntity, "invalid_action_type", "Invalid containment action_type")
		return
	}
	unit := strings.TrimSpace(req.Unit)
	if unit == "" {
		unit = c.Unit
	}
	ownerID := req.OwnerID
	ownerName := strings.TrimSpace(req.OwnerName)
	if ownerID <= 0 && ownerName == "" {
		ownerID = u.ID
		ownerName = u.Nickname
	}

	id := uuid.NewString()
	now := time.Now().UTC().Format(time.RFC3339)

	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`
		INSERT INTO containments (
			id, case_id, action_type, scope_object, scope_detail,
			quarantined_qty, released_qty, scrapped_qty, remaining_qty, unit,
			owner_id, owner_name, status, evidence_note, due_at, version,
			created_by, created_by_name, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, 'active', ?, ?, 1, ?, ?, ?, ?)`,
		id, c.ID, aType, scopeObj, strings.TrimSpace(req.ScopeDetail),
		req.QuarantinedQty, req.QuarantinedQty, unit, ownerID, ownerName,
		strings.TrimSpace(req.EvidenceNote), strings.TrimSpace(req.DueAt), u.ID, u.Nickname, now, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	nextStatus := ""
	if c.Status == model.StatusNew || c.Status == model.StatusTriaged || c.Status == model.StatusReopened {
		nextStatus = model.StatusContained
	}
	if err := bumpCaseVersionTx(tx, c.ID, 0, nextStatus, now); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	_ = appendEventTx(tx, c.ID, "containment.created", u, nil, map[string]any{
		"containment_id": id, "scope_object": scopeObj, "quarantined_qty": req.QuarantinedQty, "unit": unit,
	}, fmt.Sprintf("新增遏制动作：%s（隔离 %d %s）", scopeObj, req.QuarantinedQty, unit), r.Header.Get("X-Request-Id"))

	ct := model.Containment{
		ID: id, CaseID: c.ID, ActionType: aType, ScopeObject: scopeObj, ScopeDetail: strings.TrimSpace(req.ScopeDetail),
		QuarantinedQty: req.QuarantinedQty, ReleasedQty: 0, ScrappedQty: 0, RemainingQty: req.QuarantinedQty,
		Unit: unit, OwnerID: ownerID, OwnerName: ownerName, Status: "active",
		EvidenceNote: strings.TrimSpace(req.EvidenceNote), DueAt: strings.TrimSpace(req.DueAt),
		Version: 1, CreatedBy: u.ID, CreatedByName: u.Nickname, CreatedAt: now, UpdatedAt: now,
	}
	resp := map[string]any{"containment": ct}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusCreated, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleReleaseContainment(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality engineers or administrators can release quarantined stock")
		return
	}
	cid := r.PathValue("id")
	var ct model.Containment
	err := s.db.QueryRow(`
		SELECT id, case_id, action_type, scope_object, scope_detail, quarantined_qty, released_qty, scrapped_qty, remaining_qty,
			unit, owner_id, owner_name, status, evidence_note, due_at, version, created_by, created_by_name, created_at, updated_at
		FROM containments WHERE id = ?`, cid).Scan(
		&ct.ID, &ct.CaseID, &ct.ActionType, &ct.ScopeObject, &ct.ScopeDetail,
		&ct.QuarantinedQty, &ct.ReleasedQty, &ct.ScrappedQty, &ct.RemainingQty,
		&ct.Unit, &ct.OwnerID, &ct.OwnerName, &ct.Status, &ct.EvidenceNote, &ct.DueAt,
		&ct.Version, &ct.CreatedBy, &ct.CreatedByName, &ct.CreatedAt, &ct.UpdatedAt,
	)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Containment record not found")
		return
	}
	c, err := s.getCaseByIDOrNo(ct.CaseID)
	if err != nil || !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}

	var req struct {
		ReleaseQty int    `json:"release_qty"`
		ScrapQty   int    `json:"scrap_qty"`
		Reason     string `json:"reason"`
		Version    int    `json:"version"`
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

	if req.ReleaseQty < 0 || req.ScrapQty < 0 || (req.ReleaseQty == 0 && req.ScrapQty == 0) {
		writeError(w, http.StatusUnprocessableEntity, "invalid_qty", "release_qty or scrap_qty must be positive")
		return
	}
	delta := req.ReleaseQty + req.ScrapQty
	if delta > ct.RemainingQty {
		writeError(w, http.StatusUnprocessableEntity, "qty_conservation_violation",
			fmt.Sprintf("解除与报废数量(%d)超过当前剩余隔离数量(%d)，违反数量守恒", delta, ct.RemainingQty))
		return
	}
	reason := strings.TrimSpace(req.Reason)
	if reason == "" {
		writeError(w, http.StatusUnprocessableEntity, "reason_required", "解除或报废隔离数量必须填写理由")
		return
	}

	newReleased := ct.ReleasedQty + req.ReleaseQty
	newScrapped := ct.ScrappedQty + req.ScrapQty
	newRemaining := ct.QuarantinedQty - newReleased - newScrapped
	newStatus := "partially_released"
	if newRemaining == 0 {
		newStatus = "released"
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	if req.Version > 0 && req.Version != ct.Version {
		writeError(w, http.StatusConflict, "version_conflict", "Containment version conflict")
		return
	}

	// Conditional atomic update preserving exact conservation invariant
	res, err := tx.Exec(`
		UPDATE containments
		SET released_qty = released_qty + ?, scrapped_qty = scrapped_qty + ?, remaining_qty = remaining_qty - ?,
		    status = ?, version = version + 1, updated_at = ?
		WHERE id = ? AND version = ? AND remaining_qty >= ?`,
		req.ReleaseQty, req.ScrapQty, delta, newStatus, now, ct.ID, ct.Version, delta,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "version_conflict", "Containment record was updated concurrently")
		return
	}

	_, _ = tx.Exec(`
		INSERT INTO containment_releases (id, containment_id, case_id, release_qty, scrap_qty, reason, actor_id, actor_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		uuid.NewString(), ct.ID, ct.CaseID, req.ReleaseQty, req.ScrapQty, reason, u.ID, u.Nickname, now,
	)

	_ = appendEventTx(tx, ct.CaseID, "containment.released", u,
		map[string]any{"released_qty": ct.ReleasedQty, "scrapped_qty": ct.ScrappedQty, "remaining_qty": ct.RemainingQty},
		map[string]any{"released_qty": newReleased, "scrapped_qty": newScrapped, "remaining_qty": newRemaining, "status": newStatus},
		reason, r.Header.Get("X-Request-Id"),
	)

	ct.ReleasedQty = newReleased
	ct.ScrappedQty = newScrapped
	ct.RemainingQty = newRemaining
	ct.Status = newStatus
	ct.Version++
	ct.UpdatedAt = now

	resp := map[string]any{"containment": ct}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusOK, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// --- Root Causes ---

func (s *Server) handleCreateRootCause(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanWorkCAPA() {
		writeError(w, http.StatusForbidden, "forbidden", "Only engineers, quality engineers, or administrators can record root causes")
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
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "Cannot add root cause to closed or rejected case")
		return
	}

	var req struct {
		Method       string   `json:"method"`
		Category     string   `json:"category"`
		Summary      string   `json:"summary"`
		Whys         []string `json:"whys"`
		Measurements []string `json:"measurements"`
		Interviews   []string `json:"interviews"`
		EvidenceRefs []string `json:"evidence_refs"`
		IsConfirmed  bool     `json:"is_confirmed"`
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
	summary := strings.TrimSpace(req.Summary)
	if summary == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "summary is required")
		return
	}
	method := strings.TrimSpace(req.Method)
	if method == "" {
		method = "five_why"
	}
	cat := strings.TrimSpace(req.Category)
	if cat == "" {
		cat = "material"
	}
	cleanList := func(in []string) []string {
		out := []string{}
		for _, item := range in {
			if t := strings.TrimSpace(item); t != "" {
				out = append(out, t)
			}
		}
		return out
	}
	whys := cleanList(req.Whys)
	meas := cleanList(req.Measurements)
	ints := cleanList(req.Interviews)
	evs := cleanList(req.EvidenceRefs)

	wj, _ := json.Marshal(whys)
	mj, _ := json.Marshal(meas)
	ij, _ := json.Marshal(ints)
	ej, _ := json.Marshal(evs)

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	var maxRev int
	_ = tx.QueryRow(`SELECT COALESCE(MAX(revision), 0) FROM root_cause_findings WHERE case_id = ?`, c.ID).Scan(&maxRev)
	rev := maxRev + 1
	id := uuid.NewString()
	confInt := 0
	if req.IsConfirmed {
		confInt = 1
	}

	_, err = tx.Exec(`
		INSERT INTO root_cause_findings (
			id, case_id, method, category, summary, whys_json, measurements_json, interviews_json, evidence_refs_json,
			revision, is_confirmed, created_by, created_by_name, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, c.ID, method, cat, summary, string(wj), string(mj), string(ij), string(ej),
		rev, confInt, u.ID, u.Nickname, now, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	nextStatus := ""
	if c.Status == model.StatusNew || c.Status == model.StatusTriaged || c.Status == model.StatusContained || c.Status == model.StatusReopened {
		nextStatus = model.StatusInvestigating
	}
	_ = bumpCaseVersionTx(tx, c.ID, 0, nextStatus, now)
	_ = appendEventTx(tx, c.ID, "root_cause.recorded", u, nil, map[string]any{
		"id": id, "method": method, "revision": rev, "summary": summary,
	}, fmt.Sprintf("新增根因分析 R%d (%s)", rev, method), r.Header.Get("X-Request-Id"))

	rc := model.RootCauseFinding{
		ID: id, CaseID: c.ID, Method: method, Category: cat, Summary: summary,
		Whys: whys, Measurements: meas, Interviews: ints, EvidenceRefs: evs,
		Revision: rev, IsConfirmed: req.IsConfirmed, CreatedBy: u.ID, CreatedByName: u.Nickname,
		CreatedAt: now, UpdatedAt: now,
	}
	resp := map[string]any{"root_cause": rc}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusCreated, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

// --- CAPA Actions & Acyclic DAG Guard ---

func hasDependencyCycle(graph map[string][]string) bool {
	// 0 = unvisited, 1 = visiting, 2 = visited
	state := make(map[string]int, len(graph))
	var dfs func(node string) bool
	dfs = func(node string) bool {
		state[node] = 1
		for _, dep := range graph[node] {
			if state[dep] == 1 {
				return true
			}
			if state[dep] == 0 {
				if dfs(dep) {
					return true
				}
			}
		}
		state[node] = 2
		return false
	}
	for node := range graph {
		if state[node] == 0 {
			if dfs(node) {
				return true
			}
		}
	}
	return false
}

func (s *Server) handleListActions(w http.ResponseWriter, r *http.Request, u *model.User) {
	scopeClause, args := caseScopeSQLWithAlias(u, "c.")
	where := []string{"(" + scopeClause + ")"}
	if st := strings.TrimSpace(r.URL.Query().Get("status")); st != "" && st != "all" {
		where = append(where, "a.status = ?")
		args = append(args, st)
	}
	query := `
		SELECT a.id, a.case_id, c.case_no, c.title, a.action_no, a.action_type, a.title, a.description, a.depends_on_ids_json,
			a.owner_id, a.owner_name, a.due_date, a.status, a.completion_note, a.evidence_note,
			a.completed_by, a.completed_by_name, a.completed_at, a.version, a.created_by, a.created_at, a.updated_at
		FROM capa_actions a
		JOIN q_cases c ON c.id = a.case_id
		WHERE ` + strings.Join(where, " AND ") + `
		ORDER BY CASE WHEN a.status IN ('completed','cancelled') THEN 1 ELSE 0 END ASC, a.due_date ASC, a.created_at DESC`
	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	list := []model.CAPAAction{}
	for rows.Next() {
		var x model.CAPAAction
		var dj string
		if rows.Scan(&x.ID, &x.CaseID, &x.CaseNo, &x.CaseTitle, &x.ActionNo, &x.ActionType, &x.Title, &x.Description, &dj,
			&x.OwnerID, &x.OwnerName, &x.DueDate, &x.Status, &x.CompletionNote, &x.EvidenceNote,
			&x.CompletedBy, &x.CompletedByName, &x.CompletedAt, &x.Version, &x.CreatedBy, &x.CreatedAt, &x.UpdatedAt) == nil {
			_ = json.Unmarshal([]byte(dj), &x.DependsOnIDs)
			if x.DependsOnIDs == nil {
				x.DependsOnIDs = []string{}
			}
			list = append(list, x)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"actions": list})
}

func (s *Server) handleCreateAction(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanWorkCAPA() {
		writeError(w, http.StatusForbidden, "forbidden", "Only engineers, quality engineers, or administrators can create CAPA actions")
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
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "Cannot add CAPA action to closed or rejected case")
		return
	}

	var req struct {
		ID           string   `json:"id"`
		ActionType   string   `json:"action_type"`
		Title        string   `json:"title"`
		Description  string   `json:"description"`
		DependsOnIDs []string `json:"depends_on_ids"`
		OwnerID      int64    `json:"owner_id"`
		OwnerName    string   `json:"owner_name"`
		DueDate      string   `json:"due_date"`
		EvidenceNote string   `json:"evidence_note"`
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

	title := strings.TrimSpace(req.Title)
	if title == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "title is required")
		return
	}
	aType := strings.TrimSpace(req.ActionType)
	if aType == "" {
		aType = model.CAPACorrective
	}
	if !model.ValidCAPAType(aType) {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "action_type must be corrective, preventive, doc_change, or training")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	// Build existing CAPA DAG for this case to validate dependencies & detect cycles
	existing := make(map[string][]string)
	rows, err := tx.Query(`SELECT id, depends_on_ids_json FROM capa_actions WHERE case_id = ?`, c.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	for rows.Next() {
		var aid, dj string
		if rows.Scan(&aid, &dj) == nil {
			var deps []string
			_ = json.Unmarshal([]byte(dj), &deps)
			existing[aid] = deps
		}
	}
	rows.Close()

	actionID := strings.TrimSpace(req.ID)
	isUpdate := false
	if actionID != "" {
		if _, exists := existing[actionID]; exists {
			isUpdate = true
		}
	} else {
		actionID = uuid.NewString()
	}

	cleanDeps := []string{}
	seenDep := map[string]bool{}
	for _, d := range req.DependsOnIDs {
		d = strings.TrimSpace(d)
		if d == "" || seenDep[d] {
			continue
		}
		if d == actionID {
			writeError(w, http.StatusUnprocessableEntity, "capa_cycle_detected", "CAPA 行动不能依赖自身（依赖图成环）")
			return
		}
		if _, ok := existing[d]; !ok {
			writeError(w, http.StatusUnprocessableEntity, "invalid_dependency", fmt.Sprintf("前置依赖行动 %s 不属于当前质量单", d))
			return
		}
		seenDep[d] = true
		cleanDeps = append(cleanDeps, d)
	}

	existing[actionID] = cleanDeps
	if hasDependencyCycle(existing) {
		writeError(w, http.StatusUnprocessableEntity, "capa_cycle_detected", "CAPA 依赖图检测到循环依赖，已拒绝保存")
		return
	}

	ownerID := req.OwnerID
	ownerName := strings.TrimSpace(req.OwnerName)
	if ownerID <= 0 && ownerName == "" {
		ownerID = u.ID
		ownerName = u.Nickname
	}
	dueDate := strings.TrimSpace(req.DueDate)
	if dueDate == "" {
		dueDate = c.DueDate
	}
	depsJSON, _ := json.Marshal(cleanDeps)

	var actionNo string
	if isUpdate {
		_ = tx.QueryRow(`SELECT action_no FROM capa_actions WHERE id = ?`, actionID).Scan(&actionNo)
		_, err = tx.Exec(`
			UPDATE capa_actions
			SET action_type = ?, title = ?, description = ?, depends_on_ids_json = ?,
			    owner_id = ?, owner_name = ?, due_date = ?, evidence_note = ?, version = version + 1, updated_at = ?
			WHERE id = ? AND case_id = ?`,
			aType, title, strings.TrimSpace(req.Description), string(depsJSON),
			ownerID, ownerName, dueDate, strings.TrimSpace(req.EvidenceNote), now, actionID, c.ID,
		)
	} else {
		var cnt int
		_ = tx.QueryRow(`SELECT COUNT(*) FROM capa_actions WHERE case_id = ?`, c.ID).Scan(&cnt)
		suffix := c.CaseNo
		if idx := strings.LastIndex(c.CaseNo, "-"); idx >= 0 {
			suffix = c.CaseNo[idx+1:]
		}
		actionNo = fmt.Sprintf("CAPA-%s-%d", suffix, cnt+1)
		_, err = tx.Exec(`
			INSERT INTO capa_actions (
				id, case_id, action_no, action_type, title, description, depends_on_ids_json,
				owner_id, owner_name, due_date, status, completion_note, evidence_note,
				completed_by, completed_by_name, completed_at, version, created_by, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '', ?, 0, '', '', 1, ?, ?, ?)`,
			actionID, c.ID, actionNo, aType, title, strings.TrimSpace(req.Description), string(depsJSON),
			ownerID, ownerName, dueDate, strings.TrimSpace(req.EvidenceNote), u.ID, now, now,
		)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	nextStatus := ""
	if c.Status != model.StatusActioning && c.Status != model.StatusVerifying {
		nextStatus = model.StatusActioning
	}
	_ = bumpCaseVersionTx(tx, c.ID, 0, nextStatus, now)
	_ = appendEventTx(tx, c.ID, "capa.saved", u, nil, map[string]any{
		"action_id": actionID, "action_no": actionNo, "action_type": aType, "depends_on_ids": cleanDeps,
	}, fmt.Sprintf("保存 CAPA 行动 %s: %s", actionNo, title), r.Header.Get("X-Request-Id"))

	act := model.CAPAAction{
		ID: actionID, CaseID: c.ID, ActionNo: actionNo, ActionType: aType, Title: title,
		Description: strings.TrimSpace(req.Description), DependsOnIDs: cleanDeps,
		OwnerID: ownerID, OwnerName: ownerName, DueDate: dueDate, Status: model.CAPAStatusOpen,
		EvidenceNote: strings.TrimSpace(req.EvidenceNote), Version: 1, CreatedBy: u.ID, CreatedAt: now, UpdatedAt: now,
	}
	resp := map[string]any{"action": act}
	status := http.StatusCreated
	if isUpdate {
		status = http.StatusOK
	}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, status, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, status, resp)
}

func (s *Server) handleCompleteAction(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanWorkCAPA() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient role to complete CAPA action")
		return
	}
	aid := r.PathValue("id")
	var act model.CAPAAction
	var dj string
	err := s.db.QueryRow(`
		SELECT id, case_id, action_no, action_type, title, description, depends_on_ids_json,
			owner_id, owner_name, due_date, status, completion_note, evidence_note,
			completed_by, completed_by_name, completed_at, version, created_by, created_at, updated_at
		FROM capa_actions WHERE id = ?`, aid).Scan(
		&act.ID, &act.CaseID, &act.ActionNo, &act.ActionType, &act.Title, &act.Description, &dj,
		&act.OwnerID, &act.OwnerName, &act.DueDate, &act.Status, &act.CompletionNote, &act.EvidenceNote,
		&act.CompletedBy, &act.CompletedByName, &act.CompletedAt, &act.Version, &act.CreatedBy, &act.CreatedAt, &act.UpdatedAt,
	)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "CAPA action not found")
		return
	}
	_ = json.Unmarshal([]byte(dj), &act.DependsOnIDs)

	c, err := s.getCaseByIDOrNo(act.CaseID)
	if err != nil || !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	if act.Status == model.CAPAStatusCompleted {
		writeError(w, http.StatusConflict, "already_completed", "CAPA action is already completed")
		return
	}

	var req struct {
		CompletionNote string `json:"completion_note"`
		EvidenceNote   string `json:"evidence_note"`
		Version        int    `json:"version"`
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

	// Verify all prerequisite actions are completed
	for _, depID := range act.DependsOnIDs {
		var depNo, depSt string
		if err := s.db.QueryRow(`SELECT action_no, status FROM capa_actions WHERE id = ?`, depID).Scan(&depNo, &depSt); err == nil {
			if depSt != model.CAPAStatusCompleted {
				writeError(w, http.StatusUnprocessableEntity, "prerequisite_incomplete",
					fmt.Sprintf("前置依赖行动 %s 尚未完成（当前状态：%s），无法完成当前行动", depNo, depSt))
				return
			}
		}
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	if req.Version > 0 && req.Version != act.Version {
		writeError(w, http.StatusConflict, "version_conflict", "CAPA action version conflict")
		return
	}
	compNote := strings.TrimSpace(req.CompletionNote)
	evNote := strings.TrimSpace(req.EvidenceNote)
	if evNote == "" {
		evNote = act.EvidenceNote
	}
	res, err := tx.Exec(`
		UPDATE capa_actions
		SET status = 'completed', completion_note = ?, evidence_note = ?,
		    completed_by = ?, completed_by_name = ?, completed_at = ?, version = version + 1, updated_at = ?
		WHERE id = ? AND version = ?`,
		compNote, evNote, u.ID, u.Nickname, now, now, act.ID, act.Version,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "version_conflict", "CAPA action was updated concurrently")
		return
	}

	_ = appendEventTx(tx, act.CaseID, "capa.completed", u,
		map[string]any{"action_no": act.ActionNo, "status": act.Status},
		map[string]any{"action_no": act.ActionNo, "status": model.CAPAStatusCompleted, "completion_note": compNote},
		fmt.Sprintf("完成 CAPA 行动 %s", act.ActionNo), r.Header.Get("X-Request-Id"),
	)

	act.Status = model.CAPAStatusCompleted
	act.CompletionNote = compNote
	act.EvidenceNote = evNote
	act.CompletedBy = u.ID
	act.CompletedByName = u.Nickname
	act.CompletedAt = now
	act.Version++
	act.UpdatedAt = now

	resp := map[string]any{"action": act}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusOK, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// --- Effectiveness Verification Plan & Recording ---

func (s *Server) handleCreateVerificationPlan(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality engineers or administrators can create verification plans")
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
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "Cannot create verification plan for closed or rejected case")
		return
	}

	// Hard invariant: All active CAPA actions must be completed before entering verification!
	var totalCAPA, openCAPA int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM capa_actions WHERE case_id = ? AND status != 'cancelled'`, c.ID).Scan(&totalCAPA)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM capa_actions WHERE case_id = ? AND status NOT IN ('completed','cancelled')`, c.ID).Scan(&openCAPA)
	if totalCAPA == 0 {
		writeError(w, http.StatusUnprocessableEntity, "capa_required", "请先制定并完成至少一条 CAPA 纠正预防行动后再制定验证计划")
		return
	}
	if openCAPA > 0 {
		writeError(w, http.StatusUnprocessableEntity, "capa_incomplete", fmt.Sprintf("仍有 %d 条未完成的 CAPA 行动，行动全部完成前禁止进入效果验证", openCAPA))
		return
	}

	var req struct {
		PlanSampleSize        int     `json:"plan_sample_size"`
		ObservationWindowDays int     `json:"observation_window_days"`
		PassThresholdPct      float64 `json:"pass_threshold_pct"`
		SamplingMethod        string  `json:"sampling_method"`
		CriteriaNote          string  `json:"criteria_note"`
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
	if req.PlanSampleSize <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "invalid_sample_size", "plan_sample_size must be > 0")
		return
	}
	windowDays := req.ObservationWindowDays
	if windowDays <= 0 {
		windowDays = 7
	}
	threshPct := req.PassThresholdPct
	if threshPct <= 0 {
		threshPct = 100.0
	}
	if threshPct > 100.0 {
		writeError(w, http.StatusUnprocessableEntity, "invalid_threshold", "pass_threshold_pct must be in (0, 100]")
		return
	}
	threshBps := int(math.Round(threshPct * 100))

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	var maxRound int
	_ = tx.QueryRow(`SELECT COALESCE(MAX(round_no), 0) FROM verifications WHERE case_id = ?`, c.ID).Scan(&maxRound)
	roundNo := maxRound + 1
	vid := uuid.NewString()

	_, err = tx.Exec(`
		INSERT INTO verifications (
			id, case_id, round_no, plan_sample_size, observation_window_days, pass_threshold_bps,
			sampling_method, criteria_note, status, observed_qty, pass_qty, fail_qty, invalid_qty,
			pass_rate_bps, result_note, verifier_id, verifier_name, planned_by, planned_at, verified_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', 0, 0, 0, 0, 0, '', 0, '', ?, ?, '')`,
		vid, c.ID, roundNo, req.PlanSampleSize, windowDays, threshBps,
		strings.TrimSpace(req.SamplingMethod), strings.TrimSpace(req.CriteriaNote), u.ID, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	_ = bumpCaseVersionTx(tx, c.ID, 0, model.StatusVerifying, now)
	_ = appendEventTx(tx, c.ID, "verification.planned", u, map[string]any{"status": c.Status}, map[string]any{
		"status": model.StatusVerifying, "round_no": roundNo, "plan_sample_size": req.PlanSampleSize, "pass_threshold_pct": threshPct,
	}, fmt.Sprintf("创建第 %d 轮效果验证计划（冻结样本分母 %d，门槛 %.2f%%）", roundNo, req.PlanSampleSize, threshPct), r.Header.Get("X-Request-Id"))

	v := model.Verification{
		ID: vid, CaseID: c.ID, RoundNo: roundNo, PlanSampleSize: req.PlanSampleSize,
		ObservationWindowDays: windowDays, PassThresholdBps: threshBps, PassThresholdPct: float64(threshBps) / 100.0,
		SamplingMethod: strings.TrimSpace(req.SamplingMethod), CriteriaNote: strings.TrimSpace(req.CriteriaNote),
		Status: model.VerifyPlanned, PlannedBy: u.ID, PlannedAt: now,
	}
	resp := map[string]any{"verification": v, "case_status": model.StatusVerifying}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusCreated, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleVerifyCase(w http.ResponseWriter, r *http.Request, u *model.User) {
	if !u.CanTriageAndVerify() {
		writeError(w, http.StatusForbidden, "forbidden", "Only quality engineers or administrators can record verification results")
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
		VerificationID string `json:"verification_id"`
		ObservedQty    int    `json:"observed_qty"`
		PassQty        int    `json:"pass_qty"`
		FailQty        int    `json:"fail_qty"`
		InvalidQty     int    `json:"invalid_qty"`
		ResultNote     string `json:"result_note"`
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

	// Hard invariant: pass + fail + invalid == observed, all >= 0, observed > 0
	if req.ObservedQty <= 0 || req.PassQty < 0 || req.FailQty < 0 || req.InvalidQty < 0 {
		writeError(w, http.StatusUnprocessableEntity, "invalid_sample_counts", "观察数须大于 0 且合格/不合格/无效数不能为负")
		return
	}
	if req.PassQty+req.FailQty+req.InvalidQty != req.ObservedQty {
		writeError(w, http.StatusUnprocessableEntity, "sample_conservation_violation",
			fmt.Sprintf("样本计数不守恒：合格(%d) + 不合格(%d) + 无效(%d) != 观察数(%d)", req.PassQty, req.FailQty, req.InvalidQty, req.ObservedQty))
		return
	}

	var v model.Verification
	var query string
	var qArg any
	if strings.TrimSpace(req.VerificationID) != "" {
		query = `SELECT id, case_id, round_no, plan_sample_size, observation_window_days, pass_threshold_bps, sampling_method, criteria_note, status, planned_by, planned_at
			FROM verifications WHERE id = ? AND case_id = ?`
		qArg = strings.TrimSpace(req.VerificationID)
		err = s.db.QueryRow(query, qArg, c.ID).Scan(
			&v.ID, &v.CaseID, &v.RoundNo, &v.PlanSampleSize, &v.ObservationWindowDays, &v.PassThresholdBps,
			&v.SamplingMethod, &v.CriteriaNote, &v.Status, &v.PlannedBy, &v.PlannedAt,
		)
	} else {
		err = s.db.QueryRow(`SELECT id, case_id, round_no, plan_sample_size, observation_window_days, pass_threshold_bps, sampling_method, criteria_note, status, planned_by, planned_at
			FROM verifications WHERE case_id = ? AND status = 'planned' ORDER BY round_no DESC LIMIT 1`, c.ID).Scan(
			&v.ID, &v.CaseID, &v.RoundNo, &v.PlanSampleSize, &v.ObservationWindowDays, &v.PassThresholdBps,
			&v.SamplingMethod, &v.CriteriaNote, &v.Status, &v.PlannedBy, &v.PlannedAt,
		)
	}
	if err != nil {
		if err == sql.ErrNoRows {
			writeError(w, http.StatusUnprocessableEntity, "no_planned_verification", "请先制定本轮效果验证计划后再录入验证结果")
			return
		}
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if v.Status != model.VerifyPlanned {
		writeError(w, http.StatusConflict, "verification_already_finalized", "该轮验证记录已冻结，请制定新一轮验证计划")
		return
	}

	// Pass rate strictly uses the FROZEN plan_sample_size denominator!
	passRateBps := (req.PassQty * 10000) / v.PlanSampleSize
	passed := req.ObservedQty >= v.PlanSampleSize && (req.PassQty*10000 >= v.PassThresholdBps*v.PlanSampleSize)
	verStatus := model.VerifyFailed
	nextCaseStatus := model.StatusActioning // auto-revert to actioning on failure while preserving evidence!
	if passed {
		verStatus = model.VerifyPassed
		nextCaseStatus = model.StatusVerifying
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`
		UPDATE verifications
		SET status = ?, observed_qty = ?, pass_qty = ?, fail_qty = ?, invalid_qty = ?,
		    pass_rate_bps = ?, result_note = ?, verifier_id = ?, verifier_name = ?, verified_at = ?
		WHERE id = ? AND status = 'planned'`,
		verStatus, req.ObservedQty, req.PassQty, req.FailQty, req.InvalidQty,
		passRateBps, strings.TrimSpace(req.ResultNote), u.ID, u.Nickname, now, v.ID,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	_ = bumpCaseVersionTx(tx, c.ID, 0, nextCaseStatus, now)

	evType := "verification.passed"
	evReason := fmt.Sprintf("第 %d 轮验证通过：%d/%d (%.2f%% >= 门槛 %.2f%%)", v.RoundNo, req.PassQty, v.PlanSampleSize, float64(passRateBps)/100.0, float64(v.PassThresholdBps)/100.0)
	if !passed {
		evType = "verification.failed"
		evReason = fmt.Sprintf("第 %d 轮验证未通过：%d/%d (%.2f%% < 门槛 %.2f%%)，已自动退回 CAPA 行动中并保留证据", v.RoundNo, req.PassQty, v.PlanSampleSize, float64(passRateBps)/100.0, float64(v.PassThresholdBps)/100.0)
		_ = enqueueOutboxTx(tx, "qms.verification.failed", "case", c.ID, map[string]any{
			"case_no": c.CaseNo, "round_no": v.RoundNo, "pass_qty": req.PassQty, "plan_sample_size": v.PlanSampleSize,
		})
	}
	_ = appendEventTx(tx, c.ID, evType, u,
		map[string]any{"case_status": c.Status},
		map[string]any{"case_status": nextCaseStatus, "verification_status": verStatus, "pass_rate_bps": passRateBps},
		evReason, r.Header.Get("X-Request-Id"),
	)

	v.Status = verStatus
	v.ObservedQty = req.ObservedQty
	v.PassQty = req.PassQty
	v.FailQty = req.FailQty
	v.InvalidQty = req.InvalidQty
	v.PassRateBps = passRateBps
	v.PassThresholdPct = float64(v.PassThresholdBps) / 100.0
	v.PassRatePct = float64(passRateBps) / 100.0
	v.ResultNote = strings.TrimSpace(req.ResultNote)
	v.VerifierID = u.ID
	v.VerifierName = u.Nickname
	v.VerifiedAt = now

	resp := map[string]any{
		"verification": v,
		"case_status":  nextCaseStatus,
		"passed":       passed,
	}
	_ = s.saveIdempotencyTx(tx, idemKey, u, r, payloadHash, http.StatusOK, resp)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, resp)
}
