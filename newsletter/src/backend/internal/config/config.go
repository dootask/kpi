package config

import (
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port          string
	DataDir       string
	StaticDir     string
	HostServer    string
	AdminUserIDs  []int64
	Timezone      string
	PublicBaseURL string
	SkipSeed      bool
	Version       string
	AppSecret     string
	AppID         string
}

func Load() *Config {
	cfg := &Config{
		Port:          envOr("PORT", "3000"),
		DataDir:       envOr("DATA_DIR", "./data"),
		StaticDir:     envOr("STATIC_DIR", "../frontend/dist"),
		HostServer:    strings.TrimRight(envOr("DOOTASK_SERVER", "http://nginx"), "/"),
		Timezone:      envOr("NEWSLETTER_TIMEZONE", "Asia/Shanghai"),
		PublicBaseURL: strings.TrimRight(strings.TrimSpace(os.Getenv("NEWSLETTER_PUBLIC_BASE_URL")), "/"),
		SkipSeed:      strings.EqualFold(strings.TrimSpace(os.Getenv("NEWSLETTER_SKIP_SEED")), "true"),
		Version:       envOr("NEWSLETTER_VERSION", "0.1.0"),
		AppSecret:     strings.TrimSpace(os.Getenv("APP_SECRET")),
		AppID:         envOr("DOOTASK_APP_ID", "newsletter"),
	}

	rawAdmins := strings.TrimSpace(os.Getenv("NEWSLETTER_ADMIN_USER_IDS"))
	if rawAdmins != "" {
		for _, part := range strings.FieldsFunc(rawAdmins, func(r rune) bool {
			return r == ',' || r == ';' || r == ' ' || r == '\t'
		}) {
			if id, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64); err == nil && id > 0 {
				cfg.AdminUserIDs = append(cfg.AdminUserIDs, id)
			}
		}
	}
	return cfg
}

func envOr(k, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return fallback
}
