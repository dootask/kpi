package service

import (
	"strconv"
	"strings"

	"github.com/dootask/feeds/internal/model"
)

func containsFoldAny(needle string, fields ...string) bool {
	if needle == "" {
		return false
	}
	for _, f := range fields {
		if f != "" && strings.Contains(strings.ToLower(f), needle) {
			return true
		}
	}
	return false
}

func joinNonEmpty(sep string, parts ...string) string {
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if s := strings.TrimSpace(p); s != "" {
			out = append(out, s)
		}
	}
	return strings.Join(out, sep)
}

func truncateRunes(s string, maxRunes int) string {
	s = strings.TrimSpace(s)
	r := []rune(s)
	if len(r) <= maxRunes {
		return s
	}
	return string(r[:maxRunes]) + "…"
}

func (s *Service) searchVisibleEntries(u *model.User, term string, maxRows int) ([]model.Entry, error) {
	ids, _, err := s.visibleChannelIDs(u)
	if err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return []model.Entry{}, nil
	}

	placeholders := strings.TrimRight(strings.Repeat("?,", len(ids)), ",")
	like := "%" + strings.TrimSpace(term) + "%"

	args := make([]any, 0, len(ids)+10)
	args = append(args, u.ID) // LEFT JOIN read_marks
	args = append(args, u.ID) // src.owner_user_id
	for _, cid := range ids {
		args = append(args, cid)
	}
	args = append(args, like, like, like, like, like, like, like, maxRows)

	query := `SELECT e.id, e.source_id, src.title, src.scope, e.channel_id, c.name, e.cluster_id, cls.source_count,
	                 e.guid, e.canonical_url, e.title, e.author, e.summary_text, e.sanitized_html, e.language,
	                 e.published_at, e.fetched_at, e.updated_at, e.revision_count, e.revision_diff_json, e.is_historical_recovery,
	                 COALESCE(rm.is_read, 0), COALESCE(rm.is_starred, 0), COALESCE(rm.note, ''), COALESCE(rm.read_at, ''), COALESCE(rm.starred_at, ''),
	                 COALESCE(t.status, 'pending'), COALESCE(t.assignee_id, 0), COALESCE(t.assignee_name, ''), COALESCE(t.assignee_avatar, ''),
	                 COALESCE(t.priority, 'normal'), COALESCE(t.note, ''), COALESCE(t.linked_task_id, 0), COALESCE(t.linked_task_name, ''),
	                 COALESCE(t.approved_for_public, 0), COALESCE(t.approved_title, ''), COALESCE(t.approved_by, 0),
	                 COALESCE(t.approved_by_name, ''), COALESCE(t.approved_at, ''), COALESCE(t.version, 1),
	                 COALESCE(t.updated_by, 0), COALESCE(t.updated_by_name, ''), COALESCE(t.updated_at, '')
	          FROM entries e
	          JOIN sources src ON src.id = e.source_id
	          JOIN channels c ON c.id = e.channel_id
	          JOIN clusters cls ON cls.id = e.cluster_id
	          LEFT JOIN read_marks rm ON rm.entry_id = e.id AND rm.user_id = ?
	          LEFT JOIN triage t ON t.entry_id = e.id
	          WHERE (src.scope = 'public_team' OR src.owner_user_id = ?)
	            AND e.channel_id IN (` + placeholders + `)
	            AND (
	              e.title LIKE ? OR e.summary_text LIKE ? OR e.author LIKE ?
	              OR src.title LIKE ? OR c.name LIKE ?
	              OR COALESCE(t.note, '') LIKE ? OR COALESCE(rm.note, '') LIKE ?
	            )
	          ORDER BY e.published_at DESC, e.created_at DESC
	          LIMIT ?`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]model.Entry, 0)
	for rows.Next() {
		ent, err := scanEntryRow(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, ent)
	}
	return items, nil
}

func (s *Service) UnifiedSearch(u *model.User, term string, limit, offset int, isEN bool) (*model.UnifiedSearchResponse, error) {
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
		Cursor:      nil,
	}
	trimmed := strings.TrimSpace(term)
	if trimmed == "" {
		return resp, nil
	}
	needle := strings.ToLower(trimmed)

	all := make([]model.UnifiedSearchEntry, 0, 16)

	// 1. Subscribed Entries (strictly filtered by visible channels & private source ownership)
	if entries, err := s.searchVisibleEntries(u, trimmed, 200); err == nil {
		for _, e := range entries {
			tags := make([]model.UnifiedSearchTag, 0, 3)
			if e.SourceTitle != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: e.SourceTitle, Tone: "info"})
			}
			switch e.Triage.Priority {
			case "urgent":
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Urgent", Tone: "danger"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "紧急", Tone: "danger"})
				}
			case "high":
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "High", Tone: "warning"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "高优", Tone: "warning"})
				}
			default:
				if e.IsStarred {
					if isEN {
						tags = append(tags, model.UnifiedSearchTag{Name: "Starred", Tone: "success"})
					} else {
						tags = append(tags, model.UnifiedSearchTag{Name: "已收藏", Tone: "success"})
					}
				} else if !e.IsRead {
					if isEN {
						tags = append(tags, model.UnifiedSearchTag{Name: "Unread", Tone: "info"})
					} else {
						tags = append(tags, model.UnifiedSearchTag{Name: "未读", Tone: "info"})
					}
				}
			}
			if len(tags) < 3 && e.ChannelName != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: e.ChannelName, Tone: "muted"})
			}

			desc := strings.TrimSpace(e.SummaryText)
			if desc == "" {
				desc = joinNonEmpty(" · ", e.Author, e.SourceTitle)
			}
			activity := e.PublishedAt
			if activity == "" {
				activity = e.UpdatedAt
			}
			all = append(all, model.UnifiedSearchEntry{
				ID:       e.ID,
				Title:    e.Title,
				Desc:     truncateRunes(desc, 160),
				Activity: activity,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":        "reader",
						"entry_id":   e.ID,
						"channel_id": e.ChannelID,
					},
				},
			})
		}
	}

	// 2. Feed Sources (strictly visibility-filtered via ListSources)
	if sources, err := s.ListSources(u, "", ""); err == nil {
		for _, src := range sources {
			matched := containsFoldAny(needle, src.Title, src.FeedURL, src.SiteURL, src.ChannelName) ||
				containsFoldAny(needle, src.Tags...)
			if !matched {
				continue
			}
			tags := make([]model.UnifiedSearchTag, 0, 3)
			if isEN {
				tags = append(tags, model.UnifiedSearchTag{Name: "Feed Source", Tone: "info"})
			} else {
				tags = append(tags, model.UnifiedSearchTag{Name: "订阅源", Tone: "info"})
			}
			switch src.Status {
			case "active":
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Active", Tone: "success"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "正常", Tone: "success"})
				}
			case "backoff":
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Backoff", Tone: "warning"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "退避中", Tone: "warning"})
				}
			case "paused":
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Paused", Tone: "danger"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "已暂停", Tone: "danger"})
				}
			default:
				tags = append(tags, model.UnifiedSearchTag{Name: src.Status, Tone: "muted"})
			}
			if src.ChannelName != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: src.ChannelName, Tone: "muted"})
			}

			activity := src.LastSuccessAt
			if activity == "" {
				activity = src.UpdatedAt
			}
			all = append(all, model.UnifiedSearchEntry{
				ID:       src.ID,
				Title:    src.Title,
				Desc:     truncateRunes(joinNonEmpty(" · ", src.ChannelName, src.FeedURL), 160),
				Activity: activity,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":        "reader",
						"channel_id": src.ChannelID,
						"source_id":  src.ID,
					},
				},
			})
		}
	}

	// 3. Channels (strictly visibility-filtered via ListChannels)
	if channels, err := s.ListChannels(u); err == nil {
		for _, ch := range channels {
			if !containsFoldAny(needle, ch.Name, ch.Code, ch.Description, ch.DepartmentName) {
				continue
			}
			tags := make([]model.UnifiedSearchTag, 0, 3)
			if isEN {
				tags = append(tags, model.UnifiedSearchTag{Name: "Channel", Tone: "info"})
			} else {
				tags = append(tags, model.UnifiedSearchTag{Name: "频道", Tone: "info"})
			}
			switch ch.Visibility {
			case "team":
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Team", Tone: "success"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "团队", Tone: "success"})
				}
			case "department":
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Department", Tone: "info"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "部门", Tone: "info"})
				}
			default:
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Personal", Tone: "muted"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "个人", Tone: "muted"})
				}
			}

			desc := strings.TrimSpace(ch.Description)
			if desc == "" {
				desc = ch.Code
			}
			all = append(all, model.UnifiedSearchEntry{
				ID:       ch.ID,
				Title:    ch.Name,
				Desc:     truncateRunes(desc, 160),
				Activity: ch.UpdatedAt,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":        "reader",
						"channel_id": ch.ID,
					},
				},
			})
		}
	}

	if offset >= len(all) {
		return resp, nil
	}
	end := offset + limit
	if end < len(all) {
		resp.IsPaginated = true
		next := strconv.Itoa(end)
		resp.Cursor = &next
	} else {
		end = len(all)
	}
	resp.Entries = all[offset:end]
	return resp, nil
}
