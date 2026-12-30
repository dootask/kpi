package service

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	ecrypto "github.com/dootask/esign/internal/crypto"
	"github.com/dootask/esign/internal/pdfengine"
	"github.com/google/uuid"
)

func (s *Service) CreateEnvelope(u *UserContext, in CreateEnvelopeInput) (*Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, fmt.Errorf("%w: envelope title is required", ErrValidation)
	}
	if len(in.Recipients) == 0 {
		return nil, fmt.Errorf("%w: at least one recipient is required", ErrValidation)
	}

	var (
		sourcePDF   []byte
		sourceSHA   string
		pageCount   int
		pagesMeta   []pdfengine.PageMeta
		tplVersion  int
		tplFields   []TemplateField
		templateID  = strings.TrimSpace(in.TemplateID)
	)

	if templateID != "" {
		tpl, err := s.GetTemplate(u, templateID)
		if err != nil {
			return nil, err
		}
		if tpl.Status != "active" {
			return nil, fmt.Errorf("%w: template is disabled", ErrValidation)
		}
		pdfBytes, _, err := s.GetTemplatePDFBytes(u, templateID)
		if err != nil {
			return nil, err
		}
		sourcePDF = pdfBytes
		sourceSHA = tpl.PDFSHA256
		pageCount = tpl.PageCount
		pagesMeta = tpl.Pages
		tplVersion = tpl.Version
		tplFields = tpl.Fields
	} else {
		if len(in.SourcePDF) == 0 {
			return nil, fmt.Errorf("%w: either templateId or PDF file is required", ErrValidation)
		}
		if int64(len(in.SourcePDF)) > s.cfg.MaxUploadBytes() {
			return nil, fmt.Errorf("%w: PDF exceeds maximum upload size (%d MB)", ErrValidation, s.cfg.MaxUploadMB)
		}
		report, err := pdfengine.ValidateAndInspectPDF(in.SourcePDF)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrValidation, err)
		}
		sourcePDF = in.SourcePDF
		sourceSHA = ecrypto.SHA256Hex(in.SourcePDF)
		pageCount = report.PageCount
		pagesMeta = report.Pages
	}

	if len(in.Fields) > 0 {
		tplFields = in.Fields
	}

	// Validate recipients
	signerCount := 0
	minStep := 0
	for i := range in.Recipients {
		r := &in.Recipients[i]
		r.Name = strings.TrimSpace(r.Name)
		r.Email = strings.TrimSpace(r.Email)
		r.Phone = strings.TrimSpace(r.Phone)
		if r.Name == "" {
			return nil, fmt.Errorf("%w: recipient #%d name is required", ErrValidation, i+1)
		}
		if r.RoleType != "cc" {
			r.RoleType = "signer"
		}
		if r.StepOrder <= 0 {
			r.StepOrder = 1
		}
		if r.RoleKey == "" {
			r.RoleKey = fmt.Sprintf("signer_%d", i+1)
		}
		if r.RoleLabel == "" {
			r.RoleLabel = r.RoleKey
		}
		switch r.AuthLevel {
		case "internal_host", "external_passcode", "external_otp":
		default:
			if r.UserID > 0 {
				r.AuthLevel = "internal_host"
			} else {
				r.AuthLevel = "external_passcode"
			}
		}
		if r.RoleType == "signer" {
			signerCount++
			if minStep == 0 || r.StepOrder < minStep {
				minStep = r.StepOrder
			}
		}
	}
	if signerCount == 0 {
		return nil, fmt.Errorf("%w: at least one signer recipient is required", ErrValidation)
	}

	envID := uuid.NewString()
	envNo := fmt.Sprintf("ESN-%s-%s", time.Now().UTC().Format("20060102"), strings.ToUpper(envID[:6]))
	verifyCode, err := ecrypto.GenerateVerifyCode()
	if err != nil {
		return nil, err
	}

	srcRelPath, err := s.writeStorageFile("envelopes", envID+"-source.pdf", sourcePDF)
	if err != nil {
		return nil, err
	}

	pagesJSON, _ := json.Marshal(pagesMeta)
	now := nowUTC()
	status := "draft"
	if in.SendNow {
		status = "sent"
	}

	expiresAt := strings.TrimSpace(in.ExpiresAt)
	if expiresAt == "" {
		expiresAt = time.Now().UTC().Add(14 * 24 * time.Hour).Format(time.RFC3339)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(`
		INSERT INTO envelopes (
			id, envelope_no, title, message, template_id, template_version,
			source_pdf_path, source_sha256, page_count, pages_meta_json,
			status, revision, expires_at, sender_user_id, sender_name, batch_id,
			verify_code, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
	`, envID, envNo, title, strings.TrimSpace(in.Message), templateID, tplVersion,
		srcRelPath, sourceSHA, pageCount, string(pagesJSON),
		status, expiresAt, u.UserID, u.Nickname, in.BatchID, verifyCode, now, now)
	if err != nil {
		return nil, err
	}

	roleToRecipientID := make(map[string]string)
	rawTokens := make(map[string]string)

	for _, r := range in.Recipients {
		recID := uuid.NewString()
		recStatus := "waiting"
		if in.SendNow && r.RoleType == "signer" && r.StepOrder == minStep {
			recStatus = "pending"
		}

		tokenHash := ""
		tokenHint := ""
		if r.AuthLevel != "internal_host" {
			rawTok, err := ecrypto.GenerateHighEntropyToken(32)
			if err != nil {
				return nil, err
			}
			tokenHash = ecrypto.HashSecret(rawTok)
			tokenHint = rawTok[:6] + "..." + rawTok[len(rawTok)-4:]
			rawTokens[recID] = rawTok
		}

		passHash := ""
		if strings.TrimSpace(r.Passcode) != "" {
			passHash = ecrypto.HashSecret(r.Passcode)
		}

		_, err = tx.Exec(`
			INSERT INTO recipients (
				id, envelope_id, role_key, role_label, role_type, step_order, auth_level,
				user_id, name, email, phone, status, invite_token_hash, invite_token_hint,
				passcode_hash, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, recID, envID, r.RoleKey, r.RoleLabel, r.RoleType, r.StepOrder, r.AuthLevel,
			r.UserID, r.Name, r.Email, r.Phone, recStatus, tokenHash, tokenHint, passHash, now, now)
		if err != nil {
			return nil, err
		}
		if _, exists := roleToRecipientID[r.RoleKey]; !exists {
			roleToRecipientID[r.RoleKey] = recID
		}
	}

	// Copy template/direct fields into envelope_fields bound to recipients
	for idx, f := range tplFields {
		if f.Page < 1 || f.Page > pageCount {
			continue
		}
		recID := roleToRecipientID[f.RoleKey]
		prefill := f.DefaultValue
		if f.PrefillVar != "" && in.Variables != nil {
			if val, ok := in.Variables[f.PrefillVar]; ok {
				prefill = val
			}
		}
		reqInt := 0
		if f.Required {
			reqInt = 1
		}
		maxLen := f.MaxLength
		if maxLen <= 0 {
			maxLen = 120
		}
		_, err = tx.Exec(`
			INSERT INTO envelope_fields (
				id, envelope_id, recipient_id, role_key, field_type, label,
				page, x, y, w, h, required, max_length, prefill_value, sort_order
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, uuid.NewString(), envID, recID, f.RoleKey, f.FieldType, f.Label,
			f.Page, f.X, f.Y, f.W, f.H, reqInt, maxLen, prefill, idx)
		if err != nil {
			return nil, err
		}
	}

	action := "envelope.created"
	if in.SendNow {
		action = "envelope.sent"
	}
	if err := s.appendAuditTx(tx, envID, "user", fmt.Sprintf("%d", u.UserID), u.Nickname, action, "", status, map[string]any{
		"envelopeNo":     envNo,
		"sourceSha256":   sourceSHA,
		"recipientCount": len(in.Recipients),
	}, ""); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	env, err := s.GetEnvelope(u, envID)
	if err != nil {
		return nil, err
	}
	// Return freshly generated raw invite tokens once to sender
	for i := range env.Recipients {
		if tok, ok := rawTokens[env.Recipients[i].ID]; ok {
			env.Recipients[i].InviteToken = tok
		}
	}
	return env, nil
}

func (s *Service) SendDraftEnvelope(u *UserContext, envelopeID string) (*Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var status string
	var senderID int64
	if err := tx.QueryRow(`SELECT status, sender_user_id FROM envelopes WHERE id = ?`, envelopeID).Scan(&status, &senderID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if !u.IsAdmin && u.UserID != senderID {
		return nil, ErrForbidden
	}
	if status != "draft" {
		return nil, fmt.Errorf("%w: only draft envelopes can be sent", ErrConflict)
	}

	var minStep int
	if err := tx.QueryRow(`SELECT COALESCE(MIN(step_order), 1) FROM recipients WHERE envelope_id = ? AND role_type = 'signer'`, envelopeID).Scan(&minStep); err != nil {
		return nil, err
	}
	now := nowUTC()
	if _, err := tx.Exec(`UPDATE envelopes SET status = 'sent', revision = revision + 1, updated_at = ? WHERE id = ? AND status = 'draft'`, now, envelopeID); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`UPDATE recipients SET status = 'pending', updated_at = ? WHERE envelope_id = ? AND role_type = 'signer' AND step_order = ?`, now, envelopeID, minStep); err != nil {
		return nil, err
	}
	if err := s.appendAuditTx(tx, envelopeID, "user", fmt.Sprintf("%d", u.UserID), u.Nickname, "envelope.sent", "draft", "sent", map[string]any{"activatedStep": minStep}, ""); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetEnvelope(u, envelopeID)
}

func (s *Service) ListEnvelopes(u *UserContext, scope, statusFilter, query string) ([]Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	var args []any
	where := []string{"1=1"}

	switch scope {
	case "inbox":
		where = append(where, `EXISTS (SELECT 1 FROM recipients r WHERE r.envelope_id = e.id AND r.user_id = ?)`)
		args = append(args, u.UserID)
	case "sent":
		where = append(where, `e.sender_user_id = ?`)
		args = append(args, u.UserID)
	case "archive":
		where = append(where, `e.status IN ('completed', 'declined', 'voided', 'expired')`)
		if !u.HasRole("admin") && !u.HasRole("auditor") {
			where = append(where, `(e.sender_user_id = ? OR EXISTS (SELECT 1 FROM recipients r WHERE r.envelope_id = e.id AND r.user_id = ?))`)
			args = append(args, u.UserID, u.UserID)
		}
	default:
		if !u.HasRole("admin") && !u.HasRole("auditor") {
			where = append(where, `(e.sender_user_id = ? OR EXISTS (SELECT 1 FROM recipients r WHERE r.envelope_id = e.id AND r.user_id = ?))`)
			args = append(args, u.UserID, u.UserID)
		}
	}

	if statusFilter != "" && statusFilter != "all" {
		where = append(where, `e.status = ?`)
		args = append(args, statusFilter)
	}
	if q := strings.TrimSpace(query); q != "" {
		like := "%" + q + "%"
		where = append(where, `(e.title LIKE ? OR e.envelope_no LIKE ? OR e.verify_code LIKE ?)`)
		args = append(args, like, like, like)
	}

	sqlStr := `
		SELECT e.id, e.envelope_no, e.title, e.message, e.template_id, e.template_version,
		       e.source_sha256, e.page_count, e.pages_meta_json, e.status, e.revision, e.expires_at,
		       e.sender_user_id, e.sender_name, e.batch_id, e.void_reason, e.decline_reason,
		       e.verify_code, e.final_sha256, e.cert_sha256, e.signature_b64, e.signing_key_id,
		       e.completed_at, e.created_at, e.updated_at
		FROM envelopes e
		WHERE ` + strings.Join(where, " AND ") + `
		ORDER BY e.updated_at DESC
		LIMIT 200
	`
	rows, err := s.db.Query(sqlStr, args...)
	if err != nil {
		return nil, err
	}

	out := make([]Envelope, 0)
	for rows.Next() {
		env, err := scanEnvelope(rows)
		if err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, *env)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	for i := range out {
		recs, _ := s.listRecipients(out[i].ID)
		out[i].Recipients = recs
	}
	return out, nil
}

func (s *Service) GetEnvelope(u *UserContext, envelopeID string) (*Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	env, err := s.getEnvelopeRaw(envelopeID)
	if err != nil {
		return nil, err
	}
	if !s.canViewEnvelope(u, env) {
		return nil, ErrForbidden
	}
	return s.hydrateEnvelope(env, true)
}

func (s *Service) GetDashboardStats(u *UserContext) (*DashboardStats, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	stats := &DashboardStats{}
	_ = s.db.QueryRow(`
		SELECT COUNT(DISTINCT e.id) FROM envelopes e
		JOIN recipients r ON r.envelope_id = e.id
		WHERE r.user_id = ? AND r.role_type = 'signer' AND r.status = 'pending' AND e.status IN ('sent', 'in_progress')
	`, u.UserID).Scan(&stats.PendingMySign)

	_ = s.db.QueryRow(`
		SELECT COUNT(*) FROM seal_grants WHERE custodian_user_id = ? AND status = 'pending'
	`, u.UserID).Scan(&stats.PendingSealGrants)

	_ = s.db.QueryRow(`
		SELECT COUNT(*) FROM envelopes WHERE sender_user_id = ? AND status IN ('sent', 'in_progress', 'synthesizing')
	`, u.UserID).Scan(&stats.SentInProgress)

	_ = s.db.QueryRow(`
		SELECT COUNT(*) FROM envelopes WHERE status = 'completed'
		AND (sender_user_id = ? OR EXISTS (SELECT 1 FROM recipients r WHERE r.envelope_id = envelopes.id AND r.user_id = ?) OR ?)
	`, u.UserID, u.UserID, boolInt(u.HasRole("admin") || u.HasRole("auditor"))).Scan(&stats.CompletedTotal)

	_ = s.db.QueryRow(`
		SELECT COUNT(*) FROM envelopes WHERE status IN ('declined', 'voided', 'expired')
		AND (sender_user_id = ? OR EXISTS (SELECT 1 FROM recipients r WHERE r.envelope_id = envelopes.id AND r.user_id = ?) OR ?)
	`, u.UserID, u.UserID, boolInt(u.HasRole("admin") || u.HasRole("auditor"))).Scan(&stats.DeclinedOrVoided)

	_ = s.db.QueryRow(`SELECT COUNT(*) FROM templates WHERE status = 'active'`).Scan(&stats.TemplatesActive)

	totalFinished := stats.CompletedTotal + stats.DeclinedOrVoided + stats.SentInProgress
	if totalFinished > 0 {
		stats.CompletionRatePct = (stats.CompletedTotal * 100) / totalFinished
	}
	return stats, nil
}

// --- Signing: Internal & External ---

// GetExternalSigningSession resolves an external invitation token.
// Revoked/voided/declined/expired invitations immediately return ErrGone (HTTP 410).
func (s *Service) GetExternalSigningSession(rawToken string) (*Envelope, *Recipient, bool, error) {
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return nil, nil, false, ErrGone
	}
	hash := ecrypto.HashSecret(rawToken)

	var recID, envID string
	err := s.db.QueryRow(`SELECT id, envelope_id FROM recipients WHERE invite_token_hash = ?`, hash).Scan(&recID, &envID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil, false, ErrGone
		}
		return nil, nil, false, err
	}

	env, err := s.getEnvelopeRaw(envID)
	if err != nil {
		return nil, nil, false, ErrGone
	}

	// Enforce immediate invalidation on voided/declined/expired envelopes
	if env.Status == "voided" || env.Status == "declined" || env.Status == "expired" {
		return nil, nil, false, ErrGone
	}
	if env.ExpiresAt != "" {
		if exp, err := time.Parse(time.RFC3339, env.ExpiresAt); err == nil && time.Now().UTC().After(exp) && env.Status != "completed" {
			_, _ = s.db.Exec(`UPDATE envelopes SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('sent', 'in_progress')`, nowUTC(), env.ID)
			return nil, nil, false, ErrGone
		}
	}

	hydrated, err := s.hydrateEnvelope(env, false)
	if err != nil {
		return nil, nil, false, err
	}

	var targetRec *Recipient
	for i := range hydrated.Recipients {
		if hydrated.Recipients[i].ID == recID {
			targetRec = &hydrated.Recipients[i]
			break
		}
	}
	if targetRec == nil || targetRec.Status == "voided" || targetRec.Status == "declined" || targetRec.Status == "expired" {
		return nil, nil, false, ErrGone
	}

	// External guest projection: only expose fields belonging to this recipient (or completed values if completed)
	filteredFields := make([]EnvelopeField, 0)
	for _, f := range hydrated.Fields {
		if f.RecipientID == recID || env.Status == "completed" {
			filteredFields = append(filteredFields, f)
		}
	}
	hydrated.Fields = filteredFields
	hydrated.AuditEvents = nil

	// Sanitize other recipients' private details for external guest
	sanitizedRecs := make([]Recipient, 0, len(hydrated.Recipients))
	for _, r := range hydrated.Recipients {
		if r.ID != recID {
			r.Email = ""
			r.Phone = ""
			r.LastIP = ""
		}
		sanitizedRecs = append(sanitizedRecs, r)
	}
	hydrated.Recipients = sanitizedRecs

	requiresChallenge := targetRec.HasPasscode || targetRec.AuthLevel == "external_otp"
	return hydrated, targetRec, requiresChallenge, nil
}

// RequestExternalOTP generates a 6-digit OTP code for an external_otp recipient.
func (s *Service) RequestExternalOTP(rawToken string) (string, string, error) {
	env, rec, _, err := s.GetExternalSigningSession(rawToken)
	if err != nil {
		return "", "", err
	}
	code, err := ecrypto.GenerateOTPCode()
	if err != nil {
		return "", "", err
	}
	exp := time.Now().UTC().Add(15 * time.Minute).Format(time.RFC3339)
	if _, err := s.db.Exec(`UPDATE recipients SET otp_code_hash = ?, otp_expires_at = ?, updated_at = ? WHERE id = ?`,
		ecrypto.HashSecret(code), exp, nowUTC(), rec.ID); err != nil {
		return "", "", err
	}
	tx, err := s.db.Begin()
	if err == nil {
		_ = s.appendAuditTx(tx, env.ID, "external", rec.ID, rec.Name, "recipient.otp_issued", rec.Status, rec.Status, map[string]any{"expiresAt": exp}, "")
		_ = tx.Commit()
	}
	return code, exp, nil
}

func (s *Service) SaveInternalDraft(u *UserContext, envelopeID string, values []FieldValueInput) (*Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	var recID string
	err := s.db.QueryRow(`SELECT id FROM recipients WHERE envelope_id = ? AND user_id = ? AND role_type = 'signer'`, envelopeID, u.UserID).Scan(&recID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrForbidden
		}
		return nil, err
	}
	if err := s.saveRecipientFieldValues(envelopeID, recID, values, false); err != nil {
		return nil, err
	}
	return s.GetEnvelope(u, envelopeID)
}

func (s *Service) SaveExternalDraft(rawToken string, values []FieldValueInput) error {
	env, rec, _, err := s.GetExternalSigningSession(rawToken)
	if err != nil {
		return err
	}
	if rec.Status != "pending" {
		return fmt.Errorf("%w: signing is not currently active for this recipient", ErrConflict)
	}
	return s.saveRecipientFieldValues(env.ID, rec.ID, values, false)
}

func (s *Service) SubmitInternalSign(ctx context.Context, u *UserContext, envelopeID string, in SubmitSignInput) (*Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	var recID string
	err := s.db.QueryRow(`SELECT id FROM recipients WHERE envelope_id = ? AND user_id = ? AND role_type = 'signer'`, envelopeID, u.UserID).Scan(&recID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrForbidden
		}
		return nil, err
	}
	if err := s.submitRecipientSign(ctx, envelopeID, recID, "user", fmt.Sprintf("%d", u.UserID), u.Nickname, in, false); err != nil {
		return nil, err
	}
	return s.GetEnvelope(u, envelopeID)
}

func (s *Service) SubmitExternalSign(ctx context.Context, rawToken string, in SubmitSignInput) (*Envelope, error) {
	env, rec, _, err := s.GetExternalSigningSession(rawToken)
	if err != nil {
		return nil, err
	}
	if err := s.submitRecipientSign(ctx, env.ID, rec.ID, "external", rec.ID, rec.Name, in, true); err != nil {
		return nil, err
	}
	out, _, _, err := s.GetExternalSigningSession(rawToken)
	if err != nil {
		// Completed external session is still readable
		rawEnv, err2 := s.getEnvelopeRaw(env.ID)
		if err2 != nil {
			return nil, err2
		}
		return s.hydrateEnvelope(rawEnv, false)
	}
	return out, nil
}

func (s *Service) submitRecipientSign(ctx context.Context, envelopeID, recipientID, actorType, actorID, actorName string, in SubmitSignInput, checkChallenge bool) error {
	if !in.ConsentAccepted {
		return fmt.Errorf("%w: explicit electronic signature consent is required", ErrValidation)
	}

	// Verify envelope + recipient state & challenge
	var envStatus, expiresAt, sourceSHA string
	if err := s.db.QueryRow(`SELECT status, expires_at, source_sha256 FROM envelopes WHERE id = ?`, envelopeID).Scan(&envStatus, &expiresAt, &sourceSHA); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if envStatus == "declined" || envStatus == "voided" || envStatus == "expired" {
		return fmt.Errorf("%w: envelope is already %s and cannot be signed", ErrConflict, envStatus)
	}
	if envStatus == "completed" || envStatus == "synthesizing" {
		return fmt.Errorf("%w: envelope is already finalized", ErrConflict)
	}
	if envStatus != "sent" && envStatus != "in_progress" {
		return fmt.Errorf("%w: envelope status %s does not accept signing", ErrConflict, envStatus)
	}
	if expiresAt != "" {
		if exp, err := time.Parse(time.RFC3339, expiresAt); err == nil && time.Now().UTC().After(exp) {
			_, _ = s.db.Exec(`UPDATE envelopes SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('sent','in_progress')`, nowUTC(), envelopeID)
			return fmt.Errorf("%w: envelope has expired", ErrGone)
		}
	}

	var recStatus, roleType, authLevel, passHash, otpHash, otpExp string
	var stepOrder int
	if err := s.db.QueryRow(`
		SELECT status, role_type, step_order, auth_level, passcode_hash, otp_code_hash, otp_expires_at
		FROM recipients WHERE id = ? AND envelope_id = ?
	`, recipientID, envelopeID).Scan(&recStatus, &roleType, &stepOrder, &authLevel, &passHash, &otpHash, &otpExp); err != nil {
		return ErrNotFound
	}
	if roleType != "signer" {
		return ErrForbidden
	}
	if recStatus == "waiting" {
		return fmt.Errorf("%w: waiting for earlier signing step to complete", ErrConflict)
	}
	if recStatus != "pending" {
		return fmt.Errorf("%w: recipient status is %s", ErrConflict, recStatus)
	}

	if checkChallenge {
		if passHash != "" && !ecrypto.VerifySecretHash(in.Passcode, passHash) {
			return ErrUnauthorizedChallenge
		}
		if authLevel == "external_otp" {
			if otpHash == "" || !ecrypto.VerifySecretHash(in.OTPCode, otpHash) {
				return ErrUnauthorizedChallenge
			}
			if otpExp != "" {
				if t, err := time.Parse(time.RFC3339, otpExp); err == nil && time.Now().UTC().After(t) {
					return ErrUnauthorizedChallenge
				}
			}
		}
	}

	// Save & validate all required fields (including digest-bound seal grant verification!)
	if err := s.saveRecipientFieldValues(envelopeID, recipientID, in.Values, true); err != nil {
		return err
	}

	now := nowUTC()
	consentText := strings.TrimSpace(in.ConsentText)
	if consentText == "" {
		consentText = "I agree to use electronic records and signatures for this document."
	}

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Re-check inside write transaction to prevent concurrent decline/sign races
	var curEnvStatus, curRecStatus string
	if err := tx.QueryRow(`SELECT status FROM envelopes WHERE id = ?`, envelopeID).Scan(&curEnvStatus); err != nil {
		return err
	}
	if curEnvStatus != "sent" && curEnvStatus != "in_progress" {
		return fmt.Errorf("%w: envelope is now %s", ErrConflict, curEnvStatus)
	}
	if err := tx.QueryRow(`SELECT status FROM recipients WHERE id = ?`, recipientID).Scan(&curRecStatus); err != nil {
		return err
	}
	if curRecStatus != "pending" {
		return fmt.Errorf("%w: recipient status changed to %s", ErrConflict, curRecStatus)
	}

	_, err = tx.Exec(`
		UPDATE recipients
		SET status = 'signed', consent_accepted_at = ?, consent_text = ?, signed_at = ?, last_ip = ?, last_ua = ?, updated_at = ?
		WHERE id = ? AND status = 'pending'
	`, now, consentText, now, in.IP, in.UserAgent, now, recipientID)
	if err != nil {
		return err
	}

	if err := s.appendAuditTx(tx, envelopeID, actorType, actorID, actorName, "recipient.signed", "pending", "signed", map[string]any{
		"recipientId": recipientID,
		"stepOrder":   stepOrder,
		"authLevel":   authLevel,
	}, in.IP); err != nil {
		return err
	}

	// Check if any signers in current step remain pending
	var remainingInStep int
	if err := tx.QueryRow(`
		SELECT COUNT(*) FROM recipients
		WHERE envelope_id = ? AND role_type = 'signer' AND step_order = ? AND status != 'signed'
	`, envelopeID, stepOrder).Scan(&remainingInStep); err != nil {
		return err
	}

	allSigned := false
	if remainingInStep == 0 {
		// Check next waiting step
		var nextStep sql.NullInt64
		if err := tx.QueryRow(`
			SELECT MIN(step_order) FROM recipients
			WHERE envelope_id = ? AND role_type = 'signer' AND status = 'waiting'
		`, envelopeID).Scan(&nextStep); err != nil {
			return err
		}
		if nextStep.Valid {
			if _, err := tx.Exec(`
				UPDATE recipients SET status = 'pending', updated_at = ?
				WHERE envelope_id = ? AND role_type = 'signer' AND step_order = ? AND status = 'waiting'
			`, now, envelopeID, nextStep.Int64); err != nil {
				return err
			}
			if _, err := tx.Exec(`UPDATE envelopes SET status = 'in_progress', revision = revision + 1, updated_at = ? WHERE id = ?`, now, envelopeID); err != nil {
				return err
			}
			if err := s.appendAuditTx(tx, envelopeID, "system", "0", "System", "step.activated", curEnvStatus, "in_progress", map[string]any{"stepOrder": nextStep.Int64}, ""); err != nil {
				return err
			}
		} else {
			// Check whether ALL signers are signed
			var totalUnfinished int
			if err := tx.QueryRow(`
				SELECT COUNT(*) FROM recipients
				WHERE envelope_id = ? AND role_type = 'signer' AND status != 'signed'
			`, envelopeID).Scan(&totalUnfinished); err != nil {
				return err
			}
			if totalUnfinished == 0 {
				allSigned = true
				if _, err := tx.Exec(`UPDATE envelopes SET status = 'synthesizing', revision = revision + 1, updated_at = ? WHERE id = ?`, now, envelopeID); err != nil {
					return err
				}
			}
		}
	} else {
		if _, err := tx.Exec(`UPDATE envelopes SET status = 'in_progress', revision = revision + 1, updated_at = ? WHERE id = ?`, now, envelopeID); err != nil {
			return err
		}
	}

	if err := tx.Commit(); err != nil {
		return err
	}

	if allSigned {
		if _, err := s.FinalizeEnvelope(ctx, envelopeID); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) saveRecipientFieldValues(envelopeID, recipientID string, values []FieldValueInput, requireAll bool) error {
	var sourceSHA string
	if err := s.db.QueryRow(`SELECT source_sha256 FROM envelopes WHERE id = ?`, envelopeID).Scan(&sourceSHA); err != nil {
		return ErrNotFound
	}

	// Load fields assigned to this recipient
	fields, err := s.listEnvelopeFields(envelopeID, true)
	if err != nil {
		return err
	}
	recFields := make(map[string]EnvelopeField)
	for _, f := range fields {
		if f.RecipientID == recipientID {
			recFields[f.ID] = f
		}
	}

	valByField := make(map[string]FieldValueInput, len(values))
	for _, v := range values {
		valByField[v.FieldID] = v
	}

	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for fid, v := range valByField {
		ef, ok := recFields[fid]
		if !ok {
			continue // ignore fields not belonging to this recipient
		}

		imgPath := ""
		sealID := strings.TrimSpace(v.SealID)
		sealGrantID := strings.TrimSpace(v.SealGrantID)

		if ef.FieldType == "seal" && (sealID != "" || sealGrantID != "") {
			// Must have an APPROVED seal grant bound to this exact (envelope_id, source_sha256, recipient_id)
			var gID, gSealID, sealImgPath string
			if sealGrantID != "" {
				err = tx.QueryRow(`
					SELECT g.id, g.seal_id, s.image_path
					FROM seal_grants g
					JOIN seals s ON s.id = g.seal_id
					WHERE g.id = ? AND g.envelope_id = ? AND g.recipient_id = ? AND g.source_sha256 = ? AND g.status = 'approved'
				`, sealGrantID, envelopeID, recipientID, sourceSHA).Scan(&gID, &gSealID, &sealImgPath)
			} else {
				err = tx.QueryRow(`
					SELECT g.id, g.seal_id, s.image_path
					FROM seal_grants g
					JOIN seals s ON s.id = g.seal_id
					WHERE g.seal_id = ? AND g.envelope_id = ? AND g.recipient_id = ? AND g.source_sha256 = ? AND g.status = 'approved'
					ORDER BY g.decided_at DESC LIMIT 1
				`, sealID, envelopeID, recipientID, sourceSHA).Scan(&gID, &gSealID, &sealImgPath)
			}
			if err != nil {
				return ErrSealNotApproved
			}
			sealGrantID = gID
			sealID = gSealID
			imgPath = sealImgPath
		} else if strings.TrimSpace(v.ImageDataURL) != "" {
			pngBytes, err := decodePNGDataURL(v.ImageDataURL)
			if err != nil {
				return fmt.Errorf("%w: field %q image invalid: %v", ErrValidation, ef.Label, err)
			}
			// Isolate signature images strictly per-envelope so raw signature images are never reused across envelopes
			rel, err := s.writeStorageFile("signatures", fmt.Sprintf("%s-%s.png", envelopeID, fid), pngBytes)
			if err != nil {
				return err
			}
			imgPath = rel
		} else {
			// Preserve previously saved draft image path if unchanged
			var existingImg string
			_ = tx.QueryRow(`SELECT image_path FROM field_values WHERE envelope_id = ? AND field_id = ?`, envelopeID, fid).Scan(&existingImg)
			imgPath = existingImg
		}

		valText := strings.TrimSpace(v.ValueText)
		if ef.MaxLength > 0 && len([]rune(valText)) > ef.MaxLength {
			valText = string([]rune(valText)[:ef.MaxLength])
		}

		_, err := tx.Exec(`
			INSERT INTO field_values (id, envelope_id, field_id, recipient_id, value_text, value_bool, image_path, seal_id, seal_grant_id, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(envelope_id, field_id) DO UPDATE SET
				value_text = excluded.value_text,
				value_bool = excluded.value_bool,
				image_path = excluded.image_path,
				seal_id = excluded.seal_id,
				seal_grant_id = excluded.seal_grant_id,
				updated_at = excluded.updated_at
		`, uuid.NewString(), envelopeID, fid, recipientID, valText, boolInt(v.ValueBool), imgPath, sealID, sealGrantID, now)
		if err != nil {
			return err
		}
	}

	if requireAll {
		for fid, ef := range recFields {
			if !ef.Required {
				continue
			}
			var valText, imgPath, sealGrantID string
			var valBool int
			err := tx.QueryRow(`SELECT value_text, value_bool, image_path, seal_grant_id FROM field_values WHERE envelope_id = ? AND field_id = ?`, envelopeID, fid).
				Scan(&valText, &valBool, &imgPath, &sealGrantID)
			if err != nil {
				if ef.FieldType == "seal" {
					return ErrSealNotApproved
				}
				return fmt.Errorf("%w: required field %q must be completed", ErrValidation, ef.Label)
			}
			switch ef.FieldType {
			case "signature":
				if imgPath == "" {
					return fmt.Errorf("%w: signature field %q is required", ErrValidation, ef.Label)
				}
			case "seal":
				if imgPath == "" || sealGrantID == "" {
					return ErrSealNotApproved
				}
			case "checkbox":
				if valBool != 1 {
					return fmt.Errorf("%w: checkbox %q must be checked", ErrValidation, ef.Label)
				}
			default:
				if strings.TrimSpace(valText) == "" {
					return fmt.Errorf("%w: field %q is required", ErrValidation, ef.Label)
				}
			}
		}
	}

	return tx.Commit()
}

// --- Decline & Void ---

func (s *Service) DeclineInternal(u *UserContext, envelopeID, reason, ip string) (*Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	var recID string
	err := s.db.QueryRow(`SELECT id FROM recipients WHERE envelope_id = ? AND user_id = ? AND role_type = 'signer'`, envelopeID, u.UserID).Scan(&recID)
	if err != nil {
		return nil, ErrForbidden
	}
	if err := s.declineRecipient(envelopeID, recID, "user", fmt.Sprintf("%d", u.UserID), u.Nickname, reason, ip); err != nil {
		return nil, err
	}
	return s.GetEnvelope(u, envelopeID)
}

func (s *Service) DeclineExternal(rawToken, reason, ip string) error {
	env, rec, _, err := s.GetExternalSigningSession(rawToken)
	if err != nil {
		return err
	}
	return s.declineRecipient(env.ID, rec.ID, "external", rec.ID, rec.Name, reason, ip)
}

func (s *Service) declineRecipient(envelopeID, recipientID, actorType, actorID, actorName, reason, ip string) error {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return fmt.Errorf("%w: decline reason is required", ErrValidation)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var envStatus, recStatus string
	if err := tx.QueryRow(`SELECT status FROM envelopes WHERE id = ?`, envelopeID).Scan(&envStatus); err != nil {
		return ErrNotFound
	}
	if envStatus != "sent" && envStatus != "in_progress" {
		return fmt.Errorf("%w: envelope is already %s", ErrConflict, envStatus)
	}
	if err := tx.QueryRow(`SELECT status FROM recipients WHERE id = ? AND envelope_id = ?`, recipientID, envelopeID).Scan(&recStatus); err != nil {
		return ErrNotFound
	}
	if recStatus != "pending" {
		return fmt.Errorf("%w: only an active pending signer can decline", ErrConflict)
	}

	now := nowUTC()
	if _, err := tx.Exec(`
		UPDATE recipients SET status = 'declined', declined_at = ?, decline_reason = ?, last_ip = ?, updated_at = ?
		WHERE id = ?
	`, now, reason, ip, now, recipientID); err != nil {
		return err
	}

	// Terminate all other unfinished recipients immediately so later steps (e.g. C) can NEVER sign!
	if _, err := tx.Exec(`
		UPDATE recipients SET status = 'voided', invite_token_hash = '', updated_at = ?
		WHERE envelope_id = ? AND id != ? AND status IN ('pending', 'waiting')
	`, now, envelopeID, recipientID); err != nil {
		return err
	}

	if _, err := tx.Exec(`
		UPDATE envelopes SET status = 'declined', decline_reason = ?, revision = revision + 1, updated_at = ?
		WHERE id = ?
	`, reason, now, envelopeID); err != nil {
		return err
	}

	if err := s.appendAuditTx(tx, envelopeID, actorType, actorID, actorName, "envelope.declined", envStatus, "declined", map[string]any{
		"recipientId": recipientID,
		"reason":      reason,
	}, ip); err != nil {
		return err
	}

	if err := tx.Commit(); err != nil {
		return err
	}

	// Generate decline proof audit certificate
	_ = s.generateTerminationCertificate(envelopeID)
	return nil
}

func (s *Service) VoidEnvelope(u *UserContext, envelopeID, reason string) (*Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	reason = strings.TrimSpace(reason)
	if reason == "" {
		reason = "Voided by sender"
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var status string
	var senderID int64
	if err := tx.QueryRow(`SELECT status, sender_user_id FROM envelopes WHERE id = ?`, envelopeID).Scan(&status, &senderID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if !u.IsAdmin && u.UserID != senderID {
		return nil, ErrForbidden
	}
	if status == "completed" || status == "declined" || status == "voided" {
		return nil, fmt.Errorf("%w: cannot void envelope in %s status", ErrConflict, status)
	}

	now := nowUTC()
	if _, err := tx.Exec(`UPDATE envelopes SET status = 'voided', void_reason = ?, revision = revision + 1, updated_at = ? WHERE id = ?`, reason, now, envelopeID); err != nil {
		return nil, err
	}
	// Immediately revoke all pending/waiting recipients & clear invite tokens
	if _, err := tx.Exec(`UPDATE recipients SET status = 'voided', invite_token_hash = '', updated_at = ? WHERE envelope_id = ? AND status IN ('pending', 'waiting')`, now, envelopeID); err != nil {
		return nil, err
	}
	if err := s.appendAuditTx(tx, envelopeID, "user", fmt.Sprintf("%d", u.UserID), u.Nickname, "envelope.voided", status, "voided", map[string]any{"reason": reason}, ""); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	_ = s.generateTerminationCertificate(envelopeID)
	return s.GetEnvelope(u, envelopeID)
}

func (s *Service) RemindEnvelope(u *UserContext, envelopeID string) (*Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	env, err := s.getEnvelopeRaw(envelopeID)
	if err != nil {
		return nil, err
	}
	if !u.IsAdmin && env.SenderUserID != u.UserID {
		return nil, ErrForbidden
	}
	if env.Status != "sent" && env.Status != "in_progress" {
		return nil, fmt.Errorf("%w: cannot remind %s envelope", ErrConflict, env.Status)
	}
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE recipients SET reminded_at = ?, updated_at = ? WHERE envelope_id = ? AND status = 'pending'`, now, now, envelopeID); err != nil {
		return nil, err
	}
	if err := s.appendAuditTx(tx, envelopeID, "user", fmt.Sprintf("%d", u.UserID), u.Nickname, "envelope.reminded", env.Status, env.Status, map[string]any{}, ""); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetEnvelope(u, envelopeID)
}

// ReinviteEnvelope rotates external tokens & optionally extends expiration for pending/expired envelopes.
func (s *Service) ReinviteEnvelope(u *UserContext, envelopeID, newExpiresAt string) (*Envelope, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	env, err := s.getEnvelopeRaw(envelopeID)
	if err != nil {
		return nil, err
	}
	if !u.IsAdmin && env.SenderUserID != u.UserID {
		return nil, ErrForbidden
	}
	if env.Status != "sent" && env.Status != "in_progress" && env.Status != "expired" {
		return nil, fmt.Errorf("%w: cannot re-invite %s envelope", ErrConflict, env.Status)
	}
	if strings.TrimSpace(newExpiresAt) == "" {
		newExpiresAt = time.Now().UTC().Add(14 * 24 * time.Hour).Format(time.RFC3339)
	}

	recs, err := s.listRecipients(envelopeID)
	if err != nil {
		return nil, err
	}
	now := nowUTC()
	rawTokens := make(map[string]string)

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	nextStatus := env.Status
	if env.Status == "expired" {
		nextStatus = "in_progress"
	}
	if _, err := tx.Exec(`UPDATE envelopes SET status = ?, expires_at = ?, revision = revision + 1, updated_at = ? WHERE id = ?`, nextStatus, newExpiresAt, now, envelopeID); err != nil {
		return nil, err
	}

	for _, r := range recs {
		if r.Status != "pending" && r.Status != "expired" && r.Status != "waiting" {
			continue
		}
		recStatus := r.Status
		if recStatus == "expired" {
			recStatus = "pending"
		}
		if r.AuthLevel != "internal_host" {
			rawTok, err := ecrypto.GenerateHighEntropyToken(32)
			if err != nil {
				return nil, err
			}
			hint := rawTok[:6] + "..." + rawTok[len(rawTok)-4:]
			rawTokens[r.ID] = rawTok
			if _, err := tx.Exec(`UPDATE recipients SET status = ?, invite_token_hash = ?, invite_token_hint = ?, updated_at = ? WHERE id = ?`,
				recStatus, ecrypto.HashSecret(rawTok), hint, now, r.ID); err != nil {
				return nil, err
			}
		} else if r.Status == "expired" {
			if _, err := tx.Exec(`UPDATE recipients SET status = 'pending', updated_at = ? WHERE id = ?`, now, r.ID); err != nil {
				return nil, err
			}
		}
	}

	if err := s.appendAuditTx(tx, envelopeID, "user", fmt.Sprintf("%d", u.UserID), u.Nickname, "envelope.reinvited", env.Status, nextStatus, map[string]any{"expiresAt": newExpiresAt}, ""); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	out, err := s.GetEnvelope(u, envelopeID)
	if err != nil {
		return nil, err
	}
	for i := range out.Recipients {
		if tok, ok := rawTokens[out.Recipients[i].ID]; ok {
			out.Recipients[i].InviteToken = tok
		}
	}
	return out, nil
}

// --- Idempotent Synthesis & Ed25519 Finalization ---

type canonicalManifest struct {
	SchemaVersion string                `json:"schemaVersion"`
	OrgName       string                `json:"orgName"`
	EnvelopeID    string                `json:"envelopeId"`
	EnvelopeNo    string                `json:"envelopeNo"`
	Title         string                `json:"title"`
	VerifyCode    string                `json:"verifyCode"`
	SourceSHA256  string                `json:"sourceSha256"`
	FinalSHA256   string                `json:"finalSha256"`
	SigningKeyID  string                `json:"signingKeyId"`
	CompletedAt   string                `json:"completedAt"`
	SignerCount   int                   `json:"signerCount"`
	AuditHeadHash string                `json:"auditHeadHash"`
	CATrustStatus string                `json:"caTrustStatus"`
}

// FinalizeEnvelope performs strictly idempotent synthesis of the final stamped PDF,
// canonical Ed25519 detached signature, and SHA-256 hash-chained audit certificate PDF.
func (s *Service) FinalizeEnvelope(ctx context.Context, envelopeID string) (*Envelope, error) {
	lock := s.envelopeLock(envelopeID)
	lock.Lock()
	defer lock.Unlock()

	env, err := s.getEnvelopeRaw(envelopeID)
	if err != nil {
		return nil, err
	}

	// Strict idempotency: if already completed with artifacts on disk, return immediately!
	if env.Status == "completed" && env.FinalSHA256 != "" && env.CertSHA256 != "" {
		return s.hydrateEnvelope(env, true)
	}

	if env.Status == "declined" || env.Status == "voided" || env.Status == "expired" || env.Status == "draft" {
		return nil, fmt.Errorf("%w: cannot finalize envelope in status %s", ErrConflict, env.Status)
	}

	// Verify all signers have signed
	var unfinishedSigners int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM recipients WHERE envelope_id = ? AND role_type = 'signer' AND status != 'signed'`, envelopeID).Scan(&unfinishedSigners); err != nil {
		return nil, err
	}
	if unfinishedSigners > 0 {
		return nil, fmt.Errorf("%w: %d signer(s) have not yet signed", ErrConflict, unfinishedSigners)
	}

	// Blocking Case ⑤: Must have an active, enabled organization Ed25519 signing key!
	// If unconfigured or disabled, strictly fail and NEVER mark envelope completed.
	activeKey, err := s.getActiveSigningKey()
	if err != nil {
		return nil, ErrSigningKeyUnavailable
	}

	// Ensure state is synthesizing via conditional update
	if env.Status != "synthesizing" {
		res, err := s.db.Exec(`
			UPDATE envelopes SET status = 'synthesizing', revision = revision + 1, updated_at = ?
			WHERE id = ? AND status IN ('sent', 'in_progress')
		`, nowUTC(), envelopeID)
		if err != nil {
			return nil, err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			// Re-read in case another worker finished
			latest, err := s.getEnvelopeRaw(envelopeID)
			if err == nil && latest.Status == "completed" {
				return s.hydrateEnvelope(latest, true)
			}
		}
	}

	// Load source PDF
	var srcPath string
	if err := s.db.QueryRow(`SELECT source_pdf_path FROM envelopes WHERE id = ?`, envelopeID).Scan(&srcPath); err != nil {
		return nil, err
	}
	sourcePDF, err := s.readStorageFile(srcPath)
	if err != nil {
		return nil, err
	}

	// Build StampItems from envelope_fields + field_values
	stampItems, err := s.buildStampItems(envelopeID)
	if err != nil {
		return nil, err
	}

	finalPDF, err := pdfengine.SynthesizeSignedPDF(sourcePDF, stampItems)
	if err != nil {
		return nil, fmt.Errorf("synthesize signed pdf: %w", err)
	}
	finalSHA := ecrypto.SHA256Hex(finalPDF)

	events, _, err := s.listAuditEvents(envelopeID)
	if err != nil {
		return nil, err
	}
	headHash := strings.Repeat("0", 64)
	if len(events) > 0 {
		headHash = events[len(events)-1].EntryHash
	}

	recs, err := s.listRecipients(envelopeID)
	if err != nil {
		return nil, err
	}
	signerCount := 0
	certRecs := make([]pdfengine.CertificateRecipient, 0, len(recs))
	for _, r := range recs {
		if r.RoleType == "signer" {
			signerCount++
		}
		certRecs = append(certRecs, pdfengine.CertificateRecipient{
			Name:              r.Name,
			Email:             r.Email,
			RoleLabel:         r.RoleLabel,
			RoleType:          r.RoleType,
			StepOrder:         r.StepOrder,
			AuthLevel:         r.AuthLevel,
			Status:            r.Status,
			ConsentAcceptedAt: r.ConsentAcceptedAt,
			SignedAt:          r.SignedAt,
			DeclinedAt:        r.DeclinedAt,
			DeclineReason:     r.DeclineReason,
			IP:                r.LastIP,
		})
	}

	completedAt := nowUTC()
	manifest := canonicalManifest{
		SchemaVersion: "esign-manifest-v1",
		OrgName:       s.cfg.OrgName,
		EnvelopeID:    env.ID,
		EnvelopeNo:    env.EnvelopeNo,
		Title:         env.Title,
		VerifyCode:    env.VerifyCode,
		SourceSHA256:  env.SourceSHA256,
		FinalSHA256:   finalSHA,
		SigningKeyID:  activeKey.KeyID,
		CompletedAt:   completedAt,
		SignerCount:   signerCount,
		AuditHeadHash: headHash,
		CATrustStatus: "unknown",
	}
	manifestBytes, err := json.Marshal(manifest)
	if err != nil {
		return nil, err
	}

	sigB64, err := ecrypto.SignPayload(activeKey.PrivateKeyB64, manifestBytes)
	if err != nil {
		return nil, fmt.Errorf("sign manifest: %w", err)
	}

	certEvents := make([]pdfengine.CertificateEvent, 0, len(events))
	for _, ev := range events {
		certEvents = append(certEvents, pdfengine.CertificateEvent{
			Seq:       ev.Seq,
			CreatedAt: ev.CreatedAt,
			ActorName: ev.ActorName,
			Action:    ev.Action,
			PrevState: ev.PrevState,
			NextState: ev.NextState,
			EntryHash: ev.EntryHash,
		})
	}

	certPDF := pdfengine.GenerateAuditCertificatePDF(pdfengine.AuditCertificateData{
		OrgName:        s.cfg.OrgName,
		EnvelopeNo:     env.EnvelopeNo,
		Title:          env.Title,
		Status:         "completed",
		VerifyCode:     env.VerifyCode,
		SourceSHA256:   env.SourceSHA256,
		FinalSHA256:    finalSHA,
		SigningKeyID:   activeKey.KeyID,
		PublicKeyFP:    activeKey.Fingerprint,
		SignatureB64:   sigB64,
		CompletedAt:    completedAt,
		GeneratedAt:    completedAt,
		TrustStatement: "Self-contained organization Ed25519 signature; no commercial CA chain attached.",
		Recipients:     certRecs,
		Events:         certEvents,
	})
	certSHA := ecrypto.SHA256Hex(certPDF)

	// Deterministic artifact filenames per envelopeID -> guarantees strictly ONE final PDF & ONE cert PDF
	finalRelPath, err := s.writeStorageFile("finals", env.ID+".pdf", finalPDF)
	if err != nil {
		return nil, err
	}
	certRelPath, err := s.writeStorageFile("certs", env.ID+"-cert.pdf", certPDF)
	if err != nil {
		return nil, err
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(`
		UPDATE envelopes
		SET status = 'completed',
		    revision = revision + 1,
		    final_pdf_path = ?,
		    final_sha256 = ?,
		    cert_pdf_path = ?,
		    cert_sha256 = ?,
		    manifest_json = ?,
		    signature_b64 = ?,
		    signing_key_id = ?,
		    completed_at = ?,
		    updated_at = ?
		WHERE id = ? AND status = 'synthesizing'
	`, finalRelPath, finalSHA, certRelPath, certSHA, string(manifestBytes), sigB64, activeKey.KeyID, completedAt, completedAt, env.ID)
	if err != nil {
		return nil, err
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		// Already finalized concurrently
		_ = tx.Rollback()
		latest, err := s.getEnvelopeRaw(envelopeID)
		if err != nil {
			return nil, err
		}
		return s.hydrateEnvelope(latest, true)
	}

	// Mark CC recipients ready (signed/delivered)
	_, _ = tx.Exec(`UPDATE recipients SET status = 'signed', updated_at = ? WHERE envelope_id = ? AND role_type = 'cc'`, completedAt, env.ID)

	if err := s.appendAuditTx(tx, env.ID, "system", "0", "System", "envelope.completed", "synthesizing", "completed", map[string]any{
		"finalSha256":  finalSHA,
		"certSha256":   certSHA,
		"signingKeyId": activeKey.KeyID,
	}, ""); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	finalEnv, err := s.getEnvelopeRaw(envelopeID)
	if err != nil {
		return nil, err
	}
	return s.hydrateEnvelope(finalEnv, true)
}

func (s *Service) generateTerminationCertificate(envelopeID string) error {
	env, err := s.getEnvelopeRaw(envelopeID)
	if err != nil {
		return err
	}
	recs, _ := s.listRecipients(envelopeID)
	events, _, _ := s.listAuditEvents(envelopeID)

	certRecs := make([]pdfengine.CertificateRecipient, 0, len(recs))
	for _, r := range recs {
		certRecs = append(certRecs, pdfengine.CertificateRecipient{
			Name: r.Name, Email: r.Email, RoleLabel: r.RoleLabel, RoleType: r.RoleType,
			StepOrder: r.StepOrder, AuthLevel: r.AuthLevel, Status: r.Status,
			SignedAt: r.SignedAt, DeclinedAt: r.DeclinedAt, DeclineReason: r.DeclineReason, IP: r.LastIP,
		})
	}
	certEvents := make([]pdfengine.CertificateEvent, 0, len(events))
	for _, ev := range events {
		certEvents = append(certEvents, pdfengine.CertificateEvent{
			Seq: ev.Seq, CreatedAt: ev.CreatedAt, ActorName: ev.ActorName, Action: ev.Action,
			PrevState: ev.PrevState, NextState: ev.NextState, EntryHash: ev.EntryHash,
		})
	}
	now := nowUTC()
	certPDF := pdfengine.GenerateAuditCertificatePDF(pdfengine.AuditCertificateData{
		OrgName:        s.cfg.OrgName,
		EnvelopeNo:     env.EnvelopeNo,
		Title:          env.Title,
		Status:         env.Status,
		VerifyCode:     env.VerifyCode,
		SourceSHA256:   env.SourceSHA256,
		CompletedAt:    now,
		GeneratedAt:    now,
		TrustStatement: "Termination proof certificate (declined/voided envelope).",
		Recipients:     certRecs,
		Events:         certEvents,
	})
	certRelPath, err := s.writeStorageFile("certs", env.ID+"-cert.pdf", certPDF)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`UPDATE envelopes SET cert_pdf_path = ?, cert_sha256 = ?, updated_at = ? WHERE id = ?`,
		certRelPath, ecrypto.SHA256Hex(certPDF), now, env.ID)
	return err
}

func (s *Service) buildStampItems(envelopeID string) ([]pdfengine.StampItem, error) {
	rows, err := s.db.Query(`
		SELECT f.page, f.field_type, f.x, f.y, f.w, f.h, f.prefill_value,
		       COALESCE(v.value_text, ''), COALESCE(v.value_bool, 0), COALESCE(v.image_path, '')
		FROM envelope_fields f
		LEFT JOIN field_values v ON v.envelope_id = f.envelope_id AND v.field_id = f.id
		WHERE f.envelope_id = ?
		ORDER BY f.page ASC, f.sort_order ASC
	`, envelopeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]pdfengine.StampItem, 0)
	for rows.Next() {
		var page int
		var ftype, prefill, valText, imgPath string
		var x, y, w, h float64
		var valBool int
		if err := rows.Scan(&page, &ftype, &x, &y, &w, &h, &prefill, &valText, &valBool, &imgPath); err != nil {
			return nil, err
		}
		text := strings.TrimSpace(valText)
		if text == "" {
			text = strings.TrimSpace(prefill)
		}
		var imgBytes []byte
		if imgPath != "" {
			if b, err := s.readStorageFile(imgPath); err == nil {
				imgBytes = b
			}
		}
		items = append(items, pdfengine.StampItem{
			Page:      page,
			FieldType: ftype,
			X:         x,
			Y:         y,
			W:         w,
			H:         h,
			Text:      text,
			Checked:   valBool == 1,
			ImagePNG:  imgBytes,
		})
	}
	return items, nil
}

// --- Downloads (Authorized Only) ---

func (s *Service) GetEnvelopePDF(u *UserContext, envelopeID, kind string) ([]byte, string, error) {
	if u == nil {
		return nil, "", ErrForbidden
	}
	env, err := s.getEnvelopeRaw(envelopeID)
	if err != nil {
		return nil, "", err
	}
	if !s.canViewEnvelope(u, env) {
		return nil, "", ErrForbidden
	}

	var srcPath, finalPath, certPath string
	if err := s.db.QueryRow(`SELECT source_pdf_path, final_pdf_path, cert_pdf_path FROM envelopes WHERE id = ?`, envelopeID).
		Scan(&srcPath, &finalPath, &certPath); err != nil {
		return nil, "", ErrNotFound
	}

	switch kind {
	case "final":
		if finalPath == "" {
			return nil, "", ErrNotFound
		}
		b, err := s.readStorageFile(finalPath)
		return b, env.EnvelopeNo + "-signed.pdf", err
	case "cert":
		if certPath == "" {
			return nil, "", ErrNotFound
		}
		b, err := s.readStorageFile(certPath)
		return b, env.EnvelopeNo + "-audit-certificate.pdf", err
	default:
		b, err := s.readStorageFile(srcPath)
		return b, env.EnvelopeNo + "-source.pdf", err
	}
}

func (s *Service) GetExternalEnvelopePDF(rawToken string) ([]byte, string, error) {
	env, _, _, err := s.GetExternalSigningSession(rawToken)
	if err != nil {
		return nil, "", err
	}
	var srcPath, finalPath string
	if err := s.db.QueryRow(`SELECT source_pdf_path, final_pdf_path FROM envelopes WHERE id = ?`, env.ID).Scan(&srcPath, &finalPath); err != nil {
		return nil, "", ErrNotFound
	}
	target := srcPath
	if env.Status == "completed" && finalPath != "" {
		target = finalPath
	}
	b, err := s.readStorageFile(target)
	return b, env.EnvelopeNo + ".pdf", err
}

func (s *Service) GetEvidenceZIP(u *UserContext, envelopeID string) ([]byte, string, error) {
	if u == nil {
		return nil, "", ErrForbidden
	}
	env, err := s.getEnvelopeRaw(envelopeID)
	if err != nil {
		return nil, "", err
	}
	if !s.canViewEnvelope(u, env) {
		return nil, "", ErrForbidden
	}
	if env.Status != "completed" {
		return nil, "", fmt.Errorf("%w: evidence bundle is only available for completed envelopes", ErrConflict)
	}

	var finalPath, certPath, manifestJSON string
	if err := s.db.QueryRow(`SELECT final_pdf_path, cert_pdf_path, manifest_json FROM envelopes WHERE id = ?`, envelopeID).
		Scan(&finalPath, &certPath, &manifestJSON); err != nil {
		return nil, "", ErrNotFound
	}

	signedPDF, err := s.readStorageFile(finalPath)
	if err != nil {
		return nil, "", err
	}
	certPDF, err := s.readStorageFile(certPath)
	if err != nil {
		return nil, "", err
	}

	pubPEM := ""
	if keyRec, err := s.getSigningKeyByKeyID(env.SigningKeyID); err == nil {
		pubPEM = keyRec.PublicKeyPEM
	}

	zipBytes, err := pdfengine.BuildEvidenceZIP(pdfengine.EvidenceBundleInput{
		EnvelopeNo:   env.EnvelopeNo,
		VerifyCode:   env.VerifyCode,
		SignedPDF:    signedPDF,
		CertPDF:      certPDF,
		ManifestJSON: []byte(manifestJSON),
		SignatureB64: env.SignatureB64,
		PublicKeyPEM: pubPEM,
		SigningKeyID: env.SigningKeyID,
	})
	if err != nil {
		return nil, "", err
	}
	return zipBytes, env.EnvelopeNo + "-evidence.zip", nil
}

// --- Public Tamper Verification (Zero Document Leakage!) ---

func (s *Service) VerifyPublicDocument(uploadedPDF []byte, verifyCode, sha256Input string) (*VerificationResult, error) {
	verifyCode = strings.TrimSpace(strings.ToUpper(verifyCode))
	sha256Input = strings.TrimSpace(strings.ToLower(sha256Input))

	uploadedSHA := sha256Input
	if len(uploadedPDF) > 0 {
		uploadedSHA = ecrypto.SHA256Hex(uploadedPDF)
	}
	if uploadedSHA == "" && verifyCode == "" {
		return nil, fmt.Errorf("%w: provide either a PDF file, SHA-256 digest, or verification code", ErrValidation)
	}

	var (
		envID, envNo, title, status, vCode, finalSHA, manifestJSON, sigB64, keyID, completedAt string
	)
	var err error
	if verifyCode != "" {
		err = s.db.QueryRow(`
			SELECT id, envelope_no, title, status, verify_code, final_sha256, manifest_json, signature_b64, signing_key_id, completed_at
			FROM envelopes WHERE verify_code = ?
		`, verifyCode).Scan(&envID, &envNo, &title, &status, &vCode, &finalSHA, &manifestJSON, &sigB64, &keyID, &completedAt)
	} else {
		err = s.db.QueryRow(`
			SELECT id, envelope_no, title, status, verify_code, final_sha256, manifest_json, signature_b64, signing_key_id, completed_at
			FROM envelopes WHERE final_sha256 = ? AND status = 'completed'
		`, uploadedSHA).Scan(&envID, &envNo, &title, &status, &vCode, &finalSHA, &manifestJSON, &sigB64, &keyID, &completedAt)
	}

	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return &VerificationResult{
				Valid:             false,
				DigestMatch:       false,
				OrgSignatureValid: false,
				AuditChainValid:   false,
				CATrustStatus:     "unknown",
				UploadedSHA256:    uploadedSHA,
				VerifyCode:        verifyCode,
				Reason:            "No matching completed signature record found; file may have been tampered with or was not signed on this platform.",
			}, nil
		}
		return nil, err
	}

	if status != "completed" {
		return &VerificationResult{
			Valid:             false,
			DigestMatch:       false,
			OrgSignatureValid: false,
			AuditChainValid:   false,
			CATrustStatus:     "unknown",
			Status:            status,
			EnvelopeNo:        envNo,
			Title:             title,
			VerifyCode:        vCode,
			UploadedSHA256:    uploadedSHA,
			Reason:            fmt.Sprintf("Envelope is currently %s and has not been finalized.", status),
		}, nil
	}

	digestMatch := true
	if uploadedSHA != "" {
		digestMatch = strings.EqualFold(uploadedSHA, finalSHA)
	}

	orgSigValid := false
	pubFP := ""
	if keyRec, err := s.getSigningKeyByKeyID(keyID); err == nil {
		pubFP = keyRec.Fingerprint
		orgSigValid = ecrypto.VerifyPayload(keyRec.PublicKeyB64, []byte(manifestJSON), sigB64)
	}

	_, auditValid, _ := s.listAuditEvents(envID)

	var signerCount int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM recipients WHERE envelope_id = ? AND role_type = 'signer'`, envID).Scan(&signerCount)

	valid := digestMatch && orgSigValid && auditValid
	reason := "SHA-256 digest matches and organization Ed25519 signature is valid. Commercial CA certificate trust is unknown (self-hosted organization key)."
	if !digestMatch {
		orgSigValid = false
		valid = false
		reason = "TAMPER DETECTED: Uploaded PDF SHA-256 digest does not match the recorded signed PDF digest."
	} else if !orgSigValid {
		reason = "Organization Ed25519 signature verification failed."
	} else if !auditValid {
		reason = "Audit hash chain integrity check failed."
	}

	return &VerificationResult{
		Valid:             valid,
		DigestMatch:       digestMatch,
		OrgSignatureValid: orgSigValid,
		AuditChainValid:   auditValid,
		CATrustStatus:     "unknown",
		Status:            status,
		EnvelopeNo:        envNo,
		Title:             title,
		VerifyCode:        vCode,
		UploadedSHA256:    uploadedSHA,
		ExpectedSHA256:    finalSHA,
		SigningKeyID:      keyID,
		PublicKeyFP:       pubFP,
		CompletedAt:       completedAt,
		SignerCount:       signerCount,
		Reason:            reason,
	}, nil
}

// --- Internal Helpers ---

func (s *Service) getEnvelopeRaw(envelopeID string) (*Envelope, error) {
	row := s.db.QueryRow(`
		SELECT id, envelope_no, title, message, template_id, template_version,
		       source_sha256, page_count, pages_meta_json, status, revision, expires_at,
		       sender_user_id, sender_name, batch_id, void_reason, decline_reason,
		       verify_code, final_sha256, cert_sha256, signature_b64, signing_key_id,
		       completed_at, created_at, updated_at
		FROM envelopes WHERE id = ?
	`, envelopeID)
	env, err := scanEnvelopeSingle(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return env, nil
}

func (s *Service) canViewEnvelope(u *UserContext, env *Envelope) bool {
	if u == nil || env == nil {
		return false
	}
	if u.HasRole("admin") || u.HasRole("auditor") || env.SenderUserID == u.UserID {
		return true
	}
	var cnt int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM recipients WHERE envelope_id = ? AND user_id = ?`, env.ID, u.UserID).Scan(&cnt); err == nil && cnt > 0 {
		return true
	}
	// Seal custodian with a pending/existing grant on this envelope can also inspect it
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM seal_grants WHERE envelope_id = ? AND custodian_user_id = ?`, env.ID, u.UserID).Scan(&cnt); err == nil && cnt > 0 {
		return true
	}
	return false
}

func (s *Service) hydrateEnvelope(env *Envelope, includeAudit bool) (*Envelope, error) {
	recs, err := s.listRecipients(env.ID)
	if err != nil {
		return nil, err
	}
	env.Recipients = recs

	fields, err := s.listEnvelopeFields(env.ID, true)
	if err != nil {
		return nil, err
	}
	env.Fields = fields

	// Hydrate seal grants
	rows, err := s.db.Query(`
		SELECT g.id, g.envelope_id, g.seal_id, s.name, g.source_sha256, g.recipient_id, g.custodian_user_id, g.custodian_name, g.status, g.note, g.decided_at, g.created_at
		FROM seal_grants g
		JOIN seals s ON s.id = g.seal_id
		WHERE g.envelope_id = ?
		ORDER BY g.created_at DESC
	`, env.ID)
	if err == nil {
		defer rows.Close()
		grants := make([]SealGrant, 0)
		for rows.Next() {
			var g SealGrant
			if err := rows.Scan(&g.ID, &g.EnvelopeID, &g.SealID, &g.SealName, &g.SourceSHA256, &g.RecipientID, &g.CustodianUserID, &g.CustodianName, &g.Status, &g.Note, &g.DecidedAt, &g.CreatedAt); err == nil {
				grants = append(grants, g)
			}
		}
		env.SealGrants = grants
	}

	events, chainValid, _ := s.listAuditEvents(env.ID)
	if includeAudit {
		env.AuditEvents = events
	}

	if env.Status == "completed" {
		var manifestJSON string
		_ = s.db.QueryRow(`SELECT manifest_json FROM envelopes WHERE id = ?`, env.ID).Scan(&manifestJSON)
		sigValid := false
		pubFP := ""
		if keyRec, err := s.getSigningKeyByKeyID(env.SigningKeyID); err == nil {
			pubFP = keyRec.Fingerprint
			sigValid = ecrypto.VerifyPayload(keyRec.PublicKeyB64, []byte(manifestJSON), env.SignatureB64)
		}
		env.TrustSummary = &TrustSummary{
			DigestMatch:       env.FinalSHA256 != "",
			OrgSignatureValid: sigValid,
			AuditChainValid:   chainValid,
			CATrustStatus:     "unknown",
			SigningKeyID:      env.SigningKeyID,
			PublicKeyFP:       pubFP,
		}
	}
	return env, nil
}

func (s *Service) listRecipients(envelopeID string) ([]Recipient, error) {
	rows, err := s.db.Query(`
		SELECT id, envelope_id, role_key, role_label, role_type, step_order, auth_level,
		       user_id, name, email, phone, status, invite_token_hint, passcode_hash,
		       consent_accepted_at, signed_at, declined_at, decline_reason, reminded_at, last_ip, created_at, updated_at
		FROM recipients
		WHERE envelope_id = ?
		ORDER BY step_order ASC, created_at ASC
	`, envelopeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Recipient, 0)
	for rows.Next() {
		var r Recipient
		var passHash string
		if err := rows.Scan(&r.ID, &r.EnvelopeID, &r.RoleKey, &r.RoleLabel, &r.RoleType, &r.StepOrder, &r.AuthLevel,
			&r.UserID, &r.Name, &r.Email, &r.Phone, &r.Status, &r.InviteTokenHint, &passHash,
			&r.ConsentAcceptedAt, &r.SignedAt, &r.DeclinedAt, &r.DeclineReason, &r.RemindedAt, &r.LastIP, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		r.HasPasscode = passHash != ""
		out = append(out, r)
	}
	return out, nil
}

func (s *Service) listEnvelopeFields(envelopeID string, includeImages bool) ([]EnvelopeField, error) {
	rows, err := s.db.Query(`
		SELECT f.id, f.envelope_id, f.recipient_id, f.role_key, f.field_type, f.label,
		       f.page, f.x, f.y, f.w, f.h, f.required, f.max_length, f.prefill_value, f.sort_order,
		       COALESCE(v.value_text, ''), COALESCE(v.value_bool, 0), COALESCE(v.image_path, ''), COALESCE(v.seal_id, ''), COALESCE(v.seal_grant_id, '')
		FROM envelope_fields f
		LEFT JOIN field_values v ON v.envelope_id = f.envelope_id AND v.field_id = f.id
		WHERE f.envelope_id = ?
		ORDER BY f.page ASC, f.sort_order ASC
	`, envelopeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]EnvelopeField, 0)
	for rows.Next() {
		var f EnvelopeField
		var req, vb int
		var imgPath string
		if err := rows.Scan(&f.ID, &f.EnvelopeID, &f.RecipientID, &f.RoleKey, &f.FieldType, &f.Label,
			&f.Page, &f.X, &f.Y, &f.W, &f.H, &req, &f.MaxLength, &f.PrefillValue, &f.SortOrder,
			&f.ValueText, &vb, &imgPath, &f.SealID, &f.SealGrantID); err != nil {
			return nil, err
		}
		f.Required = req == 1
		f.ValueBool = vb == 1
		f.HasImage = imgPath != ""
		if includeImages && imgPath != "" {
			if b, err := s.readStorageFile(imgPath); err == nil {
				f.ImageDataURL = "data:image/png;base64," + base64.StdEncoding.EncodeToString(b)
			}
		}
		out = append(out, f)
	}
	return out, nil
}

func scanEnvelope(rows *sql.Rows) (*Envelope, error) {
	var e Envelope
	var pagesJSON string
	if err := rows.Scan(
		&e.ID, &e.EnvelopeNo, &e.Title, &e.Message, &e.TemplateID, &e.TemplateVersion,
		&e.SourceSHA256, &e.PageCount, &pagesJSON, &e.Status, &e.Revision, &e.ExpiresAt,
		&e.SenderUserID, &e.SenderName, &e.BatchID, &e.VoidReason, &e.DeclineReason,
		&e.VerifyCode, &e.FinalSHA256, &e.CertSHA256, &e.SignatureB64, &e.SigningKeyID,
		&e.CompletedAt, &e.CreatedAt, &e.UpdatedAt,
	); err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(pagesJSON), &e.Pages)
	if e.Pages == nil {
		e.Pages = []pdfengine.PageMeta{}
	}
	return &e, nil
}

func scanEnvelopeSingle(row *sql.Row) (*Envelope, error) {
	var e Envelope
	var pagesJSON string
	if err := row.Scan(
		&e.ID, &e.EnvelopeNo, &e.Title, &e.Message, &e.TemplateID, &e.TemplateVersion,
		&e.SourceSHA256, &e.PageCount, &pagesJSON, &e.Status, &e.Revision, &e.ExpiresAt,
		&e.SenderUserID, &e.SenderName, &e.BatchID, &e.VoidReason, &e.DeclineReason,
		&e.VerifyCode, &e.FinalSHA256, &e.CertSHA256, &e.SignatureB64, &e.SigningKeyID,
		&e.CompletedAt, &e.CreatedAt, &e.UpdatedAt,
	); err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(pagesJSON), &e.Pages)
	if e.Pages == nil {
		e.Pages = []pdfengine.PageMeta{}
	}
	return &e, nil
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
