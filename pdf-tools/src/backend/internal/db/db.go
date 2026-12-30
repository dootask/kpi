package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

const schemaSQL = `
CREATE TABLE IF NOT EXISTS watermark_presets (
	id TEXT PRIMARY KEY,
	scope TEXT NOT NULL CHECK (scope IN ('team', 'personal')),
	owner_user_id INTEGER NOT NULL,
	owner_name TEXT NOT NULL DEFAULT '',
	name TEXT NOT NULL,
	kind TEXT NOT NULL CHECK (kind IN ('text', 'image')),
	text_content TEXT NOT NULL DEFAULT '',
	image_data_url TEXT NOT NULL DEFAULT '',
	font_size INTEGER NOT NULL DEFAULT 32,
	color TEXT NOT NULL DEFAULT '#646A73',
	opacity REAL NOT NULL DEFAULT 0.2,
	rotation INTEGER NOT NULL DEFAULT -30,
	layout TEXT NOT NULL DEFAULT 'tile',
	scale REAL NOT NULL DEFAULT 0.25,
	tile_gap INTEGER NOT NULL DEFAULT 150,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_watermark_presets_scope_owner
	ON watermark_presets(scope, owner_user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS operation_history (
	id TEXT PRIMARY KEY,
	user_id INTEGER NOT NULL,
	operation TEXT NOT NULL,
	execution_mode TEXT NOT NULL CHECK (execution_mode IN ('local', 'server')),
	file_name TEXT NOT NULL,
	file_size INTEGER NOT NULL DEFAULT 0,
	output_size INTEGER NOT NULL DEFAULT 0,
	page_count INTEGER NOT NULL DEFAULT 0,
	duration_ms INTEGER NOT NULL DEFAULT 0,
	status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
	summary TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_operation_history_user_created
	ON operation_history(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS signature_presets (
	id TEXT PRIMARY KEY,
	user_id INTEGER NOT NULL,
	name TEXT NOT NULL,
	kind TEXT NOT NULL CHECK (kind IN ('draw', 'image')),
	image_data_url TEXT NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_signature_presets_user_updated
	ON signature_presets(user_id, updated_at DESC);
`

func Open(dbPath string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create db dir: %w", err)
	}

	database, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA foreign_keys = ON;",
		"PRAGMA synchronous = NORMAL;",
	}
	for _, p := range pragmas {
		if _, err := database.Exec(p); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	if _, err := database.Exec(schemaSQL); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("init schema: %w", err)
	}

	if err := seedDefaultPresets(database); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("seed default presets: %w", err)
	}

	return database, nil
}

func seedDefaultPresets(database *sql.DB) error {
	var count int
	if err := database.QueryRow(`SELECT COUNT(*) FROM watermark_presets`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)
	seeds := []struct {
		id          string
		name        string
		textContent string
		fontSize    int
		color       string
		opacity     float64
		rotation    int
		layout      string
		tileGap     int
	}{
		{
			id:          "preset-team-internal",
			name:        "内部资料 · 斜向平铺",
			textContent: "内部资料 · 严禁外传",
			fontSize:    28,
			color:       "#646A73",
			opacity:     0.18,
			rotation:    -30,
			layout:      "tile",
			tileGap:     160,
		},
		{
			id:          "preset-team-draft",
			name:        "审阅稿 · 仅供参考",
			textContent: "仅供参考 · 审阅稿",
			fontSize:    30,
			color:       "#2F7AE5",
			opacity:     0.18,
			rotation:    -30,
			layout:      "tile",
			tileGap:     170,
		},
		{
			id:          "preset-team-confidential",
			name:        "机密文件 · 居中醒目",
			textContent: "机密文件 · 禁止复印",
			fontSize:    44,
			color:       "#D12C32",
			opacity:     0.22,
			rotation:    -24,
			layout:      "center",
			tileGap:     150,
		},
	}

	stmt, err := database.Prepare(`
		INSERT INTO watermark_presets (
			id, scope, owner_user_id, owner_name, name, kind,
			text_content, image_data_url, font_size, color,
			opacity, rotation, layout, scale, tile_gap,
			created_at, updated_at
		) VALUES (?, 'team', 0, 'System', ?, 'text', ?, '', ?, ?, ?, ?, ?, 0.25, ?, ?, ?)
	`)
	if err != nil {
		return err
	}
	defer stmt.Close()

	for _, s := range seeds {
		if _, err := stmt.Exec(
			s.id, s.name, s.textContent, s.fontSize, s.color,
			s.opacity, s.rotation, s.layout, s.tileGap, now, now,
		); err != nil {
			return err
		}
	}
	return nil
}

func JournalMode(database *sql.DB) string {
	var mode string
	if err := database.QueryRow(`PRAGMA journal_mode;`).Scan(&mode); err != nil {
		return "unknown"
	}
	return mode
}
