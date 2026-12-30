package proxy

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"strconv"
	"strings"
	"unicode"
)

// Config holds runtime configuration for the Memos auth proxy.
type Config struct {
	// Port the proxy listens on (exposed via PROXY_PORT).
	Port int
	// Internal Memos upstream, e.g. http://memos:5230.
	MemosUpstream string
	// DooTask main API base, reachable as http://nginx on the shared network.
	DooTaskURL string
	// DooTask user ids that should become Memos admins.
	AdminUserIDs []int
	// Secret used to derive deterministic Memos passwords.
	InternalSecret string
	// Endpoint the entry page posts the DooTask app token to (returns a one-time ticket).
	SSOEntryPath string
	// Public sub-path the plugin is served under (for redirects/cookies), e.g. /apps/memos.
	PublicBase string
	// Prefix for generated Memos usernames: `${prefix}${dootaskUserId}`.
	UsernamePrefix string
	// Lifetime (seconds) of the memos_refresh cookie, i.e. how long a sign-in lasts.
	RefreshTTL int
	// Upstream HTTP request timeout in milliseconds.
	RequestTimeout int
}

// ParseAdminIDs parses comma- or whitespace-separated positive integer user IDs.
func ParseAdminIDs(raw string) []int {
	if raw == "" {
		return nil
	}
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || unicode.IsSpace(r)
	})
	var ids []int
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		n, err := strconv.Atoi(p)
		if err == nil && n > 0 {
			ids = append(ids, n)
		}
	}
	return ids
}

func envOrDefault(getenv func(string) string, key, def string) string {
	if v := getenv(key); v != "" {
		return v
	}
	return def
}

func envIntOrDefault(getenv func(string) string, key string, def int) int {
	raw := getenv(key)
	if raw == "" {
		return def
	}
	n, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil {
		return def
	}
	return n
}

// LoadConfig loads configuration from the process environment.
func LoadConfig() Config {
	return LoadConfigFromEnv(os.Getenv)
}

// LoadConfigFromEnv loads configuration using the supplied lookup function.
func LoadConfigFromEnv(getenv func(string) string) Config {
	rawUpstream := getenv("MEMOS_UPSTREAM")
	rawDooTask := getenv("DOOTASK_URL")

	internalSecret := getenv("INTERNAL_SECRET")
	if len(internalSecret) < 8 {
		// Fall back to a stable per-deployment secret so restarts keep the same
		// derived passwords even if the operator forgot to set one.
		sum := sha256.Sum256([]byte("memos-fallback:" + rawUpstream + ":" + rawDooTask))
		internalSecret = hex.EncodeToString(sum[:])
	}

	return Config{
		Port:           envIntOrDefault(getenv, "PROXY_PORT", 7070),
		MemosUpstream:  strings.TrimRight(envOrDefault(getenv, "MEMOS_UPSTREAM", "http://memos:5230"), "/"),
		DooTaskURL:     strings.TrimRight(envOrDefault(getenv, "DOOTASK_URL", "http://nginx"), "/"),
		AdminUserIDs:   ParseAdminIDs(getenv("MEMOS_ADMIN_USER_IDS")),
		InternalSecret: internalSecret,
		SSOEntryPath:   envOrDefault(getenv, "SSO_ENTRY_PATH", "/dootask-sso"),
		PublicBase:     strings.TrimRight(envOrDefault(getenv, "PUBLIC_BASE", "/apps/memos"), "/"),
		UsernamePrefix: envOrDefault(getenv, "MEMOS_USERNAME_PREFIX", "dootask-"),
		RefreshTTL:     envIntOrDefault(getenv, "REFRESH_TTL", 2592000),
		RequestTimeout: envIntOrDefault(getenv, "REQUEST_TIMEOUT", 30000),
	}
}
