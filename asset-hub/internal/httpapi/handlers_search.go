package httpapi

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/dootask/asset-hub/internal/auth"
	"github.com/dootask/asset-hub/internal/model"
)

type unifiedRankedEntry struct {
	priority int
	activity string
	entry    model.UnifiedSearchEntry
}

func normalizeSearchActivity(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if len(s) == 19 && s[10] == ' ' {
		return s[:10] + "T" + s[11:] + "Z"
	}
	return s
}

func joinSearchDesc(parts []string, maxRunes int) string {
	cleaned := make([]string, 0, len(parts))
	seen := make(map[string]bool, len(parts))
	for _, p := range parts {
		s := strings.TrimSpace(p)
		if s == "" || seen[s] {
			continue
		}
		seen[s] = true
		cleaned = append(cleaned, s)
	}
	joined := strings.Join(cleaned, " · ")
	runes := []rune(joined)
	if maxRunes > 0 && len(runes) > maxRunes {
		return string(runes[:maxRunes-1]) + "…"
	}
	return joined
}

func assetStatusTag(status string, isEN bool) model.UnifiedSearchTag {
	label := status
	if pair, ok := model.AssetStatusLabels[status]; ok {
		if isEN {
			label = pair[0]
		} else {
			label = pair[1]
		}
	}
	tone := "muted"
	switch status {
	case "in-use":
		tone = "success"
	case "idle":
		tone = "info"
	case "pending", "maintenance":
		tone = "warning"
	case "retired":
		tone = "muted"
	}
	return model.UnifiedSearchTag{Name: label, Tone: tone}
}

func consumableStatusTag(status string, isEN bool) model.UnifiedSearchTag {
	label := status
	if pair, ok := model.ConsumableStatusLabels[status]; ok {
		if isEN {
			label = pair[0]
		} else {
			label = pair[1]
		}
	}
	tone := "muted"
	switch status {
	case "in-stock":
		tone = "success"
	case "reserved":
		tone = "info"
	case "low-stock":
		tone = "warning"
	case "out-of-stock":
		tone = "danger"
	case "archived":
		tone = "muted"
	}
	return model.UnifiedSearchTag{Name: label, Tone: tone}
}

func approvalStatusTag(status string, isEN bool) model.UnifiedSearchTag {
	switch status {
	case "pending":
		if isEN {
			return model.UnifiedSearchTag{Name: "Pending", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "待审批", Tone: "warning"}
	case "approved":
		if isEN {
			return model.UnifiedSearchTag{Name: "Approved", Tone: "success"}
		}
		return model.UnifiedSearchTag{Name: "已通过", Tone: "success"}
	case "rejected":
		if isEN {
			return model.UnifiedSearchTag{Name: "Rejected", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "已驳回", Tone: "danger"}
	case "cancelled":
		if isEN {
			return model.UnifiedSearchTag{Name: "Cancelled", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "已撤销", Tone: "muted"}
	default:
		return model.UnifiedSearchTag{Name: status, Tone: "muted"}
	}
}

func approvalTypeLabel(t, labelZh, labelEn string, isEN bool) string {
	if isEN {
		if strings.TrimSpace(labelEn) != "" {
			return strings.TrimSpace(labelEn)
		}
		switch t {
		case "purchase":
			return "Purchase"
		case "inbound":
			return "Inbound"
		case "receive":
			return "Receive"
		case "borrow":
			return "Borrow"
		case "return":
			return "Return"
		case "maintenance":
			return "Maintenance"
		case "dispose":
			return "Dispose"
		case "outbound":
			return "Outbound"
		case "reserve":
			return "Reserve"
		case "release":
			return "Release"
		case "adjust":
			return "Adjust"
		default:
			return "Approval"
		}
	}
	if strings.TrimSpace(labelZh) != "" {
		return strings.TrimSpace(labelZh)
	}
	switch t {
	case "purchase":
		return "采购"
	case "inbound":
		return "入库"
	case "receive":
		return "领用"
	case "borrow":
		return "借用"
	case "return":
		return "归还"
	case "maintenance":
		return "维护"
	case "dispose":
		return "报废"
	case "outbound":
		return "出库"
	case "reserve":
		return "预留"
	case "release":
		return "释放预留"
	case "adjust":
		return "库存调整"
	default:
		return "审批单"
	}
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if user == nil {
		writeError(w, http.StatusUnauthorized, "UNAUTHORIZED", "缺少用户身份信息，请在工作台中打开资产管理。")
		return
	}

	q := r.URL.Query()
	term := strings.TrimSpace(q.Get("term"))
	if term == "" {
		term = strings.TrimSpace(q.Get("q"))
	}

	limit := 10
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}

	offset := 0
	if raw := strings.TrimSpace(q.Get("cursor")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}

	isEN := strings.HasPrefix(strings.ToLower(strings.TrimSpace(r.Header.Get("Accept-Language"))), "en")

	w.Header().Set("Cache-Control", "no-store")
	resp := model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	assets, err := s.store.SearchAssetsForUnified(term)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SEARCH_FAILED", err.Error())
		return
	}
	consumables, err := s.store.SearchConsumablesForUnified(term)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SEARCH_FAILED", err.Error())
		return
	}
	approvals, err := s.store.SearchApprovalsForUnified(term, user.ID, s.auth.IsAdmin(user))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SEARCH_FAILED", err.Error())
		return
	}

	ranked := make([]unifiedRankedEntry, 0, len(assets)+len(consumables)+len(approvals))

	for _, a := range assets {
		entityLabel := "资产"
		catLabel := a.CategoryLabelZh
		if isEN {
			entityLabel = "Asset"
			catLabel = a.CategoryLabelEn
		}
		if catLabel == "" {
			catLabel = a.Category
		}
		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{Name: entityLabel, Tone: "info"})
		tags = append(tags, assetStatusTag(a.Status, isEN))
		if catLabel != "" && len(tags) < 3 {
			tags = append(tags, model.UnifiedSearchTag{Name: catLabel, Tone: "muted"})
		}

		noOrID := a.AssetNo
		if noOrID == "" {
			noOrID = a.ID
		}
		act := normalizeSearchActivity(a.UpdatedAt)
		ranked = append(ranked, unifiedRankedEntry{
			priority: 0,
			activity: act,
			entry: model.UnifiedSearchEntry{
				ID:       "asset:" + a.ID,
				Title:    a.Name,
				Desc:     joinSearchDesc([]string{noOrID, a.SpecModel, a.Owner, a.Location, a.Note}, 160),
				Activity: act,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key:   "home",
					Query: map[string]any{"asset": a.ID},
				},
			},
		})
	}

	for _, co := range consumables {
		entityLabel := "耗材"
		catLabel := co.CategoryLabelZh
		if isEN {
			entityLabel = "Consumable"
			catLabel = co.CategoryLabelEn
		}
		if catLabel == "" {
			catLabel = co.Category
		}
		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{Name: entityLabel, Tone: "info"})
		tags = append(tags, consumableStatusTag(co.Status, isEN))
		if catLabel != "" && len(tags) < 3 {
			tags = append(tags, model.UnifiedSearchTag{Name: catLabel, Tone: "muted"})
		}

		noOrID := co.ConsumableNo
		if noOrID == "" {
			noOrID = co.ID
		}
		stockText := fmt.Sprintf("%d %s", co.Quantity, co.Unit)
		act := normalizeSearchActivity(co.UpdatedAt)
		ranked = append(ranked, unifiedRankedEntry{
			priority: 1,
			activity: act,
			entry: model.UnifiedSearchEntry{
				ID:       "consumable:" + co.ID,
				Title:    co.Name,
				Desc:     joinSearchDesc([]string{noOrID, co.SpecModel, stockText, co.Keeper, co.Location, co.Description}, 160),
				Activity: act,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key:   "home",
					Query: map[string]any{"consumable": co.ID},
				},
			},
		})
	}

	for _, ap := range approvals {
		typeTag := approvalTypeLabel(ap.Type, ap.TypeLabelZh, ap.TypeLabelEn, isEN)
		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{Name: typeTag, Tone: "info"})
		tags = append(tags, approvalStatusTag(ap.Status, isEN))
		refTag := ap.AssetNo
		if refTag == "" {
			refTag = ap.ConsumableNo
		}
		if refTag != "" && len(tags) < 3 {
			tags = append(tags, model.UnifiedSearchTag{Name: refTag, Tone: "muted"})
		}

		linkedName := ap.AssetName
		if linkedName == "" {
			linkedName = ap.ConsumableName
		}
		act := normalizeSearchActivity(ap.UpdatedAt)
		ranked = append(ranked, unifiedRankedEntry{
			priority: 2,
			activity: act,
			entry: model.UnifiedSearchEntry{
				ID:       "approval:" + ap.ID,
				Title:    ap.Title,
				Desc:     joinSearchDesc([]string{ap.ID, linkedName, ap.ApplicantName, ap.Reason}, 160),
				Activity: act,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key:   "home",
					Query: map[string]any{"approval": ap.ID},
				},
			},
		})
	}

	sort.Slice(ranked, func(i, j int) bool {
		if ranked[i].activity != ranked[j].activity {
			return ranked[i].activity > ranked[j].activity
		}
		if ranked[i].priority != ranked[j].priority {
			return ranked[i].priority < ranked[j].priority
		}
		return ranked[i].entry.ID < ranked[j].entry.ID
	})

	if offset >= len(ranked) {
		writeJSON(w, http.StatusOK, resp)
		return
	}
	end := offset + limit
	if end < len(ranked) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(ranked)
	}

	for _, item := range ranked[offset:end] {
		resp.Entries = append(resp.Entries, item.entry)
	}
	writeJSON(w, http.StatusOK, resp)
}
