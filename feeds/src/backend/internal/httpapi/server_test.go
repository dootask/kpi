package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/dootask/feeds/internal/auth"
	"github.com/dootask/feeds/internal/config"
	"github.com/dootask/feeds/internal/db"
	"github.com/dootask/feeds/internal/httpapi"
	"github.com/dootask/feeds/internal/model"
	"github.com/dootask/feeds/internal/seed"
	"github.com/dootask/feeds/internal/service"
)

func setupHTTPTest(t *testing.T) http.Handler {
	t.Helper()
	sqlDB, err := db.OpenPath(filepath.Join(t.TempDir(), "http_feeds.db"))
	if err != nil {
		t.Fatalf("OpenPath: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := seed.EnsureSeed(sqlDB, false); err != nil {
		t.Fatalf("EnsureSeed: %v", err)
	}
	cfg := &config.Config{
		Version:            "0.1.0",
		StaticDir:          t.TempDir(),
		DefaultPollMinutes: 30,
		RetentionDays:      90,
		MaxEntriesPerSrc:   2000,
	}
	svc := service.New(sqlDB, cfg, nil)
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok_admin":
			return &model.User{ID: 1, Nickname: "Admin", IsSystemAdmin: true, IsAdmin: true, DepartmentIDs: []int{1}}, nil
		case "tok_member":
			return &model.User{ID: 2, Nickname: "Member", IsSystemAdmin: false, IsAdmin: false, DepartmentIDs: []int{1}}, nil
		default:
			return nil, service.ErrForbidden
		}
	}
	authenticator := auth.NewAuthenticator(cfg, verifier)
	return httpapi.NewServer(cfg, authenticator, svc).Handler()
}

func TestHTTPAuthOpenAPIEndpointsAndPublicShare(t *testing.T) {
	h := setupHTTPTest(t)

	// 1. Unauthorized without Bearer token
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/me", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rec.Code)
	}

	// 2. OpenAPI core read endpoints
	for _, path := range []string{"/api/me", "/api/dashboard", "/api/entries/unread", "/api/sources/health", "/api/analytics"} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer tok_admin")
		r := httptest.NewRecorder()
		h.ServeHTTP(r, req)
		if r.Code != http.StatusOK {
			t.Fatalf("GET %s returned %d: %s", path, r.Code, r.Body.String())
		}
	}

	// 3. Rule preview (POST /api/rules/preview)
	body := bytes.NewBufferString(`{"channel_id":"ch_ai_cloud","keywords":["Kubernetes","WebAssembly"]}`)
	req := httptest.NewRequest(http.MethodPost, "/api/rules/preview", body)
	req.Header.Set("Authorization", "Bearer tok_member")
	r := httptest.NewRecorder()
	h.ServeHTTP(r, req)
	if r.Code != http.StatusOK {
		t.Fatalf("POST /api/rules/preview failed: %d %s", r.Code, r.Body.String())
	}
	var preview model.RulePreviewResult
	_ = json.Unmarshal(r.Body.Bytes(), &preview)
	if preview.MatchedCount < 2 {
		t.Fatalf("expected at least 2 matches in rule preview, got %+v", preview)
	}

	// 4. Draft digest (POST /api/digests/draft)
	draftReq := httptest.NewRequest(http.MethodPost, "/api/digests/draft", bytes.NewBufferString(`{"channel_id":"ch_ai_cloud","mode":"daily"}`))
	draftReq.Header.Set("Authorization", "Bearer tok_member")
	dr := httptest.NewRecorder()
	h.ServeHTTP(dr, draftReq)
	if dr.Code != http.StatusCreated {
		t.Fatalf("POST /api/digests/draft failed: %d %s", dr.Code, dr.Body.String())
	}

	// 5. Public curated share (seeded token) — returns ONLY approved public items, zero private source leakage
	pubReq := httptest.NewRequest(http.MethodGet, "/api/public/share/fdpub_demo_cloud_radar_2026", nil)
	pr := httptest.NewRecorder()
	h.ServeHTTP(pr, pubReq)
	if pr.Code != http.StatusOK {
		t.Fatalf("GET public share failed: %d %s", pr.Code, pr.Body.String())
	}
	var pub model.PublicSharePayload
	_ = json.Unmarshal(pr.Body.Bytes(), &pub)
	if len(pub.Items) < 3 {
		t.Fatalf("expected seeded public curated items, got %+v", pub)
	}

	// 6. Invalid public token returns neutral 404
	badPub := httptest.NewRecorder()
	h.ServeHTTP(badPub, httptest.NewRequest(http.MethodGet, "/api/public/share/invalid_token_xyz", nil))
	if badPub.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for invalid share token, got %d", badPub.Code)
	}

	// 7. Path traversal rejected on static handler
	trav := httptest.NewRecorder()
	h.ServeHTTP(trav, httptest.NewRequest(http.MethodGet, "/assets/../../etc/passwd", nil))
	if trav.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for path traversal, got %d", trav.Code)
	}
}

func TestHTTPUnifiedSearch(t *testing.T) {
	h := setupHTTPTest(t)

	// 1. Unauthorized without Bearer token
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/unified-search?term=Kubernetes", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rec.Code)
	}

	// 2. Empty term returns empty list & null cursor
	req := httptest.NewRequest(http.MethodGet, "/api/unified-search?term=", nil)
	req.Header.Set("Authorization", "Bearer tok_member")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("empty search failed: %d", rec.Code)
	}
	var emptyResp model.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("decode emptyResp: %v", err)
	}
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != nil {
		t.Fatalf("unexpected emptyResp: %+v", emptyResp)
	}

	// 3. Matches entries, sources, and channels with pagination & bilingual tags
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=Kubernetes&limit=2&cursor=0", nil)
	req.Header.Set("Authorization", "Bearer tok_member")
	req.Header.Set("Accept-Language", "zh")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("search Kubernetes failed: %d %s", rec.Code, rec.Body.String())
	}
	var page1 model.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &page1); err != nil {
		t.Fatalf("decode page1: %v", err)
	}
	if len(page1.Entries) != 2 || !page1.IsPaginated || page1.Cursor == nil || *page1.Cursor != "2" {
		t.Fatalf("expected page1 len=2 paginated cursor=2, got len=%d pag=%v cursor=%v", len(page1.Entries), page1.IsPaginated, page1.Cursor)
	}
	validTones := map[string]bool{"success": true, "danger": true, "warning": true, "info": true, "muted": true}
	for _, e := range page1.Entries {
		if e.ID == "" || e.Title == "" || e.Open == nil || e.Open.Key != "home" {
			t.Fatalf("invalid search entry: %+v", e)
		}
		if len(e.Tags) > 3 {
			t.Fatalf("too many tags: %+v", e.Tags)
		}
		for _, tg := range e.Tags {
			if !validTones[tg.Tone] {
				t.Fatalf("invalid tone %q", tg.Tone)
			}
		}
		for k, v := range e.Open.Query {
			switch v.(type) {
			case string, float64, bool:
			default:
				t.Fatalf("non-primitive open.query[%s]=%T", k, v)
			}
		}
	}

	// Next page with q= fallback and Accept-Language: en
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?q=Kubernetes&limit=10&cursor=2", nil)
	req.Header.Set("Authorization", "Bearer tok_member")
	req.Header.Set("Accept-Language", "en")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var page2 model.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &page2)
	if len(page2.Entries) < 1 || page2.IsPaginated || page2.Cursor != nil {
		t.Fatalf("unexpected page2: len=%d pag=%v cursor=%v", len(page2.Entries), page2.IsPaginated, page2.Cursor)
	}
	foundFeedSourceEN := false
	for _, e := range page2.Entries {
		for _, tg := range e.Tags {
			if tg.Name == "Feed Source" {
				foundFeedSourceEN = true
			}
		}
	}
	if !foundFeedSourceEN {
		t.Fatalf("expected English Feed Source tag on page2, got %+v", page2.Entries)
	}

	// 4. Author search works
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=Maya+Chen", nil)
	req.Header.Set("Authorization", "Bearer tok_member")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var authorResp model.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &authorResp)
	if len(authorResp.Entries) != 1 || authorResp.Entries[0].ID != "ent_vllm_kv" {
		t.Fatalf("expected ent_vllm_kv for author Maya Chen, got %+v", authorResp.Entries)
	}

	// 5. Private personal channel & entries isolation: visible to owner (user 1), hidden from member (user 2)
	reqOwner := httptest.NewRequest(http.MethodGet, "/api/unified-search?term=SQLite", nil)
	reqOwner.Header.Set("Authorization", "Bearer tok_admin")
	recOwner := httptest.NewRecorder()
	h.ServeHTTP(recOwner, reqOwner)
	var ownerResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recOwner.Body.Bytes(), &ownerResp)
	if len(ownerResp.Entries) == 0 {
		t.Fatalf("expected owner (user 1) to find private SQLite note")
	}

	reqOther := httptest.NewRequest(http.MethodGet, "/api/unified-search?term=SQLite", nil)
	reqOther.Header.Set("Authorization", "Bearer tok_member")
	recOther := httptest.NewRecorder()
	h.ServeHTTP(recOther, reqOther)
	var otherResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recOther.Body.Bytes(), &otherResp)
	if len(otherResp.Entries) != 0 {
		t.Fatalf("private personal entry leaked to non-owner user 2: %+v", otherResp.Entries)
	}
}
