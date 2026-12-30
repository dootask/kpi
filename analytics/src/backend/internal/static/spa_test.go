package static

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestSPAHandlerPrecompressedAndTraversal(t *testing.T) {
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>raw</html>"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "index.html.br"), []byte("brotli-bytes"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "index.html.gz"), []byte("gzip-bytes"), 0o644)

	h := NewHandler(dir)

	// Brotli preferred
	reqBr := httptest.NewRequest(http.MethodGet, "/apps/analytics/", nil)
	reqBr.Header.Set("Accept-Encoding", "gzip, deflate, br")
	recBr := httptest.NewRecorder()
	h.ServeHTTP(recBr, reqBr)
	if recBr.Code != http.StatusOK || recBr.Header().Get("Content-Encoding") != "br" || recBr.Body.String() != "brotli-bytes" {
		t.Fatalf("expected br response, got code=%d enc=%q body=%q", recBr.Code, recBr.Header().Get("Content-Encoding"), recBr.Body.String())
	}

	// Gzip fallback
	reqGz := httptest.NewRequest(http.MethodGet, "/p/shr_123", nil)
	reqGz.Header.Set("Accept-Encoding", "gzip")
	recGz := httptest.NewRecorder()
	h.ServeHTTP(recGz, reqGz)
	if recGz.Code != http.StatusOK || recGz.Header().Get("Content-Encoding") != "gzip" || recGz.Body.String() != "gzip-bytes" {
		t.Fatalf("expected gz SPA fallback for /p/*, got code=%d enc=%q", recGz.Code, recGz.Header().Get("Content-Encoding"))
	}

	// Path traversal blocked
	reqBad := httptest.NewRequest(http.MethodGet, "/apps/analytics/..%2f..%2fetc/passwd", nil)
	recBad := httptest.NewRecorder()
	h.ServeHTTP(recBad, reqBad)
	if recBad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on path traversal, got %d", recBad.Code)
	}
}
