package static

import (
	"bytes"
	"compress/gzip"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestStaticPrecompressedAndSPAFallback(t *testing.T) {
	dir := t.TempDir()
	html := []byte("<!doctype html><html><body>whiteboard</body></html>")
	if err := os.WriteFile(filepath.Join(dir, "index.html"), html, 0o644); err != nil {
		t.Fatal(err)
	}
	// Write fake .br and real .gz sidecar files
	if err := os.WriteFile(filepath.Join(dir, "index.html.br"), []byte("FAKE_BROTLI_BYTES"), 0o644); err != nil {
		t.Fatal(err)
	}
	var gzBuf bytes.Buffer
	gw := gzip.NewWriter(&gzBuf)
	_, _ = gw.Write(html)
	_ = gw.Close()
	if err := os.WriteFile(filepath.Join(dir, "index.html.gz"), gzBuf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}

	h := NewHandler(dir)

	// 1. Plain request without Accept-Encoding
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("plain status = %d", rec.Code)
	}
	if rec.Header().Get("Content-Encoding") != "" {
		t.Fatalf("expected no Content-Encoding, got %q", rec.Header().Get("Content-Encoding"))
	}
	if rec.Header().Get("Vary") != "Accept-Encoding" {
		t.Fatalf("expected Vary: Accept-Encoding, got %q", rec.Header().Get("Vary"))
	}
	if !bytes.Equal(rec.Body.Bytes(), html) {
		t.Fatalf("unexpected plain body")
	}

	// 2. Brotli preferred over gzip
	recBr := httptest.NewRecorder()
	reqBr := httptest.NewRequest(http.MethodGet, "/boards/wb_123", nil)
	reqBr.Header.Set("Accept-Encoding", "gzip, deflate, br")
	h.ServeHTTP(recBr, reqBr)
	if recBr.Code != http.StatusOK || recBr.Header().Get("Content-Encoding") != "br" {
		t.Fatalf("expected br encoding on SPA fallback, code=%d enc=%q", recBr.Code, recBr.Header().Get("Content-Encoding"))
	}
	if recBr.Header().Get("Vary") != "Accept-Encoding" {
		t.Fatalf("missing Vary header on br response")
	}

	// 3. Gzip when br is disabled with q=0
	recGz := httptest.NewRecorder()
	reqGz := httptest.NewRequest(http.MethodGet, "/s/demo-token", nil)
	reqGz.Header.Set("Accept-Encoding", "br;q=0, gzip")
	h.ServeHTTP(recGz, reqGz)
	if recGz.Code != http.StatusOK || recGz.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected gzip encoding, code=%d enc=%q", recGz.Code, recGz.Header().Get("Content-Encoding"))
	}

	// 4. Path traversal blocked
	recTrav := httptest.NewRecorder()
	reqTrav := httptest.NewRequest(http.MethodGet, "/assets/%2e%2e/secret.txt", nil)
	h.ServeHTTP(recTrav, reqTrav)
	if recTrav.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on path traversal, got %d", recTrav.Code)
	}
}
