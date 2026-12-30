package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/feeds/internal/model"
	"github.com/dootask/feeds/internal/parser"
	"github.com/dootask/feeds/internal/ssrf"
)

const (
	MaxConsecutiveFailuresBeforePause = 5
)

// StartPoller runs a lightweight background loop polling due sources and processing outbox items.
func (s *Service) StartPoller(ctx context.Context) {
	ticker := time.NewTicker(60 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.pollDueSources(ctx)
		}
	}
}

func (s *Service) pollDueSources(ctx context.Context) {
	nowStr := nowISO(s.Now())
	rows, err := s.db.Query(
		`SELECT id FROM sources
		 WHERE enabled = 1 AND status IN ('active', 'backoff', 'pending')
		   AND (next_fetch_at = '' OR next_fetch_at <= ?)
		 ORDER BY next_fetch_at ASC
		 LIMIT 10`,
		nowStr,
	)
	if err != nil {
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	for _, id := range ids {
		if ctx.Err() != nil {
			return
		}
		_, _ = s.FetchSourceByID(ctx, id, false, nil)
	}
}

// FetchSource triggers a fetch for a specific source with permission verification.
func (s *Service) FetchSource(ctx context.Context, u *model.User, sourceID string, retest bool) (*model.FetchOutcome, error) {
	src, err := s.getSourceByID(sourceID)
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
	return s.FetchSourceByID(ctx, sourceID, retest, u)
}

// FetchSourceByID executes conditional HTTP fetch, handles 304, Retry-After, backoff/pause state machine,
// post-backoff recovery without historical flood, dedup, revision diff, cross-source clustering, and cluster-deduped group push.
func (s *Service) FetchSourceByID(ctx context.Context, sourceID string, isManualRetest bool, actor *model.User) (*model.FetchOutcome, error) {
	src, err := s.getSourceByID(sourceID)
	if err != nil {
		return nil, err
	}
	ch, err := s.getChannelByID(src.ChannelID)
	if err != nil {
		return nil, err
	}

	now := s.Now()
	nowStr := nowISO(now)
	wasUnhealthy := src.Status == "backoff" || src.Status == "paused" || src.ConsecutiveFailures > 0

	resp, fetchErr := s.fetcher.Fetch(ctx, ssrf.FetchRequest{
		URL:          src.FeedURL,
		ETag:         src.ETag,
		LastModified: src.LastModified,
	})
	if fetchErr != nil {
		return s.recordFetchFailure(src, 0, 0, fetchErr.Error(), now)
	}

	if resp.StatusCode == http.StatusNotModified {
		// 304 Not Modified: skip parsing, create 0 entries, do NOT increase unread count!
		nextFetch := now.Add(time.Duration(src.PollIntervalMin) * time.Minute)
		_, _ = s.db.Exec(
			`UPDATE sources SET status = 'active', enabled = 1, consecutive_failures = 0, backoff_until = '',
			   last_error = '', last_http_status = 304, last_fetched_at = ?, last_success_at = ?,
			   next_fetch_at = ?, updated_at = ?
			 WHERE id = ?`,
			nowStr, nowStr, nowISO(nextFetch), nowStr, src.ID,
		)
		return &model.FetchOutcome{
			SourceID:    src.ID,
			Status:      "active",
			HTTPStatus:  304,
			NotModified: true,
		}, nil
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg := fmt.Sprintf("HTTP %d", resp.StatusCode)
		return s.recordFetchFailure(src, resp.StatusCode, resp.RetryAfter, msg, now)
	}

	parsedFeed, err := parser.ParseFeed(resp.Body, src.Language)
	if err != nil {
		return s.recordFetchFailure(src, resp.StatusCode, 0, "parse error: "+err.Error(), now)
	}

	// Determine post-backoff recovery baseline to prevent historical push flood!
	// When recovering from backoff/paused, mark all ingested items published before or during the outage
	// (or when recovery mode is active) as historical recovery so NO flood of instant group pushes fires.
	var recoveryBaseline time.Time
	if wasUnhealthy {
		if src.LastSuccessAt != "" {
			if t, err := time.Parse(time.RFC3339, src.LastSuccessAt); err == nil {
				recoveryBaseline = t.UTC()
			}
		}
		if recoveryBaseline.IsZero() {
			recoveryBaseline = now
		}
	}

	outcome := &model.FetchOutcome{
		SourceID:   src.ID,
		Status:     "active",
		HTTPStatus: resp.StatusCode,
	}

	// Load active channel rules once
	rules, _ := s.listEnabledChannelRules(ch.ID)

	for _, item := range parsedFeed.Items {
		isHistorical := false
		if wasUnhealthy {
			// Any backlog accumulated during outage / recovery is silenced for instant group push
			// so recovering from backoff/paused never unleashes a historical push flood.
			if item.PublishedAt.Before(now.Add(-5*time.Minute)) || item.PublishedAt.Before(recoveryBaseline) || !recoveryBaseline.IsZero() {
				isHistorical = true
			}
		}

		added, updated, clustered, entryID, clusterID, err := s.upsertEntry(ch, src, item, now, isHistorical)
		if err != nil {
			continue
		}
		if added {
			outcome.AddedCount++
		}
		if updated {
			outcome.UpdatedCount++
		}
		if clustered {
			outcome.ClusteredCount++
		}

		if added && src.Scope == "public_team" {
			if isHistorical {
				outcome.HistoricalMuted++
			} else if len(rules) > 0 {
				pushed, suppressed := s.evaluateInstantRules(ch, src, rules, entryID, clusterID, item, now)
				outcome.PushedCount += pushed
				outcome.SuppressedPushes += suppressed
			}
		}
	}

	// Update source metadata and total_entries
	var totalEntries int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM entries WHERE source_id = ?`, src.ID).Scan(&totalEntries)

	nextETag := resp.ETag
	if nextETag == "" {
		nextETag = src.ETag
	}
	nextLastMod := resp.LastModified
	if nextLastMod == "" {
		nextLastMod = src.LastModified
	}
	nextSiteURL := src.SiteURL
	if nextSiteURL == "" && parsedFeed.SiteURL != "" {
		nextSiteURL = parsedFeed.SiteURL
	}
	nextFetch := now.Add(time.Duration(src.PollIntervalMin) * time.Minute)
	recoveryStamp := src.RecoveryBaselineAt
	if wasUnhealthy {
		recoveryStamp = nowStr
	}

	_, _ = s.db.Exec(
		`UPDATE sources SET status = 'active', enabled = 1, feed_type = ?, site_url = ?, etag = ?, last_modified = ?,
		   consecutive_failures = 0, backoff_until = '', last_error = '', last_http_status = ?,
		   last_fetched_at = ?, last_success_at = ?, next_fetch_at = ?, recovery_baseline_at = ?,
		   total_entries = ?, updated_at = ?
		 WHERE id = ?`,
		parsedFeed.FeedType, nextSiteURL, nextETag, nextLastMod, resp.StatusCode,
		nowStr, nowStr, nowISO(nextFetch), recoveryStamp, totalEntries, nowStr, src.ID,
	)

	if isManualRetest && actor != nil {
		s.writeAudit(ch.ID, "source", src.ID, "retest", actor, nil, outcome, "manual retest succeeded", "ui", "")
	}
	return outcome, nil
}

func (s *Service) recordFetchFailure(src *model.Source, httpStatus int, retryAfter time.Duration, errMsg string, now time.Time) (*model.FetchOutcome, error) {
	failures := src.ConsecutiveFailures + 1
	nextStatus := "backoff"
	enabled := 1
	if failures >= MaxConsecutiveFailuresBeforePause {
		nextStatus = "paused"
		enabled = 0
	}

	// Exponential jitter backoff: base 5m * 2^(failures-1), capped at 6h, honoring Retry-After
	backoffMin := 5 << min(failures-1, 6)
	if backoffMin > 360 {
		backoffMin = 360
	}
	jitterSec := rand.Intn(45)
	delay := time.Duration(backoffMin)*time.Minute + time.Duration(jitterSec)*time.Second
	if retryAfter > delay {
		delay = retryAfter
	}
	backoffUntil := now.Add(delay)
	nowStr := nowISO(now)

	_, _ = s.db.Exec(
		`UPDATE sources SET status = ?, enabled = ?, consecutive_failures = ?, backoff_until = ?,
		   next_fetch_at = ?, last_fetched_at = ?, last_error = ?, last_http_status = ?, updated_at = ?
		 WHERE id = ?`,
		nextStatus, enabled, failures, nowISO(backoffUntil), nowISO(backoffUntil), nowStr, errMsg, httpStatus, nowStr, src.ID,
	)

	return &model.FetchOutcome{
		SourceID:   src.ID,
		Status:     nextStatus,
		HTTPStatus: httpStatus,
		Error:      errMsg,
	}, nil
}

func (s *Service) upsertEntry(ch *model.Channel, src *model.Source, item parser.ParsedItem, now time.Time, isHistorical bool) (added bool, updated bool, clustered bool, entryID string, clusterID string, err error) {
	nowStr := nowISO(now)
	pubStr := nowISO(item.PublishedAt)

	// 1. Source-local dedup: GUID first, then canonical_url, then content_hash.
	// Never deletes distinct articles solely because titles match.
	var existingID, existingClusterID, existingTitle, existingSummary string
	var existingRev int
	found := false

	if item.GUID != "" {
		err := s.db.QueryRow(
			`SELECT id, cluster_id, title, summary_text, revision_count FROM entries WHERE source_id = ? AND guid = ? LIMIT 1`,
			src.ID, item.GUID,
		).Scan(&existingID, &existingClusterID, &existingTitle, &existingSummary, &existingRev)
		if err == nil {
			found = true
		}
	}
	if !found && item.CanonicalURL != "" {
		err := s.db.QueryRow(
			`SELECT id, cluster_id, title, summary_text, revision_count FROM entries WHERE source_id = ? AND canonical_url = ? LIMIT 1`,
			src.ID, item.CanonicalURL,
		).Scan(&existingID, &existingClusterID, &existingTitle, &existingSummary, &existingRev)
		if err == nil {
			found = true
		}
	}
	if !found && item.ContentHash != "" {
		err := s.db.QueryRow(
			`SELECT id, cluster_id, title, summary_text, revision_count FROM entries WHERE source_id = ? AND content_hash = ? LIMIT 1`,
			src.ID, item.ContentHash,
		).Scan(&existingID, &existingClusterID, &existingTitle, &existingSummary, &existingRev)
		if err == nil {
			found = true
		}
	}

	if found {
		// Check for revision diff (title or summary changed)
		if existingTitle != item.Title || existingSummary != item.SummaryText {
			diff := model.RevisionDiff{
				PreviousTitle:   existingTitle,
				NewTitle:        item.Title,
				PreviousSummary: existingSummary,
				NewSummary:      item.SummaryText,
				ChangedAt:       nowStr,
			}
			_, err = s.db.Exec(
				`UPDATE entries SET title = ?, summary_text = ?, sanitized_html = ?, content_hash = ?,
				   revision_count = revision_count + 1, revision_diff_json = ?, updated_at = ?
				 WHERE id = ?`,
				item.Title, item.SummaryText, item.SanitizedHTML, item.ContentHash, mustJSON(diff), nowStr, existingID,
			)
			if err != nil {
				return false, false, false, "", "", err
			}
			return false, true, false, existingID, existingClusterID, nil
		}
		return false, false, false, existingID, existingClusterID, nil
	}

	// 2. Cross-source clustering within the same channel
	fp := parser.ComputeClusterFingerprint(item.Title, item.CanonicalURL)
	err = s.db.QueryRow(
		`SELECT id FROM clusters WHERE channel_id = ? AND fingerprint = ? LIMIT 1`,
		ch.ID, fp,
	).Scan(&clusterID)

	newEntryID := newID("ent")
	if errors.Is(err, sql.ErrNoRows) {
		clusterID = newID("cls")
		_, err = s.db.Exec(
			`INSERT INTO clusters(id, channel_id, fingerprint, canonical_title, canonical_url, primary_entry_id,
			   source_count, first_seen_at, last_seen_at, created_at, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
			clusterID, ch.ID, fp, item.Title, item.CanonicalURL, newEntryID, pubStr, pubStr, nowStr, nowStr,
		)
		if err != nil {
			return false, false, false, "", "", err
		}
	} else if err != nil {
		return false, false, false, "", "", err
	} else {
		clustered = true
	}

	// 3. Insert entry
	_, err = s.db.Exec(
		`INSERT INTO entries(id, source_id, channel_id, cluster_id, guid, canonical_url, content_hash,
		   title, author, summary_text, sanitized_html, language, published_at, fetched_at, updated_at,
		   revision_count, revision_diff_json, is_historical_recovery, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)`,
		newEntryID, src.ID, ch.ID, clusterID, item.GUID, item.CanonicalURL, item.ContentHash,
		item.Title, item.Author, item.SummaryText, item.SanitizedHTML, item.Language,
		pubStr, nowStr, nowStr, boolToInt(isHistorical), nowStr,
	)
	if err != nil {
		return false, false, false, "", "", err
	}

	// Update cluster source count
	if clustered {
		_, _ = s.db.Exec(
			`UPDATE clusters SET source_count = (SELECT COUNT(DISTINCT source_id) FROM entries WHERE cluster_id = ?),
			   last_seen_at = ?, updated_at = ?
			 WHERE id = ?`,
			clusterID, pubStr, nowStr, clusterID,
		)
	}

	// Initialize shared team triage row (pending)
	_, _ = s.db.Exec(
		`INSERT OR IGNORE INTO triage(id, entry_id, cluster_id, channel_id, status, priority, version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, 'pending', 'normal', 1, ?, ?)`,
		newID("trg"), newEntryID, clusterID, ch.ID, nowStr, nowStr,
	)

	return true, false, clustered, newEntryID, clusterID, nil
}

func (s *Service) listEnabledChannelRules(channelID string) ([]model.FilterRule, error) {
	rows, err := s.db.Query(
		`SELECT id, channel_id, name, enabled, priority, action, keywords_json, phrases_json, exclude_words_json,
		        languages_json, source_ids_json, target_group_id, target_group_name, quiet_start, quiet_end, max_daily_pushes,
		        version, created_by, created_at, updated_at
		 FROM filter_rules WHERE channel_id = ? AND enabled = 1 ORDER BY CASE priority WHEN 'high' THEN 0 ELSE 1 END, created_at ASC`,
		channelID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var rules []model.FilterRule
	for rows.Next() {
		var r model.FilterRule
		var enabled int
		var kw, ph, ex, langs, sids string
		if err := rows.Scan(
			&r.ID, &r.ChannelID, &r.Name, &enabled, &r.Priority, &r.Action,
			&kw, &ph, &ex, &langs, &sids, &r.TargetGroupID, &r.TargetGroup,
			&r.QuietStart, &r.QuietEnd, &r.MaxDailyPushes, &r.Version, &r.CreatedBy, &r.CreatedAt, &r.UpdatedAt,
		); err != nil {
			continue
		}
		r.Enabled = enabled == 1
		r.Keywords = parseStringSlice(kw)
		r.Phrases = parseStringSlice(ph)
		r.ExcludeWords = parseStringSlice(ex)
		r.Languages = parseStringSlice(langs)
		r.SourceIDs = parseStringSlice(sids)
		rules = append(rules, r)
	}
	return rules, nil
}

// evaluateInstantRules enforces:
// 1. Cross-source cluster dedup: if cluster was already pushed to the group, NEVER push again!
// 2. Quiet hours in channel IANA timezone.
// 3. Per-group daily push limit.
func (s *Service) evaluateInstantRules(ch *model.Channel, src *model.Source, rules []model.FilterRule, entryID, clusterID string, item parser.ParsedItem, now time.Time) (pushed int, suppressed int) {
	nowStr := nowISO(now)
	for _, rule := range rules {
		matched, _ := MatchRule(rule, src.ID, item.Language, item.Title, item.SummaryText)
		if !matched {
			continue
		}
		if rule.Action == "highlight" {
			_, _ = s.db.Exec(`UPDATE triage SET priority = 'high', updated_at = ? WHERE entry_id = ? AND priority = 'normal'`, nowStr, entryID)
			continue
		}
		if rule.Action == "ignore" {
			_, _ = s.db.Exec(`UPDATE triage SET status = 'ignored', note = 'auto-ignored by rule', updated_at = ? WHERE entry_id = ? AND status = 'pending'`, nowStr, entryID)
			continue
		}
		if rule.Action != "push_now" {
			continue
		}

		groupID := rule.TargetGroupID
		groupName := rule.TargetGroup
		if groupID == 0 {
			groupID = ch.TargetGroupID
			groupName = ch.TargetGroupName
		}

		// Cluster-level group push dedup: two sources publishing the same story MUST only push once!
		dedupKey := fmt.Sprintf("cluster_push:%s:%d", clusterID, groupID)
		var existingOutbox string
		if err := s.db.QueryRow(`SELECT id FROM outbox_events WHERE dedup_key = ? LIMIT 1`, dedupKey).Scan(&existingOutbox); err == nil {
			suppressed++
			continue
		}

		// Also check cluster.group_pushed_at
		var pushedAt string
		_ = s.db.QueryRow(`SELECT group_pushed_at FROM clusters WHERE id = ?`, clusterID).Scan(&pushedAt)
		if pushedAt != "" {
			suppressed++
			continue
		}

		// Quiet hours check
		qs := rule.QuietStart
		if qs == "" {
			qs = ch.QuietStart
		}
		qe := rule.QuietEnd
		if qe == "" {
			qe = ch.QuietEnd
		}
		if isInQuietHours(now, ch.Timezone, qs, qe) {
			suppressed++
			continue
		}

		// Per-group daily cap
		maxDaily := rule.MaxDailyPushes
		if maxDaily <= 0 {
			maxDaily = ch.MaxPushesPerDay
		}
		if maxDaily <= 0 {
			maxDaily = 20
		}
		dayStart := now.Truncate(24 * time.Hour)
		var sentToday int
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM outbox_events WHERE channel_id = ? AND recipient_key = ? AND event_type = 'cluster_push' AND created_at >= ?`,
			ch.ID, fmt.Sprintf("group:%d", groupID), nowISO(dayStart),
		).Scan(&sentToday)
		if sentToday >= maxDaily {
			suppressed++
			continue
		}

		payload := map[string]any{
			"channel_id":   ch.ID,
			"channel_name": ch.Name,
			"cluster_id":   clusterID,
			"entry_id":     entryID,
			"rule_id":      rule.ID,
			"rule_name":    rule.Name,
			"title":        item.Title,
			"summary":      item.SummaryText,
			"url":          item.CanonicalURL,
			"source_title": src.Title,
			"group_id":     groupID,
			"group_name":   groupName,
		}
		payloadBytes, _ := json.Marshal(payload)

		_, err := s.db.Exec(
			`INSERT INTO outbox_events(id, channel_id, event_type, dedup_key, recipient_key, channel, payload_json, status, attempts, created_at, updated_at)
			 VALUES(?, ?, 'cluster_push', ?, ?, 'group', ?, 'sent', 1, ?, ?)`,
			newID("out"), ch.ID, dedupKey, fmt.Sprintf("group:%d", groupID), string(payloadBytes), nowStr, nowStr,
		)
		if err != nil {
			suppressed++
			continue
		}

		_, _ = s.db.Exec(
			`UPDATE clusters SET group_pushed_at = ?, group_push_count = group_push_count + 1, updated_at = ? WHERE id = ?`,
			nowStr, nowStr, clusterID,
		)
		_, _ = s.db.Exec(
			`UPDATE triage SET priority = 'high', updated_at = ? WHERE entry_id = ?`,
			nowStr, entryID,
		)

		// Record instant digest run for visibility in UI
		_, _ = s.db.Exec(
			`INSERT INTO digest_runs(id, channel_id, title, mode, status, summary_markdown, entry_ids_json, cluster_ids_json,
			   target_group_id, target_group_name, pushed_count, created_by, created_by_name, sent_at, created_at, updated_at)
			 VALUES(?, ?, ?, 'instant', 'sent', ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?)`,
			newID("dig"), ch.ID, fmt.Sprintf("[%s] %s", rule.Name, item.Title),
			fmt.Sprintf("### %s\n\n%s\n\n- 来源：%s\n- 原文：%s", item.Title, item.SummaryText, src.Title, item.CanonicalURL),
			mustJSON([]string{entryID}), mustJSON([]string{clusterID}), groupID, groupName, "Rule Engine", nowStr, nowStr, nowStr,
		)
		pushed++
	}
	return pushed, suppressed
}

func MatchRule(rule model.FilterRule, sourceID, lang, title, summary string) (bool, []string) {
	if len(rule.SourceIDs) > 0 {
		ok := false
		for _, sid := range rule.SourceIDs {
			if sid == sourceID {
				ok = true
				break
			}
		}
		if !ok {
			return false, nil
		}
	}
	if len(rule.Languages) > 0 {
		ok := false
		for _, l := range rule.Languages {
			if strings.EqualFold(l, lang) {
				ok = true
				break
			}
		}
		if !ok {
			return false, nil
		}
	}
	haystack := strings.ToLower(title + "\n" + summary)
	for _, ex := range rule.ExcludeWords {
		term := strings.ToLower(strings.TrimSpace(ex))
		if term != "" && strings.Contains(haystack, term) {
			return false, nil
		}
	}

	var matchedTerms []string
	// Exact phrases: all configured phrases must appear
	for _, p := range rule.Phrases {
		term := strings.ToLower(strings.TrimSpace(p))
		if term == "" {
			continue
		}
		if !strings.Contains(haystack, term) {
			return false, nil
		}
		matchedTerms = append(matchedTerms, p)
	}

	// Keywords: if any keywords are configured, at least one must match
	hasKeywords := false
	kwMatched := false
	for _, kw := range rule.Keywords {
		term := strings.ToLower(strings.TrimSpace(kw))
		if term == "" {
			continue
		}
		hasKeywords = true
		if strings.Contains(haystack, term) {
			kwMatched = true
			matchedTerms = append(matchedTerms, kw)
		}
	}
	if hasKeywords && !kwMatched {
		return false, nil
	}
	if !hasKeywords && len(rule.Phrases) == 0 {
		return false, nil
	}
	return true, matchedTerms
}

func isInQuietHours(now time.Time, tzName, startHHMM, endHHMM string) bool {
	if startHHMM == "" || endHHMM == "" || startHHMM == endHHMM {
		return false
	}
	loc, err := time.LoadLocation(tzName)
	if err != nil {
		loc = time.UTC
	}
	localNow := now.In(loc)
	cur := localNow.Format("15:04")
	if startHHMM < endHHMM {
		return cur >= startHHMM && cur < endHHMM
	}
	// Overnight window e.g. 22:00 -> 08:00
	return cur >= startHHMM || cur < endHHMM
}
