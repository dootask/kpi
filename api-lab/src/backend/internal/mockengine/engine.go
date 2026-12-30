package mockengine

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	MaxDelayMS        = 3000
	DefaultRatePerMin = 60
	DefaultMaxBody    = 65536 // 64 KB
)

var (
	namespaceRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,47}$`)
	paramSegRe  = regexp.MustCompile(`^(\{[A-Za-z0-9_.-]+\}|:[A-Za-z0-9_.-]+)$`)
)

// SafeContentTypes restricts Mock outputs to non-executable data formats (no text/html or JS).
var SafeContentTypes = map[string]bool{
	"application/json": true,
	"text/plain":       true,
	"application/xml":  true,
	"text/csv":         true,
}

func IsValidNamespace(ns string) bool {
	return namespaceRe.MatchString(strings.TrimSpace(ns))
}

func SanitizeContentType(ct string) string {
	base := strings.ToLower(strings.TrimSpace(strings.Split(ct, ";")[0]))
	if SafeContentTypes[base] {
		return base + "; charset=utf-8"
	}
	return "application/json; charset=utf-8"
}

func HashAccessKey(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(trimmed))
	return hex.EncodeToString(sum[:])
}

func VerifyAccessKey(expectedHash, providedRaw string) bool {
	if expectedHash == "" {
		return true
	}
	providedHash := HashAccessKey(providedRaw)
	if len(providedHash) != len(expectedHash) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(expectedHash), []byte(providedHash)) == 1
}

type RouteCandidate struct {
	ID           string
	Namespace    string
	Method       string
	PathTemplate string
	Status       string
	ExpiresAt    string
}

type MatchResult struct {
	Route       RouteCandidate
	Params      map[string]string
	MatchType   string // "exact_static" | "parameterized"
	Specificity int
}

type ConflictInfo struct {
	HasExactConflict bool     `json:"hasExactConflict"`
	ConflictRouteID  string   `json:"conflictRouteId,omitempty"`
	Warnings         []string `json:"warnings"`
	MatchPriority    string   `json:"matchPriority"` // "exact_static" | "parameterized"
}

// NormalizePath cleans leading/trailing slashes into a canonical "/a/b" form.
func NormalizePath(p string) string {
	p = strings.TrimSpace(p)
	if idx := strings.IndexByte(p, '?'); idx >= 0 {
		p = p[:idx]
	}
	if p == "" || p == "/" {
		return "/"
	}
	segs := splitSegments(p)
	if len(segs) == 0 {
		return "/"
	}
	return "/" + strings.Join(segs, "/")
}

func splitSegments(p string) []string {
	raw := strings.Split(strings.Trim(p, "/"), "/")
	out := make([]string, 0, len(raw))
	for _, s := range raw {
		if s != "" {
			out = append(out, s)
		}
	}
	return out
}

func isParamSegment(seg string) (string, bool) {
	if !paramSegRe.MatchString(seg) {
		return "", false
	}
	if strings.HasPrefix(seg, "{") && strings.HasSuffix(seg, "}") {
		return seg[1 : len(seg)-1], true
	}
	if strings.HasPrefix(seg, ":") {
		return seg[1:], true
	}
	return "", false
}

// IsExactStaticPath reports whether a path template contains zero variable parameters.
func IsExactStaticPath(pathTemplate string) bool {
	for _, seg := range splitSegments(pathTemplate) {
		if _, isParam := isParamSegment(seg); isParam {
			return false
		}
	}
	return true
}

// CanonicalSignature replaces parameter names with "{*}" so `/orders/{id}` and `/orders/{orderId}`
// are detected as conflicting templates.
func CanonicalSignature(pathTemplate string) string {
	segs := splitSegments(pathTemplate)
	out := make([]string, len(segs))
	for i, s := range segs {
		if _, isParam := isParamSegment(s); isParam {
			out[i] = "{*}"
		} else {
			out[i] = s
		}
	}
	return "/" + strings.Join(out, "/")
}

// MatchRoute matches an incoming path against routes in the same namespace & method.
// Strict deterministic priority:
//  1. Exact static path (zero param segments) ALWAYS beats parameterized templates.
//  2. Among parameterized templates, higher count of static segments and earlier static positions win.
func MatchRoute(routes []RouteCandidate, namespace, method, reqPath string) (*MatchResult, bool) {
	ns := strings.ToLower(strings.TrimSpace(namespace))
	m := strings.ToUpper(strings.TrimSpace(method))
	reqSegs := splitSegments(NormalizePath(reqPath))

	var matches []MatchResult
	for _, r := range routes {
		if !strings.EqualFold(r.Namespace, ns) || !strings.EqualFold(r.Method, m) {
			continue
		}
		tplSegs := splitSegments(NormalizePath(r.PathTemplate))
		if len(tplSegs) != len(reqSegs) {
			continue
		}
		params := make(map[string]string)
		matched := true
		staticCount := 0
		positionScore := 0
		for i := range tplSegs {
			if name, isParam := isParamSegment(tplSegs[i]); isParam {
				params[name] = reqSegs[i]
			} else if tplSegs[i] == reqSegs[i] {
				staticCount++
				// Earlier static segments carry higher weight
				positionScore += 1 << uint(min(15, len(tplSegs)-i))
			} else {
				matched = false
				break
			}
		}
		if !matched {
			continue
		}
		isExact := staticCount == len(tplSegs)
		matchType := "parameterized"
		specificity := staticCount*100000 + positionScore
		if isExact {
			matchType = "exact_static"
			specificity = 1_000_000_000 + len(tplSegs)
		}
		matches = append(matches, MatchResult{
			Route:       r,
			Params:      params,
			MatchType:   matchType,
			Specificity: specificity,
		})
	}

	if len(matches) == 0 {
		return nil, false
	}

	sort.SliceStable(matches, func(i, j int) bool {
		if matches[i].Specificity != matches[j].Specificity {
			return matches[i].Specificity > matches[j].Specificity
		}
		return matches[i].Route.ID < matches[j].Route.ID
	})

	best := matches[0]
	return &best, true
}

// CheckConflict analyzes whether a candidate route duplicates or overlaps existing routes in the namespace.
func CheckConflict(existing []RouteCandidate, excludeID, namespace, method, pathTemplate string) ConflictInfo {
	norm := NormalizePath(pathTemplate)
	sig := CanonicalSignature(norm)
	isStatic := IsExactStaticPath(norm)
	priority := "parameterized"
	if isStatic {
		priority = "exact_static"
	}

	info := ConflictInfo{
		Warnings:      make([]string, 0),
		MatchPriority: priority,
	}

	candSegs := splitSegments(norm)
	for _, r := range existing {
		if r.ID == excludeID {
			continue
		}
		if !strings.EqualFold(r.Namespace, namespace) || !strings.EqualFold(r.Method, method) {
			continue
		}
		otherNorm := NormalizePath(r.PathTemplate)
		if CanonicalSignature(otherNorm) == sig {
			info.HasExactConflict = true
			info.ConflictRouteID = r.ID
			info.Warnings = append(info.Warnings, "Exact route conflict with existing path "+otherNorm)
			continue
		}
		otherSegs := splitSegments(otherNorm)
		if len(otherSegs) != len(candSegs) {
			continue
		}
		overlap := true
		for i := range candSegs {
			_, cParam := isParamSegment(candSegs[i])
			_, oParam := isParamSegment(otherSegs[i])
			if !cParam && !oParam && candSegs[i] != otherSegs[i] {
				overlap = false
				break
			}
		}
		if overlap {
			if isStatic && !IsExactStaticPath(otherNorm) {
				info.Warnings = append(info.Warnings, "Exact static path "+norm+" will strictly take priority over template "+otherNorm)
			} else if !isStatic && IsExactStaticPath(otherNorm) {
				info.Warnings = append(info.Warnings, "Existing static path "+otherNorm+" will strictly take priority over template "+norm)
			} else {
				info.Warnings = append(info.Warnings, "Overlapping template with "+otherNorm+"; static segments resolve priority")
			}
		}
	}
	return info
}

// IsExpired checks whether a route has reached its expiration timestamp.
func IsExpired(status, expiresAt string, now time.Time) bool {
	if status == "expired" {
		return true
	}
	if strings.TrimSpace(expiresAt) == "" {
		return false
	}
	t, err := time.Parse(time.RFC3339, strings.TrimSpace(expiresAt))
	if err != nil {
		return false
	}
	return !now.Before(t)
}

// RateLimiter implements a simple per-route sliding 1-minute window limiter.
type RateLimiter struct {
	mu      sync.Mutex
	windows map[string][]time.Time
}

func NewRateLimiter() *RateLimiter {
	return &RateLimiter{
		windows: make(map[string][]time.Time),
	}
}

func (rl *RateLimiter) Allow(routeID string, limitPerMin int, now time.Time) bool {
	if limitPerMin <= 0 {
		limitPerMin = DefaultRatePerMin
	}
	rl.mu.Lock()
	defer rl.mu.Unlock()

	cutoff := now.Add(-1 * time.Minute)
	hits := rl.windows[routeID]
	kept := hits[:0]
	for _, ts := range hits {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	if len(kept) >= limitPerMin {
		rl.windows[routeID] = kept
		return false
	}
	kept = append(kept, now)
	rl.windows[routeID] = kept
	return true
}
