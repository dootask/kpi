package db

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite"
)

type Options struct {
	Path     string
	SkipSeed bool
}

func Open(opts Options) (*sql.DB, error) {
	if opts.Path != ":memory:" && !strings.HasPrefix(opts.Path, "file:") {
		if dir := filepath.Dir(opts.Path); dir != "" && dir != "." {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				return nil, fmt.Errorf("mkdir db dir: %w", err)
			}
		}
	}

	dsn := opts.Path
	if opts.Path != ":memory:" && !strings.Contains(opts.Path, "?") {
		dsn = opts.Path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)"
	}

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA foreign_keys = ON;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA journal_mode = WAL;",
		"PRAGMA synchronous = NORMAL;",
	}
	for _, p := range pragmas {
		if _, err := db.Exec(p); err != nil {
			db.Close()
			return nil, fmt.Errorf("pragma %s: %w", p, err)
		}
	}

	if err := migrate(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}

	if !opts.SkipSeed {
		if err := seedDemo(db); err != nil {
			db.Close()
			return nil, fmt.Errorf("seed demo: %w", err)
		}
	}

	return db, nil
}

func CheckWAL(db *sql.DB) bool {
	if db == nil {
		return false
	}
	var mode string
	if err := db.QueryRow("PRAGMA journal_mode;").Scan(&mode); err != nil {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(mode), "wal") || strings.EqualFold(strings.TrimSpace(mode), "memory")
}

func migrate(db *sql.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS lots (
			id TEXT PRIMARY KEY,
			lot_no TEXT NOT NULL UNIQUE,
			scope TEXT NOT NULL DEFAULT '深圳一厂',
			lot_type TEXT NOT NULL DEFAULT 'incoming',
			item_code TEXT NOT NULL,
			item_name TEXT NOT NULL,
			spec TEXT NOT NULL DEFAULT '',
			supplier_name TEXT NOT NULL DEFAULT '',
			factory_name TEXT NOT NULL DEFAULT '深圳一厂',
			mfg_date TEXT NOT NULL DEFAULT '',
			expiry_date TEXT NOT NULL DEFAULT '',
			uom TEXT NOT NULL DEFAULT 'pcs',
			precision INTEGER NOT NULL DEFAULT 2,
			opening_qty REAL NOT NULL DEFAULT 0,
			received_qty REAL NOT NULL DEFAULT 0,
			produced_qty REAL NOT NULL DEFAULT 0,
			returned_qty REAL NOT NULL DEFAULT 0,
			consumed_qty REAL NOT NULL DEFAULT 0,
			shipped_qty REAL NOT NULL DEFAULT 0,
			scrapped_qty REAL NOT NULL DEFAULT 0,
			closing_qty REAL NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'open',
			data_quality TEXT NOT NULL DEFAULT 'complete',
			incomplete_reason TEXT NOT NULL DEFAULT '',
			source_system TEXT NOT NULL DEFAULT 'manual',
			external_id TEXT NOT NULL DEFAULT '',
			source_version TEXT NOT NULL DEFAULT '1',
			parent_lot_id TEXT NOT NULL DEFAULT '',
			quarantine_reason TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_lots_item ON lots(item_code);`,
		`CREATE INDEX IF NOT EXISTS idx_lots_status ON lots(status);`,
		`CREATE INDEX IF NOT EXISTS idx_lots_supplier ON lots(supplier_name);`,
		`CREATE INDEX IF NOT EXISTS idx_lots_quality ON lots(data_quality);`,
		`CREATE INDEX IF NOT EXISTS idx_lots_source ON lots(source_system, external_id, source_version);`,

		`CREATE TABLE IF NOT EXISTS pack_units (
			id TEXT PRIMARY KEY,
			pack_no TEXT NOT NULL UNIQUE,
			pack_type TEXT NOT NULL DEFAULT 'carton',
			lot_id TEXT NOT NULL REFERENCES lots(id),
			serial_count INTEGER NOT NULL DEFAULT 0,
			expected_count INTEGER NOT NULL DEFAULT 0,
			missing_count INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'open',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_pack_lot ON pack_units(lot_id);`,

		`CREATE TABLE IF NOT EXISTS shipments (
			id TEXT PRIMARY KEY,
			shipment_no TEXT NOT NULL UNIQUE,
			sales_order_no TEXT NOT NULL,
			customer_name TEXT NOT NULL,
			customer_code TEXT NOT NULL DEFAULT '',
			destination TEXT NOT NULL DEFAULT '',
			carrier_ref TEXT NOT NULL DEFAULT '',
			shipped_at TEXT NOT NULL,
			lot_id TEXT NOT NULL REFERENCES lots(id),
			qty REAL NOT NULL,
			uom TEXT NOT NULL,
			serial_count INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'shipped',
			source_system TEXT NOT NULL DEFAULT 'manual',
			external_id TEXT NOT NULL DEFAULT '',
			source_version TEXT NOT NULL DEFAULT '1',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_shipments_lot ON shipments(lot_id);`,
		`CREATE INDEX IF NOT EXISTS idx_shipments_at ON shipments(shipped_at);`,

		`CREATE TABLE IF NOT EXISTS serials (
			id TEXT PRIMARY KEY,
			serial_no TEXT NOT NULL UNIQUE,
			lot_id TEXT NOT NULL REFERENCES lots(id),
			pack_unit_id TEXT NOT NULL DEFAULT '',
			shipment_id TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active',
			missing_flag INTEGER NOT NULL DEFAULT 0,
			notes TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_serials_lot ON serials(lot_id);`,
		`CREATE INDEX IF NOT EXISTS idx_serials_ship ON serials(shipment_id);`,
		`CREATE INDEX IF NOT EXISTS idx_serials_missing ON serials(missing_flag);`,

		`CREATE TABLE IF NOT EXISTS transformations (
			id TEXT PRIMARY KEY,
			transform_no TEXT NOT NULL UNIQUE,
			transform_type TEXT NOT NULL,
			vendor_name TEXT NOT NULL DEFAULT '',
			work_order_no TEXT NOT NULL DEFAULT '',
			inputs_json TEXT NOT NULL,
			outputs_json TEXT NOT NULL,
			scrap_qty REAL NOT NULL DEFAULT 0,
			uom TEXT NOT NULL DEFAULT '',
			is_rework INTEGER NOT NULL DEFAULT 0,
			source_system TEXT NOT NULL DEFAULT 'manual',
			external_id TEXT NOT NULL DEFAULT '',
			source_version TEXT NOT NULL DEFAULT '1',
			occurred_at TEXT NOT NULL,
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_trans_occurred ON transformations(occurred_at);`,

		`CREATE TABLE IF NOT EXISTS consumptions (
			id TEXT PRIMARY KEY,
			transform_id TEXT NOT NULL DEFAULT '',
			edge_type TEXT NOT NULL DEFAULT 'consumption',
			input_lot_id TEXT NOT NULL REFERENCES lots(id),
			output_lot_id TEXT NOT NULL REFERENCES lots(id),
			work_order_no TEXT NOT NULL DEFAULT '',
			process_step TEXT NOT NULL DEFAULT '',
			qty REAL NOT NULL,
			uom TEXT NOT NULL,
			is_rework INTEGER NOT NULL DEFAULT 0,
			source_system TEXT NOT NULL DEFAULT 'manual',
			external_id TEXT NOT NULL DEFAULT '',
			source_version TEXT NOT NULL DEFAULT '1',
			occurred_at TEXT NOT NULL,
			operator_id INTEGER NOT NULL DEFAULT 0,
			operator_name TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_cons_input ON consumptions(input_lot_id, occurred_at);`,
		`CREATE INDEX IF NOT EXISTS idx_cons_output ON consumptions(output_lot_id, occurred_at);`,

		`CREATE TABLE IF NOT EXISTS lot_events (
			id TEXT PRIMARY KEY,
			event_no TEXT NOT NULL,
			lot_id TEXT NOT NULL,
			event_type TEXT NOT NULL,
			direction TEXT NOT NULL DEFAULT 'neutral',
			qty_delta REAL NOT NULL DEFAULT 0,
			uom TEXT NOT NULL DEFAULT '',
			ref_type TEXT NOT NULL DEFAULT '',
			ref_id TEXT NOT NULL DEFAULT '',
			is_rework INTEGER NOT NULL DEFAULT 0,
			actor_id INTEGER NOT NULL DEFAULT 0,
			actor_name TEXT NOT NULL DEFAULT '',
			occurred_at TEXT NOT NULL,
			reason TEXT NOT NULL DEFAULT '',
			before_json TEXT NOT NULL DEFAULT '{}',
			after_json TEXT NOT NULL DEFAULT '{}',
			request_id TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_events_lot ON lot_events(lot_id, occurred_at);`,
		`CREATE INDEX IF NOT EXISTS idx_events_occurred ON lot_events(occurred_at);`,

		`CREATE TABLE IF NOT EXISTS trace_snapshots (
			id TEXT PRIMARY KEY,
			snapshot_no TEXT NOT NULL UNIQUE,
			root_lot_id TEXT NOT NULL REFERENCES lots(id),
			root_lot_no TEXT NOT NULL,
			direction TEXT NOT NULL,
			as_of TEXT NOT NULL,
			max_depth INTEGER NOT NULL DEFAULT 10,
			computed_at TEXT NOT NULL,
			node_count INTEGER NOT NULL DEFAULT 0,
			edge_count INTEGER NOT NULL DEFAULT 0,
			shipped_units REAL NOT NULL DEFAULT 0,
			affected_customers INTEGER NOT NULL DEFAULT 0,
			incomplete_warnings_json TEXT NOT NULL DEFAULT '[]',
			data_sources_json TEXT NOT NULL DEFAULT '[]',
			result_json TEXT NOT NULL,
			sha256 TEXT NOT NULL,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_snap_root ON trace_snapshots(root_lot_id, created_at);`,

		`CREATE TABLE IF NOT EXISTS recall_cases (
			id TEXT PRIMARY KEY,
			recall_no TEXT NOT NULL UNIQUE,
			title TEXT NOT NULL,
			reason TEXT NOT NULL,
			severity TEXT NOT NULL DEFAULT 'S2',
			mode TEXT NOT NULL DEFAULT 'sandbox',
			status TEXT NOT NULL DEFAULT 'draft',
			root_lot_id TEXT NOT NULL REFERENCES lots(id),
			root_lot_no TEXT NOT NULL,
			as_of TEXT NOT NULL,
			affected_lots_count INTEGER NOT NULL DEFAULT 0,
			affected_wip_qty REAL NOT NULL DEFAULT 0,
			affected_fg_qty REAL NOT NULL DEFAULT 0,
			affected_shipped_qty REAL NOT NULL DEFAULT 0,
			affected_serials_count INTEGER NOT NULL DEFAULT 0,
			affected_customers_count INTEGER NOT NULL DEFAULT 0,
			impact_json TEXT NOT NULL DEFAULT '{}',
			notice_draft TEXT NOT NULL DEFAULT '',
			incomplete_warnings_json TEXT NOT NULL DEFAULT '[]',
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			assessed_by INTEGER NOT NULL DEFAULT 0,
			assessed_by_name TEXT NOT NULL DEFAULT '',
			assessed_at TEXT NOT NULL DEFAULT '',
			approved_by INTEGER NOT NULL DEFAULT 0,
			approved_by_name TEXT NOT NULL DEFAULT '',
			approved_at TEXT NOT NULL DEFAULT '',
			approval_note TEXT NOT NULL DEFAULT '',
			executed_at TEXT NOT NULL DEFAULT '',
			closed_at TEXT NOT NULL DEFAULT '',
			close_reason TEXT NOT NULL DEFAULT '',
			version INTEGER NOT NULL DEFAULT 1,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_recalls_status ON recall_cases(status);`,

		`CREATE TABLE IF NOT EXISTS source_records (
			id TEXT PRIMARY KEY,
			source_system TEXT NOT NULL,
			external_id TEXT NOT NULL,
			source_version TEXT NOT NULL,
			priority INTEGER NOT NULL DEFAULT 50,
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL DEFAULT '',
			lot_no TEXT NOT NULL DEFAULT '',
			payload_hash TEXT NOT NULL,
			payload_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'applied',
			conflict_reason TEXT NOT NULL DEFAULT '',
			resolution_note TEXT NOT NULL DEFAULT '',
			resolved_by INTEGER NOT NULL DEFAULT 0,
			resolved_by_name TEXT NOT NULL DEFAULT '',
			resolved_at TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			UNIQUE(source_system, external_id, source_version)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_source_status ON source_records(status);`,

		`CREATE TABLE IF NOT EXISTS attachments (
			id TEXT PRIMARY KEY,
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			file_name TEXT NOT NULL,
			stored_name TEXT NOT NULL,
			mime_type TEXT NOT NULL,
			size_bytes INTEGER NOT NULL,
			sha256 TEXT NOT NULL,
			uploaded_by INTEGER NOT NULL DEFAULT 0,
			uploaded_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_att_entity ON attachments(entity_type, entity_id);`,

		`CREATE TABLE IF NOT EXISTS idempotency_keys (
			key TEXT NOT NULL,
			method TEXT NOT NULL,
			path TEXT NOT NULL,
			user_id INTEGER NOT NULL,
			request_hash TEXT NOT NULL,
			status_code INTEGER NOT NULL,
			response_body TEXT NOT NULL,
			created_at TEXT NOT NULL,
			PRIMARY KEY (key, method, path, user_id)
		);`,

		`CREATE TABLE IF NOT EXISTS outbox_events (
			id TEXT PRIMARY KEY,
			topic TEXT NOT NULL,
			aggregate_type TEXT NOT NULL,
			aggregate_id TEXT NOT NULL,
			payload_json TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'sent',
			attempts INTEGER NOT NULL DEFAULT 1,
			last_error TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);`,

		`CREATE TABLE IF NOT EXISTS role_bindings (
			user_id INTEGER PRIMARY KEY,
			user_name TEXT NOT NULL DEFAULT '',
			roles_json TEXT NOT NULL DEFAULT '[]',
			supplier_scope TEXT NOT NULL DEFAULT '',
			factory_scope TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL
		);`,
	}

	for _, s := range stmts {
		if _, err := db.Exec(s); err != nil {
			return fmt.Errorf("exec migration: %w", err)
		}
	}
	return nil
}

func sha256Hex(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func seedDemo(db *sql.DB) error {
	var cnt int
	if err := db.QueryRow(`SELECT COUNT(*) FROM lots`).Scan(&cnt); err != nil {
		return err
	}
	if cnt > 0 {
		return nil
	}

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// Fixed deterministic UUIDs for clean demo & testing
	lotAlID := "10000000-0000-4000-8000-000000000001"     // LOT-AL-260401-08 (500kg incoming, 480 consumed -> 20kg closing)
	lotBrktID := "10000000-0000-4000-8000-000000000002"   // LOT-BRKT-260410-01 (480kg subcontract 苏州精铣, 420 consumed -> 60kg closing)
	lotCfID := "10000000-0000-4000-8000-000000000003"     // LOT-CF-260405-03 (100 pcs carbon plate, 80 consumed -> 20 pcs closing)
	lotDrID := "10000000-0000-4000-8000-000000000004"     // LOT-DR-260415-01 (80 台 finished P-DRONE-01, 60 shipped -> 20 closing)
	lotRwkID := "10000000-0000-4000-8000-000000000005"    // LOT-RWK-260417-01 (rework batch forming safe rework cycle with LOT-DR-260415-01)
	lotMtrID := "10000000-0000-4000-8000-000000000006"    // LOT-MOTOR-260408-05 (incomplete data quality yellow alert)
	lotDr2ID := "10000000-0000-4000-8000-000000000007"    // LOT-DR-260419-02 (10 台 finished using incomplete motor lot)

	lotStmt := `INSERT INTO lots (
		id, lot_no, scope, lot_type, item_code, item_name, spec, supplier_name, factory_name,
		mfg_date, expiry_date, uom, precision,
		opening_qty, received_qty, produced_qty, returned_qty,
		consumed_qty, shipped_qty, scrapped_qty, closing_qty,
		status, data_quality, incomplete_reason, source_system, external_id, source_version,
		parent_lot_id, quarantine_reason, version, created_by, created_by_name, created_at, updated_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

	lotsData := [][]any{
		// 1. 来料 LOT-AL-260401-08: 500 kg received, 480 kg consumed to subcontract, 20 kg closing (open to test 20 kg split!)
		{
			lotAlID, "LOT-AL-260401-08", "深圳一厂", "incoming", "MAT-AL6061", "6061-T6 航空铝合金型材", "Φ60×2000mm 固溶时效",
			"华东铝业集团", "深圳一厂", "2026-03-28", "2028-03-28", "kg", 2,
			0.0, 500.0, 0.0, 0.0,
			480.0, 0.0, 0.0, 20.0,
			"partially_consumed", "complete", "", "inventory", "GRN-260401-08", "1",
			"", "", 2, 1001, "陈志远", "2026-04-01T02:15:00Z", "2026-04-10T03:00:00Z",
		},
		// 2. 外协转换 LOT-BRKT-260410-01: 480 kg produced by 苏州精铣, 400 kg consumed to LOT-DR-260415-01 + 20 kg to rework = 420 kg consumed, 60 kg closing; marked conflict due to pending weight discrepancy in conflict queue
		{
			lotBrktID, "LOT-BRKT-260410-01", "深圳一厂", "subcontract", "SEMI-BRKT-01", "无人机精密铝合金支架", "DWG-BRKT-2.3 阳极氧化",
			"苏州精铣", "深圳一厂", "2026-04-09", "2028-04-09", "kg", 2,
			0.0, 0.0, 480.0, 0.0,
			420.0, 0.0, 0.0, 60.0,
			"partially_consumed", "conflict", "来源冲突：外协交货单 SC-260418-07(v2) 申报 478.5 kg 与入库实称 480 kg 存在 1.5 kg 差异，待人工裁决",
			"subcontract", "SC-260418-07", "1",
			lotAlID, "", 3, 1002, "林敏", "2026-04-10T03:00:00Z", "2026-04-17T06:20:00Z",
		},
		// 3. 配套碳纤维机身板 LOT-CF-260405-03: 100 pcs received, 80 pcs consumed to assembly, 20 pcs closing
		{
			lotCfID, "LOT-CF-260405-03", "深圳一厂", "incoming", "MAT-CF-T700", "T700 碳纤维机身板", "3.0mm 3K斜纹哑光",
			"江苏复材科技", "深圳一厂", "2026-04-02", "2029-04-02", "pcs", 0,
			0.0, 100.0, 0.0, 0.0,
			80.0, 0.0, 0.0, 20.0,
			"partially_consumed", "complete", "", "inventory", "GRN-260405-03", "1",
			"", "", 2, 1001, "陈志远", "2026-04-05T01:30:00Z", "2026-04-15T04:10:00Z",
		},
		// 4. 整机装配批次 LOT-DR-260415-01: 80 台 produced (SN-DR-000101..000180), 60 台 shipped across 3 customer orders, 20 台 closing
		{
			lotDrID, "LOT-DR-260415-01", "深圳一厂", "finished", "P-DRONE-01", "工业巡检无人机整机", "四旋翼长航时 IP54",
			"深圳一厂总装车间", "深圳一厂", "2026-04-15", "2029-04-15", "台", 0,
			0.0, 0.0, 80.0, 0.0,
			0.0, 60.0, 0.0, 20.0,
			"partially_consumed", "complete", "", "shopfloor", "WO-260415-01", "1",
			lotBrktID, "", 4, 1003, "周工", "2026-04-15T04:10:00Z", "2026-04-24T08:30:00Z",
		},
		// 5. 返工批次 LOT-RWK-260417-01: 5 台 rework (bracket surface re-anodizing), explicit rework cycle with LOT-DR-260415-01
		{
			lotRwkID, "LOT-RWK-260417-01", "深圳一厂", "rework", "SEMI-BRKT-01", "支架阳极氧化返工批", "DWG-BRKT-2.3 返工复检",
			"苏州精铣", "深圳一厂", "2026-04-17", "2028-04-17", "台", 0,
			0.0, 0.0, 5.0, 0.0,
			5.0, 0.0, 0.0, 0.0,
			"consumed", "complete", "", "shopfloor", "RWK-260417-01", "1",
			lotBrktID, "", 2, 1003, "周工", "2026-04-17T06:20:00Z", "2026-04-18T02:00:00Z",
		},
		// 6. 不完整来源样本 LOT-MOTOR-260408-05 (yellow warning)
		{
			lotMtrID, "LOT-MOTOR-260408-05", "深圳一厂", "incoming", "MAT-MTR-4010", "4010 无刷直流电机", "KV380 双轴承",
			"常州微电动力", "深圳一厂", "2026-04-06", "2028-04-06", "pcs", 0,
			0.0, 60.0, 0.0, 0.0,
			40.0, 0.0, 0.0, 20.0,
			"partially_consumed", "incomplete", "缺少上游来料检验凭证与绕线批次号，请从仓储/来料系统补录",
			"inventory", "GRN-260408-05", "1",
			"", "", 1, 1001, "陈志远", "2026-04-08T05:00:00Z", "2026-04-19T03:00:00Z",
		},
		// 7. 含不完整上游的装配批次 LOT-DR-260419-02
		{
			lotDr2ID, "LOT-DR-260419-02", "深圳一厂", "finished", "P-DRONE-01", "工业巡检无人机整机（试产）", "四旋翼长航时 IP54",
			"深圳一厂总装车间", "深圳一厂", "2026-04-19", "2029-04-19", "台", 0,
			0.0, 0.0, 10.0, 0.0,
			0.0, 0.0, 0.0, 10.0,
			"open", "complete", "", "shopfloor", "WO-260419-02", "1",
			lotMtrID, "", 1, 1003, "周工", "2026-04-19T03:00:00Z", "2026-04-19T03:00:00Z",
		},
	}

	for _, row := range lotsData {
		if _, err := tx.Exec(lotStmt, row...); err != nil {
			return fmt.Errorf("seed lots: %w", err)
		}
	}

	// Transformations
	transStmt := `INSERT INTO transformations (
		id, transform_no, transform_type, vendor_name, work_order_no,
		inputs_json, outputs_json, scrap_qty, uom, is_rework,
		source_system, external_id, source_version, occurred_at, actor_id, actor_name, notes, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

	trSubID := "20000000-0000-4000-8000-000000000001"
	trAsmID := "20000000-0000-4000-8000-000000000002"
	trRwkID := "20000000-0000-4000-8000-000000000003"
	trAsm2ID := "20000000-0000-4000-8000-000000000004"

	transformsData := [][]any{
		{
			trSubID, "TR-260410-01", "subcontract", "苏州精铣", "SC-260418-07",
			`[{"lot_id":"10000000-0000-4000-8000-000000000001","lot_no":"LOT-AL-260401-08","qty":480,"uom":"kg"}]`,
			`[{"lot_id":"10000000-0000-4000-8000-000000000002","lot_no":"LOT-BRKT-260410-01","qty":480,"uom":"kg"}]`,
			0.0, "kg", 0, "subcontract", "SC-260418-07", "1", "2026-04-10T03:00:00Z", 1002, "林敏",
			"外协厂苏州精铣 CNC 精密铣削及阳极氧化，产出支架批次 LOT-BRKT-260410-01", "2026-04-10T03:00:00Z",
		},
		{
			trAsmID, "TR-260415-01", "assembly", "", "WO-260415-01",
			`[{"lot_id":"10000000-0000-4000-8000-000000000002","lot_no":"LOT-BRKT-260410-01","qty":400,"uom":"kg"},{"lot_id":"10000000-0000-4000-8000-000000000003","lot_no":"LOT-CF-260405-03","qty":80,"uom":"pcs"}]`,
			`[{"lot_id":"10000000-0000-4000-8000-000000000004","lot_no":"LOT-DR-260415-01","qty":80,"uom":"台"}]`,
			0.0, "台", 0, "shopfloor", "WO-260415-01", "1", "2026-04-15T04:10:00Z", 1003, "周工",
			"深圳一厂总装线合流装配 80 台 P-DRONE-01，生成序列 SN-DR-000101 至 SN-DR-000180", "2026-04-15T04:10:00Z",
		},
		{
			trRwkID, "TR-260417-01", "rework", "苏州精铣", "RWK-260417-01",
			`[{"lot_id":"10000000-0000-4000-8000-000000000002","lot_no":"LOT-BRKT-260410-01","qty":20,"uom":"kg"}]`,
			`[{"lot_id":"10000000-0000-4000-8000-000000000005","lot_no":"LOT-RWK-260417-01","qty":5,"uom":"台"}]`,
			0.0, "台", 1, "shopfloor", "RWK-260417-01", "1", "2026-04-17T06:20:00Z", 1003, "周工",
			"总装首检发现 5 套支架氧化膜偏薄，执行显式返工环重新阳极氧化并回流总装", "2026-04-17T06:20:00Z",
		},
		{
			trAsm2ID, "TR-260419-02", "assembly", "", "WO-260419-02",
			`[{"lot_id":"10000000-0000-4000-8000-000000000006","lot_no":"LOT-MOTOR-260408-05","qty":40,"uom":"pcs"}]`,
			`[{"lot_id":"10000000-0000-4000-8000-000000000007","lot_no":"LOT-DR-260419-02","qty":10,"uom":"台"}]`,
			0.0, "台", 0, "shopfloor", "WO-260419-02", "1", "2026-04-19T03:00:00Z", 1003, "周工",
			"试产 10 台整机装配（含不完整上游电机批次样本）", "2026-04-19T03:00:00Z",
		},
	}
	for _, row := range transformsData {
		if _, err := tx.Exec(transStmt, row...); err != nil {
			return fmt.Errorf("seed transformations: %w", err)
		}
	}

	// Consumption / Lineage Edges (including explicit rework cycle LOT-DR-260415-01 <-> LOT-RWK-260417-01)
	consStmt := `INSERT INTO consumptions (
		id, transform_id, edge_type, input_lot_id, output_lot_id,
		work_order_no, process_step, qty, uom, is_rework,
		source_system, external_id, source_version, occurred_at, operator_id, operator_name, notes, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

	consData := [][]any{
		{
			"30000000-0000-4000-8000-000000000001", trSubID, "subcontract", lotAlID, lotBrktID,
			"SC-260418-07", "外协CNC铣削与阳极氧化（苏州精铣）", 480.0, "kg", 0,
			"subcontract", "SC-260418-07", "1", "2026-04-10T03:00:00Z", 1002, "林敏",
			"来料 6061 铝材外协加工为精密支架", "2026-04-10T03:00:00Z",
		},
		{
			"30000000-0000-4000-8000-000000000002", trAsmID, "assembly", lotBrktID, lotDrID,
			"WO-260415-01", "总装机架合流装配", 400.0, "kg", 0,
			"shopfloor", "WO-260415-01-BRKT", "1", "2026-04-15T04:10:00Z", 1003, "周工",
			"支架合流投入整机装配 80 台", "2026-04-15T04:10:00Z",
		},
		{
			"30000000-0000-4000-8000-000000000003", trAsmID, "assembly", lotCfID, lotDrID,
			"WO-260415-01", "总装碳纤维机身板装配", 80.0, "pcs", 0,
			"shopfloor", "WO-260415-01-CF", "1", "2026-04-15T04:10:00Z", 1003, "周工",
			"碳纤维板合流投入整机装配 80 台", "2026-04-15T04:10:00Z",
		},
		{
			"30000000-0000-4000-8000-000000000004", trRwkID, "rework", lotBrktID, lotRwkID,
			"RWK-260417-01", "支架表面氧化复检返工", 20.0, "kg", 1,
			"shopfloor", "RWK-260417-01-IN", "1", "2026-04-17T06:20:00Z", 1003, "周工",
			"抽检氧化膜偏薄转入返工批", "2026-04-17T06:20:00Z",
		},
		// Explicit rework cycle edge 1: rework batch returns into finished lot
		{
			"30000000-0000-4000-8000-000000000005", trRwkID, "rework", lotRwkID, lotDrID,
			"RWK-260417-01", "返工合格回流总装", 5.0, "台", 1,
			"shopfloor", "RWK-260417-01-RET", "1", "2026-04-18T02:00:00Z", 1003, "周工",
			"返工合格件回流总装批次（is_rework=true）", "2026-04-18T02:00:00Z",
		},
		// Explicit rework cycle edge 2: finished lot sent back to rework batch (forms real bounded cycle!)
		{
			"30000000-0000-4000-8000-000000000006", trRwkID, "rework", lotDrID, lotRwkID,
			"RWK-260417-01", "总装退返氧化复工", 5.0, "台", 1,
			"shopfloor", "RWK-260417-01-LOOP", "1", "2026-04-17T06:15:00Z", 1003, "周工",
			"总装抽检退回返工环边（显式标记防无限遍历）", "2026-04-17T06:15:00Z",
		},
		{
			"30000000-0000-4000-8000-000000000007", trAsm2ID, "assembly", lotMtrID, lotDr2ID,
			"WO-260419-02", "试产动力装配", 40.0, "pcs", 0,
			"shopfloor", "WO-260419-02-MTR", "1", "2026-04-19T03:00:00Z", 1003, "周工",
			"40 台电机装配至 10 台无人机试产批次", "2026-04-19T03:00:00Z",
		},
	}
	for _, row := range consData {
		if _, err := tx.Exec(consStmt, row...); err != nil {
			return fmt.Errorf("seed consumptions: %w", err)
		}
	}

	// Pack Units
	pack1ID := "40000000-0000-4000-8000-000000000001"
	pack2ID := "40000000-0000-4000-8000-000000000002"
	pack3ID := "40000000-0000-4000-8000-000000000003"
	pack4ID := "40000000-0000-4000-8000-000000000004"

	packStmt := `INSERT INTO pack_units (id, pack_no, pack_type, lot_id, serial_count, expected_count, missing_count, status, created_at, updated_at)
	VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	packsData := [][]any{
		{pack1ID, "PKG-260416-01", "pallet", lotDrID, 25, 25, 0, "shipped", "2026-04-16T02:00:00Z", "2026-04-20T05:00:00Z"},
		{pack2ID, "PKG-260416-02", "pallet", lotDrID, 20, 20, 0, "shipped", "2026-04-16T02:30:00Z", "2026-04-22T06:00:00Z"},
		{pack3ID, "PKG-260416-03", "pallet", lotDrID, 15, 15, 0, "shipped", "2026-04-16T03:00:00Z", "2026-04-24T08:30:00Z"},
		{pack4ID, "PKG-260416-04", "pallet", lotDrID, 18, 20, 2, "pending_review", "2026-04-16T04:00:00Z", "2026-04-16T04:00:00Z"},
	}
	for _, row := range packsData {
		if _, err := tx.Exec(packStmt, row...); err != nil {
			return fmt.Errorf("seed pack_units: %w", err)
		}
	}

	// Shipments: 60 units shipped across 3 customer orders (25 + 20 + 15 = 60)
	ship1ID := "50000000-0000-4000-8000-000000000001"
	ship2ID := "50000000-0000-4000-8000-000000000002"
	ship3ID := "50000000-0000-4000-8000-000000000003"

	shipStmt := `INSERT INTO shipments (
		id, shipment_no, sales_order_no, customer_name, customer_code, destination, carrier_ref,
		shipped_at, lot_id, qty, uom, serial_count, status,
		source_system, external_id, source_version, created_by, created_by_name, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

	shipsData := [][]any{
		{
			ship1ID, "SHP-260420-01", "SO-2026-0412", "华南电网巡检公司", "CUST-SG-01", "广东省广州市天河区", "SF-9028173641",
			"2026-04-20T05:00:00Z", lotDrID, 25.0, "台", 25, "delivered",
			"inventory", "DO-260420-01", "1", 1004, "赵仓储", "2026-04-20T05:00:00Z",
		},
		{
			ship2ID, "SHP-260422-02", "SO-2026-0418", "西部光伏运维中心", "CUST-PV-08", "青海省西宁市城北区", "JD-8812394022",
			"2026-04-22T06:00:00Z", lotDrID, 20.0, "台", 20, "delivered",
			"inventory", "DO-260422-02", "1", 1004, "赵仓储", "2026-04-22T06:00:00Z",
		},
		{
			ship3ID, "SHP-260424-03", "SO-2026-0425", "海港智慧物流集团", "CUST-PT-15", "浙江省宁波市北仑区", "SF-9028991103",
			"2026-04-24T08:30:00Z", lotDrID, 15.0, "台", 15, "shipped",
			"inventory", "DO-260424-03", "1", 1004, "赵仓储", "2026-04-24T08:30:00Z",
		},
	}
	for _, row := range shipsData {
		if _, err := tx.Exec(shipStmt, row...); err != nil {
			return fmt.Errorf("seed shipments: %w", err)
		}
	}

	// Serials: SN-DR-000101 to SN-DR-000180 (80 units)
	// 101..125 -> ship1 (25), 126..145 -> ship2 (20), 146..160 -> ship3 (15), 161..178 -> packed in stock (18), 179..180 -> missing_review (2)
	serialStmt := `INSERT INTO serials (
		id, serial_no, lot_id, pack_unit_id, shipment_id, status, missing_flag, notes, created_at, updated_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

	for i := 1; i <= 80; i++ {
		num := 100 + i
		sn := fmt.Sprintf("SN-DR-%06d", num)
		sid := fmt.Sprintf("60000000-0000-4000-8000-%012d", num)
		packID := pack4ID
		shipID := ""
		status := "packed"
		missing := 0
		notes := "成品库待发"
		updatedAt := "2026-04-16T04:00:00Z"

		switch {
		case i <= 25:
			packID = pack1ID
			shipID = ship1ID
			status = "shipped"
			notes = "已发往华南电网巡检公司 SO-2026-0412"
			updatedAt = "2026-04-20T05:00:00Z"
		case i <= 45:
			packID = pack2ID
			shipID = ship2ID
			status = "shipped"
			notes = "已发往西部光伏运维中心 SO-2026-0418"
			updatedAt = "2026-04-22T06:00:00Z"
		case i <= 60:
			packID = pack3ID
			shipID = ship3ID
			status = "shipped"
			notes = "已发往海港智慧物流集团 SO-2026-0425"
			updatedAt = "2026-04-24T08:30:00Z"
		case i > 78:
			packID = ""
			status = "missing_review"
			missing = 1
			notes = "扫码装托时缺失绑定记录，待仓管复核"
			updatedAt = "2026-04-16T04:05:00Z"
		}

		if _, err := tx.Exec(serialStmt, sid, sn, lotDrID, packID, shipID, status, missing, notes, "2026-04-15T04:10:00Z", updatedAt); err != nil {
			return fmt.Errorf("seed serial %s: %w", sn, err)
		}
	}

	// Immutable lot_events ledger
	evStmt := `INSERT INTO lot_events (
		id, event_no, lot_id, event_type, direction, qty_delta, uom, ref_type, ref_id, is_rework,
		actor_id, actor_name, occurred_at, reason, before_json, after_json, request_id, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

	eventsData := [][]any{
		{"70000000-0000-4000-8000-000000000001", "EVT-260401-0001", lotAlID, "lot.created", "in", 500.0, "kg", "lot", lotAlID, 0, 1001, "陈志远", "2026-04-01T02:15:00Z", "来料入库登记 GRN-260401-08", `{}`, `{"received_qty":500,"closing_qty":500}`, "seed-001", "2026-04-01T02:15:00Z"},
		{"70000000-0000-4000-8000-000000000002", "EVT-260410-0002", lotAlID, "lot.transformed", "out", -480.0, "kg", "transformation", trSubID, 0, 1002, "林敏", "2026-04-10T03:00:00Z", "发外协苏州精铣加工 SC-260418-07", `{"closing_qty":500}`, `{"consumed_qty":480,"closing_qty":20}`, "seed-002", "2026-04-10T03:00:00Z"},
		{"70000000-0000-4000-8000-000000000003", "EVT-260410-0003", lotBrktID, "lot.created", "in", 480.0, "kg", "transformation", trSubID, 0, 1002, "林敏", "2026-04-10T03:00:00Z", "外协苏州精铣完工入库", `{}`, `{"produced_qty":480,"closing_qty":480}`, "seed-002", "2026-04-10T03:00:00Z"},
		{"70000000-0000-4000-8000-000000000004", "EVT-260415-0004", lotDrID, "lot.created", "in", 80.0, "台", "transformation", trAsmID, 0, 1003, "周工", "2026-04-15T04:10:00Z", "多料合流总装完工 80 台", `{}`, `{"produced_qty":80,"closing_qty":80}`, "seed-003", "2026-04-15T04:10:00Z"},
		{"70000000-0000-4000-8000-000000000005", "EVT-260417-0005", lotRwkID, "lot.rework", "in", 5.0, "台", "transformation", trRwkID, 1, 1003, "周工", "2026-04-17T06:20:00Z", "支架氧化膜返工环登记", `{}`, `{"produced_qty":5,"is_rework":true}`, "seed-004", "2026-04-17T06:20:00Z"},
		{"70000000-0000-4000-8000-000000000006", "EVT-260420-0006", lotDrID, "lot.shipped", "out", -25.0, "台", "shipment", ship1ID, 0, 1004, "赵仓储", "2026-04-20T05:00:00Z", "出货至华南电网巡检公司 SO-2026-0412", `{"closing_qty":80}`, `{"shipped_qty":25,"closing_qty":55}`, "seed-005", "2026-04-20T05:00:00Z"},
		{"70000000-0000-4000-8000-000000000007", "EVT-260422-0007", lotDrID, "lot.shipped", "out", -20.0, "台", "shipment", ship2ID, 0, 1004, "赵仓储", "2026-04-22T06:00:00Z", "出货至西部光伏运维中心 SO-2026-0418", `{"closing_qty":55}`, `{"shipped_qty":45,"closing_qty":35}`, "seed-006", "2026-04-22T06:00:00Z"},
		{"70000000-0000-4000-8000-000000000008", "EVT-260424-0008", lotDrID, "lot.shipped", "out", -15.0, "台", "shipment", ship3ID, 0, 1004, "赵仓储", "2026-04-24T08:30:00Z", "出货至海港智慧物流集团 SO-2026-0425", `{"closing_qty":35}`, `{"shipped_qty":60,"closing_qty":20}`, "seed-007", "2026-04-24T08:30:00Z"},
	}
	for _, row := range eventsData {
		if _, err := tx.Exec(evStmt, row...); err != nil {
			return fmt.Errorf("seed events: %w", err)
		}
	}

	// Source records including deduplication record + 1 active conflict record
	srcStmt := `INSERT INTO source_records (
		id, source_system, external_id, source_version, priority, entity_type, entity_id, lot_no,
		payload_hash, payload_json, status, conflict_reason, resolution_note, resolved_by, resolved_by_name, resolved_at, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

	pAl := `{"lot_no":"LOT-AL-260401-08","qty":500,"uom":"kg","supplier":"华东铝业集团"}`
	pBrkt1 := `{"lot_no":"LOT-BRKT-260410-01","qty":480,"uom":"kg","vendor":"苏州精铣"}`
	pBrkt2 := `{"lot_no":"LOT-BRKT-260410-01","qty":478.5,"uom":"kg","vendor":"苏州精铣","note":"外协称重修正"}`
	pDr := `{"lot_no":"LOT-DR-260415-01","qty":80,"uom":"台","work_order":"WO-260415-01"}`

	sourcesData := [][]any{
		{"80000000-0000-4000-8000-000000000001", "inventory", "GRN-260401-08", "1", 85, "lot", lotAlID, "LOT-AL-260401-08", sha256Hex(pAl), pAl, "applied", "", "", 0, "", "", "2026-04-01T02:15:00Z"},
		{"80000000-0000-4000-8000-000000000002", "subcontract", "SC-260418-07", "1", 80, "lot", lotBrktID, "LOT-BRKT-260410-01", sha256Hex(pBrkt1), pBrkt1, "applied", "", "", 0, "", "", "2026-04-10T03:00:00Z"},
		{"80000000-0000-4000-8000-000000000003", "subcontract", "SC-260418-07", "2", 80, "lot", lotBrktID, "LOT-BRKT-260410-01", sha256Hex(pBrkt2), pBrkt2, "conflict", "外协补录版本 v2 申报净重 478.5 kg 与已入账 v1 (480 kg) 冲突，已挂起等待人工裁决", "", 0, "", "", "2026-04-11T09:15:00Z"},
		{"80000000-0000-4000-8000-000000000004", "shopfloor", "WO-260415-01", "1", 90, "lot", lotDrID, "LOT-DR-260415-01", sha256Hex(pDr), pDr, "applied", "", "", 0, "", "", "2026-04-15T04:10:00Z"},
	}
	for _, row := range sourcesData {
		if _, err := tx.Exec(srcStmt, row...); err != nil {
			return fmt.Errorf("seed sources: %w", err)
		}
	}

	// Pre-seeded point-in-time snapshot as of 2026-04-23T00:00:00Z (shows 45 shipped units before Apr 24 shipment!)
	snapResult := map[string]any{
		"root_lot": map[string]any{
			"lot_id": lotAlID, "lot_no": "LOT-AL-260401-08", "lot_type": "incoming",
			"item_code": "MAT-AL6061", "item_name": "6061-T6 航空铝合金型材",
			"supplier_name": "华东铝业集团", "factory_name": "深圳一厂", "status": "partially_consumed",
			"uom": "kg", "closing_qty": 20.0, "received_qty": 500.0, "depth": 0, "data_quality": "complete",
			"source_system": "inventory",
		},
		"direction":            "downstream",
		"as_of":                "2026-04-23T00:00:00Z",
		"computed_at":          "2026-04-23T00:05:00Z",
		"max_depth":            10,
		"depth_truncated":      false,
		"rework_cycles_found":  1,
		"page":                 1,
		"page_size":            100,
		"total_nodes":          4,
		"total_shipped_qty":    45.0,
		"total_shipped_orders": 2,
		"total_wip_qty":        60.0,
		"total_finished_qty":   35.0,
		"customers":            []string{"华南电网巡检公司", "西部光伏运维中心"},
		"data_sources":         []string{"inventory", "shopfloor", "subcontract"},
		"incomplete_warnings": []map[string]any{
			{"severity": "warning", "code": "source_conflict", "lot_id": lotBrktID, "lot_no": "LOT-BRKT-260410-01", "message": "来源冲突：外协交货单 SC-260418-07(v2) 申报 478.5 kg 与入库实称 480 kg 存在差异"},
			{"severity": "warning", "code": "missing_serial", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "message": "存在 2 个缺失包装绑定记录的序列号（SN-DR-000179、SN-DR-000180），待复核"},
		},
		"nodes": []map[string]any{
			{"lot_id": lotAlID, "lot_no": "LOT-AL-260401-08", "lot_type": "incoming", "item_code": "MAT-AL6061", "item_name": "6061-T6 航空铝合金型材", "supplier_name": "华东铝业集团", "factory_name": "深圳一厂", "status": "partially_consumed", "uom": "kg", "closing_qty": 20.0, "depth": 0, "data_quality": "complete", "source_system": "inventory"},
			{"lot_id": lotBrktID, "lot_no": "LOT-BRKT-260410-01", "lot_type": "subcontract", "item_code": "SEMI-BRKT-01", "item_name": "无人机精密铝合金支架", "supplier_name": "苏州精铣", "factory_name": "深圳一厂", "status": "partially_consumed", "uom": "kg", "closing_qty": 60.0, "depth": 1, "data_quality": "conflict", "source_system": "subcontract"},
			{"lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "lot_type": "finished", "item_code": "P-DRONE-01", "item_name": "工业巡检无人机整机", "supplier_name": "深圳一厂总装车间", "factory_name": "深圳一厂", "status": "partially_consumed", "uom": "台", "closing_qty": 35.0, "shipped_qty": 45.0, "depth": 2, "data_quality": "complete", "source_system": "shopfloor", "serial_count": 80, "missing_serials": 2},
			{"lot_id": lotRwkID, "lot_no": "LOT-RWK-260417-01", "lot_type": "rework", "item_code": "SEMI-BRKT-01", "item_name": "支架阳极氧化返工批", "supplier_name": "苏州精铣", "factory_name": "深圳一厂", "status": "consumed", "uom": "台", "closing_qty": 0.0, "depth": 2, "data_quality": "complete", "source_system": "shopfloor"},
		},
		"edges": []map[string]any{
			{"id": "30000000-0000-4000-8000-000000000001", "edge_type": "subcontract", "input_lot_id": lotAlID, "input_lot_no": "LOT-AL-260401-08", "output_lot_id": lotBrktID, "output_lot_no": "LOT-BRKT-260410-01", "qty": 480.0, "uom": "kg", "is_rework": false, "occurred_at": "2026-04-10T03:00:00Z"},
			{"id": "30000000-0000-4000-8000-000000000002", "edge_type": "assembly", "input_lot_id": lotBrktID, "input_lot_no": "LOT-BRKT-260410-01", "output_lot_id": lotDrID, "output_lot_no": "LOT-DR-260415-01", "qty": 400.0, "uom": "kg", "is_rework": false, "occurred_at": "2026-04-15T04:10:00Z"},
			{"id": "30000000-0000-4000-8000-000000000004", "edge_type": "rework", "input_lot_id": lotBrktID, "input_lot_no": "LOT-BRKT-260410-01", "output_lot_id": lotRwkID, "output_lot_no": "LOT-RWK-260417-01", "qty": 20.0, "uom": "kg", "is_rework": true, "occurred_at": "2026-04-17T06:20:00Z"},
			{"id": "30000000-0000-4000-8000-000000000005", "edge_type": "rework", "input_lot_id": lotRwkID, "input_lot_no": "LOT-RWK-260417-01", "output_lot_id": lotDrID, "output_lot_no": "LOT-DR-260415-01", "qty": 5.0, "uom": "台", "is_rework": true, "cycle_detected": true, "occurred_at": "2026-04-18T02:00:00Z"},
		},
		"shipments": []map[string]any{
			{"id": ship1ID, "shipment_no": "SHP-260420-01", "sales_order_no": "SO-2026-0412", "customer_name": "华南电网巡检公司", "shipped_at": "2026-04-20T05:00:00Z", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "qty": 25.0, "uom": "台", "serial_count": 25, "status": "delivered"},
			{"id": ship2ID, "shipment_no": "SHP-260422-02", "sales_order_no": "SO-2026-0418", "customer_name": "西部光伏运维中心", "shipped_at": "2026-04-22T06:00:00Z", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "qty": 20.0, "uom": "台", "serial_count": 20, "status": "delivered"},
		},
	}
	snapJSON, _ := json.Marshal(snapResult)
	snapWarnJSON := `[{"severity":"warning","code":"source_conflict","lot_id":"10000000-0000-4000-8000-000000000002","lot_no":"LOT-BRKT-260410-01","message":"来源冲突：外协交货单 SC-260418-07(v2) 申报 478.5 kg 与入库实称 480 kg 存在差异"},{"severity":"warning","code":"missing_serial","lot_id":"10000000-0000-4000-8000-000000000004","lot_no":"LOT-DR-260415-01","message":"存在 2 个缺失包装绑定记录的序列号（SN-DR-000179、SN-DR-000180），待复核"}]`

	_, err = tx.Exec(`INSERT INTO trace_snapshots (
		id, snapshot_no, root_lot_id, root_lot_no, direction, as_of, max_depth, computed_at,
		node_count, edge_count, shipped_units, affected_customers,
		incomplete_warnings_json, data_sources_json, result_json, sha256,
		created_by, created_by_name, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		"90000000-0000-4000-8000-000000000001", "SNP-260423-01", lotAlID, "LOT-AL-260401-08",
		"downstream", "2026-04-23T00:00:00Z", 10, "2026-04-23T00:05:00Z",
		4, 4, 45.0, 2,
		snapWarnJSON, `["inventory","shopfloor","subcontract"]`, string(snapJSON), sha256Hex(string(snapJSON)),
		1002, "林敏", "2026-04-23T00:05:00Z",
	)
	if err != nil {
		return fmt.Errorf("seed snapshot: %w", err)
	}

	// Pre-seeded Recall Drill Case RC-2026-0001 (sandbox, assessed, 60 units across 3 customer orders)
	recallImpact := map[string]any{
		"root_lot_no":          "LOT-AL-260401-08",
		"as_of":                "2026-04-25T10:00:00Z",
		"computed_at":          "2026-04-25T10:00:00Z",
		"affected_lots_count":  4,
		"affected_wip_qty":     60.0,
		"affected_fg_qty":      20.0,
		"affected_shipped_qty": 60.0,
		"affected_serials":     80,
		"affected_customers":   3,
		"data_sources":         []string{"inventory", "shopfloor", "subcontract"},
		"masked":               false,
		"incomplete_warnings": []map[string]any{
			{"severity": "warning", "code": "source_conflict", "lot_id": lotBrktID, "lot_no": "LOT-BRKT-260410-01", "message": "来源冲突：外协交货单 SC-260418-07(v2) 申报 478.5 kg 与入库实称 480 kg 存在差异"},
			{"severity": "warning", "code": "missing_serial", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "message": "存在 2 个缺失包装绑定记录的序列号（SN-DR-000179、SN-DR-000180），待复核"},
		},
		"affected_lots": []map[string]any{
			{"lot_id": lotAlID, "lot_no": "LOT-AL-260401-08", "lot_type": "incoming", "item_code": "MAT-AL6061", "item_name": "6061-T6 航空铝合金型材", "supplier_name": "华东铝业集团", "factory_name": "深圳一厂", "status": "partially_consumed", "uom": "kg", "closing_qty": 20.0, "depth": 0, "data_quality": "complete", "source_system": "inventory"},
			{"lot_id": lotBrktID, "lot_no": "LOT-BRKT-260410-01", "lot_type": "subcontract", "item_code": "SEMI-BRKT-01", "item_name": "无人机精密铝合金支架", "supplier_name": "苏州精铣", "factory_name": "深圳一厂", "status": "partially_consumed", "uom": "kg", "closing_qty": 60.0, "depth": 1, "data_quality": "conflict", "source_system": "subcontract"},
			{"lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "lot_type": "finished", "item_code": "P-DRONE-01", "item_name": "工业巡检无人机整机", "supplier_name": "深圳一厂总装车间", "factory_name": "深圳一厂", "status": "partially_consumed", "uom": "台", "closing_qty": 20.0, "shipped_qty": 60.0, "depth": 2, "data_quality": "complete", "source_system": "shopfloor", "serial_count": 80, "missing_serials": 2},
			{"lot_id": lotRwkID, "lot_no": "LOT-RWK-260417-01", "lot_type": "rework", "item_code": "SEMI-BRKT-01", "item_name": "支架阳极氧化返工批", "supplier_name": "苏州精铣", "factory_name": "深圳一厂", "status": "consumed", "uom": "台", "closing_qty": 0.0, "depth": 2, "data_quality": "complete", "source_system": "shopfloor"},
		},
		"affected_shipments": []map[string]any{
			{"id": ship1ID, "shipment_no": "SHP-260420-01", "sales_order_no": "SO-2026-0412", "customer_name": "华南电网巡检公司", "customer_code": "CUST-SG-01", "destination": "广东省广州市天河区", "shipped_at": "2026-04-20T05:00:00Z", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "qty": 25.0, "uom": "台", "serial_count": 25, "status": "delivered"},
			{"id": ship2ID, "shipment_no": "SHP-260422-02", "sales_order_no": "SO-2026-0418", "customer_name": "西部光伏运维中心", "customer_code": "CUST-PV-08", "destination": "青海省西宁市城北区", "shipped_at": "2026-04-22T06:00:00Z", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "qty": 20.0, "uom": "台", "serial_count": 20, "status": "delivered"},
			{"id": ship3ID, "shipment_no": "SHP-260424-03", "sales_order_no": "SO-2026-0425", "customer_name": "海港智慧物流集团", "customer_code": "CUST-PT-15", "destination": "浙江省宁波市北仑区", "shipped_at": "2026-04-24T08:30:00Z", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "qty": 15.0, "uom": "台", "serial_count": 15, "status": "shipped"},
		},
		"evidence_chain": []map[string]any{
			{"evidence_type": "shipment", "ref_id": ship1ID, "ref_no": "SHP-260420-01", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "sales_order_no": "SO-2026-0412", "customer_name": "华南电网巡检公司", "qty": 25.0, "uom": "台", "occurred_at": "2026-04-20T05:00:00Z", "path_lot_nos": []string{"LOT-AL-260401-08", "LOT-BRKT-260410-01", "LOT-DR-260415-01"}, "serial_range": "SN-DR-000101 ~ SN-DR-000125", "summary": "订单 SO-2026-0412 已交付 25 台，谱系直溯来料 LOT-AL-260401-08"},
			{"evidence_type": "shipment", "ref_id": ship2ID, "ref_no": "SHP-260422-02", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "sales_order_no": "SO-2026-0418", "customer_name": "西部光伏运维中心", "qty": 20.0, "uom": "台", "occurred_at": "2026-04-22T06:00:00Z", "path_lot_nos": []string{"LOT-AL-260401-08", "LOT-BRKT-260410-01", "LOT-DR-260415-01"}, "serial_range": "SN-DR-000126 ~ SN-DR-000145", "summary": "订单 SO-2026-0418 已交付 20 台，谱系直溯来料 LOT-AL-260401-08"},
			{"evidence_type": "shipment", "ref_id": ship3ID, "ref_no": "SHP-260424-03", "lot_id": lotDrID, "lot_no": "LOT-DR-260415-01", "sales_order_no": "SO-2026-0425", "customer_name": "海港智慧物流集团", "qty": 15.0, "uom": "台", "occurred_at": "2026-04-24T08:30:00Z", "path_lot_nos": []string{"LOT-AL-260401-08", "LOT-BRKT-260410-01", "LOT-DR-260415-01"}, "serial_range": "SN-DR-000146 ~ SN-DR-000160", "summary": "订单 SO-2026-0425 已发运 15 台，谱系直溯来料 LOT-AL-260401-08"},
		},
	}
	recallImpactJSON, _ := json.Marshal(recallImpact)

	noticeDraft := `【沙盒演练通知草稿｜待质量负责人复核】
尊敬的客户：
我们在对原材料批次 LOT-AL-260401-08（经外协苏州精铣加工为 LOT-BRKT-260410-01）开展例行追溯复核时，发现相关支架可能存在阳极氧化膜厚度偏薄风险。
本次影响评估涉及整机批次 LOT-DR-260415-01 共 60 台已发运设备（3 笔客户订单，序列范围 SN-DR-000101 至 SN-DR-000160），另有 20 台成品在库待隔离复检。
说明：本通知仅为召回演练草稿，尚未正式生效或对外发送；正式冻结与客户通告需由质量负责人审批确认。`

	_, err = tx.Exec(`INSERT INTO recall_cases (
		id, recall_no, title, reason, severity, mode, status,
		root_lot_id, root_lot_no, as_of,
		affected_lots_count, affected_wip_qty, affected_fg_qty, affected_shipped_qty,
		affected_serials_count, affected_customers_count,
		impact_json, notice_draft, incomplete_warnings_json,
		created_by, created_by_name, assessed_by, assessed_by_name, assessed_at,
		version, created_at, updated_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		"a0000000-0000-4000-8000-000000000001", "RC-2026-0001",
		"6061 铝合金支架阳极氧化膜偏薄召回演练",
		"针对来料 LOT-AL-260401-08 经外协苏州精铣转换后的整机出货范围开展年度沙盒召回演练",
		"S2", "sandbox", "assessed",
		lotAlID, "LOT-AL-260401-08", "2026-04-25T10:00:00Z",
		4, 60.0, 20.0, 60.0, 80, 3,
		string(recallImpactJSON), noticeDraft, snapWarnJSON,
		1002, "林敏", 1002, "林敏", "2026-04-25T10:00:00Z",
		2, "2026-04-25T09:50:00Z", "2026-04-25T10:00:00Z",
	)
	if err != nil {
		return fmt.Errorf("seed recall: %w", err)
	}

	// Local outbox entries (including 1 failed retryable event for demo)
	outboxStmt := `INSERT INTO outbox_events (id, topic, aggregate_type, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at)
	VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	_, _ = tx.Exec(outboxStmt, "b0000000-0000-4000-8000-000000000001", "trace.lot.transformed", "transformation", trAsmID, `{"transform_no":"TR-260415-01","output_lot":"LOT-DR-260415-01","qty":80}`, "sent", 1, "", "2026-04-15T04:10:00Z", "2026-04-15T04:10:01Z")
	_, _ = tx.Exec(outboxStmt, "b0000000-0000-4000-8000-000000000002", "trace.recall.assessed", "recall", "a0000000-0000-4000-8000-000000000001", `{"recall_no":"RC-2026-0001","mode":"sandbox","shipped_qty":60}`, "failed", 2, "下游通知网关超时（演练环境可点击重试）", "2026-04-25T10:00:00Z", "2026-04-25T10:01:00Z")

	return tx.Commit()
}
