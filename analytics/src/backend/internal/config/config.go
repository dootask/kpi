package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Config struct {
	Port         string
	DataDir      string
	DBPath       string
	StaticDir    string
	HostServer   string
	AppID        string
	AppSecret    string
	Version      string
	AdminUserIDs []int64
	SkipSeed     bool
	DevUserID    int64
}

func Load() *Config {
	port := envOr("PORT", "3000")
	dataDir := envOr("DATA_DIR", "./data")
	staticDir := envOr("STATIC_DIR", "./public")
	hostServer := envOr("DOOTASK_SERVER", "http://nginx")
	appID := envOr("DOOTASK_APP_ID", "analytics")
	appSecret := strings.TrimSpace(os.Getenv("APP_SECRET"))
	version := envOr("ANALYTICS_VERSION", "0.1.0")
	skipSeed := strings.EqualFold(strings.TrimSpace(os.Getenv("ANALYTICS_SKIP_SEED")), "true") ||
		strings.TrimSpace(os.Getenv("ANALYTICS_SKIP_SEED")) == "1"

	var devUID int64
	if raw := strings.TrimSpace(os.Getenv("ANALYTICS_DEV_USER_ID")); raw != "" {
		if id, err := strconv.ParseInt(raw, 10, 64); err == nil && id > 0 {
			devUID = id
		}
	}

	return &Config{
		Port:         port,
		DataDir:      dataDir,
		DBPath:       filepath.Join(dataDir, "analytics.db"),
		StaticDir:    staticDir,
		HostServer:   strings.TrimRight(hostServer, "/"),
		AppID:        appID,
		AppSecret:    appSecret,
		Version:      version,
		AdminUserIDs: parseIDList(os.Getenv("ANALYTICS_ADMIN_USER_IDS")),
		SkipSeed:     skipSeed,
		DevUserID:    devUID,
	}
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseIDList(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return make([]int64, 0)
	}
	raw = strings.TrimPrefix(raw, "[")
	raw = strings.TrimSuffix(raw, "]")
	out := make([]int64, 0)
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ' ' || r == ';' || r == '\t' || r == '\n'
	}) {
		part = strings.Trim(part, `"'`)
		if id, err := strconv.ParseInt(part, 10, 64); err == nil && id > 0 {
			out = append(out, id)
		}
	}
	return out
}
