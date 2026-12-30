package httpapi_test

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dootask/fieldservice/internal/auth"
	"github.com/dootask/fieldservice/internal/config"
	"github.com/dootask/fieldservice/internal/db"
	"github.com/dootask/fieldservice/internal/httpapi"
	"github.com/dootask/fieldservice/internal/service"
)

func setupTestServer(t *testing.T) *httpapi.Server {
	t.Helper()
	dir := t.TempDir()
	staticDir := filepath.Join(dir, "public")
	_ = os.MkdirAll(filepath.Join(staticDir, "assets"), 0o755)
	html := []byte(`<!doctype html><html><script src="/apps/fieldservice/assets/app-abc.js"></script></html>`)
	_ = os.WriteFile(filepath.Join(staticDir, "index.html"), html, 0o644)
	var gzBuf bytes.Buffer
	gzw := gzip.NewWriter(&gzBuf)
	_, _ = gzw.Write(html)
	_ = gzw.Close()
	_ = os.WriteFile(filepath.Join(staticDir, "index.html.gz"), gzBuf.Bytes(), 0o644)

	cfg := &config.Config{
		DataDir:         dir,
		DBPath:          filepath.Join(dir, "http.db"),
		AttachmentsDir:  filepath.Join(dir, "attachments"),
		ReportsDir:      filepath.Join(dir, "reports"),
		StaticDir:       staticDir,
		OrgName:         "HTTP Test Service",
		DefaultTimezone: "Asia/Shanghai",
		MaxUploadMB:     10,
		Version:         "0.1.0",
	}
	database, err := db.Open(cfg.DBPath)
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })

	svc, err := service.New(database, cfg)
	if err != nil {
		t.Fatalf("service.New: %v", err)
	}

	authenticator := auth.NewAuthenticator(cfg, func(_ context.Context, token string) (*auth.User, error) {
		switch token {
		case "admin-tok":
			return &auth.User{UserID: 101, Nickname: "张维", IsAdmin: true, IsSystemAdmin: true}, nil
		case "tech-tok":
			return &auth.User{UserID: 201, Nickname: "陈杰", IsAdmin: false}, nil
		case "outsider-tok":
			return &auth.User{UserID: 888, Nickname: "外部人员", IsAdmin: false}, nil
		default:
			return nil, nil
		}
	})
	return httpapi.NewServer(cfg, svc, authenticator)
}

func TestHTTPAuthFiltersReassignAndPDF(t *testing.T) {
	srv := setupTestServer(t)

	// 1. Health endpoint works without auth
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health expected 200, got %d", rec.Code)
	}

	// 2. Unauthenticated /api/service-orders returns 401
	req = httptest.NewRequest(http.MethodGet, "/api/service-orders", nil)
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rec.Code)
	}

	// 3. Explicit filter by customer=海棠商厦 returns FS-260429-018
	req = httptest.NewRequest(http.MethodGet, "/apps/fieldservice/api/service-orders?customer=%E6%B5%B7%E6%A3%A0%E5%95%86%E5%8E%A6", nil)
	req.Header.Set("Authorization", "Bearer admin-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("list orders expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "FS-260429-018") {
		t.Fatalf("expected FS-260429-018 in filtered response: %s", rec.Body.String())
	}

	// 4. Reassign without reason fails 422; with reason succeeds 200
	bodyNoReason := bytes.NewBufferString(`{"techId":205,"techName":"刘洋"}`)
	req = httptest.NewRequest(http.MethodPost, "/api/service-orders/ord-fs-018/assign", bodyNoReason)
	req.Header.Set("Authorization", "Bearer admin-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("reassign without reason expected 422, got %d", rec.Code)
	}

	bodyWithReason := bytes.NewBufferString(`{"techId":205,"techName":"刘洋","reassignReason":"原技师突发紧急抢修支援"}`)
	req = httptest.NewRequest(http.MethodPost, "/api/service-orders/ord-fs-018/assign", bodyWithReason)
	req.Header.Set("Authorization", "Bearer admin-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("reassign with reason expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// 5. Report PDF returns valid %PDF-1.4 bytes
	req = httptest.NewRequest(http.MethodGet, "/api/reports/rep-011-v1/pdf", nil)
	req.Header.Set("Authorization", "Bearer admin-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !bytes.HasPrefix(rec.Body.Bytes(), []byte("%PDF-1.4")) {
		t.Fatalf("expected valid PDF response, code=%d", rec.Code)
	}

	// 6. Outsider cannot access seed order detail -> 403
	req = httptest.NewRequest(http.MethodGet, "/api/service-orders/ord-fs-018", nil)
	req.Header.Set("Authorization", "Bearer outsider-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider, got %d", rec.Code)
	}

	// 7. SLA metrics endpoint
	req = httptest.NewRequest(http.MethodGet, "/api/sla-metrics", nil)
	req.Header.Set("Authorization", "Bearer admin-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("sla-metrics expected 200, got %d", rec.Code)
	}
	var sla map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &sla); err != nil || sla["totalEvaluated"] == nil {
		t.Fatalf("invalid sla metrics payload: %s", rec.Body.String())
	}

	// 8. Static gzip serving check
	req = httptest.NewRequest(http.MethodGet, "/apps/fieldservice/", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected gzip static response, code=%d ce=%s", rec.Code, rec.Header().Get("Content-Encoding"))
	}
}

func TestUnifiedSearchProtocol(t *testing.T) {
	srv := setupTestServer(t)

	// 1. Unauthenticated request returns 401
	req := httptest.NewRequest(http.MethodGet, "/api/unified-search?term=AHU", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated unified-search expected 401, got %d", rec.Code)
	}

	// 2. Empty term returns empty entries & isPaginated=false
	req = httptest.NewRequest(http.MethodGet, "/apps/fieldservice/api/unified-search?term=%20%20", nil)
	req.Header.Set("Authorization", "Bearer admin-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("empty term expected 200, got %d", rec.Code)
	}
	var emptyResp service.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("unmarshal empty response: %v", err)
	}
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != "" {
		t.Fatalf("expected empty response, got %+v", emptyResp)
	}

	// 3. Admin searches customer/site "海棠" (via fallback q param) -> hits work order and customer site
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?q=%E6%B5%B7%E6%A3%A0", nil)
	req.Header.Set("Authorization", "Bearer admin-tok")
	req.Header.Set("Accept-Language", "zh-CN")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("search 海棠 expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var zhResp service.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &zhResp); err != nil {
		t.Fatalf("unmarshal zh response: %v", err)
	}
	var foundOrder, foundSite bool
	for _, e := range zhResp.Entries {
		if strings.HasPrefix(e.ID, "order:") && strings.Contains(e.Title, "FS-260429-018") {
			foundOrder = true
			if e.Open == nil || e.Open.Key != "home" || e.Open.Query["order_id"] != "ord-fs-018" {
				t.Fatalf("invalid order open target: %+v", e.Open)
			}
		}
		if strings.HasPrefix(e.ID, "site:") && strings.Contains(e.Title, "海棠商厦") {
			foundSite = true
			if e.Open == nil || e.Open.Key != "home" || e.Open.Query["customer"] != "海棠商厦" {
				t.Fatalf("invalid site open target: %+v", e.Open)
			}
		}
	}
	if !foundOrder || !foundSite {
		t.Fatalf("expected both order and site hits for 海棠, got %+v", zhResp.Entries)
	}

	// 4. Material and Report entity hits + English Accept-Language tags + tone validation
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=BELT-B1450", nil)
	req.Header.Set("Authorization", "Bearer admin-tok")
	req.Header.Set("Accept-Language", "en-US,en;q=0.9")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("search material expected 200, got %d", rec.Code)
	}
	var matResp service.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &matResp)
	if len(matResp.Entries) == 0 || !strings.HasPrefix(matResp.Entries[0].ID, "material:") {
		t.Fatalf("expected material hit for BELT-B1450, got %+v", matResp.Entries)
	}
	if len(matResp.Entries[0].Tags) == 0 || matResp.Entries[0].Tags[0].Name != "Material" {
		t.Fatalf("expected English Material tag, got %+v", matResp.Entries[0].Tags)
	}
	if matResp.Entries[0].Open == nil || matResp.Entries[0].Open.Query["detail_tab"] != "materials" {
		t.Fatalf("expected detail_tab=materials in material open.query, got %+v", matResp.Entries[0].Open)
	}

	// Report hit check
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=UPS-A2", nil)
	req.Header.Set("Authorization", "Bearer admin-tok")
	req.Header.Set("Accept-Language", "en")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	var repResp service.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &repResp)
	foundReport := false
	for _, e := range repResp.Entries {
		if strings.HasPrefix(e.ID, "report:") && e.Open != nil && e.Open.Query["detail_tab"] == "reports" {
			foundReport = true
		}
	}
	if !foundReport {
		t.Fatalf("expected report hit for UPS-A2, got %+v", repResp.Entries)
	}

	// 5. Permission / visibility scope isolation
	// 5a. Outsider sees 0 entries
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=FS-", nil)
	req.Header.Set("Authorization", "Bearer outsider-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	var outsiderResp service.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &outsiderResp)
	if len(outsiderResp.Entries) != 0 {
		t.Fatalf("outsider must not see any seed orders, got %+v", outsiderResp.Entries)
	}

	// 5b. Technician (user 201 陈杰) sees assigned ord-fs-018 (海棠商厦), NOT ord-fs-015 (云帆物流中心)
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=%E6%B5%B7%E6%A3%A0", nil)
	req.Header.Set("Authorization", "Bearer tech-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	var techAllowed service.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &techAllowed)
	if len(techAllowed.Entries) == 0 {
		t.Fatalf("tech 201 expected hits for assigned order 海棠, got 0")
	}

	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=%E4%BA%91%E5%B8%86", nil)
	req.Header.Set("Authorization", "Bearer tech-tok")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	var techDenied service.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &techDenied)
	if len(techDenied.Entries) != 0 {
		t.Fatalf("tech 201 must not see unassigned 云帆物流 order, got %+v", techDenied.Entries)
	}

	// 6. Pagination with cursor + tag count/tone/OEM neutrality invariants across all results
	validTones := map[string]bool{"success": true, "danger": true, "warning": true, "info": true, "muted": true}
	seenIDs := map[string]bool{}
	cursor := ""
	pages := 0
	for {
		u := "/api/unified-search?term=FS-&limit=2"
		if cursor != "" {
			u += "&cursor=" + cursor
		}
		req = httptest.NewRequest(http.MethodGet, u, nil)
		req.Header.Set("Authorization", "Bearer admin-tok")
		rec = httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("paginated search expected 200, got %d", rec.Code)
		}
		if strings.Contains(strings.ToLower(rec.Body.String()), "dootask") {
			t.Fatalf("response must remain OEM-neutral, got: %s", rec.Body.String())
		}
		var page service.UnifiedSearchResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil {
			t.Fatalf("unmarshal page: %v", err)
		}
		pages++
		if len(page.Entries) > 2 {
			t.Fatalf("page exceeded limit=2: got %d", len(page.Entries))
		}
		for _, e := range page.Entries {
			if e.ID == "" || e.Title == "" || e.Activity == "" {
				t.Fatalf("missing required fields in entry: %+v", e)
			}
			if seenIDs[e.ID] {
				t.Fatalf("duplicate entry across pages: %s", e.ID)
			}
			seenIDs[e.ID] = true
			if len(e.Tags) > 3 {
				t.Fatalf("entry has >3 tags: %+v", e.Tags)
			}
			for _, tg := range e.Tags {
				if !validTones[tg.Tone] {
					t.Fatalf("invalid tag tone %q in %+v", tg.Tone, e)
				}
			}
			if e.Open == nil || e.Open.Key != "home" {
				t.Fatalf("invalid open field: %+v", e.Open)
			}
			for k, v := range e.Open.Query {
				switch v.(type) {
				case string, float64, bool:
				default:
					t.Fatalf("non-flat open.query value for %q: %T", k, v)
				}
			}
		}
		if !page.IsPaginated || page.Cursor == "" {
			break
		}
		cursor = page.Cursor
		if pages > 20 {
			t.Fatalf("pagination did not terminate")
		}
	}
	if pages < 2 || len(seenIDs) < 6 {
		t.Fatalf("expected multi-page FS- results (>=6 entries, >=2 pages), got pages=%d total=%d", pages, len(seenIDs))
	}
}
