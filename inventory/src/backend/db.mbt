///|
/// SQLite WAL persistence layer for DooTask Inventory & Warehouse.
/// Handles multi-warehouse stock, moving weighted average costing,
/// BEGIN IMMEDIATE anti-oversell locks, atomic transfers, stocktake balancing,
/// immutable ledger, partners, dashboard analytics, and idempotent demo seeding.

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
        raise @plugin_kit.Internal(
          "SQL prepare failed: \{@debug.to_string(e)}",
        )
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
            raise @plugin_kit.Internal(
              "SQL exec failed: \{@debug.to_string(e)}",
            )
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
    e =>
      raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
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
fn finalize_quiet(stmt : @sqlite3.Statement) -> Unit {
  stmt.finalize() catch { _ => () }
}

///|
fn step_checked(stmt : @sqlite3.Statement) -> Bool raise @plugin_kit.ApiFail {
  stmt.step() catch {
    e => raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
  }
}

///|
fn rollback_quiet(conn : @sqlite3.Connection) -> Unit {
  exec_sql(conn, "ROLLBACK;") catch { _ => () }
}

///|
pub fn Store::open(
  db_path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  let store : Store = { conn, }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL;\nPRAGMA foreign_keys = ON;\nPRAGMA busy_timeout = 5000;",
  )
  store.migrate()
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
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS warehouses (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  location TEXT NOT NULL DEFAULT '',
    #|  manager_id INTEGER NOT NULL DEFAULT 0,
    #|  manager_name TEXT NOT NULL DEFAULT '',
    #|  remark TEXT NOT NULL DEFAULT '',
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_warehouses_code_uniq ON warehouses(UPPER(TRIM(code)));
    #|
    #|CREATE TABLE IF NOT EXISTS partners (
    #|  id TEXT PRIMARY KEY,
    #|  partner_type TEXT NOT NULL DEFAULT 'supplier',
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  contact_name TEXT NOT NULL DEFAULT '',
    #|  phone TEXT NOT NULL DEFAULT '',
    #|  email TEXT NOT NULL DEFAULT '',
    #|  payment_terms TEXT NOT NULL DEFAULT '',
    #|  address TEXT NOT NULL DEFAULT '',
    #|  remark TEXT NOT NULL DEFAULT '',
    #|  total_trade_amount REAL NOT NULL DEFAULT 0,
    #|  order_count INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_partners_code_uniq ON partners(UPPER(TRIM(code)));
    #|
    #|CREATE TABLE IF NOT EXISTS skus (
    #|  id TEXT PRIMARY KEY,
    #|  sku_code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  spec TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT '未分类',
    #|  unit TEXT NOT NULL DEFAULT '件',
    #|  min_stock REAL NOT NULL DEFAULT 0,
    #|  max_stock REAL NOT NULL DEFAULT 0,
    #|  ref_purchase_price REAL NOT NULL DEFAULT 0,
    #|  ref_sale_price REAL NOT NULL DEFAULT 0,
    #|  avg_cost REAL NOT NULL DEFAULT 0,
    #|  barcode TEXT NOT NULL DEFAULT '',
    #|  remark TEXT NOT NULL DEFAULT '',
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_skus_code_uniq ON skus(UPPER(TRIM(sku_code)));
    #|
    #|CREATE TABLE IF NOT EXISTS warehouse_stocks (
    #|  sku_id TEXT NOT NULL,
    #|  warehouse_id TEXT NOT NULL,
    #|  quantity REAL NOT NULL DEFAULT 0,
    #|  updated_at INTEGER NOT NULL,
    #|  PRIMARY KEY (sku_id, warehouse_id),
    #|  FOREIGN KEY (sku_id) REFERENCES skus(id) ON DELETE CASCADE,
    #|  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE CASCADE
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS stock_orders (
    #|  id TEXT PRIMARY KEY,
    #|  order_no TEXT NOT NULL UNIQUE,
    #|  order_type TEXT NOT NULL,
    #|  warehouse_id TEXT NOT NULL,
    #|  warehouse_name TEXT NOT NULL DEFAULT '',
    #|  target_warehouse_id TEXT NOT NULL DEFAULT '',
    #|  target_warehouse_name TEXT NOT NULL DEFAULT '',
    #|  partner_id TEXT NOT NULL DEFAULT '',
    #|  partner_name TEXT NOT NULL DEFAULT '',
    #|  recipient_id INTEGER NOT NULL DEFAULT 0,
    #|  recipient_name TEXT NOT NULL DEFAULT '',
    #|  operator_id INTEGER NOT NULL DEFAULT 0,
    #|  operator_name TEXT NOT NULL DEFAULT '',
    #|  biz_date TEXT NOT NULL,
    #|  total_qty REAL NOT NULL DEFAULT 0,
    #|  total_amount REAL NOT NULL DEFAULT 0,
    #|  total_cost REAL NOT NULL DEFAULT 0,
    #|  total_profit REAL NOT NULL DEFAULT 0,
    #|  profit_margin REAL NOT NULL DEFAULT 0,
    #|  item_count INTEGER NOT NULL DEFAULT 0,
    #|  remark TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_stock_orders_type_date ON stock_orders(order_type, biz_date DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS stock_order_items (
    #|  id TEXT PRIMARY KEY,
    #|  order_id TEXT NOT NULL,
    #|  sku_id TEXT NOT NULL,
    #|  sku_code TEXT NOT NULL,
    #|  sku_name TEXT NOT NULL,
    #|  unit TEXT NOT NULL DEFAULT '件',
    #|  quantity REAL NOT NULL DEFAULT 0,
    #|  system_qty REAL NOT NULL DEFAULT 0,
    #|  actual_qty REAL NOT NULL DEFAULT 0,
    #|  diff_qty REAL NOT NULL DEFAULT 0,
    #|  unit_price REAL NOT NULL DEFAULT 0,
    #|  cost_price REAL NOT NULL DEFAULT 0,
    #|  line_amount REAL NOT NULL DEFAULT 0,
    #|  line_cost REAL NOT NULL DEFAULT 0,
    #|  line_profit REAL NOT NULL DEFAULT 0,
    #|  remark TEXT NOT NULL DEFAULT '',
    #|  FOREIGN KEY (order_id) REFERENCES stock_orders(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_stock_order_items_order ON stock_order_items(order_id);
    #|
    #|CREATE TABLE IF NOT EXISTS stock_ledger (
    #|  id TEXT PRIMARY KEY,
    #|  order_id TEXT NOT NULL,
    #|  order_no TEXT NOT NULL,
    #|  order_type TEXT NOT NULL,
    #|  sku_id TEXT NOT NULL,
    #|  sku_code TEXT NOT NULL,
    #|  sku_name TEXT NOT NULL,
    #|  unit TEXT NOT NULL DEFAULT '件',
    #|  warehouse_id TEXT NOT NULL,
    #|  warehouse_name TEXT NOT NULL DEFAULT '',
    #|  before_qty REAL NOT NULL DEFAULT 0,
    #|  delta_qty REAL NOT NULL DEFAULT 0,
    #|  after_qty REAL NOT NULL DEFAULT 0,
    #|  unit_cost REAL NOT NULL DEFAULT 0,
    #|  unit_price REAL NOT NULL DEFAULT 0,
    #|  amount REAL NOT NULL DEFAULT 0,
    #|  profit REAL NOT NULL DEFAULT 0,
    #|  partner_name TEXT NOT NULL DEFAULT '',
    #|  operator_id INTEGER NOT NULL DEFAULT 0,
    #|  operator_name TEXT NOT NULL DEFAULT '',
    #|  biz_date TEXT NOT NULL,
    #|  remark TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_stock_ledger_sku ON stock_ledger(sku_id, created_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_stock_ledger_wh ON stock_ledger(warehouse_id, created_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_stock_ledger_date ON stock_ledger(biz_date DESC, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS app_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL DEFAULT '',
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS alert_logs (
    #|  id TEXT PRIMARY KEY,
    #|  dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  sku_count INTEGER NOT NULL DEFAULT 0,
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  triggered_by INTEGER NOT NULL DEFAULT 0,
    #|  triggered_by_name TEXT NOT NULL DEFAULT '',
    #|  sent_ok INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_alert_logs_created ON alert_logs(created_at DESC);
  exec_sql(self.conn, schema)
}

///|
fn Store::count_table(
  self : Store,
  table : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM \{table};")
  defer finalize_quiet(stmt)
  if step_checked(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
/// Idempotent demo dataset:
/// - 3 warehouses (总部主仓, 华东分仓, 行政办公耗材仓)
/// - 3 suppliers + 2 customers
/// - 8 realistic SKUs across 5 categories (with 2 SKUs triggering low-stock alert)
/// - 10 complete orders (4 purchase_in, 3 sale_out, 2 transfer, 1 stocktake) + full ledger
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("warehouses") > 0 || self.count_table("skus") > 0 {
    return
  }
  let now = @plugin_kit.now_ms()
  let d16 = date_days_ago_ms(now, 16)
  let d14 = date_days_ago_ms(now, 14)
  let d11 = date_days_ago_ms(now, 11)
  let d8 = date_days_ago_ms(now, 8)
  let d6 = date_days_ago_ms(now, 6)
  let d5 = date_days_ago_ms(now, 5)
  let d4 = date_days_ago_ms(now, 4)
  let d3 = date_days_ago_ms(now, 3)
  let d2 = date_days_ago_ms(now, 2)
  let d1 = date_days_ago_ms(now, 1)

  let seed_user : AuthUser = {
    userid: 1,
    nickname: "系统仓管",
    email: "",
    avatar: "",
    is_admin: true,
    token: "",
  }

  // 1. 3 Warehouses
  let _ = self.create_warehouse(
    "wh_hq",
    {
      code: "WH-HQ",
      name: "总部主仓",
      location: "上海浦东张江园区 A 座 1F",
      manager_id: 1,
      manager_name: "陈志远",
      remark: "集团核心成品与电子设备总仓",
    },
    created_at=now - 20L * MS_PER_DAY,
  )
  let _ = self.create_warehouse(
    "wh_east",
    {
      code: "WH-EAST",
      name: "华东分仓",
      location: "苏州工业园区物流中心 B3 栋",
      manager_id: 1,
      manager_name: "林晓峰",
      remark: "华东区域客户快速发货分拨仓",
    },
    created_at=now - 20L * MS_PER_DAY,
  )
  let _ = self.create_warehouse(
    "wh_office",
    {
      code: "WH-OFFICE",
      name: "行政办公耗材仓",
      location: "总部办公楼 12F 行政库房",
      manager_id: 1,
      manager_name: "苏婉清",
      remark: "日常文印纸张、硒鼓与工位配件领用仓",
    },
    created_at=now - 20L * MS_PER_DAY,
  )

  // 2. 3 Suppliers + 2 Customers
  let _ = self.create_partner(
    "sup_001",
    {
      partner_type: "supplier",
      code: "SUP-001",
      name: "深圳智联电子供应链有限公司",
      contact_name: "张明辉",
      phone: "138-0755-8821",
      email: "sales@zhilian-elec.example",
      payment_terms: "月结 30 天",
      address: "深圳市南山区科技园南区 8 号",
      remark: "核心 IT 硬件及商用外设一级代理",
    },
    created_at=now - 19L * MS_PER_DAY,
  )
  let _ = self.create_partner(
    "sup_002",
    {
      partner_type: "supplier",
      code: "SUP-002",
      name: "苏州晨光文仪商贸有限公司",
      contact_name: "李佳敏",
      phone: "139-0512-6610",
      email: "order@chenguang-sz.example",
      payment_terms: "月结 15 天",
      address: "苏州市工业园区现代大道 168 号",
      remark: "办公耗材与原装打印硒鼓协议供应商",
    },
    created_at=now - 19L * MS_PER_DAY,
  )
  let _ = self.create_partner(
    "sup_003",
    {
      partner_type: "supplier",
      code: "SUP-003",
      name: "上海极速包装与电源设备厂",
      contact_name: "王德顺",
      phone: "136-0218-9942",
      email: "biz@jisu-pack.example",
      payment_terms: "货到付款",
      address: "上海市松江区车墩工业区 21 号",
      remark: "UPS 备电及高强瓦楞物流纸箱直供厂",
    },
    created_at=now - 19L * MS_PER_DAY,
  )
  let _ = self.create_partner(
    "cus_001",
    {
      partner_type: "customer",
      code: "CUS-001",
      name: "杭州云帆科技有限公司",
      contact_name: "周宇轩",
      phone: "158-0571-3349",
      email: "procure@yunfan-tech.example",
      payment_terms: "现结",
      address: "杭州市余杭区未来科技城 5 期",
      remark: "华东重点企业集成采购客户",
    },
    created_at=now - 18L * MS_PER_DAY,
  )
  let _ = self.create_partner(
    "cus_002",
    {
      partner_type: "customer",
      code: "CUS-002",
      name: "南京星辰智造股份有限公司",
      contact_name: "赵静蕾",
      phone: "137-0258-7731",
      email: "supply@xingchen-mfg.example",
      payment_terms: "月结 30 天",
      address: "南京市江宁开发区将军大道 99 号",
      remark: "季度办公设备与备件集采客户",
    },
    created_at=now - 18L * MS_PER_DAY,
  )

  // 3. 8 Realistic SKUs across 5 categories
  let _ = self.create_sku(
    "sku_nb14",
    {
      sku_code: "SKU-NB-14",
      name: "商用轻薄笔记本 14寸",
      spec: "i7 / 16GB / 512GB NVMe",
      category: "电子设备",
      unit: "台",
      min_stock: 5.0,
      max_stock: 30.0,
      ref_purchase_price: 4600.0,
      ref_sale_price: 5899.0,
      barcode: "6901002026014",
      remark: "研发与管理岗标准配机",
    },
    created_at=now - 18L * MS_PER_DAY,
  )
  let _ = self.create_sku(
    "sku_mon27",
    {
      sku_code: "SKU-MON-27",
      name: "27寸 4K IPS 护眼显示器",
      spec: "Type-C 65W 反向供电 / 99% sRGB",
      category: "电子设备",
      unit: "台",
      min_stock: 6.0,
      max_stock: 25.0,
      ref_purchase_price: 1650.0,
      ref_sale_price: 2299.0,
      barcode: "6901002026027",
      remark: "设计及研发双屏套装主力型号",
    },
    created_at=now - 18L * MS_PER_DAY,
  )
  let _ = self.create_sku(
    "sku_kbmech",
    {
      sku_code: "SKU-KB-MECH",
      name: "无线静音机械键盘",
      spec: "三模蓝牙 2.4G / 87键静音红轴",
      category: "网络配件",
      unit: "把",
      min_stock: 15.0,
      max_stock: 80.0,
      ref_purchase_price: 210.0,
      ref_sale_price: 329.0,
      barcode: "6901002026087",
      remark: "高频领用外设，低于 15 把需及时补货",
    },
    created_at=now - 18L * MS_PER_DAY,
  )
  let _ = self.create_sku(
    "sku_dockc",
    {
      sku_code: "SKU-DOCK-C",
      name: "Type-C 十合一扩展坞",
      spec: "4K HDMI / 千兆网口 / PD100W",
      category: "网络配件",
      unit: "个",
      min_stock: 12.0,
      max_stock: 60.0,
      ref_purchase_price: 135.0,
      ref_sale_price: 219.0,
      barcode: "6901002026101",
      remark: "笔记本标配扩展配件，低于 12 个触发补货",
    },
    created_at=now - 18L * MS_PER_DAY,
  )
  let _ = self.create_sku(
    "sku_papera4",
    {
      sku_code: "SKU-PAPER-A4",
      name: "80g 高白 A4 复印纸",
      spec: "500张/包 × 5包/箱",
      category: "办公耗材",
      unit: "箱",
      min_stock: 20.0,
      max_stock: 120.0,
      ref_purchase_price: 98.0,
      ref_sale_price: 138.0,
      barcode: "6901002026204",
      remark: "行政日常文印消耗品",
    },
    created_at=now - 18L * MS_PER_DAY,
  )
  let _ = self.create_sku(
    "sku_tonerbk",
    {
      sku_code: "SKU-TONER-BK",
      name: "激光打印机原装黑色硒鼓",
      spec: "高容版 6000 页",
      category: "办公耗材",
      unit: "支",
      min_stock: 8.0,
      max_stock: 40.0,
      ref_purchase_price: 280.0,
      ref_sale_price: 420.0,
      barcode: "6901002026288",
      remark: "适配行政部 M405 系列激光打印机",
    },
    created_at=now - 18L * MS_PER_DAY,
  )
  let _ = self.create_sku(
    "sku_ups1k",
    {
      sku_code: "SKU-UPS-1K",
      name: "1000VA 在线式不间断电源 UPS",
      spec: "纯正弦波 / 机架塔式两用",
      category: "工业备件",
      unit: "台",
      min_stock: 3.0,
      max_stock: 15.0,
      ref_purchase_price: 1180.0,
      ref_sale_price: 1680.0,
      barcode: "6901002026310",
      remark: "机房与测试台稳压备电设备",
    },
    created_at=now - 18L * MS_PER_DAY,
  )
  let _ = self.create_sku(
    "sku_boxl",
    {
      sku_code: "SKU-BOX-L",
      name: "加厚五层瓦楞物流纸箱",
      spec: "50×40×30cm / 特硬 K=K",
      category: "包装物料",
      unit: "个",
      min_stock: 100.0,
      max_stock: 800.0,
      ref_purchase_price: 4.8,
      ref_sale_price: 8.5,
      barcode: "6901002026500",
      remark: "设备外发打包专用防震纸箱",
    },
    created_at=now - 18L * MS_PER_DAY,
  )

  // 4. 10 Complete Orders (4 purchase_in, 3 sale_out, 2 transfer, 1 stocktake)
  // Order 1: Purchase In — 电子设备 & 网络配件首批入库（总部主仓）
  let _ = self.create_order(
    "ord_seed_01",
    "PO-202612-0001",
    {
      order_type: "purchase_in",
      warehouse_id: "wh_hq",
      target_warehouse_id: "",
      partner_id: "sup_001",
      recipient_id: 0,
      recipient_name: "",
      biz_date: d16,
      remark: "Q4 首批电子设备与外设集采入库",
      items: [
        { sku_id: "sku_nb14", quantity: 14.0, actual_qty: 0.0, unit_price: 4550.0, remark: "首批协议价" },
        { sku_id: "sku_mon27", quantity: 16.0, actual_qty: 0.0, unit_price: 1620.0, remark: "" },
        { sku_id: "sku_kbmech", quantity: 24.0, actual_qty: 0.0, unit_price: 205.0, remark: "" },
        { sku_id: "sku_dockc", quantity: 18.0, actual_qty: 0.0, unit_price: 132.0, remark: "" },
      ],
    },
    seed_user,
    created_at=now - 16L * MS_PER_DAY,
  )

  // Order 2: Purchase In — 办公耗材入库（行政办公耗材仓）
  let _ = self.create_order(
    "ord_seed_02",
    "PO-202612-0002",
    {
      order_type: "purchase_in",
      warehouse_id: "wh_office",
      target_warehouse_id: "",
      partner_id: "sup_002",
      recipient_id: 0,
      recipient_name: "",
      biz_date: d14,
      remark: "月度办公复印纸与原装硒鼓补货",
      items: [
        { sku_id: "sku_papera4", quantity: 55.0, actual_qty: 0.0, unit_price: 96.0, remark: "" },
        { sku_id: "sku_tonerbk", quantity: 18.0, actual_qty: 0.0, unit_price: 275.0, remark: "" },
      ],
    },
    seed_user,
    created_at=now - 14L * MS_PER_DAY,
  )

  // Order 3: Purchase In — 工业备件与包装物料入库（总部主仓）
  let _ = self.create_order(
    "ord_seed_03",
    "PO-202612-0003",
    {
      order_type: "purchase_in",
      warehouse_id: "wh_hq",
      target_warehouse_id: "",
      partner_id: "sup_003",
      recipient_id: 0,
      recipient_name: "",
      biz_date: d11,
      remark: "UPS 备电与发货纸箱入库",
      items: [
        { sku_id: "sku_ups1k", quantity: 8.0, actual_qty: 0.0, unit_price: 1180.0, remark: "" },
        { sku_id: "sku_boxl", quantity: 320.0, actual_qty: 0.0, unit_price: 4.8, remark: "" },
      ],
    },
    seed_user,
    created_at=now - 11L * MS_PER_DAY,
  )

  // Order 4: Purchase In — 二次补采（不同单价，演示移动加权平均成本自动重算！）
  let _ = self.create_order(
    "ord_seed_04",
    "PO-202612-0004",
    {
      order_type: "purchase_in",
      warehouse_id: "wh_hq",
      target_warehouse_id: "",
      partner_id: "sup_001",
      recipient_id: 0,
      recipient_name: "",
      biz_date: d8,
      remark: "笔记本与显示器二次补采，进价上浮自动重算移动加权均价",
      items: [
        { sku_id: "sku_nb14", quantity: 6.0, actual_qty: 0.0, unit_price: 4750.0, remark: "二批调价" },
        { sku_id: "sku_mon27", quantity: 4.0, actual_qty: 0.0, unit_price: 1720.0, remark: "" },
      ],
    },
    seed_user,
    created_at=now - 8L * MS_PER_DAY,
  )

  // Order 5: Transfer — 总部主仓 -> 华东分仓 备货调拨
  let _ = self.create_order(
    "ord_seed_05",
    "TR-202612-0005",
    {
      order_type: "transfer",
      warehouse_id: "wh_hq",
      target_warehouse_id: "wh_east",
      partner_id: "",
      recipient_id: 0,
      recipient_name: "",
      biz_date: d6,
      remark: "华东分仓季末备货调拨",
      items: [
        { sku_id: "sku_nb14", quantity: 6.0, actual_qty: 0.0, unit_price: 0.0, remark: "" },
        { sku_id: "sku_mon27", quantity: 8.0, actual_qty: 0.0, unit_price: 0.0, remark: "" },
        { sku_id: "sku_boxl", quantity: 100.0, actual_qty: 0.0, unit_price: 0.0, remark: "" },
      ],
    },
    seed_user,
    created_at=now - 6L * MS_PER_DAY,
  )

  // Order 6: Transfer — 总部主仓 -> 行政办公耗材仓 调拨外设
  let _ = self.create_order(
    "ord_seed_06",
    "TR-202612-0006",
    {
      order_type: "transfer",
      warehouse_id: "wh_hq",
      target_warehouse_id: "wh_office",
      partner_id: "",
      recipient_id: 0,
      recipient_name: "",
      biz_date: d5,
      remark: "调拨键鼠与扩展坞至行政仓供新员工领用",
      items: [
        { sku_id: "sku_kbmech", quantity: 10.0, actual_qty: 0.0, unit_price: 0.0, remark: "" },
        { sku_id: "sku_dockc", quantity: 8.0, actual_qty: 0.0, unit_price: 0.0, remark: "" },
      ],
    },
    seed_user,
    created_at=now - 5L * MS_PER_DAY,
  )

  // Order 7: Sale Out — 杭州云帆科技大单出库（华东分仓）
  let _ = self.create_order(
    "ord_seed_07",
    "SO-202612-0007",
    {
      order_type: "sale_out",
      warehouse_id: "wh_east",
      target_warehouse_id: "",
      partner_id: "cus_001",
      recipient_id: 0,
      recipient_name: "周宇轩",
      biz_date: d4,
      remark: "云帆科技研发中心工作站交付",
      items: [
        { sku_id: "sku_nb14", quantity: 4.0, actual_qty: 0.0, unit_price: 5899.0, remark: "" },
        { sku_id: "sku_mon27", quantity: 5.0, actual_qty: 0.0, unit_price: 2299.0, remark: "" },
        { sku_id: "sku_boxl", quantity: 30.0, actual_qty: 0.0, unit_price: 8.5, remark: "" },
      ],
    },
    seed_user,
    created_at=now - 4L * MS_PER_DAY,
  )

  // Order 8: Sale Out — 南京星辰智造采购出库（总部主仓，将 SKU-KB-MECH 与 SKU-DOCK-C 消耗至接近低库存）
  let _ = self.create_order(
    "ord_seed_08",
    "SO-202612-0008",
    {
      order_type: "sale_out",
      warehouse_id: "wh_hq",
      target_warehouse_id: "",
      partner_id: "cus_002",
      recipient_id: 0,
      recipient_name: "赵静蕾",
      biz_date: d3,
      remark: "星辰智造季度外设与备电集采发货",
      items: [
        { sku_id: "sku_nb14", quantity: 3.0, actual_qty: 0.0, unit_price: 5799.0, remark: "" },
        { sku_id: "sku_kbmech", quantity: 12.0, actual_qty: 0.0, unit_price: 329.0, remark: "" },
        { sku_id: "sku_dockc", quantity: 9.0, actual_qty: 0.0, unit_price: 219.0, remark: "" },
        { sku_id: "sku_ups1k", quantity: 2.0, actual_qty: 0.0, unit_price: 1680.0, remark: "" },
      ],
    },
    seed_user,
    created_at=now - 3L * MS_PER_DAY,
  )

  // Order 9: Sale/Issue Out — 行政仓内部领用出库（使 SKU-KB-MECH 降至 8 < 15，SKU-DOCK-C 降至 5 < 12，触发 2 个低库存预警！）
  let _ = self.create_order(
    "ord_seed_09",
    "SO-202612-0009",
    {
      order_type: "sale_out",
      warehouse_id: "wh_office",
      target_warehouse_id: "",
      partner_id: "",
      recipient_id: 1,
      recipient_name: "研发中心新人领用",
      biz_date: d2,
      remark: "新入职研发批次工位外设及办公耗材领用",
      items: [
        { sku_id: "sku_kbmech", quantity: 4.0, actual_qty: 0.0, unit_price: 310.0, remark: "内部领用结算" },
        { sku_id: "sku_dockc", quantity: 4.0, actual_qty: 0.0, unit_price: 205.0, remark: "内部领用结算" },
        { sku_id: "sku_papera4", quantity: 12.0, actual_qty: 0.0, unit_price: 130.0, remark: "" },
        { sku_id: "sku_tonerbk", quantity: 4.0, actual_qty: 0.0, unit_price: 390.0, remark: "" },
      ],
    },
    seed_user,
    created_at=now - 2L * MS_PER_DAY,
  )

  // Order 10: Stocktake — 行政办公耗材仓月末盘点（1 项盘盈 + 1 项盘亏自动平账）
  let _ = self.create_order(
    "ord_seed_10",
    "ST-202612-0010",
    {
      order_type: "stocktake",
      warehouse_id: "wh_office",
      target_warehouse_id: "",
      partner_id: "",
      recipient_id: 0,
      recipient_name: "",
      biz_date: d1,
      remark: "行政仓例行盘点平账（A4纸盘盈 2 箱，硒鼓破损盘亏 1 支）",
      items: [
        { sku_id: "sku_papera4", quantity: 0.0, actual_qty: 45.0, unit_price: 0.0, remark: "账面 43 实盘 45 盘盈" },
        { sku_id: "sku_tonerbk", quantity: 0.0, actual_qty: 13.0, unit_price: 0.0, remark: "账面 14 实盘 13 破损盘亏" },
      ],
    },
    seed_user,
    created_at=now - 1L * MS_PER_DAY,
  )
}

// ============================================================
// Settings & Admin Tracking
// ============================================================

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM app_settings WHERE key = ?1;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, key)
  if step_checked(stmt) {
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
    "INSERT INTO app_settings(key, value, updated_at) VALUES(?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  bind_int64(stmt, 3, @plugin_kit.now_ms())
  let _ = step_checked(stmt)
}

///|
pub fn Store::get_app_settings(
  self : Store,
  default_dialog_id : Int32,
) -> AppSettings raise @plugin_kit.ApiFail {
  let dialog_id = match self.get_setting("alert_dialog_id") {
    Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => default_dialog_id }
    None => default_dialog_id
  }
  let dialog_name = self.get_setting("alert_dialog_name").unwrap_or("")
  { alert_dialog_id: dialog_id, alert_dialog_name: dialog_name }
}

///|
pub fn Store::save_app_settings(
  self : Store,
  dialog_id : Int32,
  dialog_name : String,
) -> AppSettings raise @plugin_kit.ApiFail {
  let safe_name = validate_safe_text("告警群名称", dialog_name, max_len=120)
  self.set_setting("alert_dialog_id", dialog_id.to_string())
  self.set_setting("alert_dialog_name", safe_name)
  { alert_dialog_id: dialog_id, alert_dialog_name: safe_name }
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let current = self.get_known_admin_ids()
  if current.contains(userid) {
    return
  }
  current.push(userid)
  let joined = current.map(id => id.to_string()).join(",")
  self.set_setting("known_admin_ids", joined)
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  match self.get_setting("known_admin_ids") {
    Some(s) => @plugin_kit.parse_admin_ids(s)
    None => []
  }
}

///|
pub fn Store::get_bot_config(
  self : Store,
) -> BotConfig raise @plugin_kit.ApiFail {
  let raw = self.get_setting("bot_config").unwrap_or("")
  if raw == "" {
    return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  let parsed = @json.parse(raw) catch {
    _ => return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  match parsed {
    Object(m) => {
      let uid = json_int(m, "userid", 0)
      {
        userid: if uid > 0 { Some(uid) } else { None },
        token: json_str(m, "token", ""),
        name: json_str(m, "name", DEFAULT_BOT_NAME),
      }
    }
    _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let m : Map[String, Json] = Map([])
  match cfg.userid {
    Some(id) => m["userid"] = Json::number(id.to_double())
    None => m["userid"] = Json::null()
  }
  m["token"] = Json::string(cfg.token)
  m["name"] = Json::string(cfg.name)
  self.set_setting("bot_config", Json::object(m).stringify())
}

// ============================================================
// Warehouses CRUD
// ============================================================

///|
pub fn Store::list_warehouses(
  self : Store,
) -> Array[Warehouse] raise @plugin_kit.ApiFail {
  let sql =
    #|SELECT
    #|  w.id, w.code, w.name, w.location, w.manager_id, w.manager_name, w.remark,
    #|  w.is_active, w.created_at, w.updated_at,
    #|  COALESCE(SUM(CASE WHEN ws.quantity > 0 THEN 1 ELSE 0 END), 0) AS sku_count,
    #|  COALESCE(SUM(ws.quantity), 0) AS total_qty,
    #|  COALESCE(SUM(ws.quantity * s.avg_cost), 0) AS total_value
    #|FROM warehouses w
    #|LEFT JOIN warehouse_stocks ws ON ws.warehouse_id = w.id
    #|LEFT JOIN skus s ON s.id = ws.sku_id AND s.is_active = 1
    #|GROUP BY w.id
    #|ORDER BY w.created_at ASC;
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_quiet(stmt)
  let out : Array[Warehouse] = []
  while step_checked(stmt) {
    out.push({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      location: col_str(stmt, 3),
      manager_id: col_int(stmt, 4),
      manager_name: col_str(stmt, 5),
      remark: col_str(stmt, 6),
      is_active: col_int(stmt, 7) != 0,
      created_at: col_int64(stmt, 8),
      updated_at: col_int64(stmt, 9),
      sku_count: col_int(stmt, 10),
      total_qty: round2(col_double(stmt, 11)),
      total_value: round2(col_double(stmt, 12)),
    })
  }
  out
}

///|
pub fn Store::get_warehouse(
  self : Store,
  id : String,
) -> Warehouse? raise @plugin_kit.ApiFail {
  let list = self.list_warehouses()
  for w in list {
    if w.id == id {
      return Some(w)
    }
  }
  None
}

///|
fn Store::warehouse_code_exists(
  self : Store,
  code : String,
  exclude_id~ : String = "",
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM warehouses WHERE UPPER(TRIM(code)) = UPPER(TRIM(?1)) AND id != ?2 LIMIT 1;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, code)
  bind_str(stmt, 2, exclude_id)
  step_checked(stmt)
}

///|
pub fn Store::create_warehouse(
  self : Store,
  id : String,
  input : SaveWarehouseInput,
  created_at~ : Int64 = 0L,
) -> Warehouse raise @plugin_kit.ApiFail {
  let code = normalize_sku_code(
    validate_safe_text("仓库编码", input.code, max_len=40),
  )
  let name = validate_safe_text("仓库名称", input.name, max_len=80)
  let location = validate_safe_text("仓库地址", input.location, max_len=160)
  let manager_name = validate_safe_text(
    "负责人",
    input.manager_name,
    max_len=80,
  )
  let remark = validate_safe_text("备注", input.remark, max_len=300)
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("INVALID_WAREHOUSE", "仓库编码和名称不能为空")
  }
  if self.warehouse_code_exists(code) {
    raise @plugin_kit.Conflict(
      "WAREHOUSE_CODE_DUPLICATE",
      "仓库编码 \{code} 已存在",
    )
  }
  let ts = if created_at > 0L { created_at } else { @plugin_kit.now_ms() }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO warehouses(id, code, name, location, manager_id, manager_name, remark, is_active, created_at, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?9);",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, code)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, location)
  bind_int(stmt, 5, input.manager_id)
  bind_str(stmt, 6, manager_name)
  bind_str(stmt, 7, remark)
  bind_int64(stmt, 8, ts)
  bind_int64(stmt, 9, ts)
  let _ = step_checked(stmt)
  self.get_warehouse(id).unwrap()
}

///|
pub fn Store::update_warehouse(
  self : Store,
  id : String,
  input : SaveWarehouseInput,
) -> Warehouse raise @plugin_kit.ApiFail {
  guard self.get_warehouse(id) is Some(_) else {
    raise @plugin_kit.NotFound("仓库不存在")
  }
  let code = normalize_sku_code(
    validate_safe_text("仓库编码", input.code, max_len=40),
  )
  let name = validate_safe_text("仓库名称", input.name, max_len=80)
  let location = validate_safe_text("仓库地址", input.location, max_len=160)
  let manager_name = validate_safe_text(
    "负责人",
    input.manager_name,
    max_len=80,
  )
  let remark = validate_safe_text("备注", input.remark, max_len=300)
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("INVALID_WAREHOUSE", "仓库编码和名称不能为空")
  }
  if self.warehouse_code_exists(code, exclude_id=id) {
    raise @plugin_kit.Conflict(
      "WAREHOUSE_CODE_DUPLICATE",
      "仓库编码 \{code} 已被其他仓库占用",
    )
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE warehouses SET code=?1, name=?2, location=?3, manager_id=?4, manager_name=?5, remark=?6, updated_at=?7 WHERE id=?8;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, code)
  bind_str(stmt, 2, name)
  bind_str(stmt, 3, location)
  bind_int(stmt, 4, input.manager_id)
  bind_str(stmt, 5, manager_name)
  bind_str(stmt, 6, remark)
  bind_int64(stmt, 7, @plugin_kit.now_ms())
  bind_str(stmt, 8, id)
  let _ = step_checked(stmt)
  self.get_warehouse(id).unwrap()
}

///|
pub fn Store::delete_warehouse(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  guard self.get_warehouse(id) is Some(wh) else {
    raise @plugin_kit.NotFound("仓库不存在")
  }
  if wh.total_qty > 0.0 {
    raise @plugin_kit.Conflict(
      "WAREHOUSE_NOT_EMPTY",
      "仓库「\{wh.name}」尚有 \{wh.total_qty} 件在库商品，请先调拨清零后再删除",
    )
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM warehouses WHERE id = ?1;")
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, id)
  let _ = step_checked(stmt)
}

// ============================================================
// Partners (Suppliers & Customers) CRUD
// ============================================================

///|
pub fn Store::list_partners(
  self : Store,
  partner_type~ : String = "all",
  keyword~ : String = "",
) -> Array[Partner] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, partner_type, code, name, contact_name, phone, email, payment_terms, address, remark, total_trade_amount, order_count, created_at, updated_at FROM partners ORDER BY total_trade_amount DESC, created_at ASC;",
  )
  defer finalize_quiet(stmt)
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[Partner] = []
  while step_checked(stmt) {
    let pt = col_str(stmt, 1)
    if partner_type != "" && partner_type != "all" {
      if partner_type == "supplier" && pt != "supplier" && pt != "both" {
        continue
      }
      if partner_type == "customer" && pt != "customer" && pt != "both" {
        continue
      }
    }
    let p : Partner = {
      id: col_str(stmt, 0),
      partner_type: pt,
      code: col_str(stmt, 2),
      name: col_str(stmt, 3),
      contact_name: col_str(stmt, 4),
      phone: col_str(stmt, 5),
      email: col_str(stmt, 6),
      payment_terms: col_str(stmt, 7),
      address: col_str(stmt, 8),
      remark: col_str(stmt, 9),
      total_trade_amount: round2(col_double(stmt, 10)),
      order_count: col_int(stmt, 11),
      created_at: col_int64(stmt, 12),
      updated_at: col_int64(stmt, 13),
    }
    if kw != "" {
      let hit = p.code.to_lower().contains(kw) ||
        p.name.to_lower().contains(kw) ||
        p.contact_name.to_lower().contains(kw) ||
        p.phone.to_lower().contains(kw)
      if !hit {
        continue
      }
    }
    out.push(p)
  }
  out
}

///|
pub fn Store::get_partner(
  self : Store,
  id : String,
) -> Partner? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, partner_type, code, name, contact_name, phone, email, payment_terms, address, remark, total_trade_amount, order_count, created_at, updated_at FROM partners WHERE id = ?1;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, id)
  if step_checked(stmt) {
    Some({
      id: col_str(stmt, 0),
      partner_type: col_str(stmt, 1),
      code: col_str(stmt, 2),
      name: col_str(stmt, 3),
      contact_name: col_str(stmt, 4),
      phone: col_str(stmt, 5),
      email: col_str(stmt, 6),
      payment_terms: col_str(stmt, 7),
      address: col_str(stmt, 8),
      remark: col_str(stmt, 9),
      total_trade_amount: round2(col_double(stmt, 10)),
      order_count: col_int(stmt, 11),
      created_at: col_int64(stmt, 12),
      updated_at: col_int64(stmt, 13),
    })
  } else {
    None
  }
}

///|
fn Store::partner_code_exists(
  self : Store,
  code : String,
  exclude_id~ : String = "",
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM partners WHERE UPPER(TRIM(code)) = UPPER(TRIM(?1)) AND id != ?2 LIMIT 1;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, code)
  bind_str(stmt, 2, exclude_id)
  step_checked(stmt)
}

///|
pub fn Store::create_partner(
  self : Store,
  id : String,
  input : SavePartnerInput,
  created_at~ : Int64 = 0L,
) -> Partner raise @plugin_kit.ApiFail {
  let pt = if is_valid_partner_type(input.partner_type) {
    input.partner_type
  } else {
    "supplier"
  }
  let code = normalize_sku_code(
    validate_safe_text("往来单位编码", input.code, max_len=40),
  )
  let name = validate_safe_text("往来单位名称", input.name, max_len=120)
  let contact_name = validate_safe_text(
    "联系人",
    input.contact_name,
    max_len=80,
  )
  let phone = validate_safe_text("联系电话", input.phone, max_len=40)
  let email = validate_safe_text("邮箱", input.email, max_len=120)
  let payment_terms = validate_safe_text(
    "账期",
    input.payment_terms,
    max_len=60,
  )
  let address = validate_safe_text("地址", input.address, max_len=200)
  let remark = validate_safe_text("备注", input.remark, max_len=300)
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest(
      "INVALID_PARTNER",
      "往来单位编码和名称不能为空",
    )
  }
  if self.partner_code_exists(code) {
    raise @plugin_kit.Conflict(
      "PARTNER_CODE_DUPLICATE",
      "往来单位编码 \{code} 已存在",
    )
  }
  let ts = if created_at > 0L { created_at } else { @plugin_kit.now_ms() }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO partners(id, partner_type, code, name, contact_name, phone, email, payment_terms, address, remark, total_trade_amount, order_count, created_at, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, 0, ?11, ?12);",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, pt)
  bind_str(stmt, 3, code)
  bind_str(stmt, 4, name)
  bind_str(stmt, 5, contact_name)
  bind_str(stmt, 6, phone)
  bind_str(stmt, 7, email)
  bind_str(stmt, 8, payment_terms)
  bind_str(stmt, 9, address)
  bind_str(stmt, 10, remark)
  bind_int64(stmt, 11, ts)
  bind_int64(stmt, 12, ts)
  let _ = step_checked(stmt)
  self.get_partner(id).unwrap()
}

///|
pub fn Store::update_partner(
  self : Store,
  id : String,
  input : SavePartnerInput,
) -> Partner raise @plugin_kit.ApiFail {
  guard self.get_partner(id) is Some(_) else {
    raise @plugin_kit.NotFound("往来单位不存在")
  }
  let pt = if is_valid_partner_type(input.partner_type) {
    input.partner_type
  } else {
    "supplier"
  }
  let code = normalize_sku_code(
    validate_safe_text("往来单位编码", input.code, max_len=40),
  )
  let name = validate_safe_text("往来单位名称", input.name, max_len=120)
  let contact_name = validate_safe_text(
    "联系人",
    input.contact_name,
    max_len=80,
  )
  let phone = validate_safe_text("联系电话", input.phone, max_len=40)
  let email = validate_safe_text("邮箱", input.email, max_len=120)
  let payment_terms = validate_safe_text(
    "账期",
    input.payment_terms,
    max_len=60,
  )
  let address = validate_safe_text("地址", input.address, max_len=200)
  let remark = validate_safe_text("备注", input.remark, max_len=300)
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest(
      "INVALID_PARTNER",
      "往来单位编码和名称不能为空",
    )
  }
  if self.partner_code_exists(code, exclude_id=id) {
    raise @plugin_kit.Conflict(
      "PARTNER_CODE_DUPLICATE",
      "往来单位编码 \{code} 已被占用",
    )
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE partners SET partner_type=?1, code=?2, name=?3, contact_name=?4, phone=?5, email=?6, payment_terms=?7, address=?8, remark=?9, updated_at=?10 WHERE id=?11;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, pt)
  bind_str(stmt, 2, code)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, contact_name)
  bind_str(stmt, 5, phone)
  bind_str(stmt, 6, email)
  bind_str(stmt, 7, payment_terms)
  bind_str(stmt, 8, address)
  bind_str(stmt, 9, remark)
  bind_int64(stmt, 10, @plugin_kit.now_ms())
  bind_str(stmt, 11, id)
  let _ = step_checked(stmt)
  self.get_partner(id).unwrap()
}

///|
pub fn Store::delete_partner(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  guard self.get_partner(id) is Some(_) else {
    raise @plugin_kit.NotFound("往来单位不存在")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM partners WHERE id = ?1;")
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, id)
  let _ = step_checked(stmt)
}

// ============================================================
// SKUs & Multi-Warehouse Stock Distribution
// ============================================================

///|
fn Store::load_all_warehouse_stocks_map(
  self : Store,
) -> Map[String, Array[WarehouseStockItem]] raise @plugin_kit.ApiFail {
  let sql =
    #|SELECT ws.sku_id, w.id, w.code, w.name, ws.quantity, s.avg_cost
    #|FROM warehouse_stocks ws
    #|INNER JOIN warehouses w ON w.id = ws.warehouse_id
    #|INNER JOIN skus s ON s.id = ws.sku_id
    #|ORDER BY w.created_at ASC;
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_quiet(stmt)
  let map : Map[String, Array[WarehouseStockItem]] = Map([])
  while step_checked(stmt) {
    let sku_id = col_str(stmt, 0)
    let qty = round2(col_double(stmt, 4))
    let avg = col_double(stmt, 5)
    let item : WarehouseStockItem = {
      warehouse_id: col_str(stmt, 1),
      warehouse_code: col_str(stmt, 2),
      warehouse_name: col_str(stmt, 3),
      quantity: qty,
      stock_value: round2(qty * avg),
    }
    match map.get(sku_id) {
      Some(arr) => arr.push(item)
      None => map[sku_id] = [item]
    }
  }
  map
}

///|
pub fn Store::list_skus(
  self : Store,
  category~ : String = "all",
  warehouse_id~ : String = "all",
  stock_status~ : String = "all",
  keyword~ : String = "",
) -> Array[Sku] raise @plugin_kit.ApiFail {
  let stocks_map = self.load_all_warehouse_stocks_map()
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, sku_code, name, spec, category, unit, min_stock, max_stock, ref_purchase_price, ref_sale_price, avg_cost, barcode, remark, is_active, created_at, updated_at FROM skus WHERE is_active = 1 ORDER BY created_at DESC;",
  )
  defer finalize_quiet(stmt)
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[Sku] = []
  while step_checked(stmt) {
    let id = col_str(stmt, 0)
    let sku_code = col_str(stmt, 1)
    let name = col_str(stmt, 2)
    let spec = col_str(stmt, 3)
    let cat = col_str(stmt, 4)
    let unit = col_str(stmt, 5)
    let min_stock = round2(col_double(stmt, 6))
    let max_stock = round2(col_double(stmt, 7))
    let ref_purchase = round2(col_double(stmt, 8))
    let ref_sale = round2(col_double(stmt, 9))
    let avg_cost = round4(col_double(stmt, 10))
    let barcode = col_str(stmt, 11)
    let remark = col_str(stmt, 12)
    let is_active = col_int(stmt, 13) != 0
    let created_at = col_int64(stmt, 14)
    let updated_at = col_int64(stmt, 15)

    let wh_stocks = stocks_map.get(id).unwrap_or([])
    let mut total_stock = 0.0
    let mut wh_matched_qty = 0.0
    for ws in wh_stocks {
      total_stock += ws.quantity
      if warehouse_id != "" && warehouse_id != "all" && ws.warehouse_id == warehouse_id {
        wh_matched_qty = ws.quantity
      }
    }
    total_stock = round2(total_stock)
    let low = is_low_stock(total_stock, min_stock, is_active)
    let over = is_over_stock(total_stock, max_stock, is_active)
    let stock_value = round2(total_stock * avg_cost)

    if category != "" && category != "all" && cat != category {
      continue
    }
    if warehouse_id != "" && warehouse_id != "all" && wh_matched_qty <= 0.0 {
      continue
    }
    if stock_status == "low" && !low {
      continue
    }
    if stock_status == "over" && !over {
      continue
    }
    if stock_status == "normal" && (low || over) {
      continue
    }
    if kw != "" {
      let hit = sku_code.to_lower().contains(kw) ||
        name.to_lower().contains(kw) ||
        spec.to_lower().contains(kw) ||
        cat.to_lower().contains(kw) ||
        barcode.to_lower().contains(kw)
      if !hit {
        continue
      }
    }

    out.push({
      id,
      sku_code,
      name,
      spec,
      category: cat,
      unit,
      min_stock,
      max_stock,
      ref_purchase_price: ref_purchase,
      ref_sale_price: ref_sale,
      avg_cost,
      barcode,
      remark,
      is_active,
      total_stock,
      stock_value,
      is_low_stock: low,
      is_over_stock: over,
      warehouse_stocks: wh_stocks,
      created_at,
      updated_at,
    })
  }
  out
}

///|
pub fn Store::get_sku(
  self : Store,
  id : String,
) -> Sku? raise @plugin_kit.ApiFail {
  let list = self.list_skus()
  for s in list {
    if s.id == id {
      return Some(s)
    }
  }
  None
}

///|
fn Store::sku_code_exists(
  self : Store,
  sku_code : String,
  exclude_id~ : String = "",
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT name FROM skus WHERE UPPER(TRIM(sku_code)) = UPPER(TRIM(?1)) AND id != ?2 LIMIT 1;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, sku_code)
  bind_str(stmt, 2, exclude_id)
  if step_checked(stmt) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
pub fn Store::create_sku(
  self : Store,
  id : String,
  input : SaveSkuInput,
  created_at~ : Int64 = 0L,
) -> Sku raise @plugin_kit.ApiFail {
  let sku_code = normalize_sku_code(
    validate_safe_text("SKU 编码", input.sku_code, max_len=60),
  )
  let name = validate_safe_text("商品名称", input.name, max_len=120)
  let spec = validate_safe_text("规格型号", input.spec, max_len=120)
  let category = {
    let c = validate_safe_text("分类", input.category, max_len=60)
    if c == "" { "未分类" } else { c }
  }
  let unit = {
    let u = validate_safe_text("单位", input.unit, max_len=20)
    if u == "" { "件" } else { u }
  }
  let barcode = {
    let b = validate_safe_text("条码", input.barcode, max_len=64)
    if b == "" { sku_code } else { b }
  }
  let remark = validate_safe_text("备注", input.remark, max_len=300)

  if sku_code == "" || name == "" {
    raise @plugin_kit.BadRequest("INVALID_SKU", "SKU 编码和商品名称不能为空")
  }
  if input.min_stock < 0.0 ||
    input.max_stock < 0.0 ||
    input.ref_purchase_price < 0.0 ||
    input.ref_sale_price < 0.0 {
    raise @plugin_kit.BadRequest(
      "INVALID_NUMBER",
      "安全库存与参考价格不能为负数",
    )
  }
  if input.max_stock > 0.0 && input.min_stock > input.max_stock {
    raise @plugin_kit.BadRequest(
      "INVALID_THRESHOLD",
      "安全库存下限不能高于安全库存上限",
    )
  }
  match self.sku_code_exists(sku_code) {
    Some(existing_name) =>
      raise @plugin_kit.Conflict(
        "SKU_DUPLICATE",
        "SKU 编码 \{sku_code} 已存在（商品：\{existing_name}），不允许重复创建",
      )
    None => ()
  }
  let ts = if created_at > 0L { created_at } else { @plugin_kit.now_ms() }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO skus(id, sku_code, name, spec, category, unit, min_stock, max_stock, ref_purchase_price, ref_sale_price, avg_cost, barcode, remark, is_active, created_at, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1, ?14, ?15);",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, sku_code)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, spec)
  bind_str(stmt, 5, category)
  bind_str(stmt, 6, unit)
  bind_double(stmt, 7, round2(input.min_stock))
  bind_double(stmt, 8, round2(input.max_stock))
  bind_double(stmt, 9, round2(input.ref_purchase_price))
  bind_double(stmt, 10, round2(input.ref_sale_price))
  bind_double(stmt, 11, round4(input.ref_purchase_price))
  bind_str(stmt, 12, barcode)
  bind_str(stmt, 13, remark)
  bind_int64(stmt, 14, ts)
  bind_int64(stmt, 15, ts)
  let _ = step_checked(stmt)
  self.get_sku(id).unwrap()
}

///|
pub fn Store::update_sku(
  self : Store,
  id : String,
  input : SaveSkuInput,
) -> Sku raise @plugin_kit.ApiFail {
  guard self.get_sku(id) is Some(_) else {
    raise @plugin_kit.NotFound("商品 SKU 不存在")
  }
  let sku_code = normalize_sku_code(
    validate_safe_text("SKU 编码", input.sku_code, max_len=60),
  )
  let name = validate_safe_text("商品名称", input.name, max_len=120)
  let spec = validate_safe_text("规格型号", input.spec, max_len=120)
  let category = {
    let c = validate_safe_text("分类", input.category, max_len=60)
    if c == "" { "未分类" } else { c }
  }
  let unit = {
    let u = validate_safe_text("单位", input.unit, max_len=20)
    if u == "" { "件" } else { u }
  }
  let barcode = {
    let b = validate_safe_text("条码", input.barcode, max_len=64)
    if b == "" { sku_code } else { b }
  }
  let remark = validate_safe_text("备注", input.remark, max_len=300)

  if sku_code == "" || name == "" {
    raise @plugin_kit.BadRequest("INVALID_SKU", "SKU 编码和商品名称不能为空")
  }
  if input.min_stock < 0.0 ||
    input.max_stock < 0.0 ||
    input.ref_purchase_price < 0.0 ||
    input.ref_sale_price < 0.0 {
    raise @plugin_kit.BadRequest(
      "INVALID_NUMBER",
      "安全库存与参考价格不能为负数",
    )
  }
  if input.max_stock > 0.0 && input.min_stock > input.max_stock {
    raise @plugin_kit.BadRequest(
      "INVALID_THRESHOLD",
      "安全库存下限不能高于安全库存上限",
    )
  }
  match self.sku_code_exists(sku_code, exclude_id=id) {
    Some(existing_name) =>
      raise @plugin_kit.Conflict(
        "SKU_DUPLICATE",
        "SKU 编码 \{sku_code} 已被商品「\{existing_name}」占用",
      )
    None => ()
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE skus SET sku_code=?1, name=?2, spec=?3, category=?4, unit=?5, min_stock=?6, max_stock=?7, ref_purchase_price=?8, ref_sale_price=?9, barcode=?10, remark=?11, updated_at=?12 WHERE id=?13;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, sku_code)
  bind_str(stmt, 2, name)
  bind_str(stmt, 3, spec)
  bind_str(stmt, 4, category)
  bind_str(stmt, 5, unit)
  bind_double(stmt, 6, round2(input.min_stock))
  bind_double(stmt, 7, round2(input.max_stock))
  bind_double(stmt, 8, round2(input.ref_purchase_price))
  bind_double(stmt, 9, round2(input.ref_sale_price))
  bind_str(stmt, 10, barcode)
  bind_str(stmt, 11, remark)
  bind_int64(stmt, 12, @plugin_kit.now_ms())
  bind_str(stmt, 13, id)
  let _ = step_checked(stmt)
  self.get_sku(id).unwrap()
}

///|
pub fn Store::delete_sku(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  guard self.get_sku(id) is Some(sku) else {
    raise @plugin_kit.NotFound("商品 SKU 不存在")
  }
  if sku.total_stock > 0.0 {
    raise @plugin_kit.Conflict(
      "SKU_HAS_STOCK",
      "商品「\{sku.name}」当前仍有 \{sku.total_stock} \{sku.unit} 在库库存，无法删除",
    )
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE skus SET is_active = 0, updated_at = ?1 WHERE id = ?2;",
  )
  defer finalize_quiet(stmt)
  bind_int64(stmt, 1, @plugin_kit.now_ms())
  bind_str(stmt, 2, id)
  let _ = step_checked(stmt)
}

///|
pub fn Store::count_low_stock_skus(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let skus = self.list_skus(stock_status="low")
  skus.length()
}

// ============================================================
// Atomic Stock Orders (BEGIN IMMEDIATE) + Immutable Ledger
// ============================================================

///|
fn Store::get_wh_qty_raw(
  self : Store,
  sku_id : String,
  warehouse_id : String,
) -> Double raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT quantity FROM warehouse_stocks WHERE sku_id = ?1 AND warehouse_id = ?2;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, sku_id)
  bind_str(stmt, 2, warehouse_id)
  if step_checked(stmt) {
    round2(col_double(stmt, 0))
  } else {
    0.0
  }
}

///|
fn Store::get_total_sku_qty_raw(
  self : Store,
  sku_id : String,
) -> Double raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(quantity), 0) FROM warehouse_stocks WHERE sku_id = ?1;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, sku_id)
  if step_checked(stmt) {
    round2(col_double(stmt, 0))
  } else {
    0.0
  }
}

///|
fn Store::set_wh_qty_raw(
  self : Store,
  sku_id : String,
  warehouse_id : String,
  qty : Double,
  ts : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO warehouse_stocks(sku_id, warehouse_id, quantity, updated_at) VALUES(?1, ?2, ?3, ?4) ON CONFLICT(sku_id, warehouse_id) DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, sku_id)
  bind_str(stmt, 2, warehouse_id)
  bind_double(stmt, 3, round2(qty))
  bind_int64(stmt, 4, ts)
  let _ = step_checked(stmt)
}

///|
fn Store::get_sku_row_raw(
  self : Store,
  sku_id : String,
) -> (String, String, String, Double, Double, Double)? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT sku_code, name, unit, avg_cost, ref_purchase_price, ref_sale_price FROM skus WHERE id = ?1 AND is_active = 1;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, sku_id)
  if step_checked(stmt) {
    Some(
      (
        col_str(stmt, 0),
        col_str(stmt, 1),
        col_str(stmt, 2),
        round4(col_double(stmt, 3)),
        round2(col_double(stmt, 4)),
        round2(col_double(stmt, 5)),
      ),
    )
  } else {
    None
  }
}

///|
fn Store::get_warehouse_name_raw(
  self : Store,
  wh_id : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT name FROM warehouses WHERE id = ?1;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, wh_id)
  if step_checked(stmt) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
fn Store::insert_ledger_raw(
  self : Store,
  id : String,
  order_id : String,
  order_no : String,
  order_type : String,
  sku_id : String,
  sku_code : String,
  sku_name : String,
  unit : String,
  warehouse_id : String,
  warehouse_name : String,
  before_qty : Double,
  delta_qty : Double,
  after_qty : Double,
  unit_cost : Double,
  unit_price : Double,
  amount : Double,
  profit : Double,
  partner_name : String,
  operator_id : Int32,
  operator_name : String,
  biz_date : String,
  remark : String,
  created_at : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO stock_ledger(id, order_id, order_no, order_type, sku_id, sku_code, sku_name, unit, warehouse_id, warehouse_name, before_qty, delta_qty, after_qty, unit_cost, unit_price, amount, profit, partner_name, operator_id, operator_name, biz_date, remark, created_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23);",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, order_id)
  bind_str(stmt, 3, order_no)
  bind_str(stmt, 4, order_type)
  bind_str(stmt, 5, sku_id)
  bind_str(stmt, 6, sku_code)
  bind_str(stmt, 7, sku_name)
  bind_str(stmt, 8, unit)
  bind_str(stmt, 9, warehouse_id)
  bind_str(stmt, 10, warehouse_name)
  bind_double(stmt, 11, round2(before_qty))
  bind_double(stmt, 12, round2(delta_qty))
  bind_double(stmt, 13, round2(after_qty))
  bind_double(stmt, 14, round4(unit_cost))
  bind_double(stmt, 15, round2(unit_price))
  bind_double(stmt, 16, round2(amount))
  bind_double(stmt, 17, round2(profit))
  bind_str(stmt, 18, partner_name)
  bind_int(stmt, 19, operator_id)
  bind_str(stmt, 20, operator_name)
  bind_str(stmt, 21, biz_date)
  bind_str(stmt, 22, remark)
  bind_int64(stmt, 23, created_at)
  let _ = step_checked(stmt)
}

///|
/// Create any of the 4 stock order types inside an atomic `BEGIN IMMEDIATE` SQLite transaction:
/// 1. `purchase_in`: increments stock, recalculates moving weighted average cost, updates supplier trade total
/// 2. `sale_out`: verifies available stock under lock (HTTP 409 INSUFFICIENT_STOCK on shortage), deducts stock, computes gross profit
/// 3. `transfer`: verifies source stock under lock, atomically deducts source & adds target, writes paired transfer_out / transfer_in ledger rows
/// 4. `stocktake`: compares actualQty vs locked systemQty, updates stock, posts stocktake_gain / stocktake_loss ledger rows
pub fn Store::create_order(
  self : Store,
  order_id : String,
  order_no : String,
  input : CreateOrderInput,
  operator : AuthUser,
  created_at~ : Int64 = 0L,
) -> StockOrder raise @plugin_kit.ApiFail {
  if !is_valid_order_type(input.order_type) {
    raise @plugin_kit.BadRequest("INVALID_ORDER_TYPE", "无效的单据类型")
  }
  if input.items.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_ITEMS", "请至少添加一行商品明细")
  }
  let remark = validate_safe_text("单据备注", input.remark, max_len=400)
  let recipient_name = validate_safe_text(
    "领用人/收货人",
    input.recipient_name,
    max_len=80,
  )
  let biz_date = normalize_biz_date(input.biz_date)
  let ts = if created_at > 0L { created_at } else { @plugin_kit.now_ms() }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  errdefer rollback_quiet(self.conn)
  let wh_name = match self.get_warehouse_name_raw(input.warehouse_id) {
      Some(n) => n
      None => raise @plugin_kit.BadRequest("WAREHOUSE_NOT_FOUND", "所选仓库不存在")
    }

    let mut target_wh_id = ""
    let mut target_wh_name = ""
    if input.order_type == "transfer" {
      if input.target_warehouse_id == "" {
        raise @plugin_kit.BadRequest(
          "MISSING_TARGET_WAREHOUSE",
          "跨仓调拨必须指定目标仓库",
        )
      }
      if input.target_warehouse_id == input.warehouse_id {
        raise @plugin_kit.BadRequest(
          "SAME_WAREHOUSE",
          "调出仓库与调入仓库不能相同",
        )
      }
      target_wh_id = input.target_warehouse_id
      target_wh_name = match self.get_warehouse_name_raw(target_wh_id) {
        Some(n) => n
        None =>
          raise @plugin_kit.BadRequest(
            "TARGET_WAREHOUSE_NOT_FOUND",
            "调入目标仓库不存在",
          )
      }
    }

    let mut partner_id = ""
    let mut partner_name = ""
    if input.partner_id != "" {
      match self.get_partner(input.partner_id) {
        Some(p) => {
          partner_id = p.id
          partner_name = p.name
        }
        None =>
          raise @plugin_kit.BadRequest("PARTNER_NOT_FOUND", "所选往来单位不存在")
      }
    }

    // Pre-validate quantities and aggregate outbound demand for anti-oversell check
    if input.order_type == "sale_out" || input.order_type == "transfer" {
      let required_map : Map[String, Double] = Map([])
      for item in input.items {
        if item.quantity <= 0.0 {
          raise @plugin_kit.BadRequest("INVALID_QTY", "出库/调拨数量必须大于 0")
        }
        let prev = required_map.get(item.sku_id).unwrap_or(0.0)
        required_map[item.sku_id] = round2(prev + item.quantity)
      }
      for entry in required_map {
        let (sid, need_qty) = entry
        let sku_info = match self.get_sku_row_raw(sid) {
          Some(info) => info
          None => raise @plugin_kit.BadRequest("SKU_NOT_FOUND", "商品 SKU 不存在")
        }
        let avail = self.get_wh_qty_raw(sid, input.warehouse_id)
        if avail < need_qty {
          raise @plugin_kit.Conflict(
            "INSUFFICIENT_STOCK",
            "库存不足：\{sku_info.0}（\{sku_info.1}）在「\{wh_name}」当前可用 \{avail} \{sku_info.2}，本次需出库 \{need_qty} \{sku_info.2}",
          )
        }
      }
    }

    // Insert order shell first (totals updated after items are processed)
    let ins_order = prepare_stmt(
      self.conn,
      "INSERT INTO stock_orders(id, order_no, order_type, warehouse_id, warehouse_name, target_warehouse_id, target_warehouse_name, partner_id, partner_name, recipient_id, recipient_name, operator_id, operator_name, biz_date, total_qty, total_amount, total_cost, total_profit, profit_margin, item_count, remark, created_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 0, 0, 0, 0, 0, 0, ?15, ?16);",
    )
    bind_str(ins_order, 1, order_id)
    bind_str(ins_order, 2, order_no)
    bind_str(ins_order, 3, input.order_type)
    bind_str(ins_order, 4, input.warehouse_id)
    bind_str(ins_order, 5, wh_name)
    bind_str(ins_order, 6, target_wh_id)
    bind_str(ins_order, 7, target_wh_name)
    bind_str(ins_order, 8, partner_id)
    bind_str(ins_order, 9, partner_name)
    bind_int(ins_order, 10, input.recipient_id)
    bind_str(ins_order, 11, recipient_name)
    bind_int(ins_order, 12, operator.userid)
    bind_str(ins_order, 13, operator.nickname)
    bind_str(ins_order, 14, biz_date)
    bind_str(ins_order, 15, remark)
    bind_int64(ins_order, 16, ts)
    let _ = step_checked(ins_order)
    finalize_quiet(ins_order)

    let mut total_qty = 0.0
    let mut total_amount = 0.0
    let mut total_cost = 0.0
    let mut total_profit = 0.0
    let mut idx = 0

    for item in input.items {
      idx += 1
      let item_remark = validate_safe_text("明细备注", item.remark, max_len=200)
      let sku_info = match self.get_sku_row_raw(item.sku_id) {
        Some(info) => info
        None => raise @plugin_kit.BadRequest("SKU_NOT_FOUND", "商品 SKU 不存在")
      }
      let (sku_code, sku_name, unit, cur_avg_cost, ref_purchase, ref_sale) = sku_info
      let eff_cost = if cur_avg_cost > 0.0 { cur_avg_cost } else { ref_purchase }
      let item_id = "\{order_id}_i\{idx}"
      let ledger_id = "\{order_id}_l\{idx}"

      if input.order_type == "purchase_in" {
        if item.quantity <= 0.0 {
          raise @plugin_kit.BadRequest("INVALID_QTY", "采购入库数量必须大于 0")
        }
        if item.unit_price < 0.0 {
          raise @plugin_kit.BadRequest("INVALID_PRICE", "采购单价不能为负数")
        }
        let qty = round2(item.quantity)
        let price = round2(item.unit_price)
        let before_total = self.get_total_sku_qty_raw(item.sku_id)
        let before_wh = self.get_wh_qty_raw(item.sku_id, input.warehouse_id)
        let after_wh = round2(before_wh + qty)
        let new_avg = calc_moving_avg_cost(before_total, cur_avg_cost, qty, price)
        let line_amount = round2(qty * price)

        self.set_wh_qty_raw(item.sku_id, input.warehouse_id, after_wh, ts)
        let upd_sku = prepare_stmt(
          self.conn,
          "UPDATE skus SET avg_cost = ?1, updated_at = ?2 WHERE id = ?3;",
        )
        bind_double(upd_sku, 1, new_avg)
        bind_int64(upd_sku, 2, ts)
        bind_str(upd_sku, 3, item.sku_id)
        let _ = step_checked(upd_sku)
        finalize_quiet(upd_sku)

        let ins_it = prepare_stmt(
          self.conn,
          "INSERT INTO stock_order_items(id, order_id, sku_id, sku_code, sku_name, unit, quantity, system_qty, actual_qty, diff_qty, unit_price, cost_price, line_amount, line_cost, line_profit, remark) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 0, ?15);",
        )
        bind_str(ins_it, 1, item_id)
        bind_str(ins_it, 2, order_id)
        bind_str(ins_it, 3, item.sku_id)
        bind_str(ins_it, 4, sku_code)
        bind_str(ins_it, 5, sku_name)
        bind_str(ins_it, 6, unit)
        bind_double(ins_it, 7, qty)
        bind_double(ins_it, 8, before_wh)
        bind_double(ins_it, 9, after_wh)
        bind_double(ins_it, 10, qty)
        bind_double(ins_it, 11, price)
        bind_double(ins_it, 12, new_avg)
        bind_double(ins_it, 13, line_amount)
        bind_double(ins_it, 14, line_amount)
        bind_str(ins_it, 15, item_remark)
        let _ = step_checked(ins_it)
        finalize_quiet(ins_it)

        self.insert_ledger_raw(
          ledger_id,
          order_id,
          order_no,
          "purchase_in",
          item.sku_id,
          sku_code,
          sku_name,
          unit,
          input.warehouse_id,
          wh_name,
          before_wh,
          qty,
          after_wh,
          new_avg,
          price,
          line_amount,
          0.0,
          partner_name,
          operator.userid,
          operator.nickname,
          biz_date,
          if item_remark != "" { item_remark } else { remark },
          ts + idx.to_int64(),
        )

        total_qty = round2(total_qty + qty)
        total_amount = round2(total_amount + line_amount)
        total_cost = round2(total_cost + line_amount)
      } else if input.order_type == "sale_out" {
        if item.quantity <= 0.0 {
          raise @plugin_kit.BadRequest("INVALID_QTY", "销售出库数量必须大于 0")
        }
        if item.unit_price < 0.0 {
          raise @plugin_kit.BadRequest("INVALID_PRICE", "销售单价不能为负数")
        }
        let qty = round2(item.quantity)
        let sale_price = if item.unit_price > 0.0 {
          round2(item.unit_price)
        } else {
          ref_sale
        }
        let before_wh = self.get_wh_qty_raw(item.sku_id, input.warehouse_id)
        if before_wh < qty {
          raise @plugin_kit.Conflict(
            "INSUFFICIENT_STOCK",
            "库存不足：\{sku_code}（\{sku_name}）在「\{wh_name}」当前可用 \{before_wh} \{unit}，本次需出库 \{qty} \{unit}",
          )
        }
        let after_wh = round2(before_wh - qty)
        let (line_amount, line_cost, line_profit) = calc_sale_line(
          qty,
          sale_price,
          eff_cost,
        )

        self.set_wh_qty_raw(item.sku_id, input.warehouse_id, after_wh, ts)

        let ins_it = prepare_stmt(
          self.conn,
          "INSERT INTO stock_order_items(id, order_id, sku_id, sku_code, sku_name, unit, quantity, system_qty, actual_qty, diff_qty, unit_price, cost_price, line_amount, line_cost, line_profit, remark) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16);",
        )
        bind_str(ins_it, 1, item_id)
        bind_str(ins_it, 2, order_id)
        bind_str(ins_it, 3, item.sku_id)
        bind_str(ins_it, 4, sku_code)
        bind_str(ins_it, 5, sku_name)
        bind_str(ins_it, 6, unit)
        bind_double(ins_it, 7, qty)
        bind_double(ins_it, 8, before_wh)
        bind_double(ins_it, 9, after_wh)
        bind_double(ins_it, 10, -qty)
        bind_double(ins_it, 11, sale_price)
        bind_double(ins_it, 12, eff_cost)
        bind_double(ins_it, 13, line_amount)
        bind_double(ins_it, 14, line_cost)
        bind_double(ins_it, 15, line_profit)
        bind_str(ins_it, 16, item_remark)
        let _ = step_checked(ins_it)
        finalize_quiet(ins_it)

        let counterparty = if partner_name != "" {
          partner_name
        } else {
          recipient_name
        }
        self.insert_ledger_raw(
          ledger_id,
          order_id,
          order_no,
          "sale_out",
          item.sku_id,
          sku_code,
          sku_name,
          unit,
          input.warehouse_id,
          wh_name,
          before_wh,
          -qty,
          after_wh,
          eff_cost,
          sale_price,
          line_amount,
          line_profit,
          counterparty,
          operator.userid,
          operator.nickname,
          biz_date,
          if item_remark != "" { item_remark } else { remark },
          ts + idx.to_int64(),
        )

        total_qty = round2(total_qty + qty)
        total_amount = round2(total_amount + line_amount)
        total_cost = round2(total_cost + line_cost)
        total_profit = round2(total_profit + line_profit)
      } else if input.order_type == "transfer" {
        if item.quantity <= 0.0 {
          raise @plugin_kit.BadRequest("INVALID_QTY", "调拨数量必须大于 0")
        }
        let qty = round2(item.quantity)
        let before_src = self.get_wh_qty_raw(item.sku_id, input.warehouse_id)
        if before_src < qty {
          raise @plugin_kit.Conflict(
            "INSUFFICIENT_STOCK",
            "库存不足：\{sku_code}（\{sku_name}）在源仓「\{wh_name}」可用 \{before_src} \{unit}，无法调拨 \{qty} \{unit}",
          )
        }
        let after_src = round2(before_src - qty)
        let before_dst = self.get_wh_qty_raw(item.sku_id, target_wh_id)
        let after_dst = round2(before_dst + qty)
        let line_val = round2(qty * eff_cost)

        self.set_wh_qty_raw(item.sku_id, input.warehouse_id, after_src, ts)
        self.set_wh_qty_raw(item.sku_id, target_wh_id, after_dst, ts)

        let ins_it = prepare_stmt(
          self.conn,
          "INSERT INTO stock_order_items(id, order_id, sku_id, sku_code, sku_name, unit, quantity, system_qty, actual_qty, diff_qty, unit_price, cost_price, line_amount, line_cost, line_profit, remark) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 0, ?15);",
        )
        bind_str(ins_it, 1, item_id)
        bind_str(ins_it, 2, order_id)
        bind_str(ins_it, 3, item.sku_id)
        bind_str(ins_it, 4, sku_code)
        bind_str(ins_it, 5, sku_name)
        bind_str(ins_it, 6, unit)
        bind_double(ins_it, 7, qty)
        bind_double(ins_it, 8, before_src)
        bind_double(ins_it, 9, after_src)
        bind_double(ins_it, 10, qty)
        bind_double(ins_it, 11, eff_cost)
        bind_double(ins_it, 12, eff_cost)
        bind_double(ins_it, 13, line_val)
        bind_double(ins_it, 14, line_val)
        bind_str(ins_it, 15, item_remark)
        let _ = step_checked(ins_it)
        finalize_quiet(ins_it)

        // Paired transfer_out + transfer_in immutable ledger rows
        let out_note = "调出至 \{target_wh_name}" + (if item_remark != "" { " · \{item_remark}" } else { "" })
        let in_note = "由 \{wh_name} 调入" + (if item_remark != "" { " · \{item_remark}" } else { "" })
        self.insert_ledger_raw(
          "\{ledger_id}_out",
          order_id,
          order_no,
          "transfer_out",
          item.sku_id,
          sku_code,
          sku_name,
          unit,
          input.warehouse_id,
          wh_name,
          before_src,
          -qty,
          after_src,
          eff_cost,
          eff_cost,
          line_val,
          0.0,
          target_wh_name,
          operator.userid,
          operator.nickname,
          biz_date,
          out_note,
          ts + (idx * 2).to_int64(),
        )
        self.insert_ledger_raw(
          "\{ledger_id}_in",
          order_id,
          order_no,
          "transfer_in",
          item.sku_id,
          sku_code,
          sku_name,
          unit,
          target_wh_id,
          target_wh_name,
          before_dst,
          qty,
          after_dst,
          eff_cost,
          eff_cost,
          line_val,
          0.0,
          wh_name,
          operator.userid,
          operator.nickname,
          biz_date,
          in_note,
          ts + (idx * 2 + 1).to_int64(),
        )

        total_qty = round2(total_qty + qty)
        total_amount = round2(total_amount + line_val)
        total_cost = round2(total_cost + line_val)
      } else {
        // stocktake: actual_qty vs locked system_qty -> auto stocktake_gain / stocktake_loss
        if item.actual_qty < 0.0 {
          raise @plugin_kit.BadRequest("INVALID_QTY", "实盘数量不能为负数")
        }
        let sys_qty = self.get_wh_qty_raw(item.sku_id, input.warehouse_id)
        let act_qty = round2(item.actual_qty)
        let diff_qty = round2(act_qty - sys_qty)
        let diff_amount = round2(diff_qty * eff_cost)

        self.set_wh_qty_raw(item.sku_id, input.warehouse_id, act_qty, ts)

        let ins_it = prepare_stmt(
          self.conn,
          "INSERT INTO stock_order_items(id, order_id, sku_id, sku_code, sku_name, unit, quantity, system_qty, actual_qty, diff_qty, unit_price, cost_price, line_amount, line_cost, line_profit, remark) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16);",
        )
        bind_str(ins_it, 1, item_id)
        bind_str(ins_it, 2, order_id)
        bind_str(ins_it, 3, item.sku_id)
        bind_str(ins_it, 4, sku_code)
        bind_str(ins_it, 5, sku_name)
        bind_str(ins_it, 6, unit)
        bind_double(ins_it, 7, diff_qty.abs())
        bind_double(ins_it, 8, sys_qty)
        bind_double(ins_it, 9, act_qty)
        bind_double(ins_it, 10, diff_qty)
        bind_double(ins_it, 11, eff_cost)
        bind_double(ins_it, 12, eff_cost)
        bind_double(ins_it, 13, diff_amount)
        bind_double(ins_it, 14, diff_amount)
        bind_double(ins_it, 15, diff_amount)
        bind_str(ins_it, 16, item_remark)
        let _ = step_checked(ins_it)
        finalize_quiet(ins_it)

        if diff_qty != 0.0 {
          let ltype = if diff_qty > 0.0 {
            "stocktake_gain"
          } else {
            "stocktake_loss"
          }
          self.insert_ledger_raw(
            ledger_id,
            order_id,
            order_no,
            ltype,
            item.sku_id,
            sku_code,
            sku_name,
            unit,
            input.warehouse_id,
            wh_name,
            sys_qty,
            diff_qty,
            act_qty,
            eff_cost,
            eff_cost,
            diff_amount.abs(),
            diff_amount,
            "",
            operator.userid,
            operator.nickname,
            biz_date,
            if item_remark != "" { item_remark } else { remark },
            ts + idx.to_int64(),
          )
        }

        total_qty = round2(total_qty + diff_qty)
        total_amount = round2(total_amount + diff_amount)
        total_cost = round2(total_cost + diff_amount)
        total_profit = round2(total_profit + diff_amount)
      }
    }

    let profit_margin = if input.order_type == "sale_out" {
      calc_profit_margin(total_profit, total_amount)
    } else {
      0.0
    }

    let upd_order = prepare_stmt(
      self.conn,
      "UPDATE stock_orders SET total_qty=?1, total_amount=?2, total_cost=?3, total_profit=?4, profit_margin=?5, item_count=?6 WHERE id=?7;",
    )
    bind_double(upd_order, 1, total_qty)
    bind_double(upd_order, 2, total_amount)
    bind_double(upd_order, 3, total_cost)
    bind_double(upd_order, 4, total_profit)
    bind_double(upd_order, 5, profit_margin)
    bind_int(upd_order, 6, idx)
    bind_str(upd_order, 7, order_id)
    let _ = step_checked(upd_order)
    finalize_quiet(upd_order)

    // Update counterparty cumulative trade volume for purchase_in / sale_out
    if partner_id != "" &&
      (input.order_type == "purchase_in" || input.order_type == "sale_out") {
      let upd_p = prepare_stmt(
        self.conn,
        "UPDATE partners SET total_trade_amount = ROUND(total_trade_amount + ?1, 2), order_count = order_count + 1, updated_at = ?2 WHERE id = ?3;",
      )
      bind_double(upd_p, 1, total_amount)
      bind_int64(upd_p, 2, ts)
      bind_str(upd_p, 3, partner_id)
      let _ = step_checked(upd_p)
      finalize_quiet(upd_p)
    }

    exec_sql(self.conn, "COMMIT;")

  self.get_order(order_id).unwrap()
}

///|
fn Store::load_order_items(
  self : Store,
  order_id : String,
) -> Array[StockOrderItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, order_id, sku_id, sku_code, sku_name, unit, quantity, system_qty, actual_qty, diff_qty, unit_price, cost_price, line_amount, line_cost, line_profit, remark FROM stock_order_items WHERE order_id = ?1 ORDER BY id ASC;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, order_id)
  let out : Array[StockOrderItem] = []
  while step_checked(stmt) {
    out.push({
      id: col_str(stmt, 0),
      order_id: col_str(stmt, 1),
      sku_id: col_str(stmt, 2),
      sku_code: col_str(stmt, 3),
      sku_name: col_str(stmt, 4),
      unit: col_str(stmt, 5),
      quantity: round2(col_double(stmt, 6)),
      system_qty: round2(col_double(stmt, 7)),
      actual_qty: round2(col_double(stmt, 8)),
      diff_qty: round2(col_double(stmt, 9)),
      unit_price: round2(col_double(stmt, 10)),
      cost_price: round4(col_double(stmt, 11)),
      line_amount: round2(col_double(stmt, 12)),
      line_cost: round2(col_double(stmt, 13)),
      line_profit: round2(col_double(stmt, 14)),
      remark: col_str(stmt, 15),
    })
  }
  out
}

///|
pub fn Store::get_order(
  self : Store,
  id : String,
) -> StockOrder? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, order_no, order_type, warehouse_id, warehouse_name, target_warehouse_id, target_warehouse_name, partner_id, partner_name, recipient_id, recipient_name, operator_id, operator_name, biz_date, total_qty, total_amount, total_cost, total_profit, profit_margin, item_count, remark, created_at FROM stock_orders WHERE id = ?1;",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, id)
  if !step_checked(stmt) {
    return None
  }
  let oid = col_str(stmt, 0)
  let items = self.load_order_items(oid)
  Some({
    id: oid,
    order_no: col_str(stmt, 1),
    order_type: col_str(stmt, 2),
    warehouse_id: col_str(stmt, 3),
    warehouse_name: col_str(stmt, 4),
    target_warehouse_id: col_str(stmt, 5),
    target_warehouse_name: col_str(stmt, 6),
    partner_id: col_str(stmt, 7),
    partner_name: col_str(stmt, 8),
    recipient_id: col_int(stmt, 9),
    recipient_name: col_str(stmt, 10),
    operator_id: col_int(stmt, 11),
    operator_name: col_str(stmt, 12),
    biz_date: col_str(stmt, 13),
    total_qty: round2(col_double(stmt, 14)),
    total_amount: round2(col_double(stmt, 15)),
    total_cost: round2(col_double(stmt, 16)),
    total_profit: round2(col_double(stmt, 17)),
    profit_margin: round2(col_double(stmt, 18)),
    item_count: col_int(stmt, 19),
    remark: col_str(stmt, 20),
    items,
    created_at: col_int64(stmt, 21),
  })
}

///|
pub fn Store::list_orders(
  self : Store,
  order_type~ : String = "all",
  warehouse_id~ : String = "all",
  keyword~ : String = "",
  limit~ : Int32 = 200,
) -> Array[StockOrder] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, order_no, order_type, warehouse_id, warehouse_name, target_warehouse_id, target_warehouse_name, partner_id, partner_name, recipient_id, recipient_name, operator_id, operator_name, biz_date, total_qty, total_amount, total_cost, total_profit, profit_margin, item_count, remark, created_at FROM stock_orders ORDER BY biz_date DESC, created_at DESC LIMIT ?1;",
  )
  defer finalize_quiet(stmt)
  bind_int(stmt, 1, if limit > 0 { limit } else { 200 })
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[StockOrder] = []
  while step_checked(stmt) {
    let otype = col_str(stmt, 2)
    let wh_id = col_str(stmt, 3)
    let t_wh_id = col_str(stmt, 5)
    if order_type != "" && order_type != "all" && otype != order_type {
      continue
    }
    if warehouse_id != "" &&
      warehouse_id != "all" &&
      wh_id != warehouse_id &&
      t_wh_id != warehouse_id {
      continue
    }
    let ord : StockOrder = {
      id: col_str(stmt, 0),
      order_no: col_str(stmt, 1),
      order_type: otype,
      warehouse_id: wh_id,
      warehouse_name: col_str(stmt, 4),
      target_warehouse_id: t_wh_id,
      target_warehouse_name: col_str(stmt, 6),
      partner_id: col_str(stmt, 7),
      partner_name: col_str(stmt, 8),
      recipient_id: col_int(stmt, 9),
      recipient_name: col_str(stmt, 10),
      operator_id: col_int(stmt, 11),
      operator_name: col_str(stmt, 12),
      biz_date: col_str(stmt, 13),
      total_qty: round2(col_double(stmt, 14)),
      total_amount: round2(col_double(stmt, 15)),
      total_cost: round2(col_double(stmt, 16)),
      total_profit: round2(col_double(stmt, 17)),
      profit_margin: round2(col_double(stmt, 18)),
      item_count: col_int(stmt, 19),
      remark: col_str(stmt, 20),
      items: [],
      created_at: col_int64(stmt, 21),
    }
    if kw != "" {
      let hit = ord.order_no.to_lower().contains(kw) ||
        ord.warehouse_name.to_lower().contains(kw) ||
        ord.target_warehouse_name.to_lower().contains(kw) ||
        ord.partner_name.to_lower().contains(kw) ||
        ord.recipient_name.to_lower().contains(kw) ||
        ord.remark.to_lower().contains(kw)
      if !hit {
        continue
      }
    }
    out.push(ord)
  }
  out
}

///|
/// Load all stock orders together with their line items (2 queries, no N+1) for unified search.
pub fn Store::list_all_orders_with_items(
  self : Store,
) -> Array[StockOrder] raise @plugin_kit.ApiFail {
  let items_by_order : Map[String, Array[StockOrderItem]] = Map([])
  let item_stmt = prepare_stmt(
    self.conn,
    "SELECT id, order_id, sku_id, sku_code, sku_name, unit, quantity, system_qty, actual_qty, diff_qty, unit_price, cost_price, line_amount, line_cost, line_profit, remark FROM stock_order_items ORDER BY id ASC;",
  )
  defer finalize_quiet(item_stmt)
  while step_checked(item_stmt) {
    let oid = col_str(item_stmt, 1)
    let item : StockOrderItem = {
      id: col_str(item_stmt, 0),
      order_id: oid,
      sku_id: col_str(item_stmt, 2),
      sku_code: col_str(item_stmt, 3),
      sku_name: col_str(item_stmt, 4),
      unit: col_str(item_stmt, 5),
      quantity: round2(col_double(item_stmt, 6)),
      system_qty: round2(col_double(item_stmt, 7)),
      actual_qty: round2(col_double(item_stmt, 8)),
      diff_qty: round2(col_double(item_stmt, 9)),
      unit_price: round2(col_double(item_stmt, 10)),
      cost_price: round4(col_double(item_stmt, 11)),
      line_amount: round2(col_double(item_stmt, 12)),
      line_cost: round2(col_double(item_stmt, 13)),
      line_profit: round2(col_double(item_stmt, 14)),
      remark: col_str(item_stmt, 15),
    }
    match items_by_order.get(oid) {
      Some(arr) => arr.push(item)
      None => items_by_order[oid] = [item]
    }
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, order_no, order_type, warehouse_id, warehouse_name, target_warehouse_id, target_warehouse_name, partner_id, partner_name, recipient_id, recipient_name, operator_id, operator_name, biz_date, total_qty, total_amount, total_cost, total_profit, profit_margin, item_count, remark, created_at FROM stock_orders ORDER BY biz_date DESC, created_at DESC;",
  )
  defer finalize_quiet(stmt)
  let out : Array[StockOrder] = []
  while step_checked(stmt) {
    let oid = col_str(stmt, 0)
    out.push({
      id: oid,
      order_no: col_str(stmt, 1),
      order_type: col_str(stmt, 2),
      warehouse_id: col_str(stmt, 3),
      warehouse_name: col_str(stmt, 4),
      target_warehouse_id: col_str(stmt, 5),
      target_warehouse_name: col_str(stmt, 6),
      partner_id: col_str(stmt, 7),
      partner_name: col_str(stmt, 8),
      recipient_id: col_int(stmt, 9),
      recipient_name: col_str(stmt, 10),
      operator_id: col_int(stmt, 11),
      operator_name: col_str(stmt, 12),
      biz_date: col_str(stmt, 13),
      total_qty: round2(col_double(stmt, 14)),
      total_amount: round2(col_double(stmt, 15)),
      total_cost: round2(col_double(stmt, 16)),
      total_profit: round2(col_double(stmt, 17)),
      profit_margin: round2(col_double(stmt, 18)),
      item_count: col_int(stmt, 19),
      remark: col_str(stmt, 20),
      items: items_by_order.get(oid).unwrap_or([]),
      created_at: col_int64(stmt, 21),
    })
  }
  out
}

///|
pub fn Store::list_ledger(
  self : Store,
  sku_id~ : String = "",
  warehouse_id~ : String = "all",
  order_type~ : String = "all",
  keyword~ : String = "",
  limit~ : Int32 = 300,
) -> Array[StockLedgerEntry] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, order_id, order_no, order_type, sku_id, sku_code, sku_name, unit, warehouse_id, warehouse_name, before_qty, delta_qty, after_qty, unit_cost, unit_price, amount, profit, partner_name, operator_id, operator_name, biz_date, remark, created_at FROM stock_ledger ORDER BY biz_date DESC, created_at DESC LIMIT ?1;",
  )
  defer finalize_quiet(stmt)
  bind_int(stmt, 1, if limit > 0 { limit } else { 300 })
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[StockLedgerEntry] = []
  while step_checked(stmt) {
    let sid = col_str(stmt, 4)
    let wh_id = col_str(stmt, 8)
    let otype = col_str(stmt, 3)
    if sku_id != "" && sku_id != "all" && sid != sku_id {
      continue
    }
    if warehouse_id != "" && warehouse_id != "all" && wh_id != warehouse_id {
      continue
    }
    if order_type != "" && order_type != "all" {
      if order_type == "transfer" {
        if otype != "transfer_in" && otype != "transfer_out" {
          continue
        }
      } else if order_type == "stocktake" {
        if otype != "stocktake_gain" && otype != "stocktake_loss" {
          continue
        }
      } else if otype != order_type {
        continue
      }
    }
    let entry : StockLedgerEntry = {
      id: col_str(stmt, 0),
      order_id: col_str(stmt, 1),
      order_no: col_str(stmt, 2),
      order_type: otype,
      sku_id: sid,
      sku_code: col_str(stmt, 5),
      sku_name: col_str(stmt, 6),
      unit: col_str(stmt, 7),
      warehouse_id: wh_id,
      warehouse_name: col_str(stmt, 9),
      before_qty: round2(col_double(stmt, 10)),
      delta_qty: round2(col_double(stmt, 11)),
      after_qty: round2(col_double(stmt, 12)),
      unit_cost: round4(col_double(stmt, 13)),
      unit_price: round2(col_double(stmt, 14)),
      amount: round2(col_double(stmt, 15)),
      profit: round2(col_double(stmt, 16)),
      partner_name: col_str(stmt, 17),
      operator_id: col_int(stmt, 18),
      operator_name: col_str(stmt, 19),
      biz_date: col_str(stmt, 20),
      remark: col_str(stmt, 21),
      created_at: col_int64(stmt, 22),
    }
    if kw != "" {
      let hit = entry.order_no.to_lower().contains(kw) ||
        entry.sku_code.to_lower().contains(kw) ||
        entry.sku_name.to_lower().contains(kw) ||
        entry.warehouse_name.to_lower().contains(kw) ||
        entry.partner_name.to_lower().contains(kw) ||
        entry.remark.to_lower().contains(kw)
      if !hit {
        continue
      }
    }
    out.push(entry)
  }
  out
}

// ============================================================
// Dashboard Analytics (Real Millisecond Dates, Profit & Turnover)
// ============================================================

///|
pub fn Store::get_dashboard(
  self : Store,
  days_req~ : Int32 = 7,
) -> DashboardData raise @plugin_kit.ApiFail {
  let days : Int32 = if days_req >= 30 { 30 } else { 7 }
  let now = @plugin_kit.now_ms()
  let start_date = date_days_ago_ms(now, days - 1)
  let date_30d_ago = date_days_ago_ms(now, 29)

  let skus = self.list_skus()
  let warehouses = self.list_warehouses()
  let total_orders = self.count_table("stock_orders")

  let mut total_stock_value = 0.0
  let mut total_stock_qty = 0.0
  let mut low_stock_count : Int32 = 0
  let mut over_stock_count : Int32 = 0
  let low_stock_skus : Array[Sku] = []
  let cat_map : Map[String, CategorySummary] = Map([])

  for s in skus {
    total_stock_value = round2(total_stock_value + s.stock_value)
    total_stock_qty = round2(total_stock_qty + s.total_stock)
    if s.is_low_stock {
      low_stock_count += 1
      low_stock_skus.push(s)
    }
    if s.is_over_stock {
      over_stock_count += 1
    }
    match cat_map.get(s.category) {
      Some(c) =>
        cat_map[s.category] = {
          category: c.category,
          sku_count: c.sku_count + 1,
          total_qty: round2(c.total_qty + s.total_stock),
          total_value: round2(c.total_value + s.stock_value),
        }
      None =>
        cat_map[s.category] = {
          category: s.category,
          sku_count: 1,
          total_qty: s.total_stock,
          total_value: s.stock_value,
        }
    }
  }
  // Sort low-stock SKUs by shortage gap desc
  low_stock_skus.sort_by((a, b) => {
    let gap_a = a.min_stock - a.total_stock
    let gap_b = b.min_stock - b.total_stock
    if gap_b > gap_a {
      1
    } else if gap_b < gap_a {
      -1
    } else {
      0
    }
  })

  // Build day buckets with guaranteed real UTC dates via millisecond timestamps
  let trend_map : Map[String, DailyTrendPoint] = Map([])
  let trend_dates : Array[String] = []
  for offset in 0..<days {
    let d_ago = days - 1 - offset
    let d_str = date_days_ago_ms(now, d_ago)
    trend_dates.push(d_str)
    trend_map[d_str] = {
      date: d_str,
      inbound_qty: 0.0,
      outbound_qty: 0.0,
      inbound_amount: 0.0,
      outbound_amount: 0.0,
      gross_profit: 0.0,
    }
  }

  let mut period_in_amt = 0.0
  let mut period_out_amt = 0.0
  let mut period_profit = 0.0

  // Aggregate daily ledger for the selected window
  let stmt_trend = prepare_stmt(
    self.conn,
    "SELECT biz_date, order_type, delta_qty, amount, profit FROM stock_ledger WHERE biz_date >= ?1;",
  )
  defer finalize_quiet(stmt_trend)
  bind_str(stmt_trend, 1, start_date)
  while step_checked(stmt_trend) {
    let d_str = col_str(stmt_trend, 0)
    let otype = col_str(stmt_trend, 1)
    let delta = col_double(stmt_trend, 2)
    let amt = col_double(stmt_trend, 3)
    let prof = col_double(stmt_trend, 4)

    if otype == "purchase_in" || otype == "stocktake_gain" {
      period_in_amt = round2(period_in_amt + amt)
      if trend_map.get(d_str) is Some(pt) {
        trend_map[d_str] = {
          ..pt,
          inbound_qty: round2(pt.inbound_qty + delta.abs()),
          inbound_amount: round2(pt.inbound_amount + amt),
        }
      }
    } else if otype == "sale_out" {
      period_out_amt = round2(period_out_amt + amt)
      period_profit = round2(period_profit + prof)
      if trend_map.get(d_str) is Some(pt) {
        trend_map[d_str] = {
          ..pt,
          outbound_qty: round2(pt.outbound_qty + delta.abs()),
          outbound_amount: round2(pt.outbound_amount + amt),
          gross_profit: round2(pt.gross_profit + prof),
        }
      }
    }
  }

  let trend : Array[DailyTrendPoint] = []
  for d_str in trend_dates {
    if trend_map.get(d_str) is Some(pt) {
      trend.push(pt)
    }
  }

  // Per-SKU sales gross profit summary (all time or period; use 30d/all sales)
  let profit_sql =
    #|SELECT
    #|  i.sku_id, i.sku_code, i.sku_name, s.category, i.unit,
    #|  COALESCE(SUM(i.quantity), 0) AS sold_qty,
    #|  COALESCE(SUM(i.line_amount), 0) AS rev,
    #|  COALESCE(SUM(i.line_cost), 0) AS cost,
    #|  COALESCE(SUM(i.line_profit), 0) AS prof
    #|FROM stock_order_items i
    #|INNER JOIN stock_orders o ON o.id = i.order_id
    #|LEFT JOIN skus s ON s.id = i.sku_id
    #|WHERE o.order_type = 'sale_out'
    #|GROUP BY i.sku_id
    #|ORDER BY prof DESC;
  let stmt_prof = prepare_stmt(self.conn, profit_sql)
  defer finalize_quiet(stmt_prof)
  let sku_profits : Array[SkuProfitSummary] = []
  while step_checked(stmt_prof) {
    let rev = round2(col_double(stmt_prof, 6))
    let cost = round2(col_double(stmt_prof, 7))
    let prof = round2(col_double(stmt_prof, 8))
    sku_profits.push({
      sku_id: col_str(stmt_prof, 0),
      sku_code: col_str(stmt_prof, 1),
      sku_name: col_str(stmt_prof, 2),
      category: col_str(stmt_prof, 3),
      unit: col_str(stmt_prof, 4),
      sold_qty: round2(col_double(stmt_prof, 5)),
      sales_revenue: rev,
      sales_cost: cost,
      gross_profit: prof,
      profit_margin: calc_profit_margin(prof, rev),
    })
  }

  // Slow-moving ranking: 30d outbound qty + last outbound date per SKU
  let out30_map : Map[String, Double] = Map([])
  let last_out_map : Map[String, String] = Map([])
  let stmt_out = prepare_stmt(
    self.conn,
    "SELECT sku_id, biz_date, ABS(delta_qty) FROM stock_ledger WHERE order_type = 'sale_out';",
  )
  defer finalize_quiet(stmt_out)
  while step_checked(stmt_out) {
    let sid = col_str(stmt_out, 0)
    let bdate = col_str(stmt_out, 1)
    let q = col_double(stmt_out, 2)
    if bdate >= date_30d_ago {
      out30_map[sid] = round2(out30_map.get(sid).unwrap_or(0.0) + q)
    }
    match last_out_map.get(sid) {
      Some(prev) if prev >= bdate => ()
      _ => last_out_map[sid] = bdate
    }
  }

  let slow_moving_skus : Array[SlowMovingItem] = []
  for s in skus {
    if s.total_stock <= 0.0 {
      continue
    }
    slow_moving_skus.push({
      sku_id: s.id,
      sku_code: s.sku_code,
      sku_name: s.name,
      category: s.category,
      unit: s.unit,
      total_stock: s.total_stock,
      stock_value: s.stock_value,
      outbound_30d: out30_map.get(s.id).unwrap_or(0.0),
      last_outbound_date: last_out_map.get(s.id).unwrap_or(""),
    })
  }
  slow_moving_skus.sort_by((a, b) => {
    if a.outbound_30d < b.outbound_30d {
      -1
    } else if a.outbound_30d > b.outbound_30d {
      1
    } else if b.stock_value > a.stock_value {
      1
    } else if b.stock_value < a.stock_value {
      -1
    } else {
      0
    }
  })
  let top_slow : Array[SlowMovingItem] = []
  for i in 0..<slow_moving_skus.length() {
    if i >= 6 {
      break
    }
    top_slow.push(slow_moving_skus[i])
  }

  let category_summary : Array[CategorySummary] = []
  for entry in cat_map {
    category_summary.push(entry.1)
  }
  category_summary.sort_by((a, b) => {
    if b.total_value > a.total_value {
      1
    } else if b.total_value < a.total_value {
      -1
    } else {
      0
    }
  })

  {
    days,
    total_stock_value,
    total_sku_count: skus.length(),
    total_stock_qty,
    low_stock_count,
    over_stock_count,
    period_inbound_amount: period_in_amt,
    period_outbound_amount: period_out_amt,
    period_gross_profit: period_profit,
    period_profit_margin: calc_profit_margin(period_profit, period_out_amt),
    total_orders_count: total_orders,
    trend,
    low_stock_skus,
    slow_moving_skus: top_slow,
    sku_profits,
    warehouse_summary: warehouses,
    category_summary,
  }
}

// ============================================================
// Low-Stock Alert Logs
// ============================================================

///|
pub fn Store::insert_alert_log(
  self : Store,
  log : AlertLog,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO alert_logs(id, dialog_id, sku_count, summary, triggered_by, triggered_by_name, sent_ok, created_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8);",
  )
  defer finalize_quiet(stmt)
  bind_str(stmt, 1, log.id)
  bind_int(stmt, 2, log.dialog_id)
  bind_int(stmt, 3, log.sku_count)
  bind_str(stmt, 4, log.summary)
  bind_int(stmt, 5, log.triggered_by)
  bind_str(stmt, 6, log.triggered_by_name)
  bind_int(stmt, 7, if log.sent_ok { 1 } else { 0 })
  bind_int64(stmt, 8, log.created_at)
  let _ = step_checked(stmt)
}

///|
pub fn Store::list_alert_logs(
  self : Store,
  limit~ : Int32 = 30,
) -> Array[AlertLog] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, dialog_id, sku_count, summary, triggered_by, triggered_by_name, sent_ok, created_at FROM alert_logs ORDER BY created_at DESC LIMIT ?1;",
  )
  defer finalize_quiet(stmt)
  bind_int(stmt, 1, if limit > 0 { limit } else { 30 })
  let out : Array[AlertLog] = []
  while step_checked(stmt) {
    out.push({
      id: col_str(stmt, 0),
      dialog_id: col_int(stmt, 1),
      sku_count: col_int(stmt, 2),
      summary: col_str(stmt, 3),
      triggered_by: col_int(stmt, 4),
      triggered_by_name: col_str(stmt, 5),
      sent_ok: col_int(stmt, 6) != 0,
      created_at: col_int64(stmt, 7),
    })
  }
  out
}
