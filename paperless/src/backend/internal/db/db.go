package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

type Store struct {
	DB       *sql.DB
	HasFTS5  bool
}

func Open(dbPath string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create db dir: %w", err)
	}
	dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)", dbPath)
	sqlDB, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)

	if err := sqlDB.Ping(); err != nil {
		sqlDB.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}

	s := &Store{DB: sqlDB}
	if err := s.migrate(); err != nil {
		sqlDB.Close()
		return nil, fmt.Errorf("migrate sqlite: %w", err)
	}
	s.HasFTS5 = s.probeFTS5()
	return s, nil
}

func (s *Store) Close() error {
	return s.DB.Close()
}

func (s *Store) probeFTS5() bool {
	var cnt int
	err := s.DB.QueryRow(`SELECT count(*) FROM pragma_compile_options WHERE compile_options LIKE 'ENABLE_FTS5%'`).Scan(&cnt)
	return err == nil && cnt > 0
}

func (s *Store) migrate() error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS kv_meta (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL,
			updated_at TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS fonds (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			name TEXT NOT NULL,
			legal_entity TEXT NOT NULL,
			department_id INTEGER NOT NULL DEFAULT 0,
			department_name TEXT NOT NULL DEFAULT '',
			default_retention_years INTEGER NOT NULL DEFAULT 10,
			description TEXT NOT NULL DEFAULT '',
			is_active INTEGER NOT NULL DEFAULT 1,
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS templates (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			name TEXT NOT NULL,
			category TEXT NOT NULL,
			default_security_level TEXT NOT NULL DEFAULT 'internal',
			default_retention_years INTEGER NOT NULL DEFAULT 10,
			reminder_days_json TEXT NOT NULL DEFAULT '[60,30,7,1]',
			required_fields_json TEXT NOT NULL DEFAULT '["cert_no","issuer","expiry_date"]',
			is_active INTEGER NOT NULL DEFAULT 1,
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS documents (
			id TEXT PRIMARY KEY,
			doc_no TEXT NOT NULL UNIQUE,
			fond_id TEXT NOT NULL,
			template_id TEXT NOT NULL DEFAULT '',
			title TEXT NOT NULL,
			category TEXT NOT NULL,
			cert_no TEXT NOT NULL DEFAULT '',
			issuer TEXT NOT NULL DEFAULT '',
			legal_entity TEXT NOT NULL DEFAULT '',
			owner_id INTEGER NOT NULL DEFAULT 0,
			owner_name TEXT NOT NULL DEFAULT '',
			owner_avatar TEXT NOT NULL DEFAULT '',
			security_level TEXT NOT NULL DEFAULT 'internal',
			status TEXT NOT NULL DEFAULT 'inbox',
			issue_date TEXT NOT NULL DEFAULT '',
			expiry_date TEXT NOT NULL DEFAULT '',
			is_permanent INTEGER NOT NULL DEFAULT 0,
			cabinet_code TEXT NOT NULL DEFAULT '',
			folder_no TEXT NOT NULL DEFAULT '',
			current_revision_id TEXT NOT NULL DEFAULT '',
			tags_json TEXT NOT NULL DEFAULT '[]',
			notes TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			FOREIGN KEY (fond_id) REFERENCES fonds(id)
		)`,
		`CREATE INDEX IF NOT EXISTS idx_documents_scope ON documents(fond_id, status, security_level, expiry_date)`,
		`CREATE INDEX IF NOT EXISTS idx_documents_cert_no ON documents(cert_no)`,
		`CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_id, status)`,

		`CREATE TABLE IF NOT EXISTS revisions (
			id TEXT PRIMARY KEY,
			document_id TEXT NOT NULL,
			rev_no INTEGER NOT NULL,
			status TEXT NOT NULL DEFAULT 'active',
			cert_no TEXT NOT NULL DEFAULT '',
			issue_date TEXT NOT NULL DEFAULT '',
			expiry_date TEXT NOT NULL DEFAULT '',
			is_permanent INTEGER NOT NULL DEFAULT 0,
			issuer TEXT NOT NULL DEFAULT '',
			summary TEXT NOT NULL DEFAULT '',
			total_pages INTEGER NOT NULL DEFAULT 1,
			indexed_pages INTEGER NOT NULL DEFAULT 0,
			ocr_status TEXT NOT NULL DEFAULT 'none',
			supersedes_revision_id TEXT NOT NULL DEFAULT '',
			renewal_task_id INTEGER NOT NULL DEFAULT 0,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			UNIQUE(document_id, rev_no),
			FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_revisions_doc ON revisions(document_id, rev_no DESC)`,

		`CREATE TABLE IF NOT EXISTS files (
			id TEXT PRIMARY KEY,
			revision_id TEXT NOT NULL,
			document_id TEXT NOT NULL,
			security_level TEXT NOT NULL DEFAULT 'internal',
			storage_key TEXT NOT NULL UNIQUE,
			orig_name TEXT NOT NULL,
			mime_type TEXT NOT NULL,
			size_bytes INTEGER NOT NULL DEFAULT 0,
			sha256 TEXT NOT NULL,
			page_count INTEGER NOT NULL DEFAULT 1,
			is_original_readonly INTEGER NOT NULL DEFAULT 1,
			is_merged_archive INTEGER NOT NULL DEFAULT 0,
			page_order_json TEXT NOT NULL DEFAULT '[]',
			uploaded_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_files_sha256 ON files(sha256)`,
		`CREATE INDEX IF NOT EXISTS idx_files_doc_rev ON files(document_id, revision_id)`,

		`CREATE TABLE IF NOT EXISTS page_text (
			id TEXT PRIMARY KEY,
			revision_id TEXT NOT NULL,
			document_id TEXT NOT NULL,
			page_no INTEGER NOT NULL,
			source TEXT NOT NULL DEFAULT 'none',
			text_content TEXT NOT NULL DEFAULT '',
			confidence REAL NOT NULL DEFAULT 0,
			updated_by INTEGER NOT NULL DEFAULT 0,
			updated_by_name TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL,
			UNIQUE(revision_id, page_no),
			FOREIGN KEY (revision_id) REFERENCES revisions(id) ON DELETE CASCADE,
			FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_page_text_doc ON page_text(document_id, revision_id, page_no)`,

		`CREATE TABLE IF NOT EXISTS postings (
			token TEXT NOT NULL,
			document_id TEXT NOT NULL,
			revision_id TEXT NOT NULL,
			page_no INTEGER NOT NULL,
			freq INTEGER NOT NULL DEFAULT 1,
			PRIMARY KEY (token, revision_id, page_no),
			FOREIGN KEY (revision_id) REFERENCES revisions(id) ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_postings_token ON postings(token, document_id)`,
		`CREATE INDEX IF NOT EXISTS idx_postings_rev ON postings(revision_id, page_no)`,

		`CREATE TABLE IF NOT EXISTS tags (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL UNIQUE,
			color TEXT NOT NULL DEFAULT '#2563EB',
			created_at TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS document_tags (
			document_id TEXT NOT NULL,
			tag_id TEXT NOT NULL,
			PRIMARY KEY (document_id, tag_id),
			FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
			FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
		)`,

		`CREATE TABLE IF NOT EXISTS custody (
			id TEXT PRIMARY KEY,
			document_id TEXT NOT NULL,
			revision_id TEXT NOT NULL,
			cabinet_code TEXT NOT NULL DEFAULT '',
			folder_no TEXT NOT NULL DEFAULT '',
			physical_barcode TEXT NOT NULL UNIQUE,
			status TEXT NOT NULL DEFAULT 'in_cabinet',
			current_loan_id TEXT NOT NULL DEFAULT '',
			destroyed_approved_by INTEGER NOT NULL DEFAULT 0,
			destroyed_at TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			updated_at TEXT NOT NULL,
			FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_custody_doc ON custody(document_id, status)`,
		`CREATE INDEX IF NOT EXISTS idx_custody_cabinet ON custody(cabinet_code, folder_no)`,

		`CREATE TABLE IF NOT EXISTS loans (
			id TEXT PRIMARY KEY,
			loan_no TEXT NOT NULL UNIQUE,
			custody_id TEXT NOT NULL,
			document_id TEXT NOT NULL,
			revision_id TEXT NOT NULL,
			borrower_id INTEGER NOT NULL,
			borrower_name TEXT NOT NULL,
			approver_id INTEGER NOT NULL DEFAULT 0,
			approver_name TEXT NOT NULL DEFAULT '',
			purpose TEXT NOT NULL DEFAULT '',
			checkout_at TEXT NOT NULL,
			due_at TEXT NOT NULL,
			returned_at TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active',
			renew_count INTEGER NOT NULL DEFAULT 0,
			inspect_notes TEXT NOT NULL DEFAULT '',
			loss_disposition TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			FOREIGN KEY (custody_id) REFERENCES custody(id) ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_loans_custody_status ON loans(custody_id, status)`,
		`CREATE INDEX IF NOT EXISTS idx_loans_doc ON loans(document_id, status)`,

		`CREATE TABLE IF NOT EXISTS access_grants (
			id TEXT PRIMARY KEY,
			document_id TEXT NOT NULL,
			revision_id TEXT NOT NULL,
			grantee_id INTEGER NOT NULL,
			grantee_name TEXT NOT NULL,
			purpose TEXT NOT NULL DEFAULT '',
			allow_download INTEGER NOT NULL DEFAULT 0,
			watermark_text TEXT NOT NULL DEFAULT '',
			expires_at TEXT NOT NULL,
			revoked_at TEXT NOT NULL DEFAULT '',
			revoked_by INTEGER NOT NULL DEFAULT 0,
			granted_by INTEGER NOT NULL,
			granted_by_name TEXT NOT NULL,
			created_at TEXT NOT NULL,
			FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_access_grants_grantee ON access_grants(grantee_id, document_id, revoked_at, expires_at)`,

		`CREATE TABLE IF NOT EXISTS share_grants (
			id TEXT PRIMARY KEY,
			document_id TEXT NOT NULL,
			revision_id TEXT NOT NULL,
			token_hash TEXT NOT NULL UNIQUE,
			short_code TEXT NOT NULL UNIQUE,
			label TEXT NOT NULL DEFAULT '',
			allow_embed INTEGER NOT NULL DEFAULT 0,
			watermark_text TEXT NOT NULL DEFAULT '',
			passcode_hash TEXT NOT NULL DEFAULT '',
			max_uses INTEGER NOT NULL DEFAULT 0,
			used_count INTEGER NOT NULL DEFAULT 0,
			expires_at TEXT NOT NULL,
			revoked_at TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL,
			created_by_name TEXT NOT NULL,
			created_at TEXT NOT NULL,
			FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_share_grants_doc ON share_grants(document_id, revoked_at)`,

		`CREATE TABLE IF NOT EXISTS bundles (
			id TEXT PRIMARY KEY,
			bundle_no TEXT NOT NULL UNIQUE,
			name TEXT NOT NULL,
			fond_id TEXT NOT NULL DEFAULT '',
			checklist_json TEXT NOT NULL DEFAULT '[]',
			items_json TEXT NOT NULL DEFAULT '[]',
			file_count INTEGER NOT NULL DEFAULT 0,
			missing_count INTEGER NOT NULL DEFAULT 0,
			expired_count INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'ready',
			created_by INTEGER NOT NULL,
			created_by_name TEXT NOT NULL,
			created_at TEXT NOT NULL
		)`,

		`CREATE TABLE IF NOT EXISTS retention_holds (
			id TEXT PRIMARY KEY,
			document_id TEXT NOT NULL,
			reason TEXT NOT NULL,
			hold_until TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active',
			created_by INTEGER NOT NULL,
			created_by_name TEXT NOT NULL,
			released_by INTEGER NOT NULL DEFAULT 0,
			released_at TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_retention_holds_doc ON retention_holds(document_id, status)`,

		`CREATE TABLE IF NOT EXISTS role_bindings (
			id TEXT PRIMARY KEY,
			user_id INTEGER NOT NULL,
			user_name TEXT NOT NULL DEFAULT '',
			role TEXT NOT NULL,
			fond_id TEXT NOT NULL DEFAULT '',
			max_security_level TEXT NOT NULL DEFAULT 'internal',
			department_id INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			UNIQUE(user_id, role, fond_id)
		)`,
		`CREATE INDEX IF NOT EXISTS idx_role_bindings_user ON role_bindings(user_id)`,

		`CREATE TABLE IF NOT EXISTS audit_events (
			id TEXT PRIMARY KEY,
			actor_id INTEGER NOT NULL,
			actor_name TEXT NOT NULL,
			action TEXT NOT NULL,
			object_type TEXT NOT NULL,
			object_id TEXT NOT NULL,
			object_label TEXT NOT NULL DEFAULT '',
			before_state TEXT NOT NULL DEFAULT '',
			after_state TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL DEFAULT '',
			source TEXT NOT NULL DEFAULT 'ui',
			request_id TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_events(created_at DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_audit_obj ON audit_events(object_type, object_id, created_at DESC)`,

		`CREATE TABLE IF NOT EXISTS idempotency_keys (
			key TEXT PRIMARY KEY,
			actor_id INTEGER NOT NULL,
			payload_hash TEXT NOT NULL,
			status_code INTEGER NOT NULL,
			response_body TEXT NOT NULL,
			created_at TEXT NOT NULL
		)`,

		`CREATE TABLE IF NOT EXISTS jobs (
			id TEXT PRIMARY KEY,
			job_type TEXT NOT NULL,
			status TEXT NOT NULL,
			cursor TEXT NOT NULL DEFAULT '',
			summary TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		)`,

		`CREATE TABLE IF NOT EXISTS outbox (
			id TEXT PRIMARY KEY,
			event_type TEXT NOT NULL,
			dedup_key TEXT NOT NULL UNIQUE,
			recipient_id INTEGER NOT NULL DEFAULT 0,
			channel TEXT NOT NULL DEFAULT 'in_app',
			payload_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'pending',
			attempts INTEGER NOT NULL DEFAULT 0,
			last_error TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		)`,

		`CREATE TABLE IF NOT EXISTS import_runs (
			id TEXT PRIMARY KEY,
			actor_id INTEGER NOT NULL,
			actor_name TEXT NOT NULL,
			filename TEXT NOT NULL,
			total_rows INTEGER NOT NULL DEFAULT 0,
			created_rows INTEGER NOT NULL DEFAULT 0,
			updated_rows INTEGER NOT NULL DEFAULT 0,
			skipped_rows INTEGER NOT NULL DEFAULT 0,
			error_rows INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'committed',
			created_at TEXT NOT NULL
		)`,

		`CREATE TABLE IF NOT EXISTS saved_views (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			filters_json TEXT NOT NULL DEFAULT '{}',
			owner_id INTEGER NOT NULL,
			created_at TEXT NOT NULL
		)`,
	}

	for _, stmt := range stmts {
		if _, err := s.DB.Exec(stmt); err != nil {
			return fmt.Errorf("exec migration: %w\nSQL: %s", err, stmt)
		}
	}
	return nil
}
