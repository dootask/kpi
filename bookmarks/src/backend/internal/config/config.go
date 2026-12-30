package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Config struct {
	Port                       int
	DataDir                    string
	DBPath                     string
	StaticDir                  string
	HostServer                 string
	AdminUserIDs               []int64
	HealthCheckIntervalMinutes int
	SkipSeed                   bool
	Version                    string
}

func Load() *Config {
	port := parseIntEnv("PORT", 3000)
	dataDir := strings.TrimSpace(os.Getenv("DATA_DIR"))
	if dataDir == "" {
		dataDir = "./data"
	}
	dbPath := strings.TrimSpace(os.Getenv("BOOKMARKS_DB_PATH"))
	if dbPath == "" {
		dbPath = filepath.Join(dataDir, "bookmarks.db")
	}
	staticDir := strings.TrimSpace(os.Getenv("STATIC_DIR"))
	if staticDir == "" {
		staticDir = "./public"
	}
	hostServer := strings.TrimRight(strings.TrimSpace(os.Getenv("DOOTASK_SERVER")), "/")
	if hostServer == "" {
		hostServer = "http://nginx"
	}
	interval := parseIntEnv("BOOKMARKS_HEALTH_CHECK_INTERVAL_MINUTES", 360)
	if interval < 0 {
		interval = 0
	} else if interval > 0 && interval < 15 {
		interval = 15
	}
	version := strings.TrimSpace(os.Getenv("BOOKMARKS_VERSION"))
	if version == "" {
		version = strings.TrimSpace(os.Getenv("DOOTASK_APP_VERSION"))
	}
	if version == "" {
		version = "0.1.0"
	}

	return &Config{
		Port:                       port,
		DataDir:                    dataDir,
		DBPath:                     dbPath,
		StaticDir:                  staticDir,
		HostServer:                 hostServer,
		AdminUserIDs:               parseIDList(os.Getenv("BOOKMARKS_ADMIN_USER_IDS")),
		HealthCheckIntervalMinutes: interval,
		SkipSeed:                   parseBoolEnv("BOOKMARKS_SKIP_SEED", false),
		Version:                    version,
	}
}

func parseIntEnv(key string, fallback int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	return v
}

func parseBoolEnv(key string, fallback bool) bool {
	raw := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	switch raw {
	case "true", "1", "yes", "on":
		return true
	case "false", "0", "no", "off":
		return false
	default:
		return fallback
	}
}

func parseIDList(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	var ids []int64
	seen := make(map[int64]bool)
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\n' || r == '\t'
	}) {
		id, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64)
		if err != nil || id <= 0 || seen[id] {
			continue
		}
		seen[id] = true
		ids = append(ids, id)
	}
	return ids
}
