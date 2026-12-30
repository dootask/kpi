package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/fieldservice/internal/auth"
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
	Open     *UnifiedSearchOpen `json:"open,omitempty"`
}

type UnifiedSearchResponse struct {
	Entries     []UnifiedSearchEntry `json:"entries"`
	IsPaginated bool                 `json:"isPaginated"`
	Cursor      string               `json:"cursor"`
}

type UnifiedSearchOptions struct {
	Term   string
	Limit  int
	Offset int
	Lang   string
}

type searchCandidate struct {
	entry    UnifiedSearchEntry
	score    int
	sortTime time.Time
}

type siteAggregate struct {
	customerName    string
	siteName        string
	siteAddress     string
	customerContact string
	customerPhone   string
	timezone        string
	orderCount      int
	activeCount     int
	overdueCount    int
	latestUpdatedAt string
	latestTime      time.Time
	equipCodes      []string
	equipSeen       map[string]struct{}
}

// UnifiedSearch searches visible field service work orders, customer sites,
// service reports, and spare-part material records for the federated search protocol.
func (s *Service) UnifiedSearch(ctx context.Context, user *auth.User, opts UnifiedSearchOptions) (*UnifiedSearchResponse, error) {
	resp := &UnifiedSearchResponse{
		Entries:     []UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if user == nil || user.UserID <= 0 {
		return resp, nil
	}

	term := strings.TrimSpace(opts.Term)
	if term == "" {
		return resp, nil
	}

	limit := opts.Limit
	if limit == 0 {
		limit = 10
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}
	offset := opts.Offset
	if offset < 0 {
		offset = 0
	}

	isEN := strings.HasPrefix(strings.ToLower(strings.TrimSpace(opts.Lang)), "en")
	tokens := tokenizeSearchTerm(term)
	if len(tokens) == 0 {
		return resp, nil
	}

	scopeWhere := "1=1"
	var scopeArgs []any
	if !user.IsAdmin {
		scopeWhere = `(o.created_by = ? OR o.project_owner_id = ? OR EXISTS (SELECT 1 FROM assignments a WHERE a.order_id = o.id AND a.tech_id = ?))`
		scopeArgs = []any{user.UserID, user.UserID, user.UserID}
	}

	// 1. Load visible service orders
	orderRows, err := s.db.QueryContext(ctx, `SELECT o.id, o.order_no, o.title, o.customer_name, o.customer_contact, o.customer_phone,
		o.site_name, o.site_address, o.equipment_code, o.equipment_name, o.service_type, o.priority, o.sla_hours, o.sla_due_at,
		o.timezone, o.required_skills_json, o.status, o.project_owner_name, o.updated_at
		FROM service_orders o WHERE `+scopeWhere+` ORDER BY o.updated_at DESC`, scopeArgs...)
	if err != nil {
		return nil, err
	}
	defer orderRows.Close()

	type orderRecord struct {
		id              string
		orderNo         string
		title           string
		customerName    string
		customerContact string
		customerPhone   string
		siteName        string
		siteAddress     string
		equipmentCode   string
		equipmentName   string
		serviceType     string
		priority        string
		slaHours        float64
		slaDueAt        string
		slaOverdue      bool
		timezone        string
		skillsRaw       string
		status          string
		ownerName       string
		updatedAt       string
		updatedTime     time.Time
		techNames       []string
		taskTexts       []string
		primaryTechName string
	}

	now := time.Now().UTC()
	orders := make([]*orderRecord, 0)
	orderMap := make(map[string]*orderRecord)
	sites := make(map[string]*siteAggregate)

	for orderRows.Next() {
		o := &orderRecord{}
		if err := orderRows.Scan(
			&o.id, &o.orderNo, &o.title, &o.customerName, &o.customerContact, &o.customerPhone,
			&o.siteName, &o.siteAddress, &o.equipmentCode, &o.equipmentName, &o.serviceType, &o.priority, &o.slaHours, &o.slaDueAt,
			&o.timezone, &o.skillsRaw, &o.status, &o.ownerName, &o.updatedAt,
		); err != nil {
			return nil, err
		}
		if due, err := time.Parse(time.RFC3339, o.slaDueAt); err == nil {
			o.slaOverdue = o.status != "completed" && o.status != "cancelled" && now.After(due)
		}
		o.updatedTime = parseActivityTime(o.updatedAt)
		orders = append(orders, o)
		orderMap[o.id] = o

		// Aggregate customer sites from visible orders
		siteKey := strings.ToLower(strings.TrimSpace(o.customerName)) + "\x00" + strings.ToLower(strings.TrimSpace(o.siteName))
		if strings.TrimSpace(o.siteName) != "" || strings.TrimSpace(o.customerName) != "" {
			agg, ok := sites[siteKey]
			if !ok {
				agg = &siteAggregate{
					customerName:    o.customerName,
					siteName:        o.siteName,
					siteAddress:     o.siteAddress,
					customerContact: o.customerContact,
					customerPhone:   o.customerPhone,
					timezone:        o.timezone,
					latestUpdatedAt: o.updatedAt,
					latestTime:      o.updatedTime,
					equipSeen:       make(map[string]struct{}),
				}
				sites[siteKey] = agg
			}
			agg.orderCount++
			if o.status != "completed" && o.status != "cancelled" {
				agg.activeCount++
			}
			if o.slaOverdue {
				agg.overdueCount++
			}
			if o.updatedTime.After(agg.latestTime) {
				agg.latestTime = o.updatedTime
				agg.latestUpdatedAt = o.updatedAt
			}
			if agg.siteAddress == "" && o.siteAddress != "" {
				agg.siteAddress = o.siteAddress
			}
			if agg.customerContact == "" && o.customerContact != "" {
				agg.customerContact = o.customerContact
			}
			if agg.customerPhone == "" && o.customerPhone != "" {
				agg.customerPhone = o.customerPhone
			}
			if ec := strings.TrimSpace(o.equipmentCode); ec != "" {
				if _, seen := agg.equipSeen[ec]; !seen {
					agg.equipSeen[ec] = struct{}{}
					agg.equipCodes = append(agg.equipCodes, ec)
				}
			}
		}
	}
	if err := orderRows.Err(); err != nil {
		return nil, err
	}

	// Load tasks for visible orders to enrich order search & primary technician display
	taskRows, err := s.db.QueryContext(ctx, `SELECT t.order_id, t.task_no, t.title, t.description, t.primary_tech_name, t.extra_work_suggestion
		FROM order_tasks t JOIN service_orders o ON t.order_id = o.id WHERE `+scopeWhere+` ORDER BY t.is_revisit DESC, t.created_at DESC`, scopeArgs...)
	if err != nil {
		return nil, err
	}
	for taskRows.Next() {
		var orderID, taskNo, tTitle, tDesc, techName, extraWork string
		if err := taskRows.Scan(&orderID, &taskNo, &tTitle, &tDesc, &techName, &extraWork); err != nil {
			taskRows.Close()
			return nil, err
		}
		if ord, ok := orderMap[orderID]; ok {
			if ord.primaryTechName == "" && strings.TrimSpace(techName) != "" {
				ord.primaryTechName = strings.TrimSpace(techName)
			}
			if strings.TrimSpace(techName) != "" {
				ord.techNames = append(ord.techNames, techName)
			}
			ord.taskTexts = append(ord.taskTexts, taskNo, tTitle, tDesc, extraWork)
		}
	}
	taskRows.Close()

	candidates := make([]searchCandidate, 0)

	// Score & collect Work Order entries
	for _, o := range orders {
		svcLabelZh, svcLabelEn := serviceTypeLabels(o.serviceType)
		stLabelZh, stLabelEn, stTone := orderStatusMeta(o.status)

		exactFields := []string{o.orderNo, o.equipmentCode}
		primaryFields := []string{o.orderNo, o.title, o.customerName, o.siteName, o.equipmentCode, o.equipmentName}
		secondaryFields := []string{
			o.customerContact, o.customerPhone, o.siteAddress, o.skillsRaw,
			o.serviceType, svcLabelZh, svcLabelEn, o.status, stLabelZh, stLabelEn,
			o.priority, o.ownerName,
		}
		secondaryFields = append(secondaryFields, o.techNames...)
		secondaryFields = append(secondaryFields, o.taskTexts...)

		score := scoreTokens(tokens, exactFields, primaryFields, secondaryFields)
		if score <= 0 {
			continue
		}

		tags := make([]UnifiedSearchTag, 0, 3)
		if isEN {
			tags = append(tags, UnifiedSearchTag{Name: svcLabelEn, Tone: "info"})
			tags = append(tags, UnifiedSearchTag{Name: stLabelEn, Tone: stTone})
		} else {
			tags = append(tags, UnifiedSearchTag{Name: svcLabelZh, Tone: "info"})
			tags = append(tags, UnifiedSearchTag{Name: stLabelZh, Tone: stTone})
		}
		if o.slaOverdue {
			lbl := "SLA 逾期"
			if isEN {
				lbl = "SLA Overdue"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "danger"})
		} else if o.priority == "urgent" {
			lbl := "紧急"
			if isEN {
				lbl = "Urgent"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "danger"})
		} else if o.priority == "high" {
			lbl := "高优"
			if isEN {
				lbl = "High"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "warning"})
		} else if strings.TrimSpace(o.equipmentCode) != "" {
			tags = append(tags, UnifiedSearchTag{Name: o.equipmentCode, Tone: "muted"})
		}

		descParts := make([]string, 0, 4)
		if o.customerName != "" {
			descParts = append(descParts, o.customerName)
		}
		if o.siteName != "" && o.siteName != o.customerName {
			descParts = append(descParts, o.siteName)
		}
		if o.equipmentCode != "" {
			eq := o.equipmentCode
			if o.equipmentName != "" {
				eq += " " + o.equipmentName
			}
			descParts = append(descParts, eq)
		}
		if o.primaryTechName != "" {
			if isEN {
				descParts = append(descParts, "Tech: "+o.primaryTechName)
			} else {
				descParts = append(descParts, "技师: "+o.primaryTechName)
			}
		}

		candidates = append(candidates, searchCandidate{
			score:    score + 10,
			sortTime: o.updatedTime,
			entry: UnifiedSearchEntry{
				ID:       "order:" + o.id,
				Title:    compactPlainText(fmt.Sprintf("%s · %s", o.orderNo, o.title), 120),
				Desc:     compactPlainText(strings.Join(descParts, " · "), 160),
				Activity: formatActivityTime(o.updatedAt, o.timezone, s.cfg.DefaultTimezone),
				Icon:     "",
				Tags:     clampTags(tags),
				Open: &UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"order_id": o.id,
					},
				},
			},
		})
	}

	// Score & collect Customer Site entries (matched on customer/site/contact/address fields)
	for _, agg := range sites {
		exactFields := []string{agg.siteName, agg.customerName}
		primaryFields := []string{agg.siteName, agg.customerName}
		secondaryFields := []string{agg.siteAddress, agg.customerContact, agg.customerPhone}

		score := scoreTokens(tokens, exactFields, primaryFields, secondaryFields)
		if score <= 0 {
			continue
		}

		title := agg.siteName
		if title == "" {
			title = agg.customerName
		} else if agg.customerName != "" && !strings.HasPrefix(title, agg.customerName) {
			title = agg.customerName + " · " + agg.siteName
		}

		descParts := make([]string, 0, 4)
		if agg.customerName != "" {
			if isEN {
				descParts = append(descParts, "Customer: "+agg.customerName)
			} else {
				descParts = append(descParts, "客户: "+agg.customerName)
			}
		}
		if agg.siteAddress != "" {
			descParts = append(descParts, agg.siteAddress)
		}
		if agg.customerContact != "" {
			contact := agg.customerContact
			if agg.customerPhone != "" {
				contact += " " + agg.customerPhone
			}
			if isEN {
				descParts = append(descParts, "Contact: "+contact)
			} else {
				descParts = append(descParts, "联系人: "+contact)
			}
		}
		if len(agg.equipCodes) > 0 {
			if isEN {
				descParts = append(descParts, "Equipment: "+strings.Join(agg.equipCodes, ", "))
			} else {
				descParts = append(descParts, "设备: "+strings.Join(agg.equipCodes, "、"))
			}
		}

		tags := make([]UnifiedSearchTag, 0, 3)
		if isEN {
			tags = append(tags, UnifiedSearchTag{Name: "Customer Site", Tone: "info"})
		} else {
			tags = append(tags, UnifiedSearchTag{Name: "客户站点", Tone: "info"})
		}
		if agg.overdueCount > 0 {
			lbl := "含 SLA 逾期"
			if isEN {
				lbl = "SLA Overdue"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "danger"})
		} else if agg.activeCount > 0 {
			lbl := "有进行中工单"
			if isEN {
				lbl = "Active Orders"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "warning"})
		} else {
			lbl := "已闭环"
			if isEN {
				lbl = "Closed"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "success"})
		}
		if isEN {
			tags = append(tags, UnifiedSearchTag{Name: fmt.Sprintf("%d orders", agg.orderCount), Tone: "muted"})
		} else {
			tags = append(tags, UnifiedSearchTag{Name: fmt.Sprintf("%d 笔工单", agg.orderCount), Tone: "muted"})
		}

		h := sha256.Sum256([]byte(agg.customerName + "\x00" + agg.siteName))
		siteID := "site:" + hex.EncodeToString(h[:6])

		candidates = append(candidates, searchCandidate{
			score:    score,
			sortTime: agg.latestTime,
			entry: UnifiedSearchEntry{
				ID:       siteID,
				Title:    compactPlainText(title, 120),
				Desc:     compactPlainText(strings.Join(descParts, " · "), 160),
				Activity: formatActivityTime(agg.latestUpdatedAt, agg.timezone, s.cfg.DefaultTimezone),
				Icon:     "",
				Tags:     clampTags(tags),
				Open: &UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":      "orders",
						"customer": agg.customerName,
						"site":     agg.siteName,
					},
				},
			},
		})
	}

	// 2. Search visible Service Reports
	repRows, err := s.db.QueryContext(ctx, `SELECT r.id, r.order_id, o.order_no, o.customer_name, o.site_name, o.equipment_code, o.timezone,
		r.version, r.revision_reason, r.status, r.snapshot_json, r.sha256, r.generated_by_name, r.generated_at
		FROM service_reports r JOIN service_orders o ON r.order_id = o.id WHERE `+scopeWhere+` ORDER BY r.generated_at DESC`, scopeArgs...)
	if err != nil {
		return nil, err
	}
	for repRows.Next() {
		var rID, orderID, orderNo, customerName, siteName, equipmentCode, tz string
		var version int
		var revisionReason, status, snapshotJSON, sha, genBy, genAt string
		if err := repRows.Scan(&rID, &orderID, &orderNo, &customerName, &siteName, &equipmentCode, &tz,
			&version, &revisionReason, &status, &snapshotJSON, &sha, &genBy, &genAt); err != nil {
			repRows.Close()
			return nil, err
		}

		summary := extractReportSummary(snapshotJSON)
		exactFields := []string{orderNo, equipmentCode}
		primaryFields := []string{orderNo, customerName, siteName, equipmentCode, summary}
		secondaryFields := []string{revisionReason, genBy, sha, "服务报告", "report"}

		score := scoreTokens(tokens, exactFields, primaryFields, secondaryFields)
		if score <= 0 {
			continue
		}

		title := fmt.Sprintf("%s v%d 服务报告", orderNo, version)
		if isEN {
			title = fmt.Sprintf("%s v%d Service Report", orderNo, version)
		}

		desc := summary
		if desc == "" {
			desc = strings.Join([]string{customerName, siteName, equipmentCode}, " · ")
		}

		tags := make([]UnifiedSearchTag, 0, 3)
		if isEN {
			tags = append(tags, UnifiedSearchTag{Name: "Report", Tone: "info"})
		} else {
			tags = append(tags, UnifiedSearchTag{Name: "服务报告", Tone: "info"})
		}
		switch status {
		case "signed":
			lbl := "已签收"
			if isEN {
				lbl = "Signed"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "success"})
		case "superseded":
			lbl := "已替代"
			if isEN {
				lbl = "Superseded"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "muted"})
		default:
			lbl := "草稿"
			if isEN {
				lbl = "Draft"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "warning"})
		}
		if equipmentCode != "" {
			tags = append(tags, UnifiedSearchTag{Name: equipmentCode, Tone: "muted"})
		}

		candidates = append(candidates, searchCandidate{
			score:    score - 5,
			sortTime: parseActivityTime(genAt),
			entry: UnifiedSearchEntry{
				ID:       "report:" + rID,
				Title:    compactPlainText(title, 120),
				Desc:     compactPlainText(desc, 160),
				Activity: formatActivityTime(genAt, tz, s.cfg.DefaultTimezone),
				Icon:     "",
				Tags:     clampTags(tags),
				Open: &UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"order_id":   orderID,
						"detail_tab": "reports",
						"report_id":  rID,
					},
				},
			},
		})
	}
	repRows.Close()

	// 3. Search visible Spare Parts / Material Usages (matched specifically on part code/name/notes)
	matRows, err := s.db.QueryContext(ctx, `SELECT m.id, t.order_id, o.order_no, o.customer_name, o.timezone,
		m.part_code, m.part_name, m.unit, m.authorized_qty, m.used_qty, m.remaining_qty, m.approval_status, m.notes, m.updated_at
		FROM material_usages m
		JOIN order_tasks t ON m.task_id = t.id
		JOIN service_orders o ON t.order_id = o.id
		WHERE `+scopeWhere+` ORDER BY m.updated_at DESC`, scopeArgs...)
	if err != nil {
		return nil, err
	}
	for matRows.Next() {
		var mID, orderID, orderNo, customerName, tz string
		var partCode, partName, unit, approvalStatus, notes, updatedAt string
		var authQty, usedQty, remQty float64
		if err := matRows.Scan(&mID, &orderID, &orderNo, &customerName, &tz,
			&partCode, &partName, &unit, &authQty, &usedQty, &remQty, &approvalStatus, &notes, &updatedAt); err != nil {
			matRows.Close()
			return nil, err
		}

		exactFields := []string{partCode, partName}
		primaryFields := []string{partCode, partName}
		secondaryFields := []string{notes}

		score := scoreTokens(tokens, exactFields, primaryFields, secondaryFields)
		if score <= 0 {
			continue
		}

		title := fmt.Sprintf("%s (%s)", partName, partCode)
		var desc string
		if isEN {
			desc = fmt.Sprintf("Order %s · %s · Auth %g / Used %g / Rem %g %s", orderNo, customerName, authQty, usedQty, remQty, unit)
		} else {
			desc = fmt.Sprintf("工单 %s · %s · 授权 %g / 已用 %g / 剩余 %g %s", orderNo, customerName, authQty, usedQty, remQty, unit)
		}
		if strings.TrimSpace(notes) != "" {
			desc += " · " + strings.TrimSpace(notes)
		}

		tags := make([]UnifiedSearchTag, 0, 3)
		if isEN {
			tags = append(tags, UnifiedSearchTag{Name: "Material", Tone: "info"})
		} else {
			tags = append(tags, UnifiedSearchTag{Name: "备件材料", Tone: "info"})
		}
		switch approvalStatus {
		case "pending_approval":
			lbl := "待审批"
			if isEN {
				lbl = "Pending Approval"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "warning"})
		case "approved":
			lbl := "已批准"
			if isEN {
				lbl = "Approved"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "success"})
		case "rejected":
			lbl := "已驳回"
			if isEN {
				lbl = "Rejected"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "danger"})
		default:
			lbl := "额度内"
			if isEN {
				lbl = "Within Quota"
			}
			tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "muted"})
		}
		if orderNo != "" {
			tags = append(tags, UnifiedSearchTag{Name: orderNo, Tone: "muted"})
		}

		candidates = append(candidates, searchCandidate{
			score:    score - 2,
			sortTime: parseActivityTime(updatedAt),
			entry: UnifiedSearchEntry{
				ID:       "material:" + mID,
				Title:    compactPlainText(title, 120),
				Desc:     compactPlainText(desc, 160),
				Activity: formatActivityTime(updatedAt, tz, s.cfg.DefaultTimezone),
				Icon:     "",
				Tags:     clampTags(tags),
				Open: &UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"order_id":   orderID,
						"detail_tab": "materials",
					},
				},
			},
		})
	}
	matRows.Close()

	// Deterministic sort by relevance DESC, activity time DESC, ID ASC
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].score != candidates[j].score {
			return candidates[i].score > candidates[j].score
		}
		if !candidates[i].sortTime.Equal(candidates[j].sortTime) {
			return candidates[i].sortTime.After(candidates[j].sortTime)
		}
		return candidates[i].entry.ID < candidates[j].entry.ID
	})

	// Deduplicate by ID
	deduped := make([]UnifiedSearchEntry, 0, len(candidates))
	seen := make(map[string]struct{}, len(candidates))
	for _, c := range candidates {
		if _, ok := seen[c.entry.ID]; ok {
			continue
		}
		seen[c.entry.ID] = struct{}{}
		deduped = append(deduped, c.entry)
	}

	if offset >= len(deduped) {
		return resp, nil
	}
	end := offset + limit
	if end < len(deduped) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(deduped)
	}
	resp.Entries = deduped[offset:end]
	return resp, nil
}

func tokenizeSearchTerm(raw string) []string {
	parts := strings.Fields(strings.ToLower(strings.TrimSpace(raw)))
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

func scoreTokens(tokens, exactFields, primaryFields, secondaryFields []string) int {
	total := 0
	for _, tok := range tokens {
		best := 0
		for _, f := range exactFields {
			fl := strings.ToLower(strings.TrimSpace(f))
			if fl == "" {
				continue
			}
			if fl == tok && 100 > best {
				best = 100
			} else if strings.HasPrefix(fl, tok) && 65 > best {
				best = 65
			}
		}
		for _, f := range primaryFields {
			fl := strings.ToLower(strings.TrimSpace(f))
			if fl == "" {
				continue
			}
			if fl == tok && 90 > best {
				best = 90
			} else if strings.HasPrefix(fl, tok) && 55 > best {
				best = 55
			} else if strings.Contains(fl, tok) && 35 > best {
				best = 35
			}
		}
		for _, f := range secondaryFields {
			fl := strings.ToLower(strings.TrimSpace(f))
			if fl == "" {
				continue
			}
			if strings.Contains(fl, tok) && 15 > best {
				best = 15
			}
		}
		if best == 0 {
			return 0
		}
		total += best
	}
	return total
}

func serviceTypeLabels(t string) (string, string) {
	switch t {
	case "install":
		return "安装", "Install"
	case "inspect":
		return "巡检", "Inspect"
	case "repair":
		return "维修", "Repair"
	case "followup":
		return "返工回访", "Follow-up"
	default:
		return "外勤工单", "Order"
	}
}

func orderStatusMeta(st string) (string, string, string) {
	switch st {
	case "draft":
		return "草稿", "Draft", "muted"
	case "assigned":
		return "已派工", "Assigned", "info"
	case "en_route":
		return "出发中", "En Route", "info"
	case "on_site":
		return "已到场", "On Site", "info"
	case "working":
		return "施工中", "Working", "info"
	case "pending_customer":
		return "待客户确认", "Pending Sign-off", "warning"
	case "completed":
		return "已完成", "Completed", "success"
	case "revisit_required":
		return "需返工", "Revisit Required", "danger"
	case "cancelled":
		return "已取消", "Cancelled", "muted"
	default:
		return st, st, "muted"
	}
}

func clampTags(tags []UnifiedSearchTag) []UnifiedSearchTag {
	if len(tags) == 0 {
		return []UnifiedSearchTag{}
	}
	valid := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}
	out := make([]UnifiedSearchTag, 0, 3)
	for _, t := range tags {
		name := strings.TrimSpace(t.Name)
		if name == "" {
			continue
		}
		tone := t.Tone
		if !valid[tone] {
			tone = "muted"
		}
		out = append(out, UnifiedSearchTag{Name: name, Tone: tone})
		if len(out) == 3 {
			break
		}
	}
	return out
}

func extractReportSummary(snapshotJSON string) string {
	var m map[string]any
	if err := json.Unmarshal([]byte(snapshotJSON), &m); err != nil {
		return ""
	}
	if v, ok := m["summary"].(string); ok {
		return strings.TrimSpace(v)
	}
	return ""
}

func compactPlainText(raw string, maxRunes int) string {
	s := strings.Join(strings.Fields(strings.TrimSpace(raw)), " ")
	if maxRunes <= 0 {
		return s
	}
	r := []rune(s)
	if len(r) <= maxRunes {
		return s
	}
	return string(r[:maxRunes-1]) + "…"
}

func parseActivityTime(raw string) time.Time {
	s := strings.TrimSpace(raw)
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02 15:04:05"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC()
		}
	}
	return time.Time{}
}

func formatActivityTime(raw, tzName, fallbackTZ string) string {
	t := parseActivityTime(raw)
	if t.IsZero() {
		return strings.TrimSpace(raw)
	}
	locName := strings.TrimSpace(tzName)
	if locName == "" {
		locName = strings.TrimSpace(fallbackTZ)
	}
	if locName != "" {
		if loc, err := time.LoadLocation(locName); err == nil {
			return t.In(loc).Format("2006-01-02 15:04:05")
		}
	}
	return t.Format("2006-01-02 15:04:05")
}
