package redact

import (
	"encoding/json"
	"regexp"
	"sort"
	"strings"
)

const RedactedPlaceholder = "[REDACTED]"

type KeyValue struct {
	Key         string `json:"key"`
	Value       string `json:"value"`
	Enabled     bool   `json:"enabled"`
	Description string `json:"description,omitempty"`
}

type EnvVarDef struct {
	Key         string `json:"key"`
	PublicValue string `json:"publicValue"`
	IsSecret    bool   `json:"isSecret"`
	Description string `json:"description,omitempty"`
}

var (
	sensitiveKeyRe = regexp.MustCompile(`(?i)(authorization|proxy[-_]?authorization|cookie|set[-_]?cookie|api[-_]?key|x[-_]?api[-_]?key|auth[-_]?token|access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|client[-_]?secret|secret[-_]?key|private[-_]?key|password|passwd|pwd|secret|token|credential|bearer|signature|x[-_]?mock[-_]?key)`)
	bearerValRe    = regexp.MustCompile(`(?i)\b(Bearer|Basic|Token|ApiKey)\s+[A-Za-z0-9\-._~+/=]{6,}`)
	jwtValRe       = regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b`)
	templateVarRe  = regexp.MustCompile(`^\{\{[A-Za-z0-9_.-]+\}\}$`)
)

// IsSensitiveKey reports whether a header, query parameter, variable, or JSON field name
// represents a credential or secret that must never be persisted in plaintext.
func IsSensitiveKey(key string) bool {
	k := strings.TrimSpace(key)
	if k == "" {
		return false
	}
	return sensitiveKeyRe.MatchString(k)
}

// IsTemplatePlaceholder reports whether the value is strictly a safe variable reference like {{api_token}}.
func IsTemplatePlaceholder(val string) bool {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" || trimmed == RedactedPlaceholder {
		return true
	}
	// Allow "Bearer {{api_token}}" or "Basic {{basic_auth}}" as pure templates without literal secrets.
	if idx := strings.IndexByte(trimmed, ' '); idx > 0 {
		prefix := strings.ToLower(strings.TrimSpace(trimmed[:idx]))
		rest := strings.TrimSpace(trimmed[idx+1:])
		if (prefix == "bearer" || prefix == "basic" || prefix == "token") && templateVarRe.MatchString(rest) {
			return true
		}
	}
	return templateVarRe.MatchString(trimmed)
}

// LooksLikeSecretValue checks if a free-form value looks like a literal bearer token or JWT.
func LooksLikeSecretValue(val string) bool {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" || IsTemplatePlaceholder(trimmed) {
		return false
	}
	return bearerValRe.MatchString(trimmed) || jwtValRe.MatchString(trimmed)
}

// ScrubKeyValues redacts any sensitive key values or embedded token values while preserving template placeholders.
func ScrubKeyValues(items []KeyValue, prefix string) ([]KeyValue, []string) {
	if items == nil {
		return make([]KeyValue, 0), make([]string, 0)
	}
	out := make([]KeyValue, 0, len(items))
	redactedSet := make(map[string]struct{})
	for _, it := range items {
		next := it
		if strings.TrimSpace(next.Value) != "" && !IsTemplatePlaceholder(next.Value) {
			if IsSensitiveKey(next.Key) || LooksLikeSecretValue(next.Value) {
				next.Value = RedactedPlaceholder
				redactedSet[prefix+strings.TrimSpace(next.Key)] = struct{}{}
			}
		}
		out = append(out, next)
	}
	return out, sortedKeys(redactedSet)
}

// ScrubHeadersForRequestTemplate clears sensitive header literals (keeping only {{var}} templates or empty string).
func ScrubHeadersForRequestTemplate(items []KeyValue) ([]KeyValue, []string) {
	if items == nil {
		return make([]KeyValue, 0), make([]string, 0)
	}
	out := make([]KeyValue, 0, len(items))
	redactedSet := make(map[string]struct{})
	for _, it := range items {
		next := it
		if strings.TrimSpace(next.Value) != "" && !IsTemplatePlaceholder(next.Value) {
			if IsSensitiveKey(next.Key) || LooksLikeSecretValue(next.Value) {
				next.Value = ""
				redactedSet["header."+strings.TrimSpace(next.Key)] = struct{}{}
			}
		}
		out = append(out, next)
	}
	return out, sortedKeys(redactedSet)
}

// ScrubEnvVariables enforces zero secret persistence in env_schemas.
// Any variable marked isSecret or matching sensitive key patterns ALWAYS has publicValue forced to "".
func ScrubEnvVariables(vars []EnvVarDef) ([]EnvVarDef, []string) {
	if vars == nil {
		return make([]EnvVarDef, 0), make([]string, 0)
	}
	out := make([]EnvVarDef, 0, len(vars))
	stripped := make(map[string]struct{})
	for _, v := range vars {
		next := v
		next.Key = strings.TrimSpace(next.Key)
		if next.Key == "" {
			continue
		}
		if next.IsSecret || IsSensitiveKey(next.Key) || LooksLikeSecretValue(next.PublicValue) {
			next.IsSecret = true
			if strings.TrimSpace(next.PublicValue) != "" {
				stripped["env."+next.Key] = struct{}{}
			}
			next.PublicValue = ""
		}
		out = append(out, next)
	}
	return out, sortedKeys(stripped)
}

// ScrubJSONOrText scrubs sensitive fields from JSON payloads (preserving structure)
// or masks Bearer/JWT literals in plain text.
func ScrubJSONOrText(raw string) (string, []string) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return raw, make([]string, 0)
	}
	redactedSet := make(map[string]struct{})

	var parsed any
	if err := json.Unmarshal([]byte(trimmed), &parsed); err == nil {
		cleaned := scrubJSONValue(parsed, "body", redactedSet)
		b, err := json.MarshalIndent(cleaned, "", "  ")
		if err == nil {
			return string(b), sortedKeys(redactedSet)
		}
	}

	// Fallback text scrubbing
	out := raw
	if bearerValRe.MatchString(out) {
		out = bearerValRe.ReplaceAllString(out, "$1 "+RedactedPlaceholder)
		redactedSet["body.bearer"] = struct{}{}
	}
	if jwtValRe.MatchString(out) {
		out = jwtValRe.ReplaceAllString(out, RedactedPlaceholder)
		redactedSet["body.jwt"] = struct{}{}
	}
	// Also scrub key=value form pairs (e.g. password=xxx&token=yyy)
	out, formRedacted := scrubFormEncoded(out)
	for _, k := range formRedacted {
		redactedSet["body."+k] = struct{}{}
	}
	return out, sortedKeys(redactedSet)
}

func scrubFormEncoded(raw string) (string, []string) {
	if !strings.Contains(raw, "=") || strings.Contains(raw, "\n") {
		return raw, nil
	}
	parts := strings.Split(raw, "&")
	changed := false
	var keys []string
	for i, p := range parts {
		k, v, ok := strings.Cut(p, "=")
		if !ok {
			continue
		}
		if strings.TrimSpace(v) != "" && !IsTemplatePlaceholder(v) && (IsSensitiveKey(k) || LooksLikeSecretValue(v)) {
			parts[i] = k + "=" + RedactedPlaceholder
			keys = append(keys, k)
			changed = true
		}
	}
	if !changed {
		return raw, nil
	}
	return strings.Join(parts, "&"), keys
}

func scrubJSONValue(v any, path string, redactedSet map[string]struct{}) any {
	switch val := v.(type) {
	case map[string]any:
		out := make(map[string]any, len(val))
		for k, child := range val {
			childPath := path + "." + k
			if IsSensitiveKey(k) {
				if str, ok := child.(string); ok {
					if strings.TrimSpace(str) != "" && !IsTemplatePlaceholder(str) {
						out[k] = RedactedPlaceholder
						redactedSet[childPath] = struct{}{}
						continue
					}
					out[k] = str
					continue
				}
				if child != nil {
					out[k] = RedactedPlaceholder
					redactedSet[childPath] = struct{}{}
					continue
				}
			}
			out[k] = scrubJSONValue(child, childPath, redactedSet)
		}
		return out
	case []any:
		out := make([]any, len(val))
		for i, item := range val {
			out[i] = scrubJSONValue(item, path+"[]", redactedSet)
		}
		return out
	case string:
		if LooksLikeSecretValue(val) {
			redactedSet[path] = struct{}{}
			return RedactedPlaceholder
		}
		return val
	default:
		return v
	}
}

// ScrubFreeText masks any bearer tokens or JWTs from summary/audit strings.
func ScrubFreeText(s string) string {
	out := bearerValRe.ReplaceAllString(s, "$1 "+RedactedPlaceholder)
	out = jwtValRe.ReplaceAllString(out, RedactedPlaceholder)
	return out
}

func sortedKeys(m map[string]struct{}) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
