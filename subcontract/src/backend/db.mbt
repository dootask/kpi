///|
/// SQLite WAL persistence layer & realistic Chinese demo seed data for
/// Subcontract Collaboration (`subcontract`):
/// - Vendors: 苏州精铣, 无锡精密压铸, 东莞恒达表处
/// - Flagship order: SC-260418-07 (铝合金支架 1,000 件, DWG-BRKT-2.3, 4月25日,
///   分两箱 600/400, 第一箱收货 590 合格 / 8 不合格 / 2 短装, 第二箱 400 在途)
/// - Quality feedback QF-260423-01 (rework, due 2026-04-28)
/// - Drawing change requests (CR-260424-01 reconfirmed, CR-260424-02 pending_reconfirm)
/// - Restricted vendor share grants (SHA-256 hash only)
/// - 10 closed orders for 苏州精铣 (+ closed orders for other vendors) for exact
///   closed-order scorecard denominator verification.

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
fn col_dbl(stmt : @sqlite3.Statement, index : Int32) -> Double {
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
fn bind_dbl(stmt : @sqlite3.Statement, index : Int32, val : Double) -> Unit {
  stmt.bind(index~, @sqlite3.Real(val)) catch { _ => () }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(if val { 1L } else { 0L })) catch { _ => () }
}

///|
fn safe_step(stmt : @sqlite3.Statement) -> Bool {
  stmt.step() catch { _ => false }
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
let id_counter : Ref[Int64] = { val: 200L }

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
      #|CREATE TABLE IF NOT EXISTS vendors (
      #|  id TEXT PRIMARY KEY,
      #|  vendor_code TEXT NOT NULL UNIQUE,
      #|  name TEXT NOT NULL,
      #|  factory_code TEXT NOT NULL DEFAULT '',
      #|  factory_name TEXT NOT NULL DEFAULT '',
      #|  contact_name TEXT NOT NULL DEFAULT '',
      #|  contact_phone TEXT NOT NULL DEFAULT '',
      #|  contact_email TEXT NOT NULL DEFAULT '',
      #|  linked_user_ids TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'qualified',
      #|  capabilities TEXT NOT NULL DEFAULT '',
      #|  rating_grade TEXT NOT NULL DEFAULT 'A',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS sub_orders (
      #|  id TEXT PRIMARY KEY,
      #|  order_no TEXT NOT NULL UNIQUE,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  vendor_id TEXT NOT NULL REFERENCES vendors(id),
      #|  factory_id TEXT NOT NULL DEFAULT 'FAC-SZ-01',
      #|  factory_name TEXT NOT NULL DEFAULT '',
      #|  title TEXT NOT NULL,
      #|  process_type TEXT NOT NULL DEFAULT '',
      #|  drawing_code TEXT NOT NULL DEFAULT '',
      #|  drawing_version TEXT NOT NULL DEFAULT 'V1.0',
      #|  watermark_enabled INTEGER NOT NULL DEFAULT 1,
      #|  quality_threshold TEXT NOT NULL DEFAULT '',
      #|  packaging_spec TEXT NOT NULL DEFAULT '',
      #|  promised_date TEXT NOT NULL DEFAULT '',
      #|  due_date TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  hold_reason TEXT NOT NULL DEFAULT '',
      #|  cancel_reason TEXT NOT NULL DEFAULT '',
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  frozen_version_no INTEGER NOT NULL DEFAULT 0,
      #|  frozen_snapshot_json TEXT NOT NULL DEFAULT '',
      #|  pending_reconfirm INTEGER NOT NULL DEFAULT 0,
      #|  vendor_confirmed_qty INTEGER NOT NULL DEFAULT 0,
      #|  vendor_promised_date TEXT NOT NULL DEFAULT '',
      #|  vendor_price_note TEXT NOT NULL DEFAULT '',
      #|  vendor_process_commitment TEXT NOT NULL DEFAULT '',
      #|  vendor_confirmed_at TEXT NOT NULL DEFAULT '',
      #|  first_response_hours REAL NOT NULL DEFAULT 0,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  closed_at TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_sub_orders_vendor_status
      #|  ON sub_orders(vendor_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS sub_order_lines (
      #|  id TEXT PRIMARY KEY,
      #|  sub_order_id TEXT NOT NULL REFERENCES sub_orders(id) ON DELETE CASCADE,
      #|  line_no INTEGER NOT NULL DEFAULT 10,
      #|  part_code TEXT NOT NULL,
      #|  part_name TEXT NOT NULL,
      #|  spec TEXT NOT NULL DEFAULT '',
      #|  uom_code TEXT NOT NULL DEFAULT 'PCS',
      #|  qty_precision INTEGER NOT NULL DEFAULT 0,
      #|  ordered_qty INTEGER NOT NULL,
      #|  shipped_qty INTEGER NOT NULL DEFAULT 0,
      #|  remaining_qty INTEGER NOT NULL,
      #|  received_ok INTEGER NOT NULL DEFAULT 0,
      #|  received_ng INTEGER NOT NULL DEFAULT 0,
      #|  short_qty INTEGER NOT NULL DEFAULT 0,
      #|  pending_qty INTEGER NOT NULL DEFAULT 0,
      #|  drawing_version TEXT NOT NULL DEFAULT 'V1.0',
      #|  requires_reconfirm INTEGER NOT NULL DEFAULT 0,
      #|  notes TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_sub_order_lines_order
      #|  ON sub_order_lines(sub_order_id);
      #|
      #|CREATE TABLE IF NOT EXISTS vendor_revisions (
      #|  id TEXT PRIMARY KEY,
      #|  sub_order_id TEXT NOT NULL REFERENCES sub_orders(id) ON DELETE CASCADE,
      #|  vendor_id TEXT NOT NULL REFERENCES vendors(id),
      #|  revision_no INTEGER NOT NULL DEFAULT 1,
      #|  offered_qty INTEGER NOT NULL DEFAULT 0,
      #|  promised_date TEXT NOT NULL DEFAULT '',
      #|  price_note TEXT NOT NULL DEFAULT '',
      #|  process_commitment TEXT NOT NULL DEFAULT '',
      #|  drawing_version TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'accepted',
      #|  submitted_by TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS shipments (
      #|  id TEXT PRIMARY KEY,
      #|  shipment_no TEXT NOT NULL UNIQUE,
      #|  sub_order_id TEXT NOT NULL REFERENCES sub_orders(id) ON DELETE CASCADE,
      #|  vendor_id TEXT NOT NULL REFERENCES vendors(id),
      #|  box_no TEXT NOT NULL,
      #|  lot_no TEXT NOT NULL DEFAULT '',
      #|  prod_date TEXT NOT NULL DEFAULT '',
      #|  tracking_no TEXT NOT NULL DEFAULT '',
      #|  carrier TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  total_qty INTEGER NOT NULL DEFAULT 0,
      #|  dispatched_at TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(sub_order_id, box_no)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_shipments_order_lot
      #|  ON shipments(sub_order_id, lot_no);
      #|
      #|CREATE TABLE IF NOT EXISTS shipment_lines (
      #|  id TEXT PRIMARY KEY,
      #|  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
      #|  sub_order_line_id TEXT NOT NULL REFERENCES sub_order_lines(id) ON DELETE CASCADE,
      #|  box_no TEXT NOT NULL,
      #|  lot_no TEXT NOT NULL DEFAULT '',
      #|  shipped_qty INTEGER NOT NULL,
      #|  received_ok INTEGER NOT NULL DEFAULT 0,
      #|  received_ng INTEGER NOT NULL DEFAULT 0,
      #|  short_qty INTEGER NOT NULL DEFAULT 0,
      #|  pending_qty INTEGER NOT NULL DEFAULT 0,
      #|  over_qty INTEGER NOT NULL DEFAULT 0,
      #|  prod_date TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_shipment_lines_shipment
      #|  ON shipment_lines(shipment_id);
      #|
      #|CREATE TABLE IF NOT EXISTS receipts (
      #|  id TEXT PRIMARY KEY,
      #|  receipt_no TEXT NOT NULL UNIQUE,
      #|  sub_order_id TEXT NOT NULL REFERENCES sub_orders(id) ON DELETE CASCADE,
      #|  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
      #|  shipment_line_id TEXT NOT NULL REFERENCES shipment_lines(id) ON DELETE CASCADE,
      #|  sub_order_line_id TEXT NOT NULL REFERENCES sub_order_lines(id) ON DELETE CASCADE,
      #|  box_no TEXT NOT NULL,
      #|  lot_no TEXT NOT NULL DEFAULT '',
      #|  shipped_qty INTEGER NOT NULL,
      #|  received_ok INTEGER NOT NULL DEFAULT 0,
      #|  received_ng INTEGER NOT NULL DEFAULT 0,
      #|  short_qty INTEGER NOT NULL DEFAULT 0,
      #|  over_qty INTEGER NOT NULL DEFAULT 0,
      #|  has_exception INTEGER NOT NULL DEFAULT 0,
      #|  exception_type TEXT NOT NULL DEFAULT '',
      #|  exception_note TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'confirmed',
      #|  received_by INTEGER NOT NULL DEFAULT 0,
      #|  received_by_name TEXT NOT NULL DEFAULT '',
      #|  received_at TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(sub_order_id, box_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS quality_feedback (
      #|  id TEXT PRIMARY KEY,
      #|  feedback_no TEXT NOT NULL UNIQUE,
      #|  sub_order_id TEXT NOT NULL REFERENCES sub_orders(id) ON DELETE CASCADE,
      #|  vendor_id TEXT NOT NULL REFERENCES vendors(id),
      #|  receipt_id TEXT NOT NULL DEFAULT '',
      #|  box_no TEXT NOT NULL DEFAULT '',
      #|  lot_no TEXT NOT NULL DEFAULT '',
      #|  defect_qty INTEGER NOT NULL DEFAULT 0,
      #|  defect_desc TEXT NOT NULL,
      #|  severity TEXT NOT NULL DEFAULT 'major',
      #|  disposition TEXT NOT NULL DEFAULT 'rework',
      #|  rectification_due_date TEXT NOT NULL DEFAULT '',
      #|  vendor_response TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'open',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS change_requests (
      #|  id TEXT PRIMARY KEY,
      #|  cr_no TEXT NOT NULL UNIQUE,
      #|  sub_order_id TEXT NOT NULL REFERENCES sub_orders(id) ON DELETE CASCADE,
      #|  vendor_id TEXT NOT NULL REFERENCES vendors(id),
      #|  change_type TEXT NOT NULL DEFAULT 'drawing_revision',
      #|  old_drawing_version TEXT NOT NULL DEFAULT '',
      #|  new_drawing_version TEXT NOT NULL DEFAULT '',
      #|  affected_line_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  summary TEXT NOT NULL,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'pending_reconfirm',
      #|  requested_by INTEGER NOT NULL DEFAULT 0,
      #|  requested_by_name TEXT NOT NULL DEFAULT '',
      #|  reconfirmed_by TEXT NOT NULL DEFAULT '',
      #|  reconfirmed_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS vendor_grants (
      #|  id TEXT PRIMARY KEY,
      #|  sub_order_id TEXT NOT NULL REFERENCES sub_orders(id) ON DELETE CASCADE,
      #|  vendor_id TEXT NOT NULL REFERENCES vendors(id),
      #|  token_hash TEXT NOT NULL UNIQUE,
      #|  token_prefix TEXT NOT NULL DEFAULT '',
      #|  scope_level TEXT NOT NULL DEFAULT 'order_collaborate',
      #|  watermark_text TEXT NOT NULL DEFAULT '',
      #|  expires_at TEXT NOT NULL,
      #|  revoked_at TEXT NOT NULL DEFAULT '',
      #|  last_accessed_at TEXT NOT NULL DEFAULT '',
      #|  access_count INTEGER NOT NULL DEFAULT 0,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS scorecards (
      #|  id TEXT PRIMARY KEY,
      #|  vendor_id TEXT NOT NULL REFERENCES vendors(id),
      #|  period_label TEXT NOT NULL DEFAULT 'all_closed',
      #|  closed_orders_count INTEGER NOT NULL DEFAULT 0,
      #|  on_time_orders_count INTEGER NOT NULL DEFAULT 0,
      #|  on_time_rate_bps INTEGER NOT NULL DEFAULT 0,
      #|  total_ordered_qty INTEGER NOT NULL DEFAULT 0,
      #|  total_received_ok INTEGER NOT NULL DEFAULT 0,
      #|  total_received_ng INTEGER NOT NULL DEFAULT 0,
      #|  total_short_qty INTEGER NOT NULL DEFAULT 0,
      #|  pass_rate_bps INTEGER NOT NULL DEFAULT 0,
      #|  shortage_rate_bps INTEGER NOT NULL DEFAULT 0,
      #|  avg_response_hours_x10 INTEGER NOT NULL DEFAULT 0,
      #|  composite_score_x10 INTEGER NOT NULL DEFAULT 0,
      #|  computed_at TEXT NOT NULL,
      #|  UNIQUE(vendor_id, period_label)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS attachments (
      #|  id TEXT PRIMARY KEY,
      #|  entity_type TEXT NOT NULL DEFAULT 'sub_order_drawing',
      #|  entity_id TEXT NOT NULL,
      #|  sub_order_id TEXT NOT NULL DEFAULT '',
      #|  vendor_id TEXT NOT NULL DEFAULT '',
      #|  drawing_version TEXT NOT NULL DEFAULT '',
      #|  filename TEXT NOT NULL,
      #|  stored_path TEXT NOT NULL DEFAULT '',
      #|  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      #|  size_bytes INTEGER NOT NULL DEFAULT 0,
      #|  sha256_hex TEXT NOT NULL DEFAULT '',
      #|  watermark_required INTEGER NOT NULL DEFAULT 1,
      #|  watermark_text TEXT NOT NULL DEFAULT '',
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS idempotency_keys (
      #|  idempotency_key TEXT PRIMARY KEY,
      #|  method TEXT NOT NULL,
      #|  path TEXT NOT NULL,
      #|  actor_user_id INTEGER NOT NULL DEFAULT 0,
      #|  payload_hash TEXT NOT NULL,
      #|  status_code INTEGER NOT NULL,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_events (
      #|  id TEXT PRIMARY KEY,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  sub_order_id TEXT NOT NULL DEFAULT '',
      #|  action TEXT NOT NULL,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  actor_role TEXT NOT NULL DEFAULT '',
      #|  payload_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_audit_events_order
      #|  ON audit_events(sub_order_id, created_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS outbox_events (
      #|  id TEXT PRIMARY KEY,
      #|  topic TEXT NOT NULL,
      #|  aggregate_id TEXT NOT NULL,
      #|  payload_json TEXT NOT NULL DEFAULT '{}',
      #|  status TEXT NOT NULL DEFAULT 'pending',
      #|  attempts INTEGER NOT NULL DEFAULT 0,
      #|  last_error TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
    ),
  )
}

///|
fn Store::count_table(
  self : Store,
  table : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM \{table}")
  let mut cnt = 0L
  try {
    if stmt.step() {
      cnt = col_i64(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("count failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  cnt
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("vendors") > 0L {
    return
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    self.seed_vendors()
    self.seed_flagship_orders()
    self.seed_closed_scorecard_orders()
    self.seed_grants_and_events()
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
}

///|
fn Store::seed_vendors(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    (
      #|INSERT INTO vendors (
      #|  id, vendor_code, name, factory_code, factory_name,
      #|  contact_name, contact_phone, contact_email, linked_user_ids,
      #|  status, capabilities, rating_grade, notes, created_at, updated_at
      #|) VALUES
      #|('vnd_szjx', 'VND-SZ-01', '苏州精铣', 'FAC-SZJX-01', '苏州高新五轴加工一厂',
      #| '陈志强', '138-6210-4418', 'chen.zq@szjingxi.example.com', '9001',
      #| 'qualified', 'CNC五轴精铣, 铝合金结构件, 本色阳极氧化', 'A',
      #| '主力精密机加外协厂，支持三坐标全检与批次追溯编码。',
      #| '2026-01-05T02:00:00Z', '2026-04-20T08:00:00Z'),
      #|('vnd_wxhr', 'VND-WX-02', '无锡精密压铸', 'FAC-WXHR-01', '无锡新区高压压铸二厂',
      #| '周丽萍', '139-1533-8820', 'zhou.lp@wxcast.example.com', '9002',
      #| 'qualified', 'ADC12高压压铸, 抛丸去毛刺, X光探伤', 'B',
      #| '承接电机端盖与散热壳体压铸毛坯，需重点核验缩孔与毛刺。',
      #| '2026-01-08T03:00:00Z', '2026-04-21T09:00:00Z'),
      #|('vnd_dghd', 'VND-DG-03', '东莞恒达表处', 'FAC-DGHD-01', '东莞松山湖硬质阳极车间',
      #| '林耀东', '137-2814-6609', 'lin.yd@dghengda.example.com', '9003',
      #| 'qualified', '硬质阳极氧化, 喷砂哑黑, 膜厚盐雾检测', 'A',
      #| '专精外观件与耐蚀膜层外协，支持色差仪 ΔE ≤ 0.8 出货检验。',
      #| '2026-01-12T04:00:00Z', '2026-04-22T06:30:00Z');
    ),
  )
}

///|
fn Store::seed_flagship_orders(self : Store) -> Unit raise @plugin_kit.ApiFail {
  // 1. Flagship order SC-260418-07: 苏州精铣, 铝合金支架 1,000 件, DWG-BRKT-2.3, 承诺 2026-04-25,
  //    分两箱 600 / 400; Box 1 received 590 ok / 8 ng / 2 short; Box 2 400 in transit (pending)
  exec_sql(
    self.conn,
    (
      #|INSERT INTO sub_orders (
      #|  id, order_no, scope, vendor_id, factory_id, factory_name,
      #|  title, process_type, drawing_code, drawing_version, watermark_enabled,
      #|  quality_threshold, packaging_spec, promised_date, due_date,
      #|  status, hold_reason, cancel_reason, version, frozen_version_no,
      #|  frozen_snapshot_json, pending_reconfirm, vendor_confirmed_qty,
      #|  vendor_promised_date, vendor_price_note, vendor_process_commitment,
      #|  vendor_confirmed_at, first_response_hours, created_by, created_at, updated_at, closed_at
      #|) VALUES
      #|('ord_sc_260418_07', 'SC-260418-07', 'default', 'vnd_szjx', 'FAC-SZ-01', '深圳一厂总装线',
      #| '铝合金支架精密铣削外协加工', 'CNC五轴精铣 + 本色阳极', 'DWG-BRKT-2.3', 'V2.3', 1,
      #| 'AQL 0.65 / 安装孔径 Φ6.00±0.02mm / 表面无划伤毛刺', '吸塑隔盘 + 双瓦楞外箱，单箱≤600件，贴批次条码',
      #| '2026-04-25', '2026-04-25', 'partially_received', '', '', 4, 2,
      #| '{"orderNo":"SC-260418-07","drawingCode":"DWG-BRKT-2.3","drawingVersion":"V2.3","orderedQty":1000}',
      #| 0, 1000, '2026-04-25', '单价备注：含夹具摊销 ¥42.50/件（内部核价仅限本厂可见）',
      #| '按 DWG-BRKT-2.3 V2.3 执行五轴精铣，首件三坐标检测留档，分两批 600/400 件交付。',
      #| '2026-04-18T11:30:00Z', 2.5, 1, '2026-04-18T09:00:00Z', '2026-04-24T10:15:00Z', ''),
      #|
      #|('ord_sc_260420_12', 'SC-260420-12', 'default', 'vnd_wxhr', 'FAC-SZ-01', '深圳一厂电驱车间',
      #| '无刷电机后端盖高压压铸加工', 'ADC12压铸 + 去毛刺抛丸', 'DWG-CAP-1.4', 'V1.5', 1,
      #| 'AQL 1.0 / 气密性 0.3MPa 保压 30s 无漏气', 'EPE珍珠棉分格箱，单箱250件',
      #| '2026-04-29', '2026-04-30', 'in_progress', '', '', 3, 1,
      #| '{"orderNo":"SC-260420-12","drawingCode":"DWG-CAP-1.4","drawingVersion":"V1.4","orderedQty":500}',
      #| 1, 500, '2026-04-29', '单价备注：毛坯+抛丸 ¥28.00/件（含模具保养）',
      #| '采用350T压铸机连续生产，100%气密检。',
      #| '2026-04-20T14:20:00Z', 4.2, 1, '2026-04-20T10:00:00Z', '2026-04-24T09:00:00Z', ''),
      #|
      #|('ord_sc_260421_15', 'SC-260421-15', 'default', 'vnd_dghd', 'FAC-SZ-02', '深圳二厂外观线',
      #| '无人机机身侧板哑黑硬质阳极', '180目喷砂 + 硬质阳极氧化(25μm)', 'DWG-SIDE-1.1', 'V1.1', 1,
      #| '膜厚 25±3μm / 色差 ΔE ≤ 0.8 / 48h中性盐雾无点蚀', '防划PE袋单片封装 + 泡沫隔层',
      #| '2026-05-02', '2026-05-03', 'invited', '', '', 2, 0,
      #| '', 0, 0, '', '', '', '', 0.0, 1, '2026-04-21T07:30:00Z', '2026-04-21T08:00:00Z', ''),
      #|
      #|('ord_sc_260422_18', 'SC-260422-18', 'default', 'vnd_szjx', 'FAC-SZ-01', '深圳一厂总装线',
      #| '碳纤机臂连接座精密加工', '7075-T6 CNC精加工 + 钝化', 'DWG-MNT-3.0', 'V3.0', 1,
      #| 'AQL 0.65 / 平面度 ≤ 0.015mm', '防静电吸塑盘，每箱150件',
      #| '2026-05-05', '2026-05-06', 'confirmed', '', '', 2, 1,
      #| '{"orderNo":"SC-260422-18","drawingCode":"DWG-MNT-3.0","drawingVersion":"V3.0","orderedQty":300}',
      #| 0, 300, '2026-05-05', '单价备注：¥68.00/件（7075-T6棒料自带）',
      #| '已锁定机台排产，5月3日前完成首箱发出。',
      #| '2026-04-22T15:00:00Z', 3.0, 1, '2026-04-22T12:00:00Z', '2026-04-22T15:00:00Z', '');
    ),
  )

  // Lines (quantity conservation strictly satisfied!)
  // SC-260418-07: ordered=1000, shipped=1000 (600+400), remaining=0, ok=590, ng=8, short=2, pending=400
  exec_sql(
    self.conn,
    (
      #|INSERT INTO sub_order_lines (
      #|  id, sub_order_id, line_no, part_code, part_name, spec, uom_code, qty_precision,
      #|  ordered_qty, shipped_qty, remaining_qty, received_ok, received_ng, short_qty, pending_qty,
      #|  drawing_version, requires_reconfirm, notes
      #|) VALUES
      #|('line_sc07_1', 'ord_sc_260418_07', 10, 'P-BRKT-6061', '铝合金支架', '6061-T6 142×68×18mm', 'PCS', 0,
      #| 1000, 1000, 0, 590, 8, 2, 400, 'V2.3', 0, '分两箱发货：BOX-260422-01 (600件) / BOX-260424-02 (400件)'),
      #|('line_sc12_1', 'ord_sc_260420_12', 10, 'P-CAP-ADC12', '无刷电机后端盖', 'ADC12 Φ84×26mm', 'PCS', 0,
      #| 500, 0, 500, 0, 0, 0, 0, 'V1.5', 1, '图纸由 V1.4 升版至 V1.5（新增定位销孔倒角），待外协重新确认后方可发货'),
      #|('line_sc15_1', 'ord_sc_260421_15', 10, 'P-SIDE-5052', '无人机机身侧板', '5052-H32 哑黑硬质阳极', 'PCS', 0,
      #| 800, 0, 800, 0, 0, 0, 0, 'V1.1', 0, '已发送受限协同邀约，等待外协确认交期与膜厚检测承诺'),
      #|('line_sc18_1', 'ord_sc_260422_18', 10, 'P-MNT-7075', '碳纤机臂连接座', '7075-T6 精铣件', 'PCS', 0,
      #| 300, 0, 300, 0, 0, 0, 0, 'V3.0', 0, '外协已确认300件排产，待分批送货');
    ),
  )

  // Vendor revisions
  exec_sql(
    self.conn,
    (
      #|INSERT INTO vendor_revisions (
      #|  id, sub_order_id, vendor_id, revision_no, offered_qty, promised_date,
      #|  price_note, process_commitment, drawing_version, status, submitted_by, created_at
      #|) VALUES
      #|('vrev_01', 'ord_sc_260418_07', 'vnd_szjx', 1, 1000, '2026-04-25',
      #| '¥42.50/件（含夹具摊销）', '按 DWG-BRKT-2.3 V2.2 排产 1,000 件', 'V2.2', 'superseded',
      #| '陈志强（苏州精铣）', '2026-04-18T11:30:00Z'),
      #|('vrev_02', 'ord_sc_260418_07', 'vnd_szjx', 2, 1000, '2026-04-25',
      #| '¥42.50/件（升版不加价）', '已重新确认图纸 V2.3 孔口 C0.3 倒角要求，分两箱 600/400 发出', 'V2.3', 'accepted',
      #| '陈志强（苏州精铣）', '2026-04-19T09:15:00Z'),
      #|('vrev_03', 'ord_sc_260420_12', 'vnd_wxhr', 1, 500, '2026-04-29',
      #| '¥28.00/件', '350T压铸机排产，100%气密检', 'V1.4', 'accepted',
      #| '周丽萍（无锡精密压铸）', '2026-04-20T14:20:00Z');
    ),
  )

  // Two cartons for SC-260418-07: BOX-260422-01 (600) & BOX-260424-02 (400)
  exec_sql(
    self.conn,
    (
      #|INSERT INTO shipments (
      #|  id, shipment_no, sub_order_id, vendor_id, box_no, lot_no, prod_date,
      #|  tracking_no, carrier, status, total_qty, dispatched_at, created_by, created_at, updated_at
      #|) VALUES
      #|('shp_sc07_box1', 'SHP-260422-01', 'ord_sc_260418_07', 'vnd_szjx', 'BOX-260422-01',
      #| 'LOT-SZJX-260422A', '2026-04-21', 'SF1489203341', '顺丰快运', 'exception', 600,
      #| '2026-04-22T06:00:00Z', 9001, '2026-04-22T05:30:00Z', '2026-04-23T08:40:00Z'),
      #|('shp_sc07_box2', 'SHP-260424-02', 'ord_sc_260418_07', 'vnd_szjx', 'BOX-260424-02',
      #| 'LOT-SZJX-260424B', '2026-04-23', 'SF1489205519', '顺丰快运', 'dispatched', 400,
      #| '2026-04-24T04:15:00Z', 9001, '2026-04-24T03:50:00Z', '2026-04-24T04:15:00Z');
      #|
      #|INSERT INTO shipment_lines (
      #|  id, shipment_id, sub_order_line_id, box_no, lot_no, shipped_qty,
      #|  received_ok, received_ng, short_qty, pending_qty, over_qty, prod_date, notes
      #|) VALUES
      #|('shpl_sc07_box1', 'shp_sc07_box1', 'line_sc07_1', 'BOX-260422-01', 'LOT-SZJX-260422A',
      #| 600, 590, 8, 2, 0, 0, '2026-04-21', '第一箱600件已签收核验：590合格 / 8不良 / 2短装'),
      #|('shpl_sc07_box2', 'shp_sc07_box2', 'line_sc07_1', 'BOX-260424-02', 'LOT-SZJX-260424B',
      #| 400, 0, 0, 0, 400, 0, '2026-04-23', '第二箱400件顺丰在途，待到厂逐箱扫码核收');
    ),
  )

  // Receipt for Box 1: 590 ok, 8 ng, 2 short (shipped_qty=600 immutable)
  exec_sql(
    self.conn,
    (
      #|INSERT INTO receipts (
      #|  id, receipt_no, sub_order_id, shipment_id, shipment_line_id, sub_order_line_id,
      #|  box_no, lot_no, shipped_qty, received_ok, received_ng, short_qty, over_qty,
      #|  has_exception, exception_type, exception_note, status,
      #|  received_by, received_by_name, received_at, created_at
      #|) VALUES
      #|('rec_sc07_box1', 'REC-260423-01', 'ord_sc_260418_07', 'shp_sc07_box1',
      #| 'shpl_sc07_box1', 'line_sc07_1', 'BOX-260422-01', 'LOT-SZJX-260422A',
      #| 600, 590, 8, 2, 0, 1, 'shortage',
      #| '实点598件（较发货单600件短装2件），其中8件安装孔倒角毛刺超差转质量处置，原发货数600保留不改。',
      #| 'exception_open', 1, '李明（收货核验）', '2026-04-23T08:40:00Z', '2026-04-23T08:40:00Z');
    ),
  )

  // Quality feedback & Change Requests
  exec_sql(
    self.conn,
    (
      #|INSERT INTO quality_feedback (
      #|  id, feedback_no, sub_order_id, vendor_id, receipt_id, box_no, lot_no,
      #|  defect_qty, defect_desc, severity, disposition, rectification_due_date,
      #|  vendor_response, status, created_by, created_at, updated_at
      #|) VALUES
      #|('qf_sc07_01', 'QF-260423-01', 'ord_sc_260418_07', 'vnd_szjx', 'rec_sc07_box1',
      #| 'BOX-260422-01', 'LOT-SZJX-260422A', 8,
      #| '铝合金支架Φ6.00定位孔口倒角存在毛刺残留（8件超公差），需返工去毛刺并随下批补发短装2件。',
      #| 'major', 'rework', '2026-04-28',
      #| '已核查CNC换刀记录，3号去毛刺刀磨损导致，将于4月26日前完成8件返工与2件补发。',
      #| 'in_rectification', 1, '2026-04-23T10:00:00Z', '2026-04-23T14:20:00Z');
      #|
      #|INSERT INTO change_requests (
      #|  id, cr_no, sub_order_id, vendor_id, change_type,
      #|  old_drawing_version, new_drawing_version, affected_line_ids_json,
      #|  summary, reason, status, requested_by, requested_by_name,
      #|  reconfirmed_by, reconfirmed_at, created_at, updated_at
      #|) VALUES
      #|('cr_sc07_01', 'CR-260419-01', 'ord_sc_260418_07', 'vnd_szjx', 'drawing_revision',
      #| 'V2.2', 'V2.3', '["line_sc07_1"]',
      #| 'DWG-BRKT-2.3 升版至 V2.3：定位孔倒角由 C0.2 调整为 C0.3',
      #| '总装试装反馈装配导向偏紧，工艺变更要求加大倒角。', 'reconfirmed',
      #| 1, '王工（计划员）', '陈志强（苏州精铣）', '2026-04-19T09:15:00Z',
      #| '2026-04-19T02:00:00Z', '2026-04-19T09:15:00Z'),
      #|('cr_sc12_01', 'CR-260424-02', 'ord_sc_260420_12', 'vnd_wxhr', 'drawing_revision',
      #| 'V1.4', 'V1.5', '["line_sc12_1"]',
      #| 'DWG-CAP-1.4 升版至 V1.5：端盖加强筋壁厚由 2.5mm 增至 3.0mm',
      #| '振动耐久试验要求提升散热壳体刚度，需外协重新确认模流与交期。', 'pending_reconfirm',
      #| 1, '王工（计划员）', '', '', '2026-04-24T09:00:00Z', '2026-04-24T09:00:00Z');
    ),
  )
}

///|
fn Store::seed_closed_scorecard_orders(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  // Exactly 10 closed orders for 苏州精铣 (vnd_szjx):
  // 9 on-time + 1 late -> on-time rate = 90.0%
  // Total ordered = 5000, ok = 4930, ng = 50, short = 20 -> pass rate = 98.6%, shortage = 0.4%
  // Avg response = 3.8 hours
  let sz_rows : Array[
    (String, String, String, Int64, Int64, Int64, Int64, String, String, Double),
  ] = [
    ("ord_sz_c01", "SC-260110-01", "机身主框架精铣批次1", 500L, 496L, 4L, 0L, "2026-01-20", "2026-01-19T16:00:00Z", 3.0),
    ("ord_sz_c02", "SC-260118-02", "云台减震板CNC加工", 400L, 396L, 4L, 0L, "2026-01-28", "2026-01-27T14:00:00Z", 2.5),
    ("ord_sz_c03", "SC-260129-03", "折叠机臂转轴座", 600L, 592L, 6L, 2L, "2026-02-08", "2026-02-07T18:00:00Z", 4.0),
    ("ord_sz_c04", "SC-260212-04", "电池仓锁扣精加工", 500L, 495L, 5L, 0L, "2026-02-22", "2026-02-21T15:00:00Z", 3.5),
    ("ord_sz_c05", "SC-260224-05", "铝合金散热底座", 500L, 490L, 6L, 4L, "2026-03-05", "2026-03-04T11:00:00Z", 4.5),
    ("ord_sz_c06", "SC-260306-06", "航电舱安装支架", 600L, 591L, 6L, 3L, "2026-03-16", "2026-03-15T17:30:00Z", 3.2),
    ("ord_sz_c07", "SC-260314-07", "起落架连接法兰", 400L, 392L, 5L, 3L, "2026-03-22", "2026-03-24T10:00:00Z", 6.0),
    ("ord_sz_c08", "SC-260322-08", "传感器防护罩精铣", 500L, 494L, 4L, 2L, "2026-03-31", "2026-03-30T16:20:00Z", 3.8),
    ("ord_sz_c09", "SC-260330-09", "快拆桨座五轴精加工", 500L, 492L, 5L, 3L, "2026-04-08", "2026-04-07T15:00:00Z", 4.0),
    ("ord_sz_c10", "SC-260405-10", "铝合金支架首批量产", 500L, 492L, 5L, 3L, "2026-04-14", "2026-04-13T16:45:00Z", 3.5),
  ]

  for idx = 0; idx < sz_rows.length(); idx = idx + 1 {
    let (oid, ono, title, qty, ok, ng, sh, due, closed_at, resp_h) = sz_rows[idx]
    let stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO sub_orders (
        #|  id, order_no, scope, vendor_id, factory_id, factory_name,
        #|  title, process_type, drawing_code, drawing_version, watermark_enabled,
        #|  quality_threshold, packaging_spec, promised_date, due_date,
        #|  status, version, frozen_version_no, pending_reconfirm,
        #|  vendor_confirmed_qty, vendor_promised_date, vendor_price_note,
        #|  vendor_process_commitment, vendor_confirmed_at, first_response_hours,
        #|  created_by, created_at, updated_at, closed_at
        #|) VALUES (?, ?, 'default', 'vnd_szjx', 'FAC-SZ-01', '深圳一厂总装线',
        #|  ?, 'CNC五轴精铣', 'DWG-HIST-2.0', 'V2.0', 1,
        #|  'AQL 0.65', '防静电吸塑盘标准箱', ?, ?,
        #|  'closed', 5, 1, 0, ?, ?, '历史已结单核价归档',
        #|  '按工艺要求完成加工与出货全检', ?, ?, 1, ?, ?, ?)
      ),
    )
    bind_str(stmt, 1, oid)
    bind_str(stmt, 2, ono)
    bind_str(stmt, 3, title)
    bind_str(stmt, 4, due)
    bind_str(stmt, 5, due)
    bind_i64(stmt, 6, qty)
    bind_str(stmt, 7, due)
    bind_str(stmt, 8, closed_at)
    bind_dbl(stmt, 9, resp_h)
    bind_str(stmt, 10, closed_at)
    bind_str(stmt, 11, closed_at)
    bind_str(stmt, 12, closed_at)
    step_and_finalize(stmt)

    let lstmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO sub_order_lines (
        #|  id, sub_order_id, line_no, part_code, part_name, spec, uom_code, qty_precision,
        #|  ordered_qty, shipped_qty, remaining_qty, received_ok, received_ng, short_qty, pending_qty,
        #|  drawing_version, requires_reconfirm, notes
        #|) VALUES (?, ?, 10, ?, ?, '6061-T6 标准件', 'PCS', 0, ?, ?, 0, ?, ?, ?, 0, 'V2.0', 0, '已结单归档')
      ),
    )
    bind_str(lstmt, 1, "line_\{oid}")
    bind_str(lstmt, 2, oid)
    bind_str(lstmt, 3, "P-HIST-\{idx + 1}")
    bind_str(lstmt, 4, title)
    bind_i64(lstmt, 5, qty)
    bind_i64(lstmt, 6, qty)
    bind_i64(lstmt, 7, ok)
    bind_i64(lstmt, 8, ng)
    bind_i64(lstmt, 9, sh)
    step_and_finalize(lstmt)
  }

  // 4 closed orders for 无锡精密压铸 (vnd_wxhr) & 3 for 东莞恒达表处 (vnd_dghd)
  let other_rows : Array[
    (String, String, String, String, String, Int64, Int64, Int64, Int64, String, String, Double),
  ] = [
    ("ord_wx_c01", "SC-260201-21", "vnd_wxhr", "电驱壳体毛坯批次1", "ADC12高压压铸", 400L, 386L, 10L, 4L, "2026-02-15", "2026-02-14T12:00:00Z", 5.5),
    ("ord_wx_c02", "SC-260220-22", "vnd_wxhr", "电机端盖毛坯批次2", "ADC12高压压铸", 400L, 388L, 8L, 4L, "2026-03-04", "2026-03-06T15:00:00Z", 7.0),
    ("ord_wx_c03", "SC-260312-23", "vnd_wxhr", "散热底盖高压压铸", 500L.to_string(), 500L, 488L, 9L, 3L, "2026-03-25", "2026-03-24T17:00:00Z", 5.0),
    ("ord_wx_c04", "SC-260329-24", "vnd_wxhr", "减速箱盖压铸精修", "ADC12压铸", 300L, 293L, 5L, 2L, "2026-04-10", "2026-04-09T14:00:00Z", 6.5),
    ("ord_dg_c01", "SC-260210-31", "vnd_dghd", "机身侧板硬质阳极批次1", "硬质阳极氧化", 600L, 595L, 5L, 0L, "2026-02-20", "2026-02-19T18:00:00Z", 2.8),
    ("ord_dg_c02", "SC-260308-32", "vnd_dghd", "云台护圈哑黑阳极", "喷砂+硬质阳极", 500L, 496L, 3L, 1L, "2026-03-19", "2026-03-18T16:00:00Z", 3.1),
    ("ord_dg_c03", "SC-260328-33", "vnd_dghd", "电池扣具耐蚀氧化", "硬质阳极氧化", 500L, 497L, 3L, 0L, "2026-04-09", "2026-04-08T15:30:00Z", 2.6),
  ]

  for idx = 0; idx < other_rows.length(); idx = idx + 1 {
    let (oid, ono, vid, title, proc_t, qty, ok, ng, sh, due, closed_at, resp_h) = other_rows[idx]
    let proc_clean = if proc_t == "500" { "ADC12高压压铸" } else { proc_t }
    let stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO sub_orders (
        #|  id, order_no, scope, vendor_id, factory_id, factory_name,
        #|  title, process_type, drawing_code, drawing_version, watermark_enabled,
        #|  quality_threshold, packaging_spec, promised_date, due_date,
        #|  status, version, frozen_version_no, pending_reconfirm,
        #|  vendor_confirmed_qty, vendor_promised_date, vendor_price_note,
        #|  vendor_process_commitment, vendor_confirmed_at, first_response_hours,
        #|  created_by, created_at, updated_at, closed_at
        #|) VALUES (?, ?, 'default', ?, 'FAC-SZ-01', '深圳一厂',
        #|  ?, ?, 'DWG-HIST-1.0', 'V1.0', 1,
        #|  'AQL 1.0', '标准防护箱', ?, ?,
        #|  'closed', 5, 1, 0, ?, ?, '历史核价归档',
        #|  '已完成交付与入库结算', ?, ?, 1, ?, ?, ?)
      ),
    )
    bind_str(stmt, 1, oid)
    bind_str(stmt, 2, ono)
    bind_str(stmt, 3, vid)
    bind_str(stmt, 4, title)
    bind_str(stmt, 5, proc_clean)
    bind_str(stmt, 6, due)
    bind_str(stmt, 7, due)
    bind_i64(stmt, 8, qty)
    bind_str(stmt, 9, due)
    bind_str(stmt, 10, closed_at)
    bind_dbl(stmt, 11, resp_h)
    bind_str(stmt, 12, closed_at)
    bind_str(stmt, 13, closed_at)
    bind_str(stmt, 14, closed_at)
    step_and_finalize(stmt)

    let lstmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO sub_order_lines (
        #|  id, sub_order_id, line_no, part_code, part_name, spec, uom_code, qty_precision,
        #|  ordered_qty, shipped_qty, remaining_qty, received_ok, received_ng, short_qty, pending_qty,
        #|  drawing_version, requires_reconfirm, notes
        #|) VALUES (?, ?, 10, ?, ?, '历史结单物料', 'PCS', 0, ?, ?, 0, ?, ?, ?, 0, 'V1.0', 0, '已结单归档')
      ),
    )
    bind_str(lstmt, 1, "line_\{oid}")
    bind_str(lstmt, 2, oid)
    bind_str(lstmt, 3, "P-OTH-\{idx + 1}")
    bind_str(lstmt, 4, title)
    bind_i64(lstmt, 5, qty)
    bind_i64(lstmt, 6, qty)
    bind_i64(lstmt, 7, ok)
    bind_i64(lstmt, 8, ng)
    bind_i64(lstmt, 9, sh)
    step_and_finalize(lstmt)
  }
}

///|
fn Store::seed_grants_and_events(self : Store) -> Unit raise @plugin_kit.ApiFail {
  // Restricted share grants: ONLY SHA-256 hash stored, never plaintext!
  let demo_active_token = "sc_demo_szjx_260418_07_active_token"
  let demo_active_hash = @plugin_kit.sha256_hex(
    @utf8.encode(demo_active_token),
  )
  let demo_revoked_token = "sc_demo_szjx_260418_07_revoked_old"
  let demo_revoked_hash = @plugin_kit.sha256_hex(
    @utf8.encode(demo_revoked_token),
  )

  let g1 = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO vendor_grants (
      #|  id, sub_order_id, vendor_id, token_hash, token_prefix,
      #|  scope_level, watermark_text, expires_at, revoked_at,
      #|  last_accessed_at, access_count, created_by, created_at
      #|) VALUES (?, 'ord_sc_260418_07', 'vnd_szjx', ?, 'sc_demo_',
      #|  'order_collaborate', '仅供苏州精铣 SC-260418-07 生产使用·严禁外传',
      #|  '2027-06-30T23:59:59Z', '', '2026-04-24T04:10:00Z', 6, 1, '2026-04-18T09:05:00Z')
    ),
  )
  bind_str(g1, 1, "grt_sc07_active")
  bind_str(g1, 2, demo_active_hash)
  step_and_finalize(g1)

  let g2 = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO vendor_grants (
      #|  id, sub_order_id, vendor_id, token_hash, token_prefix,
      #|  scope_level, watermark_text, expires_at, revoked_at,
      #|  last_accessed_at, access_count, created_by, created_at
      #|) VALUES (?, 'ord_sc_260418_07', 'vnd_szjx', ?, 'sc_old__',
      #|  'drawing_view', '仅供苏州精铣 V2.2 图纸查阅（已作废）',
      #|  '2026-05-01T23:59:59Z', '2026-04-19T02:05:00Z', '2026-04-18T11:00:00Z', 2, 1, '2026-04-18T09:01:00Z')
    ),
  )
  bind_str(g2, 1, "grt_sc07_revoked")
  bind_str(g2, 2, demo_revoked_hash)
  step_and_finalize(g2)

  // Seed watermarked drawing attachment metadata
  exec_sql(
    self.conn,
    (
      #|INSERT INTO attachments (
      #|  id, entity_type, entity_id, sub_order_id, vendor_id, drawing_version,
      #|  filename, stored_path, mime_type, size_bytes, sha256_hex,
      #|  watermark_required, watermark_text, uploaded_by, created_at
      #|) VALUES
      #|('att_dwg_brkt_23', 'sub_order_drawing', 'ord_sc_260418_07', 'ord_sc_260418_07', 'vnd_szjx',
      #| 'V2.3', 'DWG-BRKT-2.3-V2.3.svg', '', 'image/svg+xml', 1420,
      #| 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      #| 1, '受控图纸 DWG-BRKT-2.3 V2.3 · 苏州精铣专用 · 禁止外传', 1, '2026-04-19T02:00:00Z'),
      #|('att_dwg_cap_15', 'sub_order_drawing', 'ord_sc_260420_12', 'ord_sc_260420_12', 'vnd_wxhr',
      #| 'V1.5', 'DWG-CAP-1.4-V1.5.svg', '', 'image/svg+xml', 1380,
      #| 'a4d2c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b111',
      #| 1, '受控图纸 DWG-CAP-1.4 V1.5 · 无锡精密压铸专用 · 禁止外传', 1, '2026-04-24T09:00:00Z');
    ),
  )

  // Seed audit events & outbox events
  exec_sql(
    self.conn,
    (
      #|INSERT INTO audit_events (
      #|  id, entity_type, entity_id, sub_order_id, action, actor_id, actor_name, actor_role, payload_json, created_at
      #|) VALUES
      #|('aud_01', 'sub_order', 'ord_sc_260418_07', 'ord_sc_260418_07', 'order.created', 1, '王工', 'planner',
      #| '{"orderNo":"SC-260418-07","orderedQty":1000,"drawingCode":"DWG-BRKT-2.3"}', '2026-04-18T09:00:00Z'),
      #|('aud_02', 'change_request', 'cr_sc07_01', 'ord_sc_260418_07', 'change_request.reconfirmed', 9001, '陈志强（苏州精铣）', 'vendor_contact',
      #| '{"crNo":"CR-260419-01","newDrawingVersion":"V2.3"}', '2026-04-19T09:15:00Z'),
      #|('aud_03', 'shipment', 'shp_sc07_box1', 'ord_sc_260418_07', 'shipment.dispatched', 9001, '陈志强（苏州精铣）', 'vendor_contact',
      #| '{"boxNo":"BOX-260422-01","shippedQty":600,"trackingNo":"SF1489203341"}', '2026-04-22T06:00:00Z'),
      #|('aud_04', 'receipt', 'rec_sc07_box1', 'ord_sc_260418_07', 'receipt.booked_with_exception', 1, '李明', 'receiver',
      #| '{"boxNo":"BOX-260422-01","ok":590,"ng":8,"short":2,"exceptionType":"shortage"}', '2026-04-23T08:40:00Z'),
      #|('aud_05', 'quality_feedback', 'qf_sc07_01', 'ord_sc_260418_07', 'quality.disposition_issued', 1, '林敏', 'quality',
      #| '{"feedbackNo":"QF-260423-01","defectQty":8,"disposition":"rework","due":"2026-04-28"}', '2026-04-23T10:00:00Z'),
      #|('aud_06', 'shipment', 'shp_sc07_box2', 'ord_sc_260418_07', 'shipment.dispatched', 9001, '陈志强（苏州精铣）', 'vendor_contact',
      #| '{"boxNo":"BOX-260424-02","shippedQty":400,"trackingNo":"SF1489205519"}', '2026-04-24T04:15:00Z');
      #|
      #|INSERT INTO outbox_events (
      #|  id, topic, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at
      #|) VALUES
      #|('obx_01', 'subcontract.order.invited', 'ord_sc_260421_15',
      #| '{"orderNo":"SC-260421-15","vendorName":"东莞恒达表处"}', 'sent', 1, '',
      #| '2026-04-21T08:00:00Z', '2026-04-21T08:00:02Z'),
      #|('obx_02', 'subcontract.change_request.pending', 'ord_sc_260420_12',
      #| '{"orderNo":"SC-260420-12","crNo":"CR-260424-02","newDrawingVersion":"V1.5"}', 'pending', 0, '',
      #| '2026-04-24T09:00:00Z', '2026-04-24T09:00:00Z'),
      #|('obx_03', 'subcontract.receipt.exception', 'rec_sc07_box1',
      #| '{"orderNo":"SC-260418-07","boxNo":"BOX-260422-01","shortQty":2,"ngQty":8}', 'failed', 2,
      #| 'Webhook 通知通道暂未配置，等待人工重试或工作台复核',
      #| '2026-04-23T08:40:00Z', '2026-04-23T08:45:00Z');
    ),
  )
}
