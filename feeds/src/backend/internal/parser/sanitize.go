package parser

import (
	"bytes"
	"html"
	"net/url"
	"strings"

	xhtml "golang.org/x/net/html"
)

var allowedHTMLTags = map[string]bool{
	"p":          true,
	"br":         true,
	"b":          true,
	"strong":     true,
	"i":          true,
	"em":         true,
	"u":          true,
	"ul":         true,
	"ol":         true,
	"li":         true,
	"blockquote": true,
	"pre":        true,
	"code":       true,
	"h1":         true,
	"h2":         true,
	"h3":         true,
	"h4":         true,
	"h5":         true,
	"h6":         true,
	"a":          true,
	"hr":         true,
	"span":       true,
}

// dropSubtreeTags completely drops the tag AND all inner text/elements.
var dropSubtreeTags = map[string]bool{
	"script":   true,
	"style":    true,
	"iframe":   true,
	"object":   true,
	"embed":    true,
	"noscript": true,
	"svg":      true,
	"math":     true,
	"template": true,
	"head":     true,
	"title":    true,
}

// SanitizeHTML strips all scripts, event handlers, iframes, styles, tracking pixels,
// and automatic third-party media loads (<img>, <video>, <audio>, <picture>),
// returning strictly safe HTML and a clean plain-text summary.
func SanitizeHTML(raw string, maxPlainLen int) (sanitizedHTML string, plainText string) {
	if maxPlainLen <= 0 {
		maxPlainLen = 420
	}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", ""
	}

	tokenizer := xhtml.NewTokenizer(strings.NewReader(trimmed))
	var htmlOut bytes.Buffer
	var textOut strings.Builder
	dropDepth := 0
	var openAllowed []string

	for {
		tt := tokenizer.Next()
		switch tt {
		case xhtml.ErrorToken:
			// Close any remaining open allowed tags cleanly
			for i := len(openAllowed) - 1; i >= 0; i-- {
				htmlOut.WriteString("</")
				htmlOut.WriteString(openAllowed[i])
				htmlOut.WriteByte('>')
			}
			cleanHTML := strings.TrimSpace(htmlOut.String())
			cleanText := normalizeSpaces(textOut.String())
			if cleanHTML == "" && cleanText != "" {
				cleanHTML = "<p>" + html.EscapeString(cleanText) + "</p>"
			}
			return cleanHTML, truncateRunes(cleanText, maxPlainLen)

		case xhtml.StartTagToken, xhtml.SelfClosingTagToken:
			nameBytes, hasAttr := tokenizer.TagName()
			tag := strings.ToLower(string(nameBytes))

			if dropDepth > 0 {
				if tt == xhtml.StartTagToken && dropSubtreeTags[tag] {
					dropDepth++
				}
				continue
			}

			if dropSubtreeTags[tag] {
				if tt == xhtml.StartTagToken {
					dropDepth++
				}
				continue
			}

			// Strip <img>, <video>, <audio>, <picture>, <source>, <link>, <meta>, <form>, <input>
			// to prevent tracking pixels and auto-loading third-party resources.
			if !allowedHTMLTags[tag] {
				if tag == "div" || tag == "section" || tag == "article" || tag == "tr" {
					textOut.WriteByte(' ')
				}
				continue
			}

			if tag == "br" || tag == "hr" {
				htmlOut.WriteByte('<')
				htmlOut.WriteString(tag)
				htmlOut.WriteString(" />")
				textOut.WriteByte(' ')
				continue
			}

			var safeHref string
			if tag == "a" && hasAttr {
				for {
					k, v, more := tokenizer.TagAttr()
					if strings.EqualFold(string(k), "href") {
						safeHref = sanitizeLinkURL(string(v))
					}
					if !more {
						break
					}
				}
			}

			htmlOut.WriteByte('<')
			htmlOut.WriteString(tag)
			if tag == "a" && safeHref != "" {
				htmlOut.WriteString(` href="`)
				htmlOut.WriteString(html.EscapeString(safeHref))
				htmlOut.WriteString(`" target="_blank" rel="noopener noreferrer nofollow"`)
			}
			if tt == xhtml.SelfClosingTagToken {
				htmlOut.WriteString(" />")
			} else {
				htmlOut.WriteByte('>')
				openAllowed = append(openAllowed, tag)
			}

		case xhtml.EndTagToken:
			nameBytes, _ := tokenizer.TagName()
			tag := strings.ToLower(string(nameBytes))
			if dropDepth > 0 {
				if dropSubtreeTags[tag] {
					dropDepth--
				}
				continue
			}
			if !allowedHTMLTags[tag] || tag == "br" || tag == "hr" {
				if tag == "div" || tag == "section" || tag == "article" || tag == "tr" {
					textOut.WriteByte(' ')
				}
				continue
			}
			// Find matching open tag
			idx := -1
			for i := len(openAllowed) - 1; i >= 0; i-- {
				if openAllowed[i] == tag {
					idx = i
					break
				}
			}
			if idx >= 0 {
				for i := len(openAllowed) - 1; i >= idx; i-- {
					htmlOut.WriteString("</")
					htmlOut.WriteString(openAllowed[i])
					htmlOut.WriteByte('>')
				}
				openAllowed = openAllowed[:idx]
			}
			if tag == "p" || tag == "li" || tag == "blockquote" || strings.HasPrefix(tag, "h") {
				textOut.WriteByte(' ')
			}

		case xhtml.TextToken:
			if dropDepth > 0 {
				continue
			}
			rawText := string(tokenizer.Text())
			if rawText == "" {
				continue
			}
			htmlOut.WriteString(html.EscapeString(rawText))
			textOut.WriteString(rawText)
		}
	}
}

func sanitizeLinkURL(raw string) string {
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
	return u.String()
}

func normalizeSpaces(s string) string {
	fields := strings.Fields(s)
	return strings.Join(fields, " ")
}

func truncateRunes(s string, maxLen int) string {
	r := []rune(s)
	if len(r) <= maxLen {
		return s
	}
	return strings.TrimSpace(string(r[:maxLen])) + "…"
}
