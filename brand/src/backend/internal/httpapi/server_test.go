package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/dootask/brand/internal/auth"
	"github.com/dootask/brand/internal/config"
	"github.com/dootask/brand/internal/db"
	"github.com/dootask/brand/internal/httpapi"
	"github.com/dootask/brand/internal/model"
	"github.com/dootask/brand/internal/seed"
	"github.com/dootask/brand/internal/service"
)

func newTestServer(t *testing.T) (*httpapi.Server, *service.Service) {
	t.Helper()
	dir := t.TempDir()
	sqlDB, err := db.Open(dir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := seed.EnsureSeed(sqlDB, dir, false); err != nil {
		t.Fatalf("seed db: %v", err)
	}
	cfg := &config.Config{
		DataDir:        dir,
		StaticDir:      dir,
		MaxUploadBytes: 20 * 1024 * 1024,
		WorkspaceQuota: 2048 * 1024 * 1024,
		MaxPixels:      25_000_000,
		MaxDimension:   10000,
		Version:        "0.1.0",
	}
	svc := service.New(sqlDB, cfg)
	svc.SetNowFunc(func() time.Time {
		return time.Date(2027, 3, 20, 9, 0, 0, 0, time.UTC)
	})
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok-admin":
			return &model.User{ID: 9002, Nickname: "沈清", WorkspaceID: "default", DomainID: "default", IsSystemAdmin: true, IsAdmin: true}, nil
		case "tok-viewer":
			return &model.User{ID: 9099, Nickname: "只读成员", WorkspaceID: "default", DomainID: "default", Roles: []string{"viewer"}}, nil
		case "tok-other-ws":
			return &model.User{ID: 9100, Nickname: "隔离租户", WorkspaceID: "other_ws", DomainID: "other_dom", Roles: []string{"viewer"}}, nil
		default:
			return nil, http.ErrNoCookie
		}
	}
	authenticator := auth.NewAuthenticator(cfg, sqlDB, verifier)
	return httpapi.NewServer(cfg, authenticator, svc), svc
}

func TestHTTP_AuthHeadersDownloadAttachmentAndCSV(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.Handler()

	// 1. Unauthenticated API request must return 401 (never trust x-user-id)
	req := httptest.NewRequest(http.MethodGet, "/api/assets", nil)
	req.Header.Set("x-user-id", "9002")
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without Bearer token, got %d", rr.Code)
	}

	// 2. Authenticated GET /api/assets returns seeded assets
	req = httptest.NewRequest(http.MethodGet, "/api/assets", nil)
	req.Header.Set("Authorization", "Bearer tok-admin")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200 for /api/assets, got %d: %s", rr.Code, rr.Body.String())
	}
	var listResp struct {
		Items []model.BrandAsset `json:"items"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &listResp); err != nil || len(listResp.Items) < 5 {
		t.Fatalf("expected >= 5 seeded assets, got %d err=%v", len(listResp.Items), err)
	}

	// 3. File download MUST enforce Content-Disposition: attachment and X-Content-Type-Options: nosniff
	req = httptest.NewRequest(http.MethodGet, "/api/files/fil_logo_v2/download", nil)
	req.Header.Set("Authorization", "Bearer tok-admin")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("file download failed: %d", rr.Code)
	}
	if !strings.HasPrefix(rr.Header().Get("Content-Disposition"), "attachment;") {
		t.Fatalf("missing attachment Content-Disposition: %q", rr.Header().Get("Content-Disposition"))
	}
	if rr.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}

	// 4. Public brand portal GET + POST download enforce attachment + nosniff
	req = httptest.NewRequest(http.MethodGet, "/public/brand/"+seed.DemoShareToken+"?format=json", nil)
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("public portal GET failed: %d %s", rr.Code, rr.Body.String())
	}

	dlBody := `{"asset_version_id":"asv_logo_v2","request_key":"rk-http-1","purpose":"partner_distribution"}`
	req = httptest.NewRequest(http.MethodPost, "/public/brand/"+seed.DemoShareToken+"/download", bytes.NewBufferString(dlBody))
	req.Header.Set("Content-Type", "application/json")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("public portal download failed: %d %s", rr.Code, rr.Body.String())
	}
	if !strings.HasPrefix(rr.Header().Get("Content-Disposition"), "attachment;") || rr.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("public download missing security headers: cd=%q nosniff=%q", rr.Header().Get("Content-Disposition"), rr.Header().Get("X-Content-Type-Options"))
	}

	// 5. Viewer cannot publish shares or create presets (BR-06 role boundary)
	req = httptest.NewRequest(http.MethodPost, "/api/collections/col_spring_001/shares", bytes.NewBufferString(`{"title":"unauthorized"}`))
	req.Header.Set("Authorization", "Bearer tok-viewer")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for viewer creating share, got %d", rr.Code)
	}

	// 6. CSV import preview & commit + Idempotency conflict check
	csvPayload := map[string]string{
		"file_name":   "spring-assets.csv",
		"csv_content": "code,title,type,brand_code,series,tags\nBR-BAG-01,帆布托特包主图,photo,HEGUANG,春季周边,托特包|春季\n",
	}
	b, _ := json.Marshal(csvPayload)
	req = httptest.NewRequest(http.MethodPost, "/api/imports/preview", bytes.NewReader(b))
	req.Header.Set("Authorization", "Bearer tok-admin")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("csv preview failed: %d %s", rr.Code, rr.Body.String())
	}
	var imp model.ImportRun
	_ = json.Unmarshal(rr.Body.Bytes(), &imp)
	if imp.ValidRows != 1 || imp.ErrorRows != 0 {
		t.Fatalf("expected 1 valid row, got %+v", imp)
	}

	req = httptest.NewRequest(http.MethodPost, "/api/imports/"+imp.ID+"/commit", nil)
	req.Header.Set("Authorization", "Bearer tok-admin")
	req.Header.Set("Idempotency-Key", "idem-csv-1")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("csv commit failed: %d %s", rr.Code, rr.Body.String())
	}

	// Idempotency same key + different payload -> 409
	req1 := httptest.NewRequest(http.MethodPost, "/api/brands", bytes.NewBufferString(`{"code":"SUB1","title":"子品牌1"}`))
	req1.Header.Set("Authorization", "Bearer tok-admin")
	req1.Header.Set("Idempotency-Key", "idem-brd-1")
	rr1 := httptest.NewRecorder()
	h.ServeHTTP(rr1, req1)
	if rr1.Code != http.StatusCreated {
		t.Fatalf("create brand 1 failed: %d", rr1.Code)
	}

	req2 := httptest.NewRequest(http.MethodPost, "/api/brands", bytes.NewBufferString(`{"code":"SUB2","title":"不同载荷"}`))
	req2.Header.Set("Authorization", "Bearer tok-admin")
	req2.Header.Set("Idempotency-Key", "idem-brd-1")
	rr2 := httptest.NewRecorder()
	h.ServeHTTP(rr2, req2)
	if rr2.Code != http.StatusConflict {
		t.Fatalf("expected 409 for idempotency conflict, got %d", rr2.Code)
	}
}

func TestHTTP_UnifiedSearch(t *testing.T) {
	srv, _ := newTestServer(t)
	h := srv.Handler()

	// 1. Requires Bearer auth
	req := httptest.NewRequest(http.MethodGet, "/api/unified-search?term=Logo", nil)
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d", rr.Code)
	}

	// 2. Empty term returns empty list & null cursor
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=", nil)
	req.Header.Set("Authorization", "Bearer tok-viewer")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("empty search failed: %d %s", rr.Code, rr.Body.String())
	}
	var emptyResp model.UnifiedSearchResponse
	if err := json.Unmarshal(rr.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("decode empty search: %v", err)
	}
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != nil {
		t.Fatalf("unexpected empty search response: %+v", emptyResp)
	}

	// 3. Broad query matches assets, guidelines, collections, licenses + pagination works
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=2027&limit=2&cursor=0", nil)
	req.Header.Set("Authorization", "Bearer tok-viewer")
	req.Header.Set("Accept-Language", "zh-CN")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("search 2027 failed: %d %s", rr.Code, rr.Body.String())
	}
	var page1 model.UnifiedSearchResponse
	if err := json.Unmarshal(rr.Body.Bytes(), &page1); err != nil {
		t.Fatalf("decode page1: %v", err)
	}
	if len(page1.Entries) != 2 || !page1.IsPaginated || page1.Cursor == nil || *page1.Cursor != "2" {
		t.Fatalf("expected paginated page1 len=2 cursor=2, got len=%d pag=%v cursor=%v", len(page1.Entries), page1.IsPaginated, page1.Cursor)
	}
	validTones := map[string]bool{"success": true, "danger": true, "warning": true, "info": true, "muted": true}
	for _, e := range page1.Entries {
		if e.ID == "" || e.Title == "" || e.Open == nil || e.Open.Key != "home" {
			t.Fatalf("invalid search entry: %+v", e)
		}
		if len(e.Tags) > 3 {
			t.Fatalf("tags exceed max 3: %+v", e.Tags)
		}
		for _, tg := range e.Tags {
			if !validTones[tg.Tone] {
				t.Fatalf("invalid tone %q in %+v", tg.Tone, tg)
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

	// Next page using cursor and q= fallback + English Accept-Language
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?q=2027&limit=50&cursor=2", nil)
	req.Header.Set("Authorization", "Bearer tok-viewer")
	req.Header.Set("Accept-Language", "en-US")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("page2 failed: %d", rr.Code)
	}
	var page2 model.UnifiedSearchResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &page2)
	if len(page2.Entries) == 0 || page2.IsPaginated || page2.Cursor != nil {
		t.Fatalf("unexpected page2: len=%d pag=%v cursor=%v", len(page2.Entries), page2.IsPaginated, page2.Cursor)
	}
	foundENTag := false
	for _, e := range page2.Entries {
		for _, tg := range e.Tags {
			if tg.Name == "Guideline" || tg.Name == "Collection" || tg.Name == "License" || tg.Name == "Photo" || tg.Name == "Poster" || tg.Name == "Font" {
				foundENTag = true
			}
		}
	}
	if !foundENTag {
		t.Fatalf("expected English tag names for Accept-Language: en-US, got %+v", page2.Entries)
	}

	// 4. Color swatch in guideline is searchable (#2E6B4E)
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=%232E6B4E", nil)
	req.Header.Set("Authorization", "Bearer tok-viewer")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	var swatchResp model.UnifiedSearchResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &swatchResp)
	if len(swatchResp.Entries) != 1 || swatchResp.Entries[0].ID != "gdl_vi_2027" {
		t.Fatalf("expected guideline hit for color swatch #2E6B4E, got %+v", swatchResp.Entries)
	}

	// 5. Workspace isolation: user in another workspace sees 0 results
	req = httptest.NewRequest(http.MethodGet, "/api/unified-search?term=2027", nil)
	req.Header.Set("Authorization", "Bearer tok-other-ws")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	var isoResp model.UnifiedSearchResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &isoResp)
	if len(isoResp.Entries) != 0 {
		t.Fatalf("expected 0 results across workspace boundary, got %d", len(isoResp.Entries))
	}
}
