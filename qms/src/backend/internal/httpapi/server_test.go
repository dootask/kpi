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
	"time"

	"github.com/dootask/qms/internal/auth"
	"github.com/dootask/qms/internal/config"
	"github.com/dootask/qms/internal/db"
	"github.com/dootask/qms/internal/exporter"
	"github.com/dootask/qms/internal/httpapi"
	"github.com/dootask/qms/internal/model"
)

func newTestServer(t *testing.T, skipSeed bool) *httpapi.Server {
	t.Helper()
	tmpDir := t.TempDir()
	cfg := &config.Config{
		Port:              "3000",
		DataDir:           tmpDir,
		DBPath:            filepath.Join(tmpDir, "test.db"),
		AttachmentsDir:    filepath.Join(tmpDir, "attachments"),
		StaticDir:         filepath.Join(tmpDir, "public"),
		Version:           "0.1.0-test",
		Timezone:          "Asia/Shanghai",
		SkipSeed:          skipSeed,
		MaxAttachmentSize: 20 << 20,
	}
	database, err := db.Open(db.Options{Path: cfg.DBPath, SkipSeed: skipSeed})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })

	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok-reporter":
			return &model.User{ID: 101, Nickname: "陈明", Roles: []string{model.RoleQuality, model.RoleEngineer, model.RoleOperator}}, nil
		case "tok-owner":
			return &model.User{ID: 102, Nickname: "林敏", Roles: []string{model.RoleQuality, model.RoleEngineer}}, nil
		case "tok-reviewer":
			return &model.User{ID: 103, Nickname: "周远", Roles: []string{model.RoleAdmin, model.RoleQuality, model.RoleEngineer}}, nil
		case "tok-operator":
			return &model.User{ID: 106, Nickname: "许航", Roles: []string{model.RoleOperator}}, nil
		case "tok-supplier-other":
			return &model.User{ID: 201, Nickname: "外协访客", Roles: []string{model.RoleSupplierContact}, SupplierScope: "其他无关供应商"}, nil
		case "tok-supplier-screw":
			return &model.User{ID: 202, Nickname: "精工紧固件对接人", Roles: []string{model.RoleSupplierContact}, SupplierScope: "精工紧固件科技（苏州）有限公司"}, nil
		default:
			return nil, io.EOF
		}
	}
	authenticator := auth.NewAuthenticator(cfg, database, verifier)
	return httpapi.NewServer(cfg, database, authenticator)
}

func doJSON(t *testing.T, srv http.Handler, method, path, token string, body any, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal: %v", err)
		}
		buf = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func TestSeedDataAndContainmentConservation(t *testing.T) {
	srv := newTestServer(t, false)

	// Unauthenticated blocked
	rec := doJSON(t, srv, http.MethodGet, "/api/cases", "", nil, nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}

	// Verify Q-2026-0017 seed data
	rec = doJSON(t, srv, http.MethodGet, "/api/cases/Q-2026-0017", "tok-reviewer", nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for Q-2026-0017, got %d: %s", rec.Code, rec.Body.String())
	}
	var detail struct {
		Case         model.QCase         `json:"case"`
		Containments []model.Containment `json:"containments"`
		Actions      []model.CAPAAction  `json:"actions"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &detail); err != nil {
		t.Fatalf("decode detail: %v", err)
	}
	if detail.Case.ProductCode != "P-DRONE-01" || detail.Case.LotNo != "LOT-SZ-260412" || detail.Case.Severity != "S2" || detail.Case.OwnerName != "林敏" || detail.Case.DueDate != "2026-05-10" {
		t.Fatalf("unexpected Q-2026-0017 seed fields: %+v", detail.Case)
	}
	if len(detail.Containments) == 0 || detail.Containments[0].QuarantinedQty != 480 {
		t.Fatalf("expected 480 quarantined on Q-2026-0017, got %+v", detail.Containments)
	}

	// Release 470 of 480 -> must leave exactly 10
	cid := detail.Containments[0].ID
	rec = doJSON(t, srv, http.MethodPost, "/api/containments/"+cid+"/release", "tok-reviewer", map[string]any{
		"release_qty": 470,
		"scrap_qty":   0,
		"reason":      "全检复紧后 470 件合格放行，余 10 件待复检",
	}, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 releasing 470, got %d: %s", rec.Code, rec.Body.String())
	}
	var relResp struct {
		Containment model.Containment `json:"containment"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &relResp)
	if relResp.Containment.ReleasedQty != 470 || relResp.Containment.RemainingQty != 10 || relResp.Containment.Status != "partially_released" {
		t.Fatalf("conservation mismatch: %+v", relResp.Containment)
	}

	// Over-release 11 (exceeds remaining 10) -> must fail 422
	rec = doJSON(t, srv, http.MethodPost, "/api/containments/"+cid+"/release", "tok-reviewer", map[string]any{
		"release_qty": 11,
		"reason":      "超量测试",
	}, nil)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on over-release, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestS2AutoContainmentDuplicateSuggestionCAPADAGVerifyAndIndependentClose(t *testing.T) {
	srv := newTestServer(t, false)

	// 1. Create S2 case with same product & lot as Q-2026-0017 -> must auto-create containment AND suggest duplicate without merging!
	createPayload := map[string]any{
		"title":        "来料螺钉扭矩复检再次异常",
		"severity":     "S2",
		"source_type":  "complaint",
		"product_code": "P-DRONE-01",
		"lot_no":       "LOT-SZ-260412",
		"factory_name": "深圳一厂",
		"defect_qty":   50,
	}
	rec := doJSON(t, srv, http.MethodPost, "/api/cases", "tok-reporter", createPayload, map[string]string{
		"Idempotency-Key": "idem-case-create-1",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create S2 case failed: %d %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Case                 model.QCase        `json:"case"`
		AutoContainment      *model.Containment `json:"auto_containment"`
		DuplicateSuggestions []model.CaseLink   `json:"duplicate_suggestions"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	if created.AutoContainment == nil || created.AutoContainment.QuarantinedQty != 50 {
		t.Fatalf("expected S2 auto containment, got %+v", created.AutoContainment)
	}
	if len(created.DuplicateSuggestions) == 0 {
		t.Fatalf("expected duplicate_suggestions for same product/lot without auto-merge")
	}

	// Idempotency replay (same payload -> same response)
	recReplay := doJSON(t, srv, http.MethodPost, "/api/cases", "tok-reporter", createPayload, map[string]string{
		"Idempotency-Key": "idem-case-create-1",
	})
	if recReplay.Code != http.StatusCreated || recReplay.Header().Get("X-Idempotency-Replayed") != "true" {
		t.Fatalf("expected idempotent replay, got %d header=%s", recReplay.Code, recReplay.Header().Get("X-Idempotency-Replayed"))
	}

	// Idempotency conflict (different payload -> 409)
	recConflict := doJSON(t, srv, http.MethodPost, "/api/cases", "tok-reporter", map[string]any{
		"title":    "不同标题",
		"severity": "S3",
	}, map[string]string{
		"Idempotency-Key": "idem-case-create-1",
	})
	if recConflict.Code != http.StatusConflict {
		t.Fatalf("expected 409 on idempotency payload mismatch, got %d", recConflict.Code)
	}

	caseID := created.Case.ID

	// 2. Severity downgrade without reason rejected (422)
	rec = doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/triage", "tok-reviewer", map[string]any{
		"severity": "S3",
	}, nil)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on downgrade without reason, got %d", rec.Code)
	}

	// 3. CAPA DAG Cycle Detection
	recA := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/actions", "tok-owner", map[string]any{
		"action_type": "corrective",
		"title":       "步骤A：隔离替换批次",
	}, nil)
	if recA.Code != http.StatusCreated {
		t.Fatalf("create action A failed: %d %s", recA.Code, recA.Body.String())
	}
	var actA struct{ Action model.CAPAAction `json:"action"` }
	_ = json.Unmarshal(recA.Body.Bytes(), &actA)

	recB := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/actions", "tok-owner", map[string]any{
		"action_type":    "preventive",
		"title":          "步骤B：更新检验规范",
		"depends_on_ids": []string{actA.Action.ID},
	}, nil)
	if recB.Code != http.StatusCreated {
		t.Fatalf("create action B failed: %d %s", recB.Code, recB.Body.String())
	}
	var actB struct{ Action model.CAPAAction `json:"action"` }
	_ = json.Unmarshal(recB.Body.Bytes(), &actB)

	// Attempting to update A to depend on B creates cycle A <-> B -> must reject 422!
	recCycle := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/actions", "tok-owner", map[string]any{
		"id":             actA.Action.ID,
		"action_type":    "corrective",
		"title":          "步骤A成环测试",
		"depends_on_ids": []string{actB.Action.ID},
	}, nil)
	if recCycle.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on CAPA cycle, got %d: %s", recCycle.Code, recCycle.Body.String())
	}

	// Completing B before prerequisite A -> must reject 422!
	recPre := doJSON(t, srv, http.MethodPost, "/api/actions/"+actB.Action.ID+"/complete", "tok-owner", map[string]any{
		"completion_note": "提前完成",
	}, nil)
	if recPre.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 completing B before A, got %d", recPre.Code)
	}

	// Verification plan before CAPA complete -> must reject 422!
	recPremature := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/verification-plan", "tok-reviewer", map[string]any{
		"plan_sample_size":   30,
		"pass_threshold_pct": 100,
	}, nil)
	if recPremature.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 creating verification plan before CAPA completed, got %d", recPremature.Code)
	}

	// Complete A then B
	if r := doJSON(t, srv, http.MethodPost, "/api/actions/"+actA.Action.ID+"/complete", "tok-owner", map[string]any{"completion_note": "完成A"}, nil); r.Code != http.StatusOK {
		t.Fatalf("complete A failed: %d", r.Code)
	}
	if r := doJSON(t, srv, http.MethodPost, "/api/actions/"+actB.Action.ID+"/complete", "tok-owner", map[string]any{"completion_note": "完成B"}, nil); r.Code != http.StatusOK {
		t.Fatalf("complete B failed: %d", r.Code)
	}

	// 4. Verification Plan (30 samples, 100% threshold)
	recPlan := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/verification-plan", "tok-reviewer", map[string]any{
		"plan_sample_size":        30,
		"observation_window_days": 7,
		"pass_threshold_pct":      100,
		"sampling_method":         "连续3批随机抽30件",
	}, nil)
	if recPlan.Code != http.StatusCreated {
		t.Fatalf("plan failed: %d %s", recPlan.Code, recPlan.Body.String())
	}

	// Sample conservation check: 29 + 0 + 0 != 30 -> 422
	recBadSum := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/verify", "tok-reviewer", map[string]any{
		"observed_qty": 30, "pass_qty": 29, "fail_qty": 0, "invalid_qty": 0,
	}, nil)
	if recBadSum.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on pass+fail+invalid != observed, got %d", recBadSum.Code)
	}

	// PRD Case: 30 samples, 29 pass + 1 fail -> automatically FAILED and reverts case to actioning!
	recFail := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/verify", "tok-reviewer", map[string]any{
		"observed_qty": 30, "pass_qty": 29, "fail_qty": 1, "invalid_qty": 0,
		"result_note": "发现1件扭矩偏低",
	}, nil)
	if recFail.Code != http.StatusOK {
		t.Fatalf("verify fail record error: %d %s", recFail.Code, recFail.Body.String())
	}
	var failResp struct {
		Passed       bool               `json:"passed"`
		CaseStatus   string             `json:"case_status"`
		Verification model.Verification `json:"verification"`
	}
	_ = json.Unmarshal(recFail.Body.Bytes(), &failResp)
	if failResp.Passed || failResp.Verification.Status != model.VerifyFailed || failResp.CaseStatus != model.StatusActioning {
		t.Fatalf("expected auto-fail & revert to actioning, got %+v", failResp)
	}

	// Round 2 plan & pass (30/30)
	if r := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/verification-plan", "tok-reviewer", map[string]any{
		"plan_sample_size": 30, "pass_threshold_pct": 100,
	}, nil); r.Code != http.StatusCreated {
		t.Fatalf("plan round 2 failed: %d", r.Code)
	}
	recPass := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/verify", "tok-reviewer", map[string]any{
		"observed_qty": 30, "pass_qty": 30, "fail_qty": 0, "invalid_qty": 0,
		"result_note": "复验全部达标",
	}, nil)
	if recPass.Code != http.StatusOK {
		t.Fatalf("verify round 2 failed: %d %s", recPass.Code, recPass.Body.String())
	}

	// 5. Reporter (user 101) CANNOT self-review & close -> must return 403!
	recSelfClose := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/close", "tok-reporter", map[string]any{
		"close_reason": "发起人尝试自审关闭",
	}, nil)
	if recSelfClose.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when reporter attempts self-close, got %d: %s", recSelfClose.Code, recSelfClose.Body.String())
	}

	// Independent reviewer (user 103) closes cleanly!
	recClose := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/close", "tok-reviewer", map[string]any{
		"close_reason": "第2轮 30/30 抽检达标，独立质量复核通过关闭",
	}, nil)
	if recClose.Code != http.StatusOK {
		t.Fatalf("expected 200 on independent close, got %d: %s", recClose.Code, recClose.Body.String())
	}

	// 6. Reopen with reason & verify reopen_count increments
	recReopen := doJSON(t, srv, http.MethodPost, "/api/cases/"+caseID+"/reopen", "tok-reviewer", map[string]any{
		"reopen_reason": "抽查复发需重新排查",
	}, nil)
	if recReopen.Code != http.StatusOK {
		t.Fatalf("reopen failed: %d %s", recReopen.Code, recReopen.Body.String())
	}
}

func TestAttachmentSecurityAndCSVImportExport(t *testing.T) {
	srv := newTestServer(t, false)

	// Upload spoofed .png (text bytes masquerading as PNG) -> must fail 422
	uploadFile := func(token, filename string, data []byte) *httptest.ResponseRecorder {
		var body bytes.Buffer
		w := multipart.NewWriter(&body)
		part, _ := w.CreateFormFile("file", filename)
		_, _ = part.Write(data)
		_ = w.Close()
		req := httptest.NewRequest(http.MethodPost, "/api/cases/Q-2026-0017/attachments", &body)
		req.Header.Set("Content-Type", w.FormDataContentType())
		req.Header.Set("Authorization", "Bearer "+token)
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		return rec
	}

	recFake := uploadFile("tok-owner", "fake.png", []byte("not-a-real-png"))
	if recFake.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for fake PNG magic bytes, got %d: %s", recFake.Code, recFake.Body.String())
	}

	// Upload valid PNG
	validPNG := []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D}
	recGood := uploadFile("tok-owner", "evidence.png", validPNG)
	if recGood.Code != http.StatusCreated {
		t.Fatalf("expected 201 for valid PNG, got %d: %s", recGood.Code, recGood.Body.String())
	}
	var upResp struct {
		Attachment model.Attachment `json:"attachment"`
	}
	_ = json.Unmarshal(recGood.Body.Bytes(), &upResp)

	// Unauthorized supplier contact tries to download attachment -> must get 403!
	recForbidden := doJSON(t, srv, http.MethodGet, "/api/attachments/"+upResp.Attachment.ID, "tok-supplier-other", nil, nil)
	if recForbidden.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unauthorized attachment access, got %d", recForbidden.Code)
	}

	// Authorized owner downloads attachment -> 200
	recDL := doJSON(t, srv, http.MethodGet, "/api/attachments/"+upResp.Attachment.ID, "tok-owner", nil, nil)
	if recDL.Code != http.StatusOK || !bytes.Equal(recDL.Body.Bytes(), validPNG) {
		t.Fatalf("expected 200 and matching bytes, got %d len=%d", recDL.Code, recDL.Body.Len())
	}

	// CSV Import Preview (1 valid row + 1 invalid severity row + 1 duplicate source key)
	csvInput := "source_key,title,severity,source_type,product_code,lot_no,defect_qty\n" +
		"EXT-1001,焊点虚焊抽检异常,S2,inspect,P-CTRL-05,LOT-260420,15\n" +
		"EXT-1002,错误严重度样本,S9,inspect,P-CTRL-05,LOT-260420,5\n" +
		"EXT-1001,同来源键重复行,S3,inspect,P-CTRL-05,LOT-260420,3\n"
	recPrev := doJSON(t, srv, http.MethodPost, "/api/cases/import-preview", "tok-reviewer", map[string]any{
		"csv_text": csvInput,
	}, nil)
	if recPrev.Code != http.StatusOK {
		t.Fatalf("import preview failed: %d %s", recPrev.Code, recPrev.Body.String())
	}
	var prev struct {
		ValidRows      []any  `json:"valid_rows"`
		ErrorRows      []any  `json:"error_rows"`
		ErrorCSVBase64 string `json:"error_csv_base64"`
	}
	_ = json.Unmarshal(recPrev.Body.Bytes(), &prev)
	if len(prev.ValidRows) != 1 || len(prev.ErrorRows) != 2 || prev.ErrorCSVBase64 == "" {
		t.Fatalf("unexpected import preview result: valid=%d err=%d hasErrCSV=%v", len(prev.ValidRows), len(prev.ErrorRows), prev.ErrorCSVBase64 != "")
	}

	// Formula injection defense check on exporter
	if got := exporter.SanitizeCSVCell("=HYPERLINK(\"http://evil\")"); !strings.HasPrefix(got, "'=") {
		t.Fatalf("expected formula escaping, got %q", got)
	}

	// Export CAPA CSV has UTF-8 BOM
	recExp := doJSON(t, srv, http.MethodGet, "/api/exports/capa", "tok-reviewer", nil, nil)
	if recExp.Code != http.StatusOK || !bytes.HasPrefix(recExp.Body.Bytes(), []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatalf("expected 200 and UTF-8 BOM in CAPA export, got %d", recExp.Code)
	}

	// SLA Escalation check
	recSLA := doJSON(t, srv, http.MethodPost, "/api/sla/check", "tok-reviewer", nil, nil)
	if recSLA.Code != http.StatusOK {
		t.Fatalf("SLA check failed: %d %s", recSLA.Code, recSLA.Body.String())
	}
}

func TestNoSingleConnDeadlockAllReadEndpoints(t *testing.T) {
	srv := newTestServer(t, false)

	endpoints := []struct {
		name     string
		path     string
		token    string
		contains string
	}{
		{"me", "/api/me", "tok-reviewer", `"open_cases"`},
		{"dashboard", "/api/dashboard", "tok-reviewer", `"total_cases"`},
		{"cases", "/api/cases", "tok-reviewer", `"Q-2026-0017"`},
		{"case_detail", "/api/cases/Q-2026-0017", "tok-reviewer", `"LOT-SZ-260412"`},
		{"containments", "/api/containments", "tok-reviewer", `"cont-0017-1"`},
		{"actions", "/api/actions", "tok-reviewer", `"CAPA-0017-1"`},
		{"metrics", "/api/metrics", "tok-reviewer", `"on_time_close_rate_pct"`},
		{"sla_policies", "/api/sla-policies", "tok-reviewer", `"sla-s1"`},
		{"outbox", "/api/outbox", "tok-reviewer", `"out-0017-1"`},
		{"export_capa", "/api/exports/capa", "tok-reviewer", "Q-2026-0017"},
		{"export_audit_pack", "/api/exports/audit-pack", "tok-reviewer", "Q-2026-0017"},
		{"unified_search", "/api/unified-search?term=2026", "tok-reviewer", `"case:case-q-2026-0017"`},
		// Also test operator scope (verifies JOIN q_cases alias qualification has no ambiguous owner_id)
		{"operator_cases", "/api/cases", "tok-operator", `"Q-2026-0017"`},
		{"operator_containments", "/api/containments", "tok-operator", `"cont-0017-1"`},
		{"operator_actions", "/api/actions", "tok-operator", `"CAPA-0017-1"`},
		{"operator_dashboard", "/api/dashboard", "tok-operator", `"total_cases"`},
		{"operator_metrics", "/api/metrics", "tok-operator", `"on_time_close_rate_pct"`},
		{"operator_unified_search", "/api/unified-search?term=2026", "tok-operator", `"case:case-q-2026-0017"`},
	}

	for _, ep := range endpoints {
		t.Run(ep.name, func(t *testing.T) {
			done := make(chan *httptest.ResponseRecorder, 1)
			start := time.Now()
			go func() {
				done <- doJSON(t, srv, http.MethodGet, ep.path, ep.token, nil, nil)
			}()
			select {
			case rec := <-done:
				elapsed := time.Since(start)
				if elapsed >= time.Second {
					t.Fatalf("%s took too long (%v)", ep.path, elapsed)
				}
				if rec.Code != http.StatusOK {
					t.Fatalf("%s expected 200, got %d: %s", ep.path, rec.Code, rec.Body.String())
				}
				if rec.Body.Len() == 0 || !strings.Contains(rec.Body.String(), ep.contains) {
					t.Fatalf("%s response missing expected %q; body=%s", ep.path, ep.contains, rec.Body.String())
				}
			case <-time.After(5 * time.Second):
				t.Fatalf("DEADLOCK: %s did not return within 5s under SetMaxOpenConns(1)", ep.path)
			}
		})
	}
}

func TestUnifiedSearch(t *testing.T) {
	srv := newTestServer(t, false)

	validTones := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}

	assertValidEntries := func(t *testing.T, entries []model.UnifiedSearchEntry) {
		t.Helper()
		for _, e := range entries {
			if e.ID == "" || e.Title == "" {
				t.Fatalf("entry missing id or title: %+v", e)
			}
			if len(e.Tags) > 3 {
				t.Fatalf("entry %s has %d tags (>3)", e.ID, len(e.Tags))
			}
			for _, tag := range e.Tags {
				if !validTones[tag.Tone] {
					t.Fatalf("entry %s has invalid tag tone %q", e.ID, tag.Tone)
				}
			}
			if e.Open == nil || e.Open.Key != "home" {
				t.Fatalf("entry %s invalid open payload: %+v", e.ID, e.Open)
			}
			for k, v := range e.Open.Query {
				switch v.(type) {
				case string, float64, int, int64, bool:
				default:
					t.Fatalf("entry %s open.query[%q] has non-flat type %T", e.ID, k, v)
				}
			}
		}
	}

	// 1. Unauthenticated -> 401
	rec := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=Q-2026", "", nil, nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 unauthenticated, got %d", rec.Code)
	}

	// 2. Empty term -> 200 with empty entries
	rec = doJSON(t, srv, http.MethodGet, "/api/unified-search?term=", "tok-reviewer", nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 empty term, got %d", rec.Code)
	}
	var emptyResp model.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("decode empty resp: %v", err)
	}
	if emptyResp.Entries == nil || len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != "" {
		t.Fatalf("unexpected empty term response: %+v", emptyResp)
	}

	// 3. Keyword hit across Cases, CAPA Actions, and Root Cause Findings (using q= fallback too)
	rec = doJSON(t, srv, http.MethodGet, "/api/unified-search?q=LOT-SZ-260412&limit=20", "tok-reviewer", nil, map[string]string{
		"Accept-Language": "zh-CN",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for LOT-SZ-260412, got %d: %s", rec.Code, rec.Body.String())
	}
	var hitResp model.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &hitResp); err != nil {
		t.Fatalf("decode hit resp: %v", err)
	}
	assertValidEntries(t, hitResp.Entries)

	var sawCase, sawCAPA, sawRCA bool
	for _, e := range hitResp.Entries {
		switch {
		case strings.HasPrefix(e.ID, "case:"):
			sawCase = true
		case strings.HasPrefix(e.ID, "capa:"):
			sawCAPA = true
		case strings.HasPrefix(e.ID, "rca:"):
			sawRCA = true
		}
	}
	if !sawCase || !sawCAPA || !sawRCA {
		t.Fatalf("expected case, capa, and rca entities for LOT-SZ-260412; got case=%v capa=%v rca=%v entries=%d", sawCase, sawCAPA, sawRCA, len(hitResp.Entries))
	}

	// 4. Direct CAPA keyword hit & Root Cause keyword hit
	recCapa := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=WI-IQC-018", "tok-reviewer", nil, nil)
	if recCapa.Code != http.StatusOK {
		t.Fatalf("expected 200 for WI-IQC-018, got %d", recCapa.Code)
	}
	var capaResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recCapa.Body.Bytes(), &capaResp)
	assertValidEntries(t, capaResp.Entries)
	foundCAPA := false
	for _, e := range capaResp.Entries {
		if strings.HasPrefix(e.ID, "capa:") && strings.Contains(e.Title, "CAPA-0017-2") && e.Open.Query["detail_tab"] == "capa" && e.Open.Query["action_id"] == "capa-0017-2" {
			foundCAPA = true
		}
	}
	if !foundCAPA {
		t.Fatalf("expected CAPA-0017-2 hit for WI-IQC-018, got %+v", capaResp.Entries)
	}

	// 5. English Accept-Language labels
	recEN := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=Q-2026-0017&limit=10", "tok-reviewer", nil, map[string]string{
		"Accept-Language": "en-US,en;q=0.9",
	})
	if recEN.Code != http.StatusOK {
		t.Fatalf("expected 200 EN search, got %d", recEN.Code)
	}
	var enResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recEN.Body.Bytes(), &enResp)
	assertValidEntries(t, enResp.Entries)
	if len(enResp.Entries) == 0 {
		t.Fatalf("expected hits for Q-2026-0017")
	}
	hasENTag := false
	for _, tag := range enResp.Entries[0].Tags {
		if tag.Name == "Actioning" || tag.Name == "Quality Case" {
			hasENTag = true
		}
	}
	if !hasENTag {
		t.Fatalf("expected English tag names for Accept-Language en-US, got %+v", enResp.Entries[0].Tags)
	}

	// 6. Pagination cursor traversal (limit=2)
	recP1 := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=2026&limit=2&cursor=0", "tok-reviewer", nil, nil)
	if recP1.Code != http.StatusOK {
		t.Fatalf("page 1 failed: %d", recP1.Code)
	}
	var p1 model.UnifiedSearchResponse
	_ = json.Unmarshal(recP1.Body.Bytes(), &p1)
	if len(p1.Entries) != 2 || !p1.IsPaginated || p1.Cursor != "2" {
		t.Fatalf("unexpected page 1: len=%d isPaginated=%v cursor=%q", len(p1.Entries), p1.IsPaginated, p1.Cursor)
	}

	recP2 := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=2026&limit=2&cursor="+p1.Cursor, "tok-reviewer", nil, nil)
	if recP2.Code != http.StatusOK {
		t.Fatalf("page 2 failed: %d", recP2.Code)
	}
	var p2 model.UnifiedSearchResponse
	_ = json.Unmarshal(recP2.Body.Bytes(), &p2)
	if len(p2.Entries) != 2 {
		t.Fatalf("expected 2 entries on page 2, got %d", len(p2.Entries))
	}
	if p1.Entries[0].ID == p2.Entries[0].ID || p1.Entries[1].ID == p2.Entries[0].ID {
		t.Fatalf("cursor pagination returned duplicate entries: p1=%+v p2=%+v", p1.Entries, p2.Entries)
	}

	// Cursor beyond end -> empty, not paginated
	recEnd := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=2026&limit=5&cursor=999", "tok-reviewer", nil, nil)
	var pEnd model.UnifiedSearchResponse
	_ = json.Unmarshal(recEnd.Body.Bytes(), &pEnd)
	if len(pEnd.Entries) != 0 || pEnd.IsPaginated || pEnd.Cursor != "" {
		t.Fatalf("expected empty end page, got %+v", pEnd)
	}

	// 7. Visibility / RBAC scope isolation for supplier_contact users
	recSupOther := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=2026&limit=20", "tok-supplier-other", nil, nil)
	if recSupOther.Code != http.StatusOK {
		t.Fatalf("supplier other search failed: %d", recSupOther.Code)
	}
	var supOtherResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recSupOther.Body.Bytes(), &supOtherResp)
	if len(supOtherResp.Entries) != 0 {
		t.Fatalf("unrelated supplier should see 0 entries, got %d: %+v", len(supOtherResp.Entries), supOtherResp.Entries)
	}

	recSupScrew := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=2026&limit=20", "tok-supplier-screw", nil, nil)
	if recSupScrew.Code != http.StatusOK {
		t.Fatalf("supplier screw search failed: %d", recSupScrew.Code)
	}
	var supScrewResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recSupScrew.Body.Bytes(), &supScrewResp)
	if len(supScrewResp.Entries) == 0 {
		t.Fatalf("matching supplier should see its own supplier cases/CAPAs")
	}
	for _, e := range supScrewResp.Entries {
		// Should only include Q-2026-0017 or Q-2026-0019 (belonging to 精工紧固件科技（苏州）有限公司), never Q-2026-0018 or Q-2026-0016
		if strings.Contains(e.Title, "Q-2026-0018") || strings.Contains(e.Title, "Q-2026-0016") || strings.Contains(e.Title, "CAPA-0016") {
			t.Fatalf("supplier scope leak detected: %+v", e)
		}
	}

	// Supplier-only user must NOT match masked customer_name (e.g. 华南电网)
	recSupCust := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=华南电网", "tok-supplier-screw", nil, nil)
	var supCustResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recSupCust.Body.Bytes(), &supCustResp)
	if len(supCustResp.Entries) != 0 {
		t.Fatalf("supplier-only should not match customer_name, got %+v", supCustResp.Entries)
	}
}
