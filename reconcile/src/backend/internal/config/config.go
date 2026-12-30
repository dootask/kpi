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
	StaticDir         string
	HostServer        string
	AppID             string
	AppSecret         string
	Version           string
	SkipSeed          bool
	AdminUserIDs      []int64
	SupervisorUserIDs []int64
	AccountantUserIDs []int64
	CashierUserIDs    []int64
}

func Load() *Config {
	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = "3000"
	}
	dataDir := strings.TrimSpace(os.Getenv("DATA_DIR"))
	if dataDir == "" {
		dataDir = "./data"
	}
	staticDir := strings.TrimSpace(os.Getenv("STATIC_DIR"))
	if staticDir == "" {
		staticDir = "./public"
	}
	hostServer := strings.TrimSpace(os.Getenv("DOOTASK_SERVER"))
	if hostServer == "" {
		hostServer = "http://nginx"
	}
	appID := strings.TrimSpace(os.Getenv("DOOTASK_APP_ID"))
	if appID == "" {
		appID = strings.TrimSpace(os.Getenv("APP_ID"))
	}
	if appID == "" {
		appID = "reconcile"
	}
	version := strings.TrimSpace(os.Getenv("RECONCILE_VERSION"))
	if version == "" {
		version = "0.1.0"
	}
	skipSeed := strings.EqualFold(strings.TrimSpace(os.Getenv("RECONCILE_SKIP_SEED")), "true") ||
		strings.TrimSpace(os.Getenv("RECONCILE_SKIP_SEED")) == "1"

	return &Config{
		Port:              port,
		DataDir:           dataDir,
		DBPath:            filepath.Join(dataDir, "reconcile.db"),
		StaticDir:         staticDir,
		HostServer:        hostServer,
		AppID:             appID,
		AppSecret:         strings.TrimSpace(os.Getenv("APP_SECRET")),
		Version:           version,
		SkipSeed:          skipSeed,
		AdminUserIDs:      parseIDList(os.Getenv("RECONCILE_ADMIN_USER_IDS")),
		SupervisorUserIDs: parseIDList(os.Getenv("RECONCILE_SUPERVISOR_USER_IDS")),
		AccountantUserIDs: parseIDList(os.Getenv("RECONCILE_ACCOUNTANT_USER_IDS")),
		CashierUserIDs:    parseIDList(os.Getenv("RECONCILE_CASHIER_USER_IDS")),
	}
}

func parseIDList(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	var out []int64
	seen := make(map[int64]bool)
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n'
	}) {
		id, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64)
		if err == nil && id > 0 && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}
