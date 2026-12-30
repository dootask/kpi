package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/dootask/asset-hub/internal/model"
)

func (e *testEnv) doSearch(path, token, acceptLang string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if acceptLang != "" {
		req.Header.Set("Accept-Language", acceptLang)
	}
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	return rec
}

func TestUnifiedSearchAuthAndEmptyTerm(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	// Unauthenticated requests on both prefixes must return 401
	for _, p := range []string{
		"/api/unified-search?term=MacBook",
		"/apps/asset-hub/api/unified-search?term=MacBook",
	} {
		rec := env.doSearch(p, "", "zh")
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("GET %s without token expected 401, got %d (%s)", p, rec.Code, rec.Body.String())
		}
		recBad := env.doSearch(p, "dta_invalid_token", "zh")
		if recBad.Code != http.StatusUnauthorized {
			t.Fatalf("GET %s with invalid token expected 401, got %d (%s)", p, recBad.Code, recBad.Body.String())
		}
	}

	// Empty term (and whitespace-only term) must return empty list without pagination
	for _, p := range []string{
		"/api/unified-search",
		"/api/unified-search?term=",
		"/apps/asset-hub/api/unified-search?term=%20%20&q=%20",
	} {
		rec := env.doSearch(p, userToken, "zh")
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s expected 200, got %d (%s)", p, rec.Code, rec.Body.String())
		}
		var resp model.UnifiedSearchResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal response: %v", err)
		}
		if len(resp.Entries) != 0 || resp.IsPaginated || resp.Cursor != "" {
			t.Fatalf("expected empty response for %s, got %+v", p, resp)
		}
	}
}

func TestUnifiedSearchMatchingTagsI18nAndPagination(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	allowedTones := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}

	// 1. Case-insensitive match via both `term` and fallback `q`, on both route prefixes
	recZh := env.doSearch("/apps/asset-hub/api/unified-search?term=macbook", adminToken, "zh-CN")
	if recZh.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", recZh.Code, recZh.Body.String())
	}
	var respZh model.UnifiedSearchResponse
	if err := json.Unmarshal(recZh.Body.Bytes(), &respZh); err != nil {
		t.Fatalf("unmarshal zh: %v", err)
	}
	if len(respZh.Entries) < 2 {
		t.Fatalf("expected asset + approval hits for macbook, got %d (%+v)", len(respZh.Entries), respZh.Entries)
	}

	// Verify q fallback returns identical results
	recQ := env.doSearch("/api/unified-search?q=MACBOOK", adminToken, "zh")
	if recQ.Code != http.StatusOK {
		t.Fatalf("q fallback expected 200, got %d", recQ.Code)
	}
	var respQ model.UnifiedSearchResponse
	_ = json.Unmarshal(recQ.Body.Bytes(), &respQ)
	if len(respQ.Entries) != len(respZh.Entries) {
		t.Fatalf("q fallback mismatch: got %d vs %d", len(respQ.Entries), len(respZh.Entries))
	}

	// Verify Chinese tags, <= 3 tags, valid tones, flat open.query
	foundAsset := false
	for _, e := range respZh.Entries {
		if len(e.Tags) > 3 {
			t.Fatalf("entry %s has >3 tags: %+v", e.ID, e.Tags)
		}
		for _, tg := range e.Tags {
			if !allowedTones[tg.Tone] {
				t.Fatalf("entry %s has invalid tone %q", e.ID, tg.Tone)
			}
		}
		if e.Open == nil || e.Open.Key != "home" || len(e.Open.Query) == 0 {
			t.Fatalf("entry %s invalid open payload: %+v", e.ID, e.Open)
		}
		for k, v := range e.Open.Query {
			switch v.(type) {
			case string, float64, bool:
			default:
				t.Fatalf("entry %s open.query[%q] is not flat primitive: %T", e.ID, k, v)
			}
		}
		if e.ID == "asset:AST-001" {
			foundAsset = true
			if e.Open.Query["asset"] != "AST-001" {
				t.Fatalf("expected open.query.asset=AST-001, got %+v", e.Open.Query)
			}
			if len(e.Tags) < 2 || e.Tags[0].Name != "资产" || e.Tags[1].Name != "使用中" {
				t.Fatalf("expected zh tags [资产, 使用中], got %+v", e.Tags)
			}
		}
	}
	if !foundAsset {
		t.Fatalf("expected asset:AST-001 in results, got %+v", respZh.Entries)
	}

	// 2. English Accept-Language localization
	recEn := env.doSearch("/apps/asset-hub/api/unified-search?term=macbook", adminToken, "en-US,en;q=0.9")
	if recEn.Code != http.StatusOK {
		t.Fatalf("en search expected 200, got %d", recEn.Code)
	}
	var respEn model.UnifiedSearchResponse
	_ = json.Unmarshal(recEn.Body.Bytes(), &respEn)
	for _, e := range respEn.Entries {
		if e.ID == "asset:AST-001" {
			if len(e.Tags) < 2 || e.Tags[0].Name != "Asset" || e.Tags[1].Name != "In Use" {
				t.Fatalf("expected en tags [Asset, In Use], got %+v", e.Tags)
			}
		}
	}

	// 3. Consumable search & deep-link query
	recCons := env.doSearch("/apps/asset-hub/api/unified-search?term=135A", userToken, "zh")
	if recCons.Code != http.StatusOK {
		t.Fatalf("consumable search expected 200, got %d", recCons.Code)
	}
	var respCons model.UnifiedSearchResponse
	_ = json.Unmarshal(recCons.Body.Bytes(), &respCons)
	if len(respCons.Entries) != 1 || respCons.Entries[0].ID != "consumable:CON-001" {
		t.Fatalf("expected consumable:CON-001, got %+v", respCons.Entries)
	}
	if respCons.Entries[0].Open == nil || respCons.Entries[0].Open.Query["consumable"] != "CON-001" {
		t.Fatalf("expected open.query.consumable=CON-001, got %+v", respCons.Entries[0].Open)
	}

	// 4. Cursor pagination across all hits (term="上海" matches assets + consumables)
	seen := map[string]bool{}
	allIDs := []string{}
	cursor := ""
	pages := 0
	for {
		u := "/apps/asset-hub/api/unified-search?term=" + url.QueryEscape("上海") + "&limit=2"
		if cursor != "" {
			u += "&cursor=" + cursor
		}
		rec := env.doSearch(u, adminToken, "zh")
		if rec.Code != http.StatusOK {
			t.Fatalf("page %d expected 200, got %d", pages, rec.Code)
		}
		var pageResp model.UnifiedSearchResponse
		_ = json.Unmarshal(rec.Body.Bytes(), &pageResp)
		if len(pageResp.Entries) > 2 {
			t.Fatalf("page %d exceeded limit=2: got %d", pages, len(pageResp.Entries))
		}
		for _, e := range pageResp.Entries {
			if seen[e.ID] {
				t.Fatalf("duplicate entry across cursor pages: %s", e.ID)
			}
			seen[e.ID] = true
			allIDs = append(allIDs, e.ID)
		}
		pages++
		if !pageResp.IsPaginated {
			if pageResp.Cursor != "" {
				t.Fatalf("expected empty cursor on final page, got %q", pageResp.Cursor)
			}
			break
		}
		if pageResp.Cursor == "" {
			t.Fatalf("expected non-empty cursor when isPaginated=true")
		}
		cursor = pageResp.Cursor
		if pages > 10 {
			t.Fatalf("pagination loop did not terminate")
		}
	}
	if pages < 2 || len(allIDs) < 4 {
		t.Fatalf("expected >=2 pages and >=4 unique hits for 上海, got pages=%d total=%d ids=%v", pages, len(allIDs), allIDs)
	}

	// Out-of-range cursor returns empty non-paginated page
	recOOB := env.doSearch("/api/unified-search?term="+url.QueryEscape("上海")+"&limit=2&cursor=999", adminToken, "zh")
	var oobResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recOOB.Body.Bytes(), &oobResp)
	if len(oobResp.Entries) != 0 || oobResp.IsPaginated || oobResp.Cursor != "" {
		t.Fatalf("expected empty out-of-range page, got %+v", oobResp)
	}
}

func TestUnifiedSearchPermissionVisibilityAndSoftDelete(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	// Create a private approval submitted by Employee (user 3), assigned to Approver (user 2), CC to no one
	uniqueKey := "ZEPHYR-SECRET-991"
	apvRec := env.doJSON(http.MethodPost, "/api/approvals", userToken, map[string]any{
		"assetId":   "AST-001",
		"type":      "borrow",
		"title":     "Borrow request " + uniqueKey,
		"reason":    "Field test",
		"applicant": map[string]any{"id": "3", "name": "Employee"},
		"approver":  map[string]any{"id": "2", "name": "Approver"},
	})
	if apvRec.Code != http.StatusCreated {
		t.Fatalf("create approval expected 201, got %d: %s", apvRec.Code, apvRec.Body.String())
	}

	// Admin (1), Applicant (3), Approver (2) MUST see the approval; Other user (4) MUST NOT see it
	for _, tc := range []struct {
		name      string
		token     string
		wantFound bool
	}{
		{"admin", adminToken, true},
		{"applicant", userToken, true},
		{"approver", approverToken, true},
		{"unrelated-other", otherToken, false},
	} {
		rec := env.doSearch("/apps/asset-hub/api/unified-search?term="+uniqueKey, tc.token, "zh")
		if rec.Code != http.StatusOK {
			t.Fatalf("[%s] expected 200, got %d", tc.name, rec.Code)
		}
		var resp model.UnifiedSearchResponse
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		found := false
		for _, e := range resp.Entries {
			if strings.HasPrefix(e.ID, "approval:") && strings.Contains(e.Title, uniqueKey) {
				found = true
			}
		}
		if found != tc.wantFound {
			t.Fatalf("[%s] visibility mismatch: found=%v want=%v entries=%+v", tc.name, found, tc.wantFound, resp.Entries)
		}
	}

	// Create an asset, verify searchable by note/spec, then soft-delete and verify excluded from search
	assetKey := "TITANIUM-SN-7742"
	createAsset := env.doJSON(http.MethodPost, "/api/assets", adminToken, map[string]any{
		"name":         "Test Oscilloscope",
		"specModel":    assetKey,
		"category":     "Other",
		"status":       "idle",
		"companyCode":  "HITOSEA",
		"owner":        "Lab Team",
		"location":     "Shenzhen",
		"purchaseDate": "2026-03-01",
		"note":         "Calibration verified",
	})
	if createAsset.Code != http.StatusCreated {
		t.Fatalf("create asset expected 201, got %d: %s", createAsset.Code, createAsset.Body.String())
	}
	var created struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(createAsset.Body.Bytes(), &created)

	// Search by lowercase specModel
	hitRec := env.doSearch("/api/unified-search?term="+strings.ToLower(assetKey), otherToken, "en")
	var hitResp model.UnifiedSearchResponse
	_ = json.Unmarshal(hitRec.Body.Bytes(), &hitResp)
	if len(hitResp.Entries) != 1 || hitResp.Entries[0].ID != "asset:"+created.Data.ID {
		t.Fatalf("expected asset hit before delete, got %+v", hitResp.Entries)
	}

	// Soft-delete asset -> must no longer appear in unified search even for admin
	delRec := env.doJSON(http.MethodDelete, "/api/assets/"+created.Data.ID, adminToken, map[string]any{
		"reason": "retired from test",
	})
	if delRec.Code != http.StatusOK {
		t.Fatalf("soft-delete expected 200, got %d", delRec.Code)
	}
	afterDel := env.doSearch("/api/unified-search?term="+assetKey, adminToken, "en")
	var afterResp model.UnifiedSearchResponse
	_ = json.Unmarshal(afterDel.Body.Bytes(), &afterResp)
	if len(afterResp.Entries) != 0 {
		t.Fatalf("soft-deleted asset must not appear in unified search, got %+v", afterResp.Entries)
	}
}

func TestStaticConsumableDeepLinkRedirect(t *testing.T) {
	env := newTestEnv(t, true)
	defer env.cleanup()

	req := httptest.NewRequest(http.MethodGet, "/apps/asset-hub/zh?consumable=CON-001&theme=light", nil)
	rec := httptest.NewRecorder()
	env.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusTemporaryRedirect || rec.Header().Get("Location") != "/apps/asset-hub/zh/consumables/CON-001?theme=light" {
		t.Fatalf("consumable deep-link redirect failed: code=%d loc=%q", rec.Code, rec.Header().Get("Location"))
	}
}
