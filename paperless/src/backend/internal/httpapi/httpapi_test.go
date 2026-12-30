package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/dootask/paperless/internal/auth"
	"github.com/dootask/paperless/internal/config"
	"github.com/dootask/paperless/internal/db"
	"github.com/dootask/paperless/internal/httpapi"
	"github.com/dootask/paperless/internal/model"
	"github.com/dootask/paperless/internal/seed"
	"github.com/dootask/paperless/internal/service"
)

func newTestHTTPServer(t *testing.T) http.Handler {
	t.Helper()
	dir := t.TempDir()
	cfg := &config.Config{
		DataDir:      dir,
		FilesDir:     filepath.Join(dir, "files"),
		TempDir:      filepath.Join(dir, "tmp"),
		DBPath:       filepath.Join(dir, "paperless.db"),
		StaticDir:    filepath.Join(dir, "public"),
		MaxFileBytes: 20 * 1024 * 1024,
		QuotaBytes:   50 * 1024 * 1024,
		Version:      "0.1.0",
	}
	store, err := db.Open(cfg.DBPath)
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { store.Close() })
	if err := seed.SeedIfEmpty(store.DB, cfg.FilesDir); err != nil {
		t.Fatalf("seed: %v", err)
	}
	svc := service.New(store, cfg)
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok_admin":
			return &model.User{ID: 1, Nickname: "林致远", IsSystemAdmin: true, IsAdmin: true, DepartmentIDs: []int{1, 2, 3}}, nil
		case "tok_low":
			return &model.User{ID: 99, Nickname: "普通成员", DepartmentIDs: []int{1}}, nil
		default:
			return nil, nil
		}
	}
	authenticator := auth.NewAuthenticator(cfg, verifier)
	return httpapi.NewServer(svc, authenticator, cfg).Handler()
}

func TestHTTP_AuthAndIdempotencyAndPublicShareHeaders(t *testing.T) {
	h := newTestHTTPServer(t)

	// 1. Unauthenticated API request returns 401 (ignoring spoofed x-user-id)
	req := httptest.NewRequest("GET", "/api/me", nil)
	req.Header.Set("x-user-id", "1")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 401 {
		t.Fatalf("expected 401 without Bearer token, got %d", rec.Code)
	}

	// 2. Authenticated /api/me & /api/dashboard
	req = httptest.NewRequest("GET", "/apps/paperless/api/dashboard", nil)
	req.Header.Set("Authorization", "Bearer tok_admin")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("expected 200 dashboard, got %d: %s", rec.Code, rec.Body.String())
	}

	// 3. Idempotency key: same payload returns original result, different payload returns 409
	body1 := `{"fond_id":"fond-hq","title":"幂等测试证照","category":"iso_cert","cert_no":"IDEM-001"}`
	req1 := httptest.NewRequest("POST", "/api/documents", bytes.NewBufferString(body1))
	req1.Header.Set("Authorization", "Bearer tok_admin")
	req1.Header.Set("Idempotency-Key", "idem-key-001")
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)
	if rec1.Code != 201 {
		t.Fatalf("first create expected 201, got %d: %s", rec1.Code, rec1.Body.String())
	}
	var d1 struct{ Document model.Document }
	_ = json.Unmarshal(rec1.Body.Bytes(), &d1)

	req2 := httptest.NewRequest("POST", "/api/documents", bytes.NewBufferString(body1))
	req2.Header.Set("Authorization", "Bearer tok_admin")
	req2.Header.Set("Idempotency-Key", "idem-key-001")
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != 201 {
		t.Fatalf("idempotent retry expected 201, got %d", rec2.Code)
	}
	var d2 struct{ Document model.Document }
	_ = json.Unmarshal(rec2.Body.Bytes(), &d2)
	if d1.Document.ID != d2.Document.ID {
		t.Fatalf("idempotent retry created duplicate document")
	}

	req3 := httptest.NewRequest("POST", "/api/documents", bytes.NewBufferString(`{"fond_id":"fond-hq","title":"篡改载荷","category":"iso_cert"}`))
	req3.Header.Set("Authorization", "Bearer tok_admin")
	req3.Header.Set("Idempotency-Key", "idem-key-001")
	rec3 := httptest.NewRecorder()
	h.ServeHTTP(rec3, req3)
	if rec3.Code != 409 {
		t.Fatalf("idempotent conflict expected 409, got %d", rec3.Code)
	}

	// 4. Public seeded share link works with strict no-referrer & no-store headers
	pubReq := httptest.NewRequest("GET", "/api/public/shares/pl_demo_iso9001_public_2026?embed=1", nil)
	pubRec := httptest.NewRecorder()
	h.ServeHTTP(pubRec, pubReq)
	if pubRec.Code != 200 {
		t.Fatalf("seeded public share expected 200, got %d: %s", pubRec.Code, pubRec.Body.String())
	}
	if pubRec.Header().Get("Referrer-Policy") != "no-referrer" || pubRec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("missing strict privacy headers on public share")
	}

	// 5. Low-privilege HTTP search for secret cert_no returns 0 hits
	srchReq := httptest.NewRequest("GET", "/api/search?q=ZL202410982311.6", nil)
	srchReq.Header.Set("Authorization", "Bearer tok_low")
	srchRec := httptest.NewRecorder()
	h.ServeHTTP(srchRec, srchReq)
	if srchRec.Code != 200 {
		t.Fatalf("search expected 200, got %d", srchRec.Code)
	}
	var sr struct {
		Total int `json:"total"`
	}
	_ = json.Unmarshal(srchRec.Body.Bytes(), &sr)
	if sr.Total != 0 {
		t.Fatalf("HTTP low-privilege search leaked secret cert_no count=%d", sr.Total)
	}
}

func TestHTTP_UnifiedSearch(t *testing.T) {
	h := newTestHTTPServer(t)

	// 1. Unauthenticated -> 401
	req401 := httptest.NewRequest("GET", "/api/unified-search?term=ISO", nil)
	rec401 := httptest.NewRecorder()
	h.ServeHTTP(rec401, req401)
	if rec401.Code != 401 {
		t.Fatalf("expected 401 without token, got %d", rec401.Code)
	}

	// 2. Empty term -> empty entries, isPaginated=false, cursor=null
	reqEmpty := httptest.NewRequest("GET", "/api/unified-search?term=", nil)
	reqEmpty.Header.Set("Authorization", "Bearer tok_admin")
	recEmpty := httptest.NewRecorder()
	h.ServeHTTP(recEmpty, reqEmpty)
	if recEmpty.Code != 200 {
		t.Fatalf("empty term expected 200, got %d", recEmpty.Code)
	}
	var emptyResp model.UnifiedSearchResponse
	if err := json.Unmarshal(recEmpty.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("unmarshal empty response: %v", err)
	}
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != nil {
		t.Fatalf("unexpected empty response: %+v", emptyResp)
	}

	// 3. Clearance isolation: low-privilege user MUST NOT see secret cert_no via unified-search
	reqLow := httptest.NewRequest("GET", "/api/unified-search?term=ZL202410982311.6", nil)
	reqLow.Header.Set("Authorization", "Bearer tok_low")
	recLow := httptest.NewRecorder()
	h.ServeHTTP(recLow, reqLow)
	if recLow.Code != 200 {
		t.Fatalf("low-priv unified-search expected 200, got %d", recLow.Code)
	}
	var lowResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recLow.Body.Bytes(), &lowResp)
	if len(lowResp.Entries) != 0 {
		t.Fatalf("unified-search leaked secret doc to low-privilege user: %+v", lowResp.Entries)
	}

	// 4. Admin sees secret doc with English bilingual tag when Accept-Language: en-US
	reqAdminSec := httptest.NewRequest("GET", "/api/unified-search?q=ZL202410982311.6", nil)
	reqAdminSec.Header.Set("Authorization", "Bearer tok_admin")
	reqAdminSec.Header.Set("Accept-Language", "en-US,en;q=0.9")
	recAdminSec := httptest.NewRecorder()
	h.ServeHTTP(recAdminSec, reqAdminSec)
	if recAdminSec.Code != 200 {
		t.Fatalf("admin unified-search expected 200, got %d", recAdminSec.Code)
	}
	var secResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recAdminSec.Body.Bytes(), &secResp)
	if len(secResp.Entries) != 1 {
		t.Fatalf("expected 1 hit for admin secret cert_no, got %d", len(secResp.Entries))
	}
	e0 := secResp.Entries[0]
	if e0.ID == "" || e0.Title == "" || e0.Open == nil || e0.Open.Key != "home" || e0.Open.Query["doc_id"] != e0.ID {
		t.Fatalf("invalid unified search entry structure: %+v", e0)
	}
	if len(e0.Tags) == 0 || len(e0.Tags) > 3 {
		t.Fatalf("tags must be 1..3, got %+v", e0.Tags)
	}
	foundSecretTag := false
	for _, tg := range e0.Tags {
		if tg.Name == "Secret" && tg.Tone == "danger" {
			foundSecretTag = true
		}
	}
	if !foundSecretTag {
		t.Fatalf("expected English Secret/danger tag, got %+v", e0.Tags)
	}

	// 5. Cursor pagination & limit clamping (ARC- matches multiple seeded docs)
	reqP1 := httptest.NewRequest("GET", "/apps/paperless/api/unified-search?term=ARC-&limit=1&cursor=0", nil)
	reqP1.Header.Set("Authorization", "Bearer tok_admin")
	reqP1.Header.Set("Accept-Language", "zh-CN")
	recP1 := httptest.NewRecorder()
	h.ServeHTTP(recP1, reqP1)
	if recP1.Code != 200 {
		t.Fatalf("page1 expected 200, got %d", recP1.Code)
	}
	var p1 model.UnifiedSearchResponse
	_ = json.Unmarshal(recP1.Body.Bytes(), &p1)
	if len(p1.Entries) != 1 || !p1.IsPaginated || p1.Cursor == nil || *p1.Cursor != "1" {
		t.Fatalf("unexpected page1 pagination: entries=%d isPaginated=%v cursor=%v", len(p1.Entries), p1.IsPaginated, p1.Cursor)
	}

	reqP2 := httptest.NewRequest("GET", "/api/unified-search?term=ARC-&limit=1&cursor=1", nil)
	reqP2.Header.Set("Authorization", "Bearer tok_admin")
	recP2 := httptest.NewRecorder()
	h.ServeHTTP(recP2, reqP2)
	if recP2.Code != 200 {
		t.Fatalf("page2 expected 200, got %d", recP2.Code)
	}
	var p2 model.UnifiedSearchResponse
	_ = json.Unmarshal(recP2.Body.Bytes(), &p2)
	if len(p2.Entries) != 1 || p2.Entries[0].ID == p1.Entries[0].ID {
		t.Fatalf("expected distinct page2 entry, p1=%s p2=%+v", p1.Entries[0].ID, p2.Entries)
	}

	// 6. Cursor beyond total returns empty + cursor=null
	reqEnd := httptest.NewRequest("GET", "/api/unified-search?term=ARC-&limit=10&cursor=999", nil)
	reqEnd.Header.Set("Authorization", "Bearer tok_admin")
	recEnd := httptest.NewRecorder()
	h.ServeHTTP(recEnd, reqEnd)
	if recEnd.Code != 200 {
		t.Fatalf("end cursor expected 200, got %d", recEnd.Code)
	}
	var endResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recEnd.Body.Bytes(), &endResp)
	if len(endResp.Entries) != 0 || endResp.IsPaginated || endResp.Cursor != nil {
		t.Fatalf("expected empty end response, got %+v", endResp)
	}
}
