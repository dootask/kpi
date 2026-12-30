///|
/// SQLite WAL persistence layer for Leave Balance (假期账户).
/// Uses short IMMEDIATE transactions, unique keys, and strict FEFO/immutability invariants.

///|
pub struct Store {
  conn : @sqlite3.Connection
  default_timezone : String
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
pub fn Store::open(
  db_path : String,
  default_timezone~ : String = "Asia/Shanghai",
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
  let store : Store = { conn, default_timezone }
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
pub fn[T] Store::with_tx(
  self : Store,
  f : () -> T raise @plugin_kit.ApiFail,
) -> T raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  errdefer {
    exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
  }
  let res = f()
  exec_sql(self.conn, "COMMIT;")
  res
}

///|
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let ddl =
    #|CREATE TABLE IF NOT EXISTS kv_meta (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  role TEXT NOT NULL,
    #|  dept_id INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(userid, role, dept_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_role_bindings_user ON role_bindings(userid);
    #|CREATE TABLE IF NOT EXISTS employee_profiles (
    #|  userid INTEGER PRIMARY KEY,
    #|  employee_no TEXT NOT NULL DEFAULT '',
    #|  name TEXT NOT NULL DEFAULT '',
    #|  avatar TEXT NOT NULL DEFAULT '',
    #|  department_id INTEGER NOT NULL DEFAULT 0,
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  manager_userid INTEGER NOT NULL DEFAULT 0,
    #|  hire_date TEXT NOT NULL DEFAULT '',
    #|  probation_end_date TEXT NOT NULL DEFAULT '',
    #|  resign_date TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  shift_code TEXT NOT NULL DEFAULT 'standard',
    #|  work_timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_emp_dept ON employee_profiles(department_id);
    #|CREATE INDEX IF NOT EXISTS idx_emp_no ON employee_profiles(employee_no);
    #|CREATE TABLE IF NOT EXISTS leave_types (
    #|  code TEXT PRIMARY KEY,
    #|  name_zh TEXT NOT NULL,
    #|  name_en TEXT NOT NULL,
    #|  unit_minutes INTEGER NOT NULL DEFAULT 480,
    #|  min_unit_minutes INTEGER NOT NULL DEFAULT 60,
    #|  is_paid INTEGER NOT NULL DEFAULT 1,
    #|  allow_comp_off INTEGER NOT NULL DEFAULT 0,
    #|  comp_off_multiplier REAL NOT NULL DEFAULT 1.0,
    #|  remind_days_json TEXT NOT NULL DEFAULT '[30,7,1]',
    #|  color TEXT NOT NULL DEFAULT '#2B9E6F',
    #|  sort_order INTEGER NOT NULL DEFAULT 10,
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS policies (
    #|  id TEXT PRIMARY KEY,
    #|  leave_type_code TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  name TEXT NOT NULL,
    #|  scope_type TEXT NOT NULL DEFAULT 'global',
    #|  scope_target TEXT NOT NULL DEFAULT '',
    #|  cycle_type TEXT NOT NULL DEFAULT 'calendar_year',
    #|  accrual_mode TEXT NOT NULL DEFAULT 'lump_sum',
    #|  tenure_tiers_json TEXT NOT NULL DEFAULT '[]',
    #|  prorate_hire INTEGER NOT NULL DEFAULT 1,
    #|  prorate_resign INTEGER NOT NULL DEFAULT 1,
    #|  probation_locked INTEGER NOT NULL DEFAULT 0,
    #|  carryover_cap_minutes INTEGER NOT NULL DEFAULT 0,
    #|  carryover_expiry_days INTEGER NOT NULL DEFAULT 90,
    #|  expiry_months INTEGER NOT NULL DEFAULT 12,
    #|  comp_off_multiplier REAL NOT NULL DEFAULT 1.0,
    #|  negative_limit_minutes INTEGER NOT NULL DEFAULT 0,
    #|  effective_from TEXT NOT NULL DEFAULT '',
    #|  effective_to TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_policies_type ON policies(leave_type_code, status);
    #|CREATE TABLE IF NOT EXISTS shift_segments (
    #|  id TEXT PRIMARY KEY,
    #|  shift_code TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  weekday_mask_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
    #|  segments_json TEXT NOT NULL DEFAULT '[]',
    #|  break_minutes INTEGER NOT NULL DEFAULT 60,
    #|  daily_minutes INTEGER NOT NULL DEFAULT 480,
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  is_default INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS calendar_overrides (
    #|  id TEXT PRIMARY KEY,
    #|  calendar_date TEXT NOT NULL UNIQUE,
    #|  day_type TEXT NOT NULL,
    #|  name TEXT NOT NULL DEFAULT '',
    #|  shift_code TEXT NOT NULL DEFAULT '',
    #|  source TEXT NOT NULL DEFAULT 'manual',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_cal_date ON calendar_overrides(calendar_date);
    #|CREATE TABLE IF NOT EXISTS accounts (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  leave_type_code TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(userid, leave_type_code)
    #|);
    #|CREATE TABLE IF NOT EXISTS grants (
    #|  id TEXT PRIMARY KEY,
    #|  account_id TEXT NOT NULL,
    #|  userid INTEGER NOT NULL,
    #|  leave_type_code TEXT NOT NULL,
    #|  period_key TEXT NOT NULL DEFAULT '',
    #|  source_type TEXT NOT NULL DEFAULT 'grant',
    #|  source_ref TEXT NOT NULL DEFAULT '',
    #|  original_minutes INTEGER NOT NULL DEFAULT 0,
    #|  used_minutes INTEGER NOT NULL DEFAULT 0,
    #|  held_minutes INTEGER NOT NULL DEFAULT 0,
    #|  expired_minutes INTEGER NOT NULL DEFAULT 0,
    #|  effective_date TEXT NOT NULL DEFAULT '',
    #|  expiry_date TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  policy_version_id TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_grants_user_type ON grants(userid, leave_type_code, status);
    #|CREATE INDEX IF NOT EXISTS idx_grants_expiry ON grants(expiry_date, status);
    #|CREATE TABLE IF NOT EXISTS holds (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  leave_type_code TEXT NOT NULL,
    #|  source_system TEXT NOT NULL DEFAULT 'manual',
    #|  external_id TEXT NOT NULL DEFAULT '',
    #|  external_version TEXT NOT NULL DEFAULT '',
    #|  start_at TEXT NOT NULL,
    #|  end_at TEXT NOT NULL,
    #|  total_minutes INTEGER NOT NULL DEFAULT 0,
    #|  refunded_minutes INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'held',
    #|  breakdown_json TEXT NOT NULL DEFAULT '[]',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_holds_user ON holds(userid, status, start_at);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_holds_ext_unique ON holds(source_system, external_id, external_version) WHERE external_id != '';
    #|CREATE TABLE IF NOT EXISTS allocations (
    #|  id TEXT PRIMARY KEY,
    #|  hold_id TEXT NOT NULL,
    #|  grant_id TEXT NOT NULL,
    #|  minutes INTEGER NOT NULL DEFAULT 0,
    #|  refunded_minutes INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'held',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_alloc_hold ON allocations(hold_id);
    #|CREATE INDEX IF NOT EXISTS idx_alloc_grant ON allocations(grant_id);
    #|CREATE TABLE IF NOT EXISTS ledger (
    #|  id TEXT PRIMARY KEY,
    #|  account_id TEXT NOT NULL,
    #|  userid INTEGER NOT NULL,
    #|  leave_type_code TEXT NOT NULL,
    #|  entry_type TEXT NOT NULL,
    #|  delta_minutes INTEGER NOT NULL DEFAULT 0,
    #|  balance_after_minutes INTEGER NOT NULL DEFAULT 0,
    #|  grant_id TEXT NOT NULL DEFAULT '',
    #|  hold_id TEXT NOT NULL DEFAULT '',
    #|  source_ref TEXT NOT NULL DEFAULT '',
    #|  period_key TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  operator_userid INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_userid INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(userid, created_at);
    #|CREATE TABLE IF NOT EXISTS adjustments (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  leave_type_code TEXT NOT NULL,
    #|  delta_minutes INTEGER NOT NULL DEFAULT 0,
    #|  expiry_date TEXT NOT NULL DEFAULT '',
    #|  period_key TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  initiator_userid INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_userid INTEGER NOT NULL DEFAULT 0,
    #|  review_note TEXT NOT NULL DEFAULT '',
    #|  grant_id TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  reviewed_at TEXT NOT NULL DEFAULT ''
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_adj_status ON adjustments(status, created_at);
    #|CREATE TABLE IF NOT EXISTS source_events (
    #|  id TEXT PRIMARY KEY,
    #|  source_system TEXT NOT NULL,
    #|  external_id TEXT NOT NULL,
    #|  external_version TEXT NOT NULL DEFAULT 'v1',
    #|  event_type TEXT NOT NULL DEFAULT 'approve',
    #|  userid INTEGER NOT NULL DEFAULT 0,
    #|  employee_no TEXT NOT NULL DEFAULT '',
    #|  leave_type_code TEXT NOT NULL DEFAULT '',
    #|  start_at TEXT NOT NULL DEFAULT '',
    #|  end_at TEXT NOT NULL DEFAULT '',
    #|  requested_minutes INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'exception',
    #|  exception_code TEXT NOT NULL DEFAULT '',
    #|  exception_message TEXT NOT NULL DEFAULT '',
    #|  hold_id TEXT NOT NULL DEFAULT '',
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  import_batch_id TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(source_system, external_id, external_version, event_type)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_src_events_status ON source_events(status, created_at);
    #|CREATE TABLE IF NOT EXISTS disputes (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  leave_type_code TEXT NOT NULL DEFAULT '',
    #|  ledger_id TEXT NOT NULL DEFAULT '',
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  expected_minutes INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  resolution_note TEXT NOT NULL DEFAULT '',
    #|  task_id INTEGER NOT NULL DEFAULT 0,
    #|  task_name TEXT NOT NULL DEFAULT '',
    #|  handler_userid INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_disputes_user ON disputes(userid, status);
    #|CREATE TABLE IF NOT EXISTS close_runs (
    #|  id TEXT PRIMARY KEY,
    #|  period_key TEXT NOT NULL,
    #|  leave_type_code TEXT NOT NULL DEFAULT '',
    #|  mode TEXT NOT NULL DEFAULT 'dry_run',
    #|  status TEXT NOT NULL DEFAULT 'preview',
    #|  affected_users INTEGER NOT NULL DEFAULT 0,
    #|  total_carryover_minutes INTEGER NOT NULL DEFAULT 0,
    #|  total_expired_minutes INTEGER NOT NULL DEFAULT 0,
    #|  summary_json TEXT NOT NULL DEFAULT '[]',
    #|  operator_userid INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  committed_at TEXT NOT NULL DEFAULT ''
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_close_runs_period ON close_runs(period_key, status);
    #|CREATE TABLE IF NOT EXISTS audit_logs (
    #|  id TEXT PRIMARY KEY,
    #|  action TEXT NOT NULL,
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  target_type TEXT NOT NULL DEFAULT '',
    #|  target_id TEXT NOT NULL DEFAULT '',
    #|  before_json TEXT NOT NULL DEFAULT '',
    #|  after_json TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  request_id TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  key TEXT PRIMARY KEY,
    #|  method TEXT NOT NULL,
    #|  path TEXT NOT NULL,
    #|  payload_hash TEXT NOT NULL,
    #|  status_code INTEGER NOT NULL,
    #|  response_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS expiry_reminders (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  grant_id TEXT NOT NULL,
    #|  remind_day INTEGER NOT NULL,
    #|  sent_date TEXT NOT NULL,
    #|  sent_at TEXT NOT NULL,
    #|  UNIQUE(grant_id, remind_day)
    #|);
  exec_sql(self.conn, ddl)
}

///|
pub fn Store::get_meta(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM kv_meta WHERE key = ?1")
  bind_str(stmt, 1, key)
  let mut out : String? = None
  try {
    if stmt.step() {
      out = Some(col_str(stmt, 0))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::set_meta(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO kv_meta(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  run_stmt(stmt)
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
  self.set_meta("known_admin_ids", int_array_to_json(existing).stringify())
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  match self.get_meta("known_admin_ids") {
    Some(s) => parse_int_array_json(s, [])
    None => []
  }
}

///|
/// Ensure baseline leave types and default shifts exist on fresh DB.
fn Store::ensure_baseline_defaults(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let existing_types = self.list_leave_types()
  if existing_types.is_empty() {
    let defaults : Array[LeaveType] = [
      {
        code: "annual",
        name_zh: "年假",
        name_en: "Annual Leave",
        unit_minutes: 480,
        min_unit_minutes: 240,
        is_paid: true,
        allow_comp_off: false,
        comp_off_multiplier: 1.0,
        remind_days: [30, 7, 1],
        color: "#2B9E6F",
        sort_order: 1,
        active: true,
        created_at: now,
        updated_at: now,
      },
      {
        code: "comp_off",
        name_zh: "调休假",
        name_en: "Compensatory Off",
        unit_minutes: 480,
        min_unit_minutes: 60,
        is_paid: true,
        allow_comp_off: true,
        comp_off_multiplier: 1.0,
        remind_days: [30, 7, 1],
        color: "#2F7AE5",
        sort_order: 2,
        active: true,
        created_at: now,
        updated_at: now,
      },
      {
        code: "sick",
        name_zh: "带薪病假",
        name_en: "Paid Sick Leave",
        unit_minutes: 480,
        min_unit_minutes: 60,
        is_paid: true,
        allow_comp_off: false,
        comp_off_multiplier: 1.0,
        remind_days: [30, 7],
        color: "#F5A524",
        sort_order: 3,
        active: true,
        created_at: now,
        updated_at: now,
      },
      {
        code: "personal",
        name_zh: "福利假",
        name_en: "Wellness Leave",
        unit_minutes: 480,
        min_unit_minutes: 240,
        is_paid: true,
        allow_comp_off: false,
        comp_off_multiplier: 1.0,
        remind_days: [14, 3],
        color: "#7C5CFF",
        sort_order: 4,
        active: true,
        created_at: now,
        updated_at: now,
      },
    ]
    for lt in defaults {
      self.upsert_leave_type(lt)
    }
  }

  let existing_shifts = self.list_shifts()
  if existing_shifts.is_empty() {
    // Standard 8h shift: 09:00-13:00 (240m) + 14:00-18:00 (240m) = 480m/day, Mon-Fri
    self.upsert_shift({
      id: "shift_standard",
      shift_code: "standard",
      name: "标准工时 (09:00-13:00 / 14:00-18:00)",
      weekday_mask: [1, 2, 3, 4, 5],
      segments: [
        { start: "09:00", end: "13:00", day_offset: 0 },
        { start: "14:00", end: "18:00", day_offset: 0 },
      ],
      break_minutes: 60,
      daily_minutes: 480,
      timezone: self.default_timezone,
      is_default: true,
      created_at: now,
      updated_at: now,
    })
    // Half-day / rotating shift
    self.upsert_shift({
      id: "shift_morning",
      shift_code: "half_day",
      name: "半日兼职班 (09:00-13:00)",
      weekday_mask: [1, 2, 3, 4, 5],
      segments: [{ start: "09:00", end: "13:00", day_offset: 0 }],
      break_minutes: 0,
      daily_minutes: 240,
      timezone: self.default_timezone,
      is_default: false,
      created_at: now,
      updated_at: now,
    })
    // Overnight shift crossing midnight (22:00-02:00 + 03:00-07:00 = 480m)
    self.upsert_shift({
      id: "shift_night",
      shift_code: "overnight",
      name: "跨夜运维班 (22:00-02:00 / 03:00-07:00)",
      weekday_mask: [1, 2, 3, 4, 5],
      segments: [
        { start: "22:00", end: "02:00", day_offset: 0 },
        { start: "03:00", end: "07:00", day_offset: 1 },
      ],
      break_minutes: 60,
      daily_minutes: 480,
      timezone: self.default_timezone,
      is_default: false,
      created_at: now,
      updated_at: now,
    })
  }
}

///|
fn Store::seed_demo_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  match self.get_meta("seeded_v1") {
    Some("true") => return
    _ => ()
  }
  let now = @plugin_kit.now_iso()
  let today = today_iso_date()
  let year = match parse_ymd(today) {
    Some((y, _, _)) => y
    None => 2026
  }
  let period = year.to_string()

  // Seed default active policies
  if self.list_policies().is_empty() {
    self.upsert_policy({
      id: "pol_annual_v1",
      leave_type_code: "annual",
      version: 1,
      name: "法定+司龄阶梯年假政策 v1",
      scope_type: "global",
      scope_target: "",
      cycle_type: "calendar_year",
      accrual_mode: "lump_sum",
      tenure_tiers: [
        { min_years: 0, max_years: 1, days: 5.0 },
        { min_years: 1, max_years: 10, days: 7.0 },
        { min_years: 10, max_years: 20, days: 12.0 },
        { min_years: 20, max_years: 99, days: 15.0 },
      ],
      prorate_hire: true,
      prorate_resign: true,
      probation_locked: false,
      carryover_cap_minutes: 2400, // 5 days max carryover
      carryover_expiry_days: 90,
      expiry_months: 12,
      comp_off_multiplier: 1.0,
      negative_limit_minutes: 480, // up to 1 day overdraft
      effective_from: "\{year}-01-01",
      effective_to: "",
      status: "active",
      notes: "司龄阶梯按完整工作年限折算，年底最多结转 5 天且次年 90 天内有效",
      created_by: 0,
      created_at: now,
      updated_at: now,
    })
    self.upsert_policy({
      id: "pol_comp_v1",
      leave_type_code: "comp_off",
      version: 1,
      name: "加班调休标准政策 v1",
      scope_type: "global",
      scope_target: "",
      cycle_type: "calendar_year",
      accrual_mode: "lump_sum",
      tenure_tiers: [{ min_years: 0, max_years: 99, days: 0.0 }],
      prorate_hire: false,
      prorate_resign: false,
      probation_locked: false,
      carryover_cap_minutes: 1440, // 3 days
      carryover_expiry_days: 60,
      expiry_months: 6,
      comp_off_multiplier: 1.0,
      negative_limit_minutes: 0,
      effective_from: "\{year}-01-01",
      effective_to: "",
      status: "active",
      notes: "工作日加班 1:1 换休，有效期 6 个月，不允许透支",
      created_by: 0,
      created_at: now,
      updated_at: now,
    })
    self.upsert_policy({
      id: "pol_sick_v1",
      leave_type_code: "sick",
      version: 1,
      name: "带薪病假基础政策 v1",
      scope_type: "global",
      scope_target: "",
      cycle_type: "calendar_year",
      accrual_mode: "lump_sum",
      tenure_tiers: [{ min_years: 0, max_years: 99, days: 6.0 }],
      prorate_hire: true,
      prorate_resign: false,
      probation_locked: false,
      carryover_cap_minutes: 0,
      carryover_expiry_days: 0,
      expiry_months: 12,
      comp_off_multiplier: 1.0,
      negative_limit_minutes: 0,
      effective_from: "\{year}-01-01",
      effective_to: "",
      status: "active",
      notes: "年度 6 天全薪病假，不结转次年",
      created_by: 0,
      created_at: now,
      updated_at: now,
    })
  }

  // Seed sample statutory holidays & comp workdays
  if self.list_calendar_overrides().is_empty() {
    let holidays : Array[(String, String, String)] = [
      ("\{year}-01-01", "holiday", "元旦"),
      ("\{year}-05-01", "holiday", "劳动节"),
      ("\{year}-10-01", "holiday", "国庆节"),
      ("\{year}-10-02", "holiday", "国庆节"),
      ("\{year}-10-03", "holiday", "国庆节"),
      ("\{year + 1}-01-01", "holiday", "元旦"),
    ]
    for h in holidays {
      self.upsert_calendar_override({
        id: "cal_" + h.0,
        calendar_date: h.0,
        day_type: h.1,
        name: h.2,
        shift_code: "",
        source: "seed",
        created_at: now,
      })
    }
  }

  // Seed realistic demo employees & FEFO buckets
  if self.list_employees().is_empty() {
    let demo_emps : Array[EmployeeProfile] = [
      {
        userid: 1001,
        employee_no: "EMP-1001",
        name: "林清雅",
        avatar: "",
        department_id: 10,
        department_name: "产品研发部",
        manager_userid: 1001,
        hire_date: "2021-03-15",
        probation_end_date: "2021-06-15",
        resign_date: "",
        status: "active",
        shift_code: "standard",
        work_timezone: self.default_timezone,
        created_at: now,
        updated_at: now,
      },
      {
        userid: 1002,
        employee_no: "EMP-1002",
        name: "周明远",
        avatar: "",
        department_id: 10,
        department_name: "产品研发部",
        manager_userid: 1001,
        hire_date: "2023-07-01",
        probation_end_date: "2023-10-01",
        resign_date: "",
        status: "active",
        shift_code: "standard",
        work_timezone: self.default_timezone,
        created_at: now,
        updated_at: now,
      },
      {
        userid: 1003,
        employee_no: "EMP-1003",
        name: "陈思涵",
        avatar: "",
        department_id: 20,
        department_name: "客户成功部",
        manager_userid: 1003,
        hire_date: "2020-02-10",
        probation_end_date: "2020-05-10",
        resign_date: "",
        status: "active",
        shift_code: "standard",
        work_timezone: self.default_timezone,
        created_at: now,
        updated_at: now,
      },
      {
        userid: 1004,
        employee_no: "EMP-1004",
        name: "苏嘉豪",
        avatar: "",
        department_id: 30,
        department_name: "运维保障部",
        manager_userid: 1001,
        hire_date: "2024-09-01",
        probation_end_date: "2024-12-01",
        resign_date: "",
        status: "active",
        shift_code: "overnight",
        work_timezone: self.default_timezone,
        created_at: now,
        updated_at: now,
      },
    ]
    for e in demo_emps {
      self.upsert_employee(e)
      let acc_annual = self.ensure_account(e.userid, "annual")
      let acc_comp = self.ensure_account(e.userid, "comp_off")
      let acc_sick = self.ensure_account(e.userid, "sick")
      // Expiring carryover bucket (14 days from today)
      let soon_exp = add_days_ymd(today, 14)
      let g_carry : GrantBucket = {
        id: "gr_carry_\{e.userid}",
        account_id: acc_annual,
        userid: e.userid,
        leave_type_code: "annual",
        period_key: "\{year - 1}",
        source_type: "carryover",
        source_ref: "YEAR-CLOSE-\{year - 1}",
        original_minutes: 960,
        used_minutes: 0,
        held_minutes: 0,
        expired_minutes: 0,
        effective_date: "\{year}-01-01",
        expiry_date: soon_exp,
        status: "active",
        policy_version_id: "pol_annual_v1",
        notes: "上年度结转年假（2天）",
        created_by: 0,
        created_at: now,
        updated_at: now,
      }
      self.insert_grant(g_carry)
      self.insert_ledger({
        id: "led_carry_\{e.userid}",
        account_id: acc_annual,
        userid: e.userid,
        leave_type_code: "annual",
        entry_type: "carryover",
        delta_minutes: 960,
        balance_after_minutes: 960,
        grant_id: g_carry.id,
        hold_id: "",
        source_ref: "YEAR-CLOSE-\{year - 1}",
        period_key: period,
        reason: "上年度结转年假",
        operator_userid: 0,
        reviewer_userid: 0,
        created_at: now,
      })

      let g_curr : GrantBucket = {
        id: "gr_ann_\{e.userid}",
        account_id: acc_annual,
        userid: e.userid,
        leave_type_code: "annual",
        period_key: period,
        source_type: "accrual",
        source_ref: "ANNUAL-\{period}",
        original_minutes: 3360, // 7 days
        used_minutes: 0,
        held_minutes: 0,
        expired_minutes: 0,
        effective_date: "\{year}-01-01",
        expiry_date: "\{year}-12-31",
        status: "active",
        policy_version_id: "pol_annual_v1",
        notes: "\{period} 年度年假发放（7天）",
        created_by: 0,
        created_at: now,
        updated_at: now,
      }
      self.insert_grant(g_curr)
      self.insert_ledger({
        id: "led_ann_\{e.userid}",
        account_id: acc_annual,
        userid: e.userid,
        leave_type_code: "annual",
        entry_type: "accrual",
        delta_minutes: 3360,
        balance_after_minutes: 4320,
        grant_id: g_curr.id,
        hold_id: "",
        source_ref: "ANNUAL-\{period}",
        period_key: period,
        reason: "\{period} 年度年假发放",
        operator_userid: 0,
        reviewer_userid: 0,
        created_at: now,
      })

      let g_comp : GrantBucket = {
        id: "gr_comp_\{e.userid}",
        account_id: acc_comp,
        userid: e.userid,
        leave_type_code: "comp_off",
        period_key: period,
        source_type: "comp_off",
        source_ref: "OT-\{e.userid}-01",
        original_minutes: 720, // 1.5 days
        used_minutes: 0,
        held_minutes: 0,
        expired_minutes: 0,
        effective_date: today,
        expiry_date: add_days_ymd(today, 90),
        status: "active",
        policy_version_id: "pol_comp_v1",
        notes: "项目发版周末加班换休（12小时）",
        created_by: 0,
        created_at: now,
        updated_at: now,
      }
      self.insert_grant(g_comp)
      self.insert_ledger({
        id: "led_comp_\{e.userid}",
        account_id: acc_comp,
        userid: e.userid,
        leave_type_code: "comp_off",
        entry_type: "comp_off",
        delta_minutes: 720,
        balance_after_minutes: 720,
        grant_id: g_comp.id,
        hold_id: "",
        source_ref: "OT-\{e.userid}-01",
        period_key: period,
        reason: "周末发版加班换休",
        operator_userid: 0,
        reviewer_userid: 0,
        created_at: now,
      })

      let g_sick : GrantBucket = {
        id: "gr_sick_\{e.userid}",
        account_id: acc_sick,
        userid: e.userid,
        leave_type_code: "sick",
        period_key: period,
        source_type: "accrual",
        source_ref: "SICK-\{period}",
        original_minutes: 2880, // 6 days
        used_minutes: 0,
        held_minutes: 0,
        expired_minutes: 0,
        effective_date: "\{year}-01-01",
        expiry_date: "\{year}-12-31",
        status: "active",
        policy_version_id: "pol_sick_v1",
        notes: "\{period} 年度带薪病假（6天）",
        created_by: 0,
        created_at: now,
        updated_at: now,
      }
      self.insert_grant(g_sick)
    }

    // Seed one sample pending dual-review adjustment
    self.insert_adjustment({
      id: "adj_seed_1",
      userid: 1002,
      leave_type_code: "comp_off",
      delta_minutes: 240,
      expiry_date: add_days_ymd(today, 120),
      period_key: period,
      reason: "补录季度压测值守加班换休 4 小时",
      status: "pending",
      initiator_userid: 1001,
      reviewer_userid: 0,
      review_note: "",
      grant_id: "",
      created_at: now,
      reviewed_at: "",
    })
  }
  self.set_meta("seeded_v1", "true")
}

// ============================================================================
// Role Bindings
// ============================================================================

///|
pub fn Store::list_role_bindings(
  self : Store,
) -> Array[RoleBinding] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, role, dept_id, created_by, created_at FROM role_bindings ORDER BY created_at DESC",
  )
  let out : Array[RoleBinding] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        userid: col_int(stmt, 1),
        role: col_str(stmt, 2),
        dept_id: col_int(stmt, 3),
        created_by: col_int(stmt, 4),
        created_at: col_str(stmt, 5),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBinding] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, role, dept_id, created_by, created_at FROM role_bindings WHERE userid = ?1",
  )
  bind_int(stmt, 1, userid)
  let out : Array[RoleBinding] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        userid: col_int(stmt, 1),
        role: col_str(stmt, 2),
        dept_id: col_int(stmt, 3),
        created_by: col_int(stmt, 4),
        created_at: col_str(stmt, 5),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::upsert_role_binding(
  self : Store,
  rb : RoleBinding,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings(id, userid, role, dept_id, created_by, created_at) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT(userid, role, dept_id) DO NOTHING",
  )
  bind_str(stmt, 1, rb.id)
  bind_int(stmt, 2, rb.userid)
  bind_str(stmt, 3, rb.role)
  bind_int(stmt, 4, rb.dept_id)
  bind_int(stmt, 5, rb.created_by)
  bind_str(stmt, 6, rb.created_at)
  run_stmt(stmt)
}

///|
pub fn Store::delete_role_binding(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "DELETE FROM role_bindings WHERE id = ?1")
  bind_str(stmt, 1, id)
  run_stmt(stmt)
}

// ============================================================================
// Employee Profiles
// ============================================================================

///|
fn read_employee_row(stmt : @sqlite3.Statement) -> EmployeeProfile {
  {
    userid: col_int(stmt, 0),
    employee_no: col_str(stmt, 1),
    name: col_str(stmt, 2),
    avatar: col_str(stmt, 3),
    department_id: col_int(stmt, 4),
    department_name: col_str(stmt, 5),
    manager_userid: col_int(stmt, 6),
    hire_date: col_str(stmt, 7),
    probation_end_date: col_str(stmt, 8),
    resign_date: col_str(stmt, 9),
    status: col_str(stmt, 10),
    shift_code: col_str(stmt, 11),
    work_timezone: col_str(stmt, 12),
    created_at: col_str(stmt, 13),
    updated_at: col_str(stmt, 14),
  }
}

///|
pub fn Store::list_employees(
  self : Store,
) -> Array[EmployeeProfile] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid, employee_no, name, avatar, department_id, department_name, manager_userid, hire_date, probation_end_date, resign_date, status, shift_code, work_timezone, created_at, updated_at FROM employee_profiles ORDER BY userid ASC",
  )
  let out : Array[EmployeeProfile] = []
  try {
    while stmt.step() {
      out.push(read_employee_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_employee(
  self : Store,
  userid : Int32,
) -> EmployeeProfile? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid, employee_no, name, avatar, department_id, department_name, manager_userid, hire_date, probation_end_date, resign_date, status, shift_code, work_timezone, created_at, updated_at FROM employee_profiles WHERE userid = ?1",
  )
  bind_int(stmt, 1, userid)
  let mut out : EmployeeProfile? = None
  try {
    if stmt.step() {
      out = Some(read_employee_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_employee_by_no(
  self : Store,
  employee_no : String,
) -> EmployeeProfile? raise @plugin_kit.ApiFail {
  if employee_no == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid, employee_no, name, avatar, department_id, department_name, manager_userid, hire_date, probation_end_date, resign_date, status, shift_code, work_timezone, created_at, updated_at FROM employee_profiles WHERE employee_no = ?1 LIMIT 1",
  )
  bind_str(stmt, 1, employee_no)
  let mut out : EmployeeProfile? = None
  try {
    if stmt.step() {
      out = Some(read_employee_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::upsert_employee(
  self : Store,
  emp : EmployeeProfile,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO employee_profiles(userid, employee_no, name, avatar, department_id, department_name, manager_userid, hire_date, probation_end_date, resign_date, status, shift_code, work_timezone, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15) ON CONFLICT(userid) DO UPDATE SET employee_no=excluded.employee_no, name=excluded.name, avatar=excluded.avatar, department_id=excluded.department_id, department_name=excluded.department_name, manager_userid=excluded.manager_userid, hire_date=excluded.hire_date, probation_end_date=excluded.probation_end_date, resign_date=excluded.resign_date, status=excluded.status, shift_code=excluded.shift_code, work_timezone=excluded.work_timezone, updated_at=excluded.updated_at",
  )
  bind_int(stmt, 1, emp.userid)
  bind_str(stmt, 2, emp.employee_no)
  bind_str(stmt, 3, emp.name)
  bind_str(stmt, 4, emp.avatar)
  bind_int(stmt, 5, emp.department_id)
  bind_str(stmt, 6, emp.department_name)
  bind_int(stmt, 7, emp.manager_userid)
  bind_str(stmt, 8, emp.hire_date)
  bind_str(stmt, 9, emp.probation_end_date)
  bind_str(stmt, 10, emp.resign_date)
  bind_str(stmt, 11, emp.status)
  bind_str(stmt, 12, emp.shift_code)
  bind_str(stmt, 13, emp.work_timezone)
  bind_str(stmt, 14, emp.created_at)
  bind_str(stmt, 15, emp.updated_at)
  run_stmt(stmt)
}

///|
pub fn Store::ensure_employee_for_auth(
  self : Store,
  user : AuthUser,
) -> EmployeeProfile raise @plugin_kit.ApiFail {
  match self.get_employee(user.userid) {
    Some(e) => e
    None => {
      let now = @plugin_kit.now_iso()
      let today = today_iso_date()
      let emp : EmployeeProfile = {
        userid: user.userid,
        employee_no: "U-\{user.userid}",
        name: if user.nickname != "" {
          user.nickname
        } else {
          "成员#\{user.userid}"
        },
        avatar: user.avatar,
        department_id: 0,
        department_name: "默认部门",
        manager_userid: 0,
        hire_date: today,
        probation_end_date: "",
        resign_date: "",
        status: "active",
        shift_code: "standard",
        work_timezone: self.default_timezone,
        created_at: now,
        updated_at: now,
      }
      self.upsert_employee(emp)
      emp
    }
  }
}

// ============================================================================
// Leave Types & Policies
// ============================================================================

///|
pub fn Store::list_leave_types(
  self : Store,
) -> Array[LeaveType] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT code, name_zh, name_en, unit_minutes, min_unit_minutes, is_paid, allow_comp_off, comp_off_multiplier, remind_days_json, color, sort_order, active, created_at, updated_at FROM leave_types ORDER BY sort_order ASC, code ASC",
  )
  let out : Array[LeaveType] = []
  try {
    while stmt.step() {
      out.push({
        code: col_str(stmt, 0),
        name_zh: col_str(stmt, 1),
        name_en: col_str(stmt, 2),
        unit_minutes: col_int(stmt, 3),
        min_unit_minutes: col_int(stmt, 4),
        is_paid: col_bool(stmt, 5),
        allow_comp_off: col_bool(stmt, 6),
        comp_off_multiplier: col_double(stmt, 7),
        remind_days: parse_int_array_json(col_str(stmt, 8), [30, 7, 1]),
        color: col_str(stmt, 9),
        sort_order: col_int(stmt, 10),
        active: col_bool(stmt, 11),
        created_at: col_str(stmt, 12),
        updated_at: col_str(stmt, 13),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_leave_type(
  self : Store,
  code : String,
) -> LeaveType? raise @plugin_kit.ApiFail {
  for lt in self.list_leave_types() {
    if lt.code == code {
      return Some(lt)
    }
  }
  None
}

///|
pub fn Store::upsert_leave_type(
  self : Store,
  lt : LeaveType,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO leave_types(code, name_zh, name_en, unit_minutes, min_unit_minutes, is_paid, allow_comp_off, comp_off_multiplier, remind_days_json, color, sort_order, active, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14) ON CONFLICT(code) DO UPDATE SET name_zh=excluded.name_zh, name_en=excluded.name_en, unit_minutes=excluded.unit_minutes, min_unit_minutes=excluded.min_unit_minutes, is_paid=excluded.is_paid, allow_comp_off=excluded.allow_comp_off, comp_off_multiplier=excluded.comp_off_multiplier, remind_days_json=excluded.remind_days_json, color=excluded.color, sort_order=excluded.sort_order, active=excluded.active, updated_at=excluded.updated_at",
  )
  bind_str(stmt, 1, lt.code)
  bind_str(stmt, 2, lt.name_zh)
  bind_str(stmt, 3, lt.name_en)
  bind_int(stmt, 4, lt.unit_minutes)
  bind_int(stmt, 5, lt.min_unit_minutes)
  bind_bool(stmt, 6, lt.is_paid)
  bind_bool(stmt, 7, lt.allow_comp_off)
  bind_double(stmt, 8, lt.comp_off_multiplier)
  bind_str(stmt, 9, int_array_to_json(lt.remind_days).stringify())
  bind_str(stmt, 10, lt.color)
  bind_int(stmt, 11, lt.sort_order)
  bind_bool(stmt, 12, lt.active)
  bind_str(stmt, 13, lt.created_at)
  bind_str(stmt, 14, lt.updated_at)
  run_stmt(stmt)
}

///|
fn read_policy_row(stmt : @sqlite3.Statement) -> PolicyRecord {
  {
    id: col_str(stmt, 0),
    leave_type_code: col_str(stmt, 1),
    version: col_int(stmt, 2),
    name: col_str(stmt, 3),
    scope_type: col_str(stmt, 4),
    scope_target: col_str(stmt, 5),
    cycle_type: col_str(stmt, 6),
    accrual_mode: col_str(stmt, 7),
    tenure_tiers: parse_tenure_tiers_json(col_str(stmt, 8)),
    prorate_hire: col_bool(stmt, 9),
    prorate_resign: col_bool(stmt, 10),
    probation_locked: col_bool(stmt, 11),
    carryover_cap_minutes: col_int(stmt, 12),
    carryover_expiry_days: col_int(stmt, 13),
    expiry_months: col_int(stmt, 14),
    comp_off_multiplier: col_double(stmt, 15),
    negative_limit_minutes: col_int(stmt, 16),
    effective_from: col_str(stmt, 17),
    effective_to: col_str(stmt, 18),
    status: col_str(stmt, 19),
    notes: col_str(stmt, 20),
    created_by: col_int(stmt, 21),
    created_at: col_str(stmt, 22),
    updated_at: col_str(stmt, 23),
  }
}

///|
pub fn Store::list_policies(
  self : Store,
) -> Array[PolicyRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, leave_type_code, version, name, scope_type, scope_target, cycle_type, accrual_mode, tenure_tiers_json, prorate_hire, prorate_resign, probation_locked, carryover_cap_minutes, carryover_expiry_days, expiry_months, comp_off_multiplier, negative_limit_minutes, effective_from, effective_to, status, notes, created_by, created_at, updated_at FROM policies ORDER BY leave_type_code ASC, version DESC, created_at DESC",
  )
  let out : Array[PolicyRecord] = []
  try {
    while stmt.step() {
      out.push(read_policy_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_policy(
  self : Store,
  id : String,
) -> PolicyRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, leave_type_code, version, name, scope_type, scope_target, cycle_type, accrual_mode, tenure_tiers_json, prorate_hire, prorate_resign, probation_locked, carryover_cap_minutes, carryover_expiry_days, expiry_months, comp_off_multiplier, negative_limit_minutes, effective_from, effective_to, status, notes, created_by, created_at, updated_at FROM policies WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let mut out : PolicyRecord? = None
  try {
    if stmt.step() {
      out = Some(read_policy_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::upsert_policy(
  self : Store,
  p : PolicyRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO policies(id, leave_type_code, version, name, scope_type, scope_target, cycle_type, accrual_mode, tenure_tiers_json, prorate_hire, prorate_resign, probation_locked, carryover_cap_minutes, carryover_expiry_days, expiry_months, comp_off_multiplier, negative_limit_minutes, effective_from, effective_to, status, notes, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24) ON CONFLICT(id) DO UPDATE SET name=excluded.name, scope_type=excluded.scope_type, scope_target=excluded.scope_target, cycle_type=excluded.cycle_type, accrual_mode=excluded.accrual_mode, tenure_tiers_json=excluded.tenure_tiers_json, prorate_hire=excluded.prorate_hire, prorate_resign=excluded.prorate_resign, probation_locked=excluded.probation_locked, carryover_cap_minutes=excluded.carryover_cap_minutes, carryover_expiry_days=excluded.carryover_expiry_days, expiry_months=excluded.expiry_months, comp_off_multiplier=excluded.comp_off_multiplier, negative_limit_minutes=excluded.negative_limit_minutes, effective_from=excluded.effective_from, effective_to=excluded.effective_to, status=excluded.status, notes=excluded.notes, updated_at=excluded.updated_at",
  )
  bind_str(stmt, 1, p.id)
  bind_str(stmt, 2, p.leave_type_code)
  bind_int(stmt, 3, p.version)
  bind_str(stmt, 4, p.name)
  bind_str(stmt, 5, p.scope_type)
  bind_str(stmt, 6, p.scope_target)
  bind_str(stmt, 7, p.cycle_type)
  bind_str(stmt, 8, p.accrual_mode)
  bind_str(stmt, 9, tenure_tiers_to_json(p.tenure_tiers).stringify())
  bind_bool(stmt, 10, p.prorate_hire)
  bind_bool(stmt, 11, p.prorate_resign)
  bind_bool(stmt, 12, p.probation_locked)
  bind_int(stmt, 13, p.carryover_cap_minutes)
  bind_int(stmt, 14, p.carryover_expiry_days)
  bind_int(stmt, 15, p.expiry_months)
  bind_double(stmt, 16, p.comp_off_multiplier)
  bind_int(stmt, 17, p.negative_limit_minutes)
  bind_str(stmt, 18, p.effective_from)
  bind_str(stmt, 19, p.effective_to)
  bind_str(stmt, 20, p.status)
  bind_str(stmt, 21, p.notes)
  bind_int(stmt, 22, p.created_by)
  bind_str(stmt, 23, p.created_at)
  bind_str(stmt, 24, p.updated_at)
  run_stmt(stmt)
}

///|
/// Activate a policy version without ever recalculating or modifying closed periods.
/// Previous active policies of the exact same (leave_type_code, scope_type, scope_target)
/// are marked `archived`.
pub fn Store::activate_policy(
  self : Store,
  policy_id : String,
  actor_userid : Int32,
) -> (PolicyRecord, Array[String]) raise @plugin_kit.ApiFail {
  let target = match self.get_policy(policy_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定政策版本")
  }
  let closed_periods = self.list_closed_period_keys()
  let now = @plugin_kit.now_iso()
  let updated = self.with_tx(() => {
    let arch = prepare_stmt(
      self.conn,
      "UPDATE policies SET status = 'archived', updated_at = ?1 WHERE leave_type_code = ?2 AND scope_type = ?3 AND scope_target = ?4 AND status = 'active' AND id != ?5",
    )
    bind_str(arch, 1, now)
    bind_str(arch, 2, target.leave_type_code)
    bind_str(arch, 3, target.scope_type)
    bind_str(arch, 4, target.scope_target)
    bind_str(arch, 5, target.id)
    run_stmt(arch)

    let act = prepare_stmt(
      self.conn,
      "UPDATE policies SET status = 'active', updated_at = ?1 WHERE id = ?2",
    )
    bind_str(act, 1, now)
    bind_str(act, 2, target.id)
    run_stmt(act)

    let next_rec : PolicyRecord = { ..target, status: "active", updated_at: now }
    self.insert_audit(
      "policy.activate",
      actor_userid,
      "policy",
      target.id,
      target.to_json().stringify(),
      next_rec.to_json().stringify(),
      "激活政策版本 v\{target.version}（已关账期保持不变）",
      "",
    )
    next_rec
  })
  (updated, closed_periods)
}

// ============================================================================
// Shifts & Calendar Overrides
// ============================================================================

///|
pub fn Store::list_shifts(
  self : Store,
) -> Array[ShiftDefinition] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, shift_code, name, weekday_mask_json, segments_json, break_minutes, daily_minutes, timezone, is_default, created_at, updated_at FROM shift_segments ORDER BY is_default DESC, shift_code ASC",
  )
  let out : Array[ShiftDefinition] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        shift_code: col_str(stmt, 1),
        name: col_str(stmt, 2),
        weekday_mask: parse_int_array_json(col_str(stmt, 3), [1, 2, 3, 4, 5]),
        segments: parse_shift_segments_json(col_str(stmt, 4)),
        break_minutes: col_int(stmt, 5),
        daily_minutes: col_int(stmt, 6),
        timezone: col_str(stmt, 7),
        is_default: col_bool(stmt, 8),
        created_at: col_str(stmt, 9),
        updated_at: col_str(stmt, 10),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_shift(
  self : Store,
  shift_code : String,
) -> ShiftDefinition raise @plugin_kit.ApiFail {
  let shifts = self.list_shifts()
  for s in shifts {
    if s.shift_code == shift_code {
      return s
    }
  }
  for s in shifts {
    if s.is_default {
      return s
    }
  }
  if !shifts.is_empty() {
    return shifts[0]
  }
  let now = @plugin_kit.now_iso()
  {
    id: "shift_fallback",
    shift_code: "standard",
    name: "标准工时",
    weekday_mask: [1, 2, 3, 4, 5],
    segments: [
      { start: "09:00", end: "13:00", day_offset: 0 },
      { start: "14:00", end: "18:00", day_offset: 0 },
    ],
    break_minutes: 60,
    daily_minutes: 480,
    timezone: self.default_timezone,
    is_default: true,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::upsert_shift(
  self : Store,
  s : ShiftDefinition,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO shift_segments(id, shift_code, name, weekday_mask_json, segments_json, break_minutes, daily_minutes, timezone, is_default, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11) ON CONFLICT(shift_code) DO UPDATE SET name=excluded.name, weekday_mask_json=excluded.weekday_mask_json, segments_json=excluded.segments_json, break_minutes=excluded.break_minutes, daily_minutes=excluded.daily_minutes, timezone=excluded.timezone, is_default=excluded.is_default, updated_at=excluded.updated_at",
  )
  bind_str(stmt, 1, s.id)
  bind_str(stmt, 2, s.shift_code)
  bind_str(stmt, 3, s.name)
  bind_str(stmt, 4, int_array_to_json(s.weekday_mask).stringify())
  bind_str(stmt, 5, shift_segments_to_json(s.segments).stringify())
  bind_int(stmt, 6, s.break_minutes)
  bind_int(stmt, 7, s.daily_minutes)
  bind_str(stmt, 8, s.timezone)
  bind_bool(stmt, 9, s.is_default)
  bind_str(stmt, 10, s.created_at)
  bind_str(stmt, 11, s.updated_at)
  run_stmt(stmt)
}

///|
pub fn Store::list_calendar_overrides(
  self : Store,
) -> Array[CalendarOverride] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, calendar_date, day_type, name, shift_code, source, created_at FROM calendar_overrides ORDER BY calendar_date ASC",
  )
  let out : Array[CalendarOverride] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        calendar_date: col_str(stmt, 1),
        day_type: col_str(stmt, 2),
        name: col_str(stmt, 3),
        shift_code: col_str(stmt, 4),
        source: col_str(stmt, 5),
        created_at: col_str(stmt, 6),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::calendar_override_map(
  self : Store,
) -> Map[String, CalendarOverride] raise @plugin_kit.ApiFail {
  let m : Map[String, CalendarOverride] = Map([])
  for o in self.list_calendar_overrides() {
    m[o.calendar_date] = o
  }
  m
}

///|
pub fn Store::upsert_calendar_override(
  self : Store,
  ov : CalendarOverride,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO calendar_overrides(id, calendar_date, day_type, name, shift_code, source, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(calendar_date) DO UPDATE SET day_type=excluded.day_type, name=excluded.name, shift_code=excluded.shift_code, source=excluded.source",
  )
  bind_str(stmt, 1, ov.id)
  bind_str(stmt, 2, ov.calendar_date)
  bind_str(stmt, 3, ov.day_type)
  bind_str(stmt, 4, ov.name)
  bind_str(stmt, 5, ov.shift_code)
  bind_str(stmt, 6, ov.source)
  bind_str(stmt, 7, ov.created_at)
  run_stmt(stmt)
}

///|
pub fn Store::delete_calendar_override(
  self : Store,
  calendar_date : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM calendar_overrides WHERE calendar_date = ?1",
  )
  bind_str(stmt, 1, calendar_date)
  run_stmt(stmt)
}

// ============================================================================
// Accounts, Grants (FEFO Buckets), Ledger
// ============================================================================

///|
pub fn Store::ensure_account(
  self : Store,
  userid : Int32,
  leave_type_code : String,
) -> String raise @plugin_kit.ApiFail {
  let sel = prepare_stmt(
    self.conn,
    "SELECT id FROM accounts WHERE userid = ?1 AND leave_type_code = ?2",
  )
  bind_int(sel, 1, userid)
  bind_str(sel, 2, leave_type_code)
  let mut found = ""
  try {
    if sel.step() {
      found = col_str(sel, 0)
    }
  } catch {
    e => {
      sel.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  sel.finalize() catch { _ => () }
  if found != "" {
    return found
  }
  let id = "acc_\{userid}_\{leave_type_code}"
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO accounts(id, userid, leave_type_code, version, created_at, updated_at) VALUES (?1,?2,?3,1,?4,?5)",
  )
  bind_str(ins, 1, id)
  bind_int(ins, 2, userid)
  bind_str(ins, 3, leave_type_code)
  bind_str(ins, 4, now)
  bind_str(ins, 5, now)
  run_stmt(ins)
  id
}

///|
fn read_grant_row(stmt : @sqlite3.Statement) -> GrantBucket {
  {
    id: col_str(stmt, 0),
    account_id: col_str(stmt, 1),
    userid: col_int(stmt, 2),
    leave_type_code: col_str(stmt, 3),
    period_key: col_str(stmt, 4),
    source_type: col_str(stmt, 5),
    source_ref: col_str(stmt, 6),
    original_minutes: col_int(stmt, 7),
    used_minutes: col_int(stmt, 8),
    held_minutes: col_int(stmt, 9),
    expired_minutes: col_int(stmt, 10),
    effective_date: col_str(stmt, 11),
    expiry_date: col_str(stmt, 12),
    status: col_str(stmt, 13),
    policy_version_id: col_str(stmt, 14),
    notes: col_str(stmt, 15),
    created_by: col_int(stmt, 16),
    created_at: col_str(stmt, 17),
    updated_at: col_str(stmt, 18),
  }
}

///|
pub fn Store::list_grants(
  self : Store,
  userid~ : Int32 = 0,
  leave_type_code~ : String = "",
) -> Array[GrantBucket] raise @plugin_kit.ApiFail {
  let sql = if userid > 0 && leave_type_code != "" {
    "SELECT id, account_id, userid, leave_type_code, period_key, source_type, source_ref, original_minutes, used_minutes, held_minutes, expired_minutes, effective_date, expiry_date, status, policy_version_id, notes, created_by, created_at, updated_at FROM grants WHERE userid = ?1 AND leave_type_code = ?2 ORDER BY CASE WHEN expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC, effective_date ASC, created_at ASC"
  } else if userid > 0 {
    "SELECT id, account_id, userid, leave_type_code, period_key, source_type, source_ref, original_minutes, used_minutes, held_minutes, expired_minutes, effective_date, expiry_date, status, policy_version_id, notes, created_by, created_at, updated_at FROM grants WHERE userid = ?1 ORDER BY CASE WHEN expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC, effective_date ASC, created_at ASC"
  } else if leave_type_code != "" {
    "SELECT id, account_id, userid, leave_type_code, period_key, source_type, source_ref, original_minutes, used_minutes, held_minutes, expired_minutes, effective_date, expiry_date, status, policy_version_id, notes, created_by, created_at, updated_at FROM grants WHERE leave_type_code = ?1 ORDER BY userid ASC, CASE WHEN expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC"
  } else {
    "SELECT id, account_id, userid, leave_type_code, period_key, source_type, source_ref, original_minutes, used_minutes, held_minutes, expired_minutes, effective_date, expiry_date, status, policy_version_id, notes, created_by, created_at, updated_at FROM grants ORDER BY userid ASC, CASE WHEN expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if userid > 0 && leave_type_code != "" {
    bind_int(stmt, 1, userid)
    bind_str(stmt, 2, leave_type_code)
  } else if userid > 0 {
    bind_int(stmt, 1, userid)
  } else if leave_type_code != "" {
    bind_str(stmt, 1, leave_type_code)
  }
  let out : Array[GrantBucket] = []
  try {
    while stmt.step() {
      out.push(read_grant_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_grant(
  self : Store,
  grant_id : String,
) -> GrantBucket? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, account_id, userid, leave_type_code, period_key, source_type, source_ref, original_minutes, used_minutes, held_minutes, expired_minutes, effective_date, expiry_date, status, policy_version_id, notes, created_by, created_at, updated_at FROM grants WHERE id = ?1",
  )
  bind_str(stmt, 1, grant_id)
  let mut out : GrantBucket? = None
  try {
    if stmt.step() {
      out = Some(read_grant_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::insert_grant(
  self : Store,
  g : GrantBucket,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO grants(id, account_id, userid, leave_type_code, period_key, source_type, source_ref, original_minutes, used_minutes, held_minutes, expired_minutes, effective_date, expiry_date, status, policy_version_id, notes, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)",
  )
  bind_str(stmt, 1, g.id)
  bind_str(stmt, 2, g.account_id)
  bind_int(stmt, 3, g.userid)
  bind_str(stmt, 4, g.leave_type_code)
  bind_str(stmt, 5, g.period_key)
  bind_str(stmt, 6, g.source_type)
  bind_str(stmt, 7, g.source_ref)
  bind_int(stmt, 8, g.original_minutes)
  bind_int(stmt, 9, g.used_minutes)
  bind_int(stmt, 10, g.held_minutes)
  bind_int(stmt, 11, g.expired_minutes)
  bind_str(stmt, 12, g.effective_date)
  bind_str(stmt, 13, g.expiry_date)
  bind_str(stmt, 14, g.status)
  bind_str(stmt, 15, g.policy_version_id)
  bind_str(stmt, 16, g.notes)
  bind_int(stmt, 17, g.created_by)
  bind_str(stmt, 18, g.created_at)
  bind_str(stmt, 19, g.updated_at)
  run_stmt(stmt)
}

///|
pub fn Store::update_grant_balances(
  self : Store,
  grant_id : String,
  used_minutes : Int32,
  held_minutes : Int32,
  expired_minutes : Int32,
  status : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE grants SET used_minutes = ?1, held_minutes = ?2, expired_minutes = ?3, status = ?4, updated_at = ?5 WHERE id = ?6",
  )
  bind_int(stmt, 1, used_minutes)
  bind_int(stmt, 2, held_minutes)
  bind_int(stmt, 3, expired_minutes)
  bind_str(stmt, 4, status)
  bind_str(stmt, 5, updated_at)
  bind_str(stmt, 6, grant_id)
  run_stmt(stmt)
}

///|
pub fn Store::compute_available_minutes(
  self : Store,
  userid : Int32,
  leave_type_code : String,
  as_of : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let grants = self.list_grants(userid~, leave_type_code~)
  let mut total : Int32 = 0
  for g in grants {
    total += g.available_minutes(as_of)
  }
  total
}

///|
pub fn Store::insert_ledger(
  self : Store,
  l : LedgerEntry,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO ledger(id, account_id, userid, leave_type_code, entry_type, delta_minutes, balance_after_minutes, grant_id, hold_id, source_ref, period_key, reason, operator_userid, reviewer_userid, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
  )
  bind_str(stmt, 1, l.id)
  bind_str(stmt, 2, l.account_id)
  bind_int(stmt, 3, l.userid)
  bind_str(stmt, 4, l.leave_type_code)
  bind_str(stmt, 5, l.entry_type)
  bind_int(stmt, 6, l.delta_minutes)
  bind_int(stmt, 7, l.balance_after_minutes)
  bind_str(stmt, 8, l.grant_id)
  bind_str(stmt, 9, l.hold_id)
  bind_str(stmt, 10, l.source_ref)
  bind_str(stmt, 11, l.period_key)
  bind_str(stmt, 12, l.reason)
  bind_int(stmt, 13, l.operator_userid)
  bind_int(stmt, 14, l.reviewer_userid)
  bind_str(stmt, 15, l.created_at)
  run_stmt(stmt)
}

///|
pub fn Store::list_ledger(
  self : Store,
  userid~ : Int32 = 0,
  leave_type_code~ : String = "",
  limit~ : Int32 = 200,
) -> Array[LedgerEntry] raise @plugin_kit.ApiFail {
  let sql = if userid > 0 && leave_type_code != "" {
    "SELECT id, account_id, userid, leave_type_code, entry_type, delta_minutes, balance_after_minutes, grant_id, hold_id, source_ref, period_key, reason, operator_userid, reviewer_userid, created_at FROM ledger WHERE userid = ?1 AND leave_type_code = ?2 ORDER BY created_at DESC, rowid DESC LIMIT ?3"
  } else if userid > 0 {
    "SELECT id, account_id, userid, leave_type_code, entry_type, delta_minutes, balance_after_minutes, grant_id, hold_id, source_ref, period_key, reason, operator_userid, reviewer_userid, created_at FROM ledger WHERE userid = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ?2"
  } else if leave_type_code != "" {
    "SELECT id, account_id, userid, leave_type_code, entry_type, delta_minutes, balance_after_minutes, grant_id, hold_id, source_ref, period_key, reason, operator_userid, reviewer_userid, created_at FROM ledger WHERE leave_type_code = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ?2"
  } else {
    "SELECT id, account_id, userid, leave_type_code, entry_type, delta_minutes, balance_after_minutes, grant_id, hold_id, source_ref, period_key, reason, operator_userid, reviewer_userid, created_at FROM ledger ORDER BY created_at DESC, rowid DESC LIMIT ?1"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if userid > 0 && leave_type_code != "" {
    bind_int(stmt, 1, userid)
    bind_str(stmt, 2, leave_type_code)
    bind_int(stmt, 3, limit)
  } else if userid > 0 {
    bind_int(stmt, 1, userid)
    bind_int(stmt, 2, limit)
  } else if leave_type_code != "" {
    bind_str(stmt, 1, leave_type_code)
    bind_int(stmt, 2, limit)
  } else {
    bind_int(stmt, 1, limit)
  }
  let out : Array[LedgerEntry] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        account_id: col_str(stmt, 1),
        userid: col_int(stmt, 2),
        leave_type_code: col_str(stmt, 3),
        entry_type: col_str(stmt, 4),
        delta_minutes: col_int(stmt, 5),
        balance_after_minutes: col_int(stmt, 6),
        grant_id: col_str(stmt, 7),
        hold_id: col_str(stmt, 8),
        source_ref: col_str(stmt, 9),
        period_key: col_str(stmt, 10),
        reason: col_str(stmt, 11),
        operator_userid: col_int(stmt, 12),
        reviewer_userid: col_int(stmt, 13),
        created_at: col_str(stmt, 14),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

// ============================================================================
// Holds & Allocations (FEFO Hold -> Consume / Release -> Partial/Full Refund)
// ============================================================================

///|
fn read_hold_row(stmt : @sqlite3.Statement) -> HoldRecord {
  {
    id: col_str(stmt, 0),
    userid: col_int(stmt, 1),
    leave_type_code: col_str(stmt, 2),
    source_system: col_str(stmt, 3),
    external_id: col_str(stmt, 4),
    external_version: col_str(stmt, 5),
    start_at: col_str(stmt, 6),
    end_at: col_str(stmt, 7),
    total_minutes: col_int(stmt, 8),
    refunded_minutes: col_int(stmt, 9),
    status: col_str(stmt, 10),
    breakdown_json: col_str(stmt, 11),
    reason: col_str(stmt, 12),
    created_by: col_int(stmt, 13),
    created_at: col_str(stmt, 14),
    updated_at: col_str(stmt, 15),
  }
}

///|
pub fn Store::list_holds(
  self : Store,
  userid~ : Int32 = 0,
  status~ : String = "",
) -> Array[HoldRecord] raise @plugin_kit.ApiFail {
  let sql = if userid > 0 && status != "" {
    "SELECT id, userid, leave_type_code, source_system, external_id, external_version, start_at, end_at, total_minutes, refunded_minutes, status, breakdown_json, reason, created_by, created_at, updated_at FROM holds WHERE userid = ?1 AND status = ?2 ORDER BY start_at DESC"
  } else if userid > 0 {
    "SELECT id, userid, leave_type_code, source_system, external_id, external_version, start_at, end_at, total_minutes, refunded_minutes, status, breakdown_json, reason, created_by, created_at, updated_at FROM holds WHERE userid = ?1 ORDER BY start_at DESC"
  } else if status != "" {
    "SELECT id, userid, leave_type_code, source_system, external_id, external_version, start_at, end_at, total_minutes, refunded_minutes, status, breakdown_json, reason, created_by, created_at, updated_at FROM holds WHERE status = ?1 ORDER BY start_at DESC"
  } else {
    "SELECT id, userid, leave_type_code, source_system, external_id, external_version, start_at, end_at, total_minutes, refunded_minutes, status, breakdown_json, reason, created_by, created_at, updated_at FROM holds ORDER BY start_at DESC LIMIT 300"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if userid > 0 && status != "" {
    bind_int(stmt, 1, userid)
    bind_str(stmt, 2, status)
  } else if userid > 0 {
    bind_int(stmt, 1, userid)
  } else if status != "" {
    bind_str(stmt, 1, status)
  }
  let out : Array[HoldRecord] = []
  try {
    while stmt.step() {
      out.push(read_hold_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_hold(
  self : Store,
  id : String,
) -> HoldRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, leave_type_code, source_system, external_id, external_version, start_at, end_at, total_minutes, refunded_minutes, status, breakdown_json, reason, created_by, created_at, updated_at FROM holds WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let mut out : HoldRecord? = None
  try {
    if stmt.step() {
      out = Some(read_hold_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_hold_by_external(
  self : Store,
  source_system : String,
  external_id : String,
  external_version : String,
) -> HoldRecord? raise @plugin_kit.ApiFail {
  if external_id == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, leave_type_code, source_system, external_id, external_version, start_at, end_at, total_minutes, refunded_minutes, status, breakdown_json, reason, created_by, created_at, updated_at FROM holds WHERE source_system = ?1 AND external_id = ?2 AND external_version = ?3 LIMIT 1",
  )
  bind_str(stmt, 1, source_system)
  bind_str(stmt, 2, external_id)
  bind_str(stmt, 3, external_version)
  let mut out : HoldRecord? = None
  try {
    if stmt.step() {
      out = Some(read_hold_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_allocations_for_hold(
  self : Store,
  hold_id : String,
) -> Array[AllocationRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, hold_id, grant_id, minutes, refunded_minutes, status, created_at, updated_at FROM allocations WHERE hold_id = ?1 ORDER BY rowid ASC",
  )
  bind_str(stmt, 1, hold_id)
  let out : Array[AllocationRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        hold_id: col_str(stmt, 1),
        grant_id: col_str(stmt, 2),
        minutes: col_int(stmt, 3),
        refunded_minutes: col_int(stmt, 4),
        status: col_str(stmt, 5),
        created_at: col_str(stmt, 6),
        updated_at: col_str(stmt, 7),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Simulate leave duration & FEFO bucket allocation without mutating DB.
pub fn Store::simulate_leave(
  self : Store,
  userid : Int32,
  leave_type_code : String,
  start_at : String,
  end_at : String,
  as_of~ : String = "",
  shift_code_override~ : String = "",
  exclude_hold_id~ : String = "",
) -> SimulationResult raise @plugin_kit.ApiFail {
  let ref_date = if as_of == "" { today_iso_date() } else { as_of }
  let lt = match self.get_leave_type(leave_type_code) {
    Some(t) => t
    None => raise @plugin_kit.BadRequest("INVALID_LEAVE_TYPE", "未知假种代码")
  }
  let emp = self.get_employee(userid)
  let shift_code = if shift_code_override != "" {
    shift_code_override
  } else {
    match emp {
      Some(e) if e.shift_code != "" => e.shift_code
      _ => "standard"
    }
  }
  let shift = self.get_shift(shift_code)
  let overrides = self.calendar_override_map()
  let all_holds = self.list_holds(userid~)
  let occupied : Array[HoldRecord] = []
  for h in all_holds {
    if h.id != exclude_hold_id {
      occupied.push(h)
    }
  }

  let (raw_min, breakdown) = calculate_leave_breakdown(
    start_at, end_at, shift, overrides, occupied,
  )
  let rounded = round_up_to_min_unit(raw_min, lt.min_unit_minutes)
  let grants = self.list_grants(userid~, leave_type_code~)
  let leave_start_date = if start_at.length() >= 10 {
    start_at[0:10].to_owned()
  } else {
    ref_date
  }
  let available = self.compute_available_minutes(
    userid, leave_type_code, ref_date,
  )
  let dept_id = match emp {
    Some(e) => e.department_id
    None => 0
  }
  let policies = self.list_policies()
  let neg_limit = match
    resolve_effective_policy(
      policies, leave_type_code, userid, dept_id, ref_date,
    ) {
    Some(p) => p.negative_limit_minutes
    None => 0
  }
  let (bucket_plan, shortfall) = plan_fefo_allocation(
    grants,
    rounded,
    ref_date,
    leave_start_date~,
  )
  let warnings : Array[String] = []
  if rounded == 0 {
    warnings.push("所选时间段内无可扣减工作时长（可能全为休息日、节假日或已占用）")
  }
  if shortfall > 0 && shortfall <= neg_limit {
    warnings.push("余额不足 \{shortfall} 分钟，在政策允许透支上限内")
  } else if shortfall > neg_limit {
    warnings.push("余额不足，缺口 \{shortfall} 分钟（超过负额上限 \{neg_limit} 分钟）")
  }
  let unit = if lt.unit_minutes > 0 { lt.unit_minutes } else { 480 }
  {
    userid,
    leave_type_code,
    shift_code: shift.shift_code,
    start_at,
    end_at,
    total_minutes: raw_min,
    rounded_minutes: rounded,
    unit_minutes: unit,
    hours: round_2(rounded.to_double() / 60.0),
    days: round_2(rounded.to_double() / unit.to_double()),
    available_minutes: available,
    negative_limit_minutes: neg_limit,
    sufficient: shortfall <= neg_limit,
    shortfall_minutes: shortfall,
    daily_breakdown: breakdown,
    bucket_plan,
    warnings,
  }
}

///|
/// Create a leave hold (or direct consumption when `auto_consume=true`) atomically
/// with strict FEFO bucket allocation.
pub fn Store::create_hold(
  self : Store,
  id : String,
  userid : Int32,
  leave_type_code : String,
  start_at : String,
  end_at : String,
  source_system~ : String = "manual",
  external_id~ : String = "",
  external_version~ : String = "",
  explicit_minutes~ : Int32 = 0,
  reason~ : String = "",
  actor_userid~ : Int32 = 0,
  as_of~ : String = "",
  auto_consume~ : Bool = false,
) -> HoldRecord raise @plugin_kit.ApiFail {
  let ref_date = if as_of == "" { today_iso_date() } else { as_of }
  let now = @plugin_kit.now_iso()
  let period_key = if start_at.length() >= 4 {
    start_at[0:4].to_owned()
  } else if ref_date.length() >= 4 {
    ref_date[0:4].to_owned()
  } else {
    "2026"
  }
  if self.is_period_closed(period_key, leave_type_code) {
    raise @plugin_kit.Conflict(
      "PERIOD_CLOSED",
      "期间 \{period_key} 已关账，禁止直接扣减，请在开放期通过调账冲正",
    )
  }

  // Idempotency check by external key
  if external_id != "" {
    match self.get_hold_by_external(source_system, external_id, external_version) {
      Some(existing) => return existing
      None => ()
    }
  }

  let sim = self.simulate_leave(
    userid, leave_type_code, start_at, end_at, as_of=ref_date,
  )
  let target_min = if explicit_minutes > 0 {
    explicit_minutes
  } else {
    sim.rounded_minutes
  }
  if target_min <= 0 {
    raise @plugin_kit.BadRequest("ZERO_DURATION", "计算扣减时长为 0 分钟，无需冻结或扣减")
  }

  let breakdown_json = Json::array(
    sim.daily_breakdown.map(d => d.to_json()),
  ).stringify()

  self.with_tx(() => {
    let account_id = self.ensure_account(userid, leave_type_code)
    let grants = self.list_grants(userid~, leave_type_code~)
    let leave_start_date = if start_at.length() >= 10 {
      start_at[0:10].to_owned()
    } else {
      ref_date
    }
    let (plan, shortfall) = plan_fefo_allocation(
      grants,
      target_min,
      ref_date,
      leave_start_date~,
    )
    if shortfall > sim.negative_limit_minutes {
      raise @plugin_kit.Conflict(
        "INSUFFICIENT_BALANCE",
        "可用余额不足，缺口 \{shortfall} 分钟（允许负额上限 \{sim.negative_limit_minutes} 分钟）",
      )
    }

    let hold_status = if auto_consume { "consumed" } else { "held" }
    let hold : HoldRecord = {
      id,
      userid,
      leave_type_code,
      source_system,
      external_id,
      external_version,
      start_at,
      end_at,
      total_minutes: target_min,
      refunded_minutes: 0,
      status: hold_status,
      breakdown_json,
      reason,
      created_by: actor_userid,
      created_at: now,
      updated_at: now,
    }
    let ins_h = prepare_stmt(
      self.conn,
      "INSERT INTO holds(id, userid, leave_type_code, source_system, external_id, external_version, start_at, end_at, total_minutes, refunded_minutes, status, breakdown_json, reason, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,0,?10,?11,?12,?13,?14,?15)",
    )
    bind_str(ins_h, 1, hold.id)
    bind_int(ins_h, 2, hold.userid)
    bind_str(ins_h, 3, hold.leave_type_code)
    bind_str(ins_h, 4, hold.source_system)
    bind_str(ins_h, 5, hold.external_id)
    bind_str(ins_h, 6, hold.external_version)
    bind_str(ins_h, 7, hold.start_at)
    bind_str(ins_h, 8, hold.end_at)
    bind_int(ins_h, 9, hold.total_minutes)
    bind_str(ins_h, 10, hold.status)
    bind_str(ins_h, 11, hold.breakdown_json)
    bind_str(ins_h, 12, hold.reason)
    bind_int(ins_h, 13, hold.created_by)
    bind_str(ins_h, 14, hold.created_at)
    bind_str(ins_h, 15, hold.updated_at)
    run_stmt(ins_h)

    let mut idx : Int32 = 0
    for item in plan {
      let grant_id = item.0
      let take = item.2
      idx += 1
      let g = match self.get_grant(grant_id) {
        Some(gb) => gb
        None => raise @plugin_kit.Internal("Grant bucket disappeared")
      }
      let next_used = if auto_consume {
        g.used_minutes + take
      } else {
        g.used_minutes
      }
      let next_held = if auto_consume {
        g.held_minutes
      } else {
        g.held_minutes + take
      }
      let rem_after = g.original_minutes -
        next_used -
        next_held -
        g.expired_minutes
      let next_status = if rem_after <= 0 && next_held == 0 {
        "exhausted"
      } else {
        "active"
      }
      self.update_grant_balances(
        grant_id, next_used, next_held, g.expired_minutes, next_status, now,
      )
      let alloc_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO allocations(id, hold_id, grant_id, minutes, refunded_minutes, status, created_at, updated_at) VALUES (?1,?2,?3,?4,0,?5,?6,?7)",
      )
      bind_str(alloc_stmt, 1, "al_\{hold.id}_\{idx}")
      bind_str(alloc_stmt, 2, hold.id)
      bind_str(alloc_stmt, 3, grant_id)
      bind_int(alloc_stmt, 4, take)
      bind_str(alloc_stmt, 5, hold_status)
      bind_str(alloc_stmt, 6, now)
      bind_str(alloc_stmt, 7, now)
      run_stmt(alloc_stmt)
    }

    let bal_after = self.compute_available_minutes(
      userid, leave_type_code, ref_date,
    )
    self.insert_ledger({
      id: "led_\{hold.id}",
      account_id,
      userid,
      leave_type_code,
      entry_type: if auto_consume { "consume" } else { "hold" },
      delta_minutes: -target_min,
      balance_after_minutes: bal_after,
      grant_id: if !plan.is_empty() { plan[0].0 } else { "" },
      hold_id: hold.id,
      source_ref: if external_id != "" {
        "\{source_system}:\{external_id}:\{external_version}"
      } else {
        hold.id
      },
      period_key,
      reason: if reason != "" {
        reason
      } else if auto_consume {
        "请假审批通过核销"
      } else {
        "请假申请冻结占用"
      },
      operator_userid: actor_userid,
      reviewer_userid: 0,
      created_at: now,
    })
    self.insert_audit(
      if auto_consume { "hold.consume_direct" } else { "hold.create" },
      actor_userid,
      "hold",
      hold.id,
      "",
      hold.to_json().stringify(),
      reason,
      "",
    )
    hold
  })
}

///|
/// Transition a `held` reservation to `consumed` (approved deduction).
pub fn Store::consume_hold(
  self : Store,
  hold_id : String,
  actor_userid : Int32,
  as_of~ : String = "",
) -> HoldRecord raise @plugin_kit.ApiFail {
  let ref_date = if as_of == "" { today_iso_date() } else { as_of }
  let now = @plugin_kit.now_iso()
  self.with_tx(() => {
    let hold = match self.get_hold(hold_id) {
      Some(h) => h
      None => raise @plugin_kit.NotFound("未找到冻结记录")
    }
    if hold.status == "consumed" {
      return hold
    }
    if hold.status != "held" {
      raise @plugin_kit.Conflict(
        "INVALID_HOLD_STATE",
        "当前状态为 \{hold.status}，无法核销",
      )
    }
    let allocs = self.list_allocations_for_hold(hold_id)
    for al in allocs {
      if al.status != "held" {
        continue
      }
      if self.get_grant(al.grant_id) is Some(g) {
        let next_held = if g.held_minutes >= al.minutes {
          g.held_minutes - al.minutes
        } else {
          0
        }
        let next_used = g.used_minutes + al.minutes
        let rem = g.original_minutes -
          next_used -
          next_held -
          g.expired_minutes
        let next_status = if rem <= 0 && next_held == 0 {
          "exhausted"
        } else {
          g.status
        }
        self.update_grant_balances(
          g.id, next_used, next_held, g.expired_minutes, next_status, now,
        )
      }
      let up_al = prepare_stmt(
        self.conn,
        "UPDATE allocations SET status = 'consumed', updated_at = ?1 WHERE id = ?2",
      )
      bind_str(up_al, 1, now)
      bind_str(up_al, 2, al.id)
      run_stmt(up_al)
    }
    let up_h = prepare_stmt(
      self.conn,
      "UPDATE holds SET status = 'consumed', updated_at = ?1 WHERE id = ?2",
    )
    bind_str(up_h, 1, now)
    bind_str(up_h, 2, hold_id)
    run_stmt(up_h)

    let account_id = self.ensure_account(hold.userid, hold.leave_type_code)
    let bal_after = self.compute_available_minutes(
      hold.userid,
      hold.leave_type_code,
      ref_date,
    )
    self.insert_ledger({
      id: "led_cons_\{hold_id}",
      account_id,
      userid: hold.userid,
      leave_type_code: hold.leave_type_code,
      entry_type: "consume",
      delta_minutes: 0,
      balance_after_minutes: bal_after,
      grant_id: "",
      hold_id,
      source_ref: hold.external_id,
      period_key: if hold.start_at.length() >= 4 {
        hold.start_at[0:4].to_owned()
      } else {
        ""
      },
      reason: "冻结转正式核销（总计 \{hold.total_minutes} 分钟）",
      operator_userid: actor_userid,
      reviewer_userid: 0,
      created_at: now,
    })
    self.insert_audit(
      "hold.consume",
      actor_userid,
      "hold",
      hold_id,
      hold.status,
      "consumed",
      "审批通过核销",
      "",
    )
    { ..hold, status: "consumed", updated_at: now }
  })
}

///|
/// Release a `held` reservation (e.g. rejected/withdrawn).
/// CRITICAL: If a bucket's expiry_date has already passed (`as_of > expiry_date`),
/// released minutes immediately transition to `expired_minutes` instead of returning to available balance.
pub fn Store::release_hold(
  self : Store,
  hold_id : String,
  actor_userid : Int32,
  reason~ : String = "驳回/撤回释放冻结",
  as_of~ : String = "",
) -> (HoldRecord, Int32, Int32) raise @plugin_kit.ApiFail {
  let ref_date = if as_of == "" { today_iso_date() } else { as_of }
  let now = @plugin_kit.now_iso()
  self.with_tx(() => {
    let hold = match self.get_hold(hold_id) {
      Some(h) => h
      None => raise @plugin_kit.NotFound("未找到冻结记录")
    }
    if hold.status != "held" {
      raise @plugin_kit.Conflict(
        "INVALID_HOLD_STATE",
        "当前状态为 \{hold.status}，无法释放冻结",
      )
    }
    let allocs = self.list_allocations_for_hold(hold_id)
    let mut restored_total : Int32 = 0
    let mut expired_total : Int32 = 0
    let account_id = self.ensure_account(hold.userid, hold.leave_type_code)

    for al in allocs {
      if al.status != "held" {
        continue
      }
      if self.get_grant(al.grant_id) is Some(g) {
        let next_held = if g.held_minutes >= al.minutes {
          g.held_minutes - al.minutes
        } else {
          0
        }
        let is_expired = g.expiry_date != "" && ref_date > g.expiry_date
        let next_exp = if is_expired {
          g.expired_minutes + al.minutes
        } else {
          g.expired_minutes
        }
        if is_expired {
          expired_total += al.minutes
        } else {
          restored_total += al.minutes
        }
        let rem = g.original_minutes - g.used_minutes - next_held - next_exp
        let next_status = if is_expired && next_held == 0 {
          "expired"
        } else if rem > 0 {
          "active"
        } else {
          "exhausted"
        }
        self.update_grant_balances(
          g.id, g.used_minutes, next_held, next_exp, next_status, now,
        )
      }
      let up_al = prepare_stmt(
        self.conn,
        "UPDATE allocations SET status = 'released', updated_at = ?1 WHERE id = ?2",
      )
      bind_str(up_al, 1, now)
      bind_str(up_al, 2, al.id)
      run_stmt(up_al)
    }

    let up_h = prepare_stmt(
      self.conn,
      "UPDATE holds SET status = 'released', updated_at = ?1 WHERE id = ?2",
    )
    bind_str(up_h, 1, now)
    bind_str(up_h, 2, hold_id)
    run_stmt(up_h)

    let bal_after = self.compute_available_minutes(
      hold.userid,
      hold.leave_type_code,
      ref_date,
    )
    if restored_total > 0 {
      self.insert_ledger({
        id: "led_rel_\{hold_id}",
        account_id,
        userid: hold.userid,
        leave_type_code: hold.leave_type_code,
        entry_type: "release",
        delta_minutes: restored_total,
        balance_after_minutes: bal_after,
        grant_id: "",
        hold_id,
        source_ref: hold.external_id,
        period_key: if hold.start_at.length() >= 4 {
          hold.start_at[0:4].to_owned()
        } else {
          ""
        },
        reason,
        operator_userid: actor_userid,
        reviewer_userid: 0,
        created_at: now,
      })
    }
    if expired_total > 0 {
      self.insert_ledger({
        id: "led_relexp_\{hold_id}",
        account_id,
        userid: hold.userid,
        leave_type_code: hold.leave_type_code,
        entry_type: "refund_expired",
        delta_minutes: 0,
        balance_after_minutes: bal_after,
        grant_id: "",
        hold_id,
        source_ref: hold.external_id,
        period_key: if hold.start_at.length() >= 4 {
          hold.start_at[0:4].to_owned()
        } else {
          ""
        },
        reason: "冻结释放时原分桶已过期，\{expired_total} 分钟立即转入失效（不延寿）",
        operator_userid: actor_userid,
        reviewer_userid: 0,
        created_at: now,
      })
    }
    self.insert_audit(
      "hold.release",
      actor_userid,
      "hold",
      hold_id,
      hold.status,
      "released",
      "\{reason} (恢复=\{restored_total}m, 过期转失效=\{expired_total}m)",
      "",
    )
    ({ ..hold, status: "released", updated_at: now }, restored_total, expired_total)
  })
}

///|
/// Partial or full cancellation/refund (销假冲回) of a consumed leave deduction.
/// CRITICAL BLOCKING INVARIANT #3:
/// Returned minutes trace back to their original grant buckets.
/// If a bucket's `expiry_date` has already passed (`as_of > expiry_date`),
/// the returned minutes DO NOT extend the bucket's expiry and DO NOT restore available balance;
/// they are immediately recorded as `expired_minutes` with ledger entry `refund_expired`.
pub fn Store::refund_hold(
  self : Store,
  hold_id : String,
  refund_minutes : Int32,
  actor_userid : Int32,
  reason~ : String = "销假冲回",
  as_of~ : String = "",
) -> (HoldRecord, Int32, Int32) raise @plugin_kit.ApiFail {
  let ref_date = if as_of == "" { today_iso_date() } else { as_of }
  let now = @plugin_kit.now_iso()
  self.with_tx(() => {
    let hold = match self.get_hold(hold_id) {
      Some(h) => h
      None => raise @plugin_kit.NotFound("未找到核销记录")
    }
    if hold.status != "consumed" && hold.status != "partially_refunded" {
      raise @plugin_kit.Conflict(
        "INVALID_HOLD_STATE",
        "仅已核销或部分销假记录可执行销假冲回（当前：\{hold.status}）",
      )
    }
    let refundable = hold.total_minutes - hold.refunded_minutes
    if refundable <= 0 {
      raise @plugin_kit.Conflict("ALREADY_REFUNDED", "该笔记录已全部销假冲回")
    }
    let target = if refund_minutes <= 0 || refund_minutes > refundable {
      refundable
    } else {
      refund_minutes
    }

    // Walk allocations in original FEFO order (earliest expiring first so expired buckets are accurately accounted)
    let allocs = self.list_allocations_for_hold(hold_id)
    let mut left = target
    let mut restored_total : Int32 = 0
    let mut expired_total : Int32 = 0
    let account_id = self.ensure_account(hold.userid, hold.leave_type_code)

    for al in allocs {
      if left <= 0 {
        break
      }
      let al_rem = al.minutes - al.refunded_minutes
      if al_rem <= 0 {
        continue
      }
      let give = if al_rem >= left { left } else { al_rem }
      left -= give

      if self.get_grant(al.grant_id) is Some(g) {
        let next_used = if g.used_minutes >= give {
          g.used_minutes - give
        } else {
          0
        }
        let is_expired = g.expiry_date != "" && ref_date > g.expiry_date
        let next_exp = if is_expired {
          g.expired_minutes + give
        } else {
          g.expired_minutes
        }
        if is_expired {
          expired_total += give
        } else {
          restored_total += give
        }
        let rem_avail = g.original_minutes -
          next_used -
          g.held_minutes -
          next_exp
        let next_status = if is_expired && g.held_minutes == 0 {
          "expired"
        } else if rem_avail > 0 {
          "active"
        } else {
          "exhausted"
        }
        self.update_grant_balances(
          g.id, next_used, g.held_minutes, next_exp, next_status, now,
        )
      }

      let next_al_ref = al.refunded_minutes + give
      let next_al_status = if next_al_ref >= al.minutes {
        "refunded"
      } else {
        "consumed"
      }
      let up_al = prepare_stmt(
        self.conn,
        "UPDATE allocations SET refunded_minutes = ?1, status = ?2, updated_at = ?3 WHERE id = ?4",
      )
      bind_int(up_al, 1, next_al_ref)
      bind_str(up_al, 2, next_al_status)
      bind_str(up_al, 3, now)
      bind_str(up_al, 4, al.id)
      run_stmt(up_al)
    }

    let next_hold_ref = hold.refunded_minutes + target
    let next_hold_status = if next_hold_ref >= hold.total_minutes {
      "refunded"
    } else {
      "partially_refunded"
    }
    let up_h = prepare_stmt(
      self.conn,
      "UPDATE holds SET refunded_minutes = ?1, status = ?2, updated_at = ?3 WHERE id = ?4",
    )
    bind_int(up_h, 1, next_hold_ref)
    bind_str(up_h, 2, next_hold_status)
    bind_str(up_h, 3, now)
    bind_str(up_h, 4, hold_id)
    run_stmt(up_h)

    let bal_after = self.compute_available_minutes(
      hold.userid,
      hold.leave_type_code,
      ref_date,
    )
    let suffix = "\{next_hold_ref}_\{now}"
    if restored_total > 0 {
      self.insert_ledger({
        id: "led_ref_\{hold_id}_\{suffix}",
        account_id,
        userid: hold.userid,
        leave_type_code: hold.leave_type_code,
        entry_type: "refund",
        delta_minutes: restored_total,
        balance_after_minutes: bal_after,
        grant_id: "",
        hold_id,
        source_ref: hold.external_id,
        period_key: if hold.start_at.length() >= 4 {
          hold.start_at[0:4].to_owned()
        } else {
          ""
        },
        reason: "\{reason}（原路退回有效桶 \{restored_total} 分钟）",
        operator_userid: actor_userid,
        reviewer_userid: 0,
        created_at: now,
      })
    }
    if expired_total > 0 {
      self.insert_ledger({
        id: "led_refexp_\{hold_id}_\{suffix}",
        account_id,
        userid: hold.userid,
        leave_type_code: hold.leave_type_code,
        entry_type: "refund_expired",
        delta_minutes: 0,
        balance_after_minutes: bal_after,
        grant_id: "",
        hold_id,
        source_ref: hold.external_id,
        period_key: if hold.start_at.length() >= 4 {
          hold.start_at[0:4].to_owned()
        } else {
          ""
        },
        reason: "\{reason}（原分桶已过期，退回 \{expired_total} 分钟立即归入失效，不延寿；如需补发请另单处理）",
        operator_userid: actor_userid,
        reviewer_userid: 0,
        created_at: now,
      })
    }
    self.insert_audit(
      "hold.refund",
      actor_userid,
      "hold",
      hold_id,
      hold.status,
      next_hold_status,
      "\{reason} (退回可用=\{restored_total}m, 过期转失效=\{expired_total}m)",
      "",
    )
    (
      {
        ..hold,
        refunded_minutes: next_hold_ref,
        status: next_hold_status,
        updated_at: now,
      },
      restored_total,
      expired_total,
    )
  })
}

// ============================================================================
// Dual-Review Adjustments (STRICTLY BLOCKING SELF-REVIEW)
// ============================================================================

///|
pub fn Store::insert_adjustment(
  self : Store,
  a : AdjustmentRequest,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO adjustments(id, userid, leave_type_code, delta_minutes, expiry_date, period_key, reason, status, initiator_userid, reviewer_userid, review_note, grant_id, created_at, reviewed_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
  )
  bind_str(stmt, 1, a.id)
  bind_int(stmt, 2, a.userid)
  bind_str(stmt, 3, a.leave_type_code)
  bind_int(stmt, 4, a.delta_minutes)
  bind_str(stmt, 5, a.expiry_date)
  bind_str(stmt, 6, a.period_key)
  bind_str(stmt, 7, a.reason)
  bind_str(stmt, 8, a.status)
  bind_int(stmt, 9, a.initiator_userid)
  bind_int(stmt, 10, a.reviewer_userid)
  bind_str(stmt, 11, a.review_note)
  bind_str(stmt, 12, a.grant_id)
  bind_str(stmt, 13, a.created_at)
  bind_str(stmt, 14, a.reviewed_at)
  run_stmt(stmt)
}

///|
fn read_adjustment_row(stmt : @sqlite3.Statement) -> AdjustmentRequest {
  {
    id: col_str(stmt, 0),
    userid: col_int(stmt, 1),
    leave_type_code: col_str(stmt, 2),
    delta_minutes: col_int(stmt, 3),
    expiry_date: col_str(stmt, 4),
    period_key: col_str(stmt, 5),
    reason: col_str(stmt, 6),
    status: col_str(stmt, 7),
    initiator_userid: col_int(stmt, 8),
    reviewer_userid: col_int(stmt, 9),
    review_note: col_str(stmt, 10),
    grant_id: col_str(stmt, 11),
    created_at: col_str(stmt, 12),
    reviewed_at: col_str(stmt, 13),
  }
}

///|
pub fn Store::list_adjustments(
  self : Store,
  status~ : String = "",
) -> Array[AdjustmentRequest] raise @plugin_kit.ApiFail {
  let sql = if status != "" {
    "SELECT id, userid, leave_type_code, delta_minutes, expiry_date, period_key, reason, status, initiator_userid, reviewer_userid, review_note, grant_id, created_at, reviewed_at FROM adjustments WHERE status = ?1 ORDER BY created_at DESC"
  } else {
    "SELECT id, userid, leave_type_code, delta_minutes, expiry_date, period_key, reason, status, initiator_userid, reviewer_userid, review_note, grant_id, created_at, reviewed_at FROM adjustments ORDER BY created_at DESC LIMIT 200"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if status != "" {
    bind_str(stmt, 1, status)
  }
  let out : Array[AdjustmentRequest] = []
  try {
    while stmt.step() {
      out.push(read_adjustment_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_adjustment(
  self : Store,
  id : String,
) -> AdjustmentRequest? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, leave_type_code, delta_minutes, expiry_date, period_key, reason, status, initiator_userid, reviewer_userid, review_note, grant_id, created_at, reviewed_at FROM adjustments WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  let mut out : AdjustmentRequest? = None
  try {
    if stmt.step() {
      out = Some(read_adjustment_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Approve or reject a dual-review balance adjustment.
/// BLOCKING INVARIANT #5: `reviewer_userid == initiator_userid` is strictly forbidden (403).
pub fn Store::review_adjustment(
  self : Store,
  id : String,
  decision : String,
  reviewer_userid : Int32,
  review_note~ : String = "",
  as_of~ : String = "",
) -> AdjustmentRequest raise @plugin_kit.ApiFail {
  let ref_date = if as_of == "" { today_iso_date() } else { as_of }
  let now = @plugin_kit.now_iso()
  self.with_tx(() => {
    let req = match self.get_adjustment(id) {
      Some(a) => a
      None => raise @plugin_kit.NotFound("未找到调账申请")
    }
    if req.status != "pending" {
      raise @plugin_kit.Conflict(
        "ALREADY_REVIEWED",
        "该调账单已处理（状态：\{req.status}）",
      )
    }
    // STRICT DUAL-REVIEW ENFORCEMENT: Initiator cannot self-review!
    if reviewer_userid == req.initiator_userid {
      raise @plugin_kit.Forbidden(
        "调账双人复核禁止发起人自审，请由其他独立复核人审批",
      )
    }

    if decision == "reject" {
      let up = prepare_stmt(
        self.conn,
        "UPDATE adjustments SET status = 'rejected', reviewer_userid = ?1, review_note = ?2, reviewed_at = ?3 WHERE id = ?4",
      )
      bind_int(up, 1, reviewer_userid)
      bind_str(up, 2, review_note)
      bind_str(up, 3, now)
      bind_str(up, 4, id)
      run_stmt(up)
      self.insert_audit(
        "adjustment.reject",
        reviewer_userid,
        "adjustment",
        id,
        "pending",
        "rejected",
        review_note,
        "",
      )
      return {
        ..req,
        status: "rejected",
        reviewer_userid,
        review_note,
        reviewed_at: now,
      }
    }

    if decision != "approve" {
      raise @plugin_kit.BadRequest("INVALID_DECISION", "审批决定必须为 approve 或 reject")
    }

    if req.period_key != "" &&
      self.is_period_closed(req.period_key, req.leave_type_code) {
      raise @plugin_kit.Conflict(
        "PERIOD_CLOSED",
        "期间 \{req.period_key} 已关账，调账仅允许在开放期入账",
      )
    }

    let account_id = self.ensure_account(req.userid, req.leave_type_code)
    let mut created_grant_id = ""
    if req.delta_minutes > 0 {
      created_grant_id = "gr_adj_\{id}"
      self.insert_grant({
        id: created_grant_id,
        account_id,
        userid: req.userid,
        leave_type_code: req.leave_type_code,
        period_key: req.period_key,
        source_type: "adjustment",
        source_ref: id,
        original_minutes: req.delta_minutes,
        used_minutes: 0,
        held_minutes: 0,
        expired_minutes: 0,
        effective_date: ref_date,
        expiry_date: req.expiry_date,
        status: "active",
        policy_version_id: "",
        notes: "双人复核调增：\{req.reason}",
        created_by: req.initiator_userid,
        created_at: now,
        updated_at: now,
      })
    } else if req.delta_minutes < 0 {
      let deduct = -req.delta_minutes
      let grants = self.list_grants(
        userid=req.userid,
        leave_type_code=req.leave_type_code,
      )
      let (plan, shortfall) = plan_fefo_allocation(grants, deduct, ref_date)
      if shortfall > 0 {
        raise @plugin_kit.Conflict(
          "INSUFFICIENT_BALANCE",
          "当前可用余额不足以扣减 \{deduct} 分钟（缺口 \{shortfall} 分钟）",
        )
      }
      for item in plan {
        if self.get_grant(item.0) is Some(g) {
          let next_used = g.used_minutes + item.2
          let rem = g.original_minutes -
            next_used -
            g.held_minutes -
            g.expired_minutes
          let st = if rem <= 0 && g.held_minutes == 0 {
            "exhausted"
          } else {
            "active"
          }
          self.update_grant_balances(
            g.id, next_used, g.held_minutes, g.expired_minutes, st, now,
          )
        }
      }
    }

    let up = prepare_stmt(
      self.conn,
      "UPDATE adjustments SET status = 'approved', reviewer_userid = ?1, review_note = ?2, grant_id = ?3, reviewed_at = ?4 WHERE id = ?5",
    )
    bind_int(up, 1, reviewer_userid)
    bind_str(up, 2, review_note)
    bind_str(up, 3, created_grant_id)
    bind_str(up, 4, now)
    bind_str(up, 5, id)
    run_stmt(up)

    let bal_after = self.compute_available_minutes(
      req.userid,
      req.leave_type_code,
      ref_date,
    )
    self.insert_ledger({
      id: "led_adj_\{id}",
      account_id,
      userid: req.userid,
      leave_type_code: req.leave_type_code,
      entry_type: "adjustment",
      delta_minutes: req.delta_minutes,
      balance_after_minutes: bal_after,
      grant_id: created_grant_id,
      hold_id: "",
      source_ref: id,
      period_key: req.period_key,
      reason: "\{req.reason}" + (if review_note != "" { " [复核：\{review_note}]" } else { "" }),
      operator_userid: req.initiator_userid,
      reviewer_userid,
      created_at: now,
    })
    self.insert_audit(
      "adjustment.approve",
      reviewer_userid,
      "adjustment",
      id,
      "pending",
      "approved",
      "调账 \{req.delta_minutes} 分钟已复核生效",
      "",
    )
    {
      ..req,
      status: "approved",
      reviewer_userid,
      review_note,
      grant_id: created_grant_id,
      reviewed_at: now,
    }
  })
}

// ============================================================================
// External Approved Leave Source Events & Idempotent Reconciliation Queue
// ============================================================================

///|
fn read_source_event_row(stmt : @sqlite3.Statement) -> SourceEventRecord {
  {
    id: col_str(stmt, 0),
    source_system: col_str(stmt, 1),
    external_id: col_str(stmt, 2),
    external_version: col_str(stmt, 3),
    event_type: col_str(stmt, 4),
    userid: col_int(stmt, 5),
    employee_no: col_str(stmt, 6),
    leave_type_code: col_str(stmt, 7),
    start_at: col_str(stmt, 8),
    end_at: col_str(stmt, 9),
    requested_minutes: col_int(stmt, 10),
    status: col_str(stmt, 11),
    exception_code: col_str(stmt, 12),
    exception_message: col_str(stmt, 13),
    hold_id: col_str(stmt, 14),
    payload_json: col_str(stmt, 15),
    import_batch_id: col_str(stmt, 16),
    created_by: col_int(stmt, 17),
    created_at: col_str(stmt, 18),
    updated_at: col_str(stmt, 19),
  }
}

///|
pub fn Store::find_source_event(
  self : Store,
  source_system : String,
  external_id : String,
  external_version : String,
  event_type : String,
) -> SourceEventRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, source_system, external_id, external_version, event_type, userid, employee_no, leave_type_code, start_at, end_at, requested_minutes, status, exception_code, exception_message, hold_id, payload_json, import_batch_id, created_by, created_at, updated_at FROM source_events WHERE source_system = ?1 AND external_id = ?2 AND external_version = ?3 AND event_type = ?4 LIMIT 1",
  )
  bind_str(stmt, 1, source_system)
  bind_str(stmt, 2, external_id)
  bind_str(stmt, 3, external_version)
  bind_str(stmt, 4, event_type)
  let mut out : SourceEventRecord? = None
  try {
    if stmt.step() {
      out = Some(read_source_event_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_source_events(
  self : Store,
  status~ : String = "",
) -> Array[SourceEventRecord] raise @plugin_kit.ApiFail {
  let sql = if status != "" {
    "SELECT id, source_system, external_id, external_version, event_type, userid, employee_no, leave_type_code, start_at, end_at, requested_minutes, status, exception_code, exception_message, hold_id, payload_json, import_batch_id, created_by, created_at, updated_at FROM source_events WHERE status = ?1 ORDER BY created_at DESC LIMIT 200"
  } else {
    "SELECT id, source_system, external_id, external_version, event_type, userid, employee_no, leave_type_code, start_at, end_at, requested_minutes, status, exception_code, exception_message, hold_id, payload_json, import_batch_id, created_by, created_at, updated_at FROM source_events ORDER BY created_at DESC LIMIT 200"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if status != "" {
    bind_str(stmt, 1, status)
  }
  let out : Array[SourceEventRecord] = []
  try {
    while stmt.step() {
      out.push(read_source_event_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::insert_source_event(
  self : Store,
  ev : SourceEventRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO source_events(id, source_system, external_id, external_version, event_type, userid, employee_no, leave_type_code, start_at, end_at, requested_minutes, status, exception_code, exception_message, hold_id, payload_json, import_batch_id, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)",
  )
  bind_str(stmt, 1, ev.id)
  bind_str(stmt, 2, ev.source_system)
  bind_str(stmt, 3, ev.external_id)
  bind_str(stmt, 4, ev.external_version)
  bind_str(stmt, 5, ev.event_type)
  bind_int(stmt, 6, ev.userid)
  bind_str(stmt, 7, ev.employee_no)
  bind_str(stmt, 8, ev.leave_type_code)
  bind_str(stmt, 9, ev.start_at)
  bind_str(stmt, 10, ev.end_at)
  bind_int(stmt, 11, ev.requested_minutes)
  bind_str(stmt, 12, ev.status)
  bind_str(stmt, 13, ev.exception_code)
  bind_str(stmt, 14, ev.exception_message)
  bind_str(stmt, 15, ev.hold_id)
  bind_str(stmt, 16, ev.payload_json)
  bind_str(stmt, 17, ev.import_batch_id)
  bind_int(stmt, 18, ev.created_by)
  bind_str(stmt, 19, ev.created_at)
  bind_str(stmt, 20, ev.updated_at)
  run_stmt(stmt)
}

///|
/// Process an external leave event idempotently.
/// BLOCKING INVARIANT #2: Same (source_system, external_id, external_version, event_type='approve')
/// deduplicates and deducts strictly ONCE.
/// Insufficient balance, missing employee, resigned employee, or out-of-order cancel
/// are routed to exception / pending_order queues without silent overdraft.
pub fn Store::ingest_source_event(
  self : Store,
  id : String,
  source_system : String,
  external_id : String,
  external_version : String,
  event_type : String,
  userid_input : Int32,
  employee_no : String,
  leave_type_code : String,
  start_at : String,
  end_at : String,
  requested_minutes : Int32,
  import_batch_id~ : String = "",
  actor_userid~ : Int32 = 0,
  as_of~ : String = "",
) -> (SourceEventRecord, Bool) raise @plugin_kit.ApiFail {
  let ver = if external_version == "" { "v1" } else { external_version }
  let ev_type = if event_type == "" { "approve" } else { event_type }
  let now = @plugin_kit.now_iso()

  // 1. Strict idempotency check
  match self.find_source_event(source_system, external_id, ver, ev_type) {
    Some(existing) => return (existing, true)
    None => ()
  }

  // Resolve employee
  let emp_opt = if userid_input > 0 {
    self.get_employee(userid_input)
  } else {
    self.get_employee_by_no(employee_no)
  }
  let emp = match emp_opt {
    Some(e) => e
    None => {
      let ev : SourceEventRecord = {
        id,
        source_system,
        external_id,
        external_version: ver,
        event_type: ev_type,
        userid: userid_input,
        employee_no,
        leave_type_code,
        start_at,
        end_at,
        requested_minutes,
        status: "exception",
        exception_code: "USER_NOT_FOUND",
        exception_message: "未匹配到成员账号（userid=\{userid_input}, employee_no=\{employee_no}）",
        hold_id: "",
        payload_json: "{}",
        import_batch_id,
        created_by: actor_userid,
        created_at: now,
        updated_at: now,
      }
      self.insert_source_event(ev)
      return (ev, false)
    }
  }

  if emp.status == "resigned" {
    let ev : SourceEventRecord = {
      id,
      source_system,
      external_id,
      external_version: ver,
      event_type: ev_type,
      userid: emp.userid,
      employee_no: emp.employee_no,
      leave_type_code,
      start_at,
      end_at,
      requested_minutes,
      status: "exception",
      exception_code: "EMPLOYEE_RESIGNED",
      exception_message: "员工 \{emp.name} 已离职（离职日 \{emp.resign_date}），已转入异常队列人工核查",
      hold_id: "",
      payload_json: "{}",
      import_batch_id,
      created_by: actor_userid,
      created_at: now,
      updated_at: now,
    }
    self.insert_source_event(ev)
    return (ev, false)
  }

  if ev_type == "cancel" {
    // Find matching hold to refund
    match self.get_hold_by_external(source_system, external_id, ver) {
      None => {
        let ev : SourceEventRecord = {
          id,
          source_system,
          external_id,
          external_version: ver,
          event_type: ev_type,
          userid: emp.userid,
          employee_no: emp.employee_no,
          leave_type_code,
          start_at,
          end_at,
          requested_minutes,
          status: "pending_order",
          exception_code: "OUT_OF_ORDER_CANCEL",
          exception_message: "销假事件先于对应审批单到达，已挂起等待原单同步",
          hold_id: "",
          payload_json: "{}",
          import_batch_id,
          created_by: actor_userid,
          created_at: now,
          updated_at: now,
        }
        self.insert_source_event(ev)
        return (ev, false)
      }
      Some(hold) => {
        let (h_after, _, _) = if hold.status == "held" {
          self.release_hold(hold.id, actor_userid, reason="外部单撤回释放", as_of~)
        } else {
          self.refund_hold(
            hold.id,
            requested_minutes,
            actor_userid,
            reason="外部单销假冲回",
            as_of~,
          )
        }
        let ev : SourceEventRecord = {
          id,
          source_system,
          external_id,
          external_version: ver,
          event_type: ev_type,
          userid: emp.userid,
          employee_no: emp.employee_no,
          leave_type_code,
          start_at,
          end_at,
          requested_minutes: h_after.refunded_minutes,
          status: "applied",
          exception_code: "",
          exception_message: "",
          hold_id: h_after.id,
          payload_json: "{}",
          import_batch_id,
          created_by: actor_userid,
          created_at: now,
          updated_at: now,
        }
        self.insert_source_event(ev)
        return (ev, false)
      }
    }
  }

  // Handle approve / hold event
  let auto_consume = ev_type == "approve"
  try {
    let hold = self.create_hold(
      "hold_ext_\{id}",
      emp.userid,
      leave_type_code,
      start_at,
      end_at,
      source_system~,
      external_id~,
      external_version=ver,
      explicit_minutes=requested_minutes,
      reason="外部已批单对账：\{source_system}#\{external_id}",
      actor_userid~,
      as_of~,
      auto_consume~,
    )
    let ev : SourceEventRecord = {
      id,
      source_system,
      external_id,
      external_version: ver,
      event_type: ev_type,
      userid: emp.userid,
      employee_no: emp.employee_no,
      leave_type_code,
      start_at,
      end_at,
      requested_minutes: hold.total_minutes,
      status: "applied",
      exception_code: "",
      exception_message: "",
      hold_id: hold.id,
      payload_json: "{}",
      import_batch_id,
      created_by: actor_userid,
      created_at: now,
      updated_at: now,
    }
    self.insert_source_event(ev)
    (ev, false)
  } catch {
    err => {
      let ev : SourceEventRecord = {
        id,
        source_system,
        external_id,
        external_version: ver,
        event_type: ev_type,
        userid: emp.userid,
        employee_no: emp.employee_no,
        leave_type_code,
        start_at,
        end_at,
        requested_minutes,
        status: "exception",
        exception_code: @plugin_kit.api_fail_code(err),
        exception_message: @plugin_kit.api_fail_message(err),
        hold_id: "",
        payload_json: "{}",
        import_batch_id,
        created_by: actor_userid,
        created_at: now,
        updated_at: now,
      }
      self.insert_source_event(ev)
      (ev, false)
    }
  }
}

///|
pub fn Store::resolve_source_event(
  self : Store,
  id : String,
  resolution : String,
  actor_userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE source_events SET status = 'resolved', exception_message = ?1, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(stmt, 1, resolution)
  bind_str(stmt, 2, now)
  bind_str(stmt, 3, id)
  run_stmt(stmt)
  self.insert_audit(
    "source_event.resolve",
    actor_userid,
    "source_event",
    id,
    "exception",
    "resolved",
    resolution,
    "",
  )
}

// ============================================================================
// Employee Disputes (with addTask linkage)
// ============================================================================

///|
pub fn Store::list_disputes(
  self : Store,
  userid~ : Int32 = 0,
) -> Array[DisputeRecord] raise @plugin_kit.ApiFail {
  let sql = if userid > 0 {
    "SELECT id, userid, leave_type_code, ledger_id, title, description, expected_minutes, status, resolution_note, task_id, task_name, handler_userid, created_at, updated_at FROM disputes WHERE userid = ?1 ORDER BY created_at DESC"
  } else {
    "SELECT id, userid, leave_type_code, ledger_id, title, description, expected_minutes, status, resolution_note, task_id, task_name, handler_userid, created_at, updated_at FROM disputes ORDER BY created_at DESC LIMIT 200"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if userid > 0 {
    bind_int(stmt, 1, userid)
  }
  let out : Array[DisputeRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        userid: col_int(stmt, 1),
        leave_type_code: col_str(stmt, 2),
        ledger_id: col_str(stmt, 3),
        title: col_str(stmt, 4),
        description: col_str(stmt, 5),
        expected_minutes: col_int(stmt, 6),
        status: col_str(stmt, 7),
        resolution_note: col_str(stmt, 8),
        task_id: col_int(stmt, 9),
        task_name: col_str(stmt, 10),
        handler_userid: col_int(stmt, 11),
        created_at: col_str(stmt, 12),
        updated_at: col_str(stmt, 13),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::insert_dispute(
  self : Store,
  d : DisputeRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO disputes(id, userid, leave_type_code, ledger_id, title, description, expected_minutes, status, resolution_note, task_id, task_name, handler_userid, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
  )
  bind_str(stmt, 1, d.id)
  bind_int(stmt, 2, d.userid)
  bind_str(stmt, 3, d.leave_type_code)
  bind_str(stmt, 4, d.ledger_id)
  bind_str(stmt, 5, d.title)
  bind_str(stmt, 6, d.description)
  bind_int(stmt, 7, d.expected_minutes)
  bind_str(stmt, 8, d.status)
  bind_str(stmt, 9, d.resolution_note)
  bind_int(stmt, 10, d.task_id)
  bind_str(stmt, 11, d.task_name)
  bind_int(stmt, 12, d.handler_userid)
  bind_str(stmt, 13, d.created_at)
  bind_str(stmt, 14, d.updated_at)
  run_stmt(stmt)
}

///|
pub fn Store::update_dispute(
  self : Store,
  id : String,
  status : String,
  resolution_note : String,
  handler_userid : Int32,
  task_id~ : Int32 = -1,
  task_name~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  if task_id >= 0 {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE disputes SET status = ?1, resolution_note = ?2, handler_userid = ?3, task_id = ?4, task_name = ?5, updated_at = ?6 WHERE id = ?7",
    )
    bind_str(stmt, 1, status)
    bind_str(stmt, 2, resolution_note)
    bind_int(stmt, 3, handler_userid)
    bind_int(stmt, 4, task_id)
    bind_str(stmt, 5, task_name)
    bind_str(stmt, 6, now)
    bind_str(stmt, 7, id)
    run_stmt(stmt)
  } else {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE disputes SET status = ?1, resolution_note = ?2, handler_userid = ?3, updated_at = ?4 WHERE id = ?5",
    )
    bind_str(stmt, 1, status)
    bind_str(stmt, 2, resolution_note)
    bind_int(stmt, 3, handler_userid)
    bind_str(stmt, 4, now)
    bind_str(stmt, 5, id)
    run_stmt(stmt)
  }
}

// ============================================================================
// Year-End Close Runs (Dry-Run & Commit, Closed Period Protection)
// ============================================================================

///|
pub fn Store::list_close_runs(
  self : Store,
) -> Array[CloseRunRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, period_key, leave_type_code, mode, status, affected_users, total_carryover_minutes, total_expired_minutes, summary_json, operator_userid, created_at, committed_at FROM close_runs ORDER BY created_at DESC LIMIT 100",
  )
  let out : Array[CloseRunRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        period_key: col_str(stmt, 1),
        leave_type_code: col_str(stmt, 2),
        mode: col_str(stmt, 3),
        status: col_str(stmt, 4),
        affected_users: col_int(stmt, 5),
        total_carryover_minutes: col_int(stmt, 6),
        total_expired_minutes: col_int(stmt, 7),
        summary_json: col_str(stmt, 8),
        operator_userid: col_int(stmt, 9),
        created_at: col_str(stmt, 10),
        committed_at: col_str(stmt, 11),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::is_period_closed(
  self : Store,
  period_key : String,
  leave_type_code : String,
) -> Bool raise @plugin_kit.ApiFail {
  if period_key == "" {
    return false
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM close_runs WHERE period_key = ?1 AND status = 'committed' AND (leave_type_code = '' OR leave_type_code = ?2)",
  )
  bind_str(stmt, 1, period_key)
  bind_str(stmt, 2, leave_type_code)
  let mut count : Int32 = 0
  try {
    if stmt.step() {
      count = col_int(stmt, 0)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  count > 0
}

///|
pub fn Store::list_closed_period_keys(
  self : Store,
) -> Array[String] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT period_key FROM close_runs WHERE status = 'committed' ORDER BY period_key DESC",
  )
  let out : Array[String] = []
  try {
    while stmt.step() {
      out.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Preview year-end close for `period_key` (e.g. "2026") and optional `leave_type_code`.
pub fn Store::preview_year_close(
  self : Store,
  period_key : String,
  leave_type_code~ : String = "",
  as_of~ : String = "",
) -> (Array[YearCloseUserItem], Int32, Int32, Bool) raise @plugin_kit.ApiFail {
  let ref_date = if as_of == "" { "\{period_key}-12-31" } else { as_of }
  let year_num = @string.parse_int(period_key) catch { _ => 2026 }
  let next_start = "\{year_num + 1}-01-01"
  let already_closed = self.is_period_closed(period_key, leave_type_code)

  let emps = self.list_employees()
  let types = self.list_leave_types()
  let policies = self.list_policies()
  let items : Array[YearCloseUserItem] = []
  let mut total_carry : Int32 = 0
  let mut total_expire : Int32 = 0

  for emp in emps {
    for lt in types {
      if leave_type_code != "" && lt.code != leave_type_code {
        continue
      }
      let grants = self.list_grants(userid=emp.userid, leave_type_code=lt.code)
      let mut rem_period : Int32 = 0
      for g in grants {
        if g.period_key == period_key && g.status == "active" {
          let r = g.original_minutes -
            g.used_minutes -
            g.held_minutes -
            g.expired_minutes
          if r > 0 {
            rem_period += r
          }
        }
      }
      if rem_period <= 0 {
        continue
      }
      let pol = resolve_effective_policy(
        policies, lt.code, emp.userid, emp.department_id, ref_date,
      )
      let cap = match pol {
        Some(p) => p.carryover_cap_minutes
        None => 0
      }
      let exp_days = match pol {
        Some(p) => p.carryover_expiry_days
        None => 90
      }
      let carry = if rem_period > cap { cap } else { rem_period }
      let exp = rem_period - carry
      let next_exp_date = if carry > 0 && exp_days > 0 {
        add_days_ymd(next_start, exp_days)
      } else {
        ""
      }
      total_carry += carry
      total_expire += exp
      items.push({
        userid: emp.userid,
        employee_name: emp.name,
        department_name: emp.department_name,
        leave_type_code: lt.code,
        remaining_minutes: rem_period,
        carryover_cap_minutes: cap,
        carryover_minutes: carry,
        expire_minutes: exp,
        next_expiry_date: next_exp_date,
      })
    }
  }
  (items, total_carry, total_expire, already_closed)
}

///|
/// Execute year-end close (either `dry_run` or `commit`).
/// Committing locks `period_key` so subsequent policy changes will never recalculate it.
pub fn Store::run_year_close(
  self : Store,
  id : String,
  period_key : String,
  leave_type_code~ : String = "",
  commit~ : Bool = false,
  actor_userid~ : Int32 = 0,
  as_of~ : String = "",
) -> CloseRunRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let year_num = @string.parse_int(period_key) catch { _ => 2026 }
  let next_period = "\{year_num + 1}"
  let next_start = "\{year_num + 1}-01-01"

  let (items, total_carry, total_expire, already_closed) = self.preview_year_close(
    period_key,
    leave_type_code~,
    as_of~,
  )
  if commit && already_closed {
    raise @plugin_kit.Conflict(
      "ALREADY_CLOSED",
      "期间 \{period_key} 已完成年结关账，禁止重复批结",
    )
  }

  let summary_json = Json::array(items.map(i => i.to_json())).stringify()
  self.with_tx(() => {
    if commit {
      for item in items {
        let grants = self.list_grants(
          userid=item.userid,
          leave_type_code=item.leave_type_code,
        )
        // Close out old period buckets
        for g in grants {
          if g.period_key == period_key && g.status == "active" {
            let rem = g.original_minutes -
              g.used_minutes -
              g.held_minutes -
              g.expired_minutes
            if rem > 0 {
              self.update_grant_balances(
                g.id,
                g.used_minutes,
                g.held_minutes,
                g.expired_minutes + rem,
                "expired",
                now,
              )
            }
          }
        }
        let account_id = self.ensure_account(item.userid, item.leave_type_code)
        if item.carryover_minutes > 0 {
          let carry_id = "gr_yc_\{id}_\{item.userid}_\{item.leave_type_code}"
          self.insert_grant({
            id: carry_id,
            account_id,
            userid: item.userid,
            leave_type_code: item.leave_type_code,
            period_key: next_period,
            source_type: "carryover",
            source_ref: id,
            original_minutes: item.carryover_minutes,
            used_minutes: 0,
            held_minutes: 0,
            expired_minutes: 0,
            effective_date: next_start,
            expiry_date: item.next_expiry_date,
            status: "active",
            policy_version_id: "",
            notes: "\{period_key} 年结结转入 \{next_period}",
            created_by: actor_userid,
            created_at: now,
            updated_at: now,
          })
          self.insert_ledger({
            id: "led_yc_c_\{id}_\{item.userid}_\{item.leave_type_code}",
            account_id,
            userid: item.userid,
            leave_type_code: item.leave_type_code,
            entry_type: "carryover",
            delta_minutes: item.carryover_minutes,
            balance_after_minutes: item.carryover_minutes,
            grant_id: carry_id,
            hold_id: "",
            source_ref: id,
            period_key: next_period,
            reason: "\{period_key} 年度批结结转",
            operator_userid: actor_userid,
            reviewer_userid: 0,
            created_at: now,
          })
        }
        if item.expire_minutes > 0 {
          self.insert_ledger({
            id: "led_yc_e_\{id}_\{item.userid}_\{item.leave_type_code}",
            account_id,
            userid: item.userid,
            leave_type_code: item.leave_type_code,
            entry_type: "year_close",
            delta_minutes: -item.expire_minutes,
            balance_after_minutes: item.carryover_minutes,
            grant_id: "",
            hold_id: "",
            source_ref: id,
            period_key,
            reason: "\{period_key} 年结超限/到期失效 \{item.expire_minutes} 分钟",
            operator_userid: actor_userid,
            reviewer_userid: 0,
            created_at: now,
          })
        }
      }
    }

    let rec : CloseRunRecord = {
      id,
      period_key,
      leave_type_code,
      mode: if commit { "committed" } else { "dry_run" },
      status: if commit { "committed" } else { "preview" },
      affected_users: items.length(),
      total_carryover_minutes: total_carry,
      total_expired_minutes: total_expire,
      summary_json,
      operator_userid: actor_userid,
      created_at: now,
      committed_at: if commit { now } else { "" },
    }
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO close_runs(id, period_key, leave_type_code, mode, status, affected_users, total_carryover_minutes, total_expired_minutes, summary_json, operator_userid, created_at, committed_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
    )
    bind_str(ins, 1, rec.id)
    bind_str(ins, 2, rec.period_key)
    bind_str(ins, 3, rec.leave_type_code)
    bind_str(ins, 4, rec.mode)
    bind_str(ins, 5, rec.status)
    bind_int(ins, 6, rec.affected_users)
    bind_int(ins, 7, rec.total_carryover_minutes)
    bind_int(ins, 8, rec.total_expired_minutes)
    bind_str(ins, 9, rec.summary_json)
    bind_int(ins, 10, rec.operator_userid)
    bind_str(ins, 11, rec.created_at)
    bind_str(ins, 12, rec.committed_at)
    run_stmt(ins)
    self.insert_audit(
      if commit { "year_close.commit" } else { "year_close.dry_run" },
      actor_userid,
      "close_run",
      id,
      "",
      rec.to_json().stringify(),
      "期间 \{period_key} 年结",
      "",
    )
    rec
  })
}

// ============================================================================
// Expiry Processing, Reminders, Audit Logs & Idempotency
// ============================================================================

///|
/// Mark any active grant buckets past `as_of` as expired (leaving held_minutes untouched
/// so holds do not double-expire while pending).
pub fn Store::expire_overdue_buckets(
  self : Store,
  as_of : String,
) -> (Int32, Int32) raise @plugin_kit.ApiFail {
  let grants = self.list_grants()
  let now = @plugin_kit.now_iso()
  let mut expired_count : Int32 = 0
  let mut expired_mins : Int32 = 0

  for g in grants {
    if g.status != "active" || g.expiry_date == "" || as_of <= g.expiry_date {
      continue
    }
    let unheld_rem = g.original_minutes -
      g.used_minutes -
      g.held_minutes -
      g.expired_minutes
    if unheld_rem > 0 {
      let next_exp = g.expired_minutes + unheld_rem
      let next_status = if g.held_minutes == 0 { "expired" } else { "active" }
      self.update_grant_balances(
        g.id, g.used_minutes, g.held_minutes, next_exp, next_status, now,
      )
      let bal_after = self.compute_available_minutes(
        g.userid,
        g.leave_type_code,
        as_of,
      )
      self.insert_ledger({
        id: "led_exp_\{g.id}_\{as_of}",
        account_id: g.account_id,
        userid: g.userid,
        leave_type_code: g.leave_type_code,
        entry_type: "expire",
        delta_minutes: -unheld_rem,
        balance_after_minutes: bal_after,
        grant_id: g.id,
        hold_id: "",
        source_ref: g.source_ref,
        period_key: g.period_key,
        reason: "分桶到期自动失效（有效期至 \{g.expiry_date}）",
        operator_userid: 0,
        reviewer_userid: 0,
        created_at: now,
      })
      expired_count += 1
      expired_mins += unheld_rem
    } else if g.held_minutes == 0 {
      self.update_grant_balances(
        g.id, g.used_minutes, 0, g.expired_minutes, "expired", now,
      )
    }
  }
  (expired_count, expired_mins)
}

///|
pub fn Store::has_expiry_reminder_sent(
  self : Store,
  grant_id : String,
  remind_day : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM expiry_reminders WHERE grant_id = ?1 AND remind_day = ?2",
  )
  bind_str(stmt, 1, grant_id)
  bind_int(stmt, 2, remind_day)
  let mut cnt : Int32 = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  cnt > 0
}

///|
pub fn Store::mark_expiry_reminder_sent(
  self : Store,
  userid : Int32,
  grant_id : String,
  remind_day : Int32,
  sent_date : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO expiry_reminders(id, userid, grant_id, remind_day, sent_date, sent_at) VALUES (?1,?2,?3,?4,?5,?6)",
  )
  bind_str(stmt, 1, "rem_\{grant_id}_\{remind_day}")
  bind_int(stmt, 2, userid)
  bind_str(stmt, 3, grant_id)
  bind_int(stmt, 4, remind_day)
  bind_str(stmt, 5, sent_date)
  bind_str(stmt, 6, @plugin_kit.now_iso())
  run_stmt(stmt)
}

///|
pub fn Store::insert_audit(
  self : Store,
  action : String,
  actor_userid : Int32,
  target_type : String,
  target_id : String,
  before_json : String,
  after_json : String,
  reason : String,
  request_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let id = "aud_" + @plugin_kit.now_ms().to_string() + "_" + target_id
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO audit_logs(id, action, actor_userid, target_type, target_id, before_json, after_json, reason, request_id, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, action)
  bind_int(stmt, 3, actor_userid)
  bind_str(stmt, 4, target_type)
  bind_str(stmt, 5, target_id)
  bind_str(stmt, 6, before_json)
  bind_str(stmt, 7, after_json)
  bind_str(stmt, 8, reason)
  bind_str(stmt, 9, request_id)
  bind_str(stmt, 10, now)
  run_stmt(stmt)
}

///|
pub fn Store::list_audit_logs(
  self : Store,
  limit~ : Int32 = 150,
) -> Array[AuditLogRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, action, actor_userid, target_type, target_id, before_json, after_json, reason, request_id, created_at FROM audit_logs ORDER BY created_at DESC, rowid DESC LIMIT ?1",
  )
  bind_int(stmt, 1, limit)
  let out : Array[AuditLogRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        action: col_str(stmt, 1),
        actor_userid: col_int(stmt, 2),
        target_type: col_str(stmt, 3),
        target_id: col_str(stmt, 4),
        before_json: col_str(stmt, 5),
        after_json: col_str(stmt, 6),
        reason: col_str(stmt, 7),
        request_id: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL error: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::build_user_balances(
  self : Store,
  userid : Int32,
  as_of~ : String = "",
) -> Array[BalanceSummary] raise @plugin_kit.ApiFail {
  let ref_date = if as_of == "" { today_iso_date() } else { as_of }
  let in_30d = add_days_ymd(ref_date, 30)
  let types = self.list_leave_types()
  let grants = self.list_grants(userid~)
  let policies = self.list_policies()
  let dept_id = match self.get_employee(userid) {
    Some(e) => e.department_id
    None => 0
  }

  let out : Array[BalanceSummary] = []
  for lt in types {
    if !lt.active {
      continue
    }
    let mut orig : Int32 = 0
    let mut used : Int32 = 0
    let mut held : Int32 = 0
    let mut exp : Int32 = 0
    let mut avail : Int32 = 0
    let mut exp_30 : Int32 = 0
    let mut next_exp = ""

    for g in grants {
      if g.leave_type_code != lt.code {
        continue
      }
      orig += g.original_minutes
      used += g.used_minutes
      held += g.held_minutes
      exp += g.expired_minutes
      let a = g.available_minutes(ref_date)
      avail += a
      if a > 0 && g.expiry_date != "" {
        if next_exp == "" || g.expiry_date < next_exp {
          next_exp = g.expiry_date
        }
        if g.expiry_date <= in_30d {
          exp_30 += a
        }
      }
    }

    let pol = resolve_effective_policy(
      policies, lt.code, userid, dept_id, ref_date,
    )
    out.push({
      userid,
      leave_type_code: lt.code,
      leave_type_name_zh: lt.name_zh,
      leave_type_name_en: lt.name_en,
      color: lt.color,
      unit_minutes: lt.unit_minutes,
      original_minutes: orig,
      used_minutes: used,
      held_minutes: held,
      expired_minutes: exp,
      available_minutes: avail,
      expiring_30d_minutes: exp_30,
      next_expiry_date: next_exp,
      negative_limit_minutes: match pol {
        Some(p) => p.negative_limit_minutes
        None => 0
      },
      active_policy_id: match pol {
        Some(p) => p.id
        None => ""
      },
      active_policy_name: match pol {
        Some(p) => p.name
        None => ""
      },
      active_policy_scope: match pol {
        Some(p) => p.scope_type
        None => ""
      },
    })
  }
  out
}
