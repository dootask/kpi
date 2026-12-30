package urlnorm

import (
	"net/url"
	"path"
	"sort"
	"strings"
)

var trackingQueryKeys = map[string]bool{
	"utm_source":   true,
	"utm_medium":   true,
	"utm_campaign": true,
	"utm_term":     true,
	"utm_content":  true,
	"utm_id":       true,
	"fbclid":       true,
	"gclid":        true,
	"spm":          true,
	"from":         true,
	"ref":          true,
}

// Normalize produces a canonical URL key for duplicate detection:
// - unifies http/https
// - lowercases host, strips leading www. and default ports (:80, :443)
// - cleans path and strips trailing slash
// - strips common tracking parameters and sorts remaining query params
// - strips URL fragment (#...)
func Normalize(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, err := url.Parse(s)
	if err != nil || u.Host == "" {
		return strings.ToLower(s)
	}
	scheme := strings.ToLower(u.Scheme)
	host := strings.ToLower(u.Hostname())
	host = strings.TrimPrefix(host, "www.")
	port := u.Port()
	if (scheme == "http" && port == "80") || (scheme == "https" && port == "443") {
		port = ""
	}
	hostPart := host
	if port != "" {
		hostPart = host + ":" + port
	}

	cleanPath := u.EscapedPath()
	if cleanPath != "" {
		cleanPath = path.Clean("/" + cleanPath)
		if cleanPath == "/" {
			cleanPath = ""
		}
	}

	var queryPart string
	if u.RawQuery != "" {
		q := u.Query()
		keys := make([]string, 0, len(q))
		for k := range q {
			kl := strings.ToLower(k)
			if trackingQueryKeys[kl] || strings.HasPrefix(kl, "utm_") {
				continue
			}
			keys = append(keys, k)
		}
		sort.Strings(keys)
		parts := make([]string, 0, len(keys))
		for _, k := range keys {
			vals := append([]string(nil), q[k]...)
			sort.Strings(vals)
			for _, v := range vals {
				parts = append(parts, url.QueryEscape(k)+"="+url.QueryEscape(v))
			}
		}
		if len(parts) > 0 {
			queryPart = "?" + strings.Join(parts, "&")
		}
	}

	if scheme == "http" || scheme == "https" {
		return hostPart + cleanPath + queryPart
	}
	return scheme + "://" + hostPart + cleanPath + queryPart
}

// SanitizeShortcut cleans a short alias (lowercase a-z, 0-9, -, _, max 32 chars).
func SanitizeShortcut(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = strings.TrimPrefix(s, "/")
	if s == "" {
		return ""
	}
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
			if b.Len() >= 32 {
				break
			}
		}
	}
	return b.String()
}
