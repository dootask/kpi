package httpapi

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dootask/pdf-tools/internal/auth"
	"github.com/dootask/pdf-tools/internal/config"
	"github.com/dootask/pdf-tools/internal/db"
	"github.com/dootask/pdf-tools/internal/pdfops"
	"github.com/dootask/pdf-tools/internal/repo"
)

func makeTestPDF(pages int) []byte {
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
	var offsets []int
	addObj := func(body string) {
		id := len(offsets) + 1
		offsets = append(offsets, buf.Len())
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", id, body)
	}
	kids := make([]string, 0, pages)
	for i := 0; i < pages; i++ {
		kids = append(kids, fmt.Sprintf("%d 0 R", 4+i*2))
	}
	addObj("<< /Type /Catalog /Pages 2 0 R >>")
	addObj(fmt.Sprintf("<< /Type /Pages /Kids [ %s ] /Count %d >>", strings.Join(kids, " "), pages))
	addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
	pad := strings.Repeat("BT /F1 12 Tf 72 700 Td (HTTP API PDF test stream) Tj ET\n", 40)
	for i := 0; i < pages; i++ {
		addObj(fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>", 5+i*2))
		addObj(fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(pad), pad))
	}
	xref := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n0000000000 65535 f \n", len(offsets)+1)
	for _, off := range offsets {
		fmt.Fprintf(&buf, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets)+1, xref)
	return buf.Bytes()
}

func setupTestServer(t *testing.T) (*Server, string) {
	t.Helper()
	tmpDir := t.TempDir()
	staticDir := filepath.Join(tmpDir, "public")
	if err := os.MkdirAll(filepath.Join(staticDir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}

	indexHTML := []byte("<!doctype html><html><body>PDF Tools SPA</body></html>")
	if err := os.WriteFile(filepath.Join(staticDir, "index.html"), indexHTML, 0o644); err != nil {
		t.Fatal(err)
	}
	var gzBuf bytes.Buffer
	gzw := gzip.NewWriter(&gzBuf)
	_, _ = gzw.Write(indexHTML)
	_ = gzw.Close()
	if err := os.WriteFile(filepath.Join(staticDir, "index.html.gz"), gzBuf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	// Simulated precompressed .br file to verify negotiation header behavior
	if err := os.WriteFile(filepath.Join(staticDir, "index.html.br"), []byte("br-payload"), 0o644); err != nil {
		t.Fatal(err)
	}

	cfg := &config.Config{
		Port:        "3000",
		DataDir:     tmpDir,
		DBPath:      filepath.Join(tmpDir, "test.db"),
		StaticDir:   staticDir,
		Version:     "0.1.0",
		MaxUploadMB: 50,
	}
	database, err := db.Open(cfg.DBPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })

	verifier := func(_ context.Context, token string) (*auth.User, error) {
		switch token {
		case "dta_admin":
			return &auth.User{
				UserID:        1,
				Nickname:      "Admin User",
				Avatar:        "uploads/avatar/1.png",
				IsSystemAdmin: true,
			}, nil
		case "dta_member":
			return &auth.User{
				UserID:        2,
				Nickname:      "Member User",
				Avatar:        "https://cdn.example.com/2.png",
				IsSystemAdmin: false,
			}, nil
		default:
			return nil, nil
		}
	}

	srv := NewServer(cfg, database, auth.NewAuthenticator(cfg, verifier))
	return srv, tmpDir
}

func TestAuthAndHealth(t *testing.T) {
	srv, _ := setupTestServer(t)

	// Health is public
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for /api/health, got %d", rec.Code)
	}

	// /api/me rejects missing token AND ignores spoofed x-user-id
	req = httptest.NewRequest(http.MethodGet, "/api/me", nil)
	req.Header.Set("x-user-id", "1")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without Bearer token, got %d", rec.Code)
	}

	// /api/me succeeds with valid Bearer token and normalizes avatar
	req = httptest.NewRequest(http.MethodGet, "/api/me", nil)
	req.Header.Set("Authorization", "Bearer dta_admin")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 with valid Bearer token, got %d: %s", rec.Code, rec.Body.String())
	}
	var payload struct {
		User auth.User `json:"user"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload.User.UserID != 1 || !payload.User.IsAdmin || payload.User.Avatar != "/uploads/avatar/1.png" {
		t.Fatalf("unexpected user payload: %+v", payload.User)
	}
}

func TestPresetsAndHistoryLifecycle(t *testing.T) {
	srv, _ := setupTestServer(t)

	// Seeded team presets should be visible to regular member
	req := httptest.NewRequest(http.MethodGet, "/api/presets", nil)
	req.Header.Set("Authorization", "Bearer dta_member")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("list presets failed: %d", rec.Code)
	}
	var listRes struct {
		Items []repo.WatermarkPreset `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &listRes)
	if len(listRes.Items) < 3 {
		t.Fatalf("expected at least 3 seeded team presets, got %d", len(listRes.Items))
	}

	// Member cannot create team preset
	teamBody := `{"scope":"team","name":"Forbidden Team","kind":"text","textContent":"No"}`
	req = httptest.NewRequest(http.MethodPost, "/api/presets", strings.NewReader(teamBody))
	req.Header.Set("Authorization", "Bearer dta_member")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for member creating team preset, got %d", rec.Code)
	}

	// Member can create personal preset
	personalBody := `{"scope":"personal","name":"My Stamp","kind":"text","textContent":"内部审阅","fontSize":30,"color":"#347D1A","opacity":0.2,"rotation":-30,"layout":"tile"}`
	req = httptest.NewRequest(http.MethodPost, "/api/presets", strings.NewReader(personalBody))
	req.Header.Set("Authorization", "Bearer dta_member")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 for personal preset, got %d: %s", rec.Code, rec.Body.String())
	}
	var created repo.WatermarkPreset
	_ = json.Unmarshal(rec.Body.Bytes(), &created)

	// Record local history and then clear
	histBody := `{"operation":"watermark","executionMode":"local","fileName":"proposal.pdf","fileSize":12345,"outputSize":13000,"pageCount":4,"durationMs":42,"status":"success","summary":"tile"}`
	req = httptest.NewRequest(http.MethodPost, "/api/history", strings.NewReader(histBody))
	req.Header.Set("Authorization", "Bearer dta_member")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 for history, got %d", rec.Code)
	}

	req = httptest.NewRequest(http.MethodDelete, "/api/history", nil)
	req.Header.Set("Authorization", "Bearer dta_member")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 clearing history, got %d", rec.Code)
	}
}

func TestPDFEndpointsOverHTTP(t *testing.T) {
	srv, _ := setupTestServer(t)
	sample := makeTestPDF(2)

	// 1. Optimize
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, _ := mw.CreateFormFile("file", "deck.pdf")
	_, _ = fw.Write(sample)
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/pdf/optimize", &body)
	req.Header.Set("Authorization", "Bearer dta_member")
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("optimize failed: %d %s", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("X-Original-Size") == "" || rec.Header().Get("X-Optimized-Size") == "" {
		t.Fatalf("missing optimization headers")
	}
	if !pdfops.IsPDFBytes(rec.Body.Bytes()) {
		t.Fatalf("response is not a valid PDF")
	}

	// 2. Inspect
	body.Reset()
	mw = multipart.NewWriter(&body)
	fw, _ = mw.CreateFormFile("file", "deck.pdf")
	_, _ = fw.Write(sample)
	_ = mw.Close()

	req = httptest.NewRequest(http.MethodPost, "/api/pdf/inspect", &body)
	req.Header.Set("Authorization", "Bearer dta_member")
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("inspect failed: %d %s", rec.Code, rec.Body.String())
	}
	var ins pdfops.InspectResult
	if err := json.Unmarshal(rec.Body.Bytes(), &ins); err != nil {
		t.Fatal(err)
	}
	if ins.PageCount != 2 || !ins.ValidRelaxed {
		t.Fatalf("unexpected inspect response: %+v", ins)
	}
}

func TestStaticPrecompressionAndSPAFallback(t *testing.T) {
	srv, _ := setupTestServer(t)

	// Uncompressed
	req := httptest.NewRequest(http.MethodGet, "/watermark", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Encoding") != "" {
		t.Fatalf("expected plain 200 SPA fallback, got code=%d enc=%q", rec.Code, rec.Header().Get("Content-Encoding"))
	}
	if !strings.Contains(rec.Header().Get("Vary"), "Accept-Encoding") {
		t.Fatalf("missing Vary: Accept-Encoding header")
	}

	// Gzip
	req = httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected gzip 200, got code=%d enc=%q", rec.Code, rec.Header().Get("Content-Encoding"))
	}
	gr, err := gzip.NewReader(rec.Body)
	if err != nil {
		t.Fatal(err)
	}
	plain, _ := io.ReadAll(gr)
	_ = gr.Close()
	if !strings.Contains(string(plain), "PDF Tools SPA") {
		t.Fatalf("unexpected gzip content: %q", string(plain))
	}

	// Brotli preferred over gzip
	req = httptest.NewRequest(http.MethodGet, "/apps/pdf-tools/", nil)
	req.Header.Set("Accept-Encoding", "gzip, deflate, br")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Encoding") != "br" {
		t.Fatalf("expected br 200, got code=%d enc=%q", rec.Code, rec.Header().Get("Content-Encoding"))
	}
}

func TestSignaturesAndNewHistoryOps(t *testing.T) {
	srv, _ := setupTestServer(t)

	// Create a personal signature as member (user 2)
	sigBody := `{"name":"My Signature","kind":"draw","imageDataUrl":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="}`
	req := httptest.NewRequest(http.MethodPost, "/api/signatures", strings.NewReader(sigBody))
	req.Header.Set("Authorization", "Bearer dta_member")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 creating signature, got %d: %s", rec.Code, rec.Body.String())
	}
	var created repo.SignaturePreset
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}

	// Admin (user 1) must NOT see or delete member's personal signature
	req = httptest.NewRequest(http.MethodGet, "/api/signatures", nil)
	req.Header.Set("Authorization", "Bearer dta_admin")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	var adminList struct {
		Items []repo.SignaturePreset `json:"items"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &adminList)
	if len(adminList.Items) != 0 {
		t.Fatalf("expected 0 signatures for user 1, got %d", len(adminList.Items))
	}

	req = httptest.NewRequest(http.MethodDelete, "/api/signatures/"+created.ID, nil)
	req.Header.Set("Authorization", "Bearer dta_admin")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 deleting another user's signature, got %d", rec.Code)
	}

	// Member can delete own signature
	req = httptest.NewRequest(http.MethodDelete, "/api/signatures/"+created.ID, nil)
	req.Header.Set("Authorization", "Bearer dta_member")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 deleting own signature, got %d", rec.Code)
	}

	// Verify new operation types are accepted in /api/history
	for _, op := range []string{"sign", "header_footer", "extract_text", "redact", "batch_watermark", "batch_optimize", "metadata"} {
		body := fmt.Sprintf(`{"operation":%q,"executionMode":"local","fileName":"doc.pdf","fileSize":1024,"outputSize":1024,"pageCount":2,"durationMs":15,"status":"success"}`, op)
		req = httptest.NewRequest(http.MethodPost, "/api/history", strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer dta_member")
		rec = httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("expected 201 for history op=%s, got %d: %s", op, rec.Code, rec.Body.String())
		}
	}
}
