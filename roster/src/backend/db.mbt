///|
/// SQLite WAL persistence layer for Roster (花名册).
pub struct Store {
  conn : @sqlite3.Connection
  default_company_name : String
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
fn col_opt_double(stmt : @sqlite3.Statement, index : Int32) -> Double? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Real(d) => Some(d)
    @sqlite3.Integer(i) => Some(i.to_double())
    @sqlite3.Null => None
    _ => None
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
fn bind_opt_double(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : Double?,
) -> Unit {
  match val {
    Some(d) => stmt.bind(index~, @sqlite3.Real(d)) catch { _ => () }
    None => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
  }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(if val { 1L } else { 0L })) catch { _ => () }
}

///|
pub fn Store::open(
  db_path : String,
  default_company_name~ : String = "本公司",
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
  let store : Store = { conn, default_company_name }
  store.init_schema()
  store.migrate_schema()
  store.ensure_builtin_templates()
  if !skip_seed {
    store.seed_if_empty()
    store.ensure_v2_backfill()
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
    #|CREATE TABLE IF NOT EXISTS employees (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL DEFAULT 0,
    #|  employee_no TEXT NOT NULL DEFAULT '',
    #|  name TEXT NOT NULL,
    #|  english_name TEXT NOT NULL DEFAULT '',
    #|  avatar TEXT NOT NULL DEFAULT '',
    #|  gender TEXT NOT NULL DEFAULT 'unknown',
    #|  phone TEXT NOT NULL DEFAULT '',
    #|  email TEXT NOT NULL DEFAULT '',
    #|  department_id INTEGER NOT NULL DEFAULT 0,
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  position TEXT NOT NULL DEFAULT '',
    #|  job_level TEXT NOT NULL DEFAULT '',
    #|  manager_id TEXT NOT NULL DEFAULT '',
    #|  manager_userid INTEGER NOT NULL DEFAULT 0,
    #|  manager_name TEXT NOT NULL DEFAULT '',
    #|  employment_type TEXT NOT NULL DEFAULT 'full_time',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  hire_date TEXT NOT NULL DEFAULT '',
    #|  probation_end_date TEXT NOT NULL DEFAULT '',
    #|  regular_date TEXT NOT NULL DEFAULT '',
    #|  resign_date TEXT NOT NULL DEFAULT '',
    #|  contract_start_date TEXT NOT NULL DEFAULT '',
    #|  contract_end_date TEXT NOT NULL DEFAULT '',
    #|  contract_type TEXT NOT NULL DEFAULT 'fixed_term',
    #|  contract_count INTEGER NOT NULL DEFAULT 1,
    #|  birthday TEXT NOT NULL DEFAULT '',
    #|  education TEXT NOT NULL DEFAULT '',
    #|  school TEXT NOT NULL DEFAULT '',
    #|  major TEXT NOT NULL DEFAULT '',
    #|  id_card_type TEXT NOT NULL DEFAULT 'id_card',
    #|  id_card_no TEXT NOT NULL DEFAULT '',
    #|  emergency_contact_name TEXT NOT NULL DEFAULT '',
    #|  emergency_contact_relation TEXT NOT NULL DEFAULT '',
    #|  emergency_contact_phone TEXT NOT NULL DEFAULT '',
    #|  work_location TEXT NOT NULL DEFAULT '',
    #|  monthly_salary REAL NOT NULL DEFAULT 0,
    #|  custom_fields_json TEXT NOT NULL DEFAULT '{}',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_employees_userid ON employees(userid);
    #|CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(status);
    #|CREATE INDEX IF NOT EXISTS idx_employees_dept ON employees(department_name);
    #|
    #|CREATE TABLE IF NOT EXISTS employee_attachments (
    #|  id TEXT PRIMARY KEY,
    #|  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    #|  category TEXT NOT NULL DEFAULT 'other',
    #|  filename TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_att_emp ON employee_attachments(employee_id);
    #|
    #|CREATE TABLE IF NOT EXISTS movements (
    #|  id TEXT PRIMARY KEY,
    #|  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    #|  employee_no TEXT NOT NULL DEFAULT '',
    #|  employee_name TEXT NOT NULL DEFAULT '',
    #|  movement_type TEXT NOT NULL,
    #|  effective_date TEXT NOT NULL,
    #|  before_department TEXT NOT NULL DEFAULT '',
    #|  after_department TEXT NOT NULL DEFAULT '',
    #|  before_position TEXT NOT NULL DEFAULT '',
    #|  after_position TEXT NOT NULL DEFAULT '',
    #|  before_level TEXT NOT NULL DEFAULT '',
    #|  after_level TEXT NOT NULL DEFAULT '',
    #|  before_status TEXT NOT NULL DEFAULT '',
    #|  after_status TEXT NOT NULL DEFAULT '',
    #|  before_salary REAL,
    #|  after_salary REAL,
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  operator_id INTEGER NOT NULL DEFAULT 0,
    #|  operator_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_movements_emp ON movements(employee_id);
    #|CREATE INDEX IF NOT EXISTS idx_movements_date ON movements(effective_date);
    #|
    #|CREATE TABLE IF NOT EXISTS certificate_templates (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL DEFAULT '',
    #|  name TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  subtitle TEXT NOT NULL DEFAULT '',
    #|  body_template TEXT NOT NULL,
    #|  footer_note TEXT NOT NULL DEFAULT '',
    #|  is_builtin INTEGER NOT NULL DEFAULT 0,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS certificate_records (
    #|  id TEXT PRIMARY KEY,
    #|  cert_no TEXT NOT NULL,
    #|  template_id TEXT NOT NULL,
    #|  template_name TEXT NOT NULL,
    #|  employee_id TEXT NOT NULL,
    #|  employee_name TEXT NOT NULL,
    #|  employee_no TEXT NOT NULL DEFAULT '',
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  purpose TEXT NOT NULL DEFAULT '',
    #|  rendered_title TEXT NOT NULL,
    #|  rendered_subtitle TEXT NOT NULL DEFAULT '',
    #|  rendered_body TEXT NOT NULL,
    #|  rendered_footer TEXT NOT NULL DEFAULT '',
    #|  company_name TEXT NOT NULL DEFAULT '',
    #|  issue_date TEXT NOT NULL,
    #|  issued_by INTEGER NOT NULL DEFAULT 0,
    #|  issued_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_cert_emp ON certificate_records(employee_id);
    #|
    #|CREATE TABLE IF NOT EXISTS reminder_logs (
    #|  id TEXT PRIMARY KEY,
    #|  dedup_key TEXT NOT NULL DEFAULT '',
    #|  kind TEXT NOT NULL,
    #|  employee_id TEXT NOT NULL DEFAULT '',
    #|  employee_name TEXT NOT NULL DEFAULT '',
    #|  target_type TEXT NOT NULL DEFAULT 'user',
    #|  target_id INTEGER NOT NULL DEFAULT 0,
    #|  target_name TEXT NOT NULL DEFAULT '',
    #|  message TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'sent',
    #|  sent_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_reminder_dedup ON reminder_logs(dedup_key);
    #|
    #|CREATE TABLE IF NOT EXISTS settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS profile_change_requests (
    #|  id TEXT PRIMARY KEY,
    #|  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    #|  employee_no TEXT NOT NULL DEFAULT '',
    #|  employee_name TEXT NOT NULL DEFAULT '',
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  submitted_by INTEGER NOT NULL DEFAULT 0,
    #|  submitted_by_name TEXT NOT NULL DEFAULT '',
    #|  changes_json TEXT NOT NULL DEFAULT '{}',
    #|  before_json TEXT NOT NULL DEFAULT '{}',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  reviewer_id INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  review_note TEXT NOT NULL DEFAULT '',
    #|  reviewed_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_pcr_status ON profile_change_requests(status);
    #|CREATE INDEX IF NOT EXISTS idx_pcr_emp ON profile_change_requests(employee_id);
    #|
    #|CREATE TABLE IF NOT EXISTS employee_credentials (
    #|  id TEXT PRIMARY KEY,
    #|  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    #|  credential_type TEXT NOT NULL DEFAULT 'other',
    #|  credential_name TEXT NOT NULL,
    #|  credential_no TEXT NOT NULL DEFAULT '',
    #|  issuing_authority TEXT NOT NULL DEFAULT '',
    #|  issue_date TEXT NOT NULL DEFAULT '',
    #|  expiry_date TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_cred_emp ON employee_credentials(employee_id);
    #|CREATE INDEX IF NOT EXISTS idx_cred_expiry ON employee_credentials(expiry_date);
    #|
    #|CREATE TABLE IF NOT EXISTS custom_field_defs (
    #|  id TEXT PRIMARY KEY,
    #|  field_key TEXT NOT NULL UNIQUE,
    #|  label TEXT NOT NULL,
    #|  field_type TEXT NOT NULL DEFAULT 'text',
    #|  options_json TEXT NOT NULL DEFAULT '[]',
    #|  required INTEGER NOT NULL DEFAULT 0,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
fn Store::table_has_column(
  self : Store,
  table_name : String,
  col_name : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "PRAGMA table_info(\{table_name})")
  let mut found = false
  while (stmt.step() catch { _ => false }) {
    if col_str(stmt, 1) == col_name {
      found = true
      break
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
fn Store::ensure_column(
  self : Store,
  table_name : String,
  col_name : String,
  col_def : String,
) -> Unit raise @plugin_kit.ApiFail {
  if !self.table_has_column(table_name, col_name) {
    exec_sql(
      self.conn,
      "ALTER TABLE \{table_name} ADD COLUMN \{col_name} \{col_def};",
    )
  }
}

///|
/// Idempotent schema migration for upgrading existing SQLite databases without losing data.
fn Store::migrate_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  self.ensure_column("employees", "manager_id", "TEXT NOT NULL DEFAULT ''")
  self.ensure_column(
    "employees",
    "probation_end_date",
    "TEXT NOT NULL DEFAULT ''",
  )
  self.ensure_column(
    "employees",
    "custom_fields_json",
    "TEXT NOT NULL DEFAULT '{}'",
  )
}

///|
fn Store::ensure_builtin_templates(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM certificate_templates")
  let mut count : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    count = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  if count > 0 {
    return
  }
  let now = @plugin_kit.now_iso()
  let templates : Array[CertificateTemplate] = [
    {
      id: "tpl_employment",
      code: "employment",
      name: "在职证明",
      title: "在职证明",
      subtitle: "CERTIFICATE OF EMPLOYMENT",
      body_template: "兹证明 {{name}}（员工工号：{{employee_no}}，证件号码：{{id_card}}）系{{company_name}}正式在职员工。该员工自 {{hire_date}} 起加入本公司（累计司龄 {{tenure}}），目前任职于 {{department}}，担任 {{position}} 职务，工作地点为 {{work_location}}。\n\n本证明仅用于 {{purpose}}，不作其他用途。本公司对上述在职信息的真实性负责。\n\n特此证明。",
      footer_note: "注：本证明自开具之日起 30 日内有效，涂改无效；如需核验请联系人力资源部。",
      is_builtin: true,
      sort_order: 1,
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: "tpl_income",
      code: "income",
      name: "收入证明",
      title: "在职及收入证明",
      subtitle: "CERTIFICATE OF EMPLOYMENT AND INCOME",
      body_template: "兹证明 {{name}}（员工工号：{{employee_no}}，证件号码：{{id_card}}）系{{company_name}}在职员工。该员工自 {{hire_date}} 入职本公司，现任 {{department}} {{position}}（职级 {{job_level}}）。\n\n该员工目前税前月均收入约为人民币 {{monthly_salary}} 元（折合税前年薪约人民币 {{annual_salary}} 元）。\n\n本证明仅用于 {{purpose}}，不承担任何经济担保与连带责任。\n\n特此证明。",
      footer_note: "注：本证明仅供资信审核参考，不得用于任何担保用途，加盖人力资源专用章生效。",
      is_builtin: true,
      sort_order: 2,
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: "tpl_internship",
      code: "internship",
      name: "实习证明",
      title: "实习证明",
      subtitle: "CERTIFICATE OF INTERNSHIP",
      body_template: "兹证明 {{name}}（证件号码：{{id_card}}）于 {{hire_date}} 起在{{company_name}} {{department}} 担任 {{position}} 岗位实习生（工作地点：{{work_location}}）。\n\n实习期间，该同学工作认真负责，积极主动，能够较好地完成部门交办的各项实践任务，具备良好的团队协作与专业素养。\n\n本证明仅用于 {{purpose}}。\n\n特此证明。",
      footer_note: "注：本证明由人力资源部核发，仅用于院校实习鉴定与学分认定。",
      is_builtin: true,
      sort_order: 3,
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
  ]
  for tpl in templates {
    self.insert_template(tpl)
  }
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM employees")
  let mut count : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    count = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  if count > 0 {
    return
  }
  let today = today_iso_date()
  let now = @plugin_kit.now_iso()
  let (ty, _, _) = parse_ymd(today).unwrap_or((2026, 12, 29))

  // Helper to construct a birthday `offset_days` from today in a past birth year
  let make_bday = fn(birth_year : Int32, offset_days : Int32) -> String {
    let target = add_days_ymd(today, offset_days)
    match parse_ymd(target) {
      Some((_, m, d)) => format_ymd(birth_year, m, d)
      None => "\{birth_year}-06-15"
    }
  }
  // Helper to construct a hire date `years_ago` years ago + `offset_days` from today
  let make_hire = fn(years_ago : Int32, offset_days : Int32) -> String {
    let target = add_days_ymd(today, offset_days)
    match parse_ymd(target) {
      Some((_, m, d)) => format_ymd(ty - years_ago, m, d)
      None => format_ymd(ty - years_ago, 3, 1)
    }
  }

  let seeded_employees : Array[EmployeeRecord] = [
    {
      id: "emp_seed_01",
      userid: 0,
      employee_no: "EMP-2022-001",
      name: "林致远",
      english_name: "Zhiyuan Lin",
      avatar: "",
      gender: "male",
      phone: "13800138001",
      email: "lin.zhiyuan@example.com",
      department_id: 101,
      department_name: "研发中心",
      position: "首席系统架构师",
      job_level: "P8",
      manager_id: "",
      manager_userid: 0,
      manager_name: "",
      employment_type: "full_time",
      status: "active",
      hire_date: make_hire(4, 5),
      probation_end_date: "",
      regular_date: add_days_ymd(make_hire(4, 5), 90),
      resign_date: "",
      contract_start_date: make_hire(4, 5),
      contract_end_date: add_days_ymd(today, 420),
      contract_type: "open_ended",
      contract_count: 2,
      birthday: make_bday(1990, 22),
      education: "master",
      school: "浙江大学",
      major: "计算机科学与技术",
      id_card_type: "id_card",
      id_card_no: "330106199006152418",
      emergency_contact_name: "林女士",
      emergency_contact_relation: "配偶",
      emergency_contact_phone: "13900139001",
      work_location: "上海总部 · A座12F",
      monthly_salary: 38000.0,
      custom_fields_json: "{\"tshirt_size\":\"L\",\"asset_no\":\"MBP-2022-001\",\"bank_name\":\"招商银行\"}",
      notes: "核心架构负责人，即将迎来入职 4 周年。",
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: "emp_seed_02",
      userid: 0,
      employee_no: "EMP-2023-014",
      name: "苏清妍",
      english_name: "Qingyan Su",
      avatar: "",
      gender: "female",
      phone: "13800138002",
      email: "su.qingyan@example.com",
      department_id: 102,
      department_name: "产品设计部",
      position: "高级产品经理",
      job_level: "P7",
      manager_id: "emp_seed_01",
      manager_userid: 0,
      manager_name: "林致远",
      employment_type: "full_time",
      status: "active",
      hire_date: make_hire(3, -18),
      probation_end_date: "",
      regular_date: add_days_ymd(make_hire(3, -18), 90),
      resign_date: "",
      contract_start_date: make_hire(3, -18),
      contract_end_date: add_days_ymd(today, 12),
      contract_type: "fixed_term",
      contract_count: 1,
      birthday: make_bday(1993, 3),
      education: "master",
      school: "复旦大学",
      major: "交互设计与媒体",
      id_card_type: "id_card",
      id_card_no: "310104199301024829",
      emergency_contact_name: "苏先生",
      emergency_contact_relation: "父亲",
      emergency_contact_phone: "13900139002",
      work_location: "上海总部 · A座11F",
      monthly_salary: 29500.0,
      custom_fields_json: "{\"tshirt_size\":\"S\",\"asset_no\":\"MBP-2023-014\",\"bank_name\":\"招商银行\"}",
      notes: "劳动合同 12 天后到期，需尽快沟通续签。",
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: "emp_seed_03",
      userid: 0,
      employee_no: "EMP-2023-028",
      name: "陈墨白",
      english_name: "Mobai Chen",
      avatar: "",
      gender: "male",
      phone: "13800138003",
      email: "chen.mobai@example.com",
      department_id: 101,
      department_name: "研发中心",
      position: "前端技术专家",
      job_level: "P7",
      manager_id: "emp_seed_01",
      manager_userid: 0,
      manager_name: "林致远",
      employment_type: "full_time",
      status: "active",
      hire_date: make_hire(3, 19),
      probation_end_date: "",
      regular_date: add_days_ymd(make_hire(3, 19), 90),
      resign_date: "",
      contract_start_date: make_hire(3, 19),
      contract_end_date: add_days_ymd(today, 26),
      contract_type: "fixed_term",
      contract_count: 1,
      birthday: make_bday(1994, 48),
      education: "bachelor",
      school: "上海交通大学",
      major: "软件工程",
      id_card_type: "id_card",
      id_card_no: "320502199403185113",
      emergency_contact_name: "陈女士",
      emergency_contact_relation: "母亲",
      emergency_contact_phone: "13900139003",
      work_location: "上海总部 · A座12F",
      monthly_salary: 31000.0,
      custom_fields_json: "{\"tshirt_size\":\"L\",\"asset_no\":\"MBP-2023-028\",\"bank_name\":\"中国工商银行\"}",
      notes: "今年度晋升为 P7 技术专家，合同 26 天后到期。",
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: "emp_seed_04",
      userid: 0,
      employee_no: "EMP-2024-042",
      name: "周明月",
      english_name: "Mingyue Zhou",
      avatar: "",
      gender: "female",
      phone: "13800138004",
      email: "zhou.mingyue@example.com",
      department_id: 103,
      department_name: "市场增长部",
      position: "品牌运营主管",
      job_level: "P6",
      manager_id: "emp_seed_02",
      manager_userid: 0,
      manager_name: "苏清妍",
      employment_type: "full_time",
      status: "active",
      hire_date: make_hire(2, 14),
      probation_end_date: "",
      regular_date: add_days_ymd(make_hire(2, 14), 90),
      resign_date: "",
      contract_start_date: make_hire(2, 14),
      contract_end_date: add_days_ymd(today, 52),
      contract_type: "fixed_term",
      contract_count: 1,
      birthday: make_bday(1995, 11),
      education: "bachelor",
      school: "南京大学",
      major: "新闻传播学",
      id_card_type: "id_card",
      id_card_no: "320102199501103324",
      emergency_contact_name: "周先生",
      emergency_contact_relation: "兄长",
      emergency_contact_phone: "13900139004",
      work_location: "杭州分部 · 创新港5F",
      monthly_salary: 22000.0,
      custom_fields_json: "{\"tshirt_size\":\"M\",\"asset_no\":\"MBA-2024-042\",\"bank_name\":\"招商银行\"}",
      notes: "合同 52 天后到期，纳入 60 天预警关注名单。",
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: "emp_seed_05",
      userid: 0,
      employee_no: "EMP-2026-089",
      name: "许嘉豪",
      english_name: "Jiahao Xu",
      avatar: "",
      gender: "male",
      phone: "13800138005",
      email: "xu.jiahao@example.com",
      department_id: 101,
      department_name: "研发中心",
      position: "后端开发工程师",
      job_level: "P6",
      manager_id: "emp_seed_03",
      manager_userid: 0,
      manager_name: "陈墨白",
      employment_type: "probation",
      status: "probation",
      hire_date: add_days_ymd(today, -85),
      probation_end_date: add_days_ymd(today, 5),
      regular_date: add_days_ymd(today, 5),
      resign_date: "",
      contract_start_date: add_days_ymd(today, -45),
      contract_end_date: add_days_ymd(today, 1050),
      contract_type: "fixed_term",
      contract_count: 1,
      birthday: make_bday(1997, 86),
      education: "bachelor",
      school: "华中科技大学",
      major: "软件工程",
      id_card_type: "id_card",
      id_card_no: "420106199704056217",
      emergency_contact_name: "许先生",
      emergency_contact_relation: "父亲",
      emergency_contact_phone: "13900139005",
      work_location: "上海总部 · A座12F",
      monthly_salary: 24000.0,
      custom_fields_json: "{\"tshirt_size\":\"XL\",\"asset_no\":\"MBP-2026-089\",\"bank_name\":\"中国建设银行\"}",
      notes: "试用期表现良好，即将于 5 天后到期转正。",
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: "emp_seed_06",
      userid: 0,
      employee_no: "EMP-2026-095",
      name: "唐心怡",
      english_name: "Xinyi Tang",
      avatar: "",
      gender: "female",
      phone: "13800138006",
      email: "tang.xinyi@example.com",
      department_id: 104,
      department_name: "客户成功部",
      position: "客户成功实习生",
      job_level: "I1",
      manager_id: "emp_seed_04",
      manager_userid: 0,
      manager_name: "周明月",
      employment_type: "intern",
      status: "probation",
      hire_date: add_days_ymd(today, -76),
      probation_end_date: add_days_ymd(today, 14),
      regular_date: add_days_ymd(today, 14),
      resign_date: "",
      contract_start_date: add_days_ymd(today, -32),
      contract_end_date: add_days_ymd(today, 88),
      contract_type: "internship",
      contract_count: 1,
      birthday: make_bday(2003, 18),
      education: "bachelor",
      school: "同济大学",
      major: "信息管理与信息系统",
      id_card_type: "id_card",
      id_card_no: "310110200301164126",
      emergency_contact_name: "唐女士",
      emergency_contact_relation: "母亲",
      emergency_contact_phone: "13900139006",
      work_location: "上海总部 · B座8F",
      monthly_salary: 6500.0,
      custom_fields_json: "{\"tshirt_size\":\"S\",\"asset_no\":\"MBA-2026-095\",\"bank_name\":\"招商银行\"}",
      notes: "春季校园实习生，14 天后结束试用评估期，表现突出可推荐留用。",
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: "emp_seed_07",
      userid: 0,
      employee_no: "EMP-2023-035",
      name: "陆景行",
      english_name: "Jingxing Lu",
      avatar: "",
      gender: "male",
      phone: "13800138007",
      email: "lu.jingxing@example.com",
      department_id: 105,
      department_name: "商务合作部",
      position: "大客户经理",
      job_level: "P6",
      manager_id: "emp_seed_04",
      manager_userid: 0,
      manager_name: "周明月",
      employment_type: "full_time",
      status: "resigning",
      hire_date: make_hire(3, -100),
      probation_end_date: "",
      regular_date: add_days_ymd(make_hire(3, -100), 90),
      resign_date: add_days_ymd(today, 10),
      contract_start_date: make_hire(3, -100),
      contract_end_date: add_days_ymd(today, -4),
      contract_type: "fixed_term",
      contract_count: 1,
      birthday: make_bday(1992, 130),
      education: "bachelor",
      school: "厦门大学",
      major: "市场营销",
      id_card_type: "id_card",
      id_card_no: "350203199205121915",
      emergency_contact_name: "陆先生",
      emergency_contact_relation: "父亲",
      emergency_contact_phone: "13900139007",
      work_location: "北京分部 · 国贸9F",
      monthly_salary: 23000.0,
      custom_fields_json: "{\"tshirt_size\":\"L\",\"asset_no\":\"TP-2023-035\",\"bank_name\":\"中信银行\"}",
      notes: "已提交离职申请进入工作交接期，原合同已到期。",
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: "emp_seed_08",
      userid: 0,
      employee_no: "EMP-2022-019",
      name: "韩若雪",
      english_name: "Ruoxue Han",
      avatar: "",
      gender: "female",
      phone: "13800138008",
      email: "han.ruoxue@example.com",
      department_id: 106,
      department_name: "财务法务部",
      position: "财务主管",
      job_level: "P6",
      manager_id: "emp_seed_01",
      manager_userid: 0,
      manager_name: "林致远",
      employment_type: "full_time",
      status: "resigned",
      hire_date: make_hire(4, -60),
      probation_end_date: "",
      regular_date: add_days_ymd(make_hire(4, -60), 90),
      resign_date: add_days_ymd(today, -35),
      contract_start_date: make_hire(4, -60),
      contract_end_date: add_days_ymd(today, 300),
      contract_type: "fixed_term",
      contract_count: 2,
      birthday: make_bday(1991, 210),
      education: "bachelor",
      school: "上海财经大学",
      major: "会计学",
      id_card_type: "id_card",
      id_card_no: "310105199108023721",
      emergency_contact_name: "韩女士",
      emergency_contact_relation: "姐姐",
      emergency_contact_phone: "13900139008",
      work_location: "上海总部 · A座10F",
      monthly_salary: 21000.0,
      custom_fields_json: "{\"tshirt_size\":\"M\",\"asset_no\":\"TP-2022-019\",\"bank_name\":\"浦发银行\"}",
      notes: "已完成全部离职手续并归档。",
      created_by: 0,
      created_at: now,
      updated_at: now,
    },
  ]

  for emp in seeded_employees {
    self.insert_employee(emp)
  }

  let seeded_movements : Array[MovementRecord] = [
    {
      id: "mov_seed_01",
      employee_id: "emp_seed_03",
      employee_no: "EMP-2023-028",
      employee_name: "陈墨白",
      movement_type: "promotion",
      effective_date: add_days_ymd(today, -20),
      before_department: "研发中心",
      after_department: "研发中心",
      before_position: "高级前端工程师",
      after_position: "前端技术专家",
      before_level: "P6",
      after_level: "P7",
      before_status: "active",
      after_status: "active",
      before_salary: Some(26500.0),
      after_salary: Some(31000.0),
      reason: "主导核心前端架构升级与多端设计体系落地，年度绩效 S 晋升",
      operator_id: 0,
      operator_name: "人事管理员",
      created_at: now,
    },
    {
      id: "mov_seed_02",
      employee_id: "emp_seed_04",
      employee_no: "EMP-2024-042",
      employee_name: "周明月",
      movement_type: "transfer",
      effective_date: add_days_ymd(today, -48),
      before_department: "客户成功部",
      after_department: "市场增长部",
      before_position: "客户运营经理",
      after_position: "品牌运营主管",
      before_level: "P6",
      after_level: "P6",
      before_status: "active",
      after_status: "active",
      before_salary: Some(20000.0),
      after_salary: Some(22000.0),
      reason: "组织架构调整，跨部门调任统筹品牌内容与增长活动",
      operator_id: 0,
      operator_name: "人事管理员",
      created_at: now,
    },
    {
      id: "mov_seed_03",
      employee_id: "emp_seed_01",
      employee_no: "EMP-2022-001",
      employee_name: "林致远",
      movement_type: "contract_renew",
      effective_date: add_days_ymd(today, -120),
      before_department: "研发中心",
      after_department: "研发中心",
      before_position: "首席系统架构师",
      after_position: "首席系统架构师",
      before_level: "P8",
      after_level: "P8",
      before_status: "active",
      after_status: "active",
      before_salary: None,
      after_salary: None,
      reason: "首期劳动合同期满，续签无固定期限劳动合同",
      operator_id: 0,
      operator_name: "人事管理员",
      created_at: now,
    },
    {
      id: "mov_seed_04",
      employee_id: "emp_seed_02",
      employee_no: "EMP-2023-014",
      employee_name: "苏清妍",
      movement_type: "salary_adjust",
      effective_date: add_days_ymd(today, -90),
      before_department: "产品设计部",
      after_department: "产品设计部",
      before_position: "高级产品经理",
      after_position: "高级产品经理",
      before_level: "P7",
      after_level: "P7",
      before_status: "active",
      after_status: "active",
      before_salary: Some(26500.0),
      after_salary: Some(29500.0),
      reason: "半年度绩效调薪（绩效评定 A+）",
      operator_id: 0,
      operator_name: "人事管理员",
      created_at: now,
    },
    {
      id: "mov_seed_05",
      employee_id: "emp_seed_07",
      employee_no: "EMP-2023-035",
      employee_name: "陆景行",
      movement_type: "resignation",
      effective_date: add_days_ymd(today, -6),
      before_department: "商务合作部",
      after_department: "商务合作部",
      before_position: "大客户经理",
      after_position: "大客户经理",
      before_level: "P6",
      after_level: "P6",
      before_status: "active",
      after_status: "resigning",
      before_salary: None,
      after_salary: None,
      reason: "个人家庭搬迁原因提出离职，进入 15 天客户交接流程",
      operator_id: 0,
      operator_name: "人事管理员",
      created_at: now,
    },
    {
      id: "mov_seed_06",
      employee_id: "emp_seed_08",
      employee_no: "EMP-2022-019",
      employee_name: "韩若雪",
      movement_type: "resignation",
      effective_date: add_days_ymd(today, -35),
      before_department: "财务法务部",
      after_department: "财务法务部",
      before_position: "财务主管",
      after_position: "财务主管",
      before_level: "P6",
      after_level: "P6",
      before_status: "resigning",
      after_status: "resigned",
      before_salary: None,
      after_salary: None,
      reason: "已完成交接及离职证明开具，正式办理离职归档",
      operator_id: 0,
      operator_name: "人事管理员",
      created_at: now,
    },
  ]

  for m in seeded_movements {
    self.insert_movement(m)
  }

  // Seed default celebration & contract alert settings
  let company = if self.default_company_name.trim().to_owned() == "" {
    "本公司"
  } else {
    self.default_company_name.trim().to_owned()
  }
  let default_cfg : CelebrationConfig = {
    company_name: company,
    group_dialog_id: 0,
    group_name: "",
    birthday_enabled: true,
    birthday_template: "祝 {department} 的 {name} 生日快乐！感谢你一直以来的专业付出，愿新的一岁平安顺遂、所行皆坦途！",
    anniversary_enabled: true,
    anniversary_template: "热烈祝贺 {department} 的 {name} 迎来入职 {years} 周年纪念日！感谢这 {years} 年的并肩同行，期待未来一起创造更多精彩！",
    contract_alert_enabled: true,
    contract_alert_days: [60, 30, 15],
    contract_alert_recipients: [],
    send_hour: 9,
  }
  self.save_celebration_config(default_cfg)

  // Seed 2 issued certificate records
  let tpl_emp = self.get_template("tpl_employment")
  let tpl_inc = self.get_template("tpl_income")
  match (tpl_emp, self.get_employee("emp_seed_01")) {
    (Some(t), Some(e)) => {
      let rec : CertificateRecord = {
        id: "cert_seed_01",
        cert_no: "CERT-2026-001",
        template_id: t.id,
        template_name: t.name,
        employee_id: e.id,
        employee_name: e.name,
        employee_no: e.employee_no,
        department_name: e.department_name,
        purpose: "办理因私签证申请",
        rendered_title: t.title,
        rendered_subtitle: t.subtitle,
        rendered_body: render_certificate_text(
          t.body_template,
          e,
          company_name=company,
          purpose="办理因私签证申请",
          issue_date=add_days_ymd(today, -12),
          mask_id=false,
        ),
        rendered_footer: t.footer_note,
        company_name: company,
        issue_date: add_days_ymd(today, -12),
        issued_by: 0,
        issued_by_name: "人事管理员",
        created_at: now,
      }
      self.insert_certificate_record(rec)
    }
    _ => ()
  }
  match (tpl_inc, self.get_employee("emp_seed_03")) {
    (Some(t), Some(e)) => {
      let rec : CertificateRecord = {
        id: "cert_seed_02",
        cert_no: "CERT-2026-002",
        template_id: t.id,
        template_name: t.name,
        employee_id: e.id,
        employee_name: e.name,
        employee_no: e.employee_no,
        department_name: e.department_name,
        purpose: "银行个人住房按揭贷款审核",
        rendered_title: t.title,
        rendered_subtitle: t.subtitle,
        rendered_body: render_certificate_text(
          t.body_template,
          e,
          company_name=company,
          purpose="银行个人住房按揭贷款审核",
          issue_date=add_days_ymd(today, -5),
          mask_id=false,
        ),
        rendered_footer: t.footer_note,
        company_name: company,
        issue_date: add_days_ymd(today, -5),
        issued_by: 0,
        issued_by_name: "人事管理员",
        created_at: now,
      }
      self.insert_certificate_record(rec)
    }
    _ => ()
  }

  // Seed 2 historical reminder logs so audit log is richly populated out of the box
  let logs : Array[ReminderLog] = [
    {
      id: "log_seed_01",
      dedup_key: "seed:contract:emp_seed_02:30",
      kind: "contract_expiry",
      employee_id: "emp_seed_02",
      employee_name: "苏清妍",
      target_type: "user",
      target_id: 0,
      target_name: "HR 管理员",
      message: "【劳动合同到期预警】苏清妍（产品设计部 · 高级产品经理）合同将于近期到期，请及时沟通续签事宜。",
      status: "sent",
      sent_at: now,
    },
    {
      id: "log_seed_02",
      dedup_key: "seed:anniversary:emp_seed_01",
      kind: "anniversary",
      employee_id: "emp_seed_01",
      employee_name: "林致远",
      target_type: "group",
      target_id: 0,
      target_name: "全员文化祝福群（预览示例）",
      message: "热烈祝贺 研发中心 的 林致远 即将迎来入职 4 周年纪念日！感谢这 4 年的并肩同行！",
      status: "sent",
      sent_at: now,
    },
  ]
  for lg in logs {
    self.insert_reminder_log(lg)
  }
}

///|
/// Idempotent backfill on startup/upgrade:
/// Populates realistic reporting hierarchy, probation end dates, custom fields,
/// credentials, and pending self-service change requests for existing employees
/// whenever the new tables/fields are empty.
fn Store::ensure_v2_backfill(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let employees = self.list_employees()
  if employees.is_empty() {
    return
  }
  let today = today_iso_date()
  let now = @plugin_kit.now_iso()

  // 1. Backfill reporting hierarchy (`manager_id`) if none are set yet
  let mut any_manager_id = false
  let by_name : Map[String, String] = Map([])
  let by_id : Map[String, EmployeeRecord] = Map([])
  for e in employees {
    by_id[e.id] = e
    let n = e.name.trim().to_owned()
    if n != "" && !by_name.contains(n) {
      by_name[n] = e.id
    }
    if e.manager_id.trim().to_owned() != "" {
      any_manager_id = true
    }
  }
  if !any_manager_id {
    // Pick a clean root (prefer emp_seed_01 or first active employee)
    let root_id = if by_id.contains("emp_seed_01") {
      "emp_seed_01"
    } else {
      employees[0].id
    }
    let root_name = by_id[root_id].name
    for e in employees {
      if e.id == root_id {
        // Clear dangling external manager name on seed root so tree has a clear apex
        if e.id == "emp_seed_01" && e.manager_name == "陈总" {
          self.update_employee({ ..e, manager_id: "", manager_name: "" })
        }
        continue
      }
      // Match existing manager_name to another employee, or apply realistic hierarchy
      let (next_mid, next_mname) = match by_name.get(e.manager_name.trim().to_owned()) {
        Some(found_id) if found_id != e.id => (found_id, by_id[found_id].name)
        _ =>
          if e.id == "emp_seed_05" && by_id.contains("emp_seed_03") {
            ("emp_seed_03", by_id["emp_seed_03"].name)
          } else {
            (root_id, root_name)
          }
      }
      // Make sure emp_seed_05 reports to emp_seed_03 for 3-level hierarchy
      let (final_mid, final_mname) = if e.id == "emp_seed_05" &&
        by_id.contains("emp_seed_03") {
        ("emp_seed_03", by_id["emp_seed_03"].name)
      } else {
        (next_mid, next_mname)
      }
      self.update_employee({
        ..e,
        manager_id: final_mid,
        manager_name: final_mname,
      })
    }
  }

  // 2. Backfill `probation_end_date` for probation employees if missing
  let fresh_emps = self.list_employees()
  let mut prob_idx : Int32 = 0
  for e in fresh_emps {
    if e.status == "probation" && e.probation_end_date.trim().to_owned() == "" {
      let target_end = if e.id == "emp_seed_05" {
        add_days_ymd(today, 5)
      } else if e.id == "emp_seed_06" {
        add_days_ymd(today, 14)
      } else if e.regular_date.trim().to_owned() != "" {
        e.regular_date
      } else {
        add_days_ymd(today, 7 + prob_idx * 10)
      }
      prob_idx += 1
      self.update_employee({ ..e, probation_end_date: target_end })
    }
  }

  // 3. Backfill `custom_field_defs` if empty + populate default values on existing employees
  let existing_defs = self.list_custom_fields()
  if existing_defs.is_empty() {
    let default_defs : Array[CustomFieldDef] = [
      {
        id: "cf_seed_tshirt",
        field_key: "tshirt_size",
        label: "T恤尺码",
        field_type: "select",
        options_json: "[\"S\",\"M\",\"L\",\"XL\",\"XXL\"]",
        required: false,
        sort_order: 1,
        created_at: now,
        updated_at: now,
      },
      {
        id: "cf_seed_asset",
        field_key: "asset_no",
        label: "电脑资产号",
        field_type: "text",
        options_json: "[]",
        required: false,
        sort_order: 2,
        created_at: now,
        updated_at: now,
      },
      {
        id: "cf_seed_bank",
        field_key: "bank_name",
        label: "工资开户行",
        field_type: "select",
        options_json: "[\"招商银行\",\"中国工商银行\",\"中国建设银行\",\"中信银行\",\"浦发银行\"]",
        required: false,
        sort_order: 3,
        created_at: now,
        updated_at: now,
      },
    ]
    for d in default_defs {
      self.insert_custom_field(d)
    }
    let sizes = ["L", "S", "L", "M", "XL", "S", "L", "M"]
    let banks = [
      "招商银行",
      "招商银行",
      "中国工商银行",
      "招商银行",
      "中国建设银行",
      "招商银行",
      "中信银行",
      "浦发银行",
    ]
    let current_emps = self.list_employees()
    let mut i = 0
    for e in current_emps {
      let cur_map = parse_json_str_map(e.custom_fields_json)
      if cur_map.is_empty() {
        let m : Map[String, String] = Map([])
        m["tshirt_size"] = sizes[i % sizes.length()]
        m["asset_no"] = "NB-2025-0\{i + 1}"
        m["bank_name"] = banks[i % banks.length()]
        self.update_employee({
          ..e,
          custom_fields_json: str_map_to_json(m).stringify(),
        })
      }
      i += 1
    }
  }

  // 4. Backfill `employee_credentials` if empty
  let existing_creds = self.list_credentials()
  if existing_creds.is_empty() {
    let emps = self.list_employees()
    let pick = fn(prefer_id : String, idx : Int) -> EmployeeRecord? {
      for e in emps {
        if e.id == prefer_id {
          return Some(e)
        }
      }
      if idx < emps.length() {
        Some(emps[idx])
      } else if !emps.is_empty() {
        Some(emps[0])
      } else {
        None
      }
    }
    let seed_creds : Array[(String, Int, String, String, String, String, String, Int32, Int32, String)] = [
      (
        "emp_seed_01",
        0,
        "cred_seed_01",
        "id_card",
        "居民身份证",
        "330106199006152418",
        "上海市公安局徐汇分局",
        -1200,
        820,
        "长期有效核心证件留档",
      ),
      (
        "emp_seed_01",
        0,
        "cred_seed_02",
        "qualification",
        "信息系统项目管理师（高级）",
        "PM-2021-330188",
        "人力资源和社会保障部",
        -1070,
        22,
        "即将满 3 年复审有效期，请提前办理继续教育登记",
      ),
      (
        "emp_seed_02",
        1,
        "cred_seed_03",
        "health_cert",
        "从业人员预防性健康检查合格证",
        "HC-2025-88210",
        "上海市卫生健康委员会",
        -356,
        9,
        "距到期仅剩 9 天，请安排年度体检换证",
      ),
      (
        "emp_seed_03",
        2,
        "cred_seed_04",
        "special_op",
        "特种作业操作证（机房弱电维护）",
        "SO-2023-66421",
        "应急管理部门",
        -1098,
        -3,
        "已逾期 3 天，请尽快完成复审换证",
      ),
      (
        "emp_seed_04",
        3,
        "cred_seed_05",
        "id_card",
        "居民身份证",
        "320102199501103324",
        "南京市公安局玄武分局",
        -3610,
        42,
        "10 年期身份证将于 42 天后到期，请提醒提前换领",
      ),
    ]
    for item in seed_creds {
      let (prefer_id, idx, cid, ctype, cname, cno, auth, issue_off, exp_off, notes) = item
      if pick(prefer_id, idx) is Some(emp) {
        self.insert_credential({
          id: cid,
          employee_id: emp.id,
          credential_type: ctype,
          credential_name: cname,
          credential_no: cno,
          issuing_authority: auth,
          issue_date: add_days_ymd(today, issue_off),
          expiry_date: add_days_ymd(today, exp_off),
          notes,
          created_at: now,
          updated_at: now,
        })
      }
    }
  }

  // 5. Backfill pending `profile_change_requests` if empty
  let existing_reqs = self.list_profile_change_requests()
  if existing_reqs.is_empty() {
    let emps = self.list_employees()
    let find_emp = fn(prefer_id : String, fallback_idx : Int) -> EmployeeRecord? {
      for e in emps {
        if e.id == prefer_id {
          return Some(e)
        }
      }
      if fallback_idx < emps.length() {
        Some(emps[fallback_idx])
      } else {
        None
      }
    }
    if find_emp("emp_seed_03", 0) is Some(e1) {
      let before1 : Map[String, String] = Map([])
      before1["workLocation"] = e1.work_location
      before1["emergencyContactName"] = e1.emergency_contact_name
      before1["emergencyContactPhone"] = e1.emergency_contact_phone
      before1["cf:tshirt_size"] = parse_json_str_map(e1.custom_fields_json)
        .get("tshirt_size")
        .unwrap_or("L")
      let changes1 : Map[String, String] = Map([])
      changes1["workLocation"] = "上海总部 · A座15F 架构区"
      changes1["emergencyContactName"] = "陈女士（配偶）"
      changes1["emergencyContactPhone"] = "13900139888"
      changes1["cf:tshirt_size"] = "XL"
      self.insert_profile_change_request({
        id: "pcr_seed_01",
        employee_id: e1.id,
        employee_no: e1.employee_no,
        employee_name: e1.name,
        department_name: e1.department_name,
        submitted_by: e1.userid,
        submitted_by_name: e1.name,
        changes_json: str_map_to_json(changes1).stringify(),
        before_json: str_map_to_json(before1).stringify(),
        reason: "搬迁新工位并更新紧急联系人手机号及文化衫尺码",
        status: "pending",
        reviewer_id: 0,
        reviewer_name: "",
        review_note: "",
        reviewed_at: "",
        created_at: now,
      })
    }
    if find_emp("emp_seed_05", 1) is Some(e2) {
      let before2 : Map[String, String] = Map([])
      before2["phone"] = e2.phone
      before2["school"] = e2.school
      before2["major"] = e2.major
      before2["cf:bank_name"] = parse_json_str_map(e2.custom_fields_json)
        .get("bank_name")
        .unwrap_or("中国建设银行")
      let changes2 : Map[String, String] = Map([])
      changes2["phone"] = "13800138905"
      changes2["school"] = "华中科技大学（软件学院）"
      changes2["major"] = "软件工程与分布式系统"
      changes2["cf:bank_name"] = "招商银行"
      self.insert_profile_change_request({
        id: "pcr_seed_02",
        employee_id: e2.id,
        employee_no: e2.employee_no,
        employee_name: e2.name,
        department_name: e2.department_name,
        submitted_by: e2.userid,
        submitted_by_name: e2.name,
        changes_json: str_map_to_json(changes2).stringify(),
        before_json: str_map_to_json(before2).stringify(),
        reason: "更换工作手机号并完善毕业院系与工资卡开户行信息",
        status: "pending",
        reviewer_id: 0,
        reviewer_name: "",
        review_note: "",
        reviewed_at: "",
        created_at: now,
      })
    }
  }
}

///|
fn read_employee_row(stmt : @sqlite3.Statement) -> EmployeeRecord {
  {
    id: col_str(stmt, 0),
    userid: col_int(stmt, 1),
    employee_no: col_str(stmt, 2),
    name: col_str(stmt, 3),
    english_name: col_str(stmt, 4),
    avatar: col_str(stmt, 5),
    gender: col_str(stmt, 6),
    phone: col_str(stmt, 7),
    email: col_str(stmt, 8),
    department_id: col_int(stmt, 9),
    department_name: col_str(stmt, 10),
    position: col_str(stmt, 11),
    job_level: col_str(stmt, 12),
    manager_id: col_str(stmt, 13),
    manager_userid: col_int(stmt, 14),
    manager_name: col_str(stmt, 15),
    employment_type: col_str(stmt, 16),
    status: col_str(stmt, 17),
    hire_date: col_str(stmt, 18),
    probation_end_date: col_str(stmt, 19),
    regular_date: col_str(stmt, 20),
    resign_date: col_str(stmt, 21),
    contract_start_date: col_str(stmt, 22),
    contract_end_date: col_str(stmt, 23),
    contract_type: col_str(stmt, 24),
    contract_count: col_int(stmt, 25),
    birthday: col_str(stmt, 26),
    education: col_str(stmt, 27),
    school: col_str(stmt, 28),
    major: col_str(stmt, 29),
    id_card_type: col_str(stmt, 30),
    id_card_no: col_str(stmt, 31),
    emergency_contact_name: col_str(stmt, 32),
    emergency_contact_relation: col_str(stmt, 33),
    emergency_contact_phone: col_str(stmt, 34),
    work_location: col_str(stmt, 35),
    monthly_salary: col_double(stmt, 36),
    custom_fields_json: col_str(stmt, 37),
    notes: col_str(stmt, 38),
    created_by: col_int(stmt, 39),
    created_at: col_str(stmt, 40),
    updated_at: col_str(stmt, 41),
  }
}

///|
const EMP_SELECT_COLS : String =
  "id, userid, employee_no, name, english_name, avatar, gender, phone, email, department_id, department_name, position, job_level, manager_id, manager_userid, manager_name, employment_type, status, hire_date, probation_end_date, regular_date, resign_date, contract_start_date, contract_end_date, contract_type, contract_count, birthday, education, school, major, id_card_type, id_card_no, emergency_contact_name, emergency_contact_relation, emergency_contact_phone, work_location, monthly_salary, custom_fields_json, notes, created_by, created_at, updated_at"

///|
pub fn Store::insert_employee(
  self : Store,
  e : EmployeeRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let sql = "INSERT INTO employees (" +
    EMP_SELECT_COLS +
    ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,?28,?29,?30,?31,?32,?33,?34,?35,?36,?37,?38,?39,?40,?41,?42)"
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, e.id)
  bind_int(stmt, 2, e.userid)
  bind_str(stmt, 3, e.employee_no)
  bind_str(stmt, 4, e.name)
  bind_str(stmt, 5, e.english_name)
  bind_str(stmt, 6, e.avatar)
  bind_str(stmt, 7, e.gender)
  bind_str(stmt, 8, e.phone)
  bind_str(stmt, 9, e.email)
  bind_int(stmt, 10, e.department_id)
  bind_str(stmt, 11, e.department_name)
  bind_str(stmt, 12, e.position)
  bind_str(stmt, 13, e.job_level)
  bind_str(stmt, 14, e.manager_id)
  bind_int(stmt, 15, e.manager_userid)
  bind_str(stmt, 16, e.manager_name)
  bind_str(stmt, 17, e.employment_type)
  bind_str(stmt, 18, e.status)
  bind_str(stmt, 19, e.hire_date)
  bind_str(stmt, 20, e.probation_end_date)
  bind_str(stmt, 21, e.regular_date)
  bind_str(stmt, 22, e.resign_date)
  bind_str(stmt, 23, e.contract_start_date)
  bind_str(stmt, 24, e.contract_end_date)
  bind_str(stmt, 25, e.contract_type)
  bind_int(stmt, 26, e.contract_count)
  bind_str(stmt, 27, e.birthday)
  bind_str(stmt, 28, e.education)
  bind_str(stmt, 29, e.school)
  bind_str(stmt, 30, e.major)
  bind_str(stmt, 31, e.id_card_type)
  bind_str(stmt, 32, e.id_card_no)
  bind_str(stmt, 33, e.emergency_contact_name)
  bind_str(stmt, 34, e.emergency_contact_relation)
  bind_str(stmt, 35, e.emergency_contact_phone)
  bind_str(stmt, 36, e.work_location)
  bind_double(stmt, 37, e.monthly_salary)
  bind_str(
    stmt,
    38,
    if e.custom_fields_json == "" { "{}" } else { e.custom_fields_json },
  )
  bind_str(stmt, 39, e.notes)
  bind_int(stmt, 40, e.created_by)
  bind_str(stmt, 41, e.created_at)
  bind_str(stmt, 42, e.updated_at)
  try {
    let _ = stmt.step()
  } catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Insert employee failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::update_employee(
  self : Store,
  e : EmployeeRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let sql =
    #|UPDATE employees SET
    #|  userid=?2, employee_no=?3, name=?4, english_name=?5, avatar=?6, gender=?7,
    #|  phone=?8, email=?9, department_id=?10, department_name=?11, position=?12, job_level=?13,
    #|  manager_id=?14, manager_userid=?15, manager_name=?16, employment_type=?17, status=?18,
    #|  hire_date=?19, probation_end_date=?20, regular_date=?21, resign_date=?22,
    #|  contract_start_date=?23, contract_end_date=?24, contract_type=?25, contract_count=?26,
    #|  birthday=?27, education=?28, school=?29, major=?30,
    #|  id_card_type=?31, id_card_no=?32,
    #|  emergency_contact_name=?33, emergency_contact_relation=?34, emergency_contact_phone=?35,
    #|  work_location=?36, monthly_salary=?37, custom_fields_json=?38, notes=?39, updated_at=?40
    #|WHERE id=?1
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, e.id)
  bind_int(stmt, 2, e.userid)
  bind_str(stmt, 3, e.employee_no)
  bind_str(stmt, 4, e.name)
  bind_str(stmt, 5, e.english_name)
  bind_str(stmt, 6, e.avatar)
  bind_str(stmt, 7, e.gender)
  bind_str(stmt, 8, e.phone)
  bind_str(stmt, 9, e.email)
  bind_int(stmt, 10, e.department_id)
  bind_str(stmt, 11, e.department_name)
  bind_str(stmt, 12, e.position)
  bind_str(stmt, 13, e.job_level)
  bind_str(stmt, 14, e.manager_id)
  bind_int(stmt, 15, e.manager_userid)
  bind_str(stmt, 16, e.manager_name)
  bind_str(stmt, 17, e.employment_type)
  bind_str(stmt, 18, e.status)
  bind_str(stmt, 19, e.hire_date)
  bind_str(stmt, 20, e.probation_end_date)
  bind_str(stmt, 21, e.regular_date)
  bind_str(stmt, 22, e.resign_date)
  bind_str(stmt, 23, e.contract_start_date)
  bind_str(stmt, 24, e.contract_end_date)
  bind_str(stmt, 25, e.contract_type)
  bind_int(stmt, 26, e.contract_count)
  bind_str(stmt, 27, e.birthday)
  bind_str(stmt, 28, e.education)
  bind_str(stmt, 29, e.school)
  bind_str(stmt, 30, e.major)
  bind_str(stmt, 31, e.id_card_type)
  bind_str(stmt, 32, e.id_card_no)
  bind_str(stmt, 33, e.emergency_contact_name)
  bind_str(stmt, 34, e.emergency_contact_relation)
  bind_str(stmt, 35, e.emergency_contact_phone)
  bind_str(stmt, 36, e.work_location)
  bind_double(stmt, 37, e.monthly_salary)
  bind_str(
    stmt,
    38,
    if e.custom_fields_json == "" { "{}" } else { e.custom_fields_json },
  )
  bind_str(stmt, 39, e.notes)
  bind_str(stmt, 40, e.updated_at)
  try {
    let _ = stmt.step()
  } catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Update employee failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::delete_employee(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let exists = self.get_employee(id) is Some(_)
  if !exists {
    return false
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM employees WHERE id = ?1")
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Delete employee failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  true
}

///|
pub fn Store::get_employee(
  self : Store,
  id : String,
) -> EmployeeRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT " + EMP_SELECT_COLS + " FROM employees WHERE id = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, id)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_employee_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::get_employee_by_userid(
  self : Store,
  userid : Int32,
) -> EmployeeRecord? raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT " + EMP_SELECT_COLS + " FROM employees WHERE userid = ?1 LIMIT 1",
  )
  bind_int(stmt, 1, userid)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_employee_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::get_employee_by_email_unlinked(
  self : Store,
  email : String,
) -> EmployeeRecord? raise @plugin_kit.ApiFail {
  let e = email.trim().to_owned().to_lower()
  if e == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT " +
    EMP_SELECT_COLS +
    " FROM employees WHERE userid = 0 AND LOWER(email) = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, e)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_employee_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::get_employee_by_no(
  self : Store,
  employee_no : String,
) -> EmployeeRecord? raise @plugin_kit.ApiFail {
  let no = employee_no.trim().to_owned()
  if no == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT " +
    EMP_SELECT_COLS +
    " FROM employees WHERE employee_no = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, no)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_employee_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::get_employee_by_phone(
  self : Store,
  phone : String,
) -> EmployeeRecord? raise @plugin_kit.ApiFail {
  let p = phone.trim().to_owned()
  if p == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT " + EMP_SELECT_COLS + " FROM employees WHERE phone = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, p)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_employee_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::get_employee_by_name(
  self : Store,
  name : String,
) -> EmployeeRecord? raise @plugin_kit.ApiFail {
  let n = name.trim().to_owned()
  if n == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT " + EMP_SELECT_COLS + " FROM employees WHERE name = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, n)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_employee_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::list_employees(
  self : Store,
) -> Array[EmployeeRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT " +
    EMP_SELECT_COLS +
    " FROM employees ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'probation' THEN 1 WHEN 'resigning' THEN 2 ELSE 3 END, employee_no ASC, created_at DESC",
  )
  let out : Array[EmployeeRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_employee_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::next_employee_no(self : Store) -> String raise @plugin_kit.ApiFail {
  let today = today_iso_date()
  let year = today[:4].to_owned()
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM employees")
  let mut count : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    count = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  let seq = count + 1
  let seq_str = if seq < 10 {
    "00\{seq}"
  } else if seq < 100 {
    "0\{seq}"
  } else {
    seq.to_string()
  }
  "EMP-\{year}-\{seq_str}"
}

///|
/// Attachments CRUD
pub fn Store::insert_attachment(
  self : Store,
  a : AttachmentRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO employee_attachments (id, employee_id, category, filename, stored_name, mime, size_bytes, uploaded_by, uploaded_by_name, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
  )
  bind_str(stmt, 1, a.id)
  bind_str(stmt, 2, a.employee_id)
  bind_str(stmt, 3, a.category)
  bind_str(stmt, 4, a.filename)
  bind_str(stmt, 5, a.stored_name)
  bind_str(stmt, 6, a.mime)
  bind_int(stmt, 7, a.size_bytes)
  bind_int(stmt, 8, a.uploaded_by)
  bind_str(stmt, 9, a.uploaded_by_name)
  bind_str(stmt, 10, a.created_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Insert attachment failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::list_attachments(
  self : Store,
  employee_id : String,
) -> Array[AttachmentRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, employee_id, category, filename, stored_name, mime, size_bytes, uploaded_by, uploaded_by_name, created_at FROM employee_attachments WHERE employee_id = ?1 ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, employee_id)
  let out : Array[AttachmentRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      employee_id: col_str(stmt, 1),
      category: col_str(stmt, 2),
      filename: col_str(stmt, 3),
      stored_name: col_str(stmt, 4),
      mime: col_str(stmt, 5),
      size_bytes: col_int(stmt, 6),
      uploaded_by: col_int(stmt, 7),
      uploaded_by_name: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_attachment(
  self : Store,
  id : String,
) -> AttachmentRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, employee_id, category, filename, stored_name, mime, size_bytes, uploaded_by, uploaded_by_name, created_at FROM employee_attachments WHERE id = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, id)
  let res = if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      employee_id: col_str(stmt, 1),
      category: col_str(stmt, 2),
      filename: col_str(stmt, 3),
      stored_name: col_str(stmt, 4),
      mime: col_str(stmt, 5),
      size_bytes: col_int(stmt, 6),
      uploaded_by: col_int(stmt, 7),
      uploaded_by_name: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
    })
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::delete_attachment(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM employee_attachments WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  true
}

///|
/// Movements CRUD
pub fn Store::insert_movement(
  self : Store,
  m : MovementRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO movements (id, employee_id, employee_no, employee_name, movement_type, effective_date, before_department, after_department, before_position, after_position, before_level, after_level, before_status, after_status, before_salary, after_salary, reason, operator_id, operator_name, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)",
  )
  bind_str(stmt, 1, m.id)
  bind_str(stmt, 2, m.employee_id)
  bind_str(stmt, 3, m.employee_no)
  bind_str(stmt, 4, m.employee_name)
  bind_str(stmt, 5, m.movement_type)
  bind_str(stmt, 6, m.effective_date)
  bind_str(stmt, 7, m.before_department)
  bind_str(stmt, 8, m.after_department)
  bind_str(stmt, 9, m.before_position)
  bind_str(stmt, 10, m.after_position)
  bind_str(stmt, 11, m.before_level)
  bind_str(stmt, 12, m.after_level)
  bind_str(stmt, 13, m.before_status)
  bind_str(stmt, 14, m.after_status)
  bind_opt_double(stmt, 15, m.before_salary)
  bind_opt_double(stmt, 16, m.after_salary)
  bind_str(stmt, 17, m.reason)
  bind_int(stmt, 18, m.operator_id)
  bind_str(stmt, 19, m.operator_name)
  bind_str(stmt, 20, m.created_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Insert movement failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
fn read_movement_row(stmt : @sqlite3.Statement) -> MovementRecord {
  {
    id: col_str(stmt, 0),
    employee_id: col_str(stmt, 1),
    employee_no: col_str(stmt, 2),
    employee_name: col_str(stmt, 3),
    movement_type: col_str(stmt, 4),
    effective_date: col_str(stmt, 5),
    before_department: col_str(stmt, 6),
    after_department: col_str(stmt, 7),
    before_position: col_str(stmt, 8),
    after_position: col_str(stmt, 9),
    before_level: col_str(stmt, 10),
    after_level: col_str(stmt, 11),
    before_status: col_str(stmt, 12),
    after_status: col_str(stmt, 13),
    before_salary: col_opt_double(stmt, 14),
    after_salary: col_opt_double(stmt, 15),
    reason: col_str(stmt, 16),
    operator_id: col_int(stmt, 17),
    operator_name: col_str(stmt, 18),
    created_at: col_str(stmt, 19),
  }
}

///|
pub fn Store::list_movements(
  self : Store,
  employee_id~ : String = "",
) -> Array[MovementRecord] raise @plugin_kit.ApiFail {
  let sql = if employee_id != "" {
    "SELECT id, employee_id, employee_no, employee_name, movement_type, effective_date, before_department, after_department, before_position, after_position, before_level, after_level, before_status, after_status, before_salary, after_salary, reason, operator_id, operator_name, created_at FROM movements WHERE employee_id = ?1 ORDER BY effective_date DESC, created_at DESC"
  } else {
    "SELECT id, employee_id, employee_no, employee_name, movement_type, effective_date, before_department, after_department, before_position, after_position, before_level, after_level, before_status, after_status, before_salary, after_salary, reason, operator_id, operator_name, created_at FROM movements ORDER BY effective_date DESC, created_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if employee_id != "" {
    bind_str(stmt, 1, employee_id)
  }
  let out : Array[MovementRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_movement_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::delete_movement(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "DELETE FROM movements WHERE id = ?1")
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  true
}

///|
/// Certificate Templates CRUD
pub fn Store::insert_template(
  self : Store,
  t : CertificateTemplate,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO certificate_templates (id, code, name, title, subtitle, body_template, footer_note, is_builtin, sort_order, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
  )
  bind_str(stmt, 1, t.id)
  bind_str(stmt, 2, t.code)
  bind_str(stmt, 3, t.name)
  bind_str(stmt, 4, t.title)
  bind_str(stmt, 5, t.subtitle)
  bind_str(stmt, 6, t.body_template)
  bind_str(stmt, 7, t.footer_note)
  bind_bool(stmt, 8, t.is_builtin)
  bind_int(stmt, 9, t.sort_order)
  bind_int(stmt, 10, t.created_by)
  bind_str(stmt, 11, t.created_at)
  bind_str(stmt, 12, t.updated_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Insert template failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::update_template(
  self : Store,
  t : CertificateTemplate,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE certificate_templates SET name=?2, title=?3, subtitle=?4, body_template=?5, footer_note=?6, sort_order=?7, updated_at=?8 WHERE id=?1",
  )
  bind_str(stmt, 1, t.id)
  bind_str(stmt, 2, t.name)
  bind_str(stmt, 3, t.title)
  bind_str(stmt, 4, t.subtitle)
  bind_str(stmt, 5, t.body_template)
  bind_str(stmt, 6, t.footer_note)
  bind_int(stmt, 7, t.sort_order)
  bind_str(stmt, 8, t.updated_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Update template failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::list_templates(
  self : Store,
) -> Array[CertificateTemplate] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, title, subtitle, body_template, footer_note, is_builtin, sort_order, created_by, created_at, updated_at FROM certificate_templates ORDER BY sort_order ASC, created_at ASC",
  )
  let out : Array[CertificateTemplate] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      title: col_str(stmt, 3),
      subtitle: col_str(stmt, 4),
      body_template: col_str(stmt, 5),
      footer_note: col_str(stmt, 6),
      is_builtin: col_int(stmt, 7) != 0,
      sort_order: col_int(stmt, 8),
      created_by: col_int(stmt, 9),
      created_at: col_str(stmt, 10),
      updated_at: col_str(stmt, 11),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_template(
  self : Store,
  id : String,
) -> CertificateTemplate? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, title, subtitle, body_template, footer_note, is_builtin, sort_order, created_by, created_at, updated_at FROM certificate_templates WHERE id = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, id)
  let res = if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      title: col_str(stmt, 3),
      subtitle: col_str(stmt, 4),
      body_template: col_str(stmt, 5),
      footer_note: col_str(stmt, 6),
      is_builtin: col_int(stmt, 7) != 0,
      sort_order: col_int(stmt, 8),
      created_by: col_int(stmt, 9),
      created_at: col_str(stmt, 10),
      updated_at: col_str(stmt, 11),
    })
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::delete_template(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM certificate_templates WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  true
}

///|
/// Certificate Records CRUD
pub fn Store::insert_certificate_record(
  self : Store,
  r : CertificateRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO certificate_records (id, cert_no, template_id, template_name, employee_id, employee_name, employee_no, department_name, purpose, rendered_title, rendered_subtitle, rendered_body, rendered_footer, company_name, issue_date, issued_by, issued_by_name, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)",
  )
  bind_str(stmt, 1, r.id)
  bind_str(stmt, 2, r.cert_no)
  bind_str(stmt, 3, r.template_id)
  bind_str(stmt, 4, r.template_name)
  bind_str(stmt, 5, r.employee_id)
  bind_str(stmt, 6, r.employee_name)
  bind_str(stmt, 7, r.employee_no)
  bind_str(stmt, 8, r.department_name)
  bind_str(stmt, 9, r.purpose)
  bind_str(stmt, 10, r.rendered_title)
  bind_str(stmt, 11, r.rendered_subtitle)
  bind_str(stmt, 12, r.rendered_body)
  bind_str(stmt, 13, r.rendered_footer)
  bind_str(stmt, 14, r.company_name)
  bind_str(stmt, 15, r.issue_date)
  bind_int(stmt, 16, r.issued_by)
  bind_str(stmt, 17, r.issued_by_name)
  bind_str(stmt, 18, r.created_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Insert certificate record failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::list_certificate_records(
  self : Store,
  employee_id~ : String = "",
) -> Array[CertificateRecord] raise @plugin_kit.ApiFail {
  let sql = if employee_id != "" {
    "SELECT id, cert_no, template_id, template_name, employee_id, employee_name, employee_no, department_name, purpose, rendered_title, rendered_subtitle, rendered_body, rendered_footer, company_name, issue_date, issued_by, issued_by_name, created_at FROM certificate_records WHERE employee_id = ?1 ORDER BY created_at DESC"
  } else {
    "SELECT id, cert_no, template_id, template_name, employee_id, employee_name, employee_no, department_name, purpose, rendered_title, rendered_subtitle, rendered_body, rendered_footer, company_name, issue_date, issued_by, issued_by_name, created_at FROM certificate_records ORDER BY created_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if employee_id != "" {
    bind_str(stmt, 1, employee_id)
  }
  let out : Array[CertificateRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      cert_no: col_str(stmt, 1),
      template_id: col_str(stmt, 2),
      template_name: col_str(stmt, 3),
      employee_id: col_str(stmt, 4),
      employee_name: col_str(stmt, 5),
      employee_no: col_str(stmt, 6),
      department_name: col_str(stmt, 7),
      purpose: col_str(stmt, 8),
      rendered_title: col_str(stmt, 9),
      rendered_subtitle: col_str(stmt, 10),
      rendered_body: col_str(stmt, 11),
      rendered_footer: col_str(stmt, 12),
      company_name: col_str(stmt, 13),
      issue_date: col_str(stmt, 14),
      issued_by: col_int(stmt, 15),
      issued_by_name: col_str(stmt, 16),
      created_at: col_str(stmt, 17),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::delete_certificate_record(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM certificate_records WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  true
}

///|
pub fn Store::next_cert_no(self : Store) -> String raise @plugin_kit.ApiFail {
  let today = today_iso_date()
  let compact = replace_all_str(today, "-", "")
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM certificate_records")
  let mut count : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    count = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  let seq = count + 1
  let seq_str = if seq < 10 {
    "00\{seq}"
  } else if seq < 100 {
    "0\{seq}"
  } else {
    seq.to_string()
  }
  "CERT-\{compact}-\{seq_str}"
}

///|
/// Reminder Logs CRUD
pub fn Store::has_reminder_dedup(
  self : Store,
  dedup_key : String,
) -> Bool raise @plugin_kit.ApiFail {
  if dedup_key == "" {
    return false
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM reminder_logs WHERE dedup_key = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, dedup_key)
  let found = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::insert_reminder_log(
  self : Store,
  log : ReminderLog,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO reminder_logs (id, dedup_key, kind, employee_id, employee_name, target_type, target_id, target_name, message, status, sent_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
  )
  bind_str(stmt, 1, log.id)
  bind_str(stmt, 2, log.dedup_key)
  bind_str(stmt, 3, log.kind)
  bind_str(stmt, 4, log.employee_id)
  bind_str(stmt, 5, log.employee_name)
  bind_str(stmt, 6, log.target_type)
  bind_int(stmt, 7, log.target_id)
  bind_str(stmt, 8, log.target_name)
  bind_str(stmt, 9, log.message)
  bind_str(stmt, 10, log.status)
  bind_str(stmt, 11, log.sent_at)
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::list_reminder_logs(
  self : Store,
  limit~ : Int32 = 50,
) -> Array[ReminderLog] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, dedup_key, kind, employee_id, employee_name, target_type, target_id, target_name, message, status, sent_at FROM reminder_logs ORDER BY sent_at DESC LIMIT ?1",
  )
  bind_int(stmt, 1, limit)
  let out : Array[ReminderLog] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      dedup_key: col_str(stmt, 1),
      kind: col_str(stmt, 2),
      employee_id: col_str(stmt, 3),
      employee_name: col_str(stmt, 4),
      target_type: col_str(stmt, 5),
      target_id: col_int(stmt, 6),
      target_name: col_str(stmt, 7),
      message: col_str(stmt, 8),
      status: col_str(stmt, 9),
      sent_at: col_str(stmt, 10),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Settings KV helpers
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM settings WHERE key = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, key)
  let res = if (stmt.step() catch { _ => false }) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  bind_str(stmt, 3, @plugin_kit.now_iso())
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::get_celebration_config(
  self : Store,
) -> CelebrationConfig raise @plugin_kit.ApiFail {
  let default_company = if self.default_company_name.trim().to_owned() == "" {
    "本公司"
  } else {
    self.default_company_name.trim().to_owned()
  }
  let fallback : CelebrationConfig = {
    company_name: default_company,
    group_dialog_id: 0,
    group_name: "",
    birthday_enabled: true,
    birthday_template: "祝 {department} 的 {name} 生日快乐！感谢你一直以来的专业付出，愿新的一岁平安顺遂、所行皆坦途！",
    anniversary_enabled: true,
    anniversary_template: "热烈祝贺 {department} 的 {name} 迎来入职 {years} 周年纪念日！感谢这 {years} 年的并肩同行，期待未来一起创造更多精彩！",
    contract_alert_enabled: true,
    contract_alert_days: [60, 30, 15],
    contract_alert_recipients: [],
    send_hour: 9,
  }
  match self.get_setting("celebration_config") {
    None => fallback
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return fallback }
      match parsed {
        Object(m) => {
          let days = json_int_array(m, "contractAlertDays")
          {
            company_name: {
              let c = json_str(m, "companyName", default_company).trim().to_owned()
              if c == "" { default_company } else { c }
            },
            group_dialog_id: json_int(m, "groupDialogId", 0),
            group_name: json_str(m, "groupName", ""),
            birthday_enabled: json_bool(m, "birthdayEnabled", true),
            birthday_template: json_str(
              m,
              "birthdayTemplate",
              fallback.birthday_template,
            ),
            anniversary_enabled: json_bool(m, "anniversaryEnabled", true),
            anniversary_template: json_str(
              m,
              "anniversaryTemplate",
              fallback.anniversary_template,
            ),
            contract_alert_enabled: json_bool(m, "contractAlertEnabled", true),
            contract_alert_days: if days.is_empty() {
              [60, 30, 15]
            } else {
              days
            },
            contract_alert_recipients: json_int_array(
              m,
              "contractAlertRecipients",
            ),
            send_hour: json_int(m, "sendHour", 9),
          }
        }
        _ => fallback
      }
    }
  }
}

///|
pub fn Store::save_celebration_config(
  self : Store,
  cfg : CelebrationConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_setting("celebration_config", cfg.to_json().stringify())
}

///|
pub fn Store::get_bot_config(
  self : Store,
) -> BotConfig raise @plugin_kit.ApiFail {
  let fallback : BotConfig = { userid: None, token: "", name: DEFAULT_BOT_NAME }
  match self.get_setting("bot_config") {
    None => fallback
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return fallback }
      match parsed {
        Object(m) => {
          let uid = json_int(m, "userid", 0)
          {
            userid: if uid > 0 { Some(uid) } else { None },
            token: json_str(m, "token", ""),
            name: json_str(m, "name", DEFAULT_BOT_NAME),
          }
        }
        _ => fallback
      }
    }
  }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = match cfg.userid {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["token"] = Json::string(cfg.token)
  obj["name"] = Json::string(cfg.name)
  self.set_setting("bot_config", Json::object(obj).stringify())
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let existing = self.get_known_admin_ids()
  if existing.contains(userid) {
    return
  }
  existing.push(userid)
  let arr = Json::array(existing.map(id => Json::number(id.to_double())))
  self.set_setting("known_admins", arr.stringify())
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  match self.get_setting("known_admins") {
    None => []
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return [] }
      match parsed {
        Array(arr) => {
          let out : Array[Int32] = []
          for item in arr {
            match item {
              Number(n, ..) => {
                let id = n.to_int()
                if id > 0 && !out.contains(id) {
                  out.push(id)
                }
              }
              _ => ()
            }
          }
          out
        }
        _ => []
      }
    }
  }
}

///|
/// Profile Change Requests CRUD (Self-Service Profile Updates)
fn read_pcr_row(stmt : @sqlite3.Statement) -> ProfileChangeRequest {
  {
    id: col_str(stmt, 0),
    employee_id: col_str(stmt, 1),
    employee_no: col_str(stmt, 2),
    employee_name: col_str(stmt, 3),
    department_name: col_str(stmt, 4),
    submitted_by: col_int(stmt, 5),
    submitted_by_name: col_str(stmt, 6),
    changes_json: col_str(stmt, 7),
    before_json: col_str(stmt, 8),
    reason: col_str(stmt, 9),
    status: col_str(stmt, 10),
    reviewer_id: col_int(stmt, 11),
    reviewer_name: col_str(stmt, 12),
    review_note: col_str(stmt, 13),
    reviewed_at: col_str(stmt, 14),
    created_at: col_str(stmt, 15),
  }
}

///|
pub fn Store::insert_profile_change_request(
  self : Store,
  r : ProfileChangeRequest,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO profile_change_requests (id, employee_id, employee_no, employee_name, department_name, submitted_by, submitted_by_name, changes_json, before_json, reason, status, reviewer_id, reviewer_name, review_note, reviewed_at, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)",
  )
  bind_str(stmt, 1, r.id)
  bind_str(stmt, 2, r.employee_id)
  bind_str(stmt, 3, r.employee_no)
  bind_str(stmt, 4, r.employee_name)
  bind_str(stmt, 5, r.department_name)
  bind_int(stmt, 6, r.submitted_by)
  bind_str(stmt, 7, r.submitted_by_name)
  bind_str(stmt, 8, r.changes_json)
  bind_str(stmt, 9, r.before_json)
  bind_str(stmt, 10, r.reason)
  bind_str(stmt, 11, r.status)
  bind_int(stmt, 12, r.reviewer_id)
  bind_str(stmt, 13, r.reviewer_name)
  bind_str(stmt, 14, r.review_note)
  bind_str(stmt, 15, r.reviewed_at)
  bind_str(stmt, 16, r.created_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Insert profile_change_request failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::get_profile_change_request(
  self : Store,
  id : String,
) -> ProfileChangeRequest? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, employee_id, employee_no, employee_name, department_name, submitted_by, submitted_by_name, changes_json, before_json, reason, status, reviewer_id, reviewer_name, review_note, reviewed_at, created_at FROM profile_change_requests WHERE id = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, id)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_pcr_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::list_profile_change_requests(
  self : Store,
  status~ : String = "",
  employee_id~ : String = "",
) -> Array[ProfileChangeRequest] raise @plugin_kit.ApiFail {
  let sql = if employee_id != "" && status != "" && status != "all" {
    "SELECT id, employee_id, employee_no, employee_name, department_name, submitted_by, submitted_by_name, changes_json, before_json, reason, status, reviewer_id, reviewer_name, review_note, reviewed_at, created_at FROM profile_change_requests WHERE employee_id = ?1 AND status = ?2 ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC"
  } else if employee_id != "" {
    "SELECT id, employee_id, employee_no, employee_name, department_name, submitted_by, submitted_by_name, changes_json, before_json, reason, status, reviewer_id, reviewer_name, review_note, reviewed_at, created_at FROM profile_change_requests WHERE employee_id = ?1 ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC"
  } else if status != "" && status != "all" {
    "SELECT id, employee_id, employee_no, employee_name, department_name, submitted_by, submitted_by_name, changes_json, before_json, reason, status, reviewer_id, reviewer_name, review_note, reviewed_at, created_at FROM profile_change_requests WHERE status = ?1 ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC"
  } else {
    "SELECT id, employee_id, employee_no, employee_name, department_name, submitted_by, submitted_by_name, changes_json, before_json, reason, status, reviewer_id, reviewer_name, review_note, reviewed_at, created_at FROM profile_change_requests ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if employee_id != "" && status != "" && status != "all" {
    bind_str(stmt, 1, employee_id)
    bind_str(stmt, 2, status)
  } else if employee_id != "" {
    bind_str(stmt, 1, employee_id)
  } else if status != "" && status != "all" {
    bind_str(stmt, 1, status)
  }
  let out : Array[ProfileChangeRequest] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_pcr_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::update_profile_change_request(
  self : Store,
  r : ProfileChangeRequest,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE profile_change_requests SET status=?2, reviewer_id=?3, reviewer_name=?4, review_note=?5, reviewed_at=?6 WHERE id=?1",
  )
  bind_str(stmt, 1, r.id)
  bind_str(stmt, 2, r.status)
  bind_int(stmt, 3, r.reviewer_id)
  bind_str(stmt, 4, r.reviewer_name)
  bind_str(stmt, 5, r.review_note)
  bind_str(stmt, 6, r.reviewed_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Update profile_change_request failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::count_pending_profile_change_requests(
  self : Store,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM profile_change_requests WHERE status = 'pending'",
  )
  let mut cnt : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    cnt = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  cnt
}

///|
/// Employee Credentials CRUD
fn read_credential_row(stmt : @sqlite3.Statement) -> EmployeeCredential {
  {
    id: col_str(stmt, 0),
    employee_id: col_str(stmt, 1),
    credential_type: col_str(stmt, 2),
    credential_name: col_str(stmt, 3),
    credential_no: col_str(stmt, 4),
    issuing_authority: col_str(stmt, 5),
    issue_date: col_str(stmt, 6),
    expiry_date: col_str(stmt, 7),
    notes: col_str(stmt, 8),
    created_at: col_str(stmt, 9),
    updated_at: col_str(stmt, 10),
  }
}

///|
pub fn Store::insert_credential(
  self : Store,
  c : EmployeeCredential,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO employee_credentials (id, employee_id, credential_type, credential_name, credential_no, issuing_authority, issue_date, expiry_date, notes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
  )
  bind_str(stmt, 1, c.id)
  bind_str(stmt, 2, c.employee_id)
  bind_str(stmt, 3, c.credential_type)
  bind_str(stmt, 4, c.credential_name)
  bind_str(stmt, 5, c.credential_no)
  bind_str(stmt, 6, c.issuing_authority)
  bind_str(stmt, 7, c.issue_date)
  bind_str(stmt, 8, c.expiry_date)
  bind_str(stmt, 9, c.notes)
  bind_str(stmt, 10, c.created_at)
  bind_str(stmt, 11, c.updated_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Insert credential failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::get_credential(
  self : Store,
  id : String,
) -> EmployeeCredential? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, employee_id, credential_type, credential_name, credential_no, issuing_authority, issue_date, expiry_date, notes, created_at, updated_at FROM employee_credentials WHERE id = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, id)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_credential_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::list_credentials(
  self : Store,
  employee_id~ : String = "",
) -> Array[EmployeeCredential] raise @plugin_kit.ApiFail {
  let sql = if employee_id != "" {
    "SELECT id, employee_id, credential_type, credential_name, credential_no, issuing_authority, issue_date, expiry_date, notes, created_at, updated_at FROM employee_credentials WHERE employee_id = ?1 ORDER BY CASE WHEN expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC"
  } else {
    "SELECT id, employee_id, credential_type, credential_name, credential_no, issuing_authority, issue_date, expiry_date, notes, created_at, updated_at FROM employee_credentials ORDER BY CASE WHEN expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if employee_id != "" {
    bind_str(stmt, 1, employee_id)
  }
  let out : Array[EmployeeCredential] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_credential_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::update_credential(
  self : Store,
  c : EmployeeCredential,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE employee_credentials SET credential_type=?2, credential_name=?3, credential_no=?4, issuing_authority=?5, issue_date=?6, expiry_date=?7, notes=?8, updated_at=?9 WHERE id=?1",
  )
  bind_str(stmt, 1, c.id)
  bind_str(stmt, 2, c.credential_type)
  bind_str(stmt, 3, c.credential_name)
  bind_str(stmt, 4, c.credential_no)
  bind_str(stmt, 5, c.issuing_authority)
  bind_str(stmt, 6, c.issue_date)
  bind_str(stmt, 7, c.expiry_date)
  bind_str(stmt, 8, c.notes)
  bind_str(stmt, 9, c.updated_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Update credential failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::delete_credential(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM employee_credentials WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  true
}

///|
/// Custom Field Definitions CRUD
fn read_custom_field_row(stmt : @sqlite3.Statement) -> CustomFieldDef {
  {
    id: col_str(stmt, 0),
    field_key: col_str(stmt, 1),
    label: col_str(stmt, 2),
    field_type: col_str(stmt, 3),
    options_json: col_str(stmt, 4),
    required: col_int(stmt, 5) != 0,
    sort_order: col_int(stmt, 6),
    created_at: col_str(stmt, 7),
    updated_at: col_str(stmt, 8),
  }
}

///|
pub fn Store::insert_custom_field(
  self : Store,
  f : CustomFieldDef,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO custom_field_defs (id, field_key, label, field_type, options_json, required, sort_order, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
  )
  bind_str(stmt, 1, f.id)
  bind_str(stmt, 2, f.field_key)
  bind_str(stmt, 3, f.label)
  bind_str(stmt, 4, f.field_type)
  bind_str(stmt, 5, f.options_json)
  bind_bool(stmt, 6, f.required)
  bind_int(stmt, 7, f.sort_order)
  bind_str(stmt, 8, f.created_at)
  bind_str(stmt, 9, f.updated_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Insert custom_field failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::get_custom_field(
  self : Store,
  id : String,
) -> CustomFieldDef? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, field_key, label, field_type, options_json, required, sort_order, created_at, updated_at FROM custom_field_defs WHERE id = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, id)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_custom_field_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::get_custom_field_by_key(
  self : Store,
  field_key : String,
) -> CustomFieldDef? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, field_key, label, field_type, options_json, required, sort_order, created_at, updated_at FROM custom_field_defs WHERE field_key = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, field_key)
  let res = if (stmt.step() catch { _ => false }) {
    Some(read_custom_field_row(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::list_custom_fields(
  self : Store,
) -> Array[CustomFieldDef] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, field_key, label, field_type, options_json, required, sort_order, created_at, updated_at FROM custom_field_defs ORDER BY sort_order ASC, created_at ASC",
  )
  let out : Array[CustomFieldDef] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_custom_field_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::update_custom_field(
  self : Store,
  f : CustomFieldDef,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE custom_field_defs SET label=?2, field_type=?3, options_json=?4, required=?5, sort_order=?6, updated_at=?7 WHERE id=?1",
  )
  bind_str(stmt, 1, f.id)
  bind_str(stmt, 2, f.label)
  bind_str(stmt, 3, f.field_type)
  bind_str(stmt, 4, f.options_json)
  bind_bool(stmt, 5, f.required)
  bind_int(stmt, 6, f.sort_order)
  bind_str(stmt, 7, f.updated_at)
  let _ = stmt.step() catch {
    err => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Update custom_field failed: \{@debug.to_string(err)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
}

///|
pub fn Store::delete_custom_field(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM custom_field_defs WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  true
}
