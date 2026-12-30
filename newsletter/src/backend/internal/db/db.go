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
	if err := os.MkdirAll(filepath.Join(dataDir, "exports"), 0o755); err != nil {
		return nil, fmt.Errorf("create exports dir: %w", err)
	}

	dbPath := filepath.Join(dataDir, "newsletter.sqlite")
	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)", dbPath)
	sqlDB, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)

	for _, pragma := range []string{
		"PRAGMA foreign_keys = ON;",
		"PRAGMA journal_mode = WAL;",
		"PRAGMA busy_timeout = 5000;",
	} {
		if _, err := sqlDB.Exec(pragma); err != nil {
			_ = sqlDB.Close()
			return nil, fmt.Errorf("exec %s: %w", pragma, err)
		}
	}

	if err := migrate(sqlDB); err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return sqlDB, nil
}

func migrate(db *sql.DB) error {
	schema := `
-- ============================================================
-- C3 Common Tables
-- ============================================================
CREATE TABLE IF NOT EXISTS role_bindings (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','editor','list_admin','reviewer','ops','viewer')),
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
    target_kind TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'api',
    request_id TEXT NOT NULL DEFAULT '',
    before_json TEXT NOT NULL DEFAULT '{}',
    after_json TEXT NOT NULL DEFAULT '{}',
    occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_ws_dom_time ON audit_events(workspace_id, domain_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    idem_key TEXT NOT NULL,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    status_code INTEGER NOT NULL,
    response_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(workspace_id, domain_id, idem_key, method, path)
);

CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    target_id TEXT NOT NULL,
    dedup_key TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK(status IN ('queued','leased','running','completed','failed','cancelled')),
    lease_owner TEXT NOT NULL DEFAULT '',
    lease_until TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_jobs_ws_dom_status ON jobs(workspace_id, domain_id, status, updated_at);

CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    topic TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    storage_key TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    uploaded_by INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS file_refs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
    target_kind TEXT NOT NULL,
    target_id TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_runs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('previewed','committed','failed')),
    source_name TEXT NOT NULL,
    policy_version TEXT NOT NULL DEFAULT 'v1.0',
    total_rows INTEGER NOT NULL DEFAULT 0,
    valid_rows INTEGER NOT NULL DEFAULT 0,
    quarantine_rows INTEGER NOT NULL DEFAULT 0,
    skipped_rows INTEGER NOT NULL DEFAULT 0,
    error_rows INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    committed_at TEXT NOT NULL DEFAULT '',
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS import_rows (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    import_run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
    row_number INTEGER NOT NULL,
    source_key TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL,
    action TEXT NOT NULL,
    issues_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS export_runs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    target_id TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK(status IN ('queued','ready','failed')),
    file_id TEXT NOT NULL DEFAULT '',
    filter_json TEXT NOT NULL DEFAULT '{}',
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    expires_at TEXT NOT NULL DEFAULT '',
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS task_links (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    target_kind TEXT NOT NULL,
    target_id TEXT NOT NULL,
    host_task_id INTEGER NOT NULL,
    task_name TEXT NOT NULL,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS retention_holds (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    scope TEXT NOT NULL,
    reason TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS settings (
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    updated_by INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(workspace_id, domain_id, key)
);

CREATE TABLE IF NOT EXISTS templates (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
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
    subject TEXT NOT NULL,
    html TEXT NOT NULL,
    text_body TEXT NOT NULL,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(workspace_id, domain_id, template_id, version_no)
);

-- ============================================================
-- Newsletter Domain Tables (§2.3)
-- ============================================================
CREATE TABLE IF NOT EXISTS subscribers (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    email_original TEXT NOT NULL,
    email_key TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    locale TEXT NOT NULL DEFAULT 'zh-CN',
    status TEXT NOT NULL CHECK(status IN ('pending','active','unsubscribed','suppressed','quarantined')),
    consent_generation INTEGER NOT NULL DEFAULT 1 CHECK(consent_generation >= 1),
    policy_version TEXT NOT NULL DEFAULT '2027-01',
    source TEXT NOT NULL DEFAULT 'web_form',
    proof_ref TEXT NOT NULL DEFAULT '',
    quarantine_reason TEXT NOT NULL DEFAULT '',
    preferences_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(workspace_id, domain_id, email_key)
);
CREATE INDEX IF NOT EXISTS idx_subscribers_ws_dom_status ON subscribers(workspace_id, domain_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS consent_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    subscriber_id TEXT NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
    generation INTEGER NOT NULL,
    kind TEXT NOT NULL,
    policy_version TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    proof_ref TEXT NOT NULL DEFAULT '',
    actor_id INTEGER NOT NULL DEFAULT 0,
    occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_consent_events_sub ON consent_events(workspace_id, domain_id, subscriber_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS confirmation_tokens (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    subscriber_id TEXT NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
    generation INTEGER NOT NULL,
    token_digest TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lists (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(workspace_id, domain_id, code)
);

CREATE TABLE IF NOT EXISTS memberships (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    subscriber_id TEXT NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'subscribed' CHECK(status IN ('subscribed','unsubscribed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(workspace_id, domain_id, list_id, subscriber_id)
);

CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#2F7AE5',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(workspace_id, domain_id, code)
);

CREATE TABLE IF NOT EXISTS subscriber_tags (
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    subscriber_id TEXT NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY(workspace_id, domain_id, subscriber_id, tag_id)
);

CREATE TABLE IF NOT EXISTS segments (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    rule_json TEXT NOT NULL,
    version_no INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
    created_by INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(workspace_id, domain_id, code, version_no)
);

CREATE TABLE IF NOT EXISTS suppression_entries (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    email_key TEXT NOT NULL,
    email_digest TEXT NOT NULL,
    reason TEXT NOT NULL CHECK(reason IN ('unsubscribed','hard_bounce','complaint','manual')),
    source_event TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
    reviewed_by INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_suppression_active_unique
    ON suppression_entries(workspace_id, domain_id, email_digest, reason)
    WHERE active = 1;
CREATE INDEX IF NOT EXISTS idx_suppression_lookup
    ON suppression_entries(workspace_id, domain_id, email_key, active);

CREATE TABLE IF NOT EXISTS sender_identities (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    reply_to TEXT NOT NULL DEFAULT '',
    unsubscribe_url TEXT NOT NULL DEFAULT '',
    verification_status TEXT NOT NULL DEFAULT 'warning' CHECK(verification_status IN ('unverified','warning','verified')),
    spf_hint TEXT NOT NULL DEFAULT '',
    dkim_hint TEXT NOT NULL DEFAULT '',
    dmarc_hint TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(workspace_id, domain_id, address)
);

CREATE TABLE IF NOT EXISTS smtp_channels (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    name TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'local_mock' CHECK(mode IN ('local_mock','smtp')),
    host TEXT NOT NULL DEFAULT '',
    port INTEGER NOT NULL DEFAULT 587,
    tls_mode TEXT NOT NULL DEFAULT 'starttls' CHECK(tls_mode IN ('starttls','implicit_tls','none')),
    username TEXT NOT NULL DEFAULT '',
    credential_ref TEXT NOT NULL DEFAULT '',
    credential_masked TEXT NOT NULL DEFAULT '',
    callback_secret_ref TEXT NOT NULL DEFAULT '',
    rate_limit_per_min INTEGER NOT NULL DEFAULT 60 CHECK(rate_limit_per_min >= 1),
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','unconfigured','disabled')),
    last_tested_at TEXT NOT NULL DEFAULT '',
    last_test_result TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

-- Write-only isolated credential table: never read back in API responses or logs.
CREATE TABLE IF NOT EXISTS smtp_credentials (
    credential_ref TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    secret_value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    sender_identity_id TEXT NOT NULL DEFAULT '',
    smtp_channel_id TEXT NOT NULL DEFAULT '',
    segment_id TEXT NOT NULL DEFAULT '',
    segment_version INTEGER NOT NULL DEFAULT 1,
    current_version_no INTEGER NOT NULL DEFAULT 1,
    frozen_version_no INTEGER NOT NULL DEFAULT 0,
    schedule_at TEXT NOT NULL DEFAULT '',
    timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
    tracking_enabled INTEGER NOT NULL DEFAULT 0 CHECK(tracking_enabled IN (0,1)),
    tracking_disclosure TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK(status IN ('draft','in_review','approved','scheduled','sending','paused','completed','cancelled')),
    author_id INTEGER NOT NULL,
    author_name TEXT NOT NULL DEFAULT '',
    reviewer_id INTEGER NOT NULL DEFAULT 0,
    reviewer_name TEXT NOT NULL DEFAULT '',
    approved_by INTEGER NOT NULL DEFAULT 0,
    approved_at TEXT NOT NULL DEFAULT '',
    frozen_eligible_count INTEGER NOT NULL DEFAULT 0,
    frozen_excluded_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(workspace_id, domain_id, code)
);
CREATE INDEX IF NOT EXISTS idx_campaigns_ws_dom_status ON campaigns(workspace_id, domain_id, status, schedule_at);

CREATE TABLE IF NOT EXISTS campaign_versions (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    version_no INTEGER NOT NULL,
    subject TEXT NOT NULL,
    preview_text TEXT NOT NULL DEFAULT '',
    html TEXT NOT NULL DEFAULT '',
    text_body TEXT NOT NULL DEFAULT '',
    variable_schema_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_review','approved','frozen','superseded')),
    author_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(workspace_id, domain_id, campaign_id, version_no)
);

CREATE TABLE IF NOT EXISTS deliveries (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    subscriber_id TEXT NOT NULL REFERENCES subscribers(id) ON DELETE RESTRICT,
    email_key TEXT NOT NULL,
    email_original TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    content_version INTEGER NOT NULL,
    consent_generation INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('queued','leased','submitted_to_relay','delivered','failed','uncertain','suppressed','cancelled')),
    attempt_count INTEGER NOT NULL DEFAULT 0,
    message_id TEXT NOT NULL,
    last_smtp_code INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    uncertain_reason TEXT NOT NULL DEFAULT '',
    retry_approved_by INTEGER NOT NULL DEFAULT 0,
    retry_reason TEXT NOT NULL DEFAULT '',
    queued_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(workspace_id, domain_id, campaign_id, subscriber_id)
);
CREATE INDEX IF NOT EXISTS idx_deliveries_campaign_status ON deliveries(workspace_id, domain_id, campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_deliveries_message_id ON deliveries(workspace_id, domain_id, message_id);

CREATE TABLE IF NOT EXISTS send_attempts (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    delivery_id TEXT NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
    phase TEXT NOT NULL,
    smtp_code INTEGER NOT NULL DEFAULT 0,
    result TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL,
    finished_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS delivery_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    delivery_id TEXT NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
    source_event_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('delivered','hard_bounce','soft_bounce','complaint','unsubscribed_in_flight','open','click')),
    detail_json TEXT NOT NULL DEFAULT '{}',
    is_machine_prefetch INTEGER NOT NULL DEFAULT 0 CHECK(is_machine_prefetch IN (0,1)),
    occurred_at TEXT NOT NULL,
    UNIQUE(workspace_id, domain_id, source_event_key)
);

CREATE TABLE IF NOT EXISTS unsubscribe_tokens (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    subscriber_id TEXT NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
    generation INTEGER NOT NULL,
    token_digest TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS simulated_inbox (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    domain_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL DEFAULT '',
    delivery_id TEXT NOT NULL DEFAULT '',
    recipient_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    html_body TEXT NOT NULL,
    text_body TEXT NOT NULL,
    eml_content TEXT NOT NULL,
    message_id TEXT NOT NULL DEFAULT '',
    list_unsubscribe_url TEXT NOT NULL DEFAULT '',
    headers_json TEXT NOT NULL DEFAULT '{}',
    kind TEXT NOT NULL DEFAULT 'delivery' CHECK(kind IN ('delivery','test','eml_preview','confirmation')),
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_simulated_inbox_ws_dom ON simulated_inbox(workspace_id, domain_id, created_at DESC);
`
	_, err := db.Exec(schema)
	return err
}
