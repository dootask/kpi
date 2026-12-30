package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/dootask/catalog/internal/auth"
	"github.com/dootask/catalog/internal/config"
	"github.com/dootask/catalog/internal/db"
	"github.com/dootask/catalog/internal/httpapi"
	"github.com/dootask/catalog/internal/model"
	"github.com/dootask/catalog/internal/seed"
	"github.com/dootask/catalog/internal/service"
)

func newTestServer(t *testing.T) *httpapi.Server {
	t.Helper()
	dir := t.TempDir()
	sqlDB, err := db.Open(dir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := seed.EnsureSeed(sqlDB, dir, false); err != nil {
		t.Fatalf("seed: %v", err)
	}
	cfg := &config.Config{
		DataDir:        dir,
		StaticDir:      dir,
		DefaultLocale:  "zh-CN",
		MaxUploadBytes: 20 * 1024 * 1024,
		WorkspaceQuota: 2 * 1024 * 1024 * 1024,
		Version:        "0.1.0",
	}
	svc := service.New(sqlDB, cfg)
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok_lin":
			return &model.User{ID: 9001, Nickname: "林悦", WorkspaceID: "default", DomainID: "default", Roles: []string{"editor", "exporter"}}, nil
		case "tok_ye":
			return &model.User{ID: 9003, Nickname: "叶岑", WorkspaceID: "default", DomainID: "default", Roles: []string{"reviewer", "admin", "exporter"}, IsSystemAdmin: true, IsAdmin: true}, nil
		case "tok_ai":
			return &model.User{ID: 9003, Nickname: "AI Assistant", WorkspaceID: "default", DomainID: "default", Roles: []string{"admin"}, IsAI: true}, nil
		case "tok_viewer":
			return &model.User{ID: 9009, Nickname: "外部只读", WorkspaceID: "default", DomainID: "default", Roles: []string{"viewer"}}, nil
		case "tok_other_ws":
			return &model.User{ID: 9010, Nickname: "其他空间", WorkspaceID: "other_ws", DomainID: "default", Roles: []string{"admin"}, IsAdmin: true}, nil
		default:
			return nil, nil
		}
	}
	authenticator := auth.NewAuthenticator(cfg, sqlDB, verifier)
	return httpapi.NewServer(cfg, authenticator, svc)
}

func TestHTTPIdempotencyAndAuthBoundaries(t *testing.T) {
	srv := newTestServer(t)

	// 1. Unauthenticated API request returns 401
	req := httptest.NewRequest(http.MethodGet, "/api/products", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rec.Code)
	}

	// 2. Idempotency-Key same payload replays response; different payload returns 409
	payload1 := `{"code":"SPU-IDEM-1","style_code":"000099","title":"幂等测试品","brand":"栖物家居","category_id":"cat_thermos"}`
	req1 := httptest.NewRequest(http.MethodPost, "/api/products", bytes.NewBufferString(payload1))
	req1.Header.Set("Authorization", "Bearer tok_lin")
	req1.Header.Set("Idempotency-Key", "idem-key-1")
	rec1 := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusCreated {
		t.Fatalf("first create expected 201, got %d: %s", rec1.Code, rec1.Body.String())
	}

	req2 := httptest.NewRequest(http.MethodPost, "/api/products", bytes.NewBufferString(payload1))
	req2.Header.Set("Authorization", "Bearer tok_lin")
	req2.Header.Set("Idempotency-Key", "idem-key-1")
	rec2 := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusCreated || rec2.Header().Get("X-Idempotent-Replay") != "true" {
		t.Fatalf("idempotent replay expected 201 + replay header, got %d", rec2.Code)
	}

	payloadDiff := `{"code":"SPU-IDEM-2","style_code":"000100","title":"不同载荷","brand":"栖物家居","category_id":"cat_thermos"}`
	req3 := httptest.NewRequest(http.MethodPost, "/api/products", bytes.NewBufferString(payloadDiff))
	req3.Header.Set("Authorization", "Bearer tok_lin")
	req3.Header.Set("Idempotency-Key", "idem-key-1")
	rec3 := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusConflict {
		t.Fatalf("different payload with same Idempotency-Key expected 409, got %d", rec3.Code)
	}

	// 3. Public product share endpoint returns JSON without auth, sets no-referrer & no-store
	pubReq := httptest.NewRequest(http.MethodGet, "/api/public/products/qiwu-mug-002-public-demo-token", nil)
	pubRec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(pubRec, pubReq)
	if pubRec.Code != http.StatusOK {
		t.Fatalf("seeded public share expected 200, got %d: %s", pubRec.Code, pubRec.Body.String())
	}
	if pubRec.Header().Get("Referrer-Policy") != "no-referrer" {
		t.Fatalf("missing Referrer-Policy: no-referrer")
	}
	var pubView map[string]any
	_ = json.Unmarshal(pubRec.Body.Bytes(), &pubView)
	if pubView["product_code"] != "SPU-MUG-002" {
		t.Fatalf("unexpected public view: %+v", pubView)
	}

	// 4. AI token cannot execute human-gated archive or publish endpoints
	aiReq := httptest.NewRequest(http.MethodPost, "/api/products/prd_mug_002/archive", bytes.NewBufferString(`{"reason":"ai attempt"}`))
	aiReq.Header.Set("Authorization", "Bearer tok_ai")
	aiRec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(aiRec, aiReq)
	if aiRec.Code != http.StatusForbidden {
		t.Fatalf("AI must be forbidden from archiving product, got %d", aiRec.Code)
	}
}

func doUnifiedSearch(t *testing.T, srv *httpapi.Server, query, token, acceptLang string) (int, model.UnifiedSearchResponse) {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/unified-search"+query, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if acceptLang != "" {
		req.Header.Set("Accept-Language", acceptLang)
	}
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	var resp model.UnifiedSearchResponse
	if rec.Code == http.StatusOK {
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal unified search response: %v (body=%s)", err, rec.Body.String())
		}
	}
	return rec.Code, resp
}

func assertValidSearchEntries(t *testing.T, entries []model.UnifiedSearchEntry) {
	t.Helper()
	allowedTones := map[string]bool{
		"success": true, "danger": true, "warning": true, "info": true, "muted": true,
	}
	for _, e := range entries {
		if e.ID == "" || e.Title == "" {
			t.Fatalf("entry missing id or title: %+v", e)
		}
		if e.Activity == "" {
			t.Fatalf("entry missing activity timestamp: %+v", e)
		}
		if len(e.Tags) > 3 {
			t.Fatalf("entry has >3 tags (%d): %+v", len(e.Tags), e)
		}
		for _, tag := range e.Tags {
			if tag.Name == "" || !allowedTones[tag.Tone] {
				t.Fatalf("invalid tag %+v in entry %s", tag, e.ID)
			}
		}
		if e.Open == nil || e.Open.Key != "home" {
			t.Fatalf("entry missing open.key=home: %+v", e)
		}
		for k, v := range e.Open.Query {
			switch v.(type) {
			case string, float64, bool, int, int64:
			default:
				t.Fatalf("non-flat open.query value for key %q: %T", k, v)
			}
		}
		if bytes.Contains([]byte(e.Desc), []byte("<p>")) || bytes.Contains([]byte(e.Desc), []byte("</p>")) {
			t.Fatalf("entry desc contains raw HTML: %q", e.Desc)
		}
	}
}

func TestUnifiedSearchAuthAndEmptyTerm(t *testing.T) {
	srv := newTestServer(t)

	// Unauthenticated -> 401
	code, _ := doUnifiedSearch(t, srv, "?term=保温杯", "", "zh-CN")
	if code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", code)
	}

	// Invalid token -> 401
	code, _ = doUnifiedSearch(t, srv, "?term=保温杯", "tok_invalid", "zh-CN")
	if code != http.StatusUnauthorized {
		t.Fatalf("expected 401 with invalid token, got %d", code)
	}

	// Empty term -> 200 empty
	code, resp := doUnifiedSearch(t, srv, "?term=", "tok_lin", "zh-CN")
	if code != http.StatusOK || len(resp.Entries) != 0 || resp.IsPaginated || resp.Cursor != "" {
		t.Fatalf("expected empty response for empty term, got code=%d resp=%+v", code, resp)
	}
}

func TestUnifiedSearchCrossEntitiesAndLocalization(t *testing.T) {
	srv := newTestServer(t)

	// 1. Product hit via Chinese title + fallback `q` parameter
	code, resp := doUnifiedSearch(t, srv, "?q=轻旅保温杯", "tok_lin", "zh-CN")
	if code != http.StatusOK || len(resp.Entries) == 0 {
		t.Fatalf("expected product hits via q fallback, got code=%d resp=%+v", code, resp)
	}
	assertValidSearchEntries(t, resp.Entries)
	foundProd := false
	for _, e := range resp.Entries {
		if e.ID == "prd_cup_001" && e.Open.Query["product_id"] == "prd_cup_001" {
			foundProd = true
		}
	}
	if !foundProd {
		t.Fatalf("expected prd_cup_001 in hits, got %+v", resp.Entries)
	}

	// 2. SKU hit via exact SKU code and barcode
	code, skuResp := doUnifiedSearch(t, srv, "?term=CUP-W-350", "tok_lin", "zh-CN")
	if code != http.StatusOK || len(skuResp.Entries) == 0 {
		t.Fatalf("expected SKU hit for CUP-W-350, got code=%d resp=%+v", code, skuResp)
	}
	assertValidSearchEntries(t, skuResp.Entries)
	if skuResp.Entries[0].ID != "sku_cup_w350" ||
		skuResp.Entries[0].Open.Query["product_id"] != "prd_cup_001" ||
		skuResp.Entries[0].Open.Query["sku_id"] != "sku_cup_w350" {
		t.Fatalf("unexpected SKU entry: %+v", skuResp.Entries[0])
	}

	// 3. Category hit via Chinese/English name & code
	code, catResp := doUnifiedSearch(t, srv, "?term=Drinkware", "tok_lin", "en-US")
	if code != http.StatusOK || len(catResp.Entries) == 0 {
		t.Fatalf("expected category hit for Drinkware, got code=%d resp=%+v", code, catResp)
	}
	assertValidSearchEntries(t, catResp.Entries)
	foundCat := false
	for _, e := range catResp.Entries {
		if e.ID == "cat_drinkware" && e.Open.Query["category_id"] == "cat_drinkware" {
			foundCat = true
			if e.Title != "Drinkware" {
				t.Fatalf("expected English localized category title 'Drinkware', got %q", e.Title)
			}
			if len(e.Tags) == 0 || e.Tags[0].Name != "Category" {
				t.Fatalf("expected English localized tag 'Category', got %+v", e.Tags)
			}
		}
	}
	if !foundCat {
		t.Fatalf("expected cat_drinkware in hits, got %+v", catResp.Entries)
	}

	// 4. English localization on product result
	code, enResp := doUnifiedSearch(t, srv, "?term=Tumbler", "tok_lin", "en-US")
	if code != http.StatusOK || len(enResp.Entries) == 0 {
		t.Fatalf("expected English product hits for Tumbler, got code=%d resp=%+v", code, enResp)
	}
	assertValidSearchEntries(t, enResp.Entries)
	foundENProd := false
	for _, e := range enResp.Entries {
		if e.ID == "prd_cup_001" {
			foundENProd = true
			if e.Title != "Light Travel Insulated Tumbler" {
				t.Fatalf("expected English product title, got %q", e.Title)
			}
		}
	}
	if !foundENProd {
		t.Fatalf("expected prd_cup_001 in English hits, got %+v", enResp.Entries)
	}
}

func TestUnifiedSearchVisibilityAndWorkspaceIsolation(t *testing.T) {
	srv := newTestServer(t)

	// 1. Restricted viewer MUST NOT see unpublished product prd_cup_001 or its SKUs
	code, resp := doUnifiedSearch(t, srv, "?term=SPU-CUP-001", "tok_viewer", "zh-CN")
	if code != http.StatusOK || len(resp.Entries) != 0 {
		t.Fatalf("viewer must not see unpublished product SPU-CUP-001, got %+v", resp.Entries)
	}
	code, resp = doUnifiedSearch(t, srv, "?term=CUP-W-350", "tok_viewer", "zh-CN")
	if code != http.StatusOK || len(resp.Entries) != 0 {
		t.Fatalf("viewer must not see SKU of unpublished product, got %+v", resp.Entries)
	}

	// 2. Restricted viewer CAN see published product prd_mug_002 and its SKUs
	code, resp = doUnifiedSearch(t, srv, "?term=MUG", "tok_viewer", "zh-CN")
	if code != http.StatusOK || len(resp.Entries) == 0 {
		t.Fatalf("viewer should see published product MUG and its SKUs, got %+v", resp)
	}
	assertValidSearchEntries(t, resp.Entries)
	seenProd, seenSKU := false, false
	for _, e := range resp.Entries {
		if e.ID == "prd_mug_002" {
			seenProd = true
		}
		if e.ID == "sku_mug_iv" {
			seenSKU = true
		}
	}
	if !seenProd || !seenSKU {
		t.Fatalf("viewer expected to see prd_mug_002 and sku_mug_iv, got %+v", resp.Entries)
	}

	// 3. Internal procurement note MUST NEVER match or leak even for editors
	code, resp = doUnifiedSearch(t, srv, "?term=内部采购底价", "tok_lin", "zh-CN")
	if code != http.StatusOK || len(resp.Entries) != 0 {
		t.Fatalf("internal procurement_note must not be searchable or leaked, got %+v", resp.Entries)
	}

	// 4. Other workspace user sees zero default workspace records
	code, resp = doUnifiedSearch(t, srv, "?term=MUG", "tok_other_ws", "zh-CN")
	if code != http.StatusOK || len(resp.Entries) != 0 {
		t.Fatalf("other workspace must be isolated, got %+v", resp.Entries)
	}
}

func TestUnifiedSearchPaginationCursor(t *testing.T) {
	srv := newTestServer(t)

	// Broad term matching multiple seeded records ("0" matches codes, barcodes, capacities, etc.)
	seen := map[string]bool{}
	cursor := ""
	pages := 0
	for {
		q := "?term=0&limit=2"
		if cursor != "" {
			q += "&cursor=" + cursor
		}
		code, resp := doUnifiedSearch(t, srv, q, "tok_ye", "zh-CN")
		if code != http.StatusOK {
			t.Fatalf("page %d failed: %d", pages, code)
		}
		assertValidSearchEntries(t, resp.Entries)
		if len(resp.Entries) > 2 {
			t.Fatalf("page %d exceeded limit=2: got %d", pages, len(resp.Entries))
		}
		for _, e := range resp.Entries {
			if seen[e.ID] {
				t.Fatalf("duplicate entry %s across pagination pages", e.ID)
			}
			seen[e.ID] = true
		}
		pages++
		if !resp.IsPaginated {
			if resp.Cursor != "" {
				t.Fatalf("expected empty cursor when !isPaginated, got %q", resp.Cursor)
			}
			break
		}
		if resp.Cursor == "" {
			t.Fatalf("expected non-empty cursor when isPaginated=true")
		}
		cursor = resp.Cursor
		if pages > 20 {
			t.Fatalf("pagination loop did not terminate")
		}
	}
	if pages < 2 || len(seen) < 3 {
		t.Fatalf("expected multiple pages of hits for broad term, got pages=%d total=%d", pages, len(seen))
	}

	// Out-of-range cursor returns empty, !isPaginated, empty cursor
	code, oob := doUnifiedSearch(t, srv, "?term=0&limit=2&cursor=9999", "tok_ye", "zh-CN")
	if code != http.StatusOK || len(oob.Entries) != 0 || oob.IsPaginated || oob.Cursor != "" {
		t.Fatalf("unexpected out-of-range cursor response: code=%d resp=%+v", code, oob)
	}
}
