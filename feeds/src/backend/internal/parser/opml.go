package parser

import (
	"bytes"
	"encoding/xml"
	"fmt"
	"strings"
	"time"
)

type OPMLFeed struct {
	Title   string
	FeedURL string
	SiteURL string
	Folder  string
}

type opmlDoc struct {
	XMLName xml.Name `xml:"opml"`
	Version string   `xml:"version,attr"`
	Head    struct {
		Title       string `xml:"title"`
		DateCreated string `xml:"dateCreated,omitempty"`
	} `xml:"head"`
	Body struct {
		Outlines []opmlOutline `xml:"outline"`
	} `xml:"body"`
}

type opmlOutline struct {
	Text     string        `xml:"text,attr"`
	Title    string        `xml:"title,attr,omitempty"`
	Type     string        `xml:"type,attr,omitempty"`
	XMLURL   string        `xml:"xmlUrl,attr,omitempty"`
	HTMLURL  string        `xml:"htmlUrl,attr,omitempty"`
	Outlines []opmlOutline `xml:"outline,omitempty"`
}

// ParseOPML extracts grouped feed subscriptions from OPML 1.0/2.0 with nesting depth protection.
func ParseOPML(data []byte) ([]OPMLFeed, error) {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return nil, fmt.Errorf("empty OPML content")
	}
	if err := checkXMLDepth(trimmed, MaxXMLDepth); err != nil {
		return nil, err
	}
	var doc opmlDoc
	dec := xml.NewDecoder(bytes.NewReader(trimmed))
	dec.Strict = false
	if err := dec.Decode(&doc); err != nil {
		return nil, fmt.Errorf("invalid OPML XML: %w", err)
	}
	var out []OPMLFeed
	var walk func(nodes []opmlOutline, folder string, depth int)
	walk = func(nodes []opmlOutline, folder string, depth int) {
		if depth > 16 || len(out) >= MaxItems {
			return
		}
		for _, n := range nodes {
			if len(out) >= MaxItems {
				return
			}
			label := strings.TrimSpace(n.Title)
			if label == "" {
				label = strings.TrimSpace(n.Text)
			}
			xmlURL := strings.TrimSpace(n.XMLURL)
			if xmlURL != "" {
				title := label
				if title == "" {
					title = xmlURL
				}
				out = append(out, OPMLFeed{
					Title:   title,
					FeedURL: xmlURL,
					SiteURL: strings.TrimSpace(n.HTMLURL),
					Folder:  folder,
				})
				continue
			}
			nextFolder := folder
			if label != "" {
				nextFolder = label
			}
			if len(n.Outlines) > 0 {
				walk(n.Outlines, nextFolder, depth+1)
			}
		}
	}
	walk(doc.Body.Outlines, "", 0)
	return out, nil
}

// BuildOPML generates a clean OPML 2.0 XML document grouped by folder/channel name.
func BuildOPML(docTitle string, feeds []OPMLFeed) ([]byte, error) {
	if docTitle == "" {
		docTitle = "Team Feeds Subscriptions"
	}
	doc := opmlDoc{
		Version: "2.0",
	}
	doc.Head.Title = docTitle
	doc.Head.DateCreated = time.Now().UTC().Format(time.RFC1123Z)

	groupOrder := make([]string, 0)
	grouped := make(map[string][]OPMLFeed)
	for _, f := range feeds {
		folder := strings.TrimSpace(f.Folder)
		if folder == "" {
			folder = "General"
		}
		if _, exists := grouped[folder]; !exists {
			groupOrder = append(groupOrder, folder)
		}
		grouped[folder] = append(grouped[folder], f)
	}

	for _, folder := range groupOrder {
		folderNode := opmlOutline{
			Text:  folder,
			Title: folder,
		}
		for _, f := range grouped[folder] {
			folderNode.Outlines = append(folderNode.Outlines, opmlOutline{
				Text:    f.Title,
				Title:   f.Title,
				Type:    "rss",
				XMLURL:  f.FeedURL,
				HTMLURL: f.SiteURL,
			})
		}
		doc.Body.Outlines = append(doc.Body.Outlines, folderNode)
	}

	var buf bytes.Buffer
	buf.WriteString(xml.Header)
	enc := xml.NewEncoder(&buf)
	enc.Indent("", "  ")
	if err := enc.Encode(doc); err != nil {
		return nil, err
	}
	buf.WriteByte('\n')
	return buf.Bytes(), nil
}
