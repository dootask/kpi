package service

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/newsletter/internal/emailnorm"
	"github.com/dootask/newsletter/internal/model"
	"github.com/dootask/newsletter/internal/smtpclient"
)

func (s *Service) ListSenderIdentities(u *model.User) ([]model.SenderIdentity, error) {
	rows, err := s.db.Query(
		`SELECT id, name, address, reply_to, unsubscribe_url, verification_status, spf_hint, dkim_hint, dmarc_hint, created_at, updated_at, row_version
		 FROM sender_identities WHERE workspace_id=? AND domain_id=? ORDER BY created_at ASC`,
		u.WorkspaceID, u.DomainID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.SenderIdentity, 0)
	for rows.Next() {
		var si model.SenderIdentity
		if rows.Scan(&si.ID, &si.Name, &si.Address, &si.ReplyTo, &si.UnsubscribeURL, &si.VerificationStatus, &si.SPFHint, &si.DKIMHint, &si.DMARCHint, &si.CreatedAt, &si.UpdatedAt, &si.RowVersion) == nil {
			out = append(out, si)
		}
	}
	return out, nil
}

func (s *Service) ListSMTPChannels(u *model.User) ([]model.SMTPChannel, error) {
	rows, err := s.db.Query(
		`SELECT id, name, mode, host, port, tls_mode, username, credential_ref, credential_masked, rate_limit_per_min, status, last_tested_at, last_test_result, created_at, updated_at, row_version
		 FROM smtp_channels WHERE workspace_id=? AND domain_id=? ORDER BY created_at ASC`,
		u.WorkspaceID, u.DomainID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.SMTPChannel, 0)
	for rows.Next() {
		var ch model.SMTPChannel
		var credRef string
		if rows.Scan(&ch.ID, &ch.Name, &ch.Mode, &ch.Host, &ch.Port, &ch.TLSMode, &ch.Username, &credRef, &ch.CredentialMasked, &ch.RateLimitPerMin, &ch.Status, &ch.LastTestedAt, &ch.LastTestResult, &ch.CreatedAt, &ch.UpdatedAt, &ch.RowVersion) == nil {
			ch.HasCredentials = credRef != ""
			// Credential secret is NEVER returned in API responses!
			out = append(out, ch)
		}
	}
	return out, nil
}

type ConfigureSMTPInput struct {
	ID              string `json:"id,omitempty"`
	Name            string `json:"name"`
	Mode            string `json:"mode"` // local_mock | smtp
	Host            string `json:"host"`
	Port            int    `json:"port"`
	TLSMode         string `json:"tls_mode"` // starttls | implicit_tls | none
	Username        string `json:"username"`
	Password        string `json:"password,omitempty"`        // write-only, NEVER read back!
	CallbackSecret  string `json:"callback_secret,omitempty"` // write-only, NEVER read back!
	RateLimitPerMin int    `json:"rate_limit_per_min"`
}

func (s *Service) ConfigureSMTPChannel(u *model.User, reqID string, in ConfigureSMTPInput) (*model.SMTPChannel, error) {
	if err := s.requireHuman(u, "admin", "ops"); err != nil {
		return nil, err
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_input", "channel name is required")
	}
	mode := strings.TrimSpace(in.Mode)
	if mode == "" {
		mode = "smtp"
	}
	if mode != "local_mock" && mode != "smtp" {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_mode", "mode must be local_mock or smtp")
	}
	if mode == "smtp" && strings.TrimSpace(in.Host) == "" {
		return nil, NewFieldErr(http.StatusUnprocessableEntity, "host_required", "SMTP host is required when mode is smtp", map[string]string{"host": "required"})
	}
	port := in.Port
	if port <= 0 {
		port = 587
	}
	tlsMode := strings.TrimSpace(in.TLSMode)
	if tlsMode == "" {
		tlsMode = "starttls"
	}
	if tlsMode != "starttls" && tlsMode != "implicit_tls" && tlsMode != "none" {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_tls_mode", "tls_mode must be starttls, implicit_tls, or none")
	}
	rate := in.RateLimitPerMin
	if rate <= 0 {
		rate = 60
	}

	ws, dom := u.WorkspaceID, u.DomainID
	now := nowUTC()
	id := strings.TrimSpace(in.ID)
	isNew := id == ""
	if isNew {
		id = newID("smtp")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var credRef, credMasked, cbSecretRef string
	if !isNew {
		_ = tx.QueryRow(`SELECT credential_ref, credential_masked, callback_secret_ref FROM smtp_channels WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, id).Scan(&credRef, &credMasked, &cbSecretRef)
	}

	if strings.TrimSpace(in.Password) != "" {
		if credRef == "" {
			credRef = "cred:" + id + ":smtp"
		}
		credMasked = "••••••••（已加密隔离写入，不可回读）"
		_, err = tx.Exec(
			`INSERT INTO smtp_credentials (credential_ref, workspace_id, domain_id, secret_value, updated_at)
			 VALUES (?,?,?,?,?)
			 ON CONFLICT(credential_ref) DO UPDATE SET secret_value=excluded.secret_value, updated_at=excluded.updated_at`,
			credRef, ws, dom, in.Password, now,
		)
		if err != nil {
			return nil, err
		}
	}

	if strings.TrimSpace(in.CallbackSecret) != "" {
		if cbSecretRef == "" {
			cbSecretRef = "cred:" + id + ":callback"
		}
		_, err = tx.Exec(
			`INSERT INTO smtp_credentials (credential_ref, workspace_id, domain_id, secret_value, updated_at)
			 VALUES (?,?,?,?,?)
			 ON CONFLICT(credential_ref) DO UPDATE SET secret_value=excluded.secret_value, updated_at=excluded.updated_at`,
			cbSecretRef, ws, dom, in.CallbackSecret, now,
		)
		if err != nil {
			return nil, err
		}
	}

	if isNew {
		if _, err := tx.Exec(
			`INSERT INTO smtp_channels (id, workspace_id, domain_id, name, mode, host, port, tls_mode, username, credential_ref, credential_masked, callback_secret_ref, rate_limit_per_min, status, last_tested_at, last_test_result, created_at, updated_at, row_version)
			 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'active','','',?,?,1)`,
			id, ws, dom, name, mode, strings.TrimSpace(in.Host), port, tlsMode, strings.TrimSpace(in.Username), credRef, credMasked, cbSecretRef, rate, now, now,
		); err != nil {
			return nil, err
		}
	} else {
		if _, err := tx.Exec(
			`UPDATE smtp_channels SET name=?, mode=?, host=?, port=?, tls_mode=?, username=?, credential_ref=?, credential_masked=?, callback_secret_ref=?, rate_limit_per_min=?, updated_at=?, row_version=row_version+1
			 WHERE workspace_id=? AND domain_id=? AND id=?`,
			name, mode, strings.TrimSpace(in.Host), port, tlsMode, strings.TrimSpace(in.Username), credRef, credMasked, cbSecretRef, rate, now, ws, dom, id,
		); err != nil {
			return nil, err
		}
	}

	// Audit log NEVER records password or callback_secret!
	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "smtp_channel.configure", "smtp_channel", id, "configured SMTP channel (credentials write-only)", "api", reqID, nil,
		map[string]any{"name": name, "mode": mode, "host": strings.TrimSpace(in.Host), "port": port, "tls_mode": tlsMode, "has_credentials": credRef != ""},
	)
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	channels, err := s.ListSMTPChannels(u)
	if err != nil {
		return nil, err
	}
	for _, ch := range channels {
		if ch.ID == id {
			cp := ch
			return &cp, nil
		}
	}
	return nil, NewErr(http.StatusNotFound, "not_found", "channel not found")
}

func (s *Service) TestSMTPChannel(ctx context.Context, u *model.User, reqID, channelID, testRecipient string) (map[string]any, error) {
	if err := s.requireHuman(u, "admin", "ops"); err != nil {
		return nil, err
	}
	orig, _, err := emailnorm.Normalize(testRecipient)
	if err != nil {
		return nil, NewFieldErr(http.StatusUnprocessableEntity, "invalid_recipient", "explicit valid test_recipient email is required", map[string]string{"test_recipient": "invalid email"})
	}
	ws, dom := u.WorkspaceID, u.DomainID
	relayCfg := s.loadRelayConfig(ws, dom, channelID)
	code, msg, connErr := s.transport.TestConnection(ctx, relayCfg)
	now := nowUTC()
	ok := connErr == nil
	resultText := msg
	if connErr != nil {
		resultText = connErr.Error()
	}

	_, _ = s.db.Exec(
		`UPDATE smtp_channels SET last_tested_at=?, last_test_result=?, updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`,
		now, resultText, now, ws, dom, channelID,
	)

	// In local_mock mode, also deposit a connectivity check message into simulated inbox
	if ok && relayCfg.Mode != "smtp" {
		eml := smtpclient.BuildEML(smtpclient.Message{
			From:      "weekly@qingshan.invalid",
			FromName:  "青杉设计周刊通道检测",
			To:        orig,
			Subject:   "SMTP 通道连通性检测（本地模拟中继）",
			TextBody:  "这是一封通道连通性检测消息，当前通道为本地模拟中继，未向外部公网投递。",
			HTMLBody:  "<p>这是一封通道连通性检测消息，当前通道为本地模拟中继，未向外部公网投递。</p>",
			MessageID: fmt.Sprintf("<smtp-test-%d@qingshan.invalid>", time.Now().UnixNano()),
		})
		_, _ = s.db.Exec(
			`INSERT INTO simulated_inbox (id, workspace_id, domain_id, campaign_id, delivery_id, recipient_email, subject, html_body, text_body, eml_content, message_id, list_unsubscribe_url, headers_json, kind, created_at)
			 VALUES (?,?,?,'','',?,'SMTP 通道连通性检测（本地模拟中继）','<p>本地模拟中继连通正常。</p>','本地模拟中继连通正常。',?,?,'','{"X-Channel-Test":"true"}','test',?)`,
			newID("inbox"), ws, dom, orig, eml, fmt.Sprintf("<smtp-test-%d@qingshan.invalid>", time.Now().UnixNano()), now,
		)
	}

	s.recordAudit(s.db, ws, dom, u.ID, u.Nickname, "smtp_channel.test", "smtp_channel", channelID, "connectivity test", "api", reqID, nil, map[string]any{"ok": ok, "smtp_code": code, "recipient_masked": emailnorm.Mask(orig)})
	return map[string]any{
		"ok":               ok,
		"channel_id":       channelID,
		"mode":             relayCfg.Mode,
		"smtp_code":        code,
		"message":          resultText,
		"recipient_masked": emailnorm.Mask(orig),
		"tested_at":        now,
	}, nil
}

func (s *Service) loadRelayConfig(ws, dom, channelID string) smtpclient.RelayConfig {
	cfg := smtpclient.RelayConfig{
		Mode:    "local_mock",
		Port:    587,
		TLSMode: "starttls",
		Timeout: 12 * time.Second,
	}
	if strings.TrimSpace(channelID) == "" {
		return cfg
	}
	var credRef string
	err := s.db.QueryRow(
		`SELECT mode, host, port, tls_mode, username, credential_ref FROM smtp_channels WHERE workspace_id=? AND domain_id=? AND id=?`,
		ws, dom, channelID,
	).Scan(&cfg.Mode, &cfg.Host, &cfg.Port, &cfg.TLSMode, &cfg.Username, &credRef)
	if err != nil {
		return cfg
	}
	if credRef != "" {
		_ = s.db.QueryRow(`SELECT secret_value FROM smtp_credentials WHERE credential_ref=?`, credRef).Scan(&cfg.Password)
	}
	return cfg
}

func (s *Service) lookupCallbackSecret(ws, dom, channelID string) string {
	if strings.TrimSpace(channelID) != "" {
		var cbRef string
		if err := s.db.QueryRow(`SELECT callback_secret_ref FROM smtp_channels WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, channelID).Scan(&cbRef); err == nil && cbRef != "" {
			var secret string
			if err := s.db.QueryRow(`SELECT secret_value FROM smtp_credentials WHERE credential_ref=?`, cbRef).Scan(&secret); err == nil && secret != "" {
				return secret
			}
		}
	}
	// Fallback to any configured callback secret or APP_SECRET
	var anySecret string
	_ = s.db.QueryRow(`SELECT secret_value FROM smtp_credentials WHERE workspace_id=? AND domain_id=? AND credential_ref LIKE '%:callback' LIMIT 1`, ws, dom).Scan(&anySecret)
	if anySecret != "" {
		return anySecret
	}
	return s.cfg.AppSecret
}

func (s *Service) ListSimulatedInbox(u *model.User, limit int) ([]model.SimulatedInboxItem, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.db.Query(
		`SELECT id, campaign_id, delivery_id, recipient_email, subject, html_body, text_body, eml_content, message_id, list_unsubscribe_url, headers_json, kind, created_at
		 FROM simulated_inbox WHERE workspace_id=? AND domain_id=? ORDER BY created_at DESC LIMIT ?`,
		u.WorkspaceID, u.DomainID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.SimulatedInboxItem, 0)
	for rows.Next() {
		var item model.SimulatedInboxItem
		var hdrRaw string
		if rows.Scan(&item.ID, &item.CampaignID, &item.DeliveryID, &item.RecipientEmail, &item.Subject, &item.HTMLBody, &item.TextBody, &item.EMLContent, &item.MessageID, &item.ListUnsubscribeURL, &hdrRaw, &item.Kind, &item.CreatedAt) == nil {
			_ = json.Unmarshal([]byte(hdrRaw), &item.Headers)
			if u.IsAI {
				item.RecipientEmail = emailnorm.Mask(item.RecipientEmail)
				item.EMLContent = ""
			}
			out = append(out, item)
		}
	}
	return out, nil
}
