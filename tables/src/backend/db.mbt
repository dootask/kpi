///|
/// SQLite WAL persistence layer for DooTask Tables.
pub struct Store {
  conn : @sqlite3.Connection
}

///|
fn exec_sql(conn : @sqlite3.Connection, sql : String) -> Unit raise ApiFail {
  let mut remaining : StringView = sql[:]
  while true {
    let next = conn.prepare_next(remaining) catch {
      e => raise InternalError("SQL prepare failed: \{@debug.to_string(e)}")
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
            raise InternalError("SQL exec failed: \{@debug.to_string(e)}")
          }
        }
        stmt.finalize() catch {
          e => raise InternalError("SQL finalize failed: \{@debug.to_string(e)}")
        }
        remaining = rest
      }
    }
  }
}

///|
/// Open SQLite database at `db_path`, configure WAL mode & PRAGMAs, and run idempotent migrations.
pub fn Store::open(db_path : String) -> Store raise ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e => raise InternalError("Failed to open SQLite database '\{db_path}': \{@debug.to_string(e)}")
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
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::migrate(self : Store) -> Unit raise ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS meta (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS workbooks (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  icon TEXT NOT NULL DEFAULT 'table',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS tables (
    #|  id TEXT PRIMARY KEY,
    #|  workbook_id TEXT NOT NULL REFERENCES workbooks(id) ON DELETE CASCADE,
    #|  name TEXT NOT NULL,
    #|  views_json TEXT NOT NULL DEFAULT '[]',
    #|  format_rules_json TEXT NOT NULL DEFAULT '[]',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS fields (
    #|  id TEXT PRIMARY KEY,
    #|  table_id TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    #|  name TEXT NOT NULL,
    #|  type TEXT NOT NULL,
    #|  config_json TEXT NOT NULL DEFAULT '{}',
    #|  width INTEGER NOT NULL DEFAULT 150,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  is_primary INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE TABLE IF NOT EXISTS records (
    #|  id TEXT PRIMARY KEY,
    #|  table_id TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    #|  cells_json TEXT NOT NULL DEFAULT '{}',
    #|  linked_task_id INTEGER NOT NULL DEFAULT 0,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  updated_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS table_shares (
    #|  id TEXT PRIMARY KEY,
    #|  table_id TEXT NOT NULL UNIQUE REFERENCES tables(id) ON DELETE CASCADE,
    #|  token TEXT NOT NULL UNIQUE,
    #|  enabled INTEGER NOT NULL DEFAULT 0,
    #|  password_hash TEXT NOT NULL DEFAULT '',
    #|  expires_at TEXT NOT NULL DEFAULT '',
    #|  view_id TEXT NOT NULL DEFAULT '',
    #|  allow_export INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_tables_workbook ON tables(workbook_id, sort_order);
    #|CREATE INDEX IF NOT EXISTS idx_fields_table ON fields(table_id, sort_order);
    #|CREATE INDEX IF NOT EXISTS idx_records_table ON records(table_id, sort_order, created_at);
    #|CREATE INDEX IF NOT EXISTS idx_table_shares_token ON table_shares(token);
  exec_sql(self.conn, schema)
  if !self.table_has_column("tables", "format_rules_json") {
    exec_sql(
      self.conn,
      "ALTER TABLE tables ADD COLUMN format_rules_json TEXT NOT NULL DEFAULT '[]';",
    )
  }
  exec_sql(
    self.conn,
    "INSERT OR REPLACE INTO meta(key, value) VALUES ('schema_version', '2');",
  )
}

///|
fn Store::table_has_column(
  self : Store,
  table_name : String,
  col_name : String,
) -> Bool raise ApiFail {
  let stmt = self.conn.prepare("PRAGMA table_info(\{table_name})") catch {
    e => raise InternalError("table_info prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { e => raise InternalError("step: \{@debug.to_string(e)}") }) {
    let name : String = stmt.column(index=1) catch { _ => "" }
    if name == col_name {
      return true
    }
  }
  false
}

///|
/// Return `(epoch_ms, iso_utc_string)` from SQLite's wall clock.
pub fn Store::now_utc(self : Store) -> (Int64, String) raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT CAST(strftime('%s', 'now') AS INTEGER) * 1000, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')",
  ) catch {
    e => raise InternalError("now_utc prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has_row = stmt.step() catch {
    e => raise InternalError("now_utc step failed: \{@debug.to_string(e)}")
  }
  if has_row {
    let ms : Int64 = stmt.column(index=0) catch { _ => 0L }
    let iso : String = stmt.column(index=1) catch { _ => "1970-01-01T00:00:00Z" }
    (ms, iso)
  } else {
    (0L, "1970-01-01T00:00:00Z")
  }
}

///|
/// Return current journal_mode PRAGMA (used in tests to verify WAL).
pub fn Store::journal_mode(self : Store) -> String raise ApiFail {
  let stmt = self.conn.prepare("PRAGMA journal_mode") catch {
    e => raise InternalError("journal_mode prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has_row = stmt.step() catch {
    e => raise InternalError("journal_mode step failed: \{@debug.to_string(e)}")
  }
  if has_row {
    stmt.column(index=0) catch { _ => "" }
  } else {
    ""
  }
}

///|
pub fn Store::count_workbooks(self : Store) -> Int32 raise ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM workbooks") catch {
    e => raise InternalError("count_workbooks prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has_row = stmt.step() catch {
    e => raise InternalError("count_workbooks step failed: \{@debug.to_string(e)}")
  }
  if has_row {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c.to_int()
  } else {
    0
  }
}

///|
pub fn Store::list_table_summaries(
  self : Store,
  workbook_id : String,
) -> Array[TableSummary] raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT t.id, t.workbook_id, t.name, t.sort_order, " +
    "(SELECT COUNT(*) FROM records r WHERE r.table_id = t.id) AS rec_cnt " +
    "FROM tables t WHERE t.workbook_id = ?1 ORDER BY t.sort_order ASC, t.rowid ASC",
  ) catch {
    e => raise InternalError("list_table_summaries prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, workbook_id) catch {
    e => raise InternalError("bind failed: \{@debug.to_string(e)}")
  }
  let out : Array[TableSummary] = []
  while (stmt.step() catch { e => raise InternalError("step failed: \{@debug.to_string(e)}") }) {
    let id : String = stmt.column(index=0) catch { _ => "" }
    let wb_id : String = stmt.column(index=1) catch { _ => "" }
    let name : String = stmt.column(index=2) catch { _ => "" }
    let sort_order : Int64 = stmt.column(index=3) catch { _ => 0L }
    let rec_cnt : Int64 = stmt.column(index=4) catch { _ => 0L }
    out.push({
      id,
      workbook_id: wb_id,
      name,
      record_count: rec_cnt.to_int(),
      sort_order: sort_order.to_int(),
    })
  }
  out
}

///|
pub fn Store::list_workbooks(self : Store) -> Array[WorkbookInfo] raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, icon, description, created_by, created_at, updated_at " +
    "FROM workbooks ORDER BY created_at ASC, rowid ASC",
  ) catch {
    e => raise InternalError("list_workbooks prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let rows : Array[(String, String, String, String, Int32, String, String)] = []
  while (stmt.step() catch { e => raise InternalError("step failed: \{@debug.to_string(e)}") }) {
    let id : String = stmt.column(index=0) catch { _ => "" }
    let name : String = stmt.column(index=1) catch { _ => "" }
    let icon : String = stmt.column(index=2) catch { _ => "table" }
    let desc : String = stmt.column(index=3) catch { _ => "" }
    let created_by : Int64 = stmt.column(index=4) catch { _ => 0L }
    let created_at : String = stmt.column(index=5) catch { _ => "" }
    let updated_at : String = stmt.column(index=6) catch { _ => "" }
    rows.push((id, name, icon, desc, created_by.to_int(), created_at, updated_at))
  }
  let out : Array[WorkbookInfo] = []
  for row in rows {
    let (id, name, icon, description, created_by, created_at, updated_at) = row
    let tables = self.list_table_summaries(id)
    out.push({
      id,
      name,
      icon,
      description,
      created_by,
      created_at,
      updated_at,
      tables,
    })
  }
  out
}

///|
pub fn Store::get_workbook(
  self : Store,
  workbook_id : String,
) -> WorkbookInfo? raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, icon, description, created_by, created_at, updated_at " +
    "FROM workbooks WHERE id = ?1",
  ) catch {
    e => raise InternalError("get_workbook prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, workbook_id) catch {
    e => raise InternalError("bind failed: \{@debug.to_string(e)}")
  }
  if !(stmt.step() catch { e => raise InternalError("step failed: \{@debug.to_string(e)}") }) {
    return None
  }
  let id : String = stmt.column(index=0) catch { _ => "" }
  let name : String = stmt.column(index=1) catch { _ => "" }
  let icon : String = stmt.column(index=2) catch { _ => "table" }
  let description : String = stmt.column(index=3) catch { _ => "" }
  let created_by : Int64 = stmt.column(index=4) catch { _ => 0L }
  let created_at : String = stmt.column(index=5) catch { _ => "" }
  let updated_at : String = stmt.column(index=6) catch { _ => "" }
  let tables = self.list_table_summaries(id)
  Some({
    id,
    name,
    icon,
    description,
    created_by: created_by.to_int(),
    created_at,
    updated_at,
    tables,
  })
}

///|
pub fn Store::insert_workbook(
  self : Store,
  name : String,
  icon : String,
  description : String,
  created_by : Int32,
) -> WorkbookInfo raise ApiFail {
  let (_, now_iso) = self.now_utc()
  let id = generate_id("wb")
  let stmt = self.conn.prepare(
    "INSERT INTO workbooks (id, name, icon, description, created_by, created_at, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  ) catch {
    e => raise InternalError("insert_workbook prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=2, name) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=3, icon) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=4, description) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=5, created_by.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=6, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=7, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let _ = stmt.step() catch {
    e => raise InternalError("insert_workbook step failed: \{@debug.to_string(e)}")
  }
  {
    id,
    name,
    icon,
    description,
    created_by,
    created_at: now_iso,
    updated_at: now_iso,
    tables: [],
  }
}

///|
pub fn Store::update_workbook(
  self : Store,
  workbook_id : String,
  name? : String,
  icon? : String,
  description? : String,
) -> WorkbookInfo raise ApiFail {
  let existing = match self.get_workbook(workbook_id) {
    Some(wb) => wb
    None => raise NotFound("Workbook not found: \{workbook_id}")
  }
  let new_name = name.unwrap_or(existing.name)
  let new_icon = icon.unwrap_or(existing.icon)
  let new_desc = description.unwrap_or(existing.description)
  let (_, now_iso) = self.now_utc()
  let stmt = self.conn.prepare(
    "UPDATE workbooks SET name = ?1, icon = ?2, description = ?3, updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise InternalError("update_workbook prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, new_name) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=2, new_icon) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=3, new_desc) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=4, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=5, workbook_id) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  let _ = stmt.step() catch {
    e => raise InternalError("update_workbook step failed: \{@debug.to_string(e)}")
  }
  {
    ..existing,
    name: new_name,
    icon: new_icon,
    description: new_desc,
    updated_at: now_iso,
  }
}

///|
pub fn Store::delete_workbook(
  self : Store,
  workbook_id : String,
) -> Unit raise ApiFail {
  let stmt = self.conn.prepare("DELETE FROM workbooks WHERE id = ?1") catch {
    e => raise InternalError("delete_workbook prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, workbook_id) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  let _ = stmt.step() catch {
    e => raise InternalError("delete_workbook step failed: \{@debug.to_string(e)}")
  }
  let changed = self.conn.changes() catch { _ => 0L }
  if changed == 0L {
    raise NotFound("Workbook not found: \{workbook_id}")
  }
}

///|
fn Store::next_table_sort_order(
  self : Store,
  workbook_id : String,
) -> Int32 raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tables WHERE workbook_id = ?1",
  ) catch {
    e => raise InternalError("next_table_sort_order prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, workbook_id) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  if (stmt.step() catch { _ => false }) {
    let v : Int64 = stmt.column(index=0) catch { _ => 0L }
    v.to_int()
  } else {
    0
  }
}

///|
fn parse_json_array_or_empty(raw : String) -> Json {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return Json::array([])
  }
  match parse_json_or(trimmed, Json::array([])) {
    Array(arr) => Json::array(arr)
    _ => Json::array([])
  }
}

///|
pub fn Store::insert_table(
  self : Store,
  workbook_id : String,
  name : String,
  views? : Json,
  format_rules? : Json,
) -> TableInfo raise ApiFail {
  match self.get_workbook(workbook_id) {
    None => raise NotFound("Workbook not found: \{workbook_id}")
    Some(_) => ()
  }
  let (_, now_iso) = self.now_utc()
  let id = generate_id("tbl")
  let sort_order = self.next_table_sort_order(workbook_id)
  let views_json_val = match views {
    Some(Array(a)) => Json::array(a)
    _ => Json::array([])
  }
  let rules_json_val = match format_rules {
    Some(Array(a)) => Json::array(a)
    _ => Json::array([])
  }
  let stmt = self.conn.prepare(
    "INSERT INTO tables (id, workbook_id, name, views_json, format_rules_json, sort_order, created_at, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
  ) catch {
    e => raise InternalError("insert_table prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=2, workbook_id) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=3, name) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=4, views_json_val.stringify()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=5, rules_json_val.stringify()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=6, sort_order.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=7, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=8, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let _ = stmt.step() catch {
    e => raise InternalError("insert_table step failed: \{@debug.to_string(e)}")
  }
  {
    id,
    workbook_id,
    name,
    views: views_json_val,
    format_rules: rules_json_val,
    sort_order,
    created_at: now_iso,
    updated_at: now_iso,
  }
}

///|
pub fn Store::list_tables(
  self : Store,
  workbook_id : String,
) -> Array[TableInfo] raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, workbook_id, name, views_json, format_rules_json, sort_order, created_at, updated_at " +
    "FROM tables WHERE workbook_id = ?1 ORDER BY sort_order ASC, rowid ASC",
  ) catch {
    e => raise InternalError("list_tables prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, workbook_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let out : Array[TableInfo] = []
  while (stmt.step() catch { e => raise InternalError("step: \{@debug.to_string(e)}") }) {
    let id : String = stmt.column(index=0) catch { _ => "" }
    let wb_id : String = stmt.column(index=1) catch { _ => "" }
    let name : String = stmt.column(index=2) catch { _ => "" }
    let views_str : String = stmt.column(index=3) catch { _ => "[]" }
    let rules_str : String = stmt.column(index=4) catch { _ => "[]" }
    let sort_order : Int64 = stmt.column(index=5) catch { _ => 0L }
    let created_at : String = stmt.column(index=6) catch { _ => "" }
    let updated_at : String = stmt.column(index=7) catch { _ => "" }
    out.push({
      id,
      workbook_id: wb_id,
      name,
      views: parse_json_array_or_empty(views_str),
      format_rules: parse_json_array_or_empty(rules_str),
      sort_order: sort_order.to_int(),
      created_at,
      updated_at,
    })
  }
  out
}

///|
pub fn Store::get_table(
  self : Store,
  table_id : String,
) -> TableInfo? raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, workbook_id, name, views_json, format_rules_json, sort_order, created_at, updated_at " +
    "FROM tables WHERE id = ?1",
  ) catch {
    e => raise InternalError("get_table prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  if !(stmt.step() catch { e => raise InternalError("step: \{@debug.to_string(e)}") }) {
    return None
  }
  let id : String = stmt.column(index=0) catch { _ => "" }
  let workbook_id : String = stmt.column(index=1) catch { _ => "" }
  let name : String = stmt.column(index=2) catch { _ => "" }
  let views_str : String = stmt.column(index=3) catch { _ => "[]" }
  let rules_str : String = stmt.column(index=4) catch { _ => "[]" }
  let sort_order : Int64 = stmt.column(index=5) catch { _ => 0L }
  let created_at : String = stmt.column(index=6) catch { _ => "" }
  let updated_at : String = stmt.column(index=7) catch { _ => "" }
  Some({
    id,
    workbook_id,
    name,
    views: parse_json_array_or_empty(views_str),
    format_rules: parse_json_array_or_empty(rules_str),
    sort_order: sort_order.to_int(),
    created_at,
    updated_at,
  })
}

///|
pub fn Store::update_table(
  self : Store,
  table_id : String,
  name? : String,
  views? : Json,
  format_rules? : Json,
) -> TableInfo raise ApiFail {
  let existing = match self.get_table(table_id) {
    Some(t) => t
    None => raise NotFound("Table not found: \{table_id}")
  }
  let new_name = name.unwrap_or(existing.name)
  let new_views = match views {
    Some(Array(a)) => Json::array(a)
    Some(_) => raise BadRequest("INVALID_VIEWS", "views must be a JSON array")
    None => existing.views
  }
  let new_rules = match format_rules {
    Some(Array(a)) => Json::array(a)
    Some(_) =>
      raise BadRequest("INVALID_FORMAT_RULES", "format_rules must be a JSON array")
    None => existing.format_rules
  }
  let (_, now_iso) = self.now_utc()
  let stmt = self.conn.prepare(
    "UPDATE tables SET name = ?1, views_json = ?2, format_rules_json = ?3, updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise InternalError("update_table prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, new_name) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=2, new_views.stringify()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=3, new_rules.stringify()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=4, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=5, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let _ = stmt.step() catch {
    e => raise InternalError("update_table step failed: \{@debug.to_string(e)}")
  }
  {
    ..existing,
    name: new_name,
    views: new_views,
    format_rules: new_rules,
    updated_at: now_iso,
  }
}

///|
pub fn Store::delete_table(
  self : Store,
  table_id : String,
) -> Unit raise ApiFail {
  let stmt = self.conn.prepare("DELETE FROM tables WHERE id = ?1") catch {
    e => raise InternalError("delete_table prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let _ = stmt.step() catch {
    e => raise InternalError("delete_table step failed: \{@debug.to_string(e)}")
  }
  let changed = self.conn.changes() catch { _ => 0L }
  if changed == 0L {
    raise NotFound("Table not found: \{table_id}")
  }
}

///|
pub fn Store::list_fields(
  self : Store,
  table_id : String,
) -> Array[FieldDef] raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, table_id, name, type, config_json, width, sort_order, is_primary " +
    "FROM fields WHERE table_id = ?1 ORDER BY sort_order ASC, rowid ASC",
  ) catch {
    e => raise InternalError("list_fields prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let out : Array[FieldDef] = []
  while (stmt.step() catch { e => raise InternalError("step: \{@debug.to_string(e)}") }) {
    let id : String = stmt.column(index=0) catch { _ => "" }
    let tid : String = stmt.column(index=1) catch { _ => "" }
    let name : String = stmt.column(index=2) catch { _ => "" }
    let field_type : String = stmt.column(index=3) catch { _ => "text" }
    let config_str : String = stmt.column(index=4) catch { _ => "{}" }
    let width : Int64 = stmt.column(index=5) catch { _ => 150L }
    let sort_order : Int64 = stmt.column(index=6) catch { _ => 0L }
    let is_primary : Int64 = stmt.column(index=7) catch { _ => 0L }
    out.push({
      id,
      table_id: tid,
      name,
      field_type,
      config: parse_json_or(config_str, Json::object(Map([]))),
      width: width.to_int(),
      sort_order: sort_order.to_int(),
      is_primary: is_primary != 0L,
    })
  }
  out
}

///|
pub fn Store::get_field(
  self : Store,
  field_id : String,
) -> FieldDef? raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, table_id, name, type, config_json, width, sort_order, is_primary " +
    "FROM fields WHERE id = ?1",
  ) catch {
    e => raise InternalError("get_field prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, field_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  if !(stmt.step() catch { e => raise InternalError("step: \{@debug.to_string(e)}") }) {
    return None
  }
  let id : String = stmt.column(index=0) catch { _ => "" }
  let table_id : String = stmt.column(index=1) catch { _ => "" }
  let name : String = stmt.column(index=2) catch { _ => "" }
  let field_type : String = stmt.column(index=3) catch { _ => "text" }
  let config_str : String = stmt.column(index=4) catch { _ => "{}" }
  let width : Int64 = stmt.column(index=5) catch { _ => 150L }
  let sort_order : Int64 = stmt.column(index=6) catch { _ => 0L }
  let is_primary : Int64 = stmt.column(index=7) catch { _ => 0L }
  Some({
    id,
    table_id,
    name,
    field_type,
    config: parse_json_or(config_str, Json::object(Map([]))),
    width: width.to_int(),
    sort_order: sort_order.to_int(),
    is_primary: is_primary != 0L,
  })
}

///|
fn Store::next_field_sort_order(
  self : Store,
  table_id : String,
) -> Int32 raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM fields WHERE table_id = ?1",
  ) catch {
    e => raise InternalError("next_field_sort_order prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  if (stmt.step() catch { _ => false }) {
    let v : Int64 = stmt.column(index=0) catch { _ => 0L }
    v.to_int()
  } else {
    0
  }
}

///|
pub fn Store::insert_field(
  self : Store,
  table_id : String,
  name : String,
  field_type : String,
  config : Json,
  width~ : Int32 = 150,
  is_primary~ : Bool = false,
  skip_validation~ : Bool = false,
) -> FieldDef raise ApiFail {
  if !is_valid_field_type(field_type) {
    raise BadRequest("INVALID_FIELD_TYPE", "Unsupported field type: \{field_type}")
  }
  let trimmed_name = name.trim().to_owned()
  if trimmed_name == "" {
    raise BadRequest("INVALID_FIELD_NAME", "Field name cannot be empty")
  }
  match self.get_table(table_id) {
    None => raise NotFound("Table not found: \{table_id}")
    Some(_) => ()
  }
  let existing_fields = self.list_fields(table_id)
  for f in existing_fields {
    if f.name == trimmed_name {
      raise BadRequest(
        "DUPLICATE_FIELD_NAME",
        "A field named '\{trimmed_name}' already exists in this table",
      )
    }
  }
  if field_type == "formula" && !skip_validation {
    let expr = extract_formula_expression(config)
    match validate_table_formula(existing_fields, trimmed_name, expr) {
      Ok(_) => ()
      Err((code, msg)) => raise BadRequest(code, msg)
    }
  }
  let id = generate_id("fld")
  let sort_order = self.next_field_sort_order(table_id)
  let primary_flag = if is_primary || existing_fields.is_empty() {
    1L
  } else {
    0L
  }
  let safe_width = if width < 60 { 60 } else if width > 800 { 800 } else { width }
  let stmt = self.conn.prepare(
    "INSERT INTO fields (id, table_id, name, type, config_json, width, sort_order, is_primary) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
  ) catch {
    e => raise InternalError("insert_field prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=2, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=3, trimmed_name) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=4, field_type) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=5, config.stringify()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=6, safe_width.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=7, sort_order.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=8, primary_flag) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  let _ = stmt.step() catch {
    e => raise InternalError("insert_field step failed: \{@debug.to_string(e)}")
  }
  {
    id,
    table_id,
    name: trimmed_name,
    field_type,
    config,
    width: safe_width,
    sort_order,
    is_primary: primary_flag != 0L,
  }
}

///|
pub fn Store::update_field(
  self : Store,
  field_id : String,
  name? : String,
  field_type? : String,
  config? : Json,
  width? : Int32,
  sort_order? : Int32,
) -> FieldDef raise ApiFail {
  let existing = match self.get_field(field_id) {
    Some(f) => f
    None => raise NotFound("Field not found: \{field_id}")
  }
  let new_name = match name {
    Some(n) => {
      let t = n.trim().to_owned()
      if t == "" {
        raise BadRequest("INVALID_FIELD_NAME", "Field name cannot be empty")
      }
      t
    }
    None => existing.name
  }
  let new_type = match field_type {
    Some(t) => {
      if !is_valid_field_type(t) {
        raise BadRequest("INVALID_FIELD_TYPE", "Unsupported field type: \{t}")
      }
      t
    }
    None => existing.field_type
  }
  let new_config = config.unwrap_or(existing.config)
  let new_width = match width {
    Some(w) => if w < 60 { 60 } else if w > 800 { 800 } else { w }
    None => existing.width
  }
  let new_sort = sort_order.unwrap_or(existing.sort_order)

  let table_fields = self.list_fields(existing.table_id)
  for f in table_fields {
    if f.id != field_id && f.name == new_name {
      raise BadRequest(
        "DUPLICATE_FIELD_NAME",
        "A field named '\{new_name}' already exists in this table",
      )
    }
  }
  if new_type == "formula" {
    let expr = extract_formula_expression(new_config)
    match
      validate_table_formula(
        table_fields,
        new_name,
        expr,
        exclude_field_id=field_id,
      ) {
      Ok(_) => ()
      Err((code, msg)) => raise BadRequest(code, msg)
    }
  }

  let stmt = self.conn.prepare(
    "UPDATE fields SET name = ?1, type = ?2, config_json = ?3, width = ?4, sort_order = ?5 " +
    "WHERE id = ?6",
  ) catch {
    e => raise InternalError("update_field prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, new_name) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=2, new_type) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=3, new_config.stringify()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=4, new_width.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=5, new_sort.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=6, field_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let _ = stmt.step() catch {
    e => raise InternalError("update_field step failed: \{@debug.to_string(e)}")
  }
  {
    ..existing,
    name: new_name,
    field_type: new_type,
    config: new_config,
    width: new_width,
    sort_order: new_sort,
  }
}

///|
pub fn Store::delete_field(
  self : Store,
  field_id : String,
) -> String raise ApiFail {
  let existing = match self.get_field(field_id) {
    Some(f) => f
    None => raise NotFound("Field not found: \{field_id}")
  }
  let stmt = self.conn.prepare("DELETE FROM fields WHERE id = ?1") catch {
    e => raise InternalError("delete_field prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, field_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let _ = stmt.step() catch {
    e => raise InternalError("delete_field step failed: \{@debug.to_string(e)}")
  }
  existing.table_id
}

///|
pub fn Store::reorder_fields(
  self : Store,
  table_id : String,
  field_ids : Array[String],
) -> Array[FieldDef] raise ApiFail {
  match self.get_table(table_id) {
    None => raise NotFound("Table not found: \{table_id}")
    Some(_) => ()
  }
  for idx, fid in field_ids {
    let stmt = self.conn.prepare(
      "UPDATE fields SET sort_order = ?1 WHERE id = ?2 AND table_id = ?3",
    ) catch {
      e => raise InternalError("reorder_fields prepare failed: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, idx.to_int64()) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=2, fid) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
    stmt.bind(index=3, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
    let _ = stmt.step() catch {
      e => raise InternalError("reorder_fields step failed: \{@debug.to_string(e)}")
    }
  }
  self.list_fields(table_id)
}

///|
fn Store::next_record_sort_order(
  self : Store,
  table_id : String,
) -> Int32 raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM records WHERE table_id = ?1",
  ) catch {
    e => raise InternalError("next_record_sort_order prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  if (stmt.step() catch { _ => false }) {
    let v : Int64 = stmt.column(index=0) catch { _ => 0L }
    v.to_int()
  } else {
    0
  }
}

///|
pub fn Store::list_records(
  self : Store,
  table_id : String,
  fields : Array[FieldDef],
) -> Array[RecordItem] raise ApiFail {
  let (now_ms, _) = self.now_utc()
  let stmt = self.conn.prepare(
    "SELECT id, table_id, cells_json, linked_task_id, version, sort_order, " +
    "created_by, updated_by, created_at, updated_at " +
    "FROM records WHERE table_id = ?1 ORDER BY sort_order ASC, rowid ASC",
  ) catch {
    e => raise InternalError("list_records prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let out : Array[RecordItem] = []
  while (stmt.step() catch { e => raise InternalError("step: \{@debug.to_string(e)}") }) {
    let id : String = stmt.column(index=0) catch { _ => "" }
    let tid : String = stmt.column(index=1) catch { _ => "" }
    let cells_str : String = stmt.column(index=2) catch { _ => "{}" }
    let linked_task_id : Int64 = stmt.column(index=3) catch { _ => 0L }
    let version : Int64 = stmt.column(index=4) catch { _ => 1L }
    let sort_order : Int64 = stmt.column(index=5) catch { _ => 0L }
    let created_by : Int64 = stmt.column(index=6) catch { _ => 0L }
    let updated_by : Int64 = stmt.column(index=7) catch { _ => 0L }
    let created_at : String = stmt.column(index=8) catch { _ => "" }
    let updated_at : String = stmt.column(index=9) catch { _ => "" }
    let cells = parse_json_object(cells_str)
    let computed = evaluate_record_formulas(fields, cells, now_ms)
    out.push({
      id,
      table_id: tid,
      cells,
      computed,
      linked_task_id: linked_task_id.to_int(),
      version: version.to_int(),
      sort_order: sort_order.to_int(),
      created_by: created_by.to_int(),
      updated_by: updated_by.to_int(),
      created_at,
      updated_at,
    })
  }
  out
}

///|
pub fn Store::get_record(
  self : Store,
  record_id : String,
) -> RecordItem? raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, table_id, cells_json, linked_task_id, version, sort_order, " +
    "created_by, updated_by, created_at, updated_at " +
    "FROM records WHERE id = ?1",
  ) catch {
    e => raise InternalError("get_record prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, record_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  if !(stmt.step() catch { e => raise InternalError("step: \{@debug.to_string(e)}") }) {
    return None
  }
  let id : String = stmt.column(index=0) catch { _ => "" }
  let table_id : String = stmt.column(index=1) catch { _ => "" }
  let cells_str : String = stmt.column(index=2) catch { _ => "{}" }
  let linked_task_id : Int64 = stmt.column(index=3) catch { _ => 0L }
  let version : Int64 = stmt.column(index=4) catch { _ => 1L }
  let sort_order : Int64 = stmt.column(index=5) catch { _ => 0L }
  let created_by : Int64 = stmt.column(index=6) catch { _ => 0L }
  let updated_by : Int64 = stmt.column(index=7) catch { _ => 0L }
  let created_at : String = stmt.column(index=8) catch { _ => "" }
  let updated_at : String = stmt.column(index=9) catch { _ => "" }
  let fields = self.list_fields(table_id)
  let (now_ms, _) = self.now_utc()
  let cells = parse_json_object(cells_str)
  let computed = evaluate_record_formulas(fields, cells, now_ms)
  Some({
    id,
    table_id,
    cells,
    computed,
    linked_task_id: linked_task_id.to_int(),
    version: version.to_int(),
    sort_order: sort_order.to_int(),
    created_by: created_by.to_int(),
    updated_by: updated_by.to_int(),
    created_at,
    updated_at,
  })
}

///|
/// Map a select/multi_select option string: keep existing option id, or resolve label -> option id.
fn normalize_option_value(config : Json, raw : String) -> String {
  if raw == "" {
    return ""
  }
  let labels = build_option_labels(config)
  if labels.contains(raw) {
    return raw
  }
  // Exact label match first
  for id, label in labels {
    if label == raw {
      return id
    }
  }
  // Trimmed case-insensitive fallback
  let target = raw.trim().to_owned().to_lower()
  if target != "" {
    for id, label in labels {
      if label.trim().to_owned().to_lower() == target {
        return id
      }
    }
  }
  raw
}

///|
/// Normalize a single cell value according to its field type.
fn normalize_cell_value_for_field(field : FieldDef, val : Json) -> Json {
  match field.field_type {
    "select" =>
      match val {
        String(s) => Json::string(normalize_option_value(field.config, s))
        _ => val
      }
    "multi_select" =>
      match val {
        Array(items) => {
          let mapped : Array[Json] = []
          for item in items {
            match item {
              String(s) => {
                let norm = normalize_option_value(field.config, s)
                if norm != "" {
                  mapped.push(Json::string(norm))
                }
              }
              other => mapped.push(other)
            }
          }
          Json::array(mapped)
        }
        String(s) => {
          let trimmed = s.trim().to_owned()
          if trimmed == "" {
            Json::array([])
          } else {
            Json::array([Json::string(normalize_option_value(field.config, trimmed))])
          }
        }
        _ => val
      }
    "image" => normalize_image_cell(val)
    _ => val
  }
}

///|
/// Resolve AI-friendly cell keys (exact field.id -> exact field.name -> trimmed CI field.name),
/// strip formula fields, and normalize `select`, `multi_select`, and `image` values.
pub fn normalize_cells_for_write(
  fields : Array[FieldDef],
  cells : Map[String, Json],
) -> Map[String, Json] {
  let by_id : Map[String, FieldDef] = Map([])
  let by_name : Map[String, FieldDef] = Map([])
  let by_ci_name : Map[String, FieldDef] = Map([])
  for f in fields {
    by_id[f.id] = f
    by_name[f.name] = f
    let ci = f.name.trim().to_owned().to_lower()
    if !by_ci_name.contains(ci) {
      by_ci_name[ci] = f
    }
  }

  let out : Map[String, Json] = Map([])
  let set_by_id : Map[String, Bool] = Map([])

  // Pass 1: exact field.id keys take highest priority
  for k, v in cells {
    if by_id.get(k) is Some(f) {
      if f.field_type != "formula" {
        out[f.id] = normalize_cell_value_for_field(f, v)
        set_by_id[f.id] = true
      }
    }
  }

  // Pass 2: field.name (exact, then trimmed CI), plus unknown passthrough keys
  for k, v in cells {
    if by_id.contains(k) {
      continue
    }
    let matched_field : FieldDef? = match by_name.get(k) {
      Some(f) => Some(f)
      None => by_ci_name.get(k.trim().to_owned().to_lower())
    }
    match matched_field {
      Some(f) =>
        if f.field_type != "formula" && !set_by_id.contains(f.id) {
          out[f.id] = normalize_cell_value_for_field(f, v)
        }
      None => out[k] = v
    }
  }

  out
}

///|
pub fn Store::insert_record(
  self : Store,
  table_id : String,
  cells : Map[String, Json],
  user_id : Int32,
  linked_task_id? : Int32,
) -> RecordItem raise ApiFail {
  match self.get_table(table_id) {
    None => raise NotFound("Table not found: \{table_id}")
    Some(_) => ()
  }
  let fields = self.list_fields(table_id)
  let clean_cells = normalize_cells_for_write(fields, cells)
  let resolved_task_id = match linked_task_id {
    Some(tid) => tid
    None => extract_linked_task_id(fields, clean_cells).unwrap_or(0)
  }
  let (now_ms, now_iso) = self.now_utc()
  let id = generate_id("rec")
  let sort_order = self.next_record_sort_order(table_id)
  let stmt = self.conn.prepare(
    "INSERT INTO records (id, table_id, cells_json, linked_task_id, version, sort_order, " +
    "created_by, updated_by, created_at, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?7, ?8, ?9)",
  ) catch {
    e => raise InternalError("insert_record prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=2, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=3, Json::object(clean_cells).stringify()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=4, resolved_task_id.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=5, sort_order.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=6, user_id.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=7, user_id.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=8, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=9, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let _ = stmt.step() catch {
    e => raise InternalError("insert_record step failed: \{@debug.to_string(e)}")
  }
  let computed = evaluate_record_formulas(fields, clean_cells, now_ms)
  {
    id,
    table_id,
    cells: clean_cells,
    computed,
    linked_task_id: resolved_task_id,
    version: 1,
    sort_order,
    created_by: user_id,
    updated_by: user_id,
    created_at: now_iso,
    updated_at: now_iso,
  }
}

///|
pub fn Store::insert_records_batch(
  self : Store,
  table_id : String,
  rows : Array[Map[String, Json]],
  user_id : Int32,
) -> Int32 raise ApiFail {
  match self.get_table(table_id) {
    None => raise NotFound("Table not found: \{table_id}")
    Some(_) => ()
  }
  let fields = self.list_fields(table_id)
  let (_, now_iso) = self.now_utc()
  let mut next_sort = self.next_record_sort_order(table_id)
  let mut created = 0
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  errdefer (exec_sql(self.conn, "ROLLBACK") catch { _ => () })
  for raw_cells in rows {
    let clean_cells = normalize_cells_for_write(fields, raw_cells)
    let task_id = extract_linked_task_id(fields, clean_cells).unwrap_or(0)
    let id = generate_id("rec")
    let stmt = self.conn.prepare(
      "INSERT INTO records (id, table_id, cells_json, linked_task_id, version, sort_order, " +
      "created_by, updated_by, created_at, updated_at) " +
      "VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?7, ?8, ?9)",
    ) catch {
      e =>
        raise InternalError(
          "batch insert prepare failed: \{@debug.to_string(e)}",
        )
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, id) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=2, table_id) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=3, Json::object(clean_cells).stringify()) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=4, task_id.to_int64()) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=5, next_sort.to_int64()) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=6, user_id.to_int64()) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=7, user_id.to_int64()) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=8, now_iso) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=9, now_iso) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    let _ = stmt.step() catch {
      e =>
        raise InternalError("batch insert step failed: \{@debug.to_string(e)}")
    }
    next_sort += 1
    created += 1
  }
  exec_sql(self.conn, "COMMIT")
  created
}

///|
pub fn Store::update_record(
  self : Store,
  record_id : String,
  patch_cells : Map[String, Json],
  user_id : Int32,
  expected_version? : Int32,
  linked_task_id? : Int32,
) -> RecordItem raise ApiFail {
  let existing = match self.get_record(record_id) {
    Some(r) => r
    None => raise NotFound("Record not found: \{record_id}")
  }
  if expected_version is Some(v) && v != existing.version {
    raise Conflict(
      "VERSION_CONFLICT",
      "Record was modified by another user (expected version \{v}, current version \{existing.version})",
      Some(existing.to_json()),
    )
  }
  let fields = self.list_fields(existing.table_id)
  let normalized_patch = normalize_cells_for_write(fields, patch_cells)
  let merged : Map[String, Json] = Map([])
  for k, v in existing.cells {
    merged[k] = v
  }
  for k, v in normalized_patch {
    merged[k] = v
  }
  let clean_cells = normalize_cells_for_write(fields, merged)
  let resolved_task_id = match linked_task_id {
    Some(tid) => tid
    None =>
      extract_linked_task_id(fields, clean_cells).unwrap_or(
        existing.linked_task_id,
      )
  }
  let new_version = existing.version + 1
  let (now_ms, now_iso) = self.now_utc()
  let stmt = self.conn.prepare(
    "UPDATE records SET cells_json = ?1, linked_task_id = ?2, version = ?3, " +
    "updated_by = ?4, updated_at = ?5 WHERE id = ?6 AND version = ?7",
  ) catch {
    e => raise InternalError("update_record prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, Json::object(clean_cells).stringify()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=2, resolved_task_id.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=3, new_version.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=4, user_id.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  stmt.bind(index=5, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=6, record_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  stmt.bind(index=7, existing.version.to_int64()) catch {
    e => raise InternalError("bind: \{@debug.to_string(e)}")
  }
  let _ = stmt.step() catch {
    e => raise InternalError("update_record step failed: \{@debug.to_string(e)}")
  }
  let changed = self.conn.changes() catch { _ => 0L }
  if changed == 0L {
    let latest = self.get_record(record_id).map(r => r.to_json())
    raise Conflict(
      "VERSION_CONFLICT",
      "Record was concurrently modified",
      latest,
    )
  }
  let computed = evaluate_record_formulas(fields, clean_cells, now_ms)
  {
    ..existing,
    cells: clean_cells,
    computed,
    linked_task_id: resolved_task_id,
    version: new_version,
    updated_by: user_id,
    updated_at: now_iso,
  }
}

///|
pub fn Store::delete_record(
  self : Store,
  record_id : String,
) -> String raise ApiFail {
  let existing = match self.get_record(record_id) {
    Some(r) => r
    None => raise NotFound("Record not found: \{record_id}")
  }
  let stmt = self.conn.prepare("DELETE FROM records WHERE id = ?1") catch {
    e => raise InternalError("delete_record prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, record_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  let _ = stmt.step() catch {
    e => raise InternalError("delete_record step failed: \{@debug.to_string(e)}")
  }
  existing.table_id
}

///|
pub fn Store::delete_records_batch(
  self : Store,
  table_id : String,
  ids : Array[String],
) -> Int32 raise ApiFail {
  match self.get_table(table_id) {
    None => raise NotFound("Table not found: \{table_id}")
    Some(_) => ()
  }
  let mut deleted = 0
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  errdefer (exec_sql(self.conn, "ROLLBACK") catch { _ => () })
  for rid in ids {
    let stmt = self.conn.prepare(
      "DELETE FROM records WHERE id = ?1 AND table_id = ?2",
    ) catch {
      e =>
        raise InternalError(
          "batch delete prepare failed: \{@debug.to_string(e)}",
        )
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, rid) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    stmt.bind(index=2, table_id) catch {
      e => raise InternalError("bind: \{@debug.to_string(e)}")
    }
    let _ = stmt.step() catch {
      e =>
        raise InternalError("batch delete step failed: \{@debug.to_string(e)}")
    }
    let c = self.conn.changes() catch { _ => 0L }
    deleted += c.to_int()
  }
  exec_sql(self.conn, "COMMIT")
  deleted
}

///|
fn read_share_row(stmt : @sqlite3.Statement) -> ShareRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let table_id : String = stmt.column(index=1) catch { _ => "" }
  let token : String = stmt.column(index=2) catch { _ => "" }
  let enabled : Int64 = stmt.column(index=3) catch { _ => 0L }
  let password_hash : String = stmt.column(index=4) catch { _ => "" }
  let expires_at : String = stmt.column(index=5) catch { _ => "" }
  let view_id : String = stmt.column(index=6) catch { _ => "" }
  let allow_export : Int64 = stmt.column(index=7) catch { _ => 1L }
  let created_by : Int64 = stmt.column(index=8) catch { _ => 0L }
  let created_at : String = stmt.column(index=9) catch { _ => "" }
  let updated_at : String = stmt.column(index=10) catch { _ => "" }
  {
    id,
    table_id,
    token,
    enabled: enabled != 0L,
    password_hash,
    expires_at,
    view_id,
    allow_export: allow_export != 0L,
    created_by: created_by.to_int(),
    created_at,
    updated_at,
  }
}

///|
pub fn Store::get_share_by_table(
  self : Store,
  table_id : String,
) -> ShareRecord? raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, table_id, token, enabled, password_hash, expires_at, view_id, " +
    "allow_export, created_by, created_at, updated_at FROM table_shares WHERE table_id = ?1",
  ) catch {
    e => raise InternalError("get_share_by_table prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  if !(stmt.step() catch { e => raise InternalError("step: \{@debug.to_string(e)}") }) {
    return None
  }
  Some(read_share_row(stmt))
}

///|
pub fn Store::get_share_by_token(
  self : Store,
  token : String,
) -> ShareRecord? raise ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, table_id, token, enabled, password_hash, expires_at, view_id, " +
    "allow_export, created_by, created_at, updated_at FROM table_shares WHERE token = ?1",
  ) catch {
    e => raise InternalError("get_share_by_token prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, token) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
  if !(stmt.step() catch { e => raise InternalError("step: \{@debug.to_string(e)}") }) {
    return None
  }
  Some(read_share_row(stmt))
}

///|
pub fn Store::upsert_share(
  self : Store,
  table_id : String,
  enabled? : Bool,
  password? : String,
  clear_password~ : Bool = false,
  expires_at? : String,
  view_id? : String,
  allow_export? : Bool,
  user_id~ : Int32 = 0,
) -> ShareRecord raise ApiFail {
  match self.get_table(table_id) {
    None => raise NotFound("Table not found: \{table_id}")
    Some(_) => ()
  }
  let (_, now_iso) = self.now_utc()
  match self.get_share_by_table(table_id) {
    None => {
      let id = generate_id("shr")
      let token = generate_token()
      let new_enabled = enabled.unwrap_or(false)
      let new_pw_hash = if clear_password {
        ""
      } else {
        match password {
          Some(p) if p != "" => hash_share_password(p)
          _ => ""
        }
      }
      let new_expires = expires_at.unwrap_or("").trim().to_owned()
      let new_view = view_id.unwrap_or("").trim().to_owned()
      let new_export = allow_export.unwrap_or(true)
      let stmt = self.conn.prepare(
        "INSERT INTO table_shares (id, table_id, token, enabled, password_hash, expires_at, " +
        "view_id, allow_export, created_by, created_at, updated_at) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
      ) catch {
        e => raise InternalError("insert share prepare failed: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      stmt.bind(index=2, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      stmt.bind(index=3, token) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      stmt.bind(index=4, if new_enabled { 1L } else { 0L }) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=5, new_pw_hash) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=6, new_expires) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=7, new_view) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=8, if new_export { 1L } else { 0L }) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=9, user_id.to_int64()) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=10, now_iso) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=11, now_iso) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      let _ = stmt.step() catch {
        e => raise InternalError("insert share step failed: \{@debug.to_string(e)}")
      }
      {
        id,
        table_id,
        token,
        enabled: new_enabled,
        password_hash: new_pw_hash,
        expires_at: new_expires,
        view_id: new_view,
        allow_export: new_export,
        created_by: user_id,
        created_at: now_iso,
        updated_at: now_iso,
      }
    }
    Some(existing) => {
      let new_enabled = enabled.unwrap_or(existing.enabled)
      let new_pw_hash = if clear_password {
        ""
      } else {
        match password {
          Some(p) if p != "" => hash_share_password(p)
          _ => existing.password_hash
        }
      }
      let new_expires = match expires_at {
        Some(s) => s.trim().to_owned()
        None => existing.expires_at
      }
      let new_view = match view_id {
        Some(s) => s.trim().to_owned()
        None => existing.view_id
      }
      let new_export = allow_export.unwrap_or(existing.allow_export)
      let stmt = self.conn.prepare(
        "UPDATE table_shares SET enabled = ?1, password_hash = ?2, expires_at = ?3, " +
        "view_id = ?4, allow_export = ?5, updated_at = ?6 WHERE table_id = ?7",
      ) catch {
        e => raise InternalError("update share prepare failed: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, if new_enabled { 1L } else { 0L }) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=2, new_pw_hash) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=3, new_expires) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=4, new_view) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=5, if new_export { 1L } else { 0L }) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=6, now_iso) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=7, table_id) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      let _ = stmt.step() catch {
        e => raise InternalError("update share step failed: \{@debug.to_string(e)}")
      }
      {
        ..existing,
        enabled: new_enabled,
        password_hash: new_pw_hash,
        expires_at: new_expires,
        view_id: new_view,
        allow_export: new_export,
        updated_at: now_iso,
      }
    }
  }
}

///|
pub fn Store::rotate_share_token(
  self : Store,
  table_id : String,
  user_id~ : Int32 = 0,
) -> ShareRecord raise ApiFail {
  match self.get_table(table_id) {
    None => raise NotFound("Table not found: \{table_id}")
    Some(_) => ()
  }
  let (_, now_iso) = self.now_utc()
  let new_token = generate_token()
  match self.get_share_by_table(table_id) {
    None => {
      let id = generate_id("shr")
      let stmt = self.conn.prepare(
        "INSERT INTO table_shares (id, table_id, token, enabled, password_hash, expires_at, " +
        "view_id, allow_export, created_by, created_at, updated_at) " +
        "VALUES (?1, ?2, ?3, 0, '', '', '', 1, ?4, ?5, ?6)",
      ) catch {
        e => raise InternalError("rotate share insert prepare failed: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      stmt.bind(index=2, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      stmt.bind(index=3, new_token) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      stmt.bind(index=4, user_id.to_int64()) catch {
        e => raise InternalError("bind: \{@debug.to_string(e)}")
      }
      stmt.bind(index=5, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      stmt.bind(index=6, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      let _ = stmt.step() catch {
        e => raise InternalError("rotate share insert step failed: \{@debug.to_string(e)}")
      }
      {
        id,
        table_id,
        token: new_token,
        enabled: false,
        password_hash: "",
        expires_at: "",
        view_id: "",
        allow_export: true,
        created_by: user_id,
        created_at: now_iso,
        updated_at: now_iso,
      }
    }
    Some(existing) => {
      let stmt = self.conn.prepare(
        "UPDATE table_shares SET token = ?1, updated_at = ?2 WHERE table_id = ?3",
      ) catch {
        e => raise InternalError("rotate share update prepare failed: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, new_token) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      stmt.bind(index=2, now_iso) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      stmt.bind(index=3, table_id) catch { e => raise InternalError("bind: \{@debug.to_string(e)}") }
      let _ = stmt.step() catch {
        e => raise InternalError("rotate share update step failed: \{@debug.to_string(e)}")
      }
      { ..existing, token: new_token, updated_at: now_iso }
    }
  }
}
