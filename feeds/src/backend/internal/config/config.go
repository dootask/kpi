package config

import (
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port               string
	DataDir            string
	StaticDir          string
	HostServer         string
	AppID              string
	AppSecret          string
	Version            string
	AdminUserIDs       []int64
	DefaultPollMinutes int
	RetentionDays      int
	MaxEntriesPerSrc   int
	SkipSeed           bool
}

func Load() *Config {
	cfg := &Config{
		Port:               envOr("PORT", "3000"),
		DataDir:            envOr("DATA_DIR", "./data"),
		StaticDir:          envOr("STATIC_DIR", "../frontend/dist"),
		HostServer:         envOr("DOOTASK_SERVER", "http://nginx"),
		AppID:              envOr("DOOTASK_APP_ID", "feeds"),
		AppSecret:          strings.TrimSpace(os.Getenv("APP_SECRET")),
		Version:            envOr("FEEDS_VERSION", "0.1.0"),
		AdminUserIDs:       parseInt64List(os.Getenv("FEEDS_ADMIN_USER_IDS")),
		DefaultPollMinutes: parseIntOr(os.Getenv("FEEDS_DEFAULT_POLL_MINUTES"), 30),
		RetentionDays:      parseIntOr(os.Getenv("FEEDS_RETENTION_DAYS"), 90),
		MaxEntriesPerSrc:   parseIntOr(os.Getenv("FEEDS_MAX_ENTRIES_PER_SOURCE"), 2000),
		SkipSeed:           strings.EqualFold(strings.TrimSpace(os.Getenv("FEEDS_SKIP_SEED")), "true"),
	}
	if cfg.DefaultPollMinutes < 5 {
		cfg.DefaultPollMinutes = 5
	}
	if cfg.DefaultPollMinutes > 1440 {
		cfg.DefaultPollMinutes = 1440
	}
	if cfg.RetentionDays < 7 {
		cfg.RetentionDays = 7
	}
	if cfg.MaxEntriesPerSrc < 100 {
		cfg.MaxEntriesPerSrc = 100
	}
	return cfg
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseIntOr(raw string, fallback int) int {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return fallback
	}
	n, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	return n
}

func parseInt64List(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	raw = strings.Trim(raw, "[]")
	var out []int64
	seen := make(map[int64]struct{})
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n'
	}) {
		p := strings.Trim(strings.TrimSpace(part), `"'`)
		if p == "" {
			continue
		}
		if id, err := strconv.ParseInt(p, 10, 64); err == nil && id > 0 {
			if _, ok := seen[id]; !ok {
				seen[id] = struct{}{}
				out = append(out, id)
			}
		}
	}
	return out
}
