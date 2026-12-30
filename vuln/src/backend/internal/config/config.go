package config

import (
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port            string
	DataDir         string
	StaticDir       string
	HostServer      string
	OrgName         string
	Timezone        string
	MaxUploadMB     int64
	WorkspaceQuota  int64
	AdminUserIDs    []int64
	SkipSeed        bool
	Version         string
	AppSecret       string
	AppID           string
	MaxImportBytes  int64
	MaxImportRows   int
}

func Load() *Config {
	maxMB := parseInt64(envOr("VULN_MAX_UPLOAD_MB", "20"), 20)
	if maxMB <= 0 || maxMB > 100 {
		maxMB = 20
	}
	return &Config{
		Port:           envOr("PORT", "3000"),
		DataDir:        envOr("DATA_DIR", "./data"),
		StaticDir:      envOr("STATIC_DIR", "./public"),
		HostServer:     strings.TrimRight(envOr("DOOTASK_SERVER", "http://nginx"), "/"),
		OrgName:        envOr("VULN_ORG_NAME", "云帆电商"),
		Timezone:       envOr("VULN_TIMEZONE", "Asia/Shanghai"),
		MaxUploadMB:    maxMB,
		WorkspaceQuota: 2 * 1024 * 1024 * 1024, // 2 GB default workspace quota
		AdminUserIDs:   parseUserIDs(os.Getenv("VULN_ADMIN_USER_IDS")),
		SkipSeed:       strings.EqualFold(strings.TrimSpace(os.Getenv("VULN_SKIP_SEED")), "true"),
		Version:        envOr("VULN_VERSION", "0.1.0"),
		AppSecret:      os.Getenv("APP_SECRET"),
		AppID:          envOr("DOOTASK_APP_ID", "vuln"),
		MaxImportBytes: 10 * 1024 * 1024, // 10 MB default import cap
		MaxImportRows:  10000,            // 10,000 rows default cap
	}
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseInt64(s string, fallback int64) int64 {
	n, err := strconv.ParseInt(strings.TrimSpace(s), 10, 64)
	if err != nil {
		return fallback
	}
	return n
}

func parseUserIDs(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	cleaned := strings.NewReplacer("[", "", "]", "", "\"", "", "'", "", " ", ",").Replace(raw)
	parts := strings.Split(cleaned, ",")
	seen := make(map[int64]struct{})
	var ids []int64
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if id, err := strconv.ParseInt(p, 10, 64); err == nil && id > 0 {
			if _, ok := seen[id]; !ok {
				seen[id] = struct{}{}
				ids = append(ids, id)
			}
		}
	}
	return ids
}
