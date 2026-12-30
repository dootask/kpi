package repo

import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/dootask/errors/internal/model"
	"github.com/google/uuid"
)

// DemoIngestKey is used only for the initial seeded demo project's self-test button.
const DemoIngestKey = "err_demo_order_core_2026_local"

// SeedIfEmpty initializes realistic fictional order-business demo data when the database is empty.
func (s *Store) SeedIfEmpty() error {
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(1) FROM projects`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)

	// 1. Create demo project: Order Core Service
	projID := "proj-order-core"
	keyHash := HashKey(DemoIngestKey)
	keyPrefix := DemoIngestKey[:12] + "..."
	envsJSON, _ := json.Marshal([]string{"production", "staging", "canary"})
	origJSON, _ := json.Marshal([]string{"https://order.example.internal", "http://localhost:5173"})

	_, err := s.db.Exec(`
		INSERT INTO projects (
			id, slug, name, description, platform, environments_json,
			ingest_key_hash, ingest_key_prefix, allowed_origins_json,
			daily_quota, max_event_bytes, sample_rate_per_hour,
			sample_retention_days, hourly_retention_days, alert_spike_threshold,
			owner_id, owner_name, created_by, created_at, updated_at
		) VALUES (?, 'order-core', '订单核心服务', '虚构订单结算、库存锁单与支付回调异常监控演示项目', 'web', ?, ?, ?, ?, 50000, 65536, 12, 14, 90, 120, 0, '值班维护组', 0, ?, ?)
	`, projID, string(envsJSON), keyHash, keyPrefix, string(origJSON), nowStr, nowStr)
	if err != nil {
		return fmt.Errorf("seed project: %w", err)
	}

	// 2. Create 3 monotonic deploy_seq releases: v1.2.0 (seq=1), v1.3.0 (seq=2), v1.4.0 (seq=3)
	releases := []struct {
		id, ver, env, art, sha, notes, owner string
		seq                                  int
		hoursAgo                             int
	}{
		{"rel-120", "v1.2.0", "production", "order-web-1.2.0", "a1b2c3d", "初版订单结算与优惠券校验上线", "林工", 1, 120},
		{"rel-130", "v1.3.0", "production", "order-web-1.3.0", "e4f5a6b", "修复库存并发锁单重试与支付超时提示", "陈工", 2, 48},
		{"rel-140", "v1.4.0", "production", "order-web-1.4.0", "9c8d7e6", "升级高并发下单提交链路与异步运费预估", "周工", 3, 6},
	}
	for _, r := range releases {
		ts := now.Add(-time.Duration(r.hoursAgo) * time.Hour).Format(time.RFC3339)
		_, err := s.db.Exec(`
			INSERT INTO releases (id, project_id, version, deploy_seq, environment, artifact_id, commit_sha, notes, owner_id, owner_name, deployed_at, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
		`, r.id, projID, r.ver, r.seq, r.env, r.art, r.sha, r.notes, r.owner, ts, ts)
		if err != nil {
			return fmt.Errorf("seed release %s: %w", r.ver, err)
		}
	}

	// 3. Upload offline SourceMap v3 for v1.4.0 (checkout.min.js -> src/checkout/orderSubmit.ts)
	// Valid VLQ mapping: line 1 col 0 -> src 0, line 42 (0-based 41 -> +41 = sC), col 8 (0-based 7 -> O), name 0 (A)
	// Line 1 col 45 (6C) -> src 0, line 48 (+6 = M), col 12 (+4 = I), name 1 (C)
	sampleMapJSON := `{
  "version": 3,
  "file": "checkout.min.js",
  "sources": ["src/checkout/orderSubmit.ts"],
  "sourcesContent": ["// Order Checkout Submission\nexport async function submitOrder(payload: OrderDraft) {\n  if (!payload.idempotencyKey) throw new Error('ERR_ORDER_409: missing key');\n  const res = await lockInventoryAndCharge(payload);\n  if (res.status === 409) {\n    throw new OrderConflictError('ERR_ORDER_409: duplicate checkout lock');\n  }\n  return res.orderNo;\n}"],
  "names": ["submitOrder", "lockInventoryAndCharge"],
  "mappings": "AAKMA,8BAAIC"
}`
	_, _ = s.db.Exec(`
		INSERT INTO artifact_maps (id, project_id, release_version, artifact_name, minified_file, sourcemap_json, size_bytes, uploaded_by, uploaded_by_name, created_at)
		VALUES (?, ?, 'v1.4.0', 'checkout.min.js.map', 'assets/checkout.min.js', ?, ?, 0, 'CI 构建归档', ?)
	`, uuid.NewString(), projID, sampleMapJSON, len(sampleMapJSON), nowStr)

	// 4. Seed realistic grouped events via IngestEvent so redaction, fingerprinting, SourceMap, and hourly_counts are 100% genuine
	tTrue := true
	tFalse := false

	seedEvents := []struct {
		ev       model.IncomingEventPayload
		hoursAgo int
	}{
		// Issue 1: ERR_ORDER_409 (v1.4.0 checkout conflict, uses uploaded SourceMap)
		{
			hoursAgo: 5,
			ev: model.IncomingEventPayload{
				EventID:     "seed-evt-order-409-1",
				Environment: "production",
				Release:     "v1.4.0",
				ArtifactID:  "order-web-1.4.0",
				ErrorType:   "OrderConflictError",
				ErrorCode:   "ERR_ORDER_409",
				Message:     "ERR_ORDER_409: duplicate checkout lock for order ord-90821455 (trace 550e8400-e29b-41d4-a716-446655440000)",
				UserID:      "customer-alpha-01",
				Frames: []model.IncomingFrame{
					{Filename: "assets/checkout.min.js", Function: "t.submit", Line: 1, Column: 1, InApp: &tTrue, ContextLine: "throw new OrderConflictError('ERR_ORDER_409')"},
					{Filename: "assets/checkout.min.js", Function: "e.lock", Line: 1, Column: 32, InApp: &tTrue},
					{Filename: "node_modules/react-dom/cjs/react-dom.production.min.js", Function: "callCallback", Line: 189, Column: 14, InApp: &tFalse},
				},
				Tags:    map[string]any{"service": "order-web", "module": "checkout", "region": "cn-east"},
				Context: map[string]any{"url_path": "https://shop.example.internal/checkout/confirm?token=should-be-stripped", "http_method": "POST", "status_code": 409, "browser": "Chrome 131", "os": "macOS"},
			},
		},
		{
			hoursAgo: 2,
			ev: model.IncomingEventPayload{
				EventID:     "seed-evt-order-409-2",
				Environment: "production",
				Release:     "v1.4.0",
				ArtifactID:  "order-web-1.4.0",
				ErrorType:   "OrderConflictError",
				ErrorCode:   "ERR_ORDER_409",
				Message:     "ERR_ORDER_409: duplicate checkout lock for order ord-90821999 (trace 6ba7b810-9dad-11d1-80b4-00c04fd430c8)",
				UserID:      "customer-beta-02",
				Frames: []model.IncomingFrame{
					{Filename: "assets/checkout.min.js", Function: "t.submit", Line: 1, Column: 1, InApp: &tTrue},
					{Filename: "assets/checkout.min.js", Function: "e.lock", Line: 1, Column: 32, InApp: &tTrue},
					{Filename: "node_modules/react-dom/cjs/react-dom.production.min.js", Function: "callCallback", Line: 189, Column: 14, InApp: &tFalse},
				},
				Tags:    map[string]any{"service": "order-web", "module": "checkout", "region": "cn-north"},
				Context: map[string]any{"url_path": "/checkout/confirm", "http_method": "POST", "status_code": 409, "browser": "Safari 18", "os": "iOS"},
			},
		},
		// Issue 2: ERR_PAY_502 (introduced in v1.2.0, resolved in v1.3.0, REGRESSED in v1.4.0)
		{
			hoursAgo: 40,
			ev: model.IncomingEventPayload{
				EventID:     "seed-evt-pay-502-old",
				Environment: "production",
				Release:     "v1.2.0",
				ErrorType:   "PaymentGatewayTimeout",
				ErrorCode:   "ERR_PAY_502",
				Message:     "ERR_PAY_502: upstream payment gateway timeout after 5000ms for tx-882910",
				UserID:      "customer-gamma-03",
				Frames: []model.IncomingFrame{
					{Filename: "src/payment/gatewayClient.go", Function: "ChargeOrder", Line: 142, Column: 12, InApp: &tTrue, ContextLine: "return fmt.Errorf(\"ERR_PAY_502: gateway timeout\")"},
					{Filename: "src/payment/handler.go", Function: "HandlePayCallback", Line: 88, Column: 5, InApp: &tTrue},
					{Filename: "net/http/server.go", Function: "HandlerFunc.ServeHTTP", Line: 2136, Column: 9, InApp: &tFalse},
				},
				Tags:    map[string]any{"service": "order-api", "module": "payment", "region": "cn-east"},
				Context: map[string]any{"url_path": "/api/v1/payments/charge", "http_method": "POST", "status_code": 502, "runtime": "go1.25"},
			},
		},
		// Issue 3: ERR_STOCK_412 (resolved in v1.3.0, has late event from v1.2.0 that stays resolved!)
		{
			hoursAgo: 60,
			ev: model.IncomingEventPayload{
				EventID:     "seed-evt-stock-412-1",
				Environment: "production",
				Release:     "v1.2.0",
				ErrorType:   "InventoryLockError",
				ErrorCode:   "ERR_STOCK_412",
				Message:     "ERR_STOCK_412: optimistic lock version mismatch on sku-304912",
				UserID:      "customer-delta-04",
				Frames: []model.IncomingFrame{
					{Filename: "src/inventory/reserve.go", Function: "ReserveStock", Line: 74, Column: 8, InApp: &tTrue},
					{Filename: "runtime/asm_amd64.s", Function: "goexit", Line: 1695, Column: 1, InApp: &tFalse},
				},
				Tags:    map[string]any{"service": "order-api", "module": "inventory"},
				Context: map[string]any{"url_path": "/api/v1/inventory/reserve", "http_method": "POST", "status_code": 412, "runtime": "go1.25"},
			},
		},
		// Issue 4: ERR_COUPON_400 (in_progress)
		{
			hoursAgo: 12,
			ev: model.IncomingEventPayload{
				EventID:     "seed-evt-coupon-400-1",
				Environment: "staging",
				Release:     "v1.4.0",
				ErrorType:   "CouponValidationError",
				ErrorCode:   "ERR_COUPON_400",
				Message:     "ERR_COUPON_400: stacked promo rule conflict for cart-55210",
				UserID:      "customer-eps-05",
				Frames: []model.IncomingFrame{
					{Filename: "src/promo/evaluator.ts", Function: "evaluateCouponStack", Line: 93, Column: 18, InApp: &tTrue},
					{Filename: "src/promo/apply.ts", Function: "applyCartDiscounts", Line: 41, Column: 10, InApp: &tTrue},
				},
				Tags:    map[string]any{"service": "order-web", "module": "promo"},
				Context: map[string]any{"url_path": "/cart/apply-coupon", "http_method": "POST", "status_code": 400, "browser": "Edge 131"},
			},
		},
		// Issue 5: ERR_SHIPPING_504 (snoozed for 12h)
		{
			hoursAgo: 8,
			ev: model.IncomingEventPayload{
				EventID:     "seed-evt-ship-504-1",
				Environment: "production",
				Release:     "v1.3.0",
				ErrorType:   "ShippingQuoteTimeout",
				ErrorCode:   "ERR_SHIPPING_504",
				Message:     "ERR_SHIPPING_504: carrier quote API exceeded 3000ms for region 0x1a2b3c",
				UserID:      "customer-zeta-06",
				Frames: []model.IncomingFrame{
					{Filename: "src/shipping/quote.go", Function: "FetchCarrierQuote", Line: 112, Column: 4, InApp: &tTrue},
				},
				Tags:    map[string]any{"service": "order-api", "module": "shipping"},
				Context: map[string]any{"url_path": "/api/v1/shipping/quote", "http_method": "GET", "status_code": 504, "runtime": "go1.25"},
			},
		},
	}

	issueIDs := make([]string, 0, 5)
	for _, se := range seedEvents {
		se.ev.OccurredAt = now.Add(-time.Duration(se.hoursAgo) * time.Hour).Format(time.RFC3339)
		res, err := s.IngestEvent(projID, se.ev)
		if err != nil {
			return fmt.Errorf("seed ingest %s: %w", se.ev.EventID, err)
		}
		if res.IssueID != "" {
			found := false
			for _, id := range issueIDs {
				if id == res.IssueID {
					found = true
					break
				}
			}
			if !found {
				issueIDs = append(issueIDs, res.IssueID)
			}
		}
	}

	// Mark Issue 2 (ERR_PAY_502) resolved in v1.3.0 (deploy_seq=2), then ingest a v1.4.0 event to trigger genuine deploy_seq regression!
	if len(issueIDs) >= 2 {
		payIssueID := issueIDs[1]
		_, _ = s.db.Exec(`UPDATE issues SET status='resolved', priority='p0', fixed_release_id='rel-130', fixed_deploy_seq=2, fixed_version='v1.3.0' WHERE id=?`, payIssueID)
		_, _ = s.IngestEvent(projID, model.IncomingEventPayload{
			EventID:     "seed-evt-pay-502-regressed",
			Environment: "production",
			Release:     "v1.4.0",
			ErrorType:   "PaymentGatewayTimeout",
			ErrorCode:   "ERR_PAY_502",
			Message:     "ERR_PAY_502: upstream payment gateway timeout after 5000ms for tx-994120",
			OccurredAt:  now.Add(-1 * time.Hour).Format(time.RFC3339),
			UserID:      "customer-eta-07",
			Frames: []model.IncomingFrame{
				{Filename: "src/payment/gatewayClient.go", Function: "ChargeOrder", Line: 142, Column: 12, InApp: &tTrue},
				{Filename: "src/payment/handler.go", Function: "HandlePayCallback", Line: 88, Column: 5, InApp: &tTrue},
			},
			Tags:    map[string]any{"service": "order-api", "module": "payment"},
			Context: map[string]any{"url_path": "/api/v1/payments/charge", "http_method": "POST", "status_code": 502, "runtime": "go1.25"},
		})
	}

	// Mark Issue 3 (ERR_STOCK_412) resolved in v1.3.0 (deploy_seq=2), then send a late v1.2.0 (deploy_seq=1) event — stays resolved!
	if len(issueIDs) >= 3 {
		stockIssueID := issueIDs[2]
		_, _ = s.db.Exec(`UPDATE issues SET status='resolved', fixed_release_id='rel-130', fixed_deploy_seq=2, fixed_version='v1.3.0' WHERE id=?`, stockIssueID)
		_, _ = s.IngestEvent(projID, model.IncomingEventPayload{
			EventID:     "seed-evt-stock-412-late-v120",
			Environment: "production",
			Release:     "v1.2.0",
			ErrorType:   "InventoryLockError",
			ErrorCode:   "ERR_STOCK_412",
			Message:     "ERR_STOCK_412: optimistic lock version mismatch on sku-304999",
			OccurredAt:  now.Add(-3 * time.Hour).Format(time.RFC3339),
			UserID:      "customer-theta-08",
			Frames: []model.IncomingFrame{
				{Filename: "src/inventory/reserve.go", Function: "ReserveStock", Line: 74, Column: 8, InApp: &tTrue},
			},
			Tags:    map[string]any{"service": "order-api", "module": "inventory"},
			Context: map[string]any{"url_path": "/api/v1/inventory/reserve", "http_method": "POST", "status_code": 412, "runtime": "go1.25"},
		})
	}

	// Mark Issue 4 in_progress & Issue 5 snoozed
	if len(issueIDs) >= 4 {
		_, _ = s.db.Exec(`UPDATE issues SET status='in_progress', priority='p1', assignee_name='林工' WHERE id=?`, issueIDs[3])
	}
	if len(issueIDs) >= 5 {
		until := now.Add(18 * time.Hour).Format(time.RFC3339)
		_, _ = s.db.Exec(`UPDATE issues SET status='snoozed', previous_status='open', snoozed_until=?, priority='p3' WHERE id=?`, until, issueIDs[4])
	}

	// Populate rich multi-hour hourly_counts curve for realistic Trends charts (last 36h)
	if len(issueIDs) >= 2 {
		countsPattern := []int64{4, 6, 3, 5, 8, 12, 18, 14, 9, 7, 11, 15, 22, 34, 28, 19, 16, 25, 42, 38, 31, 24, 18, 29}
		for i, cnt := range countsPattern {
			hr := now.Add(-time.Duration(len(countsPattern)-i) * time.Hour).Truncate(time.Hour).Format("2006-01-02T15:00:00Z")
			targetID := issueIDs[0]
			relVer := "v1.4.0"
			seq := 3
			if i < 16 {
				targetID = issueIDs[1]
				relVer = "v1.3.0"
				seq = 2
			}
			_, _ = s.db.Exec(`
				INSERT INTO hourly_counts (project_id, issue_id, environment, release_version, deploy_seq, bucket_hour, event_count)
				VALUES (?, ?, 'production', ?, ?, ?, ?)
				ON CONFLICT(project_id, issue_id, environment, release_version, bucket_hour)
				DO UPDATE SET event_count = event_count + excluded.event_count
			`, projID, targetID, relVer, seq, hr, cnt)
			_, _ = s.db.Exec(`UPDATE issues SET event_count = event_count + ? WHERE id = ?`, cnt, targetID)
		}
	}

	// Add 2 practical ignore rule templates
	_, _ = s.db.Exec(`
		INSERT INTO ignore_rules (id, project_id, name, match_field, pattern, enabled, hit_count, created_by, created_at)
		VALUES
		  (?, ?, '忽略浏览器扩展 ResizeObserver 噪声', 'message', 'ResizeObserver loop (limit exceeded|completed)', 1, 14, 0, ?),
		  (?, ?, '忽略客户端主动取消请求 (AbortError)', 'error_type', '^AbortError$', 1, 7, 0, ?)
	`, uuid.NewString(), projID, nowStr, uuid.NewString(), projID, nowStr)

	return nil
}
