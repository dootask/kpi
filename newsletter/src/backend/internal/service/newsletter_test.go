package service_test

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/dootask/newsletter/internal/config"
	"github.com/dootask/newsletter/internal/db"
	"github.com/dootask/newsletter/internal/emailnorm"
	"github.com/dootask/newsletter/internal/model"
	"github.com/dootask/newsletter/internal/seed"
	"github.com/dootask/newsletter/internal/service"
)

func setupTestService(t *testing.T) (*service.Service, *model.User, *model.User, *model.User) {
	t.Helper()
	dir := t.TempDir()
	sqlDB, err := db.Open(dir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	if err := seed.EnsureSeed(sqlDB, false); err != nil {
		t.Fatalf("seed db: %v", err)
	}

	cfg := &config.Config{
		Port:          "3000",
		DataDir:       dir,
		Timezone:      "Asia/Shanghai",
		PublicBaseURL: "https://workspace.local/apps/newsletter",
		AppSecret:     "test-callback-secret-12345",
		Version:       "0.1.0",
	}
	svc := service.New(sqlDB, cfg)

	// Personas from §2⑥: 沈知 (editor), 江予 (reviewer+list_admin), 莫言 (ops+admin)
	shenzhi := &model.User{ID: 101, Nickname: "沈知", WorkspaceID: "default", DomainID: "default", Roles: []string{"editor"}}
	jiangyu := &model.User{ID: 102, Nickname: "江予", WorkspaceID: "default", DomainID: "default", Roles: []string{"reviewer", "list_admin"}}
	moyan := &model.User{ID: 103, Nickname: "莫言", WorkspaceID: "default", DomainID: "default", IsAdmin: true, Roles: []string{"admin", "ops"}}
	return svc, shenzhi, jiangyu, moyan
}

func TestEmailNormalizationInvariant(t *testing.T) {
	orig, key, err := emailnorm.Normalize("First.Last+News@Example.COM")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if orig != "First.Last+News@Example.COM" {
		t.Fatalf("expected original preserved, got %q", orig)
	}
	// Local-part MUST be preserved verbatim (case, dots, plus alias); domain ONLY lowercased!
	if key != "First.Last+News@example.com" {
		t.Fatalf("expected local-part verbatim and domain lowercased, got %q", key)
	}
}

// NE-01: 分群总数 5，合格快照 3，排除未确认 1、退订 1。再次 CSV 导入刘安仍为退订，不能靠换名单发信。
func TestNE01_SegmentCountsAndCSVCannotReviveUnsubscribed(t *testing.T) {
	svc, shenzhi, jiangyu, _ := setupTestService(t)

	prev, err := svc.PreviewSegment(shenzhi, model.SegmentRule{ListCodes: []string{"qingshan-weekly"}}, "")
	if err != nil {
		t.Fatalf("preview segment: %v", err)
	}
	if prev.TotalMatched != 5 {
		t.Fatalf("expected total 5, got %d", prev.TotalMatched)
	}
	if prev.EligibleCount != 3 {
		t.Fatalf("expected eligible 3, got %d", prev.EligibleCount)
	}
	if prev.ExcludedCounts["unconfirmed"] != 1 || prev.ExcludedCounts["unsubscribed"] != 1 {
		t.Fatalf("expected excluded unconfirmed=1, unsubscribed=1, got %+v", prev.ExcludedCounts)
	}

	// Re-import 刘安 into a DIFFERENT list ("brand-focus") with proof_ref — MUST stay unsubscribed and skipped!
	// Also import a new contact without proof_ref -> MUST enter quarantined!
	csvData := "email,display_name,lists,source,proof_ref\n" +
		"liuan@qingshan.invalid,刘安,brand-focus,offline_excel,manual-proof-2027\n" +
		"noproof@qingshan.invalid,无证明用户,qingshan-weekly,legacy_sheet,\n"
	impPrev, err := svc.PreviewSubscriberImport(jiangyu, service.ImportPreviewInput{
		CSVContent: csvData, SourceName: "crm_export_attempt", PolicyVersion: "2027-01",
	})
	if err != nil {
		t.Fatalf("import preview: %v", err)
	}
	if impPrev.SkippedRows != 1 || impPrev.QuarantineRows != 1 {
		t.Fatalf("expected skipped=1 quarantine=1, got skipped=%d quarantine=%d", impPrev.SkippedRows, impPrev.QuarantineRows)
	}
	if _, err := svc.CommitSubscriberImport(jiangyu, "req-ne01", impPrev.ID, true); err != nil {
		t.Fatalf("commit import: %v", err)
	}

	// Verify 刘安 is STILL unsubscribed and NOT eligible even on brand-focus!
	brandPrev, err := svc.PreviewSegment(shenzhi, model.SegmentRule{ListCodes: []string{"brand-focus"}}, "")
	if err != nil {
		t.Fatalf("brand preview: %v", err)
	}
	if brandPrev.EligibleCount != 0 {
		t.Fatalf("expected 0 eligible on brand-focus (刘安 must not be revived), got %d", brandPrev.EligibleCount)
	}

	// Verify noproof entered quarantined and is excluded from qingshan-weekly
	weeklyPrev, err := svc.PreviewSegment(shenzhi, model.SegmentRule{ListCodes: []string{"qingshan-weekly"}}, "")
	if err != nil {
		t.Fatalf("weekly preview: %v", err)
	}
	if weeklyPrev.EligibleCount != 3 || weeklyPrev.ExcludedCounts["quarantined"] != 1 {
		t.Fatalf("expected eligible=3 quarantined=1, got eligible=%d excluded=%+v", weeklyPrev.EligibleCount, weeklyPrev.ExcludedCounts)
	}
}

// NE-02: 邮件扫描器 GET 确认页不激活王珂，本人 POST 才激活。旧代 token、过期 token、重复 POST 不产生多次订阅或越代激活。
func TestNE02_DoubleOptInScannerSafeAndTokenGuards(t *testing.T) {
	svc, shenzhi, _, _ := setupTestService(t)

	// 1. Mail scanner GET preview MUST NOT activate 王珂
	prev, err := svc.PreviewConfirmation(seed.DemoConfirmTokenWangKe)
	if err != nil || !prev.Valid {
		t.Fatalf("expected valid preview, got %+v err=%v", prev, err)
	}
	subs, _ := svc.ListSubscribers(shenzhi, "pending", "all", "all", "王珂", false, 10)
	if len(subs) != 1 || subs[0].Status != "pending" {
		t.Fatalf("王珂 MUST remain pending after GET confirm preview, got %+v", subs)
	}

	// 2. Human POST activates 王珂
	exec1, err := svc.ConfirmSubscription(seed.DemoConfirmTokenWangKe)
	if err != nil || !exec1.Activated {
		t.Fatalf("expected activation on POST, got %+v err=%v", exec1, err)
	}

	// 3. Duplicate POST with same token MUST NOT re-activate or duplicate consent events
	exec2, err := svc.ConfirmSubscription(seed.DemoConfirmTokenWangKe)
	if err != nil || exec2.Activated || !exec2.AlreadyConfirmed {
		t.Fatalf("expected idempotent already_confirmed on repeat POST, got %+v err=%v", exec2, err)
	}

	// 4. Stale generation token: request subscription twice -> gen 1 token becomes stale once gen 2 exists
	subRes1, err := svc.RequestSubscription("10.0.0.1", "https://workspace.local/apps/newsletter", service.PublicSubscribeInput{
		Email: "fresh@qingshan.invalid", DisplayName: "林新", PolicyVersion: "2027-01", ConsentAgreed: true,
	})
	if err != nil || subRes1.ConfirmToken == "" {
		t.Fatalf("subscribe gen1 failed: %+v err=%v", subRes1, err)
	}
	subRes2, err := svc.RequestSubscription("10.0.0.1", "https://workspace.local/apps/newsletter", service.PublicSubscribeInput{
		Email: "fresh@qingshan.invalid", DisplayName: "林新", PolicyVersion: "2027-01", ConsentAgreed: true,
	})
	if err != nil || subRes2.ConsentGeneration != 2 {
		t.Fatalf("subscribe gen2 failed: %+v err=%v", subRes2, err)
	}
	// Attempting to confirm with gen 1 token MUST fail with 409 stale_generation!
	if _, err := svc.ConfirmSubscription(subRes1.ConfirmToken); err == nil {
		t.Fatalf("expected error confirming stale generation token")
	}
	// Confirming with gen 2 token succeeds
	if res, err := svc.ConfirmSubscription(subRes2.ConfirmToken); err != nil || !res.Activated {
		t.Fatalf("expected gen2 confirmation to succeed, got %+v err=%v", res, err)
	}
}

// NE-03: 快照后李沐退订，提交前运行时检查抑制，最终只尝试 2 人。RFC 8058 重放返回成功但只一条有效退订事件，不要求登录。
func TestNE03_RuntimeSuppressionAfterSnapshotAndRFC8058Replay(t *testing.T) {
	svc, shenzhi, jiangyu, moyan := setupTestService(t)

	// Create a new campaign, submit, approve, schedule -> freezes 3 eligible (陈晨, 李沐, 周舟)
	camp, err := svc.CreateCampaignDraft(shenzhi, "req-c1", service.CreateCampaignInput{
		Code: "NL-2027-NE03", Title: "NE-03 测试刊", SegmentID: "seg-weekly-v1",
		Subject: "您好，{{name|朋友}}", HTML: "<p>正文 {{unsubscribe_url}}</p>", TextBody: "正文 {{unsubscribe_url}}",
	})
	if err != nil {
		t.Fatalf("create campaign: %v", err)
	}
	if _, err := svc.SubmitCampaignReview(shenzhi, "req-s1", camp.ID, camp.RowVersion); err != nil {
		t.Fatalf("submit: %v", err)
	}
	if _, err := svc.ReviewCampaign(jiangyu, "req-r1", camp.ID, "approve", "ok", 0); err != nil {
		t.Fatalf("review: %v", err)
	}
	sched, err := svc.ScheduleCampaign(moyan, "req-sch1", camp.ID, service.ScheduleCampaignInput{
		Timezone: "Asia/Shanghai", ScheduleAt: "2027-03-20T09:00:00+08:00",
	})
	if err != nil || sched.FrozenEligibleCount != 3 {
		t.Fatalf("expected frozen 3, got %+v err=%v", sched, err)
	}

	// Simulate 李沐 unsubscribing AFTER snapshot (RFC 8058 one-click POST without login)
	// First reset 李沐's queued delivery status check via direct unsubscribe call, AND test runtime check even if delivery stayed queued
	unsub1, err := svc.UnsubscribeByToken(seed.DemoUnsubTokenLiMu, "rfc8058_one_click")
	if err != nil || !unsub1.Unsubscribed || unsub1.AlreadyProcessed {
		t.Fatalf("first rfc8058 unsubscribe failed: %+v err=%v", unsub1, err)
	}
	// Replay RFC 8058 POST -> succeeds idempotently with only ONE effective unsubscribe consent_event!
	unsub2, err := svc.UnsubscribeByToken(seed.DemoUnsubTokenLiMu, "rfc8058_one_click")
	if err != nil || !unsub2.Unsubscribed || !unsub2.AlreadyProcessed {
		t.Fatalf("replayed rfc8058 should return already_processed=true, got %+v err=%v", unsub2, err)
	}

	events, _ := svc.GetSubscriberConsentEvents(jiangyu, "sub-limu")
	unsubCount := 0
	for _, ev := range events {
		if ev.Kind == "unsubscribed" {
			unsubCount++
		}
	}
	if unsubCount != 1 {
		t.Fatalf("expected exactly 1 effective unsubscribe consent event after RFC 8058 replay, got %d", unsubCount)
	}

	// Even if 李沐's delivery were still 'queued' (simulating concurrent race), runtime check blocks it!
	_, _ = svc.DB().Exec(`UPDATE deliveries SET status='queued' WHERE campaign_id=? AND subscriber_id='sub-limu'`, camp.ID)

	disp, err := svc.ProcessCampaignQueue(context.Background(), moyan, camp.ID, "https://workspace.local/apps/newsletter", 100)
	if err != nil {
		t.Fatalf("dispatch: %v", err)
	}
	if disp.SubmittedCount != 2 || disp.SuppressedCount != 1 {
		t.Fatalf("expected 2 submitted and 1 runtime-suppressed (李沐), got %+v", disp)
	}
}

// NE-04: 陈晨在模拟 SMTP DATA 后超时，状态 uncertain，重启不自动重发。人工再试须确认重复风险，报告不能显示已送达。
func TestNE04_PostDataTimeoutUncertainAndManualRetry(t *testing.T) {
	svc, shenzhi, jiangyu, moyan := setupTestService(t)

	// Configure mock relay: 陈晨 times out after DATA!
	svc.Transport().SetMockRule("chenchen@qingshan.invalid", "timeout_after_data")
	defer svc.Transport().ClearMockRules()

	camp, _ := svc.CreateCampaignDraft(shenzhi, "req-c4", service.CreateCampaignInput{
		Code: "NL-2027-NE04", Title: "NE-04 超时测试", SegmentID: "seg-weekly-v1",
		Subject: "您好，{{name|朋友}}", HTML: "<p>测试</p>", TextBody: "测试",
	})
	_, _ = svc.SubmitCampaignReview(shenzhi, "req-s4", camp.ID, 0)
	_, _ = svc.ReviewCampaign(jiangyu, "req-r4", camp.ID, "approve", "ok", 0)
	_, _ = svc.ScheduleCampaign(moyan, "req-sch4", camp.ID, service.ScheduleCampaignInput{Timezone: "Asia/Shanghai"})

	disp, err := svc.ProcessCampaignQueue(context.Background(), moyan, camp.ID, "https://workspace.local/apps/newsletter", 100)
	if err != nil {
		t.Fatalf("dispatch: %v", err)
	}
	if disp.UncertainCount != 1 || disp.SubmittedCount != 2 {
		t.Fatalf("expected uncertain=1 submitted=2, got %+v", disp)
	}

	// Simulate server restart recovery -> MUST NOT touch or auto-resend uncertain!
	recovered, untouchedUncertain := svc.ResumePendingJobs()
	if recovered != 0 || untouchedUncertain != 1 {
		t.Fatalf("expected recovered=0 untouchedUncertain=1 on restart, got %d/%d", recovered, untouchedUncertain)
	}

	// Metrics must NOT count uncertain or submitted_to_relay as delivered!
	metrics, err := svc.GetCampaignMetrics(shenzhi, camp.ID)
	if err != nil {
		t.Fatalf("metrics: %v", err)
	}
	if metrics.UncertainCount != 1 || metrics.SubmittedToRelayCount != 2 || metrics.DeliveredCount != 0 {
		t.Fatalf("expected uncertain=1 submitted=2 delivered=0, got %+v", metrics)
	}

	// Find 陈晨's uncertain delivery
	dels, _ := svc.ListCampaignDeliveries(moyan, camp.ID, "uncertain")
	if len(dels) != 1 {
		t.Fatalf("expected 1 uncertain delivery, got %d", len(dels))
	}
	chenDelID := dels[0].ID

	// Manual retry WITHOUT acknowledging duplicate risk MUST fail!
	if _, err := svc.RetryUncertainDelivery(context.Background(), moyan, "req-retry-bad", chenDelID, "https://workspace.local/apps/newsletter", service.RetryUncertainInput{
		AcknowledgeDuplicateRisk: false, Reason: "try again",
	}); err == nil {
		t.Fatalf("expected retry without duplicate risk acknowledgement to fail")
	}

	// Clear timeout and retry WITH explicit risk acknowledgement & reason -> succeeds to submitted_to_relay
	svc.Transport().SetMockRule("chenchen@qingshan.invalid", "ok")
	retried, err := svc.RetryUncertainDelivery(context.Background(), moyan, "req-retry-ok", chenDelID, "https://workspace.local/apps/newsletter", service.RetryUncertainInput{
		AcknowledgeDuplicateRisk: true, Reason: "已核对中继日志未见入队，确认接受潜在重复风险并补发",
	})
	if err != nil || retried.Status != "submitted_to_relay" {
		t.Fatalf("expected manual retry submitted_to_relay, got %+v err=%v", retried, err)
	}
}

// NE-05: 周舟中继接受返回 250，只计 submitted_to_relay。导入对应硬退信后进入抑制，再创建活动不会入队。
func TestNE05_SMTP250IsRelayOnlyAndHardBounceSuppressesFuture(t *testing.T) {
	svc, shenzhi, jiangyu, moyan := setupTestService(t)

	camp1, _ := svc.CreateCampaignDraft(shenzhi, "req-c5a", service.CreateCampaignInput{
		Code: "NL-2027-NE05A", Title: "NE-05 第一期", SegmentID: "seg-weekly-v1",
		Subject: "您好，{{name|朋友}}", HTML: "<p>一期</p>", TextBody: "一期",
	})
	_, _ = svc.SubmitCampaignReview(shenzhi, "req-s5a", camp1.ID, 0)
	_, _ = svc.ReviewCampaign(jiangyu, "req-r5a", camp1.ID, "approve", "ok", 0)
	_, _ = svc.ScheduleCampaign(moyan, "req-sch5a", camp1.ID, service.ScheduleCampaignInput{Timezone: "Asia/Shanghai"})
	_, _ = svc.ProcessCampaignQueue(context.Background(), moyan, camp1.ID, "https://workspace.local/apps/newsletter", 100)

	// Verify 周舟 is submitted_to_relay (NOT delivered!)
	dels, _ := svc.ListCampaignDeliveries(moyan, camp1.ID, "all")
	var zhouMsgID string
	for _, d := range dels {
		if d.SubscriberID == "sub-zhouzhou" {
			if d.Status != "submitted_to_relay" {
				t.Fatalf("expected submitted_to_relay on 250 OK, got %s", d.Status)
			}
			zhouMsgID = d.MessageID
		}
	}
	if zhouMsgID == "" {
		t.Fatalf("missing message_id for 周舟")
	}

	// Import DSN hard bounce for 周舟
	bRes, err := svc.ImportBounces(moyan, "req-b5", []service.BounceImportItem{
		{MessageID: zhouMsgID, BounceType: "hard_bounce", DSNCode: "5.1.1", Diagnostic: "550 User unknown", Source: "postfix_dsn"},
	})
	if err != nil || bRes.SuppressedAdded != 1 {
		t.Fatalf("expected 1 hard_bounce suppression added, got %+v err=%v", bRes, err)
	}

	// Next campaign MUST exclude 周舟 (only 陈晨 + 李沐 = 2 eligible!)
	camp2, _ := svc.CreateCampaignDraft(shenzhi, "req-c5b", service.CreateCampaignInput{
		Code: "NL-2027-NE05B", Title: "NE-05 第二期", SegmentID: "seg-weekly-v1",
		Subject: "您好，{{name|朋友}}", HTML: "<p>二期</p>", TextBody: "二期",
	})
	_, _ = svc.SubmitCampaignReview(shenzhi, "req-s5b", camp2.ID, 0)
	_, _ = svc.ReviewCampaign(jiangyu, "req-r5b", camp2.ID, "approve", "ok", 0)
	sched2, err := svc.ScheduleCampaign(moyan, "req-sch5b", camp2.ID, service.ScheduleCampaignInput{Timezone: "Asia/Shanghai"})
	if err != nil || sched2.FrozenEligibleCount != 2 {
		t.Fatalf("expected only 2 eligible after 周舟 hard bounce suppression, got %+v err=%v", sched2, err)
	}
}

// NE-06: 编辑不能自批、AI 不能调用 schedule/test/send，未配置 SMTP 的“导出 EML”不能增加真实提交数。取消时已提交与未提交分列。
func TestNE06_SelfReviewForbidden_AIForbidden_EMLNoCount_CancelSplit(t *testing.T) {
	svc, shenzhi, jiangyu, moyan := setupTestService(t)

	camp, _ := svc.CreateCampaignDraft(shenzhi, "req-c6", service.CreateCampaignInput{
		Code: "NL-2027-NE06", Title: "NE-06 权限与取消测试", SegmentID: "seg-weekly-v1",
		Subject: "您好，{{name|朋友}}", HTML: "<p>内容</p>", TextBody: "内容",
	})
	_, _ = svc.SubmitCampaignReview(shenzhi, "req-s6", camp.ID, 0)

	// 1. Author (沈知) trying to self-approve even with reviewer role MUST fail (403)
	shenzhiWithRev := *shenzhi
	shenzhiWithRev.Roles = []string{"editor", "reviewer", "admin"}
	if _, err := svc.ReviewCampaign(&shenzhiWithRev, "req-self", camp.ID, "approve", "self", 0); err == nil {
		t.Fatalf("author self-approval MUST be blocked")
	}

	// Independent approval by 江予 succeeds
	_, _ = svc.ReviewCampaign(jiangyu, "req-r6", camp.ID, "approve", "independent ok", 0)

	// 2. AI caller MUST be blocked from schedule, test, dispatch
	aiUser := &model.User{ID: 103, Nickname: "AI Assistant", WorkspaceID: "default", DomainID: "default", IsAdmin: true, IsAI: true, Roles: []string{"admin", "ops"}}
	if _, err := svc.ScheduleCampaign(aiUser, "req-ai-sch", camp.ID, service.ScheduleCampaignInput{}); err == nil {
		t.Fatalf("AI must not call schedule")
	}
	if _, err := svc.SendCampaignTest(aiUser, "req-ai-test", camp.ID, "shenzhi@qingshan.invalid", "测试", "https://workspace.local/apps/newsletter"); err == nil {
		t.Fatalf("AI must not call send test")
	}

	// 3. Export EML without external SMTP MUST NOT increment submitted_to_relay!
	fname, eml, err := svc.ExportCampaignEML(shenzhi, "req-eml", camp.ID, "陈晨", "https://workspace.local/apps/newsletter")
	if err != nil || fname == "" || eml == "" {
		t.Fatalf("export EML failed: %v", err)
	}
	mBefore, _ := svc.GetCampaignMetrics(shenzhi, camp.ID)
	if mBefore.SubmittedToRelayCount != 0 || mBefore.EMLExportCount != 1 {
		t.Fatalf("EML export must not increment submitted_to_relay; got submitted=%d eml=%d", mBefore.SubmittedToRelayCount, mBefore.EMLExportCount)
	}

	// 4. Schedule 3 recipients, dispatch ONLY 1 (batch=1), then Cancel -> submitted=1, cancelled=2 separated cleanly!
	_, _ = svc.ScheduleCampaign(moyan, "req-sch6", camp.ID, service.ScheduleCampaignInput{Timezone: "Asia/Shanghai"})
	_, _ = svc.ProcessCampaignQueue(context.Background(), moyan, camp.ID, "https://workspace.local/apps/newsletter", 1)
	_, err = svc.CancelCampaign(moyan, "req-cancel6", camp.ID, "临时中止余下发送")
	if err != nil {
		t.Fatalf("cancel: %v", err)
	}
	mAfter, _ := svc.GetCampaignMetrics(moyan, camp.ID)
	if mAfter.SubmittedToRelayCount != 1 || mAfter.CancelledCount != 2 {
		t.Fatalf("expected submitted=1 cancelled=2 after partial cancel, got submitted=%d cancelled=%d", mAfter.SubmittedToRelayCount, mAfter.CancelledCount)
	}
}

// NE-07: 退订与在途提交竞态留时间线，不承诺收回邮件。默认无跟踪像素，开启后机器预取点击明确不当作人工阅读。
func TestNE07_InFlightUnsubscribeRaceAndMachinePrefetchTracking(t *testing.T) {
	svc, shenzhi, jiangyu, moyan := setupTestService(t)

	// Verify default campaign has tracking_enabled = false
	campDefault, _ := svc.GetCampaign(shenzhi, "camp-nl-2027-001")
	if campDefault.TrackingEnabled {
		t.Fatalf("tracking must be disabled by default")
	}

	// Create campaign with tracking enabled (requires explicit disclosure)
	if _, err := svc.CreateCampaignDraft(shenzhi, "req-bad-track", service.CreateCampaignInput{
		Code: "NL-2027-BADTRACK", Title: "无披露开启追踪", Subject: "测试", TrackingEnabled: true, TrackingDisclosure: "",
	}); err == nil {
		t.Fatalf("enabling tracking without disclosure must fail")
	}

	camp, err := svc.CreateCampaignDraft(shenzhi, "req-c7", service.CreateCampaignInput{
		Code: "NL-2027-NE07", Title: "NE-07 竞态与预取测试", SegmentID: "seg-weekly-v1",
		Subject: "您好，{{name|朋友}}", HTML: "<p>内容 {{unsubscribe_url}}</p>", TextBody: "内容",
		TrackingEnabled: true, TrackingDisclosure: "仅用于统计送达与点击趋势，机器预取与隐私代理已单列，不作为人工阅读证明。",
	})
	if err != nil {
		t.Fatalf("create camp7: %v", err)
	}
	_, _ = svc.SubmitCampaignReview(shenzhi, "req-s7", camp.ID, 0)
	_, _ = svc.ReviewCampaign(jiangyu, "req-r7", camp.ID, "approve", "ok", 0)
	_, _ = svc.ScheduleCampaign(moyan, "req-sch7", camp.ID, service.ScheduleCampaignInput{Timezone: "Asia/Shanghai"})

	// Simulate 陈晨's delivery is currently 'leased' (in-flight!) when 陈晨 clicks unsubscribe
	_, _ = svc.DB().Exec(`UPDATE deliveries SET status='leased' WHERE campaign_id=? AND subscriber_id='sub-chenchen'`, camp.ID)
	unsubRes, err := svc.UnsubscribeByToken(seed.DemoUnsubTokenChenChen, "web_one_click")
	if err != nil || !unsubRes.InFlightRace {
		t.Fatalf("expected in_flight_race=true when unsubscribing during leased state, got %+v err=%v", unsubRes, err)
	}

	// Find 陈晨's delivery and verify timeline event 'unsubscribed_in_flight' was recorded
	dels, _ := svc.ListCampaignDeliveries(moyan, camp.ID, "all")
	var chenDel model.Delivery
	for _, d := range dels {
		if d.SubscriberID == "sub-chenchen" {
			chenDel = d
		}
	}
	if len(chenDel.Events) == 0 || chenDel.Events[0].Kind != "unsubscribed_in_flight" {
		t.Fatalf("expected unsubscribed_in_flight timeline event, got %+v", chenDel.Events)
	}

	// Simulate signed callback for a machine-prefetched click (AppleMailPrivacy / SafeLinks scanner)
	cbPayload := service.CallbackEventInput{
		EventID:    "ev-prefetch-001",
		DeliveryID: chenDel.ID,
		Kind:       "click",
		UserAgent:  "Mozilla/5.0 AppleMailPrivacyProtection SafeLinks Scanner",
	}
	raw, _ := json.Marshal(cbPayload)
	mac := hmac.New(sha256.New, []byte("test-callback-secret-12345"))
	mac.Write(raw)
	sig := "sha256=" + hex.EncodeToString(mac.Sum(nil))

	cbRes, err := svc.ReceiveDeliveryEvent(raw, sig, cbPayload)
	if err != nil || cbRes["is_machine_prefetch"] != true {
		t.Fatalf("expected machine prefetch flagged true, got %+v err=%v", cbRes, err)
	}

	// Replay same event_id -> replayed=true, no double count!
	cbReplay, err := svc.ReceiveDeliveryEvent(raw, sig, cbPayload)
	if err != nil || cbReplay["replayed"] != true {
		t.Fatalf("expected replayed=true, got %+v err=%v", cbReplay, err)
	}

	metrics, _ := svc.GetCampaignMetrics(shenzhi, camp.ID)
	if metrics.RawClickEvents != 1 || metrics.MachinePrefetchClicks != 1 {
		t.Fatalf("expected raw_click=1 machine_prefetch_click=1, got %+v", metrics)
	}
}

func TestSMTPCredentialWriteOnlyNeverReadBack(t *testing.T) {
	svc, _, _, moyan := setupTestService(t)

	ch, err := svc.ConfigureSMTPChannel(moyan, "req-smtp", service.ConfigureSMTPInput{
		Name: "自建 Postfix 中继", Mode: "smtp", Host: "smtp.internal.invalid", Port: 587,
		TLSMode: "starttls", Username: "relay-user", Password: "SUPER_SECRET_PASSWORD_999",
		CallbackSecret: "CB_SECRET_888", RateLimitPerMin: 120,
	})
	if err != nil {
		t.Fatalf("configure smtp: %v", err)
	}
	if !ch.HasCredentials {
		t.Fatalf("expected has_credentials=true")
	}
	raw, _ := json.Marshal(ch)
	if string(raw) == "" || containsAny(string(raw), "SUPER_SECRET_PASSWORD_999", "CB_SECRET_888") {
		t.Fatalf("SMTP credential leaked in API response: %s", string(raw))
	}

	// Also verify audit logs NEVER contain the password
	audits, _ := svc.ListAuditEvents(moyan, 20)
	audRaw, _ := json.Marshal(audits)
	if containsAny(string(audRaw), "SUPER_SECRET_PASSWORD_999", "CB_SECRET_888") {
		t.Fatalf("SMTP credential leaked in audit logs!")
	}
	_ = http.StatusOK
}

func containsAny(s string, subs ...string) bool {
	for _, sub := range subs {
		if len(sub) > 0 && indexStr(s, sub) >= 0 {
			return true
		}
	}
	return false
}

func indexStr(s, sub string) int {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}
