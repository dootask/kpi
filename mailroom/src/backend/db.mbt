///|
/// SQLite WAL core persistence layer for Mailroom (收发室).
/// Covers schema, seed data, depots/shelves/roles, inbound intake, multi-unit splitting,
/// pickup code rotation, one-time proxy grants, cooldown rate-limiting, partial handover,
/// carrier return receipts, and mispickup disputes with immutable custody history.

///|
pub struct Store {
  conn : @sqlite3.Connection
  upload_dir : String
  default_timezone : String
  photo_retention_days : Int32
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
fn col_bool(stmt : @sqlite3.Statement, index : Int32) -> Bool {
  col_int(stmt, index) != 0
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
fn bind_int64(stmt : @sqlite3.Statement, index : Int32, val : Int64) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val)) catch { _ => () }
}

///|
fn bind_double(stmt : @sqlite3.Statement, index : Int32, val : Double) -> Unit {
  stmt.bind(index~, @sqlite3.Real(val)) catch { _ => () }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(if val { 1L } else { 0L })) catch { _ => () }
}

///|
fn run_stmt(stmt : @sqlite3.Statement) -> Unit raise @plugin_kit.ApiFail {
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
fn last_changes(conn : @sqlite3.Connection) -> Int32 {
  let stmt = prepare_stmt(conn, "SELECT changes()") catch { _ => return 0 }
  let mut count : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    count = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  count
}

///|
fn last_insert_rowid(conn : @sqlite3.Connection) -> Int32 {
  let stmt = prepare_stmt(conn, "SELECT last_insert_rowid()") catch {
    _ => return 0
  }
  let mut id : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    id = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  id
}

///|
pub fn Store::open(
  db_path : String,
  upload_dir~ : String = "/tmp/mailroom-uploads",
  default_timezone~ : String = "Asia/Shanghai",
  photo_retention_days~ : Int32 = 7,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite DB '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
  )
  let store : Store = {
    conn,
    upload_dir,
    default_timezone,
    photo_retention_days: if photo_retention_days > 0 {
      photo_retention_days
    } else {
      7
    },
  }
  store.init_schema()
  store.ensure_baseline_defaults()
  if !skip_seed {
    store.seed_demo_if_empty()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let ddl =
    #|CREATE TABLE IF NOT EXISTS depots (
    #|  id INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  code TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  campus TEXT NOT NULL DEFAULT '',
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  photo_retention_days INTEGER NOT NULL DEFAULT 7,
    #|  remind_hours TEXT NOT NULL DEFAULT '24,72',
    #|  max_code_failures INTEGER NOT NULL DEFAULT 5,
    #|  cooldown_seconds INTEGER NOT NULL DEFAULT 300,
    #|  group_dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS shelves (
    #|  id INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  depot_id INTEGER NOT NULL REFERENCES depots(id),
    #|  code TEXT NOT NULL,
    #|  zone TEXT NOT NULL DEFAULT 'A',
    #|  rack_type TEXT NOT NULL DEFAULT 'standard',
    #|  capacity INTEGER NOT NULL DEFAULT 40,
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(depot_id, code)
    #|);
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  userid INTEGER NOT NULL,
    #|  nickname TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL,
    #|  depot_id INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(userid, role, depot_id)
    #|);
    #|CREATE TABLE IF NOT EXISTS directory_users (
    #|  userid INTEGER PRIMARY KEY,
    #|  nickname TEXT NOT NULL,
    #|  avatar TEXT NOT NULL DEFAULT '',
    #|  department_id INTEGER NOT NULL DEFAULT 0,
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  phone_tail TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS parcels (
    #|  id TEXT PRIMARY KEY,
    #|  parcel_no TEXT NOT NULL UNIQUE,
    #|  depot_id INTEGER NOT NULL REFERENCES depots(id),
    #|  carrier TEXT NOT NULL,
    #|  tracking_no TEXT NOT NULL,
    #|  tracking_no_norm TEXT NOT NULL,
    #|  unit_count INTEGER NOT NULL DEFAULT 1,
    #|  picked_unit_count INTEGER NOT NULL DEFAULT 0,
    #|  recipient_userid INTEGER NOT NULL DEFAULT 0,
    #|  recipient_name TEXT NOT NULL DEFAULT '',
    #|  recipient_dept TEXT NOT NULL DEFAULT '',
    #|  recipient_tail TEXT NOT NULL DEFAULT '',
    #|  shelf_id INTEGER NOT NULL DEFAULT 0,
    #|  shelf_code TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'ready',
    #|  is_cold INTEGER NOT NULL DEFAULT 0,
    #|  is_valuable INTEGER NOT NULL DEFAULT 0,
    #|  is_damaged INTEGER NOT NULL DEFAULT 0,
    #|  damage_confirmed INTEGER NOT NULL DEFAULT 0,
    #|  dispute_frozen INTEGER NOT NULL DEFAULT 0,
    #|  batch_no TEXT NOT NULL DEFAULT '',
    #|  pickup_code_hash TEXT NOT NULL DEFAULT '',
    #|  pickup_code_plain TEXT NOT NULL DEFAULT '',
    #|  pickup_code_version INTEGER NOT NULL DEFAULT 1,
    #|  code_expires_at TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  arrived_at TEXT NOT NULL,
    #|  notified_at TEXT NOT NULL DEFAULT '',
    #|  reminded_24h INTEGER NOT NULL DEFAULT 0,
    #|  reminded_72h INTEGER NOT NULL DEFAULT 0,
    #|  returned_receipt_no TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_parcels_active_dedup
    #|  ON parcels(depot_id, carrier, tracking_no_norm)
    #|  WHERE status NOT IN ('picked', 'returned', 'voided');
    #|CREATE INDEX IF NOT EXISTS idx_parcels_depot_status ON parcels(depot_id, status, arrived_at);
    #|CREATE INDEX IF NOT EXISTS idx_parcels_recipient ON parcels(recipient_userid, status);
    #|CREATE INDEX IF NOT EXISTS idx_parcels_tracking ON parcels(tracking_no_norm);
    #|CREATE TABLE IF NOT EXISTS package_units (
    #|  id TEXT PRIMARY KEY,
    #|  parcel_id TEXT NOT NULL REFERENCES parcels(id),
    #|  unit_index INTEGER NOT NULL,
    #|  unit_code TEXT NOT NULL UNIQUE,
    #|  shelf_id INTEGER NOT NULL DEFAULT 0,
    #|  shelf_code TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'stored',
    #|  picked_by INTEGER NOT NULL DEFAULT 0,
    #|  picked_by_name TEXT NOT NULL DEFAULT '',
    #|  picked_at TEXT NOT NULL DEFAULT '',
    #|  signature_note TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(parcel_id, unit_index)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_units_parcel ON package_units(parcel_id, status);
    #|CREATE TABLE IF NOT EXISTS custody_events (
    #|  id TEXT PRIMARY KEY,
    #|  parcel_id TEXT NOT NULL REFERENCES parcels(id),
    #|  unit_id TEXT NOT NULL DEFAULT '',
    #|  depot_id INTEGER NOT NULL,
    #|  event_type TEXT NOT NULL,
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  from_status TEXT NOT NULL DEFAULT '',
    #|  to_status TEXT NOT NULL DEFAULT '',
    #|  detail TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_custody_parcel ON custody_events(parcel_id, created_at);
    #|CREATE TABLE IF NOT EXISTS pickup_grants (
    #|  id TEXT PRIMARY KEY,
    #|  parcel_id TEXT NOT NULL REFERENCES parcels(id),
    #|  depot_id INTEGER NOT NULL,
    #|  grantor_userid INTEGER NOT NULL,
    #|  grantor_name TEXT NOT NULL DEFAULT '',
    #|  delegate_userid INTEGER NOT NULL DEFAULT 0,
    #|  delegate_name TEXT NOT NULL DEFAULT '',
    #|  token_hash TEXT NOT NULL UNIQUE,
    #|  share_token TEXT NOT NULL DEFAULT '',
    #|  short_code_hash TEXT NOT NULL,
    #|  short_code_plain TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  expires_at TEXT NOT NULL,
    #|  used_at TEXT NOT NULL DEFAULT '',
    #|  revoked_at TEXT NOT NULL DEFAULT '',
    #|  revoke_reason TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_grants_parcel ON pickup_grants(parcel_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_grants_code ON pickup_grants(depot_id, short_code_hash);
    #|CREATE TABLE IF NOT EXISTS invalidated_codes (
    #|  id INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  depot_id INTEGER NOT NULL,
    #|  parcel_id TEXT NOT NULL,
    #|  code_hash TEXT NOT NULL,
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  invalidated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_invalid_codes ON invalidated_codes(depot_id, code_hash);
    #|CREATE TABLE IF NOT EXISTS code_verify_attempts (
    #|  depot_id INTEGER NOT NULL,
    #|  actor_key TEXT NOT NULL,
    #|  fail_count INTEGER NOT NULL DEFAULT 0,
    #|  locked_until_ms INTEGER NOT NULL DEFAULT 0,
    #|  updated_at TEXT NOT NULL,
    #|  PRIMARY KEY (depot_id, actor_key)
    #|);
    #|CREATE TABLE IF NOT EXISTS parcel_photos (
    #|  id TEXT PRIMARY KEY,
    #|  parcel_id TEXT NOT NULL REFERENCES parcels(id),
    #|  depot_id INTEGER NOT NULL,
    #|  kind TEXT NOT NULL DEFAULT 'damage',
    #|  file_key TEXT NOT NULL,
    #|  filename TEXT NOT NULL,
    #|  mime TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL DEFAULT 0,
    #|  sha256 TEXT NOT NULL DEFAULT '',
    #|  retain_until TEXT NOT NULL,
    #|  deleted_at TEXT NOT NULL DEFAULT '',
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_photos_parcel ON parcel_photos(parcel_id);
    #|CREATE TABLE IF NOT EXISTS disputes (
    #|  id TEXT PRIMARY KEY,
    #|  parcel_id TEXT NOT NULL REFERENCES parcels(id),
    #|  depot_id INTEGER NOT NULL,
    #|  opened_by INTEGER NOT NULL,
    #|  opened_by_name TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  witness_userid INTEGER NOT NULL DEFAULT 0,
    #|  witness_name TEXT NOT NULL DEFAULT '',
    #|  resolution_note TEXT NOT NULL DEFAULT '',
    #|  reissued_code TEXT NOT NULL DEFAULT '',
    #|  task_id INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  resolved_at TEXT NOT NULL DEFAULT ''
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_disputes_depot ON disputes(depot_id, status);
    #|CREATE TABLE IF NOT EXISTS outbound_shipments (
    #|  id TEXT PRIMARY KEY,
    #|  shipment_no TEXT NOT NULL UNIQUE,
    #|  depot_id INTEGER NOT NULL REFERENCES depots(id),
    #|  sender_userid INTEGER NOT NULL,
    #|  sender_name TEXT NOT NULL DEFAULT '',
    #|  department_id INTEGER NOT NULL DEFAULT 0,
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  recipient_name TEXT NOT NULL,
    #|  recipient_phone_tail TEXT NOT NULL DEFAULT '',
    #|  destination TEXT NOT NULL,
    #|  carrier TEXT NOT NULL DEFAULT '',
    #|  tracking_no TEXT NOT NULL DEFAULT '',
    #|  weight_kg REAL NOT NULL DEFAULT 0,
    #|  fee_cents INTEGER NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  cost_center TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'requested',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  handed_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_outbound_depot ON outbound_shipments(depot_id, status, created_at);
    #|CREATE TABLE IF NOT EXISTS inventory_counts (
    #|  id TEXT PRIMARY KEY,
    #|  count_no TEXT NOT NULL UNIQUE,
    #|  depot_id INTEGER NOT NULL REFERENCES depots(id),
    #|  shift_name TEXT NOT NULL DEFAULT '早班交接',
    #|  shelf_id INTEGER NOT NULL DEFAULT 0,
    #|  shelf_code TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'in_progress',
    #|  started_by INTEGER NOT NULL,
    #|  started_by_name TEXT NOT NULL DEFAULT '',
    #|  handover_to INTEGER NOT NULL DEFAULT 0,
    #|  handover_to_name TEXT NOT NULL DEFAULT '',
    #|  handover_note TEXT NOT NULL DEFAULT '',
    #|  expected_total INTEGER NOT NULL DEFAULT 0,
    #|  scanned_total INTEGER NOT NULL DEFAULT 0,
    #|  auto_reconciled_total INTEGER NOT NULL DEFAULT 0,
    #|  missing_total INTEGER NOT NULL DEFAULT 0,
    #|  extra_total INTEGER NOT NULL DEFAULT 0,
    #|  started_at TEXT NOT NULL,
    #|  completed_at TEXT NOT NULL DEFAULT ''
    #|);
    #|CREATE TABLE IF NOT EXISTS inventory_count_items (
    #|  id TEXT PRIMARY KEY,
    #|  count_id TEXT NOT NULL REFERENCES inventory_counts(id),
    #|  parcel_id TEXT NOT NULL DEFAULT '',
    #|  parcel_no TEXT NOT NULL DEFAULT '',
    #|  tracking_no TEXT NOT NULL DEFAULT '',
    #|  unit_id TEXT NOT NULL DEFAULT '',
    #|  unit_code TEXT NOT NULL DEFAULT '',
    #|  expected_shelf_code TEXT NOT NULL DEFAULT '',
    #|  scanned_shelf_code TEXT NOT NULL DEFAULT '',
    #|  result TEXT NOT NULL DEFAULT 'pending',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  scanned_at TEXT NOT NULL DEFAULT ''
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_count_items ON inventory_count_items(count_id, result);
    #|CREATE TABLE IF NOT EXISTS audit_logs (
    #|  id TEXT PRIMARY KEY,
    #|  depot_id INTEGER NOT NULL DEFAULT 0,
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  action TEXT NOT NULL,
    #|  target_type TEXT NOT NULL,
    #|  target_id TEXT NOT NULL,
    #|  before_state TEXT NOT NULL DEFAULT '',
    #|  after_state TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at DESC);
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  key TEXT NOT NULL,
    #|  actor_userid INTEGER NOT NULL,
    #|  method TEXT NOT NULL,
    #|  path TEXT NOT NULL,
    #|  payload_hash TEXT NOT NULL,
    #|  status_code INTEGER NOT NULL,
    #|  response_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  PRIMARY KEY (key, actor_userid, method, path)
    #|);
  exec_sql(self.conn, ddl)
}

///|
fn Store::ensure_baseline_defaults(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM depots")
  let mut cnt : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    cnt = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  if cnt > 0 {
    return
  }
  let now = @plugin_kit.now_iso()
  let d1 = self.create_depot_raw(
    "HQ-A",
    "总部大厦收发室",
    "总部园区",
    self.default_timezone,
    self.photo_retention_days,
    "24,72",
    5,
    300,
    now,
  )
  let _ = self.create_shelf_raw(d1, "A-01", "标准区", "standard", 50, now)
  let _ = self.create_shelf_raw(d1, "A-02", "标准区", "standard", 50, now)
  let _ = self.create_shelf_raw(d1, "C-01", "冷藏柜", "cold", 20, now)
  let _ = self.create_shelf_raw(d1, "V-01", "贵重保险柜", "valuable", 15, now)
  let _ = self.create_shelf_raw(d1, "Q-01", "异常隔离区", "quarantine", 20, now)
}

///|
fn Store::seed_demo_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM parcels")
  let mut cnt : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    cnt = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  if cnt > 0 {
    return
  }
  let now = @plugin_kit.now_iso()
  let now_ms = @plugin_kit.now_ms()
  let ago_30h = @plugin_kit.format_iso_sec((now_ms - 30L * 3_600_000L) / 1000L)
  let ago_80h = @plugin_kit.format_iso_sec((now_ms - 80L * 3_600_000L) / 1000L)
  let expires_7d = @plugin_kit.format_iso_sec(
    (now_ms + 7L * 86_400_000L) / 1000L,
  )

  // Ensure second campus RD-B for multi-site demo
  let d2 = self.create_depot_raw(
    "RD-B",
    "研发园区收发室",
    "东区研发园",
    self.default_timezone,
    self.photo_retention_days,
    "24,72",
    5,
    300,
    now,
  )
  let _ = self.create_shelf_raw(d2, "B-01", "标准区", "standard", 40, now)
  let _ = self.create_shelf_raw(d2, "B-COLD", "冷藏柜", "cold", 15, now)
  let _ = self.create_shelf_raw(d2, "B-VAL", "贵重柜", "valuable", 10, now)

  // Seed directory users including duplicate-name pair (张敏) with distinct dept + phone tail
  let users : Array[(Int32, String, Int32, String, String)] = [
    (1001, "张敏", 10, "产品研发部", "4821"),
    (1002, "张敏", 20, "市场品牌部", "9305"),
    (1003, "林致远", 10, "产品研发部", "6174"),
    (1004, "苏晚晴", 30, "财务法务部", "2289"),
    (1005, "陈泊宁", 40, "行政运营部", "7710"),
  ]
  for u in users {
    self.upsert_directory_user({
      userid: u.0,
      nickname: u.1,
      avatar: "",
      department_id: u.2,
      department_name: u.3,
      phone_tail: u.4,
      status: "active",
      updated_at: now,
    })
  }

  let shelves_hq = self.list_shelves(depot_id=1)
  let shelf_a1 = if shelves_hq.length() > 0 { shelves_hq[0].id } else { 1 }
  let shelf_cold = if shelves_hq.length() > 2 { shelves_hq[2].id } else { shelf_a1 }
  let shelf_val = if shelves_hq.length() > 3 { shelves_hq[3].id } else { shelf_a1 }
  let shelf_quar = if shelves_hq.length() > 4 { shelves_hq[4].id } else { shelf_a1 }
  let shelves_rd = self.list_shelves(depot_id=d2)
  let shelf_b1 = if shelves_rd.length() > 0 { shelves_rd[0].id } else { 1 }

  // 1. Multi-unit 3-piece parcel ready at HQ-A
  let _ = self.insert_seed_parcel(
    "pcl_demo_01", "PKG-2026-0001", 1, "顺丰速运", "SF1029384756", 3, 1001,
    "张敏", "产品研发部", "4821", shelf_a1, "A-01", "ready", false, false, false,
    "BATCH-DEMO-1", "K8M4P2", expires_7d, "显示器及配件共3箱", now,
  )
  // 2. Cold-chain overdue 30h parcel at HQ-A
  let _ = self.insert_seed_parcel(
    "pcl_demo_02", "PKG-2026-0002", 1, "京东物流", "JD0088123490", 1, 1003,
    "林致远", "产品研发部", "6174", shelf_cold, "C-01", "ready", true, false, false,
    "BATCH-DEMO-1", "C3N7Q9", expires_7d, "冷链样品，请尽快领取", ago_30h,
  )
  // 3. Valuable parcel (no proxy allowed) at HQ-A
  let _ = self.insert_seed_parcel(
    "pcl_demo_03", "PKG-2026-0003", 1, "顺丰速运", "SF9981203411", 1, 1004,
    "苏晚晴", "财务法务部", "2289", shelf_val, "V-01", "ready", false, true, false,
    "BATCH-DEMO-1", "V6R2W8", expires_7d, "高价值合同原件与加密狗", ago_80h,
  )
  // 4. Unclaimed parcel (ambiguous duplicate name)
  let _ = self.insert_seed_parcel(
    "pcl_demo_04", "PKG-2026-0004", 1, "中通快递", "ZTO7739102834", 1, 0,
    "张敏(待核对)", "", "未知", shelf_a1, "A-01", "unclaimed", false, false, false,
    "BATCH-DEMO-1", "", expires_7d, "面单仅写张敏无尾号，待认领", ago_30h,
  )
  // 5. Damaged quarantined parcel
  let _ = self.insert_seed_parcel(
    "pcl_demo_05", "PKG-2026-0005", 1, "圆通速递", "YT5519283746", 1, 1002,
    "张敏", "市场品牌部", "9305", shelf_quar, "Q-01", "quarantined", false, false,
    true, "BATCH-DEMO-1", "Q4T9H5", expires_7d, "外箱边角压损，已隔离待收件人确认",
    now,
  )
  // 6. Campus RD-B parcel (for cross-site isolation verification)
  let _ = self.insert_seed_parcel(
    "pcl_demo_06", "PKG-2026-0006", d2, "顺丰速运", "SF7700112233", 2, 1003,
    "林致远", "产品研发部", "6174", shelf_b1, "B-01", "ready", false, false, false,
    "BATCH-DEMO-2", "R5Y8K3", expires_7d, "研发测试主板2盒", now,
  )

  // Seed outbound shipments for cost allocation demo
  let s1 = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO outbound_shipments (id, shipment_no, depot_id, sender_userid, sender_name, department_id, department_name, recipient_name, recipient_phone_tail, destination, carrier, tracking_no, weight_kg, fee_cents, currency, cost_center, status, notes, handed_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(s1, 1, "out_demo_01")
  bind_str(s1, 2, "OUT-2026-0001")
  bind_int(s1, 3, 1)
  bind_int(s1, 4, 1001)
  bind_str(s1, 5, "张敏")
  bind_int(s1, 6, 10)
  bind_str(s1, 7, "产品研发部")
  bind_str(s1, 8, "合作硬件实验室")
  bind_str(s1, 9, "8012")
  bind_str(s1, 10, "深圳市南山区科技园")
  bind_str(s1, 11, "顺丰速运")
  bind_str(s1, 12, "SF8800192837")
  bind_double(s1, 13, 1.5)
  bind_int(s1, 14, 2300)
  bind_str(s1, 15, "CNY")
  bind_str(s1, 16, "CC-RD-01")
  bind_str(s1, 17, "handed_to_carrier")
  bind_str(s1, 18, "测试样机寄回")
  bind_str(s1, 19, now)
  bind_str(s1, 20, now)
  bind_str(s1, 21, now)
  run_stmt(s1)

  let s2 = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO outbound_shipments (id, shipment_no, depot_id, sender_userid, sender_name, department_id, department_name, recipient_name, recipient_phone_tail, destination, carrier, tracking_no, weight_kg, fee_cents, currency, cost_center, status, notes, handed_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(s2, 1, "out_demo_02")
  bind_str(s2, 2, "OUT-2026-0002")
  bind_int(s2, 3, 1)
  bind_int(s2, 4, 1004)
  bind_str(s2, 5, "苏晚晴")
  bind_int(s2, 6, 30)
  bind_str(s2, 7, "财务法务部")
  bind_str(s2, 8, "华东税务咨询所")
  bind_str(s2, 9, "3190")
  bind_str(s2, 10, "上海市浦东新区陆家嘴")
  bind_str(s2, 11, "EMS")
  bind_str(s2, 12, "")
  bind_double(s2, 13, 0.5)
  bind_int(s2, 14, 1800)
  bind_str(s2, 15, "CNY")
  bind_str(s2, 16, "CC-FIN-02")
  bind_str(s2, 17, "requested")
  bind_str(s2, 18, "年度审计回函原件")
  bind_str(s2, 19, "")
  bind_str(s2, 20, now)
  bind_str(s2, 21, now)
  run_stmt(s2)
}

///|
fn Store::insert_seed_parcel(
  self : Store,
  id : String,
  parcel_no : String,
  depot_id : Int32,
  carrier : String,
  tracking_no : String,
  unit_count : Int32,
  recipient_userid : Int32,
  recipient_name : String,
  recipient_dept : String,
  recipient_tail : String,
  shelf_id : Int32,
  shelf_code : String,
  status : String,
  is_cold : Bool,
  is_valuable : Bool,
  is_damaged : Bool,
  batch_no : String,
  pickup_code : String,
  code_expires_at : String,
  notes : String,
  arrived_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let code_hash = if pickup_code == "" { "" } else { hash_secret_code(pickup_code) }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO parcels (id, parcel_no, depot_id, carrier, tracking_no, tracking_no_norm, unit_count, picked_unit_count, recipient_userid, recipient_name, recipient_dept, recipient_tail, shelf_id, shelf_code, status, is_cold, is_valuable, is_damaged, damage_confirmed, dispute_frozen, batch_no, pickup_code_hash, pickup_code_plain, pickup_code_version, code_expires_at, notes, arrived_at, notified_at, created_by, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, parcel_no)
  bind_int(stmt, 3, depot_id)
  bind_str(stmt, 4, carrier)
  bind_str(stmt, 5, tracking_no)
  bind_str(stmt, 6, normalize_tracking_no(tracking_no))
  bind_int(stmt, 7, unit_count)
  bind_int(stmt, 8, 0)
  bind_int(stmt, 9, recipient_userid)
  bind_str(stmt, 10, recipient_name)
  bind_str(stmt, 11, recipient_dept)
  bind_str(stmt, 12, recipient_tail)
  bind_int(stmt, 13, shelf_id)
  bind_str(stmt, 14, shelf_code)
  bind_str(stmt, 15, status)
  bind_bool(stmt, 16, is_cold)
  bind_bool(stmt, 17, is_valuable)
  bind_bool(stmt, 18, is_damaged)
  bind_bool(stmt, 19, false)
  bind_bool(stmt, 20, false)
  bind_str(stmt, 21, batch_no)
  bind_str(stmt, 22, code_hash)
  bind_str(stmt, 23, pickup_code)
  bind_int(stmt, 24, 1)
  bind_str(stmt, 25, code_expires_at)
  bind_str(stmt, 26, notes)
  bind_str(stmt, 27, arrived_at)
  bind_str(stmt, 28, if recipient_userid > 0 { arrived_at } else { "" })
  bind_int(stmt, 29, 0)
  bind_int(stmt, 30, 1)
  bind_str(stmt, 31, arrived_at)
  bind_str(stmt, 32, arrived_at)
  run_stmt(stmt)

  let unit_status = if status == "quarantined" { "quarantined" } else { "stored" }
  for idx in 1..<=unit_count {
    let uid = "\{id}_u\{idx}"
    let ucode = "\{parcel_no}-\{idx}/\{unit_count}"
    let ustmt = prepare_stmt(
      self.conn,
      "INSERT INTO package_units (id, parcel_id, unit_index, unit_code, shelf_id, shelf_code, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
    )
    bind_str(ustmt, 1, uid)
    bind_str(ustmt, 2, id)
    bind_int(ustmt, 3, idx)
    bind_str(ustmt, 4, ucode)
    bind_int(ustmt, 5, shelf_id)
    bind_str(ustmt, 6, shelf_code)
    bind_str(ustmt, 7, unit_status)
    bind_str(ustmt, 8, arrived_at)
    bind_str(ustmt, 9, arrived_at)
    run_stmt(ustmt)
  }
  self.append_custody_event(
    "ev_seed_\{id}",
    id,
    "",
    depot_id,
    "arrived",
    0,
    "系统初始化",
    "",
    status,
    "演示包裹入库（共 \{unit_count} 件）",
    arrived_at,
  )
}

///|
fn Store::create_depot_raw(
  self : Store,
  code : String,
  name : String,
  campus : String,
  timezone : String,
  photo_retention_days : Int32,
  remind_hours : String,
  max_code_failures : Int32,
  cooldown_seconds : Int32,
  now : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO depots (code, name, campus, timezone, photo_retention_days, remind_hours, max_code_failures, cooldown_seconds, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,'active',?,?)",
  )
  bind_str(stmt, 1, code)
  bind_str(stmt, 2, name)
  bind_str(stmt, 3, campus)
  bind_str(stmt, 4, timezone)
  bind_int(stmt, 5, photo_retention_days)
  bind_str(stmt, 6, remind_hours)
  bind_int(stmt, 7, max_code_failures)
  bind_int(stmt, 8, cooldown_seconds)
  bind_str(stmt, 9, now)
  bind_str(stmt, 10, now)
  run_stmt(stmt)
  last_insert_rowid(self.conn)
}

///|
fn Store::create_shelf_raw(
  self : Store,
  depot_id : Int32,
  code : String,
  zone : String,
  rack_type : String,
  capacity : Int32,
  now : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO shelves (depot_id, code, zone, rack_type, capacity, status, created_at, updated_at) VALUES (?,?,?,?,?,'active',?,?)",
  )
  bind_int(stmt, 1, depot_id)
  bind_str(stmt, 2, code)
  bind_str(stmt, 3, zone)
  bind_str(stmt, 4, rack_type)
  bind_int(stmt, 5, capacity)
  bind_str(stmt, 6, now)
  bind_str(stmt, 7, now)
  run_stmt(stmt)
  last_insert_rowid(self.conn)
}

///|
pub fn Store::append_custody_event(
  self : Store,
  id : String,
  parcel_id : String,
  unit_id : String,
  depot_id : Int32,
  event_type : String,
  actor_userid : Int32,
  actor_name : String,
  from_status : String,
  to_status : String,
  detail : String,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO custody_events (id, parcel_id, unit_id, depot_id, event_type, actor_userid, actor_name, from_status, to_status, detail, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, parcel_id)
  bind_str(stmt, 3, unit_id)
  bind_int(stmt, 4, depot_id)
  bind_str(stmt, 5, event_type)
  bind_int(stmt, 6, actor_userid)
  bind_str(stmt, 7, actor_name)
  bind_str(stmt, 8, from_status)
  bind_str(stmt, 9, to_status)
  bind_str(stmt, 10, detail)
  bind_str(stmt, 11, created_at)
  run_stmt(stmt)
}

///|
pub fn Store::write_audit(
  self : Store,
  id : String,
  depot_id : Int32,
  actor_userid : Int32,
  actor_name : String,
  action : String,
  target_type : String,
  target_id : String,
  before_state : String,
  after_state : String,
  reason : String,
) -> Unit {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_logs (id, depot_id, actor_userid, actor_name, action, target_type, target_id, before_state, after_state, reason, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, depot_id)
  bind_int(stmt, 3, actor_userid)
  bind_str(stmt, 4, actor_name)
  bind_str(stmt, 5, action)
  bind_str(stmt, 6, target_type)
  bind_str(stmt, 7, target_id)
  bind_str(stmt, 8, before_state)
  bind_str(stmt, 9, after_state)
  bind_str(stmt, 10, reason)
  bind_str(stmt, 11, now)
  run_stmt(stmt) catch { _ => () }
}

///|
pub fn Store::list_depots(self : Store) -> Array[Depot] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, campus, timezone, photo_retention_days, remind_hours, max_code_failures, cooldown_seconds, group_dialog_id, status, created_at, updated_at FROM depots ORDER BY id ASC",
  )
  let out : Array[Depot] = []
  try {
    while stmt.step() {
      out.push({
        id: col_int(stmt, 0),
        code: col_str(stmt, 1),
        name: col_str(stmt, 2),
        campus: col_str(stmt, 3),
        timezone: col_str(stmt, 4),
        photo_retention_days: col_int(stmt, 5),
        remind_hours: col_str(stmt, 6),
        max_code_failures: col_int(stmt, 7),
        cooldown_seconds: col_int(stmt, 8),
        group_dialog_id: col_int(stmt, 9),
        status: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
        updated_at: col_str(stmt, 12),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_depots failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_depot(self : Store, id : Int32) -> Depot? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, campus, timezone, photo_retention_days, remind_hours, max_code_failures, cooldown_seconds, group_dialog_id, status, created_at, updated_at FROM depots WHERE id = ?",
  )
  bind_int(stmt, 1, id)
  let mut res : Depot? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_int(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      campus: col_str(stmt, 3),
      timezone: col_str(stmt, 4),
      photo_retention_days: col_int(stmt, 5),
      remind_hours: col_str(stmt, 6),
      max_code_failures: col_int(stmt, 7),
      cooldown_seconds: col_int(stmt, 8),
      group_dialog_id: col_int(stmt, 9),
      status: col_str(stmt, 10),
      created_at: col_str(stmt, 11),
      updated_at: col_str(stmt, 12),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::save_depot(
  self : Store,
  id : Int32,
  code : String,
  name : String,
  campus : String,
  timezone : String,
  photo_retention_days : Int32,
  remind_hours : String,
  max_code_failures : Int32,
  cooldown_seconds : Int32,
  group_dialog_id : Int32,
) -> Depot raise @plugin_kit.ApiFail {
  if code.trim().to_owned() == "" || name.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_DEPOT", "站点编码和名称不能为空")
  }
  let now = @plugin_kit.now_iso()
  let ret = if photo_retention_days > 0 { photo_retention_days } else { 7 }
  let max_fail = if max_code_failures > 0 { max_code_failures } else { 5 }
  let cd = if cooldown_seconds > 0 { cooldown_seconds } else { 300 }
  let tz = if timezone.trim().to_owned() == "" {
    self.default_timezone
  } else {
    timezone.trim().to_owned()
  }
  let rh = if remind_hours.trim().to_owned() == "" { "24,72" } else { remind_hours }

  let target_id = if id > 0 {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE depots SET code=?, name=?, campus=?, timezone=?, photo_retention_days=?, remind_hours=?, max_code_failures=?, cooldown_seconds=?, group_dialog_id=?, updated_at=? WHERE id=?",
    )
    bind_str(stmt, 1, code.to_upper())
    bind_str(stmt, 2, name)
    bind_str(stmt, 3, campus)
    bind_str(stmt, 4, tz)
    bind_int(stmt, 5, ret)
    bind_str(stmt, 6, rh)
    bind_int(stmt, 7, max_fail)
    bind_int(stmt, 8, cd)
    bind_int(stmt, 9, group_dialog_id)
    bind_str(stmt, 10, now)
    bind_int(stmt, 11, id)
    run_stmt(stmt)
    id
  } else {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO depots (code, name, campus, timezone, photo_retention_days, remind_hours, max_code_failures, cooldown_seconds, group_dialog_id, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,'active',?,?)",
    )
    bind_str(stmt, 1, code.to_upper())
    bind_str(stmt, 2, name)
    bind_str(stmt, 3, campus)
    bind_str(stmt, 4, tz)
    bind_int(stmt, 5, ret)
    bind_str(stmt, 6, rh)
    bind_int(stmt, 7, max_fail)
    bind_int(stmt, 8, cd)
    bind_int(stmt, 9, group_dialog_id)
    bind_str(stmt, 10, now)
    bind_str(stmt, 11, now)
    run_stmt(stmt) catch {
      _ => raise @plugin_kit.Conflict("DEPOT_CODE_EXISTS", "站点编码已存在")
    }
    last_insert_rowid(self.conn)
  }
  match self.get_depot(target_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("站点不存在")
  }
}

///|
pub fn Store::list_shelves(
  self : Store,
  depot_id~ : Int32 = 0,
) -> Array[Shelf] raise @plugin_kit.ApiFail {
  let sql = if depot_id > 0 {
    "SELECT s.id, s.depot_id, d.name, s.code, s.zone, s.rack_type, s.capacity, (SELECT COUNT(*) FROM package_units u WHERE u.shelf_id = s.id AND u.status IN ('stored','quarantined')) AS occupied, s.status, s.created_at, s.updated_at FROM shelves s JOIN depots d ON d.id = s.depot_id WHERE s.depot_id = ? ORDER BY s.code ASC"
  } else {
    "SELECT s.id, s.depot_id, d.name, s.code, s.zone, s.rack_type, s.capacity, (SELECT COUNT(*) FROM package_units u WHERE u.shelf_id = s.id AND u.status IN ('stored','quarantined')) AS occupied, s.status, s.created_at, s.updated_at FROM shelves s JOIN depots d ON d.id = s.depot_id ORDER BY s.depot_id ASC, s.code ASC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if depot_id > 0 {
    bind_int(stmt, 1, depot_id)
  }
  let out : Array[Shelf] = []
  try {
    while stmt.step() {
      out.push({
        id: col_int(stmt, 0),
        depot_id: col_int(stmt, 1),
        depot_name: col_str(stmt, 2),
        code: col_str(stmt, 3),
        zone: col_str(stmt, 4),
        rack_type: col_str(stmt, 5),
        capacity: col_int(stmt, 6),
        occupied: col_int(stmt, 7),
        status: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
        updated_at: col_str(stmt, 10),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_shelves failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::find_shelf_by_code(
  self : Store,
  depot_id : Int32,
  code : String,
) -> Shelf? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.depot_id, d.name, s.code, s.zone, s.rack_type, s.capacity, 0, s.status, s.created_at, s.updated_at FROM shelves s JOIN depots d ON d.id = s.depot_id WHERE s.depot_id = ? AND UPPER(s.code) = UPPER(?)",
  )
  bind_int(stmt, 1, depot_id)
  bind_str(stmt, 2, code.trim().to_owned())
  let mut res : Shelf? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_int(stmt, 0),
      depot_id: col_int(stmt, 1),
      depot_name: col_str(stmt, 2),
      code: col_str(stmt, 3),
      zone: col_str(stmt, 4),
      rack_type: col_str(stmt, 5),
      capacity: col_int(stmt, 6),
      occupied: col_int(stmt, 7),
      status: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
      updated_at: col_str(stmt, 10),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::get_shelf(self : Store, id : Int32) -> Shelf? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.depot_id, d.name, s.code, s.zone, s.rack_type, s.capacity, 0, s.status, s.created_at, s.updated_at FROM shelves s JOIN depots d ON d.id = s.depot_id WHERE s.id = ?",
  )
  bind_int(stmt, 1, id)
  let mut res : Shelf? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_int(stmt, 0),
      depot_id: col_int(stmt, 1),
      depot_name: col_str(stmt, 2),
      code: col_str(stmt, 3),
      zone: col_str(stmt, 4),
      rack_type: col_str(stmt, 5),
      capacity: col_int(stmt, 6),
      occupied: col_int(stmt, 7),
      status: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
      updated_at: col_str(stmt, 10),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::upsert_shelf(
  self : Store,
  depot_id : Int32,
  code : String,
  zone : String,
  rack_type : String,
  capacity : Int32,
) -> Shelf raise @plugin_kit.ApiFail {
  let c = code.trim().to_owned().to_upper()
  if depot_id <= 0 || c == "" {
    raise @plugin_kit.BadRequest("INVALID_SHELF", "必须指定站点与货架编码")
  }
  let rt = if rack_type == "cold" ||
    rack_type == "valuable" ||
    rack_type == "quarantine" {
    rack_type
  } else {
    "standard"
  }
  let cap = if capacity > 0 { capacity } else { 40 }
  let z = if zone.trim().to_owned() == "" { "A" } else { zone.trim().to_owned() }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO shelves (depot_id, code, zone, rack_type, capacity, status, created_at, updated_at) VALUES (?,?,?,?,?,'active',?,?) ON CONFLICT(depot_id, code) DO UPDATE SET zone=excluded.zone, rack_type=excluded.rack_type, capacity=excluded.capacity, updated_at=excluded.updated_at",
  )
  bind_int(stmt, 1, depot_id)
  bind_str(stmt, 2, c)
  bind_str(stmt, 3, z)
  bind_str(stmt, 4, rt)
  bind_int(stmt, 5, cap)
  bind_str(stmt, 6, now)
  bind_str(stmt, 7, now)
  run_stmt(stmt)
  match self.find_shelf_by_code(depot_id, c) {
    Some(s) => s
    None => raise @plugin_kit.Internal("货架保存失败")
  }
}

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBinding] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.userid, r.nickname, r.role, r.depot_id, COALESCE(d.name, '全站点'), r.created_at FROM role_bindings r LEFT JOIN depots d ON d.id = r.depot_id WHERE r.userid = ? ORDER BY r.id ASC",
  )
  bind_int(stmt, 1, userid)
  let out : Array[RoleBinding] = []
  try {
    while stmt.step() {
      out.push({
        id: col_int(stmt, 0),
        userid: col_int(stmt, 1),
        nickname: col_str(stmt, 2),
        role: col_str(stmt, 3),
        depot_id: col_int(stmt, 4),
        depot_name: col_str(stmt, 5),
        created_at: col_str(stmt, 6),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("role bindings failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_role_bindings(
  self : Store,
) -> Array[RoleBinding] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.userid, r.nickname, r.role, r.depot_id, COALESCE(d.name, '全站点'), r.created_at FROM role_bindings r LEFT JOIN depots d ON d.id = r.depot_id ORDER BY r.id DESC",
  )
  let out : Array[RoleBinding] = []
  try {
    while stmt.step() {
      out.push({
        id: col_int(stmt, 0),
        userid: col_int(stmt, 1),
        nickname: col_str(stmt, 2),
        role: col_str(stmt, 3),
        depot_id: col_int(stmt, 4),
        depot_name: col_str(stmt, 5),
        created_at: col_str(stmt, 6),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_role_bindings failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::add_role_binding(
  self : Store,
  userid : Int32,
  nickname : String,
  role : String,
  depot_id : Int32,
) -> RoleBinding raise @plugin_kit.ApiFail {
  if userid <= 0 {
    raise @plugin_kit.BadRequest("INVALID_USER", "请选择有效成员")
  }
  if role != "admin" &&
    role != "supervisor" &&
    role != "clerk" &&
    role != "finance" {
    raise @plugin_kit.BadRequest("INVALID_ROLE", "不支持的角色类型")
  }
  if (role == "clerk" || role == "supervisor") && depot_id <= 0 {
    raise @plugin_kit.BadRequest(
      "DEPOT_REQUIRED",
      "站点前台与站点主管必须绑定所属站点园区",
    )
  }
  let effective_depot = if role == "admin" || role == "finance" {
    0
  } else {
    depot_id
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings (userid, nickname, role, depot_id, created_at) VALUES (?,?,?,?,?) ON CONFLICT(userid, role, depot_id) DO UPDATE SET nickname=excluded.nickname",
  )
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, nickname)
  bind_str(stmt, 3, role)
  bind_int(stmt, 4, effective_depot)
  bind_str(stmt, 5, now)
  run_stmt(stmt)
  let list = self.get_user_role_bindings(userid)
  for b in list {
    if b.role == role && b.depot_id == effective_depot {
      return b
    }
  }
  raise @plugin_kit.Internal("保存角色绑定失败")
}

///|
pub fn Store::delete_role_binding(
  self : Store,
  id : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "DELETE FROM role_bindings WHERE id = ?")
  bind_int(stmt, 1, id)
  run_stmt(stmt)
}

///|
pub fn Store::upsert_directory_user(
  self : Store,
  u : DirectoryUser,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO directory_users (userid, nickname, avatar, department_id, department_name, phone_tail, status, updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(userid) DO UPDATE SET nickname=excluded.nickname, avatar=CASE WHEN excluded.avatar != '' THEN excluded.avatar ELSE directory_users.avatar END, department_id=CASE WHEN excluded.department_id > 0 THEN excluded.department_id ELSE directory_users.department_id END, department_name=CASE WHEN excluded.department_name != '' THEN excluded.department_name ELSE directory_users.department_name END, phone_tail=CASE WHEN excluded.phone_tail != '' THEN excluded.phone_tail ELSE directory_users.phone_tail END, updated_at=excluded.updated_at",
  )
  bind_int(stmt, 1, u.userid)
  bind_str(stmt, 2, u.nickname)
  bind_str(stmt, 3, u.avatar)
  bind_int(stmt, 4, u.department_id)
  bind_str(stmt, 5, u.department_name)
  bind_str(stmt, 6, u.phone_tail)
  bind_str(stmt, 7, u.status)
  bind_str(stmt, 8, u.updated_at)
  run_stmt(stmt)
}

///|
pub fn Store::list_directory_users(
  self : Store,
  keyword~ : String = "",
) -> Array[DirectoryUser] raise @plugin_kit.ApiFail {
  let kw = keyword.trim().to_owned()
  let stmt = if kw != "" {
    let s = prepare_stmt(
      self.conn,
      "SELECT userid, nickname, avatar, department_id, department_name, phone_tail, status, updated_at FROM directory_users WHERE nickname LIKE ? OR department_name LIKE ? OR phone_tail LIKE ? ORDER BY nickname ASC, userid ASC LIMIT 100",
    )
    let pat = "%\{kw}%"
    bind_str(s, 1, pat)
    bind_str(s, 2, pat)
    bind_str(s, 3, pat)
    s
  } else {
    prepare_stmt(
      self.conn,
      "SELECT userid, nickname, avatar, department_id, department_name, phone_tail, status, updated_at FROM directory_users ORDER BY nickname ASC, userid ASC LIMIT 200",
    )
  }
  let out : Array[DirectoryUser] = []
  try {
    while stmt.step() {
      out.push({
        userid: col_int(stmt, 0),
        nickname: col_str(stmt, 1),
        avatar: col_str(stmt, 2),
        department_id: col_int(stmt, 3),
        department_name: col_str(stmt, 4),
        phone_tail: col_str(stmt, 5),
        status: col_str(stmt, 6),
        updated_at: col_str(stmt, 7),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_directory_users failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_directory_user(
  self : Store,
  userid : Int32,
) -> DirectoryUser? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid, nickname, avatar, department_id, department_name, phone_tail, status, updated_at FROM directory_users WHERE userid = ?",
  )
  bind_int(stmt, 1, userid)
  let mut res : DirectoryUser? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      userid: col_int(stmt, 0),
      nickname: col_str(stmt, 1),
      avatar: col_str(stmt, 2),
      department_id: col_int(stmt, 3),
      department_name: col_str(stmt, 4),
      phone_tail: col_str(stmt, 5),
      status: col_str(stmt, 6),
      updated_at: col_str(stmt, 7),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
fn read_parcel_row(stmt : @sqlite3.Statement) -> Parcel {
  {
    id: col_str(stmt, 0),
    parcel_no: col_str(stmt, 1),
    depot_id: col_int(stmt, 2),
    depot_name: col_str(stmt, 3),
    carrier: col_str(stmt, 4),
    tracking_no: col_str(stmt, 5),
    tracking_no_norm: col_str(stmt, 6),
    unit_count: col_int(stmt, 7),
    picked_unit_count: col_int(stmt, 8),
    recipient_userid: col_int(stmt, 9),
    recipient_name: col_str(stmt, 10),
    recipient_dept: col_str(stmt, 11),
    recipient_tail: col_str(stmt, 12),
    shelf_id: col_int(stmt, 13),
    shelf_code: col_str(stmt, 14),
    status: col_str(stmt, 15),
    is_cold: col_bool(stmt, 16),
    is_valuable: col_bool(stmt, 17),
    is_damaged: col_bool(stmt, 18),
    damage_confirmed: col_bool(stmt, 19),
    dispute_frozen: col_bool(stmt, 20),
    batch_no: col_str(stmt, 21),
    pickup_code_plain: col_str(stmt, 22),
    pickup_code_version: col_int(stmt, 23),
    code_expires_at: col_str(stmt, 24),
    notes: col_str(stmt, 25),
    arrived_at: col_str(stmt, 26),
    notified_at: col_str(stmt, 27),
    returned_receipt_no: col_str(stmt, 28),
    created_by: col_int(stmt, 29),
    version: col_int(stmt, 30),
    created_at: col_str(stmt, 31),
    updated_at: col_str(stmt, 32),
  }
}

///|
const PARCEL_SELECT_COLS : String =
  "p.id, p.parcel_no, p.depot_id, d.name, p.carrier, p.tracking_no, p.tracking_no_norm, p.unit_count, p.picked_unit_count, p.recipient_userid, p.recipient_name, p.recipient_dept, p.recipient_tail, p.shelf_id, p.shelf_code, p.status, p.is_cold, p.is_valuable, p.is_damaged, p.damage_confirmed, p.dispute_frozen, p.batch_no, p.pickup_code_plain, p.pickup_code_version, p.code_expires_at, p.notes, p.arrived_at, p.notified_at, p.returned_receipt_no, p.created_by, p.version, p.created_at, p.updated_at"

///|
pub fn Store::get_parcel(
  self : Store,
  id : String,
) -> Parcel? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{PARCEL_SELECT_COLS} FROM parcels p JOIN depots d ON d.id = p.depot_id WHERE p.id = ?",
  )
  bind_str(stmt, 1, id)
  let mut res : Parcel? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(read_parcel_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::find_parcel_by_tracking_in_depots(
  self : Store,
  tracking_no : String,
  allowed_depots : Array[Int32],
  allow_all~ : Bool = false,
) -> Parcel? raise @plugin_kit.ApiFail {
  let norm = normalize_tracking_no(tracking_no)
  if norm == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{PARCEL_SELECT_COLS} FROM parcels p JOIN depots d ON d.id = p.depot_id WHERE p.tracking_no_norm = ? OR UPPER(p.parcel_no) = ? ORDER BY p.created_at DESC",
  )
  bind_str(stmt, 1, norm)
  bind_str(stmt, 2, tracking_no.trim().to_owned().to_upper())
  let mut found : Parcel? = None
  try {
    while stmt.step() {
      let p = read_parcel_row(stmt)
      if allow_all || allowed_depots.contains(p.depot_id) {
        found = Some(p)
        break
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::list_parcels(
  self : Store,
  depot_ids~ : Array[Int32] = [],
  allow_all_depots~ : Bool = false,
  recipient_userid~ : Int32 = 0,
  status~ : String = "",
  keyword~ : String = "",
  flag~ : String = "",
  overdue_hours~ : Int32 = 0,
  limit~ : Int32 = 100,
) -> Array[Parcel] raise @plugin_kit.ApiFail {
  let conds : Array[String] = ["1=1"]
  let params : Array[@sqlite3.Value] = []

  if recipient_userid > 0 {
    conds.push("p.recipient_userid = ?")
    params.push(@sqlite3.Integer(recipient_userid.to_int64()))
  } else if !allow_all_depots {
    if depot_ids.is_empty() {
      return []
    }
    let placeholders = depot_ids.map(_ => "?").join(",")
    conds.push("p.depot_id IN (\{placeholders})")
    for did in depot_ids {
      params.push(@sqlite3.Integer(did.to_int64()))
    }
  } else if !depot_ids.is_empty() {
    let placeholders = depot_ids.map(_ => "?").join(",")
    conds.push("p.depot_id IN (\{placeholders})")
    for did in depot_ids {
      params.push(@sqlite3.Integer(did.to_int64()))
    }
  }

  if status != "" && status != "all" {
    if status == "pending_pickup" {
      conds.push("p.status IN ('ready','partial_picked','quarantined','unclaimed','disputed')")
    } else {
      conds.push("p.status = ?")
      params.push(@sqlite3.Text(status))
    }
  }

  if flag == "cold" {
    conds.push("p.is_cold = 1")
  } else if flag == "valuable" {
    conds.push("p.is_valuable = 1")
  } else if flag == "damaged" {
    conds.push("p.is_damaged = 1")
  } else if flag == "unclaimed" {
    conds.push("p.status = 'unclaimed'")
  }

  let kw = keyword.trim().to_owned()
  if kw != "" {
    let norm = normalize_tracking_no(kw)
    conds.push(
      "(p.parcel_no LIKE ? OR p.tracking_no LIKE ? OR p.tracking_no_norm LIKE ? OR p.recipient_name LIKE ? OR p.shelf_code LIKE ? OR p.batch_no LIKE ?)",
    )
    let pat = "%\{kw}%"
    let norm_pat = "%\{norm}%"
    params.push(@sqlite3.Text(pat))
    params.push(@sqlite3.Text(pat))
    params.push(@sqlite3.Text(norm_pat))
    params.push(@sqlite3.Text(pat))
    params.push(@sqlite3.Text(pat))
    params.push(@sqlite3.Text(pat))
  }

  if overdue_hours > 0 {
    let cutoff_sec = (@plugin_kit.now_ms() - overdue_hours.to_int64() * 3_600_000L) / 1000L
    let cutoff_iso = @plugin_kit.format_iso_sec(cutoff_sec)
    conds.push("p.status IN ('ready','partial_picked','unclaimed','quarantined') AND p.arrived_at <= ?")
    params.push(@sqlite3.Text(cutoff_iso))
  }

  let where_clause = conds.join(" AND ")
  let lim = if limit > 0 && limit <= 500 { limit } else { 100 }
  let sql = "SELECT \{PARCEL_SELECT_COLS} FROM parcels p JOIN depots d ON d.id = p.depot_id WHERE \{where_clause} ORDER BY p.is_cold DESC, p.arrived_at DESC LIMIT \{lim}"
  let stmt = prepare_stmt(self.conn, sql)
  for i in 0..<params.length() {
    stmt.bind(index=i + 1, params[i]) catch { _ => () }
  }
  let out : Array[Parcel] = []
  try {
    while stmt.step() {
      out.push(read_parcel_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_parcels failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_package_units(
  self : Store,
  parcel_id : String,
) -> Array[PackageUnit] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, parcel_id, unit_index, unit_code, shelf_id, shelf_code, status, picked_by, picked_by_name, picked_at, signature_note, created_at, updated_at FROM package_units WHERE parcel_id = ? ORDER BY unit_index ASC",
  )
  bind_str(stmt, 1, parcel_id)
  let out : Array[PackageUnit] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        parcel_id: col_str(stmt, 1),
        unit_index: col_int(stmt, 2),
        unit_code: col_str(stmt, 3),
        shelf_id: col_int(stmt, 4),
        shelf_code: col_str(stmt, 5),
        status: col_str(stmt, 6),
        picked_by: col_int(stmt, 7),
        picked_by_name: col_str(stmt, 8),
        picked_at: col_str(stmt, 9),
        signature_note: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
        updated_at: col_str(stmt, 12),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_package_units failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_custody_events(
  self : Store,
  parcel_id : String,
) -> Array[CustodyEvent] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, parcel_id, unit_id, depot_id, event_type, actor_userid, actor_name, from_status, to_status, detail, created_at FROM custody_events WHERE parcel_id = ? ORDER BY created_at DESC, rowid DESC",
  )
  bind_str(stmt, 1, parcel_id)
  let out : Array[CustodyEvent] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        parcel_id: col_str(stmt, 1),
        unit_id: col_str(stmt, 2),
        depot_id: col_int(stmt, 3),
        event_type: col_str(stmt, 4),
        actor_userid: col_int(stmt, 5),
        actor_name: col_str(stmt, 6),
        from_status: col_str(stmt, 7),
        to_status: col_str(stmt, 8),
        detail: col_str(stmt, 9),
        created_at: col_str(stmt, 10),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_custody_events failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::record_invalidated_code(
  self : Store,
  depot_id : Int32,
  parcel_id : String,
  code_hash : String,
  reason : String,
  now : String,
) -> Unit {
  if code_hash == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO invalidated_codes (depot_id, parcel_id, code_hash, reason, invalidated_at) VALUES (?,?,?,?,?)",
  ) catch {
    _ => return
  }
  bind_int(stmt, 1, depot_id)
  bind_str(stmt, 2, parcel_id)
  bind_str(stmt, 3, code_hash)
  bind_str(stmt, 4, reason)
  bind_str(stmt, 5, now)
  run_stmt(stmt) catch { _ => () }
}

///|
fn Store::revoke_all_parcel_grants(
  self : Store,
  parcel_id : String,
  reason : String,
  now : String,
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE pickup_grants SET status='revoked', revoked_at=?, revoke_reason=? WHERE parcel_id=? AND status='active'",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, reason)
  bind_str(stmt, 3, parcel_id)
  run_stmt(stmt) catch { _ => () }
}

///|
fn Store::next_parcel_no(self : Store) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM parcels") catch {
    _ => return "PKG-0001"
  }
  let mut cnt : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    cnt = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  let dt = @plugin_kit.unix_sec_to_datetime(@plugin_kit.now_sec())
  let num = (cnt + 1).to_string().pad_start(4, '0')
  let mm = dt.month.to_string().pad_start(2, '0')
  let dd = dt.day.to_string().pad_start(2, '0')
  "PKG-\{dt.year}\{mm}\{dd}-\{num}"
}

///|
/// Inbound intake: creates parcel + N package_units in a single short IMMEDIATE transaction.
/// Deduplicates active (depot_id, carrier, tracking_no_norm).
pub async fn Store::intake_parcel(
  self : Store,
  depot_id : Int32,
  carrier : String,
  tracking_no : String,
  unit_count : Int32,
  recipient_userid : Int32,
  recipient_name : String,
  recipient_dept : String,
  recipient_tail : String,
  shelf_id : Int32,
  shelf_code_in : String,
  is_cold : Bool,
  is_valuable : Bool,
  is_damaged : Bool,
  batch_no : String,
  notes : String,
  actor : AuthUser,
) -> Parcel raise @plugin_kit.ApiFail {
  if depot_id <= 0 {
    raise @plugin_kit.BadRequest("DEPOT_REQUIRED", "必须指定收件站点")
  }
  let car = carrier.trim().to_owned()
  let trk = tracking_no.trim().to_owned()
  let norm = normalize_tracking_no(trk)
  if car == "" || norm == "" {
    raise @plugin_kit.BadRequest("INVALID_WAYBILL", "快递公司和运单号不能为空")
  }
  let units = if unit_count < 1 { 1 } else if unit_count > 50 { 50 } else { unit_count }

  // Resolve shelf if provided
  let mut eff_shelf_id = shelf_id
  let mut eff_shelf_code = shelf_code_in.trim().to_owned().to_upper()
  if eff_shelf_id > 0 {
    match self.get_shelf(eff_shelf_id) {
      Some(s) if s.depot_id == depot_id => eff_shelf_code = s.code
      _ => raise @plugin_kit.BadRequest("INVALID_SHELF", "货架不属于当前站点")
    }
  } else if eff_shelf_code != "" {
    match self.find_shelf_by_code(depot_id, eff_shelf_code) {
      Some(s) => {
        eff_shelf_id = s.id
        eff_shelf_code = s.code
      }
      None => raise @plugin_kit.BadRequest("SHELF_NOT_FOUND", "当前站点不存在该货架编码")
    }
  }

  // Enrich recipient metadata from directory when userid provided
  let mut rec_name = recipient_name.trim().to_owned()
  let mut rec_dept = recipient_dept.trim().to_owned()
  let mut rec_tail = recipient_tail.trim().to_owned()
  if recipient_userid > 0 {
    match self.get_directory_user(recipient_userid) {
      Some(du) => {
        if rec_name == "" { rec_name = du.nickname }
        if rec_dept == "" { rec_dept = du.department_name }
        if rec_tail == "" { rec_tail = du.phone_tail }
      }
      None => ()
    }
  }

  let status = if is_damaged {
    "quarantined"
  } else if recipient_userid <= 0 {
    "unclaimed"
  } else {
    "ready"
  }

  let id = "pcl_" + @plugin_kit.random_hex(8)
  let parcel_no = self.next_parcel_no() + "-" + @plugin_kit.random_hex(2).to_upper()
  let now = @plugin_kit.now_iso()
  let expires_at = @plugin_kit.format_iso_sec(
    (@plugin_kit.now_ms() + 7L * 86_400_000L) / 1000L,
  )
  let pickup_code = if recipient_userid > 0 { generate_short_code() } else { "" }
  let code_hash = if pickup_code == "" { "" } else { hash_secret_code(pickup_code) }
  let eff_batch = if batch_no.trim().to_owned() == "" {
    "B-" + @plugin_kit.random_hex(4).to_upper()
  } else {
    batch_no.trim().to_owned()
  }
  let ev_id = "ev_" + @plugin_kit.random_hex(8)
  let audit_id = "aud_" + @plugin_kit.random_hex(8)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO parcels (id, parcel_no, depot_id, carrier, tracking_no, tracking_no_norm, unit_count, picked_unit_count, recipient_userid, recipient_name, recipient_dept, recipient_tail, shelf_id, shelf_code, status, is_cold, is_valuable, is_damaged, damage_confirmed, dispute_frozen, batch_no, pickup_code_hash, pickup_code_plain, pickup_code_version, code_expires_at, notes, arrived_at, notified_at, created_by, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, parcel_no)
    bind_int(stmt, 3, depot_id)
    bind_str(stmt, 4, car)
    bind_str(stmt, 5, trk)
    bind_str(stmt, 6, norm)
    bind_int(stmt, 7, units)
    bind_int(stmt, 8, 0)
    bind_int(stmt, 9, recipient_userid)
    bind_str(stmt, 10, rec_name)
    bind_str(stmt, 11, rec_dept)
    bind_str(stmt, 12, rec_tail)
    bind_int(stmt, 13, eff_shelf_id)
    bind_str(stmt, 14, eff_shelf_code)
    bind_str(stmt, 15, status)
    bind_bool(stmt, 16, is_cold)
    bind_bool(stmt, 17, is_valuable)
    bind_bool(stmt, 18, is_damaged)
    bind_bool(stmt, 19, false)
    bind_bool(stmt, 20, false)
    bind_str(stmt, 21, eff_batch)
    bind_str(stmt, 22, code_hash)
    bind_str(stmt, 23, pickup_code)
    bind_int(stmt, 24, 1)
    bind_str(stmt, 25, expires_at)
    bind_str(stmt, 26, notes)
    bind_str(stmt, 27, now)
    bind_str(stmt, 28, if recipient_userid > 0 { now } else { "" })
    bind_int(stmt, 29, actor.userid)
    bind_int(stmt, 30, 1)
    bind_str(stmt, 31, now)
    bind_str(stmt, 32, now)
    run_stmt(stmt) catch {
      _ =>
        raise @plugin_kit.Conflict(
          "DUPLICATE_WAYBILL",
          "该站点已存在相同承运商与运单号的在库包裹（\{car} / \{trk}）",
        )
    }

    let unit_status = if is_damaged { "quarantined" } else { "stored" }
    for idx in 1..<=units {
      let uid = "\{id}_u\{idx}"
      let ucode = "\{parcel_no}-\{idx}/\{units}"
      let ustmt = prepare_stmt(
        self.conn,
        "INSERT INTO package_units (id, parcel_id, unit_index, unit_code, shelf_id, shelf_code, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
      )
      bind_str(ustmt, 1, uid)
      bind_str(ustmt, 2, id)
      bind_int(ustmt, 3, idx)
      bind_str(ustmt, 4, ucode)
      bind_int(ustmt, 5, eff_shelf_id)
      bind_str(ustmt, 6, eff_shelf_code)
      bind_str(ustmt, 7, unit_status)
      bind_str(ustmt, 8, now)
      bind_str(ustmt, 9, now)
      run_stmt(ustmt)
    }

    self.append_custody_event(
      ev_id,
      id,
      "",
      depot_id,
      "arrived",
      actor.userid,
      actor.nickname,
      "",
      status,
      "入库登记：\{car} \{trk}（共 \{units} 件，货架 \{eff_shelf_code}）",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  self.write_audit(
    audit_id,
    depot_id,
    actor.userid,
    actor.nickname,
    "parcel.intake",
    "parcel",
    id,
    "",
    status,
    "入站登记 \{parcel_no}",
  )
  match self.get_parcel(id) {
    Some(p) => p
    None => raise @plugin_kit.Internal("入库后读取包裹失败")
  }
}

///|
/// Reassign recipient (for unclaimed parcels or mis-assigned intake).
/// Immediately invalidates old pickup code and revokes all active proxy grants!
pub async fn Store::reassign_parcel(
  self : Store,
  parcel_id : String,
  recipient_userid : Int32,
  recipient_name : String,
  recipient_dept : String,
  recipient_tail : String,
  reason : String,
  actor : AuthUser,
) -> Parcel raise @plugin_kit.ApiFail {
  let parcel = match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定包裹")
  }
  if !actor.can_access_depot(parcel.depot_id) {
    raise @plugin_kit.NotFound("未在本园区找到指定包裹")
  }
  if parcel.status == "picked" ||
    parcel.status == "returned" ||
    parcel.status == "voided" {
    raise @plugin_kit.Conflict("PARCEL_CLOSED", "已结案包裹不可改派收件人")
  }
  if recipient_userid <= 0 {
    raise @plugin_kit.BadRequest("RECIPIENT_REQUIRED", "必须指定新收件人")
  }

  let mut rec_name = recipient_name.trim().to_owned()
  let mut rec_dept = recipient_dept.trim().to_owned()
  let mut rec_tail = recipient_tail.trim().to_owned()
  match self.get_directory_user(recipient_userid) {
    Some(du) => {
      if rec_name == "" { rec_name = du.nickname }
      if rec_dept == "" { rec_dept = du.department_name }
      if rec_tail == "" { rec_tail = du.phone_tail }
    }
    None => ()
  }
  if rec_name == "" {
    rec_name = "成员#\{recipient_userid}"
  }

  let now = @plugin_kit.now_iso()
  let new_code = generate_short_code()
  let new_hash = hash_secret_code(new_code)
  let expires_at = @plugin_kit.format_iso_sec(
    (@plugin_kit.now_ms() + 7L * 86_400_000L) / 1000L,
  )
  let next_status = if parcel.status == "unclaimed" {
    if parcel.is_damaged && !parcel.damage_confirmed {
      "quarantined"
    } else {
      "ready"
    }
  } else {
    parcel.status
  }
  let ev_id = "ev_" + @plugin_kit.random_hex(8)
  let audit_id = "aud_" + @plugin_kit.random_hex(8)

  // Read existing code hash before overwriting
  let old_hash = self.get_parcel_code_hash(parcel_id)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    self.record_invalidated_code(
      parcel.depot_id,
      parcel_id,
      old_hash,
      "recipient_reassigned",
      now,
    )
    self.revoke_all_parcel_grants(parcel_id, "收件人已改派，原代领授权自动作废", now)

    let stmt = prepare_stmt(
      self.conn,
      "UPDATE parcels SET recipient_userid=?, recipient_name=?, recipient_dept=?, recipient_tail=?, status=?, pickup_code_hash=?, pickup_code_plain=?, pickup_code_version=pickup_code_version+1, code_expires_at=?, notified_at=?, version=version+1, updated_at=? WHERE id=?",
    )
    bind_int(stmt, 1, recipient_userid)
    bind_str(stmt, 2, rec_name)
    bind_str(stmt, 3, rec_dept)
    bind_str(stmt, 4, rec_tail)
    bind_str(stmt, 5, next_status)
    bind_str(stmt, 6, new_hash)
    bind_str(stmt, 7, new_code)
    bind_str(stmt, 8, expires_at)
    bind_str(stmt, 9, now)
    bind_str(stmt, 10, now)
    bind_str(stmt, 11, parcel_id)
    run_stmt(stmt)

    self.append_custody_event(
      ev_id,
      parcel_id,
      "",
      parcel.depot_id,
      "assigned",
      actor.userid,
      actor.nickname,
      parcel.status,
      next_status,
      "改派收件人：\{parcel.recipient_name} -> \{rec_name}（旧取件码与旧代领已立即作废）；原因：\{reason}",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  self.write_audit(
    audit_id,
    parcel.depot_id,
    actor.userid,
    actor.nickname,
    "parcel.reassign",
    "parcel",
    parcel_id,
    "\{parcel.recipient_userid}:\{parcel.status}",
    "\{recipient_userid}:\{next_status}",
    reason,
  )
  match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("包裹不存在")
  }
}

///|
fn Store::get_parcel_code_hash(self : Store, parcel_id : String) -> String {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT pickup_code_hash FROM parcels WHERE id = ?",
  ) catch {
    _ => return ""
  }
  bind_str(stmt, 1, parcel_id)
  let mut h = ""
  if (stmt.step() catch { _ => false }) {
    h = col_str(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  h
}

///|
/// Rotate personal pickup code (owner or same-depot staff). Immediately invalidates previous code.
pub async fn Store::rotate_pickup_code(
  self : Store,
  parcel_id : String,
  actor : AuthUser,
) -> Parcel raise @plugin_kit.ApiFail {
  let parcel = match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定包裹")
  }
  let is_owner = parcel.recipient_userid > 0 && parcel.recipient_userid == actor.userid
  if !is_owner && !actor.can_access_depot(parcel.depot_id) {
    raise @plugin_kit.Forbidden("无权轮换该包裹的取件码")
  }
  if parcel.status != "ready" &&
    parcel.status != "partial_picked" &&
    parcel.status != "quarantined" {
    raise @plugin_kit.Conflict("INVALID_STATE", "当前包裹状态不可轮换取件码")
  }

  let now = @plugin_kit.now_iso()
  let old_hash = self.get_parcel_code_hash(parcel_id)
  let new_code = generate_short_code()
  let new_hash = hash_secret_code(new_code)
  let expires_at = @plugin_kit.format_iso_sec(
    (@plugin_kit.now_ms() + 7L * 86_400_000L) / 1000L,
  )
  let ev_id = "ev_" + @plugin_kit.random_hex(8)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    self.record_invalidated_code(
      parcel.depot_id,
      parcel_id,
      old_hash,
      "code_rotated",
      now,
    )
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE parcels SET pickup_code_hash=?, pickup_code_plain=?, pickup_code_version=pickup_code_version+1, code_expires_at=?, updated_at=? WHERE id=?",
    )
    bind_str(stmt, 1, new_hash)
    bind_str(stmt, 2, new_code)
    bind_str(stmt, 3, expires_at)
    bind_str(stmt, 4, now)
    bind_str(stmt, 5, parcel_id)
    run_stmt(stmt)

    self.append_custody_event(
      ev_id,
      parcel_id,
      "",
      parcel.depot_id,
      "code_rotated",
      actor.userid,
      actor.nickname,
      parcel.status,
      parcel.status,
      "轮换本人取件码（旧码已作废）",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("包裹不存在")
  }
}

///|
/// Move parcel (or specific units) to another shelf within the same depot.
pub async fn Store::move_parcel_shelf(
  self : Store,
  parcel_id : String,
  target_shelf_id : Int32,
  target_shelf_code : String,
  unit_ids : Array[String],
  actor : AuthUser,
) -> Parcel raise @plugin_kit.ApiFail {
  let parcel = match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定包裹")
  }
  if !actor.can_access_depot(parcel.depot_id) {
    raise @plugin_kit.NotFound("未在本园区找到指定包裹")
  }
  let shelf = if target_shelf_id > 0 {
    self.get_shelf(target_shelf_id)
  } else {
    self.find_shelf_by_code(parcel.depot_id, target_shelf_code)
  }
  let target = match shelf {
    Some(s) if s.depot_id == parcel.depot_id => s
    _ => raise @plugin_kit.BadRequest("SHELF_NOT_FOUND", "目标货架不存在或不属于本园区")
  }

  let now = @plugin_kit.now_iso()
  let ev_id = "ev_" + @plugin_kit.random_hex(8)
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    if unit_ids.is_empty() {
      let s1 = prepare_stmt(
        self.conn,
        "UPDATE parcels SET shelf_id=?, shelf_code=?, version=version+1, updated_at=? WHERE id=?",
      )
      bind_int(s1, 1, target.id)
      bind_str(s1, 2, target.code)
      bind_str(s1, 3, now)
      bind_str(s1, 4, parcel_id)
      run_stmt(s1)

      let s2 = prepare_stmt(
        self.conn,
        "UPDATE package_units SET shelf_id=?, shelf_code=?, updated_at=? WHERE parcel_id=? AND status IN ('stored','quarantined')",
      )
      bind_int(s2, 1, target.id)
      bind_str(s2, 2, target.code)
      bind_str(s2, 3, now)
      bind_str(s2, 4, parcel_id)
      run_stmt(s2)
    } else {
      for uid in unit_ids {
        let s2 = prepare_stmt(
          self.conn,
          "UPDATE package_units SET shelf_id=?, shelf_code=?, updated_at=? WHERE id=? AND parcel_id=? AND status IN ('stored','quarantined')",
        )
        bind_int(s2, 1, target.id)
        bind_str(s2, 2, target.code)
        bind_str(s2, 3, now)
        bind_str(s2, 4, uid)
        bind_str(s2, 5, parcel_id)
        run_stmt(s2)
      }
      let s1 = prepare_stmt(
        self.conn,
        "UPDATE parcels SET shelf_id=?, shelf_code=?, version=version+1, updated_at=? WHERE id=?",
      )
      bind_int(s1, 1, target.id)
      bind_str(s1, 2, target.code)
      bind_str(s1, 3, now)
      bind_str(s1, 4, parcel_id)
      run_stmt(s1)
    }

    self.append_custody_event(
      ev_id,
      parcel_id,
      "",
      parcel.depot_id,
      "moved",
      actor.userid,
      actor.nickname,
      parcel.status,
      parcel.status,
      "移架：\{parcel.shelf_code} -> \{target.code}",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("包裹不存在")
  }
}

///|
/// Quarantine a parcel as damaged/abnormal, or confirm exception by recipient/supervisor so it can be picked up.
pub async fn Store::update_exception_state(
  self : Store,
  parcel_id : String,
  action : String,
  note : String,
  actor : AuthUser,
) -> Parcel raise @plugin_kit.ApiFail {
  let parcel = match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定包裹")
  }
  let is_owner = parcel.recipient_userid > 0 && parcel.recipient_userid == actor.userid
  let is_depot_staff = actor.can_access_depot(parcel.depot_id)
  if action == "quarantine" {
    if !is_depot_staff {
      raise @plugin_kit.NotFound("未在本园区找到指定包裹")
    }
    if parcel.status == "picked" ||
      parcel.status == "returned" ||
      parcel.status == "voided" {
      raise @plugin_kit.Conflict("PARCEL_CLOSED", "已结案包裹不可隔离")
    }
  } else if action == "confirm" {
    if !is_owner && !actor.can_supervise_depot(parcel.depot_id) {
      raise @plugin_kit.Forbidden("仅收件人本人或站点主管可确认异常件放行")
    }
    if parcel.status != "quarantined" {
      raise @plugin_kit.Conflict("NOT_QUARANTINED", "当前包裹不在异常隔离状态")
    }
  } else {
    raise @plugin_kit.BadRequest("INVALID_ACTION", "不支持的异常操作")
  }

  let now = @plugin_kit.now_iso()
  let ev_id = "ev_" + @plugin_kit.random_hex(8)
  let next_status = if action == "quarantine" {
    "quarantined"
  } else if parcel.picked_unit_count > 0 {
    "partial_picked"
  } else if parcel.recipient_userid <= 0 {
    "unclaimed"
  } else {
    "ready"
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    if action == "quarantine" {
      let s1 = prepare_stmt(
        self.conn,
        "UPDATE parcels SET status='quarantined', is_damaged=1, damage_confirmed=0, notes=CASE WHEN ? != '' THEN ? ELSE notes END, version=version+1, updated_at=? WHERE id=?",
      )
      bind_str(s1, 1, note)
      bind_str(s1, 2, note)
      bind_str(s1, 3, now)
      bind_str(s1, 4, parcel_id)
      run_stmt(s1)

      let s2 = prepare_stmt(
        self.conn,
        "UPDATE package_units SET status='quarantined', updated_at=? WHERE parcel_id=? AND status='stored'",
      )
      bind_str(s2, 1, now)
      bind_str(s2, 2, parcel_id)
      run_stmt(s2)
    } else {
      let s1 = prepare_stmt(
        self.conn,
        "UPDATE parcels SET status=?, damage_confirmed=1, version=version+1, updated_at=? WHERE id=?",
      )
      bind_str(s1, 1, next_status)
      bind_str(s1, 2, now)
      bind_str(s1, 3, parcel_id)
      run_stmt(s1)

      let s2 = prepare_stmt(
        self.conn,
        "UPDATE package_units SET status='stored', updated_at=? WHERE parcel_id=? AND status='quarantined'",
      )
      bind_str(s2, 1, now)
      bind_str(s2, 2, parcel_id)
      run_stmt(s2)
    }
    self.append_custody_event(
      ev_id,
      parcel_id,
      "",
      parcel.depot_id,
      if action == "quarantine" { "quarantined" } else { "exception_confirmed" },
      actor.userid,
      actor.nickname,
      parcel.status,
      next_status,
      if note == "" {
        if action == "quarantine" { "转入异常隔离" } else { "已确认异常并允许领取" }
      } else {
        note
      },
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("包裹不存在")
  }
}

///|
/// Void an erroneous intake batch (or single parcel), invalidating all old pickup codes & grants.
pub async fn Store::void_intake(
  self : Store,
  batch_no : String,
  parcel_id : String,
  reason : String,
  actor : AuthUser,
) -> Int32 raise @plugin_kit.ApiFail {
  let targets : Array[Parcel] = []
  if parcel_id != "" {
    match self.get_parcel(parcel_id) {
      Some(p) if actor.can_access_depot(p.depot_id) => targets.push(p)
      _ => raise @plugin_kit.NotFound("未在本园区找到可撤回的包裹")
    }
  } else if batch_no != "" {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT \{PARCEL_SELECT_COLS} FROM parcels p JOIN depots d ON d.id = p.depot_id WHERE p.batch_no = ? AND p.status NOT IN ('picked','returned','voided')",
    )
    bind_str(stmt, 1, batch_no)
    try {
      while stmt.step() {
        let p = read_parcel_row(stmt)
        if actor.can_access_depot(p.depot_id) {
          targets.push(p)
        }
      }
    } catch {
      _ => ()
    }
    stmt.finalize() catch { _ => () }
  } else {
    raise @plugin_kit.BadRequest("TARGET_REQUIRED", "请提供批次号或包裹 ID")
  }

  let now = @plugin_kit.now_iso()
  let mut voided : Int32 = 0
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    for p in targets {
      if p.picked_unit_count > 0 || p.status == "picked" {
        continue
      }
      let old_hash = self.get_parcel_code_hash(p.id)
      self.record_invalidated_code(p.depot_id, p.id, old_hash, "batch_voided", now)
      self.revoke_all_parcel_grants(p.id, "错录批次撤回，代领授权作废", now)

      let s1 = prepare_stmt(
        self.conn,
        "UPDATE parcels SET status='voided', pickup_code_hash='', pickup_code_plain='', version=version+1, updated_at=? WHERE id=?",
      )
      bind_str(s1, 1, now)
      bind_str(s1, 2, p.id)
      run_stmt(s1)

      let s2 = prepare_stmt(
        self.conn,
        "UPDATE package_units SET status='voided', updated_at=? WHERE parcel_id=? AND status IN ('stored','quarantined')",
      )
      bind_str(s2, 1, now)
      bind_str(s2, 2, p.id)
      run_stmt(s2)

      let ev_id = "ev_" + @plugin_kit.random_hex(8)
      self.append_custody_event(
        ev_id,
        p.id,
        "",
        p.depot_id,
        "voided",
        actor.userid,
        actor.nickname,
        p.status,
        "voided",
        "错录撤回作废旧码：\{reason}",
        now,
      )
      voided += 1
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  let audit_id = "aud_" + @plugin_kit.random_hex(8)
  self.write_audit(
    audit_id,
    if targets.is_empty() { 0 } else { targets[0].depot_id },
    actor.userid,
    actor.nickname,
    "parcel.void",
    "batch",
    if batch_no != "" { batch_no } else { parcel_id },
    "",
    "voided:\{voided}",
    reason,
  )
  voided
}

///|
/// Create a one-time revocable proxy pickup grant.
/// Strictly blocks valuable parcels (403 VALUABLE_NO_PROXY).
pub async fn Store::create_pickup_grant(
  self : Store,
  parcel_id : String,
  delegate_userid : Int32,
  delegate_name : String,
  ttl_hours : Int32,
  actor : AuthUser,
) -> PickupGrant raise @plugin_kit.ApiFail {
  let parcel = match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("包裹不存在")
  }
  if parcel.recipient_userid != actor.userid && !actor.is_admin {
    raise @plugin_kit.Forbidden("仅收件人本人可发起一次代领授权")
  }
  if parcel.is_valuable {
    raise @plugin_kit.Forbidden("VALUABLE_NO_PROXY: 贵重件禁止代领授权，须由收件人本人确认领取")
  }
  if parcel.status != "ready" && parcel.status != "partial_picked" {
    raise @plugin_kit.Conflict("INVALID_STATE", "当前包裹状态不可发起代领授权（异常件请先确认）")
  }
  if delegate_userid <= 0 {
    raise @plugin_kit.BadRequest(
      "DELEGATE_REQUIRED",
      "未实名外部代领默认关闭，请选择组织内实名代领同事",
    )
  }

  let mut del_name = delegate_name.trim().to_owned()
  if del_name == "" {
    match self.get_directory_user(delegate_userid) {
      Some(du) => del_name = du.nickname
      None => del_name = "成员#\{delegate_userid}"
    }
  }

  let hours = if ttl_hours > 0 && ttl_hours <= 72 { ttl_hours } else { 24 }
  let now = @plugin_kit.now_iso()
  let expires_at = @plugin_kit.format_iso_sec(
    (@plugin_kit.now_ms() + hours.to_int64() * 3_600_000L) / 1000L,
  )
  let id = "grt_" + @plugin_kit.random_hex(8)
  let share_token = @plugin_kit.generate_token(bytes=24)
  let token_hash = @plugin_kit.sha256_hex(@utf8.encode(share_token))
  let short_code = generate_short_code()
  let code_hash = hash_secret_code(short_code)
  let ev_id = "ev_" + @plugin_kit.random_hex(8)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO pickup_grants (id, parcel_id, depot_id, grantor_userid, grantor_name, delegate_userid, delegate_name, token_hash, share_token, short_code_hash, short_code_plain, status, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'active',?,?)",
    )
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, parcel_id)
    bind_int(stmt, 3, parcel.depot_id)
    bind_int(stmt, 4, actor.userid)
    bind_str(stmt, 5, actor.nickname)
    bind_int(stmt, 6, delegate_userid)
    bind_str(stmt, 7, del_name)
    bind_str(stmt, 8, token_hash)
    bind_str(stmt, 9, share_token)
    bind_str(stmt, 10, code_hash)
    bind_str(stmt, 11, short_code)
    bind_str(stmt, 12, expires_at)
    bind_str(stmt, 13, now)
    run_stmt(stmt)

    self.append_custody_event(
      ev_id,
      parcel_id,
      "",
      parcel.depot_id,
      "grant_created",
      actor.userid,
      actor.nickname,
      parcel.status,
      parcel.status,
      "创建一次代领授权给 \{del_name}（有效期 \{hours} 小时）",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_pickup_grant(id) {
    Some(g) => g
    None => raise @plugin_kit.Internal("创建代领授权失败")
  }
}

///|
pub fn Store::get_pickup_grant(
  self : Store,
  id : String,
) -> PickupGrant? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT g.id, g.parcel_id, p.parcel_no, g.depot_id, d.name, g.grantor_userid, g.grantor_name, g.delegate_userid, g.delegate_name, g.share_token, g.short_code_plain, g.status, g.expires_at, g.used_at, g.revoked_at, g.revoke_reason, g.created_at FROM pickup_grants g JOIN parcels p ON p.id = g.parcel_id JOIN depots d ON d.id = g.depot_id WHERE g.id = ?",
  )
  bind_str(stmt, 1, id)
  let mut res : PickupGrant? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_str(stmt, 0),
      parcel_id: col_str(stmt, 1),
      parcel_no: col_str(stmt, 2),
      depot_id: col_int(stmt, 3),
      depot_name: col_str(stmt, 4),
      grantor_userid: col_int(stmt, 5),
      grantor_name: col_str(stmt, 6),
      delegate_userid: col_int(stmt, 7),
      delegate_name: col_str(stmt, 8),
      share_token: col_str(stmt, 9),
      short_code: col_str(stmt, 10),
      status: col_str(stmt, 11),
      expires_at: col_str(stmt, 12),
      used_at: col_str(stmt, 13),
      revoked_at: col_str(stmt, 14),
      revoke_reason: col_str(stmt, 15),
      created_at: col_str(stmt, 16),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::list_parcel_grants(
  self : Store,
  parcel_id : String,
) -> Array[PickupGrant] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT g.id, g.parcel_id, p.parcel_no, g.depot_id, d.name, g.grantor_userid, g.grantor_name, g.delegate_userid, g.delegate_name, g.share_token, g.short_code_plain, g.status, g.expires_at, g.used_at, g.revoked_at, g.revoke_reason, g.created_at FROM pickup_grants g JOIN parcels p ON p.id = g.parcel_id JOIN depots d ON d.id = g.depot_id WHERE g.parcel_id = ? ORDER BY g.created_at DESC",
  )
  bind_str(stmt, 1, parcel_id)
  let out : Array[PickupGrant] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        parcel_id: col_str(stmt, 1),
        parcel_no: col_str(stmt, 2),
        depot_id: col_int(stmt, 3),
        depot_name: col_str(stmt, 4),
        grantor_userid: col_int(stmt, 5),
        grantor_name: col_str(stmt, 6),
        delegate_userid: col_int(stmt, 7),
        delegate_name: col_str(stmt, 8),
        share_token: col_str(stmt, 9),
        short_code: col_str(stmt, 10),
        status: col_str(stmt, 11),
        expires_at: col_str(stmt, 12),
        used_at: col_str(stmt, 13),
        revoked_at: col_str(stmt, 14),
        revoke_reason: col_str(stmt, 15),
        created_at: col_str(stmt, 16),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_my_delegated_grants(
  self : Store,
  userid : Int32,
) -> Array[PickupGrant] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT g.id, g.parcel_id, p.parcel_no, g.depot_id, d.name, g.grantor_userid, g.grantor_name, g.delegate_userid, g.delegate_name, g.share_token, g.short_code_plain, g.status, g.expires_at, g.used_at, g.revoked_at, g.revoke_reason, g.created_at FROM pickup_grants g JOIN parcels p ON p.id = g.parcel_id JOIN depots d ON d.id = g.depot_id WHERE g.delegate_userid = ? OR g.grantor_userid = ? ORDER BY g.created_at DESC LIMIT 100",
  )
  bind_int(stmt, 1, userid)
  bind_int(stmt, 2, userid)
  let out : Array[PickupGrant] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        parcel_id: col_str(stmt, 1),
        parcel_no: col_str(stmt, 2),
        depot_id: col_int(stmt, 3),
        depot_name: col_str(stmt, 4),
        grantor_userid: col_int(stmt, 5),
        grantor_name: col_str(stmt, 6),
        delegate_userid: col_int(stmt, 7),
        delegate_name: col_str(stmt, 8),
        share_token: col_str(stmt, 9),
        short_code: col_str(stmt, 10),
        status: col_str(stmt, 11),
        expires_at: col_str(stmt, 12),
        used_at: col_str(stmt, 13),
        revoked_at: col_str(stmt, 14),
        revoke_reason: col_str(stmt, 15),
        created_at: col_str(stmt, 16),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Revoke an active proxy pickup grant. Immediately invalidates its short code.
pub async fn Store::revoke_pickup_grant(
  self : Store,
  grant_id : String,
  reason : String,
  actor : AuthUser,
) -> PickupGrant raise @plugin_kit.ApiFail {
  let g = match self.get_pickup_grant(grant_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("代领授权不存在")
  }
  if g.grantor_userid != actor.userid && !actor.can_access_depot(g.depot_id) {
    raise @plugin_kit.Forbidden("无权撤回该代领授权")
  }
  if g.status != "active" {
    return g
  }
  let now = @plugin_kit.now_iso()
  let ev_id = "ev_" + @plugin_kit.random_hex(8)
  let rsn = if reason.trim().to_owned() == "" { "授权人主动撤回" } else { reason }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE pickup_grants SET status='revoked', revoked_at=?, revoke_reason=? WHERE id=? AND status='active'",
    )
    bind_str(stmt, 1, now)
    bind_str(stmt, 2, rsn)
    bind_str(stmt, 3, grant_id)
    run_stmt(stmt)

    self.append_custody_event(
      ev_id,
      g.parcel_id,
      "",
      g.depot_id,
      "grant_revoked",
      actor.userid,
      actor.nickname,
      "",
      "",
      "撤回代领授权（代领人：\{g.delegate_name}）；原因：\{rsn}",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_pickup_grant(grant_id) {
    Some(updated) => updated
    None => raise @plugin_kit.NotFound("代领授权不存在")
  }
}

///|
/// Public sanitized projection for invited proxy voucher page:
/// ONLY exposes site name, masked parcel/tracking number, status, expiry, and one-time short code when active.
/// Never leaks department tree, full recipient name, phone number, or internal notes.
pub fn Store::get_public_grant_voucher(
  self : Store,
  raw_token : String,
) -> Json? raise @plugin_kit.ApiFail {
  let tok = raw_token.trim().to_owned()
  if tok == "" {
    return None
  }
  let thash = @plugin_kit.sha256_hex(@utf8.encode(tok))
  let stmt = prepare_stmt(
    self.conn,
    "SELECT g.status, g.expires_at, g.short_code_plain, d.name, d.campus, p.parcel_no, p.tracking_no, p.carrier, p.unit_count, p.picked_unit_count, p.is_cold FROM pickup_grants g JOIN parcels p ON p.id = g.parcel_id JOIN depots d ON d.id = g.depot_id WHERE g.token_hash = ?",
  )
  bind_str(stmt, 1, thash)
  let mut res : Json? = None
  if (stmt.step() catch { _ => false }) {
    let st = col_str(stmt, 0)
    let exp = col_str(stmt, 1)
    let sc = col_str(stmt, 2)
    let depot_name = col_str(stmt, 3)
    let campus = col_str(stmt, 4)
    let parcel_no = col_str(stmt, 5)
    let tracking_no = col_str(stmt, 6)
    let carrier = col_str(stmt, 7)
    let unit_count = col_int(stmt, 8)
    let picked_count = col_int(stmt, 9)
    let is_cold = col_bool(stmt, 10)
    let now = @plugin_kit.now_iso()
    let effective_status = if st == "active" && exp != "" && now > exp {
      "expired"
    } else {
      st
    }
    let m : Map[String, Json] = Map([])
    m["valid"] = Json::boolean(effective_status == "active")
    m["status"] = Json::string(effective_status)
    m["depot_name"] = Json::string(depot_name)
    m["campus"] = Json::string(campus)
    m["parcel_no_masked"] = Json::string(mask_tracking_no(parcel_no))
    m["tracking_no_masked"] = Json::string(mask_tracking_no(tracking_no))
    m["carrier"] = Json::string(carrier)
    m["remaining_units"] = Json::number((unit_count - picked_count).to_double())
    m["is_cold"] = Json::boolean(is_cold)
    m["expires_at"] = Json::string(exp)
    if effective_status == "active" {
      m["short_code"] = Json::string(sc)
    } else {
      m["short_code"] = Json::null()
    }
    res = Some(Json::object(m))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
fn Store::check_and_fail_cooldown(
  self : Store,
  depot_id : Int32,
  actor_key : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT fail_count, locked_until_ms FROM code_verify_attempts WHERE depot_id=? AND actor_key=?",
  )
  bind_int(stmt, 1, depot_id)
  bind_str(stmt, 2, actor_key)
  let mut locked_until : Int64 = 0L
  if (stmt.step() catch { _ => false }) {
    locked_until = col_int64(stmt, 1)
  }
  stmt.finalize() catch { _ => () }
  let now_ms = @plugin_kit.now_ms()
  if locked_until > now_ms {
    let wait_sec = ((locked_until - now_ms + 999L) / 1000L).to_int()
    raise @plugin_kit.Forbidden(
      "CODE_COOLDOWN: 短码核验失败次数已达上限，请 \{wait_sec} 秒后再试",
    )
  }
}

///|
fn Store::record_code_failure(
  self : Store,
  depot_id : Int32,
  actor_key : String,
) -> (Int32, Int64) {
  let depot = self.get_depot(depot_id) catch { _ => None }
  let max_fails = match depot {
    Some(d) => d.max_code_failures
    None => 5
  }
  let cd_sec = match depot {
    Some(d) => d.cooldown_seconds
    None => 300
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT fail_count, locked_until_ms FROM code_verify_attempts WHERE depot_id=? AND actor_key=?",
  ) catch {
    _ => return (1, 0L)
  }
  bind_int(stmt, 1, depot_id)
  bind_str(stmt, 2, actor_key)
  let mut cur : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    cur = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  let next = cur + 1
  let now_ms = @plugin_kit.now_ms()
  let locked_until = if next >= max_fails {
    now_ms + cd_sec.to_int64() * 1000L
  } else {
    0L
  }
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "INSERT INTO code_verify_attempts (depot_id, actor_key, fail_count, locked_until_ms, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(depot_id, actor_key) DO UPDATE SET fail_count=excluded.fail_count, locked_until_ms=excluded.locked_until_ms, updated_at=excluded.updated_at",
  ) catch {
    _ => return (next, locked_until)
  }
  bind_int(up, 1, depot_id)
  bind_str(up, 2, actor_key)
  bind_int(up, 3, next)
  bind_int64(up, 4, locked_until)
  bind_str(up, 5, now)
  run_stmt(up) catch { _ => () }
  (next, locked_until)
}

///|
fn Store::reset_code_failures(
  self : Store,
  depot_id : Int32,
  actor_key : String,
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM code_verify_attempts WHERE depot_id=? AND actor_key=?",
  ) catch {
    _ => return
  }
  bind_int(stmt, 1, depot_id)
  bind_str(stmt, 2, actor_key)
  run_stmt(stmt) catch { _ => () }
}

///|
/// Verify pickup code / proxy code / employee self-confirm and perform atomic unit handover.
/// Enforces:
/// 1) Site isolation (zero leak across depots)
/// 2) Per-site brute-force cooldown (429 CODE_COOLDOWN)
/// 3) Old / reassigned / revoked code immediate rejection (410 CODE_INVALIDATED)
/// 4) Atomic per-unit conditional UPDATE; remaining > 0 -> partial_picked; remaining == 0 -> picked + invalidate codes/grants.
pub async fn Store::verify_and_pickup(
  self : Store,
  depot_id_in : Int32,
  parcel_id_in : String,
  code_in : String,
  mode : String,
  unit_ids : Array[String],
  pick_count : Int32,
  signature_note : String,
  actor : AuthUser,
) -> (Parcel, Array[PackageUnit], Int32) raise @plugin_kit.ApiFail {
  let norm_code = code_in.trim().to_owned().to_upper()
  let mut target_depot_id = depot_id_in
  if target_depot_id <= 0 && parcel_id_in != "" {
    match self.get_parcel(parcel_id_in) {
      Some(p) => {
        if mode == "employee_confirm" {
          if p.recipient_userid != actor.userid {
            raise @plugin_kit.Forbidden("仅收件人本人可执行员工自助确认")
          }
          target_depot_id = p.depot_id
        } else if actor.can_access_depot(p.depot_id) {
          target_depot_id = p.depot_id
        } else {
          // Cross-site clerk zero-leak!
          raise @plugin_kit.NotFound("未在本园区找到该包裹或取件凭据")
        }
      }
      None => raise @plugin_kit.NotFound("未在本园区找到该包裹或取件凭据")
    }
  }
  if target_depot_id <= 0 && !actor.depot_ids.is_empty() {
    target_depot_id = actor.depot_ids[0]
  }
  if target_depot_id <= 0 && actor.is_admin {
    target_depot_id = 1
  }
  if mode != "employee_confirm" && !actor.can_access_depot(target_depot_id) {
    raise @plugin_kit.Forbidden("无权操作非所属园区核销台")
  }

  let actor_key = "u:\{actor.userid}"
  if mode != "employee_confirm" {
    self.check_and_fail_cooldown(target_depot_id, actor_key)
  }

  // Locate parcel + optional grant
  let mut matched_parcel : Parcel? = None
  let mut matched_grant_id = ""
  let mut picker_name = actor.nickname

  if mode == "employee_confirm" {
    if parcel_id_in == "" {
      raise @plugin_kit.BadRequest("PARCEL_REQUIRED", "请指定要确认领取的包裹")
    }
    match self.get_parcel(parcel_id_in) {
      Some(p) if p.recipient_userid == actor.userid => matched_parcel = Some(p)
      _ => raise @plugin_kit.Forbidden("仅收件人本人可确认领取")
    }
  } else {
    if norm_code == "" {
      raise @plugin_kit.BadRequest("CODE_REQUIRED", "请输入取件码或代领码")
    }
    let chash = hash_secret_code(norm_code)

    // 1) Try matching active parcel pickup code in target_depot_id
    let ps = if parcel_id_in != "" {
      let s = prepare_stmt(
        self.conn,
        "SELECT \{PARCEL_SELECT_COLS} FROM parcels p JOIN depots d ON d.id = p.depot_id WHERE p.id = ? AND p.depot_id = ? AND p.pickup_code_hash = ? AND p.status IN ('ready','partial_picked')",
      )
      bind_str(s, 1, parcel_id_in)
      bind_int(s, 2, target_depot_id)
      bind_str(s, 3, chash)
      s
    } else {
      let s = prepare_stmt(
        self.conn,
        "SELECT \{PARCEL_SELECT_COLS} FROM parcels p JOIN depots d ON d.id = p.depot_id WHERE p.depot_id = ? AND p.pickup_code_hash = ? AND p.status IN ('ready','partial_picked')",
      )
      bind_int(s, 1, target_depot_id)
      bind_str(s, 2, chash)
      s
    }
    if (ps.step() catch { _ => false }) {
      let p = read_parcel_row(ps)
      matched_parcel = Some(p)
      picker_name = if p.recipient_name != "" { p.recipient_name } else { actor.nickname }
    }
    ps.finalize() catch { _ => () }

    // 2) If not personal code, try active one-time proxy grant in target_depot_id
    if matched_parcel is None {
      let now = @plugin_kit.now_iso()
      let gs = if parcel_id_in != "" {
        let s = prepare_stmt(
          self.conn,
          "SELECT g.id, g.parcel_id, g.delegate_name, g.expires_at FROM pickup_grants g WHERE g.parcel_id = ? AND g.depot_id = ? AND g.short_code_hash = ? AND g.status = 'active'",
        )
        bind_str(s, 1, parcel_id_in)
        bind_int(s, 2, target_depot_id)
        bind_str(s, 3, chash)
        s
      } else {
        let s = prepare_stmt(
          self.conn,
          "SELECT g.id, g.parcel_id, g.delegate_name, g.expires_at FROM pickup_grants g WHERE g.depot_id = ? AND g.short_code_hash = ? AND g.status = 'active'",
        )
        bind_int(s, 1, target_depot_id)
        bind_str(s, 2, chash)
        s
      }
      if (gs.step() catch { _ => false }) {
        let gid = col_str(gs, 0)
        let pid = col_str(gs, 1)
        let dname = col_str(gs, 2)
        let exp = col_str(gs, 3)
        gs.finalize() catch { _ => () }
        if exp != "" && now > exp {
          let ex = prepare_stmt(
            self.conn,
            "UPDATE pickup_grants SET status='expired' WHERE id=?",
          )
          bind_str(ex, 1, gid)
          run_stmt(ex) catch { _ => () }
          raise @plugin_kit.Forbidden("CODE_INVALIDATED: 代领授权码已过期失效")
        }
        match self.get_parcel(pid) {
          Some(p) if p.depot_id == target_depot_id => {
            if p.is_valuable {
              raise @plugin_kit.Forbidden("VALUABLE_NO_PROXY: 贵重件禁止代领")
            }
            if p.status != "ready" && p.status != "partial_picked" {
              raise @plugin_kit.Forbidden("CODE_INVALIDATED: 包裹当前不可使用该代领码领取")
            }
            matched_parcel = Some(p)
            matched_grant_id = gid
            picker_name = "代领人:\{dname}"
          }
          _ => ()
        }
      } else {
        gs.finalize() catch { _ => () }
      }
    }

    // 3) Check if code was explicitly invalidated (reassigned / rotated / revoked / voided) within same depot -> 410
    if matched_parcel is None {
      let inv_s = prepare_stmt(
        self.conn,
        "SELECT reason FROM invalidated_codes WHERE depot_id = ? AND code_hash = ? LIMIT 1",
      )
      bind_int(inv_s, 1, target_depot_id)
      bind_str(inv_s, 2, chash)
      let was_invalidated = inv_s.step() catch { _ => false }
      inv_s.finalize() catch { _ => () }
      if was_invalidated {
        raise @plugin_kit.Forbidden(
          "CODE_INVALIDATED: 旧取件码已因改派、轮换、撤回或结案而失效，请出示最新凭据",
        )
      }

      let rev_s = prepare_stmt(
        self.conn,
        "SELECT status FROM pickup_grants WHERE depot_id = ? AND short_code_hash = ? AND status IN ('revoked','expired','used') LIMIT 1",
      )
      bind_int(rev_s, 1, target_depot_id)
      bind_str(rev_s, 2, chash)
      let was_revoked = rev_s.step() catch { _ => false }
      rev_s.finalize() catch { _ => () }
      if was_revoked {
        raise @plugin_kit.Forbidden(
          "CODE_INVALIDATED: 该代领授权码已被撤回、已使用或已过期，立即失效",
        )
      }

      // Otherwise count as verification failure -> trigger cooldown on threshold
      let (fails, locked_until) = self.record_code_failure(target_depot_id, actor_key)
      if locked_until > 0L {
        let wait_sec = ((locked_until - @plugin_kit.now_ms() + 999L) / 1000L).to_int()
        raise @plugin_kit.Forbidden(
          "CODE_COOLDOWN: 短码核验连续失败 \{fails} 次已触发冷却，请 \{wait_sec} 秒后再试",
        )
      }
      raise @plugin_kit.NotFound("未在本园区匹配到有效的取件码或代领码")
    }
  }

  let parcel = match matched_parcel {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未匹配到可领取包裹")
  }
  if parcel.status == "quarantined" {
    raise @plugin_kit.Conflict("PARCEL_QUARANTINED", "该包裹处于异常隔离状态，请先完成异常确认后再领")
  }
  if parcel.status != "ready" && parcel.status != "partial_picked" {
    raise @plugin_kit.Conflict("PARCEL_NOT_PICKABLE", "该包裹当前状态不可领取")
  }

  // Determine which stored units to pick
  let all_units = self.list_package_units(parcel.id)
  let stored_units : Array[PackageUnit] = []
  for u in all_units {
    if u.status == "stored" {
      stored_units.push(u)
    }
  }
  if stored_units.is_empty() {
    raise @plugin_kit.Conflict("NO_UNITS_LEFT", "该包裹所有子件均已领取")
  }

  let target_unit_ids : Array[String] = []
  if !unit_ids.is_empty() {
    for uid in unit_ids {
      if stored_units.iter().any(u => u.id == uid) && !target_unit_ids.contains(uid) {
        target_unit_ids.push(uid)
      }
    }
    if target_unit_ids.is_empty() {
      raise @plugin_kit.Conflict("UNIT_ALREADY_PICKED", "所选子包裹已被领取或不可领取")
    }
  } else if pick_count > 0 && pick_count < stored_units.length() {
    for i in 0..<pick_count {
      target_unit_ids.push(stored_units[i].id)
    }
  } else {
    for u in stored_units {
      target_unit_ids.push(u.id)
    }
  }

  let now = @plugin_kit.now_iso()
  let old_hash = self.get_parcel_code_hash(parcel.id)
  let ev_id = "ev_" + @plugin_kit.random_hex(8)
  let audit_id = "aud_" + @plugin_kit.random_hex(8)
  let mut actually_picked : Int32 = 0
  let mut new_status = parcel.status

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    for uid in target_unit_ids {
      let ustmt = prepare_stmt(
        self.conn,
        "UPDATE package_units SET status='picked', picked_by=?, picked_by_name=?, picked_at=?, signature_note=?, updated_at=? WHERE id=? AND parcel_id=? AND status='stored'",
      )
      bind_int(ustmt, 1, actor.userid)
      bind_str(ustmt, 2, picker_name)
      bind_str(ustmt, 3, now)
      bind_str(ustmt, 4, signature_note)
      bind_str(ustmt, 5, now)
      bind_str(ustmt, 6, uid)
      bind_str(ustmt, 7, parcel.id)
      run_stmt(ustmt)
      if last_changes(self.conn) > 0 {
        actually_picked += 1
      }
    }
    if actually_picked == 0 {
      raise @plugin_kit.Conflict("CONCURRENT_PICKUP", "子包裹已被其他终端领走，请刷新")
    }

    // Recompute picked & remaining counts directly from package_units
    let cstmt = prepare_stmt(
      self.conn,
      "SELECT SUM(CASE WHEN status='picked' THEN 1 ELSE 0 END), SUM(CASE WHEN status='stored' THEN 1 ELSE 0 END) FROM package_units WHERE parcel_id=?",
    )
    bind_str(cstmt, 1, parcel.id)
    let mut picked_total : Int32 = 0
    let mut stored_left : Int32 = 0
    if (cstmt.step() catch { _ => false }) {
      picked_total = col_int(cstmt, 0)
      stored_left = col_int(cstmt, 1)
    }
    cstmt.finalize() catch { _ => () }

    new_status = if stored_left == 0 { "picked" } else { "partial_picked" }

    if matched_grant_id != "" {
      // One-time proxy grant consumed immediately on use!
      let gs = prepare_stmt(
        self.conn,
        "UPDATE pickup_grants SET status='used', used_at=? WHERE id=? AND status='active'",
      )
      bind_str(gs, 1, now)
      bind_str(gs, 2, matched_grant_id)
      run_stmt(gs)
    }

    if new_status == "picked" {
      // Final unit picked: invalidate pickup code and revoke any remaining grants
      self.record_invalidated_code(parcel.depot_id, parcel.id, old_hash, "picked_all", now)
      self.revoke_all_parcel_grants(parcel.id, "包裹已全部领完，剩余授权自动失效", now)
      let pstmt = prepare_stmt(
        self.conn,
        "UPDATE parcels SET picked_unit_count=?, status='picked', pickup_code_hash='', pickup_code_plain='', version=version+1, updated_at=? WHERE id=?",
      )
      bind_int(pstmt, 1, picked_total)
      bind_str(pstmt, 2, now)
      bind_str(pstmt, 3, parcel.id)
      run_stmt(pstmt)
    } else {
      let pstmt = prepare_stmt(
        self.conn,
        "UPDATE parcels SET picked_unit_count=?, status='partial_picked', version=version+1, updated_at=? WHERE id=?",
      )
      bind_int(pstmt, 1, picked_total)
      bind_str(pstmt, 2, now)
      bind_str(pstmt, 3, parcel.id)
      run_stmt(pstmt)
    }

    let sig_suffix = if signature_note != "" {
      "；签收备注：" + signature_note
    } else {
      ""
    }
    self.append_custody_event(
      ev_id,
      parcel.id,
      if target_unit_ids.length() == 1 { target_unit_ids[0] } else { "" },
      parcel.depot_id,
      if new_status == "picked" { "picked_all" } else { "picked_unit" },
      actor.userid,
      actor.nickname,
      parcel.status,
      new_status,
      "本次交接 \{actually_picked} 件（累计 \{picked_total}/\{parcel.unit_count}，领件：\{picker_name}）\{sig_suffix}",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  if mode != "employee_confirm" {
    self.reset_code_failures(target_depot_id, actor_key)
  }
  self.write_audit(
    audit_id,
    parcel.depot_id,
    actor.userid,
    actor.nickname,
    "parcel.pickup",
    "parcel",
    parcel.id,
    parcel.status,
    new_status,
    "领走 \{actually_picked} 件",
  )

  let updated_parcel = match self.get_parcel(parcel.id) {
    Some(p) => p
    None => parcel
  }
  let updated_units = self.list_package_units(parcel.id)
  (updated_parcel, updated_units, actually_picked)
}

///|
/// Return overdue/rejected parcel back to carrier with mandatory carrier receipt number.
pub async fn Store::return_parcel_to_carrier(
  self : Store,
  parcel_id : String,
  receipt_no : String,
  reason : String,
  actor : AuthUser,
) -> Parcel raise @plugin_kit.ApiFail {
  let parcel = match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定包裹")
  }
  if !actor.can_access_depot(parcel.depot_id) {
    raise @plugin_kit.NotFound("未在本园区找到指定包裹")
  }
  let rno = receipt_no.trim().to_owned()
  if rno == "" {
    raise @plugin_kit.BadRequest("RECEIPT_REQUIRED", "滞留退回承运商必须登记回执号")
  }
  if parcel.status == "picked" ||
    parcel.status == "returned" ||
    parcel.status == "voided" {
    raise @plugin_kit.Conflict("PARCEL_CLOSED", "该包裹已结案，不可重复退件")
  }

  let now = @plugin_kit.now_iso()
  let old_hash = self.get_parcel_code_hash(parcel_id)
  let ev_id = "ev_" + @plugin_kit.random_hex(8)
  let audit_id = "aud_" + @plugin_kit.random_hex(8)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    self.record_invalidated_code(parcel.depot_id, parcel_id, old_hash, "returned_to_carrier", now)
    self.revoke_all_parcel_grants(parcel_id, "包裹已退回承运商", now)

    let s1 = prepare_stmt(
      self.conn,
      "UPDATE parcels SET status='returned', returned_receipt_no=?, pickup_code_hash='', pickup_code_plain='', version=version+1, updated_at=? WHERE id=?",
    )
    bind_str(s1, 1, rno)
    bind_str(s1, 2, now)
    bind_str(s1, 3, parcel_id)
    run_stmt(s1)

    let s2 = prepare_stmt(
      self.conn,
      "UPDATE package_units SET status='returned', updated_at=? WHERE parcel_id=? AND status IN ('stored','quarantined')",
    )
    bind_str(s2, 1, now)
    bind_str(s2, 2, parcel_id)
    run_stmt(s2)

    self.append_custody_event(
      ev_id,
      parcel_id,
      "",
      parcel.depot_id,
      "returned",
      actor.userid,
      actor.nickname,
      parcel.status,
      "returned",
      "滞留退回承运商（回执号：\{rno}）；原因：\{reason}",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  self.write_audit(
    audit_id,
    parcel.depot_id,
    actor.userid,
    actor.nickname,
    "parcel.return",
    "parcel",
    parcel_id,
    parcel.status,
    "returned",
    "回执号 \{rno}",
  )
  match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("包裹不存在")
  }
}

///|
/// Open a mispickup dispute: freezes waybill/damage photos and preserves full history.
pub async fn Store::open_dispute(
  self : Store,
  parcel_id : String,
  reason : String,
  actor : AuthUser,
) -> Dispute raise @plugin_kit.ApiFail {
  let parcel = match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定包裹")
  }
  let is_owner = parcel.recipient_userid > 0 && parcel.recipient_userid == actor.userid
  if !is_owner && !actor.can_access_depot(parcel.depot_id) {
    raise @plugin_kit.NotFound("未找到指定包裹")
  }
  if reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "请填写错领或争议说明")
  }

  let id = "dsp_" + @plugin_kit.random_hex(8)
  let ev_id = "ev_" + @plugin_kit.random_hex(8)
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO disputes (id, parcel_id, depot_id, opened_by, opened_by_name, reason, status, created_at) VALUES (?,?,?,?,?,?,'open',?)",
    )
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, parcel_id)
    bind_int(stmt, 3, parcel.depot_id)
    bind_int(stmt, 4, actor.userid)
    bind_str(stmt, 5, actor.nickname)
    bind_str(stmt, 6, reason)
    bind_str(stmt, 7, now)
    run_stmt(stmt)

    let ps = prepare_stmt(
      self.conn,
      "UPDATE parcels SET status='disputed', dispute_frozen=1, version=version+1, updated_at=? WHERE id=?",
    )
    bind_str(ps, 1, now)
    bind_str(ps, 2, parcel_id)
    run_stmt(ps)

    self.append_custody_event(
      ev_id,
      parcel_id,
      "",
      parcel.depot_id,
      "dispute_opened",
      actor.userid,
      actor.nickname,
      parcel.status,
      "disputed",
      "发起错领纠纷（照片已争议冻结）：\{reason}",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_dispute(id) {
    Some(d) => d
    None => raise @plugin_kit.Internal("创建纠纷失败")
  }
}

///|
/// Supervisor witnesses physical return of mispicked parcel(s), restores units to `stored`,
/// reissues a fresh pickup code, and preserves full immutable custody history.
pub async fn Store::witness_dispute_return(
  self : Store,
  dispute_id : String,
  unit_ids : Array[String],
  resolution_note : String,
  unfreeze_photos : Bool,
  actor : AuthUser,
) -> (Dispute, Parcel) raise @plugin_kit.ApiFail {
  let d = match self.get_dispute(dispute_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("纠纷单不存在")
  }
  if !actor.can_supervise_depot(d.depot_id) {
    raise @plugin_kit.Forbidden("仅本站点主管或管理员可见证实物归还并重发凭据")
  }
  if d.status == "resolved" {
    raise @plugin_kit.Conflict("DISPUTE_RESOLVED", "该纠纷已结案")
  }
  let parcel = match self.get_parcel(d.parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("关联包裹不存在")
  }

  let now = @plugin_kit.now_iso()
  let new_code = generate_short_code()
  let new_hash = hash_secret_code(new_code)
  let expires_at = @plugin_kit.format_iso_sec(
    (@plugin_kit.now_ms() + 7L * 86_400_000L) / 1000L,
  )
  let old_hash = self.get_parcel_code_hash(parcel.id)
  let ev_id = "ev_" + @plugin_kit.random_hex(8)
  let audit_id = "aud_" + @plugin_kit.random_hex(8)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    self.record_invalidated_code(parcel.depot_id, parcel.id, old_hash, "dispute_reissued", now)
    self.revoke_all_parcel_grants(parcel.id, "错领归还重发新凭据，旧代领作废", now)

    if unit_ids.is_empty() {
      let us = prepare_stmt(
        self.conn,
        "UPDATE package_units SET status='stored', updated_at=? WHERE parcel_id=? AND status='picked'",
      )
      bind_str(us, 1, now)
      bind_str(us, 2, parcel.id)
      run_stmt(us)
    } else {
      for uid in unit_ids {
        let us = prepare_stmt(
          self.conn,
          "UPDATE package_units SET status='stored', updated_at=? WHERE id=? AND parcel_id=?",
        )
        bind_str(us, 1, now)
        bind_str(us, 2, uid)
        bind_str(us, 3, parcel.id)
        run_stmt(us)
      }
    }

    // Recompute picked count
    let cs = prepare_stmt(
      self.conn,
      "SELECT SUM(CASE WHEN status='picked' THEN 1 ELSE 0 END) FROM package_units WHERE parcel_id=?",
    )
    bind_str(cs, 1, parcel.id)
    let mut picked_total : Int32 = 0
    if (cs.step() catch { _ => false }) {
      picked_total = col_int(cs, 0)
    }
    cs.finalize() catch { _ => () }

    let restored_status = if picked_total > 0 { "partial_picked" } else { "ready" }
    let ps = prepare_stmt(
      self.conn,
      "UPDATE parcels SET status=?, picked_unit_count=?, dispute_frozen=?, pickup_code_hash=?, pickup_code_plain=?, pickup_code_version=pickup_code_version+1, code_expires_at=?, version=version+1, updated_at=? WHERE id=?",
    )
    bind_str(ps, 1, restored_status)
    bind_int(ps, 2, picked_total)
    bind_bool(ps, 3, !unfreeze_photos)
    bind_str(ps, 4, new_hash)
    bind_str(ps, 5, new_code)
    bind_str(ps, 6, expires_at)
    bind_str(ps, 7, now)
    bind_str(ps, 8, parcel.id)
    run_stmt(ps)

    let ds = prepare_stmt(
      self.conn,
      "UPDATE disputes SET status='resolved', witness_userid=?, witness_name=?, resolution_note=?, reissued_code=?, resolved_at=? WHERE id=?",
    )
    bind_int(ds, 1, actor.userid)
    bind_str(ds, 2, actor.nickname)
    bind_str(ds, 3, resolution_note)
    bind_str(ds, 4, new_code)
    bind_str(ds, 5, now)
    bind_str(ds, 6, dispute_id)
    run_stmt(ds)

    self.append_custody_event(
      ev_id,
      parcel.id,
      "",
      parcel.depot_id,
      "dispute_returned",
      actor.userid,
      actor.nickname,
      "disputed",
      restored_status,
      "主管 \{actor.nickname} 见证实物归还并重发新取件码（历史记录完整保留）：\{resolution_note}",
      now,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  self.write_audit(
    audit_id,
    parcel.depot_id,
    actor.userid,
    actor.nickname,
    "dispute.witness_return",
    "dispute",
    dispute_id,
    "open",
    "resolved",
    resolution_note,
  )
  let updated_d = match self.get_dispute(dispute_id) {
    Some(x) => x
    None => d
  }
  let updated_p = match self.get_parcel(parcel.id) {
    Some(p) => p
    None => parcel
  }
  (updated_d, updated_p)
}

///|
pub fn Store::attach_dispute_task(
  self : Store,
  dispute_id : String,
  task_id : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE disputes SET task_id=? WHERE id=?",
  )
  bind_int(stmt, 1, task_id)
  bind_str(stmt, 2, dispute_id)
  run_stmt(stmt)
}

///|
pub fn Store::get_dispute(
  self : Store,
  id : String,
) -> Dispute? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT x.id, x.parcel_id, p.parcel_no, x.depot_id, d.name, x.opened_by, x.opened_by_name, x.reason, x.status, x.witness_userid, x.witness_name, x.resolution_note, x.reissued_code, x.task_id, x.created_at, x.resolved_at FROM disputes x JOIN parcels p ON p.id = x.parcel_id JOIN depots d ON d.id = x.depot_id WHERE x.id = ?",
  )
  bind_str(stmt, 1, id)
  let mut res : Dispute? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_str(stmt, 0),
      parcel_id: col_str(stmt, 1),
      parcel_no: col_str(stmt, 2),
      depot_id: col_int(stmt, 3),
      depot_name: col_str(stmt, 4),
      opened_by: col_int(stmt, 5),
      opened_by_name: col_str(stmt, 6),
      reason: col_str(stmt, 7),
      status: col_str(stmt, 8),
      witness_userid: col_int(stmt, 9),
      witness_name: col_str(stmt, 10),
      resolution_note: col_str(stmt, 11),
      reissued_code: col_str(stmt, 12),
      task_id: col_int(stmt, 13),
      created_at: col_str(stmt, 14),
      resolved_at: col_str(stmt, 15),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::list_disputes(
  self : Store,
  depot_ids~ : Array[Int32] = [],
  allow_all~ : Bool = false,
  owner_userid~ : Int32 = 0,
) -> Array[Dispute] raise @plugin_kit.ApiFail {
  let sql = if owner_userid > 0 {
    "SELECT x.id, x.parcel_id, p.parcel_no, x.depot_id, d.name, x.opened_by, x.opened_by_name, x.reason, x.status, x.witness_userid, x.witness_name, x.resolution_note, x.reissued_code, x.task_id, x.created_at, x.resolved_at FROM disputes x JOIN parcels p ON p.id = x.parcel_id JOIN depots d ON d.id = x.depot_id WHERE x.opened_by = ? OR p.recipient_userid = ? ORDER BY x.created_at DESC LIMIT 100"
  } else if allow_all {
    "SELECT x.id, x.parcel_id, p.parcel_no, x.depot_id, d.name, x.opened_by, x.opened_by_name, x.reason, x.status, x.witness_userid, x.witness_name, x.resolution_note, x.reissued_code, x.task_id, x.created_at, x.resolved_at FROM disputes x JOIN parcels p ON p.id = x.parcel_id JOIN depots d ON d.id = x.depot_id ORDER BY x.created_at DESC LIMIT 100"
  } else if depot_ids.is_empty() {
    return []
  } else {
    let ph = depot_ids.map(_ => "?").join(",")
    "SELECT x.id, x.parcel_id, p.parcel_no, x.depot_id, d.name, x.opened_by, x.opened_by_name, x.reason, x.status, x.witness_userid, x.witness_name, x.resolution_note, x.reissued_code, x.task_id, x.created_at, x.resolved_at FROM disputes x JOIN parcels p ON p.id = x.parcel_id JOIN depots d ON d.id = x.depot_id WHERE x.depot_id IN (\{ph}) ORDER BY x.created_at DESC LIMIT 100"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if owner_userid > 0 {
    bind_int(stmt, 1, owner_userid)
    bind_int(stmt, 2, owner_userid)
  } else if !allow_all {
    for i in 0..<depot_ids.length() {
      bind_int(stmt, i + 1, depot_ids[i])
    }
  }
  let out : Array[Dispute] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        parcel_id: col_str(stmt, 1),
        parcel_no: col_str(stmt, 2),
        depot_id: col_int(stmt, 3),
        depot_name: col_str(stmt, 4),
        opened_by: col_int(stmt, 5),
        opened_by_name: col_str(stmt, 6),
        reason: col_str(stmt, 7),
        status: col_str(stmt, 8),
        witness_userid: col_int(stmt, 9),
        witness_name: col_str(stmt, 10),
        resolution_note: col_str(stmt, 11),
        reissued_code: col_str(stmt, 12),
        task_id: col_int(stmt, 13),
        created_at: col_str(stmt, 14),
        resolved_at: col_str(stmt, 15),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}
