///|
/// SQLite WAL persistence layer for Shop Floor:
/// Schema initialization, query helpers, and realistic manufacturing seed data.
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
fn col_i64(stmt : @sqlite3.Statement, index : Int32) -> Int64 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => i
    @sqlite3.Real(d) => d.to_int64()
    @sqlite3.Text(s) => @string.parse_int64(s) catch { _ => 0L }
    _ => 0L
  }
}

///|
fn col_bool(stmt : @sqlite3.Statement, index : Int32) -> Bool {
  col_i64(stmt, index) != 0L
}

///|
fn bind_str(stmt : @sqlite3.Statement, index : Int32, val : String) -> Unit {
  stmt.bind(index~, @sqlite3.Text(val)) catch { _ => () }
}

///|
fn bind_int(stmt : @sqlite3.Statement, index : Int32, val : Int32) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val.to_int64())) catch { _ => () }
}

///|
fn bind_i64(stmt : @sqlite3.Statement, index : Int32, val : Int64) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val)) catch { _ => () }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(if val { 1L } else { 0L })) catch { _ => () }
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
      let msg = @debug.to_string(e)
      if msg.contains("UNIQUE") || msg.contains("constraint") {
        raise @plugin_kit.Conflict("DUPLICATE_RECORD", "记录已存在或违反唯一性约束")
      }
      raise @plugin_kit.Internal("SQL step failed: \{msg}")
    }
  }
  stmt.finalize() catch {
    e =>
      raise @plugin_kit.Internal("SQL finalize failed: \{@debug.to_string(e)}")
  }
}

///|
let id_counter : Ref[Int64] = { val: 100L }

///|
pub fn next_id(prefix : String) -> String {
  id_counter.val = id_counter.val + 1L
  "\{prefix}_\{@plugin_kit.now_ms()}_\{id_counter.val}"
}

///|
pub fn today_date_str() -> String {
  let iso = @plugin_kit.now_iso()
  if iso.length() >= 10 {
    iso[:10].to_owned()
  } else {
    "2026-12-29"
  }
}

///|
pub fn Store::open(
  db_path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite DB: \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    (
      #|PRAGMA journal_mode = WAL;
      #|PRAGMA synchronous = NORMAL;
      #|PRAGMA foreign_keys = ON;
      #|PRAGMA busy_timeout = 5000;
    ),
  )
  let store : Store = { conn, }
  store.init_schema()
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
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    (
      #|CREATE TABLE IF NOT EXISTS routes (
      #|  id TEXT PRIMARY KEY,
      #|  route_code TEXT NOT NULL,
      #|  product_code TEXT NOT NULL,
      #|  product_name TEXT NOT NULL,
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  unit TEXT NOT NULL DEFAULT '件',
      #|  qty_precision INTEGER NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  is_frozen INTEGER NOT NULL DEFAULT 0,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(route_code, version)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS route_steps (
      #|  id TEXT PRIMARY KEY,
      #|  route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
      #|  step_seq INTEGER NOT NULL,
      #|  step_code TEXT NOT NULL,
      #|  step_name TEXT NOT NULL,
      #|  station_code TEXT NOT NULL,
      #|  station_name TEXT NOT NULL,
      #|  team_dept_id INTEGER NOT NULL DEFAULT 0,
      #|  team_name TEXT NOT NULL DEFAULT '',
      #|  std_minutes_per_unit INTEGER NOT NULL DEFAULT 10,
      #|  require_qa INTEGER NOT NULL DEFAULT 0,
      #|  allow_skip INTEGER NOT NULL DEFAULT 0,
      #|  authorized_operator_ids TEXT NOT NULL DEFAULT '[]',
      #|  UNIQUE(route_id, step_seq)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS shifts (
      #|  id TEXT PRIMARY KEY,
      #|  shift_code TEXT NOT NULL UNIQUE,
      #|  shift_name TEXT NOT NULL,
      #|  start_time TEXT NOT NULL,
      #|  end_time TEXT NOT NULL,
      #|  crosses_midnight INTEGER NOT NULL DEFAULT 0,
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  team_dept_id INTEGER NOT NULL DEFAULT 0,
      #|  team_name TEXT NOT NULL DEFAULT '',
      #|  active INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS work_orders (
      #|  id TEXT PRIMARY KEY,
      #|  wo_no TEXT NOT NULL UNIQUE,
      #|  product_code TEXT NOT NULL,
      #|  product_name TEXT NOT NULL,
      #|  route_id TEXT NOT NULL REFERENCES routes(id),
      #|  route_code TEXT NOT NULL,
      #|  route_version INTEGER NOT NULL DEFAULT 1,
      #|  unit TEXT NOT NULL DEFAULT '件',
      #|  planned_qty INTEGER NOT NULL,
      #|  released_qty INTEGER NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL DEFAULT 'planned',
      #|  priority TEXT NOT NULL DEFAULT 'normal',
      #|  team_dept_id INTEGER NOT NULL DEFAULT 0,
      #|  team_name TEXT NOT NULL DEFAULT '',
      #|  shift_id TEXT NOT NULL DEFAULT '',
      #|  shift_name TEXT NOT NULL DEFAULT '',
      #|  shift_date TEXT NOT NULL DEFAULT '',
      #|  due_date TEXT NOT NULL DEFAULT '',
      #|  customer_ref TEXT NOT NULL DEFAULT '',
      #|  pause_reason TEXT NOT NULL DEFAULT '',
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  closed_at TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_wo_status_date ON work_orders(status, shift_date);
      #|
      #|CREATE TABLE IF NOT EXISTS lots (
      #|  id TEXT PRIMARY KEY,
      #|  lot_no TEXT NOT NULL UNIQUE,
      #|  wo_id TEXT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      #|  wo_no TEXT NOT NULL,
      #|  parent_lot_id TEXT NOT NULL DEFAULT '',
      #|  lot_type TEXT NOT NULL DEFAULT 'main',
      #|  lot_qty INTEGER NOT NULL,
      #|  current_step_seq INTEGER NOT NULL DEFAULT 10,
      #|  status TEXT NOT NULL DEFAULT 'planned',
      #|  shift_date TEXT NOT NULL DEFAULT '',
      #|  team_dept_id INTEGER NOT NULL DEFAULT 0,
      #|  team_name TEXT NOT NULL DEFAULT '',
      #|  qr_code TEXT NOT NULL UNIQUE,
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_lots_wo ON lots(wo_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS lot_links (
      #|  id TEXT PRIMARY KEY,
      #|  parent_lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
      #|  parent_lot_no TEXT NOT NULL,
      #|  child_lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
      #|  child_lot_no TEXT NOT NULL,
      #|  link_type TEXT NOT NULL,
      #|  source_op_id TEXT NOT NULL DEFAULT '',
      #|  target_step_seq INTEGER NOT NULL DEFAULT 10,
      #|  qty INTEGER NOT NULL,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS operations (
      #|  id TEXT PRIMARY KEY,
      #|  lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
      #|  lot_no TEXT NOT NULL,
      #|  lot_type TEXT NOT NULL DEFAULT 'main',
      #|  wo_id TEXT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      #|  wo_no TEXT NOT NULL,
      #|  product_code TEXT NOT NULL,
      #|  product_name TEXT NOT NULL,
      #|  unit TEXT NOT NULL DEFAULT '件',
      #|  step_seq INTEGER NOT NULL,
      #|  step_code TEXT NOT NULL,
      #|  step_name TEXT NOT NULL,
      #|  station_code TEXT NOT NULL,
      #|  station_name TEXT NOT NULL,
      #|  team_dept_id INTEGER NOT NULL DEFAULT 0,
      #|  team_name TEXT NOT NULL DEFAULT '',
      #|  is_terminal INTEGER NOT NULL DEFAULT 0,
      #|  require_qa INTEGER NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL DEFAULT 'waiting',
      #|  received_qty INTEGER NOT NULL DEFAULT 0,
      #|  rework_in_qty INTEGER NOT NULL DEFAULT 0,
      #|  material_issued_qty INTEGER NOT NULL DEFAULT 0,
      #|  wip_qty INTEGER NOT NULL DEFAULT 0,
      #|  good_retained_qty INTEGER NOT NULL DEFAULT 0,
      #|  good_transferred_qty INTEGER NOT NULL DEFAULT 0,
      #|  hold_qty INTEGER NOT NULL DEFAULT 0,
      #|  scrap_qty INTEGER NOT NULL DEFAULT 0,
      #|  rework_out_qty INTEGER NOT NULL DEFAULT 0,
      #|  first_pass_inspected INTEGER NOT NULL DEFAULT 0,
      #|  first_pass_good INTEGER NOT NULL DEFAULT 0,
      #|  claimed_by INTEGER NOT NULL DEFAULT 0,
      #|  claimed_by_name TEXT NOT NULL DEFAULT '',
      #|  assigned_operator_ids TEXT NOT NULL DEFAULT '[]',
      #|  pause_reason TEXT NOT NULL DEFAULT '',
      #|  started_at TEXT NOT NULL DEFAULT '',
      #|  last_report_at TEXT NOT NULL DEFAULT '',
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(lot_id, step_seq)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_ops_wo_step ON operations(wo_id, step_seq);
      #|CREATE INDEX IF NOT EXISTS idx_ops_station ON operations(station_code, status);
      #|
      #|CREATE TABLE IF NOT EXISTS reports (
      #|  id TEXT PRIMARY KEY,
      #|  report_no TEXT NOT NULL UNIQUE,
      #|  op_id TEXT NOT NULL REFERENCES operations(id) ON DELETE CASCADE,
      #|  lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
      #|  lot_no TEXT NOT NULL,
      #|  wo_id TEXT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      #|  wo_no TEXT NOT NULL,
      #|  step_seq INTEGER NOT NULL,
      #|  step_name TEXT NOT NULL,
      #|  station_code TEXT NOT NULL,
      #|  operator_id INTEGER NOT NULL,
      #|  operator_name TEXT NOT NULL,
      #|  shift_id TEXT NOT NULL DEFAULT '',
      #|  shift_date TEXT NOT NULL DEFAULT '',
      #|  is_rework INTEGER NOT NULL DEFAULT 0,
      #|  good_qty INTEGER NOT NULL DEFAULT 0,
      #|  hold_qty INTEGER NOT NULL DEFAULT 0,
      #|  scrap_qty INTEGER NOT NULL DEFAULT 0,
      #|  material_qty INTEGER NOT NULL DEFAULT 0,
      #|  defect_code TEXT NOT NULL DEFAULT '',
      #|  defect_reason TEXT NOT NULL DEFAULT '',
      #|  photo_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  device_event_id TEXT NOT NULL DEFAULT '',
      #|  op_version_snapshot INTEGER NOT NULL DEFAULT 1,
      #|  source TEXT NOT NULL DEFAULT 'online',
      #|  is_reversed INTEGER NOT NULL DEFAULT 0,
      #|  reversed_by_id TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_reports_op ON reports(op_id, created_at);
      #|CREATE INDEX IF NOT EXISTS idx_reports_shift ON reports(shift_date, created_at);
      #|
      #|CREATE TABLE IF NOT EXISTS transfers (
      #|  id TEXT PRIMARY KEY,
      #|  transfer_no TEXT NOT NULL UNIQUE,
      #|  lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
      #|  lot_no TEXT NOT NULL,
      #|  wo_id TEXT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      #|  wo_no TEXT NOT NULL,
      #|  from_op_id TEXT NOT NULL REFERENCES operations(id) ON DELETE CASCADE,
      #|  to_op_id TEXT NOT NULL REFERENCES operations(id) ON DELETE CASCADE,
      #|  from_step_seq INTEGER NOT NULL,
      #|  to_step_seq INTEGER NOT NULL,
      #|  from_step_name TEXT NOT NULL,
      #|  to_step_name TEXT NOT NULL,
      #|  qty INTEGER NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'in_transit',
      #|  scan_token TEXT NOT NULL UNIQUE,
      #|  handed_by INTEGER NOT NULL DEFAULT 0,
      #|  handed_by_name TEXT NOT NULL DEFAULT '',
      #|  received_by INTEGER NOT NULL DEFAULT 0,
      #|  received_by_name TEXT NOT NULL DEFAULT '',
      #|  handed_at TEXT NOT NULL,
      #|  received_at TEXT NOT NULL DEFAULT '',
      #|  device_event_id TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_transfers_lot ON transfers(lot_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS quality_dispositions (
      #|  id TEXT PRIMARY KEY,
      #|  disp_no TEXT NOT NULL UNIQUE,
      #|  op_id TEXT NOT NULL REFERENCES operations(id) ON DELETE CASCADE,
      #|  lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
      #|  lot_no TEXT NOT NULL,
      #|  wo_id TEXT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      #|  wo_no TEXT NOT NULL,
      #|  step_seq INTEGER NOT NULL,
      #|  step_name TEXT NOT NULL,
      #|  qty INTEGER NOT NULL,
      #|  decision TEXT NOT NULL,
      #|  target_step_seq INTEGER NOT NULL DEFAULT 0,
      #|  rework_lot_id TEXT NOT NULL DEFAULT '',
      #|  rework_lot_no TEXT NOT NULL DEFAULT '',
      #|  defect_code TEXT NOT NULL DEFAULT '',
      #|  defect_reason TEXT NOT NULL DEFAULT '',
      #|  photo_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  inspector_id INTEGER NOT NULL DEFAULT 0,
      #|  inspector_name TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS reversals (
      #|  id TEXT PRIMARY KEY,
      #|  reversal_no TEXT NOT NULL UNIQUE,
      #|  original_report_id TEXT NOT NULL REFERENCES reports(id),
      #|  original_report_no TEXT NOT NULL,
      #|  op_id TEXT NOT NULL REFERENCES operations(id),
      #|  lot_id TEXT NOT NULL REFERENCES lots(id),
      #|  lot_no TEXT NOT NULL,
      #|  wo_id TEXT NOT NULL REFERENCES work_orders(id),
      #|  wo_no TEXT NOT NULL,
      #|  reversed_good_qty INTEGER NOT NULL DEFAULT 0,
      #|  reversed_hold_qty INTEGER NOT NULL DEFAULT 0,
      #|  reversed_scrap_qty INTEGER NOT NULL DEFAULT 0,
      #|  reason TEXT NOT NULL,
      #|  requested_by INTEGER NOT NULL DEFAULT 0,
      #|  requested_by_name TEXT NOT NULL DEFAULT '',
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  approved_by_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'applied',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS downtime_events (
      #|  id TEXT PRIMARY KEY,
      #|  op_id TEXT NOT NULL REFERENCES operations(id) ON DELETE CASCADE,
      #|  lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
      #|  lot_no TEXT NOT NULL,
      #|  wo_id TEXT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      #|  wo_no TEXT NOT NULL,
      #|  station_code TEXT NOT NULL,
      #|  step_name TEXT NOT NULL,
      #|  category TEXT NOT NULL DEFAULT 'other',
      #|  reason TEXT NOT NULL,
      #|  started_at TEXT NOT NULL,
      #|  resumed_at TEXT NOT NULL DEFAULT '',
      #|  duration_minutes INTEGER NOT NULL DEFAULT 0,
      #|  reported_by INTEGER NOT NULL DEFAULT 0,
      #|  reported_by_name TEXT NOT NULL DEFAULT ''
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS screen_grants (
      #|  id TEXT PRIMARY KEY,
      #|  token_hash TEXT NOT NULL UNIQUE,
      #|  token_prefix TEXT NOT NULL,
      #|  site_name TEXT NOT NULL,
      #|  team_dept_id INTEGER NOT NULL DEFAULT 0,
      #|  team_name TEXT NOT NULL DEFAULT '',
      #|  station_code TEXT NOT NULL DEFAULT '',
      #|  expires_at TEXT NOT NULL DEFAULT '',
      #|  revoked_at TEXT NOT NULL DEFAULT '',
      #|  passcode_hash TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS offline_conflicts (
      #|  id TEXT PRIMARY KEY,
      #|  operator_id INTEGER NOT NULL,
      #|  operator_name TEXT NOT NULL DEFAULT '',
      #|  device_event_id TEXT NOT NULL,
      #|  op_id TEXT NOT NULL,
      #|  lot_id TEXT NOT NULL DEFAULT '',
      #|  lot_no TEXT NOT NULL DEFAULT '',
      #|  payload_json TEXT NOT NULL,
      #|  conflict_reason TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'isolated',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS uploads (
      #|  id TEXT PRIMARY KEY,
      #|  ref_type TEXT NOT NULL DEFAULT 'defect',
      #|  ref_id TEXT NOT NULL DEFAULT '',
      #|  filename TEXT NOT NULL,
      #|  ext TEXT NOT NULL,
      #|  mime TEXT NOT NULL,
      #|  size_bytes INTEGER NOT NULL,
      #|  sha256 TEXT NOT NULL,
      #|  storage_path TEXT NOT NULL,
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS idempotency_keys (
      #|  idem_key TEXT PRIMARY KEY,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  endpoint TEXT NOT NULL,
      #|  payload_hash TEXT NOT NULL,
      #|  status_code INTEGER NOT NULL DEFAULT 200,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS role_bindings (
      #|  user_id INTEGER NOT NULL,
      #|  role TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  PRIMARY KEY (user_id, role)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_events (
      #|  id TEXT PRIMARY KEY,
      #|  actor_id INTEGER NOT NULL,
      #|  actor_name TEXT NOT NULL,
      #|  action TEXT NOT NULL,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  before_state TEXT NOT NULL DEFAULT '',
      #|  after_state TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  source TEXT NOT NULL DEFAULT 'ui',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_events(created_at);
      #|
      #|CREATE TABLE IF NOT EXISTS outbox (
      #|  id TEXT PRIMARY KEY,
      #|  event_type TEXT NOT NULL,
      #|  target_user_id INTEGER NOT NULL DEFAULT 0,
      #|  payload_json TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'pending',
      #|  retries INTEGER NOT NULL DEFAULT 0,
      #|  last_error TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  sent_at TEXT NOT NULL DEFAULT ''
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS bot_config (
      #|  id INTEGER PRIMARY KEY CHECK (id = 1),
      #|  bot_id INTEGER NOT NULL DEFAULT 0,
      #|  bot_name TEXT NOT NULL DEFAULT '',
      #|  bot_token TEXT NOT NULL DEFAULT ''
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS known_admins (
      #|  user_id INTEGER PRIMARY KEY,
      #|  seen_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS import_runs (
      #|  id TEXT PRIMARY KEY,
      #|  actor_id INTEGER NOT NULL,
      #|  actor_name TEXT NOT NULL,
      #|  total_rows INTEGER NOT NULL DEFAULT 0,
      #|  created_rows INTEGER NOT NULL DEFAULT 0,
      #|  skipped_rows INTEGER NOT NULL DEFAULT 0,
      #|  failed_rows INTEGER NOT NULL DEFAULT 0,
      #|  error_summary TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
    ),
  )
}

///|
fn Store::count_table(self : Store, table : String) -> Int32 {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(1) FROM \{table}") catch {
    _ => return 0
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
pub fn Store::log_audit(
  self : Store,
  actor : AuthUser,
  action : String,
  entity_type : String,
  entity_id : String,
  before_state : String,
  after_state : String,
  reason : String,
  source~ : String = "ui",
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events (id, actor_id, actor_name, action, entity_type, entity_id, before_state, after_state, reason, source, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, next_id("aud"))
  bind_int(stmt, 2, actor.userid)
  bind_str(stmt, 3, actor.nickname)
  bind_str(stmt, 4, action)
  bind_str(stmt, 5, entity_type)
  bind_str(stmt, 6, entity_id)
  bind_str(stmt, 7, before_state)
  bind_str(stmt, 8, after_state)
  bind_str(stmt, 9, reason)
  bind_str(stmt, 10, source)
  bind_str(stmt, 11, @plugin_kit.now_iso())
  step_and_finalize(stmt) catch { _ => () }
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT bot_id, bot_name, bot_token FROM bot_config WHERE id = 1",
  ) catch {
    _ => return { id: 0, name: DEFAULT_BOT_NAME, token: "" }
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    { id: col_int(stmt, 0), name: col_str(stmt, 1), token: col_str(stmt, 2) }
  } else {
    { id: 0, name: DEFAULT_BOT_NAME, token: "" }
  }
}

///|
pub fn Store::save_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO bot_config (id, bot_id, bot_name, bot_token) VALUES (1, ?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET bot_id=excluded.bot_id, bot_name=excluded.bot_name, bot_token=excluded.bot_token",
  )
  bind_int(stmt, 1, cfg.id)
  bind_str(stmt, 2, cfg.name)
  bind_str(stmt, 3, cfg.token)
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
    "INSERT INTO known_admins (user_id, seen_at) VALUES (?1, ?2) ON CONFLICT(user_id) DO UPDATE SET seen_at=excluded.seen_at",
  )
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  let out : Array[Int32] = []
  let stmt = prepare_stmt(self.conn, "SELECT user_id FROM known_admins") catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    out.push(col_int(stmt, 0))
  }
  out
}

///|
pub fn Store::get_user_roles(self : Store, userid : Int32) -> Array[String] {
  let out : Array[String] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT role FROM role_bindings WHERE user_id = ?1",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_int(stmt, 1, userid)
  while (stmt.step() catch { _ => false }) {
    out.push(col_str(stmt, 0))
  }
  out
}

///|
pub fn Store::pending_badge_count_for_user(
  self : Store,
  _userid : Int32,
  is_privileged : Bool,
) -> Int32 {
  let sql = if is_privileged {
    "SELECT (SELECT COUNT(1) FROM operations WHERE hold_qty > 0) + (SELECT COUNT(1) FROM operations WHERE status = 'paused') + (SELECT COUNT(1) FROM transfers WHERE status = 'in_transit')"
  } else {
    "SELECT (SELECT COUNT(1) FROM operations WHERE wip_qty > 0 AND status IN ('waiting','claimed','in_progress')) + (SELECT COUNT(1) FROM transfers WHERE status = 'in_transit')"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return 0 }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
/// Populate realistic demonstration seed data on first startup when empty.
/// Includes the PRD 100-piece benchmark order (90 first-pass, 8 hold -> rework 7 good / 1 scrap -> 97 net good, 90% FPY).
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("routes") > 0 {
    return
  }
  let now = @plugin_kit.now_iso()
  let today = today_date_str()
  let demo_grant_hash = @plugin_kit.sha256_hex(@utf8.encode("demo-shopfloor-board-2026"))

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    // 1. Shifts
    exec_sql(
      self.conn,
      (
        #|INSERT INTO shifts (id, shift_code, shift_name, start_time, end_time, crosses_midnight, timezone, team_dept_id, team_name, active) VALUES
        #|  ('sh_day', 'SH-DAY', '白班', '08:00', '16:00', 0, 'Asia/Shanghai', 101, '机加一班', 1),
        #|  ('sh_mid', 'SH-MID', '中班', '16:00', '00:00', 0, 'Asia/Shanghai', 102, '机加二班', 1),
        #|  ('sh_night', 'SH-NIGHT', '夜班', '00:00', '08:00', 1, 'Asia/Shanghai', 103, '精磨与终检班', 1);
      ),
    )

    // 2. Routes & Steps
    let r_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO routes (id, route_code, product_code, product_name, version, unit, qty_precision, status, is_frozen, description, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,0,'active',?7,?8,?9,?10)",
    )
    let routes_seed : Array[(String, String, String, String, Int32, String, Bool, String)] = [
      ("rt_cnc_a1", "RT-CNC-A1", "CNC-A100", "精密铝壳体 CNC-A100", 1, "件", true, "三道串行标准工艺：粗铣 -> 阳极氧化 -> 终检包装（已投产冻结）"),
      ("rt_vlv_h2", "RT-VLV-H2", "VLV-H200", "高压液压阀体 VLV-H200", 1, "套", true, "四道串行精密阀体工艺：车削 -> 深孔珩磨 -> 气密耐压 -> 激光打标（已投产冻结）"),
      ("rt_shf_s3", "RT-SHF-S3", "SHF-S300", "伺服主轴 SHF-S300", 1, "支", false, "两道串行精磨工艺：外圆精磨 -> 动平衡终检"),
    ]
    for r in routes_seed {
      let s = prepare_stmt(
        self.conn,
        "INSERT INTO routes (id, route_code, product_code, product_name, version, unit, qty_precision, status, is_frozen, description, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,0,'active',?7,?8,?9,?10)",
      )
      bind_str(s, 1, r.0)
      bind_str(s, 2, r.1)
      bind_str(s, 3, r.2)
      bind_str(s, 4, r.3)
      bind_int(s, 5, r.4)
      bind_str(s, 6, r.5)
      bind_bool(s, 7, r.6)
      bind_str(s, 8, r.7)
      bind_str(s, 9, now)
      bind_str(s, 10, now)
      step_and_finalize(s)
    }
    r_stmt.finalize() catch { _ => () }

    exec_sql(
      self.conn,
      (
        #|INSERT INTO route_steps (id, route_id, step_seq, step_code, step_name, station_code, station_name, team_dept_id, team_name, std_minutes_per_unit, require_qa, allow_skip, authorized_operator_ids) VALUES
        #|  ('rs_cnc_10', 'rt_cnc_a1', 10, 'OP10', 'CNC 粗铣加工', 'ST-CNC-01', '五轴加工中心 #1', 101, '机加一班', 12, 0, 0, '[]'),
        #|  ('rs_cnc_20', 'rt_cnc_a1', 20, 'OP20', '阳极氧化处理', 'ST-ANO-01', '氧化线 A', 102, '表处理班', 8, 1, 0, '[]'),
        #|  ('rs_cnc_30', 'rt_cnc_a1', 30, 'OP30', '三坐标终检包装', 'ST-QA-01', '终检台 #1', 103, '终检班', 5, 1, 0, '[]'),
        #|  ('rs_vlv_10', 'rt_vlv_h2', 10, 'OP10', '数控车削成型', 'ST-LAT-02', '数控车床 #2', 102, '机加二班', 15, 0, 0, '[]'),
        #|  ('rs_vlv_20', 'rt_vlv_h2', 20, 'OP20', '深孔精珩磨', 'ST-HON-01', '立式珩磨机 #1', 103, '精磨班', 20, 1, 0, '[]'),
        #|  ('rs_vlv_30', 'rt_vlv_h2', 30, 'OP30', '气密耐压测试', 'ST-TST-01', '液压试压台 #1', 103, '测压班', 10, 1, 0, '[]'),
        #|  ('rs_vlv_40', 'rt_vlv_h2', 40, 'OP40', '激光打标入箱', 'ST-PKG-01', '包装线 #1', 103, '终检班', 4, 1, 0, '[]'),
        #|  ('rs_shf_10', 'rt_shf_s3', 10, 'OP10', '外圆无心精磨', 'ST-GRD-01', '精磨机 #1', 103, '精磨班', 18, 0, 0, '[]'),
        #|  ('rs_shf_20', 'rt_shf_s3', 20, 'OP20', '动平衡终检', 'ST-BAL-01', '动平衡仪 #1', 103, '终检班', 7, 1, 0, '[]');
      ),
    )

    // 3. Work Orders
    // WO-2026-0100: 100-piece benchmark (90 first-pass, 8 hold -> rework 7 good & 1 scrap, 2 initial scrap -> 97 net good, 90.0% FPY)
    let wo_sql = "INSERT INTO work_orders (id, wo_no, product_code, product_name, route_id, route_code, route_version, unit, planned_qty, released_qty, status, priority, team_dept_id, team_name, shift_id, shift_name, shift_date, due_date, customer_ref, pause_reason, version, notes, created_by, created_by_name, created_at, updated_at, closed_at) VALUES (?1,?2,?3,?4,?5,?6,1,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,1,?20,1,'生产计划员',?21,?22,?23)"
    let wo_seed : Array[(String, String, String, String, String, String, String, Int32, Int32, String, String, Int32, String, String, String, String, String, String, String, String)] = [
      ("wo_seed_100", "WO-2026-0100", "CNC-A100", "精密铝壳体 CNC-A100", "rt_cnc_a1", "RT-CNC-A1", "件", 100, 100, "completed", "normal", 101, "机加一班", "sh_day", "白班", today, "2026-12-30", "华东智造-A2026", "", "首过90/待判8/报废2，8件返工合格7报废1，末站净完工97件、首过率90.0%"),
      ("wo_seed_101", "WO-2026-0101", "VLV-H200", "高压液压阀体 VLV-H200", "rt_vlv_h2", "RT-VLV-H2", "套", 60, 60, "in_progress", "high", 102, "机加二班", "sh_day", "白班", today, "2026-12-31", "中联动力-H88", "", "四道工序并行分批流转，含5件待质检处置与5件在途待接收"),
      ("wo_seed_102", "WO-2026-0102", "CNC-A100", "精密铝壳体 CNC-A100", "rt_cnc_a1", "RT-CNC-A1", "件", 80, 80, "paused", "urgent", 101, "机加一班", "sh_mid", "中班", today, "2026-12-30", "远景装备-B19", "缺料：6061-T6 铝锭待补料", "已拆分为50件主批+30件子批，主批OP10因缺料暂停"),
      ("wo_seed_103", "WO-2026-0103", "SHF-S300", "伺服主轴 SHF-S300", "rt_shf_s3", "RT-SHF-S3", "支", 40, 0, "planned", "normal", 103, "精磨班", "sh_day", "白班", today, "2027-01-03", "星光自动化-S07", "", "待下达排产单，可直接下达生成流转批次或删除"),
    ]
    for w in wo_seed {
      let s = prepare_stmt(self.conn, wo_sql)
      bind_str(s, 1, w.0)
      bind_str(s, 2, w.1)
      bind_str(s, 3, w.2)
      bind_str(s, 4, w.3)
      bind_str(s, 5, w.4)
      bind_str(s, 6, w.5)
      bind_str(s, 7, w.6)
      bind_int(s, 8, w.7)
      bind_int(s, 9, w.8)
      bind_str(s, 10, w.9)
      bind_str(s, 11, w.10)
      bind_int(s, 12, w.11)
      bind_str(s, 13, w.12)
      bind_str(s, 14, w.13)
      bind_str(s, 15, w.14)
      bind_str(s, 16, w.15)
      bind_str(s, 17, w.16)
      bind_str(s, 18, w.17)
      bind_str(s, 19, w.18)
      bind_str(s, 20, w.19)
      bind_str(s, 21, now)
      bind_str(s, 22, now)
      bind_str(s, 23, "")
      step_and_finalize(s)
    }

    // 4. Lots
    let lot_sql = "INSERT INTO lots (id, lot_no, wo_id, wo_no, parent_lot_id, lot_type, lot_qty, current_step_seq, status, shift_date, team_dept_id, team_name, qr_code, version, notes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,1,?14,?15,?16)"
    let lots_seed : Array[(String, String, String, String, String, String, Int32, Int32, String, Int32, String, String, String)] = [
      ("lot_100_main", "LOT-2026-0100-A", "wo_seed_100", "WO-2026-0100", "", "main", 100, 30, "completed", 101, "机加一班", "SF:LOT:LOT-2026-0100-A", "主批次100件，首过90件直通至末站"),
      ("lot_100_rw1", "LOT-2026-0100-RW1", "wo_seed_100", "WO-2026-0100", "lot_100_main", "rework", 8, 30, "completed", 101, "机加一班", "SF:LOT:LOT-2026-0100-RW1", "返工子批8件（来自OP10待判），返工后合格7件直通末站、报废1件"),
      ("lot_101_main", "LOT-2026-0101-A", "wo_seed_101", "WO-2026-0101", "", "main", 60, 20, "in_progress", 102, "机加二班", "SF:LOT:LOT-2026-0101-A", "主批次60套，多工序并行流转中"),
      ("lot_102_a", "LOT-2026-0102-A", "wo_seed_102", "WO-2026-0102", "", "main", 50, 10, "paused", 101, "机加一班", "SF:LOT:LOT-2026-0102-A", "拆批后主批50件，当前缺料暂停"),
      ("lot_102_b", "LOT-2026-0102-B", "wo_seed_102", "WO-2026-0102", "lot_102_a", "split", 30, 10, "in_progress", 101, "机加一班", "SF:LOT:LOT-2026-0102-B", "拆分急件子批30件，优先加工"),
    ]
    for l in lots_seed {
      let s = prepare_stmt(self.conn, lot_sql)
      bind_str(s, 1, l.0)
      bind_str(s, 2, l.1)
      bind_str(s, 3, l.2)
      bind_str(s, 4, l.3)
      bind_str(s, 5, l.4)
      bind_str(s, 6, l.5)
      bind_int(s, 7, l.6)
      bind_int(s, 8, l.7)
      bind_str(s, 9, l.8)
      bind_str(s, 10, today)
      bind_int(s, 11, l.9)
      bind_str(s, 12, l.10)
      bind_str(s, 13, l.11)
      bind_str(s, 14, l.12)
      bind_str(s, 15, now)
      bind_str(s, 16, now)
      step_and_finalize(s)
    }

    // 5. Lot Links (rework lineage + split lineage)
    let link_sql = "INSERT INTO lot_links (id, parent_lot_id, parent_lot_no, child_lot_id, child_lot_no, link_type, source_op_id, target_step_seq, qty, reason, created_by, created_by_name, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,1,?11,?12)"
    let l1 = prepare_stmt(self.conn, link_sql)
    bind_str(l1, 1, "lnk_100_rw1")
    bind_str(l1, 2, "lot_100_main")
    bind_str(l1, 3, "LOT-2026-0100-A")
    bind_str(l1, 4, "lot_100_rw1")
    bind_str(l1, 5, "LOT-2026-0100-RW1")
    bind_str(l1, 6, "rework")
    bind_str(l1, 7, "op_100_m_10")
    bind_int(l1, 8, 10)
    bind_int(l1, 9, 8)
    bind_str(l1, 10, "质检判返工：倒角毛刺返修回OP10")
    bind_str(l1, 11, "质检工程师")
    bind_str(l1, 12, now)
    step_and_finalize(l1)

    let l2 = prepare_stmt(self.conn, link_sql)
    bind_str(l2, 1, "lnk_102_split")
    bind_str(l2, 2, "lot_102_a")
    bind_str(l2, 3, "LOT-2026-0102-A")
    bind_str(l2, 4, "lot_102_b")
    bind_str(l2, 5, "LOT-2026-0102-B")
    bind_str(l2, 6, "split")
    bind_str(l2, 7, "op_102_a_10")
    bind_int(l2, 8, 10)
    bind_int(l2, 9, 30)
    bind_str(l2, 10, "急单拆分30件优先投产")
    bind_str(l2, 11, "生产计划员")
    bind_str(l2, 12, now)
    step_and_finalize(l2)

    // 6. Operations (every single operation strictly satisfies conservation!)
    // Format: id, lot_id, lot_no, lot_type, wo_id, wo_no, pcode, pname, unit, seq, scode, sname, stcode, stname, dept, team, term, req_qa, status, recv, rwin, mat, wip, gret, gtrf, hold, scrap, rwout, fpi, fpg, cby, cname, pause
    let op_sql = "INSERT INTO operations (id, lot_id, lot_no, lot_type, wo_id, wo_no, product_code, product_name, unit, step_seq, step_code, step_name, station_code, station_name, team_dept_id, team_name, is_terminal, require_qa, status, received_qty, rework_in_qty, material_issued_qty, wip_qty, good_retained_qty, good_transferred_qty, hold_qty, scrap_qty, rework_out_qty, first_pass_inspected, first_pass_good, claimed_by, claimed_by_name, assigned_operator_ids, pause_reason, started_at, last_report_at, version, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,?28,?29,?30,?31,?32,'[]',?33,?34,?35,1,?36)"
    fn ins_op(
      conn : @sqlite3.Connection,
      sql : String,
      id : String,
      lot_id : String,
      lot_no : String,
      lot_type : String,
      wo_id : String,
      wo_no : String,
      pcode : String,
      pname : String,
      unit : String,
      seq : Int32,
      scode : String,
      sname : String,
      stcode : String,
      stname : String,
      dept : Int32,
      team : String,
      term : Bool,
      rqa : Bool,
      status : String,
      recv : Int32,
      rwin : Int32,
      mat : Int32,
      wip : Int32,
      gret : Int32,
      gtrf : Int32,
      hold : Int32,
      scrap : Int32,
      rwout : Int32,
      fpi : Int32,
      fpg : Int32,
      cby : Int32,
      cname : String,
      pause : String,
      ts : String,
    ) -> Unit raise @plugin_kit.ApiFail {
      let s = prepare_stmt(conn, sql)
      bind_str(s, 1, id)
      bind_str(s, 2, lot_id)
      bind_str(s, 3, lot_no)
      bind_str(s, 4, lot_type)
      bind_str(s, 5, wo_id)
      bind_str(s, 6, wo_no)
      bind_str(s, 7, pcode)
      bind_str(s, 8, pname)
      bind_str(s, 9, unit)
      bind_int(s, 10, seq)
      bind_str(s, 11, scode)
      bind_str(s, 12, sname)
      bind_str(s, 13, stcode)
      bind_str(s, 14, stname)
      bind_int(s, 15, dept)
      bind_str(s, 16, team)
      bind_bool(s, 17, term)
      bind_bool(s, 18, rqa)
      bind_str(s, 19, status)
      bind_int(s, 20, recv)
      bind_int(s, 21, rwin)
      bind_int(s, 22, mat)
      bind_int(s, 23, wip)
      bind_int(s, 24, gret)
      bind_int(s, 25, gtrf)
      bind_int(s, 26, hold)
      bind_int(s, 27, scrap)
      bind_int(s, 28, rwout)
      bind_int(s, 29, fpi)
      bind_int(s, 30, fpg)
      bind_int(s, 31, cby)
      bind_str(s, 32, cname)
      bind_str(s, 33, pause)
      bind_str(s, 34, ts)
      bind_str(s, 35, ts)
      bind_str(s, 36, ts)
      step_and_finalize(s)
    }

    // WO-2026-0100 Main Lot (100 -> 90/8/2, 8 rework out, 90 straight through to terminal)
    ins_op(self.conn, op_sql, "op_100_m_10", "lot_100_main", "LOT-2026-0100-A", "main", "wo_seed_100", "WO-2026-0100", "CNC-A100", "精密铝壳体 CNC-A100", "件", 10, "OP10", "CNC 粗铣加工", "ST-CNC-01", "五轴加工中心 #1", 101, "机加一班", false, false, "cleared", 100, 0, 100, 0, 0, 90, 0, 2, 8, 100, 90, 21, "陈工", "", now)
    ins_op(self.conn, op_sql, "op_100_m_20", "lot_100_main", "LOT-2026-0100-A", "main", "wo_seed_100", "WO-2026-0100", "CNC-A100", "精密铝壳体 CNC-A100", "件", 20, "OP20", "阳极氧化处理", "ST-ANO-01", "氧化线 A", 102, "表处理班", false, true, "cleared", 90, 0, 90, 0, 0, 90, 0, 0, 0, 90, 90, 22, "林师傅", "", now)
    ins_op(self.conn, op_sql, "op_100_m_30", "lot_100_main", "LOT-2026-0100-A", "main", "wo_seed_100", "WO-2026-0100", "CNC-A100", "精密铝壳体 CNC-A100", "件", 30, "OP30", "三坐标终检包装", "ST-QA-01", "终检台 #1", 103, "终检班", true, true, "cleared", 90, 0, 90, 0, 90, 0, 0, 0, 0, 90, 90, 23, "周检", "", now)

    // WO-2026-0100 Rework Sub-lot (8 -> 7 good, 1 scrap; is_rework so FPI/FPG = 0!)
    ins_op(self.conn, op_sql, "op_100_rw_10", "lot_100_rw1", "LOT-2026-0100-RW1", "rework", "wo_seed_100", "WO-2026-0100", "CNC-A100", "精密铝壳体 CNC-A100", "件", 10, "OP10", "CNC 粗铣加工", "ST-CNC-01", "五轴加工中心 #1", 101, "机加一班", false, false, "cleared", 0, 8, 8, 0, 0, 7, 0, 1, 0, 0, 0, 21, "陈工", "", now)
    ins_op(self.conn, op_sql, "op_100_rw_20", "lot_100_rw1", "LOT-2026-0100-RW1", "rework", "wo_seed_100", "WO-2026-0100", "CNC-A100", "精密铝壳体 CNC-A100", "件", 20, "OP20", "阳极氧化处理", "ST-ANO-01", "氧化线 A", 102, "表处理班", false, true, "cleared", 7, 0, 7, 0, 0, 7, 0, 0, 0, 0, 0, 22, "林师傅", "", now)
    ins_op(self.conn, op_sql, "op_100_rw_30", "lot_100_rw1", "LOT-2026-0100-RW1", "rework", "wo_seed_100", "WO-2026-0100", "CNC-A100", "精密铝壳体 CNC-A100", "件", 30, "OP30", "三坐标终检包装", "ST-QA-01", "终检台 #1", 103, "终检班", true, true, "cleared", 7, 0, 7, 0, 7, 0, 0, 0, 0, 0, 0, 23, "周检", "", now)

    // WO-2026-0101 Active Multi-Step Lot (60 sets)
    ins_op(self.conn, op_sql, "op_101_10", "lot_101_main", "LOT-2026-0101-A", "main", "wo_seed_101", "WO-2026-0101", "VLV-H200", "高压液压阀体 VLV-H200", "套", 10, "OP10", "数控车削成型", "ST-LAT-02", "数控车床 #2", 102, "机加二班", false, false, "partial_handoff", 60, 0, 60, 5, 10, 45, 0, 0, 0, 55, 55, 24, "赵师傅", "", now)
    ins_op(self.conn, op_sql, "op_101_20", "lot_101_main", "LOT-2026-0101-A", "main", "wo_seed_101", "WO-2026-0101", "VLV-H200", "高压液压阀体 VLV-H200", "套", 20, "OP20", "深孔精珩磨", "ST-HON-01", "立式珩磨机 #1", 103, "精磨班", false, true, "partial_handoff", 45, 0, 45, 8, 0, 30, 5, 2, 0, 37, 30, 25, "吴工", "", now)
    ins_op(self.conn, op_sql, "op_101_30", "lot_101_main", "LOT-2026-0101-A", "main", "wo_seed_101", "WO-2026-0101", "VLV-H200", "高压液压阀体 VLV-H200", "套", 30, "OP30", "气密耐压测试", "ST-TST-01", "液压试压台 #1", 103, "测压班", false, true, "in_progress", 25, 0, 25, 15, 10, 0, 0, 0, 0, 10, 10, 26, "孙工", "", now)
    ins_op(self.conn, op_sql, "op_101_40", "lot_101_main", "LOT-2026-0101-A", "main", "wo_seed_101", "WO-2026-0101", "VLV-H200", "高压液压阀体 VLV-H200", "套", 40, "OP40", "激光打标入箱", "ST-PKG-01", "包装线 #1", 103, "终检班", true, true, "waiting", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", "", now)

    // WO-2026-0102 Split Lots (50 paused + 30 active)
    ins_op(self.conn, op_sql, "op_102_a_10", "lot_102_a", "LOT-2026-0102-A", "main", "wo_seed_102", "WO-2026-0102", "CNC-A100", "精密铝壳体 CNC-A100", "件", 10, "OP10", "CNC 粗铣加工", "ST-CNC-01", "五轴加工中心 #1", 101, "机加一班", false, false, "paused", 50, 0, 20, 50, 0, 0, 0, 0, 0, 0, 0, 21, "陈工", "缺料：6061-T6 铝锭待补料", now)
    ins_op(self.conn, op_sql, "op_102_a_20", "lot_102_a", "LOT-2026-0102-A", "main", "wo_seed_102", "WO-2026-0102", "CNC-A100", "精密铝壳体 CNC-A100", "件", 20, "OP20", "阳极氧化处理", "ST-ANO-01", "氧化线 A", 102, "表处理班", false, true, "waiting", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", "", now)
    ins_op(self.conn, op_sql, "op_102_a_30", "lot_102_a", "LOT-2026-0102-A", "main", "wo_seed_102", "WO-2026-0102", "CNC-A100", "精密铝壳体 CNC-A100", "件", 30, "OP30", "三坐标终检包装", "ST-QA-01", "终检台 #1", 103, "终检班", true, true, "waiting", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", "", now)

    ins_op(self.conn, op_sql, "op_102_b_10", "lot_102_b", "LOT-2026-0102-B", "split", "wo_seed_102", "WO-2026-0102", "CNC-A100", "精密铝壳体 CNC-A100", "件", 10, "OP10", "CNC 粗铣加工", "ST-CNC-01", "五轴加工中心 #1", 101, "机加一班", false, false, "in_progress", 30, 0, 30, 18, 12, 0, 0, 0, 0, 12, 12, 21, "陈工", "", now)
    ins_op(self.conn, op_sql, "op_102_b_20", "lot_102_b", "LOT-2026-0102-B", "split", "wo_seed_102", "WO-2026-0102", "CNC-A100", "精密铝壳体 CNC-A100", "件", 20, "OP20", "阳极氧化处理", "ST-ANO-01", "氧化线 A", 102, "表处理班", false, true, "waiting", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", "", now)
    ins_op(self.conn, op_sql, "op_102_b_30", "lot_102_b", "LOT-2026-0102-B", "split", "wo_seed_102", "WO-2026-0102", "CNC-A100", "精密铝壳体 CNC-A100", "件", 30, "OP30", "三坐标终检包装", "ST-QA-01", "终检台 #1", 103, "终检班", true, true, "waiting", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", "", now)

    // 7. Seed Reports
    let rep_sql = "INSERT INTO reports (id, report_no, op_id, lot_id, lot_no, wo_id, wo_no, step_seq, step_name, station_code, operator_id, operator_name, shift_id, shift_date, is_rework, good_qty, hold_qty, scrap_qty, material_qty, defect_code, defect_reason, photo_ids_json, notes, device_event_id, op_version_snapshot, source, is_reversed, reversed_by_id, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'sh_day',?13,?14,?15,?16,?17,?18,?19,?20,'[]',?21,?22,1,'online',0,'',?23)"
    let r1 = prepare_stmt(self.conn, rep_sql)
    bind_str(r1, 1, "rep_100_1")
    bind_str(r1, 2, "RPT-2026-0100-01")
    bind_str(r1, 3, "op_100_m_10")
    bind_str(r1, 4, "lot_100_main")
    bind_str(r1, 5, "LOT-2026-0100-A")
    bind_str(r1, 6, "wo_seed_100")
    bind_str(r1, 7, "WO-2026-0100")
    bind_int(r1, 8, 10)
    bind_str(r1, 9, "CNC 粗铣加工")
    bind_str(r1, 10, "ST-CNC-01")
    bind_int(r1, 11, 21)
    bind_str(r1, 12, "陈工")
    bind_str(r1, 13, today)
    bind_bool(r1, 14, false)
    bind_int(r1, 15, 90)
    bind_int(r1, 16, 8)
    bind_int(r1, 17, 2)
    bind_int(r1, 18, 100)
    bind_str(r1, 19, "BURR-01")
    bind_str(r1, 20, "8件倒角毛刺待判，2件过切报废")
    bind_str(r1, 21, "首检批次报工")
    bind_str(r1, 22, "seed_evt_100_1")
    bind_str(r1, 23, now)
    step_and_finalize(r1)

    let r2 = prepare_stmt(self.conn, rep_sql)
    bind_str(r2, 1, "rep_100_2")
    bind_str(r2, 2, "RPT-2026-0100-RW1")
    bind_str(r2, 3, "op_100_rw_10")
    bind_str(r2, 4, "lot_100_rw1")
    bind_str(r2, 5, "LOT-2026-0100-RW1")
    bind_str(r2, 6, "wo_seed_100")
    bind_str(r2, 7, "WO-2026-0100")
    bind_int(r2, 8, 10)
    bind_str(r2, 9, "CNC 粗铣加工")
    bind_str(r2, 10, "ST-CNC-01")
    bind_int(r2, 11, 21)
    bind_str(r2, 12, "陈工")
    bind_str(r2, 13, today)
    bind_bool(r2, 14, true)
    bind_int(r2, 15, 7)
    bind_int(r2, 16, 0)
    bind_int(r2, 17, 1)
    bind_int(r2, 18, 0)
    bind_str(r2, 19, "DIM-02")
    bind_str(r2, 20, "返修后1件孔径超差判废")
    bind_str(r2, 21, "返工子批完工报工")
    bind_str(r2, 22, "seed_evt_100_rw")
    bind_str(r2, 23, now)
    step_and_finalize(r2)

    let r3 = prepare_stmt(self.conn, rep_sql)
    bind_str(r3, 1, "rep_101_20")
    bind_str(r3, 2, "RPT-2026-0101-02")
    bind_str(r3, 3, "op_101_20")
    bind_str(r3, 4, "lot_101_main")
    bind_str(r3, 5, "LOT-2026-0101-A")
    bind_str(r3, 6, "wo_seed_101")
    bind_str(r3, 7, "WO-2026-0101")
    bind_int(r3, 8, 20)
    bind_str(r3, 9, "深孔精珩磨")
    bind_str(r3, 10, "ST-HON-01")
    bind_int(r3, 11, 25)
    bind_str(r3, 12, "吴工")
    bind_str(r3, 13, today)
    bind_bool(r3, 14, false)
    bind_int(r3, 15, 30)
    bind_int(r3, 16, 5)
    bind_int(r3, 17, 2)
    bind_int(r3, 18, 37)
    bind_str(r3, 19, "SURF-03")
    bind_str(r3, 20, "内孔粗糙度Ra超标5件待质检复判，2件拉伤报废")
    bind_str(r3, 21, "OP20 阶段报工")
    bind_str(r3, 22, "seed_evt_101_20")
    bind_str(r3, 23, now)
    step_and_finalize(r3)

    let r4 = prepare_stmt(self.conn, rep_sql)
    bind_str(r4, 1, "rep_102_b_10")
    bind_str(r4, 2, "RPT-2026-0102-01")
    bind_str(r4, 3, "op_102_b_10")
    bind_str(r4, 4, "lot_102_b")
    bind_str(r4, 5, "LOT-2026-0102-B")
    bind_str(r4, 6, "wo_seed_102")
    bind_str(r4, 7, "WO-2026-0102")
    bind_int(r4, 8, 10)
    bind_str(r4, 9, "CNC 粗铣加工")
    bind_str(r4, 10, "ST-CNC-01")
    bind_int(r4, 11, 21)
    bind_str(r4, 12, "陈工")
    bind_str(r4, 13, today)
    bind_bool(r4, 14, false)
    bind_int(r4, 15, 12)
    bind_int(r4, 16, 0)
    bind_int(r4, 17, 0)
    bind_int(r4, 18, 12)
    bind_str(r4, 19, "")
    bind_str(r4, 20, "")
    bind_str(r4, 21, "急件子批首批12件（尚未转出，可测试红冲或交接）")
    bind_str(r4, 22, "seed_evt_102_b1")
    bind_str(r4, 23, now)
    step_and_finalize(r4)

    // 8. Seed Transfers (including 1 in-transit transfer ready to scan-receive!)
    let trf_sql = "INSERT INTO transfers (id, transfer_no, lot_id, lot_no, wo_id, wo_no, from_op_id, to_op_id, from_step_seq, to_step_seq, from_step_name, to_step_name, qty, status, scan_token, handed_by, handed_by_name, received_by, received_by_name, handed_at, received_at, device_event_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22)"
    let t1 = prepare_stmt(self.conn, trf_sql)
    bind_str(t1, 1, "trf_101_01")
    bind_str(t1, 2, "TRF-2026-0101-01")
    bind_str(t1, 3, "lot_101_main")
    bind_str(t1, 4, "LOT-2026-0101-A")
    bind_str(t1, 5, "wo_seed_101")
    bind_str(t1, 6, "WO-2026-0101")
    bind_str(t1, 7, "op_101_20")
    bind_str(t1, 8, "op_101_30")
    bind_int(t1, 9, 20)
    bind_int(t1, 10, 30)
    bind_str(t1, 11, "深孔精珩磨")
    bind_str(t1, 12, "气密耐压测试")
    bind_int(t1, 13, 5)
    bind_str(t1, 14, "in_transit")
    bind_str(t1, 15, "SF:TRF:TRF-2026-0101-01")
    bind_int(t1, 16, 25)
    bind_str(t1, 17, "吴工")
    bind_int(t1, 18, 0)
    bind_str(t1, 19, "")
    bind_str(t1, 20, now)
    bind_str(t1, 21, "")
    bind_str(t1, 22, "seed_trf_101_01")
    step_and_finalize(t1)

    let t2 = prepare_stmt(self.conn, trf_sql)
    bind_str(t2, 1, "trf_101_00")
    bind_str(t2, 2, "TRF-2026-0101-00")
    bind_str(t2, 3, "lot_101_main")
    bind_str(t2, 4, "LOT-2026-0101-A")
    bind_str(t2, 5, "wo_seed_101")
    bind_str(t2, 6, "WO-2026-0101")
    bind_str(t2, 7, "op_101_20")
    bind_str(t2, 8, "op_101_30")
    bind_int(t2, 9, 20)
    bind_int(t2, 10, 30)
    bind_str(t2, 11, "深孔精珩磨")
    bind_str(t2, 12, "气密耐压测试")
    bind_int(t2, 13, 25)
    bind_str(t2, 14, "received")
    bind_str(t2, 15, "SF:TRF:TRF-2026-0101-00")
    bind_int(t2, 16, 25)
    bind_str(t2, 17, "吴工")
    bind_int(t2, 18, 26)
    bind_str(t2, 19, "孙工")
    bind_str(t2, 20, now)
    bind_str(t2, 21, now)
    bind_str(t2, 22, "seed_trf_101_00")
    step_and_finalize(t2)

    // 9. Seed Quality Disposition (the 8 rework units from WO-2026-0100)
    let qd = prepare_stmt(
      self.conn,
      "INSERT INTO quality_dispositions (id, disp_no, op_id, lot_id, lot_no, wo_id, wo_no, step_seq, step_name, qty, decision, target_step_seq, rework_lot_id, rework_lot_no, defect_code, defect_reason, photo_ids_json, inspector_id, inspector_name, notes, created_at) VALUES ('qd_100_1','QA-2026-0100-01','op_100_m_10','lot_100_main','LOT-2026-0100-A','wo_seed_100','WO-2026-0100',10,'CNC 粗铣加工',8,'rework',10,'lot_100_rw1','LOT-2026-0100-RW1','BURR-01','倒角毛刺可返修','[]',30,'周质检','已派生返工子批 LOT-2026-0100-RW1 回到 OP10 返修',?1)",
    )
    bind_str(qd, 1, now)
    step_and_finalize(qd)

    // 10. Seed Downtime Event
    let dt = prepare_stmt(
      self.conn,
      "INSERT INTO downtime_events (id, op_id, lot_id, lot_no, wo_id, wo_no, station_code, step_name, category, reason, started_at, resumed_at, duration_minutes, reported_by, reported_by_name) VALUES ('dt_102_1','op_102_a_10','lot_102_a','LOT-2026-0102-A','wo_seed_102','WO-2026-0102','ST-CNC-01','CNC 粗铣加工','shortage','缺料：6061-T6 铝锭待补料',?1,'',45,21,'陈工')",
    )
    bind_str(dt, 1, now)
    step_and_finalize(dt)

    // 11. Seed Read-Only Display Board Grant
    let sg = prepare_stmt(
      self.conn,
      "INSERT INTO screen_grants (id, token_hash, token_prefix, site_name, team_dept_id, team_name, station_code, expires_at, revoked_at, passcode_hash, created_by, created_by_name, created_at) VALUES ('sg_seed_1',?1,'demo-sho','一车间主通道电子看板',0,'全车间','','2027-12-31T23:59:59Z','','',1,'车间主管',?2)",
    )
    bind_str(sg, 1, demo_grant_hash)
    bind_str(sg, 2, now)
    step_and_finalize(sg)

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
}

///|
/// Read helpers for routes, steps, shifts, operations, lots, work orders, etc.
pub fn Store::list_route_steps(
  self : Store,
  route_id : String,
) -> Array[RouteStep] {
  let out : Array[RouteStep] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, route_id, step_seq, step_code, step_name, station_code, station_name, team_dept_id, team_name, std_minutes_per_unit, require_qa, allow_skip, authorized_operator_ids FROM route_steps WHERE route_id = ?1 ORDER BY step_seq ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, route_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      route_id: col_str(stmt, 1),
      step_seq: col_int(stmt, 2),
      step_code: col_str(stmt, 3),
      step_name: col_str(stmt, 4),
      station_code: col_str(stmt, 5),
      station_name: col_str(stmt, 6),
      team_dept_id: col_int(stmt, 7),
      team_name: col_str(stmt, 8),
      std_minutes_per_unit: col_int(stmt, 9),
      require_qa: col_bool(stmt, 10),
      allow_skip: col_bool(stmt, 11),
      authorized_operator_ids: parse_json_int_list(col_str(stmt, 12)),
    })
  }
  out
}

///|
pub fn Store::list_routes(self : Store) -> Array[RouteTemplate] {
  let out : Array[RouteTemplate] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, route_code, product_code, product_name, version, unit, qty_precision, status, is_frozen, description, created_at, updated_at FROM routes ORDER BY route_code ASC, version DESC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let rid = col_str(stmt, 0)
    out.push({
      id: rid,
      route_code: col_str(stmt, 1),
      product_code: col_str(stmt, 2),
      product_name: col_str(stmt, 3),
      version: col_int(stmt, 4),
      unit: col_str(stmt, 5),
      qty_precision: col_int(stmt, 6),
      status: col_str(stmt, 7),
      is_frozen: col_bool(stmt, 8),
      description: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
      updated_at: col_str(stmt, 11),
      steps: self.list_route_steps(rid),
    })
  }
  out
}

///|
pub fn Store::get_route(self : Store, route_id : String) -> RouteTemplate? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, route_code, product_code, product_name, version, unit, qty_precision, status, is_frozen, description, created_at, updated_at FROM routes WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, route_id)
  if (stmt.step() catch { _ => false }) {
    let rid = col_str(stmt, 0)
    Some({
      id: rid,
      route_code: col_str(stmt, 1),
      product_code: col_str(stmt, 2),
      product_name: col_str(stmt, 3),
      version: col_int(stmt, 4),
      unit: col_str(stmt, 5),
      qty_precision: col_int(stmt, 6),
      status: col_str(stmt, 7),
      is_frozen: col_bool(stmt, 8),
      description: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
      updated_at: col_str(stmt, 11),
      steps: self.list_route_steps(rid),
    })
  } else {
    None
  }
}

///|
pub fn Store::list_shifts(self : Store) -> Array[ShiftTemplate] {
  let out : Array[ShiftTemplate] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, shift_code, shift_name, start_time, end_time, crosses_midnight, timezone, team_dept_id, team_name, active FROM shifts ORDER BY shift_code ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      shift_code: col_str(stmt, 1),
      shift_name: col_str(stmt, 2),
      start_time: col_str(stmt, 3),
      end_time: col_str(stmt, 4),
      crosses_midnight: col_bool(stmt, 5),
      timezone: col_str(stmt, 6),
      team_dept_id: col_int(stmt, 7),
      team_name: col_str(stmt, 8),
      active: col_bool(stmt, 9),
    })
  }
  out
}

///|
fn read_op_row(stmt : @sqlite3.Statement) -> Operation {
  {
    id: col_str(stmt, 0),
    lot_id: col_str(stmt, 1),
    lot_no: col_str(stmt, 2),
    lot_type: col_str(stmt, 3),
    wo_id: col_str(stmt, 4),
    wo_no: col_str(stmt, 5),
    product_code: col_str(stmt, 6),
    product_name: col_str(stmt, 7),
    unit: col_str(stmt, 8),
    step_seq: col_int(stmt, 9),
    step_code: col_str(stmt, 10),
    step_name: col_str(stmt, 11),
    station_code: col_str(stmt, 12),
    station_name: col_str(stmt, 13),
    team_dept_id: col_int(stmt, 14),
    team_name: col_str(stmt, 15),
    is_terminal: col_bool(stmt, 16),
    require_qa: col_bool(stmt, 17),
    status: col_str(stmt, 18),
    received_qty: col_int(stmt, 19),
    rework_in_qty: col_int(stmt, 20),
    material_issued_qty: col_int(stmt, 21),
    wip_qty: col_int(stmt, 22),
    good_retained_qty: col_int(stmt, 23),
    good_transferred_qty: col_int(stmt, 24),
    hold_qty: col_int(stmt, 25),
    scrap_qty: col_int(stmt, 26),
    rework_out_qty: col_int(stmt, 27),
    first_pass_inspected: col_int(stmt, 28),
    first_pass_good: col_int(stmt, 29),
    claimed_by: col_int(stmt, 30),
    claimed_by_name: col_str(stmt, 31),
    assigned_operator_ids: parse_json_int_list(col_str(stmt, 32)),
    pause_reason: col_str(stmt, 33),
    started_at: col_str(stmt, 34),
    last_report_at: col_str(stmt, 35),
    version: col_int(stmt, 36),
    updated_at: col_str(stmt, 37),
  }
}

///|
const OP_SELECT_COLS : String = "id, lot_id, lot_no, lot_type, wo_id, wo_no, product_code, product_name, unit, step_seq, step_code, step_name, station_code, station_name, team_dept_id, team_name, is_terminal, require_qa, status, received_qty, rework_in_qty, material_issued_qty, wip_qty, good_retained_qty, good_transferred_qty, hold_qty, scrap_qty, rework_out_qty, first_pass_inspected, first_pass_good, claimed_by, claimed_by_name, assigned_operator_ids, pause_reason, started_at, last_report_at, version, updated_at"

///|
pub fn Store::get_operation(self : Store, op_id : String) -> Operation? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{OP_SELECT_COLS} FROM operations WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, op_id)
  if (stmt.step() catch { _ => false }) {
    Some(read_op_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_operations_by_lot(
  self : Store,
  lot_id : String,
) -> Array[Operation] {
  let out : Array[Operation] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{OP_SELECT_COLS} FROM operations WHERE lot_id = ?1 ORDER BY step_seq ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, lot_id)
  while (stmt.step() catch { _ => false }) {
    out.push(read_op_row(stmt))
  }
  out
}

///|
pub fn Store::list_all_operations(
  self : Store,
  team_dept_id~ : Int32 = 0,
  station_code~ : String = "",
) -> Array[Operation] {
  let out : Array[Operation] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{OP_SELECT_COLS} FROM operations ORDER BY wo_no DESC, lot_no ASC, step_seq ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let op = read_op_row(stmt)
    if team_dept_id > 0 && op.team_dept_id != team_dept_id {
      continue
    }
    if station_code != "" && op.station_code != station_code {
      continue
    }
    out.push(op)
  }
  out
}

///|
pub fn Store::list_lots_by_wo(self : Store, wo_id : String) -> Array[Lot] {
  let out : Array[Lot] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, lot_no, wo_id, wo_no, parent_lot_id, lot_type, lot_qty, current_step_seq, status, shift_date, team_dept_id, team_name, qr_code, version, notes, created_at, updated_at FROM lots WHERE wo_id = ?1 ORDER BY created_at ASC, lot_no ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, wo_id)
  while (stmt.step() catch { _ => false }) {
    let lid = col_str(stmt, 0)
    out.push({
      id: lid,
      lot_no: col_str(stmt, 1),
      wo_id: col_str(stmt, 2),
      wo_no: col_str(stmt, 3),
      parent_lot_id: col_str(stmt, 4),
      lot_type: col_str(stmt, 5),
      lot_qty: col_int(stmt, 6),
      current_step_seq: col_int(stmt, 7),
      status: col_str(stmt, 8),
      shift_date: col_str(stmt, 9),
      team_dept_id: col_int(stmt, 10),
      team_name: col_str(stmt, 11),
      qr_code: col_str(stmt, 12),
      version: col_int(stmt, 13),
      notes: col_str(stmt, 14),
      created_at: col_str(stmt, 15),
      updated_at: col_str(stmt, 16),
      operations: self.list_operations_by_lot(lid),
    })
  }
  out
}

///|
pub fn Store::get_lot(self : Store, lot_id : String) -> Lot? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, lot_no, wo_id, wo_no, parent_lot_id, lot_type, lot_qty, current_step_seq, status, shift_date, team_dept_id, team_name, qr_code, version, notes, created_at, updated_at FROM lots WHERE id = ?1 OR lot_no = ?1 OR qr_code = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, lot_id)
  if (stmt.step() catch { _ => false }) {
    let lid = col_str(stmt, 0)
    Some({
      id: lid,
      lot_no: col_str(stmt, 1),
      wo_id: col_str(stmt, 2),
      wo_no: col_str(stmt, 3),
      parent_lot_id: col_str(stmt, 4),
      lot_type: col_str(stmt, 5),
      lot_qty: col_int(stmt, 6),
      current_step_seq: col_int(stmt, 7),
      status: col_str(stmt, 8),
      shift_date: col_str(stmt, 9),
      team_dept_id: col_int(stmt, 10),
      team_name: col_str(stmt, 11),
      qr_code: col_str(stmt, 12),
      version: col_int(stmt, 13),
      notes: col_str(stmt, 14),
      created_at: col_str(stmt, 15),
      updated_at: col_str(stmt, 16),
      operations: self.list_operations_by_lot(lid),
    })
  } else {
    None
  }
}

///|
pub fn Store::list_links_by_wo(self : Store, wo_id : String) -> Array[LotLink] {
  let out : Array[LotLink] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT l.id, l.parent_lot_id, l.parent_lot_no, l.child_lot_id, l.child_lot_no, l.link_type, l.source_op_id, l.target_step_seq, l.qty, l.reason, l.created_by, l.created_by_name, l.created_at FROM lot_links l JOIN lots p ON p.id = l.parent_lot_id WHERE p.wo_id = ?1 ORDER BY l.created_at ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, wo_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      parent_lot_id: col_str(stmt, 1),
      parent_lot_no: col_str(stmt, 2),
      child_lot_id: col_str(stmt, 3),
      child_lot_no: col_str(stmt, 4),
      link_type: col_str(stmt, 5),
      source_op_id: col_str(stmt, 6),
      target_step_seq: col_int(stmt, 7),
      qty: col_int(stmt, 8),
      reason: col_str(stmt, 9),
      created_by: col_int(stmt, 10),
      created_by_name: col_str(stmt, 11),
      created_at: col_str(stmt, 12),
    })
  }
  out
}

///|
fn Store::in_transit_qty_for_wo(self : Store, wo_id : String) -> Int32 {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(qty), 0) FROM transfers WHERE wo_id = ?1 AND status = 'in_transit'",
  ) catch {
    _ => return 0
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, wo_id)
  if (stmt.step() catch { _ => false }) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
pub fn Store::get_work_order(self : Store, id_or_no : String) -> WorkOrder? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, wo_no, product_code, product_name, route_id, route_code, route_version, unit, planned_qty, released_qty, status, priority, team_dept_id, team_name, shift_id, shift_name, shift_date, due_date, customer_ref, pause_reason, version, notes, created_by, created_by_name, created_at, updated_at, closed_at FROM work_orders WHERE id = ?1 OR wo_no = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id_or_no)
  if (stmt.step() catch { _ => false }) {
    let wid = col_str(stmt, 0)
    let rel_qty = col_int(stmt, 9)
    let lots = self.list_lots_by_wo(wid)
    let links = self.list_links_by_wo(wid)
    let in_tr = self.in_transit_qty_for_wo(wid)
    let cons = compute_wo_conservation(rel_qty, lots, in_tr)
    Some({
      id: wid,
      wo_no: col_str(stmt, 1),
      product_code: col_str(stmt, 2),
      product_name: col_str(stmt, 3),
      route_id: col_str(stmt, 4),
      route_code: col_str(stmt, 5),
      route_version: col_int(stmt, 6),
      unit: col_str(stmt, 7),
      planned_qty: col_int(stmt, 8),
      released_qty: rel_qty,
      status: col_str(stmt, 10),
      priority: col_str(stmt, 11),
      team_dept_id: col_int(stmt, 12),
      team_name: col_str(stmt, 13),
      shift_id: col_str(stmt, 14),
      shift_name: col_str(stmt, 15),
      shift_date: col_str(stmt, 16),
      due_date: col_str(stmt, 17),
      customer_ref: col_str(stmt, 18),
      pause_reason: col_str(stmt, 19),
      version: col_int(stmt, 20),
      notes: col_str(stmt, 21),
      created_by: col_int(stmt, 22),
      created_by_name: col_str(stmt, 23),
      created_at: col_str(stmt, 24),
      updated_at: col_str(stmt, 25),
      closed_at: col_str(stmt, 26),
      lots,
      links,
      conservation: cons,
    })
  } else {
    None
  }
}

///|
pub fn Store::list_work_orders(
  self : Store,
  status~ : String = "",
  team_dept_id~ : Int32 = 0,
  search~ : String = "",
) -> Array[WorkOrder] {
  let ids : Array[String] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, wo_no, product_code, product_name, status, team_dept_id, team_name FROM work_orders ORDER BY created_at DESC, wo_no DESC",
  ) catch {
    _ => return []
  }
  defer (stmt.finalize() catch { _ => () })
  let q = search.trim().to_owned().to_lower()
  while (stmt.step() catch { _ => false }) {
    let wid = col_str(stmt, 0)
    let wno = col_str(stmt, 1)
    let pcode = col_str(stmt, 2)
    let pname = col_str(stmt, 3)
    let st = col_str(stmt, 4)
    let dept = col_int(stmt, 5)
    let tname = col_str(stmt, 6)
    if status != "" && status != "all" && st != status {
      continue
    }
    if team_dept_id > 0 && dept != team_dept_id {
      continue
    }
    if q != "" {
      let hay = "\{wno} \{pcode} \{pname} \{tname}".to_lower()
      if !hay.contains(q) {
        continue
      }
    }
    ids.push(wid)
  }
  let out : Array[WorkOrder] = []
  for wid in ids {
    if self.get_work_order(wid) is Some(wo) {
      out.push(wo)
    }
  }
  out
}

///|
pub fn Store::list_reports(
  self : Store,
  wo_id~ : String = "",
  lot_id~ : String = "",
  shift_date~ : String = "",
  limit~ : Int32 = 200,
) -> Array[Report] {
  let out : Array[Report] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, report_no, op_id, lot_id, lot_no, wo_id, wo_no, step_seq, step_name, station_code, operator_id, operator_name, shift_id, shift_date, is_rework, good_qty, hold_qty, scrap_qty, material_qty, defect_code, defect_reason, photo_ids_json, notes, device_event_id, op_version_snapshot, source, is_reversed, reversed_by_id, created_at FROM reports ORDER BY created_at DESC LIMIT ?1",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_int(stmt, 1, limit)
  while (stmt.step() catch { _ => false }) {
    let r_wo = col_str(stmt, 5)
    let r_lot = col_str(stmt, 3)
    let r_sd = col_str(stmt, 13)
    if wo_id != "" && r_wo != wo_id {
      continue
    }
    if lot_id != "" && r_lot != lot_id {
      continue
    }
    if shift_date != "" && r_sd != shift_date {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      report_no: col_str(stmt, 1),
      op_id: col_str(stmt, 2),
      lot_id: r_lot,
      lot_no: col_str(stmt, 4),
      wo_id: r_wo,
      wo_no: col_str(stmt, 6),
      step_seq: col_int(stmt, 7),
      step_name: col_str(stmt, 8),
      station_code: col_str(stmt, 9),
      operator_id: col_int(stmt, 10),
      operator_name: col_str(stmt, 11),
      shift_id: col_str(stmt, 12),
      shift_date: r_sd,
      is_rework: col_bool(stmt, 14),
      good_qty: col_int(stmt, 15),
      hold_qty: col_int(stmt, 16),
      scrap_qty: col_int(stmt, 17),
      material_qty: col_int(stmt, 18),
      defect_code: col_str(stmt, 19),
      defect_reason: col_str(stmt, 20),
      photo_ids: parse_json_str_list(col_str(stmt, 21)),
      notes: col_str(stmt, 22),
      device_event_id: col_str(stmt, 23),
      op_version_snapshot: col_int(stmt, 24),
      source: col_str(stmt, 25),
      is_reversed: col_bool(stmt, 26),
      reversed_by_id: col_str(stmt, 27),
      created_at: col_str(stmt, 28),
    })
  }
  out
}

///|
pub fn Store::get_report(self : Store, report_id : String) -> Report? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, report_no, op_id, lot_id, lot_no, wo_id, wo_no, step_seq, step_name, station_code, operator_id, operator_name, shift_id, shift_date, is_rework, good_qty, hold_qty, scrap_qty, material_qty, defect_code, defect_reason, photo_ids_json, notes, device_event_id, op_version_snapshot, source, is_reversed, reversed_by_id, created_at FROM reports WHERE id = ?1 OR report_no = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, report_id)
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      report_no: col_str(stmt, 1),
      op_id: col_str(stmt, 2),
      lot_id: col_str(stmt, 3),
      lot_no: col_str(stmt, 4),
      wo_id: col_str(stmt, 5),
      wo_no: col_str(stmt, 6),
      step_seq: col_int(stmt, 7),
      step_name: col_str(stmt, 8),
      station_code: col_str(stmt, 9),
      operator_id: col_int(stmt, 10),
      operator_name: col_str(stmt, 11),
      shift_id: col_str(stmt, 12),
      shift_date: col_str(stmt, 13),
      is_rework: col_bool(stmt, 14),
      good_qty: col_int(stmt, 15),
      hold_qty: col_int(stmt, 16),
      scrap_qty: col_int(stmt, 17),
      material_qty: col_int(stmt, 18),
      defect_code: col_str(stmt, 19),
      defect_reason: col_str(stmt, 20),
      photo_ids: parse_json_str_list(col_str(stmt, 21)),
      notes: col_str(stmt, 22),
      device_event_id: col_str(stmt, 23),
      op_version_snapshot: col_int(stmt, 24),
      source: col_str(stmt, 25),
      is_reversed: col_bool(stmt, 26),
      reversed_by_id: col_str(stmt, 27),
      created_at: col_str(stmt, 28),
    })
  } else {
    None
  }
}

///|
pub fn Store::list_transfers(
  self : Store,
  wo_id~ : String = "",
  lot_id~ : String = "",
  status~ : String = "",
) -> Array[Transfer] {
  let out : Array[Transfer] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, transfer_no, lot_id, lot_no, wo_id, wo_no, from_op_id, to_op_id, from_step_seq, to_step_seq, from_step_name, to_step_name, qty, status, scan_token, handed_by, handed_by_name, received_by, received_by_name, handed_at, received_at, device_event_id FROM transfers ORDER BY handed_at DESC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let t_wo = col_str(stmt, 4)
    let t_lot = col_str(stmt, 2)
    let t_st = col_str(stmt, 13)
    if wo_id != "" && t_wo != wo_id {
      continue
    }
    if lot_id != "" && t_lot != lot_id {
      continue
    }
    if status != "" && status != "all" && t_st != status {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      transfer_no: col_str(stmt, 1),
      lot_id: t_lot,
      lot_no: col_str(stmt, 3),
      wo_id: t_wo,
      wo_no: col_str(stmt, 5),
      from_op_id: col_str(stmt, 6),
      to_op_id: col_str(stmt, 7),
      from_step_seq: col_int(stmt, 8),
      to_step_seq: col_int(stmt, 9),
      from_step_name: col_str(stmt, 10),
      to_step_name: col_str(stmt, 11),
      qty: col_int(stmt, 12),
      status: t_st,
      scan_token: col_str(stmt, 14),
      handed_by: col_int(stmt, 15),
      handed_by_name: col_str(stmt, 16),
      received_by: col_int(stmt, 17),
      received_by_name: col_str(stmt, 18),
      handed_at: col_str(stmt, 19),
      received_at: col_str(stmt, 20),
      device_event_id: col_str(stmt, 21),
    })
  }
  out
}

///|
pub fn Store::get_transfer(self : Store, id_or_token : String) -> Transfer? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, transfer_no, lot_id, lot_no, wo_id, wo_no, from_op_id, to_op_id, from_step_seq, to_step_seq, from_step_name, to_step_name, qty, status, scan_token, handed_by, handed_by_name, received_by, received_by_name, handed_at, received_at, device_event_id FROM transfers WHERE id = ?1 OR transfer_no = ?1 OR scan_token = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id_or_token)
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      transfer_no: col_str(stmt, 1),
      lot_id: col_str(stmt, 2),
      lot_no: col_str(stmt, 3),
      wo_id: col_str(stmt, 4),
      wo_no: col_str(stmt, 5),
      from_op_id: col_str(stmt, 6),
      to_op_id: col_str(stmt, 7),
      from_step_seq: col_int(stmt, 8),
      to_step_seq: col_int(stmt, 9),
      from_step_name: col_str(stmt, 10),
      to_step_name: col_str(stmt, 11),
      qty: col_int(stmt, 12),
      status: col_str(stmt, 13),
      scan_token: col_str(stmt, 14),
      handed_by: col_int(stmt, 15),
      handed_by_name: col_str(stmt, 16),
      received_by: col_int(stmt, 17),
      received_by_name: col_str(stmt, 18),
      handed_at: col_str(stmt, 19),
      received_at: col_str(stmt, 20),
      device_event_id: col_str(stmt, 21),
    })
  } else {
    None
  }
}

///|
pub fn Store::list_dispositions(
  self : Store,
  wo_id~ : String = "",
  lot_id~ : String = "",
) -> Array[QualityDisposition] {
  let out : Array[QualityDisposition] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, disp_no, op_id, lot_id, lot_no, wo_id, wo_no, step_seq, step_name, qty, decision, target_step_seq, rework_lot_id, rework_lot_no, defect_code, defect_reason, photo_ids_json, inspector_id, inspector_name, notes, created_at FROM quality_dispositions ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let d_wo = col_str(stmt, 5)
    let d_lot = col_str(stmt, 3)
    if wo_id != "" && d_wo != wo_id {
      continue
    }
    if lot_id != "" && d_lot != lot_id {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      disp_no: col_str(stmt, 1),
      op_id: col_str(stmt, 2),
      lot_id: d_lot,
      lot_no: col_str(stmt, 4),
      wo_id: d_wo,
      wo_no: col_str(stmt, 6),
      step_seq: col_int(stmt, 7),
      step_name: col_str(stmt, 8),
      qty: col_int(stmt, 9),
      decision: col_str(stmt, 10),
      target_step_seq: col_int(stmt, 11),
      rework_lot_id: col_str(stmt, 12),
      rework_lot_no: col_str(stmt, 13),
      defect_code: col_str(stmt, 14),
      defect_reason: col_str(stmt, 15),
      photo_ids: parse_json_str_list(col_str(stmt, 16)),
      inspector_id: col_int(stmt, 17),
      inspector_name: col_str(stmt, 18),
      notes: col_str(stmt, 19),
      created_at: col_str(stmt, 20),
    })
  }
  out
}

///|
pub fn Store::list_reversals(
  self : Store,
  wo_id~ : String = "",
) -> Array[Reversal] {
  let out : Array[Reversal] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, reversal_no, original_report_id, original_report_no, op_id, lot_id, lot_no, wo_id, wo_no, reversed_good_qty, reversed_hold_qty, reversed_scrap_qty, reason, requested_by, requested_by_name, approved_by, approved_by_name, status, created_at FROM reversals ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let r_wo = col_str(stmt, 7)
    if wo_id != "" && r_wo != wo_id {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      reversal_no: col_str(stmt, 1),
      original_report_id: col_str(stmt, 2),
      original_report_no: col_str(stmt, 3),
      op_id: col_str(stmt, 4),
      lot_id: col_str(stmt, 5),
      lot_no: col_str(stmt, 6),
      wo_id: r_wo,
      wo_no: col_str(stmt, 8),
      reversed_good_qty: col_int(stmt, 9),
      reversed_hold_qty: col_int(stmt, 10),
      reversed_scrap_qty: col_int(stmt, 11),
      reason: col_str(stmt, 12),
      requested_by: col_int(stmt, 13),
      requested_by_name: col_str(stmt, 14),
      approved_by: col_int(stmt, 15),
      approved_by_name: col_str(stmt, 16),
      status: col_str(stmt, 17),
      created_at: col_str(stmt, 18),
    })
  }
  out
}

///|
pub fn Store::list_downtimes(
  self : Store,
  wo_id~ : String = "",
) -> Array[DowntimeEvent] {
  let out : Array[DowntimeEvent] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, op_id, lot_id, lot_no, wo_id, wo_no, station_code, step_name, category, reason, started_at, resumed_at, duration_minutes, reported_by, reported_by_name FROM downtime_events ORDER BY started_at DESC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let d_wo = col_str(stmt, 4)
    if wo_id != "" && d_wo != wo_id {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      op_id: col_str(stmt, 1),
      lot_id: col_str(stmt, 2),
      lot_no: col_str(stmt, 3),
      wo_id: d_wo,
      wo_no: col_str(stmt, 5),
      station_code: col_str(stmt, 6),
      step_name: col_str(stmt, 7),
      category: col_str(stmt, 8),
      reason: col_str(stmt, 9),
      started_at: col_str(stmt, 10),
      resumed_at: col_str(stmt, 11),
      duration_minutes: col_int(stmt, 12),
      reported_by: col_int(stmt, 13),
      reported_by_name: col_str(stmt, 14),
    })
  }
  out
}

///|
pub fn Store::list_screen_grants(self : Store) -> Array[ScreenGrant] {
  let out : Array[ScreenGrant] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, token_prefix, site_name, team_dept_id, team_name, station_code, expires_at, revoked_at, passcode_hash, created_by, created_by_name, created_at FROM screen_grants ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      token_prefix: col_str(stmt, 1),
      site_name: col_str(stmt, 2),
      team_dept_id: col_int(stmt, 3),
      team_name: col_str(stmt, 4),
      station_code: col_str(stmt, 5),
      expires_at: col_str(stmt, 6),
      revoked_at: col_str(stmt, 7),
      has_passcode: col_str(stmt, 8) != "",
      created_by: col_int(stmt, 9),
      created_by_name: col_str(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  out
}

///|
pub fn Store::list_offline_conflicts(
  self : Store,
  operator_id~ : Int32 = 0,
  include_all~ : Bool = false,
) -> Array[OfflineConflict] {
  let out : Array[OfflineConflict] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, operator_id, operator_name, device_event_id, op_id, lot_id, lot_no, payload_json, conflict_reason, status, created_at FROM offline_conflicts ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let op_uid = col_int(stmt, 1)
    if !include_all && operator_id > 0 && op_uid != operator_id {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      operator_id: op_uid,
      operator_name: col_str(stmt, 2),
      device_event_id: col_str(stmt, 3),
      op_id: col_str(stmt, 4),
      lot_id: col_str(stmt, 5),
      lot_no: col_str(stmt, 6),
      payload_json: col_str(stmt, 7),
      conflict_reason: col_str(stmt, 8),
      status: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
    })
  }
  out
}

///|
pub fn Store::list_audit_events(
  self : Store,
  limit~ : Int32 = 100,
) -> Array[AuditEvent] {
  let out : Array[AuditEvent] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, actor_id, actor_name, action, entity_type, entity_id, before_state, after_state, reason, source, created_at FROM audit_events ORDER BY created_at DESC LIMIT ?1",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_int(stmt, 1, limit)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      actor_id: col_int(stmt, 1),
      actor_name: col_str(stmt, 2),
      action: col_str(stmt, 3),
      entity_type: col_str(stmt, 4),
      entity_id: col_str(stmt, 5),
      before_state: col_str(stmt, 6),
      after_state: col_str(stmt, 7),
      reason: col_str(stmt, 8),
      source: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
    })
  }
  out
}

///|
pub fn Store::get_upload(self : Store, upload_id : String) -> UploadFile? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, ref_type, ref_id, filename, ext, mime, size_bytes, sha256, storage_path, uploaded_by, created_at FROM uploads WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, upload_id)
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      ref_type: col_str(stmt, 1),
      ref_id: col_str(stmt, 2),
      filename: col_str(stmt, 3),
      ext: col_str(stmt, 4),
      mime: col_str(stmt, 5),
      size_bytes: col_int(stmt, 6),
      sha256: col_str(stmt, 7),
      storage_path: col_str(stmt, 8),
      uploaded_by: col_int(stmt, 9),
      created_at: col_str(stmt, 10),
    })
  } else {
    None
  }
}

///|
pub fn Store::save_upload(
  self : Store,
  u : UploadFile,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO uploads (id, ref_type, ref_id, filename, ext, mime, size_bytes, sha256, storage_path, uploaded_by, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
  )
  bind_str(stmt, 1, u.id)
  bind_str(stmt, 2, u.ref_type)
  bind_str(stmt, 3, u.ref_id)
  bind_str(stmt, 4, u.filename)
  bind_str(stmt, 5, u.ext)
  bind_str(stmt, 6, u.mime)
  bind_int(stmt, 7, u.size_bytes)
  bind_str(stmt, 8, u.sha256)
  bind_str(stmt, 9, u.storage_path)
  bind_int(stmt, 10, u.uploaded_by)
  bind_str(stmt, 11, u.created_at)
  step_and_finalize(stmt)
}

///|
pub fn Store::storage_stats(self : Store) -> (Int32, Int64) {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1), COALESCE(SUM(size_bytes), 0) FROM uploads",
  ) catch {
    _ => return (0, 0L)
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    (col_int(stmt, 0), col_i64(stmt, 1))
  } else {
    (0, 0L)
  }
}
