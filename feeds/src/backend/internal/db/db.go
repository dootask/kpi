package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

const schemaVersion = 1

func Open(dataDir string) (*sql.DB, error) {
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, fmt.Errorf("create data dir: %w", err)
	}
	dbPath := filepath.Join(dataDir, "feeds.db")
	return OpenPath(dbPath)
}

func OpenPath(dbPath string) (*sql.DB, error) {
	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)", dbPath)
	sqlDB, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)

	if err := sqlDB.Ping(); err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}
	if err := migrate(sqlDB); err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("migrate sqlite: %w", err)
	}
	return sqlDB, nil
}

func migrate(sqlDB *sql.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS schema_migrations (
			version INTEGER PRIMARY KEY,
			applied_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS channels (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			name TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			visibility TEXT NOT NULL DEFAULT 'team',
			owner_user_id INTEGER NOT NULL DEFAULT 0,
			department_id INTEGER NOT NULL DEFAULT 0,
			department_name TEXT NOT NULL DEFAULT '',
			editor_ids_json TEXT NOT NULL DEFAULT '[]',
			target_group_id INTEGER NOT NULL DEFAULT 0,
			target_group_name TEXT NOT NULL DEFAULT '',
			quiet_start TEXT NOT NULL DEFAULT '22:00',
			quiet_end TEXT NOT NULL DEFAULT '08:00',
			timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
			max_pushes_per_day INTEGER NOT NULL DEFAULT 20,
			is_template INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'active',
			version INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_channels_visibility ON channels(visibility, status, owner_user_id);`,
		`CREATE TABLE IF NOT EXISTS sources (
			id TEXT PRIMARY KEY,
			channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
			scope TEXT NOT NULL DEFAULT 'public_team',
			owner_user_id INTEGER NOT NULL DEFAULT 0,
			title TEXT NOT NULL,
			feed_url TEXT NOT NULL,
			site_url TEXT NOT NULL DEFAULT '',
			feed_type TEXT NOT NULL DEFAULT 'rss',
			language TEXT NOT NULL DEFAULT 'zh',
			tags_json TEXT NOT NULL DEFAULT '[]',
			poll_interval_min INTEGER NOT NULL DEFAULT 30,
			status TEXT NOT NULL DEFAULT 'pending',
			enabled INTEGER NOT NULL DEFAULT 1,
			etag TEXT NOT NULL DEFAULT '',
			last_modified TEXT NOT NULL DEFAULT '',
			consecutive_failures INTEGER NOT NULL DEFAULT 0,
			backoff_until TEXT NOT NULL DEFAULT '',
			next_fetch_at TEXT NOT NULL DEFAULT '',
			last_fetched_at TEXT NOT NULL DEFAULT '',
			last_success_at TEXT NOT NULL DEFAULT '',
			last_error TEXT NOT NULL DEFAULT '',
			last_http_status INTEGER NOT NULL DEFAULT 0,
			recovery_baseline_at TEXT NOT NULL DEFAULT '',
			total_entries INTEGER NOT NULL DEFAULT 0,
			version INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(channel_id, feed_url)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_sources_channel ON sources(channel_id, status, enabled);`,
		`CREATE INDEX IF NOT EXISTS idx_sources_scope_owner ON sources(scope, owner_user_id);`,
		`CREATE INDEX IF NOT EXISTS idx_sources_next_fetch ON sources(enabled, status, next_fetch_at);`,
		`CREATE TABLE IF NOT EXISTS subscriptions (
			id TEXT PRIMARY KEY,
			user_id INTEGER NOT NULL,
			source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
			channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
			folder_name TEXT NOT NULL DEFAULT '',
			muted INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			UNIQUE(user_id, source_id)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id, channel_id);`,
		`CREATE TABLE IF NOT EXISTS clusters (
			id TEXT PRIMARY KEY,
			channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
			fingerprint TEXT NOT NULL,
			canonical_title TEXT NOT NULL,
			canonical_url TEXT NOT NULL DEFAULT '',
			primary_entry_id TEXT NOT NULL DEFAULT '',
			source_count INTEGER NOT NULL DEFAULT 1,
			first_seen_at TEXT NOT NULL,
			last_seen_at TEXT NOT NULL,
			group_pushed_at TEXT NOT NULL DEFAULT '',
			group_push_count INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(channel_id, fingerprint)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_clusters_channel ON clusters(channel_id, last_seen_at DESC);`,
		`CREATE TABLE IF NOT EXISTS entries (
			id TEXT PRIMARY KEY,
			source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
			channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
			cluster_id TEXT NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
			guid TEXT NOT NULL DEFAULT '',
			canonical_url TEXT NOT NULL DEFAULT '',
			content_hash TEXT NOT NULL DEFAULT '',
			title TEXT NOT NULL,
			author TEXT NOT NULL DEFAULT '',
			summary_text TEXT NOT NULL DEFAULT '',
			sanitized_html TEXT NOT NULL DEFAULT '',
			language TEXT NOT NULL DEFAULT 'zh',
			published_at TEXT NOT NULL,
			fetched_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			revision_count INTEGER NOT NULL DEFAULT 0,
			revision_diff_json TEXT NOT NULL DEFAULT '',
			is_historical_recovery INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_entries_channel_pub ON entries(channel_id, published_at DESC);`,
		`CREATE INDEX IF NOT EXISTS idx_entries_source_pub ON entries(source_id, published_at DESC);`,
		`CREATE INDEX IF NOT EXISTS idx_entries_source_guid ON entries(source_id, guid);`,
		`CREATE INDEX IF NOT EXISTS idx_entries_source_url ON entries(source_id, canonical_url);`,
		`CREATE INDEX IF NOT EXISTS idx_entries_cluster ON entries(cluster_id, published_at ASC);`,
		`CREATE TABLE IF NOT EXISTS read_marks (
			user_id INTEGER NOT NULL,
			entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
			is_read INTEGER NOT NULL DEFAULT 0,
			is_starred INTEGER NOT NULL DEFAULT 0,
			note TEXT NOT NULL DEFAULT '',
			read_at TEXT NOT NULL DEFAULT '',
			starred_at TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL,
			PRIMARY KEY(user_id, entry_id)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_read_marks_user_star ON read_marks(user_id, is_starred);`,
		`CREATE TABLE IF NOT EXISTS triage (
			id TEXT PRIMARY KEY,
			entry_id TEXT NOT NULL UNIQUE REFERENCES entries(id) ON DELETE CASCADE,
			cluster_id TEXT NOT NULL,
			channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
			status TEXT NOT NULL DEFAULT 'pending',
			assignee_id INTEGER NOT NULL DEFAULT 0,
			assignee_name TEXT NOT NULL DEFAULT '',
			assignee_avatar TEXT NOT NULL DEFAULT '',
			priority TEXT NOT NULL DEFAULT 'normal',
			note TEXT NOT NULL DEFAULT '',
			linked_task_id INTEGER NOT NULL DEFAULT 0,
			linked_task_name TEXT NOT NULL DEFAULT '',
			approved_for_public INTEGER NOT NULL DEFAULT 0,
			approved_title TEXT NOT NULL DEFAULT '',
			approved_by INTEGER NOT NULL DEFAULT 0,
			approved_by_name TEXT NOT NULL DEFAULT '',
			approved_at TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			updated_by INTEGER NOT NULL DEFAULT 0,
			updated_by_name TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_triage_channel_status ON triage(channel_id, status, updated_at DESC);`,
		`CREATE INDEX IF NOT EXISTS idx_triage_public ON triage(channel_id, approved_for_public, approved_at DESC);`,
		`CREATE TABLE IF NOT EXISTS filter_rules (
			id TEXT PRIMARY KEY,
			channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
			name TEXT NOT NULL,
			enabled INTEGER NOT NULL DEFAULT 1,
			priority TEXT NOT NULL DEFAULT 'normal',
			action TEXT NOT NULL DEFAULT 'digest',
			keywords_json TEXT NOT NULL DEFAULT '[]',
			phrases_json TEXT NOT NULL DEFAULT '[]',
			exclude_words_json TEXT NOT NULL DEFAULT '[]',
			languages_json TEXT NOT NULL DEFAULT '[]',
			source_ids_json TEXT NOT NULL DEFAULT '[]',
			target_group_id INTEGER NOT NULL DEFAULT 0,
			target_group_name TEXT NOT NULL DEFAULT '',
			quiet_start TEXT NOT NULL DEFAULT '',
			quiet_end TEXT NOT NULL DEFAULT '',
			max_daily_pushes INTEGER NOT NULL DEFAULT 20,
			version INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_filter_rules_channel ON filter_rules(channel_id, enabled);`,
		`CREATE TABLE IF NOT EXISTS digest_runs (
			id TEXT PRIMARY KEY,
			channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
			title TEXT NOT NULL,
			mode TEXT NOT NULL DEFAULT 'daily',
			status TEXT NOT NULL DEFAULT 'draft',
			summary_markdown TEXT NOT NULL DEFAULT '',
			entry_ids_json TEXT NOT NULL DEFAULT '[]',
			cluster_ids_json TEXT NOT NULL DEFAULT '[]',
			target_group_id INTEGER NOT NULL DEFAULT 0,
			target_group_name TEXT NOT NULL DEFAULT '',
			pushed_count INTEGER NOT NULL DEFAULT 0,
			suppressed_reason TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			sent_at TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_digest_runs_channel ON digest_runs(channel_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS share_grants (
			id TEXT PRIMARY KEY,
			channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
			name TEXT NOT NULL,
			token_hash TEXT NOT NULL UNIQUE,
			token_preview TEXT NOT NULL,
			raw_token TEXT NOT NULL DEFAULT '',
			passcode_hash TEXT NOT NULL DEFAULT '',
			allowed_origins TEXT NOT NULL DEFAULT '',
			max_uses INTEGER NOT NULL DEFAULT 0,
			use_count INTEGER NOT NULL DEFAULT 0,
			expires_at TEXT NOT NULL DEFAULT '',
			revoked_at TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			last_used_at TEXT NOT NULL DEFAULT ''
		);`,
		`CREATE INDEX IF NOT EXISTS idx_share_grants_channel ON share_grants(channel_id, revoked_at);`,
		`CREATE TABLE IF NOT EXISTS outbox_events (
			id TEXT PRIMARY KEY,
			channel_id TEXT NOT NULL,
			event_type TEXT NOT NULL,
			dedup_key TEXT NOT NULL UNIQUE,
			recipient_key TEXT NOT NULL,
			channel TEXT NOT NULL,
			payload_json TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'pending',
			attempts INTEGER NOT NULL DEFAULT 0,
			next_retry_at TEXT NOT NULL DEFAULT '',
			last_error TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox_events(status, next_retry_at);`,
		`CREATE TABLE IF NOT EXISTS idempotency_keys (
			key TEXT NOT NULL,
			scope TEXT NOT NULL,
			request_hash TEXT NOT NULL,
			response_status INTEGER NOT NULL,
			response_body TEXT NOT NULL,
			created_at TEXT NOT NULL,
			PRIMARY KEY(key, scope)
		);`,
		`CREATE TABLE IF NOT EXISTS audit_events (
			id TEXT PRIMARY KEY,
			scope_id TEXT NOT NULL,
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			action TEXT NOT NULL,
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			before_json TEXT NOT NULL DEFAULT '',
			after_json TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL DEFAULT '',
			source TEXT NOT NULL DEFAULT 'ui',
			request_id TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_audit_scope_created ON audit_events(scope_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS saved_views (
			id TEXT PRIMARY KEY,
			user_id INTEGER NOT NULL,
			tab TEXT NOT NULL,
			name TEXT NOT NULL,
			filter_json TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_saved_views_user ON saved_views(user_id, tab);`,
	}

	for _, s := range stmts {
		if _, err := sqlDB.Exec(s); err != nil {
			return fmt.Errorf("exec schema stmt: %w", err)
		}
	}

	_, err := sqlDB.Exec(
		`INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (?, datetime('now'))`,
		schemaVersion,
	)
	return err
}
