package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dootask/trace/internal/auth"
	"github.com/dootask/trace/internal/config"
	"github.com/dootask/trace/internal/db"
	"github.com/dootask/trace/internal/httpapi"
	"github.com/dootask/trace/internal/model"
)

func setupTestServer(t *testing.T) (*httpapi.Server, func()) {
	t.Helper()
	tmp := t.TempDir()
	cfg := &config.Config{
		Port:              "3000",
		DataDir:           tmp,
		DBPath:            filepath.Join(tmp, "trace.db"),
		AttachmentsDir:    filepath.Join(tmp, "attachments"),
		StaticDir:         tmp,
		Version:           "0.1.0",
		Timezone:          "Asia/Shanghai",
		MaxAttachmentSize: 20 << 20,
	}
	database, err := db.Open(db.Options{Path: cfg.DBPath, SkipSeed: false})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "admin-tok":
			return &model.User{ID: 1, Nickname: "管理员", IsSystemAdmin: true, Roles: []string{model.RoleAdmin, model.RoleQuality, model.RoleEngineer, model.RoleOperator}}, nil
		case "quality-tok":
			return &model.User{ID: 2, Nickname: "林敏", Roles: []string{model.RoleQuality, model.RoleEngineer}}, nil
		case "operator-tok":
			return &model.User{ID: 3, Nickname: "现场操作员", Roles: []string{model.RoleOperator}}, nil
		case "vendor-tok":
			return &model.User{ID: 4, Nickname: "苏州精铣联络员", Roles: []string{model.RoleSupplierContact}, SupplierScope: "苏州精铣"}, nil
		default:
			return nil, http.ErrNoCookie
		}
	}
	authenticator := auth.NewAuthenticator(cfg, database, verifier)
	srv := httpapi.NewServer(cfg, database, authenticator)
	return srv, func() { _ = database.Close() }
}

func doReq(t *testing.T, srv http.Handler, method, path, token string, body any, extraHeaders ...map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var reader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
		reader = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, reader)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for _, h := range extraHeaders {
		for k, v := range h {
			req.Header.Set(k, v)
		}
	}
	rr := httptest.NewRecorder()
	srv.ServeHTTP(rr, req)
	return rr
}

func TestHealthAuthAndNoGlobalSearch(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	// Health unauthenticated + WAL
	rr := doReq(t, srv, "GET", "/api/health", "", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("health expected 200, got %d", rr.Code)
	}
	if !strings.Contains(rr.Body.String(), `"wal":true`) {
		t.Fatalf("expected WAL enabled, got %s", rr.Body.String())
	}

	// Unauthenticated API -> 401
	rr = doReq(t, srv, "GET", "/api/me", "", nil)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rr.Code)
	}

	// Global search: protocol must NOT be implemented -> 404
	rr = doReq(t, srv, "GET", "/api/search?q=LOT", "admin-tok", nil)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404 on /api/search, got %d", rr.Code)
	}
}

func TestSeedGenealogyUpstreamDownstreamAndReworkCycle(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	// 1. Downstream from incoming LOT-AL-260401-08 -> finds 60 shipped units across 3 orders, rework cycle safe!
	rr := doReq(t, srv, "GET", "/api/trace/LOT-AL-260401-08/downstream", "admin-tok", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("downstream expected 200, got %d: %s", rr.Code, rr.Body.String())
	}
	var down model.TraceResult
	if err := json.Unmarshal(rr.Body.Bytes(), &down); err != nil {
		t.Fatalf("unmarshal trace: %v", err)
	}
	if down.TotalShippedQty != 60 {
		t.Fatalf("expected 60 shipped units, got %.2f", down.TotalShippedQty)
	}
	if down.TotalShippedOrders != 3 {
		t.Fatalf("expected 3 shipped orders, got %d", down.TotalShippedOrders)
	}
	if down.ReworkCyclesFound < 1 {
		t.Fatalf("expected rework cycle detected safely (>=1), got %d", down.ReworkCyclesFound)
	}
	if len(down.IncompleteWarnings) == 0 {
		t.Fatalf("expected incomplete/conflict/missing_serial warnings")
	}

	// 2. Upstream from serial SN-DR-000101 -> reaches LOT-AL-260401-08 & 华东铝业集团
	rr = doReq(t, srv, "GET", "/api/trace/SN-DR-000101/upstream", "admin-tok", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("upstream serial expected 200, got %d: %s", rr.Code, rr.Body.String())
	}
	var up model.TraceResult
	_ = json.Unmarshal(rr.Body.Bytes(), &up)
	if up.MatchedSerial != "SN-DR-000101" {
		t.Fatalf("expected matched serial SN-DR-000101, got %q", up.MatchedSerial)
	}
	foundAl := false
	for _, n := range up.Nodes {
		if n.LotNo == "LOT-AL-260401-08" {
			foundAl = true
		}
	}
	if !foundAl {
		t.Fatalf("expected upstream trace from SN-DR-000101 to include LOT-AL-260401-08")
	}

	// 3. Downstream from incomplete motor lot LOT-MOTOR-260408-05 flags incomplete_lot warning
	rr = doReq(t, srv, "GET", "/api/trace/LOT-MOTOR-260408-05/downstream", "admin-tok", nil)
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), `"incomplete_lot"`) {
		t.Fatalf("expected incomplete_lot warning for motor lot, got %d: %s", rr.Code, rr.Body.String())
	}
}

func TestSplitBalanceConservationAndOverSplitRejected(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	// LOT-AL-260401-08 starts with 500 received, 480 consumed, 20 closing.
	// Over-split 25 kg -> 422
	rr := doReq(t, srv, "POST", "/api/lots/LOT-AL-260401-08/split", "operator-tok", map[string]any{
		"version": 2, "child_lot_no": "LOT-AL-OVER", "split_qty": 25, "reason": "oversplit test",
	})
	if rr.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on over-split, got %d: %s", rr.Code, rr.Body.String())
	}

	// Exact split 20 kg -> 201, parent closing=0, consumed=500, conserved=true
	rr = doReq(t, srv, "POST", "/api/lots/LOT-AL-260401-08/split", "operator-tok", map[string]any{
		"version": 2, "child_lot_no": "LOT-AL-260401-08-S1", "split_qty": 20, "reason": "拆分余料20kg",
	}, map[string]string{"Idempotency-Key": "split-key-1"})
	if rr.Code != http.StatusCreated {
		t.Fatalf("expected 201 on exact 20kg split, got %d: %s", rr.Code, rr.Body.String())
	}
	var res struct {
		ParentLot model.Lot `json:"parent_lot"`
		ChildLot  model.Lot `json:"child_lot"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &res)
	if res.ParentLot.ClosingQty != 0 || res.ParentLot.ConsumedQty != 500 || !res.ParentLot.Conserved || res.ParentLot.Status != model.LotStatusConsumed {
		t.Fatalf("parent lot balance mismatch: %+v", res.ParentLot)
	}
	if res.ChildLot.OpeningQty != 20 || res.ChildLot.ClosingQty != 20 || !res.ChildLot.Conserved {
		t.Fatalf("child lot balance mismatch: %+v", res.ChildLot)
	}

	// Same Idempotency-Key + same payload -> replays 201 cleanly
	rr2 := doReq(t, srv, "POST", "/api/lots/LOT-AL-260401-08/split", "operator-tok", map[string]any{
		"version": 2, "child_lot_no": "LOT-AL-260401-08-S1", "split_qty": 20, "reason": "拆分余料20kg",
	}, map[string]string{"Idempotency-Key": "split-key-1"})
	if rr2.Code != http.StatusCreated || rr2.Header().Get("X-Idempotent-Replay") != "true" {
		t.Fatalf("expected idempotent replay 201, got %d", rr2.Code)
	}

	// Same Idempotency-Key + different payload -> 409 conflict
	rr3 := doReq(t, srv, "POST", "/api/lots/LOT-AL-260401-08/split", "operator-tok", map[string]any{
		"version": 2, "child_lot_no": "LOT-AL-DIFF", "split_qty": 10, "reason": "diff",
	}, map[string]string{"Idempotency-Key": "split-key-1"})
	if rr3.Code != http.StatusConflict {
		t.Fatalf("expected 409 on idempotency payload mismatch, got %d", rr3.Code)
	}
}

func TestSourceVersionDeduplicationAndConflictQueue(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	payload := map[string]any{
		"lot_no": "LOT-DEDUP-01", "lot_type": "incoming",
		"item_code": "MAT-TEST", "item_name": "测试原料", "qty": 100, "uom": "kg",
		"source_system": "inventory", "external_id": "GRN-DEDUP-99", "source_version": "1",
	}
	rr1 := doReq(t, srv, "POST", "/api/lots", "admin-tok", payload)
	if rr1.Code != http.StatusCreated {
		t.Fatalf("first create expected 201, got %d: %s", rr1.Code, rr1.Body.String())
	}

	// Duplicate exact same source version + payload -> returns 200 deduplicated=true, no double-count
	rr2 := doReq(t, srv, "POST", "/api/lots", "admin-tok", payload)
	if rr2.Code != http.StatusOK || !strings.Contains(rr2.Body.String(), `"deduplicated":true`) {
		t.Fatalf("duplicate source expected 200 deduplicated, got %d: %s", rr2.Code, rr2.Body.String())
	}

	// Same source key with DIFFERENT qty -> 409 source_conflict, does NOT overwrite original 100 kg
	payloadDiff := map[string]any{
		"lot_no": "LOT-DEDUP-01", "lot_type": "incoming",
		"item_code": "MAT-TEST", "item_name": "测试原料", "qty": 120, "uom": "kg",
		"source_system": "inventory", "external_id": "GRN-DEDUP-99", "source_version": "1",
	}
	rr3 := doReq(t, srv, "POST", "/api/lots", "admin-tok", payloadDiff)
	if rr3.Code != http.StatusConflict {
		t.Fatalf("expected 409 on conflicting source payload, got %d: %s", rr3.Code, rr3.Body.String())
	}

	// Verify original lot still has closing_qty = 100 and data_quality = conflict
	rrGet := doReq(t, srv, "GET", "/api/lots/LOT-DEDUP-01", "admin-tok", nil)
	var detail struct {
		Lot model.Lot `json:"lot"`
	}
	_ = json.Unmarshal(rrGet.Body.Bytes(), &detail)
	if detail.Lot.ClosingQty != 100 || detail.Lot.DataQuality != model.DataQualityConflict {
		t.Fatalf("expected original qty 100 preserved and conflict flagged, got %+v", detail.Lot)
	}
}

func TestNonReworkCycleRejectedAndReworkAllowed(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	// LOT-DR-260415-01 -> LOT-AL-260401-08 without is_rework MUST be rejected (422 cycle_not_allowed)
	rr := doReq(t, srv, "POST", "/api/consumptions", "admin-tok", map[string]any{
		"input_lot_id":  "LOT-DR-260415-01",
		"output_lot_id": "LOT-AL-260401-08",
		"qty":           1,
		"is_rework":     false,
	})
	if rr.Code != http.StatusUnprocessableEntity || !strings.Contains(rr.Body.String(), "cycle_not_allowed") {
		t.Fatalf("expected 422 cycle_not_allowed, got %d: %s", rr.Code, rr.Body.String())
	}

	// Same edge with is_rework=true -> 201, and downstream trace still terminates cleanly!
	rr2 := doReq(t, srv, "POST", "/api/consumptions", "admin-tok", map[string]any{
		"input_lot_id":  "LOT-DR-260415-01",
		"output_lot_id": "LOT-AL-260401-08",
		"qty":           1,
		"is_rework":     true,
		"process_step":  "返工回炉",
	})
	if rr2.Code != http.StatusCreated {
		t.Fatalf("expected 201 on explicit rework edge, got %d: %s", rr2.Code, rr2.Body.String())
	}
	rrTrace := doReq(t, srv, "GET", "/api/trace/LOT-AL-260401-08/downstream?max_depth=5", "admin-tok", nil)
	if rrTrace.Code != http.StatusOK {
		t.Fatalf("trace after rework cycle failed: %d", rrTrace.Code)
	}
}

func TestPointInTimeSnapshotReproducibility(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	// Create snapshot as of 2026-04-23T00:00:00Z (before Apr 24 shipment of 15 units) -> must capture 45 shipped units!
	rr := doReq(t, srv, "POST", "/api/trace/snapshots", "admin-tok", map[string]any{
		"root_lot_id": "LOT-AL-260401-08",
		"direction":   "downstream",
		"as_of":       "2026-04-23T00:00:00Z",
		"max_depth":   10,
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("create snapshot expected 201, got %d: %s", rr.Code, rr.Body.String())
	}
	var snapResp struct {
		Snapshot model.TraceSnapshot `json:"snapshot"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &snapResp)
	if snapResp.Snapshot.ShippedUnits != 45 {
		t.Fatalf("expected 45 shipped units as of 2026-04-23, got %.2f", snapResp.Snapshot.ShippedUnits)
	}
	if snapResp.Snapshot.SHA256 == "" {
		t.Fatalf("expected non-empty snapshot sha256")
	}

	// Re-fetch frozen snapshot -> reproduces exact 45 shipped units & same sha256
	rrGet := doReq(t, srv, "GET", "/api/trace/snapshots/"+snapResp.Snapshot.ID, "admin-tok", nil)
	if rrGet.Code != http.StatusOK || !strings.Contains(rrGet.Body.String(), snapResp.Snapshot.SHA256) {
		t.Fatalf("snapshot fetch mismatch: %d", rrGet.Code)
	}
}

func TestRecallSandboxAssessmentApprovalAndMasking(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	// Create sandbox recall
	rr := doReq(t, srv, "POST", "/api/recalls", "operator-tok", map[string]any{
		"title":       "测试召回演练",
		"root_lot_id": "LOT-AL-260401-08",
		"reason":      "模拟阳极氧化层抽检异常",
		"severity":    "S2",
		"mode":        "sandbox",
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("create recall expected 201, got %d: %s", rr.Code, rr.Body.String())
	}
	var created struct {
		Recall model.RecallCase `json:"recall"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &created)

	// Assess recall -> 60 shipped units & evidence chain
	rrA := doReq(t, srv, "POST", "/api/recalls/"+created.Recall.ID+"/assess", "operator-tok", map[string]any{})
	if rrA.Code != http.StatusOK {
		t.Fatalf("assess expected 200, got %d: %s", rrA.Code, rrA.Body.String())
	}
	var assessed struct {
		Recall model.RecallCase   `json:"recall"`
		Impact model.RecallImpact `json:"impact"`
	}
	_ = json.Unmarshal(rrA.Body.Bytes(), &assessed)
	if assessed.Impact.AffectedShippedQty != 60 || len(assessed.Impact.EvidenceChain) < 3 {
		t.Fatalf("unexpected impact: shipped=%.0f evidence=%d", assessed.Impact.AffectedShippedQty, len(assessed.Impact.EvidenceChain))
	}

	// Masked impact view hides raw customer name
	rrMask := doReq(t, srv, "GET", "/api/recalls/"+created.Recall.ID+"/impact?masked=1", "operator-tok", nil)
	if rrMask.Code != http.StatusOK || strings.Contains(rrMask.Body.String(), "华南电网巡检公司") {
		t.Fatalf("expected masked customer names, got: %s", rrMask.Body.String())
	}

	// Operator cannot approve -> 403
	rrForbid := doReq(t, srv, "POST", "/api/recalls/"+created.Recall.ID+"/approve", "operator-tok", map[string]any{
		"version": assessed.Recall.Version, "approval_note": "尝试越权审批",
	})
	if rrForbid.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for operator approval, got %d", rrForbid.Code)
	}

	// Quality lead approves -> 200
	rrApp := doReq(t, srv, "POST", "/api/recalls/"+created.Recall.ID+"/approve", "quality-tok", map[string]any{
		"version": assessed.Recall.Version, "approval_note": "质量负责人复核通过", "quarantine_open_lots": false,
	})
	if rrApp.Code != http.StatusOK {
		t.Fatalf("expected 200 for quality approval, got %d: %s", rrApp.Code, rrApp.Body.String())
	}
}

func TestScopeIsolationAttachmentsAndCSVFormulaDefense(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	// Vendor scoped to 苏州精铣 can see LOT-BRKT-260410-01, but gets 403 on LOT-AL-260401-08 (华东铝业集团)
	rrOk := doReq(t, srv, "GET", "/api/lots/LOT-BRKT-260410-01", "vendor-tok", nil)
	if rrOk.Code != http.StatusOK {
		t.Fatalf("vendor should access own lot, got %d", rrOk.Code)
	}
	rrDenied := doReq(t, srv, "GET", "/api/lots/LOT-AL-260401-08", "vendor-tok", nil)
	if rrDenied.Code != http.StatusForbidden {
		t.Fatalf("vendor should get 403 on other supplier lot, got %d", rrDenied.Code)
	}

	// Attachment magic bytes rejection: fake .png with text content -> 422
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, _ := mw.CreateFormFile("file", "fake.png")
	_, _ = fw.Write([]byte("this is not a png"))
	_ = mw.Close()
	req := httptest.NewRequest("POST", "/api/lots/LOT-AL-260401-08/attachments", &body)
	req.Header.Set("Authorization", "Bearer admin-tok")
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rrFake := httptest.NewRecorder()
	srv.ServeHTTP(rrFake, req)
	if rrFake.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on fake png magic bytes, got %d: %s", rrFake.Code, rrFake.Body.String())
	}

	// Create lot with formula payload and verify CSV export escapes leading '='
	rrForm := doReq(t, srv, "POST", "/api/lots", "admin-tok", map[string]any{
		"lot_no": "LOT-CSV-SEC", "item_code": "M-1", "item_name": "=CMD|' /C calc'!A0", "qty": 10, "uom": "pcs",
	})
	if rrForm.Code != http.StatusCreated {
		t.Fatalf("create formula lot failed: %d", rrForm.Code)
	}
	rrExp := doReq(t, srv, "GET", "/api/exports/lots", "admin-tok", nil)
	if rrExp.Code != http.StatusOK {
		t.Fatalf("export lots failed: %d", rrExp.Code)
	}
	rawCSV := rrExp.Body.Bytes()
	if !bytes.HasPrefix(rawCSV, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatalf("expected UTF-8 BOM in CSV export")
	}
	if !strings.Contains(string(rawCSV), "'=CMD|") {
		t.Fatalf("expected formula escaping in CSV export, got: %s", string(rawCSV))
	}

	// CSV import preview with 1 valid + 1 invalid row
	csvSample := "lot_no,lot_type,item_code,item_name,qty,uom\nLOT-IMP-01,incoming,MAT-X,导入物料,50,kg\nLOT-IMP-BAD,incoming,MAT-Y,错误行,-5,kg\n"
	rrPrev := doReq(t, srv, "POST", "/api/lots/import-preview", "admin-tok", map[string]any{"csv": csvSample})
	if rrPrev.Code != http.StatusOK {
		t.Fatalf("import preview expected 200, got %d: %s", rrPrev.Code, rrPrev.Body.String())
	}
	if !strings.Contains(rrPrev.Body.String(), `"valid_count":1`) || !strings.Contains(rrPrev.Body.String(), `"error_count":1`) {
		t.Fatalf("unexpected import preview counts: %s", rrPrev.Body.String())
	}
}

func validateSearchContract(t *testing.T, resp model.UnifiedSearchResponse) {
	t.Helper()
	allowedTones := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}
	if resp.Entries == nil {
		t.Fatalf("entries must be non-nil JSON array")
	}
	for _, e := range resp.Entries {
		if e.ID == "" || e.Title == "" {
			t.Fatalf("entry missing id or title: %+v", e)
		}
		if len(e.Tags) > 3 {
			t.Fatalf("entry %s has >3 tags: %d", e.ID, len(e.Tags))
		}
		for _, tg := range e.Tags {
			if tg.Name == "" || !allowedTones[tg.Tone] {
				t.Fatalf("entry %s has invalid tag: %+v", e.ID, tg)
			}
		}
		if e.Open == nil || e.Open.Key != "home" {
			t.Fatalf("entry %s missing valid open.key=home: %+v", e.ID, e.Open)
		}
		for k, v := range e.Open.Query {
			switch v.(type) {
			case string, float64, int, bool:
			default:
				t.Fatalf("entry %s open.query[%s] has non-flat type %T", e.ID, k, v)
			}
		}
	}
}

func TestUnifiedSearch(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	// 1. Unauthenticated -> 401
	rr := doReq(t, srv, "GET", "/api/unified-search?term=LOT", "", nil)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rr.Code)
	}

	// 2. Empty term -> 200 empty list
	rr = doReq(t, srv, "GET", "/api/unified-search?term=", "admin-tok", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("empty term expected 200, got %d", rr.Code)
	}
	var emptyResp model.UnifiedSearchResponse
	if err := json.Unmarshal(rr.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("unmarshal empty: %v", err)
	}
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != "" {
		t.Fatalf("expected empty non-paginated response, got %+v", emptyResp)
	}

	// 3. Direct /apps/trace/api/unified-search path compatibility + q fallback
	rr = doReq(t, srv, "GET", "/apps/trace/api/unified-search?q=LOT-AL-260401-08", "admin-tok", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("prefixed q fallback expected 200, got %d: %s", rr.Code, rr.Body.String())
	}
	var lotResp model.UnifiedSearchResponse
	if err := json.Unmarshal(rr.Body.Bytes(), &lotResp); err != nil {
		t.Fatalf("unmarshal lotResp: %v", err)
	}
	validateSearchContract(t, lotResp)
	if len(lotResp.Entries) == 0 || !strings.HasPrefix(lotResp.Entries[0].ID, "lot:") {
		t.Fatalf("expected lot hit first for LOT-AL-260401-08, got %+v", lotResp.Entries)
	}

	// 4. Core entity coverage: recall, shipment, transformation, snapshot, serial
	entityProbes := []struct {
		term       string
		wantPrefix string
	}{
		{"RC-2026-0001", "recall:"},
		{"SHP-260420-01", "shipment:"},
		{"TR-260415-01", "transform:"},
		{"SNP-260423-01", "snapshot:"},
		{"SN-DR-000101", "serial:"},
	}
	for _, p := range entityProbes {
		rr = doReq(t, srv, "GET", "/api/unified-search?term="+p.term, "admin-tok", nil)
		if rr.Code != http.StatusOK {
			t.Fatalf("probe %s expected 200, got %d", p.term, rr.Code)
		}
		var res model.UnifiedSearchResponse
		if err := json.Unmarshal(rr.Body.Bytes(), &res); err != nil {
			t.Fatalf("unmarshal probe %s: %v", p.term, err)
		}
		validateSearchContract(t, res)
		found := false
		for _, e := range res.Entries {
			if strings.HasPrefix(e.ID, p.wantPrefix) {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("probe %s expected entry with prefix %s, got %+v", p.term, p.wantPrefix, res.Entries)
		}
	}

	// 5. Cursor pagination across broad keyword "2604" with limit=3
	seen := map[string]bool{}
	cursor := ""
	pages := 0
	for {
		path := "/api/unified-search?term=2604&limit=3"
		if cursor != "" {
			path += "&cursor=" + cursor
		}
		rr = doReq(t, srv, "GET", path, "admin-tok", nil)
		if rr.Code != http.StatusOK {
			t.Fatalf("page %d expected 200, got %d", pages, rr.Code)
		}
		var pageResp model.UnifiedSearchResponse
		if err := json.Unmarshal(rr.Body.Bytes(), &pageResp); err != nil {
			t.Fatalf("unmarshal page %d: %v", pages, err)
		}
		validateSearchContract(t, pageResp)
		if len(pageResp.Entries) > 3 {
			t.Fatalf("expected <=3 entries, got %d", len(pageResp.Entries))
		}
		for _, e := range pageResp.Entries {
			if seen[e.ID] {
				t.Fatalf("duplicate entry %s across pagination pages", e.ID)
			}
			seen[e.ID] = true
		}
		pages++
		if !pageResp.IsPaginated {
			if pageResp.Cursor != "" {
				t.Fatalf("final page must have empty cursor, got %q", pageResp.Cursor)
			}
			break
		}
		if pageResp.Cursor == "" || pages > 40 {
			t.Fatalf("invalid pagination continuation cursor=%q pages=%d", pageResp.Cursor, pages)
		}
		cursor = pageResp.Cursor
	}
	if pages < 2 || len(seen) < 5 {
		t.Fatalf("expected multiple pages (>=2) and >=5 distinct hits for 2604, got pages=%d total=%d", pages, len(seen))
	}

	// Out-of-bounds cursor -> empty entries, isPaginated=false
	rr = doReq(t, srv, "GET", "/api/unified-search?term=2604&limit=5&cursor=9999", "admin-tok", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("oob cursor expected 200, got %d", rr.Code)
	}
	var oobResp model.UnifiedSearchResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &oobResp)
	if len(oobResp.Entries) != 0 || oobResp.IsPaginated || oobResp.Cursor != "" {
		t.Fatalf("oob cursor expected empty non-paginated response, got %+v", oobResp)
	}

	// 6. Accept-Language English vs Chinese tags
	rrEN := doReq(t, srv, "GET", "/api/unified-search?term=RC-2026-0001", "admin-tok", nil, map[string]string{"Accept-Language": "en-US,en;q=0.9"})
	if rrEN.Code != http.StatusOK || !strings.Contains(rrEN.Body.String(), "Recall Drill") {
		t.Fatalf("expected English tag 'Recall Drill', got %d: %s", rrEN.Code, rrEN.Body.String())
	}
	rrZH := doReq(t, srv, "GET", "/api/unified-search?term=RC-2026-0001", "admin-tok", nil, map[string]string{"Accept-Language": "zh-CN,zh;q=0.9"})
	if rrZH.Code != http.StatusOK || !strings.Contains(rrZH.Body.String(), "召回演练") {
		t.Fatalf("expected Chinese tag '召回演练', got %d: %s", rrZH.Code, rrZH.Body.String())
	}

	// 7. Scope isolation for supplier_contact (vendor-tok scoped to 苏州精铣)
	rrVendorOwn := doReq(t, srv, "GET", "/api/unified-search?term=LOT-BRKT-260410-01", "vendor-tok", nil)
	if rrVendorOwn.Code != http.StatusOK || !strings.Contains(rrVendorOwn.Body.String(), "LOT-BRKT-260410-01") {
		t.Fatalf("vendor should see own lot LOT-BRKT-260410-01, got %d: %s", rrVendorOwn.Code, rrVendorOwn.Body.String())
	}
	rrVendorOther := doReq(t, srv, "GET", "/api/unified-search?term=LOT-AL-260401-08", "vendor-tok", nil)
	if rrVendorOther.Code != http.StatusOK {
		t.Fatalf("vendor search expected 200, got %d", rrVendorOther.Code)
	}
	var vendorOtherResp model.UnifiedSearchResponse
	_ = json.Unmarshal(rrVendorOther.Body.Bytes(), &vendorOtherResp)
	for _, e := range vendorOtherResp.Entries {
		if strings.HasPrefix(e.ID, "lot:") || strings.HasPrefix(e.ID, "recall:") || strings.HasPrefix(e.ID, "snapshot:") {
			t.Fatalf("vendor should not see other supplier's lot/recall/snapshot: %+v", e)
		}
	}
	// Vendor searching customer name should not leak unmasked customer shipments
	rrVendorCust := doReq(t, srv, "GET", "/api/unified-search?term=华南电网", "vendor-tok", nil)
	if rrVendorCust.Code != http.StatusOK || strings.Contains(rrVendorCust.Body.String(), "华南电网巡检公司") {
		t.Fatalf("vendor should not leak unmasked customer name: %s", rrVendorCust.Body.String())
	}
}
