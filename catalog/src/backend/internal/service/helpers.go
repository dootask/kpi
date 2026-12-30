package service

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/catalog/internal/model"
	"github.com/google/uuid"
	"golang.org/x/net/html"
)

type AppError struct {
	Status      int               `json:"-"`
	Code        string            `json:"code"`
	Message     string            `json:"message"`
	FieldErrors map[string]string `json:"field_errors,omitempty"`
	Details     any               `json:"details,omitempty"`
}

func (e *AppError) Error() string {
	return e.Message
}

func NewError(status int, code, msg string) *AppError {
	return &AppError{Status: status, Code: code, Message: msg}
}

func NewFieldError(status int, code, msg string, fields map[string]string) *AppError {
	return &AppError{Status: status, Code: code, Message: msg, FieldErrors: fields}
}

func NewDetailsError(status int, code, msg string, details any) *AppError {
	return &AppError{Status: status, Code: code, Message: msg, Details: details}
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func newID(prefix string) string {
	return prefix + "_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:16]
}

func randomHexToken(nBytes int) (string, error) {
	b := make([]byte, nBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func sha256String(s string) string {
	return sha256Hex([]byte(s))
}

func canonicalVariantKey(attrs map[string]string) string {
	if len(attrs) == 0 {
		return "default"
	}
	keys := make([]string, 0, len(attrs))
	for k := range attrs {
		keys = append(keys, strings.TrimSpace(k))
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, k+"="+strings.TrimSpace(attrs[k]))
	}
	return strings.Join(parts, "|")
}

// ValidateBarcode validates leading-zero preserving EAN-13, EAN-8, UPC-A check digits.
func ValidateBarcode(barcode string) error {
	bc := strings.TrimSpace(barcode)
	if bc == "" {
		return nil
	}
	if len(bc) > 32 {
		return errors.New("barcode exceeds 32 characters")
	}
	allDigits := true
	for _, r := range bc {
		if r < '0' || r > '9' {
			allDigits = false
			break
		}
	}
	if !allDigits {
		for _, r := range bc {
			if !((r >= '0' && r <= '9') || (r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') || r == '-' || r == '_') {
				return errors.New("barcode contains invalid characters")
			}
		}
		return nil
	}
	switch len(bc) {
	case 13:
		sum := 0
		for i := 0; i < 12; i++ {
			d := int(bc[i] - '0')
			if i%2 == 0 {
				sum += d
			} else {
				sum += d * 3
			}
		}
		expected := (10 - (sum % 10)) % 10
		if int(bc[12]-'0') != expected {
			return fmt.Errorf("invalid EAN-13 check digit (expected %d)", expected)
		}
	case 8:
		sum := 0
		for i := 0; i < 7; i++ {
			d := int(bc[i] - '0')
			if i%2 == 0 {
				sum += d * 3
			} else {
				sum += d
			}
		}
		expected := (10 - (sum % 10)) % 10
		if int(bc[7]-'0') != expected {
			return fmt.Errorf("invalid EAN-8 check digit (expected %d)", expected)
		}
	case 12:
		sum := 0
		for i := 0; i < 11; i++ {
			d := int(bc[i] - '0')
			if i%2 == 0 {
				sum += d * 3
			} else {
				sum += d
			}
		}
		expected := (10 - (sum % 10)) % 10
		if int(bc[11]-'0') != expected {
			return fmt.Errorf("invalid UPC-A check digit (expected %d)", expected)
		}
	default:
		if len(bc) < 6 {
			return errors.New("numeric barcode must be at least 6 digits")
		}
	}
	return nil
}

// SanitizeHTML strips all unsafe tags, event handlers, and dangerous URLs,
// returning safe HTML and plain text summary.
func SanitizeHTML(raw string) (string, string) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", ""
	}
	doc, err := html.Parse(strings.NewReader("<div>" + raw + "</div>"))
	if err != nil {
		escaped := html.EscapeString(raw)
		return "<p>" + escaped + "</p>", raw
	}
	allowedTags := map[string]bool{
		"p": true, "br": true, "ul": true, "ol": true, "li": true,
		"strong": true, "em": true, "b": true, "i": true,
		"h3": true, "h4": true, "blockquote": true, "code": true,
		"table": true, "thead": true, "tbody": true, "tr": true, "th": true, "td": true,
	}
	skipTags := map[string]bool{
		"script": true, "style": true, "iframe": true, "object": true,
		"embed": true, "form": true, "input": true, "svg": true, "math": true,
	}

	var out bytes.Buffer
	var plain bytes.Buffer

	var walk func(*html.Node)
	walk = func(n *html.Node) {
		switch n.Type {
		case html.TextNode:
			txt := n.Data
			out.WriteString(html.EscapeString(txt))
			plain.WriteString(txt)
		case html.ElementNode:
			tag := strings.ToLower(n.Data)
			if skipTags[tag] {
				return
			}
			if allowedTags[tag] {
				out.WriteString("<" + tag + ">")
				if tag == "br" {
					plain.WriteString(" ")
					return
				}
				for c := n.FirstChild; c != nil; c = c.NextSibling {
					walk(c)
				}
				out.WriteString("</" + tag + ">")
				if tag == "p" || tag == "li" || tag == "h3" || tag == "h4" || tag == "tr" {
					plain.WriteString(" ")
				}
				return
			}
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c)
			}
		default:
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c)
			}
		}
	}

	walk(doc)
	cleanHTML := strings.TrimSpace(out.String())
	cleanPlain := strings.Join(strings.Fields(plain.String()), " ")
	return cleanHTML, cleanPlain
}

// SanitizeCSVCell defends against CSV spreadsheet formula injection (=, +, -, @, \t, \r)
// while preserving leading zeros on numeric strings (codes/barcodes).
func SanitizeCSVCell(val string) string {
	if val == "" {
		return ""
	}
	first := val[0]
	if first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' || first == '\r' {
		return "'" + val
	}
	return val
}

// InspectImage checks magic bytes, mime type, and image dimensions under a 64MP budget.
func InspectImage(data []byte, filename string) (mimeType string, width int, height int, err error) {
	if len(data) == 0 {
		return "", 0, 0, NewError(http.StatusBadRequest, "empty_file", "File is empty")
	}
	detected := http.DetectContentType(data)
	switch {
	case strings.HasPrefix(detected, "image/png"),
		strings.HasPrefix(detected, "image/jpeg"),
		strings.HasPrefix(detected, "image/gif"):
		cfg, _, decErr := image.DecodeConfig(bytes.NewReader(data))
		if decErr != nil {
			return "", 0, 0, NewError(http.StatusBadRequest, "invalid_image", "Cannot decode image header: "+decErr.Error())
		}
		if int64(cfg.Width)*int64(cfg.Height) > 64_000_000 {
			return "", 0, 0, NewError(http.StatusBadRequest, "image_too_large", "Image exceeds maximum 64M pixel budget")
		}
		return detected, cfg.Width, cfg.Height, nil
	case strings.HasPrefix(detected, "application/pdf"):
		return "application/pdf", 0, 0, nil
	case strings.HasPrefix(detected, "image/webp"):
		return "image/webp", 0, 0, nil
	case strings.HasSuffix(strings.ToLower(filename), ".csv") || strings.HasPrefix(detected, "text/plain"):
		return "text/csv; charset=utf-8", 0, 0, nil
	default:
		return "", 0, 0, NewError(http.StatusBadRequest, "unsupported_file_type", "Unsupported file type: "+detected)
	}
}

func validateAttributeValue(def model.AttributeDef, raw any) (any, error) {
	if raw == nil {
		return nil, nil
	}
	switch def.Type {
	case "text", "reference":
		s, ok := raw.(string)
		if !ok {
			s = fmt.Sprintf("%v", raw)
		}
		return strings.TrimSpace(s), nil
	case "richtext":
		s, ok := raw.(string)
		if !ok {
			s = fmt.Sprintf("%v", raw)
		}
		clean, _ := SanitizeHTML(s)
		return clean, nil
	case "number":
		switch v := raw.(type) {
		case float64:
			if math.IsNaN(v) || math.IsInf(v, 0) {
				return nil, errors.New("invalid number")
			}
			return v, nil
		case int:
			return float64(v), nil
		case int64:
			return float64(v), nil
		case string:
			trimmed := strings.TrimSpace(v)
			if trimmed == "" {
				return nil, nil
			}
			f, err := strconv.ParseFloat(trimmed, 64)
			if err != nil {
				return nil, fmt.Errorf("attribute %s expects a number", def.Code)
			}
			return f, nil
		default:
			return nil, fmt.Errorf("attribute %s expects a number", def.Code)
		}
	case "decimal":
		// Fixed-point canonical decimal string with scale
		var s string
		switch v := raw.(type) {
		case string:
			s = strings.TrimSpace(v)
		case float64:
			s = strconv.FormatFloat(v, 'f', def.Scale, 64)
		case int:
			s = strconv.Itoa(v)
		default:
			return nil, fmt.Errorf("attribute %s expects a decimal string", def.Code)
		}
		if s == "" {
			return nil, nil
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return nil, fmt.Errorf("attribute %s expects a valid decimal", def.Code)
		}
		scale := def.Scale
		if scale <= 0 {
			scale = 2
		}
		return strconv.FormatFloat(f, 'f', scale, 64), nil
	case "boolean":
		switch v := raw.(type) {
		case bool:
			return v, nil
		case string:
			lv := strings.ToLower(strings.TrimSpace(v))
			if lv == "true" || lv == "1" || lv == "yes" {
				return true, nil
			}
			if lv == "false" || lv == "0" || lv == "no" {
				return false, nil
			}
			return nil, fmt.Errorf("attribute %s expects boolean", def.Code)
		default:
			return nil, fmt.Errorf("attribute %s expects boolean", def.Code)
		}
	case "date":
		s, ok := raw.(string)
		if !ok {
			return nil, fmt.Errorf("attribute %s expects YYYY-MM-DD date", def.Code)
		}
		s = strings.TrimSpace(s)
		if s == "" {
			return nil, nil
		}
		if _, err := time.Parse("2006-01-02", s); err != nil {
			return nil, fmt.Errorf("attribute %s expects YYYY-MM-DD date", def.Code)
		}
		return s, nil
	case "enum":
		s := strings.TrimSpace(fmt.Sprintf("%v", raw))
		if s == "" {
			return nil, nil
		}
		if len(def.EnumOptions) > 0 {
			found := false
			for _, opt := range def.EnumOptions {
				if opt == s {
					found = true
					break
				}
			}
			if !found {
				return nil, fmt.Errorf("attribute %s value %q not in allowed options", def.Code, s)
			}
		}
		return s, nil
	default:
		return raw, nil
	}
}

func isLicenseActive(status, expiresAt string, now time.Time) bool {
	if status != "valid" {
		return false
	}
	if strings.TrimSpace(expiresAt) == "" {
		return true
	}
	if t, err := time.Parse(time.RFC3339, expiresAt); err == nil {
		return t.After(now)
	}
	if t, err := time.Parse("2006-01-02", expiresAt); err == nil {
		return t.Add(24 * time.Hour).After(now)
	}
	return true
}

func (s *Service) recordAudit(txOrDB interface {
	Exec(query string, args ...any) (sql.Result, error)
}, ws, dom, entityType, entityID, action string, user *model.User, beforeObj, afterObj any, reason, source, reqID string) {
	var bJSON, aJSON string
	if beforeObj != nil {
		if b, err := json.Marshal(beforeObj); err == nil {
			bJSON = string(b)
		}
	}
	if afterObj != nil {
		if a, err := json.Marshal(afterObj); err == nil {
			aJSON = string(a)
		}
	}
	var actorID int64
	var actorName string
	if user != nil {
		actorID = user.ID
		actorName = user.Nickname
	}
	if source == "" {
		source = "ui"
	}
	_, _ = txOrDB.Exec(
		`INSERT INTO audit_events(id, workspace_id, domain_id, entity_type, entity_id, action, actor_id, actor_name, before_json, after_json, reason, source, request_id, created_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		newID("aud"), ws, dom, entityType, entityID, action, actorID, actorName, bJSON, aJSON, reason, source, reqID, nowUTC(),
	)
}

func (s *Service) CheckIdempotency(key, scope, reqHash string) (found bool, status int, body string, err error) {
	if strings.TrimSpace(key) == "" {
		return false, 0, "", nil
	}
	var savedHash, savedBody string
	var savedStatus int
	qErr := s.db.QueryRow(
		`SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE key = ? AND scope = ?`,
		key, scope,
	).Scan(&savedHash, &savedStatus, &savedBody)
	if errors.Is(qErr, sql.ErrNoRows) {
		return false, 0, "", nil
	}
	if qErr != nil {
		return false, 0, "", qErr
	}
	if savedHash != reqHash {
		return true, 0, "", NewError(http.StatusConflict, "idempotency_conflict", "Idempotency-Key reused with different request payload")
	}
	return true, savedStatus, savedBody, nil
}

func (s *Service) SaveIdempotency(key, scope, reqHash string, status int, body string) {
	if strings.TrimSpace(key) == "" {
		return
	}
	_, _ = s.db.Exec(
		`INSERT OR IGNORE INTO idempotency_keys(key, scope, request_hash, response_status, response_body, created_at) VALUES(?,?,?,?,?,?)`,
		key, scope, reqHash, status, body, nowUTC(),
	)
}

func valueNonEmpty(v any) bool {
	if v == nil {
		return false
	}
	switch x := v.(type) {
	case string:
		return strings.TrimSpace(x) != ""
	case float64:
		return true
	case int, int64, bool:
		return true
	default:
		b, _ := json.Marshal(x)
		s := strings.TrimSpace(string(b))
		return s != "" && s != `""` && s != "null" && s != "[]" && s != "{}"
	}
}

func applyTransform(val string, rule string) string {
	switch rule {
	case "trim":
		return strings.TrimSpace(val)
	case "upper":
		return strings.ToUpper(val)
	case "lower":
		return strings.ToLower(val)
	case "prefix_zero_text":
		return val // preserved as string
	case "strip_html":
		_, plain := SanitizeHTML(val)
		return plain
	case "truncate_80":
		r := []rune(val)
		if len(r) > 80 {
			return string(r[:80])
		}
		return val
	case "decimal_2":
		if f, err := strconv.ParseFloat(strings.TrimSpace(val), 64); err == nil {
			return strconv.FormatFloat(f, 'f', 2, 64)
		}
		return val
	default:
		return val
	}
}
