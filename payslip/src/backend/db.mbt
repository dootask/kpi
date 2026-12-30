///|
/// SQLite WAL persistence layer for DooTask Payslip.
/// 100% schema, column, migration, and behavior compatible with legacy `src/src/lib/db.ts`.

///|
pub struct Store {
  db_path : String
  seed_owner_id : Int32
  skip_seed : Bool
  mut conn : @sqlite3.Connection?
}

///|
const CREATE_PAYSLIPS : String =
  #|CREATE TABLE IF NOT EXISTS payslips (
  #|  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  #|  user_id     INTEGER NOT NULL,
  #|  period      TEXT    NOT NULL,
  #|  gross       INTEGER NOT NULL DEFAULT 0,
  #|  deduction   INTEGER NOT NULL DEFAULT 0,
  #|  net         INTEGER NOT NULL DEFAULT 0,
  #|  items       TEXT,
  #|  remark      TEXT,
  #|  status      TEXT    NOT NULL DEFAULT 'issued',
  #|  issued_at   TEXT,
  #|  scheduled_at TEXT,
  #|  batch_id    INTEGER,
  #|  notify_status TEXT,
  #|  notified_at TEXT,
  #|  viewed_at   TEXT,
  #|  acknowledged_at TEXT,
  #|  feedback    TEXT,
  #|  signature   TEXT,
  #|  created_by  INTEGER NOT NULL,
  #|  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  #|  updated_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  #|  UNIQUE(user_id, period)
  #|);

///|
const CREATE_BATCHES : String =
  #|CREATE TABLE IF NOT EXISTS payslip_batches (
  #|  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  #|  period        TEXT    NOT NULL,
  #|  intent_status TEXT    NOT NULL,
  #|  total         INTEGER NOT NULL DEFAULT 0,
  #|  created_by    INTEGER NOT NULL,
  #|  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
  #|);

///|
const CREATE_TEMPLATES : String =
  #|CREATE TABLE IF NOT EXISTS salary_templates (
  #|  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  #|  name        TEXT    NOT NULL,
  #|  items       TEXT,
  #|  created_by  INTEGER NOT NULL,
  #|  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  #|  updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
  #|);

///|
const CREATE_SYS_SETTINGS : String =
  #|CREATE TABLE IF NOT EXISTS sys_settings (
  #|  key        TEXT PRIMARY KEY,
  #|  value      TEXT,
  #|  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  #|);

///|
const CREATE_AUDIT_LOG : String =
  #|CREATE TABLE IF NOT EXISTS audit_log (
  #|  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  #|  actor_user_id INTEGER NOT NULL,
  #|  action        TEXT    NOT NULL,
  #|  target_type   TEXT,
  #|  target_id     TEXT,
  #|  detail        TEXT,
  #|  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
  #|);

///|
const CREATE_ACK_ARCHIVE : String =
  #|CREATE TABLE IF NOT EXISTS payslip_ack_archive (
  #|  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  #|  payslip_id      INTEGER NOT NULL,
  #|  user_id         INTEGER NOT NULL,
  #|  period          TEXT    NOT NULL,
  #|  gross           INTEGER NOT NULL,
  #|  deduction       INTEGER NOT NULL,
  #|  net             INTEGER NOT NULL,
  #|  items           TEXT,
  #|  acknowledged_at TEXT    NOT NULL,
  #|  feedback        TEXT,
  #|  signature       TEXT,
  #|  reason          TEXT,
  #|  archived_by     INTEGER NOT NULL DEFAULT 0,
  #|  archived_at     TEXT    NOT NULL DEFAULT (datetime('now'))
  #|);

///|
const CREATE_DISPUTES : String =
  #|CREATE TABLE IF NOT EXISTS payslip_disputes (
  #|  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  #|  payslip_id  INTEGER NOT NULL,
  #|  user_id     INTEGER NOT NULL,
  #|  message     TEXT    NOT NULL,
  #|  status      TEXT    NOT NULL DEFAULT 'open',
  #|  admin_reply TEXT,
  #|  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  #|  resolved_at TEXT
  #|);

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
fn conn_changes(conn : @sqlite3.Connection) -> Int32 {
  (conn.changes() catch { _ => 0L }).to_int()
}

///|
fn step_row(stmt : @sqlite3.Statement) -> Bool raise @plugin_kit.ApiFail {
  stmt.step() catch {
    e => raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
  }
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
fn col_opt_int64(stmt : @sqlite3.Statement, index : Int32) -> Int64? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => Some(i)
    @sqlite3.Real(d) => Some(d.to_int64())
    @sqlite3.Text(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int64(t) catch { _ => return None })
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
    Some(s) => stmt.bind(index~, @sqlite3.Text(s)) catch { _ => () }
    None => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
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
fn round_to_int64(d : Double) -> Int64 {
  if d >= 0.0 {
    (d + 0.5).to_int64()
  } else {
    (d - 0.5).to_int64()
  }
}

///|
fn Store::get_conn(self : Store) -> @sqlite3.Connection raise @plugin_kit.ApiFail {
  match self.conn {
    Some(c) => c
    None => {
      self.reopen()
      match self.conn {
        Some(c) => c
        None => raise @plugin_kit.Internal("SQLite connection unavailable")
      }
    }
  }
}

///|
pub fn Store::open(
  db_path : String,
  seed_owner_id~ : Int32 = 1,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let store : Store = { db_path, seed_owner_id, skip_seed, conn: None }
  store.reopen()
  store
}

///|
pub fn Store::reopen(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.conn is Some(_) {
    return
  }
  let conn = @sqlite3.Connection::open(self.db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{self.db_path}': \{@debug.to_string(e)}",
      )
  }
  errdefer { conn.close() catch { _ => () } }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL;\nPRAGMA busy_timeout = 5000;",
  )
  migrate_db(conn)
  if !self.skip_seed {
    seed_db(conn, self.seed_owner_id)
  }
  self.conn = Some(conn)
}

///|
pub fn Store::close(self : Store) -> Unit {
  if self.conn is Some(c) {
    c.close() catch { _ => () }
    self.conn = None
  }
}

///|
/// Execute a consistent online SQLite snapshot into `target_path` via `VACUUM INTO`.
pub fn Store::vacuum_into(
  self : Store,
  target_path : String,
) -> Unit raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(conn, "VACUUM INTO ?")
  bind_str(stmt, 1, target_path)
  step_and_finalize(stmt)
}

///|
fn table_columns(
  conn : @sqlite3.Connection,
  table : String,
) -> Array[(String, String)] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, "PRAGMA table_info(\{table})")
  let cols : Array[(String, String)] = []
  try {
    while stmt.step() {
      let name = col_str(stmt, 1)
      let col_type = col_str(stmt, 2)
      cols.push((name, col_type))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("PRAGMA table_info failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  cols
}

///|
fn add_column_if_missing(
  conn : @sqlite3.Connection,
  table : String,
  col : String,
  ddl : String,
) -> Unit raise @plugin_kit.ApiFail {
  let cols = table_columns(conn, table)
  for c in cols {
    if c.0 == col {
      return
    }
  }
  exec_sql(conn, "ALTER TABLE \{table} ADD COLUMN \{ddl}")
}

///|
/// Legacy yuan (REAL) -> cents (INTEGER) idempotent migration (matches `db.ts`).
fn migrate_money_to_cents_if_needed(
  conn : @sqlite3.Connection,
) -> Unit raise @plugin_kit.ApiFail {
  let cols = table_columns(conn, "payslips")
  let mut gross_type : String? = None
  for c in cols {
    if c.0 == "gross" {
      gross_type = Some(c.1.to_upper())
      break
    }
  }
  match gross_type {
    None => return
    Some(t) if t.contains("INT") => return
    Some(_) => ()
  }
  exec_sql(conn, "BEGIN IMMEDIATE")
  errdefer { exec_sql(conn, "ROLLBACK") catch { _ => () } }
  exec_sql(conn, "ALTER TABLE payslips RENAME TO payslips_legacy")
  exec_sql(conn, CREATE_PAYSLIPS)
  let sel = prepare_stmt(
    conn,
    "SELECT id, user_id, period, gross, deduction, net, items, remark, created_by, created_at, updated_at FROM payslips_legacy",
  )
  let legacy_rows : Array[
    (Int32, Int32, String, Double, Double, Double, String?, String?, Int32, String, String),
  ] = []
  while step_row(sel) {
    legacy_rows.push(
      (
        col_int(sel, 0),
        col_int(sel, 1),
        col_str(sel, 2),
        col_double(sel, 3),
        col_double(sel, 4),
        col_double(sel, 5),
        col_opt_str(sel, 6),
        col_opt_str(sel, 7),
        col_int(sel, 8),
        col_str(sel, 9),
        col_str(sel, 10),
      ),
    )
  }
  sel.finalize() catch { _ => () }

  for r in legacy_rows {
    let scaled_items = scale_legacy_items_json(r.6)
    let ins = prepare_stmt(
      conn,
      "INSERT INTO payslips (id, user_id, period, gross, deduction, net, items, remark, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_int(ins, 1, r.0)
    bind_int(ins, 2, r.1)
    bind_str(ins, 3, r.2)
    bind_int64(ins, 4, round_to_int64(r.3 * 100.0))
    bind_int64(ins, 5, round_to_int64(r.4 * 100.0))
    bind_int64(ins, 6, round_to_int64(r.5 * 100.0))
    bind_str(ins, 7, scaled_items)
    bind_opt_str(ins, 8, r.7)
    bind_int(ins, 9, r.8)
    bind_str(ins, 10, r.9)
    bind_str(ins, 11, r.10)
    step_and_finalize(ins)
  }
  exec_sql(conn, "DROP TABLE payslips_legacy")
  exec_sql(conn, "COMMIT")
}

///|
fn scale_legacy_items_json(raw : String?) -> String {
  match raw {
    None => "[]"
    Some(s) => {
      let parsed = @json.parse(s) catch { _ => return "[]" }
      match parsed {
        Array(arr) => {
          let out : Array[Json] = []
          for item in arr {
            match item {
              Object(m) => {
                let label = match m.get("label") {
                  Some(String(l)) => l
                  _ => continue
                }
                let amount = match m.get("amount") {
                  Some(Number(n, ..)) => round_to_int64(n * 100.0)
                  _ => continue
                }
                let t = match m.get("type") {
                  Some(String("earning")) => "earning"
                  Some(String("deduction")) => "deduction"
                  _ => continue
                }
                let obj : Map[String, Json] = Map([])
                obj["label"] = Json::string(label)
                obj["amount"] = Json::number(amount.to_double())
                obj["type"] = Json::string(t)
                out.push(Json::object(obj))
              }
              _ => ()
            }
          }
          Json::array(out).stringify()
        }
        _ => "[]"
      }
    }
  }
}

///|
fn migrate_db(conn : @sqlite3.Connection) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(conn, CREATE_PAYSLIPS)
  exec_sql(conn, CREATE_TEMPLATES)
  exec_sql(conn, CREATE_BATCHES)
  exec_sql(conn, CREATE_SYS_SETTINGS)
  exec_sql(conn, CREATE_AUDIT_LOG)
  exec_sql(conn, CREATE_ACK_ARCHIVE)
  exec_sql(conn, CREATE_DISPUTES)
  exec_sql(
    conn,
    "CREATE INDEX IF NOT EXISTS idx_ack_archive_payslip ON payslip_ack_archive(payslip_id);\n" +
    "CREATE INDEX IF NOT EXISTS idx_disputes_payslip ON payslip_disputes(payslip_id);\n" +
    "CREATE INDEX IF NOT EXISTS idx_disputes_user ON payslip_disputes(user_id);\n" +
    "CREATE INDEX IF NOT EXISTS idx_disputes_status ON payslip_disputes(status);\n" +
    "CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_log(target_type, target_id);\n" +
    "CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor_user_id);\n" +
    "CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);",
  )

  migrate_money_to_cents_if_needed(conn)

  add_column_if_missing(
    conn,
    "payslips",
    "status",
    "status TEXT NOT NULL DEFAULT 'issued'",
  )
  add_column_if_missing(conn, "payslips", "issued_at", "issued_at TEXT")
  add_column_if_missing(conn, "payslips", "scheduled_at", "scheduled_at TEXT")
  add_column_if_missing(conn, "payslips", "batch_id", "batch_id INTEGER")
  add_column_if_missing(conn, "payslips", "notify_status", "notify_status TEXT")
  add_column_if_missing(conn, "payslips", "notified_at", "notified_at TEXT")
  add_column_if_missing(conn, "payslips", "viewed_at", "viewed_at TEXT")
  add_column_if_missing(
    conn,
    "payslips",
    "acknowledged_at",
    "acknowledged_at TEXT",
  )
  add_column_if_missing(conn, "payslips", "feedback", "feedback TEXT")
  add_column_if_missing(conn, "payslips", "signature", "signature TEXT")

  exec_sql(
    conn,
    "UPDATE payslips SET issued_at = created_at WHERE status = 'issued' AND issued_at IS NULL;\n" +
    "CREATE INDEX IF NOT EXISTS idx_payslips_user ON payslips(user_id);\n" +
    "CREATE INDEX IF NOT EXISTS idx_payslips_period ON payslips(period);\n" +
    "CREATE INDEX IF NOT EXISTS idx_payslips_status ON payslips(status);\n" +
    "CREATE INDEX IF NOT EXISTS idx_payslips_scheduled ON payslips(scheduled_at);\n" +
    "CREATE INDEX IF NOT EXISTS idx_payslips_batch ON payslips(batch_id);",
  )
}

///|
fn seed_db(
  conn : @sqlite3.Connection,
  owner : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let cnt_stmt = prepare_stmt(conn, "SELECT COUNT(*) FROM payslips")
  let mut count : Int32 = 0
  if step_row(cnt_stmt) {
    count = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }
  if count > 0 {
    return
  }
  let items : Array[PayslipItem] = [
    { label: "基本工资", amount: 1_200_000L, item_type: "earning" },
    { label: "绩效奖金", amount: 300_000L, item_type: "earning" },
    { label: "社保个人部分", amount: 150_000L, item_type: "deduction" },
    { label: "个人所得税", amount: 80_000L, item_type: "deduction" },
  ]
  let items_json = Json::array(items.map(fn(it) { it.to_json() })).stringify()
  let gross : Int64 = 1_500_000L
  let deduction : Int64 = 230_000L
  let net = gross - deduction
  let offsets : Array[Int32] = [0, -1]
  for off in offsets {
    let p_stmt = prepare_stmt(
      conn,
      "SELECT strftime('%Y-%m', 'now', ? || ' months')",
    )
    bind_str(p_stmt, 1, off.to_string())
    let mut period = "2026-01"
    if step_row(p_stmt) {
      period = col_str(p_stmt, 0)
    }
    p_stmt.finalize() catch { _ => () }
    let ins = prepare_stmt(
      conn,
      "INSERT INTO payslips (user_id, period, gross, deduction, net, items, remark, status, issued_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'issued', datetime('now'), ?)",
    )
    bind_int(ins, 1, owner)
    bind_str(ins, 2, period)
    bind_int64(ins, 3, gross)
    bind_int64(ins, 4, deduction)
    bind_int64(ins, 5, net)
    bind_str(ins, 6, items_json)
    bind_opt_str(
      ins,
      7,
      if off == 0 {
        Some("示例工资条，可在管理界面删除或覆盖")
      } else {
        None
      },
    )
    bind_int(ins, 8, owner)
    step_and_finalize(ins)
  }
}

///|
pub fn parse_items_json(raw : String?) -> Array[PayslipItem] {
  match raw {
    None => []
    Some(s) => {
      let parsed = @json.parse(s) catch { _ => return [] }
      match parsed {
        Array(arr) => {
          let out : Array[PayslipItem] = []
          for item in arr {
            match item {
              Object(m) => {
                let label = match m.get("label") {
                  Some(String(l)) => l
                  _ => continue
                }
                let amount = match m.get("amount") {
                  Some(Number(n, ..)) => round_to_int64(n)
                  _ => continue
                }
                let t = match m.get("type") {
                  Some(String("earning")) => "earning"
                  Some(String("deduction")) => "deduction"
                  _ => continue
                }
                out.push({ label, amount, item_type: t })
              }
              _ => ()
            }
          }
          out
        }
        _ => []
      }
    }
  }
}

///|
const PAYSLIP_SELECT_COLS : String =
  "id, user_id, period, gross, deduction, net, items, remark, status, issued_at, scheduled_at, batch_id, notify_status, notified_at, viewed_at, acknowledged_at, feedback, (signature IS NOT NULL AND signature != ''), created_by, created_at, updated_at"

///|
fn read_payslip_row(stmt : @sqlite3.Statement) -> Payslip {
  {
    id: col_int(stmt, 0),
    user_id: col_int(stmt, 1),
    period: col_str(stmt, 2),
    gross: col_int64(stmt, 3),
    deduction: col_int64(stmt, 4),
    net: col_int64(stmt, 5),
    items: parse_items_json(col_opt_str(stmt, 6)),
    remark: col_opt_str(stmt, 7),
    status: col_str(stmt, 8),
    issued_at: col_opt_str(stmt, 9),
    scheduled_at: col_opt_str(stmt, 10),
    batch_id: col_opt_int(stmt, 11),
    notify_status: col_opt_str(stmt, 12),
    notified_at: col_opt_str(stmt, 13),
    viewed_at: col_opt_str(stmt, 14),
    acknowledged_at: col_opt_str(stmt, 15),
    feedback: col_opt_str(stmt, 16),
    has_signature: col_int(stmt, 17) != 0,
    created_by: col_int(stmt, 18),
    created_at: col_str(stmt, 19),
    updated_at: col_str(stmt, 20),
    employee_name: None,
    locked: None,
  }
}

///|
fn bind_value_list(
  stmt : @sqlite3.Statement,
  params : Array[@sqlite3.Value],
) -> Unit {
  for i, v in params {
    stmt.bind(index=i + 1, v) catch { _ => () }
  }
}

///|
pub fn Store::list_payslips(
  self : Store,
  user_id? : Int32,
  period? : String,
  status? : String,
  user_ids? : Array[Int32],
  search? : String,
  page? : Int32,
  page_size? : Int32,
) -> PayslipPage raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let where_parts : Array[String] = []
  let params : Array[@sqlite3.Value] = []

  match user_id {
    Some(uid) => {
      where_parts.push("user_id = ?")
      where_parts.push("status = 'issued'")
      params.push(@sqlite3.Integer(uid.to_int64()))
    }
    None => {
      if status is Some(st) && st != "" {
        where_parts.push("status = ?")
        params.push(@sqlite3.Text(st))
      }
      if user_ids is Some(uids) {
        if uids.is_empty() {
          return { items: [], total: 0, page: 1, page_size: 0 }
        }
        let ph = StringBuilder()
        for i, uid in uids {
          if i > 0 {
            ph.write_string(", ")
          }
          ph.write_char('?')
          params.push(@sqlite3.Integer(uid.to_int64()))
        }
        where_parts.push("user_id IN (\{ph.to_string()})")
      }
      if search is Some(s) {
        let trimmed = s.trim().to_owned()
        if trimmed != "" {
          where_parts.push("CAST(user_id AS TEXT) LIKE ?")
          params.push(@sqlite3.Text("%\{trimmed}%"))
        }
      }
    }
  }

  if period is Some(p) && p != "" {
    where_parts.push("period = ?")
    params.push(@sqlite3.Text(p))
  }

  let clause = if where_parts.is_empty() {
    ""
  } else {
    let buf = StringBuilder()
    buf.write_string("WHERE ")
    for i, part in where_parts {
      if i > 0 {
        buf.write_string(" AND ")
      }
      buf.write_string(part)
    }
    buf.to_string()
  }

  let cnt_stmt = prepare_stmt(conn, "SELECT COUNT(*) FROM payslips \{clause}")
  bind_value_list(cnt_stmt, params)
  let mut total : Int32 = 0
  if step_row(cnt_stmt) {
    total = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }

  let paged = match (page, page_size) {
    (Some(p), Some(ps)) if p > 0 && ps > 0 => true
    _ => false
  }
  let mut sql = "SELECT \{PAYSLIP_SELECT_COLS} FROM payslips \{clause} ORDER BY period DESC, id DESC"
  let row_params : Array[@sqlite3.Value] = []
  for v in params {
    row_params.push(v)
  }
  if paged {
    let p = page.unwrap_or(1)
    let ps = page_size.unwrap_or(10)
    sql = "\{sql} LIMIT ? OFFSET ?"
    row_params.push(@sqlite3.Integer(ps.to_int64()))
    row_params.push(@sqlite3.Integer(((p - 1) * ps).to_int64()))
  }
  let stmt = prepare_stmt(conn, sql)
  bind_value_list(stmt, row_params)
  let items : Array[Payslip] = []
  try {
    while step_row(stmt) {
      items.push(read_payslip_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_payslips failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  {
    items,
    total,
    page: if paged { page.unwrap_or(1) } else { 1 },
    page_size: if paged { page_size.unwrap_or(total) } else { total },
  }
}

///|
pub fn Store::distinct_payslip_user_ids(
  self : Store,
  period? : String,
  status? : String,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let where_parts : Array[String] = []
  let params : Array[@sqlite3.Value] = []
  if status is Some(st) && st != "" {
    where_parts.push("status = ?")
    params.push(@sqlite3.Text(st))
  }
  if period is Some(p) && p != "" {
    where_parts.push("period = ?")
    params.push(@sqlite3.Text(p))
  }
  let clause = if where_parts.is_empty() {
    ""
  } else {
    let buf = StringBuilder()
    buf.write_string("WHERE ")
    for i, part in where_parts {
      if i > 0 {
        buf.write_string(" AND ")
      }
      buf.write_string(part)
    }
    buf.to_string()
  }
  let stmt = prepare_stmt(conn, "SELECT DISTINCT user_id FROM payslips \{clause}")
  bind_value_list(stmt, params)
  let out : Array[Int32] = []
  while step_row(stmt) {
    out.push(col_int(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::upsert_payslip(
  self : Store,
  input : PayslipInput,
  created_by : Int32,
  status~ : String = "issued",
  batch_id~ : Int32? = None,
  scheduled_at~ : String? = None,
) -> Payslip raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let net = input.gross - input.deduction
  let items_json = Json::array(input.items.map(fn(it) { it.to_json() })).stringify()
  let remark : String? = match input.remark {
    Some(r) => {
      let t = r.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
    None => None
  }
  let sql =
    "INSERT INTO payslips (user_id, period, gross, deduction, net, items, remark, status, issued_at, scheduled_at, batch_id, created_by) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, " +
    "CASE WHEN ? = 'issued' THEN datetime('now') ELSE NULL END, " +
    "CASE WHEN ? = 'scheduled' THEN datetime(?) ELSE NULL END, " +
    "?, ?) " +
    "ON CONFLICT(user_id, period) DO UPDATE SET " +
    "gross = excluded.gross, " +
    "deduction = excluded.deduction, " +
    "net = excluded.net, " +
    "items = excluded.items, " +
    "remark = excluded.remark, " +
    "status = excluded.status, " +
    "issued_at = CASE WHEN excluded.status = 'issued' THEN datetime('now') ELSE payslips.issued_at END, " +
    "scheduled_at = excluded.scheduled_at, " +
    "viewed_at = CASE WHEN excluded.status IN ('issued', 'scheduled') THEN NULL ELSE payslips.viewed_at END, " +
    "acknowledged_at = CASE WHEN excluded.status IN ('issued', 'scheduled') THEN NULL ELSE payslips.acknowledged_at END, " +
    "feedback = CASE WHEN excluded.status IN ('issued', 'scheduled') THEN NULL ELSE payslips.feedback END, " +
    "signature = CASE WHEN excluded.status IN ('issued', 'scheduled') THEN NULL ELSE payslips.signature END, " +
    "batch_id = excluded.batch_id, " +
    "updated_at = datetime('now') " +
    "RETURNING \{PAYSLIP_SELECT_COLS}"
  let stmt = prepare_stmt(conn, sql)
  bind_int(stmt, 1, input.user_id)
  bind_str(stmt, 2, input.period)
  bind_int64(stmt, 3, input.gross)
  bind_int64(stmt, 4, input.deduction)
  bind_int64(stmt, 5, net)
  bind_str(stmt, 6, items_json)
  bind_opt_str(stmt, 7, remark)
  bind_str(stmt, 8, status)
  bind_str(stmt, 9, status)
  bind_str(stmt, 10, status)
  bind_opt_str(stmt, 11, scheduled_at)
  bind_opt_int(stmt, 12, batch_id)
  bind_int(stmt, 13, created_by)
  let row = if step_row(stmt) {
    Some(read_payslip_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  match row {
    Some(p) => p
    None => raise @plugin_kit.Internal("upsert_payslip returned no row")
  }
}

///|
pub fn Store::set_payslip_status(
  self : Store,
  id : Int32,
  status : String,
) -> Payslip? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let sql =
    "UPDATE payslips SET " +
    "status = ?, " +
    "issued_at = CASE WHEN ? = 'issued' THEN datetime('now') ELSE issued_at END, " +
    "scheduled_at = NULL, " +
    "viewed_at = CASE WHEN ? = 'issued' THEN NULL ELSE viewed_at END, " +
    "acknowledged_at = CASE WHEN ? = 'issued' THEN NULL ELSE acknowledged_at END, " +
    "feedback = CASE WHEN ? = 'issued' THEN NULL ELSE feedback END, " +
    "signature = CASE WHEN ? = 'issued' THEN NULL ELSE signature END, " +
    "updated_at = datetime('now') " +
    "WHERE id = ? " +
    "RETURNING \{PAYSLIP_SELECT_COLS}"
  let stmt = prepare_stmt(conn, sql)
  bind_str(stmt, 1, status)
  bind_str(stmt, 2, status)
  bind_str(stmt, 3, status)
  bind_str(stmt, 4, status)
  bind_str(stmt, 5, status)
  bind_str(stmt, 6, status)
  bind_int(stmt, 7, id)
  let row = if step_row(stmt) { Some(read_payslip_row(stmt)) } else { None }
  stmt.finalize() catch { _ => () }
  row
}

///|
pub fn Store::delete_payslip(
  self : Store,
  id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(conn, "DELETE FROM payslips WHERE id = ?")
  bind_int(stmt, 1, id)
  step_and_finalize(stmt)
  conn_changes(conn) > 0
}

///|
pub fn Store::get_payslip(
  self : Store,
  id : Int32,
) -> Payslip? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT \{PAYSLIP_SELECT_COLS} FROM payslips WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  let row = if step_row(stmt) { Some(read_payslip_row(stmt)) } else { None }
  stmt.finalize() catch { _ => () }
  row
}

///|
pub fn Store::get_payslip_by_user_period(
  self : Store,
  user_id : Int32,
  period : String,
) -> Payslip? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT \{PAYSLIP_SELECT_COLS} FROM payslips WHERE user_id = ? AND period = ?",
  )
  bind_int(stmt, 1, user_id)
  bind_str(stmt, 2, period)
  let row = if step_row(stmt) { Some(read_payslip_row(stmt)) } else { None }
  stmt.finalize() catch { _ => () }
  row
}

///|
/// Archive acknowledged payslip snapshot before destructive overwrite/reissue/reschedule.
pub fn Store::archive_ack_by_id(
  self : Store,
  id : Int32,
  reason : String,
  actor_user_id : Int32,
) -> AckArchiveMeta? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let sel = prepare_stmt(
    conn,
    "SELECT id, user_id, period, gross, deduction, net, items, acknowledged_at, feedback, signature FROM payslips WHERE id = ?",
  )
  bind_int(sel, 1, id)
  if !step_row(sel) {
    sel.finalize() catch { _ => () }
    return None
  }
  let pid = col_int(sel, 0)
  let uid = col_int(sel, 1)
  let period = col_str(sel, 2)
  let gross = col_int64(sel, 3)
  let deduction = col_int64(sel, 4)
  let net = col_int64(sel, 5)
  let items = col_opt_str(sel, 6)
  let ack_at = col_opt_str(sel, 7)
  let feedback = col_opt_str(sel, 8)
  let signature = col_opt_str(sel, 9)
  sel.finalize() catch { _ => () }

  let ack_str = match ack_at {
    Some(s) if s != "" => s
    _ => return None
  }
  let ins = prepare_stmt(
    conn,
    "INSERT INTO payslip_ack_archive (payslip_id, user_id, period, gross, deduction, net, items, acknowledged_at, feedback, signature, reason, archived_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
  )
  bind_int(ins, 1, pid)
  bind_int(ins, 2, uid)
  bind_str(ins, 3, period)
  bind_int64(ins, 4, gross)
  bind_int64(ins, 5, deduction)
  bind_int64(ins, 6, net)
  bind_opt_str(ins, 7, items)
  bind_str(ins, 8, ack_str)
  bind_opt_str(ins, 9, feedback)
  bind_opt_str(ins, 10, signature)
  bind_str(ins, 11, reason)
  bind_int(ins, 12, actor_user_id)
  let archive_id = if step_row(ins) { col_int(ins, 0) } else { 0 }
  ins.finalize() catch { _ => () }
  let had_sig = match signature {
    Some(s) if s != "" => true
    _ => false
  }
  Some({
    archive_id,
    payslip_id: pid,
    user_id: uid,
    period,
    net,
    acknowledged_at: ack_str,
    had_signature: had_sig,
    reason,
  })
}

///|
pub fn Store::mark_notified(
  self : Store,
  id : Int32,
  status : String,
) -> Unit raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "UPDATE payslips SET notify_status = ?, notified_at = datetime('now') WHERE id = ?",
  )
  bind_str(stmt, 1, status)
  bind_int(stmt, 2, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::mark_viewed(
  self : Store,
  id : Int32,
  user_id : Int32,
) -> String?? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let upd = prepare_stmt(
    conn,
    "UPDATE payslips SET viewed_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'issued' AND viewed_at IS NULL",
  )
  bind_int(upd, 1, id)
  bind_int(upd, 2, user_id)
  step_and_finalize(upd)
  let sel = prepare_stmt(
    conn,
    "SELECT viewed_at, user_id FROM payslips WHERE id = ?",
  )
  bind_int(sel, 1, id)
  if !step_row(sel) {
    sel.finalize() catch { _ => () }
    return None
  }
  let viewed_at = col_opt_str(sel, 0)
  let owner = col_int(sel, 1)
  sel.finalize() catch { _ => () }
  if owner != user_id {
    None
  } else {
    Some(viewed_at)
  }
}

///|
pub fn Store::acknowledge_payslip(
  self : Store,
  id : Int32,
  user_id : Int32,
  feedback : String?,
  signature : String?,
) -> Payslip? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let fb : String? = match feedback {
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
    None => None
  }
  let sig : String? = match signature {
    Some(s) if s != "" => Some(s)
    _ => None
  }
  let stmt = prepare_stmt(
    conn,
    "UPDATE payslips SET acknowledged_at = datetime('now'), feedback = ?, signature = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'issued' AND acknowledged_at IS NULL RETURNING \{PAYSLIP_SELECT_COLS}",
  )
  bind_opt_str(stmt, 1, fb)
  bind_opt_str(stmt, 2, sig)
  bind_int(stmt, 3, id)
  bind_int(stmt, 4, user_id)
  let row = if step_row(stmt) { Some(read_payslip_row(stmt)) } else { None }
  stmt.finalize() catch { _ => () }
  row
}

///|
pub fn Store::get_payslip_signature(
  self : Store,
  id : Int32,
) -> (Int32, String?)? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT user_id, signature FROM payslips WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    return None
  }
  let uid = col_int(stmt, 0)
  let sig = col_opt_str(stmt, 1)
  stmt.finalize() catch { _ => () }
  Some((uid, sig))
}

///|
pub fn Store::update_payslip_remark(
  self : Store,
  id : Int32,
  remark : String?,
) -> Payslip? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let rem : String? = match remark {
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
    None => None
  }
  let stmt = prepare_stmt(
    conn,
    "UPDATE payslips SET remark = ?, updated_at = datetime('now') WHERE id = ? RETURNING \{PAYSLIP_SELECT_COLS}",
  )
  bind_opt_str(stmt, 1, rem)
  bind_int(stmt, 2, id)
  let row = if step_row(stmt) { Some(read_payslip_row(stmt)) } else { None }
  stmt.finalize() catch { _ => () }
  row
}

///|
pub fn Store::list_unviewed_payslips(
  self : Store,
) -> Array[Payslip] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT \{PAYSLIP_SELECT_COLS} FROM payslips WHERE status = 'issued' AND viewed_at IS NULL ORDER BY period DESC, id DESC",
  )
  let out : Array[Payslip] = []
  while step_row(stmt) {
    out.push(read_payslip_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_failed_notify_payslips(
  self : Store,
) -> Array[Payslip] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT \{PAYSLIP_SELECT_COLS} FROM payslips WHERE status = 'issued' AND notify_status = 'failed' ORDER BY period DESC, id DESC",
  )
  let out : Array[Payslip] = []
  while step_row(stmt) {
    out.push(read_payslip_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::count_unviewed_for_user(
  self : Store,
  user_id : Int32,
) -> Int32 raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT COUNT(*) FROM payslips WHERE user_id = ? AND status = 'issued' AND viewed_at IS NULL",
  )
  bind_int(stmt, 1, user_id)
  let mut n : Int32 = 0
  if step_row(stmt) {
    n = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  n
}

///|
pub fn Store::count_failed_notify(
  self : Store,
) -> Int32 raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT COUNT(*) FROM payslips WHERE status = 'issued' AND notify_status = 'failed'",
  )
  let mut n : Int32 = 0
  if step_row(stmt) {
    n = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  n
}

///|
pub fn Store::count_open_disputes(
  self : Store,
) -> Int32 raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT COUNT(*) FROM payslip_disputes WHERE status = 'open'",
  )
  let mut n : Int32 = 0
  if step_row(stmt) {
    n = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  n
}

///|
pub fn Store::list_due_scheduled_payslips(
  self : Store,
) -> Array[Payslip] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT \{PAYSLIP_SELECT_COLS} FROM payslips WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= datetime('now') ORDER BY scheduled_at ASC, id ASC",
  )
  let out : Array[Payslip] = []
  while step_row(stmt) {
    out.push(read_payslip_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_scheduled_payslips(
  self : Store,
) -> Array[Payslip] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT \{PAYSLIP_SELECT_COLS} FROM payslips WHERE status = 'scheduled' ORDER BY scheduled_at ASC, id ASC",
  )
  let out : Array[Payslip] = []
  while step_row(stmt) {
    out.push(read_payslip_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::issue_scheduled_payslip(
  self : Store,
  id : Int32,
) -> Payslip? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "UPDATE payslips SET status = 'issued', issued_at = datetime('now'), scheduled_at = NULL, viewed_at = NULL, acknowledged_at = NULL, feedback = NULL, signature = NULL, updated_at = datetime('now') WHERE id = ? AND status = 'scheduled' RETURNING \{PAYSLIP_SELECT_COLS}",
  )
  bind_int(stmt, 1, id)
  let row = if step_row(stmt) { Some(read_payslip_row(stmt)) } else { None }
  stmt.finalize() catch { _ => () }
  row
}

///|
pub fn Store::mark_scheduled_blocked(
  self : Store,
  id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "UPDATE payslips SET notify_status = 'failed', updated_at = datetime('now') WHERE id = ? AND status = 'scheduled' AND (notify_status IS NULL OR notify_status <> 'failed')",
  )
  bind_int(stmt, 1, id)
  step_and_finalize(stmt)
  conn_changes(conn) > 0
}

///|
/// Existing issued rows for a period (used by cost-guard projection).
pub fn Store::list_issued_amounts_for_period(
  self : Store,
  period : String,
) -> Array[(Int32, Int64, Int64)] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT user_id, gross, net FROM payslips WHERE period = ? AND status = 'issued'",
  )
  bind_str(stmt, 1, period)
  let out : Array[(Int32, Int64, Int64)] = []
  while step_row(stmt) {
    out.push((col_int(stmt, 0), col_int64(stmt, 1), col_int64(stmt, 2)))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
// ---- Batches ----
fn Store::counts_by_batch(
  self : Store,
  ids : Array[Int32],
) -> Map[Int32, BatchCounts] raise @plugin_kit.ApiFail {
  let out : Map[Int32, BatchCounts] = Map([])
  if ids.is_empty() {
    return out
  }
  let conn = self.get_conn()
  let ph = StringBuilder()
  let params : Array[@sqlite3.Value] = []
  for i, id in ids {
    if i > 0 {
      ph.write_string(", ")
    }
    ph.write_char('?')
    params.push(@sqlite3.Integer(id.to_int64()))
  }
  let stmt = prepare_stmt(
    conn,
    "SELECT batch_id, status, COUNT(*) FROM payslips WHERE batch_id IN (\{ph.to_string()}) GROUP BY batch_id, status",
  )
  bind_value_list(stmt, params)
  while step_row(stmt) {
    let bid = col_int(stmt, 0)
    let st = col_str(stmt, 1)
    let c = col_int(stmt, 2)
    let cur = out.get(bid).unwrap_or({
      draft: 0,
      scheduled: 0,
      issued: 0,
      revoked: 0,
    })
    let next : BatchCounts = match st {
      "draft" => { ..cur, draft: c }
      "scheduled" => { ..cur, scheduled: c }
      "issued" => { ..cur, issued: c }
      "revoked" => { ..cur, revoked: c }
      _ => cur
    }
    out[bid] = next
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn empty_batch_counts() -> BatchCounts {
  { draft: 0, scheduled: 0, issued: 0, revoked: 0 }
}

///|
pub fn Store::create_batch(
  self : Store,
  period : String,
  intent_status : String,
  total : Int32,
  created_by : Int32,
) -> PayslipBatch raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "INSERT INTO payslip_batches (period, intent_status, total, created_by) VALUES (?, ?, ?, ?) RETURNING id, period, intent_status, total, created_by, created_at",
  )
  bind_str(stmt, 1, period)
  bind_str(stmt, 2, intent_status)
  bind_int(stmt, 3, total)
  bind_int(stmt, 4, created_by)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.Internal("create_batch returned no row")
  }
  let b : PayslipBatch = {
    id: col_int(stmt, 0),
    period: col_str(stmt, 1),
    intent_status: col_str(stmt, 2),
    total: col_int(stmt, 3),
    created_by: col_int(stmt, 4),
    created_at: col_str(stmt, 5),
    counts: empty_batch_counts(),
  }
  stmt.finalize() catch { _ => () }
  b
}

///|
pub fn Store::set_batch_total(
  self : Store,
  id : Int32,
  total : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(conn, "UPDATE payslip_batches SET total = ? WHERE id = ?")
  bind_int(stmt, 1, total)
  bind_int(stmt, 2, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_batches(
  self : Store,
) -> Array[PayslipBatch] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT id, period, intent_status, total, created_by, created_at FROM payslip_batches ORDER BY id DESC",
  )
  let raw : Array[(Int32, String, String, Int32, Int32, String)] = []
  let ids : Array[Int32] = []
  while step_row(stmt) {
    let id = col_int(stmt, 0)
    ids.push(id)
    raw.push(
      (
        id,
        col_str(stmt, 1),
        col_str(stmt, 2),
        col_int(stmt, 3),
        col_int(stmt, 4),
        col_str(stmt, 5),
      ),
    )
  }
  stmt.finalize() catch { _ => () }
  let counts = self.counts_by_batch(ids)
  raw.map(fn(r) {
    {
      id: r.0,
      period: r.1,
      intent_status: r.2,
      total: r.3,
      created_by: r.4,
      created_at: r.5,
      counts: counts.get(r.0).unwrap_or(empty_batch_counts()),
    }
  })
}

///|
pub fn Store::get_batch(
  self : Store,
  id : Int32,
) -> PayslipBatch? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT id, period, intent_status, total, created_by, created_at FROM payslip_batches WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    return None
  }
  let bid = col_int(stmt, 0)
  let period = col_str(stmt, 1)
  let intent_status = col_str(stmt, 2)
  let total = col_int(stmt, 3)
  let created_by = col_int(stmt, 4)
  let created_at = col_str(stmt, 5)
  stmt.finalize() catch { _ => () }
  let counts = self.counts_by_batch([bid])
  Some({
    id: bid,
    period,
    intent_status,
    total,
    created_by,
    created_at,
    counts: counts.get(bid).unwrap_or(empty_batch_counts()),
  })
}

///|
pub fn Store::get_batch_rows(
  self : Store,
  batch_id : Int32,
) -> Array[Payslip] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT \{PAYSLIP_SELECT_COLS} FROM payslips WHERE batch_id = ? ORDER BY id ASC",
  )
  bind_int(stmt, 1, batch_id)
  let out : Array[Payslip] = []
  while step_row(stmt) {
    out.push(read_payslip_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::set_batch_payslips_status(
  self : Store,
  batch_id : Int32,
  to_status : String,
  from_statuses : Array[String],
  actor_user_id : Int32,
) -> Array[BatchAffectedRow] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  exec_sql(conn, "BEGIN IMMEDIATE")
  errdefer { exec_sql(conn, "ROLLBACK") catch { _ => () } }
  let rows = self.get_batch_rows(batch_id)
  let out : Array[BatchAffectedRow] = []
  for r in rows {
    if !from_statuses.contains(r.status) {
      continue
    }
    let mut archive_id : Int32? = None
    if r.acknowledged_at is Some(_) && to_status == "issued" {
      if self.archive_ack_by_id(r.id, "reissue", actor_user_id) is Some(meta) {
        archive_id = Some(meta.archive_id)
      }
    }
    let _ = self.set_payslip_status(r.id, to_status)
    out.push({
      id: r.id,
      user_id: r.user_id,
      period: r.period,
      net: r.net,
      from_status: r.status,
      archive_id,
    })
  }
  exec_sql(conn, "COMMIT")
  out
}

///|
pub fn Store::delete_draft_only_batch(
  self : Store,
  batch_id : Int32,
) -> Int32? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  exec_sql(conn, "BEGIN IMMEDIATE")
  errdefer { exec_sql(conn, "ROLLBACK") catch { _ => () } }
  let counts = self.counts_by_batch([batch_id]).get(batch_id).unwrap_or(
    empty_batch_counts(),
  )
  if counts.issued > 0 || counts.scheduled > 0 || counts.revoked > 0 {
    exec_sql(conn, "ROLLBACK")
    return None
  }
  let del_rows = prepare_stmt(
    conn,
    "DELETE FROM payslips WHERE batch_id = ? AND status = 'draft'",
  )
  bind_int(del_rows, 1, batch_id)
  step_and_finalize(del_rows)
  let deleted_drafts = conn_changes(conn)
  let del_batch = prepare_stmt(conn, "DELETE FROM payslip_batches WHERE id = ?")
  bind_int(del_batch, 1, batch_id)
  step_and_finalize(del_batch)
  exec_sql(conn, "COMMIT")
  Some(deleted_drafts)
}

///|
// ---- Salary Templates ----
fn parse_template_items_json(raw : String?) -> Array[SalaryTemplateItem] {
  match raw {
    None => []
    Some(s) => {
      let parsed = @json.parse(s) catch { _ => return [] }
      match parsed {
        Array(arr) => {
          let out : Array[SalaryTemplateItem] = []
          for item in arr {
            match item {
              Object(m) => {
                let label = match m.get("label") {
                  Some(String(l)) => l
                  _ => continue
                }
                let t = match m.get("type") {
                  Some(String("earning")) => "earning"
                  Some(String("deduction")) => "deduction"
                  _ => continue
                }
                let da : Int64? = match m.get("default_amount") {
                  Some(Number(n, ..)) => Some(round_to_int64(n))
                  _ => None
                }
                out.push({ label, item_type: t, default_amount: da })
              }
              _ => ()
            }
          }
          out
        }
        _ => []
      }
    }
  }
}

///|
fn serialize_template_items_json(items : Array[SalaryTemplateItem]) -> String {
  Json::array(items.map(fn(it) { it.to_db_json() })).stringify()
}

///|
fn read_template_row(stmt : @sqlite3.Statement) -> SalaryTemplate {
  {
    id: col_int(stmt, 0),
    name: col_str(stmt, 1),
    items: parse_template_items_json(col_opt_str(stmt, 2)),
    created_by: col_int(stmt, 3),
    created_at: col_str(stmt, 4),
    updated_at: col_str(stmt, 5),
  }
}

///|
pub fn Store::list_templates(
  self : Store,
) -> Array[SalaryTemplate] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT id, name, items, created_by, created_at, updated_at FROM salary_templates ORDER BY id DESC",
  )
  let out : Array[SalaryTemplate] = []
  while step_row(stmt) {
    out.push(read_template_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::create_template(
  self : Store,
  input : SalaryTemplateInput,
  created_by : Int32,
) -> SalaryTemplate raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "INSERT INTO salary_templates (name, items, created_by) VALUES (?, ?, ?) RETURNING id, name, items, created_by, created_at, updated_at",
  )
  bind_str(stmt, 1, input.name.trim().to_owned())
  bind_str(stmt, 2, serialize_template_items_json(input.items))
  bind_int(stmt, 3, created_by)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.Internal("create_template returned no row")
  }
  let tpl = read_template_row(stmt)
  stmt.finalize() catch { _ => () }
  tpl
}

///|
pub fn Store::update_template(
  self : Store,
  id : Int32,
  input : SalaryTemplateInput,
) -> SalaryTemplate? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "UPDATE salary_templates SET name = ?, items = ?, updated_at = datetime('now') WHERE id = ? RETURNING id, name, items, created_by, created_at, updated_at",
  )
  bind_str(stmt, 1, input.name.trim().to_owned())
  bind_str(stmt, 2, serialize_template_items_json(input.items))
  bind_int(stmt, 3, id)
  let row = if step_row(stmt) { Some(read_template_row(stmt)) } else { None }
  stmt.finalize() catch { _ => () }
  row
}

///|
pub fn Store::delete_template(
  self : Store,
  id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(conn, "DELETE FROM salary_templates WHERE id = ?")
  bind_int(stmt, 1, id)
  step_and_finalize(stmt)
  conn_changes(conn) > 0
}

///|
// ---- sys_settings ----
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(conn, "SELECT value FROM sys_settings WHERE key = ?")
  bind_str(stmt, 1, key)
  let res = if step_row(stmt) { col_opt_str(stmt, 0) } else { None }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::get_settings(
  self : Store,
  keys : Array[String],
) -> Map[String, String] raise @plugin_kit.ApiFail {
  let out : Map[String, String] = Map([])
  if keys.is_empty() {
    return out
  }
  let conn = self.get_conn()
  let ph = StringBuilder()
  let params : Array[@sqlite3.Value] = []
  for i, k in keys {
    if i > 0 {
      ph.write_string(", ")
    }
    ph.write_char('?')
    params.push(@sqlite3.Text(k))
  }
  let stmt = prepare_stmt(
    conn,
    "SELECT key, value FROM sys_settings WHERE key IN (\{ph.to_string()})",
  )
  bind_value_list(stmt, params)
  while step_row(stmt) {
    let k = col_str(stmt, 0)
    if col_opt_str(stmt, 1) is Some(v) {
      out[k] = v
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String?,
) -> Unit raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  match value {
    None => {
      let stmt = prepare_stmt(conn, "DELETE FROM sys_settings WHERE key = ?")
      bind_str(stmt, 1, key)
      step_and_finalize(stmt)
    }
    Some(v) => {
      let stmt = prepare_stmt(
        conn,
        "INSERT INTO sys_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
      )
      bind_str(stmt, 1, key)
      bind_str(stmt, 2, v)
      step_and_finalize(stmt)
    }
  }
}

///|
pub fn Store::get_bot_config(
  self : Store,
) -> BotConfig raise @plugin_kit.ApiFail {
  let s = self.get_settings([
    SETTING_BOT_TOKEN,
    SETTING_BOT_USER_ID,
    SETTING_BOT_NAME,
  ])
  let userid : Int32? = match s.get(SETTING_BOT_USER_ID) {
    Some(raw) => {
      let n = @string.parse_int(raw.trim().to_owned()) catch { _ => 0 }
      if n > 0 { Some(n) } else { None }
    }
    None => None
  }
  {
    token: s.get(SETTING_BOT_TOKEN),
    userid,
    name: s.get(SETTING_BOT_NAME),
  }
}

///|
// ---- View Password (backed by sys_settings + OpenSSL EVP_PBE_scrypt) ----
pub fn Store::is_view_password_set(
  self : Store,
) -> Bool raise @plugin_kit.ApiFail {
  match self.get_setting(SETTING_VIEW_PASSWORD) {
    Some(v) => v.contains(":")
    None => false
  }
}

///|
pub fn Store::set_view_password(
  self : Store,
  plain : String?,
) -> Unit raise @plugin_kit.ApiFail {
  let pw = plain.unwrap_or("").trim().to_owned()
  if pw == "" {
    self.set_setting(SETTING_VIEW_PASSWORD, None)
    return
  }
  let hashed = hash_view_password(pw)
  self.set_setting(SETTING_VIEW_PASSWORD, hashed)
}

///|
pub fn Store::verify_view_password(
  self : Store,
  plain : String?,
) -> Bool raise @plugin_kit.ApiFail {
  let stored = self.get_setting(SETTING_VIEW_PASSWORD)
  verify_view_password_hash(stored, plain)
}

///|
// ---- Cost Config ----
fn parse_opt_nonneg_int64(v : String?) -> Int64? {
  match v {
    None => None
    Some(raw) => {
      let t = raw.trim().to_owned()
      if t == "" {
        return None
      }
      let n = @string.parse_int64(t) catch {
        _ => {
          let d = @string.parse_double(t) catch { _ => return None }
          round_to_int64(d)
        }
      }
      if n >= 0L { Some(n) } else { None }
    }
  }
}

///|
pub fn Store::get_cost_config(
  self : Store,
) -> CostConfig raise @plugin_kit.ApiFail {
  let s = self.get_settings([
    SETTING_COST_TOTAL_LIMIT,
    SETTING_COST_PER_PERSON_LIMIT,
    SETTING_COMPANY_NAME,
  ])
  let company_name : String? = match s.get(SETTING_COMPANY_NAME) {
    Some(v) => {
      let t = v.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
    None => None
  }
  {
    monthly_total_cents: parse_opt_nonneg_int64(s.get(SETTING_COST_TOTAL_LIMIT)),
    per_person_net_cents: parse_opt_nonneg_int64(
      s.get(SETTING_COST_PER_PERSON_LIMIT),
    ),
    company_name,
  }
}

///|
pub fn Store::set_cost_config(
  self : Store,
  has_monthly : Bool,
  monthly_total_cents : Int64?,
  has_per_person : Bool,
  per_person_net_cents : Int64?,
  has_company : Bool,
  company_name : String?,
) -> CostConfig raise @plugin_kit.ApiFail {
  if has_monthly {
    self.set_setting(
      SETTING_COST_TOTAL_LIMIT,
      monthly_total_cents.map(fn(v) { v.to_string() }),
    )
  }
  if has_per_person {
    self.set_setting(
      SETTING_COST_PER_PERSON_LIMIT,
      per_person_net_cents.map(fn(v) { v.to_string() }),
    )
  }
  if has_company {
    let cleaned : String? = match company_name {
      Some(s) => {
        let t = s.trim().to_owned()
        if t == "" { None } else { Some(t) }
      }
      None => None
    }
    self.set_setting(SETTING_COMPANY_NAME, cleaned)
  }
  self.get_cost_config()
}

///|
// ---- Audit Log ----
pub fn Store::insert_audit_log(
  self : Store,
  actor_user_id : Int32,
  action : String,
  target_type~ : String? = None,
  target_id~ : String? = None,
  detail~ : Json? = None,
) -> Unit {
  try {
    let conn = self.get_conn()
    let detail_str : String? = detail.map(fn(j) { j.stringify() })
    let stmt = prepare_stmt(
      conn,
      "INSERT INTO audit_log (actor_user_id, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?)",
    )
    bind_int(stmt, 1, actor_user_id)
    bind_str(stmt, 2, action)
    bind_opt_str(stmt, 3, target_type)
    bind_opt_str(stmt, 4, target_id)
    bind_opt_str(stmt, 5, detail_str)
    step_and_finalize(stmt)
  } catch {
    e => println("[payslip] audit write failed: \{@plugin_kit.api_fail_message(e)}")
  }
}

///|
pub fn Store::list_audit_logs(
  self : Store,
  target_type? : String,
  target_id? : String,
  action? : String,
  limit~ : Int32 = 50,
  offset~ : Int32 = 0,
) -> (Array[AuditLogEntry], Int32) raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let where_parts : Array[String] = []
  let params : Array[@sqlite3.Value] = []
  if target_type is Some(tt) && tt != "" {
    where_parts.push("target_type = ?")
    params.push(@sqlite3.Text(tt))
  }
  if target_id is Some(tid) && tid != "" {
    where_parts.push("target_id = ?")
    params.push(@sqlite3.Text(tid))
  }
  if action is Some(act) && act != "" {
    where_parts.push("action = ?")
    params.push(@sqlite3.Text(act))
  }
  let clause = if where_parts.is_empty() {
    ""
  } else {
    let buf = StringBuilder()
    buf.write_string("WHERE ")
    for i, part in where_parts {
      if i > 0 {
        buf.write_string(" AND ")
      }
      buf.write_string(part)
    }
    buf.to_string()
  }
  let cnt_stmt = prepare_stmt(conn, "SELECT COUNT(*) FROM audit_log \{clause}")
  bind_value_list(cnt_stmt, params)
  let mut total : Int32 = 0
  if step_row(cnt_stmt) {
    total = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }

  let safe_limit = if limit < 1 { 1 } else if limit > 200 { 200 } else { limit }
  let safe_offset = if offset < 0 { 0 } else { offset }
  let row_params : Array[@sqlite3.Value] = []
  for v in params {
    row_params.push(v)
  }
  row_params.push(@sqlite3.Integer(safe_limit.to_int64()))
  row_params.push(@sqlite3.Integer(safe_offset.to_int64()))

  let stmt = prepare_stmt(
    conn,
    "SELECT id, actor_user_id, action, target_type, target_id, detail, created_at FROM audit_log \{clause} ORDER BY id DESC LIMIT ? OFFSET ?",
  )
  bind_value_list(stmt, row_params)
  let items : Array[AuditLogEntry] = []
  while step_row(stmt) {
    items.push({
      id: col_int(stmt, 0),
      actor_user_id: col_int(stmt, 1),
      actor_name: None,
      action: col_str(stmt, 2),
      target_type: col_opt_str(stmt, 3),
      target_id: col_opt_str(stmt, 4),
      detail: col_opt_str(stmt, 5),
      created_at: col_str(stmt, 6),
    })
  }
  stmt.finalize() catch { _ => () }
  (items, total)
}

///|
// ---- Disputes ----
fn read_dispute_row(
  stmt : @sqlite3.Statement,
  with_join : Bool,
) -> PayslipDispute {
  {
    id: col_int(stmt, 0),
    payslip_id: col_int(stmt, 1),
    user_id: col_int(stmt, 2),
    message: col_str(stmt, 3),
    status: col_str(stmt, 4),
    admin_reply: col_opt_str(stmt, 5),
    created_at: col_str(stmt, 6),
    resolved_at: col_opt_str(stmt, 7),
    period: if with_join { col_opt_str(stmt, 8) } else { None },
    net: if with_join { col_opt_int64(stmt, 9) } else { None },
    employee_name: None,
  }
}

///|
pub fn Store::create_dispute(
  self : Store,
  payslip_id : Int32,
  user_id : Int32,
  message : String,
) -> PayslipDispute raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "INSERT INTO payslip_disputes (payslip_id, user_id, message) VALUES (?, ?, ?) RETURNING id, payslip_id, user_id, message, status, admin_reply, created_at, resolved_at",
  )
  bind_int(stmt, 1, payslip_id)
  bind_int(stmt, 2, user_id)
  bind_str(stmt, 3, message)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.Internal("create_dispute returned no row")
  }
  let d = read_dispute_row(stmt, false)
  stmt.finalize() catch { _ => () }
  d
}

///|
pub fn Store::list_disputes_for_payslip(
  self : Store,
  payslip_id : Int32,
  user_id : Int32,
) -> Array[PayslipDispute] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT id, payslip_id, user_id, message, status, admin_reply, created_at, resolved_at FROM payslip_disputes WHERE payslip_id = ? AND user_id = ? ORDER BY id DESC",
  )
  bind_int(stmt, 1, payslip_id)
  bind_int(stmt, 2, user_id)
  let out : Array[PayslipDispute] = []
  while step_row(stmt) {
    out.push(read_dispute_row(stmt, false))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_all_disputes(
  self : Store,
  status? : String,
) -> Array[PayslipDispute] raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let (sql, has_status) = match status {
    Some(s) if s == "open" || s == "resolved" =>
      (
        "SELECT d.id, d.payslip_id, d.user_id, d.message, d.status, d.admin_reply, d.created_at, d.resolved_at, p.period, p.net FROM payslip_disputes d LEFT JOIN payslips p ON p.id = d.payslip_id WHERE d.status = ? ORDER BY d.id DESC",
        true,
      )
    _ =>
      (
        "SELECT d.id, d.payslip_id, d.user_id, d.message, d.status, d.admin_reply, d.created_at, d.resolved_at, p.period, p.net FROM payslip_disputes d LEFT JOIN payslips p ON p.id = d.payslip_id ORDER BY d.id DESC",
        false,
      )
  }
  let stmt = prepare_stmt(conn, sql)
  if has_status {
    bind_str(stmt, 1, status.unwrap_or("open"))
  }
  let out : Array[PayslipDispute] = []
  while step_row(stmt) {
    out.push(read_dispute_row(stmt, true))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_dispute(
  self : Store,
  id : Int32,
) -> PayslipDispute? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let stmt = prepare_stmt(
    conn,
    "SELECT id, payslip_id, user_id, message, status, admin_reply, created_at, resolved_at FROM payslip_disputes WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  let row = if step_row(stmt) { Some(read_dispute_row(stmt, false)) } else { None }
  stmt.finalize() catch { _ => () }
  row
}

///|
pub fn Store::reply_dispute(
  self : Store,
  id : Int32,
  admin_reply : String?,
  mark_resolved : Bool,
) -> PayslipDispute? raise @plugin_kit.ApiFail {
  let conn = self.get_conn()
  let reply : String? = match admin_reply {
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
    None => None
  }
  let resolve_flag : Int32 = if mark_resolved { 1 } else { 0 }
  let stmt = prepare_stmt(
    conn,
    "UPDATE payslip_disputes SET admin_reply = COALESCE(?, admin_reply), status = CASE WHEN ? = 1 THEN 'resolved' ELSE status END, resolved_at = CASE WHEN ? = 1 THEN datetime('now') ELSE resolved_at END WHERE id = ? RETURNING id, payslip_id, user_id, message, status, admin_reply, created_at, resolved_at",
  )
  bind_opt_str(stmt, 1, reply)
  bind_int(stmt, 2, resolve_flag)
  bind_int(stmt, 3, resolve_flag)
  bind_int(stmt, 4, id)
  let row = if step_row(stmt) { Some(read_dispute_row(stmt, false)) } else { None }
  stmt.finalize() catch { _ => () }
  row
}
