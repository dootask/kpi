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
	ClinicName    string
	Timezone      string
	MaxUploadMB   int64
	AdminUserIDs  []int64
	SkipSeed      bool
	Version       string
	AppID         string
	AppSecret     string
}

func Load() *Config {
	maxMB := int64(20)
	if v := strings.TrimSpace(os.Getenv("CLINIC_MAX_UPLOAD_MB")); v != "" {
		if parsed, err := strconv.ParseInt(v, 10, 64); err == nil && parsed > 0 && parsed <= 50 {
			maxMB = parsed
		}
	}

	var admins []int64
	if raw := strings.TrimSpace(os.Getenv("CLINIC_ADMIN_USER_IDS")); raw != "" {
		for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
			return r == ',' || r == ';' || r == ' ' || r == '\n' || r == '\t'
		}) {
			if id, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64); err == nil && id > 0 {
				admins = append(admins, id)
			}
		}
	}

	return &Config{
		Port:         envOr("PORT", "3000"),
		DataDir:      envOr("DATA_DIR", "./data"),
		StaticDir:    envOr("STATIC_DIR", "./public"),
		HostServer:   envOr("DOOTASK_SERVER", "http://nginx"),
		ClinicName:   envOr("CLINIC_NAME", "康宁门诊部"),
		Timezone:     envOr("CLINIC_TIMEZONE", "Asia/Shanghai"),
		MaxUploadMB:  maxMB,
		AdminUserIDs: admins,
		SkipSeed:     strings.EqualFold(strings.TrimSpace(os.Getenv("CLINIC_SKIP_SEED")), "true"),
		Version:      envOr("CLINIC_VERSION", "0.1.0"),
		AppID:        envOr("DOOTASK_APP_ID", "clinic"),
		AppSecret:    strings.TrimSpace(os.Getenv("APP_SECRET")),
	}
}

func envOr(k, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return fallback
}
