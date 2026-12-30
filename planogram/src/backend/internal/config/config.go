package config

import (
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port             string
	DataDir          string
	StaticDir        string
	HostServer       string
	AdminUserIDs     []int64
	MaxUploadMB      int64
	WorkspaceQuotaMB int64
	SkipSeed         bool
	Version          string
	AppID            string
}

func Load() *Config {
	port := envOr("PORT", "3000")
	dataDir := envOr("DATA_DIR", "./data")
	staticDir := envOr("STATIC_DIR", "../frontend/dist")
	hostServer := envOr("DOOTASK_SERVER", "http://nginx")
	maxUploadMB := envInt64("PLANOGRAM_MAX_UPLOAD_MB", 20)
	if maxUploadMB <= 0 || maxUploadMB > 100 {
		maxUploadMB = 20
	}
	quotaMB := envInt64("PLANOGRAM_WORKSPACE_QUOTA_MB", 2048)
	if quotaMB <= 0 {
		quotaMB = 2048
	}
	skipSeed := strings.EqualFold(strings.TrimSpace(os.Getenv("PLANOGRAM_SKIP_SEED")), "true")
	version := envOr("PLANOGRAM_VERSION", "0.1.0")
	appID := envOr("DOOTASK_APP_ID", "planogram")

	return &Config{
		Port:             port,
		DataDir:          dataDir,
		StaticDir:        staticDir,
		HostServer:       hostServer,
		AdminUserIDs:     parseIDList(os.Getenv("PLANOGRAM_ADMIN_USER_IDS")),
		MaxUploadMB:      maxUploadMB,
		WorkspaceQuotaMB: quotaMB,
		SkipSeed:         skipSeed,
		Version:          version,
		AppID:            appID,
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
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil {
		return fallback
	}
	return n
}

func parseIDList(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\n' || r == '\t'
	})
	out := make([]int64, 0, len(parts))
	seen := make(map[int64]struct{}, len(parts))
	for _, p := range parts {
		id, err := strconv.ParseInt(strings.TrimSpace(p), 10, 64)
		if err != nil || id <= 0 {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	return out
}
