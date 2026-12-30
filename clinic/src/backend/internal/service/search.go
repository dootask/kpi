package service

import (
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/clinic/internal/model"
)

var (
	reChineseID18  = regexp.MustCompile(`\b\d{6}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b`)
	reChineseID15  = regexp.MustCompile(`\b\d{15}\b`)
	reMobilePhone  = regexp.MustCompile(`\b1[3-9]\d{9}\b`)
	reLongDigits   = regexp.MustCompile(`\b\d{8,18}\b`)
	reEmailAddress = regexp.MustCompile(`[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}`)
	reMultiSpace   = regexp.MustCompile(`\s+`)
)

// SafeMaskedPatientName guarantees patient names in search outputs are always masked.
func SafeMaskedPatientName(maskedName, fullName string) string {
	m := strings.TrimSpace(maskedName)
	f := strings.TrimSpace(fullName)
	if m != "" && strings.Contains(m, "*") && (f == "" || m != f) {
		return m
	}
	if f != "" {
		return MaskName(f)
	}
	if m != "" {
		return MaskName(m)
	}
	return "***"
}

// SafeMaskedPhone guarantees phone numbers in search outputs are masked (e.g., 138****6182).
func SafeMaskedPhone(phoneMasked, phoneLast4 string) string {
	pm := strings.TrimSpace(phoneMasked)
	l4 := strings.TrimSpace(phoneLast4)
	if pm != "" && strings.Contains(pm, "****") && !reLongDigits.MatchString(pm) && !reMobilePhone.MatchString(pm) {
		return pm
	}
	if pm != "" {
		_, masked := MaskPhone(pm)
		return masked
	}
	if l4 != "" {
		if len(l4) > 4 {
			l4 = l4[len(l4)-4:]
		}
		return "****" + l4
	}
	return ""
}

// SanitizeSearchText converts text to single-line plain text and defensively masks
// any raw phone numbers, national ID numbers, or email addresses.
func SanitizeSearchText(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	s = reChineseID18.ReplaceAllStringFunc(s, func(m string) string {
		return m[:4] + "**********" + m[len(m)-4:]
	})
	s = reChineseID15.ReplaceAllStringFunc(s, func(m string) string {
		return m[:4] + "*******" + m[len(m)-4:]
	})
	s = reMobilePhone.ReplaceAllStringFunc(s, func(m string) string {
		return m[:3] + "****" + m[len(m)-4:]
	})
	s = reLongDigits.ReplaceAllStringFunc(s, func(m string) string {
		if len(m) >= 8 {
			return m[:3] + "****" + m[len(m)-4:]
		}
		return m
	})
	s = reEmailAddress.ReplaceAllStringFunc(s, func(m string) string {
		at := strings.IndexByte(m, '@')
		if at <= 1 {
			return "***" + m[at:]
		}
		return m[:1] + "***" + m[at:]
	})
	s = reMultiSpace.ReplaceAllString(s, " ")
	return strings.TrimSpace(s)
}

func (s *Service) formatActivity(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.In(s.loc).Format("2006-01-02 15:04:05")
	}
	return raw
}

func trLabel(isEN bool, en, zh string) string {
	if isEN {
		return en
	}
	return zh
}

func appointmentStatusMeta(status string, isEN bool) (string, string) {
	switch status {
	case "requested":
		return trLabel(isEN, "Requested", "待确认"), "warning"
	case "confirmed":
		return trLabel(isEN, "Confirmed", "已确认"), "info"
	case "checked_in":
		return trLabel(isEN, "Checked In", "已签到"), "info"
	case "in_progress":
		return trLabel(isEN, "In Consultation", "接诊中"), "warning"
	case "completed":
		return trLabel(isEN, "Completed", "已完成"), "success"
	case "cancelled":
		return trLabel(isEN, "Cancelled", "已取消"), "muted"
	case "no_show":
		return trLabel(isEN, "No-Show", "爽约"), "danger"
	case "rescheduled":
		return trLabel(isEN, "Rescheduled", "已改约"), "muted"
	default:
		return status, "muted"
	}
}

func encounterStatusMeta(status string, isEN bool) (string, string) {
	switch status {
	case "draft":
		return trLabel(isEN, "Draft", "草稿"), "warning"
	case "signed":
		return trLabel(isEN, "Signed", "已签署"), "success"
	case "amended":
		return trLabel(isEN, "Amended", "已修订"), "info"
	default:
		return status, "muted"
	}
}

func genderLabel(gender string, isEN bool) string {
	switch gender {
	case "male":
		return trLabel(isEN, "Male", "男")
	case "female":
		return trLabel(isEN, "Female", "女")
	case "other":
		return trLabel(isEN, "Other", "其他")
	default:
		return trLabel(isEN, "Unknown", "未知")
	}
}

func extractDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

type rankedSearchEntry struct {
	entry    model.UnifiedSearchEntry
	rank     int // lower is higher priority (0=exact code/ticket match, 1..4 by entity type)
	sortTime string
}

// UnifiedSearch implements §1.5 federated search with strict RBAC scoping and PII/PHI masking.
// - Operational staff (admin/doctor/nurse/frontdesk): Appointments, Patients (masked), Providers.
// - Clinical staff (admin/doctor/nurse with ClinicalRead): also Encounters (metadata only, NO raw notes/diagnosis).
// - Restricted viewer / patient_self (!OperationalWrite && !ClinicalRead): Providers directory ONLY.
func (s *Service) UnifiedSearch(u *model.User, term string, limit, offset int, isEN bool) (model.UnifiedSearchResponse, error) {
	if u == nil {
		return model.UnifiedSearchResponse{}, errForbidden("unauthorized", "Authentication required")
	}
	resp := model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}

	term = strings.TrimSpace(term)
	if term == "" {
		return resp, nil
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	termLower := strings.ToLower(term)
	likePattern := "%" + termLower + "%"
	digits := extractDigits(term)
	maskedPhoneTerm := ""
	if len(digits) >= 7 {
		_, maskedPhoneTerm = MaskPhone(digits)
	}

	canViewOperational := u.Permissions.OperationalWrite || u.Permissions.ClinicalRead
	canViewClinical := u.Permissions.ClinicalRead

	var ranked []rankedSearchEntry

	// 1. Appointments (operational & clinical staff only)
	if canViewOperational {
		rows, err := s.db.Query(
			`SELECT a.id, a.appointment_no, a.patient_id, p.patient_code, p.full_name, p.masked_name,
			        p.phone_last4, p.phone_masked, a.provider_id, pr.name, a.department, pr.room_label,
			        a.scheduled_date, a.scheduled_start, a.scheduled_end, a.status,
			        COALESCE(c.queue_ticket, ''), a.updated_at
			 FROM appointments a
			 JOIN patients p ON p.id = a.patient_id
			 JOIN providers pr ON pr.id = a.provider_id
			 LEFT JOIN checkins c ON c.appointment_id = a.id
			 WHERE LOWER(a.appointment_no) LIKE ?
			    OR LOWER(p.patient_code) LIKE ?
			    OR LOWER(p.phone_last4) LIKE ?
			    OR LOWER(p.phone_masked) LIKE ?
			    OR (? != '' AND LOWER(p.phone_masked) = LOWER(?))
			    OR LOWER(p.masked_name) LIKE ?
			    OR LOWER(p.full_name) LIKE ?
			    OR LOWER(pr.name) LIKE ?
			    OR LOWER(a.department) LIKE ?
			    OR LOWER(pr.room_label) LIKE ?
			    OR LOWER(a.scheduled_date) LIKE ?
			    OR LOWER(COALESCE(c.queue_ticket, '')) LIKE ?
			 ORDER BY a.scheduled_date DESC, a.scheduled_start DESC, a.updated_at DESC
			 LIMIT 100`,
			likePattern, likePattern, likePattern, likePattern,
			maskedPhoneTerm, maskedPhoneTerm,
			likePattern, likePattern, likePattern, likePattern, likePattern, likePattern, likePattern,
		)
		if err != nil {
			return resp, err
		}
		for rows.Next() {
			var id, apptNo, patID, patCode, patFull, patMasked, phoneLast4, phoneMasked string
			var provID, provName, dept, roomLabel, schedDate, schedStart, schedEnd, status, ticket, updatedAt string
			if err := rows.Scan(
				&id, &apptNo, &patID, &patCode, &patFull, &patMasked,
				&phoneLast4, &phoneMasked, &provID, &provName, &dept, &roomLabel,
				&schedDate, &schedStart, &schedEnd, &status, &ticket, &updatedAt,
			); err != nil {
				rows.Close()
				return resp, err
			}
			displayName := SafeMaskedPatientName(patMasked, patFull)
			displayPhone := SafeMaskedPhone(phoneMasked, phoneLast4)

			descParts := []string{
				dept,
				provName,
				fmt.Sprintf("%s %s-%s", schedDate, schedStart, schedEnd),
				fmt.Sprintf("%s %s", trLabel(isEN, "Patient", "患者"), patCode),
			}
			if displayPhone != "" {
				descParts = append(descParts, fmt.Sprintf("%s %s", trLabel(isEN, "Phone", "手机"), displayPhone))
			}
			if ticket != "" {
				descParts = append(descParts, fmt.Sprintf("%s %s", trLabel(isEN, "Ticket", "候诊号"), ticket))
			}

			stName, stTone := appointmentStatusMeta(status, isEN)
			tags := []model.UnifiedSearchTag{
				{Name: trLabel(isEN, "Appointment", "预约"), Tone: "info"},
				{Name: stName, Tone: stTone},
			}
			if dept != "" && len(tags) < 3 {
				tags = append(tags, model.UnifiedSearchTag{Name: dept, Tone: "muted"})
			}

			rank := 10
			if strings.EqualFold(apptNo, term) || (ticket != "" && strings.EqualFold(ticket, term)) {
				rank = 0
			}
			ranked = append(ranked, rankedSearchEntry{
				entry: model.UnifiedSearchEntry{
					ID:       "apt:" + id,
					Title:    SanitizeSearchText(fmt.Sprintf("%s · %s", apptNo, displayName)),
					Desc:     SanitizeSearchText(strings.Join(descParts, " · ")),
					Activity: s.formatActivity(updatedAt),
					Icon:     "",
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":            "schedule",
							"appointment_id": id,
							"appointment_no": apptNo,
						},
					},
				},
				rank:     rank,
				sortTime: updatedAt,
			})
		}
		rows.Close()
	}

	// 2. Patient records (operational & clinical staff only; NEVER expose full_name, raw phone, id_doc, birth_date, allergy)
	if canViewOperational {
		rows, err := s.db.Query(
			`SELECT id, patient_code, full_name, masked_name, gender, phone_last4, phone_masked,
			        consent_status, updated_at
			 FROM patients
			 WHERE LOWER(patient_code) LIKE ?
			    OR LOWER(phone_last4) LIKE ?
			    OR LOWER(phone_masked) LIKE ?
			    OR (? != '' AND LOWER(phone_masked) = LOWER(?))
			    OR LOWER(masked_name) LIKE ?
			    OR LOWER(full_name) LIKE ?
			 ORDER BY updated_at DESC, patient_code ASC
			 LIMIT 100`,
			likePattern, likePattern, likePattern,
			maskedPhoneTerm, maskedPhoneTerm,
			likePattern, likePattern,
		)
		if err != nil {
			return resp, err
		}
		for rows.Next() {
			var id, code, fullName, maskedName, gender, phoneLast4, phoneMasked, consentStatus, updatedAt string
			if err := rows.Scan(
				&id, &code, &fullName, &maskedName, &gender, &phoneLast4, &phoneMasked,
				&consentStatus, &updatedAt,
			); err != nil {
				rows.Close()
				return resp, err
			}
			displayName := SafeMaskedPatientName(maskedName, fullName)
			displayPhone := SafeMaskedPhone(phoneMasked, phoneLast4)

			consentText := trLabel(isEN, "Granted", "已授权")
			consentTag := model.UnifiedSearchTag{Name: trLabel(isEN, "Consented", "已授权"), Tone: "success"}
			if consentStatus == "revoked" {
				consentText = trLabel(isEN, "Revoked", "已撤回")
				consentTag = model.UnifiedSearchTag{Name: trLabel(isEN, "Consent Revoked", "已撤回同意"), Tone: "danger"}
			}

			var descParts []string
			if displayPhone != "" {
				descParts = append(descParts, fmt.Sprintf("%s %s", trLabel(isEN, "Phone", "手机"), displayPhone))
			}
			descParts = append(descParts, fmt.Sprintf("%s %s", trLabel(isEN, "Gender", "性别"), genderLabel(gender, isEN)))
			descParts = append(descParts, fmt.Sprintf("%s %s", trLabel(isEN, "Consent", "知情同意"), consentText))

			tags := []model.UnifiedSearchTag{
				{Name: trLabel(isEN, "Patient", "患者档案"), Tone: "info"},
				consentTag,
			}

			rank := 20
			if strings.EqualFold(code, term) {
				rank = 1
			}
			ranked = append(ranked, rankedSearchEntry{
				entry: model.UnifiedSearchEntry{
					ID:       "pat:" + id,
					Title:    SanitizeSearchText(fmt.Sprintf("%s · %s", code, displayName)),
					Desc:     SanitizeSearchText(strings.Join(descParts, " · ")),
					Activity: s.formatActivity(updatedAt),
					Icon:     "",
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":          "schedule",
							"patient_id":   id,
							"patient_code": code,
						},
					},
				},
				rank:     rank,
				sortTime: updatedAt,
			})
		}
		rows.Close()
	}

	// 3. Clinical Encounters (STRICTLY gated by ClinicalRead; NEVER expose diagnosis/clinical notes/vitals in search snippets)
	if canViewClinical {
		rows, err := s.db.Query(
			`SELECT e.id, e.encounter_no, a.appointment_no, p.patient_code, p.full_name, p.masked_name,
			        pr.name, e.department, e.status, e.current_version,
			        COALESCE(c.queue_ticket, ''), e.updated_at
			 FROM encounters e
			 JOIN appointments a ON a.id = e.appointment_id
			 JOIN patients p ON p.id = e.patient_id
			 JOIN providers pr ON pr.id = e.provider_id
			 LEFT JOIN checkins c ON c.id = e.checkin_id
			 WHERE LOWER(e.encounter_no) LIKE ?
			    OR LOWER(a.appointment_no) LIKE ?
			    OR LOWER(p.patient_code) LIKE ?
			    OR LOWER(p.masked_name) LIKE ?
			    OR LOWER(p.full_name) LIKE ?
			    OR LOWER(pr.name) LIKE ?
			    OR LOWER(e.department) LIKE ?
			    OR LOWER(COALESCE(c.queue_ticket, '')) LIKE ?
			 ORDER BY e.updated_at DESC
			 LIMIT 100`,
			likePattern, likePattern, likePattern, likePattern, likePattern, likePattern, likePattern, likePattern,
		)
		if err != nil {
			return resp, err
		}
		for rows.Next() {
			var id, encNo, apptNo, patCode, patFull, patMasked, provName, dept, status, ticket, updatedAt string
			var curVer int
			if err := rows.Scan(
				&id, &encNo, &apptNo, &patCode, &patFull, &patMasked,
				&provName, &dept, &status, &curVer, &ticket, &updatedAt,
			); err != nil {
				rows.Close()
				return resp, err
			}
			displayName := SafeMaskedPatientName(patMasked, patFull)
			descParts := []string{
				dept,
				provName,
				fmt.Sprintf("%s %s", trLabel(isEN, "Appt", "预约"), apptNo),
				fmt.Sprintf("%s %s", trLabel(isEN, "Patient", "患者"), patCode),
				fmt.Sprintf("v%d", curVer),
			}
			stName, stTone := encounterStatusMeta(status, isEN)
			tags := []model.UnifiedSearchTag{
				{Name: trLabel(isEN, "Encounter", "接诊病历"), Tone: "info"},
				{Name: stName, Tone: stTone},
			}
			if dept != "" && len(tags) < 3 {
				tags = append(tags, model.UnifiedSearchTag{Name: dept, Tone: "muted"})
			}

			rank := 30
			if strings.EqualFold(encNo, term) {
				rank = 2
			}
			ranked = append(ranked, rankedSearchEntry{
				entry: model.UnifiedSearchEntry{
					ID:       "enc:" + id,
					Title:    SanitizeSearchText(fmt.Sprintf("%s · %s", encNo, displayName)),
					Desc:     SanitizeSearchText(strings.Join(descParts, " · ")),
					Activity: s.formatActivity(updatedAt),
					Icon:     "",
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":          "encounters",
							"encounter_id": id,
						},
					},
				},
				rank:     rank,
				sortTime: updatedAt,
			})
		}
		rows.Close()
	}

	// 4. Providers / Doctors & Departments (directory info visible to all authenticated users; NEVER expose license_no)
	{
		rows, err := s.db.Query(
			`SELECT id, provider_code, name, title, department, room_label, status, updated_at
			 FROM providers
			 WHERE LOWER(provider_code) LIKE ?
			    OR LOWER(name) LIKE ?
			    OR LOWER(title) LIKE ?
			    OR LOWER(department) LIKE ?
			    OR LOWER(room_label) LIKE ?
			 ORDER BY status ASC, department ASC, name ASC
			 LIMIT 100`,
			likePattern, likePattern, likePattern, likePattern, likePattern,
		)
		if err != nil {
			return resp, err
		}
		for rows.Next() {
			var id, code, name, title, dept, roomLabel, status, updatedAt string
			if err := rows.Scan(&id, &code, &name, &title, &dept, &roomLabel, &status, &updatedAt); err != nil {
				rows.Close()
				return resp, err
			}
			displayTitle := name
			if strings.TrimSpace(title) != "" {
				displayTitle = fmt.Sprintf("%s · %s", name, title)
			}
			descParts := []string{dept}
			if strings.TrimSpace(roomLabel) != "" {
				descParts = append(descParts, roomLabel)
			}
			descParts = append(descParts, fmt.Sprintf("%s %s", trLabel(isEN, "Code", "编号"), code))

			statusTag := model.UnifiedSearchTag{Name: trLabel(isEN, "Active", "出诊中"), Tone: "success"}
			if status != "active" {
				statusTag = model.UnifiedSearchTag{Name: trLabel(isEN, "Inactive", "停诊"), Tone: "muted"}
			}
			tags := []model.UnifiedSearchTag{
				{Name: trLabel(isEN, "Provider", "医生排班"), Tone: "info"},
				statusTag,
			}
			if dept != "" && len(tags) < 3 {
				tags = append(tags, model.UnifiedSearchTag{Name: dept, Tone: "muted"})
			}

			rank := 40
			if strings.EqualFold(code, term) || strings.EqualFold(name, term) {
				rank = 3
			}
			ranked = append(ranked, rankedSearchEntry{
				entry: model.UnifiedSearchEntry{
					ID:       "prv:" + id,
					Title:    SanitizeSearchText(displayTitle),
					Desc:     SanitizeSearchText(strings.Join(descParts, " · ")),
					Activity: s.formatActivity(updatedAt),
					Icon:     "",
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":         "schedule",
							"department":  dept,
							"provider_id": id,
						},
					},
				},
				rank:     rank,
				sortTime: updatedAt,
			})
		}
		rows.Close()
	}

	sort.SliceStable(ranked, func(i, j int) bool {
		if ranked[i].rank != ranked[j].rank {
			return ranked[i].rank < ranked[j].rank
		}
		if ranked[i].sortTime != ranked[j].sortTime {
			return ranked[i].sortTime > ranked[j].sortTime
		}
		return ranked[i].entry.ID < ranked[j].entry.ID
	})

	if offset >= len(ranked) {
		return resp, nil
	}
	end := offset + limit
	if end < len(ranked) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(ranked)
	}

	entries := make([]model.UnifiedSearchEntry, 0, end-offset)
	for _, r := range ranked[offset:end] {
		entries = append(entries, r.entry)
	}
	resp.Entries = entries
	return resp, nil
}
