package repo

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/dootask/bookmarks/internal/auth"
	"github.com/dootask/bookmarks/internal/model"
	"github.com/dootask/bookmarks/internal/portability"
	"github.com/dootask/bookmarks/internal/urlnorm"
	"github.com/google/uuid"
)

// -------------------------------------------------------------------------
// Import Preview & Commit
// -------------------------------------------------------------------------

type ImportPreviewResult struct {
	DetectedFormat string                   `json:"detected_format"`
	Items          []portability.ImportItem `json:"items"`
	FolderPaths    [][]string               `json:"folder_paths"`
	TotalCount     int                      `json:"total_count"`
	DuplicateCount int                      `json:"duplicate_count"`
	InvalidCount   int                      `json:"invalid_count"`
}

type ImportCommitInput struct {
	Format          string `json:"format"`
	Content         string `json:"content"`
	Visibility      string `json:"visibility"`
	DepartmentIDs   []int  `json:"department_ids"`
	TargetFolderID  string `json:"target_folder_id"`
	PreserveFolders bool   `json:"preserve_folders"`
	SkipDuplicates  bool   `json:"skip_duplicates"`
}

type ImportCommitResult struct {
	Imported          int `json:"imported"`
	SkippedDuplicates int `json:"skipped_duplicates"`
	FoldersCreated    int `json:"folders_created"`
	InvalidCount      int `json:"invalid_count"`
}

func (r *Repository) PreviewImport(user *model.User, format, content string) (*ImportPreviewResult, error) {
	parsed, err := portability.ParseImport(format, content)
	if err != nil {
		return nil, err
	}
	visible, err := r.listVisibleBookmarksRaw(user, false)
	if err != nil {
		return nil, err
	}
	existingByNorm := make(map[string]string, len(visible))
	for _, b := range visible {
		if b.NormalizedURL != "" {
			if _, ok := existingByNorm[b.NormalizedURL]; !ok {
				existingByNorm[b.NormalizedURL] = b.Title
			}
		}
	}

	seenInBatch := make(map[string]string)
	dupCount := 0
	for i := range parsed.Items {
		norm := parsed.Items[i].NormalizedURL
		if existingTitle, ok := existingByNorm[norm]; ok {
			parsed.Items[i].IsDuplicate = true
			parsed.Items[i].DuplicateOf = existingTitle
			dupCount++
		} else if batchTitle, ok := seenInBatch[norm]; ok {
			parsed.Items[i].IsDuplicate = true
			parsed.Items[i].DuplicateOf = batchTitle
			dupCount++
		} else if norm != "" {
			seenInBatch[norm] = parsed.Items[i].Title
		}
	}

	return &ImportPreviewResult{
		DetectedFormat: parsed.DetectedFormat,
		Items:          parsed.Items,
		FolderPaths:    parsed.FolderPaths,
		TotalCount:     len(parsed.Items),
		DuplicateCount: dupCount,
		InvalidCount:   parsed.InvalidCount,
	}, nil
}

func (r *Repository) CommitImport(user *model.User, in ImportCommitInput) (*ImportCommitResult, error) {
	parsed, err := portability.ParseImport(in.Format, in.Content)
	if err != nil {
		return nil, err
	}

	visible, err := r.listVisibleBookmarksRaw(user, false)
	if err != nil {
		return nil, err
	}
	existingNorms := make(map[string]bool, len(visible))
	for _, b := range visible {
		if b.NormalizedURL != "" {
			existingNorms[b.NormalizedURL] = true
		}
	}

	// Load existing folders for hierarchy matching (parentID + lowercase name -> id)
	existingFolders, err := r.ListFolders(user)
	if err != nil {
		return nil, err
	}
	folderLookup := make(map[string]string, len(existingFolders))
	maxSort := 0
	for _, f := range existingFolders {
		key := f.ParentID + "\x00" + strings.ToLower(strings.TrimSpace(f.Name))
		folderLookup[key] = f.ID
		if f.SortOrder > maxSort {
			maxSort = f.SortOrder
		}
	}

	vis := normalizeVisibility(in.Visibility)
	depts := cleanIntSlice(in.DepartmentIDs)
	if vis != model.VisibilityDepartment {
		depts = []int{}
	}

	baseFolderID := strings.TrimSpace(in.TargetFolderID)
	foldersCreated := 0
	ensureFolderPath := func(segments []string) (string, error) {
		parentID := baseFolderID
		for _, seg := range segments {
			name := strings.TrimSpace(seg)
			if name == "" {
				continue
			}
			key := parentID + "\x00" + strings.ToLower(name)
			if existingID, ok := folderLookup[key]; ok {
				parentID = existingID
				continue
			}
			maxSort += 10
			created, createErr := r.CreateFolder(user, CreateFolderInput{
				Name:      name,
				ParentID:  parentID,
				Icon:      "folder",
				Color:     pickTagColor(name),
				SortOrder: maxSort,
			})
			if createErr != nil {
				return parentID, createErr
			}
			folderLookup[key] = created.ID
			parentID = created.ID
			foldersCreated++
		}
		return parentID, nil
	}

	imported := 0
	skippedDups := 0
	for _, it := range parsed.Items {
		if in.SkipDuplicates && it.NormalizedURL != "" && existingNorms[it.NormalizedURL] {
			skippedDups++
			continue
		}
		targetFolder := baseFolderID
		if in.PreserveFolders && len(it.FolderPath) > 0 {
			fid, fErr := ensureFolderPath(it.FolderPath)
			if fErr == nil {
				targetFolder = fid
			}
		}
		_, createErr := r.CreateBookmark(user, CreateBookmarkInput{
			Title:         it.Title,
			URL:           it.URL,
			Shortcut:      it.Shortcut,
			Description:   it.Description,
			Favicon:       it.Favicon,
			FolderID:      targetFolder,
			Visibility:    vis,
			DepartmentIDs: depts,
			Tags:          it.Tags,
			IsPinned:      it.IsPinned,
		})
		if createErr != nil {
			continue
		}
		if it.NormalizedURL != "" {
			existingNorms[it.NormalizedURL] = true
		}
		imported++
	}

	return &ImportCommitResult{
		Imported:          imported,
		SkippedDuplicates: skippedDups,
		FoldersCreated:    foldersCreated,
		InvalidCount:      parsed.InvalidCount,
	}, nil
}

// -------------------------------------------------------------------------
// Batch Operations & Broken Links Cleanup
// -------------------------------------------------------------------------

type BatchActionInput struct {
	IDs           []string `json:"ids"`
	Action        string   `json:"action"` // move_folder | add_tags | set_visibility | pin | unpin | archive | restore | delete
	FolderID      string   `json:"folder_id"`
	Tags          []string `json:"tags"`
	Visibility    string   `json:"visibility"`
	DepartmentIDs []int    `json:"department_ids"`
}

type BatchActionResult struct {
	Action   string `json:"action"`
	Affected int    `json:"affected"`
	Skipped  int    `json:"skipped"`
}

func (r *Repository) BatchOperateBookmarks(user *model.User, in BatchActionInput) (*BatchActionResult, error) {
	action := strings.ToLower(strings.TrimSpace(in.Action))
	if len(in.IDs) == 0 {
		return nil, ErrInvalid
	}
	validActions := map[string]bool{
		"move_folder":    true,
		"add_tags":       true,
		"set_visibility": true,
		"pin":            true,
		"unpin":          true,
		"archive":        true,
		"restore":        true,
		"delete":         true,
	}
	if !validActions[action] {
		return nil, ErrInvalid
	}

	// Deduplicate requested IDs and check edit permissions on every item
	seen := make(map[string]bool)
	var editable []*model.Bookmark
	skipped := 0
	for _, rawID := range in.IDs {
		id := strings.TrimSpace(rawID)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		b, err := r.GetBookmark(user, id)
		if err != nil || !auth.CanEditBookmark(user, b) {
			skipped++
			continue
		}
		editable = append(editable, b)
	}

	now := time.Now().UTC().Format(time.RFC3339)
	affected := 0

	switch action {
	case "move_folder":
		fid := strings.TrimSpace(in.FolderID)
		for _, b := range editable {
			if _, err := r.db.Exec(`UPDATE bookmarks SET folder_id = ?, updated_at = ? WHERE id = ?`, fid, now, b.ID); err == nil {
				affected++
			}
		}
	case "add_tags":
		cleanTags := make([]string, 0, len(in.Tags))
		for _, t := range in.Tags {
			if s := strings.TrimSpace(t); s != "" {
				cleanTags = append(cleanTags, s)
			}
		}
		if len(cleanTags) == 0 {
			return nil, ErrInvalid
		}
		ensured := make([]*model.Tag, 0, len(cleanTags))
		for _, tn := range cleanTags {
			tg, err := r.EnsureTag(tn, "")
			if err != nil {
				return nil, err
			}
			ensured = append(ensured, tg)
		}
		for _, b := range editable {
			for _, tg := range ensured {
				_, _ = r.db.Exec(`INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)`, b.ID, tg.ID)
			}
			_, _ = r.db.Exec(`UPDATE bookmarks SET updated_at = ? WHERE id = ?`, now, b.ID)
			affected++
		}
	case "set_visibility":
		vis := normalizeVisibility(in.Visibility)
		depts := cleanIntSlice(in.DepartmentIDs)
		if vis != model.VisibilityDepartment {
			depts = []int{}
		}
		deptJSON, _ := json.Marshal(depts)
		for _, b := range editable {
			if _, err := r.db.Exec(`UPDATE bookmarks SET visibility = ?, department_ids = ?, updated_at = ? WHERE id = ?`, vis, string(deptJSON), now, b.ID); err == nil {
				affected++
			}
		}
	case "pin":
		for _, b := range editable {
			if _, err := r.db.Exec(`UPDATE bookmarks SET is_pinned = 1, is_archived = 0, updated_at = ? WHERE id = ?`, now, b.ID); err == nil {
				affected++
			}
		}
	case "unpin":
		for _, b := range editable {
			if _, err := r.db.Exec(`UPDATE bookmarks SET is_pinned = 0, updated_at = ? WHERE id = ?`, now, b.ID); err == nil {
				affected++
			}
		}
	case "archive":
		for _, b := range editable {
			if _, err := r.db.Exec(`UPDATE bookmarks SET is_archived = 1, is_pinned = 0, updated_at = ? WHERE id = ?`, now, b.ID); err == nil {
				affected++
			}
		}
	case "restore":
		for _, b := range editable {
			if _, err := r.db.Exec(`UPDATE bookmarks SET is_archived = 0, updated_at = ? WHERE id = ?`, now, b.ID); err == nil {
				affected++
			}
		}
	case "delete":
		for _, b := range editable {
			if _, err := r.db.Exec(`DELETE FROM bookmarks WHERE id = ?`, b.ID); err == nil {
				affected++
			}
		}
	}

	return &BatchActionResult{
		Action:   action,
		Affected: affected,
		Skipped:  skipped,
	}, nil
}

func (r *Repository) CleanupBrokenBookmarks(user *model.User, mode string) (*BatchActionResult, error) {
	m := strings.ToLower(strings.TrimSpace(mode))
	if m != "archive" && m != "delete" {
		m = "archive"
	}
	broken, _, err := r.ListBookmarks(user, BookmarkFilter{
		Health:   model.HealthBroken,
		Archived: "false",
	})
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(broken))
	for _, b := range broken {
		if b.CanEdit {
			ids = append(ids, b.ID)
		}
	}
	if len(ids) == 0 {
		return &BatchActionResult{Action: m, Affected: 0, Skipped: len(broken)}, nil
	}
	return r.BatchOperateBookmarks(user, BatchActionInput{
		IDs:    ids,
		Action: m,
	})
}

// -------------------------------------------------------------------------
// Duplicate URL Detection & Merge Deduplication
// -------------------------------------------------------------------------

func (r *Repository) CheckDuplicateURL(user *model.User, rawURL, excludeID string) ([]model.Bookmark, error) {
	norm := urlnorm.Normalize(rawURL)
	if norm == "" {
		return []model.Bookmark{}, nil
	}
	visible, err := r.listVisibleBookmarksRaw(user, false)
	if err != nil {
		return nil, err
	}
	matches := make([]model.Bookmark, 0)
	for _, b := range visible {
		if excludeID != "" && b.ID == excludeID {
			continue
		}
		if b.NormalizedURL == norm {
			matches = append(matches, b)
		}
	}
	return matches, nil
}

func (r *Repository) ListDuplicateGroups(user *model.User) ([]model.DuplicateGroup, error) {
	visible, err := r.listVisibleBookmarksRaw(user, false)
	if err != nil {
		return nil, err
	}
	byNorm := make(map[string][]model.Bookmark)
	for _, b := range visible {
		if b.NormalizedURL == "" {
			continue
		}
		byNorm[b.NormalizedURL] = append(byNorm[b.NormalizedURL], b)
	}
	groups := make([]model.DuplicateGroup, 0)
	for norm, list := range byNorm {
		if len(list) < 2 {
			continue
		}
		// Sort: pinned first, highest clicks first, earliest created first
		sort.SliceStable(list, func(i, j int) bool {
			if list[i].IsPinned != list[j].IsPinned {
				return list[i].IsPinned
			}
			if list[i].ClickCount != list[j].ClickCount {
				return list[i].ClickCount > list[j].ClickCount
			}
			return list[i].CreatedAt < list[j].CreatedAt
		})
		editableCount := 0
		for _, item := range list {
			if item.CanEdit {
				editableCount++
			}
		}
		groups = append(groups, model.DuplicateGroup{
			NormalizedURL: norm,
			Bookmarks:     list,
			CanMerge:      editableCount >= 2,
		})
	}
	sort.SliceStable(groups, func(i, j int) bool {
		if len(groups[i].Bookmarks) != len(groups[j].Bookmarks) {
			return len(groups[i].Bookmarks) > len(groups[j].Bookmarks)
		}
		return groups[i].NormalizedURL < groups[j].NormalizedURL
	})
	return groups, nil
}

type MergeDuplicatesInput struct {
	KeepID    string   `json:"keep_id"`
	RemoveIDs []string `json:"remove_ids"`
}

func (r *Repository) MergeDuplicates(user *model.User, in MergeDuplicatesInput) (*model.Bookmark, int, error) {
	keepID := strings.TrimSpace(in.KeepID)
	if keepID == "" || len(in.RemoveIDs) == 0 {
		return nil, 0, ErrInvalid
	}
	keeper, err := r.GetBookmark(user, keepID)
	if err != nil {
		return nil, 0, err
	}
	if !auth.CanEditBookmark(user, keeper) {
		return nil, 0, ErrForbidden
	}

	var toRemove []*model.Bookmark
	seen := map[string]bool{keepID: true}
	for _, raw := range in.RemoveIDs {
		id := strings.TrimSpace(raw)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		b, getErr := r.GetBookmark(user, id)
		if getErr != nil {
			return nil, 0, getErr
		}
		if !auth.CanEditBookmark(user, b) {
			return nil, 0, ErrForbidden
		}
		toRemove = append(toRemove, b)
	}
	if len(toRemove) == 0 {
		return keeper, 0, nil
	}

	totalClicks := keeper.ClickCount
	isPinned := keeper.IsPinned
	desc := keeper.Description
	ogImage := keeper.OGImage
	favicon := keeper.Favicon
	shortcut := keeper.Shortcut
	folderID := keeper.FolderID

	tagSet := make(map[string]string)
	for _, tg := range keeper.Tags {
		tagSet[strings.ToLower(tg.Name)] = tg.Name
	}

	for _, rm := range toRemove {
		totalClicks += rm.ClickCount
		if rm.IsPinned {
			isPinned = true
		}
		if desc == "" && rm.Description != "" {
			desc = rm.Description
		}
		if ogImage == "" && rm.OGImage != "" {
			ogImage = rm.OGImage
		}
		if favicon == "" && rm.Favicon != "" {
			favicon = rm.Favicon
		}
		if shortcut == "" && rm.Shortcut != "" {
			shortcut = rm.Shortcut
		}
		if folderID == "" && rm.FolderID != "" {
			folderID = rm.FolderID
		}
		for _, tg := range rm.Tags {
			if _, exists := tagSet[strings.ToLower(tg.Name)]; !exists {
				tagSet[strings.ToLower(tg.Name)] = tg.Name
			}
		}
	}

	mergedTags := make([]string, 0, len(tagSet))
	for _, name := range tagSet {
		mergedTags = append(mergedTags, name)
	}
	sort.Strings(mergedTags)

	pinnedInt := 0
	if isPinned {
		pinnedInt = 1
	}
	now := time.Now().UTC().Format(time.RFC3339)

	if _, err := r.db.Exec(
		`UPDATE bookmarks SET
			description = ?, og_image = ?, favicon = ?, shortcut = ?, folder_id = ?,
			is_pinned = ?, click_count = ?, updated_at = ?
		 WHERE id = ?`,
		desc, ogImage, favicon, shortcut, folderID, pinnedInt, totalClicks, now, keepID,
	); err != nil {
		return nil, 0, err
	}

	if err := r.syncBookmarkTags(keepID, mergedTags); err != nil {
		return nil, 0, err
	}

	// Re-point collection memberships and delete duplicates
	for _, rm := range toRemove {
		// Fetch collections containing rm.ID first, close rows, then insert/delete
		colRows, qErr := r.db.Query(`SELECT collection_id, sort_order FROM collection_bookmarks WHERE bookmark_id = ?`, rm.ID)
		var colRefs []struct {
			colID string
			order int
		}
		if qErr == nil {
			for colRows.Next() {
				var c struct {
					colID string
					order int
				}
				if colRows.Scan(&c.colID, &c.order) == nil {
					colRefs = append(colRefs, c)
				}
			}
			colRows.Close()
		}
		for _, ref := range colRefs {
			_, _ = r.db.Exec(`INSERT OR IGNORE INTO collection_bookmarks (collection_id, bookmark_id, sort_order) VALUES (?, ?, ?)`, ref.colID, keepID, ref.order)
		}
		_, _ = r.db.Exec(`DELETE FROM bookmarks WHERE id = ?`, rm.ID)
	}

	updated, err := r.GetBookmark(user, keepID)
	return updated, len(toRemove), err
}

// -------------------------------------------------------------------------
// Collections (Onboarding Portal Packs & Public Share Pages)
// -------------------------------------------------------------------------

type SaveCollectionInput struct {
	Title       string   `json:"title"`
	Description string   `json:"description"`
	Icon        string   `json:"icon"`
	Color       string   `json:"color"`
	IsPinned    bool     `json:"is_pinned"`
	IsPublic    bool     `json:"is_public"`
	SortOrder   int      `json:"sort_order"`
	BookmarkIDs []string `json:"bookmark_ids"`
}

func generateShareToken() string {
	buf := make([]byte, 12)
	if _, err := rand.Read(buf); err != nil {
		return fmt.Sprintf("%x", time.Now().UnixNano())
	}
	return hex.EncodeToString(buf)
}

func (r *Repository) loadCollectionBookmarkIDs() (map[string][]string, error) {
	rows, err := r.db.Query(`SELECT collection_id, bookmark_id FROM collection_bookmarks ORDER BY sort_order ASC, bookmark_id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	m := make(map[string][]string)
	for rows.Next() {
		var cid, bid string
		if err := rows.Scan(&cid, &bid); err != nil {
			return nil, err
		}
		m[cid] = append(m[cid], bid)
	}
	return m, rows.Err()
}

func (r *Repository) ListCollections(user *model.User) ([]model.Collection, error) {
	visible, err := r.listVisibleBookmarksRaw(user, false)
	if err != nil {
		return nil, err
	}
	bmByID := make(map[string]model.Bookmark, len(visible))
	for _, b := range visible {
		bmByID[b.ID] = b
	}
	colBms, err := r.loadCollectionBookmarkIDs()
	if err != nil {
		return nil, err
	}

	rows, err := r.db.Query(`
		SELECT id, title, description, icon, color, is_pinned, is_public, share_token, sort_order, creator_id, creator_name, created_at, updated_at
		FROM collections
		ORDER BY is_pinned DESC, sort_order ASC, created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Collection, 0)
	for rows.Next() {
		var c model.Collection
		var pinned, pub int
		if err := rows.Scan(
			&c.ID, &c.Title, &c.Description, &c.Icon, &c.Color, &pinned, &pub,
			&c.ShareToken, &c.SortOrder, &c.CreatorID, &c.CreatorName, &c.CreatedAt, &c.UpdatedAt,
		); err != nil {
			return nil, err
		}
		c.IsPinned = pinned != 0
		c.IsPublic = pub != 0
		c.CanEdit = user.IsAdmin || (c.CreatorID > 0 && c.CreatorID == user.ID)
		rawIDs := colBms[c.ID]
		c.BookmarkIDs = make([]string, 0, len(rawIDs))
		c.Bookmarks = make([]model.Bookmark, 0, len(rawIDs))
		for _, bid := range rawIDs {
			if bm, ok := bmByID[bid]; ok {
				c.BookmarkIDs = append(c.BookmarkIDs, bid)
				c.Bookmarks = append(c.Bookmarks, bm)
			}
		}
		c.BookmarkCount = len(c.Bookmarks)
		list = append(list, c)
	}
	return list, rows.Err()
}

func (r *Repository) GetCollection(user *model.User, id string) (*model.Collection, error) {
	all, err := r.ListCollections(user)
	if err != nil {
		return nil, err
	}
	for i := range all {
		if all[i].ID == id {
			return &all[i], nil
		}
	}
	return nil, ErrNotFound
}

func (r *Repository) CreateCollection(user *model.User, in SaveCollectionInput) (*model.Collection, error) {
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, ErrInvalid
	}
	icon := strings.TrimSpace(in.Icon)
	if icon == "" {
		icon = "sparkles"
	}
	color := strings.TrimSpace(in.Color)
	if color == "" {
		color = "brand"
	}
	now := time.Now().UTC().Format(time.RFC3339)
	id := "col-" + uuid.NewString()[:8]
	pinnedInt := 0
	if in.IsPinned {
		pinnedInt = 1
	}
	pubInt := 0
	token := ""
	if in.IsPublic {
		pubInt = 1
		token = generateShareToken()
	}

	if _, err := r.db.Exec(
		`INSERT INTO collections (id, title, description, icon, color, is_pinned, is_public, share_token, sort_order, creator_id, creator_name, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, title, strings.TrimSpace(in.Description), icon, color, pinnedInt, pubInt, token, in.SortOrder,
		user.ID, user.Nickname, now, now,
	); err != nil {
		return nil, err
	}
	if err := r.syncCollectionBookmarks(user, id, in.BookmarkIDs); err != nil {
		return nil, err
	}
	return r.GetCollection(user, id)
}

func (r *Repository) UpdateCollection(user *model.User, id string, in SaveCollectionInput) (*model.Collection, error) {
	existing, err := r.GetCollection(user, id)
	if err != nil {
		return nil, err
	}
	if !existing.CanEdit {
		return nil, ErrForbidden
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, ErrInvalid
	}
	icon := strings.TrimSpace(in.Icon)
	if icon == "" {
		icon = existing.Icon
	}
	color := strings.TrimSpace(in.Color)
	if color == "" {
		color = existing.Color
	}
	pinnedInt := 0
	if in.IsPinned {
		pinnedInt = 1
	}
	pubInt := 0
	token := existing.ShareToken
	if in.IsPublic {
		pubInt = 1
		if token == "" {
			token = generateShareToken()
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)

	if _, err := r.db.Exec(
		`UPDATE collections SET title = ?, description = ?, icon = ?, color = ?, is_pinned = ?, is_public = ?, share_token = ?, sort_order = ?, updated_at = ?
		 WHERE id = ?`,
		title, strings.TrimSpace(in.Description), icon, color, pinnedInt, pubInt, token, in.SortOrder, now, id,
	); err != nil {
		return nil, err
	}
	if err := r.syncCollectionBookmarks(user, id, in.BookmarkIDs); err != nil {
		return nil, err
	}
	return r.GetCollection(user, id)
}

func (r *Repository) ToggleCollectionShare(user *model.User, id string, isPublic bool, regenerate bool) (*model.Collection, error) {
	existing, err := r.GetCollection(user, id)
	if err != nil {
		return nil, err
	}
	if !existing.CanEdit {
		return nil, ErrForbidden
	}
	token := existing.ShareToken
	if isPublic && (token == "" || regenerate) {
		token = generateShareToken()
	}
	pubInt := 0
	if isPublic {
		pubInt = 1
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if _, err := r.db.Exec(
		`UPDATE collections SET is_public = ?, share_token = ?, updated_at = ? WHERE id = ?`,
		pubInt, token, now, id,
	); err != nil {
		return nil, err
	}
	return r.GetCollection(user, id)
}

func (r *Repository) DeleteCollection(user *model.User, id string) error {
	existing, err := r.GetCollection(user, id)
	if err != nil {
		return err
	}
	if !existing.CanEdit {
		return ErrForbidden
	}
	_, err = r.db.Exec(`DELETE FROM collections WHERE id = ?`, id)
	return err
}

func (r *Repository) syncCollectionBookmarks(user *model.User, colID string, bookmarkIDs []string) error {
	if _, err := r.db.Exec(`DELETE FROM collection_bookmarks WHERE collection_id = ?`, colID); err != nil {
		return err
	}
	seen := make(map[string]bool)
	order := 0
	for _, raw := range bookmarkIDs {
		bid := strings.TrimSpace(raw)
		if bid == "" || seen[bid] {
			continue
		}
		seen[bid] = true
		// Ensure bookmark exists and user can view it
		if _, err := r.GetBookmark(user, bid); err != nil {
			continue
		}
		order++
		if _, err := r.db.Exec(
			`INSERT OR IGNORE INTO collection_bookmarks (collection_id, bookmark_id, sort_order) VALUES (?, ?, ?)`,
			colID, bid, order,
		); err != nil {
			return err
		}
	}
	return nil
}

// GetPublicCollection returns strictly privacy-isolated public collection view (/c/:token).
// Only includes non-archived bookmarks with visibility == 'all' so private/dept bookmarks NEVER leak!
func (r *Repository) GetPublicCollection(token string) (*model.PublicCollectionView, error) {
	t := strings.TrimSpace(token)
	if t == "" {
		return nil, ErrNotFound
	}
	var view model.PublicCollectionView
	var isPublic int
	err := r.db.QueryRow(`
		SELECT id, title, description, icon, color, is_public, updated_at
		FROM collections WHERE share_token = ?
	`, t).Scan(&view.ID, &view.Title, &view.Description, &view.Icon, &view.Color, &isPublic, &view.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) || isPublic == 0 {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}

	tagsMap, err := r.loadAllTagsMap()
	if err != nil {
		return nil, err
	}
	folderNames, _, err := r.loadFolderNameMap()
	if err != nil {
		return nil, err
	}

	rows, err := r.db.Query(`
		SELECT b.id, b.title, b.url, b.shortcut, b.description, b.og_image, b.favicon, b.folder_id, b.click_count
		FROM collection_bookmarks cb
		JOIN bookmarks b ON b.id = cb.bookmark_id
		WHERE cb.collection_id = ? AND b.is_archived = 0 AND b.visibility = 'all'
		ORDER BY cb.sort_order ASC, b.is_pinned DESC, b.click_count DESC
	`, view.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	view.Bookmarks = make([]model.PublicBookmarkItem, 0)
	for rows.Next() {
		var item model.PublicBookmarkItem
		var fid string
		if err := rows.Scan(
			&item.ID, &item.Title, &item.URL, &item.Shortcut, &item.Description,
			&item.OGImage, &item.Favicon, &fid, &item.ClickCount,
		); err != nil {
			return nil, err
		}
		item.FolderName = folderNames[fid]
		tgs := make([]string, 0)
		for _, tg := range tagsMap[item.ID] {
			tgs = append(tgs, tg.Name)
		}
		item.Tags = tgs
		view.Bookmarks = append(view.Bookmarks, item)
	}
	return &view, rows.Err()
}

func (r *Repository) RecordPublicCollectionClick(token, bookmarkID string) (int64, error) {
	view, err := r.GetPublicCollection(token)
	if err != nil {
		return 0, err
	}
	found := slices.ContainsFunc(view.Bookmarks, func(b model.PublicBookmarkItem) bool {
		return b.ID == bookmarkID
	})
	if !found {
		return 0, ErrNotFound
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if _, err := r.db.Exec(`UPDATE bookmarks SET click_count = click_count + 1, last_clicked_at = ? WHERE id = ?`, now, bookmarkID); err != nil {
		return 0, err
	}
	var count int64
	_ = r.db.QueryRow(`SELECT click_count FROM bookmarks WHERE id = ?`, bookmarkID).Scan(&count)
	return count, nil
}
