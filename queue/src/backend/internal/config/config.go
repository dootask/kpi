package config

import (
	"crypto/rand"
	"encoding/hex"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port                 string
	DataDir              string
	StaticDir            string
	HostServer           string
	AppID                string
	AppSecret            string
	Version              string
	AdminUserIDs         []int64
	AllowRemoteTake      bool
	DefaultPriorityRatio int
	SkipSeed             bool
}

func Load() *Config {
	cfg := &Config{
		Port:                 getEnv("PORT", "3000"),
		DataDir:              getEnv("DATA_DIR", "./data"),
		StaticDir:            getEnv("STATIC_DIR", "./public"),
		HostServer:           strings.TrimRight(getEnv("DOOTASK_SERVER", "http://nginx"), "/"),
		AppID:                getEnv("DOOTASK_APP_ID", "queue"),
		AppSecret:            strings.TrimSpace(os.Getenv("APP_SECRET")),
		Version:              getEnv("QUEUE_VERSION", "0.1.0"),
		AdminUserIDs:         parseIDList(os.Getenv("QUEUE_ADMIN_USER_IDS")),
		AllowRemoteTake:      strings.EqualFold(strings.TrimSpace(os.Getenv("QUEUE_ALLOW_REMOTE_TAKE")), "true"),
		DefaultPriorityRatio: parsePositiveInt(os.Getenv("QUEUE_DEFAULT_PRIORITY_RATIO"), 3),
		SkipSeed:             strings.EqualFold(strings.TrimSpace(os.Getenv("QUEUE_SKIP_SEED")), "true"),
	}
	if cfg.AppSecret == "" {
		buf := make([]byte, 32)
		_, _ = rand.Read(buf)
		cfg.AppSecret = hex.EncodeToString(buf)
	}
	return cfg
}

func getEnv(key, fallback string) string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	return v
}

func parsePositiveInt(raw string, fallback int) int {
	n, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || n <= 0 {
		return fallback
	}
	return n
}

func parseIDList(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	raw = strings.Trim(raw, "[]")
	var ids []int64
	seen := make(map[int64]struct{})
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n'
	}) {
		part = strings.Trim(part, `"'`)
		if part == "" {
			continue
		}
		if id, err := strconv.ParseInt(part, 10, 64); err == nil && id > 0 {
			if _, ok := seen[id]; !ok {
				seen[id] = struct{}{}
				ids = append(ids, id)
			}
		}
	}
	return ids
}
