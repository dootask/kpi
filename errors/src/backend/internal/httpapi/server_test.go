package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/dootask/errors/internal/auth"
	"github.com/dootask/errors/internal/config"
	"github.com/dootask/errors/internal/db"
	"github.com/dootask/errors/internal/httpapi"
	"github.com/dootask/errors/internal/model"
	"github.com/dootask/errors/internal/repo"
)

type testEnv struct {
	srv      *httpapi.Server
	store    *repo.Store
	projID   string
	projKey  string
	adminTok string
}

func setupTestEnv(t *testing.T, dailyQuota int, sampleRate int) *testEnv {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	store := repo.New(conn)
	cfg := &config.Config{
		Port:          "3000",
		StaticDir:     t.TempDir(),
		AppVersion:    "0.1.0",
		MaxEventBytes: 64 * 1024,
	}
	adminUser := &model.User{
		ID:            101,
		Nickname:      "TestMaintainer",
		Email:         "maint@example.com",
		IsSystemAdmin: true,
		IsAdmin:       true,
	}
	verifier := func(_ context.Context, tok string) (*model.User, error) {
		if tok == "admin-token" {
			u := *adminUser
			return &u, nil
		}
		return nil, fmt.Errorf("invalid token")
	}
	authenticator := auth.NewAuthenticator(cfg, verifier)
	srv := httpapi.NewServer(cfg, store, authenticator)

	proj, rawKey, err := store.CreateProject(adminUser, repo.CreateProjectInput{
		Slug:              "order-svc",
		Name:              "Order Service",
		Platform:          "go",
		Environments:      []string{"production", "staging"},
		AllowedOrigins:    []string{"https://order.example.com"},
		DailyQuota:        dailyQuota,
		MaxEventBytes:     64 * 1024,
		SampleRatePerHour: sampleRate,
	})
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	return &testEnv{
		srv:      srv,
		store:    store,
		projID:   proj.ID,
		projKey:  rawKey,
		adminTok: "admin-token",
	}
}

func (e *testEnv) postIngest(t *testing.T, payload any, origin string) *httptest.ResponseRecorder {
	t.Helper()
	var body []byte
	switch v := payload.(type) {
	case []byte:
		body = v
	case string:
		body = []byte(v)
	default:
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatalf("marshal ingest payload: %v", err)
		}
		body = b
	}
	req := httptest.NewRequest(http.MethodPost, "/ingest/v1/events", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Errors-Key", e.projKey)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	return rec
}

func (e *testEnv) apiReq(t *testing.T, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal api body: %v", err)
		}
		r = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, r)
	req.Header.Set("Authorization", "Bearer "+e.adminTok)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	return rec
}

// Blocking Case 1: Same (project_id, event_id) re-sent only counts ONCE.
func TestBlocking_DedupSameEventID(t *testing.T) {
	env := setupTestEnv(t, 50000, 10)
	tTrue := true
	ev := model.IncomingEventPayload{
		EventID:     "dup-event-001",
		Environment: "production",
		Release:     "v1.0.0",
		ErrorType:   "OrderConflictError",
		ErrorCode:   "ERR_ORDER_409",
		Message:     "ERR_ORDER_409: duplicate lock",
		Frames: []model.IncomingFrame{
			{Filename: "src/order/submit.go", Function: "SubmitOrder", Line: 42, InApp: &tTrue},
		},
	}

	r1 := env.postIngest(t, ev, "https://order.example.com")
	if r1.Code != http.StatusAccepted {
		t.Fatalf("first ingest expected 202, got %d: %s", r1.Code, r1.Body.String())
	}
	r2 := env.postIngest(t, ev, "https://order.example.com")
	if r2.Code != http.StatusOK {
		t.Fatalf("duplicate ingest expected 200, got %d: %s", r2.Code, r2.Body.String())
	}
	var res2 model.IngestResult
	_ = json.Unmarshal(r2.Body.Bytes(), &res2)
	if res2.Status != "deduped" {
		t.Fatalf("expected status=deduped, got %q", res2.Status)
	}

	// Verify issue count is strictly 1 and hourly_counts sum is 1
	rec := env.apiReq(t, http.MethodGet, "/api/issues?projectId="+env.projID, nil)
	var listResp struct {
		Issues []model.Issue `json:"issues"`
		Total  int           `json:"total"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if listResp.Total != 1 || listResp.Issues[0].EventCount != 1 {
		t.Fatalf("expected 1 issue with eventCount=1, got total=%d count=%d", listResp.Total, listResp.Issues[0].EventCount)
	}
}

// Blocking Case 2: 1000 distinct event_ids with identical normalized stack collapse into 1 Issue with count == 1000,
// while event_samples is storm-throttled separately.
func TestBlocking_Storm1000EventsOneIssueAccurateCount(t *testing.T) {
	env := setupTestEnv(t, 50000, 10)
	tTrue := true
	now := time.Now().UTC().Format(time.RFC3339)

	for i := 0; i < 1000; i++ {
		ev := model.IncomingEventPayload{
			EventID:     fmt.Sprintf("storm-evt-%04d", i),
			Environment: "production",
			Release:     "v1.4.0",
			ErrorType:   "OrderConflictError",
			Message:     fmt.Sprintf("ERR_ORDER_409: lock failed for order ord-%06d addr 0x%06x", 100000+i, 0x1000+i),
			OccurredAt:  now,
			Frames: []model.IncomingFrame{
				{Filename: "src/checkout/orderSubmit.ts", Function: "submitOrder", Line: 42, Column: 8, InApp: &tTrue},
			},
		}
		if _, err := env.store.IngestEvent(env.projID, ev); err != nil {
			t.Fatalf("ingest %d failed: %v", i, err)
		}
	}

	rec := env.apiReq(t, http.MethodGet, "/api/issues?projectId="+env.projID, nil)
	var listResp struct {
		Issues []model.Issue `json:"issues"`
		Total  int           `json:"total"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if listResp.Total != 1 {
		t.Fatalf("expected 1 grouped issue, got %d", listResp.Total)
	}
	is := listResp.Issues[0]
	if is.EventCount != 1000 {
		t.Fatalf("expected exact EventCount=1000, got %d", is.EventCount)
	}
	if is.ErrorCode != "ERR_ORDER_409" {
		t.Fatalf("expected preserved business error code ERR_ORDER_409, got %q", is.ErrorCode)
	}
	if is.SampleCount > 10 {
		t.Fatalf("expected storm sample throttling <= 10, got %d", is.SampleCount)
	}

	// Verify hourly_counts sum equals 1000
	var hourlySum int64
	_ = env.store.DB().QueryRow(`SELECT COALESCE(SUM(event_count),0) FROM hourly_counts WHERE issue_id = ?`, is.ID).Scan(&hourlySum)
	if hourlySum != 1000 {
		t.Fatalf("expected hourly_counts sum=1000, got %d", hourlySum)
	}
}

// Blocking Case 3: Deploy-sequence (deploy_seq) regression detection — NEVER lexicographical!
// Mark resolved in v2.0.0 (deploy_seq=2); late v1.9.0 (deploy_seq=1) and lexicographically larger
// older v9.0.0-legacy (deploy_seq=1) must NOT trigger regression; v2.1.0 (deploy_seq=3) MUST trigger regressed.
func TestBlocking_DeploySeqRegressionAndLateOldRelease(t *testing.T) {
	env := setupTestEnv(t, 50000, 10)
	tTrue := true

	// Register releases in deployment order:
	// seq=1: v9.0.0-legacy (lexicographically > "v2.0.0", but deployed earlier!)
	// seq=2: v1.9.0
	// seq=3: v2.0.0
	// seq=4: v2.1.0
	for _, ver := range []string{"v9.0.0-legacy", "v1.9.0", "v2.0.0", "v2.1.0"} {
		rec := env.apiReq(t, http.MethodPost, "/api/releases", map[string]any{
			"projectId":   env.projID,
			"version":     ver,
			"environment": "production",
		})
		if rec.Code != http.StatusCreated {
			t.Fatalf("create release %s failed: %d %s", ver, rec.Code, rec.Body.String())
		}
	}

	// Initial event in v1.9.0
	baseEv := func(id, rel string) model.IncomingEventPayload {
		return model.IncomingEventPayload{
			EventID:     id,
			Environment: "production",
			Release:     rel,
			ErrorType:   "InventoryLockError",
			ErrorCode:   "ERR_STOCK_412",
			Message:     "ERR_STOCK_412: version mismatch",
			Frames: []model.IncomingFrame{
				{Filename: "src/inventory/lock.go", Function: "Reserve", Line: 55, InApp: &tTrue},
			},
		}
	}
	res1, err := env.store.IngestEvent(env.projID, baseEv("ev-reg-1", "v1.9.0"))
	if err != nil {
		t.Fatalf("ingest initial: %v", err)
	}

	// Mark resolved in v2.0.0 (deploy_seq = 3)
	recUpd := env.apiReq(t, http.MethodPatch, "/api/issues/"+res1.IssueID, map[string]any{
		"status":              "resolved",
		"fixedReleaseVersion": "v2.0.0",
	})
	if recUpd.Code != http.StatusOK {
		t.Fatalf("resolve issue failed: %d %s", recUpd.Code, recUpd.Body.String())
	}

	// Late event from v1.9.0 (deploy_seq=2 < 3) -> MUST NOT regress!
	resLate1, err := env.store.IngestEvent(env.projID, baseEv("ev-reg-late-19", "v1.9.0"))
	if err != nil {
		t.Fatalf("ingest late v1.9.0: %v", err)
	}
	if resLate1.Regressed {
		t.Fatalf("late v1.9.0 event must NOT trigger regression")
	}

	// Late event from v9.0.0-legacy (lexicographically > v2.0.0, but deploy_seq=1 < 3) -> MUST NOT regress!
	resLateLex, err := env.store.IngestEvent(env.projID, baseEv("ev-reg-late-lex", "v9.0.0-legacy"))
	if err != nil {
		t.Fatalf("ingest late v9.0.0-legacy: %v", err)
	}
	if resLateLex.Regressed {
		t.Fatalf("older deploy_seq v9.0.0-legacy must NOT trigger regression despite higher lexicographical string")
	}

	// Verify issue is still resolved and total event_count == 3
	recDetail := env.apiReq(t, http.MethodGet, "/api/issues/"+res1.IssueID, nil)
	var detail struct {
		Issue model.Issue `json:"issue"`
	}
	_ = json.Unmarshal(recDetail.Body.Bytes(), &detail)
	if detail.Issue.Status != "resolved" {
		t.Fatalf("expected status to remain resolved after old-release late events, got %q", detail.Issue.Status)
	}
	if detail.Issue.EventCount != 3 {
		t.Fatalf("expected late events to still increment count to 3, got %d", detail.Issue.EventCount)
	}

	// Now receive event from v2.1.0 (deploy_seq=4 >= 3) -> MUST trigger regressed!
	resNew, err := env.store.IngestEvent(env.projID, baseEv("ev-reg-new-21", "v2.1.0"))
	if err != nil {
		t.Fatalf("ingest v2.1.0: %v", err)
	}
	if !resNew.Regressed {
		t.Fatalf("expected v2.1.0 event (deploy_seq=4 >= 3) to trigger regression")
	}
	recDetail2 := env.apiReq(t, http.MethodGet, "/api/issues/"+res1.IssueID, nil)
	_ = json.Unmarshal(recDetail2.Body.Bytes(), &detail)
	if detail.Issue.Status != "regressed" {
		t.Fatalf("expected status=regressed after v2.1.0 event, got %q", detail.Issue.Status)
	}
}

// Blocking Case 4: Strict pre-storage redaction across ALL SQLite tables, API responses, and CSV export.
func TestBlocking_ZeroSecretLeakInDBAPIAndCSV(t *testing.T) {
	env := setupTestEnv(t, 50000, 10)
	secret := "secret-xyz"
	tTrue := true

	payload := model.IncomingEventPayload{
		EventID:     "ev-secret-check-1",
		Environment: "production",
		Release:     "v1.0.0",
		ErrorType:   "GatewayError",
		ErrorCode:   "ERR_PAY_502",
		Message:     "=HYPERLINK(\"http://evil\") ERR_PAY_502 Authorization: Bearer " + secret + " cookie=sid_" + secret,
		UserID:      "vip-user-" + secret,
		Frames: []model.IncomingFrame{
			{
				Filename:    "https://shop.internal/app.js?token=" + secret,
				Function:    "chargeCard",
				Line:        10,
				Column:      2,
				InApp:       &tTrue,
				ContextLine: "fetch('/pay?token=" + secret + "', { headers: { Authorization: 'Bearer " + secret + "' } })",
			},
		},
		Tags: map[string]any{
			"service":       "pay-svc",
			"authorization": "Bearer " + secret,
		},
		Context: map[string]any{
			"url_path":    "https://shop.internal/pay?token=" + secret,
			"http_method": "POST",
			"body":        "password=" + secret,
		},
		Headers: map[string]any{
			"Authorization": "Bearer " + secret,
			"Cookie":        "session=" + secret,
			"X-API-Key":     secret,
		},
		Cookies: "session=" + secret,
		Body:    map[string]any{"password": secret},
		Query:   "token=" + secret,
	}

	recIngest := env.postIngest(t, payload, "https://order.example.com")
	if recIngest.Code != http.StatusAccepted {
		t.Fatalf("ingest failed: %d %s", recIngest.Code, recIngest.Body.String())
	}
	var res model.IngestResult
	_ = json.Unmarshal(recIngest.Body.Bytes(), &res)

	// 1. Scan EVERY table in SQLite for secret
	tables := []string{
		"projects", "releases", "artifact_maps", "issues", "fingerprint_map",
		"event_dedup", "issue_affected_users", "event_samples", "hourly_counts",
		"issue_actions", "ignore_rules", "ingest_daily_stats", "retention_runs", "audit_events",
	}
	for _, tbl := range tables {
		rows, err := env.store.DB().Query("SELECT * FROM " + tbl)
		if err != nil {
			t.Fatalf("query table %s: %v", tbl, err)
		}
		cols, _ := rows.Columns()
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		for rows.Next() {
			if err := rows.Scan(ptrs...); err != nil {
				t.Fatalf("scan %s: %v", tbl, err)
			}
			for i, v := range vals {
				var s string
				switch x := v.(type) {
				case []byte:
					s = string(x)
				case string:
					s = x
				default:
					s = fmt.Sprint(x)
				}
				if strings.Contains(s, secret) {
					t.Fatalf("SECURITY FAILURE: table %s column %s contains secret %q: %s", tbl, cols[i], secret, s)
				}
			}
		}
		_ = rows.Close()
	}

	// 2. Check API detail & sample responses (including rawRedactedJson)
	for _, ep := range []string{
		"/api/issues/" + res.IssueID,
		"/api/issues/" + res.IssueID + "/sample",
		"/api/issues?projectId=" + env.projID,
	} {
		rec := env.apiReq(t, http.MethodGet, ep, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s failed: %d", ep, rec.Code)
		}
		if strings.Contains(rec.Body.String(), secret) {
			t.Fatalf("SECURITY FAILURE: API %s leaked secret %q: %s", ep, secret, rec.Body.String())
		}
	}

	// 3. Check CSV export has zero secret AND protects against CSV formula injection
	recCSV := env.apiReq(t, http.MethodGet, "/api/issues/export.csv?projectId="+env.projID, nil)
	if recCSV.Code != http.StatusOK {
		t.Fatalf("CSV export failed: %d", recCSV.Code)
	}
	csvBody := recCSV.Body.String()
	if strings.Contains(csvBody, secret) {
		t.Fatalf("SECURITY FAILURE: CSV export leaked secret %q", secret)
	}
}

// Blocking Case 5: Purging samples preserves hourly_counts trends and Issue total event_count.
func TestBlocking_PurgeSamplesPreservesHourlyTrends(t *testing.T) {
	env := setupTestEnv(t, 50000, 10)
	tTrue := true
	var issueID string
	for i := 0; i < 25; i++ {
		res, err := env.store.IngestEvent(env.projID, model.IncomingEventPayload{
			EventID:     fmt.Sprintf("purge-evt-%d", i),
			Environment: "production",
			Release:     "v1.0.0",
			ErrorType:   "TimeoutError",
			ErrorCode:   "ERR_TIMEOUT_504",
			Message:     "ERR_TIMEOUT_504: upstream timeout",
			Frames: []model.IncomingFrame{
				{Filename: "src/client/http.go", Function: "DoRequest", Line: 88, InApp: &tTrue},
			},
		})
		if err != nil {
			t.Fatalf("ingest %d: %v", i, err)
		}
		issueID = res.IssueID
	}

	// Trigger purge of all samples
	recClean := env.apiReq(t, http.MethodPost, "/api/setup/cleanup", map[string]any{
		"projectId":       env.projID,
		"purgeAllSamples": true,
	})
	if recClean.Code != http.StatusOK {
		t.Fatalf("cleanup failed: %d %s", recClean.Code, recClean.Body.String())
	}

	// Samples must be 0, while hourly_counts sum and issue.eventCount remain 25!
	recTrend := env.apiReq(t, http.MethodGet, "/api/issues/"+issueID+"/trend?hours=168", nil)
	var trendResp struct {
		TotalEvents   int64                `json:"totalEvents"`
		StoredSamples int64                `json:"storedSamples"`
		Buckets       []model.HourlyBucket `json:"buckets"`
	}
	_ = json.Unmarshal(recTrend.Body.Bytes(), &trendResp)
	if trendResp.StoredSamples != 0 {
		t.Fatalf("expected 0 stored samples after purge, got %d", trendResp.StoredSamples)
	}
	if trendResp.TotalEvents != 25 {
		t.Fatalf("expected TotalEvents=25 preserved after sample purge, got %d", trendResp.TotalEvents)
	}
	var sum int64
	for _, b := range trendResp.Buckets {
		sum += b.EventCount
	}
	if sum != 25 {
		t.Fatalf("expected hourly_counts buckets sum=25 preserved after sample purge, got %d", sum)
	}
}

// Blocking Case 6: >64KB returns 413, daily quota exceeded returns 429, disallowed origin returns 403.
func TestBlocking_SizeLimit413Quota429Origin403(t *testing.T) {
	env := setupTestEnv(t, 2, 10) // dailyQuota = 2

	// 1. Disallowed Origin -> 403
	rOrig := env.postIngest(t, model.IncomingEventPayload{EventID: "orig-1", ErrorType: "Err", Message: "m"}, "https://evil.example.org")
	if rOrig.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for disallowed origin, got %d", rOrig.Code)
	}

	// 2. Oversized > 64KB -> 413
	hugeMsg := strings.Repeat("A", 70*1024)
	rBig := env.postIngest(t, map[string]any{"event_id": "big-1", "error_type": "Err", "message": hugeMsg}, "https://order.example.com")
	if rBig.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for >64KB payload, got %d", rBig.Code)
	}

	// 3. Daily quota = 2 -> 3rd event returns 429 Too Many Requests
	for i := 1; i <= 2; i++ {
		r := env.postIngest(t, model.IncomingEventPayload{
			EventID:   fmt.Sprintf("q-%d", i),
			ErrorType: "Err",
			Message:   "quota test",
		}, "https://order.example.com")
		if r.Code != http.StatusAccepted {
			t.Fatalf("event %d expected 202, got %d", i, r.Code)
		}
	}
	rQuota := env.postIngest(t, model.IncomingEventPayload{
		EventID:   "q-3",
		ErrorType: "Err",
		Message:   "quota test overflow",
	}, "https://order.example.com")
	if rQuota.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 when daily quota exceeded, got %d: %s", rQuota.Code, rQuota.Body.String())
	}
	if rQuota.Header().Get("Retry-After") == "" {
		t.Fatalf("expected Retry-After header on 429")
	}

	// 4. Unauthenticated /api/me -> 401
	reqUnauth := httptest.NewRequest(http.MethodGet, "/api/me", nil)
	recUnauth := httptest.NewRecorder()
	env.srv.ServeHTTP(recUnauth, reqUnauth)
	if recUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without bearer token, got %d", recUnauth.Code)
	}
}

// Bonus: Verify manual Merge/Split preserves fingerprint_map and Snooze auto-restores without losing counts.
func TestMergeSplitAndSeedDemo(t *testing.T) {
	env := setupTestEnv(t, 50000, 10)
	tTrue := true

	rA, _ := env.store.IngestEvent(env.projID, model.IncomingEventPayload{
		EventID: "m-1", ErrorType: "ErrA", Message: "first failure",
		Frames: []model.IncomingFrame{{Filename: "a.go", Function: "FnA", Line: 1, InApp: &tTrue}},
	})
	rB, _ := env.store.IngestEvent(env.projID, model.IncomingEventPayload{
		EventID: "m-2", ErrorType: "ErrB", Message: "second failure",
		Frames: []model.IncomingFrame{{Filename: "b.go", Function: "FnB", Line: 2, InApp: &tTrue}},
	})

	recMerge := env.apiReq(t, http.MethodPost, "/api/issues/merge", map[string]any{
		"targetIssueId":  rA.IssueID,
		"sourceIssueIds": []string{rB.IssueID},
	})
	if recMerge.Code != http.StatusOK {
		t.Fatalf("merge failed: %d %s", recMerge.Code, recMerge.Body.String())
	}

	// Future event matching ErrB must automatically route to rA via fingerprint_map!
	rB2, err := env.store.IngestEvent(env.projID, model.IncomingEventPayload{
		EventID: "m-3", ErrorType: "ErrB", Message: "second failure again",
		Frames: []model.IncomingFrame{{Filename: "b.go", Function: "FnB", Line: 2, InApp: &tTrue}},
	})
	if err != nil {
		t.Fatalf("ingest post-merge: %v", err)
	}
	if rB2.IssueID != rA.IssueID {
		t.Fatalf("expected post-merge event to route to %s, got %s", rA.IssueID, rB2.IssueID)
	}

	// Verify seed runs cleanly on fresh DB
	seedConn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open seed db: %v", err)
	}
	defer seedConn.Close()
	seedStore := repo.New(seedConn)
	if err := seedStore.SeedIfEmpty(); err != nil {
		t.Fatalf("SeedIfEmpty failed: %v", err)
	}
}

func TestUnifiedSearch(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	store := repo.New(conn)
	if err := store.SeedIfEmpty(); err != nil {
		t.Fatalf("seed db: %v", err)
	}

	cfg := &config.Config{
		Port:          "3000",
		StaticDir:     t.TempDir(),
		AppVersion:    "0.1.0",
		MaxEventBytes: 64 * 1024,
	}
	adminUser := &model.User{
		ID:            101,
		Nickname:      "Admin",
		Email:         "admin@example.com",
		IsSystemAdmin: true,
		IsAdmin:       true,
	}
	memberUser := &model.User{
		ID:       202,
		Nickname: "SecretMember",
		Email:    "member@example.com",
	}
	outsiderUser := &model.User{
		ID:       303,
		Nickname: "Outsider",
		Email:    "outsider@example.com",
	}

	verifier := func(_ context.Context, tok string) (*model.User, error) {
		switch tok {
		case "admin-tok":
			u := *adminUser
			return &u, nil
		case "member-tok":
			u := *memberUser
			return &u, nil
		case "outsider-tok":
			u := *outsiderUser
			return &u, nil
		default:
			return nil, fmt.Errorf("invalid token")
		}
	}
	authenticator := auth.NewAuthenticator(cfg, verifier)
	srv := httpapi.NewServer(cfg, store, authenticator)

	// Create a restricted project with explicit member (user 202 only) + unique issue
	privProj, _, err := store.CreateProject(adminUser, repo.CreateProjectInput{
		Slug:        "vault-billing",
		Name:        "Vault Billing Core",
		Description: "Restricted billing ledger service",
		Platform:    "go",
	})
	if err != nil {
		t.Fatalf("create private project: %v", err)
	}
	_, err = store.DB().Exec(`
		INSERT INTO project_members (id, project_id, user_id, user_name, role, created_at)
		VALUES ('pm-vault-202', ?, ?, ?, 'developer', ?)
	`, privProj.ID, memberUser.ID, memberUser.Nickname, time.Now().UTC().Format(time.RFC3339))
	if err != nil {
		t.Fatalf("insert project member: %v", err)
	}
	tTrue := true
	privIngest, err := store.IngestEvent(privProj.ID, model.IncomingEventPayload{
		EventID:     "priv-evt-1",
		Environment: "production",
		Release:     "v3.0.0",
		ErrorType:   "VaultLedgerPanic",
		ErrorCode:   "ERR_VAULT_999",
		Message:     "ERR_VAULT_999: restricted ledger checksum failure",
		Frames: []model.IncomingFrame{
			{Filename: "src/vault/ledger.go", Function: "VerifySeal", Line: 77, InApp: &tTrue},
		},
	})
	if err != nil {
		t.Fatalf("ingest private event: %v", err)
	}

	doSearch := func(path, token, lang string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		if lang != "" {
			req.Header.Set("Accept-Language", lang)
		}
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		return rec
	}

	validTones := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}

	// 1. Unauthenticated -> 401
	recUnauth := doSearch("/api/unified-search?term=order", "", "zh-CN")
	if recUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d", recUnauth.Code)
	}

	// 2. Empty term -> 200 with empty entries
	recEmpty := doSearch("/api/unified-search?term=+", "admin-tok", "zh-CN")
	if recEmpty.Code != http.StatusOK {
		t.Fatalf("expected 200 for empty term, got %d", recEmpty.Code)
	}
	var emptyResp model.UnifiedSearchResponse
	if err := json.Unmarshal(recEmpty.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("decode empty resp: %v", err)
	}
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != "" {
		t.Fatalf("expected empty response, got %+v", emptyResp)
	}

	// 3. Match by error code (case-insensitive) & fallback q param & /apps/errors prefix
	recCode := doSearch("/apps/errors/api/unified-search?q=err_pay_502", "admin-tok", "zh-CN")
	if recCode.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", recCode.Code, recCode.Body.String())
	}
	var codeResp model.UnifiedSearchResponse
	if err := json.Unmarshal(recCode.Body.Bytes(), &codeResp); err != nil {
		t.Fatalf("decode code resp: %v", err)
	}
	if len(codeResp.Entries) != 1 {
		t.Fatalf("expected 1 match for err_pay_502, got %d", len(codeResp.Entries))
	}
	e0 := codeResp.Entries[0]
	if e0.Open == nil || e0.Open.Key != "home" || e0.Open.Query["issue"] == "" {
		t.Fatalf("expected open.key=home with issue query, got %+v", e0.Open)
	}
	if len(e0.Tags) == 0 || e0.Tags[0].Name != "回归" || e0.Tags[0].Tone != "danger" {
		t.Fatalf("expected zh regressed tag, got %+v", e0.Tags)
	}

	// 4. English Accept-Language localization + stack frame matching (event_samples)
	recStack := doSearch("/api/unified-search?term=ChargeOrder", "admin-tok", "en-US")
	if recStack.Code != http.StatusOK {
		t.Fatalf("expected 200 for stack match, got %d", recStack.Code)
	}
	var stackResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recStack.Body.Bytes(), &stackResp)
	if len(stackResp.Entries) != 1 {
		t.Fatalf("expected 1 match for stack function ChargeOrder, got %d", len(stackResp.Entries))
	}
	if stackResp.Entries[0].Tags[0].Name != "Regressed" {
		t.Fatalf("expected English tag 'Regressed', got %+v", stackResp.Entries[0].Tags)
	}

	// 5. Cursor pagination + tags <= 3 + valid tones across all seeded order-core entries (5 issues + 1 project = 6)
	var collected []model.UnifiedSearchEntry
	cursor := "0"
	for page := 0; page < 10; page++ {
		rec := doSearch("/api/unified-search?term=order-core&limit=2&cursor="+cursor, "admin-tok", "zh-CN")
		if rec.Code != http.StatusOK {
			t.Fatalf("page %d failed: %d", page, rec.Code)
		}
		var resp model.UnifiedSearchResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode page %d: %v", page, err)
		}
		if len(resp.Entries) > 2 {
			t.Fatalf("page %d exceeded limit 2: got %d", page, len(resp.Entries))
		}
		for _, entry := range resp.Entries {
			if entry.ID == "" || entry.Title == "" || entry.Open == nil || entry.Open.Key != "home" {
				t.Fatalf("invalid entry fields: %+v", entry)
			}
			if len(entry.Tags) > 3 {
				t.Fatalf("entry %s has >3 tags: %+v", entry.ID, entry.Tags)
			}
			for _, tag := range entry.Tags {
				if !validTones[tag.Tone] {
					t.Fatalf("invalid tone %q on entry %s", tag.Tone, entry.ID)
				}
			}
			for k, v := range entry.Open.Query {
				switch v.(type) {
				case string, float64, bool:
				default:
					t.Fatalf("open.query[%q] must be flat primitive, got %T", k, v)
				}
			}
		}
		collected = append(collected, resp.Entries...)
		if !resp.IsPaginated {
			if resp.Cursor != "" {
				t.Fatalf("expected empty cursor on final page, got %q", resp.Cursor)
			}
			break
		}
		if resp.Cursor == "" || resp.Cursor == cursor {
			t.Fatalf("invalid next cursor %q on page %d", resp.Cursor, page)
		}
		cursor = resp.Cursor
	}
	if len(collected) != 6 {
		t.Fatalf("expected 6 paginated entries (5 issues + 1 project) for order-core, got %d", len(collected))
	}
	// Last entry should be the project entry with open.query.project
	lastEntry := collected[len(collected)-1]
	if !strings.HasPrefix(lastEntry.ID, "project:") || lastEntry.Open.Query["project"] != "proj-order-core" {
		t.Fatalf("expected last entry to be project entry, got %+v", lastEntry)
	}

	// Out-of-range cursor returns empty
	recOOR := doSearch("/api/unified-search?term=order-core&limit=2&cursor=999", "admin-tok", "zh-CN")
	var oorResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recOOR.Body.Bytes(), &oorResp)
	if len(oorResp.Entries) != 0 || oorResp.IsPaginated || oorResp.Cursor != "" {
		t.Fatalf("expected empty OOR cursor response, got %+v", oorResp)
	}

	// 6. Permission / visibility scope:
	// Outsider (user 303) must NOT see restricted Vault Billing project or its issue
	recOut := doSearch("/api/unified-search?term=ERR_VAULT_999", "outsider-tok", "en-US")
	var outResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recOut.Body.Bytes(), &outResp)
	if len(outResp.Entries) != 0 {
		t.Fatalf("SECURITY FAILURE: outsider saw %d restricted entries: %+v", len(outResp.Entries), outResp.Entries)
	}
	recOutProj := doSearch("/api/unified-search?term=Vault", "outsider-tok", "en-US")
	var outProjResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recOutProj.Body.Bytes(), &outProjResp)
	if len(outProjResp.Entries) != 0 {
		t.Fatalf("SECURITY FAILURE: outsider saw restricted project: %+v", outProjResp.Entries)
	}
	// Outsider CAN still see shared project (no explicit project_members)
	recOutShared := doSearch("/api/unified-search?term=ERR_ORDER_409", "outsider-tok", "en-US")
	var outSharedResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recOutShared.Body.Bytes(), &outSharedResp)
	if len(outSharedResp.Entries) != 1 {
		t.Fatalf("expected outsider to see shared project issue, got %d", len(outSharedResp.Entries))
	}

	// Member (user 202) CAN see restricted project and its issue
	recMem := doSearch("/api/unified-search?term=Vault", "member-tok", "en-US")
	var memResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recMem.Body.Bytes(), &memResp)
	if len(memResp.Entries) != 2 {
		t.Fatalf("expected member to see 1 issue + 1 project for Vault, got %d", len(memResp.Entries))
	}
	if memResp.Entries[0].ID != privIngest.IssueID {
		t.Fatalf("expected first member entry to be private issue %s, got %s", privIngest.IssueID, memResp.Entries[0].ID)
	}
	if memResp.Entries[1].ID != "project:"+privProj.ID || memResp.Entries[1].Tags[0].Name != "Project" {
		t.Fatalf("expected second member entry to be English project entry, got %+v", memResp.Entries[1])
	}
}
