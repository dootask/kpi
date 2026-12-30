///|
/// SQLite WAL persistence layer for Sales Commission: schema, plans, sales lines, splits, receipts, CSV import, uploads, audit logs.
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
      #|CREATE TABLE IF NOT EXISTS app_settings (
      #|  key TEXT PRIMARY KEY,
      #|  value TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS known_admins (
      #|  userid INTEGER PRIMARY KEY,
      #|  seen_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS role_bindings (
      #|  userid INTEGER NOT NULL,
      #|  role TEXT NOT NULL,
      #|  updated_by INTEGER NOT NULL DEFAULT 0,
      #|  updated_at TEXT NOT NULL,
      #|  PRIMARY KEY (userid, role)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS plans (
      #|  id TEXT PRIMARY KEY,
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  parent_plan_id TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  scope_type TEXT NOT NULL DEFAULT 'all',
      #|  scope_value TEXT NOT NULL DEFAULT '',
      #|  effective_from TEXT NOT NULL DEFAULT '2026-01-01',
      #|  effective_to TEXT NOT NULL DEFAULT '',
      #|  basis TEXT NOT NULL DEFAULT 'receipt',
      #|  calc_mode TEXT NOT NULL DEFAULT 'progressive',
      #|  split_mode TEXT NOT NULL DEFAULT 'personal_cumulative',
      #|  deduct_tax INTEGER NOT NULL DEFAULT 0,
      #|  deduct_cost INTEGER NOT NULL DEFAULT 0,
      #|  min_margin_bps INTEGER NOT NULL DEFAULT 0,
      #|  fixed_bonus_cents INTEGER NOT NULL DEFAULT 0,
      #|  cap_cents INTEGER NOT NULL DEFAULT 0,
      #|  floor_cents INTEGER NOT NULL DEFAULT 0,
      #|  probation_bps INTEGER NOT NULL DEFAULT 10000,
      #|  carry_negative INTEGER NOT NULL DEFAULT 1,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  description TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE (code, version)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS tiers (
      #|  id TEXT PRIMARY KEY,
      #|  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
      #|  sort_order INTEGER NOT NULL DEFAULT 0,
      #|  min_cents INTEGER NOT NULL DEFAULT 0,
      #|  max_cents INTEGER NOT NULL DEFAULT -1,
      #|  rate_bps INTEGER NOT NULL DEFAULT 0,
      #|  fixed_cents INTEGER NOT NULL DEFAULT 0
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_tiers_plan ON tiers(plan_id, sort_order);
      #|
      #|CREATE TABLE IF NOT EXISTS assignments (
      #|  id TEXT PRIMARY KEY,
      #|  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
      #|  target_type TEXT NOT NULL DEFAULT 'user',
      #|  target_id TEXT NOT NULL,
      #|  target_name TEXT NOT NULL DEFAULT '',
      #|  is_probation INTEGER NOT NULL DEFAULT 0,
      #|  effective_from TEXT NOT NULL DEFAULT '',
      #|  effective_to TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_assignments_plan ON assignments(plan_id);
      #|
      #|CREATE TABLE IF NOT EXISTS sales_lines (
      #|  id TEXT PRIMARY KEY,
      #|  source_no TEXT NOT NULL UNIQUE,
      #|  order_no TEXT NOT NULL,
      #|  customer_name TEXT NOT NULL DEFAULT '',
      #|  product_category TEXT NOT NULL DEFAULT 'saas',
      #|  department TEXT NOT NULL DEFAULT '',
      #|  deal_date TEXT NOT NULL DEFAULT '',
      #|  invoice_date TEXT NOT NULL DEFAULT '',
      #|  period TEXT NOT NULL,
      #|  gross_amount_cents INTEGER NOT NULL DEFAULT 0,
      #|  tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      #|  tax_amount_cents INTEGER NOT NULL DEFAULT 0,
      #|  cost_cents INTEGER NOT NULL DEFAULT 0,
      #|  has_cost INTEGER NOT NULL DEFAULT 1,
      #|  invoiced_amount_cents INTEGER NOT NULL DEFAULT 0,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  owner_frozen_at TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'normal',
      #|  exception_reason TEXT NOT NULL DEFAULT '',
      #|  remark TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_sales_lines_period ON sales_lines(period, status);
      #|CREATE INDEX IF NOT EXISTS idx_sales_lines_order ON sales_lines(order_no);
      #|
      #|CREATE TABLE IF NOT EXISTS splits (
      #|  id TEXT PRIMARY KEY,
      #|  sales_line_id TEXT NOT NULL REFERENCES sales_lines(id) ON DELETE CASCADE,
      #|  user_id INTEGER NOT NULL,
      #|  user_name TEXT NOT NULL DEFAULT '',
      #|  bps INTEGER NOT NULL DEFAULT 10000,
      #|  sort_order INTEGER NOT NULL DEFAULT 0,
      #|  is_team_bonus INTEGER NOT NULL DEFAULT 0
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_splits_line ON splits(sales_line_id);
      #|CREATE INDEX IF NOT EXISTS idx_splits_user ON splits(user_id);
      #|
      #|CREATE TABLE IF NOT EXISTS receipts (
      #|  id TEXT PRIMARY KEY,
      #|  source_no TEXT NOT NULL UNIQUE,
      #|  sales_line_id TEXT NOT NULL REFERENCES sales_lines(id) ON DELETE CASCADE,
      #|  order_no TEXT NOT NULL DEFAULT '',
      #|  entry_type TEXT NOT NULL DEFAULT 'receipt',
      #|  amount_cents INTEGER NOT NULL DEFAULT 0,
      #|  fee_cents INTEGER NOT NULL DEFAULT 0,
      #|  occurred_date TEXT NOT NULL DEFAULT '',
      #|  period TEXT NOT NULL,
      #|  remark TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_receipts_period ON receipts(period, entry_type);
      #|CREATE INDEX IF NOT EXISTS idx_receipts_line ON receipts(sales_line_id);
      #|
      #|CREATE TABLE IF NOT EXISTS statements (
      #|  id TEXT PRIMARY KEY,
      #|  statement_no TEXT NOT NULL UNIQUE,
      #|  period TEXT NOT NULL,
      #|  user_id INTEGER NOT NULL,
      #|  user_name TEXT NOT NULL DEFAULT '',
      #|  department TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'pending_confirm',
      #|  estimated_cents INTEGER NOT NULL DEFAULT 0,
      #|  gross_payable_cents INTEGER NOT NULL DEFAULT 0,
      #|  clawback_cents INTEGER NOT NULL DEFAULT 0,
      #|  carry_in_cents INTEGER NOT NULL DEFAULT 0,
      #|  adjustment_cents INTEGER NOT NULL DEFAULT 0,
      #|  disputed_held_cents INTEGER NOT NULL DEFAULT 0,
      #|  net_payable_cents INTEGER NOT NULL DEFAULT 0,
      #|  carry_out_cents INTEGER NOT NULL DEFAULT 0,
      #|  entry_count INTEGER NOT NULL DEFAULT 0,
      #|  disputed_count INTEGER NOT NULL DEFAULT 0,
      #|  confirmed_at TEXT NOT NULL DEFAULT '',
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  approved_by_name TEXT NOT NULL DEFAULT '',
      #|  approved_at TEXT NOT NULL DEFAULT '',
      #|  locked_by INTEGER NOT NULL DEFAULT 0,
      #|  locked_by_name TEXT NOT NULL DEFAULT '',
      #|  locked_at TEXT NOT NULL DEFAULT '',
      #|  exported_at TEXT NOT NULL DEFAULT '',
      #|  payout_ref TEXT NOT NULL DEFAULT '',
      #|  paid_by INTEGER NOT NULL DEFAULT 0,
      #|  paid_by_name TEXT NOT NULL DEFAULT '',
      #|  paid_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE (period, user_id)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_statements_period ON statements(period, status);
      #|CREATE INDEX IF NOT EXISTS idx_statements_user ON statements(user_id, period);
      #|
      #|CREATE TABLE IF NOT EXISTS earning_entries (
      #|  id TEXT PRIMARY KEY,
      #|  period TEXT NOT NULL,
      #|  user_id INTEGER NOT NULL,
      #|  user_name TEXT NOT NULL DEFAULT '',
      #|  sales_line_id TEXT NOT NULL DEFAULT '',
      #|  order_no TEXT NOT NULL DEFAULT '',
      #|  customer_name TEXT NOT NULL DEFAULT '',
      #|  product_category TEXT NOT NULL DEFAULT '',
      #|  department TEXT NOT NULL DEFAULT '',
      #|  receipt_id TEXT NOT NULL DEFAULT '',
      #|  plan_id TEXT NOT NULL DEFAULT '',
      #|  plan_code TEXT NOT NULL DEFAULT '',
      #|  plan_name TEXT NOT NULL DEFAULT '',
      #|  plan_version INTEGER NOT NULL DEFAULT 1,
      #|  calc_mode TEXT NOT NULL DEFAULT 'progressive',
      #|  entry_kind TEXT NOT NULL DEFAULT 'commission',
      #|  stage TEXT NOT NULL DEFAULT 'payable',
      #|  statement_id TEXT NOT NULL DEFAULT '',
      #|  base_cents INTEGER NOT NULL DEFAULT 0,
      #|  cum_before_cents INTEGER NOT NULL DEFAULT 0,
      #|  cum_after_cents INTEGER NOT NULL DEFAULT 0,
      #|  split_bps INTEGER NOT NULL DEFAULT 10000,
      #|  rate_bps INTEGER NOT NULL DEFAULT 0,
      #|  commission_cents INTEGER NOT NULL DEFAULT 0,
      #|  triggered_tier_label TEXT NOT NULL DEFAULT '',
      #|  formula_text TEXT NOT NULL DEFAULT '',
      #|  formula_json TEXT NOT NULL DEFAULT '',
      #|  plan_snapshot_json TEXT NOT NULL DEFAULT '',
      #|  is_locked INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_earnings_period_user ON earning_entries(period, user_id);
      #|CREATE INDEX IF NOT EXISTS idx_earnings_line ON earning_entries(sales_line_id);
      #|CREATE INDEX IF NOT EXISTS idx_earnings_stmt ON earning_entries(statement_id);
      #|
      #|CREATE TABLE IF NOT EXISTS appeals (
      #|  id TEXT PRIMARY KEY,
      #|  appeal_no TEXT NOT NULL UNIQUE,
      #|  statement_id TEXT NOT NULL DEFAULT '',
      #|  earning_entry_id TEXT NOT NULL DEFAULT '',
      #|  sales_line_id TEXT NOT NULL DEFAULT '',
      #|  order_no TEXT NOT NULL DEFAULT '',
      #|  period TEXT NOT NULL,
      #|  user_id INTEGER NOT NULL,
      #|  user_name TEXT NOT NULL DEFAULT '',
      #|  category TEXT NOT NULL DEFAULT 'split',
      #|  reason TEXT NOT NULL,
      #|  expected_delta_cents INTEGER NOT NULL DEFAULT 0,
      #|  evidence_note TEXT NOT NULL DEFAULT '',
      #|  evidence_files_json TEXT NOT NULL DEFAULT '[]',
      #|  status TEXT NOT NULL DEFAULT 'open',
      #|  resolution_note TEXT NOT NULL DEFAULT '',
      #|  resolved_delta_cents INTEGER NOT NULL DEFAULT 0,
      #|  resolved_by INTEGER NOT NULL DEFAULT 0,
      #|  resolved_by_name TEXT NOT NULL DEFAULT '',
      #|  resolved_at TEXT NOT NULL DEFAULT '',
      #|  task_converted INTEGER NOT NULL DEFAULT 0,
      #|  task_id INTEGER NOT NULL DEFAULT 0,
      #|  task_title TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_appeals_period ON appeals(period, status);
      #|CREATE INDEX IF NOT EXISTS idx_appeals_user ON appeals(user_id);
      #|
      #|CREATE TABLE IF NOT EXISTS plan_simulations (
      #|  id TEXT PRIMARY KEY,
      #|  period TEXT NOT NULL,
      #|  plan_a_id TEXT NOT NULL,
      #|  plan_b_id TEXT NOT NULL,
      #|  summary_json TEXT NOT NULL,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_logs (
      #|  id TEXT PRIMARY KEY,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  action TEXT NOT NULL,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  before_state TEXT NOT NULL DEFAULT '',
      #|  after_state TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  diff_json TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
      #|
      #|CREATE TABLE IF NOT EXISTS uploads (
      #|  id TEXT PRIMARY KEY,
      #|  filename TEXT NOT NULL,
      #|  ext TEXT NOT NULL,
      #|  mime TEXT NOT NULL,
      #|  size INTEGER NOT NULL,
      #|  is_image INTEGER NOT NULL DEFAULT 0,
      #|  storage_name TEXT NOT NULL,
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
    ),
  )
}

///|
pub fn Store::get_setting(self : Store, key : String) -> String? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM app_settings WHERE key = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, key)
  let ok = stmt.step() catch { _ => false }
  if ok {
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
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let id = match self.get_setting("bot_id") {
    Some(s) => @string.parse_int(s) catch { _ => 0 }
    None => 0
  }
  let name = self.get_setting("bot_name").unwrap_or(DEFAULT_BOT_NAME)
  let token = self.get_setting("bot_token").unwrap_or("")
  { id, name, token }
}

///|
pub fn Store::save_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_setting("bot_id", cfg.id.to_string())
  self.set_setting("bot_name", cfg.name)
  self.set_setting("bot_token", cfg.token)
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO known_admins(userid, seen_at) VALUES (?1, ?2) ON CONFLICT(userid) DO UPDATE SET seen_at = excluded.seen_at",
  )
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  let out : Array[Int32] = []
  let stmt = prepare_stmt(self.conn, "SELECT userid FROM known_admins") catch {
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
    "SELECT role FROM role_bindings WHERE userid = ?1",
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
pub fn Store::write_audit(
  self : Store,
  actor_id : Int32,
  actor_name : String,
  action : String,
  entity_type : String,
  entity_id : String,
  before_state : String,
  after_state : String,
  reason : String,
  diff_json~ : String = "",
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_logs(id, actor_id, actor_name, action, entity_type, entity_id, before_state, after_state, reason, diff_json, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, next_id("aud"))
  bind_int(stmt, 2, actor_id)
  bind_str(stmt, 3, actor_name)
  bind_str(stmt, 4, action)
  bind_str(stmt, 5, entity_type)
  bind_str(stmt, 6, entity_id)
  bind_str(stmt, 7, before_state)
  bind_str(stmt, 8, after_state)
  bind_str(stmt, 9, reason)
  bind_str(stmt, 10, diff_json)
  bind_str(stmt, 11, @plugin_kit.now_iso())
  step_and_finalize(stmt) catch { _ => () }
}

///|
pub fn Store::list_audit_logs(
  self : Store,
  entity_type~ : String = "",
  entity_id~ : String = "",
  limit~ : Int32 = 80,
) -> Array[AuditLog] raise @plugin_kit.ApiFail {
  let out : Array[AuditLog] = []
  let sql = if entity_type != "" && entity_id != "" {
    "SELECT id, actor_id, actor_name, action, entity_type, entity_id, before_state, after_state, reason, diff_json, created_at FROM audit_logs WHERE entity_type = ?1 AND entity_id = ?2 ORDER BY created_at DESC LIMIT ?3"
  } else {
    "SELECT id, actor_id, actor_name, action, entity_type, entity_id, before_state, after_state, reason, diff_json, created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?1"
  }
  let stmt = prepare_stmt(self.conn, sql)
  defer (stmt.finalize() catch { _ => () })
  if entity_type != "" && entity_id != "" {
    bind_str(stmt, 1, entity_type)
    bind_str(stmt, 2, entity_id)
    bind_int(stmt, 3, limit)
  } else {
    bind_int(stmt, 1, limit)
  }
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
      diff_json: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
    })
  }
  out
}

///|
/// Upload persistence
pub fn Store::save_upload(
  self : Store,
  id : String,
  filename : String,
  ext : String,
  mime : String,
  size : Int32,
  is_image : Bool,
  storage_name : String,
  uploaded_by : Int32,
) -> UploadRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO uploads(id, filename, ext, mime, size, is_image, storage_name, uploaded_by, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, filename)
  bind_str(stmt, 3, ext)
  bind_str(stmt, 4, mime)
  bind_int(stmt, 5, size)
  bind_bool(stmt, 6, is_image)
  bind_str(stmt, 7, storage_name)
  bind_int(stmt, 8, uploaded_by)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)
  {
    id,
    filename,
    ext,
    mime,
    size,
    is_image,
    storage_name,
    uploaded_by,
    created_at: now,
  }
}

///|
pub fn Store::get_upload(self : Store, id : String) -> UploadRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, filename, ext, mime, size, is_image, storage_name, uploaded_by, created_at FROM uploads WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some({
    id: col_str(stmt, 0),
    filename: col_str(stmt, 1),
    ext: col_str(stmt, 2),
    mime: col_str(stmt, 3),
    size: col_int(stmt, 4),
    is_image: col_bool(stmt, 5),
    storage_name: col_str(stmt, 6),
    uploaded_by: col_int(stmt, 7),
    created_at: col_str(stmt, 8),
  })
}

///|
/// Plans CRUD + versioning
fn Store::list_tiers_for_plan(self : Store, plan_id : String) -> Array[PlanTier] {
  let out : Array[PlanTier] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, plan_id, sort_order, min_cents, max_cents, rate_bps, fixed_cents FROM tiers WHERE plan_id = ?1 ORDER BY sort_order ASC, min_cents ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, plan_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      plan_id: col_str(stmt, 1),
      sort_order: col_int(stmt, 2),
      min_cents: col_i64(stmt, 3),
      max_cents: col_i64(stmt, 4),
      rate_bps: col_i64(stmt, 5),
      fixed_cents: col_i64(stmt, 6),
    })
  }
  out
}

///|
fn Store::list_assignments_for_plan(
  self : Store,
  plan_id : String,
) -> Array[PlanAssignment] {
  let out : Array[PlanAssignment] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, plan_id, target_type, target_id, target_name, is_probation, effective_from, effective_to FROM assignments WHERE plan_id = ?1 ORDER BY id ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, plan_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      plan_id: col_str(stmt, 1),
      target_type: col_str(stmt, 2),
      target_id: col_str(stmt, 3),
      target_name: col_str(stmt, 4),
      is_probation: col_bool(stmt, 5),
      effective_from: col_str(stmt, 6),
      effective_to: col_str(stmt, 7),
    })
  }
  out
}

///|
fn Store::read_plan_row(
  self : Store,
  stmt : @sqlite3.Statement,
) -> CommissionPlan {
  let id = col_str(stmt, 0)
  {
    id,
    code: col_str(stmt, 1),
    name: col_str(stmt, 2),
    version: col_int(stmt, 3),
    parent_plan_id: col_str(stmt, 4),
    status: col_str(stmt, 5),
    scope_type: col_str(stmt, 6),
    scope_value: col_str(stmt, 7),
    effective_from: col_str(stmt, 8),
    effective_to: col_str(stmt, 9),
    basis: col_str(stmt, 10),
    calc_mode: col_str(stmt, 11),
    split_mode: col_str(stmt, 12),
    deduct_tax: col_bool(stmt, 13),
    deduct_cost: col_bool(stmt, 14),
    min_margin_bps: col_i64(stmt, 15),
    fixed_bonus_cents: col_i64(stmt, 16),
    cap_cents: col_i64(stmt, 17),
    floor_cents: col_i64(stmt, 18),
    probation_bps: col_i64(stmt, 19),
    carry_negative: col_bool(stmt, 20),
    currency: col_str(stmt, 21),
    description: col_str(stmt, 22),
    created_by: col_int(stmt, 23),
    created_at: col_str(stmt, 24),
    updated_at: col_str(stmt, 25),
    tiers: self.list_tiers_for_plan(id),
    assignments: self.list_assignments_for_plan(id),
  }
}

///|
pub fn Store::list_plans(self : Store) -> Array[CommissionPlan] raise @plugin_kit.ApiFail {
  let out : Array[CommissionPlan] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, version, parent_plan_id, status, scope_type, scope_value, effective_from, effective_to, basis, calc_mode, split_mode, deduct_tax, deduct_cost, min_margin_bps, fixed_bonus_cents, cap_cents, floor_cents, probation_bps, carry_negative, currency, description, created_by, created_at, updated_at FROM plans ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, code ASC, version DESC",
  )
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    out.push(self.read_plan_row(stmt))
  }
  out
}

///|
pub fn Store::get_plan(
  self : Store,
  id : String,
) -> CommissionPlan? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, version, parent_plan_id, status, scope_type, scope_value, effective_from, effective_to, basis, calc_mode, split_mode, deduct_tax, deduct_cost, min_margin_bps, fixed_bonus_cents, cap_cents, floor_cents, probation_bps, carry_negative, currency, description, created_by, created_at, updated_at FROM plans WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some(self.read_plan_row(stmt))
}

///|
fn parse_tiers_from_json(
  body : Map[String, Json],
  plan_id : String,
) -> Array[PlanTier] {
  let out : Array[PlanTier] = []
  match body.get("tiers") {
    Some(Array(arr)) => {
      for i, item in arr {
        match item {
          Object(m) => {
            let min_c = json_int64(m, "minCents", 0L)
            let max_c = json_int64(m, "maxCents", -1L)
            let rate = json_int64(m, "rateBps", 0L)
            let fixed = json_int64(m, "fixedCents", 0L)
            out.push({
              id: next_id("tier"),
              plan_id,
              sort_order: i,
              min_cents: min_c,
              max_cents: max_c,
              rate_bps: rate,
              fixed_cents: fixed,
            })
          }
          _ => ()
        }
      }
    }
    _ => ()
  }
  out
}

///|
fn parse_assignments_from_json(
  body : Map[String, Json],
  plan_id : String,
) -> Array[PlanAssignment] {
  let out : Array[PlanAssignment] = []
  match body.get("assignments") {
    Some(Array(arr)) => {
      for item in arr {
        match item {
          Object(m) => {
            let target_id = json_str(m, "targetId", "").trim().to_owned()
            if target_id != "" {
              out.push({
                id: next_id("asg"),
                plan_id,
                target_type: json_str(m, "targetType", "user"),
                target_id,
                target_name: json_str(m, "targetName", ""),
                is_probation: json_bool(m, "isProbation", false),
                effective_from: json_str(m, "effectiveFrom", ""),
                effective_to: json_str(m, "effectiveTo", ""),
              })
            }
          }
          _ => ()
        }
      }
    }
    _ => ()
  }
  out
}

///|
fn Store::replace_plan_children(
  self : Store,
  plan_id : String,
  tiers : Array[PlanTier],
  assignments : Array[PlanAssignment],
) -> Unit raise @plugin_kit.ApiFail {
  let d1 = prepare_stmt(self.conn, "DELETE FROM tiers WHERE plan_id = ?1")
  bind_str(d1, 1, plan_id)
  step_and_finalize(d1)
  let d2 = prepare_stmt(self.conn, "DELETE FROM assignments WHERE plan_id = ?1")
  bind_str(d2, 1, plan_id)
  step_and_finalize(d2)

  for i, t in sort_tiers(tiers) {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO tiers(id, plan_id, sort_order, min_cents, max_cents, rate_bps, fixed_cents) VALUES (?1,?2,?3,?4,?5,?6,?7)",
    )
    bind_str(ins, 1, if t.id == "" { next_id("tier") } else { t.id })
    bind_str(ins, 2, plan_id)
    bind_int(ins, 3, i)
    bind_i64(ins, 4, t.min_cents)
    bind_i64(ins, 5, t.max_cents)
    bind_i64(ins, 6, t.rate_bps)
    bind_i64(ins, 7, t.fixed_cents)
    step_and_finalize(ins)
  }

  for a in assignments {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO assignments(id, plan_id, target_type, target_id, target_name, is_probation, effective_from, effective_to) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
    )
    bind_str(ins, 1, if a.id == "" { next_id("asg") } else { a.id })
    bind_str(ins, 2, plan_id)
    bind_str(ins, 3, a.target_type)
    bind_str(ins, 4, a.target_id)
    bind_str(ins, 5, a.target_name)
    bind_bool(ins, 6, a.is_probation)
    bind_str(ins, 7, a.effective_from)
    bind_str(ins, 8, a.effective_to)
    step_and_finalize(ins)
  }
}

///|
pub fn Store::create_plan(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> CommissionPlan raise @plugin_kit.ApiFail {
  let name = json_str(body, "name", "").trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("MISSING_NAME", "请填写提成方案名称")
  }
  let code_raw = json_str(body, "code", "").trim().to_owned()
  let code = if code_raw == "" { "PLAN-\{@plugin_kit.now_ms() % 100000L}" } else { code_raw }
  let id = next_id("plan")
  let basis = json_str(body, "basis", "receipt")
  let calc_mode = json_str(body, "calcMode", "progressive")
  let split_mode = json_str(body, "splitMode", "personal_cumulative")
  let deduct_tax = json_bool(body, "deductTax", false)
  let deduct_cost = json_bool(body, "deductCost", false)
  let min_margin_bps = json_int64(body, "minMarginBps", 0L)
  let fixed_bonus_cents = json_int64(body, "fixedBonusCents", 0L)
  let cap_cents = json_int64(body, "capCents", 0L)
  let floor_cents = json_int64(body, "floorCents", 0L)
  let probation_bps = json_int64(body, "probationBps", BPS_SCALE)
  let carry_negative = json_bool(body, "carryNegative", true)
  let status = json_str(body, "status", "draft")
  let scope_type = json_str(body, "scopeType", "all")
  let scope_value = json_str(body, "scopeValue", "")
  let effective_from = json_str(body, "effectiveFrom", "2026-01-01")
  let effective_to = json_str(body, "effectiveTo", "")
  let description = json_str(body, "description", "")
  let use_cum_flag : Bool? = match body.get("personalCumulative") {
    Some(True) => Some(true)
    Some(False) => Some(false)
    _ => None
  }
  let tiers = parse_tiers_from_json(body, id)
  let assignments = parse_assignments_from_json(body, id)
  validate_plan_config(
    basis,
    calc_mode,
    split_mode,
    tiers,
    probation_bps,
    min_margin_bps,
    cap_cents,
    floor_cents,
    use_personal_cumulative_flag=use_cum_flag,
  )
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO plans(id, code, name, version, parent_plan_id, status, scope_type, scope_value, effective_from, effective_to, basis, calc_mode, split_mode, deduct_tax, deduct_cost, min_margin_bps, fixed_bonus_cents, cap_cents, floor_cents, probation_bps, carry_negative, currency, description, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, code)
  bind_str(stmt, 3, name)
  bind_int(stmt, 4, 1)
  bind_str(stmt, 5, "")
  bind_str(stmt, 6, status)
  bind_str(stmt, 7, scope_type)
  bind_str(stmt, 8, scope_value)
  bind_str(stmt, 9, effective_from)
  bind_str(stmt, 10, effective_to)
  bind_str(stmt, 11, basis)
  bind_str(stmt, 12, calc_mode)
  bind_str(stmt, 13, split_mode)
  bind_bool(stmt, 14, deduct_tax)
  bind_bool(stmt, 15, deduct_cost)
  bind_i64(stmt, 16, min_margin_bps)
  bind_i64(stmt, 17, fixed_bonus_cents)
  bind_i64(stmt, 18, cap_cents)
  bind_i64(stmt, 19, floor_cents)
  bind_i64(stmt, 20, probation_bps)
  bind_bool(stmt, 21, carry_negative)
  bind_str(stmt, 22, "CNY")
  bind_str(stmt, 23, description)
  bind_int(stmt, 24, actor.userid)
  bind_str(stmt, 25, now)
  bind_str(stmt, 26, now)
  step_and_finalize(stmt)
  self.replace_plan_children(id, tiers, assignments)
  self.write_audit(
    actor.userid,
    actor.nickname,
    "create_plan",
    "plan",
    id,
    "",
    status,
    "新建提成方案 \{code} v1",
  )
  self.get_plan(id).unwrap()
}

///|
pub fn Store::update_plan(
  self : Store,
  id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> CommissionPlan raise @plugin_kit.ApiFail {
  let existing = match self.get_plan(id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("方案不存在")
  }
  let name = json_str(body, "name", existing.name).trim().to_owned()
  let status = json_str(body, "status", existing.status)
  let scope_type = json_str(body, "scopeType", existing.scope_type)
  let scope_value = json_str(body, "scopeValue", existing.scope_value)
  let effective_from = json_str(body, "effectiveFrom", existing.effective_from)
  let effective_to = json_str(body, "effectiveTo", existing.effective_to)
  let basis = json_str(body, "basis", existing.basis)
  let calc_mode = json_str(body, "calcMode", existing.calc_mode)
  let split_mode = json_str(body, "splitMode", existing.split_mode)
  let deduct_tax = json_bool(body, "deductTax", existing.deduct_tax)
  let deduct_cost = json_bool(body, "deductCost", existing.deduct_cost)
  let min_margin_bps = json_int64(body, "minMarginBps", existing.min_margin_bps)
  let fixed_bonus_cents = json_int64(
    body,
    "fixedBonusCents",
    existing.fixed_bonus_cents,
  )
  let cap_cents = json_int64(body, "capCents", existing.cap_cents)
  let floor_cents = json_int64(body, "floorCents", existing.floor_cents)
  let probation_bps = json_int64(body, "probationBps", existing.probation_bps)
  let carry_negative = json_bool(body, "carryNegative", existing.carry_negative)
  let description = json_str(body, "description", existing.description)
  let use_cum_flag : Bool? = match body.get("personalCumulative") {
    Some(True) => Some(true)
    Some(False) => Some(false)
    _ => None
  }
  let tiers = if body.contains("tiers") {
    parse_tiers_from_json(body, id)
  } else {
    existing.tiers
  }
  let assignments = if body.contains("assignments") {
    parse_assignments_from_json(body, id)
  } else {
    existing.assignments
  }
  validate_plan_config(
    basis,
    calc_mode,
    split_mode,
    tiers,
    probation_bps,
    min_margin_bps,
    cap_cents,
    floor_cents,
    use_personal_cumulative_flag=use_cum_flag,
  )
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE plans SET name=?1, status=?2, scope_type=?3, scope_value=?4, effective_from=?5, effective_to=?6, basis=?7, calc_mode=?8, split_mode=?9, deduct_tax=?10, deduct_cost=?11, min_margin_bps=?12, fixed_bonus_cents=?13, cap_cents=?14, floor_cents=?15, probation_bps=?16, carry_negative=?17, description=?18, updated_at=?19 WHERE id=?20",
  )
  bind_str(stmt, 1, name)
  bind_str(stmt, 2, status)
  bind_str(stmt, 3, scope_type)
  bind_str(stmt, 4, scope_value)
  bind_str(stmt, 5, effective_from)
  bind_str(stmt, 6, effective_to)
  bind_str(stmt, 7, basis)
  bind_str(stmt, 8, calc_mode)
  bind_str(stmt, 9, split_mode)
  bind_bool(stmt, 10, deduct_tax)
  bind_bool(stmt, 11, deduct_cost)
  bind_i64(stmt, 12, min_margin_bps)
  bind_i64(stmt, 13, fixed_bonus_cents)
  bind_i64(stmt, 14, cap_cents)
  bind_i64(stmt, 15, floor_cents)
  bind_i64(stmt, 16, probation_bps)
  bind_bool(stmt, 17, carry_negative)
  bind_str(stmt, 18, description)
  bind_str(stmt, 19, now)
  bind_str(stmt, 20, id)
  step_and_finalize(stmt)
  self.replace_plan_children(id, tiers, assignments)
  self.write_audit(
    actor.userid,
    actor.nickname,
    "update_plan",
    "plan",
    id,
    existing.status,
    status,
    "更新提成方案（仅影响未锁结算）",
  )
  self.get_plan(id).unwrap()
}

///|
pub fn Store::clone_plan_version(
  self : Store,
  source_id : String,
  actor : AuthUser,
) -> CommissionPlan raise @plugin_kit.ApiFail {
  let src = match self.get_plan(source_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("源方案不存在")
  }
  let max_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version), 0) FROM plans WHERE code = ?1",
  )
  defer (max_stmt.finalize() catch { _ => () })
  bind_str(max_stmt, 1, src.code)
  let next_ver = if (max_stmt.step() catch { _ => false }) {
    col_int(max_stmt, 0) + 1
  } else {
    src.version + 1
  }
  let new_id = next_id("plan")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO plans(id, code, name, version, parent_plan_id, status, scope_type, scope_value, effective_from, effective_to, basis, calc_mode, split_mode, deduct_tax, deduct_cost, min_margin_bps, fixed_bonus_cents, cap_cents, floor_cents, probation_bps, carry_negative, currency, description, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,'draft',?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25)",
  )
  bind_str(stmt, 1, new_id)
  bind_str(stmt, 2, src.code)
  bind_str(stmt, 3, "\{src.name} (v\{next_ver})")
  bind_int(stmt, 4, next_ver)
  bind_str(stmt, 5, src.id)
  bind_str(stmt, 6, src.scope_type)
  bind_str(stmt, 7, src.scope_value)
  bind_str(stmt, 8, src.effective_from)
  bind_str(stmt, 9, src.effective_to)
  bind_str(stmt, 10, src.basis)
  bind_str(stmt, 11, src.calc_mode)
  bind_str(stmt, 12, src.split_mode)
  bind_bool(stmt, 13, src.deduct_tax)
  bind_bool(stmt, 14, src.deduct_cost)
  bind_i64(stmt, 15, src.min_margin_bps)
  bind_i64(stmt, 16, src.fixed_bonus_cents)
  bind_i64(stmt, 17, src.cap_cents)
  bind_i64(stmt, 18, src.floor_cents)
  bind_i64(stmt, 19, src.probation_bps)
  bind_bool(stmt, 20, src.carry_negative)
  bind_str(stmt, 21, src.currency)
  bind_str(stmt, 22, src.description)
  bind_int(stmt, 23, actor.userid)
  bind_str(stmt, 24, now)
  bind_str(stmt, 25, now)
  step_and_finalize(stmt)

  let cloned_tiers = src.tiers.map(fn(t) {
    {
      id: next_id("tier"),
      plan_id: new_id,
      sort_order: t.sort_order,
      min_cents: t.min_cents,
      max_cents: t.max_cents,
      rate_bps: t.rate_bps,
      fixed_cents: t.fixed_cents,
    }
  })
  let cloned_asg = src.assignments.map(fn(a) {
    {
      id: next_id("asg"),
      plan_id: new_id,
      target_type: a.target_type,
      target_id: a.target_id,
      target_name: a.target_name,
      is_probation: a.is_probation,
      effective_from: a.effective_from,
      effective_to: a.effective_to,
    }
  })
  self.replace_plan_children(new_id, cloned_tiers, cloned_asg)
  self.write_audit(
    actor.userid,
    actor.nickname,
    "clone_plan",
    "plan",
    new_id,
    src.id,
    "draft",
    "从 v\{src.version} 复制新版本 v\{next_ver}",
  )
  self.get_plan(new_id).unwrap()
}

///|
/// Sales lines, splits, receipts & refunds
fn Store::list_splits_for_line(self : Store, line_id : String) -> Array[SalesSplit] {
  let out : Array[SalesSplit] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, sales_line_id, user_id, user_name, bps, sort_order, is_team_bonus FROM splits WHERE sales_line_id = ?1 ORDER BY user_id ASC, sort_order ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, line_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      sales_line_id: col_str(stmt, 1),
      user_id: col_int(stmt, 2),
      user_name: col_str(stmt, 3),
      bps: col_i64(stmt, 4),
      sort_order: col_int(stmt, 5),
      is_team_bonus: col_bool(stmt, 6),
    })
  }
  out
}

///|
fn Store::list_receipts_for_line(
  self : Store,
  line_id : String,
) -> Array[ReceiptRecord] {
  let out : Array[ReceiptRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, source_no, sales_line_id, order_no, entry_type, amount_cents, fee_cents, occurred_date, period, remark, created_by, created_at FROM receipts WHERE sales_line_id = ?1 ORDER BY occurred_date ASC, created_at ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, line_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      source_no: col_str(stmt, 1),
      sales_line_id: col_str(stmt, 2),
      order_no: col_str(stmt, 3),
      entry_type: col_str(stmt, 4),
      amount_cents: col_i64(stmt, 5),
      fee_cents: col_i64(stmt, 6),
      occurred_date: col_str(stmt, 7),
      period: col_str(stmt, 8),
      remark: col_str(stmt, 9),
      created_by: col_int(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  out
}

///|
fn Store::read_sales_line_row(self : Store, stmt : @sqlite3.Statement) -> SalesLine {
  let id = col_str(stmt, 0)
  let splits = self.list_splits_for_line(id)
  let receipts = self.list_receipts_for_line(id)
  let mut collected : Int64 = 0L
  let mut refunded : Int64 = 0L
  for r in receipts {
    if r.entry_type == "refund" || r.amount_cents < 0L {
      refunded = refunded + abs_i64(r.amount_cents)
    } else {
      collected = collected + r.amount_cents
    }
  }
  {
    id,
    source_no: col_str(stmt, 1),
    order_no: col_str(stmt, 2),
    customer_name: col_str(stmt, 3),
    product_category: col_str(stmt, 4),
    department: col_str(stmt, 5),
    deal_date: col_str(stmt, 6),
    invoice_date: col_str(stmt, 7),
    period: col_str(stmt, 8),
    gross_amount_cents: col_i64(stmt, 9),
    tax_rate_bps: col_i64(stmt, 10),
    tax_amount_cents: col_i64(stmt, 11),
    cost_cents: col_i64(stmt, 12),
    has_cost: col_bool(stmt, 13),
    invoiced_amount_cents: col_i64(stmt, 14),
    collected_amount_cents: collected,
    refunded_amount_cents: refunded,
    currency: col_str(stmt, 15),
    owner_frozen_at: col_str(stmt, 16),
    status: col_str(stmt, 17),
    exception_reason: col_str(stmt, 18),
    remark: col_str(stmt, 19),
    created_by: col_int(stmt, 20),
    created_at: col_str(stmt, 21),
    updated_at: col_str(stmt, 22),
    splits,
    receipts,
  }
}

///|
pub fn Store::get_sales_line(self : Store, id : String) -> SalesLine? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, source_no, order_no, customer_name, product_category, department, deal_date, invoice_date, period, gross_amount_cents, tax_rate_bps, tax_amount_cents, cost_cents, has_cost, invoiced_amount_cents, currency, owner_frozen_at, status, exception_reason, remark, created_by, created_at, updated_at FROM sales_lines WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some(self.read_sales_line_row(stmt))
}

///|
pub fn Store::find_sales_line_by_order(self : Store, order_no : String) -> SalesLine? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, source_no, order_no, customer_name, product_category, department, deal_date, invoice_date, period, gross_amount_cents, tax_rate_bps, tax_amount_cents, cost_cents, has_cost, invoiced_amount_cents, currency, owner_frozen_at, status, exception_reason, remark, created_by, created_at, updated_at FROM sales_lines WHERE order_no = ?1 OR source_no = ?1 LIMIT 1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, order_no)
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some(self.read_sales_line_row(stmt))
}

///|
pub fn Store::list_sales_lines(
  self : Store,
  period~ : String = "",
  status~ : String = "",
  category~ : String = "",
  keyword~ : String = "",
  only_user_id~ : Int32? = None,
) -> Array[SalesLine] raise @plugin_kit.ApiFail {
  let out : Array[SalesLine] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, source_no, order_no, customer_name, product_category, department, deal_date, invoice_date, period, gross_amount_cents, tax_rate_bps, tax_amount_cents, cost_cents, has_cost, invoiced_amount_cents, currency, owner_frozen_at, status, exception_reason, remark, created_by, created_at, updated_at FROM sales_lines ORDER BY period DESC, deal_date DESC, created_at DESC",
  )
  defer (stmt.finalize() catch { _ => () })
  let kw = keyword.trim().to_owned().to_lower()
  while (stmt.step() catch { _ => false }) {
    let line = self.read_sales_line_row(stmt)
    if period != "" && period != "all" && line.period != period {
      continue
    }
    if status != "" && status != "all" && line.status != status {
      continue
    }
    if category != "" && category != "all" && line.product_category != category {
      continue
    }
    if only_user_id is Some(uid) {
      let mut mine = false
      for sp in line.splits {
        if sp.user_id == uid {
          mine = true
          break
        }
      }
      if !mine {
        continue
      }
    }
    if kw != "" {
      let hay = "\{line.order_no} \{line.source_no} \{line.customer_name} \{line.department} \{line.product_category}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push(line)
  }
  out
}

///|
fn parse_splits_from_json(
  body : Map[String, Json],
  line_id : String,
) -> Array[SalesSplit] {
  let out : Array[SalesSplit] = []
  match body.get("splits") {
    Some(Array(arr)) => {
      for i, item in arr {
        match item {
          Object(m) => {
            let uid = json_int(m, "userId", 0)
            let bps = json_int64(m, "bps", 0L)
            if uid > 0 {
              out.push({
                id: next_id("spl"),
                sales_line_id: line_id,
                user_id: uid,
                user_name: json_str(m, "userName", "成员#\{uid}"),
                bps,
                sort_order: i,
                is_team_bonus: json_bool(m, "isTeamBonus", false),
              })
            }
          }
          _ => ()
        }
      }
    }
    _ => ()
  }
  out
}

///|
fn Store::replace_line_splits(
  self : Store,
  line_id : String,
  splits : Array[SalesSplit],
) -> Unit raise @plugin_kit.ApiFail {
  let del = prepare_stmt(self.conn, "DELETE FROM splits WHERE sales_line_id = ?1")
  bind_str(del, 1, line_id)
  step_and_finalize(del)
  for i, s in splits {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO splits(id, sales_line_id, user_id, user_name, bps, sort_order, is_team_bonus) VALUES (?1,?2,?3,?4,?5,?6,?7)",
    )
    bind_str(ins, 1, if s.id == "" { next_id("spl") } else { s.id })
    bind_str(ins, 2, line_id)
    bind_int(ins, 3, s.user_id)
    bind_str(ins, 4, s.user_name)
    bind_i64(ins, 5, s.bps)
    bind_int(ins, 6, i)
    bind_bool(ins, 7, s.is_team_bonus)
    step_and_finalize(ins)
  }
}

///|
pub fn Store::create_sales_line(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> SalesLine raise @plugin_kit.ApiFail {
  let order_no = json_str(body, "orderNo", "").trim().to_owned()
  if order_no == "" {
    raise @plugin_kit.BadRequest("MISSING_ORDER_NO", "请填写订单号")
  }
  let source_no_raw = json_str(body, "sourceNo", "").trim().to_owned()
  let source_no = if source_no_raw == "" { order_no } else { source_no_raw }
  let customer_name = json_str(body, "customerName", "").trim().to_owned()
  let product_category = json_str(body, "productCategory", "saas")
  let department = json_str(body, "department", "")
  let deal_date = json_str(body, "dealDate", @plugin_kit.format_date_utc(@plugin_kit.now_ms()))
  let invoice_date = json_str(body, "invoiceDate", "")
  let period_raw = json_str(body, "period", "").trim().to_owned()
  let period = if period_raw != "" {
    period_raw
  } else if deal_date.length() >= 7 {
    deal_date[:7].to_owned()
  } else {
    "2026-12"
  }
  let gross_amount_cents = json_int64(body, "grossAmountCents", 0L)
  if gross_amount_cents <= 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "订单金额必须大于 0")
  }
  let tax_rate_bps = json_int64(body, "taxRateBps", 0L)
  let tax_amount_cents = json_int64(body, "taxAmountCents", 0L)
  let has_cost = json_bool(body, "hasCost", true)
  let cost_cents = json_int64(body, "costCents", 0L)
  let invoiced_amount_cents = json_int64(body, "invoicedAmountCents", 0L)
  let remark = json_str(body, "remark", "")

  let id = next_id("sl")
  let splits = parse_splits_from_json(body, id)
  let mut status = "normal"
  let mut exception_reason = ""
  if splits.length() == 0 {
    status = "exception"
    exception_reason = "missing_owner"
  } else {
    validate_splits_bps(splits)
    if !has_cost {
      status = "exception"
      exception_reason = "missing_cost"
    }
  }

  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO sales_lines(id, source_no, order_no, customer_name, product_category, department, deal_date, invoice_date, period, gross_amount_cents, tax_rate_bps, tax_amount_cents, cost_cents, has_cost, invoiced_amount_cents, currency, owner_frozen_at, status, exception_reason, remark, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,'CNY',?16,?17,?18,?19,?20,?21,?22)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, source_no)
  bind_str(stmt, 3, order_no)
  bind_str(stmt, 4, customer_name)
  bind_str(stmt, 5, product_category)
  bind_str(stmt, 6, department)
  bind_str(stmt, 7, deal_date)
  bind_str(stmt, 8, invoice_date)
  bind_str(stmt, 9, period)
  bind_i64(stmt, 10, gross_amount_cents)
  bind_i64(stmt, 11, tax_rate_bps)
  bind_i64(stmt, 12, tax_amount_cents)
  bind_i64(stmt, 13, cost_cents)
  bind_bool(stmt, 14, has_cost)
  bind_i64(stmt, 15, invoiced_amount_cents)
  bind_str(stmt, 16, now)
  bind_str(stmt, 17, status)
  bind_str(stmt, 18, exception_reason)
  bind_str(stmt, 19, remark)
  bind_int(stmt, 20, actor.userid)
  bind_str(stmt, 21, now)
  bind_str(stmt, 22, now)
  step_and_finalize(stmt)

  if splits.length() > 0 {
    self.replace_line_splits(id, splits)
  }

  // Optional immediate receipt
  let initial_receipt = json_int64(body, "initialReceiptCents", 0L)
  if initial_receipt > 0L {
    let rc_body : Map[String, Json] = Map([])
    rc_body["sourceNo"] = Json::string("RC-\{source_no}")
    rc_body["entryType"] = Json::string("receipt")
    rc_body["amountCents"] = Json::number(initial_receipt.to_double())
    rc_body["feeCents"] = Json::number(json_int64(body, "feeCents", 0L).to_double())
    rc_body["occurredDate"] = Json::string(deal_date)
    rc_body["period"] = Json::string(period)
    rc_body["remark"] = Json::string("首期回款")
    let _ = self.add_receipt_or_refund(id, rc_body, actor)
  }

  self.write_audit(
    actor.userid,
    actor.nickname,
    "create_sales_line",
    "sales_line",
    id,
    "",
    status,
    "录入订单业绩 \{order_no}",
  )
  self.get_sales_line(id).unwrap()
}

///|
pub fn Store::update_sales_line_splits(
  self : Store,
  line_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> SalesLine raise @plugin_kit.ApiFail {
  let existing = match self.get_sales_line(line_id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("业绩记录不存在")
  }
  let splits = parse_splits_from_json(body, line_id)
  validate_splits_bps(splits)
  let cost_cents = json_int64(body, "costCents", existing.cost_cents)
  let has_cost = json_bool(body, "hasCost", true)
  let department = json_str(body, "department", existing.department)
  let now = @plugin_kit.now_iso()
  let next_status = if has_cost { "normal" } else { "exception" }
  let next_reason = if has_cost { "" } else { "missing_cost" }

  self.replace_line_splits(line_id, splits)
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE sales_lines SET cost_cents=?1, has_cost=?2, department=?3, owner_frozen_at=?4, status=?5, exception_reason=?6, updated_at=?7 WHERE id=?8",
  )
  bind_i64(stmt, 1, cost_cents)
  bind_bool(stmt, 2, has_cost)
  bind_str(stmt, 3, department)
  bind_str(stmt, 4, now)
  bind_str(stmt, 5, next_status)
  bind_str(stmt, 6, next_reason)
  bind_str(stmt, 7, now)
  bind_str(stmt, 8, line_id)
  step_and_finalize(stmt)

  self.write_audit(
    actor.userid,
    actor.nickname,
    "update_splits",
    "sales_line",
    line_id,
    existing.status,
    next_status,
    "更新并冻结分摊归属（基点合计 10000）",
  )
  self.get_sales_line(line_id).unwrap()
}

///|
/// Add installment receipt or refund with strict source_no deduplication (duplicate refund is rejected / never double-clawed).
pub fn Store::add_receipt_or_refund(
  self : Store,
  line_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> ReceiptRecord raise @plugin_kit.ApiFail {
  let line = match self.get_sales_line(line_id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("关联业绩订单不存在")
  }
  let entry_type = json_str(body, "entryType", "receipt")
  if entry_type != "receipt" && entry_type != "refund" {
    raise @plugin_kit.BadRequest("INVALID_ENTRY_TYPE", "流水类型必须为 receipt 或 refund")
  }
  let raw_amt = json_int64(body, "amountCents", 0L)
  if raw_amt == 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "回款或退款金额不可为 0")
  }
  let signed_amt = if entry_type == "refund" {
    -abs_i64(raw_amt)
  } else {
    abs_i64(raw_amt)
  }
  let fee_cents = abs_i64(json_int64(body, "feeCents", 0L))
  let occurred_date = json_str(
    body,
    "occurredDate",
    @plugin_kit.format_date_utc(@plugin_kit.now_ms()),
  )
  let period_raw = json_str(body, "period", "").trim().to_owned()
  let period = if period_raw != "" {
    period_raw
  } else if occurred_date.length() >= 7 {
    occurred_date[:7].to_owned()
  } else {
    line.period
  }
  let source_no_raw = json_str(body, "sourceNo", "").trim().to_owned()
  let source_no = if source_no_raw == "" {
    let prefix = if entry_type == "refund" { "REF" } else { "RC" }
    "\{prefix}-\{line.order_no}-\{@plugin_kit.now_ms() % 100000L}"
  } else {
    source_no_raw
  }
  // Check explicit duplicate source_no
  let dup = prepare_stmt(
    self.conn,
    "SELECT id FROM receipts WHERE source_no = ?1",
  )
  defer (dup.finalize() catch { _ => () })
  bind_str(dup, 1, source_no)
  if (dup.step() catch { _ => false }) {
    raise @plugin_kit.Conflict(
      "DUPLICATE_SOURCE_NO",
      "来源单号 \{source_no} 已存在，已自动去重防止重复入账或二次追回",
    )
  }

  let id = next_id("rc")
  let remark = json_str(body, "remark", "")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO receipts(id, source_no, sales_line_id, order_no, entry_type, amount_cents, fee_cents, occurred_date, period, remark, created_by, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, source_no)
  bind_str(stmt, 3, line.id)
  bind_str(stmt, 4, line.order_no)
  bind_str(stmt, 5, entry_type)
  bind_i64(stmt, 6, signed_amt)
  bind_i64(stmt, 7, fee_cents)
  bind_str(stmt, 8, occurred_date)
  bind_str(stmt, 9, period)
  bind_str(stmt, 10, remark)
  bind_int(stmt, 11, actor.userid)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  self.write_audit(
    actor.userid,
    actor.nickname,
    if entry_type == "refund" { "add_refund" } else { "add_receipt" },
    "receipt",
    id,
    "",
    entry_type,
    "\{source_no} (\{format_cents_rmb(signed_amt)})",
  )
  {
    id,
    source_no,
    sales_line_id: line.id,
    order_no: line.order_no,
    entry_type,
    amount_cents: signed_amt,
    fee_cents,
    occurred_date,
    period,
    remark,
    created_by: actor.userid,
    created_at: now,
  }
}

///|
/// CSV import (UTF-8 BOM supported) for sales orders, receipts, and refunds with source_no dedup.
/// Expected columns (orders): source_no,order_no,customer_name,product_category,department,deal_date,gross_amount,cost_amount,tax_rate_pct,owner_id,owner_name,receipt_amount
/// Expected columns (receipts/refunds): source_no,order_no,entry_type,amount,fee,occurred_date,remark
pub fn Store::import_csv(
  self : Store,
  import_type : String, // orders | receipts
  csv_text : String,
  dry_run : Bool,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let rows = parse_csv_rows(csv_text)
  if rows.length() < 2 {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "CSV 至少需要包含表头与 1 行数据")
  }
  let mut inserted = 0
  let mut skipped_dup = 0
  let mut exceptions = 0
  let errors : Array[Json] = []
  let preview_rows : Array[Json] = []

  for i in 1..<rows.length() {
    let cols = rows[i]
    let row_num = i + 1
    if import_type == "receipts" {
      if cols.length() < 4 {
        let e : Map[String, Json] = Map([])
        e["row"] = Json::number(row_num.to_double())
        e["error"] = Json::string("列数不足（需 source_no,order_no,entry_type,amount,fee,occurred_date,remark）")
        errors.push(Json::object(e))
        continue
      }
      let src_no = cols[0]
      let ord_no = cols[1]
      let etype = if cols[2].to_lower() == "refund" || cols[2] == "退款" {
        "refund"
      } else {
        "receipt"
      }
      let amt_opt = parse_decimal_to_cents(cols[3])
      let fee_opt = if cols.length() > 4 && cols[4] != "" {
        parse_decimal_to_cents(cols[4])
      } else {
        Some(0L)
      }
      let dt = if cols.length() > 5 && cols[5] != "" {
        cols[5]
      } else {
        @plugin_kit.format_date_utc(@plugin_kit.now_ms())
      }
      let rmk = if cols.length() > 6 { cols[6] } else { "" }
      match (amt_opt, fee_opt) {
        (Some(amt), Some(fee)) if amt != 0L => {
          let line_opt = self.find_sales_line_by_order(ord_no)
          match line_opt {
            None => {
              let e : Map[String, Json] = Map([])
              e["row"] = Json::number(row_num.to_double())
              e["sourceNo"] = Json::string(src_no)
              e["error"] = Json::string("找不到对应订单号 \{ord_no}")
              errors.push(Json::object(e))
            }
            Some(line) => {
              // Check duplicate source_no
              let dup_stmt = prepare_stmt(
                self.conn,
                "SELECT id FROM receipts WHERE source_no = ?1",
              )
              bind_str(dup_stmt, 1, src_no)
              let is_dup = dup_stmt.step() catch { _ => false }
              dup_stmt.finalize() catch { _ => () }
              if is_dup {
                skipped_dup = skipped_dup + 1
                let p : Map[String, Json] = Map([])
                p["row"] = Json::number(row_num.to_double())
                p["sourceNo"] = Json::string(src_no)
                p["status"] = Json::string("duplicate_skipped")
                preview_rows.push(Json::object(p))
              } else {
                if !dry_run {
                  let b : Map[String, Json] = Map([])
                  b["sourceNo"] = Json::string(src_no)
                  b["entryType"] = Json::string(etype)
                  b["amountCents"] = Json::number(amt.to_double())
                  b["feeCents"] = Json::number(fee.to_double())
                  b["occurredDate"] = Json::string(dt)
                  b["remark"] = Json::string(rmk)
                  let _ = self.add_receipt_or_refund(line.id, b, actor)
                }
                inserted = inserted + 1
                let p : Map[String, Json] = Map([])
                p["row"] = Json::number(row_num.to_double())
                p["sourceNo"] = Json::string(src_no)
                p["orderNo"] = Json::string(ord_no)
                p["entryType"] = Json::string(etype)
                p["amountCents"] = Json::number(amt.to_double())
                p["status"] = Json::string("ready")
                preview_rows.push(Json::object(p))
              }
            }
          }
        }
        _ => {
          let e : Map[String, Json] = Map([])
          e["row"] = Json::number(row_num.to_double())
          e["sourceNo"] = Json::string(src_no)
          e["error"] = Json::string("金额格式无效")
          errors.push(Json::object(e))
        }
      }
    } else {
      // Orders CSV import
      if cols.length() < 7 {
        let e : Map[String, Json] = Map([])
        e["row"] = Json::number(row_num.to_double())
        e["error"] = Json::string("列数不足（需 source_no,order_no,customer_name,product_category,department,deal_date,gross_amount）")
        errors.push(Json::object(e))
        continue
      }
      let src_no = cols[0]
      let ord_no = cols[1]
      let cust = cols[2]
      let cat = if cols[3] == "" { "saas" } else { cols[3] }
      let dept = cols[4]
      let deal_dt = cols[5]
      let gross_opt = parse_decimal_to_cents(cols[6])
      let cost_raw = if cols.length() > 7 { cols[7] } else { "" }
      let has_cost = cost_raw != ""
      let cost_cents = match parse_decimal_to_cents(cost_raw) {
        Some(c) => c
        None => 0L
      }
      let tax_pct_raw = if cols.length() > 8 { cols[8] } else { "0" }
      let tax_bps : Int64 = match parse_decimal_to_cents(tax_pct_raw) {
        Some(v) => v // e.g. "6" -> 600 bps, "13" -> 1300 bps
        None => 0L
      }
      let owner_id : Int32 = if cols.length() > 9 && cols[9] != "" {
        @string.parse_int(cols[9]) catch { _ => 0 }
      } else {
        0
      }
      let owner_name = if cols.length() > 10 && cols[10] != "" {
        cols[10]
      } else if owner_id > 0 {
        "成员#\{owner_id}"
      } else {
        ""
      }
      let rc_amt_cents = if cols.length() > 11 && cols[11] != "" {
        parse_decimal_to_cents(cols[11]).unwrap_or(0L)
      } else {
        0L
      }
      match gross_opt {
        None => {
          let e : Map[String, Json] = Map([])
          e["row"] = Json::number(row_num.to_double())
          e["sourceNo"] = Json::string(src_no)
          e["error"] = Json::string("订单金额无效")
          errors.push(Json::object(e))
        }
        Some(gross) if gross <= 0L => {
          let e : Map[String, Json] = Map([])
          e["row"] = Json::number(row_num.to_double())
          e["sourceNo"] = Json::string(src_no)
          e["error"] = Json::string("订单金额必须大于 0")
          errors.push(Json::object(e))
        }
        Some(gross) => {
          let dup_stmt = prepare_stmt(
            self.conn,
            "SELECT id FROM sales_lines WHERE source_no = ?1",
          )
          bind_str(dup_stmt, 1, src_no)
          let is_dup = dup_stmt.step() catch { _ => false }
          dup_stmt.finalize() catch { _ => () }
          if is_dup {
            skipped_dup = skipped_dup + 1
            let p : Map[String, Json] = Map([])
            p["row"] = Json::number(row_num.to_double())
            p["sourceNo"] = Json::string(src_no)
            p["status"] = Json::string("duplicate_skipped")
            preview_rows.push(Json::object(p))
          } else {
            let is_exc = owner_id <= 0 || !has_cost
            if is_exc {
              exceptions = exceptions + 1
            }
            if !dry_run {
              let b : Map[String, Json] = Map([])
              b["sourceNo"] = Json::string(src_no)
              b["orderNo"] = Json::string(ord_no)
              b["customerName"] = Json::string(cust)
              b["productCategory"] = Json::string(cat)
              b["department"] = Json::string(dept)
              b["dealDate"] = Json::string(deal_dt)
              b["grossAmountCents"] = Json::number(gross.to_double())
              b["costCents"] = Json::number(cost_cents.to_double())
              b["hasCost"] = Json::boolean(has_cost)
              b["taxRateBps"] = Json::number(tax_bps.to_double())
              if owner_id > 0 {
                let sp : Map[String, Json] = Map([])
                sp["userId"] = Json::number(owner_id.to_double())
                sp["userName"] = Json::string(owner_name)
                sp["bps"] = Json::number(10000.0)
                b["splits"] = Json::array([Json::object(sp)])
              } else {
                b["splits"] = Json::array([])
              }
              if rc_amt_cents > 0L {
                b["initialReceiptCents"] = Json::number(rc_amt_cents.to_double())
              }
              let _ = self.create_sales_line(b, actor)
            }
            inserted = inserted + 1
            let p : Map[String, Json] = Map([])
            p["row"] = Json::number(row_num.to_double())
            p["sourceNo"] = Json::string(src_no)
            p["orderNo"] = Json::string(ord_no)
            p["grossAmountCents"] = Json::number(gross.to_double())
            p["status"] = Json::string(if is_exc { "exception" } else { "ready" })
            preview_rows.push(Json::object(p))
          }
        }
      }
    }
  }

  let res : Map[String, Json] = Map([])
  res["dryRun"] = Json::boolean(dry_run)
  res["importType"] = Json::string(import_type)
  res["totalRows"] = Json::number((rows.length() - 1).to_double())
  res["inserted"] = Json::number(inserted.to_double())
  res["skippedDuplicate"] = Json::number(skipped_dup.to_double())
  res["exceptions"] = Json::number(exceptions.to_double())
  res["errorCount"] = Json::number(errors.length().to_double())
  res["errors"] = Json::array(errors)
  res["preview"] = Json::array(preview_rows)
  Json::object(res)
}
