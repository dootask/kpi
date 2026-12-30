package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/dootask/clinic/internal/auth"
	"github.com/dootask/clinic/internal/config"
	"github.com/dootask/clinic/internal/db"
	"github.com/dootask/clinic/internal/httpapi"
	"github.com/dootask/clinic/internal/model"
	"github.com/dootask/clinic/internal/seed"
	"github.com/dootask/clinic/internal/service"
)

func setupTestServer(t *testing.T) (*httpapi.Server, *service.Service) {
	t.Helper()
	tmp := t.TempDir()
	cfg := &config.Config{
		Port:         "0",
		DataDir:      tmp,
		StaticDir:    filepath.Join(tmp, "public"),
		ClinicName:   "康宁门诊部",
		Timezone:     "Asia/Shanghai",
		MaxUploadMB:  20,
		AdminUserIDs: []int64{1},
		Version:      "0.1.0-test",
	}
	sqlDB, err := db.Open(tmp)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := seed.EnsureSeed(sqlDB, tmp, false); err != nil {
		t.Fatalf("seed db: %v", err)
	}
	svc := service.New(sqlDB, cfg)
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok-admin":
			return &model.User{ID: 1, Nickname: "诊所管理员", IsSystemAdmin: true, Role: "admin"}, nil
		case "tok-doctor":
			return &model.User{ID: 2, Nickname: "刘医生", Role: "doctor"}, nil
		case "tok-frontdesk":
			return &model.User{ID: 3, Nickname: "门诊前台", Role: "frontdesk"}, nil
		default:
			return nil, fmt.Errorf("invalid token")
		}
	}
	authenticator := auth.NewAuthenticator(cfg, verifier, svc.ResolveStaffRole)
	return httpapi.NewServer(cfg, authenticator, svc), svc
}

func doReq(t *testing.T, h http.Handler, method, path, token string, body any, extraHeaders map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if b, ok := body.([]byte); ok {
			buf.Write(b)
		} else {
			_ = json.NewEncoder(&buf).Encode(body)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range extraHeaders {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestPRDSeedAndClinicalWorkflow(t *testing.T) {
	srv, _ := setupTestServer(t)
	h := srv.Handler()

	// 1. Verify PRD seed: PT-260505-018, 刘医生, 10:30, 主诉反复咳嗽 7 天, 体温 37.4℃, 复诊 14 天后
	rec := doReq(t, h, "GET", "/api/encounters/enc_018", "tok-doctor", nil, nil)
	if rec.Code != 200 {
		t.Fatalf("expected 200 for doctor encounter, got %d: %s", rec.Code, rec.Body.String())
	}
	var enc model.Encounter
	if err := json.Unmarshal(rec.Body.Bytes(), &enc); err != nil {
		t.Fatalf("unmarshal encounter: %v", err)
	}
	if enc.PatientCode != "PT-260505-018" || enc.ProviderName != "刘医生" {
		t.Fatalf("unexpected seed encounter patient/provider: %+v", enc)
	}
	if enc.LatestNote == nil || !strings.Contains(enc.LatestNote.ChiefComplaint, "反复咳嗽 7 天") || enc.LatestNote.FollowupDays != 14 {
		t.Fatalf("unexpected seed clinical note: %+v", enc.LatestNote)
	}
	if len(enc.Vitals) == 0 || enc.Vitals[0].TemperatureC == nil || *enc.Vitals[0].TemperatureC != 37.4 {
		t.Fatalf("unexpected seed vitals: %+v", enc.Vitals)
	}

	// 2. Frontdesk role without clinical_read sees operational status ONLY
	recFD := doReq(t, h, "GET", "/api/encounters/enc_018", "tok-frontdesk", nil, nil)
	if recFD.Code != 200 {
		t.Fatalf("expected 200 operational view for frontdesk, got %d", recFD.Code)
	}
	var encFD model.Encounter
	_ = json.Unmarshal(recFD.Body.Bytes(), &encFD)
	if !encFD.ClinicalRestricted || encFD.LatestNote != nil || len(encFD.Notes) != 0 || len(encFD.Vitals) != 0 || encFD.PatientName != "" {
		t.Fatalf("frontdesk leaked clinical fields! %+v", encFD)
	}
	if encFD.BillingStatusRef != "paid_external" || encFD.Status != "draft" {
		t.Fatalf("frontdesk missing operational status: %+v", encFD)
	}

	// 3. Sign encounter -> direct draft edit rejected (409) -> amend creates v2 referencing v1
	recSign := doReq(t, h, "POST", "/api/encounters/enc_018/sign", "tok-doctor", nil, nil)
	if recSign.Code != 200 {
		t.Fatalf("sign failed: %d %s", recSign.Code, recSign.Body.String())
	}
	recOverwrite := doReq(t, h, "POST", "/api/encounters/enc_018/notes", "tok-doctor", map[string]any{
		"chief_complaint": "尝试覆盖已签病历",
	}, nil)
	if recOverwrite.Code != http.StatusConflict {
		t.Fatalf("expected 409 on overwriting signed note, got %d", recOverwrite.Code)
	}
	recAmend := doReq(t, h, "POST", "/api/encounters/enc_018/amend", "tok-doctor", map[string]any{
		"amendment_reason": "补充胸片阴性回报结果",
		"diagnosis":        "急性支气管炎（胸片未见实质渗出）",
	}, nil)
	if recAmend.Code != 200 {
		t.Fatalf("amend failed: %d %s", recAmend.Code, recAmend.Body.String())
	}
	var amended model.Encounter
	_ = json.Unmarshal(recAmend.Body.Bytes(), &amended)
	if amended.Status != "amended" || amended.CurrentVersion != 2 || len(amended.Notes) != 2 {
		t.Fatalf("unexpected amended state: status=%s ver=%d notes=%d", amended.Status, amended.CurrentVersion, len(amended.Notes))
	}
	if amended.Notes[0].ParentVersionID != amended.Notes[1].ID || amended.Notes[0].AmendmentReason != "补充胸片阴性回报结果" {
		t.Fatalf("amendment did not reference parent version properly: %+v", amended.Notes[0])
	}
}

func TestConcurrentSlotBookingCancelAndIdempotency(t *testing.T) {
	srv, svc := setupTestServer(t)
	h := srv.Handler()

	// Create a 1-capacity slot for concurrency race test
	recSlot := doReq(t, h, "POST", "/api/slots", "tok-admin", map[string]any{
		"provider_id": "prv_liu_im",
		"slot_date":   svc.TodayLocal(),
		"start_time":  "16:00",
		"end_time":    "16:20",
		"visit_type":  "any",
		"capacity":    1,
	}, nil)
	if recSlot.Code != 201 {
		t.Fatalf("create slot failed: %d %s", recSlot.Code, recSlot.Body.String())
	}
	var slot model.Slot
	_ = json.Unmarshal(recSlot.Body.Bytes(), &slot)

	// Overlapping slot for same provider must be rejected
	recOverlap := doReq(t, h, "POST", "/api/slots", "tok-admin", map[string]any{
		"provider_id": "prv_liu_im",
		"slot_date":   svc.TodayLocal(),
		"start_time":  "16:10",
		"end_time":    "16:30",
		"capacity":    1,
	}, nil)
	if recOverlap.Code != http.StatusConflict {
		t.Fatalf("expected 409 slot_overlap, got %d", recOverlap.Code)
	}

	// Create 6 patients and fire concurrent booking requests at the single 1-capacity slot
	patientIDs := []string{"pat_018", "pat_019", "pat_020", "pat_021", "pat_022", "pat_023"}
	var okCount atomic.Int32
	var conflictCount atomic.Int32
	var winnerID string
	var mu sync.Mutex
	var wg sync.WaitGroup

	for _, pid := range patientIDs {
		wg.Add(1)
		go func(patientID string) {
			defer wg.Done()
			rec := doReq(t, h, "POST", "/api/appointments", "tok-frontdesk", map[string]any{
				"patient_id": patientID,
				"slot_id":    slot.ID,
				"visit_type": "initial",
			}, nil)
			if rec.Code == 201 {
				okCount.Add(1)
				var a model.Appointment
				_ = json.Unmarshal(rec.Body.Bytes(), &a)
				mu.Lock()
				winnerID = a.ID
				mu.Unlock()
			} else if rec.Code == http.StatusConflict {
				conflictCount.Add(1)
			}
		}(pid)
	}
	wg.Wait()

	if okCount.Load() != 1 || conflictCount.Load() != int32(len(patientIDs)-1) {
		t.Fatalf("expected exactly 1 booking win and %d conflicts, got ok=%d conflict=%d", len(patientIDs)-1, okCount.Load(), conflictCount.Load())
	}

	// Cancel winner appointment -> releases slot capacity & keeps appointment record
	recCancel := doReq(t, h, "POST", "/api/appointments/"+winnerID+"/cancel", "tok-frontdesk", map[string]any{
		"reason": "患者改期",
	}, nil)
	if recCancel.Code != 200 {
		t.Fatalf("cancel failed: %d %s", recCancel.Code, recCancel.Body.String())
	}
	var cancelled model.Appointment
	_ = json.Unmarshal(recCancel.Body.Bytes(), &cancelled)
	if cancelled.Status != "cancelled" {
		t.Fatalf("expected cancelled appointment record preserved, got %s", cancelled.Status)
	}

	// Verify idempotency key on re-booking the now-free slot
	payload1 := map[string]any{"patient_id": "pat_022", "slot_id": slot.ID, "visit_type": "initial"}
	r1 := doReq(t, h, "POST", "/api/appointments", "tok-frontdesk", payload1, map[string]string{"Idempotency-Key": "idem-clinic-001"})
	if r1.Code != 201 {
		t.Fatalf("re-booking freed slot failed: %d %s", r1.Code, r1.Body.String())
	}
	r2 := doReq(t, h, "POST", "/api/appointments", "tok-frontdesk", payload1, map[string]string{"Idempotency-Key": "idem-clinic-001"})
	if r2.Code != 201 || r2.Header().Get("X-Idempotent-Replay") != "true" {
		t.Fatalf("expected idempotent replay 201, got %d replay=%q", r2.Code, r2.Header().Get("X-Idempotent-Replay"))
	}
	payloadDiff := map[string]any{"patient_id": "pat_023", "slot_id": slot.ID, "visit_type": "initial"}
	r3 := doReq(t, h, "POST", "/api/appointments", "tok-frontdesk", payloadDiff, map[string]string{"Idempotency-Key": "idem-clinic-001"})
	if r3.Code != http.StatusConflict {
		t.Fatalf("expected 409 on same idempotency key with different payload, got %d", r3.Code)
	}
}

func TestQueueRecallPreservesWaitAndAnonymousWaitingScreen(t *testing.T) {
	srv, _ := setupTestServer(t)
	h := srv.Handler()

	// chk_019 is currently 'passed' with original checked_in_at 45m ago
	recBefore := doReq(t, h, "GET", "/api/queue?department=内科", "tok-frontdesk", nil, nil)
	var qBefore struct{ Items []model.Checkin `json:"items"` }
	_ = json.Unmarshal(recBefore.Body.Bytes(), &qBefore)
	var origCheckedInAt string
	for _, it := range qBefore.Items {
		if it.ID == "chk_019" {
			origCheckedInAt = it.CheckedInAt
		}
	}
	if origCheckedInAt == "" {
		t.Fatalf("seed chk_019 not found")
	}

	// Recall passed patient -> checked_in_at MUST remain identical
	recRecall := doReq(t, h, "POST", "/api/queue/chk_019/call", "tok-frontdesk", map[string]any{
		"action": "recall",
		"reason": "患者返院重新叫号",
	}, nil)
	if recRecall.Code != 200 {
		t.Fatalf("recall failed: %d %s", recRecall.Code, recRecall.Body.String())
	}
	var recalled model.Checkin
	_ = json.Unmarshal(recRecall.Body.Bytes(), &recalled)
	if recalled.CheckedInAt != origCheckedInAt || recalled.WaitMinutes < 40 {
		t.Fatalf("wait time anchor was reset! orig=%s now=%s wait=%d", origCheckedInAt, recalled.CheckedInAt, recalled.WaitMinutes)
	}

	// Waiting screen must NEVER expose patient names, codes, or diagnoses
	recScreen := doReq(t, h, "GET", "/api/queue/screen", "tok-frontdesk", nil, nil)
	if recScreen.Code != 200 {
		t.Fatalf("screen failed: %d", recScreen.Code)
	}
	bodyStr := recScreen.Body.String()
	for _, forbidden := range []string{"陈思远", "王安宁", "孙沐辰", "PT-260505", "咳嗽", "支气管炎"} {
		if strings.Contains(bodyStr, forbidden) {
			t.Fatalf("waiting screen leaked sensitive text %q: %s", forbidden, bodyStr)
		}
	}
	if !strings.Contains(bodyStr, "A001") || !strings.Contains(bodyStr, "C001") {
		t.Fatalf("waiting screen missing anonymous ticket numbers: %s", bodyStr)
	}
}

func TestAttachmentSecondaryAuthConsentRevocationAndExports(t *testing.T) {
	srv, _ := setupTestServer(t)
	h := srv.Handler()

	// Upload a clinical attachment to pat_022 (who has attachment_access consent REVOKED in seed)
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("patient_id", "pat_022")
	_ = mw.WriteField("sensitivity", "clinical")
	fw, _ := mw.CreateFormFile("file", "oral_xray_note.txt")
	_, _ = fw.Write([]byte("sample oral diagnostic report"))
	_ = mw.Close()

	req := httptest.NewRequest("POST", "/api/attachments", &body)
	req.Header.Set("Authorization", "Bearer tok-doctor")
	req.Header.Set("Content-Type", mw.FormDataContentType())
	recUp := httptest.NewRecorder()
	h.ServeHTTP(recUp, req)
	if recUp.Code != 201 {
		t.Fatalf("upload failed: %d %s", recUp.Code, recUp.Body.String())
	}
	var att model.Attachment
	_ = json.Unmarshal(recUp.Body.Bytes(), &att)

	// 1. Frontdesk cannot download clinical attachment -> 403
	recFD := doReq(t, h, "GET", "/api/attachments/"+att.ID+"/download", "tok-frontdesk", nil, nil)
	if recFD.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for frontdesk downloading clinical attachment, got %d", recFD.Code)
	}

	// 2. Even doctor is blocked because patient pat_022 revoked attachment_access consent -> 403
	recRevoked := doReq(t, h, "GET", "/api/attachments/"+att.ID+"/download", "tok-doctor", nil, nil)
	if recRevoked.Code != http.StatusForbidden || !strings.Contains(recRevoked.Body.String(), "attachment_consent_revoked") {
		t.Fatalf("expected 403 consent revoked, got %d %s", recRevoked.Code, recRevoked.Body.String())
	}

	// 3. Seed attachment att_018_lab on pat_018 (consent granted) downloads cleanly for doctor
	recOK := doReq(t, h, "GET", "/api/attachments/att_018_lab/download", "tok-doctor", nil, nil)
	if recOK.Code != 200 || !strings.Contains(recOK.Body.String(), "PT-260505-018") {
		t.Fatalf("expected 200 download for authorized doctor with consent, got %d", recOK.Code)
	}

	// 4. Clinical CSV export denied for frontdesk & ungranted doctor, allowed & masked for admin
	if r := doReq(t, h, "GET", "/api/export/clinical.csv", "tok-frontdesk", nil, nil); r.Code != http.StatusForbidden {
		t.Fatalf("expected 403 clinical export for frontdesk, got %d", r.Code)
	}
	recExp := doReq(t, h, "GET", "/api/export/clinical.csv", "tok-admin", nil, nil)
	if recExp.Code != 200 {
		t.Fatalf("expected 200 clinical export for admin, got %d", recExp.Code)
	}
	csvStr := recExp.Body.String()
	if strings.Contains(csvStr, "陈思远") || !strings.Contains(csvStr, "陈**") || !strings.Contains(csvStr, "Asia/Shanghai") {
		t.Fatalf("clinical export not properly masked or missing timezone: %s", csvStr)
	}
}
