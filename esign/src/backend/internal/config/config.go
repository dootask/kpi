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
	StaticDir     string
	DBPath        string
	StorageDir    string
	DooTaskServer string
	AppID         string
	AppSecret     string
	OrgName       string
	Version       string
	MaxUploadMB   int64
	KeyEnabled    bool
	AdminUserIDs  []int64
}

func Load() *Config {
	dataDir := envOr("DATA_DIR", "./data")
	maxMB := int64(20)
	if raw := strings.TrimSpace(os.Getenv("ESIGN_MAX_UPLOAD_MB")); raw != "" {
		if v, err := strconv.ParseInt(raw, 10, 64); err == nil && v >= 1 && v <= 100 {
			maxMB = v
		}
	}

	keyEnabled := true
	if raw := strings.ToLower(strings.TrimSpace(os.Getenv("ESIGN_KEY_ENABLED"))); raw == "false" || raw == "0" || raw == "no" {
		keyEnabled = false
	}

	return &Config{
		Port:          envOr("PORT", "3000"),
		DataDir:       dataDir,
		StaticDir:     envOr("STATIC_DIR", "../frontend/dist"),
		DBPath:        filepath.Join(dataDir, "esign.db"),
		StorageDir:    filepath.Join(dataDir, "storage"),
		DooTaskServer: strings.TrimRight(envOr("DOOTASK_SERVER", "http://nginx"), "/"),
		AppID:         envOr("DOOTASK_APP_ID", "esign"),
		AppSecret:     strings.TrimSpace(os.Getenv("APP_SECRET")),
		OrgName:       envOr("ESIGN_ORG_NAME", "Workspace Organization"),
		Version:       envOr("ESIGN_VERSION", "0.1.0"),
		MaxUploadMB:   maxMB,
		KeyEnabled:    keyEnabled,
		AdminUserIDs:  parseUserIDs(os.Getenv("ESIGN_ADMIN_USER_IDS")),
	}
}

func (c *Config) MaxUploadBytes() int64 {
	return c.MaxUploadMB * 1024 * 1024
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseUserIDs(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n'
	})
	seen := make(map[int64]struct{}, len(parts))
	out := make([]int64, 0, len(parts))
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
