package repo

import (
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/analytics/internal/engine"
	"github.com/dootask/analytics/internal/model"
	"github.com/google/uuid"
)

// IngestEvent validates, sanitizes, deduplicates, persists, and sessionizes an incoming event.
// Guarantees:
// - Never stores raw IP, raw query strings, or form values.
// - Never confirms stored=true before database commit succeeds.
// - Respects domain allowlist, bot filter, internal traffic exclusion, and consent gates.
func (s *Store) IngestEvent(
	payload model.IngestPayload,
	userAgent string,
	originHost string,
	receivedAt time.Time,
) (*model.IngestResult, error) {
	if receivedAt.IsZero() {
		receivedAt = time.Now().UTC()
	}
	site, err := s.GetSiteByKey(payload.SiteKey)
	if err != nil {
		return nil, err
	}

	evName := strings.TrimSpace(payload.EventName)
	if evName == "" {
		evName = "page_view"
	}
	evID := strings.TrimSpace(payload.EventID)
	if evID == "" {
		evID = uuid.NewString()
	}

	occurredAt := receivedAt
	if rawTs := strings.TrimSpace(payload.OccurredAt); rawTs != "" {
		if parsed, err := time.Parse(time.RFC3339, rawTs); err == nil {
			occurredAt = parsed.UTC()
		}
	}
	occurredDay := engine.DayInTimezone(occurredAt, site.Timezone)
	receivedDay := engine.DayInTimezone(receivedAt, site.Timezone)

	res := &model.IngestResult{
		Accepted:        true,
		EventID:         evID,
		SanitizedProps:  make(map[string]string),
		DroppedProps:    make([]string, 0),
		StrippedPrivacy: make([]string, 0),
	}

	// Track explicitly stripped privacy fields sent by faulty clients
	if strings.TrimSpace(payload.RawIP) != "" {
		res.StrippedPrivacy = append(res.StrippedPrivacy, "ip")
	}
	if strings.TrimSpace(payload.Query) != "" {
		res.StrippedPrivacy = append(res.StrippedPrivacy, "query")
	}
	if len(payload.FormValues) > 0 {
		res.StrippedPrivacy = append(res.StrippedPrivacy, "formValues")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	bumpStat := func(col string) error {
		_, err := tx.Exec(
			fmt.Sprintf(`INSERT INTO ingest_filter_stats (site_id, day, received_count, %s)
			 VALUES (?, ?, 1, 1)
			 ON CONFLICT(site_id, day) DO UPDATE SET
			   received_count = received_count + 1,
			   %s = %s + 1`, col, col, col),
			site.ID, receivedDay,
		)
		return err
	}

	// 1. Domain allowlist check
	checkHost := engine.NormalizeHost(originHost)
	if checkHost == "" && strings.TrimSpace(payload.URL) != "" {
		checkHost = engine.NormalizeHost(payload.URL)
	}
	if len(site.DomainAllowlist) > 0 && checkHost != "" && !engine.MatchDomainAllowlist(site.DomainAllowlist, checkHost) {
		_ = bumpStat("domain_rejected_count")
		_ = tx.Commit()
		res.Accepted = false
		res.Filtered = true
		res.FilterReason = "domain_not_allowed"
		res.ConsentApplied = "rejected_domain"
		return res, nil
	}

	// 2. Bot UA filter
	if site.BotFilterEnabled && engine.IsBotUA(userAgent) {
		_ = bumpStat("bot_filtered_count")
		_ = tx.Commit()
		res.Filtered = true
		res.FilterReason = "bot_ua"
		res.ConsentApplied = "filtered_bot"
		return res, nil
	}

	// 3. Internal traffic filter
	if engine.IsInternalTraffic(*site, payload.InternalToken) {
		_ = bumpStat("internal_filtered_count")
		_ = tx.Commit()
		res.Filtered = true
		res.FilterReason = "internal_traffic"
		res.ConsentApplied = "filtered_internal"
		return res, nil
	}

	// 4. Daily quota check
	var todayAcc int
	_ = tx.QueryRow(`SELECT COALESCE(accepted_count, 0) FROM ingest_filter_stats WHERE site_id = ? AND day = ?`, site.ID, receivedDay).Scan(&todayAcc)
	if site.DailyEventQuota > 0 && todayAcc >= site.DailyEventQuota {
		_ = bumpStat("quota_rejected_count")
		_ = tx.Commit()
		res.Accepted = false
		res.Filtered = true
		res.FilterReason = "daily_quota_exceeded"
		res.ConsentApplied = "rejected_quota"
		return res, nil
	}

	// 5. Privacy sanitization: path template, referrer host only, UTM & prop allowlist
	pathTpl, extractedUTMs, hadRawQuery := engine.TemplatizePath(payload.URL, payload.Path, site.PathRules, site.UTMAllowlist)
	if hadRawQuery {
		res.StrippedPrivacy = append(res.StrippedPrivacy, "raw_query")
	}
	refHost := engine.ExtractReferrerHost(payload.Referrer, site.DomainAllowlist)
	utmSource := firstNonEmpty(strings.TrimSpace(payload.UTMSource), extractedUTMs["utm_source"])
	utmMedium := firstNonEmpty(strings.TrimSpace(payload.UTMMedium), extractedUTMs["utm_medium"])
	utmCampaign := firstNonEmpty(strings.TrimSpace(payload.UTMCampaign), extractedUTMs["utm_campaign"])

	sanProps, droppedProps, strippedPropKeys := engine.SanitizeProps(payload.Props, site.PropAllowlist, site.MaxProps)
	res.PathTemplate = pathTpl
	res.ReferrerHost = refHost
	res.SanitizedProps = sanProps
	res.DroppedProps = droppedProps
	res.StrippedPrivacy = append(res.StrippedPrivacy, strippedPropKeys...)

	device, browser, osName := engine.ParseDeviceBrowserOS(userAgent)

	// 6. Consent gate (STRICT privacy boundary)
	if !payload.Consent {
		if site.ConsentMode == "anonymous_pv" && evName == "page_view" {
			// Record aggregate anonymous PV ONLY — zero persistent visitor ID, zero event row, zero session!
			channel := engine.ChannelLabel(utmSource, refHost)
			_, err := tx.Exec(
				`INSERT INTO daily_rollups (
					id, site_id, day, source, channel, device_type, path_template,
					pageviews, sessions, visitors, anon_pageviews, goal_conversions, bounce_sessions, updated_at
				) VALUES (?, ?, ?, 'live', ?, ?, ?, 1, 0, 0, 1, 0, 0, ?)
				ON CONFLICT(site_id, day, source, channel, device_type, path_template) DO UPDATE SET
					pageviews = pageviews + 1,
					anon_pageviews = anon_pageviews + 1,
					updated_at = excluded.updated_at`,
				uuid.NewString(), site.ID, occurredDay, channel, device, pathTpl, nowUTC(),
			)
			if err != nil {
				return nil, err
			}
			_, err = tx.Exec(
				`INSERT INTO ingest_filter_stats (site_id, day, received_count, accepted_count, consent_anon_pv_count)
				 VALUES (?, ?, 1, 1, 1)
				 ON CONFLICT(site_id, day) DO UPDATE SET
				   received_count = received_count + 1,
				   accepted_count = accepted_count + 1,
				   consent_anon_pv_count = consent_anon_pv_count + 1`,
				site.ID, receivedDay,
			)
			if err != nil {
				return nil, err
			}
			if err := tx.Commit(); err != nil {
				return nil, err
			}
			res.Stored = true
			res.ConsentApplied = "anonymous_pv_only"
			return res, nil
		}

		// consent_required (or non-pageview under anonymous_pv): drop without storing persistent ID or event
		if err := bumpStat("consent_dropped_count"); err != nil {
			return nil, err
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		res.Stored = false
		res.Filtered = true
		res.FilterReason = "consent_required"
		res.ConsentApplied = "dropped_no_consent"
		return res, nil
	}

	// 7. Deduplication on (site_id, event_id)
	var exists int
	_ = tx.QueryRow(`SELECT 1 FROM events WHERE site_id = ? AND event_id = ?`, site.ID, evID).Scan(&exists)
	if exists == 1 {
		if err := bumpStat("dedup_count"); err != nil {
			return nil, err
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		res.Deduplicated = true
		res.Stored = false
		res.ConsentApplied = "deduplicated"
		return res, nil
	}

	// 8. Consented event persistence + sessionization
	rawVisToken := strings.TrimSpace(payload.VisitorToken)
	if rawVisToken == "" {
		rawVisToken = uuid.NewString()
	}
	visitorID := engine.HashVisitorID(site.ID, rawVisToken)
	isLateRecompute, isLateIsolated := engine.ClassifyLateEvent(occurredAt, receivedAt)
	lateInt := 0
	if isLateIsolated {
		lateInt = 1
	}

	rowID := uuid.NewString()
	_, err = tx.Exec(
		`INSERT INTO events (
			id, site_id, event_id, event_name, visitor_id, session_id, consent,
			path_template, referrer_host, utm_source, utm_medium, utm_campaign,
			device_type, browser, os, props_json, occurred_at, occurred_day, received_at, late_isolated
		) VALUES (?, ?, ?, ?, ?, '', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		rowID, site.ID, evID, evName, visitorID,
		pathTpl, refHost, utmSource, utmMedium, utmCampaign,
		device, browser, osName, mustJSON(sanProps),
		occurredAt.UTC().Format(time.RFC3339), occurredDay, receivedAt.UTC().Format(time.RFC3339), lateInt,
	)
	if err != nil {
		return nil, err
	}

	statCol := "accepted_count"
	extraLateCol := ""
	if isLateIsolated {
		extraLateCol = "late_isolated_count"
	} else if isLateRecompute {
		extraLateCol = "late_recomputed_count"
	}
	if extraLateCol != "" {
		_, err = tx.Exec(
			fmt.Sprintf(`INSERT INTO ingest_filter_stats (site_id, day, received_count, %s, %s)
			 VALUES (?, ?, 1, 1, 1)
			 ON CONFLICT(site_id, day) DO UPDATE SET
			   received_count = received_count + 1,
			   %s = %s + 1,
			   %s = %s + 1`, statCol, extraLateCol, statCol, statCol, extraLateCol, extraLateCol),
			site.ID, receivedDay,
		)
	} else {
		err = bumpStat(statCol)
	}
	if err != nil {
		return nil, err
	}

	if !isLateIsolated {
		sessID, err := s.recomputeVisitorSessionsTx(tx, *site, visitorID, rowID)
		if err != nil {
			return nil, err
		}
		res.SessionID = sessID
		if err := s.recomputeLiveRollupDayTx(tx, site.ID, occurredDay); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	res.Stored = true
	res.ConsentApplied = "consented_persisted"
	res.LateRecomputed = isLateRecompute
	res.LateIsolated = isLateIsolated
	return res, nil
}

func (s *Store) recomputeVisitorSessionsTx(tx *sql.Tx, site model.Site, visitorID, targetEventRowID string) (string, error) {
	rows, err := tx.Query(
		`SELECT id, site_id, event_id, event_name, visitor_id, session_id, consent,
		        path_template, referrer_host, utm_source, utm_medium, utm_campaign,
		        device_type, browser, os, props_json, occurred_at, occurred_day, received_at, late_isolated
		 FROM events
		 WHERE site_id = ? AND visitor_id = ? AND consent = 1 AND late_isolated = 0
		 ORDER BY occurred_at ASC, event_id ASC`,
		site.ID, visitorID,
	)
	if err != nil {
		return "", err
	}
	evs := make([]model.EventRecord, 0)
	for rows.Next() {
		ev, err := scanEventRow(rows)
		if err == nil {
			evs = append(evs, ev)
		}
	}
	rows.Close()

	// Collect goal event names
	goalSet := make(map[string]bool)
	gRows, err := tx.Query(`SELECT event_name FROM event_specs WHERE site_id = ? AND is_goal = 1`, site.ID)
	if err == nil {
		for gRows.Next() {
			var gn string
			if gRows.Scan(&gn) == nil {
				goalSet[gn] = true
			}
		}
		gRows.Close()
	}

	sessions, evSessMap := engine.BuildVisitorSessions(site.ID, visitorID, site.Timezone, evs, goalSet)

	if _, err := tx.Exec(`DELETE FROM sessions WHERE site_id = ? AND visitor_id = ?`, site.ID, visitorID); err != nil {
		return "", err
	}
	for _, sess := range sessions {
		hasGoal := 0
		if sess.HasGoal {
			hasGoal = 1
		}
		if _, err := tx.Exec(
			`INSERT INTO sessions (
				id, site_id, visitor_id, started_at, ended_at, started_day,
				entry_path, exit_path, referrer_host, utm_source, utm_medium, utm_campaign,
				device_type, pageview_count, event_count, has_goal, duration_sec
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			sess.ID, sess.SiteID, sess.VisitorID, sess.StartedAt, sess.EndedAt, sess.StartedDay,
			sess.EntryPath, sess.ExitPath, sess.ReferrerHost, sess.UTMSource, sess.UTMMedium, sess.UTMCampaign,
			sess.DeviceType, sess.PageviewCount, sess.EventCount, hasGoal, sess.DurationSec,
		); err != nil {
			return "", err
		}
	}
	for evRowID, sessID := range evSessMap {
		if _, err := tx.Exec(`UPDATE events SET session_id = ? WHERE id = ?`, sessID, evRowID); err != nil {
			return "", err
		}
	}
	return evSessMap[targetEventRowID], nil
}

// recomputeLiveRollupDayTx recalculates live daily_rollups for a specific site & day
// while preserving any existing anon_pageviews and NEVER touching source='historical_import'.
func (s *Store) recomputeLiveRollupDayTx(tx *sql.Tx, siteID, day string) error {
	// Preserve existing anonymous PV breakdown
	type dimKey struct {
		channel string
		device  string
		path    string
	}
	anonMap := make(map[dimKey]int)
	aRows, err := tx.Query(
		`SELECT channel, device_type, path_template, anon_pageviews
		 FROM daily_rollups WHERE site_id = ? AND day = ? AND source = 'live' AND anon_pageviews > 0`,
		siteID, day,
	)
	if err == nil {
		for aRows.Next() {
			var k dimKey
			var apv int
			if aRows.Scan(&k.channel, &k.device, &k.path, &apv) == nil {
				anonMap[k] = apv
			}
		}
		aRows.Close()
	}

	if _, err := tx.Exec(`DELETE FROM daily_rollups WHERE site_id = ? AND day = ? AND source = 'live'`, siteID, day); err != nil {
		return err
	}

	type agg struct {
		pv      int
		sess    int
		visSet  map[string]bool
		anonPV  int
		goals   int
		bounces int
	}
	buckets := make(map[dimKey]*agg)
	getBucket := func(k dimKey) *agg {
		b, ok := buckets[k]
		if !ok {
			b = &agg{visSet: make(map[string]bool)}
			buckets[k] = b
		}
		return b
	}

	for k, apv := range anonMap {
		b := getBucket(k)
		b.anonPV += apv
		b.pv += apv
	}

	sRows, err := tx.Query(
		`SELECT visitor_id, entry_path, referrer_host, utm_source, device_type, pageview_count, has_goal
		 FROM sessions WHERE site_id = ? AND started_day = ?`,
		siteID, day,
	)
	if err != nil {
		return err
	}
	for sRows.Next() {
		var vid, entryPath, refHost, utmSrc, dev string
		var pvCnt, hasGoal int
		if sRows.Scan(&vid, &entryPath, &refHost, &utmSrc, &dev, &pvCnt, &hasGoal) == nil {
			k := dimKey{
				channel: engine.ChannelLabel(utmSrc, refHost),
				device:  dev,
				path:    entryPath,
			}
			b := getBucket(k)
			b.sess++
			b.pv += pvCnt
			b.visSet[vid] = true
			if hasGoal != 0 {
				b.goals++
			}
			if pvCnt <= 1 {
				b.bounces++
			}
		}
	}
	sRows.Close()

	now := nowUTC()
	for k, b := range buckets {
		if _, err := tx.Exec(
			`INSERT INTO daily_rollups (
				id, site_id, day, source, channel, device_type, path_template,
				pageviews, sessions, visitors, anon_pageviews, goal_conversions, bounce_sessions, updated_at
			) VALUES (?, ?, ?, 'live', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			uuid.NewString(), siteID, day, k.channel, k.device, k.path,
			b.pv, b.sess, len(b.visSet), b.anonPV, b.goals, b.bounces, now,
		); err != nil {
			return err
		}
	}
	return nil
}

func scanEventRow(scanner interface{ Scan(...any) error }) (model.EventRecord, error) {
	var ev model.EventRecord
	var consentInt, lateInt int
	var propsJSON string
	err := scanner.Scan(
		&ev.ID, &ev.SiteID, &ev.EventID, &ev.EventName, &ev.VisitorID, &ev.SessionID, &consentInt,
		&ev.PathTemplate, &ev.ReferrerHost, &ev.UTMSource, &ev.UTMMedium, &ev.UTMCampaign,
		&ev.DeviceType, &ev.Browser, &ev.OS, &propsJSON, &ev.OccurredAt, &ev.OccurredDay, &ev.ReceivedAt, &lateInt,
	)
	if err != nil {
		return ev, err
	}
	ev.Consent = consentInt != 0
	ev.LateIsolated = lateInt != 0
	ev.Props = make(map[string]string)
	_ = json.Unmarshal([]byte(propsJSON), &ev.Props)
	if ev.Props == nil {
		ev.Props = make(map[string]string)
	}
	return ev, nil
}

func (s *Store) ListRecentEvents(siteID, eventName, dateFrom, dateTo string, limit int) ([]model.EventRecord, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	q := `SELECT id, site_id, event_id, event_name, visitor_id, session_id, consent,
	             path_template, referrer_host, utm_source, utm_medium, utm_campaign,
	             device_type, browser, os, props_json, occurred_at, occurred_day, received_at, late_isolated
	      FROM events WHERE site_id = ?`
	args := []any{siteID}
	if eventName != "" {
		q += ` AND event_name = ?`
		args = append(args, eventName)
	}
	if dateFrom != "" {
		q += ` AND occurred_day >= ?`
		args = append(args, dateFrom)
	}
	if dateTo != "" {
		q += ` AND occurred_day <= ?`
		args = append(args, dateTo)
	}
	q += ` ORDER BY occurred_at DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return make([]model.EventRecord, 0), err
	}
	defer rows.Close()
	out := make([]model.EventRecord, 0)
	for rows.Next() {
		if ev, err := scanEventRow(rows); err == nil {
			out = append(out, ev)
		}
	}
	return out, nil
}

func (s *Store) listAllConsentedEvents(siteID string) ([]model.EventRecord, error) {
	rows, err := s.db.Query(
		`SELECT id, site_id, event_id, event_name, visitor_id, session_id, consent,
		        path_template, referrer_host, utm_source, utm_medium, utm_campaign,
		        device_type, browser, os, props_json, occurred_at, occurred_day, received_at, late_isolated
		 FROM events WHERE site_id = ? AND consent = 1 AND late_isolated = 0
		 ORDER BY occurred_at ASC`,
		siteID,
	)
	if err != nil {
		return make([]model.EventRecord, 0), err
	}
	defer rows.Close()
	out := make([]model.EventRecord, 0)
	for rows.Next() {
		if ev, err := scanEventRow(rows); err == nil {
			out = append(out, ev)
		}
	}
	return out, nil
}

// GetIngestHealth returns collection health & filter metrics for the date window.
func (s *Store) GetIngestHealth(siteID, dateFrom, dateTo string) (*model.IngestHealthSummary, error) {
	site, err := s.GetSiteByIDOrSlug(siteID)
	if err != nil {
		return nil, err
	}
	today := engine.DayInTimezone(time.Now().UTC(), site.Timezone)
	if dateFrom == "" || dateTo == "" {
		dateTo = today
		t, _ := time.Parse("2006-01-02", today)
		dateFrom = t.AddDate(0, 0, -13).Format("2006-01-02")
	}
	res := &model.IngestHealthSummary{
		SiteID:      site.ID,
		SiteName:    site.Name,
		ConsentMode: site.ConsentMode,
		DailyQuota:  site.DailyEventQuota,
		Daily:       make([]model.IngestFilterStat, 0),
	}

	rows, err := s.db.Query(
		`SELECT day, received_count, accepted_count, dedup_count, bot_filtered_count,
		        internal_filtered_count, domain_rejected_count, consent_dropped_count,
		        consent_anon_pv_count, late_recomputed_count, late_isolated_count, quota_rejected_count
		 FROM ingest_filter_stats
		 WHERE site_id = ? AND day >= ? AND day <= ?
		 ORDER BY day ASC`,
		site.ID, dateFrom, dateTo,
	)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var st model.IngestFilterStat
			if rows.Scan(
				&st.Day, &st.ReceivedCount, &st.AcceptedCount, &st.DedupCount, &st.BotFilteredCount,
				&st.InternalFilteredCount, &st.DomainRejectedCount, &st.ConsentDroppedCount,
				&st.ConsentAnonPVCount, &st.LateRecomputedCount, &st.LateIsolatedCount, &st.QuotaRejectedCount,
			) == nil {
				res.Daily = append(res.Daily, st)
				res.TotalReceived += st.ReceivedCount
				res.TotalAccepted += st.AcceptedCount
				res.TotalDedup += st.DedupCount
				res.TotalBotFiltered += st.BotFilteredCount
				res.TotalInternalFiltered += st.InternalFilteredCount
				res.TotalDomainRejected += st.DomainRejectedCount
				res.TotalConsentDropped += st.ConsentDroppedCount
				res.TotalAnonPV += st.ConsentAnonPVCount
				res.TotalLateRecomputed += st.LateRecomputedCount
				res.TotalLateIsolated += st.LateIsolatedCount
				res.TotalQuotaRejected += st.QuotaRejectedCount
			}
		}
	}

	res.TodayAccepted = s.countTodayAccepted(site.ID, today)
	if res.DailyQuota > 0 {
		res.QuotaUtilizationPct = math.Round(float64(res.TodayAccepted)*1000.0/float64(res.DailyQuota)) / 10.0
	}
	return res, nil
}

// GetSiteSummary aggregates live metrics, period-over-period comparisons, dimension tables,
// and strictly isolated historical rollup context.
func (s *Store) GetSiteSummary(siteID, dateFrom, dateTo string, suppressSmallSamples bool) (*model.SiteSummary, error) {
	site, err := s.GetSiteByIDOrSlug(siteID)
	if err != nil {
		return nil, err
	}
	today := engine.DayInTimezone(time.Now().UTC(), site.Timezone)
	if dateTo == "" || !engine.IsValidDate(dateTo) {
		dateTo = today
	}
	endT, _ := time.Parse("2006-01-02", dateTo)
	if dateFrom == "" || !engine.IsValidDate(dateFrom) {
		dateFrom = endT.AddDate(0, 0, -6).Format("2006-01-02")
	}
	startT, _ := time.Parse("2006-01-02", dateFrom)
	if startT.After(endT) {
		startT = endT
		dateFrom = dateTo
	}

	spanDays := int(endT.Sub(startT).Hours()/24) + 1
	cmpToT := startT.AddDate(0, 0, -1)
	cmpFromT := cmpToT.AddDate(0, 0, -(spanDays - 1))
	cmpFrom := cmpFromT.Format("2006-01-02")
	cmpTo := cmpToT.Format("2006-01-02")

	sum := &model.SiteSummary{
		SiteID:              site.ID,
		SiteName:            site.Name,
		Timezone:            site.Timezone,
		ConsentMode:         site.ConsentMode,
		DateFrom:            dateFrom,
		DateTo:              dateTo,
		CompareFrom:         cmpFrom,
		CompareTo:           cmpTo,
		SuppressedThreshold: engine.KAnonymityMinSessions,
		KAnonymityApplied:   suppressSmallSamples,
		Trend:               make([]model.DailyPoint, 0),
		Channels:            make([]model.DimensionRow, 0),
		LandingPages:        make([]model.DimensionRow, 0),
		ExitPages:           make([]model.DimensionRow, 0),
		Devices:             make([]model.DimensionRow, 0),
	}

	// Live active sessions in last 30m
	cutoff30m := time.Now().UTC().Add(-30 * time.Minute).Format(time.RFC3339)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM sessions WHERE site_id = ? AND ended_at >= ?`, site.ID, cutoff30m).Scan(&sum.LiveActiveSessions)

	curPV, curSess, curVis, curGoals, curAnon, curBounce, curDur := s.periodLiveTotals(site.ID, dateFrom, dateTo)
	prevPV, prevSess, prevVis, prevGoals, _, _, _ := s.periodLiveTotals(site.ID, cmpFrom, cmpTo)

	sum.Pageviews = model.MetricDelta{Current: float64(curPV), Previous: float64(prevPV), DeltaPct: engine.ComputeDeltaPct(float64(curPV), float64(prevPV))}
	sum.Sessions = model.MetricDelta{Current: float64(curSess), Previous: float64(prevSess), DeltaPct: engine.ComputeDeltaPct(float64(curSess), float64(prevSess))}
	sum.Visitors = model.MetricDelta{Current: float64(curVis), Previous: float64(prevVis), DeltaPct: engine.ComputeDeltaPct(float64(curVis), float64(prevVis))}
	sum.GoalConversions = model.MetricDelta{Current: float64(curGoals), Previous: float64(prevGoals), DeltaPct: engine.ComputeDeltaPct(float64(curGoals), float64(prevGoals))}
	sum.AnonPageviews = curAnon
	if curSess > 0 {
		br := math.Round(float64(curBounce)*1000.0/float64(curSess)) / 10.0
		sum.BounceRate = &br
		sum.AvgDurationSec = math.Round(float64(curDur)*10.0/float64(curSess)) / 10.0
	}
	if curPV > 0 {
		cov := math.Round(float64(curPV-curAnon)*1000.0/float64(curPV)) / 10.0
		if cov < 0 {
			cov = 0
		}
		sum.ConsentCoveragePct = &cov
	}

	// Daily trend across dateFrom..dateTo (including historical columns separated)
	trendMap := make(map[string]*model.DailyPoint)
	for cur := startT; !cur.After(endT); cur = cur.AddDate(0, 0, 1) {
		ds := cur.Format("2006-01-02")
		trendMap[ds] = &model.DailyPoint{Day: ds}
	}
	tRows, err := s.db.Query(
		`SELECT day, source, SUM(pageviews), SUM(sessions), SUM(visitors), SUM(anon_pageviews), SUM(goal_conversions)
		 FROM daily_rollups
		 WHERE site_id = ? AND day >= ? AND day <= ?
		 GROUP BY day, source`,
		site.ID, dateFrom, dateTo,
	)
	if err == nil {
		for tRows.Next() {
			var day, src string
			var pv, sess, vis, apv, goals int
			if tRows.Scan(&day, &src, &pv, &sess, &vis, &apv, &goals) == nil {
				pt, ok := trendMap[day]
				if !ok {
					continue
				}
				if src == "live" {
					pt.Pageviews += pv
					pt.Sessions += sess
					pt.Visitors += vis
					pt.AnonPageviews += apv
					pt.GoalConversions += goals
				} else if src == "historical_import" {
					pt.HistoricalPV += pv
					pt.HistoricalSess += sess
				}
			}
		}
		tRows.Close()
	}
	for cur := startT; !cur.After(endT); cur = cur.AddDate(0, 0, 1) {
		sum.Trend = append(sum.Trend, *trendMap[cur.Format("2006-01-02")])
	}

	// Channels breakdown (live only)
	sum.Channels = s.queryChannels(site.ID, dateFrom, dateTo)
	sum.LandingPages = s.queryPages(site.ID, dateFrom, dateTo, "entry_path")
	sum.ExitPages = s.queryPages(site.ID, dateFrom, dateTo, "exit_path")
	sum.Devices = s.queryDevices(site.ID, dateFrom, dateTo)

	if suppressSmallSamples {
		sum.Channels = engine.SuppressDimensionRows(sum.Channels, engine.KAnonymityMinSessions)
		sum.LandingPages = engine.SuppressDimensionRows(sum.LandingPages, engine.KAnonymityMinSessions)
		sum.ExitPages = engine.SuppressDimensionRows(sum.ExitPages, engine.KAnonymityMinSessions)
		sum.Devices = engine.SuppressDimensionRows(sum.Devices, engine.KAnonymityMinSessions)
	}

	// Historical summary band (strictly isolated)
	var hRows, hPV, hSess int
	var hMin, hMax sql.NullString
	_ = s.db.QueryRow(
		`SELECT COUNT(*), COALESCE(SUM(pageviews),0), COALESCE(SUM(sessions),0), MIN(day), MAX(day)
		 FROM daily_rollups WHERE site_id = ? AND source = 'historical_import'`,
		site.ID,
	).Scan(&hRows, &hPV, &hSess, &hMin, &hMax)
	sum.HistoricalSummary = model.HistoricalBand{
		Available:       hRows > 0,
		Rows:            hRows,
		TotalPageviews:  hPV,
		TotalSessions:   hSess,
		DateFrom:        hMin.String,
		DateTo:          hMax.String,
		IsolationNotice: "Historical CSV rollups are isolated from raw events and excluded from funnel & retention calculations.",
	}

	if health, err := s.GetIngestHealth(site.ID, dateFrom, dateTo); err == nil && health != nil {
		sum.FilterTotals = *health
	}

	return sum, nil
}

func (s *Store) periodLiveTotals(siteID, dateFrom, dateTo string) (pv, sess, vis, goals, anonPV, bounces, totalDur int) {
	_ = s.db.QueryRow(
		`SELECT COALESCE(SUM(pageviews),0), COALESCE(SUM(anon_pageviews),0)
		 FROM daily_rollups WHERE site_id = ? AND source = 'live' AND day >= ? AND day <= ?`,
		siteID, dateFrom, dateTo,
	).Scan(&pv, &anonPV)
	_ = s.db.QueryRow(
		`SELECT COUNT(*), COUNT(DISTINCT visitor_id), COALESCE(SUM(has_goal),0),
		        COALESCE(SUM(CASE WHEN pageview_count <= 1 THEN 1 ELSE 0 END),0),
		        COALESCE(SUM(duration_sec),0)
		 FROM sessions WHERE site_id = ? AND started_day >= ? AND started_day <= ?`,
		siteID, dateFrom, dateTo,
	).Scan(&sess, &vis, &goals, &bounces, &totalDur)
	return
}

func (s *Store) queryChannels(siteID, dateFrom, dateTo string) []model.DimensionRow {
	rows, err := s.db.Query(
		`SELECT CASE WHEN utm_source != '' THEN 'utm:' || lower(utm_source)
		             WHEN referrer_host != '' THEN lower(referrer_host)
		             ELSE 'direct' END AS ch,
		        COUNT(*) AS sess_cnt,
		        COUNT(DISTINCT visitor_id) AS vis_cnt,
		        COALESCE(SUM(pageview_count),0) AS pv_cnt,
		        COALESCE(SUM(has_goal),0) AS goal_cnt
		 FROM sessions
		 WHERE site_id = ? AND started_day >= ? AND started_day <= ?
		 GROUP BY ch
		 ORDER BY sess_cnt DESC, ch ASC`,
		siteID, dateFrom, dateTo,
	)
	out := make([]model.DimensionRow, 0)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var ch string
		var sess, vis, pv, goals int
		if rows.Scan(&ch, &sess, &vis, &pv, &goals) == nil {
			sc, vc, pc, gc := sess, vis, pv, goals
			var rate *float64
			if sess > 0 {
				r := math.Round(float64(goals)*1000.0/float64(sess)) / 10.0
				rate = &r
			}
			out = append(out, model.DimensionRow{
				Key:             ch,
				Label:           ch,
				Sessions:        &sc,
				Visitors:        &vc,
				Pageviews:       &pc,
				GoalConversions: &gc,
				ConversionRate:  rate,
				Source:          "live",
			})
		}
	}
	return out
}

func (s *Store) queryPages(siteID, dateFrom, dateTo, col string) []model.DimensionRow {
	if col != "entry_path" && col != "exit_path" {
		col = "entry_path"
	}
	rows, err := s.db.Query(
		fmt.Sprintf(`SELECT %s AS p, COUNT(*) AS sess_cnt, COUNT(DISTINCT visitor_id) AS vis_cnt,
		        COALESCE(SUM(pageview_count),0) AS pv_cnt, COALESCE(SUM(has_goal),0) AS goal_cnt
		 FROM sessions
		 WHERE site_id = ? AND started_day >= ? AND started_day <= ?
		 GROUP BY p
		 ORDER BY sess_cnt DESC, p ASC
		 LIMIT 12`, col),
		siteID, dateFrom, dateTo,
	)
	out := make([]model.DimensionRow, 0)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var p string
		var sess, vis, pv, goals int
		if rows.Scan(&p, &sess, &vis, &pv, &goals) == nil {
			sc, vc, pc, gc := sess, vis, pv, goals
			var rate *float64
			if sess > 0 {
				r := math.Round(float64(goals)*1000.0/float64(sess)) / 10.0
				rate = &r
			}
			out = append(out, model.DimensionRow{
				Key:             p,
				Label:           p,
				Sessions:        &sc,
				Visitors:        &vc,
				Pageviews:       &pc,
				GoalConversions: &gc,
				ConversionRate:  rate,
				Source:          "live",
			})
		}
	}
	return out
}

func (s *Store) queryDevices(siteID, dateFrom, dateTo string) []model.DimensionRow {
	rows, err := s.db.Query(
		`SELECT device_type, COUNT(*) AS sess_cnt, COUNT(DISTINCT visitor_id) AS vis_cnt,
		        COALESCE(SUM(pageview_count),0) AS pv_cnt, COALESCE(SUM(has_goal),0) AS goal_cnt
		 FROM sessions
		 WHERE site_id = ? AND started_day >= ? AND started_day <= ?
		 GROUP BY device_type
		 ORDER BY sess_cnt DESC`,
		siteID, dateFrom, dateTo,
	)
	out := make([]model.DimensionRow, 0)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var dev string
		var sess, vis, pv, goals int
		if rows.Scan(&dev, &sess, &vis, &pv, &goals) == nil {
			sc, vc, pc, gc := sess, vis, pv, goals
			var rate *float64
			if sess > 0 {
				r := math.Round(float64(goals)*1000.0/float64(sess)) / 10.0
				rate = &r
			}
			out = append(out, model.DimensionRow{
				Key:             dev,
				Label:           dev,
				Sessions:        &sc,
				Visitors:        &vc,
				Pageviews:       &pc,
				GoalConversions: &gc,
				ConversionRate:  rate,
				Source:          "live",
			})
		}
	}
	return out
}

// RunFunnel evaluates a saved or ad-hoc funnel strictly on live consented sessionized events.
func (s *Store) RunFunnel(spec model.FunnelSpec, dateFrom, dateTo string, suppressSmallSamples bool) (*model.FunnelRunResult, error) {
	site, err := s.GetSiteByIDOrSlug(spec.SiteID)
	if err != nil {
		return nil, err
	}
	today := engine.DayInTimezone(time.Now().UTC(), site.Timezone)
	if dateTo == "" {
		dateTo = today
	}
	endT, _ := time.Parse("2006-01-02", dateTo)
	if dateFrom == "" {
		dateFrom = endT.AddDate(0, 0, -13).Format("2006-01-02")
	}
	startT, _ := time.Parse("2006-01-02", dateFrom)
	spanDays := int(endT.Sub(startT).Hours()/24) + 1
	prevTo := startT.AddDate(0, 0, -1).Format("2006-01-02")
	prevFrom := startT.AddDate(0, 0, -spanDays).Format("2006-01-02")

	evs, err := s.listAllConsentedEvents(site.ID)
	if err != nil {
		return nil, err
	}
	cur := engine.EvaluateOrderedFunnel(spec, evs, dateFrom, dateTo, suppressSmallSamples)
	prev := engine.EvaluateOrderedFunnel(spec, evs, prevFrom, prevTo, suppressSmallSamples)
	if prev.OverallConversion != nil {
		cur.PreviousConversion = prev.OverallConversion
		if cur.OverallConversion != nil {
			delta := math.Round((*cur.OverallConversion-*prev.OverallConversion)*10.0) / 10.0
			cur.ConversionDeltaPct = &delta
		}
	}
	return &cur, nil
}

// GetCohort computes first-visit Day 0..7 retention strictly on live consented events.
func (s *Store) GetCohort(siteID, dateFrom, dateTo string, suppressSmallSamples bool) (*model.CohortResult, error) {
	site, err := s.GetSiteByIDOrSlug(siteID)
	if err != nil {
		return nil, err
	}
	today := engine.DayInTimezone(time.Now().UTC(), site.Timezone)
	if dateTo == "" {
		dateTo = today
	}
	endT, _ := time.Parse("2006-01-02", dateTo)
	if dateFrom == "" {
		dateFrom = endT.AddDate(0, 0, -10).Format("2006-01-02")
	}

	evs, err := s.listAllConsentedEvents(site.ID)
	if err != nil {
		return nil, err
	}
	var anonPV int
	_ = s.db.QueryRow(
		`SELECT COALESCE(SUM(anon_pageviews),0) FROM daily_rollups WHERE site_id = ? AND source = 'live'`,
		site.ID,
	).Scan(&anonPV)

	res := engine.ComputeCohorts(*site, evs, anonPV, dateFrom, dateTo, today, suppressSmallSamples)
	return &res, nil
}

// Right to Erasure: delete all raw events & sessions for a given anonymous visitor ID (raw or hashed)
// and re-aggregate affected live daily_rollups.
func (s *Store) EraseVisitorData(siteID, visitorInput string, actor *model.User) (*model.ErasureJob, error) {
	site, err := s.GetSiteByIDOrSlug(siteID)
	if err != nil {
		return nil, err
	}
	raw := strings.TrimSpace(visitorInput)
	if raw == "" {
		return nil, fmt.Errorf("%w: visitorId is required", ErrInvalid)
	}
	hashed := raw
	if !strings.HasPrefix(raw, "v_") {
		hashed = engine.HashVisitorID(site.ID, raw)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	// Collect affected days before deletion
	daysSet := make(map[string]bool)
	dRows, err := tx.Query(`SELECT DISTINCT occurred_day FROM events WHERE site_id = ? AND visitor_id = ?`, site.ID, hashed)
	if err == nil {
		for dRows.Next() {
			var d string
			if dRows.Scan(&d) == nil && d != "" {
				daysSet[d] = true
			}
		}
		dRows.Close()
	}

	evRes, err := tx.Exec(`DELETE FROM events WHERE site_id = ? AND visitor_id = ?`, site.ID, hashed)
	if err != nil {
		return nil, err
	}
	delEv, _ := evRes.RowsAffected()

	sRes, err := tx.Exec(`DELETE FROM sessions WHERE site_id = ? AND visitor_id = ?`, site.ID, hashed)
	if err != nil {
		return nil, err
	}
	delSess, _ := sRes.RowsAffected()

	for day := range daysSet {
		if err := s.recomputeLiveRollupDayTx(tx, site.ID, day); err != nil {
			return nil, err
		}
	}

	now := nowUTC()
	job := model.ErasureJob{
		ID:              "er_" + randomHex(5),
		SiteID:          site.ID,
		VisitorIDHash:   hashed,
		DeletedEvents:   int(delEv),
		DeletedSessions: int(delSess),
		Status:          "completed",
		CreatedAt:       now,
		CompletedAt:     now,
	}
	if actor != nil {
		job.ActorID = actor.ID
		job.ActorName = actor.Nickname
	}
	_, err = tx.Exec(
		`INSERT INTO erasure_jobs (id, site_id, visitor_id_hash, deleted_events, deleted_sessions, status, actor_id, actor_name, created_at, completed_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		job.ID, job.SiteID, job.VisitorIDHash, job.DeletedEvents, job.DeletedSessions,
		job.Status, job.ActorID, job.ActorName, job.CreatedAt, job.CompletedAt,
	)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	s.LogAudit(site.ID, "erasure", job.ID, "erase_visitor", job.ActorID, job.ActorName, fmt.Sprintf("deleted %d events, %d sessions", job.DeletedEvents, job.DeletedSessions))
	return &job, nil
}

func (s *Store) ListErasureJobs(siteID string) ([]model.ErasureJob, error) {
	rows, err := s.db.Query(
		`SELECT id, site_id, visitor_id_hash, deleted_events, deleted_sessions, status, actor_id, actor_name, created_at, completed_at
		 FROM erasure_jobs WHERE site_id = ? ORDER BY created_at DESC LIMIT 30`,
		siteID,
	)
	out := make([]model.ErasureJob, 0)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var j model.ErasureJob
		if rows.Scan(&j.ID, &j.SiteID, &j.VisitorIDHash, &j.DeletedEvents, &j.DeletedSessions, &j.Status, &j.ActorID, &j.ActorName, &j.CreatedAt, &j.CompletedAt) == nil {
			out = append(out, j)
		}
	}
	return out, nil
}

// Historical CSV Import (strictly stored in daily_rollups with source='historical_import')
// Expected CSV columns: day,channel,device_type,path_template,pageviews,sessions,visitors,goal_conversions
func (s *Store) ImportHistoricalCSV(siteID, filename, csvContent string, dryRun bool, actor *model.User) (*model.ImportRun, error) {
	site, err := s.GetSiteByIDOrSlug(siteID)
	if err != nil {
		return nil, err
	}
	cleaned := strings.TrimPrefix(csvContent, "\xEF\xBB\xBF")
	r := csv.NewReader(strings.NewReader(cleaned))
	r.FieldsPerRecord = -1

	header, err := r.Read()
	if err != nil {
		return nil, fmt.Errorf("%w: empty or invalid CSV", ErrInvalid)
	}
	colIdx := make(map[string]int)
	for i, h := range header {
		colIdx[strings.ToLower(strings.TrimSpace(h))] = i
	}
	if _, ok := colIdx["day"]; !ok {
		return nil, fmt.Errorf("%w: CSV must include 'day' column (YYYY-MM-DD)", ErrInvalid)
	}

	type parsedRow struct {
		day     string
		channel string
		device  string
		path    string
		pv      int
		sess    int
		vis     int
		goals   int
	}

	parsed := make([]parsedRow, 0)
	errs := make([]model.ImportErrorRow, 0)
	total := 0
	rowNum := 1
	for {
		rec, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		rowNum++
		if err != nil {
			errs = append(errs, model.ImportErrorRow{Row: rowNum, Reason: "malformed CSV row"})
			total++
			continue
		}
		if len(rec) == 0 || (len(rec) == 1 && strings.TrimSpace(rec[0]) == "") {
			continue
		}
		total++
		if total > 10000 {
			errs = append(errs, model.ImportErrorRow{Row: rowNum, Reason: "exceeded 10,000 row limit"})
			break
		}
		get := func(name, def string) string {
			idx, ok := colIdx[name]
			if !ok || idx >= len(rec) {
				return def
			}
			v := strings.TrimSpace(rec[idx])
			if v == "" {
				return def
			}
			return v
		}
		day := get("day", "")
		if !engine.IsValidDate(day) {
			errs = append(errs, model.ImportErrorRow{Row: rowNum, Reason: "invalid day format (expected YYYY-MM-DD)"})
			continue
		}
		pv, err1 := strconv.Atoi(get("pageviews", "0"))
		sess, err2 := strconv.Atoi(get("sessions", "0"))
		vis, err3 := strconv.Atoi(get("visitors", "0"))
		goals, err4 := strconv.Atoi(get("goal_conversions", "0"))
		if err1 != nil || err2 != nil || err3 != nil || err4 != nil || pv < 0 || sess < 0 || vis < 0 || goals < 0 {
			errs = append(errs, model.ImportErrorRow{Row: rowNum, Reason: "numeric columns must be non-negative integers"})
			continue
		}
		ch := strings.ToLower(get("channel", "direct"))
		dev := strings.ToLower(get("device_type", "desktop"))
		p := get("path_template", "/")
		if !strings.HasPrefix(p, "/") {
			p = "/" + p
		}
		parsed = append(parsed, parsedRow{
			day: day, channel: ch, device: dev, path: p,
			pv: pv, sess: sess, vis: vis, goals: goals,
		})
	}

	run := &model.ImportRun{
		ID:           "imp_" + randomHex(5),
		SiteID:       site.ID,
		Filename:     firstNonEmpty(strings.TrimSpace(filename), "historical.csv"),
		RowsTotal:    total,
		RowsImported: len(parsed),
		RowsSkipped:  0,
		RowsFailed:   len(errs),
		Errors:       errs,
		CreatedAt:    nowUTC(),
	}
	if actor != nil {
		run.ActorID = actor.ID
		run.ActorName = actor.Nickname
	}
	if dryRun {
		return run, nil
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	imported := 0
	skipped := 0
	now := nowUTC()
	for _, pr := range parsed {
		// Strictly source = 'historical_import' (isolated from live events/sessions/funnels/cohorts!)
		res, err := tx.Exec(
			`INSERT OR IGNORE INTO daily_rollups (
				id, site_id, day, source, channel, device_type, path_template,
				pageviews, sessions, visitors, anon_pageviews, goal_conversions, bounce_sessions, updated_at
			) VALUES (?, ?, ?, 'historical_import', ?, ?, ?, ?, ?, ?, 0, ?, 0, ?)`,
			uuid.NewString(), site.ID, pr.day, pr.channel, pr.device, pr.path,
			pr.pv, pr.sess, pr.vis, pr.goals, now,
		)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n > 0 {
			imported++
		} else {
			skipped++
		}
	}
	run.RowsImported = imported
	run.RowsSkipped = skipped

	_, err = tx.Exec(
		`INSERT INTO import_runs (id, site_id, filename, rows_total, rows_imported, rows_skipped, rows_failed, errors_json, actor_id, actor_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		run.ID, run.SiteID, run.Filename, run.RowsTotal, run.RowsImported, run.RowsSkipped, run.RowsFailed,
		mustJSON(run.Errors), run.ActorID, run.ActorName, run.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	s.LogAudit(site.ID, "historical_import", run.ID, "import", run.ActorID, run.ActorName, fmt.Sprintf("imported=%d skipped=%d failed=%d", imported, skipped, run.RowsFailed))
	return run, nil
}

func (s *Store) ListImportRuns(siteID string) ([]model.ImportRun, error) {
	rows, err := s.db.Query(
		`SELECT id, site_id, filename, rows_total, rows_imported, rows_skipped, rows_failed, errors_json, actor_id, actor_name, created_at
		 FROM import_runs WHERE site_id = ? ORDER BY created_at DESC LIMIT 30`,
		siteID,
	)
	out := make([]model.ImportRun, 0)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r model.ImportRun
		var errJSON string
		if rows.Scan(&r.ID, &r.SiteID, &r.Filename, &r.RowsTotal, &r.RowsImported, &r.RowsSkipped, &r.RowsFailed, &errJSON, &r.ActorID, &r.ActorName, &r.CreatedAt) == nil {
			r.Errors = make([]model.ImportErrorRow, 0)
			_ = json.Unmarshal([]byte(errJSON), &r.Errors)
			if r.Errors == nil {
				r.Errors = make([]model.ImportErrorRow, 0)
			}
			out = append(out, r)
		}
	}
	return out, nil
}

// Alerts (dual condition: min visitor/session volume + period-over-period drop %)

func (s *Store) ListAlertRules(siteID string) ([]model.AlertRule, error) {
	rows, err := s.db.Query(
		`SELECT id, site_id, name, metric, min_visitors, drop_percent, compare_days, funnel_id,
		        notify_dialog_id, enabled, last_checked_at, last_triggered_at, last_status, last_summary, created_at, updated_at
		 FROM alert_rules WHERE site_id = ? ORDER BY created_at DESC`,
		siteID,
	)
	out := make([]model.AlertRule, 0)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r model.AlertRule
		var en int
		if rows.Scan(
			&r.ID, &r.SiteID, &r.Name, &r.Metric, &r.MinVisitors, &r.DropPercent, &r.CompareDays, &r.FunnelID,
			&r.NotifyDialogID, &en, &r.LastCheckedAt, &r.LastTriggeredAt, &r.LastStatus, &r.LastSummary, &r.CreatedAt, &r.UpdatedAt,
		) == nil {
			r.Enabled = en != 0
			out = append(out, r)
		}
	}
	return out, nil
}

func (s *Store) SaveAlertRule(siteID string, r model.AlertRule, actor *model.User) (*model.AlertRule, error) {
	name := strings.TrimSpace(r.Name)
	if name == "" {
		return nil, fmt.Errorf("%w: alert rule name is required", ErrInvalid)
	}
	if r.Metric != "sessions" && r.Metric != "pageviews" && r.Metric != "goal_conversions" && r.Metric != "funnel_rate" {
		r.Metric = "sessions"
	}
	if r.MinVisitors < 1 {
		r.MinVisitors = 20
	}
	if r.DropPercent <= 0 {
		r.DropPercent = 25
	}
	if r.CompareDays <= 0 {
		r.CompareDays = 7
	}
	en := 0
	if r.Enabled {
		en = 1
	}
	now := nowUTC()
	if strings.TrimSpace(r.ID) == "" {
		r.ID = "al_" + randomHex(5)
		r.SiteID = siteID
		r.LastStatus = "idle"
		r.CreatedAt = now
		r.UpdatedAt = now
		_, err := s.db.Exec(
			`INSERT INTO alert_rules (
				id, site_id, name, metric, min_visitors, drop_percent, compare_days, funnel_id,
				notify_dialog_id, enabled, last_checked_at, last_triggered_at, last_status, last_summary, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 'idle', '', ?, ?)`,
			r.ID, siteID, name, r.Metric, r.MinVisitors, r.DropPercent, r.CompareDays, r.FunnelID,
			r.NotifyDialogID, en, now, now,
		)
		if err != nil {
			return nil, err
		}
	} else {
		r.UpdatedAt = now
		res, err := s.db.Exec(
			`UPDATE alert_rules SET name = ?, metric = ?, min_visitors = ?, drop_percent = ?, compare_days = ?,
			 funnel_id = ?, notify_dialog_id = ?, enabled = ?, updated_at = ?
			 WHERE id = ? AND site_id = ?`,
			name, r.Metric, r.MinVisitors, r.DropPercent, r.CompareDays,
			r.FunnelID, r.NotifyDialogID, en, now, r.ID, siteID,
		)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return nil, ErrNotFound
		}
	}
	if actor != nil {
		s.LogAudit(siteID, "alert_rule", r.ID, "save", actor.ID, actor.Nickname, name)
	}
	rules, _ := s.ListAlertRules(siteID)
	for _, item := range rules {
		if item.ID == r.ID {
			cp := item
			return &cp, nil
		}
	}
	return &r, nil
}

func (s *Store) DeleteAlertRule(siteID, alertID string, actor *model.User) error {
	res, err := s.db.Exec(`DELETE FROM alert_rules WHERE id = ? AND site_id = ?`, alertID, siteID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	if actor != nil {
		s.LogAudit(siteID, "alert_rule", alertID, "delete", actor.ID, actor.Nickname, "")
	}
	return nil
}

func (s *Store) EvaluateAlertRule(siteID, alertID string) (*model.AlertEvaluation, error) {
	rules, err := s.ListAlertRules(siteID)
	if err != nil {
		return nil, err
	}
	var rule *model.AlertRule
	for i := range rules {
		if rules[i].ID == alertID {
			rule = &rules[i]
			break
		}
	}
	if rule == nil {
		return nil, ErrNotFound
	}
	site, err := s.GetSiteByIDOrSlug(siteID)
	if err != nil {
		return nil, err
	}

	today := engine.DayInTimezone(time.Now().UTC(), site.Timezone)
	endT, _ := time.Parse("2006-01-02", today)
	days := rule.CompareDays
	if days <= 0 {
		days = 7
	}
	curFrom := endT.AddDate(0, 0, -(days - 1)).Format("2006-01-02")
	prevToT := endT.AddDate(0, 0, -days)
	prevFrom := prevToT.AddDate(0, 0, -(days - 1)).Format("2006-01-02")
	prevTo := prevToT.Format("2006-01-02")

	curPV, curSess, curVis, curGoals, _, _, _ := s.periodLiveTotals(site.ID, curFrom, today)
	prevPV, prevSess, prevVis, prevGoals, _, _, _ := s.periodLiveTotals(site.ID, prevFrom, prevTo)

	var curVal, prevVal float64
	switch rule.Metric {
	case "pageviews":
		curVal, prevVal = float64(curPV), float64(prevPV)
	case "goal_conversions":
		curVal, prevVal = float64(curGoals), float64(prevGoals)
	case "funnel_rate":
		if rule.FunnelID != "" {
			if fn, err := s.GetFunnel(site.ID, rule.FunnelID); err == nil {
				if run, err := s.RunFunnel(*fn, curFrom, today, false); err == nil {
					if run.OverallConversion != nil {
						curVal = *run.OverallConversion
					}
					if run.PreviousConversion != nil {
						prevVal = *run.PreviousConversion
					}
				}
			}
		}
	default:
		curVal, prevVal = float64(curSess), float64(prevSess)
	}

	// Dual condition: volume baseline >= minVisitors AND drop >= dropPercent
	thresholdMet := prevVis >= rule.MinVisitors || curVis >= rule.MinVisitors
	var dropPct *float64
	dropMet := false
	if prevVal > 0 {
		d := math.Round((prevVal-curVal)*1000.0/prevVal) / 10.0
		dropPct = &d
		if d >= rule.DropPercent {
			dropMet = true
		}
	}

	triggered := thresholdMet && dropMet
	status := "ok"
	summary := fmt.Sprintf("Current %.1f vs Previous %.1f (visitors=%d/%d)", curVal, prevVal, curVis, prevVis)
	if !thresholdMet {
		status = "below_threshold"
		summary = fmt.Sprintf("Visitor baseline below threshold (%d < %d); alert suppressed.", maxInt(curVis, prevVis), rule.MinVisitors)
	} else if triggered && dropPct != nil {
		status = "triggered"
		summary = fmt.Sprintf("Alert triggered: %s dropped %.1f%% (>= %.1f%%) with %d visitors.", rule.Metric, *dropPct, rule.DropPercent, maxInt(curVis, prevVis))
	}

	now := nowUTC()
	trigAt := rule.LastTriggeredAt
	if triggered {
		trigAt = now
	}
	_, _ = s.db.Exec(
		`UPDATE alert_rules SET last_checked_at = ?, last_triggered_at = ?, last_status = ?, last_summary = ?, updated_at = ? WHERE id = ?`,
		now, trigAt, status, summary, now, rule.ID,
	)

	return &model.AlertEvaluation{
		RuleID:         rule.ID,
		Triggered:      triggered,
		Status:         status,
		CurrentVolume:  curVis,
		PreviousVolume: prevVis,
		CurrentValue:   curVal,
		PreviousValue:  prevVal,
		DropPct:        dropPct,
		ThresholdMet:   thresholdMet,
		DropMet:        dropMet,
		Summary:        summary,
		CheckedAt:      now,
	}, nil
}

// Frozen Report Grants (strict k-anonymity < 10 suppression baked into frozen snapshot)

type CreateShareInput struct {
	Title          string   `json:"title"`
	DateFrom       string   `json:"dateFrom"`
	DateTo         string   `json:"dateTo"`
	FunnelID       string   `json:"funnelId"`
	IncludeCohort  bool     `json:"includeCohort"`
	ExpiresInDays  int      `json:"expiresInDays"`
	Passcode       string   `json:"passcode"`
	MaxViews       int      `json:"maxViews"`
	AllowedOrigins []string `json:"allowedOrigins"`
}

func (s *Store) CreateReportGrant(siteID string, in CreateShareInput, actor *model.User) (*model.ReportGrant, error) {
	site, err := s.GetSiteByIDOrSlug(siteID)
	if err != nil {
		return nil, err
	}
	// ALWAYS enforce k-anonymity suppression (sessions < 10) on frozen shares!
	summary, err := s.GetSiteSummary(site.ID, in.DateFrom, in.DateTo, true)
	if err != nil {
		return nil, err
	}

	snap := model.FrozenSnapshot{
		GeneratedAt:         nowUTC(),
		SiteName:            site.Name,
		Timezone:            site.Timezone,
		DateFrom:            summary.DateFrom,
		DateTo:              summary.DateTo,
		SuppressedThreshold: engine.KAnonymityMinSessions,
		KAnonymityNotice:    fmt.Sprintf("Privacy protection active: any dimension row or cell with fewer than %d sessions is suppressed.", engine.KAnonymityMinSessions),
		Pageviews:           int(summary.Pageviews.Current),
		Sessions:            int(summary.Sessions.Current),
		Visitors:            int(summary.Visitors.Current),
		GoalConversions:     int(summary.GoalConversions.Current),
		Trend:               summary.Trend,
		Channels:            summary.Channels,
		LandingPages:        summary.LandingPages,
		Devices:             summary.Devices,
	}

	if strings.TrimSpace(in.FunnelID) != "" {
		if fn, err := s.GetFunnel(site.ID, in.FunnelID); err == nil {
			if run, err := s.RunFunnel(*fn, summary.DateFrom, summary.DateTo, true); err == nil {
				snap.Funnel = run
			}
		}
	}
	if in.IncludeCohort {
		if coh, err := s.GetCohort(site.ID, summary.DateFrom, summary.DateTo, true); err == nil {
			snap.Cohort = coh
		}
	}

	rawToken := "shr_" + randomHex(16)
	tokenHash := engine.HashToken(rawToken)
	passHash := ""
	if p := strings.TrimSpace(in.Passcode); p != "" {
		passHash = engine.HashToken(p)
	}
	expAt := ""
	if in.ExpiresInDays > 0 {
		expAt = time.Now().UTC().AddDate(0, 0, in.ExpiresInDays).Format(time.RFC3339)
	}
	if in.AllowedOrigins == nil {
		in.AllowedOrigins = make([]string, 0)
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = fmt.Sprintf("%s (%s ~ %s)", site.Name, summary.DateFrom, summary.DateTo)
	}

	id := "rg_" + randomHex(6)
	now := nowUTC()
	var actorID int64
	var actorName string
	if actor != nil {
		actorID = actor.ID
		actorName = actor.Nickname
	}

	_, err = s.db.Exec(
		`INSERT INTO report_grants (
			id, site_id, token_hash, share_token, title, date_from, date_to,
			snapshot_json, passcode_hash, expires_at, revoked_at, max_views, view_count,
			allowed_origins_json, created_by, created_by_name, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 0, ?, ?, ?, ?)`,
		id, site.ID, tokenHash, rawToken, title, summary.DateFrom, summary.DateTo,
		mustJSON(snap), passHash, expAt, in.MaxViews, mustJSON(in.AllowedOrigins), actorID, actorName, now,
	)
	if err != nil {
		return nil, err
	}
	s.LogAudit(site.ID, "report_grant", id, "create_share", actorID, actorName, title)

	return &model.ReportGrant{
		ID:             id,
		SiteID:         site.ID,
		Title:          title,
		DateFrom:       summary.DateFrom,
		DateTo:         summary.DateTo,
		HasPasscode:    passHash != "",
		ExpiresAt:      expAt,
		MaxViews:       in.MaxViews,
		ViewCount:      0,
		AllowedOrigins: in.AllowedOrigins,
		ShareToken:     rawToken,
		Status:         "active",
		CreatedBy:      actorID,
		CreatedByName:  actorName,
		CreatedAt:      now,
		Snapshot:       &snap,
	}, nil
}

func (s *Store) ListReportGrants(siteID string) ([]model.ReportGrant, error) {
	rows, err := s.db.Query(
		`SELECT id, site_id, share_token, title, date_from, date_to, passcode_hash,
		        expires_at, revoked_at, max_views, view_count, allowed_origins_json,
		        created_by, created_by_name, created_at
		 FROM report_grants WHERE site_id = ? ORDER BY created_at DESC`,
		siteID,
	)
	out := make([]model.ReportGrant, 0)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	now := time.Now().UTC()
	for rows.Next() {
		var g model.ReportGrant
		var passHash, originsJSON string
		if rows.Scan(
			&g.ID, &g.SiteID, &g.ShareToken, &g.Title, &g.DateFrom, &g.DateTo, &passHash,
			&g.ExpiresAt, &g.RevokedAt, &g.MaxViews, &g.ViewCount, &originsJSON,
			&g.CreatedBy, &g.CreatedByName, &g.CreatedAt,
		) == nil {
			g.HasPasscode = passHash != ""
			g.AllowedOrigins = unmarshalStrings(originsJSON)
			g.Status = computeGrantStatus(g, now)
			out = append(out, g)
		}
	}
	return out, nil
}

func (s *Store) RevokeReportGrant(siteID, grantID string, actor *model.User) error {
	res, err := s.db.Exec(
		`UPDATE report_grants SET revoked_at = ? WHERE id = ? AND site_id = ? AND revoked_at = ''`,
		nowUTC(), grantID, siteID,
	)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	if actor != nil {
		s.LogAudit(siteID, "report_grant", grantID, "revoke", actor.ID, actor.Nickname, "")
	}
	return nil
}

// ResolvePublicShare validates share token, expiry, revocation, max views, and optional passcode.
// Returns strictly the frozen k-anonymity-suppressed snapshot.
func (s *Store) ResolvePublicShare(rawToken, passcode string, countView bool) (*model.ReportGrant, bool, error) {
	hash := engine.HashToken(rawToken)
	var g model.ReportGrant
	var snapJSON, passHash, originsJSON string
	err := s.db.QueryRow(
		`SELECT id, site_id, title, date_from, date_to, snapshot_json, passcode_hash,
		        expires_at, revoked_at, max_views, view_count, allowed_origins_json,
		        created_by, created_by_name, created_at
		 FROM report_grants WHERE token_hash = ?`,
		hash,
	).Scan(
		&g.ID, &g.SiteID, &g.Title, &g.DateFrom, &g.DateTo, &snapJSON, &passHash,
		&g.ExpiresAt, &g.RevokedAt, &g.MaxViews, &g.ViewCount, &originsJSON,
		&g.CreatedBy, &g.CreatedByName, &g.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, false, ErrNotFound
	}
	if err != nil {
		return nil, false, err
	}
	g.HasPasscode = passHash != ""
	g.AllowedOrigins = unmarshalStrings(originsJSON)
	g.Status = computeGrantStatus(g, time.Now().UTC())
	if g.Status != "active" {
		// Unified neutral failure for expired/revoked/exhausted
		return nil, false, ErrNotFound
	}
	if g.HasPasscode {
		if strings.TrimSpace(passcode) == "" || engine.HashToken(passcode) != passHash {
			return &model.ReportGrant{
				ID:          g.ID,
				Title:       g.Title,
				HasPasscode: true,
				Status:      "active",
			}, true, nil
		}
	}

	var snap model.FrozenSnapshot
	if err := json.Unmarshal([]byte(snapJSON), &snap); err != nil {
		return nil, false, err
	}
	// Re-assert non-nil slices and k-anonymity suppression defense-in-depth
	snap.Channels = engine.SuppressDimensionRows(snap.Channels, engine.KAnonymityMinSessions)
	snap.LandingPages = engine.SuppressDimensionRows(snap.LandingPages, engine.KAnonymityMinSessions)
	snap.Devices = engine.SuppressDimensionRows(snap.Devices, engine.KAnonymityMinSessions)
	if snap.Trend == nil {
		snap.Trend = make([]model.DailyPoint, 0)
	}
	g.Snapshot = &snap

	if countView {
		_, _ = s.db.Exec(`UPDATE report_grants SET view_count = view_count + 1 WHERE id = ?`, g.ID)
		g.ViewCount++
	}
	return &g, false, nil
}

func computeGrantStatus(g model.ReportGrant, now time.Time) string {
	if g.RevokedAt != "" {
		return "revoked"
	}
	if g.ExpiresAt != "" {
		if exp, err := time.Parse(time.RFC3339, g.ExpiresAt); err == nil && now.After(exp) {
			return "expired"
		}
	}
	if g.MaxViews > 0 && g.ViewCount >= g.MaxViews {
		return "exhausted"
	}
	return "active"
}

// GetDashboard aggregates workspace-wide 7-day metrics across sites accessible to the user.
func (s *Store) GetDashboard(user *model.User) (*model.DashboardOverview, error) {
	sites, err := s.ListSitesForUser(user)
	if err != nil {
		return nil, err
	}
	out := &model.DashboardOverview{
		User:  *user,
		Sites: sites,
	}
	out.SiteCount = len(sites)

	today := time.Now().UTC().Format("2006-01-02")
	from7 := time.Now().UTC().AddDate(0, 0, -6).Format("2006-01-02")

	for _, st := range sites {
		pv, sess, _, goals, _, _, _ := s.periodLiveTotals(st.ID, from7, today)
		out.TotalPageviews7d += pv
		out.TotalSessions7d += sess
		out.TotalConversions7d += goals

		var botCnt int
		_ = s.db.QueryRow(
			`SELECT COALESCE(SUM(bot_filtered_count),0) FROM ingest_filter_stats WHERE site_id = ? AND day >= ?`,
			st.ID, from7,
		).Scan(&botCnt)
		out.BotFiltered7d += botCnt

		grants, _ := s.ListReportGrants(st.ID)
		for _, g := range grants {
			if g.Status == "active" {
				out.ActiveShareCount++
			}
		}
		var alertCnt int
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM alert_rules WHERE site_id = ? AND enabled = 1`, st.ID).Scan(&alertCnt)
		out.ActiveAlertCount += alertCnt
	}

	sort.Slice(out.Sites, func(i, j int) bool { return out.Sites[i].CreatedAt < out.Sites[j].CreatedAt })
	return out, nil
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
