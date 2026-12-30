package httpapi_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/dootask/newsletter/internal/auth"
	"github.com/dootask/newsletter/internal/config"
	"github.com/dootask/newsletter/internal/db"
	"github.com/dootask/newsletter/internal/httpapi"
	"github.com/dootask/newsletter/internal/model"
	"github.com/dootask/newsletter/internal/seed"
	"github.com/dootask/newsletter/internal/service"
)

func newUnifiedSearchTestEnv(t *testing.T) (*httptest.Server, *service.Service) {
	t.Helper()
	dir := t.TempDir()
	sqlDB, err := db.Open(dir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := seed.EnsureSeed(sqlDB, false); err != nil {
		t.Fatalf("seed: %v", err)
	}

	// Insert an archived mailing list to verify viewer vs operator visibility
	if _, err := sqlDB.Exec(
		`INSERT INTO lists (id, workspace_id, domain_id, code, title, description, status, created_at, updated_at, row_version)
		 VALUES ('list-archived','default','default','legacy-archive','青杉归档特刊','历史已归档专题列表','archived','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z',1)`,
	); err != nil {
		t.Fatalf("insert archived list: %v", err)
	}

	cfg := &config.Config{
		Port: "3000", DataDir: dir, StaticDir: dir, Timezone: "Asia/Shanghai",
		PublicBaseURL: "https://workspace.local/apps/newsletter", AppSecret: "search-test-secret", Version: "0.1.0",
	}
	svc := service.New(sqlDB, cfg)

	// Create a draft campaign with HTML tags in body authored by editor (101)
	editorUser := &model.User{ID: 101, Nickname: "沈知", WorkspaceID: "default", DomainID: "default", Roles: []string{"editor"}}
	if _, err := svc.CreateCampaignDraft(editorUser, "req-draft", service.CreateCampaignInput{
		Code:        "NL-2027-DRAFT",
		Title:       "青杉内部草案",
		Subject:     "内部草稿 <b>未发布</b>",
		PreviewText: "",
		HTML:        "<h2>内部秘密草案</h2><script>alert(1)</script><p>包含 <strong>HTML 富文本</strong> 与青杉设计细节。</p>",
		TextBody:    "纯文本回退内容",
	}); err != nil {
		t.Fatalf("create draft campaign: %v", err)
	}

	// Insert a draft campaign authored by viewer (104) directly to verify self-draft visibility
	if _, err := sqlDB.Exec(
		`INSERT INTO campaigns (
			id, workspace_id, domain_id, code, title, sender_identity_id, smtp_channel_id,
			segment_id, segment_version, current_version_no, frozen_version_no,
			schedule_at, timezone, rate_limit_per_min, tracking_enabled, tracking_disclosure,
			status, author_id, author_name, reviewer_id, reviewer_name, approved_by, approved_at,
			frozen_eligible_count, frozen_excluded_count, created_at, updated_at, row_version
		) VALUES (
			'camp-viewer-own-draft','default','default','NL-2027-OWN','访客个人草稿','sender-qingshan','smtp-local-mock',
			'seg-weekly-v1',1,1,0,'','Asia/Shanghai',60,0,'','draft',104,'林听',0,'',0,'',0,0,'2026-06-01T00:00:00Z','2026-06-01T00:00:00Z',1
		)`,
	); err != nil {
		t.Fatalf("insert viewer draft: %v", err)
	}
	if _, err := sqlDB.Exec(
		`INSERT INTO campaign_versions (
			id, workspace_id, domain_id, campaign_id, version_no, subject, preview_text,
			html, text_body, variable_schema_json, status, author_id, created_at, updated_at, row_version
		) VALUES (
			'campv-viewer-own-1','default','default','camp-viewer-own-draft',1,'访客草稿主题','个人草稿摘要','<p>个人草稿正文</p>','个人草稿正文','{}','draft',104,'2026-06-01T00:00:00Z','2026-06-01T00:00:00Z',1
		)`,
	); err != nil {
		t.Fatalf("insert viewer draft version: %v", err)
	}

	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok-admin":
			return &model.User{ID: 103, Nickname: "莫言", WorkspaceID: "default", DomainID: "default", IsAdmin: true, Roles: []string{"admin", "ops", "editor", "reviewer", "list_admin"}}, nil
		case "tok-editor":
			return &model.User{ID: 101, Nickname: "沈知", WorkspaceID: "default", DomainID: "default", Roles: []string{"editor"}}, nil
		case "tok-list-admin":
			return &model.User{ID: 102, Nickname: "江予", WorkspaceID: "default", DomainID: "default", Roles: []string{"reviewer", "list_admin"}}, nil
		case "tok-viewer":
			return &model.User{ID: 104, Nickname: "林听", WorkspaceID: "default", DomainID: "default", Roles: []string{"viewer"}}, nil
		case "tok-other-ws":
			return &model.User{ID: 201, Nickname: "异域成员", WorkspaceID: "ws-other", DomainID: "dom-other", IsAdmin: true, Roles: []string{"admin"}}, nil
		default:
			return nil, nil
		}
	}
	authenticator := auth.NewAuthenticator(cfg, sqlDB, verifier)
	srv := httpapi.NewServer(cfg, authenticator, svc)
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(ts.Close)
	return ts, svc
}

func doUnifiedSearch(t *testing.T, baseURL, path, token, acceptLang string, extraHeaders map[string]string) (*http.Response, []byte, model.UnifiedSearchResponse) {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, baseURL+path, nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if acceptLang != "" {
		req.Header.Set("Accept-Language", acceptLang)
	}
	for k, v := range extraHeaders {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("do request: %v", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var parsed model.UnifiedSearchResponse
	if resp.StatusCode == http.StatusOK {
		if err := json.Unmarshal(raw, &parsed); err != nil {
			t.Fatalf("unmarshal response %q: %v", string(raw), err)
		}
	}
	return resp, raw, parsed
}

func assertValidSearchContract(t *testing.T, entries []model.UnifiedSearchEntry) {
	t.Helper()
	allowedTones := map[string]bool{
		"success": true, "danger": true, "warning": true, "info": true, "muted": true,
	}
	for _, e := range entries {
		if e.ID == "" {
			t.Errorf("entry missing id: %+v", e)
		}
		if e.Title == "" {
			t.Errorf("entry %s missing title", e.ID)
		}
		if e.Icon != "" {
			t.Errorf("entry %s expected empty icon, got %q", e.ID, e.Icon)
		}
		if strings.Contains(e.Desc, "<") || strings.Contains(e.Desc, ">") {
			t.Errorf("entry %s desc contains raw HTML tags: %q", e.ID, e.Desc)
		}
		if len(e.Tags) > 3 {
			t.Errorf("entry %s has %d tags (>3)", e.ID, len(e.Tags))
		}
		for _, tg := range e.Tags {
			if !allowedTones[tg.Tone] {
				t.Errorf("entry %s has invalid tag tone %q", e.ID, tg.Tone)
			}
		}
		if e.Open == nil || e.Open.Key != "home" {
			t.Errorf("entry %s open.key must be 'home', got %+v", e.ID, e.Open)
		} else {
			for k, v := range e.Open.Query {
				switch v.(type) {
				case string, float64, int, bool:
					// valid flat primitive
				default:
					t.Errorf("entry %s open.query[%q] has non-flat type %T", e.ID, k, v)
				}
			}
		}
	}
}

func TestUnifiedSearch_AuthAndEmptyTermAndPrefix(t *testing.T) {
	ts, _ := newUnifiedSearchTestEnv(t)

	// 1. Missing token -> 401
	resp, _, _ := doUnifiedSearch(t, ts.URL, "/api/unified-search?term=青杉", "", "", nil)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", resp.StatusCode)
	}

	// 2. Invalid token -> 401
	resp, _, _ = doUnifiedSearch(t, ts.URL, "/api/unified-search?term=青杉", "bad-token", "", nil)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 with invalid token, got %d", resp.StatusCode)
	}

	// 3. Prefixed path without token -> 401
	resp, _, _ = doUnifiedSearch(t, ts.URL, "/apps/newsletter/api/unified-search?term=青杉", "", "", nil)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 on prefixed path without token, got %d", resp.StatusCode)
	}

	// 4. Empty term -> 200 with empty entries & isPaginated=false
	resp, raw, parsed := doUnifiedSearch(t, ts.URL, "/api/unified-search?term=%20%20", "tok-admin", "zh-CN", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on empty term, got %d", resp.StatusCode)
	}
	if len(parsed.Entries) != 0 || parsed.IsPaginated || parsed.Cursor != "" {
		t.Fatalf("expected empty unpaginated response, got %s", string(raw))
	}

	// 5. Fallback `q` param and `/apps/newsletter/api/unified-search` prefix both work
	resp, _, parsed = doUnifiedSearch(t, ts.URL, "/apps/newsletter/api/unified-search?q="+url.QueryEscape("春季品牌观察"), "tok-admin", "zh-CN", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on prefixed path with q fallback, got %d", resp.StatusCode)
	}
	if len(parsed.Entries) == 0 || parsed.Entries[0].ID != "campaign:camp-nl-2027-001" {
		t.Fatalf("expected campaign hit via q fallback + prefix, got %+v", parsed.Entries)
	}
}

func TestUnifiedSearch_CrossEntityHitsAndHTMLStrippingAndI18n(t *testing.T) {
	ts, _ := newUnifiedSearchTestEnv(t)

	// Search "青杉" as admin -> hits campaigns, lists, segments, templates
	resp, raw, parsed := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("青杉")+"&limit=50", "tok-admin", "zh-CN", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}
	assertValidSearchContract(t, parsed.Entries)

	kinds := map[string]bool{}
	for _, e := range parsed.Entries {
		prefix := strings.SplitN(e.ID, ":", 2)[0]
		kinds[prefix] = true
		if e.ID == "campaign:camp-nl-2027-001" {
			if e.Open.Query["tab"] != "campaigns" || e.Open.Query["campaign_id"] != "camp-nl-2027-001" {
				t.Errorf("unexpected campaign open.query: %+v", e.Open.Query)
			}
		}
		if e.ID == "list:list-weekly" {
			if e.Open.Query["tab"] != "subscribers" || e.Open.Query["list"] != "qingshan-weekly" {
				t.Errorf("unexpected list open.query: %+v", e.Open.Query)
			}
		}
		if e.ID == "segment:seg-weekly-v1" {
			if e.Open.Query["tab"] != "subscribers" || e.Open.Query["segment_id"] != "seg-weekly-v1" {
				t.Errorf("unexpected segment open.query: %+v", e.Open.Query)
			}
		}
		if e.ID == "template:tpl-weekly" {
			if e.Open.Query["tab"] != "campaigns" || e.Open.Query["template_id"] != "tpl-weekly" {
				t.Errorf("unexpected template open.query: %+v", e.Open.Query)
			}
		}
	}
	for _, want := range []string{"campaign", "list", "segment", "template"} {
		if !kinds[want] {
			t.Errorf("expected entity kind %q in search results, got kinds=%+v raw=%s", want, kinds, string(raw))
		}
	}

	// Verify HTML tags and <script> were stripped from draft campaign desc
	_, _, draftRes := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("内部秘密草案"), "tok-editor", "zh-CN", nil)
	if len(draftRes.Entries) != 1 {
		t.Fatalf("expected 1 draft hit, got %+v", draftRes.Entries)
	}
	assertValidSearchContract(t, draftRes.Entries)
	if strings.Contains(draftRes.Entries[0].Desc, "alert(1)") || strings.Contains(draftRes.Entries[0].Desc, "<b>") || strings.Contains(draftRes.Entries[0].Desc, "<strong>") {
		t.Fatalf("HTML/script leaked into desc: %q", draftRes.Entries[0].Desc)
	}

	// Verify Accept-Language: en-US produces English tags
	_, _, enRes := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("春季品牌观察"), "tok-admin", "en-US,en;q=0.9", nil)
	if len(enRes.Entries) == 0 {
		t.Fatalf("expected hit for en-US")
	}
	assertValidSearchContract(t, enRes.Entries)
	if enRes.Entries[0].Tags[0].Name != "Campaign" {
		t.Fatalf("expected English tag 'Campaign', got %+v", enRes.Entries[0].Tags)
	}

	// Verify zh-CN produces Chinese tags
	_, _, zhRes := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("春季品牌观察"), "tok-admin", "zh-CN,zh;q=0.9", nil)
	if len(zhRes.Entries) == 0 || zhRes.Entries[0].Tags[0].Name != "邮件活动" {
		t.Fatalf("expected Chinese tag '邮件活动', got %+v", zhRes.Entries)
	}
}

func TestUnifiedSearch_PaginationAndLimitClamping(t *testing.T) {
	ts, _ := newUnifiedSearchTestEnv(t)

	// Full results for "青杉"
	_, _, full := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("青杉")+"&limit=50", "tok-admin", "zh-CN", nil)
	if len(full.Entries) < 4 {
		t.Fatalf("expected at least 4 entries for pagination test, got %d", len(full.Entries))
	}

	// Paginate with limit=2 and walk all pages via cursor
	seen := make([]string, 0, len(full.Entries))
	cursor := ""
	pages := 0
	for {
		path := "/api/unified-search?term=" + url.QueryEscape("青杉") + "&limit=2"
		if cursor != "" {
			path += "&cursor=" + cursor
		}
		_, _, page := doUnifiedSearch(t, ts.URL, path, "tok-admin", "zh-CN", nil)
		assertValidSearchContract(t, page.Entries)
		pages++
		for _, e := range page.Entries {
			seen = append(seen, e.ID)
		}
		if !page.IsPaginated {
			if page.Cursor != "" {
				t.Fatalf("expected empty cursor on final page, got %q", page.Cursor)
			}
			break
		}
		if page.Cursor == "" || page.Cursor == cursor {
			t.Fatalf("expected advancing cursor, prev=%q cur=%q", cursor, page.Cursor)
		}
		cursor = page.Cursor
		if pages > 20 {
			t.Fatalf("pagination loop exceeded safety limit")
		}
	}
	if len(seen) != len(full.Entries) {
		t.Fatalf("paginated count %d != full count %d", len(seen), len(full.Entries))
	}
	for i := range seen {
		if seen[i] != full.Entries[i].ID {
			t.Fatalf("order mismatch at %d: %q != %q", i, seen[i], full.Entries[i].ID)
		}
	}

	// limit=0 clamps to 1
	_, _, clamped := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("青杉")+"&limit=0", "tok-admin", "zh-CN", nil)
	if len(clamped.Entries) != 1 || !clamped.IsPaginated || clamped.Cursor != "1" {
		t.Fatalf("expected limit=0 clamped to 1 with cursor='1', got len=%d paginated=%v cursor=%q", len(clamped.Entries), clamped.IsPaginated, clamped.Cursor)
	}

	// Out-of-range cursor returns empty unpaginated result
	_, _, oob := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("青杉")+"&cursor=999", "tok-admin", "zh-CN", nil)
	if len(oob.Entries) != 0 || oob.IsPaginated || oob.Cursor != "" {
		t.Fatalf("expected empty response for out-of-range cursor, got %+v", oob)
	}

	// Negative cursor defaults to 0
	_, _, neg := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("青杉")+"&cursor=-5&limit=2", "tok-admin", "zh-CN", nil)
	if len(neg.Entries) != 2 || neg.Entries[0].ID != full.Entries[0].ID {
		t.Fatalf("expected negative cursor to default to 0, got %+v", neg.Entries)
	}
}

func TestUnifiedSearch_RBACVisibilityAndPIIMasking(t *testing.T) {
	ts, _ := newUnifiedSearchTestEnv(t)

	// 1. Cross-workspace isolation: other workspace admin sees ZERO results
	_, _, otherWS := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("青杉"), "tok-other-ws", "zh-CN", nil)
	if len(otherWS.Entries) != 0 {
		t.Fatalf("other workspace must see 0 results, got %+v", otherWS.Entries)
	}

	// 2. Viewer role boundaries:
	// - Sees published/scheduled campaign and active list
	// - CANNOT see other author's draft campaign, archived list, segments, templates, or subscribers
	// - CAN see own draft campaign (authored by viewer 104)
	_, _, viewerRes := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("青杉")+"&limit=50", "tok-viewer", "zh-CN", nil)
	assertValidSearchContract(t, viewerRes.Entries)
	for _, e := range viewerRes.Entries {
		if e.ID == "list:list-archived" {
			t.Errorf("viewer must not see archived list")
		}
		if strings.HasPrefix(e.ID, "segment:") || strings.HasPrefix(e.ID, "template:") || strings.HasPrefix(e.ID, "subscriber:") {
			t.Errorf("viewer must not see %s", e.ID)
		}
		if strings.Contains(e.Title, "NL-2027-DRAFT") {
			t.Errorf("viewer must not see editor's draft campaign: %+v", e)
		}
	}
	// Verify viewer sees scheduled campaign
	foundScheduled := false
	for _, e := range viewerRes.Entries {
		if e.ID == "campaign:camp-nl-2027-001" {
			foundScheduled = true
		}
	}
	if !foundScheduled {
		t.Errorf("viewer should see scheduled campaign camp-nl-2027-001")
	}

	// Viewer sees their own draft
	_, _, viewerOwn := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("访客个人草稿"), "tok-viewer", "zh-CN", nil)
	if len(viewerOwn.Entries) != 1 || viewerOwn.Entries[0].ID != "campaign:camp-viewer-own-draft" {
		t.Fatalf("viewer should see own draft, got %+v", viewerOwn.Entries)
	}

	// 3. Subscriber PII RBAC & masking:
	// - Editor cannot search subscribers
	_, _, edSub := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("陈晨"), "tok-editor", "zh-CN", nil)
	if len(edSub.Entries) != 0 {
		t.Fatalf("editor must not receive subscriber PII hits, got %+v", edSub.Entries)
	}

	// - AI caller with admin token cannot search subscribers
	_, _, aiSub := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("陈晨"), "tok-admin", "zh-CN", map[string]string{
		"X-DooTask-AI-Caller": "true",
	})
	if len(aiSub.Entries) != 0 {
		t.Fatalf("AI caller must not receive subscriber PII hits, got %+v", aiSub.Entries)
	}

	// - Human list_admin / admin CAN search subscriber by name, and raw email is NEVER exposed
	_, rawAdminSub, adminSub := doUnifiedSearch(t, ts.URL, "/api/unified-search?term="+url.QueryEscape("陈晨"), "tok-list-admin", "zh-CN", nil)
	if len(adminSub.Entries) != 1 || adminSub.Entries[0].ID != "subscriber:sub-chenchen" {
		t.Fatalf("list_admin expected subscriber hit for 陈晨, got %+v", adminSub.Entries)
	}
	assertValidSearchContract(t, adminSub.Entries)
	if strings.Contains(string(rawAdminSub), "chenchen@qingshan.invalid") {
		t.Fatalf("raw subscriber email leaked in unified search response: %s", string(rawAdminSub))
	}
	if !strings.Contains(adminSub.Entries[0].Desc, "***") {
		t.Fatalf("expected masked email in subscriber desc, got %q", adminSub.Entries[0].Desc)
	}
	if adminSub.Entries[0].Open.Query["tab"] != "subscribers" || adminSub.Entries[0].Open.Query["subscriber_id"] != "sub-chenchen" {
		t.Fatalf("unexpected subscriber open.query: %+v", adminSub.Entries[0].Open.Query)
	}
}

func TestUnifiedSearch_MoreThan50Cap(t *testing.T) {
	ts, svc := newUnifiedSearchTestEnv(t)
	admin := &model.User{ID: 103, Nickname: "莫言", WorkspaceID: "default", DomainID: "default", IsAdmin: true, Roles: []string{"admin", "editor"}}
	for i := 0; i < 55; i++ {
		if _, err := svc.CreateCampaignDraft(admin, fmt.Sprintf("req-bulk-%d", i), service.CreateCampaignInput{
			Code:    fmt.Sprintf("BULK-%03d", i),
			Title:   fmt.Sprintf("BulkSearchTarget %03d", i),
			Subject: "Bulk subject",
			HTML:    "<p>Bulk body</p>",
			TextBody: "Bulk body",
		}); err != nil {
			t.Fatalf("create bulk campaign %d: %v", i, err)
		}
	}

	_, _, res := doUnifiedSearch(t, ts.URL, "/api/unified-search?term=BulkSearchTarget&limit=999", "tok-admin", "en", nil)
	if len(res.Entries) != 50 || !res.IsPaginated || res.Cursor != "50" {
		t.Fatalf("expected limit clamped to 50 with cursor='50', got len=%d paginated=%v cursor=%q", len(res.Entries), res.IsPaginated, res.Cursor)
	}
	assertValidSearchContract(t, res.Entries)
}
