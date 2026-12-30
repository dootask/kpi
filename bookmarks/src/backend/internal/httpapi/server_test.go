package httpapi

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/andybalholm/brotli"
	"github.com/dootask/bookmarks/internal/auth"
	"github.com/dootask/bookmarks/internal/config"
	"github.com/dootask/bookmarks/internal/db"
	"github.com/dootask/bookmarks/internal/healthcheck"
	"github.com/dootask/bookmarks/internal/meta"
	"github.com/dootask/bookmarks/internal/model"
	"github.com/dootask/bookmarks/internal/repo"
	"github.com/dootask/bookmarks/internal/static"
)

func setupTestServer(t *testing.T) (*Server, *repo.Repository, string) {
	t.Helper()
	tmpDir := t.TempDir()
	staticDir := filepath.Join(tmpDir, "public")
	if err := os.MkdirAll(filepath.Join(staticDir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	indexHTML := []byte("<!doctype html><html><body>Bookmarks SPA</body></html>")
	if err := os.WriteFile(filepath.Join(staticDir, "index.html"), indexHTML, 0o644); err != nil {
		t.Fatal(err)
	}
	// Precompressed .br and .gz
	var brBuf bytes.Buffer
	bw := brotli.NewWriter(&brBuf)
	_, _ = bw.Write(indexHTML)
	_ = bw.Close()
	_ = os.WriteFile(filepath.Join(staticDir, "index.html.br"), brBuf.Bytes(), 0o644)

	var gzBuf bytes.Buffer
	gw := gzip.NewWriter(&gzBuf)
	_, _ = gw.Write(indexHTML)
	_ = gw.Close()
	_ = os.WriteFile(filepath.Join(staticDir, "index.html.gz"), gzBuf.Bytes(), 0o644)

	database, err := db.Open(db.Options{
		Path:     filepath.Join(tmpDir, "test.db"),
		SkipSeed: true,
	})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })

	cfg := &config.Config{
		Port:                       3000,
		DataDir:                    tmpDir,
		StaticDir:                  staticDir,
		AdminUserIDs:               []int64{1},
		HealthCheckIntervalMinutes: 0,
		Version:                    "0.1.0-test",
	}

	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "dta_admin":
			return &model.User{
				ID:            1,
				Nickname:      "Admin",
				Avatar:        "uploads/admin.png",
				DepartmentIDs: []int{10},
				IsSystemAdmin: true,
			}, nil
		case "dta_eng":
			return &model.User{
				ID:            2,
				Nickname:      "Alice Eng",
				Avatar:        "https://cdn.example.com/a.png",
				DepartmentIDs: []int{20},
			}, nil
		case "dta_sales":
			return &model.User{
				ID:            3,
				Nickname:      "Bob Sales",
				DepartmentIDs: []int{30},
			}, nil
		default:
			return nil, nil
		}
	}

	authenticator := auth.NewAuthenticator(cfg, verifier)
	repository := repo.New(database)
	metaFetcher := meta.NewFetcher(nil)
	checker := healthcheck.NewChecker(repository, 0, nil)
	staticHandler := static.NewHandler(staticDir)

	srv := NewServer(context.Background(), cfg, database, authenticator, repository, metaFetcher, checker, staticHandler)
	return srv, repository, staticDir
}

func TestAuthRejectsMissingTokenAndSpoofedHeader(t *testing.T) {
	srv, _, _ := setupTestServer(t)
	h := srv.Handler()

	// Missing Bearer with spoofed x-user-id MUST fail 401
	req := httptest.NewRequest(http.MethodGet, "/api/me", nil)
	req.Header.Set("x-user-id", "1")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for spoofed x-user-id, got %d", rec.Code)
	}

	// Valid Bearer returns normalized avatar
	req2 := httptest.NewRequest(http.MethodGet, "/api/me", nil)
	req2.Header.Set("Authorization", "Bearer dta_admin")
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("expected 200 for valid Bearer, got %d: %s", rec2.Code, rec2.Body.String())
	}
	var out struct {
		User model.User `json:"user"`
	}
	_ = json.Unmarshal(rec2.Body.Bytes(), &out)
	if out.User.Avatar != "/uploads/admin.png" {
		t.Errorf("expected normalized avatar '/uploads/admin.png', got %q", out.User.Avatar)
	}
	if !out.User.IsAdmin {
		t.Errorf("expected user 1 to be admin")
	}
}

func TestVisibilityAndUnifiedSearchIsolation(t *testing.T) {
	srv, repository, _ := setupTestServer(t)
	h := srv.Handler()

	engUser := &model.User{ID: 2, Nickname: "Alice", DepartmentIDs: []int{20}}

	// Create 3 bookmarks: all, department(20), personal(user 2)
	_, err := repository.CreateBookmark(engUser, repo.CreateBookmarkInput{
		Title:      "Public Handbook",
		URL:        "https://example.com/public",
		Visibility: model.VisibilityAll,
		Tags:       []string{"guide"},
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = repository.CreateBookmark(engUser, repo.CreateBookmarkInput{
		Title:         "Eng Secret Dashboard",
		URL:           "https://example.com/eng",
		Visibility:    model.VisibilityDepartment,
		DepartmentIDs: []int{20},
		Tags:          []string{"secret"},
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = repository.CreateBookmark(engUser, repo.CreateBookmarkInput{
		Title:      "Alice Personal Note",
		URL:        "https://example.com/personal",
		Visibility: model.VisibilityPersonal,
	})
	if err != nil {
		t.Fatal(err)
	}

	// Sales (dept 30) should only see 1 ("Public Handbook")
	reqSales := httptest.NewRequest(http.MethodGet, "/api/bookmarks", nil)
	reqSales.Header.Set("Authorization", "Bearer dta_sales")
	recSales := httptest.NewRecorder()
	h.ServeHTTP(recSales, reqSales)
	var salesResp struct {
		Bookmarks []model.Bookmark `json:"bookmarks"`
	}
	_ = json.Unmarshal(recSales.Body.Bytes(), &salesResp)
	if len(salesResp.Bookmarks) != 1 || salesResp.Bookmarks[0].Title != "Public Handbook" {
		t.Fatalf("sales expected only Public Handbook, got %+v", salesResp.Bookmarks)
	}

	// Admin (dept 10) sees all + department(20), but NOT Alice's personal bookmark
	reqAdmin := httptest.NewRequest(http.MethodGet, "/api/bookmarks", nil)
	reqAdmin.Header.Set("Authorization", "Bearer dta_admin")
	recAdmin := httptest.NewRecorder()
	h.ServeHTTP(recAdmin, reqAdmin)
	var adminResp struct {
		Bookmarks []model.Bookmark `json:"bookmarks"`
	}
	_ = json.Unmarshal(recAdmin.Body.Bytes(), &adminResp)
	if len(adminResp.Bookmarks) != 2 {
		t.Fatalf("admin expected 2 bookmarks (all + dept), got %d", len(adminResp.Bookmarks))
	}

	// Unified search for "Secret" as sales -> 0 entries; as eng -> 1 entry
	uReqSales := httptest.NewRequest(http.MethodGet, "/api/unified-search?term=Secret", nil)
	uReqSales.Header.Set("Authorization", "Bearer dta_sales")
	uRecSales := httptest.NewRecorder()
	h.ServeHTTP(uRecSales, uReqSales)
	var uSales model.UnifiedSearchResponse
	_ = json.Unmarshal(uRecSales.Body.Bytes(), &uSales)
	if len(uSales.Entries) != 0 {
		t.Fatalf("sales unified-search must not leak dept bookmark, got %+v", uSales.Entries)
	}

	uReqEng := httptest.NewRequest(http.MethodGet, "/api/unified-search?term=Secret", nil)
	uReqEng.Header.Set("Authorization", "Bearer dta_eng")
	uRecEng := httptest.NewRecorder()
	h.ServeHTTP(uRecEng, uReqEng)
	var uEng model.UnifiedSearchResponse
	_ = json.Unmarshal(uRecEng.Body.Bytes(), &uEng)
	if len(uEng.Entries) != 1 || uEng.Entries[0].Title != "Eng Secret Dashboard" {
		t.Fatalf("eng unified-search expected Eng Secret Dashboard, got %+v", uEng.Entries)
	}
}

func TestStaticPrecompressedNegotiation(t *testing.T) {
	srv, _, _ := setupTestServer(t)
	h := srv.Handler()

	// 1. Brotli preferred
	reqBr := httptest.NewRequest(http.MethodGet, "/", nil)
	reqBr.Header.Set("Accept-Encoding", "gzip, deflate, br")
	recBr := httptest.NewRecorder()
	h.ServeHTTP(recBr, reqBr)
	if recBr.Code != http.StatusOK || recBr.Header().Get("Content-Encoding") != "br" {
		t.Fatalf("expected br encoding, got status=%d enc=%q", recBr.Code, recBr.Header().Get("Content-Encoding"))
	}
	if recBr.Header().Get("Vary") != "Accept-Encoding" {
		t.Errorf("expected Vary: Accept-Encoding, got %q", recBr.Header().Get("Vary"))
	}

	// 2. Gzip fallback when br excluded
	reqGz := httptest.NewRequest(http.MethodGet, "/", nil)
	reqGz.Header.Set("Accept-Encoding", "br;q=0, gzip")
	recGz := httptest.NewRecorder()
	h.ServeHTTP(recGz, reqGz)
	if recGz.Code != http.StatusOK || recGz.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected gzip encoding, got status=%d enc=%q", recGz.Code, recGz.Header().Get("Content-Encoding"))
	}

	// 3. Plaintext when no Accept-Encoding
	reqRaw := httptest.NewRequest(http.MethodGet, "/some/spa/route", nil)
	recRaw := httptest.NewRecorder()
	h.ServeHTTP(recRaw, reqRaw)
	if recRaw.Code != http.StatusOK || recRaw.Header().Get("Content-Encoding") != "" {
		t.Fatalf("expected uncompressed SPA fallback, got status=%d enc=%q", recRaw.Code, recRaw.Header().Get("Content-Encoding"))
	}

	// 4. Path traversal rejected
	reqBad := httptest.NewRequest(http.MethodGet, "/../etc/passwd", nil)
	recBad := httptest.NewRecorder()
	h.ServeHTTP(recBad, reqBad)
	if recBad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on path traversal, got %d", recBad.Code)
	}
}

func TestHealthCheckerWorkerPool(t *testing.T) {
	_, repository, _ := setupTestServer(t)

	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ok":
			w.WriteHeader(http.StatusOK)
		case "/no-head":
			if r.Method == http.MethodHead {
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			w.WriteHeader(http.StatusOK)
		case "/auth-required":
			w.WriteHeader(http.StatusForbidden)
		case "/dead":
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer ts.Close()

	u := &model.User{ID: 1, Nickname: "Admin", IsAdmin: true}
	bOK, _ := repository.CreateBookmark(u, repo.CreateBookmarkInput{Title: "OK", URL: ts.URL + "/ok"})
	bNoHead, _ := repository.CreateBookmark(u, repo.CreateBookmarkInput{Title: "NoHead", URL: ts.URL + "/no-head"})
	bWarn, _ := repository.CreateBookmark(u, repo.CreateBookmarkInput{Title: "Warn", URL: ts.URL + "/auth-required"})
	bDead, _ := repository.CreateBookmark(u, repo.CreateBookmarkInput{Title: "Dead", URL: ts.URL + "/dead"})

	checker := healthcheck.NewCheckerWithClient(repository, ts.Client())
	run := checker.RunSync(context.Background(), "manual")
	if run == nil || run.TotalChecked != 4 || run.HealthyCount != 2 || run.WarningCount != 1 || run.BrokenCount != 1 {
		t.Fatalf("unexpected health run summary: %+v", run)
	}

	gotOK, _ := repository.GetBookmark(u, bOK.ID)
	gotNoHead, _ := repository.GetBookmark(u, bNoHead.ID)
	gotWarn, _ := repository.GetBookmark(u, bWarn.ID)
	gotDead, _ := repository.GetBookmark(u, bDead.ID)

	if gotOK.HealthStatus != model.HealthHealthy || gotNoHead.HealthStatus != model.HealthHealthy {
		t.Errorf("expected OK & NoHead to be healthy, got %s & %s", gotOK.HealthStatus, gotNoHead.HealthStatus)
	}
	if gotWarn.HealthStatus != model.HealthWarning || gotWarn.HTTPStatus != 403 {
		t.Errorf("expected Warn to be warning(403), got %s(%d)", gotWarn.HealthStatus, gotWarn.HTTPStatus)
	}
	if gotDead.HealthStatus != model.HealthBroken || gotDead.HTTPStatus != 404 || gotDead.ConsecutiveFailures != 1 {
		t.Errorf("expected Dead to be broken(404, failures=1), got %s(%d, failures=%d)", gotDead.HealthStatus, gotDead.HTTPStatus, gotDead.ConsecutiveFailures)
	}
}
