package service_test

import (
	"bytes"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/dootask/submittal/internal/auth"
	"github.com/dootask/submittal/internal/config"
	"github.com/dootask/submittal/internal/db"
	"github.com/dootask/submittal/internal/pdfgen"
	"github.com/dootask/submittal/internal/service"
)

func setupTestService(t *testing.T) (*service.Service, *auth.User) {
	t.Helper()
	tmp := t.TempDir()
	cfg := &config.Config{
		Port:            "3000",
		DataDir:         tmp,
		DBPath:          filepath.Join(tmp, "submittal.db"),
		FilesDir:        filepath.Join(tmp, "files"),
		PackagesDir:     filepath.Join(tmp, "packages"),
		StaticDir:       tmp,
		OrgName:         "Test Engineering Control",
		DefaultTimezone: "Asia/Shanghai",
		MaxUploadMB:     10,
		Version:         "0.1.0",
	}
	database, err := db.Open(cfg.DBPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })

	if mode := strings.ToLower(db.JournalMode(database)); mode != "wal" {
		t.Fatalf("expected WAL mode, got %s", mode)
	}

	svc, err := service.New(database, cfg)
	if err != nil {
		t.Fatalf("init service: %v", err)
	}
	user := &auth.User{UserID: 201, Nickname: "王工", IsAdmin: true}
	return svc, user
}

func samplePDFBytes(tag string) []byte {
	raw, _ := pdfgen.BuildWatermarkedPackagePDF("TEST DOC "+tag, "TEST", []string{"Line 1 " + tag})
	return raw
}

func TestSeedDataPresent(t *testing.T) {
	svc, _ := setupTestService(t)
	res, err := svc.ListSubmittals(service.ListFilter{Discipline: "architecture", Revision: "R2"})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	found := false
	for _, it := range res.Items {
		if it.SubmittalNo == "SUB-TH-260501-022" {
			found = true
			if it.ApplicableZones != "A1/A2 楼" || it.Status != "approved_with_conditions" || it.OpenConditionCount != 1 {
				t.Fatalf("unexpected seed state: %+v", it)
			}
		}
	}
	if !found {
		t.Fatalf("mandatory seed SUB-TH-260501-022 not found")
	}
}

func TestPrecheckRejectionDoesNotIncrementFormalRound(t *testing.T) {
	svc, user := setupTestService(t)

	detail, err := svc.CreateSubmittal(user, service.CreateSubmittalInput{
		Title:           "防火封堵材料报审测试",
		ProjectCode:     "TH-2026",
		ProjectName:     "天河智谷二期",
		SubmittalType:   "material",
		Discipline:      "fire",
		SpecSection:     "GB 23864-2009",
		Supplier:        "安泰防火材料",
		DrawingRef:      "FP-101 Rev.A",
		ApplicableZones: "A1 楼管井",
	})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	subID := detail.Submittal.ID

	// Upload primary doc but NO test_report
	_, err = svc.UploadDocumentFile(user, subID, 0, "submittal_doc", "spec_R1.pdf", samplePDFBytes("firestop"), 5)
	if err != nil {
		t.Fatalf("upload: %v", err)
	}

	// Precheck requiring test report should fail and keep formal_round_count == 0
	afterPre, err := svc.PrecheckSubmittal(user, subID, service.PrecheckInput{
		Passed:            true,
		RequireTestReport: true,
		Notes:             "缺少耐火封堵型式检测报告",
	})
	if err != nil {
		t.Fatalf("precheck: %v", err)
	}
	if afterPre.Submittal.Status != "precheck" {
		t.Fatalf("expected precheck status, got %s", afterPre.Submittal.Status)
	}
	if afterPre.Submittal.FormalRoundCount != 0 {
		t.Fatalf("precheck rejection must NOT increment formal_round_count, got %d", afterPre.Submittal.FormalRoundCount)
	}
	if afterPre.Revisions[0].PrecheckPassed {
		t.Fatalf("expected precheckPassed=false when test report missing")
	}

	// Submitting before precheck passes must fail with 409
	if _, err := svc.SubmitForReview(user, subID, service.SubmitInput{}); err == nil {
		t.Fatalf("expected error submitting before precheck passes")
	}
}

func TestParallelRejectAndSerialStepGatingAndPageCommentBounds(t *testing.T) {
	svc, user := setupTestService(t)

	detail, err := svc.CreateSubmittal(user, service.CreateSubmittalInput{
		Title:           "配电箱深化图测试",
		ProjectCode:     "TH-2026",
		ProjectName:     "天河智谷二期",
		SubmittalType:   "shop_drawing",
		Discipline:      "mep",
		DrawingRef:      "E-201 Rev.A",
		ApplicableZones: "B1 配电房",
	})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	subID := detail.Submittal.ID

	doc, err := svc.UploadDocumentFile(user, subID, 0, "drawing", "panel_R1.pdf", samplePDFBytes("panel"), 6)
	if err != nil {
		t.Fatalf("upload: %v", err)
	}

	// Spoofed magic bytes must fail
	if _, err := svc.UploadDocumentFile(user, subID, 0, "test_report", "fake.pdf", []byte("NOT_A_PDF_HEADER"), 2); err == nil {
		t.Fatalf("expected magic_mismatch error for fake PDF")
	}

	_, err = svc.PrecheckSubmittal(user, subID, service.PrecheckInput{Passed: true})
	if err != nil {
		t.Fatalf("precheck: %v", err)
	}

	submitted, err := svc.SubmitForReview(user, subID, service.SubmitInput{
		Route: &service.ConfigureReviewRouteInput{
			Name: "机电串并行审查",
			Mode: "hybrid",
			Steps: []service.ReviewStepSpec{
				{StepOrder: 1, StepMode: "parallel", RoleName: "supervisor", ReviewerName: "王工"},
				{StepOrder: 1, StepMode: "parallel", RoleName: "designer", ReviewerName: "吴工"},
				{StepOrder: 2, StepMode: "serial", RoleName: "owner", ReviewerName: "刘总"},
			},
		},
	})
	if err != nil {
		t.Fatalf("submit: %v", err)
	}
	if submitted.Submittal.FormalRoundCount != 1 {
		t.Fatalf("expected formal_round_count=1, got %d", submitted.Submittal.FormalRoundCount)
	}
	steps := submitted.Routes[0].Steps
	if len(steps) != 3 {
		t.Fatalf("expected 3 steps, got %d", len(steps))
	}

	// Page comment beyond doc.PageCount (6) must be rejected
	if _, err := svc.AddReviewComment(user, steps[0].ID, service.AddCommentInput{
		DocumentFileID: doc.ID,
		PageNumber:     7,
		Category:       "defect",
		Content:        "超页码批注应被拒绝",
	}); err == nil {
		t.Fatalf("expected page_out_of_range error for page 7 on 6-page doc")
	}

	// Valid page comment (page 4) succeeds
	if _, err := svc.AddReviewComment(user, steps[0].ID, service.AddCommentInput{
		DocumentFileID: doc.ID,
		PageNumber:     4,
		Category:       "clarification",
		Content:        "第4页一次系统图母排规格请核对",
	}); err != nil {
		t.Fatalf("valid page comment failed: %v", err)
	}

	// Serial step 2 cannot decide while step 1 is still active
	if _, err := svc.SubmitReviewDecision(user, steps[2].ID, service.ReviewDecisionInput{
		Decision: "approved",
		Notes:    "抢跑审批",
	}); err == nil {
		t.Fatalf("expected serial_step_blocked error when deciding step 2 before step 1")
	}

	// Step 1a approves, Step 1b rejects -> parallel single rejection immediately enters revise_required
	if _, err := svc.SubmitReviewDecision(user, steps[0].ID, service.ReviewDecisionInput{
		Decision: "approved",
		Notes:    "监理同意",
	}); err != nil {
		t.Fatalf("step 1a approve: %v", err)
	}
	afterReject, err := svc.SubmitReviewDecision(user, steps[1].ID, service.ReviewDecisionInput{
		Decision: "revise_required",
		Notes:    "断路器脱扣曲线未满足选择性保护，退回修订",
	})
	if err != nil {
		t.Fatalf("step 1b reject: %v", err)
	}
	if afterReject.Submittal.Status != "revise_required" {
		t.Fatalf("expected revise_required after parallel reject, got %s", afterReject.Submittal.Status)
	}
}

func TestConditionClosureGateDistributionAndSupersede(t *testing.T) {
	svc, user := setupTestService(t)

	// Find seeded SUB-TH-260501-022 (R2 approved_with_conditions with 1 open condition)
	list, err := svc.ListSubmittals(service.ListFilter{Discipline: "architecture", Revision: "R2"})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	var subID int64
	for _, it := range list.Items {
		if it.SubmittalNo == "SUB-TH-260501-022" {
			subID = it.ID
		}
	}
	if subID == 0 {
		t.Fatalf("seed SUB-TH-260501-022 not found")
	}

	// 1. Distribute while condition is still open MUST fail
	if _, err := svc.DistributeSubmittal(user, subID, service.DistributeInput{}); err == nil {
		t.Fatalf("expected open_conditions_exist error when distributing with open condition")
	}

	detail, err := svc.GetSubmittalDetail(subID)
	if err != nil {
		t.Fatalf("detail: %v", err)
	}
	condID := detail.Conditions[0].ID
	r2ID := detail.Submittal.CurrentRevisionID

	// 2. Closing condition without evidence file or field record MUST fail
	if _, err := svc.CloseCondition(user, condID, service.CloseConditionInput{ClosureNotes: "口头确认"}); err == nil {
		t.Fatalf("expected evidence_required error when closing condition without evidence")
	}

	// 3. Upload fire resistance test report and close condition
	evFile, err := svc.UploadDocumentFile(user, subID, r2ID, "condition_evidence", "耐火检测报告_2026_R2.pdf", samplePDFBytes("fire-test-2026"), 10)
	if err != nil {
		t.Fatalf("upload evidence: %v", err)
	}
	if _, err := svc.CloseCondition(user, condID, service.CloseConditionInput{
		EvidenceFileID: evFile.ID,
		ClosureNotes:   "已提交型式耐火检测报告",
	}); err != nil {
		t.Fatalf("close condition: %v", err)
	}

	// 4. Now distribute R2 -> succeeds!
	distR2, err := svc.DistributeSubmittal(user, subID, service.DistributeInput{
		Recipients: []service.Recipient{{UserID: 101, Name: "周明", Org: "总包", Role: "现场技术"}},
	})
	if err != nil {
		t.Fatalf("distribute R2: %v", err)
	}
	if distR2.Submittal.Status != "distributed" {
		t.Fatalf("expected distributed status, got %s", distR2.Submittal.Status)
	}

	// Distributed submittal cannot be deleted!
	if err := svc.DeleteSubmittal(user, subID); err == nil {
		t.Fatalf("expected error deleting distributed submittal")
	}

	// Download R2 package -> succeeds and has %PDF-1.4 header
	pkgBytes, _, sha, err := svc.GetPackageDownload(subID, r2ID)
	if err != nil {
		t.Fatalf("download R2 pkg: %v", err)
	}
	if !bytes.HasPrefix(pkgBytes, []byte("%PDF-1.4")) || sha == "" {
		t.Fatalf("invalid PDF package bytes")
	}

	// 5. Create R3, precheck, submit, approve, distribute -> R2 automatically superseded!
	r3Detail, err := svc.CreateRevision(user, subID, service.CreateRevisionInput{Summary: "更新五金供货批次 R3"})
	if err != nil {
		t.Fatalf("create R3: %v", err)
	}
	if r3Detail.Submittal.CurrentRevisionCode != "R3" {
		t.Fatalf("expected R3, got %s", r3Detail.Submittal.CurrentRevisionCode)
	}
	if _, err := svc.UploadDocumentFile(user, subID, 0, "submittal_doc", "防火门样品_R3.pdf", samplePDFBytes("r3-door"), 8); err != nil {
		t.Fatalf("upload R3 doc: %v", err)
	}
	if _, err := svc.PrecheckSubmittal(user, subID, service.PrecheckInput{Passed: true}); err != nil {
		t.Fatalf("precheck R3: %v", err)
	}
	r3Sub, err := svc.SubmitForReview(user, subID, service.SubmitInput{
		Route: &service.ConfigureReviewRouteInput{
			Name:  "快速单步复核",
			Mode:  "serial",
			Steps: []service.ReviewStepSpec{{StepOrder: 1, StepMode: "serial", RoleName: "supervisor", ReviewerName: "王工"}},
		},
	})
	if err != nil {
		t.Fatalf("submit R3: %v", err)
	}
	if _, err := svc.SubmitReviewDecision(user, r3Sub.Routes[0].Steps[0].ID, service.ReviewDecisionInput{Decision: "approved", Notes: "R3 同意"}); err != nil {
		t.Fatalf("approve R3: %v", err)
	}
	if _, err := svc.DistributeSubmittal(user, subID, service.DistributeInput{}); err != nil {
		t.Fatalf("distribute R3: %v", err)
	}

	// 6. Downloading superseded R2 package MUST return 410 Gone neutral notice!
	_, _, _, err = svc.GetPackageDownload(subID, r2ID)
	if err == nil {
		t.Fatalf("expected 410 Gone when downloading superseded R2 package")
	}
	apiErr, ok := err.(*service.APIError)
	if !ok || apiErr.Status != http.StatusGone || apiErr.Code != "revision_superseded" {
		t.Fatalf("expected 410 revision_superseded, got %v", err)
	}
}

func TestWorkdayClockAndCSVFormulaSanitization(t *testing.T) {
	svc, user := setupTestService(t)

	// Mon 2026-05-04 00:00 to Mon 2026-05-11 00:00 = 5 workdays (skips Sat/Sun)
	mon1 := time.Date(2026, 5, 4, 0, 0, 0, 0, time.UTC)
	mon2 := time.Date(2026, 5, 11, 0, 0, 0, 0, time.UTC)
	wd := service.CountWorkdays(mon1, mon2)
	if wd != 5.0 {
		t.Fatalf("expected 5.0 workdays, got %.2f", wd)
	}

	// Pause without reason must fail
	if _, err := svc.ControlWorkdayClock(user, 1, service.ClockControlInput{Action: "pause"}); err == nil {
		t.Fatalf("expected reason_required error when pausing clock without reason")
	}
	if _, err := svc.ControlWorkdayClock(user, 1, service.ClockControlInput{Action: "pause", Reason: "等待第三方试验报告"}); err != nil {
		t.Fatalf("pause clock: %v", err)
	}
	if _, err := svc.ControlWorkdayClock(user, 1, service.ClockControlInput{Action: "resume"}); err != nil {
		t.Fatalf("resume clock: %v", err)
	}

	// Formula sanitization
	if got := service.SanitizeCSVCell("=HYPERLINK(\"http://evil\")"); !strings.HasPrefix(got, "'=") {
		t.Fatalf("expected formula neutralization, got %q", got)
	}

	// CSV export has UTF-8 BOM
	csvBytes, err := svc.ExportCSV(service.ListFilter{})
	if err != nil {
		t.Fatalf("export csv: %v", err)
	}
	if !bytes.HasPrefix(csvBytes, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatalf("expected UTF-8 BOM in CSV export")
	}

	// CSV import preview & dedup
	importCSV := "\xEF\xBB\xBFsubmittal_no,source_key,title,project_code,project_name,submittal_type,discipline,drawing_ref,applicable_zones\n" +
		"SUB-TH-260501-022,SEED-SUB-022,重复行测试,TH-2026,天河智谷二期,sample,architecture,A-104,A1\n" +
		"SUB-TH-260510-099,IMP-099,应急照明灯具报审,TH-2026,天河智谷二期,equipment,mep,E-401,A1/A2\n" +
		"SUB-BAD,IMP-BAD,,TH-2026,天河智谷二期,invalid_type,mep,E-402,A1\n"
	prev, err := svc.PreviewCSVImport([]byte(importCSV))
	if err != nil {
		t.Fatalf("preview csv: %v", err)
	}
	if prev.ValidRows != 1 || prev.DuplicateRows != 1 || prev.ErrorRows != 1 {
		t.Fatalf("unexpected preview counts: %+v", prev)
	}
	res, err := svc.CommitCSVImport(user, []byte(importCSV))
	if err != nil {
		t.Fatalf("commit csv: %v", err)
	}
	if res["created"].(int) != 1 || res["skipped"].(int) != 1 || res["failed"].(int) != 1 {
		t.Fatalf("unexpected commit result: %+v", res)
	}
}

func TestDashboardAndMetricsNoDeadlock(t *testing.T) {
	svc, _ := setupTestService(t)
	dash, err := svc.GetDashboard()
	if err != nil {
		t.Fatalf("get dashboard: %v", err)
	}
	if dash.Metrics.TotalSubmittals < 6 || len(dash.OpenConditions) == 0 {
		t.Fatalf("unexpected dashboard metrics: %+v", dash.Metrics)
	}
	m, err := svc.GetMetrics()
	if err != nil {
		t.Fatalf("get metrics: %v", err)
	}
	if m.PendingAcknowledgements < 1 || m.SupersededRevisionsCount < 1 {
		t.Fatalf("expected pending acks and superseded revisions in seed, got %+v", m)
	}
}
