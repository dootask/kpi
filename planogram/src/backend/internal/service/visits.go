package service

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dootask/planogram/internal/model"
)

type ConfigureScheduleInput struct {
	StoreID    string `json:"store_id"`
	Recurrence string `json:"recurrence"`
	Timezone   string `json:"timezone"`
	NextAt     string `json:"next_at"`
	ExecutorID int64  `json:"executor_id"`
	ReviewerID int64  `json:"reviewer_id"`
}

type PhotoInput struct {
	FileID         string                  `json:"file_id"`
	Kind           string                  `json:"kind"`
	CapturedAt     string                  `json:"captured_at"`
	CapturedSource string                  `json:"captured_source"`
	Annotations    []model.PhotoAnnotation `json:"annotations"`
}

type CheckDraftInput struct {
	SlotKey       string       `json:"slot_key"`
	Result        string       `json:"result"`
	ActualFacings int          `json:"actual_facings"`
	Reason        string       `json:"reason"`
	Photos        []PhotoInput `json:"photos"`
}

type SaveChecksInput struct {
	ExpectedVersion int               `json:"expected_version"`
	PlanVersionID   string            `json:"plan_version_id"`
	Checks          []CheckDraftInput `json:"checks"`
}

type ReviewVisitInput struct {
	Decision        string `json:"decision"`
	Note            string `json:"note"`
	IssueDueAt      string `json:"issue_due_at"`
	ExpectedVersion int    `json:"expected_version"`
}

type RequestExemptionInput struct {
	Reason         string `json:"reason"`
	EvidenceFileID string `json:"evidence_file_id"`
}

type ReviewExemptionInput struct {
	Decision string `json:"decision"`
	Note     string `json:"note"`
}

type SubmitFixInput struct {
	EvidenceFileID   string `json:"evidence_file_id"`
	Note             string `json:"note"`
	ReplenishmentRef string `json:"replenishment_ref"`
	ExpectedVersion  int    `json:"expected_version"`
}

type VerifyFixInput struct {
	Result          string `json:"result"`
	Note            string `json:"note"`
	EvidenceFileID  string `json:"evidence_file_id"`
	ExpectedVersion int    `json:"expected_version"`
}

type ReassignVisitInput struct {
	Reason              string `json:"reason"`
	TargetPlanVersionID string `json:"target_plan_version_id"`
	DueAt               string `json:"due_at"`
	ExecutorID          int64  `json:"executor_id"`
	ExecutorName        string `json:"executor_name"`
	ExpectedVersion     int    `json:"expected_version"`
}

func (s *Service) createVisitInTx(tx *sql.Tx, ws, dom, assignmentID, planVersionID, storeID, fixtureID, occurrence string, executorID int64, executorName string, reviewerID int64, reviewerName, dueAt string, placements []model.PlanPlacement) (string, error) {
	now := nowUTC()
	vid := newID("vst")
	_, err := tx.Exec(
		`INSERT INTO visits(id, workspace_id, domain_id, assignment_id, plan_version_id, store_id, fixture_id, occurrence, executor_id, executor_name, reviewer_id, reviewer_name, due_at, status, row_version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'assigned', 1, ?, ?)`,
		vid, ws, dom, assignmentID, planVersionID, storeID, fixtureID, occurrence, executorID, executorName, reviewerID, reviewerName, dueAt, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return "", errConflict("duplicate_visit_occurrence", "Visit already exists for this assignment and occurrence")
		}
		return "", err
	}
	for _, p := range placements {
		reqInt := 0
		if p.Required {
			reqInt = 1
		}
		_, err = tx.Exec(
			`INSERT INTO visit_checks(id, workspace_id, domain_id, visit_id, slot_key, item_id, target_facings, required, result, actual_facings, reason, status, row_version, created_at, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, '', 'draft', 1, ?, ?)`,
			newID("chk"), ws, dom, vid, p.SlotKey, p.ItemID, p.Facings, reqInt, now, now,
		)
		if err != nil {
			return "", err
		}
	}
	return vid, nil
}

func (s *Service) ConfigureVisitSchedule(u *model.User, in ConfigureScheduleInput, reqID string) (*model.VisitSchedule, error) {
	if !u.HasRole("admin") && !u.HasRole("supervisor") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Authorized role required to configure visit schedules")
	}
	ws, dom := wsDom(u)
	var storeName, regionID string
	err := s.db.QueryRow(`SELECT name, region_id FROM stores WHERE id = ? AND workspace_id = ? AND domain_id = ?`, strings.TrimSpace(in.StoreID), ws, dom).Scan(&storeName, &regionID)
	if err != nil || !u.CanAccessRegion(regionID) {
		return nil, errNotFound("Store not found")
	}
	rec := strings.TrimSpace(in.Recurrence)
	if rec != "daily" && rec != "weekly" && rec != "biweekly" && rec != "monthly" {
		return nil, errUnprocessable("invalid_recurrence", "recurrence must be daily, weekly, biweekly, or monthly")
	}
	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = "Asia/Shanghai"
	}
	nextAt := strings.TrimSpace(in.NextAt)
	if nextAt == "" {
		nextAt = time.Now().UTC().Add(24 * time.Hour).Format(time.RFC3339)
	}

	now := nowUTC()
	id := newID("sch")
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(
		`INSERT INTO visit_schedules(id, workspace_id, domain_id, store_id, recurrence, timezone, next_at, executor_id, reviewer_id, status, row_version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
		id, ws, dom, in.StoreID, rec, tz, nextAt, in.ExecutorID, in.ReviewerID, now, now,
	)
	if err != nil {
		return nil, err
	}
	sc := &model.VisitSchedule{
		ID:         id,
		StoreID:    in.StoreID,
		StoreName:  storeName,
		Recurrence: rec,
		Timezone:   tz,
		NextAt:     nextAt,
		ExecutorID: in.ExecutorID,
		ReviewerID: in.ReviewerID,
		Status:     "active",
		RowVersion: 1,
		CreatedAt:  now,
		UpdatedAt:  now,
	}
	if err := s.recordAuditTx(tx, u, "visit_schedule", id, "create_schedule", nil, sc, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return sc, nil
}

func (s *Service) ListVisitSchedules(u *model.User) ([]model.VisitSchedule, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT sc.id, sc.store_id, st.name, st.region_id, sc.recurrence, sc.timezone, sc.next_at, sc.executor_id, sc.reviewer_id, sc.status, sc.row_version, sc.created_at, sc.updated_at
		 FROM visit_schedules sc
		 JOIN stores st ON st.id = sc.store_id
		 WHERE sc.workspace_id = ? AND sc.domain_id = ? ORDER BY sc.next_at ASC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.VisitSchedule, 0)
	for rows.Next() {
		var sc model.VisitSchedule
		var reg string
		if err := rows.Scan(&sc.ID, &sc.StoreID, &sc.StoreName, &reg, &sc.Recurrence, &sc.Timezone, &sc.NextAt, &sc.ExecutorID, &sc.ReviewerID, &sc.Status, &sc.RowVersion, &sc.CreatedAt, &sc.UpdatedAt); err != nil {
			return nil, err
		}
		if !u.CanAccessRegion(reg) {
			continue
		}
		out = append(out, sc)
	}
	return out, nil
}

func visitAllowedActions(u *model.User, v *model.Visit) []string {
	actions := make([]string, 0, 5)
	if u == nil {
		return actions
	}
	switch v.Status {
	case "assigned":
		actions = append(actions, "start")
	case "in_progress":
		actions = append(actions, "save_checks", "submit")
	case "submitted", "reviewing":
		if u.HasRole("admin") || u.HasRole("supervisor") {
			actions = append(actions, "review_approve", "review_return")
		}
	case "paused":
		if u.HasRole("admin") || u.HasRole("supervisor") || u.HasRole("merchandiser") {
			actions = append(actions, "reassign")
		}
	}
	return actions
}

func (s *Service) ListVisits(u *model.User, regionFilter, storeFilter, statusFilter string) ([]model.Visit, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT v.id, v.assignment_id, v.plan_version_id, p.code, p.name, p.version_no, p.status,
		        v.store_id, st.code, st.name, st.region_id, st.region_name,
		        v.fixture_id, f.code, f.name, v.occurrence, v.executor_id, v.executor_name,
		        v.reviewer_id, v.reviewer_name, v.due_at, v.status, v.pause_reason, v.termination_reason,
		        v.replaced_by_visit_id, v.submitted_at, v.reviewed_at, v.review_note,
		        v.raw_applicable_slots, v.raw_passed_slots, v.raw_unverified_slots, v.raw_compliance_bp,
		        v.pre_exemption_applicable_slots, v.pre_exemption_compliance_bp,
		        v.post_fix_passed_slots, v.post_fix_compliance_bp,
		        v.row_version, v.created_at, v.updated_at
		 FROM visits v
		 JOIN plan_versions p ON p.id = v.plan_version_id
		 JOIN stores st ON st.id = v.store_id
		 JOIN fixtures f ON f.id = v.fixture_id
		 WHERE v.workspace_id = ? AND v.domain_id = ?
		 ORDER BY v.updated_at DESC, v.due_at ASC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.Visit, 0)
	for rows.Next() {
		var v model.Visit
		var rawBP, preBP, postBP int
		if err := rows.Scan(
			&v.ID, &v.AssignmentID, &v.PlanVersionID, &v.PlanCode, &v.PlanName, &v.PlanVersionNo, &v.PlanStatus,
			&v.StoreID, &v.StoreCode, &v.StoreName, &v.RegionID, &v.RegionName,
			&v.FixtureID, &v.FixtureCode, &v.FixtureName, &v.Occurrence, &v.ExecutorID, &v.ExecutorName,
			&v.ReviewerID, &v.ReviewerName, &v.DueAt, &v.Status, &v.PauseReason, &v.TerminationReason,
			&v.ReplacedByVisitID, &v.SubmittedAt, &v.ReviewedAt, &v.ReviewNote,
			&v.RawApplicableSlots, &v.RawPassedSlots, &v.RawUnverifiedSlots, &rawBP,
			&v.PreExemptionApplicable, &preBP,
			&v.PostFixPassedSlots, &postBP,
			&v.RowVersion, &v.CreatedAt, &v.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if !u.CanAccessRegion(v.RegionID) {
			continue
		}
		if regionFilter != "" && v.RegionID != regionFilter {
			continue
		}
		if storeFilter != "" && v.StoreID != storeFilter {
			continue
		}
		if statusFilter != "" && v.Status != statusFilter {
			continue
		}
		v.RawCompliancePct = roundPctFromBP(rawBP)
		v.PreExemptionCompliancePct = roundPctFromBP(preBP)
		v.PostFixCompliancePct = roundPctFromBP(postBP)
		v.AllowedActions = visitAllowedActions(u, &v)
		out = append(out, v)
	}
	rows.Close()
	for i := range out {
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM display_issues WHERE visit_id = ? AND status != 'verified'`, out[i].ID).Scan(&out[i].OpenIssueCount)
	}
	return out, nil
}

func (s *Service) GetVisit(u *model.User, visitID string) (*model.Visit, error) {
	ws, dom := wsDom(u)
	var v model.Visit
	var rawBP, preBP, postBP int
	err := s.db.QueryRow(
		`SELECT v.id, v.assignment_id, v.plan_version_id, p.code, p.name, p.version_no, p.status,
		        v.store_id, st.code, st.name, st.region_id, st.region_name,
		        v.fixture_id, f.code, f.name, v.occurrence, v.executor_id, v.executor_name,
		        v.reviewer_id, v.reviewer_name, v.due_at, v.status, v.pause_reason, v.termination_reason,
		        v.replaced_by_visit_id, v.submitted_at, v.reviewed_at, v.review_note,
		        v.raw_applicable_slots, v.raw_passed_slots, v.raw_unverified_slots, v.raw_compliance_bp,
		        v.pre_exemption_applicable_slots, v.pre_exemption_compliance_bp,
		        v.post_fix_passed_slots, v.post_fix_compliance_bp,
		        v.row_version, v.created_at, v.updated_at
		 FROM visits v
		 JOIN plan_versions p ON p.id = v.plan_version_id
		 JOIN stores st ON st.id = v.store_id
		 JOIN fixtures f ON f.id = v.fixture_id
		 WHERE v.id = ? AND v.workspace_id = ? AND v.domain_id = ?`,
		visitID, ws, dom,
	).Scan(
		&v.ID, &v.AssignmentID, &v.PlanVersionID, &v.PlanCode, &v.PlanName, &v.PlanVersionNo, &v.PlanStatus,
		&v.StoreID, &v.StoreCode, &v.StoreName, &v.RegionID, &v.RegionName,
		&v.FixtureID, &v.FixtureCode, &v.FixtureName, &v.Occurrence, &v.ExecutorID, &v.ExecutorName,
		&v.ReviewerID, &v.ReviewerName, &v.DueAt, &v.Status, &v.PauseReason, &v.TerminationReason,
		&v.ReplacedByVisitID, &v.SubmittedAt, &v.ReviewedAt, &v.ReviewNote,
		&v.RawApplicableSlots, &v.RawPassedSlots, &v.RawUnverifiedSlots, &rawBP,
		&v.PreExemptionApplicable, &preBP,
		&v.PostFixPassedSlots, &postBP,
		&v.RowVersion, &v.CreatedAt, &v.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("Visit not found")
	}
	if err != nil {
		return nil, err
	}
	if !u.CanAccessRegion(v.RegionID) {
		return nil, errNotFound("Visit not found")
	}

	v.RawCompliancePct = roundPctFromBP(rawBP)
	v.PreExemptionCompliancePct = roundPctFromBP(preBP)
	v.PostFixCompliancePct = roundPctFromBP(postBP)

	if fx, err := s.loadFixtureByID(ws, dom, v.FixtureID); err == nil {
		v.Fixture = fx
	}
	if pv, err := s.GetPlanVersion(u, v.PlanVersionID); err == nil {
		v.PlanVersion = pv
	}

	checks, err := s.loadVisitChecks(ws, dom, v.ID, u)
	if err != nil {
		return nil, err
	}
	v.Checks = checks
	for _, c := range checks {
		if c.Issue != nil && c.Issue.Status != "verified" {
			v.OpenIssueCount++
		}
	}
	v.AllowedActions = visitAllowedActions(u, &v)
	return &v, nil
}

func (s *Service) loadVisitChecks(ws, dom, visitID string, u *model.User) ([]model.VisitCheck, error) {
	rows, err := s.db.Query(
		`SELECT c.id, c.visit_id, c.slot_key, c.item_id, i.name, c.target_facings, c.required, c.result, c.actual_facings, c.reason, c.status, c.row_version, c.updated_at
		 FROM visit_checks c
		 JOIN display_items i ON i.id = c.item_id
		 WHERE c.workspace_id = ? AND c.domain_id = ? AND c.visit_id = ?
		 ORDER BY c.slot_key ASC`,
		ws, dom, visitID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.VisitCheck, 0)
	for rows.Next() {
		var c model.VisitCheck
		var req int
		if err := rows.Scan(&c.ID, &c.VisitID, &c.SlotKey, &c.ItemID, &c.ItemName, &c.TargetFacings, &req, &c.Result, &c.ActualFacings, &c.Reason, &c.Status, &c.RowVersion, &c.UpdatedAt); err != nil {
			return nil, err
		}
		c.Required = req == 1
		out = append(out, c)
	}
	rows.Close()
	for i := range out {
		out[i].Photos = s.loadCheckPhotos(out[i].ID)
		out[i].Exemption = s.loadCheckExemption(out[i].ID)
		out[i].Issue = s.loadCheckIssue(out[i].ID, u)
	}
	return out, nil
}

func (s *Service) loadCheckPhotos(checkID string) []model.PhotoEvidence {
	rows, err := s.db.Query(
		`SELECT id, check_id, file_id, kind, captured_at, captured_source, uploaded_at, exif_policy, annotations_json
		 FROM photo_evidence WHERE check_id = ? ORDER BY created_at ASC`,
		checkID,
	)
	if err != nil {
		return []model.PhotoEvidence{}
	}
	defer rows.Close()
	out := make([]model.PhotoEvidence, 0)
	for rows.Next() {
		var pe model.PhotoEvidence
		var annJSON string
		if rows.Scan(&pe.ID, &pe.CheckID, &pe.FileID, &pe.Kind, &pe.CapturedAt, &pe.CapturedSource, &pe.UploadedAt, &pe.ExifPolicy, &annJSON) == nil {
			_ = json.Unmarshal([]byte(annJSON), &pe.Annotations)
			if pe.Annotations == nil {
				pe.Annotations = []model.PhotoAnnotation{}
			}
			pe.DownloadURL = fmt.Sprintf("/apps/planogram/api/files/%s/download?variant=derivative", pe.FileID)
			pe.OriginalURL = fmt.Sprintf("/apps/planogram/api/files/%s/download?variant=original", pe.FileID)
			out = append(out, pe)
		}
	}
	return out
}

func (s *Service) loadCheckExemption(checkID string) *model.VisitExemption {
	var ex model.VisitExemption
	err := s.db.QueryRow(
		`SELECT id, check_id, visit_id, requester_id, requester_name, approver_id, approver_name, reason, review_note, evidence_file_id, status, row_version, created_at, updated_at
		 FROM visit_exemptions WHERE check_id = ? ORDER BY created_at DESC LIMIT 1`,
		checkID,
	).Scan(&ex.ID, &ex.CheckID, &ex.VisitID, &ex.RequesterID, &ex.RequesterName, &ex.ApproverID, &ex.ApproverName, &ex.Reason, &ex.ReviewNote, &ex.EvidenceFileID, &ex.Status, &ex.RowVersion, &ex.CreatedAt, &ex.UpdatedAt)
	if err != nil {
		return nil
	}
	return &ex
}

func (s *Service) loadCheckIssue(checkID string, u *model.User) *model.DisplayIssue {
	var iss model.DisplayIssue
	err := s.db.QueryRow(
		`SELECT d.id, d.check_id, d.visit_id, d.store_id, st.name, st.region_id, f.code, c.slot_key, i.name,
		        d.owner_id, d.owner_name, d.due_at, d.reason, d.detail_note, d.status,
		        d.fix_submitter_id, d.fix_submitter_name, d.fix_note, d.fix_evidence_file_id, d.replenishment_ref,
		        d.row_version, d.created_at, d.updated_at
		 FROM display_issues d
		 JOIN visit_checks c ON c.id = d.check_id
		 JOIN visits v ON v.id = d.visit_id
		 JOIN stores st ON st.id = d.store_id
		 JOIN fixtures f ON f.id = v.fixture_id
		 JOIN display_items i ON i.id = c.item_id
		 WHERE d.check_id = ? ORDER BY d.created_at DESC LIMIT 1`,
		checkID,
	).Scan(
		&iss.ID, &iss.CheckID, &iss.VisitID, &iss.StoreID, &iss.StoreName, &iss.RegionID, &iss.FixtureCode, &iss.SlotKey, &iss.ItemName,
		&iss.OwnerID, &iss.OwnerName, &iss.DueAt, &iss.Reason, &iss.DetailNote, &iss.Status,
		&iss.FixSubmitterID, &iss.FixSubmitterName, &iss.FixNote, &iss.FixEvidenceID, &iss.ReplenishmentRef,
		&iss.RowVersion, &iss.CreatedAt, &iss.UpdatedAt,
	)
	if err != nil {
		return nil
	}
	if iss.FixEvidenceID != "" {
		iss.FixDownloadURL = fmt.Sprintf("/apps/planogram/api/files/%s/download?variant=derivative", iss.FixEvidenceID)
	}
	iss.Verifications = s.loadIssueVerifications(iss.ID)
	iss.AllowedActions = issueAllowedActions(u, &iss)
	return &iss
}

func (s *Service) loadIssueVerifications(issueID string) []model.DisplayVerification {
	rows, err := s.db.Query(
		`SELECT id, issue_id, verifier_id, verifier_name, result, note, evidence_file_id, created_at
		 FROM display_verifications WHERE issue_id = ? ORDER BY created_at DESC`,
		issueID,
	)
	if err != nil {
		return []model.DisplayVerification{}
	}
	defer rows.Close()
	out := make([]model.DisplayVerification, 0)
	for rows.Next() {
		var dv model.DisplayVerification
		if rows.Scan(&dv.ID, &dv.IssueID, &dv.VerifierID, &dv.VerifierName, &dv.Result, &dv.Note, &dv.EvidenceFileID, &dv.CreatedAt) == nil {
			if dv.EvidenceFileID != "" {
				dv.DownloadURL = fmt.Sprintf("/apps/planogram/api/files/%s/download?variant=derivative", dv.EvidenceFileID)
			}
			out = append(out, dv)
		}
	}
	return out
}

func issueAllowedActions(u *model.User, iss *model.DisplayIssue) []string {
	actions := make([]string, 0, 3)
	if u == nil {
		return actions
	}
	switch iss.Status {
	case "open", "fixing":
		actions = append(actions, "submit_fix")
	case "pending_verify":
		if (u.HasRole("admin") || u.HasRole("supervisor") || u.HasRole("verifier")) && iss.FixSubmitterID != u.ID {
			actions = append(actions, "verify_pass", "verify_reject")
		}
	}
	return actions
}

func (s *Service) StartVisit(u *model.User, visitID string, in VersionActionInput, reqID string) (*model.Visit, error) {
	v, err := s.GetVisit(u, visitID)
	if err != nil {
		return nil, err
	}
	if v.Status == "paused" || v.PlanStatus == "withdrawn" {
		return nil, errConflict("plan_withdrawn_visit_paused", "Planogram version was withdrawn and visit is paused; explicit reassignment required")
	}
	if v.Status != "assigned" {
		return nil, errConflict("invalid_transition", "Only assigned visits can be started")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != v.RowVersion {
		return nil, errConflict("version_conflict", "Visit version conflict")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	res, err := tx.Exec(
		`UPDATE visits SET status = 'in_progress', row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND status = 'assigned' AND row_version = ?`,
		nowUTC(), visitID, v.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Visit state changed concurrently")
	}
	if err := s.recordAuditTx(tx, u, "visit", visitID, "start_visit", map[string]string{"status": "assigned"}, map[string]string{"status": "in_progress"}, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetVisit(u, visitID)
}

func validateAnnotations(anns []model.PhotoAnnotation) error {
	for _, a := range anns {
		if a.X < 0 || a.X > 1 || a.Y < 0 || a.Y > 1 || a.W <= 0 || a.W > 1 || a.H <= 0 || a.H > 1 {
			return errUnprocessable("invalid_annotation_coords", "Photo annotation coordinates must be normalized in [0, 1]")
		}
	}
	return nil
}

func (s *Service) SaveVisitChecks(u *model.User, visitID string, in SaveChecksInput, reqID string) (*model.Visit, error) {
	v, err := s.GetVisit(u, visitID)
	if err != nil {
		return nil, err
	}
	// PL-05: emergency withdrawal conflict check
	if v.Status == "paused" || v.PlanStatus == "withdrawn" {
		return nil, errConflict("plan_withdrawn_visit_paused", "Planogram was emergency withdrawn and visit is paused; local draft preserved, reassign required")
	}
	if strings.TrimSpace(in.PlanVersionID) != "" && strings.TrimSpace(in.PlanVersionID) != v.PlanVersionID {
		return nil, errConflict("plan_version_mismatch", "Submitted check draft does not match visit frozen plan version")
	}
	if v.Status != "in_progress" && v.Status != "assigned" {
		return nil, errConflict("visit_not_editable", "Visit cannot be edited in status "+v.Status)
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != v.RowVersion {
		return nil, errConflict("version_conflict", "Visit version conflict")
	}

	ws, dom := wsDom(u)
	checkMap := make(map[string]model.VisitCheck)
	for _, c := range v.Checks {
		checkMap[c.SlotKey] = c
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := nowUTC()
	if v.Status == "assigned" {
		if _, err := tx.Exec(`UPDATE visits SET status = 'in_progress' WHERE id = ?`, visitID); err != nil {
			return nil, err
		}
	}

	for _, ci := range in.Checks {
		existing, ok := checkMap[strings.TrimSpace(ci.SlotKey)]
		if !ok {
			return nil, errUnprocessable("unknown_slot", "Slot key not found on visit: "+ci.SlotKey)
		}
		resVal := strings.TrimSpace(ci.Result)
		if resVal == "" {
			resVal = "pending"
		}
		if resVal != "pending" && resVal != "pass" && resVal != "fail" && resVal != "not_applicable" && resVal != "unverified" {
			return nil, errUnprocessable("invalid_check_result", "Invalid check result: "+resVal)
		}
		if ci.ActualFacings < 0 {
			return nil, errUnprocessable("invalid_facings", "actual_facings cannot be negative")
		}
		_, err = tx.Exec(
			`UPDATE visit_checks SET result = ?, actual_facings = ?, reason = ?, row_version = row_version + 1, updated_at = ?
			 WHERE id = ?`,
			resVal, ci.ActualFacings, strings.TrimSpace(ci.Reason), now, existing.ID,
		)
		if err != nil {
			return nil, err
		}

		if ci.Photos != nil {
			if _, err := tx.Exec(`DELETE FROM photo_evidence WHERE check_id = ? AND kind != 'fix'`, existing.ID); err != nil {
				return nil, err
			}
			for _, p := range ci.Photos {
				if err := validateAnnotations(p.Annotations); err != nil {
					return nil, err
				}
				var fileExif, fileCapAt, fileCapSrc string
				err := tx.QueryRow(`SELECT exif_policy, captured_at, captured_source FROM files WHERE id = ? AND workspace_id = ? AND domain_id = ?`, p.FileID, ws, dom).Scan(&fileExif, &fileCapAt, &fileCapSrc)
				if err != nil {
					return nil, errUnprocessable("invalid_photo_file", "Referenced photo file does not exist: "+p.FileID)
				}
				kind := strings.TrimSpace(p.Kind)
				if kind != "overview" && kind != "detail" && kind != "fix" {
					kind = "detail"
				}
				capAt := strings.TrimSpace(p.CapturedAt)
				if capAt == "" {
					capAt = fileCapAt
				}
				capSrc := strings.TrimSpace(p.CapturedSource)
				if capSrc == "" {
					capSrc = fileCapSrc
				}
				if capSrc == "" {
					capSrc = "unknown"
				}
				anns := p.Annotations
				if anns == nil {
					anns = []model.PhotoAnnotation{}
				}
				_, err = tx.Exec(
					`INSERT INTO photo_evidence(id, workspace_id, domain_id, check_id, file_id, kind, captured_at, captured_source, uploaded_at, exif_policy, annotations_json, row_version, created_at, updated_at)
					 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
					newID("pho"), ws, dom, existing.ID, p.FileID, kind, capAt, capSrc, now, fileExif, marshalJSON(anns), now, now,
				)
				if err != nil {
					return nil, err
				}
			}
		}
	}

	res, err := tx.Exec(
		`UPDATE visits SET row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?`,
		now, visitID, v.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Visit updated concurrently")
	}
	if err := s.recordAuditTx(tx, u, "visit", visitID, "save_checks", nil, map[string]int{"checks": len(in.Checks)}, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetVisit(u, visitID)
}

func (s *Service) SubmitVisit(u *model.User, visitID string, in VersionActionInput, reqID string) (*model.Visit, error) {
	v, err := s.GetVisit(u, visitID)
	if err != nil {
		return nil, err
	}
	// PL-05: withdrawn plan / paused visit returns 409 and never overwrites with v2
	if v.Status == "paused" || v.PlanStatus == "withdrawn" {
		return nil, errConflict("plan_withdrawn_visit_paused", "Planogram version was withdrawn and visit is paused; local draft preserved until explicit reassignment")
	}
	if v.Status != "in_progress" {
		return nil, errConflict("invalid_transition", "Only in_progress visits can be submitted")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != v.RowVersion {
		return nil, errConflict("version_conflict", "Visit version conflict")
	}

	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// PL-03: Server-side evidence completeness enforcement.
	// Required slots without photo evidence MUST become 'unverified' (never counted as pass).
	// Unapproved 'not_applicable' cannot exclude itself from applicable denominator until HQ approves exemption.
	applicable := 0
	passed := 0
	unverified := 0

	for _, c := range v.Checks {
		finalRes := c.Result
		hasPhoto := len(c.Photos) > 0
		approvedExempt := c.Exemption != nil && c.Exemption.Status == "approved"

		if approvedExempt {
			finalRes = "not_applicable"
		} else {
			if c.Required && !hasPhoto {
				// Required slot without photo -> strictly unverified
				if finalRes != "fail" {
					finalRes = "unverified"
				}
			} else if finalRes == "pending" || finalRes == "" {
				finalRes = "unverified"
			} else if finalRes == "not_applicable" {
				// Store staff cannot self-approve N/A exemption -> stays unverified until HQ approves
				finalRes = "unverified"
			}
			applicable++
			if finalRes == "pass" {
				passed++
			} else if finalRes == "unverified" {
				unverified++
			}
		}

		_, err = tx.Exec(
			`UPDATE visit_checks SET result = ?, status = 'submitted', row_version = row_version + 1, updated_at = ? WHERE id = ?`,
			finalRes, now, c.ID,
		)
		if err != nil {
			return nil, err
		}
	}

	rawBP := computeBP(passed, applicable)
	res, err := tx.Exec(
		`UPDATE visits SET status = 'submitted', submitted_at = ?,
		        raw_applicable_slots = ?, raw_passed_slots = ?, raw_unverified_slots = ?, raw_compliance_bp = ?,
		        pre_exemption_applicable_slots = ?, pre_exemption_compliance_bp = ?,
		        post_fix_passed_slots = ?, post_fix_compliance_bp = ?,
		        row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND status = 'in_progress' AND row_version = ?`,
		now, applicable, passed, unverified, rawBP, applicable, rawBP, passed, rawBP, now, visitID, v.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Visit state changed concurrently")
	}
	if err := s.recordAuditTx(tx, u, "visit", visitID, "submit_visit", map[string]string{"status": "in_progress"}, map[string]any{"status": "submitted", "raw_passed": passed, "raw_applicable": applicable, "raw_unverified": unverified}, in.Note, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetVisit(u, visitID)
}

func inferIssueReason(c model.VisitCheck) string {
	r := strings.ToLower(strings.TrimSpace(c.Reason))
	switch r {
	case "out_of_stock", "misplaced", "insufficient_facings", "damaged_material", "missing_photo":
		return r
	}
	if c.Result == "unverified" && len(c.Photos) == 0 {
		return "missing_photo"
	}
	if strings.Contains(r, "缺货") || strings.Contains(r, "stock") {
		return "out_of_stock"
	}
	if strings.Contains(r, "损坏") || strings.Contains(r, "damage") {
		return "damaged_material"
	}
	if strings.Contains(r, "排面") || strings.Contains(r, "facing") {
		return "insufficient_facings"
	}
	return "misplaced"
}

func (s *Service) ReviewVisit(u *model.User, visitID string, in ReviewVisitInput, reqID string) (*model.Visit, error) {
	if !u.HasRole("admin") && !u.HasRole("supervisor") {
		return nil, errForbidden("forbidden", "Supervisor or administrator role required to review visit")
	}
	v, err := s.GetVisit(u, visitID)
	if err != nil {
		return nil, err
	}
	if v.Status != "submitted" && v.Status != "reviewing" {
		return nil, errConflict("invalid_transition", "Only submitted or reviewing visits can be reviewed")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != v.RowVersion {
		return nil, errConflict("version_conflict", "Visit version conflict")
	}

	ws, dom := wsDom(u)
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	decision := strings.ToLower(strings.TrimSpace(in.Decision))
	switch decision {
	case "return":
		res, err := tx.Exec(
			`UPDATE visits SET status = 'in_progress', reviewer_id = ?, reviewer_name = ?, review_note = ?, reviewed_at = ?, row_version = row_version + 1, updated_at = ?
			 WHERE id = ? AND row_version = ?`,
			u.ID, u.Nickname, strings.TrimSpace(in.Note), now, now, visitID, v.RowVersion,
		)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return nil, errConflict("version_conflict", "Visit state changed concurrently")
		}
		if err := s.recordAuditTx(tx, u, "visit", visitID, "review_visit_return", map[string]string{"status": v.Status}, map[string]string{"status": "in_progress"}, in.Note, reqID); err != nil {
			return nil, err
		}
	case "approve":
		dueAt := strings.TrimSpace(in.IssueDueAt)
		if dueAt == "" {
			dueAt = time.Now().UTC().Add(48 * time.Hour).Format(time.RFC3339)
		}
		createdIssues := 0
		for _, c := range v.Checks {
			if c.Result == "fail" || c.Result == "unverified" {
				// Avoid duplicate issue for same check
				var exists int
				_ = tx.QueryRow(`SELECT COUNT(1) FROM display_issues WHERE check_id = ?`, c.ID).Scan(&exists)
				if exists == 0 {
					reasonCode := inferIssueReason(c)
					_, err := tx.Exec(
						`INSERT INTO display_issues(id, workspace_id, domain_id, check_id, visit_id, store_id, owner_id, owner_name, due_at, reason, detail_note, status, row_version, created_at, updated_at)
						 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 1, ?, ?)`,
						newID("iss"), ws, dom, c.ID, visitID, v.StoreID, v.ExecutorID, v.ExecutorName, dueAt, reasonCode, c.Reason, now, now,
					)
					if err != nil {
						return nil, err
					}
					createdIssues++
				}
			}
			_, _ = tx.Exec(`UPDATE visit_checks SET status = 'verified', updated_at = ? WHERE id = ?`, now, c.ID)
		}
		res, err := tx.Exec(
			`UPDATE visits SET status = 'completed', reviewer_id = ?, reviewer_name = ?, review_note = ?, reviewed_at = ?, row_version = row_version + 1, updated_at = ?
			 WHERE id = ? AND row_version = ?`,
			u.ID, u.Nickname, strings.TrimSpace(in.Note), now, now, visitID, v.RowVersion,
		)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return nil, errConflict("version_conflict", "Visit state changed concurrently")
		}
		if err := s.recordAuditTx(tx, u, "visit", visitID, "review_visit_approve", map[string]string{"status": v.Status}, map[string]any{"status": "completed", "issues_created": createdIssues}, in.Note, reqID); err != nil {
			return nil, err
		}
	default:
		return nil, errBadRequest("invalid_decision", "decision must be approve or return")
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetVisit(u, visitID)
}

func (s *Service) RequestDisplayExemption(u *model.User, checkID string, in RequestExemptionInput, reqID string) (*model.VisitExemption, error) {
	ws, dom := wsDom(u)
	var visitID, slotKey, regionID string
	err := s.db.QueryRow(
		`SELECT c.visit_id, c.slot_key, st.region_id
		 FROM visit_checks c
		 JOIN visits v ON v.id = c.visit_id
		 JOIN stores st ON st.id = v.store_id
		 WHERE c.id = ? AND c.workspace_id = ? AND c.domain_id = ?`,
		checkID, ws, dom,
	).Scan(&visitID, &slotKey, &regionID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !u.CanAccessRegion(regionID)) {
		return nil, errNotFound("Visit check not found")
	}
	if err != nil {
		return nil, err
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		return nil, errUnprocessable("reason_required", "Exemption reason is required")
	}

	now := nowUTC()
	id := newID("exm")
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(
		`INSERT INTO visit_exemptions(id, workspace_id, domain_id, check_id, visit_id, requester_id, requester_name, reason, evidence_file_id, status, row_version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?)`,
		id, ws, dom, checkID, visitID, u.ID, u.Nickname, reason, strings.TrimSpace(in.EvidenceFileID), now, now,
	)
	if err != nil {
		return nil, err
	}
	ex := &model.VisitExemption{
		ID:             id,
		CheckID:        checkID,
		VisitID:        visitID,
		SlotKey:        slotKey,
		RequesterID:    u.ID,
		RequesterName:  u.Nickname,
		Reason:         reason,
		EvidenceFileID: strings.TrimSpace(in.EvidenceFileID),
		Status:         "pending",
		RowVersion:     1,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	if err := s.recordAuditTx(tx, u, "visit_exemption", id, "request_exemption", nil, ex, reason, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return ex, nil
}

func (s *Service) ReviewDisplayExemption(u *model.User, exemptionID string, in ReviewExemptionInput, reqID string) (*model.VisitExemption, error) {
	// PL-03: Only HQ admin can approve/reject display exemptions; store staff cannot self-approve
	if !u.HasRole("admin") {
		return nil, errForbidden("hq_approval_required", "Only headquarters administrators can review display exemptions")
	}
	ws, dom := wsDom(u)
	var ex model.VisitExemption
	err := s.db.QueryRow(
		`SELECT id, check_id, visit_id, requester_id, requester_name, reason, evidence_file_id, status, row_version, created_at, updated_at
		 FROM visit_exemptions WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		exemptionID, ws, dom,
	).Scan(&ex.ID, &ex.CheckID, &ex.VisitID, &ex.RequesterID, &ex.RequesterName, &ex.Reason, &ex.EvidenceFileID, &ex.Status, &ex.RowVersion, &ex.CreatedAt, &ex.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("Exemption not found")
	}
	if err != nil {
		return nil, err
	}
	if ex.Status != "pending" {
		return nil, errConflict("already_reviewed", "Exemption has already been reviewed")
	}
	if ex.RequesterID == u.ID && !u.IsAdmin {
		return nil, errForbidden("self_approval_forbidden", "Requester cannot approve their own exemption")
	}

	decision := strings.ToLower(strings.TrimSpace(in.Decision))
	nextStatus := ""
	switch decision {
	case "approve":
		nextStatus = "approved"
	case "reject":
		nextStatus = "rejected"
	default:
		return nil, errBadRequest("invalid_decision", "decision must be approve or reject")
	}

	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`UPDATE visit_exemptions SET status = ?, approver_id = ?, approver_name = ?, review_note = ?, row_version = row_version + 1, updated_at = ?
		 WHERE id = ?`,
		nextStatus, u.ID, u.Nickname, strings.TrimSpace(in.Note), now, exemptionID,
	)
	if err != nil {
		return nil, err
	}

	if nextStatus == "approved" {
		// Mark slot as not_applicable, recalculate applicable denominator while PRESERVING pre_exemption_applicable_slots & pre_exemption_compliance_bp (PL-03)
		if _, err := tx.Exec(`UPDATE visit_checks SET result = 'not_applicable', row_version = row_version + 1, updated_at = ? WHERE id = ?`, now, ex.CheckID); err != nil {
			return nil, err
		}
		// Close any open issue for this exempted check
		_, _ = tx.Exec(`DELETE FROM display_issues WHERE check_id = ? AND status IN ('open','fixing')`, ex.CheckID)

		if err := s.recalculateVisitComplianceTx(tx, ex.VisitID, true); err != nil {
			return nil, err
		}
	}

	if err := s.recordAuditTx(tx, u, "visit_exemption", exemptionID, "review_exemption_"+decision, map[string]string{"status": "pending"}, map[string]string{"status": nextStatus}, in.Note, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	ex.Status = nextStatus
	ex.ApproverID = u.ID
	ex.ApproverName = u.Nickname
	ex.ReviewNote = strings.TrimSpace(in.Note)
	ex.RowVersion++
	ex.UpdatedAt = now
	return &ex, nil
}

// recalculateVisitComplianceTx recalculates visit compliance.
// When updateRawDenominator is true (HQ exemption approved), raw_applicable_slots and raw_compliance_bp reflect the approved denominator
// while pre_exemption_applicable_slots and pre_exemption_compliance_bp remain permanently preserved.
// When updateRawDenominator is false (remediation verified), raw_passed_slots & raw_compliance_bp are NEVER rewritten (PL-04).
func (s *Service) recalculateVisitComplianceTx(tx *sql.Tx, visitID string, updateRawDenominator bool) error {
	var origRawApp, origRawPass, origRawBP, preApp, preBP int
	err := tx.QueryRow(
		`SELECT raw_applicable_slots, raw_passed_slots, raw_compliance_bp, pre_exemption_applicable_slots, pre_exemption_compliance_bp FROM visits WHERE id = ?`,
		visitID,
	).Scan(&origRawApp, &origRawPass, &origRawBP, &preApp, &preBP)
	if err != nil {
		return err
	}

	rows, err := tx.Query(`SELECT id, result FROM visit_checks WHERE visit_id = ?`, visitID)
	if err != nil {
		return err
	}
	type chkRow struct {
		id  string
		res string
	}
	var chks []chkRow
	for rows.Next() {
		var r chkRow
		if rows.Scan(&r.id, &r.res) == nil {
			chks = append(chks, r)
		}
	}
	rows.Close()

	applicable := 0
	rawPassed := 0
	unverified := 0
	postFixPassed := 0

	for _, c := range chks {
		if c.res == "not_applicable" {
			// Check if exemption is approved
			var approvedCnt int
			_ = tx.QueryRow(`SELECT COUNT(1) FROM visit_exemptions WHERE check_id = ? AND status = 'approved'`, c.id).Scan(&approvedCnt)
			if approvedCnt > 0 {
				continue
			}
		}
		applicable++
		if c.res == "pass" {
			rawPassed++
			postFixPassed++
		} else {
			if c.res == "unverified" {
				unverified++
			}
			var verifiedIss int
			_ = tx.QueryRow(`SELECT COUNT(1) FROM display_issues WHERE check_id = ? AND status = 'verified'`, c.id).Scan(&verifiedIss)
			if verifiedIss > 0 {
				postFixPassed++
			}
		}
	}

	postBP := computeBP(postFixPassed, applicable)
	if updateRawDenominator {
		rawBP := computeBP(rawPassed, applicable)
		if preApp == 0 {
			preApp = origRawApp
			preBP = origRawBP
		}
		_, err = tx.Exec(
			`UPDATE visits SET raw_applicable_slots = ?, raw_passed_slots = ?, raw_unverified_slots = ?, raw_compliance_bp = ?,
			        pre_exemption_applicable_slots = ?, pre_exemption_compliance_bp = ?,
			        post_fix_passed_slots = ?, post_fix_compliance_bp = ?, updated_at = ?
			 WHERE id = ?`,
			applicable, rawPassed, unverified, rawBP, preApp, preBP, postFixPassed, postBP, nowUTC(), visitID,
		)
		return err
	}

	// Only update post_fix_* — NEVER rewrite raw_compliance_bp (PL-04)
	_, err = tx.Exec(
		`UPDATE visits SET post_fix_passed_slots = ?, post_fix_compliance_bp = ?, updated_at = ? WHERE id = ?`,
		postFixPassed, postBP, nowUTC(), visitID,
	)
	return err
}

func (s *Service) ListDisplayIssues(u *model.User, regionFilter, statusFilter string) ([]model.DisplayIssue, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT d.id, d.check_id, d.visit_id, d.store_id, st.name, st.region_id, f.code, c.slot_key, i.name,
		        d.owner_id, d.owner_name, d.due_at, d.reason, d.detail_note, d.status,
		        d.fix_submitter_id, d.fix_submitter_name, d.fix_note, d.fix_evidence_file_id, d.replenishment_ref,
		        d.row_version, d.created_at, d.updated_at
		 FROM display_issues d
		 JOIN visit_checks c ON c.id = d.check_id
		 JOIN visits v ON v.id = d.visit_id
		 JOIN stores st ON st.id = d.store_id
		 JOIN fixtures f ON f.id = v.fixture_id
		 JOIN display_items i ON i.id = c.item_id
		 WHERE d.workspace_id = ? AND d.domain_id = ?
		 ORDER BY CASE d.status WHEN 'pending_verify' THEN 0 WHEN 'open' THEN 1 WHEN 'fixing' THEN 2 ELSE 3 END, d.due_at ASC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.DisplayIssue, 0)
	for rows.Next() {
		var iss model.DisplayIssue
		if err := rows.Scan(
			&iss.ID, &iss.CheckID, &iss.VisitID, &iss.StoreID, &iss.StoreName, &iss.RegionID, &iss.FixtureCode, &iss.SlotKey, &iss.ItemName,
			&iss.OwnerID, &iss.OwnerName, &iss.DueAt, &iss.Reason, &iss.DetailNote, &iss.Status,
			&iss.FixSubmitterID, &iss.FixSubmitterName, &iss.FixNote, &iss.FixEvidenceID, &iss.ReplenishmentRef,
			&iss.RowVersion, &iss.CreatedAt, &iss.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if !u.CanAccessRegion(iss.RegionID) {
			continue
		}
		if regionFilter != "" && iss.RegionID != regionFilter {
			continue
		}
		if statusFilter != "" && iss.Status != statusFilter {
			continue
		}
		if iss.FixEvidenceID != "" {
			iss.FixDownloadURL = fmt.Sprintf("/apps/planogram/api/files/%s/download?variant=derivative", iss.FixEvidenceID)
		}
		iss.AllowedActions = issueAllowedActions(u, &iss)
		out = append(out, iss)
	}
	rows.Close()
	for i := range out {
		var origFileID string
		_ = s.db.QueryRow(`SELECT file_id FROM photo_evidence WHERE check_id = ? AND kind != 'fix' ORDER BY created_at DESC LIMIT 1`, out[i].CheckID).Scan(&origFileID)
		if origFileID != "" {
			out[i].OriginalPhotoURL = fmt.Sprintf("/apps/planogram/api/files/%s/download?variant=derivative", origFileID)
		}
		out[i].Verifications = s.loadIssueVerifications(out[i].ID)
	}
	return out, nil
}

func (s *Service) ListDisplayExemptions(u *model.User, statusFilter string) ([]model.VisitExemption, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT e.id, e.check_id, e.visit_id, c.slot_key, st.name, st.region_id, e.requester_id, e.requester_name, e.approver_id, e.approver_name, e.reason, e.review_note, e.evidence_file_id, e.status, e.row_version, e.created_at, e.updated_at
		 FROM visit_exemptions e
		 JOIN visit_checks c ON c.id = e.check_id
		 JOIN visits v ON v.id = e.visit_id
		 JOIN stores st ON st.id = v.store_id
		 WHERE e.workspace_id = ? AND e.domain_id = ?
		 ORDER BY e.created_at DESC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.VisitExemption, 0)
	for rows.Next() {
		var ex model.VisitExemption
		var reg string
		if err := rows.Scan(&ex.ID, &ex.CheckID, &ex.VisitID, &ex.SlotKey, &ex.StoreName, &reg, &ex.RequesterID, &ex.RequesterName, &ex.ApproverID, &ex.ApproverName, &ex.Reason, &ex.ReviewNote, &ex.EvidenceFileID, &ex.Status, &ex.RowVersion, &ex.CreatedAt, &ex.UpdatedAt); err != nil {
			return nil, err
		}
		if !u.CanAccessRegion(reg) {
			continue
		}
		if statusFilter != "" && ex.Status != statusFilter {
			continue
		}
		out = append(out, ex)
	}
	return out, nil
}

func (s *Service) SubmitDisplayFix(u *model.User, issueID string, in SubmitFixInput, reqID string) (*model.DisplayIssue, error) {
	ws, dom := wsDom(u)
	var checkID, visitID, status, regionID string
	var rowVer int
	err := s.db.QueryRow(
		`SELECT d.check_id, d.visit_id, d.status, d.row_version, st.region_id
		 FROM display_issues d
		 JOIN stores st ON st.id = d.store_id
		 WHERE d.id = ? AND d.workspace_id = ? AND d.domain_id = ?`,
		issueID, ws, dom,
	).Scan(&checkID, &visitID, &status, &rowVer, &regionID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !u.CanAccessRegion(regionID)) {
		return nil, errNotFound("Display issue not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "open" && status != "fixing" {
		return nil, errConflict("invalid_transition", "Fix can only be submitted for open or fixing issues")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
		return nil, errConflict("version_conflict", "Issue version conflict")
	}
	fileID := strings.TrimSpace(in.EvidenceFileID)
	if fileID == "" {
		return nil, errUnprocessable("evidence_required", "Remediation photo evidence_file_id is required")
	}
	var exifPol, capAt, capSrc string
	if err := s.db.QueryRow(`SELECT exif_policy, captured_at, captured_source FROM files WHERE id = ? AND workspace_id = ? AND domain_id = ?`, fileID, ws, dom).Scan(&exifPol, &capAt, &capSrc); err != nil {
		return nil, errUnprocessable("invalid_file", "Referenced evidence file not found")
	}

	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(
		`UPDATE display_issues SET status = 'pending_verify', fix_submitter_id = ?, fix_submitter_name = ?, fix_note = ?, fix_evidence_file_id = ?, replenishment_ref = ?, row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND row_version = ?`,
		u.ID, u.Nickname, strings.TrimSpace(in.Note), fileID, strings.TrimSpace(in.ReplenishmentRef), now, issueID, rowVer,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Issue changed concurrently")
	}
	_, _ = tx.Exec(
		`INSERT INTO photo_evidence(id, workspace_id, domain_id, check_id, file_id, kind, captured_at, captured_source, uploaded_at, exif_policy, annotations_json, row_version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, 'fix', ?, ?, ?, ?, '[]', 1, ?, ?)`,
		newID("pho"), ws, dom, checkID, fileID, capAt, capSrc, now, exifPol, now, now,
	)
	if err := s.recordAuditTx(tx, u, "display_issue", issueID, "submit_fix", map[string]string{"status": status}, map[string]string{"status": "pending_verify", "file_id": fileID}, in.Note, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.loadCheckIssue(checkID, u), nil
}

func (s *Service) VerifyDisplayFix(u *model.User, issueID string, in VerifyFixInput, reqID string) (*model.DisplayIssue, error) {
	if !u.HasRole("admin") && !u.HasRole("supervisor") && !u.HasRole("verifier") {
		return nil, errForbidden("forbidden", "Supervisor or verifier role required")
	}
	ws, dom := wsDom(u)
	var checkID, visitID, status, regionID string
	var submitterID int64
	var rowVer int
	err := s.db.QueryRow(
		`SELECT d.check_id, d.visit_id, d.status, d.fix_submitter_id, d.row_version, st.region_id
		 FROM display_issues d
		 JOIN stores st ON st.id = d.store_id
		 WHERE d.id = ? AND d.workspace_id = ? AND d.domain_id = ?`,
		issueID, ws, dom,
	).Scan(&checkID, &visitID, &status, &submitterID, &rowVer, &regionID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !u.CanAccessRegion(regionID)) {
		return nil, errNotFound("Display issue not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "pending_verify" {
		return nil, errConflict("invalid_transition", "Only pending_verify issues can be verified")
	}
	// PL-04: Strict separation between fix submitter and verifier
	if submitterID == u.ID {
		return nil, errForbidden("self_verification_forbidden", "Fix submitter cannot verify their own remediation; independent supervisor required")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != rowVer {
		return nil, errConflict("version_conflict", "Issue version conflict")
	}

	result := strings.ToLower(strings.TrimSpace(in.Result))
	nextStatus := ""
	switch result {
	case "pass":
		nextStatus = "verified"
	case "reject":
		nextStatus = "fixing"
	default:
		return nil, errBadRequest("invalid_result", "result must be pass or reject")
	}

	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO display_verifications(id, workspace_id, domain_id, issue_id, verifier_id, verifier_name, result, note, evidence_file_id, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		newID("ver"), ws, dom, issueID, u.ID, u.Nickname, result, strings.TrimSpace(in.Note), strings.TrimSpace(in.EvidenceFileID), now,
	)
	if err != nil {
		return nil, err
	}
	res, err := tx.Exec(
		`UPDATE display_issues SET status = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?`,
		nextStatus, now, issueID, rowVer,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Issue changed concurrently")
	}

	// Update post-fix compliance ONLY, leaving raw_compliance_bp untouched (PL-04)
	if nextStatus == "verified" {
		if err := s.recalculateVisitComplianceTx(tx, visitID, false); err != nil {
			return nil, err
		}
	}

	if err := s.recordAuditTx(tx, u, "display_issue", issueID, "verify_fix_"+result, map[string]string{"status": status}, map[string]string{"status": nextStatus}, in.Note, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.loadCheckIssue(checkID, u), nil
}

func (s *Service) ReassignVisit(u *model.User, visitID string, in ReassignVisitInput, reqID string) (map[string]any, error) {
	if !u.HasRole("admin") && !u.HasRole("supervisor") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Authorized role required to reassign visits")
	}
	oldVisit, err := s.GetVisit(u, visitID)
	if err != nil {
		return nil, err
	}
	if oldVisit.Status != "paused" && oldVisit.Status != "assigned" && oldVisit.Status != "in_progress" {
		return nil, errConflict("invalid_transition", "Only paused or open visits can be reassigned")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != oldVisit.RowVersion {
		return nil, errConflict("version_conflict", "Visit version conflict")
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		return nil, errUnprocessable("reason_required", "Termination reason is required for reassignment")
	}
	targetPV, err := s.GetPlanVersion(u, strings.TrimSpace(in.TargetPlanVersionID))
	if err != nil {
		return nil, err
	}
	if targetPV.Status != "active" {
		return nil, errConflict("target_plan_not_active", "Target planogram version must be active")
	}

	ws, dom := wsDom(u)
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Create new assignment for target active plan version if needed
	newAsgID := newID("asg")
	fromAt := targetPV.EffectiveFrom
	if fromAt == "" {
		fromAt = now
	}
	toAt := targetPV.EffectiveTo
	if toAt == "" {
		toAt = time.Now().UTC().AddDate(0, 3, 0).Format(time.RFC3339)
	}
	_, err = tx.Exec(
		`INSERT INTO plan_assignments(id, workspace_id, domain_id, version_id, store_id, fixture_id, from_at, to_at, exception_ref, status, row_version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
		newAsgID, ws, dom, targetPV.ID, oldVisit.StoreID, oldVisit.FixtureID, fromAt, toAt, "reassigned:"+oldVisit.ID, now, now,
	)
	if err != nil {
		return nil, err
	}

	execID := in.ExecutorID
	execName := strings.TrimSpace(in.ExecutorName)
	if execID <= 0 {
		execID = oldVisit.ExecutorID
		execName = oldVisit.ExecutorName
	}
	dueAt := strings.TrimSpace(in.DueAt)
	if dueAt == "" {
		dueAt = time.Now().UTC().Add(72 * time.Hour).Format(time.RFC3339)
	}
	newVisitID, err := s.createVisitInTx(tx, ws, dom, newAsgID, targetPV.ID, oldVisit.StoreID, oldVisit.FixtureID, time.Now().UTC().Format("2006-01-02T15:04:05Z"), execID, execName, oldVisit.ReviewerID, oldVisit.ReviewerName, dueAt, targetPV.Placements)
	if err != nil {
		return nil, err
	}

	res, err := tx.Exec(
		`UPDATE visits SET status = 'reassigned', termination_reason = ?, replaced_by_visit_id = ?, row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND row_version = ?`,
		reason, newVisitID, now, visitID, oldVisit.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Visit changed concurrently")
	}
	if err := s.recordAuditTx(tx, u, "visit", visitID, "reassign_visit", map[string]string{"status": oldVisit.Status}, map[string]string{"status": "reassigned", "new_visit_id": newVisitID, "target_plan_version_id": targetPV.ID}, reason, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	updatedOld, _ := s.GetVisit(u, visitID)
	createdNew, _ := s.GetVisit(u, newVisitID)
	return map[string]any{
		"terminated_visit": updatedOld,
		"new_visit":        createdNew,
	}, nil
}
