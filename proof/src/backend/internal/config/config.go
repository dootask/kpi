package config

import (
	"crypto/rand"
	"encoding/hex"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port             string
	DataDir          string
	StaticDir        string
	HostServer       string
	AppID            string
	AppSecret        string
	Version          string
	AdminUserIDs     []int64
	MaxFileMB        int64
	MaxVideoMB       int64
	WorkspaceQuotaMB int64
	SkipSeed         bool
}

func Load() *Config {
	secret := strings.TrimSpace(os.Getenv("APP_SECRET"))
	if secret == "" {
		buf := make([]byte, 32)
		_, _ = rand.Read(buf)
		secret = hex.EncodeToString(buf)
	}
	return &Config{
		Port:             envStr("PORT", "3000"),
		DataDir:          envStr("DATA_DIR", "./data"),
		StaticDir:        envStr("STATIC_DIR", "./public"),
		HostServer:       envStr("DOOTASK_SERVER", "http://nginx"),
		AppID:            envStr("DOOTASK_APP_ID", "proof"),
		AppSecret:        secret,
		Version:          envStr("PROOF_VERSION", "0.1.0"),
		AdminUserIDs:     parseInt64List(os.Getenv("PROOF_ADMIN_USER_IDS")),
		MaxFileMB:        envInt64("PROOF_MAX_FILE_MB", 200),
		MaxVideoMB:       envInt64("PROOF_VIDEO_MAX_MB", 500),
		WorkspaceQuotaMB: envInt64("PROOF_WORKSPACE_QUOTA_MB", 2048),
		SkipSeed:         strings.EqualFold(strings.TrimSpace(os.Getenv("PROOF_SKIP_SEED")), "true"),
	}
}

func (c *Config) MaxFileBytes(mediaKind string) int64 {
	mb := c.MaxFileMB
	if mediaKind == "video" && c.MaxVideoMB > 0 {
		mb = c.MaxVideoMB
	}
	if mb <= 0 {
		mb = 200
	}
	return mb * 1024 * 1024
}

func (c *Config) WorkspaceQuotaBytes() int64 {
	mb := c.WorkspaceQuotaMB
	if mb <= 0 {
		mb = 2048
	}
	return mb * 1024 * 1024
}

func envStr(key, def string) string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	return v
}

func envInt64(key string, def int64) int64 {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil || n <= 0 {
		return def
	}
	return n
}

func parseInt64List(raw string) []int64 {
	var out []int64
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\n' || r == '\t'
	}) {
		if id, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64); err == nil && id > 0 {
			out = append(out, id)
		}
	}
	return out
}
