package static

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPrecompressedServingAndMIMETypes(t *testing.T) {
	dir := t.TempDir()
	assetsDir := filepath.Join(dir, "assets")
	if err := os.MkdirAll(assetsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html><html><body>esign</body></html>"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "index.html.br"), []byte("BR-INDEX"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "index.html.gz"), []byte("GZ-INDEX"), 0o644)
	_ = os.WriteFile(filepath.Join(assetsDir, "app.js"), []byte("console.log('esign')"), 0o644)
	_ = os.WriteFile(filepath.Join(assetsDir, "app.js.br"), []byte("BR-JS"), 0o644)

	h := NewHandler(dir)

	// Brotli index
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("Accept-Encoding", "gzip, deflate, br")
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK || rr.Header().Get("Content-Encoding") != "br" || !strings.Contains(rr.Header().Get("Content-Type"), "text/html") {
		t.Fatalf("expected br html, got code=%d enc=%s ct=%s", rr.Code, rr.Header().Get("Content-Encoding"), rr.Header().Get("Content-Type"))
	}

	// Gzip index
	req2 := httptest.NewRequest(http.MethodGet, "/verify", nil)
	req2.Header.Set("Accept-Encoding", "gzip")
	rr2 := httptest.NewRecorder()
	h.ServeHTTP(rr2, req2)
	if rr2.Code != http.StatusOK || rr2.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected gzip html on SPA route, got code=%d enc=%s", rr2.Code, rr2.Header().Get("Content-Encoding"))
	}

	// JS asset MIME type
	req3 := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
	req3.Header.Set("Accept-Encoding", "br")
	rr3 := httptest.NewRecorder()
	h.ServeHTTP(rr3, req3)
	if rr3.Code != http.StatusOK || !strings.HasPrefix(rr3.Header().Get("Content-Type"), "application/javascript") {
		t.Fatalf("expected application/javascript MIME, got code=%d ct=%s", rr3.Code, rr3.Header().Get("Content-Type"))
	}
}
