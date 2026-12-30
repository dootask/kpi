package service

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/clinic/internal/model"
	"github.com/google/uuid"
)

// ==================== Encounters, Clinical Notes & Vitals ====================

type CreateEncounterInput struct {
	AppointmentID  string `json:"appointment_id"`
	ChiefComplaint string `json:"chief_complaint"`
}

func (s *Service) CreateEncounter(u *model.User, in CreateEncounterInput, reqID string) (*model.Encounter, error) {
	if !u.Permissions.ClinicalWrite {
		return nil, errForbidden("clinical_write_required", "Clinical write permission required to open an encounter")
	}
	if in.AppointmentID == "" {
		return nil, errBad("appointment_required", "appointment_id is required")
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var patientID, providerID, dept, status, billingRef, billingExt string
	err = tx.QueryRow(
		`SELECT patient_id, provider_id, department, status, billing_status_ref, billing_external_ref
		 FROM appointments WHERE id = ?`, in.AppointmentID,
	).Scan(&patientID, &providerID, &dept, &status, &billingRef, &billingExt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("appointment_not_found", "Appointment not found")
	}
	if err != nil {
		return nil, err
	}
	if status == "cancelled" || status == "no_show" || status == "rescheduled" {
		return nil, errConflict("invalid_appointment_status", "Cannot create encounter for "+status+" appointment")
	}

	var existingID string
	if err := tx.QueryRow(`SELECT id FROM encounters WHERE appointment_id = ?`, in.AppointmentID).Scan(&existingID); err == nil {
		_ = tx.Rollback()
		return s.GetEncounter(u, existingID)
	}

	var checkinID string
	_ = tx.QueryRow(`SELECT id FROM checkins WHERE appointment_id = ?`, in.AppointmentID).Scan(&checkinID)

	now := s.NowUTC()
	encID := "enc_" + uuid.NewString()[:12]
	encNo := fmt.Sprintf("ENC-%s-%s", time.Now().In(s.loc).Format("060102"), strings.ToUpper(RandomHex(2)))

	_, err = tx.Exec(
		`INSERT INTO encounters(id, encounter_no, appointment_id, checkin_id, patient_id, provider_id, department,
		 status, billing_status_ref, billing_external_ref, current_version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, 1, ?, ?)`,
		encID, encNo, in.AppointmentID, checkinID, patientID, providerID, dept, billingRef, billingExt, now, now,
	)
	if err != nil {
		return nil, err
	}

	noteID := "cnt_" + uuid.NewString()[:12]
	_, err = tx.Exec(
		`INSERT INTO clinical_notes(id, encounter_id, version_no, note_type, chief_complaint, is_signed, author_id, author_name, created_at, updated_at)
		 VALUES (?, ?, 1, 'initial_draft', ?, 0, ?, ?, ?, ?)`,
		noteID, encID, strings.TrimSpace(in.ChiefComplaint), u.ID, u.Nickname, now, now,
	)
	if err != nil {
		return nil, err
	}

	_, _ = tx.Exec(`UPDATE appointments SET status='in_progress', version=version+1, updated_at=? WHERE id=? AND status IN ('requested','confirmed','checked_in')`, now, in.AppointmentID)
	if checkinID != "" {
		_, _ = tx.Exec(`UPDATE checkins SET queue_status='in_consultation', consultation_started_at=CASE WHEN consultation_started_at='' THEN ? ELSE consultation_started_at END, updated_at=? WHERE id=?`, now, now, checkinID)
	}

	s.writeAuditTx(tx, "encounter", encID, "create", u, nil, map[string]any{
		"encounter_no":   encNo,
		"appointment_id": in.AppointmentID,
		"status":         "draft",
	}, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetEncounter(u, encID)
}

func (s *Service) ListEncounters(u *model.User, department, providerID, status, patientQuery string) ([]model.Encounter, error) {
	q := `SELECT e.id, e.encounter_no, e.appointment_id, a.appointment_no, e.checkin_id, COALESCE(c.queue_ticket, ''),
	      e.patient_id, p.patient_code, p.full_name, p.masked_name,
	      e.provider_id, pr.name, e.department, e.status,
	      e.billing_status_ref, e.billing_external_ref,
	      e.signed_by, e.signed_by_name, e.signed_at, e.current_version, e.created_at, e.updated_at
	      FROM encounters e
	      JOIN appointments a ON a.id = e.appointment_id
	      JOIN patients p ON p.id = e.patient_id
	      JOIN providers pr ON pr.id = e.provider_id
	      LEFT JOIN checkins c ON c.id = e.checkin_id
	      WHERE 1=1`
	var args []any
	if department != "" && department != "all" {
		q += ` AND e.department = ?`
		args = append(args, department)
	}
	if providerID != "" && providerID != "all" {
		q += ` AND e.provider_id = ?`
		args = append(args, providerID)
	}
	if status != "" && status != "all" {
		q += ` AND e.status = ?`
		args = append(args, status)
	}
	if pq := strings.TrimSpace(patientQuery); pq != "" {
		like := "%" + strings.ToUpper(pq) + "%"
		q += ` AND (UPPER(a.appointment_no) LIKE ? OR UPPER(p.patient_code) LIKE ? OR p.phone_last4 = ? OR UPPER(e.encounter_no) LIKE ?)`
		args = append(args, like, like, pq, like)
	}
	q += ` ORDER BY e.updated_at DESC LIMIT 200`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Encounter, 0)
	for rows.Next() {
		var e model.Encounter
		if err := rows.Scan(
			&e.ID, &e.EncounterNo, &e.AppointmentID, &e.AppointmentNo, &e.CheckinID, &e.QueueTicket,
			&e.PatientID, &e.PatientCode, &e.PatientName, &e.PatientMaskedName,
			&e.ProviderID, &e.ProviderName, &e.Department, &e.Status,
			&e.BillingStatusRef, &e.BillingExternalRef,
			&e.SignedBy, &e.SignedByName, &e.SignedAt, &e.CurrentVersion, &e.CreatedAt, &e.UpdatedAt,
		); err != nil {
			rows.Close()
			return nil, err
		}
		if !u.Permissions.ClinicalRead {
			// Operational-only projection: strictly omit clinical fields and full name
			e.ClinicalRestricted = true
			e.PatientName = ""
			e.LatestNote = nil
			e.Notes = nil
			e.Vitals = nil
			e.Attachments = nil
		}
		list = append(list, e)
	}
	rows.Close()

	if u.Permissions.ClinicalRead {
		for i := range list {
			if note, err := s.getLatestNote(list[i].ID); err == nil && note != nil {
				list[i].LatestNote = note
			}
		}
	}
	return list, nil
}

func (s *Service) getLatestNote(encounterID string) (*model.ClinicalNote, error) {
	var n model.ClinicalNote
	var signed int
	err := s.db.QueryRow(
		`SELECT id, encounter_id, version_no, note_type, parent_version_id, amendment_reason,
		 chief_complaint, history_present_illness, physical_exam, diagnosis, procedure_disposition,
		 followup_advice, followup_days, is_signed, author_id, author_name, created_at, updated_at
		 FROM clinical_notes WHERE encounter_id = ? ORDER BY version_no DESC LIMIT 1`, encounterID,
	).Scan(
		&n.ID, &n.EncounterID, &n.VersionNo, &n.NoteType, &n.ParentVersionID, &n.AmendmentReason,
		&n.ChiefComplaint, &n.HistoryPresentIllness, &n.PhysicalExam, &n.Diagnosis, &n.ProcedureDisposition,
		&n.FollowupAdvice, &n.FollowupDays, &signed, &n.AuthorID, &n.AuthorName, &n.CreatedAt, &n.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	n.IsSigned = signed == 1
	return &n, nil
}

func (s *Service) GetEncounter(u *model.User, id string) (*model.Encounter, error) {
	var e model.Encounter
	err := s.db.QueryRow(
		`SELECT e.id, e.encounter_no, e.appointment_id, a.appointment_no, e.checkin_id, COALESCE(c.queue_ticket, ''),
		 e.patient_id, p.patient_code, p.full_name, p.masked_name,
		 e.provider_id, pr.name, e.department, e.status,
		 e.billing_status_ref, e.billing_external_ref,
		 e.signed_by, e.signed_by_name, e.signed_at, e.current_version, e.created_at, e.updated_at
		 FROM encounters e
		 JOIN appointments a ON a.id = e.appointment_id
		 JOIN patients p ON p.id = e.patient_id
		 JOIN providers pr ON pr.id = e.provider_id
		 LEFT JOIN checkins c ON c.id = e.checkin_id
		 WHERE e.id = ?`, id,
	).Scan(
		&e.ID, &e.EncounterNo, &e.AppointmentID, &e.AppointmentNo, &e.CheckinID, &e.QueueTicket,
		&e.PatientID, &e.PatientCode, &e.PatientName, &e.PatientMaskedName,
		&e.ProviderID, &e.ProviderName, &e.Department, &e.Status,
		&e.BillingStatusRef, &e.BillingExternalRef,
		&e.SignedBy, &e.SignedByName, &e.SignedAt, &e.CurrentVersion, &e.CreatedAt, &e.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("encounter_not_found", "Encounter not found")
	}
	if err != nil {
		return nil, err
	}

	// Strictly enforce clinical content isolation!
	if !u.Permissions.ClinicalRead {
		e.ClinicalRestricted = true
		e.PatientName = ""
		return &e, nil
	}

	// Notes (all immutable versions)
	noteRows, err := s.db.Query(
		`SELECT id, encounter_id, version_no, note_type, parent_version_id, amendment_reason,
		 chief_complaint, history_present_illness, physical_exam, diagnosis, procedure_disposition,
		 followup_advice, followup_days, is_signed, author_id, author_name, created_at, updated_at
		 FROM clinical_notes WHERE encounter_id = ? ORDER BY version_no DESC`, id,
	)
	if err == nil {
		notes := make([]model.ClinicalNote, 0)
		for noteRows.Next() {
			var n model.ClinicalNote
			var signed int
			if err := noteRows.Scan(
				&n.ID, &n.EncounterID, &n.VersionNo, &n.NoteType, &n.ParentVersionID, &n.AmendmentReason,
				&n.ChiefComplaint, &n.HistoryPresentIllness, &n.PhysicalExam, &n.Diagnosis, &n.ProcedureDisposition,
				&n.FollowupAdvice, &n.FollowupDays, &signed, &n.AuthorID, &n.AuthorName, &n.CreatedAt, &n.UpdatedAt,
			); err == nil {
				n.IsSigned = signed == 1
				notes = append(notes, n)
			}
		}
		noteRows.Close()
		e.Notes = notes
		if len(notes) > 0 {
			n0 := notes[0]
			e.LatestNote = &n0
		}
	}

	// Vitals
	vitalRows, err := s.db.Query(
		`SELECT id, encounter_id, patient_id, temperature_c, systolic_bp, diastolic_bp, heart_rate,
		 respiratory_rate, spo2, weight_kg, height_cm, recorded_by, recorded_by_name, recorded_at
		 FROM vitals WHERE encounter_id = ? ORDER BY recorded_at DESC`, id,
	)
	if err == nil {
		vitals := make([]model.Vital, 0)
		for vitalRows.Next() {
			var v model.Vital
			var temp, wt, ht sql.NullFloat64
			var sbp, dbp, hr, rr, spo2 sql.NullInt64
			if err := vitalRows.Scan(
				&v.ID, &v.EncounterID, &v.PatientID, &temp, &sbp, &dbp, &hr, &rr, &spo2, &wt, &ht,
				&v.RecordedBy, &v.RecordedByName, &v.RecordedAt,
			); err == nil {
				if temp.Valid {
					val := temp.Float64
					v.TemperatureC = &val
				}
				if sbp.Valid {
					val := int(sbp.Int64)
					v.SystolicBP = &val
				}
				if dbp.Valid {
					val := int(dbp.Int64)
					v.DiastolicBP = &val
				}
				if hr.Valid {
					val := int(hr.Int64)
					v.HeartRate = &val
				}
				if rr.Valid {
					val := int(rr.Int64)
					v.RespiratoryRate = &val
				}
				if spo2.Valid {
					val := int(spo2.Int64)
					v.SpO2 = &val
				}
				if wt.Valid {
					val := wt.Float64
					v.WeightKg = &val
				}
				if ht.Valid {
					val := ht.Float64
					v.HeightCm = &val
				}
				vitals = append(vitals, v)
			}
		}
		vitalRows.Close()
		e.Vitals = vitals
	}

	// Followups & attachments
	if fups, err := s.ListFollowups("", "", id); err == nil {
		e.Followups = fups
	}
	if atts, err := s.ListAttachments(u, e.PatientID, id); err == nil {
		e.Attachments = atts
	}
	return &e, nil
}

type SaveNoteInput struct {
	ChiefComplaint        string     `json:"chief_complaint"`
	HistoryPresentIllness string     `json:"history_present_illness"`
	PhysicalExam          string     `json:"physical_exam"`
	Diagnosis             string     `json:"diagnosis"`
	ProcedureDisposition  string     `json:"procedure_disposition"`
	FollowupAdvice        string     `json:"followup_advice"`
	FollowupDays          int        `json:"followup_days"`
	Vitals                *VitalInput `json:"vitals,omitempty"`
}

type VitalInput struct {
	TemperatureC    *float64 `json:"temperature_c"`
	SystolicBP      *int     `json:"systolic_bp"`
	DiastolicBP     *int     `json:"diastolic_bp"`
	HeartRate       *int     `json:"heart_rate"`
	RespiratoryRate *int     `json:"respiratory_rate"`
	SpO2            *int     `json:"spo2"`
	WeightKg        *float64 `json:"weight_kg"`
	HeightCm        *float64 `json:"height_cm"`
}

func (s *Service) SaveEncounterNote(u *model.User, encounterID string, in SaveNoteInput, reqID string) (*model.Encounter, error) {
	if !u.Permissions.ClinicalWrite {
		return nil, errForbidden("clinical_write_required", "Clinical write permission required")
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var status, patientID string
	var curVer int
	err = tx.QueryRow(`SELECT status, patient_id, current_version FROM encounters WHERE id = ?`, encounterID).
		Scan(&status, &patientID, &curVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("encounter_not_found", "Encounter not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "draft" {
		return nil, errConflict("signed_immutable", "Signed encounter notes cannot be overwritten; submit an amendment instead")
	}

	now := s.NowUTC()
	var draftNoteID string
	err = tx.QueryRow(`SELECT id FROM clinical_notes WHERE encounter_id = ? AND is_signed = 0 ORDER BY version_no DESC LIMIT 1`, encounterID).
		Scan(&draftNoteID)
	if errors.Is(err, sql.ErrNoRows) {
		draftNoteID = "cnt_" + uuid.NewString()[:12]
		_, err = tx.Exec(
			`INSERT INTO clinical_notes(id, encounter_id, version_no, note_type, chief_complaint, history_present_illness,
			 physical_exam, diagnosis, procedure_disposition, followup_advice, followup_days, is_signed, author_id, author_name, created_at, updated_at)
			 VALUES (?, ?, ?, 'initial_draft', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
			draftNoteID, encounterID, curVer, strings.TrimSpace(in.ChiefComplaint), strings.TrimSpace(in.HistoryPresentIllness),
			strings.TrimSpace(in.PhysicalExam), strings.TrimSpace(in.Diagnosis), strings.TrimSpace(in.ProcedureDisposition),
			strings.TrimSpace(in.FollowupAdvice), max(0, in.FollowupDays), u.ID, u.Nickname, now, now,
		)
	} else if err == nil {
		_, err = tx.Exec(
			`UPDATE clinical_notes
			 SET chief_complaint=?, history_present_illness=?, physical_exam=?, diagnosis=?, procedure_disposition=?,
			     followup_advice=?, followup_days=?, author_id=?, author_name=?, updated_at=?
			 WHERE id=? AND is_signed = 0`,
			strings.TrimSpace(in.ChiefComplaint), strings.TrimSpace(in.HistoryPresentIllness),
			strings.TrimSpace(in.PhysicalExam), strings.TrimSpace(in.Diagnosis), strings.TrimSpace(in.ProcedureDisposition),
			strings.TrimSpace(in.FollowupAdvice), max(0, in.FollowupDays), u.ID, u.Nickname, now, draftNoteID,
		)
	}
	if err != nil {
		return nil, err
	}

	if in.Vitals != nil && hasAnyVital(in.Vitals) {
		if err := insertVitalTx(tx, encounterID, patientID, in.Vitals, u, now); err != nil {
			return nil, err
		}
	}

	_, err = tx.Exec(`UPDATE encounters SET updated_at=? WHERE id=?`, now, encounterID)
	if err != nil {
		return nil, err
	}

	s.writeAuditTx(tx, "encounter", encounterID, "save_draft_note", u, nil, map[string]any{
		"note_id":    draftNoteID,
		"version_no": curVer,
	}, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetEncounter(u, encounterID)
}

func hasAnyVital(v *VitalInput) bool {
	return v.TemperatureC != nil || v.SystolicBP != nil || v.DiastolicBP != nil ||
		v.HeartRate != nil || v.RespiratoryRate != nil || v.SpO2 != nil || v.WeightKg != nil || v.HeightCm != nil
}

func insertVitalTx(tx *sql.Tx, encounterID, patientID string, v *VitalInput, u *model.User, now string) error {
	_, err := tx.Exec(
		`INSERT INTO vitals(id, encounter_id, patient_id, temperature_c, systolic_bp, diastolic_bp, heart_rate,
		 respiratory_rate, spo2, weight_kg, height_cm, recorded_by, recorded_by_name, recorded_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		"vit_"+uuid.NewString()[:12], encounterID, patientID,
		v.TemperatureC, v.SystolicBP, v.DiastolicBP, v.HeartRate,
		v.RespiratoryRate, v.SpO2, v.WeightKg, v.HeightCm, u.ID, u.Nickname, now,
	)
	return err
}

func (s *Service) RecordVitals(u *model.User, encounterID string, v VitalInput, reqID string) (*model.Encounter, error) {
	if !u.Permissions.ClinicalWrite {
		return nil, errForbidden("clinical_write_required", "Clinical write permission required")
	}
	if !hasAnyVital(&v) {
		return nil, errBad("empty_vitals", "At least one vital sign measurement is required")
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var patientID string
	err = tx.QueryRow(`SELECT patient_id FROM encounters WHERE id = ?`, encounterID).Scan(&patientID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("encounter_not_found", "Encounter not found")
	}
	if err != nil {
		return nil, err
	}
	now := s.NowUTC()
	if err := insertVitalTx(tx, encounterID, patientID, &v, u, now); err != nil {
		return nil, err
	}
	s.writeAuditTx(tx, "encounter", encounterID, "record_vitals", u, nil, v, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetEncounter(u, encounterID)
}

func (s *Service) SignEncounter(u *model.User, encounterID, reqID string) (*model.Encounter, error) {
	if !u.Permissions.ClinicalSign {
		return nil, errForbidden("clinical_sign_required", "Doctor/admin signing privilege required")
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var status, apptID, checkinID string
	err = tx.QueryRow(`SELECT status, appointment_id, checkin_id FROM encounters WHERE id = ?`, encounterID).
		Scan(&status, &apptID, &checkinID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("encounter_not_found", "Encounter not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "draft" {
		return nil, errConflict("already_signed", "Encounter is already signed (status: "+status+")")
	}

	var noteID, chief, diag string
	err = tx.QueryRow(
		`SELECT id, chief_complaint, diagnosis FROM clinical_notes WHERE encounter_id = ? ORDER BY version_no DESC LIMIT 1`,
		encounterID,
	).Scan(&noteID, &chief, &diag)
	if err != nil {
		return nil, errBad("missing_note", "Clinical note is required before signing")
	}
	if strings.TrimSpace(chief) == "" || strings.TrimSpace(diag) == "" {
		return nil, errBad("incomplete_note", "Chief complaint and diagnosis are required before signing")
	}

	now := s.NowUTC()
	_, err = tx.Exec(
		`UPDATE clinical_notes SET is_signed=1, note_type='signed_snapshot', updated_at=? WHERE id=?`,
		now, noteID,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`UPDATE encounters SET status='signed', signed_by=?, signed_by_name=?, signed_at=?, updated_at=? WHERE id=?`,
		u.ID, u.Nickname, now, now, encounterID,
	)
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(`UPDATE appointments SET status='completed', version=version+1, updated_at=? WHERE id=? AND status IN ('checked_in','in_progress','confirmed')`, now, apptID)
	if checkinID != "" {
		_, _ = tx.Exec(`UPDATE checkins SET queue_status='completed', completed_at=CASE WHEN completed_at='' THEN ? ELSE completed_at END, updated_at=? WHERE id=?`, now, now, checkinID)
	}

	s.writeAuditTx(tx, "encounter", encounterID, "sign", u,
		map[string]any{"status": "draft"},
		map[string]any{"status": "signed", "signed_note_id": noteID}, "", reqID,
	)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetEncounter(u, encounterID)
}

type AmendNoteInput struct {
	AmendmentReason       string `json:"amendment_reason"`
	ChiefComplaint        string `json:"chief_complaint"`
	HistoryPresentIllness string `json:"history_present_illness"`
	PhysicalExam          string `json:"physical_exam"`
	Diagnosis             string `json:"diagnosis"`
	ProcedureDisposition  string `json:"procedure_disposition"`
	FollowupAdvice        string `json:"followup_advice"`
	FollowupDays          int    `json:"followup_days"`
}

func (s *Service) AmendEncounter(u *model.User, encounterID string, in AmendNoteInput, reqID string) (*model.Encounter, error) {
	if !u.Permissions.ClinicalSign {
		return nil, errForbidden("clinical_sign_required", "Doctor/admin signing privilege required to amend signed record")
	}
	reason := strings.TrimSpace(in.AmendmentReason)
	if reason == "" {
		return nil, errBad("amendment_reason_required", "Amendment reason is required")
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var status string
	var curVer int
	err = tx.QueryRow(`SELECT status, current_version FROM encounters WHERE id = ?`, encounterID).Scan(&status, &curVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("encounter_not_found", "Encounter not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "signed" && status != "amended" {
		return nil, errConflict("not_signed_yet", "Only signed encounters can be amended; edit draft directly")
	}

	var parentNote model.ClinicalNote
	var signed int
	err = tx.QueryRow(
		`SELECT id, chief_complaint, history_present_illness, physical_exam, diagnosis, procedure_disposition, followup_advice, followup_days, is_signed
		 FROM clinical_notes WHERE encounter_id = ? ORDER BY version_no DESC LIMIT 1`, encounterID,
	).Scan(
		&parentNote.ID, &parentNote.ChiefComplaint, &parentNote.HistoryPresentIllness, &parentNote.PhysicalExam,
		&parentNote.Diagnosis, &parentNote.ProcedureDisposition, &parentNote.FollowupAdvice, &parentNote.FollowupDays, &signed,
	)
	if err != nil {
		return nil, err
	}

	// Preserve existing values for any field omitted
	chief := strings.TrimSpace(in.ChiefComplaint)
	if chief == "" {
		chief = parentNote.ChiefComplaint
	}
	hpi := strings.TrimSpace(in.HistoryPresentIllness)
	if hpi == "" {
		hpi = parentNote.HistoryPresentIllness
	}
	exam := strings.TrimSpace(in.PhysicalExam)
	if exam == "" {
		exam = parentNote.PhysicalExam
	}
	diag := strings.TrimSpace(in.Diagnosis)
	if diag == "" {
		diag = parentNote.Diagnosis
	}
	proc := strings.TrimSpace(in.ProcedureDisposition)
	if proc == "" {
		proc = parentNote.ProcedureDisposition
	}
	fAdvice := strings.TrimSpace(in.FollowupAdvice)
	if fAdvice == "" {
		fAdvice = parentNote.FollowupAdvice
	}
	fDays := in.FollowupDays
	if fDays <= 0 {
		fDays = parentNote.FollowupDays
	}

	newVer := curVer + 1
	now := s.NowUTC()
	newNoteID := "cnt_" + uuid.NewString()[:12]
	_, err = tx.Exec(
		`INSERT INTO clinical_notes(id, encounter_id, version_no, note_type, parent_version_id, amendment_reason,
		 chief_complaint, history_present_illness, physical_exam, diagnosis, procedure_disposition,
		 followup_advice, followup_days, is_signed, author_id, author_name, created_at, updated_at)
		 VALUES (?, ?, ?, 'amendment', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
		newNoteID, encounterID, newVer, parentNote.ID, reason,
		chief, hpi, exam, diag, proc, fAdvice, fDays, u.ID, u.Nickname, now, now,
	)
	if err != nil {
		return nil, err
	}

	_, err = tx.Exec(
		`UPDATE encounters SET status='amended', current_version=?, updated_at=? WHERE id=?`,
		newVer, now, encounterID,
	)
	if err != nil {
		return nil, err
	}

	s.writeAuditTx(tx, "encounter", encounterID, "amend", u,
		map[string]any{"version_no": curVer, "parent_note_id": parentNote.ID},
		map[string]any{"version_no": newVer, "new_note_id": newNoteID, "status": "amended"},
		reason, reqID,
	)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetEncounter(u, encounterID)
}

// ==================== Follow-ups & Outbox ====================

type FollowupInput struct {
	EncounterID  string `json:"encounter_id"`
	PatientID    string `json:"patient_id"`
	ProviderID   string `json:"provider_id"`
	DueDate      string `json:"due_date"`
	Channel      string `json:"channel"` // app_message | sms | phone | wechat
	ReminderNote string `json:"reminder_note"`
}

func (s *Service) CreateFollowup(u *model.User, in FollowupInput, reqID string) (*model.Followup, error) {
	if !u.Permissions.OperationalWrite && !u.Permissions.ClinicalWrite {
		return nil, errForbidden("forbidden", "Permission required to schedule follow-up")
	}
	if !validDateYMD(in.DueDate) {
		return nil, errBad("invalid_due_date", "Valid due_date (YYYY-MM-DD) is required")
	}
	channel := in.Channel
	switch channel {
	case "app_message", "sms", "phone", "wechat":
	default:
		channel = "app_message"
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	patientID := in.PatientID
	providerID := in.ProviderID
	if in.EncounterID != "" && (patientID == "" || providerID == "") {
		_ = tx.QueryRow(`SELECT patient_id, provider_id FROM encounters WHERE id = ?`, in.EncounterID).Scan(&patientID, &providerID)
	}
	if patientID == "" || providerID == "" {
		return nil, errBad("invalid_followup", "patient_id and provider_id (or valid encounter_id) are required")
	}

	var pCode, pMasked string
	if err := tx.QueryRow(`SELECT patient_code, masked_name FROM patients WHERE id = ?`, patientID).Scan(&pCode, &pMasked); err != nil {
		return nil, errNotFound("patient_not_found", "Patient not found")
	}
	var provName, dept string
	if err := tx.QueryRow(`SELECT name, department FROM providers WHERE id = ?`, providerID).Scan(&provName, &dept); err != nil {
		return nil, errNotFound("provider_not_found", "Provider not found")
	}

	// Check followup reminder consent
	var revoked int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM consents WHERE patient_id = ? AND consent_type = 'followup_reminder' AND status = 'revoked'`, patientID).Scan(&revoked)
	if revoked > 0 {
		return nil, errConsent("followup_consent_revoked", "Patient has revoked follow-up reminder consent")
	}

	now := s.NowUTC()
	fID := "fup_" + uuid.NewString()[:12]
	outboxID := "obx_" + uuid.NewString()[:12]
	dedupKey := fmt.Sprintf("followup:%s:%s:%s", patientID, in.DueDate, channel)

	payloadBytes, _ := json.Marshal(map[string]any{
		"followup_id":  fID,
		"patient_code": pCode,
		"masked_name":  pMasked,
		"provider":     provName,
		"department":   dept,
		"due_date":     in.DueDate,
		"channel":      channel,
		"clinic_name":  s.cfg.ClinicName,
	})

	// Idempotent outbox write (IGNORE if dedup_key exists)
	_, _ = tx.Exec(
		`INSERT OR IGNORE INTO outbox_events(id, event_type, dedup_key, channel, recipient_key, payload_json, status, attempts, created_at, updated_at)
		 VALUES (?, 'followup_reminder', ?, ?, ?, ?, 'sent', 1, ?, ?)`,
		outboxID, dedupKey, channel, pCode, string(payloadBytes), now, now,
	)

	_, err = tx.Exec(
		`INSERT INTO followups(id, encounter_id, patient_id, provider_id, due_date, channel, status, reminder_note, outbox_event_id, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?)`,
		fID, in.EncounterID, patientID, providerID, in.DueDate, channel, strings.TrimSpace(in.ReminderNote), outboxID, u.ID, now, now,
	)
	if err != nil {
		return nil, err
	}

	fup := &model.Followup{
		ID:                fID,
		EncounterID:       in.EncounterID,
		PatientID:         patientID,
		PatientCode:       pCode,
		PatientMaskedName: pMasked,
		ProviderID:        providerID,
		ProviderName:      provName,
		Department:        dept,
		DueDate:           in.DueDate,
		Channel:           channel,
		Status:            "scheduled",
		ReminderNote:      strings.TrimSpace(in.ReminderNote),
		OutboxEventID:     outboxID,
		OutboxStatus:      "sent",
		CreatedBy:         u.ID,
		CreatedAt:         now,
		UpdatedAt:         now,
	}
	s.writeAuditTx(tx, "followup", fID, "create", u, nil, fup, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return fup, nil
}

func (s *Service) ListFollowups(status, channel, encounterID string) ([]model.Followup, error) {
	q := `SELECT f.id, f.encounter_id, COALESCE(e.encounter_no, ''), f.patient_id, p.patient_code, p.masked_name,
	      f.provider_id, pr.name, pr.department, f.due_date, f.channel, f.status, f.reminder_note,
	      f.outbox_event_id, COALESCE(o.status, ''), f.created_by, f.created_at, f.updated_at
	      FROM followups f
	      JOIN patients p ON p.id = f.patient_id
	      JOIN providers pr ON pr.id = f.provider_id
	      LEFT JOIN encounters e ON e.id = f.encounter_id
	      LEFT JOIN outbox_events o ON o.id = f.outbox_event_id
	      WHERE 1=1`
	var args []any
	if status != "" && status != "all" {
		q += ` AND f.status = ?`
		args = append(args, status)
	}
	if channel != "" && channel != "all" {
		q += ` AND f.channel = ?`
		args = append(args, channel)
	}
	if encounterID != "" {
		q += ` AND f.encounter_id = ?`
		args = append(args, encounterID)
	}
	q += ` ORDER BY f.due_date ASC, f.created_at DESC LIMIT 200`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Followup, 0)
	for rows.Next() {
		var f model.Followup
		if err := rows.Scan(
			&f.ID, &f.EncounterID, &f.EncounterNo, &f.PatientID, &f.PatientCode, &f.PatientMaskedName,
			&f.ProviderID, &f.ProviderName, &f.Department, &f.DueDate, &f.Channel, &f.Status, &f.ReminderNote,
			&f.OutboxEventID, &f.OutboxStatus, &f.CreatedBy, &f.CreatedAt, &f.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, f)
	}
	return list, nil
}

func (s *Service) UpdateFollowupStatus(u *model.User, id, nextStatus, reqID string) error {
	if !u.Permissions.OperationalWrite && !u.Permissions.ClinicalWrite {
		return errForbidden("forbidden", "Permission required")
	}
	if nextStatus != "completed" && nextStatus != "cancelled" && nextStatus != "sent" {
		return errBad("invalid_status", "Invalid follow-up status")
	}
	now := s.NowUTC()
	res, err := s.db.Exec(`UPDATE followups SET status=?, updated_at=? WHERE id=?`, nextStatus, now, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound("followup_not_found", "Follow-up not found")
	}
	s.WriteAudit("followup", id, "status_"+nextStatus, u, nil, map[string]any{"status": nextStatus}, "", reqID)
	return nil
}

func (s *Service) ListOutbox(status string) ([]model.OutboxEvent, error) {
	q := `SELECT id, event_type, dedup_key, channel, recipient_key, payload_json, status, attempts, last_error, created_at, updated_at
	      FROM outbox_events WHERE 1=1`
	var args []any
	if status != "" && status != "all" {
		q += ` AND status = ?`
		args = append(args, status)
	}
	q += ` ORDER BY updated_at DESC LIMIT 100`
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]model.OutboxEvent, 0)
	for rows.Next() {
		var o model.OutboxEvent
		if err := rows.Scan(&o.ID, &o.EventType, &o.DedupKey, &o.Channel, &o.RecipientKey, &o.PayloadJSON, &o.Status, &o.Attempts, &o.LastError, &o.CreatedAt, &o.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, o)
	}
	return list, nil
}

func (s *Service) RetryOutbox(u *model.User, id, reqID string) (*model.OutboxEvent, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational permission required")
	}
	now := s.NowUTC()
	res, err := s.db.Exec(
		`UPDATE outbox_events SET status='sent', attempts=attempts+1, last_error='', updated_at=? WHERE id=?`,
		now, id,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errNotFound("outbox_not_found", "Outbox event not found")
	}
	s.WriteAudit("outbox", id, "retry", u, nil, map[string]any{"status": "sent"}, "", reqID)
	var o model.OutboxEvent
	_ = s.db.QueryRow(
		`SELECT id, event_type, dedup_key, channel, recipient_key, payload_json, status, attempts, last_error, created_at, updated_at FROM outbox_events WHERE id=?`, id,
	).Scan(&o.ID, &o.EventType, &o.DedupKey, &o.Channel, &o.RecipientKey, &o.PayloadJSON, &o.Status, &o.Attempts, &o.LastError, &o.CreatedAt, &o.UpdatedAt)
	return &o, nil
}

// ==================== Attachments (Random Key, SHA-256 Dedup, Re-Auth & Consent Gate) ====================

func (s *Service) UploadAttachment(u *model.User, patientID, encounterID, sensitivity, filename, contentType string, r io.Reader, reqID string) (*model.Attachment, error) {
	if !u.Permissions.OperationalWrite && !u.Permissions.ClinicalWrite {
		return nil, errForbidden("forbidden", "Upload permission required")
	}
	if patientID == "" {
		return nil, errBad("patient_required", "patient_id is required")
	}
	if sensitivity != "operational" {
		sensitivity = "clinical"
	}
	if sensitivity == "clinical" && !u.Permissions.ClinicalWrite {
		return nil, errForbidden("clinical_write_required", "Clinical write permission required for clinical attachments")
	}

	maxBytes := s.cfg.MaxUploadMB * 1024 * 1024
	if maxBytes <= 0 {
		maxBytes = 20 * 1024 * 1024
	}
	limited := io.LimitReader(r, maxBytes+1)
	data, err := io.ReadAll(limited)
	if err != nil {
		return nil, errBad("read_failed", "Failed to read attachment payload")
	}
	if int64(len(data)) > maxBytes {
		return nil, errBad("file_too_large", fmt.Sprintf("Attachment exceeds maximum size of %d MB", s.cfg.MaxUploadMB))
	}
	if len(data) == 0 {
		return nil, errBad("empty_file", "Attachment file cannot be empty")
	}

	var pCode string
	if err := s.db.QueryRow(`SELECT patient_code FROM patients WHERE id = ?`, patientID).Scan(&pCode); err != nil {
		return nil, errNotFound("patient_not_found", "Patient not found")
	}

	sum := sha256.Sum256(data)
	digest := hex.EncodeToString(sum[:])
	blobsDir := filepath.Join(s.cfg.DataDir, "blobs")
	if err := os.MkdirAll(blobsDir, 0o755); err != nil {
		return nil, err
	}
	blobPath := filepath.Join(blobsDir, digest)
	if _, err := os.Stat(blobPath); os.IsNotExist(err) {
		if err := os.WriteFile(blobPath, data, 0o600); err != nil {
			return nil, err
		}
	}

	cleanName := filepath.Base(strings.TrimSpace(filename))
	if cleanName == "" || cleanName == "." || cleanName == "/" {
		cleanName = "attachment.bin"
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	now := s.NowUTC()
	att := &model.Attachment{
		ID:             "att_" + uuid.NewString()[:12],
		FileKey:        "fk_" + RandomHex(16),
		SHA256:         digest,
		PatientID:      patientID,
		PatientCode:    pCode,
		EncounterID:    encounterID,
		Filename:       cleanName,
		ContentType:    contentType,
		SizeBytes:      int64(len(data)),
		Sensitivity:    sensitivity,
		UploadedBy:     u.ID,
		UploadedByName: u.Nickname,
		CreatedAt:      now,
	}

	_, err = s.db.Exec(
		`INSERT INTO attachments(id, file_key, sha256, patient_id, encounter_id, filename, content_type, size_bytes, sensitivity, uploaded_by, uploaded_by_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		att.ID, att.FileKey, att.SHA256, att.PatientID, att.EncounterID, att.Filename, att.ContentType,
		att.SizeBytes, att.Sensitivity, att.UploadedBy, att.UploadedByName, att.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	s.WriteAudit("attachment", att.ID, "upload", u, nil, map[string]any{
		"file_key":    att.FileKey,
		"sha256":      att.SHA256,
		"sensitivity": att.Sensitivity,
		"size_bytes":  att.SizeBytes,
	}, "", reqID)
	return att, nil
}

func (s *Service) ListAttachments(u *model.User, patientID, encounterID string) ([]model.Attachment, error) {
	q := `SELECT a.id, a.file_key, a.sha256, a.patient_id, p.patient_code, a.encounter_id,
	      a.filename, a.content_type, a.size_bytes, a.sensitivity, a.uploaded_by, a.uploaded_by_name, a.created_at
	      FROM attachments a
	      JOIN patients p ON p.id = a.patient_id
	      WHERE 1=1`
	var args []any
	if patientID != "" {
		q += ` AND a.patient_id = ?`
		args = append(args, patientID)
	}
	if encounterID != "" {
		q += ` AND a.encounter_id = ?`
		args = append(args, encounterID)
	}
	if !u.Permissions.ClinicalRead {
		q += ` AND a.sensitivity = 'operational'`
	}
	q += ` ORDER BY a.created_at DESC LIMIT 100`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]model.Attachment, 0)
	for rows.Next() {
		var a model.Attachment
		if err := rows.Scan(
			&a.ID, &a.FileKey, &a.SHA256, &a.PatientID, &a.PatientCode, &a.EncounterID,
			&a.Filename, &a.ContentType, &a.SizeBytes, &a.Sensitivity, &a.UploadedBy, &a.UploadedByName, &a.CreatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, a)
	}
	return list, nil
}

// DownloadAttachment performs secondary authorization:
// 1. Re-validates clinical_read for clinical attachments
// 2. Re-validates patient attachment_access consent is active (not revoked)
// 3. Writes an append-only audit log entry
func (s *Service) DownloadAttachment(u *model.User, id, reqID string) (*model.Attachment, []byte, error) {
	if u == nil {
		return nil, nil, errForbidden("unauthorized", "Authentication required")
	}
	var att model.Attachment
	err := s.db.QueryRow(
		`SELECT a.id, a.file_key, a.sha256, a.patient_id, p.patient_code, a.encounter_id,
		 a.filename, a.content_type, a.size_bytes, a.sensitivity, a.uploaded_by, a.uploaded_by_name, a.created_at
		 FROM attachments a JOIN patients p ON p.id = a.patient_id WHERE a.id = ?`, id,
	).Scan(
		&att.ID, &att.FileKey, &att.SHA256, &att.PatientID, &att.PatientCode, &att.EncounterID,
		&att.Filename, &att.ContentType, &att.SizeBytes, &att.Sensitivity, &att.UploadedBy, &att.UploadedByName, &att.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, errNotFound("attachment_not_found", "Attachment not found")
	}
	if err != nil {
		return nil, nil, err
	}
	if att.Sensitivity == "clinical" && !u.Permissions.ClinicalRead {
		s.WriteAudit("attachment", att.ID, "download_denied_role", u, nil, nil, "missing_clinical_read", reqID)
		return nil, nil, errForbidden("clinical_read_required", "Clinical read permission required to download clinical attachments")
	}

	// Re-check patient attachment_access consent
	var revoked int
	_ = s.db.QueryRow(
		`SELECT COUNT(*) FROM consents WHERE patient_id = ? AND consent_type = 'attachment_access' AND status = 'revoked'`,
		att.PatientID,
	).Scan(&revoked)
	if revoked > 0 {
		s.WriteAudit("attachment", att.ID, "download_denied_consent", u, nil, nil, "attachment_consent_revoked", reqID)
		return nil, nil, errConsent("attachment_consent_revoked", "Patient has revoked attachment access consent")
	}

	blobPath := filepath.Join(s.cfg.DataDir, "blobs", att.SHA256)
	data, err := os.ReadFile(blobPath)
	if err != nil {
		return nil, nil, errNotFound("blob_missing", "Attachment content not found on storage")
	}
	s.WriteAudit("attachment", att.ID, "download", u, nil, map[string]any{
		"patient_code": att.PatientCode,
		"filename":     att.Filename,
	}, "", reqID)
	return &att, data, nil
}

// ==================== Metrics, Dashboard, Exports, CSV Import, Audit, Saved Views, Staff Roles ====================

func (s *Service) GetOperationsMetrics(dateFrom, dateTo, department string) (*model.OperationsMetrics, error) {
	m := &model.OperationsMetrics{
		ClinicName:      s.cfg.ClinicName,
		Timezone:        s.cfg.Timezone,
		DateFrom:        dateFrom,
		DateTo:          dateTo,
		DenominatorNote: fmt.Sprintf("口径：号源利用率=已预约/总容量；爽约率=爽约/(已完成+爽约+已签到+接诊中)；平均候诊以不可变签到时间为起点；时区 %s", s.cfg.Timezone),
	}

	slotWhere := ` WHERE status != 'closed'`
	var slotArgs []any
	if dateFrom != "" {
		slotWhere += ` AND slot_date >= ?`
		slotArgs = append(slotArgs, dateFrom)
	}
	if dateTo != "" {
		slotWhere += ` AND slot_date <= ?`
		slotArgs = append(slotArgs, dateTo)
	}
	if department != "" && department != "all" {
		slotWhere += ` AND department = ?`
		slotArgs = append(slotArgs, department)
	}

	_ = s.db.QueryRow(
		`SELECT COALESCE(SUM(capacity),0), COALESCE(SUM(booked),0), COALESCE(SUM(held),0), COALESCE(SUM(available),0) FROM slots`+slotWhere,
		slotArgs...,
	).Scan(&m.TotalCapacity, &m.TotalBooked, &m.TotalHeld, &m.TotalAvailable)
	if m.TotalCapacity > 0 {
		m.SlotUtilizationPct = Round1(float64(m.TotalBooked) * 100.0 / float64(m.TotalCapacity))
	}

	apptWhere := ` WHERE 1=1`
	var apptArgs []any
	if dateFrom != "" {
		apptWhere += ` AND scheduled_date >= ?`
		apptArgs = append(apptArgs, dateFrom)
	}
	if dateTo != "" {
		apptWhere += ` AND scheduled_date <= ?`
		apptArgs = append(apptArgs, dateTo)
	}
	if department != "" && department != "all" {
		apptWhere += ` AND department = ?`
		apptArgs = append(apptArgs, department)
	}

	var activeVisited int
	_ = s.db.QueryRow(`SELECT COUNT(*),
		SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END),
		SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END),
		SUM(CASE WHEN status='no_show' THEN 1 ELSE 0 END),
		SUM(CASE WHEN status IN ('completed','no_show','checked_in','in_progress') THEN 1 ELSE 0 END)
		FROM appointments`+apptWhere, apptArgs...,
	).Scan(&m.TotalAppointments, &m.CompletedAppointments, &m.CancelledAppointments, &m.NoShowAppointments, &activeVisited)
	if activeVisited > 0 {
		m.NoShowRatePct = Round1(float64(m.NoShowAppointments) * 100.0 / float64(activeVisited))
	}

	// Waiting time from immutable checked_in_at
	chkRows, err := s.db.Query(`SELECT queue_status, checked_in_at, consultation_started_at, completed_at FROM checkins`)
	if err == nil {
		var totalWait, countWait int
		for chkRows.Next() {
			var qst, chkAt, consAt, compAt string
			if err := chkRows.Scan(&qst, &chkAt, &consAt, &compAt); err == nil {
				if qst == "waiting" || qst == "called" || qst == "passed" {
					m.WaitingNowCount++
				} else if qst == "in_consultation" {
					m.InConsultationCount++
				}
				endRef := consAt
				if endRef == "" {
					endRef = compAt
				}
				totalWait += computeWaitMinutes(chkAt, endRef)
				countWait++
			}
		}
		chkRows.Close()
		if countWait > 0 {
			m.AvgWaitMinutes = Round1(float64(totalWait) / float64(countWait))
		}
	}

	_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END),0) FROM followups`).
		Scan(&m.TotalFollowups, &m.CompletedFollowups)
	if m.TotalFollowups > 0 {
		m.FollowupConversionPct = Round1(float64(m.CompletedFollowups) * 100.0 / float64(m.TotalFollowups))
	}
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM outbox_events WHERE status='failed'`).Scan(&m.FailedOutboxCount)
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(CASE WHEN status='signed' THEN 1 ELSE 0 END),0), COALESCE(SUM(CASE WHEN status='amended' THEN 1 ELSE 0 END),0) FROM encounters`).
		Scan(&m.SignedEncountersCount, &m.AmendedEncountersCount)

	// Provider workloads
	wRows, err := s.db.Query(
		`SELECT pr.id, pr.name, pr.department,
		 COALESCE((SELECT SUM(capacity) FROM slots s WHERE s.provider_id = pr.id AND s.status != 'closed'), 0),
		 COALESCE((SELECT SUM(booked) FROM slots s WHERE s.provider_id = pr.id AND s.status != 'closed'), 0),
		 COALESCE((SELECT COUNT(*) FROM appointments a WHERE a.provider_id = pr.id AND a.status = 'completed'), 0),
		 COALESCE((SELECT COUNT(*) FROM appointments a WHERE a.provider_id = pr.id AND a.status = 'no_show'), 0)
		 FROM providers pr WHERE pr.status = 'active' ORDER BY pr.department ASC, pr.name ASC`,
	)
	workloads := make([]model.ProviderWorkload, 0)
	if err == nil {
		defer wRows.Close()
		for wRows.Next() {
			var w model.ProviderWorkload
			if err := wRows.Scan(&w.ProviderID, &w.ProviderName, &w.Department, &w.TotalSlots, &w.BookedSlots, &w.CompletedCount, &w.NoShowCount); err == nil {
				if w.TotalSlots > 0 {
					w.UtilizationPct = Round1(float64(w.BookedSlots) * 100.0 / float64(w.TotalSlots))
				}
				workloads = append(workloads, w)
			}
		}
	}
	m.ProviderWorkloads = workloads
	return m, nil
}

func (s *Service) ExportOperationsCSV(u *model.User, date, department, status, reqID string) ([]byte, error) {
	appts, err := s.ListAppointments(u, date, department, "", status, "")
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	buf.WriteString("\xEF\xBB\xBF") // UTF-8 BOM for Excel
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{
		"# Clinic Operations Export",
		"Clinic=" + SafeCSVCell(s.cfg.ClinicName),
		"Timezone=" + s.cfg.Timezone,
		"ExportedAt=" + time.Now().In(s.loc).Format(time.RFC3339),
		"PII=Masked",
	})
	_ = w.Write([]string{
		"appointment_no", "scheduled_date", "time_window", "department", "provider",
		"patient_code", "patient_masked", "phone_last4", "visit_type", "status",
		"billing_status_ref", "queue_ticket",
	})
	for _, a := range appts {
		_ = w.Write([]string{
			SafeCSVCell(a.AppointmentNo),
			SafeCSVCell(a.ScheduledDate),
			SafeCSVCell(a.ScheduledStart + "-" + a.ScheduledEnd),
			SafeCSVCell(a.Department),
			SafeCSVCell(a.ProviderName),
			SafeCSVCell(a.PatientCode),
			SafeCSVCell(a.PatientMaskedName),
			SafeCSVCell("****" + a.PatientPhoneLast4),
			SafeCSVCell(a.VisitType),
			SafeCSVCell(a.Status),
			SafeCSVCell(a.BillingStatusRef),
			SafeCSVCell(a.QueueTicket),
		})
	}
	w.Flush()
	s.WriteAudit("export", "operations_csv", "export", u, nil, map[string]any{"rows": len(appts)}, "", reqID)
	return buf.Bytes(), nil
}

// ExportClinicalCSV requires explicit ClinicalExport permission, masks all PII,
// skips patients who revoked data_sharing consent, and records an audit event.
func (s *Service) ExportClinicalCSV(u *model.User, department, status, reqID string) ([]byte, error) {
	if !u.Permissions.ClinicalExport {
		s.WriteAudit("export", "clinical_csv", "export_denied", u, nil, nil, "missing_clinical_export_grant", reqID)
		return nil, errForbidden("clinical_export_required", "Explicit clinical export authorization is required")
	}
	encs, err := s.ListEncounters(u, department, "", status, "")
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	buf.WriteString("\xEF\xBB\xBF")
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{
		"# Desensitized Clinical Summary Export",
		"Clinic=" + SafeCSVCell(s.cfg.ClinicName),
		"Timezone=" + s.cfg.Timezone,
		"ExportedAt=" + time.Now().In(s.loc).Format(time.RFC3339),
		"Desensitized=true (No Full Name / No Phone / Revoked Consents Excluded)",
	})
	_ = w.Write([]string{
		"encounter_no", "department", "provider", "patient_code", "patient_masked",
		"status", "version", "chief_complaint", "diagnosis", "followup_days", "signed_at",
	})
	exported := 0
	for _, e := range encs {
		var revoked int
		_ = s.db.QueryRow(
			`SELECT COUNT(*) FROM consents WHERE patient_id = ? AND consent_type IN ('clinical_treatment','data_sharing') AND status = 'revoked'`,
			e.PatientID,
		).Scan(&revoked)
		if revoked > 0 {
			continue
		}
		chief, diag, fDays := "", "", ""
		if e.LatestNote != nil {
			chief = e.LatestNote.ChiefComplaint
			diag = e.LatestNote.Diagnosis
			if e.LatestNote.FollowupDays > 0 {
				fDays = strconv.Itoa(e.LatestNote.FollowupDays)
			}
		}
		_ = w.Write([]string{
			SafeCSVCell(e.EncounterNo),
			SafeCSVCell(e.Department),
			SafeCSVCell(e.ProviderName),
			SafeCSVCell(e.PatientCode),
			SafeCSVCell(e.PatientMaskedName),
			SafeCSVCell(e.Status),
			strconv.Itoa(e.CurrentVersion),
			SafeCSVCell(chief),
			SafeCSVCell(diag),
			fDays,
			SafeCSVCell(e.SignedAt),
		})
		exported++
	}
	w.Flush()
	s.WriteAudit("export", "clinical_csv", "export_clinical", u, nil, map[string]any{"rows": exported}, "authorized_desensitized_export", reqID)
	return buf.Bytes(), nil
}

// ==================== CSV Preview & Commit Import ====================

func (s *Service) PreviewCSVImport(kind, csvText string) (*model.CSVPreviewResult, error) {
	if kind != "patients" && kind != "slots" {
		return nil, errBad("invalid_import_kind", "CSV import kind must be 'patients' or 'slots'")
	}
	r := csv.NewReader(strings.NewReader(strings.TrimPrefix(csvText, "\xEF\xBB\xBF")))
	r.FieldsPerRecord = -1
	records, err := r.ReadAll()
	if err != nil {
		return nil, errBad("csv_parse_error", "Failed to parse CSV: "+err.Error())
	}
	if len(records) < 2 {
		return nil, errBad("csv_empty", "CSV must include a header row and at least one data row")
	}

	headers := make([]string, len(records[0]))
	for i, h := range records[0] {
		headers[i] = strings.ToLower(strings.TrimSpace(h))
	}

	res := &model.CSVPreviewResult{
		Kind: kind,
		Rows: make([]model.CSVPreviewRow, 0, len(records)-1),
	}

	// Build provider code map for slot validation
	provCodes := map[string]string{}
	if kind == "slots" {
		rows, err := s.db.Query(`SELECT id, provider_code FROM providers WHERE status='active'`)
		if err == nil {
			for rows.Next() {
				var id, code string
				if rows.Scan(&id, &code) == nil {
					provCodes[strings.ToUpper(code)] = id
				}
			}
			rows.Close()
		}
	}

	for idx := 1; idx < len(records); idx++ {
		rec := records[idx]
		fields := map[string]string{}
		nonEmpty := false
		for c, h := range headers {
			val := ""
			if c < len(rec) {
				val = strings.TrimSpace(rec[c])
			}
			if val != "" {
				nonEmpty = true
			}
			fields[h] = val
		}
		if !nonEmpty {
			continue
		}
		var rowErrs []string
		if kind == "patients" {
			if fields["full_name"] == "" {
				rowErrs = append(rowErrs, "缺少患者姓名 (full_name)")
			}
			if fields["phone"] == "" {
				rowErrs = append(rowErrs, "缺少手机号 (phone)")
			}
			if g := fields["gender"]; g != "" && g != "male" && g != "female" && g != "other" && g != "unknown" {
				rowErrs = append(rowErrs, "性别取值需为 male/female/other/unknown")
			}
		} else if kind == "slots" {
			if _, ok := provCodes[strings.ToUpper(fields["provider_code"])]; !ok {
				rowErrs = append(rowErrs, "未知或在停诊医生编号 (provider_code)")
			}
			if !validDateYMD(fields["slot_date"]) {
				rowErrs = append(rowErrs, "日期格式需为 YYYY-MM-DD (slot_date)")
			}
			if !validTimeHHMM(fields["start_time"]) || !validTimeHHMM(fields["end_time"]) || fields["start_time"] >= fields["end_time"] {
				rowErrs = append(rowErrs, "起止时段无效 (start_time < end_time, HH:MM)")
			}
			capN, err := strconv.Atoi(fields["capacity"])
			if err != nil || capN < 1 || capN > 50 {
				rowErrs = append(rowErrs, "号源容量需为 1–50 整数 (capacity)")
			}
		}
		valid := len(rowErrs) == 0
		res.TotalRows++
		if valid {
			res.ValidRows++
		} else {
			res.ErrorRows++
		}
		res.Rows = append(res.Rows, model.CSVPreviewRow{
			LineNumber: idx + 1,
			Valid:      valid,
			Errors:     rowErrs,
			Fields:     fields,
		})
	}
	return res, nil
}

func (s *Service) CommitCSVImport(u *model.User, kind, csvText, reqID string) (map[string]any, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	preview, err := s.PreviewCSVImport(kind, csvText)
	if err != nil {
		return nil, err
	}
	provCodes := map[string]string{}
	if kind == "slots" {
		rows, err := s.db.Query(`SELECT id, provider_code FROM providers WHERE status='active'`)
		if err == nil {
			for rows.Next() {
				var id, code string
				if rows.Scan(&id, &code) == nil {
					provCodes[strings.ToUpper(code)] = id
				}
			}
			rows.Close()
		}
	}

	imported := 0
	skipped := 0
	var failures []string
	for _, row := range preview.Rows {
		if !row.Valid {
			skipped++
			failures = append(failures, fmt.Sprintf("第 %d 行: %s", row.LineNumber, strings.Join(row.Errors, "; ")))
			continue
		}
		if kind == "patients" {
			_, err := s.CreatePatient(u, PatientInput{
				PatientCode:     row.Fields["patient_code"],
				FullName:        row.Fields["full_name"],
				Gender:          row.Fields["gender"],
				BirthDate:       row.Fields["birth_date"],
				Phone:           row.Fields["phone"],
				ExternalSource:  row.Fields["external_source"],
				ExternalID:      row.Fields["external_id"],
				ExternalVersion: row.Fields["external_version"],
			}, reqID)
			if err != nil {
				skipped++
				failures = append(failures, fmt.Sprintf("第 %d 行: %s", row.LineNumber, err.Error()))
				continue
			}
			imported++
		} else {
			capN, _ := strconv.Atoi(row.Fields["capacity"])
			_, err := s.CreateSlot(u, SlotInput{
				ProviderID: provCodes[strings.ToUpper(row.Fields["provider_code"])],
				SlotDate:   row.Fields["slot_date"],
				StartTime:  row.Fields["start_time"],
				EndTime:    row.Fields["end_time"],
				VisitType:  row.Fields["visit_type"],
				Capacity:   capN,
			}, reqID)
			if err != nil {
				skipped++
				failures = append(failures, fmt.Sprintf("第 %d 行: %s", row.LineNumber, err.Error()))
				continue
			}
			imported++
		}
	}
	return map[string]any{
		"kind":     kind,
		"imported": imported,
		"skipped":  skipped,
		"failures": failures,
	}, nil
}

// ==================== Audit, Saved Views, Staff Roles ====================

func (s *Service) ListAudit(entityType string, limit int) ([]model.AuditEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 80
	}
	q := `SELECT id, entity_type, entity_id, action, actor_id, actor_name, actor_role, before_json, after_json, reason, request_id, created_at
	      FROM audit_events WHERE 1=1`
	var args []any
	if entityType != "" && entityType != "all" {
		q += ` AND entity_type = ?`
		args = append(args, entityType)
	}
	q += ` ORDER BY created_at DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]model.AuditEvent, 0)
	for rows.Next() {
		var a model.AuditEvent
		if err := rows.Scan(&a.ID, &a.EntityType, &a.EntityID, &a.Action, &a.ActorID, &a.ActorName, &a.ActorRole, &a.BeforeJSON, &a.AfterJSON, &a.Reason, &a.RequestID, &a.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, a)
	}
	return list, nil
}

func (s *Service) ListSavedViews(userID int64, tab string) ([]model.SavedView, error) {
	q := `SELECT id, user_id, tab, name, filter_json, created_at FROM saved_views WHERE user_id = ?`
	args := []any{userID}
	if tab != "" {
		q += ` AND tab = ?`
		args = append(args, tab)
	}
	q += ` ORDER BY created_at DESC`
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]model.SavedView, 0)
	for rows.Next() {
		var v model.SavedView
		if err := rows.Scan(&v.ID, &v.UserID, &v.Tab, &v.Name, &v.FilterJSON, &v.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, v)
	}
	return list, nil
}

func (s *Service) CreateSavedView(userID int64, tab, name, filterJSON string) (*model.SavedView, error) {
	name = strings.TrimSpace(name)
	if name == "" || tab == "" {
		return nil, errBad("invalid_saved_view", "tab and name are required")
	}
	v := &model.SavedView{
		ID:         "sv_" + uuid.NewString()[:12],
		UserID:     userID,
		Tab:        tab,
		Name:       name,
		FilterJSON: filterJSON,
		CreatedAt:  s.NowUTC(),
	}
	_, err := s.db.Exec(
		`INSERT INTO saved_views(id, user_id, tab, name, filter_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		v.ID, v.UserID, v.Tab, v.Name, v.FilterJSON, v.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return v, nil
}

func (s *Service) DeleteSavedView(userID int64, id string) error {
	_, err := s.db.Exec(`DELETE FROM saved_views WHERE id = ? AND user_id = ?`, id, userID)
	return err
}

func (s *Service) ListStaffRoles(u *model.User) ([]model.StaffRole, error) {
	if !u.Permissions.ManageConfig {
		return nil, errForbidden("forbidden", "Clinic admin permission required")
	}
	rows, err := s.db.Query(`SELECT user_id, display_name, role, can_export_clinical, provider_id, updated_by, updated_at FROM staff_roles ORDER BY updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]model.StaffRole, 0)
	for rows.Next() {
		var r model.StaffRole
		var canExp int
		if err := rows.Scan(&r.UserID, &r.DisplayName, &r.Role, &canExp, &r.ProviderID, &r.UpdatedBy, &r.UpdatedAt); err == nil {
			r.CanExportClinical = canExp == 1
			list = append(list, r)
		}
	}
	return list, nil
}

func (s *Service) UpsertStaffRole(u *model.User, targetUserID int64, displayName, role string, canExport bool, providerID, reqID string) (*model.StaffRole, error) {
	if !u.Permissions.ManageConfig {
		return nil, errForbidden("forbidden", "Clinic admin permission required")
	}
	switch role {
	case "admin", "doctor", "nurse", "frontdesk", "patient_self":
	default:
		return nil, errBad("invalid_role", "Role must be admin/doctor/nurse/frontdesk/patient_self")
	}
	now := s.NowUTC()
	_, err := s.db.Exec(
		`INSERT INTO staff_roles(user_id, display_name, role, can_export_clinical, provider_id, updated_by, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET
		   display_name=excluded.display_name,
		   role=excluded.role,
		   can_export_clinical=excluded.can_export_clinical,
		   provider_id=excluded.provider_id,
		   updated_by=excluded.updated_by,
		   updated_at=excluded.updated_at`,
		targetUserID, strings.TrimSpace(displayName), role, boolToInt(canExport), providerID, u.ID, now,
	)
	if err != nil {
		return nil, err
	}
	sr := &model.StaffRole{
		UserID:            targetUserID,
		DisplayName:       strings.TrimSpace(displayName),
		Role:              role,
		CanExportClinical: canExport,
		ProviderID:        providerID,
		UpdatedBy:         u.ID,
		UpdatedAt:         now,
	}
	s.WriteAudit("staff_role", strconv.FormatInt(targetUserID, 10), "upsert_role", u, nil, sr, "", reqID)
	return sr, nil
}
