package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Config struct {
	Port            string
	DataDir         string
	FilesDir        string
	TempDir         string
	DBPath          string
	StaticDir       string
	HostServer      string
	AppID           string
	AppSecret       string
	Version         string
	AdminUserIDs    []int64
	MaxFileBytes    int64
	QuotaBytes      int64
	SkipSeed        bool
	AllowedOrigins  []string
}

func Load() *Config {
	port := envOr("PORT", "3000")
	dataDir := envOr("DATA_DIR", "./data")
	staticDir := envOr("STATIC_DIR", "../frontend/dist")
	hostServer := strings.TrimRight(envOr("DOOTASK_SERVER", "http://nginx"), "/")
	appID := envOr("DOOTASK_APP_ID", "paperless")
	appSecret := os.Getenv("APP_SECRET")
	version := envOr("PAPERLESS_VERSION", "0.1.0")

	maxFileMB := parseInt64(os.Getenv("PAPERLESS_MAX_FILE_MB"), 20)
	if maxFileMB < 1 {
		maxFileMB = 20
	}
	quotaMB := parseInt64(os.Getenv("PAPERLESS_QUOTA_MB"), 2048)
	if quotaMB < 10 {
		quotaMB = 2048
	}

	skipSeed := strings.EqualFold(strings.TrimSpace(os.Getenv("PAPERLESS_SKIP_SEED")), "true")
	adminIDs := parseUserIDs(os.Getenv("PAPERLESS_ADMIN_USER_IDS"))

	var allowedOrigins []string
	if raw := strings.TrimSpace(os.Getenv("PAPERLESS_EMBED_ORIGINS")); raw != "" {
		for _, p := range strings.Split(raw, ",") {
			if s := strings.TrimSpace(p); s != "" {
				allowedOrigins = append(allowedOrigins, s)
			}
		}
	}

	return &Config{
		Port:           port,
		DataDir:        dataDir,
		FilesDir:       filepath.Join(dataDir, "files"),
		TempDir:        filepath.Join(dataDir, "tmp"),
		DBPath:         filepath.Join(dataDir, "paperless.db"),
		StaticDir:      staticDir,
		HostServer:     hostServer,
		AppID:          appID,
		AppSecret:      appSecret,
		Version:        version,
		AdminUserIDs:   adminIDs,
		MaxFileBytes:   maxFileMB * 1024 * 1024,
		QuotaBytes:     quotaMB * 1024 * 1024,
		SkipSeed:       skipSeed,
		AllowedOrigins: allowedOrigins,
	}
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseInt64(raw string, fallback int64) int64 {
	v, err := strconv.ParseInt(strings.TrimSpace(raw), 10, 64)
	if err != nil {
		return fallback
	}
	return v
}

func parseUserIDs(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	raw = strings.Trim(raw, "[]")
	var out []int64
	seen := make(map[int64]bool)
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n'
	}) {
		p := strings.Trim(strings.TrimSpace(part), `"'`)
		if id, err := strconv.ParseInt(p, 10, 64); err == nil && id > 0 && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}
