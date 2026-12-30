///|
/// SQLite WAL persistence layer for DooTask Contracts (100% compatible with v0.1.0 schema).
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
    @sqlite3.Text(s) => Some(s)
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
fn col_opt_int(stmt : @sqlite3.Statement, index : Int32) -> Int32? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => Some(i.to_int())
    @sqlite3.Real(d) => Some(d.to_int())
    @sqlite3.Text(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int(t) catch { _ => return None })
      }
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
fn col_opt_double(stmt : @sqlite3.Statement, index : Int32) -> Double? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Real(d) => Some(d)
    @sqlite3.Integer(i) => Some(i.to_double())
    @sqlite3.Text(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_double(t) catch { _ => return None })
      }
    }
    _ => None
  }
}

///|
fn bind_opt_str(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : String?,
) -> Unit {
  match val {
    Some(s) => stmt.bind(index~, @sqlite3.Text(s)) catch { _ => () }
    None => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
  }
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
fn bind_opt_double(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : Double?,
) -> Unit {
  match val {
    Some(d) => stmt.bind(index~, @sqlite3.Real(d)) catch { _ => () }
    None => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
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
  store.ensure_defaults()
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
pub fn Store::journal_mode(self : Store) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("PRAGMA journal_mode") catch {
    e => raise @plugin_kit.Internal("journal_mode prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("journal_mode step: \{@debug.to_string(e)}")
  }
  if has {
    col_str(stmt, 0)
  } else {
    ""
  }
}

///|
fn Store::random_hex_sync(
  self : Store,
  num_bytes : Int32,
) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT lower(hex(randomblob(?1)))") catch {
    e => raise @plugin_kit.Internal("random_hex prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, num_bytes.to_int64()) catch {
    e => raise @plugin_kit.Internal("random_hex bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("random_hex step: \{@debug.to_string(e)}")
  }
  if has {
    col_str(stmt, 0)
  } else {
    "0000000000000000"
  }
}

///|
fn Store::with_immediate_tx(
  self : Store,
  body : () -> Unit raise @plugin_kit.ApiFail,
) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  errdefer {
    exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
  }
  body()
  exec_sql(self.conn, "COMMIT;")
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS contracts (
    #|  id TEXT PRIMARY KEY,
    #|  contract_no TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  direction TEXT NOT NULL DEFAULT 'receivable',
    #|  category TEXT NOT NULL DEFAULT 'sales',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  counterparty_name TEXT NOT NULL DEFAULT '',
    #|  counterparty_contact TEXT NOT NULL DEFAULT '',
    #|  our_entity TEXT NOT NULL DEFAULT '',
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  total_amount REAL NOT NULL DEFAULT 0,
    #|  sign_date TEXT NOT NULL DEFAULT '',
    #|  start_date TEXT NOT NULL DEFAULT '',
    #|  end_date TEXT,
    #|  auto_renew INTEGER NOT NULL DEFAULT 0,
    #|  remind_days_before INTEGER NOT NULL DEFAULT 30,
    #|  owner_id INTEGER NOT NULL DEFAULT 1,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  cc_user_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  cc_users_json TEXT NOT NULL DEFAULT '[]',
    #|  project_id INTEGER,
    #|  project_name TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  attachments_json TEXT NOT NULL DEFAULT '[]',
    #|  renewed_from_id TEXT,
    #|  renewed_from_no TEXT,
    #|  created_by INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_contracts_status_end
    #|  ON contracts(status, end_date);
    #|CREATE INDEX IF NOT EXISTS idx_contracts_owner
    #|  ON contracts(owner_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_contracts_direction
    #|  ON contracts(direction, status);
    #|CREATE TABLE IF NOT EXISTS payment_plans (
    #|  id TEXT PRIMARY KEY,
    #|  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    #|  stage_name TEXT NOT NULL,
    #|  planned_amount REAL NOT NULL DEFAULT 0,
    #|  planned_date TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  actual_date TEXT,
    #|  actual_amount REAL,
    #|  invoice_status TEXT NOT NULL DEFAULT 'unbilled',
    #|  invoice_no TEXT NOT NULL DEFAULT '',
    #|  voucher_attachments_json TEXT NOT NULL DEFAULT '[]',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_plans_contract
    #|  ON payment_plans(contract_id, sort_order ASC, planned_date ASC);
    #|CREATE INDEX IF NOT EXISTS idx_plans_status_date
    #|  ON payment_plans(status, planned_date ASC);
    #|CREATE TABLE IF NOT EXISTS alert_logs (
    #|  dedup_key TEXT PRIMARY KEY,
    #|  alert_type TEXT NOT NULL,
    #|  contract_id TEXT NOT NULL,
    #|  plan_id TEXT,
    #|  sent_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS uploaded_files (
    #|  id TEXT PRIMARY KEY,
    #|  contract_id TEXT,
    #|  kind TEXT NOT NULL,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
fn Store::ensure_defaults(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO sys_settings (key, value) VALUES ('alert_settings', ?1)",
  ) catch {
    e => raise @plugin_kit.Internal("ensure_defaults: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, default_alert_settings().to_json().stringify()) catch {
    _ => ()
  }
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::count_contracts(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM contracts") catch {
    e => raise @plugin_kit.Internal("count_contracts: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_contracts step: \{@debug.to_string(e)}")
  }
  if has {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::insert_contract_row(
  self : Store,
  id : String,
  contract_no : String,
  title : String,
  direction : String,
  category : String,
  status : String,
  counterparty_name : String,
  counterparty_contact : String,
  our_entity : String,
  currency : String,
  total_amount : Double,
  sign_date : String,
  start_date : String,
  end_date : String?,
  auto_renew : Bool,
  remind_days_before : Int32,
  owner_id : Int32,
  owner_name : String,
  owner_avatar : String,
  cc_user_ids_json : String,
  cc_users_json : String,
  project_id : Int32?,
  project_name : String,
  notes : String,
  attachments_json : String,
  renewed_from_id : String?,
  renewed_from_no : String?,
  created_by : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO contracts (" +
    "id, contract_no, title, direction, category, status, " +
    "counterparty_name, counterparty_contact, our_entity, " +
    "currency, total_amount, sign_date, start_date, end_date, " +
    "auto_renew, remind_days_before, " +
    "owner_id, owner_name, owner_avatar, " +
    "cc_user_ids_json, cc_users_json, " +
    "project_id, project_name, notes, attachments_json, " +
    "renewed_from_id, renewed_from_no, " +
    "created_by, created_at, updated_at" +
    ") VALUES (" +
    "?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16," +
    "?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,?28,?29,?30)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_contract: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, contract_no) catch { _ => () }
  stmt.bind(index=3, title) catch { _ => () }
  stmt.bind(index=4, direction) catch { _ => () }
  stmt.bind(index=5, category) catch { _ => () }
  stmt.bind(index=6, status) catch { _ => () }
  stmt.bind(index=7, counterparty_name) catch { _ => () }
  stmt.bind(index=8, counterparty_contact) catch { _ => () }
  stmt.bind(index=9, our_entity) catch { _ => () }
  stmt.bind(index=10, currency) catch { _ => () }
  stmt.bind(index=11, total_amount) catch { _ => () }
  stmt.bind(index=12, sign_date) catch { _ => () }
  stmt.bind(index=13, start_date) catch { _ => () }
  bind_opt_str(stmt, 14, end_date)
  stmt.bind(index=15, if auto_renew { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=16, remind_days_before.to_int64()) catch { _ => () }
  stmt.bind(index=17, owner_id.to_int64()) catch { _ => () }
  stmt.bind(index=18, owner_name) catch { _ => () }
  stmt.bind(index=19, owner_avatar) catch { _ => () }
  stmt.bind(index=20, cc_user_ids_json) catch { _ => () }
  stmt.bind(index=21, cc_users_json) catch { _ => () }
  bind_opt_int(stmt, 22, project_id)
  stmt.bind(index=23, project_name) catch { _ => () }
  stmt.bind(index=24, notes) catch { _ => () }
  stmt.bind(index=25, attachments_json) catch { _ => () }
  bind_opt_str(stmt, 26, renewed_from_id)
  bind_opt_str(stmt, 27, renewed_from_no)
  stmt.bind(index=28, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=29, created_at) catch { _ => () }
  stmt.bind(index=30, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_contract step: \{@debug.to_string(e)}",
      )
  }
}

///|
fn Store::insert_plan_row(
  self : Store,
  id : String,
  contract_id : String,
  stage_name : String,
  planned_amount : Double,
  planned_date : String,
  status : String,
  actual_date : String?,
  actual_amount : Double?,
  invoice_status : String,
  invoice_no : String,
  voucher_attachments_json : String,
  notes : String,
  sort_order : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO payment_plans (" +
    "id, contract_id, stage_name, planned_amount, planned_date, " +
    "status, actual_date, actual_amount, " +
    "invoice_status, invoice_no, voucher_attachments_json, notes, " +
    "sort_order, created_at, updated_at" +
    ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_plan: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, contract_id) catch { _ => () }
  stmt.bind(index=3, stage_name) catch { _ => () }
  stmt.bind(index=4, planned_amount) catch { _ => () }
  stmt.bind(index=5, planned_date) catch { _ => () }
  stmt.bind(index=6, status) catch { _ => () }
  bind_opt_str(stmt, 7, actual_date)
  bind_opt_double(stmt, 8, actual_amount)
  stmt.bind(index=9, invoice_status) catch { _ => () }
  stmt.bind(index=10, invoice_no) catch { _ => () }
  stmt.bind(index=11, voucher_attachments_json) catch { _ => () }
  stmt.bind(index=12, notes) catch { _ => () }
  stmt.bind(index=13, sort_order.to_int64()) catch { _ => () }
  stmt.bind(index=14, created_at) catch { _ => () }
  stmt.bind(index=15, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_plan step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_contracts() > 0 {
    return
  }
  let today = today_iso_date()
  let year = today[:4].to_owned()
  let now_iso = @plugin_kit.now_iso()

  self.with_immediate_tx(() => {
    if self.count_contracts() > 0 {
      return
    }
    // 1. 客户年度软件服务收款合同
    self.insert_contract_row(
      "ctr_demo_001",
      "HT-\{year}-001",
      "星辰科技年度 SaaS 订阅与定制运维服务合同",
      "receivable",
      "maintenance",
      "active",
      "星辰智能科技有限公司",
      "林晨 138-0013-8001",
      "本公司（信息技术有限公司）",
      "CNY",
      360000.0,
      add_days_to_iso_date(today, -345),
      add_days_to_iso_date(today, -343),
      Some(add_days_to_iso_date(today, 22)),
      true,
      30,
      1,
      "张明（商务）",
      "",
      "[]",
      "[]",
      None,
      "",
      "包含企业版 200 席位年度授权、7×12 专属运维及两次季度定制升级；到期前 30 天启动续签商务谈判。",
      "[]",
      None,
      None,
      1,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_001_1",
      "ctr_demo_001",
      "第 1 期 30% 签约首付款",
      108000.0,
      add_days_to_iso_date(today, -335),
      "paid",
      Some(add_days_to_iso_date(today, -336)),
      Some(108000.0),
      "billed",
      "FP-20260118-001",
      "[]",
      "对公转账已到账，专票已寄出",
      1,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_001_2",
      "ctr_demo_001",
      "第 2 期 40% 中期验收款",
      144000.0,
      add_days_to_iso_date(today, -6),
      "pending",
      None,
      None,
      "billed",
      "FP-20260812-019",
      "[]",
      "已开具 6% 增值税专票，待客户财务走付款审批",
      2,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_001_3",
      "ctr_demo_001",
      "第 3 期 30% 年度尾款",
      108000.0,
      add_days_to_iso_date(today, 20),
      "pending",
      None,
      None,
      "unbilled",
      "",
      "[]",
      "年度服务验收通过后 10 个工作日内结算",
      3,
      now_iso,
      now_iso,
    )

    // 2. 云主机与域名续费付款合同
    self.insert_contract_row(
      "ctr_demo_002",
      "HT-\{year}-002",
      "阿里云生产集群 ECS/RDS 与企业域名年度续费协议",
      "payable",
      "cloud_saas",
      "active",
      "阿里云计算有限公司",
      "王磊（企业客户经理）",
      "本公司（信息技术有限公司）",
      "CNY",
      84000.0,
      add_days_to_iso_date(today, -352),
      add_days_to_iso_date(today, -351),
      Some(add_days_to_iso_date(today, 14)),
      true,
      30,
      1,
      "李强（运维）",
      "",
      "[]",
      "[]",
      None,
      "",
      "含华东2区 6 台生产节点、主备 RDS 及 3 个核心域名 SSL 证书，务必提前 15 天完成续费审批避免停服。",
      "[]",
      None,
      None,
      1,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_002_1",
      "ctr_demo_002",
      "上半年云资源预充值",
      42000.0,
      add_days_to_iso_date(today, -345),
      "paid",
      Some(add_days_to_iso_date(today, -346)),
      Some(42000.0),
      "billed",
      "ALI-2026-8821",
      "[]",
      "已入账并归档电子发票",
      1,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_002_2",
      "ctr_demo_002",
      "下半年扩容及续费预付款",
      42000.0,
      add_days_to_iso_date(today, 10),
      "pending",
      None,
      None,
      "unbilled",
      "",
      "[]",
      "待运维确认新年度规格后发起付款",
      2,
      now_iso,
      now_iso,
    )

    // 3. 办公室租赁付款合同
    self.insert_contract_row(
      "ctr_demo_003",
      "HT-\{year}-003",
      "研发中心 B 座 6 层办公室租赁合同",
      "payable",
      "lease_admin",
      "active",
      "海淀科技园区物业管理有限公司",
      "陈静 010-8288-6600",
      "本公司（信息技术有限公司）",
      "CNY",
      480000.0,
      add_days_to_iso_date(today, -200),
      add_days_to_iso_date(today, -195),
      Some(add_days_to_iso_date(today, 170)),
      false,
      45,
      1,
      "周敏（行政）",
      "",
      "[]",
      "[]",
      None,
      "",
      "建筑面积 420㎡，押二付三，免租期 15 天；续租需提前 45 天书面通知物业方。",
      "[]",
      None,
      None,
      1,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_003_1",
      "ctr_demo_003",
      "第 1 季度租金",
      120000.0,
      add_days_to_iso_date(today, -190),
      "paid",
      Some(add_days_to_iso_date(today, -191)),
      Some(120000.0),
      "billed",
      "WY-2026-Q1",
      "[]",
      "",
      1,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_003_2",
      "ctr_demo_003",
      "第 2 季度租金",
      120000.0,
      add_days_to_iso_date(today, -100),
      "paid",
      Some(add_days_to_iso_date(today, -101)),
      Some(120000.0),
      "billed",
      "WY-2026-Q2",
      "[]",
      "",
      2,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_003_3",
      "ctr_demo_003",
      "第 3 季度租金",
      120000.0,
      add_days_to_iso_date(today, -5),
      "pending",
      None,
      None,
      "unbilled",
      "",
      "[]",
      "已收到物业缴费通知单，待财务打款",
      3,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_003_4",
      "ctr_demo_003",
      "第 4 季度租金",
      120000.0,
      add_days_to_iso_date(today, 85),
      "pending",
      None,
      None,
      "unbilled",
      "",
      "[]",
      "",
      4,
      now_iso,
      now_iso,
    )

    // 4. 客户项目交付收款合同
    self.insert_contract_row(
      "ctr_demo_004",
      "HT-\{year}-004",
      "云帆互联企业级数据中台一期开发合同",
      "receivable",
      "sales",
      "active",
      "云帆互联科技股份有限公司",
      "王雪 139-1024-8899",
      "本公司（信息技术有限公司）",
      "CNY",
      620000.0,
      add_days_to_iso_date(today, -120),
      add_days_to_iso_date(today, -118),
      Some(add_days_to_iso_date(today, 120)),
      false,
      30,
      1,
      "张明（商务）",
      "",
      "[]",
      "[]",
      None,
      "",
      "交付范围：统一指标口径库、BI 驾驶舱与权限中台，质保期 12 个月。",
      "[]",
      None,
      None,
      1,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_004_1",
      "ctr_demo_004",
      "第 1 期 40% 启动款",
      248000.0,
      add_days_to_iso_date(today, -110),
      "paid",
      Some(add_days_to_iso_date(today, -112)),
      Some(248000.0),
      "billed",
      "FP-20260402-008",
      "[]",
      "",
      1,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_004_2",
      "ctr_demo_004",
      "第 2 期 40% 上线验收款",
      248000.0,
      add_days_to_iso_date(today, -20),
      "paid",
      Some(add_days_to_iso_date(today, -18)),
      Some(248000.0),
      "billed",
      "FP-20260715-032",
      "[]",
      "",
      2,
      now_iso,
      now_iso,
    )
    self.insert_plan_row(
      "pln_demo_004_3",
      "ctr_demo_004",
      "第 3 期 20% 质保尾款",
      124000.0,
      add_days_to_iso_date(today, 45),
      "pending",
      None,
      None,
      "unbilled",
      "",
      "[]",
      "",
      3,
      now_iso,
      now_iso,
    )

    // 5. 框架保密协议 NDA
    self.insert_contract_row(
      "ctr_demo_005",
      "HT-\{year}-005",
      "华泰数科双向保密协议与战略合作框架（NDA）",
      "framework",
      "nda",
      "active",
      "华泰数字科技有限公司",
      "刘洋（法务部）",
      "本公司（信息技术有限公司）",
      "CNY",
      0.0,
      add_days_to_iso_date(today, -60),
      add_days_to_iso_date(today, -60),
      Some(add_days_to_iso_date(today, 670)),
      false,
      30,
      1,
      "周敏（行政）",
      "",
      "[]",
      "[]",
      None,
      "",
      "双方技术架构资料、客户名单与报价信息保密期限 2 年，无直接金额结算条款。",
      "[]",
      None,
      None,
      1,
      now_iso,
      now_iso,
    )

    self.set_setting("contract_seq_\{year}", "5")
  })
}

// ---- Settings & Sequences ----

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT value FROM sys_settings WHERE key = ?1") catch {
    e => raise @plugin_kit.Internal("get_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_setting step: \{@debug.to_string(e)}")
  }
  if has {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR REPLACE INTO sys_settings (key, value) VALUES (?1, ?2)",
  ) catch {
    e => raise @plugin_kit.Internal("set_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  stmt.bind(index=2, value) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("set_setting step: \{@debug.to_string(e)}")
  }
}

///|
fn sort_tiers_desc(raw : Array[Int32]) -> Array[Int32] {
  let uniq : Array[Int32] = []
  for t in raw {
    let clamped = if t < 1 { 1 } else if t > 365 { 365 } else { t }
    if !uniq.contains(clamped) {
      uniq.push(clamped)
    }
  }
  uniq.sort_by((a, b) => b - a)
  if uniq.is_empty() {
    [30, 15, 7]
  } else {
    uniq
  }
}

///|
pub fn Store::get_alert_settings(
  self : Store,
) -> AlertSettings raise @plugin_kit.ApiFail {
  let raw = match self.get_setting("alert_settings") {
    Some(v) => v
    None => return default_alert_settings()
  }
  let parsed = @json.parse(raw) catch { _ => return default_alert_settings() }
  match parsed {
    Object(m) => {
      let def = default_alert_settings()
      let raw_remind = json_int(m, "defaultRemindDays", def.default_remind_days)
      let remind = if raw_remind < 1 {
        1
      } else if raw_remind > 365 {
        365
      } else {
        raw_remind
      }
      let tiers : Array[Int32] = match m.get("tiers") {
        Some(arr) => {
          let parsed_tiers = parse_int_array_value(arr)
          if parsed_tiers.is_empty() {
            def.tiers
          } else {
            sort_tiers_desc(parsed_tiers)
          }
        }
        None => def.tiers
      }
      {
        enabled: json_bool(m, "enabled", def.enabled),
        expiry_alerts_enabled: json_bool(
          m,
          "expiryAlertsEnabled",
          def.expiry_alerts_enabled,
        ),
        overdue_alerts_enabled: json_bool(
          m,
          "overdueAlertsEnabled",
          def.overdue_alerts_enabled,
        ),
        default_remind_days: remind,
        tiers,
      }
    }
    _ => default_alert_settings()
  }
}

///|
pub fn Store::update_alert_settings(
  self : Store,
  body : Map[String, Json],
) -> AlertSettings raise @plugin_kit.ApiFail {
  let cur = self.get_alert_settings()
  let enabled = if body.contains("enabled") {
    json_bool(body, "enabled", cur.enabled)
  } else {
    cur.enabled
  }
  let expiry_alerts_enabled = if body.contains("expiryAlertsEnabled") {
    json_bool(body, "expiryAlertsEnabled", cur.expiry_alerts_enabled)
  } else {
    cur.expiry_alerts_enabled
  }
  let overdue_alerts_enabled = if body.contains("overdueAlertsEnabled") {
    json_bool(body, "overdueAlertsEnabled", cur.overdue_alerts_enabled)
  } else {
    cur.overdue_alerts_enabled
  }
  let default_remind_days = if body.contains("defaultRemindDays") {
    let raw = json_int(body, "defaultRemindDays", cur.default_remind_days)
    if raw < 1 {
      1
    } else if raw > 365 {
      365
    } else {
      raw
    }
  } else {
    cur.default_remind_days
  }
  let tiers = match body.get("tiers") {
    Some(arr) => {
      let parsed = parse_int_array_value(arr)
      if parsed.is_empty() {
        raise @plugin_kit.BadRequest(
          "VALIDATION_ERROR",
          "提醒梯度至少需要一个有效天数",
        )
      }
      sort_tiers_desc(parsed)
    }
    None => cur.tiers
  }
  let next : AlertSettings = {
    enabled,
    expiry_alerts_enabled,
    overdue_alerts_enabled,
    default_remind_days,
    tiers,
  }
  self.set_setting("alert_settings", next.to_json().stringify())
  next
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let raw = match self.get_setting("bot_config") {
    Some(v) => v
    None => return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  let parsed = @json.parse(raw) catch {
    _ => return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  match parsed {
    Object(m) => {
      let uid = json_opt_int(m, "userid")
      let valid_uid = match uid {
        Some(n) if n > 0 => Some(n)
        _ => None
      }
      let name = json_str(m, "name", DEFAULT_BOT_NAME).trim().to_owned()
      {
        userid: valid_uid,
        token: json_str(m, "token", ""),
        name: if name == "" { DEFAULT_BOT_NAME } else { name },
      }
    }
    _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_setting("bot_config", cfg.to_json().stringify())
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  match self.get_setting("known_admin_ids") {
    Some(raw) => parse_int_array_json(raw)
    None => []
  }
}

///|
pub fn Store::record_known_admin_user(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let list = self.get_known_admin_ids()
  if list.contains(userid) {
    return
  }
  list.push(userid)
  let arr = Json::array(list.map(id => Json::number(id.to_double())))
  self.set_setting("known_admin_ids", arr.stringify())
}

///|
fn pad3(n : Int32) -> String {
  let s = n.to_string()
  if s.length() == 1 {
    "00" + s
  } else if s.length() == 2 {
    "0" + s
  } else {
    s
  }
}

///|
pub fn Store::contract_no_exists(
  self : Store,
  contract_no : String,
  exclude_id~ : String = "",
) -> Bool raise @plugin_kit.ApiFail {
  let sql = if exclude_id == "" {
    "SELECT 1 FROM contracts WHERE contract_no = ?1 LIMIT 1"
  } else {
    "SELECT 1 FROM contracts WHERE contract_no = ?1 AND id != ?2 LIMIT 1"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("contract_no_exists: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, contract_no) catch { _ => () }
  if exclude_id != "" {
    stmt.bind(index=2, exclude_id) catch { _ => () }
  }
  stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "contract_no_exists step: \{@debug.to_string(e)}",
      )
  }
}

///|
pub fn Store::next_contract_no(
  self : Store,
  year~ : String = "",
) -> String raise @plugin_kit.ApiFail {
  let y = if year.trim().to_owned() != "" {
    year.trim().to_owned()
  } else {
    today_iso_date()[:4].to_owned()
  }
  let key = "contract_seq_\{y}"
  let mut seq : Int32 = match self.get_setting(key) {
    Some(v) => {
      let cur = @string.parse_int(v.trim().to_owned()) catch { _ => 0 }
      if cur < 0 { 1 } else { cur + 1 }
    }
    None => 1
  }
  while true {
    let candidate = "HT-\{y}-\{pad3(seq)}"
    if !self.contract_no_exists(candidate) {
      self.set_setting(key, seq.to_string())
      return candidate
    }
    seq += 1
  }
  "HT-\{y}-001"
}

// ---- Row Mappers ----

///|
const PLAN_SELECT_COLS : String = "id, contract_id, stage_name, planned_amount, planned_date, status, actual_date, actual_amount, invoice_status, invoice_no, voucher_attachments_json, notes, sort_order, created_at, updated_at"

///|
const CONTRACT_SELECT_COLS : String = "id, contract_no, title, direction, category, status, counterparty_name, counterparty_contact, our_entity, currency, total_amount, sign_date, start_date, end_date, auto_renew, remind_days_before, owner_id, owner_name, owner_avatar, cc_user_ids_json, cc_users_json, project_id, project_name, notes, attachments_json, renewed_from_id, renewed_from_no, created_by, created_at, updated_at"

///|
fn map_plan_row(stmt : @sqlite3.Statement, today : String) -> PaymentPlan {
  let status = col_str(stmt, 5)
  let planned_date = col_str(stmt, 4)
  let (effective_status, days_overdue) = compute_plan_status(
    status,
    planned_date,
    today,
  )
  let actual_amount = match col_opt_double(stmt, 7) {
    Some(v) => Some(round_money(v))
    None => None
  }
  {
    id: col_str(stmt, 0),
    contract_id: col_str(stmt, 1),
    stage_name: col_str(stmt, 2),
    planned_amount: round_money(col_double(stmt, 3)),
    planned_date,
    status,
    effective_status,
    days_overdue,
    actual_date: col_opt_str(stmt, 6),
    actual_amount,
    invoice_status: col_str(stmt, 8),
    invoice_no: col_str(stmt, 9),
    voucher_attachments: parse_file_refs_json(col_str(stmt, 10)),
    notes: col_str(stmt, 11),
    sort_order: col_int(stmt, 12),
    created_at: col_str(stmt, 13),
    updated_at: col_str(stmt, 14),
  }
}

///|
fn map_contract_row(
  stmt : @sqlite3.Statement,
  plans : Array[PaymentPlan],
  today : String,
  include_plans : Bool,
) -> Contract {
  let status = col_str(stmt, 5)
  let total_amount = round_money(col_double(stmt, 10))
  let end_date = col_opt_str(stmt, 13)
  let remind_days_before = col_int(stmt, 15)
  let metrics = compute_contract_metrics(
    status,
    total_amount,
    end_date,
    remind_days_before,
    plans,
    today,
  )
  {
    id: col_str(stmt, 0),
    contract_no: col_str(stmt, 1),
    title: col_str(stmt, 2),
    direction: col_str(stmt, 3),
    category: col_str(stmt, 4),
    status,
    counterparty_name: col_str(stmt, 6),
    counterparty_contact: col_str(stmt, 7),
    our_entity: col_str(stmt, 8),
    currency: col_str(stmt, 9),
    total_amount,
    sign_date: col_str(stmt, 11),
    start_date: col_str(stmt, 12),
    end_date,
    auto_renew: col_int(stmt, 14) != 0,
    remind_days_before,
    owner_id: col_int(stmt, 16),
    owner_name: col_str(stmt, 17),
    owner_avatar: col_str(stmt, 18),
    cc_user_ids: parse_int_array_json(col_str(stmt, 19)),
    cc_users: parse_user_lites_json(col_str(stmt, 20)),
    project_id: col_opt_int(stmt, 21),
    project_name: col_str(stmt, 22),
    notes: col_str(stmt, 23),
    attachments: parse_file_refs_json(col_str(stmt, 24)),
    renewed_from_id: col_opt_str(stmt, 25),
    renewed_from_no: col_opt_str(stmt, 26),
    created_by: col_int(stmt, 27),
    created_at: col_str(stmt, 28),
    updated_at: col_str(stmt, 29),
    metrics,
    plans: if include_plans { Some(plans) } else { None },
  }
}

///|
fn Store::load_plans_grouped(
  self : Store,
  today : String,
) -> Map[String, Array[PaymentPlan]] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{PLAN_SELECT_COLS} FROM payment_plans ORDER BY sort_order ASC, planned_date ASC, created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("load_plans_grouped: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let grouped : Map[String, Array[PaymentPlan]] = Map([])
  while (stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "load_plans_grouped step: \{@debug.to_string(e)}",
      )
  }) {
    let plan = map_plan_row(stmt, today)
    match grouped.get(plan.contract_id) {
      Some(list) => list.push(plan)
      None => grouped[plan.contract_id] = [plan]
    }
  }
  grouped
}

///|
pub fn Store::list_all_contracts_raw(
  self : Store,
  today~ : String = "",
) -> Array[Contract] raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let plans_map = self.load_plans_grouped(t)
  let stmt = self.conn.prepare(
    "SELECT \{CONTRACT_SELECT_COLS} FROM contracts ORDER BY updated_at DESC, created_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_all_contracts: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[Contract] = []
  while (stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "list_all_contracts step: \{@debug.to_string(e)}",
      )
  }) {
    let cid = col_str(stmt, 0)
    let plans = plans_map.get(cid).unwrap_or([])
    out.push(map_contract_row(stmt, plans, t, true))
  }
  out
}

///|
pub fn Store::filter_contracts_for_user(
  self : Store,
  user : AuthUser,
  direction~ : String = "all",
  status~ : String = "all",
  category~ : String = "all",
  keyword~ : String = "",
  expiring_days~ : Int32 = 30,
  today~ : String = "",
) -> (Array[Contract], DashboardKpi) raise @plugin_kit.ApiFail {
  let all_raw = self.list_all_contracts_raw(today~)
  let visible : Array[Contract] = []
  for c in all_raw {
    if can_view_contract(user, c) {
      visible.push(c)
    }
  }
  let kpi = compute_dashboard_kpi(visible)
  let kw = keyword.trim().to_owned().to_lower()
  let filtered : Array[Contract] = []
  for c in visible {
    if direction != "" && direction != "all" && c.direction != direction {
      continue
    }
    if category != "" && category != "all" && c.category != category {
      continue
    }
    if status != "" && status != "all" {
      if status == "expiring_soon" {
        let within_days = match c.metrics.days_until_expiry {
          Some(d) => c.status == "active" && d >= 0 && d <= expiring_days
          None => false
        }
        if !within_days && !c.metrics.is_expiring_soon {
          continue
        }
      } else if status == "overdue" {
        if !c.metrics.has_overdue_plan && !c.metrics.is_expired {
          continue
        }
      } else if c.status != status {
        continue
      }
    }
    if kw != "" {
      let hay = (
        c.contract_no +
        " " +
        c.title +
        " " +
        c.counterparty_name +
        " " +
        c.counterparty_contact +
        " " +
        c.our_entity +
        " " +
        c.owner_name +
        " " +
        c.project_name
      ).to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    filtered.push(c)
  }
  (filtered, kpi)
}

///|
pub fn Store::get_contract_by_id(
  self : Store,
  id : String,
  today~ : String = "",
) -> Contract? raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let stmt = self.conn.prepare(
    "SELECT \{CONTRACT_SELECT_COLS} FROM contracts WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_contract: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_contract step: \{@debug.to_string(e)}")
  }
  if !has {
    return None
  }
  let plans = self.list_plans_by_contract(id, today=t)
  Some(map_contract_row(stmt, plans, t, true))
}

///|
fn Store::list_plans_by_contract(
  self : Store,
  contract_id : String,
  today~ : String = "",
) -> Array[PaymentPlan] raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let stmt = self.conn.prepare(
    "SELECT \{PLAN_SELECT_COLS} FROM payment_plans WHERE contract_id = ?1 ORDER BY sort_order ASC, planned_date ASC, created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_plans_by_contract: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, contract_id) catch { _ => () }
  let out : Array[PaymentPlan] = []
  while (stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "list_plans_by_contract step: \{@debug.to_string(e)}",
      )
  }) {
    out.push(map_plan_row(stmt, t))
  }
  out
}

///|
pub fn Store::create_contract(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  resolved_owner_name~ : String = "",
  resolved_owner_avatar~ : String = "",
  resolved_cc_users~ : Array[UserLite] = [],
) -> Contract raise @plugin_kit.ApiFail {
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" || title.length() > 200 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写合同名称")
  }
  let counterparty_name = json_str(body, "counterpartyName", "").trim().to_owned()
  if counterparty_name == "" || counterparty_name.length() > 200 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写相对方名称")
  }
  let direction = json_str(body, "direction", "receivable")
  if !is_valid_direction(direction) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的收付方向")
  }
  let category = json_str(body, "category", "sales")
  if !is_valid_category(category) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的合同分类")
  }
  let status = json_str(body, "status", "active")
  if !is_valid_contract_status(status) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的合同状态")
  }
  let currency = json_str(body, "currency", "CNY")
  if !is_valid_currency(currency) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "不支持的币种")
  }

  let today = today_iso_date()
  let now_iso = @plugin_kit.now_iso()
  let raw_no = json_str(body, "contractNo", "").trim().to_owned()
  if raw_no.length() > 60 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "合同编号过长")
  }

  let raw_total = json_double(body, "totalAmount", 0.0)
  if raw_total < 0.0 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "合同金额不能为负数")
  }
  let total_amount = if direction == "framework" {
    0.0
  } else {
    round_money(raw_total)
  }

  let sign_date = match json_opt_str(body, "signDate") {
    Some(s) => s.trim().to_owned()
    None => today
  }
  let start_date = match json_opt_str(body, "startDate") {
    Some(s) => s.trim().to_owned()
    None => today
  }
  let end_date : String? = match json_opt_str(body, "endDate") {
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
    None => None
  }
  let auto_renew = json_bool(body, "autoRenew", false)
  let raw_remind = json_int(body, "remindDaysBefore", 30)
  let remind_days_before = if raw_remind < 1 {
    1
  } else if raw_remind > 365 {
    365
  } else {
    raw_remind
  }

  let raw_owner_id = json_int(body, "ownerId", actor.userid)
  let owner_id = if raw_owner_id > 0 { raw_owner_id } else { actor.userid }
  let owner_name_raw = json_str(body, "ownerName", "").trim().to_owned()
  let owner_name = if owner_name_raw != "" {
    owner_name_raw
  } else if resolved_owner_name != "" {
    resolved_owner_name
  } else {
    actor.nickname
  }
  let owner_avatar_raw = json_str(body, "ownerAvatar", "")
  let owner_avatar = if owner_avatar_raw != "" {
    owner_avatar_raw
  } else if resolved_owner_avatar != "" {
    resolved_owner_avatar
  } else if owner_id == actor.userid {
    actor.avatar
  } else {
    ""
  }

  let cc_user_ids = match body.get("ccUserIds") {
    Some(arr) => parse_int_array_value(arr)
    None => []
  }
  let cc_users_from_body = match body.get("ccUsers") {
    Some(arr) => parse_user_lites_value(arr)
    None => []
  }
  let cc_users = if !cc_users_from_body.is_empty() {
    cc_users_from_body
  } else {
    resolved_cc_users
  }
  let project_id = match json_opt_int(body, "projectId") {
    Some(pid) if pid > 0 => Some(pid)
    _ => None
  }
  let project_name = json_str(body, "projectName", "").trim().to_owned()
  let counterparty_contact = json_str(body, "counterpartyContact", "")
    .trim()
    .to_owned()
  let our_entity = json_str(body, "ourEntity", "").trim().to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()
  let attachments = match body.get("attachments") {
    Some(arr) => parse_file_refs_value(arr)
    None => []
  }
  let renewed_from_id = match json_opt_str(body, "renewedFromId") {
    Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
    _ => None
  }
  let renewed_from_no = match json_opt_str(body, "renewedFromNo") {
    Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
    _ => None
  }

  // Pre-validate optional initial plans
  let init_plans : Array[(String, Double, String, String, String)] = []
  if body.get("plans") is Some(Array(plan_items)) {
    for item in plan_items {
      if item is Object(pm) {
        let sn = json_str(pm, "stageName", "").trim().to_owned()
        let pd = json_str(pm, "plannedDate", "").trim().to_owned()
        let pa = json_double(pm, "plannedAmount", 0.0)
        let inv = json_str(pm, "invoiceStatus", "unbilled")
        let pn = json_str(pm, "notes", "").trim().to_owned()
        if sn == "" || pd.length() < 8 || pa < 0.0 || !is_valid_invoice_status(inv) {
          raise @plugin_kit.BadRequest(
            "VALIDATION_ERROR",
            "分期收付款计划参数无效",
          )
        }
        init_plans.push((sn, round_money(pa), pd, inv, pn))
      }
    }
  }

  let id = "ctr_\{self.random_hex_sync(8)}"
  let mut final_no = raw_no
  self.with_immediate_tx(() => {
    if final_no != "" {
      if self.contract_no_exists(final_no) {
        raise @plugin_kit.BadRequest(
          "DUPLICATE_CONTRACT_NO",
          "合同编号 \{final_no} 已存在",
        )
      }
    } else {
      final_no = self.next_contract_no()
    }

    let cc_ids_json = Json::array(
      cc_user_ids.map(n => Json::number(n.to_double())),
    ).stringify()
    let cc_users_json = Json::array(cc_users.map(u => u.to_json())).stringify()
    let attachments_json = Json::array(
      attachments.map(f => f.to_json()),
    ).stringify()

    self.insert_contract_row(
      id,
      final_no,
      title,
      direction,
      category,
      status,
      counterparty_name,
      counterparty_contact,
      our_entity,
      currency,
      total_amount,
      sign_date,
      start_date,
      end_date,
      auto_renew,
      remind_days_before,
      owner_id,
      owner_name,
      owner_avatar,
      cc_ids_json,
      cc_users_json,
      project_id,
      project_name,
      notes,
      attachments_json,
      renewed_from_id,
      renewed_from_no,
      actor.userid,
      now_iso,
      now_iso,
    )

    for idx in 0..<init_plans.length() {
      let (sn, pa, pd, inv, pn) = init_plans[idx]
      let pid = "pln_\{self.random_hex_sync(8)}"
      self.insert_plan_row(
        pid,
        id,
        sn,
        pa,
        pd,
        "pending",
        None,
        None,
        inv,
        "",
        "[]",
        pn,
        idx + 1,
        now_iso,
        now_iso,
      )
    }
  })

  match self.get_contract_by_id(id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("Failed to load created contract")
  }
}

///|
pub fn Store::update_contract(
  self : Store,
  id : String,
  patch : Map[String, Json],
) -> Contract? raise @plugin_kit.ApiFail {
  let existing = match self.get_contract_by_id(id) {
    Some(c) => c
    None => return None
  }

  let next_no = match json_opt_str(patch, "contractNo") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.contract_no
  }
  if next_no != existing.contract_no {
    if self.contract_no_exists(next_no, exclude_id=id) {
      raise @plugin_kit.BadRequest(
        "DUPLICATE_CONTRACT_NO",
        "合同编号 \{next_no} 已被其他合同占用",
      )
    }
  }

  let next_title = if patch.contains("title") {
    let t = json_str(patch, "title", "").trim().to_owned()
    if t == "" {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写合同名称")
    }
    t
  } else {
    existing.title
  }

  let next_dir = if patch.contains("direction") {
    let d = json_str(patch, "direction", "")
    if !is_valid_direction(d) {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的收付方向")
    }
    d
  } else {
    existing.direction
  }

  let next_cat = if patch.contains("category") {
    let cat = json_str(patch, "category", "")
    if !is_valid_category(cat) {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的合同分类")
    }
    cat
  } else {
    existing.category
  }

  let next_status = if patch.contains("status") {
    let st = json_str(patch, "status", "")
    if !is_valid_contract_status(st) {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的合同状态")
    }
    st
  } else {
    existing.status
  }

  let next_counterparty = if patch.contains("counterpartyName") {
    let cp = json_str(patch, "counterpartyName", "").trim().to_owned()
    if cp == "" {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写相对方名称")
    }
    cp
  } else {
    existing.counterparty_name
  }

  let next_contact = if patch.contains("counterpartyContact") {
    json_str(patch, "counterpartyContact", "").trim().to_owned()
  } else {
    existing.counterparty_contact
  }

  let next_our_entity = if patch.contains("ourEntity") {
    json_str(patch, "ourEntity", "").trim().to_owned()
  } else {
    existing.our_entity
  }

  let next_currency = if patch.contains("currency") {
    let cur = json_str(patch, "currency", "")
    if !is_valid_currency(cur) {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "不支持的币种")
    }
    cur
  } else {
    existing.currency
  }

  let next_amount = if next_dir == "framework" {
    0.0
  } else if patch.contains("totalAmount") {
    let v = json_double(patch, "totalAmount", existing.total_amount)
    if v < 0.0 {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "合同金额不能为负数")
    }
    round_money(v)
  } else {
    existing.total_amount
  }

  let next_sign = if patch.contains("signDate") {
    json_str(patch, "signDate", existing.sign_date).trim().to_owned()
  } else {
    existing.sign_date
  }
  let next_start = if patch.contains("startDate") {
    json_str(patch, "startDate", existing.start_date).trim().to_owned()
  } else {
    existing.start_date
  }
  let next_end : String? = if patch.contains("endDate") {
    match patch.get("endDate") {
      Some(Null) => None
      Some(String(s)) => {
        let t = s.trim().to_owned()
        if t == "" { None } else { Some(t) }
      }
      _ => existing.end_date
    }
  } else {
    existing.end_date
  }

  let next_auto_renew = if patch.contains("autoRenew") {
    json_bool(patch, "autoRenew", existing.auto_renew)
  } else {
    existing.auto_renew
  }
  let next_remind = if patch.contains("remindDaysBefore") {
    let r = json_int(patch, "remindDaysBefore", existing.remind_days_before)
    if r < 1 { 1 } else if r > 365 { 365 } else { r }
  } else {
    existing.remind_days_before
  }

  let next_owner_id = if patch.contains("ownerId") {
    let oid = json_int(patch, "ownerId", existing.owner_id)
    if oid > 0 { oid } else { existing.owner_id }
  } else {
    existing.owner_id
  }
  let next_owner_name = if patch.contains("ownerName") {
    json_str(patch, "ownerName", existing.owner_name).trim().to_owned()
  } else {
    existing.owner_name
  }
  let next_owner_avatar = if patch.contains("ownerAvatar") {
    json_str(patch, "ownerAvatar", existing.owner_avatar)
  } else {
    existing.owner_avatar
  }

  let next_cc_ids = match patch.get("ccUserIds") {
    Some(arr) => parse_int_array_value(arr)
    None => existing.cc_user_ids
  }
  let next_cc_users = match patch.get("ccUsers") {
    Some(arr) => parse_user_lites_value(arr)
    None => existing.cc_users
  }

  let next_project_id : Int32? = if patch.contains("projectId") {
    match patch.get("projectId") {
      Some(Null) => None
      _ =>
        match json_opt_int(patch, "projectId") {
          Some(pid) if pid > 0 => Some(pid)
          _ => None
        }
    }
  } else {
    existing.project_id
  }
  let next_project_name = if patch.contains("projectName") {
    json_str(patch, "projectName", "").trim().to_owned()
  } else {
    existing.project_name
  }
  let next_notes = if patch.contains("notes") {
    json_str(patch, "notes", "").trim().to_owned()
  } else {
    existing.notes
  }
  let next_attachments = match patch.get("attachments") {
    Some(arr) => parse_file_refs_value(arr)
    None => existing.attachments
  }

  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "UPDATE contracts SET " +
    "contract_no = ?1, title = ?2, direction = ?3, category = ?4, status = ?5, " +
    "counterparty_name = ?6, counterparty_contact = ?7, our_entity = ?8, currency = ?9, total_amount = ?10, " +
    "sign_date = ?11, start_date = ?12, end_date = ?13, auto_renew = ?14, remind_days_before = ?15, " +
    "owner_id = ?16, owner_name = ?17, owner_avatar = ?18, cc_user_ids_json = ?19, cc_users_json = ?20, " +
    "project_id = ?21, project_name = ?22, notes = ?23, attachments_json = ?24, updated_at = ?25 " +
    "WHERE id = ?26",
  ) catch {
    e => raise @plugin_kit.Internal("update_contract: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_no) catch { _ => () }
  stmt.bind(index=2, next_title) catch { _ => () }
  stmt.bind(index=3, next_dir) catch { _ => () }
  stmt.bind(index=4, next_cat) catch { _ => () }
  stmt.bind(index=5, next_status) catch { _ => () }
  stmt.bind(index=6, next_counterparty) catch { _ => () }
  stmt.bind(index=7, next_contact) catch { _ => () }
  stmt.bind(index=8, next_our_entity) catch { _ => () }
  stmt.bind(index=9, next_currency) catch { _ => () }
  stmt.bind(index=10, next_amount) catch { _ => () }
  stmt.bind(index=11, next_sign) catch { _ => () }
  stmt.bind(index=12, next_start) catch { _ => () }
  bind_opt_str(stmt, 13, next_end)
  stmt.bind(index=14, if next_auto_renew { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=15, next_remind.to_int64()) catch { _ => () }
  stmt.bind(index=16, next_owner_id.to_int64()) catch { _ => () }
  stmt.bind(index=17, next_owner_name) catch { _ => () }
  stmt.bind(index=18, next_owner_avatar) catch { _ => () }
  stmt.bind(
    index=19,
    Json::array(next_cc_ids.map(n => Json::number(n.to_double()))).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=20,
    Json::array(next_cc_users.map(u => u.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  bind_opt_int(stmt, 21, next_project_id)
  stmt.bind(index=22, next_project_name) catch { _ => () }
  stmt.bind(index=23, next_notes) catch { _ => () }
  stmt.bind(
    index=24,
    Json::array(next_attachments.map(f => f.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=25, now_iso) catch { _ => () }
  stmt.bind(index=26, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "update_contract step: \{@debug.to_string(e)}",
      )
  }
  self.get_contract_by_id(id)
}

///|
pub fn Store::delete_contract(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM contracts WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_contract: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "delete_contract step: \{@debug.to_string(e)}",
      )
  }
  let ch = self.conn.changes() catch { _ => 0L }
  ch > 0L
}

///|
fn strip_renew_suffix(title : String) -> String {
  if title.has_suffix("（续签）") {
    title[:title.length() - 4].to_owned()
  } else {
    title
  }
}

///|
/// One-click renewal: clone source contract with extended period and initial renewal payment stage.
pub fn Store::renew_contract(
  self : Store,
  source_id : String,
  actor : AuthUser,
  body : Map[String, Json],
  today~ : String = "",
) -> Contract? raise @plugin_kit.ApiFail {
  let source = match self.get_contract_by_id(source_id) {
    Some(c) => c
    None => return None
  }
  let t = if today == "" { today_iso_date() } else { today }
  let (def_start, def_end) = compute_renewal_dates(
    source.start_date,
    source.end_date,
    t,
  )
  let start_date = match json_opt_str(body, "startDate") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => def_start
  }
  let end_date = match json_opt_str(body, "endDate") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => def_end
  }
  let total_amount = if body.contains("totalAmount") {
    let v = json_double(body, "totalAmount", source.total_amount)
    if v < 0.0 { 0.0 } else { round_money(v) }
  } else {
    source.total_amount
  }

  let new_title = "\{strip_renew_suffix(source.title)}（续签）"
  let payload : Map[String, Json] = Map([])
  payload["title"] = Json::string(new_title)
  payload["direction"] = Json::string(source.direction)
  payload["category"] = Json::string(source.category)
  payload["status"] = Json::string("active")
  payload["counterpartyName"] = Json::string(source.counterparty_name)
  payload["counterpartyContact"] = Json::string(source.counterparty_contact)
  payload["ourEntity"] = Json::string(source.our_entity)
  payload["currency"] = Json::string(source.currency)
  payload["totalAmount"] = Json::number(total_amount)
  payload["signDate"] = Json::string(t)
  payload["startDate"] = Json::string(start_date)
  payload["endDate"] = Json::string(end_date)
  payload["autoRenew"] = Json::boolean(source.auto_renew)
  payload["remindDaysBefore"] = Json::number(source.remind_days_before.to_double())
  payload["ownerId"] = Json::number(source.owner_id.to_double())
  payload["ownerName"] = Json::string(source.owner_name)
  payload["ownerAvatar"] = Json::string(source.owner_avatar)
  payload["ccUserIds"] = Json::array(
    source.cc_user_ids.map(n => Json::number(n.to_double())),
  )
  payload["ccUsers"] = Json::array(source.cc_users.map(u => u.to_json()))
  if source.project_id is Some(pid) {
    payload["projectId"] = Json::number(pid.to_double())
  }
  payload["projectName"] = Json::string(source.project_name)
  payload["notes"] = Json::string(source.notes)
  payload["renewedFromId"] = Json::string(source.id)
  payload["renewedFromNo"] = Json::string(source.contract_no)

  if source.direction != "framework" && total_amount > 0.0 {
    let plan_obj : Map[String, Json] = Map([])
    plan_obj["stageName"] = Json::string("续签首期款项")
    plan_obj["plannedAmount"] = Json::number(total_amount)
    plan_obj["plannedDate"] = Json::string(start_date)
    plan_obj["invoiceStatus"] = Json::string("unbilled")
    plan_obj["notes"] = Json::string("由合同 \{source.contract_no} 续签生成")
    payload["plans"] = Json::array([Json::object(plan_obj)])
  }

  Some(self.create_contract(payload, actor))
}

// ---- Payment Plans ----

///|
pub fn Store::get_payment_plan_by_id(
  self : Store,
  plan_id : String,
  today~ : String = "",
) -> PaymentPlan? raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let stmt = self.conn.prepare(
    "SELECT \{PLAN_SELECT_COLS} FROM payment_plans WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_payment_plan: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, plan_id) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_payment_plan step: \{@debug.to_string(e)}")
  }
  if has {
    Some(map_plan_row(stmt, t))
  } else {
    None
  }
}

///|
fn Store::touch_contract_updated_at(
  self : Store,
  contract_id : String,
  now_iso : String,
) -> Unit {
  let stmt = self.conn.prepare(
    "UPDATE contracts SET updated_at = ?1 WHERE id = ?2",
  ) catch {
    _ => return
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now_iso) catch { _ => () }
  stmt.bind(index=2, contract_id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::create_payment_plan(
  self : Store,
  contract_id : String,
  body : Map[String, Json],
) -> PaymentPlan? raise @plugin_kit.ApiFail {
  if self.get_contract_by_id(contract_id) is None {
    return None
  }
  let stage_name = json_str(body, "stageName", "").trim().to_owned()
  if stage_name == "" || stage_name.length() > 120 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写期次名称")
  }
  let planned_date = json_str(body, "plannedDate", "").trim().to_owned()
  if planned_date.length() < 8 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请选择计划日期")
  }
  let planned_amount = json_double(body, "plannedAmount", 0.0)
  if planned_amount < 0.0 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "计划金额不能为负数")
  }
  let invoice_status = json_str(body, "invoiceStatus", "unbilled")
  if !is_valid_invoice_status(invoice_status) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的开票状态")
  }
  let invoice_no = json_str(body, "invoiceNo", "").trim().to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()

  let max_stmt = self.conn.prepare(
    "SELECT COALESCE(MAX(sort_order), 0) FROM payment_plans WHERE contract_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("max_sort_order: \{@debug.to_string(e)}")
  }
  defer (max_stmt.finalize() catch { _ => () })
  max_stmt.bind(index=1, contract_id) catch { _ => () }
  let max_order : Int32 = if (max_stmt.step() catch { _ => false }) {
    col_int(max_stmt, 0)
  } else {
    0
  }
  let sort_order = json_int(body, "sortOrder", max_order + 1)

  let id = "pln_\{self.random_hex_sync(8)}"
  let now_iso = @plugin_kit.now_iso()
  self.insert_plan_row(
    id,
    contract_id,
    stage_name,
    round_money(planned_amount),
    planned_date,
    "pending",
    None,
    None,
    invoice_status,
    invoice_no,
    "[]",
    notes,
    sort_order,
    now_iso,
    now_iso,
  )
  self.touch_contract_updated_at(contract_id, now_iso)
  self.get_payment_plan_by_id(id)
}

///|
pub fn Store::update_payment_plan(
  self : Store,
  plan_id : String,
  patch : Map[String, Json],
) -> PaymentPlan? raise @plugin_kit.ApiFail {
  let existing = match self.get_payment_plan_by_id(plan_id) {
    Some(p) => p
    None => return None
  }

  let next_stage = if patch.contains("stageName") {
    let s = json_str(patch, "stageName", "").trim().to_owned()
    if s == "" {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "期次名称不能为空")
    }
    s
  } else {
    existing.stage_name
  }

  let next_planned_amount = if patch.contains("plannedAmount") {
    let v = json_double(patch, "plannedAmount", existing.planned_amount)
    if v < 0.0 {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "计划金额不能为负数")
    }
    round_money(v)
  } else {
    existing.planned_amount
  }

  let next_planned_date = if patch.contains("plannedDate") {
    let d = json_str(patch, "plannedDate", "").trim().to_owned()
    if d.length() < 8 {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "计划日期无效")
    }
    d
  } else {
    existing.planned_date
  }

  let next_status = if patch.contains("status") {
    let st = json_str(patch, "status", "")
    if !is_valid_plan_status(st) {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的分期状态")
    }
    st
  } else {
    existing.status
  }

  let mut next_actual_date : String? = if patch.contains("actualDate") {
    match patch.get("actualDate") {
      Some(Null) => None
      Some(String(s)) => {
        let t = s.trim().to_owned()
        if t == "" { None } else { Some(t) }
      }
      _ => existing.actual_date
    }
  } else {
    existing.actual_date
  }

  let mut next_actual_amount : Double? = if patch.contains("actualAmount") {
    match patch.get("actualAmount") {
      Some(Null) => None
      _ =>
        match json_opt_double(patch, "actualAmount") {
          Some(v) => {
            if v < 0.0 {
              raise @plugin_kit.BadRequest(
                "VALIDATION_ERROR",
                "实收付金额不能为负数",
              )
            }
            Some(round_money(v))
          }
          None => None
        }
    }
  } else {
    existing.actual_amount
  }

  if next_status == "paid" {
    if next_actual_date is None {
      next_actual_date = Some(today_iso_date())
    }
    if next_actual_amount is None {
      next_actual_amount = Some(next_planned_amount)
    }
  } else if patch.contains("status") && next_status == "pending" {
    next_actual_date = None
    next_actual_amount = None
  }

  let next_invoice_status = if patch.contains("invoiceStatus") {
    let inv = json_str(patch, "invoiceStatus", "")
    if !is_valid_invoice_status(inv) {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的开票状态")
    }
    inv
  } else {
    existing.invoice_status
  }
  let next_invoice_no = if patch.contains("invoiceNo") {
    json_str(patch, "invoiceNo", "").trim().to_owned()
  } else {
    existing.invoice_no
  }
  let next_vouchers = match patch.get("voucherAttachments") {
    Some(arr) => parse_file_refs_value(arr)
    None => existing.voucher_attachments
  }
  let next_notes = if patch.contains("notes") {
    json_str(patch, "notes", "").trim().to_owned()
  } else {
    existing.notes
  }

  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "UPDATE payment_plans SET " +
    "stage_name = ?1, planned_amount = ?2, planned_date = ?3, status = ?4, " +
    "actual_date = ?5, actual_amount = ?6, invoice_status = ?7, invoice_no = ?8, " +
    "voucher_attachments_json = ?9, notes = ?10, updated_at = ?11 WHERE id = ?12",
  ) catch {
    e => raise @plugin_kit.Internal("update_plan: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_stage) catch { _ => () }
  stmt.bind(index=2, next_planned_amount) catch { _ => () }
  stmt.bind(index=3, next_planned_date) catch { _ => () }
  stmt.bind(index=4, next_status) catch { _ => () }
  bind_opt_str(stmt, 5, next_actual_date)
  bind_opt_double(stmt, 6, next_actual_amount)
  stmt.bind(index=7, next_invoice_status) catch { _ => () }
  stmt.bind(index=8, next_invoice_no) catch { _ => () }
  stmt.bind(
    index=9,
    Json::array(next_vouchers.map(f => f.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=10, next_notes) catch { _ => () }
  stmt.bind(index=11, now_iso) catch { _ => () }
  stmt.bind(index=12, plan_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_plan step: \{@debug.to_string(e)}")
  }
  self.touch_contract_updated_at(existing.contract_id, now_iso)
  self.get_payment_plan_by_id(plan_id)
}

///|
pub fn Store::delete_payment_plan(
  self : Store,
  plan_id : String,
) -> String? raise @plugin_kit.ApiFail {
  let existing = match self.get_payment_plan_by_id(plan_id) {
    Some(p) => p
    None => return None
  }
  let stmt = self.conn.prepare("DELETE FROM payment_plans WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_plan: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, plan_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_plan step: \{@debug.to_string(e)}")
  }
  let ch = self.conn.changes() catch { _ => 0L }
  if ch > 0L {
    self.touch_contract_updated_at(existing.contract_id, @plugin_kit.now_iso())
    Some(existing.contract_id)
  } else {
    None
  }
}

///|
fn plan_status_rank(eff : String) -> Int32 {
  if eff == "overdue" {
    0
  } else if eff == "pending" {
    1
  } else {
    2
  }
}

///|
pub fn Store::list_payment_plans_for_user(
  self : Store,
  user : AuthUser,
  direction~ : String = "all",
  status~ : String = "all",
  keyword~ : String = "",
  today~ : String = "",
) -> Array[PaymentPlanWithContract] raise @plugin_kit.ApiFail {
  let contracts = self.list_all_contracts_raw(today~)
  let kw = keyword.trim().to_owned().to_lower()
  let result : Array[PaymentPlanWithContract] = []
  for c in contracts {
    if !can_view_contract(user, c) || c.status == "terminated" {
      continue
    }
    if direction != "" && direction != "all" && c.direction != direction {
      continue
    }
    if c.plans is Some(plans) {
      for p in plans {
        if status != "" && status != "all" && p.effective_status != status {
          continue
        }
        if kw != "" {
          let hay = (
            c.contract_no +
            " " +
            c.title +
            " " +
            c.counterparty_name +
            " " +
            p.stage_name +
            " " +
            p.invoice_no +
            " " +
            c.owner_name
          ).to_lower()
          if !hay.contains(kw) {
            continue
          }
        }
        result.push({
          plan: p,
          contract_no: c.contract_no,
          contract_title: c.title,
          direction: c.direction,
          counterparty_name: c.counterparty_name,
          currency: c.currency,
          owner_id: c.owner_id,
          owner_name: c.owner_name,
        })
      }
    }
  }
  result.sort_by((a, b) => {
    let rd = plan_status_rank(a.plan.effective_status) -
      plan_status_rank(b.plan.effective_status)
    if rd != 0 {
      rd
    } else {
      a.plan.planned_date.compare(b.plan.planned_date)
    }
  })
  result
}

// ---- Alerts & Badges ----

///|
pub fn Store::has_alert_sent(
  self : Store,
  dedup_key : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT 1 FROM alert_logs WHERE dedup_key = ?1 LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("has_alert_sent: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, dedup_key) catch { _ => () }
  stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("has_alert_sent step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::mark_alert_sent(
  self : Store,
  dedup_key : String,
  alert_type : String,
  contract_id : String,
  plan_id~ : String? = None,
  sent_at~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let ts = if sent_at == "" { @plugin_kit.now_iso() } else { sent_at }
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO alert_logs (dedup_key, alert_type, contract_id, plan_id, sent_at) VALUES (?1, ?2, ?3, ?4, ?5)",
  ) catch {
    e => raise @plugin_kit.Internal("mark_alert_sent: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, dedup_key) catch { _ => () }
  stmt.bind(index=2, alert_type) catch { _ => () }
  stmt.bind(index=3, contract_id) catch { _ => () }
  bind_opt_str(stmt, 4, plan_id)
  stmt.bind(index=5, ts) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("mark_alert_sent step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::count_user_alert_badge(
  self : Store,
  userid : Int32,
  is_admin : Bool,
  today~ : String = "",
) -> Int32 raise @plugin_kit.ApiFail {
  let contracts = self.list_all_contracts_raw(today~)
  let mut count : Int32 = 0
  for c in contracts {
    if c.status != "active" {
      continue
    }
    let relevant = is_admin || c.owner_id == userid
    if !relevant {
      continue
    }
    count += c.metrics.overdue_plan_count
    if c.metrics.is_expired {
      count += 1
    }
  }
  count
}

///|
pub fn Store::get_known_owner_and_cc_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let contracts = self.list_all_contracts_raw()
  let ids : Array[Int32] = []
  for c in contracts {
    if c.owner_id > 0 && !ids.contains(c.owner_id) {
      ids.push(c.owner_id)
    }
    for cc in c.cc_user_ids {
      if cc > 0 && !ids.contains(cc) {
        ids.push(cc)
      }
    }
  }
  ids
}

// ---- Uploaded Files Metadata ----

///|
pub fn Store::insert_uploaded_file(
  self : Store,
  id : String,
  contract_id : String?,
  kind : String,
  original_name : String,
  stored_name : String,
  mime_type : String,
  size : Int32,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO uploaded_files (id, contract_id, kind, original_name, stored_name, mime_type, size, created_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_uploaded_file: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  bind_opt_str(stmt, 2, contract_id)
  stmt.bind(index=3, kind) catch { _ => () }
  stmt.bind(index=4, original_name) catch { _ => () }
  stmt.bind(index=5, stored_name) catch { _ => () }
  stmt.bind(index=6, mime_type) catch { _ => () }
  stmt.bind(index=7, size.to_int64()) catch { _ => () }
  stmt.bind(index=8, created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_uploaded_file step: \{@debug.to_string(e)}",
      )
  }
}

///|
fn is_valid_upload_id(id : String) -> Bool {
  if !id.has_prefix("upl_") || id.length() != 24 {
    return false
  }
  for i in 4..<24 {
    let ch = id[i]
    let ok = (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f')
    if !ok {
      return false
    }
  }
  true
}

///|
pub fn Store::get_uploaded_file_record(
  self : Store,
  id : String,
) -> StoredFileRow? raise @plugin_kit.ApiFail {
  if !is_valid_upload_id(id) {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT id, contract_id, kind, original_name, stored_name, mime_type, size, created_at " +
    "FROM uploaded_files WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_uploaded_file: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_uploaded_file step: \{@debug.to_string(e)}")
  }
  if !has {
    return None
  }
  Some({
    id: col_str(stmt, 0),
    contract_id: col_opt_str(stmt, 1),
    kind: col_str(stmt, 2),
    original_name: col_str(stmt, 3),
    stored_name: col_str(stmt, 4),
    mime_type: col_str(stmt, 5),
    size: col_int(stmt, 6),
    created_at: col_str(stmt, 7),
  })
}

///|
pub fn Store::generate_upload_id(self : Store) -> String raise @plugin_kit.ApiFail {
  "upl_\{self.random_hex_sync(10)}"
}
