package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Config struct {
	Port                string
	DataDir             string
	DBPath              string
	StaticDir           string
	HostServer          string
	AppID               string
	AppSecret           string
	Version             string
	SkipSeed            bool
	AdminUserIDs        []int64
	SupervisorUserIDs   []int64
	MerchandiserUserIDs []int64
	SalesUserIDs        []int64
}

func Load() *Config {
	dataDir := getEnv("DATA_DIR", "./data")
	staticDir := getEnv("STATIC_DIR", "./public")
	port := getEnv("PORT", "3000")
	hostServer := strings.TrimRight(getEnv("DOOTASK_SERVER", "http://nginx"), "/")
	skipSeed := strings.EqualFold(strings.TrimSpace(os.Getenv("TRADE_DOCS_SKIP_SEED")), "true") ||
		strings.TrimSpace(os.Getenv("TRADE_DOCS_SKIP_SEED")) == "1"

	return &Config{
		Port:                port,
		DataDir:             dataDir,
		DBPath:              filepath.Join(dataDir, "trade-docs.db"),
		StaticDir:           staticDir,
		HostServer:          hostServer,
		AppID:               getEnv("DOOTASK_APP_ID", "trade-docs"),
		AppSecret:           strings.TrimSpace(os.Getenv("APP_SECRET")),
		Version:             getEnv("TRADE_DOCS_VERSION", "0.1.0"),
		SkipSeed:            skipSeed,
		AdminUserIDs:        parseUserIDs(os.Getenv("TRADE_DOCS_ADMIN_USER_IDS")),
		SupervisorUserIDs:   parseUserIDs(os.Getenv("TRADE_DOCS_SUPERVISOR_USER_IDS")),
		MerchandiserUserIDs: parseUserIDs(os.Getenv("TRADE_DOCS_MERCHANDISER_USER_IDS")),
		SalesUserIDs:        parseUserIDs(os.Getenv("TRADE_DOCS_SALES_USER_IDS")),
	}
}

func getEnv(key, fallback string) string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	return v
}

func parseUserIDs(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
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
