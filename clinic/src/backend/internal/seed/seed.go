package seed

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

func EnsureSeed(sqlDB *sql.DB, dataDir string, skipSeed bool) error {
	if skipSeed {
		return nil
	}
	var count int
	if err := sqlDB.QueryRow(`SELECT COUNT(*) FROM providers`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
	}
	nowLocal := time.Now().In(loc)
	today := nowLocal.Format("2006-01-02")
	tomorrow := nowLocal.AddDate(0, 0, 1).Format("2006-01-02")
	followupDue14 := nowLocal.AddDate(0, 0, 14).Format("2006-01-02")
	followupDue7 := nowLocal.AddDate(0, 0, 7).Format("2006-01-02")
	nowUTC := time.Now().UTC().Format(time.RFC3339)
	checkedIn32m := time.Now().UTC().Add(-32 * time.Minute).Format(time.RFC3339)
	checkedIn18m := time.Now().UTC().Add(-18 * time.Minute).Format(time.RFC3339)
	checkedIn45m := time.Now().UTC().Add(-45 * time.Minute).Format(time.RFC3339)
	checkedIn12m := time.Now().UTC().Add(-12 * time.Minute).Format(time.RFC3339)
	consultStarted15m := time.Now().UTC().Add(-15 * time.Minute).Format(time.RFC3339)
	signed10m := time.Now().UTC().Add(-10 * time.Minute).Format(time.RFC3339)

	tx, err := sqlDB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// 1. Providers (including 内科刘医生 from PRD)
	providers := []struct {
		id, code, name, title, dept, lic, validUntil, role, room string
		initMin, followMin, lateMin, cancelHrs                   int
	}{
		{"prv_liu_im", "DR-IM-001", "刘医生", "副主任医师", "内科", "110110000182910", "2029-12-31", "doctor", "内科 201 诊室", 20, 15, 15, 2},
		{"prv_lin_gp", "DR-GP-002", "林舒雅", "主治医师", "全科", "110110000293841", "2028-10-31", "doctor", "全科 102 诊室", 20, 15, 15, 2},
		{"prv_zhou_pd", "DR-PD-003", "周启明", "副主任医师", "儿科", "110110000371205", "2030-06-30", "doctor", "儿科 105 诊室", 25, 15, 20, 2},
		{"prv_xu_den", "DR-DN-004", "许知微", "主治医师", "口腔科", "120110000442198", "2029-03-31", "doctor", "口腔 301 诊室", 30, 20, 10, 4},
		{"prv_han_dm", "DR-DM-005", "韩若溪", "主治医师", "皮肤科", "110110000519083", "2028-12-31", "doctor", "皮肤 206 诊室", 15, 10, 15, 2},
	}
	for _, p := range providers {
		if _, err := tx.Exec(
			`INSERT INTO providers(id, provider_code, user_id, name, title, department, license_no, license_valid_until,
			 role, default_initial_min, default_followup_min, late_grace_min, cancel_policy_hours, room_label, status, version, created_at, updated_at)
			 VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
			p.id, p.code, p.name, p.title, p.dept, p.lic, p.validUntil, p.role,
			p.initMin, p.followMin, p.lateMin, p.cancelHrs, p.room, nowUTC, nowUTC,
		); err != nil {
			return fmt.Errorf("seed provider %s: %w", p.id, err)
		}
	}

	// 2. Patients (exact PRD patient PT-260505-018 + realistic cohort)
	patients := []struct {
		id, code, full, masked, gender, birth, last4, pMasked, idMasked, allergy, tags, consent, extSrc, extID string
	}{
		{"pat_018", "PT-260505-018", "陈思远", "陈**", "male", "1991-08-14", "6182", "138****6182", "4401**********121X", "青霉素类皮试阳性史（谨慎用药）", `["慢病随访","呼吸内科"]`, "granted", "his_gateway", "EXT-PAT-9018"},
		{"pat_019", "PT-260505-019", "王安宁", "王**", "female", "1986-03-22", "4419", "139****4419", "4403**********0428", "无已知药物过敏", `["体检复查"]`, "granted", "his_gateway", "EXT-PAT-9019"},
		{"pat_020", "PT-260505-020", "赵景明", "赵**", "male", "1978-11-09", "8831", "186****8831", "3101**********3315", "阿司匹林不耐受", `["高血压管理"]`, "granted", "his_gateway", "EXT-PAT-9020"},
		{"pat_021", "PT-260505-021", "孙沐辰", "孙**", "male", "2020-05-17", "2094", "135****2094", "4401**********5512", "鸡蛋轻度过敏", `["儿童保健"]`, "granted", "", ""},
		{"pat_022", "PT-260505-022", "李知秋", "李**", "female", "1995-09-02", "7350", "158****7350", "3201**********1824", "无已知药物过敏", `["口腔洁治"]`, "revoked", "", ""},
		{"pat_023", "PT-260505-023", "周闻笛", "周**", "female", "1993-12-27", "5106", "137****5106", "4401**********6721", "磺胺类过敏", `["皮肤复诊"]`, "granted", "", ""},
	}
	for _, p := range patients {
		if _, err := tx.Exec(
			`INSERT INTO patients(id, patient_code, full_name, masked_name, gender, birth_date, phone_last4, phone_masked,
			 id_doc_masked, allergy_summary, tags_json, consent_status, external_source, external_id, external_version, version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'v1', 1, ?, ?)`,
			p.id, p.code, p.full, p.masked, p.gender, p.birth, p.last4, p.pMasked,
			p.idMasked, p.allergy, p.tags, p.consent, p.extSrc, p.extID, nowUTC, nowUTC,
		); err != nil {
			return fmt.Errorf("seed patient %s: %w", p.id, err)
		}

		for _, ct := range []struct {
			code, desc string
		}{
			{"clinical_treatment", "门诊诊疗与接诊病历记录知情同意"},
			{"attachment_access", "检查检验结果与影像附件授权调阅"},
			{"followup_reminder", "诊后复诊与健康随访提醒通知"},
			{"data_sharing", "脱敏质控与运营统计汇总授权"},
		} {
			st := "granted"
			revAt := ""
			revReason := ""
			if p.consent == "revoked" && (ct.code == "attachment_access" || ct.code == "data_sharing") {
				st = "revoked"
				revAt = nowUTC
				revReason = "患者本人申请撤回附件外部调阅与统计共享同意"
			}
			if _, err := tx.Exec(
				`INSERT INTO consents(id, patient_id, consent_type, status, scope_desc, granted_at, revoked_at, revoke_reason, actor_id, actor_name, version, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '前台登记', 1, ?, ?)`,
				"cns_"+p.id+"_"+ct.code[:4], p.id, ct.code, st, ct.desc, nowUTC, revAt, revReason, nowUTC, nowUTC,
			); err != nil {
				return err
			}
		}
	}

	// 3. Slots (strictly capacity = booked + held + available, zero overlaps per provider)
	slots := []struct {
		id, provID, dept, date, start, end, vType string
		capN, booked, held, avail                 int
		status                                    string
	}{
		// PRD exact slot: 内科刘医生 10:30-10:50
		{"slt_liu_1030", "prv_liu_im", "内科", today, "10:30", "10:50", "any", 2, 1, 0, 1, "open"},
		{"slt_liu_1100", "prv_liu_im", "内科", today, "11:00", "11:20", "any", 1, 1, 0, 0, "full"},
		{"slt_liu_1430", "prv_liu_im", "内科", today, "14:30", "14:50", "followup", 2, 0, 0, 2, "open"},
		{"slt_lin_0930", "prv_lin_gp", "全科", today, "09:30", "09:50", "any", 2, 1, 0, 1, "open"},
		{"slt_lin_1030", "prv_lin_gp", "全科", today, "10:30", "10:50", "any", 2, 1, 0, 1, "open"},
		{"slt_zhou_1000", "prv_zhou_pd", "儿科", today, "10:00", "10:25", "initial", 2, 1, 0, 1, "open"},
		{"slt_xu_1400", "prv_xu_den", "口腔科", today, "14:00", "14:30", "any", 1, 1, 0, 0, "full"},
		{"slt_han_1500", "prv_han_dm", "皮肤科", today, "15:00", "15:15", "any", 2, 1, 0, 1, "open"},
		{"slt_liu_tmr_0930", "prv_liu_im", "内科", tomorrow, "09:30", "09:50", "any", 3, 0, 1, 2, "open"},
		{"slt_lin_tmr_1000", "prv_lin_gp", "全科", tomorrow, "10:00", "10:20", "any", 2, 0, 0, 2, "open"},
	}
	for _, sl := range slots {
		if _, err := tx.Exec(
			`INSERT INTO slots(id, provider_id, department, slot_date, start_time, end_time, visit_type,
			 capacity, booked, held, available, status, version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
			sl.id, sl.provID, sl.dept, sl.date, sl.start, sl.end, sl.vType,
			sl.capN, sl.booked, sl.held, sl.avail, sl.status, nowUTC, nowUTC,
		); err != nil {
			return fmt.Errorf("seed slot %s: %w", sl.id, err)
		}
	}

	// 4. Appointments
	appts := []struct {
		id, no, patID, provID, slotID, dept, vType, date, start, end, status, billRef, billExt, notes string
	}{
		// PRD exact appointment: PT-260505-018 + 内科刘医生 + 10:30
		{"apt_018", "AP-260505-018", "pat_018", "prv_liu_im", "slt_liu_1030", "内科", "initial", today, "10:30", "10:50", "in_progress", "paid_external", "POS-20260505-8812", "自述咳嗽一周，已测基础体征"},
		{"apt_019", "AP-260505-019", "pat_019", "prv_liu_im", "slt_liu_1100", "内科", "followup", today, "11:00", "11:20", "checked_in", "paid_external", "POS-20260505-8830", "复查血常规与胸片结果"},
		{"apt_020", "AP-260505-020", "pat_020", "prv_lin_gp", "slt_lin_0930", "全科", "followup", today, "09:30", "09:50", "completed", "paid_external", "POS-20260505-8701", "高血压月度随访与居家血压核对"},
		{"apt_021", "AP-260505-021", "pat_021", "prv_zhou_pd", "slt_zhou_1000", "儿科", "initial", today, "10:00", "10:25", "checked_in", "pending_external", "", "夜间低热伴流涕，分诊优先"},
		{"apt_022", "AP-260505-022", "pat_022", "prv_xu_den", "slt_xu_1400", "口腔科", "initial", today, "14:00", "14:30", "confirmed", "unbilled", "", "右上后牙冷热敏感"},
		{"apt_023", "AP-260505-023", "pat_023", "prv_han_dm", "slt_han_1500", "皮肤科", "followup", today, "15:00", "15:15", "requested", "unbilled", "", "换季面部敏感复查"},
		{"apt_024", "AP-260505-024", "pat_019", "prv_lin_gp", "slt_lin_1030", "全科", "initial", today, "10:30", "10:50", "checked_in", "paid_external", "POS-20260505-8844", "健康咨询与化验解读"},
	}
	for _, a := range appts {
		if _, err := tx.Exec(
			`INSERT INTO appointments(id, appointment_no, patient_id, provider_id, slot_id, department, visit_type,
			 scheduled_date, scheduled_start, scheduled_end, status, billing_status_ref, billing_external_ref,
			 notes_operational, version, created_by, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
			a.id, a.no, a.patID, a.provID, a.slotID, a.dept, a.vType,
			a.date, a.start, a.end, a.status, a.billRef, a.billExt, a.notes, nowUTC, nowUTC,
		); err != nil {
			return fmt.Errorf("seed appt %s: %w", a.id, err)
		}
	}

	// 5. Check-ins & Queue Calls (anonymous short tickets: A001, A002, B001, C001)
	checkins := []struct {
		id, apptID, patID, provID, dept, room, ticket, status, triage, note, chkAt, firstCall, lastCall, consAt, compAt, requeue string
		passCount                                                                                                                 int
	}{
		{"chk_018", "apt_018", "pat_018", "prv_liu_im", "内科", "内科 201 诊室", "A001", "in_consultation", "normal", "常规初诊签到", checkedIn32m, consultStarted15m, consultStarted15m, consultStarted15m, "", "", 0},
		{"chk_019", "apt_019", "pat_019", "prv_liu_im", "内科", "内科 201 诊室", "A002", "passed", "normal", "抽血室返回稍晚，保留原候诊计时", checkedIn45m, checkedIn18m, checkedIn18m, "", "", "首轮叫号未应答暂过号", 1},
		{"chk_021", "apt_021", "pat_021", "prv_zhou_pd", "儿科", "儿科 105 诊室", "C001", "called", "priority", "婴幼儿低热优先分诊", checkedIn18m, nowUTC, nowUTC, "", "", "", 0},
		{"chk_024", "apt_024", "pat_019", "prv_lin_gp", "全科", "全科 102 诊室", "B001", "waiting", "normal", "候诊区等待叫号", checkedIn12m, "", "", "", "", "", 0},
		{"chk_020", "apt_020", "pat_020", "prv_lin_gp", "全科", "全科 102 诊室", "B000", "completed", "normal", "已完成随访", checkedIn45m, checkedIn32m, checkedIn32m, checkedIn32m, signed10m, "", 0},
	}
	for _, c := range checkins {
		if _, err := tx.Exec(
			`INSERT INTO checkins(id, appointment_id, patient_id, provider_id, department, room_label, queue_ticket,
			 queue_status, triage_level, triage_note, checked_in_at, first_called_at, last_called_at,
			 consultation_started_at, completed_at, pass_count, requeue_reason, version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
			c.id, c.apptID, c.patID, c.provID, c.dept, c.room, c.ticket, c.status, c.triage, c.note,
			c.chkAt, c.firstCall, c.lastCall, c.consAt, c.compAt, c.passCount, c.requeue, nowUTC, nowUTC,
		); err != nil {
			return fmt.Errorf("seed checkin %s: %w", c.id, err)
		}
	}

	_, _ = tx.Exec(
		`INSERT INTO queue_calls(id, checkin_id, appointment_id, queue_ticket, action, room_label, reason, wait_seconds_at_event, actor_id, actor_name, created_at)
		 VALUES
		 ('qcl_seed_1', 'chk_018', 'apt_018', 'A001', 'start_consult', '内科 201 诊室', '患者入室开始接诊', 1020, 0, '刘医生', ?),
		 ('qcl_seed_2', 'chk_019', 'apt_019', 'A002', 'pass', '内科 201 诊室', '首轮叫号未应答暂过号', 1620, 0, '分诊护士', ?),
		 ('qcl_seed_3', 'chk_021', 'apt_021', 'C001', 'call', '儿科 105 诊室', '儿童低热优先叫号', 1080, 0, '周启明', ?)`,
		consultStarted15m, checkedIn18m, nowUTC,
	)

	// 6. Encounters, Clinical Notes & Vitals
	// PRD exact encounter: PT-260505-018, 刘医生, 主诉"反复咳嗽 7 天", 体温 37.4℃, 复诊建议 14 天后
	if _, err := tx.Exec(
		`INSERT INTO encounters(id, encounter_no, appointment_id, checkin_id, patient_id, provider_id, department,
		 status, billing_status_ref, billing_external_ref, current_version, created_at, updated_at)
		 VALUES ('enc_018', 'ENC-260505-018', 'apt_018', 'chk_018', 'pat_018', 'prv_liu_im', '内科',
		 'draft', 'paid_external', 'POS-20260505-8812', 1, ?, ?)`,
		consultStarted15m, nowUTC,
	); err != nil {
		return err
	}
	if _, err := tx.Exec(
		`INSERT INTO clinical_notes(id, encounter_id, version_no, note_type, chief_complaint, history_present_illness,
		 physical_exam, diagnosis, procedure_disposition, followup_advice, followup_days, is_signed, author_id, author_name, created_at, updated_at)
		 VALUES ('cnt_018_v1', 'enc_018', 1, 'initial_draft', '反复咳嗽 7 天',
		 '患者 7 天前受凉后出现阵发性干咳，夜间略加重，伴咽痒及少量白粘痰，无胸闷气促及咯血。',
		 '咽部轻度充血，双侧扁桃体无肿大；双肺呼吸音稍粗，未闻及明显干湿性啰音。',
		 '急性支气管炎（感染后咳嗽待排）',
		 '1. 建议行血常规及 C 反应蛋白检查；2. 嘱多饮温水、避免冷空气刺激；3. 结合过敏史（青霉素皮试阳性）拟定非 β-内酰胺类对症方案。',
		 '14 天后复诊评估咳嗽缓解情况；如体温持续高于 38.5℃ 或呼吸困难请提前返诊。',
		 14, 0, 0, '刘医生', ?, ?)`,
		consultStarted15m, nowUTC,
	); err != nil {
		return err
	}
	if _, err := tx.Exec(
		`INSERT INTO vitals(id, encounter_id, patient_id, temperature_c, systolic_bp, diastolic_bp, heart_rate, respiratory_rate, spo2, weight_kg, height_cm, recorded_by, recorded_by_name, recorded_at)
		 VALUES ('vit_018_1', 'enc_018', 'pat_018', 37.4, 118, 76, 82, 18, 98, 69.5, 175.0, 0, '分诊护士', ?)`,
		consultStarted15m,
	); err != nil {
		return err
	}

	// Second encounter: Signed + Amended example (demonstrates immutable version history!)
	if _, err := tx.Exec(
		`INSERT INTO encounters(id, encounter_no, appointment_id, checkin_id, patient_id, provider_id, department,
		 status, billing_status_ref, billing_external_ref, signed_by, signed_by_name, signed_at, current_version, created_at, updated_at)
		 VALUES ('enc_020', 'ENC-260505-020', 'apt_020', 'chk_020', 'pat_020', 'prv_lin_gp', '全科',
		 'amended', 'paid_external', 'POS-20260505-8701', 0, '林舒雅', ?, 2, ?, ?)`,
		signed10m, checkedIn32m, nowUTC,
	); err != nil {
		return err
	}
	if _, err := tx.Exec(
		`INSERT INTO clinical_notes(id, encounter_id, version_no, note_type, parent_version_id, amendment_reason,
		 chief_complaint, history_present_illness, physical_exam, diagnosis, procedure_disposition, followup_advice, followup_days, is_signed, author_id, author_name, created_at, updated_at)
		 VALUES
		 ('cnt_020_v1', 'enc_020', 1, 'signed_snapshot', '', '',
		  '高血压规律随访 1 月', '居家晨起血压多在 132-138/84-88 mmHg，无头晕头痛。',
		  '心律齐，双下肢无水肿。', '原发性高血压（控制尚可）', '继续低盐饮食与每日早晚血压记录，复查肾功能与血钾。', '7 天后核对化验结果', 7, 1, 0, '林舒雅', ?, ?),
		 ('cnt_020_v2', 'enc_020', 2, 'amendment', 'cnt_020_v1', '补充患者近期偶发夜间小腿抽筋及血钾监测提醒',
		  '高血压规律随访 1 月（补充夜间偶发小腿抽筋）', '居家晨起血压多在 132-138/84-88 mmHg，近一周夜间偶发小腿抽筋 2 次。',
		  '心律齐，双下肢无水肿，足背动脉搏动良好。', '原发性高血压（控制尚可）', '继续低盐饮食与血压记录，重点复查电解质（血钾/血镁）及肾功能。', '7 天后携电解质结果复诊', 7, 1, 0, '林舒雅', ?, ?)`,
		signed10m, signed10m, nowUTC, nowUTC,
	); err != nil {
		return err
	}
	if _, err := tx.Exec(
		`INSERT INTO vitals(id, encounter_id, patient_id, temperature_c, systolic_bp, diastolic_bp, heart_rate, respiratory_rate, spo2, weight_kg, height_cm, recorded_by, recorded_by_name, recorded_at)
		 VALUES ('vit_020_1', 'enc_020', 'pat_020', 36.6, 134, 86, 74, 16, 99, 74.0, 172.0, 0, '林舒雅', ?)`,
		checkedIn32m,
	); err != nil {
		return err
	}

	// 7. Follow-ups & Outbox (including 1 failed outbox for retry demo + PRD 14-day followup)
	if _, err := tx.Exec(
		`INSERT INTO outbox_events(id, event_type, dedup_key, channel, recipient_key, payload_json, status, attempts, last_error, created_at, updated_at)
		 VALUES
		 ('obx_018', 'followup_reminder', 'followup:pat_018:14d:app_message', 'app_message', 'PT-260505-018', '{"patient_code":"PT-260505-018","provider":"刘医生","due_days":14,"note":"反复咳嗽 14 天后复诊"}', 'sent', 1, '', ?, ?),
		 ('obx_020', 'followup_reminder', 'followup:pat_020:7d:sms', 'sms', 'PT-260505-020', '{"patient_code":"PT-260505-020","provider":"林舒雅","due_days":7,"note":"复查电解质结果回访"}', 'failed', 2, '短信通道临时超时（可安全幂等重试）', ?, ?)`,
		nowUTC, nowUTC, nowUTC, nowUTC,
	); err != nil {
		return err
	}
	if _, err := tx.Exec(
		`INSERT INTO followups(id, encounter_id, patient_id, provider_id, due_date, channel, status, reminder_note, outbox_event_id, created_by, created_at, updated_at)
		 VALUES
		 ('fup_018', 'enc_018', 'pat_018', 'prv_liu_im', ?, 'app_message', 'scheduled', '14 天后复诊评估咳嗽恢复情况与血常规复查', 'obx_018', 0, ?, ?),
		 ('fup_020', 'enc_020', 'pat_020', 'prv_lin_gp', ?, 'sms', 'scheduled', '7 天后携血钾及肾功能检验单复诊', 'obx_020', 0, ?, ?)`,
		followupDue14, nowUTC, nowUTC, followupDue7, nowUTC, nowUTC,
	); err != nil {
		return err
	}

	// 8. Sample lab attachment on PT-260505-018 (real deduplicated file in dataDir/blobs)
	sampleLab := []byte("检验报告摘要（脱敏示范）\n患者编号: PT-260505-018\n检查项目: 血常规 + 超敏 CRP\n白细胞计数: 8.6 x10^9/L\n中性粒细胞比例: 66.2%\n超敏 CRP: 9.4 mg/L\n状态: 供接诊医生参考，请结合临床判断。\n")
	sum := sha256.Sum256(sampleLab)
	digest := hex.EncodeToString(sum[:])
	blobsDir := filepath.Join(dataDir, "blobs")
	if err := os.MkdirAll(blobsDir, 0o755); err == nil {
		_ = os.WriteFile(filepath.Join(blobsDir, digest), sampleLab, 0o600)
	}
	if _, err := tx.Exec(
		`INSERT INTO attachments(id, file_key, sha256, patient_id, encounter_id, filename, content_type, size_bytes, sensitivity, uploaded_by, uploaded_by_name, created_at)
		 VALUES ('att_018_lab', 'fk_seed018lab9921aa', ?, 'pat_018', 'enc_018', 'PT-260505-018_血常规与CRP摘要.txt', 'text/plain; charset=utf-8', ?, 'clinical', 0, '检验科同步', ?)`,
		digest, len(sampleLab), nowUTC,
	); err != nil {
		return err
	}

	// 9. Seed Audit trail
	_, _ = tx.Exec(
		`INSERT INTO audit_events(id, entity_type, entity_id, action, actor_id, actor_name, actor_role, after_json, reason, request_id, created_at)
		 VALUES
		 ('aud_seed_1', 'appointment', 'apt_018', 'create', 0, '门诊前台', 'frontdesk', '{"appointment_no":"AP-260505-018","patient_code":"PT-260505-018","slot":"10:30-10:50"}', '患者预约内科刘医生门诊', 'seed', ?),
		 ('aud_seed_2', 'encounter', 'enc_020', 'amend', 0, '林舒雅', 'doctor', '{"version_no":2,"status":"amended"}', '补充患者近期偶发夜间小腿抽筋及血钾监测提醒', 'seed', ?)`,
		consultStarted15m, nowUTC,
	)

	return tx.Commit()
}
