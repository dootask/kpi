package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port            string
	Env             string
	BaseURL         string
	DBPath          string
	SkipSeed        bool
	BackupDir       string
	UploadDir       string
	StaticDir       string
	AdminUserIDs    []int64
	ApproverUserIDs []int64

	Version      string
	ReleasedAt   string
	Edition      string
	Plan         string
	ChangelogURL string
	MaxUsers     *int
	ExpiresAt    *string

	CronSecret   string
	CronSchedule string
	CronDisabled bool

	DooTaskServerURL    string
	DooTaskTodoBaseURL  string
	DooTaskTodoToken    string
	DooTaskTodoLinkBase string
}

func resolvePath(value, fallback string) string {
	v := strings.TrimSpace(value)
	if v == "" {
		return fallback
	}
	if filepath.IsAbs(v) {
		return filepath.Clean(v)
	}
	cwd, err := os.Getwd()
	if err != nil {
		return filepath.Clean(v)
	}
	return filepath.Join(cwd, v)
}

func parseInt64CSV(raw string) []int64 {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	var ids []int64
	for _, p := range parts {
		s := strings.TrimSpace(p)
		if s == "" {
			continue
		}
		if v, err := strconv.ParseInt(s, 10, 64); err == nil {
			ids = append(ids, v)
		} else if f, err := strconv.ParseFloat(s, 64); err == nil && float64(int64(f)) == f {
			ids = append(ids, int64(f))
		}
	}
	return ids
}

func parseOptionalInt(raw string) *int {
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil
	}
	v, err := strconv.Atoi(s)
	if err != nil {
		return nil
	}
	return &v
}

func envOrDefault(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok {
		return v
	}
	return fallback
}

func envNonEmptyOrDefault(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func Load() *Config {
	cwd, _ := os.Getwd()
	defaultDB := filepath.Join(cwd, "data", "asset-hub.db")
	dbPath := resolvePath(os.Getenv("ASSET_HUB_DB_PATH"), defaultDB)
	dataDir := filepath.Dir(dbPath)
	backupDir := resolvePath(os.Getenv("ASSET_HUB_BACKUP_DIR"), filepath.Join(dataDir, "backups"))
	uploadDir := filepath.Join(dataDir, "uploads")

	staticDir := resolvePath(os.Getenv("ASSET_HUB_STATIC_DIR"), filepath.Join(cwd, "public"))
	if _, err := os.Stat(filepath.Join(staticDir, "index.html")); err != nil {
		alt := filepath.Join(cwd, "web", "dist")
		if _, err2 := os.Stat(filepath.Join(alt, "index.html")); err2 == nil {
			staticDir = alt
		}
	}

	var expiresAt *string
	if v, ok := os.LookupEnv("ASSET_HUB_LICENSE_EXPIRES_AT"); ok && strings.TrimSpace(v) != "" {
		trimmed := strings.TrimSpace(v)
		expiresAt = &trimmed
	}

	env := strings.TrimSpace(os.Getenv("NODE_ENV"))
	if env == "" {
		env = "production"
	}

	cronDisabledRaw := strings.TrimSpace(strings.ToLower(os.Getenv("ASSET_HUB_CRON_DISABLE")))
	cronDisabled := cronDisabledRaw == "1" || cronDisabledRaw == "true"

	return &Config{
		Port:            envNonEmptyOrDefault("PORT", "3000"),
		Env:             env,
		BaseURL:         strings.TrimSpace(os.Getenv("ASSET_HUB_BASE_URL")),
		DBPath:          dbPath,
		SkipSeed:        strings.TrimSpace(os.Getenv("ASSET_HUB_SKIP_SEED")) == "true",
		BackupDir:       backupDir,
		UploadDir:       uploadDir,
		StaticDir:       staticDir,
		AdminUserIDs:    parseInt64CSV(os.Getenv("ASSET_HUB_ADMIN_USER_IDS")),
		ApproverUserIDs: parseInt64CSV(os.Getenv("ASSET_HUB_APPROVER_USER_IDS")),

		Version:      envNonEmptyOrDefault("ASSET_HUB_VERSION", "0.1.0"),
		ReleasedAt:   envOrDefault("ASSET_HUB_RELEASED_AT", time.Now().UTC().Format("2006-01-02")),
		Edition:      envNonEmptyOrDefault("ASSET_HUB_LICENSE_EDITION", "Community"),
		Plan:         envNonEmptyOrDefault("ASSET_HUB_LICENSE_PLAN", "Community"),
		ChangelogURL: envNonEmptyOrDefault("ASSET_HUB_CHANGELOG_URL", "https://github.com/dootask/asset-hub/releases"),
		MaxUsers:     parseOptionalInt(os.Getenv("ASSET_HUB_LICENSE_MAX_USERS")),
		ExpiresAt:    expiresAt,

		CronSecret:   os.Getenv("ASSET_HUB_CRON_SECRET"),
		CronSchedule: envNonEmptyOrDefault("ASSET_HUB_CRON_SCHEDULE", "0 * * * *"),
		CronDisabled: cronDisabled,

		DooTaskServerURL:    strings.TrimSpace(os.Getenv("DOOTASK_SERVER_URL")),
		DooTaskTodoBaseURL:  strings.TrimSpace(os.Getenv("DOOTASK_TODO_BASE_URL")),
		DooTaskTodoToken:    strings.TrimSpace(os.Getenv("DOOTASK_TODO_TOKEN")),
		DooTaskTodoLinkBase: strings.TrimSpace(os.Getenv("DOOTASK_TODO_LINK_BASE")),
	}
}

func (c *Config) DataDir() string {
	return filepath.Dir(c.DBPath)
}
