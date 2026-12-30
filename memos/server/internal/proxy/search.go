package proxy

import (
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

var memoIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

// UnifiedSearchTag matches DooTask federated search protocol §1.5.
type UnifiedSearchTag struct {
	Name string `json:"name"`
	Tone string `json:"tone"`
}

// UnifiedSearchOpen specifies the window entry and flat query params to open.
type UnifiedSearchOpen struct {
	Key   string         `json:"key"`
	Query map[string]any `json:"query,omitempty"`
}

// UnifiedSearchEntry represents a single federated search hit.
type UnifiedSearchEntry struct {
	ID       string             `json:"id"`
	Title    string             `json:"title"`
	Desc     string             `json:"desc"`
	Activity string             `json:"activity,omitempty"`
	Icon     string             `json:"icon,omitempty"`
	Tags     []UnifiedSearchTag `json:"tags,omitempty"`
	Open     *UnifiedSearchOpen `json:"open,omitempty"`
}

// UnifiedSearchResponse is the envelope returned by GET /api/unified-search.
type UnifiedSearchResponse struct {
	Entries     []UnifiedSearchEntry `json:"entries"`
	IsPaginated bool                 `json:"isPaginated"`
	Cursor      string               `json:"cursor"`
}

// sanitizeMemoID allows only safe Memos UID characters for deep-linking.
func sanitizeMemoID(raw string) string {
	s := strings.TrimSpace(raw)
	if !memoIDPattern.MatchString(s) {
		return ""
	}
	return s
}

// celQuote formats s as a CEL double-quoted string literal.
func celQuote(s string) string {
	var b strings.Builder
	b.Grow(len(s) + 2)
	b.WriteByte('"')
	for _, r := range s {
		switch r {
		case '\\':
			b.WriteString(`\\`)
		case '"':
			b.WriteString(`\"`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		case '\t':
			b.WriteString(`\t`)
		default:
			b.WriteRune(r)
		}
	}
	b.WriteByte('"')
	return b.String()
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request) {
	token := readBearer(r)
	dtUser := s.dootask.ResolveUser(r.Context(), token)
	if dtUser == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{
			"message": "Authentication required.",
		})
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
	cursor := strings.TrimSpace(q.Get("cursor"))
	isEN := strings.HasPrefix(strings.ToLower(r.Header.Get("Accept-Language")), "en")

	resp := UnifiedSearchResponse{
		Entries:     []UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	signedIn, err := s.users.EnsureSignedIn(r.Context(), *dtUser)
	if err != nil {
		s.logger.Error("unified search sign-in failed", "err", err.Error(), "userId", dtUser.UserID)
		writeJSON(w, http.StatusBadGateway, map[string]string{
			"message": "Unable to access notes service.",
		})
		return
	}

	filter := "content.contains(" + celQuote(term) + ")"
	listRes, err := s.memos.ListMemos(r.Context(), signedIn.AccessToken, filter, limit, cursor)
	if err != nil {
		s.logger.Error("unified search upstream query failed", "err", err.Error(), "userId", dtUser.UserID)
		writeJSON(w, http.StatusBadGateway, map[string]string{
			"message": "Unable to query notes.",
		})
		return
	}

	expectedCreator := signedIn.User.Name
	if expectedCreator == "" {
		expectedCreator = "users/" + s.users.UsernameFor(dtUser.UserID)
	}

	for _, m := range listRes.Memos {
		// Defense-in-depth: never return another user's PRIVATE memo.
		if strings.EqualFold(m.Visibility, "PRIVATE") && m.Creator != "" && m.Creator != expectedCreator {
			continue
		}
		uid := sanitizeMemoID(strings.TrimPrefix(m.Name, "memos/"))
		if uid == "" {
			continue
		}

		title, desc := extractMemoTitleAndDesc(m, uid)
		activity := m.UpdateTime
		if activity == "" {
			activity = m.DisplayTime
		}
		if activity == "" {
			activity = m.CreateTime
		}

		tags := buildMemoTags(m, isEN)
		resp.Entries = append(resp.Entries, UnifiedSearchEntry{
			ID:       uid,
			Title:    title,
			Desc:     desc,
			Activity: activity,
			Tags:     tags,
			Open: &UnifiedSearchOpen{
				Key:   "home",
				Query: map[string]any{"memo_id": uid},
			},
		})
	}

	if len(resp.Entries) > 0 && listRes.NextPageToken != "" {
		resp.IsPaginated = true
		resp.Cursor = listRes.NextPageToken
	}

	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, resp)
}

func buildMemoTags(m Memo, isEN bool) []UnifiedSearchTag {
	tags := make([]UnifiedSearchTag, 0, 3)
	if m.Pinned {
		lbl := "置顶"
		if isEN {
			lbl = "Pinned"
		}
		tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "success"})
	}
	switch strings.ToUpper(m.Visibility) {
	case "PRIVATE":
		lbl := "私密"
		if isEN {
			lbl = "Private"
		}
		tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "muted"})
	case "PROTECTED":
		lbl := "工作区"
		if isEN {
			lbl = "Workspace"
		}
		tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "info"})
	case "PUBLIC":
		lbl := "公开"
		if isEN {
			lbl = "Public"
		}
		tags = append(tags, UnifiedSearchTag{Name: lbl, Tone: "success"})
	}
	for _, t := range m.Tags {
		if len(tags) >= 3 {
			break
		}
		cleaned := strings.TrimSpace(strings.TrimPrefix(t, "#"))
		if cleaned == "" {
			continue
		}
		tags = append(tags, UnifiedSearchTag{Name: "#" + truncateRunes(cleaned, 24), Tone: "info"})
	}
	return tags
}

func extractMemoTitleAndDesc(m Memo, fallbackID string) (string, string) {
	var nonEmptyLines []string
	for _, rawLine := range strings.Split(strings.ReplaceAll(m.Content, "\r\n", "\n"), "\n") {
		cleaned := cleanMarkdownLine(rawLine)
		if cleaned != "" {
			nonEmptyLines = append(nonEmptyLines, cleaned)
		}
	}

	title := strings.TrimSpace(m.Property.Title)
	descLines := nonEmptyLines
	if title == "" {
		if len(nonEmptyLines) > 0 {
			title = nonEmptyLines[0]
			descLines = nonEmptyLines[1:]
		} else if snippet := collapseSpaces(m.Snippet); snippet != "" {
			title = snippet
			descLines = nil
		} else {
			title = fallbackID
		}
	}
	title = truncateRunes(collapseSpaces(title), 80)

	desc := collapseSpaces(strings.Join(descLines, " "))
	if desc == "" {
		desc = collapseSpaces(m.Snippet)
		if desc == title {
			desc = ""
		}
	}
	desc = truncateRunes(desc, 160)
	return title, desc
}

func cleanMarkdownLine(line string) string {
	s := strings.TrimSpace(line)
	if s == "" {
		return ""
	}
	// Strip leading heading markers (#, ##, ...)
	if strings.HasPrefix(s, "#") && !strings.HasPrefix(s, "# ") {
		// Could be a tag like #work or heading without space; only strip heading # followed by space
		trimmed := strings.TrimLeft(s, "#")
		if strings.HasPrefix(trimmed, " ") {
			s = strings.TrimSpace(trimmed)
		}
	} else if strings.HasPrefix(s, "# ") {
		s = strings.TrimSpace(strings.TrimLeft(s, "#"))
	}
	// Strip leading blockquote / list / task prefixes
	for _, prefix := range []string{"> ", "- [ ] ", "- [x] ", "- [X] ", "* [ ] ", "* [x] ", "* [X] ", "- ", "* ", "+ "} {
		if strings.HasPrefix(s, prefix) {
			s = strings.TrimSpace(strings.TrimPrefix(s, prefix))
			break
		}
	}
	return collapseSpaces(s)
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
