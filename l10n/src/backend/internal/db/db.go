package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

func Open(dbPath string) (*sql.DB, error) {
	if dbPath != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
			return nil, fmt.Errorf("create data dir: %w", err)
		}
	}
	conn, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	conn.SetMaxOpenConns(1)
	conn.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA synchronous = NORMAL;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA foreign_keys = ON;",
	}
	for _, p := range pragmas {
		if _, err := conn.Exec(p); err != nil {
			_ = conn.Close()
			return nil, fmt.Errorf("apply pragma %q: %w", p, err)
		}
	}

	if err := migrate(conn); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("migrate db: %w", err)
	}
	return conn, nil
}

func migrate(conn *sql.DB) error {
	schema := `
CREATE TABLE IF NOT EXISTS projects (
	id TEXT PRIMARY KEY,
	slug TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	branch TEXT NOT NULL DEFAULT 'main',
	source_locale TEXT NOT NULL DEFAULT 'zh-CN',
	target_locales_json TEXT NOT NULL DEFAULT '["en-US"]',
	fallback_policy TEXT NOT NULL DEFAULT 'block',
	department_id INTEGER NOT NULL DEFAULT 0,
	notify_dialog_id INTEGER NOT NULL DEFAULT 0,
	due_date TEXT NOT NULL DEFAULT '',
	qa_rules_json TEXT NOT NULL DEFAULT '{}',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_members (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	user_id INTEGER NOT NULL,
	user_name TEXT NOT NULL DEFAULT '',
	role TEXT NOT NULL,
	allowed_locales_json TEXT NOT NULL DEFAULT '[]',
	created_at TEXT NOT NULL,
	UNIQUE(project_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);

CREATE TABLE IF NOT EXISTS components (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	slug TEXT NOT NULL,
	format TEXT NOT NULL,
	file_template TEXT NOT NULL DEFAULT '',
	current_rev INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE(project_id, slug)
);

CREATE TABLE IF NOT EXISTS file_revisions (
	id TEXT PRIMARY KEY,
	component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE,
	rev_number INTEGER NOT NULL,
	format TEXT NOT NULL,
	filename TEXT NOT NULL,
	checksum TEXT NOT NULL,
	has_bom INTEGER NOT NULL DEFAULT 0,
	line_ending TEXT NOT NULL DEFAULT '\n',
	raw_content BLOB NOT NULL,
	summary_json TEXT NOT NULL DEFAULT '{}',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	UNIQUE(component_id, rev_number)
);

CREATE TABLE IF NOT EXISTS units (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE,
	key_path TEXT NOT NULL,
	context TEXT NOT NULL DEFAULT '',
	source_text TEXT NOT NULL,
	plural_source TEXT NOT NULL DEFAULT '',
	source_rev INTEGER NOT NULL DEFAULT 1,
	max_length INTEGER NOT NULL DEFAULT 0,
	screenshot_url TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'active',
	version INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE(component_id, key_path)
);
CREATE INDEX IF NOT EXISTS idx_units_project_status ON units(project_id, status);
CREATE INDEX IF NOT EXISTS idx_units_comp_status ON units(component_id, status);

CREATE TABLE IF NOT EXISTS translations (
	id TEXT PRIMARY KEY,
	unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	locale TEXT NOT NULL,
	text TEXT NOT NULL DEFAULT '',
	plural_forms_json TEXT NOT NULL DEFAULT '{}',
	status TEXT NOT NULL DEFAULT 'untranslated',
	source_rev_at_edit INTEGER NOT NULL DEFAULT 0,
	base_source_text TEXT NOT NULL DEFAULT '',
	version INTEGER NOT NULL DEFAULT 1,
	qa_issues_json TEXT NOT NULL DEFAULT '[]',
	hard_error_count INTEGER NOT NULL DEFAULT 0,
	soft_warning_count INTEGER NOT NULL DEFAULT 0,
	waiver_reason TEXT NOT NULL DEFAULT '',
	assignee_id INTEGER NOT NULL DEFAULT 0,
	assignee_name TEXT NOT NULL DEFAULT '',
	updated_by INTEGER NOT NULL DEFAULT 0,
	updated_by_name TEXT NOT NULL DEFAULT '',
	reviewed_by INTEGER NOT NULL DEFAULT 0,
	reviewed_by_name TEXT NOT NULL DEFAULT '',
	review_comment TEXT NOT NULL DEFAULT '',
	updated_at TEXT NOT NULL,
	UNIQUE(unit_id, locale)
);
CREATE INDEX IF NOT EXISTS idx_translations_project_locale ON translations(project_id, locale, status);

CREATE TABLE IF NOT EXISTS translation_history (
	id TEXT PRIMARY KEY,
	translation_id TEXT NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
	unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
	locale TEXT NOT NULL,
	prev_status TEXT NOT NULL,
	next_status TEXT NOT NULL,
	prev_text TEXT NOT NULL,
	next_text TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_unit_locale ON translation_history(unit_id, locale, created_at);

CREATE TABLE IF NOT EXISTS unit_comments (
	id TEXT PRIMARY KEY,
	unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
	locale TEXT NOT NULL DEFAULT '',
	author_id INTEGER NOT NULL DEFAULT 0,
	author_name TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_unit ON unit_comments(unit_id, created_at);

CREATE TABLE IF NOT EXISTS glossary_terms (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	term TEXT NOT NULL,
	target_locale TEXT NOT NULL DEFAULT '*',
	translation TEXT NOT NULL DEFAULT '',
	description TEXT NOT NULL DEFAULT '',
	do_not_translate INTEGER NOT NULL DEFAULT 0,
	forbidden INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_glossary_project ON glossary_terms(project_id, target_locale);

CREATE TABLE IF NOT EXISTS tm_entries (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	source_locale TEXT NOT NULL,
	target_locale TEXT NOT NULL,
	source_text TEXT NOT NULL,
	target_text TEXT NOT NULL,
	origin_key_path TEXT NOT NULL DEFAULT '',
	origin_component TEXT NOT NULL DEFAULT '',
	usage_count INTEGER NOT NULL DEFAULT 1,
	updated_at TEXT NOT NULL,
	UNIQUE(project_id, source_locale, target_locale, source_text)
);
CREATE INDEX IF NOT EXISTS idx_tm_project_locale ON tm_entries(project_id, target_locale);

CREATE TABLE IF NOT EXISTS releases (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	version_tag TEXT NOT NULL,
	notes TEXT NOT NULL DEFAULT '',
	fallback_policy TEXT NOT NULL DEFAULT 'block',
	frozen INTEGER NOT NULL DEFAULT 1,
	overall_coverage REAL NOT NULL DEFAULT 0,
	locale_stats_json TEXT NOT NULL DEFAULT '[]',
	snapshot_json TEXT NOT NULL DEFAULT '{}',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	UNIQUE(project_id, version_tag)
);

CREATE TABLE IF NOT EXISTS audit_events (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL DEFAULT '',
	entity_type TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	action TEXT NOT NULL,
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	detail TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_project ON audit_events(project_id, created_at);

CREATE TABLE IF NOT EXISTS idempotency_keys (
	key TEXT PRIMARY KEY,
	actor_id INTEGER NOT NULL,
	endpoint TEXT NOT NULL,
	payload_hash TEXT NOT NULL,
	status_code INTEGER NOT NULL,
	response_body TEXT NOT NULL,
	created_at TEXT NOT NULL
);
`
	_, err := conn.Exec(schema)
	return err
}
