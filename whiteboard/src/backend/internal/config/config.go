package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Config struct {
	Port          string
	DataDir       string
	DBPath        string
	StaticDir     string
	DooTaskServer string
	AdminUserIDs  []int64
	SkipSeed      bool
	Version       string
	AppID         string
	AppSecret     string
}

func Load() *Config {
	dataDir := envOr("DATA_DIR", "/app/data")
	dbPath := envOr("WHITEBOARD_DB_PATH", filepath.Join(dataDir, "whiteboard.db"))
	return &Config{
		Port:          envOr("PORT", "3000"),
		DataDir:       dataDir,
		DBPath:        dbPath,
		StaticDir:     envOr("STATIC_DIR", "/app/public"),
		DooTaskServer: strings.TrimRight(envOr("DOOTASK_SERVER", "http://nginx"), "/"),
		AdminUserIDs:  parseInt64List(os.Getenv("WHITEBOARD_ADMIN_USER_IDS")),
		SkipSeed:      parseBool(os.Getenv("WHITEBOARD_SKIP_SEED")),
		Version:       envOr("WHITEBOARD_VERSION", "0.1.0"),
		AppID:         envOr("DOOTASK_APP_ID", "whiteboard"),
		AppSecret:     strings.TrimSpace(os.Getenv("APP_SECRET")),
	}
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseBool(raw string) bool {
	v := strings.ToLower(strings.TrimSpace(raw))
	return v == "true" || v == "1" || v == "yes"
}

func parseInt64List(raw string) []int64 {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\n' || r == '\t'
	})
	seen := make(map[int64]bool, len(parts))
	out := make([]int64, 0, len(parts))
	for _, p := range parts {
		id, err := strconv.ParseInt(strings.TrimSpace(p), 10, 64)
		if err != nil || id <= 0 || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	return out
}
