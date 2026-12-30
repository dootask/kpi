///|
/// SQLite WAL persistence layer for Staff Shift:
/// Schema initialization, query helpers, and realistic Chinese demo seed data.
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
  let ddl =
    #|CREATE TABLE IF NOT EXISTS app_kv (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS stores (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  site_type TEXT NOT NULL DEFAULT 'retail',
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  open_time TEXT NOT NULL DEFAULT '09:00',
    #|  close_time TEXT NOT NULL DEFAULT '22:00',
    #|  min_rest_hours INTEGER NOT NULL DEFAULT 11,
    #|  max_consecutive_hours INTEGER NOT NULL DEFAULT 10,
    #|  max_weekly_hours INTEGER NOT NULL DEFAULT 40,
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS employees (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL DEFAULT 0,
    #|  emp_code TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  store_id TEXT NOT NULL REFERENCES stores(id),
    #|  primary_position TEXT NOT NULL DEFAULT '收银',
    #|  department TEXT NOT NULL DEFAULT '',
    #|  phone_masked TEXT NOT NULL DEFAULT '',
    #|  employment_status TEXT NOT NULL DEFAULT 'active',
    #|  hired_at TEXT NOT NULL DEFAULT '',
    #|  resigned_at TEXT NOT NULL DEFAULT '',
    #|  max_weekly_hours INTEGER NOT NULL DEFAULT 40,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_employees_store ON employees(store_id);
    #|CREATE INDEX IF NOT EXISTS idx_employees_userid ON employees(userid);
    #|CREATE TABLE IF NOT EXISTS qualifications (
    #|  id TEXT PRIMARY KEY,
    #|  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    #|  position TEXT NOT NULL,
    #|  cert_code TEXT NOT NULL DEFAULT '',
    #|  issued_at TEXT NOT NULL DEFAULT '',
    #|  expires_at TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  notes TEXT NOT NULL DEFAULT ''
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_qual_emp ON qualifications(employee_id);
    #|CREATE TABLE IF NOT EXISTS availability (
    #|  id TEXT PRIMARY KEY,
    #|  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    #|  store_id TEXT NOT NULL REFERENCES stores(id),
    #|  day_of_week INTEGER NOT NULL DEFAULT 0,
    #|  specific_date TEXT NOT NULL DEFAULT '',
    #|  start_time TEXT NOT NULL DEFAULT '00:00',
    #|  end_time TEXT NOT NULL DEFAULT '23:59',
    #|  kind TEXT NOT NULL DEFAULT 'unavailable',
    #|  source_ref TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_avail_emp ON availability(employee_id);
    #|CREATE TABLE IF NOT EXISTS shift_templates (
    #|  id TEXT PRIMARY KEY,
    #|  store_id TEXT NOT NULL REFERENCES stores(id),
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  position TEXT NOT NULL DEFAULT '收银',
    #|  start_time TEXT NOT NULL,
    #|  end_time TEXT NOT NULL,
    #|  crosses_midnight INTEGER NOT NULL DEFAULT 0,
    #|  break_minutes INTEGER NOT NULL DEFAULT 60,
    #|  color TEXT NOT NULL DEFAULT '#2F7AE5',
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_tpl_store ON shift_templates(store_id);
    #|CREATE TABLE IF NOT EXISTS coverage_rules (
    #|  id TEXT PRIMARY KEY,
    #|  store_id TEXT NOT NULL REFERENCES stores(id),
    #|  position TEXT NOT NULL,
    #|  shift_template_id TEXT NOT NULL REFERENCES shift_templates(id),
    #|  day_mask TEXT NOT NULL DEFAULT '1,2,3,4,5,6,7',
    #|  required_count INTEGER NOT NULL DEFAULT 1,
    #|  min_rest_hours INTEGER NOT NULL DEFAULT 11,
    #|  max_consecutive_hours INTEGER NOT NULL DEFAULT 10,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_cov_store ON coverage_rules(store_id);
    #|CREATE TABLE IF NOT EXISTS rosters (
    #|  id TEXT PRIMARY KEY,
    #|  store_id TEXT NOT NULL REFERENCES stores(id),
    #|  week_start TEXT NOT NULL,
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  parent_roster_id TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  gap_confirmed INTEGER NOT NULL DEFAULT 0,
    #|  gap_confirm_reason TEXT NOT NULL DEFAULT '',
    #|  published_by INTEGER NOT NULL DEFAULT 0,
    #|  published_at TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_rosters_store_week ON rosters(store_id, week_start, version);
    #|CREATE TABLE IF NOT EXISTS shift_assignments (
    #|  id TEXT PRIMARY KEY,
    #|  roster_id TEXT NOT NULL REFERENCES rosters(id) ON DELETE CASCADE,
    #|  store_id TEXT NOT NULL REFERENCES stores(id),
    #|  employee_id TEXT NOT NULL REFERENCES employees(id),
    #|  position TEXT NOT NULL,
    #|  shift_template_id TEXT NOT NULL DEFAULT '',
    #|  work_date TEXT NOT NULL,
    #|  start_time TEXT NOT NULL,
    #|  end_time TEXT NOT NULL,
    #|  crosses_midnight INTEGER NOT NULL DEFAULT 0,
    #|  start_ts_ms INTEGER NOT NULL,
    #|  end_ts_ms INTEGER NOT NULL,
    #|  break_minutes INTEGER NOT NULL DEFAULT 60,
    #|  same_day_hours_tenths INTEGER NOT NULL DEFAULT 0,
    #|  next_day_hours_tenths INTEGER NOT NULL DEFAULT 0,
    #|  is_temp_cover INTEGER NOT NULL DEFAULT 0,
    #|  is_overtime INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'scheduled',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_assign_roster ON shift_assignments(roster_id, work_date);
    #|CREATE INDEX IF NOT EXISTS idx_assign_emp ON shift_assignments(employee_id, start_ts_ms);
    #|CREATE TABLE IF NOT EXISTS swap_requests (
    #|  id TEXT PRIMARY KEY,
    #|  roster_id TEXT NOT NULL REFERENCES rosters(id),
    #|  store_id TEXT NOT NULL REFERENCES stores(id),
    #|  requester_employee_id TEXT NOT NULL REFERENCES employees(id),
    #|  requester_assignment_id TEXT NOT NULL REFERENCES shift_assignments(id),
    #|  target_employee_id TEXT NOT NULL REFERENCES employees(id),
    #|  target_assignment_id TEXT NOT NULL DEFAULT '',
    #|  kind TEXT NOT NULL DEFAULT 'swap',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'requested',
    #|  accepted_by INTEGER NOT NULL DEFAULT 0,
    #|  accepted_at TEXT NOT NULL DEFAULT '',
    #|  approved_by INTEGER NOT NULL DEFAULT 0,
    #|  approved_at TEXT NOT NULL DEFAULT '',
    #|  rejected_by INTEGER NOT NULL DEFAULT 0,
    #|  rejected_reason TEXT NOT NULL DEFAULT '',
    #|  applied_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_swap_store ON swap_requests(store_id, status);
    #|CREATE TABLE IF NOT EXISTS attendance (
    #|  id TEXT PRIMARY KEY,
    #|  assignment_id TEXT NOT NULL REFERENCES shift_assignments(id),
    #|  roster_id TEXT NOT NULL REFERENCES rosters(id),
    #|  store_id TEXT NOT NULL REFERENCES stores(id),
    #|  employee_id TEXT NOT NULL REFERENCES employees(id),
    #|  work_date TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'present',
    #|  check_in_at TEXT NOT NULL DEFAULT '',
    #|  check_out_at TEXT NOT NULL DEFAULT '',
    #|  actual_minutes INTEGER NOT NULL DEFAULT 0,
    #|  replacement_employee_id TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  evidence_upload_id TEXT NOT NULL DEFAULT '',
    #|  confirmed_by INTEGER NOT NULL DEFAULT 0,
    #|  confirmed_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_att_store_date ON attendance(store_id, work_date);
    #|CREATE INDEX IF NOT EXISTS idx_att_emp ON attendance(employee_id);
    #|CREATE TABLE IF NOT EXISTS roster_events (
    #|  id TEXT PRIMARY KEY,
    #|  store_id TEXT NOT NULL DEFAULT '',
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  action TEXT NOT NULL,
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_events_created ON roster_events(created_at DESC);
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  idem_key TEXT NOT NULL,
    #|  route TEXT NOT NULL,
    #|  actor_userid INTEGER NOT NULL,
    #|  payload_hash TEXT NOT NULL,
    #|  status_code INTEGER NOT NULL,
    #|  response_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  PRIMARY KEY (idem_key, route, actor_userid)
    #|);
    #|CREATE TABLE IF NOT EXISTS outbox_notifications (
    #|  id TEXT PRIMARY KEY,
    #|  dedupe_key TEXT NOT NULL UNIQUE,
    #|  store_id TEXT NOT NULL DEFAULT '',
    #|  target_userid INTEGER NOT NULL DEFAULT 0,
    #|  title TEXT NOT NULL,
    #|  body TEXT NOT NULL,
    #|  link_query TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  last_error TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  sent_at TEXT NOT NULL DEFAULT ''
    #|);
    #|CREATE TABLE IF NOT EXISTS uploads (
    #|  id TEXT PRIMARY KEY,
    #|  store_id TEXT NOT NULL DEFAULT '',
    #|  entity_type TEXT NOT NULL DEFAULT '',
    #|  entity_id TEXT NOT NULL DEFAULT '',
    #|  filename TEXT NOT NULL,
    #|  ext TEXT NOT NULL,
    #|  mime TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL,
    #|  sha256 TEXT NOT NULL,
    #|  storage_path TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_uploads_sha ON uploads(sha256);
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  role TEXT NOT NULL,
    #|  store_id TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(userid, role, store_id)
    #|);
    #|CREATE TABLE IF NOT EXISTS saved_views (
    #|  id TEXT PRIMARY KEY,
    #|  owner_userid INTEGER NOT NULL,
    #|  name TEXT NOT NULL,
    #|  entity_type TEXT NOT NULL,
    #|  filter_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
  exec_sql(self.conn, ddl)
}

///|
fn Store::seed_assignment_direct(
  self : Store,
  id : String,
  roster_id : String,
  store_id : String,
  employee_id : String,
  position : String,
  shift_template_id : String,
  work_date : String,
  start_time : String,
  end_time : String,
  break_minutes : Int32,
  timezone : String,
  is_temp_cover : Bool,
  notes : String,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let iv = compute_shift_interval(
    work_date, start_time, end_time, break_minutes, timezone,
  )
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO shift_assignments (id, roster_id, store_id, employee_id, position, shift_template_id, work_date, start_time, end_time, crosses_midnight, start_ts_ms, end_ts_ms, break_minutes, same_day_hours_tenths, next_day_hours_tenths, is_temp_cover, is_overtime, status, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, roster_id)
  bind_str(stmt, 3, store_id)
  bind_str(stmt, 4, employee_id)
  bind_str(stmt, 5, position)
  bind_str(stmt, 6, shift_template_id)
  bind_str(stmt, 7, work_date)
  bind_str(stmt, 8, start_time)
  bind_str(stmt, 9, end_time)
  bind_bool(stmt, 10, iv.crosses_midnight)
  bind_i64(stmt, 11, iv.start_ts_ms)
  bind_i64(stmt, 12, iv.end_ts_ms)
  bind_int(stmt, 13, break_minutes)
  bind_int(stmt, 14, iv.same_day_hours_tenths)
  bind_int(stmt, 15, iv.next_day_hours_tenths)
  bind_bool(stmt, 16, is_temp_cover)
  bind_bool(stmt, 17, false)
  bind_str(stmt, 18, "scheduled")
  bind_str(stmt, 19, notes)
  bind_str(stmt, 20, created_at)
  bind_str(stmt, 21, created_at)
  step_and_finalize(stmt)
}

///|
/// Seeds realistic Chinese frontline scheduling demo data covering PRD §6:
/// - Store "天河万象城" (Asia/Shanghai) + "珠江新城旗舰店"
/// - Week 2026-05-04 published roster v1 & Week 2026-05-11 draft roster v1 (with 1 intentional gap)
/// - Early shift 09:00-17:00, Evening shift 14:00-22:00, Overnight shift 22:00-06:00
/// - Coverage: Cashier 2, Service Desk 1
/// - Employees: 张颖 (00101, cashier valid), 李洋 (00102, unavailable Wednesday),
///   陈思琪 (00103, service desk valid + cashier EXPIRED), 周明远 (00104), 林晓雯 (00105),
///   王建国 (00106), 赵敏 (00107, resigned historical snapshot)
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if scalar_i64(self.conn, "SELECT COUNT(1) FROM stores") > 0L {
    return
  }
  let now = "2026-05-01T09:00:00Z"
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    // 1. Stores
    let s1 = prepare_stmt(
      self.conn,
      "INSERT INTO stores (id, code, name, site_type, timezone, open_time, close_time, min_rest_hours, max_consecutive_hours, max_weekly_hours, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(s1, 1, "store_thwxc")
    bind_str(s1, 2, "GZ-TH-01")
    bind_str(s1, 3, "天河万象城")
    bind_str(s1, 4, "retail")
    bind_str(s1, 5, "Asia/Shanghai")
    bind_str(s1, 6, "09:00")
    bind_str(s1, 7, "22:00")
    bind_int(s1, 8, 11)
    bind_int(s1, 9, 10)
    bind_int(s1, 10, 40)
    bind_str(s1, 11, "active")
    bind_str(s1, 12, now)
    step_and_finalize(s1)

    let s2 = prepare_stmt(
      self.conn,
      "INSERT INTO stores (id, code, name, site_type, timezone, open_time, close_time, min_rest_hours, max_consecutive_hours, max_weekly_hours, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(s2, 1, "store_zjxc")
    bind_str(s2, 2, "GZ-ZJ-02")
    bind_str(s2, 3, "珠江新城旗舰店")
    bind_str(s2, 4, "retail")
    bind_str(s2, 5, "Asia/Shanghai")
    bind_str(s2, 6, "08:00")
    bind_str(s2, 7, "24:00")
    bind_int(s2, 8, 11)
    bind_int(s2, 9, 10)
    bind_int(s2, 10, 40)
    bind_str(s2, 11, "active")
    bind_str(s2, 12, now)
    step_and_finalize(s2)

    // 2. Shift templates
    let tpls : Array[(String, String, String, String, String, String, String, Bool, Int32, String)] = [
      ("tpl_th_morning", "store_thwxc", "AM-09", "早班", "收银", "09:00", "17:00", false, 60, "#2F7AE5"),
      ("tpl_th_service", "store_thwxc", "SV-09", "服务台早班", "服务台", "09:00", "17:00", false, 60, "#0F8B7D"),
      ("tpl_th_evening", "store_thwxc", "PM-14", "晚班", "收银", "14:00", "22:00", false, 60, "#D97706"),
      ("tpl_th_overnight", "store_thwxc", "NT-22", "跨午夜补货班", "夜班补货", "22:00", "06:00", true, 0, "#7C3AED"),
      ("tpl_zj_morning", "store_zjxc", "ZJ-AM", "旗舰早班", "收银", "08:30", "16:30", false, 60, "#2F7AE5"),
    ]
    for t in tpls {
      let stmt = prepare_stmt(
        self.conn,
        "INSERT INTO shift_templates (id, store_id, code, name, position, start_time, end_time, crosses_midnight, break_minutes, color, is_active, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?)",
      )
      bind_str(stmt, 1, t.0)
      bind_str(stmt, 2, t.1)
      bind_str(stmt, 3, t.2)
      bind_str(stmt, 4, t.3)
      bind_str(stmt, 5, t.4)
      bind_str(stmt, 6, t.5)
      bind_str(stmt, 7, t.6)
      bind_bool(stmt, 8, t.7)
      bind_int(stmt, 9, t.8)
      bind_str(stmt, 10, t.9)
      bind_str(stmt, 11, now)
      step_and_finalize(stmt)
    }

    // 3. Coverage rules (天河万象城: 收银 2, 服务台 1, 夜班补货 Fri 1)
    let rules : Array[(String, String, String, String, String, Int32)] = [
      ("rule_th_cashier", "store_thwxc", "收银", "tpl_th_morning", "1,2,3,4,5,6,7", 2),
      ("rule_th_service", "store_thwxc", "服务台", "tpl_th_service", "1,2,3,4,5,6,7", 1),
      ("rule_th_overnight", "store_thwxc", "夜班补货", "tpl_th_overnight", "5", 1),
      ("rule_zj_cashier", "store_zjxc", "收银", "tpl_zj_morning", "1,2,3,4,5,6,7", 1),
    ]
    for r in rules {
      let stmt = prepare_stmt(
        self.conn,
        "INSERT INTO coverage_rules (id, store_id, position, shift_template_id, day_mask, required_count, min_rest_hours, max_consecutive_hours, updated_at) VALUES (?,?,?,?,?,?,11,10,?)",
      )
      bind_str(stmt, 1, r.0)
      bind_str(stmt, 2, r.1)
      bind_str(stmt, 3, r.2)
      bind_str(stmt, 4, r.3)
      bind_str(stmt, 5, r.4)
      bind_int(stmt, 6, r.5)
      bind_str(stmt, 7, now)
      step_and_finalize(stmt)
    }

    // 4. Employees (leading-zero emp_codes for CSV export verification)
    let emps : Array[(String, Int32, String, String, String, String, String, String, String, String, String)] = [
      ("emp_zhangying", 101, "00101", "张颖", "store_thwxc", "收银", "华南零售一部", "138****6201", "active", "2024-03-10", ""),
      ("emp_liyang", 102, "00102", "李洋", "store_thwxc", "收银", "华南零售一部", "139****4102", "active", "2024-06-18", ""),
      ("emp_chensiqi", 103, "00103", "陈思琪", "store_thwxc", "服务台", "华南客户体验组", "136****8803", "active", "2023-11-01", ""),
      ("emp_zhoumingyuan", 104, "00104", "周明远", "store_thwxc", "收银", "华南零售一部", "135****7704", "active", "2024-01-15", ""),
      ("emp_linxiaowen", 105, "00105", "林晓雯", "store_thwxc", "服务台", "华南客户体验组", "137****5305", "active", "2025-02-01", ""),
      ("emp_wangjianguo", 106, "00106", "王建国", "store_zjxc", "收银", "珠江旗舰营运组", "158****9006", "active", "2023-08-20", ""),
      ("emp_zhaomin", 107, "00107", "赵敏", "store_thwxc", "收银", "华南零售一部", "186****3307", "resigned", "2023-04-01", "2026-04-20"),
    ]
    for e in emps {
      let stmt = prepare_stmt(
        self.conn,
        "INSERT INTO employees (id, userid, emp_code, name, store_id, primary_position, department, phone_masked, employment_status, hired_at, resigned_at, max_weekly_hours, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,40,?)",
      )
      bind_str(stmt, 1, e.0)
      bind_int(stmt, 2, e.1)
      bind_str(stmt, 3, e.2)
      bind_str(stmt, 4, e.3)
      bind_str(stmt, 5, e.4)
      bind_str(stmt, 6, e.5)
      bind_str(stmt, 7, e.6)
      bind_str(stmt, 8, e.7)
      bind_str(stmt, 9, e.8)
      bind_str(stmt, 10, e.9)
      bind_str(stmt, 11, e.10)
      bind_str(stmt, 12, now)
      step_and_finalize(stmt)
    }

    // 5. Qualifications
    let quals : Array[(String, String, String, String, String, String, String, String)] = [
      ("qual_zy_cash", "emp_zhangying", "收银", "CERT-SY-2601", "2025-06-30", "2027-06-30", "active", "资深收银认证"),
      ("qual_zy_srv", "emp_zhangying", "服务台", "CERT-FW-2602", "2025-07-15", "2027-07-15", "active", "跨岗支援资格"),
      ("qual_ly_cash", "emp_liyang", "收银", "CERT-SY-2603", "2025-09-01", "2027-09-01", "active", "标准收银上岗证"),
      ("qual_csq_srv", "emp_chensiqi", "服务台", "CERT-FW-2604", "2025-04-01", "2027-04-01", "active", "客户服务台专员"),
      ("qual_csq_cash_exp", "emp_chensiqi", "收银", "CERT-SY-2409", "2024-03-31", "2026-03-31", "expired", "复审已过期，未续期不可排入收银"),
      ("qual_zmy_cash", "emp_zhoumingyuan", "收银", "CERT-SY-2605", "2025-10-01", "2027-10-01", "active", "收银上岗证"),
      ("qual_zmy_night", "emp_zhoumingyuan", "夜班补货", "CERT-YB-2606", "2025-10-01", "2027-10-01", "active", "夜间理货与安全培训通过"),
      ("qual_lxw_srv", "emp_linxiaowen", "服务台", "CERT-FW-2607", "2025-03-01", "2027-03-01", "active", "服务台上岗证"),
      ("qual_lxw_cash", "emp_linxiaowen", "收银", "CERT-SY-2608", "2025-05-01", "2027-05-01", "active", "收银备用资格"),
      ("qual_wjg_cash", "emp_wangjianguo", "收银", "CERT-SY-2609", "2025-08-01", "2027-08-01", "active", "旗舰店收银组长"),
    ]
    for q in quals {
      let stmt = prepare_stmt(
        self.conn,
        "INSERT INTO qualifications (id, employee_id, position, cert_code, issued_at, expires_at, status, notes) VALUES (?,?,?,?,?,?,?,?)",
      )
      bind_str(stmt, 1, q.0)
      bind_str(stmt, 2, q.1)
      bind_str(stmt, 3, q.2)
      bind_str(stmt, 4, q.3)
      bind_str(stmt, 5, q.4)
      bind_str(stmt, 6, q.5)
      bind_str(stmt, 7, q.6)
      bind_str(stmt, 8, q.7)
      step_and_finalize(stmt)
    }

    // 6. Availability (李洋不可用周三 + 林晓雯周日不可用)
    let av1 = prepare_stmt(
      self.conn,
      "INSERT INTO availability (id, employee_id, store_id, day_of_week, specific_date, start_time, end_time, kind, source_ref, reason, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(av1, 1, "avail_liyang_wed")
    bind_str(av1, 2, "emp_liyang")
    bind_str(av1, 3, "store_thwxc")
    bind_int(av1, 4, 3) // Wednesday
    bind_str(av1, 5, "")
    bind_str(av1, 6, "00:00")
    bind_str(av1, 7, "23:59")
    bind_str(av1, 8, "unavailable")
    bind_str(av1, 9, "FIXED-OFF-WED")
    bind_str(av1, 10, "固定周三不可排班（个人课程）")
    bind_str(av1, 11, now)
    step_and_finalize(av1)

    let av2 = prepare_stmt(
      self.conn,
      "INSERT INTO availability (id, employee_id, store_id, day_of_week, specific_date, start_time, end_time, kind, source_ref, reason, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(av2, 1, "avail_lxw_sun")
    bind_str(av2, 2, "emp_linxiaowen")
    bind_str(av2, 3, "store_thwxc")
    bind_int(av2, 4, 7) // Sunday
    bind_str(av2, 5, "")
    bind_str(av2, 6, "00:00")
    bind_str(av2, 7, "23:59")
    bind_str(av2, 8, "unavailable")
    bind_str(av2, 9, "LEAVE-REF-2605")
    bind_str(av2, 10, "周日家庭照护不可用")
    bind_str(av2, 11, now)
    step_and_finalize(av2)

    // 7. Rosters:
    // (a) Week 2026-05-04 published v1 for 天河万象城
    let r1 = prepare_stmt(
      self.conn,
      "INSERT INTO rosters (id, store_id, week_start, timezone, version, parent_roster_id, status, gap_confirmed, gap_confirm_reason, published_by, published_at, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,1,'','published',0,'',1,'2026-05-01T10:30:00Z',?,1,?,?)",
    )
    bind_str(r1, 1, "roster_th_20260504_v1")
    bind_str(r1, 2, "store_thwxc")
    bind_str(r1, 3, "2026-05-04")
    bind_str(r1, 4, "Asia/Shanghai")
    bind_str(r1, 5, "五一节后首周正式排班表（含周五跨午夜补货班）")
    bind_str(r1, 6, now)
    bind_str(r1, 7, "2026-05-01T10:30:00Z")
    step_and_finalize(r1)

    // (b) Week 2026-05-11 draft v1 for 天河万象城 (intentionally has 1 Wed Cashier gap for demo)
    let r2 = prepare_stmt(
      self.conn,
      "INSERT INTO rosters (id, store_id, week_start, timezone, version, parent_roster_id, status, gap_confirmed, gap_confirm_reason, published_by, published_at, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,1,'','draft',0,'',0,'',?,1,?,?)",
    )
    bind_str(r2, 1, "roster_th_20260511_v1")
    bind_str(r2, 2, "store_thwxc")
    bind_str(r2, 3, "2026-05-11")
    bind_str(r2, 4, "Asia/Shanghai")
    bind_str(r2, 5, "下周排班草稿（周三收银尚有缺口待确认或自动补齐）")
    bind_str(r2, 6, now)
    bind_str(r2, 7, now)
    step_and_finalize(r2)

    // 8. Shift Assignments for 2026-05-04 (Mon..Sun)
    // Mon 05-04: 收银 张颖 + 李洋, 服务台 陈思琪
    self.seed_assignment_direct("asg_0504_zy", "roster_th_20260504_v1", "store_thwxc", "emp_zhangying", "收银", "tpl_th_morning", "2026-05-04", "09:00", "17:00", 60, "Asia/Shanghai", false, "周一早班主收银", now)
    self.seed_assignment_direct("asg_0504_ly", "roster_th_20260504_v1", "store_thwxc", "emp_liyang", "收银", "tpl_th_morning", "2026-05-04", "09:00", "17:00", 60, "Asia/Shanghai", false, "周一早班副收银", now)
    self.seed_assignment_direct("asg_0504_csq", "roster_th_20260504_v1", "store_thwxc", "emp_chensiqi", "服务台", "tpl_th_service", "2026-05-04", "09:00", "17:00", 60, "Asia/Shanghai", false, "周一服务台", now)

    // Tue 05-05: 收银 张颖 + 李洋, 服务台 林晓雯
    self.seed_assignment_direct("asg_0505_zy", "roster_th_20260504_v1", "store_thwxc", "emp_zhangying", "收银", "tpl_th_morning", "2026-05-05", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0505_ly", "roster_th_20260504_v1", "store_thwxc", "emp_liyang", "收银", "tpl_th_morning", "2026-05-05", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0505_lxw", "roster_th_20260504_v1", "store_thwxc", "emp_linxiaowen", "服务台", "tpl_th_service", "2026-05-05", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)

    // Wed 05-06 (李洋不可用!): 收银 张颖 + 周明远, 服务台 陈思琪
    self.seed_assignment_direct("asg_0506_zy", "roster_th_20260504_v1", "store_thwxc", "emp_zhangying", "收银", "tpl_th_morning", "2026-05-06", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0506_zmy", "roster_th_20260504_v1", "store_thwxc", "emp_zhoumingyuan", "收银", "tpl_th_morning", "2026-05-06", "09:00", "17:00", 60, "Asia/Shanghai", false, "周三顶替李洋休假", now)
    self.seed_assignment_direct("asg_0506_csq", "roster_th_20260504_v1", "store_thwxc", "emp_chensiqi", "服务台", "tpl_th_service", "2026-05-06", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)

    // Thu 05-07: 收银 李洋 + 周明远, 服务台 林晓雯
    self.seed_assignment_direct("asg_0507_ly", "roster_th_20260504_v1", "store_thwxc", "emp_liyang", "收银", "tpl_th_morning", "2026-05-07", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0507_zmy", "roster_th_20260504_v1", "store_thwxc", "emp_zhoumingyuan", "收银", "tpl_th_morning", "2026-05-07", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0507_lxw", "roster_th_20260504_v1", "store_thwxc", "emp_linxiaowen", "服务台", "tpl_th_service", "2026-05-07", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)

    // Fri 05-08: 收银 张颖 + 李洋, 服务台 陈思琪, 夜班补货 周明远 (22:00-06:00 跨午夜!)
    self.seed_assignment_direct("asg_0508_zy", "roster_th_20260504_v1", "store_thwxc", "emp_zhangying", "收银", "tpl_th_morning", "2026-05-08", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0508_ly", "roster_th_20260504_v1", "store_thwxc", "emp_liyang", "收银", "tpl_th_morning", "2026-05-08", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0508_csq", "roster_th_20260504_v1", "store_thwxc", "emp_chensiqi", "服务台", "tpl_th_service", "2026-05-08", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0508_zmy_nt", "roster_th_20260504_v1", "store_thwxc", "emp_zhoumingyuan", "夜班补货", "tpl_th_overnight", "2026-05-08", "22:00", "06:00", 0, "Asia/Shanghai", false, "周五跨午夜促销陈列补货（按门店时区拆分至周五 2h / 周六 6h）", now)

    // Sat 05-09: 收银 张颖 + 林晓雯, 服务台 陈思琪
    self.seed_assignment_direct("asg_0509_zy", "roster_th_20260504_v1", "store_thwxc", "emp_zhangying", "收银", "tpl_th_morning", "2026-05-09", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0509_lxw", "roster_th_20260504_v1", "store_thwxc", "emp_linxiaowen", "收银", "tpl_th_morning", "2026-05-09", "09:00", "17:00", 60, "Asia/Shanghai", true, "周末临时增援收银", now)
    self.seed_assignment_direct("asg_0509_csq", "roster_th_20260504_v1", "store_thwxc", "emp_chensiqi", "服务台", "tpl_th_service", "2026-05-09", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)

    // Sun 05-10: 收银 李洋 + 周明远, 服务台 陈思琪
    self.seed_assignment_direct("asg_0510_ly", "roster_th_20260504_v1", "store_thwxc", "emp_liyang", "收银", "tpl_th_morning", "2026-05-10", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0510_zmy", "roster_th_20260504_v1", "store_thwxc", "emp_zhoumingyuan", "收银", "tpl_th_morning", "2026-05-10", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0510_csq", "roster_th_20260504_v1", "store_thwxc", "emp_chensiqi", "服务台", "tpl_th_service", "2026-05-10", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)

    // Draft roster 2026-05-11 partial assignments (leaving Wed 05-13 with 1 Cashier gap!)
    self.seed_assignment_direct("asg_0511_zy", "roster_th_20260511_v1", "store_thwxc", "emp_zhangying", "收银", "tpl_th_morning", "2026-05-11", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0511_ly", "roster_th_20260511_v1", "store_thwxc", "emp_liyang", "收银", "tpl_th_morning", "2026-05-11", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0511_csq", "roster_th_20260511_v1", "store_thwxc", "emp_chensiqi", "服务台", "tpl_th_service", "2026-05-11", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0512_zy", "roster_th_20260511_v1", "store_thwxc", "emp_zhangying", "收银", "tpl_th_morning", "2026-05-12", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0512_ly", "roster_th_20260511_v1", "store_thwxc", "emp_liyang", "收银", "tpl_th_morning", "2026-05-12", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0512_lxw", "roster_th_20260511_v1", "store_thwxc", "emp_linxiaowen", "服务台", "tpl_th_service", "2026-05-12", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)
    self.seed_assignment_direct("asg_0513_zy", "roster_th_20260511_v1", "store_thwxc", "emp_zhangying", "收银", "tpl_th_morning", "2026-05-13", "09:00", "17:00", 60, "Asia/Shanghai", false, "周三尚缺1名收银", now)
    self.seed_assignment_direct("asg_0513_csq", "roster_th_20260511_v1", "store_thwxc", "emp_chensiqi", "服务台", "tpl_th_service", "2026-05-13", "09:00", "17:00", 60, "Asia/Shanghai", false, "", now)

    // 9. Swap requests (demonstrating accepted-but-not-yet-approved, requested, and applied)
    let sw1 = prepare_stmt(
      self.conn,
      "INSERT INTO swap_requests (id, roster_id, store_id, requester_employee_id, requester_assignment_id, target_employee_id, target_assignment_id, kind, reason, status, accepted_by, accepted_at, approved_by, approved_at, rejected_by, rejected_reason, applied_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,'accepted',101,'2026-05-02T14:20:00Z',0,'',0,'','','2026-05-02T11:00:00Z','2026-05-02T14:20:00Z')",
    )
    bind_str(sw1, 1, "swap_demo_accepted")
    bind_str(sw1, 2, "roster_th_20260504_v1")
    bind_str(sw1, 3, "store_thwxc")
    bind_str(sw1, 4, "emp_liyang")
    bind_str(sw1, 5, "asg_0507_ly")
    bind_str(sw1, 6, "emp_zhangying")
    bind_str(sw1, 7, "asg_0509_zy")
    bind_str(sw1, 8, "swap")
    bind_str(sw1, 9, "周四家中有事，与张颖互换周六早班（双方已确认，待主管审批生效）")
    step_and_finalize(sw1)

    let sw2 = prepare_stmt(
      self.conn,
      "INSERT INTO swap_requests (id, roster_id, store_id, requester_employee_id, requester_assignment_id, target_employee_id, target_assignment_id, kind, reason, status, accepted_by, accepted_at, approved_by, approved_at, rejected_by, rejected_reason, applied_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,'requested',0,'',0,'',0,'','','2026-05-03T08:40:00Z','2026-05-03T08:40:00Z')",
    )
    bind_str(sw2, 1, "swap_demo_requested")
    bind_str(sw2, 2, "roster_th_20260504_v1")
    bind_str(sw2, 3, "store_thwxc")
    bind_str(sw2, 4, "emp_linxiaowen")
    bind_str(sw2, 5, "asg_0507_lxw")
    bind_str(sw2, 6, "emp_chensiqi")
    bind_str(sw2, 7, "asg_0508_csq")
    bind_str(sw2, 8, "swap")
    bind_str(sw2, 9, "周四体检复查，希望互换周五服务台早班")
    step_and_finalize(sw2)

    // 10. Attendance confirmations
    let atts : Array[(String, String, String, String, String, String, String, String, String, Int32, String, String)] = [
      ("att_0504_zy", "asg_0504_zy", "roster_th_20260504_v1", "store_thwxc", "emp_zhangying", "2026-05-04", "present", "08:56", "17:04", 420, "", "准时到岗并完成早班交接"),
      ("att_0504_ly", "asg_0504_ly", "roster_th_20260504_v1", "store_thwxc", "emp_liyang", "2026-05-04", "late", "09:14", "17:05", 406, "", "地铁早高峰延误 14 分钟，主管已核验"),
      ("att_0504_csq", "asg_0504_csq", "roster_th_20260504_v1", "store_thwxc", "emp_chensiqi", "2026-05-04", "present", "08:58", "17:02", 420, "", "正常出勤"),
      ("att_0505_lxw", "asg_0505_lxw", "roster_th_20260504_v1", "store_thwxc", "emp_linxiaowen", "2026-05-05", "early_leave", "08:59", "16:15", 376, "", "突发不适经主管批准提前离岗 45 分钟"),
    ]
    for a in atts {
      let stmt = prepare_stmt(
        self.conn,
        "INSERT INTO attendance (id, assignment_id, roster_id, store_id, employee_id, work_date, status, check_in_at, check_out_at, actual_minutes, replacement_employee_id, notes, evidence_upload_id, confirmed_by, confirmed_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'',1,'2026-05-05T18:00:00Z',?)",
      )
      bind_str(stmt, 1, a.0)
      bind_str(stmt, 2, a.1)
      bind_str(stmt, 3, a.2)
      bind_str(stmt, 4, a.3)
      bind_str(stmt, 5, a.4)
      bind_str(stmt, 6, a.5)
      bind_str(stmt, 7, a.6)
      bind_str(stmt, 8, a.7)
      bind_str(stmt, 9, a.8)
      bind_int(stmt, 10, a.9)
      bind_str(stmt, 11, a.10)
      bind_str(stmt, 12, a.11)
      bind_str(stmt, 13, now)
      step_and_finalize(stmt)
    }

    // 11. Outbox notifications
    let ob1 = prepare_stmt(
      self.conn,
      "INSERT INTO outbox_notifications (id, dedupe_key, store_id, target_userid, title, body, link_query, status, attempts, last_error, created_at, sent_at) VALUES (?,?,?,?,?,?,?,'sent',1,'','2026-05-01T10:30:02Z','2026-05-01T10:30:05Z')",
    )
    bind_str(ob1, 1, "outbox_pub_zy_v1")
    bind_str(ob1, 2, "roster_publish:roster_th_20260504_v1:emp_zhangying")
    bind_str(ob1, 3, "store_thwxc")
    bind_int(ob1, 4, 101)
    bind_str(ob1, 5, "排班表已发布 · 天河万象城（2026-05-04 周 v1）")
    bind_str(ob1, 6, "张颖您好，本周共安排 5 个班次（35.0 小时），请在工作台查看排班详情。")
    bind_str(ob1, 7, "roster")
    step_and_finalize(ob1)

    let ob2 = prepare_stmt(
      self.conn,
      "INSERT INTO outbox_notifications (id, dedupe_key, store_id, target_userid, title, body, link_query, status, attempts, last_error, created_at, sent_at) VALUES (?,?,?,?,?,?,?,'failed',1,?,'2026-05-02T14:21:00Z','')",
    )
    bind_str(ob2, 1, "outbox_swap_mgr_01")
    bind_str(ob2, 2, "swap_pending_approve:swap_demo_accepted")
    bind_str(ob2, 3, "store_thwxc")
    bind_int(ob2, 4, 1)
    bind_str(ob2, 5, "待审批换班 · 李洋 ⇄ 张颖")
    bind_str(ob2, 6, "双方已确认互换 2026-05-07 与 2026-05-09 收银早班，请主管审批后生效。")
    bind_str(ob2, 7, "swaps")
    bind_str(ob2, 8, "演示通知待投递，可点击重试验证幂等投递")
    step_and_finalize(ob2)

    // 12. Audit events (append-only)
    let ev1 = prepare_stmt(
      self.conn,
      "INSERT INTO roster_events (id, store_id, entity_type, entity_id, action, actor_userid, actor_name, summary, payload_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(ev1, 1, "evt_seed_01")
    bind_str(ev1, 2, "store_thwxc")
    bind_str(ev1, 3, "roster")
    bind_str(ev1, 4, "roster_th_20260504_v1")
    bind_str(ev1, 5, "publish")
    bind_int(ev1, 6, 1)
    bind_str(ev1, 7, "系统管理员")
    bind_str(ev1, 8, "发布天河万象城 2026-05-04 周排班 v1，覆盖率 100%，生成个人通知")
    bind_str(ev1, 9, "{\"version\":1,\"gapCount\":0}")
    bind_str(ev1, 10, "2026-05-01T10:30:00Z")
    step_and_finalize(ev1)

    let ev2 = prepare_stmt(
      self.conn,
      "INSERT INTO roster_events (id, store_id, entity_type, entity_id, action, actor_userid, actor_name, summary, payload_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(ev2, 1, "evt_seed_02")
    bind_str(ev2, 2, "store_thwxc")
    bind_str(ev2, 3, "swap_request")
    bind_str(ev2, 4, "swap_demo_accepted")
    bind_str(ev2, 5, "accept")
    bind_int(ev2, 6, 101)
    bind_str(ev2, 7, "张颖")
    bind_str(ev2, 8, "张颖已同意李洋的换班申请（主管尚未批准，原班次保持不变）")
    bind_str(ev2, 9, "{\"status\":\"accepted\",\"applied\":false}")
    bind_str(ev2, 10, "2026-05-02T14:20:00Z")
    step_and_finalize(ev2)

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
}
