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
	Version       string
	MaxUploadMB   int64
	AdminUserIDs  []int64
}

func Load() *Config {
	port := envOrDefault("PORT", "3000")
	dataDir := envOrDefault("DATA_DIR", "./data")
	dbPath := envOrDefault("DB_PATH", filepath.Join(dataDir, "pdf-tools.db"))
	staticDir := envOrDefault("STATIC_DIR", "./public")
	server := strings.TrimRight(envOrDefault("DOOTASK_SERVER", "http://nginx"), "/")
	version := envOrDefault("PDF_TOOLS_VERSION", "0.1.0")

	maxUploadMB := int64(50)
	if raw := strings.TrimSpace(os.Getenv("PDF_TOOLS_MAX_UPLOAD_MB")); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 64); err == nil && n >= 5 && n <= 200 {
			maxUploadMB = n
		}
	}

	return &Config{
		Port:          port,
		DataDir:       dataDir,
		DBPath:        dbPath,
		StaticDir:     staticDir,
		DooTaskServer: server,
		Version:       version,
		MaxUploadMB:   maxUploadMB,
		AdminUserIDs:  parseIntList(os.Getenv("PDF_TOOLS_ADMIN_USER_IDS")),
	}
}

func (c *Config) MaxUploadBytes() int64 {
	return c.MaxUploadMB * 1024 * 1024
}

func envOrDefault(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseIntList(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	// Strip JSON array brackets if provided as "[1,2]"
	raw = strings.TrimPrefix(raw, "[")
	raw = strings.TrimSuffix(raw, "]")
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n'
	})
	seen := make(map[int64]bool)
	var out []int64
	for _, p := range parts {
		p = strings.Trim(strings.TrimSpace(p), `"'`)
		if p == "" {
			continue
		}
		if id, err := strconv.ParseInt(p, 10, 64); err == nil && id > 0 && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}
