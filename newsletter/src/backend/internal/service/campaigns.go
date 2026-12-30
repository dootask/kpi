package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/dootask/newsletter/internal/emailnorm"
	"github.com/dootask/newsletter/internal/model"
	"github.com/dootask/newsletter/internal/sanitize"
	"github.com/dootask/newsletter/internal/smtpclient"
)

func (s *Service) ListCampaigns(u *model.User, statusFilter string) ([]model.Campaign, error) {
	query := `SELECT id, code, title, sender_identity_id, smtp_channel_id, segment_id, segment_version,
		current_version_no, frozen_version_no, schedule_at, timezone, rate_limit_per_min,
		tracking_enabled, tracking_disclosure, status, author_id, author_name, reviewer_id, reviewer_name,
		approved_by, approved_at, frozen_eligible_count, frozen_excluded_count, created_at, updated_at, row_version
		FROM campaigns WHERE workspace_id=? AND domain_id=?`
	args := []any{u.WorkspaceID, u.DomainID}
	if statusFilter != "" && statusFilter != "all" {
		query += ` AND status=?`
		args = append(args, statusFilter)
	}
	query += ` ORDER BY created_at DESC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.Campaign, 0)
	for rows.Next() {
		var c model.Campaign
		var trackInt int
		if err := rows.Scan(
			&c.ID, &c.Code, &c.Title, &c.SenderIdentityID, &c.SMTPChannelID, &c.SegmentID, &c.SegmentVersion,
			&c.CurrentVersionNo, &c.FrozenVersionNo, &c.ScheduleAt, &c.Timezone, &c.RateLimitPerMin,
			&trackInt, &c.TrackingDisclosure, &c.Status, &c.AuthorID, &c.AuthorName, &c.ReviewerID, &c.ReviewerName,
			&c.ApprovedBy, &c.ApprovedAt, &c.FrozenEligibleCount, &c.FrozenExcludedCount, &c.CreatedAt, &c.UpdatedAt, &c.RowVersion,
		); err == nil {
			c.TrackingEnabled = trackInt == 1
			out = append(out, c)
		}
	}
	rows.Close()
	for i := range out {
		s.hydrateCampaignMeta(u, &out[i], false)
	}
	return out, nil
}

func (s *Service) GetCampaign(u *model.User, id string) (*model.Campaign, error) {
	var c model.Campaign
	var trackInt int
	err := s.db.QueryRow(
		`SELECT id, code, title, sender_identity_id, smtp_channel_id, segment_id, segment_version,
		current_version_no, frozen_version_no, schedule_at, timezone, rate_limit_per_min,
		tracking_enabled, tracking_disclosure, status, author_id, author_name, reviewer_id, reviewer_name,
		approved_by, approved_at, frozen_eligible_count, frozen_excluded_count, created_at, updated_at, row_version
		FROM campaigns WHERE workspace_id=? AND domain_id=? AND id=?`,
		u.WorkspaceID, u.DomainID, id,
	).Scan(
		&c.ID, &c.Code, &c.Title, &c.SenderIdentityID, &c.SMTPChannelID, &c.SegmentID, &c.SegmentVersion,
		&c.CurrentVersionNo, &c.FrozenVersionNo, &c.ScheduleAt, &c.Timezone, &c.RateLimitPerMin,
		&trackInt, &c.TrackingDisclosure, &c.Status, &c.AuthorID, &c.AuthorName, &c.ReviewerID, &c.ReviewerName,
		&c.ApprovedBy, &c.ApprovedAt, &c.FrozenEligibleCount, &c.FrozenExcludedCount, &c.CreatedAt, &c.UpdatedAt, &c.RowVersion,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewErr(http.StatusNotFound, "not_found", "campaign not found")
	}
	if err != nil {
		return nil, err
	}
	c.TrackingEnabled = trackInt == 1
	s.hydrateCampaignMeta(u, &c, true)
	return &c, nil
}

func (s *Service) hydrateCampaignMeta(u *model.User, c *model.Campaign, includeAllVersions bool) {
	ws, dom := u.WorkspaceID, u.DomainID
	_ = s.db.QueryRow(`SELECT address FROM sender_identities WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, c.SenderIdentityID).Scan(&c.SenderAddress)
	_ = s.db.QueryRow(`SELECT mode FROM smtp_channels WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, c.SMTPChannelID).Scan(&c.SMTPChannelMode)
	_ = s.db.QueryRow(`SELECT name FROM segments WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, c.SegmentID).Scan(&c.SegmentName)

	rows, err := s.db.Query(
		`SELECT id, campaign_id, version_no, subject, preview_text, html, text_body, variable_schema_json, status, author_id, created_at, updated_at, row_version
		 FROM campaign_versions WHERE workspace_id=? AND domain_id=? AND campaign_id=? ORDER BY version_no DESC`,
		ws, dom, c.ID,
	)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var v model.CampaignVersion
			var vsRaw string
			if rows.Scan(&v.ID, &v.CampaignID, &v.VersionNo, &v.Subject, &v.PreviewText, &v.HTML, &v.TextBody, &vsRaw, &v.Status, &v.AuthorID, &v.CreatedAt, &v.UpdatedAt, &v.RowVersion) == nil {
				_ = json.Unmarshal([]byte(vsRaw), &v.VariableSchema)
				if v.VersionNo == c.CurrentVersionNo {
					cp := v
					c.CurrentVersion = &cp
				}
				if includeAllVersions {
					c.Versions = append(c.Versions, v)
				}
			}
		}
	}

	c.AllowedActions = s.campaignAllowedActions(u, c)
}

func (s *Service) campaignAllowedActions(u *model.User, c *model.Campaign) []string {
	actions := []string{"read", "preview", "export_eml"}
	if u == nil || u.IsAI {
		if c.Status == "draft" {
			actions = append(actions, "edit_draft")
		}
		return actions
	}
	if s.hasAnyRole(u, "admin", "editor") {
		if c.Status == "draft" {
			actions = append(actions, "edit_draft", "submit_review", "delete_draft")
		} else if c.Status == "in_review" || c.Status == "approved" {
			actions = append(actions, "new_version")
		}
		actions = append(actions, "send_test")
	}
	if s.hasAnyRole(u, "admin", "reviewer") && c.Status == "in_review" && u.ID != c.AuthorID {
		actions = append(actions, "review")
	}
	if s.hasAnyRole(u, "admin", "ops", "reviewer") {
		if c.Status == "approved" {
			actions = append(actions, "schedule")
		}
		if c.Status == "scheduled" || c.Status == "sending" {
			actions = append(actions, "pause", "cancel", "dispatch")
		}
		if c.Status == "paused" {
			actions = append(actions, "resume", "cancel")
		}
	}
	return actions
}

type CreateCampaignInput struct {
	Code               string `json:"code"`
	Title              string `json:"title"`
	SenderIdentityID   string `json:"sender_identity_id"`
	SMTPChannelID      string `json:"smtp_channel_id"`
	SegmentID          string `json:"segment_id"`
	Timezone           string `json:"timezone"`
	RateLimitPerMin    int    `json:"rate_limit_per_min"`
	TrackingEnabled    bool   `json:"tracking_enabled"`
	TrackingDisclosure string `json:"tracking_disclosure"`
	Subject            string `json:"subject"`
	PreviewText        string `json:"preview_text"`
	HTML               string `json:"html"`
	TextBody           string `json:"text"`
}

func (s *Service) CreateCampaignDraft(u *model.User, reqID string, in CreateCampaignInput) (*model.Campaign, error) {
	if !s.hasAnyRole(u, "admin", "editor") {
		return nil, NewErr(http.StatusForbidden, "forbidden", "editor role required")
	}
	title := strings.TrimSpace(in.Title)
	subject := strings.TrimSpace(in.Subject)
	if title == "" || subject == "" {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_input", "title and subject are required")
	}
	if in.TrackingEnabled && strings.TrimSpace(in.TrackingDisclosure) == "" {
		return nil, NewFieldErr(http.StatusUnprocessableEntity, "disclosure_required", "enabling tracking requires explicit privacy disclosure text noting machine prefetch inaccuracy", map[string]string{"tracking_disclosure": "required when tracking_enabled is true"})
	}
	ws, dom := u.WorkspaceID, u.DomainID
	code := strings.TrimSpace(in.Code)
	if code == "" {
		code = fmt.Sprintf("NL-%d-%03d", time.Now().Year(), time.Now().Unix()%900+100)
	}
	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = s.GetSettingString(ws, dom, "default_timezone", s.cfg.Timezone)
	}
	if _, err := time.LoadLocation(tz); err != nil {
		return nil, NewFieldErr(http.StatusUnprocessableEntity, "invalid_timezone", "invalid IANA timezone", map[string]string{"timezone": "invalid IANA timezone"})
	}
	rate := in.RateLimitPerMin
	if rate <= 0 {
		rate = 60
	}

	senderID := strings.TrimSpace(in.SenderIdentityID)
	if senderID == "" {
		_ = s.db.QueryRow(`SELECT id FROM sender_identities WHERE workspace_id=? AND domain_id=? LIMIT 1`, ws, dom).Scan(&senderID)
	}
	channelID := strings.TrimSpace(in.SMTPChannelID)
	if channelID == "" {
		_ = s.db.QueryRow(`SELECT id FROM smtp_channels WHERE workspace_id=? AND domain_id=? AND status='active' LIMIT 1`, ws, dom).Scan(&channelID)
	}
	segmentID := strings.TrimSpace(in.SegmentID)
	segVer := 1
	if segmentID == "" {
		_ = s.db.QueryRow(`SELECT id, version_no FROM segments WHERE workspace_id=? AND domain_id=? AND status='active' ORDER BY created_at ASC LIMIT 1`, ws, dom).Scan(&segmentID, &segVer)
	} else {
		_ = s.db.QueryRow(`SELECT version_no FROM segments WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, segmentID).Scan(&segVer)
	}

	cleanHTML, _ := sanitize.SanitizeHTML(in.HTML)
	textBody := strings.TrimSpace(in.TextBody)
	if textBody == "" {
		textBody = "您好，{{name|朋友}}\n\n" + title + "\n\n退订链接：{{unsubscribe_url}}"
	}

	now := nowUTC()
	id := newID("camp")
	vid := newID("campv")
	trackInt := 0
	if in.TrackingEnabled {
		trackInt = 1
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(
		`INSERT INTO campaigns (
			id, workspace_id, domain_id, code, title, sender_identity_id, smtp_channel_id,
			segment_id, segment_version, current_version_no, frozen_version_no,
			schedule_at, timezone, rate_limit_per_min, tracking_enabled, tracking_disclosure,
			status, author_id, author_name, reviewer_id, reviewer_name, approved_by, approved_at,
			frozen_eligible_count, frozen_excluded_count, created_at, updated_at, row_version
		) VALUES (?,?,?,?,?,?,?,?,?,1,0,'',?,?,?,?, 'draft',?,?,0,'',0,'',0,0,?,?,1)`,
		id, ws, dom, code, title, senderID, channelID, segmentID, segVer,
		tz, rate, trackInt, in.TrackingDisclosure, u.ID, u.Nickname, now, now,
	); err != nil {
		return nil, NewErr(http.StatusConflict, "duplicate_campaign_code", "campaign code already exists")
	}

	if _, err := tx.Exec(
		`INSERT INTO campaign_versions (
			id, workspace_id, domain_id, campaign_id, version_no, subject, preview_text,
			html, text_body, variable_schema_json, status, author_id, created_at, updated_at, row_version
		) VALUES (?,?,?,?,1,?,?,?,?,'{"name":"订户称呼","publication":"刊物名称","unsubscribe_url":"签名退订链接"}','draft',?,?,?,1)`,
		vid, ws, dom, id, subject, in.PreviewText, cleanHTML, textBody, u.ID, now, now,
	); err != nil {
		return nil, err
	}

	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "campaign.create", "campaign", id, "", "api", reqID, nil, map[string]any{"code": code, "title": title})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetCampaign(u, id)
}

type UpdateCampaignInput struct {
	ExpectedVersion    int     `json:"expected_version"`
	CreateNewVersion   bool    `json:"create_new_version"`
	Title              *string `json:"title,omitempty"`
	SenderIdentityID   *string `json:"sender_identity_id,omitempty"`
	SMTPChannelID      *string `json:"smtp_channel_id,omitempty"`
	SegmentID          *string `json:"segment_id,omitempty"`
	Timezone           *string `json:"timezone,omitempty"`
	RateLimitPerMin    *int    `json:"rate_limit_per_min,omitempty"`
	TrackingEnabled    *bool   `json:"tracking_enabled,omitempty"`
	TrackingDisclosure *string `json:"tracking_disclosure,omitempty"`
	Subject            *string `json:"subject,omitempty"`
	PreviewText        *string `json:"preview_text,omitempty"`
	HTML               *string `json:"html,omitempty"`
	TextBody           *string `json:"text,omitempty"`
}

func (s *Service) UpdateCampaignDraft(u *model.User, reqID, campaignID string, in UpdateCampaignInput) (*model.Campaign, error) {
	if !s.hasAnyRole(u, "admin", "editor") {
		return nil, NewErr(http.StatusForbidden, "forbidden", "editor role required")
	}
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != camp.RowVersion {
		return nil, NewErr(http.StatusConflict, "version_conflict", fmt.Sprintf("expected version %d but current version is %d", in.ExpectedVersion, camp.RowVersion))
	}

	// Non-draft campaigns cannot be overwritten in-place; require creating a new version (and only allowed before sending/completed/cancelled)
	if camp.Status != "draft" && !in.CreateNewVersion {
		return nil, NewErr(http.StatusConflict, "new_version_required", "non-draft campaign cannot be edited in-place; set create_new_version=true to fork a new draft version")
	}
	if camp.Status == "sending" || camp.Status == "completed" || camp.Status == "cancelled" || camp.Status == "scheduled" || camp.Status == "paused" {
		return nil, NewErr(http.StatusConflict, "campaign_frozen", "scheduled, sending, paused, completed, or cancelled campaigns are frozen and cannot be edited")
	}

	ws, dom := u.WorkspaceID, u.DomainID
	now := nowUTC()

	title := camp.Title
	if in.Title != nil && strings.TrimSpace(*in.Title) != "" {
		title = strings.TrimSpace(*in.Title)
	}
	senderID := camp.SenderIdentityID
	if in.SenderIdentityID != nil {
		senderID = strings.TrimSpace(*in.SenderIdentityID)
	}
	channelID := camp.SMTPChannelID
	if in.SMTPChannelID != nil {
		channelID = strings.TrimSpace(*in.SMTPChannelID)
	}
	segID := camp.SegmentID
	segVer := camp.SegmentVersion
	if in.SegmentID != nil && strings.TrimSpace(*in.SegmentID) != "" {
		segID = strings.TrimSpace(*in.SegmentID)
		_ = s.db.QueryRow(`SELECT version_no FROM segments WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, segID).Scan(&segVer)
	}
	tz := camp.Timezone
	if in.Timezone != nil && strings.TrimSpace(*in.Timezone) != "" {
		if _, err := time.LoadLocation(strings.TrimSpace(*in.Timezone)); err != nil {
			return nil, NewErr(http.StatusUnprocessableEntity, "invalid_timezone", "invalid IANA timezone")
		}
		tz = strings.TrimSpace(*in.Timezone)
	}
	rate := camp.RateLimitPerMin
	if in.RateLimitPerMin != nil && *in.RateLimitPerMin > 0 {
		rate = *in.RateLimitPerMin
	}
	tracking := camp.TrackingEnabled
	if in.TrackingEnabled != nil {
		tracking = *in.TrackingEnabled
	}
	disclosure := camp.TrackingDisclosure
	if in.TrackingDisclosure != nil {
		disclosure = strings.TrimSpace(*in.TrackingDisclosure)
	}
	if tracking && disclosure == "" {
		return nil, NewErr(http.StatusUnprocessableEntity, "disclosure_required", "tracking_disclosure is required when tracking_enabled is true")
	}

	curV := camp.CurrentVersion
	subj := ""
	preview := ""
	htmlBody := ""
	textBody := ""
	if curV != nil {
		subj, preview, htmlBody, textBody = curV.Subject, curV.PreviewText, curV.HTML, curV.TextBody
	}
	if in.Subject != nil {
		subj = strings.TrimSpace(*in.Subject)
	}
	if in.PreviewText != nil {
		preview = strings.TrimSpace(*in.PreviewText)
	}
	if in.HTML != nil {
		htmlBody, _ = sanitize.SanitizeHTML(*in.HTML)
	}
	if in.TextBody != nil {
		textBody = *in.TextBody
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	nextVerNo := camp.CurrentVersionNo
	if camp.Status != "draft" || in.CreateNewVersion {
		nextVerNo = camp.CurrentVersionNo + 1
		_, _ = tx.Exec(`UPDATE campaign_versions SET status='superseded', updated_at=? WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND version_no=?`, now, ws, dom, camp.ID, camp.CurrentVersionNo)
		if _, err := tx.Exec(
			`INSERT INTO campaign_versions (id, workspace_id, domain_id, campaign_id, version_no, subject, preview_text, html, text_body, variable_schema_json, status, author_id, created_at, updated_at, row_version)
			 VALUES (?,?,?,?,?,?,?,?,?,'{"name":"订户称呼","publication":"刊物名称","unsubscribe_url":"签名退订链接"}','draft',?,?,?,1)`,
			newID("campv"), ws, dom, camp.ID, nextVerNo, subj, preview, htmlBody, textBody, u.ID, now, now,
		); err != nil {
			return nil, err
		}
	} else {
		if _, err := tx.Exec(
			`UPDATE campaign_versions SET subject=?, preview_text=?, html=?, text_body=?, updated_at=?, row_version=row_version+1
			 WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND version_no=?`,
			subj, preview, htmlBody, textBody, now, ws, dom, camp.ID, camp.CurrentVersionNo,
		); err != nil {
			return nil, err
		}
	}

	trackInt := 0
	if tracking {
		trackInt = 1
	}
	res, err := tx.Exec(
		`UPDATE campaigns SET title=?, sender_identity_id=?, smtp_channel_id=?, segment_id=?, segment_version=?,
		 current_version_no=?, timezone=?, rate_limit_per_min=?, tracking_enabled=?, tracking_disclosure=?,
		 status='draft', author_id=?, author_name=?, approved_by=0, approved_at='', updated_at=?, row_version=row_version+1
		 WHERE workspace_id=? AND domain_id=? AND id=? AND row_version=?`,
		title, senderID, channelID, segID, segVer, nextVerNo, tz, rate, trackInt, disclosure, u.ID, u.Nickname, now, ws, dom, camp.ID, camp.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		return nil, NewErr(http.StatusConflict, "version_conflict", "concurrent campaign update detected")
	}

	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "campaign.update", "campaign", camp.ID, "", "api", reqID, map[string]any{"version_no": camp.CurrentVersionNo, "status": camp.Status}, map[string]any{"version_no": nextVerNo, "status": "draft"})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetCampaign(u, camp.ID)
}

type CampaignPreviewResult struct {
	CampaignID         string         `json:"campaign_id"`
	VersionNo          int            `json:"version_no"`
	RenderedSubject    string         `json:"rendered_subject"`
	RenderedHTML       string         `json:"rendered_html"`
	RenderedText       string         `json:"rendered_text"`
	SanitizeWarnings   []string       `json:"sanitize_warnings"`
	UnknownVariables   []string       `json:"unknown_variables"`
	FallbacksUsed      []string       `json:"fallbacks_used"`
	ReadinessChecks    []ReadinessItem `json:"readiness_checks"`
	SegmentEstimate    *model.SegmentPreview `json:"segment_estimate"`
}

type ReadinessItem struct {
	Key     string `json:"key"`
	Label   string `json:"label"`
	OK      bool   `json:"ok"`
	Message string `json:"message"`
}

func (s *Service) PreviewCampaign(u *model.User, campaignID, sampleName, baseURL string) (*CampaignPreviewResult, error) {
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	if camp.CurrentVersion == nil {
		return nil, NewErr(http.StatusNotFound, "version_missing", "campaign version not found")
	}
	ws, dom := u.WorkspaceID, u.DomainID
	pubName := s.GetSettingString(ws, dom, "publication_name", "青杉设计周刊")
	unsubSample := strings.TrimRight(baseURL, "/") + "/public/unsubscribe?token=preview-sample-token"

	vars := map[string]string{
		"name":            strings.TrimSpace(sampleName),
		"email":           "sample@qingshan.invalid",
		"locale":          "zh-CN",
		"publication":     pubName,
		"unsubscribe_url": unsubSample,
		"campaign_code":   camp.Code,
		"issue_date":      time.Now().Format("2006-01-02"),
	}

	cleanHTML, sanWarn := sanitize.SanitizeHTML(camp.CurrentVersion.HTML)
	rSubj, u1, f1 := sanitize.RenderTemplate(camp.CurrentVersion.Subject, vars, false)
	rHTML, u2, f2 := sanitize.RenderTemplate(cleanHTML, vars, true)
	rText, u3, f3 := sanitize.RenderTemplate(camp.CurrentVersion.TextBody, vars, false)

	unknown := uniqueStrings(append(append(u1, u2...), u3...))
	fallbacks := uniqueStrings(append(append(f1, f2...), f3...))

	// Readiness checks
	checks := make([]ReadinessItem, 0, 5)
	hasUnsubLink := strings.Contains(camp.CurrentVersion.HTML, "{{unsubscribe_url}}") || strings.Contains(camp.CurrentVersion.TextBody, "{{unsubscribe_url}}")
	checks = append(checks, ReadinessItem{
		Key: "unsubscribe_link", Label: "退订入口检查", OK: hasUnsubLink,
		Message: ternary(hasUnsubLink, "正文包含 {{unsubscribe_url}} 且发信将附加 RFC 8058 头部", "建议在 HTML 与纯文本中保留 {{unsubscribe_url}} 退订入口"),
	})

	var senderAddr, senderStatus, unsubURL string
	_ = s.db.QueryRow(`SELECT address, verification_status, unsubscribe_url FROM sender_identities WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, camp.SenderIdentityID).Scan(&senderAddr, &senderStatus, &unsubURL)
	checks = append(checks, ReadinessItem{
		Key: "sender_identity", Label: "发件身份与 DNS 提示", OK: senderAddr != "" && senderStatus == "verified",
		Message: ternary(senderAddr != "", fmt.Sprintf("发件人 %s（状态：%s；SPF/DKIM/DMARC 需由发信域管理员完成 DNS 配置）", senderAddr, senderStatus), "尚未选择发件身份"),
	})

	httpsUnsub := strings.HasPrefix(strings.ToLower(unsubURL), "https://") || strings.HasPrefix(strings.ToLower(baseURL), "https://")
	checks = append(checks, ReadinessItem{
		Key: "https_unsubscribe", Label: "可达 HTTPS 退订基址", OK: httpsUnsub,
		Message: ternary(httpsUnsub, "已配置 HTTPS 退订基址", "未配置 HTTPS 退订基址，仅适合本地模拟验收或 EML 导出"),
	})

	var chMode, chName string
	_ = s.db.QueryRow(`SELECT mode, name FROM smtp_channels WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, camp.SMTPChannelID).Scan(&chMode, &chName)
	checks = append(checks, ReadinessItem{
		Key: "smtp_channel", Label: "发信通道", OK: chMode != "",
		Message: ternary(chMode == "smtp", "外部 SMTP 通道已配置："+chName, "当前使用本地模拟中继（未配置外部 SMTP，可导出 EML 与本地模拟收件箱验收）"),
	})

	checks = append(checks, ReadinessItem{
		Key: "dual_format", Label: "双格式 HTML + 纯文本", OK: strings.TrimSpace(camp.CurrentVersion.HTML) != "" && strings.TrimSpace(camp.CurrentVersion.TextBody) != "",
		Message: ternary(strings.TrimSpace(camp.CurrentVersion.TextBody) != "", "已同时具备安全 HTML 与纯文本版本", "缺少纯文本版本"),
	})

	segEst, _ := s.PreviewSegment(u, model.SegmentRule{}, camp.SegmentID)

	return &CampaignPreviewResult{
		CampaignID:       camp.ID,
		VersionNo:        camp.CurrentVersionNo,
		RenderedSubject:  rSubj,
		RenderedHTML:     rHTML,
		RenderedText:     rText,
		SanitizeWarnings: nonNilSlice(sanWarn),
		UnknownVariables: nonNilSlice(unknown),
		FallbacksUsed:    nonNilSlice(fallbacks),
		ReadinessChecks:  checks,
		SegmentEstimate:  segEst,
	}, nil
}

// ExportCampaignEML generates a downloadable RFC 5322 .eml file without requiring SMTP
// and strictly NEVER increments submitted_to_relay or real delivery counts (NE-06).
func (s *Service) ExportCampaignEML(u *model.User, reqID, campaignID, sampleName, baseURL string) (filename string, eml string, err error) {
	prev, err := s.PreviewCampaign(u, campaignID, sampleName, baseURL)
	if err != nil {
		return "", "", err
	}
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return "", "", err
	}
	ws, dom := u.WorkspaceID, u.DomainID
	var senderName, senderAddr, replyTo string
	_ = s.db.QueryRow(`SELECT name, address, reply_to FROM sender_identities WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, camp.SenderIdentityID).Scan(&senderName, &senderAddr, &replyTo)
	if senderAddr == "" {
		senderAddr = "weekly@qingshan.invalid"
		senderName = "青杉设计周刊"
	}

	unsubURL := strings.TrimRight(baseURL, "/") + "/public/unsubscribe?token=eml-preview-token"
	msgID := fmt.Sprintf("<eml-preview-%s-v%d@qingshan.invalid>", camp.Code, prev.VersionNo)
	eml = smtpclient.BuildEML(smtpclient.Message{
		From:               senderAddr,
		FromName:           senderName,
		ReplyTo:            replyTo,
		To:                 "preview@qingshan.invalid",
		Subject:            prev.RenderedSubject,
		TextBody:           prev.RenderedText,
		HTMLBody:           prev.RenderedHTML,
		MessageID:          msgID,
		ListUnsubscribeURL: unsubURL,
		ExtraHeaders:       map[string]string{"X-Newsletter-Export": "eml-preview-not-submitted"},
	})

	// Record export run (never increments submitted_to_relay!)
	now := nowUTC()
	_, _ = s.db.Exec(
		`INSERT INTO export_runs (id, workspace_id, domain_id, kind, target_id, status, file_id, filter_json, created_by, created_at, updated_at, expires_at, row_version)
		 VALUES (?,?,?,'campaign_eml',?,'ready','','{}',?,?,?, ?,1)`,
		newID("exp"), ws, dom, camp.ID, u.ID, now, now, time.Now().UTC().Add(24*time.Hour).Format(time.RFC3339),
	)
	s.recordAudit(s.db, ws, dom, u.ID, u.Nickname, "campaign.export_eml", "campaign", camp.ID, "exported EML preview (does not count as relay submission)", "api", reqID, nil, map[string]any{"version_no": prev.VersionNo})

	return fmt.Sprintf("%s-v%d.eml", camp.Code, prev.VersionNo), eml, nil
}

// SendCampaignTest sends a test email ONLY to allowlisted test recipients, rate-limited, human-only (H).
func (s *Service) SendCampaignTest(u *model.User, reqID, campaignID, recipientEmail, sampleName, baseURL string) (*model.SimulatedInboxItem, error) {
	if err := s.requireHuman(u, "admin", "editor", "ops"); err != nil {
		return nil, err
	}
	if !s.CheckRateLimit(fmt.Sprintf("test_send:%d", u.ID), 10, 5*time.Minute) {
		return nil, NewErr(http.StatusTooManyRequests, "test_rate_limited", "test email rate limit exceeded; please wait before sending more tests")
	}
	orig, key, err := emailnorm.Normalize(recipientEmail)
	if err != nil {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_email", "invalid test recipient email")
	}

	ws, dom := u.WorkspaceID, u.DomainID
	// Check allowlist (or .invalid safe domain)
	var allowRaw string
	_ = s.db.QueryRow(`SELECT value_json FROM settings WHERE workspace_id=? AND domain_id=? AND key='test_recipient_allowlist'`, ws, dom).Scan(&allowRaw)
	var allowlist []string
	_ = json.Unmarshal([]byte(allowRaw), &allowlist)
	allowed := strings.HasSuffix(strings.ToLower(key), ".invalid")
	for _, a := range allowlist {
		if _, ak, e := emailnorm.Normalize(a); e == nil && ak == key {
			allowed = true
			break
		}
	}
	if !allowed {
		return nil, NewErr(http.StatusForbidden, "test_recipient_not_allowed", "recipient is not in the authorized test_recipient_allowlist")
	}

	prev, err := s.PreviewCampaign(u, campaignID, sampleName, baseURL)
	if err != nil {
		return nil, err
	}
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	var senderName, senderAddr, replyTo string
	_ = s.db.QueryRow(`SELECT name, address, reply_to FROM sender_identities WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, camp.SenderIdentityID).Scan(&senderName, &senderAddr, &replyTo)
	if senderAddr == "" {
		senderAddr = "weekly@qingshan.invalid"
		senderName = "青杉设计周刊"
	}

	unsubURL := strings.TrimRight(baseURL, "/") + "/public/unsubscribe?token=test-preview-token"
	msgID := fmt.Sprintf("<test-%s-%d@qingshan.invalid>", camp.Code, time.Now().UnixNano())
	msg := smtpclient.Message{
		From:               senderAddr,
		FromName:           senderName,
		ReplyTo:            replyTo,
		To:                 orig,
		Subject:            "[测试] " + prev.RenderedSubject,
		TextBody:           prev.RenderedText,
		HTMLBody:           prev.RenderedHTML,
		MessageID:          msgID,
		ListUnsubscribeURL: unsubURL,
		ExtraHeaders:       map[string]string{"X-Newsletter-Test": "true"},
	}

	relayCfg := s.loadRelayConfig(ws, dom, camp.SMTPChannelID)
	res := s.transport.Send(context.Background(), relayCfg, msg)

	now := nowUTC()
	inboxID := newID("inbox")
	hdrs := map[string]string{"X-Newsletter-Test": "true", "X-Relay-Outcome": res.Outcome}
	hdrBytes, _ := json.Marshal(hdrs)
	_, _ = s.db.Exec(
		`INSERT INTO simulated_inbox (id, workspace_id, domain_id, campaign_id, delivery_id, recipient_email, subject, html_body, text_body, eml_content, message_id, list_unsubscribe_url, headers_json, kind, created_at)
		 VALUES (?,?,?,?,'',?,?,?,?,?,?,?,?, 'test', ?)`,
		inboxID, ws, dom, camp.ID, orig, msg.Subject, msg.HTMLBody, msg.TextBody, res.RawEML, msgID, unsubURL, string(hdrBytes), now,
	)

	s.recordAudit(s.db, ws, dom, u.ID, u.Nickname, "campaign.test_send", "campaign", camp.ID, "sent test email", "api", reqID, nil, map[string]any{"recipient_masked": emailnorm.Mask(orig), "outcome": res.Outcome})

	return &model.SimulatedInboxItem{
		ID: inboxID, CampaignID: camp.ID, RecipientEmail: orig, Subject: msg.Subject,
		HTMLBody: msg.HTMLBody, TextBody: msg.TextBody, EMLContent: res.RawEML, MessageID: msgID,
		ListUnsubscribeURL: unsubURL, Headers: hdrs, Kind: "test", CreatedAt: now,
	}, nil
}

func (s *Service) SubmitCampaignReview(u *model.User, reqID, campaignID string, expectedVersion int) (*model.Campaign, error) {
	if err := s.requireHuman(u, "admin", "editor"); err != nil {
		return nil, err
	}
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	if expectedVersion > 0 && expectedVersion != camp.RowVersion {
		return nil, NewErr(http.StatusConflict, "version_conflict", "campaign version mismatch")
	}
	if camp.Status != "draft" {
		return nil, NewErr(http.StatusConflict, "invalid_transition", "only draft campaigns can be submitted for review")
	}
	now := nowUTC()
	ws, dom := u.WorkspaceID, u.DomainID
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE campaigns SET status='in_review', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`, now, ws, dom, camp.ID); err != nil {
		return nil, err
	}
	_, _ = tx.Exec(`UPDATE campaign_versions SET status='in_review', updated_at=? WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND version_no=?`, now, ws, dom, camp.ID, camp.CurrentVersionNo)
	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "campaign.submit", "campaign", camp.ID, "submitted for independent review", "api", reqID, map[string]any{"status": "draft"}, map[string]any{"status": "in_review"})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetCampaign(u, camp.ID)
}

func (s *Service) ReviewCampaign(u *model.User, reqID, campaignID, decision, note string, expectedVersion int) (*model.Campaign, error) {
	if err := s.requireHuman(u, "admin", "reviewer"); err != nil {
		return nil, err
	}
	if decision != "approve" && decision != "return" {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_decision", "decision must be 'approve' or 'return'")
	}
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	if expectedVersion > 0 && expectedVersion != camp.RowVersion {
		return nil, NewErr(http.StatusConflict, "version_conflict", "campaign version mismatch")
	}
	if camp.Status != "in_review" {
		return nil, NewErr(http.StatusConflict, "invalid_transition", "campaign must be in_review to be reviewed")
	}
	// Strictly enforce independent review: author CANNOT self-approve (NE-06)!
	if decision == "approve" && u.ID == camp.AuthorID {
		return nil, NewErr(http.StatusForbidden, "self_review_forbidden", "campaign author cannot self-approve; an independent reviewer is required")
	}

	now := nowUTC()
	ws, dom := u.WorkspaceID, u.DomainID
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if decision == "approve" {
		if _, err := tx.Exec(
			`UPDATE campaigns SET status='approved', reviewer_id=?, reviewer_name=?, approved_by=?, approved_at=?, updated_at=?, row_version=row_version+1
			 WHERE workspace_id=? AND domain_id=? AND id=?`,
			u.ID, u.Nickname, u.ID, now, now, ws, dom, camp.ID,
		); err != nil {
			return nil, err
		}
		_, _ = tx.Exec(`UPDATE campaign_versions SET status='approved', updated_at=? WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND version_no=?`, now, ws, dom, camp.ID, camp.CurrentVersionNo)
	} else {
		if _, err := tx.Exec(
			`UPDATE campaigns SET status='draft', reviewer_id=?, reviewer_name=?, updated_at=?, row_version=row_version+1
			 WHERE workspace_id=? AND domain_id=? AND id=?`,
			u.ID, u.Nickname, now, ws, dom, camp.ID,
		); err != nil {
			return nil, err
		}
		_, _ = tx.Exec(`UPDATE campaign_versions SET status='draft', updated_at=? WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND version_no=?`, now, ws, dom, camp.ID, camp.CurrentVersionNo)
	}
	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "campaign.review."+decision, "campaign", camp.ID, note, "api", reqID, map[string]any{"status": "in_review"}, map[string]any{"decision": decision})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetCampaign(u, camp.ID)
}

type ScheduleCampaignInput struct {
	ScheduleAt       string `json:"schedule_at"`
	Timezone         string `json:"timezone"`
	RateLimitPerMin  int    `json:"rate_limit_per_min"`
	ExpectedVersion  int    `json:"expected_version"`
	ConfirmIrreversible bool `json:"confirm_irreversible"`
}

func (s *Service) ScheduleCampaign(u *model.User, reqID, campaignID string, in ScheduleCampaignInput) (*model.Campaign, error) {
	if err := s.requireHuman(u, "admin", "ops", "reviewer"); err != nil {
		return nil, err
	}
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != camp.RowVersion {
		return nil, NewErr(http.StatusConflict, "version_conflict", "campaign version mismatch")
	}
	if camp.Status != "approved" {
		return nil, NewErr(http.StatusConflict, "not_approved", "campaign must be independently approved before scheduling")
	}
	if camp.ApprovedBy == 0 || camp.ApprovedBy == camp.AuthorID {
		return nil, NewErr(http.StatusForbidden, "independent_approval_required", "independent reviewer approval is required before scheduling")
	}

	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = camp.Timezone
	}
	if _, err := time.LoadLocation(tz); err != nil {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_timezone", "invalid IANA timezone")
	}
	schedAt := strings.TrimSpace(in.ScheduleAt)
	if schedAt == "" {
		schedAt = nowUTC()
	}
	rate := in.RateLimitPerMin
	if rate <= 0 {
		rate = camp.RateLimitPerMin
	}
	if rate <= 0 {
		rate = 60
	}

	ws, dom := u.WorkspaceID, u.DomainID
	// Load segment rule and evaluate eligible snapshot
	var ruleRaw string
	var rule model.SegmentRule
	if camp.SegmentID != "" {
		if err := s.db.QueryRow(`SELECT rule_json FROM segments WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, camp.SegmentID).Scan(&ruleRaw); err == nil {
			_ = json.Unmarshal([]byte(ruleRaw), &rule)
		}
	}
	eligible, totalMatched, excludedMap, err := s.evaluateSegment(ws, dom, rule)
	if err != nil {
		return nil, err
	}
	excludedTotal := totalMatched - len(eligible)

	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Freeze deliveries snapshot
	for _, sub := range eligible {
		msgID := fmt.Sprintf("<%s.%s.v%d@qingshan.invalid>", sub.ID, camp.Code, camp.CurrentVersionNo)
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO deliveries (
				id, workspace_id, domain_id, campaign_id, subscriber_id, email_key, email_original, display_name,
				content_version, consent_generation, status, attempt_count, message_id, last_smtp_code,
				last_error, uncertain_reason, retry_approved_by, retry_reason, queued_at, updated_at, row_version
			) VALUES (?,?,?,?,?,?,?,?,?,?,'queued',0,?,0,'','',0,'',?,?,1)`,
			newID("del"), ws, dom, camp.ID, sub.ID, sub.EmailKey, sub.EmailOriginal, sub.DisplayName,
			camp.CurrentVersionNo, sub.ConsentGeneration, msgID, now, now,
		); err != nil {
			return nil, err
		}
	}

	_, _ = tx.Exec(`UPDATE campaign_versions SET status='frozen', updated_at=? WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND version_no=?`, now, ws, dom, camp.ID, camp.CurrentVersionNo)
	if _, err := tx.Exec(
		`UPDATE campaigns SET status='scheduled', frozen_version_no=?, schedule_at=?, timezone=?, rate_limit_per_min=?,
		 frozen_eligible_count=?, frozen_excluded_count=?, updated_at=?, row_version=row_version+1
		 WHERE workspace_id=? AND domain_id=? AND id=?`,
		camp.CurrentVersionNo, schedAt, tz, rate, len(eligible), excludedTotal, now, ws, dom, camp.ID,
	); err != nil {
		return nil, err
	}

	// Create durable job record
	_, _ = tx.Exec(
		`INSERT INTO jobs (id, workspace_id, domain_id, kind, target_id, dedup_key, status, lease_owner, lease_until, attempts, last_error, payload_json, created_at, updated_at, row_version)
		 VALUES (?,?,?,'campaign_dispatch',?,?,'queued','','',0,'','{}',?,?,1)`,
		newID("job"), ws, dom, camp.ID, "dispatch:"+camp.ID, now, now,
	)

	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "campaign.schedule", "campaign", camp.ID,
		fmt.Sprintf("frozen %d eligible, excluded %d", len(eligible), excludedTotal), "api", reqID,
		map[string]any{"status": "approved"},
		map[string]any{"status": "scheduled", "frozen_eligible": len(eligible), "excluded": excludedMap, "timezone": tz, "schedule_at": schedAt},
	)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetCampaign(u, camp.ID)
}

func (s *Service) PauseCampaign(u *model.User, reqID, campaignID string) (*model.Campaign, error) {
	if err := s.requireHuman(u, "admin", "ops", "reviewer"); err != nil {
		return nil, err
	}
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	if camp.Status != "scheduled" && camp.Status != "sending" {
		return nil, NewErr(http.StatusConflict, "invalid_transition", "only scheduled or sending campaigns can be paused")
	}
	now := nowUTC()
	if _, err := s.db.Exec(
		`UPDATE campaigns SET status='paused', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`,
		now, u.WorkspaceID, u.DomainID, camp.ID,
	); err != nil {
		return nil, err
	}
	s.recordAudit(s.db, u.WorkspaceID, u.DomainID, u.ID, u.Nickname, "campaign.pause", "campaign", camp.ID, "paused unstarted queued items only", "api", reqID, map[string]any{"status": camp.Status}, map[string]any{"status": "paused"})
	return s.GetCampaign(u, camp.ID)
}

func (s *Service) ResumeCampaign(u *model.User, reqID, campaignID string) (*model.Campaign, error) {
	if err := s.requireHuman(u, "admin", "ops", "reviewer"); err != nil {
		return nil, err
	}
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	if camp.Status != "paused" {
		return nil, NewErr(http.StatusConflict, "invalid_transition", "only paused campaigns can be resumed")
	}
	ws, dom := u.WorkspaceID, u.DomainID
	now := nowUTC()

	// Re-check eligibility of remaining queued deliveries upon resume
	rows, err := s.db.Query(
		`SELECT id, subscriber_id, email_key, consent_generation FROM deliveries WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND status='queued'`,
		ws, dom, camp.ID,
	)
	if err == nil {
		type qRow struct {
			id, subID, emailKey string
			gen                 int
		}
		var queued []qRow
		for rows.Next() {
			var r qRow
			if rows.Scan(&r.id, &r.subID, &r.emailKey, &r.gen) == nil {
				queued = append(queued, r)
			}
		}
		rows.Close()
		for _, q := range queued {
			if ok, reason := s.checkRuntimeEligibility(ws, dom, q.subID, q.emailKey, q.gen); !ok {
				_, _ = s.db.Exec(`UPDATE deliveries SET status='suppressed', last_error=?, updated_at=?, row_version=row_version+1 WHERE id=? AND status='queued'`, reason, now, q.id)
			}
		}
	}

	if _, err := s.db.Exec(
		`UPDATE campaigns SET status='sending', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`,
		now, ws, dom, camp.ID,
	); err != nil {
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, u.ID, u.Nickname, "campaign.resume", "campaign", camp.ID, "resumed with eligibility re-check", "api", reqID, map[string]any{"status": "paused"}, map[string]any{"status": "sending"})
	return s.GetCampaign(u, camp.ID)
}

func (s *Service) CancelCampaign(u *model.User, reqID, campaignID, reason string) (*model.Campaign, error) {
	if err := s.requireHuman(u, "admin", "ops", "reviewer"); err != nil {
		return nil, err
	}
	camp, err := s.GetCampaign(u, campaignID)
	if err != nil {
		return nil, err
	}
	if camp.Status != "scheduled" && camp.Status != "sending" && camp.Status != "paused" {
		return nil, NewErr(http.StatusConflict, "invalid_transition", "campaign cannot be cancelled from current status")
	}
	ws, dom := u.WorkspaceID, u.DomainID
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Cancel ONLY unstarted queued items; already submitted/delivered/uncertain items remain untouched!
	res, err := tx.Exec(
		`UPDATE deliveries SET status='cancelled', last_error='campaign cancelled prior to submission', updated_at=?, row_version=row_version+1
		 WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND status='queued'`,
		now, ws, dom, camp.ID,
	)
	if err != nil {
		return nil, err
	}
	cancelledCnt, _ := res.RowsAffected()

	var alreadySubmitted int
	_ = tx.QueryRow(
		`SELECT COUNT(*) FROM deliveries WHERE workspace_id=? AND domain_id=? AND campaign_id=? AND status IN ('submitted_to_relay','delivered','uncertain')`,
		ws, dom, camp.ID,
	).Scan(&alreadySubmitted)

	if _, err := tx.Exec(
		`UPDATE campaigns SET status='cancelled', updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=?`,
		now, ws, dom, camp.ID,
	); err != nil {
		return nil, err
	}
	s.recordAudit(tx, ws, dom, u.ID, u.Nickname, "campaign.cancel", "campaign", camp.ID, reason, "api", reqID,
		map[string]any{"status": camp.Status},
		map[string]any{"status": "cancelled", "cancelled_unstarted": cancelledCnt, "already_submitted_not_recalled": alreadySubmitted},
	)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetCampaign(u, camp.ID)
}

func uniqueStrings(in []string) []string {
	out := make([]string, 0, len(in))
	for _, s := range in {
		if s != "" && !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	return out
}

func nonNilSlice(in []string) []string {
	if in == nil {
		return []string{}
	}
	return in
}

func ternary(cond bool, a, b string) string {
	if cond {
		return a
	}
	return b
}
