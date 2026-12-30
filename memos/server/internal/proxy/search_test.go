package proxy

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func setupSearchTestStack(t *testing.T, memosHandler http.HandlerFunc) (*httptest.Server, func()) {
	t.Helper()

	memosBackend := newMockMemosBackend()
	memosMux := http.NewServeMux()
	memosMux.Handle("/api/v1/instance/profile", memosBackend.handler())
	memosMux.Handle("/api/v1/auth/signin", memosBackend.handler())
	memosMux.Handle("/api/v1/users", memosBackend.handler())
	memosMux.Handle("/api/v1/users/", memosBackend.handler())
	memosMux.HandleFunc("/api/v1/memos", memosHandler)
	memosMux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(`<!doctype html><html><head><title>Memos</title></head><body><div id="root"></div></body></html>`))
	})
	memosSrv := httptest.NewServer(memosMux)

	dtMux := http.NewServeMux()
	dtMux.HandleFunc("/api/users/info", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.Header.Get("Authorization") {
		case "Bearer token-alice":
			_, _ = w.Write([]byte(`{"ret":1,"data":{"userid":1,"email":"alice@dt.local","nickname":"Alice","identity":["admin"]}}`))
		case "Bearer token-bob":
			_, _ = w.Write([]byte(`{"ret":1,"data":{"userid":2,"email":"bob@dt.local","nickname":"Bob","identity":[]}}`))
		default:
			_, _ = w.Write([]byte(`{"ret":0,"msg":"invalid"}`))
		}
	})
	dtSrv := httptest.NewServer(dtMux)

	cfg := Config{
		Port:           7070,
		MemosUpstream:  memosSrv.URL,
		DooTaskURL:     dtSrv.URL,
		AdminUserIDs:   []int{1},
		InternalSecret: "search-test-secret-1234",
		SSOEntryPath:   "/dootask-sso",
		PublicBase:     "/apps/memos",
		UsernamePrefix: "dootask-",
		RefreshTTL:     86400,
		RequestTimeout: 5000,
	}

	srv, err := NewServer(cfg, NewLogger("silent", nil))
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	if err := srv.Users().SeedAdmins(t.Context()); err != nil {
		t.Fatalf("SeedAdmins: %v", err)
	}
	proxySrv := httptest.NewServer(srv)
	return proxySrv, func() {
		proxySrv.Close()
		memosSrv.Close()
		dtSrv.Close()
	}
}

func TestUnifiedSearch_AuthEmptyAndScoping(t *testing.T) {
	var capturedAuth, capturedFilter, capturedPageSize, capturedPageToken string

	proxySrv, cleanup := setupSearchTestStack(t, func(w http.ResponseWriter, r *http.Request) {
		capturedAuth = r.Header.Get("Authorization")
		capturedFilter = r.URL.Query().Get("filter")
		capturedPageSize = r.URL.Query().Get("pageSize")
		capturedPageToken = r.URL.Query().Get("pageToken")

		w.Header().Set("Content-Type", "application/json")
		// Simulate upstream returning user's own private memo + workspace memo + a leaked private memo of another user (to test defense-in-depth).
		_ = json.NewEncoder(w).Encode(ListMemosResult{
			Memos: []Memo{
				{
					Name:       "memos/uid_alpha_1",
					State:      "NORMAL",
					Creator:    "users/dootask-2",
					UpdateTime: "2026-12-30T01:00:00Z",
					Content:    "# Sprint \"Notes\" 2026\nBody details for #dev #ops",
					Visibility: "PRIVATE",
					Tags:       []string{"dev", "ops", "extra"},
					Pinned:     true,
					Snippet:    "Sprint Notes 2026 Body details",
				},
				{
					Name:       "memos/uid_team_2",
					State:      "NORMAL",
					Creator:    "users/dootask-1",
					UpdateTime: "2026-12-29T12:00:00Z",
					Content:    "Team announcement for 2026",
					Visibility: "PROTECTED",
					Tags:       []string{"team"},
				},
				{
					Name:       "memos/uid_alice_secret",
					State:      "NORMAL",
					Creator:    "users/dootask-1",
					UpdateTime: "2026-12-29T10:00:00Z",
					Content:    "Alice top secret 2026",
					Visibility: "PRIVATE",
				},
			},
			NextPageToken: "next-tok-42",
		})
	})
	defer cleanup()

	// 1. Unauthenticated -> 401
	resp, err := http.Get(proxySrv.URL + "/api/unified-search?term=2026")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", resp.StatusCode)
	}

	// 2. Empty term -> 200 empty
	req, _ := http.NewRequest(http.MethodGet, proxySrv.URL+"/api/unified-search?term=", nil)
	req.Header.Set("Authorization", "Bearer token-bob")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	var empty UnifiedSearchResponse
	_ = json.NewDecoder(resp.Body).Decode(&empty)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || len(empty.Entries) != 0 || empty.IsPaginated || empty.Cursor != "" {
		t.Fatalf("unexpected empty response: status=%d %+v", resp.StatusCode, empty)
	}

	// 3. Valid search as Bob with quote escaping, limit clamping (>50 -> 50), cursor forwarding, Accept-Language=zh
	qURL := proxySrv.URL + "/api/unified-search?q=" + url.QueryEscape(`"2026"\test`) + "&limit=99&cursor=prev-tok"
	req, _ = http.NewRequest(http.MethodGet, qURL, nil)
	req.Header.Set("Authorization", "Bearer token-bob")
	req.Header.Set("Accept-Language", "zh-CN")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	var out UnifiedSearchResponse
	_ = json.NewDecoder(resp.Body).Decode(&out)
	resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}
	if !strings.HasPrefix(capturedAuth, "Bearer tok-dootask-2-") {
		t.Fatalf("expected Bob's Memos token, got %q", capturedAuth)
	}
	if capturedFilter != `content.contains("\"2026\"\\test")` {
		t.Fatalf("unexpected CEL filter: %q", capturedFilter)
	}
	if capturedPageSize != "50" || capturedPageToken != "prev-tok" {
		t.Fatalf("unexpected paging params: pageSize=%q pageToken=%q", capturedPageSize, capturedPageToken)
	}
	// Alice's PRIVATE memo must be filtered out by defense-in-depth, leaving 2 entries.
	if len(out.Entries) != 2 {
		t.Fatalf("expected 2 entries (excluding Alice private), got %d: %+v", len(out.Entries), out.Entries)
	}
	if !out.IsPaginated || out.Cursor != "next-tok-42" {
		t.Fatalf("expected paginated cursor next-tok-42, got isPaginated=%v cursor=%q", out.IsPaginated, out.Cursor)
	}

	validTones := map[string]bool{"success": true, "danger": true, "warning": true, "info": true, "muted": true}
	for _, e := range out.Entries {
		if e.ID == "uid_alice_secret" {
			t.Fatalf("leaked another user's private memo!")
		}
		if e.Open == nil || e.Open.Key != "home" || e.Open.Query["memo_id"] != e.ID {
			t.Fatalf("invalid open descriptor: %+v", e.Open)
		}
		if len(e.Tags) > 3 {
			t.Fatalf("too many tags: %d", len(e.Tags))
		}
		for _, tag := range e.Tags {
			if !validTones[tag.Tone] {
				t.Fatalf("invalid tone %q", tag.Tone)
			}
		}
	}
	if out.Entries[0].Title != `Sprint "Notes" 2026` {
		t.Fatalf("unexpected extracted title: %q", out.Entries[0].Title)
	}
	if out.Entries[0].Tags[0].Name != "置顶" {
		t.Fatalf("expected zh tag 置顶, got %+v", out.Entries[0].Tags)
	}

	// 4. English Accept-Language check
	reqEN, _ := http.NewRequest(http.MethodGet, proxySrv.URL+"/api/unified-search?term=2026&limit=5", nil)
	reqEN.Header.Set("Authorization", "Bearer token-bob")
	reqEN.Header.Set("Accept-Language", "en-US")
	respEN, err := http.DefaultClient.Do(reqEN)
	if err != nil {
		t.Fatal(err)
	}
	var outEN UnifiedSearchResponse
	_ = json.NewDecoder(respEN.Body).Decode(&outEN)
	respEN.Body.Close()
	if len(outEN.Entries) == 0 || outEN.Entries[0].Tags[0].Name != "Pinned" {
		t.Fatalf("expected en tag Pinned, got %+v", outEN.Entries)
	}
}

func TestMemoIDDeepLinkThroughSSO(t *testing.T) {
	proxySrv, cleanup := setupSearchTestStack(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"memos":[],"nextPageToken":""}`))
	})
	defer cleanup()

	// Step 1: Initial entry GET /?memo_id=abc_123 returns handshake page reading memo_id
	req, _ := http.NewRequest(http.MethodGet, proxySrv.URL+"/?memo_id=abc_123", nil)
	req.Header.Set("Accept", "text/html")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	hsBody, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if !strings.Contains(string(hsBody), "memo_id") {
		t.Fatalf("handshake HTML should forward memo_id")
	}

	// Step 2: POST /dootask-sso with memo_id stores it in ticket
	ssoReq, _ := http.NewRequest(http.MethodPost, proxySrv.URL+"/dootask-sso", bytes.NewBufferString(`{"theme":"dark","language":"zh","memo_id":"abc_123"}`))
	ssoReq.Header.Set("Authorization", "Bearer token-alice")
	ssoReq.Header.Set("Content-Type", "application/json")
	ssoResp, err := http.DefaultClient.Do(ssoReq)
	if err != nil {
		t.Fatal(err)
	}
	var ssoOut struct {
		Ticket string `json:"ticket"`
	}
	_ = json.NewDecoder(ssoResp.Body).Decode(&ssoOut)
	ssoResp.Body.Close()
	if ssoResp.StatusCode != http.StatusOK || ssoOut.Ticket == "" {
		t.Fatalf("sso failed: status=%d ticket=%q", ssoResp.StatusCode, ssoOut.Ticket)
	}

	// Step 3: Redeem ticket -> injected HTML replaces URL to .../memos/abc_123
	entryReq, _ := http.NewRequest(http.MethodGet, proxySrv.URL+"/?ticket="+url.QueryEscape(ssoOut.Ticket), nil)
	entryReq.Header.Set("Accept", "text/html")
	entryResp, err := http.DefaultClient.Do(entryReq)
	if err != nil {
		t.Fatal(err)
	}
	htmlBody, _ := io.ReadAll(entryResp.Body)
	entryResp.Body.Close()
	if !strings.Contains(string(htmlBody), `'/memos/'+"abc_123"`) {
		t.Fatalf("expected deep-link replaceState for abc_123, got: %s", string(htmlBody))
	}

	// Step 4: Malicious memo_id is sanitized out
	if got := sanitizeMemoID("../etc/passwd"); got != "" {
		t.Fatalf("expected empty for path traversal memo_id, got %q", got)
	}
	if got := sanitizeMemoID("abc<script>"); got != "" {
		t.Fatalf("expected empty for XSS memo_id, got %q", got)
	}
	badInjected := InjectIndexHTMLWithMemo(`<html><head></head><body></body></html>`, "tok", "exp", Prefs{}, "../evil")
	if strings.Contains(badInjected, "evil") || strings.Contains(badInjected, "/memos/") {
		t.Fatalf("malicious memo_id leaked into injected HTML: %s", badInjected)
	}
}
