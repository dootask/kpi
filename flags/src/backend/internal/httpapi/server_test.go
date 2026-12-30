package httpapi

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"dootask-flags/internal/auth"
	"dootask-flags/internal/eval"
	"dootask-flags/internal/scheduler"
	"dootask-flags/internal/snapshot"
	"dootask-flags/internal/store"
)

func setupTestEnv(t *testing.T, skipSeed bool) (*store.Store, *snapshot.Cache, *scheduler.Scheduler, *Server) {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(dir)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	if err := st.SeedIfEmpty(skipSeed); err != nil {
		t.Fatalf("seed: %v", err)
	}
	cache := snapshot.NewCache(st)
	if err := cache.RefreshAll(); err != nil {
		t.Fatalf("refresh cache: %v", err)
	}
	sched := scheduler.New(st, cache, time.Second)
	authenticator := auth.NewAuthenticator("http://127.0.0.1:1", "", "", true)

	staticDir := filepath.Join(dir, "public")
	_ = os.MkdirAll(staticDir, 0o755)
	html := []byte("<!doctype html><html><body>" + strings.Repeat("flags-spa ", 200) + "</body></html>")
	_ = os.WriteFile(filepath.Join(staticDir, "index.html"), html, 0o644)
	var gzBuf bytes.Buffer
	gw := gzip.NewWriter(&gzBuf)
	_, _ = gw.Write(html)
	_ = gw.Close()
	_ = os.WriteFile(filepath.Join(staticDir, "index.html.gz"), gzBuf.Bytes(), 0o644)

	srv := NewServer(st, cache, authenticator, staticDir, "0.1.0-test")
	return st, cache, sched, srv
}

func doReq(t *testing.T, srv http.Handler, method, path string, body any, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var rBody io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
		rBody = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, rBody)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

// Blocking case: Seed vs SkipSeed
func TestSeedAndSkipSeed(t *testing.T) {
	_, _, _, srvSeeded := setupTestEnv(t, false)
	rec := doReq(t, srvSeeded, "GET", "/api/flags?env=prod", nil, nil)
	if rec.Code != 200 {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp struct {
		Total int `json:"total"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.Total < 4 {
		t.Fatalf("expected seeded order flags >= 4, got %d", resp.Total)
	}

	_, _, _, srvEmpty := setupTestEnv(t, true)
	rec2 := doReq(t, srvEmpty, "GET", "/api/flags?env=prod", nil, nil)
	var resp2 struct {
		Total int `json:"total"`
	}
	_ = json.Unmarshal(rec2.Body.Bytes(), &resp2)
	if resp2.Total != 0 {
		t.Fatalf("FLAGS_SKIP_SEED=true expected 0 flags, got %d", resp2.Total)
	}
}

// Blocking case: Cyclic prerequisite rejected on save/publish (A->B->A and A->B->C->A)
func TestCyclePrerequisiteRejected(t *testing.T) {
	_, _, _, srv := setupTestEnv(t, true)

	for _, k := range []string{"flag_a", "flag_b", "flag_c"} {
		rec := doReq(t, srv, "POST", "/api/flags", map[string]any{"key": k, "name": k}, nil)
		if rec.Code != 201 {
			t.Fatalf("create %s: got %d %s", k, rec.Code, rec.Body.String())
		}
	}

	// A depends on B (valid)
	rec := doReq(t, srv, "POST", "/api/flags/flag_a/submit", map[string]any{
		"envKey":        "dev",
		"enabled":       true,
		"prerequisites": []eval.Prerequisite{{FlagKey: "flag_b", RequiredVariant: "true"}},
	}, nil)
	if rec.Code != 200 {
		t.Fatalf("A->B should succeed, got %d: %s", rec.Code, rec.Body.String())
	}

	// B depends on A -> 2-node cycle MUST be rejected with 422
	rec = doReq(t, srv, "POST", "/api/flags/flag_b/submit", map[string]any{
		"envKey":        "dev",
		"enabled":       true,
		"prerequisites": []eval.Prerequisite{{FlagKey: "flag_a", RequiredVariant: "true"}},
	}, nil)
	if rec.Code != 422 {
		t.Fatalf("A->B->A cycle must return 422, got %d: %s", rec.Code, rec.Body.String())
	}

	// B depends on C (valid)
	rec = doReq(t, srv, "POST", "/api/flags/flag_b/submit", map[string]any{
		"envKey":        "dev",
		"enabled":       true,
		"prerequisites": []eval.Prerequisite{{FlagKey: "flag_c", RequiredVariant: "true"}},
	}, nil)
	if rec.Code != 200 {
		t.Fatalf("B->C should succeed, got %d", rec.Code)
	}

	// C depends on A -> 3-node cycle A->B->C->A MUST be rejected with 422
	rec = doReq(t, srv, "POST", "/api/flags/flag_c/submit", map[string]any{
		"envKey":        "dev",
		"enabled":       true,
		"prerequisites": []eval.Prerequisite{{FlagKey: "flag_a", RequiredVariant: "true"}},
	}, nil)
	if rec.Code != 422 {
		t.Fatalf("A->B->C->A cycle must return 422, got %d: %s", rec.Code, rec.Body.String())
	}
}

// Blocking case: Prod self-approval rejected (403) + second-person approval succeeds
func TestProdDualReviewRejectsSelfApproval(t *testing.T) {
	_, _, _, srv := setupTestEnv(t, false)

	// User 101 submits prod change
	rec := doReq(t, srv, "POST", "/api/flags/order_async_split/submit", map[string]any{
		"envKey":         "prod",
		"enabled":        true,
		"defaultVariant": "false",
		"offVariant":     "false",
		"summary":        "Expand prod async split to 30%",
		"rules": []map[string]any{
			{"id": "r_split_pct", "name": "30% rollout", "enabled": true, "percentage": 30, "serveVariant": "true"},
		},
	}, map[string]string{"X-Dev-User-Id": "101"})
	if rec.Code != 200 {
		t.Fatalf("submit prod change: got %d %s", rec.Code, rec.Body.String())
	}
	var submitResp struct {
		Published bool                 `json:"published"`
		Revision  store.RevisionRecord `json:"revision"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &submitResp)
	if submitResp.Published {
		t.Fatalf("prod change must NOT auto-publish without second-person review")
	}
	if submitResp.Revision.Status != "pending_review" {
		t.Fatalf("expected pending_review, got %s", submitResp.Revision.Status)
	}

	// Same author (User 101) attempts self-approval -> MUST be 403 Forbidden
	recSelf := doReq(t, srv, "POST", "/api/revisions/"+submitResp.Revision.ID+"/approve", map[string]any{
		"comment": "LGTM self",
	}, map[string]string{"X-Dev-User-Id": "101"})
	if recSelf.Code != http.StatusForbidden {
		t.Fatalf("self-approval must return 403, got %d: %s", recSelf.Code, recSelf.Body.String())
	}

	// Different reviewer (User 202) approves -> MUST succeed (200)
	recPeer := doReq(t, srv, "POST", "/api/revisions/"+submitResp.Revision.ID+"/approve", map[string]any{
		"comment": "Verified diff and impact samples",
	}, map[string]string{"X-Dev-User-Id": "202"})
	if recPeer.Code != http.StatusOK {
		t.Fatalf("peer approval must return 200, got %d: %s", recPeer.Code, recPeer.Body.String())
	}
}

// Blocking case: Emergency Kill Switch cancels pending rollout steps AND stale worker CANNOT override kill switch!
func TestKillSwitchCancelsRolloutAndBlocksStaleWorker(t *testing.T) {
	st, cache, sched, srv := setupTestEnv(t, false)
	now := time.Now().UTC()

	// Schedule progressive rollout steps for checkout_new_ui in staging (5% -> 20%)
	step1At := now.Add(1 * time.Minute).Format(time.RFC3339)
	step1End := now.Add(2 * time.Minute).Format(time.RFC3339)
	step2At := now.Add(5 * time.Minute).Format(time.RFC3339)
	step2End := now.Add(6 * time.Minute).Format(time.RFC3339)

	// Overlapping step test first -> MUST return 422
	recOverlap := doReq(t, srv, "POST", "/api/flags/checkout_new_ui/rollouts", map[string]any{
		"envKey": "staging",
		"steps": []store.CreateRolloutStepInput{
			{RuleID: "r_gradual", TargetPercentage: 20, ScheduledAt: step1At, WindowEndAt: step2At},
			{RuleID: "r_gradual", TargetPercentage: 50, ScheduledAt: step1End, WindowEndAt: step2End},
		},
	}, nil)
	if recOverlap.Code != 422 {
		t.Fatalf("overlapping rollout must return 422, got %d: %s", recOverlap.Code, recOverlap.Body.String())
	}

	// Valid non-overlapping schedule
	recSched := doReq(t, srv, "POST", "/api/flags/checkout_new_ui/rollouts", map[string]any{
		"envKey": "staging",
		"steps": []store.CreateRolloutStepInput{
			{RuleID: "r_gradual", TargetPercentage: 80, ScheduledAt: step1At, WindowEndAt: step1End},
			{RuleID: "r_gradual", TargetPercentage: 100, ScheduledAt: step2At, WindowEndAt: step2End},
		},
	}, nil)
	if recSched.Code != 201 {
		t.Fatalf("schedule rollout: got %d %s", recSched.Code, recSched.Body.String())
	}
	var schedResp struct {
		Rollouts []store.RolloutStep `json:"rollouts"`
	}
	_ = json.Unmarshal(recSched.Body.Bytes(), &schedResp)
	if len(schedResp.Rollouts) != 2 {
		t.Fatalf("expected 2 steps, got %d", len(schedResp.Rollouts))
	}
	staleStepID := schedResp.Rollouts[0].ID

	// Trigger Emergency Kill Switch
	recKill := doReq(t, srv, "POST", "/api/flags/checkout_new_ui/kill-switch", map[string]any{
		"envKey": "staging",
		"reason": "Elevated payment error rate",
	}, nil)
	if recKill.Code != 200 {
		t.Fatalf("kill switch: got %d %s", recKill.Code, recKill.Body.String())
	}
	var killResp struct {
		CancelledSteps int64            `json:"cancelledSteps"`
		Flag           store.FlagRecord `json:"flag"`
	}
	_ = json.Unmarshal(recKill.Body.Bytes(), &killResp)
	if killResp.CancelledSteps != 2 {
		t.Fatalf("expected 2 cancelled rollout steps, got %d", killResp.CancelledSteps)
	}
	if !killResp.Flag.EnvState.KillSwitch || killResp.Flag.EnvState.Enabled {
		t.Fatalf("flag must be killed and disabled")
	}

	// Simulate a stale background worker waking up after step1At and trying to execute the old step ID AND running scheduler.Tick
	executed, _, err := st.ExecuteRolloutStep(staleStepID, now.Add(10*time.Minute))
	if err != nil {
		t.Fatalf("ExecuteRolloutStep error: %v", err)
	}
	if executed {
		t.Fatalf("stale worker MUST NOT execute rollout step after kill switch!")
	}
	if n := sched.Tick(now.Add(10 * time.Minute)); n != 0 {
		t.Fatalf("scheduler tick after kill switch must execute 0 steps, got %d", n)
	}

	// Verify atomic snapshot still serves kill_switch -> false
	entry, _ := cache.Get("staging")
	evalRes := eval.Evaluate(entry.Snapshot, "checkout_new_ui", eval.SubjectContext{SubjectKey: "user-alpha-01", Attributes: map[string]any{"region": "cn"}})
	if evalRes.Reason != "kill_switch" || evalRes.VariantKey != "false" {
		t.Fatalf("expected kill_switch/false, got %s/%s", evalRes.Reason, evalRes.VariantKey)
	}

	// Verify re-enabling after kill switch MUST require review even in staging!
	recRecover := doReq(t, srv, "POST", "/api/flags/checkout_new_ui/submit", map[string]any{
		"envKey":  "staging",
		"enabled": true,
		"summary": "Attempt recovery after fix",
	}, map[string]string{"X-Dev-User-Id": "101"})
	var recovResp struct {
		Published bool                 `json:"published"`
		Revision  store.RevisionRecord `json:"revision"`
	}
	_ = json.Unmarshal(recRecover.Body.Bytes(), &recovResp)
	if recovResp.Published || recovResp.Revision.Status != "pending_review" {
		t.Fatalf("recovery from kill switch must go through review, got published=%v status=%s", recovResp.Published, recovResp.Revision.Status)
	}
}

// Blocking case: SDK snapshot ETag / 304 + frontend permitted-only eval + sanitized export
func TestSDKSnapshotETag304AndLightEvalAndSanitizedExport(t *testing.T) {
	_, _, _, srv := setupTestEnv(t, false)

	// Create server_snapshot token
	recTok := doReq(t, srv, "POST", "/api/sdk/tokens", map[string]any{
		"envKey": "prod",
		"name":   "test-go-service",
		"scope":  "server_snapshot",
	}, nil)
	if recTok.Code != 201 {
		t.Fatalf("create token: got %d %s", recTok.Code, recTok.Body.String())
	}
	var tokResp struct {
		Token store.ClientToken `json:"token"`
	}
	_ = json.Unmarshal(recTok.Body.Bytes(), &tokResp)
	if !strings.HasPrefix(tokResp.Token.PlainToken, "flg_prod_") {
		t.Fatalf("expected plainToken once on creation, got %q", tokResp.Token.PlainToken)
	}

	// First snapshot pull -> 200 + ETag
	rec1 := doReq(t, srv, "GET", "/api/sdk/v1/snapshot", nil, map[string]string{
		"Authorization": "Bearer " + tokResp.Token.PlainToken,
	})
	if rec1.Code != 200 {
		t.Fatalf("snapshot pull 1: got %d %s", rec1.Code, rec1.Body.String())
	}
	etag := rec1.Header().Get("ETag")
	if etag == "" {
		t.Fatalf("expected non-empty ETag")
	}

	// Second pull with If-None-Match -> 304 Not Modified
	rec2 := doReq(t, srv, "GET", "/api/sdk/v1/snapshot", nil, map[string]string{
		"Authorization": "Bearer " + tokResp.Token.PlainToken,
		"If-None-Match": etag,
	})
	if rec2.Code != http.StatusNotModified {
		t.Fatalf("expected 304 Not Modified, got %d", rec2.Code)
	}

	// Create frontend client_eval token restricted ONLY to checkout_new_ui
	recWebTok := doReq(t, srv, "POST", "/api/sdk/tokens", map[string]any{
		"envKey":       "prod",
		"name":         "test-web-client",
		"scope":        "client_eval",
		"allowedFlags": []string{"checkout_new_ui"},
	}, nil)
	var webTokResp struct {
		Token store.ClientToken `json:"token"`
	}
	_ = json.Unmarshal(recWebTok.Body.Bytes(), &webTokResp)

	// Request both checkout_new_ui and order_async_split -> MUST only return permitted checkout_new_ui
	recEval := doReq(t, srv, "POST", "/api/sdk/v1/eval", map[string]any{
		"subjectKey": "user-alpha-01",
		"attributes": map[string]any{"region": "cn", "secret_pii": "do-not-store"},
		"flagKeys":   []string{"checkout_new_ui", "order_async_split"},
	}, map[string]string{"X-Flags-Token": webTokResp.Token.PlainToken})
	if recEval.Code != 200 {
		t.Fatalf("sdk eval: got %d %s", recEval.Code, recEval.Body.String())
	}
	var evalResp struct {
		Flags map[string]any `json:"flags"`
	}
	_ = json.Unmarshal(recEval.Body.Bytes(), &evalResp)
	if _, ok := evalResp.Flags["checkout_new_ui"]; !ok {
		t.Fatalf("expected checkout_new_ui in response")
	}
	if _, leaked := evalResp.Flags["order_async_split"]; leaked {
		t.Fatalf("unpermitted flag order_async_split leaked in client_eval!")
	}

	// Sanitized JSON export MUST NOT include any token secrets
	recExp := doReq(t, srv, "GET", "/api/export/json?env=prod", nil, nil)
	if recExp.Code != 200 {
		t.Fatalf("export json: got %d", recExp.Code)
	}
	if strings.Contains(recExp.Body.String(), tokResp.Token.PlainToken) || strings.Contains(recExp.Body.String(), "flg_prod_") {
		t.Fatalf("sanitized export leaked SDK token!")
	}

	// Static gzip negotiation test
	recStatic := doReq(t, srv, "GET", "/", nil, map[string]string{"Accept-Encoding": "gzip"})
	if recStatic.Code != 200 || recStatic.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected gzip static response, got code=%d enc=%q", recStatic.Code, recStatic.Header().Get("Content-Encoding"))
	}
}

func setupStrictAuthTestServer(t *testing.T, skipSeed bool) (*store.Store, *Server, *httptest.Server) {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(dir)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	if err := st.SeedIfEmpty(skipSeed); err != nil {
		t.Fatalf("seed: %v", err)
	}
	cache := snapshot.NewCache(st)
	if err := cache.RefreshAll(); err != nil {
		t.Fatalf("refresh cache: %v", err)
	}

	mockAuth := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/users/info" {
			http.NotFound(w, r)
			return
		}
		tok := strings.TrimSpace(r.Header.Get("token"))
		w.Header().Set("Content-Type", "application/json")
		switch tok {
		case "member_tok":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ret": 1,
				"msg": "success",
				"data": map[string]any{
					"userid":   42,
					"nickname": "Regular Member",
					"email":    "member@example.com",
					"identity": []string{},
				},
			})
		case "admin_tok":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ret": 1,
				"msg": "success",
				"data": map[string]any{
					"userid":   1,
					"nickname": "Admin User",
					"email":    "admin@example.com",
					"identity": []string{"admin"},
				},
			})
		default:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ret": 0,
				"msg": "unauthorized",
			})
		}
	}))
	t.Cleanup(mockAuth.Close)

	authenticator := auth.NewAuthenticator(mockAuth.URL, "", "", false)
	srv := NewServer(st, cache, authenticator, "", "0.1.0-test")
	return st, srv, mockAuth
}

func TestUnifiedSearchAuthAndVisibility(t *testing.T) {
	st, srv, _ := setupStrictAuthTestServer(t, false)

	// 1. Missing token -> 401
	rec := doReq(t, srv, "GET", "/api/unified-search?term=order", nil, nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d: %s", rec.Code, rec.Body.String())
	}

	// 2. Spoofed dev header with allowDev=false -> 401
	recSpoof := doReq(t, srv, "GET", "/api/unified-search?term=order", nil, map[string]string{
		"X-Dev-User-Id": "1",
	})
	if recSpoof.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for spoofed header, got %d", recSpoof.Code)
	}

	// 3. SDK token MUST NOT authenticate user search endpoint -> 401
	sdkTok, err := st.CreateClientToken("prod", "sdk-only", "server_snapshot", nil, 1, "Admin")
	if err != nil {
		t.Fatalf("create sdk token: %v", err)
	}
	recSDK := doReq(t, srv, "GET", "/api/unified-search?term=order", nil, map[string]string{
		"Authorization": "Bearer " + sdkTok.PlainToken,
	})
	if recSDK.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for SDK token, got %d", recSDK.Code)
	}

	// 4. Archive a flag -> MUST be excluded from visible search results
	if err := st.ArchiveFlag("legacy_coupon_fallback", 1, "Admin"); err != nil {
		t.Fatalf("archive flag: %v", err)
	}

	// 5. Regular non-admin member CAN search visible non-archived flags, and does NOT see archived flags
	recMember := doReq(t, srv, "GET", "/api/unified-search?term=legacy_coupon_fallback", nil, map[string]string{
		"Authorization": "Bearer member_tok",
	})
	if recMember.Code != http.StatusOK {
		t.Fatalf("expected 200 for member, got %d: %s", recMember.Code, recMember.Body.String())
	}
	var archivedResp store.UnifiedSearchResponse
	if err := json.Unmarshal(recMember.Body.Bytes(), &archivedResp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if len(archivedResp.Entries) != 0 {
		t.Fatalf("archived flag should not be visible in unified search, got %d entries", len(archivedResp.Entries))
	}

	recVisible := doReq(t, srv, "GET", "/api/unified-search?term=checkout", nil, map[string]string{
		"Authorization": "Bearer member_tok",
	})
	if recVisible.Code != http.StatusOK {
		t.Fatalf("expected 200 for visible flag search, got %d", recVisible.Code)
	}
	var visibleResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recVisible.Body.Bytes(), &visibleResp)
	if len(visibleResp.Entries) == 0 {
		t.Fatalf("expected non-admin member to see visible checkout flag")
	}
}

func TestUnifiedSearchEmptyTermMatchingPaginationAndTags(t *testing.T) {
	st, _, _, srv := setupTestEnv(t, false)

	// 1. Empty term -> empty entries, isPaginated=false, cursor=""
	recEmpty := doReq(t, srv, "GET", "/api/unified-search?term=%20%20", nil, nil)
	if recEmpty.Code != http.StatusOK {
		t.Fatalf("empty term expected 200, got %d", recEmpty.Code)
	}
	var emptyResp store.UnifiedSearchResponse
	if err := json.Unmarshal(recEmpty.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("unmarshal empty: %v", err)
	}
	if emptyResp.Entries == nil || len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != "" {
		t.Fatalf("unexpected empty response: %+v", emptyResp)
	}

	// 2. Fallback q= param and case-insensitive match on key/name/description/tag
	recQ := doReq(t, srv, "GET", "/api/unified-search?q=CHECKOUT", nil, map[string]string{
		"Accept-Language": "zh-CN",
	})
	if recQ.Code != http.StatusOK {
		t.Fatalf("q= fallback expected 200, got %d", recQ.Code)
	}
	var qResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recQ.Body.Bytes(), &qResp)
	if len(qResp.Entries) == 0 {
		t.Fatalf("expected checkout match via q=")
	}
	if qResp.Entries[0].Open == nil || qResp.Entries[0].Open.Key != "home" {
		t.Fatalf("expected open.key=home, got %+v", qResp.Entries[0].Open)
	}
	if qResp.Entries[0].Open.Query["flag"] != "checkout_new_ui" {
		t.Fatalf("expected open.query.flag=checkout_new_ui, got %+v", qResp.Entries[0].Open.Query)
	}

	// 3. Trigger kill switch on one flag to verify danger tone tag in ZH and EN
	if _, _, err := st.EmergencyKillSwitch("prod", "order_async_split", 1, "Admin", "test kill"); err != nil {
		t.Fatalf("kill switch: %v", err)
	}

	validTones := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}

	// ZH tags check
	recZH := doReq(t, srv, "GET", "/api/unified-search?term=order_async_split", nil, map[string]string{
		"Accept-Language": "zh",
	})
	var zhResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recZH.Body.Bytes(), &zhResp)
	if len(zhResp.Entries) != 1 {
		t.Fatalf("expected 1 match for order_async_split, got %d", len(zhResp.Entries))
	}
	if len(zhResp.Entries[0].Tags) == 0 || zhResp.Entries[0].Tags[0].Name != "已熔断" || zhResp.Entries[0].Tags[0].Tone != "danger" {
		t.Fatalf("expected ZH killed danger tag, got %+v", zhResp.Entries[0].Tags)
	}

	// EN tags check
	recEN := doReq(t, srv, "GET", "/api/unified-search?term=order_async_split", nil, map[string]string{
		"Accept-Language": "en-US",
	})
	var enResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recEN.Body.Bytes(), &enResp)
	if len(enResp.Entries) != 1 {
		t.Fatalf("expected 1 match for EN order_async_split, got %d", len(enResp.Entries))
	}
	if len(enResp.Entries[0].Tags) == 0 || enResp.Entries[0].Tags[0].Name != "Killed" || enResp.Entries[0].Tags[0].Tone != "danger" {
		t.Fatalf("expected EN killed danger tag, got %+v", enResp.Entries[0].Tags)
	}

	// 4. Cursor pagination over "order" (5 seeded order flags + any matching segments) with limit=2
	seenIDs := make(map[string]bool)
	cursor := ""
	pages := 0
	for {
		path := "/api/unified-search?term=order&limit=2"
		if cursor != "" {
			path += "&cursor=" + cursor
		}
		recPage := doReq(t, srv, "GET", path, nil, map[string]string{"Accept-Language": "zh"})
		if recPage.Code != http.StatusOK {
			t.Fatalf("page %d expected 200, got %d", pages, recPage.Code)
		}
		var page store.UnifiedSearchResponse
		if err := json.Unmarshal(recPage.Body.Bytes(), &page); err != nil {
			t.Fatalf("unmarshal page %d: %v", pages, err)
		}
		if len(page.Entries) == 0 || len(page.Entries) > 2 {
			t.Fatalf("page %d expected 1..2 entries, got %d", pages, len(page.Entries))
		}
		for _, e := range page.Entries {
			if seenIDs[e.ID] {
				t.Fatalf("duplicate entry id %q across pages", e.ID)
			}
			seenIDs[e.ID] = true
			if len(e.Tags) > 3 {
				t.Fatalf("entry %q has %d tags (>3)", e.ID, len(e.Tags))
			}
			for _, tg := range e.Tags {
				if !validTones[tg.Tone] {
					t.Fatalf("entry %q has invalid tone %q", e.ID, tg.Tone)
				}
			}
			if e.Open == nil || e.Open.Key != "home" {
				t.Fatalf("entry %q missing open.key=home", e.ID)
			}
			for qk, qv := range e.Open.Query {
				switch qv.(type) {
				case string, float64, bool:
				default:
					t.Fatalf("entry %q open.query[%q] is not a flat primitive: %T", e.ID, qk, qv)
				}
			}
		}
		pages++
		if !page.IsPaginated {
			if page.Cursor != "" {
				t.Fatalf("last page should have empty cursor, got %q", page.Cursor)
			}
			break
		}
		if page.Cursor == "" {
			t.Fatalf("paginated page %d missing cursor", pages)
		}
		cursor = page.Cursor
		if pages > 10 {
			t.Fatalf("pagination loop did not terminate")
		}
	}
	if len(seenIDs) < 5 || pages < 3 {
		t.Fatalf("expected >=5 total entries across >=3 pages, got %d entries in %d pages", len(seenIDs), pages)
	}

	// 5. Out-of-range cursor returns empty non-paginated response
	recOOB := doReq(t, srv, "GET", "/api/unified-search?term=order&limit=2&cursor=999", nil, nil)
	var oobResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recOOB.Body.Bytes(), &oobResp)
	if len(oobResp.Entries) != 0 || oobResp.IsPaginated || oobResp.Cursor != "" {
		t.Fatalf("out-of-range cursor should return empty, got %+v", oobResp)
	}

	// 6. Segment search + env search
	recSeg := doReq(t, srv, "GET", "/api/unified-search?term=beta_merchants", nil, map[string]string{"Accept-Language": "zh"})
	var segResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recSeg.Body.Bytes(), &segResp)
	if len(segResp.Entries) != 1 || segResp.Entries[0].Open.Query["segment"] != "beta_merchants" || segResp.Entries[0].Open.Query["tab"] != "segments" {
		t.Fatalf("expected beta_merchants segment hit, got %+v", segResp.Entries)
	}

	recEnv := doReq(t, srv, "GET", "/api/unified-search?term=staging", nil, nil)
	var envResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recEnv.Body.Bytes(), &envResp)
	if len(envResp.Entries) == 0 || envResp.Entries[0].Open.Query["env"] != "staging" {
		t.Fatalf("expected staging env hits with open.query.env=staging, got %+v", envResp.Entries)
	}
}
