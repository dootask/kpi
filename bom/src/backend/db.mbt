///|
/// SQLite WAL persistence layer for Bill of Materials (bom):
/// Schema initialization, realistic Chinese demo seed data (P-DRONE-01 R3,
/// A100-碳板 3-parent where-used + affected work orders, M3-螺钉 24 pcs / 2% scrap /
/// M3-SS304/M3-TI alternative group, Shenzhen Plant 1, UOM conversions, multi-level & workflow samples).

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
      #|CREATE TABLE IF NOT EXISTS uoms (
      #|  id TEXT PRIMARY KEY,
      #|  code TEXT NOT NULL UNIQUE,
      #|  name_zh TEXT NOT NULL,
      #|  name_en TEXT NOT NULL,
      #|  category TEXT NOT NULL DEFAULT 'count',
      #|  precision INTEGER NOT NULL DEFAULT 2,
      #|  is_base INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS uom_conversions (
      #|  id TEXT PRIMARY KEY,
      #|  from_uom_code TEXT NOT NULL,
      #|  to_uom_code TEXT NOT NULL,
      #|  factor_num INTEGER NOT NULL,
      #|  factor_den INTEGER NOT NULL DEFAULT 1,
      #|  factory_id TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(from_uom_code, to_uom_code, factory_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS items (
      #|  id TEXT PRIMARY KEY,
      #|  item_code TEXT NOT NULL UNIQUE,
      #|  name TEXT NOT NULL,
      #|  spec TEXT NOT NULL DEFAULT '',
      #|  item_type TEXT NOT NULL DEFAULT 'component',
      #|  base_uom_code TEXT NOT NULL DEFAULT 'PCS',
      #|  unit_cost_cents INTEGER NOT NULL DEFAULT 0,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  default_factory_id TEXT NOT NULL DEFAULT 'FAC-SZ-01',
      #|  source_key TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE UNIQUE INDEX IF NOT EXISTS idx_items_source_key
      #|  ON items(source_key) WHERE source_key != '';
      #|
      #|CREATE TABLE IF NOT EXISTS bom_headers (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  product_id TEXT NOT NULL REFERENCES items(id),
      #|  factory_id TEXT NOT NULL,
      #|  factory_name TEXT NOT NULL DEFAULT '',
      #|  bom_type TEXT NOT NULL DEFAULT 'EBOM',
      #|  current_revision_id TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(scope, product_id, factory_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS bom_revisions (
      #|  id TEXT PRIMARY KEY,
      #|  bom_header_id TEXT NOT NULL REFERENCES bom_headers(id) ON DELETE CASCADE,
      #|  revision_code TEXT NOT NULL,
      #|  revision_seq INTEGER NOT NULL,
      #|  bom_type TEXT NOT NULL DEFAULT 'EBOM',
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  base_qty_num INTEGER NOT NULL DEFAULT 1,
      #|  base_qty_den INTEGER NOT NULL DEFAULT 1,
      #|  base_uom_code TEXT NOT NULL DEFAULT 'SET',
      #|  effective_from TEXT NOT NULL DEFAULT '',
      #|  effective_to TEXT NOT NULL DEFAULT '',
      #|  frozen_snapshot_json TEXT NOT NULL DEFAULT '',
      #|  change_summary TEXT NOT NULL DEFAULT '',
      #|  source_revision_id TEXT NOT NULL DEFAULT '',
      #|  submitted_by INTEGER NOT NULL DEFAULT 0,
      #|  submitted_at TEXT NOT NULL DEFAULT '',
      #|  effective_by INTEGER NOT NULL DEFAULT 0,
      #|  effective_at TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(bom_header_id, revision_code)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_bom_revisions_header_status
      #|  ON bom_revisions(bom_header_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS alternative_groups (
      #|  id TEXT PRIMARY KEY,
      #|  bom_revision_id TEXT NOT NULL REFERENCES bom_revisions(id) ON DELETE CASCADE,
      #|  group_code TEXT NOT NULL,
      #|  group_name TEXT NOT NULL DEFAULT '',
      #|  strategy TEXT NOT NULL DEFAULT 'priority',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  UNIQUE(bom_revision_id, group_code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS bom_lines (
      #|  id TEXT PRIMARY KEY,
      #|  bom_revision_id TEXT NOT NULL REFERENCES bom_revisions(id) ON DELETE CASCADE,
      #|  parent_line_id TEXT NOT NULL DEFAULT '',
      #|  line_no INTEGER NOT NULL DEFAULT 10,
      #|  sort_order INTEGER NOT NULL DEFAULT 10,
      #|  component_item_id TEXT NOT NULL REFERENCES items(id),
      #|  uom_code TEXT NOT NULL DEFAULT 'PCS',
      #|  qty_num INTEGER NOT NULL DEFAULT 1,
      #|  qty_den INTEGER NOT NULL DEFAULT 1,
      #|  fixed_scrap_num INTEGER NOT NULL DEFAULT 0,
      #|  fixed_scrap_den INTEGER NOT NULL DEFAULT 1,
      #|  scrap_rate_bps INTEGER NOT NULL DEFAULT 0,
      #|  tier_scrap_json TEXT NOT NULL DEFAULT '[]',
      #|  rounding_mode TEXT NOT NULL DEFAULT 'exact',
      #|  reference_designator TEXT NOT NULL DEFAULT '',
      #|  line_kind TEXT NOT NULL DEFAULT 'standard',
      #|  alt_group_code TEXT NOT NULL DEFAULT '',
      #|  is_primary_alt INTEGER NOT NULL DEFAULT 1,
      #|  alt_priority INTEGER NOT NULL DEFAULT 1,
      #|  feature_group TEXT NOT NULL DEFAULT '',
      #|  feature_option TEXT NOT NULL DEFAULT '',
      #|  is_default_option INTEGER NOT NULL DEFAULT 1,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_bom_lines_rev ON bom_lines(bom_revision_id, sort_order);
      #|CREATE INDEX IF NOT EXISTS idx_bom_lines_comp ON bom_lines(component_item_id);
      #|
      #|CREATE TABLE IF NOT EXISTS approvals (
      #|  id TEXT PRIMARY KEY,
      #|  bom_revision_id TEXT NOT NULL REFERENCES bom_revisions(id) ON DELETE CASCADE,
      #|  role TEXT NOT NULL,
      #|  approver_user_id INTEGER NOT NULL DEFAULT 0,
      #|  approver_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'pending',
      #|  comment TEXT NOT NULL DEFAULT '',
      #|  decided_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(bom_revision_id, role)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS effectivity (
      #|  id TEXT PRIMARY KEY,
      #|  bom_header_id TEXT NOT NULL REFERENCES bom_headers(id) ON DELETE CASCADE,
      #|  bom_revision_id TEXT NOT NULL UNIQUE REFERENCES bom_revisions(id) ON DELETE CASCADE,
      #|  factory_id TEXT NOT NULL,
      #|  effective_from TEXT NOT NULL,
      #|  effective_to TEXT NOT NULL DEFAULT '',
      #|  activated_by INTEGER NOT NULL DEFAULT 0,
      #|  activated_at TEXT NOT NULL,
      #|  superseded_at TEXT NOT NULL DEFAULT '',
      #|  superseded_by_revision_id TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_effectivity_header ON effectivity(bom_header_id, factory_id);
      #|
      #|CREATE TABLE IF NOT EXISTS work_order_refs (
      #|  id TEXT PRIMARY KEY,
      #|  order_no TEXT NOT NULL UNIQUE,
      #|  product_id TEXT NOT NULL REFERENCES items(id),
      #|  factory_id TEXT NOT NULL,
      #|  planned_qty INTEGER NOT NULL DEFAULT 1,
      #|  planned_date TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'planned',
      #|  source_system TEXT NOT NULL DEFAULT 'shopfloor',
      #|  external_id TEXT NOT NULL DEFAULT '',
      #|  external_version TEXT NOT NULL DEFAULT '1',
      #|  notes TEXT NOT NULL DEFAULT ''
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS bom_events (
      #|  id TEXT PRIMARY KEY,
      #|  bom_revision_id TEXT NOT NULL DEFAULT '',
      #|  bom_header_id TEXT NOT NULL DEFAULT '',
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  event_type TEXT NOT NULL,
      #|  actor_user_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  payload_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_bom_events_rev ON bom_events(bom_revision_id, created_at DESC);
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
      #|CREATE TABLE IF NOT EXISTS outbox_events (
      #|  id TEXT PRIMARY KEY,
      #|  topic TEXT NOT NULL,
      #|  aggregate_id TEXT NOT NULL,
      #|  payload_json TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'pending',
      #|  attempts INTEGER NOT NULL DEFAULT 0,
      #|  last_error TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS attachments (
      #|  id TEXT PRIMARY KEY,
      #|  bom_revision_id TEXT NOT NULL REFERENCES bom_revisions(id) ON DELETE CASCADE,
      #|  filename TEXT NOT NULL,
      #|  ext TEXT NOT NULL,
      #|  mime_type TEXT NOT NULL,
      #|  size_bytes INTEGER NOT NULL,
      #|  sha256 TEXT NOT NULL,
      #|  storage_path TEXT NOT NULL,
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
    ),
  )
}

///|
fn Store::table_count(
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
  if self.table_count("uoms") > 0L || self.table_count("items") > 0L {
    return
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // 1. Units of Measure
    let uom_sql = "INSERT INTO uoms (id, code, name_zh, name_en, category, precision, is_base, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    let uoms_seed : Array[(String, String, String, String, String, Int32, Bool)] = [
      ("uom_pcs", "PCS", "件", "Pieces", "count", 0, true),
      ("uom_set", "SET", "套", "Set", "count", 0, true),
      ("uom_box", "BOX", "盒(100件)", "Box (100 pcs)", "count", 2, false),
      ("uom_kg", "KG", "千克", "Kilogram", "mass", 4, true),
      ("uom_g", "G", "克", "Gram", "mass", 2, false),
      ("uom_m", "M", "米", "Meter", "length", 4, true),
      ("uom_mm", "MM", "毫米", "Millimeter", "length", 1, false),
    ]
    for u in uoms_seed {
      let s = prepare_stmt(self.conn, uom_sql)
      bind_str(s, 1, u.0)
      bind_str(s, 2, u.1)
      bind_str(s, 3, u.2)
      bind_str(s, 4, u.3)
      bind_str(s, 5, u.4)
      bind_int(s, 6, u.5)
      bind_bool(s, 7, u.6)
      bind_str(s, 8, now)
      step_and_finalize(s)
    }

    // 2. Unit Conversions (exact rational)
    let conv_sql = "INSERT INTO uom_conversions (id, from_uom_code, to_uom_code, factor_num, factor_den, factory_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    let convs_seed : Array[(String, String, String, Int64, Int64, String)] = [
      ("conv_box_pcs", "BOX", "PCS", 100L, 1L, ""),
      ("conv_kg_g", "KG", "G", 1000L, 1L, ""),
      ("conv_g_kg", "G", "KG", 1L, 1000L, ""),
      ("conv_m_mm", "M", "MM", 1000L, 1L, ""),
      ("conv_mm_m", "MM", "M", 1L, 1000L, ""),
    ]
    for c in convs_seed {
      let s = prepare_stmt(self.conn, conv_sql)
      bind_str(s, 1, c.0)
      bind_str(s, 2, c.1)
      bind_str(s, 3, c.2)
      bind_i64(s, 4, c.3)
      bind_i64(s, 5, c.4)
      bind_str(s, 6, c.5)
      bind_str(s, 7, now)
      step_and_finalize(s)
    }

    // 3. Items Master Data
    // Includes PRD required: P-DRONE-01, A100-碳板, M3-螺钉, M3-SS304, M3-TI, plus multi-parent items
    let item_sql = "INSERT INTO items (id, item_code, name, spec, item_type, base_uom_code, unit_cost_cents, currency, default_factory_id, source_key, status, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'CNY', ?, ?, 'active', ?, 1, ?, ?)"
    let items_seed : Array[(String, String, String, String, String, String, Int64, String, String, String)] = [
      ("item_p_drone_01", "P-DRONE-01", "无人机机架", "轴距 450mm 碳纤维四旋翼整机机架", "finished", "SET", 86500L, "FAC-SZ-01", "ERP-P-DRONE-01", "主力四旋翼无人机结构总成"),
      ("item_p_drone_pro", "P-DRONE-PRO", "工业巡检机架", "轴距 680mm 工业长航时巡检机架", "finished", "SET", 158000L, "FAC-SZ-01", "ERP-P-DRONE-PRO", "工业级防护巡检整机结构"),
      ("item_sa_gimbal", "SA-GIMBAL-01", "云台减震支架组件", "三轴碳纤减震球快拆支架", "subassembly", "SET", 18500L, "FAC-SZ-01", "ERP-SA-GIMBAL-01", "通用三轴光电吊舱快拆组件"),
      ("item_sa_arm", "SA-ARM-01", "碳纤机臂组件", "16mm 3K斜纹碳管+铝合金折叠座", "subassembly", "PCS", 9200L, "FAC-SZ-01", "ERP-SA-ARM-01", "单臂模块，整机配 4 支"),
      ("item_a100_cf", "A100-碳板", "T700 高模量碳纤维中心板", "3.0mm CNC 精雕沉孔 3K 哑光", "component", "PCS", 12800L, "FAC-SZ-01", "ERP-A100-CF", "关键承力件，跨 3 个父项产品复用"),
      ("item_m3_screw", "M3-螺钉", "M3×8 内六角杯头紧固螺钉", "DIN912 涂耐落防松胶", "component", "PCS", 45L, "FAC-SZ-01", "ERP-M3-SCREW", "通用紧固件标准件"),
      ("item_m3_ss304", "M3-SS304", "M3×8 304不锈钢内六角螺钉", "A2-70 钝化防锈（主料）", "component", "PCS", 42L, "FAC-SZ-01", "ERP-M3-SS304", "替代组 M3-SS304/M3-TI 默认主料"),
      ("item_m3_ti", "M3-TI", "M3×8 TC4 钛合金轻量化螺钉", "GR5 高强轻量化（替代料）", "component", "PCS", 135L, "FAC-SZ-01", "ERP-M3-TI", "替代组 M3-SS304/M3-TI 轻量化替代料"),
      ("item_tube_cf", "TUBE-CF-16", "16×14mm 3K 碳纤维圆管", "长度 220mm 卷制碳管", "component", "PCS", 3600L, "FAC-SZ-01", "ERP-TUBE-CF-16", "机臂主承力管"),
      ("item_alu_clamp", "ALU-CLAMP-6061", "6061-T6 铝合金折叠管夹", "硬质阳极氧化黑", "component", "PCS", 2800L, "FAC-SZ-01", "ERP-ALU-CLAMP", "CNC 机加工铝合金连接座"),
      ("item_wire_16awg", "WIRE-SIL-16AWG", "16AWG 特软硅胶电源线", "200℃耐高温镀锡铜芯", "raw", "M", 1200L, "FAC-SZ-01", "ERP-WIRE-16AWG", "每机按精确分数 1/3 米下料"),
      ("item_epoxy", "ADH-EP-01", "双组分结构环氧结构胶", "抗剪切 ≥28MPa 工业结构胶", "raw", "G", 38L, "FAC-SZ-01", "ERP-ADH-EP-01", "支持 KG/G 单位换算"),
      ("item_ph_kit", "PH-FASTENER-KIT", "机架标准紧固虚拟件包", "装配线边虚拟汇总件（展开穿透）", "phantom", "SET", 0L, "FAC-SZ-01", "ERP-PH-FASTENER", "虚拟件不单独入库，展开直达子件"),
      ("item_prop_cf", "OPT-PROP-CF15", "15寸碳纤维静音桨套件", "CW/CCW 动平衡配对（默认选配）", "optional", "SET", 19500L, "FAC-SZ-01", "ERP-OPT-PROP-CF", "互斥特征组 PROP-KIT 选项 A"),
      ("item_prop_fold", "OPT-PROP-FOLD15", "15寸折叠快拆尼龙玻纤桨", "便携巡检快拆（互斥选配）", "optional", "SET", 11200L, "FAC-SZ-01", "ERP-OPT-PROP-FL", "互斥特征组 PROP-KIT 选项 B"),
      ("item_damper_ball", "RUB-DAMPER-40A", "40A 硅胶减震球", "抗老化高阻尼橡胶", "component", "PCS", 320L, "FAC-SZ-01", "ERP-RUB-DAMPER", "云台减震组件耗材"),
    ]
    for it in items_seed {
      let s = prepare_stmt(self.conn, item_sql)
      bind_str(s, 1, it.0)
      bind_str(s, 2, it.1)
      bind_str(s, 3, it.2)
      bind_str(s, 4, it.3)
      bind_str(s, 5, it.4)
      bind_str(s, 6, it.5)
      bind_i64(s, 7, it.6)
      bind_str(s, 8, it.7)
      bind_str(s, 9, it.8)
      bind_str(s, 10, it.9)
      bind_str(s, 11, now)
      bind_str(s, 12, now)
      step_and_finalize(s)
    }

    // 4. BOM Headers (unique per scope, product_id, factory_id)
    let hdr_sql = "INSERT INTO bom_headers (id, scope, product_id, factory_id, factory_name, bom_type, current_revision_id, notes, created_by, created_at, updated_at) VALUES (?, 'default', ?, ?, ?, ?, ?, ?, 1, ?, ?)"
    let hdrs_seed : Array[(String, String, String, String, String, String, String)] = [
      ("hdr_drone_01_sz", "item_p_drone_01", "FAC-SZ-01", "深圳一厂", "MBOM", "rev_drone_01_r3", "无人机机架主量产制造清单"),
      ("hdr_drone_pro_sz", "item_p_drone_pro", "FAC-SZ-01", "深圳一厂", "EBOM", "rev_drone_pro_r2", "工业巡检机架研发工程清单"),
      ("hdr_gimbal_sz", "item_sa_gimbal", "FAC-SZ-01", "深圳一厂", "MBOM", "rev_gimbal_r1", "云台减震支架制造清单"),
      ("hdr_arm_sz", "item_sa_arm", "FAC-SZ-01", "深圳一厂", "MBOM", "rev_arm_r1", "碳纤机臂子总成清单"),
    ]
    for h in hdrs_seed {
      let s = prepare_stmt(self.conn, hdr_sql)
      bind_str(s, 1, h.0)
      bind_str(s, 2, h.1)
      bind_str(s, 3, h.2)
      bind_str(s, 4, h.3)
      bind_str(s, 5, h.4)
      bind_str(s, 6, h.5)
      bind_str(s, 7, h.6)
      bind_str(s, 8, now)
      bind_str(s, 9, now)
      step_and_finalize(s)
    }

    // 5. BOM Revisions
    // - rev_drone_01_r2: superseded (read-only historical version)
    // - rev_drone_01_r3: effective (PRD hero seed: P-DRONE-01 R3, Shenzhen Plant 1, 2% scrap, M3-SS304/M3-TI)
    // - rev_drone_01_r4: reviewing (parallel sign-off demo: quality approved, mfg & cost pending)
    // - rev_drone_pro_r2: effective (uses A100-碳板 -> parent #2)
    // - rev_gimbal_r1: effective (uses A100-碳板 -> parent #3)
    // - rev_arm_r1: effective (subassembly used by P-DRONE-01 R3)
    let rev_sql = "INSERT INTO bom_revisions (id, bom_header_id, revision_code, revision_seq, bom_type, status, version, base_qty_num, base_qty_den, base_uom_code, effective_from, effective_to, frozen_snapshot_json, change_summary, source_revision_id, submitted_by, submitted_at, effective_by, effective_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)"

    let revs_seed : Array[(String, String, String, Int32, String, String, Int32, String, String, String, String, String, String, Int32, String, Int32, String)] = [
      ("rev_drone_01_r2", "hdr_drone_01_sz", "R2", 2, "EBOM", "superseded", 3, "SET", "2025-07-01", "2026-03-31", "{\"frozen\":true,\"revision\":\"R2\",\"note\":\"已替代历史版本\"}", "初代铝板改碳板轻量方案", "", 1, "2025-06-20T08:00:00Z", 1, "2025-07-01T00:00:00Z"),
      ("rev_drone_01_r3", "hdr_drone_01_sz", "R3", 3, "MBOM", "effective", 4, "SET", "2026-04-01", "2027-12-31", "{\"frozen\":true,\"revision\":\"R3\",\"factory\":\"FAC-SZ-01\",\"scrapBps\":200}", "量产定型版：A100-碳板×1、M3-螺钉×24（2%损耗）、引入 M3-SS304/M3-TI 替代组", "rev_drone_01_r2", 1, "2026-03-22T09:30:00Z", 1, "2026-04-01T00:00:00Z"),
      ("rev_drone_01_r4", "hdr_drone_01_sz", "R4", 4, "MBOM", "reviewing", 2, "SET", "2028-01-01", "", "", "下一代减重改版（评审会签中）：优化线束下料与折叠桨选配", "rev_drone_01_r3", 1, "2026-12-20T06:00:00Z", 0, ""),
      ("rev_drone_pro_r2", "hdr_drone_pro_sz", "R2", 2, "EBOM", "effective", 2, "SET", "2026-01-01", "2027-12-31", "{\"frozen\":true,\"revision\":\"R2\"}", "工业巡检双层碳板加强版", "", 1, "2025-12-18T10:00:00Z", 1, "2026-01-01T00:00:00Z"),
      ("rev_gimbal_r1", "hdr_gimbal_sz", "R1", 1, "MBOM", "effective", 2, "SET", "2026-01-01", "2027-12-31", "{\"frozen\":true,\"revision\":\"R1\"}", "三轴云台碳板快拆底座首发量产", "", 1, "2025-12-20T08:00:00Z", 1, "2026-01-01T00:00:00Z"),
      ("rev_arm_r1", "hdr_arm_sz", "R1", 1, "MBOM", "effective", 2, "PCS", "2026-01-01", "2027-12-31", "{\"frozen\":true,\"revision\":\"R1\"}", "16mm 碳纤折叠机臂子总成首发", "", 1, "2025-12-15T08:00:00Z", 1, "2026-01-01T00:00:00Z"),
    ]
    for r in revs_seed {
      let s = prepare_stmt(self.conn, rev_sql)
      bind_str(s, 1, r.0)
      bind_str(s, 2, r.1)
      bind_str(s, 3, r.2)
      bind_int(s, 4, r.3)
      bind_str(s, 5, r.4)
      bind_str(s, 6, r.5)
      bind_int(s, 7, r.6)
      bind_str(s, 8, r.7)
      bind_str(s, 9, r.8)
      bind_str(s, 10, r.9)
      bind_str(s, 11, r.10)
      bind_str(s, 12, r.11)
      bind_str(s, 13, r.12)
      bind_int(s, 14, r.13)
      bind_str(s, 15, r.14)
      bind_int(s, 16, r.15)
      bind_str(s, 17, r.16)
      bind_str(s, 18, now)
      bind_str(s, 19, now)
      step_and_finalize(s)
    }

    // 6. Alternative Groups
    let alt_sql = "INSERT INTO alternative_groups (id, bom_revision_id, group_code, group_name, strategy, notes) VALUES (?, ?, ?, ?, ?, ?)"
    let alt_seed : Array[(String, String, String, String, String, String)] = [
      ("alt_r3_m3", "rev_drone_01_r3", "M3-SS304/M3-TI", "M3紧固螺钉主替料组", "priority", "默认使用 304 不锈钢，减重批次可切 TC4 钛合金"),
      ("alt_r4_m3", "rev_drone_01_r4", "M3-SS304/M3-TI", "M3紧固螺钉主替料组", "priority", "沿用 R3 替代策略"),
    ]
    for ag in alt_seed {
      let s = prepare_stmt(self.conn, alt_sql)
      bind_str(s, 1, ag.0)
      bind_str(s, 2, ag.1)
      bind_str(s, 3, ag.2)
      bind_str(s, 4, ag.3)
      bind_str(s, 5, ag.4)
      bind_str(s, 6, ag.5)
      step_and_finalize(s)
    }

    // 7. BOM Lines
    let line_sql = "INSERT INTO bom_lines (id, bom_revision_id, parent_line_id, line_no, sort_order, component_item_id, uom_code, qty_num, qty_den, fixed_scrap_num, fixed_scrap_den, scrap_rate_bps, tier_scrap_json, rounding_mode, reference_designator, line_kind, alt_group_code, is_primary_alt, alt_priority, feature_group, feature_option, is_default_option, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"

    let lines_seed : Array[(String, String, String, Int32, Int32, String, String, Int64, Int64, Int64, Int64, Int64, String, String, String, String, String, Bool, Int32, String, String, Bool, String)] = [
      // P-DRONE-01 R3 (effective hero seed)
      ("ln_r3_10", "rev_drone_01_r3", "", 10, 10, "item_a100_cf", "PCS", 1L, 1L, 0L, 1L, 200L, "[]", "exact", "F-MAIN-01", "standard", "", true, 1, "", "", true, "中心承力碳板，2%工艺损耗"),
      ("ln_r3_20", "rev_drone_01_r3", "", 20, 20, "item_m3_screw", "PCS", 24L, 1L, 0L, 1L, 200L, "[{\"minQty\":5000,\"rateBps\":150}]", "exact", "S1-S24", "standard", "", true, 1, "", "", true, "整机主结构紧固螺钉，24颗/套，2%固定比例损耗"),
      ("ln_r3_30", "rev_drone_01_r3", "", 30, 30, "item_m3_ss304", "PCS", 12L, 1L, 0L, 1L, 200L, "[]", "exact", "A1-A12", "standard", "M3-SS304/M3-TI", true, 1, "", "", true, "机臂锁定紧固件（替代组主料）"),
      ("ln_r3_31", "rev_drone_01_r3", "", 31, 31, "item_m3_ti", "PCS", 12L, 1L, 0L, 1L, 200L, "[]", "exact", "A1-A12", "standard", "M3-SS304/M3-TI", false, 2, "", "", true, "机臂锁定轻量化替代料（减重 18g）"),
      ("ln_r3_40", "rev_drone_01_r3", "", 40, 40, "item_sa_arm", "PCS", 4L, 1L, 0L, 1L, 0L, "[]", "exact", "ARM1-ARM4", "standard", "", true, 1, "", "", true, "四旋翼折叠机臂子总成（向下穿透展开）"),
      ("ln_r3_50", "rev_drone_01_r3", "", 50, 50, "item_wire_16awg", "M", 1L, 3L, 0L, 1L, 0L, "[]", "exact", "W-PWR-01", "standard", "", true, 1, "", "", true, "主供电母线，每套精确 1/3 米（保留精确分数防浮点漂移）"),
      ("ln_r3_60", "rev_drone_01_r3", "", 60, 60, "item_epoxy", "KG", 1L, 200L, 0L, 1L, 0L, "[]", "exact", "ADH-01", "standard", "", true, 1, "", "", true, "结构胶 1/200 KG = 5 G/套（验证 KG->G 单位换算）"),
      ("ln_r3_70", "rev_drone_01_r3", "", 70, 70, "item_prop_cf", "SET", 1L, 1L, 0L, 1L, 0L, "[]", "exact", "P1-P4", "optional", "", true, 1, "PROP-KIT", "CARBON-15", true, "标配 15 寸碳纤静音桨"),
      ("ln_r3_71", "rev_drone_01_r3", "", 71, 71, "item_prop_fold", "SET", 1L, 1L, 0L, 1L, 0L, "[]", "exact", "P1-P4", "optional", "", true, 1, "PROP-KIT", "FOLD-15", false, "可选配 15 寸便携折叠桨（与碳纤桨互斥）"),

      // P-DRONE-01 R2 (superseded)
      ("ln_r2_10", "rev_drone_01_r2", "", 10, 10, "item_a100_cf", "PCS", 1L, 1L, 0L, 1L, 300L, "[]", "exact", "F-MAIN-01", "standard", "", true, 1, "", "", true, "旧版 3% 损耗"),
      ("ln_r2_20", "rev_drone_01_r2", "", 20, 20, "item_m3_screw", "PCS", 28L, 1L, 0L, 1L, 300L, "[]", "exact", "S1-S28", "standard", "", true, 1, "", "", true, "旧版 28 颗螺钉"),

      // P-DRONE-01 R4 (reviewing draft with partial sign-off)
      ("ln_r4_10", "rev_drone_01_r4", "", 10, 10, "item_a100_cf", "PCS", 1L, 1L, 0L, 1L, 150L, "[]", "exact", "F-MAIN-01", "standard", "", true, 1, "", "", true, "工艺改进降至 1.5% 损耗"),
      ("ln_r4_20", "rev_drone_01_r4", "", 20, 20, "item_m3_screw", "PCS", 20L, 1L, 0L, 1L, 200L, "[]", "exact", "S1-S20", "standard", "", true, 1, "", "", true, "一体压铸减少 4 颗螺钉"),
      ("ln_r4_30", "rev_drone_01_r4", "", 30, 30, "item_m3_ss304", "PCS", 12L, 1L, 0L, 1L, 200L, "[]", "exact", "A1-A12", "standard", "M3-SS304/M3-TI", true, 1, "", "", true, "主料"),
      ("ln_r4_31", "rev_drone_01_r4", "", 31, 31, "item_m3_ti", "PCS", 12L, 1L, 0L, 1L, 200L, "[]", "exact", "A1-A12", "standard", "M3-SS304/M3-TI", false, 2, "", "", true, "轻量化替代料"),

      // SA-ARM-01 R1 (subassembly child lines)
      ("ln_arm_10", "rev_arm_r1", "", 10, 10, "item_tube_cf", "PCS", 1L, 1L, 0L, 1L, 100L, "[]", "exact", "T1", "standard", "", true, 1, "", "", true, "机臂碳管，1% 切割损耗"),
      ("ln_arm_20", "rev_arm_r1", "", 20, 20, "item_alu_clamp", "PCS", 2L, 1L, 0L, 1L, 0L, "[]", "exact", "C1-C2", "standard", "", true, 1, "", "", true, "两端铝合金折叠管夹"),
      ("ln_arm_30", "rev_arm_r1", "", 30, 30, "item_ph_kit", "SET", 1L, 1L, 0L, 1L, 0L, "[]", "exact", "KIT-1", "phantom", "", true, 1, "", "", true, "虚拟紧固包（展开透明穿透）"),
      ("ln_arm_31", "rev_arm_r1", "ln_arm_30", 31, 31, "item_epoxy", "G", 2L, 1L, 0L, 1L, 0L, "[]", "exact", "GLUE-1", "standard", "", true, 1, "", "", true, "虚拟包内子件：管夹点胶 2g"),

      // P-DRONE-PRO R2 (uses A100-碳板 -> Parent #2)
      ("ln_pro_10", "rev_drone_pro_r2", "", 10, 10, "item_a100_cf", "PCS", 2L, 1L, 0L, 1L, 200L, "[]", "exact", "F-TOP/BOT", "standard", "", true, 1, "", "", true, "上下双层碳纤维承力板"),
      ("ln_pro_20", "rev_drone_pro_r2", "", 20, 20, "item_sa_arm", "PCS", 6L, 1L, 0L, 1L, 0L, "[]", "exact", "ARM1-ARM6", "standard", "", true, 1, "", "", true, "六旋翼碳纤机臂"),
      ("ln_pro_30", "rev_drone_pro_r2", "", 30, 30, "item_m3_screw", "PCS", 36L, 1L, 0L, 1L, 200L, "[]", "exact", "S1-S36", "standard", "", true, 1, "", "", true, "巡检机架紧固螺钉"),

      // SA-GIMBAL-01 R1 (uses A100-碳板 -> Parent #3)
      ("ln_gmb_10", "rev_gimbal_r1", "", 10, 10, "item_a100_cf", "PCS", 1L, 2L, 0L, 1L, 200L, "[]", "exact", "G-PLATE", "standard", "", true, 1, "", "", true, "半块碳板套裁云台上下板"),
      ("ln_gmb_20", "rev_gimbal_r1", "", 20, 20, "item_damper_ball", "PCS", 4L, 1L, 0L, 1L, 0L, "[]", "exact", "D1-D4", "standard", "", true, 1, "", "", true, "四点硅胶减震球"),
    ]
    for ln in lines_seed {
      let s = prepare_stmt(self.conn, line_sql)
      bind_str(s, 1, ln.0)
      bind_str(s, 2, ln.1)
      bind_str(s, 3, ln.2)
      bind_int(s, 4, ln.3)
      bind_int(s, 5, ln.4)
      bind_str(s, 6, ln.5)
      bind_str(s, 7, ln.6)
      bind_i64(s, 8, ln.7)
      bind_i64(s, 9, ln.8)
      bind_i64(s, 10, ln.9)
      bind_i64(s, 11, ln.10)
      bind_i64(s, 12, ln.11)
      bind_str(s, 13, ln.12)
      bind_str(s, 14, ln.13)
      bind_str(s, 15, ln.14)
      bind_str(s, 16, ln.15)
      bind_str(s, 17, ln.16)
      bind_bool(s, 18, ln.17)
      bind_int(s, 19, ln.18)
      bind_str(s, 20, ln.19)
      bind_str(s, 21, ln.20)
      bind_bool(s, 22, ln.21)
      bind_str(s, 23, ln.22)
      bind_str(s, 24, now)
      bind_str(s, 25, now)
      step_and_finalize(s)
    }

    // 8. Approvals (R3 fully signed; R4 in reviewing with quality approved)
    let appr_sql = "INSERT INTO approvals (id, bom_revision_id, role, approver_user_id, approver_name, status, comment, decided_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    let apprs_seed : Array[(String, String, String, Int32, String, String, String, String)] = [
      ("ap_r3_q", "rev_drone_01_r3", "quality", 1, "林敏（质量）", "approved", "碳板疲劳与紧固件防松扭矩验证通过", "2026-03-25T10:12:00Z"),
      ("ap_r3_m", "rev_drone_01_r3", "manufacturing", 1, "陈工（制造）", "approved", "深圳一厂产线工装与 2% 损耗率已确认", "2026-03-26T14:20:00Z"),
      ("ap_r3_c", "rev_drone_01_r3", "cost", 1, "周会计（成本）", "approved", "标准 BOM 成本与替代料价差核算完毕", "2026-03-27T09:05:00Z"),
      ("ap_r4_q", "rev_drone_01_r4", "quality", 1, "林敏（质量）", "approved", "R4 减重结构跌落测试通过", "2026-12-22T08:30:00Z"),
      ("ap_r4_m", "rev_drone_01_r4", "manufacturing", 0, "", "pending", "", ""),
      ("ap_r4_c", "rev_drone_01_r4", "cost", 0, "", "pending", "", ""),
    ]
    for ap in apprs_seed {
      let s = prepare_stmt(self.conn, appr_sql)
      bind_str(s, 1, ap.0)
      bind_str(s, 2, ap.1)
      bind_str(s, 3, ap.2)
      bind_int(s, 4, ap.3)
      bind_str(s, 5, ap.4)
      bind_str(s, 6, ap.5)
      bind_str(s, 7, ap.6)
      bind_str(s, 8, ap.7)
      bind_str(s, 9, now)
      step_and_finalize(s)
    }

    // 9. Effectivity Records
    let eff_sql = "INSERT INTO effectivity (id, bom_header_id, bom_revision_id, factory_id, effective_from, effective_to, activated_by, activated_at, superseded_at, superseded_by_revision_id) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)"
    let effs_seed : Array[(String, String, String, String, String, String, String, String, String)] = [
      ("eff_r2", "hdr_drone_01_sz", "rev_drone_01_r2", "FAC-SZ-01", "2025-07-01", "2026-03-31", "2025-07-01T00:00:00Z", "2026-04-01T00:00:00Z", "rev_drone_01_r3"),
      ("eff_r3", "hdr_drone_01_sz", "rev_drone_01_r3", "FAC-SZ-01", "2026-04-01", "2027-12-31", "2026-04-01T00:00:00Z", "", ""),
      ("eff_pro_r2", "hdr_drone_pro_sz", "rev_drone_pro_r2", "FAC-SZ-01", "2026-01-01", "2027-12-31", "2026-01-01T00:00:00Z", "", ""),
      ("eff_gmb_r1", "hdr_gimbal_sz", "rev_gimbal_r1", "FAC-SZ-01", "2026-01-01", "2027-12-31", "2026-01-01T00:00:00Z", "", ""),
      ("eff_arm_r1", "hdr_arm_sz", "rev_arm_r1", "FAC-SZ-01", "2026-01-01", "2027-12-31", "2026-01-01T00:00:00Z", "", ""),
    ]
    for ef in effs_seed {
      let s = prepare_stmt(self.conn, eff_sql)
      bind_str(s, 1, ef.0)
      bind_str(s, 2, ef.1)
      bind_str(s, 3, ef.2)
      bind_str(s, 4, ef.3)
      bind_str(s, 5, ef.4)
      bind_str(s, 6, ef.5)
      bind_str(s, 7, ef.6)
      bind_str(s, 8, ef.7)
      bind_str(s, 9, ef.8)
      step_and_finalize(s)
    }

    // 10. Work Order Contract References (for where-used impact analysis)
    let wo_sql = "INSERT INTO work_order_refs (id, order_no, product_id, factory_id, planned_qty, planned_date, status, source_system, external_id, external_version, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    let wos_seed : Array[(String, String, String, String, Int64, String, String, String, String, String, String)] = [
      ("wo_sz_01", "WO-SZ-260501", "item_p_drone_01", "FAC-SZ-01", 100L, "2026-05-05", "released", "shopfloor", "SF-WO-260501", "v2", "深圳一厂 5 月首批 100 套无人机机架排产"),
      ("wo_sz_02", "WO-SZ-260508", "item_p_drone_pro", "FAC-SZ-01", 40L, "2026-05-12", "planned", "shopfloor", "SF-WO-260508", "v1", "电力巡检大客户 40 套工业机架工单"),
      ("wo_sz_03", "WO-SZ-260515", "item_sa_gimbal", "FAC-SZ-01", 120L, "2026-05-18", "planned", "shopfloor", "SF-WO-260515", "v1", "三轴云台减震支架备品备件工单"),
    ]
    for wo in wos_seed {
      let s = prepare_stmt(self.conn, wo_sql)
      bind_str(s, 1, wo.0)
      bind_str(s, 2, wo.1)
      bind_str(s, 3, wo.2)
      bind_str(s, 4, wo.3)
      bind_i64(s, 5, wo.4)
      bind_str(s, 6, wo.5)
      bind_str(s, 7, wo.6)
      bind_str(s, 8, wo.7)
      bind_str(s, 9, wo.8)
      bind_str(s, 10, wo.9)
      bind_str(s, 11, wo.10)
      step_and_finalize(s)
    }

    // 11. Initial Audit Events & Outbox sample
    let ev_sql = "INSERT INTO bom_events (id, bom_revision_id, bom_header_id, entity_type, entity_id, event_type, actor_user_id, actor_name, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, '系统初始化', ?, ?)"
    let evs_seed : Array[(String, String, String, String, String, String, String, String)] = [
      ("evt_seed_1", "rev_drone_01_r3", "hdr_drone_01_sz", "bom_revision", "rev_drone_01_r3", "revision_activated", "{\"revisionCode\":\"R3\",\"factoryId\":\"FAC-SZ-01\",\"superseded\":\"rev_drone_01_r2\"}", "2026-04-01T00:00:00Z"),
      ("evt_seed_2", "rev_drone_01_r4", "hdr_drone_01_sz", "bom_revision", "rev_drone_01_r4", "revision_submitted", "{\"revisionCode\":\"R4\",\"reviewers\":[\"quality\",\"manufacturing\",\"cost\"]}", "2026-12-20T06:00:00Z"),
      ("evt_seed_3", "rev_drone_01_r4", "hdr_drone_01_sz", "approval", "ap_r4_q", "approval_approved", "{\"role\":\"quality\",\"comment\":\"R4 减重结构跌落测试通过\"}", "2026-12-22T08:30:00Z"),
    ]
    for ev in evs_seed {
      let s = prepare_stmt(self.conn, ev_sql)
      bind_str(s, 1, ev.0)
      bind_str(s, 2, ev.1)
      bind_str(s, 3, ev.2)
      bind_str(s, 4, ev.3)
      bind_str(s, 5, ev.4)
      bind_str(s, 6, ev.5)
      bind_str(s, 7, ev.6)
      bind_str(s, 8, ev.7)
      step_and_finalize(s)
    }

    let ob_sql = "INSERT INTO outbox_events (id, topic, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    let ob = prepare_stmt(self.conn, ob_sql)
    bind_str(ob, 1, "outbox_seed_1")
    bind_str(ob, 2, "bom.revision.effective")
    bind_str(ob, 3, "rev_drone_01_r3")
    bind_str(ob, 4, "{\"productCode\":\"P-DRONE-01\",\"revisionCode\":\"R3\",\"factoryId\":\"FAC-SZ-01\"}")
    bind_str(ob, 5, "sent")
    bind_int(ob, 6, 1)
    bind_str(ob, 7, "")
    bind_str(ob, 8, "2026-04-01T00:00:01Z")
    bind_str(ob, 9, "2026-04-01T00:00:02Z")
    step_and_finalize(ob)

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}
