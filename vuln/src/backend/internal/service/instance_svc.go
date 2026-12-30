package service

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/dootask/vuln/internal/model"
	"github.com/dootask/vuln/internal/parser"
	"github.com/google/uuid"
)

func priorityRank(p string) int {
	switch p {
	case "critical":
		return 4
	case "high":
		return 3
	case "medium":
		return 2
	case "low":
		return 1
	default:
		return 0
	}
}

func isActiveStatus(status string) bool {
	switch status {
	case "new", "triaged", "assigned", "remediating", "pending_retest", "reopened", "false_positive_pending", "exception_pending":
		return true
	default:
		return false
	}
}

func (s *Service) computeOverdue(status, slaDue string) (bool, int) {
	if !isActiveStatus(status) || strings.TrimSpace(slaDue) == "" {
		return false, 0
	}
	todayStr := s.TodayInTZ(s.cfg.Timezone)
	todayDate, err1 := time.Parse("2006-01-02", todayStr)
	dueDate, err2 := time.Parse("2006-01-02", slaDue[:min(10, len(slaDue))])
	if err1 != nil || err2 != nil {
		return false, 0
	}
	if todayDate.After(dueDate) {
		days := int(todayDate.Sub(dueDate).Hours() / 24)
		if days < 1 {
			days = 1
		}
		return true, days
	}
	return false, 0
}

func (s *Service) allowedActionsForInstance(user *model.User, inst *model.Instance) []string {
	if user == nil {
		return []string{}
	}
	actions := []string{}
	st := inst.Status
	if user.Permissions.CanTriage && slices.Contains([]string{"new", "triaged", "assigned", "remediating", "reopened"}, st) {
		actions = append(actions, "triage")
	}
	if user.Permissions.CanAssign && slices.Contains([]string{"new", "triaged", "assigned", "reopened"}, st) {
		actions = append(actions, "assign")
	}
	if user.Permissions.CanRemediate && slices.Contains([]string{"triaged", "assigned", "reopened"}, st) {
		actions = append(actions, "start_remediation")
	}
	if user.Permissions.CanRemediate && slices.Contains([]string{"assigned", "remediating"}, st) {
		actions = append(actions, "submit_fix")
	}
	if user.Permissions.CanVerifyRetest && slices.Contains([]string{"pending_retest", "remediating"}, st) {
		if inst.FixSubmitterID == 0 || user.ID != inst.FixSubmitterID {
			actions = append(actions, "verify_retest")
		}
	}
	if user.Permissions.CanApproveExtension && isActiveStatus(st) {
		actions = append(actions, "approve_extension")
	}
	if user.Permissions.CanRequestException && slices.Contains([]string{"new", "triaged", "assigned", "remediating", "pending_retest", "reopened"}, st) {
		actions = append(actions, "request_exception")
	}
	if user.Permissions.CanReopen && st == "resolved" {
		actions = append(actions, "reopen")
	}
	if user.Permissions.CanMergeSplit && st != "merged" {
		actions = append(actions, "merge", "split")
	}
	return actions
}

// --- Systems ---

type CreateSystemInput struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	Description string `json:"description"`
	OwnerID     int64  `json:"owner_id"`
	OwnerName   string `json:"owner_name"`
	Criticality string `json:"criticality"`
	Exposure    string `json:"exposure"`
}

func (s *Service) ListSystems(user *model.User) ([]model.System, error) {
	_, _ = s.SweepExpiredExceptions()
	all, allowedIDs := s.AuthorizedSystemIDs(user)
	if !all && len(allowedIDs) == 0 {
		return []model.System{}, nil
	}

	q := `SELECT id, workspace_id, domain_id, code, name, description, owner_id, owner_name, criticality, exposure, status, row_version, created_at, updated_at
	      FROM systems WHERE workspace_id = ? AND status = 'active'`
	args := []any{model.DefaultWorkspaceID}
	if !all {
		ph := strings.TrimRight(strings.Repeat("?,", len(allowedIDs)), ",")
		q += ` AND id IN (` + ph + `)`
		for _, id := range allowedIDs {
			args = append(args, id)
		}
	}
	q += ` ORDER BY code ASC`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	today := s.TodayInTZ(s.cfg.Timezone)
	out := []model.System{}
	for rows.Next() {
		var sys model.System
		if err := rows.Scan(&sys.ID, &sys.WorkspaceID, &sys.DomainID, &sys.Code, &sys.Name, &sys.Description,
			&sys.OwnerID, &sys.OwnerName, &sys.Criticality, &sys.Exposure, &sys.Status, &sys.RowVersion, &sys.CreatedAt, &sys.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		sys.AllowedAction = []string{"read"}
		if user.Permissions.CanManageSystems {
			sys.AllowedAction = append(sys.AllowedAction, "import_scan", "manage")
		}
		out = append(out, sys)
	}
	rows.Close()

	for i := range out {
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM instances WHERE system_id = ? AND status IN ('new','triaged','assigned','remediating','pending_retest','reopened','false_positive_pending','exception_pending')`,
			out[i].ID,
		).Scan(&out[i].OpenCount)
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM instances WHERE system_id = ? AND status IN ('new','triaged','assigned','remediating','pending_retest','reopened','false_positive_pending','exception_pending') AND sla_due != '' AND substr(sla_due,1,10) < ?`,
			out[i].ID, today,
		).Scan(&out[i].OverdueCount)
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM asset_refs WHERE system_id = ?`, out[i].ID).Scan(&out[i].AssetCount)
	}
	return out, nil
}

func (s *Service) CreateSystem(user *model.User, in CreateSystemInput, reqID string) (*model.System, error) {
	if user == nil || !user.Permissions.CanManageSystems {
		return nil, model.NewError(403, "forbidden", "only security administrators or security ops can create systems")
	}
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	name := strings.TrimSpace(in.Name)
	if code == "" || name == "" {
		return nil, model.NewError(422, "validation_error", "code and name are required",
			model.FieldError{Field: "code", Message: "required"},
			model.FieldError{Field: "name", Message: "required"},
		)
	}
	crit := strings.ToLower(strings.TrimSpace(in.Criticality))
	if !slices.Contains([]string{"critical", "high", "medium", "low"}, crit) {
		crit = "medium"
	}
	exp := strings.ToLower(strings.TrimSpace(in.Exposure))
	if !slices.Contains([]string{"internet_facing", "internal_dmz", "internal", "isolated"}, exp) {
		exp = "internal"
	}
	ownerID := in.OwnerID
	ownerName := strings.TrimSpace(in.OwnerName)
	if ownerID == 0 {
		ownerID = user.ID
		ownerName = user.Nickname
	}
	if ownerName == "" {
		ownerName = fmt.Sprintf("Member #%d", ownerID)
	}
	desc, _, _ := parser.RedactSensitive(in.Description)
	now := s.NowISO()
	id := uuid.NewString()

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(
		`INSERT INTO systems(id, workspace_id, domain_id, code, name, description, owner_id, owner_name, criticality, exposure, status, row_version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
		id, model.DefaultWorkspaceID, model.DefaultDomainID, code, name, desc, ownerID, ownerName, crit, exp, now, now,
	)
	if err != nil {
		return nil, model.NewError(409, "system_exists", "system code already exists: "+code)
	}
	sys := &model.System{
		ID: id, WorkspaceID: model.DefaultWorkspaceID, DomainID: model.DefaultDomainID,
		Code: code, Name: name, Description: desc, OwnerID: ownerID, OwnerName: ownerName,
		Criticality: crit, Exposure: exp, Status: "active", RowVersion: 1,
		AllowedAction: []string{"read", "import_scan", "manage"}, CreatedAt: now, UpdatedAt: now,
	}
	_ = s.recordAuditTx(tx, user, "system", id, "create", nil, sys, "system created", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return sys, nil
}

// --- Instances ---

type InstanceFilter struct {
	SystemID  string
	Status    string
	Priority  string
	Overdue   string // "true" | "false" | ""
	CycleMin  int
	OwnerID   int64
	Keyword   string // plugin-internal filter only (NOT host global search)
	Sort      string // sla_asc, updated_desc, priority_desc, first_seen_asc
	Cursor    int
	Limit     int
}

func (s *Service) ListInstances(user *model.User, f InstanceFilter) ([]model.Instance, string, error) {
	_, _ = s.SweepExpiredExceptions()
	if f.Limit <= 0 || f.Limit > 100 {
		f.Limit = 50
	}
	if f.Cursor < 0 {
		f.Cursor = 0
	}
	all, allowedIDs := s.AuthorizedSystemIDs(user)
	if !all && len(allowedIDs) == 0 {
		return []model.Instance{}, "", nil
	}

	q := `SELECT i.id, i.workspace_id, i.domain_id, i.instance_code, i.system_id,
	             s.code, s.name, s.criticality,
	             i.asset_id, a.external_key, a.locator_redacted,
	             i.definition_id, d.rule_key, d.namespace, d.title, d.cve, d.cwe,
	             d.cvss_version, d.cvss_vector, d.cvss_score_scaled, d.kev_flag, d.kev_source_date, d.patch_available, d.advisory_summary,
	             i.location_hash, i.component_location, i.first_seen, i.last_seen, i.status,
	             i.priority, i.original_priority, i.sla_due, i.original_sla_due, i.cycle_no,
	             i.owner_id, i.owner_name, i.fix_submitter_id, i.fix_submitter_name,
	             i.fix_change_ref, i.fix_evidence, i.blocked_reason, i.last_retest_suggestion,
	             i.resolved_at, i.resolved_duration_sec, i.row_version, i.created_at, i.updated_at
	      FROM instances i
	      JOIN systems s ON s.id = i.system_id
	      JOIN asset_refs a ON a.id = i.asset_id
	      JOIN vulnerability_defs d ON d.id = i.definition_id
	      WHERE i.workspace_id = ? AND i.status != 'merged'`
	args := []any{model.DefaultWorkspaceID}

	if !all {
		ph := strings.TrimRight(strings.Repeat("?,", len(allowedIDs)), ",")
		q += ` AND i.system_id IN (` + ph + `)`
		for _, id := range allowedIDs {
			args = append(args, id)
		}
	}
	if f.SystemID != "" && f.SystemID != "all" {
		if !all && !slices.Contains(allowedIDs, f.SystemID) {
			return []model.Instance{}, "", nil
		}
		q += ` AND i.system_id = ?`
		args = append(args, f.SystemID)
	}
	if f.Status != "" && f.Status != "all" {
		if f.Status == "active" {
			q += ` AND i.status IN ('new','triaged','assigned','remediating','pending_retest','reopened','false_positive_pending','exception_pending')`
		} else if f.Status == "remediation_queue" {
			q += ` AND i.status IN ('assigned','remediating','pending_retest','reopened')`
		} else {
			q += ` AND i.status = ?`
			args = append(args, f.Status)
		}
	}
	if f.Priority != "" && f.Priority != "all" {
		q += ` AND i.priority = ?`
		args = append(args, f.Priority)
	}
	if f.Overdue == "true" {
		today := s.TodayInTZ(s.cfg.Timezone)
		q += ` AND i.status IN ('new','triaged','assigned','remediating','pending_retest','reopened','false_positive_pending','exception_pending') AND i.sla_due != '' AND substr(i.sla_due,1,10) < ?`
		args = append(args, today)
	}
	if f.CycleMin > 1 {
		q += ` AND i.cycle_no >= ?`
		args = append(args, f.CycleMin)
	}
	if f.OwnerID > 0 {
		q += ` AND i.owner_id = ?`
		args = append(args, f.OwnerID)
	}
	if kw := strings.TrimSpace(f.Keyword); kw != "" {
		like := "%" + kw + "%"
		q += ` AND (i.instance_code LIKE ? OR d.rule_key LIKE ? OR d.title LIKE ? OR d.cve LIKE ? OR a.locator_redacted LIKE ? OR i.component_location LIKE ? OR s.code LIKE ?)`
		args = append(args, like, like, like, like, like, like, like)
	}

	switch f.Sort {
	case "sla_asc":
		q += ` ORDER BY CASE WHEN i.sla_due = '' THEN '9999-99-99' ELSE i.sla_due END ASC, i.updated_at DESC`
	case "first_seen_asc":
		q += ` ORDER BY i.first_seen ASC`
	case "priority_desc":
		q += ` ORDER BY CASE i.priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC, i.sla_due ASC`
	default:
		q += ` ORDER BY i.updated_at DESC, i.instance_code ASC`
	}
	q += ` LIMIT ? OFFSET ?`
	args = append(args, f.Limit+1, f.Cursor)

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()

	items := []model.Instance{}
	for rows.Next() {
		inst, err := s.scanInstanceRow(rows)
		if err != nil {
			rows.Close()
			return nil, "", err
		}
		items = append(items, *inst)
	}
	rows.Close()

	nextCursor := ""
	if len(items) > f.Limit {
		items = items[:f.Limit]
		nextCursor = fmt.Sprintf("%d", f.Cursor+f.Limit)
	}

	for i := range items {
		s.enrichInstanceSummary(user, &items[i])
	}
	return items, nextCursor, nil
}

func (s *Service) scanInstanceRow(scanner interface{ Scan(dest ...any) error }) (*model.Instance, error) {
	var inst model.Instance
	var kevFlag int
	err := scanner.Scan(
		&inst.ID, &inst.WorkspaceID, &inst.DomainID, &inst.InstanceCode, &inst.SystemID,
		&inst.SystemCode, &inst.SystemName, &inst.SystemCriticality,
		&inst.AssetID, &inst.AssetExternalKey, &inst.LocatorRedacted,
		&inst.DefinitionID, &inst.RuleKey, &inst.RuleNamespace, &inst.Title, &inst.CVE, &inst.CWE,
		&inst.CVSSVersion, &inst.CVSSVector, &inst.CVSSScoreScaled, &kevFlag, &inst.KEVSourceDate, &inst.PatchAvailable, &inst.AdvisorySummary,
		&inst.LocationHash, &inst.ComponentLocation, &inst.FirstSeen, &inst.LastSeen, &inst.Status,
		&inst.Priority, &inst.OriginalPriority, &inst.SLADue, &inst.OriginalSLADue, &inst.CycleNo,
		&inst.OwnerID, &inst.OwnerName, &inst.FixSubmitterID, &inst.FixSubmitterName,
		&inst.FixChangeRef, &inst.FixEvidence, &inst.BlockedReason, &inst.LastRetestSuggestion,
		&inst.ResolvedAt, &inst.ResolvedDurationSec, &inst.RowVersion, &inst.CreatedAt, &inst.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	inst.KEVFlag = kevFlag == 1
	inst.CVSSScoreText = parser.FormatCVSSScore(inst.CVSSScoreScaled)
	inst.IsOverdue, inst.OverdueDays = s.computeOverdue(inst.Status, inst.SLADue)
	return &inst, nil
}

func (s *Service) enrichInstanceSummary(user *model.User, inst *model.Instance) {
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM instance_observations WHERE instance_id = ?`, inst.ID).Scan(&inst.ObservationCount)
	sRows, err := s.db.Query(
		`SELECT DISTINCT sr.source FROM instance_observations io
		 JOIN observations o ON o.id = io.observation_id
		 JOIN scan_runs sr ON sr.id = o.scan_id
		 WHERE io.instance_id = ? ORDER BY sr.source ASC`,
		inst.ID,
	)
	sources := []string{}
	if err == nil {
		for sRows.Next() {
			var src string
			if sRows.Scan(&src) == nil && src != "" {
				sources = append(sources, src)
			}
		}
		sRows.Close()
	}
	inst.Sources = sources
	inst.AllowedActions = s.allowedActionsForInstance(user, inst)
}

func (s *Service) GetInstance(user *model.User, instanceID string) (*model.Instance, error) {
	_, _ = s.SweepExpiredExceptions()
	row := s.db.QueryRow(
		`SELECT i.id, i.workspace_id, i.domain_id, i.instance_code, i.system_id,
		        s.code, s.name, s.criticality,
		        i.asset_id, a.external_key, a.locator_redacted,
		        i.definition_id, d.rule_key, d.namespace, d.title, d.cve, d.cwe,
		        d.cvss_version, d.cvss_vector, d.cvss_score_scaled, d.kev_flag, d.kev_source_date, d.patch_available, d.advisory_summary,
		        i.location_hash, i.component_location, i.first_seen, i.last_seen, i.status,
		        i.priority, i.original_priority, i.sla_due, i.original_sla_due, i.cycle_no,
		        i.owner_id, i.owner_name, i.fix_submitter_id, i.fix_submitter_name,
		        i.fix_change_ref, i.fix_evidence, i.blocked_reason, i.last_retest_suggestion,
		        i.resolved_at, i.resolved_duration_sec, i.row_version, i.created_at, i.updated_at
		 FROM instances i
		 JOIN systems s ON s.id = i.system_id
		 JOIN asset_refs a ON a.id = i.asset_id
		 JOIN vulnerability_defs d ON d.id = i.definition_id
		 WHERE i.id = ? AND i.workspace_id = ?`,
		instanceID, model.DefaultWorkspaceID,
	)
	inst, err := s.scanInstanceRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, model.NewError(404, "not_found", "vulnerability instance not found")
	}
	if err != nil {
		return nil, err
	}
	// Neutral 404 on unauthorized system scope
	if !s.CanAccessSystem(user, inst.SystemID) {
		return nil, model.NewError(404, "not_found", "vulnerability instance not found")
	}

	s.enrichInstanceSummary(user, inst)

	// Load observations
	oRows, err := s.db.Query(
		`SELECT o.id, o.scan_id, sr.source, sr.external_run_key, o.asset_id, o.definition_id, o.location_hash,
		        o.component_location, o.source_finding_key, o.evidence_redacted, o.fixed_version, o.raw_severity, o.observed_at, o.created_at
		 FROM instance_observations io
		 JOIN observations o ON o.id = io.observation_id
		 JOIN scan_runs sr ON sr.id = o.scan_id
		 WHERE io.instance_id = ? ORDER BY o.observed_at DESC`,
		inst.ID,
	)
	inst.Observations = []model.Observation{}
	if err == nil {
		for oRows.Next() {
			var o model.Observation
			if oRows.Scan(&o.ID, &o.ScanID, &o.ScanSource, &o.ScanExternalKey, &o.AssetID, &o.DefinitionID, &o.LocationHash,
				&o.ComponentLocation, &o.SourceFindingKey, &o.EvidenceRedacted, &o.FixedVersion, &o.RawSeverity, &o.ObservedAt, &o.CreatedAt) == nil {
				inst.Observations = append(inst.Observations, o)
			}
		}
		oRows.Close()
	}

	// Cycles
	cRows, err := s.db.Query(
		`SELECT id, instance_id, cycle_no, opened_at, resolved_at, duration_sec, original_sla_due, effective_sla_due, outcome, reopen_reason, created_at
		 FROM instance_cycles WHERE instance_id = ? ORDER BY cycle_no DESC`,
		inst.ID,
	)
	inst.Cycles = []model.InstanceCycle{}
	if err == nil {
		for cRows.Next() {
			var c model.InstanceCycle
			if cRows.Scan(&c.ID, &c.InstanceID, &c.CycleNo, &c.OpenedAt, &c.ResolvedAt, &c.DurationSec, &c.OriginalSLADue, &c.EffectiveSLADue, &c.Outcome, &c.ReopenReason, &c.CreatedAt) == nil {
				inst.Cycles = append(inst.Cycles, c)
			}
		}
		cRows.Close()
	}

	// Retests
	rRows, err := s.db.Query(
		`SELECT id, instance_id, cycle_no, scan_run_id, verifier_id, verifier_name, coverage_manifest, result, notes, evidence_file_id, verified_at, created_at
		 FROM retests WHERE instance_id = ? ORDER BY verified_at DESC`,
		inst.ID,
	)
	inst.Retests = []model.Retest{}
	if err == nil {
		for rRows.Next() {
			var rt model.Retest
			if rRows.Scan(&rt.ID, &rt.InstanceID, &rt.CycleNo, &rt.ScanRunID, &rt.VerifierID, &rt.VerifierName, &rt.CoverageManifest, &rt.Result, &rt.Notes, &rt.EvidenceFileID, &rt.VerifiedAt, &rt.CreatedAt) == nil {
				inst.Retests = append(inst.Retests, rt)
			}
		}
		rRows.Close()
	}

	// Exceptions
	eRows, err := s.db.Query(
		`SELECT id, instance_id, type, reason, compensating_control, evidence_file_id, requester_id, requester_name,
		        approver_id, approver_name, expires_at, previous_status, status, review_note, revoke_reason, row_version, created_at, updated_at
		 FROM exceptions WHERE instance_id = ? ORDER BY created_at DESC`,
		inst.ID,
	)
	inst.Exceptions = []model.ExceptionRecord{}
	if err == nil {
		for eRows.Next() {
			var ex model.ExceptionRecord
			if eRows.Scan(&ex.ID, &ex.InstanceID, &ex.Type, &ex.Reason, &ex.CompensatingControl, &ex.EvidenceFileID,
				&ex.RequesterID, &ex.RequesterName, &ex.ApproverID, &ex.ApproverName, &ex.ExpiresAt,
				&ex.PreviousStatus, &ex.Status, &ex.ReviewNote, &ex.RevokeReason, &ex.RowVersion, &ex.CreatedAt, &ex.UpdatedAt) == nil {
				ex.AllowedActions = s.allowedActionsForException(user, &ex)
				inst.Exceptions = append(inst.Exceptions, ex)
			}
		}
		eRows.Close()
	}

	// Extensions
	xRows, err := s.db.Query(
		`SELECT id, instance_id, cycle_no, original_sla_due, new_sla_due, reason, approver_id, approver_name, created_at
		 FROM sla_extensions WHERE instance_id = ? ORDER BY created_at DESC`,
		inst.ID,
	)
	inst.Extensions = []model.SLAExtension{}
	if err == nil {
		for xRows.Next() {
			var ex model.SLAExtension
			if xRows.Scan(&ex.ID, &ex.InstanceID, &ex.CycleNo, &ex.OriginalSLADue, &ex.NewSLADue, &ex.Reason, &ex.ApproverID, &ex.ApproverName, &ex.CreatedAt) == nil {
				inst.Extensions = append(inst.Extensions, ex)
			}
		}
		xRows.Close()
	}

	// Aliases
	aRows, err := s.db.Query(
		`SELECT id, instance_id, source, fingerprint, alias_kind, reason, actor_id, created_at
		 FROM identity_aliases WHERE instance_id = ? ORDER BY created_at DESC`,
		inst.ID,
	)
	inst.Aliases = []model.IdentityAlias{}
	if err == nil {
		for aRows.Next() {
			var al model.IdentityAlias
			if aRows.Scan(&al.ID, &al.InstanceID, &al.Source, &al.Fingerprint, &al.AliasKind, &al.Reason, &al.ActorID, &al.CreatedAt) == nil {
				inst.Aliases = append(inst.Aliases, al)
			}
		}
		aRows.Close()
	}

	// Events
	evRows, err := s.db.Query(
		`SELECT id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at
		 FROM instance_events WHERE instance_id = ? ORDER BY created_at DESC LIMIT 50`,
		inst.ID,
	)
	inst.Events = []model.InstanceEvent{}
	if err == nil {
		for evRows.Next() {
			var ev model.InstanceEvent
			if evRows.Scan(&ev.ID, &ev.InstanceID, &ev.CycleNo, &ev.FromState, &ev.ToState, &ev.Action, &ev.Reason, &ev.ActorID, &ev.ActorName, &ev.CreatedAt) == nil {
				inst.Events = append(inst.Events, ev)
			}
		}
		evRows.Close()
	}

	// Task links
	tRows, err := s.db.Query(
		`SELECT id, entity_type, entity_id, external_task_id, task_title, project_id, assignee_name, created_by, created_by_name, created_at
		 FROM task_links WHERE entity_type = 'instance' AND entity_id = ? ORDER BY created_at DESC`,
		inst.ID,
	)
	inst.TaskLinks = []model.TaskLink{}
	if err == nil {
		for tRows.Next() {
			var tl model.TaskLink
			if tRows.Scan(&tl.ID, &tl.EntityType, &tl.EntityID, &tl.ExternalTaskID, &tl.TaskTitle, &tl.ProjectID, &tl.AssigneeName, &tl.CreatedBy, &tl.CreatedByName, &tl.CreatedAt) == nil {
				inst.TaskLinks = append(inst.TaskLinks, tl)
			}
		}
		tRows.Close()
	}

	// Linked plan IDs
	pRows, err := s.db.Query(`SELECT plan_id FROM plan_instances WHERE instance_id = ?`, inst.ID)
	inst.PlanIDs = []string{}
	if err == nil {
		for pRows.Next() {
			var pid string
			if pRows.Scan(&pid) == nil {
				inst.PlanIDs = append(inst.PlanIDs, pid)
			}
		}
		pRows.Close()
	}

	return inst, nil
}

// --- Triage Preview (D) & Triage (H) ---

func (s *Service) PreviewTriage(user *model.User, instanceID string) (*model.TriagePreview, error) {
	inst, err := s.GetInstance(user, instanceID)
	if err != nil {
		return nil, err
	}
	unknowns := []string{}
	rationale := []string{}
	score := inst.CVSSScoreScaled
	if score < 0 {
		unknowns = append(unknowns, "cvss_score")
	}
	if inst.CVSSVector == "" {
		unknowns = append(unknowns, "cvss_vector")
	}
	if inst.PatchAvailable == "unknown" {
		unknowns = append(unknowns, "patch_available")
	}

	suggested := "medium"
	switch {
	case inst.KEVFlag || score >= 90 || (score >= 70 && inst.SystemCriticality == "critical"):
		suggested = "critical"
		rationale = append(rationale, "Criticality elevated due to KEV/high CVSS on critical system")
	case score >= 70 || inst.SystemCriticality == "critical":
		suggested = "high"
		rationale = append(rationale, "High CVSS severity or critical business system")
	case score >= 40:
		suggested = "medium"
		rationale = append(rationale, "Moderate CVSS severity")
	case score >= 0:
		suggested = "low"
		rationale = append(rationale, "Low CVSS severity")
	default:
		suggested = "medium"
		rationale = append(rationale, "CVSS score unknown; defaulting recommendation to medium pending human triage")
	}

	if inst.KEVFlag {
		rationale = append(rationale, fmt.Sprintf("Offline KEV catalog flag active (source date: %s)", inst.KEVSourceDate))
	}
	if inst.PatchAvailable == "yes" {
		rationale = append(rationale, "Vendor/dependency patch version is available")
	}

	return &model.TriagePreview{
		InstanceID:        inst.ID,
		SuggestedPriority: suggested,
		SuggestedSLADue:   s.computeDefaultSLADue(suggested),
		UnknownFields:     unknowns,
		Rationale:         rationale,
		CVSSScoreText:     inst.CVSSScoreText,
		SystemCriticality: inst.SystemCriticality,
		KEVFlag:           inst.KEVFlag,
		PatchAvailable:    inst.PatchAvailable,
	}, nil
}

type TriageInput struct {
	Priority        string `json:"priority"`
	SLADue          string `json:"sla_due"`
	Reason          string `json:"reason"`
	ExpectedVersion int    `json:"expected_version"`
}

func (s *Service) TriageInstance(user *model.User, instanceID string, in TriageInput, reqID string) (*model.Instance, error) {
	if user == nil || !user.Permissions.CanTriage {
		return nil, model.NewError(403, "forbidden", "only security personnel can triage vulnerability instances")
	}
	prio := strings.ToLower(strings.TrimSpace(in.Priority))
	if !slices.Contains([]string{"critical", "high", "medium", "low"}, prio) {
		return nil, model.NewError(422, "invalid_priority", "priority must be critical, high, medium, or low")
	}
	reason, _, _ := parser.RedactSensitive(in.Reason)
	if reason == "" {
		return nil, model.NewError(422, "reason_required", "triage rationale/reason is required")
	}

	if err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()

		var sysID, curStatus, curPrio, origPrio, curSLA, origSLA string
		var cycleNo, rowVer int
		err = tx.QueryRow(
			`SELECT system_id, status, priority, original_priority, sla_due, original_sla_due, cycle_no, row_version
			 FROM instances WHERE id = ? AND workspace_id = ?`,
			instanceID, model.DefaultWorkspaceID,
		).Scan(&sysID, &curStatus, &curPrio, &origPrio, &curSLA, &origSLA, &cycleNo, &rowVer)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if err != nil {
			return err
		}
		if !s.canAccessSystemQ(tx, user, sysID) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
			return model.NewError(409, "version_conflict", "instance was modified concurrently")
		}
		if !slices.Contains([]string{"new", "triaged", "assigned", "remediating", "reopened"}, curStatus) {
			return model.NewError(409, "invalid_state", "cannot triage instance in status "+curStatus)
		}

		nextSLA := curSLA
		nextOrigSLA := origSLA
		nextOrigPrio := origPrio
		if nextOrigPrio == "" || nextOrigPrio == "unknown" {
			nextOrigPrio = prio
		}

		if nextOrigSLA == "" {
			if strings.TrimSpace(in.SLADue) != "" {
				if _, err := time.Parse("2006-01-02", in.SLADue); err != nil {
					return model.NewError(422, "invalid_sla_due", "sla_due must be YYYY-MM-DD")
				}
				nextSLA = in.SLADue
			} else {
				nextSLA = s.computeDefaultSLADue(prio)
			}
			nextOrigSLA = nextSLA
		} else {
			if priorityRank(prio) > priorityRank(curPrio) {
				candidate := s.computeDefaultSLADue(prio)
				if in.SLADue != "" {
					if _, err := time.Parse("2006-01-02", in.SLADue); err == nil {
						candidate = in.SLADue
					}
				}
				if candidate < curSLA {
					nextSLA = candidate
				}
			}
		}

		nextStatus := curStatus
		if curStatus == "new" {
			nextStatus = "triaged"
		}
		overdue, _ := s.computeOverdue(nextStatus, nextSLA)
		now := s.NowISO()

		_, err = tx.Exec(
			`UPDATE instances SET status = ?, priority = ?, original_priority = ?, sla_due = ?, original_sla_due = ?,
			   is_overdue = ?, row_version = row_version + 1, updated_at = ?
			 WHERE id = ? AND row_version = ?`,
			nextStatus, prio, nextOrigPrio, nextSLA, nextOrigSLA, boolToInt(overdue), now, instanceID, rowVer,
		)
		if err != nil {
			return err
		}
		_, _ = tx.Exec(
			`UPDATE instance_cycles SET original_sla_due = CASE WHEN original_sla_due = '' THEN ? ELSE original_sla_due END,
			   effective_sla_due = ? WHERE instance_id = ? AND cycle_no = ?`,
			nextOrigSLA, nextSLA, instanceID, cycleNo,
		)
		_, _ = tx.Exec(
			`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 'triage', ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, cycleNo,
			curStatus, nextStatus, fmt.Sprintf("Priority %s -> %s (SLA %s, orig %s): %s", curPrio, prio, nextSLA, nextOrigSLA, reason),
			user.ID, user.Nickname, now,
		)
		_ = s.recordAuditTx(tx, user, "instance", instanceID, "triage",
			map[string]any{"status": curStatus, "priority": curPrio, "sla_due": curSLA},
			map[string]any{"status": nextStatus, "priority": prio, "sla_due": nextSLA, "original_sla_due": nextOrigSLA, "is_overdue": overdue},
			reason, reqID,
		)
		return tx.Commit()
	}(); err != nil {
		return nil, err
	}
	return s.GetInstance(user, instanceID)
}

// --- Assign Owner ---

type AssignOwnerInput struct {
	OwnerID         int64  `json:"owner_id"`
	OwnerName       string `json:"owner_name"`
	Reason          string `json:"reason"`
	ExpectedVersion int    `json:"expected_version"`
}

func (s *Service) AssignInstance(user *model.User, instanceID string, in AssignOwnerInput, reqID string) (*model.Instance, error) {
	if user == nil || !user.Permissions.CanAssign {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to assign owner")
	}
	if in.OwnerID <= 0 {
		return nil, model.NewError(422, "owner_required", "owner_id must be positive")
	}
	ownerName := strings.TrimSpace(in.OwnerName)
	if ownerName == "" {
		ownerName = fmt.Sprintf("Member #%d", in.OwnerID)
	}

	if err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()

		var sysID, curStatus string
		var cycleNo, rowVer int
		err = tx.QueryRow(`SELECT system_id, status, cycle_no, row_version FROM instances WHERE id = ?`, instanceID).
			Scan(&sysID, &curStatus, &cycleNo, &rowVer)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if err != nil {
			return err
		}
		if !s.canAccessSystemQ(tx, user, sysID) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
			return model.NewError(409, "version_conflict", "instance was modified concurrently")
		}
		if !slices.Contains([]string{"new", "triaged", "assigned", "reopened", "remediating"}, curStatus) {
			return model.NewError(409, "invalid_state", "cannot assign owner in status "+curStatus)
		}
		nextStatus := curStatus
		if slices.Contains([]string{"new", "triaged", "reopened"}, curStatus) {
			nextStatus = "assigned"
		}
		now := s.NowISO()
		_, err = tx.Exec(
			`UPDATE instances SET owner_id = ?, owner_name = ?, status = ?, row_version = row_version + 1, updated_at = ?
			 WHERE id = ? AND row_version = ?`,
			in.OwnerID, ownerName, nextStatus, now, instanceID, rowVer,
		)
		if err != nil {
			return err
		}
		reason, _, _ := parser.RedactSensitive(in.Reason)
		if reason == "" {
			reason = "Assigned to " + ownerName
		}
		_, _ = tx.Exec(
			`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 'assign', ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, cycleNo,
			curStatus, nextStatus, reason, user.ID, user.Nickname, now,
		)
		_ = s.recordAuditTx(tx, user, "instance", instanceID, "assign", nil,
			map[string]any{"owner_id": in.OwnerID, "owner_name": ownerName, "status": nextStatus}, reason, reqID)
		return tx.Commit()
	}(); err != nil {
		return nil, err
	}
	return s.GetInstance(user, instanceID)
}

// --- Start Remediation & Submit Fix ---

type StartRemediationInput struct {
	BlockedReason   string `json:"blocked_reason"`
	Note            string `json:"note"`
	ExpectedVersion int    `json:"expected_version"`
}

func (s *Service) StartRemediation(user *model.User, instanceID string, in StartRemediationInput, reqID string) (*model.Instance, error) {
	if user == nil || !user.Permissions.CanRemediate {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to start remediation")
	}
	if err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()

		var sysID, curStatus string
		var cycleNo, rowVer int
		err = tx.QueryRow(`SELECT system_id, status, cycle_no, row_version FROM instances WHERE id = ?`, instanceID).
			Scan(&sysID, &curStatus, &cycleNo, &rowVer)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if err != nil {
			return err
		}
		if !s.canAccessSystemQ(tx, user, sysID) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
			return model.NewError(409, "version_conflict", "instance was modified concurrently")
		}
		if !slices.Contains([]string{"triaged", "assigned", "reopened", "remediating"}, curStatus) {
			return model.NewError(409, "invalid_state", "cannot start remediation from status "+curStatus)
		}
		blocked, _, _ := parser.RedactSensitive(in.BlockedReason)
		note, _, _ := parser.RedactSensitive(in.Note)
		now := s.NowISO()
		_, err = tx.Exec(
			`UPDATE instances SET status = 'remediating', blocked_reason = ?, row_version = row_version + 1, updated_at = ?
			 WHERE id = ? AND row_version = ?`,
			blocked, now, instanceID, rowVer,
		)
		if err != nil {
			return err
		}
		if note == "" {
			note = "Remediation started"
		}
		_, _ = tx.Exec(
			`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, 'remediating', 'start_remediation', ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, cycleNo,
			curStatus, note, user.ID, user.Nickname, now,
		)
		_ = s.recordAuditTx(tx, user, "instance", instanceID, "start_remediation",
			map[string]any{"status": curStatus}, map[string]any{"status": "remediating", "blocked_reason": blocked}, note, reqID)
		return tx.Commit()
	}(); err != nil {
		return nil, err
	}
	return s.GetInstance(user, instanceID)
}

type SubmitFixInput struct {
	ChangeRef       string `json:"change_ref"`
	FixEvidence     string `json:"fix_evidence"`
	ExpectedVersion int    `json:"expected_version"`
}

func (s *Service) SubmitFix(user *model.User, instanceID string, in SubmitFixInput, reqID string) (*model.Instance, error) {
	if user == nil || !user.Permissions.CanRemediate {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to submit fix")
	}
	changeRef, _, _ := parser.RedactSensitive(in.ChangeRef)
	evidence, _, _ := parser.RedactSensitive(in.FixEvidence)
	if changeRef == "" && evidence == "" {
		return nil, model.NewError(422, "evidence_required", "change_ref or fix_evidence is required")
	}

	if err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()

		var sysID, curStatus string
		var cycleNo, rowVer int
		err = tx.QueryRow(`SELECT system_id, status, cycle_no, row_version FROM instances WHERE id = ?`, instanceID).
			Scan(&sysID, &curStatus, &cycleNo, &rowVer)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if err != nil {
			return err
		}
		if !s.canAccessSystemQ(tx, user, sysID) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
			return model.NewError(409, "version_conflict", "instance was modified concurrently")
		}
		if !slices.Contains([]string{"assigned", "remediating"}, curStatus) {
			return model.NewError(409, "invalid_state", "fix can only be submitted from assigned or remediating status")
		}

		now := s.NowISO()
		_, err = tx.Exec(
			`UPDATE instances SET status = 'pending_retest', fix_submitter_id = ?, fix_submitter_name = ?,
			   fix_change_ref = ?, fix_evidence = ?, blocked_reason = '', row_version = row_version + 1, updated_at = ?
			 WHERE id = ? AND row_version = ?`,
			user.ID, user.Nickname, changeRef, evidence, now, instanceID, rowVer,
		)
		if err != nil {
			return err
		}
		_, _ = tx.Exec(
			`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, 'pending_retest', 'submit_fix', ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, cycleNo,
			curStatus, fmt.Sprintf("Fix submitted (%s): %s", changeRef, evidence), user.ID, user.Nickname, now,
		)
		_ = s.recordAuditTx(tx, user, "instance", instanceID, "submit_fix",
			map[string]any{"status": curStatus},
			map[string]any{"status": "pending_retest", "fix_submitter_id": user.ID, "change_ref": changeRef},
			evidence, reqID,
		)
		return tx.Commit()
	}(); err != nil {
		return nil, err
	}
	return s.GetInstance(user, instanceID)
}

// --- SLA Extension (VU-04: preserves original_sla_due) ---

type ExtensionInput struct {
	NewSLADue       string `json:"new_sla_due"`
	Reason          string `json:"reason"`
	ExpectedVersion int    `json:"expected_version"`
}

func (s *Service) ApproveExtension(user *model.User, instanceID string, in ExtensionInput, reqID string) (*model.Instance, error) {
	if user == nil || !user.Permissions.CanApproveExtension {
		return nil, model.NewError(403, "forbidden", "only security administrators or security ops can approve SLA extensions")
	}
	if _, err := time.Parse("2006-01-02", strings.TrimSpace(in.NewSLADue)); err != nil {
		return nil, model.NewError(422, "invalid_date", "new_sla_due must be YYYY-MM-DD")
	}
	reason, _, _ := parser.RedactSensitive(in.Reason)
	if reason == "" {
		return nil, model.NewError(422, "reason_required", "extension reason is required")
	}

	if err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()

		var sysID, curStatus, curSLA, origSLA string
		var cycleNo, rowVer int
		err = tx.QueryRow(`SELECT system_id, status, sla_due, original_sla_due, cycle_no, row_version FROM instances WHERE id = ?`, instanceID).
			Scan(&sysID, &curStatus, &curSLA, &origSLA, &cycleNo, &rowVer)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if err != nil {
			return err
		}
		if !s.canAccessSystemQ(tx, user, sysID) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
			return model.NewError(409, "version_conflict", "instance was modified concurrently")
		}
		if !isActiveStatus(curStatus) {
			return model.NewError(409, "invalid_state", "cannot extend SLA for non-active instance")
		}
		if origSLA == "" {
			origSLA = curSLA
		}
		if curSLA != "" && in.NewSLADue <= curSLA {
			return model.NewError(422, "invalid_extension", "new_sla_due must be later than current sla_due")
		}

		now := s.NowISO()
		overdue, _ := s.computeOverdue(curStatus, in.NewSLADue)
		_, err = tx.Exec(
			`INSERT INTO sla_extensions(id, workspace_id, domain_id, instance_id, cycle_no, original_sla_due, new_sla_due, reason, approver_id, approver_name, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, cycleNo,
			origSLA, in.NewSLADue, reason, user.ID, user.Nickname, now,
		)
		if err != nil {
			return err
		}
		_, err = tx.Exec(
			`UPDATE instances SET sla_due = ?, original_sla_due = ?, is_overdue = ?, row_version = row_version + 1, updated_at = ?
			 WHERE id = ? AND row_version = ?`,
			in.NewSLADue, origSLA, boolToInt(overdue), now, instanceID, rowVer,
		)
		if err != nil {
			return err
		}
		_, _ = tx.Exec(
			`UPDATE instance_cycles SET effective_sla_due = ? WHERE instance_id = ? AND cycle_no = ?`,
			in.NewSLADue, instanceID, cycleNo,
		)
		_, _ = tx.Exec(
			`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 'approve_extension', ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, cycleNo,
			curStatus, curStatus, fmt.Sprintf("SLA extended %s -> %s (original baseline %s preserved): %s", curSLA, in.NewSLADue, origSLA, reason),
			user.ID, user.Nickname, now,
		)
		_ = s.recordAuditTx(tx, user, "instance", instanceID, "approve_extension",
			map[string]any{"sla_due": curSLA, "original_sla_due": origSLA},
			map[string]any{"sla_due": in.NewSLADue, "original_sla_due": origSLA},
			reason, reqID,
		)
		return tx.Commit()
	}(); err != nil {
		return nil, err
	}
	return s.GetInstance(user, instanceID)
}

// --- Dual-Person Independent Retest (VU-03) ---

type RetestInput struct {
	ScanRunID        string `json:"scan_run_id"`
	CoverageManifest string `json:"coverage_manifest"`
	Result           string `json:"result"` // passed, failed
	Notes            string `json:"notes"`
	EvidenceFileID   string `json:"evidence_file_id"`
	ExpectedVersion  int    `json:"expected_version"`
}

func (s *Service) VerifyRetest(user *model.User, instanceID string, in RetestInput, reqID string) (*model.Instance, error) {
	if user == nil || !user.Permissions.CanVerifyRetest {
		return nil, model.NewError(403, "forbidden", "only independent verifiers or security ops can verify retests")
	}
	result := strings.ToLower(strings.TrimSpace(in.Result))
	if result != "passed" && result != "failed" {
		return nil, model.NewError(422, "invalid_result", "result must be passed or failed")
	}
	coverage, _, _ := parser.RedactSensitive(in.CoverageManifest)
	notes, _, _ := parser.RedactSensitive(in.Notes)
	if coverage == "" {
		return nil, model.NewError(422, "coverage_required", "coverage_manifest is required for independent verification")
	}

	if err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()

		var sysID, curStatus string
		var fixSubmitterID int64
		var cycleNo, rowVer int
		err = tx.QueryRow(
			`SELECT system_id, status, fix_submitter_id, cycle_no, row_version FROM instances WHERE id = ?`,
			instanceID,
		).Scan(&sysID, &curStatus, &fixSubmitterID, &cycleNo, &rowVer)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if err != nil {
			return err
		}
		if !s.canAccessSystemQ(tx, user, sysID) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
			return model.NewError(409, "version_conflict", "instance was modified concurrently")
		}
		if !slices.Contains([]string{"pending_retest", "remediating"}, curStatus) {
			return model.NewError(409, "invalid_state", "instance must be in pending_retest or remediating for retest")
		}

		if fixSubmitterID > 0 && user.ID == fixSubmitterID {
			return model.NewError(403, "self_verification_forbidden", "fix submitter cannot self-verify remediation; independent verifier required")
		}

		now := s.NowISO()
		_, err = tx.Exec(
			`INSERT INTO retests(id, workspace_id, domain_id, instance_id, cycle_no, scan_run_id, verifier_id, verifier_name, coverage_manifest, result, notes, evidence_file_id, verified_at, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, cycleNo,
			strings.TrimSpace(in.ScanRunID), user.ID, user.Nickname, coverage, result, notes, strings.TrimSpace(in.EvidenceFileID), now, now,
		)
		if err != nil {
			return err
		}

		nextStatus := "remediating"
		if result == "passed" {
			nextStatus = "resolved"
			var openedAt string
			_ = tx.QueryRow(`SELECT opened_at FROM instance_cycles WHERE instance_id = ? AND cycle_no = ?`, instanceID, cycleNo).Scan(&openedAt)
			durSec := int64(0)
			if t0, err := time.Parse(time.RFC3339, openedAt); err == nil {
				d := int64(s.Now().Sub(t0).Seconds())
				if d < 0 {
					d = 0
				}
				durSec = d
			}
			_, err = tx.Exec(
				`UPDATE instances SET status = 'resolved', resolved_at = ?, resolved_duration_sec = ?, is_overdue = 0,
				   last_retest_suggestion = '', row_version = row_version + 1, updated_at = ?
				 WHERE id = ? AND row_version = ?`,
				now, durSec, now, instanceID, rowVer,
			)
			if err != nil {
				return err
			}
			_, _ = tx.Exec(
				`UPDATE instance_cycles SET resolved_at = ?, duration_sec = ?, outcome = 'resolved' WHERE instance_id = ? AND cycle_no = ?`,
				now, durSec, instanceID, cycleNo,
			)
		} else {
			_, err = tx.Exec(
				`UPDATE instances SET status = 'remediating', last_retest_suggestion = '', row_version = row_version + 1, updated_at = ?
				 WHERE id = ? AND row_version = ?`,
				now, instanceID, rowVer,
			)
			if err != nil {
				return err
			}
		}

		_, _ = tx.Exec(
			`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 'verify_retest', ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, cycleNo,
			curStatus, nextStatus, fmt.Sprintf("Retest %s (coverage: %s): %s", result, coverage, notes),
			user.ID, user.Nickname, now,
		)
		_ = s.recordAuditTx(tx, user, "instance", instanceID, "verify_retest",
			map[string]any{"status": curStatus},
			map[string]any{"status": nextStatus, "result": result, "coverage": coverage},
			notes, reqID,
		)
		return tx.Commit()
	}(); err != nil {
		return nil, err
	}
	return s.GetInstance(user, instanceID)
}

// --- Exceptions (False Positive / Accepted Risk) ---

func (s *Service) allowedActionsForException(user *model.User, ex *model.ExceptionRecord) []string {
	if user == nil {
		return []string{}
	}
	out := []string{}
	if ex.Status == "pending" && user.Permissions.CanApproveException && user.ID != ex.RequesterID {
		out = append(out, "review")
	}
	if ex.Status == "approved" && user.Permissions.CanApproveException {
		out = append(out, "revoke")
	}
	return out
}

type RequestExceptionInput struct {
	Type                string `json:"type"` // false_positive, accepted_risk
	Reason              string `json:"reason"`
	CompensatingControl string `json:"compensating_control"`
	EvidenceFileID      string `json:"evidence_file_id"`
	ExpiresAt           string `json:"expires_at"` // required for accepted_risk (YYYY-MM-DD)
	ExpectedVersion     int    `json:"expected_version"`
}

func (s *Service) RequestException(user *model.User, instanceID string, in RequestExceptionInput, reqID string) (*model.ExceptionRecord, error) {
	if user == nil || !user.Permissions.CanRequestException {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to request exception")
	}
	exType := strings.ToLower(strings.TrimSpace(in.Type))
	if exType != "false_positive" && exType != "accepted_risk" {
		return nil, model.NewError(422, "invalid_type", "type must be false_positive or accepted_risk")
	}
	reason, _, _ := parser.RedactSensitive(in.Reason)
	if reason == "" {
		return nil, model.NewError(422, "reason_required", "exception reason is required")
	}
	control, _, _ := parser.RedactSensitive(in.CompensatingControl)
	expiresAt := strings.TrimSpace(in.ExpiresAt)
	if exType == "accepted_risk" {
		if _, err := time.Parse("2006-01-02", expiresAt); err != nil {
			return nil, model.NewError(422, "expires_at_required", "accepted_risk requires a valid YYYY-MM-DD expires_at date")
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var sysID, curStatus string
	var cycleNo, rowVer int
	err = tx.QueryRow(`SELECT system_id, status, cycle_no, row_version FROM instances WHERE id = ?`, instanceID).
		Scan(&sysID, &curStatus, &cycleNo, &rowVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, model.NewError(404, "not_found", "vulnerability instance not found")
	}
	if err != nil {
		return nil, err
	}
	if !s.canAccessSystemQ(tx, user, sysID) {
		return nil, model.NewError(404, "not_found", "vulnerability instance not found")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
		return nil, model.NewError(409, "version_conflict", "instance was modified concurrently")
	}

	var nextStatus string
	if exType == "false_positive" {
		if !slices.Contains([]string{"new", "triaged"}, curStatus) {
			return nil, model.NewError(409, "invalid_state", "false_positive can only be requested from new or triaged status")
		}
		nextStatus = "false_positive_pending"
	} else {
		if !slices.Contains([]string{"new", "triaged", "assigned", "remediating", "pending_retest", "reopened"}, curStatus) {
			return nil, model.NewError(409, "invalid_state", "accepted_risk can only be requested for active instances")
		}
		nextStatus = "exception_pending"
	}

	now := s.NowISO()
	excID := uuid.NewString()
	_, err = tx.Exec(
		`INSERT INTO exceptions(
			id, workspace_id, domain_id, instance_id, type, reason, compensating_control, evidence_file_id,
			requester_id, requester_name, expires_at, previous_status, status, row_version, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?)`,
		excID, model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, exType, reason, control,
		strings.TrimSpace(in.EvidenceFileID), user.ID, user.Nickname, expiresAt, curStatus, now, now,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`UPDATE instances SET status = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?`,
		nextStatus, now, instanceID, rowVer,
	)
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(
		`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 'request_exception', ?, ?, ?, ?)`,
		uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, cycleNo,
		curStatus, nextStatus, fmt.Sprintf("Requested %s: %s", exType, reason), user.ID, user.Nickname, now,
	)
	_ = s.recordAuditTx(tx, user, "exception", excID, "request", nil,
		map[string]any{"instance_id": instanceID, "type": exType, "expires_at": expiresAt}, reason, reqID)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	rec := &model.ExceptionRecord{
		ID: excID, InstanceID: instanceID, Type: exType, Reason: reason,
		CompensatingControl: control, EvidenceFileID: strings.TrimSpace(in.EvidenceFileID),
		RequesterID: user.ID, RequesterName: user.Nickname, ExpiresAt: expiresAt,
		PreviousStatus: curStatus, Status: "pending", RowVersion: 1, CreatedAt: now, UpdatedAt: now,
	}
	rec.AllowedActions = s.allowedActionsForException(user, rec)
	return rec, nil
}

type ReviewExceptionInput struct {
	Decision        string `json:"decision"` // approve, reject
	ReviewNote      string `json:"review_note"`
	ExpectedVersion int    `json:"expected_version"`
}

func (s *Service) ReviewException(user *model.User, exceptionID string, in ReviewExceptionInput, reqID string) (*model.ExceptionRecord, error) {
	if user == nil || !user.Permissions.CanApproveException {
		return nil, model.NewError(403, "forbidden", "only security approvers can review exceptions")
	}
	decision := strings.ToLower(strings.TrimSpace(in.Decision))
	if decision != "approve" && decision != "reject" {
		return nil, model.NewError(422, "invalid_decision", "decision must be approve or reject")
	}
	note, _, _ := parser.RedactSensitive(in.ReviewNote)

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var ex model.ExceptionRecord
	var sysID string
	var cycleNo int
	err = tx.QueryRow(
		`SELECT e.id, e.instance_id, e.type, e.reason, e.compensating_control, e.evidence_file_id,
		        e.requester_id, e.requester_name, e.expires_at, e.previous_status, e.status, e.row_version,
		        i.system_id, i.cycle_no
		 FROM exceptions e JOIN instances i ON i.id = e.instance_id
		 WHERE e.id = ? AND e.workspace_id = ?`,
		exceptionID, model.DefaultWorkspaceID,
	).Scan(
		&ex.ID, &ex.InstanceID, &ex.Type, &ex.Reason, &ex.CompensatingControl, &ex.EvidenceFileID,
		&ex.RequesterID, &ex.RequesterName, &ex.ExpiresAt, &ex.PreviousStatus, &ex.Status, &ex.RowVersion,
		&sysID, &cycleNo,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, model.NewError(404, "not_found", "exception request not found")
	}
	if err != nil {
		return nil, err
	}
	if !s.canAccessSystemQ(tx, user, sysID) {
		return nil, model.NewError(404, "not_found", "exception request not found")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != ex.RowVersion {
		return nil, model.NewError(409, "version_conflict", "exception was modified concurrently")
	}
	if ex.Status != "pending" {
		return nil, model.NewError(409, "invalid_state", "only pending exceptions can be reviewed")
	}
	// Segregation of duties: requester cannot self-approve!
	if user.ID == ex.RequesterID {
		return nil, model.NewError(403, "self_approval_forbidden", "requester cannot self-approve exception request")
	}

	now := s.NowISO()
	var nextExcStatus, nextInstStatus, fromInstStatus string
	if ex.Type == "false_positive" {
		fromInstStatus = "false_positive_pending"
		if decision == "approve" {
			nextExcStatus = "approved"
			nextInstStatus = "false_positive"
		} else {
			nextExcStatus = "rejected"
			nextInstStatus = "triaged"
		}
	} else {
		fromInstStatus = "exception_pending"
		if decision == "approve" {
			nextExcStatus = "approved"
			nextInstStatus = "accepted_risk"
		} else {
			nextExcStatus = "rejected"
			nextInstStatus = ex.PreviousStatus
			if nextInstStatus == "" {
				nextInstStatus = "triaged"
			}
		}
	}

	_, err = tx.Exec(
		`UPDATE exceptions SET status = ?, approver_id = ?, approver_name = ?, review_note = ?, row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND row_version = ?`,
		nextExcStatus, user.ID, user.Nickname, note, now, exceptionID, ex.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`UPDATE instances SET status = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?`,
		nextInstStatus, now, ex.InstanceID,
	)
	if err != nil {
		return nil, err
	}
	if decision == "approve" {
		_, _ = tx.Exec(
			`UPDATE instance_cycles SET outcome = ? WHERE instance_id = ? AND cycle_no = ?`,
			nextInstStatus, ex.InstanceID, cycleNo,
		)
	}
	_, _ = tx.Exec(
		`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 'review_exception', ?, ?, ?, ?)`,
		uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, ex.InstanceID, cycleNo,
		fromInstStatus, nextInstStatus, fmt.Sprintf("Exception %s (%s): %s", decision, ex.Type, note),
		user.ID, user.Nickname, now,
	)
	_ = s.recordAuditTx(tx, user, "exception", exceptionID, "review_"+decision,
		map[string]any{"status": "pending"},
		map[string]any{"status": nextExcStatus, "instance_status": nextInstStatus},
		note, reqID,
	)
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	ex.Status = nextExcStatus
	ex.ApproverID = user.ID
	ex.ApproverName = user.Nickname
	ex.ReviewNote = note
	ex.RowVersion++
	ex.UpdatedAt = now
	ex.AllowedActions = s.allowedActionsForException(user, &ex)
	return &ex, nil
}

type RevokeExceptionInput struct {
	Reason          string `json:"reason"`
	ExpectedVersion int    `json:"expected_version"`
}

func (s *Service) RevokeException(user *model.User, exceptionID string, in RevokeExceptionInput, reqID string) (*model.ExceptionRecord, error) {
	if user == nil || !user.Permissions.CanApproveException {
		return nil, model.NewError(403, "forbidden", "only security approvers can revoke exceptions")
	}
	reason, _, _ := parser.RedactSensitive(in.Reason)
	if reason == "" {
		return nil, model.NewError(422, "reason_required", "revoke reason is required")
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var ex model.ExceptionRecord
	var sysID, instStatus string
	var cycleNo int
	err = tx.QueryRow(
		`SELECT e.id, e.instance_id, e.type, e.reason, e.compensating_control, e.evidence_file_id,
		        e.requester_id, e.requester_name, e.approver_id, e.approver_name, e.expires_at, e.previous_status, e.status, e.row_version,
		        i.system_id, i.status, i.cycle_no
		 FROM exceptions e JOIN instances i ON i.id = e.instance_id
		 WHERE e.id = ? AND e.workspace_id = ?`,
		exceptionID, model.DefaultWorkspaceID,
	).Scan(
		&ex.ID, &ex.InstanceID, &ex.Type, &ex.Reason, &ex.CompensatingControl, &ex.EvidenceFileID,
		&ex.RequesterID, &ex.RequesterName, &ex.ApproverID, &ex.ApproverName, &ex.ExpiresAt,
		&ex.PreviousStatus, &ex.Status, &ex.RowVersion, &sysID, &instStatus, &cycleNo,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, model.NewError(404, "not_found", "exception not found")
	}
	if err != nil {
		return nil, err
	}
	if !s.canAccessSystemQ(tx, user, sysID) {
		return nil, model.NewError(404, "not_found", "exception not found")
	}
	if ex.Status != "approved" {
		return nil, model.NewError(409, "invalid_state", "only approved exceptions can be revoked")
	}

	now := s.NowISO()
	_, err = tx.Exec(
		`UPDATE exceptions SET status = 'revoked', revoke_reason = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?`,
		reason, now, exceptionID,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`UPDATE instances SET status = 'triaged', row_version = row_version + 1, updated_at = ? WHERE id = ?`,
		now, ex.InstanceID,
	)
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(`UPDATE instance_cycles SET outcome = 'open' WHERE instance_id = ? AND cycle_no = ?`, ex.InstanceID, cycleNo)
	_, _ = tx.Exec(
		`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, 'triaged', 'revoke_exception', ?, ?, ?, ?)`,
		uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, ex.InstanceID, cycleNo,
		instStatus, "Exception revoked: "+reason, user.ID, user.Nickname, now,
	)
	_ = s.recordAuditTx(tx, user, "exception", exceptionID, "revoke",
		map[string]any{"status": "approved"}, map[string]any{"status": "revoked", "instance_status": "triaged"}, reason, reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	ex.Status = "revoked"
	ex.RevokeReason = reason
	ex.RowVersion++
	ex.UpdatedAt = now
	ex.AllowedActions = []string{}
	return &ex, nil
}

func (s *Service) ListExceptions(user *model.User, statusFilter string) ([]model.ExceptionRecord, error) {
	_, _ = s.SweepExpiredExceptions()
	all, allowedIDs := s.AuthorizedSystemIDs(user)
	if !all && len(allowedIDs) == 0 {
		return []model.ExceptionRecord{}, nil
	}
	q := `SELECT e.id, e.instance_id, i.instance_code, d.title, s.code,
	             e.type, e.reason, e.compensating_control, e.evidence_file_id,
	             e.requester_id, e.requester_name, e.approver_id, e.approver_name,
	             e.expires_at, e.previous_status, e.status, e.review_note, e.revoke_reason, e.row_version, e.created_at, e.updated_at
	      FROM exceptions e
	      JOIN instances i ON i.id = e.instance_id
	      JOIN systems s ON s.id = i.system_id
	      JOIN vulnerability_defs d ON d.id = i.definition_id
	      WHERE e.workspace_id = ?`
	args := []any{model.DefaultWorkspaceID}
	if !all {
		ph := strings.TrimRight(strings.Repeat("?,", len(allowedIDs)), ",")
		q += ` AND i.system_id IN (` + ph + `)`
		for _, id := range allowedIDs {
			args = append(args, id)
		}
	}
	if statusFilter != "" && statusFilter != "all" {
		q += ` AND e.status = ?`
		args = append(args, statusFilter)
	}
	q += ` ORDER BY CASE e.status WHEN 'pending' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END, e.updated_at DESC`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.ExceptionRecord{}
	for rows.Next() {
		var ex model.ExceptionRecord
		if err := rows.Scan(&ex.ID, &ex.InstanceID, &ex.InstanceCode, &ex.InstanceTitle, &ex.SystemCode,
			&ex.Type, &ex.Reason, &ex.CompensatingControl, &ex.EvidenceFileID,
			&ex.RequesterID, &ex.RequesterName, &ex.ApproverID, &ex.ApproverName,
			&ex.ExpiresAt, &ex.PreviousStatus, &ex.Status, &ex.ReviewNote, &ex.RevokeReason, &ex.RowVersion, &ex.CreatedAt, &ex.UpdatedAt); err != nil {
			return nil, err
		}
		ex.AllowedActions = s.allowedActionsForException(user, &ex)
		out = append(out, ex)
	}
	return out, nil
}

// --- Reopen Resolved Instance (VU-05: increments cycle_no, preserves first_seen and old cycle duration) ---

type ReopenInput struct {
	Reason          string `json:"reason"`
	ScanRunID       string `json:"scan_run_id"`
	ExpectedVersion int    `json:"expected_version"`
}

func (s *Service) ReopenInstance(user *model.User, instanceID string, in ReopenInput, reqID string) (*model.Instance, error) {
	if user == nil || !user.Permissions.CanReopen {
		return nil, model.NewError(403, "forbidden", "only security ops or verifiers can reopen resolved instances")
	}
	reason, _, _ := parser.RedactSensitive(in.Reason)
	if reason == "" {
		return nil, model.NewError(422, "reason_required", "reopen evidence/reason is required")
	}

	if err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()

		var sysID, curStatus, priority string
		var cycleNo, rowVer int
		err = tx.QueryRow(`SELECT system_id, status, priority, cycle_no, row_version FROM instances WHERE id = ?`, instanceID).
			Scan(&sysID, &curStatus, &priority, &cycleNo, &rowVer)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if err != nil {
			return err
		}
		if !s.canAccessSystemQ(tx, user, sysID) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
			return model.NewError(409, "version_conflict", "instance was modified concurrently")
		}
		if curStatus != "resolved" {
			return model.NewError(409, "invalid_state", "only resolved instances can be reopened")
		}

		nextCycle := cycleNo + 1
		newSLA := s.computeDefaultSLADue(priority)
		now := s.NowISO()
		_, err = tx.Exec(
			`UPDATE instances SET status = 'reopened', cycle_no = ?, last_seen = ?, sla_due = ?, original_sla_due = ?,
			   is_overdue = 0, last_retest_suggestion = '', row_version = row_version + 1, updated_at = ?
			 WHERE id = ? AND row_version = ?`,
			nextCycle, now, newSLA, newSLA, now, instanceID, rowVer,
		)
		if err != nil {
			return err
		}
		_, err = tx.Exec(
			`INSERT INTO instance_cycles(id, workspace_id, domain_id, instance_id, cycle_no, opened_at, original_sla_due, effective_sla_due, outcome, reopen_reason, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, nextCycle,
			now, newSLA, newSLA, reason, now,
		)
		if err != nil {
			return err
		}
		_, _ = tx.Exec(
			`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
			 VALUES (?, ?, ?, ?, ?, 'resolved', 'reopened', 'reopen', ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, nextCycle,
			fmt.Sprintf("Cycle %d reopened: %s", nextCycle, reason), user.ID, user.Nickname, now,
		)
		_ = s.recordAuditTx(tx, user, "instance", instanceID, "reopen",
			map[string]any{"status": "resolved", "cycle_no": cycleNo},
			map[string]any{"status": "reopened", "cycle_no": nextCycle, "sla_due": newSLA},
			reason, reqID,
		)
		return tx.Commit()
	}(); err != nil {
		return nil, err
	}
	return s.GetInstance(user, instanceID)
}

// --- Merge & Split (VU-06) ---

type MergeInput struct {
	TargetInstanceID  string   `json:"target_instance_id"`
	SourceInstanceIDs []string `json:"source_instance_ids"`
	Reason            string   `json:"reason"`
}

func (s *Service) PreviewMerge(user *model.User, in MergeInput) (*model.MergePreview, error) {
	if user == nil || (!user.Permissions.CanMergeSplit && user.Role != "system_owner") {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to preview merge")
	}
	if strings.TrimSpace(in.TargetInstanceID) == "" || len(in.SourceInstanceIDs) == 0 {
		return nil, model.NewError(422, "invalid_merge", "target_instance_id and source_instance_ids are required")
	}

	target, err := s.GetInstance(user, in.TargetInstanceID)
	if err != nil {
		return nil, err
	}
	prev := &model.MergePreview{
		TargetInstanceID:  target.ID,
		SourceInstanceIDs: in.SourceInstanceIDs,
		SystemID:          target.SystemID,
		TotalObservations: target.ObservationCount,
		AffectedTaskLinks: len(target.TaskLinks),
		MaxCycleNo:        target.CycleNo,
		EarliestFirstSeen: target.FirstSeen,
		LatestLastSeen:    target.LastSeen,
	}

	for _, sid := range in.SourceInstanceIDs {
		if sid == target.ID {
			continue
		}
		src, err := s.GetInstance(user, sid)
		if err != nil {
			return nil, err
		}
		if src.SystemID != target.SystemID {
			prev.CrossSystemBlocked = true
			prev.BlockedReason = fmt.Sprintf("cross-system merge forbidden: %s (%s) != %s (%s)", src.InstanceCode, src.SystemCode, target.InstanceCode, target.SystemCode)
		}
		prev.TotalObservations += src.ObservationCount
		prev.AffectedTaskLinks += len(src.TaskLinks)
		if src.CycleNo > prev.MaxCycleNo {
			prev.MaxCycleNo = src.CycleNo
		}
		if src.FirstSeen < prev.EarliestFirstSeen {
			prev.EarliestFirstSeen = src.FirstSeen
		}
		if src.LastSeen > prev.LatestLastSeen {
			prev.LatestLastSeen = src.LastSeen
		}
	}
	return prev, nil
}

func (s *Service) MergeInstances(user *model.User, in MergeInput, reqID string) (*model.Instance, error) {
	if user == nil || !user.Permissions.CanMergeSplit {
		return nil, model.NewError(403, "forbidden", "only security administrators or security ops can merge instances")
	}
	prev, err := s.PreviewMerge(user, in)
	if err != nil {
		return nil, err
	}
	if prev.CrossSystemBlocked {
		return nil, model.NewError(422, "cross_system_merge_forbidden", prev.BlockedReason)
	}
	reason, _, _ := parser.RedactSensitive(in.Reason)
	if reason == "" {
		reason = "Merged duplicate vulnerability instances"
	}

	if err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()

		now := s.NowISO()
		for _, srcID := range in.SourceInstanceIDs {
			if srcID == in.TargetInstanceID {
				continue
			}
			var srcHash, srcCode string
			err := tx.QueryRow(`SELECT location_hash, instance_code FROM instances WHERE id = ? AND status != 'merged'`, srcID).Scan(&srcHash, &srcCode)
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			if err != nil {
				return err
			}

			_, err = tx.Exec(
				`INSERT OR IGNORE INTO instance_observations(instance_id, observation_id, created_at)
				 SELECT ?, observation_id, created_at FROM instance_observations WHERE instance_id = ?`,
				in.TargetInstanceID, srcID,
			)
			if err != nil {
				return err
			}
			_, err = tx.Exec(`DELETE FROM instance_observations WHERE instance_id = ?`, srcID)
			if err != nil {
				return err
			}

			_, _ = tx.Exec(
				`UPDATE OR IGNORE task_links SET entity_id = ? WHERE entity_type = 'instance' AND entity_id = ?`,
				in.TargetInstanceID, srcID,
			)

			_, err = tx.Exec(
				`INSERT INTO identity_aliases(id, workspace_id, domain_id, instance_id, source, fingerprint, alias_kind, reason, actor_id, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, 'merge', ?, ?, ?)`,
				uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, in.TargetInstanceID,
				srcCode, srcHash, reason, user.ID, now,
			)
			if err != nil {
				return err
			}

			_, err = tx.Exec(
				`UPDATE instances SET status = 'merged', merged_into_id = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?`,
				in.TargetInstanceID, now, srcID,
			)
			if err != nil {
				return err
			}
			_, _ = tx.Exec(`UPDATE instance_cycles SET outcome = 'merged' WHERE instance_id = ? AND outcome = 'open'`, srcID)
		}

		_, err = tx.Exec(
			`UPDATE instances SET first_seen = ?, last_seen = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?`,
			prev.EarliestFirstSeen, prev.LatestLastSeen, now, in.TargetInstanceID,
		)
		if err != nil {
			return err
		}
		_, _ = tx.Exec(
			`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
			 VALUES (?, ?, ?, ?, ?, 'active', 'active', 'merge', ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, in.TargetInstanceID, prev.MaxCycleNo,
			fmt.Sprintf("Merged %d source instance(s): %s", len(in.SourceInstanceIDs), reason), user.ID, user.Nickname, now,
		)
		_ = s.recordAuditTx(tx, user, "instance", in.TargetInstanceID, "merge", nil,
			map[string]any{"source_instance_ids": in.SourceInstanceIDs}, reason, reqID)

		return tx.Commit()
	}(); err != nil {
		return nil, err
	}
	return s.GetInstance(user, in.TargetInstanceID)
}

type SplitInput struct {
	ObservationIDs    []string `json:"observation_ids"`
	ComponentLocation string   `json:"component_location"`
	Reason            string   `json:"reason"`
}

func (s *Service) SplitInstance(user *model.User, instanceID string, in SplitInput, reqID string) (*model.Instance, error) {
	if user == nil || !user.Permissions.CanMergeSplit {
		return nil, model.NewError(403, "forbidden", "only security administrators or security ops can split instances")
	}
	if len(in.ObservationIDs) == 0 {
		return nil, model.NewError(422, "observations_required", "observation_ids to split into new instance are required")
	}
	reason, _, _ := parser.RedactSensitive(in.Reason)
	if reason == "" {
		reason = "Split mis-merged observation(s) into separate instance"
	}

	var newID string
	if err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()

		var sysID, sysCode, assetID, defID, origHash, origLoc, priority, slaDue, origSLA, ownerName, instCode string
		var ownerID int64
		err = tx.QueryRow(
			`SELECT i.system_id, s.code, i.asset_id, i.definition_id, i.location_hash, i.component_location,
			        i.priority, i.sla_due, i.original_sla_due, i.owner_id, i.owner_name, i.instance_code
			 FROM instances i JOIN systems s ON s.id = i.system_id
			 WHERE i.id = ? AND i.workspace_id = ? AND i.status != 'merged'`,
			instanceID, model.DefaultWorkspaceID,
		).Scan(&sysID, &sysCode, &assetID, &defID, &origHash, &origLoc, &priority, &slaDue, &origSLA, &ownerID, &ownerName, &instCode)
		if errors.Is(err, sql.ErrNoRows) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}
		if err != nil {
			return err
		}
		if !s.canAccessSystemQ(tx, user, sysID) {
			return model.NewError(404, "not_found", "vulnerability instance not found")
		}

		oRows, err := tx.Query(`SELECT observation_id FROM instance_observations WHERE instance_id = ?`, instanceID)
		if err != nil {
			return err
		}
		existingObs := map[string]bool{}
		for oRows.Next() {
			var oid string
			if oRows.Scan(&oid) == nil {
				existingObs[oid] = true
			}
		}
		oRows.Close()

		selected := []string{}
		seenSel := map[string]bool{}
		for _, oid := range in.ObservationIDs {
			if existingObs[oid] && !seenSel[oid] {
				seenSel[oid] = true
				selected = append(selected, oid)
			}
		}
		if len(selected) == 0 {
			return model.NewError(422, "invalid_observations", "none of the specified observation_ids belong to this instance")
		}
		if len(selected) >= len(existingObs) {
			return model.NewError(422, "cannot_split_all", "split must leave at least one observation on the original instance")
		}

		var firstObs, lastObs string
		for _, oid := range selected {
			var obsAt string
			if tx.QueryRow(`SELECT observed_at FROM observations WHERE id = ?`, oid).Scan(&obsAt) == nil {
				if firstObs == "" || obsAt < firstObs {
					firstObs = obsAt
				}
				if lastObs == "" || obsAt > lastObs {
					lastObs = obsAt
				}
			}
		}
		now := s.NowISO()
		if firstObs == "" {
			firstObs = now
		}
		if lastObs == "" {
			lastObs = now
		}

		newID = uuid.NewString()
		newCode := fmt.Sprintf("VULN-%s-%s", strings.ToUpper(sysCode), strings.ToUpper(newID[:6]))
		newLoc := strings.TrimSpace(in.ComponentLocation)
		if newLoc == "" {
			newLoc = origLoc + " [split]"
		}
		sum := sha256.Sum256([]byte(origHash + "|split|" + newID))
		newHash := hex.EncodeToString(sum[:16])

		_, err = tx.Exec(
			`INSERT INTO instances(
				id, workspace_id, domain_id, instance_code, system_id, asset_id, definition_id,
				location_hash, component_location, first_seen, last_seen, status, priority, original_priority,
				sla_due, original_sla_due, is_overdue, cycle_no, owner_id, owner_name,
				row_version, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'triaged', ?, ?, ?, ?, 0, 1, ?, ?, 1, ?, ?)`,
			newID, model.DefaultWorkspaceID, model.DefaultDomainID, newCode, sysID, assetID, defID,
			newHash, newLoc, firstObs, lastObs, priority, priority, slaDue, origSLA, ownerID, ownerName, now, now,
		)
		if err != nil {
			return err
		}
		_, err = tx.Exec(
			`INSERT INTO instance_cycles(id, workspace_id, domain_id, instance_id, cycle_no, opened_at, original_sla_due, effective_sla_due, outcome, created_at)
			 VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'open', ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, newID, firstObs, origSLA, slaDue, now,
		)
		if err != nil {
			return err
		}

		for _, oid := range selected {
			_, err = tx.Exec(`DELETE FROM instance_observations WHERE instance_id = ? AND observation_id = ?`, instanceID, oid)
			if err != nil {
				return err
			}
			_, err = tx.Exec(`INSERT INTO instance_observations(instance_id, observation_id, created_at) VALUES (?, ?, ?)`, newID, oid, now)
			if err != nil {
				return err
			}
		}

		_, err = tx.Exec(
			`INSERT INTO identity_aliases(id, workspace_id, domain_id, instance_id, source, fingerprint, alias_kind, reason, actor_id, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, 'split', ?, ?, ?), (?, ?, ?, ?, ?, ?, 'split', ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, newID, instCode, origHash, "Split from "+instCode+": "+reason, user.ID, now,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instanceID, newCode, newHash, "Split out "+newCode+": "+reason, user.ID, now,
		)
		if err != nil {
			return err
		}
		_, _ = tx.Exec(
			`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
			 VALUES (?, ?, ?, ?, 1, '', 'triaged', 'split_created', ?, ?, ?, ?)`,
			uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, newID,
			fmt.Sprintf("Split from %s (%d observation(s)): %s", instCode, len(selected), reason), user.ID, user.Nickname, now,
		)
		_ = s.recordAuditTx(tx, user, "instance", instanceID, "split",
			map[string]any{"original_instance": instCode},
			map[string]any{"new_instance": newCode, "moved_observations": len(selected)},
			reason, reqID,
		)
		return tx.Commit()
	}(); err != nil {
		return nil, err
	}
	return s.GetInstance(user, newID)
}

// --- Remediation Plans ---

type CreatePlanInput struct {
	Title       string   `json:"title"`
	OwnerID     int64    `json:"owner_id"`
	OwnerName   string   `json:"owner_name"`
	TargetDate  string   `json:"target_date"`
	ChangeRef   string   `json:"change_ref"`
	Notes       string   `json:"notes"`
	InstanceIDs []string `json:"instance_ids"`
}

func (s *Service) ListRemediationPlans(user *model.User) ([]model.RemediationPlan, error) {
	all, allowedIDs := s.AuthorizedSystemIDs(user)
	rows, err := s.db.Query(
		`SELECT id, workspace_id, domain_id, plan_code, title, owner_id, owner_name, target_date, change_ref, notes, status, row_version, created_at, updated_at
		 FROM remediation_plans WHERE workspace_id = ? ORDER BY updated_at DESC`,
		model.DefaultWorkspaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	rawPlans := []model.RemediationPlan{}
	for rows.Next() {
		var p model.RemediationPlan
		if err := rows.Scan(&p.ID, &p.WorkspaceID, &p.DomainID, &p.PlanCode, &p.Title, &p.OwnerID, &p.OwnerName,
			&p.TargetDate, &p.ChangeRef, &p.Notes, &p.Status, &p.RowVersion, &p.CreatedAt, &p.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		rawPlans = append(rawPlans, p)
	}
	rows.Close()

	out := []model.RemediationPlan{}
	for _, p := range rawPlans {
		iRows, _ := s.db.Query(
			`SELECT pi.instance_id, i.system_id, i.status FROM plan_instances pi JOIN instances i ON i.id = pi.instance_id WHERE pi.plan_id = ?`,
			p.ID,
		)
		p.InstanceIDs = []string{}
		visible := all || p.OwnerID == user.ID
		if iRows != nil {
			for iRows.Next() {
				var iid, sid, st string
				if iRows.Scan(&iid, &sid, &st) == nil {
					if all || slices.Contains(allowedIDs, sid) {
						visible = true
						p.InstanceIDs = append(p.InstanceIDs, iid)
						if st == "resolved" {
							p.ResolvedCount++
						}
					}
				}
			}
			iRows.Close()
		}
		if !visible {
			continue
		}
		p.InstanceCount = len(p.InstanceIDs)
		p.AllowedAction = []string{"read"}
		if p.Status == "draft" && (user.Permissions.CanAssign || user.Permissions.CanRemediate) {
			p.AllowedAction = append(p.AllowedAction, "activate", "delete_draft")
		}
		out = append(out, p)
	}
	return out, nil
}

func (s *Service) CreateRemediationPlan(user *model.User, in CreatePlanInput, reqID string) (*model.RemediationPlan, error) {
	if user == nil || (!user.Permissions.CanRemediate && !user.Permissions.CanAssign && !user.Permissions.CanTriage) {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to create remediation plan draft")
	}
	title, _, _ := parser.RedactSensitive(in.Title)
	if title == "" {
		return nil, model.NewError(422, "title_required", "plan title is required")
	}
	ownerID := in.OwnerID
	ownerName := strings.TrimSpace(in.OwnerName)
	if ownerID <= 0 {
		ownerID = user.ID
		ownerName = user.Nickname
	}
	changeRef, _, _ := parser.RedactSensitive(in.ChangeRef)
	notes, _, _ := parser.RedactSensitive(in.Notes)
	now := s.NowISO()
	id := uuid.NewString()
	code := "PLAN-" + strings.ToUpper(id[:6])

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO remediation_plans(id, workspace_id, domain_id, plan_code, title, owner_id, owner_name, target_date, change_ref, notes, status, row_version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 1, ?, ?)`,
		id, model.DefaultWorkspaceID, model.DefaultDomainID, code, title, ownerID, ownerName,
		strings.TrimSpace(in.TargetDate), changeRef, notes, now, now,
	)
	if err != nil {
		return nil, err
	}

	validInsts := []string{}
	for _, iid := range in.InstanceIDs {
		var sysID string
		if err := tx.QueryRow(`SELECT system_id FROM instances WHERE id = ? AND status != 'merged'`, iid).Scan(&sysID); err != nil {
			return nil, model.NewError(404, "instance_not_found", "instance not found: "+iid)
		}
		if !s.canAccessSystemQ(tx, user, sysID) {
			return nil, model.NewError(403, "forbidden", "unauthorized instance in plan: "+iid)
		}
		_, err = tx.Exec(`INSERT OR IGNORE INTO plan_instances(plan_id, instance_id, created_at) VALUES (?, ?, ?)`, id, iid, now)
		if err != nil {
			return nil, err
		}
		validInsts = append(validInsts, iid)
	}

	p := &model.RemediationPlan{
		ID: id, WorkspaceID: model.DefaultWorkspaceID, DomainID: model.DefaultDomainID,
		PlanCode: code, Title: title, OwnerID: ownerID, OwnerName: ownerName,
		TargetDate: strings.TrimSpace(in.TargetDate), ChangeRef: changeRef, Notes: notes,
		Status: "draft", InstanceIDs: validInsts, InstanceCount: len(validInsts), RowVersion: 1,
		AllowedAction: []string{"read", "activate", "delete_draft"}, CreatedAt: now, UpdatedAt: now,
	}
	_ = s.recordAuditTx(tx, user, "remediation_plan", id, "create_draft", nil, p, "plan draft created", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return p, nil
}

func (s *Service) ActivateRemediationPlan(user *model.User, planID string, expectedVersion int, reqID string) (*model.RemediationPlan, error) {
	if user == nil || (!user.Permissions.CanAssign && !user.Permissions.CanRemediate) {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to activate remediation plan")
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var p model.RemediationPlan
	err = tx.QueryRow(
		`SELECT id, workspace_id, domain_id, plan_code, title, owner_id, owner_name, target_date, change_ref, notes, status, row_version, created_at
		 FROM remediation_plans WHERE id = ? AND workspace_id = ?`,
		planID, model.DefaultWorkspaceID,
	).Scan(&p.ID, &p.WorkspaceID, &p.DomainID, &p.PlanCode, &p.Title, &p.OwnerID, &p.OwnerName,
		&p.TargetDate, &p.ChangeRef, &p.Notes, &p.Status, &p.RowVersion, &p.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, model.NewError(404, "not_found", "remediation plan not found")
	}
	if err != nil {
		return nil, err
	}
	if expectedVersion > 0 && expectedVersion != p.RowVersion {
		return nil, model.NewError(409, "version_conflict", "remediation plan modified concurrently")
	}
	if p.Status != "draft" {
		return nil, model.NewError(409, "invalid_state", "only draft plans can be activated")
	}

	// Per-instance authorization check!
	rows, err := tx.Query(
		`SELECT pi.instance_id, i.system_id, i.status, i.cycle_no
		 FROM plan_instances pi JOIN instances i ON i.id = pi.instance_id WHERE pi.plan_id = ?`,
		planID,
	)
	if err != nil {
		return nil, err
	}
	type linked struct {
		id      string
		sysID   string
		status  string
		cycleNo int
	}
	var insts []linked
	for rows.Next() {
		var l linked
		if rows.Scan(&l.id, &l.sysID, &l.status, &l.cycleNo) == nil {
			insts = append(insts, l)
		}
	}
	rows.Close()

	for _, l := range insts {
		if !s.canAccessSystemQ(tx, user, l.sysID) {
			return nil, model.NewError(403, "forbidden", "unauthorized instance in plan: "+l.id)
		}
	}

	now := s.NowISO()
	_, err = tx.Exec(
		`UPDATE remediation_plans SET status = 'active', row_version = row_version + 1, updated_at = ? WHERE id = ?`,
		now, planID,
	)
	if err != nil {
		return nil, err
	}
	// Activating a plan transitions linked triaged/assigned/reopened instances to remediating
	// (NEVER auto-closes them to resolved!)
	p.InstanceIDs = make([]string, 0, len(insts))
	for _, l := range insts {
		p.InstanceIDs = append(p.InstanceIDs, l.id)
		if slices.Contains([]string{"triaged", "assigned", "reopened"}, l.status) {
			_, _ = tx.Exec(
				`UPDATE instances SET status = 'remediating', owner_id = CASE WHEN owner_id = 0 THEN ? ELSE owner_id END,
				   owner_name = CASE WHEN owner_name = '' THEN ? ELSE owner_name END, row_version = row_version + 1, updated_at = ?
				 WHERE id = ?`,
				p.OwnerID, p.OwnerName, now, l.id,
			)
			_, _ = tx.Exec(
				`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, 'remediating', 'plan_activated', ?, ?, ?, ?)`,
				uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, l.id, l.cycleNo,
				l.status, "Activated remediation plan "+p.PlanCode, user.ID, user.Nickname, now,
			)
		}
	}
	p.Status = "active"
	p.InstanceCount = len(p.InstanceIDs)
	p.RowVersion++
	p.UpdatedAt = now
	p.AllowedAction = []string{"read"}
	_ = s.recordAuditTx(tx, user, "remediation_plan", planID, "activate",
		map[string]any{"status": "draft"}, map[string]any{"status": "active", "instances": len(insts)}, "plan activated", reqID)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &p, nil
}

// --- Unified Federated Search ---

func truncateSearchText(s string, maxRunes int) string {
	s = strings.TrimSpace(strings.Join(strings.Fields(s), " "))
	if maxRunes <= 0 {
		return s
	}
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes-1]) + "…"
}

func prioritySearchTag(priority string, isEN bool) model.UnifiedSearchTag {
	switch priority {
	case "critical":
		if isEN {
			return model.UnifiedSearchTag{Name: "Critical", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "严重", Tone: "danger"}
	case "high":
		if isEN {
			return model.UnifiedSearchTag{Name: "High", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "高危", Tone: "danger"}
	case "medium":
		if isEN {
			return model.UnifiedSearchTag{Name: "Medium", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "中危", Tone: "warning"}
	case "low":
		if isEN {
			return model.UnifiedSearchTag{Name: "Low", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "低危", Tone: "info"}
	default:
		if isEN {
			return model.UnifiedSearchTag{Name: "Pending", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "待评估", Tone: "muted"}
	}
}

func statusSearchTag(status string, isEN bool) model.UnifiedSearchTag {
	switch status {
	case "new":
		if isEN {
			return model.UnifiedSearchTag{Name: "New", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "待分流", Tone: "info"}
	case "triaged":
		if isEN {
			return model.UnifiedSearchTag{Name: "Triaged", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "已分流", Tone: "info"}
	case "assigned":
		if isEN {
			return model.UnifiedSearchTag{Name: "Assigned", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "已指派", Tone: "info"}
	case "remediating":
		if isEN {
			return model.UnifiedSearchTag{Name: "Remediating", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "修复中", Tone: "warning"}
	case "pending_retest":
		if isEN {
			return model.UnifiedSearchTag{Name: "Pending Retest", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "待复测", Tone: "warning"}
	case "resolved":
		if isEN {
			return model.UnifiedSearchTag{Name: "Resolved", Tone: "success"}
		}
		return model.UnifiedSearchTag{Name: "已修复", Tone: "success"}
	case "reopened":
		if isEN {
			return model.UnifiedSearchTag{Name: "Reopened", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "已复发", Tone: "danger"}
	case "accepted_risk":
		if isEN {
			return model.UnifiedSearchTag{Name: "Accepted Risk", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "风险接受", Tone: "muted"}
	case "false_positive":
		if isEN {
			return model.UnifiedSearchTag{Name: "False Positive", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "误报关闭", Tone: "muted"}
	case "false_positive_pending":
		if isEN {
			return model.UnifiedSearchTag{Name: "FP Pending", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "误报待审", Tone: "warning"}
	case "exception_pending":
		if isEN {
			return model.UnifiedSearchTag{Name: "Exception Pending", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "豁免待审", Tone: "warning"}
	default:
		return model.UnifiedSearchTag{Name: status, Tone: "muted"}
	}
}

func systemCriticalityTag(criticality string, isEN bool) model.UnifiedSearchTag {
	switch criticality {
	case "critical":
		if isEN {
			return model.UnifiedSearchTag{Name: "Critical", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "核心级", Tone: "danger"}
	case "high":
		if isEN {
			return model.UnifiedSearchTag{Name: "High", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "重要级", Tone: "warning"}
	case "medium":
		if isEN {
			return model.UnifiedSearchTag{Name: "Medium", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "一般级", Tone: "info"}
	default:
		if isEN {
			return model.UnifiedSearchTag{Name: "Low", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "低敏级", Tone: "muted"}
	}
}

func systemExposureTag(exposure string, isEN bool) (model.UnifiedSearchTag, bool) {
	switch exposure {
	case "internet_facing":
		if isEN {
			return model.UnifiedSearchTag{Name: "Internet Facing", Tone: "danger"}, true
		}
		return model.UnifiedSearchTag{Name: "公网暴露", Tone: "danger"}, true
	case "internal_dmz":
		if isEN {
			return model.UnifiedSearchTag{Name: "DMZ", Tone: "warning"}, true
		}
		return model.UnifiedSearchTag{Name: "隔离区 DMZ", Tone: "warning"}, true
	case "internal":
		if isEN {
			return model.UnifiedSearchTag{Name: "Internal", Tone: "muted"}, true
		}
		return model.UnifiedSearchTag{Name: "内网", Tone: "muted"}, true
	case "isolated":
		if isEN {
			return model.UnifiedSearchTag{Name: "Isolated", Tone: "muted"}, true
		}
		return model.UnifiedSearchTag{Name: "物理隔离", Tone: "muted"}, true
	default:
		return model.UnifiedSearchTag{}, false
	}
}

func (s *Service) SearchUnified(user *model.User, term string, limit, offset int, isEN bool) (*model.UnifiedSearchResponse, error) {
	resp := &model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	needle := strings.ToLower(strings.TrimSpace(term))
	if needle == "" || user == nil {
		return resp, nil
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	_, _ = s.SweepExpiredExceptions()
	all, allowedIDs := s.AuthorizedSystemIDs(user)
	if !all && len(allowedIDs) == 0 {
		return resp, nil
	}

	entries := make([]model.UnifiedSearchEntry, 0, limit+1)

	// 1. Search vulnerability instances (join definitions, systems, assets)
	instQ := `SELECT i.id, i.instance_code, s.code, s.name,
	                 d.rule_key, d.title, d.description, d.cve, d.cwe, d.advisory_summary,
	                 a.locator_redacted, a.component_name,
	                 i.component_location, i.status, i.priority, i.sla_due, i.owner_name,
	                 i.fix_change_ref, i.fix_evidence, i.updated_at
	          FROM instances i
	          JOIN systems s ON s.id = i.system_id
	          JOIN asset_refs a ON a.id = i.asset_id
	          JOIN vulnerability_defs d ON d.id = i.definition_id
	          WHERE i.workspace_id = ? AND i.status != 'merged'`
	instArgs := []any{model.DefaultWorkspaceID}
	if !all {
		ph := strings.TrimRight(strings.Repeat("?,", len(allowedIDs)), ",")
		instQ += ` AND i.system_id IN (` + ph + `)`
		for _, id := range allowedIDs {
			instArgs = append(instArgs, id)
		}
	}
	instQ += ` AND (
		INSTR(LOWER(i.instance_code), ?) > 0 OR
		INSTR(LOWER(d.rule_key), ?) > 0 OR
		INSTR(LOWER(d.title), ?) > 0 OR
		INSTR(LOWER(d.description), ?) > 0 OR
		INSTR(LOWER(d.cve), ?) > 0 OR
		INSTR(LOWER(d.cwe), ?) > 0 OR
		INSTR(LOWER(d.advisory_summary), ?) > 0 OR
		INSTR(LOWER(a.external_key), ?) > 0 OR
		INSTR(LOWER(a.locator_redacted), ?) > 0 OR
		INSTR(LOWER(a.component_name), ?) > 0 OR
		INSTR(LOWER(i.component_location), ?) > 0 OR
		INSTR(LOWER(s.code), ?) > 0 OR
		INSTR(LOWER(s.name), ?) > 0 OR
		INSTR(LOWER(i.owner_name), ?) > 0 OR
		INSTR(LOWER(i.fix_change_ref), ?) > 0 OR
		INSTR(LOWER(i.fix_evidence), ?) > 0
	)
	ORDER BY CASE i.priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC,
	         i.updated_at DESC, i.instance_code ASC`
	for range 16 {
		instArgs = append(instArgs, needle)
	}

	instRows, err := s.db.Query(instQ, instArgs...)
	if err != nil {
		return nil, err
	}
	defer instRows.Close()

	for instRows.Next() {
		var (
			id, code, sysCode, sysName                 string
			ruleKey, title, desc, cve, cwe, advisory   string
			locator, compName, compLoc, status, prio   string
			slaDue, ownerName, changeRef, fixEvidence  string
			updatedAt                                  string
		)
		if err := instRows.Scan(
			&id, &code, &sysCode, &sysName,
			&ruleKey, &title, &desc, &cve, &cwe, &advisory,
			&locator, &compName, &compLoc, &status, &prio,
			&slaDue, &ownerName, &changeRef, &fixEvidence, &updatedAt,
		); err != nil {
			return nil, err
		}

		isOverdue, _ := s.computeOverdue(status, slaDue)
		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, prioritySearchTag(prio, isEN))
		tags = append(tags, statusSearchTag(status, isEN))
		if isOverdue {
			overdueLabel := "已逾期"
			if isEN {
				overdueLabel = "Overdue"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: overdueLabel, Tone: "danger"})
		} else if cve != "" {
			tags = append(tags, model.UnifiedSearchTag{Name: cve, Tone: "muted"})
		} else if sysCode != "" {
			tags = append(tags, model.UnifiedSearchTag{Name: sysCode, Tone: "muted"})
		}

		displayTitle := title
		if code != "" && title != "" {
			displayTitle = code + " · " + title
		} else if displayTitle == "" {
			displayTitle = code
		}

		parts := make([]string, 0, 4)
		if cve != "" {
			parts = append(parts, cve)
		} else if ruleKey != "" {
			parts = append(parts, ruleKey)
		}
		if sysCode != "" && sysName != "" {
			parts = append(parts, sysCode+" "+sysName)
		} else if sysName != "" {
			parts = append(parts, sysName)
		}
		if compLoc != "" {
			parts = append(parts, compLoc)
		} else if compName != "" {
			parts = append(parts, compName)
		} else if locator != "" {
			parts = append(parts, locator)
		}
		if advisory != "" {
			parts = append(parts, advisory)
		} else if desc != "" {
			parts = append(parts, desc)
		} else if fixEvidence != "" {
			parts = append(parts, fixEvidence)
		}

		entries = append(entries, model.UnifiedSearchEntry{
			ID:       id,
			Title:    truncateSearchText(displayTitle, 90),
			Desc:     truncateSearchText(strings.Join(parts, " · "), 160),
			Activity: updatedAt,
			Tags:     tags,
			Open: &model.UnifiedSearchOpen{
				Key:   "home",
				Query: map[string]any{"instance_id": id},
			},
		})
	}
	instRows.Close()

	// 2. Search authorized systems / asset scopes
	sysQ := `SELECT id, code, name, description, owner_name, criticality, exposure, updated_at
	         FROM systems
	         WHERE workspace_id = ? AND status = 'active'`
	sysArgs := []any{model.DefaultWorkspaceID}
	if !all {
		ph := strings.TrimRight(strings.Repeat("?,", len(allowedIDs)), ",")
		sysQ += ` AND id IN (` + ph + `)`
		for _, id := range allowedIDs {
			sysArgs = append(sysArgs, id)
		}
	}
	sysQ += ` AND (
		INSTR(LOWER(code), ?) > 0 OR
		INSTR(LOWER(name), ?) > 0 OR
		INSTR(LOWER(description), ?) > 0 OR
		INSTR(LOWER(owner_name), ?) > 0
	)
	ORDER BY CASE criticality WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC,
	         code ASC`
	for range 4 {
		sysArgs = append(sysArgs, needle)
	}

	sysRows, err := s.db.Query(sysQ, sysArgs...)
	if err != nil {
		return nil, err
	}
	defer sysRows.Close()

	for sysRows.Next() {
		var id, code, name, desc, ownerName, crit, exp, updatedAt string
		if err := sysRows.Scan(&id, &code, &name, &desc, &ownerName, &crit, &exp, &updatedAt); err != nil {
			return nil, err
		}
		sysTypeLabel := "系统资产"
		if isEN {
			sysTypeLabel = "System"
		}
		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{Name: sysTypeLabel, Tone: "info"})
		tags = append(tags, systemCriticalityTag(crit, isEN))
		if expTag, ok := systemExposureTag(exp, isEN); ok {
			tags = append(tags, expTag)
		}

		sysTitle := name
		if code != "" && name != "" {
			sysTitle = code + " · " + name
		}
		sysDesc := strings.TrimSpace(desc)
		if sysDesc == "" && ownerName != "" {
			if isEN {
				sysDesc = "Owner: " + ownerName
			} else {
				sysDesc = "负责人：" + ownerName
			}
		}

		entries = append(entries, model.UnifiedSearchEntry{
			ID:       id,
			Title:    truncateSearchText(sysTitle, 90),
			Desc:     truncateSearchText(sysDesc, 160),
			Activity: updatedAt,
			Tags:     tags,
			Open: &model.UnifiedSearchOpen{
				Key:   "home",
				Query: map[string]any{"system_id": id},
			},
		})
	}
	sysRows.Close()

	if offset >= len(entries) {
		return resp, nil
	}
	end := offset + limit
	if end < len(entries) {
		resp.IsPaginated = true
		resp.Cursor = fmt.Sprintf("%d", end)
	} else {
		end = len(entries)
	}
	resp.Entries = entries[offset:end]
	return resp, nil
}
