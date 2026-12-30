///|
/// SQLite WAL persistence layer for Item Rental:
/// Schema initialization, query helpers, and realistic rental pool seed data.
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
      raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch {
    e =>
      raise @plugin_kit.Internal("SQL finalize failed: \{@debug.to_string(e)}")
  }
}

///|
fn finish_stmt(stmt : @sqlite3.Statement) -> Unit {
  stmt.finalize() catch { _ => () }
}

///|
fn scalar_i64(
  conn : @sqlite3.Connection,
  sql : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, sql)
  let mut out = 0L
  try {
    if stmt.step() {
      out = col_i64(stmt, 0)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL scalar failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::open(
  path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 8000;",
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
  let schema =
    #|CREATE TABLE IF NOT EXISTS meta_kv (
    #|  k TEXT PRIMARY KEY,
    #|  v TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS depots (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  address TEXT NOT NULL DEFAULT '',
    #|  group_dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  allowed_dept_ids TEXT NOT NULL DEFAULT '[]',
    #|  allowed_user_ids TEXT NOT NULL DEFAULT '[]',
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1
    #|);
    #|CREATE TABLE IF NOT EXISTS rate_versions (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  rental_type TEXT NOT NULL DEFAULT 'internal_free',
    #|  billing_mode TEXT NOT NULL DEFAULT 'rolling_24h',
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  hourly_rate_cents INTEGER NOT NULL DEFAULT 0,
    #|  daily_rate_cents INTEGER NOT NULL DEFAULT 0,
    #|  tier_3day_rate_cents INTEGER NOT NULL DEFAULT 0,
    #|  tier_7day_rate_cents INTEGER NOT NULL DEFAULT 0,
    #|  grace_minutes INTEGER NOT NULL DEFAULT 30,
    #|  deposit_cents INTEGER NOT NULL DEFAULT 0,
    #|  free_deposit_exempt INTEGER NOT NULL DEFAULT 1,
    #|  version_no INTEGER NOT NULL DEFAULT 1,
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS pools (
    #|  id TEXT PRIMARY KEY,
    #|  depot_id TEXT NOT NULL,
    #|  code TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT 'equipment',
    #|  pool_type TEXT NOT NULL DEFAULT 'serialized',
    #|  total_qty INTEGER NOT NULL DEFAULT 1,
    #|  buffer_before_min INTEGER NOT NULL DEFAULT 0,
    #|  buffer_after_min INTEGER NOT NULL DEFAULT 30,
    #|  transfer_buffer_min INTEGER NOT NULL DEFAULT 60,
    #|  rate_version_id TEXT NOT NULL DEFAULT '',
    #|  checklist_template TEXT NOT NULL DEFAULT '[]',
    #|  replacement_pool_id TEXT NOT NULL DEFAULT '',
    #|  allow_external INTEGER NOT NULL DEFAULT 0,
    #|  require_approval INTEGER NOT NULL DEFAULT 0,
    #|  whitelist_user_ids TEXT NOT NULL DEFAULT '[]',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  FOREIGN KEY (depot_id) REFERENCES depots(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_pools_depot ON pools(depot_id, status);
    #|CREATE TABLE IF NOT EXISTS units (
    #|  id TEXT PRIMARY KEY,
    #|  pool_id TEXT NOT NULL,
    #|  depot_id TEXT NOT NULL,
    #|  serial_no TEXT NOT NULL UNIQUE,
    #|  qr_code TEXT NOT NULL UNIQUE,
    #|  asset_hub_ref TEXT NOT NULL DEFAULT '',
    #|  exclusive_pool_lock INTEGER NOT NULL DEFAULT 1,
    #|  model_name TEXT NOT NULL DEFAULT '',
    #|  condition_grade TEXT NOT NULL DEFAULT 'A',
    #|  status TEXT NOT NULL DEFAULT 'available',
    #|  maintenance_reason TEXT NOT NULL DEFAULT '',
    #|  maintenance_until_ms INTEGER NOT NULL DEFAULT 0,
    #|  current_booking_id TEXT NOT NULL DEFAULT '',
    #|  accessories_json TEXT NOT NULL DEFAULT '[]',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  FOREIGN KEY (pool_id) REFERENCES pools(id),
    #|  FOREIGN KEY (depot_id) REFERENCES depots(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_units_pool ON units(pool_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_units_asset_ref ON units(asset_hub_ref);
    #|CREATE TABLE IF NOT EXISTS bundle_parts (
    #|  id TEXT PRIMARY KEY,
    #|  bundle_pool_id TEXT NOT NULL,
    #|  component_pool_id TEXT NOT NULL,
    #|  component_unit_id TEXT NOT NULL DEFAULT '',
    #|  required_qty INTEGER NOT NULL DEFAULT 1,
    #|  is_mandatory INTEGER NOT NULL DEFAULT 1,
    #|  label TEXT NOT NULL DEFAULT '',
    #|  FOREIGN KEY (bundle_pool_id) REFERENCES pools(id),
    #|  FOREIGN KEY (component_pool_id) REFERENCES pools(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_bundle_parts_bundle ON bundle_parts(bundle_pool_id);
    #|CREATE TABLE IF NOT EXISTS bookings (
    #|  id TEXT PRIMARY KEY,
    #|  booking_no TEXT NOT NULL UNIQUE,
    #|  depot_id TEXT NOT NULL,
    #|  booking_type TEXT NOT NULL DEFAULT 'internal',
    #|  status TEXT NOT NULL DEFAULT 'reserved',
    #|  borrower_userid INTEGER NOT NULL DEFAULT 0,
    #|  borrower_name TEXT NOT NULL DEFAULT '',
    #|  external_guest_name TEXT NOT NULL DEFAULT '',
    #|  external_guest_contact TEXT NOT NULL DEFAULT '',
    #|  external_guest_org TEXT NOT NULL DEFAULT '',
    #|  purpose TEXT NOT NULL DEFAULT '',
    #|  start_ms INTEGER NOT NULL,
    #|  end_ms INTEGER NOT NULL,
    #|  hold_expires_ms INTEGER NOT NULL DEFAULT 0,
    #|  rate_version_id TEXT NOT NULL DEFAULT '',
    #|  rate_snapshot_json TEXT NOT NULL DEFAULT '{}',
    #|  estimated_fee_cents INTEGER NOT NULL DEFAULT 0,
    #|  final_fee_cents INTEGER NOT NULL DEFAULT 0,
    #|  deposit_required_cents INTEGER NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  is_waitlist INTEGER NOT NULL DEFAULT 0,
    #|  conflict_risk_note TEXT NOT NULL DEFAULT '',
    #|  guest_token_hash TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  FOREIGN KEY (depot_id) REFERENCES depots(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_bookings_depot_status ON bookings(depot_id, status, start_ms);
    #|CREATE INDEX IF NOT EXISTS idx_bookings_borrower ON bookings(borrower_userid, start_ms);
    #|CREATE TABLE IF NOT EXISTS reservations (
    #|  id TEXT PRIMARY KEY,
    #|  booking_id TEXT NOT NULL,
    #|  pool_id TEXT NOT NULL,
    #|  unit_id TEXT NOT NULL DEFAULT '',
    #|  qty INTEGER NOT NULL DEFAULT 1,
    #|  role TEXT NOT NULL DEFAULT 'primary',
    #|  start_ms INTEGER NOT NULL,
    #|  end_ms INTEGER NOT NULL,
    #|  effective_start_ms INTEGER NOT NULL,
    #|  effective_end_ms INTEGER NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  checked_out_qty INTEGER NOT NULL DEFAULT 0,
    #|  returned_qty INTEGER NOT NULL DEFAULT 0,
    #|  accessories_total_json TEXT NOT NULL DEFAULT '[]',
    #|  accessories_returned_json TEXT NOT NULL DEFAULT '[]',
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  FOREIGN KEY (booking_id) REFERENCES bookings(id),
    #|  FOREIGN KEY (pool_id) REFERENCES pools(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_res_pool_time ON reservations(pool_id, status, effective_start_ms, effective_end_ms);
    #|CREATE INDEX IF NOT EXISTS idx_res_unit_time ON reservations(unit_id, status, effective_start_ms, effective_end_ms);
    #|CREATE INDEX IF NOT EXISTS idx_res_booking ON reservations(booking_id);
    #|CREATE TABLE IF NOT EXISTS handoffs (
    #|  id TEXT PRIMARY KEY,
    #|  booking_id TEXT NOT NULL,
    #|  handoff_type TEXT NOT NULL,
    #|  unit_id TEXT NOT NULL DEFAULT '',
    #|  depot_id TEXT NOT NULL,
    #|  return_depot_id TEXT NOT NULL DEFAULT '',
    #|  condition_grade TEXT NOT NULL DEFAULT 'A',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  photo_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  borrower_signature TEXT NOT NULL DEFAULT '',
    #|  custodian_signature TEXT NOT NULL DEFAULT '',
    #|  sealed_hash TEXT NOT NULL DEFAULT '',
    #|  is_sealed INTEGER NOT NULL DEFAULT 0,
    #|  performed_by INTEGER NOT NULL DEFAULT 0,
    #|  performed_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (booking_id) REFERENCES bookings(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_handoffs_booking ON handoffs(booking_id, created_at);
    #|CREATE TABLE IF NOT EXISTS check_items (
    #|  id TEXT PRIMARY KEY,
    #|  handoff_id TEXT NOT NULL,
    #|  booking_id TEXT NOT NULL,
    #|  unit_id TEXT NOT NULL DEFAULT '',
    #|  item_name TEXT NOT NULL,
    #|  expected_qty INTEGER NOT NULL DEFAULT 1,
    #|  actual_qty INTEGER NOT NULL DEFAULT 1,
    #|  is_accessory INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'ok',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  FOREIGN KEY (handoff_id) REFERENCES handoffs(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_check_items_handoff ON check_items(handoff_id);
    #|CREATE TABLE IF NOT EXISTS damage_cases (
    #|  id TEXT PRIMARY KEY,
    #|  case_no TEXT NOT NULL UNIQUE,
    #|  booking_id TEXT NOT NULL,
    #|  unit_id TEXT NOT NULL DEFAULT '',
    #|  handoff_id TEXT NOT NULL DEFAULT '',
    #|  case_type TEXT NOT NULL DEFAULT 'damage',
    #|  severity TEXT NOT NULL DEFAULT 'minor',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  photo_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  claim_cents INTEGER NOT NULL DEFAULT 0,
    #|  approved_cents INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  linked_task_id INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  resolved_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  FOREIGN KEY (booking_id) REFERENCES bookings(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_damage_booking ON damage_cases(booking_id, status);
    #|CREATE TABLE IF NOT EXISTS deposit_entries (
    #|  id TEXT PRIMARY KEY,
    #|  entry_no TEXT NOT NULL UNIQUE,
    #|  booking_id TEXT NOT NULL,
    #|  entry_type TEXT NOT NULL,
    #|  amount_cents INTEGER NOT NULL,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  status TEXT NOT NULL DEFAULT 'posted',
    #|  damage_case_id TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  approved_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  approved_at TEXT NOT NULL DEFAULT '',
    #|  FOREIGN KEY (booking_id) REFERENCES bookings(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_deposit_booking ON deposit_entries(booking_id, status);
    #|CREATE TABLE IF NOT EXISTS maintenance_blocks (
    #|  id TEXT PRIMARY KEY,
    #|  unit_id TEXT NOT NULL DEFAULT '',
    #|  pool_id TEXT NOT NULL,
    #|  block_type TEXT NOT NULL DEFAULT 'maintenance',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  start_ms INTEGER NOT NULL,
    #|  end_ms INTEGER NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (pool_id) REFERENCES pools(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_maint_pool_time ON maintenance_blocks(pool_id, status, start_ms, end_ms);
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  role TEXT NOT NULL,
    #|  depot_id TEXT NOT NULL DEFAULT '',
    #|  granted_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(userid, role, depot_id)
    #|);
    #|CREATE TABLE IF NOT EXISTS audit_events (
    #|  id TEXT PRIMARY KEY,
    #|  scope_depot_id TEXT NOT NULL DEFAULT '',
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  action TEXT NOT NULL,
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  before_state TEXT NOT NULL DEFAULT '',
    #|  after_state TEXT NOT NULL DEFAULT '',
    #|  diff_json TEXT NOT NULL DEFAULT '{}',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  source TEXT NOT NULL DEFAULT 'ui',
    #|  request_id TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_events(created_at DESC);
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  idem_key TEXT PRIMARY KEY,
    #|  route TEXT NOT NULL,
    #|  payload_hash TEXT NOT NULL,
    #|  status_code INTEGER NOT NULL,
    #|  response_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS outbox (
    #|  id TEXT PRIMARY KEY,
    #|  event_type TEXT NOT NULL,
    #|  dedupe_key TEXT NOT NULL UNIQUE,
    #|  recipient_userid INTEGER NOT NULL DEFAULT 0,
    #|  group_dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  channel TEXT NOT NULL DEFAULT 'dm',
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  next_retry_ms INTEGER NOT NULL DEFAULT 0,
    #|  last_error TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS attachments (
    #|  id TEXT PRIMARY KEY,
    #|  depot_id TEXT NOT NULL DEFAULT '',
    #|  entity_type TEXT NOT NULL DEFAULT '',
    #|  entity_id TEXT NOT NULL DEFAULT '',
    #|  filename TEXT NOT NULL,
    #|  ext TEXT NOT NULL,
    #|  mime TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL DEFAULT 0,
    #|  sha256 TEXT NOT NULL,
    #|  storage_path TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS share_grants (
    #|  id TEXT PRIMARY KEY,
    #|  token_hash TEXT NOT NULL UNIQUE,
    #|  grant_type TEXT NOT NULL DEFAULT 'guest_portal',
    #|  depot_id TEXT NOT NULL DEFAULT '',
    #|  booking_id TEXT NOT NULL DEFAULT '',
    #|  label TEXT NOT NULL DEFAULT '',
    #|  passcode_hash TEXT NOT NULL DEFAULT '',
    #|  max_uses INTEGER NOT NULL DEFAULT 0,
    #|  used_count INTEGER NOT NULL DEFAULT 0,
    #|  expires_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  revoked_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS import_runs (
    #|  id TEXT PRIMARY KEY,
    #|  run_no TEXT NOT NULL UNIQUE,
    #|  import_type TEXT NOT NULL,
    #|  total_rows INTEGER NOT NULL DEFAULT 0,
    #|  inserted_count INTEGER NOT NULL DEFAULT 0,
    #|  updated_count INTEGER NOT NULL DEFAULT 0,
    #|  skipped_count INTEGER NOT NULL DEFAULT 0,
    #|  failed_count INTEGER NOT NULL DEFAULT 0,
    #|  errors_json TEXT NOT NULL DEFAULT '[]',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS known_admins (
    #|  userid INTEGER PRIMARY KEY,
    #|  seen_at TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM depots")
  if cnt > 0L {
    return
  }
  let now = @plugin_kit.now_ms()
  let now_str = @plugin_kit.now_iso()
  let hour_ms = 3_600_000L
  let day_ms = 86_400_000L
  // Round to nearest hour for clean timeline display
  let base_hr = (now / hour_ms) * hour_ms

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // 1. Depots
    let s_depot = prepare_stmt(
      self.conn,
      "INSERT INTO depots(id,code,name,timezone,address,group_dialog_id,allowed_dept_ids,allowed_user_ids,is_active,created_at,updated_at,version) VALUES(?,?,?,?,?,?,?,?,1,?,?,1)",
    )
    bind_str(s_depot, 1, "depot_hq")
    bind_str(s_depot, 2, "HQ-LAB")
    bind_str(s_depot, 3, "总部研发与影像器材库")
    bind_str(s_depot, 4, "Asia/Shanghai")
    bind_str(s_depot, 5, "A 座 3F 器材室 302")
    bind_int(s_depot, 6, 0)
    bind_str(s_depot, 7, "[]")
    bind_str(s_depot, 8, "[]")
    bind_str(s_depot, 9, now_str)
    bind_str(s_depot, 10, now_str)
    step_and_finalize(s_depot)

    let s_depot2 = prepare_stmt(
      self.conn,
      "INSERT INTO depots(id,code,name,timezone,address,group_dialog_id,allowed_dept_ids,allowed_user_ids,is_active,created_at,updated_at,version) VALUES(?,?,?,?,?,?,?,?,1,?,?,1)",
    )
    bind_str(s_depot2, 1, "depot_south")
    bind_str(s_depot2, 2, "SZ-HUB")
    bind_str(s_depot2, 3, "华南外拍与工程样机库")
    bind_str(s_depot2, 4, "Asia/Shanghai")
    bind_str(s_depot2, 5, "研发园 B 栋 108 样机仓")
    bind_int(s_depot2, 6, 0)
    bind_str(s_depot2, 7, "[]")
    bind_str(s_depot2, 8, "[]")
    bind_str(s_depot2, 9, now_str)
    bind_str(s_depot2, 10, now_str)
    step_and_finalize(s_depot2)

    // 2. Rate versions
    let rates : Array[(String, String, String, String, String, Int64, Int64, Int64, Int64, Int32, Int64, Bool)] = [
      ("rate_internal_free", "RATE-INT-FREE", "内部借用免费模板", "internal_free", "local_day", 0L, 0L, 0L, 0L, 30, 0L, true),
      ("rate_pro_camera", "RATE-EXT-CAM", "专业影像外租日计价", "external_paid", "rolling_24h", 6000L, 38000L, 32000L, 26000L, 30, 50000L, true),
      ("rate_test_device", "RATE-EXT-DEV", "测试样机按小时外租", "external_paid", "hourly", 4500L, 24000L, 20000L, 16000L, 15, 30000L, true),
      ("rate_local_day_av", "RATE-EXT-AV", "音频与支架本地日租", "external_paid", "local_day", 2500L, 18000L, 15000L, 12000L, 30, 20000L, true),
    ]
    for r in rates {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO rate_versions(id,code,name,rental_type,billing_mode,currency,hourly_rate_cents,daily_rate_cents,tier_3day_rate_cents,tier_7day_rate_cents,grace_minutes,deposit_cents,free_deposit_exempt,version_no,is_active,created_at) VALUES(?,?,?,?,?,'CNY',?,?,?,?,?,?,?,1,1,?)",
      )
      bind_str(st, 1, r.0)
      bind_str(st, 2, r.1)
      bind_str(st, 3, r.2)
      bind_str(st, 4, r.3)
      bind_str(st, 5, r.4)
      bind_i64(st, 6, r.5)
      bind_i64(st, 7, r.6)
      bind_i64(st, 8, r.7)
      bind_i64(st, 9, r.8)
      bind_int(st, 10, r.9)
      bind_i64(st, 11, r.10)
      bind_bool(st, 12, r.11)
      bind_str(st, 13, now_str)
      step_and_finalize(st)
    }

    // 3. Pools (serialized, quantity, and two bundles sharing one unique lens)
    let pools : Array[(String, String, String, String, String, String, Int32, Int32, Int32, Int32, String, String, String, Bool, Bool, String)] = [
      ("pool_cam_fx3", "depot_hq", "CAM-FX3", "全画幅电影机 FX3", "camera", "serialized", 2, 0, 30, 60, "rate_pro_camera", "[\"机身外观无磕碰\",\"CMOS传感器洁净\",\"卡槽读写正常\",\"固件版本正常\"]", "pool_cam_fx3", true, false, "专业全画幅视频主机，含 30 分钟清洁检验缓冲"),
      ("pool_lens_2470", "depot_hq", "LENS-2470", "FE 24-70mm f/2.8 GM II 镜头", "lens", "serialized", 1, 0, 30, 60, "rate_pro_camera", "[\"前后镜片无划痕\",\"变焦环顺滑\",\"UV保护镜完好\",\"遮光罩齐全\"]", "", true, false, "库内唯一标准变焦红标镜头，同时被多款拍摄套装共享"),
      ("pool_mic_wl", "depot_hq", "AUD-MIC2", "双通道无线领夹麦", "audio", "quantity", 8, 0, 15, 30, "rate_local_day_av", "[\"发射器×2电量>80%\",\"接收器配对正常\",\"防风毛衣齐全\",\"充电盒完好\"]", "", true, false, "数量型共享池，支持按边界峰值并发预订"),
      ("pool_tripod", "depot_hq", "SUP-TRI01", "碳纤维液压三脚架", "support", "quantity", 5, 0, 15, 30, "rate_local_day_av", "[\"云台锁紧顺滑\",\"快装板齐全\",\"脚管锁扣无松动\"]", "", true, false, "外拍通用三脚架数量池"),
      ("pool_kit_interview", "depot_hq", "KIT-INTV", "访谈单机位标准套装", "bundle", "bundle", 1, 0, 30, 60, "rate_pro_camera", "[\"电影机主机\",\"24-70mm红标镜头\",\"无线领夹麦\",\"电池×2与充电器\"]", "", true, true, "含 FX3 机身 + 唯一 24-70mm 镜头 + 无线麦，全件原子锁定"),
      ("pool_kit_event", "depot_hq", "KIT-EVNT", "发布会机动拍摄套装", "bundle", "bundle", 1, 0, 30, 60, "rate_pro_camera", "[\"24-70mm红标镜头\",\"碳纤维三脚架\",\"收纳航空箱\"]", "", true, true, "与访谈套装共用唯一 24-70mm 镜头，冲突时段不可同时预订"),
      ("pool_test_phone", "depot_hq", "DEV-PRO16", "旗舰兼容性测试机", "device", "serialized", 2, 0, 30, 60, "rate_test_device", "[\"屏幕无裂纹\",\"系统已清除测试账号\",\"原装充电器\",\"Type-C数据线\"]", "", true, false, "研发联调与弱网测试专用手机，必选原装配件包"),
      ("pool_osc", "depot_south", "LAB-OSC4", "四通道数字示波器", "instrument", "serialized", 1, 0, 45, 120, "rate_internal_free", "[\"4路探头齐全\",\"校准证书有效\",\"电源线完好\"]", "", false, true, "华南工程实验室高精度示波器，当前处于年度校准维护中"),
    ]
    for p in pools {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO pools(id,depot_id,code,name,category,pool_type,total_qty,buffer_before_min,buffer_after_min,transfer_buffer_min,rate_version_id,checklist_template,replacement_pool_id,allow_external,require_approval,whitelist_user_ids,status,description,created_at,updated_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'[]','active',?,?,?,1)",
      )
      bind_str(st, 1, p.0)
      bind_str(st, 2, p.1)
      bind_str(st, 3, p.2)
      bind_str(st, 4, p.3)
      bind_str(st, 5, p.4)
      bind_str(st, 6, p.5)
      bind_int(st, 7, p.6)
      bind_int(st, 8, p.7)
      bind_int(st, 9, p.8)
      bind_int(st, 10, p.9)
      bind_str(st, 11, p.10)
      bind_str(st, 12, p.11)
      bind_str(st, 13, p.12)
      bind_bool(st, 14, p.13)
      bind_bool(st, 15, p.14)
      bind_str(st, 16, p.15)
      bind_str(st, 17, now_str)
      bind_str(st, 18, now_str)
      step_and_finalize(st)
    }

    // 4. Physical Units
    let units : Array[(String, String, String, String, String, String, String, String, String, String, String, String)] = [
      ("unit_fx3_01", "pool_cam_fx3", "depot_hq", "SN-FX3-001", "QR-RN-FX3-001", "AST-AV-2025-001", "FX3 Cinema Line", "A", "available", "", "[\"NP-FZ100电池×2\",\"原装充电器\",\"XLR手柄\",\"CFexpress存储卡\"]", "主机成色极佳，可作替换机"),
      ("unit_fx3_02", "pool_cam_fx3", "depot_hq", "SN-FX3-002", "QR-RN-FX3-002", "AST-AV-2025-002", "FX3 Cinema Line", "A", "out", "bk_overdue_01", "[\"NP-FZ100电池×2\",\"原装充电器\",\"XLR手柄\"]", "当前在外且已超期，阻断下一单交接"),
      ("unit_lens_01", "pool_lens_2470", "depot_hq", "SN-LENS-2470-01", "QR-RN-LENS-001", "AST-LENS-2025-001", "FE 24-70mm f/2.8 GM II", "A", "available", "", "[\"前后镜头盖\",\"莲花遮光罩\",\"UV保护镜\",\"镜头软包\"]", "全库唯一标准变焦红标镜头"),
      ("unit_dev_01", "pool_test_phone", "depot_hq", "SN-DEV-PRO-01", "QR-RN-DEV-001", "AST-DEV-2025-011", "Pro 16 512GB 样机", "A", "available", "", "[\"原装充电器\",\"Type-C数据线\",\"SIM取卡针\",\"保护壳\"]", "已重置出厂环境"),
      ("unit_dev_02", "pool_test_phone", "depot_hq", "SN-DEV-PRO-02", "QR-RN-DEV-002", "AST-DEV-2025-012", "Pro 16 512GB 样机", "B", "pending_inspect", "bk_partial_03", "[\"原装充电器\",\"Type-C数据线\",\"SIM取卡针\"]", "主机已先还，充电器与数据线尚未归还"),
      ("unit_osc_01", "pool_osc", "depot_south", "SN-OSC-100", "QR-RN-OSC-100", "AST-LAB-2025-009", "MSO54 1GHz 示波器", "A", "maintenance", "", "[\"10x无源探头×4\",\"电源线\",\"便携包\"]", "年度计量校准封锁中"),
    ]
    for u in units {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO units(id,pool_id,depot_id,serial_no,qr_code,asset_hub_ref,exclusive_pool_lock,model_name,condition_grade,status,maintenance_reason,maintenance_until_ms,current_booking_id,accessories_json,notes,created_at,updated_at,version) VALUES(?,?,?,?,?,?,1,?,?,?,'',0,?,?,?,?,?,1)",
      )
      bind_str(st, 1, u.0)
      bind_str(st, 2, u.1)
      bind_str(st, 3, u.2)
      bind_str(st, 4, u.3)
      bind_str(st, 5, u.4)
      bind_str(st, 6, u.5)
      bind_str(st, 7, u.6)
      bind_str(st, 8, u.7)
      bind_str(st, 9, u.8)
      bind_str(st, 10, u.9)
      bind_str(st, 11, u.10)
      bind_str(st, 12, u.11)
      bind_str(st, 13, now_str)
      bind_str(st, 14, now_str)
      step_and_finalize(st)
    }

    // 5. Bundle parts (Kit Interview & Kit Event BOTH share unique lens unit_lens_01!)
    let bparts : Array[(String, String, String, String, Int32, String)] = [
      ("bp_intv_cam", "pool_kit_interview", "pool_cam_fx3", "", 1, "电影机主机"),
      ("bp_intv_lens", "pool_kit_interview", "pool_lens_2470", "unit_lens_01", 1, "唯一 24-70mm GM II 镜头"),
      ("bp_intv_mic", "pool_kit_interview", "pool_mic_wl", "", 1, "无线领夹麦"),
      ("bp_evnt_lens", "pool_kit_event", "pool_lens_2470", "unit_lens_01", 1, "唯一 24-70mm GM II 镜头"),
      ("bp_evnt_tri", "pool_kit_event", "pool_tripod", "", 1, "碳纤维液压三脚架"),
    ]
    for bp in bparts {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO bundle_parts(id,bundle_pool_id,component_pool_id,component_unit_id,required_qty,is_mandatory,label) VALUES(?,?,?,?,?,1,?)",
      )
      bind_str(st, 1, bp.0)
      bind_str(st, 2, bp.1)
      bind_str(st, 3, bp.2)
      bind_str(st, 4, bp.3)
      bind_int(st, 5, bp.4)
      bind_str(st, 6, bp.5)
      step_and_finalize(st)
    }

    // 6. Bookings + Reservations
    // Booking 1: Overdue checked_out on unit_fx3_02 (ended 3 hours ago!)
    let b1_start = base_hr - 27L * hour_ms
    let b1_end = base_hr - 3L * hour_ms
    let st_b1 = prepare_stmt(
      self.conn,
      "INSERT INTO bookings(id,booking_no,depot_id,booking_type,status,borrower_userid,borrower_name,purpose,start_ms,end_ms,rate_version_id,rate_snapshot_json,estimated_fee_cents,final_fee_cents,deposit_required_cents,currency,is_waitlist,conflict_risk_note,created_by,created_at,updated_at,version) VALUES('bk_overdue_01','RN-2026-0001','depot_hq','internal','checked_out',102,'林晨','年度产品宣传片外景补拍',?,?,'rate_internal_free','{\"billingMode\":\"local_day\",\"rentalType\":\"internal_free\"}',0,0,0,'CNY',0,'已超期未归还，影响下一预约单 RN-2026-0002',102,?,?,1)",
    )
    bind_i64(st_b1, 1, b1_start)
    bind_i64(st_b1, 2, b1_end)
    bind_str(st_b1, 3, now_str)
    bind_str(st_b1, 4, now_str)
    step_and_finalize(st_b1)

    let st_r1 = prepare_stmt(
      self.conn,
      "INSERT INTO reservations(id,booking_id,pool_id,unit_id,qty,role,start_ms,end_ms,effective_start_ms,effective_end_ms,status,checked_out_qty,returned_qty,accessories_total_json,accessories_returned_json,version) VALUES('res_01','bk_overdue_01','pool_cam_fx3','unit_fx3_02',1,'primary',?,?,?,?,'checked_out',1,0,'[\"NP-FZ100电池×2\",\"原装充电器\",\"XLR手柄\"]','[]',1)",
    )
    bind_i64(st_r1, 1, b1_start)
    bind_i64(st_r1, 2, b1_end)
    bind_i64(st_r1, 3, b1_start)
    bind_i64(st_r1, 4, b1_end + 30L * 60_000L)
    step_and_finalize(st_r1)

    // Booking 2: Reserved for unit_fx3_02 starting in 1 hour (blocked by overdue unit_fx3_02!)
    let b2_start = base_hr + 1L * hour_ms
    let b2_end = base_hr + 7L * hour_ms
    let st_b2 = prepare_stmt(
      self.conn,
      "INSERT INTO bookings(id,booking_no,depot_id,booking_type,status,borrower_userid,borrower_name,purpose,start_ms,end_ms,rate_version_id,rate_snapshot_json,estimated_fee_cents,final_fee_cents,deposit_required_cents,currency,is_waitlist,conflict_risk_note,created_by,created_at,updated_at,version) VALUES('bk_upcoming_02','RN-2026-0002','depot_hq','internal','reserved',103,'周敏','客户案例深度访谈录制',?,?,'rate_internal_free','{\"billingMode\":\"local_day\",\"rentalType\":\"internal_free\"}',0,0,0,'CNY',0,'前序单 RN-2026-0001 超期未还，建议改配替换机 SN-FX3-001',103,?,?,1)",
    )
    bind_i64(st_b2, 1, b2_start)
    bind_i64(st_b2, 2, b2_end)
    bind_str(st_b2, 3, now_str)
    bind_str(st_b2, 4, now_str)
    step_and_finalize(st_b2)

    let st_r2 = prepare_stmt(
      self.conn,
      "INSERT INTO reservations(id,booking_id,pool_id,unit_id,qty,role,start_ms,end_ms,effective_start_ms,effective_end_ms,status,checked_out_qty,returned_qty,accessories_total_json,accessories_returned_json,version) VALUES('res_02','bk_upcoming_02','pool_cam_fx3','unit_fx3_02',1,'primary',?,?,?,?,'active',0,0,'[\"NP-FZ100电池×2\",\"原装充电器\",\"XLR手柄\"]','[]',1)",
    )
    bind_i64(st_r2, 1, b2_start)
    bind_i64(st_r2, 2, b2_end)
    bind_i64(st_r2, 3, b2_start)
    bind_i64(st_r2, 4, b2_end + 30L * 60_000L)
    step_and_finalize(st_r2)

    // Booking 3: Partially returned — main unit returned, accessories still unreturned!
    let b3_start = base_hr - 18L * hour_ms
    let b3_end = base_hr + 2L * hour_ms
    let st_b3 = prepare_stmt(
      self.conn,
      "INSERT INTO bookings(id,booking_no,depot_id,booking_type,status,borrower_userid,borrower_name,purpose,start_ms,end_ms,rate_version_id,rate_snapshot_json,estimated_fee_cents,final_fee_cents,deposit_required_cents,currency,is_waitlist,conflict_risk_note,created_by,created_at,updated_at,version) VALUES('bk_partial_03','RN-2026-0003','depot_hq','internal','partially_returned',104,'陈昊','移动端弱网兼容性专项回归',?,?,'rate_internal_free','{\"billingMode\":\"local_day\",\"rentalType\":\"internal_free\"}',0,0,0,'CNY',0,'主机已先还，仍缺原装充电器与 Type-C 数据线',104,?,?,1)",
    )
    bind_i64(st_b3, 1, b3_start)
    bind_i64(st_b3, 2, b3_end)
    bind_str(st_b3, 3, now_str)
    bind_str(st_b3, 4, now_str)
    step_and_finalize(st_b3)

    let st_r3 = prepare_stmt(
      self.conn,
      "INSERT INTO reservations(id,booking_id,pool_id,unit_id,qty,role,start_ms,end_ms,effective_start_ms,effective_end_ms,status,checked_out_qty,returned_qty,accessories_total_json,accessories_returned_json,version) VALUES('res_03','bk_partial_03','pool_test_phone','unit_dev_02',1,'primary',?,?,?,?,'partially_returned',1,1,'[\"原装充电器\",\"Type-C数据线\",\"SIM取卡针\"]','[\"SIM取卡针\"]',1)",
    )
    bind_i64(st_r3, 1, b3_start)
    bind_i64(st_r3, 2, b3_end)
    bind_i64(st_r3, 3, b3_start)
    bind_i64(st_r3, 4, b3_end + 30L * 60_000L)
    step_and_finalize(st_r3)

    // Booking 4: External paid rental with Deposit 500 -> Refund 400 -> Deduct 100 -> Balance 0
    let b4_start = base_hr - 3L * day_ms
    let b4_end = base_hr - 1L * day_ms
    let st_b4 = prepare_stmt(
      self.conn,
      "INSERT INTO bookings(id,booking_no,depot_id,booking_type,status,borrower_userid,borrower_name,external_guest_name,external_guest_contact,external_guest_org,purpose,start_ms,end_ms,rate_version_id,rate_snapshot_json,estimated_fee_cents,final_fee_cents,deposit_required_cents,currency,is_waitlist,conflict_risk_note,created_by,created_at,updated_at,version) VALUES('bk_external_04','RN-2026-0004','depot_hq','external','pending_settlement',0,'','陆明远','138****6620','星河视觉制作工作室','外部商业纪录片拍摄外租',?,?,'rate_pro_camera','{\"billingMode\":\"rolling_24h\",\"dailyRateCents\":38000,\"depositCents\":50000}',76000,76000,50000,'CNY',0,'',1,?,?,1)",
    )
    bind_i64(st_b4, 1, b4_start)
    bind_i64(st_b4, 2, b4_end)
    bind_str(st_b4, 3, now_str)
    bind_str(st_b4, 4, now_str)
    step_and_finalize(st_b4)

    let st_r4 = prepare_stmt(
      self.conn,
      "INSERT INTO reservations(id,booking_id,pool_id,unit_id,qty,role,start_ms,end_ms,effective_start_ms,effective_end_ms,status,checked_out_qty,returned_qty,accessories_total_json,accessories_returned_json,version) VALUES('res_04','bk_external_04','pool_lens_2470','unit_lens_01',1,'primary',?,?,?,?,'released',1,1,'[\"前后镜头盖\",\"莲花遮光罩\",\"UV保护镜\",\"镜头软包\"]','[\"前后镜头盖\",\"莲花遮光罩\",\"UV保护镜\",\"镜头软包\"]',1)",
    )
    bind_i64(st_r4, 1, b4_start)
    bind_i64(st_r4, 2, b4_end)
    bind_i64(st_r4, 3, b4_start)
    bind_i64(st_r4, 4, b4_end + 30L * 60_000L)
    step_and_finalize(st_r4)

    // Booking 5: Reserved bundle (Kit Interview) tomorrow 09:00-12:00 using unique lens!
    let b5_start = base_hr + 24L * hour_ms
    let b5_end = base_hr + 27L * hour_ms
    let st_b5 = prepare_stmt(
      self.conn,
      "INSERT INTO bookings(id,booking_no,depot_id,booking_type,status,borrower_userid,borrower_name,purpose,start_ms,end_ms,rate_version_id,rate_snapshot_json,estimated_fee_cents,final_fee_cents,deposit_required_cents,currency,is_waitlist,conflict_risk_note,created_by,created_at,updated_at,version) VALUES('bk_reserved_05','RN-2026-0005','depot_hq','internal','reserved',105,'沈知行','季度技术分享录播（访谈套装）',?,?,'rate_internal_free','{\"billingMode\":\"local_day\",\"rentalType\":\"internal_free\"}',0,0,0,'CNY',0,'',105,?,?,1)",
    )
    bind_i64(st_b5, 1, b5_start)
    bind_i64(st_b5, 2, b5_end)
    bind_str(st_b5, 3, now_str)
    bind_str(st_b5, 4, now_str)
    step_and_finalize(st_b5)

    let b5_res : Array[(String, String, String, Int32, String)] = [
      ("res_05_cam", "pool_cam_fx3", "unit_fx3_01", 1, "bundle_part"),
      ("res_05_lens", "pool_lens_2470", "unit_lens_01", 1, "bundle_part"),
      ("res_05_mic", "pool_mic_wl", "", 1, "bundle_part"),
    ]
    for br in b5_res {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO reservations(id,booking_id,pool_id,unit_id,qty,role,start_ms,end_ms,effective_start_ms,effective_end_ms,status,checked_out_qty,returned_qty,accessories_total_json,accessories_returned_json,version) VALUES(?,'bk_reserved_05',?,?,?,?,?,?,?,?,'active',0,0,'[]','[]',1)",
      )
      bind_str(st, 1, br.0)
      bind_str(st, 2, br.1)
      bind_str(st, 3, br.2)
      bind_int(st, 4, br.3)
      bind_str(st, 5, br.4)
      bind_i64(st, 6, b5_start)
      bind_i64(st, 7, b5_end)
      bind_i64(st, 8, b5_start)
      bind_i64(st, 9, b5_end + 30L * 60_000L)
      step_and_finalize(st)
    }

    // Booking 6: External pending approval request
    let b6_start = base_hr + 48L * hour_ms
    let b6_end = base_hr + 72L * hour_ms
    let st_b6 = prepare_stmt(
      self.conn,
      "INSERT INTO bookings(id,booking_no,depot_id,booking_type,status,borrower_userid,borrower_name,external_guest_name,external_guest_contact,external_guest_org,purpose,start_ms,end_ms,rate_version_id,rate_snapshot_json,estimated_fee_cents,final_fee_cents,deposit_required_cents,currency,is_waitlist,conflict_risk_note,created_by,created_at,updated_at,version) VALUES('bk_pending_06','RN-2026-0006','depot_hq','external','pending_approval',0,'','苏婉清','139****8841','云帆创意工坊','行业峰会现场双麦收录',?,?,'rate_local_day_av','{\"billingMode\":\"local_day\",\"dailyRateCents\":18000,\"depositCents\":20000}',36000,0,40000,'CNY',0,'',0,?,?,1)",
    )
    bind_i64(st_b6, 1, b6_start)
    bind_i64(st_b6, 2, b6_end)
    bind_str(st_b6, 3, now_str)
    bind_str(st_b6, 4, now_str)
    step_and_finalize(st_b6)

    let st_r6 = prepare_stmt(
      self.conn,
      "INSERT INTO reservations(id,booking_id,pool_id,unit_id,qty,role,start_ms,end_ms,effective_start_ms,effective_end_ms,status,checked_out_qty,returned_qty,accessories_total_json,accessories_returned_json,version) VALUES('res_06','bk_pending_06','pool_mic_wl','',2,'primary',?,?,?,?,'active',0,0,'[]','[]',1)",
    )
    bind_i64(st_r6, 1, b6_start)
    bind_i64(st_r6, 2, b6_end)
    bind_i64(st_r6, 3, b6_start)
    bind_i64(st_r6, 4, b6_end + 15L * 60_000L)
    step_and_finalize(st_r6)

    // 7. Damage case on bk_external_04 (UV filter scratch, agreed 100 CNY = 10000 cents)
    let st_dmg = prepare_stmt(
      self.conn,
      "INSERT INTO damage_cases(id,case_no,booking_id,unit_id,handoff_id,case_type,severity,description,photo_ids_json,claim_cents,approved_cents,status,linked_task_id,created_by,resolved_by,created_at,updated_at,version) VALUES('dmg_01','DMG-2026-0001','bk_external_04','unit_lens_01','','damage','minor','外拍归还点检发现 82mm UV 保护镜边缘划痕，双方确认更换费用 ¥100','[]',10000,10000,'agreed',0,1,2,?,?,1)",
    )
    bind_str(st_dmg, 1, now_str)
    bind_str(st_dmg, 2, now_str)
    step_and_finalize(st_dmg)

    // 8. Deposit ledger on bk_external_04: Collect 50000 -> Refund 40000 -> Approved Deduction 10000 => Balance 0
    let dep_entries : Array[(String, String, String, Int64, String, String, Int32, Int32)] = [
      ("dep_01", "DEP-2026-0001", "collect", 50000L, "posted", "外租签约实收押金 ¥500.00（记账不代收）", 1, 1),
      ("dep_02", "DEP-2026-0002", "refund", 40000L, "posted", "验收后原路退还押金 ¥400.00", 1, 2),
      ("dep_03", "DEP-2026-0003", "deduction", 10000L, "posted", "经双方同意抵扣 UV 保护镜损坏赔偿 ¥100.00 (DMG-2026-0001)", 1, 2),
    ]
    for de in dep_entries {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO deposit_entries(id,entry_no,booking_id,entry_type,amount_cents,currency,status,damage_case_id,reason,created_by,approved_by,created_at,approved_at) VALUES(?,?,'bk_external_04',?,?,'CNY',?,'dmg_01',?,?,?,?,?)",
      )
      bind_str(st, 1, de.0)
      bind_str(st, 2, de.1)
      bind_str(st, 3, de.2)
      bind_i64(st, 4, de.3)
      bind_str(st, 5, de.4)
      bind_str(st, 6, de.5)
      bind_int(st, 7, de.6)
      bind_int(st, 8, de.7)
      bind_str(st, 9, now_str)
      bind_str(st, 10, now_str)
      step_and_finalize(st)
    }

    // 9. Active Maintenance Block on unit_osc_01
    let st_mb = prepare_stmt(
      self.conn,
      "INSERT INTO maintenance_blocks(id,unit_id,pool_id,block_type,reason,start_ms,end_ms,status,created_by,created_at) VALUES('mb_01','unit_osc_01','pool_osc','maintenance','年度 CNAS 计量校准封锁',?,?,'active',1,?)",
    )
    bind_i64(st_mb, 1, base_hr - 24L * hour_ms)
    bind_i64(st_mb, 2, base_hr + 72L * hour_ms)
    bind_str(st_mb, 3, now_str)
    step_and_finalize(st_mb)

    // 10. Sealed Handoff record on bk_overdue_01 checkout
    let seal = @plugin_kit.sha256_hex(
      @utf8.encode("ho_01|bk_overdue_01|unit_fx3_02|checkout|2026"),
    )
    let st_ho = prepare_stmt(
      self.conn,
      "INSERT INTO handoffs(id,booking_id,handoff_type,unit_id,depot_id,return_depot_id,condition_grade,notes,photo_ids_json,borrower_signature,custodian_signature,sealed_hash,is_sealed,performed_by,performed_by_name,created_at) VALUES('ho_01','bk_overdue_01','checkout','unit_fx3_02','depot_hq','','A','出库核验序列号与全套配件无误，双方已签收','[]','signed:lin-chen','signed:custodian',?,1,1,'器材保管员',?)",
    )
    bind_str(st_ho, 1, seal)
    bind_str(st_ho, 2, now_str)
    step_and_finalize(st_ho)

    // 11. Initial audit log
    let st_au = prepare_stmt(
      self.conn,
      "INSERT INTO audit_events(id,scope_depot_id,entity_type,entity_id,action,actor_userid,actor_name,before_state,after_state,diff_json,reason,source,request_id,created_at) VALUES('aud_seed_01','depot_hq','system','seed','init_seed_data',0,'系统初始化','','seeded','{}','初始化器材池、共享镜头套装、超期预警与押金账本演示数据','system','seed',?)",
    )
    bind_str(st_au, 1, now_str)
    step_and_finalize(st_au)

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
pub fn Store::get_meta(self : Store, key : String) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT v FROM meta_kv WHERE k = ?") catch {
    _ => return ""
  }
  bind_str(stmt, 1, key)
  let mut val = ""
  let ok = stmt.step() catch { _ => false }
  if ok {
    val = col_str(stmt, 0)
  }
  finish_stmt(stmt)
  val
}

///|
pub fn Store::set_meta(
  self : Store,
  key : String,
  val : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO meta_kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, val)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let id_s = self.get_meta("bot_id")
  let id = @string.parse_int(id_s) catch { _ => 0 }
  let name = self.get_meta("bot_name")
  let token = self.get_meta("bot_token")
  { id, name, token }
}

///|
pub fn Store::save_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_meta("bot_id", cfg.id.to_string())
  self.set_meta("bot_name", cfg.name)
  self.set_meta("bot_token", cfg.token)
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
    "INSERT INTO known_admins(userid,seen_at) VALUES(?,?) ON CONFLICT(userid) DO UPDATE SET seen_at = excluded.seen_at",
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
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBinding] {
  let out : Array[RoleBinding] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,userid,role,depot_id,granted_by,created_at FROM role_bindings WHERE userid = ?",
  ) catch {
    _ => return out
  }
  bind_int(stmt, 1, userid)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      role: col_str(stmt, 2),
      depot_id: col_str(stmt, 3),
      granted_by: col_int(stmt, 4),
      created_at: col_str(stmt, 5),
    })
  }
  finish_stmt(stmt)
  out
}
