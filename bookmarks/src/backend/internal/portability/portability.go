package portability

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/bookmarks/internal/model"
	"github.com/dootask/bookmarks/internal/urlnorm"
	xhtml "golang.org/x/net/html"
)

var (
	ErrEmptyContent = errors.New("import content is empty")
	ErrUnsupported  = errors.New("unsupported import format")
)

type ImportItem struct {
	Title         string   `json:"title"`
	URL           string   `json:"url"`
	NormalizedURL string   `json:"normalized_url"`
	Description   string   `json:"description"`
	Favicon       string   `json:"favicon,omitempty"`
	Shortcut      string   `json:"shortcut,omitempty"`
	FolderPath    []string `json:"folder_path"`
	Tags          []string `json:"tags"`
	IsPinned      bool     `json:"is_pinned,omitempty"`
	IsDuplicate   bool     `json:"is_duplicate"`
	DuplicateOf   string   `json:"duplicate_of,omitempty"`
}

type ParseResult struct {
	DetectedFormat string       `json:"detected_format"`
	Items          []ImportItem `json:"items"`
	FolderPaths    [][]string   `json:"folder_paths"`
	InvalidCount   int          `json:"invalid_count"`
}

// DetectFormat identifies whether content is netscape HTML, json, or csv.
func DetectFormat(format, content string) string {
	f := strings.ToLower(strings.TrimSpace(format))
	if f == "netscape" || f == "html" {
		return "netscape"
	}
	if f == "json" || f == "csv" {
		return f
	}
	trimmed := strings.TrimSpace(strings.TrimPrefix(content, "\ufeff"))
	upper := strings.ToUpper(trimmed)
	if strings.Contains(upper, "NETSCAPE-BOOKMARK-FILE") ||
		strings.Contains(upper, "<DL>") ||
		strings.Contains(upper, "<A HREF=") {
		return "netscape"
	}
	if strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "[") {
		return "json"
	}
	return "csv"
}

// ParseImport parses browser Netscape HTML, JSON, or CSV bookmark payloads.
func ParseImport(format, content string) (*ParseResult, error) {
	clean := strings.TrimPrefix(content, "\ufeff")
	if strings.TrimSpace(clean) == "" {
		return nil, ErrEmptyContent
	}
	detected := DetectFormat(format, clean)

	var (
		items        []ImportItem
		invalidCount int
		err          error
	)
	switch detected {
	case "netscape":
		items, invalidCount, err = parseNetscapeHTML(clean)
	case "json":
		items, invalidCount, err = parseJSON(clean)
	case "csv":
		items, invalidCount, err = parseCSV(clean)
	default:
		return nil, ErrUnsupported
	}
	if err != nil {
		return nil, err
	}

	folderSet := make(map[string][]string)
	for _, it := range items {
		if len(it.FolderPath) > 0 {
			key := strings.Join(it.FolderPath, "\x00")
			if _, ok := folderSet[key]; !ok {
				cp := append([]string(nil), it.FolderPath...)
				folderSet[key] = cp
			}
		}
	}
	folderPaths := make([][]string, 0, len(folderSet))
	for _, fp := range folderSet {
		folderPaths = append(folderPaths, fp)
	}
	sort.Slice(folderPaths, func(i, j int) bool {
		return strings.Join(folderPaths[i], "/") < strings.Join(folderPaths[j], "/")
	})

	if items == nil {
		items = []ImportItem{}
	}
	return &ParseResult{
		DetectedFormat: detected,
		Items:          items,
		FolderPaths:    folderPaths,
		InvalidCount:   invalidCount,
	}, nil
}

var ignoredRootFolderNames = map[string]bool{
	"bookmarks":         true,
	"bookmarks bar":     true,
	"bookmarks menu":    true,
	"bookmarks toolbar": true,
	"other bookmarks":   true,
	"favorites bar":     true,
	"favorites":         true,
	"书签":                true,
	"书签栏":               true,
	"书签菜单":              true,
	"书签工具栏":             true,
	"其他书签":              true,
	"收藏夹栏":              true,
	"收藏夹":               true,
}

// parseNetscapeHTML uses the streaming HTML tokenizer to accurately track
// nested <H3> + <DL> ... </DL> folder stacks even with unclosed <DT>/<p> tags
// produced by Chrome, Edge, Firefox, and Safari exports.
func parseNetscapeHTML(raw string) ([]ImportItem, int, error) {
	z := xhtml.NewTokenizer(strings.NewReader(raw))

	var (
		folderStack   []string
		dlDepth       int
		folderAtDepth = make(map[int]bool) // marks whether a given DL depth pushed a folder name
		pendingFolder string
		inH3          bool
		h3Text        strings.Builder
		inA           bool
		currentItem   *ImportItem
		aText         strings.Builder
		inDD          bool
		ddText        strings.Builder
		items         []ImportItem
		invalidCount  int
	)

	flushDD := func() {
		if inDD {
			if len(items) > 0 {
				desc := strings.Join(strings.Fields(ddText.String()), " ")
				if desc != "" && items[len(items)-1].Description == "" {
					items[len(items)-1].Description = desc
				}
			}
			inDD = false
			ddText.Reset()
		}
	}

	for {
		tt := z.Next()
		if tt == xhtml.ErrorToken {
			if errors.Is(z.Err(), io.EOF) {
				break
			}
			return nil, 0, z.Err()
		}

		switch tt {
		case xhtml.StartTagToken, xhtml.SelfClosingTagToken:
			tn, hasAttr := z.TagName()
			tag := strings.ToLower(string(tn))

			if tag != "dd" {
				flushDD()
			}

			switch tag {
			case "dl":
				dlDepth++
				if pendingFolder != "" {
					folderStack = append(folderStack, pendingFolder)
					folderAtDepth[dlDepth] = true
					pendingFolder = ""
				}
			case "h3":
				inH3 = true
				h3Text.Reset()
			case "a":
				attrs := make(map[string]string)
				for hasAttr {
					k, v, more := z.TagAttr()
					attrs[strings.ToLower(string(k))] = string(v)
					hasAttr = more
				}
				href := strings.TrimSpace(attrs["href"])
				icon := strings.TrimSpace(attrs["icon_uri"])
				if icon == "" {
					cand := strings.TrimSpace(attrs["icon"])
					if strings.HasPrefix(strings.ToLower(cand), "http://") || strings.HasPrefix(strings.ToLower(cand), "https://") {
						icon = cand
					}
				}
				var tags []string
				if rawTags := strings.TrimSpace(attrs["tags"]); rawTags != "" {
					for _, part := range strings.Split(rawTags, ",") {
						if p := strings.TrimSpace(part); p != "" {
							tags = append(tags, p)
						}
					}
				}
				fp := cleanFolderPath(folderStack)
				currentItem = &ImportItem{
					URL:        href,
					Favicon:    icon,
					FolderPath: fp,
					Tags:       tags,
					Shortcut:   urlnorm.SanitizeShortcut(attrs["shortcuturl"]),
				}
				inA = true
				aText.Reset()
			case "dd":
				inDD = true
				ddText.Reset()
			}

		case xhtml.EndTagToken:
			tn, _ := z.TagName()
			tag := strings.ToLower(string(tn))
			switch tag {
			case "h3":
				if inH3 {
					pendingFolder = strings.Join(strings.Fields(h3Text.String()), " ")
					inH3 = false
				}
			case "a":
				if inA && currentItem != nil {
					title := strings.Join(strings.Fields(aText.String()), " ")
					currentItem.Title = title
					if ok, normalized := validateImportURL(currentItem.URL); ok {
						currentItem.NormalizedURL = normalized
						if currentItem.Title == "" {
							currentItem.Title = hostnameOrURL(currentItem.URL)
						}
						if currentItem.Tags == nil {
							currentItem.Tags = []string{}
						}
						items = append(items, *currentItem)
					} else {
						invalidCount++
					}
					currentItem = nil
					inA = false
				}
			case "dl":
				flushDD()
				if folderAtDepth[dlDepth] && len(folderStack) > 0 {
					folderStack = folderStack[:len(folderStack)-1]
					delete(folderAtDepth, dlDepth)
				}
				if dlDepth > 0 {
					dlDepth--
				}
				pendingFolder = ""
			case "dd":
				flushDD()
			}

		case xhtml.TextToken:
			txt := string(z.Text())
			if inH3 {
				h3Text.WriteString(txt)
			} else if inA {
				aText.WriteString(txt)
			} else if inDD {
				ddText.WriteString(txt)
			}
		}
	}
	flushDD()
	return items, invalidCount, nil
}

func cleanFolderPath(stack []string) []string {
	out := make([]string, 0, len(stack))
	for i, seg := range stack {
		s := strings.TrimSpace(seg)
		if s == "" {
			continue
		}
		if i == 0 && ignoredRootFolderNames[strings.ToLower(s)] {
			continue
		}
		out = append(out, s)
	}
	return out
}

type jsonImportItem struct {
	Title       string   `json:"title"`
	URL         string   `json:"url"`
	Description string   `json:"description"`
	Favicon     string   `json:"favicon"`
	Shortcut    string   `json:"shortcut"`
	Folder      string   `json:"folder"`
	FolderName  string   `json:"folder_name"`
	FolderPath  []string `json:"folder_path"`
	Tags        any      `json:"tags"`
	IsPinned    bool     `json:"is_pinned"`
}

func parseJSON(raw string) ([]ImportItem, int, error) {
	var rawItems []jsonImportItem
	trimmed := strings.TrimSpace(raw)
	if strings.HasPrefix(trimmed, "[") {
		if err := json.Unmarshal([]byte(trimmed), &rawItems); err != nil {
			return nil, 0, fmt.Errorf("invalid JSON array: %w", err)
		}
	} else {
		var envelope struct {
			Bookmarks []jsonImportItem `json:"bookmarks"`
			Items     []jsonImportItem `json:"items"`
		}
		if err := json.Unmarshal([]byte(trimmed), &envelope); err != nil {
			return nil, 0, fmt.Errorf("invalid JSON object: %w", err)
		}
		if len(envelope.Bookmarks) > 0 {
			rawItems = envelope.Bookmarks
		} else {
			rawItems = envelope.Items
		}
	}

	var items []ImportItem
	invalidCount := 0
	for _, ri := range rawItems {
		ok, norm := validateImportURL(ri.URL)
		if !ok {
			invalidCount++
			continue
		}
		fp := ri.FolderPath
		if len(fp) == 0 {
			folderStr := strings.TrimSpace(ri.Folder)
			if folderStr == "" {
				folderStr = strings.TrimSpace(ri.FolderName)
			}
			if folderStr != "" {
				for _, seg := range strings.Split(folderStr, "/") {
					if s := strings.TrimSpace(seg); s != "" {
						fp = append(fp, s)
					}
				}
			}
		}
		tags := extractFlexibleTags(ri.Tags)
		title := strings.TrimSpace(ri.Title)
		if title == "" {
			title = hostnameOrURL(ri.URL)
		}
		items = append(items, ImportItem{
			Title:         title,
			URL:           strings.TrimSpace(ri.URL),
			NormalizedURL: norm,
			Description:   strings.TrimSpace(ri.Description),
			Favicon:       safeHTTPURL(ri.Favicon),
			Shortcut:      urlnorm.SanitizeShortcut(ri.Shortcut),
			FolderPath:    fp,
			Tags:          tags,
			IsPinned:      ri.IsPinned,
		})
	}
	return items, invalidCount, nil
}

func extractFlexibleTags(v any) []string {
	out := []string{}
	switch t := v.(type) {
	case string:
		for _, p := range strings.Split(t, ",") {
			if s := strings.TrimSpace(p); s != "" {
				out = append(out, s)
			}
		}
	case []any:
		for _, elem := range t {
			switch e := elem.(type) {
			case string:
				if s := strings.TrimSpace(e); s != "" {
					out = append(out, s)
				}
			case map[string]any:
				if name, ok := e["name"].(string); ok && strings.TrimSpace(name) != "" {
					out = append(out, strings.TrimSpace(name))
				}
			}
		}
	}
	return out
}

func parseCSV(raw string) ([]ImportItem, int, error) {
	reader := csv.NewReader(strings.NewReader(raw))
	reader.FieldsPerRecord = -1
	reader.LazyQuotes = true

	records, err := reader.ReadAll()
	if err != nil {
		return nil, 0, fmt.Errorf("invalid CSV: %w", err)
	}
	if len(records) == 0 {
		return []ImportItem{}, 0, nil
	}

	headerIdx := map[string]int{}
	startRow := 0
	// Check if first row looks like a header
	firstRowHasHeader := false
	for idx, cell := range records[0] {
		key := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(cell, "\ufeff")))
		switch key {
		case "title", "name", "标题", "名称":
			headerIdx["title"] = idx
			firstRowHasHeader = true
		case "url", "link", "href", "网址", "链接":
			headerIdx["url"] = idx
			firstRowHasHeader = true
		case "description", "desc", "note", "简介", "描述", "说明":
			headerIdx["description"] = idx
		case "folder", "folder_name", "category", "文件夹", "目录", "分类":
			headerIdx["folder"] = idx
		case "tags", "tag", "标签":
			headerIdx["tags"] = idx
		case "shortcut", "alias", "短别名", "别名":
			headerIdx["shortcut"] = idx
		case "pinned", "is_pinned", "置顶":
			headerIdx["pinned"] = idx
		}
	}
	if firstRowHasHeader {
		startRow = 1
	} else {
		// Default positional: title, url, description, folder, tags
		headerIdx["title"] = 0
		headerIdx["url"] = 1
		headerIdx["description"] = 2
		headerIdx["folder"] = 3
		headerIdx["tags"] = 4
	}

	cellAt := func(row []string, key string) string {
		idx, ok := headerIdx[key]
		if !ok || idx < 0 || idx >= len(row) {
			return ""
		}
		return strings.TrimSpace(row[idx])
	}

	var items []ImportItem
	invalidCount := 0
	for _, row := range records[startRow:] {
		rawURL := cellAt(row, "url")
		ok, norm := validateImportURL(rawURL)
		if !ok {
			if rawURL != "" || cellAt(row, "title") != "" {
				invalidCount++
			}
			continue
		}
		title := cellAt(row, "title")
		if title == "" {
			title = hostnameOrURL(rawURL)
		}
		var fp []string
		if f := cellAt(row, "folder"); f != "" {
			for _, seg := range strings.Split(f, "/") {
				if s := strings.TrimSpace(seg); s != "" {
					fp = append(fp, s)
				}
			}
		}
		tags := []string{}
		if rawTags := cellAt(row, "tags"); rawTags != "" {
			for _, p := range strings.FieldsFunc(rawTags, func(r rune) bool { return r == ',' || r == ';' || r == '，' }) {
				if s := strings.TrimSpace(p); s != "" {
					tags = append(tags, s)
				}
			}
		}
		pinnedStr := strings.ToLower(cellAt(row, "pinned"))
		isPinned := pinnedStr == "true" || pinnedStr == "1" || pinnedStr == "yes" || pinnedStr == "是"
		items = append(items, ImportItem{
			Title:         title,
			URL:           rawURL,
			NormalizedURL: norm,
			Description:   cellAt(row, "description"),
			Shortcut:      urlnorm.SanitizeShortcut(cellAt(row, "shortcut")),
			FolderPath:    fp,
			Tags:          tags,
			IsPinned:      isPinned,
		})
	}
	return items, invalidCount, nil
}

func validateImportURL(raw string) (bool, string) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return false, ""
	}
	u, err := url.Parse(trimmed)
	if err != nil || u == nil {
		return false, ""
	}
	scheme := strings.ToLower(u.Scheme)
	if (scheme != "http" && scheme != "https") || u.Host == "" {
		return false, ""
	}
	return true, urlnorm.Normalize(trimmed)
}

func safeHTTPURL(raw string) string {
	ok, _ := validateImportURL(raw)
	if !ok {
		return ""
	}
	return strings.TrimSpace(raw)
}

func hostnameOrURL(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return raw
	}
	return u.Hostname()
}

// -------------------------------------------------------------------------
// Exporters: Netscape HTML, JSON, CSV (UTF-8 BOM)
// -------------------------------------------------------------------------

func ExportNetscapeHTML(folders []model.Folder, bookmarks []model.Bookmark) []byte {
	var b strings.Builder
	nowUnix := strconv.FormatInt(time.Now().Unix(), 10)
	b.WriteString("<!DOCTYPE NETSCAPE-Bookmark-file-1>\n")
	b.WriteString("<!-- This is an automatically generated file. It can be imported into Chrome, Edge, Firefox, or Safari. -->\n")
	b.WriteString("<META HTTP-EQUIV=\"Content-Type\" CONTENT=\"text/html; charset=UTF-8\">\n")
	b.WriteString("<TITLE>Bookmarks</TITLE>\n")
	b.WriteString("<H1>Bookmarks</H1>\n")
	b.WriteString("<DL><p>\n")

	folderByID := make(map[string]model.Folder, len(folders))
	childrenByParent := make(map[string][]model.Folder)
	for _, f := range folders {
		folderByID[f.ID] = f
		childrenByParent[f.ParentID] = append(childrenByParent[f.ParentID], f)
	}
	bmsByFolder := make(map[string][]model.Bookmark)
	for _, bm := range bookmarks {
		fid := bm.FolderID
		if fid != "" {
			if _, ok := folderByID[fid]; !ok {
				fid = ""
			}
		}
		bmsByFolder[fid] = append(bmsByFolder[fid], bm)
	}

	writeBookmark := func(bm model.Bookmark, indent string) {
		addDate := nowUnix
		if ts, err := time.Parse(time.RFC3339, bm.CreatedAt); err == nil {
			addDate = strconv.FormatInt(ts.Unix(), 10)
		}
		tagNames := make([]string, 0, len(bm.Tags))
		for _, tg := range bm.Tags {
			tagNames = append(tagNames, tg.Name)
		}
		b.WriteString(indent)
		b.WriteString(`<DT><A HREF="`)
		b.WriteString(html.EscapeString(bm.URL))
		b.WriteString(`" ADD_DATE="`)
		b.WriteString(addDate)
		b.WriteString(`"`)
		if bm.Favicon != "" {
			b.WriteString(` ICON_URI="`)
			b.WriteString(html.EscapeString(bm.Favicon))
			b.WriteString(`"`)
		}
		if len(tagNames) > 0 {
			b.WriteString(` TAGS="`)
			b.WriteString(html.EscapeString(strings.Join(tagNames, ",")))
			b.WriteString(`"`)
		}
		if bm.Shortcut != "" {
			b.WriteString(` SHORTCUTURL="`)
			b.WriteString(html.EscapeString(bm.Shortcut))
			b.WriteString(`"`)
		}
		b.WriteString(`>`)
		b.WriteString(html.EscapeString(bm.Title))
		b.WriteString("</A>\n")
		if bm.Description != "" {
			b.WriteString(indent)
			b.WriteString("<DD>")
			b.WriteString(html.EscapeString(bm.Description))
			b.WriteString("\n")
		}
	}

	// Recursively write folders that have bookmarks in their subtree
	visited := make(map[string]bool)
	var hasAnyBookmark func(folderID string, seen map[string]bool) bool
	hasAnyBookmark = func(folderID string, seen map[string]bool) bool {
		if seen[folderID] {
			return false
		}
		seen[folderID] = true
		if len(bmsByFolder[folderID]) > 0 {
			return true
		}
		for _, ch := range childrenByParent[folderID] {
			if hasAnyBookmark(ch.ID, seen) {
				return true
			}
		}
		return false
	}

	var writeFolder func(f model.Folder, depth int)
	writeFolder = func(f model.Folder, depth int) {
		if visited[f.ID] || !hasAnyBookmark(f.ID, make(map[string]bool)) {
			return
		}
		visited[f.ID] = true
		indent := strings.Repeat("    ", depth)
		b.WriteString(indent)
		b.WriteString(`<DT><H3 ADD_DATE="`)
		b.WriteString(nowUnix)
		b.WriteString(`">`)
		b.WriteString(html.EscapeString(f.Name))
		b.WriteString("</H3>\n")
		b.WriteString(indent)
		b.WriteString("<DL><p>\n")
		for _, bm := range bmsByFolder[f.ID] {
			writeBookmark(bm, indent+"    ")
		}
		for _, ch := range childrenByParent[f.ID] {
			writeFolder(ch, depth+1)
		}
		b.WriteString(indent)
		b.WriteString("</DL><p>\n")
	}

	// Root folders first
	for _, rootFolder := range childrenByParent[""] {
		writeFolder(rootFolder, 1)
	}
	// Uncategorized bookmarks at root
	for _, bm := range bmsByFolder[""] {
		writeBookmark(bm, "    ")
	}
	b.WriteString("</DL><p>\n")
	return []byte(b.String())
}

func ExportJSON(folders []model.Folder, bookmarks []model.Bookmark) ([]byte, error) {
	folderPathMap := buildFolderPathMap(folders)
	type exportBookmark struct {
		Title        string   `json:"title"`
		URL          string   `json:"url"`
		Shortcut     string   `json:"shortcut,omitempty"`
		Description  string   `json:"description,omitempty"`
		Favicon      string   `json:"favicon,omitempty"`
		OGImage      string   `json:"og_image,omitempty"`
		FolderPath   []string `json:"folder_path,omitempty"`
		Tags         []string `json:"tags"`
		Visibility   string   `json:"visibility"`
		IsPinned     bool     `json:"is_pinned"`
		HealthStatus string   `json:"health_status"`
		ClickCount   int64    `json:"click_count"`
		CreatedAt    string   `json:"created_at"`
	}
	list := make([]exportBookmark, 0, len(bookmarks))
	for _, bm := range bookmarks {
		tgs := make([]string, 0, len(bm.Tags))
		for _, t := range bm.Tags {
			tgs = append(tgs, t.Name)
		}
		list = append(list, exportBookmark{
			Title:        bm.Title,
			URL:          bm.URL,
			Shortcut:     bm.Shortcut,
			Description:  bm.Description,
			Favicon:      bm.Favicon,
			OGImage:      bm.OGImage,
			FolderPath:   folderPathMap[bm.FolderID],
			Tags:         tgs,
			Visibility:   bm.Visibility,
			IsPinned:     bm.IsPinned,
			HealthStatus: bm.HealthStatus,
			ClickCount:   bm.ClickCount,
			CreatedAt:    bm.CreatedAt,
		})
	}
	payload := map[string]any{
		"format":      "bookmarks-export-v1",
		"exported_at": time.Now().UTC().Format(time.RFC3339),
		"count":       len(list),
		"bookmarks":   list,
	}
	return json.MarshalIndent(payload, "", "  ")
}

func ExportCSV(folders []model.Folder, bookmarks []model.Bookmark) ([]byte, error) {
	folderPathMap := buildFolderPathMap(folders)
	var buf bytes.Buffer
	// Write UTF-8 BOM so Excel opens Chinese characters cleanly without mojibake
	buf.Write([]byte{0xEF, 0xBB, 0xBF})

	w := csv.NewWriter(&buf)
	if err := w.Write([]string{
		"title", "url", "description", "folder", "tags",
		"shortcut", "visibility", "is_pinned", "health_status", "click_count",
	}); err != nil {
		return nil, err
	}
	for _, bm := range bookmarks {
		tgs := make([]string, 0, len(bm.Tags))
		for _, t := range bm.Tags {
			tgs = append(tgs, t.Name)
		}
		folderStr := strings.Join(folderPathMap[bm.FolderID], "/")
		if err := w.Write([]string{
			csvSafeCell(bm.Title),
			csvSafeCell(bm.URL),
			csvSafeCell(bm.Description),
			csvSafeCell(folderStr),
			csvSafeCell(strings.Join(tgs, ",")),
			csvSafeCell(bm.Shortcut),
			bm.Visibility,
			strconv.FormatBool(bm.IsPinned),
			bm.HealthStatus,
			strconv.FormatInt(bm.ClickCount, 10),
		}); err != nil {
			return nil, err
		}
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

// csvSafeCell neutralizes spreadsheet formula injection (=, +, -, @).
func csvSafeCell(s string) string {
	if s == "" {
		return s
	}
	switch s[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + s
	}
	return s
}

func buildFolderPathMap(folders []model.Folder) map[string][]string {
	byID := make(map[string]model.Folder, len(folders))
	for _, f := range folders {
		byID[f.ID] = f
	}
	res := make(map[string][]string, len(folders))
	for _, f := range folders {
		var segs []string
		seen := make(map[string]bool)
		cur := f
		for cur.ID != "" && !seen[cur.ID] {
			seen[cur.ID] = true
			segs = append([]string{cur.Name}, segs...)
			if cur.ParentID == "" {
				break
			}
			parent, ok := byID[cur.ParentID]
			if !ok {
				break
			}
			cur = parent
		}
		res[f.ID] = segs
	}
	return res
}
