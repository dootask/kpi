package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

func Open(dataDir string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Join(dataDir, "blobs"), 0o755); err != nil {
		return nil, fmt.Errorf("create blobs dir: %w", err)
	}
	if err := os.MkdirAll(filepath.Join(dataDir, "uploads"), 0o755); err != nil {
		return nil, fmt.Errorf("create uploads dir: %w", err)
	}
	dbPath := filepath.Join(dataDir, "proof.db")
	dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)", dbPath)
	sqlDB, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)
	if err := migrate(sqlDB); err != nil {
		_ = sqlDB.Close()
		return nil, err
	}
	return sqlDB, nil
}

func migrate(sqlDB *sql.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS projects (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			name TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			owner_id INTEGER NOT NULL,
			owner_name TEXT NOT NULL DEFAULT '',
			department_ids_json TEXT NOT NULL DEFAULT '[]',
			watermark_enabled INTEGER NOT NULL DEFAULT 1,
			watermark_text TEXT NOT NULL DEFAULT '',
			download_policy TEXT NOT NULL DEFAULT 'internal_only',
			storage_quota_mb INTEGER NOT NULL DEFAULT 2048,
			status TEXT NOT NULL DEFAULT 'active',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS project_members (
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			user_id INTEGER NOT NULL,
			role TEXT NOT NULL,
			nickname TEXT NOT NULL DEFAULT '',
			avatar TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			PRIMARY KEY (project_id, user_id)
		);`,
		`CREATE TABLE IF NOT EXISTS folders (
			id TEXT PRIMARY KEY,
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			parent_id TEXT NOT NULL DEFAULT '',
			name TEXT NOT NULL,
			sort_order INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_folders_project ON folders(project_id);`,
		`CREATE TABLE IF NOT EXISTS assets (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			folder_id TEXT NOT NULL DEFAULT '',
			name TEXT NOT NULL,
			normalized_name TEXT NOT NULL DEFAULT '',
			media_kind TEXT NOT NULL,
			latest_version_num INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'ready',
			created_by INTEGER NOT NULL,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_assets_project_status ON assets(project_id, status, updated_at);`,
		`CREATE TABLE IF NOT EXISTS versions (
			id TEXT PRIMARY KEY,
			asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
			version_num INTEGER NOT NULL,
			upload_session_id TEXT,
			file_key TEXT NOT NULL,
			original_filename TEXT NOT NULL,
			mime_type TEXT NOT NULL,
			media_kind TEXT NOT NULL,
			size_bytes INTEGER NOT NULL,
			sha256 TEXT NOT NULL,
			width INTEGER NOT NULL DEFAULT 0,
			height INTEGER NOT NULL DEFAULT 0,
			duration_ms INTEGER NOT NULL DEFAULT 0,
			page_count INTEGER NOT NULL DEFAULT 1,
			pdf_meta_json TEXT NOT NULL DEFAULT '[]',
			status TEXT NOT NULL DEFAULT 'ready',
			uploaded_by INTEGER NOT NULL,
			uploaded_by_name TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			UNIQUE(asset_id, version_num)
		);`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_versions_upload_session ON versions(upload_session_id) WHERE upload_session_id IS NOT NULL AND upload_session_id != '';`,
		`CREATE INDEX IF NOT EXISTS idx_versions_asset ON versions(asset_id, version_num DESC);`,
		`CREATE TABLE IF NOT EXISTS upload_sessions (
			id TEXT PRIMARY KEY,
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			folder_id TEXT NOT NULL DEFAULT '',
			asset_id TEXT NOT NULL DEFAULT '',
			suggested_asset_id TEXT NOT NULL DEFAULT '',
			filename TEXT NOT NULL,
			mime_type TEXT NOT NULL,
			media_kind TEXT NOT NULL,
			total_size INTEGER NOT NULL,
			chunk_size INTEGER NOT NULL,
			total_chunks INTEGER NOT NULL,
			received_chunks_json TEXT NOT NULL DEFAULT '[]',
			expected_sha256 TEXT NOT NULL DEFAULT '',
			temp_path TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'open',
			completed_version_id TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL,
			created_at TEXT NOT NULL,
			expires_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS round_templates (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			stages_json TEXT NOT NULL DEFAULT '[]',
			is_active INTEGER NOT NULL DEFAULT 1,
			version INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS review_rounds (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
			version_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
			version_num INTEGER NOT NULL,
			name TEXT NOT NULL,
			stage TEXT NOT NULL DEFAULT 'internal',
			stage_order INTEGER NOT NULL DEFAULT 1,
			due_at TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'in_review',
			external_summary TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_rounds_project_status ON review_rounds(project_id, status, updated_at);`,
		`CREATE INDEX IF NOT EXISTS idx_rounds_version ON review_rounds(version_id);`,
		`CREATE TABLE IF NOT EXISTS reviewers (
			id TEXT PRIMARY KEY,
			round_id TEXT NOT NULL REFERENCES review_rounds(id) ON DELETE CASCADE,
			user_id INTEGER NOT NULL DEFAULT 0,
			nickname TEXT NOT NULL DEFAULT '',
			avatar TEXT NOT NULL DEFAULT '',
			guest_name TEXT NOT NULL DEFAULT '',
			guest_email TEXT NOT NULL DEFAULT '',
			role TEXT NOT NULL DEFAULT 'internal_reviewer',
			is_required INTEGER NOT NULL DEFAULT 1,
			decision TEXT NOT NULL DEFAULT 'pending',
			decision_note TEXT NOT NULL DEFAULT '',
			decided_at TEXT NOT NULL DEFAULT '',
			version_id_decided TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_reviewers_round ON reviewers(round_id);`,
		`CREATE INDEX IF NOT EXISTS idx_reviewers_user ON reviewers(user_id, decision);`,
		`CREATE TABLE IF NOT EXISTS annotations (
			id TEXT PRIMARY KEY,
			asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
			version_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
			round_id TEXT NOT NULL DEFAULT '',
			number INTEGER NOT NULL,
			author_id INTEGER NOT NULL DEFAULT 0,
			author_name TEXT NOT NULL DEFAULT '',
			author_avatar TEXT NOT NULL DEFAULT '',
			is_guest_author INTEGER NOT NULL DEFAULT 0,
			visibility TEXT NOT NULL DEFAULT 'external',
			shape_type TEXT NOT NULL DEFAULT 'point',
			page_num INTEGER NOT NULL DEFAULT 1,
			x REAL NOT NULL DEFAULT 0,
			y REAL NOT NULL DEFAULT 0,
			w REAL NOT NULL DEFAULT 0,
			h REAL NOT NULL DEFAULT 0,
			points_json TEXT NOT NULL DEFAULT '[]',
			pdf_rotation INTEGER NOT NULL DEFAULT 0,
			pdf_crop_box_json TEXT NOT NULL DEFAULT '[]',
			time_start_ms INTEGER,
			time_end_ms INTEGER,
			body TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'open',
			is_blocking INTEGER NOT NULL DEFAULT 0,
			assignee_id INTEGER NOT NULL DEFAULT 0,
			assignee_name TEXT NOT NULL DEFAULT '',
			linked_task_id INTEGER NOT NULL DEFAULT 0,
			carried_from_annotation_id TEXT NOT NULL DEFAULT '',
			needs_reposition INTEGER NOT NULL DEFAULT 0,
			reposition_reason TEXT NOT NULL DEFAULT '',
			attachment_name TEXT NOT NULL DEFAULT '',
			attachment_key TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_annotations_version_vis ON annotations(version_id, visibility, status);`,
		`CREATE TABLE IF NOT EXISTS annotation_replies (
			id TEXT PRIMARY KEY,
			annotation_id TEXT NOT NULL REFERENCES annotations(id) ON DELETE CASCADE,
			author_id INTEGER NOT NULL DEFAULT 0,
			author_name TEXT NOT NULL DEFAULT '',
			author_avatar TEXT NOT NULL DEFAULT '',
			is_guest_author INTEGER NOT NULL DEFAULT 0,
			body TEXT NOT NULL,
			mentions_json TEXT NOT NULL DEFAULT '[]',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_replies_annotation ON annotation_replies(annotation_id, created_at);`,
		`CREATE TABLE IF NOT EXISTS decisions_log (
			id TEXT PRIMARY KEY,
			round_id TEXT NOT NULL REFERENCES review_rounds(id) ON DELETE CASCADE,
			version_id TEXT NOT NULL,
			reviewer_id TEXT NOT NULL DEFAULT '',
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			action TEXT NOT NULL,
			note TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_decisions_round ON decisions_log(round_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS share_links (
			id TEXT PRIMARY KEY,
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			round_id TEXT NOT NULL REFERENCES review_rounds(id) ON DELETE CASCADE,
			version_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
			token_hash TEXT NOT NULL UNIQUE,
			token_prefix TEXT NOT NULL DEFAULT '',
			label TEXT NOT NULL DEFAULT '',
			allow_comment INTEGER NOT NULL DEFAULT 1,
			allow_download INTEGER NOT NULL DEFAULT 0,
			single_use INTEGER NOT NULL DEFAULT 0,
			use_count INTEGER NOT NULL DEFAULT 0,
			passcode_hash TEXT NOT NULL DEFAULT '',
			expires_at TEXT NOT NULL DEFAULT '',
			revoked_at TEXT NOT NULL DEFAULT '',
			revoked_by INTEGER NOT NULL DEFAULT 0,
			allowed_origins TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_share_links_round ON share_links(round_id);`,
		`CREATE TABLE IF NOT EXISTS idempotency_keys (
			key TEXT NOT NULL,
			scope_user INTEGER NOT NULL,
			method TEXT NOT NULL,
			path TEXT NOT NULL,
			payload_hash TEXT NOT NULL,
			status_code INTEGER NOT NULL,
			response_json TEXT NOT NULL,
			created_at TEXT NOT NULL,
			PRIMARY KEY (key, scope_user, method, path)
		);`,
		`CREATE TABLE IF NOT EXISTS audit_logs (
			id TEXT PRIMARY KEY,
			project_id TEXT NOT NULL DEFAULT '',
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			actor_type TEXT NOT NULL DEFAULT 'user',
			action TEXT NOT NULL,
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			before_json TEXT NOT NULL DEFAULT '',
			after_json TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL DEFAULT '',
			request_id TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_audit_project_time ON audit_logs(project_id, created_at DESC);`,
	}

	for _, stmt := range stmts {
		if _, err := sqlDB.Exec(stmt); err != nil {
			return fmt.Errorf("migrate sqlite (%s): %w", stmt[:min(48, len(stmt))], err)
		}
	}
	return nil
}
