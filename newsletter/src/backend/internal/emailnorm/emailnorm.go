package emailnorm

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
)

var ErrInvalidEmail = errors.New("invalid email address")

// Normalize preserves the local-part verbatim (case, dots, plus aliases)
// and lowercases ONLY the domain part per RFC 5321 & PRD §2.
// Normalization policy is frozen and must never strip dots or '+tag'.
func Normalize(raw string) (original string, key string, err error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || len(trimmed) > 254 {
		return "", "", ErrInvalidEmail
	}
	if strings.ContainsAny(trimmed, " \t\r\n<>") {
		return "", "", ErrInvalidEmail
	}
	at := strings.LastIndex(trimmed, "@")
	if at <= 0 || at >= len(trimmed)-1 {
		return "", "", ErrInvalidEmail
	}
	local := trimmed[:at]
	domain := trimmed[at+1:]
	if len(local) > 64 || len(domain) > 253 {
		return "", "", ErrInvalidEmail
	}
	if strings.Contains(local, "@") || strings.HasPrefix(domain, ".") || strings.HasSuffix(domain, ".") || strings.Contains(domain, "..") {
		return "", "", ErrInvalidEmail
	}
	if !strings.Contains(domain, ".") {
		return "", "", ErrInvalidEmail
	}
	domainLower := strings.ToLower(domain)
	return trimmed, local + "@" + domainLower, nil
}

// Digest returns the SHA-256 hex digest of the normalized email key.
func Digest(emailKey string) string {
	sum := sha256.Sum256([]byte(emailKey))
	return hex.EncodeToString(sum[:])
}

// Mask returns a privacy-masked representation of an email address.
func Mask(email string) string {
	at := strings.LastIndex(email, "@")
	if at <= 0 {
		return "***"
	}
	local := email[:at]
	domain := email[at+1:]
	runes := []rune(local)
	if len(runes) <= 2 {
		return string(runes[:1]) + "***@" + domain
	}
	return string(runes[:2]) + "***@" + domain
}
