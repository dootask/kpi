package seed

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"time"

	"github.com/dootask/newsletter/internal/emailnorm"
	"github.com/dootask/newsletter/internal/smtpclient"
)

const (
	DemoConfirmTokenWangKe = "demo-confirm-wangke-gen1-9f8e7d6c5b4a"
	DemoUnsubTokenChenChen = "demo-unsub-chenchen-gen1-1a2b3c4d5e6f"
	DemoUnsubTokenLiMu     = "demo-unsub-limu-gen1-2b3c4d5e6f7a"
	DemoUnsubTokenZhouZhou = "demo-unsub-zhouzhou-gen1-3c4d5e6f7a8b"
)

func sha256Hex(raw string) string {
	s := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(s[:])
}

// EnsureSeed initializes the realistic Chinese demo workspace “青杉设计周刊”
// on first startup when no subscribers exist and skipSeed is false.
func EnsureSeed(db *sql.DB, skipSeed bool) error {
	if skipSeed {
		return nil
	}
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM subscribers WHERE workspace_id='default' AND domain_id='default'`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)
	ws, dom := "default", "default"

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// 1. Settings: Publication profile & privacy policy
	settings := [][2]string{
		{"publication_name", `"青杉设计周刊"`},
		{"privacy_policy_version", `"2027-01"`},
		{"privacy_policy_summary", `"您自愿订阅《青杉设计周刊》设计趋势与案例精选，我们仅将邮箱用于周刊投递与退订管理，绝不向第三方出售或共享名单，您可随时通过每封邮件底部链接或 RFC 8058 一键退订。"`},
		{"default_timezone", `"Asia/Shanghai"`},
		{"public_subscribe_enabled", `true`},
		{"test_recipient_allowlist", `["shenzhi@qingshan.invalid","jiangyu@qingshan.invalid","moyan@qingshan.invalid","qa@qingshan.invalid"]`},
		{"team_directory", `[{"user_id":101,"name":"沈知","role":"editor","title":"周刊编辑"},{"user_id":102,"name":"江予","role":"reviewer","title":"独立复核人"},{"user_id":103,"name":"莫言","role":"ops","title":"通道运维"}]`},
	}
	for _, kv := range settings {
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO settings (workspace_id, domain_id, key, value_json, updated_by, updated_at) VALUES (?,?,?,?,0,?)`,
			ws, dom, kv[0], kv[1], now,
		); err != nil {
			return err
		}
	}

	// 2. Role bindings for demo personas (沈知=101 编辑, 江予=102 复核人, 莫言=103 运维)
	roles := []struct {
		id     string
		userID int64
		role   string
	}{
		{"rb-shenzhi-editor", 101, "editor"},
		{"rb-jiangyu-reviewer", 102, "reviewer"},
		{"rb-jiangyu-list", 102, "list_admin"},
		{"rb-moyan-ops", 103, "ops"},
		{"rb-moyan-admin", 103, "admin"},
	}
	for _, r := range roles {
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO role_bindings (id, workspace_id, domain_id, user_id, role, created_at, updated_at, row_version) VALUES (?,?,?,?,?,?,?,1)`,
			r.id, ws, dom, r.userID, r.role, now, now,
		); err != nil {
			return err
		}
	}

	// 3. Mailing Lists & Tags
	if _, err := tx.Exec(
		`INSERT INTO lists (id, workspace_id, domain_id, code, title, description, status, created_at, updated_at, row_version) VALUES
		('list-weekly','default','default','qingshan-weekly','青杉设计周刊主刊','每周一 09:00 推送的品牌视觉与交互设计精选','active',?,?,1),
		('list-brand','default','default','brand-focus','品牌观察专刊','季度深度品牌案例与包装观察特辑','active',?,?,1)`,
		now, now, now, now,
	); err != nil {
		return err
	}

	if _, err := tx.Exec(
		`INSERT INTO tags (id, workspace_id, domain_id, code, name, color, created_at, updated_at, row_version) VALUES
		('tag-brand','default','default','brand-visual','品牌视觉','#2F7AE5',?,?,1),
		('tag-ux','default','default','ui-craft','界面工艺','#347D1A',?,?,1),
		('tag-doi','default','default','double-opt-in','双确认合规','#A05E00',?,?,1)`,
		now, now, now, now, now, now,
	); err != nil {
		return err
	}

	// 4. Five fictional .invalid subscribers:
	// 陈晨、李沐、周舟 (active) | 王珂 (pending) | 刘安 (unsubscribed)
	subs := []struct {
		id     string
		email  string
		name   string
		locale string
		status string
		source string
		proof  string
		tags   []string
		unsub  string
	}{
		{"sub-chenchen", "chenchen@qingshan.invalid", "陈晨", "zh-CN", "active", "web_form", "doi:2027-02-10:qingshan-web-01", []string{"tag-brand", "tag-doi"}, DemoUnsubTokenChenChen},
		{"sub-limu", "limu@qingshan.invalid", "李沐", "zh-CN", "active", "web_form", "doi:2027-02-12:qingshan-web-02", []string{"tag-brand", "tag-ux", "tag-doi"}, DemoUnsubTokenLiMu},
		{"sub-zhouzhou", "zhouzhou@qingshan.invalid", "周舟", "zh-CN", "active", "csv_verified", "event-2027-design-salon-checkin", []string{"tag-ux", "tag-doi"}, DemoUnsubTokenZhouZhou},
		{"sub-wangke", "wangke@qingshan.invalid", "王珂", "zh-CN", "pending", "web_form", "pending-doi:2027-03-01", []string{"tag-brand"}, ""},
		{"sub-liuan", "liuan@qingshan.invalid", "刘安", "zh-CN", "unsubscribed", "web_form", "doi:2026-11-20:qingshan-web-09", []string{"tag-brand"}, ""},
	}

	for _, s := range subs {
		orig, key, err := emailnorm.Normalize(s.email)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(
			`INSERT INTO subscribers (id, workspace_id, domain_id, email_original, email_key, display_name, locale, status, consent_generation, policy_version, source, proof_ref, quarantine_reason, preferences_json, created_at, updated_at, row_version)
			 VALUES (?,?,?,?,?,?,?, ?,1,'2027-01',?,?,'','{"digest":"weekly"}',?,?,1)`,
			s.id, ws, dom, orig, key, s.name, s.locale, s.status, s.source, s.proof, now, now,
		); err != nil {
			return err
		}
		mStatus := "subscribed"
		if s.status == "unsubscribed" {
			mStatus = "unsubscribed"
		}
		if _, err := tx.Exec(
			`INSERT INTO memberships (id, workspace_id, domain_id, list_id, subscriber_id, status, created_at, updated_at, row_version) VALUES (?,?,?,?,?,?,?,?,1)`,
			"mem-"+s.id, ws, dom, "list-weekly", s.id, mStatus, now, now,
		); err != nil {
			return err
		}
		for _, tid := range s.tags {
			if _, err := tx.Exec(
				`INSERT INTO subscriber_tags (workspace_id, domain_id, subscriber_id, tag_id, created_at) VALUES (?,?,?,?,?)`,
				ws, dom, s.id, tid, now,
			); err != nil {
				return err
			}
		}

		// Consent events
		kind := "confirmed"
		if s.status == "pending" {
			kind = "subscribe_requested"
		} else if s.status == "unsubscribed" {
			kind = "confirmed"
		}
		if _, err := tx.Exec(
			`INSERT INTO consent_events (id, workspace_id, domain_id, subscriber_id, generation, kind, policy_version, source, proof_ref, actor_id, occurred_at) VALUES (?,?,?,?,1,?,'2027-01',?,?,101,?)`,
			"ce-"+s.id+"-1", ws, dom, s.id, kind, s.source, s.proof, now,
		); err != nil {
			return err
		}
		if s.status == "unsubscribed" {
			if _, err := tx.Exec(
				`INSERT INTO consent_events (id, workspace_id, domain_id, subscriber_id, generation, kind, policy_version, source, proof_ref, actor_id, occurred_at) VALUES (?,?,?,?,1,'unsubscribed','2027-01','rfc8058_one_click','unsub-liuan-20270228',0,?)`,
				"ce-"+s.id+"-2", ws, dom, s.id, now,
			); err != nil {
				return err
			}
			// Workspace-level unsubscribe suppression entry for 刘安
			if _, err := tx.Exec(
				`INSERT INTO suppression_entries (id, workspace_id, domain_id, email_key, email_digest, reason, source_event, note, active, reviewed_by, created_at, updated_at, row_version)
				 VALUES ('sup-liuan',?,?,?,?,'unsubscribed','unsub-liuan-20270228','本人通过页内一键退订，工作区最高优先抑制',1,0,?,?,1)`,
				ws, dom, key, emailnorm.Digest(key), now, now,
			); err != nil {
				return err
			}
		}

		if s.unsub != "" {
			if _, err := tx.Exec(
				`INSERT INTO unsubscribe_tokens (id, workspace_id, domain_id, subscriber_id, generation, token_digest, created_at) VALUES (?,?,?,?,1,?,?)`,
				"ut-"+s.id, ws, dom, s.id, sha256Hex(s.unsub), now,
			); err != nil {
				return err
			}
		}
	}

	// Confirmation token for 王珂 (pending double opt-in, expires in 7 days)
	expiresAt := time.Now().UTC().Add(7 * 24 * time.Hour).Format(time.RFC3339)
	if _, err := tx.Exec(
		`INSERT INTO confirmation_tokens (id, workspace_id, domain_id, subscriber_id, generation, token_digest, expires_at, used_at, created_at)
		 VALUES ('ct-wangke-1',?,?,'sub-wangke',1,?,?,'',?)`,
		ws, dom, sha256Hex(DemoConfirmTokenWangKe), expiresAt, now,
	); err != nil {
		return err
	}

	// 5. Versioned Segments
	if _, err := tx.Exec(
		`INSERT INTO segments (id, workspace_id, domain_id, code, name, rule_json, version_no, status, created_by, created_at, updated_at, row_version) VALUES
		('seg-weekly-v1','default','default','SEG-WEEKLY-ALL','青杉主刊全量订户','{"list_codes":["qingshan-weekly"]}',1,'active',101,?,?,1),
		('seg-brand-v1','default','default','SEG-BRAND-TAG','品牌视觉兴趣分群','{"list_codes":["qingshan-weekly"],"tag_codes":["brand-visual"]}',1,'active',101,?,?,1)`,
		now, now, now, now,
	); err != nil {
		return err
	}

	// 6. Sender Identity & Local Simulated SMTP Channel (zero external SMTP dependency)
	if _, err := tx.Exec(
		`INSERT INTO sender_identities (id, workspace_id, domain_id, name, address, reply_to, unsubscribe_url, verification_status, spf_hint, dkim_hint, dmarc_hint, created_at, updated_at, row_version)
		 VALUES ('sender-qingshan',?,?,'青杉设计周刊编辑部','weekly@qingshan.invalid','editor@qingshan.invalid','https://workspace.local/apps/newsletter/public/unsubscribe','verified',
		 'v=spf1 include:_spf.qingshan.invalid ~all（由发信域管理员在 DNS 配置）',
		 'qingshan._domainkey.qingshan.invalid TXT（由自建中继签名并校验）',
		 'v=DMARC1; p=quarantine; rua=mailto:dmarc@qingshan.invalid',?,?,1)`,
		ws, dom, now, now,
	); err != nil {
		return err
	}

	if _, err := tx.Exec(
		`INSERT INTO smtp_channels (id, workspace_id, domain_id, name, mode, host, port, tls_mode, username, credential_ref, credential_masked, callback_secret_ref, rate_limit_per_min, status, last_tested_at, last_test_result, created_at, updated_at, row_version)
		 VALUES ('smtp-local-mock',?,?,'本地模拟中继（未配置外部 SMTP）','local_mock','',587,'starttls','','','','',60,'active',?,'本地模拟收件箱与 EML 导出已就绪；如需真实外发请新增或切换至外部 SMTP 通道',?,?,1)`,
		ws, dom, now, now, now,
	); err != nil {
		return err
	}

	// 7. Reusable Template
	if _, err := tx.Exec(
		`INSERT INTO templates (id, workspace_id, domain_id, code, name, description, created_at, updated_at, row_version)
		 VALUES ('tpl-weekly',?,?,'TPL-WEEKLY','青杉周刊标准双栏版','含白名单变量回退、响应式正文与合规退订页脚',?,?,1)`,
		ws, dom, now, now,
	); err != nil {
		return err
	}

	campSubject := "您好，{{name|朋友}}｜春季品牌观察 · 青杉设计周刊"
	campPreview := "拆解 3 个春季新消费品牌视觉系统、包装触感与低饱和配色法则"
	campHTML := `<h2>您好，{{name|朋友}}</h2>
<p>欢迎阅读《{{publication|青杉设计周刊}}》第 01 期《春季品牌观察》。</p>
<p>本期由编辑沈知整理、江予独立复核，聚焦三个一线品牌在春季焕新中的字体体系、留白秩序与纸张工艺选择。</p>
<ul>
  <li><strong>观察一：克制的品牌绿与中性灰阶</strong>——通过无边框色块分层降低阅读疲劳。</li>
  <li><strong>观察二：双格式邮件与深色模式适配</strong>——同步提供纯文本版本，尊重每位订户的阅读环境。</li>
  <li><strong>观察三：合规订阅与透明退订</strong>——每期均附页内一键退订与 RFC 8058 头部支持。</li>
</ul>
<p>如果本刊不再符合您的需要，您可随时点击 <a href="{{unsubscribe_url}}">一键退订《青杉设计周刊》</a>，退订立即生效。</p>`
	campText := `您好，{{name|朋友}}

欢迎阅读《{{publication|青杉设计周刊}}》第 01 期《春季品牌观察》。
本期聚焦春季品牌焕新中的字体体系、留白秩序与纸张工艺选择：
1. 克制的品牌绿与中性灰阶：无边框色块分层降低阅读疲劳。
2. 双格式邮件与深色模式适配：同步提供纯文本版本。
3. 合规订阅与透明退订：支持页内一键退订与 RFC 8058 退订。

退订链接：{{unsubscribe_url}}`

	if _, err := tx.Exec(
		`INSERT INTO template_versions (id, workspace_id, domain_id, template_id, version_no, subject, html, text_body, created_by, created_at)
		 VALUES ('tplv-weekly-1',?,?,'tpl-weekly',1,?,?,?,101,?)`,
		ws, dom, campSubject, campHTML, campText, now,
	); err != nil {
		return err
	}

	// 8. Demo Campaign NL-2027-001 春季品牌观察 (scheduled 09:00 Asia/Shanghai, approved by 江予)
	if _, err := tx.Exec(
		`INSERT INTO campaigns (
			id, workspace_id, domain_id, code, title, sender_identity_id, smtp_channel_id,
			segment_id, segment_version, current_version_no, frozen_version_no,
			schedule_at, timezone, rate_limit_per_min, tracking_enabled, tracking_disclosure,
			status, author_id, author_name, reviewer_id, reviewer_name, approved_by, approved_at,
			frozen_eligible_count, frozen_excluded_count, created_at, updated_at, row_version
		) VALUES (
			'camp-nl-2027-001',?,?,'NL-2027-001','春季品牌观察','sender-qingshan','smtp-local-mock',
			'seg-weekly-v1',1,1,1,
			'2027-03-15T09:00:00+08:00','Asia/Shanghai',60,0,'默认关闭打开率像素与链接追踪，不将机器预取视作人工阅读',
			'scheduled',101,'沈知',102,'江予',102,?,
			3,2,?,?,1
		)`,
		ws, dom, now, now, now,
	); err != nil {
		return err
	}

	if _, err := tx.Exec(
		`INSERT INTO campaign_versions (
			id, workspace_id, domain_id, campaign_id, version_no, subject, preview_text,
			html, text_body, variable_schema_json, status, author_id, created_at, updated_at, row_version
		) VALUES (
			'campv-nl-2027-001-1',?,?,'camp-nl-2027-001',1,?,?,?,?,
			'{"name":"订户称呼（缺省回退：朋友）","publication":"刊物名称","unsubscribe_url":"签名退订链接"}',
			'frozen',101,?,?,1
		)`,
		ws, dom, campSubject, campPreview, campHTML, campText, now, now,
	); err != nil {
		return err
	}

	// Frozen eligible snapshot (3 eligible: 陈晨, 李沐, 周舟; 王珂 unconfirmed & 刘安 unsubscribed excluded)
	frozenDeliveries := []struct {
		id         string
		subID      string
		email      string
		name       string
		status     string
		smtpCode   int
		lastErr    string
		uncertain  string
		attempts   int
	}{
		{"del-nl-001-chenchen", "sub-chenchen", "chenchen@qingshan.invalid", "陈晨", "submitted_to_relay", 250, "", "", 1},
		{"del-nl-001-limu", "sub-limu", "limu@qingshan.invalid", "李沐", "queued", 0, "", "", 0},
		{"del-nl-001-zhouzhou", "sub-zhouzhou", "zhouzhou@qingshan.invalid", "周舟", "queued", 0, "", "", 0},
	}

	for _, d := range frozenDeliveries {
		msgID := fmt.Sprintf("<%s.nl-2027-001@qingshan.invalid>", d.subID)
		if _, err := tx.Exec(
			`INSERT INTO deliveries (
				id, workspace_id, domain_id, campaign_id, subscriber_id, email_key, email_original, display_name,
				content_version, consent_generation, status, attempt_count, message_id, last_smtp_code,
				last_error, uncertain_reason, retry_approved_by, retry_reason, queued_at, updated_at, row_version
			) VALUES (?,?,?,?,?,?,?,?,1,1,?,?,?,?,?,?,0,'',?,?,1)`,
			d.id, ws, dom, "camp-nl-2027-001", d.subID, d.email, d.email, d.name,
			d.status, d.attempts, msgID, d.smtpCode, d.lastErr, d.uncertain, now, now,
		); err != nil {
			return err
		}
		if d.status == "submitted_to_relay" {
			if _, err := tx.Exec(
				`INSERT INTO send_attempts (id, workspace_id, domain_id, delivery_id, phase, smtp_code, result, detail, started_at, finished_at)
				 VALUES ('att-seed-chenchen',?,?,?,'post_data',250,'ok','250 2.0.0 OK accepted by local simulated relay (SMTP 250 仅代表中继接收，不等于送达收件箱)',?,?)`,
				ws, dom, d.id, now, now,
			); err != nil {
				return err
			}
		}
	}

	// 9. Local Simulated Inbox Records (for immediate zero-SMTP preview & EML export acceptance!)
	chenUnsubURL := "https://workspace.local/apps/newsletter/public/unsubscribe?token=" + DemoUnsubTokenChenChen
	chenSubj := "您好，陈晨｜春季品牌观察 · 青杉设计周刊"
	chenHTML := `<h2>您好，陈晨</h2><p>欢迎阅读《青杉设计周刊》第 01 期《春季品牌观察》。</p><p>本期由编辑沈知整理、江予独立复核，聚焦三个一线品牌在春季焕新中的字体体系、留白秩序与纸张工艺选择。</p><p>如需退订，请点击 <a href="` + chenUnsubURL + `">一键退订《青杉设计周刊》</a>。</p>`
	chenText := "您好，陈晨\n\n欢迎阅读《青杉设计周刊》第 01 期《春季品牌观察》。\n退订链接：" + chenUnsubURL
	chenEML := smtpclient.BuildEML(smtpclient.Message{
		From:               "weekly@qingshan.invalid",
		FromName:           "青杉设计周刊编辑部",
		ReplyTo:            "editor@qingshan.invalid",
		To:                 "chenchen@qingshan.invalid",
		Subject:            chenSubj,
		TextBody:           chenText,
		HTMLBody:           chenHTML,
		MessageID:          "<sub-chenchen.nl-2027-001@qingshan.invalid>",
		ListUnsubscribeURL: chenUnsubURL,
	})

	if _, err := tx.Exec(
		`INSERT INTO simulated_inbox (
			id, workspace_id, domain_id, campaign_id, delivery_id, recipient_email, subject,
			html_body, text_body, eml_content, message_id, list_unsubscribe_url, headers_json, kind, created_at
		) VALUES (
			'inbox-seed-chenchen',?,?,'camp-nl-2027-001','del-nl-001-chenchen','chenchen@qingshan.invalid',?,?,?,?,'<sub-chenchen.nl-2027-001@qingshan.invalid>',?,
			'{"List-Unsubscribe-Post":"List-Unsubscribe=One-Click","X-Relay-Mode":"local_mock"}','delivery',?
		)`,
		ws, dom, chenSubj, chenHTML, chenText, chenEML, chenUnsubURL, now,
	); err != nil {
		return err
	}

	// Double opt-in confirmation message in local simulated inbox for 王珂
	wangConfirmURL := "/apps/newsletter/public/confirm?token=" + DemoConfirmTokenWangKe
	wangSubj := "请确认订阅《青杉设计周刊》"
	wangHTML := `<h2>您好，王珂</h2><p>您申请订阅《青杉设计周刊》（隐私声明版本 2027-01）。</p><p>为防止邮件安全扫描器自动 GET 误激活，请打开确认页并点击“确认订阅”按钮完成双确认：</p><p><a href="` + wangConfirmURL + `">前往确认订阅页</a></p>`
	wangText := "您好，王珂\n\n请打开以下确认页并点击确认按钮完成订阅：" + wangConfirmURL
	wangEML := smtpclient.BuildEML(smtpclient.Message{
		From:      "weekly@qingshan.invalid",
		FromName:  "青杉设计周刊编辑部",
		To:        "wangke@qingshan.invalid",
		Subject:   wangSubj,
		TextBody:  wangText,
		HTMLBody:  wangHTML,
		MessageID: "<confirm-wangke-gen1@qingshan.invalid>",
	})
	if _, err := tx.Exec(
		`INSERT INTO simulated_inbox (
			id, workspace_id, domain_id, campaign_id, delivery_id, recipient_email, subject,
			html_body, text_body, eml_content, message_id, list_unsubscribe_url, headers_json, kind, created_at
		) VALUES (
			'inbox-seed-wangke-doi',?,?,'','','wangke@qingshan.invalid',?,?,?,?,'<confirm-wangke-gen1@qingshan.invalid>','',
			'{"X-Flow":"double-opt-in"}','confirmation',?
		)`,
		ws, dom, wangSubj, wangHTML, wangText, wangEML, now,
	); err != nil {
		return err
	}

	// Initial audit events
	if _, err := tx.Exec(
		`INSERT INTO audit_events (id, workspace_id, domain_id, actor_id, actor_name, action, target_kind, target_id, reason, source, request_id, before_json, after_json, occurred_at) VALUES
		('aud-seed-1',?,?,101,'沈知','campaign.submit','campaign','camp-nl-2027-001','提交《春季品牌观察》待独立复核','seed','seed-req-1','{"status":"draft"}','{"status":"in_review"}',?),
		('aud-seed-2',?,?,102,'江予','campaign.review.approve','campaign','camp-nl-2027-001','内容变量回退与退订页检查通过，准予排期','seed','seed-req-2','{"status":"in_review"}','{"status":"approved"}',?),
		('aud-seed-3',?,?,103,'莫言','campaign.schedule','campaign','camp-nl-2027-001','冻结版本 v1 与 3 位合格订户快照（排除 1 未确认 + 1 已退订），定时 Asia/Shanghai 09:00','seed','seed-req-3','{"status":"approved"}','{"status":"scheduled","frozen_eligible":3,"frozen_excluded":2}',?)`,
		ws, dom, now, ws, dom, now, ws, dom, now,
	); err != nil {
		return err
	}

	return tx.Commit()
}
