package parser

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/url"
	"sort"
	"strings"
	"time"
	"unicode"
)

const (
	MaxXMLDepth = 64
	MaxItems    = 500
)

type ParsedItem struct {
	GUID          string
	CanonicalURL  string
	ContentHash   string
	Title         string
	Author        string
	SummaryText   string
	SanitizedHTML string
	Language      string
	PublishedAt   time.Time
}

type ParsedFeed struct {
	Title    string
	SiteURL  string
	FeedType string // rss | atom | json
	Language string
	Items    []ParsedItem
}

var (
	ErrXMLDepthExceeded = errors.New("XML nesting depth exceeded safety limit")
	ErrUnsupportedFeed  = errors.New("unsupported or invalid feed format")
)

// ParseFeed parses RSS 2.0, Atom 1.0, or JSON Feed 1.0/1.1 bytes with strict depth and item bounds.
func ParseFeed(data []byte, fallbackLang string) (*ParsedFeed, error) {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return nil, ErrUnsupportedFeed
	}
	if fallbackLang == "" {
		fallbackLang = "zh"
	}

	if trimmed[0] == '{' {
		return parseJSONFeed(trimmed, fallbackLang)
	}

	if err := checkXMLDepth(trimmed, MaxXMLDepth); err != nil {
		return nil, err
	}

	rootName, err := detectXMLRoot(trimmed)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUnsupportedFeed, err)
	}

	switch strings.ToLower(rootName) {
	case "rss", "rdf":
		return parseRSS(trimmed, fallbackLang)
	case "feed":
		return parseAtom(trimmed, fallbackLang)
	default:
		return nil, fmt.Errorf("%w: unexpected root element <%s>", ErrUnsupportedFeed, rootName)
	}
}

func checkXMLDepth(data []byte, maxDepth int) error {
	dec := xml.NewDecoder(bytes.NewReader(data))
	dec.Strict = false
	depth := 0
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		switch tok.(type) {
		case xml.StartElement:
			depth++
			if depth > maxDepth {
				return ErrXMLDepthExceeded
			}
		case xml.EndElement:
			if depth > 0 {
				depth--
			}
		}
	}
}

func detectXMLRoot(data []byte) (string, error) {
	dec := xml.NewDecoder(bytes.NewReader(data))
	dec.Strict = false
	for {
		tok, err := dec.Token()
		if err != nil {
			return "", err
		}
		if se, ok := tok.(xml.StartElement); ok {
			return se.Name.Local, nil
		}
	}
}

type rssDoc struct {
	Channel struct {
		Title       string    `xml:"title"`
		Link        string    `xml:"link"`
		Language    string    `xml:"language"`
		Description string    `xml:"description"`
		Items       []rssItem `xml:"item"`
	} `xml:"channel"`
	// Support RDF / RSS 1.0 top-level items
	Items []rssItem `xml:"item"`
}

type rssItem struct {
	Title       string `xml:"title"`
	Link        string `xml:"link"`
	GUID        string `xml:"guid"`
	Author      string `xml:"author"`
	Creator     string `xml:"creator"`
	Description string `xml:"description"`
	Encoded     string `xml:"encoded"`
	PubDate     string `xml:"pubDate"`
	DCDate      string `xml:"date"`
}

func parseRSS(data []byte, fallbackLang string) (*ParsedFeed, error) {
	var doc rssDoc
	dec := xml.NewDecoder(bytes.NewReader(data))
	dec.Strict = false
	if err := dec.Decode(&doc); err != nil {
		return nil, fmt.Errorf("parse rss: %w", err)
	}
	lang := normalizeLang(doc.Channel.Language, fallbackLang)
	rawItems := doc.Channel.Items
	if len(rawItems) == 0 && len(doc.Items) > 0 {
		rawItems = doc.Items
	}
	if len(rawItems) > MaxItems {
		rawItems = rawItems[:MaxItems]
	}

	out := &ParsedFeed{
		Title:    strings.TrimSpace(doc.Channel.Title),
		SiteURL:  CanonicalizeURL(doc.Channel.Link),
		FeedType: "rss",
		Language: lang,
		Items:    make([]ParsedItem, 0, len(rawItems)),
	}

	for _, it := range rawItems {
		bodyRaw := it.Encoded
		if strings.TrimSpace(bodyRaw) == "" {
			bodyRaw = it.Description
		}
		sanHTML, summary := SanitizeHTML(bodyRaw, 420)
		title := normalizeSpaces(it.Title)
		if title == "" {
			title = truncateRunes(summary, 90)
		}
		if title == "" {
			continue
		}
		author := strings.TrimSpace(it.Creator)
		if author == "" {
			author = strings.TrimSpace(it.Author)
		}
		pub := parseFlexibleTime(it.PubDate)
		if pub.IsZero() {
			pub = parseFlexibleTime(it.DCDate)
		}
		if pub.IsZero() {
			pub = time.Now().UTC()
		}
		canonURL := CanonicalizeURL(it.Link)
		guid := strings.TrimSpace(it.GUID)
		itemLang := detectLanguage(title+" "+summary, lang)
		out.Items = append(out.Items, ParsedItem{
			GUID:          guid,
			CanonicalURL:  canonURL,
			ContentHash:   ComputeContentHash(title, summary, canonURL),
			Title:         title,
			Author:        author,
			SummaryText:   summary,
			SanitizedHTML: sanHTML,
			Language:      itemLang,
			PublishedAt:   pub.UTC(),
		})
	}
	return out, nil
}

type atomDoc struct {
	Title   string      `xml:"title"`
	Links   []atomLink  `xml:"link"`
	Lang    string      `xml:"lang,attr"`
	Entries []atomEntry `xml:"entry"`
}

type atomLink struct {
	Href string `xml:"href,attr"`
	Rel  string `xml:"rel,attr"`
	Type string `xml:"type,attr"`
}

type atomEntry struct {
	ID        string     `xml:"id"`
	Title     string     `xml:"title"`
	Links     []atomLink `xml:"link"`
	Author    struct {
		Name string `xml:"name"`
	} `xml:"author"`
	Summary   string `xml:"summary"`
	Content   string `xml:"content"`
	Published string `xml:"published"`
	Updated   string `xml:"updated"`
}

func pickAtomLink(links []atomLink) string {
	for _, l := range links {
		if l.Rel == "" || strings.EqualFold(l.Rel, "alternate") {
			if strings.TrimSpace(l.Href) != "" {
				return strings.TrimSpace(l.Href)
			}
		}
	}
	for _, l := range links {
		if strings.TrimSpace(l.Href) != "" {
			return strings.TrimSpace(l.Href)
		}
	}
	return ""
}

func parseAtom(data []byte, fallbackLang string) (*ParsedFeed, error) {
	var doc atomDoc
	dec := xml.NewDecoder(bytes.NewReader(data))
	dec.Strict = false
	if err := dec.Decode(&doc); err != nil {
		return nil, fmt.Errorf("parse atom: %w", err)
	}
	lang := normalizeLang(doc.Lang, fallbackLang)
	entries := doc.Entries
	if len(entries) > MaxItems {
		entries = entries[:MaxItems]
	}

	out := &ParsedFeed{
		Title:    normalizeSpaces(doc.Title),
		SiteURL:  CanonicalizeURL(pickAtomLink(doc.Links)),
		FeedType: "atom",
		Language: lang,
		Items:    make([]ParsedItem, 0, len(entries)),
	}

	for _, e := range entries {
		bodyRaw := e.Content
		if strings.TrimSpace(bodyRaw) == "" {
			bodyRaw = e.Summary
		}
		sanHTML, summary := SanitizeHTML(bodyRaw, 420)
		title := normalizeSpaces(e.Title)
		if title == "" {
			title = truncateRunes(summary, 90)
		}
		if title == "" {
			continue
		}
		pub := parseFlexibleTime(e.Published)
		if pub.IsZero() {
			pub = parseFlexibleTime(e.Updated)
		}
		if pub.IsZero() {
			pub = time.Now().UTC()
		}
		canonURL := CanonicalizeURL(pickAtomLink(e.Links))
		guid := strings.TrimSpace(e.ID)
		itemLang := detectLanguage(title+" "+summary, lang)
		out.Items = append(out.Items, ParsedItem{
			GUID:          guid,
			CanonicalURL:  canonURL,
			ContentHash:   ComputeContentHash(title, summary, canonURL),
			Title:         title,
			Author:        strings.TrimSpace(e.Author.Name),
			SummaryText:   summary,
			SanitizedHTML: sanHTML,
			Language:      itemLang,
			PublishedAt:   pub.UTC(),
		})
	}
	return out, nil
}

type jsonFeedDoc struct {
	Version     string `json:"version"`
	Title       string `json:"title"`
	HomePageURL string `json:"home_page_url"`
	Language    string `json:"language"`
	Items       []struct {
		ID            string `json:"id"`
		URL           string `json:"url"`
		ExternalURL   string `json:"external_url"`
		Title         string `json:"title"`
		Summary       string `json:"summary"`
		ContentHTML   string `json:"content_html"`
		ContentText   string `json:"content_text"`
		DatePublished string `json:"date_published"`
		DateModified  string `json:"date_modified"`
		Language      string `json:"language"`
		Author        *struct {
			Name string `json:"name"`
		} `json:"author"`
		Authors []struct {
			Name string `json:"name"`
		} `json:"authors"`
	} `json:"items"`
}

func parseJSONFeed(data []byte, fallbackLang string) (*ParsedFeed, error) {
	var doc jsonFeedDoc
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("parse json feed: %w", err)
	}
	if doc.Title == "" && len(doc.Items) == 0 && !strings.Contains(doc.Version, "jsonfeed.org") {
		return nil, ErrUnsupportedFeed
	}
	lang := normalizeLang(doc.Language, fallbackLang)
	items := doc.Items
	if len(items) > MaxItems {
		items = items[:MaxItems]
	}

	out := &ParsedFeed{
		Title:    normalizeSpaces(doc.Title),
		SiteURL:  CanonicalizeURL(doc.HomePageURL),
		FeedType: "json",
		Language: lang,
		Items:    make([]ParsedItem, 0, len(items)),
	}

	for _, it := range items {
		bodyRaw := it.ContentHTML
		if strings.TrimSpace(bodyRaw) == "" {
			bodyRaw = it.ContentText
		}
		if strings.TrimSpace(bodyRaw) == "" {
			bodyRaw = it.Summary
		}
		sanHTML, summary := SanitizeHTML(bodyRaw, 420)
		title := normalizeSpaces(it.Title)
		if title == "" {
			title = truncateRunes(summary, 90)
		}
		if title == "" {
			continue
		}
		author := ""
		if it.Author != nil && strings.TrimSpace(it.Author.Name) != "" {
			author = strings.TrimSpace(it.Author.Name)
		} else if len(it.Authors) > 0 {
			author = strings.TrimSpace(it.Authors[0].Name)
		}
		pub := parseFlexibleTime(it.DatePublished)
		if pub.IsZero() {
			pub = parseFlexibleTime(it.DateModified)
		}
		if pub.IsZero() {
			pub = time.Now().UTC()
		}
		linkRaw := it.URL
		if strings.TrimSpace(linkRaw) == "" {
			linkRaw = it.ExternalURL
		}
		canonURL := CanonicalizeURL(linkRaw)
		itemLang := normalizeLang(it.Language, detectLanguage(title+" "+summary, lang))
		out.Items = append(out.Items, ParsedItem{
			GUID:          strings.TrimSpace(it.ID),
			CanonicalURL:  canonURL,
			ContentHash:   ComputeContentHash(title, summary, canonURL),
			Title:         title,
			Author:        author,
			SummaryText:   summary,
			SanitizedHTML: sanHTML,
			Language:      itemLang,
			PublishedAt:   pub.UTC(),
		})
	}
	return out, nil
}

// CanonicalizeURL normalizes a link and strips common tracking query parameters.
func CanonicalizeURL(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	u, err := url.Parse(s)
	if err != nil {
		return ""
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return ""
	}
	if u.Host == "" || u.User != nil {
		return ""
	}
	u.Scheme = scheme
	u.Host = strings.ToLower(u.Host)
	u.Fragment = ""

	if u.RawQuery != "" {
		q := u.Query()
		clean := url.Values{}
		keys := make([]string, 0, len(q))
		for k := range q {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			lk := strings.ToLower(k)
			if strings.HasPrefix(lk, "utm_") ||
				lk == "spm" || lk == "fbclid" || lk == "gclid" ||
				lk == "ref" || lk == "source" || lk == "mc_cid" || lk == "mc_eid" ||
				lk == "from" || lk == "isappinstalled" {
				continue
			}
			for _, v := range q[k] {
				clean.Add(k, v)
			}
		}
		u.RawQuery = clean.Encode()
	}

	if u.Path != "/" {
		u.Path = strings.TrimRight(u.Path, "/")
	}
	return u.String()
}

func ComputeContentHash(title, summary, canonicalURL string) string {
	h := sha256.Sum256([]byte(strings.ToLower(strings.TrimSpace(title)) + "\n" + strings.ToLower(strings.TrimSpace(summary)) + "\n" + canonicalURL))
	return hex.EncodeToString(h[:16])
}

// ComputeClusterFingerprint groups identical stories across multiple sources
// by canonical URL (preferred) or normalized title when URLs differ across syndicators.
func ComputeClusterFingerprint(title, canonicalURL string) string {
	normTitle := normalizeTitleForCluster(title)
	if normTitle != "" && len([]rune(normTitle)) >= 8 {
		h := sha256.Sum256([]byte("title:" + normTitle))
		return hex.EncodeToString(h[:16])
	}
	if canonicalURL != "" {
		h := sha256.Sum256([]byte("url:" + canonicalURL))
		return hex.EncodeToString(h[:16])
	}
	h := sha256.Sum256([]byte("fallback:" + strings.ToLower(strings.TrimSpace(title))))
	return hex.EncodeToString(h[:16])
}

func normalizeTitleForCluster(title string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(strings.TrimSpace(title)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func normalizeLang(raw, fallback string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return fallback
	}
	if strings.HasPrefix(s, "zh") {
		return "zh"
	}
	if strings.HasPrefix(s, "en") {
		return "en"
	}
	if strings.HasPrefix(s, "ja") {
		return "ja"
	}
	if len(s) > 8 {
		return s[:8]
	}
	return s
}

func detectLanguage(text, fallback string) string {
	var hanCount, latinCount int
	for _, r := range text {
		if unicode.Is(unicode.Han, r) {
			hanCount++
		} else if unicode.IsLetter(r) && r < 128 {
			latinCount++
		}
	}
	if hanCount >= 4 {
		return "zh"
	}
	if latinCount >= 12 && hanCount == 0 {
		return "en"
	}
	return fallback
}

func parseFlexibleTime(raw string) time.Time {
	s := strings.TrimSpace(raw)
	if s == "" {
		return time.Time{}
	}
	layouts := []string{
		time.RFC3339Nano,
		time.RFC3339,
		time.RFC1123Z,
		time.RFC1123,
		time.RFC822Z,
		time.RFC822,
		"Mon, 2 Jan 2006 15:04:05 -0700",
		"Mon, 2 Jan 2006 15:04:05 MST",
		"2006-01-02 15:04:05",
		"2006-01-02T15:04:05",
		"2006-01-02",
	}
	for _, layout := range layouts {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC()
		}
	}
	return time.Time{}
}
