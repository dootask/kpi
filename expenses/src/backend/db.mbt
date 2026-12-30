///|
/// SQLite WAL persistence layer for DooTask Expenses & Budgets.
pub struct Store {
  conn : @sqlite3.Connection
}

///|
fn exec_sql(
  conn : @sqlite3.Connection,
  sql : String,
) -> Unit raise @plugin_kit.ApiFail {
  let mut remaining : StringView = sql[:]
  while true {
    let next = conn.prepare_next(remaining) catch {
      e => raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
    }
    match next {
      None => break
      Some((stmt, rest)) => {
        try {
          while stmt.step() {
            ()
          }
        } catch {
          e => {
            stmt.finalize() catch { _ => () }
            raise @plugin_kit.Internal("SQL exec failed: \{@debug.to_string(e)}")
          }
        }
        stmt.finalize() catch {
          e =>
            raise @plugin_kit.Internal(
              "SQL finalize failed: \{@debug.to_string(e)}",
            )
        }
        remaining = rest
      }
    }
  }
}

///|
fn prepare_stmt(
  conn : @sqlite3.Connection,
  sql : String,
) -> @sqlite3.Statement raise @plugin_kit.ApiFail {
  conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
  }
}

///|
fn col_str(stmt : @sqlite3.Statement, index : Int32) -> String {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Text(s) => s
    @sqlite3.Integer(i) => i.to_string()
    @sqlite3.Real(d) => d.to_string()
    _ => ""
  }
}

///|
fn col_opt_str(stmt : @sqlite3.Statement, index : Int32) -> String? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Text(s) => if s == "" { None } else { Some(s) }
    @sqlite3.Null => None
    @sqlite3.Integer(i) => Some(i.to_string())
    @sqlite3.Real(d) => Some(d.to_string())
    _ => None
  }
}

///|
fn col_int(stmt : @sqlite3.Statement, index : Int32) -> Int32 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => i.to_int()
    @sqlite3.Real(d) => d.to_int()
    @sqlite3.Text(s) => @string.parse_int(s) catch { _ => 0 }
    _ => 0
  }
}

///|
fn col_int64(stmt : @sqlite3.Statement, index : Int32) -> Int64 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => i
    @sqlite3.Real(d) => d.to_int64()
    @sqlite3.Text(s) => @string.parse_int64(s) catch { _ => 0L }
    _ => 0L
  }
}

///|
fn col_opt_int(stmt : @sqlite3.Statement, index : Int32) -> Int32? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => Some(i.to_int())
    @sqlite3.Real(d) => Some(d.to_int())
    @sqlite3.Text(s) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(@string.parse_int(t) catch { _ => return None }) }
    }
    _ => None
  }
}

///|
fn col_opt_int64(stmt : @sqlite3.Statement, index : Int32) -> Int64? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => Some(i)
    @sqlite3.Real(d) => Some(d.to_int64())
    @sqlite3.Text(s) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(@string.parse_int64(t) catch { _ => return None }) }
    }
    _ => None
  }
}

///|
fn col_double(stmt : @sqlite3.Statement, index : Int32) -> Double {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Real(d) => d
    @sqlite3.Integer(i) => i.to_double()
    @sqlite3.Text(s) => @string.parse_double(s) catch { _ => 0.0 }
    _ => 0.0
  }
}

///|
fn bind_str(stmt : @sqlite3.Statement, index : Int32, val : String) -> Unit {
  stmt.bind(index~, @sqlite3.Text(val)) catch { _ => () }
}

///|
fn bind_opt_str(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : String?,
) -> Unit {
  match val {
    Some(s) if s != "" => stmt.bind(index~, @sqlite3.Text(s)) catch { _ => () }
    _ => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
  }
}

///|
fn bind_int(stmt : @sqlite3.Statement, index : Int32, val : Int32) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val.to_int64())) catch { _ => () }
}

///|
fn bind_int64(stmt : @sqlite3.Statement, index : Int32, val : Int64) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val)) catch { _ => () }
}

///|
fn bind_opt_int(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : Int32?,
) -> Unit {
  match val {
    Some(i) => stmt.bind(index~, @sqlite3.Integer(i.to_int64())) catch { _ => () }
    None => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
  }
}

///|
fn bind_opt_int64(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : Int64?,
) -> Unit {
  match val {
    Some(i) => stmt.bind(index~, @sqlite3.Integer(i)) catch { _ => () }
    None => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
  }
}

///|
fn bind_double(stmt : @sqlite3.Statement, index : Int32, val : Double) -> Unit {
  stmt.bind(index~, @sqlite3.Real(val)) catch { _ => () }
}

///|
fn step_and_finalize(
  stmt : @sqlite3.Statement,
) -> Unit raise @plugin_kit.ApiFail {
  try {
    while stmt.step() {
      ()
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch {
    e => raise @plugin_kit.Internal("SQL finalize failed: \{@debug.to_string(e)}")
  }
}

///|
/// Open SQLite database at `db_path`, configure WAL + PRAGMAs, run idempotent schema & optional seed.
pub fn Store::open(
  db_path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL;\n" +
    "PRAGMA synchronous = NORMAL;\n" +
    "PRAGMA foreign_keys = ON;\n" +
    "PRAGMA busy_timeout = 5000;",
  )
  let store : Store = { conn, }
  store.migrate()
  if !skip_seed {
    store.seed_if_empty()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    "CREATE TABLE IF NOT EXISTS sys_settings (\n" +
    "  key TEXT PRIMARY KEY,\n" +
    "  value TEXT NOT NULL,\n" +
    "  updated_at INTEGER NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS expense_policies (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  category TEXT NOT NULL UNIQUE,\n" +
    "  limit_type TEXT NOT NULL DEFAULT 'per_item',\n" +
    "  max_amount REAL NOT NULL DEFAULT 0,\n" +
    "  enabled INTEGER NOT NULL DEFAULT 1,\n" +
    "  note TEXT NOT NULL DEFAULT '',\n" +
    "  updated_by INTEGER NOT NULL DEFAULT 0,\n" +
    "  updated_at INTEGER NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS budgets (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  name TEXT NOT NULL,\n" +
    "  scope_type TEXT NOT NULL DEFAULT 'project',\n" +
    "  project_id INTEGER,\n" +
    "  project_name TEXT NOT NULL DEFAULT '',\n" +
    "  department_name TEXT NOT NULL DEFAULT '',\n" +
    "  period_type TEXT NOT NULL DEFAULT 'quarterly',\n" +
    "  period_label TEXT NOT NULL DEFAULT '',\n" +
    "  total_amount REAL NOT NULL DEFAULT 0,\n" +
    "  warn_percent INTEGER NOT NULL DEFAULT 80,\n" +
    "  owner_userid INTEGER NOT NULL DEFAULT 0,\n" +
    "  owner_name TEXT NOT NULL DEFAULT '',\n" +
    "  active INTEGER NOT NULL DEFAULT 1,\n" +
    "  created_at INTEGER NOT NULL,\n" +
    "  updated_at INTEGER NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS advance_loans (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  loan_no TEXT NOT NULL UNIQUE,\n" +
    "  title TEXT NOT NULL,\n" +
    "  applicant_id INTEGER NOT NULL,\n" +
    "  applicant_name TEXT NOT NULL,\n" +
    "  department TEXT NOT NULL DEFAULT '',\n" +
    "  budget_id TEXT,\n" +
    "  amount REAL NOT NULL,\n" +
    "  offset_amount REAL NOT NULL DEFAULT 0,\n" +
    "  purpose TEXT NOT NULL DEFAULT '',\n" +
    "  expected_repay_date TEXT NOT NULL DEFAULT '',\n" +
    "  approver_id INTEGER NOT NULL DEFAULT 0,\n" +
    "  approver_name TEXT NOT NULL DEFAULT '',\n" +
    "  bank_account_name TEXT NOT NULL DEFAULT '',\n" +
    "  bank_name TEXT NOT NULL DEFAULT '',\n" +
    "  bank_account_no TEXT NOT NULL DEFAULT '',\n" +
    "  status TEXT NOT NULL DEFAULT 'pending',\n" +
    "  reject_reason TEXT NOT NULL DEFAULT '',\n" +
    "  receipt_no TEXT NOT NULL DEFAULT '',\n" +
    "  disbursed_at INTEGER,\n" +
    "  created_at INTEGER NOT NULL,\n" +
    "  updated_at INTEGER NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS payout_batches (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  batch_no TEXT NOT NULL UNIQUE,\n" +
    "  title TEXT NOT NULL,\n" +
    "  bank_receipt_no TEXT NOT NULL DEFAULT '',\n" +
    "  total_amount REAL NOT NULL DEFAULT 0,\n" +
    "  claim_count INTEGER NOT NULL DEFAULT 0,\n" +
    "  payer_id INTEGER NOT NULL,\n" +
    "  payer_name TEXT NOT NULL,\n" +
    "  note TEXT NOT NULL DEFAULT '',\n" +
    "  paid_at INTEGER NOT NULL,\n" +
    "  created_at INTEGER NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS expense_claims (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  claim_no TEXT NOT NULL UNIQUE,\n" +
    "  title TEXT NOT NULL,\n" +
    "  applicant_id INTEGER NOT NULL,\n" +
    "  applicant_name TEXT NOT NULL,\n" +
    "  department TEXT NOT NULL DEFAULT '',\n" +
    "  budget_id TEXT,\n" +
    "  project_id INTEGER,\n" +
    "  project_name TEXT NOT NULL DEFAULT '',\n" +
    "  currency TEXT NOT NULL DEFAULT 'CNY',\n" +
    "  total_amount REAL NOT NULL DEFAULT 0,\n" +
    "  net_excl_tax REAL NOT NULL DEFAULT 0,\n" +
    "  deductible_tax REAL NOT NULL DEFAULT 0,\n" +
    "  loan_id TEXT,\n" +
    "  loan_offset_amount REAL NOT NULL DEFAULT 0,\n" +
    "  net_payout_amount REAL NOT NULL DEFAULT 0,\n" +
    "  has_over_limit INTEGER NOT NULL DEFAULT 0,\n" +
    "  over_limit_amount REAL NOT NULL DEFAULT 0,\n" +
    "  over_limit_reason TEXT NOT NULL DEFAULT '',\n" +
    "  bank_account_name TEXT NOT NULL DEFAULT '',\n" +
    "  bank_name TEXT NOT NULL DEFAULT '',\n" +
    "  bank_account_no TEXT NOT NULL DEFAULT '',\n" +
    "  status TEXT NOT NULL DEFAULT 'draft',\n" +
    "  approvers_json TEXT NOT NULL DEFAULT '[]',\n" +
    "  current_step INTEGER NOT NULL DEFAULT 0,\n" +
    "  current_approver_id INTEGER NOT NULL DEFAULT 0,\n" +
    "  payout_batch_id TEXT,\n" +
    "  bank_receipt_no TEXT NOT NULL DEFAULT '',\n" +
    "  paid_at INTEGER,\n" +
    "  paid_by INTEGER,\n" +
    "  remark TEXT NOT NULL DEFAULT '',\n" +
    "  submitted_at INTEGER,\n" +
    "  created_at INTEGER NOT NULL,\n" +
    "  updated_at INTEGER NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS expense_items (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  claim_id TEXT NOT NULL,\n" +
    "  sort_order INTEGER NOT NULL DEFAULT 0,\n" +
    "  category TEXT NOT NULL,\n" +
    "  expense_date TEXT NOT NULL,\n" +
    "  description TEXT NOT NULL DEFAULT '',\n" +
    "  amount REAL NOT NULL,\n" +
    "  invoice_type TEXT NOT NULL DEFAULT 'vat_normal',\n" +
    "  tax_rate REAL NOT NULL DEFAULT 0,\n" +
    "  amount_excl_tax REAL NOT NULL DEFAULT 0,\n" +
    "  tax_amount REAL NOT NULL DEFAULT 0,\n" +
    "  deductible_tax REAL NOT NULL DEFAULT 0,\n" +
    "  invoice_no TEXT NOT NULL DEFAULT '',\n" +
    "  is_over_limit INTEGER NOT NULL DEFAULT 0,\n" +
    "  over_limit_delta REAL NOT NULL DEFAULT 0,\n" +
    "  policy_limit REAL NOT NULL DEFAULT 0,\n" +
    "  created_at INTEGER NOT NULL,\n" +
    "  FOREIGN KEY (claim_id) REFERENCES expense_claims(id) ON DELETE CASCADE\n" +
    ");\n" +
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_expense_items_invoice_no_unique\n" +
    "  ON expense_items(invoice_no) WHERE invoice_no != '';\n" +
    "CREATE INDEX IF NOT EXISTS idx_expense_items_claim_id ON expense_items(claim_id);\n" +
    "CREATE INDEX IF NOT EXISTS idx_expense_claims_status ON expense_claims(status);\n" +
    "CREATE INDEX IF NOT EXISTS idx_expense_claims_budget ON expense_claims(budget_id);\n" +
    "CREATE INDEX IF NOT EXISTS idx_expense_claims_approver ON expense_claims(current_approver_id);\n" +
    "CREATE TABLE IF NOT EXISTS claim_approvals (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  claim_id TEXT NOT NULL,\n" +
    "  step_index INTEGER NOT NULL DEFAULT 0,\n" +
    "  actor_id INTEGER NOT NULL,\n" +
    "  actor_name TEXT NOT NULL,\n" +
    "  action TEXT NOT NULL,\n" +
    "  comment TEXT NOT NULL DEFAULT '',\n" +
    "  target_userid INTEGER,\n" +
    "  target_name TEXT NOT NULL DEFAULT '',\n" +
    "  created_at INTEGER NOT NULL,\n" +
    "  FOREIGN KEY (claim_id) REFERENCES expense_claims(id) ON DELETE CASCADE\n" +
    ");\n" +
    "CREATE INDEX IF NOT EXISTS idx_claim_approvals_claim ON claim_approvals(claim_id);\n" +
    "CREATE TABLE IF NOT EXISTS user_bank_accounts (\n" +
    "  userid INTEGER PRIMARY KEY,\n" +
    "  account_name TEXT NOT NULL DEFAULT '',\n" +
    "  bank_name TEXT NOT NULL DEFAULT '',\n" +
    "  account_no TEXT NOT NULL DEFAULT '',\n" +
    "  updated_at INTEGER NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS uploaded_files (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  claim_id TEXT NOT NULL DEFAULT '',\n" +
    "  filename TEXT NOT NULL,\n" +
    "  stored_name TEXT NOT NULL,\n" +
    "  mime TEXT NOT NULL,\n" +
    "  size INTEGER NOT NULL,\n" +
    "  is_image INTEGER NOT NULL DEFAULT 0,\n" +
    "  uploaded_by INTEGER NOT NULL,\n" +
    "  created_at INTEGER NOT NULL\n" +
    ");\n" +
    "CREATE INDEX IF NOT EXISTS idx_uploaded_files_claim ON uploaded_files(claim_id);",
  )
}

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM sys_settings WHERE key = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, key)
  let mut res : String? = None
  try {
    if stmt.step() {
      res = Some(col_str(stmt, 0))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO sys_settings (key, value, updated_at) VALUES (?1, ?2, ?3) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  bind_int64(stmt, 3, @plugin_kit.now_ms())
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let token = self.get_setting("bot_token").unwrap_or("")
  let name = self.get_setting("bot_name").unwrap_or(DEFAULT_BOT_NAME)
  let userid : Int32? = match self.get_setting("bot_userid") {
    Some(s) if s != "" => {
      let id = @string.parse_int(s) catch { _ => 0 }
      if id > 0 { Some(id) } else { None }
    }
    _ => None
  }
  { userid, token, name }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_setting("bot_token", cfg.token)
  self.set_setting("bot_name", cfg.name)
  match cfg.userid {
    Some(id) => self.set_setting("bot_userid", id.to_string())
    None => ()
  }
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let ids = self.get_known_admin_ids()
  if ids.contains(userid) {
    return
  }
  ids.push(userid)
  let raw = Json::array(ids.map(fn(id) { Json::number(id.to_double()) })).stringify()
  self.set_setting("known_admin_ids", raw)
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let out : Array[Int32] = []
  match self.get_setting("known_admin_ids") {
    Some(raw) if raw != "" => {
      let parsed = @json.parse(raw) catch { _ => return out }
      match parsed {
        Array(arr) =>
          for v in arr {
            match v {
              Number(n, ..) => {
                let id = n.to_int()
                if id > 0 && !out.contains(id) {
                  out.push(id)
                }
              }
              _ => ()
            }
          }
        _ => ()
      }
    }
    _ => ()
  }
  out
}

///|
/// Idempotent first-startup demo data: 4 policies, 3 budgets, 1 advance loan, 1 payout batch, 5 claims.
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.get_setting("seeded").unwrap_or("") == "1" {
    return
  }
  let cnt_stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM expense_claims")
  let mut existing = 0
  if (cnt_stmt.step() catch { _ => false }) {
    existing = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }
  if existing > 0 {
    self.set_setting("seeded", "1")
    return
  }

  let now = @plugin_kit.now_ms()
  let today = today_iso_date(now_ms=now)
  let year = if today.length() >= 4 { today[:4].to_owned() } else { "2026" }
  let month = if today.length() >= 7 { today[:7].to_owned() } else { "2026-12" }
  let d1 = "\{month}-05"
  let d2 = "\{month}-08"
  let d3 = "\{month}-11"
  let d4 = "\{month}-14"
  let d5 = "\{month}-18"

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // 1. 4 Expense Standard Policies
    let policies_seed : Array[(String, String, String, Double, String)] = [
      ("pol-hotel", "hotel", "daily", 500.0, "一线/新一线城市出差住宿每日上限 500 元"),
      ("pol-meal", "meal", "daily", 100.0, "日常工作餐及出差餐补每日上限 100 元"),
      ("pol-travel", "travel", "per_item", 1500.0, "高铁二等座/经济舱单程票据红线 1500 元"),
      ("pol-office", "office", "per_item", 800.0, "单次办公文具及耗材采购上限 800 元"),
    ]
    for p in policies_seed {
      let s = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO expense_policies (id, category, limit_type, max_amount, enabled, note, updated_by, updated_at) " +
        "VALUES (?1, ?2, ?3, ?4, 1, ?5, 1, ?6)",
      )
      bind_str(s, 1, p.0)
      bind_str(s, 2, p.1)
      bind_str(s, 3, p.2)
      bind_double(s, 4, p.3)
      bind_str(s, 5, p.4)
      bind_int64(s, 6, now)
      step_and_finalize(s)
    }

    // 2. 3 Budget Pools
    let budgets_seed : Array[(String, String, String, Int32?, String, String, String, String, Double, Int32, Int32, String)] = [
      ("bud-seed-proj", "华东大区研发交付项目", "project", Some(101), "华东大区交付中心", "研发中心", "quarterly", "\{year}-Q4", 18000.0, 80, 1, "项目负责人"),
      ("bud-seed-dept", "市场推广与客户成功部", "department", None, "", "市场与客户成功部", "quarterly", "\{year}-Q4", 12000.0, 80, 1, "市场总监"),
      ("bud-seed-cloud", "年度云资源与 AI 算力池", "custom", None, "", "技术基础设施组", "yearly", year, 30000.0, 85, 1, "运维负责人"),
    ]
    for b in budgets_seed {
      let s = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO budgets (id, name, scope_type, project_id, project_name, department_name, period_type, period_label, total_amount, warn_percent, owner_userid, owner_name, active, created_at, updated_at) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1, ?13, ?13)",
      )
      bind_str(s, 1, b.0)
      bind_str(s, 2, b.1)
      bind_str(s, 3, b.2)
      bind_opt_int(s, 4, b.3)
      bind_str(s, 5, b.4)
      bind_str(s, 6, b.5)
      bind_str(s, 7, b.6)
      bind_str(s, 8, b.7)
      bind_double(s, 9, b.8)
      bind_int(s, 10, b.9)
      bind_int(s, 11, b.10)
      bind_str(s, 12, b.11)
      bind_int64(s, 13, now - 864_000_000L)
      step_and_finalize(s)
    }

    // 3. 1 Disbursed Advance Loan (¥3,000 total, ¥1,800 offset by BX-005 -> ¥1,200 remaining)
    let loan_stmt = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO advance_loans (id, loan_no, title, applicant_id, applicant_name, department, budget_id, amount, offset_amount, purpose, expected_repay_date, approver_id, approver_name, bank_account_name, bank_name, bank_account_no, status, reject_reason, receipt_no, disbursed_at, created_at, updated_at) " +
      "VALUES (?1, ?2, ?3, 1, '陈明', '研发中心', 'bud-seed-proj', 3000.0, 1800.0, '深圳大客户现场部署差旅及设备押金备用金', ?4, 1, '财务审批', '陈明', '招商银行上海张江支行', '6225882100458842', 'disbursed', '', 'CMB20261201003219', ?5, ?6, ?5)",
    )
    bind_str(loan_stmt, 1, "loan-seed-1")
    bind_str(loan_stmt, 2, "JK-\{year}-001")
    bind_str(loan_stmt, 3, "深圳客户现场实施差旅备用金")
    bind_str(loan_stmt, 4, "\{year}-12-31")
    bind_int64(loan_stmt, 5, now - 518_400_000L)
    bind_int64(loan_stmt, 6, now - 604_800_000L)
    step_and_finalize(loan_stmt)

    // 4. 1 Paid Batch for Claim #4
    let batch_stmt = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO payout_batches (id, batch_no, title, bank_receipt_no, total_amount, claim_count, payer_id, payer_name, note, paid_at, created_at) " +
      "VALUES (?1, ?2, ?3, 'CMB20261210008912', 4280.0, 1, 1, '财务出纳', '12月第一批集中代发报销打款', ?4, ?4)",
    )
    bind_str(batch_stmt, 1, "batch-seed-1")
    bind_str(batch_stmt, 2, "FK-\{year}-001")
    bind_str(batch_stmt, 3, "\{month} 第一批报销代发")
    bind_int64(batch_stmt, 4, now - 345_600_000L)
    step_and_finalize(batch_stmt)

    // 5. 5 Realistic Claims covering all statuses
    let approvers_2 = "[{\"userid\":1,\"nickname\":\"部门负责人\",\"avatar\":\"\"},{\"userid\":1,\"nickname\":\"财务复核\",\"avatar\":\"\"}]"
    let approvers_1 = "[{\"userid\":1,\"nickname\":\"财务审批\",\"avatar\":\"\"}]"

    // Claim 1: Pending + Over-limit (Hotel ¥680 > ¥500, Meal ¥135 > ¥100, Rail ¥553)
    // Total = 1368.00, excl_tax = 641.51 + 507.34 + 135.00 = 1283.85, deductible_tax = 38.49 + 45.66 = 84.15
    let c1 = prepare_stmt(
      self.conn,
      "INSERT INTO expense_claims (id, claim_no, title, applicant_id, applicant_name, department, budget_id, project_id, project_name, currency, total_amount, net_excl_tax, deductible_tax, loan_id, loan_offset_amount, net_payout_amount, has_over_limit, over_limit_amount, over_limit_reason, bank_account_name, bank_name, bank_account_no, status, approvers_json, current_step, current_approver_id, payout_batch_id, bank_receipt_no, paid_at, paid_by, remark, submitted_at, created_at, updated_at) " +
      "VALUES ('claim-seed-1', ?1, '上海客户现场交付差旅费报销', 1, '陈明', '研发中心', 'bud-seed-proj', 101, '华东大区交付中心', 'CNY', 1368.0, 1283.85, 84.15, NULL, 0.0, 1368.0, 1, 215.0, '进博会期间展馆周边协议酒店满房，临时入住全季酒店；客户加班联调共进晚餐小幅超标', '陈明', '招商银行上海张江支行', '6225882100458842', 'pending', ?2, 0, 1, NULL, '', NULL, NULL, '附电子专票与行程单', ?3, ?3, ?3)",
    )
    bind_str(c1, 1, "BX-\{year}-001")
    bind_str(c1, 2, approvers_2)
    bind_int64(c1, 3, now - 86_400_000L)
    step_and_finalize(c1)

    let c1_items : Array[(String, Int32, String, String, String, Double, String, Double, Double, Double, Double, String, Int32, Double, Double)] = [
      ("item-seed-1a", 0, "hotel", d4, "上海虹桥商务区全季酒店住宿 1 晚", 680.0, "vat_special", 6.0, 641.51, 38.49, 38.49, "26312000000188420101", 1, 180.0, 500.0),
      ("item-seed-1b", 1, "travel", d4, "京沪高铁二等座往返车票", 553.0, "vat_special", 9.0, 507.34, 45.66, 45.66, "26312000000188420102", 0, 0.0, 1500.0),
      ("item-seed-1c", 2, "meal", d4, "客户现场联调加班工作餐", 135.0, "vat_normal", 0.0, 135.0, 0.0, 0.0, "26312000000188420103", 1, 35.0, 100.0),
    ]
    for it in c1_items {
      let s = prepare_stmt(
        self.conn,
        "INSERT INTO expense_items (id, claim_id, sort_order, category, expense_date, description, amount, invoice_type, tax_rate, amount_excl_tax, tax_amount, deductible_tax, invoice_no, is_over_limit, over_limit_delta, policy_limit, created_at) " +
        "VALUES (?1, 'claim-seed-1', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
      )
      bind_str(s, 1, it.0)
      bind_int(s, 2, it.1)
      bind_str(s, 3, it.2)
      bind_str(s, 4, it.3)
      bind_str(s, 5, it.4)
      bind_double(s, 6, it.5)
      bind_str(s, 7, it.6)
      bind_double(s, 8, it.7)
      bind_double(s, 9, it.8)
      bind_double(s, 10, it.9)
      bind_double(s, 11, it.10)
      bind_str(s, 12, it.11)
      bind_int(s, 13, it.12)
      bind_double(s, 14, it.13)
      bind_double(s, 15, it.14)
      bind_int64(s, 16, now - 86_400_000L)
      step_and_finalize(s)
    }

    // Claim 2: Approved awaiting payout (Cloud servers + domain, ¥8,600, 6% VAT special)
    let c2 = prepare_stmt(
      self.conn,
      "INSERT INTO expense_claims (id, claim_no, title, applicant_id, applicant_name, department, budget_id, project_id, project_name, currency, total_amount, net_excl_tax, deductible_tax, loan_id, loan_offset_amount, net_payout_amount, has_over_limit, over_limit_amount, over_limit_reason, bank_account_name, bank_name, bank_account_no, status, approvers_json, current_step, current_approver_id, payout_batch_id, bank_receipt_no, paid_at, paid_by, remark, submitted_at, created_at, updated_at) " +
      "VALUES ('claim-seed-2', ?1, 'Q4 研发团队云服务器与 GPU 算力续费', 1, '林悦', '技术基础设施组', 'bud-seed-cloud', NULL, '', 'CNY', 8600.0, 8113.21, 486.79, NULL, 0.0, 8600.0, 0, 0.0, '', '林悦', '中国工商银行北京中关村支行', '6222020200019283741', 'approved', ?2, 1, 0, NULL, '', NULL, NULL, '已通过技术总监审批，待财务打款', ?3, ?3, ?4)",
    )
    bind_str(c2, 1, "BX-\{year}-002")
    bind_str(c2, 2, approvers_1)
    bind_int64(c2, 3, now - 259_200_000L)
    bind_int64(c2, 4, now - 172_800_000L)
    step_and_finalize(c2)

    let c2i = prepare_stmt(
      self.conn,
      "INSERT INTO expense_items (id, claim_id, sort_order, category, expense_date, description, amount, invoice_type, tax_rate, amount_excl_tax, tax_amount, deductible_tax, invoice_no, is_over_limit, over_limit_delta, policy_limit, created_at) " +
      "VALUES ('item-seed-2a', 'claim-seed-2', 0, 'software', ?1, '阿里云 ECS 集群与对象存储季度续费', 8600.0, 'vat_special', 6.0, 8113.21, 486.79, 486.79, '26312000000188420201', 0, 0.0, 0.0, ?2)",
    )
    bind_str(c2i, 1, d2)
    bind_int64(c2i, 2, now - 259_200_000L)
    step_and_finalize(c2i)

    // Claim 3: Approved awaiting payout (Marketing summit materials, ¥2,460)
    let c3 = prepare_stmt(
      self.conn,
      "INSERT INTO expense_claims (id, claim_no, title, applicant_id, applicant_name, department, budget_id, project_id, project_name, currency, total_amount, net_excl_tax, deductible_tax, loan_id, loan_offset_amount, net_payout_amount, has_over_limit, over_limit_amount, over_limit_reason, bank_account_name, bank_name, bank_account_no, status, approvers_json, current_step, current_approver_id, payout_batch_id, bank_receipt_no, paid_at, paid_by, remark, submitted_at, created_at, updated_at) " +
      "VALUES ('claim-seed-3', ?1, '深圳行业峰会展台物料与宣传册制作', 1, '周凯', '市场与客户成功部', 'bud-seed-dept', NULL, '', 'CNY', 2460.0, 2320.75, 139.25, NULL, 0.0, 2460.0, 0, 0.0, '', '周凯', '中国建设银行深圳高新园支行', '6217003320004912883', 'approved', ?2, 1, 0, NULL, '', NULL, NULL, '可与本批次报销合并代发', ?3, ?3, ?4)",
    )
    bind_str(c3, 1, "BX-\{year}-003")
    bind_str(c3, 2, approvers_1)
    bind_int64(c3, 3, now - 216_000_000L)
    bind_int64(c3, 4, now - 129_600_000L)
    step_and_finalize(c3)

    let c3i = prepare_stmt(
      self.conn,
      "INSERT INTO expense_items (id, claim_id, sort_order, category, expense_date, description, amount, invoice_type, tax_rate, amount_excl_tax, tax_amount, deductible_tax, invoice_no, is_over_limit, over_limit_delta, policy_limit, created_at) " +
      "VALUES ('item-seed-3a', 'claim-seed-3', 0, 'procurement', ?1, '峰会易拉宝、手提袋及产品手册印制', 2460.0, 'vat_special', 6.0, 2320.75, 139.25, 139.25, '26312000000188420301', 0, 0.0, 0.0, ?2)",
    )
    bind_str(c3i, 1, d3)
    bind_int64(c3i, 2, now - 216_000_000L)
    step_and_finalize(c3i)

    // Claim 4: Paid (Office supplies & equipment, ¥4,280, linked to batch-seed-1)
    let c4 = prepare_stmt(
      self.conn,
      "INSERT INTO expense_claims (id, claim_no, title, applicant_id, applicant_name, department, budget_id, project_id, project_name, currency, total_amount, net_excl_tax, deductible_tax, loan_id, loan_offset_amount, net_payout_amount, has_over_limit, over_limit_amount, over_limit_reason, bank_account_name, bank_name, bank_account_no, status, approvers_json, current_step, current_approver_id, payout_batch_id, bank_receipt_no, paid_at, paid_by, remark, submitted_at, created_at, updated_at) " +
      "VALUES ('claim-seed-4', ?1, '研发中心人体工学外设与测试机采购', 1, '陈明', '研发中心', 'bud-seed-proj', 101, '华东大区交付中心', 'CNY', 4280.0, 3787.61, 492.39, NULL, 0.0, 4280.0, 0, 0.0, '', '陈明', '招商银行上海张江支行', '6225882100458842', 'paid', ?2, 1, 0, 'batch-seed-1', 'CMB20261210008912', ?4, 1, '13% 增值税专用发票已认证', ?3, ?3, ?4)",
    )
    bind_str(c4, 1, "BX-\{year}-004")
    bind_str(c4, 2, approvers_1)
    bind_int64(c4, 3, now - 432_000_000L)
    bind_int64(c4, 4, now - 345_600_000L)
    step_and_finalize(c4)

    let c4i = prepare_stmt(
      self.conn,
      "INSERT INTO expense_items (id, claim_id, sort_order, category, expense_date, description, amount, invoice_type, tax_rate, amount_excl_tax, tax_amount, deductible_tax, invoice_no, is_over_limit, over_limit_delta, policy_limit, created_at) " +
      "VALUES ('item-seed-4a', 'claim-seed-4', 0, 'procurement', ?1, 'iOS/Android 真机测试终端与机械键盘套装', 4280.0, 'vat_special', 13.0, 3787.61, 492.39, 492.39, '26312000000188420401', 0, 0.0, 0.0, ?2)",
    )
    bind_str(c4i, 1, d1)
    bind_int64(c4i, 2, now - 432_000_000L)
    step_and_finalize(c4i)

    // Claim 5: Loan Offset (¥2,350 total, offset ¥1,800 from JK-001 -> net payout ¥550)
    let c5 = prepare_stmt(
      self.conn,
      "INSERT INTO expense_claims (id, claim_no, title, applicant_id, applicant_name, department, budget_id, project_id, project_name, currency, total_amount, net_excl_tax, deductible_tax, loan_id, loan_offset_amount, net_payout_amount, has_over_limit, over_limit_amount, over_limit_reason, bank_account_name, bank_name, bank_account_no, status, approvers_json, current_step, current_approver_id, payout_batch_id, bank_receipt_no, paid_at, paid_by, remark, submitted_at, created_at, updated_at) " +
      "VALUES ('claim-seed-5', ?1, '深圳实施差旅报销（冲抵备用金）', 1, '陈明', '研发中心', 'bud-seed-proj', 101, '华东大区交付中心', 'CNY', 2350.0, 2178.99, 171.01, 'loan-seed-1', 1800.0, 550.0, 0, 0.0, '', '陈明', '招商银行上海张江支行', '6225882100458842', 'pending', ?2, 0, 1, NULL, '', NULL, NULL, '关联预支借款单冲抵 1800 元，公司补付差额 550 元', ?3, ?3, ?3)",
    )
    bind_str(c5, 1, "BX-\{year}-005")
    bind_str(c5, 2, approvers_1)
    bind_int64(c5, 3, now - 43_200_000L)
    step_and_finalize(c5)

    let c5_items : Array[(String, Int32, String, String, String, Double, String, Double, Double, Double, Double, String, Double)] = [
      ("item-seed-5a", 0, "travel", d5, "上海-深圳往返经济舱机票", 1420.0, "vat_special", 9.0, 1302.75, 117.25, 117.25, "26312000000188420501", 1500.0),
      ("item-seed-5b", 1, "hotel", d5, "深圳南山科技园协议酒店住宿 2 晚（465元/晚）", 930.0, "vat_special", 6.0, 876.24, 53.76, 53.76, "26312000000188420502", 500.0),
    ]
    for it in c5_items {
      let s = prepare_stmt(
        self.conn,
        "INSERT INTO expense_items (id, claim_id, sort_order, category, expense_date, description, amount, invoice_type, tax_rate, amount_excl_tax, tax_amount, deductible_tax, invoice_no, is_over_limit, over_limit_delta, policy_limit, created_at) " +
        "VALUES (?1, 'claim-seed-5', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, 0.0, ?13, ?14)",
      )
      bind_str(s, 1, it.0)
      bind_int(s, 2, it.1)
      bind_str(s, 3, it.2)
      bind_str(s, 4, it.3)
      bind_str(s, 5, it.4)
      bind_double(s, 6, it.5)
      bind_str(s, 7, it.6)
      bind_double(s, 8, it.7)
      bind_double(s, 9, it.8)
      bind_double(s, 10, it.9)
      bind_double(s, 11, it.10)
      bind_str(s, 12, it.11)
      bind_double(s, 13, it.12)
      bind_int64(s, 14, now - 43_200_000L)
      step_and_finalize(s)
    }

    // Approval Timeline records for seeded claims
    let approvals_seed : Array[(String, String, Int32, Int32, String, String, String, Int64)] = [
      ("ap-seed-1", "claim-seed-1", 0, 1, "陈明", "submit", "提交上海出差报销单（附超标说明）", now - 86_400_000L),
      ("ap-seed-2a", "claim-seed-2", 0, 1, "林悦", "submit", "提交 Q4 云资源续费报销", now - 259_200_000L),
      ("ap-seed-2b", "claim-seed-2", 0, 1, "财务审批", "approve", "专票信息无误，预算充足，同意报销", now - 172_800_000L),
      ("ap-seed-3a", "claim-seed-3", 0, 1, "周凯", "submit", "提交深圳峰会物料报销", now - 216_000_000L),
      ("ap-seed-3b", "claim-seed-3", 0, 1, "财务审批", "approve", "审核通过，请财务安排打款", now - 129_600_000L),
      ("ap-seed-4a", "claim-seed-4", 0, 1, "陈明", "submit", "提交测试机与外设采购报销", now - 432_000_000L),
      ("ap-seed-4b", "claim-seed-4", 0, 1, "财务审批", "approve", "验收单齐全，批准报销", now - 388_800_000L),
      ("ap-seed-4c", "claim-seed-4", 1, 1, "财务出纳", "pay", "批次 FK-\{year}-001 已打款，银行回单号 CMB20261210008912", now - 345_600_000L),
      ("ap-seed-5a", "claim-seed-5", 0, 1, "陈明", "submit", "提交深圳实施差旅报销并冲抵借款 JK-\{year}-001", now - 43_200_000L),
    ]
    for a in approvals_seed {
      let s = prepare_stmt(
        self.conn,
        "INSERT INTO claim_approvals (id, claim_id, step_index, actor_id, actor_name, action, comment, target_userid, target_name, created_at) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, '', ?8)",
      )
      bind_str(s, 1, a.0)
      bind_str(s, 2, a.1)
      bind_int(s, 3, a.2)
      bind_int(s, 4, a.3)
      bind_str(s, 5, a.4)
      bind_str(s, 6, a.5)
      bind_str(s, 7, a.6)
      bind_int64(s, 8, a.7)
      step_and_finalize(s)
    }

    // Seed saved bank account for userid=1
    let bank_s = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO user_bank_accounts (userid, account_name, bank_name, account_no, updated_at) " +
      "VALUES (1, '陈明', '招商银行上海张江支行', '6225882100458842', ?1)",
    )
    bind_int64(bank_s, 1, now)
    step_and_finalize(bank_s)

    exec_sql(self.conn, "COMMIT")
    self.set_setting("seeded", "1")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
fn Store::next_seq_no(
  self : Store,
  table : String,
  col : String,
  prefix : String,
) -> String raise @plugin_kit.ApiFail {
  let today = today_iso_date()
  let year = if today.length() >= 4 { today[:4].to_owned() } else { "2026" }
  let pat = "\{prefix}-\{year}-%"
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{col} FROM \{table} WHERE \{col} LIKE ?1 ORDER BY \{col} DESC LIMIT 1",
  )
  bind_str(stmt, 1, pat)
  let mut max_num = 0
  if (stmt.step() catch { _ => false }) {
    let last = col_str(stmt, 0)
    let pref = "\{prefix}-\{year}-"
    if last.has_prefix(pref) {
      let tail = last[pref.length():].to_owned()
      max_num = @string.parse_int(tail) catch { _ => 0 }
    }
  }
  stmt.finalize() catch { _ => () }
  let next_n = max_num + 1
  let padded = if next_n < 10 {
    "00\{next_n}"
  } else if next_n < 100 {
    "0\{next_n}"
  } else {
    next_n.to_string()
  }
  "\{prefix}-\{year}-\{padded}"
}

// ============================================================
// Bank Account Memory
// ============================================================

///|
pub fn Store::get_bank_account(
  self : Store,
  userid : Int32,
) -> BankAccount? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid, account_name, bank_name, account_no, updated_at FROM user_bank_accounts WHERE userid = ?1 LIMIT 1",
  )
  bind_int(stmt, 1, userid)
  let mut out : BankAccount? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      userid: col_int(stmt, 0),
      account_name: col_str(stmt, 1),
      bank_name: col_str(stmt, 2),
      account_no: col_str(stmt, 3),
      updated_at: col_int64(stmt, 4),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::upsert_bank_account(
  self : Store,
  userid : Int32,
  account_name : String,
  bank_name : String,
  account_no : String,
) -> BankAccount raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let an = account_name.trim().to_owned()
  let bn = bank_name.trim().to_owned()
  let no = account_no.trim().to_owned()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO user_bank_accounts (userid, account_name, bank_name, account_no, updated_at) VALUES (?1, ?2, ?3, ?4, ?5) " +
    "ON CONFLICT(userid) DO UPDATE SET account_name = excluded.account_name, bank_name = excluded.bank_name, account_no = excluded.account_no, updated_at = excluded.updated_at",
  )
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, an)
  bind_str(stmt, 3, bn)
  bind_str(stmt, 4, no)
  bind_int64(stmt, 5, now)
  step_and_finalize(stmt)
  { userid, account_name: an, bank_name: bn, account_no: no, updated_at: now }
}

// ============================================================
// Expense Policies (Fee Standards / Soft Limits)
// ============================================================

///|
pub fn Store::list_policies(
  self : Store,
) -> Array[ExpensePolicy] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, category, limit_type, max_amount, enabled, note, updated_by, updated_at FROM expense_policies ORDER BY category ASC",
  )
  let out : Array[ExpensePolicy] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        category: col_str(stmt, 1),
        limit_type: col_str(stmt, 2),
        max_amount: col_double(stmt, 3),
        enabled: col_int(stmt, 4) != 0,
        note: col_str(stmt, 5),
        updated_by: col_int(stmt, 6),
        updated_at: col_int64(stmt, 7),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_policies failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::upsert_policy(
  self : Store,
  category : String,
  limit_type : String,
  max_amount : Double,
  enabled : Bool,
  note : String,
  actor_id : Int32,
) -> ExpensePolicy raise @plugin_kit.ApiFail {
  let cat = normalize_category(category)
  let lt = if limit_type == "daily" { "daily" } else { "per_item" }
  if max_amount <= 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "标准限额必须大于 0")
  }
  let now = @plugin_kit.now_ms()
  let id = "pol-\{cat}"
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO expense_policies (id, category, limit_type, max_amount, enabled, note, updated_by, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) " +
    "ON CONFLICT(category) DO UPDATE SET limit_type = excluded.limit_type, max_amount = excluded.max_amount, enabled = excluded.enabled, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, cat)
  bind_str(stmt, 3, lt)
  bind_double(stmt, 4, round_money(max_amount))
  bind_int(stmt, 5, if enabled { 1 } else { 0 })
  bind_str(stmt, 6, note.trim().to_owned())
  bind_int(stmt, 7, actor_id)
  bind_int64(stmt, 8, now)
  step_and_finalize(stmt)
  {
    id,
    category: cat,
    limit_type: lt,
    max_amount: round_money(max_amount),
    enabled,
    note: note.trim().to_owned(),
    updated_by: actor_id,
    updated_at: now,
  }
}

// ============================================================
// Budgets (Department / Project / Custom Budget Pools)
// ============================================================

///|
fn Store::compute_budget_usage(
  self : Store,
  budget_id : String,
) -> (Double, Double) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, COALESCE(SUM(total_amount), 0) FROM expense_claims WHERE budget_id = ?1 AND status IN ('pending', 'approved', 'paid') GROUP BY status",
  )
  bind_str(stmt, 1, budget_id)
  let mut frozen = 0.0
  let mut spent = 0.0
  try {
    while stmt.step() {
      let st = col_str(stmt, 0)
      let amt = col_double(stmt, 1)
      if st == "paid" {
        spent = round_money(spent + amt)
      } else {
        frozen = round_money(frozen + amt)
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("compute_budget_usage failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  (frozen, spent)
}

///|
fn Store::hydrate_budget(
  self : Store,
  stmt : @sqlite3.Statement,
) -> BudgetPool raise @plugin_kit.ApiFail {
  let id = col_str(stmt, 0)
  let total_amount = round_money(col_double(stmt, 8))
  let warn_percent = col_int(stmt, 9)
  let (frozen_amount, spent_amount) = self.compute_budget_usage(id)
  let used = round_money(frozen_amount + spent_amount)
  let available_amount = round_money(total_amount - used)
  let usage_percent = if total_amount > 0.0 {
    ((used / total_amount) * 100.0).round().to_int()
  } else {
    0
  }
  {
    id,
    name: col_str(stmt, 1),
    scope_type: col_str(stmt, 2),
    project_id: col_opt_int(stmt, 3),
    project_name: col_str(stmt, 4),
    department_name: col_str(stmt, 5),
    period_type: col_str(stmt, 6),
    period_label: col_str(stmt, 7),
    total_amount,
    warn_percent,
    owner_userid: col_int(stmt, 10),
    owner_name: col_str(stmt, 11),
    active: col_int(stmt, 12) != 0,
    frozen_amount,
    spent_amount,
    available_amount,
    usage_percent,
    is_warning: usage_percent >= warn_percent && available_amount >= 0.0,
    is_exceeded: available_amount < 0.0,
    created_at: col_int64(stmt, 13),
    updated_at: col_int64(stmt, 14),
  }
}

///|
pub fn Store::list_budgets(
  self : Store,
  only_active~ : Bool = false,
) -> Array[BudgetPool] raise @plugin_kit.ApiFail {
  let sql = if only_active {
    "SELECT id, name, scope_type, project_id, project_name, department_name, period_type, period_label, total_amount, warn_percent, owner_userid, owner_name, active, created_at, updated_at FROM budgets WHERE active = 1 ORDER BY updated_at DESC"
  } else {
    "SELECT id, name, scope_type, project_id, project_name, department_name, period_type, period_label, total_amount, warn_percent, owner_userid, owner_name, active, created_at, updated_at FROM budgets ORDER BY active DESC, updated_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  let raw_rows : Array[BudgetPool] = []
  try {
    while stmt.step() {
      raw_rows.push(self.hydrate_budget(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_budgets failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  raw_rows
}

///|
pub fn Store::get_budget(
  self : Store,
  id : String,
) -> BudgetPool? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, scope_type, project_id, project_name, department_name, period_type, period_label, total_amount, warn_percent, owner_userid, owner_name, active, created_at, updated_at FROM budgets WHERE id = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, id)
  let mut res : BudgetPool? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(self.hydrate_budget(stmt))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::create_budget(
  self : Store,
  id : String,
  name : String,
  scope_type : String,
  project_id : Int32?,
  project_name : String,
  department_name : String,
  period_type : String,
  period_label : String,
  total_amount : Double,
  warn_percent : Int32,
  owner_userid : Int32,
  owner_name : String,
) -> BudgetPool raise @plugin_kit.ApiFail {
  let clean_name = name.trim().to_owned()
  if clean_name == "" {
    raise @plugin_kit.BadRequest("INVALID_BUDGET", "预算池名称不能为空")
  }
  if total_amount <= 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "预算总额必须大于 0")
  }
  let st = match scope_type {
    "project" | "department" | "custom" => scope_type
    _ => "custom"
  }
  let pt = match period_type {
    "monthly" | "quarterly" | "yearly" => period_type
    _ => "quarterly"
  }
  let wp = if warn_percent < 10 { 10 } else if warn_percent > 100 { 100 } else { warn_percent }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO budgets (id, name, scope_type, project_id, project_name, department_name, period_type, period_label, total_amount, warn_percent, owner_userid, owner_name, active, created_at, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1, ?13, ?13)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, clean_name)
  bind_str(stmt, 3, st)
  bind_opt_int(stmt, 4, project_id)
  bind_str(stmt, 5, project_name.trim().to_owned())
  bind_str(stmt, 6, department_name.trim().to_owned())
  bind_str(stmt, 7, pt)
  bind_str(stmt, 8, period_label.trim().to_owned())
  bind_double(stmt, 9, round_money(total_amount))
  bind_int(stmt, 10, wp)
  bind_int(stmt, 11, owner_userid)
  bind_str(stmt, 12, owner_name.trim().to_owned())
  bind_int64(stmt, 13, now)
  step_and_finalize(stmt)
  match self.get_budget(id) {
    Some(b) => b
    None => raise @plugin_kit.Internal("Budget created but not found")
  }
}

///|
pub fn Store::update_budget(
  self : Store,
  id : String,
  name : String,
  scope_type : String,
  project_id : Int32?,
  project_name : String,
  department_name : String,
  period_type : String,
  period_label : String,
  total_amount : Double,
  warn_percent : Int32,
  active : Bool,
) -> BudgetPool raise @plugin_kit.ApiFail {
  match self.get_budget(id) {
    None => raise @plugin_kit.NotFound("预算池不存在")
    Some(_) => ()
  }
  let clean_name = name.trim().to_owned()
  if clean_name == "" {
    raise @plugin_kit.BadRequest("INVALID_BUDGET", "预算池名称不能为空")
  }
  if total_amount <= 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "预算总额必须大于 0")
  }
  let st = match scope_type {
    "project" | "department" | "custom" => scope_type
    _ => "custom"
  }
  let pt = match period_type {
    "monthly" | "quarterly" | "yearly" => period_type
    _ => "quarterly"
  }
  let wp = if warn_percent < 10 { 10 } else if warn_percent > 100 { 100 } else { warn_percent }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE budgets SET name = ?1, scope_type = ?2, project_id = ?3, project_name = ?4, department_name = ?5, period_type = ?6, period_label = ?7, total_amount = ?8, warn_percent = ?9, active = ?10, updated_at = ?11 WHERE id = ?12",
  )
  bind_str(stmt, 1, clean_name)
  bind_str(stmt, 2, st)
  bind_opt_int(stmt, 3, project_id)
  bind_str(stmt, 4, project_name.trim().to_owned())
  bind_str(stmt, 5, department_name.trim().to_owned())
  bind_str(stmt, 6, pt)
  bind_str(stmt, 7, period_label.trim().to_owned())
  bind_double(stmt, 8, round_money(total_amount))
  bind_int(stmt, 9, wp)
  bind_int(stmt, 10, if active { 1 } else { 0 })
  bind_int64(stmt, 11, @plugin_kit.now_ms())
  bind_str(stmt, 12, id)
  step_and_finalize(stmt)
  match self.get_budget(id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("预算池不存在")
  }
}

///|
pub fn Store::delete_budget(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let chk = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM expense_claims WHERE budget_id = ?1",
  )
  bind_str(chk, 1, id)
  let mut cnt = 0
  if (chk.step() catch { _ => false }) {
    cnt = col_int(chk, 0)
  }
  chk.finalize() catch { _ => () }
  if cnt > 0 {
    raise @plugin_kit.Conflict(
      "BUDGET_IN_USE",
      "该预算池已关联 \{cnt} 张报销单，请改为停用而非删除",
    )
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM budgets WHERE id = ?1")
  bind_str(stmt, 1, id)
  step_and_finalize(stmt)
}

// ============================================================
// Advance Loans (预支借款单)
// ============================================================

///|
fn Store::recalc_loan_offset(
  self : Store,
  loan_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(loan_offset_amount), 0) FROM expense_claims WHERE loan_id = ?1 AND status IN ('pending', 'approved', 'paid')",
  )
  bind_str(stmt, 1, loan_id)
  let mut sum_offset = 0.0
  if (stmt.step() catch { _ => false }) {
    sum_offset = round_money(col_double(stmt, 0))
  }
  stmt.finalize() catch { _ => () }

  let paid_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(loan_offset_amount), 0) FROM expense_claims WHERE loan_id = ?1 AND status = 'paid'",
  )
  bind_str(paid_stmt, 1, loan_id)
  let mut paid_offset = 0.0
  if (paid_stmt.step() catch { _ => false }) {
    paid_offset = round_money(col_double(paid_stmt, 0))
  }
  paid_stmt.finalize() catch { _ => () }

  let lstmt = prepare_stmt(
    self.conn,
    "SELECT amount, status FROM advance_loans WHERE id = ?1 LIMIT 1",
  )
  bind_str(lstmt, 1, loan_id)
  let mut loan_amt = 0.0
  let mut cur_status = ""
  if (lstmt.step() catch { _ => false }) {
    loan_amt = col_double(lstmt, 0)
    cur_status = col_str(lstmt, 1)
  }
  lstmt.finalize() catch { _ => () }
  if cur_status == "" {
    return
  }
  let next_status = if (cur_status == "disbursed" || cur_status == "settled") &&
    paid_offset >= loan_amt - 0.005 {
    "settled"
  } else if cur_status == "settled" && paid_offset < loan_amt - 0.005 {
    "disbursed"
  } else {
    cur_status
  }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE advance_loans SET offset_amount = ?1, status = ?2, updated_at = ?3 WHERE id = ?4",
  )
  bind_double(upd, 1, sum_offset)
  bind_str(upd, 2, next_status)
  bind_int64(upd, 3, @plugin_kit.now_ms())
  bind_str(upd, 4, loan_id)
  step_and_finalize(upd)
}

///|
fn row_to_loan(stmt : @sqlite3.Statement) -> AdvanceLoan {
  let amount = round_money(col_double(stmt, 8))
  let offset_amount = round_money(col_double(stmt, 9))
  let remaining = round_money(amount - offset_amount)
  {
    id: col_str(stmt, 0),
    loan_no: col_str(stmt, 1),
    title: col_str(stmt, 2),
    applicant_id: col_int(stmt, 3),
    applicant_name: col_str(stmt, 4),
    department: col_str(stmt, 5),
    budget_id: col_opt_str(stmt, 6),
    budget_name: col_str(stmt, 7),
    amount,
    offset_amount,
    remaining_amount: if remaining < 0.0 { 0.0 } else { remaining },
    purpose: col_str(stmt, 10),
    expected_repay_date: col_str(stmt, 11),
    approver_id: col_int(stmt, 12),
    approver_name: col_str(stmt, 13),
    bank_account_name: col_str(stmt, 14),
    bank_name: col_str(stmt, 15),
    bank_account_no: col_str(stmt, 16),
    status: col_str(stmt, 17),
    reject_reason: col_str(stmt, 18),
    receipt_no: col_str(stmt, 19),
    disbursed_at: col_opt_int64(stmt, 20),
    created_at: col_int64(stmt, 21),
    updated_at: col_int64(stmt, 22),
  }
}

///|
pub fn Store::list_loans(
  self : Store,
  user : AuthUser,
  status_filter~ : String = "all",
  only_offsettable~ : Bool = false,
) -> Array[AdvanceLoan] raise @plugin_kit.ApiFail {
  let sql =
    "SELECT l.id, l.loan_no, l.title, l.applicant_id, l.applicant_name, l.department, l.budget_id, COALESCE(b.name, ''), " +
    "l.amount, l.offset_amount, l.purpose, l.expected_repay_date, l.approver_id, l.approver_name, " +
    "l.bank_account_name, l.bank_name, l.bank_account_no, l.status, l.reject_reason, l.receipt_no, l.disbursed_at, l.created_at, l.updated_at " +
    "FROM advance_loans l LEFT JOIN budgets b ON b.id = l.budget_id ORDER BY l.created_at DESC"
  let stmt = prepare_stmt(self.conn, sql)
  let out : Array[AdvanceLoan] = []
  try {
    while stmt.step() {
      let loan = row_to_loan(stmt)
      let visible = user.can_view_all() ||
        loan.applicant_id == user.userid ||
        loan.approver_id == user.userid
      if !visible {
        continue
      }
      if only_offsettable {
        if loan.status != "disbursed" || loan.remaining_amount <= 0.005 {
          continue
        }
        if !user.is_admin && loan.applicant_id != user.userid {
          continue
        }
      } else if status_filter != "" &&
        status_filter != "all" &&
        loan.status != status_filter {
        continue
      }
      out.push(loan)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_loans failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_loan(
  self : Store,
  id : String,
) -> AdvanceLoan? raise @plugin_kit.ApiFail {
  let sql =
    "SELECT l.id, l.loan_no, l.title, l.applicant_id, l.applicant_name, l.department, l.budget_id, COALESCE(b.name, ''), " +
    "l.amount, l.offset_amount, l.purpose, l.expected_repay_date, l.approver_id, l.approver_name, " +
    "l.bank_account_name, l.bank_name, l.bank_account_no, l.status, l.reject_reason, l.receipt_no, l.disbursed_at, l.created_at, l.updated_at " +
    "FROM advance_loans l LEFT JOIN budgets b ON b.id = l.budget_id WHERE l.id = ?1 LIMIT 1"
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, id)
  let mut out : AdvanceLoan? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(row_to_loan(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::create_loan(
  self : Store,
  id : String,
  user : AuthUser,
  title : String,
  department : String,
  budget_id : String?,
  amount : Double,
  purpose : String,
  expected_repay_date : String,
  approver_id : Int32,
  approver_name : String,
  bank_account_name : String,
  bank_name : String,
  bank_account_no : String,
) -> AdvanceLoan raise @plugin_kit.ApiFail {
  let clean_title = title.trim().to_owned()
  if clean_title == "" {
    raise @plugin_kit.BadRequest("INVALID_LOAN", "借款事由不能为空")
  }
  if amount <= 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "借款金额必须大于 0")
  }
  if approver_id <= 0 {
    raise @plugin_kit.BadRequest("INVALID_APPROVER", "请指定借款审批人")
  }
  let loan_no = self.next_seq_no("advance_loans", "loan_no", "JK")
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO advance_loans (id, loan_no, title, applicant_id, applicant_name, department, budget_id, amount, offset_amount, purpose, expected_repay_date, approver_id, approver_name, bank_account_name, bank_name, bank_account_no, status, reject_reason, receipt_no, disbursed_at, created_at, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0.0, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'pending', '', '', NULL, ?16, ?16)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, loan_no)
  bind_str(stmt, 3, clean_title)
  bind_int(stmt, 4, user.userid)
  bind_str(stmt, 5, user.nickname)
  bind_str(stmt, 6, department.trim().to_owned())
  bind_opt_str(stmt, 7, budget_id)
  bind_double(stmt, 8, round_money(amount))
  bind_str(stmt, 9, purpose.trim().to_owned())
  bind_str(stmt, 10, expected_repay_date.trim().to_owned())
  bind_int(stmt, 11, approver_id)
  bind_str(stmt, 12, approver_name.trim().to_owned())
  bind_str(stmt, 13, bank_account_name.trim().to_owned())
  bind_str(stmt, 14, bank_name.trim().to_owned())
  bind_str(stmt, 15, bank_account_no.trim().to_owned())
  bind_int64(stmt, 16, now)
  step_and_finalize(stmt)

  if bank_account_no.trim().to_owned() != "" {
    let _ = self.upsert_bank_account(
      user.userid,
      bank_account_name,
      bank_name,
      bank_account_no,
    )
  }
  match self.get_loan(id) {
    Some(l) => l
    None => raise @plugin_kit.Internal("Loan created but not found")
  }
}

///|
pub fn Store::approve_loan(
  self : Store,
  id : String,
  actor : AuthUser,
) -> AdvanceLoan raise @plugin_kit.ApiFail {
  let loan = match self.get_loan(id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("预支借款单不存在")
  }
  if loan.status != "pending" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅待审批借款单可执行批准操作")
  }
  if !actor.is_admin && loan.approver_id != actor.userid {
    raise @plugin_kit.Forbidden("无权审批该借款单")
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE advance_loans SET status = 'approved', updated_at = ?1 WHERE id = ?2",
  )
  bind_int64(stmt, 1, @plugin_kit.now_ms())
  bind_str(stmt, 2, id)
  step_and_finalize(stmt)
  match self.get_loan(id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("预支借款单不存在")
  }
}

///|
pub fn Store::disburse_loan(
  self : Store,
  id : String,
  actor : AuthUser,
  receipt_no : String,
) -> AdvanceLoan raise @plugin_kit.ApiFail {
  if !actor.can_payout() {
    raise @plugin_kit.Forbidden("仅财务打款员或管理员可执行借款放款")
  }
  let loan = match self.get_loan(id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("预支借款单不存在")
  }
  if loan.status != "approved" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅已批准的借款单可执行放款")
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE advance_loans SET status = 'disbursed', receipt_no = ?1, disbursed_at = ?2, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(stmt, 1, receipt_no.trim().to_owned())
  bind_int64(stmt, 2, now)
  bind_str(stmt, 3, id)
  step_and_finalize(stmt)
  match self.get_loan(id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("预支借款单不存在")
  }
}

///|
pub fn Store::reject_loan(
  self : Store,
  id : String,
  actor : AuthUser,
  reason : String,
) -> AdvanceLoan raise @plugin_kit.ApiFail {
  let loan = match self.get_loan(id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("预支借款单不存在")
  }
  if loan.status != "pending" && loan.status != "approved" {
    raise @plugin_kit.Conflict("INVALID_STATE", "当前状态不可驳回")
  }
  if !actor.is_admin &&
    !actor.is_finance &&
    loan.approver_id != actor.userid {
    raise @plugin_kit.Forbidden("无权驳回该借款单")
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE advance_loans SET status = 'rejected', reject_reason = ?1, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(stmt, 1, reason.trim().to_owned())
  bind_int64(stmt, 2, @plugin_kit.now_ms())
  bind_str(stmt, 3, id)
  step_and_finalize(stmt)
  match self.get_loan(id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("预支借款单不存在")
  }
}

// ============================================================
// Uploads Metadata
// ============================================================

///|
pub fn Store::insert_upload(
  self : Store,
  rec : UploadedFileRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO uploaded_files (id, claim_id, filename, stored_name, mime, size, is_image, uploaded_by, created_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
  )
  bind_str(stmt, 1, rec.id)
  bind_str(stmt, 2, rec.claim_id)
  bind_str(stmt, 3, rec.filename)
  bind_str(stmt, 4, rec.stored_name)
  bind_str(stmt, 5, rec.mime)
  bind_int(stmt, 6, rec.size)
  bind_int(stmt, 7, if rec.is_image { 1 } else { 0 })
  bind_int(stmt, 8, rec.uploaded_by)
  bind_int64(stmt, 9, rec.created_at)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_upload(
  self : Store,
  id : String,
) -> UploadedFileRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, filename, stored_name, mime, size, is_image, uploaded_by, created_at FROM uploaded_files WHERE id = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, id)
  let mut out : UploadedFileRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      claim_id: col_str(stmt, 1),
      filename: col_str(stmt, 2),
      stored_name: col_str(stmt, 3),
      mime: col_str(stmt, 4),
      size: col_int(stmt, 5),
      is_image: col_int(stmt, 6) != 0,
      uploaded_by: col_int(stmt, 7),
      created_at: col_int64(stmt, 8),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_claim_uploads(
  self : Store,
  claim_id : String,
) -> Array[UploadedFileRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, filename, stored_name, mime, size, is_image, uploaded_by, created_at FROM uploaded_files WHERE claim_id = ?1 ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, claim_id)
  let out : Array[UploadedFileRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        claim_id: col_str(stmt, 1),
        filename: col_str(stmt, 2),
        stored_name: col_str(stmt, 3),
        mime: col_str(stmt, 4),
        size: col_int(stmt, 5),
        is_image: col_int(stmt, 6) != 0,
        uploaded_by: col_int(stmt, 7),
        created_at: col_int64(stmt, 8),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_claim_uploads failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::bind_uploads_to_claim(
  self : Store,
  claim_id : String,
  file_ids : Array[String],
) -> Unit raise @plugin_kit.ApiFail {
  for fid in file_ids {
    let clean = fid.trim().to_owned()
    if clean == "" {
      continue
    }
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE uploaded_files SET claim_id = ?1 WHERE id = ?2 AND (claim_id = '' OR claim_id = ?1)",
    )
    bind_str(stmt, 1, claim_id)
    bind_str(stmt, 2, clean)
    step_and_finalize(stmt)
  }
}

// ============================================================
// Expense Claims, Items, Invoice Duplicate Lock, Approval Chain
// ============================================================

///|
pub struct SaveClaimInput {
  title : String
  department : String
  budget_id : String?
  project_id : Int32?
  project_name : String
  currency : String
  loan_id : String?
  loan_offset_amount : Double
  over_limit_reason : String
  bank_account_name : String
  bank_name : String
  bank_account_no : String
  approvers : Array[ApproverStep]
  remark : String
  items : Array[ExpenseItemInput]
  attachment_ids : Array[String]
  submit_now : Bool
}

///|
fn Store::list_claim_items(
  self : Store,
  claim_id : String,
) -> Array[ExpenseItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, sort_order, category, expense_date, description, amount, invoice_type, tax_rate, amount_excl_tax, tax_amount, deductible_tax, invoice_no, is_over_limit, over_limit_delta, policy_limit, created_at FROM expense_items WHERE claim_id = ?1 ORDER BY sort_order ASC",
  )
  bind_str(stmt, 1, claim_id)
  let out : Array[ExpenseItem] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        claim_id: col_str(stmt, 1),
        sort_order: col_int(stmt, 2),
        category: col_str(stmt, 3),
        expense_date: col_str(stmt, 4),
        description: col_str(stmt, 5),
        amount: col_double(stmt, 6),
        invoice_type: col_str(stmt, 7),
        tax_rate: col_double(stmt, 8),
        amount_excl_tax: col_double(stmt, 9),
        tax_amount: col_double(stmt, 10),
        deductible_tax: col_double(stmt, 11),
        invoice_no: col_str(stmt, 12),
        is_over_limit: col_int(stmt, 13) != 0,
        over_limit_delta: col_double(stmt, 14),
        policy_limit: col_double(stmt, 15),
        created_at: col_int64(stmt, 16),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_claim_items failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_claim_approvals(
  self : Store,
  claim_id : String,
) -> Array[ApprovalRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, step_index, actor_id, actor_name, action, comment, target_userid, target_name, created_at FROM claim_approvals WHERE claim_id = ?1 ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, claim_id)
  let out : Array[ApprovalRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        claim_id: col_str(stmt, 1),
        step_index: col_int(stmt, 2),
        actor_id: col_int(stmt, 3),
        actor_name: col_str(stmt, 4),
        action: col_str(stmt, 5),
        comment: col_str(stmt, 6),
        target_userid: col_opt_int(stmt, 7),
        target_name: col_str(stmt, 8),
        created_at: col_int64(stmt, 9),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_claim_approvals failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::check_invoice_duplicates_in_tx(
  self : Store,
  items : Array[EvaluatedItem],
  exclude_claim_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let seen : Map[String, Bool] = Map([])
  for item in items {
    if item.invoice_no == "" {
      continue
    }
    if seen.contains(item.invoice_no) {
      raise @plugin_kit.Conflict(
        "INVOICE_DUPLICATE",
        "发票号码 \{item.invoice_no} 在当前报销单明细中重复出现，禁止一票多报",
      )
    }
    seen[item.invoice_no] = true

    let stmt = prepare_stmt(
      self.conn,
      "SELECT c.claim_no, c.title FROM expense_items i JOIN expense_claims c ON c.id = i.claim_id WHERE i.invoice_no = ?1 AND i.claim_id != ?2 LIMIT 1",
    )
    bind_str(stmt, 1, item.invoice_no)
    bind_str(stmt, 2, exclude_claim_id)
    let mut dup_no = ""
    let mut dup_title = ""
    if (stmt.step() catch { _ => false }) {
      dup_no = col_str(stmt, 0)
      dup_title = col_str(stmt, 1)
    }
    stmt.finalize() catch { _ => () }
    if dup_no != "" {
      raise @plugin_kit.Conflict(
        "INVOICE_DUPLICATE",
        "发票号码 \{item.invoice_no} 已被报销单 \{dup_no}（\{dup_title}）使用，禁止重复报销",
      )
    }
  }
}

///|
fn Store::validate_loan_offset_in_tx(
  self : Store,
  applicant_id : Int32,
  is_admin : Bool,
  loan_id : String?,
  loan_offset_amount : Double,
  exclude_claim_id : String,
) -> (String?, Double) raise @plugin_kit.ApiFail {
  match loan_id {
    None => (None, 0.0)
    Some(lid) => {
      let clean_lid = lid.trim().to_owned()
      if clean_lid == "" {
        return (None, 0.0)
      }
      let offset = round_money(loan_offset_amount)
      if offset <= 0.0 {
        return (None, 0.0)
      }
      let lstmt = prepare_stmt(
        self.conn,
        "SELECT applicant_id, amount, status, loan_no FROM advance_loans WHERE id = ?1 LIMIT 1",
      )
      bind_str(lstmt, 1, clean_lid)
      let mut l_applicant = 0
      let mut l_amount = 0.0
      let mut l_status = ""
      let mut l_no = ""
      if (lstmt.step() catch { _ => false }) {
        l_applicant = col_int(lstmt, 0)
        l_amount = col_double(lstmt, 1)
        l_status = col_str(lstmt, 2)
        l_no = col_str(lstmt, 3)
      }
      lstmt.finalize() catch { _ => () }
      if l_status == "" {
        raise @plugin_kit.BadRequest("LOAN_NOT_FOUND", "关联的预支借款单不存在")
      }
      if !is_admin && l_applicant != applicant_id {
        raise @plugin_kit.Forbidden("仅可关联本人名下的预支借款单")
      }
      if l_status != "disbursed" && l_status != "settled" {
        raise @plugin_kit.BadRequest(
          "LOAN_NOT_DISBURSED",
          "借款单 \{l_no} 尚未放款，暂不可冲抵",
        )
      }
      // Compute existing offsets excluding current claim
      let ostmt = prepare_stmt(
        self.conn,
        "SELECT COALESCE(SUM(loan_offset_amount), 0) FROM expense_claims WHERE loan_id = ?1 AND id != ?2 AND status IN ('pending', 'approved', 'paid')",
      )
      bind_str(ostmt, 1, clean_lid)
      bind_str(ostmt, 2, exclude_claim_id)
      let mut used = 0.0
      if (ostmt.step() catch { _ => false }) {
        used = round_money(col_double(ostmt, 0))
      }
      ostmt.finalize() catch { _ => () }
      let remaining = round_money(l_amount - used)
      if offset > remaining + 0.005 {
        raise @plugin_kit.BadRequest(
          "LOAN_OFFSET_EXCEEDED",
          "冲抵金额超过借款单 \{l_no} 当前剩余未核销余额（¥\{remaining}）",
        )
      }
      (Some(clean_lid), offset)
    }
  }
}

///|
fn Store::insert_approval_log(
  self : Store,
  id : String,
  claim_id : String,
  step_index : Int32,
  actor_id : Int32,
  actor_name : String,
  action : String,
  comment : String,
  target_userid : Int32?,
  target_name : String,
  ts : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO claim_approvals (id, claim_id, step_index, actor_id, actor_name, action, comment, target_userid, target_name, created_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, claim_id)
  bind_int(stmt, 3, step_index)
  bind_int(stmt, 4, actor_id)
  bind_str(stmt, 5, actor_name)
  bind_str(stmt, 6, action)
  bind_str(stmt, 7, comment)
  bind_opt_int(stmt, 8, target_userid)
  bind_str(stmt, 9, target_name)
  bind_int64(stmt, 10, ts)
  step_and_finalize(stmt)
}

///|
pub fn Store::create_claim(
  self : Store,
  claim_id : String,
  approval_log_id : String,
  user : AuthUser,
  input : SaveClaimInput,
) -> ExpenseClaim raise @plugin_kit.ApiFail {
  let title = input.title.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("INVALID_TITLE", "报销事由不能为空")
  }
  if input.items.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_ITEMS", "请至少添加一条费用明细")
  }
  for it in input.items {
    if it.amount <= 0.0 {
      raise @plugin_kit.BadRequest("INVALID_AMOUNT", "费用明细金额必须大于 0")
    }
  }

  let policies = self.list_policies()
  let eval = evaluate_claim_items(input.items, policies)
  let over_reason = input.over_limit_reason.trim().to_owned()
  if input.submit_now {
    if input.approvers.is_empty() {
      raise @plugin_kit.BadRequest("MISSING_APPROVER", "提交审批前请至少指定一位审批人")
    }
    if eval.has_over_limit && over_reason == "" {
      raise @plugin_kit.BadRequest(
        "OVER_LIMIT_REASON_REQUIRED",
        "存在超标费用明细（超标 ¥\{eval.over_limit_amount}），请填写超标原因后再提交",
      )
    }
  }

  let now = @plugin_kit.now_ms()
  let status = if input.submit_now { "pending" } else { "draft" }
  let current_approver = if input.submit_now && !input.approvers.is_empty() {
    input.approvers[0].userid
  } else {
    0
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    self.check_invoice_duplicates_in_tx(eval.items, "")
    let (valid_loan_id, valid_offset) = self.validate_loan_offset_in_tx(
      user.userid,
      user.is_admin,
      input.loan_id,
      input.loan_offset_amount,
      "",
    )
    let net_payout = compute_loan_offset_net(eval.total_amount, valid_offset)
    let claim_no = self.next_seq_no("expense_claims", "claim_no", "BX")

    // Resolve budget project link if budget chosen and project_id empty
    let mut proj_id = input.project_id
    let mut proj_name = input.project_name.trim().to_owned()
    match input.budget_id {
      Some(bid) if bid != "" =>
        match self.get_budget(bid) {
          Some(b) =>
            if proj_id is None && b.project_id is Some(pid) {
              proj_id = Some(pid)
              if proj_name == "" {
                proj_name = b.project_name
              }
            }
          None => ()
        }
      _ => ()
    }

    let cstmt = prepare_stmt(
      self.conn,
      "INSERT INTO expense_claims (id, claim_no, title, applicant_id, applicant_name, department, budget_id, project_id, project_name, currency, total_amount, net_excl_tax, deductible_tax, loan_id, loan_offset_amount, net_payout_amount, has_over_limit, over_limit_amount, over_limit_reason, bank_account_name, bank_name, bank_account_no, status, approvers_json, current_step, current_approver_id, payout_batch_id, bank_receipt_no, paid_at, paid_by, remark, submitted_at, created_at, updated_at) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, 0, ?25, NULL, '', NULL, NULL, ?26, ?27, ?28, ?28)",
    )
    bind_str(cstmt, 1, claim_id)
    bind_str(cstmt, 2, claim_no)
    bind_str(cstmt, 3, title)
    bind_int(cstmt, 4, user.userid)
    bind_str(cstmt, 5, user.nickname)
    bind_str(cstmt, 6, input.department.trim().to_owned())
    bind_opt_str(cstmt, 7, input.budget_id)
    bind_opt_int(cstmt, 8, proj_id)
    bind_str(cstmt, 9, proj_name)
    bind_str(
      cstmt,
      10,
      if input.currency.trim().to_owned() == "" { "CNY" } else { input.currency.trim().to_owned() },
    )
    bind_double(cstmt, 11, eval.total_amount)
    bind_double(cstmt, 12, eval.net_excl_tax)
    bind_double(cstmt, 13, eval.deductible_tax)
    bind_opt_str(cstmt, 14, valid_loan_id)
    bind_double(cstmt, 15, valid_offset)
    bind_double(cstmt, 16, net_payout)
    bind_int(cstmt, 17, if eval.has_over_limit { 1 } else { 0 })
    bind_double(cstmt, 18, eval.over_limit_amount)
    bind_str(cstmt, 19, over_reason)
    bind_str(cstmt, 20, input.bank_account_name.trim().to_owned())
    bind_str(cstmt, 21, input.bank_name.trim().to_owned())
    bind_str(cstmt, 22, input.bank_account_no.trim().to_owned())
    bind_str(cstmt, 23, status)
    bind_str(cstmt, 24, serialize_approvers_json(input.approvers))
    bind_int(cstmt, 25, current_approver)
    bind_str(cstmt, 26, input.remark.trim().to_owned())
    bind_opt_int64(cstmt, 27, if input.submit_now { Some(now) } else { None })
    bind_int64(cstmt, 28, now)
    step_and_finalize(cstmt)

    for idx, it in eval.items {
      let item_id = "\{claim_id}-i\{idx}"
      let istmt = prepare_stmt(
        self.conn,
        "INSERT INTO expense_items (id, claim_id, sort_order, category, expense_date, description, amount, invoice_type, tax_rate, amount_excl_tax, tax_amount, deductible_tax, invoice_no, is_over_limit, over_limit_delta, policy_limit, created_at) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
      )
      bind_str(istmt, 1, item_id)
      bind_str(istmt, 2, claim_id)
      bind_int(istmt, 3, idx)
      bind_str(istmt, 4, it.category)
      bind_str(istmt, 5, it.expense_date)
      bind_str(istmt, 6, it.description)
      bind_double(istmt, 7, it.amount)
      bind_str(istmt, 8, it.invoice_type)
      bind_double(istmt, 9, it.tax_rate)
      bind_double(istmt, 10, it.amount_excl_tax)
      bind_double(istmt, 11, it.tax_amount)
      bind_double(istmt, 12, it.deductible_tax)
      bind_str(istmt, 13, it.invoice_no)
      bind_int(istmt, 14, if it.is_over_limit { 1 } else { 0 })
      bind_double(istmt, 15, it.over_limit_delta)
      bind_double(istmt, 16, it.policy_limit)
      bind_int64(istmt, 17, now)
      step_and_finalize(istmt)
    }

    self.bind_uploads_to_claim(claim_id, input.attachment_ids)

    if input.submit_now {
      self.insert_approval_log(
        approval_log_id,
        claim_id,
        0,
        user.userid,
        user.nickname,
        "submit",
        if input.remark.trim().to_owned() != "" {
          input.remark.trim().to_owned()
        } else {
          "提交报销申请"
        },
        None,
        "",
        now,
      )
    }

    if valid_loan_id is Some(lid) {
      self.recalc_loan_offset(lid)
    }

    if input.bank_account_no.trim().to_owned() != "" {
      let _ = self.upsert_bank_account(
        user.userid,
        input.bank_account_name,
        input.bank_name,
        input.bank_account_no,
      )
    }

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("Claim created but not found")
  }
}

///|
pub fn Store::update_claim(
  self : Store,
  claim_id : String,
  approval_log_id : String,
  user : AuthUser,
  input : SaveClaimInput,
) -> ExpenseClaim raise @plugin_kit.ApiFail {
  let existing = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
  if !user.is_admin && existing.applicant_id != user.userid {
    raise @plugin_kit.Forbidden("无权编辑该报销单")
  }
  if existing.status != "draft" && existing.status != "rejected" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅草稿或已驳回状态的报销单可修改")
  }

  let title = input.title.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("INVALID_TITLE", "报销事由不能为空")
  }
  if input.items.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_ITEMS", "请至少添加一条费用明细")
  }
  for it in input.items {
    if it.amount <= 0.0 {
      raise @plugin_kit.BadRequest("INVALID_AMOUNT", "费用明细金额必须大于 0")
    }
  }

  let policies = self.list_policies()
  let eval = evaluate_claim_items(input.items, policies)
  let over_reason = input.over_limit_reason.trim().to_owned()
  if input.submit_now {
    if input.approvers.is_empty() {
      raise @plugin_kit.BadRequest("MISSING_APPROVER", "提交审批前请至少指定一位审批人")
    }
    if eval.has_over_limit && over_reason == "" {
      raise @plugin_kit.BadRequest(
        "OVER_LIMIT_REASON_REQUIRED",
        "存在超标费用明细（超标 ¥\{eval.over_limit_amount}），请填写超标原因后再提交",
      )
    }
  }

  let now = @plugin_kit.now_ms()
  let next_status = if input.submit_now { "pending" } else { existing.status }
  let current_approver = if input.submit_now && !input.approvers.is_empty() {
    input.approvers[0].userid
  } else {
    0
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    self.check_invoice_duplicates_in_tx(eval.items, claim_id)
    let (valid_loan_id, valid_offset) = self.validate_loan_offset_in_tx(
      existing.applicant_id,
      user.is_admin,
      input.loan_id,
      input.loan_offset_amount,
      claim_id,
    )
    let net_payout = compute_loan_offset_net(eval.total_amount, valid_offset)

    let del_items = prepare_stmt(
      self.conn,
      "DELETE FROM expense_items WHERE claim_id = ?1",
    )
    bind_str(del_items, 1, claim_id)
    step_and_finalize(del_items)

    let ustmt = prepare_stmt(
      self.conn,
      "UPDATE expense_claims SET title = ?1, department = ?2, budget_id = ?3, project_id = ?4, project_name = ?5, currency = ?6, " +
      "total_amount = ?7, net_excl_tax = ?8, deductible_tax = ?9, loan_id = ?10, loan_offset_amount = ?11, net_payout_amount = ?12, " +
      "has_over_limit = ?13, over_limit_amount = ?14, over_limit_reason = ?15, bank_account_name = ?16, bank_name = ?17, bank_account_no = ?18, " +
      "status = ?19, approvers_json = ?20, current_step = 0, current_approver_id = ?21, remark = ?22, submitted_at = ?23, updated_at = ?24 WHERE id = ?25",
    )
    bind_str(ustmt, 1, title)
    bind_str(ustmt, 2, input.department.trim().to_owned())
    bind_opt_str(ustmt, 3, input.budget_id)
    bind_opt_int(ustmt, 4, input.project_id)
    bind_str(ustmt, 5, input.project_name.trim().to_owned())
    bind_str(
      ustmt,
      6,
      if input.currency.trim().to_owned() == "" { "CNY" } else { input.currency.trim().to_owned() },
    )
    bind_double(ustmt, 7, eval.total_amount)
    bind_double(ustmt, 8, eval.net_excl_tax)
    bind_double(ustmt, 9, eval.deductible_tax)
    bind_opt_str(ustmt, 10, valid_loan_id)
    bind_double(ustmt, 11, valid_offset)
    bind_double(ustmt, 12, net_payout)
    bind_int(ustmt, 13, if eval.has_over_limit { 1 } else { 0 })
    bind_double(ustmt, 14, eval.over_limit_amount)
    bind_str(ustmt, 15, over_reason)
    bind_str(ustmt, 16, input.bank_account_name.trim().to_owned())
    bind_str(ustmt, 17, input.bank_name.trim().to_owned())
    bind_str(ustmt, 18, input.bank_account_no.trim().to_owned())
    bind_str(ustmt, 19, next_status)
    bind_str(ustmt, 20, serialize_approvers_json(input.approvers))
    bind_int(ustmt, 21, current_approver)
    bind_str(ustmt, 22, input.remark.trim().to_owned())
    bind_opt_int64(
      ustmt,
      23,
      if input.submit_now { Some(now) } else { existing.submitted_at },
    )
    bind_int64(ustmt, 24, now)
    bind_str(ustmt, 25, claim_id)
    step_and_finalize(ustmt)

    for idx, it in eval.items {
      let item_id = "\{claim_id}-i\{idx}-\{now % 10000L}"
      let istmt = prepare_stmt(
        self.conn,
        "INSERT INTO expense_items (id, claim_id, sort_order, category, expense_date, description, amount, invoice_type, tax_rate, amount_excl_tax, tax_amount, deductible_tax, invoice_no, is_over_limit, over_limit_delta, policy_limit, created_at) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
      )
      bind_str(istmt, 1, item_id)
      bind_str(istmt, 2, claim_id)
      bind_int(istmt, 3, idx)
      bind_str(istmt, 4, it.category)
      bind_str(istmt, 5, it.expense_date)
      bind_str(istmt, 6, it.description)
      bind_double(istmt, 7, it.amount)
      bind_str(istmt, 8, it.invoice_type)
      bind_double(istmt, 9, it.tax_rate)
      bind_double(istmt, 10, it.amount_excl_tax)
      bind_double(istmt, 11, it.tax_amount)
      bind_double(istmt, 12, it.deductible_tax)
      bind_str(istmt, 13, it.invoice_no)
      bind_int(istmt, 14, if it.is_over_limit { 1 } else { 0 })
      bind_double(istmt, 15, it.over_limit_delta)
      bind_double(istmt, 16, it.policy_limit)
      bind_int64(istmt, 17, now)
      step_and_finalize(istmt)
    }

    self.bind_uploads_to_claim(claim_id, input.attachment_ids)

    if input.submit_now {
      let act = if existing.status == "rejected" { "resubmit" } else { "submit" }
      self.insert_approval_log(
        approval_log_id,
        claim_id,
        0,
        user.userid,
        user.nickname,
        act,
        if act == "resubmit" { "修改后重新提交审批" } else { "提交报销申请" },
        None,
        "",
        now,
      )
    }

    if existing.loan_id is Some(old_lid) {
      self.recalc_loan_offset(old_lid)
    }
    if valid_loan_id is Some(new_lid) {
      self.recalc_loan_offset(new_lid)
    }

    if input.bank_account_no.trim().to_owned() != "" {
      let _ = self.upsert_bank_account(
        user.userid,
        input.bank_account_name,
        input.bank_name,
        input.bank_account_no,
      )
    }

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
}

///|
pub fn Store::submit_claim(
  self : Store,
  claim_id : String,
  approval_log_id : String,
  user : AuthUser,
) -> ExpenseClaim raise @plugin_kit.ApiFail {
  let existing = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
  if !user.is_admin && existing.applicant_id != user.userid {
    raise @plugin_kit.Forbidden("无权提交该报销单")
  }
  if existing.status != "draft" && existing.status != "rejected" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅草稿或已驳回状态的报销单可提交审批")
  }
  if existing.approvers.is_empty() {
    raise @plugin_kit.BadRequest("MISSING_APPROVER", "请先指定审批人")
  }
  if existing.has_over_limit && existing.over_limit_reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest(
      "OVER_LIMIT_REASON_REQUIRED",
      "存在超标明细，请先填写超标原因",
    )
  }
  let now = @plugin_kit.now_ms()
  let first_approver = existing.approvers[0].userid
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE expense_claims SET status = 'pending', current_step = 0, current_approver_id = ?1, submitted_at = ?2, updated_at = ?2 WHERE id = ?3",
    )
    bind_int(stmt, 1, first_approver)
    bind_int64(stmt, 2, now)
    bind_str(stmt, 3, claim_id)
    step_and_finalize(stmt)

    let act = if existing.status == "rejected" { "resubmit" } else { "submit" }
    self.insert_approval_log(
      approval_log_id,
      claim_id,
      0,
      user.userid,
      user.nickname,
      act,
      if act == "resubmit" { "重新提交审批" } else { "提交审批" },
      None,
      "",
      now,
    )
    if existing.loan_id is Some(lid) {
      self.recalc_loan_offset(lid)
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
}

///|
pub fn Store::approve_claim(
  self : Store,
  claim_id : String,
  approval_log_id : String,
  actor : AuthUser,
  comment : String,
) -> ExpenseClaim raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
  if claim.status != "pending" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅待审批状态的报销单可执行批准")
  }
  if !actor.is_admin && claim.current_approver_id != actor.userid {
    raise @plugin_kit.Forbidden("您不是当前节点的审批人")
  }
  let now = @plugin_kit.now_ms()
  let next_step = claim.current_step + 1
  let is_final = next_step >= claim.approvers.length()
  let next_status = if is_final { "approved" } else { "pending" }
  let next_approver_id = if is_final { 0 } else { claim.approvers[next_step].userid }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE expense_claims SET status = ?1, current_step = ?2, current_approver_id = ?3, updated_at = ?4 WHERE id = ?5",
    )
    bind_str(stmt, 1, next_status)
    bind_int(stmt, 2, next_step)
    bind_int(stmt, 3, next_approver_id)
    bind_int64(stmt, 4, now)
    bind_str(stmt, 5, claim_id)
    step_and_finalize(stmt)

    self.insert_approval_log(
      approval_log_id,
      claim_id,
      claim.current_step,
      actor.userid,
      actor.nickname,
      "approve",
      if comment.trim().to_owned() != "" {
        comment.trim().to_owned()
      } else if is_final {
        "终审通过，转入待打款"
      } else {
        "审核通过，流转下一节点"
      },
      None,
      "",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
}

///|
pub fn Store::reject_claim(
  self : Store,
  claim_id : String,
  approval_log_id : String,
  actor : AuthUser,
  reason : String,
) -> ExpenseClaim raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
  if claim.status != "pending" && claim.status != "approved" {
    raise @plugin_kit.Conflict("INVALID_STATE", "当前状态不可驳回")
  }
  if !actor.is_admin &&
    !actor.is_finance &&
    claim.current_approver_id != actor.userid {
    raise @plugin_kit.Forbidden("无权驳回该报销单")
  }
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "请填写驳回原因")
  }
  let now = @plugin_kit.now_ms()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE expense_claims SET status = 'rejected', current_approver_id = 0, updated_at = ?1 WHERE id = ?2",
    )
    bind_int64(stmt, 1, now)
    bind_str(stmt, 2, claim_id)
    step_and_finalize(stmt)

    self.insert_approval_log(
      approval_log_id,
      claim_id,
      claim.current_step,
      actor.userid,
      actor.nickname,
      "reject",
      clean_reason,
      None,
      "",
      now,
    )
    if claim.loan_id is Some(lid) {
      self.recalc_loan_offset(lid)
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
}

///|
pub fn Store::transfer_claim(
  self : Store,
  claim_id : String,
  approval_log_id : String,
  actor : AuthUser,
  target : ApproverStep,
  comment : String,
) -> ExpenseClaim raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
  if claim.status != "pending" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅待审批状态的报销单可转交审批人")
  }
  if !actor.is_admin && claim.current_approver_id != actor.userid {
    raise @plugin_kit.Forbidden("仅当前审批人或管理员可转交审批")
  }
  if target.userid <= 0 {
    raise @plugin_kit.BadRequest("INVALID_TARGET", "请选择有效的转交审批人")
  }
  let updated_approvers = claim.approvers.copy()
  if claim.current_step >= 0 && claim.current_step < updated_approvers.length() {
    updated_approvers[claim.current_step] = target
  } else {
    updated_approvers.push(target)
  }
  let now = @plugin_kit.now_ms()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE expense_claims SET approvers_json = ?1, current_approver_id = ?2, updated_at = ?3 WHERE id = ?4",
    )
    bind_str(stmt, 1, serialize_approvers_json(updated_approvers))
    bind_int(stmt, 2, target.userid)
    bind_int64(stmt, 3, now)
    bind_str(stmt, 4, claim_id)
    step_and_finalize(stmt)

    self.insert_approval_log(
      approval_log_id,
      claim_id,
      claim.current_step,
      actor.userid,
      actor.nickname,
      "transfer",
      if comment.trim().to_owned() != "" {
        comment.trim().to_owned()
      } else {
        "转交审批给 \{target.nickname}"
      },
      Some(target.userid),
      target.nickname,
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
}

///|
pub fn Store::delete_claim(
  self : Store,
  claim_id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("报销单不存在")
  }
  if !user.is_admin && claim.applicant_id != user.userid {
    raise @plugin_kit.Forbidden("无权删除该报销单")
  }
  if claim.status != "draft" && claim.status != "rejected" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅草稿或已驳回状态的报销单可删除")
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "DELETE FROM expense_claims WHERE id = ?1",
    )
    bind_str(stmt, 1, claim_id)
    step_and_finalize(stmt)
    if claim.loan_id is Some(lid) {
      self.recalc_loan_offset(lid)
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
fn Store::row_to_claim_header(
  self : Store,
  stmt : @sqlite3.Statement,
  with_details : Bool,
) -> ExpenseClaim raise @plugin_kit.ApiFail {
  let id = col_str(stmt, 0)
  let items = self.list_claim_items(id)
  let approvals = if with_details { self.list_claim_approvals(id) } else { [] }
  let attachments = if with_details { self.list_claim_uploads(id) } else { [] }
  {
    id,
    claim_no: col_str(stmt, 1),
    title: col_str(stmt, 2),
    applicant_id: col_int(stmt, 3),
    applicant_name: col_str(stmt, 4),
    department: col_str(stmt, 5),
    budget_id: col_opt_str(stmt, 6),
    budget_name: col_str(stmt, 7),
    project_id: col_opt_int(stmt, 8),
    project_name: col_str(stmt, 9),
    currency: col_str(stmt, 10),
    total_amount: col_double(stmt, 11),
    net_excl_tax: col_double(stmt, 12),
    deductible_tax: col_double(stmt, 13),
    loan_id: col_opt_str(stmt, 14),
    loan_no: col_str(stmt, 15),
    loan_offset_amount: col_double(stmt, 16),
    net_payout_amount: col_double(stmt, 17),
    has_over_limit: col_int(stmt, 18) != 0,
    over_limit_amount: col_double(stmt, 19),
    over_limit_reason: col_str(stmt, 20),
    bank_account_name: col_str(stmt, 21),
    bank_name: col_str(stmt, 22),
    bank_account_no: col_str(stmt, 23),
    status: col_str(stmt, 24),
    approvers: parse_approvers_json(col_str(stmt, 25)),
    current_step: col_int(stmt, 26),
    current_approver_id: col_int(stmt, 27),
    payout_batch_id: col_opt_str(stmt, 28),
    payout_batch_no: col_str(stmt, 29),
    bank_receipt_no: col_str(stmt, 30),
    paid_at: col_opt_int64(stmt, 31),
    paid_by: col_opt_int(stmt, 32),
    remark: col_str(stmt, 33),
    submitted_at: col_opt_int64(stmt, 34),
    created_at: col_int64(stmt, 35),
    updated_at: col_int64(stmt, 36),
    items,
    approvals,
    attachments,
  }
}

///|
const CLAIM_SELECT_SQL : String =
  "SELECT c.id, c.claim_no, c.title, c.applicant_id, c.applicant_name, c.department, c.budget_id, COALESCE(b.name, ''), " +
  "c.project_id, c.project_name, c.currency, c.total_amount, c.net_excl_tax, c.deductible_tax, c.loan_id, COALESCE(l.loan_no, ''), " +
  "c.loan_offset_amount, c.net_payout_amount, c.has_over_limit, c.over_limit_amount, c.over_limit_reason, " +
  "c.bank_account_name, c.bank_name, c.bank_account_no, c.status, c.approvers_json, c.current_step, c.current_approver_id, " +
  "c.payout_batch_id, COALESCE(pb.batch_no, ''), c.bank_receipt_no, c.paid_at, c.paid_by, c.remark, c.submitted_at, c.created_at, c.updated_at " +
  "FROM expense_claims c " +
  "LEFT JOIN budgets b ON b.id = c.budget_id " +
  "LEFT JOIN advance_loans l ON l.id = c.loan_id " +
  "LEFT JOIN payout_batches pb ON pb.id = c.payout_batch_id "

///|
pub fn Store::get_claim(
  self : Store,
  claim_id : String,
) -> ExpenseClaim? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, CLAIM_SELECT_SQL + "WHERE c.id = ?1 LIMIT 1")
  bind_str(stmt, 1, claim_id)
  let mut out : ExpenseClaim? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(self.row_to_claim_header(stmt, true))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::can_user_access_claim(
  user : AuthUser,
  claim : ExpenseClaim,
) -> Bool {
  if user.can_view_all() {
    return true
  }
  if claim.applicant_id == user.userid || claim.current_approver_id == user.userid {
    return true
  }
  for ap in claim.approvers {
    if ap.userid == user.userid {
      return true
    }
  }
  for rec in claim.approvals {
    if rec.actor_id == user.userid {
      return true
    }
  }
  false
}

///|
pub fn Store::list_visible_claims_for_search(
  self : Store,
  user : AuthUser,
) -> Array[ExpenseClaim] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    CLAIM_SELECT_SQL + "ORDER BY c.updated_at DESC, c.created_at DESC",
  )
  let out : Array[ExpenseClaim] = []
  try {
    while stmt.step() {
      let c = self.row_to_claim_header(stmt, true)
      if Store::can_user_access_claim(user, c) {
        out.push(c)
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_visible_claims_for_search failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_claims_with_kpi(
  self : Store,
  user : AuthUser,
  status_filter~ : String = "all",
  scope~ : String = "all",
  budget_id~ : String = "",
  category~ : String = "all",
  only_over_limit~ : Bool = false,
  keyword~ : String = "",
) -> (Array[ExpenseClaim], DashboardKpi) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    CLAIM_SELECT_SQL + "ORDER BY c.created_at DESC",
  )
  let all_visible : Array[ExpenseClaim] = []
  try {
    while stmt.step() {
      let c = self.row_to_claim_header(stmt, false)
      if Store::can_user_access_claim(user, c) {
        all_visible.push(c)
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_claims failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let month_prefix = current_month_prefix()
  let mut pending_my_approval = 0
  let mut pending_payout_count = 0
  let mut pending_payout_amount = 0.0
  let mut month_total_amount = 0.0
  let mut month_deductible_tax = 0.0
  let mut over_limit_count = 0

  for c in all_visible {
    if c.status == "pending" && c.current_approver_id == user.userid {
      pending_my_approval += 1
    }
    if c.status == "approved" {
      pending_payout_count += 1
      pending_payout_amount = round_money(
        pending_payout_amount + c.net_payout_amount,
      )
    }
    if c.has_over_limit && c.status != "rejected" {
      over_limit_count += 1
    }
    let created_date = format_prc_date(c.created_at)
    if created_date.has_prefix(month_prefix) &&
      c.status != "draft" &&
      c.status != "rejected" {
      month_total_amount = round_money(month_total_amount + c.total_amount)
      month_deductible_tax = round_money(month_deductible_tax + c.deductible_tax)
    }
  }

  let loans = self.list_loans(user)
  let mut unsettled_loan_amount = 0.0
  for l in loans {
    if l.status == "disbursed" && l.remaining_amount > 0.0 {
      unsettled_loan_amount = round_money(
        unsettled_loan_amount + l.remaining_amount,
      )
    }
  }

  let kpi : DashboardKpi = {
    pending_my_approval_count: pending_my_approval,
    pending_payout_count,
    pending_payout_amount,
    month_total_amount,
    month_deductible_tax,
    over_limit_count,
    total_claims: all_visible.length(),
    unsettled_loan_amount,
  }

  let kw = keyword.trim().to_owned().to_lower()
  let filtered : Array[ExpenseClaim] = []
  for c in all_visible {
    if scope == "mine" && c.applicant_id != user.userid {
      continue
    }
    if scope == "to_approve" &&
      !(c.status == "pending" && c.current_approver_id == user.userid) {
      continue
    }
    if status_filter != "" && status_filter != "all" {
      if status_filter == "over_limit" {
        if !c.has_over_limit {
          continue
        }
      } else if c.status != status_filter {
        continue
      }
    }
    if only_over_limit && !c.has_over_limit {
      continue
    }
    if budget_id != "" && c.budget_id != Some(budget_id) {
      continue
    }
    if category != "" && category != "all" {
      let mut has_cat = false
      for it in c.items {
        if it.category == category {
          has_cat = true
          break
        }
      }
      if !has_cat {
        continue
      }
    }
    if kw != "" {
      let mut matched = c.claim_no.to_lower().contains(kw) ||
        c.title.to_lower().contains(kw) ||
        c.applicant_name.to_lower().contains(kw) ||
        c.department.to_lower().contains(kw) ||
        c.budget_name.to_lower().contains(kw) ||
        c.bank_receipt_no.to_lower().contains(kw)
      if !matched {
        for it in c.items {
          if it.description.to_lower().contains(kw) ||
            it.invoice_no.to_lower().contains(kw) {
            matched = true
            break
          }
        }
      }
      if !matched {
        continue
      }
    }
    filtered.push(c)
  }

  (filtered, kpi)
}

// ============================================================
// Finance Payout Batches (财务批次打款中心)
// ============================================================

///|
pub fn Store::create_payout_batch(
  self : Store,
  batch_id : String,
  actor : AuthUser,
  title : String,
  bank_receipt_no : String,
  note : String,
  claim_ids : Array[String],
) -> (PayoutBatch, Array[ExpenseClaim]) raise @plugin_kit.ApiFail {
  if !actor.can_payout() {
    raise @plugin_kit.Forbidden("仅财务打款员或管理员可创建打款批次")
  }
  let clean_ids : Array[String] = []
  for cid in claim_ids {
    let t = cid.trim().to_owned()
    if t != "" && !clean_ids.contains(t) {
      clean_ids.push(t)
    }
  }
  if clean_ids.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_CLAIMS", "请至少勾选一张已批准的报销单")
  }
  let receipt = bank_receipt_no.trim().to_owned()
  if receipt == "" {
    raise @plugin_kit.BadRequest("RECEIPT_REQUIRED", "请录入银行回单号或付款凭证号")
  }

  let now = @plugin_kit.now_ms()
  let paid_claims : Array[ExpenseClaim] = []
  let mut batch_no = ""

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let mut total_net = 0.0
    let target_claims : Array[ExpenseClaim] = []
    for cid in clean_ids {
      match self.get_claim(cid) {
        None => raise @plugin_kit.NotFound("报销单 \{cid} 不存在")
        Some(c) => {
          if c.status != "approved" {
            raise @plugin_kit.Conflict(
              "INVALID_CLAIM_STATE",
              "报销单 \{c.claim_no} 当前状态不是「已批准待打款」，无法合并打款",
            )
          }
          total_net = round_money(total_net + c.net_payout_amount)
          target_claims.push(c)
        }
      }
    }

    batch_no = self.next_seq_no("payout_batches", "batch_no", "FK")
    let clean_title = if title.trim().to_owned() != "" {
      title.trim().to_owned()
    } else {
      "\{today_iso_date(now_ms=now)} 财务批量打款（\{target_claims.length()} 笔）"
    }

    let bstmt = prepare_stmt(
      self.conn,
      "INSERT INTO payout_batches (id, batch_no, title, bank_receipt_no, total_amount, claim_count, payer_id, payer_name, note, paid_at, created_at) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
    )
    bind_str(bstmt, 1, batch_id)
    bind_str(bstmt, 2, batch_no)
    bind_str(bstmt, 3, clean_title)
    bind_str(bstmt, 4, receipt)
    bind_double(bstmt, 5, total_net)
    bind_int(bstmt, 6, target_claims.length())
    bind_int(bstmt, 7, actor.userid)
    bind_str(bstmt, 8, actor.nickname)
    bind_str(bstmt, 9, note.trim().to_owned())
    bind_int64(bstmt, 10, now)
    step_and_finalize(bstmt)

    for idx, c in target_claims {
      let ustmt = prepare_stmt(
        self.conn,
        "UPDATE expense_claims SET status = 'paid', payout_batch_id = ?1, bank_receipt_no = ?2, paid_at = ?3, paid_by = ?4, updated_at = ?3 WHERE id = ?5",
      )
      bind_str(ustmt, 1, batch_id)
      bind_str(ustmt, 2, receipt)
      bind_int64(ustmt, 3, now)
      bind_int(ustmt, 4, actor.userid)
      bind_str(ustmt, 5, c.id)
      step_and_finalize(ustmt)

      self.insert_approval_log(
        "\{batch_id}-ap-\{idx}",
        c.id,
        c.approvers.length(),
        actor.userid,
        actor.nickname,
        "pay",
        "打款批次 \{batch_no} 已核销打款，银行回单号：\{receipt}",
        None,
        "",
        now,
      )
      if c.loan_id is Some(lid) {
        self.recalc_loan_offset(lid)
      }
    }

    exec_sql(self.conn, "COMMIT")
    for c in target_claims {
      if self.get_claim(c.id) is Some(updated) {
        paid_claims.push(updated)
      }
    }
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let batches = self.list_payout_batches()
  for b in batches {
    if b.id == batch_id {
      return (b, paid_claims)
    }
  }
  raise @plugin_kit.Internal("Payout batch created but not found")
}

///|
pub fn Store::list_payout_batches(
  self : Store,
) -> Array[PayoutBatch] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, batch_no, title, bank_receipt_no, total_amount, claim_count, payer_id, payer_name, note, paid_at, created_at FROM payout_batches ORDER BY paid_at DESC",
  )
  let out : Array[PayoutBatch] = []
  try {
    while stmt.step() {
      let bid = col_str(stmt, 0)
      let cstmt = prepare_stmt(
        self.conn,
        "SELECT claim_no FROM expense_claims WHERE payout_batch_id = ?1 ORDER BY claim_no ASC",
      )
      bind_str(cstmt, 1, bid)
      let nos : Array[String] = []
      while (cstmt.step() catch { _ => false }) {
        nos.push(col_str(cstmt, 0))
      }
      cstmt.finalize() catch { _ => () }
      out.push({
        id: bid,
        batch_no: col_str(stmt, 1),
        title: col_str(stmt, 2),
        bank_receipt_no: col_str(stmt, 3),
        total_amount: col_double(stmt, 4),
        claim_count: col_int(stmt, 5),
        payer_id: col_int(stmt, 6),
        payer_name: col_str(stmt, 7),
        note: col_str(stmt, 8),
        paid_at: col_int64(stmt, 9),
        created_at: col_int64(stmt, 10),
        claim_nos: nos,
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_payout_batches failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Count pending badge items for a user:
/// - Claims waiting for this user's approval (`status = 'pending' AND current_approver_id = uid`)
/// - Loans waiting for this user's approval (`status = 'pending' AND approver_id = uid`)
/// - If finance/admin: approved claims awaiting payout + approved loans awaiting disbursement
pub fn Store::count_user_badge(
  self : Store,
  userid : Int32,
  is_finance_or_admin : Bool,
) -> Int32 raise @plugin_kit.ApiFail {
  let mut total = 0
  let s1 = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM expense_claims WHERE status = 'pending' AND current_approver_id = ?1",
  )
  bind_int(s1, 1, userid)
  if (s1.step() catch { _ => false }) {
    total += col_int(s1, 0)
  }
  s1.finalize() catch { _ => () }

  let s2 = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM advance_loans WHERE status = 'pending' AND approver_id = ?1",
  )
  bind_int(s2, 1, userid)
  if (s2.step() catch { _ => false }) {
    total += col_int(s2, 0)
  }
  s2.finalize() catch { _ => () }

  if is_finance_or_admin {
    let s3 = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM expense_claims WHERE status = 'approved'",
    )
    if (s3.step() catch { _ => false }) {
      total += col_int(s3, 0)
    }
    s3.finalize() catch { _ => () }

    let s4 = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM advance_loans WHERE status = 'approved'",
    )
    if (s4.step() catch { _ => false }) {
      total += col_int(s4, 0)
    }
    s4.finalize() catch { _ => () }
  }
  total
}

///|
pub fn Store::get_badge_relevant_user_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let ids : Array[Int32] = []
  let q1 = prepare_stmt(
    self.conn,
    "SELECT DISTINCT current_approver_id FROM expense_claims WHERE current_approver_id > 0",
  )
  while (q1.step() catch { _ => false }) {
    let uid = col_int(q1, 0)
    if uid > 0 && !ids.contains(uid) {
      ids.push(uid)
    }
  }
  q1.finalize() catch { _ => () }

  let q2 = prepare_stmt(
    self.conn,
    "SELECT DISTINCT approver_id FROM advance_loans WHERE approver_id > 0",
  )
  while (q2.step() catch { _ => false }) {
    let uid = col_int(q2, 0)
    if uid > 0 && !ids.contains(uid) {
      ids.push(uid)
    }
  }
  q2.finalize() catch { _ => () }
  ids
}
