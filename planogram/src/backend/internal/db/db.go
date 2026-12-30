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
	for _, sub := range []string{"", "files", "derivatives", "exports"} {
		dir := filepath.Join(dataDir, sub)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("create dir %s: %w", dir, err)
		}
	}
	return OpenPath(filepath.Join(dataDir, "planogram.db"))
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
		`CREATE TABLE IF NOT EXISTS role_bindings (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			user_id INTEGER NOT NULL,
			user_name TEXT NOT NULL DEFAULT '',
			role TEXT NOT NULL CHECK(role IN ('admin','merchandiser','supervisor','store_manager','executor','verifier','viewer')),
			region_ids_json TEXT NOT NULL DEFAULT '["*"]',
			store_ids_json TEXT NOT NULL DEFAULT '[]',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, user_id, role)
		);`,
		`CREATE TABLE IF NOT EXISTS settings (
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			key TEXT NOT NULL,
			value_json TEXT NOT NULL,
			updated_by INTEGER NOT NULL DEFAULT 0,
			updated_at TEXT NOT NULL,
			PRIMARY KEY(workspace_id, domain_id, key)
		);`,
		`CREATE TABLE IF NOT EXISTS stores (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			store_type TEXT NOT NULL,
			region_id TEXT NOT NULL,
			region_name TEXT NOT NULL DEFAULT '',
			timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
			manager_id INTEGER NOT NULL DEFAULT 0,
			manager_name TEXT NOT NULL DEFAULT '',
			address TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, code)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_stores_ws_region ON stores(workspace_id, domain_id, region_id, status);`,
		`CREATE TABLE IF NOT EXISTS fixtures (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			width_mm INTEGER NOT NULL CHECK(width_mm > 0),
			height_mm INTEGER NOT NULL CHECK(height_mm > 0),
			depth_mm INTEGER NOT NULL CHECK(depth_mm > 0),
			schematic_file_id TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, store_id, code)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_fixtures_store ON fixtures(store_id);`,
		`CREATE TABLE IF NOT EXISTS shelves (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			fixture_id TEXT NOT NULL REFERENCES fixtures(id) ON DELETE CASCADE,
			level INTEGER NOT NULL CHECK(level >= 1),
			usable_width_mm INTEGER NOT NULL CHECK(usable_width_mm > 0),
			clear_height_mm INTEGER NOT NULL CHECK(clear_height_mm > 0),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(fixture_id, level)
		);`,
		`CREATE TABLE IF NOT EXISTS slots (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			shelf_id TEXT NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
			slot_key TEXT NOT NULL,
			x_mm INTEGER NOT NULL CHECK(x_mm >= 0),
			width_mm INTEGER NOT NULL CHECK(width_mm > 0),
			height_mm INTEGER NOT NULL CHECK(height_mm > 0),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(shelf_id, slot_key)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_slots_shelf ON slots(shelf_id, x_mm);`,
		`CREATE TABLE IF NOT EXISTS display_items (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			source TEXT NOT NULL DEFAULT 'manual',
			external_key TEXT NOT NULL,
			name TEXT NOT NULL,
			brand TEXT NOT NULL DEFAULT '',
			category TEXT NOT NULL DEFAULT '',
			width_mm INTEGER NOT NULL DEFAULT 0 CHECK(width_mm >= 0),
			height_mm INTEGER NOT NULL DEFAULT 0 CHECK(height_mm >= 0),
			depth_mm INTEGER NOT NULL DEFAULT 0 CHECK(depth_mm >= 0),
			dimension_status TEXT NOT NULL DEFAULT 'unverified' CHECK(dimension_status IN ('verified','unverified')),
			tags_json TEXT NOT NULL DEFAULT '[]',
			color TEXT NOT NULL DEFAULT '#0F766E',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, source, external_key)
		);`,
		`CREATE TABLE IF NOT EXISTS plan_versions (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			version_no INTEGER NOT NULL CHECK(version_no >= 1),
			store_type TEXT NOT NULL,
			fixture_template_id TEXT NOT NULL REFERENCES fixtures(id),
			effective_from TEXT NOT NULL DEFAULT '',
			effective_to TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_review','approved','active','superseded','withdrawn')),
			dimension_verified INTEGER NOT NULL DEFAULT 0,
			author_id INTEGER NOT NULL DEFAULT 0,
			author_name TEXT NOT NULL DEFAULT '',
			reviewer_id INTEGER NOT NULL DEFAULT 0,
			reviewer_name TEXT NOT NULL DEFAULT '',
			review_note TEXT NOT NULL DEFAULT '',
			withdraw_reason TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, code, version_no)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_plan_versions_ws ON plan_versions(workspace_id, domain_id, status, updated_at DESC);`,
		`CREATE TABLE IF NOT EXISTS plan_placements (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			version_id TEXT NOT NULL REFERENCES plan_versions(id) ON DELETE CASCADE,
			slot_key TEXT NOT NULL,
			shelf_level INTEGER NOT NULL DEFAULT 1,
			item_id TEXT NOT NULL REFERENCES display_items(id),
			orientation TEXT NOT NULL DEFAULT 'front' CHECK(orientation IN ('front','side','rotated')),
			facings INTEGER NOT NULL CHECK(facings >= 1),
			gap_mm INTEGER NOT NULL DEFAULT 0 CHECK(gap_mm >= 0),
			target_quantity INTEGER NOT NULL CHECK(target_quantity >= 1),
			required INTEGER NOT NULL DEFAULT 1,
			forbidden_adjacent_tags_json TEXT NOT NULL DEFAULT '[]',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(version_id, slot_key)
		);`,
		`CREATE TABLE IF NOT EXISTS plan_assignments (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			version_id TEXT NOT NULL REFERENCES plan_versions(id),
			store_id TEXT NOT NULL REFERENCES stores(id),
			fixture_id TEXT NOT NULL REFERENCES fixtures(id),
			from_at TEXT NOT NULL,
			to_at TEXT NOT NULL,
			exception_ref TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','superseded','withdrawn','cancelled')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_assignments_store_fix ON plan_assignments(workspace_id, domain_id, store_id, fixture_id, status);`,
		`CREATE TABLE IF NOT EXISTS visit_schedules (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			store_id TEXT NOT NULL REFERENCES stores(id),
			recurrence TEXT NOT NULL CHECK(recurrence IN ('daily','weekly','biweekly','monthly')),
			timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
			next_at TEXT NOT NULL,
			executor_id INTEGER NOT NULL DEFAULT 0,
			reviewer_id INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','archived')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS visits (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			assignment_id TEXT NOT NULL REFERENCES plan_assignments(id),
			plan_version_id TEXT NOT NULL REFERENCES plan_versions(id),
			store_id TEXT NOT NULL REFERENCES stores(id),
			fixture_id TEXT NOT NULL REFERENCES fixtures(id),
			occurrence TEXT NOT NULL,
			executor_id INTEGER NOT NULL DEFAULT 0,
			executor_name TEXT NOT NULL DEFAULT '',
			reviewer_id INTEGER NOT NULL DEFAULT 0,
			reviewer_name TEXT NOT NULL DEFAULT '',
			due_at TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'assigned' CHECK(status IN ('assigned','in_progress','submitted','reviewing','completed','paused','cancelled','reassigned')),
			pause_reason TEXT NOT NULL DEFAULT '',
			termination_reason TEXT NOT NULL DEFAULT '',
			replaced_by_visit_id TEXT NOT NULL DEFAULT '',
			submitted_at TEXT NOT NULL DEFAULT '',
			reviewed_at TEXT NOT NULL DEFAULT '',
			review_note TEXT NOT NULL DEFAULT '',
			raw_applicable_slots INTEGER NOT NULL DEFAULT 0,
			raw_passed_slots INTEGER NOT NULL DEFAULT 0,
			raw_unverified_slots INTEGER NOT NULL DEFAULT 0,
			raw_compliance_bp INTEGER NOT NULL DEFAULT 0,
			pre_exemption_applicable_slots INTEGER NOT NULL DEFAULT 0,
			pre_exemption_compliance_bp INTEGER NOT NULL DEFAULT 0,
			post_fix_passed_slots INTEGER NOT NULL DEFAULT 0,
			post_fix_compliance_bp INTEGER NOT NULL DEFAULT 0,
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, assignment_id, occurrence)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_visits_ws_status_due ON visits(workspace_id, domain_id, status, due_at);`,
		`CREATE INDEX IF NOT EXISTS idx_visits_plan_version ON visits(plan_version_id, status);`,
		`CREATE TABLE IF NOT EXISTS visit_checks (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			visit_id TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
			slot_key TEXT NOT NULL,
			item_id TEXT NOT NULL REFERENCES display_items(id),
			target_facings INTEGER NOT NULL DEFAULT 1,
			required INTEGER NOT NULL DEFAULT 1,
			result TEXT NOT NULL DEFAULT 'pending' CHECK(result IN ('pending','pass','fail','not_applicable','unverified')),
			actual_facings INTEGER NOT NULL DEFAULT 0 CHECK(actual_facings >= 0),
			reason TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','verified')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(visit_id, slot_key)
		);`,
		`CREATE TABLE IF NOT EXISTS files (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			region_id TEXT NOT NULL DEFAULT '',
			store_id TEXT NOT NULL DEFAULT '',
			storage_key TEXT NOT NULL UNIQUE,
			derivative_storage_key TEXT NOT NULL DEFAULT '',
			orig_name TEXT NOT NULL,
			mime_type TEXT NOT NULL,
			size_bytes INTEGER NOT NULL DEFAULT 0,
			derivative_size_bytes INTEGER NOT NULL DEFAULT 0,
			sha256 TEXT NOT NULL DEFAULT '',
			width INTEGER NOT NULL DEFAULT 0,
			height INTEGER NOT NULL DEFAULT 0,
			exif_policy TEXT NOT NULL DEFAULT 'stripped_on_derivative',
			had_gps_exif INTEGER NOT NULL DEFAULT 0,
			captured_at TEXT NOT NULL DEFAULT '',
			captured_source TEXT NOT NULL DEFAULT 'unknown',
			uploaded_by INTEGER NOT NULL DEFAULT 0,
			uploaded_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_files_ws_region ON files(workspace_id, domain_id, region_id);`,
		`CREATE TABLE IF NOT EXISTS file_refs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS photo_evidence (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			check_id TEXT NOT NULL REFERENCES visit_checks(id) ON DELETE CASCADE,
			file_id TEXT NOT NULL REFERENCES files(id),
			kind TEXT NOT NULL DEFAULT 'detail' CHECK(kind IN ('overview','detail','fix')),
			captured_at TEXT NOT NULL DEFAULT '',
			captured_source TEXT NOT NULL DEFAULT 'unknown',
			uploaded_at TEXT NOT NULL,
			exif_policy TEXT NOT NULL DEFAULT 'stripped_on_derivative',
			annotations_json TEXT NOT NULL DEFAULT '[]',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_photo_evidence_check ON photo_evidence(check_id);`,
		`CREATE TABLE IF NOT EXISTS display_issues (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			check_id TEXT NOT NULL REFERENCES visit_checks(id) ON DELETE CASCADE,
			visit_id TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
			store_id TEXT NOT NULL REFERENCES stores(id),
			owner_id INTEGER NOT NULL DEFAULT 0,
			owner_name TEXT NOT NULL DEFAULT '',
			due_at TEXT NOT NULL,
			reason TEXT NOT NULL CHECK(reason IN ('out_of_stock','misplaced','insufficient_facings','damaged_material','missing_photo','other')),
			detail_note TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','fixing','pending_verify','verified')),
			fix_submitter_id INTEGER NOT NULL DEFAULT 0,
			fix_submitter_name TEXT NOT NULL DEFAULT '',
			fix_note TEXT NOT NULL DEFAULT '',
			fix_evidence_file_id TEXT NOT NULL DEFAULT '',
			replenishment_ref TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_issues_ws_status ON display_issues(workspace_id, domain_id, status, due_at);`,
		`CREATE TABLE IF NOT EXISTS display_verifications (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			issue_id TEXT NOT NULL REFERENCES display_issues(id) ON DELETE CASCADE,
			verifier_id INTEGER NOT NULL,
			verifier_name TEXT NOT NULL DEFAULT '',
			result TEXT NOT NULL CHECK(result IN ('pass','reject')),
			note TEXT NOT NULL DEFAULT '',
			evidence_file_id TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS visit_exemptions (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			check_id TEXT NOT NULL REFERENCES visit_checks(id) ON DELETE CASCADE,
			visit_id TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
			requester_id INTEGER NOT NULL DEFAULT 0,
			requester_name TEXT NOT NULL DEFAULT '',
			approver_id INTEGER NOT NULL DEFAULT 0,
			approver_name TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL,
			review_note TEXT NOT NULL DEFAULT '',
			evidence_file_id TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS jobs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			kind TEXT NOT NULL,
			dedup_key TEXT NOT NULL UNIQUE,
			payload_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed')),
			attempts INTEGER NOT NULL DEFAULT 0,
			max_attempts INTEGER NOT NULL DEFAULT 3,
			lease_until TEXT NOT NULL DEFAULT '',
			checkpoint_json TEXT NOT NULL DEFAULT '{}',
			result_json TEXT NOT NULL DEFAULT '{}',
			last_error TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS import_runs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			kind TEXT NOT NULL DEFAULT 'stores',
			filename TEXT NOT NULL DEFAULT '',
			mapping_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'previewed' CHECK(status IN ('previewed','committed','failed')),
			total_rows INTEGER NOT NULL DEFAULT 0,
			valid_rows INTEGER NOT NULL DEFAULT 0,
			error_rows INTEGER NOT NULL DEFAULT 0,
			created_count INTEGER NOT NULL DEFAULT 0,
			updated_count INTEGER NOT NULL DEFAULT 0,
			skipped_count INTEGER NOT NULL DEFAULT 0,
			summary_json TEXT NOT NULL DEFAULT '{}',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS import_rows (
			id TEXT PRIMARY KEY,
			import_run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
			row_num INTEGER NOT NULL,
			source_key TEXT NOT NULL DEFAULT '',
			raw_json TEXT NOT NULL DEFAULT '{}',
			normalized_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'valid' CHECK(status IN ('valid','error','duplicate')),
			error_message TEXT NOT NULL DEFAULT '',
			action_taken TEXT NOT NULL DEFAULT ''
		);`,
		`CREATE TABLE IF NOT EXISTS export_runs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			kind TEXT NOT NULL,
			filter_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'queued',
			file_id TEXT NOT NULL DEFAULT '',
			job_id TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS templates (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			kind TEXT NOT NULL DEFAULT 'import_csv',
			current_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, code)
		);`,
		`CREATE TABLE IF NOT EXISTS template_versions (
			id TEXT PRIMARY KEY,
			template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
			version_no INTEGER NOT NULL,
			schema_json TEXT NOT NULL DEFAULT '{}',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			UNIQUE(template_id, version_no)
		);`,
		`CREATE TABLE IF NOT EXISTS outbox (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			event_type TEXT NOT NULL,
			dedup_key TEXT NOT NULL UNIQUE,
			payload_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'pending',
			attempts INTEGER NOT NULL DEFAULT 0,
			last_error TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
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
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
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
		`CREATE INDEX IF NOT EXISTS idx_audit_ws_created ON audit_events(workspace_id, domain_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS task_links (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			task_id INTEGER NOT NULL,
			task_name TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS retention_holds (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			reason TEXT NOT NULL DEFAULT '',
			active INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		);`,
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
