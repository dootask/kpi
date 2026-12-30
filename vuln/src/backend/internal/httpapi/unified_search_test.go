package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/dootask/vuln/internal/auth"
	"github.com/dootask/vuln/internal/config"
	"github.com/dootask/vuln/internal/db"
	"github.com/dootask/vuln/internal/httpapi"
	"github.com/dootask/vuln/internal/model"
	"github.com/dootask/vuln/internal/seed"
	"github.com/dootask/vuln/internal/service"
)

func setupUnifiedSearchTest(t *testing.T) http.Handler {
	t.Helper()
	tmpDir := t.TempDir()
	cfg := &config.Config{
		Port:           "3000",
		DataDir:        tmpDir,
		StaticDir:      tmpDir,
		OrgName:        "云帆电商",
		Timezone:       "Asia/Shanghai",
		MaxUploadMB:    20,
		WorkspaceQuota: 200 * 1024 * 1024,
		SkipSeed:       false,
		Version:        "0.1.0-test",
		MaxImportBytes: 10 * 1024 * 1024,
		MaxImportRows:  10000,
	}
	sqlDB, err := db.Open(tmpDir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	if err := seed.EnsureSeed(sqlDB, false); err != nil {
		t.Fatalf("seed db: %v", err)
	}

	svc := service.New(sqlDB, cfg)
	svc.NowFn = func() time.Time { return time.Now().UTC() }

	adminUser := &model.User{
		ID: 1, Nickname: "Admin", IsSystemAdmin: true, IsAdmin: true,
		Role: "security_admin", Permissions: auth.PermissionsForRole("security_admin"),
	}
	omsOnlyUser := &model.User{
		ID: 2, Nickname: "OMS Fixer", Role: "fixer",
		ScopedSystems: []string{"sys-oms-01"},
		Permissions:   auth.PermissionsForRole("fixer"),
	}
	noScopeUser := &model.User{
		ID: 3, Nickname: "No Scope Viewer", Role: "viewer",
		ScopedSystems: []string{},
		Permissions:   auth.PermissionsForRole("viewer"),
	}

	tokens := map[string]*model.User{
		"tok-admin":   adminUser,
		"tok-oms":     omsOnlyUser,
		"tok-noscope": noScopeUser,
	}
	authenticator := auth.NewAuthenticator(cfg, func(_ context.Context, tok string) (*model.User, error) {
		if u, ok := tokens[tok]; ok {
			cp := *u
			return &cp, nil
		}
		return nil, nil
	}, svc.ResolveStaffRole)

	srv := httpapi.NewServer(cfg, authenticator, svc)
	return srv.Handler()
}

func doSearchReq(t *testing.T, handler http.Handler, path, token, acceptLang string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if acceptLang != "" {
		req.Header.Set("Accept-Language", acceptLang)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestUnifiedSearch_AuthRequired(t *testing.T) {
	handler := setupUnifiedSearchTest(t)
	rec := doSearchReq(t, handler, "/api/unified-search?term=VULN", "", "zh")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestUnifiedSearch_EmptyTerm(t *testing.T) {
	handler := setupUnifiedSearchTest(t)
	for _, target := range []string{"/api/unified-search", "/api/unified-search?term=", "/api/unified-search?term=%20%20%20"} {
		rec := doSearchReq(t, handler, target, "tok-admin", "zh")
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for empty term (%s), got %d", target, rec.Code)
		}
		var resp model.UnifiedSearchResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if len(resp.Entries) != 0 || resp.IsPaginated || resp.Cursor != "" {
			t.Fatalf("expected empty unpaginated response for %s, got %+v", target, resp)
		}
	}
}

func TestUnifiedSearch_MatchesAndCursorPaginationAndTags(t *testing.T) {
	handler := setupUnifiedSearchTest(t)
	allowedTones := []string{"success", "danger", "warning", "info", "muted"}

	// Case-insensitive match via fallback `q` parameter (matches all seeded VULN-* instances)
	rec1 := doSearchReq(t, handler, "/api/unified-search?q=vuln-&limit=2&cursor=0", "tok-admin", "zh")
	if rec1.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec1.Code, rec1.Body.String())
	}
	var page1 model.UnifiedSearchResponse
	if err := json.Unmarshal(rec1.Body.Bytes(), &page1); err != nil {
		t.Fatalf("decode page1: %v", err)
	}
	if len(page1.Entries) != 2 || !page1.IsPaginated || page1.Cursor != "2" {
		t.Fatalf("unexpected page1 pagination: count=%d isPaginated=%v cursor=%q", len(page1.Entries), page1.IsPaginated, page1.Cursor)
	}

	// Follow cursor through all pages and verify uniqueness, valid tags, tones, and open payload
	seen := map[string]bool{}
	cursor := ""
	total := 0
	for {
		url := "/api/unified-search?term=vuln-&limit=2"
		if cursor != "" {
			url += "&cursor=" + cursor
		}
		rec := doSearchReq(t, handler, url, "tok-admin", "zh")
		if rec.Code != http.StatusOK {
			t.Fatalf("page cursor=%q status=%d", cursor, rec.Code)
		}
		var page model.UnifiedSearchResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil {
			t.Fatalf("decode page: %v", err)
		}
		for _, e := range page.Entries {
			if seen[e.ID] {
				t.Fatalf("duplicate entry across pages: %s", e.ID)
			}
			seen[e.ID] = true
			total++
			if e.ID == "" || e.Title == "" {
				t.Fatalf("entry missing id/title: %+v", e)
			}
			if e.Open == nil || e.Open.Key != "home" || len(e.Open.Query) == 0 {
				t.Fatalf("entry invalid open payload: %+v", e.Open)
			}
			if len(e.Tags) == 0 || len(e.Tags) > 3 {
				t.Fatalf("entry tags must be 1..3, got %d: %+v", len(e.Tags), e.Tags)
			}
			for _, tag := range e.Tags {
				if !slices.Contains(allowedTones, tag.Tone) {
					t.Fatalf("illegal tag tone %q in %+v", tag.Tone, tag)
				}
			}
		}
		if !page.IsPaginated {
			if page.Cursor != "" {
				t.Fatalf("expected empty cursor on last page, got %q", page.Cursor)
			}
			break
		}
		cursor = page.Cursor
	}
	if total != 6 {
		t.Fatalf("expected 6 seeded vuln instances matched, got %d", total)
	}

	// Out-of-range cursor returns empty unpaginated response
	recBeyond := doSearchReq(t, handler, "/api/unified-search?term=vuln-&limit=5&cursor=999", "tok-admin", "zh")
	var beyond model.UnifiedSearchResponse
	_ = json.Unmarshal(recBeyond.Body.Bytes(), &beyond)
	if len(beyond.Entries) != 0 || beyond.IsPaginated || beyond.Cursor != "" {
		t.Fatalf("expected empty beyond-range response, got %+v", beyond)
	}

	// Case-insensitive CVE + component + advisory matching and Accept-Language English tags
	recEN := doSearchReq(t, handler, "/apps/vuln/api/unified-search?term=cve-2027-0001-demo&limit=10", "tok-admin", "en-US,en;q=0.9")
	if recEN.Code != http.StatusOK {
		t.Fatalf("expected 200 on /apps/vuln/api/unified-search, got %d", recEN.Code)
	}
	var enResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recEN.Body.Bytes(), &enResp)
	if len(enResp.Entries) < 2 {
		t.Fatalf("expected >=2 instances matching CVE-2027-0001-DEMO, got %d", len(enResp.Entries))
	}
	foundHighEN := false
	for _, e := range enResp.Entries {
		for _, tag := range e.Tags {
			if tag.Name == "High" && tag.Tone == "danger" {
				foundHighEN = true
			}
		}
	}
	if !foundHighEN {
		t.Fatalf("expected English severity tag 'High' for Accept-Language: en, got %+v", enResp.Entries[0].Tags)
	}
}

func TestUnifiedSearch_PermissionScopeIsolation(t *testing.T) {
	handler := setupUnifiedSearchTest(t)

	// User scoped only to OMS-01 should see OMS-01 instances/systems, NEVER PAY-02 or ERP-03
	recOMS := doSearchReq(t, handler, "/api/unified-search?term=vuln-&limit=50", "tok-oms", "zh")
	if recOMS.Code != http.StatusOK {
		t.Fatalf("expected 200 for OMS user, got %d", recOMS.Code)
	}
	var omsResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recOMS.Body.Bytes(), &omsResp)
	if len(omsResp.Entries) != 3 {
		t.Fatalf("expected 3 OMS-01 instances for OMS fixer, got %d", len(omsResp.Entries))
	}
	for _, e := range omsResp.Entries {
		if strings.Contains(e.Title, "PAY-") || strings.Contains(e.Title, "ERP-") {
			t.Fatalf("scope leak: OMS user received unauthorized entry %q", e.Title)
		}
	}

	// Searching directly for PAY-02 as OMS-only user must return 0 hits
	recPay := doSearchReq(t, handler, "/api/unified-search?term=PAY-02&limit=10", "tok-oms", "zh")
	var payResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recPay.Body.Bytes(), &payResp)
	if len(payResp.Entries) != 0 {
		t.Fatalf("expected 0 hits for unauthorized PAY-02 system, got %d", len(payResp.Entries))
	}

	// User with no scoped systems must receive 0 hits
	recNone := doSearchReq(t, handler, "/api/unified-search?term=VULN&limit=10", "tok-noscope", "zh")
	var noneResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recNone.Body.Bytes(), &noneResp)
	if len(noneResp.Entries) != 0 {
		t.Fatalf("expected 0 hits for unprivileged user, got %d", len(noneResp.Entries))
	}
}
