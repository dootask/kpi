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
	MaxUploadBytes  int64
	WorkspaceQuota  int64
	MaxPixels       int64
	MaxDimension    int
	SkipSeed        bool
	AllowDevAuth    bool
}

func Load() *Config {
	maxUploadMB := envInt64("BRAND_MAX_UPLOAD_MB", 20)
	if maxUploadMB <= 0 {
		maxUploadMB = 20
	}
	maxPixels := envInt64("BRAND_MAX_PIXELS", 25_000_000)
	if maxPixels < 1_000_000 {
		maxPixels = 25_000_000
	}
	quotaMB := envInt64("BRAND_WORKSPACE_QUOTA_MB", 2048)
	if quotaMB <= 0 {
		quotaMB = 2048
	}
	return &Config{
		Port:           envOr("PORT", "3000"),
		DataDir:        envOr("DATA_DIR", "./data"),
		StaticDir:      envOr("STATIC_DIR", "./public"),
		HostServer:     envOr("DOOTASK_SERVER", "http://nginx"),
		AppID:          envOr("DOOTASK_APP_ID", "brand"),
		AppSecret:      strings.TrimSpace(os.Getenv("APP_SECRET")),
		Version:        envOr("BRAND_VERSION", "0.1.0"),
		AdminUserIDs:   parseInt64List(os.Getenv("BRAND_ADMIN_USER_IDS")),
		MaxUploadBytes: maxUploadMB * 1024 * 1024,
		WorkspaceQuota: quotaMB * 1024 * 1024,
		MaxPixels:      maxPixels,
		MaxDimension:   10000,
		SkipSeed:       strings.EqualFold(strings.TrimSpace(os.Getenv("BRAND_SKIP_SEED")), "true"),
		AllowDevAuth:   strings.EqualFold(strings.TrimSpace(os.Getenv("BRAND_DEV_AUTH")), "true"),
	}
}

func envOr(key, fallback string) string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	return v
}

func envInt64(key string, fallback int64) int64 {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return fallback
	}
	return v
}

func parseInt64List(raw string) []int64 {
	var out []int64
	for _, part := range strings.Split(raw, ",") {
		p := strings.TrimSpace(part)
		if p == "" {
			continue
		}
		if id, err := strconv.ParseInt(p, 10, 64); err == nil && id > 0 {
			out = append(out, id)
		}
	}
	return out
}
