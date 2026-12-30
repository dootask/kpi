///|
/// SQLite WAL persistence layer for Proof of Delivery:
/// Schema initialization, seed data (including cross-batch ¥1,000 order ORD-2026-1000),
/// routes, stops, consignments, lines, templates, uploads, roles, and audit logs.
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
      #|CREATE TABLE IF NOT EXISTS routes (
      #|  id TEXT PRIMARY KEY,
      #|  route_no TEXT NOT NULL UNIQUE,
      #|  route_date TEXT NOT NULL,
      #|  title TEXT NOT NULL,
      #|  depot_department_id INTEGER NOT NULL DEFAULT 0,
      #|  depot_name TEXT NOT NULL DEFAULT '',
      #|  zone TEXT NOT NULL DEFAULT '',
      #|  driver_user_id INTEGER NOT NULL DEFAULT 0,
      #|  driver_name TEXT NOT NULL DEFAULT '',
      #|  vehicle_no TEXT NOT NULL DEFAULT '',
      #|  dispatch_version INTEGER NOT NULL DEFAULT 1,
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  template_name TEXT NOT NULL DEFAULT '',
      #|  is_template INTEGER NOT NULL DEFAULT 0,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  closed_at TEXT NOT NULL DEFAULT '',
      #|  closed_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_routes_date_status ON routes(route_date, status);
      #|CREATE INDEX IF NOT EXISTS idx_routes_driver ON routes(driver_user_id, route_date);
      #|
      #|CREATE TABLE IF NOT EXISTS stops (
      #|  id TEXT PRIMARY KEY,
      #|  route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
      #|  stop_no TEXT NOT NULL UNIQUE,
      #|  seq_no INTEGER NOT NULL DEFAULT 1,
      #|  customer_name TEXT NOT NULL,
      #|  contact_name TEXT NOT NULL DEFAULT '',
      #|  contact_phone TEXT NOT NULL DEFAULT '',
      #|  address TEXT NOT NULL DEFAULT '',
      #|  zone TEXT NOT NULL DEFAULT '',
      #|  time_window_start TEXT NOT NULL DEFAULT '09:00',
      #|  time_window_end TEXT NOT NULL DEFAULT '18:00',
      #|  driver_user_id INTEGER NOT NULL DEFAULT 0,
      #|  driver_name TEXT NOT NULL DEFAULT '',
      #|  dispatch_version INTEGER NOT NULL DEFAULT 1,
      #|  status TEXT NOT NULL DEFAULT 'pending',
      #|  loaded_at TEXT NOT NULL DEFAULT '',
      #|  arrived_at TEXT NOT NULL DEFAULT '',
      #|  completed_at TEXT NOT NULL DEFAULT '',
      #|  pod_no TEXT NOT NULL DEFAULT '',
      #|  pod_hash TEXT NOT NULL DEFAULT '',
      #|  signer_name TEXT NOT NULL DEFAULT '',
      #|  signer_relation TEXT NOT NULL DEFAULT 'self',
      #|  is_proxy_sign INTEGER NOT NULL DEFAULT 0,
      #|  proxy_reason TEXT NOT NULL DEFAULT '',
      #|  signature_data TEXT NOT NULL DEFAULT '',
      #|  photo_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_stops_route ON stops(route_id, seq_no);
      #|CREATE INDEX IF NOT EXISTS idx_stops_driver ON stops(driver_user_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS consignments (
      #|  id TEXT PRIMARY KEY,
      #|  stop_id TEXT NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
      #|  route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
      #|  consignment_no TEXT NOT NULL UNIQUE,
      #|  order_no TEXT NOT NULL,
      #|  source_system TEXT NOT NULL DEFAULT 'manual',
      #|  split_seq INTEGER NOT NULL DEFAULT 1,
      #|  parent_consignment_id TEXT NOT NULL DEFAULT '',
      #|  amount_cents INTEGER NOT NULL DEFAULT 0,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_consignments_stop ON consignments(stop_id);
      #|CREATE INDEX IF NOT EXISTS idx_consignments_order ON consignments(order_no);
      #|
      #|CREATE TABLE IF NOT EXISTS delivery_lines (
      #|  id TEXT PRIMARY KEY,
      #|  consignment_id TEXT NOT NULL REFERENCES consignments(id) ON DELETE CASCADE,
      #|  stop_id TEXT NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
      #|  route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
      #|  order_no TEXT NOT NULL,
      #|  sku TEXT NOT NULL,
      #|  item_name TEXT NOT NULL,
      #|  unit TEXT NOT NULL DEFAULT '件',
      #|  unit_price_cents INTEGER NOT NULL DEFAULT 0,
      #|  dispatched_qty INTEGER NOT NULL DEFAULT 0,
      #|  loaded_qty INTEGER NOT NULL DEFAULT 0,
      #|  signed_qty INTEGER NOT NULL DEFAULT 0,
      #|  rejected_qty INTEGER NOT NULL DEFAULT 0,
      #|  returned_qty INTEGER NOT NULL DEFAULT 0,
      #|  shortage_qty INTEGER NOT NULL DEFAULT 0,
      #|  damaged_qty INTEGER NOT NULL DEFAULT 0,
      #|  redelivery_qty INTEGER NOT NULL DEFAULT 0,
      #|  redelivery_dispatched INTEGER NOT NULL DEFAULT 0,
      #|  settled_loss_qty INTEGER NOT NULL DEFAULT 0,
      #|  loss_resolution TEXT NOT NULL DEFAULT 'none',
      #|  loss_resolution_note TEXT NOT NULL DEFAULT '',
      #|  exception_reason TEXT NOT NULL DEFAULT '',
      #|  parent_line_id TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_lines_consignment ON delivery_lines(consignment_id);
      #|CREATE INDEX IF NOT EXISTS idx_lines_stop ON delivery_lines(stop_id);
      #|CREATE INDEX IF NOT EXISTS idx_lines_route ON delivery_lines(route_id);
      #|
      #|CREATE TABLE IF NOT EXISTS attempts (
      #|  id TEXT PRIMARY KEY,
      #|  stop_id TEXT NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
      #|  route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
      #|  attempt_no INTEGER NOT NULL DEFAULT 1,
      #|  attempt_type TEXT NOT NULL,
      #|  actor_user_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  signer_name TEXT NOT NULL DEFAULT '',
      #|  signer_relation TEXT NOT NULL DEFAULT 'self',
      #|  is_proxy_sign INTEGER NOT NULL DEFAULT 0,
      #|  proxy_reason TEXT NOT NULL DEFAULT '',
      #|  dispatch_version INTEGER NOT NULL DEFAULT 1,
      #|  device_event_id TEXT NOT NULL DEFAULT '',
      #|  pod_hash TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  payload_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_attempts_stop ON attempts(stop_id, created_at);
      #|
      #|CREATE TABLE IF NOT EXISTS pod_files (
      #|  id TEXT PRIMARY KEY,
      #|  stop_id TEXT NOT NULL DEFAULT '',
      #|  route_id TEXT NOT NULL DEFAULT '',
      #|  file_kind TEXT NOT NULL DEFAULT 'photo',
      #|  filename TEXT NOT NULL,
      #|  ext TEXT NOT NULL DEFAULT '',
      #|  mime TEXT NOT NULL DEFAULT 'application/octet-stream',
      #|  size INTEGER NOT NULL DEFAULT 0,
      #|  sha256 TEXT NOT NULL DEFAULT '',
      #|  storage_name TEXT NOT NULL,
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_pod_files_stop ON pod_files(stop_id);
      #|
      #|CREATE TABLE IF NOT EXISTS return_handoffs (
      #|  id TEXT PRIMARY KEY,
      #|  handoff_no TEXT NOT NULL UNIQUE,
      #|  route_id TEXT NOT NULL,
      #|  route_no TEXT NOT NULL DEFAULT '',
      #|  stop_id TEXT NOT NULL,
      #|  stop_no TEXT NOT NULL DEFAULT '',
      #|  customer_name TEXT NOT NULL DEFAULT '',
      #|  line_id TEXT NOT NULL REFERENCES delivery_lines(id) ON DELETE CASCADE,
      #|  order_no TEXT NOT NULL,
      #|  sku TEXT NOT NULL,
      #|  item_name TEXT NOT NULL,
      #|  qty INTEGER NOT NULL,
      #|  condition TEXT NOT NULL DEFAULT 'intact',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  scan_code TEXT NOT NULL DEFAULT '',
      #|  received_by INTEGER NOT NULL DEFAULT 0,
      #|  received_by_name TEXT NOT NULL DEFAULT '',
      #|  exported_to_returns INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_handoffs_route ON return_handoffs(route_id);
      #|
      #|CREATE TABLE IF NOT EXISTS device_events (
      #|  id TEXT PRIMARY KEY,
      #|  stop_id TEXT NOT NULL,
      #|  route_id TEXT NOT NULL,
      #|  device_event_id TEXT NOT NULL,
      #|  dispatch_version INTEGER NOT NULL DEFAULT 1,
      #|  actor_user_id INTEGER NOT NULL DEFAULT 0,
      #|  event_type TEXT NOT NULL DEFAULT 'pod_submit',
      #|  payload_hash TEXT NOT NULL,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(stop_id, device_event_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS share_grants (
      #|  id TEXT PRIMARY KEY,
      #|  stop_id TEXT NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
      #|  route_id TEXT NOT NULL,
      #|  token_hash TEXT NOT NULL UNIQUE,
      #|  token_preview TEXT NOT NULL DEFAULT '',
      #|  verify_code TEXT NOT NULL DEFAULT '',
      #|  expires_at TEXT NOT NULL,
      #|  max_uses INTEGER NOT NULL DEFAULT 20,
      #|  used_count INTEGER NOT NULL DEFAULT 0,
      #|  revoked_at TEXT NOT NULL DEFAULT '',
      #|  revoked_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_shares_stop ON share_grants(stop_id);
      #|
      #|CREATE TABLE IF NOT EXISTS dispatch_reassignments (
      #|  id TEXT PRIMARY KEY,
      #|  route_id TEXT NOT NULL,
      #|  stop_id TEXT NOT NULL DEFAULT '',
      #|  old_driver_id INTEGER NOT NULL DEFAULT 0,
      #|  old_driver_name TEXT NOT NULL DEFAULT '',
      #|  new_driver_id INTEGER NOT NULL DEFAULT 0,
      #|  new_driver_name TEXT NOT NULL DEFAULT '',
      #|  old_dispatch_version INTEGER NOT NULL DEFAULT 1,
      #|  new_dispatch_version INTEGER NOT NULL DEFAULT 2,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  task_id INTEGER NOT NULL DEFAULT 0,
      #|  task_title TEXT NOT NULL DEFAULT '',
      #|  operator_id INTEGER NOT NULL DEFAULT 0,
      #|  operator_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS address_templates (
      #|  id TEXT PRIMARY KEY,
      #|  name TEXT NOT NULL,
      #|  customer_name TEXT NOT NULL,
      #|  contact_name TEXT NOT NULL DEFAULT '',
      #|  contact_phone TEXT NOT NULL DEFAULT '',
      #|  address TEXT NOT NULL,
      #|  zone TEXT NOT NULL DEFAULT '',
      #|  default_window_start TEXT NOT NULL DEFAULT '09:00',
      #|  default_window_end TEXT NOT NULL DEFAULT '18:00',
      #|  created_at TEXT NOT NULL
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
      #|CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
      #|
      #|CREATE TABLE IF NOT EXISTS role_bindings (
      #|  user_id INTEGER NOT NULL,
      #|  role TEXT NOT NULL,
      #|  PRIMARY KEY(user_id, role)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS app_settings (
      #|  key TEXT PRIMARY KEY,
      #|  value TEXT NOT NULL
      #|);
    ),
  )
}

///|
fn Store::count_routes(self : Store) -> Int32 {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM routes") catch {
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
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_routes() > 0 {
    return
  }
  let now = @plugin_kit.now_iso()
  let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let yesterday = @plugin_kit.format_date_utc(@plugin_kit.now_ms() - 86_400_000L)

  // Seed Address Templates
  exec_sql(
    self.conn,
    (
      #|INSERT OR IGNORE INTO address_templates(id,name,customer_name,contact_name,contact_phone,address,zone,default_window_start,default_window_end,created_at) VALUES
      #|('tpl_addr_1','星辰商贸华东总仓','星辰商贸有限公司','林经理','13800138001','上海市浦东新区张江高科技园区科苑路88号3号门','浦东东区','09:00','12:00','2026-12-28T08:00:00Z'),
      #|('tpl_addr_2','明远科技园B座收货口','明远科技有限公司','周主管','13800138002','上海市徐汇区宜山路900号B座地下卸货区','徐汇南区','10:00','14:00','2026-12-28T08:00:00Z'),
      #|('tpl_addr_3','云帆连锁静安旗舰店','云帆连锁商业','陈店长','13800138003','上海市静安区南京西路1266号后仓收货通道','静安核心','13:00','17:00','2026-12-28T08:00:00Z');
    ),
  )

  // Route 1: Active today route containing the cross-batch ¥1,000 order (ORD-2026-1000)
  // Stop 1: 10 dispatched -> 7 signed, 2 rejected (awaiting return handoff), 1 shortage (awaiting loss resolution)
  let r1 = "rt_seed_1"
  let s1 = "stp_seed_1"
  let s2 = "stp_seed_2"
  let s3 = "stp_seed_3"

  let stmt_r1 = prepare_stmt(
    self.conn,
    "INSERT INTO routes(id,route_no,route_date,title,depot_department_id,depot_name,zone,driver_user_id,driver_name,vehicle_no,dispatch_version,status,template_name,is_template,notes,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_r1, 1, r1)
  bind_str(stmt_r1, 2, "RT-20261229-01")
  bind_str(stmt_r1, 3, today)
  bind_str(stmt_r1, 4, "华东城配 A 线（含 ¥1,000 批次验收单）")
  bind_int(stmt_r1, 5, 1)
  bind_str(stmt_r1, 6, "上海浦东一号仓")
  bind_str(stmt_r1, 7, "浦东-徐汇片区")
  bind_int(stmt_r1, 8, 1)
  bind_str(stmt_r1, 9, "王强（主驾）")
  bind_str(stmt_r1, 10, "沪A·D8821")
  bind_int(stmt_r1, 11, 1)
  bind_str(stmt_r1, 12, "in_transit")
  bind_str(stmt_r1, 13, "华东标准城配模板")
  bind_bool(stmt_r1, 14, true)
  bind_str(stmt_r1, 15, "含跨模块集成验收订单 ORD-2026-1000（部分签收+拒收待返仓+少货待裁决）")
  bind_int(stmt_r1, 16, 1)
  bind_str(stmt_r1, 17, now)
  bind_str(stmt_r1, 18, now)
  step_and_finalize(stmt_r1)

  // Stop 1 (Partial POD: 10 dispatched -> 7 signed, 2 rejected, 1 shortage)
  let pod1_lines : Array[DeliveryLine] = [
    {
      id: "ln_seed_1",
      consignment_id: "cgn_seed_1",
      stop_id: s1,
      route_id: r1,
      order_no: "ORD-2026-1000",
      sku: "SKU-1001",
      item_name: "智能温控仪 Pro",
      unit: "台",
      unit_price_cents: 10000L,
      dispatched_qty: 10,
      loaded_qty: 10,
      signed_qty: 7,
      rejected_qty: 2,
      returned_qty: 0,
      shortage_qty: 1,
      damaged_qty: 0,
      redelivery_qty: 0,
      redelivery_dispatched: false,
      settled_loss_qty: 0,
      loss_resolution: "none",
      loss_resolution_note: "",
      exception_reason: "2台外箱受潮客户拒收待返仓；1台出库复核漏装待裁决",
      parent_line_id: "",
      created_at: now,
      updated_at: now,
    },
  ]
  let pod1_hash = compute_pod_sha256(
    "POD-20261229-001",
    "STP-20261229-01",
    now,
    "林经理",
    "self",
    false,
    "",
    pod1_lines,
  )

  let stmt_s1 = prepare_stmt(
    self.conn,
    "INSERT INTO stops(id,route_id,stop_no,seq_no,customer_name,contact_name,contact_phone,address,zone,time_window_start,time_window_end,driver_user_id,driver_name,dispatch_version,status,loaded_at,arrived_at,completed_at,pod_no,pod_hash,signer_name,signer_relation,is_proxy_sign,proxy_reason,signature_data,photo_ids_json,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_s1, 1, s1)
  bind_str(stmt_s1, 2, r1)
  bind_str(stmt_s1, 3, "STP-20261229-01")
  bind_int(stmt_s1, 4, 1)
  bind_str(stmt_s1, 5, "星辰商贸有限公司")
  bind_str(stmt_s1, 6, "林经理")
  bind_str(stmt_s1, 7, "13800138001")
  bind_str(stmt_s1, 8, "上海市浦东新区张江高科技园区科苑路88号3号门")
  bind_str(stmt_s1, 9, "浦东东区")
  bind_str(stmt_s1, 10, "09:00")
  bind_str(stmt_s1, 11, "11:30")
  bind_int(stmt_s1, 12, 1)
  bind_str(stmt_s1, 13, "王强（主驾）")
  bind_int(stmt_s1, 14, 1)
  bind_str(stmt_s1, 15, "partial")
  bind_str(stmt_s1, 16, now)
  bind_str(stmt_s1, 17, now)
  bind_str(stmt_s1, 18, now)
  bind_str(stmt_s1, 19, "POD-20261229-001")
  bind_str(stmt_s1, 20, pod1_hash)
  bind_str(stmt_s1, 21, "林经理")
  bind_str(stmt_s1, 22, "self")
  bind_bool(stmt_s1, 23, false)
  bind_str(stmt_s1, 24, "")
  bind_str(stmt_s1, 25, "")
  bind_str(stmt_s1, 26, "[]")
  bind_str(stmt_s1, 27, "客户当场验货签收7台，2台外箱受潮拒收带回，1台少货待仓配核清")
  bind_str(stmt_s1, 28, now)
  bind_str(stmt_s1, 29, now)
  step_and_finalize(stmt_s1)

  let stmt_c1 = prepare_stmt(
    self.conn,
    "INSERT INTO consignments(id,stop_id,route_id,consignment_no,order_no,source_system,split_seq,parent_consignment_id,amount_cents,currency,status,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_c1, 1, "cgn_seed_1")
  bind_str(stmt_c1, 2, s1)
  bind_str(stmt_c1, 3, r1)
  bind_str(stmt_c1, 4, "CGN-20261229-01")
  bind_str(stmt_c1, 5, "ORD-2026-1000")
  bind_str(stmt_c1, 6, "order-erp")
  bind_int(stmt_c1, 7, 1)
  bind_str(stmt_c1, 8, "")
  bind_i64(stmt_c1, 9, 100000L) // ¥1,000.00
  bind_str(stmt_c1, 10, "CNY")
  bind_str(stmt_c1, 11, "partial")
  bind_str(stmt_c1, 12, "批次集成验收订单（原始金额 ¥1,000.00）")
  bind_str(stmt_c1, 13, now)
  step_and_finalize(stmt_c1)

  self.insert_line_record(pod1_lines[0])
  self.insert_attempt_record(
    s1,
    r1,
    1,
    "pod_submit",
    1,
    "王强（主驾）",
    "林经理",
    "self",
    false,
    "",
    1,
    "seed_evt_pod_1",
    pod1_hash,
    "首投部分签收：实收7、拒收2、少货1",
    "{\"signedQty\":7,\"rejectedQty\":2,\"shortageQty\":1}",
    now,
  )

  // Stop 2 (Delivered cleanly, full POD)
  let pod2_lines : Array[DeliveryLine] = [
    {
      id: "ln_seed_2",
      consignment_id: "cgn_seed_2",
      stop_id: s2,
      route_id: r1,
      order_no: "ORD-2026-1002",
      sku: "SKU-2003",
      item_name: "工业无线扫码枪 S2",
      unit: "套",
      unit_price_cents: 17000L,
      dispatched_qty: 4,
      loaded_qty: 4,
      signed_qty: 4,
      rejected_qty: 0,
      returned_qty: 0,
      shortage_qty: 0,
      damaged_qty: 0,
      redelivery_qty: 0,
      redelivery_dispatched: false,
      settled_loss_qty: 0,
      loss_resolution: "none",
      loss_resolution_note: "",
      exception_reason: "",
      parent_line_id: "",
      created_at: now,
      updated_at: now,
    },
  ]
  let pod2_hash = compute_pod_sha256(
    "POD-20261229-002",
    "STP-20261229-02",
    now,
    "周主管",
    "self",
    false,
    "",
    pod2_lines,
  )

  let stmt_s2 = prepare_stmt(
    self.conn,
    "INSERT INTO stops(id,route_id,stop_no,seq_no,customer_name,contact_name,contact_phone,address,zone,time_window_start,time_window_end,driver_user_id,driver_name,dispatch_version,status,loaded_at,arrived_at,completed_at,pod_no,pod_hash,signer_name,signer_relation,is_proxy_sign,proxy_reason,signature_data,photo_ids_json,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_s2, 1, s2)
  bind_str(stmt_s2, 2, r1)
  bind_str(stmt_s2, 3, "STP-20261229-02")
  bind_int(stmt_s2, 4, 2)
  bind_str(stmt_s2, 5, "明远科技有限公司")
  bind_str(stmt_s2, 6, "周主管")
  bind_str(stmt_s2, 7, "13800138002")
  bind_str(stmt_s2, 8, "上海市徐汇区宜山路900号B座地下卸货区")
  bind_str(stmt_s2, 9, "徐汇南区")
  bind_str(stmt_s2, 10, "10:00")
  bind_str(stmt_s2, 11, "13:00")
  bind_int(stmt_s2, 12, 1)
  bind_str(stmt_s2, 13, "王强（主驾）")
  bind_int(stmt_s2, 14, 1)
  bind_str(stmt_s2, 15, "cleared")
  bind_str(stmt_s2, 16, now)
  bind_str(stmt_s2, 17, now)
  bind_str(stmt_s2, 18, now)
  bind_str(stmt_s2, 19, "POD-20261229-002")
  bind_str(stmt_s2, 20, pod2_hash)
  bind_str(stmt_s2, 21, "周主管")
  bind_str(stmt_s2, 22, "self")
  bind_bool(stmt_s2, 23, false)
  bind_str(stmt_s2, 24, "")
  bind_str(stmt_s2, 25, "")
  bind_str(stmt_s2, 26, "[]")
  bind_str(stmt_s2, 27, "完好全签")
  bind_str(stmt_s2, 28, now)
  bind_str(stmt_s2, 29, now)
  step_and_finalize(stmt_s2)

  let stmt_c2 = prepare_stmt(
    self.conn,
    "INSERT INTO consignments(id,stop_id,route_id,consignment_no,order_no,source_system,split_seq,parent_consignment_id,amount_cents,currency,status,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_c2, 1, "cgn_seed_2")
  bind_str(stmt_c2, 2, s2)
  bind_str(stmt_c2, 3, r1)
  bind_str(stmt_c2, 4, "CGN-20261229-02")
  bind_str(stmt_c2, 5, "ORD-2026-1002")
  bind_str(stmt_c2, 6, "order-erp")
  bind_int(stmt_c2, 7, 1)
  bind_str(stmt_c2, 8, "")
  bind_i64(stmt_c2, 9, 68000L)
  bind_str(stmt_c2, 10, "CNY")
  bind_str(stmt_c2, 11, "delivered")
  bind_str(stmt_c2, 12, "")
  bind_str(stmt_c2, 13, now)
  step_and_finalize(stmt_c2)
  self.insert_line_record(pod2_lines[0])
  self.insert_attempt_record(
    s2,
    r1,
    1,
    "pod_submit",
    1,
    "王强（主驾）",
    "周主管",
    "self",
    false,
    "",
    1,
    "seed_evt_pod_2",
    pod2_hash,
    "首投完好全签",
    "{\"signedQty\":4}",
    now,
  )

  // Stop 3 (Loaded, ready for driver single-stop delivery workflow)
  let stmt_s3 = prepare_stmt(
    self.conn,
    "INSERT INTO stops(id,route_id,stop_no,seq_no,customer_name,contact_name,contact_phone,address,zone,time_window_start,time_window_end,driver_user_id,driver_name,dispatch_version,status,loaded_at,arrived_at,completed_at,pod_no,pod_hash,signer_name,signer_relation,is_proxy_sign,proxy_reason,signature_data,photo_ids_json,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_s3, 1, s3)
  bind_str(stmt_s3, 2, r1)
  bind_str(stmt_s3, 3, "STP-20261229-03")
  bind_int(stmt_s3, 4, 3)
  bind_str(stmt_s3, 5, "云帆连锁静安旗舰店")
  bind_str(stmt_s3, 6, "陈店长")
  bind_str(stmt_s3, 7, "13800138003")
  bind_str(stmt_s3, 8, "上海市静安区南京西路1266号后仓收货通道")
  bind_str(stmt_s3, 9, "静安核心")
  bind_str(stmt_s3, 10, "14:00")
  bind_str(stmt_s3, 11, "17:30")
  bind_int(stmt_s3, 12, 1)
  bind_str(stmt_s3, 13, "王强（主驾）")
  bind_int(stmt_s3, 14, 1)
  bind_str(stmt_s3, 15, "loaded")
  bind_str(stmt_s3, 16, now)
  bind_str(stmt_s3, 17, "")
  bind_str(stmt_s3, 18, "")
  bind_str(stmt_s3, 19, "")
  bind_str(stmt_s3, 20, "")
  bind_str(stmt_s3, 21, "")
  bind_str(stmt_s3, 22, "self")
  bind_bool(stmt_s3, 23, false)
  bind_str(stmt_s3, 24, "")
  bind_str(stmt_s3, 25, "")
  bind_str(stmt_s3, 26, "[]")
  bind_str(stmt_s3, 27, "已装车扫码核货完成，待送达签收")
  bind_str(stmt_s3, 28, now)
  bind_str(stmt_s3, 29, now)
  step_and_finalize(stmt_s3)

  let stmt_c3 = prepare_stmt(
    self.conn,
    "INSERT INTO consignments(id,stop_id,route_id,consignment_no,order_no,source_system,split_seq,parent_consignment_id,amount_cents,currency,status,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_c3, 1, "cgn_seed_3")
  bind_str(stmt_c3, 2, s3)
  bind_str(stmt_c3, 3, r1)
  bind_str(stmt_c3, 4, "CGN-20261229-03")
  bind_str(stmt_c3, 5, "ORD-2026-1003")
  bind_str(stmt_c3, 6, "order-erp")
  bind_int(stmt_c3, 7, 1)
  bind_str(stmt_c3, 8, "")
  bind_i64(stmt_c3, 9, 45000L)
  bind_str(stmt_c3, 10, "CNY")
  bind_str(stmt_c3, 11, "active")
  bind_str(stmt_c3, 12, "")
  bind_str(stmt_c3, 13, now)
  step_and_finalize(stmt_c3)

  self.insert_line_record({
    id: "ln_seed_3",
    consignment_id: "cgn_seed_3",
    stop_id: s3,
    route_id: r1,
    order_no: "ORD-2026-1003",
    sku: "SKU-3005",
    item_name: "80mm 热敏回单耗材箱",
    unit: "箱",
    unit_price_cents: 9000L,
    dispatched_qty: 5,
    loaded_qty: 5,
    signed_qty: 0,
    rejected_qty: 0,
    returned_qty: 0,
    shortage_qty: 0,
    damaged_qty: 0,
    redelivery_qty: 0,
    redelivery_dispatched: false,
    settled_loss_qty: 0,
    loss_resolution: "none",
    loss_resolution_note: "",
    exception_reason: "",
    parent_line_id: "",
    created_at: now,
    updated_at: now,
  })

  // Route 2: Dispatched route awaiting loading (multi-consignment same stop demo)
  let r2 = "rt_seed_2"
  let s4 = "stp_seed_4"
  let stmt_r2 = prepare_stmt(
    self.conn,
    "INSERT INTO routes(id,route_no,route_date,title,depot_department_id,depot_name,zone,driver_user_id,driver_name,vehicle_no,dispatch_version,status,template_name,is_template,notes,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_r2, 1, r2)
  bind_str(stmt_r2, 2, "RT-20261229-02")
  bind_str(stmt_r2, 3, today)
  bind_str(stmt_r2, 4, "城南冷链午间专线")
  bind_int(stmt_r2, 5, 1)
  bind_str(stmt_r2, 6, "上海闵行冷链仓")
  bind_str(stmt_r2, 7, "闵行-松江片区")
  bind_int(stmt_r2, 8, 2)
  bind_str(stmt_r2, 9, "李明（冷链）")
  bind_str(stmt_r2, 10, "沪A·F3109")
  bind_int(stmt_r2, 11, 1)
  bind_str(stmt_r2, 12, "dispatched")
  bind_str(stmt_r2, 13, "城南冷链标准线")
  bind_bool(stmt_r2, 14, true)
  bind_str(stmt_r2, 15, "支持同点多单合并送达，待司机扫码装车")
  bind_int(stmt_r2, 16, 1)
  bind_str(stmt_r2, 17, now)
  bind_str(stmt_r2, 18, now)
  step_and_finalize(stmt_r2)

  let stmt_s4 = prepare_stmt(
    self.conn,
    "INSERT INTO stops(id,route_id,stop_no,seq_no,customer_name,contact_name,contact_phone,address,zone,time_window_start,time_window_end,driver_user_id,driver_name,dispatch_version,status,loaded_at,arrived_at,completed_at,pod_no,pod_hash,signer_name,signer_relation,is_proxy_sign,proxy_reason,signature_data,photo_ids_json,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_s4, 1, s4)
  bind_str(stmt_s4, 2, r2)
  bind_str(stmt_s4, 3, "STP-20261229-04")
  bind_int(stmt_s4, 4, 1)
  bind_str(stmt_s4, 5, "鲜汇生鲜配送中心")
  bind_str(stmt_s4, 6, "赵仓管")
  bind_str(stmt_s4, 7, "13900139004")
  bind_str(stmt_s4, 8, "上海市闵行区申昆路1500号冷链月台4号口")
  bind_str(stmt_s4, 9, "闵行南区")
  bind_str(stmt_s4, 10, "13:00")
  bind_str(stmt_s4, 11, "16:00")
  bind_int(stmt_s4, 12, 2)
  bind_str(stmt_s4, 13, "李明（冷链）")
  bind_int(stmt_s4, 14, 1)
  bind_str(stmt_s4, 15, "pending")
  bind_str(stmt_s4, 16, "")
  bind_str(stmt_s4, 17, "")
  bind_str(stmt_s4, 18, "")
  bind_str(stmt_s4, 19, "")
  bind_str(stmt_s4, 20, "")
  bind_str(stmt_s4, 21, "")
  bind_str(stmt_s4, 22, "self")
  bind_bool(stmt_s4, 23, false)
  bind_str(stmt_s4, 24, "")
  bind_str(stmt_s4, 25, "")
  bind_str(stmt_s4, 26, "[]")
  bind_str(stmt_s4, 27, "同点合并 2 笔订单")
  bind_str(stmt_s4, 28, now)
  bind_str(stmt_s4, 29, now)
  step_and_finalize(stmt_s4)

  let stmt_c4a = prepare_stmt(
    self.conn,
    "INSERT INTO consignments(id,stop_id,route_id,consignment_no,order_no,source_system,split_seq,parent_consignment_id,amount_cents,currency,status,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_c4a, 1, "cgn_seed_4a")
  bind_str(stmt_c4a, 2, s4)
  bind_str(stmt_c4a, 3, r2)
  bind_str(stmt_c4a, 4, "CGN-20261229-04A")
  bind_str(stmt_c4a, 5, "ORD-2026-1010")
  bind_str(stmt_c4a, 6, "order-erp")
  bind_int(stmt_c4a, 7, 1)
  bind_str(stmt_c4a, 8, "")
  bind_i64(stmt_c4a, 9, 120000L)
  bind_str(stmt_c4a, 10, "CNY")
  bind_str(stmt_c4a, 11, "active")
  bind_str(stmt_c4a, 12, "第一批主单")
  bind_str(stmt_c4a, 13, now)
  step_and_finalize(stmt_c4a)

  self.insert_line_record({
    id: "ln_seed_4a",
    consignment_id: "cgn_seed_4a",
    stop_id: s4,
    route_id: r2,
    order_no: "ORD-2026-1010",
    sku: "SKU-5001",
    item_name: "冷链蓄冷保温箱 45L",
    unit: "个",
    unit_price_cents: 20000L,
    dispatched_qty: 6,
    loaded_qty: 0,
    signed_qty: 0,
    rejected_qty: 0,
    returned_qty: 0,
    shortage_qty: 0,
    damaged_qty: 0,
    redelivery_qty: 0,
    redelivery_dispatched: false,
    settled_loss_qty: 0,
    loss_resolution: "none",
    loss_resolution_note: "",
    exception_reason: "",
    parent_line_id: "",
    created_at: now,
    updated_at: now,
  })

  // Route 3: Yesterday closed route with completed return handoff (for history/analytics/returns CSV)
  let r3 = "rt_seed_3"
  let s5 = "stp_seed_5"
  let stmt_r3 = prepare_stmt(
    self.conn,
    "INSERT INTO routes(id,route_no,route_date,title,depot_department_id,depot_name,zone,driver_user_id,driver_name,vehicle_no,dispatch_version,status,template_name,is_template,notes,closed_at,closed_by,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_r3, 1, r3)
  bind_str(stmt_r3, 2, "RT-20261228-09")
  bind_str(stmt_r3, 3, yesterday)
  bind_str(stmt_r3, 4, "华东城配历史核清线")
  bind_int(stmt_r3, 5, 1)
  bind_str(stmt_r3, 6, "上海浦东一号仓")
  bind_str(stmt_r3, 7, "浦东东区")
  bind_int(stmt_r3, 8, 1)
  bind_str(stmt_r3, 9, "王强（主驾）")
  bind_str(stmt_r3, 10, "沪A·D8821")
  bind_int(stmt_r3, 11, 1)
  bind_str(stmt_r3, 12, "closed")
  bind_str(stmt_r3, 13, "")
  bind_bool(stmt_r3, 14, false)
  bind_str(stmt_r3, 15, "全部签收与返仓已核清关闭")
  bind_str(stmt_r3, 16, now)
  bind_int(stmt_r3, 17, 1)
  bind_int(stmt_r3, 18, 1)
  bind_str(stmt_r3, 19, now)
  bind_str(stmt_r3, 20, now)
  step_and_finalize(stmt_r3)

  let pod5_lines : Array[DeliveryLine] = [
    {
      id: "ln_seed_5",
      consignment_id: "cgn_seed_5",
      stop_id: s5,
      route_id: r3,
      order_no: "ORD-2026-0988",
      sku: "SKU-1002",
      item_name: "冷链温度记录仪 Mini",
      unit: "台",
      unit_price_cents: 15000L,
      dispatched_qty: 8,
      loaded_qty: 8,
      signed_qty: 7,
      rejected_qty: 1,
      returned_qty: 1,
      shortage_qty: 0,
      damaged_qty: 0,
      redelivery_qty: 0,
      redelivery_dispatched: false,
      settled_loss_qty: 0,
      loss_resolution: "none",
      loss_resolution_note: "",
      exception_reason: "外包装压痕客户拒收，已返仓核销",
      parent_line_id: "",
      created_at: now,
      updated_at: now,
    },
  ]
  let pod5_hash = compute_pod_sha256(
    "POD-20261228-019",
    "STP-20261228-05",
    now,
    "孙前台",
    "frontdesk",
    true,
    "收货人出差，电话授权前台代收",
    pod5_lines,
  )

  let stmt_s5 = prepare_stmt(
    self.conn,
    "INSERT INTO stops(id,route_id,stop_no,seq_no,customer_name,contact_name,contact_phone,address,zone,time_window_start,time_window_end,driver_user_id,driver_name,dispatch_version,status,loaded_at,arrived_at,completed_at,pod_no,pod_hash,signer_name,signer_relation,is_proxy_sign,proxy_reason,signature_data,photo_ids_json,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_s5, 1, s5)
  bind_str(stmt_s5, 2, r3)
  bind_str(stmt_s5, 3, "STP-20261228-05")
  bind_int(stmt_s5, 4, 1)
  bind_str(stmt_s5, 5, "恒通医药华东站")
  bind_str(stmt_s5, 6, "郑主任")
  bind_str(stmt_s5, 7, "13700137005")
  bind_str(stmt_s5, 8, "上海市浦东新区金桥路1888号2幢")
  bind_str(stmt_s5, 9, "浦东东区")
  bind_str(stmt_s5, 10, "09:00")
  bind_str(stmt_s5, 11, "12:00")
  bind_int(stmt_s5, 12, 1)
  bind_str(stmt_s5, 13, "王强（主驾）")
  bind_int(stmt_s5, 14, 1)
  bind_str(stmt_s5, 15, "cleared")
  bind_str(stmt_s5, 16, now)
  bind_str(stmt_s5, 17, now)
  bind_str(stmt_s5, 18, now)
  bind_str(stmt_s5, 19, "POD-20261228-019")
  bind_str(stmt_s5, 20, pod5_hash)
  bind_str(stmt_s5, 21, "孙前台")
  bind_str(stmt_s5, 22, "frontdesk")
  bind_bool(stmt_s5, 23, true)
  bind_str(stmt_s5, 24, "收货人出差，电话授权前台代收")
  bind_str(stmt_s5, 25, "")
  bind_str(stmt_s5, 26, "[]")
  bind_str(stmt_s5, 27, "已核清归档")
  bind_str(stmt_s5, 28, now)
  bind_str(stmt_s5, 29, now)
  step_and_finalize(stmt_s5)

  let stmt_c5 = prepare_stmt(
    self.conn,
    "INSERT INTO consignments(id,stop_id,route_id,consignment_no,order_no,source_system,split_seq,parent_consignment_id,amount_cents,currency,status,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_c5, 1, "cgn_seed_5")
  bind_str(stmt_c5, 2, s5)
  bind_str(stmt_c5, 3, r3)
  bind_str(stmt_c5, 4, "CGN-20261228-05")
  bind_str(stmt_c5, 5, "ORD-2026-0988")
  bind_str(stmt_c5, 6, "order-erp")
  bind_int(stmt_c5, 7, 1)
  bind_str(stmt_c5, 8, "")
  bind_i64(stmt_c5, 9, 120000L)
  bind_str(stmt_c5, 10, "CNY")
  bind_str(stmt_c5, 11, "cleared")
  bind_str(stmt_c5, 12, "")
  bind_str(stmt_c5, 13, now)
  step_and_finalize(stmt_c5)
  self.insert_line_record(pod5_lines[0])
  self.insert_attempt_record(
    s5,
    r3,
    1,
    "pod_submit",
    1,
    "王强（主驾）",
    "孙前台",
    "frontdesk",
    true,
    "收货人出差，电话授权前台代收",
    1,
    "seed_evt_pod_5",
    pod5_hash,
    "前台授权代收 7 台，1 台退回已返仓销账",
    "{\"signedQty\":7,\"rejectedQty\":1}",
    now,
  )

  let stmt_rh = prepare_stmt(
    self.conn,
    "INSERT INTO return_handoffs(id,handoff_no,route_id,route_no,stop_id,stop_no,customer_name,line_id,order_no,sku,item_name,qty,condition,reason,scan_code,received_by,received_by_name,exported_to_returns,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_rh, 1, "rh_seed_1")
  bind_str(stmt_rh, 2, "RH-20261228-001")
  bind_str(stmt_rh, 3, r3)
  bind_str(stmt_rh, 4, "RT-20261228-09")
  bind_str(stmt_rh, 5, s5)
  bind_str(stmt_rh, 6, "STP-20261228-05")
  bind_str(stmt_rh, 7, "恒通医药华东站")
  bind_str(stmt_rh, 8, "ln_seed_5")
  bind_str(stmt_rh, 9, "ORD-2026-0988")
  bind_str(stmt_rh, 10, "SKU-1002")
  bind_str(stmt_rh, 11, "冷链温度记录仪 Mini")
  bind_int(stmt_rh, 12, 1)
  bind_str(stmt_rh, 13, "damaged")
  bind_str(stmt_rh, 14, "外包装压痕客户拒收")
  bind_str(stmt_rh, 15, "SCAN-SKU1002-01")
  bind_int(stmt_rh, 16, 1)
  bind_str(stmt_rh, 17, "仓管复核员")
  bind_bool(stmt_rh, 18, false)
  bind_str(stmt_rh, 19, now)
  step_and_finalize(stmt_rh)

  self.add_audit_log(
    "route",
    r1,
    "seed_init",
    0,
    "系统初始化",
    "",
    "in_transit",
    "初始化批次集成验收演示线路与订单 ORD-2026-1000（¥1,000）",
  )
}

///|
fn Store::insert_line_record(
  self : Store,
  l : DeliveryLine,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO delivery_lines(id,consignment_id,stop_id,route_id,order_no,sku,item_name,unit,unit_price_cents,dispatched_qty,loaded_qty,signed_qty,rejected_qty,returned_qty,shortage_qty,damaged_qty,redelivery_qty,redelivery_dispatched,settled_loss_qty,loss_resolution,loss_resolution_note,exception_reason,parent_line_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, l.id)
  bind_str(stmt, 2, l.consignment_id)
  bind_str(stmt, 3, l.stop_id)
  bind_str(stmt, 4, l.route_id)
  bind_str(stmt, 5, l.order_no)
  bind_str(stmt, 6, l.sku)
  bind_str(stmt, 7, l.item_name)
  bind_str(stmt, 8, l.unit)
  bind_i64(stmt, 9, l.unit_price_cents)
  bind_int(stmt, 10, l.dispatched_qty)
  bind_int(stmt, 11, l.loaded_qty)
  bind_int(stmt, 12, l.signed_qty)
  bind_int(stmt, 13, l.rejected_qty)
  bind_int(stmt, 14, l.returned_qty)
  bind_int(stmt, 15, l.shortage_qty)
  bind_int(stmt, 16, l.damaged_qty)
  bind_int(stmt, 17, l.redelivery_qty)
  bind_bool(stmt, 18, l.redelivery_dispatched)
  bind_int(stmt, 19, l.settled_loss_qty)
  bind_str(stmt, 20, l.loss_resolution)
  bind_str(stmt, 21, l.loss_resolution_note)
  bind_str(stmt, 22, l.exception_reason)
  bind_str(stmt, 23, l.parent_line_id)
  bind_str(stmt, 24, l.created_at)
  bind_str(stmt, 25, l.updated_at)
  step_and_finalize(stmt)
}

///|
fn Store::insert_attempt_record(
  self : Store,
  stop_id : String,
  route_id : String,
  attempt_no : Int32,
  attempt_type : String,
  actor_user_id : Int32,
  actor_name : String,
  signer_name : String,
  signer_relation : String,
  is_proxy_sign : Bool,
  proxy_reason : String,
  dispatch_version : Int32,
  device_event_id : String,
  pod_hash : String,
  reason : String,
  payload_json : String,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO attempts(id,stop_id,route_id,attempt_no,attempt_type,actor_user_id,actor_name,signer_name,signer_relation,is_proxy_sign,proxy_reason,dispatch_version,device_event_id,pod_hash,reason,payload_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, next_id("attm"))
  bind_str(stmt, 2, stop_id)
  bind_str(stmt, 3, route_id)
  bind_int(stmt, 4, attempt_no)
  bind_str(stmt, 5, attempt_type)
  bind_int(stmt, 6, actor_user_id)
  bind_str(stmt, 7, actor_name)
  bind_str(stmt, 8, signer_name)
  bind_str(stmt, 9, signer_relation)
  bind_bool(stmt, 10, is_proxy_sign)
  bind_str(stmt, 11, proxy_reason)
  bind_int(stmt, 12, dispatch_version)
  bind_str(stmt, 13, device_event_id)
  bind_str(stmt, 14, pod_hash)
  bind_str(stmt, 15, reason)
  bind_str(stmt, 16, payload_json)
  bind_str(stmt, 17, created_at)
  step_and_finalize(stmt)
}

///|
pub fn Store::add_audit_log(
  self : Store,
  entity_type : String,
  entity_id : String,
  action : String,
  actor_id : Int32,
  actor_name : String,
  before_state : String,
  after_state : String,
  reason : String,
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_logs(id,entity_type,entity_id,action,actor_id,actor_name,before_state,after_state,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
  ) catch {
    _ => return
  }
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
  step_and_finalize(stmt) catch { _ => () }
}

///|
pub fn Store::list_audit_logs(
  self : Store,
  entity_type~ : String = "",
  entity_id~ : String = "",
  limit~ : Int32 = 80,
) -> Array[AuditLog] {
  let sql = if entity_type != "" && entity_id != "" {
    "SELECT id,entity_type,entity_id,action,actor_id,actor_name,before_state,after_state,reason,created_at FROM audit_logs WHERE entity_type=? AND entity_id=? ORDER BY created_at DESC LIMIT ?"
  } else if entity_type != "" {
    "SELECT id,entity_type,entity_id,action,actor_id,actor_name,before_state,after_state,reason,created_at FROM audit_logs WHERE entity_type=? ORDER BY created_at DESC LIMIT ?"
  } else {
    "SELECT id,entity_type,entity_id,action,actor_id,actor_name,before_state,after_state,reason,created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return [] }
  if entity_type != "" && entity_id != "" {
    bind_str(stmt, 1, entity_type)
    bind_str(stmt, 2, entity_id)
    bind_int(stmt, 3, limit)
  } else if entity_type != "" {
    bind_str(stmt, 1, entity_type)
    bind_int(stmt, 2, limit)
  } else {
    bind_int(stmt, 1, limit)
  }
  let out : Array[AuditLog] = []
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
pub fn Store::get_user_roles(self : Store, userid : Int32) -> Array[String] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT role FROM role_bindings WHERE user_id=?",
  ) catch {
    _ => return []
  }
  bind_int(stmt, 1, userid)
  let out : Array[String] = []
  while (stmt.step() catch { _ => false }) {
    out.push(col_str(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = self.get_setting("known_admins")
  let ids = @plugin_kit.parse_admin_ids(existing)
  if ids.contains(userid) {
    return
  }
  ids.push(userid)
  let joined = ids.map(fn(x) { x.to_string() }).join(",")
  self.set_setting("known_admins", joined)
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  @plugin_kit.parse_admin_ids(self.get_setting("known_admins"))
}

///|
pub fn Store::get_setting(self : Store, key : String) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_settings WHERE key=?") catch {
    _ => return ""
  }
  bind_str(stmt, 1, key)
  let mut val = ""
  if (stmt.step() catch { _ => false }) {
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
    "INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let id_str = self.get_setting("bot_id")
  let id = @string.parse_int(id_str) catch { _ => 0 }
  let name = self.get_setting("bot_name")
  let token = self.get_setting("bot_token")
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
fn parse_photo_ids(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for item in arr {
      if item is String(s) && s != "" {
        out.push(s)
      }
    }
  }
  out
}

///|
fn encode_photo_ids(ids : Array[String]) -> String {
  Json::array(ids.map(fn(s) { Json::string(s) })).stringify()
}

///|
fn Store::list_lines_for_consignment(
  self : Store,
  consignment_id : String,
) -> Array[DeliveryLine] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,consignment_id,stop_id,route_id,order_no,sku,item_name,unit,unit_price_cents,dispatched_qty,loaded_qty,signed_qty,rejected_qty,returned_qty,shortage_qty,damaged_qty,redelivery_qty,redelivery_dispatched,settled_loss_qty,loss_resolution,loss_resolution_note,exception_reason,parent_line_id,created_at,updated_at FROM delivery_lines WHERE consignment_id=? ORDER BY created_at ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, consignment_id)
  let out : Array[DeliveryLine] = []
  while (stmt.step() catch { _ => false }) {
    out.push(row_to_line(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_lines_for_stop(
  self : Store,
  stop_id : String,
) -> Array[DeliveryLine] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,consignment_id,stop_id,route_id,order_no,sku,item_name,unit,unit_price_cents,dispatched_qty,loaded_qty,signed_qty,rejected_qty,returned_qty,shortage_qty,damaged_qty,redelivery_qty,redelivery_dispatched,settled_loss_qty,loss_resolution,loss_resolution_note,exception_reason,parent_line_id,created_at,updated_at FROM delivery_lines WHERE stop_id=? ORDER BY created_at ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, stop_id)
  let out : Array[DeliveryLine] = []
  while (stmt.step() catch { _ => false }) {
    out.push(row_to_line(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn row_to_line(stmt : @sqlite3.Statement) -> DeliveryLine {
  {
    id: col_str(stmt, 0),
    consignment_id: col_str(stmt, 1),
    stop_id: col_str(stmt, 2),
    route_id: col_str(stmt, 3),
    order_no: col_str(stmt, 4),
    sku: col_str(stmt, 5),
    item_name: col_str(stmt, 6),
    unit: col_str(stmt, 7),
    unit_price_cents: col_i64(stmt, 8),
    dispatched_qty: col_int(stmt, 9),
    loaded_qty: col_int(stmt, 10),
    signed_qty: col_int(stmt, 11),
    rejected_qty: col_int(stmt, 12),
    returned_qty: col_int(stmt, 13),
    shortage_qty: col_int(stmt, 14),
    damaged_qty: col_int(stmt, 15),
    redelivery_qty: col_int(stmt, 16),
    redelivery_dispatched: col_bool(stmt, 17),
    settled_loss_qty: col_int(stmt, 18),
    loss_resolution: col_str(stmt, 19),
    loss_resolution_note: col_str(stmt, 20),
    exception_reason: col_str(stmt, 21),
    parent_line_id: col_str(stmt, 22),
    created_at: col_str(stmt, 23),
    updated_at: col_str(stmt, 24),
  }
}

///|
pub fn Store::get_line(self : Store, line_id : String) -> DeliveryLine? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,consignment_id,stop_id,route_id,order_no,sku,item_name,unit,unit_price_cents,dispatched_qty,loaded_qty,signed_qty,rejected_qty,returned_qty,shortage_qty,damaged_qty,redelivery_qty,redelivery_dispatched,settled_loss_qty,loss_resolution,loss_resolution_note,exception_reason,parent_line_id,created_at,updated_at FROM delivery_lines WHERE id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, line_id)
  let mut res : DeliveryLine? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(row_to_line(stmt))
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
fn Store::list_consignments_for_stop(
  self : Store,
  stop_id : String,
) -> Array[Consignment] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,stop_id,route_id,consignment_no,order_no,source_system,split_seq,parent_consignment_id,amount_cents,currency,status,notes,created_at FROM consignments WHERE stop_id=? ORDER BY created_at ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, stop_id)
  let raw : Array[Consignment] = []
  while (stmt.step() catch { _ => false }) {
    raw.push({
      id: col_str(stmt, 0),
      stop_id: col_str(stmt, 1),
      route_id: col_str(stmt, 2),
      consignment_no: col_str(stmt, 3),
      order_no: col_str(stmt, 4),
      source_system: col_str(stmt, 5),
      split_seq: col_int(stmt, 6),
      parent_consignment_id: col_str(stmt, 7),
      amount_cents: col_i64(stmt, 8),
      currency: col_str(stmt, 9),
      status: col_str(stmt, 10),
      notes: col_str(stmt, 11),
      created_at: col_str(stmt, 12),
      lines: [],
    })
  }
  stmt.finalize() catch { _ => () }
  raw.map(fn(c) { { ..c, lines: self.list_lines_for_consignment(c.id) } })
}

///|
fn Store::list_attempts_for_stop(
  self : Store,
  stop_id : String,
) -> Array[DeliveryAttempt] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,stop_id,route_id,attempt_no,attempt_type,actor_user_id,actor_name,signer_name,signer_relation,is_proxy_sign,proxy_reason,dispatch_version,device_event_id,pod_hash,reason,payload_json,created_at FROM attempts WHERE stop_id=? ORDER BY created_at ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, stop_id)
  let out : Array[DeliveryAttempt] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      stop_id: col_str(stmt, 1),
      route_id: col_str(stmt, 2),
      attempt_no: col_int(stmt, 3),
      attempt_type: col_str(stmt, 4),
      actor_user_id: col_int(stmt, 5),
      actor_name: col_str(stmt, 6),
      signer_name: col_str(stmt, 7),
      signer_relation: col_str(stmt, 8),
      is_proxy_sign: col_bool(stmt, 9),
      proxy_reason: col_str(stmt, 10),
      dispatch_version: col_int(stmt, 11),
      device_event_id: col_str(stmt, 12),
      pod_hash: col_str(stmt, 13),
      reason: col_str(stmt, 14),
      payload_json: col_str(stmt, 15),
      created_at: col_str(stmt, 16),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_stop(self : Store, stop_id : String) -> DeliveryStop? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id,s.route_id,r.route_no,r.route_date,s.stop_no,s.seq_no,s.customer_name,s.contact_name,s.contact_phone,s.address,s.zone,s.time_window_start,s.time_window_end,s.driver_user_id,s.driver_name,s.dispatch_version,s.status,s.loaded_at,s.arrived_at,s.completed_at,s.pod_no,s.pod_hash,s.signer_name,s.signer_relation,s.is_proxy_sign,s.proxy_reason,s.signature_data,s.photo_ids_json,s.notes,s.created_at,s.updated_at FROM stops s JOIN routes r ON r.id=s.route_id WHERE s.id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, stop_id)
  let mut row : DeliveryStop? = None
  if (stmt.step() catch { _ => false }) {
    let sid = col_str(stmt, 0)
    let sno = col_str(stmt, 4)
    let st = col_str(stmt, 16)
    row = Some({
      id: sid,
      route_id: col_str(stmt, 1),
      route_no: col_str(stmt, 2),
      route_date: col_str(stmt, 3),
      stop_no: sno,
      seq_no: col_int(stmt, 5),
      customer_name: col_str(stmt, 6),
      contact_name: col_str(stmt, 7),
      contact_phone: col_str(stmt, 8),
      address: col_str(stmt, 9),
      zone: col_str(stmt, 10),
      time_window_start: col_str(stmt, 11),
      time_window_end: col_str(stmt, 12),
      driver_user_id: col_int(stmt, 13),
      driver_name: col_str(stmt, 14),
      dispatch_version: col_int(stmt, 15),
      status: st,
      loaded_at: col_str(stmt, 17),
      arrived_at: col_str(stmt, 18),
      completed_at: col_str(stmt, 19),
      pod_no: col_str(stmt, 20),
      pod_hash: col_str(stmt, 21),
      signer_name: col_str(stmt, 22),
      signer_relation: col_str(stmt, 23),
      is_proxy_sign: col_bool(stmt, 24),
      proxy_reason: col_str(stmt, 25),
      signature_data: col_str(stmt, 26),
      photo_ids: parse_photo_ids(col_str(stmt, 27)),
      notes: col_str(stmt, 28),
      created_at: col_str(stmt, 29),
      updated_at: col_str(stmt, 30),
      consignments: [],
      attempts: [],
      conservation: {
        dispatched_qty: 0,
        signed_qty: 0,
        returned_qty: 0,
        pending_return_qty: 0,
        redelivery_qty: 0,
        in_transit_qty: 0,
        pending_loss_qty: 0,
        settled_loss_qty: 0,
        balanced: true,
        can_close: false,
        blockers: [],
      },
    })
  }
  stmt.finalize() catch { _ => () }
  match row {
    None => None
    Some(s) => {
      let cons = self.list_consignments_for_stop(s.id)
      let all_lines : Array[DeliveryLine] = []
      for c in cons {
        for l in c.lines {
          all_lines.push(l)
        }
      }
      let atts = self.list_attempts_for_stop(s.id)
      let consv = compute_stop_conservation(s.stop_no, s.status, all_lines)
      Some({ ..s, consignments: cons, attempts: atts, conservation: consv })
    }
  }
}

///|
pub fn Store::list_stops_for_route(
  self : Store,
  route_id : String,
) -> Array[DeliveryStop] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM stops WHERE route_id=? ORDER BY seq_no ASC, created_at ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, route_id)
  let ids : Array[String] = []
  while (stmt.step() catch { _ => false }) {
    ids.push(col_str(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
  let out : Array[DeliveryStop] = []
  for id in ids {
    if self.get_stop(id) is Some(s) {
      out.push(s)
    }
  }
  out
}

///|
pub fn Store::list_stops_for_driver(
  self : Store,
  driver_user_id : Int32,
  route_date~ : String = "",
) -> Array[DeliveryStop] {
  let sql = if route_date != "" {
    "SELECT s.id FROM stops s JOIN routes r ON r.id=s.route_id WHERE s.driver_user_id=? AND r.route_date=? ORDER BY s.seq_no ASC"
  } else {
    "SELECT s.id FROM stops s JOIN routes r ON r.id=s.route_id WHERE s.driver_user_id=? ORDER BY r.route_date DESC, s.seq_no ASC"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return [] }
  bind_int(stmt, 1, driver_user_id)
  if route_date != "" {
    bind_str(stmt, 2, route_date)
  }
  let ids : Array[String] = []
  while (stmt.step() catch { _ => false }) {
    ids.push(col_str(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
  let out : Array[DeliveryStop] = []
  for id in ids {
    if self.get_stop(id) is Some(s) {
      out.push(s)
    }
  }
  out
}

///|
pub fn Store::get_route(self : Store, route_id : String) -> DeliveryRoute? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,route_no,route_date,title,depot_department_id,depot_name,zone,driver_user_id,driver_name,vehicle_no,dispatch_version,status,template_name,is_template,notes,closed_at,closed_by,created_by,created_at,updated_at FROM routes WHERE id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, route_id)
  let mut r : DeliveryRoute? = None
  if (stmt.step() catch { _ => false }) {
    r = Some({
      id: col_str(stmt, 0),
      route_no: col_str(stmt, 1),
      route_date: col_str(stmt, 2),
      title: col_str(stmt, 3),
      depot_department_id: col_int(stmt, 4),
      depot_name: col_str(stmt, 5),
      zone: col_str(stmt, 6),
      driver_user_id: col_int(stmt, 7),
      driver_name: col_str(stmt, 8),
      vehicle_no: col_str(stmt, 9),
      dispatch_version: col_int(stmt, 10),
      status: col_str(stmt, 11),
      template_name: col_str(stmt, 12),
      is_template: col_bool(stmt, 13),
      notes: col_str(stmt, 14),
      closed_at: col_str(stmt, 15),
      closed_by: col_int(stmt, 16),
      created_by: col_int(stmt, 17),
      created_at: col_str(stmt, 18),
      updated_at: col_str(stmt, 19),
      stops: [],
      conservation: {
        dispatched_qty: 0,
        signed_qty: 0,
        returned_qty: 0,
        pending_return_qty: 0,
        redelivery_qty: 0,
        in_transit_qty: 0,
        pending_loss_qty: 0,
        settled_loss_qty: 0,
        balanced: true,
        can_close: false,
        blockers: [],
      },
    })
  }
  stmt.finalize() catch { _ => () }
  match r {
    None => None
    Some(route) => {
      let stops = self.list_stops_for_route(route.id)
      let consv = compute_route_conservation(stops)
      Some({ ..route, stops, conservation: consv })
    }
  }
}

///|
pub fn Store::list_routes(
  self : Store,
  route_date~ : String = "",
  status~ : String = "",
  driver_user_id~ : Int32 = 0,
) -> Array[DeliveryRoute] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,route_date,status,driver_user_id FROM routes ORDER BY route_date DESC, created_at DESC",
  ) catch {
    _ => return []
  }
  let ids : Array[String] = []
  while (stmt.step() catch { _ => false }) {
    let rid = col_str(stmt, 0)
    let rdate = col_str(stmt, 1)
    let rst = col_str(stmt, 2)
    let rdrv = col_int(stmt, 3)
    if route_date != "" && rdate != route_date {
      continue
    }
    if status != "" && status != "all" && rst != status {
      continue
    }
    if driver_user_id > 0 && rdrv != driver_user_id {
      continue
    }
    ids.push(rid)
  }
  stmt.finalize() catch { _ => () }
  let out : Array[DeliveryRoute] = []
  for id in ids {
    if self.get_route(id) is Some(r) {
      out.push(r)
    }
  }
  out
}

///|
pub fn Store::create_route(
  self : Store,
  title : String,
  route_date : String,
  depot_department_id : Int32,
  depot_name : String,
  zone : String,
  driver_user_id : Int32,
  driver_name : String,
  vehicle_no : String,
  notes : String,
  status : String,
  is_template : Bool,
  template_name : String,
  actor : AuthUser,
) -> DeliveryRoute raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let rid = next_id("rt")
  let compact_date = route_date.replace(old="-", new="")
  let suffix = (@plugin_kit.now_ms() % 10000L).to_string()
  let route_no = "RT-\{compact_date}-\{suffix}"
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO routes(id,route_no,route_date,title,depot_department_id,depot_name,zone,driver_user_id,driver_name,vehicle_no,dispatch_version,status,template_name,is_template,notes,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, rid)
  bind_str(stmt, 2, route_no)
  bind_str(stmt, 3, route_date)
  bind_str(stmt, 4, title)
  bind_int(stmt, 5, depot_department_id)
  bind_str(stmt, 6, depot_name)
  bind_str(stmt, 7, zone)
  bind_int(stmt, 8, driver_user_id)
  bind_str(stmt, 9, driver_name)
  bind_str(stmt, 10, vehicle_no)
  bind_int(stmt, 11, 1)
  bind_str(stmt, 12, status)
  bind_str(stmt, 13, template_name)
  bind_bool(stmt, 14, is_template)
  bind_str(stmt, 15, notes)
  bind_int(stmt, 16, actor.userid)
  bind_str(stmt, 17, now)
  bind_str(stmt, 18, now)
  step_and_finalize(stmt)

  self.add_audit_log(
    "route",
    rid,
    "create_route",
    actor.userid,
    actor.nickname,
    "",
    status,
    "创建线路 \{route_no}（\{title}）",
  )
  match self.get_route(rid) {
    Some(r) => r
    None => raise @plugin_kit.Internal("创建线路后读取失败")
  }
}

///|
pub fn Store::add_stop_with_consignment(
  self : Store,
  route_id : String,
  customer_name : String,
  contact_name : String,
  contact_phone : String,
  address : String,
  zone : String,
  time_window_start : String,
  time_window_end : String,
  order_no : String,
  amount_cents : Int64,
  split_seq : Int32,
  notes : String,
  lines : Array[(String, String, String, Int64, Int32)],
  actor : AuthUser,
) -> DeliveryStop raise @plugin_kit.ApiFail {
  let route = match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("线路不存在")
  }
  if route.status == "closed" {
    raise @plugin_kit.Conflict("ROUTE_CLOSED", "线路已关闭，不可追加停靠点或订单")
  }
  if lines.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_LINES", "至少需要一条配送商品明细")
  }
  let now = @plugin_kit.now_iso()
  let next_seq = route.stops.length() + 1
  let sid = next_id("stp")
  let suffix = ((@plugin_kit.now_ms() + next_seq.to_int64()) % 10000L).to_string()
  let stop_no = "STP-\{route.route_date.replace(old="-", new="")}-\{next_seq}-\{suffix}"

  let stmt_s = prepare_stmt(
    self.conn,
    "INSERT INTO stops(id,route_id,stop_no,seq_no,customer_name,contact_name,contact_phone,address,zone,time_window_start,time_window_end,driver_user_id,driver_name,dispatch_version,status,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_s, 1, sid)
  bind_str(stmt_s, 2, route_id)
  bind_str(stmt_s, 3, stop_no)
  bind_int(stmt_s, 4, next_seq)
  bind_str(stmt_s, 5, customer_name)
  bind_str(stmt_s, 6, contact_name)
  bind_str(stmt_s, 7, contact_phone)
  bind_str(stmt_s, 8, address)
  bind_str(stmt_s, 9, if zone == "" { route.zone } else { zone })
  bind_str(stmt_s, 10, if time_window_start == "" { "09:00" } else { time_window_start })
  bind_str(stmt_s, 11, if time_window_end == "" { "18:00" } else { time_window_end })
  bind_int(stmt_s, 12, route.driver_user_id)
  bind_str(stmt_s, 13, route.driver_name)
  bind_int(stmt_s, 14, route.dispatch_version)
  bind_str(stmt_s, 15, "pending")
  bind_str(stmt_s, 16, notes)
  bind_str(stmt_s, 17, now)
  bind_str(stmt_s, 18, now)
  step_and_finalize(stmt_s)

  let cid = next_id("cgn")
  let cno = "CGN-\{suffix}-\{next_seq}"
  let stmt_c = prepare_stmt(
    self.conn,
    "INSERT INTO consignments(id,stop_id,route_id,consignment_no,order_no,source_system,split_seq,parent_consignment_id,amount_cents,currency,status,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_c, 1, cid)
  bind_str(stmt_c, 2, sid)
  bind_str(stmt_c, 3, route_id)
  bind_str(stmt_c, 4, cno)
  bind_str(stmt_c, 5, order_no)
  bind_str(stmt_c, 6, "manual")
  bind_int(stmt_c, 7, if split_seq <= 0 { 1 } else { split_seq })
  bind_str(stmt_c, 8, "")
  bind_i64(stmt_c, 9, amount_cents)
  bind_str(stmt_c, 10, "CNY")
  bind_str(stmt_c, 11, "active")
  bind_str(stmt_c, 12, notes)
  bind_str(stmt_c, 13, now)
  step_and_finalize(stmt_c)

  for item in lines {
    let (sku, item_name, unit, price, qty) = item
    if qty <= 0 {
      raise @plugin_kit.BadRequest("INVALID_QTY", "商品 \{sku} 的发运量必须大于 0")
    }
    self.insert_line_record({
      id: next_id("ln"),
      consignment_id: cid,
      stop_id: sid,
      route_id,
      order_no,
      sku,
      item_name,
      unit: if unit == "" { "件" } else { unit },
      unit_price_cents: price,
      dispatched_qty: qty,
      loaded_qty: 0,
      signed_qty: 0,
      rejected_qty: 0,
      returned_qty: 0,
      shortage_qty: 0,
      damaged_qty: 0,
      redelivery_qty: 0,
      redelivery_dispatched: false,
      settled_loss_qty: 0,
      loss_resolution: "none",
      loss_resolution_note: "",
      exception_reason: "",
      parent_line_id: "",
      created_at: now,
      updated_at: now,
    })
  }

  self.add_audit_log(
    "stop",
    sid,
    "add_stop",
    actor.userid,
    actor.nickname,
    "",
    "pending",
    "向线路 \{route.route_no} 追加停靠点 \{stop_no}（订单 \{order_no}）",
  )

  match self.get_stop(sid) {
    Some(s) => s
    None => raise @plugin_kit.Internal("创建站点后读取失败")
  }
}

///|
pub fn Store::save_upload(
  self : Store,
  id : String,
  stop_id : String,
  route_id : String,
  file_kind : String,
  filename : String,
  ext : String,
  mime : String,
  size : Int32,
  sha256 : String,
  storage_name : String,
  uploaded_by : Int32,
) -> PodFile raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO pod_files(id,stop_id,route_id,file_kind,filename,ext,mime,size,sha256,storage_name,uploaded_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, stop_id)
  bind_str(stmt, 3, route_id)
  bind_str(stmt, 4, file_kind)
  bind_str(stmt, 5, filename)
  bind_str(stmt, 6, ext)
  bind_str(stmt, 7, mime)
  bind_int(stmt, 8, size)
  bind_str(stmt, 9, sha256)
  bind_str(stmt, 10, storage_name)
  bind_int(stmt, 11, uploaded_by)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)
  {
    id,
    stop_id,
    route_id,
    file_kind,
    filename,
    ext,
    mime,
    size,
    sha256,
    storage_name,
    uploaded_by,
    created_at: now,
  }
}

///|
pub fn Store::get_upload(self : Store, id : String) -> PodFile? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,stop_id,route_id,file_kind,filename,ext,mime,size,sha256,storage_name,uploaded_by,created_at FROM pod_files WHERE id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : PodFile? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      stop_id: col_str(stmt, 1),
      route_id: col_str(stmt, 2),
      file_kind: col_str(stmt, 3),
      filename: col_str(stmt, 4),
      ext: col_str(stmt, 5),
      mime: col_str(stmt, 6),
      size: col_int(stmt, 7),
      sha256: col_str(stmt, 8),
      storage_name: col_str(stmt, 9),
      uploaded_by: col_int(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_files_for_stop(
  self : Store,
  stop_id : String,
) -> Array[PodFile] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,stop_id,route_id,file_kind,filename,ext,mime,size,sha256,storage_name,uploaded_by,created_at FROM pod_files WHERE stop_id=? ORDER BY created_at ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, stop_id)
  let out : Array[PodFile] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      stop_id: col_str(stmt, 1),
      route_id: col_str(stmt, 2),
      file_kind: col_str(stmt, 3),
      filename: col_str(stmt, 4),
      ext: col_str(stmt, 5),
      mime: col_str(stmt, 6),
      size: col_int(stmt, 7),
      sha256: col_str(stmt, 8),
      storage_name: col_str(stmt, 9),
      uploaded_by: col_int(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_address_templates(self : Store) -> Array[AddressTemplate] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,name,customer_name,contact_name,contact_phone,address,zone,default_window_start,default_window_end,created_at FROM address_templates ORDER BY created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[AddressTemplate] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      customer_name: col_str(stmt, 2),
      contact_name: col_str(stmt, 3),
      contact_phone: col_str(stmt, 4),
      address: col_str(stmt, 5),
      zone: col_str(stmt, 6),
      default_window_start: col_str(stmt, 7),
      default_window_end: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::create_address_template(
  self : Store,
  name : String,
  customer_name : String,
  contact_name : String,
  contact_phone : String,
  address : String,
  zone : String,
  win_start : String,
  win_end : String,
) -> AddressTemplate raise @plugin_kit.ApiFail {
  let id = next_id("tpl")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO address_templates(id,name,customer_name,contact_name,contact_phone,address,zone,default_window_start,default_window_end,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, name)
  bind_str(stmt, 3, customer_name)
  bind_str(stmt, 4, contact_name)
  bind_str(stmt, 5, contact_phone)
  bind_str(stmt, 6, address)
  bind_str(stmt, 7, zone)
  bind_str(stmt, 8, if win_start == "" { "09:00" } else { win_start })
  bind_str(stmt, 9, if win_end == "" { "18:00" } else { win_end })
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
  {
    id,
    name,
    customer_name,
    contact_name,
    contact_phone,
    address,
    zone,
    default_window_start: if win_start == "" { "09:00" } else { win_start },
    default_window_end: if win_end == "" { "18:00" } else { win_end },
    created_at: now,
  }
}

///|
pub fn Store::pending_badge_count_for_user(
  self : Store,
  userid : Int32,
  can_view_all : Bool,
) -> Int32 {
  if can_view_all {
    let routes = self.list_routes()
    let mut cnt : Int32 = 0
    for r in routes {
      if r.status != "closed" {
        if r.conservation.pending_return_qty > 0 || r.conservation.pending_loss_qty > 0 {
          cnt = cnt + 1
        }
      }
    }
    cnt
  } else {
    let stops = self.list_stops_for_driver(userid)
    let mut cnt : Int32 = 0
    for s in stops {
      if s.status == "pending" || s.status == "loaded" || s.status == "arrived" {
        cnt = cnt + 1
      }
    }
    cnt
  }
}
