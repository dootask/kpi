package service_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dootask/vuln/internal/auth"
	"github.com/dootask/vuln/internal/config"
	"github.com/dootask/vuln/internal/db"
	"github.com/dootask/vuln/internal/httpapi"
	"github.com/dootask/vuln/internal/model"
	"github.com/dootask/vuln/internal/service"
)

type testEnv struct {
	svc        *service.Service
	srv        *httpapi.Server
	secUser    *model.User // 魏澜
	fixerUser  *model.User // 程宇
	verifUser  *model.User // 唐宁
	unauthUser *model.User // 无权人员
	omsSys     *model.System
	otherSys   *model.System
}

func setupTestEnv(t *testing.T) *testEnv {
	t.Helper()
	tmpDir := t.TempDir()
	cfg := &config.Config{
		Port:           "3000",
		DataDir:        tmpDir,
		StaticDir:      tmpDir,
		OrgName:        "云帆电商",
		Timezone:       "Asia/Shanghai",
		MaxUploadMB:    20,
		WorkspaceQuota: 200 * 1024 * 1024,
		SkipSeed:       true,
		Version:        "0.1.0-test",
		MaxImportBytes: 10 * 1024 * 1024,
		MaxImportRows:  10000,
	}
	sqlDB, err := db.Open(tmpDir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	svc := service.New(sqlDB, cfg)
	// Fixed deterministic time: 2027-02-03 10:00 CST (02:00 UTC) => High SLA (7 days) = 2027-02-10
	fixedNow := time.Date(2027, 2, 3, 2, 0, 0, 0, time.UTC)
	svc.NowFn = func() time.Time { return fixedNow }

	secUser := &model.User{
		ID: 101, Nickname: "魏澜", Role: "security_admin", IsAdmin: true,
		Permissions: auth.PermissionsForRole("security_admin"),
	}
	omsSys, err := svc.CreateSystem(secUser, service.CreateSystemInput{
		Code: "OMS-01", Name: "订单服务", OwnerID: 101, OwnerName: "魏澜", Criticality: "critical", Exposure: "internet_facing",
	}, "req-init-1")
	if err != nil {
		t.Fatalf("create OMS-01: %v", err)
	}
	otherSys, err := svc.CreateSystem(secUser, service.CreateSystemInput{
		Code: "ERP-99", Name: "孤立仓储系统", OwnerID: 101, OwnerName: "魏澜", Criticality: "medium", Exposure: "internal",
	}, "req-init-2")
	if err != nil {
		t.Fatalf("create ERP-99: %v", err)
	}

	fixerUser := &model.User{
		ID: 102, Nickname: "程宇", Role: "fixer",
		ScopedSystems: []string{omsSys.ID},
		Permissions:   auth.PermissionsForRole("fixer"),
	}
	verifUser := &model.User{
		ID: 103, Nickname: "唐宁", Role: "verifier",
		ScopedSystems: []string{omsSys.ID},
		Permissions:   auth.PermissionsForRole("verifier"),
	}
	unauthUser := &model.User{
		ID: 104, Nickname: "无权外部研发", Role: "viewer",
		ScopedSystems: []string{},
		Permissions:   auth.PermissionsForRole("viewer"),
	}

	tokens := map[string]*model.User{
		"tok-sec":    secUser,
		"tok-fixer":  fixerUser,
		"tok-verif":  verifUser,
		"tok-unauth": unauthUser,
	}
	authenticator := auth.NewAuthenticator(cfg, func(_ context.Context, tok string) (*model.User, error) {
		if u, ok := tokens[tok]; ok {
			cp := *u
			return &cp, nil
		}
		return nil, nil
	}, svc.ResolveStaffRole)
	srv := httpapi.NewServer(cfg, authenticator, svc)

	return &testEnv{
		svc: svc, srv: srv,
		secUser: secUser, fixerUser: fixerUser, verifUser: verifUser, unauthUser: unauthUser,
		omsSys: omsSys, otherSys: otherSys,
	}
}

func TestVU01_Deduplication_IdempotentScan_AndDistinctLocations(t *testing.T) {
	env := setupTestEnv(t)

	// Scan A: 3 rows with same (OMS-01, oms-demo.invalid, DEMO-DEP-001, pom.xml:jackson@2.15.2)
	// plus 1 row on different location and 1 row on different system ERP-99
	csvA := strings.Join([]string{
		"system_code,asset_external_key,locator_redacted,rule_namespace,rule_key,title,cve,cwe,cvss_version,cvss_vector,cvss_score,component_location,source_finding_key,evidence_redacted,fixed_version,severity",
		"OMS-01,oms-demo.invalid,oms-demo.invalid,synthetic,DEMO-DEP-001,依赖版本待升级,CVE-2027-0001-DEMO,CWE-1104,3.1,CVSS:3.1/AV:N/AC:L,8.1,pom.xml:jackson@2.15.2,src-sca-1,SCA 检出证据,2.18.3,high",
		"OMS-01,oms-demo.invalid,oms-demo.invalid,synthetic,DEMO-DEP-001,依赖版本待升级,CVE-2027-0001-DEMO,CWE-1104,3.1,CVSS:3.1/AV:N/AC:L,8.1,pom.xml:jackson@2.15.2,src-img-2,容器镜像 SBOM 证据,2.18.3,high",
		"OMS-01,oms-demo.invalid,oms-demo.invalid,synthetic,DEMO-DEP-001,依赖版本待升级,CVE-2027-0001-DEMO,CWE-1104,3.1,CVSS:3.1/AV:N/AC:L,8.1,pom.xml:jackson@2.15.2,src-sast-3,SAST 规则证据,2.18.3,high",
		"OMS-01,oms-demo.invalid,oms-demo.invalid,synthetic,DEMO-DEP-001,依赖版本待升级,CVE-2027-0001-DEMO,CWE-1104,3.1,CVSS:3.1/AV:N/AC:L,8.1,admin/pom.xml:jackson@2.15.2,src-sca-4,不同组件路径产生独立实例,2.18.3,high",
		"ERP-99,erp-demo.invalid,erp-demo.invalid,synthetic,DEMO-DEP-001,依赖版本待升级,CVE-2027-0001-DEMO,CWE-1104,3.1,CVSS:3.1/AV:N/AC:L,8.1,pom.xml:jackson@2.15.2,src-erp-5,不同系统产生独立实例,2.18.3,high",
	}, "\n")

	imp, err := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{
		Format: "csv", Source: "multi-scanner", ExternalRunKey: "SCAN-A-001",
		ScopeManifest: "OMS-01 + ERP-99 full", IsCompleteScope: true, CoverageProof: "proof-a", Content: csvA,
	}, "req-a1")
	if err != nil {
		t.Fatalf("preview scan A: %v", err)
	}
	if imp.ValidRows != 5 || imp.ErrorRows != 0 {
		t.Fatalf("expected 5 valid rows, got %d valid / %d err", imp.ValidRows, imp.ErrorRows)
	}

	scan1, err := env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: imp.ID}, "req-a2")
	if err != nil {
		t.Fatalf("commit scan A: %v", err)
	}
	if scan1.NewInstances != 3 || scan1.ImportedRows != 5 {
		t.Fatalf("expected 3 distinct instances and 5 imported observations, got new=%d imported=%d", scan1.NewInstances, scan1.ImportedRows)
	}

	// Verify the merged OMS-01 instance has exactly 3 observations
	list, _, err := env.svc.ListInstances(env.secUser, service.InstanceFilter{SystemID: env.omsSys.ID, Limit: 50})
	if err != nil || len(list) != 2 {
		t.Fatalf("expected 2 instances on OMS-01, got %d (err=%v)", len(list), err)
	}
	var merged *model.Instance
	for i := range list {
		if list[i].ComponentLocation == "pom.xml:jackson@2.15.2" {
			merged, err = env.svc.GetInstance(env.secUser, list[i].ID)
			if err != nil {
				t.Fatalf("get merged instance: %v", err)
			}
		}
	}
	if merged == nil || len(merged.Observations) != 3 {
		t.Fatalf("expected merged instance with 3 traceable observations, got %v", merged)
	}

	// Re-importing Scan A with same external_run_key produces 0 new observations
	impDup, _ := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{
		Format: "csv", Source: "multi-scanner", ExternalRunKey: "SCAN-A-001", Content: csvA,
	}, "req-a3")
	scanDup, err := env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: impDup.ID}, "req-a4")
	if err != nil {
		t.Fatalf("recommit scan A: %v", err)
	}
	if scanDup.ID != scan1.ID {
		t.Fatalf("expected duplicate scan key to return original scan ID %s, got %s", scan1.ID, scanDup.ID)
	}
	mergedAfter, _ := env.svc.GetInstance(env.secUser, merged.ID)
	if len(mergedAfter.Observations) != 3 {
		t.Fatalf("duplicate scan must not add observations; got %d", len(mergedAfter.Observations))
	}
}

func TestVU03_PartialScan_CompleteScanSuggestion_AndDualPersonRetest(t *testing.T) {
	env := setupTestEnv(t)

	// Seed 1 finding on OMS-01
	csvA := "system_code,asset_external_key,rule_key,component_location,severity,cvss_score\nOMS-01,oms-demo.invalid,DEMO-DEP-001,pom.xml:jackson@2.15.2,high,8.1\n"
	impA, _ := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{Format: "csv", Source: "sca", ExternalRunKey: "SCAN-A", Content: csvA}, "r1")
	_, _ = env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: impA.ID}, "r2")

	list, _, _ := env.svc.ListInstances(env.secUser, service.InstanceFilter{SystemID: env.omsSys.ID})
	instID := list[0].ID

	// Triage -> Assign -> Start Remediation
	_, err := env.svc.TriageInstance(env.secUser, instID, service.TriageInput{Priority: "high", Reason: "confirmed high"}, "r3")
	if err != nil {
		t.Fatalf("triage: %v", err)
	}
	_, err = env.svc.AssignInstance(env.secUser, instID, service.AssignOwnerInput{OwnerID: env.fixerUser.ID, OwnerName: env.fixerUser.Nickname}, "r4")
	if err != nil {
		t.Fatalf("assign: %v", err)
	}
	_, err = env.svc.StartRemediation(env.fixerUser, instID, service.StartRemediationInput{Note: "patching jackson"}, "r5")
	if err != nil {
		t.Fatalf("start remediation: %v", err)
	}

	// Scan B: Partial scan that omits DEMO-DEP-001 -> status MUST stay 'remediating'
	csvB := "system_code,asset_external_key,rule_key,component_location,severity\nOMS-01,oms-demo.invalid,DEMO-HDR-003,nginx/headers.conf,low\n"
	impB, _ := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{
		Format: "csv", Source: "partial-scan", SystemID: env.omsSys.ID, ExternalRunKey: "SCAN-B-PARTIAL",
		IsCompleteScope: false, ScopeManifest: "headers only", Content: csvB,
	}, "r6")
	_, err = env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: impB.ID}, "r7")
	if err != nil {
		t.Fatalf("commit partial scan B: %v", err)
	}
	afterB, _ := env.svc.GetInstance(env.secUser, instID)
	if afterB.Status != "remediating" {
		t.Fatalf("partial scan must NOT change remediating status, got %s", afterB.Status)
	}

	// Fixer submits fix
	_, err = env.svc.SubmitFix(env.fixerUser, instID, service.SubmitFixInput{ChangeRef: "PR-42", FixEvidence: "upgraded to 2.18.3"}, "r8")
	if err != nil {
		t.Fatalf("submit fix: %v", err)
	}

	// Scan C: Complete scan with coverage proof omitting DEMO-DEP-001 -> suggests retest, STILL not resolved!
	impC, _ := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{
		Format: "csv", Source: "full-scan", SystemID: env.omsSys.ID, ExternalRunKey: "SCAN-C-FULL",
		IsCompleteScope: true, ScopeManifest: "OMS-01 full", CoverageProof: "sha256:full-oms-01", Content: csvB,
	}, "r9")
	scanC, err := env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: impC.ID}, "r10")
	if err != nil {
		t.Fatalf("commit complete scan C: %v", err)
	}
	if scanC.SuggestedRetest < 1 {
		t.Fatalf("expected complete scan C to generate retest suggestion")
	}
	afterC, _ := env.svc.GetInstance(env.secUser, instID)
	if afterC.Status != "pending_retest" || afterC.LastRetestSuggestion == "" {
		t.Fatalf("complete scan should suggest pending_retest (not resolved), got status=%s suggestion=%q", afterC.Status, afterC.LastRetestSuggestion)
	}

	// Fixer (程宇) attempting self-verification MUST be rejected even if granted CanVerifyRetest
	selfVerifyUser := *env.fixerUser
	selfVerifyUser.Permissions.CanVerifyRetest = true
	_, err = env.svc.VerifyRetest(&selfVerifyUser, instID, service.RetestInput{
		ScanRunID: scanC.ID, CoverageManifest: "sha256:full-oms-01", Result: "passed", Notes: "self check",
	}, "r11")
	if err == nil {
		t.Fatalf("expected self-verification by fix submitter to be rejected")
	}

	// Independent verifier (唐宁) confirms -> resolved!
	resolved, err := env.svc.VerifyRetest(env.verifUser, instID, service.RetestInput{
		ScanRunID: scanC.ID, CoverageManifest: "sha256:full-oms-01", Result: "passed", Notes: "independently verified",
	}, "r12")
	if err != nil {
		t.Fatalf("independent verification failed: %v", err)
	}
	if resolved.Status != "resolved" {
		t.Fatalf("expected resolved status after independent verification, got %s", resolved.Status)
	}
}

func TestVU04_SLADowngradeKeepsOverdue_AndExtensionPreservesOriginalBaseline(t *testing.T) {
	env := setupTestEnv(t)

	// Start on 2027-02-03 -> High SLA = 2027-02-10
	csvA := "system_code,asset_external_key,rule_key,component_location,severity\nOMS-01,oms-demo.invalid,DEMO-DEP-001,pom.xml:jackson@2.15.2,high\n"
	imp, _ := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{Format: "csv", Source: "sca", ExternalRunKey: "SCAN-SLA", Content: csvA}, "s1")
	_, _ = env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: imp.ID}, "s2")
	list, _, _ := env.svc.ListInstances(env.secUser, service.InstanceFilter{SystemID: env.omsSys.ID})
	instID := list[0].ID

	triaged, err := env.svc.TriageInstance(env.secUser, instID, service.TriageInput{Priority: "high", SLADue: "2027-02-10", Reason: "initial high triage"}, "s3")
	if err != nil {
		t.Fatalf("initial triage: %v", err)
	}
	if triaged.OriginalSLADue != "2027-02-10" || triaged.SLADue != "2027-02-10" {
		t.Fatalf("expected frozen SLA 2027-02-10, got orig=%s cur=%s", triaged.OriginalSLADue, triaged.SLADue)
	}

	// Advance clock to 2027-02-12 (2 days overdue!)
	env.svc.NowFn = func() time.Time { return time.Date(2027, 2, 12, 4, 0, 0, 0, time.UTC) }

	// Downgrade priority to medium on Feb 12 -> MUST NOT clear overdue or push back SLA!
	downgraded, err := env.svc.TriageInstance(env.secUser, instID, service.TriageInput{Priority: "medium", Reason: "downgraded after mitigating controls"}, "s4")
	if err != nil {
		t.Fatalf("downgrade triage: %v", err)
	}
	if !downgraded.IsOverdue || downgraded.SLADue != "2027-02-10" || downgraded.OriginalSLADue != "2027-02-10" {
		t.Fatalf("downgrade must preserve overdue=true and SLA=2027-02-10, got overdue=%v sla=%s orig=%s", downgraded.IsOverdue, downgraded.SLADue, downgraded.OriginalSLADue)
	}

	// Approve extension to 2027-02-20 -> original_sla_due MUST remain 2027-02-10, and original on-time rate MUST be 0%!
	extended, err := env.svc.ApproveExtension(env.secUser, instID, service.ExtensionInput{NewSLADue: "2027-02-20", Reason: "waiting for release train"}, "s5")
	if err != nil {
		t.Fatalf("approve extension: %v", err)
	}
	if extended.OriginalSLADue != "2027-02-10" || extended.SLADue != "2027-02-20" {
		t.Fatalf("extension must preserve original_sla_due=2027-02-10, got orig=%s new=%s", extended.OriginalSLADue, extended.SLADue)
	}
	metrics, err := env.svc.GetMetrics(env.secUser)
	if err != nil {
		t.Fatalf("get metrics: %v", err)
	}
	if metrics.OriginalDueTotalCount != 1 || metrics.OnTimeResolvedCount != 0 || metrics.OnTimeRatePct != 0 {
		t.Fatalf("extension must not inflate original SLA on-time rate: total=%d ontime=%d pct=%.1f", metrics.OriginalDueTotalCount, metrics.OnTimeResolvedCount, metrics.OnTimeRatePct)
	}
}

func TestVU05_ExceptionExpiry_AndRecurrenceCycleNo(t *testing.T) {
	env := setupTestEnv(t)

	csvA := "system_code,asset_external_key,rule_key,component_location,severity\nOMS-01,oms-demo.invalid,DEMO-DEP-001,pom.xml:a,high\nOMS-01,oms-demo.invalid,DEMO-HDR-003,nginx:b,low\n"
	imp, _ := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{Format: "csv", Source: "sca", ExternalRunKey: "SCAN-VU05", Content: csvA}, "e1")
	_, _ = env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: imp.ID}, "e2")
	list, _, _ := env.svc.ListInstances(env.secUser, service.InstanceFilter{SystemID: env.omsSys.ID})
	var instRiskID, instRecurID string
	for _, it := range list {
		if it.RuleKey == "DEMO-HDR-003" {
			instRiskID = it.ID
		} else {
			instRecurID = it.ID
		}
	}

	// 1. Request accepted_risk expiring 2027-02-10 -> approve by different user -> verify NOT counted as resolved
	exc, err := env.svc.RequestException(env.fixerUser, instRiskID, service.RequestExceptionInput{
		Type: "accepted_risk", Reason: "legacy partner gateway", CompensatingControl: "WAF", ExpiresAt: "2027-02-10",
	}, "e3")
	if err != nil {
		t.Fatalf("request exception: %v", err)
	}
	// Self-approval blocked
	selfApprover := *env.fixerUser
	selfApprover.Permissions.CanApproveException = true
	if _, err := env.svc.ReviewException(&selfApprover, exc.ID, service.ReviewExceptionInput{Decision: "approve"}, "e3b"); err == nil {
		t.Fatalf("expected self-approval of exception to be rejected")
	}
	if _, err := env.svc.ReviewException(env.secUser, exc.ID, service.ReviewExceptionInput{Decision: "approve", ReviewNote: "ok"}, "e4"); err != nil {
		t.Fatalf("approve exception: %v", err)
	}
	mBefore, _ := env.svc.GetMetrics(env.secUser)
	if mBefore.AcceptedRiskCount != 1 || mBefore.ResolvedCyclesCount != 0 {
		t.Fatalf("accepted_risk must not count as resolved: accepted=%d resolved=%d", mBefore.AcceptedRiskCount, mBefore.ResolvedCyclesCount)
	}

	// Advance clock past 2027-02-10 -> accepted_risk auto-expires back to triaged!
	env.svc.NowFn = func() time.Time { return time.Date(2027, 2, 15, 2, 0, 0, 0, time.UTC) }
	afterExp, err := env.svc.GetInstance(env.secUser, instRiskID)
	if err != nil {
		t.Fatalf("get after expiry: %v", err)
	}
	if afterExp.Status != "triaged" {
		t.Fatalf("expired accepted_risk must return to triaged, got %s", afterExp.Status)
	}

	// 2. Resolve instRecurID on 2027-02-16, then reopen -> cycle_no increments to 2, first_seen & Cycle 1 duration preserved!
	origFirstSeen := ""
	if cur, _ := env.svc.GetInstance(env.secUser, instRecurID); cur != nil {
		origFirstSeen = cur.FirstSeen
	}
	_, _ = env.svc.TriageInstance(env.secUser, instRecurID, service.TriageInput{Priority: "high", Reason: "triage"}, "e5")
	_, _ = env.svc.AssignInstance(env.secUser, instRecurID, service.AssignOwnerInput{OwnerID: env.fixerUser.ID, OwnerName: env.fixerUser.Nickname}, "e6")
	_, _ = env.svc.StartRemediation(env.fixerUser, instRecurID, service.StartRemediationInput{}, "e7")
	_, _ = env.svc.SubmitFix(env.fixerUser, instRecurID, service.SubmitFixInput{ChangeRef: "PR-1", FixEvidence: "patched"}, "e8")
	env.svc.NowFn = func() time.Time { return time.Date(2027, 2, 16, 2, 0, 0, 0, time.UTC) }
	res1, err := env.svc.VerifyRetest(env.verifUser, instRecurID, service.RetestInput{CoverageManifest: "full", Result: "passed", Notes: "ok"}, "e9")
	if err != nil || res1.Status != "resolved" || res1.ResolvedDurationSec <= 0 {
		t.Fatalf("resolve cycle 1 failed: err=%v status=%v dur=%v", err, res1.Status, res1.ResolvedDurationSec)
	}

	env.svc.NowFn = func() time.Time { return time.Date(2027, 2, 20, 2, 0, 0, 0, time.UTC) }
	reopened, err := env.svc.ReopenInstance(env.secUser, instRecurID, service.ReopenInput{Reason: "re-observed in nightly scan"}, "e10")
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	if reopened.Status != "reopened" || reopened.CycleNo != 2 {
		t.Fatalf("expected reopened with cycle_no=2, got status=%s cycle=%d", reopened.Status, reopened.CycleNo)
	}
	if reopened.FirstSeen != origFirstSeen {
		t.Fatalf("first_seen must never be overwritten on reopen: want %s got %s", origFirstSeen, reopened.FirstSeen)
	}
	if len(reopened.Cycles) != 2 {
		t.Fatalf("expected 2 preserved cycle records, got %d", len(reopened.Cycles))
	}
	foundCycle1 := false
	for _, c := range reopened.Cycles {
		if c.CycleNo == 1 && c.Outcome == "resolved" && c.DurationSec > 0 {
			foundCycle1 = true
		}
	}
	if !foundCycle1 {
		t.Fatalf("cycle 1 resolved duration must remain preserved after reopen")
	}
}

func TestVU06_ConcurrentImport_SplitMerge_RBACScope_AndIdempotency(t *testing.T) {
	env := setupTestEnv(t)

	// 1. Concurrent import of identical fingerprint by 2 workers -> 1 instance, 0 duplicates
	csv1 := "system_code,asset_external_key,rule_key,component_location,source_finding_key,severity\nOMS-01,oms-demo.invalid,DEMO-DEP-001,pom.xml:jackson@2.15.2,worker-1-obs,high\n"
	csv2 := "system_code,asset_external_key,rule_key,component_location,source_finding_key,severity\nOMS-01,oms-demo.invalid,DEMO-DEP-001,pom.xml:jackson@2.15.2,worker-2-obs,high\n"
	imp1, _ := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{Format: "csv", Source: "w1", ExternalRunKey: "CONC-1", Content: csv1}, "c1")
	imp2, _ := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{Format: "csv", Source: "w2", ExternalRunKey: "CONC-2", Content: csv2}, "c2")

	var wg sync.WaitGroup
	errs := make(chan error, 2)
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, err := env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: imp1.ID}, "c3")
		errs <- err
	}()
	go func() {
		defer wg.Done()
		_, err := env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: imp2.ID}, "c4")
		errs <- err
	}()
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatalf("concurrent commit failed: %v", err)
		}
	}

	omsList, _, _ := env.svc.ListInstances(env.secUser, service.InstanceFilter{SystemID: env.omsSys.ID})
	if len(omsList) != 1 {
		t.Fatalf("concurrent import of identical fingerprint must create exactly 1 instance, got %d", len(omsList))
	}
	inst, _ := env.svc.GetInstance(env.secUser, omsList[0].ID)
	if len(inst.Observations) != 2 {
		t.Fatalf("expected 2 merged observations on single instance, got %d", len(inst.Observations))
	}

	// 2. Split 1 observation into a new instance -> exact partition (1 + 1), 0 lost, audit aliases recorded
	splitInst, err := env.svc.SplitInstance(env.secUser, inst.ID, service.SplitInput{
		ObservationIDs:    []string{inst.Observations[0].ID},
		ComponentLocation: "pom.xml:jackson-submodule@2.15.2",
		Reason:            "mis-merged submodule",
	}, "c5")
	if err != nil {
		t.Fatalf("split instance: %v", err)
	}
	origAfterSplit, _ := env.svc.GetInstance(env.secUser, inst.ID)
	if len(origAfterSplit.Observations) != 1 || len(splitInst.Observations) != 1 {
		t.Fatalf("split must partition observations 1+1, got orig=%d split=%d", len(origAfterSplit.Observations), len(splitInst.Observations))
	}
	if origAfterSplit.Observations[0].ID == splitInst.Observations[0].ID {
		t.Fatalf("observations must belong to exactly one instance after split")
	}
	if len(splitInst.Aliases) == 0 || len(origAfterSplit.Aliases) == 0 {
		t.Fatalf("split must record identity_aliases on both instances")
	}

	// 3. Cross-system merge must be rejected with 422
	csvERP := "system_code,asset_external_key,rule_key,component_location,severity\nERP-99,erp-demo.invalid,DEMO-DEP-001,pom.xml:jackson@2.15.2,high\n"
	impERP, _ := env.svc.PreviewScanImport(env.secUser, service.PreviewImportInput{Format: "csv", Source: "erp", ExternalRunKey: "ERP-1", Content: csvERP}, "c6")
	_, _ = env.svc.CommitScanImport(env.secUser, service.CommitScanInput{ImportID: impERP.ID}, "c7")
	erpList, _, _ := env.svc.ListInstances(env.secUser, service.InstanceFilter{SystemID: env.otherSys.ID})
	if _, err := env.svc.MergeInstances(env.secUser, service.MergeInput{
		TargetInstanceID:  inst.ID,
		SourceInstanceIDs: []string{erpList[0].ID},
		Reason:            "cross system attempt",
	}, "c8"); err == nil {
		t.Fatalf("expected cross-system merge to be rejected")
	}

	// 4. Unauthorized user cannot see host counts, lists, metrics, or single instance (neutral 404)
	unauthList, _, _ := env.svc.ListInstances(env.unauthUser, service.InstanceFilter{})
	if len(unauthList) != 0 {
		t.Fatalf("unauthorized user must see 0 instances, got %d", len(unauthList))
	}
	unauthMetrics, _ := env.svc.GetMetrics(env.unauthUser)
	if unauthMetrics.UnresolvedCount != 0 || len(unauthMetrics.BySystem) != 0 {
		t.Fatalf("unauthorized user must see 0 metrics/systems, got unresolved=%d systems=%d", unauthMetrics.UnresolvedCount, len(unauthMetrics.BySystem))
	}
	_, err = env.svc.GetInstance(env.unauthUser, inst.ID)
	if ae, ok := service.IsAPIError(err); !ok || ae.Status != 404 {
		t.Fatalf("unauthorized single instance GET must return neutral 404, got %v", err)
	}

	// 5. HTTP Idempotency-Key replay & 409 conflict on different payload
	handler := env.srv.Handler()
	reqBody1 := []byte(`{"code":"NEW-01","name":"新系统","criticality":"high","exposure":"internal"}`)
	req1 := httptest.NewRequest(http.MethodPost, "/api/systems", bytes.NewReader(reqBody1))
	req1.Header.Set("Authorization", "Bearer tok-sec")
	req1.Header.Set("Idempotency-Key", "idem-sys-01")
	rec1 := httptest.NewRecorder()
	handler.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusCreated {
		t.Fatalf("expected 201 on first create, got %d: %s", rec1.Code, rec1.Body.String())
	}

	// Replay with same key & same payload -> returns cached 201
	req2 := httptest.NewRequest(http.MethodPost, "/api/systems", bytes.NewReader(reqBody1))
	req2.Header.Set("Authorization", "Bearer tok-sec")
	req2.Header.Set("Idempotency-Key", "idem-sys-01")
	rec2 := httptest.NewRecorder()
	handler.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusCreated || rec2.Header().Get("X-Idempotency-Replayed") != "true" {
		t.Fatalf("expected replayed 201, got %d", rec2.Code)
	}

	// Same key & DIFFERENT payload -> 409 Conflict
	reqBodyDiff := []byte(`{"code":"NEW-02","name":"不同载荷","criticality":"low","exposure":"internal"}`)
	req3 := httptest.NewRequest(http.MethodPost, "/api/systems", bytes.NewReader(reqBodyDiff))
	req3.Header.Set("Authorization", "Bearer tok-sec")
	req3.Header.Set("Idempotency-Key", "idem-sys-01")
	rec3 := httptest.NewRecorder()
	handler.ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusConflict {
		t.Fatalf("expected 409 Conflict for different payload with same Idempotency-Key, got %d", rec3.Code)
	}
	var errResp model.APIError
	_ = json.Unmarshal(rec3.Body.Bytes(), &errResp)
	if errResp.Code != "idempotency_conflict" || errResp.RequestID == "" {
		t.Fatalf("expected unified APIError with request_id, got %+v", errResp)
	}
}
