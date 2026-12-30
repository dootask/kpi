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
	if err := os.MkdirAll(filepath.Join(dataDir, "blobs"), 0o755); err != nil {
		return nil, fmt.Errorf("create blobs dir: %w", err)
	}
	dbPath := filepath.Join(dataDir, "clinic.db")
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
		`CREATE TABLE IF NOT EXISTS patients (
			id TEXT PRIMARY KEY,
			patient_code TEXT NOT NULL UNIQUE,
			full_name TEXT NOT NULL,
			masked_name TEXT NOT NULL,
			gender TEXT NOT NULL DEFAULT 'unknown',
			birth_date TEXT NOT NULL DEFAULT '',
			phone_last4 TEXT NOT NULL DEFAULT '',
			phone_masked TEXT NOT NULL DEFAULT '',
			id_doc_masked TEXT NOT NULL DEFAULT '',
			allergy_summary TEXT NOT NULL DEFAULT '',
			tags_json TEXT NOT NULL DEFAULT '[]',
			consent_status TEXT NOT NULL DEFAULT 'granted',
			external_source TEXT NOT NULL DEFAULT '',
			external_id TEXT NOT NULL DEFAULT '',
			external_version TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_patients_phone_last4 ON patients(phone_last4);`,
		`CREATE TABLE IF NOT EXISTS providers (
			id TEXT PRIMARY KEY,
			provider_code TEXT NOT NULL UNIQUE,
			user_id INTEGER NOT NULL DEFAULT 0,
			name TEXT NOT NULL,
			title TEXT NOT NULL DEFAULT '',
			department TEXT NOT NULL,
			license_no TEXT NOT NULL DEFAULT '',
			license_valid_until TEXT NOT NULL DEFAULT '',
			role TEXT NOT NULL DEFAULT 'doctor',
			default_initial_min INTEGER NOT NULL DEFAULT 20,
			default_followup_min INTEGER NOT NULL DEFAULT 15,
			late_grace_min INTEGER NOT NULL DEFAULT 15,
			cancel_policy_hours INTEGER NOT NULL DEFAULT 2,
			room_label TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active',
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_providers_dept ON providers(department, status);`,
		`CREATE TABLE IF NOT EXISTS slots (
			id TEXT PRIMARY KEY,
			provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
			department TEXT NOT NULL,
			slot_date TEXT NOT NULL,
			start_time TEXT NOT NULL,
			end_time TEXT NOT NULL,
			visit_type TEXT NOT NULL DEFAULT 'any',
			capacity INTEGER NOT NULL CHECK(capacity >= 1),
			booked INTEGER NOT NULL DEFAULT 0 CHECK(booked >= 0),
			held INTEGER NOT NULL DEFAULT 0 CHECK(held >= 0),
			available INTEGER NOT NULL CHECK(available >= 0 AND capacity = booked + held + available),
			status TEXT NOT NULL DEFAULT 'open',
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(provider_id, slot_date, start_time, end_time)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_slots_date_dept ON slots(slot_date, department, status);`,
		`CREATE INDEX IF NOT EXISTS idx_slots_provider_date ON slots(provider_id, slot_date, start_time);`,
		`CREATE TABLE IF NOT EXISTS appointments (
			id TEXT PRIMARY KEY,
			appointment_no TEXT NOT NULL UNIQUE,
			patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
			provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
			slot_id TEXT NOT NULL REFERENCES slots(id) ON DELETE RESTRICT,
			department TEXT NOT NULL,
			visit_type TEXT NOT NULL DEFAULT 'initial',
			scheduled_date TEXT NOT NULL,
			scheduled_start TEXT NOT NULL,
			scheduled_end TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'requested',
			billing_status_ref TEXT NOT NULL DEFAULT 'unbilled',
			billing_external_ref TEXT NOT NULL DEFAULT '',
			rescheduled_from_id TEXT NOT NULL DEFAULT '',
			cancel_reason TEXT NOT NULL DEFAULT '',
			policy_penalty_flag INTEGER NOT NULL DEFAULT 0,
			notes_operational TEXT NOT NULL DEFAULT '',
			idempotency_key TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_appointments_date_status ON appointments(scheduled_date, status, department);`,
		`CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id, scheduled_date DESC);`,
		`CREATE INDEX IF NOT EXISTS idx_appointments_provider ON appointments(provider_id, scheduled_date, scheduled_start);`,
		`CREATE TABLE IF NOT EXISTS checkins (
			id TEXT PRIMARY KEY,
			appointment_id TEXT NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE RESTRICT,
			patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
			provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
			department TEXT NOT NULL,
			room_label TEXT NOT NULL DEFAULT '',
			queue_ticket TEXT NOT NULL,
			queue_status TEXT NOT NULL DEFAULT 'waiting',
			triage_level TEXT NOT NULL DEFAULT 'normal',
			triage_note TEXT NOT NULL DEFAULT '',
			checked_in_at TEXT NOT NULL,
			first_called_at TEXT NOT NULL DEFAULT '',
			last_called_at TEXT NOT NULL DEFAULT '',
			consultation_started_at TEXT NOT NULL DEFAULT '',
			completed_at TEXT NOT NULL DEFAULT '',
			pass_count INTEGER NOT NULL DEFAULT 0,
			requeue_reason TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_checkins_queue ON checkins(department, queue_status, checked_in_at ASC);`,
		`CREATE TABLE IF NOT EXISTS queue_calls (
			id TEXT PRIMARY KEY,
			checkin_id TEXT NOT NULL REFERENCES checkins(id) ON DELETE CASCADE,
			appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
			queue_ticket TEXT NOT NULL,
			action TEXT NOT NULL,
			room_label TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL DEFAULT '',
			wait_seconds_at_event INTEGER NOT NULL DEFAULT 0,
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_queue_calls_checkin ON queue_calls(checkin_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS encounters (
			id TEXT PRIMARY KEY,
			encounter_no TEXT NOT NULL UNIQUE,
			appointment_id TEXT NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE RESTRICT,
			checkin_id TEXT NOT NULL DEFAULT '',
			patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
			provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
			department TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'draft',
			billing_status_ref TEXT NOT NULL DEFAULT 'unbilled',
			billing_external_ref TEXT NOT NULL DEFAULT '',
			signed_by INTEGER NOT NULL DEFAULT 0,
			signed_by_name TEXT NOT NULL DEFAULT '',
			signed_at TEXT NOT NULL DEFAULT '',
			current_version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_encounters_patient ON encounters(patient_id, created_at DESC);`,
		`CREATE INDEX IF NOT EXISTS idx_encounters_provider ON encounters(provider_id, status, updated_at DESC);`,
		`CREATE TABLE IF NOT EXISTS clinical_notes (
			id TEXT PRIMARY KEY,
			encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE RESTRICT,
			version_no INTEGER NOT NULL,
			note_type TEXT NOT NULL DEFAULT 'initial_draft',
			parent_version_id TEXT NOT NULL DEFAULT '',
			amendment_reason TEXT NOT NULL DEFAULT '',
			chief_complaint TEXT NOT NULL DEFAULT '',
			history_present_illness TEXT NOT NULL DEFAULT '',
			physical_exam TEXT NOT NULL DEFAULT '',
			diagnosis TEXT NOT NULL DEFAULT '',
			procedure_disposition TEXT NOT NULL DEFAULT '',
			followup_advice TEXT NOT NULL DEFAULT '',
			followup_days INTEGER NOT NULL DEFAULT 0,
			is_signed INTEGER NOT NULL DEFAULT 0,
			author_id INTEGER NOT NULL DEFAULT 0,
			author_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(encounter_id, version_no)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_clinical_notes_enc ON clinical_notes(encounter_id, version_no DESC);`,
		`CREATE TABLE IF NOT EXISTS vitals (
			id TEXT PRIMARY KEY,
			encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
			patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
			temperature_c REAL,
			systolic_bp INTEGER,
			diastolic_bp INTEGER,
			heart_rate INTEGER,
			respiratory_rate INTEGER,
			spo2 INTEGER,
			weight_kg REAL,
			height_cm REAL,
			recorded_by INTEGER NOT NULL DEFAULT 0,
			recorded_by_name TEXT NOT NULL DEFAULT '',
			recorded_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_vitals_enc ON vitals(encounter_id, recorded_at DESC);`,
		`CREATE TABLE IF NOT EXISTS followups (
			id TEXT PRIMARY KEY,
			encounter_id TEXT NOT NULL DEFAULT '',
			patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
			provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
			due_date TEXT NOT NULL,
			channel TEXT NOT NULL DEFAULT 'app_message',
			status TEXT NOT NULL DEFAULT 'scheduled',
			reminder_note TEXT NOT NULL DEFAULT '',
			outbox_event_id TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_followups_due ON followups(due_date, status);`,
		`CREATE TABLE IF NOT EXISTS consents (
			id TEXT PRIMARY KEY,
			patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
			consent_type TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'granted',
			scope_desc TEXT NOT NULL DEFAULT '',
			granted_at TEXT NOT NULL,
			revoked_at TEXT NOT NULL DEFAULT '',
			revoke_reason TEXT NOT NULL DEFAULT '',
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_consents_patient ON consents(patient_id, consent_type, status);`,
		`CREATE TABLE IF NOT EXISTS attachments (
			id TEXT PRIMARY KEY,
			file_key TEXT NOT NULL UNIQUE,
			sha256 TEXT NOT NULL,
			patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
			encounter_id TEXT NOT NULL DEFAULT '',
			filename TEXT NOT NULL,
			content_type TEXT NOT NULL,
			size_bytes INTEGER NOT NULL,
			sensitivity TEXT NOT NULL DEFAULT 'clinical',
			uploaded_by INTEGER NOT NULL DEFAULT 0,
			uploaded_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_attachments_patient ON attachments(patient_id, encounter_id);`,
		`CREATE INDEX IF NOT EXISTS idx_attachments_sha256 ON attachments(sha256);`,
		`CREATE TABLE IF NOT EXISTS kiosk_tokens (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			department TEXT NOT NULL DEFAULT 'all',
			token_hash TEXT NOT NULL UNIQUE,
			token_preview TEXT NOT NULL,
			raw_token TEXT NOT NULL DEFAULT '',
			expires_at TEXT NOT NULL,
			revoked_at TEXT NOT NULL DEFAULT '',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS outbox_events (
			id TEXT PRIMARY KEY,
			event_type TEXT NOT NULL,
			dedup_key TEXT NOT NULL UNIQUE,
			channel TEXT NOT NULL,
			recipient_key TEXT NOT NULL,
			payload_json TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'pending',
			attempts INTEGER NOT NULL DEFAULT 0,
			last_error TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox_events(status, updated_at DESC);`,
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
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			action TEXT NOT NULL,
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			actor_role TEXT NOT NULL DEFAULT '',
			before_json TEXT NOT NULL DEFAULT '',
			after_json TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL DEFAULT '',
			request_id TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_events(created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS saved_views (
			id TEXT PRIMARY KEY,
			user_id INTEGER NOT NULL,
			tab TEXT NOT NULL,
			name TEXT NOT NULL,
			filter_json TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_saved_views_user ON saved_views(user_id, tab);`,
		`CREATE TABLE IF NOT EXISTS staff_roles (
			user_id INTEGER PRIMARY KEY,
			display_name TEXT NOT NULL DEFAULT '',
			role TEXT NOT NULL DEFAULT 'frontdesk',
			can_export_clinical INTEGER NOT NULL DEFAULT 0,
			provider_id TEXT NOT NULL DEFAULT '',
			updated_by INTEGER NOT NULL DEFAULT 0,
			updated_at TEXT NOT NULL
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
