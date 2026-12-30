package redact

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/dootask/errors/internal/model"
)

const (
	MaxMessageLen     = 512
	MaxErrorTypeLen   = 128
	MaxErrorCodeLen   = 64
	MaxFrameFieldLen  = 256
	MaxFramesCount    = 40
	MaxTagValueLen    = 128
	MaxTagsCount      = 16
	MaxContextValLen  = 256
)

var (
	reBearer     = regexp.MustCompile(`(?i)\bBearer\s+[A-Za-z0-9\-._~+/]+=*`)
	reBasicAuth  = regexp.MustCompile(`(?i)\bBasic\s+[A-Za-z0-9+/=]{6,}`)
	reJWT        = regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{6,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b`)
	reHeaderKV   = regexp.MustCompile(`(?i)\b(authorization|proxy-authorization|x-api-key|x-auth-token|x-access-token|x-csrf-token|cookie|set-cookie|api[_-]?key|access[_-]?token|refresh[_-]?token|secret[_-]?key|client[_-]?secret|password|passwd|pwd|private[_-]?key|session[_-]?id|token)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;&\)\]}]+)`)
	reURLWithQry = regexp.MustCompile(`https?://[^\s"'<>?#]+\?[^\s"'<>#]+`)
	reQueryParam = regexp.MustCompile(`(?i)([?&](?:token|access_token|api_key|apikey|key|secret|password|pwd|auth|session|sig|signature|cookie)=)[^&\s"'<>]+`)
)

// Allowed safe tag keys (strict allowlist)
var allowedTagKeys = map[string]bool{
	"service":     true,
	"module":      true,
	"region":      true,
	"env":         true,
	"environment": true,
	"browser":     true,
	"os":          true,
	"runtime":     true,
	"method":      true,
	"http_method": true,
	"status_code": true,
	"route":       true,
	"error_code":  true,
	"component":   true,
	"sdk":         true,
	"stage":       true,
	"platform":    true,
}

// SanitizedEvent is guaranteed to hold ONLY redacted, whitelisted, truncated metadata.
type SanitizedEvent struct {
	EventID         string
	Environment     string
	ReleaseVersion  string
	ArtifactID      string
	ErrorType       string
	ErrorCode       string
	Message         string
	Frames          []model.StackFrame
	UserHash        string
	SafeTags        map[string]string
	SafeContext     model.SafeContext
	RawRedactedJSON string
}

// ScrubString removes sensitive tokens, credentials, cookies, auth headers, JWTs,
// and URL query strings from any text before it touches storage or output.
func ScrubString(raw string, maxLen int) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	// Strip query strings completely from any embedded URLs
	s = reURLWithQry.ReplaceAllStringFunc(s, func(match string) string {
		if idx := strings.IndexByte(match, '?'); idx >= 0 {
			return match[:idx]
		}
		return match
	})
	s = reQueryParam.ReplaceAllString(s, "${1}[REDACTED]")
	s = reJWT.ReplaceAllString(s, "[REDACTED_JWT]")
	s = reBearer.ReplaceAllString(s, "Bearer [REDACTED]")
	s = reBasicAuth.ReplaceAllString(s, "Basic [REDACTED]")
	s = reHeaderKV.ReplaceAllString(s, "$1=[REDACTED]")
	return truncateUTF8(s, maxLen)
}

// StripURLQuery parses a URL or path and strips query strings, fragments, and userinfo.
func StripURLQuery(raw string, maxLen int) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if u, err := url.Parse(s); err == nil {
		u.RawQuery = ""
		u.Fragment = ""
		u.User = nil
		if u.Scheme != "" && u.Host != "" {
			return truncateUTF8(ScrubString(u.Scheme+"://"+u.Host+u.Path, maxLen), maxLen)
		}
		if u.Path != "" {
			return truncateUTF8(ScrubString(u.Path, maxLen), maxLen)
		}
	}
	if idx := strings.IndexAny(s, "?#"); idx >= 0 {
		s = s[:idx]
	}
	return truncateUTF8(ScrubString(s, maxLen), maxLen)
}

// HashUser anonymizes an optional user identifier with a project-scoped salt.
// Raw user identifiers, emails, or IPs are never persisted.
func HashUser(projectID, rawUser string) string {
	rawUser = strings.TrimSpace(rawUser)
	if rawUser == "" {
		return ""
	}
	h := sha256.Sum256([]byte("errors-anon-v1:" + projectID + ":" + rawUser))
	return "u_" + hex.EncodeToString(h[:8])
}

// SanitizeEvent applies strict pre-storage redaction & field allowlisting.
// Request bodies, query strings, cookies, Authorization/API-Key headers, and
// arbitrary unknown context keys are discarded completely.
func SanitizeEvent(projectID string, in model.IncomingEventPayload) SanitizedEvent {
	env := sanitizeIdentifier(in.Environment, 32)
	if env == "" {
		env = "production"
	}
	releaseVer := sanitizeRelease(in.Release)
	artifactID := sanitizeIdentifier(in.ArtifactID, 64)

	errType := ScrubString(in.ErrorType, MaxErrorTypeLen)
	if errType == "" {
		errType = "Error"
	}
	errCode := sanitizeErrorCode(in.ErrorCode)
	msg := ScrubString(in.Message, MaxMessageLen)
	if msg == "" {
		msg = errType
	}

	// Sanitize stack frames
	frameLimit := len(in.Frames)
	if frameLimit > MaxFramesCount {
		frameLimit = MaxFramesCount
	}
	frames := make([]model.StackFrame, 0, frameLimit)
	for i := 0; i < frameLimit; i++ {
		f := in.Frames[i]
		filename := StripURLQuery(f.Filename, MaxFrameFieldLen)
		fn := ScrubString(f.Function, MaxFrameFieldLen)
		ctxLine := ScrubString(f.ContextLine, MaxFrameFieldLen)
		inApp := classifyInApp(filename, fn, f.InApp)
		line := f.Line
		if line < 0 {
			line = 0
		}
		col := f.Column
		if col < 0 {
			col = 0
		}
		frames = append(frames, model.StackFrame{
			Filename:    filename,
			Function:    fn,
			Line:        line,
			Column:      col,
			InApp:       inApp,
			ContextLine: ctxLine,
		})
	}

	// Whitelist safe tags only
	safeTags := make(map[string]string)
	for k, v := range in.Tags {
		if len(safeTags) >= MaxTagsCount {
			break
		}
		lk := strings.ToLower(strings.TrimSpace(k))
		if !allowedTagKeys[lk] {
			continue
		}
		sv := stringifyScalar(v)
		if sv == "" {
			continue
		}
		safeTags[lk] = ScrubString(sv, MaxTagValueLen)
	}

	// Whitelist safe context fields only; explicitly NEVER read body, headers, cookies, query
	safeCtx := extractSafeContext(in.Context, in.Request)

	userHash := HashUser(projectID, in.UserID)

	// Build raw_redacted_json strictly from the already-sanitized fields so the
	// raw mode view can never expose any discarded request body, header, cookie, or secret.
	rawView := struct {
		EventID     string            `json:"event_id"`
		Environment string            `json:"environment"`
		Release     string            `json:"release,omitempty"`
		ArtifactID  string            `json:"artifact_id,omitempty"`
		ErrorType   string            `json:"error_type"`
		ErrorCode   string            `json:"error_code,omitempty"`
		Message     string            `json:"message"`
		UserHash    string            `json:"user_hash,omitempty"`
		Frames      []model.StackFrame `json:"frames"`
		SafeTags    map[string]string `json:"safe_tags,omitempty"`
		SafeContext model.SafeContext `json:"safe_context"`
		Redacted    []string          `json:"discarded_fields"`
	}{
		EventID:     sanitizeIdentifier(in.EventID, 96),
		Environment: env,
		Release:     releaseVer,
		ArtifactID:  artifactID,
		ErrorType:   errType,
		ErrorCode:   errCode,
		Message:     msg,
		UserHash:    userHash,
		Frames:      frames,
		SafeTags:    safeTags,
		SafeContext: safeCtx,
		Redacted:    []string{"request.body", "request.query", "headers", "cookies", "authorization"},
	}
	rawBytes, _ := json.Marshal(rawView)

	return SanitizedEvent{
		EventID:         rawView.EventID,
		Environment:     env,
		ReleaseVersion:  releaseVer,
		ArtifactID:      artifactID,
		ErrorType:       errType,
		ErrorCode:       errCode,
		Message:         msg,
		Frames:          frames,
		UserHash:        userHash,
		SafeTags:        safeTags,
		SafeContext:     safeCtx,
		RawRedactedJSON: string(rawBytes),
	}
}

func extractSafeContext(ctx map[string]any, req map[string]any) model.SafeContext {
	out := model.SafeContext{}
	getStr := func(m map[string]any, keys ...string) string {
		if m == nil {
			return ""
		}
		for _, k := range keys {
			if v, ok := m[k]; ok {
				if s := stringifyScalar(v); s != "" {
					return s
				}
			}
		}
		return ""
	}
	urlRaw := getStr(ctx, "url_path", "url", "path", "route")
	if urlRaw == "" {
		urlRaw = getStr(req, "url", "path")
	}
	if urlRaw != "" {
		out.URLPath = StripURLQuery(urlRaw, MaxContextValLen)
	}
	method := strings.ToUpper(getStr(ctx, "http_method", "method"))
	if method == "" {
		method = strings.ToUpper(getStr(req, "method"))
	}
	switch method {
	case "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS":
		out.HTTPMethod = method
	}
	if ctx != nil {
		if v, ok := ctx["status_code"]; ok {
			switch n := v.(type) {
			case float64:
				if n >= 100 && n <= 599 {
					out.StatusCode = int(n)
				}
			case int:
				if n >= 100 && n <= 599 {
					out.StatusCode = n
				}
			}
		}
	}
	out.Runtime = ScrubString(getStr(ctx, "runtime"), 64)
	out.OS = ScrubString(getStr(ctx, "os"), 64)
	out.Browser = ScrubString(getStr(ctx, "browser"), 64)
	out.Device = ScrubString(getStr(ctx, "device"), 64)
	out.Locale = ScrubString(getStr(ctx, "locale"), 32)
	return out
}

func classifyInApp(filename, fn string, explicit *bool) bool {
	if explicit != nil {
		return *explicit
	}
	lf := strings.ToLower(filename)
	lfn := strings.ToLower(fn)
	frameworkHints := []string{
		"node_modules/",
		"vendor/",
		"runtime/",
		"net/http/",
		"react-dom",
		"scheduler",
		"webpack/runtime",
		"<anonymous>",
		"internal/modules/",
		"pkg/mod/",
	}
	for _, h := range frameworkHints {
		if strings.Contains(lf, h) || strings.Contains(lfn, h) {
			return false
		}
	}
	return filename != "" || fn != ""
}

func sanitizeIdentifier(s string, maxLen int) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') ||
			r == '-' || r == '_' || r == '.' || r == ':' {
			b.WriteRune(r)
		}
	}
	return truncateUTF8(b.String(), maxLen)
}

func sanitizeRelease(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') ||
			r == '-' || r == '_' || r == '.' || r == '+' || r == '/' {
			b.WriteRune(r)
		}
	}
	return truncateUTF8(b.String(), 64)
}

func sanitizeErrorCode(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') ||
			r == '_' || r == '-' || r == '.' {
			b.WriteRune(r)
		}
	}
	return truncateUTF8(b.String(), MaxErrorCodeLen)
}

func stringifyScalar(v any) string {
	switch x := v.(type) {
	case string:
		return strings.TrimSpace(x)
	case float64:
		b, _ := json.Marshal(x)
		return string(b)
	case bool:
		if x {
			return "true"
		}
		return "false"
	default:
		return ""
	}
}

func truncateUTF8(s string, maxBytes int) string {
	if maxBytes <= 0 || len(s) <= maxBytes {
		return s
	}
	// Back off to valid UTF-8 rune boundary
	n := maxBytes
	for n > 0 && !utf8.RuneStart(s[n]) {
		n--
	}
	return s[:n]
}
