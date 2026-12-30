package service

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/newsletter/internal/emailnorm"
	"github.com/dootask/newsletter/internal/model"
	"github.com/dootask/newsletter/internal/sanitize"
	"github.com/dootask/newsletter/internal/smtpclient"
)

func (s *Service) ListCampaignDeliveries(u *model.User, campaignID, statusFilter string) ([]model.Delivery, error) {
	if err := s.requireHuman(u, "admin", "ops", "reviewer", "list_admin", "editor"); err != nil {
		return nil, err
	}
	canReveal := s.hasAnyRole(u, "admin", "ops", "list_admin")
	query := `SELECT id, campaign_id, subscriber_id, email_original, display_name, content_version, consent_generation,
		status, attempt_count, message_id, last_smtp_code, last_error, uncertain_reason, retry_approved_by, retry_reason,
		queued_at, updated_at, row_version
		FROM deliveries WHERE workspace_id=? AND domain_id=? AND campaign_id=?`
	args := []any{u.WorkspaceID, u.DomainID, campaignID}
	if statusFilter != "" && statusFilter != "all" {
		query += ` AND status=?`
		args = append(args, statusFilter)
	}
	query += ` ORDER BY queued_at ASC, id ASC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.Delivery, 0)
	for rows.Next() {
		var d model.Delivery
		var emailOrig string
		if err := rows.Scan(
			&d.ID, &d.CampaignID, &d.SubscriberID, &emailOrig, &d.DisplayName, &d.ContentVersion, &d.ConsentGeneration,
			&d.Status, &d.AttemptCount, &d.MessageID, &d.LastSMTPCode, &d.LastError, &d.UncertainReason,
			&d.RetryApprovedBy, &d.RetryReason, &d.QueuedAt, &d.UpdatedAt, &d.RowVersion,
		); err == nil {
			d.EmailMasked = emailnorm.Mask(emailOrig)
			if canReveal {
				d.EmailOriginal = emailOrig
			}
			out = append(out, d)
		}
	}
	rows.Close()
	for i := range out {
		out[i].Attempts = s.listSendAttempts(u.WorkspaceID, u.DomainID, out[i].ID)
		out[i].Events = s.listDeliveryEvents(u.WorkspaceID, u.DomainID, out[i].ID)
	}
	return out, nil
}

func (s *Service) listSendAttempts(ws, dom, deliveryID string) []model.SendAttempt {
	rows, err := s.db.Query(
		`SELECT id, delivery_id, phase, smtp_code, result, detail, started_at, finished_at
		 FROM send_attempts WHERE workspace_id=? AND domain_id=? AND delivery_id=? ORDER BY started_at ASC`,
		ws, dom, deliveryID,
	)
	if err != nil {
		return []model.SendAttempt{}
	}
	defer rows.Close()
	out := make([]model.SendAttempt, 0)
	for rows.Next() {
		var a model.SendAttempt
		if rows.Scan(&a.ID, &a.DeliveryID, &a.Phase, &a.SMTPCode, &a.Result, &a.Detail, &a.StartedAt, &a.FinishedAt) == nil {
			out = append(out, a)
		}
	}
	return out
}

func (s *Service) listDeliveryEvents(ws, dom, deliveryID string) []model.DeliveryEvent {
	rows, err := s.db.Query(
		`SELECT id, delivery_id, source_event_key, kind, detail_json, is_machine_prefetch, occurred_at
		 FROM delivery_events WHERE workspace_id=? AND domain_id=? AND delivery_id=? ORDER BY occurred_at ASC`,
		ws, dom, deliveryID,
	)
	if err != nil {
		return []model.DeliveryEvent{}
	}
	defer rows.Close()
	out := make([]model.DeliveryEvent, 0)
	for rows.Next() {
		var e model.DeliveryEvent
		var dRaw string
		var mp int
		if rows.Scan(&e.ID, &e.DeliveryID, &e.SourceEventKey, &e.Kind, &dRaw, &mp, &e.OccurredAt) == nil {
			e.IsMachinePrefetch = mp == 1
			_ = json.Unmarshal([]byte(dRaw), &e.Detail)
			out = append(out, e)
		}
	}
	return out
}

// checkRuntimeEligibility re-verifies consent generation, subscriber status, and
// workspace-level suppression immediately prior to SMTP submission (NE-03).
func (s *Service) checkRuntimeEligibility(ws, dom, subscriberID, emailKey string, expectedGen int) (bool, string) {
	var curStatus string
	var curGen int
	err := s.db.QueryRow(
		`SELECT status, consent_generation FROM subscribers WHERE workspace_id=? AND domain_id=? AND id=?`,
		ws, dom, subscriberID,
	).Scan(&curStatus, &curGen)
	if err != nil {
		return false, "subscriber record missing at runtime check"
	}
	if curStatus != "active" {
		return false, fmt.Sprintf("runtime check blocked: subscriber status is '%s'", curStatus)
	}
	if curGen != expectedGen {
		return false, fmt.Sprintf("runtime check blocked: consent_generation changed (%d -> %d)", expectedGen, curGen)
	}
	reasons := s.getActiveSuppressionReasons(ws, dom, emailKey)
	if len(reasons) > 0 {
		return false, "runtime check blocked: active workspace suppression (" + strings.Join(reasons, ",") + ")"
	}
	return true, ""
}

type DispatchSummary struct {
	CampaignID        string `json:"campaign_id"`
	ProcessedCount    int    `json:"processed_count"`
	SubmittedCount    int    `json:"submitted_to_relay_count"`
	SuppressedCount   int    `json:"suppressed_count"`
	UncertainCount    int    `json:"uncertain_count"`
	FailedCount       int    `json:"failed_count"`
	RemainingQueued   int    `json:"remaining_queued"`
	CampaignStatus    string `json:"campaign_status"`
}

// ProcessCampaignQueue executes queued deliveries for a scheduled/sending campaign.
// Strictly re-checks runtime consent/suppression before each SMTP call.
// Never touches uncertain deliveries!
func (s *Service) ProcessCampaignQueue(ctx context.Context, u *model.User, campaignID, baseURL string, maxBatch int) (*DispatchSummary, error) {
	if u != nil {
		if err := s.requireHuman(u, "admin", "ops", "reviewer"); err != nil {
			return nil, err
		}
	}
	ws, dom := "default", "default"
	if u != nil {
		ws, dom = u.WorkspaceID, u.DomainID
	}

	var campCode, campStatus, senderID, channelID string
	var frozenVer int
	err := s.db.QueryRow(
		`SELECT code, status, sender_identity_id, smtp_channel_id, frozen_version_no
		 FROM campaigns WHERE workspace_id=? AND domain_id=? AND id=?`,
		ws, dom, campaignID,
	).Scan(&campCode, &campStatus, &senderID, &channelID, &frozenVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewErr(http.StatusNotFound, "not_found", "campaign not found")
	}
	if err != nil {
		return nil, err
	}
	if campStatus != "scheduled" && campStatus != "sending" {
		return nil, NewErr(http.StatusConflict, "not_dispatchable", "campaign must be scheduled or sending to dispatch queue")
	}

	if campStatus == "scheduled" {
		_, _ = s.db.Exec(`UPDATE campaigns SET status='sending', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`, nowUTC(), ws, dom, campaignID)
		campStatus = "sending"
	}

	var subjTpl, htmlTpl, textTpl string
	if err := s.db.QueryRow(
		`SELECT subject, html, text_body FROM campaign_versions WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND version_no=?`,
		ws, dom, campaignID, frozenVer,
	).Scan(&subjTpl, &htmlTpl, &textTpl); err != nil {
		return nil, err
	}

	var senderName, senderAddr, replyTo string
	_ = s.db.QueryRow(`SELECT name, address, reply_to FROM sender_identities WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, senderID).Scan(&senderName, &senderAddr, &replyTo)
	if senderAddr == "" {
		senderAddr = "weekly@qingshan.invalid"
		senderName = "青杉设计周刊"
	}
	pubName := s.GetSettingString(ws, dom, "publication_name", "青杉设计周刊")
	relayCfg := s.loadRelayConfig(ws, dom, channelID)

	if maxBatch <= 0 {
		maxBatch = 500
	}

	rows, err := s.db.Query(
		`SELECT id, subscriber_id, email_key, email_original, display_name, consent_generation, attempt_count, message_id
		 FROM deliveries WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND status='queued'
		 ORDER BY queued_at ASC LIMIT ?`,
		ws, dom, campaignID, maxBatch,
	)
	if err != nil {
		return nil, err
	}
	type delRow struct {
		id, subID, emailKey, emailOrig, displayName, msgID string
		gen, attempts                                      int
	}
	var batch []delRow
	for rows.Next() {
		var r delRow
		if rows.Scan(&r.id, &r.subID, &r.emailKey, &r.emailOrig, &r.displayName, &r.gen, &r.attempts, &r.msgID) == nil {
			batch = append(batch, r)
		}
	}
	rows.Close()

	summary := &DispatchSummary{CampaignID: campaignID}

	for _, item := range batch {
		// Re-check if campaign was paused or cancelled mid-loop
		var curCampStatus string
		_ = s.db.QueryRow(`SELECT status FROM campaigns WHERE id=?`, campaignID).Scan(&curCampStatus)
		if curCampStatus == "paused" || curCampStatus == "cancelled" {
			campStatus = curCampStatus
			break
		}

		// Lease delivery atomically
		res, err := s.db.Exec(
			`UPDATE deliveries SET status='leased', updated_at=?, row_version=row_version+1 WHERE id=? AND status='queued'`,
			nowUTC(), item.id,
		)
		if err != nil {
			continue
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			continue
		}
		summary.ProcessedCount++

		// CRITICAL: Runtime re-check right before SMTP submission (NE-03)
		startedAt := nowUTC()
		if ok, reason := s.checkRuntimeEligibility(ws, dom, item.subID, item.emailKey, item.gen); !ok {
			finishedAt := nowUTC()
			_, _ = s.db.Exec(
				`INSERT INTO send_attempts (id, workspace_id, domain_id, delivery_id, phase, smtp_code, result, detail, started_at, finished_at)
				 VALUES (?,?,?,?,'runtime_check',0,'suppressed',?,?,?)`,
				newID("att"), ws, dom, item.id, reason, startedAt, finishedAt,
			)
			_, _ = s.db.Exec(
				`UPDATE deliveries SET status='suppressed', last_error=?, updated_at=?, row_version=row_version+1 WHERE id=?`,
				reason, finishedAt, item.id,
			)
			summary.SuppressedCount++
			continue
		}

		outcome := s.executeSingleDelivery(ctx, ws, dom, campaignID, campCode, pubName, baseURL, senderName, senderAddr, replyTo, relayCfg, subjTpl, htmlTpl, textTpl, item.id, item.subID, item.emailKey, item.emailOrig, item.displayName, item.gen, item.attempts, item.msgID)
		switch outcome {
		case "submitted_to_relay":
			summary.SubmittedCount++
		case "uncertain":
			summary.UncertainCount++
		case "failed":
			summary.FailedCount++
		}
	}

	_ = s.db.QueryRow(`SELECT COUNT(*) FROM deliveries WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND status IN ('queued','leased')`, ws, dom, campaignID).Scan(&summary.RemainingQueued)
	if summary.RemainingQueued == 0 && campStatus == "sending" {
		_, _ = s.db.Exec(`UPDATE campaigns SET status='completed', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=? AND status='sending'`, nowUTC(), ws, dom, campaignID)
		campStatus = "completed"
	}
	summary.CampaignStatus = campStatus
	return summary, nil
}

func (s *Service) executeSingleDelivery(
	ctx context.Context,
	ws, dom, campaignID, campCode, pubName, baseURL, senderName, senderAddr, replyTo string,
	relayCfg smtpclient.RelayConfig,
	subjTpl, htmlTpl, textTpl string,
	deliveryID, subID, emailKey, emailOrig, displayName string,
	gen, prevAttempts int,
	msgID string,
) string {
	startedAt := nowUTC()
	unsubToken, _ := s.IssueUnsubscribeToken(ws, dom, subID, gen)
	unsubURL := strings.TrimRight(baseURL, "/") + "/public/unsubscribe?token=" + unsubToken

	vars := map[string]string{
		"name":            displayName,
		"email":           emailOrig,
		"locale":          "zh-CN",
		"publication":     pubName,
		"unsubscribe_url": unsubURL,
		"campaign_code":   campCode,
		"issue_date":      time.Now().Format("2006-01-02"),
	}
	cleanHTML, _ := sanitize.SanitizeHTML(htmlTpl)
	rSubj, _, _ := sanitize.RenderTemplate(subjTpl, vars, false)
	rHTML, _, _ := sanitize.RenderTemplate(cleanHTML, vars, true)
	rText, _, _ := sanitize.RenderTemplate(textTpl, vars, false)

	msg := smtpclient.Message{
		From:               senderAddr,
		FromName:           senderName,
		ReplyTo:            replyTo,
		To:                 emailOrig,
		Subject:            rSubj,
		TextBody:           rText,
		HTMLBody:           rHTML,
		MessageID:          msgID,
		ListUnsubscribeURL: unsubURL,
	}

	res := s.transport.Send(ctx, relayCfg, msg)
	finishedAt := nowUTC()
	attempts := prevAttempts + 1

	attResult := "ok"
	nextStatus := "submitted_to_relay"
	uncertainReason := ""
	lastErr := ""

	switch res.Outcome {
	case "submitted_to_relay":
		// SMTP 250 ONLY proves relay acceptance -> submitted_to_relay (NEVER delivered!)
		attResult = "ok"
		nextStatus = "submitted_to_relay"
	case "uncertain":
		attResult = "timeout_uncertain"
		nextStatus = "uncertain"
		uncertainReason = res.Detail
		lastErr = res.Detail
	case "hard_fail":
		attResult = "hard_fail"
		nextStatus = "failed"
		lastErr = res.Detail
	case "soft_fail":
		attResult = "soft_fail"
		lastErr = res.Detail
		if attempts >= 3 {
			nextStatus = "failed"
		} else {
			nextStatus = "queued"
		}
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nextStatus
	}
	defer tx.Rollback()

	_, _ = tx.Exec(
		`INSERT INTO send_attempts (id, workspace_id, domain_id, delivery_id, phase, smtp_code, result, detail, started_at, finished_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?)`,
		newID("att"), ws, dom, deliveryID, res.Phase, res.SMTPCode, attResult, res.Detail, startedAt, finishedAt,
	)

	_, _ = tx.Exec(
		`UPDATE deliveries SET status=?, attempt_count=?, last_smtp_code=?, last_error=?, uncertain_reason=?, updated_at=?, row_version=row_version+1 WHERE id=?`,
		nextStatus, attempts, res.SMTPCode, lastErr, uncertainReason, finishedAt, deliveryID,
	)

	if res.Outcome == "hard_fail" {
		// Record hard bounce event & workspace suppression immediately
		_, _ = tx.Exec(
			`INSERT OR IGNORE INTO delivery_events (id, workspace_id, domain_id, delivery_id, source_event_key, kind, detail_json, is_machine_prefetch, occurred_at)
			 VALUES (?,?,?,?,?,'hard_bounce',?,0,?)`,
			newID("de"), ws, dom, deliveryID, "smtp-hard:"+deliveryID+fmt.Sprintf(":%d", attempts), fmt.Sprintf(`{"smtp_code":%d}`, res.SMTPCode), finishedAt,
		)
		_, _ = tx.Exec(
			`INSERT OR IGNORE INTO suppression_entries (id, workspace_id, domain_id, email_key, email_digest, reason, source_event, note, active, reviewed_by, created_at, updated_at, row_version)
			 VALUES (?,?,?,?,?,'hard_bounce',?,'SMTP 5xx 硬退信自动抑制',1,0,?,?,1)`,
			newID("sup"), ws, dom, emailKey, emailnorm.Digest(emailKey), "smtp-5xx:"+msgID, finishedAt, finishedAt,
		)
		_, _ = tx.Exec(`UPDATE subscribers SET status='suppressed', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`, finishedAt, ws, dom, subID)
	}

	if res.Outcome == "submitted_to_relay" && relayCfg.Mode != "smtp" {
		hdrs := map[string]string{
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
			"X-Relay-Mode":          "local_mock",
			"X-SMTP-Code":           fmt.Sprintf("%d", res.SMTPCode),
		}
		hb, _ := json.Marshal(hdrs)
		_, _ = tx.Exec(
			`INSERT INTO simulated_inbox (id, workspace_id, domain_id, campaign_id, delivery_id, recipient_email, subject, html_body, text_body, eml_content, message_id, list_unsubscribe_url, headers_json, kind, created_at)
			 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'delivery',?)`,
			newID("inbox"), ws, dom, campaignID, deliveryID, emailOrig, rSubj, rHTML, rText, res.RawEML, msgID, unsubURL, string(hb), finishedAt,
		)
	}

	_ = tx.Commit()
	return nextStatus
}

// ResumePendingJobs runs on server startup.
// It recovers interrupted 'leased' deliveries back to 'queued' and NEVER auto-resends 'uncertain' deliveries (NE-04)!
func (s *Service) ResumePendingJobs() (recoveredLeased int, untouchedUncertain int) {
	now := nowUTC()
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM deliveries WHERE status='uncertain'`).Scan(&untouchedUncertain)
	res, err := s.db.Exec(`UPDATE deliveries SET status='queued', updated_at=?, row_version=row_version+1 WHERE status='leased'`, now)
	if err == nil {
		aff, _ := res.RowsAffected()
		recoveredLeased = int(aff)
	}
	return recoveredLeased, untouchedUncertain
}

type RetryUncertainInput struct {
	AcknowledgeDuplicateRisk bool   `json:"acknowledge_duplicate_risk"`
	Reason                   string `json:"reason"`
}

// RetryUncertainDelivery allows an authorized human operator to manually retry an 'uncertain'
// delivery ONLY after explicitly acknowledging duplicate-delivery risk and providing a reason (NE-04).
func (s *Service) RetryUncertainDelivery(ctx context.Context, u *model.User, reqID, deliveryID, baseURL string, in RetryUncertainInput) (*model.Delivery, error) {
	if err := s.requireHuman(u, "admin", "ops"); err != nil {
		return nil, err
	}
	if !in.AcknowledgeDuplicateRisk {
		return nil, NewFieldErr(http.StatusUnprocessableEntity, "duplicate_risk_unacknowledged", "must explicitly acknowledge potential duplicate delivery risk before retrying an uncertain item", map[string]string{"acknowledge_duplicate_risk": "must be true"})
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		return nil, NewFieldErr(http.StatusUnprocessableEntity, "reason_required", "a human review reason is required to retry an uncertain delivery", map[string]string{"reason": "required"})
	}
	ws, dom := u.WorkspaceID, u.DomainID
	var campaignID, subID, emailKey, emailOrig, displayName, status, msgID string
	var contentVer, gen, attempts int
	err := s.db.QueryRow(
		`SELECT campaign_id, subscriber_id, email_key, email_original, display_name, content_version, consent_generation, status, attempt_count, message_id
		 FROM deliveries WHERE workspace_id=? AND domain_id=? AND id=?`,
		ws, dom, deliveryID,
	).Scan(&campaignID, &subID, &emailKey, &emailOrig, &displayName, &contentVer, &gen, &status, &attempts, &msgID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewErr(http.StatusNotFound, "not_found", "delivery not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "uncertain" {
		return nil, NewErr(http.StatusConflict, "not_uncertain", "only deliveries in 'uncertain' state can use retry-uncertain")
	}

	// Re-check runtime eligibility before retrying!
	if ok, blockReason := s.checkRuntimeEligibility(ws, dom, subID, emailKey, gen); !ok {
		_, _ = s.db.Exec(`UPDATE deliveries SET status='suppressed', last_error=?, updated_at=?, row_version=row_version+1 WHERE id=?`, blockReason, nowUTC(), deliveryID)
		return nil, NewErr(http.StatusConflict, "subscriber_suppressed", blockReason)
	}

	// Record manual approval & audit
	_, _ = s.db.Exec(
		`UPDATE deliveries SET retry_approved_by=?, retry_reason=?, updated_at=?, row_version=row_version+1 WHERE id=?`,
		u.ID, reason, nowUTC(), deliveryID,
	)
	s.recordAudit(s.db, ws, dom, u.ID, u.Nickname, "delivery.retry_uncertain", "delivery", deliveryID, reason, "api", reqID,
		map[string]any{"status": "uncertain"},
		map[string]any{"acknowledge_duplicate_risk": true, "message_id": msgID},
	)

	var campCode, senderID, channelID string
	_ = s.db.QueryRow(`SELECT code, sender_identity_id, smtp_channel_id FROM campaigns WHERE id=?`, campaignID).Scan(&campCode, &senderID, &channelID)
	var subjTpl, htmlTpl, textTpl string
	_ = s.db.QueryRow(`SELECT subject, html, text_body FROM campaign_versions WHERE campaign_id=? AND version_no=?`, campaignID, contentVer).Scan(&subjTpl, &htmlTpl, &textTpl)
	var senderName, senderAddr, replyTo string
	_ = s.db.QueryRow(`SELECT name, address, reply_to FROM sender_identities WHERE id=?`, senderID).Scan(&senderName, &senderAddr, &replyTo)
	if senderAddr == "" {
		senderAddr = "weekly@qingshan.invalid"
		senderName = "青杉设计周刊"
	}
	pubName := s.GetSettingString(ws, dom, "publication_name", "青杉设计周刊")
	relayCfg := s.loadRelayConfig(ws, dom, channelID)

	s.executeSingleDelivery(ctx, ws, dom, campaignID, campCode, pubName, baseURL, senderName, senderAddr, replyTo, relayCfg, subjTpl, htmlTpl, textTpl, deliveryID, subID, emailKey, emailOrig, displayName, gen, attempts, msgID)

	// Reload delivery
	list, err := s.ListCampaignDeliveries(u, campaignID, "all")
	if err != nil {
		return nil, err
	}
	for _, d := range list {
		if d.ID == deliveryID {
			cp := d
			return &cp, nil
		}
	}
	return nil, NewErr(http.StatusNotFound, "not_found", "delivery not found after retry")
}

// ============================================================
// DSN Bounce Import & Signed Delivery Event Callbacks
// ============================================================

type BounceImportItem struct {
	MessageID  string `json:"message_id"`
	BounceType string `json:"bounce_type"` // hard_bounce | soft_bounce | complaint
	DSNCode    string `json:"dsn_code"`
	Diagnostic string `json:"diagnostic"`
	Source     string `json:"source"`
}

type BounceImportResult struct {
	Processed       int      `json:"processed"`
	SuppressedAdded int      `json:"suppressed_added"`
	Unmatched       []string `json:"unmatched"`
}

func (s *Service) ImportBounces(u *model.User, reqID string, items []BounceImportItem) (*BounceImportResult, error) {
	if err := s.requireHuman(u, "admin", "ops", "list_admin"); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, NewErr(http.StatusUnprocessableEntity, "empty_bounces", "at least one bounce record is required")
	}
	ws, dom := u.WorkspaceID, u.DomainID
	now := nowUTC()
	res := &BounceImportResult{Unmatched: make([]string, 0)}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	for idx, b := range items {
		msgID := strings.TrimSpace(b.MessageID)
		if msgID == "" {
			continue
		}
		var delID, subID, emailKey string
		err := tx.QueryRow(
			`SELECT id, subscriber_id, email_key FROM deliveries WHERE workspace_id=? AND domain_id=? AND message_id=?`,
			ws, dom, msgID,
		).Scan(&delID, &subID, &emailKey)
		if errors.Is(err, sql.ErrNoRows) {
			res.Unmatched = append(res.Unmatched, msgID)
			continue
		}
		if err != nil {
			return nil, err
		}

		kind := strings.TrimSpace(b.BounceType)
		if kind == "" {
			if strings.HasPrefix(b.DSNCode, "5") {
				kind = "hard_bounce"
			} else {
				kind = "soft_bounce"
			}
		}
		if kind != "hard_bounce" && kind != "soft_bounce" && kind != "complaint" {
			kind = "hard_bounce"
		}
		evKey := fmt.Sprintf("dsn:%s:%s:%s:%d", msgID, kind, b.DSNCode, idx)
		detBytes, _ := json.Marshal(map[string]any{"dsn_code": b.DSNCode, "diagnostic": b.Diagnostic, "source": b.Source})

		_, _ = tx.Exec(
			`INSERT OR IGNORE INTO delivery_events (id, workspace_id, domain_id, delivery_id, source_event_key, kind, detail_json, is_machine_prefetch, occurred_at)
			 VALUES (?,?,?,?,?,?,?,0,?)`,
			newID("de"), ws, dom, delID, evKey, kind, string(detBytes), now,
		)
		res.Processed++

		if kind == "hard_bounce" || kind == "complaint" {
			_, _ = tx.Exec(`UPDATE deliveries SET status='failed', last_error=?, updated_at=?, row_version=row_version+1 WHERE id=?`, "DSN "+kind+": "+b.DSNCode+" "+b.Diagnostic, now, delID)
			supRes, _ := tx.Exec(
				`INSERT OR IGNORE INTO suppression_entries (id, workspace_id, domain_id, email_key, email_digest, reason, source_event, note, active, reviewed_by, created_at, updated_at, row_version)
				 VALUES (?,?,?,?,?,?,?, ?,1,0,?,?,1)`,
				newID("sup"), ws, dom, emailKey, emailnorm.Digest(emailKey), kind, "dsn:"+msgID,
				fmt.Sprintf("DSN %s (%s): %s", kind, b.DSNCode, b.Diagnostic), now, now,
			)
			if supRes != nil {
				if aff, _ := supRes.RowsAffected(); aff > 0 {
					res.SuppressedAdded++
				}
			}
			_, _ = tx.Exec(`UPDATE subscribers SET status='suppressed', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`, now, ws, dom, subID)
			_, _ = tx.Exec(
				`INSERT INTO consent_events (id, workspace_id, domain_id, subscriber_id, generation, kind, policy_version, source, proof_ref, actor_id, occurred_at)
				 VALUES (?,?,?,?,1,?,'','dsn_import',?,?,?)`,
				newID("ce"), ws, dom, subID, "suppressed_"+kind, msgID, u.ID, now,
			)
		}
	}

	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "bounces.import", "bounce", "batch", fmt.Sprintf("processed %d DSN records", res.Processed), "api", reqID, nil, res)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return res, nil
}

type CallbackEventInput struct {
	ChannelID         string         `json:"channel_id"`
	EventID           string         `json:"event_id"`
	MessageID         string         `json:"message_id"`
	DeliveryID        string         `json:"delivery_id"`
	Kind              string         `json:"kind"` // delivered | hard_bounce | soft_bounce | complaint | open | click
	UserAgent         string         `json:"user_agent"`
	IsMachinePrefetch bool           `json:"is_machine_prefetch"`
	Detail            map[string]any `json:"detail"`
}

func (s *Service) ReceiveDeliveryEvent(rawBody []byte, signatureHeader string, in CallbackEventInput) (map[string]any, error) {
	ws, dom := "default", "default"
	if strings.TrimSpace(in.EventID) == "" {
		return nil, NewErr(http.StatusBadRequest, "missing_event_id", "event_id is required for replay protection")
	}

	// Verify HMAC-SHA256 signature against channel callback secret (or app secret)
	secret := s.lookupCallbackSecret(ws, dom, in.ChannelID)
	if secret == "" {
		return nil, NewErr(http.StatusUnauthorized, "callback_unconfigured", "callback signing secret is not configured")
	}
	sig := strings.TrimPrefix(strings.TrimSpace(signatureHeader), "sha256=")
	if sig == "" {
		return nil, NewErr(http.StatusUnauthorized, "missing_signature", "X-Newsletter-Signature header is required")
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(rawBody)
	expectedSig := hex.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(strings.ToLower(sig)), []byte(expectedSig)) {
		return nil, NewErr(http.StatusUnauthorized, "invalid_signature", "webhook signature verification failed")
	}

	// Match delivery object
	var delID, subID, emailKey string
	if strings.TrimSpace(in.DeliveryID) != "" {
		err := s.db.QueryRow(`SELECT id, subscriber_id, email_key FROM deliveries WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, in.DeliveryID).Scan(&delID, &subID, &emailKey)
		if err != nil {
			return nil, NewErr(http.StatusNotFound, "delivery_not_found", "delivery not found")
		}
	} else if strings.TrimSpace(in.MessageID) != "" {
		err := s.db.QueryRow(`SELECT id, subscriber_id, email_key FROM deliveries WHERE workspace_id=? AND domain_id=? AND message_id=?`, ws, dom, in.MessageID).Scan(&delID, &subID, &emailKey)
		if err != nil {
			return nil, NewErr(http.StatusNotFound, "delivery_not_found", "delivery not found")
		}
	} else {
		return nil, NewErr(http.StatusBadRequest, "missing_target", "delivery_id or message_id is required")
	}

	// Detect known privacy proxy / mail security scanner prefetch user agents (NE-07)
	machinePrefetch := in.IsMachinePrefetch || detectMachinePrefetchUA(in.UserAgent)
	det := in.Detail
	if det == nil {
		det = map[string]any{}
	}
	if in.UserAgent != "" {
		det["user_agent"] = in.UserAgent
	}
	detBytes, _ := json.Marshal(det)
	now := nowUTC()

	mpInt := 0
	if machinePrefetch {
		mpInt = 1
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Replay protection via UNIQUE(workspace_id, domain_id, source_event_key)
	res, err := tx.Exec(
		`INSERT OR IGNORE INTO delivery_events (id, workspace_id, domain_id, delivery_id, source_event_key, kind, detail_json, is_machine_prefetch, occurred_at)
		 VALUES (?,?,?,?,?,?,?,?,?)`,
		newID("de"), ws, dom, delID, "cb:"+in.EventID, in.Kind, string(detBytes), mpInt, now,
	)
	if err != nil {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_event_kind", err.Error())
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return map[string]any{"accepted": true, "replayed": true, "event_id": in.EventID}, nil
	}

	switch in.Kind {
	case "delivered":
		// Only a trusted verified delivery event transitions status to 'delivered'
		_, _ = tx.Exec(`UPDATE deliveries SET status='delivered', updated_at=?, row_version=row_version+1 WHERE id=?`, now, delID)
	case "hard_bounce", "complaint":
		_, _ = tx.Exec(`UPDATE deliveries SET status='failed', last_error=?, updated_at=?, row_version=row_version+1 WHERE id=?`, "callback:"+in.Kind, now, delID)
		_, _ = tx.Exec(
			`INSERT OR IGNORE INTO suppression_entries (id, workspace_id, domain_id, email_key, email_digest, reason, source_event, note, active, reviewed_by, created_at, updated_at, row_version)
			 VALUES (?,?,?,?,?,?,?,'签名回执回调自动抑制',1,0,?,?,1)`,
			newID("sup"), ws, dom, emailKey, emailnorm.Digest(emailKey), in.Kind, "cb:"+in.EventID, now, now,
		)
		_, _ = tx.Exec(`UPDATE subscribers SET status='suppressed', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`, now, ws, dom, subID)
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]any{
		"accepted":            true,
		"replayed":            false,
		"delivery_id":         delID,
		"kind":                in.Kind,
		"is_machine_prefetch": machinePrefetch,
	}, nil
}

func detectMachinePrefetchUA(ua string) bool {
	lower := strings.ToLower(ua)
	for _, sig := range []string{"applemailprivacy", "googleimageproxy", "barracuda", "proofpoint", "mimecast", "safelinks", "scanner", "bot", "prefetch", "crawler"} {
		if strings.Contains(lower, sig) {
			return true
		}
	}
	return false
}

func (s *Service) GetCampaignMetrics(u *model.User, campaignID string) (*model.CampaignMetrics, error) {
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	ws, dom := u.WorkspaceID, u.DomainID
	m := &model.CampaignMetrics{
		CampaignID:             camp.ID,
		CampaignCode:           camp.Code,
		CampaignStatus:         camp.Status,
		FrozenEligibleBaseline: camp.FrozenEligibleCount,
		FrozenExcludedCount:    camp.FrozenExcludedCount,
		TrackingEnabled:        camp.TrackingEnabled,
		TrackingDisclosure:     camp.TrackingDisclosure,
		AsOf:                   nowUTC(),
	}

	rows, err := s.db.Query(`SELECT status, COUNT(*) FROM deliveries WHERE workspace_id=? AND domain_id=? AND campaign_id=? GROUP BY status`, ws, dom, camp.ID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var st string
			var cnt int
			if rows.Scan(&st, &cnt) == nil {
				switch st {
				case "queued":
					m.QueuedCount = cnt
				case "leased":
					m.LeasedCount = cnt
				case "submitted_to_relay":
					m.SubmittedToRelayCount = cnt
				case "delivered":
					m.DeliveredCount = cnt
				case "failed":
					m.FailedCount = cnt
				case "uncertain":
					m.UncertainCount = cnt
				case "suppressed":
					m.SuppressedCount = cnt
				case "cancelled":
					m.CancelledCount = cnt
				}
			}
		}
	}

	evRows, err := s.db.Query(
		`SELECT de.kind, de.is_machine_prefetch, COUNT(*)
		 FROM delivery_events de JOIN deliveries d ON d.id=de.delivery_id
		 WHERE de.workspace_id=? AND de.domain_id=? AND d.campaign_id=?
		 GROUP BY de.kind, de.is_machine_prefetch`,
		ws, dom, camp.ID,
	)
	if err == nil {
		defer evRows.Close()
		for evRows.Next() {
			var kind string
			var mp, cnt int
			if evRows.Scan(&kind, &mp, &cnt) == nil {
				switch kind {
				case "hard_bounce":
					m.HardBounceCount += cnt
				case "soft_bounce":
					m.SoftBounceCount += cnt
				case "complaint":
					m.ComplaintCount += cnt
				case "unsubscribed_in_flight":
					m.UnsubscribedCount += cnt
				case "open":
					m.RawOpenEvents += cnt
					if mp == 1 {
						m.MachinePrefetchOpens += cnt
					}
				case "click":
					m.RawClickEvents += cnt
					if mp == 1 {
						m.MachinePrefetchClicks += cnt
					}
				}
			}
		}
	}

	_ = s.db.QueryRow(`SELECT COUNT(*) FROM export_runs WHERE workspace_id=? AND domain_id=? AND kind='campaign_eml' AND target_id=?`, ws, dom, camp.ID).Scan(&m.EMLExportCount)

	m.HonestNotes = []string{
		"SMTP 250 仅证明中继接收（submitted_to_relay），不代表已送达收件人收件箱；仅可信投递回执计入 delivered。",
		"导出 EML（eml_export_count）仅用于本地预览与验收，绝不计入真实中继提交数。",
		"DATA 后超时项保持 uncertain，重启不自动重发，且不计入已送达。",
	}
	if m.TrackingEnabled {
		m.HonestNotes = append(m.HonestNotes, "已开启可选打开/点击统计：邮件隐私代理与安全扫描器预取（machine_prefetch）已单独拆出，不可当作人工阅读证明。")
	} else {
		m.HonestNotes = append(m.HonestNotes, "默认关闭打开率像素与链接追踪，保护订户隐私。")
	}
	return m, nil
}
