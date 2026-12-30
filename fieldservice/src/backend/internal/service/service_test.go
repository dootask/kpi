package service_test

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/dootask/fieldservice/internal/auth"
	"github.com/dootask/fieldservice/internal/config"
	"github.com/dootask/fieldservice/internal/db"
	"github.com/dootask/fieldservice/internal/service"
)

func setupTestService(t *testing.T) (*service.Service, *auth.User, *auth.User) {
	t.Helper()
	dir := t.TempDir()
	cfg := &config.Config{
		DataDir:         dir,
		DBPath:          filepath.Join(dir, "test.db"),
		AttachmentsDir:  filepath.Join(dir, "attachments"),
		ReportsDir:      filepath.Join(dir, "reports"),
		OrgName:         "Test Field Service",
		DefaultTimezone: "Asia/Shanghai",
		MaxUploadMB:     10,
		Version:         "0.1.0",
	}
	database, err := db.Open(cfg.DBPath)
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })

	svc, err := service.New(database, cfg)
	if err != nil {
		t.Fatalf("service.New: %v", err)
	}
	admin := &auth.User{UserID: 101, Nickname: "张维", IsAdmin: true, IsSystemAdmin: true}
	outsider := &auth.User{UserID: 999, Nickname: "外部访客", IsAdmin: false}
	return svc, admin, outsider
}

func TestSeedFS260429018AndMaterialConservation(t *testing.T) {
	svc, admin, _ := setupTestService(t)
	ctx := context.Background()

	detail, err := svc.GetOrderDetail(ctx, admin, "ord-fs-018")
	if err != nil {
		t.Fatalf("GetOrderDetail seed FS-260429-018: %v", err)
	}
	if detail.Order.OrderNo != "FS-260429-018" || detail.Order.CustomerName != "海棠商厦" || detail.Order.EquipmentCode != "AHU-03" {
		t.Fatalf("unexpected seed order: %+v", detail.Order)
	}

	// Acceptance case: authorized 1 belt, technician uses 2 -> excess 1 enters pending_approval draft
	res, err := svc.RecordMaterials(ctx, admin, "task-fs-018-1", service.RecordMaterialsInput{
		Items: []service.MaterialRecordItem{
			{PartCode: "BELT-B1450", UsedQty: 2, ReturnedQty: 0, Notes: "发现双皮带组同时龟裂需更换 2 条"},
		},
	})
	if err != nil {
		t.Fatalf("RecordMaterials: %v", err)
	}
	if len(res.PendingApprovals) != 1 || res.PendingApprovals[0] != "BELT-B1450" {
		t.Fatalf("expected BELT-B1450 pending approval, got %v", res.PendingApprovals)
	}

	var belt *service.MaterialUsage
	for i := range res.Detail.Materials {
		if res.Detail.Materials[i].PartCode == "BELT-B1450" {
			belt = &res.Detail.Materials[i]
		}
	}
	if belt == nil {
		t.Fatalf("belt material not found")
	}
	// Check conservation: authorized + approved_extra = used + returned + remaining
	lhs := belt.AuthorizedQty + belt.ApprovedExtraQty
	rhs := belt.UsedQty + belt.ReturnedQty + belt.RemainingQty
	if lhs != rhs {
		t.Fatalf("material conservation broken: %v != %v", lhs, rhs)
	}
	if belt.ApprovalStatus != "pending_approval" || belt.PendingExtraQty != 1 {
		t.Fatalf("expected pending_approval with pendingExtra=1, got status=%s extra=%v", belt.ApprovalStatus, belt.PendingExtraQty)
	}

	// Approve extra material -> conservation still holds (1 + 1 = 2 + 0 + 0)
	afterApprove, err := svc.ApproveExtraMaterial(ctx, admin, "task-fs-018-1", belt.ID, true, "现场确认双皮带更换")
	if err != nil {
		t.Fatalf("ApproveExtraMaterial: %v", err)
	}
	for _, m := range afterApprove.Materials {
		if m.PartCode == "BELT-B1450" {
			if m.AuthorizedQty+m.ApprovedExtraQty != m.UsedQty+m.ReturnedQty+m.RemainingQty {
				t.Fatalf("conservation broken after approval: %+v", m)
			}
			if m.UsedQty != 2 || m.ApprovedExtraQty != 1 || m.ApprovalStatus != "approved" {
				t.Fatalf("unexpected post-approval material state: %+v", m)
			}
		}
	}
}

func TestDuplicateArriveIdempotentAndLowTrustFallback(t *testing.T) {
	svc, admin, _ := setupTestService(t)
	ctx := context.Background()

	// Task task-fs-019-1 is assigned; depart first
	t0 := time.Now().UTC().Add(-20 * time.Minute)
	lat, lng, acc := 30.20, 120.21, 15.0
	_, err := svc.DepartTask(ctx, admin, "task-fs-019-1", service.CheckinInput{
		OccurredAt: t0.Format(time.RFC3339),
		Lat:        &lat,
		Lng:        &lng,
		AccuracyM:  &acc,
	})
	if err != nil {
		t.Fatalf("DepartTask: %v", err)
	}

	// Arrival earlier than depart must fail
	_, _, err = svc.ArriveTask(ctx, admin, "task-fs-019-1", service.CheckinInput{
		OccurredAt: t0.Add(-5 * time.Minute).Format(time.RFC3339),
		Lat:        &lat,
		Lng:        &lng,
		AccuracyM:  &acc,
	})
	if !errors.Is(err, service.ErrValidation) {
		t.Fatalf("expected validation error when arrival < depart, got %v", err)
	}

	// Arrival without GPS and without lowTrustReason must fail
	_, _, err = svc.ArriveTask(ctx, admin, "task-fs-019-1", service.CheckinInput{
		OccurredAt: t0.Add(10 * time.Minute).Format(time.RFC3339),
	})
	if !errors.Is(err, service.ErrValidation) {
		t.Fatalf("expected validation error when no GPS and no fallback reason, got %v", err)
	}

	// Arrival without GPS with photo fallback & reason succeeds as low trust
	d1, dup1, err := svc.ArriveTask(ctx, admin, "task-fs-019-1", service.CheckinInput{
		OccurredAt:     t0.Add(10 * time.Minute).Format(time.RFC3339),
		FallbackMethod: "photo",
		LowTrustReason: "地下制冷站无卫星信号，已拍机组铭牌照兜底",
	})
	if err != nil || dup1 {
		t.Fatalf("first arrive failed: dup=%v err=%v", dup1, err)
	}
	if d1.Tasks[0].CheckinTrust != "low" {
		t.Fatalf("expected low trust checkin, got %s", d1.Tasks[0].CheckinTrust)
	}

	// Duplicate arrival event is recorded only once
	d2, dup2, err := svc.ArriveTask(ctx, admin, "task-fs-019-1", service.CheckinInput{
		OccurredAt:     t0.Add(12 * time.Minute).Format(time.RFC3339),
		FallbackMethod: "photo",
		LowTrustReason: "重复点击",
	})
	if err != nil || !dup2 {
		t.Fatalf("expected duplicate arrival to be deduplicated, dup=%v err=%v", dup2, err)
	}
	arriveCount := 0
	for _, tl := range d2.TimeLogs {
		if tl.LogType == "arrive" {
			arriveCount++
		}
	}
	if arriveCount != 1 {
		t.Fatalf("expected exactly 1 arrive time_log, got %d", arriveCount)
	}
}

func TestCustomerRejectionCreatesRevisitAndReportRevision(t *testing.T) {
	svc, admin, _ := setupTestService(t)
	ctx := context.Background()

	// Customer rejects task-fs-018-1 -> revisit_required + linked revisit task created
	detail, err := svc.SignoffTask(ctx, admin, "task-fs-018-1", service.SignoffInput{
		Decision:     "rejected",
		SignerName:   "李娜",
		SignerRole:   "海棠商厦物业经理",
		Method:       "signature_pad",
		RejectReason: "试机运行 10 分钟后风机仍有轻微皮带啸叫，需重新校准张紧度",
	})
	if err != nil {
		t.Fatalf("SignoffTask reject: %v", err)
	}
	if detail.Order.Status != "revisit_required" {
		t.Fatalf("expected revisit_required, got %s", detail.Order.Status)
	}
	if len(detail.Tasks) < 2 || !detail.Tasks[1].IsRevisit {
		t.Fatalf("expected auto-created revisit task, got %d tasks", len(detail.Tasks))
	}

	// Report revision on completed FS-260428-011 (rep-011-v1 -> v2, old becomes superseded)
	rev, err := svc.ReviseReport(ctx, admin, "rep-011-v1", "补充接地电阻校准仪器编号", "更正接地测试仪序列号为 FLUKE-4105A。")
	if err != nil {
		t.Fatalf("ReviseReport: %v", err)
	}
	if rev.Version != 2 || rev.ParentReportID != "rep-011-v1" || rev.Status != "signed" {
		t.Fatalf("unexpected revision: %+v", rev)
	}
	oldRep, _, err := svc.GetReport(ctx, admin, "rep-011-v1")
	if err != nil {
		t.Fatalf("GetReport old: %v", err)
	}
	if oldRep.Status != "superseded" {
		t.Fatalf("expected old report superseded, got %s", oldRep.Status)
	}
}

func TestOfflineOutOfOrderThreeEventsSyncAndHighRiskBlocked(t *testing.T) {
	svc, admin, _ := setupTestService(t)
	ctx := context.Background()

	// Create a fresh assigned order to replay 3 scrambled offline events:
	// seq 3 (checklist), seq 2 (arrive), seq 1 (depart) arriving OUT OF ORDER!
	created, err := svc.CreateOrder(ctx, admin, service.CreateOrderInput{
		Title:           "离线同步测试工单",
		CustomerName:    "测试客户",
		SiteName:        "地下二层配电室",
		EquipmentCode:   "PANEL-09",
		ServiceType:     "inspect",
		PrimaryTechID:   201,
		PrimaryTechName: "陈杰",
	})
	if err != nil {
		t.Fatalf("CreateOrder: %v", err)
	}
	taskID := created.Tasks[0].ID
	chkID := created.Checklists[0].ID

	t1 := time.Now().UTC().Add(-30 * time.Minute)
	t2 := t1.Add(12 * time.Minute)
	t3 := t2.Add(8 * time.Minute)

	pDepart, _ := json.Marshal(map[string]any{"lat": 31.2, "lng": 121.4, "accuracyM": 10})
	pArrive, _ := json.Marshal(map[string]any{"fallbackMethod": "customer_otp", "lowTrustReason": "弱网地下室无定位，客户口头验证码确认"})
	pCheck, _ := json.Marshal(map[string]any{"answers": []map[string]any{{"checklistId": chkID, "valueText": "已核查", "passed": true}}})

	// Send scrambled order: seq 3, seq 2, seq 1 + high-risk complete (seq 4)
	res, err := svc.SyncOfflineEvents(ctx, admin, service.OfflineSyncInput{
		DeviceID: "tablet-field-09",
		Events: []service.OfflineEvent{
			{DeviceSeq: 3, TaskID: taskID, EventType: "checklist", OccurredAt: t3.Format(time.RFC3339), Payload: pCheck},
			{DeviceSeq: 2, TaskID: taskID, EventType: "arrive", OccurredAt: t2.Format(time.RFC3339), Payload: pArrive},
			{DeviceSeq: 1, TaskID: taskID, EventType: "depart", OccurredAt: t1.Format(time.RFC3339), Payload: pDepart},
			{DeviceSeq: 4, TaskID: taskID, EventType: "complete", OccurredAt: t3.Add(5 * time.Minute).Format(time.RFC3339), Payload: json.RawMessage(`{}`)},
		},
	})
	if err != nil {
		t.Fatalf("SyncOfflineEvents: %v", err)
	}
	if res.Applied != 3 || res.Conflicts != 1 {
		t.Fatalf("expected 3 applied + 1 online-required conflict, got applied=%d dedup=%d conflicts=%d results=%+v",
			res.Applied, res.Deduplicated, res.Conflicts, res.Results)
	}

	// Replay same 3 events -> all 3 deduplicated!
	res2, err := svc.SyncOfflineEvents(ctx, admin, service.OfflineSyncInput{
		DeviceID: "tablet-field-09",
		Events: []service.OfflineEvent{
			{DeviceSeq: 1, TaskID: taskID, EventType: "depart", OccurredAt: t1.Format(time.RFC3339), Payload: pDepart},
			{DeviceSeq: 2, TaskID: taskID, EventType: "arrive", OccurredAt: t2.Format(time.RFC3339), Payload: pArrive},
			{DeviceSeq: 3, TaskID: taskID, EventType: "checklist", OccurredAt: t3.Format(time.RFC3339), Payload: pCheck},
		},
	})
	if err != nil {
		t.Fatalf("SyncOfflineEvents retry: %v", err)
	}
	if res2.Deduplicated != 3 || res2.Applied != 0 {
		t.Fatalf("expected 3 deduplicated on retry, got %+v", res2)
	}

	// Verify chronological timeline
	after, err := svc.GetOrderDetail(ctx, admin, created.Order.ID)
	if err != nil {
		t.Fatalf("GetOrderDetail: %v", err)
	}
	if after.Tasks[0].DepartAt != t1.Format(time.RFC3339) || after.Tasks[0].ArrivalAt != t2.Format(time.RFC3339) || after.Tasks[0].Status != "working" {
		t.Fatalf("unexpected task timeline after offline sync: %+v", after.Tasks[0])
	}
}

func TestAttachmentScopeAuthShareLinkExpiryAndCSV(t *testing.T) {
	svc, admin, outsider := setupTestService(t)
	ctx := context.Background()

	// Valid PNG magic bytes
	pngData := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 13, 'I', 'H', 'D', 'R'}
	att, err := svc.UploadAttachment(ctx, admin, "task-fs-018-1", "before_photo", "belt-before.png", pngData)
	if err != nil {
		t.Fatalf("UploadAttachment: %v", err)
	}
	// Spoofed extension must fail magic check
	if _, err := svc.UploadAttachment(ctx, admin, "task-fs-018-1", "evidence", "fake.png", []byte("not-a-png")); !errors.Is(err, service.ErrValidation) {
		t.Fatalf("expected magic byte validation error, got %v", err)
	}
	// Outsider downloading attachment must get ErrForbidden
	if _, _, err := svc.DownloadAttachment(ctx, outsider, att.ID); !errors.Is(err, service.ErrForbidden) {
		t.Fatalf("expected forbidden for unauthorized user attachment download, got %v", err)
	}

	// Share link default disabled -> forbidden until enabled
	sl, err := svc.CreateOrUpdateShareLink(ctx, admin, "task-fs-018-1", false, 24)
	if err != nil {
		t.Fatalf("CreateOrUpdateShareLink: %v", err)
	}
	if _, err := svc.GetPublicShare(ctx, sl.Token); !errors.Is(err, service.ErrForbidden) {
		t.Fatalf("expected disabled share link forbidden, got %v", err)
	}
	_, err = svc.ToggleShareLink(ctx, admin, sl.Token, true)
	if err != nil {
		t.Fatalf("ToggleShareLink: %v", err)
	}
	pub, err := svc.GetPublicShare(ctx, sl.Token)
	if err != nil || pub.OrderNo != "FS-260429-018" {
		t.Fatalf("expected public share for FS-260429-018, got %+v err=%v", pub, err)
	}

	// CSV Export contains UTF-8 BOM + timezone
	csvData, err := svc.ExportOrdersCSV(ctx, admin, service.OrderFilter{})
	if err != nil {
		t.Fatalf("ExportOrdersCSV: %v", err)
	}
	if len(csvData) < 3 || csvData[0] != 0xEF || csvData[1] != 0xBB || csvData[2] != 0xBF {
		t.Fatalf("expected UTF-8 BOM in exported CSV")
	}
	if !strings.Contains(string(csvData), "Asia/Shanghai") || !strings.Contains(string(csvData), "FS-260429-018") {
		t.Fatalf("expected timezone and FS-260429-018 in CSV export")
	}

	// CSV Import dry-run & dedup
	importCSV := "\xef\xbb\xbfsource_key,title,customer_name,site_name,equipment_code,service_type,sla_hours\n" +
		"csv-001,风机盘管例检,华润大厦,12F 办公区,FCU-12,inspect,6\n" +
		"csv-001,重复行测试,华润大厦,12F 办公区,FCU-12,inspect,6\n" +
		"csv-bad,,缺标题客户,站点,EQ-1,repair,4\n"
	preview, err := svc.ImportOrdersCSV(ctx, admin, []byte(importCSV), true)
	if err != nil {
		t.Fatalf("ImportOrdersCSV dryRun: %v", err)
	}
	if preview.ValidRows != 1 || preview.DuplicateCnt != 1 || preview.ErrorCnt != 1 {
		t.Fatalf("unexpected dryRun counts: %+v", preview)
	}
}
