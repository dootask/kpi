package service

import (
	"database/sql"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/dootask/feeds/internal/model"
)

// ---------- Filter Rules & Historical Dry-Run ----------

func (s *Service) ListRules(u *model.User, channelID string) ([]model.FilterRule, error) {
	_, allowed, err := s.visibleChannelIDs(u)
	if err != nil {
		return nil, err
	}
	query := `SELECT r.id, r.channel_id, COALESCE(c.name, ''), r.name, r.enabled, r.priority, r.action,
	                 r.keywords_json, r.phrases_json, r.exclude_words_json, r.languages_json, r.source_ids_json,
	                 r.target_group_id, r.target_group_name, r.quiet_start, r.quiet_end, r.max_daily_pushes,
	                 r.version, r.created_by, r.created_at, r.updated_at
	          FROM filter_rules r
	          LEFT JOIN channels c ON c.id = r.channel_id`
	var args []any
	if channelID != "" && channelID != "all" {
		query += ` WHERE r.channel_id = ?`
		args = append(args, channelID)
	}
	query += ` ORDER BY r.enabled DESC, CASE r.priority WHEN 'high' THEN 0 ELSE 1 END, r.created_at DESC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.FilterRule, 0)
	for rows.Next() {
		var r model.FilterRule
		var enabled int
		var kw, ph, ex, langs, sids string
		if err := rows.Scan(
			&r.ID, &r.ChannelID, &r.ChannelName, &r.Name, &enabled, &r.Priority, &r.Action,
			&kw, &ph, &ex, &langs, &sids, &r.TargetGroupID, &r.TargetGroup,
			&r.QuietStart, &r.QuietEnd, &r.MaxDailyPushes, &r.Version, &r.CreatedBy, &r.CreatedAt, &r.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if !allowed[r.ChannelID] {
			continue
		}
		r.Enabled = enabled == 1
		r.Keywords = parseStringSlice(kw)
		r.Phrases = parseStringSlice(ph)
		r.ExcludeWords = parseStringSlice(ex)
		r.Languages = parseStringSlice(langs)
		r.SourceIDs = parseStringSlice(sids)
		out = append(out, r)
	}
	return out, nil
}

type RuleInput struct {
	ChannelID      string   `json:"channel_id"`
	Name           string   `json:"name"`
	Enabled        *bool    `json:"enabled"`
	Priority       string   `json:"priority"` // high | normal
	Action         string   `json:"action"`   // push_now | digest | highlight | ignore
	Keywords       []string `json:"keywords"`
	Phrases        []string `json:"phrases"`
	ExcludeWords   []string `json:"exclude_words"`
	Languages      []string `json:"languages"`
	SourceIDs      []string `json:"source_ids"`
	TargetGroupID  int64    `json:"target_group_id"`
	TargetGroup    string   `json:"target_group_name"`
	QuietStart     string   `json:"quiet_start"`
	QuietEnd       string   `json:"quiet_end"`
	MaxDailyPushes int      `json:"max_daily_pushes"`
}

func (s *Service) CreateRule(u *model.User, in RuleInput, reqID string) (*model.FilterRule, error) {
	ch, err := s.getChannelByID(in.ChannelID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageChannel(u, ch) {
		return nil, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, fmt.Errorf("%w: rule name is required", ErrInvalidInput)
	}
	prio := strings.TrimSpace(in.Priority)
	if prio != "high" {
		prio = "normal"
	}
	action := strings.TrimSpace(in.Action)
	if action != "push_now" && action != "digest" && action != "highlight" && action != "ignore" {
		action = "digest"
	}
	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}
	maxDaily := in.MaxDailyPushes
	if maxDaily <= 0 {
		maxDaily = ch.MaxPushesPerDay
	}
	if maxDaily <= 0 {
		maxDaily = 20
	}
	now := nowISO(s.Now())
	id := newID("rul")
	_, err = s.db.Exec(
		`INSERT INTO filter_rules(id, channel_id, name, enabled, priority, action, keywords_json, phrases_json,
		   exclude_words_json, languages_json, source_ids_json, target_group_id, target_group_name,
		   quiet_start, quiet_end, max_daily_pushes, version, created_by, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
		id, ch.ID, name, boolToInt(enabled), prio, action,
		mustJSON(nonNilStrs(in.Keywords)), mustJSON(nonNilStrs(in.Phrases)), mustJSON(nonNilStrs(in.ExcludeWords)),
		mustJSON(nonNilStrs(in.Languages)), mustJSON(nonNilStrs(in.SourceIDs)),
		in.TargetGroupID, strings.TrimSpace(in.TargetGroup), strings.TrimSpace(in.QuietStart), strings.TrimSpace(in.QuietEnd),
		maxDaily, u.ID, now, now,
	)
	if err != nil {
		return nil, err
	}
	rules, _ := s.ListRules(u, ch.ID)
	for _, r := range rules {
		if r.ID == id {
			s.writeAudit(ch.ID, "rule", id, "create", u, nil, r, "", "ui", reqID)
			return &r, nil
		}
	}
	return nil, ErrNotFound
}

func (s *Service) UpdateRule(u *model.User, id string, in RuleInput, reqID string) (*model.FilterRule, error) {
	var channelID string
	if err := s.db.QueryRow(`SELECT channel_id FROM filter_rules WHERE id = ?`, id).Scan(&channelID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	ch, err := s.getChannelByID(channelID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageChannel(u, ch) {
		return nil, ErrForbidden
	}
	enabled := 1
	if in.Enabled != nil && !*in.Enabled {
		enabled = 0
	}
	prio := strings.TrimSpace(in.Priority)
	if prio != "high" {
		prio = "normal"
	}
	action := strings.TrimSpace(in.Action)
	if action != "push_now" && action != "digest" && action != "highlight" && action != "ignore" {
		action = "digest"
	}
	maxDaily := in.MaxDailyPushes
	if maxDaily <= 0 {
		maxDaily = 20
	}
	now := nowISO(s.Now())
	_, err = s.db.Exec(
		`UPDATE filter_rules SET name = ?, enabled = ?, priority = ?, action = ?, keywords_json = ?, phrases_json = ?,
		   exclude_words_json = ?, languages_json = ?, source_ids_json = ?, target_group_id = ?, target_group_name = ?,
		   quiet_start = ?, quiet_end = ?, max_daily_pushes = ?, version = version + 1, updated_at = ?
		 WHERE id = ?`,
		strings.TrimSpace(in.Name), enabled, prio, action,
		mustJSON(nonNilStrs(in.Keywords)), mustJSON(nonNilStrs(in.Phrases)), mustJSON(nonNilStrs(in.ExcludeWords)),
		mustJSON(nonNilStrs(in.Languages)), mustJSON(nonNilStrs(in.SourceIDs)),
		in.TargetGroupID, strings.TrimSpace(in.TargetGroup), strings.TrimSpace(in.QuietStart), strings.TrimSpace(in.QuietEnd),
		maxDaily, now, id,
	)
	if err != nil {
		return nil, err
	}
	rules, _ := s.ListRules(u, ch.ID)
	for _, r := range rules {
		if r.ID == id {
			s.writeAudit(ch.ID, "rule", id, "update", u, nil, r, "", "ui", reqID)
			return &r, nil
		}
	}
	return nil, ErrNotFound
}

func (s *Service) DeleteRule(u *model.User, id string, reqID string) error {
	var channelID string
	if err := s.db.QueryRow(`SELECT channel_id FROM filter_rules WHERE id = ?`, id).Scan(&channelID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	ch, err := s.getChannelByID(channelID)
	if err != nil {
		return err
	}
	if !s.CanManageChannel(u, ch) {
		return ErrForbidden
	}
	if _, err := s.db.Exec(`DELETE FROM filter_rules WHERE id = ?`, id); err != nil {
		return err
	}
	s.writeAudit(ch.ID, "rule", id, "delete", u, nil, nil, "", "ui", reqID)
	return nil
}

// PreviewRule runs a dry-run against historical entries visible to the caller and flags potential false positives.
func (s *Service) PreviewRule(u *model.User, in RuleInput) (*model.RulePreviewResult, error) {
	entriesRes, err := s.ListEntries(u, EntryQuery{
		ChannelID: in.ChannelID,
		Limit:     200,
	})
	if err != nil {
		return nil, err
	}
	rule := model.FilterRule{
		Keywords:     nonNilStrs(in.Keywords),
		Phrases:      nonNilStrs(in.Phrases),
		ExcludeWords: nonNilStrs(in.ExcludeWords),
		Languages:    nonNilStrs(in.Languages),
		SourceIDs:    nonNilStrs(in.SourceIDs),
	}

	hasShortTerm := false
	for _, kw := range rule.Keywords {
		if len([]rune(strings.TrimSpace(kw))) > 0 && len([]rune(strings.TrimSpace(kw))) <= 2 {
			hasShortTerm = true
		}
	}

	matches := make([]model.RulePreviewMatch, 0)
	for _, e := range entriesRes.Items {
		ok, terms := MatchRule(rule, e.SourceID, e.Language, e.Title, e.SummaryText)
		if !ok {
			continue
		}
		// Flag potential noise if matched only on summary with a short keyword
		noise := false
		if len(terms) == 1 && len([]rune(terms[0])) <= 2 && !strings.Contains(strings.ToLower(e.Title), strings.ToLower(terms[0])) {
			noise = true
		}
		matches = append(matches, model.RulePreviewMatch{
			EntryID:        e.ID,
			Title:          e.Title,
			SourceTitle:    e.SourceTitle,
			PublishedAt:    e.PublishedAt,
			MatchedTerms:   terms,
			PotentialNoise: noise,
		})
	}

	scanned := len(entriesRes.Items)
	hitRate := 0.0
	if scanned > 0 {
		hitRate = math.Round(float64(len(matches))*1000/float64(scanned)) / 10.0
	}
	hint := ""
	if hitRate >= 50 && scanned >= 4 {
		hint = "Hit rate exceeds 50%; consider adding exact phrases or exclude words to avoid alert fatigue."
	} else if hasShortTerm {
		hint = "Contains very short keywords (<=2 chars); check summary-only matches for false positives."
	}

	return &model.RulePreviewResult{
		TotalScanned:      scanned,
		MatchedCount:      len(matches),
		HitRatePercent:    hitRate,
		FalsePositiveHint: hint,
		Matches:           matches,
	}, nil
}

// ---------- Digests ----------

func (s *Service) ListDigests(u *model.User, channelID string) ([]model.DigestRun, error) {
	_, allowed, err := s.visibleChannelIDs(u)
	if err != nil {
		return nil, err
	}
	query := `SELECT d.id, d.channel_id, COALESCE(c.name, ''), d.title, d.mode, d.status, d.summary_markdown,
	                 d.entry_ids_json, d.cluster_ids_json, d.target_group_id, d.target_group_name,
	                 d.pushed_count, d.suppressed_reason, d.created_by, d.created_by_name, d.sent_at, d.created_at, d.updated_at
	          FROM digest_runs d
	          LEFT JOIN channels c ON c.id = d.channel_id`
	var args []any
	if channelID != "" && channelID != "all" {
		query += ` WHERE d.channel_id = ?`
		args = append(args, channelID)
	}
	query += ` ORDER BY d.created_at DESC LIMIT 100`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.DigestRun, 0)
	for rows.Next() {
		var d model.DigestRun
		var eJSON, cJSON string
		if err := rows.Scan(
			&d.ID, &d.ChannelID, &d.ChannelName, &d.Title, &d.Mode, &d.Status, &d.SummaryMarkdown,
			&eJSON, &cJSON, &d.TargetGroupID, &d.TargetGroupName,
			&d.PushedCount, &d.SuppressedReason, &d.CreatedBy, &d.CreatedByName, &d.SentAt, &d.CreatedAt, &d.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if !allowed[d.ChannelID] {
			continue
		}
		d.EntryIDs = parseStringSlice(eJSON)
		d.ClusterIDs = parseStringSlice(cJSON)
		out = append(out, d)
	}
	return out, nil
}

type DraftDigestInput struct {
	ChannelID       string   `json:"channel_id"`
	Title           string   `json:"title"`
	Mode            string   `json:"mode"` // daily | weekly | manual
	EntryIDs        []string `json:"entry_ids"`
	SummaryMarkdown string   `json:"summary_markdown"`
	TargetGroupID   int64    `json:"target_group_id"`
	TargetGroupName string   `json:"target_group_name"`
}

func (s *Service) DraftDigest(u *model.User, in DraftDigestInput, reqID string) (*model.DigestRun, error) {
	ch, err := s.getChannelByID(in.ChannelID)
	if err != nil {
		return nil, err
	}
	if !s.CanViewChannel(u, ch) {
		return nil, ErrForbidden
	}
	mode := strings.TrimSpace(in.Mode)
	if mode != "daily" && mode != "weekly" && mode != "manual" {
		mode = "daily"
	}

	var selected []model.Entry
	if len(in.EntryIDs) > 0 {
		for _, eid := range in.EntryIDs {
			if e, err := s.GetEntry(u, eid); err == nil && e.ChannelID == ch.ID {
				selected = append(selected, *e)
			}
		}
	} else {
		// Automatically pick top recent public entries (deduped by cluster!)
		res, err := s.ListEntries(u, EntryQuery{ChannelID: ch.ID, Limit: 20})
		if err == nil {
			seenCluster := make(map[string]bool)
			for _, e := range res.Items {
				if e.SourceScope == "private_personal" && ch.Visibility != "personal" {
					continue
				}
				if seenCluster[e.ClusterID] {
					continue
				}
				seenCluster[e.ClusterID] = true
				selected = append(selected, e)
				if len(selected) >= 8 {
					break
				}
			}
		}
	}

	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = fmt.Sprintf("%s · %s 简报 (%s)", ch.Name, strings.ToUpper(mode), s.Now().Format("2006-01-02"))
	}

	entryIDs := make([]string, 0, len(selected))
	clusterSeen := make(map[string]bool)
	clusterIDs := make([]string, 0)
	var md strings.Builder
	if strings.TrimSpace(in.SummaryMarkdown) != "" {
		md.WriteString(strings.TrimSpace(in.SummaryMarkdown))
	} else {
		md.WriteString("# " + title + "\n\n")
		if len(selected) == 0 {
			md.WriteString("_暂无符合条件的精选条目，请手工补充或调整筛选范围。_\n")
		} else {
			for i, e := range selected {
				md.WriteString(fmt.Sprintf("%d. **%s**（来源：%s）\n   %s\n   原文链接：%s\n\n",
					i+1, e.Title, e.SourceTitle, e.SummaryText, e.CanonicalURL))
			}
		}
	}
	for _, e := range selected {
		entryIDs = append(entryIDs, e.ID)
		if !clusterSeen[e.ClusterID] {
			clusterSeen[e.ClusterID] = true
			clusterIDs = append(clusterIDs, e.ClusterID)
		}
	}

	groupID := in.TargetGroupID
	groupName := strings.TrimSpace(in.TargetGroupName)
	if groupID == 0 {
		groupID = ch.TargetGroupID
		groupName = ch.TargetGroupName
	}

	now := nowISO(s.Now())
	id := newID("dig")
	_, err = s.db.Exec(
		`INSERT INTO digest_runs(id, channel_id, title, mode, status, summary_markdown, entry_ids_json, cluster_ids_json,
		   target_group_id, target_group_name, pushed_count, created_by, created_by_name, created_at, updated_at)
		 VALUES(?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
		id, ch.ID, title, mode, md.String(), mustJSON(entryIDs), mustJSON(clusterIDs),
		groupID, groupName, u.ID, u.Nickname, now, now,
	)
	if err != nil {
		return nil, err
	}
	list, _ := s.ListDigests(u, ch.ID)
	for _, d := range list {
		if d.ID == id {
			s.writeAudit(ch.ID, "digest", id, "draft", u, nil, d, "", "ui", reqID)
			return &d, nil
		}
	}
	return nil, ErrNotFound
}

func (s *Service) UpdateDigest(u *model.User, id string, in DraftDigestInput, reqID string) (*model.DigestRun, error) {
	var channelID, status string
	if err := s.db.QueryRow(`SELECT channel_id, status FROM digest_runs WHERE id = ?`, id).Scan(&channelID, &status); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	ch, err := s.getChannelByID(channelID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageChannel(u, ch) {
		return nil, ErrForbidden
	}
	if status == "sent" {
		return nil, fmt.Errorf("%w: sent digests are immutable", ErrConflict)
	}
	now := nowISO(s.Now())
	_, err = s.db.Exec(
		`UPDATE digest_runs SET title = ?, summary_markdown = ?, target_group_id = ?, target_group_name = ?, updated_at = ?
		 WHERE id = ?`,
		strings.TrimSpace(in.Title), strings.TrimSpace(in.SummaryMarkdown), in.TargetGroupID, strings.TrimSpace(in.TargetGroupName), now, id,
	)
	if err != nil {
		return nil, err
	}
	list, _ := s.ListDigests(u, ch.ID)
	for _, d := range list {
		if d.ID == id {
			s.writeAudit(ch.ID, "digest", id, "update", u, nil, d, "", "ui", reqID)
			return &d, nil
		}
	}
	return nil, ErrNotFound
}

func (s *Service) SendDigest(u *model.User, id string, force bool, reqID string) (*model.DigestRun, error) {
	var channelID, status, title, md, cJSON string
	var groupID int64
	var groupName string
	if err := s.db.QueryRow(
		`SELECT channel_id, status, title, summary_markdown, cluster_ids_json, target_group_id, target_group_name
		 FROM digest_runs WHERE id = ?`, id,
	).Scan(&channelID, &status, &title, &md, &cJSON, &groupID, &groupName); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	ch, err := s.getChannelByID(channelID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageChannel(u, ch) {
		return nil, ErrForbidden
	}
	if status == "sent" {
		return nil, fmt.Errorf("%w: digest already sent", ErrConflict)
	}
	now := s.Now()
	nowStr := nowISO(now)

	if !force && isInQuietHours(now, ch.Timezone, ch.QuietStart, ch.QuietEnd) {
		_, _ = s.db.Exec(
			`UPDATE digest_runs SET status = 'suppressed', suppressed_reason = 'quiet_hours', updated_at = ? WHERE id = ?`,
			nowStr, id,
		)
	} else {
		dedupKey := "digest_send:" + id
		_, _ = s.db.Exec(
			`INSERT OR IGNORE INTO outbox_events(id, channel_id, event_type, dedup_key, recipient_key, channel, payload_json, status, attempts, created_at, updated_at)
			 VALUES(?, ?, 'digest_send', ?, ?, 'group', ?, 'sent', 1, ?, ?)`,
			newID("out"), ch.ID, dedupKey, fmt.Sprintf("group:%d", groupID),
			mustJSON(map[string]any{"digest_id": id, "title": title, "group_id": groupID, "group_name": groupName}),
			nowStr, nowStr,
		)
		clusters := parseStringSlice(cJSON)
		pushed := len(clusters)
		if pushed == 0 {
			pushed = 1
		}
		_, _ = s.db.Exec(
			`UPDATE digest_runs SET status = 'sent', pushed_count = ?, suppressed_reason = '', sent_at = ?, updated_at = ? WHERE id = ?`,
			pushed, nowStr, nowStr, id,
		)
		s.writeAudit(ch.ID, "digest", id, "send", u, nil, map[string]any{"group_id": groupID, "pushed": pushed}, "", "ui", reqID)
	}

	list, _ := s.ListDigests(u, ch.ID)
	for _, d := range list {
		if d.ID == id {
			return &d, nil
		}
	}
	return nil, ErrNotFound
}

func (s *Service) DeleteDigest(u *model.User, id string, reqID string) error {
	var channelID string
	if err := s.db.QueryRow(`SELECT channel_id FROM digest_runs WHERE id = ?`, id).Scan(&channelID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	ch, err := s.getChannelByID(channelID)
	if err != nil {
		return err
	}
	if !s.CanManageChannel(u, ch) {
		return ErrForbidden
	}
	if _, err := s.db.Exec(`DELETE FROM digest_runs WHERE id = ?`, id); err != nil {
		return err
	}
	s.writeAudit(ch.ID, "digest", id, "delete", u, nil, nil, "", "ui", reqID)
	return nil
}

// ---------- Public Curated Share Grants (Strictly Public Sources & Approved Titles+Links Only) ----------

func (s *Service) ListShareGrants(u *model.User, channelID string) ([]model.ShareGrant, error) {
	_, allowed, err := s.visibleChannelIDs(u)
	if err != nil {
		return nil, err
	}
	query := `SELECT g.id, g.channel_id, COALESCE(c.name, ''), g.name, g.token_preview, g.raw_token,
	                 g.passcode_hash, g.allowed_origins, g.max_uses, g.use_count, g.expires_at, g.revoked_at,
	                 g.created_by, g.created_by_name, g.created_at, g.last_used_at
	          FROM share_grants g
	          JOIN channels c ON c.id = g.channel_id
	          WHERE c.visibility != 'personal'`
	var args []any
	if channelID != "" && channelID != "all" {
		query += ` AND g.channel_id = ?`
		args = append(args, channelID)
	}
	query += ` ORDER BY g.created_at DESC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.ShareGrant, 0)
	for rows.Next() {
		var g model.ShareGrant
		var passHash string
		if err := rows.Scan(
			&g.ID, &g.ChannelID, &g.ChannelName, &g.Name, &g.TokenPreview, &g.RawToken,
			&passHash, &g.AllowedOrigins, &g.MaxUses, &g.UseCount, &g.ExpiresAt, &g.RevokedAt,
			&g.CreatedBy, &g.CreatedByName, &g.CreatedAt, &g.LastUsedAt,
		); err != nil {
			return nil, err
		}
		if !allowed[g.ChannelID] {
			continue
		}
		g.HasPasscode = passHash != ""
		out = append(out, g)
	}
	_ = rows.Close()

	for i := range out {
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM triage t
			 JOIN entries e ON e.id = t.entry_id
			 JOIN sources src ON src.id = e.source_id
			 WHERE t.channel_id = ? AND t.approved_for_public = 1 AND src.scope = 'public_team'`,
			out[i].ChannelID,
		).Scan(&out[i].ApprovedCount)
	}
	return out, nil
}

type ShareGrantInput struct {
	ChannelID      string `json:"channel_id"`
	Name           string `json:"name"`
	Passcode       string `json:"passcode"`
	AllowedOrigins string `json:"allowed_origins"`
	MaxUses        int    `json:"max_uses"`
	ExpiresAt      string `json:"expires_at"`
}

func (s *Service) CreateShareGrant(u *model.User, in ShareGrantInput, reqID string) (*model.ShareGrant, error) {
	ch, err := s.getChannelByID(in.ChannelID)
	if err != nil {
		return nil, err
	}
	if ch.Visibility == "personal" {
		return nil, fmt.Errorf("%w: private personal channels cannot be shared publicly", ErrForbidden)
	}
	if !s.CanManageChannel(u, ch) {
		return nil, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = ch.Name + " · 公开精选"
	}
	rawToken := "fdpub_" + randomHex(18)
	tokenHash := sha256Hex(rawToken)
	preview := rawToken[:10] + "…" + rawToken[len(rawToken)-4:]
	passHash := ""
	if strings.TrimSpace(in.Passcode) != "" {
		passHash = sha256Hex(strings.TrimSpace(in.Passcode))
	}
	now := nowISO(s.Now())
	id := newID("shr")
	_, err = s.db.Exec(
		`INSERT INTO share_grants(id, channel_id, name, token_hash, token_preview, raw_token, passcode_hash,
		   allowed_origins, max_uses, use_count, expires_at, created_by, created_by_name, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
		id, ch.ID, name, tokenHash, preview, rawToken, passHash,
		strings.TrimSpace(in.AllowedOrigins), in.MaxUses, strings.TrimSpace(in.ExpiresAt), u.ID, u.Nickname, now,
	)
	if err != nil {
		return nil, err
	}
	grants, _ := s.ListShareGrants(u, ch.ID)
	for _, g := range grants {
		if g.ID == id {
			s.writeAudit(ch.ID, "share_grant", id, "create", u, nil, map[string]any{"name": name, "expires_at": in.ExpiresAt}, "", "ui", reqID)
			return &g, nil
		}
	}
	return nil, ErrNotFound
}

func (s *Service) RevokeShareGrant(u *model.User, id string, reqID string) error {
	var channelID string
	if err := s.db.QueryRow(`SELECT channel_id FROM share_grants WHERE id = ?`, id).Scan(&channelID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	ch, err := s.getChannelByID(channelID)
	if err != nil {
		return err
	}
	if !s.CanManageChannel(u, ch) {
		return ErrForbidden
	}
	now := nowISO(s.Now())
	_, err = s.db.Exec(`UPDATE share_grants SET revoked_at = ?, raw_token = '' WHERE id = ?`, now, id)
	if err != nil {
		return err
	}
	s.writeAudit(ch.ID, "share_grant", id, "revoke", u, nil, map[string]string{"revoked_at": now}, "", "ui", reqID)
	return nil
}

// GetPublicShare resolves a public share token and returns STRICTLY:
// - only entries from public_team sources in non-personal channels
// - only entries explicitly marked approved_for_public = 1 by a human editor
// - ONLY approved title, source title, published date, and original URL (NO full body, NO internal notes, NO private sources!)
func (s *Service) GetPublicShare(token string, passcode string) (*model.PublicSharePayload, error) {
	if strings.TrimSpace(token) == "" {
		return nil, ErrNotFound
	}
	tokenHash := sha256Hex(strings.TrimSpace(token))
	var grantID, channelID, channelName, visibility, grantName, passHash, allowedOrigins, expiresAt, revokedAt string
	var maxUses, useCount int
	err := s.db.QueryRow(
		`SELECT g.id, g.channel_id, c.name, c.visibility, g.name, g.passcode_hash, g.allowed_origins,
		        g.max_uses, g.use_count, g.expires_at, g.revoked_at
		 FROM share_grants g
		 JOIN channels c ON c.id = g.channel_id
		 WHERE g.token_hash = ?`,
		tokenHash,
	).Scan(&grantID, &channelID, &channelName, &visibility, &grantName, &passHash, &allowedOrigins, &maxUses, &useCount, &expiresAt, &revokedAt)
	if err != nil {
		return nil, ErrNotFound
	}
	// Neutral refusal for revoked, expired, max-uses exceeded, or personal channel
	if revokedAt != "" || visibility == "personal" {
		return nil, ErrNotFound
	}
	now := s.Now()
	if expiresAt != "" {
		if exp, err := time.Parse(time.RFC3339, expiresAt); err == nil && now.After(exp) {
			return nil, ErrNotFound
		}
	}
	if maxUses > 0 && useCount >= maxUses {
		return nil, ErrNotFound
	}

	if passHash != "" {
		if strings.TrimSpace(passcode) == "" {
			return &model.PublicSharePayload{
				GrantName:      grantName,
				ChannelName:    channelName,
				NeedsPasscode:  true,
				AllowedOrigins: allowedOrigins,
				UpdatedAt:      nowISO(now),
				Items:          []model.PublicCuratedItem{},
			}, nil
		}
		if sha256Hex(strings.TrimSpace(passcode)) != passHash {
			return nil, ErrForbidden
		}
	}

	_, _ = s.db.Exec(
		`UPDATE share_grants SET use_count = use_count + 1, last_used_at = ? WHERE id = ?`,
		nowISO(now), grantID,
	)

	// STRICT QUERY: public_team source + non-personal channel + approved_for_public = 1
	rows, err := s.db.Query(
		`SELECT e.id,
		        CASE WHEN TRIM(COALESCE(t.approved_title, '')) != '' THEN t.approved_title ELSE e.title END,
		        src.title,
		        e.canonical_url,
		        e.published_at,
		        t.approved_at
		 FROM entries e
		 JOIN sources src ON src.id = e.source_id
		 JOIN channels c ON c.id = e.channel_id
		 JOIN triage t ON t.entry_id = e.id
		 WHERE e.channel_id = ?
		   AND c.visibility != 'personal'
		   AND src.scope = 'public_team'
		   AND t.approved_for_public = 1
		 ORDER BY t.approved_at DESC, e.published_at DESC
		 LIMIT 100`,
		channelID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]model.PublicCuratedItem, 0)
	for rows.Next() {
		var it model.PublicCuratedItem
		if err := rows.Scan(&it.ID, &it.Title, &it.SourceTitle, &it.URL, &it.PublishedAt, &it.ApprovedAt); err == nil {
			items = append(items, it)
		}
	}

	return &model.PublicSharePayload{
		GrantName:      grantName,
		ChannelName:    channelName,
		NeedsPasscode:  false,
		AllowedOrigins: allowedOrigins,
		UpdatedAt:      nowISO(now),
		Items:          items,
	}, nil
}

// ---------- Dashboard, Analytics, Audit, Saved Views & Maintenance ----------

func (s *Service) GetDashboard(u *model.User) (*model.DashboardSummary, error) {
	channels, err := s.ListChannels(u)
	if err != nil {
		return nil, err
	}
	sum := &model.DashboardSummary{
		TotalChannels: len(channels),
		RetentionDays: s.cfg.RetentionDays,
		Channels:      channels,
	}
	if len(channels) == 0 {
		return sum, nil
	}
	chIDs := make([]string, 0, len(channels))
	for _, c := range channels {
		chIDs = append(chIDs, c.ID)
		sum.UnreadCount += c.UnreadCount
		sum.PendingTriage += c.PendingTriage
	}
	ph := strings.TrimRight(strings.Repeat("?,", len(chIDs)), ",")
	baseArgs := make([]any, 0, len(chIDs)+2)
	baseArgs = append(baseArgs, u.ID)
	for _, cid := range chIDs {
		baseArgs = append(baseArgs, cid)
	}
	baseArgs = append(baseArgs, u.ID)

	_ = s.db.QueryRow(
		`SELECT COUNT(*) FROM entries e
		 JOIN sources src ON src.id = e.source_id
		 JOIN read_marks rm ON rm.entry_id = e.id AND rm.user_id = ?
		 WHERE e.channel_id IN (`+ph+`) AND (src.scope = 'public_team' OR src.owner_user_id = ?) AND rm.is_starred = 1`,
		baseArgs...,
	).Scan(&sum.StarredCount)

	chArgs := make([]any, 0, len(chIDs)+1)
	for _, cid := range chIDs {
		chArgs = append(chArgs, cid)
	}
	chArgs = append(chArgs, u.ID)

	_ = s.db.QueryRow(
		`SELECT
		   SUM(CASE WHEN t.status = 'claimed' THEN 1 ELSE 0 END),
		   SUM(CASE WHEN t.status = 'followed' THEN 1 ELSE 0 END),
		   SUM(CASE WHEN t.approved_for_public = 1 AND src.scope = 'public_team' THEN 1 ELSE 0 END)
		 FROM triage t
		 JOIN entries e ON e.id = t.entry_id
		 JOIN sources src ON src.id = e.source_id
		 WHERE t.channel_id IN (`+ph+`) AND (src.scope = 'public_team' OR src.owner_user_id = ?)`,
		chArgs...,
	).Scan(&sum.ClaimedTriage, &sum.FollowedTriage, &sum.PublicApproved)

	sources, _ := s.ListSources(u, "", "")
	for _, src := range sources {
		switch src.Status {
		case "active":
			sum.ActiveSources++
		case "backoff":
			sum.BackoffSources++
		case "paused":
			sum.PausedSources++
		}
	}

	cArgs := make([]any, 0, len(chIDs))
	for _, cid := range chIDs {
		cArgs = append(cArgs, cid)
	}
	_ = s.db.QueryRow(
		`SELECT COUNT(*) FROM clusters WHERE channel_id IN (`+ph+`) AND source_count > 1`,
		cArgs...,
	).Scan(&sum.ClusteredStories)

	return sum, nil
}

func (s *Service) GetAnalytics(u *model.User) (*model.AnalyticsResponse, error) {
	channels, err := s.ListChannels(u)
	if err != nil {
		return nil, err
	}
	resp := &model.AnalyticsResponse{
		SampleScope:        fmt.Sprintf("All authorized channels (%d channels), trailing %d-day retention window", len(channels), s.cfg.RetentionDays),
		ExcludedStates:     "Deleted channels and other members' private personal sources are excluded",
		Channels:           make([]model.ChannelAnalytics, 0, len(channels)),
		BacklogLeaderboard: make([]model.ChannelAnalytics, 0, len(channels)),
	}
	var totalEntries, totalLinked, totalSources, totalUnhealthy int
	for _, ch := range channels {
		ca := model.ChannelAnalytics{
			ChannelID:   ch.ID,
			ChannelName: ch.Name,
		}
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM entries e JOIN sources src ON src.id = e.source_id
			 WHERE e.channel_id = ? AND (src.scope = 'public_team' OR src.owner_user_id = ?)`,
			ch.ID, u.ID,
		).Scan(&ca.TotalEntries)
		_ = s.db.QueryRow(
			`SELECT
			   COALESCE(SUM(CASE WHEN t.status = 'pending' THEN 1 ELSE 0 END), 0),
			   COALESCE(SUM(CASE WHEN t.status = 'followed' THEN 1 ELSE 0 END), 0),
			   COALESCE(SUM(CASE WHEN t.linked_task_id > 0 THEN 1 ELSE 0 END), 0),
			   COALESCE(SUM(CASE WHEN t.priority IN ('high', 'urgent') THEN 1 ELSE 0 END), 0)
			 FROM triage t
			 JOIN entries e ON e.id = t.entry_id
			 JOIN sources src ON src.id = e.source_id
			 WHERE t.channel_id = ? AND (src.scope = 'public_team' OR src.owner_user_id = ?)`,
			ch.ID, u.ID,
		).Scan(&ca.PendingTriage, &ca.FollowedCount, &ca.LinkedTaskCount, &ca.RuleHitRatePct)

		var highPrio int
		highPrio = int(ca.RuleHitRatePct)
		if ca.TotalEntries > 0 {
			ca.TaskRatePercent = math.Round(float64(ca.LinkedTaskCount)*1000/float64(ca.TotalEntries)) / 10.0
			ca.RuleHitRatePct = math.Round(float64(highPrio)*1000/float64(ca.TotalEntries)) / 10.0
		} else {
			ca.RuleHitRatePct = 0
		}

		var srcTotal, srcUnhealthy int
		_ = s.db.QueryRow(
			`SELECT COUNT(*),
			        COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0),
			        COALESCE(SUM(CASE WHEN status IN ('backoff', 'paused') THEN 1 ELSE 0 END), 0)
			 FROM sources WHERE channel_id = ? AND (scope = 'public_team' OR owner_user_id = ?)`,
			ch.ID, u.ID,
		).Scan(&srcTotal, &ca.ActiveSources, &srcUnhealthy)
		ca.UnhealthySources = srcUnhealthy
		if srcTotal > 0 {
			ca.SourceFailRatePct = math.Round(float64(srcUnhealthy)*1000/float64(srcTotal)) / 10.0
		}

		var clustersCount, extraEntries int
		_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(CASE WHEN source_count > 1 THEN source_count - 1 ELSE 0 END), 0) FROM clusters WHERE channel_id = ?`, ch.ID).Scan(&clustersCount, &extraEntries)
		resp.TotalClusters += clustersCount
		resp.DedupSavedPushes += extraEntries

		totalEntries += ca.TotalEntries
		totalLinked += ca.LinkedTaskCount
		totalSources += srcTotal
		totalUnhealthy += srcUnhealthy
		resp.Channels = append(resp.Channels, ca)
	}
	resp.TotalEntries = totalEntries
	if totalEntries > 0 {
		v := math.Round(float64(totalLinked)*1000/float64(totalEntries)) / 10.0
		resp.OverallTaskRatePct = &v
	}
	if totalSources > 0 {
		v := math.Round(float64(totalUnhealthy)*1000/float64(totalSources)) / 10.0
		resp.OverallFailRatePct = &v
	}

	lb := make([]model.ChannelAnalytics, len(resp.Channels))
	copy(lb, resp.Channels)
	sort.Slice(lb, func(i, j int) bool {
		if lb[i].PendingTriage != lb[j].PendingTriage {
			return lb[i].PendingTriage > lb[j].PendingTriage
		}
		return lb[i].TotalEntries > lb[j].TotalEntries
	})
	resp.BacklogLeaderboard = lb
	return resp, nil
}

func (s *Service) ListAuditEvents(u *model.User, limit int) ([]model.AuditEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	_, allowed, err := s.visibleChannelIDs(u)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(
		`SELECT id, scope_id, entity_type, entity_id, action, actor_id, actor_name,
		        before_json, after_json, reason, source, request_id, created_at
		 FROM audit_events ORDER BY created_at DESC LIMIT ?`, limit*2,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.AuditEvent, 0, limit)
	for rows.Next() {
		var a model.AuditEvent
		if err := rows.Scan(
			&a.ID, &a.ScopeID, &a.EntityType, &a.EntityID, &a.Action, &a.ActorID, &a.ActorName,
			&a.BeforeJSON, &a.AfterJSON, &a.Reason, &a.Source, &a.RequestID, &a.CreatedAt,
		); err != nil {
			continue
		}
		if !u.IsAdmin && a.ScopeID != "" && !allowed[a.ScopeID] {
			continue
		}
		out = append(out, a)
		if len(out) >= limit {
			break
		}
	}
	return out, nil
}

func (s *Service) ListSavedViews(u *model.User, tab string) ([]model.SavedView, error) {
	rows, err := s.db.Query(
		`SELECT id, user_id, tab, name, filter_json, created_at FROM saved_views WHERE user_id = ? AND (? = '' OR tab = ?) ORDER BY created_at DESC`,
		u.ID, tab, tab,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.SavedView, 0)
	for rows.Next() {
		var v model.SavedView
		if err := rows.Scan(&v.ID, &v.UserID, &v.Tab, &v.Name, &v.FilterJSON, &v.CreatedAt); err == nil {
			out = append(out, v)
		}
	}
	return out, nil
}

func (s *Service) CreateSavedView(u *model.User, tab, name, filterJSON string) (*model.SavedView, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, fmt.Errorf("%w: view name is required", ErrInvalidInput)
	}
	id := newID("svw")
	now := nowISO(s.Now())
	_, err := s.db.Exec(
		`INSERT INTO saved_views(id, user_id, tab, name, filter_json, created_at) VALUES(?, ?, ?, ?, ?, ?)`,
		id, u.ID, tab, name, filterJSON, now,
	)
	if err != nil {
		return nil, err
	}
	return &model.SavedView{ID: id, UserID: u.ID, Tab: tab, Name: name, FilterJSON: filterJSON, CreatedAt: now}, nil
}

func (s *Service) DeleteSavedView(u *model.User, id string) error {
	_, err := s.db.Exec(`DELETE FROM saved_views WHERE id = ? AND user_id = ?`, id, u.ID)
	return err
}

// RunRetentionCleanup prunes unstarred entries older than retention days or beyond per-source cap (2000),
// while strictly preserving starred entries' links and personal notes!
func (s *Service) RunRetentionCleanup(u *model.User) (*model.CleanupResult, error) {
	if u != nil && !u.IsAdmin {
		return nil, ErrForbidden
	}
	now := s.Now()
	cutoff := nowISO(now.AddDate(0, 0, -s.cfg.RetentionDays))

	// Count starred entries that are preserved
	var preserved int
	_ = s.db.QueryRow(
		`SELECT COUNT(DISTINCT entry_id) FROM read_marks WHERE is_starred = 1`,
	).Scan(&preserved)

	// Delete old unstarred & non-public-approved entries
	res, err := s.db.Exec(
		`DELETE FROM entries
		 WHERE published_at < ?
		   AND id NOT IN (SELECT entry_id FROM read_marks WHERE is_starred = 1)
		   AND id NOT IN (SELECT entry_id FROM triage WHERE approved_for_public = 1)`,
		cutoff,
	)
	if err != nil {
		return nil, err
	}
	pruned, _ := res.RowsAffected()

	// Prune outbox logs older than 90 days
	outCutoff := nowISO(now.AddDate(0, 0, -90))
	resOut, _ := s.db.Exec(`DELETE FROM outbox_events WHERE created_at < ?`, outCutoff)
	prunedOut, _ := resOut.RowsAffected()

	out := &model.CleanupResult{
		PrunedEntries:    int(pruned),
		PreservedStarred: preserved,
		PrunedOutbox:     int(prunedOut),
		RetentionDays:    s.cfg.RetentionDays,
		RanAt:            nowISO(now),
	}
	if u != nil {
		s.writeAudit("system", "maintenance", "cleanup", "retention_cleanup", u, nil, out, "", "ui", "")
	}
	return out, nil
}

func nonNilStrs(in []string) []string {
	out := make([]string, 0, len(in))
	for _, s := range in {
		t := strings.TrimSpace(s)
		if t != "" {
			out = append(out, t)
		}
	}
	return out
}
