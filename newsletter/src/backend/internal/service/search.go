package service

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/dootask/newsletter/internal/model"
	"github.com/dootask/newsletter/internal/sanitize"
)

type scoredSearchEntry struct {
	entry     model.UnifiedSearchEntry
	score     int
	kindOrder int
	sortTime  string
}

// UnifiedSearch implements DooTask federated search (§1.5) strictly scoped to
// the authenticated user's workspace/domain and role visibility boundaries.
func (s *Service) UnifiedSearch(u *model.User, term string, limit, offset int, isEN bool) (*model.UnifiedSearchResponse, error) {
	if u == nil {
		return nil, NewErr(http.StatusUnauthorized, "unauthorized", "authentication required")
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	resp := &model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	term = strings.TrimSpace(term)
	if term == "" {
		return resp, nil
	}
	lowerTerm := strings.ToLower(term)

	// Role-based visibility boundaries:
	// - All authenticated workspace members see published/non-draft campaigns and active lists
	//   (plus their own drafts).
	// - Operational roles (admin, editor, reviewer, ops, list_admin) also see all workspace
	//   drafts, archived lists, segments, and templates.
	// - Only human PII-authorized roles (admin, list_admin, ops) can search subscribers,
	//   and subscriber emails are ALWAYS masked in output.
	isOperator := s.hasAnyRole(u, "admin", "editor", "reviewer", "ops", "list_admin")
	canSearchSubscribers := !u.IsAI && s.hasAnyRole(u, "admin", "list_admin", "ops")

	var hits []scoredSearchEntry

	// 1. Campaigns / Issues (邮件活动/期次)
	campaigns, err := s.ListCampaigns(u, "all")
	if err != nil {
		return nil, err
	}
	for _, c := range campaigns {
		if c.Status == "draft" && !isOperator && c.AuthorID != u.ID {
			continue
		}
		var subj, previewText, plainHTML, textBody string
		if c.CurrentVersion != nil {
			subj = sanitize.StripHTML(c.CurrentVersion.Subject)
			previewText = sanitize.StripHTML(c.CurrentVersion.PreviewText)
			plainHTML = sanitize.StripHTML(c.CurrentVersion.HTML)
			textBody = sanitize.StripHTML(c.CurrentVersion.TextBody)
		}
		cleanTitle := sanitize.StripHTML(c.Title)
		cleanCode := strings.TrimSpace(c.Code)
		score := matchScore(lowerTerm,
			[]string{cleanTitle, cleanCode, subj},
			[]string{previewText, c.SegmentName, c.AuthorName, c.ReviewerName, plainHTML, textBody},
		)
		if score == 0 {
			continue
		}

		title := cleanTitle
		if cleanCode != "" {
			title = cleanCode + " · " + cleanTitle
		}
		desc := firstNonEmpty(previewText, subj, plainHTML, textBody)
		desc = truncateRunes(desc, 160)

		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{
			Name: pickLang(isEN, "Campaign", "邮件活动"),
			Tone: "info",
		})
		statusLabel, statusTone := campaignStatusTag(c.Status, isEN)
		tags = append(tags, model.UnifiedSearchTag{Name: statusLabel, Tone: statusTone})
		if seg := strings.TrimSpace(c.SegmentName); seg != "" && len(tags) < 3 {
			tags = append(tags, model.UnifiedSearchTag{Name: truncateRunes(seg, 24), Tone: "muted"})
		}

		act := formatSearchActivity(firstNonEmpty(c.UpdatedAt, c.CreatedAt))
		hits = append(hits, scoredSearchEntry{
			entry: model.UnifiedSearchEntry{
				ID:       "campaign:" + c.ID,
				Title:    title,
				Desc:     desc,
				Activity: act,
				Icon:     "",
				Tags:     clampSearchTags(tags),
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":         "campaigns",
						"campaign_id": c.ID,
					},
				},
			},
			score:     score,
			kindOrder: 1,
			sortTime:  firstNonEmpty(c.UpdatedAt, c.CreatedAt),
		})
	}

	// 2. Mailing Lists / Subscription Topics (订阅主题/列表)
	lists, err := s.ListLists(u)
	if err != nil {
		return nil, err
	}
	for _, l := range lists {
		if l.Status != "active" && !isOperator {
			continue
		}
		cleanTitle := sanitize.StripHTML(l.Title)
		cleanDesc := sanitize.StripHTML(l.Description)
		score := matchScore(lowerTerm,
			[]string{cleanTitle, l.Code},
			[]string{cleanDesc},
		)
		if score == 0 {
			continue
		}
		desc := firstNonEmpty(cleanDesc, l.Code)
		desc = truncateRunes(desc, 160)

		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{
			Name: pickLang(isEN, "Topic", "订阅主题"),
			Tone: "info",
		})
		if l.Status == "active" {
			tags = append(tags, model.UnifiedSearchTag{
				Name: pickLang(isEN, "Active", "启用"),
				Tone: "success",
			})
		} else {
			tags = append(tags, model.UnifiedSearchTag{
				Name: pickLang(isEN, "Archived", "已归档"),
				Tone: "muted",
			})
		}
		if l.MemberCount > 0 && len(tags) < 3 {
			lbl := fmt.Sprintf("%d 订户", l.MemberCount)
			if isEN {
				lbl = fmt.Sprintf("%d subscribers", l.MemberCount)
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "muted"})
		}

		act := formatSearchActivity(firstNonEmpty(l.UpdatedAt, l.CreatedAt))
		hits = append(hits, scoredSearchEntry{
			entry: model.UnifiedSearchEntry{
				ID:       "list:" + l.ID,
				Title:    cleanTitle,
				Desc:     desc,
				Activity: act,
				Icon:     "",
				Tags:     clampSearchTags(tags),
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":  "subscribers",
						"list": l.Code,
					},
				},
			},
			score:     score,
			kindOrder: 2,
			sortTime:  firstNonEmpty(l.UpdatedAt, l.CreatedAt),
		})
	}

	// 3. Audience Segments (受众分群 — operator roles only)
	if isOperator {
		segments, err := s.ListSegments(u)
		if err != nil {
			return nil, err
		}
		for _, seg := range segments {
			cleanName := sanitize.StripHTML(seg.Name)
			ruleDesc := buildSegmentSummary(seg, isEN)
			score := matchScore(lowerTerm,
				[]string{cleanName, seg.Code},
				[]string{
					strings.Join(seg.Rule.ListCodes, " "),
					strings.Join(seg.Rule.TagCodes, " "),
					strings.Join(seg.Rule.Locales, " "),
					strings.Join(seg.Rule.Sources, " "),
				},
			)
			if score == 0 {
				continue
			}

			tags := make([]model.UnifiedSearchTag, 0, 3)
			tags = append(tags, model.UnifiedSearchTag{
				Name: pickLang(isEN, "Segment", "受众分群"),
				Tone: "info",
			})
			tags = append(tags, model.UnifiedSearchTag{
				Name: fmt.Sprintf("v%d", seg.VersionNo),
				Tone: "muted",
			})
			if seg.Status == "active" {
				tags = append(tags, model.UnifiedSearchTag{
					Name: pickLang(isEN, "Active", "启用"),
					Tone: "success",
				})
			}

			act := formatSearchActivity(firstNonEmpty(seg.UpdatedAt, seg.CreatedAt))
			hits = append(hits, scoredSearchEntry{
				entry: model.UnifiedSearchEntry{
					ID:       "segment:" + seg.ID,
					Title:    cleanName,
					Desc:     truncateRunes(ruleDesc, 160),
					Activity: act,
					Icon:     "",
					Tags:     clampSearchTags(tags),
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":        "subscribers",
							"segment_id": seg.ID,
						},
					},
				},
				score:     score,
				kindOrder: 3,
				sortTime:  firstNonEmpty(seg.UpdatedAt, seg.CreatedAt),
			})
		}
	}

	// 4. Templates (邮件模板 — operator roles only)
	if isOperator {
		templates, err := s.ListTemplates(u)
		if err != nil {
			return nil, err
		}
		for _, tpl := range templates {
			cleanName := sanitize.StripHTML(tpl.Name)
			cleanDesc := sanitize.StripHTML(tpl.Description)
			var latestSubj, latestHTML, latestText, latestAt string
			latestVer := 0
			if len(tpl.Versions) > 0 {
				latest := tpl.Versions[0]
				latestVer = latest.VersionNo
				latestSubj = sanitize.StripHTML(latest.Subject)
				latestHTML = sanitize.StripHTML(latest.HTML)
				latestText = sanitize.StripHTML(latest.TextBody)
				latestAt = latest.CreatedAt
			}
			score := matchScore(lowerTerm,
				[]string{cleanName, tpl.Code, latestSubj},
				[]string{cleanDesc, latestHTML, latestText},
			)
			if score == 0 {
				continue
			}

			desc := firstNonEmpty(cleanDesc, latestSubj, latestHTML, latestText)
			tags := make([]model.UnifiedSearchTag, 0, 3)
			tags = append(tags, model.UnifiedSearchTag{
				Name: pickLang(isEN, "Template", "邮件模板"),
				Tone: "info",
			})
			if tpl.Code != "" {
				tags = append(tags, model.UnifiedSearchTag{
					Name: truncateRunes(tpl.Code, 24),
					Tone: "muted",
				})
			}
			if latestVer > 0 && len(tags) < 3 {
				tags = append(tags, model.UnifiedSearchTag{
					Name: fmt.Sprintf("v%d", latestVer),
					Tone: "success",
				})
			}

			actTime := firstNonEmpty(latestAt, tpl.CreatedAt)
			hits = append(hits, scoredSearchEntry{
				entry: model.UnifiedSearchEntry{
					ID:       "template:" + tpl.ID,
					Title:    cleanName,
					Desc:     truncateRunes(desc, 160),
					Activity: formatSearchActivity(actTime),
					Icon:     "",
					Tags:     clampSearchTags(tags),
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":         "campaigns",
							"template_id": tpl.ID,
						},
					},
				},
				score:     score,
				kindOrder: 4,
				sortTime:  actTime,
			})
		}
	}

	// 5. Subscribers (订户 — PII-authorized human operators only, email strictly masked)
	if canSearchSubscribers {
		subs, err := s.ListSubscribers(u, "all", "all", "all", term, false, 100)
		if err != nil {
			return nil, err
		}
		for _, sub := range subs {
			cleanName := sanitize.StripHTML(sub.DisplayName)
			title := firstNonEmpty(cleanName, sub.EmailMasked)
			descParts := make([]string, 0, 3)
			if sub.EmailMasked != "" {
				descParts = append(descParts, sub.EmailMasked)
			}
			if sub.Source != "" {
				descParts = append(descParts, sub.Source)
			}
			if len(sub.Lists) > 0 {
				descParts = append(descParts, strings.Join(sub.Lists, ", "))
			}
			desc := truncateRunes(strings.Join(descParts, " · "), 160)

			score := matchScore(lowerTerm, []string{cleanName}, []string{sub.Source, sub.ProofRef})
			if score == 0 {
				// Matched via ListSubscribers SQL email_key match
				score = 1
			}

			tags := make([]model.UnifiedSearchTag, 0, 3)
			tags = append(tags, model.UnifiedSearchTag{
				Name: pickLang(isEN, "Subscriber", "订户"),
				Tone: "muted",
			})
			subLbl, subTone := subscriberStatusTag(sub.Status, isEN)
			tags = append(tags, model.UnifiedSearchTag{Name: subLbl, Tone: subTone})
			if sub.ConsentGeneration > 0 && len(tags) < 3 {
				tags = append(tags, model.UnifiedSearchTag{
					Name: fmt.Sprintf("G%d", sub.ConsentGeneration),
					Tone: "info",
				})
			}

			actTime := firstNonEmpty(sub.UpdatedAt, sub.CreatedAt)
			hits = append(hits, scoredSearchEntry{
				entry: model.UnifiedSearchEntry{
					ID:       "subscriber:" + sub.ID,
					Title:    title,
					Desc:     desc,
					Activity: formatSearchActivity(actTime),
					Icon:     "",
					Tags:     clampSearchTags(tags),
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":           "subscribers",
							"subscriber_id": sub.ID,
						},
					},
				},
				score:     score,
				kindOrder: 5,
				sortTime:  actTime,
			})
		}
	}

	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].score != hits[j].score {
			return hits[i].score > hits[j].score
		}
		if hits[i].kindOrder != hits[j].kindOrder {
			return hits[i].kindOrder < hits[j].kindOrder
		}
		if hits[i].sortTime != hits[j].sortTime {
			return hits[i].sortTime > hits[j].sortTime
		}
		return hits[i].entry.ID < hits[j].entry.ID
	})

	if offset >= len(hits) {
		return resp, nil
	}
	end := offset + limit
	if end < len(hits) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(hits)
	}

	for _, h := range hits[offset:end] {
		resp.Entries = append(resp.Entries, h.entry)
	}
	return resp, nil
}

func matchScore(lowerTerm string, primary, secondary []string) int {
	for _, p := range primary {
		lp := strings.ToLower(strings.TrimSpace(p))
		if lp == "" {
			continue
		}
		if lp == lowerTerm {
			return 4
		}
		if strings.HasPrefix(lp, lowerTerm) {
			return 3
		}
		if strings.Contains(lp, lowerTerm) {
			return 2
		}
	}
	for _, s := range secondary {
		ls := strings.ToLower(strings.TrimSpace(s))
		if ls != "" && strings.Contains(ls, lowerTerm) {
			return 1
		}
	}
	return 0
}

func pickLang(isEN bool, en, zh string) string {
	if isEN {
		return en
	}
	return zh
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}

func truncateRunes(s string, maxRunes int) string {
	s = strings.Join(strings.Fields(s), " ")
	if utf8.RuneCountInString(s) <= maxRunes {
		return s
	}
	runes := []rune(s)
	if maxRunes <= 1 {
		return string(runes[:maxRunes])
	}
	return strings.TrimSpace(string(runes[:maxRunes-1])) + "…"
}

func formatSearchActivity(ts string) string {
	ts = strings.TrimSpace(ts)
	if ts == "" {
		return ""
	}
	if parsed, err := time.Parse(time.RFC3339, ts); err == nil {
		return parsed.UTC().Format("2006-01-02 15:04:05")
	}
	return ts
}

func clampSearchTags(tags []model.UnifiedSearchTag) []model.UnifiedSearchTag {
	if len(tags) == 0 {
		return []model.UnifiedSearchTag{}
	}
	out := make([]model.UnifiedSearchTag, 0, min(len(tags), 3))
	for _, t := range tags {
		name := strings.TrimSpace(t.Name)
		if name == "" {
			continue
		}
		tone := normalizeSearchTone(t.Tone)
		out = append(out, model.UnifiedSearchTag{Name: name, Tone: tone})
		if len(out) == 3 {
			break
		}
	}
	return out
}

func normalizeSearchTone(tone string) string {
	switch tone {
	case "success", "danger", "warning", "info", "muted":
		return tone
	default:
		return "muted"
	}
}

func campaignStatusTag(status string, isEN bool) (string, string) {
	switch status {
	case "draft":
		return pickLang(isEN, "Draft", "草稿"), "muted"
	case "in_review":
		return pickLang(isEN, "In Review", "待复核"), "warning"
	case "approved":
		return pickLang(isEN, "Approved", "已批准"), "success"
	case "scheduled":
		return pickLang(isEN, "Scheduled", "已排期"), "info"
	case "sending":
		return pickLang(isEN, "Sending", "发送中"), "info"
	case "paused":
		return pickLang(isEN, "Paused", "已暂停"), "warning"
	case "completed":
		return pickLang(isEN, "Completed", "已完成"), "success"
	case "cancelled":
		return pickLang(isEN, "Cancelled", "已取消"), "danger"
	default:
		return status, "muted"
	}
}

func subscriberStatusTag(status string, isEN bool) (string, string) {
	switch status {
	case "active":
		return pickLang(isEN, "Active", "已激活"), "success"
	case "pending":
		return pickLang(isEN, "Pending", "待确认"), "warning"
	case "quarantined":
		return pickLang(isEN, "Quarantined", "已隔离"), "warning"
	case "unsubscribed":
		return pickLang(isEN, "Unsubscribed", "已退订"), "muted"
	case "suppressed":
		return pickLang(isEN, "Suppressed", "已抑制"), "danger"
	default:
		return status, "muted"
	}
}

func buildSegmentSummary(seg model.Segment, isEN bool) string {
	parts := make([]string, 0, 3)
	if seg.Code != "" {
		parts = append(parts, seg.Code)
	}
	if len(seg.Rule.ListCodes) > 0 {
		parts = append(parts, pickLang(isEN, "Lists: ", "名单：")+strings.Join(seg.Rule.ListCodes, ", "))
	}
	if len(seg.Rule.TagCodes) > 0 {
		parts = append(parts, pickLang(isEN, "Tags: ", "标签：")+strings.Join(seg.Rule.TagCodes, ", "))
	}
	return strings.Join(parts, " · ")
}
