package static

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestServePrecompressedAndRejectTraversal(t *testing.T) {
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>raw</html>"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "index.html.br"), []byte("br-bytes"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "index.html.gz"), []byte("gz-bytes"), 0o644)

	h := NewHandler(dir)

	// Brotli preferred
	req := httptest.NewRequest(http.MethodGet, "/apps/errors/", nil)
	req.Header.Set("Accept-Encoding", "gzip, deflate, br")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 || rec.Header().Get("Content-Encoding") != "br" || rec.Body.String() != "br-bytes" {
		t.Fatalf("expected br response, got code=%d enc=%q body=%q", rec.Code, rec.Header().Get("Content-Encoding"), rec.Body.String())
	}

	// Gzip fallback
	req2 := httptest.NewRequest(http.MethodGet, "/apps/errors/", nil)
	req2.Header.Set("Accept-Encoding", "gzip")
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != 200 || rec2.Header().Get("Content-Encoding") != "gzip" || rec2.Body.String() != "gz-bytes" {
		t.Fatalf("expected gz response, got code=%d enc=%q", rec2.Code, rec2.Header().Get("Content-Encoding"))
	}

	// Path traversal rejected
	req3 := httptest.NewRequest(http.MethodGet, "/apps/errors/%2e%2e/etc/passwd", nil)
	rec3 := httptest.NewRecorder()
	h.ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on path traversal, got %d", rec3.Code)
	}
}
