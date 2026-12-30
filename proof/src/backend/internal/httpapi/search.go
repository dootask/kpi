package httpapi

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/dootask/proof/internal/auth"
	"github.com/dootask/proof/internal/model"
)

type rankedSearchEntry struct {
	priority int
	entry    model.UnifiedSearchEntry
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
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

	isEN := strings.HasPrefix(strings.ToLower(r.Header.Get("Accept-Language")), "en")

	resp := model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	hits, err := s.repo.SearchAccessible(u, term)
	if err != nil {
		writeRepoError(w, err)
		return
	}

	ranked := make([]rankedSearchEntry, 0, len(hits.Assets)+len(hits.Projects)+len(hits.Rounds)+len(hits.Annotations))

	// Assets (priority 1)
	for _, a := range hits.Assets {
		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{
			Name: proofMediaKindLabel(a.MediaKind, isEN),
			Tone: "info",
		})
		if stLabel, stTone := proofStatusLabel(a.Status, isEN); stLabel != "" {
			tags = append(tags, model.UnifiedSearchTag{Name: stLabel, Tone: stTone})
		}
		if a.ProjectName != "" && len(tags) < 3 {
			tags = append(tags, model.UnifiedSearchTag{Name: truncateRunes(a.ProjectName, 24), Tone: "muted"})
		}

		descParts := []string{}
		if a.Code != "" {
			descParts = append(descParts, a.Code)
		}
		if a.ProjectName != "" {
			descParts = append(descParts, a.ProjectName)
		}
		if a.LatestVersionNum > 0 {
			descParts = append(descParts, fmt.Sprintf("v%d", a.LatestVersionNum))
		}
		if a.OpenAnnotations > 0 {
			if isEN {
				descParts = append(descParts, fmt.Sprintf("%d open notes", a.OpenAnnotations))
			} else {
				descParts = append(descParts, fmt.Sprintf("%d 条待处理批注", a.OpenAnnotations))
			}
		}

		query := map[string]any{"asset_id": a.ID}
		if a.LatestVersionID != "" {
			query["version_id"] = a.LatestVersionID
		}
		ranked = append(ranked, rankedSearchEntry{
			priority: 1,
			entry: model.UnifiedSearchEntry{
				ID:       "asset:" + a.ID,
				Title:    a.Name,
				Desc:     strings.Join(descParts, " · "),
				Activity: a.UpdatedAt,
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key:   "home",
					Query: query,
				},
			},
		})
	}

	// Projects (priority 2)
	for _, p := range hits.Projects {
		tags := make([]model.UnifiedSearchTag, 0, 3)
		projTag := "审稿项目"
		if isEN {
			projTag = "Project"
		}
		tags = append(tags, model.UnifiedSearchTag{Name: projTag, Tone: "info"})
		if p.Code != "" {
			tags = append(tags, model.UnifiedSearchTag{Name: p.Code, Tone: "muted"})
		}
		if p.OpenRoundCount > 0 && len(tags) < 3 {
			lbl := fmt.Sprintf("%d 轮审稿中", p.OpenRoundCount)
			if isEN {
				lbl = fmt.Sprintf("%d Active Rounds", p.OpenRoundCount)
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "warning"})
		}
		desc := strings.TrimSpace(p.Description)
		if desc == "" {
			if isEN {
				desc = fmt.Sprintf("%s · %d assets", p.Code, p.AssetCount)
			} else {
				desc = fmt.Sprintf("%s · %d 件素材", p.Code, p.AssetCount)
			}
		}
		ranked = append(ranked, rankedSearchEntry{
			priority: 2,
			entry: model.UnifiedSearchEntry{
				ID:       "project:" + p.ID,
				Title:    p.Name,
				Desc:     truncateRunes(collapseSpaces(desc), 160),
				Activity: p.UpdatedAt,
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key:   "home",
					Query: map[string]any{"project_id": p.ID},
				},
			},
		})
	}

	// Review Rounds (priority 3)
	for _, rr := range hits.Rounds {
		tags := make([]model.UnifiedSearchTag, 0, 3)
		stageLabel := "内审轮次"
		if rr.Stage == model.VisibilityExternal {
			stageLabel = "外审轮次"
		}
		if isEN {
			if rr.Stage == model.VisibilityExternal {
				stageLabel = "External Round"
			} else {
				stageLabel = "Internal Round"
			}
		}
		tags = append(tags, model.UnifiedSearchTag{Name: stageLabel, Tone: "info"})
		if stLabel, stTone := proofStatusLabel(rr.Status, isEN); stLabel != "" {
			tags = append(tags, model.UnifiedSearchTag{Name: stLabel, Tone: stTone})
		}
		if rr.Code != "" && len(tags) < 3 {
			tags = append(tags, model.UnifiedSearchTag{Name: rr.Code, Tone: "muted"})
		}

		descParts := []string{}
		if rr.AssetName != "" {
			descParts = append(descParts, fmt.Sprintf("%s (v%d)", rr.AssetName, rr.VersionNum))
		}
		if strings.TrimSpace(rr.ExternalSummary) != "" {
			descParts = append(descParts, collapseSpaces(rr.ExternalSummary))
		} else if rr.ProjectName != "" {
			descParts = append(descParts, rr.ProjectName)
		}

		query := map[string]any{
			"asset_id":   rr.AssetID,
			"version_id": rr.VersionID,
			"round_id":   rr.ID,
		}
		ranked = append(ranked, rankedSearchEntry{
			priority: 3,
			entry: model.UnifiedSearchEntry{
				ID:       "round:" + rr.ID,
				Title:    rr.Name,
				Desc:     truncateRunes(strings.Join(descParts, " · "), 160),
				Activity: rr.UpdatedAt,
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key:   "home",
					Query: query,
				},
			},
		})
	}

	// Annotations (priority 4)
	for _, ann := range hits.Annotations {
		tags := make([]model.UnifiedSearchTag, 0, 3)
		annTag := "批注"
		if isEN {
			annTag = "Annotation"
		}
		tags = append(tags, model.UnifiedSearchTag{Name: annTag, Tone: "info"})
		if ann.IsBlocking && ann.Status == "open" {
			lbl := "阻断项"
			if isEN {
				lbl = "Blocking"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "danger"})
		} else if ann.Status == "resolved" {
			lbl := "已解决"
			if isEN {
				lbl = "Resolved"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "success"})
		} else {
			lbl := "待处理"
			if isEN {
				lbl = "Open"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "warning"})
		}
		if ann.Visibility == model.VisibilityInternal && len(tags) < 3 {
			lbl := "仅内部"
			if isEN {
				lbl = "Internal"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "muted"})
		}

		bodyLine := collapseSpaces(ann.Body)
		title := fmt.Sprintf("#%d %s", ann.Number, truncateRunes(bodyLine, 72))
		descParts := []string{}
		if ann.AssetName != "" {
			descParts = append(descParts, ann.AssetName)
		}
		if ann.ProjectName != "" {
			descParts = append(descParts, ann.ProjectName)
		}
		if ann.AuthorName != "" {
			descParts = append(descParts, ann.AuthorName)
		}
		ranked = append(ranked, rankedSearchEntry{
			priority: 4,
			entry: model.UnifiedSearchEntry{
				ID:       "annotation:" + ann.ID,
				Title:    title,
				Desc:     truncateRunes(strings.Join(descParts, " · "), 160),
				Activity: ann.UpdatedAt,
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"asset_id":      ann.AssetID,
						"version_id":    ann.VersionID,
						"annotation_id": ann.ID,
					},
				},
			},
		})
	}

	sort.Slice(ranked, func(i, j int) bool {
		if ranked[i].entry.Activity != ranked[j].entry.Activity {
			return ranked[i].entry.Activity > ranked[j].entry.Activity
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

func proofMediaKindLabel(kind string, isEN bool) string {
	switch kind {
	case model.MediaPDF:
		return "PDF"
	case model.MediaVideo:
		if isEN {
			return "Video"
		}
		return "视频"
	default:
		if isEN {
			return "Image"
		}
		return "图片"
	}
}

func proofStatusLabel(status string, isEN bool) (string, string) {
	switch status {
	case model.StatusInReview:
		if isEN {
			return "In Review", "warning"
		}
		return "审稿中", "warning"
	case model.StatusChangesRequested:
		if isEN {
			return "Changes Requested", "danger"
		}
		return "待修改", "danger"
	case model.StatusApproved:
		if isEN {
			return "Approved", "success"
		}
		return "已通过", "success"
	case model.StatusLocked:
		if isEN {
			return "Locked", "success"
		}
		return "已锁版", "success"
	case model.StatusReady:
		if isEN {
			return "Ready", "muted"
		}
		return "就绪", "muted"
	default:
		return "", "muted"
	}
}

func collapseSpaces(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

func truncateRunes(s string, maxLen int) string {
	if maxLen <= 0 {
		return ""
	}
	rs := []rune(s)
	if len(rs) <= maxLen {
		return s
	}
	if maxLen <= 1 {
		return string(rs[:maxLen])
	}
	return string(rs[:maxLen-1]) + "…"
}
