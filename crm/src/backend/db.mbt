///|
/// SQLite WAL persistence layer for DooTask CRM.
/// 100% schema-, column-, index-, and seed-compatible with the original better-sqlite3 crm.db.

///|
pub struct Store {
  db_path : String
  seed_owner_id : Int32
  skip_seed : Bool
  mut conn : @sqlite3.Connection
  mut is_closed : Bool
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
fn bind_opt_int(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : Int32?,
) -> Unit {
  match val {
    Some(n) => stmt.bind(index~, @sqlite3.Integer(n.to_int64())) catch { _ => () }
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
fn last_insert_rowid(conn : @sqlite3.Connection) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, "SELECT last_insert_rowid()")
  let mut id : Int32 = 0
  try {
    if stmt.step() {
      id = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL rowid failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  id
}

///|
fn open_and_init_conn(
  db_path : String,
  seed_owner_id : Int32,
  skip_seed : Bool,
) -> @sqlite3.Connection raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(conn, "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")
  migrate_schema(conn)
  seed_default_options(conn)
  if !skip_seed {
    seed_demo_data(conn, seed_owner_id)
  }
  conn
}

///|
pub fn Store::open(
  db_path : String,
  seed_owner_id~ : Int32 = 1,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = open_and_init_conn(db_path, seed_owner_id, skip_seed)
  { db_path, seed_owner_id, skip_seed, conn, is_closed: false }
}

///|
pub fn Store::close(self : Store) -> Unit {
  if !self.is_closed {
    self.conn.close() catch { _ => () }
    self.is_closed = true
  }
}

///|
pub fn Store::reopen(self : Store) -> Unit raise @plugin_kit.ApiFail {
  self.close()
  self.conn = open_and_init_conn(
    self.db_path,
    self.seed_owner_id,
    self.skip_seed,
  )
  self.is_closed = false
}

///|
/// Create a transactionally consistent standalone SQLite snapshot using `VACUUM INTO`.
pub fn Store::backup_to(
  self : Store,
  target_path : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "VACUUM INTO ?")
  bind_str(stmt, 1, target_path)
  step_and_finalize(stmt)
}

///|
fn add_column_if_missing(
  conn : @sqlite3.Connection,
  table : String,
  column : String,
  col_type : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, "PRAGMA table_info(\{table})")
  let mut found = false
  try {
    while stmt.step() {
      if col_str(stmt, 1) == column {
        found = true
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("PRAGMA table_info failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  if !found {
    exec_sql(conn, "ALTER TABLE \{table} ADD COLUMN \{column} \{col_type}")
  }
}

///|
fn migrate_schema(conn : @sqlite3.Connection) -> Unit raise @plugin_kit.ApiFail {
  let ddl =
    #|CREATE TABLE IF NOT EXISTS customers (
    #|  id             INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  name           TEXT NOT NULL,
    #|  company        TEXT,
    #|  status         TEXT NOT NULL DEFAULT 'lead',
    #|  source         TEXT,
    #|  tags           TEXT,
    #|  note           TEXT,
    #|  owner_id       INTEGER NOT NULL,
    #|  next_follow_at TEXT,
    #|  created_by     INTEGER NOT NULL,
    #|  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
    #|  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS contacts (
    #|  id          INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    #|  name        TEXT NOT NULL,
    #|  title       TEXT,
    #|  phone       TEXT,
    #|  email       TEXT,
    #|  is_primary  INTEGER NOT NULL DEFAULT 0,
    #|  note        TEXT,
    #|  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    #|  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS opportunities (
    #|  id                INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  customer_id       INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    #|  title             TEXT NOT NULL,
    #|  stage             TEXT NOT NULL DEFAULT 'initial',
    #|  status            TEXT NOT NULL DEFAULT 'open',
    #|  owner_id          INTEGER NOT NULL,
    #|  amount            REAL,
    #|  expected_close_at TEXT,
    #|  lost_reason       TEXT,
    #|  next_follow_at    TEXT,
    #|  created_by        INTEGER NOT NULL,
    #|  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    #|  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS follow_ups (
    #|  id             INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  customer_id    INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    #|  opportunity_id INTEGER REFERENCES opportunities(id) ON DELETE SET NULL,
    #|  content        TEXT NOT NULL,
    #|  attachments    TEXT,
    #|  follow_by      INTEGER NOT NULL,
    #|  next_follow_at TEXT,
    #|  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS option_items (
    #|  id         INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  category   TEXT NOT NULL,
    #|  value      TEXT NOT NULL,
    #|  label      TEXT NOT NULL,
    #|  tone       TEXT NOT NULL DEFAULT 'gray',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  archived   INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL DEFAULT (datetime('now')),
    #|  UNIQUE(category, value)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS task_links (
    #|  id          INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id   INTEGER NOT NULL,
    #|  task_id     INTEGER NOT NULL,
    #|  dialog_id   INTEGER,
    #|  title       TEXT,
    #|  created_by  INTEGER NOT NULL,
    #|  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    #|  UNIQUE(entity_type, entity_id, task_id)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key        TEXT PRIMARY KEY,
    #|  value      TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    #|);
    #|
    #|CREATE INDEX IF NOT EXISTS idx_customers_owner       ON customers(owner_id);
    #|CREATE INDEX IF NOT EXISTS idx_customers_next_follow ON customers(next_follow_at);
    #|CREATE INDEX IF NOT EXISTS idx_contacts_customer     ON contacts(customer_id);
    #|CREATE INDEX IF NOT EXISTS idx_opps_owner            ON opportunities(owner_id);
    #|CREATE INDEX IF NOT EXISTS idx_opps_customer         ON opportunities(customer_id);
    #|CREATE INDEX IF NOT EXISTS idx_opps_status           ON opportunities(status);
    #|CREATE INDEX IF NOT EXISTS idx_opps_next_follow      ON opportunities(next_follow_at);
    #|CREATE INDEX IF NOT EXISTS idx_follow_customer       ON follow_ups(customer_id);
    #|CREATE INDEX IF NOT EXISTS idx_follow_opp            ON follow_ups(opportunity_id);
    #|CREATE INDEX IF NOT EXISTS idx_tasklinks_entity      ON task_links(entity_type, entity_id);
    #|CREATE INDEX IF NOT EXISTS idx_option_items_cat      ON option_items(category, sort_order);
  exec_sql(conn, ddl)
  add_column_if_missing(conn, "follow_ups", "attachments", "TEXT")
  add_column_if_missing(conn, "task_links", "dialog_id", "INTEGER")
}

///|
fn seed_default_options(
  conn : @sqlite3.Connection,
) -> Unit raise @plugin_kit.ApiFail {
  let defaults : Array[(String, Array[(String, String, String)])] = [
    (
      "customer_status",
      [
        ("lead", "潜在", "gray"),
        ("following", "跟进中", "blue"),
        ("signed", "已成交", "green"),
        ("lost", "已流失", "red"),
      ],
    ),
    (
      "opportunity_stage",
      [
        ("initial", "初步接触", "gray"),
        ("qualified", "需求确认", "cyan"),
        ("proposal", "方案报价", "violet"),
        ("negotiation", "商务谈判", "amber"),
      ],
    ),
  ]
  for group in defaults {
    let (cat, rows) = group
    let cnt_stmt = prepare_stmt(
      conn,
      "SELECT COUNT(*) FROM option_items WHERE category = ?",
    )
    bind_str(cnt_stmt, 1, cat)
    let mut n : Int32 = 0
    if (cnt_stmt.step() catch { _ => false }) {
      n = col_int(cnt_stmt, 0)
    }
    cnt_stmt.finalize() catch { _ => () }
    if n > 0 {
      continue
    }
    for i, row in rows {
      let (val, label, tone) = row
      let ins = prepare_stmt(
        conn,
        "INSERT INTO option_items (category, value, label, tone, sort_order) VALUES (?, ?, ?, ?, ?)",
      )
      bind_str(ins, 1, cat)
      bind_str(ins, 2, val)
      bind_str(ins, 3, label)
      bind_str(ins, 4, tone)
      bind_int(ins, 5, i)
      step_and_finalize(ins)
    }
  }
}

///|
fn db_day_offset_utc(
  conn : @sqlite3.Connection,
  offset_days : Int32,
) -> String raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, "SELECT date('now', ? || ' days')")
  bind_str(stmt, 1, offset_days.to_string())
  let mut d = ""
  if (stmt.step() catch { _ => false }) {
    d = col_str(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  d
}

///|
fn seed_demo_data(
  conn : @sqlite3.Connection,
  owner : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let cnt_stmt = prepare_stmt(conn, "SELECT COUNT(*) FROM customers")
  let mut count : Int32 = 0
  if (cnt_stmt.step() catch { _ => false }) {
    count = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }
  if count > 0 {
    return
  }

  let d_plus2 = db_day_offset_utc(conn, 2)
  let d_minus1 = db_day_offset_utc(conn, -1)
  let d_plus20 = db_day_offset_utc(conn, 20)

  let ins1 = prepare_stmt(
    conn,
    "INSERT INTO customers (name, company, status, source, tags, note, owner_id, next_follow_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins1, 1, "王经理")
  bind_str(ins1, 2, "杭州海潮科技")
  bind_str(ins1, 3, "following")
  bind_str(ins1, 4, "展会")
  bind_str(ins1, 5, "VIP,制造业")
  bind_str(ins1, 6, "对协作办公方案感兴趣")
  bind_int(ins1, 7, owner)
  bind_str(ins1, 8, d_plus2)
  bind_int(ins1, 9, owner)
  step_and_finalize(ins1)
  let c1 = last_insert_rowid(conn)

  let ins2 = prepare_stmt(
    conn,
    "INSERT INTO customers (name, company, status, source, tags, note, owner_id, next_follow_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins2, 1, "李总")
  bind_str(ins2, 2, "上海明远贸易")
  bind_str(ins2, 3, "lead")
  bind_str(ins2, 4, "官网咨询")
  bind_opt_str(ins2, 5, None)
  bind_opt_str(ins2, 6, None)
  bind_int(ins2, 7, owner)
  bind_str(ins2, 8, d_minus1)
  bind_int(ins2, 9, owner)
  step_and_finalize(ins2)
  let c2 = last_insert_rowid(conn)

  let ct1 = prepare_stmt(
    conn,
    "INSERT INTO contacts (customer_id, name, title, phone, email, is_primary) VALUES (?, ?, ?, ?, ?, ?)",
  )
  bind_int(ct1, 1, c1)
  bind_str(ct1, 2, "王经理")
  bind_str(ct1, 3, "采购经理")
  bind_str(ct1, 4, "13800000001")
  bind_str(ct1, 5, "wang@haichao.com")
  bind_int(ct1, 6, 1)
  step_and_finalize(ct1)

  let ct2 = prepare_stmt(
    conn,
    "INSERT INTO contacts (customer_id, name, title, phone, email, is_primary) VALUES (?, ?, ?, ?, ?, ?)",
  )
  bind_int(ct2, 1, c1)
  bind_str(ct2, 2, "赵助理")
  bind_str(ct2, 3, "采购助理")
  bind_str(ct2, 4, "13800000002")
  bind_opt_str(ct2, 5, None)
  bind_int(ct2, 6, 0)
  step_and_finalize(ct2)

  let opp_ins = prepare_stmt(
    conn,
    "INSERT INTO opportunities (customer_id, title, stage, status, owner_id, amount, expected_close_at, next_follow_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_int(opp_ins, 1, c1)
  bind_str(opp_ins, 2, "海潮科技 100 席年度采购")
  bind_str(opp_ins, 3, "proposal")
  bind_str(opp_ins, 4, "open")
  bind_int(opp_ins, 5, owner)
  bind_opt_double(opp_ins, 6, Some(120000.0))
  bind_str(opp_ins, 7, d_plus20)
  bind_str(opp_ins, 8, d_plus2)
  bind_int(opp_ins, 9, owner)
  step_and_finalize(opp_ins)
  let opp_id = last_insert_rowid(conn)

  let f1 = prepare_stmt(
    conn,
    "INSERT INTO follow_ups (customer_id, opportunity_id, content, follow_by, next_follow_at, created_at) VALUES (?, ?, ?, ?, ?, datetime('now'))",
  )
  bind_int(f1, 1, c1)
  bind_opt_int(f1, 2, Some(opp_id))
  bind_str(f1, 3, "电话沟通，客户认可方案，等待内部预算审批。")
  bind_int(f1, 4, owner)
  bind_str(f1, 5, d_plus2)
  step_and_finalize(f1)

  let f2 = prepare_stmt(
    conn,
    "INSERT INTO follow_ups (customer_id, opportunity_id, content, follow_by, next_follow_at, created_at) VALUES (?, ?, ?, ?, ?, datetime('now'))",
  )
  bind_int(f2, 1, c2)
  bind_opt_int(f2, 2, None)
  bind_str(f2, 3, "官网留资，已加微信，待初次需求沟通。")
  bind_int(f2, 4, owner)
  bind_str(f2, 5, d_minus1)
  step_and_finalize(f2)
}

// ============================================================
// Customers
// ============================================================

///|
fn read_customer_row(
  stmt : @sqlite3.Statement,
  include_last_follow : Bool,
) -> Customer {
  {
    id: col_int(stmt, 0),
    name: col_str(stmt, 1),
    company: col_opt_str(stmt, 2),
    status: col_str(stmt, 3),
    source: col_opt_str(stmt, 4),
    tags: col_opt_str(stmt, 5),
    note: col_opt_str(stmt, 6),
    owner_id: col_int(stmt, 7),
    next_follow_at: col_opt_str(stmt, 8),
    created_by: col_int(stmt, 9),
    created_at: col_str(stmt, 10),
    updated_at: col_str(stmt, 11),
    include_last_follow,
    last_follow_content: if include_last_follow {
      col_opt_str(stmt, 12)
    } else {
      None
    },
    last_follow_at: if include_last_follow { col_opt_str(stmt, 13) } else { None },
  }
}

///|
pub fn Store::get_customer(
  self : Store,
  id : Int32,
) -> Customer? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, company, status, source, tags, note, owner_id, next_follow_at, created_by, created_at, updated_at FROM customers WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  let mut res : Customer? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(read_customer_row(stmt, false))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub(all) struct CustomerListResult {
  items : Array[Customer]
  total : Int32
  status_counts : Map[String, Int32]?
}

///|
fn bind_values(stmt : @sqlite3.Statement, vals : Array[@sqlite3.Value]) -> Unit {
  for i, v in vals {
    stmt.bind(index=i + 1, v) catch { _ => () }
  }
}

///|
pub fn Store::list_customers(
  self : Store,
  user : AuthUser,
  search~ : String? = None,
  status~ : String? = None,
  owner_id~ : Int32? = None,
  limit~ : Int32? = None,
  offset~ : Int32 = 0,
  last_follow~ : Bool = false,
  status_counts~ : Bool = false,
) -> CustomerListResult raise @plugin_kit.ApiFail {
  let base_clauses : Array[String] = []
  let base_params : Array[@sqlite3.Value] = []
  if !user.is_admin {
    base_clauses.push("owner_id = ?")
    base_params.push(@sqlite3.Integer(user.user_id.to_int64()))
  } else {
    base_clauses.push("1=1")
  }
  if owner_id is Some(oid) {
    base_clauses.push("owner_id = ?")
    base_params.push(@sqlite3.Integer(oid.to_int64()))
  }
  if search is Some(s) && s != "" {
    base_clauses.push("(name LIKE ? OR company LIKE ? OR tags LIKE ?)")
    let like = "%\{s}%"
    base_params.push(@sqlite3.Text(like))
    base_params.push(@sqlite3.Text(like))
    base_params.push(@sqlite3.Text(like))
  }

  let where_clauses : Array[String] = []
  let where_params : Array[@sqlite3.Value] = []
  for c in base_clauses {
    where_clauses.push(c)
  }
  for p in base_params {
    where_params.push(p)
  }
  if status is Some(st) && st != "" {
    where_clauses.push("status = ?")
    where_params.push(@sqlite3.Text(st))
  }

  let where_sql = where_clauses.join(" AND ")
  let cnt_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM customers WHERE \{where_sql}",
  )
  bind_values(cnt_stmt, where_params)
  let mut total : Int32 = 0
  if (cnt_stmt.step() catch { _ => false }) {
    total = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }

  let extra_cols = if last_follow {
    ", (SELECT content FROM follow_ups f WHERE f.customer_id = customers.id ORDER BY f.created_at DESC, f.id DESC LIMIT 1) AS last_follow_content, (SELECT created_at FROM follow_ups f WHERE f.customer_id = customers.id ORDER BY f.created_at DESC, f.id DESC LIMIT 1) AS last_follow_at"
  } else {
    ""
  }
  let mut sql = "SELECT id, name, company, status, source, tags, note, owner_id, next_follow_at, created_by, created_at, updated_at\{extra_cols} FROM customers WHERE \{where_sql} ORDER BY updated_at DESC, id DESC"
  let q_params : Array[@sqlite3.Value] = []
  for p in where_params {
    q_params.push(p)
  }
  if limit is Some(lim) {
    sql = "\{sql} LIMIT ? OFFSET ?"
    q_params.push(@sqlite3.Integer(lim.to_int64()))
    q_params.push(@sqlite3.Integer(offset.to_int64()))
  }

  let stmt = prepare_stmt(self.conn, sql)
  bind_values(stmt, q_params)
  let items : Array[Customer] = []
  while (stmt.step() catch { _ => false }) {
    items.push(read_customer_row(stmt, last_follow))
  }
  stmt.finalize() catch { _ => () }

  let counts_opt : Map[String, Int32]? = if status_counts {
    let base_sql = base_clauses.join(" AND ")
    let cstmt = prepare_stmt(
      self.conn,
      "SELECT status, COUNT(*) FROM customers WHERE \{base_sql} GROUP BY status",
    )
    bind_values(cstmt, base_params)
    let m : Map[String, Int32] = Map([])
    while (cstmt.step() catch { _ => false }) {
      m[col_str(cstmt, 0)] = col_int(cstmt, 1)
    }
    cstmt.finalize() catch { _ => () }
    Some(m)
  } else {
    None
  }

  { items, total, status_counts: counts_opt }
}

///|
pub fn Store::create_customer(
  self : Store,
  name : String,
  company : String?,
  status : String,
  source : String?,
  tags : String?,
  note : String?,
  owner_id : Int32,
  next_follow_at : String?,
  created_by : Int32,
) -> Customer raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO customers (name, company, status, source, tags, note, owner_id, next_follow_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, name)
  bind_opt_str(stmt, 2, company)
  bind_str(stmt, 3, status)
  bind_opt_str(stmt, 4, source)
  bind_opt_str(stmt, 5, tags)
  bind_opt_str(stmt, 6, note)
  bind_int(stmt, 7, owner_id)
  bind_opt_str(stmt, 8, next_follow_at)
  bind_int(stmt, 9, created_by)
  step_and_finalize(stmt)
  let id = last_insert_rowid(self.conn)
  match self.get_customer(id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("Created customer not found")
  }
}

///|
pub(all) struct CustomerPatch {
  name : PatchField[String]
  company : PatchField[String]
  status : PatchField[String]
  source : PatchField[String]
  tags : PatchField[String]
  note : PatchField[String]
  owner_id : Int32?
  next_follow_at : PatchField[String]
}

///|
fn append_str_patch(
  sets : Array[String],
  params : Array[@sqlite3.Value],
  col : String,
  field : PatchField[String],
) -> Unit {
  match field {
    Absent => ()
    Clear => {
      sets.push("\{col} = ?")
      params.push(@sqlite3.Null)
    }
    Set(v) => {
      sets.push("\{col} = ?")
      params.push(@sqlite3.Text(v))
    }
  }
}

///|
pub fn Store::update_customer(
  self : Store,
  id : Int32,
  patch : CustomerPatch,
) -> Customer? raise @plugin_kit.ApiFail {
  let sets : Array[String] = []
  let params : Array[@sqlite3.Value] = []
  append_str_patch(sets, params, "name", patch.name)
  append_str_patch(sets, params, "company", patch.company)
  append_str_patch(sets, params, "status", patch.status)
  append_str_patch(sets, params, "source", patch.source)
  append_str_patch(sets, params, "tags", patch.tags)
  append_str_patch(sets, params, "note", patch.note)
  if patch.owner_id is Some(oid) {
    sets.push("owner_id = ?")
    params.push(@sqlite3.Integer(oid.to_int64()))
  }
  append_str_patch(sets, params, "next_follow_at", patch.next_follow_at)
  if !sets.is_empty() {
    sets.push("updated_at = datetime('now')")
    params.push(@sqlite3.Integer(id.to_int64()))
    let sql = "UPDATE customers SET \{sets.join(", ")} WHERE id = ?"
    let stmt = prepare_stmt(self.conn, sql)
    bind_values(stmt, params)
    step_and_finalize(stmt)
  }
  self.get_customer(id)
}

///|
pub fn Store::touch_customer_follow(
  self : Store,
  id : Int32,
  next_follow_at : String?,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE customers SET next_follow_at = ?, updated_at = datetime('now') WHERE id = ?",
  )
  bind_opt_str(stmt, 1, next_follow_at)
  bind_int(stmt, 2, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::delete_customer(
  self : Store,
  id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "DELETE FROM customers WHERE id = ?")
  bind_int(stmt, 1, id)
  step_and_finalize(stmt)
  let ch = self.conn.changes() catch { _ => 0L }
  ch > 0L
}

// ============================================================
// Contacts
// ============================================================

///|
fn read_contact_row(stmt : @sqlite3.Statement) -> Contact {
  {
    id: col_int(stmt, 0),
    customer_id: col_int(stmt, 1),
    name: col_str(stmt, 2),
    title: col_opt_str(stmt, 3),
    phone: col_opt_str(stmt, 4),
    email: col_opt_str(stmt, 5),
    is_primary: col_int(stmt, 6),
    note: col_opt_str(stmt, 7),
    created_at: col_str(stmt, 8),
    updated_at: col_str(stmt, 9),
  }
}

///|
pub fn Store::list_contacts(
  self : Store,
  customer_id : Int32,
) -> Array[Contact] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, customer_id, name, title, phone, email, is_primary, note, created_at, updated_at FROM contacts WHERE customer_id = ? ORDER BY is_primary DESC, id ASC",
  )
  bind_int(stmt, 1, customer_id)
  let out : Array[Contact] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_contact_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_contact(
  self : Store,
  id : Int32,
) -> Contact? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, customer_id, name, title, phone, email, is_primary, note, created_at, updated_at FROM contacts WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  let mut res : Contact? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(read_contact_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::create_contact(
  self : Store,
  customer_id : Int32,
  name : String,
  title : String?,
  phone : String?,
  email : String?,
  is_primary : Bool,
  note : String?,
) -> Contact raise @plugin_kit.ApiFail {
  let primary : Int32 = if is_primary { 1 } else { 0 }
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  errdefer (exec_sql(self.conn, "ROLLBACK") catch { _ => () })
  if primary == 1 {
    let clr = prepare_stmt(
      self.conn,
      "UPDATE contacts SET is_primary = 0 WHERE customer_id = ?",
    )
    bind_int(clr, 1, customer_id)
    step_and_finalize(clr)
  }
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO contacts (customer_id, name, title, phone, email, is_primary, note) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
  bind_int(ins, 1, customer_id)
  bind_str(ins, 2, name)
  bind_opt_str(ins, 3, title)
  bind_opt_str(ins, 4, phone)
  bind_opt_str(ins, 5, email)
  bind_int(ins, 6, primary)
  bind_opt_str(ins, 7, note)
  step_and_finalize(ins)
  let id = last_insert_rowid(self.conn)
  exec_sql(self.conn, "COMMIT")
  match self.get_contact(id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("Created contact not found")
  }
}

///|
pub(all) struct ContactPatch {
  name : PatchField[String]
  title : PatchField[String]
  phone : PatchField[String]
  email : PatchField[String]
  note : PatchField[String]
  is_primary : Bool?
}

///|
pub fn Store::update_contact(
  self : Store,
  id : Int32,
  patch : ContactPatch,
) -> Contact? raise @plugin_kit.ApiFail {
  let existing = match self.get_contact(id) {
    Some(c) => c
    None => return None
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  errdefer (exec_sql(self.conn, "ROLLBACK") catch { _ => () })
  if patch.is_primary is Some(true) {
    let clr = prepare_stmt(
      self.conn,
      "UPDATE contacts SET is_primary = 0 WHERE customer_id = ?",
    )
    bind_int(clr, 1, existing.customer_id)
    step_and_finalize(clr)
  }
  let sets : Array[String] = []
  let params : Array[@sqlite3.Value] = []
  append_str_patch(sets, params, "name", patch.name)
  append_str_patch(sets, params, "title", patch.title)
  append_str_patch(sets, params, "phone", patch.phone)
  append_str_patch(sets, params, "email", patch.email)
  append_str_patch(sets, params, "note", patch.note)
  if patch.is_primary is Some(p) {
    sets.push("is_primary = ?")
    params.push(@sqlite3.Integer(if p { 1L } else { 0L }))
  }
  if !sets.is_empty() {
    sets.push("updated_at = datetime('now')")
    params.push(@sqlite3.Integer(id.to_int64()))
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE contacts SET \{sets.join(", ")} WHERE id = ?",
    )
    bind_values(stmt, params)
    step_and_finalize(stmt)
  }
  exec_sql(self.conn, "COMMIT")
  self.get_contact(id)
}

///|
pub fn Store::delete_contact(
  self : Store,
  id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "DELETE FROM contacts WHERE id = ?")
  bind_int(stmt, 1, id)
  step_and_finalize(stmt)
  let ch = self.conn.changes() catch { _ => 0L }
  ch > 0L
}

// ============================================================
// Opportunities
// ============================================================

///|
fn read_opportunity_row(
  stmt : @sqlite3.Statement,
  include_last_follow : Bool,
) -> Opportunity {
  {
    id: col_int(stmt, 0),
    customer_id: col_int(stmt, 1),
    title: col_str(stmt, 2),
    stage: col_str(stmt, 3),
    status: col_str(stmt, 4),
    owner_id: col_int(stmt, 5),
    amount: col_opt_double(stmt, 6),
    expected_close_at: col_opt_str(stmt, 7),
    lost_reason: col_opt_str(stmt, 8),
    next_follow_at: col_opt_str(stmt, 9),
    created_by: col_int(stmt, 10),
    created_at: col_str(stmt, 11),
    updated_at: col_str(stmt, 12),
    include_last_follow,
    last_follow_content: if include_last_follow {
      col_opt_str(stmt, 13)
    } else {
      None
    },
    last_follow_at: if include_last_follow { col_opt_str(stmt, 14) } else { None },
  }
}

///|
pub fn Store::get_opportunity(
  self : Store,
  id : Int32,
) -> Opportunity? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, customer_id, title, stage, status, owner_id, amount, expected_close_at, lost_reason, next_follow_at, created_by, created_at, updated_at FROM opportunities WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  let mut res : Opportunity? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(read_opportunity_row(stmt, false))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub(all) struct OpportunityListResult {
  items : Array[Opportunity]
  total : Int32
}

///|
pub fn Store::list_opportunities(
  self : Store,
  user : AuthUser,
  customer_id~ : Int32? = None,
  stage~ : String? = None,
  status~ : String? = None,
  owner_id~ : Int32? = None,
  search~ : String? = None,
  limit~ : Int32? = None,
  offset~ : Int32 = 0,
  last_follow~ : Bool = false,
) -> OpportunityListResult raise @plugin_kit.ApiFail {
  let clauses : Array[String] = []
  let params : Array[@sqlite3.Value] = []
  if !user.is_admin {
    clauses.push("owner_id = ?")
    params.push(@sqlite3.Integer(user.user_id.to_int64()))
  } else {
    clauses.push("1=1")
  }
  if customer_id is Some(cid) {
    clauses.push("customer_id = ?")
    params.push(@sqlite3.Integer(cid.to_int64()))
  }
  if stage is Some(st) && st != "" {
    clauses.push("stage = ?")
    params.push(@sqlite3.Text(st))
  }
  if status is Some(st) && st != "" {
    clauses.push("status = ?")
    params.push(@sqlite3.Text(st))
  }
  if owner_id is Some(oid) {
    clauses.push("owner_id = ?")
    params.push(@sqlite3.Integer(oid.to_int64()))
  }
  if search is Some(s) && s != "" {
    clauses.push("title LIKE ?")
    params.push(@sqlite3.Text("%\{s}%"))
  }

  let where_sql = clauses.join(" AND ")
  let cnt_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM opportunities WHERE \{where_sql}",
  )
  bind_values(cnt_stmt, params)
  let mut total : Int32 = 0
  if (cnt_stmt.step() catch { _ => false }) {
    total = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }

  let extra_cols = if last_follow {
    ", (SELECT content FROM follow_ups f WHERE f.opportunity_id = opportunities.id ORDER BY f.created_at DESC, f.id DESC LIMIT 1) AS last_follow_content, (SELECT created_at FROM follow_ups f WHERE f.opportunity_id = opportunities.id ORDER BY f.created_at DESC, f.id DESC LIMIT 1) AS last_follow_at"
  } else {
    ""
  }
  let mut sql = "SELECT id, customer_id, title, stage, status, owner_id, amount, expected_close_at, lost_reason, next_follow_at, created_by, created_at, updated_at\{extra_cols} FROM opportunities WHERE \{where_sql} ORDER BY updated_at DESC, id DESC"
  let q_params : Array[@sqlite3.Value] = []
  for p in params {
    q_params.push(p)
  }
  if limit is Some(lim) {
    sql = "\{sql} LIMIT ? OFFSET ?"
    q_params.push(@sqlite3.Integer(lim.to_int64()))
    q_params.push(@sqlite3.Integer(offset.to_int64()))
  }

  let stmt = prepare_stmt(self.conn, sql)
  bind_values(stmt, q_params)
  let items : Array[Opportunity] = []
  while (stmt.step() catch { _ => false }) {
    items.push(read_opportunity_row(stmt, last_follow))
  }
  stmt.finalize() catch { _ => () }
  { items, total }
}

///|
pub fn Store::create_opportunity(
  self : Store,
  customer_id : Int32,
  title : String,
  stage : String,
  status : String,
  owner_id : Int32,
  amount : Double?,
  expected_close_at : String?,
  lost_reason : String?,
  next_follow_at : String?,
  created_by : Int32,
) -> Opportunity raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO opportunities (customer_id, title, stage, status, owner_id, amount, expected_close_at, lost_reason, next_follow_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_int(stmt, 1, customer_id)
  bind_str(stmt, 2, title)
  bind_str(stmt, 3, stage)
  bind_str(stmt, 4, status)
  bind_int(stmt, 5, owner_id)
  bind_opt_double(stmt, 6, amount)
  bind_opt_str(stmt, 7, expected_close_at)
  bind_opt_str(stmt, 8, lost_reason)
  bind_opt_str(stmt, 9, next_follow_at)
  bind_int(stmt, 10, created_by)
  step_and_finalize(stmt)
  let id = last_insert_rowid(self.conn)
  match self.get_opportunity(id) {
    Some(o) => o
    None => raise @plugin_kit.Internal("Created opportunity not found")
  }
}

///|
pub(all) struct OpportunityPatch {
  title : PatchField[String]
  stage : PatchField[String]
  status : PatchField[String]
  owner_id : Int32?
  amount : PatchField[Double]
  expected_close_at : PatchField[String]
  lost_reason : PatchField[String]
  next_follow_at : PatchField[String]
}

///|
pub fn Store::update_opportunity(
  self : Store,
  id : Int32,
  patch : OpportunityPatch,
) -> Opportunity? raise @plugin_kit.ApiFail {
  let sets : Array[String] = []
  let params : Array[@sqlite3.Value] = []
  append_str_patch(sets, params, "title", patch.title)
  append_str_patch(sets, params, "stage", patch.stage)
  append_str_patch(sets, params, "status", patch.status)
  if patch.owner_id is Some(oid) {
    sets.push("owner_id = ?")
    params.push(@sqlite3.Integer(oid.to_int64()))
  }
  match patch.amount {
    Absent => ()
    Clear => {
      sets.push("amount = ?")
      params.push(@sqlite3.Null)
    }
    Set(d) => {
      sets.push("amount = ?")
      params.push(@sqlite3.Real(d))
    }
  }
  append_str_patch(sets, params, "expected_close_at", patch.expected_close_at)
  append_str_patch(sets, params, "lost_reason", patch.lost_reason)
  append_str_patch(sets, params, "next_follow_at", patch.next_follow_at)
  if !sets.is_empty() {
    sets.push("updated_at = datetime('now')")
    params.push(@sqlite3.Integer(id.to_int64()))
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE opportunities SET \{sets.join(", ")} WHERE id = ?",
    )
    bind_values(stmt, params)
    step_and_finalize(stmt)
  }
  self.get_opportunity(id)
}

///|
pub fn Store::delete_opportunity(
  self : Store,
  id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "DELETE FROM opportunities WHERE id = ?")
  bind_int(stmt, 1, id)
  step_and_finalize(stmt)
  let ch = self.conn.changes() catch { _ => 0L }
  ch > 0L
}

// ============================================================
// Follow-Ups
// ============================================================

///|
fn read_follow_up_row(stmt : @sqlite3.Statement) -> FollowUp {
  {
    id: col_int(stmt, 0),
    customer_id: col_int(stmt, 1),
    opportunity_id: col_opt_int(stmt, 2),
    content: col_str(stmt, 3),
    attachments: parse_attachments_json(col_opt_str(stmt, 4)),
    follow_by: col_int(stmt, 5),
    next_follow_at: col_opt_str(stmt, 6),
    created_at: col_str(stmt, 7),
  }
}

///|
pub fn Store::list_follow_ups(
  self : Store,
  customer_id~ : Int32? = None,
  opportunity_id~ : Int32? = None,
) -> Array[FollowUp] raise @plugin_kit.ApiFail {
  let clauses : Array[String] = []
  let params : Array[@sqlite3.Value] = []
  if customer_id is Some(cid) {
    clauses.push("customer_id = ?")
    params.push(@sqlite3.Integer(cid.to_int64()))
  }
  if opportunity_id is Some(oid) {
    clauses.push("opportunity_id = ?")
    params.push(@sqlite3.Integer(oid.to_int64()))
  }
  let where_sql = if clauses.is_empty() {
    ""
  } else {
    "WHERE \{clauses.join(" AND ")}"
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, customer_id, opportunity_id, content, attachments, follow_by, next_follow_at, created_at FROM follow_ups \{where_sql} ORDER BY created_at DESC, id DESC",
  )
  bind_values(stmt, params)
  let out : Array[FollowUp] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_follow_up_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_follow_up(
  self : Store,
  id : Int32,
) -> FollowUp? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, customer_id, opportunity_id, content, attachments, follow_by, next_follow_at, created_at FROM follow_ups WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  let mut res : FollowUp? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(read_follow_up_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::create_follow_up(
  self : Store,
  customer_id : Int32,
  opportunity_id : Int32?,
  content : String,
  attachments : Array[Attachment],
  follow_by : Int32,
  next_follow_at : PatchField[String],
) -> FollowUp raise @plugin_kit.ApiFail {
  let att_json = attachments_to_json_str(attachments)
  let next_val : String? = match next_follow_at {
    Set(s) => Some(s)
    Clear | Absent => None
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  errdefer (exec_sql(self.conn, "ROLLBACK") catch { _ => () })
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO follow_ups (customer_id, opportunity_id, content, attachments, follow_by, next_follow_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
  bind_int(ins, 1, customer_id)
  bind_opt_int(ins, 2, opportunity_id)
  bind_str(ins, 3, content)
  bind_opt_str(ins, 4, att_json)
  bind_int(ins, 5, follow_by)
  bind_opt_str(ins, 6, next_val)
  step_and_finalize(ins)
  let id = last_insert_rowid(self.conn)

  match next_follow_at {
    Absent => ()
    Clear | Set(_) => {
      self.touch_customer_follow(customer_id, next_val)
      if opportunity_id is Some(oid) {
        let up = prepare_stmt(
          self.conn,
          "UPDATE opportunities SET next_follow_at = ?, updated_at = datetime('now') WHERE id = ?",
        )
        bind_opt_str(up, 1, next_val)
        bind_int(up, 2, oid)
        step_and_finalize(up)
      }
    }
  }
  exec_sql(self.conn, "COMMIT")
  match self.get_follow_up(id) {
    Some(f) => f
    None => raise @plugin_kit.Internal("Created follow_up not found")
  }
}

///|
pub fn Store::insert_changelog_follow_up(
  self : Store,
  customer_id : Int32,
  opportunity_id : Int32?,
  content : String,
  follow_by : Int32,
  next_follow_at : String?,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO follow_ups (customer_id, opportunity_id, content, follow_by, next_follow_at) VALUES (?, ?, ?, ?, ?)",
  )
  bind_int(stmt, 1, customer_id)
  bind_opt_int(stmt, 2, opportunity_id)
  bind_str(stmt, 3, content)
  bind_int(stmt, 4, follow_by)
  bind_opt_str(stmt, 5, next_follow_at)
  step_and_finalize(stmt)
}

// ============================================================
// Options
// ============================================================

///|
fn read_option_row(stmt : @sqlite3.Statement) -> OptionItem {
  {
    id: col_int(stmt, 0),
    category: col_str(stmt, 1),
    value: col_str(stmt, 2),
    label: col_str(stmt, 3),
    tone: col_str(stmt, 4),
    sort_order: col_int(stmt, 5),
    archived: col_int(stmt, 6),
    created_at: col_str(stmt, 7),
  }
}

///|
pub fn Store::list_options(
  self : Store,
  category : String,
  include_archived~ : Bool = false,
) -> Array[OptionItem] raise @plugin_kit.ApiFail {
  let sql = if include_archived {
    "SELECT id, category, value, label, tone, sort_order, archived, created_at FROM option_items WHERE category = ? ORDER BY sort_order, id"
  } else {
    "SELECT id, category, value, label, tone, sort_order, archived, created_at FROM option_items WHERE category = ? AND archived = 0 ORDER BY sort_order, id"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, category)
  let out : Array[OptionItem] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_option_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_option(
  self : Store,
  id : Int32,
) -> OptionItem? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, category, value, label, tone, sort_order, archived, created_at FROM option_items WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  let mut res : OptionItem? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(read_option_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::option_usage_count(
  self : Store,
  category : String,
  value : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let sql = if category == "customer_status" {
    "SELECT COUNT(*) FROM customers WHERE status = ?"
  } else {
    "SELECT COUNT(*) FROM opportunities WHERE stage = ?"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, value)
  let mut c : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    c = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  c
}

///|
fn Store::active_option_count(
  self : Store,
  category : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM option_items WHERE category = ? AND archived = 0",
  )
  bind_str(stmt, 1, category)
  let mut c : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    c = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  c
}

///|
pub fn Store::is_active_option_value(
  self : Store,
  category : String,
  value : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM option_items WHERE category = ? AND value = ? AND archived = 0",
  )
  bind_str(stmt, 1, category)
  bind_str(stmt, 2, value)
  let found = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::create_option(
  self : Store,
  category : String,
  label : String,
  tone : String,
) -> OptionItem raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  errdefer (exec_sql(self.conn, "ROLLBACK") catch { _ => () })
  let mstmt = prepare_stmt(
    self.conn,
    "SELECT MAX(sort_order) FROM option_items WHERE category = ?",
  )
  bind_str(mstmt, 1, category)
  let mut next_sort : Int32 = 0
  if (mstmt.step() catch { _ => false }) {
    match col_opt_int(mstmt, 0) {
      Some(m) => next_sort = m + 1
      None => next_sort = 0
    }
  }
  mstmt.finalize() catch { _ => () }

  let placeholder = "__pending_\{category}_\{next_sort}"
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO option_items (category, value, label, tone, sort_order) VALUES (?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, category)
  bind_str(ins, 2, placeholder)
  bind_str(ins, 3, label)
  bind_str(ins, 4, tone)
  bind_int(ins, 5, next_sort)
  step_and_finalize(ins)
  let id = last_insert_rowid(self.conn)
  let prefix = if category == "customer_status" { "cs" } else { "os" }
  let up = prepare_stmt(
    self.conn,
    "UPDATE option_items SET value = ? WHERE id = ?",
  )
  bind_str(up, 1, "\{prefix}_\{id}")
  bind_int(up, 2, id)
  step_and_finalize(up)
  exec_sql(self.conn, "COMMIT")
  match self.get_option(id) {
    Some(o) => o
    None => raise @plugin_kit.Internal("Created option not found")
  }
}

///|
pub fn Store::update_option(
  self : Store,
  id : Int32,
  label : String?,
  tone : String?,
) -> OptionItem? raise @plugin_kit.ApiFail {
  let sets : Array[String] = []
  let params : Array[@sqlite3.Value] = []
  if label is Some(l) {
    sets.push("label = ?")
    params.push(@sqlite3.Text(l))
  }
  if tone is Some(t) {
    sets.push("tone = ?")
    params.push(@sqlite3.Text(t))
  }
  if !sets.is_empty() {
    params.push(@sqlite3.Integer(id.to_int64()))
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE option_items SET \{sets.join(", ")} WHERE id = ?",
    )
    bind_values(stmt, params)
    step_and_finalize(stmt)
  }
  self.get_option(id)
}

///|
pub fn Store::set_option_archived(
  self : Store,
  id : Int32,
  archived : Bool,
) -> OptionItem raise @plugin_kit.ApiFail {
  let opt = match self.get_option(id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("选项不存在")
  }
  if archived && opt.archived == 0 && self.active_option_count(opt.category) <= 1 {
    raise @plugin_kit.BadRequest("LAST_ACTIVE_OPTION", "至少保留一个启用选项")
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE option_items SET archived = ? WHERE id = ?",
  )
  bind_int(stmt, 1, if archived { 1 } else { 0 })
  bind_int(stmt, 2, id)
  step_and_finalize(stmt)
  match self.get_option(id) {
    Some(o) => o
    None => raise @plugin_kit.Internal("Option missing after update")
  }
}

///|
pub fn Store::move_option(
  self : Store,
  id : Int32,
  dir : String,
) -> OptionItem raise @plugin_kit.ApiFail {
  let opt = match self.get_option(id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("选项不存在")
  }
  let sql = if dir == "up" {
    "SELECT id, category, value, label, tone, sort_order, archived, created_at FROM option_items WHERE category = ? AND sort_order < ? ORDER BY sort_order DESC, id DESC LIMIT 1"
  } else {
    "SELECT id, category, value, label, tone, sort_order, archived, created_at FROM option_items WHERE category = ? AND sort_order > ? ORDER BY sort_order ASC, id ASC LIMIT 1"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, opt.category)
  bind_int(stmt, 2, opt.sort_order)
  let mut neighbor : OptionItem? = None
  if (stmt.step() catch { _ => false }) {
    neighbor = Some(read_option_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  let nb = match neighbor {
    Some(n) => n
    None => return opt
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  errdefer (exec_sql(self.conn, "ROLLBACK") catch { _ => () })
  let u1 = prepare_stmt(
    self.conn,
    "UPDATE option_items SET sort_order = ? WHERE id = ?",
  )
  bind_int(u1, 1, nb.sort_order)
  bind_int(u1, 2, opt.id)
  step_and_finalize(u1)

  let u2 = prepare_stmt(
    self.conn,
    "UPDATE option_items SET sort_order = ? WHERE id = ?",
  )
  bind_int(u2, 1, opt.sort_order)
  bind_int(u2, 2, nb.id)
  step_and_finalize(u2)
  exec_sql(self.conn, "COMMIT")
  match self.get_option(id) {
    Some(o) => o
    None => opt
  }
}

///|
pub fn Store::delete_option(
  self : Store,
  id : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let opt = match self.get_option(id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("选项不存在")
  }
  if self.option_usage_count(opt.category, opt.value) > 0 {
    raise @plugin_kit.BadRequest(
      "OPTION_IN_USE",
      "该选项正在使用，无法删除，请改为停用",
    )
  }
  if opt.archived == 0 && self.active_option_count(opt.category) <= 1 {
    raise @plugin_kit.BadRequest("LAST_ACTIVE_OPTION", "至少保留一个启用选项")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM option_items WHERE id = ?")
  bind_int(stmt, 1, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::option_label_map(
  self : Store,
  category : String,
) -> Map[String, String] raise @plugin_kit.ApiFail {
  let rows = self.list_options(category, include_archived=true)
  let m : Map[String, String] = Map([])
  for r in rows {
    m[r.value] = r.label
  }
  m
}

// ============================================================
// Task Links
// ============================================================

///|
fn read_task_link_row(stmt : @sqlite3.Statement) -> TaskLink {
  {
    id: col_int(stmt, 0),
    entity_type: col_str(stmt, 1),
    entity_id: col_int(stmt, 2),
    task_id: col_int(stmt, 3),
    dialog_id: col_opt_int(stmt, 4),
    title: col_opt_str(stmt, 5),
    created_by: col_int(stmt, 6),
    created_at: col_str(stmt, 7),
  }
}

///|
pub fn Store::list_task_links(
  self : Store,
  entity_type : String,
  entity_id : Int32,
) -> Array[TaskLink] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, task_id, dialog_id, title, created_by, created_at FROM task_links WHERE entity_type = ? AND entity_id = ? ORDER BY id DESC",
  )
  bind_str(stmt, 1, entity_type)
  bind_int(stmt, 2, entity_id)
  let out : Array[TaskLink] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_task_link_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_task_link(
  self : Store,
  id : Int32,
) -> TaskLink? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, task_id, dialog_id, title, created_by, created_at FROM task_links WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  let mut res : TaskLink? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(read_task_link_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::create_task_link(
  self : Store,
  entity_type : String,
  entity_id : Int32,
  task_id : Int32,
  dialog_id : Int32?,
  title : String?,
  created_by : Int32,
) -> TaskLink raise @plugin_kit.ApiFail {
  let ins = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO task_links (entity_type, entity_id, task_id, dialog_id, title, created_by) VALUES (?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, entity_type)
  bind_int(ins, 2, entity_id)
  bind_int(ins, 3, task_id)
  bind_opt_int(ins, 4, dialog_id)
  bind_opt_str(ins, 5, title)
  bind_int(ins, 6, created_by)
  step_and_finalize(ins)

  let sel = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, task_id, dialog_id, title, created_by, created_at FROM task_links WHERE entity_type = ? AND entity_id = ? AND task_id = ?",
  )
  bind_str(sel, 1, entity_type)
  bind_int(sel, 2, entity_id)
  bind_int(sel, 3, task_id)
  let mut res : TaskLink? = None
  if (sel.step() catch { _ => false }) {
    res = Some(read_task_link_row(sel))
  }
  sel.finalize() catch { _ => () }
  match res {
    Some(l) => l
    None => raise @plugin_kit.Internal("Task link not found after insert")
  }
}

///|
pub fn Store::delete_task_link(
  self : Store,
  id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "DELETE FROM task_links WHERE id = ?")
  bind_int(stmt, 1, id)
  step_and_finalize(stmt)
  let ch = self.conn.changes() catch { _ => 0L }
  ch > 0L
}

// ============================================================
// System Settings
// ============================================================

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM sys_settings WHERE key = ?")
  bind_str(stmt, 1, key)
  let mut res : String? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(col_str(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String?,
) -> Unit raise @plugin_kit.ApiFail {
  match value {
    None => {
      let stmt = prepare_stmt(
        self.conn,
        "DELETE FROM sys_settings WHERE key = ?",
      )
      bind_str(stmt, 1, key)
      step_and_finalize(stmt)
    }
    Some(v) => {
      let stmt = prepare_stmt(
        self.conn,
        "INSERT INTO sys_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
      )
      bind_str(stmt, 1, key)
      bind_str(stmt, 2, v)
      step_and_finalize(stmt)
    }
  }
}

///|
pub fn Store::is_notify_enabled(self : Store) -> Bool raise @plugin_kit.ApiFail {
  match self.get_setting(SETTING_NOTIFY_ENABLED) {
    Some("0") => false
    _ => true
  }
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let token = self.get_setting(SETTING_BOT_TOKEN)
  let uid_raw = self.get_setting(SETTING_BOT_USERID)
  let userid : Int32? = match uid_raw {
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int(t) catch { _ => return { token, userid: None, name: self.get_setting(SETTING_BOT_NAME) } })
      }
    }
    None => None
  }
  let name = self.get_setting(SETTING_BOT_NAME)
  { token, userid, name }
}

// ============================================================
// Dashboard & Reminders
// ============================================================

///|
pub fn Store::my_follow_ups(
  self : Store,
  user : AuthUser,
) -> (Array[FollowItem], Int32) raise @plugin_kit.ApiFail {
  let items : Array[FollowItem] = []

  let c_sql = if user.is_admin {
    "SELECT 'customer' AS kind, id, name AS title, company AS subtitle, owner_id, status, next_follow_at, id AS customer_id, CASE WHEN date(next_follow_at) < date('now') THEN 1 ELSE 0 END AS overdue FROM customers WHERE next_follow_at IS NOT NULL AND status NOT IN ('signed','lost')"
  } else {
    "SELECT 'customer' AS kind, id, name AS title, company AS subtitle, owner_id, status, next_follow_at, id AS customer_id, CASE WHEN date(next_follow_at) < date('now') THEN 1 ELSE 0 END AS overdue FROM customers WHERE next_follow_at IS NOT NULL AND status NOT IN ('signed','lost') AND owner_id = ?"
  }
  let cstmt = prepare_stmt(self.conn, c_sql)
  if !user.is_admin {
    bind_int(cstmt, 1, user.user_id)
  }
  while (cstmt.step() catch { _ => false }) {
    items.push({
      kind: col_str(cstmt, 0),
      id: col_int(cstmt, 1),
      title: col_str(cstmt, 2),
      subtitle: col_opt_str(cstmt, 3),
      owner_id: col_int(cstmt, 4),
      status: col_str(cstmt, 5),
      next_follow_at: col_str(cstmt, 6),
      customer_id: col_int(cstmt, 7),
      overdue: col_int(cstmt, 8),
    })
  }
  cstmt.finalize() catch { _ => () }

  let o_sql = if user.is_admin {
    "SELECT 'opportunity' AS kind, o.id, o.title AS title, c.name AS subtitle, o.owner_id, o.status, o.next_follow_at, o.customer_id AS customer_id, CASE WHEN date(o.next_follow_at) < date('now') THEN 1 ELSE 0 END AS overdue FROM opportunities o JOIN customers c ON c.id = o.customer_id WHERE o.next_follow_at IS NOT NULL AND o.status = 'open'"
  } else {
    "SELECT 'opportunity' AS kind, o.id, o.title AS title, c.name AS subtitle, o.owner_id, o.status, o.next_follow_at, o.customer_id AS customer_id, CASE WHEN date(o.next_follow_at) < date('now') THEN 1 ELSE 0 END AS overdue FROM opportunities o JOIN customers c ON c.id = o.customer_id WHERE o.next_follow_at IS NOT NULL AND o.status = 'open' AND o.owner_id = ?"
  }
  let ostmt = prepare_stmt(self.conn, o_sql)
  if !user.is_admin {
    bind_int(ostmt, 1, user.user_id)
  }
  while (ostmt.step() catch { _ => false }) {
    items.push({
      kind: col_str(ostmt, 0),
      id: col_int(ostmt, 1),
      title: col_str(ostmt, 2),
      subtitle: col_opt_str(ostmt, 3),
      owner_id: col_int(ostmt, 4),
      status: col_str(ostmt, 5),
      next_follow_at: col_str(ostmt, 6),
      customer_id: col_int(ostmt, 7),
      overdue: col_int(ostmt, 8),
    })
  }
  ostmt.finalize() catch { _ => () }

  items.sort_by(fn(a, b) { a.next_follow_at.compare(b.next_follow_at) })
  let mut overdue : Int32 = 0
  for it in items {
    if it.overdue == 1 {
      overdue += 1
    }
  }
  (items, overdue)
}

///|
pub fn Store::count_overdue_follow_ups(
  self : Store,
  user : AuthUser,
) -> Int32 raise @plugin_kit.ApiFail {
  let c_cnt = self.query_count_scoped(
    "SELECT COUNT(*) FROM customers WHERE next_follow_at IS NOT NULL AND status NOT IN ('signed','lost') AND date(next_follow_at) < date('now')",
    "SELECT COUNT(*) FROM customers WHERE next_follow_at IS NOT NULL AND status NOT IN ('signed','lost') AND date(next_follow_at) < date('now') AND owner_id = ?",
    user,
  )
  let o_cnt = self.query_count_scoped(
    "SELECT COUNT(*) FROM opportunities WHERE next_follow_at IS NOT NULL AND status = 'open' AND date(next_follow_at) < date('now')",
    "SELECT COUNT(*) FROM opportunities WHERE next_follow_at IS NOT NULL AND status = 'open' AND date(next_follow_at) < date('now') AND owner_id = ?",
    user,
  )
  c_cnt + o_cnt
}

///|
pub fn Store::list_overdue_owner_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let out : Array[Int32] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT owner_id FROM customers WHERE next_follow_at IS NOT NULL AND status NOT IN ('signed','lost') AND date(next_follow_at) < date('now') AND owner_id > 0 UNION SELECT DISTINCT owner_id FROM opportunities WHERE next_follow_at IS NOT NULL AND status = 'open' AND date(next_follow_at) < date('now') AND owner_id > 0",
  )
  while (stmt.step() catch { _ => false }) {
    let uid = col_int(stmt, 0)
    if uid > 0 && !out.contains(uid) {
      out.push(uid)
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::query_count_scoped(
  self : Store,
  sql_admin : String,
  sql_user : String,
  user : AuthUser,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    if user.is_admin { sql_admin } else { sql_user },
  )
  if !user.is_admin {
    bind_int(stmt, 1, user.user_id)
  }
  let mut n : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    n = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  n
}

///|
pub fn Store::dashboard_stats(
  self : Store,
  user : AuthUser,
) -> DashboardStats raise @plugin_kit.ApiFail {
  let customers = self.query_count_scoped(
    "SELECT COUNT(*) FROM customers",
    "SELECT COUNT(*) FROM customers WHERE owner_id = ?",
    user,
  )
  let open_opportunities = self.query_count_scoped(
    "SELECT COUNT(*) FROM opportunities WHERE status='open'",
    "SELECT COUNT(*) FROM opportunities WHERE status='open' AND owner_id = ?",
    user,
  )
  let won = self.query_count_scoped(
    "SELECT COUNT(*) FROM opportunities WHERE status='won'",
    "SELECT COUNT(*) FROM opportunities WHERE status='won' AND owner_id = ?",
    user,
  )
  let sum_stmt = prepare_stmt(
    self.conn,
    if user.is_admin {
      "SELECT COALESCE(SUM(amount), 0) FROM opportunities WHERE status='open'"
    } else {
      "SELECT COALESCE(SUM(amount), 0) FROM opportunities WHERE status='open' AND owner_id = ?"
    },
  )
  if !user.is_admin {
    bind_int(sum_stmt, 1, user.user_id)
  }
  let mut open_amount = 0.0
  if (sum_stmt.step() catch { _ => false }) {
    open_amount = col_double(sum_stmt, 0)
  }
  sum_stmt.finalize() catch { _ => () }

  let overdue_follow = self.query_count_scoped(
    "SELECT COUNT(*) FROM customers WHERE next_follow_at IS NOT NULL AND status NOT IN ('signed','lost') AND date(next_follow_at) < date('now')",
    "SELECT COUNT(*) FROM customers WHERE next_follow_at IS NOT NULL AND status NOT IN ('signed','lost') AND date(next_follow_at) < date('now') AND owner_id = ?",
    user,
  )
  { customers, open_opportunities, won, open_amount, overdue_follow }
}

///|
pub fn Store::list_due_follow_targets(
  self : Store,
  date : String,
) -> Array[DueFollowTarget] raise @plugin_kit.ApiFail {
  let sql =
    #|SELECT tl.entity_type, tl.entity_id, c.name, tl.dialog_id, c.next_follow_at
    #|  FROM task_links tl
    #|  JOIN customers c ON tl.entity_id = c.id
    #| WHERE tl.entity_type = 'customer'
    #|   AND tl.dialog_id IS NOT NULL
    #|   AND c.next_follow_at = ?
    #|UNION ALL
    #|SELECT tl.entity_type, tl.entity_id, o.title, tl.dialog_id, o.next_follow_at
    #|  FROM task_links tl
    #|  JOIN opportunities o ON tl.entity_id = o.id
    #| WHERE tl.entity_type = 'opportunity'
    #|   AND tl.dialog_id IS NOT NULL
    #|   AND o.status = 'open'
    #|   AND o.next_follow_at = ?
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, date)
  bind_str(stmt, 2, date)
  let out : Array[DueFollowTarget] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      entity_type: col_str(stmt, 0),
      entity_id: col_int(stmt, 1),
      name: col_str(stmt, 2),
      dialog_id: col_int(stmt, 3),
      next_follow_at: col_str(stmt, 4),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::db_local_date(
  self : Store,
  offset_days~ : Int32 = 0,
) -> String raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT date('now', 'localtime', ? || ' days')",
  )
  bind_str(stmt, 1, offset_days.to_string())
  let mut d = ""
  if (stmt.step() catch { _ => false }) {
    d = col_str(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  d
}

// ============================================================
// Federated Unified Search (§1.5)
// ============================================================

///|
fn escape_like_term(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw {
    if ch == '\\' || ch == '%' || ch == '_' {
      buf.write_char('\\')
    }
    buf.write_char(ch)
  }
  buf.to_string()
}

///|
fn map_crm_tone(tone : String) -> String {
  match tone {
    "green" => "success"
    "red" => "danger"
    "amber" => "warning"
    "blue" | "cyan" | "violet" => "info"
    _ => "muted"
  }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
priv struct CrmSearchCandidate {
  id : String
  title : String
  desc : String
  activity : String
  tags : Array[Json]
  query : Map[String, Json]
  priority : Int32
}

///|
fn CrmSearchCandidate::to_entry_json(self : CrmSearchCandidate) -> Json {
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(self.query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(self.id)
  entry["title"] = Json::string(self.title)
  entry["desc"] = Json::string(self.desc)
  entry["activity"] = Json::string(self.activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(self.tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
fn crm_customer_status_en(val : String, fallback : String) -> String {
  match val {
    "lead" => "Lead"
    "following" => "Following"
    "signed" => "Signed"
    "lost" => "Lost"
    _ => fallback
  }
}

///|
fn crm_opp_stage_en(val : String, fallback : String) -> String {
  match val {
    "initial" => "Initial"
    "qualified" => "Qualified"
    "proposal" => "Proposal"
    "negotiation" => "Negotiation"
    _ => fallback
  }
}

///|
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  term : String,
  is_en : Bool,
  limit : Int32,
  offset : Int32,
) -> (Array[Json], Bool) raise @plugin_kit.ApiFail {
  let clean = term.trim().to_owned()
  if clean == "" {
    return ([], false)
  }
  let like_pat = "%\{escape_like_term(clean)}%"
  let fetch_cap = offset + limit + 1

  let status_opts = self.list_options("customer_status", include_archived=true)
  let status_info : Map[String, (String, String)] = Map([])
  for o in status_opts {
    status_info[o.value] = (o.label, map_crm_tone(o.tone))
  }
  let stage_opts = self.list_options("opportunity_stage", include_archived=true)
  let stage_info : Map[String, (String, String)] = Map([])
  for o in stage_opts {
    stage_info[o.value] = (o.label, map_crm_tone(o.tone))
  }

  let candidates : Array[CrmSearchCandidate] = []

  // 1) Customers
  let c_sql = if user.is_admin {
    "SELECT id, name, company, status, source, tags, note, next_follow_at, updated_at FROM customers WHERE (name LIKE ? ESCAPE '\\' OR COALESCE(company,'') LIKE ? ESCAPE '\\' OR COALESCE(tags,'') LIKE ? ESCAPE '\\' OR COALESCE(note,'') LIKE ? ESCAPE '\\' OR COALESCE(source,'') LIKE ? ESCAPE '\\') ORDER BY updated_at DESC, id DESC LIMIT ?"
  } else {
    "SELECT id, name, company, status, source, tags, note, next_follow_at, updated_at FROM customers WHERE owner_id = ? AND (name LIKE ? ESCAPE '\\' OR COALESCE(company,'') LIKE ? ESCAPE '\\' OR COALESCE(tags,'') LIKE ? ESCAPE '\\' OR COALESCE(note,'') LIKE ? ESCAPE '\\' OR COALESCE(source,'') LIKE ? ESCAPE '\\') ORDER BY updated_at DESC, id DESC LIMIT ?"
  }
  let c_stmt = prepare_stmt(self.conn, c_sql)
  let mut idx : Int32 = 1
  if !user.is_admin {
    bind_int(c_stmt, idx, user.user_id)
    idx = idx + 1
  }
  for _ in 0..<5 {
    bind_str(c_stmt, idx, like_pat)
    idx = idx + 1
  }
  bind_int(c_stmt, idx, fetch_cap)
  while (c_stmt.step() catch { _ => false }) {
    let id = col_int(c_stmt, 0)
    let name = col_str(c_stmt, 1)
    let company = col_opt_str(c_stmt, 2).unwrap_or("")
    let status = col_str(c_stmt, 3)
    let source = col_opt_str(c_stmt, 4).unwrap_or("")
    let tags_raw = col_opt_str(c_stmt, 5).unwrap_or("")
    let note = col_opt_str(c_stmt, 6).unwrap_or("")
    let next_follow = col_opt_str(c_stmt, 7).unwrap_or("")
    let updated_at = col_str(c_stmt, 8)

    let title = if company != "" && company != name {
      "\{name} · \{company}"
    } else {
      name
    }
    let desc_parts : Array[String] = []
    if source != "" {
      desc_parts.push(if is_en { "Source: \{source}" } else { "来源：\{source}" })
    }
    if tags_raw != "" {
      desc_parts.push(tags_raw)
    }
    if note != "" {
      desc_parts.push(note)
    }
    if next_follow != "" && desc_parts.length() < 2 {
      desc_parts.push(
        if is_en { "Follow-up: \{next_follow}" } else { "下次跟进：\{next_follow}" },
      )
    }
    let desc = desc_parts.join(" · ")

    let tags : Array[Json] = [
      make_search_tag(if is_en { "Customer" } else { "客户" }, "info"),
    ]
    let (st_label_zh, st_tone) = status_info.get(status).unwrap_or((status, "muted"))
    let st_label = if is_en {
      crm_customer_status_en(status, st_label_zh)
    } else {
      st_label_zh
    }
    if st_label != "" {
      tags.push(make_search_tag(st_label, st_tone))
    }

    let q : Map[String, Json] = Map([])
    q["customer_id"] = Json::number(id.to_double())
    candidates.push({
      id: "customer_\{id}",
      title,
      desc,
      activity: updated_at,
      tags,
      query: q,
      priority: 1,
    })
  }
  c_stmt.finalize() catch { _ => () }

  // 2) Opportunities
  let o_sql = if user.is_admin {
    "SELECT o.id, o.customer_id, o.title, o.stage, o.status, o.amount, o.expected_close_at, o.lost_reason, o.updated_at, c.name, COALESCE(c.company,'') FROM opportunities o JOIN customers c ON c.id = o.customer_id WHERE (o.title LIKE ? ESCAPE '\\' OR COALESCE(o.lost_reason,'') LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR COALESCE(c.company,'') LIKE ? ESCAPE '\\') ORDER BY o.updated_at DESC, o.id DESC LIMIT ?"
  } else {
    "SELECT o.id, o.customer_id, o.title, o.stage, o.status, o.amount, o.expected_close_at, o.lost_reason, o.updated_at, c.name, COALESCE(c.company,'') FROM opportunities o JOIN customers c ON c.id = o.customer_id WHERE o.owner_id = ? AND (o.title LIKE ? ESCAPE '\\' OR COALESCE(o.lost_reason,'') LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR COALESCE(c.company,'') LIKE ? ESCAPE '\\') ORDER BY o.updated_at DESC, o.id DESC LIMIT ?"
  }
  let o_stmt = prepare_stmt(self.conn, o_sql)
  idx = 1
  if !user.is_admin {
    bind_int(o_stmt, idx, user.user_id)
    idx = idx + 1
  }
  for _ in 0..<4 {
    bind_str(o_stmt, idx, like_pat)
    idx = idx + 1
  }
  bind_int(o_stmt, idx, fetch_cap)
  while (o_stmt.step() catch { _ => false }) {
    let id = col_int(o_stmt, 0)
    let title = col_str(o_stmt, 2)
    let stage = col_str(o_stmt, 3)
    let status = col_str(o_stmt, 4)
    let amount = col_opt_double(o_stmt, 5)
    let close_at = col_opt_str(o_stmt, 6).unwrap_or("")
    let lost_reason = col_opt_str(o_stmt, 7).unwrap_or("")
    let updated_at = col_str(o_stmt, 8)
    let cname = col_str(o_stmt, 9)
    let company = col_str(o_stmt, 10)

    let cust_label = if company != "" { company } else { cname }
    let desc_parts : Array[String] = []
    if cust_label != "" {
      desc_parts.push(cust_label)
    }
    if amount is Some(a) {
      desc_parts.push("¥\{a.to_int()}")
    }
    if close_at != "" {
      desc_parts.push(
        if is_en { "Close: \{close_at}" } else { "预计成交：\{close_at}" },
      )
    }
    if lost_reason != "" {
      desc_parts.push(lost_reason)
    }
    let desc = desc_parts.join(" · ")

    let tags : Array[Json] = [
      make_search_tag(if is_en { "Opportunity" } else { "商机" }, "info"),
    ]
    let (os_label, os_tone) = match status {
      "won" => (if is_en { "Won" } else { "赢单" }, "success")
      "lost" => (if is_en { "Lost" } else { "输单" }, "danger")
      _ => (if is_en { "Open" } else { "进行中" }, "info")
    }
    tags.push(make_search_tag(os_label, os_tone))
    if status == "open" {
      let (stg_zh, stg_tone) = stage_info.get(stage).unwrap_or((stage, "muted"))
      let stg_label = if is_en { crm_opp_stage_en(stage, stg_zh) } else { stg_zh }
      if stg_label != "" {
        tags.push(make_search_tag(stg_label, stg_tone))
      }
    }

    let q : Map[String, Json] = Map([])
    q["opportunity_id"] = Json::number(id.to_double())
    candidates.push({
      id: "opportunity_\{id}",
      title,
      desc,
      activity: updated_at,
      tags,
      query: q,
      priority: 2,
    })
  }
  o_stmt.finalize() catch { _ => () }

  // 3) Contacts (scoped strictly to accessible customers)
  let ct_sql = if user.is_admin {
    "SELECT ct.id, ct.customer_id, ct.name, COALESCE(ct.title,''), COALESCE(ct.phone,''), COALESCE(ct.email,''), ct.is_primary, COALESCE(ct.note,''), ct.updated_at, c.name, COALESCE(c.company,'') FROM contacts ct JOIN customers c ON c.id = ct.customer_id WHERE (ct.name LIKE ? ESCAPE '\\' OR COALESCE(ct.title,'') LIKE ? ESCAPE '\\' OR COALESCE(ct.phone,'') LIKE ? ESCAPE '\\' OR COALESCE(ct.email,'') LIKE ? ESCAPE '\\' OR COALESCE(ct.note,'') LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR COALESCE(c.company,'') LIKE ? ESCAPE '\\') ORDER BY ct.updated_at DESC, ct.id DESC LIMIT ?"
  } else {
    "SELECT ct.id, ct.customer_id, ct.name, COALESCE(ct.title,''), COALESCE(ct.phone,''), COALESCE(ct.email,''), ct.is_primary, COALESCE(ct.note,''), ct.updated_at, c.name, COALESCE(c.company,'') FROM contacts ct JOIN customers c ON c.id = ct.customer_id WHERE c.owner_id = ? AND (ct.name LIKE ? ESCAPE '\\' OR COALESCE(ct.title,'') LIKE ? ESCAPE '\\' OR COALESCE(ct.phone,'') LIKE ? ESCAPE '\\' OR COALESCE(ct.email,'') LIKE ? ESCAPE '\\' OR COALESCE(ct.note,'') LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR COALESCE(c.company,'') LIKE ? ESCAPE '\\') ORDER BY ct.updated_at DESC, ct.id DESC LIMIT ?"
  }
  let ct_stmt = prepare_stmt(self.conn, ct_sql)
  idx = 1
  if !user.is_admin {
    bind_int(ct_stmt, idx, user.user_id)
    idx = idx + 1
  }
  for _ in 0..<7 {
    bind_str(ct_stmt, idx, like_pat)
    idx = idx + 1
  }
  bind_int(ct_stmt, idx, fetch_cap)
  while (ct_stmt.step() catch { _ => false }) {
    let id = col_int(ct_stmt, 0)
    let customer_id = col_int(ct_stmt, 1)
    let name = col_str(ct_stmt, 2)
    let role_title = col_str(ct_stmt, 3)
    let phone = col_str(ct_stmt, 4)
    let email = col_str(ct_stmt, 5)
    let is_primary = col_int(ct_stmt, 6)
    let note = col_str(ct_stmt, 7)
    let updated_at = col_str(ct_stmt, 8)
    let cname = col_str(ct_stmt, 9)
    let company = col_str(ct_stmt, 10)

    let title = if role_title != "" { "\{name} · \{role_title}" } else { name }
    let cust_label = if company != "" { company } else { cname }
    let desc_parts : Array[String] = []
    if cust_label != "" {
      desc_parts.push(cust_label)
    }
    if phone != "" {
      desc_parts.push(phone)
    }
    if email != "" {
      desc_parts.push(email)
    }
    if note != "" && desc_parts.length() < 3 {
      desc_parts.push(note)
    }
    let desc = desc_parts.join(" · ")

    let tags : Array[Json] = [
      make_search_tag(if is_en { "Contact" } else { "联系人" }, "muted"),
    ]
    if is_primary != 0 {
      tags.push(
        make_search_tag(if is_en { "Primary" } else { "主联系人" }, "success"),
      )
    }
    if cust_label != "" && tags.length() < 3 {
      tags.push(make_search_tag(cust_label, "info"))
    }

    let q : Map[String, Json] = Map([])
    q["customer_id"] = Json::number(customer_id.to_double())
    q["contact_id"] = Json::number(id.to_double())
    candidates.push({
      id: "contact_\{id}",
      title,
      desc,
      activity: updated_at,
      tags,
      query: q,
      priority: 3,
    })
  }
  ct_stmt.finalize() catch { _ => () }

  candidates.sort_by(fn(a, b) {
    if a.activity != b.activity {
      // Newer activity first
      b.activity.compare(a.activity)
    } else if a.priority != b.priority {
      a.priority.compare(b.priority)
    } else {
      a.id.compare(b.id)
    }
  })

  let total = candidates.length()
  let start = if offset < 0 { 0 } else { offset }
  if start >= total {
    return ([], false)
  }
  let end = if start + limit < total { start + limit } else { total }
  let entries : Array[Json] = []
  for i in start..<end {
    entries.push(candidates[i].to_entry_json())
  }
  let has_more = total > start + limit
  (entries, has_more)
}
