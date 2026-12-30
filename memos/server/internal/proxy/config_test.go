package proxy

import (
	"slices"
	"testing"
)

func TestLoadConfigDefaultsAndCryptoParity(t *testing.T) {
	cfg := LoadConfigFromEnv(func(string) string { return "" })

	if cfg.Port != 7070 {
		t.Fatalf("expected default port 7070, got %d", cfg.Port)
	}
	if cfg.MemosUpstream != "http://memos:5230" {
		t.Fatalf("unexpected default memosUpstream: %q", cfg.MemosUpstream)
	}
	if cfg.DooTaskURL != "http://nginx" {
		t.Fatalf("unexpected default dootaskUrl: %q", cfg.DooTaskURL)
	}
	if len(cfg.AdminUserIDs) != 0 {
		t.Fatalf("expected empty adminUserIds, got %v", cfg.AdminUserIDs)
	}
	if cfg.SSOEntryPath != "/dootask-sso" {
		t.Fatalf("unexpected ssoEntryPath: %q", cfg.SSOEntryPath)
	}
	if cfg.PublicBase != "/apps/memos" {
		t.Fatalf("unexpected publicBase: %q", cfg.PublicBase)
	}
	if cfg.UsernamePrefix != "dootask-" {
		t.Fatalf("unexpected usernamePrefix: %q", cfg.UsernamePrefix)
	}
	if cfg.RefreshTTL != 2592000 {
		t.Fatalf("unexpected refreshTTL: %d", cfg.RefreshTTL)
	}
	if cfg.RequestTimeout != 30000 {
		t.Fatalf("unexpected requestTimeout: %d", cfg.RequestTimeout)
	}

	// Exact Node.js SHA-256 fallback vector when MEMOS_UPSTREAM and DOOTASK_URL are unset.
	const expectedEmptyFallback = "8107479d093da76963dfd1c9fa5d0d9c2b3fe03214ad5f9ec5a62784dbc5976c"
	if cfg.InternalSecret != expectedEmptyFallback {
		t.Fatalf("empty fallback secret mismatch:\ngot:  %s\nwant: %s", cfg.InternalSecret, expectedEmptyFallback)
	}
}

func TestLoadConfigCustomAndFallbackParity(t *testing.T) {
	env := map[string]string{
		"PROXY_PORT":            "8080",
		"MEMOS_UPSTREAM":        "http://memos-server:5230",
		"DOOTASK_URL":           "http://nginx",
		"MEMOS_ADMIN_USER_IDS":  "1, 2,  0, -5, abc, 42",
		"INTERNAL_SECRET":       "short", // < 8 chars -> triggers SHA-256 fallback
		"SSO_ENTRY_PATH":        "/custom-sso",
		"PUBLIC_BASE":           "/apps/memos///",
		"MEMOS_USERNAME_PREFIX": "dt_",
		"REFRESH_TTL":           "3600",
		"REQUEST_TIMEOUT":       "15000",
	}
	cfg := LoadConfigFromEnv(func(k string) string { return env[k] })

	if cfg.Port != 8080 {
		t.Fatalf("got port %d", cfg.Port)
	}
	if !slices.Equal(cfg.AdminUserIDs, []int{1, 2, 42}) {
		t.Fatalf("unexpected adminUserIds: %v", cfg.AdminUserIDs)
	}
	if cfg.PublicBase != "/apps/memos" {
		t.Fatalf("trailing slashes not trimmed: %q", cfg.PublicBase)
	}
	if cfg.SSOEntryPath != "/custom-sso" || cfg.UsernamePrefix != "dt_" || cfg.RefreshTTL != 3600 || cfg.RequestTimeout != 15000 {
		t.Fatalf("custom env values not loaded: %+v", cfg)
	}

	// Exact Node.js crypto parity vectors.
	const expectedFallback = "b9e2533b15e0b391c0b64076af38505deb6a1c46f762b240a54f33cc401f1fef"
	if cfg.InternalSecret != expectedFallback {
		t.Fatalf("fallback secret mismatch:\ngot:  %s\nwant: %s", cfg.InternalSecret, expectedFallback)
	}
	const expectedPW42 = "f4be429d6ef2e4d65ade69580085ab56"
	if got := DerivePassword(42, cfg.InternalSecret); got != expectedPW42 {
		t.Fatalf("DerivePassword(42) mismatch: got %s, want %s", got, expectedPW42)
	}
	const expectedSvc = "5dea8b4e6fbf3ba9b8f5c960ae9650ce"
	if got := DerivePasswordKey("service-admin", "my-super-secret-key"); got != expectedSvc {
		t.Fatalf("DerivePasswordKey(service-admin) mismatch: got %s, want %s", got, expectedSvc)
	}
}

func TestLoadConfigExplicitSecretAndTrailingSlashes(t *testing.T) {
	env := map[string]string{
		"MEMOS_UPSTREAM":  "http://memos:5230///",
		"DOOTASK_URL":     "http://nginx/",
		"INTERNAL_SECRET": "12345678",
		"PROXY_PORT":      "not-a-number",
	}
	cfg := LoadConfigFromEnv(func(k string) string { return env[k] })
	if cfg.InternalSecret != "12345678" {
		t.Fatalf("expected explicit secret, got %q", cfg.InternalSecret)
	}
	if cfg.MemosUpstream != "http://memos:5230" || cfg.DooTaskURL != "http://nginx" {
		t.Fatalf("trailing slashes not stripped: upstream=%q dootask=%q", cfg.MemosUpstream, cfg.DooTaskURL)
	}
	if cfg.Port != 7070 {
		t.Fatalf("invalid port should fallback to 7070, got %d", cfg.Port)
	}
}
