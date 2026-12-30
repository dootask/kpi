package service

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/submittal/internal/auth"
)

type UnifiedSearchTag struct {
	Name string `json:"name"`
	Tone string `json:"tone"`
}

type UnifiedSearchOpen struct {
	Key   string         `json:"key"`
	Query map[string]any `json:"query,omitempty"`
}

type UnifiedSearchEntry struct {
	ID       string             `json:"id"`
	Title    string             `json:"title"`
	Desc     string             `json:"desc"`
	Activity string             `json:"activity"`
	Icon     string             `json:"icon"`
	Tags     []UnifiedSearchTag `json:"tags"`
	Open     *UnifiedSearchOpen `json:"open"`
}

type UnifiedSearchResponse struct {
	Entries     []UnifiedSearchEntry `json:"entries"`
	IsPaginated bool                 `json:"isPaginated"`
	Cursor      string               `json:"cursor"`
}

type searchCandidate struct {
	score int
	entry UnifiedSearchEntry
}

func formatSearchActivity(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t.UTC().Format("2006-01-02 15:04:05")
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.UTC().Format("2006-01-02 15:04:05")
	}
	return s
}

func collapsePlainText(s string, maxRunes int) string {
	cleaned := strings.Join(strings.Fields(strings.TrimSpace(s)), " ")
	if maxRunes <= 0 {
		return cleaned
	}
	r := []rune(cleaned)
	if len(r) <= maxRunes {
		return cleaned
	}
	return string(r[:maxRunes-1]) + "…"
}

func joinNonEmpty(sep string, parts ...string) string {
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return strings.Join(out, sep)
}

func matchFieldScore(value, needle string, exactBonus, prefixBonus, containsBonus int) int {
	v := strings.ToLower(strings.TrimSpace(value))
	if v == "" || needle == "" {
		return 0
	}
	if v == needle {
		return exactBonus
	}
	if strings.HasPrefix(v, needle) {
		return prefixBonus
	}
	if strings.Contains(v, needle) {
		return containsBonus
	}
	return 0
}

func maxInt(vals ...int) int {
	best := 0
	for _, v := range vals {
		if v > best {
			best = v
		}
	}
	return best
}

func localizedStatusLabel(status string, isEN bool) (string, string) {
	switch status {
	case "draft":
		if isEN {
			return "Draft", "muted"
		}
		return "草稿", "muted"
	case "precheck":
		if isEN {
			return "Precheck", "warning"
		}
		return "资料预检", "warning"
	case "under_review":
		if isEN {
			return "Under Review", "info"
		}
		return "正式审查中", "info"
	case "revise_required":
		if isEN {
			return "Revise Required", "danger"
		}
		return "退回修订", "danger"
	case "approved_with_conditions":
		if isEN {
			return "Approved w/ Conditions", "warning"
		}
		return "有条件批准", "warning"
	case "approved":
		if isEN {
			return "Approved", "success"
		}
		return "已批准", "success"
	case "distributed":
		if isEN {
			return "Distributed", "success"
		}
		return "受控已发行", "success"
	case "superseded":
		if isEN {
			return "Superseded", "muted"
		}
		return "已替代失效", "muted"
	default:
		return status, "muted"
	}
}

func localizedDisciplineLabel(disc string, isEN bool) string {
	switch disc {
	case "architecture":
		if isEN {
			return "Architecture"
		}
		return "建筑"
	case "structure":
		if isEN {
			return "Structure"
		}
		return "结构"
	case "mep":
		if isEN {
			return "MEP"
		}
		return "机电"
	case "fire":
		if isEN {
			return "Fire Protection"
		}
		return "消防"
	case "facade":
		if isEN {
			return "Facade"
		}
		return "幕墙"
	case "landscape":
		if isEN {
			return "Landscape"
		}
		return "园林"
	case "civil":
		if isEN {
			return "Civil"
		}
		return "土建"
	default:
		return disc
	}
}

func localizedSubmittalTypeLabel(st string, isEN bool) string {
	switch st {
	case "material":
		if isEN {
			return "Material"
		}
		return "材料报审"
	case "equipment":
		if isEN {
			return "Equipment"
		}
		return "设备选型"
	case "sample":
		if isEN {
			return "Sample"
		}
		return "样板/样品"
	case "plan":
		if isEN {
			return "Construction Plan"
		}
		return "施工方案"
	case "shop_drawing":
		if isEN {
			return "Shop Drawing"
		}
		return "深化图"
	case "method_statement":
		if isEN {
			return "Method Statement"
		}
		return "方法声明"
	default:
		return st
	}
}

func localizedFileCategoryLabel(cat string, isEN bool) string {
	switch cat {
	case "submittal_doc":
		if isEN {
			return "Submittal Doc"
		}
		return "报审主文件"
	case "drawing":
		if isEN {
			return "Drawing"
		}
		return "深化图"
	case "test_report":
		if isEN {
			return "Test Report"
		}
		return "检测报告"
	case "evidence":
		if isEN {
			return "Evidence"
		}
		return "闭环证据"
	default:
		if isEN {
			return "Attachment"
		}
		return "附件"
	}
}

func clampTags(tags []UnifiedSearchTag) []UnifiedSearchTag {
	if len(tags) == 0 {
		return []UnifiedSearchTag{}
	}
	if len(tags) > 3 {
		return tags[:3]
	}
	return tags
}

// UnifiedSearch searches technical submittals, revisions, approval conditions,
// controlled distribution packages, attachments, and projects for authenticated workspace users.
// Public external share_links tokens are intentionally excluded.
func (s *Service) UnifiedSearch(actor *auth.User, term string, limit, offset int, isEN bool) (*UnifiedSearchResponse, error) {
	if actor == nil || actor.UserID <= 0 {
		return nil, newAPIError(http.StatusUnauthorized, "unauthorized", "Valid Bearer token is required")
	}

	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	resp := &UnifiedSearchResponse{
		Entries:     []UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}

	term = strings.TrimSpace(term)
	if term == "" {
		return resp, nil
	}
	needle := strings.ToLower(term)
	today := time.Now().UTC().Format("2006-01-02")

	candidates := make([]searchCandidate, 0, 32)
	matchedSubmittalIDs := make(map[int64]bool)

	type projectAgg struct {
		code        string
		name        string
		total       int
		openConds   int
		overdue     int
		latestAt    string
	}
	projectMap := make(map[string]*projectAgg)

	// 1. Submittals (core entity) + project aggregation
	subRows, err := s.db.Query(`
SELECT
	s.id, s.submittal_no, s.title, s.project_code, s.project_name,
	s.submittal_type, s.discipline, s.spec_section, s.specification, s.supplier,
	s.drawing_ref, s.applicable_zones, s.deviation_notes,
	s.current_revision_id, s.current_revision_code, s.status, s.due_date,
	s.submitter_name, s.document_controller_name, s.external_ref_no, s.updated_at,
	(SELECT COUNT(*) FROM conditions c WHERE c.revision_id = s.current_revision_id AND c.status = 'open') AS open_conds
FROM submittals s
ORDER BY s.updated_at DESC, s.id DESC`)
	if err != nil {
		return nil, err
	}
	for subRows.Next() {
		var (
			id, curRevID                                                                       int64
			subNo, title, projCode, projName, subType, disc, specSec, spec, supplier           string
			drawingRef, zones, devNotes, curRevCode, status, dueDate                           string
			submitterName, controllerName, extRefNo, updatedAt                                 string
			openConds                                                                          int
		)
		if err := subRows.Scan(
			&id, &subNo, &title, &projCode, &projName,
			&subType, &disc, &specSec, &spec, &supplier,
			&drawingRef, &zones, &devNotes,
			&curRevID, &curRevCode, &status, &dueDate,
			&submitterName, &controllerName, &extRefNo, &updatedAt,
			&openConds,
		); err != nil {
			subRows.Close()
			return nil, err
		}

		isOverdue := dueDate != "" && dueDate < today && status != "distributed" && status != "superseded" && status != "approved"
		act := formatSearchActivity(updatedAt)

		// Aggregate project stats
		pKey := projCode + "\x00" + projName
		agg, ok := projectMap[pKey]
		if !ok {
			agg = &projectAgg{code: projCode, name: projName}
			projectMap[pKey] = agg
		}
		agg.total++
		agg.openConds += openConds
		if isOverdue {
			agg.overdue++
		}
		if act > agg.latestAt {
			agg.latestAt = act
		}

		discZH := localizedDisciplineLabel(disc, false)
		discEN := localizedDisciplineLabel(disc, true)
		typeZH := localizedSubmittalTypeLabel(subType, false)
		typeEN := localizedSubmittalTypeLabel(subType, true)
		statusZH, _ := localizedStatusLabel(status, false)
		statusEN, _ := localizedStatusLabel(status, true)

		score := maxInt(
			matchFieldScore(subNo, needle, 120, 95, 75),
			matchFieldScore(title, needle, 115, 90, 70),
			matchFieldScore(projCode, needle, 85, 65, 50),
			matchFieldScore(projName, needle, 85, 65, 50),
			matchFieldScore(drawingRef, needle, 75, 60, 45),
			matchFieldScore(curRevCode, needle, 65, 50, 35),
			matchFieldScore(applicableZonesOrEmpty(zones), needle, 70, 55, 40),
			matchFieldScore(supplier, needle, 70, 55, 40),
			matchFieldScore(specSec, needle, 65, 50, 38),
			matchFieldScore(spec, needle, 60, 45, 35),
			matchFieldScore(devNotes, needle, 55, 42, 32),
			matchFieldScore(submitterName, needle, 60, 45, 35),
			matchFieldScore(controllerName, needle, 55, 42, 32),
			matchFieldScore(extRefNo, needle, 80, 65, 45),
			matchFieldScore(dueDate, needle, 50, 40, 28),
			matchFieldScore(disc, needle, 60, 45, 32),
			matchFieldScore(discZH, needle, 60, 45, 32),
			matchFieldScore(discEN, needle, 60, 45, 32),
			matchFieldScore(subType, needle, 58, 44, 30),
			matchFieldScore(typeZH, needle, 58, 44, 30),
			matchFieldScore(typeEN, needle, 58, 44, 30),
			matchFieldScore(status, needle, 50, 38, 26),
			matchFieldScore(statusZH, needle, 50, 38, 26),
			matchFieldScore(statusEN, needle, 50, 38, 26),
		)
		if score == 0 {
			continue
		}

		matchedSubmittalIDs[id] = true
		statusLabel, statusTone := localizedStatusLabel(status, isEN)
		discLabel := localizedDisciplineLabel(disc, isEN)

		tags := make([]UnifiedSearchTag, 0, 3)
		tags = append(tags, UnifiedSearchTag{Name: statusLabel, Tone: statusTone})
		if isOverdue {
			odLabel := "已逾期"
			if isEN {
				odLabel = "Overdue"
			}
			tags = append(tags, UnifiedSearchTag{Name: odLabel, Tone: "danger"})
		} else if discLabel != "" {
			tags = append(tags, UnifiedSearchTag{Name: discLabel, Tone: "info"})
		}
		if curRevCode != "" {
			tags = append(tags, UnifiedSearchTag{Name: curRevCode, Tone: "muted"})
		}

		extraDetail := ""
		if strings.Contains(strings.ToLower(supplier), needle) {
			extraDetail = supplier
		} else if strings.Contains(strings.ToLower(specSec), needle) {
			extraDetail = specSec
		} else if strings.Contains(strings.ToLower(spec), needle) {
			extraDetail = spec
		} else if strings.Contains(strings.ToLower(devNotes), needle) {
			extraDetail = devNotes
		}
		desc := collapsePlainText(joinNonEmpty(" · ", projName, zones, drawingRef, extraDetail), 140)

		candidates = append(candidates, searchCandidate{
			score: score + 20,
			entry: UnifiedSearchEntry{
				ID:       fmt.Sprintf("submittal:%d", id),
				Title:    fmt.Sprintf("%s · %s", subNo, title),
				Desc:     desc,
				Activity: act,
				Icon:     "",
				Tags:     clampTags(tags),
				Open: &UnifiedSearchOpen{
					Key:   "home",
					Query: map[string]any{"submittal_id": id},
				},
			},
		})
	}
	subRows.Close()

	// 2. Projects (aggregated from submittals)
	for _, agg := range projectMap {
		score := maxInt(
			matchFieldScore(agg.code, needle, 105, 85, 65),
			matchFieldScore(agg.name, needle, 105, 85, 65),
		)
		if score == 0 {
			continue
		}
		projTag := "工程项目"
		countTag := fmt.Sprintf("%d 份报审", agg.total)
		desc := fmt.Sprintf("共 %d 份技术报审", agg.total)
		if agg.openConds > 0 {
			desc = fmt.Sprintf("共 %d 份技术报审，%d 项待闭环条件", agg.total, agg.openConds)
		}
		if isEN {
			projTag = "Project"
			countTag = fmt.Sprintf("%d submittals", agg.total)
			desc = fmt.Sprintf("%d technical submittals", agg.total)
			if agg.openConds > 0 {
				desc = fmt.Sprintf("%d technical submittals, %d open conditions", agg.total, agg.openConds)
			}
		}
		tags := []UnifiedSearchTag{
			{Name: projTag, Tone: "info"},
			{Name: countTag, Tone: "muted"},
		}
		if agg.overdue > 0 {
			odTag := fmt.Sprintf("%d 逾期", agg.overdue)
			if isEN {
				odTag = fmt.Sprintf("%d overdue", agg.overdue)
			}
			tags = append(tags, UnifiedSearchTag{Name: odTag, Tone: "danger"})
		}

		candidates = append(candidates, searchCandidate{
			score: score + 15,
			entry: UnifiedSearchEntry{
				ID:       fmt.Sprintf("project:%s", agg.code),
				Title:    fmt.Sprintf("%s · %s", agg.code, agg.name),
				Desc:     desc,
				Activity: agg.latestAt,
				Icon:     "",
				Tags:     clampTags(tags),
				Open: &UnifiedSearchOpen{
					Key:   "home",
					Query: map[string]any{"project": agg.name},
				},
			},
		})
	}

	// 3. Submittal Revisions (historical revisions, or current revision when revision-specific notes uniquely match)
	revRows, err := s.db.Query(`
SELECT
	r.id, r.submittal_id, r.revision_code, r.status, r.summary, r.deviation_notes,
	r.drawing_ref, r.applicable_zones, r.precheck_notes, r.updated_at,
	s.submittal_no, s.title, s.project_code, s.current_revision_id
FROM submittal_revisions r
JOIN submittals s ON s.id = r.submittal_id
ORDER BY r.updated_at DESC, r.id DESC`)
	if err != nil {
		return nil, err
	}
	for revRows.Next() {
		var (
			revID, subID, curRevID                                                      int64
			revCode, status, summary, devNotes, drawingRef, zones, preNotes, updatedAt  string
			subNo, subTitle, projCode                                                   string
		)
		if err := revRows.Scan(
			&revID, &subID, &revCode, &status, &summary, &devNotes,
			&drawingRef, &zones, &preNotes, &updatedAt,
			&subNo, &subTitle, &projCode, &curRevID,
		); err != nil {
			revRows.Close()
			return nil, err
		}

		isCurrent := revID == curRevID
		revSpecificScore := maxInt(
			matchFieldScore(summary, needle, 75, 58, 44),
			matchFieldScore(preNotes, needle, 72, 55, 42),
			matchFieldScore(devNotes, needle, 68, 52, 40),
			matchFieldScore(drawingRef, needle, 70, 55, 42),
		)

		var score int
		if isCurrent {
			// Avoid duplicating the parent submittal entry when already matched;
			// still surface if revision-specific notes matched when parent did not.
			if matchedSubmittalIDs[subID] {
				continue
			}
			score = revSpecificScore
		} else {
			statusZH, _ := localizedStatusLabel(status, false)
			statusEN, _ := localizedStatusLabel(status, true)
			score = maxInt(
				revSpecificScore,
				matchFieldScore(revCode, needle, 70, 52, 36),
				matchFieldScore(zones, needle, 55, 42, 30),
				matchFieldScore(status, needle, 52, 40, 28),
				matchFieldScore(statusZH, needle, 52, 40, 28),
				matchFieldScore(statusEN, needle, 52, 40, 28),
				matchFieldScore(subNo, needle, 50, 40, 30),
			)
		}
		if score == 0 {
			continue
		}

		revTag := "修订版本"
		if isEN {
			revTag = "Revision"
		}
		statusLabel, statusTone := localizedStatusLabel(status, isEN)
		tags := []UnifiedSearchTag{
			{Name: revTag, Tone: "info"},
			{Name: statusLabel, Tone: statusTone},
		}
		if projCode != "" {
			tags = append(tags, UnifiedSearchTag{Name: projCode, Tone: "muted"})
		}

		desc := collapsePlainText(joinNonEmpty(" · ", summary, preNotes, devNotes, drawingRef), 140)
		if desc == "" {
			desc = collapsePlainText(joinNonEmpty(" · ", projCode, zones, drawingRef), 140)
		}

		candidates = append(candidates, searchCandidate{
			score: score + 8,
			entry: UnifiedSearchEntry{
				ID:       fmt.Sprintf("revision:%d", revID),
				Title:    fmt.Sprintf("%s %s · %s", subNo, revCode, subTitle),
				Desc:     desc,
				Activity: formatSearchActivity(updatedAt),
				Icon:     "",
				Tags:     clampTags(tags),
				Open: &UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"submittal_id": subID,
						"revision_id":  revID,
						"tab":          "revisions",
					},
				},
			},
		})
	}
	revRows.Close()

	// 4. Approval Conditions
	condRows, err := s.db.Query(`
SELECT
	c.id, c.submittal_id, c.title, c.description, c.owner_name, c.status,
	c.field_record_ref, c.closure_notes, c.closed_at, c.created_at,
	s.submittal_no, s.title
FROM conditions c
JOIN submittals s ON s.id = c.submittal_id
ORDER BY c.id DESC`)
	if err != nil {
		return nil, err
	}
	for condRows.Next() {
		var (
			condID, subID                                                        int64
			cTitle, cDesc, ownerName, cStatus, fieldRef, closureNotes, closedAt  string
			createdAt, subNo, subTitle                                           string
		)
		if err := condRows.Scan(
			&condID, &subID, &cTitle, &cDesc, &ownerName, &cStatus,
			&fieldRef, &closureNotes, &closedAt, &createdAt,
			&subNo, &subTitle,
		); err != nil {
			condRows.Close()
			return nil, err
		}

		score := maxInt(
			matchFieldScore(cTitle, needle, 95, 78, 60),
			matchFieldScore(cDesc, needle, 70, 55, 42),
			matchFieldScore(fieldRef, needle, 85, 68, 52),
			matchFieldScore(closureNotes, needle, 68, 52, 40),
			matchFieldScore(ownerName, needle, 60, 46, 34),
		)
		if score == 0 {
			continue
		}

		condTag := "批准条件"
		statusTag := "待闭环"
		statusTone := "warning"
		if isEN {
			condTag = "Condition"
			statusTag = "Open"
		}
		if cStatus == "closed" {
			statusTone = "success"
			if isEN {
				statusTag = "Closed"
			} else {
				statusTag = "已关闭"
			}
		}

		act := formatSearchActivity(createdAt)
		if strings.TrimSpace(closedAt) != "" {
			act = formatSearchActivity(closedAt)
		}
		desc := collapsePlainText(joinNonEmpty(" · ", subNo, subTitle, cDesc, closureNotes), 140)

		candidates = append(candidates, searchCandidate{
			score: score + 12,
			entry: UnifiedSearchEntry{
				ID:       fmt.Sprintf("condition:%d", condID),
				Title:    cTitle,
				Desc:     desc,
				Activity: act,
				Icon:     "",
				Tags: clampTags([]UnifiedSearchTag{
					{Name: condTag, Tone: "info"},
					{Name: statusTag, Tone: statusTone},
					{Name: subNo, Tone: "muted"},
				}),
				Open: &UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"submittal_id": subID,
						"tab":          "conditions",
					},
				},
			},
		})
	}
	condRows.Close()

	// 5. Controlled Distribution Packages
	distRows, err := s.db.Query(`
SELECT
	d.id, d.submittal_id, d.revision_code, d.watermark_text, d.recipient_scope,
	d.recipients_json, d.distributed_by_name, d.distributed_at, d.is_active,
	s.submittal_no, s.title, s.project_code
FROM distribution_sets d
JOIN submittals s ON s.id = d.submittal_id
ORDER BY d.distributed_at DESC, d.id DESC`)
	if err != nil {
		return nil, err
	}
	for distRows.Next() {
		var (
			distID, subID                                                  int64
			revCode, watermark, scope, recipientsJSON, distBy, distAt      string
			isActiveInt                                                    int
			subNo, subTitle, projCode                                      string
		)
		if err := distRows.Scan(
			&distID, &subID, &revCode, &watermark, &scope,
			&recipientsJSON, &distBy, &distAt, &isActiveInt,
			&subNo, &subTitle, &projCode,
		); err != nil {
			distRows.Close()
			return nil, err
		}

		score := maxInt(
			matchFieldScore(watermark, needle, 88, 70, 52),
			matchFieldScore(recipientsJSON, needle, 65, 50, 38),
			matchFieldScore(distBy, needle, 58, 44, 32),
			matchFieldScore(scope, needle, 55, 42, 30),
		)
		if score == 0 {
			continue
		}

		pkgWord := "受控发行包"
		pkgTag := "发行包"
		activeTag := "有效受控"
		activeTone := "success"
		if isEN {
			pkgWord = "Controlled Package"
			pkgTag = "Package"
			activeTag = "Active"
		}
		if isActiveInt == 0 {
			activeTone = "muted"
			if isEN {
				activeTag = "Superseded"
			} else {
				activeTag = "已失效"
			}
		}

		candidates = append(candidates, searchCandidate{
			score: score + 10,
			entry: UnifiedSearchEntry{
				ID:       fmt.Sprintf("distribution:%d", distID),
				Title:    fmt.Sprintf("%s %s · %s", subNo, revCode, pkgWord),
				Desc:     collapsePlainText(joinNonEmpty(" · ", subTitle, watermark, distBy), 140),
				Activity: formatSearchActivity(distAt),
				Icon:     "",
				Tags: clampTags([]UnifiedSearchTag{
					{Name: pkgTag, Tone: "info"},
					{Name: activeTag, Tone: activeTone},
					{Name: projCode, Tone: "muted"},
				}),
				Open: &UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"submittal_id": subID,
						"tab":          "distribute",
					},
				},
			},
		})
	}
	distRows.Close()

	// 6. Document Files (attachments)
	fileRows, err := s.db.Query(`
SELECT
	df.id, df.submittal_id, df.file_category, df.original_name, df.is_superseded,
	df.uploaded_by_name, df.created_at,
	COALESCE(r.revision_code, ''), s.submittal_no, s.title
FROM document_files df
JOIN submittals s ON s.id = df.submittal_id
LEFT JOIN submittal_revisions r ON r.id = df.revision_id
ORDER BY df.created_at DESC, df.id DESC`)
	if err != nil {
		return nil, err
	}
	for fileRows.Next() {
		var (
			fileID, subID                                       int64
			cat, origName, uploadedBy, createdAt, revCode       string
			isSupersededInt                                     int
			subNo, subTitle                                     string
		)
		if err := fileRows.Scan(
			&fileID, &subID, &cat, &origName, &isSupersededInt,
			&uploadedBy, &createdAt,
			&revCode, &subNo, &subTitle,
		); err != nil {
			fileRows.Close()
			return nil, err
		}

		catZH := localizedFileCategoryLabel(cat, false)
		catEN := localizedFileCategoryLabel(cat, true)
		score := maxInt(
			matchFieldScore(origName, needle, 90, 72, 55),
			matchFieldScore(uploadedBy, needle, 52, 40, 30),
			matchFieldScore(cat, needle, 48, 36, 26),
			matchFieldScore(catZH, needle, 48, 36, 26),
			matchFieldScore(catEN, needle, 48, 36, 26),
		)
		if score == 0 {
			continue
		}

		fileTag := "报审附件"
		if isEN {
			fileTag = "Attachment"
		}
		tags := []UnifiedSearchTag{
			{Name: fileTag, Tone: "info"},
		}
		if isSupersededInt == 1 {
			supLabel := "已失效"
			if isEN {
				supLabel = "Superseded"
			}
			tags = append(tags, UnifiedSearchTag{Name: supLabel, Tone: "muted"})
		} else {
			tags = append(tags, UnifiedSearchTag{Name: localizedFileCategoryLabel(cat, isEN), Tone: "muted"})
		}
		if revCode != "" {
			tags = append(tags, UnifiedSearchTag{Name: revCode, Tone: "muted"})
		}

		candidates = append(candidates, searchCandidate{
			score: score + 6,
			entry: UnifiedSearchEntry{
				ID:       fmt.Sprintf("file:%d", fileID),
				Title:    origName,
				Desc:     collapsePlainText(joinNonEmpty(" · ", subNo, subTitle, uploadedBy), 140),
				Activity: formatSearchActivity(createdAt),
				Icon:     "",
				Tags:     clampTags(tags),
				Open: &UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"submittal_id": subID,
						"tab":          "conditions",
					},
				},
			},
		})
	}
	fileRows.Close()

	// Sort by relevance score DESC, activity DESC, ID ASC for stable pagination
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].score != candidates[j].score {
			return candidates[i].score > candidates[j].score
		}
		if candidates[i].entry.Activity != candidates[j].entry.Activity {
			return candidates[i].entry.Activity > candidates[j].entry.Activity
		}
		return candidates[i].entry.ID < candidates[j].entry.ID
	})

	if offset >= len(candidates) {
		return resp, nil
	}
	end := offset + limit
	if end < len(candidates) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(candidates)
	}

	resp.Entries = make([]UnifiedSearchEntry, 0, end-offset)
	for _, c := range candidates[offset:end] {
		resp.Entries = append(resp.Entries, c.entry)
	}
	return resp, nil
}

func applicableZonesOrEmpty(s string) string {
	return strings.TrimSpace(s)
}
