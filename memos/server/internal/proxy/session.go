package proxy

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
)

// DerivePasswordKey returns the deterministic Memos password for an arbitrary key
// (a DooTask user id or "service-admin"). Derived via HMAC-SHA256 so the proxy can
// always sign in without storing passwords.
func DerivePasswordKey(key, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte("memos-pw:" + key))
	return hex.EncodeToString(mac.Sum(nil))[:32]
}

// DerivePassword returns the deterministic Memos password for a DooTask user ID.
func DerivePassword(dootaskUserID int, secret string) string {
	return DerivePasswordKey(strconv.Itoa(dootaskUserID), secret)
}
