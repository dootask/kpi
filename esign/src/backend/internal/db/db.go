package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

const schemaSQL = `
CREATE TABLE IF NOT EXISTS role_bindings (
	id TEXT PRIMARY KEY,
	user_id INTEGER NOT NULL,
	user_name TEXT NOT NULL DEFAULT '',
	role TEXT NOT NULL CHECK (role IN ('admin', 'template_admin', 'seal_custodian', 'sender', 'auditor')),
	department_id TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	UNIQUE(user_id, role, department_id)
);

CREATE INDEX IF NOT EXISTS idx_role_bindings_user ON role_bindings(user_id);

CREATE TABLE IF NOT EXISTS signing_keys (
	id TEXT PRIMARY KEY,
	key_id TEXT NOT NULL UNIQUE,
	algorithm TEXT NOT NULL DEFAULT 'Ed25519',
	public_key_b64 TEXT NOT NULL,
	private_key_b64 TEXT NOT NULL,
	enabled INTEGER NOT NULL DEFAULT 1,
	status TEXT NOT NULL CHECK (status IN ('active', 'rotated', 'disabled')),
	created_at TEXT NOT NULL,
	rotated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS seals (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	department_id TEXT NOT NULL DEFAULT '',
	custodian_user_id INTEGER NOT NULL,
	custodian_name TEXT NOT NULL DEFAULT '',
	image_path TEXT NOT NULL,
	image_sha256 TEXT NOT NULL,
	active INTEGER NOT NULL DEFAULT 1,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_seals_custodian ON seals(custodian_user_id, active);

CREATE TABLE IF NOT EXISTS templates (
	id TEXT PRIMARY KEY,
	code TEXT NOT NULL,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	version INTEGER NOT NULL DEFAULT 1,
	parent_id TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
	pdf_path TEXT NOT NULL,
	pdf_sha256 TEXT NOT NULL,
	page_count INTEGER NOT NULL DEFAULT 1,
	pages_meta_json TEXT NOT NULL DEFAULT '[]',
	variables_json TEXT NOT NULL DEFAULT '[]',
	roles_json TEXT NOT NULL DEFAULT '[]',
	created_by INTEGER NOT NULL,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE(code, version)
);

CREATE INDEX IF NOT EXISTS idx_templates_status_updated ON templates(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS template_fields (
	id TEXT PRIMARY KEY,
	template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
	role_key TEXT NOT NULL,
	role_label TEXT NOT NULL DEFAULT '',
	role_color TEXT NOT NULL DEFAULT '#2F7AE5',
	field_type TEXT NOT NULL CHECK (field_type IN ('signature', 'name', 'date', 'text', 'checkbox', 'seal')),
	label TEXT NOT NULL DEFAULT '',
	page INTEGER NOT NULL DEFAULT 1,
	x REAL NOT NULL,
	y REAL NOT NULL,
	w REAL NOT NULL,
	h REAL NOT NULL,
	required INTEGER NOT NULL DEFAULT 1,
	max_length INTEGER NOT NULL DEFAULT 120,
	prefill_var TEXT NOT NULL DEFAULT '',
	default_value TEXT NOT NULL DEFAULT '',
	sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_template_fields_tpl ON template_fields(template_id, page, sort_order);

CREATE TABLE IF NOT EXISTS envelopes (
	id TEXT PRIMARY KEY,
	envelope_no TEXT NOT NULL UNIQUE,
	title TEXT NOT NULL,
	message TEXT NOT NULL DEFAULT '',
	template_id TEXT NOT NULL DEFAULT '',
	template_version INTEGER NOT NULL DEFAULT 0,
	source_pdf_path TEXT NOT NULL,
	source_sha256 TEXT NOT NULL,
	page_count INTEGER NOT NULL DEFAULT 1,
	pages_meta_json TEXT NOT NULL DEFAULT '[]',
	status TEXT NOT NULL CHECK (status IN ('draft', 'sent', 'in_progress', 'synthesizing', 'completed', 'declined', 'expired', 'voided')),
	revision INTEGER NOT NULL DEFAULT 1,
	expires_at TEXT NOT NULL DEFAULT '',
	sender_user_id INTEGER NOT NULL,
	sender_name TEXT NOT NULL DEFAULT '',
	batch_id TEXT NOT NULL DEFAULT '',
	void_reason TEXT NOT NULL DEFAULT '',
	decline_reason TEXT NOT NULL DEFAULT '',
	verify_code TEXT NOT NULL UNIQUE,
	final_pdf_path TEXT NOT NULL DEFAULT '',
	final_sha256 TEXT NOT NULL DEFAULT '',
	cert_pdf_path TEXT NOT NULL DEFAULT '',
	cert_sha256 TEXT NOT NULL DEFAULT '',
	manifest_json TEXT NOT NULL DEFAULT '',
	signature_b64 TEXT NOT NULL DEFAULT '',
	signing_key_id TEXT NOT NULL DEFAULT '',
	completed_at TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_envelopes_sender_status ON envelopes(sender_user_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_envelopes_final_sha256 ON envelopes(final_sha256);
CREATE INDEX IF NOT EXISTS idx_envelopes_status ON envelopes(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS recipients (
	id TEXT PRIMARY KEY,
	envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
	role_key TEXT NOT NULL,
	role_label TEXT NOT NULL DEFAULT '',
	role_type TEXT NOT NULL CHECK (role_type IN ('signer', 'cc')),
	step_order INTEGER NOT NULL DEFAULT 1,
	auth_level TEXT NOT NULL DEFAULT 'internal_host' CHECK (auth_level IN ('internal_host', 'external_passcode', 'external_otp')),
	user_id INTEGER NOT NULL DEFAULT 0,
	name TEXT NOT NULL,
	email TEXT NOT NULL DEFAULT '',
	phone TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL CHECK (status IN ('waiting', 'pending', 'signed', 'declined', 'expired', 'voided')),
	invite_token_hash TEXT NOT NULL DEFAULT '',
	invite_token_hint TEXT NOT NULL DEFAULT '',
	passcode_hash TEXT NOT NULL DEFAULT '',
	otp_code_hash TEXT NOT NULL DEFAULT '',
	otp_expires_at TEXT NOT NULL DEFAULT '',
	consent_accepted_at TEXT NOT NULL DEFAULT '',
	consent_text TEXT NOT NULL DEFAULT '',
	signed_at TEXT NOT NULL DEFAULT '',
	declined_at TEXT NOT NULL DEFAULT '',
	decline_reason TEXT NOT NULL DEFAULT '',
	reminded_at TEXT NOT NULL DEFAULT '',
	last_ip TEXT NOT NULL DEFAULT '',
	last_ua TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recipients_envelope ON recipients(envelope_id, step_order);
CREATE INDEX IF NOT EXISTS idx_recipients_user ON recipients(user_id, status);
CREATE INDEX IF NOT EXISTS idx_recipients_token ON recipients(invite_token_hash);

CREATE TABLE IF NOT EXISTS envelope_fields (
	id TEXT PRIMARY KEY,
	envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
	recipient_id TEXT NOT NULL DEFAULT '',
	role_key TEXT NOT NULL,
	field_type TEXT NOT NULL CHECK (field_type IN ('signature', 'name', 'date', 'text', 'checkbox', 'seal')),
	label TEXT NOT NULL DEFAULT '',
	page INTEGER NOT NULL DEFAULT 1,
	x REAL NOT NULL,
	y REAL NOT NULL,
	w REAL NOT NULL,
	h REAL NOT NULL,
	required INTEGER NOT NULL DEFAULT 1,
	max_length INTEGER NOT NULL DEFAULT 120,
	prefill_value TEXT NOT NULL DEFAULT '',
	sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_envelope_fields_env ON envelope_fields(envelope_id, page, sort_order);

CREATE TABLE IF NOT EXISTS field_values (
	id TEXT PRIMARY KEY,
	envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
	field_id TEXT NOT NULL REFERENCES envelope_fields(id) ON DELETE CASCADE,
	recipient_id TEXT NOT NULL,
	value_text TEXT NOT NULL DEFAULT '',
	value_bool INTEGER NOT NULL DEFAULT 0,
	image_path TEXT NOT NULL DEFAULT '',
	seal_id TEXT NOT NULL DEFAULT '',
	seal_grant_id TEXT NOT NULL DEFAULT '',
	updated_at TEXT NOT NULL,
	UNIQUE(envelope_id, field_id)
);

CREATE TABLE IF NOT EXISTS seal_grants (
	id TEXT PRIMARY KEY,
	envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
	seal_id TEXT NOT NULL REFERENCES seals(id) ON DELETE CASCADE,
	source_sha256 TEXT NOT NULL,
	recipient_id TEXT NOT NULL,
	custodian_user_id INTEGER NOT NULL,
	custodian_name TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
	note TEXT NOT NULL DEFAULT '',
	decided_at TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_seal_grants_env ON seal_grants(envelope_id, seal_id, recipient_id);
CREATE INDEX IF NOT EXISTS idx_seal_grants_custodian ON seal_grants(custodian_user_id, status);

CREATE TABLE IF NOT EXISTS audit_chain (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	id TEXT NOT NULL UNIQUE,
	envelope_id TEXT NOT NULL,
	actor_type TEXT NOT NULL,
	actor_id TEXT NOT NULL,
	actor_name TEXT NOT NULL DEFAULT '',
	action TEXT NOT NULL,
	prev_state TEXT NOT NULL DEFAULT '',
	next_state TEXT NOT NULL DEFAULT '',
	detail_json TEXT NOT NULL DEFAULT '{}',
	ip TEXT NOT NULL DEFAULT '',
	prev_hash TEXT NOT NULL,
	entry_hash TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_chain_env ON audit_chain(envelope_id, seq);

CREATE TABLE IF NOT EXISTS csv_batches (
	id TEXT PRIMARY KEY,
	template_id TEXT NOT NULL,
	template_name TEXT NOT NULL DEFAULT '',
	sender_user_id INTEGER NOT NULL,
	sender_name TEXT NOT NULL DEFAULT '',
	total_rows INTEGER NOT NULL DEFAULT 0,
	success_count INTEGER NOT NULL DEFAULT 0,
	failed_count INTEGER NOT NULL DEFAULT 0,
	rows_json TEXT NOT NULL DEFAULT '[]',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_csv_batches_sender ON csv_batches(sender_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
	key TEXT NOT NULL,
	scope TEXT NOT NULL,
	request_hash TEXT NOT NULL,
	status_code INTEGER NOT NULL,
	response_json TEXT NOT NULL,
	created_at TEXT NOT NULL,
	PRIMARY KEY(key, scope)
);
`

func Open(dbPath string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create db dir: %w", err)
	}

	database, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA foreign_keys = ON;",
		"PRAGMA synchronous = NORMAL;",
	}
	for _, p := range pragmas {
		if _, err := database.Exec(p); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	if _, err := database.Exec(schemaSQL); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("init schema: %w", err)
	}

	return database, nil
}

func JournalMode(database *sql.DB) string {
	var mode string
	if err := database.QueryRow(`PRAGMA journal_mode;`).Scan(&mode); err != nil {
		return "unknown"
	}
	return mode
}
