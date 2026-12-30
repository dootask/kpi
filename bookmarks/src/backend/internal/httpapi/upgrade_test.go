package httpapi

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dootask/bookmarks/internal/db"
	"github.com/dootask/bookmarks/internal/model"
	"github.com/dootask/bookmarks/internal/repo"
	_ "modernc.org/sqlite"
)

func doJSONReq(t *testing.T, h http.Handler, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestSmoothMigrationPreservesLegacyData(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "legacy.db")
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	// Simulate pre-upgrade bookmarks table WITHOUT normalized_url, shortcut, or collections table
	_, err = rawDB.Exec(`
		CREATE TABLE folders (
			id TEXT PRIMARY KEY, parent_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
			icon TEXT NOT NULL DEFAULT 'folder', color TEXT NOT NULL DEFAULT 'brand',
			sort_order INTEGER NOT NULL DEFAULT 0, created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL, updated_at TEXT NOT NULL
		);
		CREATE TABLE tags (
			id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
			color TEXT NOT NULL DEFAULT 'info', created_at TEXT NOT NULL
		);
		CREATE TABLE bookmarks (
			id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '', og_image TEXT NOT NULL DEFAULT '',
			favicon TEXT NOT NULL DEFAULT '', folder_id TEXT NOT NULL DEFAULT '',
			visibility TEXT NOT NULL DEFAULT 'all', department_ids TEXT NOT NULL DEFAULT '[]',
			is_pinned INTEGER NOT NULL DEFAULT 0, pin_order INTEGER NOT NULL DEFAULT 0,
			click_count INTEGER NOT NULL DEFAULT 0, last_clicked_at TEXT NOT NULL DEFAULT '',
			health_status TEXT NOT NULL DEFAULT 'unknown', http_status INTEGER NOT NULL DEFAULT 0,
			health_error TEXT NOT NULL DEFAULT '', consecutive_failures INTEGER NOT NULL DEFAULT 0,
			last_checked_at TEXT NOT NULL DEFAULT '', is_archived INTEGER NOT NULL DEFAULT 0,
			creator_id INTEGER NOT NULL DEFAULT 0, creator_name TEXT NOT NULL DEFAULT '',
			creator_avatar TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
		);
		INSERT INTO bookmarks (id, title, url, is_pinned, click_count, created_at, updated_at)
		VALUES ('bm-legacy-1', 'Existing Portal', 'https://www.Example.com/Home/?utm_source=x', 1, 42, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
	`)
	if err != nil {
		t.Fatal(err)
	}
	_ = rawDB.Close()

	// Re-open with db.Open -> must migrate seamlessly without losing existing rows
	migrated, err := db.Open(db.Options{Path: dbPath, SkipSeed: false})
	if err != nil {
		t.Fatalf("db.Open migration failed: %v", err)
	}
	defer migrated.Close()

	var normURL string
	var clicks int
	if err := migrated.QueryRow(`SELECT normalized_url, click_count FROM bookmarks WHERE id = 'bm-legacy-1'`).Scan(&normURL, &clicks); err != nil {
		t.Fatalf("existing row missing after migration: %v", err)
	}
	if normURL != "example.com/Home" || clicks != 42 {
		t.Errorf("unexpected migrated row: norm=%q clicks=%d", normURL, clicks)
	}

	// Default onboarding collection should also be auto-seeded referencing existing row
	var colCount int
	if err := migrated.QueryRow(`SELECT COUNT(*) FROM collections`).Scan(&colCount); err != nil || colCount != 1 {
		t.Errorf("expected 1 auto-seeded collection, got count=%d err=%v", colCount, err)
	}
}

func TestImportExportAndBatchAndBrokenCleanup(t *testing.T) {
	srv, repository, _ := setupTestServer(t)
	h := srv.Handler()

	// 1. Import preview & commit Netscape HTML with nested folders + duplicate detection
	netscapeHTML := `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>Team Docs</H3>
  <DL><p>
    <DT><H3>Frontend</H3>
    <DL><p>
      <DT><A HREF="https://react.dev/" TAGS="react,ui" SHORTCUTURL="react">React Docs</A>
      <DD>Official React documentation
      <DT><A HREF="https://www.react.dev/?utm_source=browser">React Duplicate</A>
    </DL><p>
    <DT><A HREF="https://vite.dev/">Vite</A>
  </DL><p>
</DL><p>`

	prevRec := doJSONReq(t, h, http.MethodPost, "/api/bookmarks/import/preview", "dta_admin", map[string]any{
		"format":  "auto",
		"content": netscapeHTML,
	})
	if prevRec.Code != http.StatusOK {
		t.Fatalf("import preview failed: %d %s", prevRec.Code, prevRec.Body.String())
	}
	var prev repo.ImportPreviewResult
	_ = json.Unmarshal(prevRec.Body.Bytes(), &prev)
	if prev.TotalCount != 3 || prev.DuplicateCount != 1 {
		t.Fatalf("expected total=3 dup=1, got %+v", prev)
	}

	commitRec := doJSONReq(t, h, http.MethodPost, "/api/bookmarks/import", "dta_admin", map[string]any{
		"format":           "netscape",
		"content":          netscapeHTML,
		"visibility":       "all",
		"preserve_folders": true,
		"skip_duplicates":  true,
	})
	if commitRec.Code != http.StatusOK {
		t.Fatalf("import commit failed: %d %s", commitRec.Code, commitRec.Body.String())
	}
	var impRes repo.ImportCommitResult
	_ = json.Unmarshal(commitRec.Body.Bytes(), &impRes)
	if impRes.Imported != 2 || impRes.SkippedDuplicates != 1 || impRes.FoldersCreated != 2 {
		t.Fatalf("unexpected import result: %+v", impRes)
	}

	// 2. Export Netscape / JSON / CSV
	for _, tc := range []struct {
		fmt     string
		snippet string
	}{
		{"netscape", "NETSCAPE-Bookmark-file-1"},
		{"json", "bookmarks-export-v1"},
		{"csv", "React Docs"},
	} {
		rec := doJSONReq(t, h, http.MethodGet, "/api/bookmarks/export?format="+tc.fmt, "dta_admin", nil)
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), tc.snippet) {
			t.Errorf("export %s failed: status=%d body=%s", tc.fmt, rec.Code, rec.Body.String())
		}
	}

	// 3. Batch operations (add_tags, pin, archive)
	listRec := doJSONReq(t, h, http.MethodGet, "/api/bookmarks", "dta_admin", nil)
	var listResp struct {
		Bookmarks []model.Bookmark `json:"bookmarks"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if len(listResp.Bookmarks) != 2 {
		t.Fatalf("expected 2 imported bookmarks, got %d", len(listResp.Bookmarks))
	}
	ids := []string{listResp.Bookmarks[0].ID, listResp.Bookmarks[1].ID}

	batchRec := doJSONReq(t, h, http.MethodPost, "/api/bookmarks/batch", "dta_admin", map[string]any{
		"ids":    ids,
		"action": "add_tags",
		"tags":   []string{"batch-tag"},
	})
	if batchRec.Code != http.StatusOK {
		t.Fatalf("batch add_tags failed: %d %s", batchRec.Code, batchRec.Body.String())
	}

	// 4. Mark one bookmark broken and test one-click broken cleanup
	_ = repository.UpdateBookmarkHealth(ids[0], model.HealthBroken, 404, "Not Found", 2, "2026-12-29T00:00:00Z")
	cleanRec := doJSONReq(t, h, http.MethodPost, "/api/bookmarks/broken/cleanup", "dta_admin", map[string]any{
		"mode": "archive",
	})
	if cleanRec.Code != http.StatusOK {
		t.Fatalf("broken cleanup failed: %d %s", cleanRec.Code, cleanRec.Body.String())
	}
	var cleanRes repo.BatchActionResult
	_ = json.Unmarshal(cleanRec.Body.Bytes(), &cleanRes)
	if cleanRes.Affected != 1 {
		t.Fatalf("expected 1 broken bookmark archived, got %+v", cleanRes)
	}
}

func TestCollectionsPublicSharePrivacyAndDuplicateMerge(t *testing.T) {
	srv, repository, _ := setupTestServer(t)
	h := srv.Handler()

	admin := &model.User{ID: 1, Nickname: "Admin", IsAdmin: true}
	bPublic, _ := repository.CreateBookmark(admin, repo.CreateBookmarkInput{
		Title: "Public Portal", URL: "https://example.com/portal",
		Visibility: model.VisibilityAll, Tags: []string{"core"},
	})
	bPrivate, _ := repository.CreateBookmark(admin, repo.CreateBookmarkInput{
		Title: "Admin Private", URL: "https://example.com/private",
		Visibility: model.VisibilityPersonal,
	})
	// Duplicate of bPublic with tracking params + extra tag + clicks
	bDup, _ := repository.CreateBookmark(admin, repo.CreateBookmarkInput{
		Title: "Public Portal Copy", URL: "http://www.example.com/portal/?utm_campaign=mail",
		Visibility: model.VisibilityAll, Tags: []string{"extra"}, IsPinned: true, Description: "Filled desc",
	})
	_, _ = repository.RecordClick(admin, bPublic.ID)
	_, _ = repository.RecordClick(admin, bDup.ID)
	_, _ = repository.RecordClick(admin, bDup.ID)

	// 1. Create public collection containing both public + private bookmarks
	createColRec := doJSONReq(t, h, http.MethodPost, "/api/collections", "dta_admin", map[string]any{
		"title":        "Onboarding Pack",
		"description":  "Day 1 essentials",
		"is_pinned":    true,
		"is_public":    true,
		"bookmark_ids": []string{bPublic.ID, bPrivate.ID, bDup.ID},
	})
	if createColRec.Code != http.StatusCreated {
		t.Fatalf("create collection failed: %d %s", createColRec.Code, createColRec.Body.String())
	}
	var colResp struct {
		Collection model.Collection `json:"collection"`
	}
	_ = json.Unmarshal(createColRec.Body.Bytes(), &colResp)
	if !colResp.Collection.IsPublic || colResp.Collection.ShareToken == "" {
		t.Fatalf("expected share token, got %+v", colResp.Collection)
	}

	// 2. Public collection endpoint works WITHOUT Authorization header and NEVER leaks personal bookmark!
	pubRec := doJSONReq(t, h, http.MethodGet, "/api/public/collections/"+colResp.Collection.ShareToken, "", nil)
	if pubRec.Code != http.StatusOK {
		t.Fatalf("public collection GET failed: %d %s", pubRec.Code, pubRec.Body.String())
	}
	var pubResp struct {
		Collection model.PublicCollectionView `json:"collection"`
	}
	_ = json.Unmarshal(pubRec.Body.Bytes(), &pubResp)
	for _, item := range pubResp.Collection.Bookmarks {
		if item.ID == bPrivate.ID {
			t.Fatalf("SECURITY FAILURE: personal bookmark leaked into public collection!")
		}
	}
	if len(pubResp.Collection.Bookmarks) != 2 {
		t.Fatalf("expected 2 public bookmarks in collection, got %d", len(pubResp.Collection.Bookmarks))
	}

	// 3. Duplicate detection + merge
	dupListRec := doJSONReq(t, h, http.MethodGet, "/api/bookmarks/duplicates", "dta_admin", nil)
	var dupResp struct {
		Groups []model.DuplicateGroup `json:"groups"`
	}
	_ = json.Unmarshal(dupListRec.Body.Bytes(), &dupResp)
	if len(dupResp.Groups) != 1 || len(dupResp.Groups[0].Bookmarks) != 2 {
		t.Fatalf("expected 1 duplicate group of 2, got %+v", dupResp.Groups)
	}

	mergeRec := doJSONReq(t, h, http.MethodPost, "/api/bookmarks/duplicates/merge", "dta_admin", map[string]any{
		"keep_id":    bPublic.ID,
		"remove_ids": []string{bDup.ID},
	})
	if mergeRec.Code != http.StatusOK {
		t.Fatalf("merge duplicates failed: %d %s", mergeRec.Code, mergeRec.Body.String())
	}
	var merged struct {
		Bookmark model.Bookmark `json:"bookmark"`
		Removed  int            `json:"removed"`
	}
	_ = json.Unmarshal(mergeRec.Body.Bytes(), &merged)
	if merged.Removed != 1 || merged.Bookmark.ClickCount != 3 || !merged.Bookmark.IsPinned || merged.Bookmark.Description != "Filled desc" || len(merged.Bookmark.Tags) != 2 {
		t.Fatalf("unexpected merged bookmark state: %+v", merged)
	}
}
