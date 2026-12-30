package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

func Open(dbPath string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create db dir: %w", err)
	}
	dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)&_pragma=busy_timeout(5000)&_pragma=synchronous(NORMAL)", dbPath)
	database, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)

	if err := database.Ping(); err != nil {
		database.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}

	pragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA foreign_keys = ON;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA synchronous = NORMAL;",
	}
	for _, p := range pragmas {
		if _, err := database.Exec(p); err != nil {
			database.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	if err := migrate(database); err != nil {
		database.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return database, nil
}

func JournalMode(database *sql.DB) string {
	var mode string
	if err := database.QueryRow("PRAGMA journal_mode;").Scan(&mode); err != nil {
		return "unknown"
	}
	return mode
}

func migrate(database *sql.DB) error {
	schema := `
CREATE TABLE IF NOT EXISTS submittals (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	submittal_no TEXT NOT NULL UNIQUE,
	source_key TEXT NOT NULL DEFAULT '',
	title TEXT NOT NULL,
	project_code TEXT NOT NULL,
	project_name TEXT NOT NULL,
	project_timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
	submittal_type TEXT NOT NULL,
	discipline TEXT NOT NULL,
	spec_section TEXT NOT NULL DEFAULT '',
	specification TEXT NOT NULL DEFAULT '',
	supplier TEXT NOT NULL DEFAULT '',
	drawing_ref TEXT NOT NULL DEFAULT '',
	drawing_status TEXT NOT NULL DEFAULT 'active',
	applicable_zones TEXT NOT NULL DEFAULT '',
	planned_use_date TEXT NOT NULL DEFAULT '',
	deviation_notes TEXT NOT NULL DEFAULT '',
	current_revision_id INTEGER NOT NULL DEFAULT 0,
	current_revision_no INTEGER NOT NULL DEFAULT 1,
	current_revision_code TEXT NOT NULL DEFAULT 'R1',
	status TEXT NOT NULL DEFAULT 'draft',
	formal_round_count INTEGER NOT NULL DEFAULT 0,
	due_date TEXT NOT NULL DEFAULT '',
	workday_clock_days REAL NOT NULL DEFAULT 0,
	clock_started_at TEXT NOT NULL DEFAULT '',
	clock_paused_at TEXT NOT NULL DEFAULT '',
	clock_pause_reason TEXT NOT NULL DEFAULT '',
	clock_paused_days REAL NOT NULL DEFAULT 0,
	submitter_id INTEGER NOT NULL DEFAULT 0,
	submitter_name TEXT NOT NULL DEFAULT '',
	document_controller_id INTEGER NOT NULL DEFAULT 0,
	document_controller_name TEXT NOT NULL DEFAULT '',
	external_ref_system TEXT NOT NULL DEFAULT '',
	external_ref_no TEXT NOT NULL DEFAULT '',
	external_ref_version TEXT NOT NULL DEFAULT '',
	version INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submittal_revisions (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_no INTEGER NOT NULL,
	revision_code TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'draft',
	summary TEXT NOT NULL DEFAULT '',
	deviation_notes TEXT NOT NULL DEFAULT '',
	drawing_ref TEXT NOT NULL DEFAULT '',
	drawing_status TEXT NOT NULL DEFAULT 'active',
	applicable_zones TEXT NOT NULL DEFAULT '',
	package_sha256 TEXT NOT NULL DEFAULT '',
	package_file_path TEXT NOT NULL DEFAULT '',
	precheck_passed INTEGER NOT NULL DEFAULT 0,
	precheck_notes TEXT NOT NULL DEFAULT '',
	precheck_by INTEGER NOT NULL DEFAULT 0,
	precheck_by_name TEXT NOT NULL DEFAULT '',
	precheck_at TEXT NOT NULL DEFAULT '',
	submitted_at TEXT NOT NULL DEFAULT '',
	approved_at TEXT NOT NULL DEFAULT '',
	distributed_at TEXT NOT NULL DEFAULT '',
	superseded_at TEXT NOT NULL DEFAULT '',
	superseded_by_revision_id INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE(submittal_id, revision_no)
);

CREATE TABLE IF NOT EXISTS review_routes (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_id INTEGER NOT NULL REFERENCES submittal_revisions(id) ON DELETE CASCADE,
	name TEXT NOT NULL DEFAULT '',
	mode TEXT NOT NULL DEFAULT 'hybrid',
	parallel_threshold INTEGER NOT NULL DEFAULT 0,
	status TEXT NOT NULL DEFAULT 'pending',
	started_at TEXT NOT NULL DEFAULT '',
	completed_at TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS review_steps (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	route_id INTEGER NOT NULL REFERENCES review_routes(id) ON DELETE CASCADE,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_id INTEGER NOT NULL REFERENCES submittal_revisions(id) ON DELETE CASCADE,
	step_order INTEGER NOT NULL,
	step_mode TEXT NOT NULL DEFAULT 'serial',
	role_name TEXT NOT NULL DEFAULT 'supervisor',
	reviewer_id INTEGER NOT NULL DEFAULT 0,
	reviewer_name TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'pending',
	decision TEXT NOT NULL DEFAULT '',
	decision_notes TEXT NOT NULL DEFAULT '',
	decided_at TEXT NOT NULL DEFAULT '',
	due_date TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_files (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_id INTEGER NOT NULL REFERENCES submittal_revisions(id) ON DELETE CASCADE,
	file_category TEXT NOT NULL DEFAULT 'submittal_doc',
	original_name TEXT NOT NULL,
	stored_path TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	size_bytes INTEGER NOT NULL DEFAULT 0,
	page_count INTEGER NOT NULL DEFAULT 1,
	sha256 TEXT NOT NULL,
	is_superseded INTEGER NOT NULL DEFAULT 0,
	uploaded_by INTEGER NOT NULL DEFAULT 0,
	uploaded_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS comments (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_id INTEGER NOT NULL REFERENCES submittal_revisions(id) ON DELETE CASCADE,
	review_step_id INTEGER NOT NULL DEFAULT 0,
	document_file_id INTEGER NOT NULL DEFAULT 0,
	page_number INTEGER NOT NULL DEFAULT 1,
	category TEXT NOT NULL DEFAULT 'clarification',
	content TEXT NOT NULL,
	author_id INTEGER NOT NULL DEFAULT 0,
	author_name TEXT NOT NULL DEFAULT '',
	resolved INTEGER NOT NULL DEFAULT 0,
	resolution_note TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conditions (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_id INTEGER NOT NULL REFERENCES submittal_revisions(id) ON DELETE CASCADE,
	review_step_id INTEGER NOT NULL DEFAULT 0,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	owner_id INTEGER NOT NULL DEFAULT 0,
	owner_name TEXT NOT NULL DEFAULT '',
	due_date TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'open',
	evidence_file_id INTEGER NOT NULL DEFAULT 0,
	field_record_ref TEXT NOT NULL DEFAULT '',
	closure_notes TEXT NOT NULL DEFAULT '',
	closed_by INTEGER NOT NULL DEFAULT 0,
	closed_by_name TEXT NOT NULL DEFAULT '',
	closed_at TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS distribution_sets (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_id INTEGER NOT NULL REFERENCES submittal_revisions(id) ON DELETE CASCADE,
	revision_code TEXT NOT NULL,
	watermark_text TEXT NOT NULL,
	package_sha256 TEXT NOT NULL,
	package_path TEXT NOT NULL,
	recipient_scope TEXT NOT NULL DEFAULT '',
	recipients_json TEXT NOT NULL DEFAULT '[]',
	distributed_by INTEGER NOT NULL DEFAULT 0,
	distributed_by_name TEXT NOT NULL DEFAULT '',
	distributed_at TEXT NOT NULL,
	expires_at TEXT NOT NULL DEFAULT '',
	is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS acknowledgements (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	distribution_set_id INTEGER NOT NULL REFERENCES distribution_sets(id) ON DELETE CASCADE,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_id INTEGER NOT NULL REFERENCES submittal_revisions(id) ON DELETE CASCADE,
	recipient_id INTEGER NOT NULL DEFAULT 0,
	recipient_name TEXT NOT NULL,
	recipient_org TEXT NOT NULL DEFAULT '',
	project_code TEXT NOT NULL DEFAULT '',
	acknowledged_at TEXT NOT NULL,
	device_info TEXT NOT NULL DEFAULT '',
	notes TEXT NOT NULL DEFAULT '',
	UNIQUE(distribution_set_id, recipient_id, recipient_name)
);

CREATE TABLE IF NOT EXISTS review_events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_id INTEGER NOT NULL DEFAULT 0,
	event_type TEXT NOT NULL,
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	summary TEXT NOT NULL,
	payload_json TEXT NOT NULL DEFAULT '{}',
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
	key TEXT NOT NULL,
	method TEXT NOT NULL,
	path TEXT NOT NULL,
	actor_id INTEGER NOT NULL DEFAULT 0,
	status_code INTEGER NOT NULL,
	response_json TEXT NOT NULL,
	created_at TEXT NOT NULL,
	PRIMARY KEY(key, method, path, actor_id)
);

CREATE TABLE IF NOT EXISTS share_links (
	token TEXT PRIMARY KEY,
	submittal_id INTEGER NOT NULL REFERENCES submittals(id) ON DELETE CASCADE,
	revision_id INTEGER NOT NULL DEFAULT 0,
	project_code TEXT NOT NULL,
	recipient_label TEXT NOT NULL DEFAULT '',
	expires_at TEXT NOT NULL,
	revoked INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbox_events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	topic TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'pending',
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_submittals_project_status ON submittals(project_code, status);
CREATE INDEX IF NOT EXISTS idx_submittals_discipline_type ON submittals(discipline, submittal_type);
CREATE INDEX IF NOT EXISTS idx_revisions_submittal ON submittal_revisions(submittal_id, revision_no);
CREATE INDEX IF NOT EXISTS idx_steps_revision_order ON review_steps(revision_id, step_order);
CREATE INDEX IF NOT EXISTS idx_comments_revision ON comments(revision_id);
CREATE INDEX IF NOT EXISTS idx_conditions_revision ON conditions(revision_id, status);
CREATE INDEX IF NOT EXISTS idx_files_revision ON document_files(revision_id);
CREATE INDEX IF NOT EXISTS idx_dist_submittal ON distribution_sets(submittal_id, is_active);
CREATE INDEX IF NOT EXISTS idx_ack_dist ON acknowledgements(distribution_set_id);
CREATE INDEX IF NOT EXISTS idx_events_submittal ON review_events(submittal_id, id DESC);
`
	_, err := database.Exec(schema)
	return err
}
