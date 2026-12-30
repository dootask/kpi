package repo

import (
	"fmt"
	"time"

	"github.com/dootask/analytics/internal/engine"
	"github.com/dootask/analytics/internal/model"
	"github.com/google/uuid"
)

// SeedIfEmpty populates a realistic fictional Order Mall ("订单商城 Web") product analytics dataset
// plus an anonymous-PV docs site to showcase consent gates, ordered checkout funnel, 7-day cohort retention,
// historical CSV isolation, bot filtering, and k-anonymity (<10) suppression.
func (s *Store) SeedIfEmpty() error {
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM sites`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)

	// Site 1: Order Mall Web (consent_required)
	site1ID := "site_order_mall"
	site1Key := "pa_order_mall_demo_key_01"
	site1 := model.Site{
		ID:          site1ID,
		Slug:        "order-mall-web",
		Name:        "订单商城 Web",
		Description: "虚构订单电商业务主站：追踪商品浏览、加购、结账发起到订单支付的隐私友好转化漏斗与留存。",
		SiteKey:     site1Key,
		Timezone:    "Asia/Shanghai",
		ConsentMode: "consent_required",
		DomainAllowlist: []string{
			"shop.example.com",
			"checkout.example.com",
		},
		PathRules: []model.PathRule{
			{Pattern: `^/orders/[0-9A-Za-z_-]+$`, Template: "/orders/:id"},
			{Pattern: `^/products/[0-9A-Za-z_-]+$`, Template: "/products/:id"},
			{Pattern: `^/checkout/[0-9A-Za-z_-]+$`, Template: "/checkout/:step"},
		},
		UTMAllowlist:          []string{"utm_source", "utm_medium", "utm_campaign"},
		PropAllowlist:         []string{"category", "plan", "currency", "coupon_type", "step"},
		MaxProps:              8,
		MaxPropCardinality:    40,
		ExcludeInternalTokens: []string{"qa-internal-2026"},
		BotFilterEnabled:      true,
		RawRetentionDays:      30,
		RollupRetentionMonths: 13,
		DailyEventQuota:       50000,
	}

	_, err := s.db.Exec(
		`INSERT INTO sites (
			id, slug, name, description, site_key, timezone, consent_mode,
			domain_allowlist_json, path_rules_json, utm_allowlist_json, prop_allowlist_json,
			max_props, max_prop_cardinality, exclude_internal_tokens_json, bot_filter_enabled,
			raw_retention_days, rollup_retention_months, daily_event_quota,
			notify_dialog_id, created_by, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 0, 0, ?, ?)`,
		site1.ID, site1.Slug, site1.Name, site1.Description, site1.SiteKey, site1.Timezone, site1.ConsentMode,
		mustJSON(site1.DomainAllowlist), mustJSON(site1.PathRules), mustJSON(site1.UTMAllowlist), mustJSON(site1.PropAllowlist),
		site1.MaxProps, site1.MaxPropCardinality, mustJSON(site1.ExcludeInternalTokens),
		site1.RawRetentionDays, site1.RollupRetentionMonths, site1.DailyEventQuota, nowStr, nowStr,
	)
	if err != nil {
		return err
	}

	// Site 2: Docs Portal (anonymous_pv - demonstrates cross-day retention unavailable notice)
	site2ID := "site_docs_portal"
	site2Key := "pa_docs_portal_demo_key_02"
	_, err = s.db.Exec(
		`INSERT INTO sites (
			id, slug, name, description, site_key, timezone, consent_mode,
			domain_allowlist_json, path_rules_json, utm_allowlist_json, prop_allowlist_json,
			max_props, max_prop_cardinality, exclude_internal_tokens_json, bot_filter_enabled,
			raw_retention_days, rollup_retention_months, daily_event_quota,
			notify_dialog_id, created_by, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, 'Asia/Shanghai', 'anonymous_pv', ?, ?, ?, ?, 6, 30, '[]', 1, 30, 13, 30000, 0, 0, ?, ?)`,
		site2ID, "docs-portal", "帮助文档中心", "匿名聚合 PV 模式站点：无持久访客标识，用于演示跨日留存不可用与覆盖口径提示。",
		site2Key, mustJSON([]string{"docs.example.com"}),
		mustJSON([]model.PathRule{{Pattern: `^/guides/[0-9A-Za-z_-]+$`, Template: "/guides/:slug"}}),
		mustJSON([]string{"utm_source", "utm_medium"}), mustJSON([]string{"section"}), nowStr, nowStr,
	)
	if err != nil {
		return err
	}

	// Event dictionary for Site 1
	specs := []model.EventSpec{
		{
			EventName: "page_view", DisplayName: "页面浏览", Category: "navigation",
			Description: "用户访问商城页面（路径已自动模板化，不含查询串）",
			PropSchema:  []model.PropSchemaItem{{Name: "category", Type: "string", Description: "商品类目", Allowed: true}},
			IsGoal:      false,
		},
		{
			EventName: "product_view", DisplayName: "查看商品详情", Category: "engagement",
			Description: "进入商品详情页浏览规格与库存",
			PropSchema:  []model.PropSchemaItem{{Name: "category", Type: "string", Description: "商品类目", Allowed: true}},
			IsGoal:      false,
		},
		{
			EventName: "add_to_cart", DisplayName: "加入购物车", Category: "engagement",
			Description: "点击加入购物车按钮",
			PropSchema:  []model.PropSchemaItem{{Name: "category", Type: "string", Description: "类目", Allowed: true}, {Name: "currency", Type: "string", Description: "币种", Allowed: true}},
			IsGoal:      false,
		},
		{
			EventName: "checkout_start", DisplayName: "发起结账", Category: "conversion",
			Description: "进入结账确认页",
			PropSchema:  []model.PropSchemaItem{{Name: "step", Type: "string", Description: "结账阶段", Allowed: true}, {Name: "coupon_type", Type: "string", Description: "优惠券类型", Allowed: true}},
			IsGoal:      false,
		},
		{
			EventName: "order_paid", DisplayName: "订单支付完成", Category: "conversion",
			Description: "订单支付成功核心转化目标",
			PropSchema:  []model.PropSchemaItem{{Name: "currency", Type: "string", Description: "币种", Allowed: true}, {Name: "plan", Type: "string", Description: "订单档位", Allowed: true}},
			IsGoal:      true,
		},
	}
	for _, sp := range specs {
		goalInt := 0
		if sp.IsGoal {
			goalInt = 1
		}
		_, _ = s.db.Exec(
			`INSERT INTO event_specs (id, site_id, event_name, display_name, category, description, prop_schema_json, is_goal, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			uuid.NewString(), site1ID, sp.EventName, sp.DisplayName, sp.Category, sp.Description, mustJSON(sp.PropSchema), goalInt, nowStr, nowStr,
		)
	}
	_, _ = s.db.Exec(
		`INSERT INTO event_specs (id, site_id, event_name, display_name, category, description, prop_schema_json, is_goal, created_at, updated_at)
		 VALUES (?, ?, 'page_view', '文档页浏览', 'navigation', '匿名聚合文档访问', '[]', 0, ?, ?)`,
		uuid.NewString(), site2ID, nowStr, nowStr,
	)

	// Funnels for Site 1
	checkoutFunnelID := "fn_order_checkout"
	checkoutSteps := []model.FunnelStepSpec{
		{EventName: "page_view", Label: "访问商城"},
		{EventName: "add_to_cart", Label: "加入购物车"},
		{EventName: "checkout_start", Label: "发起结账"},
		{EventName: "order_paid", Label: "支付完成"},
	}
	_, _ = s.db.Exec(
		`INSERT INTO funnel_specs (id, site_id, name, description, steps_json, window_minutes, created_by, created_at, updated_at)
		 VALUES (?, ?, '订单结账主漏斗', '追踪会话内从进站浏览到支付完成的全链路有序转化', ?, 30, 0, ?, ?)`,
		checkoutFunnelID, site1ID, mustJSON(checkoutSteps), nowStr, nowStr,
	)

	cartFunnelSteps := []model.FunnelStepSpec{
		{EventName: "page_view", Label: "商城着陆"},
		{EventName: "product_view", Label: "商品详情"},
		{EventName: "add_to_cart", Label: "加入购物车"},
	}
	_, _ = s.db.Exec(
		`INSERT INTO funnel_specs (id, site_id, name, description, steps_json, window_minutes, created_by, created_at, updated_at)
		 VALUES (?, ?, '商品详情加购漏斗', '衡量商品页到加购的转化效率', ?, 30, 0, ?, ?)`,
		"fn_product_cart", site1ID, mustJSON(cartFunnelSteps), nowStr, nowStr,
	)

	// Generate 12 days of deterministic consented events & sessions for Site 1
	// Including:
	// - Large channels (>= 15 sessions each): direct, search.example.com, utm:newsletter, social.example.com
	// - Small-sample niche channel (< 10 sessions): partner-beta.example.com (6 sessions -> demonstrates k-anonymity <10 suppression!)
	// - Day 0..10 cohorts with realistic Day-1 & Day-7 return visits + one empty cohort day (day -8) to demonstrate all 4 cohort states!
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	baseDay := time.Date(now.Year(), now.Month(), now.Day(), 10, 0, 0, 0, time.UTC)
	goalSet := map[string]bool{"order_paid": true}
	touchedDays := make(map[string]bool)
	touchedVisitors := make(map[string]bool)

	insertSeedEvent := func(vid, evName, pathTpl, refHost, utmSrc, utmMed, dev, browser, osName string, props map[string]string, ts time.Time) {
		day := engine.DayInTimezone(ts, site1.Timezone)
		touchedDays[day] = true
		touchedVisitors[vid] = true
		_, _ = tx.Exec(
			`INSERT INTO events (
				id, site_id, event_id, event_name, visitor_id, session_id, consent,
				path_template, referrer_host, utm_source, utm_medium, utm_campaign,
				device_type, browser, os, props_json, occurred_at, occurred_day, received_at, late_isolated
			) VALUES (?, ?, ?, ?, ?, '', 1, ?, ?, ?, ?, 'spring-order', ?, ?, ?, ?, ?, ?, ?, 0)`,
			uuid.NewString(), site1ID, uuid.NewString(), evName, vid,
			pathTpl, refHost, utmSrc, utmMed,
			dev, browser, osName, mustJSON(props),
			ts.UTC().Format(time.RFC3339), day, ts.UTC().Format(time.RFC3339),
		)
	}

	channels := []struct {
		ref    string
		utmSrc string
		utmMed string
	}{
		{"direct", "", ""},
		{"search.example.com", "", ""},
		{"direct", "launch", "email"},
		{"social.example.com", "", ""},
	}
	devices := []struct {
		dev     string
		browser string
		osName  string
	}{
		{"desktop", "Chrome", "macOS"},
		{"mobile", "Safari", "iOS"},
		{"desktop", "Edge", "Windows"},
		{"mobile", "Chrome", "Android"},
	}

	visitorCounter := 0
	for dayOffset := 11; dayOffset >= 0; dayOffset-- {
		dayTs := baseDay.AddDate(0, 0, -dayOffset)
		dayStr := engine.DayInTimezone(dayTs, site1.Timezone)

		// Leave dayOffset == 8 as an empty cohort day so Cohort matrix explicitly displays "empty" state!
		newVisitorsToday := 14
		if dayOffset == 8 {
			newVisitorsToday = 0
		} else if dayOffset == 0 {
			newVisitorsToday = 12
		} else if dayOffset == 5 {
			newVisitorsToday = 7 // Small cohort (< 10) to demonstrate k-anonymity suppression in cohort matrix!
		}

		for i := 0; i < newVisitorsToday; i++ {
			visitorCounter++
			vid := engine.HashVisitorID(site1ID, fmt.Sprintf("demo-visitor-%d", visitorCounter))
			ch := channels[(visitorCounter+i)%len(channels)]
			dv := devices[(visitorCounter+dayOffset)%len(devices)]
			// Make 5 sessions come from small-sample channel "partner-beta.example.com" (< 10 sessions total!)
			if dayOffset <= 4 && i == 0 {
				ch.ref = "partner-beta.example.com"
				ch.utmSrc = ""
				ch.utmMed = ""
			}

			sessStart := dayTs.Add(time.Duration(i*17) * time.Minute)
			if dayOffset == 0 && i >= newVisitorsToday-3 {
				// Make latest 3 sessions active within last 15 minutes for Live Active counter
				sessStart = now.Add(-time.Duration(12-i+newVisitorsToday-3) * time.Minute)
			}

			insertSeedEvent(vid, "page_view", "/", ch.ref, ch.utmSrc, ch.utmMed, dv.dev, dv.browser, dv.osName, map[string]string{"category": "electronics"}, sessStart)
			insertSeedEvent(vid, "product_view", "/products/:id", ch.ref, ch.utmSrc, ch.utmMed, dv.dev, dv.browser, dv.osName, map[string]string{"category": "electronics"}, sessStart.Add(45*time.Second))

			// ~68% add_to_cart
			if (visitorCounter % 10) < 7 {
				insertSeedEvent(vid, "add_to_cart", "/products/:id", ch.ref, ch.utmSrc, ch.utmMed, dv.dev, dv.browser, dv.osName, map[string]string{"category": "electronics", "currency": "CNY"}, sessStart.Add(2*time.Minute))
				// ~48% checkout_start
				if (visitorCounter % 10) < 5 {
					insertSeedEvent(vid, "checkout_start", "/checkout/:step", ch.ref, ch.utmSrc, ch.utmMed, dv.dev, dv.browser, dv.osName, map[string]string{"step": "confirm", "coupon_type": "member"}, sessStart.Add(4*time.Minute))
					// ~30% order_paid
					if (visitorCounter % 10) < 3 {
						insertSeedEvent(vid, "order_paid", "/orders/:id", ch.ref, ch.utmSrc, ch.utmMed, dv.dev, dv.browser, dv.osName, map[string]string{"currency": "CNY", "plan": "standard"}, sessStart.Add(6*time.Minute))
					}
				}
			}

			// Simulate realistic Day-1, Day-3, Day-7 retention returns (never beyond today)
			if dayOffset >= 1 && (i%3 == 0 || i%5 == 0) {
				retTs := dayTs.AddDate(0, 0, 1).Add(time.Duration(20+i*7) * time.Minute)
				if !retTs.After(now) {
					insertSeedEvent(vid, "page_view", "/products/:id", "direct", "", "", dv.dev, dv.browser, dv.osName, map[string]string{"category": "accessories"}, retTs)
				}
			}
			if dayOffset >= 3 && (i%4 == 0) {
				retTs := dayTs.AddDate(0, 0, 3).Add(time.Duration(35+i*5) * time.Minute)
				if !retTs.After(now) {
					insertSeedEvent(vid, "page_view", "/", "direct", "", "", dv.dev, dv.browser, dv.osName, map[string]string{"category": "electronics"}, retTs)
				}
			}
			if dayOffset >= 7 && (i%5 == 0) {
				retTs := dayTs.AddDate(0, 0, 7).Add(time.Duration(50+i*3) * time.Minute)
				if !retTs.After(now) {
					insertSeedEvent(vid, "page_view", "/orders/:id", "direct", "", "", dv.dev, dv.browser, dv.osName, map[string]string{"category": "electronics"}, retTs)
				}
			}
		}

		// Ingest filter stats per day (realistic bot / internal / consent drop metrics)
		accCnt := newVisitorsToday*3 + 6
		botCnt := 18 + (dayOffset%5)*4
		intCnt := 3 + (dayOffset % 3)
		conDrop := 9 + (dayOffset % 4)
		dedupCnt := 2 + (dayOffset % 2)
		lateRe := 0
		if dayOffset == 2 {
			lateRe = 2
		}
		recvCnt := accCnt + botCnt + intCnt + conDrop + dedupCnt
		_, _ = tx.Exec(
			`INSERT INTO ingest_filter_stats (
				site_id, day, received_count, accepted_count, dedup_count, bot_filtered_count,
				internal_filtered_count, domain_rejected_count, consent_dropped_count,
				consent_anon_pv_count, late_recomputed_count, late_isolated_count, quota_rejected_count
			) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, 0, 0)`,
			site1ID, dayStr, recvCnt, accCnt, dedupCnt, botCnt, intCnt, conDrop, lateRe,
		)

		// Site 2: anonymous PV only (no persistent visitors -> cohort retention unavailable!)
		apv := 42 + (dayOffset%4)*11
		_, _ = tx.Exec(
			`INSERT INTO daily_rollups (
				id, site_id, day, source, channel, device_type, path_template,
				pageviews, sessions, visitors, anon_pageviews, goal_conversions, bounce_sessions, updated_at
			) VALUES (?, ?, ?, 'live', 'search.example.com', 'desktop', '/guides/:slug', ?, 0, 0, ?, 0, 0, ?)`,
			uuid.NewString(), site2ID, dayStr, apv, apv, nowStr,
		)
		_, _ = tx.Exec(
			`INSERT INTO ingest_filter_stats (
				site_id, day, received_count, accepted_count, dedup_count, bot_filtered_count,
				internal_filtered_count, domain_rejected_count, consent_dropped_count,
				consent_anon_pv_count, late_recomputed_count, late_isolated_count, quota_rejected_count
			) VALUES (?, ?, ?, ?, 0, 12, 0, 0, 0, ?, 0, 0, 0)`,
			site2ID, dayStr, apv+12, apv, apv,
		)
	}

	// Build sessions and live daily_rollups for all seeded visitors
	for vid := range touchedVisitors {
		evsRows, err := tx.Query(
			`SELECT id, site_id, event_id, event_name, visitor_id, session_id, consent,
			        path_template, referrer_host, utm_source, utm_medium, utm_campaign,
			        device_type, browser, os, props_json, occurred_at, occurred_day, received_at, late_isolated
			 FROM events WHERE site_id = ? AND visitor_id = ? ORDER BY occurred_at ASC`,
			site1ID, vid,
		)
		if err != nil {
			return err
		}
		evs := make([]model.EventRecord, 0)
		for evsRows.Next() {
			if ev, err := scanEventRow(evsRows); err == nil {
				evs = append(evs, ev)
			}
		}
		evsRows.Close()

		sessions, evMap := engine.BuildVisitorSessions(site1ID, vid, site1.Timezone, evs, goalSet)
		for _, sess := range sessions {
			hg := 0
			if sess.HasGoal {
				hg = 1
			}
			_, _ = tx.Exec(
				`INSERT INTO sessions (
					id, site_id, visitor_id, started_at, ended_at, started_day,
					entry_path, exit_path, referrer_host, utm_source, utm_medium, utm_campaign,
					device_type, pageview_count, event_count, has_goal, duration_sec
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				sess.ID, sess.SiteID, sess.VisitorID, sess.StartedAt, sess.EndedAt, sess.StartedDay,
				sess.EntryPath, sess.ExitPath, sess.ReferrerHost, sess.UTMSource, sess.UTMMedium, sess.UTMCampaign,
				sess.DeviceType, sess.PageviewCount, sess.EventCount, hg, sess.DurationSec,
			)
		}
		for evRowID, sessID := range evMap {
			_, _ = tx.Exec(`UPDATE events SET session_id = ? WHERE id = ?`, sessID, evRowID)
		}
	}

	for day := range touchedDays {
		if err := s.recomputeLiveRollupDayTx(tx, site1ID, day); err != nil {
			return err
		}
	}

	// Historical CSV imported rollups (strictly source = 'historical_import', 20..26 days ago)
	for hOffset := 26; hOffset >= 20; hOffset-- {
		hDay := baseDay.AddDate(0, 0, -hOffset).Format("2006-01-02")
		_, _ = tx.Exec(
			`INSERT INTO daily_rollups (
				id, site_id, day, source, channel, device_type, path_template,
				pageviews, sessions, visitors, anon_pageviews, goal_conversions, bounce_sessions, updated_at
			) VALUES (?, ?, ?, 'historical_import', 'direct', 'desktop', '/', ?, ?, ?, 0, ?, 0, ?)`,
			uuid.NewString(), site1ID, hDay, 210+hOffset*3, 82+hOffset, 68+hOffset, 19+(hOffset%5), nowStr,
		)
	}
	_, _ = tx.Exec(
		`INSERT INTO import_runs (id, site_id, filename, rows_total, rows_imported, rows_skipped, rows_failed, errors_json, actor_id, actor_name, created_at)
		 VALUES ('imp_seed_hist', ?, 'legacy-order-mall-daily.csv', 7, 7, 0, 0, '[]', 0, 'System Seed', ?)`,
		site1ID, nowStr,
	)

	// Dual-condition alert rule
	_, _ = tx.Exec(
		`INSERT INTO alert_rules (
			id, site_id, name, metric, min_visitors, drop_percent, compare_days, funnel_id,
			notify_dialog_id, enabled, last_checked_at, last_triggered_at, last_status, last_summary, created_at, updated_at
		) VALUES ('al_seed_checkout', ?, '结账转化同期跌幅预警', 'sessions', 20, 25, 7, ?, 0, 1, ?, '', 'ok', '访客基线达标，近 7 日会话稳定无显著下跌。', ?, ?)`,
		site1ID, checkoutFunnelID, nowStr, nowStr, nowStr,
	)

	if err := tx.Commit(); err != nil {
		return err
	}

	// Create one active frozen report share with k-anonymity (<10) suppression pre-baked!
	dateTo := engine.DayInTimezone(now, site1.Timezone)
	dateFrom := engine.DayInTimezone(now.AddDate(0, 0, -6), site1.Timezone)
	_, _ = s.CreateReportGrant(site1ID, CreateShareInput{
		Title:         "订单商城 Web · 近 7 日转化冻结周报",
		DateFrom:      dateFrom,
		DateTo:        dateTo,
		FunnelID:      checkoutFunnelID,
		IncludeCohort: true,
		ExpiresInDays: 30,
	}, &model.User{ID: 0, Nickname: "System Seed"})

	return nil
}
