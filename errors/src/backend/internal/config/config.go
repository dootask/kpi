package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Config struct {
	Port           string
	DataDir        string
	DBPath         string
	StaticDir      string
	HostServer     string
	AdminUserIDs   []int64
	SkipSeed       bool
	AppVersion     string
	AppID          string
	AppSecret      string
	DevUserID      int64
	MaxEventBytes  int
}

func Load() *Config {
	dataDir := getEnv("DATA_DIR", "./data")
	dbPath := getEnv("ERRORS_DB_PATH", filepath.Join(dataDir, "errors.db"))
	staticDir := getEnv("STATIC_DIR", "../frontend/dist")
	port := getEnv("PORT", "3000")
	hostServer := strings.TrimRight(getEnv("DOOTASK_SERVER", "http://nginx"), "/")

	adminIDs := parseInt64List(os.Getenv("ERRORS_ADMIN_USER_IDS"))
	skipSeed := strings.EqualFold(strings.TrimSpace(os.Getenv("ERRORS_SKIP_SEED")), "true")
	devUserID, _ := strconv.ParseInt(strings.TrimSpace(os.Getenv("ERRORS_DEV_USER_ID")), 10, 64)
	maxBytes, err := strconv.Atoi(strings.TrimSpace(os.Getenv("ERRORS_MAX_EVENT_BYTES")))
	if err != nil || maxBytes <= 0 {
		maxBytes = 64 * 1024 // 64KB default
	}

	return &Config{
		Port:          port,
		DataDir:       dataDir,
		DBPath:        dbPath,
		StaticDir:     staticDir,
		HostServer:    hostServer,
		AdminUserIDs:  adminIDs,
		SkipSeed:      skipSeed,
		AppVersion:    getEnv("ERRORS_VERSION", "0.1.0"),
		AppID:         getEnv("DOOTASK_APP_ID", "errors"),
		AppSecret:     strings.TrimSpace(os.Getenv("APP_SECRET")),
		DevUserID:     devUserID,
		MaxEventBytes: maxBytes,
	}
}

func getEnv(key, fallback string) string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	return v
}

func parseInt64List(raw string) []int64 {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	out := make([]int64, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if v, err := strconv.ParseInt(p, 10, 64); err == nil && v > 0 {
			out = append(out, v)
		}
	}
	return out
}
