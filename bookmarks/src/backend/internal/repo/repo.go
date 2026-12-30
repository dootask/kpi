package repo

import (
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/dootask/bookmarks/internal/auth"
	"github.com/dootask/bookmarks/internal/model"
	"github.com/dootask/bookmarks/internal/urlnorm"
	"github.com/google/uuid"
)

var (
	ErrNotFound  = errors.New("record not found")
	ErrForbidden = errors.New("permission denied")
	ErrInvalid   = errors.New("invalid input")
)

type Repository struct {
	db *sql.DB
}

func New(db *sql.DB) *Repository {
	return &Repository{db: db}
}

type BookmarkFilter struct {
	Query      string
	FolderID   string // "" = all, "uncategorized" = empty folder_id, or specific folder id (matches folder & descendants)
	Tag        string // tag id or tag name
	Visibility string // "" | "all" | "department" | "personal"
	Health     string // "" | "healthy" | "broken" | "warning" | "unknown"
	Pinned     string // "" | "true" | "false"
	Archived   string // "" (default false) | "true" | "false" | "all"
	Sort       string // "pinned_recent" | "popular" | "newest" | "title"
}

type CreateFolderInput struct {
	Name      string `json:"name"`
	ParentID  string `json:"parent_id"`
	Icon      string `json:"icon"`
	Color     string `json:"color"`
	SortOrder int    `json:"sort_order"`
}

type CreateBookmarkInput struct {
	Title         string   `json:"title"`
	URL           string   `json:"url"`
	Shortcut      string   `json:"shortcut"`
	Description   string   `json:"description"`
	OGImage       string   `json:"og_image"`
	Favicon       string   `json:"favicon"`
	FolderID      string   `json:"folder_id"`
	Visibility    string   `json:"visibility"`
	DepartmentIDs []int    `json:"department_ids"`
	Tags          []string `json:"tags"`
	IsPinned      bool     `json:"is_pinned"`
}

// -------------------------------------------------------------------------
// Folders
// -------------------------------------------------------------------------

func (r *Repository) ListFolders(user *model.User) ([]model.Folder, error) {
	rows, err := r.db.Query(`
		SELECT id, parent_id, name, icon, color, sort_order, created_by, created_at, updated_at
		FROM folders
		ORDER BY sort_order ASC, created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var folders []model.Folder
	for rows.Next() {
		var f model.Folder
		if err := rows.Scan(&f.ID, &f.ParentID, &f.Name, &f.Icon, &f.Color, &f.SortOrder, &f.CreatedBy, &f.CreatedAt, &f.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		folders = append(folders, f)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	// Count visible non-archived bookmarks per folder (including descendants)
	visible, err := r.listVisibleBookmarksRaw(user, false)
	if err != nil {
		return nil, err
	}
	directCount := make(map[string]int)
	for _, b := range visible {
		if b.FolderID != "" {
			directCount[b.FolderID]++
		}
	}
	childrenMap := make(map[string][]string)
	for _, f := range folders {
		if f.ParentID != "" {
			childrenMap[f.ParentID] = append(childrenMap[f.ParentID], f.ID)
		}
	}
	var countSubtree func(id string, visited map[string]bool) int
	countSubtree = func(id string, visited map[string]bool) int {
		if visited[id] {
			return 0
		}
		visited[id] = true
		total := directCount[id]
		for _, cid := range childrenMap[id] {
			total += countSubtree(cid, visited)
		}
		return total
	}
	for i := range folders {
		folders[i].BookmarkCount = countSubtree(folders[i].ID, make(map[string]bool))
	}
	if folders == nil {
		folders = []model.Folder{}
	}
	return folders, nil
}

func (r *Repository) CreateFolder(user *model.User, in CreateFolderInput) (*model.Folder, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, ErrInvalid
	}
	icon := strings.TrimSpace(in.Icon)
	if icon == "" {
		icon = "folder"
	}
	color := strings.TrimSpace(in.Color)
	if color == "" {
		color = "brand"
	}
	parentID := strings.TrimSpace(in.ParentID)
	if parentID != "" {
		var exists int
		if err := r.db.QueryRow(`SELECT COUNT(*) FROM folders WHERE id = ?`, parentID).Scan(&exists); err != nil || exists == 0 {
			parentID = ""
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	f := &model.Folder{
		ID:        "fld-" + uuid.NewString()[:8],
		ParentID:  parentID,
		Name:      name,
		Icon:      icon,
		Color:     color,
		SortOrder: in.SortOrder,
		CreatedBy: user.ID,
		CreatedAt: now,
		UpdatedAt: now,
	}
	if _, err := r.db.Exec(
		`INSERT INTO folders (id, parent_id, name, icon, color, sort_order, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		f.ID, f.ParentID, f.Name, f.Icon, f.Color, f.SortOrder, f.CreatedBy, f.CreatedAt, f.UpdatedAt,
	); err != nil {
		return nil, err
	}
	return f, nil
}

func (r *Repository) UpdateFolder(user *model.User, id string, in CreateFolderInput) (*model.Folder, error) {
	var existing model.Folder
	err := r.db.QueryRow(
		`SELECT id, parent_id, name, icon, color, sort_order, created_by, created_at, updated_at FROM folders WHERE id = ?`,
		id,
	).Scan(&existing.ID, &existing.ParentID, &existing.Name, &existing.Icon, &existing.Color, &existing.SortOrder, &existing.CreatedBy, &existing.CreatedAt, &existing.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if !user.IsAdmin && existing.CreatedBy != user.ID {
		return nil, ErrForbidden
	}

	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, ErrInvalid
	}
	parentID := strings.TrimSpace(in.ParentID)
	if parentID == id {
		parentID = ""
	}
	// Prevent cycles: check that parentID is not a descendant of id
	if parentID != "" && r.isDescendantFolder(id, parentID) {
		parentID = existing.ParentID
	}
	icon := strings.TrimSpace(in.Icon)
	if icon == "" {
		icon = existing.Icon
	}
	color := strings.TrimSpace(in.Color)
	if color == "" {
		color = existing.Color
	}
	now := time.Now().UTC().Format(time.RFC3339)

	if _, err := r.db.Exec(
		`UPDATE folders SET parent_id = ?, name = ?, icon = ?, color = ?, sort_order = ?, updated_at = ? WHERE id = ?`,
		parentID, name, icon, color, in.SortOrder, now, id,
	); err != nil {
		return nil, err
	}
	existing.ParentID = parentID
	existing.Name = name
	existing.Icon = icon
	existing.Color = color
	existing.SortOrder = in.SortOrder
	existing.UpdatedAt = now
	return &existing, nil
}

func (r *Repository) isDescendantFolder(ancestorID, candidateID string) bool {
	cur := candidateID
	seen := make(map[string]bool)
	for cur != "" && !seen[cur] {
		seen[cur] = true
		if cur == ancestorID {
			return true
		}
		var pid string
		if err := r.db.QueryRow(`SELECT parent_id FROM folders WHERE id = ?`, cur).Scan(&pid); err != nil {
			return false
		}
		cur = pid
	}
	return false
}

func (r *Repository) DeleteFolder(user *model.User, id string) error {
	var createdBy int64
	var parentID string
	err := r.db.QueryRow(`SELECT created_by, parent_id FROM folders WHERE id = ?`, id).Scan(&createdBy, &parentID)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if !user.IsAdmin && createdBy != user.ID {
		return ErrForbidden
	}

	tx, err := r.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// Reparent child folders to parentID, move bookmarks to uncategorized
	if _, err := tx.Exec(`UPDATE folders SET parent_id = ? WHERE parent_id = ?`, parentID, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE bookmarks SET folder_id = '' WHERE folder_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM folders WHERE id = ?`, id); err != nil {
		return err
	}
	return tx.Commit()
}

// -------------------------------------------------------------------------
// Tags
// -------------------------------------------------------------------------

func (r *Repository) ListTags(user *model.User) ([]model.Tag, error) {
	rows, err := r.db.Query(`SELECT id, name, color, created_at FROM tags ORDER BY name COLLATE NOCASE ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tags []model.Tag
	for rows.Next() {
		var t model.Tag
		if err := rows.Scan(&t.ID, &t.Name, &t.Color, &t.CreatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		tags = append(tags, t)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	visible, err := r.listVisibleBookmarksRaw(user, false)
	if err != nil {
		return nil, err
	}
	counts := make(map[string]int)
	for _, b := range visible {
		for _, bt := range b.Tags {
			counts[bt.ID]++
		}
	}
	for i := range tags {
		tags[i].BookmarkCount = counts[tags[i].ID]
	}
	if tags == nil {
		tags = []model.Tag{}
	}
	return tags, nil
}

func (r *Repository) EnsureTag(name, color string) (*model.Tag, error) {
	clean := strings.TrimSpace(name)
	if clean == "" {
		return nil, ErrInvalid
	}
	var existing model.Tag
	err := r.db.QueryRow(`SELECT id, name, color, created_at FROM tags WHERE name = ? COLLATE NOCASE`, clean).
		Scan(&existing.ID, &existing.Name, &existing.Color, &existing.CreatedAt)
	if err == nil {
		return &existing, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	c := strings.TrimSpace(color)
	if c == "" {
		c = pickTagColor(clean)
	}
	now := time.Now().UTC().Format(time.RFC3339)
	t := &model.Tag{
		ID:        "tag-" + uuid.NewString()[:8],
		Name:      clean,
		Color:     c,
		CreatedAt: now,
	}
	if _, err := r.db.Exec(`INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)`, t.ID, t.Name, t.Color, t.CreatedAt); err != nil {
		return nil, err
	}
	return t, nil
}

func (r *Repository) DeleteTag(user *model.User, id string) error {
	if !user.IsAdmin {
		return ErrForbidden
	}
	res, err := r.db.Exec(`DELETE FROM tags WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func pickTagColor(name string) string {
	palette := []string{"brand", "info", "warning", "violet", "cyan"}
	sum := 0
	for _, r := range name {
		sum += int(r)
	}
	return palette[sum%len(palette)]
}

// -------------------------------------------------------------------------
// Bookmarks
// -------------------------------------------------------------------------

func (r *Repository) loadAllTagsMap() (map[string][]model.Tag, error) {
	rows, err := r.db.Query(`
		SELECT bt.bookmark_id, t.id, t.name, t.color, t.created_at
		FROM bookmark_tags bt
		JOIN tags t ON t.id = bt.tag_id
		ORDER BY t.name COLLATE NOCASE ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	res := make(map[string][]model.Tag)
	for rows.Next() {
		var bid string
		var t model.Tag
		if err := rows.Scan(&bid, &t.ID, &t.Name, &t.Color, &t.CreatedAt); err != nil {
			return nil, err
		}
		res[bid] = append(res[bid], t)
	}
	return res, rows.Err()
}

func (r *Repository) loadFolderNameMap() (map[string]string, map[string][]string, error) {
	rows, err := r.db.Query(`SELECT id, parent_id, name FROM folders`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	names := make(map[string]string)
	children := make(map[string][]string)
	for rows.Next() {
		var id, pid, name string
		if err := rows.Scan(&id, &pid, &name); err != nil {
			return nil, nil, err
		}
		names[id] = name
		if pid != "" {
			children[pid] = append(children[pid], id)
		}
	}
	return names, children, rows.Err()
}

func (r *Repository) listVisibleBookmarksRaw(user *model.User, includeArchived bool) ([]model.Bookmark, error) {
	tagsMap, err := r.loadAllTagsMap()
	if err != nil {
		return nil, err
	}
	folderNames, _, err := r.loadFolderNameMap()
	if err != nil {
		return nil, err
	}

	q := `
		SELECT id, title, url, normalized_url, shortcut, description, og_image, favicon, folder_id,
		       visibility, department_ids, is_pinned, pin_order, click_count, last_clicked_at,
		       health_status, http_status, health_error, consecutive_failures, last_checked_at,
		       is_archived, creator_id, creator_name, creator_avatar, created_at, updated_at
		FROM bookmarks
	`
	if !includeArchived {
		q += ` WHERE is_archived = 0`
	}
	rows, err := r.db.Query(q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []model.Bookmark
	for rows.Next() {
		b, err := scanBookmarkRow(rows)
		if err != nil {
			return nil, err
		}
		if !auth.CanViewBookmark(user, &b) {
			continue
		}
		b.FolderName = folderNames[b.FolderID]
		if t := tagsMap[b.ID]; t != nil {
			b.Tags = t
		} else {
			b.Tags = []model.Tag{}
		}
		b.CanEdit = auth.CanEditBookmark(user, &b)
		list = append(list, b)
	}
	return list, rows.Err()
}

func scanBookmarkRow(scanner interface{ Scan(...any) error }) (model.Bookmark, error) {
	var b model.Bookmark
	var deptJSON string
	var pinned, archived int
	err := scanner.Scan(
		&b.ID, &b.Title, &b.URL, &b.NormalizedURL, &b.Shortcut, &b.Description, &b.OGImage, &b.Favicon, &b.FolderID,
		&b.Visibility, &deptJSON, &pinned, &b.PinOrder, &b.ClickCount, &b.LastClickedAt,
		&b.HealthStatus, &b.HTTPStatus, &b.HealthError, &b.ConsecutiveFailures, &b.LastCheckedAt,
		&archived, &b.CreatorID, &b.CreatorName, &b.CreatorAvatar, &b.CreatedAt, &b.UpdatedAt,
	)
	if err != nil {
		return b, err
	}
	b.IsPinned = pinned != 0
	b.IsArchived = archived != 0
	if b.NormalizedURL == "" {
		b.NormalizedURL = urlnorm.Normalize(b.URL)
	}
	b.DepartmentIDs = []int{}
	if deptJSON != "" {
		_ = json.Unmarshal([]byte(deptJSON), &b.DepartmentIDs)
	}
	if b.DepartmentIDs == nil {
		b.DepartmentIDs = []int{}
	}
	return b, nil
}

func computeStatsFromList(all []model.Bookmark) model.BookmarkStats {
	var st model.BookmarkStats
	normCounts := make(map[string]int)
	for _, b := range all {
		if b.IsArchived {
			st.Archived++
			continue
		}
		st.Total++
		if b.IsPinned {
			st.Pinned++
		}
		if b.Visibility == model.VisibilityPersonal {
			st.Personal++
		}
		switch b.HealthStatus {
		case model.HealthBroken:
			st.Broken++
		case model.HealthWarning:
			st.Warning++
		case model.HealthHealthy:
			st.Healthy++
		}
		if b.NormalizedURL != "" {
			normCounts[b.NormalizedURL]++
		}
	}
	for _, c := range normCounts {
		if c >= 2 {
			st.DuplicateGroups++
		}
	}
	return st
}

func (r *Repository) ComputeStats(user *model.User) (model.BookmarkStats, error) {
	all, err := r.listVisibleBookmarksRaw(user, true)
	if err != nil {
		return model.BookmarkStats{}, err
	}
	return computeStatsFromList(all), nil
}

func (r *Repository) ListBookmarks(user *model.User, filter BookmarkFilter) ([]model.Bookmark, model.BookmarkStats, error) {
	allVisible, err := r.listVisibleBookmarksRaw(user, true)
	if err != nil {
		return nil, model.BookmarkStats{}, err
	}

	stats := computeStatsFromList(allVisible)

	// Build folder subtree set when filtering by folder_id
	var allowedFolders map[string]bool
	if filter.FolderID != "" && filter.FolderID != "uncategorized" {
		_, childrenMap, err := r.loadFolderNameMap()
		if err != nil {
			return nil, stats, err
		}
		allowedFolders = make(map[string]bool)
		var collect func(id string)
		collect = func(id string) {
			if allowedFolders[id] {
				return
			}
			allowedFolders[id] = true
			for _, cid := range childrenMap[id] {
				collect(cid)
			}
		}
		collect(filter.FolderID)
	}

	qLower := strings.ToLower(strings.TrimSpace(filter.Query))
	tagFilter := strings.ToLower(strings.TrimSpace(filter.Tag))

	filtered := make([]model.Bookmark, 0, len(allVisible))
	for _, b := range allVisible {
		switch filter.Archived {
		case "true":
			if !b.IsArchived {
				continue
			}
		case "all":
			// include both
		default:
			if b.IsArchived {
				continue
			}
		}

		if filter.FolderID == "uncategorized" {
			if b.FolderID != "" {
				continue
			}
		} else if allowedFolders != nil {
			if !allowedFolders[b.FolderID] {
				continue
			}
		}

		if filter.Visibility != "" && b.Visibility != filter.Visibility {
			continue
		}
		if filter.Health != "" && b.HealthStatus != filter.Health {
			continue
		}
		if filter.Pinned == "true" && !b.IsPinned {
			continue
		}
		if filter.Pinned == "false" && b.IsPinned {
			continue
		}
		if tagFilter != "" {
			matchedTag := false
			for _, t := range b.Tags {
				if strings.EqualFold(t.ID, tagFilter) || strings.EqualFold(t.Name, tagFilter) {
					matchedTag = true
					break
				}
			}
			if !matchedTag {
				continue
			}
		}
		if qLower != "" && !matchesQuery(&b, qLower) {
			continue
		}
		filtered = append(filtered, b)
	}

	sortBookmarks(filtered, filter.Sort)
	return filtered, stats, nil
}

func matchesQuery(b *model.Bookmark, qLower string) bool {
	if strings.Contains(strings.ToLower(b.Title), qLower) ||
		strings.Contains(strings.ToLower(b.URL), qLower) ||
		strings.Contains(strings.ToLower(b.Shortcut), qLower) ||
		strings.Contains(strings.ToLower(b.Description), qLower) ||
		strings.Contains(strings.ToLower(b.FolderName), qLower) {
		return true
	}
	for _, t := range b.Tags {
		if strings.Contains(strings.ToLower(t.Name), qLower) {
			return true
		}
	}
	return false
}

func sortBookmarks(list []model.Bookmark, sortMode string) {
	switch sortMode {
	case "popular":
		sort.SliceStable(list, func(i, j int) bool {
			if list[i].ClickCount != list[j].ClickCount {
				return list[i].ClickCount > list[j].ClickCount
			}
			return list[i].CreatedAt > list[j].CreatedAt
		})
	case "newest":
		sort.SliceStable(list, func(i, j int) bool {
			return list[i].CreatedAt > list[j].CreatedAt
		})
	case "title":
		sort.SliceStable(list, func(i, j int) bool {
			return strings.ToLower(list[i].Title) < strings.ToLower(list[j].Title)
		})
	default:
		// pinned_recent
		sort.SliceStable(list, func(i, j int) bool {
			if list[i].IsPinned != list[j].IsPinned {
				return list[i].IsPinned
			}
			if list[i].IsPinned && list[i].PinOrder != list[j].PinOrder {
				return list[i].PinOrder < list[j].PinOrder
			}
			if list[i].ClickCount != list[j].ClickCount {
				return list[i].ClickCount > list[j].ClickCount
			}
			return list[i].UpdatedAt > list[j].UpdatedAt
		})
	}
}

func (r *Repository) GetBookmark(user *model.User, id string) (*model.Bookmark, error) {
	row := r.db.QueryRow(`
		SELECT id, title, url, normalized_url, shortcut, description, og_image, favicon, folder_id,
		       visibility, department_ids, is_pinned, pin_order, click_count, last_clicked_at,
		       health_status, http_status, health_error, consecutive_failures, last_checked_at,
		       is_archived, creator_id, creator_name, creator_avatar, created_at, updated_at
		FROM bookmarks WHERE id = ?
	`, id)
	b, err := scanBookmarkRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if !auth.CanViewBookmark(user, &b) {
		return nil, ErrForbidden
	}
	tagsMap, err := r.loadAllTagsMap()
	if err != nil {
		return nil, err
	}
	folderNames, _, err := r.loadFolderNameMap()
	if err != nil {
		return nil, err
	}
	b.FolderName = folderNames[b.FolderID]
	if t := tagsMap[b.ID]; t != nil {
		b.Tags = t
	} else {
		b.Tags = []model.Tag{}
	}
	b.CanEdit = auth.CanEditBookmark(user, &b)
	return &b, nil
}

func normalizeVisibility(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case model.VisibilityDepartment:
		return model.VisibilityDepartment
	case model.VisibilityPersonal:
		return model.VisibilityPersonal
	default:
		return model.VisibilityAll
	}
}

func sanitizeURLField(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	lower := strings.ToLower(s)
	if strings.HasPrefix(lower, "javascript:") || strings.HasPrefix(lower, "data:") || strings.HasPrefix(lower, "vbscript:") {
		return ""
	}
	return s
}

func (r *Repository) CreateBookmark(user *model.User, in CreateBookmarkInput) (*model.Bookmark, error) {
	title := strings.TrimSpace(in.Title)
	rawURL := sanitizeURLField(in.URL)
	if title == "" || rawURL == "" {
		return nil, ErrInvalid
	}
	if !strings.Contains(rawURL, "://") {
		rawURL = "https://" + rawURL
	}
	vis := normalizeVisibility(in.Visibility)
	depts := cleanIntSlice(in.DepartmentIDs)
	if vis != model.VisibilityDepartment {
		depts = []int{}
	}
	deptJSON, _ := json.Marshal(depts)
	now := time.Now().UTC().Format(time.RFC3339)
	id := "bm-" + uuid.NewString()[:8]

	pinnedInt := 0
	if in.IsPinned {
		pinnedInt = 1
	}
	normURL := urlnorm.Normalize(rawURL)
	shortcut := urlnorm.SanitizeShortcut(in.Shortcut)

	if _, err := r.db.Exec(
		`INSERT INTO bookmarks (
			id, title, url, normalized_url, shortcut, description, og_image, favicon, folder_id,
			visibility, department_ids, is_pinned, pin_order, click_count, last_clicked_at,
			health_status, http_status, health_error, consecutive_failures, last_checked_at,
			is_archived, creator_id, creator_name, creator_avatar, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, '', 'unknown', 0, '', 0, '', 0, ?, ?, ?, ?, ?)`,
		id, title, rawURL, normURL, shortcut, strings.TrimSpace(in.Description),
		sanitizeURLField(in.OGImage), sanitizeURLField(in.Favicon), strings.TrimSpace(in.FolderID),
		vis, string(deptJSON), pinnedInt,
		user.ID, user.Nickname, user.Avatar, now, now,
	); err != nil {
		return nil, err
	}

	if err := r.syncBookmarkTags(id, in.Tags); err != nil {
		return nil, err
	}
	return r.GetBookmark(user, id)
}

func (r *Repository) UpdateBookmark(user *model.User, id string, in CreateBookmarkInput) (*model.Bookmark, error) {
	existing, err := r.GetBookmark(user, id)
	if err != nil {
		return nil, err
	}
	if !auth.CanEditBookmark(user, existing) {
		return nil, ErrForbidden
	}

	title := strings.TrimSpace(in.Title)
	rawURL := sanitizeURLField(in.URL)
	if title == "" || rawURL == "" {
		return nil, ErrInvalid
	}
	if !strings.Contains(rawURL, "://") {
		rawURL = "https://" + rawURL
	}
	vis := normalizeVisibility(in.Visibility)
	depts := cleanIntSlice(in.DepartmentIDs)
	if vis != model.VisibilityDepartment {
		depts = []int{}
	}
	deptJSON, _ := json.Marshal(depts)
	now := time.Now().UTC().Format(time.RFC3339)

	pinnedInt := 0
	if in.IsPinned {
		pinnedInt = 1
	}

	// If URL changed, reset health state so fixed URL clears broken alert
	healthStatus := existing.HealthStatus
	httpStatus := existing.HTTPStatus
	healthError := existing.HealthError
	failures := existing.ConsecutiveFailures
	if rawURL != existing.URL {
		healthStatus = model.HealthUnknown
		httpStatus = 0
		healthError = ""
		failures = 0
	}

	normURL := urlnorm.Normalize(rawURL)
	shortcut := urlnorm.SanitizeShortcut(in.Shortcut)

	if _, err := r.db.Exec(
		`UPDATE bookmarks SET
			title = ?, url = ?, normalized_url = ?, shortcut = ?, description = ?, og_image = ?, favicon = ?, folder_id = ?,
			visibility = ?, department_ids = ?, is_pinned = ?,
			health_status = ?, http_status = ?, health_error = ?, consecutive_failures = ?,
			updated_at = ?
		 WHERE id = ?`,
		title, rawURL, normURL, shortcut, strings.TrimSpace(in.Description),
		sanitizeURLField(in.OGImage), sanitizeURLField(in.Favicon), strings.TrimSpace(in.FolderID),
		vis, string(deptJSON), pinnedInt,
		healthStatus, httpStatus, healthError, failures,
		now, id,
	); err != nil {
		return nil, err
	}

	if err := r.syncBookmarkTags(id, in.Tags); err != nil {
		return nil, err
	}
	return r.GetBookmark(user, id)
}

func (r *Repository) DeleteBookmark(user *model.User, id string) error {
	existing, err := r.GetBookmark(user, id)
	if err != nil {
		return err
	}
	if !auth.CanEditBookmark(user, existing) {
		return ErrForbidden
	}
	_, err = r.db.Exec(`DELETE FROM bookmarks WHERE id = ?`, id)
	return err
}

func (r *Repository) RecordClick(user *model.User, id string) (int64, error) {
	if _, err := r.GetBookmark(user, id); err != nil {
		return 0, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if _, err := r.db.Exec(`UPDATE bookmarks SET click_count = click_count + 1, last_clicked_at = ? WHERE id = ?`, now, id); err != nil {
		return 0, err
	}
	var count int64
	_ = r.db.QueryRow(`SELECT click_count FROM bookmarks WHERE id = ?`, id).Scan(&count)
	return count, nil
}

func (r *Repository) TogglePin(user *model.User, id string) (*model.Bookmark, error) {
	existing, err := r.GetBookmark(user, id)
	if err != nil {
		return nil, err
	}
	if !auth.CanEditBookmark(user, existing) {
		return nil, ErrForbidden
	}
	next := 1
	if existing.IsPinned {
		next = 0
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if _, err := r.db.Exec(`UPDATE bookmarks SET is_pinned = ?, updated_at = ? WHERE id = ?`, next, now, id); err != nil {
		return nil, err
	}
	return r.GetBookmark(user, id)
}

func (r *Repository) ToggleArchive(user *model.User, id string) (*model.Bookmark, error) {
	existing, err := r.GetBookmark(user, id)
	if err != nil {
		return nil, err
	}
	if !auth.CanEditBookmark(user, existing) {
		return nil, ErrForbidden
	}
	next := 1
	if existing.IsArchived {
		next = 0
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if _, err := r.db.Exec(`UPDATE bookmarks SET is_archived = ?, is_pinned = CASE WHEN ? = 1 THEN 0 ELSE is_pinned END, updated_at = ? WHERE id = ?`, next, next, now, id); err != nil {
		return nil, err
	}
	return r.GetBookmark(user, id)
}

func (r *Repository) syncBookmarkTags(bookmarkID string, tagNames []string) error {
	if _, err := r.db.Exec(`DELETE FROM bookmark_tags WHERE bookmark_id = ?`, bookmarkID); err != nil {
		return err
	}
	seen := make(map[string]bool)
	for _, raw := range tagNames {
		clean := strings.TrimSpace(raw)
		if clean == "" {
			continue
		}
		lower := strings.ToLower(clean)
		if seen[lower] {
			continue
		}
		seen[lower] = true
		tag, err := r.EnsureTag(clean, "")
		if err != nil {
			return err
		}
		if _, err := r.db.Exec(`INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)`, bookmarkID, tag.ID); err != nil {
			return err
		}
	}
	return nil
}

func cleanIntSlice(in []int) []int {
	out := make([]int, 0, len(in))
	for _, v := range in {
		if v > 0 && !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}

// -------------------------------------------------------------------------
// Health check persistence
// -------------------------------------------------------------------------

type HealthCheckTarget struct {
	ID                  string
	URL                 string
	ConsecutiveFailures int
}

func (r *Repository) ListActiveHealthTargets() ([]HealthCheckTarget, error) {
	rows, err := r.db.Query(`SELECT id, url, consecutive_failures FROM bookmarks WHERE is_archived = 0`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var targets []HealthCheckTarget
	for rows.Next() {
		var t HealthCheckTarget
		if err := rows.Scan(&t.ID, &t.URL, &t.ConsecutiveFailures); err != nil {
			return nil, err
		}
		targets = append(targets, t)
	}
	return targets, rows.Err()
}

func (r *Repository) UpdateBookmarkHealth(id, status string, httpStatus int, errMsg string, consecutiveFailures int, checkedAt string) error {
	_, err := r.db.Exec(
		`UPDATE bookmarks SET health_status = ?, http_status = ?, health_error = ?, consecutive_failures = ?, last_checked_at = ? WHERE id = ?`,
		status, httpStatus, errMsg, consecutiveFailures, checkedAt, id,
	)
	return err
}

func (r *Repository) InsertHealthRun(run model.HealthCheckRun) error {
	_, err := r.db.Exec(
		`INSERT INTO health_check_runs (id, trigger_type, started_at, finished_at, total_checked, healthy_count, warning_count, broken_count, status)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		run.ID, run.Trigger, run.StartedAt, run.FinishedAt, run.TotalChecked, run.HealthyCount, run.WarningCount, run.BrokenCount, run.Status,
	)
	return err
}

func (r *Repository) FinishHealthRun(run model.HealthCheckRun) error {
	_, err := r.db.Exec(
		`UPDATE health_check_runs SET finished_at = ?, total_checked = ?, healthy_count = ?, warning_count = ?, broken_count = ?, status = ? WHERE id = ?`,
		run.FinishedAt, run.TotalChecked, run.HealthyCount, run.WarningCount, run.BrokenCount, run.Status, run.ID,
	)
	return err
}

func (r *Repository) GetHealthStatus(running bool, intervalMinutes int) (*model.HealthCheckStatus, error) {
	status := &model.HealthCheckStatus{
		Running:         running,
		IntervalMinutes: intervalMinutes,
	}
	rows, err := r.db.Query(`SELECT health_status, COUNT(*) FROM bookmarks WHERE is_archived = 0 GROUP BY health_status`)
	if err == nil {
		for rows.Next() {
			var hs string
			var cnt int
			if scanErr := rows.Scan(&hs, &cnt); scanErr == nil {
				switch hs {
				case model.HealthHealthy:
					status.HealthyCount = cnt
				case model.HealthWarning:
					status.WarningCount = cnt
				case model.HealthBroken:
					status.BrokenCount = cnt
				default:
					status.UnknownCount += cnt
				}
			}
		}
		rows.Close()
	}

	var run model.HealthCheckRun
	err = r.db.QueryRow(`
		SELECT id, trigger_type, started_at, finished_at, total_checked, healthy_count, warning_count, broken_count, status
		FROM health_check_runs
		ORDER BY started_at DESC
		LIMIT 1
	`).Scan(&run.ID, &run.Trigger, &run.StartedAt, &run.FinishedAt, &run.TotalChecked, &run.HealthyCount, &run.WarningCount, &run.BrokenCount, &run.Status)
	if err == nil {
		status.LastRun = &run
	}
	return status, nil
}
