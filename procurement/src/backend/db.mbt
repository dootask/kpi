///|
/// SQLite WAL persistence layer for Procurement Management.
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
fn bind_double(stmt : @sqlite3.Statement, index : Int32, val : Double) -> Unit {
  stmt.bind(index~, @sqlite3.Real(val)) catch { _ => () }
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
fn make_id(prefix : String, seq : Int64) -> String {
  "\{prefix}_\{@plugin_kit.now_ms()}_\{seq}"
}

///|
let id_counter : Ref[Int64] = { val: 100L }

///|
fn next_id(prefix : String) -> String {
  id_counter.val = id_counter.val + 1L
  make_id(prefix, id_counter.val)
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
  store.run_v2_migrations()
  if !skip_seed {
    store.seed_if_empty()
    store.seed_v2_if_empty()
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
      #|CREATE TABLE IF NOT EXISTS suppliers (
      #|  id TEXT PRIMARY KEY,
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  category TEXT NOT NULL DEFAULT 'office',
      #|  contact_name TEXT NOT NULL DEFAULT '',
      #|  contact_phone TEXT NOT NULL DEFAULT '',
      #|  contact_email TEXT NOT NULL DEFAULT '',
      #|  payment_terms TEXT NOT NULL DEFAULT '月结30天',
      #|  settlement_days INTEGER NOT NULL DEFAULT 30,
      #|  bank_name TEXT NOT NULL DEFAULT '',
      #|  bank_account TEXT NOT NULL DEFAULT '',
      #|  tax_id TEXT NOT NULL DEFAULT '',
      #|  tier TEXT NOT NULL DEFAULT 'A',
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  service_score REAL NOT NULL DEFAULT 4.5,
      #|  base_on_time_rate REAL NOT NULL DEFAULT 95.0,
      #|  base_qc_pass_rate REAL NOT NULL DEFAULT 98.0,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS item_price_history (
      #|  id TEXT PRIMARY KEY,
      #|  item_name TEXT NOT NULL,
      #|  spec TEXT NOT NULL DEFAULT '',
      #|  unit TEXT NOT NULL DEFAULT '台',
      #|  unit_price REAL NOT NULL,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  supplier_id TEXT NOT NULL DEFAULT '',
      #|  supplier_name TEXT NOT NULL DEFAULT '',
      #|  po_id TEXT NOT NULL DEFAULT '',
      #|  po_no TEXT NOT NULL DEFAULT '',
      #|  purchased_at TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_price_history_item ON item_price_history(item_name, purchased_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS purchase_requests (
      #|  id TEXT PRIMARY KEY,
      #|  pr_no TEXT NOT NULL UNIQUE,
      #|  title TEXT NOT NULL,
      #|  department TEXT NOT NULL DEFAULT '',
      #|  requester_id INTEGER NOT NULL DEFAULT 0,
      #|  requester_name TEXT NOT NULL DEFAULT '',
      #|  approver_id INTEGER NOT NULL DEFAULT 0,
      #|  approver_name TEXT NOT NULL DEFAULT '',
      #|  needed_date TEXT NOT NULL DEFAULT '',
      #|  urgency TEXT NOT NULL DEFAULT 'normal',
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  estimated_total REAL NOT NULL DEFAULT 0,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  reject_reason TEXT NOT NULL DEFAULT '',
      #|  selected_quote_id TEXT NOT NULL DEFAULT '',
      #|  po_id TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS pr_items (
      #|  id TEXT PRIMARY KEY,
      #|  pr_id TEXT NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
      #|  line_no INTEGER NOT NULL DEFAULT 1,
      #|  item_name TEXT NOT NULL,
      #|  spec TEXT NOT NULL DEFAULT '',
      #|  unit TEXT NOT NULL DEFAULT '件',
      #|  quantity REAL NOT NULL DEFAULT 1,
      #|  estimated_unit_price REAL NOT NULL DEFAULT 0,
      #|  estimated_amount REAL NOT NULL DEFAULT 0,
      #|  remark TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_pr_items_pr ON pr_items(pr_id);
      #|
      #|CREATE TABLE IF NOT EXISTS supplier_quotes (
      #|  id TEXT PRIMARY KEY,
      #|  pr_id TEXT NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
      #|  supplier_id TEXT NOT NULL,
      #|  supplier_name TEXT NOT NULL,
      #|  tax_rate REAL NOT NULL DEFAULT 13.0,
      #|  delivery_days INTEGER NOT NULL DEFAULT 7,
      #|  payment_terms TEXT NOT NULL DEFAULT '',
      #|  warranty_terms TEXT NOT NULL DEFAULT '',
      #|  subtotal REAL NOT NULL DEFAULT 0,
      #|  tax_amount REAL NOT NULL DEFAULT 0,
      #|  total_amount REAL NOT NULL DEFAULT 0,
      #|  is_selected INTEGER NOT NULL DEFAULT 0,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  quoted_at TEXT NOT NULL,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_supplier_quotes_pr ON supplier_quotes(pr_id);
      #|
      #|CREATE TABLE IF NOT EXISTS supplier_quote_items (
      #|  id TEXT PRIMARY KEY,
      #|  quote_id TEXT NOT NULL REFERENCES supplier_quotes(id) ON DELETE CASCADE,
      #|  pr_item_id TEXT NOT NULL,
      #|  unit_price REAL NOT NULL DEFAULT 0,
      #|  line_total REAL NOT NULL DEFAULT 0,
      #|  remark TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_quote_items_quote ON supplier_quote_items(quote_id);
      #|
      #|CREATE TABLE IF NOT EXISTS purchase_orders (
      #|  id TEXT PRIMARY KEY,
      #|  po_no TEXT NOT NULL UNIQUE,
      #|  pr_id TEXT NOT NULL DEFAULT '',
      #|  pr_no TEXT NOT NULL DEFAULT '',
      #|  quote_id TEXT NOT NULL DEFAULT '',
      #|  supplier_id TEXT NOT NULL,
      #|  supplier_name TEXT NOT NULL,
      #|  department TEXT NOT NULL DEFAULT '',
      #|  buyer_id INTEGER NOT NULL DEFAULT 0,
      #|  buyer_name TEXT NOT NULL DEFAULT '',
      #|  approver_id INTEGER NOT NULL DEFAULT 0,
      #|  approver_name TEXT NOT NULL DEFAULT '',
      #|  order_date TEXT NOT NULL,
      #|  expected_delivery_date TEXT NOT NULL DEFAULT '',
      #|  actual_delivery_date TEXT NOT NULL DEFAULT '',
      #|  payment_terms TEXT NOT NULL DEFAULT '',
      #|  warranty_terms TEXT NOT NULL DEFAULT '',
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  tax_rate REAL NOT NULL DEFAULT 13.0,
      #|  subtotal REAL NOT NULL DEFAULT 0,
      #|  tax_amount REAL NOT NULL DEFAULT 0,
      #|  total_amount REAL NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL DEFAULT 'pending_confirm',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS po_items (
      #|  id TEXT PRIMARY KEY,
      #|  po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      #|  pr_item_id TEXT NOT NULL DEFAULT '',
      #|  line_no INTEGER NOT NULL DEFAULT 1,
      #|  item_name TEXT NOT NULL,
      #|  spec TEXT NOT NULL DEFAULT '',
      #|  unit TEXT NOT NULL DEFAULT '件',
      #|  quantity REAL NOT NULL DEFAULT 1,
      #|  unit_price REAL NOT NULL DEFAULT 0,
      #|  tax_rate REAL NOT NULL DEFAULT 13.0,
      #|  line_subtotal REAL NOT NULL DEFAULT 0,
      #|  line_tax REAL NOT NULL DEFAULT 0,
      #|  line_total REAL NOT NULL DEFAULT 0,
      #|  received_qty REAL NOT NULL DEFAULT 0,
      #|  qualified_qty REAL NOT NULL DEFAULT 0,
      #|  defect_qty REAL NOT NULL DEFAULT 0
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_po_items_po ON po_items(po_id);
      #|
      #|CREATE TABLE IF NOT EXISTS receipts (
      #|  id TEXT PRIMARY KEY,
      #|  grn_no TEXT NOT NULL UNIQUE,
      #|  po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      #|  po_no TEXT NOT NULL DEFAULT '',
      #|  supplier_id TEXT NOT NULL DEFAULT '',
      #|  supplier_name TEXT NOT NULL DEFAULT '',
      #|  received_date TEXT NOT NULL,
      #|  receiver_id INTEGER NOT NULL DEFAULT 0,
      #|  receiver_name TEXT NOT NULL DEFAULT '',
      #|  inspector_id INTEGER NOT NULL DEFAULT 0,
      #|  inspector_name TEXT NOT NULL DEFAULT '',
      #|  qc_status TEXT NOT NULL DEFAULT 'passed',
      #|  defect_reason TEXT NOT NULL DEFAULT '',
      #|  handling_note TEXT NOT NULL DEFAULT '',
      #|  task_converted INTEGER NOT NULL DEFAULT 0,
      #|  task_title TEXT NOT NULL DEFAULT '',
      #|  task_converted_at TEXT NOT NULL DEFAULT '',
      #|  task_converted_by INTEGER NOT NULL DEFAULT 0,
      #|  attachments_json TEXT NOT NULL DEFAULT '[]',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_receipts_po ON receipts(po_id);
      #|
      #|CREATE TABLE IF NOT EXISTS receipt_items (
      #|  id TEXT PRIMARY KEY,
      #|  receipt_id TEXT NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      #|  po_item_id TEXT NOT NULL,
      #|  item_name TEXT NOT NULL,
      #|  spec TEXT NOT NULL DEFAULT '',
      #|  unit TEXT NOT NULL DEFAULT '件',
      #|  ordered_qty REAL NOT NULL DEFAULT 0,
      #|  received_qty REAL NOT NULL DEFAULT 0,
      #|  qualified_qty REAL NOT NULL DEFAULT 0,
      #|  defect_qty REAL NOT NULL DEFAULT 0,
      #|  defect_note TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_receipt_items_receipt ON receipt_items(receipt_id);
      #|
      #|CREATE TABLE IF NOT EXISTS accounts_payable (
      #|  id TEXT PRIMARY KEY,
      #|  ap_no TEXT NOT NULL UNIQUE,
      #|  po_id TEXT NOT NULL,
      #|  po_no TEXT NOT NULL DEFAULT '',
      #|  supplier_id TEXT NOT NULL DEFAULT '',
      #|  supplier_name TEXT NOT NULL DEFAULT '',
      #|  total_amount REAL NOT NULL DEFAULT 0,
      #|  paid_amount REAL NOT NULL DEFAULT 0,
      #|  unpaid_amount REAL NOT NULL DEFAULT 0,
      #|  due_date TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'unpaid',
      #|  invoice_no TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_ap_po ON accounts_payable(po_id);
      #|
      #|CREATE TABLE IF NOT EXISTS ap_payments (
      #|  id TEXT PRIMARY KEY,
      #|  ap_id TEXT NOT NULL REFERENCES accounts_payable(id) ON DELETE CASCADE,
      #|  payment_date TEXT NOT NULL,
      #|  amount REAL NOT NULL,
      #|  method TEXT NOT NULL DEFAULT 'bank_transfer',
      #|  voucher_no TEXT NOT NULL DEFAULT '',
      #|  operator_id INTEGER NOT NULL DEFAULT 0,
      #|  operator_name TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_ap_payments_ap ON ap_payments(ap_id);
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
fn Store::count_table(
  self : Store,
  table : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM \{table}")
  let mut n : Int32 = 0
  try {
    if stmt.step() {
      n = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("count_table failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  n
}

///|
fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_settings WHERE key = ?1")
  bind_str(stmt, 1, key)
  let mut out : String? = None
  try {
    if stmt.step() {
      out = Some(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::set_setting(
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
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let token = self.get_setting("bot_token").unwrap_or("")
  let name = self.get_setting("bot_name").unwrap_or(DEFAULT_BOT_NAME)
  let uid_str = self.get_setting("bot_userid").unwrap_or("")
  let userid : Int32? = if uid_str == "" {
    None
  } else {
    let n = @string.parse_int(uid_str) catch { _ => 0 }
    if n > 0 { Some(n) } else { None }
  }
  { userid, token, name }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_setting("bot_token", cfg.token)
  self.set_setting("bot_name", cfg.name)
  match cfg.userid {
    Some(id) => self.set_setting("bot_userid", id.to_string())
    None => self.set_setting("bot_userid", "")
  }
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
    "INSERT INTO known_admins(userid, seen_at) VALUES (?1, ?2) ON CONFLICT(userid) DO UPDATE SET seen_at = excluded.seen_at",
  )
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::list_known_admins(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT userid FROM known_admins")
  let out : Array[Int32] = []
  try {
    while stmt.step() {
      let uid = col_int(stmt, 0)
      if uid > 0 {
        out.push(uid)
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Seed realistic demonstration data on first startup when database is empty.
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("suppliers") > 0 || self.count_table("purchase_requests") > 0 {
    return
  }
  let today = today_iso_date()
  let now = @plugin_kit.now_iso()
  let d_minus_45 = add_days_iso(today, -45)
  let d_minus_30 = add_days_iso(today, -30)
  let d_minus_18 = add_days_iso(today, -18)
  let d_minus_12 = add_days_iso(today, -12)
  let d_minus_8 = add_days_iso(today, -8)
  let d_minus_4 = add_days_iso(today, -4)
  let d_minus_2 = add_days_iso(today, -2)
  let d_plus_7 = add_days_iso(today, 7)
  let d_plus_12 = add_days_iso(today, 12)
  let d_plus_15 = add_days_iso(today, 15)
  let d_plus_20 = add_days_iso(today, 20)
  let d_plus_25 = add_days_iso(today, 25)

  // 1. Seed 4 Suppliers with performance baselines
  let insert_sup = fn(
    id : String,
    code : String,
    name : String,
    category : String,
    contact : String,
    phone : String,
    email : String,
    terms : String,
    days : Int32,
    bank : String,
    acct : String,
    tax_id : String,
    tier : String,
    svc : Double,
    ot : Double,
    qc : Double,
    notes : String,
  ) raise @plugin_kit.ApiFail {
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO suppliers(
        #|  id, code, name, category, contact_name, contact_phone, contact_email,
        #|  payment_terms, settlement_days, bank_name, bank_account, tax_id,
        #|  tier, status, service_score, base_on_time_rate, base_qc_pass_rate,
        #|  notes, created_by, created_at, updated_at
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,'active',?14,?15,?16,?17,1,?18,?18)
      ),
    )
    bind_str(s, 1, id)
    bind_str(s, 2, code)
    bind_str(s, 3, name)
    bind_str(s, 4, category)
    bind_str(s, 5, contact)
    bind_str(s, 6, phone)
    bind_str(s, 7, email)
    bind_str(s, 8, terms)
    bind_int(s, 9, days)
    bind_str(s, 10, bank)
    bind_str(s, 11, acct)
    bind_str(s, 12, tax_id)
    bind_str(s, 13, tier)
    bind_double(s, 14, svc)
    bind_double(s, 15, ot)
    bind_double(s, 16, qc)
    bind_str(s, 17, notes)
    bind_str(s, 18, now)
    step_and_finalize(s)
  }

  insert_sup(
    "sup_seed_1", "SUP-001", "华创智联科技有限公司", "it_hardware",
    "周明远", "138-0192-4510", "zhoumy@huachuang-tech.example",
    "月结30天", 30, "招商银行深圳科技园支行", "7559 0284 1109 302", "91440300MA5D91028X",
    "S", 4.9, 97.5, 96.8, "核心IT硬件与企业级网络设备直供商，支持48小时备机响应",
  )
  insert_sup(
    "sup_seed_2", "SUP-002", "德邦办公供应链有限公司", "office",
    "林舒雅", "139-2241-8830", "linshuya@debang-office.example",
    "月结15天", 15, "中国工商银行上海浦东支行", "1001 2849 0930 112", "91310115MA1K38472A",
    "A", 4.6, 93.0, 98.5, "办公家具、显示终端与日常行政耗材协议供应商",
  )
  insert_sup(
    "sup_seed_3", "SUP-003", "云帆工业器材股份有限公司", "industrial",
    "陈建国", "137-6012-7749", "chenjg@yunfan-ind.example",
    "验收后30天付款", 30, "中国建设银行苏州园区支行", "3220 1988 6340 521", "91320594MA1W73829Q",
    "B", 4.1, 82.0, 88.5, "产线工具、防静电耗材与机房辅材供应商，批量单价有优势",
  )
  insert_sup(
    "sup_seed_4", "SUP-004", "星河云数软件服务有限公司", "software",
    "赵嘉宁", "136-5108-9204", "zhaojn@xinghe-cloud.example",
    "预付30%验收付70%", 20, "交通银行北京中关村支行", "1100 6077 0180 994", "91110108MA01B9201M",
    "A", 4.7, 94.0, 97.0, "企业软件授权、安全合规工具与年度技术支持服务商",
  )

  // 2. Seed Historical Item Price Baselines
  let insert_hist = fn(
    id : String,
    name : String,
    spec : String,
    unit : String,
    price : Double,
    sup_id : String,
    sup_name : String,
    po_no : String,
    pdate : String,
  ) raise @plugin_kit.ApiFail {
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO item_price_history(
        #|  id, item_name, spec, unit, unit_price, currency,
        #|  supplier_id, supplier_name, po_id, po_no, purchased_at, created_at
        #|) VALUES (?1,?2,?3,?4,?5,'CNY',?6,?7,'',?8,?9,?10)
      ),
    )
    bind_str(s, 1, id)
    bind_str(s, 2, name)
    bind_str(s, 3, spec)
    bind_str(s, 4, unit)
    bind_double(s, 5, price)
    bind_str(s, 6, sup_id)
    bind_str(s, 7, sup_name)
    bind_str(s, 8, po_no)
    bind_str(s, 9, pdate)
    bind_str(s, 10, now)
    step_and_finalize(s)
  }

  insert_hist(
    "hist_seed_1", "ThinkPad X1 Carbon Gen12 笔记本", "i7-155U / 32G / 1TB SSD", "台",
    11200.0, "sup_seed_1", "华创智联科技有限公司", "PO-202609-018", d_minus_45,
  )
  insert_hist(
    "hist_seed_2", "27寸 4K IPS 专业显示器", "3840×2160 / Type-C 90W", "台",
    2450.0, "sup_seed_2", "德邦办公供应链有限公司", "PO-202610-009", d_minus_30,
  )
  insert_hist(
    "hist_seed_3", "人体工学办公椅 Pro", "全网透气 / 4D扶手 / 铝合金脚", "把",
    1680.0, "sup_seed_2", "德邦办公供应链有限公司", "PO-202608-011", d_minus_45,
  )
  insert_hist(
    "hist_seed_4", "千兆企业级 PoE 交换机 24口", "24电口+4万兆光口 / 370W", "台",
    3250.0, "sup_seed_1", "华创智联科技有限公司", "PO-202607-004", d_minus_45,
  )
  insert_hist(
    "hist_seed_5", "A4 80g 复印纸（5包/箱）", "80g高白 / 2500张/箱", "箱",
    128.0, "sup_seed_2", "德邦办公供应链有限公司", "PO-202610-022", d_minus_30,
  )
  insert_hist(
    "hist_seed_6", "防静电工业检修工具箱", "68件套 / 绝缘防磁", "套",
    620.0, "sup_seed_3", "云帆工业器材股份有限公司", "PO-202609-014", d_minus_45,
  )

  // 3. Seed 4 Purchase Requests (PR-1 has 3 complete supplier quotes!)
  let insert_pr = fn(
    id : String,
    pr_no : String,
    title : String,
    dept : String,
    req_id : Int32,
    req_name : String,
    app_id : Int32,
    app_name : String,
    needed : String,
    urgency : String,
    status : String,
    est_total : Double,
    reason : String,
    sel_quote : String,
    po_id : String,
  ) raise @plugin_kit.ApiFail {
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO purchase_requests(
        #|  id, pr_no, title, department, requester_id, requester_name,
        #|  approver_id, approver_name, needed_date, urgency, status, currency,
        #|  estimated_total, reason, reject_reason, selected_quote_id, po_id,
        #|  created_by, created_at, updated_at
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'CNY',?12,?13,'',?14,?15,?5,?16,?16)
      ),
    )
    bind_str(s, 1, id)
    bind_str(s, 2, pr_no)
    bind_str(s, 3, title)
    bind_str(s, 4, dept)
    bind_int(s, 5, req_id)
    bind_str(s, 6, req_name)
    bind_int(s, 7, app_id)
    bind_str(s, 8, app_name)
    bind_str(s, 9, needed)
    bind_str(s, 10, urgency)
    bind_str(s, 11, status)
    bind_double(s, 12, est_total)
    bind_str(s, 13, reason)
    bind_str(s, 14, sel_quote)
    bind_str(s, 15, po_id)
    bind_str(s, 16, now)
    step_and_finalize(s)
  }

  let insert_pr_item = fn(
    id : String,
    pr_id : String,
    line_no : Int32,
    name : String,
    spec : String,
    unit : String,
    qty : Double,
    est_price : Double,
    remark : String,
  ) raise @plugin_kit.ApiFail {
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO pr_items(
        #|  id, pr_id, line_no, item_name, spec, unit,
        #|  quantity, estimated_unit_price, estimated_amount, remark
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
      ),
    )
    bind_str(s, 1, id)
    bind_str(s, 2, pr_id)
    bind_int(s, 3, line_no)
    bind_str(s, 4, name)
    bind_str(s, 5, spec)
    bind_str(s, 6, unit)
    bind_double(s, 7, qty)
    bind_double(s, 8, est_price)
    bind_double(s, 9, round2(qty * est_price))
    bind_str(s, 10, remark)
    step_and_finalize(s)
  }

  // PR-1: Comparing (with 3 supplier quotes!)
  insert_pr(
    "pr_seed_1", "PR-202612-001", "研发中心 Q4 笔记本与4K显示器增配", "研发中心",
    1, "张明", 1, "李薇", d_plus_12, "urgent", "comparing", 92000.0,
    "新入职研发工程师 6 人配备开发终端及双屏显示器，要求本月内到货",
    "qt_seed_1", "",
  )
  insert_pr_item(
    "pri_seed_1a", "pr_seed_1", 1, "ThinkPad X1 Carbon Gen12 笔记本",
    "i7-155U / 32G / 1TB SSD", "台", 6.0, 11200.0, "需预装正版系统",
  )
  insert_pr_item(
    "pri_seed_1b", "pr_seed_1", 2, "27寸 4K IPS 专业显示器",
    "3840×2160 / Type-C 90W", "台", 10.0, 2480.0, "支持菊花链扩展",
  )

  // PR-2: Pending Approval
  insert_pr(
    "pr_seed_2", "PR-202612-002", "新办公区人体工学椅与会议白板采购", "行政综合部",
    1, "王晨", 1, "李薇", d_plus_20, "normal", "pending_approval", 28560.0,
    "B座新扩容办公区 15 个工位座椅及 2 块移动磁吸白板",
    "", "",
  )
  insert_pr_item(
    "pri_seed_2a", "pr_seed_2", 1, "人体工学办公椅 Pro",
    "全网透气 / 4D扶手 / 铝合金脚", "把", 15.0, 1680.0, "黑色网布",
  )
  insert_pr_item(
    "pri_seed_2b", "pr_seed_2", 2, "双面磁吸移动玻璃白板",
    "1800×1200mm / 带静音刹车轮", "块", 2.0, 1680.0, "附白板笔套装",
  )

  // PR-3: Ordered (already converted to PO-1)
  insert_pr(
    "pr_seed_3", "PR-202612-003", "机房核心网络交换机升级采购", "运维架构部",
    1, "刘洋", 1, "李薇", d_minus_4, "critical", "ordered", 38400.0,
    "主干机房千兆交换机扩容替换，提升 PoE 供电冗余",
    "", "po_seed_1",
  )
  insert_pr_item(
    "pri_seed_3a", "pr_seed_3", 1, "千兆企业级 PoE 交换机 24口",
    "24电口+4万兆光口 / 370W", "台", 12.0, 3200.0, "含机架耳与万兆光模块",
  )

  // PR-4: Draft
  insert_pr(
    "pr_seed_4", "PR-202612-004", "年度办公耗材与打印纸补货计划", "行政综合部",
    1, "王晨", 1, "李薇", d_plus_25, "normal", "draft", 8960.0,
    "季度常规耗材补库，保证各楼层打印站不断档",
    "", "",
  )
  insert_pr_item(
    "pri_seed_4a", "pr_seed_4", 1, "A4 80g 复印纸（5包/箱）",
    "80g高白 / 2500张/箱", "箱", 50.0, 128.0, "分两次送货",
  )
  insert_pr_item(
    "pri_seed_4b", "pr_seed_4", 2, "激光打印机原装硒鼓",
    "高容黑色 / 8000页", "支", 8.0, 320.0, "需提供防伪溯源码",
  )

  // 4. Seed 3 Supplier Quotes for PR-1 (complete comparison matrix!)
  let insert_quote = fn(
    id : String,
    pr_id : String,
    sup_id : String,
    sup_name : String,
    tax_rate : Double,
    days : Int32,
    terms : String,
    warranty : String,
    selected : Int32,
    notes : String,
    p1 : Double,
    p2 : Double,
  ) raise @plugin_kit.ApiFail {
    let l1 = round2(6.0 * p1)
    let l2 = round2(10.0 * p2)
    let (sub, tax, tot) = compute_tax_totals(l1 + l2, tax_rate)
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO supplier_quotes(
        #|  id, pr_id, supplier_id, supplier_name, tax_rate, delivery_days,
        #|  payment_terms, warranty_terms, subtotal, tax_amount, total_amount,
        #|  is_selected, notes, quoted_at, created_by, created_at
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,1,?15)
      ),
    )
    bind_str(s, 1, id)
    bind_str(s, 2, pr_id)
    bind_str(s, 3, sup_id)
    bind_str(s, 4, sup_name)
    bind_double(s, 5, tax_rate)
    bind_int(s, 6, days)
    bind_str(s, 7, terms)
    bind_str(s, 8, warranty)
    bind_double(s, 9, sub)
    bind_double(s, 10, tax)
    bind_double(s, 11, tot)
    bind_int(s, 12, selected)
    bind_str(s, 13, notes)
    bind_str(s, 14, d_minus_2)
    bind_str(s, 15, now)
    step_and_finalize(s)

    let qi1 = prepare_stmt(
      self.conn,
      "INSERT INTO supplier_quote_items(id, quote_id, pr_item_id, unit_price, line_total, remark) VALUES (?1,?2,'pri_seed_1a',?3,?4,'')",
    )
    bind_str(qi1, 1, "\{id}_a")
    bind_str(qi1, 2, id)
    bind_double(qi1, 3, p1)
    bind_double(qi1, 4, l1)
    step_and_finalize(qi1)

    let qi2 = prepare_stmt(
      self.conn,
      "INSERT INTO supplier_quote_items(id, quote_id, pr_item_id, unit_price, line_total, remark) VALUES (?1,?2,'pri_seed_1b',?3,?4,'')",
    )
    bind_str(qi2, 1, "\{id}_b")
    bind_str(qi2, 2, id)
    bind_double(qi2, 3, p2)
    bind_double(qi2, 4, l2)
    step_and_finalize(qi2)
  }

  // Quote 1: 华创智联 (Laptop lowest at 10,850 [-3.1% vs hist], total lowest, selected)
  insert_quote(
    "qt_seed_1", "pr_seed_1", "sup_seed_1", "华创智联科技有限公司",
    13.0, 4, "月结30天", "3年上门质保 + 48h备机", 1,
    "笔记本批量直供优惠，现货4天内送达", 10850.0, 2380.0,
  )
  // Quote 2: 德邦办公供应链 (Monitor lowest at 2,290 [-6.5% vs hist], slightly higher laptop)
  insert_quote(
    "qt_seed_2", "pr_seed_1", "sup_seed_2", "德邦办公供应链有限公司",
    13.0, 6, "月结15天", "3年原厂联保", 0,
    "显示器渠道特价，整单含免费送货上楼", 11350.0, 2290.0,
  )
  // Quote 3: 云帆工业器材 (Higher tax-inclusive total, 9% tax but higher base prices)
  insert_quote(
    "qt_seed_3", "pr_seed_1", "sup_seed_3", "云帆工业器材股份有限公司",
    13.0, 8, "验收后30天付款", "2年质保", 0,
    "需调货，交期8个工作日", 11500.0, 2520.0,
  )

  // 5. Seed 3 Purchase Orders
  let insert_po = fn(
    id : String,
    po_no : String,
    pr_id : String,
    pr_no : String,
    sup_id : String,
    sup_name : String,
    dept : String,
    odate : String,
    exp_date : String,
    act_date : String,
    terms : String,
    warranty : String,
    tax_rate : Double,
    sub : Double,
    status : String,
    notes : String,
  ) raise @plugin_kit.ApiFail {
    let (csub, tax, tot) = compute_tax_totals(sub, tax_rate)
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO purchase_orders(
        #|  id, po_no, pr_id, pr_no, quote_id, supplier_id, supplier_name,
        #|  department, buyer_id, buyer_name, approver_id, approver_name,
        #|  order_date, expected_delivery_date, actual_delivery_date,
        #|  payment_terms, warranty_terms, currency, tax_rate, subtotal, tax_amount, total_amount,
        #|  status, notes, created_by, created_at, updated_at
        #|) VALUES (?1,?2,?3,?4,'',?5,?6,?7,1,'张明',1,'李薇',?8,?9,?10,?11,?12,'CNY',?13,?14,?15,?16,?17,?18,1,?19,?19)
      ),
    )
    bind_str(s, 1, id)
    bind_str(s, 2, po_no)
    bind_str(s, 3, pr_id)
    bind_str(s, 4, pr_no)
    bind_str(s, 5, sup_id)
    bind_str(s, 6, sup_name)
    bind_str(s, 7, dept)
    bind_str(s, 8, odate)
    bind_str(s, 9, exp_date)
    bind_str(s, 10, act_date)
    bind_str(s, 11, terms)
    bind_str(s, 12, warranty)
    bind_double(s, 13, tax_rate)
    bind_double(s, 14, csub)
    bind_double(s, 15, tax)
    bind_double(s, 16, tot)
    bind_str(s, 17, status)
    bind_str(s, 18, notes)
    bind_str(s, 19, now)
    step_and_finalize(s)
  }

  let insert_po_item = fn(
    id : String,
    po_id : String,
    line_no : Int32,
    name : String,
    spec : String,
    unit : String,
    qty : Double,
    price : Double,
    tax_rate : Double,
    recv : Double,
    qual : Double,
    def : Double,
  ) raise @plugin_kit.ApiFail {
    let (lsub, ltax, ltot) = compute_tax_totals(qty * price, tax_rate)
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO po_items(
        #|  id, po_id, pr_item_id, line_no, item_name, spec, unit,
        #|  quantity, unit_price, tax_rate, line_subtotal, line_tax, line_total,
        #|  received_qty, qualified_qty, defect_qty
        #|) VALUES (?1,?2,'',?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)
      ),
    )
    bind_str(s, 1, id)
    bind_str(s, 2, po_id)
    bind_int(s, 3, line_no)
    bind_str(s, 4, name)
    bind_str(s, 5, spec)
    bind_str(s, 6, unit)
    bind_double(s, 7, qty)
    bind_double(s, 8, price)
    bind_double(s, 9, tax_rate)
    bind_double(s, 10, lsub)
    bind_double(s, 11, ltax)
    bind_double(s, 12, ltot)
    bind_double(s, 13, recv)
    bind_double(s, 14, qual)
    bind_double(s, 15, def)
    step_and_finalize(s)
  }

  // PO-1: Partial received with QC anomaly (12 ordered, 10 received: 8 qualified, 2 defective!)
  insert_po(
    "po_seed_1", "PO-202612-001", "pr_seed_3", "PR-202612-003",
    "sup_seed_1", "华创智联科技有限公司", "运维架构部",
    d_minus_12, d_minus_2, d_minus_2, "月结30天", "3年原厂质保",
    13.0, 37600.0, "partial_received", "首批次10台已到货，其中2台存在PoE供电异常待换新",
  )
  insert_po_item(
    "poi_seed_1a", "po_seed_1", 1, "千兆企业级 PoE 交换机 24口",
    "24电口+4万兆光口 / 370W", "台", 12.0, 3133.33, 13.0, 10.0, 8.0, 2.0,
  )

  // PO-2: Completed (100% qualified)
  insert_po(
    "po_seed_2", "PO-202612-002", "", "",
    "sup_seed_2", "德邦办公供应链有限公司", "行政综合部",
    d_minus_30, d_minus_18, d_minus_18, "月结15天", "3年质保",
    13.0, 25800.0, "completed", "全部会议室显示终端已签收并安装验收通过",
  )
  insert_po_item(
    "poi_seed_2a", "po_seed_2", 1, "75寸 4K 会议智能交互大屏",
    "4K防眩光 / 无线投屏 / 移动支架", "台", 3.0, 8600.0, 13.0, 3.0, 3.0, 0.0,
  )

  // PO-3: Ordered (awaiting delivery)
  insert_po(
    "po_seed_3", "PO-202612-003", "", "",
    "sup_seed_3", "云帆工业器材股份有限公司", "生产测试部",
    d_minus_4, d_plus_7, "", "验收后30天付款", "1年质保",
    13.0, 12400.0, "ordered", "防静电工装与检修工具箱，等待供应商发货",
  )
  insert_po_item(
    "poi_seed_3a", "po_seed_3", 1, "防静电工业检修工具箱",
    "68件套 / 绝缘防磁", "套", 20.0, 620.0, 13.0, 0.0, 0.0, 0.0,
  )

  // 6. Seed 2 Goods Receipts / QC Records (1 with QC anomaly ready for addTask!)
  let r1 = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO receipts(
      #|  id, grn_no, po_id, po_no, supplier_id, supplier_name, received_date,
      #|  receiver_id, receiver_name, inspector_id, inspector_name,
      #|  qc_status, defect_reason, handling_note, task_converted, task_title,
      #|  task_converted_at, task_converted_by, attachments_json, created_by, created_at
      #|) VALUES (
      #|  'rc_seed_1','GRN-202612-001','po_seed_1','PO-202612-001',
      #|  'sup_seed_1','华创智联科技有限公司',?1,
      #|  1,'刘洋',1,'张明',
      #|  'partial_issue','2台交换机 17-24 号口 PoE 供电自检失败，风扇异响超标',
      #|  '已隔离不良品并通知供应商 48 小时内安排 RMA 换新补发',
      #|  0,'','',0,'[]',1,?2
      #|)
    ),
  )
  bind_str(r1, 1, d_minus_2)
  bind_str(r1, 2, now)
  step_and_finalize(r1)

  let ri1 = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO receipt_items(
      #|  id, receipt_id, po_item_id, item_name, spec, unit,
      #|  ordered_qty, received_qty, qualified_qty, defect_qty, defect_note
      #|) VALUES (
      #|  'rci_seed_1a','rc_seed_1','poi_seed_1a','千兆企业级 PoE 交换机 24口',
      #|  '24电口+4万兆光口 / 370W','台',12,10,8,2,'SN尾号8841/8842 PoE供电异常'
      #|)
    ),
  )
  step_and_finalize(ri1)

  let r2 = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO receipts(
      #|  id, grn_no, po_id, po_no, supplier_id, supplier_name, received_date,
      #|  receiver_id, receiver_name, inspector_id, inspector_name,
      #|  qc_status, defect_reason, handling_note, task_converted, task_title,
      #|  task_converted_at, task_converted_by, attachments_json, created_by, created_at
      #|) VALUES (
      #|  'rc_seed_2','GRN-202612-002','po_seed_2','PO-202612-002',
      #|  'sup_seed_2','德邦办公供应链有限公司',?1,
      #|  1,'王晨',1,'王晨',
      #|  'passed','','外观、色彩及触控测试全部合格，已入库交付',
      #|  0,'','',0,'[]',1,?2
      #|)
    ),
  )
  bind_str(r2, 1, d_minus_18)
  bind_str(r2, 2, now)
  step_and_finalize(r2)

  let ri2 = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO receipt_items(
      #|  id, receipt_id, po_item_id, item_name, spec, unit,
      #|  ordered_qty, received_qty, qualified_qty, defect_qty, defect_note
      #|) VALUES (
      #|  'rci_seed_2a','rc_seed_2','poi_seed_2a','75寸 4K 会议智能交互大屏',
      #|  '4K防眩光 / 无线投屏 / 移动支架','台',3,3,3,0,''
      #|)
    ),
  )
  step_and_finalize(ri2)

  // 7. Seed 3 Accounts Payable Records + 2 Payment Records (AP-2 is Overdue!)
  let insert_ap = fn(
    id : String,
    ap_no : String,
    po_id : String,
    po_no : String,
    sup_id : String,
    sup_name : String,
    total : Double,
    paid : Double,
    due : String,
    inv : String,
    notes : String,
  ) raise @plugin_kit.ApiFail {
    let unpaid = round2(total - paid)
    let (st, _) = compute_ap_status_and_overdue(total, paid, due, today)
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO accounts_payable(
        #|  id, ap_no, po_id, po_no, supplier_id, supplier_name,
        #|  total_amount, paid_amount, unpaid_amount, due_date, status,
        #|  invoice_no, notes, created_at, updated_at
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?14)
      ),
    )
    bind_str(s, 1, id)
    bind_str(s, 2, ap_no)
    bind_str(s, 3, po_id)
    bind_str(s, 4, po_no)
    bind_str(s, 5, sup_id)
    bind_str(s, 6, sup_name)
    bind_double(s, 7, total)
    bind_double(s, 8, paid)
    bind_double(s, 9, unpaid)
    bind_str(s, 10, due)
    bind_str(s, 11, st)
    bind_str(s, 12, inv)
    bind_str(s, 13, notes)
    bind_str(s, 14, now)
    step_and_finalize(s)
  }

  insert_ap(
    "ap_seed_1", "AP-202612-001", "po_seed_1", "PO-202612-001",
    "sup_seed_1", "华创智联科技有限公司", 42488.0, 20000.0, d_plus_15,
    "INV-202612-8801", "已预付首批款，尾款待2台换新验收完成后结算",
  )
  insert_ap(
    "ap_seed_2", "AP-202612-002", "po_seed_2", "PO-202612-002",
    "sup_seed_2", "德邦办公供应链有限公司", 29154.0, 15000.0, d_minus_8,
    "INV-202611-4520", "已逾期未结尾款，需财务尽快安排对公转账",
  )
  insert_ap(
    "ap_seed_3", "AP-202612-003", "po_seed_3", "PO-202612-003",
    "sup_seed_3", "云帆工业器材股份有限公司", 14012.0, 0.0, d_plus_25,
    "", "待到货验收并收到专票后结算",
  )

  let p1 = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO ap_payments(
      #|  id, ap_id, payment_date, amount, method, voucher_no,
      #|  operator_id, operator_name, note, created_at
      #|) VALUES ('pay_seed_1','ap_seed_1',?1,20000.0,'bank_transfer','PAY-202612-019',1,'李薇','首笔进度款',?2)
    ),
  )
  bind_str(p1, 1, d_minus_8)
  bind_str(p1, 2, now)
  step_and_finalize(p1)

  let p2 = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO ap_payments(
      #|  id, ap_id, payment_date, amount, method, voucher_no,
      #|  operator_id, operator_name, note, created_at
      #|) VALUES ('pay_seed_2','ap_seed_2',?1,15000.0,'bank_transfer','PAY-202611-088',1,'李薇','到货预付款',?2)
    ),
  )
  bind_str(p2, 1, d_minus_18)
  bind_str(p2, 2, now)
  step_and_finalize(p2)
}

///|
/// Compute live supplier performance metrics by combining baseline & actual PO/QC records.
fn Store::enrich_supplier(
  self : Store,
  id : String,
  code : String,
  name : String,
  category : String,
  contact_name : String,
  contact_phone : String,
  contact_email : String,
  payment_terms : String,
  settlement_days : Int32,
  bank_name : String,
  bank_account : String,
  tax_id : String,
  tier : String,
  status : String,
  service_score : Double,
  base_on_time_rate : Double,
  base_qc_pass_rate : Double,
  notes : String,
  created_by : Int32,
  created_at : String,
  updated_at : String,
) -> Supplier raise @plugin_kit.ApiFail {
  let po_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT COUNT(*), COALESCE(SUM(total_amount), 0),
      #|  SUM(CASE WHEN actual_delivery_date != '' AND expected_delivery_date != '' AND actual_delivery_date <= expected_delivery_date THEN 1 ELSE 0 END),
      #|  SUM(CASE WHEN actual_delivery_date != '' AND expected_delivery_date != '' THEN 1 ELSE 0 END)
      #|FROM purchase_orders WHERE supplier_id = ?1 AND status != 'cancelled'
    ),
  )
  bind_str(po_stmt, 1, id)
  let mut order_count : Int32 = 0
  let mut total_order_amount = 0.0
  let mut on_time_delivered : Int32 = 0
  let mut total_delivered : Int32 = 0
  try {
    if po_stmt.step() {
      order_count = col_int(po_stmt, 0)
      total_order_amount = col_double(po_stmt, 1)
      on_time_delivered = col_int(po_stmt, 2)
      total_delivered = col_int(po_stmt, 3)
    }
  } catch {
    _ => ()
  }
  po_stmt.finalize() catch { _ => () }

  let qc_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT COALESCE(SUM(ri.qualified_qty), 0), COALESCE(SUM(ri.received_qty), 0)
      #|FROM receipt_items ri
      #|JOIN receipts r ON r.id = ri.receipt_id
      #|WHERE r.supplier_id = ?1
    ),
  )
  bind_str(qc_stmt, 1, id)
  let mut total_qual = 0.0
  let mut total_recv = 0.0
  try {
    if qc_stmt.step() {
      total_qual = col_double(qc_stmt, 0)
      total_recv = col_double(qc_stmt, 1)
    }
  } catch {
    _ => ()
  }
  qc_stmt.finalize() catch { _ => () }

  // Blend historical baseline with real PO/QC records so numbers update live as receipts arrive
  let on_time_rate = if total_delivered > 0 {
    let actual_ot = on_time_delivered.to_double() / total_delivered.to_double() * 100.0
    round1(base_on_time_rate * 0.4 + actual_ot * 0.6)
  } else {
    round1(base_on_time_rate)
  }
  let raw_qc_pass_rate = if total_recv > 0.0 {
    let actual_qc = total_qual / total_recv * 100.0
    round1(base_qc_pass_rate * 0.4 + actual_qc * 0.6)
  } else {
    round1(base_qc_pass_rate)
  }

  let rma_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT COUNT(*), COALESCE(SUM(deduction_amount), 0)
      #|FROM rma_records
      #|WHERE supplier_id = ?1 AND status IN ('confirmed', 'completed')
    ),
  )
  bind_str(rma_stmt, 1, id)
  let mut rma_count : Int32 = 0
  let mut rma_deduction_total = 0.0
  try {
    if rma_stmt.step() {
      rma_count = col_int(rma_stmt, 0)
      rma_deduction_total = col_double(rma_stmt, 1)
    }
  } catch {
    _ => ()
  }
  rma_stmt.finalize() catch { _ => () }

  let (qc_pass_rate, rma_quality_penalty, composite_score, star_rating, computed_tier) = compute_supplier_rating_with_rma(
    on_time_rate,
    raw_qc_pass_rate,
    service_score,
    rma_count,
  )

  {
    id,
    code,
    name,
    category,
    contact_name,
    contact_phone,
    contact_email,
    payment_terms,
    settlement_days,
    bank_name,
    bank_account,
    tax_id,
    tier,
    status,
    service_score,
    base_on_time_rate,
    base_qc_pass_rate,
    notes,
    created_by,
    created_at,
    updated_at,
    order_count,
    total_order_amount: round2(total_order_amount),
    on_time_rate,
    qc_pass_rate,
    composite_score,
    star_rating,
    computed_tier,
    rma_count,
    rma_deduction_total: round2(rma_deduction_total),
    rma_quality_penalty,
  }
}

///|
pub fn Store::list_suppliers(
  self : Store,
  status~ : String = "all",
  tier~ : String = "all",
  category~ : String = "all",
  keyword~ : String = "",
) -> Array[Supplier] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, code, name, category, contact_name, contact_phone, contact_email,
      #|  payment_terms, settlement_days, bank_name, bank_account, tax_id,
      #|  tier, status, service_score, base_on_time_rate, base_qc_pass_rate,
      #|  notes, created_by, created_at, updated_at
      #|FROM suppliers
      #|ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, code ASC
    ),
  )
  let raw : Array[(String, String, String, String, String, String, String, String, Int32, String, String, String, String, String, Double, Double, Double, String, Int32, String, String)] = []
  try {
    while stmt.step() {
      raw.push(
        (
          col_str(stmt, 0),
          col_str(stmt, 1),
          col_str(stmt, 2),
          col_str(stmt, 3),
          col_str(stmt, 4),
          col_str(stmt, 5),
          col_str(stmt, 6),
          col_str(stmt, 7),
          col_int(stmt, 8),
          col_str(stmt, 9),
          col_str(stmt, 10),
          col_str(stmt, 11),
          col_str(stmt, 12),
          col_str(stmt, 13),
          col_double(stmt, 14),
          col_double(stmt, 15),
          col_double(stmt, 16),
          col_str(stmt, 17),
          col_int(stmt, 18),
          col_str(stmt, 19),
          col_str(stmt, 20),
        ),
      )
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_suppliers failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[Supplier] = []
  for r in raw {
    let sup = self.enrich_supplier(
      r.0, r.1, r.2, r.3, r.4, r.5, r.6, r.7, r.8, r.9, r.10, r.11, r.12,
      r.13, r.14, r.15, r.16, r.17, r.18, r.19, r.20,
    )
    if status != "all" && status != "" && sup.status != status {
      continue
    }
    if tier != "all" && tier != "" && sup.computed_tier != tier && sup.tier != tier {
      continue
    }
    if category != "all" && category != "" && sup.category != category {
      continue
    }
    if kw != "" {
      let hay = "\{sup.code} \{sup.name} \{sup.contact_name} \{sup.contact_phone} \{sup.notes}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push(sup)
  }
  out
}

///|
pub fn Store::get_supplier(
  self : Store,
  id : String,
) -> Supplier? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, code, name, category, contact_name, contact_phone, contact_email,
      #|  payment_terms, settlement_days, bank_name, bank_account, tax_id,
      #|  tier, status, service_score, base_on_time_rate, base_qc_pass_rate,
      #|  notes, created_by, created_at, updated_at
      #|FROM suppliers WHERE id = ?1
    ),
  )
  bind_str(stmt, 1, id)
  let mut row : (String, String, String, String, String, String, String, String, Int32, String, String, String, String, String, Double, Double, Double, String, Int32, String, String)? = None
  try {
    if stmt.step() {
      row = Some(
        (
          col_str(stmt, 0),
          col_str(stmt, 1),
          col_str(stmt, 2),
          col_str(stmt, 3),
          col_str(stmt, 4),
          col_str(stmt, 5),
          col_str(stmt, 6),
          col_str(stmt, 7),
          col_int(stmt, 8),
          col_str(stmt, 9),
          col_str(stmt, 10),
          col_str(stmt, 11),
          col_str(stmt, 12),
          col_str(stmt, 13),
          col_double(stmt, 14),
          col_double(stmt, 15),
          col_double(stmt, 16),
          col_str(stmt, 17),
          col_int(stmt, 18),
          col_str(stmt, 19),
          col_str(stmt, 20),
        ),
      )
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  match row {
    None => None
    Some(r) =>
      Some(
        self.enrich_supplier(
          r.0, r.1, r.2, r.3, r.4, r.5, r.6, r.7, r.8, r.9, r.10, r.11, r.12,
          r.13, r.14, r.15, r.16, r.17, r.18, r.19, r.20,
        ),
      )
  }
}

///|
pub fn Store::create_supplier(
  self : Store,
  body : Map[String, Json],
  user_id : Int32,
) -> Supplier raise @plugin_kit.ApiFail {
  let name = json_str(body, "name", "")
  if name == "" {
    raise @plugin_kit.BadRequest("INVALID_NAME", "供应商名称不能为空")
  }
  let id = next_id("sup")
  let count = self.count_table("suppliers") + 1
  let code_in = json_str(body, "code", "")
  let code = if code_in != "" {
    code_in
  } else {
    let pad = if count < 10 { "00\{count}" } else if count < 100 { "0\{count}" } else { "\{count}" }
    "SUP-\{pad}"
  }
  let category = validate_supplier_category(json_str(body, "category", "office"))
  let contact_name = json_str(body, "contactName", "")
  let contact_phone = json_str(body, "contactPhone", "")
  let contact_email = json_str(body, "contactEmail", "")
  let payment_terms = json_str(body, "paymentTerms", "月结30天")
  let settlement_days_raw = json_int(body, "settlementDays", 30)
  let settlement_days = if settlement_days_raw < 0 { 0 } else { settlement_days_raw }
  let bank_name = json_str(body, "bankName", "")
  let bank_account = json_str(body, "bankAccount", "")
  let tax_id = json_str(body, "taxId", "")
  let tier = validate_supplier_tier(json_str(body, "tier", "A"))
  let status = if json_str(body, "status", "active") == "inactive" { "inactive" } else { "active" }
  let svc_raw = json_double(body, "serviceScore", 4.5)
  let service_score = if svc_raw < 1.0 { 1.0 } else if svc_raw > 5.0 { 5.0 } else { svc_raw }
  let base_ot = json_double(body, "onTimeRate", 94.0)
  let base_qc = json_double(body, "qcPassRate", 96.0)
  let notes = json_str(body, "notes", "")
  let now = @plugin_kit.now_iso()

  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO suppliers(
      #|  id, code, name, category, contact_name, contact_phone, contact_email,
      #|  payment_terms, settlement_days, bank_name, bank_account, tax_id,
      #|  tier, status, service_score, base_on_time_rate, base_qc_pass_rate,
      #|  notes, created_by, created_at, updated_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?20)
    ),
  )
  bind_str(s, 1, id)
  bind_str(s, 2, code)
  bind_str(s, 3, name)
  bind_str(s, 4, category)
  bind_str(s, 5, contact_name)
  bind_str(s, 6, contact_phone)
  bind_str(s, 7, contact_email)
  bind_str(s, 8, payment_terms)
  bind_int(s, 9, settlement_days)
  bind_str(s, 10, bank_name)
  bind_str(s, 11, bank_account)
  bind_str(s, 12, tax_id)
  bind_str(s, 13, tier)
  bind_str(s, 14, status)
  bind_double(s, 15, service_score)
  bind_double(s, 16, base_ot)
  bind_double(s, 17, base_qc)
  bind_str(s, 18, notes)
  bind_int(s, 19, user_id)
  bind_str(s, 20, now)
  step_and_finalize(s)

  match self.get_supplier(id) {
    Some(sup) => sup
    None => raise @plugin_kit.Internal("Failed to load created supplier")
  }
}

///|
pub fn Store::update_supplier(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> Supplier raise @plugin_kit.ApiFail {
  let existing = match self.get_supplier(id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("供应商不存在")
  }
  let name = {
    let n = json_str(body, "name", existing.name)
    if n == "" { existing.name } else { n }
  }
  let category = if body.contains("category") {
    validate_supplier_category(json_str(body, "category", existing.category))
  } else {
    existing.category
  }
  let contact_name = json_str(body, "contactName", existing.contact_name)
  let contact_phone = json_str(body, "contactPhone", existing.contact_phone)
  let contact_email = json_str(body, "contactEmail", existing.contact_email)
  let payment_terms = json_str(body, "paymentTerms", existing.payment_terms)
  let settlement_days = json_int(body, "settlementDays", existing.settlement_days)
  let bank_name = json_str(body, "bankName", existing.bank_name)
  let bank_account = json_str(body, "bankAccount", existing.bank_account)
  let tax_id = json_str(body, "taxId", existing.tax_id)
  let tier = if body.contains("tier") {
    validate_supplier_tier(json_str(body, "tier", existing.tier))
  } else {
    existing.tier
  }
  let status = if body.contains("status") {
    if json_str(body, "status", existing.status) == "inactive" { "inactive" } else { "active" }
  } else {
    existing.status
  }
  let svc_raw = json_double(body, "serviceScore", existing.service_score)
  let service_score = if svc_raw < 1.0 { 1.0 } else if svc_raw > 5.0 { 5.0 } else { svc_raw }
  let base_ot = json_double(body, "onTimeRate", existing.base_on_time_rate)
  let base_qc = json_double(body, "qcPassRate", existing.base_qc_pass_rate)
  let notes = json_str(body, "notes", existing.notes)
  let now = @plugin_kit.now_iso()

  let s = prepare_stmt(
    self.conn,
    (
      #|UPDATE suppliers SET
      #|  name=?2, category=?3, contact_name=?4, contact_phone=?5, contact_email=?6,
      #|  payment_terms=?7, settlement_days=?8, bank_name=?9, bank_account=?10, tax_id=?11,
      #|  tier=?12, status=?13, service_score=?14, base_on_time_rate=?15, base_qc_pass_rate=?16,
      #|  notes=?17, updated_at=?18
      #|WHERE id=?1
    ),
  )
  bind_str(s, 1, id)
  bind_str(s, 2, name)
  bind_str(s, 3, category)
  bind_str(s, 4, contact_name)
  bind_str(s, 5, contact_phone)
  bind_str(s, 6, contact_email)
  bind_str(s, 7, payment_terms)
  bind_int(s, 8, settlement_days)
  bind_str(s, 9, bank_name)
  bind_str(s, 10, bank_account)
  bind_str(s, 11, tax_id)
  bind_str(s, 12, tier)
  bind_str(s, 13, status)
  bind_double(s, 14, service_score)
  bind_double(s, 15, base_ot)
  bind_double(s, 16, base_qc)
  bind_str(s, 17, notes)
  bind_str(s, 18, now)
  step_and_finalize(s)

  match self.get_supplier(id) {
    Some(sup) => sup
    None => raise @plugin_kit.Internal("Failed to load updated supplier")
  }
}

///|
pub fn Store::delete_supplier(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let check = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM purchase_orders WHERE supplier_id = ?1",
  )
  bind_str(check, 1, id)
  let mut ref_count : Int32 = 0
  try {
    if check.step() {
      ref_count = col_int(check, 0)
    }
  } catch {
    _ => ()
  }
  check.finalize() catch { _ => () }
  if ref_count > 0 {
    raise @plugin_kit.Conflict(
      "SUPPLIER_IN_USE",
      "该供应商存在关联采购订单，无法删除，建议改为停用状态",
    )
  }
  let s = prepare_stmt(self.conn, "DELETE FROM suppliers WHERE id = ?1")
  bind_str(s, 1, id)
  step_and_finalize(s)
}

///|
pub fn Store::list_price_history(
  self : Store,
  keyword~ : String = "",
) -> Array[PriceHistoryItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, item_name, spec, unit, unit_price, currency,
      #|  supplier_id, supplier_name, po_id, po_no, purchased_at, created_at
      #|FROM item_price_history
      #|ORDER BY purchased_at DESC, created_at DESC
    ),
  )
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[PriceHistoryItem] = []
  try {
    while stmt.step() {
      let item : PriceHistoryItem = {
        id: col_str(stmt, 0),
        item_name: col_str(stmt, 1),
        spec: col_str(stmt, 2),
        unit: col_str(stmt, 3),
        unit_price: col_double(stmt, 4),
        currency: col_str(stmt, 5),
        supplier_id: col_str(stmt, 6),
        supplier_name: col_str(stmt, 7),
        po_id: col_str(stmt, 8),
        po_no: col_str(stmt, 9),
        purchased_at: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
      }
      if kw != "" {
        let hay = "\{item.item_name} \{item.spec} \{item.supplier_name}".to_lower()
        if !hay.contains(kw) {
          continue
        }
      }
      out.push(item)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::latest_price_history_map(
  self : Store,
) -> Map[String, PriceHistoryItem] raise @plugin_kit.ApiFail {
  let all = self.list_price_history()
  let map : Map[String, PriceHistoryItem] = Map([])
  for h in all {
    let key = h.item_name.trim().to_owned().to_lower()
    if !map.contains(key) {
      map[key] = h
    }
  }
  map
}

///|
fn Store::record_price_history(
  self : Store,
  item_name : String,
  spec : String,
  unit : String,
  unit_price : Double,
  supplier_id : String,
  supplier_name : String,
  po_id : String,
  po_no : String,
  purchased_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  if item_name == "" || unit_price <= 0.0 {
    return
  }
  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO item_price_history(
      #|  id, item_name, spec, unit, unit_price, currency,
      #|  supplier_id, supplier_name, po_id, po_no, purchased_at, created_at
      #|) VALUES (?1,?2,?3,?4,?5,'CNY',?6,?7,?8,?9,?10,?11)
    ),
  )
  bind_str(s, 1, next_id("hist"))
  bind_str(s, 2, item_name)
  bind_str(s, 3, spec)
  bind_str(s, 4, unit)
  bind_double(s, 5, round2(unit_price))
  bind_str(s, 6, supplier_id)
  bind_str(s, 7, supplier_name)
  bind_str(s, 8, po_id)
  bind_str(s, 9, po_no)
  bind_str(s, 10, purchased_at)
  bind_str(s, 11, @plugin_kit.now_iso())
  step_and_finalize(s)
}

///|
pub fn Store::list_pr_items(
  self : Store,
  pr_id : String,
) -> Array[PrItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, pr_id, line_no, item_name, spec, unit,
      #|  quantity, estimated_unit_price, estimated_amount, remark
      #|FROM pr_items WHERE pr_id = ?1 ORDER BY line_no ASC
    ),
  )
  bind_str(stmt, 1, pr_id)
  let out : Array[PrItem] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        pr_id: col_str(stmt, 1),
        line_no: col_int(stmt, 2),
        item_name: col_str(stmt, 3),
        spec: col_str(stmt, 4),
        unit: col_str(stmt, 5),
        quantity: col_double(stmt, 6),
        estimated_unit_price: col_double(stmt, 7),
        estimated_amount: col_double(stmt, 8),
        remark: col_str(stmt, 9),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_quotes_for_pr(
  self : Store,
  pr_id : String,
) -> Array[SupplierQuote] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, pr_id, supplier_id, supplier_name, tax_rate, delivery_days,
      #|  payment_terms, warranty_terms, subtotal, tax_amount, total_amount,
      #|  is_selected, notes, quoted_at, created_by, created_at
      #|FROM supplier_quotes WHERE pr_id = ?1 ORDER BY total_amount ASC, created_at ASC
    ),
  )
  bind_str(stmt, 1, pr_id)
  let out : Array[SupplierQuote] = []
  try {
    while stmt.step() {
      let qid = col_str(stmt, 0)
      out.push({
        id: qid,
        pr_id: col_str(stmt, 1),
        supplier_id: col_str(stmt, 2),
        supplier_name: col_str(stmt, 3),
        tax_rate: col_double(stmt, 4),
        delivery_days: col_int(stmt, 5),
        payment_terms: col_str(stmt, 6),
        warranty_terms: col_str(stmt, 7),
        subtotal: col_double(stmt, 8),
        tax_amount: col_double(stmt, 9),
        total_amount: col_double(stmt, 10),
        is_selected: col_int(stmt, 11) != 0,
        notes: col_str(stmt, 12),
        quoted_at: col_str(stmt, 13),
        created_by: col_int(stmt, 14),
        created_at: col_str(stmt, 15),
        items: [],
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }

  for i in 0..<out.length() {
    let q = out[i]
    let istmt = prepare_stmt(
      self.conn,
      "SELECT id, quote_id, pr_item_id, unit_price, line_total, remark FROM supplier_quote_items WHERE quote_id = ?1",
    )
    bind_str(istmt, 1, q.id)
    let items : Array[SupplierQuoteItem] = []
    try {
      while istmt.step() {
        items.push({
          id: col_str(istmt, 0),
          quote_id: col_str(istmt, 1),
          pr_item_id: col_str(istmt, 2),
          unit_price: col_double(istmt, 3),
          line_total: col_double(istmt, 4),
          remark: col_str(istmt, 5),
        })
      }
    } catch {
      _ => ()
    }
    istmt.finalize() catch { _ => () }
    out[i] = { ..q, items }
  }
  out
}

///|
pub fn Store::list_purchase_requests(
  self : Store,
  status~ : String = "all",
  urgency~ : String = "all",
  department~ : String = "all",
  keyword~ : String = "",
) -> Array[PurchaseRequest] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT pr.id, pr.pr_no, pr.title, pr.department, pr.requester_id, pr.requester_name,
      #|  pr.approver_id, pr.approver_name, pr.needed_date, pr.urgency, pr.status, pr.currency,
      #|  pr.estimated_total, pr.reason, pr.reject_reason, pr.selected_quote_id, pr.po_id,
      #|  (SELECT COUNT(*) FROM supplier_quotes sq WHERE sq.pr_id = pr.id),
      #|  (SELECT COUNT(*) FROM pr_items pi WHERE pi.pr_id = pr.id),
      #|  pr.approval_tier_id, pr.approval_tier_name, pr.current_step_no, pr.total_steps,
      #|  pr.created_by, pr.created_at, pr.updated_at
      #|FROM purchase_requests pr
      #|ORDER BY pr.updated_at DESC, pr.pr_no DESC
    ),
  )
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[PurchaseRequest] = []
  try {
    while stmt.step() {
      let pr : PurchaseRequest = {
        id: col_str(stmt, 0),
        pr_no: col_str(stmt, 1),
        title: col_str(stmt, 2),
        department: col_str(stmt, 3),
        requester_id: col_int(stmt, 4),
        requester_name: col_str(stmt, 5),
        approver_id: col_int(stmt, 6),
        approver_name: col_str(stmt, 7),
        needed_date: col_str(stmt, 8),
        urgency: col_str(stmt, 9),
        status: col_str(stmt, 10),
        currency: col_str(stmt, 11),
        estimated_total: col_double(stmt, 12),
        reason: col_str(stmt, 13),
        reject_reason: col_str(stmt, 14),
        selected_quote_id: col_str(stmt, 15),
        po_id: col_str(stmt, 16),
        quote_count: col_int(stmt, 17),
        item_count: col_int(stmt, 18),
        approval_tier_id: col_str(stmt, 19),
        approval_tier_name: col_str(stmt, 20),
        current_step_no: col_int(stmt, 21),
        total_steps: col_int(stmt, 22),
        created_by: col_int(stmt, 23),
        created_at: col_str(stmt, 24),
        updated_at: col_str(stmt, 25),
      }
      if status != "all" && status != "" && pr.status != status {
        continue
      }
      if urgency != "all" && urgency != "" && pr.urgency != urgency {
        continue
      }
      if department != "all" && department != "" && pr.department != department {
        continue
      }
      if kw != "" {
        let hay = "\{pr.pr_no} \{pr.title} \{pr.department} \{pr.requester_name} \{pr.reason}".to_lower()
        if !hay.contains(kw) {
          continue
        }
      }
      out.push(pr)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_purchase_request(
  self : Store,
  id : String,
) -> PurchaseRequest? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT pr.id, pr.pr_no, pr.title, pr.department, pr.requester_id, pr.requester_name,
      #|  pr.approver_id, pr.approver_name, pr.needed_date, pr.urgency, pr.status, pr.currency,
      #|  pr.estimated_total, pr.reason, pr.reject_reason, pr.selected_quote_id, pr.po_id,
      #|  (SELECT COUNT(*) FROM supplier_quotes sq WHERE sq.pr_id = pr.id),
      #|  (SELECT COUNT(*) FROM pr_items pi WHERE pi.pr_id = pr.id),
      #|  pr.approval_tier_id, pr.approval_tier_name, pr.current_step_no, pr.total_steps,
      #|  pr.created_by, pr.created_at, pr.updated_at
      #|FROM purchase_requests pr WHERE pr.id = ?1
    ),
  )
  bind_str(stmt, 1, id)
  let mut out : PurchaseRequest? = None
  try {
    if stmt.step() {
      out = Some({
        id: col_str(stmt, 0),
        pr_no: col_str(stmt, 1),
        title: col_str(stmt, 2),
        department: col_str(stmt, 3),
        requester_id: col_int(stmt, 4),
        requester_name: col_str(stmt, 5),
        approver_id: col_int(stmt, 6),
        approver_name: col_str(stmt, 7),
        needed_date: col_str(stmt, 8),
        urgency: col_str(stmt, 9),
        status: col_str(stmt, 10),
        currency: col_str(stmt, 11),
        estimated_total: col_double(stmt, 12),
        reason: col_str(stmt, 13),
        reject_reason: col_str(stmt, 14),
        selected_quote_id: col_str(stmt, 15),
        po_id: col_str(stmt, 16),
        quote_count: col_int(stmt, 17),
        item_count: col_int(stmt, 18),
        approval_tier_id: col_str(stmt, 19),
        approval_tier_name: col_str(stmt, 20),
        current_step_no: col_int(stmt, 21),
        total_steps: col_int(stmt, 22),
        created_by: col_int(stmt, 23),
        created_at: col_str(stmt, 24),
        updated_at: col_str(stmt, 25),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_pr_detail_payload(
  self : Store,
  id : String,
) -> (PurchaseRequest, Array[PrItem], Array[SupplierQuote], QuoteComparisonMatrix) raise @plugin_kit.ApiFail {
  let pr = match self.get_purchase_request(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("请购单不存在")
  }
  let items = self.list_pr_items(id)
  let quotes = self.list_quotes_for_pr(id)
  let hist_map = self.latest_price_history_map()
  let matrix = build_quote_comparison_matrix(items, quotes, hist_map)
  (pr, items, quotes, matrix)
}

///|
fn parse_pr_items_input(
  body : Map[String, Json],
) -> Array[(String, String, String, Double, Double, String)] raise @plugin_kit.ApiFail {
  let items_raw = match body.get("items") {
    Some(Array(arr)) => arr
    _ => raise @plugin_kit.BadRequest("MISSING_ITEMS", "请至少添加一条采购物料明细")
  }
  let out : Array[(String, String, String, Double, Double, String)] = []
  for raw in items_raw {
    if raw is Object(m) {
      let item_name = json_str(m, "itemName", "")
      if item_name == "" {
        continue
      }
      let spec = json_str(m, "spec", "")
      let unit = {
        let u = json_str(m, "unit", "件")
        if u == "" { "件" } else { u }
      }
      let qty = json_double(m, "quantity", 1.0)
      let price = json_double(m, "estimatedUnitPrice", 0.0)
      let remark = json_str(m, "remark", "")
      if qty <= 0.0 {
        raise @plugin_kit.BadRequest("INVALID_QTY", "物料数量必须大于 0")
      }
      if price < 0.0 {
        raise @plugin_kit.BadRequest("INVALID_PRICE", "预估单价不能为负数")
      }
      out.push((item_name, spec, unit, qty, price, remark))
    }
  }
  if out.is_empty() {
    raise @plugin_kit.BadRequest("MISSING_ITEMS", "请至少添加一条有效的物料明细")
  }
  out
}

///|
pub fn Store::create_purchase_request(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> PurchaseRequest raise @plugin_kit.ApiFail {
  let title = json_str(body, "title", "")
  if title == "" {
    raise @plugin_kit.BadRequest("MISSING_TITLE", "请购标题不能为空")
  }
  let parsed_items = parse_pr_items_input(body)
  let mut est_total = 0.0
  for it in parsed_items {
    est_total = est_total + round2(it.3 * it.4)
  }
  let id = next_id("pr")
  let today = today_iso_date()
  let ym = today[:4].to_owned() + today[5:7].to_owned()
  let seq = self.count_table("purchase_requests") + 1
  let pad = if seq < 10 { "00\{seq}" } else if seq < 100 { "0\{seq}" } else { "\{seq}" }
  let pr_no = "PR-\{ym}-\{pad}"
  let dept = json_str(body, "department", "综合部")
  let req_id = {
    let rid = json_int(body, "requesterId", user.userid)
    if rid > 0 { rid } else { user.userid }
  }
  let req_name = {
    let rn = json_str(body, "requesterName", user.nickname)
    if rn == "" { user.nickname } else { rn }
  }
  let app_id = json_int(body, "approverId", 0)
  let app_name = json_str(body, "approverName", "")
  let needed_date = json_str(body, "neededDate", add_days_iso(today, 14))
  let urgency = validate_urgency(json_str(body, "urgency", "normal"))
  let submit_now = json_bool(body, "submitNow", false)
  let status = if submit_now { "pending_approval" } else { "draft" }
  let reason = json_str(body, "reason", "")
  let now = @plugin_kit.now_iso()

  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO purchase_requests(
      #|  id, pr_no, title, department, requester_id, requester_name,
      #|  approver_id, approver_name, needed_date, urgency, status, currency,
      #|  estimated_total, reason, reject_reason, selected_quote_id, po_id,
      #|  created_by, created_at, updated_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'CNY',?12,?13,'','','',?14,?15,?15)
    ),
  )
  bind_str(s, 1, id)
  bind_str(s, 2, pr_no)
  bind_str(s, 3, title)
  bind_str(s, 4, dept)
  bind_int(s, 5, req_id)
  bind_str(s, 6, req_name)
  bind_int(s, 7, app_id)
  bind_str(s, 8, app_name)
  bind_str(s, 9, needed_date)
  bind_str(s, 10, urgency)
  bind_str(s, 11, status)
  bind_double(s, 12, round2(est_total))
  bind_str(s, 13, reason)
  bind_int(s, 14, user.userid)
  bind_str(s, 15, now)
  step_and_finalize(s)

  for idx in 0..<parsed_items.length() {
    let it = parsed_items[idx]
    let item_stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO pr_items(
        #|  id, pr_id, line_no, item_name, spec, unit,
        #|  quantity, estimated_unit_price, estimated_amount, remark
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
      ),
    )
    bind_str(item_stmt, 1, next_id("pri"))
    bind_str(item_stmt, 2, id)
    bind_int(item_stmt, 3, idx + 1)
    bind_str(item_stmt, 4, it.0)
    bind_str(item_stmt, 5, it.1)
    bind_str(item_stmt, 6, it.2)
    bind_double(item_stmt, 7, it.3)
    bind_double(item_stmt, 8, it.4)
    bind_double(item_stmt, 9, round2(it.3 * it.4))
    bind_str(item_stmt, 10, it.5)
    step_and_finalize(item_stmt)
  }

  if submit_now {
    self.initialize_pr_approval_steps(id, round2(est_total), app_id, app_name)
  }

  match self.get_purchase_request(id) {
    Some(pr) => pr
    None => raise @plugin_kit.Internal("Failed to load created purchase request")
  }
}

///|
pub fn Store::update_purchase_request(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> PurchaseRequest raise @plugin_kit.ApiFail {
  let existing = match self.get_purchase_request(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("请购单不存在")
  }
  if existing.status != "draft" && existing.status != "rejected" {
    raise @plugin_kit.BadRequest("INVALID_STATE", "仅草稿或已驳回状态的请购单允许编辑")
  }
  let title = {
    let t = json_str(body, "title", existing.title)
    if t == "" { existing.title } else { t }
  }
  let dept = json_str(body, "department", existing.department)
  let req_id = json_int(body, "requesterId", existing.requester_id)
  let req_name = json_str(body, "requesterName", existing.requester_name)
  let app_id = json_int(body, "approverId", existing.approver_id)
  let app_name = json_str(body, "approverName", existing.approver_name)
  let needed_date = json_str(body, "neededDate", existing.needed_date)
  let urgency = if body.contains("urgency") {
    validate_urgency(json_str(body, "urgency", existing.urgency))
  } else {
    existing.urgency
  }
  let reason = json_str(body, "reason", existing.reason)
  let submit_now = json_bool(body, "submitNow", false)
  let status = if submit_now { "pending_approval" } else { existing.status }
  let now = @plugin_kit.now_iso()

  let mut est_total = existing.estimated_total
  if body.contains("items") {
    let parsed_items = parse_pr_items_input(body)
    est_total = 0.0
    for it in parsed_items {
      est_total = est_total + round2(it.3 * it.4)
    }
    let del = prepare_stmt(self.conn, "DELETE FROM pr_items WHERE pr_id = ?1")
    bind_str(del, 1, id)
    step_and_finalize(del)
    for idx in 0..<parsed_items.length() {
      let it = parsed_items[idx]
      let item_stmt = prepare_stmt(
        self.conn,
        (
          #|INSERT INTO pr_items(
          #|  id, pr_id, line_no, item_name, spec, unit,
          #|  quantity, estimated_unit_price, estimated_amount, remark
          #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
        ),
      )
      bind_str(item_stmt, 1, next_id("pri"))
      bind_str(item_stmt, 2, id)
      bind_int(item_stmt, 3, idx + 1)
      bind_str(item_stmt, 4, it.0)
      bind_str(item_stmt, 5, it.1)
      bind_str(item_stmt, 6, it.2)
      bind_double(item_stmt, 7, it.3)
      bind_double(item_stmt, 8, it.4)
      bind_double(item_stmt, 9, round2(it.3 * it.4))
      bind_str(item_stmt, 10, it.5)
      step_and_finalize(item_stmt)
    }
  }

  let s = prepare_stmt(
    self.conn,
    (
      #|UPDATE purchase_requests SET
      #|  title=?2, department=?3, requester_id=?4, requester_name=?5,
      #|  approver_id=?6, approver_name=?7, needed_date=?8, urgency=?9,
      #|  status=?10, estimated_total=?11, reason=?12, updated_at=?13
      #|WHERE id=?1
    ),
  )
  bind_str(s, 1, id)
  bind_str(s, 2, title)
  bind_str(s, 3, dept)
  bind_int(s, 4, req_id)
  bind_str(s, 5, req_name)
  bind_int(s, 6, app_id)
  bind_str(s, 7, app_name)
  bind_str(s, 8, needed_date)
  bind_str(s, 9, urgency)
  bind_str(s, 10, status)
  bind_double(s, 11, round2(est_total))
  bind_str(s, 12, reason)
  bind_str(s, 13, now)
  step_and_finalize(s)

  if submit_now {
    self.initialize_pr_approval_steps(id, round2(est_total), app_id, app_name)
  }

  match self.get_purchase_request(id) {
    Some(pr) => pr
    None => raise @plugin_kit.Internal("Failed to load updated purchase request")
  }
}

///|
pub fn Store::delete_purchase_request(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let pr = match self.get_purchase_request(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("请购单不存在")
  }
  if pr.status == "ordered" {
    raise @plugin_kit.Conflict("PR_ORDERED", "已生成采购订单的请购单不可删除")
  }
  let s = prepare_stmt(self.conn, "DELETE FROM purchase_requests WHERE id = ?1")
  bind_str(s, 1, id)
  step_and_finalize(s)
}

///|
pub fn Store::transition_purchase_request(
  self : Store,
  id : String,
  action : String,
  reason : String,
  actor_id~ : Int32 = 0,
  actor_name~ : String = "",
) -> PurchaseRequest raise @plugin_kit.ApiFail {
  let pr = match self.get_purchase_request(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("请购单不存在")
  }
  let now = @plugin_kit.now_iso()
  match action {
    "submit" => {
      if pr.status != "draft" && pr.status != "rejected" {
        raise @plugin_kit.BadRequest("INVALID_TRANSITION", "当前状态无法提交审批")
      }
      let s = prepare_stmt(
        self.conn,
        "UPDATE purchase_requests SET status='pending_approval', reject_reason='', updated_at=?2 WHERE id=?1",
      )
      bind_str(s, 1, id)
      bind_str(s, 2, now)
      step_and_finalize(s)
      self.initialize_pr_approval_steps(
        id,
        pr.estimated_total,
        pr.approver_id,
        pr.approver_name,
      )
    }
    "approve" => {
      if pr.status != "pending_approval" {
        raise @plugin_kit.BadRequest("INVALID_TRANSITION", "仅待审批状态可执行审批通过")
      }
      let steps = self.list_pr_approval_steps(id)
      let mut pending_idx = -1
      for i in 0..<steps.length() {
        if steps[i].status == "pending" {
          pending_idx = i
          break
        }
      }
      if pending_idx >= 0 {
        let cur = steps[pending_idx]
        let upd_step = prepare_stmt(
          self.conn,
          "UPDATE request_approval_steps SET status='approved', comment=?2, acted_by=?3, acted_by_name=?4, acted_at=?5 WHERE id=?1",
        )
        bind_str(upd_step, 1, cur.id)
        bind_str(upd_step, 2, reason)
        bind_int(upd_step, 3, actor_id)
        bind_str(upd_step, 4, actor_name)
        bind_str(upd_step, 5, now)
        step_and_finalize(upd_step)

        if pending_idx + 1 < steps.length() {
          let next_step = steps[pending_idx + 1]
          let activate_next = prepare_stmt(
            self.conn,
            "UPDATE request_approval_steps SET status='pending' WHERE id=?1",
          )
          bind_str(activate_next, 1, next_step.id)
          step_and_finalize(activate_next)

          let upd_pr = prepare_stmt(
            self.conn,
            "UPDATE purchase_requests SET status='pending_approval', current_step_no=?2, updated_at=?3 WHERE id=?1",
          )
          bind_str(upd_pr, 1, id)
          bind_int(upd_pr, 2, next_step.step_no)
          bind_str(upd_pr, 3, now)
          step_and_finalize(upd_pr)
        } else {
          let upd_pr = prepare_stmt(
            self.conn,
            "UPDATE purchase_requests SET status='comparing', reject_reason='', current_step_no=?2, updated_at=?3 WHERE id=?1",
          )
          bind_str(upd_pr, 1, id)
          bind_int(upd_pr, 2, cur.step_no)
          bind_str(upd_pr, 3, now)
          step_and_finalize(upd_pr)
        }
      } else {
        let s = prepare_stmt(
          self.conn,
          "UPDATE purchase_requests SET status='comparing', reject_reason='', updated_at=?2 WHERE id=?1",
        )
        bind_str(s, 1, id)
        bind_str(s, 2, now)
        step_and_finalize(s)
      }
    }
    "reject" => {
      if pr.status != "pending_approval" && pr.status != "comparing" {
        raise @plugin_kit.BadRequest("INVALID_TRANSITION", "当前状态无法驳回")
      }
      let steps = self.list_pr_approval_steps(id)
      for st in steps {
        if st.status == "pending" {
          let upd_step = prepare_stmt(
            self.conn,
            "UPDATE request_approval_steps SET status='rejected', comment=?2, acted_by=?3, acted_by_name=?4, acted_at=?5 WHERE id=?1",
          )
          bind_str(upd_step, 1, st.id)
          bind_str(upd_step, 2, reason)
          bind_int(upd_step, 3, actor_id)
          bind_str(upd_step, 4, actor_name)
          bind_str(upd_step, 5, now)
          step_and_finalize(upd_step)
          break
        }
      }
      let s = prepare_stmt(
        self.conn,
        "UPDATE purchase_requests SET status='rejected', reject_reason=?2, updated_at=?3 WHERE id=?1",
      )
      bind_str(s, 1, id)
      bind_str(s, 2, reason)
      bind_str(s, 3, now)
      step_and_finalize(s)
    }
    "reopen" => {
      if pr.status != "rejected" {
        raise @plugin_kit.BadRequest("INVALID_TRANSITION", "仅已驳回状态可重新编辑为草稿")
      }
      let del_steps = prepare_stmt(
        self.conn,
        "DELETE FROM request_approval_steps WHERE pr_id = ?1",
      )
      bind_str(del_steps, 1, id)
      step_and_finalize(del_steps)
      let s = prepare_stmt(
        self.conn,
        "UPDATE purchase_requests SET status='draft', reject_reason='', current_step_no=0, total_steps=0, updated_at=?2 WHERE id=?1",
      )
      bind_str(s, 1, id)
      bind_str(s, 2, now)
      step_and_finalize(s)
    }
    _ => raise @plugin_kit.BadRequest("INVALID_ACTION", "不支持的审批操作")
  }

  match self.get_purchase_request(id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("Failed to reload PR")
  }
}

///|
pub fn Store::add_supplier_quote(
  self : Store,
  pr_id : String,
  body : Map[String, Json],
  user_id : Int32,
) -> SupplierQuote raise @plugin_kit.ApiFail {
  let pr = match self.get_purchase_request(pr_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("请购单不存在")
  }
  if pr.status == "ordered" || pr.status == "rejected" {
    raise @plugin_kit.BadRequest("INVALID_STATE", "当前状态的请购单不允许录入新报价")
  }
  let supplier_id = json_str(body, "supplierId", "")
  let sup = match self.get_supplier(supplier_id) {
    Some(s) => s
    None => raise @plugin_kit.BadRequest("INVALID_SUPPLIER", "请选择有效的供应商")
  }
  let pr_items = self.list_pr_items(pr_id)
  let item_qty_map : Map[String, Double] = Map([])
  for pi in pr_items {
    item_qty_map[pi.id] = pi.quantity
  }

  let raw_items = match body.get("items") {
    Some(Array(arr)) => arr
    _ => raise @plugin_kit.BadRequest("MISSING_QUOTE_ITEMS", "请填写逐项报价单价")
  }
  let quote_items : Array[(String, Double, Double, String)] = []
  let mut subtotal = 0.0
  for raw in raw_items {
    if raw is Object(m) {
      let pr_item_id = json_str(m, "prItemId", "")
      let unit_price = json_double(m, "unitPrice", 0.0)
      let remark = json_str(m, "remark", "")
      if pr_item_id == "" || !item_qty_map.contains(pr_item_id) {
        continue
      }
      if unit_price <= 0.0 {
        raise @plugin_kit.BadRequest("INVALID_PRICE", "报价单价必须大于 0")
      }
      let qty = item_qty_map.get(pr_item_id).unwrap_or(1.0)
      let line_total = round2(qty * unit_price)
      subtotal = subtotal + line_total
      quote_items.push((pr_item_id, round2(unit_price), line_total, remark))
    }
  }
  if quote_items.is_empty() {
    raise @plugin_kit.BadRequest("MISSING_QUOTE_ITEMS", "请至少为一条物料填写报价单价")
  }

  let tax_rate = json_double(body, "taxRate", 13.0)
  let delivery_days = {
    let d = json_int(body, "deliveryDays", 7)
    if d <= 0 { 1 } else { d }
  }
  let payment_terms = {
    let p = json_str(body, "paymentTerms", sup.payment_terms)
    if p == "" { sup.payment_terms } else { p }
  }
  let warranty_terms = json_str(body, "warrantyTerms", "1年原厂质保")
  let notes = json_str(body, "notes", "")
  let (csub, tax_amount, total_amount) = compute_tax_totals(subtotal, tax_rate)
  let qid = next_id("qt")
  let today = today_iso_date()
  let now = @plugin_kit.now_iso()

  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO supplier_quotes(
      #|  id, pr_id, supplier_id, supplier_name, tax_rate, delivery_days,
      #|  payment_terms, warranty_terms, subtotal, tax_amount, total_amount,
      #|  is_selected, notes, quoted_at, created_by, created_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,0,?12,?13,?14,?15)
    ),
  )
  bind_str(s, 1, qid)
  bind_str(s, 2, pr_id)
  bind_str(s, 3, sup.id)
  bind_str(s, 4, sup.name)
  bind_double(s, 5, tax_rate)
  bind_int(s, 6, delivery_days)
  bind_str(s, 7, payment_terms)
  bind_str(s, 8, warranty_terms)
  bind_double(s, 9, csub)
  bind_double(s, 10, tax_amount)
  bind_double(s, 11, total_amount)
  bind_str(s, 12, notes)
  bind_str(s, 13, today)
  bind_int(s, 14, user_id)
  bind_str(s, 15, now)
  step_and_finalize(s)

  for qi in quote_items {
    let qs = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO supplier_quote_items(id, quote_id, pr_item_id, unit_price, line_total, remark)
        #|VALUES (?1,?2,?3,?4,?5,?6)
      ),
    )
    bind_str(qs, 1, next_id("qti"))
    bind_str(qs, 2, qid)
    bind_str(qs, 3, qi.0)
    bind_double(qs, 4, qi.1)
    bind_double(qs, 5, qi.2)
    bind_str(qs, 6, qi.3)
    step_and_finalize(qs)
  }

  // Ensure PR is in comparing status if it was pending_approval
  if pr.status == "pending_approval" {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE purchase_requests SET status='comparing', updated_at=?2 WHERE id=?1",
    )
    bind_str(upd, 1, pr_id)
    bind_str(upd, 2, now)
    step_and_finalize(upd)
  }

  let quotes = self.list_quotes_for_pr(pr_id)
  for q in quotes {
    if q.id == qid {
      return q
    }
  }
  raise @plugin_kit.Internal("Failed to reload added quote")
}

///|
pub fn Store::delete_supplier_quote(
  self : Store,
  pr_id : String,
  quote_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let s = prepare_stmt(
    self.conn,
    "DELETE FROM supplier_quotes WHERE id = ?1 AND pr_id = ?2",
  )
  bind_str(s, 1, quote_id)
  bind_str(s, 2, pr_id)
  step_and_finalize(s)

  let upd = prepare_stmt(
    self.conn,
    "UPDATE purchase_requests SET selected_quote_id = '' WHERE id = ?1 AND selected_quote_id = ?2",
  )
  bind_str(upd, 1, pr_id)
  bind_str(upd, 2, quote_id)
  step_and_finalize(upd)
}

///|
pub fn Store::select_winning_quote(
  self : Store,
  pr_id : String,
  quote_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let quotes = self.list_quotes_for_pr(pr_id)
  let mut found = false
  for q in quotes {
    if q.id == quote_id {
      found = true
      break
    }
  }
  if !found {
    raise @plugin_kit.NotFound("报价单不存在")
  }
  let clear = prepare_stmt(
    self.conn,
    "UPDATE supplier_quotes SET is_selected = 0 WHERE pr_id = ?1",
  )
  bind_str(clear, 1, pr_id)
  step_and_finalize(clear)

  let mark = prepare_stmt(
    self.conn,
    "UPDATE supplier_quotes SET is_selected = 1 WHERE id = ?1 AND pr_id = ?2",
  )
  bind_str(mark, 1, quote_id)
  bind_str(mark, 2, pr_id)
  step_and_finalize(mark)

  let upd = prepare_stmt(
    self.conn,
    "UPDATE purchase_requests SET selected_quote_id = ?2, updated_at = ?3 WHERE id = ?1",
  )
  bind_str(upd, 1, pr_id)
  bind_str(upd, 2, quote_id)
  bind_str(upd, 3, @plugin_kit.now_iso())
  step_and_finalize(upd)
}

///|
/// Convert a PR (using winning quote or explicit supplier) into a Purchase Order,
/// auto-recording historical item prices and creating a linked Accounts Payable entry.
pub fn Store::convert_pr_to_po(
  self : Store,
  pr_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> PurchaseOrder raise @plugin_kit.ApiFail {
  let pr = match self.get_purchase_request(pr_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("请购单不存在")
  }
  if pr.status == "ordered" {
    raise @plugin_kit.Conflict("ALREADY_ORDERED", "该请购单已生成采购订单")
  }
  if pr.status == "draft" || pr.status == "rejected" {
    raise @plugin_kit.BadRequest("INVALID_STATE", "请购单需审批通过后方可生成采购订单")
  }
  let pr_items = self.list_pr_items(pr_id)
  let quotes = self.list_quotes_for_pr(pr_id)
  let req_quote_id = json_str(body, "quoteId", pr.selected_quote_id)

  let mut chosen_quote : SupplierQuote? = None
  for q in quotes {
    if (req_quote_id != "" && q.id == req_quote_id) ||
      (req_quote_id == "" && q.is_selected) {
      chosen_quote = Some(q)
      break
    }
  }

  let today = today_iso_date()
  let now = @plugin_kit.now_iso()
  let (supplier_id, supplier_name, tax_rate, payment_terms, warranty_terms, settlement_days, exp_date, quote_id) = match
    chosen_quote {
    Some(q) => {
      let sup_days = match self.get_supplier(q.supplier_id) {
        Some(s) => s.settlement_days
        None => 30
      }
      let ed = json_str(
        body,
        "expectedDeliveryDate",
        add_days_iso(today, q.delivery_days),
      )
      (
        q.supplier_id,
        q.supplier_name,
        q.tax_rate,
        json_str(body, "paymentTerms", q.payment_terms),
        q.warranty_terms,
        sup_days,
        ed,
        q.id,
      )
    }
    None => {
      let sid = json_str(body, "supplierId", "")
      let sup = match self.get_supplier(sid) {
        Some(s) => s
        None =>
          raise @plugin_kit.BadRequest(
            "MISSING_SUPPLIER",
            "请先在比价表中选定中标供应商，或指定下单供应商",
          )
      }
      let ed = json_str(body, "expectedDeliveryDate", pr.needed_date)
      let tr = json_double(body, "taxRate", 13.0)
      (
        sup.id,
        sup.name,
        tr,
        json_str(body, "paymentTerms", sup.payment_terms),
        "1年质保",
        sup.settlement_days,
        ed,
        "",
      )
    }
  }

  let po_id = next_id("po")
  let ym = today[:4].to_owned() + today[5:7].to_owned()
  let po_seq = self.count_table("purchase_orders") + 1
  let po_pad = if po_seq < 10 { "00\{po_seq}" } else if po_seq < 100 { "0\{po_seq}" } else { "\{po_seq}" }
  let po_no = "PO-\{ym}-\{po_pad}"

  // Build PO item prices from chosen quote or PR estimates
  let quote_price_map : Map[String, Double] = Map([])
  if chosen_quote is Some(q) {
    for qi in q.items {
      quote_price_map[qi.pr_item_id] = qi.unit_price
    }
  }

  let mut subtotal = 0.0
  let po_line_rows : Array[(String, Int32, String, String, String, Double, Double)] = []
  for idx in 0..<pr_items.length() {
    let pi = pr_items[idx]
    let up = quote_price_map.get(pi.id).unwrap_or(pi.estimated_unit_price)
    subtotal = subtotal + round2(pi.quantity * up)
    po_line_rows.push(
      (pi.id, idx + 1, pi.item_name, pi.spec, pi.unit, pi.quantity, up),
    )
  }
  let (csub, tax_amount, total_amount) = compute_tax_totals(subtotal, tax_rate)
  let notes = json_str(body, "notes", pr.reason)

  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO purchase_orders(
      #|  id, po_no, pr_id, pr_no, quote_id, supplier_id, supplier_name,
      #|  department, buyer_id, buyer_name, approver_id, approver_name,
      #|  order_date, expected_delivery_date, actual_delivery_date,
      #|  payment_terms, warranty_terms, currency, tax_rate, subtotal, tax_amount, total_amount,
      #|  status, notes, created_by, created_at, updated_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,'',?15,?16,'CNY',?17,?18,?19,?20,'ordered',?21,?9,?22,?22)
    ),
  )
  bind_str(s, 1, po_id)
  bind_str(s, 2, po_no)
  bind_str(s, 3, pr.id)
  bind_str(s, 4, pr.pr_no)
  bind_str(s, 5, quote_id)
  bind_str(s, 6, supplier_id)
  bind_str(s, 7, supplier_name)
  bind_str(s, 8, pr.department)
  bind_int(s, 9, user.userid)
  bind_str(s, 10, user.nickname)
  bind_int(s, 11, pr.approver_id)
  bind_str(s, 12, pr.approver_name)
  bind_str(s, 13, today)
  bind_str(s, 14, exp_date)
  bind_str(s, 15, payment_terms)
  bind_str(s, 16, warranty_terms)
  bind_double(s, 17, tax_rate)
  bind_double(s, 18, csub)
  bind_double(s, 19, tax_amount)
  bind_double(s, 20, total_amount)
  bind_str(s, 21, notes)
  bind_str(s, 22, now)
  step_and_finalize(s)

  for line in po_line_rows {
    let (lsub, ltax, ltot) = compute_tax_totals(line.5 * line.6, tax_rate)
    let item_stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO po_items(
        #|  id, po_id, pr_item_id, line_no, item_name, spec, unit,
        #|  quantity, unit_price, tax_rate, line_subtotal, line_tax, line_total,
        #|  received_qty, qualified_qty, defect_qty
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,0,0,0)
      ),
    )
    bind_str(item_stmt, 1, next_id("poi"))
    bind_str(item_stmt, 2, po_id)
    bind_str(item_stmt, 3, line.0)
    bind_int(item_stmt, 4, line.1)
    bind_str(item_stmt, 5, line.2)
    bind_str(item_stmt, 6, line.3)
    bind_str(item_stmt, 7, line.4)
    bind_double(item_stmt, 8, line.5)
    bind_double(item_stmt, 9, line.6)
    bind_double(item_stmt, 10, tax_rate)
    bind_double(item_stmt, 11, lsub)
    bind_double(item_stmt, 12, ltax)
    bind_double(item_stmt, 13, ltot)
    step_and_finalize(item_stmt)

    // Record item price history baseline automatically
    self.record_price_history(
      line.2, line.3, line.4, line.6, supplier_id, supplier_name, po_id, po_no, today,
    )
  }

  // Mark PR as ordered
  let upd_pr = prepare_stmt(
    self.conn,
    "UPDATE purchase_requests SET status='ordered', selected_quote_id=?2, po_id=?3, updated_at=?4 WHERE id=?1",
  )
  bind_str(upd_pr, 1, pr.id)
  bind_str(upd_pr, 2, quote_id)
  bind_str(upd_pr, 3, po_id)
  bind_str(upd_pr, 4, now)
  step_and_finalize(upd_pr)

  // Auto-generate Accounts Payable entry
  let ap_seq = self.count_table("accounts_payable") + 1
  let ap_pad = if ap_seq < 10 { "00\{ap_seq}" } else if ap_seq < 100 { "0\{ap_seq}" } else { "\{ap_seq}" }
  let ap_no = "AP-\{ym}-\{ap_pad}"
  let due_date = add_days_iso(today, if settlement_days > 0 { settlement_days } else { 30 })
  let ap_stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO accounts_payable(
      #|  id, ap_no, po_id, po_no, supplier_id, supplier_name,
      #|  original_amount, rma_deduction_amount,
      #|  total_amount, paid_amount, unpaid_amount, due_date, status,
      #|  invoice_no, notes, created_at, updated_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,0,?7,0,?7,?8,'unpaid','',?9,?10,?10)
    ),
  )
  bind_str(ap_stmt, 1, next_id("ap"))
  bind_str(ap_stmt, 2, ap_no)
  bind_str(ap_stmt, 3, po_id)
  bind_str(ap_stmt, 4, po_no)
  bind_str(ap_stmt, 5, supplier_id)
  bind_str(ap_stmt, 6, supplier_name)
  bind_double(ap_stmt, 7, total_amount)
  bind_str(ap_stmt, 8, due_date)
  bind_str(ap_stmt, 9, "由采购订单 \{po_no} 自动生成（\{payment_terms}）")
  bind_str(ap_stmt, 10, now)
  step_and_finalize(ap_stmt)

  match self.get_purchase_order(po_id) {
    Some(po) => po
    None => raise @plugin_kit.Internal("Failed to load generated PO")
  }
}

///|
pub fn Store::list_purchase_orders(
  self : Store,
  status~ : String = "all",
  supplier_id~ : String = "all",
  keyword~ : String = "",
) -> Array[PurchaseOrder] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT po.id, po.po_no, po.pr_id, po.pr_no, po.quote_id, po.supplier_id, po.supplier_name,
      #|  po.department, po.buyer_id, po.buyer_name, po.approver_id, po.approver_name,
      #|  po.order_date, po.expected_delivery_date, po.actual_delivery_date,
      #|  po.payment_terms, po.warranty_terms, po.currency, po.tax_rate,
      #|  po.subtotal, po.tax_amount, po.total_amount, po.status, po.notes,
      #|  COALESCE((SELECT SUM(quantity) FROM po_items pi WHERE pi.po_id = po.id), 0),
      #|  COALESCE((SELECT SUM(received_qty) FROM po_items pi WHERE pi.po_id = po.id), 0),
      #|  COALESCE((SELECT SUM(defect_qty) FROM po_items pi WHERE pi.po_id = po.id), 0),
      #|  (SELECT COUNT(*) FROM receipts r WHERE r.po_id = po.id),
      #|  (SELECT COUNT(*) FROM receipts r WHERE r.po_id = po.id AND r.qc_status != 'passed' AND r.task_converted = 0),
      #|  po.created_by, po.created_at, po.updated_at
      #|FROM purchase_orders po
      #|ORDER BY po.updated_at DESC, po.po_no DESC
    ),
  )
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[PurchaseOrder] = []
  try {
    while stmt.step() {
      let po : PurchaseOrder = {
        id: col_str(stmt, 0),
        po_no: col_str(stmt, 1),
        pr_id: col_str(stmt, 2),
        pr_no: col_str(stmt, 3),
        quote_id: col_str(stmt, 4),
        supplier_id: col_str(stmt, 5),
        supplier_name: col_str(stmt, 6),
        department: col_str(stmt, 7),
        buyer_id: col_int(stmt, 8),
        buyer_name: col_str(stmt, 9),
        approver_id: col_int(stmt, 10),
        approver_name: col_str(stmt, 11),
        order_date: col_str(stmt, 12),
        expected_delivery_date: col_str(stmt, 13),
        actual_delivery_date: col_str(stmt, 14),
        payment_terms: col_str(stmt, 15),
        warranty_terms: col_str(stmt, 16),
        currency: col_str(stmt, 17),
        tax_rate: col_double(stmt, 18),
        subtotal: col_double(stmt, 19),
        tax_amount: col_double(stmt, 20),
        total_amount: col_double(stmt, 21),
        status: col_str(stmt, 22),
        notes: col_str(stmt, 23),
        total_ordered_qty: col_double(stmt, 24),
        total_received_qty: col_double(stmt, 25),
        total_defect_qty: col_double(stmt, 26),
        receipt_count: col_int(stmt, 27),
        has_open_qc_issue: col_int(stmt, 28) > 0,
        created_by: col_int(stmt, 29),
        created_at: col_str(stmt, 30),
        updated_at: col_str(stmt, 31),
      }
      if status != "all" && status != "" && po.status != status {
        continue
      }
      if supplier_id != "all" && supplier_id != "" && po.supplier_id != supplier_id {
        continue
      }
      if kw != "" {
        let hay = "\{po.po_no} \{po.pr_no} \{po.supplier_name} \{po.department} \{po.notes}".to_lower()
        if !hay.contains(kw) {
          continue
        }
      }
      out.push(po)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_purchase_order(
  self : Store,
  id : String,
) -> PurchaseOrder? raise @plugin_kit.ApiFail {
  let all = self.list_purchase_orders()
  for po in all {
    if po.id == id {
      return Some(po)
    }
  }
  None
}

///|
pub fn Store::list_po_items(
  self : Store,
  po_id : String,
) -> Array[PoItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, po_id, pr_item_id, line_no, item_name, spec, unit,
      #|  quantity, unit_price, tax_rate, line_subtotal, line_tax, line_total,
      #|  received_qty, qualified_qty, defect_qty
      #|FROM po_items WHERE po_id = ?1 ORDER BY line_no ASC
    ),
  )
  bind_str(stmt, 1, po_id)
  let out : Array[PoItem] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        po_id: col_str(stmt, 1),
        pr_item_id: col_str(stmt, 2),
        line_no: col_int(stmt, 3),
        item_name: col_str(stmt, 4),
        spec: col_str(stmt, 5),
        unit: col_str(stmt, 6),
        quantity: col_double(stmt, 7),
        unit_price: col_double(stmt, 8),
        tax_rate: col_double(stmt, 9),
        line_subtotal: col_double(stmt, 10),
        line_tax: col_double(stmt, 11),
        line_total: col_double(stmt, 12),
        received_qty: col_double(stmt, 13),
        qualified_qty: col_double(stmt, 14),
        defect_qty: col_double(stmt, 15),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::change_po_status(
  self : Store,
  po_id : String,
  action : String,
) -> PurchaseOrder raise @plugin_kit.ApiFail {
  let po = match self.get_purchase_order(po_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("采购订单不存在")
  }
  let next_status = match action {
    "confirm" => {
      if po.status != "pending_confirm" {
        raise @plugin_kit.BadRequest("INVALID_TRANSITION", "仅待确认订单可执行确认下单")
      }
      "ordered"
    }
    "cancel" => {
      if po.receipt_count > 0 || po.status == "completed" {
        raise @plugin_kit.Conflict("PO_HAS_RECEIPTS", "已有到货记录或已验收完成的订单不可取消")
      }
      "cancelled"
    }
    _ => raise @plugin_kit.BadRequest("INVALID_ACTION", "不支持的订单操作")
  }
  let s = prepare_stmt(
    self.conn,
    "UPDATE purchase_orders SET status=?2, updated_at=?3 WHERE id=?1",
  )
  bind_str(s, 1, po_id)
  bind_str(s, 2, next_status)
  bind_str(s, 3, @plugin_kit.now_iso())
  step_and_finalize(s)

  match self.get_purchase_order(po_id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("Failed to reload PO")
  }
}

///|
fn Store::get_uploads_by_ids(
  self : Store,
  ids : Array[String],
) -> Array[UploadedFile] raise @plugin_kit.ApiFail {
  let out : Array[UploadedFile] = []
  for id in ids {
    let trimmed = id.trim().to_owned()
    if trimmed == "" {
      continue
    }
    let stmt = prepare_stmt(
      self.conn,
      "SELECT id, filename, ext, mime, size, is_image, storage_name, uploaded_by, created_at FROM uploads WHERE id = ?1",
    )
    bind_str(stmt, 1, trimmed)
    try {
      if stmt.step() {
        out.push({
          id: col_str(stmt, 0),
          filename: col_str(stmt, 1),
          ext: col_str(stmt, 2),
          mime: col_str(stmt, 3),
          size: col_int(stmt, 4),
          is_image: col_int(stmt, 5) != 0,
          storage_name: col_str(stmt, 6),
          uploaded_by: col_int(stmt, 7),
          created_at: col_str(stmt, 8),
        })
      }
    } catch {
      _ => ()
    }
    stmt.finalize() catch { _ => () }
  }
  out
}

///|
fn parse_string_array_json(raw : String) -> Array[String] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  let out : Array[String] = []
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
pub fn Store::list_receipts_for_po(
  self : Store,
  po_id : String,
) -> Array[GoodsReceipt] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, grn_no, po_id, po_no, supplier_id, supplier_name, received_date,
      #|  receiver_id, receiver_name, inspector_id, inspector_name,
      #|  qc_status, defect_reason, handling_note, task_converted, task_title,
      #|  task_converted_at, task_converted_by, attachments_json, created_by, created_at
      #|FROM receipts WHERE po_id = ?1 ORDER BY created_at DESC
    ),
  )
  bind_str(stmt, 1, po_id)
  let raw : Array[(GoodsReceipt, String)] = []
  try {
    while stmt.step() {
      let att_json = col_str(stmt, 18)
      raw.push(
        (
          {
            id: col_str(stmt, 0),
            grn_no: col_str(stmt, 1),
            po_id: col_str(stmt, 2),
            po_no: col_str(stmt, 3),
            supplier_id: col_str(stmt, 4),
            supplier_name: col_str(stmt, 5),
            received_date: col_str(stmt, 6),
            receiver_id: col_int(stmt, 7),
            receiver_name: col_str(stmt, 8),
            inspector_id: col_int(stmt, 9),
            inspector_name: col_str(stmt, 10),
            qc_status: col_str(stmt, 11),
            defect_reason: col_str(stmt, 12),
            handling_note: col_str(stmt, 13),
            task_converted: col_int(stmt, 14) != 0,
            task_title: col_str(stmt, 15),
            task_converted_at: col_str(stmt, 16),
            task_converted_by: col_int(stmt, 17),
            attachments: [],
            items: [],
            created_by: col_int(stmt, 19),
            created_at: col_str(stmt, 20),
          },
          att_json,
        ),
      )
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }

  let out : Array[GoodsReceipt] = []
  for pair in raw {
    let rc = pair.0
    let att_ids = parse_string_array_json(pair.1)
    let attachments = self.get_uploads_by_ids(att_ids)
    let istmt = prepare_stmt(
      self.conn,
      (
        #|SELECT id, receipt_id, po_item_id, item_name, spec, unit,
        #|  ordered_qty, received_qty, qualified_qty, defect_qty, defect_note
        #|FROM receipt_items WHERE receipt_id = ?1
      ),
    )
    bind_str(istmt, 1, rc.id)
    let items : Array[ReceiptItem] = []
    try {
      while istmt.step() {
        items.push({
          id: col_str(istmt, 0),
          receipt_id: col_str(istmt, 1),
          po_item_id: col_str(istmt, 2),
          item_name: col_str(istmt, 3),
          spec: col_str(istmt, 4),
          unit: col_str(istmt, 5),
          ordered_qty: col_double(istmt, 6),
          received_qty: col_double(istmt, 7),
          qualified_qty: col_double(istmt, 8),
          defect_qty: col_double(istmt, 9),
          defect_note: col_str(istmt, 10),
        })
      }
    } catch {
      _ => ()
    }
    istmt.finalize() catch { _ => () }
    out.push({ ..rc, attachments, items })
  }
  out
}

///|
pub fn Store::create_goods_receipt(
  self : Store,
  po_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> GoodsReceipt raise @plugin_kit.ApiFail {
  let po = match self.get_purchase_order(po_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("采购订单不存在")
  }
  if po.status == "cancelled" {
    raise @plugin_kit.BadRequest("PO_CANCELLED", "已取消的订单不能登记到货验收")
  }
  let po_items = self.list_po_items(po_id)
  let po_item_map : Map[String, PoItem] = Map([])
  for it in po_items {
    po_item_map[it.id] = it
  }

  let raw_items = match body.get("items") {
    Some(Array(arr)) => arr
    _ => raise @plugin_kit.BadRequest("MISSING_ITEMS", "请录入至少一条到货验收明细")
  }

  let lines : Array[(PoItem, Double, Double, Double, String)] = []
  let mut total_recv_in_batch = 0.0
  let mut total_qual_in_batch = 0.0
  let mut total_def_in_batch = 0.0
  for raw in raw_items {
    if raw is Object(m) {
      let poi_id = json_str(m, "poItemId", "")
      match po_item_map.get(poi_id) {
        None => continue
        Some(poi) => {
          let recv = json_double(m, "receivedQty", 0.0)
          let qual = json_double(m, "qualifiedQty", recv)
          let def = json_double(m, "defectQty", 0.0)
          let note = json_str(m, "defectNote", "")
          if recv <= 0.0 {
            continue
          }
          if qual < 0.0 || def < 0.0 || (qual + def - recv).abs() > 0.01 {
            raise @plugin_kit.BadRequest(
              "INVALID_QC_QTY",
              "合格数量与不良数量之和必须等于实收数量",
            )
          }
          total_recv_in_batch = total_recv_in_batch + recv
          total_qual_in_batch = total_qual_in_batch + qual
          total_def_in_batch = total_def_in_batch + def
          lines.push((poi, recv, qual, def, note))
        }
      }
    }
  }
  if lines.is_empty() || total_recv_in_batch <= 0.0 {
    raise @plugin_kit.BadRequest("MISSING_QTY", "本次实收数量必须大于 0")
  }

  let qc_status = if total_def_in_batch <= 0.005 {
    "passed"
  } else if total_qual_in_batch <= 0.005 {
    "failed"
  } else {
    "partial_issue"
  }

  let today = today_iso_date()
  let received_date = json_str(body, "receivedDate", today)
  let defect_reason = json_str(body, "defectReason", "")
  let handling_note = json_str(body, "handlingNote", "")
  let att_ids : Array[Json] = []
  if body.get("attachmentIds") is Some(Array(arr)) {
    for a in arr {
      if a is String(s) && s.trim().to_owned() != "" {
        att_ids.push(Json::string(s.trim().to_owned()))
      }
    }
  }
  let att_json = Json::array(att_ids).stringify()

  let rc_id = next_id("rc")
  let ym = today[:4].to_owned() + today[5:7].to_owned()
  let seq = self.count_table("receipts") + 1
  let pad = if seq < 10 { "00\{seq}" } else if seq < 100 { "0\{seq}" } else { "\{seq}" }
  let grn_no = "GRN-\{ym}-\{pad}"
  let now = @plugin_kit.now_iso()

  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO receipts(
      #|  id, grn_no, po_id, po_no, supplier_id, supplier_name, received_date,
      #|  receiver_id, receiver_name, inspector_id, inspector_name,
      #|  qc_status, defect_reason, handling_note, task_converted, task_title,
      #|  task_converted_at, task_converted_by, attachments_json, created_by, created_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?8,?9,?10,?11,?12,0,'','',0,?13,?8,?14)
    ),
  )
  bind_str(s, 1, rc_id)
  bind_str(s, 2, grn_no)
  bind_str(s, 3, po.id)
  bind_str(s, 4, po.po_no)
  bind_str(s, 5, po.supplier_id)
  bind_str(s, 6, po.supplier_name)
  bind_str(s, 7, received_date)
  bind_int(s, 8, user.userid)
  bind_str(s, 9, user.nickname)
  bind_str(s, 10, qc_status)
  bind_str(s, 11, defect_reason)
  bind_str(s, 12, handling_note)
  bind_str(s, 13, att_json)
  bind_str(s, 14, now)
  step_and_finalize(s)

  for line in lines {
    let poi = line.0
    let rs = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO receipt_items(
        #|  id, receipt_id, po_item_id, item_name, spec, unit,
        #|  ordered_qty, received_qty, qualified_qty, defect_qty, defect_note
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
      ),
    )
    bind_str(rs, 1, next_id("rci"))
    bind_str(rs, 2, rc_id)
    bind_str(rs, 3, poi.id)
    bind_str(rs, 4, poi.item_name)
    bind_str(rs, 5, poi.spec)
    bind_str(rs, 6, poi.unit)
    bind_double(rs, 7, poi.quantity)
    bind_double(rs, 8, line.1)
    bind_double(rs, 9, line.2)
    bind_double(rs, 10, line.3)
    bind_str(rs, 11, line.4)
    step_and_finalize(rs)

    let upd_poi = prepare_stmt(
      self.conn,
      "UPDATE po_items SET received_qty = received_qty + ?2, qualified_qty = qualified_qty + ?3, defect_qty = defect_qty + ?4 WHERE id = ?1",
    )
    bind_str(upd_poi, 1, poi.id)
    bind_double(upd_poi, 2, line.1)
    bind_double(upd_poi, 3, line.2)
    bind_double(upd_poi, 4, line.3)
    step_and_finalize(upd_poi)
  }

  // Re-evaluate PO completion status
  let refreshed_items = self.list_po_items(po_id)
  let mut all_qualified = true
  for item in refreshed_items {
    if item.qualified_qty + 0.005 < item.quantity {
      all_qualified = false
      break
    }
  }
  let next_po_status = if all_qualified { "completed" } else { "partial_received" }
  let upd_po = prepare_stmt(
    self.conn,
    "UPDATE purchase_orders SET status=?2, actual_delivery_date=?3, updated_at=?4 WHERE id=?1",
  )
  bind_str(upd_po, 1, po_id)
  bind_str(upd_po, 2, next_po_status)
  bind_str(upd_po, 3, received_date)
  bind_str(upd_po, 4, now)
  step_and_finalize(upd_po)

  let receipts = self.list_receipts_for_po(po_id)
  for r in receipts {
    if r.id == rc_id {
      return r
    }
  }
  raise @plugin_kit.Internal("Failed to reload created receipt")
}

///|
pub fn Store::mark_receipt_task_converted(
  self : Store,
  receipt_id : String,
  task_title : String,
  user_id : Int32,
) -> GoodsReceipt raise @plugin_kit.ApiFail {
  let check = prepare_stmt(self.conn, "SELECT po_id FROM receipts WHERE id = ?1")
  bind_str(check, 1, receipt_id)
  let mut po_id = ""
  try {
    if check.step() {
      po_id = col_str(check, 0)
    }
  } catch {
    _ => ()
  }
  check.finalize() catch { _ => () }
  if po_id == "" {
    raise @plugin_kit.NotFound("验收记录不存在")
  }
  let s = prepare_stmt(
    self.conn,
    "UPDATE receipts SET task_converted=1, task_title=?2, task_converted_at=?3, task_converted_by=?4 WHERE id=?1",
  )
  bind_str(s, 1, receipt_id)
  bind_str(s, 2, task_title)
  bind_str(s, 3, @plugin_kit.now_iso())
  bind_int(s, 4, user_id)
  step_and_finalize(s)

  let list = self.list_receipts_for_po(po_id)
  for r in list {
    if r.id == receipt_id {
      return r
    }
  }
  raise @plugin_kit.Internal("Failed to reload receipt")
}

///|
pub fn Store::list_payables(
  self : Store,
  status~ : String = "all",
  supplier_id~ : String = "all",
  keyword~ : String = "",
) -> Array[AccountPayable] raise @plugin_kit.ApiFail {
  let today = today_iso_date()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT ap.id, ap.ap_no, ap.po_id, ap.po_no, ap.supplier_id, ap.supplier_name,
      #|  ap.original_amount, ap.rma_deduction_amount,
      #|  ap.total_amount, ap.paid_amount, ap.unpaid_amount, ap.due_date,
      #|  ap.invoice_no, ap.notes,
      #|  (SELECT COUNT(*) FROM ap_payments p WHERE p.ap_id = ap.id),
      #|  COALESCE((SELECT SUM(pi.total_amount) FROM purchase_invoices pi WHERE pi.po_id = ap.po_id), 0),
      #|  ap.created_at, ap.updated_at
      #|FROM accounts_payable ap
      #|ORDER BY ap.due_date ASC, ap.ap_no DESC
    ),
  )
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[AccountPayable] = []
  try {
    while stmt.step() {
      let orig_raw = col_double(stmt, 6)
      let rma_ded = round2(col_double(stmt, 7))
      let total = round2(col_double(stmt, 8))
      let original_amount = if orig_raw > 0.0 { round2(orig_raw) } else { round2(total + rma_ded) }
      let paid = round2(col_double(stmt, 9))
      let due = col_str(stmt, 11)
      let invoiced = round2(col_double(stmt, 15))
      let pending_inv = round2(if total - invoiced > 0.0 { total - invoiced } else { 0.0 })
      let unpaid = round2(if total - paid > 0.0 { total - paid } else { 0.0 })
      let (computed_status, overdue_days) = compute_ap_status_and_overdue(
        total, paid, due, today,
      )
      let ap : AccountPayable = {
        id: col_str(stmt, 0),
        ap_no: col_str(stmt, 1),
        po_id: col_str(stmt, 2),
        po_no: col_str(stmt, 3),
        supplier_id: col_str(stmt, 4),
        supplier_name: col_str(stmt, 5),
        original_amount,
        rma_deduction_amount: rma_ded,
        total_amount: total,
        paid_amount: paid,
        unpaid_amount: unpaid,
        invoiced_amount: invoiced,
        pending_invoice_amount: pending_inv,
        due_date: due,
        status: computed_status,
        overdue_days,
        invoice_no: col_str(stmt, 12),
        notes: col_str(stmt, 13),
        payment_count: col_int(stmt, 14),
        created_at: col_str(stmt, 16),
        updated_at: col_str(stmt, 17),
      }
      if status != "all" && status != "" && ap.status != status {
        continue
      }
      if supplier_id != "all" && supplier_id != "" && ap.supplier_id != supplier_id {
        continue
      }
      if kw != "" {
        let hay = "\{ap.ap_no} \{ap.po_no} \{ap.supplier_name} \{ap.invoice_no} \{ap.notes}".to_lower()
        if !hay.contains(kw) {
          continue
        }
      }
      out.push(ap)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_payable(
  self : Store,
  id : String,
) -> AccountPayable? raise @plugin_kit.ApiFail {
  let all = self.list_payables()
  for ap in all {
    if ap.id == id {
      return Some(ap)
    }
  }
  None
}

///|
pub fn Store::get_payable_by_po(
  self : Store,
  po_id : String,
) -> AccountPayable? raise @plugin_kit.ApiFail {
  let all = self.list_payables()
  for ap in all {
    if ap.po_id == po_id {
      return Some(ap)
    }
  }
  None
}

///|
pub fn Store::list_ap_payments(
  self : Store,
  ap_id : String,
) -> Array[ApPayment] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, ap_id, payment_date, amount, method, voucher_no,
      #|  operator_id, operator_name, note, created_at
      #|FROM ap_payments WHERE ap_id = ?1 ORDER BY payment_date DESC, created_at DESC
    ),
  )
  bind_str(stmt, 1, ap_id)
  let out : Array[ApPayment] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        ap_id: col_str(stmt, 1),
        payment_date: col_str(stmt, 2),
        amount: col_double(stmt, 3),
        pay_method: col_str(stmt, 4),
        voucher_no: col_str(stmt, 5),
        operator_id: col_int(stmt, 6),
        operator_name: col_str(stmt, 7),
        note: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::record_ap_payment(
  self : Store,
  ap_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> (AccountPayable, ApPayment) raise @plugin_kit.ApiFail {
  let ap = match self.get_payable(ap_id) {
    Some(a) => a
    None => raise @plugin_kit.NotFound("应付账款记录不存在")
  }
  let amount = round2(json_double(body, "amount", 0.0))
  if amount <= 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "付款金额必须大于 0")
  }
  if amount > ap.unpaid_amount + 0.01 {
    raise @plugin_kit.BadRequest("EXCEEDS_UNPAID", "本次付款金额不能超过当前未付余额")
  }
  let today = today_iso_date()
  let payment_date = json_str(body, "paymentDate", today)
  let pay_method = validate_payment_method(json_str(body, "method", "bank_transfer"))
  let voucher_no = json_str(body, "voucherNo", "")
  let invoice_no = json_str(body, "invoiceNo", ap.invoice_no)
  let note = json_str(body, "note", "")
  let pay_id = next_id("pay")
  let now = @plugin_kit.now_iso()

  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO ap_payments(
      #|  id, ap_id, payment_date, amount, method, voucher_no,
      #|  operator_id, operator_name, note, created_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
    ),
  )
  bind_str(s, 1, pay_id)
  bind_str(s, 2, ap_id)
  bind_str(s, 3, payment_date)
  bind_double(s, 4, amount)
  bind_str(s, 5, pay_method)
  bind_str(s, 6, voucher_no)
  bind_int(s, 7, user.userid)
  bind_str(s, 8, user.nickname)
  bind_str(s, 9, note)
  bind_str(s, 10, now)
  step_and_finalize(s)

  let new_paid = round2(ap.paid_amount + amount)
  let new_unpaid = round2(if ap.total_amount - new_paid < 0.0 { 0.0 } else { ap.total_amount - new_paid })
  let (new_status, _) = compute_ap_status_and_overdue(
    ap.total_amount, new_paid, ap.due_date, today,
  )
  let upd = prepare_stmt(
    self.conn,
    "UPDATE accounts_payable SET paid_amount=?2, unpaid_amount=?3, status=?4, invoice_no=?5, updated_at=?6 WHERE id=?1",
  )
  bind_str(upd, 1, ap_id)
  bind_double(upd, 2, new_paid)
  bind_double(upd, 3, new_unpaid)
  bind_str(upd, 4, new_status)
  bind_str(upd, 5, invoice_no)
  bind_str(upd, 6, now)
  step_and_finalize(upd)

  let updated_ap = match self.get_payable(ap_id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("Failed to reload payable")
  }
  let payment : ApPayment = {
    id: pay_id,
    ap_id,
    payment_date,
    amount,
    pay_method,
    voucher_no,
    operator_id: user.userid,
    operator_name: user.nickname,
    note,
    created_at: now,
  }
  (updated_ap, payment)
}

///|
pub fn Store::save_upload(
  self : Store,
  id : String,
  filename : String,
  ext : String,
  mime : String,
  size : Int32,
  is_image : Bool,
  storage_name : String,
  user_id : Int32,
) -> UploadedFile raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO uploads(
      #|  id, filename, ext, mime, size, is_image, storage_name, uploaded_by, created_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
    ),
  )
  bind_str(s, 1, id)
  bind_str(s, 2, filename)
  bind_str(s, 3, ext)
  bind_str(s, 4, mime)
  bind_int(s, 5, size)
  bind_int(s, 6, if is_image { 1 } else { 0 })
  bind_str(s, 7, storage_name)
  bind_int(s, 8, user_id)
  bind_str(s, 9, now)
  step_and_finalize(s)
  {
    id,
    filename,
    ext,
    mime,
    size,
    is_image,
    storage_name,
    uploaded_by: user_id,
    created_at: now,
  }
}

///|
pub fn Store::get_upload(
  self : Store,
  id : String,
) -> UploadedFile? raise @plugin_kit.ApiFail {
  let list = self.get_uploads_by_ids([id])
  if list.is_empty() { None } else { Some(list[0]) }
}

///|
pub fn Store::get_dashboard_kpi(
  self : Store,
) -> DashboardKpi raise @plugin_kit.ApiFail {
  let prs = self.list_purchase_requests()
  let mut pending_pr : Int32 = 0
  let mut comparing_pr : Int32 = 0
  for pr in prs {
    if pr.status == "pending_approval" {
      pending_pr = pending_pr + 1
    } else if pr.status == "comparing" {
      comparing_pr = comparing_pr + 1
    }
  }

  let pos = self.list_purchase_orders()
  let mut active_po : Int32 = 0
  let mut qc_issues : Int32 = 0
  let mut total_po_amount = 0.0
  for po in pos {
    if po.status != "cancelled" {
      total_po_amount = total_po_amount + po.total_amount
    }
    if po.status == "pending_confirm" || po.status == "ordered" || po.status == "partial_received" {
      active_po = active_po + 1
    }
    if po.has_open_qc_issue {
      qc_issues = qc_issues + 1
    }
  }

  let aps = self.list_payables()
  let mut total_unpaid = 0.0
  let mut overdue_count : Int32 = 0
  let mut overdue_amount = 0.0
  for ap in aps {
    total_unpaid = total_unpaid + ap.unpaid_amount
    if ap.status == "overdue" {
      overdue_count = overdue_count + 1
      overdue_amount = overdue_amount + ap.unpaid_amount
    }
  }

  let sups = self.list_suppliers(status="active")
  let mut sum_ot = 0.0
  let mut sum_qc = 0.0
  for s in sups {
    sum_ot = sum_ot + s.on_time_rate
    sum_qc = sum_qc + s.qc_pass_rate
  }
  let n = sups.length().to_double()
  let avg_ot = if n > 0.0 { round1(sum_ot / n) } else { 0.0 }
  let avg_qc = if n > 0.0 { round1(sum_qc / n) } else { 0.0 }

  let analytics = self.get_procurement_analytics()
  let catalog_count = self.count_table("catalog_items")
  let rmas = self.list_rma_records()
  let mut open_rma : Int32 = 0
  for r in rmas {
    if r.status == "open" {
      open_rma = open_rma + 1
    }
  }

  {
    pending_pr_count: pending_pr,
    comparing_pr_count: comparing_pr,
    active_po_count: active_po,
    qc_issue_count: qc_issues,
    total_po_amount: round2(total_po_amount),
    total_ap_unpaid: round2(total_unpaid),
    overdue_ap_count: overdue_count,
    overdue_ap_amount: round2(overdue_amount),
    active_supplier_count: sups.length(),
    avg_on_time_rate: avg_ot,
    avg_qc_pass_rate: avg_qc,
    catalog_count,
    open_rma_count: open_rma,
    total_savings_amount: analytics.total_savings_amount,
    savings_rate_percent: analytics.savings_rate_percent,
    pending_invoice_total: analytics.total_pending_invoice_amount,
    rma_deduction_total: analytics.total_rma_deduction_amount,
  }
}
