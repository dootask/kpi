package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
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

func newTestServer(t *testing.T) *httptest.Server {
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
	cfg := &config.Config{
		Port: "3000", DataDir: dir, StaticDir: dir, Timezone: "Asia/Shanghai",
		PublicBaseURL: "https://workspace.local/apps/newsletter", AppSecret: "http-test-secret", Version: "0.1.0",
	}
	svc := service.New(sqlDB, cfg)
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok-admin":
			return &model.User{ID: 103, Nickname: "莫言", WorkspaceID: "default", DomainID: "default", IsAdmin: true, Roles: []string{"admin", "ops", "editor", "reviewer", "list_admin"}}, nil
		case "tok-editor":
			return &model.User{ID: 101, Nickname: "沈知", WorkspaceID: "default", DomainID: "default", Roles: []string{"editor"}}, nil
		default:
			return nil, nil
		}
	}
	authenticator := auth.NewAuthenticator(cfg, sqlDB, verifier)
	srv := httpapi.NewServer(cfg, authenticator, svc)
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(ts.Close)
	return ts
}

func TestHTTP_PublicConfirmGetPreviewAndRFC8058PostNoAuth(t *testing.T) {
	ts := newTestServer(t)

	// 1. GET /public/confirm?token=...&format=json returns preview ONLY, does not activate!
	resp, err := http.Get(ts.URL + "/public/confirm?format=json&token=" + seed.DemoConfirmTokenWangKe)
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("GET confirm failed: status=%v err=%v", resp.StatusCode, err)
	}
	var prev map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&prev)
	resp.Body.Close()
	if prev["valid"] != true {
		t.Fatalf("expected valid=true preview, got %+v", prev)
	}

	// 2. RFC 8058 one-click POST /public/unsubscribe without Authorization or cookies!
	form := url.Values{}
	form.Set("List-Unsubscribe", "One-Click")
	req, _ := http.NewRequest(http.MethodPost, ts.URL+"/public/unsubscribe?token="+seed.DemoUnsubTokenLiMu, strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp2, err := http.DefaultClient.Do(req)
	if err != nil || resp2.StatusCode != http.StatusOK {
		t.Fatalf("RFC 8058 POST failed: status=%v err=%v", resp2.StatusCode, err)
	}
	var unsub map[string]any
	_ = json.NewDecoder(resp2.Body).Decode(&unsub)
	resp2.Body.Close()
	if unsub["unsubscribed"] != true {
		t.Fatalf("expected unsubscribed=true, got %+v", unsub)
	}
}

func TestHTTP_IdempotencyConflict409AndAICallerBlocked(t *testing.T) {
	ts := newTestServer(t)

	// 1. Idempotency-Key with same payload returns same response; different payload returns 409!
	body1 := `{"code":"NL-IDEM-1","title":"幂等测试","subject":"您好，{{name|朋友}}","html":"<p>A</p>","text":"A"}`
	req1, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/campaigns", bytes.NewBufferString(body1))
	req1.Header.Set("Authorization", "Bearer tok-editor")
	req1.Header.Set("Idempotency-Key", "idem-camp-001")
	r1, err := http.DefaultClient.Do(req1)
	if err != nil || r1.StatusCode != http.StatusCreated {
		t.Fatalf("first create failed: %v %v", r1.StatusCode, err)
	}
	r1.Body.Close()

	// Replay with different payload -> 409 Conflict
	body2 := `{"code":"NL-IDEM-2","title":"不同载荷","subject":"不同","html":"<p>B</p>","text":"B"}`
	req2, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/campaigns", bytes.NewBufferString(body2))
	req2.Header.Set("Authorization", "Bearer tok-editor")
	req2.Header.Set("Idempotency-Key", "idem-camp-001")
	r2, err := http.DefaultClient.Do(req2)
	if err != nil || r2.StatusCode != http.StatusConflict {
		t.Fatalf("expected 409 on different payload with same Idempotency-Key, got %d", r2.StatusCode)
	}
	r2.Body.Close()

	// 2. AI caller trying to call POST /api/campaigns/{id}/schedule MUST get 403!
	reqAI, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/campaigns/camp-nl-2027-001/schedule", bytes.NewBufferString(`{}`))
	reqAI.Header.Set("Authorization", "Bearer tok-admin")
	reqAI.Header.Set("X-DooTask-AI-Caller", "true")
	rAI, err := http.DefaultClient.Do(reqAI)
	if err != nil || rAI.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for AI calling schedule, got %d", rAI.StatusCode)
	}
	rAI.Body.Close()

	// 3. Path traversal MUST return 400
	rTrav, err := http.Get(ts.URL + "/apps/newsletter/%2e%2e/etc/passwd")
	if err != nil || rTrav.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 on path traversal, got %d", rTrav.StatusCode)
	}
	rTrav.Body.Close()
}
