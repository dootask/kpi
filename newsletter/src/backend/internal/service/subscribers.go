package service

import (
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/newsletter/internal/emailnorm"
	"github.com/dootask/newsletter/internal/model"
	"github.com/dootask/newsletter/internal/smtpclient"
)

func (s *Service) ListSubscribers(u *model.User, statusFilter, listCode, tagCode, q string, revealEmail bool, limit int) ([]model.Subscriber, error) {
	if limit <= 0 || limit > 100 {
		limit = 100
	}
	// AI or unauthorized viewers always receive masked emails.
	canReveal := revealEmail && !u.IsAI && s.hasAnyRole(u, "admin", "list_admin", "ops")

	query := `SELECT id, email_original, email_key, display_name, locale, status, consent_generation,
		policy_version, source, proof_ref, quarantine_reason, preferences_json, created_at, updated_at, row_version
		FROM subscribers WHERE workspace_id=? AND domain_id=?`
	args := []any{u.WorkspaceID, u.DomainID}

	if statusFilter != "" && statusFilter != "all" {
		query += ` AND status=?`
		args = append(args, statusFilter)
	}
	if strings.TrimSpace(q) != "" {
		like := "%" + strings.ToLower(strings.TrimSpace(q)) + "%"
		query += ` AND (LOWER(display_name) LIKE ? OR LOWER(email_key) LIKE ? OR LOWER(source) LIKE ?)`
		args = append(args, like, like, like)
	}
	if listCode != "" && listCode != "all" {
		query += ` AND id IN (SELECT m.subscriber_id FROM memberships m JOIN lists l ON l.id=m.list_id WHERE m.workspace_id=? AND m.domain_id=? AND l.code=?)`
		args = append(args, u.WorkspaceID, u.DomainID, listCode)
	}
	if tagCode != "" && tagCode != "all" {
		query += ` AND id IN (SELECT st.subscriber_id FROM subscriber_tags st JOIN tags t ON t.id=st.tag_id WHERE st.workspace_id=? AND st.domain_id=? AND t.code=?)`
		args = append(args, u.WorkspaceID, u.DomainID, tagCode)
	}
	query += ` ORDER BY created_at DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type subRow struct {
		sub      model.Subscriber
		emailKey string
	}
	rawList := make([]subRow, 0)
	for rows.Next() {
		var sub model.Subscriber
		var emailOrig, emailKey, prefRaw string
		if err := rows.Scan(
			&sub.ID, &emailOrig, &emailKey, &sub.DisplayName, &sub.Locale, &sub.Status, &sub.ConsentGeneration,
			&sub.PolicyVersion, &sub.Source, &sub.ProofRef, &sub.QuarantineReason, &prefRaw, &sub.CreatedAt, &sub.UpdatedAt, &sub.RowVersion,
		); err != nil {
			continue
		}
		sub.EmailMasked = emailnorm.Mask(emailOrig)
		if canReveal {
			sub.EmailOriginal = emailOrig
			sub.EmailKey = emailKey
		}
		_ = json.Unmarshal([]byte(prefRaw), &sub.Preferences)
		if sub.Preferences == nil {
			sub.Preferences = map[string]any{}
		}
		sub.AllowedActions = s.subscriberAllowedActions(u, sub.Status)
		rawList = append(rawList, subRow{sub: sub, emailKey: emailKey})
	}
	rows.Close()

	out := make([]model.Subscriber, 0, len(rawList))
	for _, item := range rawList {
		sub := item.sub
		sub.Lists = s.getSubscriberLists(u.WorkspaceID, u.DomainID, sub.ID)
		sub.Tags = s.getSubscriberTags(u.WorkspaceID, u.DomainID, sub.ID)
		sub.SuppressedReasons = s.getActiveSuppressionReasons(u.WorkspaceID, u.DomainID, item.emailKey)
		out = append(out, sub)
	}
	return out, nil
}

func (s *Service) subscriberAllowedActions(u *model.User, status string) []string {
	if u == nil || u.IsAI {
		return []string{"read"}
	}
	actions := []string{"read"}
	if s.hasAnyRole(u, "admin", "list_admin", "ops") {
		actions = append(actions, "export_proof")
		if status != "unsubscribed" {
			actions = append(actions, "unsubscribe")
		}
		actions = append(actions, "privacy_delete")
	}
	return actions
}

func (s *Service) getSubscriberLists(ws, dom, subID string) []string {
	rows, err := s.db.Query(
		`SELECT l.code FROM memberships m JOIN lists l ON l.id=m.list_id WHERE m.workspace_id=? AND m.domain_id=? AND m.subscriber_id=?`,
		ws, dom, subID,
	)
	if err != nil {
		return []string{}
	}
	defer rows.Close()
	out := make([]string, 0)
	for rows.Next() {
		var code string
		if err := rows.Scan(&code); err == nil {
			out = append(out, code)
		}
	}
	return out
}

func (s *Service) getSubscriberTags(ws, dom, subID string) []string {
	rows, err := s.db.Query(
		`SELECT t.code FROM subscriber_tags st JOIN tags t ON t.id=st.tag_id WHERE st.workspace_id=? AND st.domain_id=? AND st.subscriber_id=?`,
		ws, dom, subID,
	)
	if err != nil {
		return []string{}
	}
	defer rows.Close()
	out := make([]string, 0)
	for rows.Next() {
		var code string
		if err := rows.Scan(&code); err == nil {
			out = append(out, code)
		}
	}
	return out
}

func (s *Service) getActiveSuppressionReasons(ws, dom, emailKey string) []string {
	digest := emailnorm.Digest(emailKey)
	rows, err := s.db.Query(
		`SELECT DISTINCT reason FROM suppression_entries WHERE workspace_id=? AND domain_id=? AND active=1 AND (email_key=? OR email_digest=?)`,
		ws, dom, emailKey, digest,
	)
	if err != nil {
		return []string{}
	}
	defer rows.Close()
	out := make([]string, 0)
	for rows.Next() {
		var r string
		if err := rows.Scan(&r); err == nil {
			out = append(out, r)
		}
	}
	return out
}

func (s *Service) GetSubscriberConsentEvents(u *model.User, subscriberID string) ([]model.ConsentEvent, error) {
	rows, err := s.db.Query(
		`SELECT id, subscriber_id, generation, kind, policy_version, source, proof_ref, actor_id, occurred_at
		 FROM consent_events WHERE workspace_id=? AND domain_id=? AND subscriber_id=? ORDER BY occurred_at DESC`,
		u.WorkspaceID, u.DomainID, subscriberID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.ConsentEvent, 0)
	for rows.Next() {
		var e model.ConsentEvent
		if err := rows.Scan(&e.ID, &e.SubscriberID, &e.Generation, &e.Kind, &e.PolicyVersion, &e.Source, &e.ProofRef, &e.ActorID, &e.OccurredAt); err == nil {
			out = append(out, e)
		}
	}
	return out, nil
}

// ============================================================
// Public Double Opt-In Flow (POST /public/subscribe, GET/POST /public/confirm)
// ============================================================

type PublicSubscribeInput struct {
	Email         string   `json:"email"`
	DisplayName   string   `json:"display_name"`
	Locale        string   `json:"locale"`
	PolicyVersion string   `json:"policy_version"`
	ListCodes     []string `json:"list_codes"`
	Source        string   `json:"source"`
	ConsentAgreed bool     `json:"consent_agreed"`
}

type PublicSubscribeResult struct {
	Status            string `json:"status"`
	Message           string `json:"message"`
	PolicyVersion     string `json:"policy_version"`
	ConsentGeneration int    `json:"consent_generation"`
	// ConfirmToken is returned ONLY for local mock/testing convenience when no real external SMTP is configured
	// and never logged in access logs; in production SMTP mode it is delivered solely via confirmation email.
	SimulatedInboxID string `json:"simulated_inbox_id,omitempty"`
	ConfirmToken     string `json:"confirm_token,omitempty"`
}

func (s *Service) RequestSubscription(clientKey, baseURL string, in PublicSubscribeInput) (*PublicSubscribeResult, error) {
	if !s.CheckRateLimit("pub_sub:"+clientKey, 20, time.Minute) {
		return nil, NewErr(http.StatusTooManyRequests, "rate_limited", "too many subscription requests; please try again shortly")
	}
	if !in.ConsentAgreed {
		return nil, NewFieldErr(http.StatusUnprocessableEntity, "consent_required", "explicit privacy policy agreement is required", map[string]string{"consent_agreed": "must be true"})
	}
	orig, key, err := emailnorm.Normalize(in.Email)
	if err != nil {
		return nil, NewFieldErr(http.StatusUnprocessableEntity, "invalid_email", "please provide a valid email address", map[string]string{"email": "invalid email format"})
	}

	ws, dom := "default", "default"
	now := nowUTC()
	policyVer := strings.TrimSpace(in.PolicyVersion)
	if policyVer == "" {
		policyVer = s.GetSettingString(ws, dom, "privacy_policy_version", "2027-01")
	}
	locale := strings.TrimSpace(in.Locale)
	if locale == "" {
		locale = "zh-CN"
	}
	source := strings.TrimSpace(in.Source)
	if source == "" {
		source = "public_subscribe_form"
	}
	name := strings.TrimSpace(in.DisplayName)

	// Check hard_bounce / complaint suppressions: active re-subscribe CANNOT clear independent hard_bounce/complaint suppression!
	reasons := s.getActiveSuppressionReasons(ws, dom, key)
	for _, r := range reasons {
		if r == "hard_bounce" || r == "complaint" {
			return &PublicSubscribeResult{
				Status:        "suppressed_blocked",
				Message:       "该地址存在硬退信或投诉抑制记录，无法自助重新激活，需管理员独立复核处理。",
				PolicyVersion: policyVer,
			}, nil
		}
	}
	pubName := s.GetSettingString(ws, dom, "publication_name", "青杉设计周刊")

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var subID, curStatus string
	var curGen int
	err = tx.QueryRow(
		`SELECT id, status, consent_generation FROM subscribers WHERE workspace_id=? AND domain_id=? AND email_key=?`,
		ws, dom, key,
	).Scan(&subID, &curStatus, &curGen)

	eventKind := "subscribe_requested"
	newGen := 1

	if errors.Is(err, sql.ErrNoRows) {
		subID = newID("sub")
		if _, err := tx.Exec(
			`INSERT INTO subscribers (id, workspace_id, domain_id, email_original, email_key, display_name, locale, status, consent_generation, policy_version, source, proof_ref, quarantine_reason, preferences_json, created_at, updated_at, row_version)
			 VALUES (?,?,?,?,?,?,?,'pending',1,?,?,?,'','{}',?,?,1)`,
			subID, ws, dom, orig, key, name, locale, policyVer, source, "doi-request:"+now, now, now,
		); err != nil {
			return nil, err
		}
	} else if err != nil {
		return nil, err
	} else {
		// Re-subscribing after unsubscribed or pending increments consent_generation for fresh double opt-in.
		newGen = curGen + 1
		eventKind = "resubscribe_requested"
		nextStatus := "pending"
		if curStatus == "active" {
			// Already active: keep active and send fresh confirmation info without revoking current state.
			nextStatus = "active"
			newGen = curGen
		}
		if _, err := tx.Exec(
			`UPDATE subscribers SET display_name=CASE WHEN ?!='' THEN ? ELSE display_name END, locale=?, status=?, consent_generation=?, policy_version=?, source=?, updated_at=?, row_version=row_version+1
			 WHERE workspace_id=? AND domain_id=? AND id=?`,
			name, name, locale, nextStatus, newGen, policyVer, source, now, ws, dom, subID,
		); err != nil {
			return nil, err
		}
	}

	// Ensure list memberships
	listCodes := in.ListCodes
	if len(listCodes) == 0 {
		listCodes = []string{"qingshan-weekly"}
	}
	for _, lc := range listCodes {
		var listID string
		if err := tx.QueryRow(`SELECT id FROM lists WHERE workspace_id=? AND domain_id=? AND code=?`, ws, dom, lc).Scan(&listID); err == nil {
			_, _ = tx.Exec(
				`INSERT INTO memberships (id, workspace_id, domain_id, list_id, subscriber_id, status, created_at, updated_at, row_version)
				 VALUES (?,?,?,?,'subscribed',?,?,1)
				 ON CONFLICT(workspace_id, domain_id, list_id, subscriber_id) DO UPDATE SET status='subscribed', updated_at=excluded.updated_at, row_version=row_version+1`,
				newID("mem"), ws, dom, listID, subID, now, now,
			)
		}
	}

	// Append consent event
	if _, err := tx.Exec(
		`INSERT INTO consent_events (id, workspace_id, domain_id, subscriber_id, generation, kind, policy_version, source, proof_ref, actor_id, occurred_at)
		 VALUES (?,?,?,?,?,?,?,?,?,0,?)`,
		newID("ce"), ws, dom, subID, newGen, eventKind, policyVer, source, "doi-request:"+now, now,
	); err != nil {
		return nil, err
	}

	// Issue high-entropy single-use confirmation token (only digest stored)
	rawToken := randomToken(24)
	tokenDigest := sha256Hex(rawToken)
	expiresAt := time.Now().UTC().Add(48 * time.Hour).Format(time.RFC3339)
	if _, err := tx.Exec(
		`INSERT INTO confirmation_tokens (id, workspace_id, domain_id, subscriber_id, generation, token_digest, expires_at, used_at, created_at)
		 VALUES (?,?,?,?,?,?,?,'',?)`,
		newID("ct"), ws, dom, subID, newGen, tokenDigest, expiresAt, now,
	); err != nil {
		return nil, err
	}

	// Write double opt-in confirmation email into Local Simulated Inbox
	confirmURL := strings.TrimRight(baseURL, "/") + "/public/confirm?token=" + rawToken
	greeting := name
	if greeting == "" {
		greeting = "朋友"
	}
	subj := fmt.Sprintf("请确认订阅《%s》", pubName)
	htmlBody := fmt.Sprintf("<h2>您好，%s</h2><p>请访问确认页面并点击确认按钮完成《%s》双确认订阅（隐私声明版本 %s）：</p><p><a href=\"%s\">确认订阅</a></p>", greeting, pubName, policyVer, confirmURL)
	textBody := fmt.Sprintf("您好，%s\n\n请访问以下链接并点击确认按钮完成《%s》双确认订阅：\n%s", greeting, pubName, confirmURL)
	eml := smtpclient.BuildEML(smtpclient.Message{
		From:      "weekly@qingshan.invalid",
		FromName:  pubName,
		To:        orig,
		Subject:   subj,
		TextBody:  textBody,
		HTMLBody:  htmlBody,
		MessageID: fmt.Sprintf("<confirm-%s-g%d@qingshan.invalid>", subID, newGen),
	})
	inboxID := newID("inbox")
	_, _ = tx.Exec(
		`INSERT INTO simulated_inbox (id, workspace_id, domain_id, campaign_id, delivery_id, recipient_email, subject, html_body, text_body, eml_content, message_id, list_unsubscribe_url, headers_json, kind, created_at)
		 VALUES (?,?,'','','',?,?,?,?,?,?,'','{"X-Flow":"double-opt-in"}','confirmation',?)`,
		inboxID, ws, dom, orig, subj, htmlBody, textBody, eml, fmt.Sprintf("<confirm-%s-g%d@qingshan.invalid>", subID, newGen), now,
	)

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	res := &PublicSubscribeResult{
		Status:            "confirmation_sent",
		Message:           "已生成双确认邮件，请在确认页点击确认按钮激活订阅（未确认前不会收到营销邮件）。",
		PolicyVersion:     policyVer,
		ConsentGeneration: newGen,
		SimulatedInboxID:  inboxID,
	}
	// If no active external SMTP is configured, include confirm_token for local simulated inbox acceptance.
	var extSMTP int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM smtp_channels WHERE workspace_id=? AND domain_id=? AND mode='smtp' AND status='active'`, ws, dom).Scan(&extSMTP)
	if extSMTP == 0 {
		res.ConfirmToken = rawToken
	}
	return res, nil
}

type ConfirmPreviewResult struct {
	Valid             bool   `json:"valid"`
	AlreadyConfirmed  bool   `json:"already_confirmed"`
	Expired           bool   `json:"expired"`
	StaleGeneration   bool   `json:"stale_generation"`
	PublicationName   string `json:"publication_name"`
	EmailMasked       string `json:"email_masked,omitempty"`
	PolicyVersion     string `json:"policy_version,omitempty"`
	ConsentGeneration int    `json:"consent_generation,omitempty"`
	Message           string `json:"message"`
}

// PreviewConfirmation handles GET /public/confirm: READ-ONLY preview!
// NEVER activates the subscriber on GET so mail security scanners cannot auto-activate.
func (s *Service) PreviewConfirmation(rawToken string) (*ConfirmPreviewResult, error) {
	ws, dom := "default", "default"
	pubName := s.GetSettingString(ws, dom, "publication_name", "青杉设计周刊")
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return &ConfirmPreviewResult{Valid: false, PublicationName: pubName, Message: "确认链接无效或已失效"}, nil
	}
	digest := sha256Hex(rawToken)

	var subID, expiresAt, usedAt string
	var tokGen int
	err := s.db.QueryRow(
		`SELECT subscriber_id, generation, expires_at, used_at FROM confirmation_tokens WHERE workspace_id=? AND domain_id=? AND token_digest=?`,
		ws, dom, digest,
	).Scan(&subID, &tokGen, &expiresAt, &usedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return &ConfirmPreviewResult{Valid: false, PublicationName: pubName, Message: "确认链接无效或已失效"}, nil
	}
	if err != nil {
		return nil, err
	}

	var emailOrig, status, policyVer string
	var curGen int
	if err := s.db.QueryRow(
		`SELECT email_original, status, consent_generation, policy_version FROM subscribers WHERE workspace_id=? AND domain_id=? AND id=?`,
		ws, dom, subID,
	).Scan(&emailOrig, &status, &curGen, &policyVer); err != nil {
		return &ConfirmPreviewResult{Valid: false, PublicationName: pubName, Message: "确认链接无效或已失效"}, nil
	}

	if usedAt != "" {
		return &ConfirmPreviewResult{
			Valid: false, AlreadyConfirmed: true, PublicationName: pubName,
			EmailMasked: emailnorm.Mask(emailOrig), PolicyVersion: policyVer, ConsentGeneration: tokGen,
			Message: "该确认链接已使用，无需重复确认。",
		}, nil
	}
	if expTime, err := time.Parse(time.RFC3339, expiresAt); err == nil && time.Now().UTC().After(expTime) {
		return &ConfirmPreviewResult{
			Valid: false, Expired: true, PublicationName: pubName,
			EmailMasked: emailnorm.Mask(emailOrig), PolicyVersion: policyVer, ConsentGeneration: tokGen,
			Message: "确认链接已过期，请重新提交订阅申请。",
		}, nil
	}
	if tokGen != curGen {
		return &ConfirmPreviewResult{
			Valid: false, StaleGeneration: true, PublicationName: pubName,
			EmailMasked: emailnorm.Mask(emailOrig), PolicyVersion: policyVer, ConsentGeneration: tokGen,
			Message: "存在更新一代的订阅确认请求，此旧代链接已失效。",
		}, nil
	}

	return &ConfirmPreviewResult{
		Valid:             true,
		PublicationName:   pubName,
		EmailMasked:       emailnorm.Mask(emailOrig),
		PolicyVersion:     policyVer,
		ConsentGeneration: tokGen,
		Message:           "请点击下方按钮明确确认订阅；直接访问本页面不会自动激活。",
	}, nil
}

type ConfirmExecuteResult struct {
	Activated         bool   `json:"activated"`
	AlreadyConfirmed  bool   `json:"already_confirmed"`
	Status            string `json:"status"`
	ConsentGeneration int    `json:"consent_generation"`
	Message           string `json:"message"`
}

// ConfirmSubscription handles POST /public/confirm: validates high-entropy token,
// expiry, generation match, single-use, and activates subscriber cleanly.
// Never clears independent hard_bounce or complaint suppressions.
func (s *Service) ConfirmSubscription(rawToken string) (*ConfirmExecuteResult, error) {
	ws, dom := "default", "default"
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return nil, NewErr(http.StatusBadRequest, "invalid_token", "confirmation token is required")
	}
	digest := sha256Hex(rawToken)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var tokID, subID, expiresAt, usedAt string
	var tokGen int
	err = tx.QueryRow(
		`SELECT id, subscriber_id, generation, expires_at, used_at FROM confirmation_tokens WHERE workspace_id=? AND domain_id=? AND token_digest=?`,
		ws, dom, digest,
	).Scan(&tokID, &subID, &tokGen, &expiresAt, &usedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewErr(http.StatusNotFound, "token_invalid", "confirmation link is invalid or expired")
	}
	if err != nil {
		return nil, err
	}
	if usedAt != "" {
		return &ConfirmExecuteResult{
			Activated: false, AlreadyConfirmed: true, Status: "already_used", ConsentGeneration: tokGen,
			Message: "该确认链接已被使用，不会产生重复订阅。",
		}, nil
	}
	if expTime, err := time.Parse(time.RFC3339, expiresAt); err == nil && time.Now().UTC().After(expTime) {
		return nil, NewErr(http.StatusGone, "token_expired", "confirmation token has expired")
	}

	var emailKey, curStatus, policyVer string
	var curGen int
	if err := tx.QueryRow(
		`SELECT email_key, status, consent_generation, policy_version FROM subscribers WHERE workspace_id=? AND domain_id=? AND id=?`,
		ws, dom, subID,
	).Scan(&emailKey, &curStatus, &curGen, &policyVer); err != nil {
		return nil, NewErr(http.StatusNotFound, "token_invalid", "confirmation link is invalid or expired")
	}

	if tokGen != curGen {
		return nil, NewErr(http.StatusConflict, "stale_generation", "token belongs to an older consent generation and cannot activate")
	}

	// Verify independent hard_bounce / complaint suppressions are NOT cleared by re-subscription!
	var hardOrComplaint int
	_ = tx.QueryRow(
		`SELECT COUNT(*) FROM suppression_entries WHERE workspace_id=? AND domain_id=? AND active=1 AND (email_key=? OR email_digest=?) AND reason IN ('hard_bounce','complaint')`,
		ws, dom, emailKey, emailnorm.Digest(emailKey),
	).Scan(&hardOrComplaint)
	if hardOrComplaint > 0 {
		return nil, NewErr(http.StatusConflict, "suppressed_hard_or_complaint", "address has an active hard_bounce or complaint suppression that cannot be cleared by self-service confirmation")
	}

	// Mark token used atomically
	res, err := tx.Exec(`UPDATE confirmation_tokens SET used_at=? WHERE id=? AND used_at=''`, now, tokID)
	if err != nil {
		return nil, err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return &ConfirmExecuteResult{
			Activated: false, AlreadyConfirmed: true, Status: "already_used", ConsentGeneration: tokGen,
			Message: "该确认链接已被使用，不会产生重复订阅。",
		}, nil
	}

	// Clear ONLY prior 'unsubscribed' suppression because user explicitly completed fresh double opt-in generation.
	_, _ = tx.Exec(
		`UPDATE suppression_entries SET active=0, updated_at=?, row_version=row_version+1
		 WHERE workspace_id=? AND domain_id=? AND active=1 AND reason='unsubscribed' AND (email_key=? OR email_digest=?)`,
		now, ws, dom, emailKey, emailnorm.Digest(emailKey),
	)

	// Activate subscriber
	if _, err := tx.Exec(
		`UPDATE subscribers SET status='active', proof_ref=?, updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`,
		fmt.Sprintf("doi-confirmed:gen%d:%s", tokGen, now), now, ws, dom, subID,
	); err != nil {
		return nil, err
	}

	if _, err := tx.Exec(
		`INSERT INTO consent_events (id, workspace_id, domain_id, subscriber_id, generation, kind, policy_version, source, proof_ref, actor_id, occurred_at)
		 VALUES (?,?,?,?,?,'confirmed',?,'double_opt_in_post',?,0,?)`,
		newID("ce"), ws, dom, subID, tokGen, policyVer, "token:"+tokID, now,
	); err != nil {
		return nil, err
	}

	// Ensure subscriber has a current unsubscribe token for this generation
	unsubRaw := randomToken(24)
	_, _ = tx.Exec(
		`INSERT INTO unsubscribe_tokens (id, workspace_id, domain_id, subscriber_id, generation, token_digest, created_at)
		 VALUES (?,?,?,?,?,?,?)`,
		newID("ut"), ws, dom, subID, tokGen, sha256Hex(unsubRaw), now,
	)

	s.recordAudit(tx, ws, dom, 0, "public_subscriber", "subscriber.confirm", "subscriber", subID, "double opt-in POST confirmed", "public", "", map[string]any{"status": curStatus}, map[string]any{"status": "active", "generation": tokGen})

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &ConfirmExecuteResult{
		Activated:         true,
		AlreadyConfirmed:  false,
		Status:            "active",
		ConsentGeneration: tokGen,
		Message:           "双确认成功，您已正式订阅该刊物。",
	}, nil
}

// ============================================================
// Public Unsubscribe (GET /public/unsubscribe, POST /public/unsubscribe + RFC 8058)
// ============================================================

type UnsubscribePageInfo struct {
	Valid           bool   `json:"valid"`
	PublicationName string `json:"publication_name"`
	AlreadyUnsub    bool   `json:"already_unsubscribed"`
	Message         string `json:"message"`
}

func (s *Service) GetUnsubscribePageInfo(rawToken string) *UnsubscribePageInfo {
	ws, dom := "default", "default"
	pubName := s.GetSettingString(ws, dom, "publication_name", "青杉设计周刊")
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return &UnsubscribePageInfo{
			Valid:           false,
			PublicationName: pubName,
			Message:         "请通过邮件中的专属退订链接访问本页。",
		}
	}
	digest := sha256Hex(rawToken)
	var subID string
	err := s.db.QueryRow(
		`SELECT subscriber_id FROM unsubscribe_tokens WHERE workspace_id=? AND domain_id=? AND token_digest=?`,
		ws, dom, digest,
	).Scan(&subID)
	if err != nil {
		// Neutral message: do not expose internal data or reveal valid addresses.
		return &UnsubscribePageInfo{
			Valid:           false,
			PublicationName: pubName,
			Message:         "该退订链接无效或已过期。",
		}
	}
	var status string
	_ = s.db.QueryRow(`SELECT status FROM subscribers WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, subID).Scan(&status)
	return &UnsubscribePageInfo{
		Valid:           true,
		PublicationName: pubName,
		AlreadyUnsub:    status == "unsubscribed",
		Message:         "点击确认后将立即退订全部营销邮件，已进入投递通道的在途邮件无法撤回，但后续全部队列将立即阻断。",
	}
}

type UnsubscribeResult struct {
	Unsubscribed     bool   `json:"unsubscribed"`
	AlreadyProcessed bool   `json:"already_processed"`
	InFlightRace     bool   `json:"in_flight_race"`
	Message          string `json:"message"`
}

// UnsubscribeByToken executes idempotent workspace-level unsubscribe via web form or RFC 8058 one-click POST.
// Does not require login, cookies, or browser CSRF interaction; scoped strictly to setting that address unsubscribed.
func (s *Service) UnsubscribeByToken(rawToken, source string) (*UnsubscribeResult, error) {
	ws, dom := "default", "default"
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return nil, NewErr(http.StatusBadRequest, "missing_token", "unsubscribe token is required")
	}
	digest := sha256Hex(rawToken)
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var subID string
	var tokGen int
	err = tx.QueryRow(
		`SELECT subscriber_id, generation FROM unsubscribe_tokens WHERE workspace_id=? AND domain_id=? AND token_digest=?`,
		ws, dom, digest,
	).Scan(&subID, &tokGen)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewErr(http.StatusNotFound, "invalid_token", "unsubscribe token is invalid")
	}
	if err != nil {
		return nil, err
	}

	var emailKey, curStatus, policyVer string
	var curGen int
	if err := tx.QueryRow(
		`SELECT email_key, status, consent_generation, policy_version FROM subscribers WHERE workspace_id=? AND domain_id=? AND id=?`,
		ws, dom, subID,
	).Scan(&emailKey, &curStatus, &curGen, &policyVer); err != nil {
		return nil, err
	}

	// Idempotent replay: if already unsubscribed and active suppression exists, succeed without duplicate consent events!
	var activeSup int
	_ = tx.QueryRow(
		`SELECT COUNT(*) FROM suppression_entries WHERE workspace_id=? AND domain_id=? AND active=1 AND reason='unsubscribed' AND email_digest=?`,
		ws, dom, emailnorm.Digest(emailKey),
	).Scan(&activeSup)

	if curStatus == "unsubscribed" && activeSup > 0 {
		return &UnsubscribeResult{
			Unsubscribed:     true,
			AlreadyProcessed: true,
			Message:          "该地址已完成退订，不会重复记录退订事件。",
		}, nil
	}

	// Update subscriber & memberships
	if _, err := tx.Exec(
		`UPDATE subscribers SET status='unsubscribed', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`,
		now, ws, dom, subID,
	); err != nil {
		return nil, err
	}
	_, _ = tx.Exec(
		`UPDATE memberships SET status='unsubscribed', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND subscriber_id=?`,
		now, ws, dom, subID,
	)

	// Workspace-level highest-priority suppression
	_, err = tx.Exec(
		`INSERT OR IGNORE INTO suppression_entries (id, workspace_id, domain_id, email_key, email_digest, reason, source_event, note, active, reviewed_by, created_at, updated_at, row_version)
		 VALUES (?,?,?, ?,?,'unsubscribed',?, '工作区级一键退订（高于所有名单偏好）', 1, 0, ?, ?, 1)`,
		newID("sup"), ws, dom, emailKey, emailnorm.Digest(emailKey), source+":"+now, now, now,
	)
	if err != nil {
		return nil, err
	}

	// Append single effective consent event
	if _, err := tx.Exec(
		`INSERT INTO consent_events (id, workspace_id, domain_id, subscriber_id, generation, kind, policy_version, source, proof_ref, actor_id, occurred_at)
		 VALUES (?,?,?,?,?,'unsubscribed',?,?,?,0,?)`,
		newID("ce"), ws, dom, subID, curGen, policyVer, source, "unsub-token-gen"+fmt.Sprintf("%d", tokGen), now,
	); err != nil {
		return nil, err
	}

	// Check for in-flight (leased) deliveries to record honest race timeline; block all queued items immediately!
	inFlightRace := false
	rows, err := tx.Query(
		`SELECT id FROM deliveries WHERE workspace_id=? AND domain_id=? AND subscriber_id=? AND status='leased'`,
		ws, dom, subID,
	)
	if err == nil {
		var leasedIDs []string
		for rows.Next() {
			var did string
			if rows.Scan(&did) == nil {
				leasedIDs = append(leasedIDs, did)
			}
		}
		rows.Close()
		for _, did := range leasedIDs {
			inFlightRace = true
			_, _ = tx.Exec(
				`INSERT OR IGNORE INTO delivery_events (id, workspace_id, domain_id, delivery_id, source_event_key, kind, detail_json, is_machine_prefetch, occurred_at)
				 VALUES (?,?,?,?,?,'unsubscribed_in_flight','{"note":"退订与在途提交存在竞态，已发送网络请求无法收回，后续全部投递已阻断"}',0,?)`,
				newID("de"), ws, dom, did, "unsub-race:"+did, now,
			)
		}
	}

	// Suppress all queued (not yet leased/submitted) deliveries for this subscriber immediately
	_, _ = tx.Exec(
		`UPDATE deliveries SET status='suppressed', last_error='unsubscribed prior to submission', updated_at=?, row_version=row_version+1
		 WHERE workspace_id=? AND domain_id=? AND subscriber_id=? AND status='queued'`,
		now, ws, dom, subID,
	)

	s.recordAudit(tx, ws, dom, 0, "public_subscriber", "subscriber.unsubscribe", "subscriber", subID, source, "public", "", map[string]any{"status": curStatus}, map[string]any{"status": "unsubscribed", "in_flight_race": inFlightRace})

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	msg := "退订已立即生效，后续营销邮件将全部阻断。"
	if inFlightRace {
		msg = "退订已立即生效；检测到一封在途投递请求，已在时间线如实记录（已在途邮件无法收回，后续全部投递已阻断）。"
	}
	return &UnsubscribeResult{
		Unsubscribed:     true,
		AlreadyProcessed: false,
		InFlightRace:     inFlightRace,
		Message:          msg,
	}, nil
}

// IssueUnsubscribeToken returns a fresh raw unsubscribe token for a subscriber (storing only its digest).
func (s *Service) IssueUnsubscribeToken(ws, dom, subID string, gen int) (string, error) {
	raw := randomToken(24)
	_, err := s.db.Exec(
		`INSERT INTO unsubscribe_tokens (id, workspace_id, domain_id, subscriber_id, generation, token_digest, created_at) VALUES (?,?,?,?,?,?,?)`,
		newID("ut"), ws, dom, subID, gen, sha256Hex(raw), nowUTC(),
	)
	return raw, err
}

// ============================================================
// CSV Import Preview & Commit (with Quarantine & Suppression Guard)
// ============================================================

type ImportPreviewInput struct {
	CSVContent    string `json:"csv_content"`
	SourceName    string `json:"source_name"`
	PolicyVersion string `json:"policy_version"`
	DefaultList   string `json:"default_list"`
}

func (s *Service) PreviewSubscriberImport(u *model.User, in ImportPreviewInput) (*model.ImportRun, error) {
	ws, dom := u.WorkspaceID, u.DomainID
	rawCSV := strings.TrimPrefix(strings.TrimSpace(in.CSVContent), "\uFEFF")
	if rawCSV == "" {
		return nil, NewErr(http.StatusUnprocessableEntity, "empty_csv", "csv_content is required")
	}
	if len(rawCSV) > 10*1024*1024 {
		return nil, NewErr(http.StatusRequestEntityTooLarge, "csv_too_large", "CSV exceeds 10 MB limit")
	}
	sourceName := strings.TrimSpace(in.SourceName)
	if sourceName == "" {
		sourceName = "csv_import"
	}
	policyVer := strings.TrimSpace(in.PolicyVersion)
	if policyVer == "" {
		policyVer = s.GetSettingString(ws, dom, "privacy_policy_version", "2027-01")
	}
	defaultList := strings.TrimSpace(in.DefaultList)
	if defaultList == "" {
		defaultList = "qingshan-weekly"
	}

	r := csv.NewReader(strings.NewReader(rawCSV))
	r.TrimLeadingSpace = true
	headers, err := r.Read()
	if err != nil {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_csv", "unable to parse CSV header: "+err.Error())
	}
	colIdx := map[string]int{}
	for i, h := range headers {
		colIdx[strings.ToLower(strings.TrimSpace(h))] = i
	}
	if _, ok := colIdx["email"]; !ok {
		return nil, NewErr(http.StatusUnprocessableEntity, "missing_email_column", "CSV must contain an 'email' column")
	}

	getCol := func(rec []string, keys ...string) string {
		for _, k := range keys {
			if idx, ok := colIdx[k]; ok && idx < len(rec) {
				return strings.TrimSpace(rec[idx])
			}
		}
		return ""
	}

	run := &model.ImportRun{
		ID:            newID("imp"),
		Kind:          "subscribers",
		Status:        "previewed",
		SourceName:    sourceName,
		PolicyVersion: policyVer,
		Rows:          make([]model.ImportPreviewRow, 0),
		CreatedBy:     u.ID,
		CreatedAt:     nowUTC(),
	}

	rowNum := 1
	for {
		rec, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		rowNum++
		if rowNum > 10001 {
			return nil, NewErr(http.StatusRequestEntityTooLarge, "too_many_rows", "CSV exceeds 10,000 rows limit")
		}
		if err != nil {
			run.TotalRows++
			run.ErrorRows++
			run.Rows = append(run.Rows, model.ImportPreviewRow{
				RowNumber: rowNum, Action: "invalid", Issues: []string{"CSV parse error: " + err.Error()},
			})
			continue
		}

		emailRaw := getCol(rec, "email")
		name := getCol(rec, "display_name", "name")
		locale := getCol(rec, "locale")
		if locale == "" {
			locale = "zh-CN"
		}
		listsRaw := getCol(rec, "lists", "list")
		var listCodes []string
		if listsRaw != "" {
			for _, p := range strings.FieldsFunc(listsRaw, func(r rune) bool { return r == ';' || r == '|' }) {
				if v := strings.TrimSpace(p); v != "" {
					listCodes = append(listCodes, v)
				}
			}
		}
		if len(listCodes) == 0 {
			listCodes = []string{defaultList}
		}
		rowSource := getCol(rec, "source")
		if rowSource == "" {
			rowSource = sourceName
		}
		proofRef := getCol(rec, "proof_ref", "consent_proof", "proof")

		run.TotalRows++
		orig, key, normErr := emailnorm.Normalize(emailRaw)
		if normErr != nil {
			run.ErrorRows++
			run.Rows = append(run.Rows, model.ImportPreviewRow{
				RowNumber: rowNum, Email: emailRaw, Name: name, Locale: locale, Lists: listCodes, Source: rowSource, ProofRef: proofRef,
				Action: "invalid", Issues: []string{"邮箱格式无效"},
			})
			continue
		}

		// Check workspace-level suppression or existing unsubscribed/suppressed status
		supReasons := s.getActiveSuppressionReasons(ws, dom, key)
		var existingStatus string
		_ = s.db.QueryRow(`SELECT status FROM subscribers WHERE workspace_id=? AND domain_id=? AND email_key=?`, ws, dom, key).Scan(&existingStatus)

		if len(supReasons) > 0 || existingStatus == "unsubscribed" || existingStatus == "suppressed" {
			act := "skip_suppressed"
			issue := "该地址在工作区抑制清单中，CSV 导入不可复活或通过换名单发送"
			if existingStatus == "unsubscribed" || (len(supReasons) == 1 && supReasons[0] == "unsubscribed") {
				act = "skip_unsubscribed"
				issue = "该地址已退订，CSV 导入严禁提升同意代次或复活退订订户"
			}
			run.SkippedRows++
			run.Rows = append(run.Rows, model.ImportPreviewRow{
				RowNumber: rowNum, Email: orig, EmailKey: key, Name: name, Locale: locale, Lists: listCodes, Source: rowSource, ProofRef: proofRef,
				Action: act, Issues: []string{issue},
			})
			continue
		}

		if proofRef == "" {
			run.QuarantineRows++
			run.Rows = append(run.Rows, model.ImportPreviewRow{
				RowNumber: rowNum, Email: orig, EmailKey: key, Name: name, Locale: locale, Lists: listCodes, Source: rowSource, ProofRef: "",
				Action: "quarantine", Issues: []string{"缺少可验证同意依据（proof_ref），导入后将进入隔离队列，不能用于发信"},
			})
			continue
		}

		act := "create_active"
		if existingStatus == "active" {
			act = "update_metadata"
		} else if existingStatus == "pending" {
			// CSV cannot elevate pending subscriber without double opt-in unless treated as quarantine/keep pending!
			act = "quarantine"
			run.QuarantineRows++
			run.Rows = append(run.Rows, model.ImportPreviewRow{
				RowNumber: rowNum, Email: orig, EmailKey: key, Name: name, Locale: locale, Lists: listCodes, Source: rowSource, ProofRef: proofRef,
				Action: act, Issues: []string{"该地址正处于待双确认状态，CSV 导入不提升同意代次"},
			})
			continue
		}

		run.ValidRows++
		run.Rows = append(run.Rows, model.ImportPreviewRow{
			RowNumber: rowNum, Email: orig, EmailKey: key, Name: name, Locale: locale, Lists: listCodes, Source: rowSource, ProofRef: proofRef,
			Action: act, Issues: []string{},
		})
	}

	// Persist import_run + import_rows
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(
		`INSERT INTO import_runs (id, workspace_id, domain_id, kind, status, source_name, policy_version, total_rows, valid_rows, quarantine_rows, skipped_rows, error_rows, created_by, created_at, updated_at, committed_at, row_version)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'',1)`,
		run.ID, ws, dom, run.Kind, run.Status, run.SourceName, run.PolicyVersion, run.TotalRows, run.ValidRows, run.QuarantineRows, run.SkippedRows, run.ErrorRows, u.ID, run.CreatedAt, run.CreatedAt,
	); err != nil {
		return nil, err
	}
	for _, row := range run.Rows {
		pBytes, _ := json.Marshal(row)
		iBytes, _ := json.Marshal(row.Issues)
		if _, err := tx.Exec(
			`INSERT INTO import_rows (id, workspace_id, domain_id, import_run_id, row_number, source_key, payload_json, action, issues_json, created_at)
			 VALUES (?,?,?,?,?,?,?,?,?,?)`,
			newID("ir"), ws, dom, run.ID, row.RowNumber, row.EmailKey, string(pBytes), row.Action, string(iBytes), run.CreatedAt,
		); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return run, nil
}

func (s *Service) CommitSubscriberImport(u *model.User, reqID, importID string, confirmSourceProof bool) (*model.ImportRun, error) {
	if err := s.requireHuman(u, "admin", "list_admin"); err != nil {
		return nil, err
	}
	if !confirmSourceProof {
		return nil, NewErr(http.StatusUnprocessableEntity, "confirmation_required", "administrator must confirm source proof responsibility before committing import")
	}
	ws, dom := u.WorkspaceID, u.DomainID
	run, err := s.GetImportRun(u, importID)
	if err != nil {
		return nil, err
	}
	if run.Status == "committed" {
		return run, nil
	}

	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	for _, row := range run.Rows {
		if row.Action == "invalid" || row.Action == "skip_suppressed" || row.Action == "skip_unsubscribed" {
			continue
		}
		// Re-check suppression & existing status inside transaction (no revival, no consent_generation elevation!)
		var existingID, existingStatus string
		var existingGen int
		err := tx.QueryRow(
			`SELECT id, status, consent_generation FROM subscribers WHERE workspace_id=? AND domain_id=? AND email_key=?`,
			ws, dom, row.EmailKey,
		).Scan(&existingID, &existingStatus, &existingGen)

		var activeSup int
		_ = tx.QueryRow(
			`SELECT COUNT(*) FROM suppression_entries WHERE workspace_id=? AND domain_id=? AND active=1 AND (email_key=? OR email_digest=?)`,
			ws, dom, row.EmailKey, emailnorm.Digest(row.EmailKey),
		).Scan(&activeSup)
		if activeSup > 0 || existingStatus == "unsubscribed" || existingStatus == "suppressed" {
			// Strictly skip — never revive or add to new list!
			continue
		}

		subID := existingID
		if errors.Is(err, sql.ErrNoRows) {
			subID = newID("sub")
			status := "active"
			qReason := ""
			ceKind := "imported_verified"
			if row.Action == "quarantine" || row.ProofRef == "" {
				status = "quarantined"
				qReason = "导入缺少可验证同意依据，已进入隔离队列不可发送"
				ceKind = "imported_quarantined"
			}
			if _, err := tx.Exec(
				`INSERT INTO subscribers (id, workspace_id, domain_id, email_original, email_key, display_name, locale, status, consent_generation, policy_version, source, proof_ref, quarantine_reason, preferences_json, created_at, updated_at, row_version)
				 VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?, '{}', ?, ?, 1)`,
				subID, ws, dom, row.Email, row.EmailKey, row.Name, row.Locale, status, run.PolicyVersion, row.Source, row.ProofRef, qReason, now, now,
			); err != nil {
				return nil, err
			}
			if _, err := tx.Exec(
				`INSERT INTO consent_events (id, workspace_id, domain_id, subscriber_id, generation, kind, policy_version, source, proof_ref, actor_id, occurred_at)
				 VALUES (?,?,?,?,1,?,?,?,?,?,?)`,
				newID("ce"), ws, dom, subID, ceKind, run.PolicyVersion, row.Source, row.ProofRef, u.ID, now,
			); err != nil {
				return nil, err
			}
			// Issue unsubscribe token for active imported subscriber
			if status == "active" {
				_, _ = tx.Exec(
					`INSERT INTO unsubscribe_tokens (id, workspace_id, domain_id, subscriber_id, generation, token_digest, created_at) VALUES (?,?,?,?,1,?,?)`,
					newID("ut"), ws, dom, subID, sha256Hex(randomToken(24)), now,
				)
			}
		} else if err == nil {
			// Existing active/pending/quarantined: NEVER elevate consent_generation or status from CSV!
			if row.Name != "" {
				_, _ = tx.Exec(
					`UPDATE subscribers SET display_name=?, updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`,
					row.Name, now, ws, dom, subID,
				)
			}
		}

		// Attach lists for non-suppressed, non-unsubscribed subscribers
		for _, lc := range row.Lists {
			var listID string
			if err := tx.QueryRow(`SELECT id FROM lists WHERE workspace_id=? AND domain_id=? AND code=?`, ws, dom, lc).Scan(&listID); err == nil {
				_, _ = tx.Exec(
					`INSERT OR IGNORE INTO memberships (id, workspace_id, domain_id, list_id, subscriber_id, status, created_at, updated_at, row_version)
					 VALUES (?,?,?,?,?,'subscribed',?,?,1)`,
					newID("mem"), ws, dom, listID, subID, now, now,
				)
			}
		}
	}

	if _, err := tx.Exec(
		`UPDATE import_runs SET status='committed', committed_at=?, updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`,
		now, now, ws, dom, importID,
	); err != nil {
		return nil, err
	}
	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "subscribers.import.commit", "import_run", importID, "admin confirmed source proof", "api", reqID, map[string]any{"status": "previewed"}, map[string]any{"status": "committed", "valid": run.ValidRows, "quarantined": run.QuarantineRows, "skipped": run.SkippedRows})

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetImportRun(u, importID)
}

func (s *Service) GetImportRun(u *model.User, importID string) (*model.ImportRun, error) {
	var run model.ImportRun
	err := s.db.QueryRow(
		`SELECT id, kind, status, source_name, policy_version, total_rows, valid_rows, quarantine_rows, skipped_rows, error_rows, created_by, created_at, committed_at
		 FROM import_runs WHERE workspace_id=? AND domain_id=? AND id=?`,
		u.WorkspaceID, u.DomainID, importID,
	).Scan(&run.ID, &run.Kind, &run.Status, &run.SourceName, &run.PolicyVersion, &run.TotalRows, &run.ValidRows, &run.QuarantineRows, &run.SkippedRows, &run.ErrorRows, &run.CreatedBy, &run.CreatedAt, &run.CommittedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewErr(http.StatusNotFound, "not_found", "import run not found")
	}
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(
		`SELECT payload_json FROM import_rows WHERE workspace_id=? AND domain_id=? AND import_run_id=? ORDER BY row_number ASC`,
		u.WorkspaceID, u.DomainID, importID,
	)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var raw string
			if rows.Scan(&raw) == nil {
				var r model.ImportPreviewRow
				if json.Unmarshal([]byte(raw), &r) == nil {
					run.Rows = append(run.Rows, r)
				}
			}
		}
	}
	return &run, nil
}

// ============================================================
// Suppressions & Privacy Deletion
// ============================================================

func (s *Service) ListSuppressions(u *model.User, reason string) ([]model.SuppressionEntry, error) {
	canReveal := !u.IsAI && s.hasAnyRole(u, "admin", "list_admin", "ops")
	query := `SELECT id, email_key, email_digest, reason, source_event, note, active, reviewed_by, created_at, updated_at, row_version
		FROM suppression_entries WHERE workspace_id=? AND domain_id=?`
	args := []any{u.WorkspaceID, u.DomainID}
	if reason != "" && reason != "all" {
		query += ` AND reason=?`
		args = append(args, reason)
	}
	query += ` ORDER BY active DESC, created_at DESC`
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.SuppressionEntry, 0)
	for rows.Next() {
		var e model.SuppressionEntry
		var key string
		var activeInt int
		if err := rows.Scan(&e.ID, &key, &e.EmailDigest, &e.Reason, &e.SourceEvent, &e.Note, &activeInt, &e.ReviewedBy, &e.CreatedAt, &e.UpdatedAt, &e.RowVersion); err == nil {
			e.Active = activeInt == 1
			if key != "" {
				e.EmailMasked = emailnorm.Mask(key)
				if canReveal {
					e.EmailKey = key
				}
			} else {
				e.EmailMasked = "erased:" + e.EmailDigest[:10] + "..."
			}
			out = append(out, e)
		}
	}
	return out, nil
}

func (s *Service) AddSuppression(u *model.User, reqID, emailRaw, reason, note string) (*model.SuppressionEntry, error) {
	if err := s.requireHuman(u, "admin", "list_admin", "ops"); err != nil {
		return nil, err
	}
	_, key, err := emailnorm.Normalize(emailRaw)
	if err != nil {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_email", "invalid email address")
	}
	if reason != "unsubscribed" && reason != "hard_bounce" && reason != "complaint" && reason != "manual" {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_reason", "reason must be unsubscribed, hard_bounce, complaint, or manual")
	}
	ws, dom := u.WorkspaceID, u.DomainID
	now := nowUTC()
	digest := emailnorm.Digest(key)
	id := newID("sup")

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT OR IGNORE INTO suppression_entries (id, workspace_id, domain_id, email_key, email_digest, reason, source_event, note, active, reviewed_by, created_at, updated_at, row_version)
		 VALUES (?,?,?,?,?,?,?, ?,1,?,?,?,1)`,
		id, ws, dom, key, digest, reason, "manual:"+now, note, u.ID, now, now,
	)
	if err != nil {
		return nil, err
	}

	nextSubStatus := "suppressed"
	if reason == "unsubscribed" {
		nextSubStatus = "unsubscribed"
	}
	_, _ = tx.Exec(
		`UPDATE subscribers SET status=?, updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND email_key=?`,
		nextSubStatus, now, ws, dom, key,
	)
	_, _ = tx.Exec(
		`UPDATE deliveries SET status='suppressed', last_error=?, updated_at=?, row_version=row_version+1
		 WHERE workspace_id=? AND domain_id=? AND email_key=? AND status='queued'`,
		"suppressed:"+reason, now, ws, dom, key,
	)

	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "suppression.add", "suppression", id, note, "api", reqID, nil, map[string]any{"email_masked": emailnorm.Mask(key), "reason": reason})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.SuppressionEntry{
		ID: id, EmailMasked: emailnorm.Mask(key), EmailKey: key, EmailDigest: digest,
		Reason: reason, SourceEvent: "manual:" + now, Note: note, Active: true, ReviewedBy: u.ID,
		RowVersion: 1, CreatedAt: now, UpdatedAt: now,
	}, nil
}

// PrivacyDeleteSubscriber anonymizes personal email/name while preserving the minimal
// suppression digest so privacy deletion never re-exposes the user to future mailings.
func (s *Service) PrivacyDeleteSubscriber(u *model.User, reqID, subscriberID, reason string) error {
	if err := s.requireHuman(u, "admin", "list_admin"); err != nil {
		return err
	}
	ws, dom := u.WorkspaceID, u.DomainID
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var emailKey string
	var curGen int
	err = tx.QueryRow(`SELECT email_key, consent_generation FROM subscribers WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, subscriberID).Scan(&emailKey, &curGen)
	if errors.Is(err, sql.ErrNoRows) {
		return NewErr(http.StatusNotFound, "not_found", "subscriber not found")
	}
	if err != nil {
		return err
	}
	digest := emailnorm.Digest(emailKey)

	// Retain minimal suppression digest (email_key cleared, digest preserved)
	_, _ = tx.Exec(
		`INSERT OR IGNORE INTO suppression_entries (id, workspace_id, domain_id, email_key, email_digest, reason, source_event, note, active, reviewed_by, created_at, updated_at, row_version)
		 VALUES (?,?,?,'',?,'unsubscribed','privacy_delete','隐私退出后保留最小抑制摘要，防止后续导入误发',1,?,?,?,1)`,
		newID("sup"), ws, dom, digest, u.ID, now, now,
	)
	_, _ = tx.Exec(
		`UPDATE suppression_entries SET email_key='', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND email_digest=?`,
		now, ws, dom, digest,
	)
	anonKey := "erased-" + digest[:12] + "@erased.invalid"
	_, _ = tx.Exec(
		`UPDATE subscribers SET email_original=?, email_key=?, display_name='[已隐私擦除]', status='suppressed', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`,
		anonKey, anonKey, now, ws, dom, subscriberID,
	)
	_, _ = tx.Exec(
		`INSERT INTO consent_events (id, workspace_id, domain_id, subscriber_id, generation, kind, policy_version, source, proof_ref, actor_id, occurred_at)
		 VALUES (?,?,?,?,?,'privacy_deleted','','admin_privacy_exit',?,?,?)`,
		newID("ce"), ws, dom, subscriberID, curGen, reason, u.ID, now,
	)
	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "subscriber.privacy_delete", "subscriber", subscriberID, reason, "api", reqID, nil, map[string]any{"digest_retained": digest[:12]})
	return tx.Commit()
}
