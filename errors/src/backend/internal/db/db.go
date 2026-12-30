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
	platform TEXT NOT NULL DEFAULT 'web',
	environments_json TEXT NOT NULL DEFAULT '["production","staging"]',
	ingest_key_hash TEXT NOT NULL,
	ingest_key_prefix TEXT NOT NULL DEFAULT '',
	allowed_origins_json TEXT NOT NULL DEFAULT '[]',
	daily_quota INTEGER NOT NULL DEFAULT 50000,
	max_event_bytes INTEGER NOT NULL DEFAULT 65536,
	sample_rate_per_hour INTEGER NOT NULL DEFAULT 10,
	sample_retention_days INTEGER NOT NULL DEFAULT 14,
	hourly_retention_days INTEGER NOT NULL DEFAULT 90,
	alert_spike_threshold INTEGER NOT NULL DEFAULT 100,
	notify_dialog_id INTEGER NOT NULL DEFAULT 0,
	notify_dialog_name TEXT NOT NULL DEFAULT '',
	department_id INTEGER NOT NULL DEFAULT 0,
	owner_id INTEGER NOT NULL DEFAULT 0,
	owner_name TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_members (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	user_id INTEGER NOT NULL,
	user_name TEXT NOT NULL DEFAULT '',
	role TEXT NOT NULL DEFAULT 'developer',
	created_at TEXT NOT NULL,
	UNIQUE(project_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);

CREATE TABLE IF NOT EXISTS releases (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	version TEXT NOT NULL,
	deploy_seq INTEGER NOT NULL,
	environment TEXT NOT NULL DEFAULT 'production',
	artifact_id TEXT NOT NULL DEFAULT '',
	commit_sha TEXT NOT NULL DEFAULT '',
	notes TEXT NOT NULL DEFAULT '',
	owner_id INTEGER NOT NULL DEFAULT 0,
	owner_name TEXT NOT NULL DEFAULT '',
	deployed_at TEXT NOT NULL,
	created_at TEXT NOT NULL,
	UNIQUE(project_id, version),
	UNIQUE(project_id, deploy_seq)
);
CREATE INDEX IF NOT EXISTS idx_releases_project_seq ON releases(project_id, deploy_seq DESC);

CREATE TABLE IF NOT EXISTS artifact_maps (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	release_version TEXT NOT NULL,
	artifact_name TEXT NOT NULL DEFAULT '',
	minified_file TEXT NOT NULL,
	sourcemap_json TEXT NOT NULL,
	size_bytes INTEGER NOT NULL DEFAULT 0,
	uploaded_by INTEGER NOT NULL DEFAULT 0,
	uploaded_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	UNIQUE(project_id, release_version, minified_file)
);
CREATE INDEX IF NOT EXISTS idx_artifact_maps_lookup ON artifact_maps(project_id, release_version);

CREATE TABLE IF NOT EXISTS issues (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	short_code TEXT NOT NULL,
	fingerprint TEXT NOT NULL,
	error_type TEXT NOT NULL,
	error_code TEXT NOT NULL DEFAULT '',
	title TEXT NOT NULL,
	culprit TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'open',
	previous_status TEXT NOT NULL DEFAULT 'open',
	snoozed_until TEXT NOT NULL DEFAULT '',
	priority TEXT NOT NULL DEFAULT 'p2',
	environment TEXT NOT NULL DEFAULT 'production',
	assignee_id INTEGER NOT NULL DEFAULT 0,
	assignee_name TEXT NOT NULL DEFAULT '',
	fixed_release_id TEXT NOT NULL DEFAULT '',
	fixed_deploy_seq INTEGER NOT NULL DEFAULT 0,
	fixed_version TEXT NOT NULL DEFAULT '',
	event_count INTEGER NOT NULL DEFAULT 0,
	sample_count INTEGER NOT NULL DEFAULT 0,
	affected_users INTEGER NOT NULL DEFAULT 0,
	first_seen_at TEXT NOT NULL,
	last_seen_at TEXT NOT NULL,
	first_release TEXT NOT NULL DEFAULT '',
	last_release TEXT NOT NULL DEFAULT '',
	has_unversioned_events INTEGER NOT NULL DEFAULT 0,
	version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(project_id, short_code)
);
CREATE INDEX IF NOT EXISTS idx_issues_project_status ON issues(project_id, status, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_issues_project_fp ON issues(project_id, fingerprint);

CREATE TABLE IF NOT EXISTS fingerprint_map (
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	fingerprint TEXT NOT NULL,
	issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
	original_issue_title TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	PRIMARY KEY(project_id, fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_fp_map_issue ON fingerprint_map(issue_id);

CREATE TABLE IF NOT EXISTS event_dedup (
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	event_id TEXT NOT NULL,
	issue_id TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	PRIMARY KEY(project_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_dedup_created ON event_dedup(created_at);

CREATE TABLE IF NOT EXISTS issue_affected_users (
	issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
	user_hash TEXT NOT NULL,
	PRIMARY KEY(issue_id, user_hash)
);

CREATE TABLE IF NOT EXISTS event_samples (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
	event_id TEXT NOT NULL,
	environment TEXT NOT NULL DEFAULT 'production',
	release_version TEXT NOT NULL DEFAULT '',
	deploy_seq INTEGER NOT NULL DEFAULT 0,
	artifact_id TEXT NOT NULL DEFAULT '',
	error_type TEXT NOT NULL,
	error_code TEXT NOT NULL DEFAULT '',
	message TEXT NOT NULL,
	frames_json TEXT NOT NULL DEFAULT '[]',
	user_hash TEXT NOT NULL DEFAULT '',
	safe_tags_json TEXT NOT NULL DEFAULT '{}',
	safe_context_json TEXT NOT NULL DEFAULT '{}',
	raw_redacted_json TEXT NOT NULL DEFAULT '{}',
	sourcemap_applied INTEGER NOT NULL DEFAULT 0,
	bucket_hour TEXT NOT NULL,
	occurred_at TEXT NOT NULL,
	ingested_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_samples_issue_time ON event_samples(issue_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_samples_issue_hour ON event_samples(issue_id, bucket_hour);
CREATE INDEX IF NOT EXISTS idx_samples_project_time ON event_samples(project_id, ingested_at);

CREATE TABLE IF NOT EXISTS hourly_counts (
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
	environment TEXT NOT NULL DEFAULT 'production',
	release_version TEXT NOT NULL DEFAULT '',
	deploy_seq INTEGER NOT NULL DEFAULT 0,
	bucket_hour TEXT NOT NULL,
	event_count INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY(project_id, issue_id, environment, release_version, bucket_hour)
);
CREATE INDEX IF NOT EXISTS idx_hourly_project_hour ON hourly_counts(project_id, bucket_hour);
CREATE INDEX IF NOT EXISTS idx_hourly_issue_hour ON hourly_counts(issue_id, bucket_hour);

CREATE TABLE IF NOT EXISTS issue_actions (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
	action TEXT NOT NULL,
	prev_status TEXT NOT NULL DEFAULT '',
	next_status TEXT NOT NULL DEFAULT '',
	detail TEXT NOT NULL DEFAULT '',
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_issue_actions_issue ON issue_actions(issue_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ignore_rules (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	match_field TEXT NOT NULL,
	pattern TEXT NOT NULL,
	enabled INTEGER NOT NULL DEFAULT 1,
	hit_count INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ignore_rules_project ON ignore_rules(project_id, enabled);

CREATE TABLE IF NOT EXISTS ingest_daily_stats (
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	day_utc TEXT NOT NULL,
	accepted_count INTEGER NOT NULL DEFAULT 0,
	sampled_count INTEGER NOT NULL DEFAULT 0,
	deduped_count INTEGER NOT NULL DEFAULT 0,
	rejected_count INTEGER NOT NULL DEFAULT 0,
	ignored_count INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY(project_id, day_utc)
);

CREATE TABLE IF NOT EXISTS retention_runs (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
	deleted_samples INTEGER NOT NULL DEFAULT 0,
	deleted_hourly INTEGER NOT NULL DEFAULT 0,
	deleted_dedup INTEGER NOT NULL DEFAULT 0,
	samples_cutoff TEXT NOT NULL DEFAULT '',
	hourly_cutoff TEXT NOT NULL DEFAULT '',
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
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
CREATE INDEX IF NOT EXISTS idx_audit_project ON audit_events(project_id, created_at DESC);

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
