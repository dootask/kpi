package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Config struct {
	Port              string
	DataDir           string
	DBPath            string
	AttachmentsDir    string
	StaticDir         string
	HostServer        string
	AppID             string
	AppSecret         string
	Version           string
	Timezone          string
	SkipSeed          bool
	AdminUserIDs      []int64
	QualityUserIDs    []int64
	EngineerUserIDs   []int64
	OperatorUserIDs   []int64
	MaxAttachmentSize int64
}

func Load() *Config {
	dataDir := getEnv("DATA_DIR", "./data")
	dbPath := getEnv("DB_PATH", filepath.Join(dataDir, "trace.db"))
	attDir := getEnv("ATTACHMENTS_DIR", filepath.Join(dataDir, "attachments"))
	return &Config{
		Port:              getEnv("PORT", "3000"),
		DataDir:           dataDir,
		DBPath:            dbPath,
		AttachmentsDir:    attDir,
		StaticDir:         getEnv("STATIC_DIR", "../frontend/dist"),
		HostServer:        getEnv("DOOTASK_SERVER", "http://nginx"),
		AppID:             getEnv("DOOTASK_APP_ID", "trace"),
		AppSecret:         strings.TrimSpace(os.Getenv("APP_SECRET")),
		Version:           getEnv("TRACE_VERSION", "0.1.0"),
		Timezone:          getEnv("TZ", "Asia/Shanghai"),
		SkipSeed:          parseBool(os.Getenv("TRACE_SKIP_SEED")),
		AdminUserIDs:      parseIntList(os.Getenv("TRACE_ADMIN_USER_IDS")),
		QualityUserIDs:    parseIntList(os.Getenv("TRACE_QUALITY_USER_IDS")),
		EngineerUserIDs:   parseIntList(os.Getenv("TRACE_ENGINEER_USER_IDS")),
		OperatorUserIDs:   parseIntList(os.Getenv("TRACE_OPERATOR_USER_IDS")),
		MaxAttachmentSize: 20 << 20, // 20 MB per PRD §0
	}
}

func getEnv(key, fallback string) string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	return v
}

func parseBool(v string) bool {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "1", "true", "yes", "on":
		return true
	default:
		return false
	}
}

func parseIntList(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	raw = strings.TrimPrefix(raw, "[")
	raw = strings.TrimSuffix(raw, "]")
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n'
	})
	var out []int64
	seen := make(map[int64]bool)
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
