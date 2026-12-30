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
	for _, sub := range []string{"blobs", "exports"} {
		if err := os.MkdirAll(filepath.Join(dataDir, sub), 0o755); err != nil {
			return nil, fmt.Errorf("create %s dir: %w", sub, err)
		}
	}
	return OpenPath(filepath.Join(dataDir, "vuln.db"))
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
		// C3 Common tables
		`CREATE TABLE IF NOT EXISTS settings (
			key TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			value_json TEXT NOT NULL,
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS role_bindings (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			user_id INTEGER NOT NULL,
			display_name TEXT NOT NULL DEFAULT '',
			role TEXT NOT NULL CHECK(role IN ('security_admin','security_ops','system_owner','fixer','verifier','auditor','viewer')),
			system_ids_json TEXT NOT NULL DEFAULT '[]',
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
			updated_by INTEGER NOT NULL DEFAULT 0,
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, user_id)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_role_bindings_user ON role_bindings(workspace_id, user_id, status);`,
		`CREATE TABLE IF NOT EXISTS audit_events (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			action TEXT NOT NULL,
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			actor_role TEXT NOT NULL DEFAULT '',
			before_json TEXT NOT NULL DEFAULT '',
			after_json TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL DEFAULT '',
			source TEXT NOT NULL DEFAULT 'api',
			request_id TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_audit_events_ws ON audit_events(workspace_id, domain_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS idempotency_keys (
			key TEXT NOT NULL,
			scope TEXT NOT NULL,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			request_hash TEXT NOT NULL,
			response_status INTEGER NOT NULL,
			response_body TEXT NOT NULL,
			created_at TEXT NOT NULL,
			PRIMARY KEY(key, scope)
		);`,
		`CREATE TABLE IF NOT EXISTS jobs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			kind TEXT NOT NULL,
			dedup_key TEXT NOT NULL UNIQUE,
			status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','completed','failed')),
			payload_json TEXT NOT NULL DEFAULT '{}',
			result_json TEXT NOT NULL DEFAULT '{}',
			attempts INTEGER NOT NULL DEFAULT 0,
			max_attempts INTEGER NOT NULL DEFAULT 3,
			lease_until TEXT NOT NULL DEFAULT '',
			last_error TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, updated_at);`,
		`CREATE TABLE IF NOT EXISTS outbox (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			event_type TEXT NOT NULL,
			dedup_key TEXT NOT NULL UNIQUE,
			channel TEXT NOT NULL DEFAULT 'app_message',
			recipient_key TEXT NOT NULL DEFAULT '',
			payload_json TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed','needs_verification')),
			attempts INTEGER NOT NULL DEFAULT 0,
			last_error TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox(status, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS files (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			file_key TEXT NOT NULL UNIQUE,
			sha256 TEXT NOT NULL,
			filename TEXT NOT NULL,
			content_type TEXT NOT NULL,
			size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0),
			uploaded_by INTEGER NOT NULL DEFAULT 0,
			uploaded_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_files_ws ON files(workspace_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS file_refs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			file_id TEXT NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			system_id TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_file_refs_entity ON file_refs(entity_type, entity_id);`,
		`CREATE TABLE IF NOT EXISTS import_runs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			kind TEXT NOT NULL DEFAULT 'scan_import',
			format TEXT NOT NULL,
			source TEXT NOT NULL,
			system_id TEXT NOT NULL DEFAULT '',
			external_run_key TEXT NOT NULL DEFAULT '',
			scope_manifest TEXT NOT NULL DEFAULT '',
			is_complete_scope INTEGER NOT NULL DEFAULT 0,
			coverage_proof TEXT NOT NULL DEFAULT '',
			file_id TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'previewed' CHECK(status IN ('previewed','committed','failed')),
			total_rows INTEGER NOT NULL DEFAULT 0,
			valid_rows INTEGER NOT NULL DEFAULT 0,
			error_rows INTEGER NOT NULL DEFAULT 0,
			redacted_count INTEGER NOT NULL DEFAULT 0,
			remote_url_blocked INTEGER NOT NULL DEFAULT 0,
			warnings_json TEXT NOT NULL DEFAULT '[]',
			scan_run_id TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS import_rows (
			id TEXT PRIMARY KEY,
			import_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
			row_no INTEGER NOT NULL,
			valid INTEGER NOT NULL DEFAULT 1,
			error_text TEXT NOT NULL DEFAULT '',
			payload_json TEXT NOT NULL,
			UNIQUE(import_id, row_no)
		);`,
		`CREATE TABLE IF NOT EXISTS export_runs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			kind TEXT NOT NULL,
			filter_snapshot TEXT NOT NULL DEFAULT '{}',
			timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
			row_count INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('pending','completed','failed','expired')),
			file_path TEXT NOT NULL DEFAULT '',
			expires_at TEXT NOT NULL,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS task_links (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			external_task_id TEXT NOT NULL,
			task_title TEXT NOT NULL,
			project_id TEXT NOT NULL DEFAULT '',
			assignee_name TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			UNIQUE(workspace_id, entity_type, entity_id, external_task_id)
		);`,
		`CREATE TABLE IF NOT EXISTS retention_holds (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			reason TEXT NOT NULL,
			active INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS templates (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			format TEXT NOT NULL CHECK(format IN ('csv','json','sarif')),
			latest_version INTEGER NOT NULL DEFAULT 1,
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft','active','archived')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, code)
		);`,
		`CREATE TABLE IF NOT EXISTS template_versions (
			id TEXT PRIMARY KEY,
			template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
			version_no INTEGER NOT NULL,
			mapping_json TEXT NOT NULL,
			sample_content TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			UNIQUE(template_id, version_no)
		);`,
		`CREATE TABLE IF NOT EXISTS saved_views (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			user_id INTEGER NOT NULL,
			tab TEXT NOT NULL,
			name TEXT NOT NULL,
			filter_json TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,

		// Section 4.③ Domain tables
		`CREATE TABLE IF NOT EXISTS systems (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			code TEXT NOT NULL,
			name TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			owner_id INTEGER NOT NULL DEFAULT 0,
			owner_name TEXT NOT NULL DEFAULT '',
			criticality TEXT NOT NULL DEFAULT 'medium' CHECK(criticality IN ('critical','high','medium','low')),
			exposure TEXT NOT NULL DEFAULT 'internal' CHECK(exposure IN ('internet_facing','internal_dmz','internal','isolated')),
			status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, code)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_systems_ws ON systems(workspace_id, domain_id, status);`,
		`CREATE TABLE IF NOT EXISTS asset_refs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			system_id TEXT NOT NULL REFERENCES systems(id) ON DELETE RESTRICT,
			source TEXT NOT NULL,
			external_key TEXT NOT NULL,
			locator_redacted TEXT NOT NULL,
			component_name TEXT NOT NULL DEFAULT '',
			environment TEXT NOT NULL DEFAULT 'production',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, source, external_key)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_asset_refs_sys ON asset_refs(system_id);`,
		`CREATE TABLE IF NOT EXISTS vulnerability_defs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			namespace TEXT NOT NULL,
			rule_key TEXT NOT NULL,
			title TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			cve TEXT NOT NULL DEFAULT '',
			cwe TEXT NOT NULL DEFAULT '',
			cvss_version TEXT NOT NULL DEFAULT '',
			cvss_vector TEXT NOT NULL DEFAULT '',
			cvss_score_scaled INTEGER NOT NULL DEFAULT -1,
			kev_flag INTEGER NOT NULL DEFAULT 0,
			kev_source_date TEXT NOT NULL DEFAULT '',
			advisory_summary TEXT NOT NULL DEFAULT '',
			patch_available TEXT NOT NULL DEFAULT 'unknown' CHECK(patch_available IN ('yes','no','unknown')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, namespace, rule_key)
		);`,
		`CREATE TABLE IF NOT EXISTS scan_runs (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			source TEXT NOT NULL,
			format TEXT NOT NULL DEFAULT 'json',
			external_run_key TEXT NOT NULL,
			file_id TEXT NOT NULL DEFAULT '',
			system_id TEXT NOT NULL DEFAULT '',
			started_at TEXT NOT NULL,
			completed_at TEXT NOT NULL DEFAULT '',
			scope_manifest TEXT NOT NULL DEFAULT '',
			is_complete_scope INTEGER NOT NULL DEFAULT 0,
			coverage_proof TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'uploaded' CHECK(status IN ('uploaded','validating','ready','committed','failed')),
			total_rows INTEGER NOT NULL DEFAULT 0,
			imported_rows INTEGER NOT NULL DEFAULT 0,
			merged_count INTEGER NOT NULL DEFAULT 0,
			new_instances INTEGER NOT NULL DEFAULT 0,
			reopened_count INTEGER NOT NULL DEFAULT 0,
			suggested_retest_count INTEGER NOT NULL DEFAULT 0,
			error_rows INTEGER NOT NULL DEFAULT 0,
			uncovered_count INTEGER NOT NULL DEFAULT 0,
			redacted_count INTEGER NOT NULL DEFAULT 0,
			remote_url_blocked INTEGER NOT NULL DEFAULT 0,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, source, external_run_key)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_scan_runs_ws ON scan_runs(workspace_id, domain_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS observations (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			scan_id TEXT NOT NULL REFERENCES scan_runs(id) ON DELETE RESTRICT,
			asset_id TEXT NOT NULL REFERENCES asset_refs(id) ON DELETE RESTRICT,
			definition_id TEXT NOT NULL REFERENCES vulnerability_defs(id) ON DELETE RESTRICT,
			location_hash TEXT NOT NULL,
			component_location TEXT NOT NULL DEFAULT '',
			source_finding_key TEXT NOT NULL,
			evidence_redacted TEXT NOT NULL DEFAULT '',
			fixed_version TEXT NOT NULL DEFAULT '',
			raw_severity TEXT NOT NULL DEFAULT 'unknown',
			observed_at TEXT NOT NULL,
			created_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, scan_id, source_finding_key)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_observations_fingerprint ON observations(workspace_id, domain_id, asset_id, definition_id, location_hash);`,
		`CREATE TABLE IF NOT EXISTS instances (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			instance_code TEXT NOT NULL UNIQUE,
			system_id TEXT NOT NULL REFERENCES systems(id) ON DELETE RESTRICT,
			asset_id TEXT NOT NULL REFERENCES asset_refs(id) ON DELETE RESTRICT,
			definition_id TEXT NOT NULL REFERENCES vulnerability_defs(id) ON DELETE RESTRICT,
			location_hash TEXT NOT NULL,
			component_location TEXT NOT NULL DEFAULT '',
			first_seen TEXT NOT NULL,
			last_seen TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'new' CHECK(status IN (
				'new','triaged','assigned','remediating','pending_retest',
				'resolved','reopened',
				'false_positive_pending','false_positive',
				'exception_pending','accepted_risk','merged'
			)),
			priority TEXT NOT NULL DEFAULT 'unknown' CHECK(priority IN ('critical','high','medium','low','unknown')),
			original_priority TEXT NOT NULL DEFAULT 'unknown',
			sla_due TEXT NOT NULL DEFAULT '',
			original_sla_due TEXT NOT NULL DEFAULT '',
			is_overdue INTEGER NOT NULL DEFAULT 0,
			cycle_no INTEGER NOT NULL DEFAULT 1 CHECK(cycle_no >= 1),
			owner_id INTEGER NOT NULL DEFAULT 0,
			owner_name TEXT NOT NULL DEFAULT '',
			fix_submitter_id INTEGER NOT NULL DEFAULT 0,
			fix_submitter_name TEXT NOT NULL DEFAULT '',
			fix_change_ref TEXT NOT NULL DEFAULT '',
			fix_evidence TEXT NOT NULL DEFAULT '',
			blocked_reason TEXT NOT NULL DEFAULT '',
			last_retest_suggestion TEXT NOT NULL DEFAULT '',
			resolved_at TEXT NOT NULL DEFAULT '',
			resolved_duration_sec INTEGER NOT NULL DEFAULT 0,
			merged_into_id TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(workspace_id, domain_id, asset_id, definition_id, location_hash)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_instances_ws_status_sla ON instances(workspace_id, domain_id, status, sla_due);`,
		`CREATE INDEX IF NOT EXISTS idx_instances_sys ON instances(system_id, status, priority);`,
		`CREATE TABLE IF NOT EXISTS instance_cycles (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
			cycle_no INTEGER NOT NULL CHECK(cycle_no >= 1),
			opened_at TEXT NOT NULL,
			resolved_at TEXT NOT NULL DEFAULT '',
			duration_sec INTEGER NOT NULL DEFAULT 0,
			original_sla_due TEXT NOT NULL DEFAULT '',
			effective_sla_due TEXT NOT NULL DEFAULT '',
			outcome TEXT NOT NULL DEFAULT 'open' CHECK(outcome IN ('open','resolved','accepted_risk','false_positive','merged')),
			reopen_reason TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			UNIQUE(instance_id, cycle_no)
		);`,
		`CREATE TABLE IF NOT EXISTS instance_observations (
			instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
			observation_id TEXT NOT NULL REFERENCES observations(id) ON DELETE CASCADE,
			created_at TEXT NOT NULL,
			PRIMARY KEY(instance_id, observation_id)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_inst_obs_obs ON instance_observations(observation_id);`,
		`CREATE TABLE IF NOT EXISTS identity_aliases (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
			source TEXT NOT NULL,
			fingerprint TEXT NOT NULL,
			alias_kind TEXT NOT NULL DEFAULT 'merge' CHECK(alias_kind IN ('merge','split','rename')),
			reason TEXT NOT NULL DEFAULT '',
			actor_id INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_aliases_inst ON identity_aliases(instance_id);`,
		`CREATE TABLE IF NOT EXISTS remediation_plans (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			plan_code TEXT NOT NULL UNIQUE,
			title TEXT NOT NULL,
			owner_id INTEGER NOT NULL DEFAULT 0,
			owner_name TEXT NOT NULL DEFAULT '',
			target_date TEXT NOT NULL DEFAULT '',
			change_ref TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','completed','cancelled')),
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS plan_instances (
			plan_id TEXT NOT NULL REFERENCES remediation_plans(id) ON DELETE CASCADE,
			instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
			created_at TEXT NOT NULL,
			PRIMARY KEY(plan_id, instance_id)
		);`,
		`CREATE TABLE IF NOT EXISTS retests (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
			cycle_no INTEGER NOT NULL DEFAULT 1,
			scan_run_id TEXT NOT NULL DEFAULT '',
			verifier_id INTEGER NOT NULL,
			verifier_name TEXT NOT NULL DEFAULT '',
			coverage_manifest TEXT NOT NULL DEFAULT '',
			result TEXT NOT NULL CHECK(result IN ('passed','failed')),
			notes TEXT NOT NULL DEFAULT '',
			evidence_file_id TEXT NOT NULL DEFAULT '',
			verified_at TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_retests_inst ON retests(instance_id, verified_at DESC);`,
		`CREATE TABLE IF NOT EXISTS exceptions (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
			type TEXT NOT NULL CHECK(type IN ('false_positive','accepted_risk')),
			reason TEXT NOT NULL,
			compensating_control TEXT NOT NULL DEFAULT '',
			evidence_file_id TEXT NOT NULL DEFAULT '',
			requester_id INTEGER NOT NULL,
			requester_name TEXT NOT NULL DEFAULT '',
			approver_id INTEGER NOT NULL DEFAULT 0,
			approver_name TEXT NOT NULL DEFAULT '',
			expires_at TEXT NOT NULL DEFAULT '',
			previous_status TEXT NOT NULL DEFAULT 'triaged',
			status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','expired','revoked')),
			review_note TEXT NOT NULL DEFAULT '',
			revoke_reason TEXT NOT NULL DEFAULT '',
			row_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_exceptions_inst ON exceptions(instance_id, status);`,
		`CREATE INDEX IF NOT EXISTS idx_exceptions_exp ON exceptions(status, expires_at);`,
		`CREATE TABLE IF NOT EXISTS sla_extensions (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
			cycle_no INTEGER NOT NULL DEFAULT 1,
			original_sla_due TEXT NOT NULL,
			new_sla_due TEXT NOT NULL,
			reason TEXT NOT NULL,
			approver_id INTEGER NOT NULL,
			approver_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS instance_events (
			id TEXT PRIMARY KEY,
			workspace_id TEXT NOT NULL DEFAULT 'default',
			domain_id TEXT NOT NULL DEFAULT 'ecommerce-core',
			instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
			cycle_no INTEGER NOT NULL DEFAULT 1,
			from_state TEXT NOT NULL,
			to_state TEXT NOT NULL,
			action TEXT NOT NULL,
			reason TEXT NOT NULL DEFAULT '',
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_instance_events_inst ON instance_events(instance_id, created_at DESC);`,
	}

	for _, s := range stmts {
		if _, err := sqlDB.Exec(s); err != nil {
			return fmt.Errorf("exec schema stmt: %w\nSQL: %s", err, s)
		}
	}

	_, err := sqlDB.Exec(
		`INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (?, datetime('now'))`,
		schemaVersion,
	)
	return err
}
