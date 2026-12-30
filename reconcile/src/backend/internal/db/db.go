package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/dootask/reconcile/internal/model"
	_ "modernc.org/sqlite"
)

type Options struct {
	Path     string
	SkipSeed bool
}

func Open(opts Options) (*sql.DB, error) {
	if opts.Path != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(opts.Path), 0o755); err != nil {
			return nil, fmt.Errorf("create db dir: %w", err)
		}
	}

	database, err := sql.Open("sqlite", opts.Path)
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

	for _, stmt := range schemaStatements {
		if _, err := database.Exec(stmt); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("init schema: %w", err)
		}
	}

	if !opts.SkipSeed {
		if err := seedSampleData(database); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("seed sample data: %w", err)
		}
	}

	return database, nil
}

func CheckWAL(database *sql.DB) bool {
	var mode string
	if err := database.QueryRow("PRAGMA journal_mode;").Scan(&mode); err != nil {
		return false
	}
	return mode == "wal" || mode == "WAL"
}

var schemaStatements = []string{
	`CREATE TABLE IF NOT EXISTS accounts (
		id TEXT PRIMARY KEY,
		entity_name TEXT NOT NULL,
		name TEXT NOT NULL,
		bank_name TEXT NOT NULL DEFAULT '',
		account_no TEXT NOT NULL DEFAULT '',
		account_type TEXT NOT NULL DEFAULT 'bank',
		currency TEXT NOT NULL DEFAULT 'CNY',
		minor_unit INTEGER NOT NULL DEFAULT 2,
		opening_balance_cents INTEGER NOT NULL DEFAULT 0,
		status TEXT NOT NULL DEFAULT 'active',
		department_id INTEGER NOT NULL DEFAULT 0,
		version INTEGER NOT NULL DEFAULT 1,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	`CREATE INDEX IF NOT EXISTS idx_accounts_status ON accounts(status, currency);`,

	`CREATE TABLE IF NOT EXISTS mapping_templates (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		source_type TEXT NOT NULL DEFAULT 'bank',
		skip_rows INTEGER NOT NULL DEFAULT 0,
		encoding TEXT NOT NULL DEFAULT 'auto',
		amount_mode TEXT NOT NULL DEFAULT 'dual_dc',
		date_format TEXT NOT NULL DEFAULT 'auto',
		column_map_json TEXT NOT NULL DEFAULT '{}',
		clean_patterns_json TEXT NOT NULL DEFAULT '[]',
		is_system INTEGER NOT NULL DEFAULT 0,
		version INTEGER NOT NULL DEFAULT 1,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,

	`CREATE TABLE IF NOT EXISTS statement_runs (
		id TEXT PRIMARY KEY,
		account_id TEXT NOT NULL,
		source_type TEXT NOT NULL DEFAULT 'bank',
		file_name TEXT NOT NULL,
		file_hash TEXT NOT NULL,
		period_key TEXT NOT NULL DEFAULT '',
		encoding TEXT NOT NULL DEFAULT 'utf-8',
		opening_balance_cents INTEGER NOT NULL DEFAULT 0,
		closing_balance_cents INTEGER NOT NULL DEFAULT 0,
		net_inflow_cents INTEGER NOT NULL DEFAULT 0,
		balance_check_ok INTEGER NOT NULL DEFAULT 1,
		balance_diff_cents INTEGER NOT NULL DEFAULT 0,
		total_rows INTEGER NOT NULL DEFAULT 0,
		inserted_rows INTEGER NOT NULL DEFAULT 0,
		skipped_rows INTEGER NOT NULL DEFAULT 0,
		error_rows INTEGER NOT NULL DEFAULT 0,
		suspected_dup_rows INTEGER NOT NULL DEFAULT 0,
		status TEXT NOT NULL DEFAULT 'completed',
		created_by INTEGER NOT NULL DEFAULT 0,
		created_by_name TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		UNIQUE(account_id, source_type, file_hash)
	);`,
	`CREATE INDEX IF NOT EXISTS idx_statement_runs_acc ON statement_runs(account_id, created_at DESC);`,

	`CREATE TABLE IF NOT EXISTS bank_lines (
		id TEXT PRIMARY KEY,
		account_id TEXT NOT NULL,
		statement_run_id TEXT NOT NULL DEFAULT '',
		period_key TEXT NOT NULL,
		tx_date TEXT NOT NULL,
		value_date TEXT NOT NULL DEFAULT '',
		bank_tx_no TEXT NOT NULL DEFAULT '',
		direction TEXT NOT NULL,
		amount_cents INTEGER NOT NULL,
		currency TEXT NOT NULL DEFAULT 'CNY',
		counterparty TEXT NOT NULL DEFAULT '',
		counterparty_clean TEXT NOT NULL DEFAULT '',
		memo TEXT NOT NULL DEFAULT '',
		memo_clean TEXT NOT NULL DEFAULT '',
		business_ref TEXT NOT NULL DEFAULT '',
		status TEXT NOT NULL DEFAULT 'pending',
		allocated_cents INTEGER NOT NULL DEFAULT 0,
		adjusted_cents INTEGER NOT NULL DEFAULT 0,
		remaining_cents INTEGER NOT NULL,
		suspected_duplicate INTEGER NOT NULL DEFAULT 0,
		suspected_dup_of TEXT NOT NULL DEFAULT '',
		is_internal_transfer INTEGER NOT NULL DEFAULT 0,
		transfer_pair_line_id TEXT NOT NULL DEFAULT '',
		assignee_id INTEGER NOT NULL DEFAULT 0,
		assignee_name TEXT NOT NULL DEFAULT '',
		assignee_avatar TEXT NOT NULL DEFAULT '',
		claim_note TEXT NOT NULL DEFAULT '',
		claimed_at TEXT NOT NULL DEFAULT '',
		claim_due_date TEXT NOT NULL DEFAULT '',
		task_id INTEGER NOT NULL DEFAULT 0,
		department_id INTEGER NOT NULL DEFAULT 0,
		carry_over_from_period TEXT NOT NULL DEFAULT '',
		version INTEGER NOT NULL DEFAULT 1,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT
	);`,
	`CREATE UNIQUE INDEX IF NOT EXISTS idx_bank_lines_acc_txno ON bank_lines(account_id, bank_tx_no) WHERE bank_tx_no != '';`,
	`CREATE INDEX IF NOT EXISTS idx_bank_lines_acc_period ON bank_lines(account_id, period_key, status);`,
	`CREATE INDEX IF NOT EXISTS idx_bank_lines_assignee ON bank_lines(assignee_id, status);`,
	`CREATE INDEX IF NOT EXISTS idx_bank_lines_dup_check ON bank_lines(account_id, tx_date, direction, amount_cents, counterparty_clean);`,

	`CREATE TABLE IF NOT EXISTS open_items (
		id TEXT PRIMARY KEY,
		entity_name TEXT NOT NULL DEFAULT '',
		item_type TEXT NOT NULL DEFAULT 'receivable',
		doc_no TEXT NOT NULL,
		order_no TEXT NOT NULL DEFAULT '',
		source_system TEXT NOT NULL DEFAULT 'manual',
		external_ref TEXT NOT NULL DEFAULT '',
		counterparty TEXT NOT NULL DEFAULT '',
		counterparty_clean TEXT NOT NULL DEFAULT '',
		tx_date TEXT NOT NULL,
		due_date TEXT NOT NULL DEFAULT '',
		direction TEXT NOT NULL,
		amount_cents INTEGER NOT NULL,
		currency TEXT NOT NULL DEFAULT 'CNY',
		allocated_cents INTEGER NOT NULL DEFAULT 0,
		remaining_cents INTEGER NOT NULL,
		status TEXT NOT NULL DEFAULT 'open',
		memo TEXT NOT NULL DEFAULT '',
		owner_id INTEGER NOT NULL DEFAULT 0,
		owner_name TEXT NOT NULL DEFAULT '',
		department_id INTEGER NOT NULL DEFAULT 0,
		version INTEGER NOT NULL DEFAULT 1,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		UNIQUE(source_system, doc_no)
	);`,
	`CREATE INDEX IF NOT EXISTS idx_open_items_match ON open_items(currency, direction, status, tx_date);`,

	`CREATE TABLE IF NOT EXISTS allocations (
		id TEXT PRIMARY KEY,
		bank_line_id TEXT NOT NULL,
		open_item_id TEXT NOT NULL DEFAULT '',
		transfer_bank_line_id TEXT NOT NULL DEFAULT '',
		allocation_type TEXT NOT NULL DEFAULT 'match',
		signed_amount_cents INTEGER NOT NULL,
		currency TEXT NOT NULL DEFAULT 'CNY',
		fx_rate_num INTEGER NOT NULL DEFAULT 1,
		fx_rate_den INTEGER NOT NULL DEFAULT 1,
		fx_diff_cents INTEGER NOT NULL DEFAULT 0,
		parent_allocation_id TEXT NOT NULL DEFAULT '',
		is_reversed INTEGER NOT NULL DEFAULT 0,
		period_key TEXT NOT NULL DEFAULT '',
		note TEXT NOT NULL DEFAULT '',
		created_by INTEGER NOT NULL DEFAULT 0,
		created_by_name TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		FOREIGN KEY (bank_line_id) REFERENCES bank_lines(id) ON DELETE RESTRICT
	);`,
	`CREATE INDEX IF NOT EXISTS idx_allocations_line ON allocations(bank_line_id, is_reversed);`,
	`CREATE INDEX IF NOT EXISTS idx_allocations_item ON allocations(open_item_id, is_reversed);`,

	`CREATE TABLE IF NOT EXISTS adjustments (
		id TEXT PRIMARY KEY,
		bank_line_id TEXT NOT NULL,
		category TEXT NOT NULL,
		signed_amount_cents INTEGER NOT NULL,
		currency TEXT NOT NULL DEFAULT 'CNY',
		reason TEXT NOT NULL DEFAULT '',
		status TEXT NOT NULL DEFAULT 'confirmed',
		parent_adjustment_id TEXT NOT NULL DEFAULT '',
		period_key TEXT NOT NULL DEFAULT '',
		created_by INTEGER NOT NULL DEFAULT 0,
		created_by_name TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		FOREIGN KEY (bank_line_id) REFERENCES bank_lines(id) ON DELETE RESTRICT
	);`,
	`CREATE INDEX IF NOT EXISTS idx_adjustments_line ON adjustments(bank_line_id, status);`,

	`CREATE TABLE IF NOT EXISTS rules (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		priority INTEGER NOT NULL DEFAULT 50,
		enabled INTEGER NOT NULL DEFAULT 1,
		rule_type TEXT NOT NULL,
		match_field TEXT NOT NULL DEFAULT 'counterparty',
		pattern TEXT NOT NULL,
		target_value TEXT NOT NULL DEFAULT '',
		date_window_days INTEGER NOT NULL DEFAULT 14,
		fee_max_cents INTEGER NOT NULL DEFAULT 0,
		created_by INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	`CREATE INDEX IF NOT EXISTS idx_rules_priority ON rules(enabled, priority ASC);`,

	`CREATE TABLE IF NOT EXISTS periods (
		id TEXT PRIMARY KEY,
		account_id TEXT NOT NULL,
		period_key TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'open',
		opening_balance_cents INTEGER NOT NULL DEFAULT 0,
		expected_opening_cents INTEGER NOT NULL DEFAULT 0,
		statement_closing_cents INTEGER NOT NULL DEFAULT 0,
		book_closing_cents INTEGER NOT NULL DEFAULT 0,
		bank_in_transit_cents INTEGER NOT NULL DEFAULT 0,
		book_in_transit_cents INTEGER NOT NULL DEFAULT 0,
		variance_cents INTEGER NOT NULL DEFAULT 0,
		variance_note TEXT NOT NULL DEFAULT '',
		unmatched_snapshot_json TEXT NOT NULL DEFAULT '[]',
		closed_by INTEGER NOT NULL DEFAULT 0,
		closed_by_name TEXT NOT NULL DEFAULT '',
		closed_at TEXT NOT NULL DEFAULT '',
		reviewed_by INTEGER NOT NULL DEFAULT 0,
		reviewed_by_name TEXT NOT NULL DEFAULT '',
		reviewed_at TEXT NOT NULL DEFAULT '',
		last_adjusted_by INTEGER NOT NULL DEFAULT 0,
		reopen_reason TEXT NOT NULL DEFAULT '',
		reopened_by INTEGER NOT NULL DEFAULT 0,
		reopened_at TEXT NOT NULL DEFAULT '',
		version INTEGER NOT NULL DEFAULT 1,
		updated_at TEXT NOT NULL,
		UNIQUE(account_id, period_key),
		FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT
	);`,

	`CREATE TABLE IF NOT EXISTS role_bindings (
		user_id INTEGER PRIMARY KEY,
		user_name TEXT NOT NULL DEFAULT '',
		roles_json TEXT NOT NULL DEFAULT '[]',
		updated_at TEXT NOT NULL
	);`,

	`CREATE TABLE IF NOT EXISTS idempotency_keys (
		key TEXT PRIMARY KEY,
		user_id INTEGER NOT NULL,
		method TEXT NOT NULL,
		path TEXT NOT NULL,
		payload_hash TEXT NOT NULL,
		status_code INTEGER NOT NULL,
		response_json TEXT NOT NULL,
		created_at TEXT NOT NULL
	);`,

	`CREATE TABLE IF NOT EXISTS audit_logs (
		id TEXT PRIMARY KEY,
		request_id TEXT NOT NULL DEFAULT '',
		user_id INTEGER NOT NULL DEFAULT 0,
		user_name TEXT NOT NULL DEFAULT '',
		action TEXT NOT NULL,
		entity_type TEXT NOT NULL,
		entity_id TEXT NOT NULL,
		before_json TEXT NOT NULL DEFAULT '',
		after_json TEXT NOT NULL DEFAULT '',
		reason TEXT NOT NULL DEFAULT '',
		source TEXT NOT NULL DEFAULT 'ui',
		created_at TEXT NOT NULL
	);`,
	`CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs(created_at DESC);`,
}

func seedSampleData(database *sql.DB) error {
	var count int
	if err := database.QueryRow(`SELECT COUNT(*) FROM accounts`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := database.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// 1. Accounts (multi-entity, multi-currency)
	accounts := []struct {
		id, entity, name, bank, no, accType, currency string
		minor                                         int
		opening                                       int64
	}{
		{"acc-cny-icbc", "华东运营主体", "工商银行基本户", "中国工商银行", "6222021001123458821", "bank", "CNY", 2, 50000000},
		{"acc-cny-alipay", "华东运营主体", "支付宝商户收款户", "支付宝商户平台", "2088102199887766", "payment", "CNY", 2, 8000000},
		{"acc-usd-hsbc", "香港贸易主体", "汇丰美元结算户", "HSBC Hong Kong", "004-882190-838", "bank", "USD", 2, 2500000},
	}
	for _, a := range accounts {
		if _, err := tx.Exec(
			`INSERT INTO accounts (id, entity_name, name, bank_name, account_no, account_type, currency, minor_unit, opening_balance_cents, status, department_id, version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, 1, ?, ?)`,
			a.id, a.entity, a.name, a.bank, a.no, a.accType, a.currency, a.minor, a.opening, now, now,
		); err != nil {
			return err
		}
	}

	// 2. Mapping Templates
	templates := []struct {
		id, name, sourceType, encoding, amountMode, colMap, clean string
		skip                                                      int
	}{
		{
			"tpl-bank-dc", "标准银行借贷双列流水模板", "bank", "auto", "dual_dc",
			`{"tx_date":"交易日期","bank_tx_no":"流水号","counterparty":"对方户名","memo":"摘要","debit":"支出金额","credit":"收入金额"}`,
			`["网银转账-","跨行代付:","银企直联"]`, 0,
		},
		{
			"tpl-payment-signed", "支付平台结算单模板（含手续费）", "payment", "auto", "signed",
			`{"tx_date":"入账日期","bank_tx_no":"商户订单/流水号","counterparty":"买家/对方名称","memo":"商品/备注","amount":"实收净额","direction":"收支方向"}`,
			`["渠道结算-","快捷支付"]`, 1,
		},
		{
			"tpl-open-items", "业务未清项导入模板（应收/应付/退款）", "open_items", "auto", "signed",
			`{"doc_no":"单据编号","order_no":"订单号","item_type":"类型","counterparty":"往来单位","tx_date":"单据日期","due_date":"到期日","amount":"金额","currency":"币种","memo":"备注"}`,
			`[]`, 0,
		},
	}
	for _, t := range templates {
		if _, err := tx.Exec(
			`INSERT INTO mapping_templates (id, name, source_type, skip_rows, encoding, amount_mode, date_format, column_map_json, clean_patterns_json, is_system, version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, 'auto', ?, ?, 1, 1, ?, ?)`,
			t.id, t.name, t.sourceType, t.skip, t.encoding, t.amountMode, t.colMap, t.clean, now, now,
		); err != nil {
			return err
		}
	}

	// 3. Matching Rules
	rules := []struct {
		id, name, ruleType, field, pattern, target string
		prio, days                                 int
		feeMax                                     int64
	}{
		{"rule-alias-hongda", "宏达商贸支付宝别名归一化", "alias", "counterparty", "宏达商贸(支付宝)", "宏达商贸有限公司", 10, 14, 0},
		{"rule-fee-channel", "支付渠道千分之三手续费提取", "fee_extract", "memo", "手续费", "bank_fee", 20, 14, 50000},
		{"rule-internal-alipay", "支付宝提现至工行内部划转", "internal_transfer", "memo", "支付宝提现", "internal_transfer", 30, 3, 0},
		{"rule-date-window", "默认跨日到账窗口 ±14 天", "date_window", "memo", "*", "14", 40, 14, 0},
	}
	for _, r := range rules {
		if _, err := tx.Exec(
			`INSERT INTO rules (id, name, priority, enabled, rule_type, match_field, pattern, target_value, date_window_days, fee_max_cents, created_by, created_at, updated_at)
			 VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
			r.id, r.name, r.prio, r.ruleType, r.field, r.pattern, r.target, r.days, r.feeMax, now, now,
		); err != nil {
			return err
		}
	}

	// 4. Seed Statement Run
	if _, err := tx.Exec(
		`INSERT INTO statement_runs (id, account_id, source_type, file_name, file_hash, period_key, encoding, opening_balance_cents, closing_balance_cents, net_inflow_cents, balance_check_ok, balance_diff_cents, total_rows, inserted_rows, skipped_rows, error_rows, suspected_dup_rows, status, created_by, created_by_name, created_at)
		 VALUES ('run-seed-alipay', 'acc-cny-alipay', 'payment', 'alipay_202612_demo.csv', 'seed-hash-alipay-202612', '2026-12', 'utf-8', 8000000, 3089700, -4910300, 1, 0, 3, 3, 0, 0, 0, 'completed', 0, 'System', ?),
		        ('run-seed-icbc', 'acc-cny-icbc', 'bank', 'icbc_202612_demo.csv', 'seed-hash-icbc-202612', '2026-12', 'utf-8', 50000000, 57660000, 7660000, 1, 0, 7, 7, 0, 0, 1, 'completed', 0, 'System', ?)`,
		now, now,
	); err != nil {
		return err
	}

	// 5. Open Items (including Batch-10 ORD-202612-1001: 600 + 400 = 1000 & refund 100)
	openItems := []struct {
		id, entity, itemType, docNo, orderNo, src, cp, txDate, dueDate, dir, cur, memo string
		amt                                                                            int64
	}{
		{"oi-1001-a", "华东运营主体", "receivable", "AR-202612-001", "ORD-202612-1001", "contracts", "宏达商贸有限公司", "2026-12-09", "2026-12-20", model.DirectionIn, "CNY", "订单 ORD-202612-1001 第一批发货应收", 60000},
		{"oi-1001-b", "华东运营主体", "receivable", "AR-202612-002", "ORD-202612-1001", "contracts", "宏达商贸有限公司", "2026-12-10", "2026-12-20", model.DirectionIn, "CNY", "订单 ORD-202612-1001 第二批发货应收", 40000},
		{"oi-1002", "华东运营主体", "refund", "RF-202612-001", "ORD-202612-1001", "manual", "宏达商贸有限公司", "2026-12-15", "2026-12-22", model.DirectionOut, "CNY", "订单 ORD-202612-1001 业务退货100待核退款（不含手续费）", 10000},
		{"oi-2001", "华东运营主体", "receivable", "INV-202612-018", "ORD-202612-2001", "contracts", "云帆智能制造有限公司", "2026-12-10", "2026-12-25", model.DirectionIn, "CNY", "年度维保尾款 INV-202612-018", 1280000},
		{"oi-3001", "华东运营主体", "receivable", "INV-202612-021", "ORD-202612-3001", "contracts", "星辰科技有限公司", "2026-12-12", "2026-12-26", model.DirectionIn, "CNY", "第一期技术服务费（同额候选A）", 500000},
		{"oi-3002", "华东运营主体", "receivable", "INV-202612-022", "ORD-202612-3002", "contracts", "星辰科技有限公司", "2026-12-12", "2026-12-26", model.DirectionIn, "CNY", "第二期技术服务费（同额候选B）", 500000},
		{"oi-7001", "香港贸易主体", "receivable", "INV-US-2026-09", "EXP-2026-09", "manual", "NorthStar Trading LLC", "2026-12-18", "2027-01-15", model.DirectionIn, "USD", "Export invoice INV-US-2026-09", 420000},
	}
	for _, oi := range openItems {
		if _, err := tx.Exec(
			`INSERT INTO open_items (id, entity_name, item_type, doc_no, order_no, source_system, external_ref, counterparty, counterparty_clean, tx_date, due_date, direction, amount_cents, currency, allocated_cents, remaining_cents, status, memo, owner_id, owner_name, department_id, version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'open', ?, 0, '', 0, 1, ?, ?)`,
			oi.id, oi.entity, oi.itemType, oi.docNo, oi.orderNo, oi.src, oi.orderNo, oi.cp, oi.cp, oi.txDate, oi.dueDate, oi.dir, oi.amt, oi.cur, oi.amt, oi.memo, now, now,
		); err != nil {
			return err
		}
	}

	// 6. Bank Lines
	type seedLine struct {
		id, accID, runID, period, txDate, txNo, dir, cur, cp, cpClean, memo, ref, status string
		amt, alloc, adj, rem                                                             int64
		susDup, isTransfer                                                               int
		susDupOf, pairID, carryFrom                                                      string
	}
	lines := []seedLine{
		// Batch-10 core scenario: 997 = 600 + 400 - 3 fee
		{
			id: "bl-1001", accID: "acc-cny-alipay", runID: "run-seed-alipay", period: "2026-12", txDate: "2026-12-10",
			txNo: "ALI202612100001", dir: model.DirectionIn, cur: "CNY",
			cp: "宏达商贸(支付宝)", cpClean: "宏达商贸有限公司",
			memo: "订单ORD-202612-1001渠道实收(已扣手续费3.00)", ref: "ORD-202612-1001",
			status: model.LineStatusSuggested, amt: 99700, rem: 99700,
		},
		// Batch-10 refund 100
		{
			id: "bl-1002", accID: "acc-cny-alipay", runID: "run-seed-alipay", period: "2026-12", txDate: "2026-12-15",
			txNo: "ALI202612150002", dir: model.DirectionOut, cur: "CNY",
			cp: "宏达商贸有限公司", cpClean: "宏达商贸有限公司",
			memo: "ORD-202612-1001 退货退款原路退回", ref: "ORD-202612-1001",
			status: model.LineStatusSuggested, amt: 10000, rem: 10000,
		},
		// Exact 1:1 unique zero-variance candidate
		{
			id: "bl-2001", accID: "acc-cny-icbc", runID: "run-seed-icbc", period: "2026-12", txDate: "2026-12-11",
			txNo: "ICBC202612110088", dir: model.DirectionIn, cur: "CNY",
			cp: "云帆智能制造有限公司", cpClean: "云帆智能制造有限公司",
			memo: "货款 INV-202612-018", ref: "INV-202612-018",
			status: model.LineStatusSuggested, amt: 1280000, rem: 1280000,
		},
		// Ambiguous 5,000.00 (matches two 5,000.00 open items equally)
		{
			id: "bl-3001", accID: "acc-cny-icbc", runID: "run-seed-icbc", period: "2026-12", txDate: "2026-12-13",
			txNo: "ICBC202612130042", dir: model.DirectionIn, cur: "CNY",
			cp: "星辰科技有限公司", cpClean: "星辰科技有限公司",
			memo: "往来货款", ref: "",
			status: model.LineStatusPending, amt: 500000, rem: 500000,
		},
		// Unclaimed receipts for claiming & aging
		{
			id: "bl-4001", accID: "acc-cny-icbc", runID: "run-seed-icbc", period: "2026-12", txDate: "2026-12-02",
			txNo: "ICBC202612020019", dir: model.DirectionIn, cur: "CNY",
			cp: "个人汇款-张伟", cpClean: "个人汇款-张伟",
			memo: "代付项目货款未注明单号", ref: "",
			status: model.LineStatusClaiming, amt: 860000, rem: 860000,
		},
		{
			id: "bl-4002", accID: "acc-cny-icbc", runID: "run-seed-icbc", period: "2026-12", txDate: "2026-11-20",
			txNo: "ICBC202611200077", dir: model.DirectionIn, cur: "CNY",
			cp: "联创物流有限公司", cpClean: "联创物流有限公司",
			memo: "保证金退还待业务确认", ref: "",
			status: model.LineStatusClaiming, amt: 320000, rem: 320000, carryFrom: "2026-11",
		},
		// Internal transfer pair (Alipay -> ICBC, 50,000.00, NOT counted as revenue)
		{
			id: "bl-5001", accID: "acc-cny-alipay", runID: "run-seed-alipay", period: "2026-12", txDate: "2026-12-16",
			txNo: "ALI202612160099", dir: model.DirectionOut, cur: "CNY",
			cp: "华东运营主体-工商银行基本户", cpClean: "华东运营主体-工商银行基本户",
			memo: "支付宝提现至工行基本户", ref: "",
			status: model.LineStatusReconciled, amt: 5000000, alloc: 5000000, rem: 0,
			isTransfer: 1, pairID: "bl-5002",
		},
		{
			id: "bl-5002", accID: "acc-cny-icbc", runID: "run-seed-icbc", period: "2026-12", txDate: "2026-12-16",
			txNo: "ICBC202612160102", dir: model.DirectionIn, cur: "CNY",
			cp: "华东运营主体-支付宝商户收款户", cpClean: "华东运营主体-支付宝商户收款户",
			memo: "支付宝提现入账", ref: "",
			status: model.LineStatusReconciled, amt: 5000000, alloc: 5000000, rem: 0,
			isTransfer: 1, pairID: "bl-5001",
		},
		// Suspected duplicate without bank_tx_no (kept distinct, flagged suspected)
		{
			id: "bl-6001", accID: "acc-cny-icbc", runID: "run-seed-icbc", period: "2026-12", txDate: "2026-12-18",
			txNo: "", dir: model.DirectionOut, cur: "CNY",
			cp: "顺丰速运有限公司", cpClean: "顺丰速运有限公司",
			memo: "月结快递费-华东仓", ref: "",
			status: model.LineStatusPending, amt: 150000, rem: 150000,
		},
		{
			id: "bl-6002", accID: "acc-cny-icbc", runID: "run-seed-icbc", period: "2026-12", txDate: "2026-12-18",
			txNo: "", dir: model.DirectionOut, cur: "CNY",
			cp: "顺丰速运有限公司", cpClean: "顺丰速运有限公司",
			memo: "月结快递费-华东仓", ref: "",
			status: model.LineStatusPending, amt: 150000, rem: 150000,
			susDup: 1, susDupOf: "bl-6001",
		},
		// USD line
		{
			id: "bl-7001", accID: "acc-usd-hsbc", runID: "", period: "2026-12", txDate: "2026-12-19",
			txNo: "HSBC202612190005", dir: model.DirectionIn, cur: "USD",
			cp: "NorthStar Trading LLC", cpClean: "NorthStar Trading LLC",
			memo: "TT Remittance INV-US-2026-09", ref: "INV-US-2026-09",
			status: model.LineStatusSuggested, amt: 420000, rem: 420000,
		},
	}

	for _, l := range lines {
		if _, err := tx.Exec(
			`INSERT INTO bank_lines (
				id, account_id, statement_run_id, period_key, tx_date, value_date, bank_tx_no,
				direction, amount_cents, currency, counterparty, counterparty_clean, memo, memo_clean, business_ref,
				status, allocated_cents, adjusted_cents, remaining_cents,
				suspected_duplicate, suspected_dup_of, is_internal_transfer, transfer_pair_line_id,
				carry_over_from_period, version, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
			l.id, l.accID, l.runID, l.period, l.txDate, l.txDate, l.txNo,
			l.dir, l.amt, l.cur, l.cp, l.cpClean, l.memo, l.memo, l.ref,
			l.status, l.alloc, l.adj, l.rem,
			l.susDup, l.susDupOf, l.isTransfer, l.pairID,
			l.carryFrom, now, now,
		); err != nil {
			return err
		}
	}

	// Allocation records for internal transfer pair
	if _, err := tx.Exec(
		`INSERT INTO allocations (id, bank_line_id, open_item_id, transfer_bank_line_id, allocation_type, signed_amount_cents, currency, fx_rate_num, fx_rate_den, fx_diff_cents, parent_allocation_id, is_reversed, period_key, note, created_by, created_by_name, created_at)
		 VALUES ('alloc-seed-tx-1', 'bl-5001', '', 'bl-5002', 'internal_transfer', 5000000, 'CNY', 1, 1, 0, '', 0, '2026-12', '内部账户划转配对（不计入收入）', 0, 'System', ?),
		        ('alloc-seed-tx-2', 'bl-5002', '', 'bl-5001', 'internal_transfer', 5000000, 'CNY', 1, 1, 0, '', 0, '2026-12', '内部账户划转配对（不计入收入）', 0, 'System', ?)`,
		now, now,
	); err != nil {
		return err
	}

	// 7. Periods (2026-11 closed balanced + 2026-12 open)
	if _, err := tx.Exec(
		`INSERT INTO periods (id, account_id, period_key, status, opening_balance_cents, expected_opening_cents, statement_closing_cents, book_closing_cents, bank_in_transit_cents, book_in_transit_cents, variance_cents, variance_note, unmatched_snapshot_json, closed_by, closed_by_name, closed_at, reviewed_by, reviewed_by_name, reviewed_at, version, updated_at)
		 VALUES ('per-icbc-2026-11', 'acc-cny-icbc', '2026-11', 'closed', 50000000, 50000000, 50000000, 50000000, 0, 0, 0, '期初期末连续且余额调节表完全核平', '[]', 0, 'System', ?, 0, 'System', ?, 1, ?),
		        ('per-icbc-2026-12', 'acc-cny-icbc', '2026-12', 'open', 50000000, 50000000, 57660000, 55000000, 2660000, 0, 0, '', '[]', 0, '', '', 0, '', '', 1, ?),
		        ('per-alipay-2026-12', 'acc-cny-alipay', '2026-12', 'open', 8000000, 8000000, 3089700, 3000000, 89700, 0, 0, '', '[]', 0, '', '', 0, '', '', 1, ?),
		        ('per-hsbc-2026-12', 'acc-usd-hsbc', '2026-12', 'open', 2500000, 2500000, 2920000, 2500000, 420000, 0, 0, '', '[]', 0, '', '', 0, '', '', 1, ?)`,
		now, now, now, now, now, now,
	); err != nil {
		return err
	}

	if _, err := tx.Exec(
		`INSERT INTO audit_logs (id, request_id, user_id, user_name, action, entity_type, entity_id, after_json, reason, source, created_at)
		 VALUES ('audit-seed-init', 'seed', 0, 'System', 'seed.init', 'workspace', 'reconcile', '{"accounts":3,"bank_lines":11,"open_items":7}', 'Initial demonstration reconciliation dataset', 'system', ?)`,
		now,
	); err != nil {
		return err
	}

	return tx.Commit()
}
