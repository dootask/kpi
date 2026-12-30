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
CREATE TABLE IF NOT EXISTS sites (
	id TEXT PRIMARY KEY,
	slug TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	site_key TEXT NOT NULL UNIQUE,
	timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
	consent_mode TEXT NOT NULL DEFAULT 'consent_required',
	domain_allowlist_json TEXT NOT NULL DEFAULT '[]',
	path_rules_json TEXT NOT NULL DEFAULT '[]',
	utm_allowlist_json TEXT NOT NULL DEFAULT '["utm_source","utm_medium","utm_campaign"]',
	prop_allowlist_json TEXT NOT NULL DEFAULT '[]',
	max_props INTEGER NOT NULL DEFAULT 10,
	max_prop_cardinality INTEGER NOT NULL DEFAULT 50,
	exclude_internal_tokens_json TEXT NOT NULL DEFAULT '[]',
	bot_filter_enabled INTEGER NOT NULL DEFAULT 1,
	raw_retention_days INTEGER NOT NULL DEFAULT 30,
	rollup_retention_months INTEGER NOT NULL DEFAULT 13,
	daily_event_quota INTEGER NOT NULL DEFAULT 50000,
	notify_dialog_id INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_members (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	user_id INTEGER NOT NULL,
	user_name TEXT NOT NULL DEFAULT '',
	role TEXT NOT NULL DEFAULT 'operator',
	created_at TEXT NOT NULL,
	UNIQUE(site_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_site_members_user ON site_members(user_id);

CREATE TABLE IF NOT EXISTS event_specs (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	event_name TEXT NOT NULL,
	display_name TEXT NOT NULL,
	category TEXT NOT NULL DEFAULT 'engagement',
	description TEXT NOT NULL DEFAULT '',
	prop_schema_json TEXT NOT NULL DEFAULT '[]',
	is_goal INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE(site_id, event_name)
);

-- Raw consented events only. Never stores raw IP, raw query string, or form values.
CREATE TABLE IF NOT EXISTS events (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	event_id TEXT NOT NULL,
	event_name TEXT NOT NULL,
	visitor_id TEXT NOT NULL DEFAULT '',
	session_id TEXT NOT NULL DEFAULT '',
	consent INTEGER NOT NULL DEFAULT 0,
	path_template TEXT NOT NULL DEFAULT '/',
	referrer_host TEXT NOT NULL DEFAULT 'direct',
	utm_source TEXT NOT NULL DEFAULT '',
	utm_medium TEXT NOT NULL DEFAULT '',
	utm_campaign TEXT NOT NULL DEFAULT '',
	device_type TEXT NOT NULL DEFAULT 'desktop',
	browser TEXT NOT NULL DEFAULT 'Other',
	os TEXT NOT NULL DEFAULT 'Other',
	props_json TEXT NOT NULL DEFAULT '{}',
	occurred_at TEXT NOT NULL,
	occurred_day TEXT NOT NULL,
	received_at TEXT NOT NULL,
	late_isolated INTEGER NOT NULL DEFAULT 0,
	UNIQUE(site_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_events_site_day ON events(site_id, occurred_day, event_name);
CREATE INDEX IF NOT EXISTS idx_events_site_visitor ON events(site_id, visitor_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_events_site_session ON events(site_id, session_id, occurred_at);

CREATE TABLE IF NOT EXISTS sessions (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	visitor_id TEXT NOT NULL,
	started_at TEXT NOT NULL,
	ended_at TEXT NOT NULL,
	started_day TEXT NOT NULL,
	entry_path TEXT NOT NULL DEFAULT '/',
	exit_path TEXT NOT NULL DEFAULT '/',
	referrer_host TEXT NOT NULL DEFAULT 'direct',
	utm_source TEXT NOT NULL DEFAULT '',
	utm_medium TEXT NOT NULL DEFAULT '',
	utm_campaign TEXT NOT NULL DEFAULT '',
	device_type TEXT NOT NULL DEFAULT 'desktop',
	pageview_count INTEGER NOT NULL DEFAULT 0,
	event_count INTEGER NOT NULL DEFAULT 0,
	has_goal INTEGER NOT NULL DEFAULT 0,
	duration_sec INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sessions_site_day ON sessions(site_id, started_day);
CREATE INDEX IF NOT EXISTS idx_sessions_site_visitor ON sessions(site_id, visitor_id, started_day);

-- Daily rollups strictly separate live vs historical_import via source column.
CREATE TABLE IF NOT EXISTS daily_rollups (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	day TEXT NOT NULL,
	source TEXT NOT NULL DEFAULT 'live',
	channel TEXT NOT NULL DEFAULT 'direct',
	device_type TEXT NOT NULL DEFAULT 'desktop',
	path_template TEXT NOT NULL DEFAULT '/',
	pageviews INTEGER NOT NULL DEFAULT 0,
	sessions INTEGER NOT NULL DEFAULT 0,
	visitors INTEGER NOT NULL DEFAULT 0,
	anon_pageviews INTEGER NOT NULL DEFAULT 0,
	goal_conversions INTEGER NOT NULL DEFAULT 0,
	bounce_sessions INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	UNIQUE(site_id, day, source, channel, device_type, path_template)
);
CREATE INDEX IF NOT EXISTS idx_rollups_site_source_day ON daily_rollups(site_id, source, day);

CREATE TABLE IF NOT EXISTS ingest_filter_stats (
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	day TEXT NOT NULL,
	received_count INTEGER NOT NULL DEFAULT 0,
	accepted_count INTEGER NOT NULL DEFAULT 0,
	dedup_count INTEGER NOT NULL DEFAULT 0,
	bot_filtered_count INTEGER NOT NULL DEFAULT 0,
	internal_filtered_count INTEGER NOT NULL DEFAULT 0,
	domain_rejected_count INTEGER NOT NULL DEFAULT 0,
	consent_dropped_count INTEGER NOT NULL DEFAULT 0,
	consent_anon_pv_count INTEGER NOT NULL DEFAULT 0,
	late_recomputed_count INTEGER NOT NULL DEFAULT 0,
	late_isolated_count INTEGER NOT NULL DEFAULT 0,
	quota_rejected_count INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY(site_id, day)
);

CREATE TABLE IF NOT EXISTS funnel_specs (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	steps_json TEXT NOT NULL DEFAULT '[]',
	window_minutes INTEGER NOT NULL DEFAULT 30,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_funnels_site ON funnel_specs(site_id);

CREATE TABLE IF NOT EXISTS alert_rules (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	metric TEXT NOT NULL DEFAULT 'sessions',
	min_visitors INTEGER NOT NULL DEFAULT 20,
	drop_percent REAL NOT NULL DEFAULT 25,
	compare_days INTEGER NOT NULL DEFAULT 7,
	funnel_id TEXT NOT NULL DEFAULT '',
	notify_dialog_id INTEGER NOT NULL DEFAULT 0,
	enabled INTEGER NOT NULL DEFAULT 1,
	last_checked_at TEXT NOT NULL DEFAULT '',
	last_triggered_at TEXT NOT NULL DEFAULT '',
	last_status TEXT NOT NULL DEFAULT 'idle',
	last_summary TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS report_grants (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	token_hash TEXT NOT NULL UNIQUE,
	share_token TEXT NOT NULL DEFAULT '',
	title TEXT NOT NULL,
	date_from TEXT NOT NULL,
	date_to TEXT NOT NULL,
	snapshot_json TEXT NOT NULL,
	passcode_hash TEXT NOT NULL DEFAULT '',
	expires_at TEXT NOT NULL DEFAULT '',
	revoked_at TEXT NOT NULL DEFAULT '',
	max_views INTEGER NOT NULL DEFAULT 0,
	view_count INTEGER NOT NULL DEFAULT 0,
	allowed_origins_json TEXT NOT NULL DEFAULT '[]',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_report_grants_site ON report_grants(site_id, created_at);

CREATE TABLE IF NOT EXISTS erasure_jobs (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	visitor_id_hash TEXT NOT NULL,
	deleted_events INTEGER NOT NULL DEFAULT 0,
	deleted_sessions INTEGER NOT NULL DEFAULT 0,
	status TEXT NOT NULL DEFAULT 'completed',
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	completed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_runs (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	filename TEXT NOT NULL,
	rows_total INTEGER NOT NULL DEFAULT 0,
	rows_imported INTEGER NOT NULL DEFAULT 0,
	rows_skipped INTEGER NOT NULL DEFAULT 0,
	rows_failed INTEGER NOT NULL DEFAULT 0,
	errors_json TEXT NOT NULL DEFAULT '[]',
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_views (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	tab TEXT NOT NULL DEFAULT 'overview',
	filters_json TEXT NOT NULL DEFAULT '{}',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL DEFAULT '',
	entity_type TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	action TEXT NOT NULL,
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	detail TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_site ON audit_events(site_id, created_at);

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
