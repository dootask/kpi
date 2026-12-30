package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/dootask/l10n/internal/auth"
	"github.com/dootask/l10n/internal/config"
	"github.com/dootask/l10n/internal/db"
	"github.com/dootask/l10n/internal/model"
	"github.com/dootask/l10n/internal/repo"
)

func setupTestServer(t *testing.T) (*Server, *repo.Store) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	store := repo.New(conn)

	cfg := &config.Config{
		Port:      "3000",
		StaticDir: t.TempDir(),
		Version:   "0.1.0",
	}
	users := map[string]*model.User{
		"tok-admin": {
			ID: 1, Nickname: "Admin", IsSystemAdmin: true, IsAdmin: true, DepartmentIDs: []int{},
		},
		"tok-translator-en": {
			ID: 2, Nickname: "EN Translator", IsSystemAdmin: false, IsAdmin: false, DepartmentIDs: []int{},
		},
		"tok-reviewer-en": {
			ID: 3, Nickname: "EN Reviewer", IsSystemAdmin: false, IsAdmin: false, DepartmentIDs: []int{},
		},
		"tok-outsider": {
			ID: 4, Nickname: "Outsider", IsSystemAdmin: false, IsAdmin: false, DepartmentIDs: []int{},
		},
	}
	authenticator := auth.NewAuthenticator(cfg, func(_ context.Context, token string) (*model.User, error) {
		u, ok := users[token]
		if !ok {
			return nil, repo.ErrForbidden
		}
		cp := *u
		return &cp, nil
	})
	return NewServer(cfg, store, authenticator), store
}

func doReq(t *testing.T, srv http.Handler, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func TestBlockingCasesEndToEnd(t *testing.T) {
	srv, _ := setupTestServer(t)

	// 1. Create Project A (en-US, ja-JP)
	rec := doReq(t, srv, "POST", "/api/projects", "tok-admin", map[string]any{
		"slug":           "proj-a",
		"name":           "Project A",
		"sourceLocale":   "zh-CN",
		"targetLocales":  []string{"en-US", "ja-JP"},
		"fallbackPolicy": "block",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create proj-a failed (%d): %s", rec.Code, rec.Body.String())
	}
	var projAResp struct {
		Project model.Project `json:"project"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &projAResp)
	projA := projAResp.Project

	// Add translator restricted strictly to en-US (NOT ja-JP)
	rec = doReq(t, srv, "POST", "/api/projects/"+projA.ID+"/members", "tok-admin", map[string]any{
		"userId":         2,
		"userName":       "EN Translator",
		"role":           "translator",
		"allowedLocales": []string{"en-US"},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("add translator failed (%d): %s", rec.Code, rec.Body.String())
	}
	// Add reviewer for en-US
	rec = doReq(t, srv, "POST", "/api/projects/"+projA.ID+"/members", "tok-admin", map[string]any{
		"userId":         3,
		"userName":       "EN Reviewer",
		"role":           "reviewer",
		"allowedLocales": []string{"en-US"},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("add reviewer failed (%d): %s", rec.Code, rec.Body.String())
	}

	// Create JSON component and import source containing "你好 {name}" + literal "a.b" + nested a/b
	rec = doReq(t, srv, "POST", "/api/projects/"+projA.ID+"/components", "tok-admin", map[string]any{
		"name":         "Core JSON",
		"slug":         "core-json",
		"format":       "json",
		"fileTemplate": "locales/{locale}/core.json",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create component failed (%d): %s", rec.Code, rec.Body.String())
	}
	var compResp struct {
		Component model.Component `json:"component"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &compResp)
	comp := compResp.Component

	rawSource := "{\n  \"greet\": \"你好 {name}\",\n  \"a.b\": \"字面点键\",\n  \"a\": {\n    \"b\": \"嵌套路径键\"\n  }\n}\n"
	rec = doReq(t, srv, "POST", "/api/components/"+comp.ID+"/import/confirm", "tok-admin", map[string]any{
		"filename": "core.json",
		"format":   "json",
		"content":  rawSource,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("import confirm failed (%d): %s", rec.Code, rec.Body.String())
	}

	// List units for en-US
	rec = doReq(t, srv, "GET", "/api/projects/"+projA.ID+"/units?locale=en-US", "tok-translator-en", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list units failed (%d): %s", rec.Code, rec.Body.String())
	}
	var unitsResp struct {
		Units []model.Unit `json:"units"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &unitsResp)
	if len(unitsResp.Units) != 3 {
		t.Fatalf("expected 3 units, got %d", len(unitsResp.Units))
	}
	byKey := map[string]model.Unit{}
	for _, u := range unitsResp.Units {
		byKey[u.KeyPath] = u
	}
	greetUnit := byKey["greet"]

	// --- BLOCKING CASE 1: Source "你好 {name}" missing {name} blocks approval & release ---
	rec = doReq(t, srv, "PUT", "/api/units/"+greetUnit.ID+"/translations/en-US", "tok-translator-en", map[string]any{
		"text":   "Hello without variable",
		"action": "submit_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("submit draft with QA issue failed (%d): %s", rec.Code, rec.Body.String())
	}
	// Reviewer trying to approve missing {name} must get 422 qa_blocked
	rec = doReq(t, srv, "PUT", "/api/units/"+greetUnit.ID+"/translations/en-US", "tok-reviewer-en", map[string]any{
		"action": "approve",
	})
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 qa_blocked when approving missing {name}, got %d: %s", rec.Code, rec.Body.String())
	}
	// Freezing release even with fallbackPolicy=source MUST be blocked by hard QA error!
	rec = doReq(t, srv, "POST", "/api/projects/"+projA.ID+"/releases", "tok-admin", map[string]any{
		"versionTag":     "v1.0.0-bad",
		"fallbackPolicy": "source",
	})
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 release_blocked when hard QA error exists, got %d: %s", rec.Code, rec.Body.String())
	}

	// --- BLOCKING CASE 2: Unauthorized locale CANNOT edit or batch export (403) ---
	rec = doReq(t, srv, "PUT", "/api/units/"+greetUnit.ID+"/translations/ja-JP", "tok-translator-en", map[string]any{
		"text":   "こんにちは {name}",
		"action": "save_draft",
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for translator editing unauthorized locale ja-JP, got %d", rec.Code)
	}
	// Unauthorized single component export of ja-JP -> 403
	rec = doReq(t, srv, "GET", "/api/components/"+comp.ID+"/export?locale=ja-JP", "tok-translator-en", nil)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for translator exporting ja-JP, got %d", rec.Code)
	}
	// Unauthorized bulk ZIP export (all locales or ja-JP) -> 403
	rec = doReq(t, srv, "GET", "/api/projects/"+projA.ID+"/export/zip", "tok-translator-en", nil)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for translator bulk exporting all locales, got %d", rec.Code)
	}
	// Authorized export of en-US only -> 200
	rec = doReq(t, srv, "GET", "/api/projects/"+projA.ID+"/export/zip?locales=en-US", "tok-translator-en", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for translator exporting authorized en-US only, got %d: %s", rec.Code, rec.Body.String())
	}

	// --- BLOCKING CASE 3: Source change -> stale review returns 409 Conflict with three-way diff ---
	// Fix translation with {name} and submit for review at rev 1
	rec = doReq(t, srv, "PUT", "/api/units/"+greetUnit.ID+"/translations/en-US", "tok-translator-en", map[string]any{
		"text":   "Hello {name}",
		"action": "submit_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("resubmit fixed translation failed (%d): %s", rec.Code, rec.Body.String())
	}
	var trResp struct {
		Translation model.Translation `json:"translation"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trResp)
	oldVer := trResp.Translation.Version
	oldRev := trResp.Translation.SourceRevAtEdit

	// Developer updates source text -> triggers rev 2 & marks existing translation needs_update!
	rawSourceV2 := "{\n  \"greet\": \"你好 {name}，欢迎使用\",\n  \"a.b\": \"字面点键\",\n  \"a\": {\n    \"b\": \"嵌套路径键\"\n  }\n}\n"
	rec = doReq(t, srv, "POST", "/api/components/"+comp.ID+"/import/confirm", "tok-admin", map[string]any{
		"filename": "core.json",
		"format":   "json",
		"content":  rawSourceV2,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("import v2 failed (%d): %s", rec.Code, rec.Body.String())
	}

	// Reviewer tries to approve stale version -> MUST return 409 Conflict with conflict diff!
	rec = doReq(t, srv, "PUT", "/api/units/"+greetUnit.ID+"/translations/en-US", "tok-reviewer-en", map[string]any{
		"action":            "approve",
		"expectedVersion":   oldVer,
		"expectedSourceRev": oldRev,
	})
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 Conflict on stale review after source change, got %d: %s", rec.Code, rec.Body.String())
	}
	var confBody struct {
		Conflict model.ConflictDiff `json:"conflict"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &confBody)
	if confBody.Conflict.BaseSource != "你好 {name}" || confBody.Conflict.CurrentSource != "你好 {name}，欢迎使用" {
		t.Fatalf("unexpected three-way conflict diff: %+v", confBody.Conflict)
	}

	// Also test approving WITHOUT passing expectedVersion when sourceRevAtEdit < current sourceRev -> still 409!
	rec = doReq(t, srv, "PUT", "/api/units/"+greetUnit.ID+"/translations/en-US", "tok-reviewer-en", map[string]any{
		"action": "approve",
	})
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 stale_source_review_conflict even without expectedVersion, got %d: %s", rec.Code, rec.Body.String())
	}

	// --- BLOCKING CASE 4: Cross-project private Translation Memory MUST NOT leak ---
	// Update & approve greet in Project A so it enters Project A's TM
	rec = doReq(t, srv, "PUT", "/api/units/"+greetUnit.ID+"/translations/en-US", "tok-translator-en", map[string]any{
		"text":   "Hello {name}, welcome aboard",
		"action": "submit_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("submit v2 translation failed (%d): %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, srv, "PUT", "/api/units/"+greetUnit.ID+"/translations/en-US", "tok-reviewer-en", map[string]any{
		"action": "approve",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("approve v2 translation failed (%d): %s", rec.Code, rec.Body.String())
	}

	// Verify Project A finds the TM suggestion
	rec = doReq(t, srv, "POST", "/api/projects/"+projA.ID+"/memory/suggest", "tok-admin", map[string]any{
		"locale":     "en-US",
		"sourceText": "你好 {name}，欢迎使用",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("suggest TM in projA failed: %d", rec.Code)
	}
	var tmAResp struct {
		Suggestions []model.TMSuggestion `json:"suggestions"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &tmAResp)
	if len(tmAResp.Suggestions) == 0 || tmAResp.Suggestions[0].MatchType != "exact" {
		t.Fatalf("expected exact TM match in Project A, got %+v", tmAResp.Suggestions)
	}

	// Create Project B and query the EXACT same sourceText -> MUST return 0 suggestions!
	rec = doReq(t, srv, "POST", "/api/projects", "tok-admin", map[string]any{
		"slug":          "proj-b",
		"name":          "Project B (Private)",
		"sourceLocale":  "zh-CN",
		"targetLocales": []string{"en-US"},
	})
	var projBResp struct {
		Project model.Project `json:"project"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &projBResp)

	rec = doReq(t, srv, "POST", "/api/projects/"+projBResp.Project.ID+"/memory/suggest", "tok-admin", map[string]any{
		"locale":     "en-US",
		"sourceText": "你好 {name}，欢迎使用",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("suggest TM in projB failed: %d", rec.Code)
	}
	var tmBResp struct {
		Suggestions []model.TMSuggestion `json:"suggestions"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &tmBResp)
	if len(tmBResp.Suggestions) != 0 {
		t.Fatalf("cross-project private TM leaked into Project B: %+v", tmBResp.Suggestions)
	}

	// --- BLOCKING CASE 5: Unmodified source export matches uploaded bytes identically ---
	rec = doReq(t, srv, "GET", "/api/components/"+comp.ID+"/export?locale=zh-CN", "tok-admin", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("export source failed: %d", rec.Code)
	}
	if rec.Body.String() != rawSourceV2 {
		t.Fatalf("source export did not match original bytes:\ngot:  %q\nwant: %q", rec.Body.String(), rawSourceV2)
	}

	// --- BLOCKING CASE 6: Frozen release is immutable ---
	rec = doReq(t, srv, "POST", "/api/projects/"+projA.ID+"/releases", "tok-admin", map[string]any{
		"versionTag":     "v1.0.0",
		"fallbackPolicy": "source",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("freeze release failed (%d): %s", rec.Code, rec.Body.String())
	}
	var relResp struct {
		Release model.Release `json:"release"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &relResp)

	rec = doReq(t, srv, "PUT", "/api/releases/"+relResp.Release.ID, "tok-admin", map[string]any{"notes": "tamper"})
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 when modifying frozen release, got %d", rec.Code)
	}
}

func doReqWithHeaders(t *testing.T, srv http.Handler, method, path, token string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func TestUnifiedSearch(t *testing.T) {
	srv, store := setupTestServer(t)

	// 1. Unauthenticated request -> 401
	rec := doReq(t, srv, "GET", "/api/unified-search?term=order", "", nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth token, got %d: %s", rec.Code, rec.Body.String())
	}

	// 2. Empty term -> empty entries, isPaginated=false, cursor=""
	rec = doReq(t, srv, "GET", "/api/unified-search?term=", "tok-admin", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for empty term, got %d: %s", rec.Code, rec.Body.String())
	}
	var emptyResp model.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("decode empty resp: %v", err)
	}
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != "" {
		t.Fatalf("unexpected empty term response: %+v", emptyResp)
	}

	// Seed two projects: Project Alpha (visible to admin & translator-en for en-US only) and Project Secret (admin only)
	rec = doReq(t, srv, "POST", "/api/projects", "tok-admin", map[string]any{
		"slug":          "alpha-shop",
		"name":          "Alpha Storefront",
		"sourceLocale":  "zh-CN",
		"targetLocales": []string{"en-US", "ja-JP"},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create alpha project: %d %s", rec.Code, rec.Body.String())
	}
	var projAlpha struct {
		Project model.Project `json:"project"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &projAlpha)

	// Grant tok-translator-en ONLY en-US on Alpha
	rec = doReq(t, srv, "POST", "/api/projects/"+projAlpha.Project.ID+"/members", "tok-admin", map[string]any{
		"userId":         2,
		"userName":       "EN Translator",
		"role":           "translator",
		"allowedLocales": []string{"en-US"},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("add member: %d %s", rec.Code, rec.Body.String())
	}

	// Create component in Alpha and import 5 keys
	rec = doReq(t, srv, "POST", "/api/projects/"+projAlpha.Project.ID+"/components", "tok-admin", map[string]any{
		"name":         "Checkout Namespace",
		"slug":         "checkout-ns",
		"format":       "json",
		"fileTemplate": "locales/{locale}/checkout.json",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create alpha component: %d %s", rec.Code, rec.Body.String())
	}
	var compAlpha struct {
		Component model.Component `json:"component"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &compAlpha)

	rawAlpha := "{\n" +
		"  \"checkout.pay_btn\": \"立即支付\",\n" +
		"  \"checkout.coupon\": \"优惠券代码\",\n" +
		"  \"checkout.shipping\": \"标准运费 {amount}\",\n" +
		"  \"checkout.summary\": \"订单汇总\",\n" +
		"  \"checkout.receipt\": \"电子发票\"\n" +
		"}\n"
	rec = doReq(t, srv, "POST", "/api/components/"+compAlpha.Component.ID+"/import/confirm", "tok-admin", map[string]any{
		"filename": "checkout.json",
		"format":   "json",
		"content":  rawAlpha,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("import alpha: %d %s", rec.Code, rec.Body.String())
	}

	units, _, err := store.ListUnits(repo.ListUnitsFilter{ProjectID: projAlpha.Project.ID, Locale: "en-US", Limit: 20})
	if err != nil || len(units) != 5 {
		t.Fatalf("expected 5 alpha units, got %d err=%v", len(units), err)
	}
	unitByKey := map[string]model.Unit{}
	for _, u := range units {
		unitByKey[u.KeyPath] = u
	}

	// Add context note on checkout.coupon
	ctxNote := "Displayed inside PromoDrawer header"
	rec = doReq(t, srv, "PATCH", "/api/units/"+unitByKey["checkout.coupon"].ID, "tok-admin", map[string]any{
		"context": ctxNote,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("update unit context: %d %s", rec.Code, rec.Body.String())
	}

	// Save approved en-US translation and ja-JP-only translation (submit_review -> approve)
	rec = doReq(t, srv, "PUT", "/api/units/"+unitByKey["checkout.pay_btn"].ID+"/translations/en-US", "tok-admin", map[string]any{
		"text":   "Pay Instantly",
		"action": "submit_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("submit en-US: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, srv, "PUT", "/api/units/"+unitByKey["checkout.pay_btn"].ID+"/translations/en-US", "tok-admin", map[string]any{
		"text":   "Pay Instantly",
		"action": "approve",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("approve en-US: %d %s", rec.Code, rec.Body.String())
	}
	// Save a ja-JP translation with a unique Japanese token "特設クーポン"
	rec = doReq(t, srv, "PUT", "/api/units/"+unitByKey["checkout.coupon"].ID+"/translations/ja-JP", "tok-admin", map[string]any{
		"text":   "特設クーポンコード",
		"action": "submit_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("submit ja-JP: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, srv, "PUT", "/api/units/"+unitByKey["checkout.coupon"].ID+"/translations/ja-JP", "tok-admin", map[string]any{
		"text":   "特設クーポンコード",
		"action": "approve",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("approve ja-JP: %d %s", rec.Code, rec.Body.String())
	}
	// Save a QA-error translation on checkout.shipping (missing {amount})
	rec = doReq(t, srv, "PUT", "/api/units/"+unitByKey["checkout.shipping"].ID+"/translations/en-US", "tok-admin", map[string]any{
		"text":   "Standard Shipping without placeholder",
		"action": "submit_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("submit qa error translation: %d %s", rec.Code, rec.Body.String())
	}

	// Create Project Secret (admin only, translator-en is NOT a member)
	rec = doReq(t, srv, "POST", "/api/projects", "tok-admin", map[string]any{
		"slug":          "secret-vault",
		"name":          "Secret Vault",
		"sourceLocale":  "zh-CN",
		"targetLocales": []string{"en-US"},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create secret project: %d %s", rec.Code, rec.Body.String())
	}
	var projSecret struct {
		Project model.Project `json:"project"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &projSecret)
	rec = doReq(t, srv, "POST", "/api/projects/"+projSecret.Project.ID+"/components", "tok-admin", map[string]any{
		"name":   "Vault Core",
		"slug":   "vault-core",
		"format": "json",
	})
	var compSecret struct {
		Component model.Component `json:"component"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &compSecret)
	rec = doReq(t, srv, "POST", "/api/components/"+compSecret.Component.ID+"/import/confirm", "tok-admin", map[string]any{
		"filename": "vault.json",
		"format":   "json",
		"content":  "{\"checkout.secret_key\": \"机密密钥\"}\n",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("import secret: %d %s", rec.Code, rec.Body.String())
	}

	// 3. Cursor pagination + fallback `q` param + tags/tone/open validation
	validTones := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}

	// Admin searches "CHECKOUT" (case-insensitive) -> 6 units total (5 in Alpha + 1 in Secret)
	seenIDs := map[string]bool{}
	cursor := "0"
	pages := 0
	for {
		rec = doReqWithHeaders(t, srv, "GET", "/api/unified-search?q=CHECKOUT&limit=2&cursor="+cursor, "tok-admin", map[string]string{
			"Accept-Language": "zh-CN,zh;q=0.9",
		})
		if rec.Code != http.StatusOK {
			t.Fatalf("page %d failed (%d): %s", pages, rec.Code, rec.Body.String())
		}
		var resp model.UnifiedSearchResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode page %d: %v", pages, err)
		}
		pages++
		if len(resp.Entries) == 0 || len(resp.Entries) > 2 {
			t.Fatalf("page %d unexpected entries len=%d", pages, len(resp.Entries))
		}
		for _, e := range resp.Entries {
			if seenIDs[e.ID] {
				t.Fatalf("duplicate entry across pages: %s", e.ID)
			}
			seenIDs[e.ID] = true
			if e.ID == "" || e.Title == "" {
				t.Fatalf("missing id/title: %+v", e)
			}
			if len(e.Tags) > 3 {
				t.Fatalf("entry %s has >3 tags: %+v", e.ID, e.Tags)
			}
			for _, tg := range e.Tags {
				if !validTones[tg.Tone] {
					t.Fatalf("invalid tone %q on entry %s", tg.Tone, e.ID)
				}
			}
			if e.Open == nil || e.Open.Key != "home" {
				t.Fatalf("invalid open payload: %+v", e.Open)
			}
			for k, v := range e.Open.Query {
				switch v.(type) {
				case string, float64, bool:
				default:
					t.Fatalf("non-flat query param %q=%T in %+v", k, v, e.Open.Query)
				}
			}
		}
		if !resp.IsPaginated {
			if resp.Cursor != "" {
				t.Fatalf("expected empty cursor on last page, got %q", resp.Cursor)
			}
			break
		}
		if resp.Cursor == "" {
			t.Fatalf("expected non-empty cursor when isPaginated=true")
		}
		cursor = resp.Cursor
		if pages > 10 {
			t.Fatalf("pagination loop did not terminate")
		}
	}
	if len(seenIDs) != 6 || pages != 3 {
		t.Fatalf("expected 6 total entries over 3 pages, got %d over %d pages", len(seenIDs), pages)
	}

	// Out-of-bounds cursor returns empty
	rec = doReq(t, srv, "GET", "/api/unified-search?term=checkout&limit=10&cursor=999", "tok-admin", nil)
	var oobResp model.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &oobResp)
	if len(oobResp.Entries) != 0 || oobResp.IsPaginated || oobResp.Cursor != "" {
		t.Fatalf("expected empty response for oob cursor, got %+v", oobResp)
	}

	// 4. Accept-Language localized tags (zh vs en) + QA danger tag + context/translation/project matching
	recZH := doReqWithHeaders(t, srv, "GET", "/api/unified-search?term=pay+instantly", "tok-admin", map[string]string{
		"Accept-Language": "zh",
	})
	var respZH model.UnifiedSearchResponse
	_ = json.Unmarshal(recZH.Body.Bytes(), &respZH)
	if len(respZH.Entries) != 1 || respZH.Entries[0].Title != "checkout.pay_btn" {
		t.Fatalf("expected pay_btn hit via translation text, got %+v", respZH)
	}
	if respZH.Entries[0].Tags[2].Name != "已通过" || respZH.Entries[0].Tags[2].Tone != "success" {
		t.Fatalf("expected zh status tag 已通过/success, got %+v", respZH.Entries[0].Tags)
	}

	recEN := doReqWithHeaders(t, srv, "GET", "/api/unified-search?term=pay+instantly", "tok-admin", map[string]string{
		"Accept-Language": "en-US,en;q=0.9",
	})
	var respEN model.UnifiedSearchResponse
	_ = json.Unmarshal(recEN.Body.Bytes(), &respEN)
	if len(respEN.Entries) != 1 || respEN.Entries[0].Tags[2].Name != "Approved" || respEN.Entries[0].Tags[2].Tone != "success" {
		t.Fatalf("expected en status tag Approved/success, got %+v", respEN.Entries[0].Tags)
	}

	// Context match
	recCtx := doReq(t, srv, "GET", "/api/unified-search?term=PromoDrawer", "tok-admin", nil)
	var respCtx model.UnifiedSearchResponse
	_ = json.Unmarshal(recCtx.Body.Bytes(), &respCtx)
	if len(respCtx.Entries) != 1 || respCtx.Entries[0].Title != "checkout.coupon" {
		t.Fatalf("expected context match on checkout.coupon, got %+v", respCtx)
	}

	// QA error status tag check
	recQA := doReqWithHeaders(t, srv, "GET", "/api/unified-search?term=checkout.shipping", "tok-admin", map[string]string{
		"Accept-Language": "en",
	})
	var respQA model.UnifiedSearchResponse
	_ = json.Unmarshal(recQA.Body.Bytes(), &respQA)
	if len(respQA.Entries) != 1 || respQA.Entries[0].Tags[2].Tone != "danger" || respQA.Entries[0].Tags[2].Name != "QA Error" {
		t.Fatalf("expected danger QA Error tag, got %+v", respQA.Entries)
	}

	// 5. Permission & locale visibility scoping
	// Outsider has no project access -> 0 hits
	recOut := doReq(t, srv, "GET", "/api/unified-search?term=checkout", "tok-outsider", nil)
	if recOut.Code != http.StatusOK {
		t.Fatalf("outsider search failed: %d", recOut.Code)
	}
	var respOut model.UnifiedSearchResponse
	_ = json.Unmarshal(recOut.Body.Bytes(), &respOut)
	if len(respOut.Entries) != 0 {
		t.Fatalf("expected 0 entries for outsider, got %d", len(respOut.Entries))
	}

	// EN-only translator in Alpha:
	// - Sees 5 entries for "checkout" (NOT the 6th entry in Secret Vault!)
	recTr := doReq(t, srv, "GET", "/api/unified-search?term=checkout&limit=20", "tok-translator-en", nil)
	var respTr model.UnifiedSearchResponse
	_ = json.Unmarshal(recTr.Body.Bytes(), &respTr)
	if len(respTr.Entries) != 5 {
		t.Fatalf("expected 5 entries for alpha-only translator, got %d", len(respTr.Entries))
	}
	for _, e := range respTr.Entries {
		if e.Title == "checkout.secret_key" {
			t.Fatalf("secret project leaked to alpha translator")
		}
		if loc, _ := e.Open.Query["locale"].(string); loc != "en-US" {
			t.Fatalf("expected locale en-US for EN translator, got %q on %s", loc, e.Title)
		}
	}

	// - Cannot match unauthorized ja-JP translation text ("特設クーポン")!
	recTrJA := doReq(t, srv, "GET", "/api/unified-search?term=%E7%89%B9%E8%A8%AD%E3%82%AF%E3%83%BC%E3%83%9D%E3%83%B3", "tok-translator-en", nil)
	var respTrJA model.UnifiedSearchResponse
	_ = json.Unmarshal(recTrJA.Body.Bytes(), &respTrJA)
	if len(respTrJA.Entries) != 0 {
		t.Fatalf("unauthorized ja-JP translation leaked to en-US translator: %+v", respTrJA.Entries)
	}

	// - Admin CAN match ja-JP translation text and gets open.query.locale == "ja-JP"
	recAdmJA := doReq(t, srv, "GET", "/api/unified-search?term=%E7%89%B9%E8%A8%AD%E3%82%AF%E3%83%BC%E3%83%9D%E3%83%B3", "tok-admin", nil)
	var respAdmJA model.UnifiedSearchResponse
	_ = json.Unmarshal(recAdmJA.Body.Bytes(), &respAdmJA)
	if len(respAdmJA.Entries) != 1 || respAdmJA.Entries[0].Open.Query["locale"] != "ja-JP" {
		t.Fatalf("expected admin to hit ja-JP translation with locale=ja-JP, got %+v", respAdmJA.Entries)
	}
}
