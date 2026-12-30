package db_test

import (
	"database/sql"
	"path/filepath"
	"testing"

	_ "modernc.org/sqlite"

	"github.com/dootask/asset-hub/internal/db"
)

func TestLegacyDatabaseMigrationPreservesData(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "legacy.db")

	// Create an old-schema SQLite database missing newer columns and having legacy borrow columns.
	raw, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("open raw sqlite: %v", err)
	}
	legacyDDL := []string{
		`CREATE TABLE assets (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			category TEXT NOT NULL,
			status TEXT NOT NULL,
			owner TEXT NOT NULL,
			location TEXT NOT NULL,
			purchase_date TEXT NOT NULL,
			created_at TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at TEXT NOT NULL DEFAULT (datetime('now'))
		);`,
		`CREATE TABLE asset_categories (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			label_zh TEXT NOT NULL,
			label_en TEXT NOT NULL,
			description TEXT,
			color TEXT,
			created_at TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at TEXT NOT NULL DEFAULT (datetime('now'))
		);`,
		`CREATE TABLE companies (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			code TEXT NOT NULL UNIQUE,
			description TEXT,
			created_at TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at TEXT NOT NULL DEFAULT (datetime('now'))
		);`,
		`CREATE TABLE roles (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			scope TEXT NOT NULL DEFAULT ('system'),
			description TEXT,
			created_at TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at TEXT NOT NULL DEFAULT (datetime('now'))
		);`,
		`CREATE TABLE asset_operations (
			id TEXT PRIMARY KEY,
			asset_id TEXT NOT NULL,
			type TEXT NOT NULL,
			description TEXT,
			actor TEXT NOT NULL,
			created_at TEXT NOT NULL DEFAULT (datetime('now'))
		);`,
		`CREATE TABLE asset_approval_requests (
			id TEXT PRIMARY KEY,
			asset_id TEXT,
			operation_id TEXT,
			type TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT ('pending'),
			title TEXT NOT NULL,
			reason TEXT,
			applicant_id TEXT NOT NULL,
			applicant_name TEXT,
			approver_id TEXT,
			approver_name TEXT,
			result TEXT,
			external_todo_id TEXT,
			metadata TEXT,
			created_at TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at TEXT NOT NULL DEFAULT (datetime('now')),
			completed_at TEXT
		);`,
		`CREATE TABLE asset_borrow_records (
			id TEXT PRIMARY KEY,
			asset_id TEXT NOT NULL,
			borrow_operation_id TEXT NOT NULL UNIQUE,
			borrower TEXT,
			borrower_token TEXT,
			server_origin TEXT,
			planned_return_date TEXT,
			status TEXT NOT NULL DEFAULT ('active'),
			return_operation_id TEXT,
			return_operation_date TEXT,
			overdue_notified_at TEXT,
			external_todo_id TEXT,
			created_at TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at TEXT NOT NULL DEFAULT (datetime('now'))
		);`,
		`CREATE TABLE consumable_categories (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			label_zh TEXT NOT NULL,
			label_en TEXT NOT NULL,
			description TEXT,
			unit TEXT,
			created_at TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at TEXT NOT NULL DEFAULT (datetime('now'))
		);`,
		`CREATE TABLE consumables (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			category TEXT NOT NULL,
			status TEXT NOT NULL,
			quantity INTEGER NOT NULL DEFAULT 0,
			unit TEXT NOT NULL DEFAULT ('pcs'),
			keeper TEXT NOT NULL DEFAULT (''),
			location TEXT NOT NULL DEFAULT (''),
			safety_stock INTEGER NOT NULL DEFAULT 0,
			description TEXT,
			metadata TEXT,
			created_at TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at TEXT NOT NULL DEFAULT (datetime('now'))
		);`,
		`CREATE TABLE consumable_operations (
			id TEXT PRIMARY KEY,
			consumable_id TEXT NOT NULL,
			type TEXT NOT NULL,
			description TEXT,
			actor TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT ('done'),
			quantity_delta INTEGER NOT NULL DEFAULT 0,
			reserved_delta INTEGER NOT NULL DEFAULT 0,
			metadata TEXT,
			created_at TEXT NOT NULL DEFAULT (datetime('now')),
			updated_at TEXT NOT NULL DEFAULT (datetime('now'))
		);`,
		`INSERT INTO companies (id, name, code) VALUES ('COMP-OLD', 'Old Corp', 'OLD');`,
		`INSERT INTO asset_categories (id, code, label_zh, label_en) VALUES ('CAT-OLD', 'Laptop', '笔记本', 'Laptop');`,
		`INSERT INTO assets (id, name, category, status, owner, location, purchase_date) VALUES ('AST-OLD-1', 'Legacy MacBook', 'Laptop', 'in-use', 'Alice', 'HQ', '2023-01-01');`,
		`INSERT INTO consumable_categories (id, code, label_zh, label_en) VALUES ('CC-OLD', 'Paper', '纸张', 'Paper');`,
		`INSERT INTO consumables (id, name, category, status, quantity, unit, keeper, location, safety_stock) VALUES ('CON-OLD-1', 'A4 Paper', 'Paper', 'in-stock', 10, 'box', 'Bob', 'Room1', 5);`,
		`INSERT INTO asset_operations (id, asset_id, type, description, actor) VALUES ('OP-OLD-1', 'AST-OLD-1', 'borrow', 'Borrowed', 'Alice');`,
		`INSERT INTO asset_borrow_records (id, asset_id, borrow_operation_id, borrower, borrower_token, server_origin, planned_return_date) VALUES ('BOR-OLD-1', 'AST-OLD-1', 'OP-OLD-1', 'Alice', 'secret_tok', 'http://old', '2023-02-01');`,
	}
	for _, stmt := range legacyDDL {
		if _, err := raw.Exec(stmt); err != nil {
			t.Fatalf("exec legacy ddl: %v\nSQL: %s", err, stmt)
		}
	}
	_ = raw.Close()

	// Run Go migration twice to verify idempotency
	for i := 0; i < 2; i++ {
		migrated, err := db.Open(db.Options{Path: dbPath, SkipSeed: true})
		if err != nil {
			t.Fatalf("db.Open run %d failed: %v", i+1, err)
		}

		// Verify legacy asset preserved and asset_no backfilled from id
		var assetNo, name, currency string
		if err := migrated.QueryRow(`SELECT asset_no, name, purchase_currency FROM assets WHERE id = 'AST-OLD-1'`).Scan(&assetNo, &name, &currency); err != nil {
			t.Fatalf("query migrated asset: %v", err)
		}
		if assetNo != "AST-OLD-1" || name != "Legacy MacBook" || currency != "CNY" {
			t.Fatalf("unexpected migrated asset: no=%q name=%q cur=%q", assetNo, name, currency)
		}

		// Verify legacy consumable preserved and consumable_no backfilled
		var consNo string
		var resQty int
		if err := migrated.QueryRow(`SELECT consumable_no, reserved_quantity FROM consumables WHERE id = 'CON-OLD-1'`).Scan(&consNo, &resQty); err != nil {
			t.Fatalf("query migrated consumable: %v", err)
		}
		if consNo != "CON-OLD-1" || resQty != 0 {
			t.Fatalf("unexpected migrated consumable: no=%q res=%d", consNo, resQty)
		}

		// Verify borrow_records migrated (borrower_token dropped, notify_user_id added)
		rows, err := migrated.Query(`PRAGMA table_info(asset_borrow_records)`)
		if err != nil {
			t.Fatalf("pragma table_info: %v", err)
		}
		cols := map[string]bool{}
		for rows.Next() {
			var cid, nn, pk int
			var colName, ctype string
			var dflt sql.NullString
			_ = rows.Scan(&cid, &colName, &ctype, &nn, &dflt, &pk)
			cols[colName] = true
		}
		rows.Close()
		if !cols["notify_user_id"] || !cols["notify_locale"] {
			t.Fatalf("missing notify columns in asset_borrow_records: %+v", cols)
		}
		if cols["borrower_token"] || cols["server_origin"] {
			t.Fatalf("legacy columns should have been dropped: %+v", cols)
		}

		// Verify system config seeded even with SkipSeed=true
		var cfgCount int
		if err := migrated.QueryRow(`SELECT COUNT(1) FROM asset_action_configs`).Scan(&cfgCount); err != nil || cfgCount < 12 {
			t.Fatalf("expected >= 12 action configs, got %d (err=%v)", cfgCount, err)
		}

		_ = migrated.Close()
	}
}
