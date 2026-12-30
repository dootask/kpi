package config

import (
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port            string
	DataDir         string
	StaticDir       string
	HostServer      string
	AppID           string
	AppSecret       string
	Version         string
	AdminUserIDs    []int64
	DefaultLocale   string
	MaxUploadBytes  int64
	WorkspaceQuota  int64
	SkipSeed        bool
}

func Load() *Config {
	maxMB := parseIntOr(os.Getenv("CATALOG_MAX_UPLOAD_MB"), 20)
	if maxMB < 1 {
		maxMB = 1
	}
	if maxMB > 100 {
		maxMB = 100
	}
	cfg := &Config{
		Port:           envOr("PORT", "3000"),
		DataDir:        envOr("DATA_DIR", "./data"),
		StaticDir:      envOr("STATIC_DIR", "../frontend/dist"),
		HostServer:     envOr("DOOTASK_SERVER", "http://nginx"),
		AppID:          envOr("DOOTASK_APP_ID", "catalog"),
		AppSecret:      strings.TrimSpace(os.Getenv("APP_SECRET")),
		Version:        envOr("CATALOG_VERSION", "0.1.0"),
		AdminUserIDs:   parseInt64List(os.Getenv("CATALOG_ADMIN_USER_IDS")),
		DefaultLocale:  envOr("CATALOG_DEFAULT_LOCALE", "zh-CN"),
		MaxUploadBytes: int64(maxMB) * 1024 * 1024,
		WorkspaceQuota: 2 * 1024 * 1024 * 1024, // 2 GB
		SkipSeed:       strings.EqualFold(strings.TrimSpace(os.Getenv("CATALOG_SKIP_SEED")), "true"),
	}
	return cfg
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseIntOr(raw string, fallback int) int {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return fallback
	}
	n, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	return n
}

func parseInt64List(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	raw = strings.Trim(raw, "[]")
	var out []int64
	seen := make(map[int64]struct{})
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n'
	}) {
		p := strings.Trim(strings.TrimSpace(part), `"'`)
		if p == "" {
			continue
		}
		if id, err := strconv.ParseInt(p, 10, 64); err == nil && id > 0 {
			if _, ok := seen[id]; !ok {
				seen[id] = struct{}{}
				out = append(out, id)
			}
		}
	}
	return out
}
