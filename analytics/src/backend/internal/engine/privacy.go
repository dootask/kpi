package engine

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/dootask/analytics/internal/model"
)

var botPatterns = []string{
	"googlebot", "bingbot", "baiduspider", "yandexbot", "yandex",
	"duckduckbot", "slurp", "ahrefsbot", "semrushbot", "mj12bot",
	"bytespider", "gptbot", "claudebot", "applebot", "facebookexternalhit",
	"twitterbot", "linkedinbot", "discordbot", "telegrambot", "slackbot",
	"curl/", "wget/", "python-requests", "python-urllib", "go-http-client",
	"java/", "okhttp/", "axios/", "headlesschrome", "phantomjs",
	"playwright", "puppeteer", "lighthouse", "pagespeed", "scrapy",
	"crawler", "spider", "bot/", "bot;",
}

var forbiddenPrivacyKeys = map[string]bool{
	"ip": true, "client_ip": true, "remote_ip": true, "remote_addr": true, "x_forwarded_for": true,
	"email": true, "mail": true, "phone": true, "mobile": true, "tel": true,
	"password": true, "passwd": true, "pwd": true, "secret": true, "token": true,
	"access_token": true, "authorization": true, "cookie": true, "cookies": true,
	"form_values": true, "formvalues": true, "form_data": true,
	"raw_query": true, "query": true, "query_string": true,
	"ssn": true, "id_card": true, "credit_card": true, "card_number": true,
}

var defaultUTMKeys = []string{"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"}

// IsBotUA detects known search crawlers, headless browsers, and CLI HTTP clients.
func IsBotUA(ua string) bool {
	s := strings.ToLower(strings.TrimSpace(ua))
	if s == "" {
		return true
	}
	for _, pat := range botPatterns {
		if strings.Contains(s, pat) {
			return true
		}
	}
	return false
}

// NormalizeHost strips scheme, path, and port, returning a lowercase hostname.
func NormalizeHost(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, err := url.Parse(s)
	if err != nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(u.Hostname()))
}

// MatchDomainAllowlist verifies whether host is permitted by site allowlist.
// Empty allowlist permits all domains. Supports exact match and *.example.com wildcard.
func MatchDomainAllowlist(allowlist []string, host string) bool {
	if len(allowlist) == 0 {
		return true
	}
	h := NormalizeHost(host)
	if h == "" {
		return false
	}
	for _, entry := range allowlist {
		rule := strings.ToLower(strings.TrimSpace(entry))
		if rule == "" {
			continue
		}
		if rule == "*" {
			return true
		}
		if strings.HasPrefix(rule, "*.") {
			suffix := rule[1:] // ".example.com"
			root := rule[2:]   // "example.com"
			if h == root || strings.HasSuffix(h, suffix) {
				return true
			}
		} else {
			ruleHost := NormalizeHost(rule)
			if h == ruleHost {
				return true
			}
		}
	}
	return false
}

// ExtractReferrerHost strips path, query string, and credentials, preserving ONLY hostname.
func ExtractReferrerHost(rawRef string, siteDomains []string) string {
	ref := strings.TrimSpace(rawRef)
	if ref == "" {
		return "direct"
	}
	host := NormalizeHost(ref)
	if host == "" {
		return "direct"
	}
	for _, d := range siteDomains {
		norm := NormalizeHost(strings.TrimPrefix(strings.TrimSpace(d), "*."))
		if norm != "" && (host == norm || strings.HasSuffix(host, "."+norm)) {
			return "direct"
		}
	}
	return host
}

// TemplatizePath extracts only the URL path (never storing raw query strings),
// harvests allowlisted UTM parameters, and applies site path template rules.
func TemplatizePath(rawURL, rawPath string, rules []model.PathRule, utmAllowlist []string) (pathTemplate string, utms map[string]string, hadRawQuery bool) {
	utms = make(map[string]string)
	allowedUTMs := make(map[string]bool)
	list := utmAllowlist
	if len(list) == 0 {
		list = defaultUTMKeys
	}
	for _, k := range list {
		allowedUTMs[strings.ToLower(strings.TrimSpace(k))] = true
	}

	p := strings.TrimSpace(rawPath)
	rawU := strings.TrimSpace(rawURL)
	if rawU != "" {
		if u, err := url.Parse(rawU); err == nil {
			if p == "" {
				p = u.Path
			}
			if u.RawQuery != "" {
				hadRawQuery = true
				qs := u.Query()
				for k, vals := range qs {
					lk := strings.ToLower(strings.TrimSpace(k))
					if allowedUTMs[lk] && len(vals) > 0 {
						v := truncateString(strings.TrimSpace(vals[0]), 64)
						if v != "" {
							utms[lk] = v
						}
					}
				}
			}
		}
	}

	// Also strip any accidental query/hash inside rawPath
	if idx := strings.IndexAny(p, "?#"); idx >= 0 {
		if p[idx] == '?' {
			hadRawQuery = true
			if qs, err := url.ParseQuery(p[idx+1:]); err == nil {
				for k, vals := range qs {
					lk := strings.ToLower(strings.TrimSpace(k))
					if allowedUTMs[lk] && len(vals) > 0 && utms[lk] == "" {
						v := truncateString(strings.TrimSpace(vals[0]), 64)
						if v != "" {
							utms[lk] = v
						}
					}
				}
			}
		}
		p = p[:idx]
	}

	p = strings.TrimSpace(p)
	if p == "" {
		p = "/"
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	if len(p) > 1 {
		p = strings.TrimRight(p, "/")
	}

	for _, rule := range rules {
		pat := strings.TrimSpace(rule.Pattern)
		tpl := strings.TrimSpace(rule.Template)
		if pat == "" || tpl == "" {
			continue
		}
		re, err := regexp.Compile(pat)
		if err != nil {
			continue
		}
		if re.MatchString(p) {
			p = tpl
			break
		}
	}
	return truncateString(p, 160), utms, hadRawQuery
}

// SanitizeProps filters custom event properties strictly against site allowlist,
// strips any privacy-sensitive keys, enforces maxProps, and truncates values.
func SanitizeProps(raw map[string]any, allowlist []string, maxProps int) (sanitized map[string]string, dropped []string, strippedPrivacy []string) {
	sanitized = make(map[string]string)
	dropped = make([]string, 0)
	strippedPrivacy = make([]string, 0)
	if len(raw) == 0 {
		return sanitized, dropped, strippedPrivacy
	}
	if maxProps <= 0 {
		maxProps = 10
	}

	allowed := make(map[string]bool, len(allowlist))
	for _, k := range allowlist {
		lk := strings.ToLower(strings.TrimSpace(k))
		if lk != "" && !forbiddenPrivacyKeys[lk] {
			allowed[lk] = true
		}
	}

	keys := make([]string, 0, len(raw))
	for k := range raw {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	for _, k := range keys {
		lk := strings.ToLower(strings.TrimSpace(k))
		if lk == "" {
			continue
		}
		if forbiddenPrivacyKeys[lk] {
			strippedPrivacy = append(strippedPrivacy, k)
			continue
		}
		if !allowed[lk] {
			dropped = append(dropped, k)
			continue
		}
		if len(sanitized) >= maxProps {
			dropped = append(dropped, k)
			continue
		}
		val := strings.TrimSpace(fmt.Sprint(raw[k]))
		if val == "" || val == "<nil>" {
			continue
		}
		sanitized[lk] = truncateString(val, 64)
	}
	return sanitized, dropped, strippedPrivacy
}

// HashVisitorID hashes a client-provided anonymous token scoped strictly to siteID
// so visitors cannot be correlated across different sites.
func HashVisitorID(siteID, rawToken string) string {
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(siteID + "|pa-visitor-v1|" + rawToken))
	return "v_" + hex.EncodeToString(sum[:8])
}

// HashToken hashes share tokens or passcodes using SHA-256.
func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	return hex.EncodeToString(sum[:])
}

// ParseDeviceBrowserOS classifies coarse device type, browser family, and OS from UA.
func ParseDeviceBrowserOS(ua string) (device, browser, osName string) {
	s := strings.ToLower(ua)
	switch {
	case strings.Contains(s, "ipad") || strings.Contains(s, "tablet"):
		device = "tablet"
	case strings.Contains(s, "mobile") || strings.Contains(s, "iphone") || strings.Contains(s, "android"):
		device = "mobile"
	default:
		device = "desktop"
	}

	switch {
	case strings.Contains(s, "edg/") || strings.Contains(s, "edge/"):
		browser = "Edge"
	case strings.Contains(s, "firefox/"):
		browser = "Firefox"
	case strings.Contains(s, "chrome/") && !strings.Contains(s, "chromium"):
		browser = "Chrome"
	case strings.Contains(s, "safari/") && !strings.Contains(s, "chrome/"):
		browser = "Safari"
	default:
		browser = "Other"
	}

	switch {
	case strings.Contains(s, "iphone") || strings.Contains(s, "ipad") || strings.Contains(s, "ios"):
		osName = "iOS"
	case strings.Contains(s, "android"):
		osName = "Android"
	case strings.Contains(s, "mac os x") || strings.Contains(s, "macintosh"):
		osName = "macOS"
	case strings.Contains(s, "windows"):
		osName = "Windows"
	case strings.Contains(s, "linux"):
		osName = "Linux"
	default:
		osName = "Other"
	}
	return device, browser, osName
}

// IsInternalTraffic checks whether internalToken matches site's excluded internal tokens.
func IsInternalTraffic(site model.Site, token string) bool {
	t := strings.TrimSpace(token)
	if t == "" || len(site.ExcludeInternalTokens) == 0 {
		return false
	}
	return slices.Contains(site.ExcludeInternalTokens, t)
}

// DayInTimezone converts a UTC timestamp to YYYY-MM-DD in the site's IANA timezone.
func DayInTimezone(ts time.Time, tz string) string {
	loc, err := time.LoadLocation(strings.TrimSpace(tz))
	if err != nil || loc == nil {
		loc = time.UTC
	}
	return ts.In(loc).Format("2006-01-02")
}

// ChannelLabel derives the normalized acquisition channel from UTM source or referrer host.
func ChannelLabel(utmSource, referrerHost string) string {
	if s := strings.TrimSpace(utmSource); s != "" {
		return "utm:" + strings.ToLower(s)
	}
	ref := strings.TrimSpace(referrerHost)
	if ref == "" || ref == "direct" {
		return "direct"
	}
	return strings.ToLower(ref)
}

func truncateString(s string, maxLen int) string {
	r := []rune(s)
	if len(r) <= maxLen {
		return s
	}
	return string(r[:maxLen])
}
