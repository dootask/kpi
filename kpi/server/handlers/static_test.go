package handlers

import (
	"bytes"
	"compress/gzip"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/gin-gonic/gin"
)

func setupStaticTestRouter(t *testing.T) (*gin.Engine, string) {
	t.Helper()
	gin.SetMode(gin.TestMode)

	dir := t.TempDir()
	assetsDir := filepath.Join(dir, "assets")
	if err := os.MkdirAll(assetsDir, 0755); err != nil {
		t.Fatalf("mkdir assets: %v", err)
	}

	indexHTML := []byte("<!doctype html><html><body>KPI SPA</body></html>")
	indexBr := []byte("fake-brotli-index-payload")
	var indexGzBuf bytes.Buffer
	gzw := gzip.NewWriter(&indexGzBuf)
	_, _ = gzw.Write(indexHTML)
	_ = gzw.Close()

	jsRaw := []byte("console.log('kpi-bundle');")
	jsBr := []byte("fake-brotli-js-payload")
	var jsGzBuf bytes.Buffer
	gzw2 := gzip.NewWriter(&jsGzBuf)
	_, _ = gzw2.Write(jsRaw)
	_ = gzw2.Close()

	cssRaw := []byte("body{color:red}")
	icoRaw := []byte{0x00, 0x00, 0x01, 0x00}

	files := map[string][]byte{
		"index.html":                  indexHTML,
		"index.html.br":               indexBr,
		"index.html.gz":               indexGzBuf.Bytes(),
		"favicon.ico":                 icoRaw,
		"assets/app-abc123.js":        jsRaw,
		"assets/app-abc123.js.br":     jsBr,
		"assets/app-abc123.js.gz":     jsGzBuf.Bytes(),
		"assets/style-def456.css":     cssRaw,
		"assets/style-def456.css.gz":  []byte("fake-gzip-css"),
		"assets/plain-only-12345.svg": []byte("<svg></svg>"),
	}
	for rel, content := range files {
		full := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.WriteFile(full, content, 0644); err != nil {
			t.Fatalf("write %s: %v", rel, err)
		}
	}

	r := gin.New()
	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "OK"})
	})
	r.GET("/api/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "OK"})
	})
	r.GET("/apps/kpi/api/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "OK"})
	})
	r.NoRoute(StaticHandler(StaticConfig{
		Dir:         dir,
		BasePath:    "/apps/kpi",
		APIPrefixes: []string{"/api", "/apps/kpi/api"},
	}))

	return r, dir
}

func performRequest(r http.Handler, method, target string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, nil)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestStaticHandler_HTMLAndSPAFallback(t *testing.T) {
	r, _ := setupStaticTestRouter(t)

	paths := []string{
		"/",
		"/apps/kpi",
		"/apps/kpi/",
		"/apps/kpi/index.html",
		"/apps/kpi/evaluations",
		"/apps/kpi/invitations?theme=dark",
		"/evaluations",
		"/performance-rules",
	}

	for _, p := range paths {
		t.Run(p, func(t *testing.T) {
			w := performRequest(r, http.MethodGet, p, nil)
			if w.Code != http.StatusOK {
				t.Fatalf("path %s: expected 200, got %d", p, w.Code)
			}
			if cc := w.Header().Get("Cache-Control"); cc != "no-cache" {
				t.Fatalf("path %s: expected Cache-Control=no-cache, got %q", p, cc)
			}
			if ct := w.Header().Get("Content-Type"); ct != "text/html; charset=utf-8" {
				t.Fatalf("path %s: expected text/html; charset=utf-8, got %q", p, ct)
			}
			if enc := w.Header().Get("Content-Encoding"); enc != "" {
				t.Fatalf("path %s: expected no Content-Encoding, got %q", p, enc)
			}
			if vary := w.Header().Get("Vary"); vary != "Accept-Encoding" {
				t.Fatalf("path %s: expected Vary=Accept-Encoding, got %q", p, vary)
			}
			if !bytes.Contains(w.Body.Bytes(), []byte("KPI SPA")) {
				t.Fatalf("path %s: unexpected body %q", p, w.Body.String())
			}
		})
	}
}

func TestStaticHandler_PrecompressionPriority(t *testing.T) {
	r, _ := setupStaticTestRouter(t)

	t.Run("prefers br over gzip", func(t *testing.T) {
		w := performRequest(r, http.MethodGet, "/apps/kpi/assets/app-abc123.js", map[string]string{
			"Accept-Encoding": "gzip, deflate, br",
		})
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		if got := w.Header().Get("Content-Encoding"); got != "br" {
			t.Fatalf("expected Content-Encoding=br, got %q", got)
		}
		if got := w.Header().Get("Content-Type"); got != "text/javascript; charset=utf-8" {
			t.Fatalf("expected JS content-type, got %q", got)
		}
		if got := w.Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
			t.Fatalf("expected immutable Cache-Control, got %q", got)
		}
		if w.Body.String() != "fake-brotli-js-payload" {
			t.Fatalf("expected brotli body, got %q", w.Body.String())
		}
	})

	t.Run("falls back to gzip when br unavailable on disk", func(t *testing.T) {
		w := performRequest(r, http.MethodGet, "/apps/kpi/assets/style-def456.css", map[string]string{
			"Accept-Encoding": "br, gzip",
		})
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		if got := w.Header().Get("Content-Encoding"); got != "gzip" {
			t.Fatalf("expected Content-Encoding=gzip, got %q", got)
		}
		if got := w.Header().Get("Content-Type"); got != "text/css; charset=utf-8" {
			t.Fatalf("expected CSS content-type, got %q", got)
		}
		if got := w.Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
			t.Fatalf("expected immutable Cache-Control, got %q", got)
		}
	})

	t.Run("respects q=0 rejection for br and uses gzip", func(t *testing.T) {
		w := performRequest(r, http.MethodGet, "/assets/app-abc123.js", map[string]string{
			"Accept-Encoding": "br;q=0, gzip;q=0.8",
		})
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		if got := w.Header().Get("Content-Encoding"); got != "gzip" {
			t.Fatalf("expected Content-Encoding=gzip, got %q", got)
		}
	})

	t.Run("serves uncompressed when no precompressed file exists", func(t *testing.T) {
		w := performRequest(r, http.MethodGet, "/apps/kpi/assets/plain-only-12345.svg", map[string]string{
			"Accept-Encoding": "br, gzip",
		})
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		if got := w.Header().Get("Content-Encoding"); got != "" {
			t.Fatalf("expected no Content-Encoding, got %q", got)
		}
		if got := w.Header().Get("Content-Type"); got != "image/svg+xml" {
			t.Fatalf("expected svg content-type, got %q", got)
		}
		if got := w.Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
			t.Fatalf("expected immutable Cache-Control, got %q", got)
		}
	})

	t.Run("precompressed HTML entry preserves no-cache", func(t *testing.T) {
		w := performRequest(r, http.MethodGet, "/apps/kpi/evaluations", map[string]string{
			"Accept-Encoding": "br, gzip",
		})
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		if got := w.Header().Get("Content-Encoding"); got != "br" {
			t.Fatalf("expected br, got %q", got)
		}
		if got := w.Header().Get("Cache-Control"); got != "no-cache" {
			t.Fatalf("expected no-cache, got %q", got)
		}
		if got := w.Header().Get("Content-Type"); got != "text/html; charset=utf-8" {
			t.Fatalf("expected html content-type, got %q", got)
		}
	})
}

func TestStaticHandler_MissingAssetsAndAPI404(t *testing.T) {
	r, _ := setupStaticTestRouter(t)

	missingAssets := []string{
		"/apps/kpi/assets/not-found.js",
		"/assets/not-found.css",
		"/apps/kpi/missing.png",
		"/apps/kpi/other.html",
		"/apps/kpi/assets/app-abc123.js.br",
		"/apps/kpi/assets/app-abc123.js.gz",
		"/apps/kpi/../../etc/passwd",
		"/apps/kpi/assets/../../etc/passwd",
	}

	for _, p := range missingAssets {
		t.Run("missing_"+p, func(t *testing.T) {
			w := performRequest(r, http.MethodGet, p, map[string]string{
				"Accept-Encoding": "br, gzip",
			})
			if w.Code != http.StatusNotFound {
				t.Fatalf("path %s: expected 404, got %d", p, w.Code)
			}
			if cc := w.Header().Get("Cache-Control"); cc != "no-store" {
				t.Fatalf("path %s: expected Cache-Control=no-store, got %q", p, cc)
			}
		})
	}

	apiMissing := []string{
		"/api/unknown-endpoint",
		"/apps/kpi/api/unknown-endpoint",
	}
	for _, p := range apiMissing {
		t.Run("api404_"+p, func(t *testing.T) {
			w := performRequest(r, http.MethodGet, p, nil)
			if w.Code != http.StatusNotFound {
				t.Fatalf("path %s: expected 404, got %d", p, w.Code)
			}
			if cc := w.Header().Get("Cache-Control"); cc != "no-store" {
				t.Fatalf("path %s: expected Cache-Control=no-store, got %q", p, cc)
			}
			if !bytes.Contains(w.Body.Bytes(), []byte("Not Found")) {
				t.Fatalf("path %s: expected JSON Not Found, got %q", p, w.Body.String())
			}
		})
	}
}

func TestStaticHandler_ExistingAPIRoutesAndHEAD(t *testing.T) {
	r, _ := setupStaticTestRouter(t)

	for _, p := range []string{"/health", "/api/health", "/apps/kpi/api/health"} {
		w := performRequest(r, http.MethodGet, p, nil)
		if w.Code != http.StatusOK {
			t.Fatalf("path %s: expected 200, got %d", p, w.Code)
		}
	}

	// HEAD request on immutable asset
	w := performRequest(r, http.MethodHead, "/apps/kpi/assets/app-abc123.js", map[string]string{
		"Accept-Encoding": "br",
	})
	if w.Code != http.StatusOK {
		t.Fatalf("HEAD asset: expected 200, got %d", w.Code)
	}
	if w.Body.Len() != 0 {
		t.Fatalf("HEAD asset: expected empty body, got %d bytes", w.Body.Len())
	}
	if got := w.Header().Get("Content-Encoding"); got != "br" {
		t.Fatalf("HEAD asset: expected br, got %q", got)
	}

	// Non-GET/HEAD on static route returns 405 + no-store
	wPost := performRequest(r, http.MethodPost, "/apps/kpi/evaluations", nil)
	if wPost.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST static: expected 405, got %d", wPost.Code)
	}
	if cc := wPost.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("POST static: expected Cache-Control=no-store, got %q", cc)
	}

	// Favicon serves with image/x-icon
	wIco := performRequest(r, http.MethodGet, "/apps/kpi/favicon.ico", nil)
	if wIco.Code != http.StatusOK {
		t.Fatalf("favicon: expected 200, got %d", wIco.Code)
	}
	if ct := wIco.Header().Get("Content-Type"); ct != "image/x-icon" {
		t.Fatalf("favicon: expected image/x-icon, got %q", ct)
	}
}

func TestStaticHandler_ETagConditional304(t *testing.T) {
	r, _ := setupStaticTestRouter(t)

	w1 := performRequest(r, http.MethodGet, "/apps/kpi/assets/app-abc123.js", map[string]string{
		"Accept-Encoding": "br",
	})
	etagBr := w1.Header().Get("ETag")
	if etagBr == "" {
		t.Fatal("expected ETag on br response")
	}

	w2 := performRequest(r, http.MethodGet, "/apps/kpi/assets/app-abc123.js", map[string]string{
		"Accept-Encoding": "br",
		"If-None-Match":   etagBr,
	})
	if w2.Code != http.StatusNotModified {
		t.Fatalf("expected 304 for matching ETag, got %d", w2.Code)
	}

	// Same ETag with different encoding must NOT 304
	w3 := performRequest(r, http.MethodGet, "/apps/kpi/assets/app-abc123.js", map[string]string{
		"Accept-Encoding": "gzip",
		"If-None-Match":   etagBr,
	})
	if w3.Code != http.StatusOK {
		t.Fatalf("expected 200 for different encoding, got %d", w3.Code)
	}
}
