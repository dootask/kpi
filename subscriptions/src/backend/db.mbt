///|
let sync_id_seq : Ref[Int64] = Ref(0L)

///|
fn next_sync_id(prefix : String) -> String {
  let n = sync_id_seq.val + 1L
  sync_id_seq.val = n
  "\{prefix}-\{@plugin_kit.now_ms()}-\{n}"
}

///|
/// SQLite WAL persistence layer for Subscriptions Billing & Renewal Ledger.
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
      e =>
        raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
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
    e =>
      raise @plugin_kit.Internal("SQL finalize failed: \{@debug.to_string(e)}")
  }
}

///|
fn parse_tiers_csv(raw : String) -> Array[Int32] {
  let out : Array[Int32] = []
  for part in raw.split(",") {
    let s = part.to_owned().trim().to_owned()
    if s == "" {
      continue
    }
    let n = @string.parse_int(s) catch { _ => continue }
    if n > 0 && n <= 365 && !out.contains(n) {
      out.push(n)
    }
  }
  if out.is_empty() {
    [30, 7, 1]
  } else {
    // Sort descending for display (30, 7, 1)
    for i in 0..<out.length() {
      for j in (i + 1)..<out.length() {
        if out[j] > out[i] {
          let tmp = out[i]
          out[i] = out[j]
          out[j] = tmp
        }
      }
    }
    out
  }
}

///|
fn format_tiers_csv(tiers : Array[Int32]) -> String {
  let clean : Array[Int32] = []
  for t in tiers {
    if t > 0 && t <= 365 && !clean.contains(t) {
      clean.push(t)
    }
  }
  if clean.is_empty() {
    return "30,7,1"
  }
  for i in 0..<clean.length() {
    for j in (i + 1)..<clean.length() {
      if clean[j] > clean[i] {
        let tmp = clean[i]
        clean[i] = clean[j]
        clean[j] = tmp
      }
    }
  }
  let buf = StringBuilder()
  for i, t in clean {
    if i > 0 {
      buf.write_char(',')
    }
    buf.write_string(t.to_string())
  }
  buf.to_string()
}

///|
pub fn Store::open(
  db_path : String,
  skip_seed~ : Bool = false,
  default_alert_dialog_id~ : Int32 = 0,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
  )
  let store : Store = { conn, }
  store.migrate()
  store.ensure_default_settings(default_alert_dialog_id)
  if !skip_seed {
    store.seed_if_empty()
    store.backfill_v2_demo_data()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::table_has_column(
  self : Store,
  table_name : String,
  column_name : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "PRAGMA table_info(\{table_name})")
  let mut found = false
  try {
    while stmt.step() {
      if col_str(stmt, 1) == column_name {
        found = true
        break
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("PRAGMA table_info failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
fn Store::ensure_column(
  self : Store,
  table_name : String,
  column_name : String,
  col_def : String,
) -> Unit raise @plugin_kit.ApiFail {
  if !self.table_has_column(table_name, column_name) {
    exec_sql(
      self.conn,
      "ALTER TABLE \{table_name} ADD COLUMN \{column_name} \{col_def};",
    )
  }
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let ddl =
    #|CREATE TABLE IF NOT EXISTS subscriptions (
    #|  id TEXT PRIMARY KEY,
    #|  sub_no TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  vendor TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT 'other',
    #|  department TEXT NOT NULL DEFAULT '',
    #|  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
    #|  custom_cycle_days INTEGER NOT NULL DEFAULT 30,
    #|  amount REAL NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  exchange_rate REAL NOT NULL DEFAULT 1,
    #|  auto_renew INTEGER NOT NULL DEFAULT 0,
    #|  start_date TEXT NOT NULL DEFAULT '',
    #|  next_billing_date TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  notify_dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  notify_dialog_name TEXT NOT NULL DEFAULT '',
    #|  account_info TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  seat_managed INTEGER NOT NULL DEFAULT 0,
    #|  seat_total INTEGER NOT NULL DEFAULT 0,
    #|  seat_unit_price REAL NOT NULL DEFAULT 0,
    #|  allocations_json TEXT NOT NULL DEFAULT '[]',
    #|  last_renewed_at TEXT,
    #|  renewal_count INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_subs_status ON subscriptions(status);
    #|CREATE INDEX IF NOT EXISTS idx_subs_due ON subscriptions(next_billing_date);
    #|CREATE INDEX IF NOT EXISTS idx_subs_category ON subscriptions(category);
    #|CREATE INDEX IF NOT EXISTS idx_subs_department ON subscriptions(department);
    #|
    #|CREATE TABLE IF NOT EXISTS subscription_seats (
    #|  id TEXT PRIMARY KEY,
    #|  subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    #|  userid INTEGER NOT NULL DEFAULT 0,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  user_avatar TEXT NOT NULL DEFAULT '',
    #|  account_email TEXT NOT NULL DEFAULT '',
    #|  assigned_date TEXT NOT NULL DEFAULT '',
    #|  last_active_date TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_seats_sub ON subscription_seats(subscription_id, status);
    #|
    #|CREATE TABLE IF NOT EXISTS department_budgets (
    #|  department TEXT PRIMARY KEY,
    #|  annual_limit_cny REAL NOT NULL DEFAULT 0,
    #|  warning_threshold_pct INTEGER NOT NULL DEFAULT 85,
    #|  note TEXT NOT NULL DEFAULT '',
    #|  updated_by INTEGER NOT NULL DEFAULT 0,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS subscription_price_history (
    #|  id TEXT PRIMARY KEY,
    #|  subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    #|  recorded_date TEXT NOT NULL,
    #|  amount REAL NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  exchange_rate REAL NOT NULL DEFAULT 1,
    #|  amount_cny REAL NOT NULL DEFAULT 0,
    #|  source TEXT NOT NULL DEFAULT 'update',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_price_hist_sub ON subscription_price_history(subscription_id, recorded_date ASC, created_at ASC);
    #|
    #|CREATE TABLE IF NOT EXISTS renewals (
    #|  id TEXT PRIMARY KEY,
    #|  subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    #|  paid_date TEXT NOT NULL,
    #|  amount REAL NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  exchange_rate REAL NOT NULL DEFAULT 1,
    #|  amount_cny REAL NOT NULL DEFAULT 0,
    #|  previous_due_date TEXT NOT NULL DEFAULT '',
    #|  next_due_date TEXT NOT NULL,
    #|  invoice_no TEXT NOT NULL DEFAULT '',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  recorded_by INTEGER NOT NULL DEFAULT 0,
    #|  recorded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_renewals_sub ON renewals(subscription_id, paid_date DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS uploads (
    #|  id TEXT PRIMARY KEY,
    #|  filename TEXT NOT NULL,
    #|  ext TEXT NOT NULL,
    #|  mime TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  is_image INTEGER NOT NULL DEFAULT 0,
    #|  storage_path TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS renewal_attachments (
    #|  renewal_id TEXT NOT NULL REFERENCES renewals(id) ON DELETE CASCADE,
    #|  upload_id TEXT NOT NULL REFERENCES uploads(id) ON DELETE CASCADE,
    #|  PRIMARY KEY (renewal_id, upload_id)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS alert_settings (
    #|  id INTEGER PRIMARY KEY CHECK (id = 1),
    #|  enabled INTEGER NOT NULL DEFAULT 1,
    #|  tiers_csv TEXT NOT NULL DEFAULT '30,7,1',
    #|  notify_owner_dm INTEGER NOT NULL DEFAULT 1,
    #|  notify_group INTEGER NOT NULL DEFAULT 1,
    #|  default_dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  default_dialog_name TEXT NOT NULL DEFAULT '',
    #|  zombie_warning_days INTEGER NOT NULL DEFAULT 14,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS alert_logs (
    #|  id TEXT PRIMARY KEY,
    #|  dedup_key TEXT NOT NULL UNIQUE,
    #|  subscription_id TEXT NOT NULL DEFAULT '',
    #|  subscription_name TEXT NOT NULL DEFAULT '',
    #|  due_date TEXT NOT NULL DEFAULT '',
    #|  tier TEXT NOT NULL DEFAULT '',
    #|  channel TEXT NOT NULL DEFAULT 'dm',
    #|  target_desc TEXT NOT NULL DEFAULT '',
    #|  delivered INTEGER NOT NULL DEFAULT 0,
    #|  message_summary TEXT NOT NULL DEFAULT '',
    #|  sent_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_alert_logs_sent ON alert_logs(sent_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS bot_config (
    #|  id INTEGER PRIMARY KEY CHECK (id = 1),
    #|  userid INTEGER,
    #|  token TEXT NOT NULL DEFAULT '',
    #|  name TEXT NOT NULL DEFAULT '订阅账单助手'
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS known_admins (
    #|  userid INTEGER PRIMARY KEY,
    #|  updated_at TEXT NOT NULL
    #|);
  exec_sql(self.conn, ddl)

  // Idempotent column migrations for existing v0.1.0 databases
  self.ensure_column(
    "subscriptions",
    "seat_managed",
    "INTEGER NOT NULL DEFAULT 0",
  )
  self.ensure_column("subscriptions", "seat_total", "INTEGER NOT NULL DEFAULT 0")
  self.ensure_column(
    "subscriptions",
    "seat_unit_price",
    "REAL NOT NULL DEFAULT 0",
  )
  self.ensure_column(
    "subscriptions",
    "allocations_json",
    "TEXT NOT NULL DEFAULT '[]'",
  )
}

///|
fn Store::ensure_default_settings(
  self : Store,
  default_alert_dialog_id : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO alert_settings (id, enabled, tiers_csv, notify_owner_dm, notify_group, default_dialog_id, default_dialog_name, zombie_warning_days, updated_at) VALUES (1, 1, '30,7,1', 1, 1, ?1, ?2, 14, ?3)",
  )
  bind_int(stmt, 1, default_alert_dialog_id)
  bind_str(
    stmt,
    2,
    if default_alert_dialog_id > 0 {
      "默认提醒群 #\{default_alert_dialog_id}"
    } else {
      ""
    },
  )
  bind_str(stmt, 3, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::count_subscriptions(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM subscriptions")
  let mut cnt : Int32 = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL count failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  cnt
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_subscriptions() > 0 {
    return
  }
  let today = today_iso_date()
  let now = @plugin_kit.now_iso()

  let seeds : Array[
    (
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      Int32,
      Double,
      String,
      Double,
      Int32,
      String,
      String,
      String,
      String,
      String,
      String,
      Int32,
    ),
  ] = [
    (
      "sub-seed-001",
      "SUB-2026-001",
      "核心生产域名 corp-cloud.com",
      "阿里云万网",
      "domain",
      "运维部",
      "annual",
      365,
      980.0,
      "CNY",
      1.0,
      1,
      add_days_to_iso_date(today, -343),
      add_days_to_iso_date(today, 22),
      "active",
      "ops@corp-cloud.com / 企业认证主账号",
      "含主站与全部业务二级域名解析，开启自动续费防过期断网",
      "林远",
      1,
    ),
    (
      "sub-seed-002",
      "SUB-2026-002",
      "通配符 SSL 证书 *.corp-cloud.com",
      "DigiCert",
      "ssl",
      "运维部",
      "annual",
      365,
      2400.0,
      "CNY",
      1.0,
      0,
      add_days_to_iso_date(today, -359),
      add_days_to_iso_date(today, 6),
      "active",
      "cert-admin@corp-cloud.com",
      "需提前 7 天完成 DNS 验证并下发至边缘网关与负载均衡器",
      "林远",
      1,
    ),
    (
      "sub-seed-003",
      "SUB-2026-003",
      "华东生产集群 ECS + RDS 数据库",
      "阿里云",
      "cloud",
      "研发部",
      "monthly",
      30,
      8600.0,
      "CNY",
      1.0,
      1,
      add_days_to_iso_date(today, -29),
      add_days_to_iso_date(today, 1),
      "active",
      "cloud-prod@corp-cloud.com (账号ID: 19820411)",
      "4 节点应用集群 + 高可用主从库，每月自动划扣企业对公余额",
      "陈明",
      2,
    ),
    (
      "sub-seed-004",
      "SUB-2026-004",
      "AWS S3 & CloudFront 全球加速",
      "Amazon Web Services",
      "cloud",
      "研发部",
      "monthly",
      30,
      420.0,
      "USD",
      7.25,
      1,
      add_days_to_iso_date(today, -18),
      add_days_to_iso_date(today, 12),
      "active",
      "aws-billing@corp-cloud.com",
      "海外静态资源与对象存储，信用卡自动扣款，需定期核对带宽用量",
      "陈明",
      1,
    ),
    (
      "sub-seed-005",
      "SUB-2026-005",
      "Figma Organization 设计协同席位",
      "Figma Inc.",
      "saas",
      "设计部",
      "annual",
      365,
      1800.0,
      "USD",
      7.25,
      1,
      add_days_to_iso_date(today, -317),
      add_days_to_iso_date(today, 48),
      "active",
      "design-ops@corp-cloud.com (12 Full Seats)",
      "含 12 个设计师全功能席位，年度续费前需清理离职成员席位",
      "苏晴",
      1,
    ),
    (
      "sub-seed-006",
      "SUB-2026-006",
      "Linear & Notion 研发知识协作套件",
      "Notion / Linear",
      "saas",
      "产品部",
      "quarterly",
      90,
      660.0,
      "USD",
      7.25,
      1,
      add_days_to_iso_date(today, -71),
      add_days_to_iso_date(today, 19),
      "active",
      "pm-workspace@corp-cloud.com",
      "产品需求评审与路线图工具，按季度自动续订",
      "周扬",
      0,
    ),
    (
      "sub-seed-007",
      "SUB-2026-007",
      "大模型企业 API 额度池 (Claude / GPT)",
      "OpenAI / Anthropic",
      "ai_api",
      "AI 算法部",
      "monthly",
      30,
      1200.0,
      "USD",
      7.25,
      1,
      add_days_to_iso_date(today, -25),
      add_days_to_iso_date(today, 5),
      "active",
      "ai-platform@corp-cloud.com (Tier-4)",
      "供智能客服与研发辅助使用，开启自动充值并设置月度预算封顶",
      "陈明",
      1,
    ),
    (
      "sub-seed-008",
      "SUB-2026-008",
      "电信千兆对等企业专线宽带",
      "中国电信",
      "broadband_rent",
      "行政部",
      "semiannual",
      180,
      14400.0,
      "CNY",
      1.0,
      0,
      add_days_to_iso_date(today, -95),
      add_days_to_iso_date(today, 85),
      "active",
      "专线号 SH-ENT-882019",
      "办公区双线主干接入，含 8 个固定公网 IP，需对公转账开专票",
      "王悦",
      0,
    ),
    (
      "sub-seed-009",
      "SUB-2026-009",
      "科技园 A 座 12 层办公房租与物业费",
      "高新园区物业发展有限公司",
      "broadband_rent",
      "行政部",
      "quarterly",
      90,
      135000.0,
      "CNY",
      1.0,
      0,
      add_days_to_iso_date(today, -62),
      add_days_to_iso_date(today, 28),
      "active",
      "租赁合同 HT-2025-A1201",
      "含 680㎡ 办公场地租金及中央空调物业费，提前 15 天走财务付款",
      "王悦",
      1,
    ),
    (
      "sub-seed-010",
      "SUB-2026-010",
      "Sentry Team 异常追踪增强包",
      "Functional Software Inc.",
      "saas",
      "研发部",
      "monthly",
      30,
      89.0,
      "USD",
      7.25,
      0,
      add_days_to_iso_date(today, -120),
      add_days_to_iso_date(today, 15),
      "paused",
      "dev-sentry@corp-cloud.com",
      "已迁移至自建可观测平台，暂挂该订阅避免重复僵尸扣费",
      "陈明",
      0,
    ),
  ]

  for s in seeds {
    let (
      id,
      sub_no,
      name,
      vendor,
      category,
      dept,
      cycle,
      custom_days,
      amount,
      currency,
      rate,
      auto_renew,
      start_date,
      next_due,
      status,
      account_info,
      notes,
      owner_name,
      renewal_count,
    ) = s
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO subscriptions (id, sub_no, name, vendor, category, department, billing_cycle, custom_cycle_days, amount, currency, exchange_rate, auto_renew, start_date, next_billing_date, status, owner_id, owner_name, owner_avatar, notify_dialog_id, notify_dialog_name, account_info, notes, last_renewed_at, renewal_count, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 0, ?16, '', 0, '', ?17, ?18, ?19, ?20, 0, ?21, ?22)",
    )
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, sub_no)
    bind_str(stmt, 3, name)
    bind_str(stmt, 4, vendor)
    bind_str(stmt, 5, category)
    bind_str(stmt, 6, dept)
    bind_str(stmt, 7, cycle)
    bind_int(stmt, 8, custom_days)
    bind_double(stmt, 9, amount)
    bind_str(stmt, 10, currency)
    bind_double(stmt, 11, rate)
    bind_int(stmt, 12, auto_renew)
    bind_str(stmt, 13, start_date)
    bind_str(stmt, 14, next_due)
    bind_str(stmt, 15, status)
    bind_str(stmt, 16, owner_name)
    bind_str(stmt, 17, account_info)
    bind_str(stmt, 18, notes)
    bind_opt_str(
      stmt,
      19,
      if renewal_count > 0 { Some(start_date) } else { None },
    )
    bind_int(stmt, 20, renewal_count)
    bind_str(stmt, 21, now)
    bind_str(stmt, 22, now)
    step_and_finalize(stmt)
  }

  // Seed 3 historical renewal records
  let renewals_seed : Array[
    (
      String,
      String,
      String,
      Double,
      String,
      Double,
      String,
      String,
      String,
      String,
      String,
    ),
  ] = [
    (
      "ren-seed-001",
      "sub-seed-003",
      add_days_to_iso_date(today, -29),
      8600.0,
      "CNY",
      1.0,
      add_days_to_iso_date(today, -29),
      add_days_to_iso_date(today, 1),
      "INV-ALI-20261101",
      "上月生产集群续费已完成，增值税专票已归档财务",
      "陈明",
    ),
    (
      "ren-seed-002",
      "sub-seed-007",
      add_days_to_iso_date(today, -25),
      1200.0,
      "USD",
      7.25,
      add_days_to_iso_date(today, -25),
      add_days_to_iso_date(today, 5),
      "INV-AI-20261105",
      "企业双币信用卡自动充值 $1,200 额度",
      "陈明",
    ),
    (
      "ren-seed-003",
      "sub-seed-009",
      add_days_to_iso_date(today, -62),
      135000.0,
      "CNY",
      1.0,
      add_days_to_iso_date(today, -62),
      add_days_to_iso_date(today, 28),
      "INV-PROP-2026Q4",
      "本季度办公场地租金与物业管理费对公转账",
      "王悦",
    ),
  ]
  for r in renewals_seed {
    let (
      rid,
      sid,
      paid_date,
      amt,
      cur,
      rate,
      prev_due,
      next_due,
      inv,
      note,
      by_name,
    ) = r
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO renewals (id, subscription_id, paid_date, amount, currency, exchange_rate, amount_cny, previous_due_date, next_due_date, invoice_no, note, recorded_by, recorded_by_name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, ?12, ?13)",
    )
    bind_str(stmt, 1, rid)
    bind_str(stmt, 2, sid)
    bind_str(stmt, 3, paid_date)
    bind_double(stmt, 4, amt)
    bind_str(stmt, 5, cur)
    bind_double(stmt, 6, rate)
    bind_double(stmt, 7, compute_cost_cny(amt, rate))
    bind_str(stmt, 8, prev_due)
    bind_str(stmt, 9, next_due)
    bind_str(stmt, 10, inv)
    bind_str(stmt, 11, note)
    bind_str(stmt, 12, by_name)
    bind_str(stmt, 13, now)
    step_and_finalize(stmt)
  }

  // Seed 2 historical alert logs
  let logs_seed : Array[
    (String, String, String, String, String, String, String, String, String),
  ] = [
    (
      "log-seed-001",
      "seed:sub-seed-002:7d",
      "sub-seed-002",
      "通配符 SSL 证书 *.corp-cloud.com",
      add_days_to_iso_date(today, 6),
      "7d",
      "dm",
      "负责人：林远",
      "距离到期仅剩 6 天（手动续费），请及时完成证书签发与替换",
    ),
    (
      "log-seed-002",
      "seed:sub-seed-003:1d",
      "sub-seed-003",
      "华东生产集群 ECS + RDS 数据库",
      add_days_to_iso_date(today, 1),
      "1d",
      "dm+group",
      "负责人：陈明",
      "距离自动续费扣款仅剩 1 天（¥8,600），请确认账户余额及续费必要性",
    ),
  ]
  for lg in logs_seed {
    let (lid, dk, sid, sname, due, tier, ch, target, summary) = lg
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO alert_logs (id, dedup_key, subscription_id, subscription_name, due_date, tier, channel, target_desc, delivered, message_summary, sent_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10)",
    )
    bind_str(stmt, 1, lid)
    bind_str(stmt, 2, dk)
    bind_str(stmt, 3, sid)
    bind_str(stmt, 4, sname)
    bind_str(stmt, 5, due)
    bind_str(stmt, 6, tier)
    bind_str(stmt, 7, ch)
    bind_str(stmt, 8, target)
    bind_str(stmt, 9, summary)
    bind_str(stmt, 10, now)
    step_and_finalize(stmt)
  }
}

///|
fn Store::count_table_rows(
  self : Store,
  table_name : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM \{table_name}")
  let mut cnt : Int32 = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL count failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  cnt
}

///|
fn Store::subscription_exists(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM subscriptions WHERE id = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, id)
  let mut ok = false
  try {
    if stmt.step() {
      ok = true
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  ok
}

///|
/// Idempotently backfill realistic seats, multi-department allocations, department budgets,
/// and price-change history for existing demo subscriptions when upgrading from an earlier DB.
pub fn Store::backfill_v2_demo_data(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_subscriptions() == 0 {
    return
  }
  let today = today_iso_date()
  let now = @plugin_kit.now_iso()

  // 1. Backfill seat management & seat ledger if subscription_seats is empty
  if self.count_table_rows("subscription_seats") == 0 {
    if self.subscription_exists("sub-seed-005") {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE subscriptions SET seat_managed = 1, seat_total = 12, seat_unit_price = 150.0 WHERE id = 'sub-seed-005'",
      )
      step_and_finalize(upd)
      let figma_seats : Array[(String, String, String, Int32, Int32, String, String)] = [
        ("seat-seed-001", "苏晴", "suqing@corp-cloud.com", -300, -1, "active", "设计总监主账号"),
        ("seat-seed-002", "陆晨", "luchen@corp-cloud.com", -290, -2, "active", "核心 UI 设计"),
        ("seat-seed-003", "林语", "linyu@corp-cloud.com", -260, -1, "active", "交互设计"),
        ("seat-seed-004", "沈放", "shenfang@corp-cloud.com", -240, -3, "active", "品牌视觉设计"),
        ("seat-seed-005", "叶宁", "yening@corp-cloud.com", -210, -2, "active", "组件库维护"),
        ("seat-seed-006", "唐敏", "tangmin@corp-cloud.com", -180, -4, "active", "移动端视觉"),
        ("seat-seed-007", "顾泽", "guze@corp-cloud.com", -150, -5, "active", "营销页面设计"),
        ("seat-seed-008", "韩松", "hansong@corp-cloud.com", -260, -68, "idle", "超过 60 天未登录，建议回收"),
        ("seat-seed-009", "许岚", "xulan@corp-cloud.com", -220, -54, "idle", "已转岗至市场部，待回收席位"),
        ("seat-seed-010", "谢明", "xieming@corp-cloud.com", -195, -47, "idle", "外包项目结束，长期闲置"),
      ]
      for s in figma_seats {
        let (sid, uname, email, assign_d, active_d, st, note) = s
        let ins = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO subscription_seats (id, subscription_id, userid, user_name, user_avatar, account_email, assigned_date, last_active_date, status, note, created_at, updated_at) VALUES (?1, 'sub-seed-005', 0, ?2, '', ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        )
        bind_str(ins, 1, sid)
        bind_str(ins, 2, uname)
        bind_str(ins, 3, email)
        bind_str(ins, 4, add_days_to_iso_date(today, assign_d))
        bind_str(ins, 5, add_days_to_iso_date(today, active_d))
        bind_str(ins, 6, st)
        bind_str(ins, 7, note)
        bind_str(ins, 8, now)
        bind_str(ins, 9, now)
        step_and_finalize(ins)
      }
    }

    if self.subscription_exists("sub-seed-006") {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE subscriptions SET seat_managed = 1, seat_total = 20, seat_unit_price = 33.0 WHERE id = 'sub-seed-006'",
      )
      step_and_finalize(upd)
      let linear_seats : Array[(String, String, String, Int32, Int32, String, String)] = [
        ("seat-seed-101", "周扬", "zhouyang@corp-cloud.com", -220, -1, "active", "产品负责人"),
        ("seat-seed-102", "陈明", "chenming@corp-cloud.com", -220, -1, "active", "研发架构师"),
        ("seat-seed-103", "林远", "linyuan@corp-cloud.com", -200, -2, "active", "平台运维"),
        ("seat-seed-104", "吴迪", "wudi@corp-cloud.com", -190, -1, "active", "后端开发"),
        ("seat-seed-105", "郑洁", "zhengjie@corp-cloud.com", -185, -3, "active", "前端开发"),
        ("seat-seed-106", "何磊", "helei@corp-cloud.com", -170, -2, "active", "测试工程师"),
        ("seat-seed-107", "高飞", "gaofei@corp-cloud.com", -165, -2, "active", "产品经理"),
        ("seat-seed-108", "孙畅", "sunchang@corp-cloud.com", -160, -4, "active", "数据分析"),
        ("seat-seed-109", "马凯", "makai@corp-cloud.com", -155, -1, "active", "移动端研发"),
        ("seat-seed-110", "罗静", "luojing@corp-cloud.com", -145, -3, "active", "客户成功"),
        ("seat-seed-111", "宋涛", "songtao@corp-cloud.com", -140, -2, "active", "后端开发"),
        ("seat-seed-112", "梁悦", "liangyue@corp-cloud.com", -130, -1, "active", "产品运营"),
        ("seat-seed-113", "程浩", "chenghao@corp-cloud.com", -180, -61, "idle", "近 2 个月无编辑记录"),
        ("seat-seed-114", "范琳", "fanlin@corp-cloud.com", -175, -52, "idle", "实习期结束未注销"),
        ("seat-seed-115", "曹俊", "caojun@corp-cloud.com", -210, -90, "reclaimed", "已于上季度回收席位"),
      ]
      for s in linear_seats {
        let (sid, uname, email, assign_d, active_d, st, note) = s
        let ins = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO subscription_seats (id, subscription_id, userid, user_name, user_avatar, account_email, assigned_date, last_active_date, status, note, created_at, updated_at) VALUES (?1, 'sub-seed-006', 0, ?2, '', ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        )
        bind_str(ins, 1, sid)
        bind_str(ins, 2, uname)
        bind_str(ins, 3, email)
        bind_str(ins, 4, add_days_to_iso_date(today, assign_d))
        bind_str(ins, 5, add_days_to_iso_date(today, active_d))
        bind_str(ins, 6, st)
        bind_str(ins, 7, note)
        bind_str(ins, 8, now)
        bind_str(ins, 9, now)
        step_and_finalize(ins)
      }
    }
  }

  // 2. Backfill multi-department cost allocations on shared infra / AI / office subscriptions
  let alloc_chk = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM subscriptions WHERE allocations_json != '' AND allocations_json != '[]'",
  )
  let mut alloc_cnt : Int32 = 0
  try {
    if alloc_chk.step() {
      alloc_cnt = col_int(alloc_chk, 0)
    }
  } catch {
    _ => ()
  }
  alloc_chk.finalize() catch { _ => () }
  if alloc_cnt == 0 {
    let demo_allocs : Array[(String, Array[CostAllocation])] = [
      (
        "sub-seed-003",
        [
          { department: "研发部", percent: 60.0 },
          { department: "运维部", percent: 25.0 },
          { department: "产品部", percent: 15.0 },
        ],
      ),
      (
        "sub-seed-007",
        [
          { department: "AI 算法部", percent: 55.0 },
          { department: "研发部", percent: 30.0 },
          { department: "产品部", percent: 15.0 },
        ],
      ),
      (
        "sub-seed-009",
        [
          { department: "行政部", percent: 40.0 },
          { department: "研发部", percent: 35.0 },
          { department: "产品部", percent: 15.0 },
          { department: "设计部", percent: 10.0 },
        ],
      ),
    ]
    for item in demo_allocs {
      let (sid, allocs) = item
      if self.subscription_exists(sid) {
        let upd = prepare_stmt(
          self.conn,
          "UPDATE subscriptions SET allocations_json = ?1 WHERE id = ?2",
        )
        bind_str(upd, 1, serialize_allocations_json(allocs))
        bind_str(upd, 2, sid)
        step_and_finalize(upd)
      }
    }
  }

  // 3. Backfill department annual budgets if empty
  if self.count_table_rows("department_budgets") == 0 {
    let demo_budgets : Array[(String, Double, Int32, String)] = [
      ("研发部", 300000.0, 85, "含云集群、海外加速、AI 算力及办公场地分摊"),
      ("行政部", 260000.0, 85, "含企业专线宽带与办公物业主归属"),
      ("产品部", 160000.0, 85, "含协作套件与跨部门共享分摊"),
      ("设计部", 80000.0, 85, "含设计协同软件席位及场地分摊"),
      ("AI 算法部", 50000.0, 85, "大模型 API 算力额度专项年度预算"),
      ("运维部", 45000.0, 85, "含生产域名、SSL 证书及集群运维分摊"),
    ]
    for b in demo_budgets {
      let (dept, limit, warn_pct, note) = b
      let ins = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO department_budgets (department, annual_limit_cny, warning_threshold_pct, note, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4, 0, ?5)",
      )
      bind_str(ins, 1, dept)
      bind_double(ins, 2, limit)
      bind_int(ins, 3, warn_pct)
      bind_str(ins, 4, note)
      bind_str(ins, 5, now)
      step_and_finalize(ins)
    }
  }

  // 4. Backfill subscription price history if empty
  if self.count_table_rows("subscription_price_history") == 0 {
    let demo_prices : Array[
      (String, String, Int32, Double, String, Double, String, String),
    ] = [
      ("ph-seed-001", "sub-seed-005", -400, 1520.0, "USD", 7.25, "initial", "上年度 Figma 团队版年费报价"),
      ("ph-seed-002", "sub-seed-005", -317, 1800.0, "USD", 7.25, "renewal", "供应商年度调价并升级 Organization 席位"),
      ("ph-seed-003", "sub-seed-007", -120, 950.0, "USD", 7.25, "initial", "初始月度大模型 API 额度包"),
      ("ph-seed-004", "sub-seed-007", -25, 1200.0, "USD", 7.25, "renewal", "调用量增长后上调自动充值额度上限"),
      ("ph-seed-005", "sub-seed-003", -180, 7600.0, "CNY", 1.0, "initial", "原 3 节点生产集群月度费用"),
      ("ph-seed-006", "sub-seed-003", -29, 8600.0, "CNY", 1.0, "renewal", "扩容至 4 节点高可用集群后月费上调"),
      ("ph-seed-007", "sub-seed-006", -160, 600.0, "USD", 7.25, "initial", "初始季度协作套件订阅价"),
      ("ph-seed-008", "sub-seed-006", -71, 660.0, "USD", 7.25, "renewal", "季度续费单席位上调 10%"),
      ("ph-seed-009", "sub-seed-004", -90, 460.0, "USD", 7.25, "initial", "优化 CDN 缓存前月均费用"),
      ("ph-seed-010", "sub-seed-004", -18, 420.0, "USD", 7.25, "renewal", "启用压缩与冷热分层存储后月费下降"),
      ("ph-seed-011", "sub-seed-009", -152, 135000.0, "CNY", 1.0, "initial", "租赁合同基准季度租金与物业费"),
      ("ph-seed-012", "sub-seed-009", -62, 135000.0, "CNY", 1.0, "renewal", "本季度续费保持合同原价"),
    ]
    for p in demo_prices {
      let (pid, sid, offset_d, amt, cur, rate, src, note) = p
      if self.subscription_exists(sid) {
        let ins = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO subscription_price_history (id, subscription_id, recorded_date, amount, currency, exchange_rate, amount_cny, source, note, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        )
        bind_str(ins, 1, pid)
        bind_str(ins, 2, sid)
        bind_str(ins, 3, add_days_to_iso_date(today, offset_d))
        bind_double(ins, 4, amt)
        bind_str(ins, 5, cur)
        bind_double(ins, 6, rate)
        bind_double(ins, 7, compute_cost_cny(amt, rate))
        bind_str(ins, 8, src)
        bind_str(ins, 9, note)
        bind_str(ins, 10, now)
        step_and_finalize(ins)
      }
    }
  }
}

///|
fn read_subscription_row(
  stmt : @sqlite3.Statement,
  today : String,
  zombie_warning_days : Int32,
  seats_by_sub : Map[String, Array[SubscriptionSeat]],
  prices_by_sub : Map[String, Array[PriceHistoryPoint]],
) -> Subscription {
  let id = col_str(stmt, 0)
  let billing_cycle = col_str(stmt, 6)
  let custom_cycle_days = col_int(stmt, 7)
  let amount = col_double(stmt, 8)
  let currency = col_str(stmt, 9)
  let exchange_rate = col_double(stmt, 10)
  let auto_renew = col_int(stmt, 11) != 0
  let next_billing_date = col_str(stmt, 13)
  let status = col_str(stmt, 14)

  let amount_cny = compute_cost_cny(amount, exchange_rate)
  let (monthly_cost_cny, annual_cost_cny) = normalize_cycle_costs(
    amount_cny,
    billing_cycle,
    custom_cycle_days,
  )
  let days_until_due = diff_days_between(today, next_billing_date).unwrap_or(0)
  let effective_status = compute_effective_status(status, days_until_due)
  let is_overdue = status == "active" && days_until_due < 0
  let is_zombie_risk = status == "active" &&
    auto_renew &&
    days_until_due <= zombie_warning_days

  let seat_managed = col_int(stmt, 27) != 0
  let seat_total = col_int(stmt, 28)
  let seat_unit_price = round_money(col_double(stmt, 29))
  let allocations = parse_allocations_json(col_str(stmt, 30))
  let sub_seats = seats_by_sub.get(id).unwrap_or([])
  let seat_summary = compute_seat_summary(
    seat_managed,
    seat_total,
    seat_unit_price,
    exchange_rate,
    billing_cycle,
    custom_cycle_days,
    monthly_cost_cny,
    sub_seats,
  )

  let mut previous_amount_cny = 0.0
  let mut price_change_percent : Double? = None
  match prices_by_sub.get(id) {
    Some(pts) if pts.length() >= 2 => {
      let prev = pts[pts.length() - 2]
      let curr = pts[pts.length() - 1]
      previous_amount_cny = prev.amount_cny
      price_change_percent = compute_price_change_percent(
        prev.amount_cny,
        curr.amount_cny,
      )
    }
    _ => ()
  }

  {
    id,
    sub_no: col_str(stmt, 1),
    name: col_str(stmt, 2),
    vendor: col_str(stmt, 3),
    category: col_str(stmt, 4),
    department: col_str(stmt, 5),
    billing_cycle,
    custom_cycle_days,
    amount: round_money(amount),
    currency,
    exchange_rate,
    amount_cny,
    monthly_cost_cny,
    annual_cost_cny,
    auto_renew,
    start_date: col_str(stmt, 12),
    next_billing_date,
    days_until_due,
    status,
    effective_status,
    is_overdue,
    is_zombie_risk,
    owner_id: col_int(stmt, 15),
    owner_name: col_str(stmt, 16),
    owner_avatar: col_str(stmt, 17),
    notify_dialog_id: col_int(stmt, 18),
    notify_dialog_name: col_str(stmt, 19),
    account_info: col_str(stmt, 20),
    notes: col_str(stmt, 21),
    seat_managed,
    seat_total,
    seat_unit_price,
    seat_summary,
    allocations,
    previous_amount_cny,
    price_change_percent,
    last_renewed_at: col_opt_str(stmt, 22),
    renewal_count: col_int(stmt, 23),
    created_by: col_int(stmt, 24),
    created_at: col_str(stmt, 25),
    updated_at: col_str(stmt, 26),
  }
}

///|
const SUB_SELECT_COLS : String = "id, sub_no, name, vendor, category, department, billing_cycle, custom_cycle_days, amount, currency, exchange_rate, auto_renew, start_date, next_billing_date, status, owner_id, owner_name, owner_avatar, notify_dialog_id, notify_dialog_name, account_info, notes, last_renewed_at, renewal_count, created_by, created_at, updated_at, seat_managed, seat_total, seat_unit_price, allocations_json"

///|
pub fn Store::list_all_subscriptions(
  self : Store,
  today~ : String = "",
) -> Array[Subscription] raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let settings = self.get_alert_settings()
  let seats_by_sub = self.list_all_seats_grouped()
  let prices_by_sub = self.list_all_price_history_grouped()
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{SUB_SELECT_COLS} FROM subscriptions ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, next_billing_date ASC, created_at DESC",
  )
  let out : Array[Subscription] = []
  try {
    while stmt.step() {
      out.push(
        read_subscription_row(
          stmt,
          t,
          settings.zombie_warning_days,
          seats_by_sub,
          prices_by_sub,
        ),
      )
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_subscription(
  self : Store,
  id : String,
  today~ : String = "",
) -> Subscription? raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let settings = self.get_alert_settings()
  let seats_map : Map[String, Array[SubscriptionSeat]] = Map([])
  seats_map[id] = self.list_seats(id)
  let prices_map : Map[String, Array[PriceHistoryPoint]] = Map([])
  prices_map[id] = self.list_price_history(id)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{SUB_SELECT_COLS} FROM subscriptions WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let mut found : Subscription? = None
  try {
    if stmt.step() {
      found = Some(
        read_subscription_row(
          stmt,
          t,
          settings.zombie_warning_days,
          seats_map,
          prices_map,
        ),
      )
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
fn Store::next_sub_no(self : Store, today : String) -> String raise @plugin_kit.ApiFail {
  let year = if today.length() >= 4 { today[:4].to_owned() } else { "2026" }
  let prefix = "SUB-\{year}-"
  let stmt = prepare_stmt(
    self.conn,
    "SELECT sub_no FROM subscriptions WHERE sub_no LIKE ?1 ORDER BY sub_no DESC LIMIT 1",
  )
  bind_str(stmt, 1, "\{prefix}%")
  let mut max_seq : Int32 = 0
  try {
    if stmt.step() {
      let last = col_str(stmt, 0)
      if last.has_prefix(prefix) {
        let suffix = last[prefix.length():].to_owned()
        max_seq = @string.parse_int(suffix) catch { _ => 0 }
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  let next_n = max_seq + 1
  let padded = if next_n < 10 {
    "00\{next_n}"
  } else if next_n < 100 {
    "0\{next_n}"
  } else {
    next_n.to_string()
  }
  "\{prefix}\{padded}"
}

///|
pub fn Store::create_subscription(
  self : Store,
  id : String,
  input : SaveSubscriptionInput,
  created_by : Int32,
  today~ : String = "",
) -> Subscription raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let now = @plugin_kit.now_iso()
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "请填写订阅服务名称")
  }
  if input.amount < 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "订阅金额不能为负数")
  }
  let next_due = input.next_billing_date.trim().to_owned()
  if parse_ymd(next_due) is None {
    raise @plugin_kit.BadRequest(
      "INVALID_DATE",
      "请提供有效的下次到期日期（YYYY-MM-DD）",
    )
  }
  let start_date = if parse_ymd(input.start_date) is Some(_) {
    input.start_date.trim().to_owned()
  } else {
    t
  }
  let category = normalize_category(input.category)
  let billing_cycle = normalize_billing_cycle(input.billing_cycle)
  let custom_days = if billing_cycle == "custom" {
    if input.custom_cycle_days < 1 { 30 } else { input.custom_cycle_days }
  } else {
    match billing_cycle {
      "monthly" => 30
      "quarterly" => 90
      "semiannual" => 180
      "annual" => 365
      _ => 30
    }
  }
  let currency = normalize_currency(input.currency)
  let exchange_rate = if input.exchange_rate > 0.0 {
    input.exchange_rate
  } else {
    default_exchange_rate(currency)
  }
  let normalized_allocs = validate_and_normalize_allocations(input.allocations)
  let primary_dept = if input.department.trim().to_owned() != "" {
    input.department.trim().to_owned()
  } else if normalized_allocs.length() > 0 {
    normalized_allocs[0].department
  } else {
    ""
  }
  let seat_total = if input.seat_total < 0 { 0 } else { input.seat_total }
  let seat_unit_price = if input.seat_unit_price < 0.0 {
    0.0
  } else {
    round_money(input.seat_unit_price)
  }
  let sub_no = self.next_sub_no(t)

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO subscriptions (id, sub_no, name, vendor, category, department, billing_cycle, custom_cycle_days, amount, currency, exchange_rate, auto_renew, start_date, next_billing_date, status, owner_id, owner_name, owner_avatar, notify_dialog_id, notify_dialog_name, account_info, notes, seat_managed, seat_total, seat_unit_price, allocations_json, last_renewed_at, renewal_count, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'active', ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, NULL, 0, ?26, ?27, ?28)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, sub_no)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, input.vendor.trim().to_owned())
  bind_str(stmt, 5, category)
  bind_str(stmt, 6, primary_dept)
  bind_str(stmt, 7, billing_cycle)
  bind_int(stmt, 8, custom_days)
  bind_double(stmt, 9, round_money(input.amount))
  bind_str(stmt, 10, currency)
  bind_double(stmt, 11, exchange_rate)
  bind_int(stmt, 12, if input.auto_renew { 1 } else { 0 })
  bind_str(stmt, 13, start_date)
  bind_str(stmt, 14, next_due)
  bind_int(stmt, 15, input.owner_id)
  bind_str(stmt, 16, input.owner_name.trim().to_owned())
  bind_str(stmt, 17, input.owner_avatar.trim().to_owned())
  bind_int(stmt, 18, input.notify_dialog_id)
  bind_str(stmt, 19, input.notify_dialog_name.trim().to_owned())
  bind_str(stmt, 20, input.account_info.trim().to_owned())
  bind_str(stmt, 21, input.notes.trim().to_owned())
  bind_int(stmt, 22, if input.seat_managed { 1 } else { 0 })
  bind_int(stmt, 23, seat_total)
  bind_double(stmt, 24, seat_unit_price)
  bind_str(stmt, 25, serialize_allocations_json(normalized_allocs))
  bind_int(stmt, 26, created_by)
  bind_str(stmt, 27, now)
  bind_str(stmt, 28, now)
  step_and_finalize(stmt)

  // Record initial price point
  self.insert_price_history_point(
    id,
    start_date,
    round_money(input.amount),
    currency,
    exchange_rate,
    "initial",
    "初始建档价格",
  )

  match self.get_subscription(id, today=t) {
    Some(s) => s
    None => raise @plugin_kit.Internal("创建订阅记录后读取失败")
  }
}

///|
pub fn Store::update_subscription(
  self : Store,
  id : String,
  input : SaveSubscriptionInput,
  today~ : String = "",
) -> Subscription raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let existing = match self.get_subscription(id, today=t) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("订阅记录不存在")
  }
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "请填写订阅服务名称")
  }
  if input.amount < 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "订阅金额不能为负数")
  }
  let next_due = input.next_billing_date.trim().to_owned()
  if parse_ymd(next_due) is None {
    raise @plugin_kit.BadRequest(
      "INVALID_DATE",
      "请提供有效的下次到期日期（YYYY-MM-DD）",
    )
  }
  let start_date = if parse_ymd(input.start_date) is Some(_) {
    input.start_date.trim().to_owned()
  } else {
    existing.start_date
  }
  let category = normalize_category(input.category)
  let billing_cycle = normalize_billing_cycle(input.billing_cycle)
  let custom_days = if billing_cycle == "custom" {
    if input.custom_cycle_days < 1 { 30 } else { input.custom_cycle_days }
  } else {
    match billing_cycle {
      "monthly" => 30
      "quarterly" => 90
      "semiannual" => 180
      "annual" => 365
      _ => 30
    }
  }
  let currency = normalize_currency(input.currency)
  let exchange_rate = if input.exchange_rate > 0.0 {
    input.exchange_rate
  } else {
    default_exchange_rate(currency)
  }
  let normalized_allocs = validate_and_normalize_allocations(input.allocations)
  let primary_dept = if input.department.trim().to_owned() != "" {
    input.department.trim().to_owned()
  } else if normalized_allocs.length() > 0 {
    normalized_allocs[0].department
  } else {
    ""
  }
  let seat_total = if input.seat_total < 0 { 0 } else { input.seat_total }
  let seat_unit_price = if input.seat_unit_price < 0.0 {
    0.0
  } else {
    round_money(input.seat_unit_price)
  }
  let new_amount = round_money(input.amount)
  let new_amount_cny = compute_cost_cny(new_amount, exchange_rate)
  let now = @plugin_kit.now_iso()

  // Preserve baseline price point before recording price adjustment
  if new_amount_cny != existing.amount_cny || new_amount != existing.amount {
    let hist = self.list_price_history(id)
    if hist.is_empty() {
      self.insert_price_history_point(
        id,
        if existing.start_date != "" { existing.start_date } else { t },
        existing.amount,
        existing.currency,
        existing.exchange_rate,
        "initial",
        "调价前原价基准",
      )
    }
  }

  let stmt = prepare_stmt(
    self.conn,
    "UPDATE subscriptions SET name = ?1, vendor = ?2, category = ?3, department = ?4, billing_cycle = ?5, custom_cycle_days = ?6, amount = ?7, currency = ?8, exchange_rate = ?9, auto_renew = ?10, start_date = ?11, next_billing_date = ?12, owner_id = ?13, owner_name = ?14, owner_avatar = ?15, notify_dialog_id = ?16, notify_dialog_name = ?17, account_info = ?18, notes = ?19, seat_managed = ?20, seat_total = ?21, seat_unit_price = ?22, allocations_json = ?23, updated_at = ?24 WHERE id = ?25",
  )
  bind_str(stmt, 1, name)
  bind_str(stmt, 2, input.vendor.trim().to_owned())
  bind_str(stmt, 3, category)
  bind_str(stmt, 4, primary_dept)
  bind_str(stmt, 5, billing_cycle)
  bind_int(stmt, 6, custom_days)
  bind_double(stmt, 7, new_amount)
  bind_str(stmt, 8, currency)
  bind_double(stmt, 9, exchange_rate)
  bind_int(stmt, 10, if input.auto_renew { 1 } else { 0 })
  bind_str(stmt, 11, start_date)
  bind_str(stmt, 12, next_due)
  bind_int(stmt, 13, input.owner_id)
  bind_str(stmt, 14, input.owner_name.trim().to_owned())
  bind_str(stmt, 15, input.owner_avatar.trim().to_owned())
  bind_int(stmt, 16, input.notify_dialog_id)
  bind_str(stmt, 17, input.notify_dialog_name.trim().to_owned())
  bind_str(stmt, 18, input.account_info.trim().to_owned())
  bind_str(stmt, 19, input.notes.trim().to_owned())
  bind_int(stmt, 20, if input.seat_managed { 1 } else { 0 })
  bind_int(stmt, 21, seat_total)
  bind_double(stmt, 22, seat_unit_price)
  bind_str(stmt, 23, serialize_allocations_json(normalized_allocs))
  bind_str(stmt, 24, now)
  bind_str(stmt, 25, id)
  step_and_finalize(stmt)

  if new_amount_cny != existing.amount_cny || new_amount != existing.amount {
    self.insert_price_history_point(
      id,
      t,
      new_amount,
      currency,
      exchange_rate,
      "update",
      "编辑订阅调整单期价格",
    )
  }

  match self.get_subscription(id, today=t) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("订阅记录不存在")
  }
}

///|
pub fn Store::change_subscription_status(
  self : Store,
  id : String,
  action : String,
  reason~ : String = "",
  today~ : String = "",
) -> Subscription raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let existing = match self.get_subscription(id, today=t) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("订阅记录不存在")
  }
  let next_status = match action.trim().to_owned().to_lower() {
    "pause" => "paused"
    "resume" => "active"
    "archive" => "archived"
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_ACTION",
        "不支持的状态变更动作，仅允许 pause / resume / archive",
      )
  }
  let next_auto_renew = if next_status == "archived" {
    0
  } else if existing.auto_renew {
    1
  } else {
    0
  }
  let r_clean = reason.trim().to_owned()
  let next_notes = if r_clean != "" {
    if existing.notes == "" {
      "[\{t} \{next_status}] \{r_clean}"
    } else {
      "\{existing.notes}\n[\{t} \{next_status}] \{r_clean}"
    }
  } else {
    existing.notes
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE subscriptions SET status = ?1, auto_renew = ?2, notes = ?3, updated_at = ?4 WHERE id = ?5",
  )
  bind_str(stmt, 1, next_status)
  bind_int(stmt, 2, next_auto_renew)
  bind_str(stmt, 3, next_notes)
  bind_str(stmt, 4, now)
  bind_str(stmt, 5, id)
  step_and_finalize(stmt)

  match self.get_subscription(id, today=t) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("订阅记录不存在")
  }
}

///|
pub fn Store::delete_subscription(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = match self.get_subscription(id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("订阅记录不存在")
  }
  if existing.status != "archived" {
    raise @plugin_kit.BadRequest(
      "ARCHIVE_REQUIRED",
      "为防误删在用账单，请先将订阅停用归档后再执行彻底删除",
    )
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM subscriptions WHERE id = ?1")
  bind_str(stmt, 1, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::record_renewal(
  self : Store,
  renewal_id : String,
  sub_id : String,
  input : RecordRenewalInput,
  user : AuthUser,
  today~ : String = "",
) -> (Subscription, RenewalRecord) raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let existing = match self.get_subscription(sub_id, today=t) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("订阅记录不存在")
  }
  let paid_date = if parse_ymd(input.paid_date) is Some(_) {
    input.paid_date.trim().to_owned()
  } else {
    t
  }
  let amt = if input.amount > 0.0 { input.amount } else { existing.amount }
  let currency = if input.currency.trim().to_owned() != "" {
    normalize_currency(input.currency)
  } else {
    existing.currency
  }
  let rate = if input.exchange_rate > 0.0 {
    input.exchange_rate
  } else if currency == existing.currency {
    existing.exchange_rate
  } else {
    default_exchange_rate(currency)
  }
  let amount_cny = compute_cost_cny(amt, rate)
  let next_due = if parse_ymd(input.next_billing_date) is Some(_) {
    input.next_billing_date.trim().to_owned()
  } else {
    advance_billing_date(
      existing.next_billing_date,
      existing.billing_cycle,
      existing.custom_cycle_days,
    )
  }
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO renewals (id, subscription_id, paid_date, amount, currency, exchange_rate, amount_cny, previous_due_date, next_due_date, invoice_no, note, recorded_by, recorded_by_name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
    )
    bind_str(ins, 1, renewal_id)
    bind_str(ins, 2, sub_id)
    bind_str(ins, 3, paid_date)
    bind_double(ins, 4, round_money(amt))
    bind_str(ins, 5, currency)
    bind_double(ins, 6, rate)
    bind_double(ins, 7, amount_cny)
    bind_str(ins, 8, existing.next_billing_date)
    bind_str(ins, 9, next_due)
    bind_str(ins, 10, input.invoice_no.trim().to_owned())
    bind_str(ins, 11, input.note.trim().to_owned())
    bind_int(ins, 12, user.userid)
    bind_str(ins, 13, user.nickname)
    bind_str(ins, 14, now)
    step_and_finalize(ins)

    for att_id in input.attachment_ids {
      let clean_id = att_id.trim().to_owned()
      if clean_id == "" {
        continue
      }
      if self.get_upload(clean_id) is Some(_) {
        let link = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO renewal_attachments (renewal_id, upload_id) VALUES (?1, ?2)",
        )
        bind_str(link, 1, renewal_id)
        bind_str(link, 2, clean_id)
        step_and_finalize(link)
      }
    }

    let upd = prepare_stmt(
      self.conn,
      "UPDATE subscriptions SET next_billing_date = ?1, status = 'active', last_renewed_at = ?2, renewal_count = renewal_count + 1, amount = ?3, currency = ?4, exchange_rate = ?5, updated_at = ?6 WHERE id = ?7",
    )
    bind_str(upd, 1, next_due)
    bind_str(upd, 2, paid_date)
    bind_double(upd, 3, round_money(amt))
    bind_str(upd, 4, currency)
    bind_double(upd, 5, rate)
    bind_str(upd, 6, now)
    bind_str(upd, 7, sub_id)
    step_and_finalize(upd)

    // Ensure baseline price history exists, then log renewal price point
    let existing_hist = self.list_price_history(sub_id)
    if existing_hist.is_empty() {
      let base_ins = prepare_stmt(
        self.conn,
        "INSERT INTO subscription_price_history (id, subscription_id, recorded_date, amount, currency, exchange_rate, amount_cny, source, note, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'initial', '续费前原价基准', ?8)",
      )
      bind_str(base_ins, 1, next_sync_id("ph"))
      bind_str(base_ins, 2, sub_id)
      bind_str(
        base_ins,
        3,
        if existing.start_date != "" { existing.start_date } else { paid_date },
      )
      bind_double(base_ins, 4, existing.amount)
      bind_str(base_ins, 5, existing.currency)
      bind_double(base_ins, 6, existing.exchange_rate)
      bind_double(base_ins, 7, existing.amount_cny)
      bind_str(base_ins, 8, now)
      step_and_finalize(base_ins)
    }
    let ph_ins = prepare_stmt(
      self.conn,
      "INSERT INTO subscription_price_history (id, subscription_id, recorded_date, amount, currency, exchange_rate, amount_cny, source, note, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'renewal', ?8, ?9)",
    )
    bind_str(ph_ins, 1, next_sync_id("ph"))
    bind_str(ph_ins, 2, sub_id)
    bind_str(ph_ins, 3, paid_date)
    bind_double(ph_ins, 4, round_money(amt))
    bind_str(ph_ins, 5, currency)
    bind_double(ph_ins, 6, rate)
    bind_double(ph_ins, 7, amount_cny)
    bind_str(
      ph_ins,
      8,
      if input.note.trim().to_owned() != "" {
        input.note.trim().to_owned()
      } else {
        "续费登记实付价格"
      },
    )
    bind_str(ph_ins, 9, now)
    step_and_finalize(ph_ins)

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let updated_sub = match self.get_subscription(sub_id, today=t) {
    Some(s) => s
    None => raise @plugin_kit.Internal("续费后读取订阅失败")
  }
  let renewals = self.list_renewals(sub_id)
  for r in renewals {
    if r.id == renewal_id {
      return (updated_sub, r)
    }
  }
  raise @plugin_kit.Internal("续费后读取流水失败")
}

///|
pub fn Store::list_renewals(
  self : Store,
  sub_id : String,
) -> Array[RenewalRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, subscription_id, paid_date, amount, currency, exchange_rate, amount_cny, previous_due_date, next_due_date, invoice_no, note, recorded_by, recorded_by_name, created_at FROM renewals WHERE subscription_id = ?1 ORDER BY paid_date DESC, created_at DESC",
  )
  bind_str(stmt, 1, sub_id)
  let out : Array[RenewalRecord] = []
  try {
    while stmt.step() {
      let rid = col_str(stmt, 0)
      out.push({
        id: rid,
        subscription_id: col_str(stmt, 1),
        paid_date: col_str(stmt, 2),
        amount: round_money(col_double(stmt, 3)),
        currency: col_str(stmt, 4),
        exchange_rate: col_double(stmt, 5),
        amount_cny: round_money(col_double(stmt, 6)),
        previous_due_date: col_str(stmt, 7),
        next_due_date: col_str(stmt, 8),
        invoice_no: col_str(stmt, 9),
        note: col_str(stmt, 10),
        recorded_by: col_int(stmt, 11),
        recorded_by_name: col_str(stmt, 12),
        attachments: [],
        created_at: col_str(stmt, 13),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let enriched : Array[RenewalRecord] = []
  for r in out {
    let atts = self.list_renewal_attachments(r.id)
    enriched.push({ ..r, attachments: atts })
  }
  enriched
}

///|
pub fn Store::list_all_renewals(
  self : Store,
) -> Array[RenewalRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, subscription_id, paid_date, amount, currency, exchange_rate, amount_cny, previous_due_date, next_due_date, invoice_no, note, recorded_by, recorded_by_name, created_at FROM renewals ORDER BY paid_date DESC, created_at DESC",
  )
  let out : Array[RenewalRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        subscription_id: col_str(stmt, 1),
        paid_date: col_str(stmt, 2),
        amount: round_money(col_double(stmt, 3)),
        currency: col_str(stmt, 4),
        exchange_rate: col_double(stmt, 5),
        amount_cny: round_money(col_double(stmt, 6)),
        previous_due_date: col_str(stmt, 7),
        next_due_date: col_str(stmt, 8),
        invoice_no: col_str(stmt, 9),
        note: col_str(stmt, 10),
        recorded_by: col_int(stmt, 11),
        recorded_by_name: col_str(stmt, 12),
        attachments: [],
        created_at: col_str(stmt, 13),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_renewal_attachments(
  self : Store,
  renewal_id : String,
) -> Array[UploadedFile] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT u.id, u.filename, u.ext, u.mime, u.size, u.is_image, u.storage_path, u.uploaded_by, u.created_at FROM uploads u INNER JOIN renewal_attachments ra ON ra.upload_id = u.id WHERE ra.renewal_id = ?1 ORDER BY u.created_at ASC",
  )
  bind_str(stmt, 1, renewal_id)
  let out : Array[UploadedFile] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        filename: col_str(stmt, 1),
        ext: col_str(stmt, 2),
        mime: col_str(stmt, 3),
        size: col_int(stmt, 4),
        is_image: col_int(stmt, 5) != 0,
        storage_path: col_str(stmt, 6),
        uploaded_by: col_int(stmt, 7),
        created_at: col_str(stmt, 8),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::save_upload(
  self : Store,
  file : UploadedFile,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO uploads (id, filename, ext, mime, size, is_image, storage_path, uploaded_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
  )
  bind_str(stmt, 1, file.id)
  bind_str(stmt, 2, file.filename)
  bind_str(stmt, 3, file.ext)
  bind_str(stmt, 4, file.mime)
  bind_int(stmt, 5, file.size)
  bind_int(stmt, 6, if file.is_image { 1 } else { 0 })
  bind_str(stmt, 7, file.storage_path)
  bind_int(stmt, 8, file.uploaded_by)
  bind_str(stmt, 9, file.created_at)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_upload(
  self : Store,
  id : String,
) -> UploadedFile? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, filename, ext, mime, size, is_image, storage_path, uploaded_by, created_at FROM uploads WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let mut found : UploadedFile? = None
  try {
    if stmt.step() {
      found = Some({
        id: col_str(stmt, 0),
        filename: col_str(stmt, 1),
        ext: col_str(stmt, 2),
        mime: col_str(stmt, 3),
        size: col_int(stmt, 4),
        is_image: col_int(stmt, 5) != 0,
        storage_path: col_str(stmt, 6),
        uploaded_by: col_int(stmt, 7),
        created_at: col_str(stmt, 8),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::get_alert_settings(
  self : Store,
) -> AlertSettings raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT enabled, tiers_csv, notify_owner_dm, notify_group, default_dialog_id, default_dialog_name, zombie_warning_days, updated_at FROM alert_settings WHERE id = 1",
  )
  let mut out : AlertSettings = {
    enabled: true,
    tiers: [30, 7, 1],
    notify_owner_dm: true,
    notify_group: true,
    default_dialog_id: 0,
    default_dialog_name: "",
    zombie_warning_days: 14,
    updated_at: @plugin_kit.now_iso(),
  }
  try {
    if stmt.step() {
      out = {
        enabled: col_int(stmt, 0) != 0,
        tiers: parse_tiers_csv(col_str(stmt, 1)),
        notify_owner_dm: col_int(stmt, 2) != 0,
        notify_group: col_int(stmt, 3) != 0,
        default_dialog_id: col_int(stmt, 4),
        default_dialog_name: col_str(stmt, 5),
        zombie_warning_days: {
          let d = col_int(stmt, 6)
          if d < 1 { 14 } else { d }
        },
        updated_at: col_str(stmt, 7),
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::update_alert_settings(
  self : Store,
  enabled : Bool,
  tiers : Array[Int32],
  notify_owner_dm : Bool,
  notify_group : Bool,
  default_dialog_id : Int32,
  default_dialog_name : String,
  zombie_warning_days : Int32,
) -> AlertSettings raise @plugin_kit.ApiFail {
  let csv = format_tiers_csv(tiers)
  let zw = if zombie_warning_days < 1 {
    1
  } else if zombie_warning_days > 90 {
    90
  } else {
    zombie_warning_days
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE alert_settings SET enabled = ?1, tiers_csv = ?2, notify_owner_dm = ?3, notify_group = ?4, default_dialog_id = ?5, default_dialog_name = ?6, zombie_warning_days = ?7, updated_at = ?8 WHERE id = 1",
  )
  bind_int(stmt, 1, if enabled { 1 } else { 0 })
  bind_str(stmt, 2, csv)
  bind_int(stmt, 3, if notify_owner_dm { 1 } else { 0 })
  bind_int(stmt, 4, if notify_group { 1 } else { 0 })
  bind_int(stmt, 5, default_dialog_id)
  bind_str(stmt, 6, default_dialog_name.trim().to_owned())
  bind_int(stmt, 7, zw)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)
  self.get_alert_settings()
}

///|
pub fn Store::has_alert_sent(
  self : Store,
  dedup_key : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM alert_logs WHERE dedup_key = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, dedup_key)
  let mut exists = false
  try {
    if stmt.step() {
      exists = true
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  exists
}

///|
pub fn Store::insert_alert_log(
  self : Store,
  log : AlertLog,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO alert_logs (id, dedup_key, subscription_id, subscription_name, due_date, tier, channel, target_desc, delivered, message_summary, sent_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
  )
  bind_str(stmt, 1, log.id)
  bind_str(stmt, 2, log.dedup_key)
  bind_str(stmt, 3, log.subscription_id)
  bind_str(stmt, 4, log.subscription_name)
  bind_str(stmt, 5, log.due_date)
  bind_str(stmt, 6, log.tier)
  bind_str(stmt, 7, log.channel)
  bind_str(stmt, 8, log.target_desc)
  bind_int(stmt, 9, if log.delivered { 1 } else { 0 })
  bind_str(stmt, 10, log.message_summary)
  bind_str(stmt, 11, log.sent_at)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_alert_logs(
  self : Store,
  subscription_id~ : String = "",
  limit~ : Int32 = 50,
) -> Array[AlertLog] raise @plugin_kit.ApiFail {
  let lim = if limit < 1 { 50 } else if limit > 200 { 200 } else { limit }
  let stmt = if subscription_id != "" {
    let s = prepare_stmt(
      self.conn,
      "SELECT id, dedup_key, subscription_id, subscription_name, due_date, tier, channel, target_desc, delivered, message_summary, sent_at FROM alert_logs WHERE subscription_id = ?1 ORDER BY sent_at DESC LIMIT ?2",
    )
    bind_str(s, 1, subscription_id)
    bind_int(s, 2, lim)
    s
  } else {
    let s = prepare_stmt(
      self.conn,
      "SELECT id, dedup_key, subscription_id, subscription_name, due_date, tier, channel, target_desc, delivered, message_summary, sent_at FROM alert_logs ORDER BY sent_at DESC LIMIT ?1",
    )
    bind_int(s, 1, lim)
    s
  }
  let out : Array[AlertLog] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        dedup_key: col_str(stmt, 1),
        subscription_id: col_str(stmt, 2),
        subscription_name: col_str(stmt, 3),
        due_date: col_str(stmt, 4),
        tier: col_str(stmt, 5),
        channel: col_str(stmt, 6),
        target_desc: col_str(stmt, 7),
        delivered: col_int(stmt, 8) != 0,
        message_summary: col_str(stmt, 9),
        sent_at: col_str(stmt, 10),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid, token, name FROM bot_config WHERE id = 1",
  )
  let mut out : BotConfig = { userid: None, token: "", name: DEFAULT_BOT_NAME }
  try {
    if stmt.step() {
      out = {
        userid: col_opt_int(stmt, 0),
        token: col_str(stmt, 1),
        name: col_str(stmt, 2),
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO bot_config (id, userid, token, name) VALUES (1, ?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET userid = excluded.userid, token = excluded.token, name = excluded.name",
  )
  bind_opt_int(stmt, 1, cfg.userid)
  bind_str(stmt, 2, cfg.token)
  bind_str(stmt, 3, cfg.name)
  step_and_finalize(stmt)
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO known_admins (userid, updated_at) VALUES (?1, ?2) ON CONFLICT(userid) DO UPDATE SET updated_at = excluded.updated_at",
  )
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT userid FROM known_admins")
  let out : Array[Int32] = []
  try {
    while stmt.step() {
      let id = col_int(stmt, 0)
      if id > 0 {
        out.push(id)
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_known_owner_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT owner_id FROM subscriptions WHERE owner_id > 0",
  )
  let out : Array[Int32] = []
  try {
    while stmt.step() {
      let id = col_int(stmt, 0)
      if id > 0 {
        out.push(id)
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::count_user_expiring_badge(
  self : Store,
  userid : Int32,
  is_admin : Bool,
  today~ : String = "",
) -> Int32 raise @plugin_kit.ApiFail {
  let all = self.list_all_subscriptions(today~)
  let mut cnt : Int32 = 0
  for s in all {
    if s.status != "active" {
      continue
    }
    if !is_admin && s.owner_id != userid {
      continue
    }
    if s.days_until_due <= 7 {
      cnt += 1
    }
  }
  cnt
}

///|
fn read_seat_row(stmt : @sqlite3.Statement) -> SubscriptionSeat {
  {
    id: col_str(stmt, 0),
    subscription_id: col_str(stmt, 1),
    userid: col_int(stmt, 2),
    user_name: col_str(stmt, 3),
    user_avatar: col_str(stmt, 4),
    account_email: col_str(stmt, 5),
    assigned_date: col_str(stmt, 6),
    last_active_date: col_str(stmt, 7),
    status: normalize_seat_status(col_str(stmt, 8)),
    note: col_str(stmt, 9),
    created_at: col_str(stmt, 10),
    updated_at: col_str(stmt, 11),
  }
}

///|
const SEAT_SELECT_COLS : String = "id, subscription_id, userid, user_name, user_avatar, account_email, assigned_date, last_active_date, status, note, created_at, updated_at"

///|
pub fn Store::list_seats(
  self : Store,
  sub_id : String,
) -> Array[SubscriptionSeat] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{SEAT_SELECT_COLS} FROM subscription_seats WHERE subscription_id = ?1 ORDER BY CASE status WHEN 'idle' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, assigned_date DESC, created_at DESC",
  )
  bind_str(stmt, 1, sub_id)
  let out : Array[SubscriptionSeat] = []
  try {
    while stmt.step() {
      out.push(read_seat_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_all_seats_grouped(
  self : Store,
) -> Map[String, Array[SubscriptionSeat]] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{SEAT_SELECT_COLS} FROM subscription_seats ORDER BY subscription_id ASC, created_at ASC",
  )
  let out : Map[String, Array[SubscriptionSeat]] = Map([])
  try {
    while stmt.step() {
      let s = read_seat_row(stmt)
      match out.get(s.subscription_id) {
        Some(arr) => arr.push(s)
        None => out[s.subscription_id] = [s]
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_seat(
  self : Store,
  seat_id : String,
) -> SubscriptionSeat? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{SEAT_SELECT_COLS} FROM subscription_seats WHERE id = ?1",
  )
  bind_str(stmt, 1, seat_id)
  let mut found : SubscriptionSeat? = None
  try {
    if stmt.step() {
      found = Some(read_seat_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::create_seat(
  self : Store,
  seat_id : String,
  sub_id : String,
  input : SaveSeatInput,
  today~ : String = "",
) -> SubscriptionSeat raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let existing_sub = match self.get_subscription(sub_id, today=t) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("订阅记录不存在")
  }
  let uname = input.user_name.trim().to_owned()
  let email = input.account_email.trim().to_owned()
  if uname == "" && email == "" && input.userid <= 0 {
    raise @plugin_kit.BadRequest(
      "SEAT_USER_REQUIRED",
      "请选择使用成员或填写席位账号邮箱",
    )
  }
  let resolved_name = if uname != "" {
    uname
  } else if input.userid > 0 {
    "成员#\{input.userid}"
  } else {
    email
  }
  let assigned_date = if parse_ymd(input.assigned_date) is Some(_) {
    input.assigned_date.trim().to_owned()
  } else {
    t
  }
  let last_active_date = if parse_ymd(input.last_active_date) is Some(_) {
    input.last_active_date.trim().to_owned()
  } else {
    assigned_date
  }
  let status = normalize_seat_status(input.status)
  let now = @plugin_kit.now_iso()

  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO subscription_seats (id, subscription_id, userid, user_name, user_avatar, account_email, assigned_date, last_active_date, status, note, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
  )
  bind_str(ins, 1, seat_id)
  bind_str(ins, 2, sub_id)
  bind_int(ins, 3, input.userid)
  bind_str(ins, 4, resolved_name)
  bind_str(ins, 5, input.user_avatar.trim().to_owned())
  bind_str(ins, 6, email)
  bind_str(ins, 7, assigned_date)
  bind_str(ins, 8, last_active_date)
  bind_str(ins, 9, status)
  bind_str(ins, 10, input.note.trim().to_owned())
  bind_str(ins, 11, now)
  bind_str(ins, 12, now)
  step_and_finalize(ins)

  // Ensure seat_managed is enabled on parent subscription
  if !existing_sub.seat_managed {
    let new_total = if existing_sub.seat_total > 0 {
      existing_sub.seat_total
    } else {
      existing_sub.seat_summary.assigned_count + 1
    }
    let upd = prepare_stmt(
      self.conn,
      "UPDATE subscriptions SET seat_managed = 1, seat_total = ?1, updated_at = ?2 WHERE id = ?3",
    )
    bind_int(upd, 1, new_total)
    bind_str(upd, 2, now)
    bind_str(upd, 3, sub_id)
    step_and_finalize(upd)
  }

  match self.get_seat(seat_id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("创建席位记录后读取失败")
  }
}

///|
pub fn Store::update_seat(
  self : Store,
  sub_id : String,
  seat_id : String,
  input : SaveSeatInput,
) -> SubscriptionSeat raise @plugin_kit.ApiFail {
  let existing = match self.get_seat(seat_id) {
    Some(s) if s.subscription_id == sub_id => s
    _ => raise @plugin_kit.NotFound("席位记录不存在")
  }
  let uname = if input.user_name.trim().to_owned() != "" {
    input.user_name.trim().to_owned()
  } else {
    existing.user_name
  }
  let email = if input.account_email.trim().to_owned() != "" {
    input.account_email.trim().to_owned()
  } else {
    existing.account_email
  }
  let assigned_date = if parse_ymd(input.assigned_date) is Some(_) {
    input.assigned_date.trim().to_owned()
  } else {
    existing.assigned_date
  }
  let last_active_date = if parse_ymd(input.last_active_date) is Some(_) {
    input.last_active_date.trim().to_owned()
  } else {
    existing.last_active_date
  }
  let status = if input.status.trim().to_owned() != "" {
    normalize_seat_status(input.status)
  } else {
    existing.status
  }
  let userid = if input.userid > 0 { input.userid } else { existing.userid }
  let avatar = if input.user_avatar.trim().to_owned() != "" {
    input.user_avatar.trim().to_owned()
  } else {
    existing.user_avatar
  }
  let now = @plugin_kit.now_iso()

  let upd = prepare_stmt(
    self.conn,
    "UPDATE subscription_seats SET userid = ?1, user_name = ?2, user_avatar = ?3, account_email = ?4, assigned_date = ?5, last_active_date = ?6, status = ?7, note = ?8, updated_at = ?9 WHERE id = ?10",
  )
  bind_int(upd, 1, userid)
  bind_str(upd, 2, uname)
  bind_str(upd, 3, avatar)
  bind_str(upd, 4, email)
  bind_str(upd, 5, assigned_date)
  bind_str(upd, 6, last_active_date)
  bind_str(upd, 7, status)
  bind_str(upd, 8, input.note.trim().to_owned())
  bind_str(upd, 9, now)
  bind_str(upd, 10, seat_id)
  step_and_finalize(upd)

  match self.get_seat(seat_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("席位记录不存在")
  }
}

///|
pub fn Store::reclaim_seat(
  self : Store,
  sub_id : String,
  seat_id : String,
  note~ : String = "",
) -> SubscriptionSeat raise @plugin_kit.ApiFail {
  let existing = match self.get_seat(seat_id) {
    Some(s) if s.subscription_id == sub_id => s
    _ => raise @plugin_kit.NotFound("席位记录不存在")
  }
  let clean_note = note.trim().to_owned()
  let next_note = if clean_note != "" {
    clean_note
  } else if existing.note != "" {
    "\{existing.note}（已回收）"
  } else {
    "已一键回收闲置席位"
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE subscription_seats SET status = 'reclaimed', note = ?1, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(upd, 1, next_note)
  bind_str(upd, 2, now)
  bind_str(upd, 3, seat_id)
  step_and_finalize(upd)
  match self.get_seat(seat_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("席位记录不存在")
  }
}

///|
pub fn Store::delete_seat(
  self : Store,
  sub_id : String,
  seat_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  match self.get_seat(seat_id) {
    Some(s) if s.subscription_id == sub_id => ()
    _ => raise @plugin_kit.NotFound("席位记录不存在")
  }
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM subscription_seats WHERE id = ?1",
  )
  bind_str(stmt, 1, seat_id)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_department_budgets(
  self : Store,
) -> Array[DepartmentBudget] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT department, annual_limit_cny, warning_threshold_pct, note, updated_by, updated_at FROM department_budgets ORDER BY department ASC",
  )
  let out : Array[DepartmentBudget] = []
  try {
    while stmt.step() {
      let thr = col_int(stmt, 2)
      out.push({
        department: col_str(stmt, 0),
        annual_limit_cny: round_money(col_double(stmt, 1)),
        warning_threshold_pct: if thr < 1 || thr > 100 { 85 } else { thr },
        note: col_str(stmt, 3),
        updated_by: col_int(stmt, 4),
        updated_at: col_str(stmt, 5),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::upsert_department_budget(
  self : Store,
  department : String,
  annual_limit_cny : Double,
  warning_threshold_pct : Int32,
  note : String,
  updated_by : Int32,
) -> DepartmentBudget raise @plugin_kit.ApiFail {
  let dept = department.trim().to_owned()
  if dept == "" {
    raise @plugin_kit.BadRequest("DEPT_REQUIRED", "请填写或选择部门名称")
  }
  if annual_limit_cny <= 0.0 {
    raise @plugin_kit.BadRequest(
      "INVALID_BUDGET_LIMIT",
      "部门年度预算上限必须大于 0",
    )
  }
  let thr = if warning_threshold_pct < 10 {
    10
  } else if warning_threshold_pct > 100 {
    100
  } else {
    warning_threshold_pct
  }
  let limit = round_money(annual_limit_cny)
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO department_budgets (department, annual_limit_cny, warning_threshold_pct, note, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(department) DO UPDATE SET annual_limit_cny = excluded.annual_limit_cny, warning_threshold_pct = excluded.warning_threshold_pct, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, dept)
  bind_double(stmt, 2, limit)
  bind_int(stmt, 3, thr)
  bind_str(stmt, 4, note.trim().to_owned())
  bind_int(stmt, 5, updated_by)
  bind_str(stmt, 6, now)
  step_and_finalize(stmt)

  {
    department: dept,
    annual_limit_cny: limit,
    warning_threshold_pct: thr,
    note: note.trim().to_owned(),
    updated_by,
    updated_at: now,
  }
}

///|
pub fn Store::delete_department_budget(
  self : Store,
  department : String,
) -> Unit raise @plugin_kit.ApiFail {
  let dept = department.trim().to_owned()
  if dept == "" {
    raise @plugin_kit.BadRequest("DEPT_REQUIRED", "请指定要删除预算的部门名称")
  }
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM department_budgets WHERE department = ?1",
  )
  bind_str(stmt, 1, dept)
  step_and_finalize(stmt)
}

///|
pub fn Store::insert_price_history_point(
  self : Store,
  subscription_id : String,
  recorded_date : String,
  amount : Double,
  currency : String,
  exchange_rate : Double,
  source : String,
  note : String,
) -> Unit raise @plugin_kit.ApiFail {
  let id = next_sync_id("ph")
  let rate = if exchange_rate > 0.0 {
    exchange_rate
  } else {
    default_exchange_rate(currency)
  }
  let amt = round_money(amount)
  let cny = compute_cost_cny(amt, rate)
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO subscription_price_history (id, subscription_id, recorded_date, amount, currency, exchange_rate, amount_cny, source, note, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, subscription_id)
  bind_str(stmt, 3, recorded_date)
  bind_double(stmt, 4, amt)
  bind_str(stmt, 5, normalize_currency(currency))
  bind_double(stmt, 6, rate)
  bind_double(stmt, 7, cny)
  bind_str(stmt, 8, source)
  bind_str(stmt, 9, note)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
}

///|
fn read_price_history_row(stmt : @sqlite3.Statement) -> PriceHistoryPoint {
  {
    id: col_str(stmt, 0),
    subscription_id: col_str(stmt, 1),
    recorded_date: col_str(stmt, 2),
    amount: round_money(col_double(stmt, 3)),
    currency: col_str(stmt, 4),
    exchange_rate: col_double(stmt, 5),
    amount_cny: round_money(col_double(stmt, 6)),
    source: col_str(stmt, 7),
    note: col_str(stmt, 8),
    created_at: col_str(stmt, 9),
  }
}

///|
pub fn Store::list_price_history(
  self : Store,
  sub_id : String,
) -> Array[PriceHistoryPoint] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, subscription_id, recorded_date, amount, currency, exchange_rate, amount_cny, source, note, created_at FROM subscription_price_history WHERE subscription_id = ?1 ORDER BY recorded_date ASC, created_at ASC, rowid ASC",
  )
  bind_str(stmt, 1, sub_id)
  let out : Array[PriceHistoryPoint] = []
  try {
    while stmt.step() {
      out.push(read_price_history_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_all_price_history_grouped(
  self : Store,
) -> Map[String, Array[PriceHistoryPoint]] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, subscription_id, recorded_date, amount, currency, exchange_rate, amount_cny, source, note, created_at FROM subscription_price_history ORDER BY subscription_id ASC, recorded_date ASC, created_at ASC, rowid ASC",
  )
  let out : Map[String, Array[PriceHistoryPoint]] = Map([])
  try {
    while stmt.step() {
      let pt = read_price_history_row(stmt)
      match out.get(pt.subscription_id) {
        Some(arr) => arr.push(pt)
        None => out[pt.subscription_id] = [pt]
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn dedup_import_key(name : String, vendor : String) -> String {
  "\{name.trim().to_owned().to_lower()}::\{vendor.trim().to_owned().to_lower()}"
}

///|
pub fn Store::import_subscriptions(
  self : Store,
  inputs : Array[SaveSubscriptionInput],
  created_by : Int32,
  skip_duplicates~ : Bool = true,
  today~ : String = "",
) -> BatchImportResult raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let existing = self.list_all_subscriptions(today=t)
  let seen_keys : Map[String, Bool] = Map([])
  for s in existing {
    if s.status != "archived" {
      seen_keys[dedup_import_key(s.name, s.vendor)] = true
    }
  }

  let created_ids : Array[String] = []
  let skipped : Array[BatchImportRowIssue] = []
  let errors : Array[BatchImportRowIssue] = []

  for idx, inp in inputs {
    let row_num : Int32 = idx + 1
    let clean_name = inp.name.trim().to_owned()
    if clean_name == "" {
      errors.push({
        row_index: row_num,
        name: "",
        reason: "服务名称不能为空",
      })
      continue
    }
    let key = dedup_import_key(clean_name, inp.vendor)
    if skip_duplicates && seen_keys.contains(key) {
      skipped.push({
        row_index: row_num,
        name: clean_name,
        reason: "已存在同名同供应商的活跃订阅，已跳过",
      })
      continue
    }
    let id = next_sync_id("sub")
    try {
      let created = self.create_subscription(id, inp, created_by, today=t)
      created_ids.push(created.id)
      seen_keys[key] = true
    } catch {
      e =>
        errors.push({
          row_index: row_num,
          name: clean_name,
          reason: @plugin_kit.api_fail_message(@plugin_kit.to_api_fail(e)),
        })
    }
  }

  {
    total_rows: inputs.length(),
    imported_count: created_ids.length(),
    skipped_count: skipped.length(),
    failed_count: errors.length(),
    created_ids,
    skipped,
    errors,
  }
}
