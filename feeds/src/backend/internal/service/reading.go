package service

import (
	"bytes"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/dootask/feeds/internal/model"
)

type EntryQuery struct {
	ChannelID    string
	SourceID     string
	ClusterID    string
	UnreadOnly   bool
	StarredOnly  bool
	TriageStatus string // all | pending | claimed | followed | ignored
	Priority     string // all | normal | high | urgent
	AssigneeID   int64
	PublicOnly   bool
	Language     string
	Query        string
	DateFrom     string
	DateTo       string
	Sort         string // newest | oldest
	Limit        int
	Offset       int
}

type EntryListResponse struct {
	Items      []model.Entry `json:"items"`
	Total      int           `json:"total"`
	Unread     int           `json:"unread"`
	Limit      int           `json:"limit"`
	Offset     int           `json:"offset"`
}

func (s *Service) visibleChannelIDs(u *model.User) ([]string, map[string]bool, error) {
	channels, err := s.ListChannels(u)
	if err != nil {
		return nil, nil, err
	}
	ids := make([]string, 0, len(channels))
	m := make(map[string]bool, len(channels))
	for _, c := range channels {
		ids = append(ids, c.ID)
		m[c.ID] = true
	}
	return ids, m, nil
}

func (s *Service) ListEntries(u *model.User, q EntryQuery) (*EntryListResponse, error) {
	ids, allowed, err := s.visibleChannelIDs(u)
	if err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return &EntryListResponse{Items: []model.Entry{}, Total: 0, Limit: q.Limit, Offset: q.Offset}, nil
	}

	limit := q.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	offset := q.Offset
	if offset < 0 {
		offset = 0
	}

	whereParts := []string{
		`(src.scope = 'public_team' OR src.owner_user_id = ?)`,
	}
	args := []any{u.ID}

	if q.ChannelID != "" && q.ChannelID != "all" {
		if !allowed[q.ChannelID] {
			return &EntryListResponse{Items: []model.Entry{}, Total: 0, Limit: limit, Offset: offset}, nil
		}
		whereParts = append(whereParts, `e.channel_id = ?`)
		args = append(args, q.ChannelID)
	} else {
		placeholders := strings.Repeat("?,", len(ids))
		placeholders = strings.TrimRight(placeholders, ",")
		whereParts = append(whereParts, `e.channel_id IN (`+placeholders+`)`)
		for _, cid := range ids {
			args = append(args, cid)
		}
	}

	if q.SourceID != "" && q.SourceID != "all" {
		whereParts = append(whereParts, `e.source_id = ?`)
		args = append(args, q.SourceID)
	}
	if q.ClusterID != "" {
		whereParts = append(whereParts, `e.cluster_id = ?`)
		args = append(args, q.ClusterID)
	}
	if q.UnreadOnly {
		whereParts = append(whereParts, `COALESCE(rm.is_read, 0) = 0`)
	}
	if q.StarredOnly {
		whereParts = append(whereParts, `COALESCE(rm.is_starred, 0) = 1`)
	}
	if q.TriageStatus != "" && q.TriageStatus != "all" {
		whereParts = append(whereParts, `COALESCE(t.status, 'pending') = ?`)
		args = append(args, q.TriageStatus)
	}
	if q.Priority != "" && q.Priority != "all" {
		whereParts = append(whereParts, `COALESCE(t.priority, 'normal') = ?`)
		args = append(args, q.Priority)
	}
	if q.AssigneeID > 0 {
		whereParts = append(whereParts, `COALESCE(t.assignee_id, 0) = ?`)
		args = append(args, q.AssigneeID)
	}
	if q.PublicOnly {
		whereParts = append(whereParts, `COALESCE(t.approved_for_public, 0) = 1 AND src.scope = 'public_team'`)
	}
	if q.Language != "" && q.Language != "all" {
		whereParts = append(whereParts, `LOWER(e.language) = LOWER(?)`)
		args = append(args, q.Language)
	}
	if strings.TrimSpace(q.Query) != "" {
		like := "%" + strings.TrimSpace(q.Query) + "%"
		whereParts = append(whereParts, `(e.title LIKE ? OR e.summary_text LIKE ? OR src.title LIKE ? OR COALESCE(t.note, '') LIKE ?)`)
		args = append(args, like, like, like, like)
	}
	if q.DateFrom != "" {
		whereParts = append(whereParts, `e.published_at >= ?`)
		args = append(args, q.DateFrom)
	}
	if q.DateTo != "" {
		dateTo := q.DateTo
		if len(dateTo) == 10 {
			dateTo += "T23:59:59Z"
		}
		whereParts = append(whereParts, `e.published_at <= ?`)
		args = append(args, dateTo)
	}

	whereSQL := strings.Join(whereParts, " AND ")
	fromSQL := `FROM entries e
	            JOIN sources src ON src.id = e.source_id
	            JOIN channels c ON c.id = e.channel_id
	            JOIN clusters cls ON cls.id = e.cluster_id
	            LEFT JOIN read_marks rm ON rm.entry_id = e.id AND rm.user_id = ?
	            LEFT JOIN triage t ON t.entry_id = e.id`

	countArgs := append([]any{u.ID}, args...)
	var total, unread int
	_ = s.db.QueryRow(
		`SELECT COUNT(*), SUM(CASE WHEN COALESCE(rm.is_read, 0) = 0 THEN 1 ELSE 0 END) `+fromSQL+` WHERE `+whereSQL,
		countArgs...,
	).Scan(&total, &unread)

	orderBy := `e.published_at DESC, e.created_at DESC`
	if q.Sort == "oldest" {
		orderBy = `e.published_at ASC, e.created_at ASC`
	}

	selectSQL := `SELECT e.id, e.source_id, src.title, src.scope, e.channel_id, c.name, e.cluster_id, cls.source_count,
	                     e.guid, e.canonical_url, e.title, e.author, e.summary_text, e.sanitized_html, e.language,
	                     e.published_at, e.fetched_at, e.updated_at, e.revision_count, e.revision_diff_json, e.is_historical_recovery,
	                     COALESCE(rm.is_read, 0), COALESCE(rm.is_starred, 0), COALESCE(rm.note, ''), COALESCE(rm.read_at, ''), COALESCE(rm.starred_at, ''),
	                     COALESCE(t.status, 'pending'), COALESCE(t.assignee_id, 0), COALESCE(t.assignee_name, ''), COALESCE(t.assignee_avatar, ''),
	                     COALESCE(t.priority, 'normal'), COALESCE(t.note, ''), COALESCE(t.linked_task_id, 0), COALESCE(t.linked_task_name, ''),
	                     COALESCE(t.approved_for_public, 0), COALESCE(t.approved_title, ''), COALESCE(t.approved_by, 0),
	                     COALESCE(t.approved_by_name, ''), COALESCE(t.approved_at, ''), COALESCE(t.version, 1),
	                     COALESCE(t.updated_by, 0), COALESCE(t.updated_by_name, ''), COALESCE(t.updated_at, '') ` +
		fromSQL + ` WHERE ` + whereSQL + ` ORDER BY ` + orderBy + ` LIMIT ? OFFSET ?`

	selectArgs := append([]any{u.ID}, args...)
	selectArgs = append(selectArgs, limit, offset)

	rows, err := s.db.Query(selectSQL, selectArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]model.Entry, 0)
	clusterIDsToHydrate := make(map[string]bool)
	for rows.Next() {
		ent, err := scanEntryRow(rows)
		if err != nil {
			return nil, err
		}
		if ent.ClusterSize > 1 {
			clusterIDsToHydrate[ent.ClusterID] = true
		}
		items = append(items, ent)
	}
	_ = rows.Close()

	// Hydrate cluster source attributions for multi-source clusters so UI can show switcher immediately
	if len(clusterIDsToHydrate) > 0 {
		clusterMap := make(map[string][]model.ClusterAttribution)
		for cid := range clusterIDsToHydrate {
			attrs, err := s.getClusterAttributions(u, cid)
			if err == nil {
				clusterMap[cid] = attrs
			}
		}
		for i := range items {
			if attrs, ok := clusterMap[items[i].ClusterID]; ok {
				items[i].ClusterSources = attrs
				items[i].ClusterSize = len(attrs)
			}
		}
	}

	return &EntryListResponse{
		Items:  items,
		Total:  total,
		Unread: unread,
		Limit:  limit,
		Offset: offset,
	}, nil
}

func scanEntryRow(scanner interface{ Scan(dest ...any) error }) (model.Entry, error) {
	var ent model.Entry
	var revDiffJSON string
	var isHist, isRead, isStarred, approvedPub int
	err := scanner.Scan(
		&ent.ID, &ent.SourceID, &ent.SourceTitle, &ent.SourceScope, &ent.ChannelID, &ent.ChannelName,
		&ent.ClusterID, &ent.ClusterSize, &ent.GUID, &ent.CanonicalURL, &ent.Title, &ent.Author,
		&ent.SummaryText, &ent.SanitizedHTML, &ent.Language, &ent.PublishedAt, &ent.FetchedAt, &ent.UpdatedAt,
		&ent.RevisionCount, &revDiffJSON, &isHist,
		&isRead, &isStarred, &ent.PersonalNote, &ent.ReadAt, &ent.StarredAt,
		&ent.Triage.Status, &ent.Triage.AssigneeID, &ent.Triage.AssigneeName, &ent.Triage.AssigneeAvatar,
		&ent.Triage.Priority, &ent.Triage.Note, &ent.Triage.LinkedTaskID, &ent.Triage.LinkedTaskName,
		&approvedPub, &ent.Triage.ApprovedTitle, &ent.Triage.ApprovedBy,
		&ent.Triage.ApprovedByName, &ent.Triage.ApprovedAt, &ent.Triage.Version,
		&ent.Triage.UpdatedBy, &ent.Triage.UpdatedByName, &ent.Triage.UpdatedAt,
	)
	if err != nil {
		return ent, err
	}
	ent.IsHistoricalRecovery = isHist == 1
	ent.IsRead = isRead == 1
	ent.IsStarred = isStarred == 1
	ent.Triage.ApprovedForPublic = approvedPub == 1
	if strings.TrimSpace(revDiffJSON) != "" {
		var diff model.RevisionDiff
		if json.Unmarshal([]byte(revDiffJSON), &diff) == nil {
			ent.RevisionDiff = &diff
		}
	}
	return ent, nil
}

func (s *Service) getClusterAttributions(u *model.User, clusterID string) ([]model.ClusterAttribution, error) {
	rows, err := s.db.Query(
		`SELECT e.id, e.source_id, src.title, e.title, e.canonical_url, e.published_at
		 FROM entries e
		 JOIN sources src ON src.id = e.source_id
		 WHERE e.cluster_id = ? AND (src.scope = 'public_team' OR src.owner_user_id = ?)
		 ORDER BY e.published_at ASC`,
		clusterID, u.ID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []model.ClusterAttribution
	for rows.Next() {
		var a model.ClusterAttribution
		if err := rows.Scan(&a.EntryID, &a.SourceID, &a.SourceTitle, &a.Title, &a.URL, &a.PublishedAt); err == nil {
			out = append(out, a)
		}
	}
	if out == nil {
		out = []model.ClusterAttribution{}
	}
	return out, nil
}

func (s *Service) GetEntry(u *model.User, entryID string) (*model.Entry, error) {
	row := s.db.QueryRow(
		`SELECT e.id, e.source_id, src.title, src.scope, e.channel_id, c.name, e.cluster_id, cls.source_count,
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
		 WHERE e.id = ?`,
		u.ID, entryID,
	)
	ent, err := scanEntryRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	ch, err := s.getChannelByID(ent.ChannelID)
	if err != nil || !s.CanViewChannel(u, ch) {
		return nil, ErrForbidden
	}
	if ent.SourceScope == "private_personal" {
		src, _ := s.getSourceByID(ent.SourceID)
		if src == nil || src.OwnerUserID != u.ID {
			return nil, ErrForbidden
		}
	}
	attrs, _ := s.getClusterAttributions(u, ent.ClusterID)
	ent.ClusterSources = attrs
	if len(attrs) > 0 {
		ent.ClusterSize = len(attrs)
	}
	return &ent, nil
}

func (s *Service) GetClusterSources(u *model.User, clusterID string) ([]model.ClusterAttribution, error) {
	var channelID string
	if err := s.db.QueryRow(`SELECT channel_id FROM clusters WHERE id = ?`, clusterID).Scan(&channelID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	ch, err := s.getChannelByID(channelID)
	if err != nil || !s.CanViewChannel(u, ch) {
		return nil, ErrForbidden
	}
	return s.getClusterAttributions(u, clusterID)
}

// ---------- Personal Reading Marks (strictly isolated per user_id) ----------

func (s *Service) SetRead(u *model.User, entryID string, isRead bool) (*model.Entry, error) {
	if _, err := s.GetEntry(u, entryID); err != nil {
		return nil, err
	}
	now := nowISO(s.Now())
	readAt := ""
	if isRead {
		readAt = now
	}
	_, err := s.db.Exec(
		`INSERT INTO read_marks(user_id, entry_id, is_read, read_at, updated_at)
		 VALUES(?, ?, ?, ?, ?)
		 ON CONFLICT(user_id, entry_id) DO UPDATE SET is_read = excluded.is_read, read_at = excluded.read_at, updated_at = excluded.updated_at`,
		u.ID, entryID, boolToInt(isRead), readAt, now,
	)
	if err != nil {
		return nil, err
	}
	return s.GetEntry(u, entryID)
}

func (s *Service) SetStarred(u *model.User, entryID string, isStarred bool) (*model.Entry, error) {
	if _, err := s.GetEntry(u, entryID); err != nil {
		return nil, err
	}
	now := nowISO(s.Now())
	starredAt := ""
	if isStarred {
		starredAt = now
	}
	_, err := s.db.Exec(
		`INSERT INTO read_marks(user_id, entry_id, is_starred, starred_at, updated_at)
		 VALUES(?, ?, ?, ?, ?)
		 ON CONFLICT(user_id, entry_id) DO UPDATE SET is_starred = excluded.is_starred, starred_at = excluded.starred_at, updated_at = excluded.updated_at`,
		u.ID, entryID, boolToInt(isStarred), starredAt, now,
	)
	if err != nil {
		return nil, err
	}
	return s.GetEntry(u, entryID)
}

func (s *Service) SetPersonalNote(u *model.User, entryID string, note string) (*model.Entry, error) {
	if _, err := s.GetEntry(u, entryID); err != nil {
		return nil, err
	}
	now := nowISO(s.Now())
	_, err := s.db.Exec(
		`INSERT INTO read_marks(user_id, entry_id, note, updated_at)
		 VALUES(?, ?, ?, ?)
		 ON CONFLICT(user_id, entry_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
		u.ID, entryID, strings.TrimSpace(note), now,
	)
	if err != nil {
		return nil, err
	}
	return s.GetEntry(u, entryID)
}

type MarkAllReadInput struct {
	ChannelID  string `json:"channel_id"`
	SourceID   string `json:"source_id"`
	BeforeDate string `json:"before_date"` // YYYY-MM-DD or RFC3339
}

func (s *Service) MarkAllRead(u *model.User, in MarkAllReadInput) (int, error) {
	ids, allowed, err := s.visibleChannelIDs(u)
	if err != nil || len(ids) == 0 {
		return 0, err
	}
	whereParts := []string{`(src.scope = 'public_team' OR src.owner_user_id = ?)`}
	args := []any{u.ID}

	if in.ChannelID != "" && in.ChannelID != "all" {
		if !allowed[in.ChannelID] {
			return 0, ErrForbidden
		}
		whereParts = append(whereParts, `e.channel_id = ?`)
		args = append(args, in.ChannelID)
	} else {
		ph := strings.TrimRight(strings.Repeat("?,", len(ids)), ",")
		whereParts = append(whereParts, `e.channel_id IN (`+ph+`)`)
		for _, cid := range ids {
			args = append(args, cid)
		}
	}
	if in.SourceID != "" && in.SourceID != "all" {
		whereParts = append(whereParts, `e.source_id = ?`)
		args = append(args, in.SourceID)
	}
	if strings.TrimSpace(in.BeforeDate) != "" {
		cutoff := strings.TrimSpace(in.BeforeDate)
		if len(cutoff) == 10 {
			cutoff += "T23:59:59Z"
		}
		whereParts = append(whereParts, `e.published_at <= ?`)
		args = append(args, cutoff)
	}

	now := nowISO(s.Now())
	query := `INSERT INTO read_marks(user_id, entry_id, is_read, read_at, updated_at)
	          SELECT ?, e.id, 1, ?, ?
	          FROM entries e
	          JOIN sources src ON src.id = e.source_id
	          LEFT JOIN read_marks rm ON rm.entry_id = e.id AND rm.user_id = ?
	          WHERE ` + strings.Join(whereParts, " AND ") + ` AND COALESCE(rm.is_read, 0) = 0
	          ON CONFLICT(user_id, entry_id) DO UPDATE SET is_read = 1, read_at = excluded.read_at, updated_at = excluded.updated_at`

	execArgs := append([]any{u.ID, now, now, u.ID}, args...)
	res, err := s.db.Exec(query, execArgs...)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return int(n), nil
}

// ---------- Team Triage (strictly decoupled from personal read_marks) ----------

var validTriageTransitions = map[string]map[string]bool{
	"pending":  {"pending": true, "claimed": true, "followed": true, "ignored": true},
	"claimed":  {"pending": true, "claimed": true, "followed": true, "ignored": true},
	"followed": {"pending": true, "followed": true, "claimed": true},
	"ignored":  {"pending": true, "ignored": true, "claimed": true},
}

type TriageInput struct {
	Status         string `json:"status"` // pending | claimed | followed | ignored
	AssigneeID     *int64 `json:"assignee_id"`
	AssigneeName   string `json:"assignee_name"`
	AssigneeAvatar string `json:"assignee_avatar"`
	Priority       string `json:"priority"` // normal | high | urgent
	Note           string `json:"note"`
	Version        int    `json:"version"`
}

func (s *Service) UpdateTriage(u *model.User, entryID string, in TriageInput, reqID string) (*model.Entry, error) {
	ent, err := s.GetEntry(u, entryID)
	if err != nil {
		return nil, err
	}
	if in.Version > 0 && ent.Triage.Version != in.Version {
		return nil, fmt.Errorf("%w: triage was updated by another member", ErrConflict)
	}
	nextStatus := strings.TrimSpace(in.Status)
	if nextStatus == "" {
		nextStatus = ent.Triage.Status
	}
	if !validTriageTransitions[ent.Triage.Status][nextStatus] {
		return nil, fmt.Errorf("%w: invalid triage transition from %s to %s", ErrInvalidInput, ent.Triage.Status, nextStatus)
	}
	priority := strings.TrimSpace(in.Priority)
	if priority == "" {
		priority = ent.Triage.Priority
	}
	if priority != "normal" && priority != "high" && priority != "urgent" {
		return nil, fmt.Errorf("%w: invalid priority", ErrInvalidInput)
	}

	assigneeID := ent.Triage.AssigneeID
	assigneeName := ent.Triage.AssigneeName
	assigneeAvatar := ent.Triage.AssigneeAvatar
	if in.AssigneeID != nil {
		assigneeID = *in.AssigneeID
		assigneeName = strings.TrimSpace(in.AssigneeName)
		assigneeAvatar = strings.TrimSpace(in.AssigneeAvatar)
		if assigneeID == u.ID && assigneeName == "" {
			assigneeName = u.Nickname
			assigneeAvatar = u.Avatar
		}
		if assigneeID == 0 {
			assigneeName = ""
			assigneeAvatar = ""
		}
	} else if nextStatus == "claimed" && assigneeID == 0 {
		assigneeID = u.ID
		assigneeName = u.Nickname
		assigneeAvatar = u.Avatar
	}

	note := strings.TrimSpace(in.Note)
	if in.Note == "" && ent.Triage.Note != "" && nextStatus == ent.Triage.Status {
		note = ent.Triage.Note
	}

	before := ent.Triage
	now := nowISO(s.Now())
	_, err = s.db.Exec(
		`INSERT INTO triage(id, entry_id, cluster_id, channel_id, status, assignee_id, assignee_name, assignee_avatar,
		   priority, note, version, updated_by, updated_by_name, updated_at, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
		 ON CONFLICT(entry_id) DO UPDATE SET
		   status = excluded.status,
		   assignee_id = excluded.assignee_id,
		   assignee_name = excluded.assignee_name,
		   assignee_avatar = excluded.assignee_avatar,
		   priority = excluded.priority,
		   note = excluded.note,
		   version = triage.version + 1,
		   updated_by = excluded.updated_by,
		   updated_by_name = excluded.updated_by_name,
		   updated_at = excluded.updated_at`,
		newID("trg"), ent.ID, ent.ClusterID, ent.ChannelID, nextStatus,
		assigneeID, assigneeName, assigneeAvatar, priority, note,
		u.ID, u.Nickname, now, now,
	)
	if err != nil {
		return nil, err
	}
	updated, err := s.GetEntry(u, entryID)
	if err != nil {
		return nil, err
	}
	s.writeAudit(ent.ChannelID, "triage", ent.ID, "update", u, before, updated.Triage, note, "ui", reqID)
	return updated, nil
}

func (s *Service) LinkTask(u *model.User, entryID string, taskID int64, taskName string, reqID string) (*model.Entry, error) {
	if taskID <= 0 {
		return nil, fmt.Errorf("%w: real host task ID is required", ErrInvalidInput)
	}
	ent, err := s.GetEntry(u, entryID)
	if err != nil {
		return nil, err
	}
	now := nowISO(s.Now())
	nextStatus := ent.Triage.Status
	if nextStatus == "pending" || nextStatus == "claimed" {
		nextStatus = "followed"
	}
	_, err = s.db.Exec(
		`UPDATE triage SET linked_task_id = ?, linked_task_name = ?, status = ?, version = version + 1,
		   updated_by = ?, updated_by_name = ?, updated_at = ?
		 WHERE entry_id = ?`,
		taskID, strings.TrimSpace(taskName), nextStatus, u.ID, u.Nickname, now, ent.ID,
	)
	if err != nil {
		return nil, err
	}
	updated, err := s.GetEntry(u, entryID)
	if err != nil {
		return nil, err
	}
	s.writeAudit(ent.ChannelID, "triage", ent.ID, "link_task", u, ent.Triage, updated.Triage, taskName, "ui", reqID)
	return updated, nil
}

// SetPublicApproval marks an entry as approved for public curated link-only share.
// STRICT SECURITY INVARIANT: Private personal sources and personal channels are NEVER permitted!
func (s *Service) SetPublicApproval(u *model.User, entryID string, approved bool, approvedTitle string, reqID string) (*model.Entry, error) {
	ent, err := s.GetEntry(u, entryID)
	if err != nil {
		return nil, err
	}
	ch, err := s.getChannelByID(ent.ChannelID)
	if err != nil {
		return nil, err
	}
	if ent.SourceScope == "private_personal" || ch.Visibility == "personal" {
		return nil, fmt.Errorf("%w: private sources cannot be published to public curated shares", ErrForbidden)
	}
	if !s.CanManageChannel(u, ch) {
		return nil, fmt.Errorf("%w: only channel editors or admins can approve public items", ErrForbidden)
	}
	now := nowISO(s.Now())
	title := strings.TrimSpace(approvedTitle)
	if approved && title == "" {
		title = ent.Title
	}
	approvedBy := int64(0)
	approvedByName := ""
	approvedAt := ""
	if approved {
		approvedBy = u.ID
		approvedByName = u.Nickname
		approvedAt = now
	}
	_, err = s.db.Exec(
		`UPDATE triage SET approved_for_public = ?, approved_title = ?, approved_by = ?, approved_by_name = ?,
		   approved_at = ?, version = version + 1, updated_by = ?, updated_by_name = ?, updated_at = ?
		 WHERE entry_id = ?`,
		boolToInt(approved), title, approvedBy, approvedByName, approvedAt, u.ID, u.Nickname, now, ent.ID,
	)
	if err != nil {
		return nil, err
	}
	updated, err := s.GetEntry(u, entryID)
	if err != nil {
		return nil, err
	}
	action := "public_unapprove"
	if approved {
		action = "public_approve"
	}
	s.writeAudit(ent.ChannelID, "triage", ent.ID, action, u, ent.Triage, updated.Triage, title, "ui", reqID)
	return updated, nil
}

// ---------- CSV Export (UTF-8 BOM + Formula Injection Defense) ----------

func sanitizeCSVCell(v string) string {
	if v == "" {
		return ""
	}
	switch v[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + v
	}
	return v
}

func (s *Service) ExportEntriesCSV(u *model.User, q EntryQuery) ([]byte, error) {
	q.Limit = 2000
	q.Offset = 0
	res, err := s.ListEntries(u, q)
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	// UTF-8 BOM for Excel compatibility
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{
		"Entry ID", "Channel", "Source", "Scope", "Title", "Original URL",
		"Published At (UTC)", "Triage Status", "Priority", "Assignee", "Linked Task",
		"Approved Public", "Starred", "Summary",
	})
	for _, e := range res.Items {
		linked := ""
		if e.Triage.LinkedTaskID > 0 {
			linked = fmt.Sprintf("#%d %s", e.Triage.LinkedTaskID, e.Triage.LinkedTaskName)
		}
		_ = w.Write([]string{
			sanitizeCSVCell(e.ID),
			sanitizeCSVCell(e.ChannelName),
			sanitizeCSVCell(e.SourceTitle),
			sanitizeCSVCell(e.SourceScope),
			sanitizeCSVCell(e.Title),
			sanitizeCSVCell(e.CanonicalURL),
			sanitizeCSVCell(e.PublishedAt),
			sanitizeCSVCell(e.Triage.Status),
			sanitizeCSVCell(e.Triage.Priority),
			sanitizeCSVCell(e.Triage.AssigneeName),
			sanitizeCSVCell(linked),
			fmt.Sprintf("%v", e.Triage.ApprovedForPublic),
			fmt.Sprintf("%v", e.IsStarred),
			sanitizeCSVCell(e.SummaryText),
		})
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}
