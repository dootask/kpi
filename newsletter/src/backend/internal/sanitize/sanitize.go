package sanitize

import (
	"bytes"
	"fmt"
	"html"
	"regexp"
	"strings"

	xhtml "golang.org/x/net/html"
)

var (
	allowedTags = map[string]bool{
		"p": true, "br": true, "div": true, "span": true,
		"h1": true, "h2": true, "h3": true, "h4": true,
		"strong": true, "b": true, "em": true, "i": true, "u": true,
		"ul": true, "ol": true, "li": true,
		"a": true, "img": true, "hr": true, "blockquote": true,
		"table": true, "thead": true, "tbody": true, "tr": true, "td": true, "th": true,
	}
	dropSubtreeTags = map[string]bool{
		"script": true, "style": true, "iframe": true, "object": true,
		"embed": true, "form": true, "input": true, "button": true,
		"select": true, "textarea": true, "svg": true, "math": true,
	}
	allowedAttrs = map[string]map[string]bool{
		"a":     {"href": true, "title": true, "target": true, "rel": true},
		"img":   {"src": true, "alt": true, "width": true, "height": true},
		"table": {"width": true, "cellpadding": true, "cellspacing": true, "border": true},
		"td":    {"width": true, "align": true, "valign": true, "colspan": true, "rowspan": true},
		"th":    {"width": true, "align": true, "valign": true, "colspan": true, "rowspan": true},
	}
	varPattern = regexp.MustCompile(`\{\{\s*([a-zA-Z0-9_]+)(?:\|([^}]*))?\s*\}\}`)
)

// AllowedVariables defines the strict whitelist of template variables.
var AllowedVariables = map[string]bool{
	"name":             true,
	"email":            true,
	"locale":           true,
	"publication":      true,
	"unsubscribe_url":  true,
	"campaign_code":    true,
	"issue_date":       true,
}

// SanitizeHTML strips scripts, forms, iframes, event handlers, and unsafe URLs.
// Returns sanitized HTML and a list of warnings about stripped unsafe constructs.
func SanitizeHTML(raw string) (string, []string) {
	var warnings []string
	doc, err := xhtml.Parse(strings.NewReader("<!doctype html><html><body>" + raw + "</body></html>"))
	if err != nil {
		return html.EscapeString(raw), []string{"HTML parse error; escaped as plain text"}
	}
	var body *xhtml.Node
	var findBody func(*xhtml.Node)
	findBody = func(n *xhtml.Node) {
		if n.Type == xhtml.ElementNode && n.Data == "body" {
			body = n
			return
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			findBody(c)
			if body != nil {
				return
			}
		}
	}
	findBody(doc)
	if body == nil {
		return "", warnings
	}

	var buf bytes.Buffer
	var walk func(*xhtml.Node)
	walk = func(n *xhtml.Node) {
		switch n.Type {
		case xhtml.TextNode:
			buf.WriteString(html.EscapeString(n.Data))
		case xhtml.ElementNode:
			tag := strings.ToLower(n.Data)
			if dropSubtreeTags[tag] {
				warnings = append(warnings, fmt.Sprintf("removed forbidden <%s> element", tag))
				return
			}
			if !allowedTags[tag] {
				for c := n.FirstChild; c != nil; c = c.NextSibling {
					walk(c)
				}
				return
			}
			buf.WriteByte('<')
			buf.WriteString(tag)
			attrMap := allowedAttrs[tag]
			for _, a := range n.Attr {
				key := strings.ToLower(a.Key)
				if strings.HasPrefix(key, "on") {
					warnings = append(warnings, fmt.Sprintf("removed event attribute %s", key))
					continue
				}
				if attrMap == nil || !attrMap[key] {
					continue
				}
				val := strings.TrimSpace(a.Val)
				if key == "href" || key == "src" {
					if !isSafeURL(val, key == "src") {
						warnings = append(warnings, fmt.Sprintf("removed unsafe %s URL", key))
						continue
					}
				}
				buf.WriteByte(' ')
				buf.WriteString(key)
				buf.WriteString(`="`)
				buf.WriteString(html.EscapeString(val))
				buf.WriteByte('"')
			}
			if tag == "a" {
				buf.WriteString(` rel="noopener noreferrer"`)
			}
			if tag == "br" || tag == "hr" || tag == "img" {
				buf.WriteString(" />")
				return
			}
			buf.WriteByte('>')
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c)
			}
			buf.WriteString("</")
			buf.WriteString(tag)
			buf.WriteByte('>')
		}
	}
	for c := body.FirstChild; c != nil; c = c.NextSibling {
		walk(c)
	}
	return buf.String(), warnings
}

func isSafeURL(raw string, allowCID bool) bool {
	lower := strings.ToLower(strings.TrimSpace(raw))
	if lower == "" {
		return false
	}
	if strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "mailto:") {
		return true
	}
	if allowCID && (strings.HasPrefix(lower, "cid:") || strings.HasPrefix(lower, "/apps/newsletter/")) {
		return true
	}
	return false
}

// RenderTemplate substitutes whitelisted {{var|fallback}} placeholders.
// Returns rendered text, unknown variables encountered, and whether fallback was used.
func RenderTemplate(tpl string, vars map[string]string, escapeHTML bool) (rendered string, unknownVars []string, fallbacksUsed []string) {
	seenUnknown := map[string]bool{}
	seenFallback := map[string]bool{}

	out := varPattern.ReplaceAllStringFunc(tpl, func(match string) string {
		sub := varPattern.FindStringSubmatch(match)
		if len(sub) < 2 {
			return match
		}
		key := sub[1]
		fallback := ""
		if len(sub) >= 3 {
			fallback = sub[2]
		}
		if !AllowedVariables[key] {
			if !seenUnknown[key] {
				seenUnknown[key] = true
				unknownVars = append(unknownVars, key)
			}
			val := fallback
			if escapeHTML {
				return html.EscapeString(val)
			}
			return val
		}
		val := strings.TrimSpace(vars[key])
		if val == "" {
			val = fallback
			if !seenFallback[key] {
				seenFallback[key] = true
				fallbacksUsed = append(fallbacksUsed, key)
			}
		}
		if escapeHTML {
			return html.EscapeString(val)
		}
		return val
	})
	return out, unknownVars, fallbacksUsed
}

// NeutralizeCSVFormula prevents CSV formula injection while preserving leading zeros.
func NeutralizeCSVFormula(s string) string {
	if s == "" {
		return ""
	}
	switch s[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + s
	default:
		return s
	}
}

// StripHTML extracts clean single-line plain text from an HTML snippet,
// dropping script/style subtrees and collapsing whitespace.
func StripHTML(raw string) string {
	if strings.TrimSpace(raw) == "" {
		return ""
	}
	doc, err := xhtml.Parse(strings.NewReader("<!doctype html><html><body>" + raw + "</body></html>"))
	if err != nil {
		return strings.Join(strings.Fields(raw), " ")
	}
	var body *xhtml.Node
	var findBody func(*xhtml.Node)
	findBody = func(n *xhtml.Node) {
		if n.Type == xhtml.ElementNode && n.Data == "body" {
			body = n
			return
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			findBody(c)
			if body != nil {
				return
			}
		}
	}
	findBody(doc)
	if body == nil {
		return ""
	}

	var buf strings.Builder
	var walk func(*xhtml.Node)
	walk = func(n *xhtml.Node) {
		switch n.Type {
		case xhtml.TextNode:
			if t := strings.TrimSpace(n.Data); t != "" {
				if buf.Len() > 0 {
					buf.WriteByte(' ')
				}
				buf.WriteString(t)
			}
		case xhtml.ElementNode:
			tag := strings.ToLower(n.Data)
			if dropSubtreeTags[tag] {
				return
			}
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c)
			}
		}
	}
	for c := body.FirstChild; c != nil; c = c.NextSibling {
		walk(c)
	}
	return strings.Join(strings.Fields(buf.String()), " ")
}
