///|
/// SQLite WAL persistence layer for Calibration Control (calibrate):
/// Schema initialization (all 10 PRD core tables + idempotency, outbox, audit, reminders)
/// and realistic Chinese demo seed dataset anchored on CAL-SZ-0142.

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
fn sqlite_changes(conn : @sqlite3.Connection) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, "SELECT changes()")
  let mut cnt = 0
  if step_row(stmt) {
    cnt = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  cnt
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
      #|CREATE TABLE IF NOT EXISTS instruments (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  instrument_type TEXT NOT NULL DEFAULT 'caliper',
      #|  model TEXT NOT NULL DEFAULT '',
      #|  serial_no TEXT NOT NULL DEFAULT '',
      #|  manufacturer TEXT NOT NULL DEFAULT '',
      #|  department TEXT NOT NULL DEFAULT '',
      #|  location TEXT NOT NULL DEFAULT '',
      #|  owner_userid INTEGER NOT NULL DEFAULT 0,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  criticality TEXT NOT NULL DEFAULT 'major',
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  status_reason TEXT NOT NULL DEFAULT '',
      #|  paused INTEGER NOT NULL DEFAULT 0,
      #|  pause_reason TEXT NOT NULL DEFAULT '',
      #|  calibration_mode TEXT NOT NULL DEFAULT 'external',
      #|  cycle_days INTEGER NOT NULL DEFAULT 365,
      #|  cycle_usage_limit INTEGER NOT NULL DEFAULT 0,
      #|  usage_count_since_cal INTEGER NOT NULL DEFAULT 0,
      #|  last_calibrated_at TEXT NOT NULL DEFAULT '',
      #|  last_passed_at TEXT NOT NULL DEFAULT '',
      #|  next_due_date TEXT NOT NULL DEFAULT '',
      #|  temp_release_until TEXT NOT NULL DEFAULT '',
      #|  temp_release_scope TEXT NOT NULL DEFAULT '',
      #|  temp_release_approved_by TEXT NOT NULL DEFAULT '',
      #|  temp_release_reason TEXT NOT NULL DEFAULT '',
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  source_key TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(scope, code)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_instruments_scope_status ON instruments(scope, status);
      #|CREATE INDEX IF NOT EXISTS idx_instruments_due ON instruments(scope, next_due_date);
      #|CREATE INDEX IF NOT EXISTS idx_instruments_source_key ON instruments(scope, source_key);
      #|
      #|CREATE TABLE IF NOT EXISTS instrument_specs (
      #|  id TEXT PRIMARY KEY,
      #|  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
      #|  parameter_name TEXT NOT NULL DEFAULT '长度',
      #|  range_min TEXT NOT NULL DEFAULT '0',
      #|  range_max TEXT NOT NULL DEFAULT '150',
      #|  range_display TEXT NOT NULL DEFAULT '0-150 mm',
      #|  unit TEXT NOT NULL DEFAULT 'mm',
      #|  resolution TEXT NOT NULL DEFAULT '0.01',
      #|  accuracy_class TEXT NOT NULL DEFAULT '1级',
      #|  tolerance_plus TEXT NOT NULL DEFAULT '0.03',
      #|  tolerance_minus TEXT NOT NULL DEFAULT '-0.03',
      #|  rounding_mode TEXT NOT NULL DEFAULT 'half_up',
      #|  conversion_unit TEXT NOT NULL DEFAULT '',
      #|  conversion_factor TEXT NOT NULL DEFAULT '1',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_specs_inst ON instrument_specs(instrument_id);
      #|
      #|CREATE TABLE IF NOT EXISTS calibration_plans (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
      #|  trigger_type TEXT NOT NULL DEFAULT 'time',
      #|  interval_days INTEGER NOT NULL DEFAULT 365,
      #|  usage_threshold INTEGER NOT NULL DEFAULT 0,
      #|  remind_30d INTEGER NOT NULL DEFAULT 1,
      #|  remind_7d INTEGER NOT NULL DEFAULT 1,
      #|  remind_1d INTEGER NOT NULL DEFAULT 1,
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  pause_reason TEXT NOT NULL DEFAULT '',
      #|  next_due_date TEXT NOT NULL DEFAULT '',
      #|  last_reminded_stage TEXT NOT NULL DEFAULT 'none',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_plans_inst ON calibration_plans(instrument_id);
      #|
      #|CREATE TABLE IF NOT EXISTS calibration_jobs (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  job_no TEXT NOT NULL UNIQUE,
      #|  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
      #|  plan_id TEXT NOT NULL DEFAULT '',
      #|  mode TEXT NOT NULL DEFAULT 'external',
      #|  status TEXT NOT NULL DEFAULT 'planned',
      #|  lab_name TEXT NOT NULL DEFAULT '',
      #|  lab_contact TEXT NOT NULL DEFAULT '',
      #|  sent_at TEXT NOT NULL DEFAULT '',
      #|  expected_return_date TEXT NOT NULL DEFAULT '',
      #|  received_at TEXT NOT NULL DEFAULT '',
      #|  cost_cents INTEGER NOT NULL DEFAULT 0,
      #|  cost_note TEXT NOT NULL DEFAULT '',
      #|  conclusion TEXT NOT NULL DEFAULT '',
      #|  uncertainty_display TEXT NOT NULL DEFAULT '',
      #|  calibration_date TEXT NOT NULL DEFAULT '',
      #|  valid_until TEXT NOT NULL DEFAULT '',
      #|  certificate_no TEXT NOT NULL DEFAULT '',
      #|  reviewed_by INTEGER NOT NULL DEFAULT 0,
      #|  reviewed_by_name TEXT NOT NULL DEFAULT '',
      #|  reviewed_at TEXT NOT NULL DEFAULT '',
      #|  review_comment TEXT NOT NULL DEFAULT '',
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_jobs_inst ON calibration_jobs(instrument_id);
      #|CREATE INDEX IF NOT EXISTS idx_jobs_status ON calibration_jobs(scope, status);
      #|
      #|CREATE TABLE IF NOT EXISTS calibration_points (
      #|  id TEXT PRIMARY KEY,
      #|  job_id TEXT NOT NULL REFERENCES calibration_jobs(id) ON DELETE CASCADE,
      #|  point_order INTEGER NOT NULL DEFAULT 1,
      #|  label TEXT NOT NULL DEFAULT '',
      #|  unit TEXT NOT NULL DEFAULT 'mm',
      #|  standard_value TEXT NOT NULL,
      #|  measured_value TEXT NOT NULL,
      #|  error_value TEXT NOT NULL,
      #|  tolerance_limit TEXT NOT NULL DEFAULT '0.03',
      #|  conversion_unit TEXT NOT NULL DEFAULT '',
      #|  conversion_factor TEXT NOT NULL DEFAULT '1',
      #|  converted_error TEXT NOT NULL DEFAULT '',
      #|  rounding_mode TEXT NOT NULL DEFAULT 'half_up',
      #|  in_tolerance INTEGER NOT NULL DEFAULT 1,
      #|  uncertainty TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_points_job ON calibration_points(job_id);
      #|
      #|CREATE TABLE IF NOT EXISTS certificates (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  cert_no TEXT NOT NULL,
      #|  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
      #|  job_id TEXT NOT NULL REFERENCES calibration_jobs(id) ON DELETE CASCADE,
      #|  instrument_version INTEGER NOT NULL DEFAULT 1,
      #|  lab_name TEXT NOT NULL DEFAULT '',
      #|  calibration_date TEXT NOT NULL,
      #|  valid_until TEXT NOT NULL,
      #|  conclusion TEXT NOT NULL DEFAULT 'pass',
      #|  uncertainty_display TEXT NOT NULL DEFAULT '',
      #|  file_name TEXT NOT NULL DEFAULT '',
      #|  file_path TEXT NOT NULL DEFAULT '',
      #|  file_mime TEXT NOT NULL DEFAULT '',
      #|  file_size INTEGER NOT NULL DEFAULT 0,
      #|  file_sha256 TEXT NOT NULL DEFAULT '',
      #|  uploaded_by TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(scope, cert_no)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_certs_inst ON certificates(instrument_id);
      #|CREATE INDEX IF NOT EXISTS idx_certs_job ON certificates(job_id);
      #|
      #|CREATE TABLE IF NOT EXISTS usage_logs (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
      #|  operator_userid INTEGER NOT NULL DEFAULT 0,
      #|  operator_name TEXT NOT NULL DEFAULT '',
      #|  work_order_no TEXT NOT NULL DEFAULT '',
      #|  product_code TEXT NOT NULL DEFAULT '',
      #|  lot_no TEXT NOT NULL DEFAULT '',
      #|  location TEXT NOT NULL DEFAULT '',
      #|  checked_at TEXT NOT NULL,
      #|  check_result TEXT NOT NULL DEFAULT 'allowed',
      #|  block_reason TEXT NOT NULL DEFAULT '',
      #|  instrument_status_snapshot TEXT NOT NULL DEFAULT '',
      #|  temp_release_used INTEGER NOT NULL DEFAULT 0,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_usage_inst_time ON usage_logs(instrument_id, checked_at);
      #|
      #|CREATE TABLE IF NOT EXISTS impact_assessments (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  assessment_no TEXT NOT NULL UNIQUE,
      #|  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
      #|  job_id TEXT NOT NULL DEFAULT '',
      #|  window_start TEXT NOT NULL DEFAULT '',
      #|  window_end TEXT NOT NULL DEFAULT '',
      #|  affected_usage_count INTEGER NOT NULL DEFAULT 0,
      #|  affected_usage_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  affected_work_orders_json TEXT NOT NULL DEFAULT '[]',
      #|  severity TEXT NOT NULL DEFAULT 'high',
      #|  status TEXT NOT NULL DEFAULT 'open',
      #|  recheck_task_summary TEXT NOT NULL DEFAULT '',
      #|  initial_finding TEXT NOT NULL DEFAULT '',
      #|  conclusions_json TEXT NOT NULL DEFAULT '[]',
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  approved_by_name TEXT NOT NULL DEFAULT '',
      #|  approved_at TEXT NOT NULL DEFAULT '',
      #|  created_by TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_impact_inst ON impact_assessments(instrument_id);
      #|
      #|CREATE TABLE IF NOT EXISTS status_changes (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
      #|  from_status TEXT NOT NULL DEFAULT '',
      #|  to_status TEXT NOT NULL,
      #|  action_type TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  operator_userid INTEGER NOT NULL DEFAULT 0,
      #|  operator_name TEXT NOT NULL DEFAULT '',
      #|  related_job_id TEXT NOT NULL DEFAULT '',
      #|  related_assessment_id TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_status_inst ON status_changes(instrument_id);
      #|
      #|CREATE TABLE IF NOT EXISTS label_templates (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  name TEXT NOT NULL,
      #|  width_mm INTEGER NOT NULL DEFAULT 60,
      #|  height_mm INTEGER NOT NULL DEFAULT 40,
      #|  show_code INTEGER NOT NULL DEFAULT 1,
      #|  show_name INTEGER NOT NULL DEFAULT 1,
      #|  show_status INTEGER NOT NULL DEFAULT 1,
      #|  show_due_date INTEGER NOT NULL DEFAULT 1,
      #|  show_restriction INTEGER NOT NULL DEFAULT 1,
      #|  show_location INTEGER NOT NULL DEFAULT 1,
      #|  qr_base_path TEXT NOT NULL DEFAULT '/apps/calibrate/',
      #|  is_default INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS reminders (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
      #|  plan_id TEXT NOT NULL DEFAULT '',
      #|  stage TEXT NOT NULL,
      #|  due_date TEXT NOT NULL,
      #|  days_remaining INTEGER NOT NULL,
      #|  message TEXT NOT NULL,
      #|  acknowledged INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(instrument_id, due_date, stage)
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
      #|CREATE TABLE IF NOT EXISTS outbox_events (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  event_type TEXT NOT NULL,
      #|  aggregate_type TEXT NOT NULL,
      #|  aggregate_id TEXT NOT NULL,
      #|  payload_json TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'pending',
      #|  retry_count INTEGER NOT NULL DEFAULT 0,
      #|  last_error TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_logs (
      #|  id TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL DEFAULT 'default',
      #|  actor_userid INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  action TEXT NOT NULL,
      #|  target_type TEXT NOT NULL,
      #|  target_id TEXT NOT NULL,
      #|  detail_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    ),
  )
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let check = prepare_stmt(self.conn, "SELECT COUNT(*) FROM instruments")
  let mut cnt = 0L
  if step_row(check) {
    cnt = col_i64(check, 0)
  }
  check.finalize() catch { _ => () }
  if cnt > 0L {
    return
  }

  let today = today_workspace_ymd()
  let d_plus_22 = add_days_ymd(today, 22).unwrap_or("2027-01-20")
  let d_plus_5 = add_days_ymd(today, 5).unwrap_or("2027-01-03")
  let d_minus_14 = add_days_ymd(today, -14).unwrap_or("2026-12-15")
  let d_plus_10 = add_days_ymd(today, 10).unwrap_or("2027-01-08")
  let d_plus_7 = add_days_ymd(today, 7).unwrap_or("2027-01-05")
  let d_plus_180 = add_days_ymd(today, 180).unwrap_or("2027-06-27")
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    // Default label template
    exec_sql(
      self.conn,
      (
        #|INSERT INTO label_templates (id, scope, name, width_mm, height_mm, show_code, show_name, show_status, show_due_date, show_restriction, show_location, qr_base_path, is_default, created_at)
        #|VALUES ('tpl_std_60x40', 'default', '标准量具校准标签 (60×40mm)', 60, 40, 1, 1, 1, 1, 1, 1, '/apps/calibrate/', 1, '2026-04-01T08:00:00Z');
      ),
    )

    // 1. Hero instrument: CAL-SZ-0142 vernier caliper (0-150 mm, 0.01 mm, 周工, CERT-2026-0418, +0.01/+0.02/+0.01, valid until 2027-04-18)
    let insert_inst = prepare_stmt(
      self.conn,
      "INSERT INTO instruments (id, scope, code, name, instrument_type, model, serial_no, manufacturer, department, location, owner_userid, owner_name, criticality, status, status_reason, paused, pause_reason, calibration_mode, cycle_days, cycle_usage_limit, usage_count_since_cal, last_calibrated_at, last_passed_at, next_due_date, temp_release_until, temp_release_scope, temp_release_approved_by, temp_release_reason, version, source_key, created_by, created_at, updated_at) VALUES (?, 'default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
    )
    let seed_inst = fn(
      id : String,
      code : String,
      name : String,
      itype : String,
      model : String,
      sn : String,
      mfr : String,
      dept : String,
      loc : String,
      owner_uid : Int32,
      owner : String,
      crit : String,
      status : String,
      sreason : String,
      paused : Bool,
      preason : String,
      mode : String,
      cycle : Int32,
      ulimit : Int32,
      ucount : Int32,
      last_cal : String,
      last_pass : String,
      next_due : String,
      tr_until : String,
      tr_scope : String,
      tr_by : String,
      tr_reason : String,
      ver : Int32,
    ) -> Unit raise @plugin_kit.ApiFail {
      insert_inst.reset() catch { _ => () }
      bind_str(insert_inst, 1, id)
      bind_str(insert_inst, 2, code)
      bind_str(insert_inst, 3, name)
      bind_str(insert_inst, 4, itype)
      bind_str(insert_inst, 5, model)
      bind_str(insert_inst, 6, sn)
      bind_str(insert_inst, 7, mfr)
      bind_str(insert_inst, 8, dept)
      bind_str(insert_inst, 9, loc)
      bind_int(insert_inst, 10, owner_uid)
      bind_str(insert_inst, 11, owner)
      bind_str(insert_inst, 12, crit)
      bind_str(insert_inst, 13, status)
      bind_str(insert_inst, 14, sreason)
      bind_bool(insert_inst, 15, paused)
      bind_str(insert_inst, 16, preason)
      bind_str(insert_inst, 17, mode)
      bind_int(insert_inst, 18, cycle)
      bind_int(insert_inst, 19, ulimit)
      bind_int(insert_inst, 20, ucount)
      bind_str(insert_inst, 21, last_cal)
      bind_str(insert_inst, 22, last_pass)
      bind_str(insert_inst, 23, next_due)
      bind_str(insert_inst, 24, tr_until)
      bind_str(insert_inst, 25, tr_scope)
      bind_str(insert_inst, 26, tr_by)
      bind_str(insert_inst, 27, tr_reason)
      bind_int(insert_inst, 28, ver)
      bind_str(insert_inst, 29, "seed:\{code}")
      bind_str(insert_inst, 30, now)
      bind_str(insert_inst, 31, now)
      let _ = step_row(insert_inst)
    }

    seed_inst("inst_sz_0142", "CAL-SZ-0142", "数显游标卡尺", "caliper", "CD-15APX", "SN-MIT-240418", "Mitutoyo", "精密机加部", "深圳一厂 · 精密机加二车间", 101, "周工", "critical", "calibrated", "年度外校合格放行", false, "", "external", 365, 500, 18, "2026-04-18", "2026-04-18", "2027-04-18", "", "", "", "", 2)
    seed_inst("inst_sz_0188", "CAL-SZ-0188", "外径千分尺", "micrometer", "MDC-25PX", "SN-MIT-240912", "Mitutoyo", "装配质量部", "深圳一厂 · 装配检测站", 101, "周工", "critical", "due_soon", "距到期不足 30 天，已触发提前提醒", false, "", "external", 365, 300, 46, "2026-01-20", "2026-01-20", d_plus_22, "", "", "", "", 1)
    seed_inst("inst_sz_0205", "CAL-SZ-0205", "预置式扭矩扳手", "torque_wrench", "QL50N-MH", "SN-TON-250103", "Tohnichi", "总装制造部", "深圳一厂 · 总装一线", 102, "陈工", "critical", "due_soon", "距到期不足 7 天，需安排送检", false, "", "external", 180, 200, 142, "2026-07-05", "2026-07-05", d_plus_5, "", "", "", "", 1)
    seed_inst("inst_dg_0091", "CAL-DG-0091", "高精度数字万用表", "multimeter", "FLUKE-87V", "SN-FLK-230811", "Fluke", "电控测试部", "东莞二厂 · 电控测试区", 103, "林敏", "major", "due_soon", "已超期未复校，已暂停放行并列入逾期报表", false, "", "external", 365, 0, 25, "2025-12-15", "2025-12-15", d_minus_14, "", "", "", "", 1)
    seed_inst("inst_sz_0219", "CAL-SZ-0219", "0级标准量块组", "gauge_block", "GB-47-0", "SN-HAR-240220", "哈量", "计量管理部", "深圳一厂 · 计量室恒温柜", 101, "周工", "critical", "sent_out", "已外送广东省计量科学研究院检定", false, "", "external", 365, 0, 12, "2025-12-20", "2025-12-20", d_plus_10, "", "", "", "", 2)
    seed_inst("inst_sz_0233", "CAL-SZ-0233", "精密电子天平", "scale", "ME3002E", "SN-MT-250318", "Mettler Toledo", "来料质量部", "深圳一厂 · 来料检验室", 104, "吴静", "major", "awaiting_review", "内校三点数据已录入，等待质量负责人审核", false, "", "internal", 180, 0, 64, "2026-06-28", "2026-06-28", d_plus_180, "", "", "", "", 2)
    seed_inst("inst_dg_0064", "CAL-DG-0064", "深度游标卡尺", "caliper", "VDS-20DCX", "SN-MIT-231109", "Mitutoyo", "精密机加部", "东莞二厂 · CNC 精加工线", 105, "赵强", "critical", "quarantined", "100mm校准点误差 +0.08mm 超出 ±0.03mm 允差，已隔离并生成影响评估", false, "", "external", 180, 300, 31, "2026-12-20", "2026-06-10", "2026-12-10", "", "", "", "", 3)
    seed_inst("inst_sz_0176", "CAL-SZ-0176", "红外测温仪", "thermometer", "FLUKE-62MAX+", "SN-FLK-240715", "Fluke", "热处理工段", "深圳一厂 · 热处理工段", 106, "李工", "major", "quarantined", "高温段漂移超差，已批准低温段限定临时放行", false, "", "external", 180, 0, 19, "2026-12-18", "2026-06-18", "2027-01-15", d_plus_7, "仅限 150°C 以下工位过渡使用", "林敏(质量负责人)", "低温段 50°C/100°C 点误差合格，待备用表到货即替换", 3)
    seed_inst("inst_dg_0032", "CAL-DG-0032", "数显高度规", "other", "HDM-30AX", "SN-MIT-220504", "Mitutoyo", "精密机加部", "东莞二厂 · 备用工具库", 105, "赵强", "general", "active", "季节性停线封存，启用前须重新校准", true, "sealed", "external", 365, 0, 0, "2026-03-10", "2026-03-10", "2027-03-10", "", "", "", "", 1)
    seed_inst("inst_sz_0018", "CAL-SZ-0018", "指针式百分表", "other", "2046A", "SN-MIT-200815", "Mitutoyo", "精密机加部", "深圳一厂 · 报废隔离柜", 101, "周工", "general", "retired", "丝杆磨损超限且维修无经济性，已替换新表", false, "", "internal", 365, 0, 0, "2025-05-12", "2025-05-12", "2026-05-12", "", "", "", "", 2)
    insert_inst.finalize() catch { _ => () }

    // 2. Specifications
    let insert_spec = prepare_stmt(
      self.conn,
      "INSERT INTO instrument_specs (id, instrument_id, parameter_name, range_min, range_max, range_display, unit, resolution, accuracy_class, tolerance_plus, tolerance_minus, rounding_mode, conversion_unit, conversion_factor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    let seed_spec = fn(
      id : String,
      inst_id : String,
      pname : String,
      rmin : String,
      rmax : String,
      rdisp : String,
      unit : String,
      res : String,
      acc : String,
      tp : String,
      tm : String,
      rmode : String,
      cunit : String,
      cfactor : String,
    ) -> Unit raise @plugin_kit.ApiFail {
      insert_spec.reset() catch { _ => () }
      bind_str(insert_spec, 1, id)
      bind_str(insert_spec, 2, inst_id)
      bind_str(insert_spec, 3, pname)
      bind_str(insert_spec, 4, rmin)
      bind_str(insert_spec, 5, rmax)
      bind_str(insert_spec, 6, rdisp)
      bind_str(insert_spec, 7, unit)
      bind_str(insert_spec, 8, res)
      bind_str(insert_spec, 9, acc)
      bind_str(insert_spec, 10, tp)
      bind_str(insert_spec, 11, tm)
      bind_str(insert_spec, 12, rmode)
      bind_str(insert_spec, 13, cunit)
      bind_str(insert_spec, 14, cfactor)
      bind_str(insert_spec, 15, now)
      let _ = step_row(insert_spec)
    }

    seed_spec("spec_sz_0142", "inst_sz_0142", "外尺寸/内尺寸/深度", "0", "150", "0–150 mm", "mm", "0.01", "1级", "0.03", "-0.03", "half_up", "um", "1000")
    seed_spec("spec_sz_0188", "inst_sz_0188", "外径微米测量", "0", "25", "0–25 mm", "mm", "0.001", "0级", "0.004", "-0.004", "half_even", "um", "1000")
    seed_spec("spec_sz_0205", "inst_sz_0205", "紧固扭矩", "5", "50", "5–50 N·m", "N·m", "0.1", "±3%", "1.50", "-1.50", "half_up", "kgf·cm", "10.1972")
    seed_spec("spec_dg_0091", "inst_dg_0091", "直流电压", "0", "1000", "0–1000 V", "V", "0.001", "0.05级", "0.50", "-0.50", "half_up", "mV", "1000")
    seed_spec("spec_sz_0219", "inst_sz_0219", "基准量块长度", "1", "100", "1–100 mm", "mm", "0.0001", "0级", "0.0005", "-0.0005", "half_even", "um", "1000")
    seed_spec("spec_sz_0233", "inst_sz_0233", "精密称量质量", "0", "3000", "0–3000 g", "g", "0.01", "II级", "0.05", "-0.05", "half_up", "kg", "0.001")
    seed_spec("spec_dg_0064", "inst_dg_0064", "孔深与台阶高度", "0", "200", "0–200 mm", "mm", "0.01", "1级", "0.03", "-0.03", "half_up", "um", "1000")
    seed_spec("spec_sz_0176", "inst_sz_0176", "表面红外温度", "-30", "500", "-30–500 °C", "°C", "0.1", "±1.5%", "2.00", "-2.00", "half_up", "", "1")
    seed_spec("spec_dg_0032", "inst_dg_0032", "平台高度", "0", "300", "0–300 mm", "mm", "0.01", "1级", "0.04", "-0.04", "half_up", "um", "1000")
    seed_spec("spec_sz_0018", "inst_sz_0018", "径向跳动", "0", "10", "0–10 mm", "mm", "0.01", "1级", "0.015", "-0.015", "half_up", "um", "1000")
    insert_spec.finalize() catch { _ => () }

    // 3. Calibration plans
    let insert_plan = prepare_stmt(
      self.conn,
      "INSERT INTO calibration_plans (id, scope, instrument_id, trigger_type, interval_days, usage_threshold, remind_30d, remind_7d, remind_1d, status, pause_reason, next_due_date, last_reminded_stage, created_at, updated_at) VALUES (?, 'default', ?, ?, ?, ?, 1, 1, 1, ?, ?, ?, ?, ?, ?)",
    )
    let seed_plan = fn(
      id : String,
      inst_id : String,
      ttype : String,
      days : Int32,
      uth : Int32,
      st : String,
      pr : String,
      due : String,
      stage : String,
    ) -> Unit raise @plugin_kit.ApiFail {
      insert_plan.reset() catch { _ => () }
      bind_str(insert_plan, 1, id)
      bind_str(insert_plan, 2, inst_id)
      bind_str(insert_plan, 3, ttype)
      bind_int(insert_plan, 4, days)
      bind_int(insert_plan, 5, uth)
      bind_str(insert_plan, 6, st)
      bind_str(insert_plan, 7, pr)
      bind_str(insert_plan, 8, due)
      bind_str(insert_plan, 9, stage)
      bind_str(insert_plan, 10, now)
      bind_str(insert_plan, 11, now)
      let _ = step_row(insert_plan)
    }

    seed_plan("plan_sz_0142", "inst_sz_0142", "time", 365, 500, "active", "", "2027-04-18", "none")
    seed_plan("plan_sz_0188", "inst_sz_0188", "time", 365, 300, "active", "", d_plus_22, "30d")
    seed_plan("plan_sz_0205", "inst_sz_0205", "usage", 180, 200, "active", "", d_plus_5, "7d")
    seed_plan("plan_dg_0091", "inst_dg_0091", "time", 365, 0, "active", "", d_minus_14, "overdue")
    seed_plan("plan_sz_0219", "inst_sz_0219", "time", 365, 0, "active", "", d_plus_10, "30d")
    seed_plan("plan_sz_0233", "inst_sz_0233", "time", 180, 0, "active", "", d_plus_180, "none")
    seed_plan("plan_dg_0064", "inst_dg_0064", "event", 180, 300, "paused", "超差隔离待维修复校", "2026-12-10", "overdue")
    seed_plan("plan_sz_0176", "inst_sz_0176", "time", 180, 0, "active", "", "2027-01-15", "30d")
    seed_plan("plan_dg_0032", "inst_dg_0032", "time", 365, 0, "paused", "sealed", "2027-03-10", "none")
    insert_plan.finalize() catch { _ => () }

    // 4. Calibration jobs + points + certificates
    // Job 1: CAL-SZ-0142 passing certificate CERT-2026-0418 (+0.01 / +0.02 / +0.01)
    exec_sql(
      self.conn,
      (
        #|INSERT INTO calibration_jobs (id, scope, job_no, instrument_id, plan_id, mode, status, lab_name, lab_contact, sent_at, expected_return_date, received_at, cost_cents, cost_note, conclusion, uncertainty_display, calibration_date, valid_until, certificate_no, reviewed_by, reviewed_by_name, reviewed_at, review_comment, version, created_by, created_by_name, created_at, updated_at)
        #|VALUES (
        #|  'job_sz_0142_2026', 'default', 'JOB-2026-0042', 'inst_sz_0142', 'plan_sz_0142',
        #|  'external', 'approved_pass', '华南计量检测研究院', '王工 0755-82910418',
        #|  '2026-04-15T02:00:00Z', '2026-04-20', '2026-04-19T06:30:00Z',
        #|  38000, 'CNAS 外校费用含三点示值检定', 'pass', 'U = 0.01 mm (k=2)',
        #|  '2026-04-18', '2027-04-18', 'CERT-2026-0418',
        #|  103, '林敏', '2026-04-19T08:00:00Z', '三点示值误差均在 ±0.03 mm 允差内，批准合格放行',
        #|  3, 101, '周工', '2026-04-15T01:30:00Z', '2026-04-19T08:00:00Z'
        #|);
        #|INSERT INTO calibration_points (id, job_id, point_order, label, unit, standard_value, measured_value, error_value, tolerance_limit, conversion_unit, conversion_factor, converted_error, rounding_mode, in_tolerance, uncertainty, created_at) VALUES
        #|  ('pt_0142_1', 'job_sz_0142_2026', 1, '25mm 标准量块点', 'mm', '25.00', '25.01', '+0.01', '0.03', 'um', '1000', '+10.00', 'half_up', 1, '0.01 mm', '2026-04-19T06:30:00Z'),
        #|  ('pt_0142_2', 'job_sz_0142_2026', 2, '75mm 标准量块点', 'mm', '75.00', '75.02', '+0.02', '0.03', 'um', '1000', '+20.00', 'half_up', 1, '0.01 mm', '2026-04-19T06:30:00Z'),
        #|  ('pt_0142_3', 'job_sz_0142_2026', 3, '150mm 满量程点', 'mm', '150.00', '150.01', '+0.01', '0.03', 'um', '1000', '+10.00', 'half_up', 1, '0.01 mm', '2026-04-19T06:30:00Z');
        #|INSERT INTO certificates (id, scope, cert_no, instrument_id, job_id, instrument_version, lab_name, calibration_date, valid_until, conclusion, uncertainty_display, file_name, file_path, file_mime, file_size, file_sha256, uploaded_by, created_at)
        #|VALUES (
        #|  'cert_2026_0418', 'default', 'CERT-2026-0418', 'inst_sz_0142', 'job_sz_0142_2026', 2,
        #|  '华南计量检测研究院', '2026-04-18', '2027-04-18', 'pass', 'U = 0.01 mm (k=2)',
        #|  'CERT-2026-0418-CAL-SZ-0142.pdf', '', 'application/pdf', 0, '', '周工', '2026-04-19T06:35:00Z'
        #|);
      ),
    )

    // Job 2: CAL-DG-0064 failed OOT +0.08mm
    exec_sql(
      self.conn,
      (
        #|INSERT INTO calibration_jobs (id, scope, job_no, instrument_id, plan_id, mode, status, lab_name, lab_contact, sent_at, expected_return_date, received_at, cost_cents, cost_note, conclusion, uncertainty_display, calibration_date, valid_until, certificate_no, reviewed_by, reviewed_by_name, reviewed_at, review_comment, version, created_by, created_by_name, created_at, updated_at)
        #|VALUES (
        #|  'job_dg_0064_oot', 'default', 'JOB-2026-0115', 'inst_dg_0064', 'plan_dg_0064',
        #|  'external', 'approved_fail', '东莞市质量计量监督检测所', '刘工 0769-22180901',
        #|  '2026-12-16T03:00:00Z', '2026-12-22', '2026-12-20T07:00:00Z',
        #|  42000, '外校复检发现 100mm 点严重超差', 'fail', 'U = 0.015 mm (k=2)',
        #|  '2026-12-20', '2026-12-20', 'CERT-2026-1220-NG',
        #|  103, '林敏', '2026-12-20T09:15:00Z', '100mm点误差 +0.08mm 超出 ±0.03mm 限值，判定不合格并强制隔离，启动批次复检评估',
        #|  3, 105, '赵强', '2026-12-16T02:30:00Z', '2026-12-20T09:15:00Z'
        #|);
        #|INSERT INTO calibration_points (id, job_id, point_order, label, unit, standard_value, measured_value, error_value, tolerance_limit, conversion_unit, conversion_factor, converted_error, rounding_mode, in_tolerance, uncertainty, created_at) VALUES
        #|  ('pt_0064_1', 'job_dg_0064_oot', 1, '50mm 阶梯块点', 'mm', '50.00', '50.03', '+0.03', '0.03', 'um', '1000', '+30.00', 'half_up', 1, '0.015 mm', '2026-12-20T07:00:00Z'),
        #|  ('pt_0064_2', 'job_dg_0064_oot', 2, '100mm 阶梯块点', 'mm', '100.00', '100.08', '+0.08', '0.03', 'um', '1000', '+80.00', 'half_up', 0, '0.015 mm', '2026-12-20T07:00:00Z'),
        #|  ('pt_0064_3', 'job_dg_0064_oot', 3, '200mm 满量程点', 'mm', '200.00', '200.09', '+0.09', '0.03', 'um', '1000', '+90.00', 'half_up', 0, '0.015 mm', '2026-12-20T07:00:00Z');
        #|INSERT INTO certificates (id, scope, cert_no, instrument_id, job_id, instrument_version, lab_name, calibration_date, valid_until, conclusion, uncertainty_display, file_name, file_path, file_mime, file_size, file_sha256, uploaded_by, created_at)
        #|VALUES (
        #|  'cert_2026_1220_ng', 'default', 'CERT-2026-1220-NG', 'inst_dg_0064', 'job_dg_0064_oot', 3,
        #|  '东莞市质量计量监督检测所', '2026-12-20', '2026-12-20', 'fail', 'U = 0.015 mm (k=2)',
        #|  'CERT-2026-1220-NG.pdf', '', 'application/pdf', 0, '', '赵强', '2026-12-20T07:05:00Z'
        #|);
      ),
    )

    // Job 3: CAL-SZ-0219 sent_out
    let job3 = prepare_stmt(
      self.conn,
      "INSERT INTO calibration_jobs (id, scope, job_no, instrument_id, plan_id, mode, status, lab_name, lab_contact, sent_at, expected_return_date, received_at, cost_cents, cost_note, conclusion, uncertainty_display, calibration_date, valid_until, certificate_no, reviewed_by, reviewed_by_name, reviewed_at, review_comment, version, created_by, created_by_name, created_at, updated_at) VALUES ('job_sz_0219_sent', 'default', 'JOB-2026-0118', 'inst_sz_0219', 'plan_sz_0219', 'external', 'sent_out', '广东省计量科学研究院', '陈主任 020-38835100', ?, ?, '', 165000, '0级标准量块组年度溯源检定', '', '', '', '', '', 0, '', '', '', 2, 101, '周工', ?, ?)",
    )
    bind_str(job3, 1, now)
    bind_str(job3, 2, d_plus_10)
    bind_str(job3, 3, now)
    bind_str(job3, 4, now)
    step_and_finalize(job3)

    // Job 4: CAL-SZ-0233 awaiting_review (ready to demonstrate atomic review)
    let job4 = prepare_stmt(
      self.conn,
      "INSERT INTO calibration_jobs (id, scope, job_no, instrument_id, plan_id, mode, status, lab_name, lab_contact, sent_at, expected_return_date, received_at, cost_cents, cost_note, conclusion, uncertainty_display, calibration_date, valid_until, certificate_no, reviewed_by, reviewed_by_name, reviewed_at, review_comment, version, created_by, created_by_name, created_at, updated_at) VALUES ('job_sz_0233_rev', 'default', 'JOB-2026-0122', 'inst_sz_0233', 'plan_sz_0233', 'internal', 'awaiting_review', '企业内部计量室', '周工 内线 6612', '2026-12-27T01:00:00Z', '2026-12-29', '2026-12-28T05:00:00Z', 0, 'F1级标准砝码内校', 'pass', 'U = 0.02 g (k=2)', '2026-12-28', ?, 'CERT-2026-1228', 0, '', '', '', 2, 104, '吴静', '2026-12-27T01:00:00Z', ?)",
    )
    bind_str(job4, 1, d_plus_180)
    bind_str(job4, 2, now)
    step_and_finalize(job4)

    exec_sql(
      self.conn,
      (
        #|INSERT INTO calibration_points (id, job_id, point_order, label, unit, standard_value, measured_value, error_value, tolerance_limit, conversion_unit, conversion_factor, converted_error, rounding_mode, in_tolerance, uncertainty, created_at) VALUES
        #|  ('pt_0233_1', 'job_sz_0233_rev', 1, '500g F1砝码点', 'g', '500.00', '500.01', '+0.01', '0.05', 'kg', '0.001', '+0.0000', 'half_up', 1, '0.02 g', '2026-12-28T05:00:00Z'),
        #|  ('pt_0233_2', 'job_sz_0233_rev', 2, '1500g F1砝码点', 'g', '1500.00', '1499.98', '-0.02', '0.05', 'kg', '0.001', '-0.0000', 'half_up', 1, '0.02 g', '2026-12-28T05:00:00Z'),
        #|  ('pt_0233_3', 'job_sz_0233_rev', 3, '3000g 满量程点', 'g', '3000.00', '3000.02', '+0.02', '0.05', 'kg', '0.001', '+0.0000', 'half_up', 1, '0.02 g', '2026-12-28T05:00:00Z');
      ),
    )

    let cert4 = prepare_stmt(
      self.conn,
      "INSERT INTO certificates (id, scope, cert_no, instrument_id, job_id, instrument_version, lab_name, calibration_date, valid_until, conclusion, uncertainty_display, file_name, file_path, file_mime, file_size, file_sha256, uploaded_by, created_at) VALUES ('cert_2026_1228', 'default', 'CERT-2026-1228', 'inst_sz_0233', 'job_sz_0233_rev', 2, '企业内部计量室', '2026-12-28', ?, 'pass', 'U = 0.02 g (k=2)', '', '', '', 0, '', '吴静', '2026-12-28T05:05:00Z')",
    )
    bind_str(cert4, 1, d_plus_180)
    step_and_finalize(cert4)

    // 5. Usage logs (for CAL-SZ-0142 & CAL-DG-0064 affected window)
    exec_sql(
      self.conn,
      (
        #|INSERT INTO usage_logs (id, scope, instrument_id, operator_userid, operator_name, work_order_no, product_code, lot_no, location, checked_at, check_result, block_reason, instrument_status_snapshot, temp_release_used, notes, created_at) VALUES
        #|  ('use_0142_1', 'default', 'inst_sz_0142', 101, '周工', 'WO-2026-1120', 'P-DRONE-01', 'LOT-SZ-261120', '深圳一厂 · 精密机加二车间', '2026-11-20T02:15:00Z', 'allowed', '', 'calibrated', 0, '碳板孔距首件确认正常', '2026-11-20T02:15:00Z'),
        #|  ('use_0142_2', 'default', 'inst_sz_0142', 102, '陈工', 'WO-2026-1219', 'P-DRONE-01', 'LOT-SZ-261219', '深圳一厂 · 精密机加二车间', '2026-12-19T06:40:00Z', 'allowed', '', 'calibrated', 0, '电机座厚度巡检使用前归零正常', '2026-12-19T06:40:00Z'),
        #|  ('use_0064_1', 'default', 'inst_dg_0064', 105, '赵强', 'WO-2026-1208', 'P-BRKT-AL', 'LOT-DG-261208', '东莞二厂 · CNC 精加工线', '2026-12-08T01:40:00Z', 'allowed', '', 'calibrated', 0, '铝合金支架盲孔深度抽检', '2026-12-08T01:40:00Z'),
        #|  ('use_0064_2', 'default', 'inst_dg_0064', 105, '赵强', 'WO-2026-1212', 'P-BRKT-AL', 'LOT-DG-261212', '东莞二厂 · CNC 精加工线', '2026-12-12T04:20:00Z', 'allowed', '', 'calibrated', 0, '批次末件台阶高度测量', '2026-12-12T04:20:00Z'),
        #|  ('use_0064_3', 'default', 'inst_dg_0064', 106, '李工', 'WO-2026-1215', 'P-HOUSING-02', 'LOT-DG-261215', '东莞二厂 · CNC 精加工线', '2026-12-15T07:10:00Z', 'allowed', '', 'due_soon', 0, '壳体沉孔深度确认', '2026-12-15T07:10:00Z');
      ),
    )

    // 6. Impact assessment IA-2026-0009 for CAL-DG-0064
    exec_sql(
      self.conn,
      (
        #|INSERT INTO impact_assessments (id, scope, assessment_no, instrument_id, job_id, window_start, window_end, affected_usage_count, affected_usage_ids_json, affected_work_orders_json, severity, status, recheck_task_summary, initial_finding, conclusions_json, approved_by, approved_by_name, approved_at, created_by, created_at, updated_at)
        #|VALUES (
        #|  'ia_2026_0009', 'default', 'IA-2026-0009', 'inst_dg_0064', 'job_dg_0064_oot',
        #|  '2026-06-10', '2026-12-20T09:15:00Z', 3,
        #|  '["use_0064_1","use_0064_2","use_0064_3"]',
        #|  '["WO-2026-1208","WO-2026-1212","WO-2026-1215"]',
        #|  'high', 'in_review',
        #|  '使用已校准三坐标对 WO-2026-1208 / WO-2026-1212 / WO-2026-1215 留样件执行 100% 沉孔与台阶深度复检',
        #|  '100mm 点误差 +0.08mm 超出 ±0.03mm 限值，覆盖自上次合格(2026-06-10)至发现日共 3 次使用记录',
        #|  '[{"id":"conc_1","author":"林敏","conclusion":"已冻结在库 LOT-DG-261215 共 120 件，正使用合格卡尺 CAL-SZ-0142 抽检复核","recheckResult":"进行中","createdAt":"2026-12-21T03:00:00Z"}]',
        #|  0, '', '', '林敏', '2026-12-20T09:15:00Z', '2026-12-21T03:00:00Z'
        #|);
      ),
    )

    // 7. Status changes history
    exec_sql(
      self.conn,
      (
        #|INSERT INTO status_changes (id, scope, instrument_id, from_status, to_status, action_type, reason, operator_userid, operator_name, related_job_id, related_assessment_id, created_at) VALUES
        #|  ('sc_1', 'default', 'inst_sz_0142', 'awaiting_review', 'calibrated', 'review_pass', '证书 CERT-2026-0418 审核通过，有效至 2027-04-18', 103, '林敏', 'job_sz_0142_2026', '', '2026-04-19T08:00:00Z'),
        #|  ('sc_2', 'default', 'inst_dg_0064', 'awaiting_review', 'quarantined', 'review_fail', '100mm点实测 +0.08mm 超差，强制隔离并触发影响评估 IA-2026-0009', 103, '林敏', 'job_dg_0064_oot', 'ia_2026_0009', '2026-12-20T09:15:00Z'),
        #|  ('sc_3', 'default', 'inst_sz_0176', 'quarantined', 'quarantined', 'temp_release', '批准低温段(<150°C)临时放行至备用表到货', 103, '林敏', '', '', '2026-12-22T02:00:00Z'),
        #|  ('sc_4', 'default', 'inst_dg_0032', 'active', 'active', 'pause_plan', '季节性停线封存，暂停校准计划', 105, '赵强', '', '', '2026-11-01T08:00:00Z'),
        #|  ('sc_5', 'default', 'inst_sz_0018', 'active', 'retired', 'retire', '丝杆磨损超限且维修无经济性，报废停用', 101, '周工', '', '', '2026-05-15T04:00:00Z');
      ),
    )

    // 8. Initial reminders + outbox + audit
    let ins_rem = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO reminders (id, scope, instrument_id, plan_id, stage, due_date, days_remaining, message, acknowledged, created_at) VALUES (?, 'default', ?, ?, ?, ?, ?, ?, 0, ?)",
    )
    let add_rem = fn(
      id : String,
      inst_id : String,
      pid : String,
      stage : String,
      due : String,
      rem_days : Int32,
      msg : String,
    ) -> Unit raise @plugin_kit.ApiFail {
      ins_rem.reset() catch { _ => () }
      bind_str(ins_rem, 1, id)
      bind_str(ins_rem, 2, inst_id)
      bind_str(ins_rem, 3, pid)
      bind_str(ins_rem, 4, stage)
      bind_str(ins_rem, 5, due)
      bind_int(ins_rem, 6, rem_days)
      bind_str(ins_rem, 7, msg)
      bind_str(ins_rem, 8, now)
      let _ = step_row(ins_rem)
    }
    add_rem("rem_0188_30d", "inst_sz_0188", "plan_sz_0188", "30d", d_plus_22, 22, "CAL-SZ-0188 外径千分尺将于 \{d_plus_22} 到期（剩余 22 天，30 天预警）")
    add_rem("rem_0205_7d", "inst_sz_0205", "plan_sz_0205", "7d", d_plus_5, 5, "CAL-SZ-0205 预置式扭矩扳手将于 \{d_plus_5} 到期（剩余 5 天，7 天预警）")
    add_rem("rem_0091_ovd", "inst_dg_0091", "plan_dg_0091", "overdue", d_minus_14, -14, "CAL-DG-0091 高精度数字万用表已逾期 14 天（到期日 \{d_minus_14}）")
    ins_rem.finalize() catch { _ => () }

    exec_sql(
      self.conn,
      (
        #|INSERT INTO outbox_events (id, scope, event_type, aggregate_type, aggregate_id, payload_json, status, retry_count, last_error, created_at, updated_at) VALUES
        #|  ('obx_seed_1', 'default', 'calibration.oot_quarantined', 'instrument', 'inst_dg_0064', '{"instrumentCode":"CAL-DG-0064","assessmentNo":"IA-2026-0009","maxError":"+0.08"}', 'sent', 1, '', '2026-12-20T09:15:00Z', '2026-12-20T09:15:05Z'),
        #|  ('obx_seed_2', 'default', 'calibration.due_reminder', 'instrument', 'inst_sz_0188', '{"instrumentCode":"CAL-SZ-0188","stage":"30d"}', 'pending', 0, '', '2026-12-28T00:00:00Z', '2026-12-28T00:00:00Z');
        #|INSERT INTO audit_logs (id, scope, actor_userid, actor_name, action, target_type, target_id, detail_json, created_at) VALUES
        #|  ('aud_seed_1', 'default', 103, '林敏', 'calibration.review_pass', 'calibration_job', 'job_sz_0142_2026', '{"instrumentCode":"CAL-SZ-0142","certNo":"CERT-2026-0418","validUntil":"2027-04-18"}', '2026-04-19T08:00:00Z'),
        #|  ('aud_seed_2', 'default', 103, '林敏', 'calibration.review_fail', 'calibration_job', 'job_dg_0064_oot', '{"instrumentCode":"CAL-DG-0064","assessmentNo":"IA-2026-0009","error":"+0.08"}', '2026-12-20T09:15:00Z'),
        #|  ('aud_seed_3', 'default', 103, '林敏', 'instrument.temp_release', 'instrument', 'inst_sz_0176', '{"instrumentCode":"CAL-SZ-0176","scope":"仅限 150°C 以下工位"}', '2026-12-22T02:00:00Z');
      ),
    )

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
}
