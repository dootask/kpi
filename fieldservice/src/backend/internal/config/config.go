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
	DBPath          string
	AttachmentsDir  string
	ReportsDir      string
	StaticDir       string
	DooTaskServer   string
	AppID           string
	AppSecret       string
	OrgName         string
	DefaultTimezone string
	MaxUploadMB     int64
	AdminUserIDs    []int64
	Version         string
}

func Load() *Config {
	dataDir := getEnv("DATA_DIR", "./data")
	maxMB := int64(10)
	if v := strings.TrimSpace(os.Getenv("FS_MAX_UPLOAD_MB")); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil && n > 0 && n <= 100 {
			maxMB = n
		}
	}
	tz := getEnv("FS_DEFAULT_TIMEZONE", "Asia/Shanghai")
	return &Config{
		Port:            getEnv("PORT", "3000"),
		DataDir:         dataDir,
		DBPath:          filepath.Join(dataDir, "fieldservice.db"),
		AttachmentsDir:  filepath.Join(dataDir, "attachments"),
		ReportsDir:      filepath.Join(dataDir, "reports"),
		StaticDir:       getEnv("STATIC_DIR", "../frontend/dist"),
		DooTaskServer:   getEnv("DOOTASK_SERVER", "http://nginx"),
		AppID:           getEnv("DOOTASK_APP_ID", "fieldservice"),
		AppSecret:       os.Getenv("APP_SECRET"),
		OrgName:         getEnv("FS_ORG_NAME", "Field Service Operations"),
		DefaultTimezone: tz,
		MaxUploadMB:     maxMB,
		AdminUserIDs:    parseInt64List(os.Getenv("FS_ADMIN_USER_IDS")),
		Version:         getEnv("FS_VERSION", "0.1.0"),
	}
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseInt64List(raw string) []int64 {
	var out []int64
	for _, part := range strings.Split(raw, ",") {
		p := strings.TrimSpace(part)
		if p == "" {
			continue
		}
		if n, err := strconv.ParseInt(p, 10, 64); err == nil && n > 0 {
			out = append(out, n)
		}
	}
	return out
}
