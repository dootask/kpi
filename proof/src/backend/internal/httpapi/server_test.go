package httpapi_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/dootask/proof/internal/auth"
	"github.com/dootask/proof/internal/config"
	"github.com/dootask/proof/internal/coords"
	"github.com/dootask/proof/internal/db"
	"github.com/dootask/proof/internal/httpapi"
	"github.com/dootask/proof/internal/model"
	"github.com/dootask/proof/internal/repo"
	"github.com/dootask/proof/internal/static"
)

type testEnv struct {
	srv     *httpapi.Server
	repo    *repo.Repo
	cfg     *config.Config
	dataDir string
}

func newTestEnv(t *testing.T, maxFileMB, quotaMB int64) *testEnv {
	t.Helper()
	dir := t.TempDir()
	staticDir := filepath.Join(dir, "public")
	_ = os.MkdirAll(filepath.Join(staticDir, "assets"), 0o755)
	_ = os.WriteFile(filepath.Join(staticDir, "index.html"), []byte("<!doctype html><html><body>proof</body></html>"), 0o644)
	_ = os.WriteFile(filepath.Join(staticDir, "assets", "app.js"), []byte("console.log('proof');"), 0o644)

	cfg := &config.Config{
		Port:             "0",
		DataDir:          dir,
		StaticDir:        staticDir,
		AppSecret:        "test-secret-key-proof-010",
		Version:          "0.1.0",
		AdminUserIDs:     []int64{1},
		MaxFileMB:        maxFileMB,
		MaxVideoMB:       maxFileMB,
		WorkspaceQuotaMB: quotaMB,
		SkipSeed:         true,
	}
	sqlDB, err := db.Open(dir)
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok-admin":
			return &model.User{ID: 1, Nickname: "Alice Lead", IsSystemAdmin: true, IsAdmin: true, DepartmentIDs: []int{10}}, nil
		case "tok-reviewer":
			return &model.User{ID: 2, Nickname: "Bob Reviewer", DepartmentIDs: []int{10}}, nil
		case "tok-outsider":
			return &model.User{ID: 99, Nickname: "Eve Outsider", DepartmentIDs: []int{99}}, nil
		default:
			return nil, fmt.Errorf("invalid token")
		}
	}
	authenticator := auth.NewAuthenticator(cfg, verifier)
	r := repo.New(sqlDB, cfg)
	srv := httpapi.NewServer(cfg, authenticator, r, static.NewHandler(staticDir))
	return &testEnv{srv: srv, repo: r, cfg: cfg, dataDir: dir}
}

func (e *testEnv) doJSON(t *testing.T, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, rdr)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	return rec
}

func makePNGBytes(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{15, 118, 110, 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func makeRotatedPDFBytes() []byte {
	return []byte("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /CropBox [36 48 631 890] /Rotate 90 >>\nendobj\n%%EOF\n")
}

func makeMP4Bytes(size int) []byte {
	if size < 32 {
		size = 32
	}
	b := make([]byte, size)
	copy(b[0:12], []byte{0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'})
	return b
}

func (e *testEnv) createProject(t *testing.T, name string) string {
	t.Helper()
	rec := e.doJSON(t, "POST", "/api/projects", "tok-admin", map[string]any{
		"name":              name,
		"department_ids":    []int{10},
		"watermark_enabled": true,
		"watermark_text":    "CONFIDENTIAL",
		"download_policy":   "internal_only",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create project failed: %d %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Project model.Project `json:"project"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	return resp.Project.ID
}

func (e *testEnv) uploadFile(t *testing.T, projectID, attachAssetID, filename, mimeType string, raw []byte, extraComplete map[string]any) (model.Asset, model.Version) {
	t.Helper()
	sum := sha256.Sum256(raw)
	rec := e.doJSON(t, "POST", "/api/uploads/init", "tok-admin", map[string]any{
		"project_id":      projectID,
		"asset_id":        attachAssetID,
		"filename":        filename,
		"mime_type":       mimeType,
		"total_size":      len(raw),
		"chunk_size":      max(64, len(raw)/2),
		"expected_sha256": hex.EncodeToString(sum[:]),
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload init failed: %d %s", rec.Code, rec.Body.String())
	}
	var initResp struct {
		Session model.UploadSession `json:"session"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &initResp)
	sess := initResp.Session
	for i := 0; i < sess.TotalChunks; i++ {
		start := int64(i) * sess.ChunkSize
		end := start + sess.ChunkSize
		if end > int64(len(raw)) {
			end = int64(len(raw))
		}
		req := httptest.NewRequest("PUT", fmt.Sprintf("/api/uploads/%s/chunks/%d", sess.ID, i), bytes.NewReader(raw[start:end]))
		req.Header.Set("Authorization", "Bearer tok-admin")
		cRec := httptest.NewRecorder()
		e.srv.ServeHTTP(cRec, req)
		if cRec.Code != http.StatusOK {
			t.Fatalf("chunk %d failed: %d %s", i, cRec.Code, cRec.Body.String())
		}
	}
	completeBody := map[string]any{"attach_asset_id": attachAssetID}
	for k, v := range extraComplete {
		completeBody[k] = v
	}
	compRec := e.doJSON(t, "POST", "/api/uploads/"+sess.ID+"/complete", "tok-admin", completeBody)
	if compRec.Code != http.StatusOK {
		t.Fatalf("complete failed: %d %s", compRec.Code, compRec.Body.String())
	}
	var compResp struct {
		Asset   model.Asset   `json:"asset"`
		Version model.Version `json:"version"`
	}
	_ = json.Unmarshal(compRec.Body.Bytes(), &compResp)
	return compResp.Asset, compResp.Version
}

// Blocking Case 1: Rotated 90° PDF annotation normalized coordinates stay at exact origin after zoom & reopen.
func TestBlocking1_Rotated90PDFAnnotationRoundTrip(t *testing.T) {
	env := newTestEnv(t, 200, 2048)
	pid := env.createProject(t, "PDF Campaign")
	_, ver := env.uploadFile(t, pid, "", "spread_rot90.pdf", "application/pdf", makeRotatedPDFBytes(), nil)

	cb := coords.CropBox{36, 48, 631, 890}
	vpW, vpH := coords.ViewportDimensions(cb, 90, 1.25)
	origX, origY := 312.5, 224.0
	nx, ny := coords.ViewportToCanonical(origX, origY, vpW, vpH)

	createRec := env.doJSON(t, "POST", "/api/versions/"+ver.ID+"/annotations", "tok-admin", map[string]any{
		"visibility":   "external",
		"shape_type":   "point",
		"page_num":     1,
		"x":            nx,
		"y":            ny,
		"pdf_rotation": 90,
		"pdf_crop_box": []float64{36, 48, 631, 890},
		"body":         "Check rotated 90° bleed margin",
	})
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create annotation failed: %d %s", createRec.Code, createRec.Body.String())
	}

	// Simulate close & reopen by re-fetching from HTTP API
	listRec := env.doJSON(t, "GET", "/api/versions/"+ver.ID+"/annotations", "tok-admin", nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list annotations failed: %d", listRec.Code)
	}
	var listResp struct {
		Annotations []model.Annotation `json:"annotations"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if len(listResp.Annotations) != 1 {
		t.Fatalf("expected 1 annotation, got %d", len(listResp.Annotations))
	}
	got := listResp.Annotations[0]
	if got.PDFRotation != 90 || len(got.PDFCropBox) != 4 {
		t.Fatalf("expected rotation=90 and 4-element crop_box, got rot=%d crop=%v", got.PDFRotation, got.PDFCropBox)
	}

	// Re-project at 2.0x then back to 1.25x
	vpW2, vpH2 := coords.ViewportDimensions(cb, got.PDFRotation, 2.0)
	vx2, vy2 := coords.CanonicalToViewport(got.X, got.Y, vpW2, vpH2)
	reNX, reNY := coords.ViewportToCanonical(vx2, vy2, vpW2, vpH2)
	backX, backY := coords.CanonicalToViewport(reNX, reNY, vpW, vpH)
	if math.Abs(backX-origX) > 1e-6 || math.Abs(backY-origY) > 1e-6 {
		t.Fatalf("rotated 90° PDF annotation drifted: got (%v,%v), want (%v,%v)", backX, backY, origX, origY)
	}
}

// Blocking Case 2: Video trimmed shorter in v2 carries over open annotations preserving old timestamp & setting needs_reposition.
func TestBlocking2_VideoShortenedCarryOverMismatch(t *testing.T) {
	env := newTestEnv(t, 200, 2048)
	pid := env.createProject(t, "Motion Cutdowns")

	asset, v1 := env.uploadFile(t, pid, "", "promo_cut_v1.mp4", "video/mp4", makeMP4Bytes(4096), map[string]any{
		"duration_ms": 30000,
		"width":       1920,
		"height":      1080,
	})
	t0, t1 := int64(21500), int64(26000)
	rec := env.doJSON(t, "POST", "/api/versions/"+v1.ID+"/annotations", "tok-admin", map[string]any{
		"visibility":    "external",
		"shape_type":    "rect",
		"x":             0.2,
		"y":             0.3,
		"w":             0.4,
		"h":             0.2,
		"time_start_ms": t0,
		"time_end_ms":   t1,
		"body":          "Fix end-card CTA typography at 0:21.5–0:26.0",
		"is_blocking":   true,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create video annotation failed: %d %s", rec.Code, rec.Body.String())
	}

	// Upload shorter v2 (15s) with carry_over_open=true
	_, v2 := env.uploadFile(t, pid, asset.ID, "promo_cut_v2.mp4", "video/mp4", makeMP4Bytes(2048), map[string]any{
		"duration_ms":     15000,
		"width":           1920,
		"height":          1080,
		"carry_over_open": true,
	})

	listRec := env.doJSON(t, "GET", "/api/versions/"+v2.ID+"/annotations", "tok-admin", nil)
	var listResp struct {
		Annotations []model.Annotation `json:"annotations"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if len(listResp.Annotations) != 1 {
		t.Fatalf("expected 1 carried annotation on v2, got %d", len(listResp.Annotations))
	}
	ann := listResp.Annotations[0]
	if ann.Status != "open" {
		t.Fatalf("carried annotation must remain open, got %q", ann.Status)
	}
	if ann.TimeStartMS == nil || *ann.TimeStartMS != 21500 || ann.TimeEndMS == nil || *ann.TimeEndMS != 26000 {
		t.Fatalf("expected preserved original timestamps 21500..26000, got %v..%v", ann.TimeStartMS, ann.TimeEndMS)
	}
	if !ann.NeedsReposition || ann.RepositionReason != "duration_shorter" {
		t.Fatalf("expected needs_reposition=true reason=duration_shorter, got %v %q", ann.NeedsReposition, ann.RepositionReason)
	}
}

// Blocking Case 3: External share view & exports strictly exclude internal annotations AND internal counts (zero leakage).
func TestBlocking3_ExternalShareZeroInternalLeakage(t *testing.T) {
	env := newTestEnv(t, 200, 2048)
	pid := env.createProject(t, "Confidential Launch")
	_, ver := env.uploadFile(t, pid, "", "poster_v1.png", "image/png", makePNGBytes(400, 300), nil)

	// 2 internal annotations + 1 external annotation
	env.doJSON(t, "POST", "/api/versions/"+ver.ID+"/annotations", "tok-admin", map[string]any{
		"visibility": "internal", "shape_type": "point", "x": 0.1, "y": 0.1,
		"body": "SECRET_INTERNAL_LEGAL_NOTE_ALPHA",
	})
	env.doJSON(t, "POST", "/api/versions/"+ver.ID+"/annotations", "tok-admin", map[string]any{
		"visibility": "internal", "shape_type": "point", "x": 0.2, "y": 0.2,
		"body": "SECRET_INTERNAL_BUDGET_BETA",
	})
	env.doJSON(t, "POST", "/api/versions/"+ver.ID+"/annotations", "tok-admin", map[string]any{
		"visibility": "external", "shape_type": "point", "x": 0.5, "y": 0.5,
		"body": "PUBLIC_CLIENT_VISIBLE_NOTE",
	})

	// Create round + external share link
	rndRec := env.doJSON(t, "POST", "/api/rounds", "tok-admin", map[string]any{
		"version_id": ver.ID, "name": "External Client Review", "stage": "external",
	})
	var rndResp struct {
		Round model.ReviewRound `json:"round"`
	}
	_ = json.Unmarshal(rndRec.Body.Bytes(), &rndResp)

	shareRec := env.doJSON(t, "POST", "/api/share-links", "tok-admin", map[string]any{
		"round_id": rndResp.Round.ID, "label": "Client Link", "allow_comment": true,
	})
	var shareResp struct {
		ShareLink model.ShareLink `json:"share_link"`
	}
	_ = json.Unmarshal(shareRec.Body.Bytes(), &shareResp)
	token := shareResp.ShareLink.RawToken

	// Check detail, annotations list, JSON export, and CSV export
	for _, endpoint := range []string{
		"/api/public/share/" + token,
		"/api/public/share/" + token + "/annotations",
		"/api/public/share/" + token + "/export?format=json",
		"/api/public/share/" + token + "/export",
	} {
		rec := env.doJSON(t, "GET", endpoint, "", nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s returned %d: %s", endpoint, rec.Code, rec.Body.String())
		}
		raw := rec.Body.String()
		if strings.Contains(raw, "SECRET_INTERNAL_") || strings.Contains(raw, "internal_count") {
			t.Fatalf("LEAK DETECTED in %s: %s", endpoint, raw)
		}
		if !strings.Contains(raw, "PUBLIC_CLIENT_VISIBLE_NOTE") {
			t.Fatalf("expected external note in %s", endpoint)
		}
	}

	// Verify exact counts in detail & JSON export equal 1 (NOT 3)
	detailRec := env.doJSON(t, "GET", "/api/public/share/"+token, "", nil)
	var detail struct {
		Annotations []model.Annotation `json:"annotations"`
		Summary     struct {
			TotalAnnotations int `json:"total_annotations"`
			OpenAnnotations  int `json:"open_annotations"`
		} `json:"summary"`
	}
	_ = json.Unmarshal(detailRec.Body.Bytes(), &detail)
	if len(detail.Annotations) != 1 || detail.Summary.TotalAnnotations != 1 || detail.Summary.OpenAnnotations != 1 {
		t.Fatalf("expected strictly 1 external annotation in summary, got len=%d total=%d open=%d",
			len(detail.Annotations), detail.Summary.TotalAnnotations, detail.Summary.OpenAnnotations)
	}
}

// Blocking Case 4: Resumable upload & concurrent/duplicate complete on the same session NEVER creates two versions.
func TestBlocking4_ResumableUploadIdempotentComplete(t *testing.T) {
	env := newTestEnv(t, 200, 2048)
	pid := env.createProject(t, "Resumable Upload Test")
	raw := makePNGBytes(300, 200)
	sum := sha256.Sum256(raw)
	chunkSize := int64(len(raw)/3 + 1)

	initRec := env.doJSON(t, "POST", "/api/uploads/init", "tok-admin", map[string]any{
		"project_id":      pid,
		"filename":        "banner_v1.png",
		"mime_type":       "image/png",
		"total_size":      len(raw),
		"chunk_size":      chunkSize,
		"expected_sha256": hex.EncodeToString(sum[:]),
	})
	var initResp struct {
		Session model.UploadSession `json:"session"`
	}
	_ = json.Unmarshal(initRec.Body.Bytes(), &initResp)
	sess := initResp.Session

	// Upload chunk 0, simulate disconnect, inspect session to resume, upload remaining chunks
	putChunk := func(i int) {
		start := int64(i) * sess.ChunkSize
		end := min(start+sess.ChunkSize, int64(len(raw)))
		req := httptest.NewRequest("PUT", fmt.Sprintf("/api/uploads/%s/chunks/%d", sess.ID, i), bytes.NewReader(raw[start:end]))
		req.Header.Set("Authorization", "Bearer tok-admin")
		rec := httptest.NewRecorder()
		env.srv.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("chunk %d failed: %d %s", i, rec.Code, rec.Body.String())
		}
	}
	putChunk(0)
	statusRec := env.doJSON(t, "GET", "/api/uploads/"+sess.ID, "tok-admin", nil)
	var statusResp struct {
		Session model.UploadSession `json:"session"`
	}
	_ = json.Unmarshal(statusRec.Body.Bytes(), &statusResp)
	if len(statusResp.Session.ReceivedChunks) != 1 || statusResp.Session.ReceivedChunks[0] != 0 {
		t.Fatalf("expected chunk 0 recorded for resume, got %v", statusResp.Session.ReceivedChunks)
	}
	for i := 1; i < sess.TotalChunks; i++ {
		putChunk(i)
	}

	// Fire 5 concurrent complete calls on the exact same session
	var wg sync.WaitGroup
	versionIDs := make([]string, 5)
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			rec := env.doJSON(t, "POST", "/api/uploads/"+sess.ID+"/complete", "tok-admin", map[string]any{})
			if rec.Code != http.StatusOK {
				t.Errorf("concurrent complete #%d failed: %d %s", idx, rec.Code, rec.Body.String())
				return
			}
			var resp struct {
				Version model.Version `json:"version"`
			}
			_ = json.Unmarshal(rec.Body.Bytes(), &resp)
			versionIDs[idx] = resp.Version.ID
		}(i)
	}
	wg.Wait()

	for i := 1; i < len(versionIDs); i++ {
		if versionIDs[i] == "" || versionIDs[i] != versionIDs[0] {
			t.Fatalf("idempotent complete produced mismatching versions: %v", versionIDs)
		}
	}

	// Confirm strictly 1 asset and 1 version exist
	assetsRec := env.doJSON(t, "GET", "/api/assets?project_id="+pid, "tok-admin", nil)
	var aResp struct {
		Assets []model.Asset `json:"assets"`
	}
	_ = json.Unmarshal(assetsRec.Body.Bytes(), &aResp)
	if len(aResp.Assets) != 1 || aResp.Assets[0].LatestVersionNum != 1 {
		t.Fatalf("expected strictly 1 asset with 1 version, got %+v", aResp.Assets)
	}

	// Also verify naming suggestion for v2 without overwriting v1
	init2 := env.doJSON(t, "POST", "/api/uploads/init", "tok-admin", map[string]any{
		"project_id": pid,
		"filename":   "banner_v2.png",
		"mime_type":  "image/png",
		"total_size": len(raw),
	})
	var init2Resp struct {
		Session model.UploadSession `json:"session"`
	}
	_ = json.Unmarshal(init2.Body.Bytes(), &init2Resp)
	if init2Resp.Session.SuggestedAssetID != aResp.Assets[0].ID || init2Resp.Session.SuggestedNextVer != 2 {
		t.Fatalf("expected version suggestion asset=%s nextVer=2, got %+v", aResp.Assets[0].ID, init2Resp.Session)
	}
}

// Blocking Case 5: Revoking a share link IMMEDIATELY blocks subsequent media Range and annotation requests (410/403).
func TestBlocking5_ShareRevocationBlocksMediaRangeAndAnnotations(t *testing.T) {
	env := newTestEnv(t, 200, 2048)
	pid := env.createProject(t, "Revocation Test")
	_, ver := env.uploadFile(t, pid, "", "clip_v1.mp4", "video/mp4", makeMP4Bytes(4096), map[string]any{"duration_ms": 10000})

	rndRec := env.doJSON(t, "POST", "/api/rounds", "tok-admin", map[string]any{
		"version_id": ver.ID, "name": "External Video Check", "stage": "external",
	})
	var rndResp struct {
		Round model.ReviewRound `json:"round"`
	}
	_ = json.Unmarshal(rndRec.Body.Bytes(), &rndResp)

	shareRec := env.doJSON(t, "POST", "/api/share-links", "tok-admin", map[string]any{
		"round_id": rndResp.Round.ID, "label": "Agency Preview", "allow_comment": true,
	})
	var shareResp struct {
		ShareLink model.ShareLink `json:"share_link"`
	}
	_ = json.Unmarshal(shareRec.Body.Bytes(), &shareResp)
	token := shareResp.ShareLink.RawToken

	// Before revoke: Range request returns 206 Partial Content & annotations returns 200 OK
	reqRange := httptest.NewRequest("GET", "/api/public/share/"+token+"/media", nil)
	reqRange.Header.Set("Range", "bytes=0-127")
	recRange := httptest.NewRecorder()
	env.srv.ServeHTTP(recRange, reqRange)
	if recRange.Code != http.StatusPartialContent || recRange.Body.Len() != 128 {
		t.Fatalf("expected 206 with 128 bytes before revoke, got %d len=%d", recRange.Code, recRange.Body.Len())
	}
	recAnn := env.doJSON(t, "GET", "/api/public/share/"+token+"/annotations", "", nil)
	if recAnn.Code != http.StatusOK {
		t.Fatalf("expected 200 annotations before revoke, got %d", recAnn.Code)
	}

	// Revoke share link
	revRec := env.doJSON(t, "POST", "/api/share-links/"+shareResp.ShareLink.ID+"/revoke", "tok-admin", nil)
	if revRec.Code != http.StatusOK {
		t.Fatalf("revoke failed: %d %s", revRec.Code, revRec.Body.String())
	}

	// Immediately after revoke: Range media, annotations, detail, and comment POST must all return 410/403
	reqRange2 := httptest.NewRequest("GET", "/api/public/share/"+token+"/media", nil)
	reqRange2.Header.Set("Range", "bytes=128-255")
	recRange2 := httptest.NewRecorder()
	env.srv.ServeHTTP(recRange2, reqRange2)
	if recRange2.Code != http.StatusGone && recRange2.Code != http.StatusForbidden {
		t.Fatalf("expected 410/403 on Range media after revoke, got %d", recRange2.Code)
	}

	recAnn2 := env.doJSON(t, "GET", "/api/public/share/"+token+"/annotations", "", nil)
	if recAnn2.Code != http.StatusGone && recAnn2.Code != http.StatusForbidden {
		t.Fatalf("expected 410/403 on annotations after revoke, got %d", recAnn2.Code)
	}
	recPost := env.doJSON(t, "POST", "/api/public/share/"+token+"/annotations", "", map[string]any{"body": "late comment"})
	if recPost.Code != http.StatusGone && recPost.Code != http.StatusForbidden {
		t.Fatalf("expected 410/403 on annotation POST after revoke, got %d", recPost.Code)
	}
}

// Blocking Case 6: Reject HTML/SVG active content (both declared & disguised) and over-quota files.
func TestBlocking6_RejectActiveContentAndQuota(t *testing.T) {
	// Configure strict 1 MB max file & 1 MB workspace quota
	env := newTestEnv(t, 1, 1)
	pid := env.createProject(t, "Security & Quota Test")

	// 1. Declared HTML rejected
	recHTML := env.doJSON(t, "POST", "/api/uploads/init", "tok-admin", map[string]any{
		"project_id": pid, "filename": "payload.html", "mime_type": "text/html", "total_size": 128,
	})
	if recHTML.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for HTML, got %d", recHTML.Code)
	}

	// 2. Declared SVG rejected
	recSVG := env.doJSON(t, "POST", "/api/uploads/init", "tok-admin", map[string]any{
		"project_id": pid, "filename": "icon.svg", "mime_type": "image/svg+xml", "total_size": 128,
	})
	if recSVG.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for SVG, got %d", recSVG.Code)
	}

	// 3. Disguised SVG payload inside .png rejected at chunk 0
	svgPayload := []byte(`<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>`)
	recInit := env.doJSON(t, "POST", "/api/uploads/init", "tok-admin", map[string]any{
		"project_id": pid, "filename": "disguised.png", "mime_type": "image/png", "total_size": len(svgPayload),
	})
	var sResp struct {
		Session model.UploadSession `json:"session"`
	}
	_ = json.Unmarshal(recInit.Body.Bytes(), &sResp)
	reqChunk := httptest.NewRequest("PUT", "/api/uploads/"+sResp.Session.ID+"/chunks/0", bytes.NewReader(svgPayload))
	reqChunk.Header.Set("Authorization", "Bearer tok-admin")
	recChunk := httptest.NewRecorder()
	env.srv.ServeHTTP(recChunk, reqChunk)
	if recChunk.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for disguised SVG bytes in .png, got %d %s", recChunk.Code, recChunk.Body.String())
	}

	// 4. Over single-file / workspace quota (> 1 MB) rejected with 413
	recBig := env.doJSON(t, "POST", "/api/uploads/init", "tok-admin", map[string]any{
		"project_id": pid, "filename": "huge.png", "mime_type": "image/png", "total_size": 2 * 1024 * 1024,
	})
	if recBig.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversized file, got %d %s", recBig.Code, recBig.Body.String())
	}
}

// Bonus Governance Test: Lock gate requires all required approvals & 0 open blocking annotations, and rejects stale-version approvals.
func TestGovernance_LockGateAndStaleVersionGuard(t *testing.T) {
	env := newTestEnv(t, 200, 2048)
	pid := env.createProject(t, "Approval Gate")
	asset, v1 := env.uploadFile(t, pid, "", "keyvisual_v1.png", "image/png", makePNGBytes(400, 300), nil)

	// Add 1 blocking annotation
	annRec := env.doJSON(t, "POST", "/api/versions/"+v1.ID+"/annotations", "tok-admin", map[string]any{
		"visibility": "external", "shape_type": "point", "x": 0.4, "y": 0.4,
		"body": "Blocking typo", "is_blocking": true,
	})
	var annResp struct {
		Annotation model.Annotation `json:"annotation"`
	}
	_ = json.Unmarshal(annRec.Body.Bytes(), &annResp)

	rndRec := env.doJSON(t, "POST", "/api/rounds", "tok-admin", map[string]any{
		"version_id": v1.ID,
		"name":       "Internal Signoff",
		"stage":      "internal",
		"reviewers": []map[string]any{
			{"user_id": 2, "nickname": "Bob Reviewer", "role": "internal_reviewer", "is_required": true},
		},
	})
	var rndResp struct {
		Round model.ReviewRound `json:"round"`
	}
	_ = json.Unmarshal(rndRec.Body.Bytes(), &rndResp)
	roundID := rndResp.Round.ID

	// Reviewer approves, but blocking annotation is still open -> Lock MUST fail with 409
	decRec := env.doJSON(t, "POST", "/api/rounds/"+roundID+"/decision", "tok-reviewer", map[string]any{
		"version_id": v1.ID, "action": "approved", "note": "Looks fine once typo fixed",
	})
	if decRec.Code != http.StatusOK {
		t.Fatalf("decision failed: %d %s", decRec.Code, decRec.Body.String())
	}
	lockFail := env.doJSON(t, "POST", "/api/rounds/"+roundID+"/lock", "tok-admin", map[string]any{})
	if lockFail.Code != http.StatusConflict {
		t.Fatalf("expected 409 lock gate failure with open blocking annotation, got %d", lockFail.Code)
	}

	// Resolve blocking annotation -> Lock succeeds!
	env.doJSON(t, "PATCH", "/api/annotations/"+annResp.Annotation.ID, "tok-admin", map[string]any{"status": "resolved"})
	lockOK := env.doJSON(t, "POST", "/api/rounds/"+roundID+"/lock", "tok-admin", map[string]any{"note": "Finalized"})
	if lockOK.Code != http.StatusOK {
		t.Fatalf("expected lock to succeed after resolving blocker, got %d %s", lockOK.Code, lockOK.Body.String())
	}

	// Upload v2, then try stale decision on an unlocked v1 round -> rejected with 409 stale_version
	rndOldRec := env.doJSON(t, "POST", "/api/rounds", "tok-admin", map[string]any{
		"version_id": v1.ID,
		"name":       "Old v1 Round",
		"stage":      "internal",
		"reviewers":  []map[string]any{{"user_id": 2, "nickname": "Bob", "is_required": true}},
	})
	var rndOld struct {
		Round model.ReviewRound `json:"round"`
	}
	_ = json.Unmarshal(rndOldRec.Body.Bytes(), &rndOld)

	_, _ = env.uploadFile(t, pid, asset.ID, "keyvisual_v2.png", "image/png", makePNGBytes(400, 300), nil)
	staleRec := env.doJSON(t, "POST", "/api/rounds/"+rndOld.Round.ID+"/decision", "tok-reviewer", map[string]any{
		"version_id": v1.ID, "action": "approved",
	})
	if staleRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 stale_version for late v1 approval after v2 exists, got %d %s", staleRec.Code, staleRec.Body.String())
	}

	// Verify static JS MIME type
	jsReq := httptest.NewRequest("GET", "/apps/proof/assets/app.js", nil)
	jsRec := httptest.NewRecorder()
	env.srv.ServeHTTP(jsRec, jsReq)
	if jsRec.Code != http.StatusOK || !strings.Contains(jsRec.Header().Get("Content-Type"), "application/javascript") {
		t.Fatalf("expected 200 application/javascript for app.js, got %d %q", jsRec.Code, jsRec.Header().Get("Content-Type"))
	}
}
