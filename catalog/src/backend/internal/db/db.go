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
	if err := os.MkdirAll(filepath.Join(dataDir, "files"), 0o755); err != nil {
		return nil, fmt.Errorf("create files dir: %w", err)
	}
	if err := os.MkdirAll(filepath.Join(dataDir, "exports"), 0o755); err != nil {
		return nil, fmt.Errorf("create exports dir: %w", err)
	}
	dbPath := filepath.Join(dataDir, "catalog.db")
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
		`CREATE TABLE IF NOT EXISTS role_bindings (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			user_id INTEGER NOT NULL,
			user_name TEXT NOT NULL DEFAULT '',
			role TEXT NOT NULL CHECK(role IN ('admin','editor','translator','reviewer','exporter','viewer')),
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
		`CREATE TABLE IF NOT EXISTS categories (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			name_en TEXT NOT NULL DEFAULT '',
			parent_id TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, code)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_categories_ws ON categories(workspace_id, domain_id, parent_id);`,
		`CREATE TABLE IF NOT EXISTS attribute_defs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			name_en TEXT NOT NULL DEFAULT '',
			type TEXT NOT NULL CHECK(type IN ('text','number','decimal','boolean','date','enum','reference','richtext')),
			unit TEXT NOT NULL DEFAULT '',
			enum_json TEXT NOT NULL DEFAULT '[]',
			scale INTEGER NOT NULL DEFAULT 0,
			is_localizable INTEGER NOT NULL DEFAULT 0,
			is_internal INTEGER NOT NULL DEFAULT 0,
			constraint_version INTEGER NOT NULL DEFAULT 1,
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deprecated')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, code, constraint_version)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_attr_defs_ws ON attribute_defs(workspace_id, domain_id, code);`,
		`CREATE TABLE IF NOT EXISTS category_attributes (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
			attribute_id TEXT NOT NULL REFERENCES attribute_defs(id) ON DELETE CASCADE,
			required_rule TEXT NOT NULL DEFAULT '{}',
			applies_to TEXT NOT NULL DEFAULT 'both' CHECK(applies_to IN ('spu','sku','both')),
			sort_order INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(category_id, attribute_id)
		);`,
		`CREATE TABLE IF NOT EXISTS products (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			code TEXT NOT NULL,
			style_code TEXT NOT NULL DEFAULT '',
			title TEXT NOT NULL,
			brand TEXT NOT NULL DEFAULT '',
			category_id TEXT NOT NULL REFERENCES categories(id),
			owner_id INTEGER NOT NULL DEFAULT 0,
			owner_name TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','discontinued','archived')),
			current_revision_id TEXT NOT NULL DEFAULT '',
			current_revision_no INTEGER NOT NULL DEFAULT 0,
			internal_cost_cents INTEGER NOT NULL DEFAULT 0,
			procurement_note TEXT NOT NULL DEFAULT '',
			spec_axes_json TEXT NOT NULL DEFAULT '[]',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, code)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_products_ws_status ON products(workspace_id, domain_id, status, updated_at DESC);`,
		`CREATE TABLE IF NOT EXISTS skus (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
			sku_code TEXT NOT NULL,
			variant_key TEXT NOT NULL,
			variant_attrs_json TEXT NOT NULL DEFAULT '{}',
			barcode TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','discontinued','archived')),
			ref_price_cents INTEGER NOT NULL DEFAULT 0,
			currency TEXT NOT NULL DEFAULT 'CNY',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, sku_code),
			UNIQUE(product_id, variant_key)
		);`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_skus_active_barcode ON skus(workspace_id, domain_id, barcode) WHERE barcode != '' AND status = 'active';`,
		`CREATE INDEX IF NOT EXISTS idx_skus_product ON skus(product_id, status);`,
		`CREATE TABLE IF NOT EXISTS product_values (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
			attribute_id TEXT NOT NULL REFERENCES attribute_defs(id) ON DELETE CASCADE,
			locale TEXT NOT NULL DEFAULT 'zh-CN',
			value_json TEXT NOT NULL DEFAULT '""',
			translation_status TEXT NOT NULL DEFAULT 'draft' CHECK(translation_status IN ('draft','in_review','approved')),
			source_version INTEGER NOT NULL DEFAULT 1,
			updated_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(product_id, attribute_id, locale)
		);`,
		`CREATE TABLE IF NOT EXISTS sku_values (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			sku_id TEXT NOT NULL REFERENCES skus(id) ON DELETE CASCADE,
			attribute_id TEXT NOT NULL REFERENCES attribute_defs(id) ON DELETE CASCADE,
			locale TEXT NOT NULL DEFAULT 'zh-CN',
			value_json TEXT NOT NULL DEFAULT '""',
			translation_status TEXT NOT NULL DEFAULT 'draft' CHECK(translation_status IN ('draft','in_review','approved')),
			source_version INTEGER NOT NULL DEFAULT 1,
			updated_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(sku_id, attribute_id, locale)
		);`,
		`CREATE TABLE IF NOT EXISTS product_locales (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
			locale TEXT NOT NULL,
			title TEXT NOT NULL DEFAULT '',
			subtitle TEXT NOT NULL DEFAULT '',
			description_html TEXT NOT NULL DEFAULT '',
			description_text TEXT NOT NULL DEFAULT '',
			translation_status TEXT NOT NULL DEFAULT 'draft' CHECK(translation_status IN ('draft','in_review','approved')),
			source_revision INTEGER NOT NULL DEFAULT 0,
			updated_by INTEGER NOT NULL DEFAULT 0,
			updated_by_name TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(product_id, locale)
		);`,
		`CREATE TABLE IF NOT EXISTS files (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			storage_key TEXT NOT NULL UNIQUE,
			orig_name TEXT NOT NULL,
			mime_type TEXT NOT NULL,
			size_bytes INTEGER NOT NULL DEFAULT 0,
			sha256 TEXT NOT NULL DEFAULT '',
			width INTEGER NOT NULL DEFAULT 0,
			height INTEGER NOT NULL DEFAULT 0,
			uploaded_by INTEGER NOT NULL DEFAULT 0,
			uploaded_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_files_ws ON files(workspace_id, domain_id);`,
		`CREATE TABLE IF NOT EXISTS file_refs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_file_refs_file ON file_refs(file_id);`,
		`CREATE TABLE IF NOT EXISTS product_media (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
			sku_id TEXT NOT NULL DEFAULT '',
			file_id TEXT NOT NULL DEFAULT '',
			external_asset_ref TEXT NOT NULL DEFAULT '',
			asset_version TEXT NOT NULL DEFAULT '',
			usage TEXT NOT NULL DEFAULT 'primary' CHECK(usage IN ('primary','detail','manual')),
			locale TEXT NOT NULL DEFAULT 'all',
			position INTEGER NOT NULL DEFAULT 0,
			alt_text TEXT NOT NULL DEFAULT '',
			license_status TEXT NOT NULL DEFAULT 'valid' CHECK(license_status IN ('valid','expired','revoked','unknown')),
			license_expires_at TEXT NOT NULL DEFAULT '',
			license_holder TEXT NOT NULL DEFAULT '',
			width INTEGER NOT NULL DEFAULT 0,
			height INTEGER NOT NULL DEFAULT 0,
			sha256 TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			CHECK((file_id != '' AND external_asset_ref = '') OR (file_id = '' AND external_asset_ref != ''))
		);`,
		`CREATE INDEX IF NOT EXISTS idx_product_media_prod ON product_media(product_id, sku_id, usage, position);`,
		`CREATE TABLE IF NOT EXISTS channel_rule_versions (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			channel_code TEXT NOT NULL,
			channel_name TEXT NOT NULL,
			version_no INTEGER NOT NULL,
			schema_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','superseded')),
			published_by INTEGER NOT NULL DEFAULT 0,
			published_at TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, channel_code, version_no)
		);`,
		`CREATE TABLE IF NOT EXISTS channel_mappings (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			rule_version_id TEXT NOT NULL REFERENCES channel_rule_versions(id) ON DELETE CASCADE,
			source_field TEXT NOT NULL,
			target_field TEXT NOT NULL,
			transform_rule TEXT NOT NULL DEFAULT 'none' CHECK(transform_rule IN ('none','trim','upper','lower','prefix_zero_text','strip_html','truncate_80','decimal_2')),
			sort_order INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS product_revisions (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
			revision_no INTEGER NOT NULL,
			content_json TEXT NOT NULL DEFAULT '{}',
			media_manifest_json TEXT NOT NULL DEFAULT '[]',
			status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_review','approved','published','returned','superseded')),
			author_id INTEGER NOT NULL DEFAULT 0,
			author_name TEXT NOT NULL DEFAULT '',
			reviewer_id INTEGER NOT NULL DEFAULT 0,
			reviewer_name TEXT NOT NULL DEFAULT '',
			review_note TEXT NOT NULL DEFAULT '',
			submitted_at TEXT NOT NULL DEFAULT '',
			reviewed_at TEXT NOT NULL DEFAULT '',
			published_at TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(product_id, revision_no)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_revisions_product ON product_revisions(product_id, revision_no DESC);`,
		`CREATE TABLE IF NOT EXISTS validations (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
			revision_id TEXT NOT NULL DEFAULT '',
			rule_version_id TEXT NOT NULL REFERENCES channel_rule_versions(id) ON DELETE CASCADE,
			result_json TEXT NOT NULL DEFAULT '[]',
			completeness_scaled INTEGER NOT NULL DEFAULT 0,
			satisfied_count INTEGER NOT NULL DEFAULT 0,
			total_count INTEGER NOT NULL DEFAULT 0,
			blocking_count INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_validations_prod ON validations(product_id, rule_version_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS channel_exports (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
			revision_id TEXT NOT NULL REFERENCES product_revisions(id) ON DELETE CASCADE,
			channel_code TEXT NOT NULL,
			rule_version_id TEXT NOT NULL REFERENCES channel_rule_versions(id),
			format TEXT NOT NULL DEFAULT 'json' CHECK(format IN ('csv','json','zip')),
			sku_filter_json TEXT NOT NULL DEFAULT '[]',
			manifest_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','validating','building','ready','failed')),
			file_id TEXT NOT NULL DEFAULT '',
			error_message TEXT NOT NULL DEFAULT '',
			job_id TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_exports_ws ON channel_exports(workspace_id, domain_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS channel_receipts (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			export_id TEXT NOT NULL REFERENCES channel_exports(id) ON DELETE CASCADE,
			external_batch TEXT NOT NULL,
			status TEXT NOT NULL CHECK(status IN ('recorded','accepted','partial','rejected')),
			accepted_skus_json TEXT NOT NULL DEFAULT '[]',
			rejected_skus_json TEXT NOT NULL DEFAULT '[]',
			reason TEXT NOT NULL DEFAULT '',
			recorded_by INTEGER NOT NULL DEFAULT 0,
			recorded_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_receipts_export ON channel_receipts(export_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS product_shares (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
			revision_id TEXT NOT NULL REFERENCES product_revisions(id) ON DELETE CASCADE,
			title TEXT NOT NULL DEFAULT '',
			projection_json TEXT NOT NULL DEFAULT '{}',
			token_digest TEXT NOT NULL UNIQUE,
			token_preview TEXT NOT NULL DEFAULT '',
			raw_token TEXT NOT NULL DEFAULT '',
			passcode_digest TEXT NOT NULL DEFAULT '',
			expires_at TEXT NOT NULL DEFAULT '',
			revoked_at TEXT NOT NULL DEFAULT '',
			view_count INTEGER NOT NULL DEFAULT 0,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_shares_product ON product_shares(product_id, revoked_at);`,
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
		`CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, lease_until);`,
		`CREATE TABLE IF NOT EXISTS import_runs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			kind TEXT NOT NULL DEFAULT 'products',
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
		`CREATE INDEX IF NOT EXISTS idx_import_rows_run ON import_rows(import_run_id, row_num);`,
		`CREATE TABLE IF NOT EXISTS export_runs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'default',
			kind TEXT NOT NULL DEFAULT 'catalog_csv',
			filter_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'ready',
			file_id TEXT NOT NULL DEFAULT '',
			row_count INTEGER NOT NULL DEFAULT 0,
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
