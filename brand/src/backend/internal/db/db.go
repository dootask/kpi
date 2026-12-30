package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

func Open(dataDir string) (*sql.DB, error) {
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, fmt.Errorf("create data dir: %w", err)
	}
	if err := os.MkdirAll(filepath.Join(dataDir, "files"), 0o755); err != nil {
		return nil, fmt.Errorf("create files dir: %w", err)
	}
	dbPath := filepath.Join(dataDir, "brand.sqlite")
	dsn := fmt.Sprintf("file:%s?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=synchronous(NORMAL)", dbPath)
	sqlDB, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	// WAL mode supports concurrent readers alongside serialized busy_timeout writers.
	sqlDB.SetMaxOpenConns(8)
	sqlDB.SetMaxIdleConns(4)

	if err := sqlDB.Ping(); err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}
	for _, p := range []string{
		"PRAGMA foreign_keys = ON;",
		"PRAGMA journal_mode = WAL;",
		"PRAGMA busy_timeout = 5000;",
	} {
		if _, err := sqlDB.Exec(p); err != nil {
			_ = sqlDB.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}
	if err := Migrate(sqlDB); err != nil {
		_ = sqlDB.Close()
		return nil, err
	}
	return sqlDB, nil
}

func Migrate(sqlDB *sql.DB) error {
	_, err := sqlDB.Exec(schemaSQL)
	if err != nil {
		return fmt.Errorf("migrate schema: %w", err)
	}
	return nil
}

const schemaSQL = `
CREATE TABLE IF NOT EXISTS role_bindings (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	user_id INTEGER NOT NULL,
	role TEXT NOT NULL CHECK(role IN ('admin','brand_reviewer','copyright_reviewer','designer','viewer')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, user_id, role)
);

CREATE TABLE IF NOT EXISTS audit_events (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	actor_id INTEGER NOT NULL,
	actor_name TEXT NOT NULL,
	action TEXT NOT NULL,
	entity_kind TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	before_version INTEGER NOT NULL DEFAULT 0,
	after_version INTEGER NOT NULL DEFAULT 0,
	reason TEXT NOT NULL DEFAULT '',
	source TEXT NOT NULL DEFAULT 'api',
	request_id TEXT NOT NULL DEFAULT '',
	detail_json TEXT NOT NULL DEFAULT '{}',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_ws_created ON audit_events(workspace_id, domain_id, created_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	idem_key TEXT NOT NULL,
	method TEXT NOT NULL,
	path TEXT NOT NULL,
	payload_hash TEXT NOT NULL,
	status_code INTEGER NOT NULL,
	response_body TEXT NOT NULL,
	created_at TEXT NOT NULL,
	UNIQUE(workspace_id, domain_id, idem_key, method, path)
);

CREATE TABLE IF NOT EXISTS jobs (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	kind TEXT NOT NULL CHECK(kind IN ('rendition','export','import')),
	ref_id TEXT NOT NULL DEFAULT '',
	dedupe_key TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL CHECK(status IN ('queued','processing','ready','failed')),
	attempts INTEGER NOT NULL DEFAULT 0,
	lease_until TEXT NOT NULL DEFAULT '',
	error_message TEXT NOT NULL DEFAULT '',
	payload_json TEXT NOT NULL DEFAULT '{}',
	result_json TEXT NOT NULL DEFAULT '{}',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_jobs_ws_status ON jobs(workspace_id, domain_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS outbox (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	topic TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	original_name TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	detected_kind TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK(byte_size >= 0),
	sha256 TEXT NOT NULL,
	width INTEGER NOT NULL DEFAULT 0,
	height INTEGER NOT NULL DEFAULT 0,
	storage_key TEXT NOT NULL UNIQUE,
	category TEXT NOT NULL CHECK(category IN ('original','preview','rendition','license','export','guideline')),
	uploaded_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_files_ws_sha ON files(workspace_id, domain_id, sha256);

CREATE TABLE IF NOT EXISTS file_refs (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	file_id TEXT NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
	entity_kind TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_runs (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	kind TEXT NOT NULL DEFAULT 'assets',
	file_name TEXT NOT NULL,
	status TEXT NOT NULL CHECK(status IN ('previewed','committed','failed')),
	total_rows INTEGER NOT NULL DEFAULT 0,
	valid_rows INTEGER NOT NULL DEFAULT 0,
	error_rows INTEGER NOT NULL DEFAULT 0,
	created_rows INTEGER NOT NULL DEFAULT 0,
	skipped_rows INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS import_rows (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	import_run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
	row_no INTEGER NOT NULL,
	source_key TEXT NOT NULL,
	status TEXT NOT NULL CHECK(status IN ('valid','duplicate','error','committed')),
	error_message TEXT NOT NULL DEFAULT '',
	row_json TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS export_runs (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	kind TEXT NOT NULL,
	status TEXT NOT NULL CHECK(status IN ('queued','processing','ready','failed')),
	file_id TEXT REFERENCES files(id) ON DELETE RESTRICT,
	file_name TEXT NOT NULL DEFAULT '',
	byte_size INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS task_links (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	entity_kind TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	host_task_id INTEGER NOT NULL,
	task_title TEXT NOT NULL,
	created_by INTEGER NOT NULL,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS retention_holds (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	entity_kind TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	reason TEXT NOT NULL,
	active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
	created_by INTEGER NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_settings (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	settings_json TEXT NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id)
);

CREATE TABLE IF NOT EXISTS templates (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	code TEXT NOT NULL,
	title TEXT NOT NULL,
	kind TEXT NOT NULL,
	current_version INTEGER NOT NULL DEFAULT 1,
	schema_json TEXT NOT NULL DEFAULT '{}',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, code)
);

CREATE TABLE IF NOT EXISTS template_versions (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
	version_no INTEGER NOT NULL,
	schema_json TEXT NOT NULL,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	UNIQUE(workspace_id, domain_id, template_id, version_no)
);

-- === Domain Tables (§3 ③) ===

CREATE TABLE IF NOT EXISTS brands (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	code TEXT NOT NULL,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	owner_id INTEGER NOT NULL DEFAULT 0,
	owner_name TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, code)
);

CREATE TABLE IF NOT EXISTS assets (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE RESTRICT,
	code TEXT NOT NULL,
	type TEXT NOT NULL CHECK(type IN ('logo','photo','poster','font','guideline','vector','source_file','other')),
	title TEXT NOT NULL,
	series TEXT NOT NULL DEFAULT '',
	campaign_tag TEXT NOT NULL DEFAULT '',
	tags_json TEXT NOT NULL DEFAULT '[]',
	locale TEXT NOT NULL DEFAULT 'zh-CN',
	color_mode TEXT NOT NULL DEFAULT 'RGB',
	author_name TEXT NOT NULL DEFAULT '',
	source_origin TEXT NOT NULL DEFAULT '',
	owner_id INTEGER NOT NULL DEFAULT 0,
	owner_name TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','archived','withdrawn')),
	current_version_id TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, code)
);
CREATE INDEX IF NOT EXISTS idx_assets_ws_brand_status ON assets(workspace_id, domain_id, brand_id, status);

CREATE TABLE IF NOT EXISTS asset_versions (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
	version_no INTEGER NOT NULL CHECK(version_no >= 1),
	file_id TEXT NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
	preview_file_id TEXT REFERENCES files(id) ON DELETE RESTRICT,
	author_id INTEGER NOT NULL DEFAULT 0,
	author_name TEXT NOT NULL DEFAULT '',
	reviewer_id INTEGER NOT NULL DEFAULT 0,
	reviewer_name TEXT NOT NULL DEFAULT '',
	digest TEXT NOT NULL,
	width INTEGER NOT NULL DEFAULT 0,
	height INTEGER NOT NULL DEFAULT 0,
	color_mode TEXT NOT NULL DEFAULT 'RGB',
	notes TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL CHECK(status IN ('draft','reviewing','approved','active','superseded','withdrawn','returned')),
	withdrawn_reason TEXT NOT NULL DEFAULT '',
	replacement_version_id TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, asset_id, version_no)
);
CREATE INDEX IF NOT EXISTS idx_av_ws_asset ON asset_versions(workspace_id, domain_id, asset_id, version_no DESC);
CREATE INDEX IF NOT EXISTS idx_av_ws_digest ON asset_versions(workspace_id, domain_id, digest);

CREATE TABLE IF NOT EXISTS asset_relations (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
	source TEXT NOT NULL,
	external_key TEXT NOT NULL,
	relation TEXT NOT NULL DEFAULT 'linked',
	created_at TEXT NOT NULL,
	UNIQUE(workspace_id, domain_id, asset_id, source, external_key)
);

CREATE TABLE IF NOT EXISTS guideline_versions (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE RESTRICT,
	version_no INTEGER NOT NULL CHECK(version_no >= 1),
	title TEXT NOT NULL,
	rules_json TEXT NOT NULL,
	file_id TEXT REFERENCES files(id) ON DELETE RESTRICT,
	author_id INTEGER NOT NULL DEFAULT 0,
	author_name TEXT NOT NULL DEFAULT '',
	publisher_id INTEGER NOT NULL DEFAULT 0,
	publisher_name TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL CHECK(status IN ('draft','published','superseded','archived')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, brand_id, version_no)
);

CREATE TABLE IF NOT EXISTS asset_guidelines (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	asset_version_id TEXT NOT NULL REFERENCES asset_versions(id) ON DELETE RESTRICT,
	guideline_version_id TEXT NOT NULL REFERENCES guideline_versions(id) ON DELETE RESTRICT,
	variant_key TEXT NOT NULL DEFAULT 'primary',
	created_at TEXT NOT NULL,
	UNIQUE(workspace_id, domain_id, asset_version_id, guideline_version_id)
);

CREATE TABLE IF NOT EXISTS licenses (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	code TEXT NOT NULL,
	title TEXT NOT NULL,
	holder TEXT NOT NULL,
	valid_from TEXT NOT NULL,
	valid_to TEXT NOT NULL,
	territory_json TEXT NOT NULL DEFAULT '["GLOBAL"]',
	media_json TEXT NOT NULL DEFAULT '["digital","print"]',
	project_scope TEXT NOT NULL DEFAULT '',
	commercial_allowed INTEGER NOT NULL DEFAULT 1 CHECK(commercial_allowed IN (0,1)),
	redistribution_allowed INTEGER NOT NULL DEFAULT 0 CHECK(redistribution_allowed IN (0,1)),
	embedding_allowed INTEGER NOT NULL DEFAULT 0 CHECK(embedding_allowed IN (0,1)),
	seat_limit INTEGER NOT NULL DEFAULT 0 CHECK(seat_limit >= 0),
	renewal_owner_id INTEGER NOT NULL DEFAULT 0,
	renewal_owner_name TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	verified_by INTEGER NOT NULL DEFAULT 0,
	verified_by_name TEXT NOT NULL DEFAULT '',
	revoked_by INTEGER NOT NULL DEFAULT 0,
	revoke_reason TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL CHECK(status IN ('unverified','verified','expired','revoked')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, code)
);
CREATE INDEX IF NOT EXISTS idx_licenses_ws_status_valid ON licenses(workspace_id, domain_id, status, valid_to);

CREATE TABLE IF NOT EXISTS license_files (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
	file_id TEXT NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
	created_at TEXT NOT NULL,
	UNIQUE(workspace_id, domain_id, license_id, file_id)
);

CREATE TABLE IF NOT EXISTS asset_licenses (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	asset_version_id TEXT NOT NULL REFERENCES asset_versions(id) ON DELETE RESTRICT,
	license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE RESTRICT,
	scope_note TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	UNIQUE(workspace_id, domain_id, asset_version_id, license_id)
);

CREATE TABLE IF NOT EXISTS font_packages (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	asset_version_id TEXT NOT NULL REFERENCES asset_versions(id) ON DELETE RESTRICT,
	family TEXT NOT NULL,
	style TEXT NOT NULL DEFAULT 'Regular',
	license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE RESTRICT,
	internal_use_allowed INTEGER NOT NULL DEFAULT 1 CHECK(internal_use_allowed IN (0,1)),
	embedding_allowed INTEGER NOT NULL DEFAULT 0 CHECK(embedding_allowed IN (0,1)),
	external_file_allowed INTEGER NOT NULL DEFAULT 0 CHECK(external_file_allowed IN (0,1)),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, asset_version_id)
);

CREATE TABLE IF NOT EXISTS font_seat_assignments (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	asset_version_id TEXT NOT NULL REFERENCES asset_versions(id) ON DELETE RESTRICT,
	license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE RESTRICT,
	user_id INTEGER NOT NULL,
	user_name TEXT NOT NULL,
	assigned_at TEXT NOT NULL,
	revoked_at TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_font_seat_active
	ON font_seat_assignments(workspace_id, domain_id, asset_version_id, user_id)
	WHERE revoked_at = '';

CREATE TABLE IF NOT EXISTS rendition_presets (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	code TEXT NOT NULL,
	version_no INTEGER NOT NULL DEFAULT 1 CHECK(version_no >= 1),
	title TEXT NOT NULL,
	width INTEGER NOT NULL CHECK(width > 0 AND width <= 4096),
	height INTEGER NOT NULL CHECK(height > 0 AND height <= 4096),
	fit TEXT NOT NULL CHECK(fit IN ('crop','cover','contain')),
	focal_x REAL NOT NULL DEFAULT 0.5 CHECK(focal_x >= 0.0 AND focal_x <= 1.0),
	focal_y REAL NOT NULL DEFAULT 0.5 CHECK(focal_y >= 0.0 AND focal_y <= 1.0),
	format TEXT NOT NULL CHECK(format IN ('png','jpeg')),
	background TEXT NOT NULL DEFAULT '#FFFFFF',
	quality INTEGER NOT NULL DEFAULT 90 CHECK(quality >= 10 AND quality <= 100),
	watermark_policy TEXT NOT NULL DEFAULT 'none' CHECK(watermark_policy IN ('none','subtle_text','corner_tag')),
	status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, code, version_no)
);

CREATE TABLE IF NOT EXISTS renditions (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	asset_version_id TEXT NOT NULL REFERENCES asset_versions(id) ON DELETE RESTRICT,
	preset_id TEXT NOT NULL REFERENCES rendition_presets(id) ON DELETE RESTRICT,
	params_digest TEXT NOT NULL,
	file_id TEXT REFERENCES files(id) ON DELETE RESTRICT,
	width INTEGER NOT NULL DEFAULT 0,
	height INTEGER NOT NULL DEFAULT 0,
	byte_size INTEGER NOT NULL DEFAULT 0,
	error_message TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL CHECK(status IN ('queued','processing','ready','failed')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, asset_version_id, params_digest)
);

CREATE TABLE IF NOT EXISTS collections (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	code TEXT NOT NULL,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	campaign_name TEXT NOT NULL DEFAULT '',
	owner_id INTEGER NOT NULL DEFAULT 0,
	owner_name TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft','active','archived')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1,
	UNIQUE(workspace_id, domain_id, code)
);

CREATE TABLE IF NOT EXISTS collection_items (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
	asset_version_id TEXT NOT NULL REFERENCES asset_versions(id) ON DELETE RESTRICT,
	preset_id TEXT REFERENCES rendition_presets(id) ON DELETE RESTRICT,
	include_original INTEGER NOT NULL DEFAULT 0 CHECK(include_original IN (0,1)),
	position INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS share_grants (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE RESTRICT,
	title TEXT NOT NULL,
	purpose TEXT NOT NULL DEFAULT 'partner_distribution',
	territory TEXT NOT NULL DEFAULT 'CN',
	media_channel TEXT NOT NULL DEFAULT 'digital',
	allow_original INTEGER NOT NULL DEFAULT 0 CHECK(allow_original IN (0,1)),
	projection_json TEXT NOT NULL DEFAULT '{}',
	token_digest TEXT NOT NULL UNIQUE,
	demo_token TEXT NOT NULL DEFAULT '',
	password_digest TEXT NOT NULL DEFAULT '',
	expires_at TEXT NOT NULL,
	max_downloads INTEGER NOT NULL DEFAULT 0 CHECK(max_downloads >= 0),
	failed_password_attempts INTEGER NOT NULL DEFAULT 0,
	locked_until TEXT NOT NULL DEFAULT '',
	revoked_at TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	row_version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_share_grants_ws_coll ON share_grants(workspace_id, domain_id, collection_id, expires_at);

CREATE TABLE IF NOT EXISTS share_sessions (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	grant_id TEXT NOT NULL REFERENCES share_grants(id) ON DELETE CASCADE,
	session_digest TEXT NOT NULL UNIQUE,
	expires_at TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS share_downloads (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	grant_id TEXT NOT NULL REFERENCES share_grants(id) ON DELETE RESTRICT,
	request_key TEXT NOT NULL,
	asset_version_id TEXT NOT NULL REFERENCES asset_versions(id) ON DELETE RESTRICT,
	preset_id TEXT NOT NULL DEFAULT '',
	manifest_digest TEXT NOT NULL DEFAULT '',
	state TEXT NOT NULL CHECK(state IN ('reserved','completed','released','rejected')),
	reserved_until TEXT NOT NULL DEFAULT '',
	completed_at TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE(workspace_id, domain_id, grant_id, request_key)
);
CREATE INDEX IF NOT EXISTS idx_share_dl_grant_state ON share_downloads(grant_id, state);

CREATE TABLE IF NOT EXISTS download_grants (
	id TEXT PRIMARY KEY,
	workspace_id TEXT NOT NULL,
	domain_id TEXT NOT NULL,
	asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
	asset_version_id TEXT NOT NULL REFERENCES asset_versions(id) ON DELETE RESTRICT,
	preset_id TEXT NOT NULL DEFAULT '',
	user_id INTEGER NOT NULL,
	user_name TEXT NOT NULL,
	purpose TEXT NOT NULL,
	territory TEXT NOT NULL DEFAULT 'CN',
	media_channel TEXT NOT NULL DEFAULT 'digital',
	license_id TEXT NOT NULL DEFAULT '',
	granted INTEGER NOT NULL CHECK(granted IN (0,1)),
	block_reason TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dl_grants_ws_asset ON download_grants(workspace_id, domain_id, asset_id, created_at DESC);
`
