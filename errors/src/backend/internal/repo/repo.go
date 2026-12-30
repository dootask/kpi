package repo

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync"
	"time"

	"github.com/dootask/errors/internal/model"
	"github.com/dootask/errors/internal/sourcemap"
	"github.com/google/uuid"
)

var (
	ErrNotFound         = errors.New("not found")
	ErrForbidden        = errors.New("forbidden")
	ErrConflict         = errors.New("conflict")
	ErrQuotaExceeded    = errors.New("daily quota exceeded")
	ErrOriginNotAllowed = errors.New("origin not allowed")
	ErrInvalidKey       = errors.New("invalid ingest key")
	ErrBadRequest       = errors.New("bad request")
)

type Store struct {
	db *sql.DB
	mu sync.Mutex
}

func New(db *sql.DB) *Store {
	return &Store{db: db}
}

func (s *Store) DB() *sql.DB {
	return s.db
}

func HashKey(rawKey string) string {
	h := sha256.Sum256([]byte(strings.TrimSpace(rawKey)))
	return hex.EncodeToString(h[:])
}

func GenerateIngestKey() (raw string, hash string, prefix string) {
	b := make([]byte, 20)
	_, _ = rand.Read(b)
	raw = "err_" + hex.EncodeToString(b)
	hash = HashKey(raw)
	prefix = raw[:12] + "..."
	return raw, hash, prefix
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func bucketHourUTC(t time.Time) string {
	return t.UTC().Truncate(time.Hour).Format("2006-01-02T15:00:00Z")
}

func dayUTC(t time.Time) string {
	return t.UTC().Format("2006-01-02")
}

func parseTimeOrNow(raw string) time.Time {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Now().UTC()
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02 15:04:05"} {
		if t, err := time.Parse(layout, raw); err == nil {
			return t.UTC()
		}
	}
	return time.Now().UTC()
}

// ExpireSnoozedIssues automatically restores any snoozed issues whose snoozed_until has passed
// back to their previous_status without losing any event counts.
func (s *Store) ExpireSnoozedIssues() (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := nowUTC()
	rows, err := s.db.Query(`
		SELECT id, project_id, previous_status
		FROM issues
		WHERE status = 'snoozed' AND snoozed_until <> '' AND snoozed_until <= ?
	`, now)
	if err != nil {
		return 0, err
	}
	type expired struct {
		id, projectID, prev string
	}
	var list []expired
	for rows.Next() {
		var e expired
		if err := rows.Scan(&e.id, &e.projectID, &e.prev); err == nil {
			if e.prev == "" || e.prev == "snoozed" {
				e.prev = "open"
			}
			list = append(list, e)
		}
	}
	_ = rows.Close()
	if len(list) == 0 {
		return 0, nil
	}
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()
	var count int64
	for _, e := range list {
		if _, err := tx.Exec(`
			UPDATE issues
			SET status = ?, snoozed_until = '', version = version + 1
			WHERE id = ? AND status = 'snoozed'
		`, e.prev, e.id); err != nil {
			return count, err
		}
		_, _ = tx.Exec(`
			INSERT INTO issue_actions (id, project_id, issue_id, action, prev_status, next_status, detail, actor_id, actor_name, created_at)
			VALUES (?, ?, ?, 'snooze_expired', 'snoozed', ?, 'Snooze window expired; restored previous status', 0, 'System', ?)
		`, uuid.NewString(), e.projectID, e.id, e.prev, now)
		count++
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return count, nil
}

// GetUserProjectRole returns the user's effective role in a project: maintainer | developer | auditor | "".
func (s *Store) GetUserProjectRole(user *model.User, projectID string) (string, error) {
	if user == nil {
		return "", ErrForbidden
	}
	if user.IsAdmin || user.IsSystemAdmin {
		return "maintainer", nil
	}
	var role string
	err := s.db.QueryRow(`SELECT role FROM project_members WHERE project_id = ? AND user_id = ?`, projectID, user.ID).Scan(&role)
	if errors.Is(err, sql.ErrNoRows) {
		// Workspace members default to developer read/triage access on shared workspace projects
		// unless project_members explicitly restricts; check if project has any explicit members.
		var cnt int
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM project_members WHERE project_id = ?`, projectID).Scan(&cnt)
		if cnt == 0 {
			return "developer", nil
		}
		return "", ErrForbidden
	}
	if err != nil {
		return "", err
	}
	return role, nil
}

func (s *Store) ResolveProjectID(idOrSlug string) (string, error) {
	idOrSlug = strings.TrimSpace(idOrSlug)
	if idOrSlug == "" {
		return "", ErrNotFound
	}
	var id string
	err := s.db.QueryRow(`SELECT id FROM projects WHERE id = ? OR slug = ?`, idOrSlug, idOrSlug).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	return id, err
}

func (s *Store) ListProjects(user *model.User) ([]model.Project, error) {
	_, _ = s.ExpireSnoozedIssues()
	rows, err := s.db.Query(`
		SELECT id, slug, name, description, platform, environments_json, ingest_key_prefix,
		       allowed_origins_json, daily_quota, max_event_bytes, sample_rate_per_hour,
		       sample_retention_days, hourly_retention_days, alert_spike_threshold,
		       notify_dialog_id, notify_dialog_name, department_id, owner_id, owner_name,
		       created_by, created_at, updated_at
		FROM projects
		ORDER BY created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var raw []model.Project
	for rows.Next() {
		var p model.Project
		var envJSON, origJSON string
		if err := rows.Scan(
			&p.ID, &p.Slug, &p.Name, &p.Description, &p.Platform, &envJSON, &p.IngestKeyPrefix,
			&origJSON, &p.DailyQuota, &p.MaxEventBytes, &p.SampleRatePerHour,
			&p.SampleRetentionDays, &p.HourlyRetentionDays, &p.AlertSpikeThreshold,
			&p.NotifyDialogID, &p.NotifyDialogName, &p.DepartmentID, &p.OwnerID, &p.OwnerName,
			&p.CreatedBy, &p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			_ = rows.Close()
			return nil, err
		}
		_ = json.Unmarshal([]byte(envJSON), &p.Environments)
		_ = json.Unmarshal([]byte(origJSON), &p.AllowedOrigins)
		if p.Environments == nil {
			p.Environments = []string{"production"}
		}
		if p.AllowedOrigins == nil {
			p.AllowedOrigins = []string{}
		}
		raw = append(raw, p)
	}
	_ = rows.Close()

	cutoff24 := time.Now().UTC().Add(-24 * time.Hour).Format("2006-01-02T15:00:00Z")
	out := make([]model.Project, 0, len(raw))
	for _, p := range raw {
		role, rerr := s.GetUserProjectRole(user, p.ID)
		if rerr != nil || role == "" {
			continue
		}
		p.Role = role
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM issues WHERE project_id = ? AND status IN ('open','in_progress','regressed')`, p.ID).Scan(&p.OpenIssueCount)
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM issues WHERE project_id = ? AND status = 'regressed'`, p.ID).Scan(&p.RegressedCount)
		_ = s.db.QueryRow(`SELECT COALESCE(SUM(event_count),0) FROM hourly_counts WHERE project_id = ? AND bucket_hour >= ?`, p.ID, cutoff24).Scan(&p.Events24h)
		_ = s.db.QueryRow(`SELECT version FROM releases WHERE project_id = ? ORDER BY deploy_seq DESC LIMIT 1`, p.ID).Scan(&p.LatestRelease)
		out = append(out, p)
	}
	return out, nil
}

func (s *Store) GetProject(user *model.User, idOrSlug string) (*model.Project, error) {
	pid, err := s.ResolveProjectID(idOrSlug)
	if err != nil {
		return nil, err
	}
	role, err := s.GetUserProjectRole(user, pid)
	if err != nil {
		return nil, err
	}
	var p model.Project
	var envJSON, origJSON string
	err = s.db.QueryRow(`
		SELECT id, slug, name, description, platform, environments_json, ingest_key_prefix,
		       allowed_origins_json, daily_quota, max_event_bytes, sample_rate_per_hour,
		       sample_retention_days, hourly_retention_days, alert_spike_threshold,
		       notify_dialog_id, notify_dialog_name, department_id, owner_id, owner_name,
		       created_by, created_at, updated_at
		FROM projects WHERE id = ?
	`, pid).Scan(
		&p.ID, &p.Slug, &p.Name, &p.Description, &p.Platform, &envJSON, &p.IngestKeyPrefix,
		&origJSON, &p.DailyQuota, &p.MaxEventBytes, &p.SampleRatePerHour,
		&p.SampleRetentionDays, &p.HourlyRetentionDays, &p.AlertSpikeThreshold,
		&p.NotifyDialogID, &p.NotifyDialogName, &p.DepartmentID, &p.OwnerID, &p.OwnerName,
		&p.CreatedBy, &p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(envJSON), &p.Environments)
	_ = json.Unmarshal([]byte(origJSON), &p.AllowedOrigins)
	if p.Environments == nil {
		p.Environments = []string{"production"}
	}
	if p.AllowedOrigins == nil {
		p.AllowedOrigins = []string{}
	}
	p.Role = role
	return &p, nil
}

type CreateProjectInput struct {
	Slug                string   `json:"slug"`
	Name                string   `json:"name"`
	Description         string   `json:"description"`
	Platform            string   `json:"platform"`
	Environments        []string `json:"environments"`
	AllowedOrigins      []string `json:"allowedOrigins"`
	DailyQuota          int      `json:"dailyQuota"`
	MaxEventBytes       int      `json:"maxEventBytes"`
	SampleRatePerHour   int      `json:"sampleRatePerHour"`
	SampleRetentionDays int      `json:"sampleRetentionDays"`
	HourlyRetentionDays int      `json:"hourlyRetentionDays"`
	AlertSpikeThreshold int      `json:"alertSpikeThreshold"`
	NotifyDialogID      int      `json:"notifyDialogId"`
	NotifyDialogName    string   `json:"notifyDialogName"`
	OwnerID             int64    `json:"ownerId"`
	OwnerName           string   `json:"ownerName"`
}

func (s *Store) CreateProject(user *model.User, in CreateProjectInput) (*model.Project, string, error) {
	slug := sanitizeSlug(in.Slug)
	name := strings.TrimSpace(in.Name)
	if slug == "" || name == "" {
		return nil, "", fmt.Errorf("%w: slug and name are required", ErrBadRequest)
	}
	if in.Platform == "" {
		in.Platform = "web"
	}
	if len(in.Environments) == 0 {
		in.Environments = []string{"production", "staging"}
	}
	if in.AllowedOrigins == nil {
		in.AllowedOrigins = []string{}
	}
	if in.DailyQuota <= 0 {
		in.DailyQuota = 50000
	}
	if in.MaxEventBytes <= 0 || in.MaxEventBytes > 65536 {
		in.MaxEventBytes = 65536
	}
	if in.SampleRatePerHour <= 0 {
		in.SampleRatePerHour = 10
	}
	if in.SampleRetentionDays <= 0 {
		in.SampleRetentionDays = 14
	}
	if in.HourlyRetentionDays <= 0 {
		in.HourlyRetentionDays = 90
	}
	if in.AlertSpikeThreshold <= 0 {
		in.AlertSpikeThreshold = 100
	}
	if in.OwnerID <= 0 && user != nil {
		in.OwnerID = user.ID
		in.OwnerName = user.Nickname
	}

	rawKey, keyHash, keyPrefix := GenerateIngestKey()
	id := uuid.NewString()
	now := nowUTC()
	envBytes, _ := json.Marshal(in.Environments)
	origBytes, _ := json.Marshal(in.AllowedOrigins)

	s.mu.Lock()
	defer s.mu.Unlock()
	_, err := s.db.Exec(`
		INSERT INTO projects (
			id, slug, name, description, platform, environments_json,
			ingest_key_hash, ingest_key_prefix, allowed_origins_json,
			daily_quota, max_event_bytes, sample_rate_per_hour,
			sample_retention_days, hourly_retention_days, alert_spike_threshold,
			notify_dialog_id, notify_dialog_name, owner_id, owner_name,
			created_by, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, id, slug, name, strings.TrimSpace(in.Description), in.Platform, string(envBytes),
		keyHash, keyPrefix, string(origBytes),
		in.DailyQuota, in.MaxEventBytes, in.SampleRatePerHour,
		in.SampleRetentionDays, in.HourlyRetentionDays, in.AlertSpikeThreshold,
		in.NotifyDialogID, strings.TrimSpace(in.NotifyDialogName), in.OwnerID, strings.TrimSpace(in.OwnerName),
		user.ID, now, now)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return nil, "", fmt.Errorf("%w: project slug already exists", ErrConflict)
		}
		return nil, "", err
	}
	s.recordAudit(id, "project", id, "create", user, "Created project "+slug)
	p, err := s.GetProject(user, id)
	return p, rawKey, err
}

func (s *Store) UpdateProject(user *model.User, projectID string, in CreateProjectInput) (*model.Project, error) {
	role, err := s.GetUserProjectRole(user, projectID)
	if err != nil {
		return nil, err
	}
	if role != "maintainer" {
		return nil, ErrForbidden
	}
	cur, err := s.GetProject(user, projectID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.Name) != "" {
		cur.Name = strings.TrimSpace(in.Name)
	}
	if in.Description != "" || in.Name != "" {
		cur.Description = strings.TrimSpace(in.Description)
	}
	if strings.TrimSpace(in.Platform) != "" {
		cur.Platform = strings.TrimSpace(in.Platform)
	}
	if len(in.Environments) > 0 {
		cur.Environments = in.Environments
	}
	if in.AllowedOrigins != nil {
		cur.AllowedOrigins = in.AllowedOrigins
	}
	if in.DailyQuota > 0 {
		cur.DailyQuota = in.DailyQuota
	}
	if in.MaxEventBytes > 0 && in.MaxEventBytes <= 65536 {
		cur.MaxEventBytes = in.MaxEventBytes
	}
	if in.SampleRatePerHour > 0 {
		cur.SampleRatePerHour = in.SampleRatePerHour
	}
	if in.SampleRetentionDays > 0 {
		cur.SampleRetentionDays = in.SampleRetentionDays
	}
	if in.HourlyRetentionDays > 0 {
		cur.HourlyRetentionDays = in.HourlyRetentionDays
	}
	if in.AlertSpikeThreshold > 0 {
		cur.AlertSpikeThreshold = in.AlertSpikeThreshold
	}
	if in.NotifyDialogID >= 0 {
		cur.NotifyDialogID = in.NotifyDialogID
		if in.NotifyDialogID == 0 {
			cur.NotifyDialogName = ""
		} else if strings.TrimSpace(in.NotifyDialogName) != "" {
			cur.NotifyDialogName = strings.TrimSpace(in.NotifyDialogName)
		}
	}
	if in.OwnerID > 0 {
		cur.OwnerID = in.OwnerID
		cur.OwnerName = strings.TrimSpace(in.OwnerName)
	}

	envBytes, _ := json.Marshal(cur.Environments)
	origBytes, _ := json.Marshal(cur.AllowedOrigins)

	s.mu.Lock()
	defer s.mu.Unlock()
	_, err = s.db.Exec(`
		UPDATE projects
		SET name=?, description=?, platform=?, environments_json=?, allowed_origins_json=?,
		    daily_quota=?, max_event_bytes=?, sample_rate_per_hour=?,
		    sample_retention_days=?, hourly_retention_days=?, alert_spike_threshold=?,
		    notify_dialog_id=?, notify_dialog_name=?, owner_id=?, owner_name=?, updated_at=?
		WHERE id=?
	`, cur.Name, cur.Description, cur.Platform, string(envBytes), string(origBytes),
		cur.DailyQuota, cur.MaxEventBytes, cur.SampleRatePerHour,
		cur.SampleRetentionDays, cur.HourlyRetentionDays, cur.AlertSpikeThreshold,
		cur.NotifyDialogID, cur.NotifyDialogName, cur.OwnerID, cur.OwnerName, nowUTC(), projectID)
	if err != nil {
		return nil, err
	}
	s.recordAudit(projectID, "project", projectID, "update", user, "Updated project configuration")
	return s.GetProject(user, projectID)
}

func (s *Store) RotateIngestKey(user *model.User, projectID string) (string, string, error) {
	role, err := s.GetUserProjectRole(user, projectID)
	if err != nil {
		return "", "", err
	}
	if role != "maintainer" {
		return "", "", ErrForbidden
	}
	rawKey, hash, prefix := GenerateIngestKey()
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := s.db.Exec(`UPDATE projects SET ingest_key_hash=?, ingest_key_prefix=?, updated_at=? WHERE id=?`, hash, prefix, nowUTC(), projectID); err != nil {
		return "", "", err
	}
	s.recordAudit(projectID, "project", projectID, "rotate_key", user, "Rotated project ingest key ("+prefix+")")
	return rawKey, prefix, nil
}

// GetDashboard computes global or project-scoped KPI summary and recent hourly trend.
func (s *Store) GetDashboard(user *model.User, projectFilter string) (*model.DashboardSummary, error) {
	_, _ = s.ExpireSnoozedIssues()
	projects, err := s.ListProjects(user)
	if err != nil {
		return nil, err
	}
	allowedIDs := make([]string, 0, len(projects))
	projectNames := make(map[string]string, len(projects))
	for _, p := range projects {
		projectNames[p.ID] = p.Name
		if projectFilter == "" || p.ID == projectFilter || p.Slug == projectFilter {
			allowedIDs = append(allowedIDs, p.ID)
		}
	}

	summary := &model.DashboardSummary{
		TotalProjects: len(projects),
		Projects:      projects,
		RecentTrend:   []model.HourlyBucket{},
		TopIssues:     []model.Issue{},
	}
	if len(allowedIDs) == 0 {
		return summary, nil
	}

	inClause, args := sqlInClause(allowedIDs)
	rows, err := s.db.Query(`SELECT status, COUNT(1), COALESCE(SUM(event_count),0), COALESCE(SUM(sample_count),0) FROM issues WHERE project_id IN (`+inClause+`) GROUP BY status`, args...)
	if err == nil {
		for rows.Next() {
			var st string
			var cnt int
			var ev, smp int64
			if rows.Scan(&st, &cnt, &ev, &smp) == nil {
				summary.TotalEventsAll += ev
				summary.SamplesStored += smp
				switch st {
				case "open":
					summary.OpenIssues = cnt
				case "in_progress":
					summary.InProgressCount = cnt
				case "regressed":
					summary.RegressedIssues = cnt
				case "snoozed":
					summary.SnoozedIssues = cnt
				case "resolved":
					summary.ResolvedIssues = cnt
				}
			}
		}
		_ = rows.Close()
	}

	// Recompute actual samples stored from event_samples
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM event_samples WHERE project_id IN (`+inClause+`)`, args...).Scan(&summary.SamplesStored)

	cutoff24 := time.Now().UTC().Add(-24 * time.Hour).Format("2006-01-02T15:00:00Z")
	qArgs := append(append([]any{}, args...), cutoff24)
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(event_count),0) FROM hourly_counts WHERE project_id IN (`+inClause+`) AND bucket_hour >= ?`, qArgs...).Scan(&summary.Events24h)

	today := dayUTC(time.Now().UTC())
	dayArgs := append(append([]any{}, args...), today)
	_ = s.db.QueryRow(`
		SELECT COALESCE(SUM(accepted_count),0), COALESCE(SUM(sampled_count),0),
		       COALESCE(SUM(deduped_count),0), COALESCE(SUM(rejected_count),0)
		FROM ingest_daily_stats
		WHERE project_id IN (`+inClause+`) AND day_utc = ?
	`, dayArgs...).Scan(&summary.TodayAccepted, &summary.TodaySampled, &summary.TodayDeduped, &summary.TodayRejected)

	// Last 48h trend
	cutoff48 := time.Now().UTC().Add(-48 * time.Hour).Format("2006-01-02T15:00:00Z")
	tArgs := append(append([]any{}, args...), cutoff48)
	tRows, err := s.db.Query(`
		SELECT bucket_hour, SUM(event_count)
		FROM hourly_counts
		WHERE project_id IN (`+inClause+`) AND bucket_hour >= ?
		GROUP BY bucket_hour
		ORDER BY bucket_hour ASC
	`, tArgs...)
	if err == nil {
		for tRows.Next() {
			var b model.HourlyBucket
			if tRows.Scan(&b.BucketHour, &b.EventCount) == nil {
				summary.RecentTrend = append(summary.RecentTrend, b)
			}
		}
		_ = tRows.Close()
	}

	issues, _, err := s.ListIssues(user, IssueFilter{
		ProjectID: projectFilter,
		Sort:      "events",
		Limit:     8,
	})
	if err == nil {
		summary.TopIssues = issues
	}
	return summary, nil
}

type IssueFilter struct {
	ProjectID   string
	Environment string
	Status      string
	Priority    string
	Release     string
	AssigneeID  int64
	Query       string
	Sort        string // last_seen | events | priority
	Limit       int
	Offset      int
}

func (s *Store) ListIssues(user *model.User, f IssueFilter) ([]model.Issue, int, error) {
	_, _ = s.ExpireSnoozedIssues()
	projects, err := s.ListProjects(user)
	if err != nil {
		return nil, 0, err
	}
	allowed := make([]string, 0, len(projects))
	projMap := make(map[string]string, len(projects))
	for _, p := range projects {
		projMap[p.ID] = p.Name
		if f.ProjectID == "" || p.ID == f.ProjectID || p.Slug == f.ProjectID {
			allowed = append(allowed, p.ID)
		}
	}
	if len(allowed) == 0 {
		return []model.Issue{}, 0, nil
	}

	inClause, args := sqlInClause(allowed)
	where := []string{"project_id IN (" + inClause + ")"}

	if f.Environment != "" && f.Environment != "all" {
		where = append(where, "environment = ?")
		args = append(args, f.Environment)
	}
	if f.Status != "" && f.Status != "all" {
		if f.Status == "unresolved" {
			where = append(where, "status IN ('open','in_progress','regressed')")
		} else {
			where = append(where, "status = ?")
			args = append(args, f.Status)
		}
	}
	if f.Priority != "" && f.Priority != "all" {
		where = append(where, "priority = ?")
		args = append(args, f.Priority)
	}
	if f.Release != "" && f.Release != "all" {
		where = append(where, "(last_release = ? OR first_release = ? OR fixed_version = ? OR id IN (SELECT issue_id FROM hourly_counts WHERE release_version = ?))")
		args = append(args, f.Release, f.Release, f.Release, f.Release)
	}
	if f.AssigneeID > 0 {
		where = append(where, "assignee_id = ?")
		args = append(args, f.AssigneeID)
	}
	if q := strings.TrimSpace(f.Query); q != "" {
		like := "%" + strings.ToLower(q) + "%"
		where = append(where, "(LOWER(title) LIKE ? OR LOWER(short_code) LIKE ? OR LOWER(error_type) LIKE ? OR LOWER(error_code) LIKE ? OR LOWER(culprit) LIKE ?)")
		args = append(args, like, like, like, like, like)
	}

	whereSQL := strings.Join(where, " AND ")
	var total int
	if err := s.db.QueryRow(`SELECT COUNT(1) FROM issues WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	orderBy := "last_seen_at DESC"
	switch f.Sort {
	case "events":
		orderBy = "event_count DESC, last_seen_at DESC"
	case "priority":
		orderBy = "CASE priority WHEN 'p0' THEN 0 WHEN 'p1' THEN 1 WHEN 'p2' THEN 2 ELSE 3 END ASC, last_seen_at DESC"
	case "first_seen":
		orderBy = "first_seen_at DESC"
	}

	limit := f.Limit
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	offset := f.Offset
	if offset < 0 {
		offset = 0
	}

	qArgs := append(append([]any{}, args...), limit, offset)
	rows, err := s.db.Query(`
		SELECT id, project_id, short_code, fingerprint, error_type, error_code, title, culprit,
		       status, previous_status, snoozed_until, priority, environment,
		       assignee_id, assignee_name, fixed_release_id, fixed_deploy_seq, fixed_version,
		       event_count, sample_count, affected_users, first_seen_at, last_seen_at,
		       first_release, last_release, has_unversioned_events, version
		FROM issues
		WHERE `+whereSQL+`
		ORDER BY `+orderBy+`
		LIMIT ? OFFSET ?
	`, qArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]model.Issue, 0)
	for rows.Next() {
		var is model.Issue
		var hasUnv int
		if err := rows.Scan(
			&is.ID, &is.ProjectID, &is.ShortCode, &is.Fingerprint, &is.ErrorType, &is.ErrorCode,
			&is.Title, &is.Culprit, &is.Status, &is.PreviousStatus, &is.SnoozedUntil,
			&is.Priority, &is.Environment, &is.AssigneeID, &is.AssigneeName,
			&is.FixedReleaseID, &is.FixedDeploySeq, &is.FixedVersion,
			&is.EventCount, &is.SampleCount, &is.AffectedUsers, &is.FirstSeenAt, &is.LastSeenAt,
			&is.FirstRelease, &is.LastRelease, &hasUnv, &is.Version,
		); err != nil {
			_ = rows.Close()
			return nil, 0, err
		}
		is.HasUnversionedEvents = hasUnv != 0
		is.ProjectName = projMap[is.ProjectID]
		out = append(out, is)
	}
	_ = rows.Close()

	cutoff24 := time.Now().UTC().Add(-24 * time.Hour).Format("2006-01-02T15:00:00Z")
	for i := range out {
		_ = s.db.QueryRow(`SELECT COALESCE(SUM(event_count),0) FROM hourly_counts WHERE issue_id = ? AND bucket_hour >= ?`, out[i].ID, cutoff24).Scan(&out[i].Events24h)
	}
	return out, total, nil
}

type IssueDetail struct {
	Issue            model.Issue              `json:"issue"`
	Samples          []model.EventSample      `json:"samples"`
	ReleaseBreakdown []model.ReleaseBreakdown `json:"releaseBreakdown"`
	HourlyTrend      []model.HourlyBucket     `json:"hourlyTrend"`
	Actions          []model.IssueAction      `json:"actions"`
}

func (s *Store) GetIssue(user *model.User, issueID string) (*model.Issue, error) {
	_, _ = s.ExpireSnoozedIssues()
	var is model.Issue
	var hasUnv int
	err := s.db.QueryRow(`
		SELECT id, project_id, short_code, fingerprint, error_type, error_code, title, culprit,
		       status, previous_status, snoozed_until, priority, environment,
		       assignee_id, assignee_name, fixed_release_id, fixed_deploy_seq, fixed_version,
		       event_count, sample_count, affected_users, first_seen_at, last_seen_at,
		       first_release, last_release, has_unversioned_events, version
		FROM issues
		WHERE id = ? OR short_code = ?
	`, issueID, issueID).Scan(
		&is.ID, &is.ProjectID, &is.ShortCode, &is.Fingerprint, &is.ErrorType, &is.ErrorCode,
		&is.Title, &is.Culprit, &is.Status, &is.PreviousStatus, &is.SnoozedUntil,
		&is.Priority, &is.Environment, &is.AssigneeID, &is.AssigneeName,
		&is.FixedReleaseID, &is.FixedDeploySeq, &is.FixedVersion,
		&is.EventCount, &is.SampleCount, &is.AffectedUsers, &is.FirstSeenAt, &is.LastSeenAt,
		&is.FirstRelease, &is.LastRelease, &hasUnv, &is.Version,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if _, err := s.GetUserProjectRole(user, is.ProjectID); err != nil {
		return nil, err
	}
	is.HasUnversionedEvents = hasUnv != 0
	_ = s.db.QueryRow(`SELECT name FROM projects WHERE id = ?`, is.ProjectID).Scan(&is.ProjectName)

	// Load merged fingerprints from fingerprint_map
	fpRows, err := s.db.Query(`SELECT fingerprint FROM fingerprint_map WHERE issue_id = ? ORDER BY created_at ASC`, is.ID)
	if err == nil {
		for fpRows.Next() {
			var fp string
			if fpRows.Scan(&fp) == nil {
				is.MergedFingerprints = append(is.MergedFingerprints, fp)
			}
		}
		_ = fpRows.Close()
	}
	return &is, nil
}

func (s *Store) GetIssueDetail(user *model.User, issueID string, sampleLimit int) (*IssueDetail, error) {
	is, err := s.GetIssue(user, issueID)
	if err != nil {
		return nil, err
	}
	if sampleLimit <= 0 || sampleLimit > 50 {
		sampleLimit = 20
	}
	samples, err := s.ListIssueSamples(user, is.ID, sampleLimit)
	if err != nil {
		return nil, err
	}
	trend, err := s.GetIssueTrend(user, is.ID, 168)
	if err != nil {
		return nil, err
	}
	breakdown := s.GetIssueReleaseBreakdown(is.ID)
	actions := s.ListIssueActions(is.ID, 30)

	return &IssueDetail{
		Issue:            *is,
		Samples:          samples,
		ReleaseBreakdown: breakdown,
		HourlyTrend:      trend,
		Actions:          actions,
	}, nil
}

func (s *Store) ListIssueSamples(user *model.User, issueID string, limit int) ([]model.EventSample, error) {
	is, err := s.GetIssue(user, issueID)
	if err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := s.db.Query(`
		SELECT id, project_id, issue_id, event_id, environment, release_version, deploy_seq,
		       artifact_id, error_type, error_code, message, frames_json, user_hash,
		       safe_tags_json, safe_context_json, raw_redacted_json, sourcemap_applied,
		       occurred_at, ingested_at
		FROM event_samples
		WHERE issue_id = ?
		ORDER BY occurred_at DESC
		LIMIT ?
	`, is.ID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.EventSample, 0)
	for rows.Next() {
		var smp model.EventSample
		var framesJSON, tagsJSON, ctxJSON string
		var smApplied int
		if err := rows.Scan(
			&smp.ID, &smp.ProjectID, &smp.IssueID, &smp.EventID, &smp.Environment,
			&smp.ReleaseVersion, &smp.DeploySeq, &smp.ArtifactID, &smp.ErrorType,
			&smp.ErrorCode, &smp.Message, &framesJSON, &smp.UserHash,
			&tagsJSON, &ctxJSON, &smp.RawRedactedJSON, &smApplied,
			&smp.OccurredAt, &smp.IngestedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(framesJSON), &smp.Frames)
		_ = json.Unmarshal([]byte(tagsJSON), &smp.SafeTags)
		_ = json.Unmarshal([]byte(ctxJSON), &smp.SafeContext)
		if smp.Frames == nil {
			smp.Frames = []model.StackFrame{}
		}
		if smp.SafeTags == nil {
			smp.SafeTags = map[string]string{}
		}
		smp.SourceMapApplied = smApplied != 0
		out = append(out, smp)
	}
	_ = rows.Close()
	// On-demand offline SourceMap resolution after closing rows cursor
	for i := range out {
		if !out[i].SourceMapApplied && out[i].ReleaseVersion != "" && len(out[i].Frames) > 0 {
			if resolved, ok := s.applySourceMapsOffline(out[i].ProjectID, out[i].ReleaseVersion, out[i].Frames); ok {
				out[i].Frames = resolved
				out[i].SourceMapApplied = true
			}
		}
	}
	return out, nil
}

func (s *Store) GetIssueTrend(user *model.User, issueID string, hours int) ([]model.HourlyBucket, error) {
	is, err := s.GetIssue(user, issueID)
	if err != nil {
		return nil, err
	}
	if hours <= 0 || hours > 2160 {
		hours = 168
	}
	cutoff := time.Now().UTC().Add(-time.Duration(hours) * time.Hour).Format("2006-01-02T15:00:00Z")
	rows, err := s.db.Query(`
		SELECT bucket_hour, SUM(event_count)
		FROM hourly_counts
		WHERE issue_id = ? AND bucket_hour >= ?
		GROUP BY bucket_hour
		ORDER BY bucket_hour ASC
	`, is.ID, cutoff)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.HourlyBucket, 0)
	for rows.Next() {
		var b model.HourlyBucket
		if rows.Scan(&b.BucketHour, &b.EventCount) == nil {
			out = append(out, b)
		}
	}
	return out, nil
}

func (s *Store) GetProjectTrend(user *model.User, projectID string, env string, hours int) ([]model.HourlyBucket, error) {
	pid, err := s.ResolveProjectID(projectID)
	if err != nil {
		return nil, err
	}
	if _, err := s.GetUserProjectRole(user, pid); err != nil {
		return nil, err
	}
	if hours <= 0 || hours > 2160 {
		hours = 168
	}
	cutoff := time.Now().UTC().Add(-time.Duration(hours) * time.Hour).Format("2006-01-02T15:00:00Z")
	var rows *sql.Rows
	if env != "" && env != "all" {
		rows, err = s.db.Query(`
			SELECT bucket_hour, SUM(event_count)
			FROM hourly_counts
			WHERE project_id = ? AND environment = ? AND bucket_hour >= ?
			GROUP BY bucket_hour
			ORDER BY bucket_hour ASC
		`, pid, env, cutoff)
	} else {
		rows, err = s.db.Query(`
			SELECT bucket_hour, SUM(event_count)
			FROM hourly_counts
			WHERE project_id = ? AND bucket_hour >= ?
			GROUP BY bucket_hour
			ORDER BY bucket_hour ASC
		`, pid, cutoff)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.HourlyBucket, 0)
	for rows.Next() {
		var b model.HourlyBucket
		if rows.Scan(&b.BucketHour, &b.EventCount) == nil {
			out = append(out, b)
		}
	}
	return out, nil
}

func (s *Store) GetIssueReleaseBreakdown(issueID string) []model.ReleaseBreakdown {
	rows, err := s.db.Query(`
		SELECT release_version, MAX(deploy_seq), SUM(event_count)
		FROM hourly_counts
		WHERE issue_id = ?
		GROUP BY release_version
		ORDER BY MAX(deploy_seq) DESC, release_version DESC
	`, issueID)
	if err != nil {
		return []model.ReleaseBreakdown{}
	}
	defer rows.Close()
	out := make([]model.ReleaseBreakdown, 0)
	for rows.Next() {
		var b model.ReleaseBreakdown
		if rows.Scan(&b.ReleaseVersion, &b.DeploySeq, &b.EventCount) == nil {
			if b.ReleaseVersion == "" {
				b.ReleaseVersion = "(unversioned)"
			}
			out = append(out, b)
		}
	}
	return out
}

func (s *Store) ListIssueActions(issueID string, limit int) []model.IssueAction {
	if limit <= 0 {
		limit = 30
	}
	rows, err := s.db.Query(`
		SELECT id, project_id, issue_id, action, prev_status, next_status, detail, actor_id, actor_name, created_at
		FROM issue_actions
		WHERE issue_id = ?
		ORDER BY created_at DESC
		LIMIT ?
	`, issueID, limit)
	if err != nil {
		return []model.IssueAction{}
	}
	defer rows.Close()
	out := make([]model.IssueAction, 0)
	for rows.Next() {
		var a model.IssueAction
		if rows.Scan(&a.ID, &a.ProjectID, &a.IssueID, &a.Action, &a.PrevStatus, &a.NextStatus, &a.Detail, &a.ActorID, &a.ActorName, &a.CreatedAt) == nil {
			out = append(out, a)
		}
	}
	return out
}

type UpdateIssueInput struct {
	Status              string `json:"status"`
	Priority            string `json:"priority"`
	AssigneeID          *int64 `json:"assigneeId"`
	AssigneeName        string `json:"assigneeName"`
	FixedReleaseVersion string `json:"fixedReleaseVersion"`
	SnoozeHours         int    `json:"snoozeHours"`
	SnoozedUntil        string `json:"snoozedUntil"`
	Note                string `json:"note"`
}

func (s *Store) UpdateIssue(user *model.User, issueID string, in UpdateIssueInput) (*model.Issue, error) {
	is, err := s.GetIssue(user, issueID)
	if err != nil {
		return nil, err
	}
	role, err := s.GetUserProjectRole(user, is.ProjectID)
	if err != nil || role == "auditor" {
		return nil, ErrForbidden
	}

	s.mu.Lock()
	locked := true
	defer func() {
		if locked {
			s.mu.Unlock()
		}
	}()
	prevStatus := is.Status
	nextStatus := is.Status
	prevStored := is.PreviousStatus
	snoozedUntil := is.SnoozedUntil
	fixedRelID := is.FixedReleaseID
	fixedDeploySeq := is.FixedDeploySeq
	fixedVer := is.FixedVersion
	priority := is.Priority
	assigneeID := is.AssigneeID
	assigneeName := is.AssigneeName

	actionName := "update"
	detailParts := []string{}

	if in.Status != "" && in.Status != is.Status {
		switch in.Status {
		case "open", "in_progress", "resolved", "regressed", "snoozed":
		default:
			return nil, fmt.Errorf("%w: invalid status %q", ErrBadRequest, in.Status)
		}
		// Enforce valid state machine transitions
		if !isValidTransition(is.Status, in.Status) {
			return nil, fmt.Errorf("%w: invalid transition %s -> %s", ErrConflict, is.Status, in.Status)
		}
		nextStatus = in.Status
		actionName = "status_change"

		if nextStatus == "resolved" {
			ver := strings.TrimSpace(in.FixedReleaseVersion)
			var relID string
			var seq int
			if ver != "" {
				err := s.db.QueryRow(`SELECT id, deploy_seq, version FROM releases WHERE project_id = ? AND version = ?`, is.ProjectID, ver).Scan(&relID, &seq, &ver)
				if errors.Is(err, sql.ErrNoRows) {
					// Auto-register the release with next deploy_seq
					relID, seq, err = s.ensureReleaseLocked(is.ProjectID, ver, is.Environment, user)
					if err != nil {
						return nil, err
					}
				} else if err != nil {
					return nil, err
				}
			} else {
				// Use latest release in project if available
				_ = s.db.QueryRow(`SELECT id, deploy_seq, version FROM releases WHERE project_id = ? ORDER BY deploy_seq DESC LIMIT 1`, is.ProjectID).Scan(&relID, &seq, &ver)
			}
			fixedRelID = relID
			fixedDeploySeq = seq
			fixedVer = ver
			snoozedUntil = ""
			if ver != "" {
				detailParts = append(detailParts, fmt.Sprintf("Resolved in %s (deploy_seq=%d)", ver, seq))
			} else {
				detailParts = append(detailParts, "Marked resolved")
			}
		} else if nextStatus == "snoozed" {
			prevStored = is.Status
			if in.SnoozedUntil != "" {
				snoozedUntil = parseTimeOrNow(in.SnoozedUntil).Format(time.RFC3339)
			} else {
				hrs := in.SnoozeHours
				if hrs <= 0 {
					hrs = 24
				}
				snoozedUntil = time.Now().UTC().Add(time.Duration(hrs) * time.Hour).Format(time.RFC3339)
			}
			detailParts = append(detailParts, "Snoozed until "+snoozedUntil)
		} else {
			snoozedUntil = ""
			detailParts = append(detailParts, fmt.Sprintf("Status changed %s -> %s", prevStatus, nextStatus))
		}
	}

	if in.Priority != "" && in.Priority != is.Priority {
		switch in.Priority {
		case "p0", "p1", "p2", "p3":
			priority = in.Priority
			detailParts = append(detailParts, "Priority -> "+strings.ToUpper(priority))
		default:
			return nil, fmt.Errorf("%w: invalid priority", ErrBadRequest)
		}
	}

	if in.AssigneeID != nil {
		assigneeID = *in.AssigneeID
		assigneeName = strings.TrimSpace(in.AssigneeName)
		if assigneeID <= 0 {
			assigneeID = 0
			assigneeName = ""
			detailParts = append(detailParts, "Cleared assignee")
		} else {
			if assigneeName == "" {
				assigneeName = fmt.Sprintf("User #%d", assigneeID)
			}
			detailParts = append(detailParts, "Assigned to "+assigneeName)
		}
	}

	if strings.TrimSpace(in.Note) != "" {
		detailParts = append(detailParts, strings.TrimSpace(in.Note))
	}

	_, err = s.db.Exec(`
		UPDATE issues
		SET status=?, previous_status=?, snoozed_until=?, priority=?,
		    assignee_id=?, assignee_name=?, fixed_release_id=?, fixed_deploy_seq=?, fixed_version=?,
		    version=version+1
		WHERE id=?
	`, nextStatus, prevStored, snoozedUntil, priority,
		assigneeID, assigneeName, fixedRelID, fixedDeploySeq, fixedVer, is.ID)
	if err != nil {
		return nil, err
	}

	detail := strings.Join(detailParts, "; ")
	if detail == "" {
		detail = "Updated issue"
	}
	_, _ = s.db.Exec(`
		INSERT INTO issue_actions (id, project_id, issue_id, action, prev_status, next_status, detail, actor_id, actor_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, uuid.NewString(), is.ProjectID, is.ID, actionName, prevStatus, nextStatus, detail, user.ID, user.Nickname, nowUTC())

	locked = false
	s.mu.Unlock()
	return s.GetIssue(user, is.ID)
}

func isValidTransition(from, to string) bool {
	if from == to {
		return true
	}
	switch from {
	case "open":
		return to == "in_progress" || to == "resolved" || to == "snoozed"
	case "in_progress":
		return to == "open" || to == "resolved" || to == "snoozed"
	case "resolved":
		return to == "open" || to == "in_progress" || to == "regressed"
	case "regressed":
		return to == "in_progress" || to == "resolved" || to == "snoozed" || to == "open"
	case "snoozed":
		return to == "open" || to == "in_progress" || to == "resolved" || to == "regressed"
	}
	return false
}

// MergeIssues merges sourceIssueIDs into targetIssueID while preserving fingerprint_map redirections.
func (s *Store) MergeIssues(user *model.User, targetIssueID string, sourceIssueIDs []string) (*model.Issue, error) {
	target, err := s.GetIssue(user, targetIssueID)
	if err != nil {
		return nil, err
	}
	role, err := s.GetUserProjectRole(user, target.ProjectID)
	if err != nil || role == "auditor" {
		return nil, ErrForbidden
	}
	if len(sourceIssueIDs) == 0 {
		return nil, fmt.Errorf("%w: at least one source issue is required", ErrBadRequest)
	}

	s.mu.Lock()
	locked := true
	defer func() {
		if locked {
			s.mu.Unlock()
		}
	}()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	now := nowUTC()
	mergedCodes := []string{}
	for _, srcID := range sourceIssueIDs {
		if srcID == target.ID {
			continue
		}
		var pid, shortCode, fp, title, firstSeen, lastSeen string
		var evCount int64
		err := tx.QueryRow(`SELECT project_id, short_code, fingerprint, title, first_seen_at, last_seen_at, event_count FROM issues WHERE id = ?`, srcID).
			Scan(&pid, &shortCode, &fp, &title, &firstSeen, &lastSeen, &evCount)
		if err != nil || pid != target.ProjectID {
			continue
		}
		// Redirect all fingerprints pointing to srcID (including its own) to target.ID
		_, _ = tx.Exec(`INSERT OR REPLACE INTO fingerprint_map (project_id, fingerprint, issue_id, original_issue_title, created_at) VALUES (?, ?, ?, ?, ?)`,
			pid, fp, target.ID, title, now)
		_, _ = tx.Exec(`UPDATE fingerprint_map SET issue_id = ? WHERE project_id = ? AND issue_id = ?`, target.ID, pid, srcID)

		// Move samples
		_, _ = tx.Exec(`UPDATE event_samples SET issue_id = ? WHERE issue_id = ?`, target.ID, srcID)

		// Merge hourly_counts safely
		hRows, err := tx.Query(`SELECT environment, release_version, deploy_seq, bucket_hour, event_count FROM hourly_counts WHERE issue_id = ?`, srcID)
		if err == nil {
			type hc struct {
				env, rel, hr string
				seq          int
				cnt          int64
			}
			var hList []hc
			for hRows.Next() {
				var item hc
				if hRows.Scan(&item.env, &item.rel, &item.seq, &item.hr, &item.cnt) == nil {
					hList = append(hList, item)
				}
			}
			_ = hRows.Close()
			for _, item := range hList {
				_, _ = tx.Exec(`
					INSERT INTO hourly_counts (project_id, issue_id, environment, release_version, deploy_seq, bucket_hour, event_count)
					VALUES (?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT(project_id, issue_id, environment, release_version, bucket_hour)
					DO UPDATE SET event_count = event_count + excluded.event_count
				`, pid, target.ID, item.env, item.rel, item.seq, item.hr, item.cnt)
			}
		}
		// Merge affected users
		_, _ = tx.Exec(`INSERT OR IGNORE INTO issue_affected_users (issue_id, user_hash) SELECT ?, user_hash FROM issue_affected_users WHERE issue_id = ?`, target.ID, srcID)

		// Accumulate totals on target
		if firstSeen < target.FirstSeenAt {
			target.FirstSeenAt = firstSeen
		}
		if lastSeen > target.LastSeenAt {
			target.LastSeenAt = lastSeen
		}
		target.EventCount += evCount

		// Delete merged source issue (cascades its old hourly_counts/affected_users; fingerprint_map already reassigned)
		_, _ = tx.Exec(`DELETE FROM issues WHERE id = ?`, srcID)
		mergedCodes = append(mergedCodes, shortCode)
	}

	var sampleCnt, userCnt int64
	_ = tx.QueryRow(`SELECT COUNT(1) FROM event_samples WHERE issue_id = ?`, target.ID).Scan(&sampleCnt)
	_ = tx.QueryRow(`SELECT COUNT(1) FROM issue_affected_users WHERE issue_id = ?`, target.ID).Scan(&userCnt)

	_, err = tx.Exec(`
		UPDATE issues
		SET event_count=?, sample_count=?, affected_users=?, first_seen_at=?, last_seen_at=?, version=version+1
		WHERE id=?
	`, target.EventCount, sampleCnt, userCnt, target.FirstSeenAt, target.LastSeenAt, target.ID)
	if err != nil {
		return nil, err
	}

	if len(mergedCodes) > 0 {
		_, _ = tx.Exec(`
			INSERT INTO issue_actions (id, project_id, issue_id, action, prev_status, next_status, detail, actor_id, actor_name, created_at)
			VALUES (?, ?, ?, 'merge', ?, ?, ?, ?, ?, ?)
		`, uuid.NewString(), target.ProjectID, target.ID, target.Status, target.Status,
			"Merged issues: "+strings.Join(mergedCodes, ", "), user.ID, user.Nickname, now)
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	locked = false
	s.mu.Unlock()
	return s.GetIssue(user, target.ID)
}

// SplitIssue removes a merged fingerprint from fingerprint_map so future events group separately again.
func (s *Store) SplitIssue(user *model.User, issueID string, fingerprintToSplit string) (*model.Issue, error) {
	is, err := s.GetIssue(user, issueID)
	if err != nil {
		return nil, err
	}
	role, err := s.GetUserProjectRole(user, is.ProjectID)
	if err != nil || role == "auditor" {
		return nil, ErrForbidden
	}
	fp := strings.TrimSpace(fingerprintToSplit)
	if fp == "" || fp == is.Fingerprint {
		return nil, fmt.Errorf("%w: select a merged secondary fingerprint to split", ErrBadRequest)
	}

	s.mu.Lock()
	locked := true
	defer func() {
		if locked {
			s.mu.Unlock()
		}
	}()
	res, err := s.db.Exec(`DELETE FROM fingerprint_map WHERE project_id = ? AND issue_id = ? AND fingerprint = ?`, is.ProjectID, is.ID, fp)
	if err != nil {
		return nil, err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return nil, ErrNotFound
	}
	_, _ = s.db.Exec(`
		INSERT INTO issue_actions (id, project_id, issue_id, action, prev_status, next_status, detail, actor_id, actor_name, created_at)
		VALUES (?, ?, ?, 'split', ?, ?, ?, ?, ?, ?)
	`, uuid.NewString(), is.ProjectID, is.ID, is.Status, is.Status,
		"Unmapped fingerprint "+fp+" for separate grouping", user.ID, user.Nickname, nowUTC())

	locked = false
	s.mu.Unlock()
	return s.GetIssue(user, is.ID)
}

// Releases
func (s *Store) ListReleases(user *model.User, projectID string) ([]model.Release, error) {
	pid, err := s.ResolveProjectID(projectID)
	if err != nil {
		return nil, err
	}
	if _, err := s.GetUserProjectRole(user, pid); err != nil {
		return nil, err
	}
	rows, err := s.db.Query(`
		SELECT id, project_id, version, deploy_seq, environment, artifact_id, commit_sha, notes,
		       owner_id, owner_name, deployed_at, created_at
		FROM releases
		WHERE project_id = ?
		ORDER BY deploy_seq DESC
	`, pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.Release, 0)
	for rows.Next() {
		var r model.Release
		if err := rows.Scan(
			&r.ID, &r.ProjectID, &r.Version, &r.DeploySeq, &r.Environment,
			&r.ArtifactID, &r.CommitSHA, &r.Notes, &r.OwnerID, &r.OwnerName,
			&r.DeployedAt, &r.CreatedAt,
		); err != nil {
			_ = rows.Close()
			return nil, err
		}
		out = append(out, r)
	}
	_ = rows.Close()
	for i := range out {
		r := &out[i]
		_ = s.db.QueryRow(`SELECT COALESCE(SUM(event_count),0) FROM hourly_counts WHERE project_id = ? AND release_version = ?`, pid, r.Version).Scan(&r.EventCount)
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM issues WHERE project_id = ? AND first_release = ?`, pid, r.Version).Scan(&r.NewIssueCount)
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM issues WHERE project_id = ? AND status = 'regressed' AND last_release = ?`, pid, r.Version).Scan(&r.RegressedCount)
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM issues WHERE project_id = ? AND fixed_version = ?`, pid, r.Version).Scan(&r.FixedIssueCount)
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM artifact_maps WHERE project_id = ? AND release_version = ?`, pid, r.Version).Scan(&r.SourceMapCount)
	}
	return out, nil
}

type CreateReleaseInput struct {
	ProjectID   string `json:"projectId"`
	Version     string `json:"version"`
	Environment string `json:"environment"`
	ArtifactID  string `json:"artifactId"`
	CommitSHA   string `json:"commitSha"`
	Notes       string `json:"notes"`
	OwnerID     int64  `json:"ownerId"`
	OwnerName   string `json:"ownerName"`
}

func (s *Store) CreateRelease(user *model.User, in CreateReleaseInput) (*model.Release, error) {
	pid, err := s.ResolveProjectID(in.ProjectID)
	if err != nil {
		return nil, err
	}
	role, err := s.GetUserProjectRole(user, pid)
	if err != nil || role == "auditor" {
		return nil, ErrForbidden
	}
	ver := strings.TrimSpace(in.Version)
	if ver == "" {
		return nil, fmt.Errorf("%w: version is required", ErrBadRequest)
	}
	env := strings.TrimSpace(in.Environment)
	if env == "" {
		env = "production"
	}
	ownerID := in.OwnerID
	ownerName := strings.TrimSpace(in.OwnerName)
	if ownerID <= 0 && user != nil {
		ownerID = user.ID
		ownerName = user.Nickname
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	var maxSeq int
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(deploy_seq), 0) FROM releases WHERE project_id = ?`, pid).Scan(&maxSeq)
	nextSeq := maxSeq + 1
	id := uuid.NewString()
	now := nowUTC()
	_, err = s.db.Exec(`
		INSERT INTO releases (id, project_id, version, deploy_seq, environment, artifact_id, commit_sha, notes, owner_id, owner_name, deployed_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, id, pid, ver, nextSeq, env, strings.TrimSpace(in.ArtifactID), strings.TrimSpace(in.CommitSHA), strings.TrimSpace(in.Notes), ownerID, ownerName, now, now)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return nil, fmt.Errorf("%w: release %s already exists", ErrConflict, ver)
		}
		return nil, err
	}
	s.recordAudit(pid, "release", id, "create", user, fmt.Sprintf("Created release %s (deploy_seq=%d)", ver, nextSeq))
	return &model.Release{
		ID:          id,
		ProjectID:   pid,
		Version:     ver,
		DeploySeq:   nextSeq,
		Environment: env,
		ArtifactID:  strings.TrimSpace(in.ArtifactID),
		CommitSHA:   strings.TrimSpace(in.CommitSHA),
		Notes:       strings.TrimSpace(in.Notes),
		OwnerID:     ownerID,
		OwnerName:   ownerName,
		DeployedAt:  now,
		CreatedAt:   now,
	}, nil
}

func (s *Store) ensureReleaseLocked(projectID, version, env string, actor *model.User) (string, int, error) {
	var id string
	var seq int
	err := s.db.QueryRow(`SELECT id, deploy_seq FROM releases WHERE project_id = ? AND version = ?`, projectID, version).Scan(&id, &seq)
	if err == nil {
		return id, seq, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", 0, err
	}
	var maxSeq int
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(deploy_seq), 0) FROM releases WHERE project_id = ?`, projectID).Scan(&maxSeq)
	seq = maxSeq + 1
	id = uuid.NewString()
	now := nowUTC()
	if env == "" {
		env = "production"
	}
	var ownerID int64
	ownerName := "Auto-registered"
	if actor != nil {
		ownerID = actor.ID
		ownerName = actor.Nickname
	}
	_, err = s.db.Exec(`
		INSERT INTO releases (id, project_id, version, deploy_seq, environment, owner_id, owner_name, deployed_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, id, projectID, version, seq, env, ownerID, ownerName, now, now)
	return id, seq, err
}

func (s *Store) CompareReleases(user *model.User, projectID, fromVersion, toVersion string) (*model.ReleaseCompareResult, error) {
	pid, err := s.ResolveProjectID(projectID)
	if err != nil {
		return nil, err
	}
	if _, err := s.GetUserProjectRole(user, pid); err != nil {
		return nil, err
	}
	rels, err := s.ListReleases(user, pid)
	if err != nil {
		return nil, err
	}
	var fromRel, toRel *model.Release
	for i := range rels {
		if rels[i].Version == fromVersion {
			fromRel = &rels[i]
		}
		if rels[i].Version == toVersion {
			toRel = &rels[i]
		}
	}
	if fromRel == nil && len(rels) >= 2 {
		fromRel = &rels[1]
	}
	if toRel == nil && len(rels) >= 1 {
		toRel = &rels[0]
	}
	if fromRel == nil || toRel == nil {
		return nil, fmt.Errorf("%w: need at least two releases to compare", ErrNotFound)
	}

	allIssues, _, err := s.ListIssues(user, IssueFilter{ProjectID: pid, Limit: 200})
	if err != nil {
		return nil, err
	}
	res := &model.ReleaseCompareResult{
		ProjectID:       pid,
		FromRelease:     fromRel,
		ToRelease:       toRel,
		NewIssues:       []model.Issue{},
		RegressedIssues: []model.Issue{},
		ResolvedIssues:  []model.Issue{},
		FromTotalEvents: fromRel.EventCount,
		ToTotalEvents:   toRel.EventCount,
		EventDelta:      toRel.EventCount - fromRel.EventCount,
	}
	if fromRel.EventCount > 0 {
		pct := (float64(res.EventDelta) / float64(fromRel.EventCount)) * 100.0
		res.EventDeltaPercent = &pct
	}
	for _, is := range allIssues {
		if is.FirstRelease == toRel.Version {
			res.NewIssues = append(res.NewIssues, is)
		}
		if is.Status == "regressed" && is.LastRelease == toRel.Version {
			res.RegressedIssues = append(res.RegressedIssues, is)
		}
		if is.FixedVersion == toRel.Version || (is.FixedDeploySeq > fromRel.DeploySeq && is.FixedDeploySeq <= toRel.DeploySeq) {
			res.ResolvedIssues = append(res.ResolvedIssues, is)
		}
	}
	return res, nil
}

// SourceMaps (strictly offline uploaded artifacts)
func (s *Store) ListSourceMaps(user *model.User, projectID, releaseVersion string) ([]model.ArtifactMap, error) {
	pid, err := s.ResolveProjectID(projectID)
	if err != nil {
		return nil, err
	}
	if _, err := s.GetUserProjectRole(user, pid); err != nil {
		return nil, err
	}
	var rows *sql.Rows
	if releaseVersion != "" && releaseVersion != "all" {
		rows, err = s.db.Query(`
			SELECT id, project_id, release_version, artifact_name, minified_file, size_bytes, uploaded_by, uploaded_by_name, created_at
			FROM artifact_maps
			WHERE project_id = ? AND release_version = ?
			ORDER BY created_at DESC
		`, pid, releaseVersion)
	} else {
		rows, err = s.db.Query(`
			SELECT id, project_id, release_version, artifact_name, minified_file, size_bytes, uploaded_by, uploaded_by_name, created_at
			FROM artifact_maps
			WHERE project_id = ?
			ORDER BY created_at DESC
		`, pid)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.ArtifactMap, 0)
	for rows.Next() {
		var m model.ArtifactMap
		if rows.Scan(&m.ID, &m.ProjectID, &m.ReleaseVersion, &m.ArtifactName, &m.MinifiedFile, &m.SizeBytes, &m.UploadedBy, &m.UploadedByName, &m.CreatedAt) == nil {
			out = append(out, m)
		}
	}
	return out, nil
}

type UploadSourceMapInput struct {
	ProjectID      string `json:"projectId"`
	ReleaseVersion string `json:"releaseVersion"`
	ArtifactName   string `json:"artifactName"`
	MinifiedFile   string `json:"minifiedFile"`
	SourceMapJSON  string `json:"sourceMapJson"`
}

func (s *Store) UploadSourceMap(user *model.User, in UploadSourceMapInput) (*model.ArtifactMap, error) {
	pid, err := s.ResolveProjectID(in.ProjectID)
	if err != nil {
		return nil, err
	}
	role, err := s.GetUserProjectRole(user, pid)
	if err != nil || role == "auditor" {
		return nil, ErrForbidden
	}
	relVer := strings.TrimSpace(in.ReleaseVersion)
	minFile := strings.TrimSpace(in.MinifiedFile)
	if relVer == "" || minFile == "" {
		return nil, fmt.Errorf("%w: releaseVersion and minifiedFile are required", ErrBadRequest)
	}
	// Validate offline SourceMap v3 format before storing
	rawBytes := []byte(in.SourceMapJSON)
	if _, err := sourcemap.Parse(rawBytes); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrBadRequest, err)
	}

	artName := strings.TrimSpace(in.ArtifactName)
	if artName == "" {
		artName = minFile + ".map"
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	id := uuid.NewString()
	now := nowUTC()
	_, err = s.db.Exec(`
		INSERT INTO artifact_maps (id, project_id, release_version, artifact_name, minified_file, sourcemap_json, size_bytes, uploaded_by, uploaded_by_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_id, release_version, minified_file)
		DO UPDATE SET artifact_name=excluded.artifact_name, sourcemap_json=excluded.sourcemap_json,
		              size_bytes=excluded.size_bytes, uploaded_by=excluded.uploaded_by,
		              uploaded_by_name=excluded.uploaded_by_name, created_at=excluded.created_at
	`, id, pid, relVer, artName, minFile, in.SourceMapJSON, len(rawBytes), user.ID, user.Nickname, now)
	if err != nil {
		return nil, err
	}
	s.recordAudit(pid, "sourcemap", id, "upload", user, fmt.Sprintf("Uploaded offline SourceMap for %s (%s)", relVer, minFile))
	return &model.ArtifactMap{
		ID:             id,
		ProjectID:      pid,
		ReleaseVersion: relVer,
		ArtifactName:   artName,
		MinifiedFile:   minFile,
		SizeBytes:      len(rawBytes),
		UploadedBy:     user.ID,
		UploadedByName: user.Nickname,
		CreatedAt:      now,
	}, nil
}

func (s *Store) DeleteSourceMap(user *model.User, mapID string) error {
	var pid string
	if err := s.db.QueryRow(`SELECT project_id FROM artifact_maps WHERE id = ?`, mapID).Scan(&pid); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	role, err := s.GetUserProjectRole(user, pid)
	if err != nil || role != "maintainer" {
		return ErrForbidden
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	_, err = s.db.Exec(`DELETE FROM artifact_maps WHERE id = ?`, mapID)
	if err == nil {
		s.recordAudit(pid, "sourcemap", mapID, "delete", user, "Deleted SourceMap artifact")
	}
	return err
}

func (s *Store) applySourceMapsOffline(projectID, releaseVersion string, frames []model.StackFrame) ([]model.StackFrame, bool) {
	if releaseVersion == "" || len(frames) == 0 {
		return frames, false
	}
	rows, err := s.db.Query(`SELECT minified_file, sourcemap_json FROM artifact_maps WHERE project_id = ? AND release_version = ?`, projectID, releaseVersion)
	if err != nil {
		return frames, false
	}
	type loadedMap struct {
		minifiedFile string
		consumer     *sourcemap.Consumer
	}
	var maps []loadedMap
	for rows.Next() {
		var mf, raw string
		if rows.Scan(&mf, &raw) == nil {
			if c, err := sourcemap.Parse([]byte(raw)); err == nil {
				maps = append(maps, loadedMap{minifiedFile: mf, consumer: c})
			}
		}
	}
	_ = rows.Close()
	if len(maps) == 0 {
		return frames, false
	}

	out := make([]model.StackFrame, len(frames))
	copy(out, frames)
	appliedAny := false
	for i := range out {
		f := &out[i]
		if f.Line <= 0 {
			continue
		}
		for _, m := range maps {
			if sourcemap.MatchFilename(f.Filename, m.minifiedFile) {
				if loc, ok := m.consumer.Resolve(f.Line, f.Column); ok {
					f.OriginalFilename = loc.Source
					f.OriginalLine = loc.Line
					f.OriginalColumn = loc.Column
					if loc.Name != "" {
						f.OriginalFunction = loc.Name
					}
					if loc.ContextLine != "" {
						f.OriginalContext = loc.ContextLine
					}
					f.SourceMapApplied = true
					appliedAny = true
					break
				}
			}
		}
	}
	return out, appliedAny
}

// Ignore Rules
func (s *Store) ListIgnoreRules(user *model.User, projectID string) ([]model.IgnoreRule, error) {
	pid, err := s.ResolveProjectID(projectID)
	if err != nil {
		return nil, err
	}
	if _, err := s.GetUserProjectRole(user, pid); err != nil {
		return nil, err
	}
	rows, err := s.db.Query(`
		SELECT id, project_id, name, match_field, pattern, enabled, hit_count, created_by, created_at
		FROM ignore_rules WHERE project_id = ? ORDER BY created_at DESC
	`, pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.IgnoreRule, 0)
	for rows.Next() {
		var r model.IgnoreRule
		var en int
		if rows.Scan(&r.ID, &r.ProjectID, &r.Name, &r.MatchField, &r.Pattern, &en, &r.HitCount, &r.CreatedBy, &r.CreatedAt) == nil {
			r.Enabled = en != 0
			out = append(out, r)
		}
	}
	return out, nil
}

type CreateIgnoreRuleInput struct {
	ProjectID  string `json:"projectId"`
	Name       string `json:"name"`
	MatchField string `json:"matchField"`
	Pattern    string `json:"pattern"`
	Enabled    *bool  `json:"enabled"`
}

func (s *Store) CreateIgnoreRule(user *model.User, in CreateIgnoreRuleInput) (*model.IgnoreRule, error) {
	pid, err := s.ResolveProjectID(in.ProjectID)
	if err != nil {
		return nil, err
	}
	role, err := s.GetUserProjectRole(user, pid)
	if err != nil || role == "auditor" {
		return nil, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	pattern := strings.TrimSpace(in.Pattern)
	field := strings.TrimSpace(in.MatchField)
	if name == "" || pattern == "" {
		return nil, fmt.Errorf("%w: name and pattern are required", ErrBadRequest)
	}
	switch field {
	case "error_type", "message", "culprit", "error_code":
	default:
		field = "message"
	}
	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}
	enInt := 0
	if enabled {
		enInt = 1
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	id := uuid.NewString()
	now := nowUTC()
	_, err = s.db.Exec(`
		INSERT INTO ignore_rules (id, project_id, name, match_field, pattern, enabled, hit_count, created_by, created_at)
		VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
	`, id, pid, name, field, pattern, enInt, user.ID, now)
	if err != nil {
		return nil, err
	}
	return &model.IgnoreRule{
		ID:         id,
		ProjectID:  pid,
		Name:       name,
		MatchField: field,
		Pattern:    pattern,
		Enabled:    enabled,
		CreatedBy:  user.ID,
		CreatedAt:  now,
	}, nil
}

func (s *Store) ToggleIgnoreRule(user *model.User, ruleID string, enabled bool) error {
	var pid string
	if err := s.db.QueryRow(`SELECT project_id FROM ignore_rules WHERE id = ?`, ruleID).Scan(&pid); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	role, err := s.GetUserProjectRole(user, pid)
	if err != nil || role == "auditor" {
		return ErrForbidden
	}
	enInt := 0
	if enabled {
		enInt = 1
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	_, err = s.db.Exec(`UPDATE ignore_rules SET enabled = ? WHERE id = ?`, enInt, ruleID)
	return err
}

func (s *Store) DeleteIgnoreRule(user *model.User, ruleID string) error {
	var pid string
	if err := s.db.QueryRow(`SELECT project_id FROM ignore_rules WHERE id = ?`, ruleID).Scan(&pid); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	role, err := s.GetUserProjectRole(user, pid)
	if err != nil || role == "auditor" {
		return ErrForbidden
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	_, err = s.db.Exec(`DELETE FROM ignore_rules WHERE id = ?`, ruleID)
	return err
}

// Quota & Retention
type QuotaStatus struct {
	Project            model.Project            `json:"project"`
	Today              model.IngestDailyStats   `json:"today"`
	RecentDays         []model.IngestDailyStats `json:"recentDays"`
	StoredSamples      int64                    `json:"storedSamples"`
	StoredHourlyRows   int64                    `json:"storedHourlyRows"`
	StoredDedupRows    int64                    `json:"storedDedupRows"`
	RecentCleanups     []model.RetentionRun     `json:"recentCleanups"`
}

func (s *Store) GetQuotaStatus(user *model.User, projectID string) (*QuotaStatus, error) {
	p, err := s.GetProject(user, projectID)
	if err != nil {
		return nil, err
	}
	todayStr := dayUTC(time.Now().UTC())
	today := model.IngestDailyStats{ProjectID: p.ID, DayUTC: todayStr}
	_ = s.db.QueryRow(`
		SELECT accepted_count, sampled_count, deduped_count, rejected_count, ignored_count
		FROM ingest_daily_stats WHERE project_id = ? AND day_utc = ?
	`, p.ID, todayStr).Scan(&today.AcceptedCount, &today.SampledCount, &today.DedupedCount, &today.RejectedCount, &today.IgnoredCount)

	recent := make([]model.IngestDailyStats, 0)
	rows, err := s.db.Query(`
		SELECT project_id, day_utc, accepted_count, sampled_count, deduped_count, rejected_count, ignored_count
		FROM ingest_daily_stats
		WHERE project_id = ?
		ORDER BY day_utc DESC
		LIMIT 14
	`, p.ID)
	if err == nil {
		for rows.Next() {
			var st model.IngestDailyStats
			if rows.Scan(&st.ProjectID, &st.DayUTC, &st.AcceptedCount, &st.SampledCount, &st.DedupedCount, &st.RejectedCount, &st.IgnoredCount) == nil {
				recent = append(recent, st)
			}
		}
		_ = rows.Close()
	}

	var storedSamples, storedHourly, storedDedup int64
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM event_samples WHERE project_id = ?`, p.ID).Scan(&storedSamples)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM hourly_counts WHERE project_id = ?`, p.ID).Scan(&storedHourly)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM event_dedup WHERE project_id = ?`, p.ID).Scan(&storedDedup)

	cleanups := make([]model.RetentionRun, 0)
	cRows, err := s.db.Query(`
		SELECT id, project_id, deleted_samples, deleted_hourly, deleted_dedup, samples_cutoff, hourly_cutoff, actor_id, actor_name, created_at
		FROM retention_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 10
	`, p.ID)
	if err == nil {
		for cRows.Next() {
			var rr model.RetentionRun
			if cRows.Scan(&rr.ID, &rr.ProjectID, &rr.DeletedSamples, &rr.DeletedHourly, &rr.DeletedDedup, &rr.SamplesCutoff, &rr.HourlyCutoff, &rr.ActorID, &rr.ActorName, &rr.CreatedAt) == nil {
				cleanups = append(cleanups, rr)
			}
		}
		_ = cRows.Close()
	}

	return &QuotaStatus{
		Project:          *p,
		Today:            today,
		RecentDays:       recent,
		StoredSamples:    storedSamples,
		StoredHourlyRows: storedHourly,
		StoredDedupRows:  storedDedup,
		RecentCleanups:   cleanups,
	}, nil
}

type CleanupOptions struct {
	ProjectID           string `json:"projectId"`
	PurgeAllSamples     bool   `json:"purgeAllSamples"`
	SampleRetentionDays int    `json:"sampleRetentionDays"`
	HourlyRetentionDays int    `json:"hourlyRetentionDays"`
}

// CleanupRetention deletes expired (or all, when PurgeAllSamples=true) event_samples
// while strictly preserving hourly_counts and issue event_count totals.
func (s *Store) CleanupRetention(user *model.User, opts CleanupOptions) (*model.RetentionRun, error) {
	p, err := s.GetProject(user, opts.ProjectID)
	if err != nil {
		return nil, err
	}
	if p.Role != "maintainer" {
		return nil, ErrForbidden
	}
	sampleDays := opts.SampleRetentionDays
	if sampleDays <= 0 {
		sampleDays = p.SampleRetentionDays
	}
	hourlyDays := opts.HourlyRetentionDays
	if hourlyDays <= 0 {
		hourlyDays = p.HourlyRetentionDays
	}

	now := time.Now().UTC()
	samplesCutoff := now.Add(-time.Duration(sampleDays) * 24 * time.Hour).Format(time.RFC3339)
	hourlyCutoff := now.Add(-time.Duration(hourlyDays) * 24 * time.Hour).Format("2006-01-02T15:00:00Z")
	dedupCutoff := now.Add(-7 * 24 * time.Hour).Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()

	var delSamples, delHourly, delDedup int64
	if opts.PurgeAllSamples {
		samplesCutoff = now.Format(time.RFC3339) + " (all)"
		res, err := s.db.Exec(`DELETE FROM event_samples WHERE project_id = ?`, p.ID)
		if err != nil {
			return nil, err
		}
		delSamples, _ = res.RowsAffected()
	} else {
		res, err := s.db.Exec(`DELETE FROM event_samples WHERE project_id = ? AND ingested_at < ?`, p.ID, samplesCutoff)
		if err != nil {
			return nil, err
		}
		delSamples, _ = res.RowsAffected()
	}

	// Sync issue sample_count WITHOUT touching event_count or hourly_counts
	_, _ = s.db.Exec(`
		UPDATE issues
		SET sample_count = (SELECT COUNT(1) FROM event_samples WHERE event_samples.issue_id = issues.id)
		WHERE project_id = ?
	`, p.ID)

	// Only expire hourly_counts strictly older than hourly_retention_days (default 90d)
	resH, err := s.db.Exec(`DELETE FROM hourly_counts WHERE project_id = ? AND bucket_hour < ?`, p.ID, hourlyCutoff)
	if err == nil {
		delHourly, _ = resH.RowsAffected()
	}
	resD, err := s.db.Exec(`DELETE FROM event_dedup WHERE project_id = ? AND created_at < ?`, p.ID, dedupCutoff)
	if err == nil {
		delDedup, _ = resD.RowsAffected()
	}

	run := &model.RetentionRun{
		ID:             uuid.NewString(),
		ProjectID:      p.ID,
		DeletedSamples: delSamples,
		DeletedHourly:  delHourly,
		DeletedDedup:   delDedup,
		SamplesCutoff:  samplesCutoff,
		HourlyCutoff:   hourlyCutoff,
		ActorID:        user.ID,
		ActorName:      user.Nickname,
		CreatedAt:      nowUTC(),
	}
	_, _ = s.db.Exec(`
		INSERT INTO retention_runs (id, project_id, deleted_samples, deleted_hourly, deleted_dedup, samples_cutoff, hourly_cutoff, actor_id, actor_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, run.ID, run.ProjectID, run.DeletedSamples, run.DeletedHourly, run.DeletedDedup, run.SamplesCutoff, run.HourlyCutoff, run.ActorID, run.ActorName, run.CreatedAt)

	s.recordAudit(p.ID, "retention", run.ID, "cleanup", user, fmt.Sprintf("Deleted %d samples, %d hourly rows", delSamples, delHourly))
	return run, nil
}

// ExportIssuesCSV writes formula-injection-safe UTF-8 BOM CSV of strictly redacted issues.
func (s *Store) ExportIssuesCSV(user *model.User, f IssueFilter, w io.Writer) error {
	f.Limit = 2000
	f.Offset = 0
	issues, _, err := s.ListIssues(user, f)
	if err != nil {
		return err
	}
	// UTF-8 BOM for spreadsheet compatibility
	if _, err := w.Write([]byte{0xEF, 0xBB, 0xBF}); err != nil {
		return err
	}
	cw := csv.NewWriter(w)
	header := []string{
		"ShortCode", "Project", "Status", "Priority", "Environment",
		"ErrorType", "ErrorCode", "Title", "Culprit",
		"TotalEvents", "Events24h", "StoredSamples", "AffectedUsers",
		"FirstRelease", "LastRelease", "FixedRelease", "Assignee",
		"FirstSeenUTC", "LastSeenUTC",
	}
	if err := cw.Write(header); err != nil {
		return err
	}
	for _, is := range issues {
		row := []string{
			csvSafe(is.ShortCode),
			csvSafe(is.ProjectName),
			csvSafe(is.Status),
			csvSafe(strings.ToUpper(is.Priority)),
			csvSafe(is.Environment),
			csvSafe(is.ErrorType),
			csvSafe(is.ErrorCode),
			csvSafe(is.Title),
			csvSafe(is.Culprit),
			fmt.Sprintf("%d", is.EventCount),
			fmt.Sprintf("%d", is.Events24h),
			fmt.Sprintf("%d", is.SampleCount),
			fmt.Sprintf("%d", is.AffectedUsers),
			csvSafe(is.FirstRelease),
			csvSafe(is.LastRelease),
			csvSafe(is.FixedVersion),
			csvSafe(is.AssigneeName),
			csvSafe(is.FirstSeenAt),
			csvSafe(is.LastSeenAt),
		}
		if err := cw.Write(row); err != nil {
			return err
		}
	}
	cw.Flush()
	return cw.Error()
}

func csvSafe(val string) string {
	if val == "" {
		return ""
	}
	switch val[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + val
	}
	return val
}

func (s *Store) recordAudit(projectID, entityType, entityID, action string, actor *model.User, detail string) {
	var actorID int64
	actorName := "System"
	if actor != nil {
		actorID = actor.ID
		actorName = actor.Nickname
	}
	_, _ = s.db.Exec(`
		INSERT INTO audit_events (id, project_id, entity_type, entity_id, action, actor_id, actor_name, detail, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, uuid.NewString(), projectID, entityType, entityID, action, actorID, actorName, detail, nowUTC())
}

func sanitizeSlug(raw string) string {
	raw = strings.ToLower(strings.TrimSpace(raw))
	var b strings.Builder
	for _, r := range raw {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		} else if r == ' ' {
			b.WriteByte('-')
		}
	}
	return strings.Trim(b.String(), "-_")
}

func sqlInClause(items []string) (string, []any) {
	ph := make([]string, len(items))
	args := make([]any, len(items))
	for i, v := range items {
		ph[i] = "?"
		args[i] = v
	}
	return strings.Join(ph, ","), args
}

func escapeLike(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

type UnifiedSearchMatches struct {
	Issues   []model.Issue
	Projects []model.Project
}

// SearchUnified searches accessible issues (including stack/message samples, fingerprints,
// error metadata, and owning project names) and accessible projects for the current user.
func (s *Store) SearchUnified(user *model.User, term string) (*UnifiedSearchMatches, error) {
	out := &UnifiedSearchMatches{
		Issues:   []model.Issue{},
		Projects: []model.Project{},
	}
	term = strings.TrimSpace(term)
	if term == "" {
		return out, nil
	}

	projects, err := s.ListProjects(user)
	if err != nil {
		return nil, err
	}
	if len(projects) == 0 {
		return out, nil
	}

	lower := strings.ToLower(term)
	allowed := make([]string, 0, len(projects))
	projMap := make(map[string]string, len(projects))
	for _, p := range projects {
		allowed = append(allowed, p.ID)
		projMap[p.ID] = p.Name
		if strings.Contains(strings.ToLower(p.Name), lower) ||
			strings.Contains(strings.ToLower(p.Slug), lower) ||
			strings.Contains(strings.ToLower(p.Description), lower) ||
			strings.Contains(strings.ToLower(p.Platform), lower) ||
			strings.Contains(strings.ToLower(p.OwnerName), lower) ||
			strings.Contains(strings.ToLower(p.LatestRelease), lower) {
			out.Projects = append(out.Projects, p)
		}
	}

	inClause, inArgs := sqlInClause(allowed)
	like := "%" + escapeLike(lower) + "%"
	args := append([]any{}, inArgs...)
	for i := 0; i < 19; i++ {
		args = append(args, like)
	}

	rows, err := s.db.Query(`
		SELECT i.id, i.project_id, i.short_code, i.fingerprint, i.error_type, i.error_code, i.title, i.culprit,
		       i.status, i.previous_status, i.snoozed_until, i.priority, i.environment,
		       i.assignee_id, i.assignee_name, i.fixed_release_id, i.fixed_deploy_seq, i.fixed_version,
		       i.event_count, i.sample_count, i.affected_users, i.first_seen_at, i.last_seen_at,
		       i.first_release, i.last_release, i.has_unversioned_events, i.version
		FROM issues i
		JOIN projects p ON p.id = i.project_id
		WHERE i.project_id IN (`+inClause+`)
		  AND (
		    LOWER(i.title) LIKE ? ESCAPE '\'
		    OR LOWER(i.short_code) LIKE ? ESCAPE '\'
		    OR LOWER(i.error_type) LIKE ? ESCAPE '\'
		    OR LOWER(i.error_code) LIKE ? ESCAPE '\'
		    OR LOWER(i.culprit) LIKE ? ESCAPE '\'
		    OR LOWER(i.fingerprint) LIKE ? ESCAPE '\'
		    OR LOWER(i.environment) LIKE ? ESCAPE '\'
		    OR LOWER(i.last_release) LIKE ? ESCAPE '\'
		    OR LOWER(i.first_release) LIKE ? ESCAPE '\'
		    OR LOWER(i.fixed_version) LIKE ? ESCAPE '\'
		    OR LOWER(i.assignee_name) LIKE ? ESCAPE '\'
		    OR LOWER(p.name) LIKE ? ESCAPE '\'
		    OR LOWER(p.slug) LIKE ? ESCAPE '\'
		    OR EXISTS (
		      SELECT 1 FROM fingerprint_map fm
		      WHERE fm.issue_id = i.id
		        AND (LOWER(fm.fingerprint) LIKE ? ESCAPE '\' OR LOWER(fm.original_issue_title) LIKE ? ESCAPE '\')
		    )
		    OR EXISTS (
		      SELECT 1 FROM event_samples es
		      WHERE es.issue_id = i.id
		        AND (
		          LOWER(es.message) LIKE ? ESCAPE '\'
		          OR LOWER(es.frames_json) LIKE ? ESCAPE '\'
		          OR LOWER(es.error_type) LIKE ? ESCAPE '\'
		          OR LOWER(es.error_code) LIKE ? ESCAPE '\'
		        )
		    )
		  )
		ORDER BY
		  CASE i.status
		    WHEN 'regressed' THEN 0
		    WHEN 'open' THEN 1
		    WHEN 'in_progress' THEN 2
		    WHEN 'snoozed' THEN 3
		    ELSE 4
		  END ASC,
		  i.last_seen_at DESC
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var is model.Issue
		var hasUnv int
		if err := rows.Scan(
			&is.ID, &is.ProjectID, &is.ShortCode, &is.Fingerprint, &is.ErrorType, &is.ErrorCode,
			&is.Title, &is.Culprit, &is.Status, &is.PreviousStatus, &is.SnoozedUntil,
			&is.Priority, &is.Environment, &is.AssigneeID, &is.AssigneeName,
			&is.FixedReleaseID, &is.FixedDeploySeq, &is.FixedVersion,
			&is.EventCount, &is.SampleCount, &is.AffectedUsers, &is.FirstSeenAt, &is.LastSeenAt,
			&is.FirstRelease, &is.LastRelease, &hasUnv, &is.Version,
		); err != nil {
			return nil, err
		}
		is.HasUnversionedEvents = hasUnv != 0
		is.ProjectName = projMap[is.ProjectID]
		out.Issues = append(out.Issues, is)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}
