package repo

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/dootask/errors/internal/fingerprint"
	"github.com/dootask/errors/internal/model"
	"github.com/dootask/errors/internal/redact"
	"github.com/dootask/errors/internal/sourcemap"
	"github.com/google/uuid"
)

type ProjectIngestConfig struct {
	ID                string
	Slug              string
	AllowedOrigins    []string
	DailyQuota        int
	MaxEventBytes     int
	SampleRatePerHour int
}

// ResolveProjectByIngestKey authenticates a standalone ingestion request via hashed project key.
func (s *Store) ResolveProjectByIngestKey(rawKey string) (*ProjectIngestConfig, error) {
	rawKey = strings.TrimSpace(rawKey)
	if rawKey == "" {
		return nil, ErrInvalidKey
	}
	keyHash := HashKey(rawKey)
	var cfg ProjectIngestConfig
	var originsJSON string
	err := s.db.QueryRow(`
		SELECT id, slug, allowed_origins_json, daily_quota, max_event_bytes, sample_rate_per_hour
		FROM projects WHERE ingest_key_hash = ?
	`, keyHash).Scan(&cfg.ID, &cfg.Slug, &originsJSON, &cfg.DailyQuota, &cfg.MaxEventBytes, &cfg.SampleRatePerHour)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrInvalidKey
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(originsJSON), &cfg.AllowedOrigins)
	if cfg.DailyQuota <= 0 {
		cfg.DailyQuota = 50000
	}
	if cfg.MaxEventBytes <= 0 {
		cfg.MaxEventBytes = 65536
	}
	if cfg.SampleRatePerHour <= 0 {
		cfg.SampleRatePerHour = 10
	}
	return &cfg, nil
}

// CheckOriginAllowed validates an HTTP Origin header against project allowlist.
func CheckOriginAllowed(allowed []string, origin string) bool {
	origin = strings.TrimSpace(origin)
	if len(allowed) == 0 || origin == "" {
		return true
	}
	for _, entry := range allowed {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if entry == "*" || strings.EqualFold(entry, origin) {
			return true
		}
	}
	return false
}

// RecordIngestRejection increments rejected_count for quota/size/origin rejections.
func (s *Store) RecordIngestRejection(projectID string) {
	if projectID == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	day := dayUTC(time.Now().UTC())
	_, _ = s.db.Exec(`
		INSERT INTO ingest_daily_stats (project_id, day_utc, rejected_count)
		VALUES (?, ?, 1)
		ON CONFLICT(project_id, day_utc) DO UPDATE SET rejected_count = rejected_count + 1
	`, projectID, day)
}

// IngestEvent performs the full atomic ingestion pipeline:
// 1. Pre-storage redaction (discards body/query/cookie/auth headers & scrubs secrets)
// 2. Daily quota check (backpressure 429)
// 3. Ignore rule check
// 4. (project_id, event_id) deduplication
// 5. Release deploy_seq lookup (monotonic sequence, never lexicographical)
// 6. Fingerprint computation + fingerprint_map resolution (for merged issues)
// 7. Issue upsert + deploy_seq regression evaluation + snooze expiration check
// 8. Hourly count upsert (100% accurate, separated from sampling)
// 9. Storm-throttled sample insert + offline SourceMap v3 resolution
func (s *Store) IngestEvent(projectID string, in model.IncomingEventPayload) (*model.IngestResult, error) {
	// Step 1: Strictly sanitize BEFORE touching any DB or log!
	san := redact.SanitizeEvent(projectID, in)
	if san.EventID == "" {
		san.EventID = "evt_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:16]
	}
	occurredAt := parseTimeOrNow(in.OccurredAt)
	occurredStr := occurredAt.Format(time.RFC3339)
	ingestedStr := nowUTC()
	bucketHr := bucketHourUTC(occurredAt)
	today := dayUTC(time.Now().UTC())

	s.mu.Lock()
	defer s.mu.Unlock()

	var slug string
	var dailyQuota, sampleRatePerHour int
	err := s.db.QueryRow(`SELECT slug, daily_quota, sample_rate_per_hour FROM projects WHERE id = ?`, projectID).
		Scan(&slug, &dailyQuota, &sampleRatePerHour)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if dailyQuota <= 0 {
		dailyQuota = 50000
	}
	if sampleRatePerHour <= 0 {
		sampleRatePerHour = 10
	}

	// Step 2: Check daily quota
	var todayAccepted int
	_ = s.db.QueryRow(`SELECT accepted_count FROM ingest_daily_stats WHERE project_id = ? AND day_utc = ?`, projectID, today).Scan(&todayAccepted)
	if todayAccepted >= dailyQuota {
		_, _ = s.db.Exec(`
			INSERT INTO ingest_daily_stats (project_id, day_utc, rejected_count)
			VALUES (?, ?, 1)
			ON CONFLICT(project_id, day_utc) DO UPDATE SET rejected_count = rejected_count + 1
		`, projectID, today)
		return nil, ErrQuotaExceeded
	}

	// Compute fingerprint on redacted event
	fpRes := fingerprint.Compute(san.ErrorType, san.ErrorCode, san.Message, san.Frames)
	if san.ErrorCode == "" && fpRes.ErrorCode != "" {
		san.ErrorCode = fpRes.ErrorCode
	}

	// Step 3: Check active ignore rules
	if matchedRuleID := s.matchIgnoreRuleLocked(projectID, san, fpRes.Culprit); matchedRuleID != "" {
		_, _ = s.db.Exec(`UPDATE ignore_rules SET hit_count = hit_count + 1 WHERE id = ?`, matchedRuleID)
		_, _ = s.db.Exec(`
			INSERT INTO ingest_daily_stats (project_id, day_utc, ignored_count)
			VALUES (?, ?, 1)
			ON CONFLICT(project_id, day_utc) DO UPDATE SET ignored_count = ignored_count + 1
		`, projectID, today)
		return &model.IngestResult{
			Status:  "ignored",
			EventID: san.EventID,
		}, nil
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	// Step 4: (project_id, event_id) deduplication
	resDedup, err := tx.Exec(`INSERT OR IGNORE INTO event_dedup (project_id, event_id, issue_id, created_at) VALUES (?, ?, '', ?)`, projectID, san.EventID, ingestedStr)
	if err != nil {
		return nil, err
	}
	inserted, _ := resDedup.RowsAffected()
	if inserted == 0 {
		var existingIssueID string
		_ = tx.QueryRow(`SELECT issue_id FROM event_dedup WHERE project_id = ? AND event_id = ?`, projectID, san.EventID).Scan(&existingIssueID)
		_, _ = tx.Exec(`
			INSERT INTO ingest_daily_stats (project_id, day_utc, deduped_count)
			VALUES (?, ?, 1)
			ON CONFLICT(project_id, day_utc) DO UPDATE SET deduped_count = deduped_count + 1
		`, projectID, today)
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		return &model.IngestResult{
			Status:  "deduped",
			EventID: san.EventID,
			IssueID: existingIssueID,
		}, nil
	}

	// Step 5: Resolve release deploy_seq
	var deploySeq int
	if san.ReleaseVersion != "" {
		err := tx.QueryRow(`SELECT deploy_seq FROM releases WHERE project_id = ? AND version = ?`, projectID, san.ReleaseVersion).Scan(&deploySeq)
		if errors.Is(err, sql.ErrNoRows) {
			var maxSeq int
			_ = tx.QueryRow(`SELECT COALESCE(MAX(deploy_seq), 0) FROM releases WHERE project_id = ?`, projectID).Scan(&maxSeq)
			deploySeq = maxSeq + 1
			_, err = tx.Exec(`
				INSERT INTO releases (id, project_id, version, deploy_seq, environment, artifact_id, owner_name, deployed_at, created_at)
				VALUES (?, ?, ?, ?, ?, ?, 'Auto-detected', ?, ?)
			`, uuid.NewString(), projectID, san.ReleaseVersion, deploySeq, san.Environment, san.ArtifactID, occurredStr, ingestedStr)
			if err != nil {
				return nil, err
			}
		} else if err != nil {
			return nil, err
		}
	}

	// Step 6: Resolve issue via fingerprint_map (honors manual merges)
	var issueID string
	err = tx.QueryRow(`SELECT issue_id FROM fingerprint_map WHERE project_id = ? AND fingerprint = ?`, projectID, fpRes.Fingerprint).Scan(&issueID)
	if errors.Is(err, sql.ErrNoRows) {
		_ = tx.QueryRow(`SELECT id FROM issues WHERE project_id = ? AND fingerprint = ?`, projectID, fpRes.Fingerprint).Scan(&issueID)
	}

	var shortCode string
	regressed := false

	if issueID == "" {
		// Create new issue
		issueID = uuid.NewString()
		var cnt int
		_ = tx.QueryRow(`SELECT COUNT(1) FROM issues WHERE project_id = ?`, projectID).Scan(&cnt)
		prefix := strings.ToUpper(slug)
		if len(prefix) > 6 {
			prefix = prefix[:6]
		}
		prefix = strings.TrimRight(prefix, "-_")
		if prefix == "" {
			prefix = "ERR"
		}
		shortCode = fmt.Sprintf("%s-%d", prefix, cnt+1)
		// Ensure unique short code even after merges/deletes
		for {
			var exists int
			_ = tx.QueryRow(`SELECT COUNT(1) FROM issues WHERE project_id = ? AND short_code = ?`, projectID, shortCode).Scan(&exists)
			if exists == 0 {
				break
			}
			cnt++
			shortCode = fmt.Sprintf("%s-%d", prefix, cnt+1)
		}

		hasUnv := 0
		if san.ReleaseVersion == "" {
			hasUnv = 1
		}
		priority := "p2"
		if strings.Contains(strings.ToLower(san.ErrorType), "fatal") || strings.Contains(strings.ToLower(san.ErrorType), "panic") || strings.Contains(strings.ToUpper(san.ErrorCode), "500") {
			priority = "p1"
		}

		_, err = tx.Exec(`
			INSERT INTO issues (
				id, project_id, short_code, fingerprint, error_type, error_code, title, culprit,
				status, previous_status, snoozed_until, priority, environment,
				event_count, sample_count, affected_users, first_seen_at, last_seen_at,
				first_release, last_release, has_unversioned_events, version
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', 'open', '', ?, ?, 1, 0, 0, ?, ?, ?, ?, ?, 1)
		`, issueID, projectID, shortCode, fpRes.Fingerprint, san.ErrorType, san.ErrorCode,
			fpRes.Title, fpRes.Culprit, priority, san.Environment,
			occurredStr, occurredStr, san.ReleaseVersion, san.ReleaseVersion, hasUnv)
		if err != nil {
			return nil, err
		}
		_, _ = tx.Exec(`
			INSERT OR IGNORE INTO fingerprint_map (project_id, fingerprint, issue_id, original_issue_title, created_at)
			VALUES (?, ?, ?, ?, ?)
		`, projectID, fpRes.Fingerprint, issueID, fpRes.Title, ingestedStr)
	} else {
		// Step 7: Existing issue update + deploy_seq regression check
		var curStatus, prevStatus, snoozedUntil, fixedVersion, lastSeen, lastRel string
		var fixedDeploySeq, hasUnv int
		err := tx.QueryRow(`
			SELECT short_code, status, previous_status, snoozed_until, fixed_deploy_seq, fixed_version,
			       last_seen_at, last_release, has_unversioned_events
			FROM issues WHERE id = ?
		`, issueID).Scan(&shortCode, &curStatus, &prevStatus, &snoozedUntil, &fixedDeploySeq, &fixedVersion, &lastSeen, &lastRel, &hasUnv)
		if err != nil {
			return nil, err
		}

		nextStatus := curStatus
		nextSnoozedUntil := snoozedUntil
		// Auto-unsnooze if expired
		if curStatus == "snoozed" && snoozedUntil != "" && snoozedUntil <= ingestedStr {
			if prevStatus == "" || prevStatus == "snoozed" {
				prevStatus = "open"
			}
			nextStatus = prevStatus
			nextSnoozedUntil = ""
			_, _ = tx.Exec(`
				INSERT INTO issue_actions (id, project_id, issue_id, action, prev_status, next_status, detail, actor_id, actor_name, created_at)
				VALUES (?, ?, ?, 'snooze_expired', 'snoozed', ?, 'Snooze window expired on incoming event', 0, 'System', ?)
			`, uuid.NewString(), projectID, issueID, nextStatus, ingestedStr)
		}

		// Regression detection strictly by deploy_seq (NEVER lexicographical string comparison!)
		if nextStatus == "resolved" {
			if san.ReleaseVersion == "" {
				// Unversioned event: do not blindly regress, mark for manual verification
				hasUnv = 1
				_, _ = tx.Exec(`
					INSERT INTO issue_actions (id, project_id, issue_id, action, prev_status, next_status, detail, actor_id, actor_name, created_at)
					VALUES (?, ?, ?, 'unversioned_event', 'resolved', 'resolved', 'Received unversioned event after resolution; flagged for manual verification', 0, 'System', ?)
				`, uuid.NewString(), projectID, issueID, ingestedStr)
			} else if fixedDeploySeq > 0 && deploySeq < fixedDeploySeq {
				// Late-arriving event from an older release (deploy_seq < fixed_deploy_seq):
				// NEVER reopen / regress! Still count in event_count and hourly_counts.
			} else if fixedDeploySeq == 0 || deploySeq >= fixedDeploySeq {
				// Same or newer deploy_seq -> REGRESSION!
				nextStatus = "regressed"
				regressed = true
				_, _ = tx.Exec(`
					INSERT INTO issue_actions (id, project_id, issue_id, action, prev_status, next_status, detail, actor_id, actor_name, created_at)
					VALUES (?, ?, ?, 'regressed', 'resolved', 'regressed', ?, 0, 'System', ?)
				`, uuid.NewString(), projectID, issueID,
					fmt.Sprintf("Regressed in %s (deploy_seq=%d >= fixed deploy_seq=%d %s)", san.ReleaseVersion, deploySeq, fixedDeploySeq, fixedVersion),
					ingestedStr)
			}
		} else if san.ReleaseVersion == "" {
			hasUnv = 1
		}

		newLastSeen := lastSeen
		if occurredStr > newLastSeen {
			newLastSeen = occurredStr
		}
		newLastRel := lastRel
		if san.ReleaseVersion != "" && (lastRel == "" || occurredStr >= lastSeen) {
			newLastRel = san.ReleaseVersion
		}

		_, err = tx.Exec(`
			UPDATE issues
			SET status=?, snoozed_until=?, event_count=event_count+1, last_seen_at=?,
			    last_release=?, has_unversioned_events=?, version=version+1
			WHERE id=?
		`, nextStatus, nextSnoozedUntil, newLastSeen, newLastRel, hasUnv, issueID)
		if err != nil {
			return nil, err
		}
	}

	// Update dedup row with resolved issueID
	_, _ = tx.Exec(`UPDATE event_dedup SET issue_id = ? WHERE project_id = ? AND event_id = ?`, issueID, projectID, san.EventID)

	// Track anonymous affected users
	if san.UserHash != "" {
		resU, err := tx.Exec(`INSERT OR IGNORE INTO issue_affected_users (issue_id, user_hash) VALUES (?, ?)`, issueID, san.UserHash)
		if err == nil {
			if added, _ := resU.RowsAffected(); added > 0 {
				_, _ = tx.Exec(`UPDATE issues SET affected_users = affected_users + 1 WHERE id = ?`, issueID)
			}
		}
	}

	// Step 8: Upsert hourly_counts (100% accurate count, separated from sample retention)
	_, err = tx.Exec(`
		INSERT INTO hourly_counts (project_id, issue_id, environment, release_version, deploy_seq, bucket_hour, event_count)
		VALUES (?, ?, ?, ?, ?, ?, 1)
		ON CONFLICT(project_id, issue_id, environment, release_version, bucket_hour)
		DO UPDATE SET event_count = event_count + 1, deploy_seq = CASE WHEN excluded.deploy_seq > deploy_seq THEN excluded.deploy_seq ELSE deploy_seq END
	`, projectID, issueID, san.Environment, san.ReleaseVersion, deploySeq, bucketHr)
	if err != nil {
		return nil, err
	}

	// Step 9: Storm-safe sampling separation
	var curHourSamples int
	_ = tx.QueryRow(`SELECT COUNT(1) FROM event_samples WHERE issue_id = ? AND bucket_hour = ?`, issueID, bucketHr).Scan(&curHourSamples)
	sampled := false
	if curHourSamples < sampleRatePerHour {
		frames := san.Frames
		smApplied := 0
		if san.ReleaseVersion != "" && len(frames) > 0 {
			if resolved, ok := applySourceMapsTx(tx, projectID, san.ReleaseVersion, frames); ok {
				frames = resolved
				smApplied = 1
			}
		}
		framesJSON, _ := json.Marshal(frames)
		tagsJSON, _ := json.Marshal(san.SafeTags)
		ctxJSON, _ := json.Marshal(san.SafeContext)

		_, err = tx.Exec(`
			INSERT INTO event_samples (
				id, project_id, issue_id, event_id, environment, release_version, deploy_seq,
				artifact_id, error_type, error_code, message, frames_json, user_hash,
				safe_tags_json, safe_context_json, raw_redacted_json, sourcemap_applied,
				bucket_hour, occurred_at, ingested_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, uuid.NewString(), projectID, issueID, san.EventID, san.Environment, san.ReleaseVersion, deploySeq,
			san.ArtifactID, san.ErrorType, san.ErrorCode, san.Message, string(framesJSON), san.UserHash,
			string(tagsJSON), string(ctxJSON), san.RawRedactedJSON, smApplied,
			bucketHr, occurredStr, ingestedStr)
		if err != nil {
			return nil, err
		}
		_, _ = tx.Exec(`UPDATE issues SET sample_count = sample_count + 1 WHERE id = ?`, issueID)
		sampled = true
	}

	sampledInc := 0
	if sampled {
		sampledInc = 1
	}
	_, _ = tx.Exec(`
		INSERT INTO ingest_daily_stats (project_id, day_utc, accepted_count, sampled_count)
		VALUES (?, ?, 1, ?)
		ON CONFLICT(project_id, day_utc)
		DO UPDATE SET accepted_count = accepted_count + 1, sampled_count = sampled_count + excluded.sampled_count
	`, projectID, today, sampledInc)

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &model.IngestResult{
		Status:    "accepted",
		EventID:   san.EventID,
		IssueID:   issueID,
		ShortCode: shortCode,
		Sampled:   sampled,
		Regressed: regressed,
	}, nil
}

func (s *Store) matchIgnoreRuleLocked(projectID string, san redact.SanitizedEvent, culprit string) string {
	rows, err := s.db.Query(`SELECT id, match_field, pattern FROM ignore_rules WHERE project_id = ? AND enabled = 1`, projectID)
	if err != nil {
		return ""
	}
	defer rows.Close()
	for rows.Next() {
		var id, field, pat string
		if rows.Scan(&id, &field, &pat) != nil {
			continue
		}
		target := ""
		switch field {
		case "error_type":
			target = san.ErrorType
		case "error_code":
			target = san.ErrorCode
		case "culprit":
			target = culprit
		default:
			target = san.Message
		}
		if re, err := regexp.Compile("(?i)" + pat); err == nil {
			if re.MatchString(target) {
				return id
			}
		} else if strings.Contains(strings.ToLower(target), strings.ToLower(pat)) {
			return id
		}
	}
	return ""
}

func applySourceMapsTx(tx *sql.Tx, projectID, releaseVersion string, frames []model.StackFrame) ([]model.StackFrame, bool) {
	rows, err := tx.Query(`SELECT minified_file, sourcemap_json FROM artifact_maps WHERE project_id = ? AND release_version = ?`, projectID, releaseVersion)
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
