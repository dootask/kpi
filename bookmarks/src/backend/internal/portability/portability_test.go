package portability

import (
	"bytes"
	"strings"
	"testing"

	"github.com/dootask/bookmarks/internal/model"
)

func TestParseNetscapeHTMLNestedFolders(t *testing.T) {
	sample := `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000">书签栏</H3>
    <DL><p>
        <DT><H3 ADD_DATE="1700000001">研发中心</H3>
        <DL><p>
            <DT><H3 ADD_DATE="1700000002">后端架构</H3>
            <DL><p>
                <DT><A HREF="https://go.dev/doc/" TAGS="go,docs" SHORTCUTURL="go">Go 官方文档</A>
                <DD>Go standard library and guides
            </DL><p>
            <DT><A HREF="https://github.com">GitHub</A>
        </DL><p>
        <DT><A HREF="javascript:alert(1)">Unsafe Bookmarklet</A>
        <DT><A HREF="https://www.figma.com/">Figma</A>
    </DL><p>
</DL><p>`

	res, err := ParseImport("auto", sample)
	if err != nil {
		t.Fatalf("ParseImport failed: %v", err)
	}
	if res.DetectedFormat != "netscape" {
		t.Fatalf("expected detected_format=netscape, got %q", res.DetectedFormat)
	}
	if res.InvalidCount != 1 {
		t.Errorf("expected 1 invalid bookmarklet skipped, got %d", res.InvalidCount)
	}
	if len(res.Items) != 3 {
		t.Fatalf("expected 3 valid bookmarks, got %d: %+v", len(res.Items), res.Items)
	}

	// Item 0: nested folder path ["研发中心", "后端架构"] (root "书签栏" stripped)
	if strings.Join(res.Items[0].FolderPath, "/") != "研发中心/后端架构" {
		t.Errorf("unexpected folder path for item 0: %v", res.Items[0].FolderPath)
	}
	if res.Items[0].Description != "Go standard library and guides" {
		t.Errorf("unexpected description: %q", res.Items[0].Description)
	}
	if res.Items[0].Shortcut != "go" || len(res.Items[0].Tags) != 2 {
		t.Errorf("unexpected shortcut/tags: %+v", res.Items[0])
	}

	// Item 1: folder path ["研发中心"]
	if strings.Join(res.Items[1].FolderPath, "/") != "研发中心" {
		t.Errorf("unexpected folder path for item 1: %v", res.Items[1].FolderPath)
	}

	// Item 2: root level []
	if len(res.Items[2].FolderPath) != 0 {
		t.Errorf("expected empty folder path for item 2, got %v", res.Items[2].FolderPath)
	}
}

func TestExportAndRoundTrip(t *testing.T) {
	folders := []model.Folder{
		{ID: "f1", ParentID: "", Name: "Engineering"},
		{ID: "f2", ParentID: "f1", Name: "Docs"},
	}
	bookmarks := []model.Bookmark{
		{
			ID:          "b1",
			Title:       "=Formula Title",
			URL:         "https://example.com/a",
			Description: "Desc A",
			Shortcut:    "exa",
			FolderID:    "f2",
			Visibility:  model.VisibilityAll,
			IsPinned:    true,
			Tags:        []model.Tag{{Name: "docs"}, {Name: "team"}},
			CreatedAt:   "2026-12-01T00:00:00Z",
		},
	}

	// Netscape HTML round-trip
	htmlBytes := ExportNetscapeHTML(folders, bookmarks)
	parsedHTML, err := ParseImport("netscape", string(htmlBytes))
	if err != nil {
		t.Fatalf("round-trip netscape parse failed: %v", err)
	}
	if len(parsedHTML.Items) != 1 || strings.Join(parsedHTML.Items[0].FolderPath, "/") != "Engineering/Docs" {
		t.Fatalf("netscape round-trip mismatch: %+v", parsedHTML.Items)
	}

	// JSON round-trip
	jsonBytes, err := ExportJSON(folders, bookmarks)
	if err != nil {
		t.Fatal(err)
	}
	parsedJSON, err := ParseImport("json", string(jsonBytes))
	if err != nil || len(parsedJSON.Items) != 1 || parsedJSON.Items[0].Shortcut != "exa" {
		t.Fatalf("json round-trip mismatch: err=%v items=%+v", err, parsedJSON)
	}

	// CSV export has UTF-8 BOM and neutralizes formula injection
	csvBytes, err := ExportCSV(folders, bookmarks)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(csvBytes, []byte{0xEF, 0xBB, 0xBF}) {
		t.Errorf("expected CSV to start with UTF-8 BOM")
	}
	if !strings.Contains(string(csvBytes), "'=Formula Title") {
		t.Errorf("expected CSV formula injection neutralization, got: %s", string(csvBytes))
	}
	parsedCSV, err := ParseImport("csv", string(csvBytes))
	if err != nil || len(parsedCSV.Items) != 1 {
		t.Fatalf("csv round-trip failed: err=%v res=%+v", err, parsedCSV)
	}
}
