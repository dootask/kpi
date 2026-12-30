package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/dootask/feeds/internal/config"
	"github.com/dootask/feeds/internal/model"
	"github.com/dootask/feeds/internal/parser"
	"github.com/dootask/feeds/internal/ssrf"
	"github.com/google/uuid"
)

var (
	ErrNotFound     = errors.New("not found")
	ErrForbidden    = errors.New("forbidden")
	ErrConflict     = errors.New("conflict")
	ErrInvalidInput = errors.New("invalid input")
	ErrRateLimited  = errors.New("rate limited")
)

type Service struct {
	db      *sql.DB
	cfg     *config.Config
	fetcher ssrf.Fetcher

	// Allow unit tests to control clock deterministically
	nowFn func() time.Time

	rateMu  sync.Mutex
	rateMap map[string][]time.Time
}

func New(sqlDB *sql.DB, cfg *config.Config, fetcher ssrf.Fetcher) *Service {
	if fetcher == nil {
		fetcher = ssrf.NewSafeFetcher()
	}
	return &Service{
		db:      sqlDB,
		cfg:     cfg,
		fetcher: fetcher,
		nowFn:   func() time.Time { return time.Now().UTC() },
		rateMap: make(map[string][]time.Time),
	}
}

func (s *Service) Now() time.Time {
	return s.nowFn().UTC()
}

func (s *Service) SetNowFunc(fn func() time.Time) {
	if fn != nil {
		s.nowFn = fn
	}
}

func (s *Service) SetFetcher(f ssrf.Fetcher) {
	if f != nil {
		s.fetcher = f
	}
}

func nowISO(t time.Time) string {
	return t.UTC().Format(time.RFC3339)
}

func newID(prefix string) string {
	return prefix + "_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:16]
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func sha256Hex(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func mustJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func parseInt64Slice(raw string) []int64 {
	var out []int64
	if strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &out)
	}
	if out == nil {
		out = []int64{}
	}
	return out
}

func parseStringSlice(raw string) []string {
	var out []string
	if strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &out)
	}
	if out == nil {
		out = []string{}
	}
	return out
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// CanViewChannel enforces scope isolation:
// - personal channels are visible ONLY to their owner_user_id (even admins cannot peek into private personal feeds unless owner)
// - team channels are visible to all authenticated workspace members
// - department channels are visible to members of that department, editors, and admins
func (s *Service) CanViewChannel(u *model.User, ch *model.Channel) bool {
	if u == nil || ch == nil {
		return false
	}
	if ch.Visibility == "personal" {
		return ch.OwnerUserID == u.ID
	}
	if u.IsAdmin {
		return true
	}
	if ch.Visibility == "team" || ch.DepartmentID == 0 {
		return true
	}
	if slices.Contains(ch.EditorIDs, u.ID) {
		return true
	}
	return slices.Contains(u.DepartmentIDs, ch.DepartmentID)
}

// CanManageChannel allows editing sources, rules, digests, and public approvals in a channel.
func (s *Service) CanManageChannel(u *model.User, ch *model.Channel) bool {
	if u == nil || ch == nil {
		return false
	}
	if ch.Visibility == "personal" {
		return ch.OwnerUserID == u.ID
	}
	if u.IsAdmin {
		return true
	}
	return slices.Contains(ch.EditorIDs, u.ID)
}

// CanViewSource checks strict private source isolation.
func (s *Service) CanViewSource(u *model.User, src *model.Source, ch *model.Channel) bool {
	if u == nil || src == nil {
		return false
	}
	if src.Scope == "private_personal" {
		return src.OwnerUserID == u.ID
	}
	if ch != nil {
		return s.CanViewChannel(u, ch)
	}
	return true
}

func (s *Service) writeAudit(scopeID, entityType, entityID, action string, u *model.User, before, after any, reason, source, reqID string) {
	var actorID int64
	actorName := "system"
	if u != nil {
		actorID = u.ID
		actorName = u.Nickname
	}
	beforeStr := ""
	if before != nil {
		beforeStr = mustJSON(before)
	}
	afterStr := ""
	if after != nil {
		afterStr = mustJSON(after)
	}
	if source == "" {
		source = "ui"
	}
	_, _ = s.db.Exec(
		`INSERT INTO audit_events(id, scope_id, entity_type, entity_id, action, actor_id, actor_name, before_json, after_json, reason, source, request_id, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		newID("aud"), scopeID, entityType, entityID, action, actorID, actorName, beforeStr, afterStr, reason, source, reqID, nowISO(s.Now()),
	)
}

func (s *Service) CheckRateLimit(key string, limit int, window time.Duration) bool {
	s.rateMu.Lock()
	defer s.rateMu.Unlock()
	now := s.Now()
	cutoff := now.Add(-window)
	prev := s.rateMap[key]
	kept := prev[:0]
	for _, ts := range prev {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	if len(kept) >= limit {
		s.rateMap[key] = kept
		return false
	}
	kept = append(kept, now)
	s.rateMap[key] = kept
	return true
}

// ---------- Channels ----------

func (s *Service) getChannelByID(id string) (*model.Channel, error) {
	row := s.db.QueryRow(
		`SELECT id, code, name, description, visibility, owner_user_id, department_id, department_name,
		        editor_ids_json, target_group_id, target_group_name, quiet_start, quiet_end, timezone,
		        max_pushes_per_day, is_template, status, version, created_by, created_at, updated_at
		 FROM channels WHERE id = ?`, id,
	)
	var ch model.Channel
	var editorsJSON string
	var isTpl int
	if err := row.Scan(
		&ch.ID, &ch.Code, &ch.Name, &ch.Description, &ch.Visibility, &ch.OwnerUserID, &ch.DepartmentID, &ch.DepartmentName,
		&editorsJSON, &ch.TargetGroupID, &ch.TargetGroupName, &ch.QuietStart, &ch.QuietEnd, &ch.Timezone,
		&ch.MaxPushesPerDay, &isTpl, &ch.Status, &ch.Version, &ch.CreatedBy, &ch.CreatedAt, &ch.UpdatedAt,
	); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	ch.EditorIDs = parseInt64Slice(editorsJSON)
	ch.IsTemplate = isTpl == 1
	return &ch, nil
}

func (s *Service) ListChannels(u *model.User) ([]model.Channel, error) {
	rows, err := s.db.Query(
		`SELECT id, code, name, description, visibility, owner_user_id, department_id, department_name,
		        editor_ids_json, target_group_id, target_group_name, quiet_start, quiet_end, timezone,
		        max_pushes_per_day, is_template, status, version, created_by, created_at, updated_at
		 FROM channels WHERE status != 'deleted'
		 ORDER BY CASE visibility WHEN 'team' THEN 0 WHEN 'department' THEN 1 ELSE 2 END, created_at ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.Channel, 0)
	for rows.Next() {
		var ch model.Channel
		var editorsJSON string
		var isTpl int
		if err := rows.Scan(
			&ch.ID, &ch.Code, &ch.Name, &ch.Description, &ch.Visibility, &ch.OwnerUserID, &ch.DepartmentID, &ch.DepartmentName,
			&editorsJSON, &ch.TargetGroupID, &ch.TargetGroupName, &ch.QuietStart, &ch.QuietEnd, &ch.Timezone,
			&ch.MaxPushesPerDay, &isTpl, &ch.Status, &ch.Version, &ch.CreatedBy, &ch.CreatedAt, &ch.UpdatedAt,
		); err != nil {
			return nil, err
		}
		ch.EditorIDs = parseInt64Slice(editorsJSON)
		ch.IsTemplate = isTpl == 1
		if !s.CanViewChannel(u, &ch) {
			continue
		}
		out = append(out, ch)
	}
	_ = rows.Close()

	// Populate per-channel counts after closing cursor to avoid holding the single SQLite connection
	for i := range out {
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM sources WHERE channel_id = ? AND (scope = 'public_team' OR owner_user_id = ?)`,
			out[i].ID, u.ID,
		).Scan(&out[i].SourceCount)
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM entries e
			 JOIN sources src ON src.id = e.source_id
			 LEFT JOIN read_marks rm ON rm.entry_id = e.id AND rm.user_id = ?
			 WHERE e.channel_id = ? AND (src.scope = 'public_team' OR src.owner_user_id = ?)
			   AND COALESCE(rm.is_read, 0) = 0`,
			u.ID, out[i].ID, u.ID,
		).Scan(&out[i].UnreadCount)
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM triage t
			 JOIN entries e ON e.id = t.entry_id
			 JOIN sources src ON src.id = e.source_id
			 WHERE t.channel_id = ? AND t.status = 'pending' AND (src.scope = 'public_team' OR src.owner_user_id = ?)`,
			out[i].ID, u.ID,
		).Scan(&out[i].PendingTriage)
	}
	return out, nil
}

type ChannelInput struct {
	Name            string  `json:"name"`
	Code            string  `json:"code"`
	Description     string  `json:"description"`
	Visibility      string  `json:"visibility"` // team | department | personal
	DepartmentID    int     `json:"department_id"`
	DepartmentName  string  `json:"department_name"`
	EditorIDs       []int64 `json:"editor_ids"`
	TargetGroupID   int64   `json:"target_group_id"`
	TargetGroupName string  `json:"target_group_name"`
	QuietStart      string  `json:"quiet_start"`
	QuietEnd        string  `json:"quiet_end"`
	Timezone        string  `json:"timezone"`
	MaxPushesPerDay int     `json:"max_pushes_per_day"`
}

func (s *Service) CreateChannel(u *model.User, in ChannelInput, reqID string) (*model.Channel, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, fmt.Errorf("%w: channel name is required", ErrInvalidInput)
	}
	vis := strings.TrimSpace(in.Visibility)
	if vis == "" {
		vis = "team"
	}
	if vis != "team" && vis != "department" && vis != "personal" {
		return nil, fmt.Errorf("%w: invalid visibility", ErrInvalidInput)
	}
	if vis != "personal" && !u.IsAdmin {
		return nil, fmt.Errorf("%w: only administrators can create team or department channels", ErrForbidden)
	}
	ownerID := int64(0)
	if vis == "personal" {
		ownerID = u.ID
	}
	code := strings.TrimSpace(in.Code)
	if code == "" {
		code = "CH-" + strings.ToUpper(randomHex(3))
	}
	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = "Asia/Shanghai"
	}
	if _, err := time.LoadLocation(tz); err != nil {
		return nil, fmt.Errorf("%w: invalid IANA timezone", ErrInvalidInput)
	}
	qs := strings.TrimSpace(in.QuietStart)
	if qs == "" {
		qs = "22:00"
	}
	qe := strings.TrimSpace(in.QuietEnd)
	if qe == "" {
		qe = "08:00"
	}
	maxPush := in.MaxPushesPerDay
	if maxPush <= 0 {
		maxPush = 20
	}
	editors := in.EditorIDs
	if editors == nil {
		editors = []int64{}
	}
	now := nowISO(s.Now())
	id := newID("ch")
	_, err := s.db.Exec(
		`INSERT INTO channels(id, code, name, description, visibility, owner_user_id, department_id, department_name,
		   editor_ids_json, target_group_id, target_group_name, quiet_start, quiet_end, timezone, max_pushes_per_day,
		   is_template, status, version, created_by, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'active', 1, ?, ?, ?)`,
		id, code, name, strings.TrimSpace(in.Description), vis, ownerID, in.DepartmentID, strings.TrimSpace(in.DepartmentName),
		mustJSON(editors), in.TargetGroupID, strings.TrimSpace(in.TargetGroupName), qs, qe, tz, maxPush,
		u.ID, now, now,
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return nil, fmt.Errorf("%w: channel code already exists", ErrConflict)
		}
		return nil, err
	}
	ch, err := s.getChannelByID(id)
	if err != nil {
		return nil, err
	}
	s.writeAudit(ch.ID, "channel", ch.ID, "create", u, nil, ch, "", "ui", reqID)
	return ch, nil
}

func (s *Service) UpdateChannel(u *model.User, id string, in ChannelInput, reqID string) (*model.Channel, error) {
	ch, err := s.getChannelByID(id)
	if err != nil {
		return nil, err
	}
	if !s.CanManageChannel(u, ch) {
		return nil, ErrForbidden
	}
	before := *ch
	if strings.TrimSpace(in.Name) != "" {
		ch.Name = strings.TrimSpace(in.Name)
	}
	ch.Description = strings.TrimSpace(in.Description)
	if ch.Visibility != "personal" {
		if in.DepartmentID >= 0 {
			ch.DepartmentID = in.DepartmentID
			ch.DepartmentName = strings.TrimSpace(in.DepartmentName)
		}
		if in.EditorIDs != nil {
			ch.EditorIDs = in.EditorIDs
		}
		ch.TargetGroupID = in.TargetGroupID
		ch.TargetGroupName = strings.TrimSpace(in.TargetGroupName)
	}
	if strings.TrimSpace(in.QuietStart) != "" {
		ch.QuietStart = strings.TrimSpace(in.QuietStart)
	}
	if strings.TrimSpace(in.QuietEnd) != "" {
		ch.QuietEnd = strings.TrimSpace(in.QuietEnd)
	}
	if strings.TrimSpace(in.Timezone) != "" {
		if _, err := time.LoadLocation(strings.TrimSpace(in.Timezone)); err != nil {
			return nil, fmt.Errorf("%w: invalid timezone", ErrInvalidInput)
		}
		ch.Timezone = strings.TrimSpace(in.Timezone)
	}
	if in.MaxPushesPerDay > 0 {
		ch.MaxPushesPerDay = in.MaxPushesPerDay
	}
	now := nowISO(s.Now())
	_, err = s.db.Exec(
		`UPDATE channels SET name = ?, description = ?, department_id = ?, department_name = ?,
		   editor_ids_json = ?, target_group_id = ?, target_group_name = ?, quiet_start = ?, quiet_end = ?,
		   timezone = ?, max_pushes_per_day = ?, version = version + 1, updated_at = ?
		 WHERE id = ?`,
		ch.Name, ch.Description, ch.DepartmentID, ch.DepartmentName, mustJSON(ch.EditorIDs),
		ch.TargetGroupID, ch.TargetGroupName, ch.QuietStart, ch.QuietEnd, ch.Timezone, ch.MaxPushesPerDay, now, ch.ID,
	)
	if err != nil {
		return nil, err
	}
	updated, err := s.getChannelByID(ch.ID)
	if err != nil {
		return nil, err
	}
	s.writeAudit(ch.ID, "channel", ch.ID, "update", u, before, updated, "", "ui", reqID)
	return updated, nil
}

// CloneChannel duplicates a channel and ONLY its public_team sources.
// Private personal sources are strictly excluded (PRD §19.2: "私有源不随频道复制").
func (s *Service) CloneChannel(u *model.User, sourceChannelID, newName string, reqID string) (*model.Channel, error) {
	orig, err := s.getChannelByID(sourceChannelID)
	if err != nil {
		return nil, err
	}
	if !s.CanViewChannel(u, orig) {
		return nil, ErrForbidden
	}
	if orig.Visibility != "personal" && !u.IsAdmin {
		return nil, ErrForbidden
	}
	if strings.TrimSpace(newName) == "" {
		newName = orig.Name + " (Copy)"
	}
	cloned, err := s.CreateChannel(u, ChannelInput{
		Name:            newName,
		Description:     orig.Description,
		Visibility:      orig.Visibility,
		DepartmentID:    orig.DepartmentID,
		DepartmentName:  orig.DepartmentName,
		EditorIDs:       orig.EditorIDs,
		QuietStart:      orig.QuietStart,
		QuietEnd:        orig.QuietEnd,
		Timezone:        orig.Timezone,
		MaxPushesPerDay: orig.MaxPushesPerDay,
	}, reqID)
	if err != nil {
		return nil, err
	}

	// Copy ONLY public_team sources — NEVER private_personal sources
	type srcCopy struct {
		title, feedURL, siteURL, feedType, lang, tagsJSON string
		interval                                          int
	}
	var toCopy []srcCopy
	rows, err := s.db.Query(
		`SELECT title, feed_url, site_url, feed_type, language, tags_json, poll_interval_min
		 FROM sources WHERE channel_id = ? AND scope = 'public_team'`,
		orig.ID,
	)
	if err == nil {
		for rows.Next() {
			var sc srcCopy
			if err := rows.Scan(&sc.title, &sc.feedURL, &sc.siteURL, &sc.feedType, &sc.lang, &sc.tagsJSON, &sc.interval); err == nil {
				toCopy = append(toCopy, sc)
			}
		}
		_ = rows.Close()
		now := nowISO(s.Now())
		for _, sc := range toCopy {
			_, _ = s.db.Exec(
				`INSERT OR IGNORE INTO sources(id, channel_id, scope, owner_user_id, title, feed_url, site_url, feed_type,
				   language, tags_json, poll_interval_min, status, enabled, next_fetch_at, version, created_by, created_at, updated_at)
				 VALUES(?, ?, 'public_team', 0, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, 1, ?, ?, ?)`,
				newID("src"), cloned.ID, sc.title, sc.feedURL, sc.siteURL, sc.feedType, sc.lang, sc.tagsJSON, sc.interval, now, u.ID, now, now,
			)
		}
	}
	s.writeAudit(cloned.ID, "channel", cloned.ID, "clone", u, orig.ID, cloned, "cloned public sources only", "ui", reqID)
	return cloned, nil
}

func (s *Service) DeleteChannel(u *model.User, id string, reqID string) error {
	ch, err := s.getChannelByID(id)
	if err != nil {
		return err
	}
	if !s.CanManageChannel(u, ch) {
		return ErrForbidden
	}
	if _, err := s.db.Exec(`DELETE FROM channels WHERE id = ?`, id); err != nil {
		return err
	}
	s.writeAudit(id, "channel", id, "delete", u, ch, nil, "", "ui", reqID)
	return nil
}

// ---------- Sources ----------

func (s *Service) getSourceByID(id string) (*model.Source, error) {
	row := s.db.QueryRow(
		`SELECT src.id, src.channel_id, COALESCE(c.name, ''), src.scope, src.owner_user_id, src.title, src.feed_url,
		        src.site_url, src.feed_type, src.language, src.tags_json, src.poll_interval_min, src.status, src.enabled,
		        src.etag, src.last_modified, src.consecutive_failures, src.backoff_until, src.next_fetch_at,
		        src.last_fetched_at, src.last_success_at, src.last_error, src.last_http_status, src.recovery_baseline_at,
		        src.total_entries, src.version, src.created_by, src.created_at, src.updated_at
		 FROM sources src
		 LEFT JOIN channels c ON c.id = src.channel_id
		 WHERE src.id = ?`, id,
	)
	var src model.Source
	var tagsJSON string
	var enabled int
	if err := row.Scan(
		&src.ID, &src.ChannelID, &src.ChannelName, &src.Scope, &src.OwnerUserID, &src.Title, &src.FeedURL,
		&src.SiteURL, &src.FeedType, &src.Language, &tagsJSON, &src.PollIntervalMin, &src.Status, &enabled,
		&src.ETag, &src.LastModified, &src.ConsecutiveFailures, &src.BackoffUntil, &src.NextFetchAt,
		&src.LastFetchedAt, &src.LastSuccessAt, &src.LastError, &src.LastHTTPStatus, &src.RecoveryBaselineAt,
		&src.TotalEntries, &src.Version, &src.CreatedBy, &src.CreatedAt, &src.UpdatedAt,
	); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	src.Tags = parseStringSlice(tagsJSON)
	src.Enabled = enabled == 1
	return &src, nil
}

func (s *Service) ListSources(u *model.User, channelID, statusFilter string) ([]model.Source, error) {
	channels, err := s.ListChannels(u)
	if err != nil {
		return nil, err
	}
	allowedCh := make(map[string]bool, len(channels))
	for _, c := range channels {
		allowedCh[c.ID] = true
	}

	query := `SELECT src.id, src.channel_id, COALESCE(c.name, ''), src.scope, src.owner_user_id, src.title, src.feed_url,
	                 src.site_url, src.feed_type, src.language, src.tags_json, src.poll_interval_min, src.status, src.enabled,
	                 src.etag, src.last_modified, src.consecutive_failures, src.backoff_until, src.next_fetch_at,
	                 src.last_fetched_at, src.last_success_at, src.last_error, src.last_http_status, src.recovery_baseline_at,
	                 src.total_entries, src.version, src.created_by, src.created_at, src.updated_at
	          FROM sources src
	          LEFT JOIN channels c ON c.id = src.channel_id
	          WHERE (src.scope = 'public_team' OR src.owner_user_id = ?)`
	args := []any{u.ID}
	if channelID != "" && channelID != "all" {
		query += ` AND src.channel_id = ?`
		args = append(args, channelID)
	}
	if statusFilter != "" && statusFilter != "all" {
		query += ` AND src.status = ?`
		args = append(args, statusFilter)
	}
	query += ` ORDER BY CASE src.status WHEN 'paused' THEN 0 WHEN 'backoff' THEN 1 WHEN 'active' THEN 2 ELSE 3 END, src.created_at DESC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.Source, 0)
	for rows.Next() {
		var src model.Source
		var tagsJSON string
		var enabled int
		if err := rows.Scan(
			&src.ID, &src.ChannelID, &src.ChannelName, &src.Scope, &src.OwnerUserID, &src.Title, &src.FeedURL,
			&src.SiteURL, &src.FeedType, &src.Language, &tagsJSON, &src.PollIntervalMin, &src.Status, &enabled,
			&src.ETag, &src.LastModified, &src.ConsecutiveFailures, &src.BackoffUntil, &src.NextFetchAt,
			&src.LastFetchedAt, &src.LastSuccessAt, &src.LastError, &src.LastHTTPStatus, &src.RecoveryBaselineAt,
			&src.TotalEntries, &src.Version, &src.CreatedBy, &src.CreatedAt, &src.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if !allowedCh[src.ChannelID] {
			continue
		}
		src.Tags = parseStringSlice(tagsJSON)
		src.Enabled = enabled == 1
		out = append(out, src)
	}
	_ = rows.Close()

	for i := range out {
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM entries e
			 LEFT JOIN read_marks rm ON rm.entry_id = e.id AND rm.user_id = ?
			 WHERE e.source_id = ? AND COALESCE(rm.is_read, 0) = 0`,
			u.ID, out[i].ID,
		).Scan(&out[i].UnreadCount)
	}
	return out, nil
}

func (s *Service) GetSourceHealth(u *model.User, channelID string) (*model.SourceHealthSummary, error) {
	sources, err := s.ListSources(u, channelID, "")
	if err != nil {
		return nil, err
	}
	sum := &model.SourceHealthSummary{
		TotalSources: len(sources),
		Sources:      sources,
	}
	unhealthy := 0
	for _, src := range sources {
		switch src.Status {
		case "active":
			sum.ActiveCount++
		case "backoff":
			sum.BackoffCount++
			unhealthy++
		case "paused":
			sum.PausedCount++
			unhealthy++
		default:
			sum.PendingCount++
		}
	}
	if sum.TotalSources > 0 {
		sum.FailureRatePct = float64(unhealthy*1000/sum.TotalSources) / 10.0
	}
	return sum, nil
}

type SourceInput struct {
	ChannelID       string   `json:"channel_id"`
	Scope           string   `json:"scope"` // public_team | private_personal
	Title           string   `json:"title"`
	FeedURL         string   `json:"feed_url"`
	SiteURL         string   `json:"site_url"`
	FeedType        string   `json:"feed_type"`
	Language        string   `json:"language"`
	Tags            []string `json:"tags"`
	PollIntervalMin int      `json:"poll_interval_min"`
	Enabled         *bool    `json:"enabled"`
}

func (s *Service) CreateSource(u *model.User, in SourceInput, reqID string) (*model.Source, error) {
	ch, err := s.getChannelByID(in.ChannelID)
	if err != nil {
		return nil, fmt.Errorf("%w: target channel not found", ErrNotFound)
	}
	if !s.CanViewChannel(u, ch) {
		return nil, ErrForbidden
	}

	scope := strings.TrimSpace(in.Scope)
	if ch.Visibility == "personal" {
		scope = "private_personal"
	} else if scope == "" {
		scope = "public_team"
	}
	if scope != "public_team" && scope != "private_personal" {
		return nil, fmt.Errorf("%w: invalid source scope", ErrInvalidInput)
	}
	if scope == "public_team" && !s.CanManageChannel(u, ch) {
		return nil, fmt.Errorf("%w: only channel editors or admins can add team sources", ErrForbidden)
	}

	// Strict SSRF validation on FeedURL before saving!
	parsedURL, err := ssrf.ValidateURL(in.FeedURL)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidInput, err)
	}
	feedURL := parsedURL.String()

	siteURL := ""
	if strings.TrimSpace(in.SiteURL) != "" {
		if su, err := ssrf.ValidateURL(in.SiteURL); err == nil {
			siteURL = su.String()
		}
	}

	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = parsedURL.Hostname()
	}
	feedType := strings.ToLower(strings.TrimSpace(in.FeedType))
	if feedType != "rss" && feedType != "atom" && feedType != "json" {
		feedType = "rss"
	}
	lang := strings.TrimSpace(in.Language)
	if lang == "" {
		lang = "zh"
	}
	interval := in.PollIntervalMin
	if interval < 5 {
		interval = s.cfg.DefaultPollMinutes
	}
	if interval > 1440 {
		interval = 1440
	}
	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}
	tags := in.Tags
	if tags == nil {
		tags = []string{}
	}
	ownerID := int64(0)
	if scope == "private_personal" {
		ownerID = u.ID
	}

	now := nowISO(s.Now())
	id := newID("src")
	status := "active"
	if !enabled {
		status = "paused"
	}
	_, err = s.db.Exec(
		`INSERT INTO sources(id, channel_id, scope, owner_user_id, title, feed_url, site_url, feed_type,
		   language, tags_json, poll_interval_min, status, enabled, next_fetch_at, version, created_by, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
		id, ch.ID, scope, ownerID, title, feedURL, siteURL, feedType,
		lang, mustJSON(tags), interval, status, boolToInt(enabled), now, u.ID, now, now,
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return nil, fmt.Errorf("%w: feed URL already subscribed in this channel", ErrConflict)
		}
		return nil, err
	}
	src, err := s.getSourceByID(id)
	if err != nil {
		return nil, err
	}
	s.writeAudit(ch.ID, "source", src.ID, "create", u, nil, src, "", "ui", reqID)
	return src, nil
}

func (s *Service) UpdateSource(u *model.User, id string, in SourceInput, reqID string) (*model.Source, error) {
	src, err := s.getSourceByID(id)
	if err != nil {
		return nil, err
	}
	ch, err := s.getChannelByID(src.ChannelID)
	if err != nil {
		return nil, err
	}
	if src.Scope == "private_personal" {
		if src.OwnerUserID != u.ID {
			return nil, ErrForbidden
		}
	} else if !s.CanManageChannel(u, ch) {
		return nil, ErrForbidden
	}

	before := *src
	if strings.TrimSpace(in.Title) != "" {
		src.Title = strings.TrimSpace(in.Title)
	}
	if strings.TrimSpace(in.FeedURL) != "" && strings.TrimSpace(in.FeedURL) != src.FeedURL {
		parsedURL, err := ssrf.ValidateURL(in.FeedURL)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrInvalidInput, err)
		}
		src.FeedURL = parsedURL.String()
	}
	if strings.TrimSpace(in.SiteURL) != "" {
		if su, err := ssrf.ValidateURL(in.SiteURL); err == nil {
			src.SiteURL = su.String()
		}
	}
	if in.ChannelID != "" && in.ChannelID != src.ChannelID {
		targetCh, err := s.getChannelByID(in.ChannelID)
		if err != nil {
			return nil, fmt.Errorf("%w: target channel not found", ErrNotFound)
		}
		if src.Scope == "private_personal" && targetCh.Visibility != "personal" {
			return nil, fmt.Errorf("%w: private personal sources cannot be moved into public team channels", ErrForbidden)
		}
		if !s.CanManageChannel(u, targetCh) {
			return nil, ErrForbidden
		}
		src.ChannelID = targetCh.ID
	}
	if in.Language != "" {
		src.Language = strings.TrimSpace(in.Language)
	}
	if in.Tags != nil {
		src.Tags = in.Tags
	}
	if in.PollIntervalMin >= 5 && in.PollIntervalMin <= 1440 {
		src.PollIntervalMin = in.PollIntervalMin
	}
	if in.Enabled != nil {
		src.Enabled = *in.Enabled
		if !src.Enabled {
			src.Status = "paused"
		} else if src.Status == "paused" {
			src.Status = "active"
			src.ConsecutiveFailures = 0
		}
	}
	now := nowISO(s.Now())
	_, err = s.db.Exec(
		`UPDATE sources SET channel_id = ?, title = ?, feed_url = ?, site_url = ?, language = ?,
		   tags_json = ?, poll_interval_min = ?, status = ?, enabled = ?, consecutive_failures = ?,
		   version = version + 1, updated_at = ?
		 WHERE id = ?`,
		src.ChannelID, src.Title, src.FeedURL, src.SiteURL, src.Language,
		mustJSON(src.Tags), src.PollIntervalMin, src.Status, boolToInt(src.Enabled), src.ConsecutiveFailures,
		now, src.ID,
	)
	if err != nil {
		return nil, err
	}
	updated, err := s.getSourceByID(src.ID)
	if err != nil {
		return nil, err
	}
	s.writeAudit(src.ChannelID, "source", src.ID, "update", u, before, updated, "", "ui", reqID)
	return updated, nil
}

func (s *Service) DeleteSource(u *model.User, id string, reqID string) error {
	src, err := s.getSourceByID(id)
	if err != nil {
		return err
	}
	ch, err := s.getChannelByID(src.ChannelID)
	if err != nil {
		return err
	}
	if src.Scope == "private_personal" {
		if src.OwnerUserID != u.ID {
			return ErrForbidden
		}
	} else if !s.CanManageChannel(u, ch) {
		return ErrForbidden
	}
	if _, err := s.db.Exec(`DELETE FROM sources WHERE id = ?`, id); err != nil {
		return err
	}
	s.writeAudit(src.ChannelID, "source", id, "delete", u, src, nil, "", "ui", reqID)
	return nil
}

type BatchSourceRequest struct {
	SourceIDs       []string `json:"source_ids"`
	Action          string   `json:"action"` // enable | pause | move | delete
	TargetChannelID string   `json:"target_channel_id"`
}

type BatchSourceResult struct {
	Succeeded []string          `json:"succeeded"`
	Failed    map[string]string `json:"failed"`
}

func (s *Service) BatchUpdateSources(u *model.User, req BatchSourceRequest, reqID string) (*BatchSourceResult, error) {
	res := &BatchSourceResult{
		Succeeded: []string{},
		Failed:    map[string]string{},
	}
	for _, sid := range req.SourceIDs {
		switch req.Action {
		case "enable":
			en := true
			_, err := s.UpdateSource(u, sid, SourceInput{Enabled: &en}, reqID)
			if err != nil {
				res.Failed[sid] = err.Error()
			} else {
				res.Succeeded = append(res.Succeeded, sid)
			}
		case "pause":
			en := false
			_, err := s.UpdateSource(u, sid, SourceInput{Enabled: &en}, reqID)
			if err != nil {
				res.Failed[sid] = err.Error()
			} else {
				res.Succeeded = append(res.Succeeded, sid)
			}
		case "move":
			_, err := s.UpdateSource(u, sid, SourceInput{ChannelID: req.TargetChannelID}, reqID)
			if err != nil {
				res.Failed[sid] = err.Error()
			} else {
				res.Succeeded = append(res.Succeeded, sid)
			}
		case "delete":
			if err := s.DeleteSource(u, sid, reqID); err != nil {
				res.Failed[sid] = err.Error()
			} else {
				res.Succeeded = append(res.Succeeded, sid)
			}
		default:
			return nil, fmt.Errorf("%w: unknown batch action", ErrInvalidInput)
		}
	}
	return res, nil
}

// PreflightSource validates a feed URL with SSRF checks and fetches a live preview of up to 5 items.
func (s *Service) PreflightSource(ctx context.Context, rawURL string) (*model.PreflightResult, error) {
	parsedURL, err := ssrf.ValidateURL(rawURL)
	if err != nil {
		return &model.PreflightResult{
			Valid:   false,
			FeedURL: strings.TrimSpace(rawURL),
			Error:   err.Error(),
		}, nil
	}
	resp, err := s.fetcher.Fetch(ctx, ssrf.FetchRequest{URL: parsedURL.String()})
	if err != nil {
		return &model.PreflightResult{
			Valid:   false,
			FeedURL: parsedURL.String(),
			Error:   err.Error(),
		}, nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return &model.PreflightResult{
			Valid:   false,
			FeedURL: parsedURL.String(),
			Error:   fmt.Sprintf("HTTP %d returned by feed endpoint", resp.StatusCode),
		}, nil
	}
	parsedFeed, err := parser.ParseFeed(resp.Body, "zh")
	if err != nil {
		return &model.PreflightResult{
			Valid:   false,
			FeedURL: parsedURL.String(),
			Error:   err.Error(),
		}, nil
	}
	limit := len(parsedFeed.Items)
	if limit > 5 {
		limit = 5
	}
	samples := make([]model.PreflightItem, 0, limit)
	for i := 0; i < limit; i++ {
		it := parsedFeed.Items[i]
		samples = append(samples, model.PreflightItem{
			Title:       it.Title,
			URL:         it.CanonicalURL,
			PublishedAt: nowISO(it.PublishedAt),
			Summary:     it.SummaryText,
		})
	}
	title := parsedFeed.Title
	if title == "" {
		title = parsedURL.Hostname()
	}
	return &model.PreflightResult{
		Valid:       true,
		FeedURL:     resp.FinalURL,
		SiteURL:     parsedFeed.SiteURL,
		Title:       title,
		FeedType:    parsedFeed.FeedType,
		Language:    parsedFeed.Language,
		ItemCount:   len(parsedFeed.Items),
		SampleItems: samples,
	}, nil
}

// ---------- OPML Import / Export ----------

func (s *Service) PreviewOPML(u *model.User, targetChannelID string, opmlXML []byte) (*model.OPMLPreviewResult, error) {
	feeds, err := parser.ParseOPML(opmlXML)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidInput, err)
	}
	existing := make(map[string]bool)
	if targetChannelID != "" {
		rows, err := s.db.Query(`SELECT feed_url FROM sources WHERE channel_id = ?`, targetChannelID)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var urlStr string
				if err := rows.Scan(&urlStr); err == nil {
					existing[urlStr] = true
				}
			}
		}
	}

	res := &model.OPMLPreviewResult{
		TotalCount: len(feeds),
		Folders:    []string{},
		Items:      make([]model.OPMLPreviewItem, 0, len(feeds)),
	}
	seenFolders := make(map[string]bool)
	seenInBatch := make(map[string]bool)

	for _, f := range feeds {
		if f.Folder != "" && !seenFolders[f.Folder] {
			seenFolders[f.Folder] = true
			res.Folders = append(res.Folders, f.Folder)
		}
		parsedURL, err := ssrf.ValidateURL(f.FeedURL)
		if err != nil {
			res.ErrorCount++
			res.Items = append(res.Items, model.OPMLPreviewItem{
				Title:       f.Title,
				FeedURL:     f.FeedURL,
				SiteURL:     f.SiteURL,
				Folder:      f.Folder,
				Action:      "error",
				ErrorReason: err.Error(),
			})
			continue
		}
		norm := parsedURL.String()
		if existing[norm] || seenInBatch[norm] {
			res.DuplicateCount++
			res.Items = append(res.Items, model.OPMLPreviewItem{
				Title:   f.Title,
				FeedURL: norm,
				SiteURL: f.SiteURL,
				Folder:  f.Folder,
				Action:  "duplicate",
			})
			continue
		}
		seenInBatch[norm] = true
		res.AddCount++
		res.Items = append(res.Items, model.OPMLPreviewItem{
			Title:   f.Title,
			FeedURL: norm,
			SiteURL: f.SiteURL,
			Folder:  f.Folder,
			Action:  "add",
		})
	}
	return res, nil
}

type OPMLImportResult struct {
	Added     int      `json:"added"`
	Skipped   int      `json:"skipped"`
	Errors    int      `json:"errors"`
	ErrorList []string `json:"error_list"`
}

func (s *Service) ImportOPML(u *model.User, targetChannelID, scope string, opmlXML []byte, reqID string) (*OPMLImportResult, error) {
	ch, err := s.getChannelByID(targetChannelID)
	if err != nil {
		return nil, err
	}
	if ch.Visibility == "personal" {
		scope = "private_personal"
	} else if scope == "" {
		scope = "public_team"
	}
	if scope == "public_team" && !s.CanManageChannel(u, ch) {
		return nil, ErrForbidden
	}
	if scope == "private_personal" && ch.Visibility == "personal" && ch.OwnerUserID != u.ID {
		return nil, ErrForbidden
	}

	preview, err := s.PreviewOPML(u, targetChannelID, opmlXML)
	if err != nil {
		return nil, err
	}

	res := &OPMLImportResult{ErrorList: []string{}}
	for _, it := range preview.Items {
		if it.Action == "error" {
			res.Errors++
			res.ErrorList = append(res.ErrorList, fmt.Sprintf("%s: %s", it.FeedURL, it.ErrorReason))
			continue
		}
		if it.Action == "duplicate" {
			res.Skipped++
			continue
		}
		tags := []string{}
		if it.Folder != "" {
			tags = append(tags, it.Folder)
		}
		_, err := s.CreateSource(u, SourceInput{
			ChannelID:       ch.ID,
			Scope:           scope,
			Title:           it.Title,
			FeedURL:         it.FeedURL,
			SiteURL:         it.SiteURL,
			FeedType:        "rss",
			Language:        "zh",
			Tags:            tags,
			PollIntervalMin: s.cfg.DefaultPollMinutes,
		}, reqID)
		if err != nil {
			if errors.Is(err, ErrConflict) {
				res.Skipped++
			} else {
				res.Errors++
				res.ErrorList = append(res.ErrorList, fmt.Sprintf("%s: %v", it.FeedURL, err))
			}
		} else {
			res.Added++
		}
	}
	s.writeAudit(ch.ID, "opml", ch.ID, "import", u, nil, res, "", "ui", reqID)
	return res, nil
}

func (s *Service) ExportOPML(u *model.User, channelID string, includePrivate bool) ([]byte, error) {
	sources, err := s.ListSources(u, channelID, "")
	if err != nil {
		return nil, err
	}
	feeds := make([]parser.OPMLFeed, 0, len(sources))
	for _, src := range sources {
		if src.Scope == "private_personal" && !includePrivate {
			continue
		}
		folder := src.ChannelName
		if len(src.Tags) > 0 && folder == "" {
			folder = src.Tags[0]
		}
		feeds = append(feeds, parser.OPMLFeed{
			Title:   src.Title,
			FeedURL: src.FeedURL,
			SiteURL: src.SiteURL,
			Folder:  folder,
		})
	}
	return parser.BuildOPML("Team Feeds Subscriptions", feeds)
}
