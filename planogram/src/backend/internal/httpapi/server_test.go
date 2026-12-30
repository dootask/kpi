package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/dootask/planogram/internal/auth"
	"github.com/dootask/planogram/internal/config"
	"github.com/dootask/planogram/internal/db"
	"github.com/dootask/planogram/internal/httpapi"
	"github.com/dootask/planogram/internal/model"
	"github.com/dootask/planogram/internal/seed"
	"github.com/dootask/planogram/internal/service"
)

type testEnv struct {
	server *httptest.Server
	svc    *service.Service
	cfg    *config.Config
	users  map[string]*model.User
}

func newTestEnv(t *testing.T, quotaMB int64) *testEnv {
	t.Helper()
	dir := t.TempDir()
	staticDir := filepath.Join(dir, "public")
	_ = os.MkdirAll(staticDir, 0o755)
	_ = os.WriteFile(filepath.Join(staticDir, "index.html"), []byte("<html>ok</html>"), 0o644)

	cfg := &config.Config{
		Port:             "3000",
		DataDir:          dir,
		StaticDir:        staticDir,
		HostServer:       "http://127.0.0.1",
		MaxUploadMB:      20,
		WorkspaceQuotaMB: quotaMB,
		SkipSeed:         false,
		Version:          "0.1.0",
		AppID:            "planogram",
	}
	sqlDB, err := db.Open(dir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	if err := seed.EnsureSeed(sqlDB, dir, false); err != nil {
		t.Fatalf("seed db: %v", err)
	}

	users := map[string]*model.User{
		"hq": {
			ID: 1001, Nickname: "总部管理员", WorkspaceID: "default", DomainID: "default",
			IsAdmin: true, IsSystemAdmin: true,
			Roles: []string{"admin", "merchandiser", "supervisor", "verifier"}, RegionIDs: []string{"*"},
		},
		"baizhi": {
			ID: 9001, Nickname: "白芷", WorkspaceID: "default", DomainID: "default",
			Roles: []string{"merchandiser"}, RegionIDs: []string{"*"},
		},
		"zhaohang": {
			ID: 9002, Nickname: "赵航", WorkspaceID: "default", DomainID: "default",
			Roles: []string{"supervisor", "verifier"}, RegionIDs: []string{"east-china"},
		},
		"qianyue": {
			ID: 9003, Nickname: "钱悦", WorkspaceID: "default", DomainID: "default",
			Roles: []string{"store_manager", "executor"}, RegionIDs: []string{"east-china"},
		},
		"jiangning": {
			ID: 9004, Nickname: "蒋宁", WorkspaceID: "default", DomainID: "default",
			Roles: []string{"executor"}, RegionIDs: []string{"east-china"},
		},
		"linzhi": {
			ID: 9005, Nickname: "林致", WorkspaceID: "default", DomainID: "default",
			Roles: []string{"supervisor", "verifier"}, RegionIDs: []string{"south-china"},
		},
	}

	verifier := func(_ context.Context, token string) (*model.User, error) {
		if u, ok := users[token]; ok {
			cp := *u
			return &cp, nil
		}
		return nil, http.ErrNoCookie
	}

	svc := service.New(sqlDB, cfg)
	authenticator := auth.NewAuthenticator(cfg, sqlDB, verifier)
	srv := httpapi.NewServer(cfg, authenticator, svc)
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(ts.Close)

	return &testEnv{server: ts, svc: svc, cfg: cfg, users: users}
}

func (e *testEnv) doJSON(t *testing.T, token, method, path string, body any, idemKey string) (*http.Response, []byte) {
	t.Helper()
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, e.server.URL+path, rd)
	if err != nil {
		t.Fatalf("new req: %v", err)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if idemKey != "" {
		req.Header.Set("Idempotency-Key", idemKey)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("http do: %v", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return resp, raw
}

func makeJPEGWithGPSExif(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 120, 80))
	for y := 0; y < 80; y++ {
		for x := 0; x < 120; x++ {
			img.SetRGBA(x, y, color.RGBA{R: 40, G: 140, B: 120, A: 255})
		}
	}
	var clean bytes.Buffer
	if err := jpeg.Encode(&clean, img, &jpeg.Options{Quality: 85}); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	cleanBytes := clean.Bytes()
	// Inject a genuine JPEG APP1 (0xFFE1) segment containing Exif\0\0 + GPS coordinates payload right after SOI (0xFFD8)
	exifPayload := []byte("Exif\x00\x00GPSLatitude=31.22N,GPSLongitude=121.42E")
	segLen := len(exifPayload) + 2
	var withExif bytes.Buffer
	withExif.Write(cleanBytes[:2]) // SOI
	withExif.Write([]byte{0xFF, 0xE1, byte(segLen >> 8), byte(segLen & 0xFF)})
	withExif.Write(exifPayload)
	withExif.Write(cleanBytes[2:])
	return withExif.Bytes()
}

func (e *testEnv) uploadPhoto(t *testing.T, token, filename string, raw []byte, storeID, regionID string) (*http.Response, []byte) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, err := mw.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("create form file: %v", err)
	}
	_, _ = fw.Write(raw)
	if storeID != "" {
		_ = mw.WriteField("store_id", storeID)
	}
	if regionID != "" {
		_ = mw.WriteField("region_id", regionID)
	}
	_ = mw.WriteField("captured_at", "2027-03-11T09:15:00Z")
	_ = mw.WriteField("captured_source", "camera_exif")
	_ = mw.Close()

	req, err := http.NewRequest(http.MethodPost, e.server.URL+"/api/files", &buf)
	if err != nil {
		t.Fatalf("new upload req: %v", err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("upload do: %v", err)
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(resp.Body)
	return resp, out
}

// PL-01: Single shelf 900mm, 60mm bottle -> 16 facings (960mm) blocked; 15 facings (900mm) passes;
// unknown dimension item cannot pass size verification or be published.
func TestPL01_CapacityAndUnknownDimensions(t *testing.T) {
	env := newTestEnv(t, 2048)

	// Configure a single full-width 900mm slot on shelf L1 on a test fixture
	resp, raw := env.doJSON(t, "hq", http.MethodPut, "/api/stores/store-sh-cn/fixtures", map[string]any{
		"fixtures": []map[string]any{
			{
				"code": "C01", "name": "C01 容量校验架", "width_mm": 900, "height_mm": 1800, "depth_mm": 450,
				"shelves": []map[string]any{
					{
						"level": 1, "usable_width_mm": 900, "clear_height_mm": 300,
						"slots": []map[string]any{
							{"slot_key": "L1-FULL", "x_mm": 0, "width_mm": 900, "height_mm": 300},
						},
					},
				},
			},
		},
	}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("configure fixture expected 200, got %d: %s", resp.StatusCode, string(raw))
	}
	var fxResp struct {
		Fixtures []model.Fixture `json:"fixtures"`
	}
	_ = json.Unmarshal(raw, &fxResp)
	var c01ID string
	for _, f := range fxResp.Fixtures {
		if f.Code == "C01" {
			c01ID = f.ID
		}
	}
	if c01ID == "" {
		t.Fatalf("C01 fixture not found")
	}

	// Create draft plan on C01
	resp, raw = env.doJSON(t, "baizhi", http.MethodPost, "/api/plans", map[string]any{
		"code": "PL-CAP-TEST", "name": "容量边界测试", "store_type": "standard_cvs", "fixture_template_id": c01ID,
	}, "pl01-create")
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create plan expected 201, got %d: %s", resp.StatusCode, string(raw))
	}
	var pv model.PlanVersion
	_ = json.Unmarshal(raw, &pv)

	// 1) 16 facings * 60mm = 960mm > 900mm -> validation fails & submit blocked
	resp, raw = env.doJSON(t, "baizhi", http.MethodPut, "/api/plan-versions/"+pv.ID+"/placements", map[string]any{
		"expected_version": pv.RowVersion,
		"placements": []map[string]any{
			{"slot_key": "L1-FULL", "item_id": "item-sparkling", "orientation": "front", "facings": 16, "gap_mm": 0, "target_quantity": 32, "required": true},
		},
	}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("save 16 facings expected 200, got %d: %s", resp.StatusCode, string(raw))
	}
	_ = json.Unmarshal(raw, &pv)
	if pv.Validation.Valid {
		t.Fatalf("expected 16 facings (960mm > 900mm) to fail validation")
	}
	resp, _ = env.doJSON(t, "baizhi", http.MethodPost, "/api/plan-versions/"+pv.ID+"/submit", map[string]any{"expected_version": pv.RowVersion}, "")
	if resp.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("submit overflow plan expected 422, got %d", resp.StatusCode)
	}

	// 2) Unknown dimension item -> dimension_verified must be false & submit blocked
	resp, raw = env.doJSON(t, "baizhi", http.MethodPut, "/api/plan-versions/"+pv.ID+"/placements", map[string]any{
		"expected_version": pv.RowVersion,
		"placements": []map[string]any{
			{"slot_key": "L1-FULL", "item_id": "item-unverified", "orientation": "front", "facings": 5, "gap_mm": 0, "target_quantity": 10, "required": true},
		},
	}, "")
	_ = json.Unmarshal(raw, &pv)
	if pv.DimensionVerified || pv.Validation.DimensionVerified {
		t.Fatalf("expected unverified item to set dimension_verified=false")
	}
	resp, _ = env.doJSON(t, "baizhi", http.MethodPost, "/api/plan-versions/"+pv.ID+"/submit", map[string]any{"expected_version": pv.RowVersion}, "")
	if resp.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("submit unverified item expected 422, got %d", resp.StatusCode)
	}

	// 3) 15 facings * 60mm = 900mm == 900mm -> passes validation and can submit -> review -> publish
	resp, raw = env.doJSON(t, "baizhi", http.MethodPut, "/api/plan-versions/"+pv.ID+"/placements", map[string]any{
		"expected_version": pv.RowVersion,
		"placements": []map[string]any{
			{"slot_key": "L1-FULL", "item_id": "item-sparkling", "orientation": "front", "facings": 15, "gap_mm": 0, "target_quantity": 30, "required": true},
		},
	}, "")
	_ = json.Unmarshal(raw, &pv)
	if !pv.Validation.Valid || !pv.DimensionVerified {
		t.Fatalf("expected 15 facings (900mm) to pass validation, got issues: %+v", pv.Validation.Issues)
	}
	resp, raw = env.doJSON(t, "baizhi", http.MethodPost, "/api/plan-versions/"+pv.ID+"/submit", map[string]any{"expected_version": pv.RowVersion}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("submit 15 facings expected 200, got %d: %s", resp.StatusCode, string(raw))
	}
	_ = json.Unmarshal(raw, &pv)
	// Independent reviewer approves
	resp, raw = env.doJSON(t, "zhaohang", http.MethodPost, "/api/plan-versions/"+pv.ID+"/review", map[string]any{"decision": "approve", "expected_version": pv.RowVersion}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("review approve expected 200, got %d: %s", resp.StatusCode, string(raw))
	}
	_ = json.Unmarshal(raw, &pv)
	resp, raw = env.doJSON(t, "baizhi", http.MethodPost, "/api/plan-versions/"+pv.ID+"/publish", map[string]any{"expected_version": pv.RowVersion}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("publish expected 200, got %d: %s", resp.StatusCode, string(raw))
	}
}

// PL-02: Overlapping assignment on same store & fixture is blocked; different fixture allowed;
// routine publish of v2 does NOT mutate running v1 visit.
func TestPL02_AssignmentOverlapAndRoutineV2Isolation(t *testing.T) {
	env := newTestEnv(t, 2048)

	// Overlapping window on store-sh-cn / fix-sh-a01 (seeded active 2027-03-01..2027-06-30) -> 409
	resp, raw := env.doJSON(t, "hq", http.MethodPost, "/api/plan-assignments", map[string]any{
		"plan_version_id": "pv-summer-v1",
		"from_at":         "2027-04-01T00:00:00Z",
		"to_at":           "2027-05-01T00:00:00Z",
		"targets": []map[string]any{
			{"store_id": "store-sh-cn", "fixture_id": "fix-sh-a01"},
		},
	}, "")
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("expected 409 for overlapping same store+fixture assignment, got %d: %s", resp.StatusCode, string(raw))
	}

	// Different fixture on same store (fix-sh-b01) -> 201 allowed
	resp, raw = env.doJSON(t, "hq", http.MethodPost, "/api/plan-assignments", map[string]any{
		"plan_version_id": "pv-summer-v1",
		"from_at":         "2027-04-01T00:00:00Z",
		"to_at":           "2027-05-01T00:00:00Z",
		"targets": []map[string]any{
			{"store_id": "store-sh-cn", "fixture_id": "fix-sh-b01"},
		},
	}, "")
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 for different fixture on same store, got %d: %s", resp.StatusCode, string(raw))
	}

	// Publish routine v2 (pv-summer-v2) -> must NOT alter in-progress visit-sz-001 which stays frozen on pv-summer-v1
	resp, raw = env.doJSON(t, "baizhi", http.MethodPost, "/api/plan-versions/pv-summer-v2/submit", map[string]any{"expected_version": 1}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("submit v2 failed: %d %s", resp.StatusCode, string(raw))
	}
	var pv2 model.PlanVersion
	_ = json.Unmarshal(raw, &pv2)
	resp, raw = env.doJSON(t, "zhaohang", http.MethodPost, "/api/plan-versions/pv-summer-v2/review", map[string]any{"decision": "approve", "expected_version": pv2.RowVersion}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("review v2 failed: %d %s", resp.StatusCode, string(raw))
	}
	_ = json.Unmarshal(raw, &pv2)
	resp, raw = env.doJSON(t, "baizhi", http.MethodPost, "/api/plan-versions/pv-summer-v2/publish", map[string]any{"expected_version": pv2.RowVersion}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("publish v2 failed: %d %s", resp.StatusCode, string(raw))
	}

	// Verify running visit-sz-001 still references pv-summer-v1 and remains in_progress
	resp, raw = env.doJSON(t, "zhaohang", http.MethodGet, "/api/visits/visit-sz-001", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("get visit-sz-001 failed: %d", resp.StatusCode)
	}
	var v model.Visit
	_ = json.Unmarshal(raw, &v)
	if v.PlanVersionID != "pv-summer-v1" || v.Status != "in_progress" {
		t.Fatalf("routine v2 publish must not change running visit: plan=%s status=%s", v.PlanVersionID, v.Status)
	}
}

// PL-03: 4/6 = 66.67% raw compliance (missing photo slot is unverified, never pass);
// store staff cannot self-approve exemption; HQ approves 1 exemption -> denominator becomes 5, 4/5 = 80%,
// while pre-exemption baseline 66.67% is preserved.
func TestPL03_ComplianceUnverifiedAndHQExemption(t *testing.T) {
	env := newTestEnv(t, 2048)

	// Check seeded visit-sh-001 initial state: 4/6 = 66.67%, 1 unverified
	resp, raw := env.doJSON(t, "hq", http.MethodGet, "/api/visits/visit-sh-001", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("get visit-sh-001: %d", resp.StatusCode)
	}
	var v model.Visit
	_ = json.Unmarshal(raw, &v)
	if v.RawApplicableSlots != 6 || v.RawPassedSlots != 4 || v.RawUnverifiedSlots != 1 || v.RawCompliancePct != 66.67 {
		t.Fatalf("unexpected initial compliance: app=%d pass=%d unv=%d pct=%.2f", v.RawApplicableSlots, v.RawPassedSlots, v.RawUnverifiedSlots, v.RawCompliancePct)
	}

	// Store manager cannot self-approve exemption -> 403
	resp, _ = env.doJSON(t, "qianyue", http.MethodPost, "/api/display-exemptions/exm-sh-001/review", map[string]any{"decision": "approve"}, "")
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("store staff self-approve exemption expected 403, got %d", resp.StatusCode)
	}

	// HQ approves exemption exm-sh-001 on L3-S2 -> denominator becomes 5, 4/5 = 80.00%, pre-exemption baseline stays 66.67%
	resp, raw = env.doJSON(t, "hq", http.MethodPost, "/api/display-exemptions/exm-sh-001/review", map[string]any{"decision": "approve", "note": "确认立柱遮挡"}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("HQ approve exemption expected 200, got %d: %s", resp.StatusCode, string(raw))
	}

	resp, raw = env.doJSON(t, "hq", http.MethodGet, "/api/visits/visit-sh-001", nil, "")
	_ = json.Unmarshal(raw, &v)
	if v.RawApplicableSlots != 5 || v.RawCompliancePct != 80.00 {
		t.Fatalf("expected post-exemption 4/5=80.00%%, got %d/%d=%.2f%%", v.RawPassedSlots, v.RawApplicableSlots, v.RawCompliancePct)
	}
	if v.PreExemptionApplicable != 6 || v.PreExemptionCompliancePct != 66.67 {
		t.Fatalf("expected preserved pre-exemption baseline 6 slots / 66.67%%, got %d / %.2f%%", v.PreExemptionApplicable, v.PreExemptionCompliancePct)
	}
}

// PL-04: Fix submitter (蒋宁) cannot self-verify -> 403; independent supervisor (赵航) verifies ->
// post-fix compliance updates while raw visit compliance (66.67%) is NOT overwritten.
func TestPL04_IndependentVerificationPreservesRawCompliance(t *testing.T) {
	env := newTestEnv(t, 2048)

	// Self-verification attempt by 蒋宁 (submitter of iss-sh-001) -> 403
	resp, _ := env.doJSON(t, "jiangning", http.MethodPost, "/api/display-issues/iss-sh-001/verify", map[string]any{
		"result": "pass", "expected_version": 1,
	}, "")
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("self-verification expected 403, got %d", resp.StatusCode)
	}

	// Independent supervisor 赵航 verifies iss-sh-001 -> 200
	resp, raw := env.doJSON(t, "zhaohang", http.MethodPost, "/api/display-issues/iss-sh-001/verify", map[string]any{
		"result": "pass", "note": "现场排面已复位", "expected_version": 1,
	}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("independent verification expected 200, got %d: %s", resp.StatusCode, string(raw))
	}

	// Check visit-sh-001: raw compliance MUST stay 66.67% (4/6), post-fix updates to 83.33% (5/6)
	resp, raw = env.doJSON(t, "zhaohang", http.MethodGet, "/api/visits/visit-sh-001", nil, "")
	var v model.Visit
	_ = json.Unmarshal(raw, &v)
	if v.RawCompliancePct != 66.67 {
		t.Fatalf("raw compliance MUST NOT be rewritten after fix verification; got %.2f%%", v.RawCompliancePct)
	}
	if v.PostFixPassedSlots != 5 || v.PostFixCompliancePct != 83.33 {
		t.Fatalf("expected post-fix 5/6=83.33%%, got %d/%d=%.2f%%", v.PostFixPassedSlots, v.RawApplicableSlots, v.PostFixCompliancePct)
	}
}

// PL-05: Emergency withdrawal pauses active visit; offline submission returns 409;
// local draft preserved and cannot auto-pass under v2; explicit reassignment creates clean new visit.
func TestPL05_EmergencyWithdrawalConflictAndReassign(t *testing.T) {
	env := newTestEnv(t, 2048)

	// Emergency withdraw pv-summer-v1
	resp, raw := env.doJSON(t, "hq", http.MethodPost, "/api/plan-versions/pv-summer-v1/withdraw", map[string]any{
		"reason": "夏季主推 SKU 紧急召回调整", "expected_version": 1,
	}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("withdraw expected 200, got %d: %s", resp.StatusCode, string(raw))
	}

	// Verify visit-sz-001 is now paused
	resp, raw = env.doJSON(t, "zhaohang", http.MethodGet, "/api/visits/visit-sz-001", nil, "")
	var v model.Visit
	_ = json.Unmarshal(raw, &v)
	if v.Status != "paused" {
		t.Fatalf("expected visit-sz-001 to be paused after withdrawal, got %s", v.Status)
	}

	// Reconnected offline client tries to save checks and submit -> both return 409
	resp, raw = env.doJSON(t, "jiangning", http.MethodPut, "/api/visits/visit-sz-001/checks", map[string]any{
		"expected_version": v.RowVersion,
		"plan_version_id":  "pv-summer-v1",
		"checks": []map[string]any{
			{"slot_key": "L1-S1", "result": "pass", "actual_facings": 7},
		},
	}, "")
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("save checks on paused/withdrawn visit expected 409, got %d: %s", resp.StatusCode, string(raw))
	}

	resp, raw = env.doJSON(t, "jiangning", http.MethodPost, "/api/visits/visit-sz-001/submit", map[string]any{
		"expected_version": v.RowVersion,
	}, "")
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("submit paused/withdrawn visit expected 409, got %d: %s", resp.StatusCode, string(raw))
	}

	// Publish v2 and explicitly reassign visit-sz-001
	_, _ = env.doJSON(t, "baizhi", http.MethodPost, "/api/plan-versions/pv-summer-v2/submit", map[string]any{"expected_version": 1}, "")
	_, raw2 := env.doJSON(t, "zhaohang", http.MethodPost, "/api/plan-versions/pv-summer-v2/review", map[string]any{"decision": "approve", "expected_version": 2}, "")
	var pv2 model.PlanVersion
	_ = json.Unmarshal(raw2, &pv2)
	_, _ = env.doJSON(t, "baizhi", http.MethodPost, "/api/plan-versions/pv-summer-v2/publish", map[string]any{"expected_version": pv2.RowVersion}, "")

	resp, raw = env.doJSON(t, "hq", http.MethodPost, "/api/visits/visit-sz-001/reassign", map[string]any{
		"reason":                 "v1 已撤回，改按 v2 清凉季标准重派",
		"target_plan_version_id": "pv-summer-v2",
		"expected_version":       v.RowVersion,
	}, "")
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("reassign visit expected 201, got %d: %s", resp.StatusCode, string(raw))
	}
	var reassignRes struct {
		TerminatedVisit model.Visit `json:"terminated_visit"`
		NewVisit        model.Visit `json:"new_visit"`
	}
	_ = json.Unmarshal(raw, &reassignRes)
	if reassignRes.TerminatedVisit.Status != "reassigned" || reassignRes.NewVisit.PlanVersionID != "pv-summer-v2" {
		t.Fatalf("unexpected reassign result: old=%s newPlan=%s", reassignRes.TerminatedVisit.Status, reassignRes.NewVisit.PlanVersionID)
	}
}

// PL-06: GPS EXIF is stripped from derived photos; region supervisor cannot enumerate or download
// unauthorized region stores/photos (neutral 404); workspace quota full rejects uploads cleanly.
func TestPL06_ExifStrippingRegionIsolationAndQuota(t *testing.T) {
	env := newTestEnv(t, 2048)

	// 1) Upload JPEG with embedded GPS EXIF to east-china store
	jpegWithGPS := makeJPEGWithGPSExif(t)
	if !bytes.Contains(jpegWithGPS, []byte("GPSLatitude")) {
		t.Fatalf("test fixture missing GPS EXIF marker")
	}
	resp, raw := env.uploadPhoto(t, "jiangning", "shelf_gps.jpg", jpegWithGPS, "store-sh-cn", "east-china")
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("upload photo expected 201, got %d: %s", resp.StatusCode, string(raw))
	}
	var rec model.FileRecord
	_ = json.Unmarshal(raw, &rec)
	if !rec.HadGPSExif || rec.ExifPolicy != "stripped_on_derivative" {
		t.Fatalf("expected had_gps_exif=true and exif_policy=stripped_on_derivative, got %+v", rec)
	}

	// Download derivative as east-china supervisor -> 200 and MUST NOT contain GPS EXIF
	dlReq, _ := http.NewRequest(http.MethodGet, env.server.URL+"/api/files/"+rec.ID+"/download?variant=derivative", nil)
	dlReq.Header.Set("Authorization", "Bearer zhaohang")
	dlResp, err := http.DefaultClient.Do(dlReq)
	if err != nil {
		t.Fatalf("download derivative: %v", err)
	}
	derivBytes, _ := io.ReadAll(dlResp.Body)
	dlResp.Body.Close()
	if dlResp.StatusCode != http.StatusOK {
		t.Fatalf("east-china supervisor download expected 200, got %d", dlResp.StatusCode)
	}
	if bytes.Contains(derivBytes, []byte("GPSLatitude")) || bytes.Contains(derivBytes, []byte("Exif\x00\x00")) {
		t.Fatalf("derived thumbnail still contains GPS/EXIF metadata!")
	}

	// 2) Region isolation: south-china supervisor (linzhi) MUST NOT download east-china photo (neutral 404)
	unauthReq, _ := http.NewRequest(http.MethodGet, env.server.URL+"/api/files/"+rec.ID+"/download?variant=derivative", nil)
	unauthReq.Header.Set("Authorization", "Bearer linzhi")
	unauthResp, _ := http.DefaultClient.Do(unauthReq)
	unauthResp.Body.Close()
	if unauthResp.StatusCode != http.StatusNotFound {
		t.Fatalf("cross-region file download expected neutral 404, got %d", unauthResp.StatusCode)
	}

	// South-china supervisor listing stores & metrics MUST NOT see east-china stores
	resp, raw = env.doJSON(t, "linzhi", http.MethodGet, "/api/stores", nil, "")
	var stList struct {
		Items []model.Store `json:"items"`
	}
	_ = json.Unmarshal(raw, &stList)
	for _, st := range stList.Items {
		if st.RegionID != "south-china" {
			t.Fatalf("south-china supervisor saw unauthorized store %s (%s)", st.Code, st.RegionID)
		}
	}

	// 3) Idempotency payload mismatch returns 409
	resp, _ = env.doJSON(t, "hq", http.MethodPost, "/api/stores", map[string]any{
		"code": "SH-PD-01", "name": "上海浦东店", "store_type": "standard_cvs", "region_id": "east-china",
	}, "idem-store-1")
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("first idempotent create expected 201, got %d", resp.StatusCode)
	}
	resp, _ = env.doJSON(t, "hq", http.MethodPost, "/api/stores", map[string]any{
		"code": "SH-PD-02", "name": "上海浦东二店", "store_type": "standard_cvs", "region_id": "east-china",
	}, "idem-store-1")
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("idempotency payload mismatch expected 409, got %d", resp.StatusCode)
	}

	// 4) Workspace quota exceeded blocks new uploads cleanly (413) while keeping reads available
	tinyEnv := newTestEnv(t, 1) // 1 MB quota
	// Create a >1MB valid payload header check by uploading a 1.1MB padded JPEG
	bigJPEG := append(makeJPEGWithGPSExif(t), bytes.Repeat([]byte{0x00}, 1100*1024)...)
	resp, _ = tinyEnv.uploadPhoto(t, "jiangning", "huge.jpg", bigJPEG, "store-sh-cn", "east-china")
	if resp.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("quota exceeded expected 413, got %d", resp.StatusCode)
	}
	// Reads still work when quota is tight
	resp, _ = tinyEnv.doJSON(t, "zhaohang", http.MethodGet, "/api/planogram-metrics", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("metrics read expected 200 when quota tight, got %d", resp.StatusCode)
	}
}
