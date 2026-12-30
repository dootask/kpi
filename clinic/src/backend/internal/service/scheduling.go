package service

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dootask/clinic/internal/model"
	"github.com/google/uuid"
)

// ==================== Providers ====================

func (s *Service) ListProviders(department, status string) ([]model.Provider, error) {
	q := `SELECT id, provider_code, user_id, name, title, department, license_no, license_valid_until,
	      role, default_initial_min, default_followup_min, late_grace_min, cancel_policy_hours,
	      room_label, status, version, created_at, updated_at
	      FROM providers WHERE 1=1`
	var args []any
	if department != "" && department != "all" {
		q += ` AND department = ?`
		args = append(args, department)
	}
	if status != "" && status != "all" {
		q += ` AND status = ?`
		args = append(args, status)
	}
	q += ` ORDER BY department ASC, name ASC`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Provider, 0)
	for rows.Next() {
		var p model.Provider
		if err := rows.Scan(
			&p.ID, &p.ProviderCode, &p.UserID, &p.Name, &p.Title, &p.Department,
			&p.LicenseNo, &p.LicenseValidUntil, &p.Role, &p.DefaultInitialMin,
			&p.DefaultFollowupMin, &p.LateGraceMin, &p.CancelPolicyHours,
			&p.RoomLabel, &p.Status, &p.Version, &p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, p)
	}
	return list, nil
}

type ProviderInput struct {
	ProviderCode       string `json:"provider_code"`
	UserID             int64  `json:"user_id"`
	Name               string `json:"name"`
	Title              string `json:"title"`
	Department         string `json:"department"`
	LicenseNo          string `json:"license_no"`
	LicenseValidUntil  string `json:"license_valid_until"`
	Role               string `json:"role"`
	DefaultInitialMin  int    `json:"default_initial_min"`
	DefaultFollowupMin int    `json:"default_followup_min"`
	LateGraceMin       int    `json:"late_grace_min"`
	CancelPolicyHours  int    `json:"cancel_policy_hours"`
	RoomLabel          string `json:"room_label"`
	Status             string `json:"status"`
}

func (s *Service) CreateProvider(u *model.User, in ProviderInput, reqID string) (*model.Provider, error) {
	if !u.Permissions.ManageConfig {
		return nil, errForbidden("forbidden", "Clinic configuration permission required")
	}
	name := strings.TrimSpace(in.Name)
	dept := strings.TrimSpace(in.Department)
	if name == "" || dept == "" {
		return nil, errBad("invalid_provider", "Provider name and department are required")
	}
	code := strings.TrimSpace(in.ProviderCode)
	if code == "" {
		code = "DR-" + strings.ToUpper(RandomHex(3))
	}
	role := in.Role
	if role != "doctor" && role != "nurse" {
		role = "doctor"
	}
	initMin := in.DefaultInitialMin
	if initMin <= 0 {
		initMin = 20
	}
	followMin := in.DefaultFollowupMin
	if followMin <= 0 {
		followMin = 15
	}
	lateMin := in.LateGraceMin
	if lateMin <= 0 {
		lateMin = 15
	}
	cancelHrs := in.CancelPolicyHours
	if cancelHrs <= 0 {
		cancelHrs = 2
	}
	status := in.Status
	if status != "active" && status != "inactive" {
		status = "active"
	}
	now := s.NowUTC()
	p := &model.Provider{
		ID:                 "prv_" + uuid.NewString()[:12],
		ProviderCode:       code,
		UserID:             in.UserID,
		Name:               name,
		Title:              strings.TrimSpace(in.Title),
		Department:         dept,
		LicenseNo:          strings.TrimSpace(in.LicenseNo),
		LicenseValidUntil:  strings.TrimSpace(in.LicenseValidUntil),
		Role:               role,
		DefaultInitialMin:  initMin,
		DefaultFollowupMin: followMin,
		LateGraceMin:       lateMin,
		CancelPolicyHours:  cancelHrs,
		RoomLabel:          strings.TrimSpace(in.RoomLabel),
		Status:             status,
		Version:            1,
		CreatedAt:          now,
		UpdatedAt:          now,
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO providers(id, provider_code, user_id, name, title, department, license_no, license_valid_until,
		 role, default_initial_min, default_followup_min, late_grace_min, cancel_policy_hours, room_label, status, version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
		p.ID, p.ProviderCode, p.UserID, p.Name, p.Title, p.Department, p.LicenseNo, p.LicenseValidUntil,
		p.Role, p.DefaultInitialMin, p.DefaultFollowupMin, p.LateGraceMin, p.CancelPolicyHours, p.RoomLabel, p.Status, p.CreatedAt, p.UpdatedAt,
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return nil, errConflict("duplicate_provider_code", "Provider code already exists")
		}
		return nil, err
	}
	s.writeAuditTx(tx, "provider", p.ID, "create", u, nil, p, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return p, nil
}

func (s *Service) UpdateProvider(u *model.User, id string, in ProviderInput, reqID string) (*model.Provider, error) {
	if !u.Permissions.ManageConfig {
		return nil, errForbidden("forbidden", "Clinic configuration permission required")
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var cur model.Provider
	err = tx.QueryRow(
		`SELECT id, provider_code, user_id, name, title, department, license_no, license_valid_until,
		 role, default_initial_min, default_followup_min, late_grace_min, cancel_policy_hours,
		 room_label, status, version, created_at, updated_at FROM providers WHERE id = ?`, id,
	).Scan(
		&cur.ID, &cur.ProviderCode, &cur.UserID, &cur.Name, &cur.Title, &cur.Department,
		&cur.LicenseNo, &cur.LicenseValidUntil, &cur.Role, &cur.DefaultInitialMin,
		&cur.DefaultFollowupMin, &cur.LateGraceMin, &cur.CancelPolicyHours,
		&cur.RoomLabel, &cur.Status, &cur.Version, &cur.CreatedAt, &cur.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("provider_not_found", "Provider not found")
	}
	if err != nil {
		return nil, err
	}

	before := cur
	if strings.TrimSpace(in.Name) != "" {
		cur.Name = strings.TrimSpace(in.Name)
	}
	if strings.TrimSpace(in.Title) != "" {
		cur.Title = strings.TrimSpace(in.Title)
	}
	if strings.TrimSpace(in.Department) != "" {
		cur.Department = strings.TrimSpace(in.Department)
	}
	if strings.TrimSpace(in.LicenseNo) != "" {
		cur.LicenseNo = strings.TrimSpace(in.LicenseNo)
	}
	if strings.TrimSpace(in.LicenseValidUntil) != "" {
		cur.LicenseValidUntil = strings.TrimSpace(in.LicenseValidUntil)
	}
	if in.DefaultInitialMin > 0 {
		cur.DefaultInitialMin = in.DefaultInitialMin
	}
	if in.DefaultFollowupMin > 0 {
		cur.DefaultFollowupMin = in.DefaultFollowupMin
	}
	if in.LateGraceMin > 0 {
		cur.LateGraceMin = in.LateGraceMin
	}
	if in.CancelPolicyHours > 0 {
		cur.CancelPolicyHours = in.CancelPolicyHours
	}
	if strings.TrimSpace(in.RoomLabel) != "" {
		cur.RoomLabel = strings.TrimSpace(in.RoomLabel)
	}
	if in.Status == "active" || in.Status == "inactive" {
		cur.Status = in.Status
	}
	cur.Version++
	cur.UpdatedAt = s.NowUTC()

	_, err = tx.Exec(
		`UPDATE providers SET name=?, title=?, department=?, license_no=?, license_valid_until=?,
		 default_initial_min=?, default_followup_min=?, late_grace_min=?, cancel_policy_hours=?,
		 room_label=?, status=?, version=?, updated_at=? WHERE id=?`,
		cur.Name, cur.Title, cur.Department, cur.LicenseNo, cur.LicenseValidUntil,
		cur.DefaultInitialMin, cur.DefaultFollowupMin, cur.LateGraceMin, cur.CancelPolicyHours,
		cur.RoomLabel, cur.Status, cur.Version, cur.UpdatedAt, cur.ID,
	)
	if err != nil {
		return nil, err
	}
	s.writeAuditTx(tx, "provider", cur.ID, "update", u, before, cur, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &cur, nil
}

// ==================== Slots ====================

func (s *Service) ListSlots(date, department, providerID, status string) ([]model.Slot, error) {
	q := `SELECT sl.id, sl.provider_id, pr.name, sl.department, pr.room_label, sl.slot_date,
	      sl.start_time, sl.end_time, sl.visit_type, sl.capacity, sl.booked, sl.held, sl.available,
	      sl.status, sl.version, sl.created_at, sl.updated_at
	      FROM slots sl
	      JOIN providers pr ON pr.id = sl.provider_id
	      WHERE 1=1`
	var args []any
	if date != "" && date != "all" {
		q += ` AND sl.slot_date = ?`
		args = append(args, date)
	}
	if department != "" && department != "all" {
		q += ` AND sl.department = ?`
		args = append(args, department)
	}
	if providerID != "" && providerID != "all" {
		q += ` AND sl.provider_id = ?`
		args = append(args, providerID)
	}
	if status != "" && status != "all" {
		q += ` AND sl.status = ?`
		args = append(args, status)
	}
	q += ` ORDER BY sl.slot_date ASC, sl.start_time ASC, pr.name ASC`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Slot, 0)
	for rows.Next() {
		var sl model.Slot
		if err := rows.Scan(
			&sl.ID, &sl.ProviderID, &sl.ProviderName, &sl.Department, &sl.RoomLabel,
			&sl.SlotDate, &sl.StartTime, &sl.EndTime, &sl.VisitType,
			&sl.Capacity, &sl.Booked, &sl.Held, &sl.Available,
			&sl.Status, &sl.Version, &sl.CreatedAt, &sl.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, sl)
	}
	return list, nil
}

type SlotInput struct {
	ProviderID string `json:"provider_id"`
	SlotDate   string `json:"slot_date"`
	StartTime  string `json:"start_time"`
	EndTime    string `json:"end_time"`
	VisitType  string `json:"visit_type"`
	Capacity   int    `json:"capacity"`
	Held       int    `json:"held"`
	Status     string `json:"status"`
}

func (s *Service) CreateSlot(u *model.User, in SlotInput, reqID string) (*model.Slot, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	if in.ProviderID == "" || !validDateYMD(in.SlotDate) || !validTimeHHMM(in.StartTime) || !validTimeHHMM(in.EndTime) {
		return nil, errBad("invalid_slot", "Valid provider_id, slot_date (YYYY-MM-DD), start_time and end_time (HH:MM) are required")
	}
	if in.StartTime >= in.EndTime {
		return nil, errBad("invalid_slot_time", "end_time must be after start_time")
	}
	capVal := in.Capacity
	if capVal <= 0 {
		capVal = 1
	}
	heldVal := in.Held
	if heldVal < 0 || heldVal > capVal {
		return nil, errBad("invalid_capacity", "held must be between 0 and capacity")
	}
	visitType := in.VisitType
	if visitType != "initial" && visitType != "followup" && visitType != "any" {
		visitType = "any"
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var dept, provName, roomLabel, provStatus, licenseValid string
	err = tx.QueryRow(
		`SELECT department, name, room_label, status, license_valid_until FROM providers WHERE id = ?`,
		in.ProviderID,
	).Scan(&dept, &provName, &roomLabel, &provStatus, &licenseValid)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("provider_not_found", "Provider not found")
	}
	if err != nil {
		return nil, err
	}
	if provStatus != "active" {
		return nil, errConflict("provider_inactive", "Provider is inactive")
	}
	if licenseValid != "" && licenseValid < in.SlotDate {
		return nil, errConflict("license_expired", "Provider license expires before the requested slot date")
	}

	// Enforce invariant: no overlapping slots for the same provider on the same date
	var overlapID string
	err = tx.QueryRow(
		`SELECT id FROM slots WHERE provider_id = ? AND slot_date = ? AND status != 'closed' AND start_time < ? AND end_time > ? LIMIT 1`,
		in.ProviderID, in.SlotDate, in.EndTime, in.StartTime,
	).Scan(&overlapID)
	if err == nil {
		return nil, errConflict("slot_overlap", "Same provider cannot have overlapping time slots")
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	avail := capVal - heldVal
	status := "open"
	if avail == 0 {
		status = "full"
	}
	now := s.NowUTC()
	sl := &model.Slot{
		ID:           "slt_" + uuid.NewString()[:12],
		ProviderID:   in.ProviderID,
		ProviderName: provName,
		Department:   dept,
		RoomLabel:    roomLabel,
		SlotDate:     in.SlotDate,
		StartTime:    in.StartTime,
		EndTime:      in.EndTime,
		VisitType:    visitType,
		Capacity:     capVal,
		Booked:       0,
		Held:         heldVal,
		Available:    avail,
		Status:       status,
		Version:      1,
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	_, err = tx.Exec(
		`INSERT INTO slots(id, provider_id, department, slot_date, start_time, end_time, visit_type, capacity, booked, held, available, status, version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1, ?, ?)`,
		sl.ID, sl.ProviderID, sl.Department, sl.SlotDate, sl.StartTime, sl.EndTime, sl.VisitType,
		sl.Capacity, sl.Held, sl.Available, sl.Status, sl.CreatedAt, sl.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	s.writeAuditTx(tx, "slot", sl.ID, "create", u, nil, sl, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return sl, nil
}

// ==================== Patients & Consents ====================

// ListPatients strictly requires authenticated access and supports explicit authorized filters
// (patient_code, appointment_no, phone_last4, consent_status). Does NOT implement host global search:.
func (s *Service) ListPatients(u *model.User, patientCode, appointmentNo, phoneLast4, consentStatus string) ([]model.Patient, error) {
	if u == nil {
		return nil, errForbidden("unauthorized", "Authentication required")
	}
	q := `SELECT DISTINCT p.id, p.patient_code, p.full_name, p.masked_name, p.gender, p.birth_date,
	      p.phone_last4, p.phone_masked, p.id_doc_masked, p.allergy_summary, p.tags_json,
	      p.consent_status, p.external_source, p.external_id, p.external_version,
	      p.version, p.created_at, p.updated_at
	      FROM patients p`
	var args []any
	if strings.TrimSpace(appointmentNo) != "" {
		q += ` JOIN appointments a ON a.patient_id = p.id`
	}
	q += ` WHERE 1=1`
	if v := strings.TrimSpace(patientCode); v != "" {
		q += ` AND UPPER(p.patient_code) LIKE ?`
		args = append(args, "%"+strings.ToUpper(v)+"%")
	}
	if v := strings.TrimSpace(appointmentNo); v != "" {
		q += ` AND UPPER(a.appointment_no) LIKE ?`
		args = append(args, "%"+strings.ToUpper(v)+"%")
	}
	if v := strings.TrimSpace(phoneLast4); v != "" {
		q += ` AND p.phone_last4 = ?`
		args = append(args, v)
	}
	if consentStatus != "" && consentStatus != "all" {
		q += ` AND p.consent_status = ?`
		args = append(args, consentStatus)
	}
	q += ` ORDER BY p.created_at DESC LIMIT 200`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Patient, 0)
	for rows.Next() {
		var p model.Patient
		var tagsJSON string
		if err := rows.Scan(
			&p.ID, &p.PatientCode, &p.FullName, &p.MaskedName, &p.Gender, &p.BirthDate,
			&p.PhoneLast4, &p.PhoneMasked, &p.IDDocMasked, &p.AllergySummary, &tagsJSON,
			&p.ConsentStatus, &p.ExternalSource, &p.ExternalID, &p.ExternalVersion,
			&p.Version, &p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(tagsJSON), &p.Tags)
		if p.Tags == nil {
			p.Tags = []string{}
		}
		// Strict least-privilege: strip clinical allergy summary if viewer lacks clinical_read;
		// patient_self gets masked name only.
		if !u.Permissions.ClinicalRead {
			p.AllergySummary = ""
		}
		if !u.Permissions.OperationalWrite && !u.Permissions.ClinicalRead {
			p.FullName = ""
			p.IDDocMasked = ""
		}
		list = append(list, p)
	}
	return list, nil
}

type PatientInput struct {
	PatientCode     string   `json:"patient_code"`
	FullName        string   `json:"full_name"`
	Gender          string   `json:"gender"`
	BirthDate       string   `json:"birth_date"`
	Phone           string   `json:"phone"`
	IDDocMasked     string   `json:"id_doc_masked"`
	AllergySummary  string   `json:"allergy_summary"`
	Tags            []string `json:"tags"`
	ExternalSource  string   `json:"external_source"`
	ExternalID      string   `json:"external_id"`
	ExternalVersion string   `json:"external_version"`
}

func (s *Service) CreatePatient(u *model.User, in PatientInput, reqID string) (*model.Patient, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	fullName := strings.TrimSpace(in.FullName)
	if fullName == "" {
		return nil, errBad("invalid_patient", "Patient full_name is required")
	}
	code := strings.TrimSpace(in.PatientCode)
	if code == "" {
		code = fmt.Sprintf("PT-%s-%s", time.Now().In(s.loc).Format("060102"), strings.ToUpper(RandomHex(2)))
	}
	last4, phoneMasked := MaskPhone(in.Phone)
	maskedName := MaskName(fullName)
	gender := in.Gender
	if gender != "male" && gender != "female" && gender != "other" {
		gender = "unknown"
	}
	tags := in.Tags
	if tags == nil {
		tags = []string{}
	}
	tagsBytes, _ := json.Marshal(tags)
	allergy := ""
	if u.Permissions.ClinicalWrite {
		allergy = strings.TrimSpace(in.AllergySummary)
	}
	now := s.NowUTC()
	p := &model.Patient{
		ID:              "pat_" + uuid.NewString()[:12],
		PatientCode:     code,
		FullName:        fullName,
		MaskedName:      maskedName,
		Gender:          gender,
		BirthDate:       strings.TrimSpace(in.BirthDate),
		PhoneLast4:      last4,
		PhoneMasked:     phoneMasked,
		IDDocMasked:     strings.TrimSpace(in.IDDocMasked),
		AllergySummary:  allergy,
		Tags:            tags,
		ConsentStatus:   "granted",
		ExternalSource:  strings.TrimSpace(in.ExternalSource),
		ExternalID:      strings.TrimSpace(in.ExternalID),
		ExternalVersion: strings.TrimSpace(in.ExternalVersion),
		Version:         1,
		CreatedAt:       now,
		UpdatedAt:       now,
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO patients(id, patient_code, full_name, masked_name, gender, birth_date, phone_last4, phone_masked,
		 id_doc_masked, allergy_summary, tags_json, consent_status, external_source, external_id, external_version, version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'granted', ?, ?, ?, 1, ?, ?)`,
		p.ID, p.PatientCode, p.FullName, p.MaskedName, p.Gender, p.BirthDate, p.PhoneLast4, p.PhoneMasked,
		p.IDDocMasked, p.AllergySummary, string(tagsBytes), p.ExternalSource, p.ExternalID, p.ExternalVersion, p.CreatedAt, p.UpdatedAt,
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return nil, errConflict("duplicate_patient_code", "Patient code already exists")
		}
		return nil, err
	}

	// Create default consents (clinical_treatment, attachment_access, followup_reminder)
	for _, ct := range []struct {
		t    string
		desc string
	}{
		{"clinical_treatment", "门诊诊疗与病历记录知情同意"},
		{"attachment_access", "检查检验结果与影像附件授权调阅"},
		{"followup_reminder", "诊后复诊与健康随访提醒通知"},
	} {
		_, _ = tx.Exec(
			`INSERT INTO consents(id, patient_id, consent_type, status, scope_desc, granted_at, actor_id, actor_name, version, created_at, updated_at)
			 VALUES (?, ?, ?, 'granted', ?, ?, ?, ?, 1, ?, ?)`,
			"cns_"+uuid.NewString()[:12], p.ID, ct.t, ct.desc, now, u.ID, u.Nickname, now, now,
		)
	}

	s.writeAuditTx(tx, "patient", p.ID, "create", u, nil, map[string]any{
		"patient_code": p.PatientCode,
		"masked_name":  p.MaskedName,
	}, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return p, nil
}

func (s *Service) ListConsents(patientID string) ([]model.Consent, error) {
	rows, err := s.db.Query(
		`SELECT c.id, c.patient_id, p.patient_code, c.consent_type, c.status, c.scope_desc,
		 c.granted_at, c.revoked_at, c.revoke_reason, c.actor_id, c.actor_name, c.version, c.created_at, c.updated_at
		 FROM consents c
		 JOIN patients p ON p.id = c.patient_id
		 WHERE c.patient_id = ?
		 ORDER BY c.consent_type ASC`, patientID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Consent, 0)
	for rows.Next() {
		var c model.Consent
		if err := rows.Scan(
			&c.ID, &c.PatientID, &c.PatientCode, &c.ConsentType, &c.Status, &c.ScopeDesc,
			&c.GrantedAt, &c.RevokedAt, &c.RevokeReason, &c.ActorID, &c.ActorName, &c.Version, &c.CreatedAt, &c.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, c)
	}
	return list, nil
}

func (s *Service) GrantConsent(u *model.User, patientID, consentType, scopeDesc, reqID string) (*model.Consent, error) {
	if !u.Permissions.ManageConsents {
		return nil, errForbidden("forbidden", "Consent management permission required")
	}
	switch consentType {
	case "clinical_treatment", "data_sharing", "attachment_access", "followup_reminder":
	default:
		return nil, errBad("invalid_consent_type", "Unsupported consent type")
	}
	now := s.NowUTC()
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var pCode string
	if err := tx.QueryRow(`SELECT patient_code FROM patients WHERE id = ?`, patientID).Scan(&pCode); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errNotFound("patient_not_found", "Patient not found")
		}
		return nil, err
	}

	var existingID string
	var ver int
	err = tx.QueryRow(`SELECT id, version FROM consents WHERE patient_id = ? AND consent_type = ?`, patientID, consentType).Scan(&existingID, &ver)
	var c model.Consent
	if errors.Is(err, sql.ErrNoRows) {
		c = model.Consent{
			ID:          "cns_" + uuid.NewString()[:12],
			PatientID:   patientID,
			PatientCode: pCode,
			ConsentType: consentType,
			Status:      "granted",
			ScopeDesc:   strings.TrimSpace(scopeDesc),
			GrantedAt:   now,
			ActorID:     u.ID,
			ActorName:   u.Nickname,
			Version:     1,
			CreatedAt:   now,
			UpdatedAt:   now,
		}
		_, err = tx.Exec(
			`INSERT INTO consents(id, patient_id, consent_type, status, scope_desc, granted_at, actor_id, actor_name, version, created_at, updated_at)
			 VALUES (?, ?, ?, 'granted', ?, ?, ?, ?, 1, ?, ?)`,
			c.ID, c.PatientID, c.ConsentType, c.ScopeDesc, c.GrantedAt, c.ActorID, c.ActorName, c.CreatedAt, c.UpdatedAt,
		)
	} else if err == nil {
		ver++
		_, err = tx.Exec(
			`UPDATE consents SET status='granted', scope_desc=CASE WHEN ? != '' THEN ? ELSE scope_desc END,
			 granted_at=?, revoked_at='', revoke_reason='', actor_id=?, actor_name=?, version=?, updated_at=? WHERE id=?`,
			strings.TrimSpace(scopeDesc), strings.TrimSpace(scopeDesc), now, u.ID, u.Nickname, ver, now, existingID,
		)
		c = model.Consent{
			ID: existingID, PatientID: patientID, PatientCode: pCode, ConsentType: consentType,
			Status: "granted", ScopeDesc: scopeDesc, GrantedAt: now, ActorID: u.ID, ActorName: u.Nickname, Version: ver, UpdatedAt: now,
		}
	}
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(`UPDATE patients SET consent_status='granted', updated_at=? WHERE id=?`, now, patientID)
	s.writeAuditTx(tx, "consent", c.ID, "grant", u, nil, c, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &c, nil
}

func (s *Service) RevokeConsent(u *model.User, consentID, reason, reqID string) (*model.Consent, error) {
	if !u.Permissions.ManageConsents {
		return nil, errForbidden("forbidden", "Consent management permission required")
	}
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, errBad("reason_required", "Revocation reason is required")
	}
	now := s.NowUTC()

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var c model.Consent
	err = tx.QueryRow(
		`SELECT c.id, c.patient_id, p.patient_code, c.consent_type, c.status, c.scope_desc,
		 c.granted_at, c.revoked_at, c.revoke_reason, c.actor_id, c.actor_name, c.version, c.created_at, c.updated_at
		 FROM consents c JOIN patients p ON p.id = c.patient_id WHERE c.id = ?`, consentID,
	).Scan(
		&c.ID, &c.PatientID, &c.PatientCode, &c.ConsentType, &c.Status, &c.ScopeDesc,
		&c.GrantedAt, &c.RevokedAt, &c.RevokeReason, &c.ActorID, &c.ActorName, &c.Version, &c.CreatedAt, &c.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("consent_not_found", "Consent record not found")
	}
	if err != nil {
		return nil, err
	}
	before := c
	c.Status = "revoked"
	c.RevokedAt = now
	c.RevokeReason = reason
	c.ActorID = u.ID
	c.ActorName = u.Nickname
	c.Version++
	c.UpdatedAt = now

	_, err = tx.Exec(
		`UPDATE consents SET status='revoked', revoked_at=?, revoke_reason=?, actor_id=?, actor_name=?, version=?, updated_at=? WHERE id=?`,
		c.RevokedAt, c.RevokeReason, c.ActorID, c.ActorName, c.Version, c.UpdatedAt, c.ID,
	)
	if err != nil {
		return nil, err
	}

	// Update patient summary consent status if any critical consent is revoked
	var revokedCount int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM consents WHERE patient_id = ? AND status = 'revoked'`, c.PatientID).Scan(&revokedCount)
	if revokedCount > 0 {
		_, _ = tx.Exec(`UPDATE patients SET consent_status='revoked', updated_at=? WHERE id=?`, now, c.PatientID)
	}
	s.writeAuditTx(tx, "consent", c.ID, "revoke", u, before, c, reason, reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &c, nil
}

// ==================== Appointments ====================

func (s *Service) ListAppointments(u *model.User, date, department, providerID, status, patientQuery string) ([]model.Appointment, error) {
	q := `SELECT a.id, a.appointment_no, a.patient_id, p.patient_code, p.full_name, p.masked_name, p.phone_last4,
	      a.provider_id, pr.name, a.slot_id, a.department, pr.room_label, a.visit_type,
	      a.scheduled_date, a.scheduled_start, a.scheduled_end, a.status,
	      a.billing_status_ref, a.billing_external_ref, a.rescheduled_from_id, a.cancel_reason,
	      a.policy_penalty_flag, a.notes_operational,
	      COALESCE(c.id, ''), COALESCE(c.queue_ticket, ''),
	      COALESCE(e.id, ''), COALESCE(e.status, ''),
	      a.version, a.created_by, a.created_at, a.updated_at
	      FROM appointments a
	      JOIN patients p ON p.id = a.patient_id
	      JOIN providers pr ON pr.id = a.provider_id
	      LEFT JOIN checkins c ON c.appointment_id = a.id
	      LEFT JOIN encounters e ON e.appointment_id = a.id
	      WHERE 1=1`
	var args []any
	if date != "" && date != "all" {
		q += ` AND a.scheduled_date = ?`
		args = append(args, date)
	}
	if department != "" && department != "all" {
		q += ` AND a.department = ?`
		args = append(args, department)
	}
	if providerID != "" && providerID != "all" {
		q += ` AND a.provider_id = ?`
		args = append(args, providerID)
	}
	if status != "" && status != "all" {
		q += ` AND a.status = ?`
		args = append(args, status)
	}
	// Authorized patient lookup: strictly by appointment_no, patient_code, or phone_last4
	if pq := strings.TrimSpace(patientQuery); pq != "" {
		like := "%" + strings.ToUpper(pq) + "%"
		q += ` AND (UPPER(a.appointment_no) LIKE ? OR UPPER(p.patient_code) LIKE ? OR p.phone_last4 = ?)`
		args = append(args, like, like, pq)
	}
	q += ` ORDER BY a.scheduled_date ASC, a.scheduled_start ASC, a.created_at DESC LIMIT 300`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Appointment, 0)
	for rows.Next() {
		var a model.Appointment
		var penalty int
		if err := rows.Scan(
			&a.ID, &a.AppointmentNo, &a.PatientID, &a.PatientCode, &a.PatientName, &a.PatientMaskedName, &a.PatientPhoneLast4,
			&a.ProviderID, &a.ProviderName, &a.SlotID, &a.Department, &a.RoomLabel, &a.VisitType,
			&a.ScheduledDate, &a.ScheduledStart, &a.ScheduledEnd, &a.Status,
			&a.BillingStatusRef, &a.BillingExternalRef, &a.RescheduledFromID, &a.CancelReason,
			&penalty, &a.NotesOperational,
			&a.CheckinID, &a.QueueTicket,
			&a.EncounterID, &a.EncounterStatus,
			&a.Version, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt,
		); err != nil {
			return nil, err
		}
		a.PolicyPenaltyFlag = penalty == 1
		if !u.Permissions.OperationalWrite && !u.Permissions.ClinicalRead {
			a.PatientName = ""
		}
		list = append(list, a)
	}
	return list, nil
}

type CreateAppointmentInput struct {
	PatientID        string `json:"patient_id"`
	SlotID           string `json:"slot_id"`
	VisitType        string `json:"visit_type"`
	NotesOperational string `json:"notes_operational"`
	AutoConfirm      bool   `json:"auto_confirm"`
}

func (s *Service) CreateAppointment(u *model.User, in CreateAppointmentInput, idempKey, reqID string) (*model.Appointment, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	if in.PatientID == "" || in.SlotID == "" {
		return nil, errBad("invalid_appointment", "patient_id and slot_id are required")
	}
	visitType := in.VisitType
	if visitType != "initial" && visitType != "followup" {
		visitType = "initial"
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Verify patient exists
	var pCode, pName, pMasked, pLast4 string
	err = tx.QueryRow(`SELECT patient_code, full_name, masked_name, phone_last4 FROM patients WHERE id = ?`, in.PatientID).
		Scan(&pCode, &pName, &pMasked, &pLast4)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("patient_not_found", "Patient not found")
	}
	if err != nil {
		return nil, err
	}

	// Verify slot and capacity invariant atomically
	var providerID, dept, slotDate, startTime, endTime, slotVisitType, slotStatus string
	var capacity, booked, held, available int
	err = tx.QueryRow(
		`SELECT provider_id, department, slot_date, start_time, end_time, visit_type, capacity, booked, held, available, status
		 FROM slots WHERE id = ?`, in.SlotID,
	).Scan(&providerID, &dept, &slotDate, &startTime, &endTime, &slotVisitType, &capacity, &booked, &held, &available, &slotStatus)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("slot_not_found", "Slot not found")
	}
	if err != nil {
		return nil, err
	}
	if slotStatus == "closed" {
		return nil, errConflict("slot_closed", "Selected slot is closed")
	}
	if slotVisitType != "any" && slotVisitType != visitType {
		return nil, errBad("visit_type_mismatch", "Slot only accepts "+slotVisitType+" visits")
	}
	if available <= 0 {
		return nil, errConflict("slot_full", "Selected slot has no remaining capacity")
	}

	// Verify provider license & status
	var provName, roomLabel, provStatus, licenseValid string
	err = tx.QueryRow(`SELECT name, room_label, status, license_valid_until FROM providers WHERE id = ?`, providerID).
		Scan(&provName, &roomLabel, &provStatus, &licenseValid)
	if err != nil {
		return nil, err
	}
	if provStatus != "active" {
		return nil, errConflict("provider_inactive", "Provider is currently inactive")
	}
	if licenseValid != "" && licenseValid < slotDate {
		return nil, errConflict("provider_license_expired", "Provider qualification is expired for this date")
	}

	// Prevent same patient double-booking overlapping time
	var conflictAppt string
	err = tx.QueryRow(
		`SELECT id FROM appointments
		 WHERE patient_id = ? AND scheduled_date = ? AND status NOT IN ('cancelled','no_show','rescheduled')
		   AND scheduled_start < ? AND scheduled_end > ? LIMIT 1`,
		in.PatientID, slotDate, endTime, startTime,
	).Scan(&conflictAppt)
	if err == nil {
		return nil, errConflict("patient_overlap", "Patient already has an active appointment in this time window")
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	// Atomic slot decrement with invariant check
	now := s.NowUTC()
	newBooked := booked + 1
	newAvail := available - 1
	newSlotStatus := slotStatus
	if newAvail == 0 {
		newSlotStatus = "full"
	}
	res, err := tx.Exec(
		`UPDATE slots SET booked = ?, available = ?, status = ?, version = version + 1, updated_at = ?
		 WHERE id = ? AND available = ? AND booked = ? AND capacity = ? + held + ?`,
		newBooked, newAvail, newSlotStatus, now, in.SlotID, available, booked, newBooked, newAvail,
	)
	if err != nil {
		return nil, err
	}
	affected, _ := res.RowsAffected()
	if affected != 1 {
		return nil, errConflict("slot_race_conflict", "Slot capacity changed concurrently; please retry")
	}

	status := "requested"
	if in.AutoConfirm {
		status = "confirmed"
	}
	apptNo := fmt.Sprintf("AP-%s-%s", strings.ReplaceAll(slotDate[2:], "-", ""), strings.ToUpper(RandomHex(2)))
	appt := &model.Appointment{
		ID:                "apt_" + uuid.NewString()[:12],
		AppointmentNo:     apptNo,
		PatientID:         in.PatientID,
		PatientCode:       pCode,
		PatientName:       pName,
		PatientMaskedName: pMasked,
		PatientPhoneLast4: pLast4,
		ProviderID:        providerID,
		ProviderName:      provName,
		SlotID:            in.SlotID,
		Department:        dept,
		RoomLabel:         roomLabel,
		VisitType:         visitType,
		ScheduledDate:     slotDate,
		ScheduledStart:    startTime,
		ScheduledEnd:      endTime,
		Status:            status,
		BillingStatusRef:  "unbilled",
		NotesOperational:  strings.TrimSpace(in.NotesOperational),
		Version:           1,
		CreatedBy:         u.ID,
		CreatedAt:         now,
		UpdatedAt:         now,
	}

	_, err = tx.Exec(
		`INSERT INTO appointments(id, appointment_no, patient_id, provider_id, slot_id, department, visit_type,
		 scheduled_date, scheduled_start, scheduled_end, status, billing_status_ref, notes_operational,
		 idempotency_key, version, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unbilled', ?, ?, 1, ?, ?, ?)`,
		appt.ID, appt.AppointmentNo, appt.PatientID, appt.ProviderID, appt.SlotID, appt.Department, appt.VisitType,
		appt.ScheduledDate, appt.ScheduledStart, appt.ScheduledEnd, appt.Status, appt.NotesOperational,
		idempKey, appt.CreatedBy, appt.CreatedAt, appt.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	s.writeAuditTx(tx, "appointment", appt.ID, "create", u, nil, map[string]any{
		"appointment_no": appt.AppointmentNo,
		"slot_id":        appt.SlotID,
		"status":         appt.Status,
		"patient_code":   appt.PatientCode,
	}, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return appt, nil
}

func (s *Service) ConfirmAppointment(u *model.User, id, reqID string) (*model.Appointment, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var status string
	var ver int
	err = tx.QueryRow(`SELECT status, version FROM appointments WHERE id = ?`, id).Scan(&status, &ver)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("appointment_not_found", "Appointment not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "requested" {
		return nil, errConflict("invalid_transition", "Only requested appointments can be confirmed (current: "+status+")")
	}
	now := s.NowUTC()
	_, err = tx.Exec(`UPDATE appointments SET status='confirmed', version=version+1, updated_at=? WHERE id=?`, now, id)
	if err != nil {
		return nil, err
	}
	s.writeAuditTx(tx, "appointment", id, "confirm", u, map[string]any{"status": status}, map[string]any{"status": "confirmed"}, "", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetAppointmentByID(u, id)
}

func (s *Service) CancelAppointment(u *model.User, id, reason, reqID string) (*model.Appointment, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	reason = strings.TrimSpace(reason)
	if reason == "" {
		reason = "患者或前台申请取消"
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var status, slotID, schedDate, schedStart, providerID string
	err = tx.QueryRow(
		`SELECT status, slot_id, scheduled_date, scheduled_start, provider_id FROM appointments WHERE id = ?`, id,
	).Scan(&status, &slotID, &schedDate, &schedStart, &providerID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("appointment_not_found", "Appointment not found")
	}
	if err != nil {
		return nil, err
	}
	if status == "completed" || status == "cancelled" || status == "rescheduled" || status == "in_progress" {
		return nil, errConflict("invalid_transition", "Cannot cancel appointment in status: "+status)
	}

	// Evaluate late-cancellation policy flag
	var cancelHrs int
	_ = tx.QueryRow(`SELECT cancel_policy_hours FROM providers WHERE id = ?`, providerID).Scan(&cancelHrs)
	penalty := false
	if parsed, err := time.ParseInLocation("2006-01-02 15:04", schedDate+" "+schedStart, s.loc); err == nil {
		if time.Until(parsed) < time.Duration(cancelHrs)*time.Hour {
			penalty = true
		}
	}

	now := s.NowUTC()
	// Release slot capacity while preserving original appointment record
	_, err = tx.Exec(
		`UPDATE slots
		 SET booked = booked - 1,
		     available = available + 1,
		     status = CASE WHEN status = 'full' THEN 'open' ELSE status END,
		     version = version + 1,
		     updated_at = ?
		 WHERE id = ? AND booked > 0`,
		now, slotID,
	)
	if err != nil {
		return nil, err
	}

	_, err = tx.Exec(
		`UPDATE appointments SET status='cancelled', cancel_reason=?, policy_penalty_flag=?, version=version+1, updated_at=? WHERE id=?`,
		reason, boolToInt(penalty), now, id,
	)
	if err != nil {
		return nil, err
	}

	// If already checked in, mark queue entry as left
	_, _ = tx.Exec(`UPDATE checkins SET queue_status='left', updated_at=? WHERE appointment_id=? AND queue_status IN ('waiting','called','passed')`, now, id)

	s.writeAuditTx(tx, "appointment", id, "cancel", u, map[string]any{"status": status}, map[string]any{
		"status":              "cancelled",
		"slot_released":       slotID,
		"policy_penalty_flag": penalty,
	}, reason, reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetAppointmentByID(u, id)
}

func (s *Service) MarkNoShow(u *model.User, id, reason, reqID string) (*model.Appointment, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	if strings.TrimSpace(reason) == "" {
		reason = "超过迟到宽限未到院签到"
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var status string
	err = tx.QueryRow(`SELECT status FROM appointments WHERE id = ?`, id).Scan(&status)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("appointment_not_found", "Appointment not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "requested" && status != "confirmed" && status != "checked_in" {
		return nil, errConflict("invalid_transition", "Cannot mark no-show from status: "+status)
	}
	now := s.NowUTC()
	_, err = tx.Exec(`UPDATE appointments SET status='no_show', cancel_reason=?, policy_penalty_flag=1, version=version+1, updated_at=? WHERE id=?`, reason, now, id)
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(`UPDATE checkins SET queue_status='left', updated_at=? WHERE appointment_id=?`, now, id)
	s.writeAuditTx(tx, "appointment", id, "no_show", u, map[string]any{"status": status}, map[string]any{"status": "no_show"}, reason, reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetAppointmentByID(u, id)
}

func (s *Service) RescheduleAppointment(u *model.User, id, newSlotID, reason, reqID string) (*model.Appointment, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	if newSlotID == "" {
		return nil, errBad("slot_required", "new_slot_id is required")
	}
	if strings.TrimSpace(reason) == "" {
		reason = "协商改约至新时段"
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var oldStatus, oldSlotID, patientID, visitType, notesOp string
	err = tx.QueryRow(
		`SELECT status, slot_id, patient_id, visit_type, notes_operational FROM appointments WHERE id = ?`, id,
	).Scan(&oldStatus, &oldSlotID, &patientID, &visitType, &notesOp)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("appointment_not_found", "Appointment not found")
	}
	if err != nil {
		return nil, err
	}
	if oldStatus == "completed" || oldStatus == "cancelled" || oldStatus == "rescheduled" || oldStatus == "in_progress" {
		return nil, errConflict("invalid_transition", "Cannot reschedule appointment in status: "+oldStatus)
	}
	if oldSlotID == newSlotID {
		return nil, errBad("same_slot", "New slot must differ from current slot")
	}

	// Check new slot availability
	var newProvID, newDept, newDate, newStart, newEnd, newSlotStatus string
	var newBooked, newAvail int
	err = tx.QueryRow(
		`SELECT provider_id, department, slot_date, start_time, end_time, booked, available, status FROM slots WHERE id = ?`,
		newSlotID,
	).Scan(&newProvID, &newDept, &newDate, &newStart, &newEnd, &newBooked, &newAvail, &newSlotStatus)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("slot_not_found", "Target slot not found")
	}
	if err != nil {
		return nil, err
	}
	if newSlotStatus == "closed" || newAvail <= 0 {
		return nil, errConflict("slot_unavailable", "Target slot has no available capacity")
	}

	now := s.NowUTC()
	// Release old slot, preserve old appointment as rescheduled (history intact!)
	_, err = tx.Exec(
		`UPDATE slots SET booked = booked - 1, available = available + 1,
		 status = CASE WHEN status = 'full' THEN 'open' ELSE status END, version = version + 1, updated_at = ?
		 WHERE id = ? AND booked > 0`, now, oldSlotID,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`UPDATE appointments SET status='rescheduled', cancel_reason=?, version=version+1, updated_at=? WHERE id=?`,
		reason, now, id,
	)
	if err != nil {
		return nil, err
	}

	// Reserve new slot
	_, err = tx.Exec(
		`UPDATE slots SET booked = booked + 1, available = available - 1,
		 status = CASE WHEN available - 1 = 0 THEN 'full' ELSE status END, version = version + 1, updated_at = ?
		 WHERE id = ? AND available > 0`, now, newSlotID,
	)
	if err != nil {
		return nil, err
	}

	newID := "apt_" + uuid.NewString()[:12]
	newNo := fmt.Sprintf("AP-%s-%s", strings.ReplaceAll(newDate[2:], "-", ""), strings.ToUpper(RandomHex(2)))
	_, err = tx.Exec(
		`INSERT INTO appointments(id, appointment_no, patient_id, provider_id, slot_id, department, visit_type,
		 scheduled_date, scheduled_start, scheduled_end, status, billing_status_ref, rescheduled_from_id,
		 notes_operational, version, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', 'unbilled', ?, ?, 1, ?, ?, ?)`,
		newID, newNo, patientID, newProvID, newSlotID, newDept, visitType,
		newDate, newStart, newEnd, id, notesOp, u.ID, now, now,
	)
	if err != nil {
		return nil, err
	}

	s.writeAuditTx(tx, "appointment", newID, "reschedule", u, map[string]any{
		"from_appointment_id": id,
		"old_slot_id":         oldSlotID,
	}, map[string]any{
		"new_appointment_id": newID,
		"new_slot_id":        newSlotID,
	}, reason, reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetAppointmentByID(u, newID)
}

func (s *Service) UpdateBillingRef(u *model.User, apptID, statusRef, externalRef, reqID string) (*model.Appointment, error) {
	if !u.Permissions.OperationalWrite {
		return nil, errForbidden("forbidden", "Operational write permission required")
	}
	switch statusRef {
	case "unbilled", "pending_external", "paid_external", "refunded_external":
	default:
		return nil, errBad("invalid_billing_ref", "Billing status reference must be unbilled/pending_external/paid_external/refunded_external")
	}
	now := s.NowUTC()
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var curRef string
	err = tx.QueryRow(`SELECT billing_status_ref FROM appointments WHERE id = ?`, apptID).Scan(&curRef)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("appointment_not_found", "Appointment not found")
	}
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`UPDATE appointments SET billing_status_ref=?, billing_external_ref=?, version=version+1, updated_at=? WHERE id=?`,
		statusRef, strings.TrimSpace(externalRef), now, apptID,
	)
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(
		`UPDATE encounters SET billing_status_ref=?, billing_external_ref=?, updated_at=? WHERE appointment_id=?`,
		statusRef, strings.TrimSpace(externalRef), now, apptID,
	)
	s.writeAuditTx(tx, "appointment", apptID, "billing_ref_sync", u,
		map[string]any{"billing_status_ref": curRef},
		map[string]any{"billing_status_ref": statusRef, "billing_external_ref": strings.TrimSpace(externalRef)},
		"external_billing_reference_only", reqID,
	)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetAppointmentByID(u, apptID)
}

func (s *Service) GetAppointmentByID(u *model.User, id string) (*model.Appointment, error) {
	var a model.Appointment
	var penalty int
	err := s.db.QueryRow(
		`SELECT a.id, a.appointment_no, a.patient_id, p.patient_code, p.full_name, p.masked_name, p.phone_last4,
		 a.provider_id, pr.name, a.slot_id, a.department, pr.room_label, a.visit_type,
		 a.scheduled_date, a.scheduled_start, a.scheduled_end, a.status,
		 a.billing_status_ref, a.billing_external_ref, a.rescheduled_from_id, a.cancel_reason,
		 a.policy_penalty_flag, a.notes_operational,
		 COALESCE(c.id, ''), COALESCE(c.queue_ticket, ''),
		 COALESCE(e.id, ''), COALESCE(e.status, ''),
		 a.version, a.created_by, a.created_at, a.updated_at
		 FROM appointments a
		 JOIN patients p ON p.id = a.patient_id
		 JOIN providers pr ON pr.id = a.provider_id
		 LEFT JOIN checkins c ON c.appointment_id = a.id
		 LEFT JOIN encounters e ON e.appointment_id = a.id
		 WHERE a.id = ?`, id,
	).Scan(
		&a.ID, &a.AppointmentNo, &a.PatientID, &a.PatientCode, &a.PatientName, &a.PatientMaskedName, &a.PatientPhoneLast4,
		&a.ProviderID, &a.ProviderName, &a.SlotID, &a.Department, &a.RoomLabel, &a.VisitType,
		&a.ScheduledDate, &a.ScheduledStart, &a.ScheduledEnd, &a.Status,
		&a.BillingStatusRef, &a.BillingExternalRef, &a.RescheduledFromID, &a.CancelReason,
		&penalty, &a.NotesOperational,
		&a.CheckinID, &a.QueueTicket,
		&a.EncounterID, &a.EncounterStatus,
		&a.Version, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("appointment_not_found", "Appointment not found")
	}
	if err != nil {
		return nil, err
	}
	a.PolicyPenaltyFlag = penalty == 1
	if u != nil && !u.Permissions.OperationalWrite && !u.Permissions.ClinicalRead {
		a.PatientName = ""
	}
	return &a, nil
}
