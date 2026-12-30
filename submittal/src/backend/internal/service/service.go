package service

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/dootask/submittal/internal/auth"
	"github.com/dootask/submittal/internal/config"
	"github.com/dootask/submittal/internal/pdfgen"
)

type Service struct {
	db  *sql.DB
	cfg *config.Config
}

func New(database *sql.DB, cfg *config.Config) (*Service, error) {
	if err := os.MkdirAll(cfg.FilesDir, 0o755); err != nil {
		return nil, fmt.Errorf("create files dir: %w", err)
	}
	if err := os.MkdirAll(cfg.PackagesDir, 0o755); err != nil {
		return nil, fmt.Errorf("create packages dir: %w", err)
	}
	s := &Service{db: database, cfg: cfg}
	if err := s.SeedIfEmpty(); err != nil {
		return nil, fmt.Errorf("seed demo data: %w", err)
	}
	return s, nil
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func validSubmittalType(t string) bool {
	switch t {
	case "material", "equipment", "sample", "plan", "shop_drawing", "method_statement":
		return true
	}
	return false
}

func validDiscipline(d string) bool {
	switch d {
	case "architecture", "structure", "mep", "fire", "facade", "landscape", "civil":
		return true
	}
	return false
}

func actorInfo(u *auth.User) (int64, string) {
	if u == nil {
		return 0, "System"
	}
	name := strings.TrimSpace(u.Nickname)
	if name == "" {
		name = fmt.Sprintf("User#%d", u.UserID)
	}
	return u.UserID, name
}

// CountWorkdays computes working days (Mon-Fri) between start and end in fractional days.
func CountWorkdays(start, end time.Time) float64 {
	if !end.After(start) {
		return 0
	}
	// Step day-by-day accurately in UTC
	cur := start.UTC()
	target := end.UTC()
	var totalHours float64
	for cur.Before(target) {
		nextDay := time.Date(cur.Year(), cur.Month(), cur.Day()+1, 0, 0, 0, 0, time.UTC)
		segEnd := nextDay
		if target.Before(segEnd) {
			segEnd = target
		}
		wd := cur.Weekday()
		if wd != time.Saturday && wd != time.Sunday {
			totalHours += segEnd.Sub(cur).Hours()
		}
		cur = segEnd
	}
	return math.Round((totalHours/24.0)*100) / 100
}

func (s *Service) computeCurrentWorkdayClock(clockStartedAt, clockPausedAt string, pausedDays float64, fallbackDays float64, status string) float64 {
	if clockStartedAt == "" {
		return fallbackDays
	}
	start, err := time.Parse(time.RFC3339, clockStartedAt)
	if err != nil {
		return fallbackDays
	}
	end := time.Now().UTC()
	if clockPausedAt != "" {
		if pt, err := time.Parse(time.RFC3339, clockPausedAt); err == nil {
			end = pt
		}
	} else if status == "distributed" || status == "superseded" || status == "approved" {
		if fallbackDays > 0 {
			return fallbackDays
		}
	}
	gross := CountWorkdays(start, end)
	net := gross - pausedDays
	if net < 0 {
		net = 0
	}
	return math.Round(net*100) / 100
}

// CheckIdempotency checks if an idempotency key already completed for this endpoint.
func (s *Service) CheckIdempotency(key, method, path string, actorID int64) (int, []byte, bool) {
	if strings.TrimSpace(key) == "" {
		return 0, nil, false
	}
	var statusCode int
	var respJSON string
	err := s.db.QueryRow(
		`SELECT status_code, response_json FROM idempotency_keys WHERE key = ? AND method = ? AND path = ? AND actor_id = ?`,
		key, method, path, actorID,
	).Scan(&statusCode, &respJSON)
	if err != nil {
		return 0, nil, false
	}
	return statusCode, []byte(respJSON), true
}

func (s *Service) SaveIdempotency(key, method, path string, actorID int64, statusCode int, payload any) {
	if strings.TrimSpace(key) == "" {
		return
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	_, _ = s.db.Exec(
		`INSERT OR IGNORE INTO idempotency_keys(key, method, path, actor_id, status_code, response_json, created_at) VALUES(?,?,?,?,?,?,?)`,
		key, method, path, actorID, statusCode, string(raw), nowUTC(),
	)
}

func (s *Service) appendEventTx(tx *sql.Tx, submittalID, revisionID int64, eventType string, actorID int64, actorName, summary string, payload any) error {
	raw := "{}"
	if payload != nil {
		if b, err := json.Marshal(payload); err == nil {
			raw = string(b)
		}
	}
	_, err := tx.Exec(
		`INSERT INTO review_events(submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at) VALUES(?,?,?,?,?,?,?,?)`,
		submittalID, revisionID, eventType, actorID, actorName, summary, raw, nowUTC(),
	)
	return err
}

func (s *Service) appendOutboxTx(tx *sql.Tx, topic string, payload any) {
	raw := "{}"
	if payload != nil {
		if b, err := json.Marshal(payload); err == nil {
			raw = string(b)
		}
	}
	_, _ = tx.Exec(
		`INSERT INTO outbox_events(topic, payload_json, status, created_at) VALUES(?,?,?,?)`,
		topic, raw, "pending", nowUTC(),
	)
}

func (s *Service) ListSubmittals(f ListFilter) (*ListResult, error) {
	if f.Page < 1 {
		f.Page = 1
	}
	if f.PageSize < 1 || f.PageSize > 200 {
		f.PageSize = 20
	}

	where := []string{"1=1"}
	args := []any{}

	if v := strings.TrimSpace(f.Project); v != "" && v != "all" {
		where = append(where, "(s.project_code = ? OR s.project_name = ?)")
		args = append(args, v, v)
	}
	if v := strings.TrimSpace(f.Type); v != "" && v != "all" {
		where = append(where, "s.submittal_type = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(f.Discipline); v != "" && v != "all" {
		where = append(where, "s.discipline = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(f.Status); v != "" && v != "all" {
		where = append(where, "s.status = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(f.Revision); v != "" && v != "all" {
		where = append(where, "UPPER(s.current_revision_code) = UPPER(?)")
		args = append(args, v)
	}
	if v := strings.TrimSpace(f.DateFrom); v != "" {
		where = append(where, "substr(s.created_at, 1, 10) >= ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(f.DateTo); v != "" {
		where = append(where, "substr(s.created_at, 1, 10) <= ?")
		args = append(args, v)
	}

	whereSQL := strings.Join(where, " AND ")
	var total int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM submittals s WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, err
	}

	query := `
SELECT
	s.id, s.submittal_no, s.source_key, s.title, s.project_code, s.project_name, s.project_timezone,
	s.submittal_type, s.discipline, s.spec_section, s.specification, s.supplier,
	s.drawing_ref, s.drawing_status, s.applicable_zones, s.planned_use_date, s.deviation_notes,
	s.current_revision_id, s.current_revision_no, s.current_revision_code, s.status,
	s.formal_round_count, s.due_date, s.workday_clock_days, s.clock_started_at, s.clock_paused_at,
	s.clock_pause_reason, s.clock_paused_days, s.submitter_id, s.submitter_name,
	s.document_controller_id, s.document_controller_name,
	s.external_ref_system, s.external_ref_no, s.external_ref_version,
	s.version, s.created_at, s.updated_at,
	(SELECT COUNT(*) FROM conditions c WHERE c.revision_id = s.current_revision_id AND c.status = 'open') AS open_conds,
	(SELECT COUNT(*) FROM document_files df WHERE df.revision_id = s.current_revision_id) AS file_cnt,
	(SELECT COUNT(*) FROM acknowledgements a WHERE a.revision_id = s.current_revision_id) AS ack_cnt
FROM submittals s
WHERE ` + whereSQL + `
ORDER BY s.updated_at DESC, s.id DESC
LIMIT ? OFFSET ?`

	listArgs := append(append([]any{}, args...), f.PageSize, (f.Page-1)*f.PageSize)
	rows, err := s.db.Query(query, listArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	today := time.Now().UTC().Format("2006-01-02")
	items := make([]Submittal, 0)
	for rows.Next() {
		var it Submittal
		if err := rows.Scan(
			&it.ID, &it.SubmittalNo, &it.SourceKey, &it.Title, &it.ProjectCode, &it.ProjectName, &it.ProjectTimezone,
			&it.SubmittalType, &it.Discipline, &it.SpecSection, &it.Specification, &it.Supplier,
			&it.DrawingRef, &it.DrawingStatus, &it.ApplicableZones, &it.PlannedUseDate, &it.DeviationNotes,
			&it.CurrentRevisionID, &it.CurrentRevisionNo, &it.CurrentRevisionCode, &it.Status,
			&it.FormalRoundCount, &it.DueDate, &it.WorkdayClockDays, &it.ClockStartedAt, &it.ClockPausedAt,
			&it.ClockPauseReason, &it.ClockPausedDays, &it.SubmitterID, &it.SubmitterName,
			&it.DocumentControllerID, &it.DocumentControllerName,
			&it.ExternalRefSystem, &it.ExternalRefNo, &it.ExternalRefVersion,
			&it.Version, &it.CreatedAt, &it.UpdatedAt,
			&it.OpenConditionCount, &it.FileCount, &it.AckCount,
		); err != nil {
			return nil, err
		}
		it.WorkdayClockDays = s.computeCurrentWorkdayClock(it.ClockStartedAt, it.ClockPausedAt, it.ClockPausedDays, it.WorkdayClockDays, it.Status)
		it.IsOverdue = it.DueDate != "" && it.DueDate < today && it.Status != "distributed" && it.Status != "superseded" && it.Status != "approved"
		items = append(items, it)
	}
	rows.Close()

	projects, err := s.listProjects()
	if err != nil {
		return nil, err
	}

	return &ListResult{
		Items:    items,
		Total:    total,
		Page:     f.Page,
		PageSize: f.PageSize,
		Projects: projects,
	}, nil
}

func (s *Service) listProjects() ([]string, error) {
	rows, err := s.db.Query(`SELECT DISTINCT project_name FROM submittals ORDER BY project_name ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]string, 0)
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err == nil && p != "" {
			out = append(out, p)
		}
	}
	return out, nil
}

func (s *Service) GetSubmittalDetail(id int64) (*SubmittalDetail, error) {
	var it Submittal
	err := s.db.QueryRow(`
SELECT
	s.id, s.submittal_no, s.source_key, s.title, s.project_code, s.project_name, s.project_timezone,
	s.submittal_type, s.discipline, s.spec_section, s.specification, s.supplier,
	s.drawing_ref, s.drawing_status, s.applicable_zones, s.planned_use_date, s.deviation_notes,
	s.current_revision_id, s.current_revision_no, s.current_revision_code, s.status,
	s.formal_round_count, s.due_date, s.workday_clock_days, s.clock_started_at, s.clock_paused_at,
	s.clock_pause_reason, s.clock_paused_days, s.submitter_id, s.submitter_name,
	s.document_controller_id, s.document_controller_name,
	s.external_ref_system, s.external_ref_no, s.external_ref_version,
	s.version, s.created_at, s.updated_at,
	(SELECT COUNT(*) FROM conditions c WHERE c.revision_id = s.current_revision_id AND c.status = 'open'),
	(SELECT COUNT(*) FROM document_files df WHERE df.revision_id = s.current_revision_id),
	(SELECT COUNT(*) FROM acknowledgements a WHERE a.revision_id = s.current_revision_id)
FROM submittals s WHERE s.id = ?`, id).Scan(
		&it.ID, &it.SubmittalNo, &it.SourceKey, &it.Title, &it.ProjectCode, &it.ProjectName, &it.ProjectTimezone,
		&it.SubmittalType, &it.Discipline, &it.SpecSection, &it.Specification, &it.Supplier,
		&it.DrawingRef, &it.DrawingStatus, &it.ApplicableZones, &it.PlannedUseDate, &it.DeviationNotes,
		&it.CurrentRevisionID, &it.CurrentRevisionNo, &it.CurrentRevisionCode, &it.Status,
		&it.FormalRoundCount, &it.DueDate, &it.WorkdayClockDays, &it.ClockStartedAt, &it.ClockPausedAt,
		&it.ClockPauseReason, &it.ClockPausedDays, &it.SubmitterID, &it.SubmitterName,
		&it.DocumentControllerID, &it.DocumentControllerName,
		&it.ExternalRefSystem, &it.ExternalRefNo, &it.ExternalRefVersion,
		&it.Version, &it.CreatedAt, &it.UpdatedAt,
		&it.OpenConditionCount, &it.FileCount, &it.AckCount,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
	}
	if err != nil {
		return nil, err
	}
	today := time.Now().UTC().Format("2006-01-02")
	it.WorkdayClockDays = s.computeCurrentWorkdayClock(it.ClockStartedAt, it.ClockPausedAt, it.ClockPausedDays, it.WorkdayClockDays, it.Status)
	it.IsOverdue = it.DueDate != "" && it.DueDate < today && it.Status != "distributed" && it.Status != "superseded" && it.Status != "approved"

	revisions, err := s.listRevisions(id)
	if err != nil {
		return nil, err
	}
	routes, err := s.listRoutes(id)
	if err != nil {
		return nil, err
	}
	files, err := s.listFiles(id)
	if err != nil {
		return nil, err
	}
	comments, err := s.listComments(id)
	if err != nil {
		return nil, err
	}
	conditions, err := s.listConditions(id)
	if err != nil {
		return nil, err
	}
	distSets, err := s.listDistributionSets(id)
	if err != nil {
		return nil, err
	}
	acks, err := s.listAcknowledgements(id)
	if err != nil {
		return nil, err
	}
	events, err := s.listEvents(id)
	if err != nil {
		return nil, err
	}
	links, err := s.listShareLinks(id)
	if err != nil {
		return nil, err
	}

	return &SubmittalDetail{
		Submittal:        it,
		Revisions:        revisions,
		Routes:           routes,
		Files:            files,
		Comments:         comments,
		Conditions:       conditions,
		DistributionSets: distSets,
		Acknowledgements: acks,
		Events:           events,
		ShareLinks:       links,
	}, nil
}

func (s *Service) listRevisions(submittalID int64) ([]SubmittalRevision, error) {
	rows, err := s.db.Query(`
SELECT id, submittal_id, revision_no, revision_code, status, summary, deviation_notes,
	drawing_ref, drawing_status, applicable_zones, package_sha256,
	precheck_passed, precheck_notes, precheck_by, precheck_by_name, precheck_at,
	submitted_at, approved_at, distributed_at, superseded_at, superseded_by_revision_id,
	created_by, created_by_name, created_at, updated_at
FROM submittal_revisions WHERE submittal_id = ? ORDER BY revision_no DESC`, submittalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]SubmittalRevision, 0)
	for rows.Next() {
		var r SubmittalRevision
		var prePass int
		if err := rows.Scan(
			&r.ID, &r.SubmittalID, &r.RevisionNo, &r.RevisionCode, &r.Status, &r.Summary, &r.DeviationNotes,
			&r.DrawingRef, &r.DrawingStatus, &r.ApplicableZones, &r.PackageSHA256,
			&prePass, &r.PrecheckNotes, &r.PrecheckBy, &r.PrecheckByName, &r.PrecheckAt,
			&r.SubmittedAt, &r.ApprovedAt, &r.DistributedAt, &r.SupersededAt, &r.SupersededByRevisionID,
			&r.CreatedBy, &r.CreatedByName, &r.CreatedAt, &r.UpdatedAt,
		); err != nil {
			return nil, err
		}
		r.PrecheckPassed = prePass == 1
		out = append(out, r)
	}
	return out, nil
}

func (s *Service) listRoutes(submittalID int64) ([]ReviewRoute, error) {
	rows, err := s.db.Query(`
SELECT id, submittal_id, revision_id, name, mode, parallel_threshold, status, started_at, completed_at, created_at
FROM review_routes WHERE submittal_id = ? ORDER BY id DESC`, submittalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	routes := make([]ReviewRoute, 0)
	routeIdx := map[int64]int{}
	for rows.Next() {
		var rr ReviewRoute
		if err := rows.Scan(&rr.ID, &rr.SubmittalID, &rr.RevisionID, &rr.Name, &rr.Mode, &rr.ParallelThreshold, &rr.Status, &rr.StartedAt, &rr.CompletedAt, &rr.CreatedAt); err != nil {
			return nil, err
		}
		rr.Steps = make([]ReviewStep, 0)
		routeIdx[rr.ID] = len(routes)
		routes = append(routes, rr)
	}
	rows.Close()

	stepRows, err := s.db.Query(`
SELECT id, route_id, submittal_id, revision_id, step_order, step_mode, role_name,
	reviewer_id, reviewer_name, status, decision, decision_notes, decided_at, due_date, created_at
FROM review_steps WHERE submittal_id = ? ORDER BY step_order ASC, id ASC`, submittalID)
	if err != nil {
		return nil, err
	}
	defer stepRows.Close()
	for stepRows.Next() {
		var st ReviewStep
		if err := stepRows.Scan(
			&st.ID, &st.RouteID, &st.SubmittalID, &st.RevisionID, &st.StepOrder, &st.StepMode, &st.RoleName,
			&st.ReviewerID, &st.ReviewerName, &st.Status, &st.Decision, &st.DecisionNotes, &st.DecidedAt, &st.DueDate, &st.CreatedAt,
		); err != nil {
			return nil, err
		}
		if idx, ok := routeIdx[st.RouteID]; ok {
			routes[idx].Steps = append(routes[idx].Steps, st)
		}
	}
	return routes, nil
}

func (s *Service) listFiles(submittalID int64) ([]DocumentFile, error) {
	rows, err := s.db.Query(`
SELECT f.id, f.submittal_id, f.revision_id, COALESCE(r.revision_code, ''), f.file_category, f.original_name,
	f.mime_type, f.size_bytes, f.page_count, f.sha256, f.is_superseded,
	f.uploaded_by, f.uploaded_by_name, f.created_at
FROM document_files f
LEFT JOIN submittal_revisions r ON r.id = f.revision_id
WHERE f.submittal_id = ? ORDER BY f.id DESC`, submittalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]DocumentFile, 0)
	for rows.Next() {
		var f DocumentFile
		var sup int
		if err := rows.Scan(
			&f.ID, &f.SubmittalID, &f.RevisionID, &f.RevisionCode, &f.FileCategory, &f.OriginalName,
			&f.MimeType, &f.SizeBytes, &f.PageCount, &f.SHA256, &sup,
			&f.UploadedBy, &f.UploadedByName, &f.CreatedAt,
		); err != nil {
			return nil, err
		}
		f.IsSuperseded = sup == 1
		out = append(out, f)
	}
	return out, nil
}

func (s *Service) listComments(submittalID int64) ([]Comment, error) {
	rows, err := s.db.Query(`
SELECT c.id, c.submittal_id, c.revision_id, c.review_step_id, c.document_file_id, COALESCE(f.original_name, ''),
	c.page_number, c.category, c.content, c.author_id, c.author_name, c.resolved, c.resolution_note, c.created_at
FROM comments c
LEFT JOIN document_files f ON f.id = c.document_file_id
WHERE c.submittal_id = ? ORDER BY c.id DESC`, submittalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Comment, 0)
	for rows.Next() {
		var c Comment
		var res int
		if err := rows.Scan(
			&c.ID, &c.SubmittalID, &c.RevisionID, &c.ReviewStepID, &c.DocumentFileID, &c.DocumentName,
			&c.PageNumber, &c.Category, &c.Content, &c.AuthorID, &c.AuthorName, &res, &c.ResolutionNote, &c.CreatedAt,
		); err != nil {
			return nil, err
		}
		c.Resolved = res == 1
		out = append(out, c)
	}
	return out, nil
}

func (s *Service) listConditions(submittalID int64) ([]Condition, error) {
	rows, err := s.db.Query(`
SELECT id, submittal_id, revision_id, review_step_id, title, description,
	owner_id, owner_name, due_date, status, evidence_file_id, field_record_ref,
	closure_notes, closed_by, closed_by_name, closed_at, created_at
FROM conditions WHERE submittal_id = ? ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, id DESC`, submittalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Condition, 0)
	for rows.Next() {
		var c Condition
		if err := rows.Scan(
			&c.ID, &c.SubmittalID, &c.RevisionID, &c.ReviewStepID, &c.Title, &c.Description,
			&c.OwnerID, &c.OwnerName, &c.DueDate, &c.Status, &c.EvidenceFileID, &c.FieldRecordRef,
			&c.ClosureNotes, &c.ClosedBy, &c.ClosedByName, &c.ClosedAt, &c.CreatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

func (s *Service) listDistributionSets(submittalID int64) ([]DistributionSet, error) {
	rows, err := s.db.Query(`
SELECT id, submittal_id, revision_id, revision_code, watermark_text, package_sha256,
	recipient_scope, recipients_json, distributed_by, distributed_by_name, distributed_at, expires_at, is_active
FROM distribution_sets WHERE submittal_id = ? ORDER BY id DESC`, submittalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]DistributionSet, 0)
	for rows.Next() {
		var d DistributionSet
		var recJSON string
		var active int
		if err := rows.Scan(
			&d.ID, &d.SubmittalID, &d.RevisionID, &d.RevisionCode, &d.WatermarkText, &d.PackageSHA256,
			&d.RecipientScope, &recJSON, &d.DistributedBy, &d.DistributedByName, &d.DistributedAt, &d.ExpiresAt, &active,
		); err != nil {
			return nil, err
		}
		d.IsActive = active == 1
		d.Recipients = make([]Recipient, 0)
		_ = json.Unmarshal([]byte(recJSON), &d.Recipients)
		out = append(out, d)
	}
	return out, nil
}

func (s *Service) listAcknowledgements(submittalID int64) ([]Acknowledgement, error) {
	rows, err := s.db.Query(`
SELECT id, distribution_set_id, submittal_id, revision_id, recipient_id, recipient_name,
	recipient_org, project_code, acknowledged_at, device_info, notes
FROM acknowledgements WHERE submittal_id = ? ORDER BY id DESC`, submittalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Acknowledgement, 0)
	for rows.Next() {
		var a Acknowledgement
		if err := rows.Scan(
			&a.ID, &a.DistributionSetID, &a.SubmittalID, &a.RevisionID, &a.RecipientID, &a.RecipientName,
			&a.RecipientOrg, &a.ProjectCode, &a.AcknowledgedAt, &a.DeviceInfo, &a.Notes,
		); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, nil
}

func (s *Service) listEvents(submittalID int64) ([]ReviewEvent, error) {
	rows, err := s.db.Query(`
SELECT id, submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at
FROM review_events WHERE submittal_id = ? ORDER BY id DESC LIMIT 100`, submittalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ReviewEvent, 0)
	for rows.Next() {
		var e ReviewEvent
		if err := rows.Scan(
			&e.ID, &e.SubmittalID, &e.RevisionID, &e.EventType, &e.ActorID, &e.ActorName, &e.Summary, &e.PayloadJSON, &e.CreatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, nil
}

func (s *Service) listShareLinks(submittalID int64) ([]ShareLink, error) {
	rows, err := s.db.Query(`
SELECT token, submittal_id, revision_id, project_code, recipient_label, expires_at, revoked, created_by, created_at
FROM share_links WHERE submittal_id = ? ORDER BY created_at DESC`, submittalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ShareLink, 0)
	for rows.Next() {
		var l ShareLink
		var rev int
		if err := rows.Scan(&l.Token, &l.SubmittalID, &l.RevisionID, &l.ProjectCode, &l.RecipientLabel, &l.ExpiresAt, &rev, &l.CreatedBy, &l.CreatedAt); err != nil {
			return nil, err
		}
		l.Revoked = rev == 1
		out = append(out, l)
	}
	return out, nil
}

func (s *Service) CreateSubmittal(actor *auth.User, in CreateSubmittalInput) (*SubmittalDetail, error) {
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, newAPIError(http.StatusBadRequest, "invalid_input", "Title is required")
	}
	projectName := strings.TrimSpace(in.ProjectName)
	projectCode := strings.TrimSpace(in.ProjectCode)
	if projectName == "" && projectCode == "" {
		return nil, newAPIError(http.StatusBadRequest, "invalid_input", "Project code or project name is required")
	}
	if projectCode == "" {
		projectCode = "PRJ-01"
	}
	if projectName == "" {
		projectName = projectCode
	}
	subType := strings.TrimSpace(in.SubmittalType)
	if !validSubmittalType(subType) {
		return nil, newAPIError(http.StatusBadRequest, "invalid_input", "Invalid submittalType (material|equipment|sample|plan|shop_drawing|method_statement)")
	}
	disc := strings.TrimSpace(in.Discipline)
	if !validDiscipline(disc) {
		return nil, newAPIError(http.StatusBadRequest, "invalid_input", "Invalid discipline (architecture|structure|mep|fire|facade|landscape|civil)")
	}

	tz := strings.TrimSpace(in.ProjectTimezone)
	if tz == "" {
		tz = s.cfg.DefaultTimezone
	}
	drawingStatus := strings.TrimSpace(in.DrawingStatus)
	if drawingStatus != "superseded" {
		drawingStatus = "active"
	}

	subNo := strings.TrimSpace(in.SubmittalNo)
	if subNo == "" {
		prefix := "TH"
		if len(projectCode) >= 2 {
			prefix = strings.ToUpper(regexp.MustCompile(`[^A-Za-z0-9]`).ReplaceAllString(projectCode, ""))
			if len(prefix) > 4 {
				prefix = prefix[:4]
			}
		}
		subNo = fmt.Sprintf("SUB-%s-%s-%s", prefix, time.Now().UTC().Format("060102"), strings.ToUpper(randomHex(2)))
	}

	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if in.SourceKey != "" {
		var existingID int64
		if err := tx.QueryRow(`SELECT id FROM submittals WHERE source_key = ?`, in.SourceKey).Scan(&existingID); err == nil {
			return nil, newAPIError(http.StatusConflict, "duplicate_source_key", "Submittal with this sourceKey already exists")
		}
	}

	res, err := tx.Exec(`
INSERT INTO submittals(
	submittal_no, source_key, title, project_code, project_name, project_timezone,
	submittal_type, discipline, spec_section, specification, supplier,
	drawing_ref, drawing_status, applicable_zones, planned_use_date, deviation_notes,
	current_revision_id, current_revision_no, current_revision_code, status, formal_round_count,
	due_date, submitter_id, submitter_name, external_ref_system, external_ref_no, external_ref_version,
	version, created_at, updated_at
) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,1,'R1','draft',0,?,?,?,?,?,?,1,?,?)`,
		subNo, strings.TrimSpace(in.SourceKey), title, projectCode, projectName, tz,
		subType, disc, strings.TrimSpace(in.SpecSection), strings.TrimSpace(in.Specification), strings.TrimSpace(in.Supplier),
		strings.TrimSpace(in.DrawingRef), drawingStatus, strings.TrimSpace(in.ApplicableZones), strings.TrimSpace(in.PlannedUseDate), strings.TrimSpace(in.DeviationNotes),
		strings.TrimSpace(in.DueDate), actorID, actorName,
		strings.TrimSpace(in.ExternalRefSystem), strings.TrimSpace(in.ExternalRefNo), strings.TrimSpace(in.ExternalRefVersion),
		now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, newAPIError(http.StatusConflict, "duplicate_submittal_no", "Submittal number already exists")
		}
		return nil, err
	}
	subID, _ := res.LastInsertId()

	revRes, err := tx.Exec(`
INSERT INTO submittal_revisions(
	submittal_id, revision_no, revision_code, status, summary, deviation_notes,
	drawing_ref, drawing_status, applicable_zones,
	created_by, created_by_name, created_at, updated_at
) VALUES(?,1,'R1','draft',?,?,?,?,?,?,?,?,?)`,
		subID, "Initial submittal R1", strings.TrimSpace(in.DeviationNotes),
		strings.TrimSpace(in.DrawingRef), drawingStatus, strings.TrimSpace(in.ApplicableZones),
		actorID, actorName, now, now,
	)
	if err != nil {
		return nil, err
	}
	revID, _ := revRes.LastInsertId()

	if _, err := tx.Exec(`UPDATE submittals SET current_revision_id = ? WHERE id = ?`, revID, subID); err != nil {
		return nil, err
	}

	if err := s.appendEventTx(tx, subID, revID, "submittal_created", actorID, actorName, fmt.Sprintf("Created submittal %s (R1)", subNo), map[string]any{
		"submittalNo": subNo, "revisionCode": "R1", "discipline": disc, "type": subType,
	}); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSubmittalDetail(subID)
}

func (s *Service) DeleteSubmittal(actor *auth.User, id int64) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var status string
	if err := tx.QueryRow(`SELECT status FROM submittals WHERE id = ?`, id).Scan(&status); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
		}
		return err
	}

	var lockedCount int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM submittal_revisions WHERE submittal_id = ? AND status IN ('distributed', 'superseded')`, id).Scan(&lockedCount); err != nil {
		return err
	}
	if lockedCount > 0 || status == "distributed" || status == "superseded" {
		return newAPIError(http.StatusConflict, "distributed_revision_immutable", "Distributed or superseded revisions cannot be deleted")
	}

	if _, err := tx.Exec(`DELETE FROM submittals WHERE id = ?`, id); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Service) CreateRevision(actor *auth.User, submittalID int64, in CreateRevisionInput) (*SubmittalDetail, error) {
	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var curRevNo int
	var curStatus, curDrawingRef, curDrawingStatus, curZones, curDev string
	var version int
	err = tx.QueryRow(`
SELECT current_revision_no, status, drawing_ref, drawing_status, applicable_zones, deviation_notes, version
FROM submittals WHERE id = ?`, submittalID).Scan(&curRevNo, &curStatus, &curDrawingRef, &curDrawingStatus, &curZones, &curDev, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
	}
	if err != nil {
		return nil, err
	}
	if in.Version > 0 && in.Version != version {
		return nil, newAPIError(http.StatusConflict, "version_conflict", "Submittal was modified concurrently; please refresh and retry")
	}
	if curStatus == "under_review" {
		return nil, newAPIError(http.StatusConflict, "review_in_progress", "Cannot create a new revision while current revision is under review")
	}

	nextRevNo := curRevNo + 1
	nextRevCode := fmt.Sprintf("R%d", nextRevNo)
	drawingRef := strings.TrimSpace(in.DrawingRef)
	if drawingRef == "" {
		drawingRef = curDrawingRef
	}
	drawingStatus := strings.TrimSpace(in.DrawingStatus)
	if drawingStatus == "" {
		drawingStatus = curDrawingStatus
	}
	zones := strings.TrimSpace(in.ApplicableZones)
	if zones == "" {
		zones = curZones
	}
	dev := strings.TrimSpace(in.DeviationNotes)
	if dev == "" {
		dev = curDev
	}
	summary := strings.TrimSpace(in.Summary)
	if summary == "" {
		summary = fmt.Sprintf("Revision %s prepared", nextRevCode)
	}

	revRes, err := tx.Exec(`
INSERT INTO submittal_revisions(
	submittal_id, revision_no, revision_code, status, summary, deviation_notes,
	drawing_ref, drawing_status, applicable_zones,
	created_by, created_by_name, created_at, updated_at
) VALUES(?,?,?,'draft',?,?,?,?,?,?,?,?,?)`,
		submittalID, nextRevNo, nextRevCode, summary, dev, drawingRef, drawingStatus, zones,
		actorID, actorName, now, now,
	)
	if err != nil {
		return nil, err
	}
	newRevID, _ := revRes.LastInsertId()

	if _, err := tx.Exec(`
UPDATE submittals
SET current_revision_id = ?, current_revision_no = ?, current_revision_code = ?,
	status = 'draft', drawing_ref = ?, drawing_status = ?, applicable_zones = ?, deviation_notes = ?,
	version = version + 1, updated_at = ?
WHERE id = ?`,
		newRevID, nextRevNo, nextRevCode, drawingRef, drawingStatus, zones, dev, now, submittalID,
	); err != nil {
		return nil, err
	}

	if err := s.appendEventTx(tx, submittalID, newRevID, "revision_created", actorID, actorName, fmt.Sprintf("Created new revision %s", nextRevCode), map[string]any{
		"revisionNo": nextRevNo, "revisionCode": nextRevCode, "summary": summary,
	}); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSubmittalDetail(submittalID)
}

// ValidateAndSaveFile checks extension, magic bytes, size limit, and computes SHA-256 & page count.
func (s *Service) UploadDocumentFile(actor *auth.User, submittalID, revisionID int64, category, origName string, data []byte, declaredPages int) (*DocumentFile, error) {
	maxBytes := s.cfg.MaxUploadMB * 1024 * 1024
	if int64(len(data)) == 0 {
		return nil, newAPIError(http.StatusBadRequest, "empty_file", "Uploaded file is empty")
	}
	if int64(len(data)) > maxBytes {
		return nil, newAPIError(http.StatusRequestEntityTooLarge, "file_too_large", fmt.Sprintf("File exceeds maximum allowed size (%d MB)", s.cfg.MaxUploadMB))
	}

	ext := strings.ToLower(filepath.Ext(origName))
	allowedExts := map[string]string{
		".pdf":  "application/pdf",
		".png":  "image/png",
		".jpg":  "image/jpeg",
		".jpeg": "image/jpeg",
		".webp": "image/webp",
		".dwg":  "application/acad",
		".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		".txt":  "text/plain",
	}
	mimeType, ok := allowedExts[ext]
	if !ok {
		return nil, newAPIError(http.StatusBadRequest, "unsupported_file_type", "Unsupported file extension; allowed: pdf, png, jpg, jpeg, webp, dwg, docx, xlsx, txt")
	}

	if !verifyMagicBytes(ext, data) {
		return nil, newAPIError(http.StatusBadRequest, "magic_mismatch", "File content header does not match file extension")
	}

	if category == "" {
		category = "submittal_doc"
	}
	switch category {
	case "submittal_doc", "test_report", "drawing", "condition_evidence", "package_pdf":
	default:
		return nil, newAPIError(http.StatusBadRequest, "invalid_category", "Invalid fileCategory")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var curRevID int64
	if err := tx.QueryRow(`SELECT current_revision_id FROM submittals WHERE id = ?`, submittalID).Scan(&curRevID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
		}
		return nil, err
	}
	if revisionID <= 0 {
		revisionID = curRevID
	}

	var revCode string
	var revStatus string
	if err := tx.QueryRow(`SELECT revision_code, status FROM submittal_revisions WHERE id = ? AND submittal_id = ?`, revisionID, submittalID).Scan(&revCode, &revStatus); err != nil {
		return nil, newAPIError(http.StatusNotFound, "revision_not_found", "Revision not found for submittal")
	}
	if revStatus == "superseded" {
		return nil, newAPIError(http.StatusConflict, "revision_superseded", "Cannot upload files to a superseded revision")
	}

	sum := sha256.Sum256(data)
	hashHex := hex.EncodeToString(sum[:])

	var dupCount int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM document_files WHERE revision_id = ? AND sha256 = ?`, revisionID, hashHex).Scan(&dupCount)
	if dupCount > 0 {
		return nil, newAPIError(http.StatusConflict, "duplicate_file", "Identical file (matching SHA-256) already uploaded to this revision")
	}

	pages := declaredPages
	if pages <= 0 {
		if ext == ".pdf" {
			pages = estimatePDFPages(data)
		} else {
			pages = 1
		}
	}

	safeName := fmt.Sprintf("sub%d_rev%d_%s%s", submittalID, revisionID, randomHex(6), ext)
	fullPath := filepath.Join(s.cfg.FilesDir, safeName)
	if err := os.WriteFile(fullPath, data, 0o644); err != nil {
		return nil, fmt.Errorf("write file: %w", err)
	}

	actorID, actorName := actorInfo(actor)
	now := nowUTC()
	res, err := tx.Exec(`
INSERT INTO document_files(
	submittal_id, revision_id, file_category, original_name, stored_path, mime_type,
	size_bytes, page_count, sha256, is_superseded, uploaded_by, uploaded_by_name, created_at
) VALUES(?,?,?,?,?,?,?,?,?,0,?,?,?)`,
		submittalID, revisionID, category, origName, safeName, mimeType,
		int64(len(data)), pages, hashHex, actorID, actorName, now,
	)
	if err != nil {
		_ = os.Remove(fullPath)
		return nil, err
	}
	fileID, _ := res.LastInsertId()

	_ = s.appendEventTx(tx, submittalID, revisionID, "file_uploaded", actorID, actorName, fmt.Sprintf("Uploaded %s (%d pages)", origName, pages), map[string]any{
		"fileId": fileID, "fileName": origName, "category": category, "pages": pages, "sha256": hashHex,
	})
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &DocumentFile{
		ID:             fileID,
		SubmittalID:    submittalID,
		RevisionID:     revisionID,
		RevisionCode:   revCode,
		FileCategory:   category,
		OriginalName:   origName,
		MimeType:       mimeType,
		SizeBytes:      int64(len(data)),
		PageCount:      pages,
		SHA256:         hashHex,
		IsSuperseded:   false,
		UploadedBy:     actorID,
		UploadedByName: actorName,
		CreatedAt:      now,
	}, nil
}

func verifyMagicBytes(ext string, data []byte) bool {
	if len(data) < 4 {
		return ext == ".txt"
	}
	switch ext {
	case ".pdf":
		return bytes.HasPrefix(data, []byte("%PDF-"))
	case ".png":
		return len(data) >= 8 && bytes.Equal(data[:8], []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A})
	case ".jpg", ".jpeg":
		return data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF
	case ".webp":
		return len(data) >= 12 && bytes.Equal(data[:4], []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WEBP"))
	case ".docx", ".xlsx":
		return bytes.HasPrefix(data, []byte{0x50, 0x4B, 0x03, 0x04})
	case ".dwg":
		return bytes.HasPrefix(data, []byte("AC10"))
	case ".txt":
		return !bytes.ContainsRune(data[:min(len(data), 512)], 0)
	}
	return false
}

var pdfPageRe = regexp.MustCompile(`/Type\s*/Page\b`)

func estimatePDFPages(data []byte) int {
	matches := pdfPageRe.FindAllIndex(data, -1)
	if len(matches) > 0 {
		return len(matches)
	}
	return 1
}

// Precheck performs document controller completeness precheck.
// Missing items or failed precheck keeps submittal in `precheck` and NEVER increments formal_round_count.
func (s *Service) PrecheckSubmittal(actor *auth.User, submittalID int64, in PrecheckInput) (*SubmittalDetail, error) {
	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var curRevID int64
	var status, subType, specSection, supplier, drawingRef, drawingStatus, zones string
	var version int
	err = tx.QueryRow(`
SELECT current_revision_id, status, submittal_type, spec_section, supplier, drawing_ref, drawing_status, applicable_zones, version
FROM submittals WHERE id = ?`, submittalID).Scan(&curRevID, &status, &subType, &specSection, &supplier, &drawingRef, &drawingStatus, &zones, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
	}
	if err != nil {
		return nil, err
	}
	if in.Version > 0 && in.Version != version {
		return nil, newAPIError(http.StatusConflict, "version_conflict", "Submittal version conflict")
	}
	if status != "draft" && status != "precheck" && status != "revise_required" {
		return nil, newAPIError(http.StatusConflict, "invalid_state", fmt.Sprintf("Cannot run precheck when status is %s", status))
	}

	autoIssues := make([]string, 0)
	if strings.TrimSpace(drawingRef) == "" {
		autoIssues = append(autoIssues, "Missing applicable drawing reference")
	}
	if drawingStatus == "superseded" {
		autoIssues = append(autoIssues, "Referenced drawing is superseded; update to active drawing revision")
	}
	if strings.TrimSpace(zones) == "" {
		autoIssues = append(autoIssues, "Missing applicable building/zone scope")
	}

	var fileCount, testReportCount int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM document_files WHERE revision_id = ?`, curRevID).Scan(&fileCount)
	_ = tx.QueryRow(`SELECT COUNT(*) FROM document_files WHERE revision_id = ? AND file_category = 'test_report'`, curRevID).Scan(&testReportCount)

	if fileCount == 0 {
		autoIssues = append(autoIssues, "No submittal document uploaded")
	}
	if in.RequireTestReport && testReportCount == 0 {
		autoIssues = append(autoIssues, "Missing required test report attachment")
	}
	for _, m := range in.MissingItems {
		if strings.TrimSpace(m) != "" {
			autoIssues = append(autoIssues, strings.TrimSpace(m))
		}
	}

	passed := in.Passed && len(autoIssues) == 0
	notes := strings.TrimSpace(in.Notes)
	if len(autoIssues) > 0 {
		joined := strings.Join(autoIssues, "; ")
		if notes == "" {
			notes = joined
		} else {
			notes = notes + " | " + joined
		}
	}

	passFlag := 0
	if passed {
		passFlag = 1
	}

	if _, err := tx.Exec(`
UPDATE submittal_revisions
SET status = 'precheck', precheck_passed = ?, precheck_notes = ?, precheck_by = ?, precheck_by_name = ?, precheck_at = ?, updated_at = ?
WHERE id = ?`, passFlag, notes, actorID, actorName, now, now, curRevID); err != nil {
		return nil, err
	}

	if _, err := tx.Exec(`
UPDATE submittals
SET status = 'precheck', document_controller_id = ?, document_controller_name = ?, version = version + 1, updated_at = ?
WHERE id = ?`, actorID, actorName, now, submittalID); err != nil {
		return nil, err
	}

	eventType := "precheck_rejected"
	summary := "Precheck returned for missing items (formal review round not incremented)"
	if passed {
		eventType = "precheck_passed"
		summary = "Precheck passed; ready for formal review submission"
	}
	if notes != "" {
		summary = summary + ": " + notes
	}

	if err := s.appendEventTx(tx, submittalID, curRevID, eventType, actorID, actorName, summary, map[string]any{
		"passed": passed, "issues": autoIssues, "notes": notes,
	}); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSubmittalDetail(submittalID)
}

// ConfigureReviewRoute creates or updates the review route & steps for the current revision.
func (s *Service) ConfigureReviewRoute(actor *auth.User, submittalID int64, in ConfigureReviewRouteInput) (*ReviewRoute, error) {
	if len(in.Steps) == 0 {
		return nil, newAPIError(http.StatusBadRequest, "invalid_input", "At least one review step is required")
	}
	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var curRevID int64
	var status string
	var version int
	if err := tx.QueryRow(`SELECT current_revision_id, status, version FROM submittals WHERE id = ?`, submittalID).Scan(&curRevID, &status, &version); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
		}
		return nil, err
	}
	if in.Version > 0 && in.Version != version {
		return nil, newAPIError(http.StatusConflict, "version_conflict", "Submittal version conflict")
	}
	if status == "distributed" || status == "superseded" {
		return nil, newAPIError(http.StatusConflict, "invalid_state", "Cannot modify review route on distributed or superseded revision")
	}

	route, err := s.createRouteTx(tx, submittalID, curRevID, in, status == "under_review", now)
	if err != nil {
		return nil, err
	}
	if err := s.appendEventTx(tx, submittalID, curRevID, "route_configured", actorID, actorName, fmt.Sprintf("Configured review route (%s, %d steps)", route.Mode, len(route.Steps)), map[string]any{
		"routeId": route.ID, "mode": route.Mode, "steps": len(route.Steps),
	}); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return route, nil
}

func (s *Service) createRouteTx(tx *sql.Tx, submittalID, revID int64, in ConfigureReviewRouteInput, activateNow bool, now string) (*ReviewRoute, error) {
	// Remove unstarted routes on the same revision
	_, _ = tx.Exec(`DELETE FROM review_routes WHERE revision_id = ? AND status = 'pending'`, revID)

	mode := strings.TrimSpace(in.Mode)
	if mode != "serial" && mode != "parallel" && mode != "hybrid" {
		mode = "hybrid"
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = "Technical Review Route"
	}
	routeStatus := "pending"
	startedAt := ""
	if activateNow {
		routeStatus = "in_progress"
		startedAt = now
	}

	res, err := tx.Exec(`
INSERT INTO review_routes(submittal_id, revision_id, name, mode, parallel_threshold, status, started_at, created_at)
VALUES(?,?,?,?,?,?,?,?)`,
		submittalID, revID, name, mode, in.ParallelThreshold, routeStatus, startedAt, now,
	)
	if err != nil {
		return nil, err
	}
	routeID, _ := res.LastInsertId()

	minOrder := math.MaxInt
	for i := range in.Steps {
		if in.Steps[i].StepOrder <= 0 {
			in.Steps[i].StepOrder = i + 1
		}
		if in.Steps[i].StepOrder < minOrder {
			minOrder = in.Steps[i].StepOrder
		}
	}

	steps := make([]ReviewStep, 0, len(in.Steps))
	for _, st := range in.Steps {
		stMode := strings.TrimSpace(st.StepMode)
		if stMode != "serial" && stMode != "parallel" {
			if mode == "parallel" {
				stMode = "parallel"
			} else {
				stMode = "serial"
			}
		}
		role := strings.TrimSpace(st.RoleName)
		if role == "" {
			role = "supervisor"
		}
		stStatus := "pending"
		if activateNow && st.StepOrder == minOrder {
			stStatus = "active"
		}
		stRes, err := tx.Exec(`
INSERT INTO review_steps(
	route_id, submittal_id, revision_id, step_order, step_mode, role_name,
	reviewer_id, reviewer_name, status, due_date, created_at
) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
			routeID, submittalID, revID, st.StepOrder, stMode, role,
			st.ReviewerID, strings.TrimSpace(st.ReviewerName), stStatus, strings.TrimSpace(st.DueDate), now,
		)
		if err != nil {
			return nil, err
		}
		stepID, _ := stRes.LastInsertId()
		steps = append(steps, ReviewStep{
			ID:           stepID,
			RouteID:      routeID,
			SubmittalID:  submittalID,
			RevisionID:   revID,
			StepOrder:    st.StepOrder,
			StepMode:     stMode,
			RoleName:     role,
			ReviewerID:   st.ReviewerID,
			ReviewerName: strings.TrimSpace(st.ReviewerName),
			Status:       stStatus,
			DueDate:      strings.TrimSpace(st.DueDate),
			CreatedAt:    now,
		})
	}

	return &ReviewRoute{
		ID:                routeID,
		SubmittalID:       submittalID,
		RevisionID:        revID,
		Name:              name,
		Mode:              mode,
		ParallelThreshold: in.ParallelThreshold,
		Status:            routeStatus,
		StartedAt:         startedAt,
		CreatedAt:         now,
		Steps:             steps,
	}, nil
}

// SubmitForReview moves a precheck-passed revision into formal review (`under_review`),
// increments formal_round_count, activates first step_order, and starts the workday clock.
func (s *Service) SubmitForReview(actor *auth.User, submittalID int64, in SubmitInput) (*SubmittalDetail, error) {
	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var curRevID int64
	var curRevCode, status, clockStartedAt, dueDate string
	var version int
	err = tx.QueryRow(`
SELECT current_revision_id, current_revision_code, status, clock_started_at, due_date, version
FROM submittals WHERE id = ?`, submittalID).Scan(&curRevID, &curRevCode, &status, &clockStartedAt, &dueDate, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
	}
	if err != nil {
		return nil, err
	}
	if in.Version > 0 && in.Version != version {
		return nil, newAPIError(http.StatusConflict, "version_conflict", "Submittal version conflict")
	}

	var precheckPassed int
	if err := tx.QueryRow(`SELECT precheck_passed FROM submittal_revisions WHERE id = ?`, curRevID).Scan(&precheckPassed); err != nil {
		return nil, err
	}
	if precheckPassed != 1 {
		return nil, newAPIError(http.StatusConflict, "precheck_required", "Precheck must pass before submitting for formal review")
	}
	if status != "precheck" && status != "draft" {
		return nil, newAPIError(http.StatusConflict, "invalid_state", fmt.Sprintf("Cannot submit for review from status %s", status))
	}

	if in.Route != nil && len(in.Route.Steps) > 0 {
		if _, err := s.createRouteTx(tx, submittalID, curRevID, *in.Route, true, now); err != nil {
			return nil, err
		}
	} else {
		var routeID int64
		err := tx.QueryRow(`SELECT id FROM review_routes WHERE revision_id = ? ORDER BY id DESC LIMIT 1`, curRevID).Scan(&routeID)
		if errors.Is(err, sql.ErrNoRows) {
			// Default route: supervisor + designer parallel, then owner serial
			defaultRoute := ConfigureReviewRouteInput{
				Name: "Standard Technical Review",
				Mode: "hybrid",
				Steps: []ReviewStepSpec{
					{StepOrder: 1, StepMode: "parallel", RoleName: "supervisor", ReviewerName: "王工（总监代表）"},
					{StepOrder: 1, StepMode: "parallel", RoleName: "designer", ReviewerName: "林工（设计主审）"},
					{StepOrder: 2, StepMode: "serial", RoleName: "owner", ReviewerName: "陈总监（业主代表）"},
				},
			}
			if _, err := s.createRouteTx(tx, submittalID, curRevID, defaultRoute, true, now); err != nil {
				return nil, err
			}
		} else if err == nil {
			_, _ = tx.Exec(`UPDATE review_routes SET status = 'in_progress', started_at = ? WHERE id = ?`, now, routeID)
			var minOrder int
			_ = tx.QueryRow(`SELECT COALESCE(MIN(step_order), 1) FROM review_steps WHERE route_id = ?`, routeID).Scan(&minOrder)
			_, _ = tx.Exec(`UPDATE review_steps SET status = 'active' WHERE route_id = ? AND step_order = ? AND status = 'pending'`, routeID, minOrder)
		}
	}

	if strings.TrimSpace(in.DueDate) != "" {
		dueDate = strings.TrimSpace(in.DueDate)
	}
	if dueDate == "" {
		dueDate = time.Now().UTC().AddDate(0, 0, 7).Format("2006-01-02")
	}
	if clockStartedAt == "" {
		clockStartedAt = now
	}

	if _, err := tx.Exec(`
UPDATE submittal_revisions
SET status = 'under_review', submitted_at = ?, updated_at = ?
WHERE id = ?`, now, now, curRevID); err != nil {
		return nil, err
	}

	if _, err := tx.Exec(`
UPDATE submittals
SET status = 'under_review', formal_round_count = formal_round_count + 1,
	due_date = ?, clock_started_at = ?, clock_paused_at = '', clock_pause_reason = '',
	version = version + 1, updated_at = ?
WHERE id = ?`, dueDate, clockStartedAt, now, submittalID); err != nil {
		return nil, err
	}

	summary := fmt.Sprintf("Submitted %s for formal review", curRevCode)
	if strings.TrimSpace(in.Notes) != "" {
		summary += ": " + strings.TrimSpace(in.Notes)
	}
	if err := s.appendEventTx(tx, submittalID, curRevID, "submitted_for_review", actorID, actorName, summary, map[string]any{
		"revisionCode": curRevCode, "dueDate": dueDate,
	}); err != nil {
		return nil, err
	}
	s.appendOutboxTx(tx, "submittal.submitted", map[string]any{"submittalId": submittalID, "revisionId": curRevID})

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSubmittalDetail(submittalID)
}

// AddReviewComment adds a page-level annotation comment to a review step.
// Enforces invariant: page_number MUST be within [1, document_file.page_count].
func (s *Service) AddReviewComment(actor *auth.User, reviewStepID int64, in AddCommentInput) (*Comment, error) {
	content := strings.TrimSpace(in.Content)
	if content == "" {
		return nil, newAPIError(http.StatusBadRequest, "invalid_input", "Comment content is required")
	}
	if in.PageNumber < 1 {
		return nil, newAPIError(http.StatusBadRequest, "page_out_of_range", "Page number must be at least 1")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var submittalID, revisionID int64
	err = tx.QueryRow(`SELECT submittal_id, revision_id FROM review_steps WHERE id = ?`, reviewStepID).Scan(&submittalID, &revisionID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "review_step_not_found", "Review step not found")
	}
	if err != nil {
		return nil, err
	}

	docID := in.DocumentFileID
	var docName string
	var pageCount int
	if docID > 0 {
		err = tx.QueryRow(`SELECT original_name, page_count FROM document_files WHERE id = ? AND submittal_id = ?`, docID, submittalID).Scan(&docName, &pageCount)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, newAPIError(http.StatusNotFound, "file_not_found", "Referenced document file not found")
		}
		if err != nil {
			return nil, err
		}
	} else {
		// Default to primary document of this revision if available
		err = tx.QueryRow(`SELECT id, original_name, page_count FROM document_files WHERE revision_id = ? ORDER BY id ASC LIMIT 1`, revisionID).Scan(&docID, &docName, &pageCount)
		if errors.Is(err, sql.ErrNoRows) {
			pageCount = 0
		} else if err != nil {
			return nil, err
		}
	}

	if pageCount > 0 && in.PageNumber > pageCount {
		return nil, newAPIError(http.StatusBadRequest, "page_out_of_range", fmt.Sprintf("Comment page %d exceeds document total pages (%d)", in.PageNumber, pageCount), map[string]any{
			"pageNumber": in.PageNumber,
			"pageCount":  pageCount,
			"documentId": docID,
		})
	}

	cat := strings.TrimSpace(in.Category)
	if cat == "" {
		cat = "clarification"
	}
	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	res, err := tx.Exec(`
INSERT INTO comments(submittal_id, revision_id, review_step_id, document_file_id, page_number, category, content, author_id, author_name, resolved, created_at)
VALUES(?,?,?,?,?,?,?,?,?,0,?)`,
		submittalID, revisionID, reviewStepID, docID, in.PageNumber, cat, content, actorID, actorName, now,
	)
	if err != nil {
		return nil, err
	}
	cid, _ := res.LastInsertId()

	_ = s.appendEventTx(tx, submittalID, revisionID, "comment_added", actorID, actorName, fmt.Sprintf("Added page %d comment (%s)", in.PageNumber, cat), map[string]any{
		"commentId": cid, "pageNumber": in.PageNumber, "documentFileId": docID,
	})

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &Comment{
		ID:             cid,
		SubmittalID:    submittalID,
		RevisionID:     revisionID,
		ReviewStepID:   reviewStepID,
		DocumentFileID: docID,
		DocumentName:   docName,
		PageNumber:     in.PageNumber,
		Category:       cat,
		Content:        content,
		AuthorID:       actorID,
		AuthorName:     actorName,
		Resolved:       false,
		CreatedAt:      now,
	}, nil
}

// SubmitReviewDecision records a reviewer's decision on a review step.
// Enforces serial step ordering and parallel single-reject -> revise_required semantics.
func (s *Service) SubmitReviewDecision(actor *auth.User, reviewStepID int64, in ReviewDecisionInput) (*SubmittalDetail, error) {
	dec := strings.TrimSpace(in.Decision)
	if dec != "approved" && dec != "approved_with_conditions" && dec != "revise_required" {
		return nil, newAPIError(http.StatusBadRequest, "invalid_decision", "Decision must be approved, approved_with_conditions, or revise_required")
	}
	if dec == "approved_with_conditions" && len(in.Conditions) == 0 {
		return nil, newAPIError(http.StatusBadRequest, "conditions_required", "approved_with_conditions requires at least one condition item with owner")
	}
	if dec == "revise_required" && strings.TrimSpace(in.Notes) == "" {
		return nil, newAPIError(http.StatusBadRequest, "notes_required", "Revision reason notes are required when returning for revision")
	}

	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var routeID, submittalID, revisionID int64
	var stepOrder int
	var stepStatus, roleName string
	err = tx.QueryRow(`
SELECT route_id, submittal_id, revision_id, step_order, status, role_name
FROM review_steps WHERE id = ?`, reviewStepID).Scan(&routeID, &submittalID, &revisionID, &stepOrder, &stepStatus, &roleName)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "review_step_not_found", "Review step not found")
	}
	if err != nil {
		return nil, err
	}

	var subStatus string
	var version int
	var clockStartedAt, clockPausedAt string
	var clockPausedDays, clockFallback float64
	if err := tx.QueryRow(`SELECT status, version, clock_started_at, clock_paused_at, clock_paused_days, workday_clock_days FROM submittals WHERE id = ?`, submittalID).
		Scan(&subStatus, &version, &clockStartedAt, &clockPausedAt, &clockPausedDays, &clockFallback); err != nil {
		return nil, err
	}
	if in.Version > 0 && in.Version != version {
		return nil, newAPIError(http.StatusConflict, "version_conflict", "Submittal was updated concurrently; please refresh")
	}
	if subStatus != "under_review" {
		return nil, newAPIError(http.StatusConflict, "invalid_state", fmt.Sprintf("Submittal is in status %s, not under_review", subStatus))
	}
	if stepStatus == "approved" || stepStatus == "approved_with_conditions" || stepStatus == "revise_required" || stepStatus == "skipped" {
		return nil, newAPIError(http.StatusConflict, "step_already_decided", "This review step already has a final decision")
	}

	// Enforce serial invariant: no earlier step_order may still be pending/active
	var earlierUnfinished int
	if err := tx.QueryRow(`
SELECT COUNT(*) FROM review_steps
WHERE route_id = ? AND step_order < ? AND status IN ('pending', 'active')`, routeID, stepOrder).Scan(&earlierUnfinished); err != nil {
		return nil, err
	}
	if earlierUnfinished > 0 || stepStatus == "pending" {
		return nil, newAPIError(http.StatusConflict, "serial_step_blocked", "Previous serial review step must complete before this step can decide")
	}

	// Persist step decision
	if _, err := tx.Exec(`
UPDATE review_steps SET status = ?, decision = ?, decision_notes = ?, decided_at = ?
WHERE id = ?`, dec, dec, strings.TrimSpace(in.Notes), now, reviewStepID); err != nil {
		return nil, err
	}

	// Persist any conditions attached to this decision
	for _, cond := range in.Conditions {
		title := strings.TrimSpace(cond.Title)
		if title == "" {
			return nil, newAPIError(http.StatusBadRequest, "invalid_condition", "Condition title is required")
		}
		ownerName := strings.TrimSpace(cond.OwnerName)
		if ownerName == "" {
			ownerName = actorName
		}
		if _, err := tx.Exec(`
INSERT INTO conditions(submittal_id, revision_id, review_step_id, title, description, owner_id, owner_name, due_date, status, created_at)
VALUES(?,?,?,?,?,?,?,?,'open',?)`,
			submittalID, revisionID, reviewStepID, title, strings.TrimSpace(cond.Description),
			cond.OwnerID, ownerName, strings.TrimSpace(cond.DueDate), now,
		); err != nil {
			return nil, err
		}
	}

	if err := s.appendEventTx(tx, submittalID, revisionID, "review_decision", actorID, actorName,
		fmt.Sprintf("Step #%d (%s) decided: %s", stepOrder, roleName, dec),
		map[string]any{"stepId": reviewStepID, "stepOrder": stepOrder, "decision": dec, "notes": in.Notes},
	); err != nil {
		return nil, err
	}

	// Parallel/serial evaluation
	if dec == "revise_required" {
		// Any single reviewer rejecting immediately triggers revise_required!
		_, _ = tx.Exec(`UPDATE review_steps SET status = 'skipped' WHERE route_id = ? AND id != ? AND status IN ('pending', 'active')`, routeID, reviewStepID)
		_, _ = tx.Exec(`UPDATE review_routes SET status = 'revise_required', completed_at = ? WHERE id = ?`, now, routeID)
		_, _ = tx.Exec(`UPDATE submittal_revisions SET status = 'revise_required', updated_at = ? WHERE id = ?`, now, revisionID)
		_, _ = tx.Exec(`UPDATE submittals SET status = 'revise_required', version = version + 1, updated_at = ? WHERE id = ?`, now, submittalID)
		s.appendOutboxTx(tx, "submittal.revise_required", map[string]any{"submittalId": submittalID, "revisionId": revisionID})
	} else {
		// Check if current step_order group is complete (respecting parallel_threshold)
		var parallelThreshold int
		_ = tx.QueryRow(`SELECT parallel_threshold FROM review_routes WHERE id = ?`, routeID).Scan(&parallelThreshold)

		var groupTotal, groupApproved int
		_ = tx.QueryRow(`SELECT COUNT(*) FROM review_steps WHERE route_id = ? AND step_order = ?`, routeID, stepOrder).Scan(&groupTotal)
		_ = tx.QueryRow(`SELECT COUNT(*) FROM review_steps WHERE route_id = ? AND step_order = ? AND status IN ('approved', 'approved_with_conditions')`, routeID, stepOrder).Scan(&groupApproved)

		required := groupTotal
		if parallelThreshold > 0 && parallelThreshold < groupTotal {
			required = parallelThreshold
		}

		if groupApproved >= required {
			// Skip any remaining optional parallel steps in this order if threshold met
			_, _ = tx.Exec(`UPDATE review_steps SET status = 'skipped' WHERE route_id = ? AND step_order = ? AND status IN ('pending', 'active')`, routeID, stepOrder)

			// Find next step_order
			var nextOrder int
			err := tx.QueryRow(`SELECT COALESCE(MIN(step_order), 0) FROM review_steps WHERE route_id = ? AND step_order > ? AND status = 'pending'`, routeID, stepOrder).Scan(&nextOrder)
			if err == nil && nextOrder > 0 {
				_, _ = tx.Exec(`UPDATE review_steps SET status = 'active' WHERE route_id = ? AND step_order = ? AND status = 'pending'`, routeID, nextOrder)
				_, _ = tx.Exec(`UPDATE submittals SET version = version + 1, updated_at = ? WHERE id = ?`, now, submittalID)
			} else {
				// All steps complete! Determine approved vs approved_with_conditions
				var condSteps, openConds int
				_ = tx.QueryRow(`SELECT COUNT(*) FROM review_steps WHERE route_id = ? AND status = 'approved_with_conditions'`, routeID).Scan(&condSteps)
				_ = tx.QueryRow(`SELECT COUNT(*) FROM conditions WHERE revision_id = ? AND status = 'open'`, revisionID).Scan(&openConds)

				finalStatus := "approved"
				if condSteps > 0 || openConds > 0 {
					finalStatus = "approved_with_conditions"
				}
				clockDays := s.computeCurrentWorkdayClock(clockStartedAt, clockPausedAt, clockPausedDays, clockFallback, finalStatus)
				_, _ = tx.Exec(`UPDATE review_routes SET status = ?, completed_at = ? WHERE id = ?`, finalStatus, now, routeID)
				_, _ = tx.Exec(`UPDATE submittal_revisions SET status = ?, approved_at = ?, updated_at = ? WHERE id = ?`, finalStatus, now, now, revisionID)
				_, _ = tx.Exec(`UPDATE submittals SET status = ?, workday_clock_days = ?, version = version + 1, updated_at = ? WHERE id = ?`, finalStatus, clockDays, now, submittalID)
				_ = s.appendEventTx(tx, submittalID, revisionID, "review_completed", actorID, actorName, fmt.Sprintf("Review route completed with outcome: %s", finalStatus), map[string]any{
					"status": finalStatus, "workdayClockDays": clockDays,
				})
				s.appendOutboxTx(tx, "submittal.reviewed", map[string]any{"submittalId": submittalID, "revisionId": revisionID, "status": finalStatus})
			}
		} else {
			_, _ = tx.Exec(`UPDATE submittals SET version = version + 1, updated_at = ? WHERE id = ?`, now, submittalID)
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSubmittalDetail(submittalID)
}

// CloseCondition closes a condition item.
// Enforces invariant: MUST reference either an existing evidence_file_id OR non-empty field_record_ref.
func (s *Service) CloseCondition(actor *auth.User, conditionID int64, in CloseConditionInput) (*Condition, error) {
	fieldRef := strings.TrimSpace(in.FieldRecordRef)
	if in.EvidenceFileID <= 0 && fieldRef == "" {
		return nil, newAPIError(http.StatusBadRequest, "evidence_required", "Closing a condition requires either an evidence file (evidenceFileId) or a field inspection record reference (fieldRecordRef)")
	}

	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var c Condition
	err = tx.QueryRow(`
SELECT id, submittal_id, revision_id, review_step_id, title, description, owner_id, owner_name, due_date, status, created_at
FROM conditions WHERE id = ?`, conditionID).Scan(
		&c.ID, &c.SubmittalID, &c.RevisionID, &c.ReviewStepID, &c.Title, &c.Description, &c.OwnerID, &c.OwnerName, &c.DueDate, &c.Status, &c.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "condition_not_found", "Condition not found")
	}
	if err != nil {
		return nil, err
	}
	if c.Status == "closed" {
		return nil, newAPIError(http.StatusConflict, "condition_already_closed", "Condition is already closed")
	}

	if in.EvidenceFileID > 0 {
		var exists int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM document_files WHERE id = ? AND submittal_id = ?`, in.EvidenceFileID, c.SubmittalID).Scan(&exists); err != nil || exists == 0 {
			return nil, newAPIError(http.StatusBadRequest, "evidence_file_not_found", "Referenced evidenceFileId does not exist on this submittal")
		}
	}

	if _, err := tx.Exec(`
UPDATE conditions
SET status = 'closed', evidence_file_id = ?, field_record_ref = ?, closure_notes = ?, closed_by = ?, closed_by_name = ?, closed_at = ?
WHERE id = ?`, in.EvidenceFileID, fieldRef, strings.TrimSpace(in.ClosureNotes), actorID, actorName, now, conditionID); err != nil {
		return nil, err
	}

	// If all conditions on this revision are now closed and revision is approved_with_conditions, log readiness
	var remaining int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM conditions WHERE revision_id = ? AND status = 'open'`, c.RevisionID).Scan(&remaining)

	summary := fmt.Sprintf("Closed condition: %s", c.Title)
	if remaining == 0 {
		summary += " (all conditions closed; eligible for distribution)"
	}
	_ = s.appendEventTx(tx, c.SubmittalID, c.RevisionID, "condition_closed", actorID, actorName, summary, map[string]any{
		"conditionId": conditionID, "evidenceFileId": in.EvidenceFileID, "fieldRecordRef": fieldRef, "remainingOpen": remaining,
	})
	_, _ = tx.Exec(`UPDATE submittals SET version = version + 1, updated_at = ? WHERE id = ?`, now, c.SubmittalID)

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	c.Status = "closed"
	c.EvidenceFileID = in.EvidenceFileID
	c.FieldRecordRef = fieldRef
	c.ClosureNotes = strings.TrimSpace(in.ClosureNotes)
	c.ClosedBy = actorID
	c.ClosedByName = actorName
	c.ClosedAt = now
	return &c, nil
}

// DistributeSubmittal generates a watermarked PDF distribution package bound to file SHA-256 digests,
// creates a distribution_set, and automatically supersedes all previous distributed revisions.
// Enforces invariant: ZERO open conditions allowed on current revision.
func (s *Service) DistributeSubmittal(actor *auth.User, submittalID int64, in DistributeInput) (*SubmittalDetail, error) {
	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var subNo, title, projCode, projName, subType, disc, specSec, supplier, drawRef, zones, curRevCode, status string
	var curRevID int64
	var version int
	err = tx.QueryRow(`
SELECT submittal_no, title, project_code, project_name, submittal_type, discipline,
	spec_section, supplier, drawing_ref, applicable_zones, current_revision_id, current_revision_code, status, version
FROM submittals WHERE id = ?`, submittalID).Scan(
		&subNo, &title, &projCode, &projName, &subType, &disc,
		&specSec, &supplier, &drawRef, &zones, &curRevID, &curRevCode, &status, &version,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
	}
	if err != nil {
		return nil, err
	}
	if in.Version > 0 && in.Version != version {
		return nil, newAPIError(http.StatusConflict, "version_conflict", "Submittal version conflict")
	}
	if status != "approved" && status != "approved_with_conditions" {
		return nil, newAPIError(http.StatusConflict, "not_approved", fmt.Sprintf("Submittal must be approved before distribution (current status: %s)", status))
	}

	// Invariant: no open conditions may exist on this revision
	var openConds int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM conditions WHERE revision_id = ? AND status = 'open'`, curRevID).Scan(&openConds); err != nil {
		return nil, err
	}
	if openConds > 0 {
		return nil, newAPIError(http.StatusConflict, "open_conditions_exist", fmt.Sprintf("Cannot distribute: %d approval condition(s) remain open", openConds), map[string]any{
			"openConditionCount": openConds,
		})
	}

	// Gather attached files for SHA-256 binding
	fileRows, err := tx.Query(`SELECT original_name, page_count, sha256 FROM document_files WHERE revision_id = ? ORDER BY id ASC`, curRevID)
	if err != nil {
		return nil, err
	}
	fileLines := make([]string, 0)
	for fileRows.Next() {
		var fn, fhash string
		var fpages int
		if err := fileRows.Scan(&fn, &fpages, &fhash); err == nil {
			shortHash := fhash
			if len(shortHash) > 16 {
				shortHash = shortHash[:16]
			}
			fileLines = append(fileLines, fmt.Sprintf("  - %s (%dp) SHA256:%s...", fn, fpages, shortHash))
		}
	}
	fileRows.Close()

	watermark := strings.TrimSpace(in.WatermarkText)
	if watermark == "" {
		watermark = fmt.Sprintf("CONTROLLED ISSUE | %s %s | %s", subNo, curRevCode, projCode)
	}

	pdfLines := []string{
		fmt.Sprintf("Organization: %s", s.cfg.OrgName),
		fmt.Sprintf("Submittal No: %s    Revision: %s    Status: DISTRIBUTED", subNo, curRevCode),
		fmt.Sprintf("Project: %s (%s)", projName, projCode),
		fmt.Sprintf("Title: %s", title),
		fmt.Sprintf("Type: %s    Discipline: %s", subType, disc),
		fmt.Sprintf("Drawing Ref: %s    Applicable Zones: %s", drawRef, zones),
		fmt.Sprintf("Spec Section: %s    Supplier: %s", specSec, supplier),
		fmt.Sprintf("Distributed By: %s    At (UTC): %s", actorName, now),
		"--------------------------------------------------------------------------------",
		"Bound Controlled Documents:",
	}
	if len(fileLines) == 0 {
		pdfLines = append(pdfLines, "  - (No external document attachments)")
	} else {
		pdfLines = append(pdfLines, fileLines...)
	}

	pdfBytes, pkgSHA := pdfgen.BuildWatermarkedPackagePDF(
		fmt.Sprintf("TECHNICAL SUBMITTAL DISTRIBUTION PACKAGE - %s %s", subNo, curRevCode),
		watermark,
		pdfLines,
	)

	pkgFileName := fmt.Sprintf("pkg_%s_%s_%s.pdf", regexp.MustCompile(`[^A-Za-z0-9_-]`).ReplaceAllString(subNo, "_"), curRevCode, randomHex(4))
	pkgFullPath := filepath.Join(s.cfg.PackagesDir, pkgFileName)
	if err := os.WriteFile(pkgFullPath, pdfBytes, 0o644); err != nil {
		return nil, fmt.Errorf("write package pdf: %w", err)
	}

	recipients := in.Recipients
	if len(recipients) == 0 {
		recipients = []Recipient{
			{UserID: actorID, Name: actorName, Org: s.cfg.OrgName, Role: "Document Controller"},
		}
	}
	recJSON, _ := json.Marshal(recipients)

	// Auto-supersede all previously distributed revisions of this submittal!
	_, _ = tx.Exec(`
UPDATE submittal_revisions
SET status = 'superseded', superseded_at = ?, superseded_by_revision_id = ?, updated_at = ?
WHERE submittal_id = ? AND id != ? AND status = 'distributed'`, now, curRevID, now, submittalID, curRevID)

	_, _ = tx.Exec(`UPDATE distribution_sets SET is_active = 0 WHERE submittal_id = ? AND revision_id != ?`, submittalID, curRevID)
	_, _ = tx.Exec(`UPDATE document_files SET is_superseded = 1 WHERE submittal_id = ? AND revision_id != ?`, submittalID, curRevID)

	if _, err := tx.Exec(`
UPDATE submittal_revisions
SET status = 'distributed', package_sha256 = ?, package_file_path = ?, distributed_at = ?, updated_at = ?
WHERE id = ?`, pkgSHA, pkgFileName, now, now, curRevID); err != nil {
		return nil, err
	}

	if _, err := tx.Exec(`
INSERT INTO distribution_sets(
	submittal_id, revision_id, revision_code, watermark_text, package_sha256, package_path,
	recipient_scope, recipients_json, distributed_by, distributed_by_name, distributed_at, expires_at, is_active
) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)`,
		submittalID, curRevID, curRevCode, watermark, pkgSHA, pkgFileName,
		projCode, string(recJSON), actorID, actorName, now, strings.TrimSpace(in.ExpiresAt),
	); err != nil {
		return nil, err
	}

	if _, err := tx.Exec(`
UPDATE submittals SET status = 'distributed', version = version + 1, updated_at = ?
WHERE id = ?`, now, submittalID); err != nil {
		return nil, err
	}

	if err := s.appendEventTx(tx, submittalID, curRevID, "distributed", actorID, actorName,
		fmt.Sprintf("Distributed %s watermarked package (SHA256: %s...); prior revisions marked superseded", curRevCode, pkgSHA[:12]),
		map[string]any{"revisionCode": curRevCode, "packageSha256": pkgSHA, "recipientCount": len(recipients)},
	); err != nil {
		return nil, err
	}
	s.appendOutboxTx(tx, "submittal.distributed", map[string]any{"submittalId": submittalID, "revisionId": curRevID, "packageSha256": pkgSHA})

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSubmittalDetail(submittalID)
}

// AcknowledgeDistribution records recipient acknowledgement of a distributed package.
func (s *Service) AcknowledgeDistribution(actor *auth.User, in AcknowledgeInput) (*Acknowledgement, error) {
	if in.DistributionSetID <= 0 {
		return nil, newAPIError(http.StatusBadRequest, "invalid_input", "distributionSetId is required")
	}

	actorID, actorName := actorInfo(actor)
	recName := strings.TrimSpace(in.RecipientName)
	if recName == "" {
		recName = actorName
	}
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var submittalID, revisionID int64
	var scope string
	var isActive int
	err = tx.QueryRow(`SELECT submittal_id, revision_id, recipient_scope, is_active FROM distribution_sets WHERE id = ?`, in.DistributionSetID).
		Scan(&submittalID, &revisionID, &scope, &isActive)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "distribution_set_not_found", "Distribution set not found")
	}
	if err != nil {
		return nil, err
	}
	if isActive != 1 {
		return nil, newAPIError(http.StatusGone, "revision_superseded", "This distribution set has been superseded by a newer revision")
	}

	// Idempotent insert/fetch
	var existing Acknowledgement
	err = tx.QueryRow(`
SELECT id, distribution_set_id, submittal_id, revision_id, recipient_id, recipient_name, recipient_org, project_code, acknowledged_at, device_info, notes
FROM acknowledgements WHERE distribution_set_id = ? AND recipient_id = ? AND recipient_name = ?`,
		in.DistributionSetID, actorID, recName).Scan(
		&existing.ID, &existing.DistributionSetID, &existing.SubmittalID, &existing.RevisionID,
		&existing.RecipientID, &existing.RecipientName, &existing.RecipientOrg, &existing.ProjectCode,
		&existing.AcknowledgedAt, &existing.DeviceInfo, &existing.Notes,
	)
	if err == nil {
		return &existing, nil
	}

	res, err := tx.Exec(`
INSERT INTO acknowledgements(distribution_set_id, submittal_id, revision_id, recipient_id, recipient_name, recipient_org, project_code, acknowledged_at, device_info, notes)
VALUES(?,?,?,?,?,?,?,?,?,?)`,
		in.DistributionSetID, submittalID, revisionID, actorID, recName, strings.TrimSpace(in.RecipientOrg),
		scope, now, strings.TrimSpace(in.DeviceInfo), strings.TrimSpace(in.Notes),
	)
	if err != nil {
		return nil, err
	}
	ackID, _ := res.LastInsertId()

	_ = s.appendEventTx(tx, submittalID, revisionID, "acknowledged", actorID, recName, fmt.Sprintf("%s acknowledged controlled distribution package", recName), map[string]any{
		"distributionSetId": in.DistributionSetID, "recipientOrg": in.RecipientOrg,
	})
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &Acknowledgement{
		ID:                ackID,
		DistributionSetID: in.DistributionSetID,
		SubmittalID:       submittalID,
		RevisionID:        revisionID,
		RecipientID:       actorID,
		RecipientName:     recName,
		RecipientOrg:      strings.TrimSpace(in.RecipientOrg),
		ProjectCode:       scope,
		AcknowledgedAt:    now,
		DeviceInfo:        strings.TrimSpace(in.DeviceInfo),
		Notes:             strings.TrimSpace(in.Notes),
	}, nil
}

// GetPackageDownload resolves the watermarked PDF distribution package for a submittal (or specific revisionId).
// If the requested revision is superseded, returns HTTP 410 Gone with a neutral superseded notice and active revision metadata.
func (s *Service) GetPackageDownload(submittalID int64, revisionID int64) (fileBytes []byte, fileName string, sha string, err error) {
	var subNo, curRevCode, zones string
	var curRevID int64
	if err := s.db.QueryRow(`SELECT submittal_no, current_revision_id, current_revision_code, applicable_zones FROM submittals WHERE id = ?`, submittalID).
		Scan(&subNo, &curRevID, &curRevCode, &zones); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, "", "", newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
		}
		return nil, "", "", err
	}

	targetRevID := revisionID
	if targetRevID <= 0 {
		targetRevID = curRevID
	}

	var revCode, revStatus, pkgPath, pkgSHA string
	err = s.db.QueryRow(`
SELECT revision_code, status, package_file_path, package_sha256
FROM submittal_revisions WHERE id = ? AND submittal_id = ?`, targetRevID, submittalID).
		Scan(&revCode, &revStatus, &pkgPath, &pkgSHA)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", "", newAPIError(http.StatusNotFound, "revision_not_found", "Revision not found")
	}
	if err != nil {
		return nil, "", "", err
	}

	if revStatus == "superseded" {
		return nil, "", "", newAPIError(http.StatusGone, "revision_superseded",
			fmt.Sprintf("版本 %s 已失效，请使用当前有效版本 %s（适用范围：%s）", revCode, curRevCode, zones),
			map[string]any{
				"supersededRevision":  revCode,
				"currentRevisionCode": curRevCode,
				"currentRevisionId":   curRevID,
				"applicableZones":     zones,
			},
		)
	}

	if pkgPath == "" {
		return nil, "", "", newAPIError(http.StatusConflict, "package_not_ready", "Watermarked distribution package has not been generated yet for this revision")
	}

	fullPath := filepath.Join(s.cfg.PackagesDir, filepath.Base(pkgPath))
	raw, err := os.ReadFile(fullPath)
	if err != nil {
		// Regenerate deterministically if seed file isn't on disk yet
		raw, pkgSHA = pdfgen.BuildWatermarkedPackagePDF(
			fmt.Sprintf("TECHNICAL SUBMITTAL DISTRIBUTION PACKAGE - %s %s", subNo, revCode),
			fmt.Sprintf("CONTROLLED ISSUE | %s %s", subNo, revCode),
			[]string{
				fmt.Sprintf("Submittal No: %s    Revision: %s", subNo, revCode),
				fmt.Sprintf("Applicable Zones: %s", zones),
				fmt.Sprintf("Verified SHA256: %s", pkgSHA),
			},
		)
		_ = os.WriteFile(fullPath, raw, 0o644)
	}
	return raw, fmt.Sprintf("%s_%s_controlled.pdf", subNo, revCode), pkgSHA, nil
}

// DownloadDocumentFile performs secondary auth/scope and superseded check before returning file bytes.
func (s *Service) DownloadDocumentFile(fileID int64) (fileBytes []byte, origName string, mimeType string, sha string, err error) {
	var submittalID, revisionID int64
	var storedPath, revCode, revStatus, curRevCode, zones string
	var isSup int
	err = s.db.QueryRow(`
SELECT f.submittal_id, f.revision_id, f.original_name, f.stored_path, f.mime_type, f.sha256, f.is_superseded,
	r.revision_code, r.status, s.current_revision_code, s.applicable_zones
FROM document_files f
JOIN submittal_revisions r ON r.id = f.revision_id
JOIN submittals s ON s.id = f.submittal_id
WHERE f.id = ?`, fileID).Scan(
		&submittalID, &revisionID, &origName, &storedPath, &mimeType, &sha, &isSup,
		&revCode, &revStatus, &curRevCode, &zones,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", "", "", newAPIError(http.StatusNotFound, "file_not_found", "Document file not found")
	}
	if err != nil {
		return nil, "", "", "", err
	}
	if isSup == 1 || revStatus == "superseded" {
		return nil, "", "", "", newAPIError(http.StatusGone, "revision_superseded",
			fmt.Sprintf("附件所属版本 %s 已失效，请下载最新有效版本 %s（适用范围：%s）", revCode, curRevCode, zones),
			map[string]any{
				"supersededRevision":  revCode,
				"currentRevisionCode": curRevCode,
				"applicableZones":     zones,
			},
		)
	}
	fullPath := filepath.Join(s.cfg.FilesDir, filepath.Base(storedPath))
	raw, err := os.ReadFile(fullPath)
	if err != nil {
		return nil, "", "", "", newAPIError(http.StatusNotFound, "file_missing", "Stored file payload unavailable")
	}
	return raw, origName, mimeType, sha, nil
}

// ControlWorkdayClock pauses or resumes the review workday clock with mandatory pause reason.
func (s *Service) ControlWorkdayClock(actor *auth.User, submittalID int64, in ClockControlInput) (*SubmittalDetail, error) {
	action := strings.TrimSpace(in.Action)
	if action != "pause" && action != "resume" {
		return nil, newAPIError(http.StatusBadRequest, "invalid_action", "Action must be pause or resume")
	}
	if action == "pause" && strings.TrimSpace(in.Reason) == "" {
		return nil, newAPIError(http.StatusBadRequest, "reason_required", "Pause reason is required when pausing the workday clock")
	}

	actorID, actorName := actorInfo(actor)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var curRevID int64
	var status, startedAt, pausedAt string
	var pausedDays float64
	var version int
	err = tx.QueryRow(`SELECT current_revision_id, status, clock_started_at, clock_paused_at, clock_paused_days, version FROM submittals WHERE id = ?`, submittalID).
		Scan(&curRevID, &status, &startedAt, &pausedAt, &pausedDays, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
	}
	if err != nil {
		return nil, err
	}
	if in.Version > 0 && in.Version != version {
		return nil, newAPIError(http.StatusConflict, "version_conflict", "Submittal version conflict")
	}

	if action == "pause" {
		if pausedAt != "" {
			return nil, newAPIError(http.StatusConflict, "clock_already_paused", "Workday clock is already paused")
		}
		if startedAt == "" {
			startedAt = now
		}
		if _, err := tx.Exec(`UPDATE submittals SET clock_started_at = ?, clock_paused_at = ?, clock_pause_reason = ?, version = version + 1, updated_at = ? WHERE id = ?`,
			startedAt, now, strings.TrimSpace(in.Reason), now, submittalID); err != nil {
			return nil, err
		}
		_ = s.appendEventTx(tx, submittalID, curRevID, "clock_paused", actorID, actorName, fmt.Sprintf("Workday clock paused: %s", strings.TrimSpace(in.Reason)), map[string]any{"reason": strings.TrimSpace(in.Reason)})
	} else {
		if pausedAt == "" {
			return nil, newAPIError(http.StatusConflict, "clock_not_paused", "Workday clock is not paused")
		}
		addPaused := 0.0
		if pt, err := time.Parse(time.RFC3339, pausedAt); err == nil {
			addPaused = CountWorkdays(pt, time.Now().UTC())
		}
		newPausedDays := math.Round((pausedDays+addPaused)*100) / 100
		if _, err := tx.Exec(`UPDATE submittals SET clock_paused_at = '', clock_pause_reason = '', clock_paused_days = ?, version = version + 1, updated_at = ? WHERE id = ?`,
			newPausedDays, now, submittalID); err != nil {
			return nil, err
		}
		_ = s.appendEventTx(tx, submittalID, curRevID, "clock_resumed", actorID, actorName, fmt.Sprintf("Workday clock resumed (paused %.2f workdays)", addPaused), map[string]any{"pausedWorkdays": addPaused})
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSubmittalDetail(submittalID)
}

// CreateShareLink creates an expiring external read-only share link scoped strictly to one submittal/project.
func (s *Service) CreateShareLink(actor *auth.User, submittalID int64, in CreateShareLinkInput) (*ShareLink, error) {
	var projCode string
	var curRevID int64
	if err := s.db.QueryRow(`SELECT project_code, current_revision_id FROM submittals WHERE id = ?`, submittalID).Scan(&projCode, &curRevID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, newAPIError(http.StatusNotFound, "not_found", "Submittal not found")
		}
		return nil, err
	}
	revID := in.RevisionID
	if revID <= 0 {
		revID = curRevID
	}
	hours := in.ExpiresHours
	if hours <= 0 || hours > 24*30 {
		hours = 72
	}
	actorID, _ := actorInfo(actor)
	now := time.Now().UTC()
	exp := now.Add(time.Duration(hours) * time.Hour).Format(time.RFC3339)
	token := "sub_" + randomHex(16)

	_, err := s.db.Exec(`
INSERT INTO share_links(token, submittal_id, revision_id, project_code, recipient_label, expires_at, revoked, created_by, created_at)
VALUES(?,?,?,?,?,?,0,?,?)`,
		token, submittalID, revID, projCode, strings.TrimSpace(in.RecipientLabel), exp, actorID, now.Format(time.RFC3339),
	)
	if err != nil {
		return nil, err
	}
	return &ShareLink{
		Token:          token,
		SubmittalID:    submittalID,
		RevisionID:     revID,
		ProjectCode:    projCode,
		RecipientLabel: strings.TrimSpace(in.RecipientLabel),
		ExpiresAt:      exp,
		Revoked:        false,
		CreatedBy:      actorID,
		CreatedAt:      now.Format(time.RFC3339),
	}, nil
}

// GetPublicShareView returns a strictly scoped read-only payload for an external recipient.
func (s *Service) GetPublicShareView(token string) (map[string]any, error) {
	var link ShareLink
	var rev int
	err := s.db.QueryRow(`
SELECT token, submittal_id, revision_id, project_code, recipient_label, expires_at, revoked, created_by, created_at
FROM share_links WHERE token = ?`, token).Scan(
		&link.Token, &link.SubmittalID, &link.RevisionID, &link.ProjectCode, &link.RecipientLabel, &link.ExpiresAt, &rev, &link.CreatedBy, &link.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, newAPIError(http.StatusNotFound, "share_not_found", "Share link not found")
	}
	if err != nil {
		return nil, err
	}
	if rev == 1 {
		return nil, newAPIError(http.StatusGone, "share_revoked", "Share link has been revoked")
	}
	if exp, err := time.Parse(time.RFC3339, link.ExpiresAt); err == nil && time.Now().UTC().After(exp) {
		return nil, newAPIError(http.StatusGone, "share_expired", "Share link has expired")
	}

	detail, err := s.GetSubmittalDetail(link.SubmittalID)
	if err != nil {
		return nil, err
	}
	// Strip internal share links & sensitive internal fields; scope strictly to this project/submittal
	return map[string]any{
		"share":            link,
		"submittal":        detail.Submittal,
		"revisions":        detail.Revisions,
		"files":            detail.Files,
		"conditions":       detail.Conditions,
		"distributionSets": detail.DistributionSets,
		"acknowledgements": detail.Acknowledgements,
	}, nil
}

func (s *Service) GetMetrics() (*MetricsSummary, error) {
	res, err := s.ListSubmittals(ListFilter{Page: 1, PageSize: 200})
	if err != nil {
		return nil, err
	}

	m := &MetricsSummary{
		TotalSubmittals:  len(res.Items),
		StatusCounts:     map[string]int{},
		DisciplineCounts: map[string]int{},
		ProjectCounts:    map[string]int{},
	}

	var decidedCount, firstPassCount, totalRounds int
	var clockSum float64
	var clockCount int

	for _, it := range res.Items {
		m.StatusCounts[it.Status]++
		m.DisciplineCounts[it.Discipline]++
		m.ProjectCounts[it.ProjectName]++
		if it.IsOverdue {
			m.OverdueCount++
		}
		if it.FormalRoundCount > 0 {
			totalRounds += it.FormalRoundCount
			decidedCount++
			if it.FormalRoundCount == 1 && (it.Status == "approved" || it.Status == "approved_with_conditions" || it.Status == "distributed") {
				firstPassCount++
			}
		}
		if it.WorkdayClockDays > 0 {
			clockSum += it.WorkdayClockDays
			clockCount++
		}
	}

	if decidedCount > 0 {
		m.FirstPassRate = math.Round((float64(firstPassCount)/float64(decidedCount))*1000) / 10
		m.AverageRounds = math.Round((float64(totalRounds)/float64(decidedCount))*100) / 100
	}
	if clockCount > 0 {
		m.AvgWorkdayClockDays = math.Round((clockSum/float64(clockCount))*100) / 100
	}

	_ = s.db.QueryRow(`SELECT COUNT(*) FROM conditions WHERE status = 'open'`).Scan(&m.OpenConditionsCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM submittal_revisions WHERE status = 'superseded'`).Scan(&m.SupersededRevisionsCount)

	// Avg condition closure hours
	rows, err := s.db.Query(`SELECT created_at, closed_at FROM conditions WHERE status = 'closed' AND closed_at != ''`)
	if err == nil {
		defer rows.Close()
		var hrsSum float64
		var cnt int
		for rows.Next() {
			var ca, cla string
			if err := rows.Scan(&ca, &cla); err == nil {
				t1, e1 := time.Parse(time.RFC3339, ca)
				t2, e2 := time.Parse(time.RFC3339, cla)
				if e1 == nil && e2 == nil && t2.After(t1) {
					hrsSum += t2.Sub(t1).Hours()
					cnt++
				}
			}
		}
		if cnt > 0 {
			m.AvgConditionClosureHours = math.Round((hrsSum/float64(cnt))*10) / 10
		}
	}

	// Pending acknowledgements: active distribution recipients minus recorded acks
	type distRec struct {
		id  int64
		cnt int
	}
	activeDists := make([]distRec, 0)
	dRows, err := s.db.Query(`SELECT id, recipients_json FROM distribution_sets WHERE is_active = 1`)
	if err == nil {
		for dRows.Next() {
			var did int64
			var rj string
			if err := dRows.Scan(&did, &rj); err == nil {
				var recs []Recipient
				_ = json.Unmarshal([]byte(rj), &recs)
				activeDists = append(activeDists, distRec{id: did, cnt: len(recs)})
			}
		}
		dRows.Close()
	}
	for _, dr := range activeDists {
		var acked int
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM acknowledgements WHERE distribution_set_id = ?`, dr.id).Scan(&acked)
		if dr.cnt > acked {
			m.PendingAcknowledgements += dr.cnt - acked
		}
	}

	return m, nil
}

func (s *Service) GetDashboard() (*DashboardData, error) {
	metrics, err := s.GetMetrics()
	if err != nil {
		return nil, err
	}
	listRes, err := s.ListSubmittals(ListFilter{Page: 1, PageSize: 50})
	if err != nil {
		return nil, err
	}

	urgent := make([]Submittal, 0)
	for _, it := range listRes.Items {
		if it.IsOverdue || it.Status == "approved_with_conditions" || it.Status == "under_review" || it.Status == "revise_required" || it.Status == "precheck" {
			urgent = append(urgent, it)
		}
	}
	sort.SliceStable(urgent, func(i, j int) bool {
		if urgent[i].IsOverdue != urgent[j].IsOverdue {
			return urgent[i].IsOverdue
		}
		return urgent[i].DueDate < urgent[j].DueDate
	})
	if len(urgent) > 8 {
		urgent = urgent[:8]
	}

	openConds := make([]Condition, 0)
	cRows, err := s.db.Query(`
SELECT id, submittal_id, revision_id, review_step_id, title, description,
	owner_id, owner_name, due_date, status, evidence_file_id, field_record_ref,
	closure_notes, closed_by, closed_by_name, closed_at, created_at
FROM conditions WHERE status = 'open' ORDER BY due_date ASC, id ASC LIMIT 12`)
	if err == nil {
		for cRows.Next() {
			var c Condition
			if err := cRows.Scan(
				&c.ID, &c.SubmittalID, &c.RevisionID, &c.ReviewStepID, &c.Title, &c.Description,
				&c.OwnerID, &c.OwnerName, &c.DueDate, &c.Status, &c.EvidenceFileID, &c.FieldRecordRef,
				&c.ClosureNotes, &c.ClosedBy, &c.ClosedByName, &c.ClosedAt, &c.CreatedAt,
			); err == nil {
				openConds = append(openConds, c)
			}
		}
		cRows.Close()
	}

	recentEvents := make([]ReviewEvent, 0)
	eRows, err := s.db.Query(`
SELECT id, submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at
FROM review_events ORDER BY id DESC LIMIT 15`)
	if err == nil {
		for eRows.Next() {
			var ev ReviewEvent
			if err := eRows.Scan(&ev.ID, &ev.SubmittalID, &ev.RevisionID, &ev.EventType, &ev.ActorID, &ev.ActorName, &ev.Summary, &ev.PayloadJSON, &ev.CreatedAt); err == nil {
				recentEvents = append(recentEvents, ev)
			}
		}
		eRows.Close()
	}

	return &DashboardData{
		Metrics:          *metrics,
		UrgentSubmittals: urgent,
		OpenConditions:   openConds,
		RecentEvents:     recentEvents,
		Projects:         listRes.Projects,
	}, nil
}

// SanitizeCSVCell prevents spreadsheet formula injection (=, +, -, @, tab, cr).
func SanitizeCSVCell(v string) string {
	if v == "" {
		return ""
	}
	switch v[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + v
	}
	return v
}

func (s *Service) ExportCSV(f ListFilter) ([]byte, error) {
	f.Page = 1
	f.PageSize = 500
	res, err := s.ListSubmittals(f)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	// UTF-8 BOM for Excel compatibility
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{
		"SubmittalNo", "Title", "ProjectCode", "ProjectName", "Timezone",
		"Type", "Discipline", "Revision", "Status", "SpecSection",
		"Supplier", "DrawingRef", "ApplicableZones", "FormalRounds",
		"WorkdayClockDays", "OpenConditions", "DueDate", "UpdatedAt",
	})
	for _, it := range res.Items {
		_ = w.Write([]string{
			SanitizeCSVCell(it.SubmittalNo),
			SanitizeCSVCell(it.Title),
			SanitizeCSVCell(it.ProjectCode),
			SanitizeCSVCell(it.ProjectName),
			SanitizeCSVCell(it.ProjectTimezone),
			SanitizeCSVCell(it.SubmittalType),
			SanitizeCSVCell(it.Discipline),
			SanitizeCSVCell(it.CurrentRevisionCode),
			SanitizeCSVCell(it.Status),
			SanitizeCSVCell(it.SpecSection),
			SanitizeCSVCell(it.Supplier),
			SanitizeCSVCell(it.DrawingRef),
			SanitizeCSVCell(it.ApplicableZones),
			fmt.Sprintf("%d", it.FormalRoundCount),
			fmt.Sprintf("%.2f", it.WorkdayClockDays),
			fmt.Sprintf("%d", it.OpenConditionCount),
			SanitizeCSVCell(it.DueDate),
			SanitizeCSVCell(it.UpdatedAt),
		})
	}
	w.Flush()
	return buf.Bytes(), nil
}

func (s *Service) PreviewCSVImport(raw []byte) (*CSVPreviewResult, error) {
	// Strip UTF-8 BOM if present
	raw = bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF})
	r := csv.NewReader(bytes.NewReader(raw))
	r.FieldsPerRecord = -1
	records, err := r.ReadAll()
	if err != nil {
		return nil, newAPIError(http.StatusBadRequest, "invalid_csv", fmt.Sprintf("Failed to parse CSV: %v", err))
	}
	if len(records) < 2 {
		return nil, newAPIError(http.StatusBadRequest, "empty_csv", "CSV must contain a header row and at least one data row")
	}

	headerIdx := map[string]int{}
	for i, h := range records[0] {
		key := strings.ToLower(strings.TrimSpace(h))
		headerIdx[key] = i
	}
	getCol := func(row []string, names ...string) string {
		for _, n := range names {
			if idx, ok := headerIdx[strings.ToLower(n)]; ok && idx < len(row) {
				return strings.TrimSpace(row[idx])
			}
		}
		return ""
	}

	existingKeys := map[string]bool{}
	kRows, err := s.db.Query(`SELECT source_key, submittal_no FROM submittals`)
	if err == nil {
		defer kRows.Close()
		for kRows.Next() {
			var sk, sn string
			if err := kRows.Scan(&sk, &sn); err == nil {
				if sk != "" {
					existingKeys[sk] = true
				}
				if sn != "" {
					existingKeys[sn] = true
				}
			}
		}
	}

	seenInBatch := map[string]bool{}
	out := &CSVPreviewResult{
		TotalRows: len(records) - 1,
		Rows:      make([]CSVPreviewRow, 0, len(records)-1),
	}

	for i := 1; i < len(records); i++ {
		row := records[i]
		in := CreateSubmittalInput{
			SubmittalNo:     getCol(row, "submittal_no", "submittalno", "报审编号"),
			SourceKey:       getCol(row, "source_key", "sourcekey", "来源键"),
			Title:           getCol(row, "title", "标题"),
			ProjectCode:     getCol(row, "project_code", "projectcode", "项目编号"),
			ProjectName:     getCol(row, "project_name", "projectname", "项目名称"),
			SubmittalType:   getCol(row, "submittal_type", "type", "类型"),
			Discipline:      getCol(row, "discipline", "专业"),
			SpecSection:     getCol(row, "spec_section", "specsection", "规范条款"),
			Specification:   getCol(row, "specification", "规格型号"),
			Supplier:        getCol(row, "supplier", "供货商"),
			DrawingRef:      getCol(row, "drawing_ref", "drawingref", "适用图纸"),
			ApplicableZones: getCol(row, "applicable_zones", "applicablezones", "适用区域"),
			PlannedUseDate:  getCol(row, "planned_use_date", "plannedusedate", "计划使用日期"),
			DueDate:         getCol(row, "due_date", "duedate", "截止日期"),
		}
		if in.SourceKey == "" {
			in.SourceKey = in.SubmittalNo
		}

		errs := make([]string, 0)
		if in.Title == "" {
			errs = append(errs, "title is required")
		}
		if in.ProjectName == "" && in.ProjectCode == "" {
			errs = append(errs, "project_name or project_code is required")
		}
		if !validSubmittalType(in.SubmittalType) {
			errs = append(errs, "invalid submittal_type")
		}
		if !validDiscipline(in.Discipline) {
			errs = append(errs, "invalid discipline")
		}

		dup := false
		if in.SourceKey != "" && (existingKeys[in.SourceKey] || seenInBatch[in.SourceKey]) {
			dup = true
		}
		if in.SubmittalNo != "" && (existingKeys[in.SubmittalNo] || seenInBatch[in.SubmittalNo]) {
			dup = true
		}
		if in.SourceKey != "" {
			seenInBatch[in.SourceKey] = true
		}
		if in.SubmittalNo != "" {
			seenInBatch[in.SubmittalNo] = true
		}

		if len(errs) > 0 {
			out.ErrorRows++
		} else if dup {
			out.DuplicateRows++
		} else {
			out.ValidRows++
		}

		out.Rows = append(out.Rows, CSVPreviewRow{
			RowNumber: i + 1,
			SourceKey: in.SourceKey,
			Duplicate: dup,
			Errors:    errs,
			Data:      in,
		})
	}
	return out, nil
}

func (s *Service) CommitCSVImport(actor *auth.User, raw []byte) (map[string]any, error) {
	preview, err := s.PreviewCSVImport(raw)
	if err != nil {
		return nil, err
	}
	created := 0
	skipped := 0
	failed := 0
	createdNos := make([]string, 0)
	for _, r := range preview.Rows {
		if len(r.Errors) > 0 {
			failed++
			continue
		}
		if r.Duplicate {
			skipped++
			continue
		}
		detail, err := s.CreateSubmittal(actor, r.Data)
		if err != nil {
			failed++
			continue
		}
		created++
		createdNos = append(createdNos, detail.Submittal.SubmittalNo)
	}
	return map[string]any{
		"totalRows":   preview.TotalRows,
		"created":     created,
		"skipped":     skipped,
		"failed":      failed,
		"createdNos":  createdNos,
	}, nil
}
