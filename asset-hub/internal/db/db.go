package db

import (
	"database/sql"
	"fmt"
	"log"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

type Options struct {
	Path     string
	SkipSeed bool
}

func Open(opts Options) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(opts.Path), 0o755); err != nil {
		return nil, fmt.Errorf("create db dir: %w", err)
	}

	database, err := sql.Open("sqlite", opts.Path)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	// SQLite single-writer pool guarantees pragma & transaction consistency.
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA foreign_keys = ON;",
	}
	for _, p := range pragmas {
		if _, err := database.Exec(p); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	for _, stmt := range createTableStatements {
		if _, err := database.Exec(stmt); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("create table: %w", err)
		}
	}

	if err := runMigrations(database); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("run migrations: %w", err)
	}

	if err := seedSystemConfig(database); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("seed system config: %w", err)
	}

	if !opts.SkipSeed {
		if err := seedSampleData(database); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("seed sample data: %w", err)
		}
	}

	return database, nil
}

func getColumnNames(database *sql.DB, table string) (map[string]bool, error) {
	rows, err := database.Query(fmt.Sprintf("PRAGMA table_info(%s)", table))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	cols := make(map[string]bool)
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			return nil, err
		}
		cols[name] = true
	}
	return cols, rows.Err()
}

type colMigration struct {
	column string
	sql    string
}

func applyColumnMigrations(database *sql.DB, table string, migrations []colMigration) error {
	cols, err := getColumnNames(database, table)
	if err != nil {
		return err
	}
	for _, m := range migrations {
		if cols[m.column] {
			continue
		}
		if _, err := database.Exec(m.sql); err != nil {
			return fmt.Errorf("migrate %s.%s: %w", table, m.column, err)
		}
	}
	return nil
}

func runMigrations(database *sql.DB) error {
	// assets
	if err := applyColumnMigrations(database, "assets", []colMigration{
		{"asset_no", "ALTER TABLE assets ADD COLUMN asset_no TEXT"},
		{"spec_model", "ALTER TABLE assets ADD COLUMN spec_model TEXT"},
		{"company_code", "ALTER TABLE assets ADD COLUMN company_code TEXT"},
		{"expires_at", "ALTER TABLE assets ADD COLUMN expires_at TEXT"},
		{"note", "ALTER TABLE assets ADD COLUMN note TEXT"},
		{"purchase_price_cents", "ALTER TABLE assets ADD COLUMN purchase_price_cents INTEGER"},
		{"purchase_currency", "ALTER TABLE assets ADD COLUMN purchase_currency TEXT NOT NULL DEFAULT ('CNY')"},
		{"deleted_at", "ALTER TABLE assets ADD COLUMN deleted_at TEXT"},
		{"deleted_by", "ALTER TABLE assets ADD COLUMN deleted_by TEXT"},
		{"delete_reason", "ALTER TABLE assets ADD COLUMN delete_reason TEXT"},
		{"restored_at", "ALTER TABLE assets ADD COLUMN restored_at TEXT"},
		{"restored_by", "ALTER TABLE assets ADD COLUMN restored_by TEXT"},
	}); err != nil {
		return err
	}
	if _, err := database.Exec(`UPDATE assets SET asset_no = id WHERE asset_no IS NULL OR asset_no = ''`); err != nil {
		log.Printf("[asset-hub] backfill assets.asset_no failed: %v", err)
	}
	if _, err := database.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_assets_asset_no_unique ON assets(asset_no) WHERE asset_no IS NOT NULL AND asset_no <> ''`); err != nil {
		log.Printf("[asset-hub] create idx_assets_asset_no_unique failed: %v", err)
	}

	// asset_categories
	if err := applyColumnMigrations(database, "asset_categories", []colMigration{
		{"asset_no_prefix", "ALTER TABLE asset_categories ADD COLUMN asset_no_prefix TEXT"},
	}); err != nil {
		return err
	}

	// asset_operations
	if err := applyColumnMigrations(database, "asset_operations", []colMigration{
		{"status", "ALTER TABLE asset_operations ADD COLUMN status TEXT NOT NULL DEFAULT 'done'"},
		{"metadata", "ALTER TABLE asset_operations ADD COLUMN metadata TEXT"},
		{"updated_at", "ALTER TABLE asset_operations ADD COLUMN updated_at TEXT"},
		{"deleted_at", "ALTER TABLE asset_operations ADD COLUMN deleted_at TEXT"},
		{"deleted_by", "ALTER TABLE asset_operations ADD COLUMN deleted_by TEXT"},
		{"delete_reason", "ALTER TABLE asset_operations ADD COLUMN delete_reason TEXT"},
		{"restored_at", "ALTER TABLE asset_operations ADD COLUMN restored_at TEXT"},
		{"restored_by", "ALTER TABLE asset_operations ADD COLUMN restored_by TEXT"},
	}); err != nil {
		return err
	}
	if _, err := database.Exec(`UPDATE asset_operations SET updated_at = COALESCE(created_at, datetime('now')) WHERE updated_at IS NULL OR updated_at = ''`); err != nil {
		log.Printf("[asset-hub] backfill asset_operations.updated_at failed: %v", err)
	}

	// asset_approval_requests
	if err := applyColumnMigrations(database, "asset_approval_requests", []colMigration{
		{"consumable_id", "ALTER TABLE asset_approval_requests ADD COLUMN consumable_id TEXT"},
		{"consumable_operation_id", "ALTER TABLE asset_approval_requests ADD COLUMN consumable_operation_id TEXT"},
		{"deleted_at", "ALTER TABLE asset_approval_requests ADD COLUMN deleted_at TEXT"},
		{"deleted_by", "ALTER TABLE asset_approval_requests ADD COLUMN deleted_by TEXT"},
		{"delete_reason", "ALTER TABLE asset_approval_requests ADD COLUMN delete_reason TEXT"},
		{"restored_at", "ALTER TABLE asset_approval_requests ADD COLUMN restored_at TEXT"},
		{"restored_by", "ALTER TABLE asset_approval_requests ADD COLUMN restored_by TEXT"},
	}); err != nil {
		return err
	}

	// roles
	if err := applyColumnMigrations(database, "roles", []colMigration{
		{"member_user_ids", "ALTER TABLE roles ADD COLUMN member_user_ids TEXT"},
	}); err != nil {
		return err
	}

	// consumable_categories
	if err := applyColumnMigrations(database, "consumable_categories", []colMigration{
		{"consumable_no_prefix", "ALTER TABLE consumable_categories ADD COLUMN consumable_no_prefix TEXT"},
	}); err != nil {
		return err
	}

	// consumables
	if err := applyColumnMigrations(database, "consumables", []colMigration{
		{"consumable_no", "ALTER TABLE consumables ADD COLUMN consumable_no TEXT"},
		{"spec_model", "ALTER TABLE consumables ADD COLUMN spec_model TEXT"},
		{"company_code", "ALTER TABLE consumables ADD COLUMN company_code TEXT"},
		{"reserved_quantity", "ALTER TABLE consumables ADD COLUMN reserved_quantity INTEGER NOT NULL DEFAULT 0"},
		{"purchase_price_cents", "ALTER TABLE consumables ADD COLUMN purchase_price_cents INTEGER"},
		{"purchase_currency", "ALTER TABLE consumables ADD COLUMN purchase_currency TEXT NOT NULL DEFAULT ('CNY')"},
		{"deleted_at", "ALTER TABLE consumables ADD COLUMN deleted_at TEXT"},
		{"deleted_by", "ALTER TABLE consumables ADD COLUMN deleted_by TEXT"},
		{"delete_reason", "ALTER TABLE consumables ADD COLUMN delete_reason TEXT"},
		{"restored_at", "ALTER TABLE consumables ADD COLUMN restored_at TEXT"},
		{"restored_by", "ALTER TABLE consumables ADD COLUMN restored_by TEXT"},
	}); err != nil {
		return err
	}
	if _, err := database.Exec(`UPDATE consumables SET consumable_no = id WHERE consumable_no IS NULL OR consumable_no = ''`); err != nil {
		log.Printf("[asset-hub] backfill consumables.consumable_no failed: %v", err)
	}
	if _, err := database.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_consumables_consumable_no_unique ON consumables(consumable_no) WHERE consumable_no IS NOT NULL AND consumable_no <> ''`); err != nil {
		log.Printf("[asset-hub] create idx_consumables_consumable_no_unique failed: %v", err)
	}

	// consumable_operations
	if err := applyColumnMigrations(database, "consumable_operations", []colMigration{
		{"deleted_at", "ALTER TABLE consumable_operations ADD COLUMN deleted_at TEXT"},
		{"deleted_by", "ALTER TABLE consumable_operations ADD COLUMN deleted_by TEXT"},
		{"delete_reason", "ALTER TABLE consumable_operations ADD COLUMN delete_reason TEXT"},
		{"restored_at", "ALTER TABLE consumable_operations ADD COLUMN restored_at TEXT"},
		{"restored_by", "ALTER TABLE consumable_operations ADD COLUMN restored_by TEXT"},
	}); err != nil {
		return err
	}

	// asset_borrow_records
	if err := applyColumnMigrations(database, "asset_borrow_records", []colMigration{
		{"notify_user_id", "ALTER TABLE asset_borrow_records ADD COLUMN notify_user_id TEXT"},
		{"notify_locale", "ALTER TABLE asset_borrow_records ADD COLUMN notify_locale TEXT"},
	}); err != nil {
		return err
	}
	borrowCols, err := getColumnNames(database, "asset_borrow_records")
	if err != nil {
		return err
	}
	if borrowCols["borrower_token"] {
		if _, err := database.Exec("ALTER TABLE asset_borrow_records DROP COLUMN borrower_token"); err != nil {
			log.Printf("[asset-hub] drop borrower_token failed: %v", err)
		}
	}
	if borrowCols["server_origin"] {
		if _, err := database.Exec("ALTER TABLE asset_borrow_records DROP COLUMN server_origin"); err != nil {
			log.Printf("[asset-hub] drop server_origin failed: %v", err)
		}
	}

	return nil
}
