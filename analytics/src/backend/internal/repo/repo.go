package repo

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dootask/analytics/internal/engine"
	"github.com/dootask/analytics/internal/model"
	"github.com/google/uuid"
)

var (
	ErrNotFound  = errors.New("not found")
	ErrForbidden = errors.New("forbidden")
	ErrConflict  = errors.New("conflict")
	ErrInvalid   = errors.New("invalid input")
)

type Store struct {
	db *sql.DB
}

func New(conn *sql.DB) *Store {
	return &Store{db: conn}
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func mustJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "{}"
	}
	return string(b)
}

func unmarshalStrings(raw string) []string {
	out := make([]string, 0)
	if strings.TrimSpace(raw) == "" {
		return out
	}
	_ = json.Unmarshal([]byte(raw), &out)
	if out == nil {
		out = make([]string, 0)
	}
	return out
}

func unmarshalPathRules(raw string) []model.PathRule {
	out := make([]model.PathRule, 0)
	if strings.TrimSpace(raw) == "" {
		return out
	}
	_ = json.Unmarshal([]byte(raw), &out)
	if out == nil {
		out = make([]model.PathRule, 0)
	}
	return out
}

func unmarshalPropSchema(raw string) []model.PropSchemaItem {
	out := make([]model.PropSchemaItem, 0)
	if strings.TrimSpace(raw) == "" {
		return out
	}
	_ = json.Unmarshal([]byte(raw), &out)
	if out == nil {
		out = make([]model.PropSchemaItem, 0)
	}
	return out
}

func unmarshalFunnelSteps(raw string) []model.FunnelStepSpec {
	out := make([]model.FunnelStepSpec, 0)
	if strings.TrimSpace(raw) == "" {
		return out
	}
	_ = json.Unmarshal([]byte(raw), &out)
	if out == nil {
		out = make([]model.FunnelStepSpec, 0)
	}
	return out
}

func (s *Store) LogAudit(siteID, entityType, entityID, action string, actorID int64, actorName, detail string) {
	_, _ = s.db.Exec(
		`INSERT INTO audit_events (id, site_id, entity_type, entity_id, action, actor_id, actor_name, detail, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		uuid.NewString(), siteID, entityType, entityID, action, actorID, actorName, detail, nowUTC(),
	)
}

func (s *Store) scanSite(scanner interface{ Scan(...any) error }) (model.Site, error) {
	var st model.Site
	var domainJSON, pathJSON, utmJSON, propJSON, internalJSON string
	var botFilter int
	err := scanner.Scan(
		&st.ID, &st.Slug, &st.Name, &st.Description, &st.SiteKey, &st.Timezone, &st.ConsentMode,
		&domainJSON, &pathJSON, &utmJSON, &propJSON,
		&st.MaxProps, &st.MaxPropCardinality, &internalJSON, &botFilter,
		&st.RawRetentionDays, &st.RollupRetentionMonths, &st.DailyEventQuota,
		&st.NotifyDialogID, &st.CreatedBy, &st.CreatedAt, &st.UpdatedAt,
	)
	if err != nil {
		return st, err
	}
	st.DomainAllowlist = unmarshalStrings(domainJSON)
	st.PathRules = unmarshalPathRules(pathJSON)
	st.UTMAllowlist = unmarshalStrings(utmJSON)
	st.PropAllowlist = unmarshalStrings(propJSON)
	st.ExcludeInternalTokens = unmarshalStrings(internalJSON)
	st.BotFilterEnabled = botFilter != 0
	st.Members = make([]model.SiteMember, 0)
	return st, nil
}

const siteSelectCols = `id, slug, name, description, site_key, timezone, consent_mode,
	domain_allowlist_json, path_rules_json, utm_allowlist_json, prop_allowlist_json,
	max_props, max_prop_cardinality, exclude_internal_tokens_json, bot_filter_enabled,
	raw_retention_days, rollup_retention_months, daily_event_quota,
	notify_dialog_id, created_by, created_at, updated_at`

func (s *Store) GetSiteByIDOrSlug(idOrSlug string) (*model.Site, error) {
	row := s.db.QueryRow(`SELECT `+siteSelectCols+` FROM sites WHERE id = ? OR slug = ?`, idOrSlug, idOrSlug)
	st, err := s.scanSite(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	st.Members, _ = s.ListSiteMembers(st.ID)
	st.TodayEvents = s.countTodayAccepted(st.ID, engine.DayInTimezone(time.Now().UTC(), st.Timezone))
	return &st, nil
}

func (s *Store) GetSiteByKey(siteKey string) (*model.Site, error) {
	row := s.db.QueryRow(`SELECT `+siteSelectCols+` FROM sites WHERE site_key = ?`, strings.TrimSpace(siteKey))
	st, err := s.scanSite(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &st, nil
}

func (s *Store) countTodayAccepted(siteID, day string) int {
	var c int
	_ = s.db.QueryRow(`SELECT COALESCE(accepted_count, 0) FROM ingest_filter_stats WHERE site_id = ? AND day = ?`, siteID, day).Scan(&c)
	return c
}

func (s *Store) ListSiteMembers(siteID string) ([]model.SiteMember, error) {
	rows, err := s.db.Query(
		`SELECT id, site_id, user_id, user_name, role, created_at FROM site_members WHERE site_id = ? ORDER BY created_at ASC`,
		siteID,
	)
	if err != nil {
		return make([]model.SiteMember, 0), err
	}
	defer rows.Close()
	out := make([]model.SiteMember, 0)
	for rows.Next() {
		var m model.SiteMember
		if err := rows.Scan(&m.ID, &m.SiteID, &m.UserID, &m.UserName, &m.Role, &m.CreatedAt); err == nil {
			out = append(out, m)
		}
	}
	return out, nil
}

// ResolveUserRole returns the user's effective role on a site ("admin", "analyst", "operator", or "").
// System/plugin admins always get "admin". If a site has no explicit members yet, workspace members get "operator" read access.
func (s *Store) ResolveUserRole(user *model.User, siteID string) string {
	if user == nil {
		return ""
	}
	if user.IsAdmin || user.IsSystemAdmin {
		return "admin"
	}
	var role string
	err := s.db.QueryRow(`SELECT role FROM site_members WHERE site_id = ? AND user_id = ?`, siteID, user.ID).Scan(&role)
	if err == nil && role != "" {
		return role
	}
	var memberCount int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM site_members WHERE site_id = ?`, siteID).Scan(&memberCount)
	if memberCount == 0 {
		return "operator"
	}
	return ""
}

func (s *Store) ListSitesForUser(user *model.User) ([]model.Site, error) {
	rows, err := s.db.Query(`SELECT ` + siteSelectCols + ` FROM sites ORDER BY created_at ASC`)
	if err != nil {
		return make([]model.Site, 0), err
	}
	rawSites := make([]model.Site, 0)
	for rows.Next() {
		st, err := s.scanSite(rows)
		if err != nil {
			continue
		}
		rawSites = append(rawSites, st)
	}
	_ = rows.Close()

	out := make([]model.Site, 0, len(rawSites))
	nowUTC := time.Now().UTC()
	for _, st := range rawSites {
		role := s.ResolveUserRole(user, st.ID)
		if role == "" {
			continue
		}
		st.Role = role
		st.Members, _ = s.ListSiteMembers(st.ID)
		st.TodayEvents = s.countTodayAccepted(st.ID, engine.DayInTimezone(nowUTC, st.Timezone))
		out = append(out, st)
	}
	return out, nil
}

type SiteInput struct {
	Name                  string           `json:"name"`
	Slug                  string           `json:"slug"`
	Description           string           `json:"description"`
	Timezone              string           `json:"timezone"`
	ConsentMode           string           `json:"consentMode"`
	DomainAllowlist       []string         `json:"domainAllowlist"`
	PathRules             []model.PathRule `json:"pathRules"`
	UTMAllowlist          []string         `json:"utmAllowlist"`
	PropAllowlist         []string         `json:"propAllowlist"`
	MaxProps              int              `json:"maxProps"`
	MaxPropCardinality    int              `json:"maxPropCardinality"`
	ExcludeInternalTokens []string         `json:"excludeInternalTokens"`
	BotFilterEnabled      *bool            `json:"botFilterEnabled"`
	RawRetentionDays      int              `json:"rawRetentionDays"`
	RollupRetentionMonths int              `json:"rollupRetentionMonths"`
	DailyEventQuota       int              `json:"dailyEventQuota"`
	NotifyDialogID        int              `json:"notifyDialogId"`
}

func normalizeSlug(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	var b strings.Builder
	prevDash := false
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	res := strings.Trim(b.String(), "-")
	if res == "" {
		res = "site-" + randomHex(3)
	}
	return res
}

func (s *Store) CreateSite(in SiteInput, actor *model.User) (*model.Site, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, fmt.Errorf("%w: site name is required", ErrInvalid)
	}
	slug := normalizeSlug(in.Slug)
	if in.Slug == "" {
		slug = normalizeSlug(name)
	}
	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = "Asia/Shanghai"
	}
	consentMode := strings.TrimSpace(in.ConsentMode)
	if consentMode != "consent_required" && consentMode != "anonymous_pv" {
		consentMode = "consent_required"
	}
	if in.DomainAllowlist == nil {
		in.DomainAllowlist = make([]string, 0)
	}
	if in.PathRules == nil {
		in.PathRules = make([]model.PathRule, 0)
	}
	if len(in.UTMAllowlist) == 0 {
		in.UTMAllowlist = []string{"utm_source", "utm_medium", "utm_campaign"}
	}
	if in.PropAllowlist == nil {
		in.PropAllowlist = make([]string, 0)
	}
	if in.ExcludeInternalTokens == nil {
		in.ExcludeInternalTokens = make([]string, 0)
	}
	if in.MaxProps <= 0 {
		in.MaxProps = 10
	}
	if in.MaxPropCardinality <= 0 {
		in.MaxPropCardinality = 50
	}
	botEnabled := 1
	if in.BotFilterEnabled != nil && !*in.BotFilterEnabled {
		botEnabled = 0
	}
	if in.RawRetentionDays <= 0 {
		in.RawRetentionDays = 30
	}
	if in.RollupRetentionMonths <= 0 {
		in.RollupRetentionMonths = 13
	}
	if in.DailyEventQuota <= 0 {
		in.DailyEventQuota = 50000
	}

	id := "site_" + randomHex(6)
	siteKey := "pa_" + randomHex(12)
	now := nowUTC()
	var actorID int64
	var actorName string
	if actor != nil {
		actorID = actor.ID
		actorName = actor.Nickname
	}

	_, err := s.db.Exec(
		`INSERT INTO sites (
			id, slug, name, description, site_key, timezone, consent_mode,
			domain_allowlist_json, path_rules_json, utm_allowlist_json, prop_allowlist_json,
			max_props, max_prop_cardinality, exclude_internal_tokens_json, bot_filter_enabled,
			raw_retention_days, rollup_retention_months, daily_event_quota,
			notify_dialog_id, created_by, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, slug, name, strings.TrimSpace(in.Description), siteKey, tz, consentMode,
		mustJSON(in.DomainAllowlist), mustJSON(in.PathRules), mustJSON(in.UTMAllowlist), mustJSON(in.PropAllowlist),
		in.MaxProps, in.MaxPropCardinality, mustJSON(in.ExcludeInternalTokens), botEnabled,
		in.RawRetentionDays, in.RollupRetentionMonths, in.DailyEventQuota,
		in.NotifyDialogID, actorID, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, fmt.Errorf("%w: site slug already exists", ErrConflict)
		}
		return nil, err
	}

	// Ensure default page_view event spec exists
	_, _ = s.db.Exec(
		`INSERT OR IGNORE INTO event_specs (id, site_id, event_name, display_name, category, description, prop_schema_json, is_goal, created_at, updated_at)
		 VALUES (?, ?, 'page_view', '页面浏览', 'navigation', '自动采集的页面访问事件（路径已模板化）', '[]', 0, ?, ?)`,
		uuid.NewString(), id, now, now,
	)

	if actorID > 0 {
		_, _ = s.db.Exec(
			`INSERT OR IGNORE INTO site_members (id, site_id, user_id, user_name, role, created_at) VALUES (?, ?, ?, ?, 'admin', ?)`,
			uuid.NewString(), id, actorID, actorName, now,
		)
	}
	s.LogAudit(id, "site", id, "create", actorID, actorName, name)
	return s.GetSiteByIDOrSlug(id)
}

func (s *Store) UpdateSite(siteID string, in SiteInput, actor *model.User) (*model.Site, error) {
	cur, err := s.GetSiteByIDOrSlug(siteID)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = cur.Name
	}
	desc := in.Description
	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = cur.Timezone
	}
	consentMode := strings.TrimSpace(in.ConsentMode)
	if consentMode != "consent_required" && consentMode != "anonymous_pv" {
		consentMode = cur.ConsentMode
	}
	domains := in.DomainAllowlist
	if domains == nil {
		domains = cur.DomainAllowlist
	}
	rules := in.PathRules
	if rules == nil {
		rules = cur.PathRules
	}
	utms := in.UTMAllowlist
	if utms == nil {
		utms = cur.UTMAllowlist
	}
	props := in.PropAllowlist
	if props == nil {
		props = cur.PropAllowlist
	}
	internals := in.ExcludeInternalTokens
	if internals == nil {
		internals = cur.ExcludeInternalTokens
	}
	maxProps := in.MaxProps
	if maxProps <= 0 {
		maxProps = cur.MaxProps
	}
	maxCard := in.MaxPropCardinality
	if maxCard <= 0 {
		maxCard = cur.MaxPropCardinality
	}
	botVal := 0
	if (in.BotFilterEnabled == nil && cur.BotFilterEnabled) || (in.BotFilterEnabled != nil && *in.BotFilterEnabled) {
		botVal = 1
	}
	rawDays := in.RawRetentionDays
	if rawDays <= 0 {
		rawDays = cur.RawRetentionDays
	}
	rollupMonths := in.RollupRetentionMonths
	if rollupMonths <= 0 {
		rollupMonths = cur.RollupRetentionMonths
	}
	quota := in.DailyEventQuota
	if quota <= 0 {
		quota = cur.DailyEventQuota
	}
	notifyDialog := in.NotifyDialogID
	if notifyDialog < 0 {
		notifyDialog = cur.NotifyDialogID
	}

	_, err = s.db.Exec(
		`UPDATE sites SET
			name = ?, description = ?, timezone = ?, consent_mode = ?,
			domain_allowlist_json = ?, path_rules_json = ?, utm_allowlist_json = ?, prop_allowlist_json = ?,
			max_props = ?, max_prop_cardinality = ?, exclude_internal_tokens_json = ?, bot_filter_enabled = ?,
			raw_retention_days = ?, rollup_retention_months = ?, daily_event_quota = ?,
			notify_dialog_id = ?, updated_at = ?
		 WHERE id = ?`,
		name, desc, tz, consentMode,
		mustJSON(domains), mustJSON(rules), mustJSON(utms), mustJSON(props),
		maxProps, maxCard, mustJSON(internals), botVal,
		rawDays, rollupMonths, quota,
		notifyDialog, nowUTC(), cur.ID,
	)
	if err != nil {
		return nil, err
	}
	if actor != nil {
		s.LogAudit(cur.ID, "site", cur.ID, "update", actor.ID, actor.Nickname, name)
	}
	return s.GetSiteByIDOrSlug(cur.ID)
}

func (s *Store) DeleteSite(siteID string, actor *model.User) error {
	cur, err := s.GetSiteByIDOrSlug(siteID)
	if err != nil {
		return err
	}
	if _, err := s.db.Exec(`DELETE FROM sites WHERE id = ?`, cur.ID); err != nil {
		return err
	}
	if actor != nil {
		s.LogAudit(cur.ID, "site", cur.ID, "delete", actor.ID, actor.Nickname, cur.Name)
	}
	return nil
}

func (s *Store) ReplaceSiteMembers(siteID string, members []model.SiteMember, actor *model.User) ([]model.SiteMember, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(`DELETE FROM site_members WHERE site_id = ?`, siteID); err != nil {
		return nil, err
	}
	now := nowUTC()
	seen := make(map[int64]bool)
	for _, m := range members {
		if m.UserID <= 0 || seen[m.UserID] {
			continue
		}
		seen[m.UserID] = true
		role := m.Role
		if role != "admin" && role != "analyst" && role != "operator" {
			role = "analyst"
		}
		name := strings.TrimSpace(m.UserName)
		if name == "" {
			name = fmt.Sprintf("User #%d", m.UserID)
		}
		if _, err := tx.Exec(
			`INSERT INTO site_members (id, site_id, user_id, user_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
			uuid.NewString(), siteID, m.UserID, name, role, now,
		); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if actor != nil {
		s.LogAudit(siteID, "site_members", siteID, "replace", actor.ID, actor.Nickname, fmt.Sprintf("%d members", len(seen)))
	}
	return s.ListSiteMembers(siteID)
}

// Event Specifications (Event Dictionary)

func (s *Store) ListEventSpecs(siteID string) ([]model.EventSpec, error) {
	rows, err := s.db.Query(
		`SELECT es.id, es.site_id, es.event_name, es.display_name, es.category, es.description,
		        es.prop_schema_json, es.is_goal, es.created_at, es.updated_at,
		        (SELECT COUNT(*) FROM events e WHERE e.site_id = es.site_id AND e.event_name = es.event_name AND e.late_isolated = 0)
		 FROM event_specs es
		 WHERE es.site_id = ?
		 ORDER BY es.is_goal DESC, es.event_name ASC`,
		siteID,
	)
	if err != nil {
		return make([]model.EventSpec, 0), err
	}
	defer rows.Close()
	out := make([]model.EventSpec, 0)
	for rows.Next() {
		var sp model.EventSpec
		var propJSON string
		var isGoal int
		if err := rows.Scan(
			&sp.ID, &sp.SiteID, &sp.EventName, &sp.DisplayName, &sp.Category, &sp.Description,
			&propJSON, &isGoal, &sp.CreatedAt, &sp.UpdatedAt, &sp.EventCount,
		); err == nil {
			sp.PropSchema = unmarshalPropSchema(propJSON)
			sp.IsGoal = isGoal != 0
			out = append(out, sp)
		}
	}
	return out, nil
}

func (s *Store) UpsertEventSpec(siteID string, spec model.EventSpec, actor *model.User) (*model.EventSpec, error) {
	evName := strings.TrimSpace(spec.EventName)
	if evName == "" {
		return nil, fmt.Errorf("%w: eventName is required", ErrInvalid)
	}
	display := strings.TrimSpace(spec.DisplayName)
	if display == "" {
		display = evName
	}
	cat := strings.TrimSpace(spec.Category)
	if cat == "" {
		cat = "engagement"
	}
	if spec.PropSchema == nil {
		spec.PropSchema = make([]model.PropSchemaItem, 0)
	}
	goalInt := 0
	if spec.IsGoal {
		goalInt = 1
	}
	now := nowUTC()
	id := strings.TrimSpace(spec.ID)
	if id == "" {
		id = uuid.NewString()
		_, err := s.db.Exec(
			`INSERT INTO event_specs (id, site_id, event_name, display_name, category, description, prop_schema_json, is_goal, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT(site_id, event_name) DO UPDATE SET
			   display_name = excluded.display_name,
			   category = excluded.category,
			   description = excluded.description,
			   prop_schema_json = excluded.prop_schema_json,
			   is_goal = excluded.is_goal,
			   updated_at = excluded.updated_at`,
			id, siteID, evName, display, cat, strings.TrimSpace(spec.Description),
			mustJSON(spec.PropSchema), goalInt, now, now,
		)
		if err != nil {
			return nil, err
		}
	} else {
		res, err := s.db.Exec(
			`UPDATE event_specs SET event_name = ?, display_name = ?, category = ?, description = ?,
			 prop_schema_json = ?, is_goal = ?, updated_at = ?
			 WHERE id = ? AND site_id = ?`,
			evName, display, cat, strings.TrimSpace(spec.Description),
			mustJSON(spec.PropSchema), goalInt, now, id, siteID,
		)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return nil, ErrNotFound
		}
	}
	if actor != nil {
		s.LogAudit(siteID, "event_spec", evName, "upsert", actor.ID, actor.Nickname, display)
	}
	specs, err := s.ListEventSpecs(siteID)
	if err != nil {
		return nil, err
	}
	for _, item := range specs {
		if item.EventName == evName {
			cp := item
			return &cp, nil
		}
	}
	return nil, ErrNotFound
}

func (s *Store) DeleteEventSpec(siteID, specID string, actor *model.User) error {
	res, err := s.db.Exec(`DELETE FROM event_specs WHERE id = ? AND site_id = ?`, specID, siteID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	if actor != nil {
		s.LogAudit(siteID, "event_spec", specID, "delete", actor.ID, actor.Nickname, "")
	}
	return nil
}

func (s *Store) goalEventSet(siteID string) map[string]bool {
	out := make(map[string]bool)
	rows, err := s.db.Query(`SELECT event_name FROM event_specs WHERE site_id = ? AND is_goal = 1`, siteID)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var name string
		if rows.Scan(&name) == nil && name != "" {
			out[name] = true
		}
	}
	return out
}

// Funnels

func (s *Store) ListFunnels(siteID string) ([]model.FunnelSpec, error) {
	rows, err := s.db.Query(
		`SELECT id, site_id, name, description, steps_json, window_minutes, created_by, created_at, updated_at
		 FROM funnel_specs WHERE site_id = ? ORDER BY created_at ASC`,
		siteID,
	)
	if err != nil {
		return make([]model.FunnelSpec, 0), err
	}
	defer rows.Close()
	out := make([]model.FunnelSpec, 0)
	for rows.Next() {
		var f model.FunnelSpec
		var stepsJSON string
		if err := rows.Scan(&f.ID, &f.SiteID, &f.Name, &f.Description, &stepsJSON, &f.WindowMinutes, &f.CreatedBy, &f.CreatedAt, &f.UpdatedAt); err == nil {
			f.Steps = unmarshalFunnelSteps(stepsJSON)
			out = append(out, f)
		}
	}
	return out, nil
}

func (s *Store) GetFunnel(siteID, funnelID string) (*model.FunnelSpec, error) {
	var f model.FunnelSpec
	var stepsJSON string
	err := s.db.QueryRow(
		`SELECT id, site_id, name, description, steps_json, window_minutes, created_by, created_at, updated_at
		 FROM funnel_specs WHERE id = ? AND site_id = ?`,
		funnelID, siteID,
	).Scan(&f.ID, &f.SiteID, &f.Name, &f.Description, &stepsJSON, &f.WindowMinutes, &f.CreatedBy, &f.CreatedAt, &f.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	f.Steps = unmarshalFunnelSteps(stepsJSON)
	return &f, nil
}

func (s *Store) CreateFunnel(siteID string, f model.FunnelSpec, actor *model.User) (*model.FunnelSpec, error) {
	name := strings.TrimSpace(f.Name)
	if name == "" || len(f.Steps) < 2 {
		return nil, fmt.Errorf("%w: funnel name and at least 2 steps are required", ErrInvalid)
	}
	if f.WindowMinutes <= 0 {
		f.WindowMinutes = 30
	}
	id := "fn_" + randomHex(6)
	now := nowUTC()
	var actorID int64
	var actorName string
	if actor != nil {
		actorID = actor.ID
		actorName = actor.Nickname
	}
	_, err := s.db.Exec(
		`INSERT INTO funnel_specs (id, site_id, name, description, steps_json, window_minutes, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, siteID, name, strings.TrimSpace(f.Description), mustJSON(f.Steps), f.WindowMinutes, actorID, now, now,
	)
	if err != nil {
		return nil, err
	}
	s.LogAudit(siteID, "funnel", id, "create", actorID, actorName, name)
	return s.GetFunnel(siteID, id)
}

func (s *Store) UpdateFunnel(siteID, funnelID string, f model.FunnelSpec, actor *model.User) (*model.FunnelSpec, error) {
	if strings.TrimSpace(f.Name) == "" || len(f.Steps) < 2 {
		return nil, fmt.Errorf("%w: funnel name and at least 2 steps are required", ErrInvalid)
	}
	if f.WindowMinutes <= 0 {
		f.WindowMinutes = 30
	}
	res, err := s.db.Exec(
		`UPDATE funnel_specs SET name = ?, description = ?, steps_json = ?, window_minutes = ?, updated_at = ?
		 WHERE id = ? AND site_id = ?`,
		strings.TrimSpace(f.Name), strings.TrimSpace(f.Description), mustJSON(f.Steps), f.WindowMinutes, nowUTC(), funnelID, siteID,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrNotFound
	}
	if actor != nil {
		s.LogAudit(siteID, "funnel", funnelID, "update", actor.ID, actor.Nickname, f.Name)
	}
	return s.GetFunnel(siteID, funnelID)
}

func (s *Store) DeleteFunnel(siteID, funnelID string, actor *model.User) error {
	res, err := s.db.Exec(`DELETE FROM funnel_specs WHERE id = ? AND site_id = ?`, funnelID, siteID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	if actor != nil {
		s.LogAudit(siteID, "funnel", funnelID, "delete", actor.ID, actor.Nickname, "")
	}
	return nil
}

// Saved Views

func (s *Store) ListSavedViews(siteID string) ([]model.SavedView, error) {
	rows, err := s.db.Query(
		`SELECT id, site_id, name, tab, filters_json, created_by, created_at
		 FROM saved_views WHERE site_id = ? ORDER BY created_at DESC`,
		siteID,
	)
	if err != nil {
		return make([]model.SavedView, 0), err
	}
	defer rows.Close()
	out := make([]model.SavedView, 0)
	for rows.Next() {
		var v model.SavedView
		var fJSON string
		if rows.Scan(&v.ID, &v.SiteID, &v.Name, &v.Tab, &fJSON, &v.CreatedBy, &v.CreatedAt) == nil {
			v.Filters = make(map[string]string)
			_ = json.Unmarshal([]byte(fJSON), &v.Filters)
			out = append(out, v)
		}
	}
	return out, nil
}

func (s *Store) CreateSavedView(siteID string, v model.SavedView, actor *model.User) (*model.SavedView, error) {
	if strings.TrimSpace(v.Name) == "" {
		return nil, fmt.Errorf("%w: view name is required", ErrInvalid)
	}
	if v.Filters == nil {
		v.Filters = make(map[string]string)
	}
	if v.Tab == "" {
		v.Tab = "overview"
	}
	v.ID = "vw_" + randomHex(5)
	v.SiteID = siteID
	v.CreatedAt = nowUTC()
	if actor != nil {
		v.CreatedBy = actor.ID
	}
	_, err := s.db.Exec(
		`INSERT INTO saved_views (id, site_id, name, tab, filters_json, created_by, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		v.ID, siteID, strings.TrimSpace(v.Name), v.Tab, mustJSON(v.Filters), v.CreatedBy, v.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &v, nil
}

func (s *Store) DeleteSavedView(siteID, viewID string) error {
	res, err := s.db.Exec(`DELETE FROM saved_views WHERE id = ? AND site_id = ?`, viewID, siteID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}
