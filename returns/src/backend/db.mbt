///|
/// SQLite WAL persistence layer for Returns & RMA:
/// Schema, seed data (including Batch 10 ¥1,000->¥100 order & blocking-case showcases),
/// role bindings, audit logs, policies, orders & order_lines, CSV import, portal tokens/sessions, uploads.

///|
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
fn Store::begin_immediate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
}

///|
fn Store::commit_tx(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "COMMIT;")
}

///|
fn Store::rollback_tx(self : Store) -> Unit {
  exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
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
      #|CREATE TABLE IF NOT EXISTS audit_logs (
      #|  id TEXT PRIMARY KEY,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  action TEXT NOT NULL,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  before_state TEXT NOT NULL DEFAULT '',
      #|  after_state TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id, created_at);
      #|
      #|CREATE TABLE IF NOT EXISTS policies (
      #|  id TEXT PRIMARY KEY,
      #|  name TEXT NOT NULL,
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  is_active INTEGER NOT NULL DEFAULT 1,
      #|  channel TEXT NOT NULL DEFAULT 'all',
      #|  sku_pattern TEXT NOT NULL DEFAULT 'all',
      #|  category TEXT NOT NULL DEFAULT 'all',
      #|  return_window_days INTEGER NOT NULL DEFAULT 7,
      #|  exchange_window_days INTEGER NOT NULL DEFAULT 15,
      #|  non_returnable INTEGER NOT NULL DEFAULT 0,
      #|  require_gift_return INTEGER NOT NULL DEFAULT 1,
      #|  bundle_rule TEXT NOT NULL DEFAULT 'all_or_nothing',
      #|  require_serial INTEGER NOT NULL DEFAULT 0,
      #|  require_photo_evidence INTEGER NOT NULL DEFAULT 0,
      #|  shipping_payer TEXT NOT NULL DEFAULT 'quality_merchant',
      #|  max_shipping_refund_cents INTEGER NOT NULL DEFAULT 2000,
      #|  photo_retention_days INTEGER NOT NULL DEFAULT 90,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS orders (
      #|  id TEXT PRIMARY KEY,
      #|  order_no TEXT NOT NULL UNIQUE,
      #|  channel TEXT NOT NULL DEFAULT 'direct',
      #|  customer_name TEXT NOT NULL,
      #|  customer_contact TEXT NOT NULL DEFAULT '',
      #|  verify_code_hash TEXT NOT NULL,
      #|  verify_code_hint TEXT NOT NULL DEFAULT '',
      #|  invite_token_hash TEXT NOT NULL DEFAULT '',
      #|  invite_token_plain TEXT NOT NULL DEFAULT '',
      #|  invite_expires_at TEXT NOT NULL DEFAULT '',
      #|  invite_revoked INTEGER NOT NULL DEFAULT 0,
      #|  shipping_paid_cents INTEGER NOT NULL DEFAULT 0,
      #|  shipping_refunded_cents INTEGER NOT NULL DEFAULT 0,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  delivered_at TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'delivered',
      #|  warehouse_dept_id INTEGER NOT NULL DEFAULT 0,
      #|  warehouse_dept_name TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_orders_invite_hash ON orders(invite_token_hash);
      #|
      #|CREATE TABLE IF NOT EXISTS order_lines (
      #|  id TEXT PRIMARY KEY,
      #|  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      #|  order_no TEXT NOT NULL,
      #|  line_no INTEGER NOT NULL DEFAULT 1,
      #|  sku TEXT NOT NULL,
      #|  item_name TEXT NOT NULL,
      #|  variant TEXT NOT NULL DEFAULT '',
      #|  category TEXT NOT NULL DEFAULT 'general',
      #|  is_gift INTEGER NOT NULL DEFAULT 0,
      #|  bundle_group TEXT NOT NULL DEFAULT '',
      #|  serial_required INTEGER NOT NULL DEFAULT 0,
      #|  serial_numbers TEXT NOT NULL DEFAULT '',
      #|  fulfilled_qty INTEGER NOT NULL DEFAULT 1,
      #|  gross_cents INTEGER NOT NULL DEFAULT 0,
      #|  discount_cents INTEGER NOT NULL DEFAULT 0,
      #|  net_paid_cents INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_order_lines_order ON order_lines(order_id);
      #|
      #|CREATE TABLE IF NOT EXISTS rmas (
      #|  id TEXT PRIMARY KEY,
      #|  rma_no TEXT NOT NULL UNIQUE,
      #|  order_id TEXT NOT NULL REFERENCES orders(id),
      #|  order_no TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'pending_review',
      #|  request_type TEXT NOT NULL DEFAULT 'return_refund',
      #|  reason_code TEXT NOT NULL DEFAULT 'quality_defect',
      #|  reason_detail TEXT NOT NULL DEFAULT '',
      #|  exception_override INTEGER NOT NULL DEFAULT 0,
      #|  exception_reason TEXT NOT NULL DEFAULT '',
      #|  return_address TEXT NOT NULL DEFAULT '',
      #|  carrier TEXT NOT NULL DEFAULT '',
      #|  tracking_no TEXT NOT NULL DEFAULT '',
      #|  expected_parcel_count INTEGER NOT NULL DEFAULT 1,
      #|  assigned_to_id INTEGER NOT NULL DEFAULT 0,
      #|  assigned_to_name TEXT NOT NULL DEFAULT '',
      #|  warehouse_dept_id INTEGER NOT NULL DEFAULT 0,
      #|  warehouse_dept_name TEXT NOT NULL DEFAULT '',
      #|  internal_notes TEXT NOT NULL DEFAULT '',
      #|  customer_name TEXT NOT NULL DEFAULT '',
      #|  customer_contact TEXT NOT NULL DEFAULT '',
      #|  source TEXT NOT NULL DEFAULT 'staff',
      #|  reopen_count INTEGER NOT NULL DEFAULT 0,
      #|  reopen_reason TEXT NOT NULL DEFAULT '',
      #|  evidence_files TEXT NOT NULL DEFAULT '[]',
      #|  linked_task_id INTEGER NOT NULL DEFAULT 0,
      #|  linked_task_title TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_rmas_order ON rmas(order_id, status);
      #|CREATE INDEX IF NOT EXISTS idx_rmas_status ON rmas(status, created_at);
      #|
      #|CREATE TABLE IF NOT EXISTS rma_lines (
      #|  id TEXT PRIMARY KEY,
      #|  rma_id TEXT NOT NULL REFERENCES rmas(id) ON DELETE CASCADE,
      #|  order_line_id TEXT NOT NULL REFERENCES order_lines(id),
      #|  sku TEXT NOT NULL,
      #|  item_name TEXT NOT NULL,
      #|  variant TEXT NOT NULL DEFAULT '',
      #|  requested_qty INTEGER NOT NULL DEFAULT 1,
      #|  received_qty INTEGER NOT NULL DEFAULT 0,
      #|  inspected_qty INTEGER NOT NULL DEFAULT 0,
      #|  passed_qty INTEGER NOT NULL DEFAULT 0,
      #|  discrepancy_qty INTEGER NOT NULL DEFAULT 0,
      #|  remedy_type TEXT NOT NULL DEFAULT 'refund',
      #|  exchange_sku TEXT NOT NULL DEFAULT '',
      #|  exchange_variant TEXT NOT NULL DEFAULT '',
      #|  exchange_price_diff_cents INTEGER NOT NULL DEFAULT 0,
      #|  allocated_refund_cap_cents INTEGER NOT NULL DEFAULT 0,
      #|  refunded_cents INTEGER NOT NULL DEFAULT 0,
      #|  disposition TEXT NOT NULL DEFAULT 'pending',
      #|  remedy_locked_mode TEXT NOT NULL DEFAULT 'none',
      #|  serial_no TEXT NOT NULL DEFAULT '',
      #|  line_status TEXT NOT NULL DEFAULT 'open',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_rma_lines_rma ON rma_lines(rma_id);
      #|CREATE INDEX IF NOT EXISTS idx_rma_lines_order_line ON rma_lines(order_line_id);
      #|
      #|CREATE TABLE IF NOT EXISTS parcels (
      #|  id TEXT PRIMARY KEY,
      #|  rma_id TEXT NOT NULL DEFAULT '',
      #|  rma_no TEXT NOT NULL DEFAULT '',
      #|  parcel_no TEXT NOT NULL,
      #|  carrier TEXT NOT NULL DEFAULT '',
      #|  tracking_no TEXT NOT NULL DEFAULT '',
      #|  is_unauthorized INTEGER NOT NULL DEFAULT 0,
      #|  staging_status TEXT NOT NULL DEFAULT 'registered',
      #|  expected_qty INTEGER NOT NULL DEFAULT 1,
      #|  received_qty INTEGER NOT NULL DEFAULT 0,
      #|  scanned_by INTEGER NOT NULL DEFAULT 0,
      #|  scanned_by_name TEXT NOT NULL DEFAULT '',
      #|  received_at TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_parcels_rma ON parcels(rma_id);
      #|CREATE INDEX IF NOT EXISTS idx_parcels_tracking ON parcels(tracking_no);
      #|
      #|CREATE TABLE IF NOT EXISTS inspections (
      #|  id TEXT PRIMARY KEY,
      #|  rma_id TEXT NOT NULL REFERENCES rmas(id) ON DELETE CASCADE,
      #|  rma_no TEXT NOT NULL,
      #|  rma_line_id TEXT NOT NULL REFERENCES rma_lines(id) ON DELETE CASCADE,
      #|  sku TEXT NOT NULL,
      #|  item_name TEXT NOT NULL,
      #|  parcel_id TEXT NOT NULL DEFAULT '',
      #|  inspector_id INTEGER NOT NULL DEFAULT 0,
      #|  inspector_name TEXT NOT NULL DEFAULT '',
      #|  expected_qty INTEGER NOT NULL DEFAULT 0,
      #|  actual_qty INTEGER NOT NULL DEFAULT 0,
      #|  passed_qty INTEGER NOT NULL DEFAULT 0,
      #|  missing_qty INTEGER NOT NULL DEFAULT 0,
      #|  wrong_item_qty INTEGER NOT NULL DEFAULT 0,
      #|  damaged_qty INTEGER NOT NULL DEFAULT 0,
      #|  quarantine_bin TEXT NOT NULL DEFAULT '',
      #|  condition_grade TEXT NOT NULL DEFAULT 'good',
      #|  disposition TEXT NOT NULL DEFAULT 'restock',
      #|  reject_proof_note TEXT NOT NULL DEFAULT '',
      #|  reject_proof_files TEXT NOT NULL DEFAULT '[]',
      #|  qc_status TEXT NOT NULL DEFAULT 'normal',
      #|  qc_decision_note TEXT NOT NULL DEFAULT '',
      #|  qc_by INTEGER NOT NULL DEFAULT 0,
      #|  qc_by_name TEXT NOT NULL DEFAULT '',
      #|  qc_at TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_inspections_rma ON inspections(rma_id);
      #|
      #|CREATE TABLE IF NOT EXISTS remedies (
      #|  id TEXT PRIMARY KEY,
      #|  rma_id TEXT NOT NULL REFERENCES rmas(id) ON DELETE CASCADE,
      #|  rma_line_id TEXT NOT NULL REFERENCES rma_lines(id) ON DELETE CASCADE,
      #|  remedy_kind TEXT NOT NULL DEFAULT 'refund',
      #|  status TEXT NOT NULL DEFAULT 'planned',
      #|  qty INTEGER NOT NULL DEFAULT 1,
      #|  item_refund_cents INTEGER NOT NULL DEFAULT 0,
      #|  shipping_refund_cents INTEGER NOT NULL DEFAULT 0,
      #|  exchange_diff_cents INTEGER NOT NULL DEFAULT 0,
      #|  total_refund_cents INTEGER NOT NULL DEFAULT 0,
      #|  conversion_reason TEXT NOT NULL DEFAULT '',
      #|  replacement_sku TEXT NOT NULL DEFAULT '',
      #|  replacement_variant TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_remedies_rma ON remedies(rma_id);
      #|CREATE INDEX IF NOT EXISTS idx_remedies_line ON remedies(rma_line_id);
      #|
      #|CREATE TABLE IF NOT EXISTS refund_refs (
      #|  id TEXT PRIMARY KEY,
      #|  rma_id TEXT NOT NULL REFERENCES rmas(id) ON DELETE CASCADE,
      #|  rma_no TEXT NOT NULL,
      #|  rma_line_id TEXT NOT NULL DEFAULT '',
      #|  remedy_id TEXT NOT NULL DEFAULT '',
      #|  receipt_no TEXT NOT NULL UNIQUE,
      #|  channel TEXT NOT NULL DEFAULT 'original_payment',
      #|  item_amount_cents INTEGER NOT NULL DEFAULT 0,
      #|  shipping_amount_cents INTEGER NOT NULL DEFAULT 0,
      #|  total_amount_cents INTEGER NOT NULL DEFAULT 0,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  paid_at TEXT NOT NULL,
      #|  operator_id INTEGER NOT NULL DEFAULT 0,
      #|  operator_name TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_refund_refs_rma ON refund_refs(rma_id);
      #|
      #|CREATE TABLE IF NOT EXISTS replacement_shipments (
      #|  id TEXT PRIMARY KEY,
      #|  rma_id TEXT NOT NULL REFERENCES rmas(id) ON DELETE CASCADE,
      #|  rma_no TEXT NOT NULL,
      #|  rma_line_id TEXT NOT NULL REFERENCES rma_lines(id) ON DELETE CASCADE,
      #|  remedy_id TEXT NOT NULL DEFAULT '',
      #|  replacement_sku TEXT NOT NULL,
      #|  replacement_variant TEXT NOT NULL DEFAULT '',
      #|  qty INTEGER NOT NULL DEFAULT 1,
      #|  carrier TEXT NOT NULL DEFAULT '',
      #|  tracking_no TEXT NOT NULL DEFAULT '',
      #|  delivery_ref TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'pending_ship',
      #|  shipped_at TEXT NOT NULL DEFAULT '',
      #|  delivered_at TEXT NOT NULL DEFAULT '',
      #|  operator_id INTEGER NOT NULL DEFAULT 0,
      #|  operator_name TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_replacements_rma ON replacement_shipments(rma_id);
      #|CREATE INDEX IF NOT EXISTS idx_replacements_line ON replacement_shipments(rma_line_id);
      #|
      #|CREATE TABLE IF NOT EXISTS attachments (
      #|  id TEXT PRIMARY KEY,
      #|  owner_order_id TEXT NOT NULL DEFAULT '',
      #|  rma_id TEXT NOT NULL DEFAULT '',
      #|  filename TEXT NOT NULL,
      #|  mime TEXT NOT NULL,
      #|  size_bytes INTEGER NOT NULL DEFAULT 0,
      #|  stored_path TEXT NOT NULL,
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS portal_sessions (
      #|  token_hash TEXT PRIMARY KEY,
      #|  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      #|  source TEXT NOT NULL DEFAULT 'code',
      #|  expires_at_ms INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS idempotency_keys (
      #|  idem_key TEXT PRIMARY KEY,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
    ),
  )
}

///|
pub fn Store::get_setting(self : Store, key : String) -> String {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM app_settings WHERE key = ?1",
  ) catch {
    _ => return ""
  }
  bind_str(stmt, 1, key)
  let mut val = ""
  let ok = stmt.step() catch { _ => false }
  if ok {
    val = col_str(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  val
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let raw = self.get_setting("bot_config")
  if raw == "" {
    return { id: 0, name: DEFAULT_BOT_NAME, token: "" }
  }
  let parsed = @json.parse(raw) catch {
    _ => return { id: 0, name: DEFAULT_BOT_NAME, token: "" }
  }
  match parsed {
    Object(m) =>
      {
        id: json_int(m, "id", 0),
        name: json_str(m, "name", DEFAULT_BOT_NAME),
        token: json_str(m, "token", ""),
      }
    _ => { id: 0, name: DEFAULT_BOT_NAME, token: "" }
  }
}

///|
pub fn Store::save_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(cfg.id.to_double())
  m["name"] = Json::string(cfg.name)
  m["token"] = Json::string(cfg.token)
  self.set_setting("bot_config", Json::object(m).stringify())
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
    "INSERT INTO known_admins (userid, seen_at) VALUES (?1, ?2) ON CONFLICT(userid) DO UPDATE SET seen_at = excluded.seen_at",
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
  while (stmt.step() catch { _ => false }) {
    out.push(col_int(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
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
  bind_int(stmt, 1, userid)
  while (stmt.step() catch { _ => false }) {
    out.push(col_str(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::set_user_roles(
  self : Store,
  userid : Int32,
  roles : Array[String],
  actor_id : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let del = prepare_stmt(self.conn, "DELETE FROM role_bindings WHERE userid = ?1")
  bind_int(del, 1, userid)
  step_and_finalize(del)
  let now = @plugin_kit.now_iso()
  for r in roles {
    let role = r.trim().to_owned().to_lower()
    if role == "support" || role == "warehouse" || role == "finance" || role == "qc" {
      let ins = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO role_bindings (userid, role, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4)",
      )
      bind_int(ins, 1, userid)
      bind_str(ins, 2, role)
      bind_int(ins, 3, actor_id)
      bind_str(ins, 4, now)
      step_and_finalize(ins)
    }
  }
}

///|
pub fn Store::write_audit(
  self : Store,
  entity_type : String,
  entity_id : String,
  action : String,
  actor_id : Int32,
  actor_name : String,
  before_state : String,
  after_state : String,
  reason : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_id, actor_name, before_state, after_state, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, entity_type)
  bind_str(stmt, 3, entity_id)
  bind_str(stmt, 4, action)
  bind_int(stmt, 5, actor_id)
  bind_str(stmt, 6, actor_name)
  bind_str(stmt, 7, before_state)
  bind_str(stmt, 8, after_state)
  bind_str(stmt, 9, reason)
  bind_str(stmt, 10, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::list_audit_events(
  self : Store,
  entity_type : String,
  entity_id : String,
) -> Array[AuditEventRecord] {
  let out : Array[AuditEventRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, action, actor_id, actor_name, before_state, after_state, reason, created_at FROM audit_logs WHERE entity_type = ?1 AND entity_id = ?2 ORDER BY created_at ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, entity_type)
  bind_str(stmt, 2, entity_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      entity_type: col_str(stmt, 1),
      entity_id: col_str(stmt, 2),
      action: col_str(stmt, 3),
      actor_id: col_int(stmt, 4),
      actor_name: col_str(stmt, 5),
      before_state: col_str(stmt, 6),
      after_state: col_str(stmt, 7),
      reason: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::pending_badge_count_for_user(
  self : Store,
  _userid : Int32,
  is_staff : Bool,
) -> Int32 {
  if !is_staff {
    return 0
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM rmas WHERE status IN ('pending_review', 'received', 'inspecting', 'pending_refund', 'pending_replacement', 'disputed')",
  ) catch {
    _ => return 0
  }
  let mut cnt : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    cnt = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  cnt
}

///|
/// Seed realistic showcase data when the database is empty (unless RETURNS_SKIP_SEED=true).
/// Includes:
/// 1. Batch 10 integration order ORD-202612-1000 (¥1,000.00 -> return 1 unit ¥100.00)
/// 2. 3-unit quota conservation showcase ORD-202612-3003 (3 purchased, 1 settled, 1 in-flight, 1 eligible)
/// 3. Multi-parcel (2 packages) showcase ORD-202612-2002 + RMA-202612-0003 (1 of 2 arrived & inspected)
/// 4. Exchange out-of-stock showcase ORD-202612-4004 + RMA-202612-0004 (pending exchange ready for OOS conversion)
/// 5. Disputed missing/wrong item inspection & unauthorized arrival staging parcel
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let check = prepare_stmt(self.conn, "SELECT COUNT(*) FROM policies")
  let mut cnt : Int32 = 0
  if (check.step() catch { _ => false }) {
    cnt = col_int(check, 0)
  }
  check.finalize() catch { _ => () }
  if cnt > 0 {
    return
  }

  let now = @plugin_kit.now_iso()
  let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())

  // 1. Seed Policies
  exec_sql(
    self.conn,
    "INSERT INTO policies (id, name, version, is_active, channel, sku_pattern, category, return_window_days, exchange_window_days, non_returnable, require_gift_return, bundle_rule, require_serial, require_photo_evidence, shipping_payer, max_shipping_refund_cents, photo_retention_days, notes, created_at, updated_at) VALUES " +
    "('pol_std_7d', '标准7天无理由退货 / 15天换货', 1, 1, 'all', 'all', 'all', 7, 15, 0, 1, 'all_or_nothing', 0, 0, 'quality_merchant', 2000, 90, '全渠道默认售后政策：质量问题商家承担运费（上限¥20），非质量问题买家承担。', '\{now}', '\{now}'), " +
    "('pol_elec_sn', '3C 数码序列号核验政策', 1, 1, 'all', 'SKU-EL', 'electronics', 7, 30, 0, 1, 'all_or_nothing', 1, 1, 'quality_merchant', 3000, 180, '电子数码类退换必须登记设备序列号并上传开箱/故障凭证照片。', '\{now}', '\{now}'), " +
    "('pol_hygiene_no', '个人护理拆封不可退政策', 1, 1, 'all', 'SKU-HYG', 'consumables', 0, 0, 1, 0, 'all_or_nothing', 0, 1, 'customer', 0, 90, '个人护理与一次性耗材默认不可退换，特殊质量问题需客服主管填写理由特批。', '\{now}', '\{now}'), " +
    "('pol_b2b_30d', '大客户/渠道 30 天质保退换', 1, 1, 'b2b', 'all', 'all', 30, 45, 0, 1, 'partial_allowed', 0, 1, 'merchant', 5000, 180, 'B2B 渠道允许组合包拆分退换并延长至 30 天退货期。', '\{now}', '\{now}');",
  )

  // 2. Seed Orders & Order Lines
  let h1000 = hash_secret("881000")
  let inv1000 = "inv_demo_1000_batch10"
  let inv1000_h = hash_secret(inv1000)

  let h3003 = hash_secret("883003")
  let inv3003 = "inv_demo_3003_quota"
  let inv3003_h = hash_secret(inv3003)

  let h2002 = hash_secret("882002")
  let inv2002 = "inv_demo_2002_parcel"
  let inv2002_h = hash_secret(inv2002)

  let h4004 = hash_secret("884004")
  let inv4004 = "inv_demo_4004_exch"
  let inv4004_h = hash_secret(inv4004)

  exec_sql(
    self.conn,
    "INSERT INTO orders (id, order_no, channel, customer_name, customer_contact, verify_code_hash, verify_code_hint, invite_token_hash, invite_token_plain, invite_expires_at, invite_revoked, shipping_paid_cents, shipping_refunded_cents, currency, delivered_at, status, warehouse_dept_id, warehouse_dept_name, notes, created_at) VALUES " +
    "('ord_1000', 'ORD-202612-1000', 'direct', '林知夏', '138****1000', '\{h1000}', '****00', '\{inv1000_h}', '\{inv1000}', '2027-03-31', 0, 1500, 0, 'CNY', '\{today}', 'delivered', 101, '华东退换货总仓', '批次集成验收基准单：原订单实付¥1,000.00（10件×¥100），本次退1件¥100.00。', '\{now}'), " +
    "('ord_3003', 'ORD-202612-3003', 'marketplace', '陈思远', '139****3003', '\{h3003}', '****03', '\{inv3003_h}', '\{inv3003}', '2027-03-31', 0, 1200, 0, 'CNY', '\{today}', 'delivered', 101, '华东退换货总仓', '3件额度守恒与尾分分摊演示单：原购3件折后实付¥100.00（单件分摊33.33/33.33/33.34）。', '\{now}'), " +
    "('ord_2002', 'ORD-202612-2002', 'direct', '周明轩', '137****2002', '\{h2002}', '****02', '\{inv2002_h}', '\{inv2002}', '2027-03-31', 0, 2000, 0, 'CNY', '\{today}', 'delivered', 102, '华南质检仓', '多包裹（2包）分批收货演示单：两包先到一包仅支持部分退款。', '\{now}'), " +
    "('ord_4004', 'ORD-202612-4004', 'b2b', '苏婉清', '136****4004', '\{h4004}', '****04', '\{inv4004_h}', '\{inv4004}', '2027-03-31', 0, 0, 0, 'CNY', '\{today}', 'delivered', 101, '华东退换货总仓', '换货缺货改退演示单：原申请换发黑色 L 码，缺货时可安全转为退款且防双赔。', '\{now}');",
  )

  exec_sql(
    self.conn,
    "INSERT INTO order_lines (id, order_id, order_no, line_no, sku, item_name, variant, category, is_gift, bundle_group, serial_required, serial_numbers, fulfilled_qty, gross_cents, discount_cents, net_paid_cents, created_at) VALUES " +
    "('ol_1000_1', 'ord_1000', 'ORD-202612-1000', 1, 'SKU-PRO-100', '便携智能温控保温杯', '雾凇白 / 500ml', 'home', 0, '', 0, '', 10, 110000, 10000, 100000, '\{now}'), " +
    "('ol_3003_1', 'ord_3003', 'ORD-202612-3003', 1, 'SKU-EL-303', '磁吸快充数据线三件装', '编织灰 / 1.5m', 'electronics', 0, '', 0, '', 3, 12000, 2000, 10000, '\{now}'), " +
    "('ol_2002_1', 'ord_2002', 'ORD-202612-2002', 1, 'SKU-EL-201', '主动降噪无线耳机 Pro', '曜石黑', 'electronics', 0, '', 1, 'SN2026-A01,SN2026-A02', 2, 160000, 20000, 140000, '\{now}'), " +
    "('ol_2002_2', 'ord_2002', 'ORD-202612-2002', 2, 'SKU-GIFT-01', '定制耳机收纳硅胶套（赠品）', '透明', 'accessories', 1, '', 0, '', 1, 0, 0, 0, '\{now}'), " +
    "('ol_4004_1', 'ord_4004', 'ORD-202612-4004', 1, 'SKU-APP-404', '防风轻量冲锋衣', '炭黑 / M', 'apparel', 0, '', 0, '', 1, 68000, 8000, 60000, '\{now}');",
  )

  // 3. Seed RMAs
  // RMA-202612-0001: Batch 10 integration order — 1000元退100元 (pending_refund, already received & passed inspection!)
  // RMA-202612-0002A: ORD-202612-3003 settled 1 unit (completed)
  // RMA-202612-0002B: ORD-202612-3003 in-flight 1 unit (awaiting_return) -> leaves exactly 1 unit eligible!
  // RMA-202612-0003: ORD-202612-2002 multi-parcel (expected 2 parcels, 1 arrived & inspected, 1 still in transit -> partially_received!)
  // RMA-202612-0004: ORD-202612-4004 exchange RMA (inspected & passed -> pending_replacement, ready to ship or convert OOS to refund)
  exec_sql(
    self.conn,
    "INSERT INTO rmas (id, rma_no, order_id, order_no, status, request_type, reason_code, reason_detail, exception_override, exception_reason, return_address, carrier, tracking_no, expected_parcel_count, assigned_to_id, assigned_to_name, warehouse_dept_id, warehouse_dept_name, internal_notes, customer_name, customer_contact, source, reopen_count, reopen_reason, evidence_files, linked_task_id, linked_task_title, created_by, created_at, updated_at, version) VALUES " +
    "('rma_1000', 'RMA-202612-0001', 'ord_1000', 'ORD-202612-1000', 'pending_refund', 'return_refund', 'quality_defect', '杯盖密封圈轻微渗漏，申请退回1件', 0, '', '上海市闵行区申虹路88号 华东退换货总仓 收', '顺丰速运', 'SF1026120001', 1, 1, '客服主管', 101, '华东退换货总仓', '内部备注：批次集成验收单，验货完好已入报废隔离，待财务登记100元人工退款回执。', '林知夏', '138****1000', 'portal', 0, '', '[]', 0, '', 1, '\{now}', '\{now}', 2), " +
    "('rma_3003_a', 'RMA-202612-0002', 'ord_3003', 'ORD-202612-3003', 'completed', 'return_refund', 'no_longer_needed', '多买了一根，退回1件', 0, '', '上海市闵行区申虹路88号 华东退换货总仓 收', '中通快递', 'ZT30030001', 1, 1, '客服主管', 101, '华东退换货总仓', '已结案首件退货，分摊实退¥33.33。', '陈思远', '139****3003', 'staff', 0, '', '[]', 0, '', 1, '\{now}', '\{now}', 3), " +
    "('rma_3003_b', 'RMA-202612-0003', 'ord_3003', 'ORD-202612-3003', 'awaiting_return', 'return_refund', 'damaged_in_transit', '第二根接头松动，在途退回1件', 0, '', '上海市闵行区申虹路88号 华东退换货总仓 收', '中通快递', 'ZT30030002', 1, 1, '客服主管', 101, '华东退换货总仓', '在途1件，原订单3件当前仅剩1件可申请额度。', '陈思远', '139****3003', 'portal', 0, '', '[]', 0, '', 1, '\{now}', '\{now}', 1), " +
    "('rma_2002', 'RMA-202612-0004', 'ord_2002', 'ORD-202612-2002', 'partially_received', 'return_refund', 'quality_defect', '两副耳机分两个包裹寄回，第一包先到', 0, '', '深圳市宝安区航城大道66号 华南质检仓 收', '顺丰速运', 'SF20020001', 2, 1, '客服主管', 102, '华南质检仓', '两包先到1包，第二包尚在途中；服务端拦截整单退款，仅允许对已验1件做部分退款。', '周明轩', '137****2002', 'staff', 0, '', '[]', 0, '', 1, '\{now}', '\{now}', 2), " +
    "('rma_4004', 'RMA-202612-0005', 'ord_4004', 'ORD-202612-4004', 'pending_replacement', 'exchange', 'size_mismatch', 'M码偏小，申请换发 L 码', 0, '', '上海市闵行区申虹路88号 华东退换货总仓 收', '京东物流', 'JD40040001', 1, 1, '客服主管', 101, '华东退换货总仓', '仓检已通过可二次上架，当前 L 码库存紧张，如缺货可一键转退款（防双赔）。', '苏婉清', '136****4004', 'portal', 0, '', '[]', 0, '', 1, '\{now}', '\{now}', 2);",
  )

  // 4. Seed RMA Lines
  exec_sql(
    self.conn,
    "INSERT INTO rma_lines (id, rma_id, order_line_id, sku, item_name, variant, requested_qty, received_qty, inspected_qty, passed_qty, discrepancy_qty, remedy_type, exchange_sku, exchange_variant, exchange_price_diff_cents, allocated_refund_cap_cents, refunded_cents, disposition, remedy_locked_mode, serial_no, line_status, created_at, updated_at) VALUES " +
    "('rl_1000_1', 'rma_1000', 'ol_1000_1', 'SKU-PRO-100', '便携智能温控保温杯', '雾凇白 / 500ml', 1, 1, 1, 1, 0, 'refund', '', '', 0, 10000, 0, 'scrap', 'none', '', 'inspected', '\{now}', '\{now}'), " +
    "('rl_3003_a1', 'rma_3003_a', 'ol_3003_1', 'SKU-EL-303', '磁吸快充数据线三件装', '编织灰 / 1.5m', 1, 1, 1, 1, 0, 'refund', '', '', 0, 3333, 3333, 'restock', 'refund', '', 'settled', '\{now}', '\{now}'), " +
    "('rl_3003_b1', 'rma_3003_b', 'ol_3003_1', 'SKU-EL-303', '磁吸快充数据线三件装', '编织灰 / 1.5m', 1, 0, 0, 0, 0, 'refund', '', '', 0, 3333, 0, 'pending', 'none', '', 'open', '\{now}', '\{now}'), " +
    "('rl_2002_1', 'rma_2002', 'ol_2002_1', 'SKU-EL-201', '主动降噪无线耳机 Pro', '曜石黑', 2, 1, 1, 1, 0, 'refund', '', '', 0, 140000, 0, 'restock', 'none', 'SN2026-A01', 'inspected', '\{now}', '\{now}'), " +
    "('rl_4004_1', 'rma_4004', 'ol_4004_1', 'SKU-APP-404', '防风轻量冲锋衣', '炭黑 / M', 1, 1, 1, 1, 0, 'exchange', 'SKU-APP-404', '炭黑 / L', 0, 60000, 0, 'restock', 'none', '', 'inspected', '\{now}', '\{now}');",
  )

  // 5. Seed Parcels (including 2 parcels for rma_2002 where only 1 arrived + 1 unauthorized arrival staging parcel!)
  exec_sql(
    self.conn,
    "INSERT INTO parcels (id, rma_id, rma_no, parcel_no, carrier, tracking_no, is_unauthorized, staging_status, expected_qty, received_qty, scanned_by, scanned_by_name, received_at, notes, created_at) VALUES " +
    "('pcl_1000_1', 'rma_1000', 'RMA-202612-0001', 'PKG-0001-1', '顺丰速运', 'SF1026120001', 0, 'inspected', 1, 1, 1, '仓检员', '\{now}', '外箱完好，已扫码签收验货', '\{now}'), " +
    "('pcl_3003_a1', 'rma_3003_a', 'RMA-202612-0002', 'PKG-0002-1', '中通快递', 'ZT30030001', 0, 'inspected', 1, 1, 1, '仓检员', '\{now}', '已验完结案', '\{now}'), " +
    "('pcl_2002_1', 'rma_2002', 'RMA-202612-0004', 'PKG-0004-1', '顺丰速运', 'SF20020001', 0, 'inspected', 1, 1, 1, '仓检员', '\{now}', '第 1/2 包已到达并完成扫码验货（SN2026-A01）', '\{now}'), " +
    "('pcl_2002_2', 'rma_2002', 'RMA-202612-0004', 'PKG-0004-2', '顺丰速运', 'SF20020002', 0, 'registered', 1, 0, 0, '', '', '第 2/2 包仍在运输途中，未到达仓库', '\{now}'), " +
    "('pcl_4004_1', 'rma_4004', 'RMA-202612-0005', 'PKG-0005-1', '京东物流', 'JD40040001', 0, 'inspected', 1, 1, 1, '仓检员', '\{now}', '吊牌齐全，可二次上架', '\{now}'), " +
    "('pcl_unauth_1', '', '', 'UNAUTH-202612-01', '圆通速递', 'YT9988776655', 1, 'unmatched_staging', 1, 1, 1, '仓检员', '\{now}', '未授权来件暂存：箱内无 RMA 单号，疑似蓝牙音箱 1 台，暂存 B-04 隔离位。', '\{now}');",
  )

  // 6. Seed Inspections
  exec_sql(
    self.conn,
    "INSERT INTO inspections (id, rma_id, rma_no, rma_line_id, sku, item_name, parcel_id, inspector_id, inspector_name, expected_qty, actual_qty, passed_qty, missing_qty, wrong_item_qty, damaged_qty, quarantine_bin, condition_grade, disposition, reject_proof_note, reject_proof_files, qc_status, qc_decision_note, qc_by, qc_by_name, qc_at, notes, created_at) VALUES " +
    "('ins_1000_1', 'rma_1000', 'RMA-202612-0001', 'rl_1000_1', 'SKU-PRO-100', '便携智能温控保温杯', 'pcl_1000_1', 1, '仓检员', 1, 1, 1, 0, 0, 1, 'Q-SCRAP-01', 'damaged', 'scrap', '', '[]', 'normal', '', 0, '', '', '实测杯盖密封圈变形，确认质量问题，去向报废。', '\{now}'), " +
    "('ins_2002_1', 'rma_2002', 'RMA-202612-0004', 'rl_2002_1', 'SKU-EL-201', '主动降噪无线耳机 Pro', 'pcl_2002_1', 1, '仓检员', 1, 1, 1, 0, 0, 0, '', 'good', 'restock', '', '[]', 'normal', '', 0, '', '', '第1包实收1副，序列号一致，可二次销售入库。', '\{now}'), " +
    "('ins_4004_1', 'rma_4004', 'RMA-202612-0005', 'rl_4004_1', 'SKU-APP-404', '防风轻量冲锋衣', 'pcl_4004_1', 1, '仓检员', 1, 1, 1, 0, 0, 0, '', 'good', 'restock', '', '[]', 'normal', '', 0, '', '', '吊牌完好无污渍，准予换发。', '\{now}');",
  )

  // 7. Seed Remedies, Refund Receipt (for completed rma_3003_a), and Pending Replacement (for rma_4004)
  exec_sql(
    self.conn,
    "INSERT INTO remedies (id, rma_id, rma_line_id, remedy_kind, status, qty, item_refund_cents, shipping_refund_cents, exchange_diff_cents, total_refund_cents, conversion_reason, replacement_sku, replacement_variant, created_by, created_at, updated_at) VALUES " +
    "('rem_1000_1', 'rma_1000', 'rl_1000_1', 'refund', 'planned', 1, 10000, 0, 0, 10000, '', '', '', 1, '\{now}', '\{now}'), " +
    "('rem_3003_a1', 'rma_3003_a', 'rl_3003_a1', 'refund', 'executed', 1, 3333, 0, 0, 3333, '', '', '', 1, '\{now}', '\{now}'), " +
    "('rem_4004_1', 'rma_4004', 'rl_4004_1', 'exchange', 'planned', 1, 0, 0, 0, 0, '', 'SKU-APP-404', '炭黑 / L', 1, '\{now}', '\{now}');",
  )

  exec_sql(
    self.conn,
    "INSERT INTO refund_refs (id, rma_id, rma_no, rma_line_id, remedy_id, receipt_no, channel, item_amount_cents, shipping_amount_cents, total_amount_cents, currency, paid_at, operator_id, operator_name, note, created_at) VALUES " +
    "('ref_3003_a1', 'rma_3003_a', 'RMA-202612-0002', 'rl_3003_a1', 'rem_3003_a1', 'RF-202612-3003A', 'original_payment', 3333, 0, 3333, 'CNY', '\{today}', 1, '财务专员', '原路退回第1件分摊净额 ¥33.33', '\{now}');",
  )

  exec_sql(
    self.conn,
    "INSERT INTO replacement_shipments (id, rma_id, rma_no, rma_line_id, remedy_id, replacement_sku, replacement_variant, qty, carrier, tracking_no, delivery_ref, status, shipped_at, delivered_at, operator_id, operator_name, note, created_at) VALUES " +
    "('rep_4004_1', 'rma_4004', 'RMA-202612-0005', 'rl_4004_1', 'rem_4004_1', 'SKU-APP-404', '炭黑 / L', 1, '', '', '', 'pending_ship', '', '', 1, '客服主管', '等待仓库配货发运，如 L 码缺货可转退款', '\{now}');",
  )

  // 8. Seed initial audit events
  self.write_audit(
    "rma",
    "rma_1000",
    "created",
    1,
    "林知夏（自助）",
    "",
    "pending_review",
    "批次集成验收：1000元订单申请退回1件（¥100.00）",
  )
  self.write_audit(
    "rma",
    "rma_1000",
    "approved",
    1,
    "客服主管",
    "pending_review",
    "awaiting_return",
    "审核通过，生成 RMA-202612-0001",
  )
  self.write_audit(
    "rma",
    "rma_1000",
    "inspected",
    1,
    "仓检员",
    "received",
    "pending_refund",
    "仓检确认密封圈渗漏，转待退款 ¥100.00",
  )
}

///|
// ==================== Policies CRUD ====================

fn read_policy_row(stmt : @sqlite3.Statement) -> ReturnPolicy {
  {
    id: col_str(stmt, 0),
    name: col_str(stmt, 1),
    version: col_int(stmt, 2),
    is_active: col_bool(stmt, 3),
    channel: col_str(stmt, 4),
    sku_pattern: col_str(stmt, 5),
    category: col_str(stmt, 6),
    return_window_days: col_int(stmt, 7),
    exchange_window_days: col_int(stmt, 8),
    non_returnable: col_bool(stmt, 9),
    require_gift_return: col_bool(stmt, 10),
    bundle_rule: col_str(stmt, 11),
    require_serial: col_bool(stmt, 12),
    require_photo_evidence: col_bool(stmt, 13),
    shipping_payer: col_str(stmt, 14),
    max_shipping_refund_cents: col_i64(stmt, 15),
    photo_retention_days: col_int(stmt, 16),
    notes: col_str(stmt, 17),
    created_at: col_str(stmt, 18),
    updated_at: col_str(stmt, 19),
  }
}

///|
pub fn Store::list_policies(self : Store) -> Array[ReturnPolicy] {
  let out : Array[ReturnPolicy] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, version, is_active, channel, sku_pattern, category, return_window_days, exchange_window_days, non_returnable, require_gift_return, bundle_rule, require_serial, require_photo_evidence, shipping_payer, max_shipping_refund_cents, photo_retention_days, notes, created_at, updated_at FROM policies ORDER BY is_active DESC, created_at DESC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    out.push(read_policy_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::save_policy(
  self : Store,
  id_opt : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> ReturnPolicy raise @plugin_kit.ApiFail {
  let name = json_str(body, "name", "").trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("INVALID_POLICY", "政策名称不能为空")
  }
  let channel = json_str(body, "channel", "all").trim().to_owned()
  let sku_pattern = json_str(body, "skuPattern", "all").trim().to_owned()
  let category = json_str(body, "category", "all").trim().to_owned()
  let return_window_days = json_int(body, "returnWindowDays", 7)
  let exchange_window_days = json_int(body, "exchangeWindowDays", 15)
  let non_returnable = json_bool(body, "nonReturnable", false)
  let require_gift_return = json_bool(body, "requireGiftReturn", true)
  let bundle_rule = json_str(body, "bundleRule", "all_or_nothing")
  let require_serial = json_bool(body, "requireSerial", false)
  let require_photo_evidence = json_bool(body, "requirePhotoEvidence", false)
  let shipping_payer = json_str(body, "shippingPayer", "quality_merchant")
  let max_shipping_refund_cents = json_i64(body, "maxShippingRefundCents", 2000L)
  let photo_retention_days = json_int(body, "photoRetentionDays", 90)
  let is_active = json_bool(body, "isActive", true)
  let notes = json_str(body, "notes", "")
  let now = @plugin_kit.now_iso()

  let id = if id_opt.trim().to_owned() == "" {
    next_id("pol")
  } else {
    id_opt.trim().to_owned()
  }

  // Check if updating existing
  let check = prepare_stmt(self.conn, "SELECT version, created_at FROM policies WHERE id = ?1")
  bind_str(check, 1, id)
  let exists = check.step() catch { _ => false }
  let prev_ver = if exists { col_int(check, 0) } else { 0 }
  let created_at = if exists { col_str(check, 1) } else { now }
  check.finalize() catch { _ => () }

  let new_ver = if exists { prev_ver + 1 } else { 1 }

  if exists {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE policies SET name=?1, version=?2, is_active=?3, channel=?4, sku_pattern=?5, category=?6, return_window_days=?7, exchange_window_days=?8, non_returnable=?9, require_gift_return=?10, bundle_rule=?11, require_serial=?12, require_photo_evidence=?13, shipping_payer=?14, max_shipping_refund_cents=?15, photo_retention_days=?16, notes=?17, updated_at=?18 WHERE id=?19",
    )
    bind_str(stmt, 1, name)
    bind_int(stmt, 2, new_ver)
    bind_bool(stmt, 3, is_active)
    bind_str(stmt, 4, if channel == "" { "all" } else { channel })
    bind_str(stmt, 5, if sku_pattern == "" { "all" } else { sku_pattern })
    bind_str(stmt, 6, if category == "" { "all" } else { category })
    bind_int(stmt, 7, if return_window_days < 0 { 0 } else { return_window_days })
    bind_int(stmt, 8, if exchange_window_days < 0 { 0 } else { exchange_window_days })
    bind_bool(stmt, 9, non_returnable)
    bind_bool(stmt, 10, require_gift_return)
    bind_str(stmt, 11, bundle_rule)
    bind_bool(stmt, 12, require_serial)
    bind_bool(stmt, 13, require_photo_evidence)
    bind_str(stmt, 14, shipping_payer)
    bind_i64(stmt, 15, if max_shipping_refund_cents < 0L { 0L } else { max_shipping_refund_cents })
    bind_int(stmt, 16, if photo_retention_days < 7 { 7 } else { photo_retention_days })
    bind_str(stmt, 17, notes)
    bind_str(stmt, 18, now)
    bind_str(stmt, 19, id)
    step_and_finalize(stmt)
  } else {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO policies (id, name, version, is_active, channel, sku_pattern, category, return_window_days, exchange_window_days, non_returnable, require_gift_return, bundle_rule, require_serial, require_photo_evidence, shipping_payer, max_shipping_refund_cents, photo_retention_days, notes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)",
    )
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, name)
    bind_int(stmt, 3, new_ver)
    bind_bool(stmt, 4, is_active)
    bind_str(stmt, 5, if channel == "" { "all" } else { channel })
    bind_str(stmt, 6, if sku_pattern == "" { "all" } else { sku_pattern })
    bind_str(stmt, 7, if category == "" { "all" } else { category })
    bind_int(stmt, 8, if return_window_days < 0 { 0 } else { return_window_days })
    bind_int(stmt, 9, if exchange_window_days < 0 { 0 } else { exchange_window_days })
    bind_bool(stmt, 10, non_returnable)
    bind_bool(stmt, 11, require_gift_return)
    bind_str(stmt, 12, bundle_rule)
    bind_bool(stmt, 13, require_serial)
    bind_bool(stmt, 14, require_photo_evidence)
    bind_str(stmt, 15, shipping_payer)
    bind_i64(stmt, 16, if max_shipping_refund_cents < 0L { 0L } else { max_shipping_refund_cents })
    bind_int(stmt, 17, if photo_retention_days < 7 { 7 } else { photo_retention_days })
    bind_str(stmt, 18, notes)
    bind_str(stmt, 19, created_at)
    bind_str(stmt, 20, now)
    step_and_finalize(stmt)
  }

  self.write_audit(
    "policy",
    id,
    if exists { "updated" } else { "created" },
    actor.userid,
    actor.nickname,
    "v\{prev_ver}",
    "v\{new_ver}",
    name,
  )

  {
    id,
    name,
    version: new_ver,
    is_active,
    channel: if channel == "" { "all" } else { channel },
    sku_pattern: if sku_pattern == "" { "all" } else { sku_pattern },
    category: if category == "" { "all" } else { category },
    return_window_days: if return_window_days < 0 { 0 } else { return_window_days },
    exchange_window_days: if exchange_window_days < 0 { 0 } else { exchange_window_days },
    non_returnable,
    require_gift_return,
    bundle_rule,
    require_serial,
    require_photo_evidence,
    shipping_payer,
    max_shipping_refund_cents: if max_shipping_refund_cents < 0L { 0L } else { max_shipping_refund_cents },
    photo_retention_days: if photo_retention_days < 7 { 7 } else { photo_retention_days },
    notes,
    created_at,
    updated_at: now,
  }
}

///|
// ==================== Orders & Order Lines ====================

fn read_order_row(stmt : @sqlite3.Statement) -> OrderRecord {
  {
    id: col_str(stmt, 0),
    order_no: col_str(stmt, 1),
    channel: col_str(stmt, 2),
    customer_name: col_str(stmt, 3),
    customer_contact: col_str(stmt, 4),
    verify_code_hint: col_str(stmt, 5),
    invite_token: col_str(stmt, 6),
    invite_expires_at: col_str(stmt, 7),
    invite_revoked: col_bool(stmt, 8),
    shipping_paid_cents: col_i64(stmt, 9),
    shipping_refunded_cents: col_i64(stmt, 10),
    currency: col_str(stmt, 11),
    delivered_at: col_str(stmt, 12),
    status: col_str(stmt, 13),
    warehouse_dept_id: col_int(stmt, 14),
    warehouse_dept_name: col_str(stmt, 15),
    notes: col_str(stmt, 16),
    created_at: col_str(stmt, 17),
  }
}

///|
pub fn Store::get_order_by_id(self : Store, id : String) -> OrderRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, order_no, channel, customer_name, customer_contact, verify_code_hint, invite_token_plain, invite_expires_at, invite_revoked, shipping_paid_cents, shipping_refunded_cents, currency, delivered_at, status, warehouse_dept_id, warehouse_dept_name, notes, created_at FROM orders WHERE id = ?1 OR order_no = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_order_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
/// Compute settled_qty, in_flight_qty, refunded_cents for a given order_line_id.
pub fn Store::get_order_line_usage(
  self : Store,
  order_line_id : String,
) -> (Int32, Int32, Int64) {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(CASE WHEN r.status = 'completed' AND rl.line_status NOT IN ('rejected','cancelled') THEN rl.requested_qty ELSE 0 END), 0), " +
    "COALESCE(SUM(CASE WHEN r.status IN ('pending_review','awaiting_return','partially_received','received','inspecting','pending_refund','pending_replacement','disputed') AND rl.line_status NOT IN ('rejected','cancelled') THEN rl.requested_qty ELSE 0 END), 0), " +
    "COALESCE(SUM(rl.refunded_cents), 0) " +
    "FROM rma_lines rl JOIN rmas r ON r.id = rl.rma_id WHERE rl.order_line_id = ?1",
  ) catch {
    _ => return (0, 0, 0L)
  }
  bind_str(stmt, 1, order_line_id)
  let mut settled : Int32 = 0
  let mut in_flight : Int32 = 0
  let mut refunded : Int64 = 0L
  if (stmt.step() catch { _ => false }) {
    settled = col_int(stmt, 0)
    in_flight = col_int(stmt, 1)
    refunded = col_i64(stmt, 2)
  }
  stmt.finalize() catch { _ => () }
  (settled, in_flight, refunded)
}

///|
pub fn Store::list_order_lines(
  self : Store,
  order_id : String,
) -> Array[OrderLineRecord] {
  let raw_rows : Array[OrderLineRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, order_id, order_no, line_no, sku, item_name, variant, category, is_gift, bundle_group, serial_required, serial_numbers, fulfilled_qty, gross_cents, discount_cents, net_paid_cents, created_at FROM order_lines WHERE order_id = ?1 ORDER BY line_no ASC, id ASC",
  ) catch {
    _ => return raw_rows
  }
  bind_str(stmt, 1, order_id)
  while (stmt.step() catch { _ => false }) {
    raw_rows.push({
      id: col_str(stmt, 0),
      order_id: col_str(stmt, 1),
      order_no: col_str(stmt, 2),
      line_no: col_int(stmt, 3),
      sku: col_str(stmt, 4),
      item_name: col_str(stmt, 5),
      variant: col_str(stmt, 6),
      category: col_str(stmt, 7),
      is_gift: col_bool(stmt, 8),
      bundle_group: col_str(stmt, 9),
      serial_required: col_bool(stmt, 10),
      serial_numbers: col_str(stmt, 11),
      fulfilled_qty: col_int(stmt, 12),
      gross_cents: col_i64(stmt, 13),
      discount_cents: col_i64(stmt, 14),
      net_paid_cents: col_i64(stmt, 15),
      settled_qty: 0,
      in_flight_qty: 0,
      eligible_qty: 0,
      refunded_cents: 0L,
      remaining_refund_cap_cents: 0L,
      created_at: col_str(stmt, 16),
    })
  }
  stmt.finalize() catch { _ => () }

  let out : Array[OrderLineRecord] = []
  for row in raw_rows {
    let (settled, in_flight, refunded) = self.get_order_line_usage(row.id)
    let eligible_raw = row.fulfilled_qty - settled - in_flight
    let eligible = if eligible_raw < 0 { 0 } else { eligible_raw }
    let rem_cap_raw = row.net_paid_cents - refunded
    let rem_cap = if rem_cap_raw < 0L { 0L } else { rem_cap_raw }
    out.push({
      ..row,
      settled_qty: settled,
      in_flight_qty: in_flight,
      eligible_qty: eligible,
      refunded_cents: refunded,
      remaining_refund_cap_cents: rem_cap,
    })
  }
  out
}

///|
pub fn Store::get_order_line_by_id(
  self : Store,
  order_line_id : String,
) -> OrderLineRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, order_id, order_no, line_no, sku, item_name, variant, category, is_gift, bundle_group, serial_required, serial_numbers, fulfilled_qty, gross_cents, discount_cents, net_paid_cents, created_at FROM order_lines WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, order_line_id)
  let base : OrderLineRecord? = if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      order_id: col_str(stmt, 1),
      order_no: col_str(stmt, 2),
      line_no: col_int(stmt, 3),
      sku: col_str(stmt, 4),
      item_name: col_str(stmt, 5),
      variant: col_str(stmt, 6),
      category: col_str(stmt, 7),
      is_gift: col_bool(stmt, 8),
      bundle_group: col_str(stmt, 9),
      serial_required: col_bool(stmt, 10),
      serial_numbers: col_str(stmt, 11),
      fulfilled_qty: col_int(stmt, 12),
      gross_cents: col_i64(stmt, 13),
      discount_cents: col_i64(stmt, 14),
      net_paid_cents: col_i64(stmt, 15),
      settled_qty: 0,
      in_flight_qty: 0,
      eligible_qty: 0,
      refunded_cents: 0L,
      remaining_refund_cap_cents: 0L,
      created_at: col_str(stmt, 16),
    })
  } else {
    None
  }
  stmt.finalize() catch { _ => () }

  match base {
    None => None
    Some(row) => {
      let (settled, in_flight, refunded) = self.get_order_line_usage(row.id)
      let eligible_raw = row.fulfilled_qty - settled - in_flight
      let eligible = if eligible_raw < 0 { 0 } else { eligible_raw }
      let rem_cap_raw = row.net_paid_cents - refunded
      let rem_cap = if rem_cap_raw < 0L { 0L } else { rem_cap_raw }
      Some({
        ..row,
        settled_qty: settled,
        in_flight_qty: in_flight,
        eligible_qty: eligible,
        refunded_cents: refunded,
        remaining_refund_cap_cents: rem_cap,
      })
    }
  }
}

///|
pub fn Store::list_orders_with_lines(
  self : Store,
  query_str~ : String = "",
) -> Array[(OrderRecord, Array[OrderLineRecord])] {
  let orders : Array[OrderRecord] = []
  let q = query_str.trim().to_owned()
  let stmt = if q == "" {
    prepare_stmt(
      self.conn,
      "SELECT id, order_no, channel, customer_name, customer_contact, verify_code_hint, invite_token_plain, invite_expires_at, invite_revoked, shipping_paid_cents, shipping_refunded_cents, currency, delivered_at, status, warehouse_dept_id, warehouse_dept_name, notes, created_at FROM orders ORDER BY created_at DESC",
    ) catch {
      _ => return []
    }
  } else {
    let s = prepare_stmt(
      self.conn,
      "SELECT id, order_no, channel, customer_name, customer_contact, verify_code_hint, invite_token_plain, invite_expires_at, invite_revoked, shipping_paid_cents, shipping_refunded_cents, currency, delivered_at, status, warehouse_dept_id, warehouse_dept_name, notes, created_at FROM orders WHERE order_no LIKE ?1 OR customer_name LIKE ?1 ORDER BY created_at DESC",
    ) catch {
      _ => return []
    }
    bind_str(s, 1, "%\{q}%")
    s
  }
  while (stmt.step() catch { _ => false }) {
    orders.push(read_order_row(stmt))
  }
  stmt.finalize() catch { _ => () }

  let out : Array[(OrderRecord, Array[OrderLineRecord])] = []
  for ord in orders {
    let lines = self.list_order_lines(ord.id)
    out.push((ord, lines))
  }
  out
}

///|
/// Import order/shipment history CSV (UTF-8 BOM supported).
/// Columns:
/// order_no,channel,customer_name,customer_contact,verify_code,delivered_at,shipping_paid_yuan,order_discount_yuan,sku,item_name,variant,category,fulfilled_qty,gross_yuan,is_gift,bundle_group,serial_required
pub fn Store::import_orders_csv(
  self : Store,
  csv_text : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let rows = parse_csv_rows(csv_text)
  if rows.length() < 2 {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "CSV 至少包含表头与 1 行订单数据")
  }
  if rows.length() > 10001 {
    raise @plugin_kit.BadRequest("CSV_TOO_LARGE", "单次导入最多支持 10,000 行，请拆分文件")
  }

  let header = rows[0].map(fn(h) { h.trim().to_owned().to_lower() })
  fn col_idx(names : Array[String]) -> Int {
    for n in names {
      for i in 0..<header.length() {
        if header[i] == n {
          return i
        }
      }
    }
    -1
  }

  let idx_order = col_idx(["order_no", "orderno", "订单号"])
  let idx_channel = col_idx(["channel", "渠道"])
  let idx_cust = col_idx(["customer_name", "customer", "客户姓名"])
  let idx_contact = col_idx(["customer_contact", "contact", "联系方式"])
  let idx_vcode = col_idx(["verify_code", "verifycode", "验证码"])
  let idx_deliv = col_idx(["delivered_at", "签收日期"])
  let idx_ship = col_idx(["shipping_paid_yuan", "shipping_yuan", "运费"])
  let idx_disc = col_idx(["order_discount_yuan", "discount_yuan", "整单优惠"])
  let idx_sku = col_idx(["sku", "商品编码"])
  let idx_name = col_idx(["item_name", "商品名称"])
  let idx_var = col_idx(["variant", "规格"])
  let idx_cat = col_idx(["category", "品类"])
  let idx_qty = col_idx(["fulfilled_qty", "qty", "数量"])
  let idx_gross = col_idx(["gross_yuan", "amount_yuan", "行金额"])
  let idx_gift = col_idx(["is_gift", "赠品"])
  let idx_bundle = col_idx(["bundle_group", "组合包"])
  let idx_serial = col_idx(["serial_required", "序列号要求"])

  if idx_order < 0 || idx_sku < 0 || idx_name < 0 {
    raise @plugin_kit.BadRequest(
      "INVALID_CSV_HEADER",
      "CSV 缺少必填列：order_no、sku、item_name",
    )
  }

  fn get_cell(row : Array[String], idx : Int) -> String {
    if idx >= 0 && idx < row.length() {
      row[idx].trim().to_owned()
    } else {
      ""
    }
  }

  // Group rows by order_no to apply order-level discount allocation in integer cents
  let grouped : Map[String, Array[(Int, Array[String])]] = Map([])
  let order_keys : Array[String] = []
  let errors : Array[Json] = []

  for r_idx in 1..<rows.length() {
    let row = rows[r_idx]
    let order_no = get_cell(row, idx_order)
    let sku = get_cell(row, idx_sku)
    let item_name = get_cell(row, idx_name)
    if order_no == "" || sku == "" || item_name == "" {
      let em : Map[String, Json] = Map([])
      em["row"] = Json::number((r_idx + 1).to_double())
      em["error"] = Json::string("order_no / sku / item_name 为必填项")
      errors.push(Json::object(em))
      continue
    }
    match grouped.get(order_no) {
      Some(arr) => arr.push((r_idx + 1, row))
      None => {
        order_keys.push(order_no)
        grouped[order_no] = [(r_idx + 1, row)]
      }
    }
  }

  let now = @plugin_kit.now_iso()
  let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let mut imported_orders : Int32 = 0
  let mut imported_lines : Int32 = 0
  let mut skipped_orders : Int32 = 0

  self.begin_immediate()
  try {
    for order_no in order_keys {
      let existing = self.get_order_by_id(order_no)
      if existing is Some(_) {
        skipped_orders = skipped_orders + 1
        continue
      }
      let items = match grouped.get(order_no) {
        Some(a) => a
        None => continue
      }
      let first_row = items[0].1
      let channel = {
        let v = get_cell(first_row, idx_channel)
        if v == "" { "direct" } else { v }
      }
      let cust = {
        let v = get_cell(first_row, idx_cust)
        if v == "" { "客户" } else { v }
      }
      let contact = get_cell(first_row, idx_contact)
      let vcode_raw = {
        let v = get_cell(first_row, idx_vcode)
        if v == "" { "123456" } else { v }
      }
      let vcode_hash = hash_secret(vcode_raw)
      let vcode_hint = if vcode_raw.length() >= 2 {
        "****" + vcode_raw[vcode_raw.length() - 2:].to_owned()
      } else {
        "****"
      }
      let delivered_at = {
        let v = get_cell(first_row, idx_deliv)
        if v == "" { today } else { v }
      }
      let shipping_paid_cents = parse_yuan_to_cents(get_cell(first_row, idx_ship))
      let order_discount_cents = parse_yuan_to_cents(get_cell(first_row, idx_disc))

      let gross_list : Array[Int64] = []
      for pair in items {
        gross_list.push(parse_yuan_to_cents(get_cell(pair.1, idx_gross)))
      }
      let disc_alloc = allocate_discount_cents(order_discount_cents, gross_list)

      let order_id = next_id("ord")
      let ord_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO orders (id, order_no, channel, customer_name, customer_contact, verify_code_hash, verify_code_hint, invite_token_hash, invite_token_plain, invite_expires_at, invite_revoked, shipping_paid_cents, shipping_refunded_cents, currency, delivered_at, status, warehouse_dept_id, warehouse_dept_name, notes, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,'','','',0,?8,0,'CNY',?9,'delivered',0,'','CSV 批量导入',?10)",
      )
      bind_str(ord_stmt, 1, order_id)
      bind_str(ord_stmt, 2, order_no)
      bind_str(ord_stmt, 3, channel)
      bind_str(ord_stmt, 4, cust)
      bind_str(ord_stmt, 5, contact)
      bind_str(ord_stmt, 6, vcode_hash)
      bind_str(ord_stmt, 7, vcode_hint)
      bind_i64(ord_stmt, 8, if shipping_paid_cents < 0L { 0L } else { shipping_paid_cents })
      bind_str(ord_stmt, 9, delivered_at)
      bind_str(ord_stmt, 10, now)
      step_and_finalize(ord_stmt)
      imported_orders = imported_orders + 1

      for i in 0..<items.length() {
        let row = items[i].1
        let sku = get_cell(row, idx_sku)
        let item_name = get_cell(row, idx_name)
        let variant = get_cell(row, idx_var)
        let category = {
          let v = get_cell(row, idx_cat)
          if v == "" { "general" } else { v }
        }
        let qty_parsed = @string.parse_int(get_cell(row, idx_qty)) catch {
          _ => 1
        }
        let qty = if qty_parsed <= 0 { 1 } else { qty_parsed }
        let gross = gross_list[i]
        let disc = disc_alloc[i]
        let net = if gross - disc < 0L { 0L } else { gross - disc }
        let is_gift_s = get_cell(row, idx_gift).to_lower()
        let is_gift = is_gift_s == "true" || is_gift_s == "1" || is_gift_s == "yes" || is_gift_s == "是"
        let bundle_group = get_cell(row, idx_bundle)
        let ser_s = get_cell(row, idx_serial).to_lower()
        let serial_required = ser_s == "true" || ser_s == "1" || ser_s == "yes" || ser_s == "是"

        let line_stmt = prepare_stmt(
          self.conn,
          "INSERT INTO order_lines (id, order_id, order_no, line_no, sku, item_name, variant, category, is_gift, bundle_group, serial_required, serial_numbers, fulfilled_qty, gross_cents, discount_cents, net_paid_cents, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'',?12,?13,?14,?15,?16)",
        )
        bind_str(line_stmt, 1, next_id("ol"))
        bind_str(line_stmt, 2, order_id)
        bind_str(line_stmt, 3, order_no)
        bind_int(line_stmt, 4, i + 1)
        bind_str(line_stmt, 5, sku)
        bind_str(line_stmt, 6, item_name)
        bind_str(line_stmt, 7, variant)
        bind_str(line_stmt, 8, category)
        bind_bool(line_stmt, 9, is_gift)
        bind_str(line_stmt, 10, bundle_group)
        bind_bool(line_stmt, 11, serial_required)
        bind_int(line_stmt, 12, qty)
        bind_i64(line_stmt, 13, gross)
        bind_i64(line_stmt, 14, disc)
        bind_i64(line_stmt, 15, net)
        bind_str(line_stmt, 16, now)
        step_and_finalize(line_stmt)
        imported_lines = imported_lines + 1
      }
    }

    self.write_audit(
      "order_import",
      next_id("imp"),
      "imported",
      actor.userid,
      actor.nickname,
      "",
      "orders=\{imported_orders},lines=\{imported_lines},skipped=\{skipped_orders}",
      "CSV 订单历史导入",
    )
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }

  let res : Map[String, Json] = Map([])
  res["importedOrders"] = Json::number(imported_orders.to_double())
  res["importedLines"] = Json::number(imported_lines.to_double())
  res["skippedOrders"] = Json::number(skipped_orders.to_double())
  res["errors"] = Json::array(errors)
  Json::object(res)
}

///|
// ==================== Public Portal Invite Links & Sessions ====================

///|
pub fn Store::issue_order_invite(
  self : Store,
  order_id : String,
  token_plain : String,
  expires_at : String,
  actor : AuthUser,
) -> OrderRecord raise @plugin_kit.ApiFail {
  let ord = match self.get_order_by_id(order_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("订单不存在")
  }
  let hash = hash_secret(token_plain)
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE orders SET invite_token_hash=?1, invite_token_plain=?2, invite_expires_at=?3, invite_revoked=0 WHERE id=?4",
  )
  bind_str(stmt, 1, hash)
  bind_str(stmt, 2, token_plain)
  bind_str(stmt, 3, expires_at)
  bind_str(stmt, 4, ord.id)
  step_and_finalize(stmt)
  self.write_audit(
    "order",
    ord.id,
    "invite_issued",
    actor.userid,
    actor.nickname,
    "",
    "active",
    "签发客户自助退换邀请链接",
  )
  match self.get_order_by_id(ord.id) {
    Some(u) => u
    None => ord
  }
}

///|
pub fn Store::revoke_order_invite(
  self : Store,
  order_id : String,
  actor : AuthUser,
) -> OrderRecord raise @plugin_kit.ApiFail {
  let ord = match self.get_order_by_id(order_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("订单不存在")
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE orders SET invite_revoked=1, invite_token_hash='', invite_token_plain='' WHERE id=?1",
  )
  bind_str(stmt, 1, ord.id)
  step_and_finalize(stmt)
  // Also invalidate any active portal sessions derived from this order's invite
  let del_s = prepare_stmt(
    self.conn,
    "DELETE FROM portal_sessions WHERE order_id=?1 AND source='invite'",
  )
  bind_str(del_s, 1, ord.id)
  step_and_finalize(del_s)

  self.write_audit(
    "order",
    ord.id,
    "invite_revoked",
    actor.userid,
    actor.nickname,
    "active",
    "revoked",
    "撤销客户自助退换邀请链接",
  )
  match self.get_order_by_id(ord.id) {
    Some(u) => u
    None => ord
  }
}

///|
/// Verify order_no + independent verification code (STRICTLY forbids order_no-only lookup!).
pub fn Store::verify_order_lookup(
  self : Store,
  order_no : String,
  verify_code : String,
) -> OrderRecord raise @plugin_kit.ApiFail {
  let ono = order_no.trim().to_owned()
  let vc = verify_code.trim().to_owned()
  if ono == "" || vc == "" {
    raise @plugin_kit.Unauthorized("请提供完整的订单号与独立验证码")
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, verify_code_hash FROM orders WHERE order_no = ?1",
  )
  bind_str(stmt, 1, ono)
  let found = stmt.step() catch { _ => false }
  let order_id = if found { col_str(stmt, 0) } else { "" }
  let stored_hash = if found { col_str(stmt, 1) } else { "" }
  stmt.finalize() catch { _ => () }

  if !found || stored_hash == "" {
    raise @plugin_kit.Unauthorized("订单号或验证码无效")
  }
  let cand_hash = hash_secret(vc)
  if !@plugin_kit.constant_time_eq_str(stored_hash, cand_hash) {
    raise @plugin_kit.Unauthorized("订单号或验证码无效")
  }
  match self.get_order_by_id(order_id) {
    Some(o) => o
    None => raise @plugin_kit.Unauthorized("订单号或验证码无效")
  }
}

///|
/// Verify a high-entropy invite token (rejects revoked/expired with uniform neutral error).
pub fn Store::verify_invite_token(
  self : Store,
  token_plain : String,
) -> OrderRecord raise @plugin_kit.ApiFail {
  let tok = token_plain.trim().to_owned()
  if tok == "" {
    raise @plugin_kit.Unauthorized("邀请链接无效或已失效")
  }
  let th = hash_secret(tok)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, invite_revoked, invite_expires_at FROM orders WHERE invite_token_hash = ?1",
  )
  bind_str(stmt, 1, th)
  let found = stmt.step() catch { _ => false }
  let oid = if found { col_str(stmt, 0) } else { "" }
  let revoked = if found { col_bool(stmt, 1) } else { true }
  let exp = if found { col_str(stmt, 2) } else { "" }
  stmt.finalize() catch { _ => () }

  if !found || revoked {
    raise @plugin_kit.Unauthorized("邀请链接无效或已失效")
  }
  if exp != "" {
    let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
    if days_between_ymd(today, exp) < 0 {
      raise @plugin_kit.Unauthorized("邀请链接无效或已失效")
    }
  }
  match self.get_order_by_id(oid) {
    Some(o) => o
    None => raise @plugin_kit.Unauthorized("邀请链接无效或已失效")
  }
}

///|
pub fn Store::create_portal_session(
  self : Store,
  order_id : String,
  session_token_plain : String,
  source : String,
  ttl_ms~ : Int64 = 7_200_000L, // 2 hours
) -> Unit raise @plugin_kit.ApiFail {
  let th = hash_secret(session_token_plain)
  let exp = @plugin_kit.now_ms() + ttl_ms
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO portal_sessions (token_hash, order_id, source, expires_at_ms, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
  )
  bind_str(stmt, 1, th)
  bind_str(stmt, 2, order_id)
  bind_str(stmt, 3, source)
  bind_i64(stmt, 4, exp)
  bind_str(stmt, 5, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::resolve_portal_session(
  self : Store,
  session_token_plain : String,
) -> OrderRecord raise @plugin_kit.ApiFail {
  let tok = session_token_plain.trim().to_owned()
  if tok == "" {
    raise @plugin_kit.Unauthorized("会话无效或已过期，请重新验证订单")
  }
  let th = hash_secret(tok)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT order_id, source, expires_at_ms FROM portal_sessions WHERE token_hash = ?1",
  )
  bind_str(stmt, 1, th)
  let found = stmt.step() catch { _ => false }
  let oid = if found { col_str(stmt, 0) } else { "" }
  let src = if found { col_str(stmt, 1) } else { "" }
  let exp = if found { col_i64(stmt, 2) } else { 0L }
  stmt.finalize() catch { _ => () }

  if !found || exp < @plugin_kit.now_ms() {
    raise @plugin_kit.Unauthorized("会话无效或已过期，请重新验证订单")
  }
  match self.get_order_by_id(oid) {
    Some(o) => {
      if src == "invite" && o.invite_revoked {
        raise @plugin_kit.Unauthorized("会话无效或已过期，请重新验证订单")
      }
      o
    }
    None => raise @plugin_kit.Unauthorized("会话无效或已过期，请重新验证订单")
  }
}

///|
pub fn Store::save_attachment_meta(
  self : Store,
  id : String,
  owner_order_id : String,
  rma_id : String,
  filename : String,
  mime : String,
  size_bytes : Int32,
  stored_path : String,
  uploaded_by : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO attachments (id, owner_order_id, rma_id, filename, mime, size_bytes, stored_path, uploaded_by, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, owner_order_id)
  bind_str(stmt, 3, rma_id)
  bind_str(stmt, 4, filename)
  bind_str(stmt, 5, mime)
  bind_int(stmt, 6, size_bytes)
  bind_str(stmt, 7, stored_path)
  bind_int(stmt, 8, uploaded_by)
  bind_str(stmt, 9, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::get_attachment_meta(
  self : Store,
  id : String,
) -> (String, String, String, String)? {
  // returns (owner_order_id, filename, mime, stored_path)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT owner_order_id, filename, mime, stored_path FROM attachments WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let res = if (stmt.step() catch { _ => false }) {
    Some(
      (
        col_str(stmt, 0),
        col_str(stmt, 1),
        col_str(stmt, 2),
        col_str(stmt, 3),
      ),
    )
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}
