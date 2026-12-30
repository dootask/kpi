///|
/// SQLite WAL persistence layer for DooTask Quotes & Statements.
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
fn bind_all(
  stmt : @sqlite3.Statement,
  vals : Array[@sqlite3.Value],
) -> Unit raise @plugin_kit.ApiFail {
  for i in 0..<vals.length() {
    stmt.bind(index=i + 1, vals[i]) catch {
      e =>
        raise @plugin_kit.Internal(
          "SQL bind failed at \{i + 1}: \{@debug.to_string(e)}",
        )
    }
  }
}

///|
fn step_stmt(stmt : @sqlite3.Statement) -> Bool raise @plugin_kit.ApiFail {
  stmt.step() catch {
    e => raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
  }
}

///|
fn finalize_stmt(stmt : @sqlite3.Statement) -> Unit {
  stmt.finalize() catch { _ => () }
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
fn parse_int_array_json(raw : String) -> Array[Int32] {
  let out : Array[Int32] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for v in arr {
        match v {
          Number(n, ..) => {
            let id = n.to_int()
            if id > 0 && !out.contains(id) {
              out.push(id)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
fn int_array_to_json_str(ids : Array[Int32]) -> String {
  Json::array(ids.map(fn(id) { Json::number(id.to_double()) })).stringify()
}

///|
pub fn Store::open(
  db_path : String,
  default_company_name~ : String = "星辰云科信息技术有限公司",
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
  let store : Store = { conn }
  store.migrate()
  store.ensure_default_settings(default_company_name)
  if !skip_seed {
    store.seed_if_empty(default_company_name)
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    #|CREATE TABLE IF NOT EXISTS catalog_items (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  spec TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT 'software',
    #|  unit TEXT NOT NULL DEFAULT '项',
    #|  unit_price REAL NOT NULL DEFAULT 0,
    #|  cost_price REAL NOT NULL DEFAULT 0,
    #|  tax_rate REAL NOT NULL DEFAULT 6,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS quotes (
    #|  id TEXT PRIMARY KEY,
    #|  group_id TEXT NOT NULL,
    #|  quote_no TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  is_latest INTEGER NOT NULL DEFAULT 1,
    #|  doc_type TEXT NOT NULL DEFAULT 'quote',
    #|  title TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  customer_name TEXT NOT NULL DEFAULT '',
    #|  customer_contact TEXT NOT NULL DEFAULT '',
    #|  customer_email TEXT NOT NULL DEFAULT '',
    #|  customer_phone TEXT NOT NULL DEFAULT '',
    #|  customer_address TEXT NOT NULL DEFAULT '',
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  discount_type TEXT NOT NULL DEFAULT 'none',
    #|  discount_value REAL NOT NULL DEFAULT 0,
    #|  subtotal_excl_tax REAL NOT NULL DEFAULT 0,
    #|  discount_total REAL NOT NULL DEFAULT 0,
    #|  tax_total REAL NOT NULL DEFAULT 0,
    #|  grand_total REAL NOT NULL DEFAULT 0,
    #|  cost_total REAL NOT NULL DEFAULT 0,
    #|  gross_profit REAL NOT NULL DEFAULT 0,
    #|  gross_margin REAL NOT NULL DEFAULT 0,
    #|  issue_date TEXT NOT NULL,
    #|  valid_until TEXT NOT NULL DEFAULT '',
    #|  billing_period TEXT NOT NULL DEFAULT '',
    #|  company_name TEXT NOT NULL DEFAULT '',
    #|  bank_info TEXT NOT NULL DEFAULT '',
    #|  terms TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  internal_notes TEXT NOT NULL DEFAULT '',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  cc_userids_json TEXT NOT NULL DEFAULT '[]',
    #|  project_id INTEGER NOT NULL DEFAULT 0,
    #|  share_token TEXT NOT NULL DEFAULT '',
    #|  share_passcode TEXT NOT NULL DEFAULT '',
    #|  share_expires_at INTEGER NOT NULL DEFAULT 0,
    #|  view_count INTEGER NOT NULL DEFAULT 0,
    #|  last_viewed_at INTEGER NOT NULL DEFAULT 0,
    #|  confirmed_by_name TEXT NOT NULL DEFAULT '',
    #|  confirmed_by_contact TEXT NOT NULL DEFAULT '',
    #|  confirmed_remark TEXT NOT NULL DEFAULT '',
    #|  signature_data TEXT NOT NULL DEFAULT '',
    #|  signature_mode TEXT NOT NULL DEFAULT '',
    #|  confirmed_at INTEGER NOT NULL DEFAULT 0,
    #|  content_sha256 TEXT NOT NULL DEFAULT '',
    #|  revision_comment TEXT NOT NULL DEFAULT '',
    #|  revision_requested_by TEXT NOT NULL DEFAULT '',
    #|  revision_requested_at INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_quotes_group ON quotes(group_id, version);
    #|CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status, is_latest);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_quotes_share_token ON quotes(share_token) WHERE share_token != '';
    #|CREATE TABLE IF NOT EXISTS quote_items (
    #|  id TEXT PRIMARY KEY,
    #|  quote_id TEXT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  catalog_item_id TEXT NOT NULL DEFAULT '',
    #|  code TEXT NOT NULL DEFAULT '',
    #|  name TEXT NOT NULL,
    #|  spec TEXT NOT NULL DEFAULT '',
    #|  unit TEXT NOT NULL DEFAULT '项',
    #|  quantity REAL NOT NULL DEFAULT 1,
    #|  unit_price REAL NOT NULL DEFAULT 0,
    #|  cost_price REAL NOT NULL DEFAULT 0,
    #|  discount_percent REAL NOT NULL DEFAULT 0,
    #|  tax_rate REAL NOT NULL DEFAULT 0,
    #|  line_subtotal REAL NOT NULL DEFAULT 0,
    #|  line_tax REAL NOT NULL DEFAULT 0,
    #|  line_total REAL NOT NULL DEFAULT 0,
    #|  line_cost REAL NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_quote_items_quote ON quote_items(quote_id, sort_order);
    #|CREATE TABLE IF NOT EXISTS quote_events (
    #|  id TEXT PRIMARY KEY,
    #|  quote_id TEXT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
    #|  event_type TEXT NOT NULL,
    #|  actor_name TEXT NOT NULL,
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  summary TEXT NOT NULL,
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_quote_events_quote ON quote_events(quote_id, created_at);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    ,
  )
}

///|
fn Store::get_setting(self : Store, key : String) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM sys_settings WHERE key = ?1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(key)])
  if step_stmt(stmt) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO sys_settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [@sqlite3.Text(key), @sqlite3.Text(value), @sqlite3.Integer(@plugin_kit.now_ms())],
  )
  let _ = step_stmt(stmt)
}

///|
fn Store::ensure_default_settings(
  self : Store,
  default_company_name : String,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_setting("company_settings") is None {
    let default_cfg : CompanySettings = {
      company_name: default_company_name,
      bank_info: "户名：\{default_company_name}\n开户行：招商银行上海张江支行\n账号：1219 0886 5210 901\n纳税人识别号：91310115MA1K4892XQ",
      default_terms: "1. 本报价单自签发之日起在有效期内有效，逾期需重新核价。\n2. 付款方式：合同签订后 5 个工作日内支付 50% 预付款，验收合格后支付 50% 尾款。\n3. 以上含税价格均开具对应税率增值税专用发票，如需变更开票主体请提前书面通知。",
      default_currency: "CNY",
      default_tax_rate: 6.0,
    }
    self.set_setting("company_settings", default_cfg.to_json().stringify())
  }
}

///|
pub fn Store::get_company_settings(
  self : Store,
  fallback_company~ : String = "星辰云科信息技术有限公司",
) -> CompanySettings raise @plugin_kit.ApiFail {
  match self.get_setting("company_settings") {
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => Json::null() }
      match parsed {
        Object(m) => {
          company_name: json_str(m, "companyName", fallback_company),
          bank_info: json_str(m, "bankInfo", ""),
          default_terms: json_str(m, "defaultTerms", ""),
          default_currency: normalize_currency(
            json_str(m, "defaultCurrency", "CNY"),
          ),
          default_tax_rate: clamp_double(
            json_double(m, "defaultTaxRate", 6.0),
            0.0,
            100.0,
          ),
        }
        _ => {
          company_name: fallback_company,
          bank_info: "",
          default_terms: "",
          default_currency: "CNY",
          default_tax_rate: 6.0,
        }
      }
    }
    None => {
      company_name: fallback_company,
      bank_info: "",
      default_terms: "",
      default_currency: "CNY",
      default_tax_rate: 6.0,
    }
  }
}

///|
pub fn Store::save_company_settings(
  self : Store,
  cfg : CompanySettings,
) -> CompanySettings raise @plugin_kit.ApiFail {
  let clean : CompanySettings = {
    company_name: cfg.company_name.trim().to_owned(),
    bank_info: cfg.bank_info.trim().to_owned(),
    default_terms: cfg.default_terms.trim().to_owned(),
    default_currency: normalize_currency(cfg.default_currency),
    default_tax_rate: clamp_double(cfg.default_tax_rate, 0.0, 100.0),
  }
  self.set_setting("company_settings", clean.to_json().stringify())
  clean
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let ids = self.get_known_admin_ids()
  if !ids.contains(userid) {
    ids.push(userid)
    self.set_setting("known_admins", int_array_to_json_str(ids))
  }
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  match self.get_setting("known_admins") {
    Some(raw) => parse_int_array_json(raw)
    None => []
  }
}

///|
pub fn Store::get_badge_relevant_user_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let out : Array[Int32] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT owner_userid FROM quotes WHERE owner_userid > 0",
  )
  defer finalize_stmt(stmt)
  while step_stmt(stmt) {
    let uid = col_int(stmt, 0)
    if uid > 0 && !out.contains(uid) {
      out.push(uid)
    }
  }
  out
}

///|
pub fn Store::count_user_badge(
  self : Store,
  userid : Int32,
  is_admin : Bool,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = if is_admin {
    prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM quotes WHERE is_latest = 1 AND status IN ('sent', 'revision_requested')",
    )
  } else {
    let s = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM quotes WHERE is_latest = 1 AND status IN ('sent', 'revision_requested') AND (owner_userid = ?1 OR created_by = ?1)",
    )
    bind_all(s, [@sqlite3.Integer(userid.to_int64())])
    s
  }
  defer finalize_stmt(stmt)
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
/// Idempotent first-launch seed: 6 standard catalog items + 4 full-status demo documents
/// (1 pending quote with share link, 1 customer-confirmed SHA-256 locked quote,
///  1 multi-version revised quote v1->v2, 1 monthly statement/invoice).
fn Store::seed_if_empty(
  self : Store,
  default_company_name : String,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_setting("seeded") is Some("1") {
    return
  }
  let count_stmt = prepare_stmt(
    self.conn,
    "SELECT (SELECT COUNT(*) FROM catalog_items) + (SELECT COUNT(*) FROM quotes)",
  )
  let total = {
    defer finalize_stmt(count_stmt)
    if step_stmt(count_stmt) {
      col_int(count_stmt, 0)
    } else {
      0
    }
  }
  if total > 0 {
    self.set_setting("seeded", "1")
    return
  }

  let now = @plugin_kit.now_ms()
  let today = today_iso_date()
  let valid_30 = offset_iso_date(30)
  let valid_15 = offset_iso_date(15)
  let past_3 = offset_iso_date(-3)
  let past_7 = offset_iso_date(-7)
  let settings = self.get_company_settings(fallback_company=default_company_name)

  // 1. Seed 6 standard catalog items
  let seed_catalog : Array[(String, String, String, String, String, String, Double, Double, Double)] = [
    (
      "cat-seed-1",
      "SKU-ENT-001",
      "企业协同平台私有化部署许可（年度）",
      "支持 200 坐席高可用集群部署、全量协作与插件生态授权",
      "software",
      "套/年",
      48000.0,
      9600.0,
      6.0,
    ),
    (
      "cat-seed-2",
      "SKU-IMP-002",
      "私有云架构实施与数据迁移服务",
      "含架构调研、Docker/K8s 部署、历史数据迁移与管理员培训",
      "service",
      "人天",
      3600.0,
      1400.0,
      6.0,
    ),
    (
      "cat-seed-3",
      "SKU-SSO-003",
      "企业 SSO 单点登录与组织同步集成",
      "对接 LDAP / OIDC / SAML2 及企业微信/飞书通讯录自动同步",
      "software",
      "模块",
      12000.0,
      3600.0,
      6.0,
    ),
    (
      "cat-seed-4",
      "SKU-AI-004",
      "企业知识库与 AI 协作助手增强包",
      "内置 RAG 私有知识检索、自动周报与工单分派（100 坐席）",
      "software",
      "套/年",
      24000.0,
      6000.0,
      6.0,
    ),
    (
      "cat-seed-5",
      "SKU-SLA-005",
      "7×24 专属运维与年度 SLA 保障服务",
      "15 分钟响应、专属技术顾问、季度巡检与热补丁升级",
      "support",
      "年",
      15000.0,
      4500.0,
      6.0,
    ),
    (
      "cat-seed-6",
      "SKU-HW-006",
      "国产化信创协作一体机节点（含预装）",
      "鲲鹏/海光双路服务器节点，预装信创 OS 与容器集群底座",
      "hardware",
      "台",
      32000.0,
      21500.0,
      13.0,
    ),
  ]

  for row in seed_catalog {
    let (id, code, name, spec, cat, unit, up, cp, tax) = row
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO catalog_items (id, code, name, spec, category, unit, unit_price, cost_price, tax_rate, currency, active, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'CNY',1,0,?10,?10)",
    )
    defer finalize_stmt(stmt)
    bind_all(
      stmt,
      [
        @sqlite3.Text(id),
        @sqlite3.Text(code),
        @sqlite3.Text(name),
        @sqlite3.Text(spec),
        @sqlite3.Text(cat),
        @sqlite3.Text(unit),
        @sqlite3.Real(up),
        @sqlite3.Real(cp),
        @sqlite3.Real(tax),
        @sqlite3.Integer(now),
      ],
    )
    let _ = step_stmt(stmt)
  }

  // Helper to insert seeded quotes cleanly
  // Seed Quote 1: 待确认报价单 (sent, with share link & 3 customer views)
  let q1_items : Array[QuoteItemInput] = [
    {
      catalog_item_id: "cat-seed-1",
      code: "SKU-ENT-001",
      name: "企业协同平台私有化部署许可（年度）",
      spec: "支持 200 坐席高可用集群部署、全量协作与插件生态授权",
      unit: "套/年",
      quantity: 1.0,
      unit_price: 48000.0,
      cost_price: 9600.0,
      discount_percent: 5.0,
      tax_rate: 6.0,
    },
    {
      catalog_item_id: "cat-seed-2",
      code: "SKU-IMP-002",
      name: "私有云架构实施与数据迁移服务",
      spec: "含架构调研、Docker/K8s 部署、历史数据迁移与管理员培训",
      unit: "人天",
      quantity: 5.0,
      unit_price: 3600.0,
      cost_price: 1400.0,
      discount_percent: 0.0,
      tax_rate: 6.0,
    },
    {
      catalog_item_id: "cat-seed-3",
      code: "SKU-SSO-003",
      name: "企业 SSO 单点登录与组织同步集成",
      spec: "对接 LDAP / OIDC / SAML2 及企业通讯录自动同步",
      unit: "模块",
      quantity: 1.0,
      unit_price: 12000.0,
      cost_price: 3600.0,
      discount_percent: 0.0,
      tax_rate: 6.0,
    },
  ]
  let q1_calc = calculate_quote_totals(q1_items, "none", 0.0)
  self.insert_seed_quote(
    id="qt-seed-1",
    group_id="grp-seed-1",
    quote_no="QT-2026-001",
    version=1,
    is_latest=true,
    doc_type="quote",
    title="华鼎智造研发协同平台私有化部署报价方案",
    status="sent",
    customer_name="华鼎智造科技有限公司",
    customer_contact="陈志强（信息部总监）",
    customer_email="chen.zq@huading-mfg.example",
    customer_phone="138-0192-4410",
    customer_address="上海市浦东新区张江高科技园区科苑路 88 号",
    currency="CNY",
    discount_type="none",
    discount_value=0.0,
    calc=q1_calc,
    issue_date=today,
    valid_until=valid_30,
    billing_period="",
    company_name=settings.company_name,
    bank_info=settings.bank_info,
    terms=settings.default_terms,
    notes="含首年免费版本小迭代与 2 次现场培训。",
    internal_notes="客户已通过 POC 验收，预计本周五前在线确认报价。",
    share_token="qt-demo-pending-9a4e7c2b1f",
    view_count=3,
    last_viewed_at=now - 3_600_000L,
    confirmed_by_name="",
    confirmed_by_contact="",
    confirmed_remark="",
    signature_data="",
    signature_mode="",
    confirmed_at=0L,
    content_sha256="",
    revision_comment="",
    revision_requested_by="",
    revision_requested_at=0L,
    created_at=now - 86_400_000L * 2L,
    updated_at=now - 3_600_000L,
  )
  self.insert_event(
    "qt-seed-1",
    "sent",
    "商务团队",
    0,
    "已发送报价单并生成免登录确认链接（客户已查看 3 次）",
    now - 86_400_000L,
  )

  // Seed Quote 2: 客户已签字确认报价单 (confirmed + SHA-256 locked!)
  let q2_items : Array[QuoteItemInput] = [
    {
      catalog_item_id: "cat-seed-1",
      code: "SKU-ENT-001",
      name: "企业协同平台私有化部署许可（年度）",
      spec: "200 坐席高可用集群部署许可",
      unit: "套/年",
      quantity: 1.0,
      unit_price: 48000.0,
      cost_price: 9600.0,
      discount_percent: 0.0,
      tax_rate: 6.0,
    },
    {
      catalog_item_id: "cat-seed-4",
      code: "SKU-AI-004",
      name: "企业知识库与 AI 协作助手增强包",
      spec: "内置 RAG 私有知识检索（100 坐席）",
      unit: "套/年",
      quantity: 1.0,
      unit_price: 24000.0,
      cost_price: 6000.0,
      discount_percent: 10.0,
      tax_rate: 6.0,
    },
    {
      catalog_item_id: "cat-seed-5",
      code: "SKU-SLA-005",
      name: "7×24 专属运维与年度 SLA 保障服务",
      spec: "15 分钟响应与季度巡检",
      unit: "年",
      quantity: 1.0,
      unit_price: 15000.0,
      cost_price: 4500.0,
      discount_percent: 0.0,
      tax_rate: 6.0,
    },
  ]
  let q2_calc = calculate_quote_totals(q2_items, "none", 0.0)
  let q2_confirmed_at = now - 86_400_000L * 2L
  self.insert_seed_quote(
    id="qt-seed-2",
    group_id="grp-seed-2",
    quote_no="QT-2026-002",
    version=1,
    is_latest=true,
    doc_type="quote",
    title="远景医疗数字办公与 AI 知识库年度采购报价单",
    status="confirmed",
    customer_name="远景医疗数据股份有限公司",
    customer_contact="林思涵（采购负责人）",
    customer_email="lin.sh@visionmed.example",
    customer_phone="139-2281-7730",
    customer_address="杭州市滨江区江南大道 3888 号",
    currency="CNY",
    discount_type="none",
    discount_value=0.0,
    calc=q2_calc,
    issue_date=past_7,
    valid_until=valid_15,
    billing_period="",
    company_name=settings.company_name,
    bank_info=settings.bank_info,
    terms=settings.default_terms,
    notes="客户已确认报价，进入正式合同用印与首付款流程。",
    internal_notes="高毛利标杆客户，可作为医疗行业案例。",
    share_token="qt-demo-confirmed-7d3b8e5a2c",
    view_count=5,
    last_viewed_at=q2_confirmed_at,
    confirmed_by_name="林思涵",
    confirmed_by_contact="lin.sh@visionmed.example",
    confirmed_remark="已核对产品明细与含税总额，同意按此报价安排合同签署。",
    signature_data="",
    signature_mode="stamp",
    confirmed_at=q2_confirmed_at,
    content_sha256="",
    revision_comment="",
    revision_requested_by="",
    revision_requested_at=0L,
    created_at=now - 86_400_000L * 7L,
    updated_at=q2_confirmed_at,
  )
  // Compute real SHA-256 digest for qt-seed-2 and store it
  if self.get_quote("qt-seed-2") is Some(q2_rec) {
    let digest = compute_quote_sha256(
      q2_rec,
      "林思涵",
      "lin.sh@visionmed.example",
      q2_confirmed_at,
    )
    let up_stmt = prepare_stmt(
      self.conn,
      "UPDATE quotes SET content_sha256 = ?1 WHERE id = 'qt-seed-2'",
    )
    defer finalize_stmt(up_stmt)
    bind_all(up_stmt, [@sqlite3.Text(digest)])
    let _ = step_stmt(up_stmt)
  }
  self.insert_event(
    "qt-seed-2",
    "confirmed",
    "林思涵（客户）",
    0,
    "客户已在线确认接受报价单并生成 SHA-256 防篡改锁存",
    q2_confirmed_at,
  )

  // Seed Quote 3: 多版本修订报价单 (v1 revision_requested -> v2 sent with 8% order discount)
  let q3_v1_items : Array[QuoteItemInput] = [
    {
      catalog_item_id: "cat-seed-6",
      code: "SKU-HW-006",
      name: "国产化信创协作一体机节点（含预装）",
      spec: "鲲鹏/海光双路服务器节点",
      unit: "台",
      quantity: 2.0,
      unit_price: 32000.0,
      cost_price: 21500.0,
      discount_percent: 0.0,
      tax_rate: 13.0,
    },
    {
      catalog_item_id: "cat-seed-1",
      code: "SKU-ENT-001",
      name: "企业协同平台私有化部署许可（年度）",
      spec: "支持 200 坐席高可用集群部署",
      unit: "套/年",
      quantity: 1.0,
      unit_price: 48000.0,
      cost_price: 9600.0,
      discount_percent: 0.0,
      tax_rate: 6.0,
    },
  ]
  let q3_v1_calc = calculate_quote_totals(q3_v1_items, "none", 0.0)
  self.insert_seed_quote(
    id="qt-seed-3-v1",
    group_id="grp-seed-3",
    quote_no="QT-2026-003",
    version=1,
    is_latest=false,
    doc_type="quote",
    title="锦程供应链信创一体机集群及协同平台报价（初版）",
    status="revision_requested",
    customer_name="锦程跨境供应链集团",
    customer_contact="周明远（副总裁）",
    customer_email="zhou.my@jincheng-scm.example",
    customer_phone="136-8812-0921",
    customer_address="深圳市南山区粤海街道科技南十二路 18 号",
    currency="CNY",
    discount_type="none",
    discount_value=0.0,
    calc=q3_v1_calc,
    issue_date=past_7,
    valid_until=valid_15,
    billing_period="",
    company_name=settings.company_name,
    bank_info=settings.bank_info,
    terms=settings.default_terms,
    notes="硬件按 13% 增值税专用发票，软件按 6% 增值税专用发票分别开具。",
    internal_notes="客户反馈整单预算控制在 11.5 万以内，要求重新出 v2 折扣方案。",
    share_token="qt-demo-rev1-4c9a1e8f3b",
    view_count=4,
    last_viewed_at=now - 86_400_000L * 4L,
    confirmed_by_name="",
    confirmed_by_contact="",
    confirmed_remark="",
    signature_data="",
    signature_mode="",
    confirmed_at=0L,
    content_sha256="",
    revision_comment="整单含税预算希望控制在 11.5 万元以内，请补充年度运维并给予打包优惠。",
    revision_requested_by="周明远",
    revision_requested_at=now - 86_400_000L * 4L,
    created_at=now - 86_400_000L * 6L,
    updated_at=now - 86_400_000L * 4L,
  )

  let q3_v2_items : Array[QuoteItemInput] = [
    {
      catalog_item_id: "cat-seed-6",
      code: "SKU-HW-006",
      name: "国产化信创协作一体机节点（含预装）",
      spec: "鲲鹏/海光双路服务器节点（双机热备）",
      unit: "台",
      quantity: 2.0,
      unit_price: 32000.0,
      cost_price: 21500.0,
      discount_percent: 3.0,
      tax_rate: 13.0,
    },
    {
      catalog_item_id: "cat-seed-1",
      code: "SKU-ENT-001",
      name: "企业协同平台私有化部署许可（年度）",
      spec: "支持 200 坐席高可用集群部署（赠首年基础 SLA）",
      unit: "套/年",
      quantity: 1.0,
      unit_price: 48000.0,
      cost_price: 9600.0,
      discount_percent: 10.0,
      tax_rate: 6.0,
    },
  ]
  let q3_v2_calc = calculate_quote_totals(q3_v2_items, "percent", 5.0)
  self.insert_seed_quote(
    id="qt-seed-3-v2",
    group_id="grp-seed-3",
    quote_no="QT-2026-003",
    version=2,
    is_latest=true,
    doc_type="quote",
    title="锦程供应链信创一体机集群及协同平台报价（优惠修订版）",
    status="sent",
    customer_name="锦程跨境供应链集团",
    customer_contact="周明远（副总裁）",
    customer_email="zhou.my@jincheng-scm.example",
    customer_phone="136-8812-0921",
    customer_address="深圳市南山区粤海街道科技南十二路 18 号",
    currency="CNY",
    discount_type="percent",
    discount_value=5.0,
    calc=q3_v2_calc,
    issue_date=past_3,
    valid_until=valid_30,
    billing_period="",
    company_name=settings.company_name,
    bank_info=settings.bank_info,
    terms=settings.default_terms,
    notes="基于 v1 反馈，已给予打包整单 95 折并赠送首年基础运维响应。",
    internal_notes="折后整体毛利率仍保持 47%+，底价红线为 10.8 万。",
    share_token="qt-demo-rev2-8b2f6a0d9e",
    view_count=2,
    last_viewed_at=now - 7_200_000L,
    confirmed_by_name="",
    confirmed_by_contact="",
    confirmed_remark="",
    signature_data="",
    signature_mode="",
    confirmed_at=0L,
    content_sha256="",
    revision_comment="",
    revision_requested_by="",
    revision_requested_at=0L,
    created_at=now - 86_400_000L * 3L,
    updated_at=now - 7_200_000L,
  )
  self.insert_event(
    "qt-seed-3-v2",
    "revised",
    "商务团队",
    0,
    "基于 v1 客户还价意见生成 v2 修订版（新增整单 5% 折扣）",
    now - 86_400_000L * 3L,
  )

  // Seed Quote 4: 月度对账单 Invoice (statement)
  let q4_items : Array[QuoteItemInput] = [
    {
      catalog_item_id: "cat-seed-2",
      code: "SKU-IMP-002",
      name: "月度驻场实施与二开定制工时结算",
      spec: "本月验收通过：ERP 订单同步接口与移动端审批流定制",
      unit: "人天",
      quantity: 8.0,
      unit_price: 3600.0,
      cost_price: 1400.0,
      discount_percent: 0.0,
      tax_rate: 6.0,
    },
    {
      catalog_item_id: "cat-seed-5",
      code: "SKU-SLA-005",
      name: "云端专属集群月度运维托管费",
      spec: "含 7×24 监控告警、每日异地容灾备份与安全基线巡检",
      unit: "月",
      quantity: 1.0,
      unit_price: 3500.0,
      cost_price: 900.0,
      discount_percent: 0.0,
      tax_rate: 6.0,
    },
  ]
  let q4_calc = calculate_quote_totals(q4_items, "none", 0.0)
  let month_prefix = if today.length() >= 7 { today[:7].to_owned() } else { "2026-12" }
  self.insert_seed_quote(
    id="qt-seed-4",
    group_id="grp-seed-4",
    quote_no="INV-2026-001",
    version=1,
    is_latest=true,
    doc_type="statement",
    title="蓝海新零售 \{month_prefix} 月度技术服务对账单（Invoice）",
    status="sent",
    customer_name="蓝海新零售有限公司",
    customer_contact="赵敏（财务结算经理）",
    customer_email="zhao.min@blueocean-retail.example",
    customer_phone="137-6120-5598",
    customer_address="北京市朝阳区建国门外大街 1 号国贸大厦 A 座",
    currency="CNY",
    discount_type="none",
    discount_value=0.0,
    calc=q4_calc,
    issue_date=today,
    valid_until=valid_15,
    billing_period="\{month_prefix}-01 ~ \{month_prefix}-30",
    company_name=settings.company_name,
    bank_info=settings.bank_info,
    terms="请贵司财务于收到本对账单后 5 个工作日内在线签字确认，确认后我司将在 2 个工作日内开具 6% 增值税专用发票。",
    notes="请核对本月驻场人天与托管费用明细。",
    internal_notes="客户月结账期 15 天，确认后即可触发开票任务。",
    share_token="qt-demo-inv-5e1c3f8a6d",
    view_count=1,
    last_viewed_at=now - 1_800_000L,
    confirmed_by_name="",
    confirmed_by_contact="",
    confirmed_remark="",
    signature_data="",
    signature_mode="",
    confirmed_at=0L,
    content_sha256="",
    revision_comment="",
    revision_requested_by="",
    revision_requested_at=0L,
    created_at=now - 86_400_000L,
    updated_at=now - 1_800_000L,
  )
  self.insert_event(
    "qt-seed-4",
    "sent",
    "商务团队",
    0,
    "已发送月度对账单至客户财务核对确认",
    now - 86_400_000L,
  )

  self.set_setting("seeded", "1")
}

///|
fn Store::insert_seed_quote(
  self : Store,
  id~ : String,
  group_id~ : String,
  quote_no~ : String,
  version~ : Int32,
  is_latest~ : Bool,
  doc_type~ : String,
  title~ : String,
  status~ : String,
  customer_name~ : String,
  customer_contact~ : String,
  customer_email~ : String,
  customer_phone~ : String,
  customer_address~ : String,
  currency~ : String,
  discount_type~ : String,
  discount_value~ : Double,
  calc~ : QuoteCalculation,
  issue_date~ : String,
  valid_until~ : String,
  billing_period~ : String,
  company_name~ : String,
  bank_info~ : String,
  terms~ : String,
  notes~ : String,
  internal_notes~ : String,
  share_token~ : String,
  view_count~ : Int32,
  last_viewed_at~ : Int64,
  confirmed_by_name~ : String,
  confirmed_by_contact~ : String,
  confirmed_remark~ : String,
  signature_data~ : String,
  signature_mode~ : String,
  confirmed_at~ : Int64,
  content_sha256~ : String,
  revision_comment~ : String,
  revision_requested_by~ : String,
  revision_requested_at~ : Int64,
  created_at~ : Int64,
  updated_at~ : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    #|INSERT INTO quotes (
    #|  id, group_id, quote_no, version, is_latest, doc_type, title, status,
    #|  customer_name, customer_contact, customer_email, customer_phone, customer_address,
    #|  currency, discount_type, discount_value,
    #|  subtotal_excl_tax, discount_total, tax_total, grand_total,
    #|  cost_total, gross_profit, gross_margin,
    #|  issue_date, valid_until, billing_period,
    #|  company_name, bank_info, terms, notes, internal_notes,
    #|  owner_userid, owner_name, owner_avatar, cc_userids_json, project_id,
    #|  share_token, share_passcode, share_expires_at, view_count, last_viewed_at,
    #|  confirmed_by_name, confirmed_by_contact, confirmed_remark,
    #|  signature_data, signature_mode, confirmed_at, content_sha256,
    #|  revision_comment, revision_requested_by, revision_requested_at,
    #|  created_by, created_at, updated_at
    #|) VALUES (
    #|  ?1,?2,?3,?4,?5,?6,?7,?8,
    #|  ?9,?10,?11,?12,?13,
    #|  ?14,?15,?16,
    #|  ?17,?18,?19,?20,
    #|  ?21,?22,?23,
    #|  ?24,?25,?26,
    #|  ?27,?28,?29,?30,?31,
    #|  0,'商务顾问','', '[]', 0,
    #|  ?32,'',0,?33,?34,
    #|  ?35,?36,?37,
    #|  ?38,?39,?40,?41,
    #|  ?42,?43,?44,
    #|  0,?45,?46
    #|)
    ,
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [
      @sqlite3.Text(id),
      @sqlite3.Text(group_id),
      @sqlite3.Text(quote_no),
      @sqlite3.Integer(version.to_int64()),
      @sqlite3.Integer(if is_latest { 1L } else { 0L }),
      @sqlite3.Text(doc_type),
      @sqlite3.Text(title),
      @sqlite3.Text(status),
      @sqlite3.Text(customer_name),
      @sqlite3.Text(customer_contact),
      @sqlite3.Text(customer_email),
      @sqlite3.Text(customer_phone),
      @sqlite3.Text(customer_address),
      @sqlite3.Text(currency),
      @sqlite3.Text(discount_type),
      @sqlite3.Real(discount_value),
      @sqlite3.Real(calc.subtotal_excl_tax),
      @sqlite3.Real(calc.discount_total),
      @sqlite3.Real(calc.tax_total),
      @sqlite3.Real(calc.grand_total),
      @sqlite3.Real(calc.cost_total),
      @sqlite3.Real(calc.gross_profit),
      @sqlite3.Real(calc.gross_margin),
      @sqlite3.Text(issue_date),
      @sqlite3.Text(valid_until),
      @sqlite3.Text(billing_period),
      @sqlite3.Text(company_name),
      @sqlite3.Text(bank_info),
      @sqlite3.Text(terms),
      @sqlite3.Text(notes),
      @sqlite3.Text(internal_notes),
      @sqlite3.Text(share_token),
      @sqlite3.Integer(view_count.to_int64()),
      @sqlite3.Integer(last_viewed_at),
      @sqlite3.Text(confirmed_by_name),
      @sqlite3.Text(confirmed_by_contact),
      @sqlite3.Text(confirmed_remark),
      @sqlite3.Text(signature_data),
      @sqlite3.Text(signature_mode),
      @sqlite3.Integer(confirmed_at),
      @sqlite3.Text(content_sha256),
      @sqlite3.Text(revision_comment),
      @sqlite3.Text(revision_requested_by),
      @sqlite3.Integer(revision_requested_at),
      @sqlite3.Integer(created_at),
      @sqlite3.Integer(updated_at),
    ],
  )
  let _ = step_stmt(stmt)
  self.replace_quote_items(id, calc.lines)
}

///|
pub fn Store::insert_event(
  self : Store,
  quote_id : String,
  event_type : String,
  actor_name : String,
  actor_userid : Int32,
  summary : String,
  created_at : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let ev_id = "ev-\{quote_id}-\{created_at}-\{event_type}"
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO quote_events (id, quote_id, event_type, actor_name, actor_userid, summary, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [
      @sqlite3.Text(ev_id),
      @sqlite3.Text(quote_id),
      @sqlite3.Text(event_type),
      @sqlite3.Text(actor_name),
      @sqlite3.Integer(actor_userid.to_int64()),
      @sqlite3.Text(summary),
      @sqlite3.Integer(created_at),
    ],
  )
  let _ = step_stmt(stmt)
}

///|
fn Store::replace_quote_items(
  self : Store,
  quote_id : String,
  lines : Array[ComputedLine],
) -> Unit raise @plugin_kit.ApiFail {
  let del_stmt = prepare_stmt(
    self.conn,
    "DELETE FROM quote_items WHERE quote_id = ?1",
  )
  defer finalize_stmt(del_stmt)
  bind_all(del_stmt, [@sqlite3.Text(quote_id)])
  let _ = step_stmt(del_stmt)

  for i in 0..<lines.length() {
    let l = lines[i]
    let item_id = "qi-\{quote_id}-\{i + 1}"
    let stmt = prepare_stmt(
      self.conn,
      #|INSERT INTO quote_items (
      #|  id, quote_id, sort_order, catalog_item_id, code, name, spec, unit,
      #|  quantity, unit_price, cost_price, discount_percent, tax_rate,
      #|  line_subtotal, line_tax, line_total, line_cost
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)
      ,
    )
    defer finalize_stmt(stmt)
    bind_all(
      stmt,
      [
        @sqlite3.Text(item_id),
        @sqlite3.Text(quote_id),
        @sqlite3.Integer(i.to_int64()),
        @sqlite3.Text(l.catalog_item_id),
        @sqlite3.Text(l.code),
        @sqlite3.Text(l.name),
        @sqlite3.Text(l.spec),
        @sqlite3.Text(l.unit),
        @sqlite3.Real(l.quantity),
        @sqlite3.Real(l.unit_price),
        @sqlite3.Real(l.cost_price),
        @sqlite3.Real(l.discount_percent),
        @sqlite3.Real(l.tax_rate),
        @sqlite3.Real(l.line_subtotal),
        @sqlite3.Real(l.line_tax),
        @sqlite3.Real(l.line_total),
        @sqlite3.Real(l.line_cost),
      ],
    )
    let _ = step_stmt(stmt)
  }
}

///|
/// Catalog CRUD
pub fn Store::list_catalog(
  self : Store,
  category~ : String = "all",
  keyword~ : String = "",
  active_only~ : Bool = false,
) -> Array[CatalogItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, spec, category, unit, unit_price, cost_price, tax_rate, currency, active, created_by, created_at, updated_at FROM catalog_items ORDER BY active DESC, updated_at DESC, code ASC",
  )
  defer finalize_stmt(stmt)
  let kw = keyword.trim().to_owned().to_lower()
  let cat = category.trim().to_owned().to_lower()
  let out : Array[CatalogItem] = []
  while step_stmt(stmt) {
    let item : CatalogItem = {
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      spec: col_str(stmt, 3),
      category: col_str(stmt, 4),
      unit: col_str(stmt, 5),
      unit_price: col_double(stmt, 6),
      cost_price: col_double(stmt, 7),
      tax_rate: col_double(stmt, 8),
      currency: col_str(stmt, 9),
      active: col_int(stmt, 10) != 0,
      created_by: col_int(stmt, 11),
      created_at: col_int64(stmt, 12),
      updated_at: col_int64(stmt, 13),
    }
    if active_only && !item.active {
      continue
    }
    if cat != "" && cat != "all" && item.category.to_lower() != cat {
      continue
    }
    if kw != "" {
      let hay = (item.code + " " + item.name + " " + item.spec).to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push(item)
  }
  out
}

///|
pub fn Store::get_catalog_item(
  self : Store,
  id : String,
) -> CatalogItem? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, spec, category, unit, unit_price, cost_price, tax_rate, currency, active, created_by, created_at, updated_at FROM catalog_items WHERE id = ?1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      spec: col_str(stmt, 3),
      category: col_str(stmt, 4),
      unit: col_str(stmt, 5),
      unit_price: col_double(stmt, 6),
      cost_price: col_double(stmt, 7),
      tax_rate: col_double(stmt, 8),
      currency: col_str(stmt, 9),
      active: col_int(stmt, 10) != 0,
      created_by: col_int(stmt, 11),
      created_at: col_int64(stmt, 12),
      updated_at: col_int64(stmt, 13),
    })
  } else {
    None
  }
}

///|
pub fn Store::create_catalog_item(
  self : Store,
  id : String,
  input : CatalogItemInput,
  userid : Int32,
) -> CatalogItem raise @plugin_kit.ApiFail {
  let code = input.code.trim().to_owned()
  let name = input.name.trim().to_owned()
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("INVALID_CATALOG", "产品编码和名称不能为空")
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO catalog_items (id, code, name, spec, category, unit, unit_price, cost_price, tax_rate, currency, active, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?13)",
  )
  defer finalize_stmt(stmt)
  let unit = if input.unit.trim().to_owned() == "" {
    "项"
  } else {
    input.unit.trim().to_owned()
  }
  let cat = if input.category.trim().to_owned() == "" {
    "software"
  } else {
    input.category.trim().to_owned()
  }
  bind_all(
    stmt,
    [
      @sqlite3.Text(id),
      @sqlite3.Text(code),
      @sqlite3.Text(name),
      @sqlite3.Text(input.spec.trim().to_owned()),
      @sqlite3.Text(cat),
      @sqlite3.Text(unit),
      @sqlite3.Real(round2(if input.unit_price >= 0.0 { input.unit_price } else { 0.0 })),
      @sqlite3.Real(round2(if input.cost_price >= 0.0 { input.cost_price } else { 0.0 })),
      @sqlite3.Real(clamp_double(input.tax_rate, 0.0, 100.0)),
      @sqlite3.Text(normalize_currency(input.currency)),
      @sqlite3.Integer(if input.active { 1L } else { 0L }),
      @sqlite3.Integer(userid.to_int64()),
      @sqlite3.Integer(now),
    ],
  )
  let _ = stmt.step() catch {
    e => {
      let msg = @debug.to_string(e)
      if msg.contains("UNIQUE") {
        raise @plugin_kit.Conflict("CATALOG_CODE_EXISTS", "产品编码 '\{code}' 已存在")
      }
      raise @plugin_kit.Internal("创建产品条目失败: \{msg}")
    }
  }
  match self.get_catalog_item(id) {
    Some(it) => it
    None => raise @plugin_kit.Internal("无法读取新创建的产品条目")
  }
}

///|
pub fn Store::update_catalog_item(
  self : Store,
  id : String,
  input : CatalogItemInput,
) -> CatalogItem raise @plugin_kit.ApiFail {
  let code = input.code.trim().to_owned()
  let name = input.name.trim().to_owned()
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("INVALID_CATALOG", "产品编码和名称不能为空")
  }
  if self.get_catalog_item(id) is None {
    raise @plugin_kit.NotFound("产品条目不存在")
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE catalog_items SET code=?1, name=?2, spec=?3, category=?4, unit=?5, unit_price=?6, cost_price=?7, tax_rate=?8, currency=?9, active=?10, updated_at=?11 WHERE id=?12",
  )
  defer finalize_stmt(stmt)
  let unit = if input.unit.trim().to_owned() == "" {
    "项"
  } else {
    input.unit.trim().to_owned()
  }
  let cat = if input.category.trim().to_owned() == "" {
    "software"
  } else {
    input.category.trim().to_owned()
  }
  bind_all(
    stmt,
    [
      @sqlite3.Text(code),
      @sqlite3.Text(name),
      @sqlite3.Text(input.spec.trim().to_owned()),
      @sqlite3.Text(cat),
      @sqlite3.Text(unit),
      @sqlite3.Real(round2(if input.unit_price >= 0.0 { input.unit_price } else { 0.0 })),
      @sqlite3.Real(round2(if input.cost_price >= 0.0 { input.cost_price } else { 0.0 })),
      @sqlite3.Real(clamp_double(input.tax_rate, 0.0, 100.0)),
      @sqlite3.Text(normalize_currency(input.currency)),
      @sqlite3.Integer(if input.active { 1L } else { 0L }),
      @sqlite3.Integer(now),
      @sqlite3.Text(id),
    ],
  )
  let _ = stmt.step() catch {
    e => {
      let msg = @debug.to_string(e)
      if msg.contains("UNIQUE") {
        raise @plugin_kit.Conflict("CATALOG_CODE_EXISTS", "产品编码 '\{code}' 已被其他条目占用")
      }
      raise @plugin_kit.Internal("更新产品条目失败: \{msg}")
    }
  }
  match self.get_catalog_item(id) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("产品条目不存在")
  }
}

///|
pub fn Store::upsert_catalog_by_code(
  self : Store,
  id : String,
  input : CatalogItemInput,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let code = input.code.trim().to_owned()
  let name = input.name.trim().to_owned()
  if code == "" || name == "" {
    return
  }
  let now = @plugin_kit.now_ms()
  let unit = if input.unit.trim().to_owned() == "" {
    "项"
  } else {
    input.unit.trim().to_owned()
  }
  let cat = if input.category.trim().to_owned() == "" {
    "software"
  } else {
    input.category.trim().to_owned()
  }
  let stmt = prepare_stmt(
    self.conn,
    #|INSERT INTO catalog_items (id, code, name, spec, category, unit, unit_price, cost_price, tax_rate, currency, active, created_by, created_at, updated_at)
    #|VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?13)
    #|ON CONFLICT(code) DO UPDATE SET
    #|  name=excluded.name, spec=excluded.spec, category=excluded.category,
    #|  unit=excluded.unit, unit_price=excluded.unit_price, cost_price=excluded.cost_price,
    #|  tax_rate=excluded.tax_rate, currency=excluded.currency, active=excluded.active,
    #|  updated_at=excluded.updated_at
    ,
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [
      @sqlite3.Text(id),
      @sqlite3.Text(code),
      @sqlite3.Text(name),
      @sqlite3.Text(input.spec.trim().to_owned()),
      @sqlite3.Text(cat),
      @sqlite3.Text(unit),
      @sqlite3.Real(round2(if input.unit_price >= 0.0 { input.unit_price } else { 0.0 })),
      @sqlite3.Real(round2(if input.cost_price >= 0.0 { input.cost_price } else { 0.0 })),
      @sqlite3.Real(clamp_double(input.tax_rate, 0.0, 100.0)),
      @sqlite3.Text(normalize_currency(input.currency)),
      @sqlite3.Integer(if input.active { 1L } else { 0L }),
      @sqlite3.Integer(userid.to_int64()),
      @sqlite3.Integer(now),
    ],
  )
  let _ = step_stmt(stmt)
}

///|
pub fn Store::delete_catalog_item(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  if self.get_catalog_item(id) is None {
    return false
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM catalog_items WHERE id = ?1")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
  true
}

///|
/// Quote reading helpers
fn Store::load_quote_items(
  self : Store,
  quote_id : String,
) -> Array[QuoteItemRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    #|SELECT id, quote_id, sort_order, catalog_item_id, code, name, spec, unit,
    #|       quantity, unit_price, cost_price, discount_percent, tax_rate,
    #|       line_subtotal, line_tax, line_total, line_cost
    #|FROM quote_items WHERE quote_id = ?1 ORDER BY sort_order ASC, id ASC
    ,
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(quote_id)])
  let out : Array[QuoteItemRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      quote_id: col_str(stmt, 1),
      sort_order: col_int(stmt, 2),
      catalog_item_id: col_str(stmt, 3),
      code: col_str(stmt, 4),
      name: col_str(stmt, 5),
      spec: col_str(stmt, 6),
      unit: col_str(stmt, 7),
      quantity: col_double(stmt, 8),
      unit_price: col_double(stmt, 9),
      cost_price: col_double(stmt, 10),
      discount_percent: col_double(stmt, 11),
      tax_rate: col_double(stmt, 12),
      line_subtotal: col_double(stmt, 13),
      line_tax: col_double(stmt, 14),
      line_total: col_double(stmt, 15),
      line_cost: col_double(stmt, 16),
    })
  }
  out
}

///|
fn Store::load_quote_events(
  self : Store,
  quote_id : String,
) -> Array[QuoteEvent] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, quote_id, event_type, actor_name, actor_userid, summary, created_at FROM quote_events WHERE quote_id = ?1 ORDER BY created_at DESC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(quote_id)])
  let out : Array[QuoteEvent] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      quote_id: col_str(stmt, 1),
      event_type: col_str(stmt, 2),
      actor_name: col_str(stmt, 3),
      actor_userid: col_int(stmt, 4),
      summary: col_str(stmt, 5),
      created_at: col_int64(stmt, 6),
    })
  }
  out
}

///|
fn Store::load_group_revisions(
  self : Store,
  group_id : String,
) -> Array[QuoteRevisionSummary] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, quote_no, version, is_latest, status, grand_total, subtotal_excl_tax, gross_margin, currency, created_at, updated_at FROM quotes WHERE group_id = ?1 ORDER BY version DESC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(group_id)])
  let out : Array[QuoteRevisionSummary] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      quote_no: col_str(stmt, 1),
      version: col_int(stmt, 2),
      is_latest: col_int(stmt, 3) != 0,
      status: col_str(stmt, 4),
      grand_total: col_double(stmt, 5),
      subtotal_excl_tax: col_double(stmt, 6),
      gross_margin: col_double(stmt, 7),
      currency: col_str(stmt, 8),
      created_at: col_int64(stmt, 9),
      updated_at: col_int64(stmt, 10),
    })
  }
  out
}

///|
fn read_quote_row(stmt : @sqlite3.Statement) -> QuoteRecord {
  {
    id: col_str(stmt, 0),
    group_id: col_str(stmt, 1),
    quote_no: col_str(stmt, 2),
    version: col_int(stmt, 3),
    is_latest: col_int(stmt, 4) != 0,
    doc_type: col_str(stmt, 5),
    title: col_str(stmt, 6),
    status: col_str(stmt, 7),
    customer_name: col_str(stmt, 8),
    customer_contact: col_str(stmt, 9),
    customer_email: col_str(stmt, 10),
    customer_phone: col_str(stmt, 11),
    customer_address: col_str(stmt, 12),
    currency: col_str(stmt, 13),
    discount_type: col_str(stmt, 14),
    discount_value: col_double(stmt, 15),
    subtotal_excl_tax: col_double(stmt, 16),
    discount_total: col_double(stmt, 17),
    tax_total: col_double(stmt, 18),
    grand_total: col_double(stmt, 19),
    cost_total: col_double(stmt, 20),
    gross_profit: col_double(stmt, 21),
    gross_margin: col_double(stmt, 22),
    issue_date: col_str(stmt, 23),
    valid_until: col_str(stmt, 24),
    billing_period: col_str(stmt, 25),
    company_name: col_str(stmt, 26),
    bank_info: col_str(stmt, 27),
    terms: col_str(stmt, 28),
    notes: col_str(stmt, 29),
    internal_notes: col_str(stmt, 30),
    owner_userid: col_int(stmt, 31),
    owner_name: col_str(stmt, 32),
    owner_avatar: col_str(stmt, 33),
    cc_userids: parse_int_array_json(col_str(stmt, 34)),
    project_id: col_int(stmt, 35),
    share_token: col_str(stmt, 36),
    share_passcode: col_str(stmt, 37),
    share_expires_at: col_int64(stmt, 38),
    view_count: col_int(stmt, 39),
    last_viewed_at: col_int64(stmt, 40),
    confirmed_by_name: col_str(stmt, 41),
    confirmed_by_contact: col_str(stmt, 42),
    confirmed_remark: col_str(stmt, 43),
    signature_data: col_str(stmt, 44),
    signature_mode: col_str(stmt, 45),
    confirmed_at: col_int64(stmt, 46),
    content_sha256: col_str(stmt, 47),
    revision_comment: col_str(stmt, 48),
    revision_requested_by: col_str(stmt, 49),
    revision_requested_at: col_int64(stmt, 50),
    created_by: col_int(stmt, 51),
    created_at: col_int64(stmt, 52),
    updated_at: col_int64(stmt, 53),
    items: [],
    events: [],
    revisions: [],
  }
}

///|
const QUOTE_SELECT_COLS : String = "id, group_id, quote_no, version, is_latest, doc_type, title, status, customer_name, customer_contact, customer_email, customer_phone, customer_address, currency, discount_type, discount_value, subtotal_excl_tax, discount_total, tax_total, grand_total, cost_total, gross_profit, gross_margin, issue_date, valid_until, billing_period, company_name, bank_info, terms, notes, internal_notes, owner_userid, owner_name, owner_avatar, cc_userids_json, project_id, share_token, share_passcode, share_expires_at, view_count, last_viewed_at, confirmed_by_name, confirmed_by_contact, confirmed_remark, signature_data, signature_mode, confirmed_at, content_sha256, revision_comment, revision_requested_by, revision_requested_at, created_by, created_at, updated_at"

///|
fn Store::hydrate_quote(
  self : Store,
  base : QuoteRecord,
  include_details~ : Bool = true,
) -> QuoteRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let today = today_iso_date()
  let effective_status = if (
      base.status == "sent" || base.status == "revision_requested"
    ) &&
    is_quote_expired(base, now, today) {
    "expired"
  } else {
    base.status
  }
  let items = self.load_quote_items(base.id)
  let events = if include_details {
    self.load_quote_events(base.id)
  } else {
    []
  }
  let revisions = if include_details {
    self.load_group_revisions(base.group_id)
  } else {
    []
  }
  { ..base, status: effective_status, items, events, revisions }
}

///|
pub fn Store::get_quote(
  self : Store,
  id : String,
) -> QuoteRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{QUOTE_SELECT_COLS} FROM quotes WHERE id = ?1",
  )
  let row : QuoteRecord? = {
    defer finalize_stmt(stmt)
    bind_all(stmt, [@sqlite3.Text(id)])
    if step_stmt(stmt) {
      Some(read_quote_row(stmt))
    } else {
      None
    }
  }
  match row {
    Some(r) => Some(self.hydrate_quote(r, include_details=true))
    None => None
  }
}

///|
pub fn Store::get_quote_by_share_token(
  self : Store,
  token : String,
) -> QuoteRecord? raise @plugin_kit.ApiFail {
  let t = token.trim().to_owned()
  if t == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{QUOTE_SELECT_COLS} FROM quotes WHERE share_token = ?1",
  )
  let row : QuoteRecord? = {
    defer finalize_stmt(stmt)
    bind_all(stmt, [@sqlite3.Text(t)])
    if step_stmt(stmt) {
      Some(read_quote_row(stmt))
    } else {
      None
    }
  }
  match row {
    Some(r) => Some(self.hydrate_quote(r, include_details=false))
    None => None
  }
}

///|
pub fn Store::can_user_access_quote(
  user : AuthUser,
  q : QuoteRecord,
) -> Bool {
  if user.is_admin {
    return true
  }
  if q.owner_userid == 0 && q.created_by == 0 {
    return true
  }
  q.owner_userid == user.userid ||
  q.created_by == user.userid ||
  q.cc_userids.contains(user.userid)
}

///|
pub fn Store::list_quotes(
  self : Store,
  user : AuthUser,
  doc_type~ : String = "all",
  status~ : String = "all",
  currency~ : String = "all",
  scope~ : String = "all",
  keyword~ : String = "",
  include_all_versions~ : Bool = false,
) -> (Array[QuoteRecord], DashboardKpi) raise @plugin_kit.ApiFail {
  let sql = if include_all_versions {
    "SELECT \{QUOTE_SELECT_COLS} FROM quotes ORDER BY updated_at DESC"
  } else {
    "SELECT \{QUOTE_SELECT_COLS} FROM quotes WHERE is_latest = 1 ORDER BY updated_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  let raw_rows : Array[QuoteRecord] = []
  {
    defer finalize_stmt(stmt)
    while step_stmt(stmt) {
      raw_rows.push(read_quote_row(stmt))
    }
  }

  let accessible : Array[QuoteRecord] = []
  for r in raw_rows {
    if Store::can_user_access_quote(user, r) {
      accessible.push(self.hydrate_quote(r, include_details=false))
    }
  }

  // Compute KPIs across all accessible latest-version quotes
  let mut pending_cnt : Int32 = 0
  let mut pending_amt = 0.0
  let mut confirmed_cnt : Int32 = 0
  let mut confirmed_amt = 0.0
  let mut sent_or_confirmed_quotes : Int32 = 0
  let mut stmt_cnt : Int32 = 0
  let mut stmt_amt = 0.0
  let mut rev_req_cnt : Int32 = 0
  let mut margin_sub_sum = 0.0
  let mut margin_profit_sum = 0.0

  for q in accessible {
    if !q.is_latest {
      continue
    }
    if q.status == "sent" {
      pending_cnt += 1
      pending_amt = round2(pending_amt + q.grand_total)
      sent_or_confirmed_quotes += 1
    } else if q.status == "confirmed" {
      confirmed_cnt += 1
      confirmed_amt = round2(confirmed_amt + q.grand_total)
      sent_or_confirmed_quotes += 1
    } else if q.status == "revision_requested" {
      rev_req_cnt += 1
      sent_or_confirmed_quotes += 1
    }
    if q.doc_type == "statement" && q.status != "void" {
      stmt_cnt += 1
      stmt_amt = round2(stmt_amt + q.grand_total)
    }
    if q.status != "void" && q.subtotal_excl_tax > 0.0 {
      margin_sub_sum = round2(margin_sub_sum + q.subtotal_excl_tax)
      margin_profit_sum = round2(margin_profit_sum + q.gross_profit)
    }
  }

  let conversion_rate = if sent_or_confirmed_quotes > 0 {
    round2(
      confirmed_cnt.to_double() / sent_or_confirmed_quotes.to_double() * 100.0,
    )
  } else {
    0.0
  }
  let avg_gross_margin = if margin_sub_sum > 0.0 {
    round2(margin_profit_sum / margin_sub_sum * 100.0)
  } else {
    0.0
  }

  let kpi : DashboardKpi = {
    pending_confirm_count: pending_cnt,
    pending_confirm_amount: pending_amt,
    confirmed_count: confirmed_cnt,
    confirmed_amount: confirmed_amt,
    conversion_rate,
    statement_count: stmt_cnt,
    statement_amount: stmt_amt,
    avg_gross_margin,
    revision_requested_count: rev_req_cnt,
    total_quotes: accessible.length(),
  }

  let dt_f = doc_type.trim().to_owned().to_lower()
  let st_f = status.trim().to_owned().to_lower()
  let cur_f = currency.trim().to_owned().to_upper()
  let sc_f = scope.trim().to_owned().to_lower()
  let kw = keyword.trim().to_owned().to_lower()

  let filtered : Array[QuoteRecord] = []
  for q in accessible {
    if dt_f != "" && dt_f != "all" && q.doc_type != dt_f {
      continue
    }
    if st_f != "" && st_f != "all" && q.status != st_f {
      continue
    }
    if cur_f != "" && cur_f != "ALL" && q.currency != cur_f {
      continue
    }
    if sc_f == "mine" &&
      q.owner_userid != user.userid &&
      q.created_by != user.userid {
      continue
    }
    if kw != "" {
      let hay = (
        q.quote_no +
        " " +
        q.title +
        " " +
        q.customer_name +
        " " +
        q.customer_contact +
        " " +
        q.owner_name
      ).to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    filtered.push(q)
  }

  (filtered, kpi)
}

///|
fn Store::next_quote_no(
  self : Store,
  doc_type : String,
) -> String raise @plugin_kit.ApiFail {
  let prefix = if doc_type == "statement" { "INV" } else { "QT" }
  let today = today_iso_date()
  let ym = if today.length() >= 7 {
    today[:4].to_owned() + today[5:7].to_owned()
  } else {
    "202612"
  }
  let pattern = "\{prefix}-\{ym}-%"
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(DISTINCT group_id) FROM quotes WHERE quote_no LIKE ?1",
  )
  let seq = {
    defer finalize_stmt(stmt)
    bind_all(stmt, [@sqlite3.Text(pattern)])
    if step_stmt(stmt) {
      col_int(stmt, 0) + 1
    } else {
      1
    }
  }
  let seq_str = if seq < 10 {
    "00\{seq}"
  } else if seq < 100 {
    "0\{seq}"
  } else {
    "\{seq}"
  }
  "\{prefix}-\{ym}-\{seq_str}"
}

///|
pub fn Store::create_quote(
  self : Store,
  id : String,
  group_id : String,
  share_token : String,
  input : SaveQuoteInput,
  user : AuthUser,
  default_settings : CompanySettings,
) -> QuoteRecord raise @plugin_kit.ApiFail {
  let title = input.title.trim().to_owned()
  let customer_name = input.customer_name.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("INVALID_TITLE", "报价单标题不能为空")
  }
  if customer_name == "" {
    raise @plugin_kit.BadRequest("INVALID_CUSTOMER", "客户名称不能为空")
  }
  if input.items.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_ITEMS", "请至少添加一条报价明细行")
  }

  let doc_type = normalize_doc_type(input.doc_type)
  let currency = normalize_currency(
    if input.currency == "" {
      default_settings.default_currency
    } else {
      input.currency
    },
  )
  let discount_type = normalize_discount_type(input.discount_type)
  let calc = calculate_quote_totals(
    input.items,
    discount_type,
    input.discount_value,
  )
  let quote_no = self.next_quote_no(doc_type)
  let now = @plugin_kit.now_ms()
  let issue_date = if input.issue_date.trim().to_owned() == "" {
    today_iso_date()
  } else {
    input.issue_date.trim().to_owned()
  }
  let valid_until = if input.valid_until.trim().to_owned() == "" {
    offset_iso_date(30)
  } else {
    input.valid_until.trim().to_owned()
  }
  let company_name = if input.company_name.trim().to_owned() == "" {
    default_settings.company_name
  } else {
    input.company_name.trim().to_owned()
  }
  let bank_info = if input.bank_info.trim().to_owned() == "" {
    default_settings.bank_info
  } else {
    input.bank_info.trim().to_owned()
  }
  let terms = if input.terms.trim().to_owned() == "" {
    default_settings.default_terms
  } else {
    input.terms.trim().to_owned()
  }
  let owner_uid = if input.owner_userid > 0 {
    input.owner_userid
  } else {
    user.userid
  }
  let owner_name = if input.owner_name.trim().to_owned() != "" {
    input.owner_name.trim().to_owned()
  } else {
    user.nickname
  }
  let owner_avatar = if input.owner_avatar.trim().to_owned() != "" {
    input.owner_avatar.trim().to_owned()
  } else {
    user.avatar
  }
  let status = if input.send_now { "sent" } else { "draft" }
  let tok = if input.send_now { share_token } else { "" }

  let stmt = prepare_stmt(
    self.conn,
    #|INSERT INTO quotes (
    #|  id, group_id, quote_no, version, is_latest, doc_type, title, status,
    #|  customer_name, customer_contact, customer_email, customer_phone, customer_address,
    #|  currency, discount_type, discount_value,
    #|  subtotal_excl_tax, discount_total, tax_total, grand_total,
    #|  cost_total, gross_profit, gross_margin,
    #|  issue_date, valid_until, billing_period,
    #|  company_name, bank_info, terms, notes, internal_notes,
    #|  owner_userid, owner_name, owner_avatar, cc_userids_json, project_id,
    #|  share_token, share_passcode, share_expires_at,
    #|  created_by, created_at, updated_at
    #|) VALUES (
    #|  ?1,?2,?3,1,1,?4,?5,?6,
    #|  ?7,?8,?9,?10,?11,
    #|  ?12,?13,?14,
    #|  ?15,?16,?17,?18,
    #|  ?19,?20,?21,
    #|  ?22,?23,?24,
    #|  ?25,?26,?27,?28,?29,
    #|  ?30,?31,?32,?33,?34,
    #|  ?35,?36,?37,
    #|  ?38,?39,?39
    #|)
    ,
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [
      @sqlite3.Text(id),
      @sqlite3.Text(group_id),
      @sqlite3.Text(quote_no),
      @sqlite3.Text(doc_type),
      @sqlite3.Text(title),
      @sqlite3.Text(status),
      @sqlite3.Text(customer_name),
      @sqlite3.Text(input.customer_contact.trim().to_owned()),
      @sqlite3.Text(input.customer_email.trim().to_owned()),
      @sqlite3.Text(input.customer_phone.trim().to_owned()),
      @sqlite3.Text(input.customer_address.trim().to_owned()),
      @sqlite3.Text(currency),
      @sqlite3.Text(discount_type),
      @sqlite3.Real(round2(input.discount_value)),
      @sqlite3.Real(calc.subtotal_excl_tax),
      @sqlite3.Real(calc.discount_total),
      @sqlite3.Real(calc.tax_total),
      @sqlite3.Real(calc.grand_total),
      @sqlite3.Real(calc.cost_total),
      @sqlite3.Real(calc.gross_profit),
      @sqlite3.Real(calc.gross_margin),
      @sqlite3.Text(issue_date),
      @sqlite3.Text(valid_until),
      @sqlite3.Text(input.billing_period.trim().to_owned()),
      @sqlite3.Text(company_name),
      @sqlite3.Text(bank_info),
      @sqlite3.Text(terms),
      @sqlite3.Text(input.notes.trim().to_owned()),
      @sqlite3.Text(input.internal_notes.trim().to_owned()),
      @sqlite3.Integer(owner_uid.to_int64()),
      @sqlite3.Text(owner_name),
      @sqlite3.Text(owner_avatar),
      @sqlite3.Text(int_array_to_json_str(input.cc_userids)),
      @sqlite3.Integer(input.project_id.to_int64()),
      @sqlite3.Text(tok),
      @sqlite3.Text(input.share_passcode.trim().to_owned()),
      @sqlite3.Integer(input.share_expires_at),
      @sqlite3.Integer(user.userid.to_int64()),
      @sqlite3.Integer(now),
    ],
  )
  let _ = step_stmt(stmt)
  self.replace_quote_items(id, calc.lines)
  self.insert_event(
    id,
    if input.send_now { "sent" } else { "created" },
    user.nickname,
    user.userid,
    if input.send_now {
      "创建并发送了单据 \{quote_no} (v1)"
    } else {
      "创建了单据草稿 \{quote_no} (v1)"
    },
    now,
  )
  match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.Internal("无法读取新创建的报价单")
  }
}

///|
/// Update quote. STRICTLY rejects confirmed quotes with HTTP 409 QUOTE_LOCKED!
pub fn Store::update_quote(
  self : Store,
  id : String,
  input : SaveQuoteInput,
  user : AuthUser,
) -> QuoteRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("报价单不存在")
  }
  if !Store::can_user_access_quote(user, existing) {
    raise @plugin_kit.Forbidden("无权编辑该报价单")
  }
  if existing.status == "confirmed" {
    raise @plugin_kit.Conflict(
      "QUOTE_LOCKED",
      "该报价单已由客户签字确认并锁定，严禁直接修改，请通过「另存为新版本」发起修订",
    )
  }
  if existing.status == "void" {
    raise @plugin_kit.Conflict("QUOTE_VOIDED", "已作废的报价单不可编辑")
  }
  let title = input.title.trim().to_owned()
  let customer_name = input.customer_name.trim().to_owned()
  if title == "" || customer_name == "" || input.items.length() == 0 {
    raise @plugin_kit.BadRequest("INVALID_QUOTE", "标题、客户名称与明细行均不能为空")
  }

  let doc_type = normalize_doc_type(input.doc_type)
  let currency = normalize_currency(input.currency)
  let discount_type = normalize_discount_type(input.discount_type)
  let calc = calculate_quote_totals(
    input.items,
    discount_type,
    input.discount_value,
  )
  let now = @plugin_kit.now_ms()
  let owner_uid = if input.owner_userid > 0 {
    input.owner_userid
  } else {
    existing.owner_userid
  }
  let owner_name = if input.owner_name.trim().to_owned() != "" {
    input.owner_name.trim().to_owned()
  } else {
    existing.owner_name
  }
  let owner_avatar = if input.owner_avatar.trim().to_owned() != "" {
    input.owner_avatar.trim().to_owned()
  } else {
    existing.owner_avatar
  }

  let stmt = prepare_stmt(
    self.conn,
    #|UPDATE quotes SET
    #|  doc_type=?1, title=?2,
    #|  customer_name=?3, customer_contact=?4, customer_email=?5, customer_phone=?6, customer_address=?7,
    #|  currency=?8, discount_type=?9, discount_value=?10,
    #|  subtotal_excl_tax=?11, discount_total=?12, tax_total=?13, grand_total=?14,
    #|  cost_total=?15, gross_profit=?16, gross_margin=?17,
    #|  issue_date=?18, valid_until=?19, billing_period=?20,
    #|  company_name=?21, bank_info=?22, terms=?23, notes=?24, internal_notes=?25,
    #|  owner_userid=?26, owner_name=?27, owner_avatar=?28, cc_userids_json=?29, project_id=?30,
    #|  updated_at=?31
    #|WHERE id=?32
    ,
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [
      @sqlite3.Text(doc_type),
      @sqlite3.Text(title),
      @sqlite3.Text(customer_name),
      @sqlite3.Text(input.customer_contact.trim().to_owned()),
      @sqlite3.Text(input.customer_email.trim().to_owned()),
      @sqlite3.Text(input.customer_phone.trim().to_owned()),
      @sqlite3.Text(input.customer_address.trim().to_owned()),
      @sqlite3.Text(currency),
      @sqlite3.Text(discount_type),
      @sqlite3.Real(round2(input.discount_value)),
      @sqlite3.Real(calc.subtotal_excl_tax),
      @sqlite3.Real(calc.discount_total),
      @sqlite3.Real(calc.tax_total),
      @sqlite3.Real(calc.grand_total),
      @sqlite3.Real(calc.cost_total),
      @sqlite3.Real(calc.gross_profit),
      @sqlite3.Real(calc.gross_margin),
      @sqlite3.Text(
        if input.issue_date.trim().to_owned() == "" {
          existing.issue_date
        } else {
          input.issue_date.trim().to_owned()
        },
      ),
      @sqlite3.Text(input.valid_until.trim().to_owned()),
      @sqlite3.Text(input.billing_period.trim().to_owned()),
      @sqlite3.Text(input.company_name.trim().to_owned()),
      @sqlite3.Text(input.bank_info.trim().to_owned()),
      @sqlite3.Text(input.terms.trim().to_owned()),
      @sqlite3.Text(input.notes.trim().to_owned()),
      @sqlite3.Text(input.internal_notes.trim().to_owned()),
      @sqlite3.Integer(owner_uid.to_int64()),
      @sqlite3.Text(owner_name),
      @sqlite3.Text(owner_avatar),
      @sqlite3.Text(int_array_to_json_str(input.cc_userids)),
      @sqlite3.Integer(input.project_id.to_int64()),
      @sqlite3.Integer(now),
      @sqlite3.Text(id),
    ],
  )
  let _ = step_stmt(stmt)
  self.replace_quote_items(id, calc.lines)
  self.insert_event(
    id,
    "updated",
    user.nickname,
    user.userid,
    "更新了报价明细与条款（含税总额 \{currency_symbol(currency)}\{fmt2(calc.grand_total)}）",
    now,
  )
  match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("报价单不存在")
  }
}

///|
/// Delete quote. Confirmed quotes are locked with HTTP 409 QUOTE_LOCKED!
pub fn Store::delete_quote(
  self : Store,
  id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("报价单不存在")
  }
  if !Store::can_user_access_quote(user, existing) {
    raise @plugin_kit.Forbidden("无权删除该报价单")
  }
  if existing.status == "confirmed" {
    raise @plugin_kit.Conflict(
      "QUOTE_LOCKED",
      "已由客户签字确认的报价单已归档锁定，不可删除",
    )
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM quotes WHERE id = ?1")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)

  // Ensure the highest remaining version in group_id is marked is_latest = 1
  if existing.is_latest {
    let fix = prepare_stmt(
      self.conn,
      "UPDATE quotes SET is_latest = 1 WHERE id = (SELECT id FROM quotes WHERE group_id = ?1 ORDER BY version DESC LIMIT 1)",
    )
    defer finalize_stmt(fix)
    bind_all(fix, [@sqlite3.Text(existing.group_id)])
    let _ = step_stmt(fix)
  }
}

///|
/// Send quote (transition draft / revision_requested -> sent) and assign cryptographic share_token.
pub fn Store::send_quote(
  self : Store,
  id : String,
  new_token : String,
  passcode : String?,
  expires_at : Int64?,
  user : AuthUser,
) -> QuoteRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("报价单不存在")
  }
  if !Store::can_user_access_quote(user, existing) {
    raise @plugin_kit.Forbidden("无权操作该报价单")
  }
  if existing.status == "void" {
    raise @plugin_kit.Conflict("QUOTE_VOIDED", "已作废的报价单无法发送")
  }
  let tok = if existing.share_token != "" {
    existing.share_token
  } else {
    new_token
  }
  let next_status = if existing.status == "confirmed" {
    "confirmed"
  } else {
    "sent"
  }
  let next_passcode = match passcode {
    Some(p) => p.trim().to_owned()
    None => existing.share_passcode
  }
  let next_expires = match expires_at {
    Some(e) => e
    None => existing.share_expires_at
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE quotes SET status=?1, share_token=?2, share_passcode=?3, share_expires_at=?4, updated_at=?5 WHERE id=?6",
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [
      @sqlite3.Text(next_status),
      @sqlite3.Text(tok),
      @sqlite3.Text(next_passcode),
      @sqlite3.Integer(next_expires),
      @sqlite3.Integer(now),
      @sqlite3.Text(id),
    ],
  )
  let _ = step_stmt(stmt)
  if existing.status != "sent" && existing.status != "confirmed" {
    self.insert_event(
      id,
      "sent",
      user.nickname,
      user.userid,
      "已发送报价单并启用客户免登录确认链接",
      now,
    )
  }
  match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("报价单不存在")
  }
}

///|
pub fn Store::update_share_settings(
  self : Store,
  id : String,
  passcode : String,
  expires_at : Int64,
  new_token : String?,
  user : AuthUser,
) -> QuoteRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("报价单不存在")
  }
  if !Store::can_user_access_quote(user, existing) {
    raise @plugin_kit.Forbidden("无权修改分享设置")
  }
  let tok = match new_token {
    Some(t) if t != "" => t
    _ => existing.share_token
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE quotes SET share_token=?1, share_passcode=?2, share_expires_at=?3, updated_at=?4 WHERE id=?5",
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [
      @sqlite3.Text(tok),
      @sqlite3.Text(passcode.trim().to_owned()),
      @sqlite3.Integer(expires_at),
      @sqlite3.Integer(now),
      @sqlite3.Text(id),
    ],
  )
  let _ = step_stmt(stmt)
  match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("报价单不存在")
  }
}

///|
/// Create a new revision (v1 -> v2 -> v3) keeping old version untouched!
pub fn Store::revise_quote(
  self : Store,
  source_id : String,
  new_id : String,
  user : AuthUser,
) -> QuoteRecord raise @plugin_kit.ApiFail {
  let src = match self.get_quote(source_id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("源报价单不存在")
  }
  if !Store::can_user_access_quote(user, src) {
    raise @plugin_kit.Forbidden("无权基于该报价单创建修订版本")
  }
  let max_stmt = prepare_stmt(
    self.conn,
    "SELECT MAX(version) FROM quotes WHERE group_id = ?1",
  )
  let max_ver = {
    defer finalize_stmt(max_stmt)
    bind_all(max_stmt, [@sqlite3.Text(src.group_id)])
    if step_stmt(max_stmt) {
      col_int(max_stmt, 0)
    } else {
      src.version
    }
  }
  let next_ver = max_ver + 1
  let now = @plugin_kit.now_ms()

  let clear_stmt = prepare_stmt(
    self.conn,
    "UPDATE quotes SET is_latest = 0 WHERE group_id = ?1",
  )
  defer finalize_stmt(clear_stmt)
  bind_all(clear_stmt, [@sqlite3.Text(src.group_id)])
  let _ = step_stmt(clear_stmt)

  let stmt = prepare_stmt(
    self.conn,
    #|INSERT INTO quotes (
    #|  id, group_id, quote_no, version, is_latest, doc_type, title, status,
    #|  customer_name, customer_contact, customer_email, customer_phone, customer_address,
    #|  currency, discount_type, discount_value,
    #|  subtotal_excl_tax, discount_total, tax_total, grand_total,
    #|  cost_total, gross_profit, gross_margin,
    #|  issue_date, valid_until, billing_period,
    #|  company_name, bank_info, terms, notes, internal_notes,
    #|  owner_userid, owner_name, owner_avatar, cc_userids_json, project_id,
    #|  share_token, share_passcode, share_expires_at,
    #|  created_by, created_at, updated_at
    #|) VALUES (
    #|  ?1,?2,?3,?4,1,?5,?6,'draft',
    #|  ?7,?8,?9,?10,?11,
    #|  ?12,?13,?14,
    #|  ?15,?16,?17,?18,
    #|  ?19,?20,?21,
    #|  ?22,?23,?24,
    #|  ?25,?26,?27,?28,?29,
    #|  ?30,?31,?32,?33,?34,
    #|  '', '', 0,
    #|  ?35,?36,?36
    #|)
    ,
  )
  defer finalize_stmt(stmt)
  let owner_uid = if src.owner_userid > 0 { src.owner_userid } else { user.userid }
  let owner_name = if src.owner_name != "" { src.owner_name } else { user.nickname }
  bind_all(
    stmt,
    [
      @sqlite3.Text(new_id),
      @sqlite3.Text(src.group_id),
      @sqlite3.Text(src.quote_no),
      @sqlite3.Integer(next_ver.to_int64()),
      @sqlite3.Text(src.doc_type),
      @sqlite3.Text(src.title),
      @sqlite3.Text(src.customer_name),
      @sqlite3.Text(src.customer_contact),
      @sqlite3.Text(src.customer_email),
      @sqlite3.Text(src.customer_phone),
      @sqlite3.Text(src.customer_address),
      @sqlite3.Text(src.currency),
      @sqlite3.Text(src.discount_type),
      @sqlite3.Real(src.discount_value),
      @sqlite3.Real(src.subtotal_excl_tax),
      @sqlite3.Real(src.discount_total),
      @sqlite3.Real(src.tax_total),
      @sqlite3.Real(src.grand_total),
      @sqlite3.Real(src.cost_total),
      @sqlite3.Real(src.gross_profit),
      @sqlite3.Real(src.gross_margin),
      @sqlite3.Text(today_iso_date()),
      @sqlite3.Text(offset_iso_date(30)),
      @sqlite3.Text(src.billing_period),
      @sqlite3.Text(src.company_name),
      @sqlite3.Text(src.bank_info),
      @sqlite3.Text(src.terms),
      @sqlite3.Text(src.notes),
      @sqlite3.Text(src.internal_notes),
      @sqlite3.Integer(owner_uid.to_int64()),
      @sqlite3.Text(owner_name),
      @sqlite3.Text(src.owner_avatar),
      @sqlite3.Text(int_array_to_json_str(src.cc_userids)),
      @sqlite3.Integer(src.project_id.to_int64()),
      @sqlite3.Integer(user.userid.to_int64()),
      @sqlite3.Integer(now),
    ],
  )
  let _ = step_stmt(stmt)

  let cloned_lines : Array[ComputedLine] = src.items.map(fn(it) {
    {
      catalog_item_id: it.catalog_item_id,
      code: it.code,
      name: it.name,
      spec: it.spec,
      unit: it.unit,
      quantity: it.quantity,
      unit_price: it.unit_price,
      cost_price: it.cost_price,
      discount_percent: it.discount_percent,
      tax_rate: it.tax_rate,
      line_subtotal: it.line_subtotal,
      line_tax: it.line_tax,
      line_total: it.line_total,
      line_cost: it.line_cost,
    }
  })
  self.replace_quote_items(new_id, cloned_lines)
  self.insert_event(
    new_id,
    "revised",
    user.nickname,
    user.userid,
    "基于 v\{src.version} 另存为新版本 v\{next_ver}（草稿）",
    now,
  )
  match self.get_quote(new_id) {
    Some(q) => q
    None => raise @plugin_kit.Internal("无法读取新创建的修订版本")
  }
}

///|
/// Void quote. Confirmed quotes return HTTP 409 QUOTE_LOCKED!
pub fn Store::void_quote(
  self : Store,
  id : String,
  reason : String,
  user : AuthUser,
) -> QuoteRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("报价单不存在")
  }
  if !Store::can_user_access_quote(user, existing) {
    raise @plugin_kit.Forbidden("无权作废该报价单")
  }
  if existing.status == "confirmed" {
    raise @plugin_kit.Conflict(
      "QUOTE_LOCKED",
      "已由客户签字确认的报价单已锁定，不可作废，请另存为新版本重新报价",
    )
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE quotes SET status = 'void', updated_at = ?1 WHERE id = ?2",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(now), @sqlite3.Text(id)])
  let _ = step_stmt(stmt)
  let msg = if reason.trim().to_owned() != "" {
    "作废了单据（原因：\{reason.trim().to_owned()}）"
  } else {
    "作废了单据"
  }
  self.insert_event(id, "voided", user.nickname, user.userid, msg, now)
  match self.get_quote(id) {
    Some(q) => q
    None => raise @plugin_kit.NotFound("报价单不存在")
  }
}

///|
/// Public customer view tracking
pub fn Store::record_public_view(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE quotes SET view_count = view_count + 1, last_viewed_at = ?1 WHERE id = ?2",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(now), @sqlite3.Text(id)])
  let _ = step_stmt(stmt)
}

///|
/// Public customer online confirmation with Canvas signature or stamp + SHA-256 tamper-proof lock.
pub fn Store::confirm_quote_public(
  self : Store,
  token : String,
  passcode : String,
  confirmed_by_name : String,
  confirmed_by_contact : String,
  confirmed_remark : String,
  signature_data : String,
  signature_mode : String,
) -> QuoteRecord raise @plugin_kit.ApiFail {
  let q = match self.get_quote_by_share_token(token) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("分享链接无效或不存在")
  }
  if q.share_passcode != "" &&
    !@plugin_kit.constant_time_eq_str(
      q.share_passcode,
      passcode.trim().to_owned(),
    ) {
    raise @plugin_kit.Forbidden("访问码不正确")
  }
  if q.status == "void" {
    raise @plugin_kit.Conflict("QUOTE_VOIDED", "该报价单已作废，无法确认")
  }
  if q.status == "confirmed" {
    raise @plugin_kit.Conflict("QUOTE_LOCKED", "该报价单已完成签字确认，无需重复提交")
  }
  let now = @plugin_kit.now_ms()
  let today = today_iso_date()
  if is_quote_expired(q, now, today) {
    let exp_stmt = prepare_stmt(
      self.conn,
      "UPDATE quotes SET status = 'expired', updated_at = ?1 WHERE id = ?2",
    )
    defer finalize_stmt(exp_stmt)
    bind_all(exp_stmt, [@sqlite3.Integer(now), @sqlite3.Text(q.id)])
    let _ = step_stmt(exp_stmt)
    raise @plugin_kit.Conflict("QUOTE_EXPIRED", "该报价单已超过有效期，请联系销售重新报价")
  }

  let cname = confirmed_by_name.trim().to_owned()
  if cname == "" {
    raise @plugin_kit.BadRequest("INVALID_SIGNER", "请填写确认人姓名")
  }
  let ccontact = confirmed_by_contact.trim().to_owned()
  let cremark = confirmed_remark.trim().to_owned()
  let smode = if signature_mode == "handwritten" && signature_data != "" {
    "handwritten"
  } else {
    "stamp"
  }
  let sdata = if smode == "handwritten" {
    if signature_data.length() > 800_000 {
      raise @plugin_kit.PayloadTooLarge("签名图片数据过大")
    }
    signature_data
  } else {
    ""
  }
  let sha256_hex = compute_quote_sha256(q, cname, ccontact, now)

  let stmt = prepare_stmt(
    self.conn,
    #|UPDATE quotes SET
    #|  status = 'confirmed',
    #|  confirmed_by_name = ?1,
    #|  confirmed_by_contact = ?2,
    #|  confirmed_remark = ?3,
    #|  signature_data = ?4,
    #|  signature_mode = ?5,
    #|  confirmed_at = ?6,
    #|  content_sha256 = ?7,
    #|  updated_at = ?6
    #|WHERE id = ?8 AND status != 'confirmed'
    ,
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [
      @sqlite3.Text(cname),
      @sqlite3.Text(ccontact),
      @sqlite3.Text(cremark),
      @sqlite3.Text(sdata),
      @sqlite3.Text(smode),
      @sqlite3.Integer(now),
      @sqlite3.Text(sha256_hex),
      @sqlite3.Text(q.id),
    ],
  )
  let _ = step_stmt(stmt)
  let short_hash = if sha256_hex.length() >= 12 {
    sha256_hex[:12].to_owned()
  } else {
    sha256_hex
  }
  self.insert_event(
    q.id,
    "confirmed",
    "\{cname}（客户）",
    0,
    "客户已在线签字确认（SHA-256: \{short_hash}...）",
    now,
  )
  match self.get_quote(q.id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("确认后无法读取报价单")
  }
}

///|
/// Public customer revision request feedback
pub fn Store::request_revision_public(
  self : Store,
  token : String,
  passcode : String,
  requester_name : String,
  comment : String,
) -> QuoteRecord raise @plugin_kit.ApiFail {
  let q = match self.get_quote_by_share_token(token) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("分享链接无效或不存在")
  }
  if q.share_passcode != "" &&
    !@plugin_kit.constant_time_eq_str(
      q.share_passcode,
      passcode.trim().to_owned(),
    ) {
    raise @plugin_kit.Forbidden("访问码不正确")
  }
  if q.status == "confirmed" {
    raise @plugin_kit.Conflict("QUOTE_LOCKED", "该报价单已确认锁定，无法再提交修改意见")
  }
  if q.status == "void" {
    raise @plugin_kit.Conflict("QUOTE_VOIDED", "该报价单已作废")
  }
  let now = @plugin_kit.now_ms()
  let today = today_iso_date()
  if is_quote_expired(q, now, today) {
    raise @plugin_kit.Conflict("QUOTE_EXPIRED", "该报价单已过期")
  }
  let clean_comment = comment.trim().to_owned()
  if clean_comment == "" {
    raise @plugin_kit.BadRequest("EMPTY_COMMENT", "请填写具体修改意见")
  }
  let rname = if requester_name.trim().to_owned() == "" {
    q.customer_contact
  } else {
    requester_name.trim().to_owned()
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE quotes SET status='revision_requested', revision_comment=?1, revision_requested_by=?2, revision_requested_at=?3, updated_at=?3 WHERE id=?4",
  )
  defer finalize_stmt(stmt)
  bind_all(
    stmt,
    [
      @sqlite3.Text(clean_comment),
      @sqlite3.Text(rname),
      @sqlite3.Integer(now),
      @sqlite3.Text(q.id),
    ],
  )
  let _ = step_stmt(stmt)
  self.insert_event(
    q.id,
    "revision_requested",
    if rname == "" { "客户" } else { "\{rname}（客户）" },
    0,
    "客户提出修改意见：\{clean_comment}",
    now,
  )
  match self.get_quote(q.id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("提交修改意见后无法读取报价单")
  }
}
