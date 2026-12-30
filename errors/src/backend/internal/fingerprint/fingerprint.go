package fingerprint

import (
	"crypto/sha256"
	"encoding/hex"
	"path"
	"regexp"
	"strings"

	"github.com/dootask/errors/internal/model"
)

var (
	// Business error codes like ERR_ORDER_409, E_PAY_502, CODE_1001 are preserved!
	reBizCode   = regexp.MustCompile(`\b(?:ERR|E|CODE|BIZ|ORD|PAY|INV)[A-Z0-9_]*_\d+\b`)
	reUUID      = regexp.MustCompile(`(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`)
	reHexAddr   = regexp.MustCompile(`(?i)\b0x[0-9a-f]{4,}\b`)
	reLongHex   = regexp.MustCompile(`(?i)\b[0-9a-f]{16,}\b`)
	rePrefixedN = regexp.MustCompile(`(?i)\b(ord|order|tx|txn|req|trace|span|usr|user|id|item|sku|cart)[-_:#]?\d{3,}\b`)
	reNumber    = regexp.MustCompile(`\b\d{2,}\b`)
	reMultiSp   = regexp.MustCompile(`\s+`)
	reAnonFn    = regexp.MustCompile(`(?i)(anonymous|<anonymous>|func\d+|lambda\$\d+|closure\$\d+)`)
)

// ExtractBusinessCode finds the first explicit business error code if not already set.
func ExtractBusinessCode(explicit, message string) string {
	if strings.TrimSpace(explicit) != "" {
		return strings.TrimSpace(explicit)
	}
	if m := reBizCode.FindString(message); m != "" {
		return m
	}
	return ""
}

// NormalizeText strips UUIDs, hex addresses, long hashes, and random numeric IDs
// while explicitly preserving business error codes such as ERR_ORDER_409.
func NormalizeText(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	// Protect business error codes with placeholders before stripping numbers
	preserved := make([]string, 0, 4)
	s = reBizCode.ReplaceAllStringFunc(s, func(code string) string {
		idx := len(preserved)
		preserved = append(preserved, code)
		return "__BIZCODE_" + string(rune('A'+idx)) + "__"
	})

	s = reUUID.ReplaceAllString(s, "<uuid>")
	s = reHexAddr.ReplaceAllString(s, "<hex>")
	s = reLongHex.ReplaceAllString(s, "<hash>")
	s = rePrefixedN.ReplaceAllString(s, "$1-<id>")
	s = reNumber.ReplaceAllString(s, "<num>")
	s = reMultiSp.ReplaceAllString(s, " ")

	for idx, code := range preserved {
		s = strings.ReplaceAll(s, "__BIZCODE_"+string(rune('A'+idx))+"__", code)
	}
	return strings.TrimSpace(s)
}

// NormalizeFunction cleans anonymous/generated suffixes from stack frame function names.
func NormalizeFunction(fn string) string {
	s := strings.TrimSpace(fn)
	if s == "" {
		return "<unknown>"
	}
	s = reAnonFn.ReplaceAllString(s, "<anon>")
	s = reHexAddr.ReplaceAllString(s, "<hex>")
	return strings.TrimSpace(s)
}

// NormalizeFilename removes host/build hash prefixes from stack frame file paths.
func NormalizeFilename(file string) string {
	s := strings.TrimSpace(file)
	if s == "" {
		return ""
	}
	// Strip scheme+host if present
	if idx := strings.Index(s, "://"); idx >= 0 {
		rest := s[idx+3:]
		if slash := strings.IndexByte(rest, '/'); slash >= 0 {
			s = rest[slash:]
		}
	}
	// Strip query or hash
	if idx := strings.IndexAny(s, "?#"); idx >= 0 {
		s = s[:idx]
	}
	cleaned := path.Clean(s)
	return strings.TrimPrefix(cleaned, "/")
}

// Result holds the stable fingerprint hash, extracted business code, title, and culprit.
type Result struct {
	Fingerprint string
	ErrorCode   string
	Title       string
	Culprit     string
}

// Compute builds a stable fingerprint from error type, business error code,
// normalized function names, and the first 3 in-app stack frames.
func Compute(errorType, errorCode, message string, frames []model.StackFrame) Result {
	code := ExtractBusinessCode(errorCode, message)
	normType := strings.TrimSpace(errorType)
	if normType == "" {
		normType = "Error"
	}
	normMsg := NormalizeText(message)

	// Select top 3 in_app frames; fall back to first 2 frames if no in_app frames exist
	inApp := make([]model.StackFrame, 0, 3)
	for _, f := range frames {
		if f.InApp {
			inApp = append(inApp, f)
			if len(inApp) == 3 {
				break
			}
		}
	}
	selected := inApp
	if len(selected) == 0 {
		limit := len(frames)
		if limit > 2 {
			limit = 2
		}
		selected = frames[:limit]
	}

	var parts []string
	parts = append(parts, "type="+strings.ToLower(normType))
	if code != "" {
		parts = append(parts, "code="+strings.ToUpper(code))
	}

	culprit := ""
	if len(selected) > 0 {
		for i, f := range selected {
			fn := NormalizeFunction(f.Function)
			file := NormalizeFilename(f.Filename)
			parts = append(parts, "frame="+file+":"+fn)
			if i == 0 {
				if file != "" && fn != "<unknown>" {
					culprit = file + " in " + fn
				} else if file != "" {
					culprit = file
				} else {
					culprit = fn
				}
			}
		}
	} else {
		parts = append(parts, "msg="+strings.ToLower(normMsg))
		culprit = normType
	}

	sum := sha256.Sum256([]byte(strings.Join(parts, "|")))
	fp := "fp_" + hex.EncodeToString(sum[:12])

	title := normType
	if code != "" {
		title = normType + " [" + code + "]"
	}
	if normMsg != "" && !strings.EqualFold(normMsg, normType) {
		short := normMsg
		if len(short) > 110 {
			short = short[:107] + "..."
		}
		title = title + ": " + short
	}

	return Result{
		Fingerprint: fp,
		ErrorCode:   code,
		Title:       title,
		Culprit:     culprit,
	}
}
