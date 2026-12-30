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
	dbPath := filepath.Join(dataDir, "queue.db")
	return OpenPath(dbPath)
}

func OpenPath(dbPath string) (*sql.DB, error) {
	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)", dbPath)
	sqlDB, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	// Single open connection serializes write transactions cleanly inside Go without SQLITE_BUSY races.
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
		`CREATE TABLE IF NOT EXISTS sites (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			name TEXT NOT NULL,
			department_id INTEGER NOT NULL DEFAULT 0,
			department_name TEXT NOT NULL DEFAULT '',
			timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
			open_time TEXT NOT NULL DEFAULT '09:00',
			close_time TEXT NOT NULL DEFAULT '18:00',
			lunch_start TEXT NOT NULL DEFAULT '12:00',
			lunch_end TEXT NOT NULL DEFAULT '13:30',
			holidays_json TEXT NOT NULL DEFAULT '[]',
			allow_remote_take INTEGER NOT NULL DEFAULT 0,
			max_waiting_total INTEGER NOT NULL DEFAULT 200,
			priority_ratio_normal INTEGER NOT NULL DEFAULT 3,
			priority_ratio_vip INTEGER NOT NULL DEFAULT 1,
			max_priority_per_day INTEGER NOT NULL DEFAULT 40,
			long_wait_boost_min INTEGER NOT NULL DEFAULT 30,
			missed_grace_min INTEGER NOT NULL DEFAULT 15,
			take_rate_limit_per_min INTEGER NOT NULL DEFAULT 20,
			take_daily_limit INTEGER NOT NULL DEFAULT 1000,
			dynamic_passcode_enabled INTEGER NOT NULL DEFAULT 0,
			dynamic_passcode TEXT NOT NULL DEFAULT '',
			support_group_id INTEGER NOT NULL DEFAULT 0,
			support_group_name TEXT NOT NULL DEFAULT '',
			manager_ids_json TEXT NOT NULL DEFAULT '[]',
			lobby_manager_ids_json TEXT NOT NULL DEFAULT '[]',
			is_template INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'active',
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS service_days (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
			service_date TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'open',
			opened_at TEXT NOT NULL,
			closed_at TEXT NOT NULL DEFAULT '',
			handover_note TEXT NOT NULL DEFAULT '',
			handover_by TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			UNIQUE(site_id, service_date)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_service_days_site_date ON service_days(site_id, service_date DESC);`,
		`CREATE TABLE IF NOT EXISTS queues (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			prefix TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			stop_issue_time TEXT NOT NULL DEFAULT '17:30',
			max_waiting INTEGER NOT NULL DEFAULT 100,
			priority_enabled INTEGER NOT NULL DEFAULT 1,
			priority_ratio_normal INTEGER NOT NULL DEFAULT 3,
			priority_ratio_vip INTEGER NOT NULL DEFAULT 1,
			max_priority_daily INTEGER NOT NULL DEFAULT 30,
			avg_service_sec_default INTEGER NOT NULL DEFAULT 300,
			is_active INTEGER NOT NULL DEFAULT 1,
			sort_order INTEGER NOT NULL DEFAULT 0,
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(site_id, prefix),
			UNIQUE(site_id, code)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_queues_site ON queues(site_id, sort_order, code);`,
		`CREATE TABLE IF NOT EXISTS queue_sequences (
			site_id TEXT NOT NULL,
			service_day_id TEXT NOT NULL REFERENCES service_days(id) ON DELETE CASCADE,
			queue_id TEXT NOT NULL REFERENCES queues(id) ON DELETE CASCADE,
			next_seq INTEGER NOT NULL DEFAULT 1,
			normal_since_priority INTEGER NOT NULL DEFAULT 0,
			priority_used_today INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY(site_id, service_day_id, queue_id)
		);`,
		`CREATE TABLE IF NOT EXISTS windows (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			zone TEXT NOT NULL DEFAULT '大厅主区',
			skill_queue_ids_json TEXT NOT NULL DEFAULT '[]',
			clerk_user_id INTEGER NOT NULL DEFAULT 0,
			clerk_name TEXT NOT NULL DEFAULT '',
			clerk_avatar TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'open',
			pause_reason TEXT NOT NULL DEFAULT '',
			current_ticket_id TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(site_id, code)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_windows_site ON windows(site_id, status, code);`,
		`CREATE TABLE IF NOT EXISTS tickets (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
			service_day_id TEXT NOT NULL REFERENCES service_days(id) ON DELETE CASCADE,
			service_date TEXT NOT NULL,
			queue_id TEXT NOT NULL REFERENCES queues(id) ON DELETE CASCADE,
			ticket_no TEXT NOT NULL,
			seq_num INTEGER NOT NULL,
			source TEXT NOT NULL DEFAULT 'desk',
			priority TEXT NOT NULL DEFAULT 'normal',
			priority_reason TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'waiting',
			device_key TEXT NOT NULL DEFAULT '',
			customer_tag TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			called_window_id TEXT NOT NULL DEFAULT '',
			called_by INTEGER NOT NULL DEFAULT 0,
			call_count INTEGER NOT NULL DEFAULT 0,
			parent_ticket_id TEXT NOT NULL DEFAULT '',
			public_token TEXT NOT NULL DEFAULT '',
			public_token_hash TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			called_at TEXT NOT NULL DEFAULT '',
			serving_at TEXT NOT NULL DEFAULT '',
			completed_at TEXT NOT NULL DEFAULT '',
			missed_at TEXT NOT NULL DEFAULT '',
			cancelled_at TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL,
			version INTEGER NOT NULL DEFAULT 1,
			UNIQUE(site_id, service_day_id, queue_id, seq_num)
		);`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_window_active ON tickets(called_window_id) WHERE called_window_id != '' AND status IN ('called', 'serving');`,
		`CREATE INDEX IF NOT EXISTS idx_tickets_site_day_status ON tickets(site_id, service_day_id, status, created_at);`,
		`CREATE INDEX IF NOT EXISTS idx_tickets_queue_status ON tickets(queue_id, status, created_at);`,
		`CREATE INDEX IF NOT EXISTS idx_tickets_public_hash ON tickets(public_token_hash);`,
		`CREATE INDEX IF NOT EXISTS idx_tickets_device ON tickets(site_id, service_day_id, queue_id, device_key, status);`,
		`CREATE TABLE IF NOT EXISTS call_events (
			seq INTEGER PRIMARY KEY AUTOINCREMENT,
			site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
			service_day_id TEXT NOT NULL,
			ticket_id TEXT NOT NULL DEFAULT '',
			ticket_no TEXT NOT NULL DEFAULT '',
			queue_id TEXT NOT NULL DEFAULT '',
			queue_name TEXT NOT NULL DEFAULT '',
			window_id TEXT NOT NULL DEFAULT '',
			window_name TEXT NOT NULL DEFAULT '',
			zone TEXT NOT NULL DEFAULT '',
			event_type TEXT NOT NULL,
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_call_events_site_seq ON call_events(site_id, seq);`,
		`CREATE TABLE IF NOT EXISTS screen_grants (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
			grant_type TEXT NOT NULL DEFAULT 'screen',
			name TEXT NOT NULL,
			zone TEXT NOT NULL DEFAULT '',
			token_hash TEXT NOT NULL UNIQUE,
			token_preview TEXT NOT NULL,
			raw_token TEXT NOT NULL DEFAULT '',
			passcode_hash TEXT NOT NULL DEFAULT '',
			allowed_origins TEXT NOT NULL DEFAULT '',
			expires_at TEXT NOT NULL DEFAULT '',
			revoked_at TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			last_used_at TEXT NOT NULL DEFAULT ''
		);`,
		`CREATE INDEX IF NOT EXISTS idx_screen_grants_site ON screen_grants(site_id, grant_type);`,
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
			site_id TEXT NOT NULL,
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
		`CREATE INDEX IF NOT EXISTS idx_audit_site_created ON audit_events(site_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS outbox_events (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL,
			event_type TEXT NOT NULL,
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
		`CREATE TABLE IF NOT EXISTS saved_views (
			id TEXT PRIMARY KEY,
			user_id INTEGER NOT NULL,
			site_id TEXT NOT NULL,
			tab TEXT NOT NULL,
			name TEXT NOT NULL,
			filter_json TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_saved_views_user ON saved_views(user_id, site_id, tab);`,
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
