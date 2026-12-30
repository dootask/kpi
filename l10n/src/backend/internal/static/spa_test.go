package static

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestPrecompressedServingAndQValues(t *testing.T) {
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>plain</html>"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "index.html.br"), []byte("br-bytes"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "index.html.gz"), []byte("gz-bytes"), 0o644)

	h := NewHandler(dir)

	// 1. Plain identity
	req := httptest.NewRequest("GET", "/", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Encoding") != "" || rec.Body.String() != "<html>plain</html>" {
		t.Fatalf("plain serve mismatch: code=%d enc=%q body=%q", rec.Code, rec.Header().Get("Content-Encoding"), rec.Body.String())
	}

	// 2. Brotli preferred over gzip
	req = httptest.NewRequest("GET", "/", nil)
	req.Header.Set("Accept-Encoding", "gzip, deflate, br")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Header().Get("Content-Encoding") != "br" || rec.Body.String() != "br-bytes" {
		t.Fatalf("br serve mismatch: enc=%q body=%q", rec.Header().Get("Content-Encoding"), rec.Body.String())
	}

	// 3. br;q=0 falls back to gzip
	req = httptest.NewRequest("GET", "/", nil)
	req.Header.Set("Accept-Encoding", "br;q=0, gzip;q=1")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Header().Get("Content-Encoding") != "gzip" || rec.Body.String() != "gz-bytes" {
		t.Fatalf("gzip fallback mismatch: enc=%q body=%q", rec.Header().Get("Content-Encoding"), rec.Body.String())
	}
}
