package service

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dootask/clinic/internal/model"
	"github.com/google/uuid"
)

func deptTicketPrefix(dept string) string {
	switch dept {
	case "内科":
		return "A"
	case "全科":
		return "B"
	case "儿科":
		return "C"
	case "口腔科":
		return "D"
	case "皮肤科":
		return "E"
	default:
		return "Q"
	}
}

type CheckinInput struct {
	AppointmentID string `json:"appointment_id"`
	TriageLevel   string `json:"triage_level"`
	TriageNote    string `json:"triage_note"`
}

func (s *Service) CreateCheckin(u *model.User, in CheckinInput, reqID string) (*model.Checkin, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	if in.AppointmentID == "" {
		return nil, errBad("appointment_required", "appointment_id is required")
	}
	triage := in.TriageLevel
	if triage != "normal" && triage != "priority" && triage != "urgent" {
		triage = "normal"
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var patientID, providerID, dept, status, apptNo, pCode, pMasked, provName, roomLabel string
	err = tx.QueryRow(
		`SELECT a.patient_id, a.provider_id, a.department, a.status, a.appointment_no,
		 p.patient_code, p.masked_name, pr.name, pr.room_label
		 FROM appointments a
		 JOIN patients p ON p.id = a.patient_id
		 JOIN providers pr ON pr.id = a.provider_id
		 WHERE a.id = ?`, in.AppointmentID,
	).Scan(&patientID, &providerID, &dept, &status, &apptNo, &pCode, &pMasked, &provName, &roomLabel)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("appointment_not_found", "Appointment not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "requested" && status != "confirmed" {
		return nil, errConflict("invalid_checkin_state", "Appointment cannot check in from status: "+status)
	}

	var existing int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM checkins WHERE appointment_id = ?`, in.AppointmentID).Scan(&existing)
	if existing > 0 {
		return nil, errConflict("already_checked_in", "Appointment has already checked in")
	}

	// Generate anonymous sequential short ticket (e.g., A001, A002)
	var seq int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM checkins WHERE department = ?`, dept).Scan(&seq)
	ticket := fmt.Sprintf("%s%03d", deptTicketPrefix(dept), seq+1)

	now := s.NowUTC()
	chk := &model.Checkin{
		ID:                "chk_" + uuid.NewString()[:12],
		AppointmentID:     in.AppointmentID,
		AppointmentNo:     apptNo,
		PatientID:         patientID,
		PatientCode:       pCode,
		PatientMaskedName: pMasked,
		ProviderID:        providerID,
		ProviderName:      provName,
		Department:        dept,
		RoomLabel:         roomLabel,
		QueueTicket:       ticket,
		QueueStatus:       "waiting",
		TriageLevel:       triage,
		TriageNote:        strings.TrimSpace(in.TriageNote),
		CheckedInAt:       now, // Immutable wait-time anchor!
		WaitMinutes:       0,
		Version:           1,
		CreatedAt:         now,
		UpdatedAt:         now,
	}

	_, err = tx.Exec(
		`INSERT INTO checkins(id, appointment_id, patient_id, provider_id, department, room_label, queue_ticket,
		 queue_status, triage_level, triage_note, checked_in_at, pass_count, version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?, ?, ?, 0, 1, ?, ?)`,
		chk.ID, chk.AppointmentID, chk.PatientID, chk.ProviderID, chk.Department, chk.RoomLabel, chk.QueueTicket,
		chk.TriageLevel, chk.TriageNote, chk.CheckedInAt, chk.CreatedAt, chk.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(`UPDATE appointments SET status='checked_in', version=version+1, updated_at=? WHERE id=?`, now, in.AppointmentID)
	if err != nil {
		return nil, err
	}

	s.writeAuditTx(tx, "checkin", chk.ID, "checkin", u, nil, map[string]any{
		"queue_ticket":   chk.QueueTicket,
		"appointment_id": chk.AppointmentID,
		"triage_level":   chk.TriageLevel,
	}, chk.TriageNote, reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return chk, nil
}

func (s *Service) ListQueue(department, status string) ([]model.Checkin, error) {
	q := `SELECT c.id, c.appointment_id, a.appointment_no, c.patient_id, p.patient_code, p.masked_name,
	      c.provider_id, pr.name, c.department, c.room_label, c.queue_ticket, c.queue_status,
	      c.triage_level, c.triage_note, c.checked_in_at, c.first_called_at, c.last_called_at,
	      c.consultation_started_at, c.completed_at, c.pass_count, c.requeue_reason,
	      COALESCE(e.id, ''), c.version, c.created_at, c.updated_at
	      FROM checkins c
	      JOIN appointments a ON a.id = c.appointment_id
	      JOIN patients p ON p.id = c.patient_id
	      JOIN providers pr ON pr.id = c.provider_id
	      LEFT JOIN encounters e ON e.appointment_id = c.appointment_id
	      WHERE 1=1`
	var args []any
	if department != "" && department != "all" {
		q += ` AND c.department = ?`
		args = append(args, department)
	}
	if status != "" && status != "all" {
		q += ` AND c.queue_status = ?`
		args = append(args, status)
	}
	q += ` ORDER BY
		CASE c.queue_status
			WHEN 'called' THEN 1
			WHEN 'in_consultation' THEN 2
			WHEN 'waiting' THEN 3
			WHEN 'passed' THEN 4
			ELSE 5
		END,
		CASE c.triage_level
			WHEN 'urgent' THEN 1
			WHEN 'priority' THEN 2
			ELSE 3
		END,
		c.checked_in_at ASC`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Checkin, 0)
	for rows.Next() {
		var c model.Checkin
		if err := rows.Scan(
			&c.ID, &c.AppointmentID, &c.AppointmentNo, &c.PatientID, &c.PatientCode, &c.PatientMaskedName,
			&c.ProviderID, &c.ProviderName, &c.Department, &c.RoomLabel, &c.QueueTicket, &c.QueueStatus,
			&c.TriageLevel, &c.TriageNote, &c.CheckedInAt, &c.FirstCalledAt, &c.LastCalledAt,
			&c.ConsultationStartedAt, &c.CompletedAt, &c.PassCount, &c.RequeueReason,
			&c.EncounterID, &c.Version, &c.CreatedAt, &c.UpdatedAt,
		); err != nil {
			return nil, err
		}
		endRef := c.ConsultationStartedAt
		if endRef == "" {
			endRef = c.CompletedAt
		}
		c.WaitMinutes = computeWaitMinutes(c.CheckedInAt, endRef)
		list = append(list, c)
	}
	return list, nil
}

type QueueCallInput struct {
	Action      string `json:"action"` // call | recall | pass | triage_adjust | start_consult | complete
	RoomLabel   string `json:"room_label"`
	Reason      string `json:"reason"`
	TriageLevel string `json:"triage_level"`
}

func (s *Service) QueueAction(u *model.User, checkinID string, in QueueCallInput, reqID string) (*model.Checkin, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	action := strings.TrimSpace(in.Action)
	if action == "" {
		action = "call"
	}
	switch action {
	case "call", "recall", "pass", "triage_adjust", "start_consult", "complete":
	default:
		return nil, errBad("invalid_queue_action", "Unsupported queue action")
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var cur model.Checkin
	err = tx.QueryRow(
		`SELECT c.id, c.appointment_id, a.appointment_no, c.patient_id, p.patient_code, p.masked_name,
		 c.provider_id, pr.name, c.department, c.room_label, c.queue_ticket, c.queue_status,
		 c.triage_level, c.triage_note, c.checked_in_at, c.first_called_at, c.last_called_at,
		 c.consultation_started_at, c.completed_at, c.pass_count, c.requeue_reason,
		 c.version, c.created_at, c.updated_at
		 FROM checkins c
		 JOIN appointments a ON a.id = c.appointment_id
		 JOIN patients p ON p.id = c.patient_id
		 JOIN providers pr ON pr.id = c.provider_id
		 WHERE c.id = ?`, checkinID,
	).Scan(
		&cur.ID, &cur.AppointmentID, &cur.AppointmentNo, &cur.PatientID, &cur.PatientCode, &cur.PatientMaskedName,
		&cur.ProviderID, &cur.ProviderName, &cur.Department, &cur.RoomLabel, &cur.QueueTicket, &cur.QueueStatus,
		&cur.TriageLevel, &cur.TriageNote, &cur.CheckedInAt, &cur.FirstCalledAt, &cur.LastCalledAt,
		&cur.ConsultationStartedAt, &cur.CompletedAt, &cur.PassCount, &cur.RequeueReason,
		&cur.Version, &cur.CreatedAt, &cur.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("checkin_not_found", "Queue entry not found")
	}
	if err != nil {
		return nil, err
	}

	beforeStatus := cur.QueueStatus
	now := s.NowUTC()
	room := strings.TrimSpace(in.RoomLabel)
	if room == "" {
		room = cur.RoomLabel
	}
	reason := strings.TrimSpace(in.Reason)

	switch action {
	case "call":
		if cur.QueueStatus != "waiting" && cur.QueueStatus != "passed" && cur.QueueStatus != "called" {
			return nil, errConflict("invalid_queue_transition", "Cannot call ticket in status: "+cur.QueueStatus)
		}
		cur.QueueStatus = "called"
		if cur.FirstCalledAt == "" {
			cur.FirstCalledAt = now
		}
		cur.LastCalledAt = now
		cur.RoomLabel = room
		if reason == "" {
			reason = "诊室正常叫号"
		}
	case "recall":
		// Re-calling a passed ticket strictly preserves original checked_in_at wait anchor!
		if cur.QueueStatus != "passed" && cur.QueueStatus != "waiting" && cur.QueueStatus != "called" {
			return nil, errConflict("invalid_queue_transition", "Cannot recall ticket in status: "+cur.QueueStatus)
		}
		cur.QueueStatus = "called"
		if cur.FirstCalledAt == "" {
			cur.FirstCalledAt = now
		}
		cur.LastCalledAt = now
		cur.RoomLabel = room
		if reason == "" {
			reason = "过号患者返院重新叫号"
		}
		cur.RequeueReason = reason
	case "pass":
		if cur.QueueStatus != "called" && cur.QueueStatus != "waiting" {
			return nil, errConflict("invalid_queue_transition", "Only waiting or called tickets can be marked passed")
		}
		cur.QueueStatus = "passed"
		cur.PassCount++
		if reason == "" {
			reason = "叫号未应答暂过号"
		}
		cur.RequeueReason = reason
	case "triage_adjust":
		if in.TriageLevel != "normal" && in.TriageLevel != "priority" && in.TriageLevel != "urgent" {
			return nil, errBad("invalid_triage_level", "triage_level must be normal, priority, or urgent")
		}
		if reason == "" {
			return nil, errBad("reason_required", "Triage adjustment requires a reason")
		}
		cur.TriageLevel = in.TriageLevel
		cur.TriageNote = reason
	case "start_consult":
		cur.QueueStatus = "in_consultation"
		if cur.FirstCalledAt == "" {
			cur.FirstCalledAt = now
		}
		if cur.ConsultationStartedAt == "" {
			cur.ConsultationStartedAt = now
		}
		cur.RoomLabel = room
		if reason == "" {
			reason = "患者进入诊室开始接诊"
		}
		_, _ = tx.Exec(`UPDATE appointments SET status='in_progress', version=version+1, updated_at=? WHERE id=?`, now, cur.AppointmentID)
	case "complete":
		cur.QueueStatus = "completed"
		cur.CompletedAt = now
		if reason == "" {
			reason = "完成接诊离室"
		}
		_, _ = tx.Exec(`UPDATE appointments SET status='completed', version=version+1, updated_at=? WHERE id=?`, now, cur.AppointmentID)
	}

	cur.Version++
	cur.UpdatedAt = now
	// Notice checked_in_at is NEVER updated!
	_, err = tx.Exec(
		`UPDATE checkins
		 SET room_label=?, queue_status=?, triage_level=?, triage_note=?, first_called_at=?, last_called_at=?,
		     consultation_started_at=?, completed_at=?, pass_count=?, requeue_reason=?, version=?, updated_at=?
		 WHERE id=?`,
		cur.RoomLabel, cur.QueueStatus, cur.TriageLevel, cur.TriageNote, cur.FirstCalledAt, cur.LastCalledAt,
		cur.ConsultationStartedAt, cur.CompletedAt, cur.PassCount, cur.RequeueReason, cur.Version, cur.UpdatedAt, cur.ID,
	)
	if err != nil {
		return nil, err
	}

	waitSecs := computeWaitSeconds(cur.CheckedInAt)
	_, err = tx.Exec(
		`INSERT INTO queue_calls(id, checkin_id, appointment_id, queue_ticket, action, room_label, reason, wait_seconds_at_event, actor_id, actor_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		"qcl_"+uuid.NewString()[:12], cur.ID, cur.AppointmentID, cur.QueueTicket, action,
		cur.RoomLabel, reason, waitSecs, u.ID, u.Nickname, now,
	)
	if err != nil {
		return nil, err
	}

	s.writeAuditTx(tx, "checkin", cur.ID, "queue_"+action, u,
		map[string]any{"queue_status": beforeStatus, "checked_in_at": cur.CheckedInAt},
		map[string]any{"queue_status": cur.QueueStatus, "checked_in_at": cur.CheckedInAt, "pass_count": cur.PassCount},
		reason, reqID,
	)
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	endRef := cur.ConsultationStartedAt
	if endRef == "" {
		endRef = cur.CompletedAt
	}
	cur.WaitMinutes = computeWaitMinutes(cur.CheckedInAt, endRef)
	return &cur, nil
}

func (s *Service) ListQueueCalls(checkinID string) ([]model.QueueCall, error) {
	rows, err := s.db.Query(
		`SELECT id, checkin_id, appointment_id, queue_ticket, action, room_label, reason, wait_seconds_at_event, actor_id, actor_name, created_at
		 FROM queue_calls WHERE checkin_id = ? ORDER BY created_at DESC LIMIT 50`, checkinID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]model.QueueCall, 0)
	for rows.Next() {
		var qc model.QueueCall
		if err := rows.Scan(
			&qc.ID, &qc.CheckinID, &qc.AppointmentID, &qc.QueueTicket, &qc.Action,
			&qc.RoomLabel, &qc.Reason, &qc.WaitSecondsAtCall, &qc.ActorID, &qc.ActorName, &qc.CreatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, qc)
	}
	return list, nil
}

// GetWaitingScreen returns strictly anonymous waiting screen payload:
// ONLY queue_ticket, department, room_label, queue_status, triage_level, wait_minutes.
// NEVER patient full_name, masked_name, patient_code, or diagnosis!
func (s *Service) GetWaitingScreen(department string) (*model.WaitingScreenPayload, error) {
	q := `SELECT queue_ticket, department, room_label, queue_status, triage_level, checked_in_at, last_called_at
	      FROM checkins
	      WHERE queue_status IN ('called','in_consultation','waiting','passed')`
	var args []any
	if department != "" && department != "all" {
		q += ` AND department = ?`
		args = append(args, department)
	}
	q += ` ORDER BY CASE triage_level WHEN 'urgent' THEN 1 WHEN 'priority' THEN 2 ELSE 3 END, checked_in_at ASC`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	payload := &model.WaitingScreenPayload{
		ClinicName:  s.cfg.ClinicName,
		Department:  department,
		Timezone:    s.cfg.Timezone,
		GeneratedAt: s.NowUTC(),
		NowServing:  make([]model.WaitingScreenItem, 0),
		Waiting:     make([]model.WaitingScreenItem, 0),
		Passed:      make([]model.WaitingScreenItem, 0),
	}
	if payload.Department == "" {
		payload.Department = "all"
	}

	for rows.Next() {
		var item model.WaitingScreenItem
		var checkedInAt, lastCalled string
		if err := rows.Scan(
			&item.QueueTicket, &item.Department, &item.RoomLabel, &item.QueueStatus,
			&item.TriageLevel, &checkedInAt, &lastCalled,
		); err != nil {
			return nil, err
		}
		item.WaitMinutes = computeWaitMinutes(checkedInAt, "")
		item.CalledAt = lastCalled
		switch item.QueueStatus {
		case "called", "in_consultation":
			payload.NowServing = append(payload.NowServing, item)
		case "waiting":
			payload.Waiting = append(payload.Waiting, item)
		case "passed":
			payload.Passed = append(payload.Passed, item)
		}
	}
	return payload, nil
}

// ==================== Short-Lived Kiosk Waiting Screen Tokens ====================

func (s *Service) ListKioskTokens(u *model.User) ([]model.KioskToken, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational permission required")
	}
	rows, err := s.db.Query(
		`SELECT id, name, department, token_preview, raw_token, expires_at, revoked_at, created_by, created_by_name, created_at
		 FROM kiosk_tokens ORDER BY created_at DESC LIMIT 50`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]model.KioskToken, 0)
	for rows.Next() {
		var kt model.KioskToken
		if err := rows.Scan(&kt.ID, &kt.Name, &kt.Department, &kt.TokenPreview, &kt.RawToken, &kt.ExpiresAt, &kt.RevokedAt, &kt.CreatedBy, &kt.CreatedName, &kt.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, kt)
	}
	return list, nil
}

func (s *Service) CreateKioskToken(u *model.User, name, department string, ttlHours int, reqID string) (*model.KioskToken, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational permission required")
	}
	name = strings.TrimSpace(name)
	if name == "" {
		name = "候诊大厅自助屏"
	}
	if department == "" {
		department = "all"
	}
	if ttlHours <= 0 || ttlHours > 72 {
		ttlHours = 12 // short-lived QR authorization by default
	}
	raw := "ksk_" + RandomHex(16)
	now := s.NowUTC()
	exp := time.Now().UTC().Add(time.Duration(ttlHours) * time.Hour).Format(time.RFC3339)
	kt := &model.KioskToken{
		ID:           "ktk_" + uuid.NewString()[:12],
		Name:         name,
		Department:   department,
		TokenPreview: raw[:10] + "..." + raw[len(raw)-4:],
		RawToken:     raw,
		ExpiresAt:    exp,
		CreatedBy:    u.ID,
		CreatedName:  u.Nickname,
		CreatedAt:    now,
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(
		`INSERT INTO kiosk_tokens(id, name, department, token_hash, token_preview, raw_token, expires_at, created_by, created_by_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		kt.ID, kt.Name, kt.Department, HashString(raw), kt.TokenPreview, kt.RawToken, kt.ExpiresAt, kt.CreatedBy, kt.CreatedName, kt.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	s.writeAuditTx(tx, "kiosk_token", kt.ID, "create", u, nil, map[string]any{"department": kt.Department, "expires_at": kt.ExpiresAt}, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return kt, nil
}

func (s *Service) RevokeKioskToken(u *model.User, id, reqID string) error {
	if !u.Permissions.OperationalWrite {
		return errForbidden("forbidden", "Operational permission required")
	}
	now := s.NowUTC()
	res, err := s.db.Exec(`UPDATE kiosk_tokens SET revoked_at=? WHERE id=? AND revoked_at=''`, now, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return errNotFound("kiosk_token_not_found", "Active kiosk token not found")
	}
	s.WriteAudit("kiosk_token", id, "revoke", u, nil, map[string]any{"revoked_at": now}, "", reqID)
	return nil
}

func (s *Service) GetPublicWaitingScreen(rawToken string) (*model.WaitingScreenPayload, error) {
	if strings.TrimSpace(rawToken) == "" {
		return nil, errForbidden("invalid_token", "Valid waiting screen token is required")
	}
	var dept, expiresAt, revokedAt string
	err := s.db.QueryRow(
		`SELECT department, expires_at, revoked_at FROM kiosk_tokens WHERE token_hash = ?`,
		HashString(strings.TrimSpace(rawToken)),
	).Scan(&dept, &expiresAt, &revokedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("kiosk_token_not_found", "Waiting screen link is invalid or disabled")
	}
	if err != nil {
		return nil, err
	}
	if revokedAt != "" {
		return nil, errForbidden("kiosk_token_revoked", "Waiting screen link has been revoked")
	}
	if exp, err := time.Parse(time.RFC3339, expiresAt); err == nil && time.Now().UTC().After(exp) {
		return nil, errForbidden("kiosk_token_expired", "Waiting screen link has expired")
	}
	return s.GetWaitingScreen(dept)
}
