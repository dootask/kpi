package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dootask/submittal/internal/auth"
	"github.com/dootask/submittal/internal/config"
	"github.com/dootask/submittal/internal/db"
	"github.com/dootask/submittal/internal/httpapi"
	"github.com/dootask/submittal/internal/service"
)

func setupTestServer(t *testing.T) *httpapi.Server {
	t.Helper()
	tmp := t.TempDir()
	cfg := &config.Config{
		Port:            "3000",
		DataDir:         tmp,
		DBPath:          filepath.Join(tmp, "submittal.db"),
		FilesDir:        filepath.Join(tmp, "files"),
		PackagesDir:     filepath.Join(tmp, "packages"),
		StaticDir:       tmp,
		OrgName:         "Test Control",
		DefaultTimezone: "Asia/Shanghai",
		MaxUploadMB:     10,
		Version:         "0.1.0",
	}
	database, err := db.Open(cfg.DBPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })

	svc, err := service.New(database, cfg)
	if err != nil {
		t.Fatalf("init svc: %v", err)
	}

	authenticator := auth.NewAuthenticator(cfg, func(_ context.Context, token string) (*auth.User, error) {
		switch token {
		case "valid-token":
			return &auth.User{UserID: 201, Nickname: "王工", IsAdmin: true}, nil
		case "member-token":
			return &auth.User{UserID: 305, Nickname: "李工", IsAdmin: false}, nil
		default:
			return nil, nil
		}
	})
	return httpapi.NewServer(cfg, svc, authenticator)
}

func TestHTTPAuthHealthFiltersIdempotencyAndShare(t *testing.T) {
	srv := setupTestServer(t)

	// 1. Health endpoint works unauthenticated
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 health, got %d", rec.Code)
	}

	// 2. Unauthenticated API call rejected with 401
	req = httptest.NewRequest(http.MethodGet, "/api/submittals", nil)
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without Bearer token, got %d", rec.Code)
	}

	// 3. Explicit filter query works with Bearer token
	req = httptest.NewRequest(http.MethodGet, "/api/submittals?project=TH-2026&discipline=architecture&revision=R2", nil)
	req.Header.Set("Authorization", "Bearer valid-token")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 list, got %d: %s", rec.Code, rec.Body.String())
	}
	var listResp service.ListResult
	if err := json.Unmarshal(rec.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("unmarshal list: %v", err)
	}
	if listResp.Total != 1 || listResp.Items[0].SubmittalNo != "SUB-TH-260501-022" {
		t.Fatalf("unexpected filtered result: %+v", listResp)
	}

	// 4. Idempotency-Key prevents duplicate submittal creation
	payload := `{"title":"电梯轿厢样板报审","projectCode":"TH-2026","projectName":"天河智谷二期","submittalType":"sample","discipline":"mep","drawingRef":"M-501 Rev.A","applicableZones":"A1 塔楼核心筒"}`
	req1 := httptest.NewRequest(http.MethodPost, "/api/submittals", bytes.NewBufferString(payload))
	req1.Header.Set("Authorization", "Bearer valid-token")
	req1.Header.Set("Idempotency-Key", "idem-create-001")
	rec1 := httptest.NewRecorder()
	srv.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec1.Code, rec1.Body.String())
	}

	req2 := httptest.NewRequest(http.MethodPost, "/api/submittals", bytes.NewBufferString(payload))
	req2.Header.Set("Authorization", "Bearer valid-token")
	req2.Header.Set("Idempotency-Key", "idem-create-001")
	rec2 := httptest.NewRecorder()
	srv.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusCreated || rec2.Header().Get("X-Idempotency-Replayed") != "true" {
		t.Fatalf("expected idempotency replay 201, got %d header=%s", rec2.Code, rec2.Header().Get("X-Idempotency-Replayed"))
	}

	// 5. Create share link and read public scoped view
	reqShare := httptest.NewRequest(http.MethodPost, "/api/submittals/1/share", bytes.NewBufferString(`{"recipientLabel":"外部监理单位","expiresHours":24}`))
	reqShare.Header.Set("Authorization", "Bearer valid-token")
	recShare := httptest.NewRecorder()
	srv.ServeHTTP(recShare, reqShare)
	if recShare.Code != http.StatusCreated {
		t.Fatalf("expected 201 share link, got %d: %s", recShare.Code, recShare.Body.String())
	}
	var link service.ShareLink
	_ = json.Unmarshal(recShare.Body.Bytes(), &link)

	reqPub := httptest.NewRequest(http.MethodGet, "/api/public/share/"+link.Token, nil)
	recPub := httptest.NewRecorder()
	srv.ServeHTTP(recPub, reqPub)
	if recPub.Code != http.StatusOK {
		t.Fatalf("expected 200 public share view, got %d: %s", recPub.Code, recPub.Body.String())
	}
}

func assertValidSearchResponse(t *testing.T, resp service.UnifiedSearchResponse) {
	t.Helper()
	allowedTones := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}
	for _, e := range resp.Entries {
		if strings.TrimSpace(e.ID) == "" {
			t.Fatalf("entry missing id: %+v", e)
		}
		if strings.TrimSpace(e.Title) == "" {
			t.Fatalf("entry missing title: %+v", e)
		}
		if len(e.Tags) > 3 {
			t.Fatalf("entry %s has %d tags (max 3): %+v", e.ID, len(e.Tags), e.Tags)
		}
		for _, tag := range e.Tags {
			if !allowedTones[tag.Tone] {
				t.Fatalf("entry %s has invalid tone %q in tag %+v", e.ID, tag.Tone, tag)
			}
			if strings.Contains(strings.ToLower(tag.Name), "dootask") {
				t.Fatalf("tag leaks brand name: %q", tag.Name)
			}
		}
		if strings.Contains(strings.ToLower(e.Title), "dootask") || strings.Contains(strings.ToLower(e.Desc), "dootask") {
			t.Fatalf("entry leaks brand name: %+v", e)
		}
		if e.Open == nil || e.Open.Key != "home" {
			t.Fatalf("entry %s has invalid open payload: %+v", e.ID, e.Open)
		}
		for k, v := range e.Open.Query {
			switch v.(type) {
			case string, float64, int, int64, bool:
			default:
				t.Fatalf("entry %s open.query[%q] has non-flat type %T", e.ID, k, v)
			}
		}
	}
}

func doUnifiedSearch(t *testing.T, srv *httpapi.Server, rawQuery, token, lang string) (*httptest.ResponseRecorder, service.UnifiedSearchResponse) {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/unified-search?"+rawQuery, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if lang != "" {
		req.Header.Set("Accept-Language", lang)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	var resp service.UnifiedSearchResponse
	if rec.Code == http.StatusOK {
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal unified-search response: %v body=%s", err, rec.Body.String())
		}
		assertValidSearchResponse(t, resp)
	}
	return rec, resp
}

func TestUnifiedSearchAuthVisibilityEntitiesPaginationAndI18n(t *testing.T) {
	srv := setupTestServer(t)

	// 1. Unauthenticated & invalid token blocked with 401
	rec, _ := doUnifiedSearch(t, srv, "term=2026", "", "zh")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rec.Code)
	}
	rec, _ = doUnifiedSearch(t, srv, "term=2026", "invalid-token", "zh")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 with invalid token, got %d", rec.Code)
	}

	// 2. Empty term returns empty array and no pagination
	rec, emptyResp := doUnifiedSearch(t, srv, "term=%20%20", "valid-token", "zh")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for empty term, got %d", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"entries":[]`) {
		t.Fatalf("expected JSON empty array entries:[], got %s", rec.Body.String())
	}
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != "" {
		t.Fatalf("unexpected empty response: %+v", emptyResp)
	}

	// 3. Core entity hits: submittal, revision, condition, distribution package, file, project
	// 3a. Submittal via term & q fallback + /apps/submittal prefix
	_, subResp := doUnifiedSearch(t, srv, "term="+url.QueryEscape("防火门"), "valid-token", "zh")
	foundSub := false
	for _, e := range subResp.Entries {
		if strings.HasPrefix(e.ID, "submittal:") && strings.Contains(e.Title, "SUB-TH-260501-022") {
			foundSub = true
			if e.Open.Query["submittal_id"] == nil {
				t.Fatalf("submittal entry missing submittal_id query: %+v", e.Open)
			}
		}
	}
	if !foundSub {
		t.Fatalf("expected submittal SUB-TH-260501-022 hit for 防火门, got %+v", subResp.Entries)
	}

	reqPrefix := httptest.NewRequest(http.MethodGet, "/apps/submittal/api/unified-search?q="+url.QueryEscape("SUB-TH-260501-022"), nil)
	reqPrefix.Header.Set("Authorization", "Bearer member-token")
	recPrefix := httptest.NewRecorder()
	srv.ServeHTTP(recPrefix, reqPrefix)
	if recPrefix.Code != http.StatusOK {
		t.Fatalf("expected 200 via /apps/submittal prefix and q fallback, got %d", recPrefix.Code)
	}
	var prefixResp service.UnifiedSearchResponse
	if err := json.Unmarshal(recPrefix.Body.Bytes(), &prefixResp); err != nil {
		t.Fatalf("unmarshal prefix resp: %v", err)
	}
	if len(prefixResp.Entries) == 0 {
		t.Fatalf("expected hit via q fallback")
	}

	// 3b. Historical revision hit (珍珠岩 only exists in R1 of SUB-TH-260501-022)
	_, revResp := doUnifiedSearch(t, srv, "term="+url.QueryEscape("珍珠岩"), "valid-token", "zh")
	foundRev := false
	for _, e := range revResp.Entries {
		if strings.HasPrefix(e.ID, "revision:") && e.Open.Query["tab"] == "revisions" && e.Open.Query["revision_id"] != nil {
			foundRev = true
		}
	}
	if !foundRev {
		t.Fatalf("expected historical revision hit for 珍珠岩, got %+v", revResp.Entries)
	}

	// 3c. Current revision unique precheck notes hit (水力计算)
	_, preRevResp := doUnifiedSearch(t, srv, "term="+url.QueryEscape("水力计算"), "valid-token", "zh")
	foundPreRev := false
	for _, e := range preRevResp.Entries {
		if strings.HasPrefix(e.ID, "revision:") && strings.Contains(e.Title, "SUB-TH-260502-025") {
			foundPreRev = true
		}
	}
	if !foundPreRev {
		t.Fatalf("expected revision precheck note hit for 水力计算, got %+v", preRevResp.Entries)
	}

	// 3d. Approval condition hit
	_, condResp := doUnifiedSearch(t, srv, "term="+url.QueryEscape("耐火检测报告"), "valid-token", "zh")
	foundCond := false
	for _, e := range condResp.Entries {
		if strings.HasPrefix(e.ID, "condition:") && e.Open.Query["tab"] == "conditions" {
			foundCond = true
		}
	}
	if !foundCond {
		t.Fatalf("expected condition hit for 耐火检测报告, got %+v", condResp.Entries)
	}

	// 3e. Controlled distribution package hit
	_, distResp := doUnifiedSearch(t, srv, "term="+url.QueryEscape("CONTROLLED ISSUE"), "valid-token", "en")
	foundDist := false
	for _, e := range distResp.Entries {
		if strings.HasPrefix(e.ID, "distribution:") && e.Open.Query["tab"] == "distribute" {
			foundDist = true
			if e.Tags[0].Name != "Package" {
				t.Fatalf("expected English tag 'Package', got %+v", e.Tags)
			}
		}
	}
	if !foundDist {
		t.Fatalf("expected distribution package hit for CONTROLLED ISSUE, got %+v", distResp.Entries)
	}

	// 3f. Document attachment hit
	_, fileResp := doUnifiedSearch(t, srv, "term="+url.QueryEscape("选型计算书"), "valid-token", "zh")
	foundFile := false
	for _, e := range fileResp.Entries {
		if strings.HasPrefix(e.ID, "file:") && e.Open.Query["tab"] == "conditions" {
			foundFile = true
		}
	}
	if !foundFile {
		t.Fatalf("expected file hit for 选型计算书, got %+v", fileResp.Entries)
	}

	// 3g. Project hit
	_, projResp := doUnifiedSearch(t, srv, "term="+url.QueryEscape("白云综合枢纽工程"), "valid-token", "zh")
	foundProj := false
	for _, e := range projResp.Entries {
		if strings.HasPrefix(e.ID, "project:BY-2026") && e.Open.Query["project"] == "白云综合枢纽工程" {
			foundProj = true
		}
	}
	if !foundProj {
		t.Fatalf("expected project hit for 白云综合枢纽工程, got %+v", projResp.Entries)
	}

	// 4. Visibility & isolation: external share link tokens/recipients must NEVER leak into unified search,
	//    and a share token cannot authenticate unified-search.
	reqShare := httptest.NewRequest(http.MethodPost, "/api/submittals/1/share", bytes.NewBufferString(`{"recipientLabel":"SecretExternalAuditorXYZ","expiresHours":24}`))
	reqShare.Header.Set("Authorization", "Bearer valid-token")
	recShare := httptest.NewRecorder()
	srv.ServeHTTP(recShare, reqShare)
	if recShare.Code != http.StatusCreated {
		t.Fatalf("create share failed: %d", recShare.Code)
	}
	var link service.ShareLink
	_ = json.Unmarshal(recShare.Body.Bytes(), &link)

	recShareAuth, _ := doUnifiedSearch(t, srv, "term=2026", link.Token, "zh")
	if recShareAuth.Code != http.StatusUnauthorized {
		t.Fatalf("expected share token rejected with 401 on unified-search, got %d", recShareAuth.Code)
	}
	_, leakTokResp := doUnifiedSearch(t, srv, "term="+url.QueryEscape(link.Token), "valid-token", "zh")
	if len(leakTokResp.Entries) != 0 {
		t.Fatalf("share token leaked into unified-search: %+v", leakTokResp.Entries)
	}
	_, leakLabelResp := doUnifiedSearch(t, srv, "term=SecretExternalAuditorXYZ", "valid-token", "zh")
	if len(leakLabelResp.Entries) != 0 {
		t.Fatalf("share recipientLabel leaked into unified-search: %+v", leakLabelResp.Entries)
	}

	// Non-admin member has same read scope as ListSubmittals
	_, memberResp := doUnifiedSearch(t, srv, "term=TH-2026&limit=50", "member-token", "zh")
	_, adminResp := doUnifiedSearch(t, srv, "term=TH-2026&limit=50", "valid-token", "zh")
	if len(memberResp.Entries) == 0 || len(memberResp.Entries) != len(adminResp.Entries) {
		t.Fatalf("expected member and admin to share workspace submittal read scope: member=%d admin=%d", len(memberResp.Entries), len(adminResp.Entries))
	}

	// 5. Cursor pagination and limit clamping
	seen := map[string]bool{}
	cursor := ""
	pages := 0
	for {
		q := "term=TH-2026&limit=2"
		if cursor != "" {
			q += "&cursor=" + cursor
		}
		_, pageResp := doUnifiedSearch(t, srv, q, "valid-token", "zh")
		pages++
		if len(pageResp.Entries) == 0 || len(pageResp.Entries) > 2 {
			t.Fatalf("unexpected page %d size %d", pages, len(pageResp.Entries))
		}
		for _, e := range pageResp.Entries {
			if seen[e.ID] {
				t.Fatalf("duplicate entry %s across cursor pages", e.ID)
			}
			seen[e.ID] = true
		}
		if !pageResp.IsPaginated {
			if pageResp.Cursor != "" {
				t.Fatalf("expected empty cursor on final page, got %q", pageResp.Cursor)
			}
			break
		}
		if pageResp.Cursor == "" || pages > 20 {
			t.Fatalf("invalid pagination cursor=%q pages=%d", pageResp.Cursor, pages)
		}
		cursor = pageResp.Cursor
	}
	if len(seen) != len(adminResp.Entries) || pages < 2 {
		t.Fatalf("pagination mismatch: seen=%d full=%d pages=%d", len(seen), len(adminResp.Entries), pages)
	}

	// Out-of-bounds cursor returns empty safely
	_, oobResp := doUnifiedSearch(t, srv, "term=TH-2026&cursor=9999", "valid-token", "zh")
	if len(oobResp.Entries) != 0 || oobResp.IsPaginated || oobResp.Cursor != "" {
		t.Fatalf("expected empty out-of-bounds response, got %+v", oobResp)
	}

	// Limit clamping: limit=0 -> 1, limit=999 -> <=50
	_, minLimResp := doUnifiedSearch(t, srv, "term=TH-2026&limit=0", "valid-token", "zh")
	if len(minLimResp.Entries) != 1 {
		t.Fatalf("expected limit=0 clamped to 1, got %d", len(minLimResp.Entries))
	}
}
