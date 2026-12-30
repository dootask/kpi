package repo

import (
	"database/sql"
	"encoding/json"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/dootask/asset-hub/internal/config"
	"github.com/dootask/asset-hub/internal/dootask"
)

type Store struct {
	DB        *sql.DB
	Cfg       *config.Config
	Todos     *dootask.TodoClient
	restoreMu sync.Mutex
}

func NewStore(database *sql.DB, cfg *config.Config, todos *dootask.TodoClient) *Store {
	return &Store{
		DB:    database,
		Cfg:   cfg,
		Todos: todos,
	}
}

func shortUUID(n int) string {
	u := strings.ReplaceAll(uuid.NewString(), "-", "")
	if n > len(u) {
		n = len(u)
	}
	return u[:n]
}

func shortUUIDDash(n int) string {
	u := uuid.NewString()
	if n > len(u) {
		n = len(u)
	}
	return u[:n]
}

func nowISO() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
}

func nullStrPtr(ns sql.NullString) *string {
	if !ns.Valid {
		return nil
	}
	v := ns.String
	return &v
}

func nullInt64Ptr(ni sql.NullInt64) *int64 {
	if !ni.Valid {
		return nil
	}
	v := ni.Int64
	return &v
}

func nullIntPtr(ni sql.NullInt64) *int {
	if !ni.Valid {
		return nil
	}
	v := int(ni.Int64)
	return &v
}

func parseJSONMap(raw sql.NullString) map[string]any {
	if !raw.Valid || strings.TrimSpace(raw.String) == "" {
		return nil
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(raw.String), &out); err != nil {
		return nil
	}
	return out
}

func marshalJSONNullable(v any) any {
	if v == nil {
		return nil
	}
	b, err := json.Marshal(v)
	if err != nil {
		return nil
	}
	return string(b)
}

var deleteSuffixPattern = regexp.MustCompile(`(?i)_delete_[a-z0-9]{6}$`)

func appendDeleteSuffix(value string, maxLen int) string {
	suffix := "_delete_" + strings.ToLower(shortUUID(6))
	avail := maxLen - len(suffix)
	if avail < 0 {
		avail = 0
	}
	base := value
	if len(base) > avail {
		base = base[:avail]
	}
	return base + suffix
}

func stripDeleteSuffix(value string) string {
	return deleteSuffixPattern.ReplaceAllString(value, "")
}

func appendRestoreSuffix(value string, maxLen int) string {
	suffix := "_" + strings.ToLower(shortUUID(6))
	avail := maxLen - len(suffix)
	if avail < 0 {
		avail = 0
	}
	base := value
	if len(base) > avail {
		base = base[:avail]
	}
	return base + suffix
}

var prefixPattern = regexp.MustCompile(`^[A-Z0-9]{1,10}$`)
