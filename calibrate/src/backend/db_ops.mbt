///|
/// Core business operations & SQLite transactions for Calibration Control (calibrate):
/// - Explicit-filter instrument queries (no global search: protocol)
/// - Instrument ledger CRUD, pause/resume (lent_out/inactive/lost/sealed), retire & restore
/// - UTF-8 BOM CSV import preview/commit with leading-zero preservation, source_key & code dedup
/// - 30/7/1-day & overdue reminder scanner
/// - Calibration job lifecycle: create, send, multi-point exact error results, atomic quality review
/// - Certificate unique constraint, non-reversed validity date validation, attachment persistence
/// - Pre-use check & usage logging with OOT/quarantine interlock + quality-lead temporary release
/// - Append-only impact assessments over full window since last passing calibration
/// - QR label print data + pagination-safe HTML + strictly authorized scan-only projection
/// - Overdue & annual audit report (JSON + formula-safe UTF-8 BOM CSV)
/// - Idempotency, local outbox, and append-only audit trail

///|
fn Store::append_audit(
  self : Store,
  actor : AuthUser,
  action : String,
  target_type : String,
  target_id : String,
  detail : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_logs (id, scope, actor_userid, actor_name, action, target_type, target_id, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, DEFAULT_SCOPE)
  bind_int(stmt, 3, actor.userid)
  bind_str(stmt, 4, actor.nickname)
  bind_str(stmt, 5, action)
  bind_str(stmt, 6, target_type)
  bind_str(stmt, 7, target_id)
  bind_str(stmt, 8, detail.stringify())
  bind_str(stmt, 9, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::enqueue_outbox(
  self : Store,
  event_type : String,
  aggregate_type : String,
  aggregate_id : String,
  payload : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO outbox_events (id, scope, event_type, aggregate_type, aggregate_id, payload_json, status, retry_count, last_error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, '', ?, ?)",
  )
  bind_str(stmt, 1, next_id("obx"))
  bind_str(stmt, 2, DEFAULT_SCOPE)
  bind_str(stmt, 3, event_type)
  bind_str(stmt, 4, aggregate_type)
  bind_str(stmt, 5, aggregate_id)
  bind_str(stmt, 6, payload.stringify())
  bind_str(stmt, 7, now)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)
}

///|
fn Store::record_status_change(
  self : Store,
  instrument_id : String,
  from_status : String,
  to_status : String,
  action_type : String,
  reason : String,
  actor : AuthUser,
  related_job_id~ : String = "",
  related_assessment_id~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO status_changes (id, scope, instrument_id, from_status, to_status, action_type, reason, operator_userid, operator_name, related_job_id, related_assessment_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, next_id("sc"))
  bind_str(stmt, 2, DEFAULT_SCOPE)
  bind_str(stmt, 3, instrument_id)
  bind_str(stmt, 4, from_status)
  bind_str(stmt, 5, to_status)
  bind_str(stmt, 6, action_type)
  bind_str(stmt, 7, reason)
  bind_int(stmt, 8, actor.userid)
  bind_str(stmt, 9, actor.nickname)
  bind_str(stmt, 10, related_job_id)
  bind_str(stmt, 11, related_assessment_id)
  bind_str(stmt, 12, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::check_idempotency(
  self : Store,
  key : String,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  if key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE idempotency_key = ?",
  )
  bind_str(stmt, 1, key)
  let mut found : (String, Int32, String)? = None
  try {
    if stmt.step() {
      found = Some((col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2)))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("idempotency lookup failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => None
    Some((stored_hash, status_code, resp_json)) =>
      if stored_hash == payload_hash {
        Some((status_code, resp_json))
      } else {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_CONFLICT",
          "幂等键已被不同请求载荷占用，拒绝重复提交",
        )
      }
  }
}

///|
pub fn Store::save_idempotency(
  self : Store,
  key : String,
  http_method : String,
  path : String,
  actor_user_id : Int32,
  payload_hash : String,
  status_code : Int32,
  response_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  if key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (idempotency_key, method, path, actor_user_id, payload_hash, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, http_method)
  bind_str(stmt, 3, path)
  bind_int(stmt, 4, actor_user_id)
  bind_str(stmt, 5, payload_hash)
  bind_int(stmt, 6, status_code)
  bind_str(stmt, 7, response_json)
  bind_str(stmt, 8, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
const INSTRUMENT_SELECT_SQL : String =
  #|SELECT i.id, i.scope, i.code, i.name, i.instrument_type, i.model, i.serial_no,
  #|       i.manufacturer, i.department, i.location, i.owner_userid, i.owner_name,
  #|       i.criticality, i.status, i.status_reason, i.paused, i.pause_reason,
  #|       i.calibration_mode, i.cycle_days, i.cycle_usage_limit, i.usage_count_since_cal,
  #|       i.last_calibrated_at, i.last_passed_at, i.next_due_date,
  #|       i.temp_release_until, i.temp_release_scope, i.temp_release_approved_by, i.temp_release_reason,
  #|       i.version, i.source_key, i.created_at, i.updated_at,
  #|       COALESCE((SELECT s.unit FROM instrument_specs s WHERE s.instrument_id = i.id ORDER BY s.created_at ASC LIMIT 1), '') AS unit,
  #|       COALESCE((SELECT s.range_display FROM instrument_specs s WHERE s.instrument_id = i.id ORDER BY s.created_at ASC LIMIT 1), '') AS range_display,
  #|       COALESCE((SELECT s.resolution FROM instrument_specs s WHERE s.instrument_id = i.id ORDER BY s.created_at ASC LIMIT 1), '') AS resolution,
  #|       COALESCE((SELECT s.tolerance_plus FROM instrument_specs s WHERE s.instrument_id = i.id ORDER BY s.created_at ASC LIMIT 1), '') AS tol_plus,
  #|       COALESCE((SELECT s.tolerance_minus FROM instrument_specs s WHERE s.instrument_id = i.id ORDER BY s.created_at ASC LIMIT 1), '') AS tol_minus,
  #|       COALESCE((SELECT s.accuracy_class FROM instrument_specs s WHERE s.instrument_id = i.id ORDER BY s.created_at ASC LIMIT 1), '') AS accuracy_class,
  #|       COALESCE((SELECT c.cert_no FROM certificates c WHERE c.instrument_id = i.id ORDER BY c.calibration_date DESC, c.created_at DESC LIMIT 1), '') AS latest_cert_no
  #|FROM instruments i

///|
fn read_inst_row_exact(stmt : @sqlite3.Statement, as_of_ymd : String) -> Instrument {
  let next_due = col_str(stmt, 23)
  let days_until = if next_due != "" {
    diff_ymd_days(as_of_ymd, next_due).unwrap_or(9999)
  } else {
    9999
  }
  let unit = col_str(stmt, 32)
  let tp = col_str(stmt, 35)
  let tm = col_str(stmt, 36)
  let tol_disp = if tp != "" {
    if tm == "-\{tp}" || tm == "" {
      "±\{tp} \{unit}".trim().to_owned()
    } else {
      "\{tm}/+\{tp} \{unit}".trim().to_owned()
    }
  } else {
    ""
  }
  {
    id: col_str(stmt, 0),
    scope: col_str(stmt, 1),
    code: col_str(stmt, 2),
    name: col_str(stmt, 3),
    instrument_type: col_str(stmt, 4),
    model: col_str(stmt, 5),
    serial_no: col_str(stmt, 6),
    manufacturer: col_str(stmt, 7),
    department: col_str(stmt, 8),
    location: col_str(stmt, 9),
    owner_userid: col_int(stmt, 10),
    owner_name: col_str(stmt, 11),
    criticality: col_str(stmt, 12),
    status: col_str(stmt, 13),
    status_reason: col_str(stmt, 14),
    paused: col_bool(stmt, 15),
    pause_reason: col_str(stmt, 16),
    calibration_mode: col_str(stmt, 17),
    cycle_days: col_int(stmt, 18),
    cycle_usage_limit: col_int(stmt, 19),
    usage_count_since_cal: col_int(stmt, 20),
    last_calibrated_at: col_str(stmt, 21),
    last_passed_at: col_str(stmt, 22),
    next_due_date: next_due,
    temp_release_until: col_str(stmt, 24),
    temp_release_scope: col_str(stmt, 25),
    temp_release_approved_by: col_str(stmt, 26),
    temp_release_reason: col_str(stmt, 27),
    version: col_int(stmt, 28),
    source_key: col_str(stmt, 29),
    created_at: col_str(stmt, 30),
    updated_at: col_str(stmt, 31),
    range_display: col_str(stmt, 33),
    unit,
    resolution: col_str(stmt, 34),
    accuracy_class: col_str(stmt, 37),
    tolerance_display: tol_disp,
    latest_cert_no: col_str(stmt, 38),
    days_until_due: days_until,
  }
}

///|
/// List instruments with explicit filters ONLY (code, type, location, department, status, dueBefore, dueAfter).
pub fn Store::list_instruments(
  self : Store,
  code~ : String = "",
  instrument_type~ : String = "",
  location~ : String = "",
  department~ : String = "",
  status~ : String = "",
  due_before~ : String = "",
  due_after~ : String = "",
  page~ : Int32 = 1,
  page_size~ : Int32 = 50,
  as_of_ymd~ : String = "",
) -> (Array[Instrument], Int64) raise @plugin_kit.ApiFail {
  let today = if as_of_ymd != "" { as_of_ymd } else { today_workspace_ymd() }
  let conds : Array[String] = ["i.scope = ?"]
  let params : Array[String] = [DEFAULT_SCOPE]

  if code != "" {
    conds.push("(LOWER(i.code) LIKE LOWER(?) OR LOWER(i.name) LIKE LOWER(?))")
    let pat = "%\{code}%"
    params.push(pat)
    params.push(pat)
  }
  if instrument_type != "" && instrument_type != "all" {
    conds.push("i.instrument_type = ?")
    params.push(instrument_type)
  }
  if location != "" && location != "all" {
    conds.push("LOWER(i.location) LIKE LOWER(?)")
    params.push("%\{location}%")
  }
  if department != "" && department != "all" {
    conds.push("i.department = ?")
    params.push(department)
  }
  if status != "" && status != "all" {
    if status == "overdue" {
      conds.push("i.paused = 0 AND i.status NOT IN ('retired', 'quarantined', 'sent_out') AND i.next_due_date != '' AND i.next_due_date < ?")
      params.push(today)
    } else if status == "paused" {
      conds.push("i.paused = 1")
    } else {
      conds.push("i.status = ?")
      params.push(status)
    }
  }
  if due_before != "" {
    conds.push("i.next_due_date != '' AND i.next_due_date <= ?")
    params.push(due_before)
  }
  if due_after != "" {
    conds.push("i.next_due_date != '' AND i.next_due_date >= ?")
    params.push(due_after)
  }

  let where_sql = conds.join(" AND ")

  // Count query
  let cstmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM instruments i WHERE \{where_sql}",
  )
  for i = 0; i < params.length(); i = i + 1 {
    bind_str(cstmt, i + 1, params[i])
  }
  let mut total = 0L
  if step_row(cstmt) {
    total = col_i64(cstmt, 0)
  }
  cstmt.finalize() catch { _ => () }

  let p = if page < 1 { 1 } else { page }
  let ps = if page_size < 1 { 50 } else if page_size > 200 { 200 } else { page_size }
  let offset = (p - 1) * ps

  let sql = "\{INSTRUMENT_SELECT_SQL} WHERE \{where_sql} ORDER BY CASE i.status WHEN 'quarantined' THEN 1 WHEN 'failed' THEN 2 WHEN 'awaiting_review' THEN 3 WHEN 'due_soon' THEN 4 WHEN 'sent_out' THEN 5 WHEN 'calibrated' THEN 6 WHEN 'active' THEN 7 ELSE 8 END, i.next_due_date ASC, i.code ASC LIMIT ? OFFSET ?"
  let stmt = prepare_stmt(self.conn, sql)
  let mut idx = 1
  for pv in params {
    bind_str(stmt, idx, pv)
    idx = idx + 1
  }
  bind_int(stmt, idx, ps)
  bind_int(stmt, idx + 1, offset)

  let list : Array[Instrument] = []
  try {
    while stmt.step() {
      list.push(read_inst_row_exact(stmt, today))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_instruments failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  (list, total)
}

///|
pub fn Store::get_instrument(
  self : Store,
  id_or_code : String,
  as_of_ymd~ : String = "",
) -> Instrument raise @plugin_kit.ApiFail {
  let today = if as_of_ymd != "" { as_of_ymd } else { today_workspace_ymd() }
  let stmt = prepare_stmt(
    self.conn,
    "\{INSTRUMENT_SELECT_SQL} WHERE i.scope = ? AND (i.id = ? OR i.code = ?) LIMIT 1",
  )
  bind_str(stmt, 1, DEFAULT_SCOPE)
  bind_str(stmt, 2, id_or_code)
  bind_str(stmt, 3, id_or_code)
  let mut res : Instrument? = None
  try {
    if stmt.step() {
      res = Some(read_inst_row_exact(stmt, today))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_instrument failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match res {
    Some(inst) => inst
    None => raise @plugin_kit.NotFound("未找到指定量检具: \{id_or_code}")
  }
}

///|
pub fn Store::get_instrument_specs(
  self : Store,
  instrument_id : String,
) -> Array[InstrumentSpec] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, instrument_id, parameter_name, range_min, range_max, range_display, unit, resolution, accuracy_class, tolerance_plus, tolerance_minus, rounding_mode, conversion_unit, conversion_factor, created_at FROM instrument_specs WHERE instrument_id = ? ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, instrument_id)
  let out : Array[InstrumentSpec] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        instrument_id: col_str(stmt, 1),
        parameter_name: col_str(stmt, 2),
        range_min: col_str(stmt, 3),
        range_max: col_str(stmt, 4),
        range_display: col_str(stmt, 5),
        unit: col_str(stmt, 6),
        resolution: col_str(stmt, 7),
        accuracy_class: col_str(stmt, 8),
        tolerance_plus: col_str(stmt, 9),
        tolerance_minus: col_str(stmt, 10),
        rounding_mode: col_str(stmt, 11),
        conversion_unit: col_str(stmt, 12),
        conversion_factor: col_str(stmt, 13),
        created_at: col_str(stmt, 14),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_specs failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_instrument_plans(
  self : Store,
  instrument_id : String,
) -> Array[CalibrationPlan] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, scope, instrument_id, trigger_type, interval_days, usage_threshold, remind_30d, remind_7d, remind_1d, status, pause_reason, next_due_date, last_reminded_stage, created_at, updated_at FROM calibration_plans WHERE instrument_id = ? ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, instrument_id)
  let out : Array[CalibrationPlan] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        scope: col_str(stmt, 1),
        instrument_id: col_str(stmt, 2),
        trigger_type: col_str(stmt, 3),
        interval_days: col_int(stmt, 4),
        usage_threshold: col_int(stmt, 5),
        remind_30d: col_bool(stmt, 6),
        remind_7d: col_bool(stmt, 7),
        remind_1d: col_bool(stmt, 8),
        status: col_str(stmt, 9),
        pause_reason: col_str(stmt, 10),
        next_due_date: col_str(stmt, 11),
        last_reminded_stage: col_str(stmt, 12),
        created_at: col_str(stmt, 13),
        updated_at: col_str(stmt, 14),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_plans failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::get_job_points(
  self : Store,
  job_id : String,
) -> Array[CalibrationPoint] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, job_id, point_order, label, unit, standard_value, measured_value, error_value, tolerance_limit, conversion_unit, conversion_factor, converted_error, rounding_mode, in_tolerance, uncertainty, created_at FROM calibration_points WHERE job_id = ? ORDER BY point_order ASC",
  )
  bind_str(stmt, 1, job_id)
  let pts : Array[CalibrationPoint] = []
  try {
    while stmt.step() {
      pts.push({
        id: col_str(stmt, 0),
        job_id: col_str(stmt, 1),
        point_order: col_int(stmt, 2),
        label: col_str(stmt, 3),
        unit: col_str(stmt, 4),
        standard_value: col_str(stmt, 5),
        measured_value: col_str(stmt, 6),
        error_value: col_str(stmt, 7),
        tolerance_limit: col_str(stmt, 8),
        conversion_unit: col_str(stmt, 9),
        conversion_factor: col_str(stmt, 10),
        converted_error: col_str(stmt, 11),
        rounding_mode: col_str(stmt, 12),
        in_tolerance: col_bool(stmt, 13),
        uncertainty: col_str(stmt, 14),
        created_at: col_str(stmt, 15),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_job_points failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  pts
}

///|
const JOB_SELECT_SQL : String =
  #|SELECT j.id, j.scope, j.job_no, j.instrument_id, i.code, i.name, j.plan_id,
  #|       j.mode, j.status, j.lab_name, j.lab_contact, j.sent_at, j.expected_return_date,
  #|       j.received_at, j.cost_cents, j.cost_note, j.conclusion, j.uncertainty_display,
  #|       j.calibration_date, j.valid_until, j.certificate_no,
  #|       COALESCE((SELECT c.id FROM certificates c WHERE c.job_id = j.id LIMIT 1), '') AS cert_id,
  #|       COALESCE((SELECT CASE WHEN c.file_path != '' THEN 1 ELSE 0 END FROM certificates c WHERE c.job_id = j.id LIMIT 1), 0) AS has_file,
  #|       j.reviewed_by, j.reviewed_by_name, j.reviewed_at, j.review_comment,
  #|       j.version, j.created_by, j.created_by_name, j.created_at, j.updated_at
  #|FROM calibration_jobs j
  #|JOIN instruments i ON i.id = j.instrument_id

///|
pub fn Store::list_calibration_jobs(
  self : Store,
  instrument_id~ : String = "",
  status~ : String = "",
  mode~ : String = "",
) -> Array[CalibrationJob] raise @plugin_kit.ApiFail {
  let conds : Array[String] = ["j.scope = ?"]
  let params : Array[String] = [DEFAULT_SCOPE]
  if instrument_id != "" {
    conds.push("j.instrument_id = ?")
    params.push(instrument_id)
  }
  if status != "" && status != "all" {
    conds.push("j.status = ?")
    params.push(status)
  }
  if mode != "" && mode != "all" {
    conds.push("j.mode = ?")
    params.push(mode)
  }
  let sql = "\{JOB_SELECT_SQL} WHERE \{conds.join(" AND ")} ORDER BY j.created_at DESC"
  let stmt = prepare_stmt(self.conn, sql)
  for i = 0; i < params.length(); i = i + 1 {
    bind_str(stmt, i + 1, params[i])
  }
  let raw_ids : Array[String] = []
  let out : Array[CalibrationJob] = []
  try {
    while stmt.step() {
      raw_ids.push(col_str(stmt, 0))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_jobs failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  for jid in raw_ids {
    out.push(self.get_calibration_job(jid))
  }
  out
}

///|
pub fn Store::get_calibration_job(
  self : Store,
  job_id : String,
) -> CalibrationJob raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{JOB_SELECT_SQL} WHERE j.scope = ? AND (j.id = ? OR j.job_no = ?) LIMIT 1",
  )
  bind_str(stmt, 1, DEFAULT_SCOPE)
  bind_str(stmt, 2, job_id)
  bind_str(stmt, 3, job_id)
  let mut found : CalibrationJob? = None
  try {
    if stmt.step() {
      let id = col_str(stmt, 0)
      found = Some({
        id,
        scope: col_str(stmt, 1),
        job_no: col_str(stmt, 2),
        instrument_id: col_str(stmt, 3),
        instrument_code: col_str(stmt, 4),
        instrument_name: col_str(stmt, 5),
        plan_id: col_str(stmt, 6),
        mode: col_str(stmt, 7),
        status: col_str(stmt, 8),
        lab_name: col_str(stmt, 9),
        lab_contact: col_str(stmt, 10),
        sent_at: col_str(stmt, 11),
        expected_return_date: col_str(stmt, 12),
        received_at: col_str(stmt, 13),
        cost_cents: col_i64(stmt, 14),
        cost_note: col_str(stmt, 15),
        conclusion: col_str(stmt, 16),
        uncertainty_display: col_str(stmt, 17),
        calibration_date: col_str(stmt, 18),
        valid_until: col_str(stmt, 19),
        certificate_no: col_str(stmt, 20),
        certificate_id: col_str(stmt, 21),
        has_certificate_file: col_bool(stmt, 22),
        reviewed_by: col_int(stmt, 23),
        reviewed_by_name: col_str(stmt, 24),
        reviewed_at: col_str(stmt, 25),
        review_comment: col_str(stmt, 26),
        version: col_int(stmt, 27),
        created_by: col_int(stmt, 28),
        created_by_name: col_str(stmt, 29),
        created_at: col_str(stmt, 30),
        updated_at: col_str(stmt, 31),
        points: [],
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_job failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => raise @plugin_kit.NotFound("未找到指定校准任务: \{job_id}")
    Some(j) => {
      let pts = self.get_job_points(j.id)
      { ..j, points: pts }
    }
  }
}

///|
pub fn Store::get_instrument_certificates(
  self : Store,
  instrument_id : String,
) -> Array[Certificate] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, scope, cert_no, instrument_id, job_id, instrument_version, lab_name, calibration_date, valid_until, conclusion, uncertainty_display, file_name, file_path, file_mime, file_size, file_sha256, uploaded_by, created_at FROM certificates WHERE instrument_id = ? ORDER BY calibration_date DESC, created_at DESC",
  )
  bind_str(stmt, 1, instrument_id)
  let out : Array[Certificate] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        scope: col_str(stmt, 1),
        cert_no: col_str(stmt, 2),
        instrument_id: col_str(stmt, 3),
        job_id: col_str(stmt, 4),
        instrument_version: col_int(stmt, 5),
        lab_name: col_str(stmt, 6),
        calibration_date: col_str(stmt, 7),
        valid_until: col_str(stmt, 8),
        conclusion: col_str(stmt, 9),
        uncertainty_display: col_str(stmt, 10),
        file_name: col_str(stmt, 11),
        file_path: col_str(stmt, 12),
        file_mime: col_str(stmt, 13),
        file_size: col_int(stmt, 14),
        file_sha256: col_str(stmt, 15),
        uploaded_by: col_str(stmt, 16),
        created_at: col_str(stmt, 17),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_certs failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_certificate_by_id(
  self : Store,
  cert_id : String,
) -> Certificate raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, scope, cert_no, instrument_id, job_id, instrument_version, lab_name, calibration_date, valid_until, conclusion, uncertainty_display, file_name, file_path, file_mime, file_size, file_sha256, uploaded_by, created_at FROM certificates WHERE scope = ? AND (id = ? OR job_id = ?) LIMIT 1",
  )
  bind_str(stmt, 1, DEFAULT_SCOPE)
  bind_str(stmt, 2, cert_id)
  bind_str(stmt, 3, cert_id)
  let mut found : Certificate? = None
  try {
    if stmt.step() {
      found = Some({
        id: col_str(stmt, 0),
        scope: col_str(stmt, 1),
        cert_no: col_str(stmt, 2),
        instrument_id: col_str(stmt, 3),
        job_id: col_str(stmt, 4),
        instrument_version: col_int(stmt, 5),
        lab_name: col_str(stmt, 6),
        calibration_date: col_str(stmt, 7),
        valid_until: col_str(stmt, 8),
        conclusion: col_str(stmt, 9),
        uncertainty_display: col_str(stmt, 10),
        file_name: col_str(stmt, 11),
        file_path: col_str(stmt, 12),
        file_mime: col_str(stmt, 13),
        file_size: col_int(stmt, 14),
        file_sha256: col_str(stmt, 15),
        uploaded_by: col_str(stmt, 16),
        created_at: col_str(stmt, 17),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_cert failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到指定校准证书")
  }
}

///|
pub fn Store::get_instrument_usage_logs(
  self : Store,
  instrument_id : String,
) -> Array[UsageLog] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, scope, instrument_id, operator_userid, operator_name, work_order_no, product_code, lot_no, location, checked_at, check_result, block_reason, instrument_status_snapshot, temp_release_used, notes, created_at FROM usage_logs WHERE instrument_id = ? ORDER BY checked_at DESC LIMIT 100",
  )
  bind_str(stmt, 1, instrument_id)
  let out : Array[UsageLog] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        scope: col_str(stmt, 1),
        instrument_id: col_str(stmt, 2),
        operator_userid: col_int(stmt, 3),
        operator_name: col_str(stmt, 4),
        work_order_no: col_str(stmt, 5),
        product_code: col_str(stmt, 6),
        lot_no: col_str(stmt, 7),
        location: col_str(stmt, 8),
        checked_at: col_str(stmt, 9),
        check_result: col_str(stmt, 10),
        block_reason: col_str(stmt, 11),
        instrument_status_snapshot: col_str(stmt, 12),
        temp_release_used: col_bool(stmt, 13),
        notes: col_str(stmt, 14),
        created_at: col_str(stmt, 15),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_usage_logs failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_instrument_status_changes(
  self : Store,
  instrument_id : String,
) -> Array[StatusChange] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, instrument_id, from_status, to_status, action_type, reason, operator_userid, operator_name, related_job_id, related_assessment_id, created_at FROM status_changes WHERE instrument_id = ? ORDER BY created_at DESC LIMIT 100",
  )
  bind_str(stmt, 1, instrument_id)
  let out : Array[StatusChange] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        instrument_id: col_str(stmt, 1),
        from_status: col_str(stmt, 2),
        to_status: col_str(stmt, 3),
        action_type: col_str(stmt, 4),
        reason: col_str(stmt, 5),
        operator_userid: col_int(stmt, 6),
        operator_name: col_str(stmt, 7),
        related_job_id: col_str(stmt, 8),
        related_assessment_id: col_str(stmt, 9),
        created_at: col_str(stmt, 10),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_status_changes failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_impact_assessments(
  self : Store,
  instrument_id~ : String = "",
  status~ : String = "",
) -> Array[ImpactAssessment] raise @plugin_kit.ApiFail {
  let conds : Array[String] = ["a.scope = ?"]
  let params : Array[String] = [DEFAULT_SCOPE]
  if instrument_id != "" {
    conds.push("a.instrument_id = ?")
    params.push(instrument_id)
  }
  if status != "" && status != "all" {
    conds.push("a.status = ?")
    params.push(status)
  }
  let sql = "SELECT a.id, a.scope, a.assessment_no, a.instrument_id, i.code, i.name, a.job_id, a.window_start, a.window_end, a.affected_usage_count, a.affected_usage_ids_json, a.affected_work_orders_json, a.severity, a.status, a.recheck_task_summary, a.initial_finding, a.conclusions_json, a.approved_by, a.approved_by_name, a.approved_at, a.created_by, a.created_at, a.updated_at FROM impact_assessments a JOIN instruments i ON i.id = a.instrument_id WHERE \{conds.join(" AND ")} ORDER BY a.created_at DESC"
  let stmt = prepare_stmt(self.conn, sql)
  for i = 0; i < params.length(); i = i + 1 {
    bind_str(stmt, i + 1, params[i])
  }
  let out : Array[ImpactAssessment] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        scope: col_str(stmt, 1),
        assessment_no: col_str(stmt, 2),
        instrument_id: col_str(stmt, 3),
        instrument_code: col_str(stmt, 4),
        instrument_name: col_str(stmt, 5),
        job_id: col_str(stmt, 6),
        window_start: col_str(stmt, 7),
        window_end: col_str(stmt, 8),
        affected_usage_count: col_int(stmt, 9),
        affected_usage_ids_json: col_str(stmt, 10),
        affected_work_orders_json: col_str(stmt, 11),
        severity: col_str(stmt, 12),
        status: col_str(stmt, 13),
        recheck_task_summary: col_str(stmt, 14),
        initial_finding: col_str(stmt, 15),
        conclusions_json: col_str(stmt, 16),
        approved_by: col_int(stmt, 17),
        approved_by_name: col_str(stmt, 18),
        approved_at: col_str(stmt, 19),
        created_by: col_str(stmt, 20),
        created_at: col_str(stmt, 21),
        updated_at: col_str(stmt, 22),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_impact_assessments failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_impact_assessment(
  self : Store,
  id : String,
) -> ImpactAssessment raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.scope, a.assessment_no, a.instrument_id, i.code, i.name, a.job_id, a.window_start, a.window_end, a.affected_usage_count, a.affected_usage_ids_json, a.affected_work_orders_json, a.severity, a.status, a.recheck_task_summary, a.initial_finding, a.conclusions_json, a.approved_by, a.approved_by_name, a.approved_at, a.created_by, a.created_at, a.updated_at FROM impact_assessments a JOIN instruments i ON i.id = a.instrument_id WHERE a.scope = ? AND (a.id = ? OR a.assessment_no = ?) LIMIT 1",
  )
  bind_str(stmt, 1, DEFAULT_SCOPE)
  bind_str(stmt, 2, id)
  bind_str(stmt, 3, id)
  let mut found : ImpactAssessment? = None
  try {
    if stmt.step() {
      found = Some({
        id: col_str(stmt, 0),
        scope: col_str(stmt, 1),
        assessment_no: col_str(stmt, 2),
        instrument_id: col_str(stmt, 3),
        instrument_code: col_str(stmt, 4),
        instrument_name: col_str(stmt, 5),
        job_id: col_str(stmt, 6),
        window_start: col_str(stmt, 7),
        window_end: col_str(stmt, 8),
        affected_usage_count: col_int(stmt, 9),
        affected_usage_ids_json: col_str(stmt, 10),
        affected_work_orders_json: col_str(stmt, 11),
        severity: col_str(stmt, 12),
        status: col_str(stmt, 13),
        recheck_task_summary: col_str(stmt, 14),
        initial_finding: col_str(stmt, 15),
        conclusions_json: col_str(stmt, 16),
        approved_by: col_int(stmt, 17),
        approved_by_name: col_str(stmt, 18),
        approved_at: col_str(stmt, 19),
        created_by: col_str(stmt, 20),
        created_at: col_str(stmt, 21),
        updated_at: col_str(stmt, 22),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_impact_assessment failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(ia) => ia
    None => raise @plugin_kit.NotFound("未找到指定影响评估单: \{id}")
  }
}

///|
/// Register a new measuring instrument + primary specification + calibration plan.
pub fn Store::create_instrument(
  self : Store,
  inp : CreateInstrumentInput,
  actor : AuthUser,
) -> Instrument raise @plugin_kit.ApiFail {
  let code = inp.code.trim().to_owned()
  let name = inp.name.trim().to_owned()
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("INVALID_INPUT", "设备编号与设备名称不能为空")
  }
  let cycle = if inp.cycle_days <= 0 { 365 } else { inp.cycle_days }
  let today = today_workspace_ymd()
  let next_due = if inp.next_due_date != "" {
    match parse_ymd(inp.next_due_date) {
      Some(_) => inp.next_due_date
      None => raise @plugin_kit.BadRequest("INVALID_DATE", "下次校准日期格式必须为 YYYY-MM-DD")
    }
  } else {
    add_days_ymd(today, cycle).unwrap_or("2027-12-31")
  }
  let days_rem = diff_ymd_days(today, next_due).unwrap_or(cycle)
  let init_status = if days_rem <= 30 { "due_soon" } else { "active" }
  let now = @plugin_kit.now_iso()
  let inst_id = next_id("inst")
  let spec_id = next_id("spec")
  let plan_id = next_id("plan")
  let unit = if inp.unit == "" { "mm" } else { inp.unit }
  let res = if inp.resolution == "" { "0.01" } else { inp.resolution }
  let acc = if inp.accuracy_class == "" { "1级" } else { inp.accuracy_class }
  let tp = if inp.tolerance_plus == "" { "0.03" } else { inp.tolerance_plus }
  let tm = if inp.tolerance_minus == "" { "-\{tp}" } else { inp.tolerance_minus }
  let rmode = if inp.rounding_mode == "half_even" { "half_even" } else { "half_up" }
  let rdisp = if inp.range_display == "" { "0–150 \{unit}" } else { inp.range_display }
  let crit = match inp.criticality {
    "critical" | "major" | "general" => inp.criticality
    _ => "major"
  }
  let cmode = if inp.calibration_mode == "internal" { "internal" } else { "external" }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO instruments (id, scope, code, name, instrument_type, model, serial_no, manufacturer, department, location, owner_userid, owner_name, criticality, status, status_reason, paused, pause_reason, calibration_mode, cycle_days, cycle_usage_limit, usage_count_since_cal, last_calibrated_at, last_passed_at, next_due_date, version, source_key, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, '', ?, ?, ?, 0, '', '', ?, 1, ?, ?, ?, ?)",
    )
    bind_str(stmt, 1, inst_id)
    bind_str(stmt, 2, DEFAULT_SCOPE)
    bind_str(stmt, 3, code)
    bind_str(stmt, 4, name)
    bind_str(stmt, 5, if inp.instrument_type == "" { "caliper" } else { inp.instrument_type })
    bind_str(stmt, 6, inp.model)
    bind_str(stmt, 7, inp.serial_no)
    bind_str(stmt, 8, inp.manufacturer)
    bind_str(stmt, 9, inp.department)
    bind_str(stmt, 10, inp.location)
    bind_int(stmt, 11, inp.owner_userid)
    bind_str(stmt, 12, if inp.owner_name == "" { actor.nickname } else { inp.owner_name })
    bind_str(stmt, 13, crit)
    bind_str(stmt, 14, init_status)
    bind_str(stmt, 15, cmode)
    bind_int(stmt, 16, cycle)
    bind_int(stmt, 17, inp.cycle_usage_limit)
    bind_str(stmt, 18, next_due)
    bind_str(stmt, 19, inp.source_key)
    bind_int(stmt, 20, actor.userid)
    bind_str(stmt, 21, now)
    bind_str(stmt, 22, now)
    step_and_finalize(stmt)

    let sp = prepare_stmt(
      self.conn,
      "INSERT INTO instrument_specs (id, instrument_id, parameter_name, range_min, range_max, range_display, unit, resolution, accuracy_class, tolerance_plus, tolerance_minus, rounding_mode, conversion_unit, conversion_factor, created_at) VALUES (?, ?, '主量程规格', '0', '150', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(sp, 1, spec_id)
    bind_str(sp, 2, inst_id)
    bind_str(sp, 3, rdisp)
    bind_str(sp, 4, unit)
    bind_str(sp, 5, res)
    bind_str(sp, 6, acc)
    bind_str(sp, 7, tp)
    bind_str(sp, 8, tm)
    bind_str(sp, 9, rmode)
    bind_str(sp, 10, inp.conversion_unit)
    bind_str(sp, 11, if inp.conversion_factor == "" { "1" } else { inp.conversion_factor })
    bind_str(sp, 12, now)
    step_and_finalize(sp)

    let pl = prepare_stmt(
      self.conn,
      "INSERT INTO calibration_plans (id, scope, instrument_id, trigger_type, interval_days, usage_threshold, remind_30d, remind_7d, remind_1d, status, pause_reason, next_due_date, last_reminded_stage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1, 'active', '', ?, 'none', ?, ?)",
    )
    bind_str(pl, 1, plan_id)
    bind_str(pl, 2, DEFAULT_SCOPE)
    bind_str(pl, 3, inst_id)
    bind_str(pl, 4, if inp.cycle_usage_limit > 0 { "usage" } else { "time" })
    bind_int(pl, 5, cycle)
    bind_int(pl, 6, inp.cycle_usage_limit)
    bind_str(pl, 7, next_due)
    bind_str(pl, 8, now)
    bind_str(pl, 9, now)
    step_and_finalize(pl)

    self.record_status_change(inst_id, "", init_status, "create", "量检具建档入账", actor)
    let det : Map[String, Json] = Map([])
    det["code"] = Json::string(code)
    det["name"] = Json::string(name)
    det["nextDueDate"] = Json::string(next_due)
    self.append_audit(actor, "instrument.create", "instrument", inst_id, Json::object(det))
    self.enqueue_outbox("instrument.created", "instrument", inst_id, Json::object(det))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_instrument(inst_id)
}

///|
/// Update instrument metadata or pause/resume calibration plan (lent_out / inactive / lost / sealed).
pub fn Store::update_instrument(
  self : Store,
  inst_id : String,
  location : String?,
  department : String?,
  owner_name : String?,
  paused : Bool?,
  pause_reason : String?,
  status_reason : String?,
  expected_version : Int32,
  actor : AuthUser,
) -> Instrument raise @plugin_kit.ApiFail {
  let cur = self.get_instrument(inst_id)
  if expected_version > 0 && cur.version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "设备记录已被他人更新，请刷新后重试")
  }
  let next_loc = location.unwrap_or(cur.location)
  let next_dept = department.unwrap_or(cur.department)
  let next_owner = owner_name.unwrap_or(cur.owner_name)
  let next_paused = paused.unwrap_or(cur.paused)
  let next_pr = if next_paused {
    let pr = pause_reason.unwrap_or(cur.pause_reason)
    match pr {
      "lent_out" | "inactive" | "lost" | "sealed" => pr
      _ => raise @plugin_kit.BadRequest("INVALID_PAUSE_REASON", "暂停原因必须为借出(lent_out)、停用(inactive)、丢失(lost)或封存(sealed)")
    }
  } else {
    ""
  }
  let next_sr = status_reason.unwrap_or(cur.status_reason)
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE instruments SET location = ?, department = ?, owner_name = ?, paused = ?, pause_reason = ?, status_reason = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
    )
    bind_str(stmt, 1, next_loc)
    bind_str(stmt, 2, next_dept)
    bind_str(stmt, 3, next_owner)
    bind_bool(stmt, 4, next_paused)
    bind_str(stmt, 5, next_pr)
    bind_str(stmt, 6, next_sr)
    bind_str(stmt, 7, now)
    bind_str(stmt, 8, cur.id)
    bind_int(stmt, 9, cur.version)
    step_and_finalize(stmt)
    if sqlite_changes(self.conn) != 1 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "设备并发修改冲突")
    }

    if next_paused != cur.paused {
      let plan_st = if next_paused { "paused" } else { "active" }
      let ps = prepare_stmt(
        self.conn,
        "UPDATE calibration_plans SET status = ?, pause_reason = ?, updated_at = ? WHERE instrument_id = ?",
      )
      bind_str(ps, 1, plan_st)
      bind_str(ps, 2, next_pr)
      bind_str(ps, 3, now)
      bind_str(ps, 4, cur.id)
      step_and_finalize(ps)

      let act = if next_paused { "pause_plan" } else { "resume_plan" }
      let rsn = if next_paused {
        "暂停校准计划（\{next_pr}）：\{next_sr}"
      } else {
        "恢复校准计划：\{next_sr}"
      }
      self.record_status_change(cur.id, cur.status, cur.status, act, rsn, actor)
    }

    let det : Map[String, Json] = Map([])
    det["code"] = Json::string(cur.code)
    det["paused"] = Json::boolean(next_paused)
    det["pauseReason"] = Json::string(next_pr)
    self.append_audit(actor, "instrument.update", "instrument", cur.id, Json::object(det))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_instrument(cur.id)
}

///|
/// Retire or restore an instrument with mandatory reason and audit trail.
pub fn Store::retire_or_restore_instrument(
  self : Store,
  inst_id : String,
  action : String,
  reason : String,
  expected_version : Int32,
  actor : AuthUser,
) -> Instrument raise @plugin_kit.ApiFail {
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "停用或恢复设备必须填写明确原因")
  }
  let cur = self.get_instrument(inst_id)
  if expected_version > 0 && cur.version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "设备版本已变化，请刷新后重试")
  }
  let is_restore = action == "restore"
  if is_restore && cur.status != "retired" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅已停用(retired)设备可执行恢复操作")
  }
  if !is_restore && cur.status == "retired" {
    raise @plugin_kit.Conflict("ALREADY_RETIRED", "设备已处于停用状态")
  }
  let next_status = if is_restore { "due_soon" } else { "retired" }
  let plan_status = if is_restore { "active" } else { "paused" }
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE instruments SET status = ?, status_reason = ?, paused = ?, pause_reason = ?, temp_release_until = '', temp_release_scope = '', version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
    )
    bind_str(stmt, 1, next_status)
    bind_str(stmt, 2, clean_reason)
    bind_bool(stmt, 3, false)
    bind_str(stmt, 4, "")
    bind_str(stmt, 5, now)
    bind_str(stmt, 6, cur.id)
    bind_int(stmt, 7, cur.version)
    step_and_finalize(stmt)
    if sqlite_changes(self.conn) != 1 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "设备并发修改冲突")
    }

    let ps = prepare_stmt(
      self.conn,
      "UPDATE calibration_plans SET status = ?, pause_reason = ?, updated_at = ? WHERE instrument_id = ?",
    )
    bind_str(ps, 1, plan_status)
    bind_str(ps, 2, if is_restore { "" } else { "retired" })
    bind_str(ps, 3, now)
    bind_str(ps, 4, cur.id)
    step_and_finalize(ps)

    self.record_status_change(
      cur.id,
      cur.status,
      next_status,
      if is_restore { "restore" } else { "retire" },
      clean_reason,
      actor,
    )
    let det : Map[String, Json] = Map([])
    det["code"] = Json::string(cur.code)
    det["action"] = Json::string(if is_restore { "restore" } else { "retire" })
    det["reason"] = Json::string(clean_reason)
    self.append_audit(
      actor,
      if is_restore { "instrument.restore" } else { "instrument.retire" },
      "instrument",
      cur.id,
      Json::object(det),
    )
    self.enqueue_outbox(
      if is_restore { "instrument.restored" } else { "instrument.retired" },
      "instrument",
      cur.id,
      Json::object(det),
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_instrument(cur.id)
}

///|
/// Scan active plans for 30 / 7 / 1 day due reminders and overdue alerts.
pub fn Store::scan_reminders(
  self : Store,
  as_of_ymd~ : String = "",
) -> Array[Reminder] raise @plugin_kit.ApiFail {
  let today = if as_of_ymd != "" { as_of_ymd } else { today_workspace_ymd() }
  let now = @plugin_kit.now_iso()
  let q = prepare_stmt(
    self.conn,
    "SELECT i.id, i.code, i.name, i.status, i.next_due_date, p.id, p.remind_30d, p.remind_7d, p.remind_1d FROM instruments i LEFT JOIN calibration_plans p ON p.instrument_id = i.id WHERE i.scope = ? AND i.paused = 0 AND i.status NOT IN ('retired', 'quarantined', 'sent_out', 'awaiting_review') AND i.next_due_date != ''",
  )
  bind_str(q, 1, DEFAULT_SCOPE)
  let targets : Array[(String, String, String, String, String, String, Bool, Bool, Bool)] = []
  try {
    while q.step() {
      targets.push((
        col_str(q, 0),
        col_str(q, 1),
        col_str(q, 2),
        col_str(q, 3),
        col_str(q, 4),
        col_str(q, 5),
        col_bool(q, 6),
        col_bool(q, 7),
        col_bool(q, 8),
      ))
    }
  } catch {
    e => {
      q.finalize() catch { _ => () }
      raise @plugin_kit.Internal("scan_reminders failed: \{@debug.to_string(e)}")
    }
  }
  q.finalize() catch { _ => () }

  for t in targets {
    let (inst_id, code, name, st, due, pid, r30, r7, r1) = t
    match diff_ymd_days(today, due) {
      None => ()
      Some(days_rem) => {
        let stage = if days_rem < 0 {
          "overdue"
        } else if days_rem <= 1 && r1 {
          "1d"
        } else if days_rem <= 7 && r7 {
          "7d"
        } else if days_rem <= 30 && r30 {
          "30d"
        } else {
          ""
        }
        if stage != "" {
          let msg = if days_rem < 0 {
            "\{code} \{name} 已逾期 \{-days_rem} 天（到期日 \{due}）"
          } else {
            "\{code} \{name} 将于 \{due} 到期（剩余 \{days_rem} 天，\{stage} 提醒）"
          }
          let ins = prepare_stmt(
            self.conn,
            "INSERT OR IGNORE INTO reminders (id, scope, instrument_id, plan_id, stage, due_date, days_remaining, message, acknowledged, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
          )
          bind_str(ins, 1, next_id("rem"))
          bind_str(ins, 2, DEFAULT_SCOPE)
          bind_str(ins, 3, inst_id)
          bind_str(ins, 4, pid)
          bind_str(ins, 5, stage)
          bind_str(ins, 6, due)
          bind_int(ins, 7, days_rem)
          bind_str(ins, 8, msg)
          bind_str(ins, 9, now)
          step_and_finalize(ins)
          if sqlite_changes(self.conn) == 1 {
            let p : Map[String, Json] = Map([])
            p["instrumentCode"] = Json::string(code)
            p["stage"] = Json::string(stage)
            p["dueDate"] = Json::string(due)
            p["daysRemaining"] = Json::number(days_rem.to_double())
            self.enqueue_outbox("calibration.due_reminder", "instrument", inst_id, Json::object(p))
          }
          if st == "active" || st == "calibrated" {
            let up = prepare_stmt(
              self.conn,
              "UPDATE instruments SET status = 'due_soon', updated_at = ? WHERE id = ?",
            )
            bind_str(up, 1, now)
            bind_str(up, 2, inst_id)
            step_and_finalize(up)
          }
          if pid != "" {
            let up2 = prepare_stmt(
              self.conn,
              "UPDATE calibration_plans SET last_reminded_stage = ?, updated_at = ? WHERE id = ?",
            )
            bind_str(up2, 1, stage)
            bind_str(up2, 2, now)
            bind_str(up2, 3, pid)
            step_and_finalize(up2)
          }
        }
      }
    }
  }
  self.list_reminders()
}

///|
pub fn Store::list_reminders(self : Store) -> Array[Reminder] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.instrument_id, i.code, i.name, i.owner_name, i.department, r.plan_id, r.stage, r.due_date, r.days_remaining, r.message, r.acknowledged, r.created_at FROM reminders r JOIN instruments i ON i.id = r.instrument_id WHERE r.scope = ? ORDER BY r.days_remaining ASC, r.created_at DESC LIMIT 100",
  )
  bind_str(stmt, 1, DEFAULT_SCOPE)
  let out : Array[Reminder] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        instrument_id: col_str(stmt, 1),
        instrument_code: col_str(stmt, 2),
        instrument_name: col_str(stmt, 3),
        owner_name: col_str(stmt, 4),
        department: col_str(stmt, 5),
        plan_id: col_str(stmt, 6),
        stage: col_str(stmt, 7),
        due_date: col_str(stmt, 8),
        days_remaining: col_int(stmt, 9),
        message: col_str(stmt, 10),
        acknowledged: col_bool(stmt, 11),
        created_at: col_str(stmt, 12),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_reminders failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Create calibration job for an instrument.
pub fn Store::create_calibration_job(
  self : Store,
  inst_id : String,
  mode : String,
  lab_name : String,
  lab_contact : String,
  expected_return_date : String,
  cost_cents : Int64,
  cost_note : String,
  actor : AuthUser,
) -> CalibrationJob raise @plugin_kit.ApiFail {
  let inst = self.get_instrument(inst_id)
  if inst.status == "retired" {
    raise @plugin_kit.Conflict("INSTRUMENT_RETIRED", "已停用设备需先恢复后才能发起校准任务")
  }
  let plans = self.get_instrument_plans(inst.id)
  let plan_id = if plans.length() > 0 { plans[0].id } else { "" }
  let jmode = if mode == "internal" { "internal" } else { "external" }
  let job_id = next_id("job")
  let seq = (@plugin_kit.now_ms() % 100000L).to_string()
  let job_no = "JOB-\{today_workspace_ymd()[:4].to_owned()}-\{seq}"
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO calibration_jobs (id, scope, job_no, instrument_id, plan_id, mode, status, lab_name, lab_contact, sent_at, expected_return_date, received_at, cost_cents, cost_note, version, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'planned', ?, ?, '', ?, '', ?, ?, 1, ?, ?, ?, ?)",
    )
    bind_str(stmt, 1, job_id)
    bind_str(stmt, 2, DEFAULT_SCOPE)
    bind_str(stmt, 3, job_no)
    bind_str(stmt, 4, inst.id)
    bind_str(stmt, 5, plan_id)
    bind_str(stmt, 6, jmode)
    bind_str(stmt, 7, if lab_name == "" && jmode == "internal" { "企业内部计量室" } else { lab_name })
    bind_str(stmt, 8, lab_contact)
    bind_str(stmt, 9, expected_return_date)
    bind_i64(stmt, 10, if cost_cents < 0L { 0L } else { cost_cents })
    bind_str(stmt, 11, cost_note)
    bind_int(stmt, 12, actor.userid)
    bind_str(stmt, 13, actor.nickname)
    bind_str(stmt, 14, now)
    bind_str(stmt, 15, now)
    step_and_finalize(stmt)

    let det : Map[String, Json] = Map([])
    det["jobNo"] = Json::string(job_no)
    det["instrumentCode"] = Json::string(inst.code)
    det["mode"] = Json::string(jmode)
    self.append_audit(actor, "calibration_job.create", "calibration_job", job_id, Json::object(det))
    self.enqueue_outbox("calibration_job.created", "calibration_job", job_id, Json::object(det))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_calibration_job(job_id)
}

///|
/// Dispatch instrument for calibration (planned -> sent_out).
pub fn Store::send_calibration_job(
  self : Store,
  job_id : String,
  lab_name : String,
  lab_contact : String,
  expected_return_date : String,
  cost_cents : Int64?,
  cost_note : String,
  expected_version : Int32,
  actor : AuthUser,
) -> CalibrationJob raise @plugin_kit.ApiFail {
  let job = self.get_calibration_job(job_id)
  if job.status != "planned" {
    raise @plugin_kit.Conflict("INVALID_JOB_STATE", "仅待送检(planned)任务可执行送出登记")
  }
  if expected_version > 0 && job.version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "任务版本已变化，请刷新后重试")
  }
  let inst = self.get_instrument(job.instrument_id)
  let now = @plugin_kit.now_iso()
  let next_lab = if lab_name != "" { lab_name } else { job.lab_name }
  let next_contact = if lab_contact != "" { lab_contact } else { job.lab_contact }
  let next_ret = if expected_return_date != "" { expected_return_date } else { job.expected_return_date }
  let next_cost = cost_cents.unwrap_or(job.cost_cents)
  let next_note = if cost_note != "" { cost_note } else { job.cost_note }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE calibration_jobs SET status = 'sent_out', lab_name = ?, lab_contact = ?, sent_at = ?, expected_return_date = ?, cost_cents = ?, cost_note = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = 'planned' AND version = ?",
    )
    bind_str(stmt, 1, next_lab)
    bind_str(stmt, 2, next_contact)
    bind_str(stmt, 3, now)
    bind_str(stmt, 4, next_ret)
    bind_i64(stmt, 5, next_cost)
    bind_str(stmt, 6, next_note)
    bind_str(stmt, 7, now)
    bind_str(stmt, 8, job.id)
    bind_int(stmt, 9, job.version)
    step_and_finalize(stmt)
    if sqlite_changes(self.conn) != 1 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "送检登记并发冲突")
    }

    let up_inst = prepare_stmt(
      self.conn,
      "UPDATE instruments SET status = 'sent_out', status_reason = ?, version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up_inst, 1, "已送往 \{next_lab}，预计回收 \{next_ret}")
    bind_str(up_inst, 2, now)
    bind_str(up_inst, 3, inst.id)
    step_and_finalize(up_inst)

    self.record_status_change(
      inst.id,
      inst.status,
      "sent_out",
      "send_out",
      "送检单 \{job.job_no} 已送往 \{next_lab}",
      actor,
      related_job_id=job.id,
    )
    let det : Map[String, Json] = Map([])
    det["jobNo"] = Json::string(job.job_no)
    det["labName"] = Json::string(next_lab)
    det["expectedReturnDate"] = Json::string(next_ret)
    self.append_audit(actor, "calibration_job.send", "calibration_job", job.id, Json::object(det))
    self.enqueue_outbox("calibration_job.sent", "calibration_job", job.id, Json::object(det))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_calibration_job(job.id)
}

///|
/// Helper: build impact assessment over full window since last passing calibration.
fn Store::create_oot_impact_internal(
  self : Store,
  inst : Instrument,
  job_id : String,
  finding : String,
  actor : AuthUser,
) -> ImpactAssessment raise @plugin_kit.ApiFail {
  let window_start = if inst.last_passed_at != "" {
    inst.last_passed_at
  } else {
    inst.created_at
  }
  let window_end = @plugin_kit.now_iso()

  // Collect all allowed/temp-release usage logs since last_passed_at
  let ustmt = prepare_stmt(
    self.conn,
    "SELECT id, work_order_no FROM usage_logs WHERE instrument_id = ? AND check_result IN ('allowed', 'allowed_temp_release') AND checked_at >= ? ORDER BY checked_at ASC",
  )
  bind_str(ustmt, 1, inst.id)
  bind_str(ustmt, 2, window_start)
  let usage_ids : Array[Json] = []
  let work_orders : Array[Json] = []
  let seen_wo : Map[String, Bool] = Map([])
  try {
    while ustmt.step() {
      usage_ids.push(Json::string(col_str(ustmt, 0)))
      let wo = col_str(ustmt, 1)
      if wo != "" && !seen_wo.contains(wo) {
        seen_wo[wo] = true
        work_orders.push(Json::string(wo))
      }
    }
  } catch {
    e => {
      ustmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("query affected usages failed: \{@debug.to_string(e)}")
    }
  }
  ustmt.finalize() catch { _ => () }

  let ia_id = next_id("ia")
  let seq = (@plugin_kit.now_ms() % 100000L).to_string()
  let ia_no = "IA-\{today_workspace_ymd()[:4].to_owned()}-\{seq}"
  let wo_count = work_orders.length()
  let recheck = if wo_count > 0 {
    "需使用合格替代量具对受影响的 \{wo_count} 个工单（共 \{usage_ids.length()} 次使用记录）执行产品复检确认"
  } else {
    "复核设备自上次合格(\{window_start})以来现场留存记录，确认无受影响批次后关闭评估"
  }

  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO impact_assessments (id, scope, assessment_no, instrument_id, job_id, window_start, window_end, affected_usage_count, affected_usage_ids_json, affected_work_orders_json, severity, status, recheck_task_summary, initial_finding, conclusions_json, approved_by, approved_by_name, approved_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'high', 'open', ?, ?, '[]', 0, '', '', ?, ?, ?)",
  )
  bind_str(ins, 1, ia_id)
  bind_str(ins, 2, DEFAULT_SCOPE)
  bind_str(ins, 3, ia_no)
  bind_str(ins, 4, inst.id)
  bind_str(ins, 5, job_id)
  bind_str(ins, 6, window_start)
  bind_str(ins, 7, window_end)
  bind_int(ins, 8, usage_ids.length())
  bind_str(ins, 9, Json::array(usage_ids).stringify())
  bind_str(ins, 10, Json::array(work_orders).stringify())
  bind_str(ins, 11, recheck)
  bind_str(ins, 12, finding)
  bind_str(ins, 13, actor.nickname)
  bind_str(ins, 14, window_end)
  bind_str(ins, 15, window_end)
  step_and_finalize(ins)

  let det : Map[String, Json] = Map([])
  det["assessmentNo"] = Json::string(ia_no)
  det["instrumentCode"] = Json::string(inst.code)
  det["affectedUsageCount"] = Json::number(usage_ids.length().to_double())
  self.enqueue_outbox("impact_assessment.created", "impact_assessment", ia_id, Json::object(det))
  self.get_impact_assessment(ia_id)
}

///|
/// Submit multi-point calibration results, compute exact error = measured - standard,
/// validate unique certificate number & valid_until >= calibration_date.
/// If any point exceeds tolerance (or conclusion == 'fail'), immediately quarantines
/// the instrument and generates an impact assessment (while job awaits quality review).
pub fn Store::submit_calibration_results(
  self : Store,
  job_id : String,
  cert_no : String,
  cal_date : String,
  valid_until : String,
  uncertainty_display : String,
  requested_conclusion : String,
  points : Array[PointInput],
  expected_version : Int32,
  actor : AuthUser,
) -> (CalibrationJob, ImpactAssessment?) raise @plugin_kit.ApiFail {
  let job = self.get_calibration_job(job_id)
  if job.status != "planned" && job.status != "sent_out" && job.status != "results_entered" {
    raise @plugin_kit.Conflict("INVALID_JOB_STATE", "当前任务状态(\{job.status})不允许录入校准结果")
  }
  if expected_version > 0 && job.version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "任务版本冲突，请刷新后重试")
  }
  let clean_cert = cert_no.trim().to_owned()
  if clean_cert == "" {
    raise @plugin_kit.BadRequest("CERT_NO_REQUIRED", "必须填写唯一证书编号")
  }
  if parse_ymd(cal_date) is None || parse_ymd(valid_until) is None {
    raise @plugin_kit.BadRequest("INVALID_DATE", "校准日期与有效期截止日必须为 YYYY-MM-DD 格式")
  }
  // Invariant: certificate validity must cover calibration date and not be reversed
  match diff_ymd_days(cal_date, valid_until) {
    Some(d) if d >= 0 => ()
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_VALIDITY_RANGE",
        "证书有效期截止日(\{valid_until})不得早于校准日期(\{cal_date})",
      )
  }
  if points.length() == 0 {
    raise @plugin_kit.BadRequest("POINTS_REQUIRED", "至少录入一个校准测量点")
  }

  let inst = self.get_instrument(job.instrument_id)
  let specs = self.get_instrument_specs(inst.id)
  let def_unit = if specs.length() > 0 && specs[0].unit != "" { specs[0].unit } else { "mm" }
  let def_tol = if specs.length() > 0 && specs[0].tolerance_plus != "" { specs[0].tolerance_plus } else { "0.03" }
  let def_rmode = if specs.length() > 0 && specs[0].rounding_mode != "" { specs[0].rounding_mode } else { "half_up" }
  let def_cunit = if specs.length() > 0 { specs[0].conversion_unit } else { "" }
  let def_cfactor = if specs.length() > 0 { specs[0].conversion_factor } else { "1" }

  // Pre-validate and compute all points with exact fixed-point decimal math
  let computed : Array[(Int32, String, String, String, String, String, String, String, String, String, String, Bool, String)] = []
  let mut any_oot = false
  let mut max_err_disp = ""
  let mut max_err_abs = -1L

  for idx = 0; idx < points.length(); idx = idx + 1 {
    let pt = points[idx]
    let std_scaled = match parse_decimal_scaled(pt.standard_value) {
      Some(v) => v
      None => raise @plugin_kit.BadRequest("INVALID_POINT", "第 \{idx + 1} 点标准值不是合法数字")
    }
    let meas_scaled = match parse_decimal_scaled(pt.measured_value) {
      Some(v) => v
      None => raise @plugin_kit.BadRequest("INVALID_POINT", "第 \{idx + 1} 点实测值不是合法数字")
    }
    let tol_str = if pt.tolerance_limit != "" { pt.tolerance_limit } else { def_tol }
    let tol_scaled = abs_i64(parse_decimal_scaled(tol_str).unwrap_or(300L))
    // Invariant: error = measured - standard
    let err_scaled = meas_scaled - std_scaled
    let in_tol = abs_i64(err_scaled) <= tol_scaled
    if !in_tol {
      any_oot = true
    }
    if abs_i64(err_scaled) > max_err_abs {
      max_err_abs = abs_i64(err_scaled)
      max_err_disp = format_decimal_scaled(err_scaled, min_decimals=2, show_plus=true)
    }

    let unit = if pt.unit != "" { pt.unit } else { def_unit }
    let rmode = if pt.rounding_mode == "half_even" {
      "half_even"
    } else if pt.rounding_mode == "half_up" {
      "half_up"
    } else {
      def_rmode
    }
    let cunit = if pt.conversion_unit != "" { pt.conversion_unit } else { def_cunit }
    let cfactor_str = if pt.conversion_factor != "" { pt.conversion_factor } else { def_cfactor }
    let cfactor_scaled = match parse_decimal_scaled(cfactor_str) {
      Some(v) if cfactor_str != "" => v
      _ => default_conversion_factor(unit, cunit).unwrap_or(DEC_SCALE)
    }
    let conv_err_scaled = mul_decimal_scaled(err_scaled, cfactor_scaled, rmode)
    let conv_err_str = if cunit != "" && cunit != unit {
      format_decimal_scaled(conv_err_scaled, min_decimals=2, show_plus=true)
    } else {
      ""
    }

    computed.push((
      idx + 1,
      if pt.label == "" { "点位 \{idx + 1}" } else { pt.label },
      unit,
      format_decimal_scaled(std_scaled, min_decimals=2, show_plus=false),
      format_decimal_scaled(meas_scaled, min_decimals=2, show_plus=false),
      format_decimal_scaled(err_scaled, min_decimals=2, show_plus=true),
      format_decimal_scaled(tol_scaled, min_decimals=2, show_plus=false),
      cunit,
      format_decimal_scaled(cfactor_scaled, min_decimals=0, show_plus=false),
      conv_err_str,
      rmode,
      in_tol,
      pt.uncertainty,
    ))
  }

  let conclusion = if any_oot || requested_conclusion == "fail" {
    "fail"
  } else {
    "pass"
  }
  let now = @plugin_kit.now_iso()
  let mut created_ia : ImpactAssessment? = None

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    // Check duplicate cert_no within scope (excluding same job re-submission)
    let dup = prepare_stmt(
      self.conn,
      "SELECT id FROM certificates WHERE scope = ? AND cert_no = ? AND job_id != ? LIMIT 1",
    )
    bind_str(dup, 1, DEFAULT_SCOPE)
    bind_str(dup, 2, clean_cert)
    bind_str(dup, 3, job.id)
    let has_dup = step_row(dup)
    dup.finalize() catch { _ => () }
    if has_dup {
      raise @plugin_kit.Conflict(
        "DUPLICATE_CERTIFICATE_NO",
        "证书编号 '\{clean_cert}' 已存在，禁止重复使用同一证书编号",
      )
    }

    // Replace points for this job
    let del_pts = prepare_stmt(self.conn, "DELETE FROM calibration_points WHERE job_id = ?")
    bind_str(del_pts, 1, job.id)
    step_and_finalize(del_pts)

    let ins_pt = prepare_stmt(
      self.conn,
      "INSERT INTO calibration_points (id, job_id, point_order, label, unit, standard_value, measured_value, error_value, tolerance_limit, conversion_unit, conversion_factor, converted_error, rounding_mode, in_tolerance, uncertainty, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    for row in computed {
      let (ord, lbl, unit, sv, mv, ev, tol, cu, cf, cev, rm, ok, unc) = row
      ins_pt.reset() catch { _ => () }
      bind_str(ins_pt, 1, next_id("pt"))
      bind_str(ins_pt, 2, job.id)
      bind_int(ins_pt, 3, ord)
      bind_str(ins_pt, 4, lbl)
      bind_str(ins_pt, 5, unit)
      bind_str(ins_pt, 6, sv)
      bind_str(ins_pt, 7, mv)
      bind_str(ins_pt, 8, ev)
      bind_str(ins_pt, 9, tol)
      bind_str(ins_pt, 10, cu)
      bind_str(ins_pt, 11, cf)
      bind_str(ins_pt, 12, cev)
      bind_str(ins_pt, 13, rm)
      bind_bool(ins_pt, 14, ok)
      bind_str(ins_pt, 15, unc)
      bind_str(ins_pt, 16, now)
      let _ = step_row(ins_pt)
    }
    ins_pt.finalize() catch { _ => () }

    // Upsert certificate bound to job & instrument version
    let existing_cert = prepare_stmt(
      self.conn,
      "SELECT id FROM certificates WHERE job_id = ? LIMIT 1",
    )
    bind_str(existing_cert, 1, job.id)
    let mut existing_cid = ""
    if step_row(existing_cert) {
      existing_cid = col_str(existing_cert, 0)
    }
    existing_cert.finalize() catch { _ => () }

    if existing_cid != "" {
      let upc = prepare_stmt(
        self.conn,
        "UPDATE certificates SET cert_no = ?, instrument_version = ?, lab_name = ?, calibration_date = ?, valid_until = ?, conclusion = ?, uncertainty_display = ? WHERE id = ?",
      )
      bind_str(upc, 1, clean_cert)
      bind_int(upc, 2, inst.version)
      bind_str(upc, 3, job.lab_name)
      bind_str(upc, 4, cal_date)
      bind_str(upc, 5, valid_until)
      bind_str(upc, 6, conclusion)
      bind_str(upc, 7, uncertainty_display)
      bind_str(upc, 8, existing_cid)
      step_and_finalize(upc)
    } else {
      let insc = prepare_stmt(
        self.conn,
        "INSERT INTO certificates (id, scope, cert_no, instrument_id, job_id, instrument_version, lab_name, calibration_date, valid_until, conclusion, uncertainty_display, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(insc, 1, next_id("cert"))
      bind_str(insc, 2, DEFAULT_SCOPE)
      bind_str(insc, 3, clean_cert)
      bind_str(insc, 4, inst.id)
      bind_str(insc, 5, job.id)
      bind_int(insc, 6, inst.version)
      bind_str(insc, 7, job.lab_name)
      bind_str(insc, 8, cal_date)
      bind_str(insc, 9, valid_until)
      bind_str(insc, 10, conclusion)
      bind_str(insc, 11, uncertainty_display)
      bind_str(insc, 12, actor.nickname)
      bind_str(insc, 13, now)
      step_and_finalize(insc)
    }

    // Move job to awaiting_review
    let upj = prepare_stmt(
      self.conn,
      "UPDATE calibration_jobs SET status = 'awaiting_review', received_at = ?, conclusion = ?, uncertainty_display = ?, calibration_date = ?, valid_until = ?, certificate_no = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
    )
    bind_str(upj, 1, now)
    bind_str(upj, 2, conclusion)
    bind_str(upj, 3, uncertainty_display)
    bind_str(upj, 4, cal_date)
    bind_str(upj, 5, valid_until)
    bind_str(upj, 6, clean_cert)
    bind_str(upj, 7, now)
    bind_str(upj, 8, job.id)
    bind_int(upj, 9, job.version)
    step_and_finalize(upj)
    if sqlite_changes(self.conn) != 1 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "任务并发修改冲突")
    }

    // Immediate OOT safety interlock: if out-of-tolerance / fail, quarantine immediately & generate impact assessment!
    if conclusion == "fail" {
      let reason_txt = "校准录数超差（最大误差 \{max_err_disp} \{def_unit}），已立即隔离并生成影响评估待质量复核"
      let upi = prepare_stmt(
        self.conn,
        "UPDATE instruments SET status = 'quarantined', status_reason = ?, last_calibrated_at = ?, temp_release_until = '', temp_release_scope = '', version = version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(upi, 1, reason_txt)
      bind_str(upi, 2, cal_date)
      bind_str(upi, 3, now)
      bind_str(upi, 4, inst.id)
      step_and_finalize(upi)

      let ia = self.create_oot_impact_internal(inst, job.id, reason_txt, actor)
      created_ia = Some(ia)
      self.record_status_change(
        inst.id,
        inst.status,
        "quarantined",
        "oot_detected",
        reason_txt,
        actor,
        related_job_id=job.id,
        related_assessment_id=ia.id,
      )
    } else {
      let upi = prepare_stmt(
        self.conn,
        "UPDATE instruments SET status = 'awaiting_review', status_reason = ?, version = version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(upi, 1, "证书 \{clean_cert} 数据已录入，等待质量负责人审核")
      bind_str(upi, 2, now)
      bind_str(upi, 3, inst.id)
      step_and_finalize(upi)

      self.record_status_change(
        inst.id,
        inst.status,
        "awaiting_review",
        "results_submitted",
        "录入 \{computed.length()} 个校准点（证书 \{clean_cert}），提交审核",
        actor,
        related_job_id=job.id,
      )
    }

    let det : Map[String, Json] = Map([])
    det["jobNo"] = Json::string(job.job_no)
    det["certificateNo"] = Json::string(clean_cert)
    det["conclusion"] = Json::string(conclusion)
    det["maxError"] = Json::string(max_err_disp)
    self.append_audit(actor, "calibration_job.results", "calibration_job", job.id, Json::object(det))
    self.enqueue_outbox("calibration_job.results_recorded", "calibration_job", job.id, Json::object(det))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  (self.get_calibration_job(job.id), created_ia)
}

///|
/// Atomic Quality Lead review of a calibration job.
/// Enforces optimistic version + status='awaiting_review' lock so concurrent reviews allow ONLY ONE winner.
pub fn Store::review_calibration_job(
  self : Store,
  job_id : String,
  decision : String,
  comment : String,
  expected_version : Int32,
  actor : AuthUser,
) -> (CalibrationJob, ImpactAssessment?) raise @plugin_kit.ApiFail {
  if !actor.can_review_quality() {
    raise @plugin_kit.Forbidden("仅质量负责人或管理员可审核校准证书与判定合格/隔离")
  }
  if decision != "approve_pass" && decision != "approve_fail" {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "审核决定必须为 approve_pass 或 approve_fail")
  }
  let job = self.get_calibration_job(job_id)
  if job.status != "awaiting_review" {
    raise @plugin_kit.Conflict("ALREADY_REVIEWED", "该校准任务已审核完成或未进入待审核状态，无法重复审核")
  }
  if expected_version > 0 && job.version != expected_version {
    raise @plugin_kit.Conflict("CONCURRENT_REVIEW_CONFLICT", "检测到并发审核冲突：任务已被其他质量负责人处理")
  }

  // Prevent approving pass if any point is out-of-tolerance
  if decision == "approve_pass" {
    for pt in job.points {
      if !pt.in_tolerance {
        raise @plugin_kit.Conflict(
          "OOT_CANNOT_PASS",
          "点位 '\{pt.label}' 误差 \{pt.error_value} 超出允差 ±\{pt.tolerance_limit}，禁止判定合格",
        )
      }
    }
  }

  let inst = self.get_instrument(job.instrument_id)
  let now = @plugin_kit.now_iso()
  let next_job_status = if decision == "approve_pass" { "approved_pass" } else { "approved_fail" }
  let next_conclusion = if decision == "approve_pass" { "pass" } else { "fail" }
  let mut ia_out : ImpactAssessment? = None

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let upj = prepare_stmt(
      self.conn,
      "UPDATE calibration_jobs SET status = ?, conclusion = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = ?, review_comment = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = 'awaiting_review' AND version = ?",
    )
    bind_str(upj, 1, next_job_status)
    bind_str(upj, 2, next_conclusion)
    bind_int(upj, 3, actor.userid)
    bind_str(upj, 4, actor.nickname)
    bind_str(upj, 5, now)
    bind_str(upj, 6, comment)
    bind_str(upj, 7, now)
    bind_str(upj, 8, job.id)
    bind_int(upj, 9, job.version)
    step_and_finalize(upj)
    if sqlite_changes(self.conn) != 1 {
      raise @plugin_kit.Conflict(
        "CONCURRENT_REVIEW_CONFLICT",
        "并发审核冲突：该任务已被其他审核人签核",
      )
    }

    // Update certificate conclusion
    let upc = prepare_stmt(
      self.conn,
      "UPDATE certificates SET conclusion = ? WHERE job_id = ?",
    )
    bind_str(upc, 1, next_conclusion)
    bind_str(upc, 2, job.id)
    step_and_finalize(upc)

    if decision == "approve_pass" {
      let upi = prepare_stmt(
        self.conn,
        "UPDATE instruments SET status = 'calibrated', status_reason = ?, last_calibrated_at = ?, last_passed_at = ?, next_due_date = ?, usage_count_since_cal = 0, temp_release_until = '', temp_release_scope = '', temp_release_approved_by = '', temp_release_reason = '', version = version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(upi, 1, "证书 \{job.certificate_no} 质量审核合格，有效至 \{job.valid_until}")
      bind_str(upi, 2, job.calibration_date)
      bind_str(upi, 3, job.calibration_date)
      bind_str(upi, 4, job.valid_until)
      bind_str(upi, 5, now)
      bind_str(upi, 6, inst.id)
      step_and_finalize(upi)

      let upp = prepare_stmt(
        self.conn,
        "UPDATE calibration_plans SET status = 'active', pause_reason = '', next_due_date = ?, last_reminded_stage = 'none', updated_at = ? WHERE instrument_id = ?",
      )
      bind_str(upp, 1, job.valid_until)
      bind_str(upp, 2, now)
      bind_str(upp, 3, inst.id)
      step_and_finalize(upp)

      self.record_status_change(
        inst.id,
        inst.status,
        "calibrated",
        "review_pass",
        if comment != "" { comment } else { "质量审核合格放行（证书 \{job.certificate_no}）" },
        actor,
        related_job_id=job.id,
      )
    } else {
      let rsn = if comment != "" { comment } else { "质量审核判定不合格/超差，强制隔离" }
      let upi = prepare_stmt(
        self.conn,
        "UPDATE instruments SET status = 'quarantined', status_reason = ?, last_calibrated_at = ?, temp_release_until = '', temp_release_scope = '', version = version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(upi, 1, rsn)
      bind_str(upi, 2, job.calibration_date)
      bind_str(upi, 3, now)
      bind_str(upi, 4, inst.id)
      step_and_finalize(upi)

      // Reuse existing impact assessment for this job if created on result submit, otherwise create one
      let chk = prepare_stmt(
        self.conn,
        "SELECT id FROM impact_assessments WHERE job_id = ? LIMIT 1",
      )
      bind_str(chk, 1, job.id)
      let mut existing_ia_id = ""
      if step_row(chk) {
        existing_ia_id = col_str(chk, 0)
      }
      chk.finalize() catch { _ => () }

      let ia = if existing_ia_id != "" {
        self.get_impact_assessment(existing_ia_id)
      } else {
        self.create_oot_impact_internal(inst, job.id, rsn, actor)
      }
      ia_out = Some(ia)
      self.record_status_change(
        inst.id,
        inst.status,
        "quarantined",
        "review_fail",
        rsn,
        actor,
        related_job_id=job.id,
        related_assessment_id=ia.id,
      )
    }

    let det : Map[String, Json] = Map([])
    det["jobNo"] = Json::string(job.job_no)
    det["decision"] = Json::string(decision)
    det["certificateNo"] = Json::string(job.certificate_no)
    self.append_audit(
      actor,
      if decision == "approve_pass" { "calibration.review_pass" } else { "calibration.review_fail" },
      "calibration_job",
      job.id,
      Json::object(det),
    )
    self.enqueue_outbox(
      if decision == "approve_pass" { "calibration.approved_pass" } else { "calibration.oot_quarantined" },
      "calibration_job",
      job.id,
      Json::object(det),
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  (self.get_calibration_job(job.id), ia_out)
}

///|
/// Attach validated PDF/image certificate file to a calibration job's certificate.
pub fn Store::attach_certificate_file(
  self : Store,
  job_id : String,
  file_name : String,
  file_path : String,
  file_mime : String,
  file_size : Int32,
  file_sha256 : String,
  actor : AuthUser,
) -> Certificate raise @plugin_kit.ApiFail {
  let job = self.get_calibration_job(job_id)
  let cert = self.get_certificate_by_id(job.id)
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE certificates SET file_name = ?, file_path = ?, file_mime = ?, file_size = ?, file_sha256 = ?, uploaded_by = ? WHERE id = ?",
  )
  bind_str(stmt, 1, file_name)
  bind_str(stmt, 2, file_path)
  bind_str(stmt, 3, file_mime)
  bind_int(stmt, 4, file_size)
  bind_str(stmt, 5, file_sha256)
  bind_str(stmt, 6, actor.nickname)
  bind_str(stmt, 7, cert.id)
  step_and_finalize(stmt)

  let det : Map[String, Json] = Map([])
  det["certNo"] = Json::string(cert.cert_no)
  det["fileName"] = Json::string(file_name)
  det["fileSize"] = Json::number(file_size.to_double())
  self.append_audit(actor, "certificate.upload_file", "certificate", cert.id, Json::object(det))
  self.get_certificate_by_id(cert.id)
}

///|
/// Pre-use status check and usage log creation.
/// Blocks failed / quarantined / sent_out / retired instruments unless a valid active temporary release exists.
pub fn Store::usage_check_and_log(
  self : Store,
  inst_id : String,
  work_order_no : String,
  product_code : String,
  lot_no : String,
  location : String,
  notes : String,
  actor : AuthUser,
  as_of_ymd~ : String = "",
) -> UsageLog raise @plugin_kit.ApiFail {
  let today = if as_of_ymd != "" { as_of_ymd } else { today_workspace_ymd() }
  let inst = self.get_instrument(inst_id, as_of_ymd=today)
  let now = @plugin_kit.now_iso()

  let has_valid_temp_release = if inst.temp_release_until != "" {
    match diff_ymd_days(today, inst.temp_release_until) {
      Some(d) => d >= 0
      None => false
    }
  } else {
    false
  }

  let mut block_reason = ""
  let mut use_temp = false
  if inst.status == "failed" || inst.status == "quarantined" {
    if has_valid_temp_release {
      use_temp = true
    } else {
      block_reason = "设备处于超差/隔离状态(\{inst.status})且无有效临时放行，禁止产生新的使用日志"
    }
  } else if inst.status == "retired" {
    block_reason = "设备已停用报废(retired)，禁止使用"
  } else if inst.status == "sent_out" {
    block_reason = "设备已送检外出(sent_out)，禁止现场使用"
  } else if inst.paused {
    block_reason = "设备已暂停计划(\{inst.pause_reason})，须恢复并复核有效期后方可使用"
  } else if inst.days_until_due < 0 {
    if has_valid_temp_release {
      use_temp = true
    } else {
      block_reason = "设备校准已逾期 \{-inst.days_until_due} 天（到期日 \{inst.next_due_date}），禁止放行使用"
    }
  }

  if block_reason != "" {
    // Record audit of blocked attempt, do NOT insert an allowed usage log, return 409 Conflict!
    let det : Map[String, Json] = Map([])
    det["instrumentCode"] = Json::string(inst.code)
    det["status"] = Json::string(inst.status)
    det["reason"] = Json::string(block_reason)
    self.append_audit(actor, "usage_check.blocked", "instrument", inst.id, Json::object(det))
    raise @plugin_kit.Conflict("INSTRUMENT_USAGE_BLOCKED", block_reason)
  }

  let uid = next_id("use")
  let check_res = if use_temp { "allowed_temp_release" } else { "allowed" }
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO usage_logs (id, scope, instrument_id, operator_userid, operator_name, work_order_no, product_code, lot_no, location, checked_at, check_result, block_reason, instrument_status_snapshot, temp_release_used, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)",
    )
    bind_str(stmt, 1, uid)
    bind_str(stmt, 2, DEFAULT_SCOPE)
    bind_str(stmt, 3, inst.id)
    bind_int(stmt, 4, actor.userid)
    bind_str(stmt, 5, actor.nickname)
    bind_str(stmt, 6, work_order_no)
    bind_str(stmt, 7, product_code)
    bind_str(stmt, 8, lot_no)
    bind_str(stmt, 9, if location == "" { inst.location } else { location })
    bind_str(stmt, 10, now)
    bind_str(stmt, 11, check_res)
    bind_str(stmt, 12, inst.status)
    bind_bool(stmt, 13, use_temp)
    bind_str(stmt, 14, notes)
    bind_str(stmt, 15, now)
    step_and_finalize(stmt)

    let up = prepare_stmt(
      self.conn,
      "UPDATE instruments SET usage_count_since_cal = usage_count_since_cal + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, now)
    bind_str(up, 2, inst.id)
    step_and_finalize(up)

    let det : Map[String, Json] = Map([])
    det["instrumentCode"] = Json::string(inst.code)
    det["workOrderNo"] = Json::string(work_order_no)
    det["tempReleaseUsed"] = Json::boolean(use_temp)
    self.append_audit(actor, "usage_check.allowed", "instrument", inst.id, Json::object(det))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  {
    id: uid,
    scope: DEFAULT_SCOPE,
    instrument_id: inst.id,
    operator_userid: actor.userid,
    operator_name: actor.nickname,
    work_order_no,
    product_code,
    lot_no,
    location: if location == "" { inst.location } else { location },
    checked_at: now,
    check_result: check_res,
    block_reason: "",
    instrument_status_snapshot: inst.status,
    temp_release_used: use_temp,
    notes,
    created_at: now,
  }
}

///|
/// Quality Lead grants time-bounded temporary release with expiry strictly earlier than regular cycle/limit.
pub fn Store::grant_temp_release(
  self : Store,
  inst_id : String,
  temp_release_until : String,
  scope_limit : String,
  reason : String,
  actor : AuthUser,
  as_of_ymd~ : String = "",
) -> Instrument raise @plugin_kit.ApiFail {
  if !actor.can_review_quality() {
    raise @plugin_kit.Forbidden("仅质量负责人或管理员可签发临时放行")
  }
  let today = if as_of_ymd != "" { as_of_ymd } else { today_workspace_ymd() }
  if parse_ymd(temp_release_until) is None {
    raise @plugin_kit.BadRequest("INVALID_DATE", "临时放行截止日必须为 YYYY-MM-DD 格式")
  }
  match diff_ymd_days(today, temp_release_until) {
    Some(d) if d >= 0 => ()
    _ => raise @plugin_kit.BadRequest("INVALID_TEMP_RELEASE", "临时放行截止日不得早于今日")
  }
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "临时放行必须填写审批理由与限定条件")
  }
  let inst = self.get_instrument(inst_id, as_of_ymd=today)
  if inst.status == "retired" {
    raise @plugin_kit.Conflict("INSTRUMENT_RETIRED", "已停用设备禁止临时放行")
  }
  // Invariant: temporary release expiry must be strictly earlier than next regular cycle due date (or <= 30 days)
  let max_allowed = add_days_ymd(today, 30).unwrap_or("2099-12-31")
  match diff_ymd_days(temp_release_until, max_allowed) {
    Some(d) if d >= 0 => ()
    _ =>
      raise @plugin_kit.BadRequest(
        "TEMP_RELEASE_TOO_LONG",
        "临时放行期限不得超过 30 天，且必须早于常规校准有效期",
      )
  }
  if inst.next_due_date != "" {
    match diff_ymd_days(today, inst.next_due_date) {
      Some(due_in) if due_in > 0 =>
        match diff_ymd_days(temp_release_until, inst.next_due_date) {
          Some(gap) if gap > 0 => ()
          _ =>
            raise @plugin_kit.BadRequest(
              "TEMP_RELEASE_EXCEEDS_DUE",
              "临时放行到期日(\{temp_release_until})必须早于常规有效期(\{inst.next_due_date})",
            )
        }
      _ => ()
    }
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE instruments SET temp_release_until = ?, temp_release_scope = ?, temp_release_approved_by = ?, temp_release_reason = ?, version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(stmt, 1, temp_release_until)
    bind_str(stmt, 2, if scope_limit == "" { "限定工位过渡使用" } else { scope_limit })
    bind_str(stmt, 3, actor.nickname)
    bind_str(stmt, 4, clean_reason)
    bind_str(stmt, 5, now)
    bind_str(stmt, 6, inst.id)
    step_and_finalize(stmt)

    self.record_status_change(
      inst.id,
      inst.status,
      inst.status,
      "temp_release",
      "批准临时放行至 \{temp_release_until}（\{scope_limit}）：\{clean_reason}",
      actor,
    )
    let det : Map[String, Json] = Map([])
    det["code"] = Json::string(inst.code)
    det["tempReleaseUntil"] = Json::string(temp_release_until)
    det["scope"] = Json::string(scope_limit)
    self.append_audit(actor, "instrument.temp_release", "instrument", inst.id, Json::object(det))
    self.enqueue_outbox("instrument.temp_released", "instrument", inst.id, Json::object(det))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_instrument(inst.id, as_of_ymd=today)
}

///|
/// Create manual impact assessment draft over full window since last passing calibration.
pub fn Store::create_impact_assessment(
  self : Store,
  instrument_id : String,
  job_id : String,
  severity : String,
  recheck_summary : String,
  initial_finding : String,
  actor : AuthUser,
) -> ImpactAssessment raise @plugin_kit.ApiFail {
  let inst = self.get_instrument(instrument_id)
  let sev = match severity {
    "high" | "medium" | "low" => severity
    _ => "high"
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  let mut created : ImpactAssessment? = None
  try {
    let ia = self.create_oot_impact_internal(
      inst,
      job_id,
      if initial_finding == "" { "手工创建超差影响评估" } else { initial_finding },
      actor,
    )
    if recheck_summary != "" || sev != "high" {
      let up = prepare_stmt(
        self.conn,
        "UPDATE impact_assessments SET severity = ?, recheck_task_summary = ? WHERE id = ?",
      )
      bind_str(up, 1, sev)
      bind_str(up, 2, if recheck_summary != "" { recheck_summary } else { ia.recheck_task_summary })
      bind_str(up, 3, ia.id)
      step_and_finalize(up)
    }
    let det : Map[String, Json] = Map([])
    det["assessmentNo"] = Json::string(ia.assessment_no)
    det["instrumentCode"] = Json::string(inst.code)
    self.append_audit(actor, "impact_assessment.create", "impact_assessment", ia.id, Json::object(det))
    created = Some(self.get_impact_assessment(ia.id))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  created.unwrap()
}

///|
/// Append an immutable conclusion entry to an existing impact assessment (never overwrites history).
pub fn Store::append_impact_conclusion(
  self : Store,
  ia_id : String,
  conclusion : String,
  recheck_result : String,
  actor : AuthUser,
) -> ImpactAssessment raise @plugin_kit.ApiFail {
  let clean = conclusion.trim().to_owned()
  if clean == "" {
    raise @plugin_kit.BadRequest("CONCLUSION_REQUIRED", "追加结论内容不能为空")
  }
  let ia = self.get_impact_assessment(ia_id)
  let parsed_conc = @json.parse(ia.conclusions_json) catch { _ => Json::array([]) }
  let arr : Array[Json] = match parsed_conc {
    Array(items) => items.copy()
    _ => []
  }
  let now = @plugin_kit.now_iso()
  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(next_id("conc"))
  entry["author"] = Json::string(actor.nickname)
  entry["authorUserid"] = Json::number(actor.userid.to_double())
  entry["conclusion"] = Json::string(clean)
  entry["recheckResult"] = Json::string(if recheck_result == "" { "已复检" } else { recheck_result })
  entry["createdAt"] = Json::string(now)
  arr.push(Json::object(entry))

  let next_status = if ia.status == "open" { "in_review" } else { ia.status }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE impact_assessments SET conclusions_json = ?, status = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, Json::array(arr).stringify())
  bind_str(stmt, 2, next_status)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, ia.id)
  step_and_finalize(stmt)

  self.append_audit(actor, "impact_assessment.append_conclusion", "impact_assessment", ia.id, Json::object(entry))
  self.get_impact_assessment(ia.id)
}

///|
/// Quality Lead approves impact assessment.
pub fn Store::approve_impact_assessment(
  self : Store,
  ia_id : String,
  comment : String,
  actor : AuthUser,
) -> ImpactAssessment raise @plugin_kit.ApiFail {
  if !actor.can_review_quality() {
    raise @plugin_kit.Forbidden("仅质量负责人或管理员可批准影响评估单")
  }
  let ia = self.get_impact_assessment(ia_id)
  if ia.status == "approved" || ia.status == "closed" {
    raise @plugin_kit.Conflict("ALREADY_APPROVED", "该影响评估单已批准关闭")
  }
  let now = @plugin_kit.now_iso()
  // Append approval remark without overwriting existing conclusions
  let parsed_conc = @json.parse(ia.conclusions_json) catch { _ => Json::array([]) }
  let arr : Array[Json] = match parsed_conc {
    Array(items) => items.copy()
    _ => []
  }
  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(next_id("conc"))
  entry["author"] = Json::string(actor.nickname)
  entry["authorUserid"] = Json::number(actor.userid.to_double())
  entry["conclusion"] = Json::string(if comment == "" { "质量负责人批准影响评估与复检处置结论" } else { comment })
  entry["recheckResult"] = Json::string("已批准关闭")
  entry["createdAt"] = Json::string(now)
  arr.push(Json::object(entry))

  let stmt = prepare_stmt(
    self.conn,
    "UPDATE impact_assessments SET status = 'approved', conclusions_json = ?, approved_by = ?, approved_by_name = ?, approved_at = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, Json::array(arr).stringify())
  bind_int(stmt, 2, actor.userid)
  bind_str(stmt, 3, actor.nickname)
  bind_str(stmt, 4, now)
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, ia.id)
  step_and_finalize(stmt)

  self.append_audit(actor, "impact_assessment.approve", "impact_assessment", ia.id, Json::object(entry))
  self.enqueue_outbox("impact_assessment.approved", "impact_assessment", ia.id, Json::object(entry))
  self.get_impact_assessment(ia.id)
}

///|
/// Preview UTF-8 BOM CSV instrument import (preserves leading zeros, checks code & source_key duplicates).
/// Returns (preview_json, error_csv_text).
pub fn Store::preview_csv_import(
  self : Store,
  csv_text : String,
) -> (Json, String) raise @plugin_kit.ApiFail {
  let rows = parse_csv_rows(csv_text)
  if rows.length() < 2 {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "CSV 至少需要包含表头与一行数据")
  }
  // Existing codes and source_keys in DB
  let existing_codes : Map[String, Bool] = Map([])
  let existing_sources : Map[String, Bool] = Map([])
  let q = prepare_stmt(self.conn, "SELECT code, source_key FROM instruments WHERE scope = ?")
  bind_str(q, 1, DEFAULT_SCOPE)
  try {
    while q.step() {
      existing_codes[col_str(q, 0)] = true
      let sk = col_str(q, 1)
      if sk != "" {
        existing_sources[sk] = true
      }
    }
  } catch {
    e => {
      q.finalize() catch { _ => () }
      raise @plugin_kit.Internal("import lookup failed: \{@debug.to_string(e)}")
    }
  }
  q.finalize() catch { _ => () }

  let seen_csv_codes : Map[String, Bool] = Map([])
  let seen_csv_sources : Map[String, Bool] = Map([])
  let valid_rows : Array[Json] = []
  let error_rows : Array[Json] = []
  let err_csv = StringBuilder()
  err_csv.write_string("\u{FEFF}row_no,code,name,source_key,error\r\n")

  // Expected columns: code,name,instrument_type,range_display,unit,resolution,accuracy_class,tolerance_plus,department,location,owner_name,cycle_days,next_due_date,source_key
  for r = 1; r < rows.length(); r = r + 1 {
    let cols = rows[r]
    let getc = fn(i : Int) -> String { if i < cols.length() { cols[i] } else { "" } }
    let code = getc(0)
    let name = getc(1)
    let itype = if getc(2) == "" { "caliper" } else { getc(2) }
    let rdisp = getc(3)
    let unit = if getc(4) == "" { "mm" } else { getc(4) }
    let res = if getc(5) == "" { "0.01" } else { getc(5) }
    let acc = if getc(6) == "" { "1级" } else { getc(6) }
    let tol = if getc(7) == "" { "0.03" } else { getc(7) }
    let dept = getc(8)
    let loc = getc(9)
    let owner = getc(10)
    let cycle_str = getc(11)
    let next_due = getc(12)
    let source_key = getc(13)

    let errs : Array[String] = []
    if code == "" {
      errs.push("设备编号不能为空")
    } else if existing_codes.contains(code) {
      errs.push("设备编号已存在: \{code}")
    } else if seen_csv_codes.contains(code) {
      errs.push("导入文件内设备编号重复: \{code}")
    }
    if name == "" {
      errs.push("设备名称不能为空")
    }
    if source_key != "" && (existing_sources.contains(source_key) || seen_csv_sources.contains(source_key)) {
      errs.push("来源键重复(已导入): \{source_key}")
    }
    if next_due != "" && parse_ymd(next_due) is None {
      errs.push("到期日期格式错误(需 YYYY-MM-DD): \{next_due}")
    }
    let cycle_days = if cycle_str == "" {
      365
    } else {
      @string.parse_int(cycle_str) catch {
        _ => {
          errs.push("周期天数必须为正整数")
          365
        }
      }
    }
    if cycle_days <= 0 {
      errs.push("周期天数必须大于 0")
    }

    if errs.length() > 0 {
      let msg = errs.join("；")
      let eobj : Map[String, Json] = Map([])
      eobj["rowNo"] = Json::number((r + 1).to_double())
      eobj["code"] = Json::string(code)
      eobj["name"] = Json::string(name)
      eobj["sourceKey"] = Json::string(source_key)
      eobj["error"] = Json::string(msg)
      error_rows.push(Json::object(eobj))
      err_csv.write_string("\{r + 1},\{csv_safe_cell(code)},\{csv_safe_cell(name)},\{csv_safe_cell(source_key)},\{csv_safe_cell(msg)}\r\n")
    } else {
      seen_csv_codes[code] = true
      if source_key != "" {
        seen_csv_sources[source_key] = true
      }
      let vobj : Map[String, Json] = Map([])
      vobj["rowNo"] = Json::number((r + 1).to_double())
      vobj["code"] = Json::string(code)
      vobj["name"] = Json::string(name)
      vobj["instrumentType"] = Json::string(itype)
      vobj["rangeDisplay"] = Json::string(rdisp)
      vobj["unit"] = Json::string(unit)
      vobj["resolution"] = Json::string(res)
      vobj["accuracyClass"] = Json::string(acc)
      vobj["tolerancePlus"] = Json::string(tol)
      vobj["department"] = Json::string(dept)
      vobj["location"] = Json::string(loc)
      vobj["ownerName"] = Json::string(owner)
      vobj["cycleDays"] = Json::number(cycle_days.to_double())
      vobj["nextDueDate"] = Json::string(next_due)
      vobj["sourceKey"] = Json::string(source_key)
      valid_rows.push(Json::object(vobj))
    }
  }

  let res : Map[String, Json] = Map([])
  res["totalRows"] = Json::number((rows.length() - 1).to_double())
  res["validCount"] = Json::number(valid_rows.length().to_double())
  res["errorCount"] = Json::number(error_rows.length().to_double())
  res["validRows"] = Json::array(valid_rows)
  res["errors"] = Json::array(error_rows)
  (Json::object(res), err_csv.to_string())
}

///|
pub fn Store::commit_csv_import(
  self : Store,
  csv_text : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let (preview, _) = self.preview_csv_import(csv_text)
  let valid_arr = match preview {
    Object(m) =>
      match m.get("validRows") {
        Some(Array(a)) => a
        _ => []
      }
    _ => []
  }
  let created_codes : Array[Json] = []
  for item in valid_arr {
    match item {
      Object(m) => {
        let inp : CreateInstrumentInput = {
          code: json_raw_str(m, "code", ""),
          name: json_str(m, "name", ""),
          instrument_type: json_str(m, "instrumentType", "caliper"),
          model: "",
          serial_no: "",
          manufacturer: "",
          department: json_str(m, "department", ""),
          location: json_str(m, "location", ""),
          owner_userid: 0,
          owner_name: json_str(m, "ownerName", actor.nickname),
          criticality: "major",
          calibration_mode: "external",
          cycle_days: json_int(m, "cycleDays", 365),
          cycle_usage_limit: 0,
          next_due_date: json_str(m, "nextDueDate", ""),
          range_display: json_str(m, "rangeDisplay", ""),
          unit: json_str(m, "unit", "mm"),
          resolution: json_str(m, "resolution", "0.01"),
          accuracy_class: json_str(m, "accuracyClass", "1级"),
          tolerance_plus: json_str(m, "tolerancePlus", "0.03"),
          tolerance_minus: "",
          rounding_mode: "half_up",
          conversion_unit: "",
          conversion_factor: "1",
          source_key: json_str(m, "sourceKey", ""),
        }
        let inst = self.create_instrument(inp, actor)
        created_codes.push(Json::string(inst.code))
      }
      _ => ()
    }
  }
  let out : Map[String, Json] = Map([])
  out["importedCount"] = Json::number(created_codes.length().to_double())
  out["importedCodes"] = Json::array(created_codes)
  out["preview"] = preview
  Json::object(out)
}

///|
/// Strictly authorized QR label scan projection — NEVER returns cost, lab contacts,
/// audit trails, internal certificates, or sensitive work-order data.
pub fn Store::get_label_scan_projection(
  self : Store,
  id_or_code : String,
  as_of_ymd~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let today = if as_of_ymd != "" { as_of_ymd } else { today_workspace_ymd() }
  let inst = self.get_instrument(id_or_code, as_of_ymd=today)
  let has_temp = if inst.temp_release_until != "" {
    match diff_ymd_days(today, inst.temp_release_until) {
      Some(d) => d >= 0
      None => false
    }
  } else {
    false
  }
  let restrictions : Array[Json] = []
  if inst.status == "quarantined" || inst.status == "failed" {
    if has_temp {
      restrictions.push(Json::string("临时放行至 \{inst.temp_release_until}：\{inst.temp_release_scope}"))
    } else {
      restrictions.push(Json::string("超差隔离禁止使用，请联系质量负责人"))
    }
  } else if inst.status == "retired" {
    restrictions.push(Json::string("设备已停用报废，严禁投入产线"))
  } else if inst.status == "sent_out" {
    restrictions.push(Json::string("已送检外出，暂不可用"))
  } else if inst.paused {
    restrictions.push(Json::string("已暂停校准计划（\{inst.pause_reason}），启用前须复核"))
  } else if inst.days_until_due < 0 {
    restrictions.push(Json::string("已逾期 \{-inst.days_until_due} 天，禁止放行"))
  } else if inst.days_until_due <= 30 {
    restrictions.push(Json::string("将于 \{inst.days_until_due} 天后到期，请提前安排送检"))
  }

  let usable = ((inst.status == "calibrated" || inst.status == "active" || inst.status == "due_soon") &&
    !inst.paused &&
    inst.days_until_due >= 0) ||
    has_temp

  let obj : Map[String, Json] = Map([])
  obj["code"] = Json::string(inst.code)
  obj["name"] = Json::string(inst.name)
  obj["instrumentType"] = Json::string(inst.instrument_type)
  obj["status"] = Json::string(inst.status)
  obj["usable"] = Json::boolean(usable)
  obj["nextDueDate"] = Json::string(inst.next_due_date)
  obj["lastCalibratedAt"] = Json::string(inst.last_calibrated_at)
  obj["location"] = Json::string(inst.location)
  obj["rangeDisplay"] = Json::string(inst.range_display)
  obj["tempReleaseUntil"] = Json::string(if has_temp { inst.temp_release_until } else { "" })
  obj["restrictions"] = Json::array(restrictions)
  obj["checkedAsOf"] = Json::string(today)
  Json::object(obj)
}

///|
/// Get QR label print payload + pagination-safe HTML.
pub fn Store::get_label_print(
  self : Store,
  id_or_code : String,
) -> (Json, String) raise @plugin_kit.ApiFail {
  let inst = self.get_instrument(id_or_code)
  let scan = self.get_label_scan_projection(inst.id)
  let qr_url = "/apps/calibrate/?scan=\{@plugin_kit.url_encode(inst.code)}"
  let tpl_stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, width_mm, height_mm, show_code, show_name, show_status, show_due_date, show_restriction, show_location, qr_base_path, is_default FROM label_templates WHERE scope = ? ORDER BY is_default DESC LIMIT 1",
  )
  bind_str(tpl_stmt, 1, DEFAULT_SCOPE)
  let mut tpl : LabelTemplate = {
    id: "tpl_std_60x40",
    name: "标准量具校准标签 (60×40mm)",
    width_mm: 60,
    height_mm: 40,
    show_code: true,
    show_name: true,
    show_status: true,
    show_due_date: true,
    show_restriction: true,
    show_location: true,
    qr_base_path: "/apps/calibrate/",
    is_default: true,
  }
  if step_row(tpl_stmt) {
    tpl = {
      id: col_str(tpl_stmt, 0),
      name: col_str(tpl_stmt, 1),
      width_mm: col_int(tpl_stmt, 2),
      height_mm: col_int(tpl_stmt, 3),
      show_code: col_bool(tpl_stmt, 4),
      show_name: col_bool(tpl_stmt, 5),
      show_status: col_bool(tpl_stmt, 6),
      show_due_date: col_bool(tpl_stmt, 7),
      show_restriction: col_bool(tpl_stmt, 8),
      show_location: col_bool(tpl_stmt, 9),
      qr_base_path: col_str(tpl_stmt, 10),
      is_default: col_bool(tpl_stmt, 11),
    }
  }
  tpl_stmt.finalize() catch { _ => () }

  let obj : Map[String, Json] = Map([])
  obj["instrumentId"] = Json::string(inst.id)
  obj["qrUrl"] = Json::string(qr_url)
  obj["template"] = tpl.to_json()
  obj["label"] = scan

  let html = "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"/><title>\{html_escape(inst.code)} 校准标签</title><style>@page{size:\{tpl.width_mm}mm \{tpl.height_mm}mm;margin:2mm}body{margin:0;font-family:'Helvetica Neue',Helvetica,'PingFang SC',sans-serif;color:#111}.label-card{width:\{tpl.width_mm}mm;min-height:\{tpl.height_mm}mm;border:1px solid #333;border-radius:4px;padding:3mm;box-sizing:border-box;page-break-inside:avoid;break-inside:avoid;display:flex;flex-direction:column;justify-content:space-between}.code{font-size:13pt;font-weight:700}.meta{font-size:8pt;line-height:1.4}.status{display:inline-block;padding:1px 5px;border-radius:3px;border:1px solid #333;font-weight:600;font-size:8pt}</style></head><body><div class=\"label-card\"><div class=\"code\">\{html_escape(inst.code)}</div><div class=\"meta\">\{html_escape(inst.name)} · \{html_escape(inst.range_display)}</div><div class=\"meta\"><span class=\"status\">\{html_escape(inst.status)}</span> 到期: \{html_escape(inst.next_due_date)}</div><div class=\"meta\">位置: \{html_escape(inst.location)}</div><div class=\"meta\">扫码核验: \{html_escape(qr_url)}</div></div></body></html>"
  (Json::object(obj), html)
}

///|
/// Overdue & annual audit report by department and instrument type, with UTF-8 BOM formula-safe CSV.
pub fn Store::get_overdue_report(
  self : Store,
  as_of_ymd~ : String = "",
  year_filter~ : String = "",
  department~ : String = "",
  instrument_type~ : String = "",
) -> (Json, String) raise @plugin_kit.ApiFail {
  let today = if as_of_ymd != "" { as_of_ymd } else { today_workspace_ymd() }
  let year = if year_filter != "" { year_filter } else { today[:4].to_owned() }
  let (all_insts, _) = self.list_instruments(
    department~,
    instrument_type~,
    page=1,
    page_size=200,
    as_of_ymd=today,
  )

  let overdue_items : Array[Json] = []
  let due_soon_items : Array[Json] = []
  let dept_total : Map[String, Int] = Map([])
  let dept_overdue : Map[String, Int] = Map([])
  let dept_quarantined : Map[String, Int] = Map([])
  let type_total : Map[String, Int] = Map([])
  let type_overdue : Map[String, Int] = Map([])
  let type_quarantined : Map[String, Int] = Map([])

  for inst in all_insts {
    if inst.status == "retired" {
      continue
    }
    let dkey = if inst.department == "" { "未分配部门" } else { inst.department }
    let tkey = inst.instrument_type
    dept_total[dkey] = dept_total.get(dkey).unwrap_or(0) + 1
    type_total[tkey] = type_total.get(tkey).unwrap_or(0) + 1
    if inst.status == "quarantined" || inst.status == "failed" {
      dept_quarantined[dkey] = dept_quarantined.get(dkey).unwrap_or(0) + 1
      type_quarantined[tkey] = type_quarantined.get(tkey).unwrap_or(0) + 1
    }
    if !inst.paused && inst.status != "sent_out" && inst.days_until_due < 0 {
      dept_overdue[dkey] = dept_overdue.get(dkey).unwrap_or(0) + 1
      type_overdue[tkey] = type_overdue.get(tkey).unwrap_or(0) + 1
      let row : Map[String, Json] = Map([])
      row["id"] = Json::string(inst.id)
      row["code"] = Json::string(inst.code)
      row["name"] = Json::string(inst.name)
      row["instrumentType"] = Json::string(inst.instrument_type)
      row["department"] = Json::string(dkey)
      row["location"] = Json::string(inst.location)
      row["ownerName"] = Json::string(inst.owner_name)
      row["status"] = Json::string(inst.status)
      row["nextDueDate"] = Json::string(inst.next_due_date)
      row["overdueDays"] = Json::number((-inst.days_until_due).to_double())
      overdue_items.push(Json::object(row))
    } else if !inst.paused && inst.days_until_due >= 0 && inst.days_until_due <= 30 {
      let row : Map[String, Json] = Map([])
      row["id"] = Json::string(inst.id)
      row["code"] = Json::string(inst.code)
      row["name"] = Json::string(inst.name)
      row["department"] = Json::string(dkey)
      row["ownerName"] = Json::string(inst.owner_name)
      row["nextDueDate"] = Json::string(inst.next_due_date)
      row["daysRemaining"] = Json::number(inst.days_until_due.to_double())
      due_soon_items.push(Json::object(row))
    }
  }

  // Annual OOT rate from reviewed calibration jobs in selected year
  let jstmt = prepare_stmt(
    self.conn,
    "SELECT j.status, i.department, i.instrument_type FROM calibration_jobs j JOIN instruments i ON i.id = j.instrument_id WHERE j.scope = ? AND j.status IN ('approved_pass', 'approved_fail') AND (j.calibration_date LIKE ? OR j.reviewed_at LIKE ?)",
  )
  bind_str(jstmt, 1, DEFAULT_SCOPE)
  bind_str(jstmt, 2, "\{year}%")
  bind_str(jstmt, 3, "\{year}%")
  let mut total_reviewed = 0
  let mut failed_reviewed = 0
  let dept_jobs : Map[String, Int] = Map([])
  let dept_fail : Map[String, Int] = Map([])
  let type_jobs : Map[String, Int] = Map([])
  let type_fail : Map[String, Int] = Map([])
  try {
    while jstmt.step() {
      let jst = col_str(jstmt, 0)
      let jd = col_str(jstmt, 1)
      let jt = col_str(jstmt, 2)
      let dkey = if jd == "" { "未分配部门" } else { jd }
      total_reviewed = total_reviewed + 1
      dept_jobs[dkey] = dept_jobs.get(dkey).unwrap_or(0) + 1
      type_jobs[jt] = type_jobs.get(jt).unwrap_or(0) + 1
      if jst == "approved_fail" {
        failed_reviewed = failed_reviewed + 1
        dept_fail[dkey] = dept_fail.get(dkey).unwrap_or(0) + 1
        type_fail[jt] = type_fail.get(jt).unwrap_or(0) + 1
      }
    }
  } catch {
    e => {
      jstmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("overdue report job query failed: \{@debug.to_string(e)}")
    }
  }
  jstmt.finalize() catch { _ => () }

  let oot_rate_pct = if total_reviewed > 0 {
    (failed_reviewed * 10000 / total_reviewed).to_double() / 100.0
  } else {
    0.0
  }

  let by_dept : Array[Json] = []
  dept_total.each(fn(k, tot) {
    let ov = dept_overdue.get(k).unwrap_or(0)
    let qr = dept_quarantined.get(k).unwrap_or(0)
    let jb = dept_jobs.get(k).unwrap_or(0)
    let fl = dept_fail.get(k).unwrap_or(0)
    let rate = if jb > 0 { (fl * 10000 / jb).to_double() / 100.0 } else { 0.0 }
    let m : Map[String, Json] = Map([])
    m["department"] = Json::string(k)
    m["activeCount"] = Json::number(tot.to_double())
    m["overdueCount"] = Json::number(ov.to_double())
    m["quarantinedCount"] = Json::number(qr.to_double())
    m["reviewedJobs"] = Json::number(jb.to_double())
    m["failedJobs"] = Json::number(fl.to_double())
    m["ootRatePercent"] = Json::number(rate)
    by_dept.push(Json::object(m))
  })

  let by_type : Array[Json] = []
  type_total.each(fn(k, tot) {
    let ov = type_overdue.get(k).unwrap_or(0)
    let qr = type_quarantined.get(k).unwrap_or(0)
    let jb = type_jobs.get(k).unwrap_or(0)
    let fl = type_fail.get(k).unwrap_or(0)
    let rate = if jb > 0 { (fl * 10000 / jb).to_double() / 100.0 } else { 0.0 }
    let m : Map[String, Json] = Map([])
    m["instrumentType"] = Json::string(k)
    m["activeCount"] = Json::number(tot.to_double())
    m["overdueCount"] = Json::number(ov.to_double())
    m["quarantinedCount"] = Json::number(qr.to_double())
    m["reviewedJobs"] = Json::number(jb.to_double())
    m["failedJobs"] = Json::number(fl.to_double())
    m["ootRatePercent"] = Json::number(rate)
    by_type.push(Json::object(m))
  })

  // Build UTF-8 BOM formula-safe CSV audit export
  let csv = StringBuilder()
  csv.write_string("\u{FEFF}# Calibration Annual Audit & Overdue Report,Year=\{year},AsOf=\{today},Timezone=Asia/Shanghai (UTC+8),OOTRate=\{oot_rate_pct}% (\{failed_reviewed}/\{total_reviewed})\r\n")
  csv.write_string("code,name,type,department,location,owner,status,last_calibrated_at,next_due_date,days_until_due,latest_cert_no,range,resolution\r\n")
  for inst in all_insts {
    csv.write_string(
      "\{csv_safe_cell(inst.code)},\{csv_safe_cell(inst.name)},\{csv_safe_cell(inst.instrument_type)},\{csv_safe_cell(inst.department)},\{csv_safe_cell(inst.location)},\{csv_safe_cell(inst.owner_name)},\{csv_safe_cell(inst.status)},\{csv_safe_cell(inst.last_calibrated_at)},\{csv_safe_cell(inst.next_due_date)},\{inst.days_until_due},\{csv_safe_cell(inst.latest_cert_no)},\{csv_safe_cell(inst.range_display)},\{csv_safe_cell(inst.resolution)}\r\n",
    )
  }

  let out : Map[String, Json] = Map([])
  out["asOfDate"] = Json::string(today)
  out["year"] = Json::string(year)
  out["timezone"] = Json::string("Asia/Shanghai (UTC+8)")
  out["scopeNote"] = Json::string("超差率分母为统计年度内已完成质量审核的校准任务总数；逾期天数按工作区时区业务日期计算（不含停用/暂停设备）")
  out["totalActiveInstruments"] = Json::number(all_insts.length().to_double())
  out["overdueCount"] = Json::number(overdue_items.length().to_double())
  out["dueSoonCount"] = Json::number(due_soon_items.length().to_double())
  out["reviewedJobsCount"] = Json::number(total_reviewed.to_double())
  out["failedJobsCount"] = Json::number(failed_reviewed.to_double())
  out["ootRatePercent"] = Json::number(oot_rate_pct)
  out["overdueItems"] = Json::array(overdue_items)
  out["dueSoonItems"] = Json::array(due_soon_items)
  out["byDepartment"] = Json::array(by_dept)
  out["byType"] = Json::array(by_type)
  (Json::object(out), csv.to_string())
}

///|
pub fn Store::get_dashboard(
  self : Store,
  as_of_ymd~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let today = if as_of_ymd != "" { as_of_ymd } else { today_workspace_ymd() }
  let reminders = self.scan_reminders(as_of_ymd=today)
  let (insts, _) = self.list_instruments(page=1, page_size=200, as_of_ymd=today)
  let jobs = self.list_calibration_jobs()
  let assessments = self.list_impact_assessments()

  let mut total = 0
  let mut valid_cnt = 0
  let mut due_soon_cnt = 0
  let mut overdue_cnt = 0
  let mut sent_out_cnt = 0
  let mut awaiting_review_cnt = 0
  let mut quarantined_cnt = 0
  let mut retired_cnt = 0
  let mut paused_cnt = 0

  for inst in insts {
    total = total + 1
    if inst.paused {
      paused_cnt = paused_cnt + 1
    }
    match inst.status {
      "calibrated" | "active" => valid_cnt = valid_cnt + 1
      "due_soon" => {
        due_soon_cnt = due_soon_cnt + 1
        if inst.days_until_due < 0 && !inst.paused {
          overdue_cnt = overdue_cnt + 1
        }
      }
      "sent_out" => sent_out_cnt = sent_out_cnt + 1
      "awaiting_review" => awaiting_review_cnt = awaiting_review_cnt + 1
      "quarantined" | "failed" => quarantined_cnt = quarantined_cnt + 1
      "retired" => retired_cnt = retired_cnt + 1
      _ => ()
    }
  }

  let mut open_assessments = 0
  for ia in assessments {
    if ia.status == "open" || ia.status == "in_review" {
      open_assessments = open_assessments + 1
    }
  }

  let kpi : Map[String, Json] = Map([])
  kpi["totalInstruments"] = Json::number(total.to_double())
  kpi["validCount"] = Json::number(valid_cnt.to_double())
  kpi["dueSoonCount"] = Json::number(due_soon_cnt.to_double())
  kpi["overdueCount"] = Json::number(overdue_cnt.to_double())
  kpi["sentOutCount"] = Json::number(sent_out_cnt.to_double())
  kpi["awaitingReviewCount"] = Json::number(awaiting_review_cnt.to_double())
  kpi["quarantinedCount"] = Json::number(quarantined_cnt.to_double())
  kpi["retiredCount"] = Json::number(retired_cnt.to_double())
  kpi["pausedCount"] = Json::number(paused_cnt.to_double())
  kpi["openImpactAssessments"] = Json::number(open_assessments.to_double())
  kpi["totalJobs"] = Json::number(jobs.length().to_double())

  let out : Map[String, Json] = Map([])
  out["asOfDate"] = Json::string(today)
  out["kpi"] = Json::object(kpi)
  out["reminders"] = Json::array(reminders.map(r => r.to_json()))
  out["openAssessments"] = Json::array(assessments.filter(a => a.status != "approved" && a.status != "closed").map(a => a.to_json()))
  Json::object(out)
}

///|
pub fn Store::list_outbox(self : Store) -> Array[OutboxEvent] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, event_type, aggregate_type, aggregate_id, payload_json, status, retry_count, last_error, created_at, updated_at FROM outbox_events WHERE scope = ? ORDER BY created_at DESC LIMIT 100",
  )
  bind_str(stmt, 1, DEFAULT_SCOPE)
  let out : Array[OutboxEvent] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        event_type: col_str(stmt, 1),
        aggregate_type: col_str(stmt, 2),
        aggregate_id: col_str(stmt, 3),
        payload_json: col_str(stmt, 4),
        status: col_str(stmt, 5),
        retry_count: col_int(stmt, 6),
        last_error: col_str(stmt, 7),
        created_at: col_str(stmt, 8),
        updated_at: col_str(stmt, 9),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_outbox failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::retry_outbox_event(
  self : Store,
  id : String,
) -> OutboxEvent raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "UPDATE outbox_events SET status = 'sent', retry_count = retry_count + 1, last_error = '', updated_at = ? WHERE id = ?",
  )
  bind_str(up, 1, now)
  bind_str(up, 2, id)
  step_and_finalize(up)
  if sqlite_changes(self.conn) != 1 {
    raise @plugin_kit.NotFound("未找到指定 Outbox 事件: \{id}")
  }
  let list = self.list_outbox()
  for ev in list {
    if ev.id == id {
      return ev
    }
  }
  raise @plugin_kit.NotFound("未找到指定 Outbox 事件")
}

///|
pub fn Store::list_audit_logs(self : Store) -> Array[AuditLog] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, actor_userid, actor_name, action, target_type, target_id, detail_json, created_at FROM audit_logs WHERE scope = ? ORDER BY created_at DESC LIMIT 100",
  )
  bind_str(stmt, 1, DEFAULT_SCOPE)
  let out : Array[AuditLog] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        actor_userid: col_int(stmt, 1),
        actor_name: col_str(stmt, 2),
        action: col_str(stmt, 3),
        target_type: col_str(stmt, 4),
        target_id: col_str(stmt, 5),
        detail_json: col_str(stmt, 6),
        created_at: col_str(stmt, 7),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_audit_logs failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn escape_like_term(raw : String) -> String {
  let sb = StringBuilder()
  for ch in raw {
    if ch == '\\' || ch == '%' || ch == '_' {
      sb.write_char('\\')
    }
    sb.write_char(ch)
  }
  sb.to_string()
}

///|
fn format_search_activity(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  let sb = StringBuilder()
  let mut count = 0
  for ch in trimmed {
    if count >= 19 {
      break
    }
    if ch == 'T' {
      sb.write_char(' ')
    } else if ch == 'Z' || ch == '.' {
      break
    } else {
      sb.write_char(ch)
    }
    count = count + 1
  }
  sb.to_string().trim().to_owned()
}

///|
fn truncate_search_desc(parts : Array[String], max_chars : Int) -> String {
  let non_empty : Array[String] = []
  for p in parts {
    let t = p.trim().to_owned()
    if t != "" {
      non_empty.push(t)
    }
  }
  let joined = non_empty.join(" · ")
  let sb = StringBuilder()
  let mut n = 0
  let mut prev_space = false
  for ch in joined {
    let c = if ch == '\n' || ch == '\r' || ch == '\t' { ' ' } else { ch }
    if c == ' ' {
      if prev_space {
        continue
      }
      prev_space = true
    } else {
      prev_space = false
    }
    if n >= max_chars {
      sb.write_char('…')
      break
    }
    sb.write_char(c)
    n = n + 1
  }
  sb.to_string().trim().to_owned()
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(name)
  obj["tone"] = Json::string(tone)
  Json::object(obj)
}

///|
fn instrument_status_tag(
  status : String,
  days_until_due : Int32,
  is_en : Bool,
) -> (String, String) {
  match status {
    "calibrated" => (if is_en { "Calibrated" } else { "合格" }, "success")
    "due_soon" =>
      if days_until_due < 0 {
        (if is_en { "Overdue" } else { "已逾期" }, "danger")
      } else {
        (if is_en { "Due Soon" } else { "即将到期" }, "warning")
      }
    "sent_out" => (if is_en { "Sent Out" } else { "送检中" }, "info")
    "awaiting_review" =>
      (if is_en { "Awaiting Review" } else { "待审核" }, "warning")
    "quarantined" => (if is_en { "Quarantined" } else { "超差隔离" }, "danger")
    "failed" => (if is_en { "Failed" } else { "不合格" }, "danger")
    "retired" => (if is_en { "Retired" } else { "已停用" }, "muted")
    "active" => (if is_en { "Active" } else { "启用中" }, "info")
    _ => (status, "muted")
  }
}

///|
fn job_status_tag(
  status : String,
  conclusion : String,
  is_en : Bool,
) -> (String, String) {
  match status {
    "approved_pass" => (if is_en { "Passed" } else { "合格" }, "success")
    "approved_fail" => (if is_en { "OOT Failed" } else { "超差不合格" }, "danger")
    "awaiting_review" =>
      if conclusion == "fail" {
        (if is_en { "OOT Review" } else { "超差待审" }, "danger")
      } else {
        (if is_en { "Awaiting Review" } else { "待审核" }, "warning")
      }
    "sent_out" => (if is_en { "Sent Out" } else { "送检中" }, "info")
    "recorded" => (if is_en { "Recorded" } else { "已录数" }, "warning")
    "planned" => (if is_en { "Planned" } else { "已计划" }, "muted")
    _ =>
      if conclusion == "pass" {
        (if is_en { "Passed" } else { "合格" }, "success")
      } else if conclusion == "fail" {
        (if is_en { "Failed" } else { "不合格" }, "danger")
      } else {
        (status, "muted")
      }
  }
}

///|
fn impact_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "approved" => (if is_en { "Approved" } else { "已闭环" }, "success")
    "in_review" => (if is_en { "In Review" } else { "评估中" }, "warning")
    "open" => (if is_en { "Open" } else { "待处置" }, "danger")
    _ => (status, "muted")
  }
}

///|
fn impact_severity_tag(severity : String, is_en : Bool) -> (String, String) {
  match severity {
    "critical" | "high" => (if is_en { "High Risk" } else { "高风险" }, "danger")
    "medium" => (if is_en { "Medium Risk" } else { "中风险" }, "warning")
    "low" => (if is_en { "Low Risk" } else { "低风险" }, "muted")
    _ => ("", "muted")
  }
}

///|
/// Federated search across instruments, calibration records/certificates, and OOT impact assessments.
/// Strictly avoids leaking internal commercial/contact fields (cost_cents, lab_contact).
pub fn Store::unified_search(
  self : Store,
  raw_term : String,
  limit : Int,
  offset : Int,
  is_en : Bool,
  as_of_ymd~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let term = raw_term.trim().to_owned()
  if term == "" {
    let empty_res : Map[String, Json] = Map([])
    empty_res["entries"] = Json::array([])
    empty_res["isPaginated"] = Json::boolean(false)
    empty_res["cursor"] = Json::null()
    return Json::object(empty_res)
  }

  let today = if as_of_ymd != "" { as_of_ymd } else { today_workspace_ymd() }
  let escaped = escape_like_term(term)
  let pat = "%\{escaped}%"
  let prefix_pat = "\{escaped}%"
  let fetch_limit = offset + limit + 1
  let all_entries : Array[Json] = []

  // 1. Instruments ledger
  let inst_sql =
    "\{INSTRUMENT_SELECT_SQL} WHERE i.scope = ? AND (" +
    "LOWER(i.code) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.name) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.model) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.serial_no) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.manufacturer) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.department) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.location) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.owner_name) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.status) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.status_reason) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.instrument_type) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.next_due_date) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.source_key) LIKE LOWER(?) ESCAPE '\\'" +
    ") ORDER BY CASE WHEN LOWER(i.code) = LOWER(?) THEN 0 WHEN LOWER(i.code) LIKE LOWER(?) ESCAPE '\\' THEN 1 ELSE 2 END, i.updated_at DESC, i.code ASC LIMIT ?"
  let inst_stmt = prepare_stmt(self.conn, inst_sql)
  bind_str(inst_stmt, 1, DEFAULT_SCOPE)
  for i = 2; i <= 14; i = i + 1 {
    bind_str(inst_stmt, i, pat)
  }
  bind_str(inst_stmt, 15, term)
  bind_str(inst_stmt, 16, prefix_pat)
  bind_int(inst_stmt, 17, fetch_limit)
  let inst_hits : Array[Instrument] = []
  try {
    while inst_stmt.step() {
      inst_hits.push(read_inst_row_exact(inst_stmt, today))
    }
  } catch {
    e => {
      inst_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("unified_search instruments failed: \{@debug.to_string(e)}")
    }
  }
  inst_stmt.finalize() catch { _ => () }

  for inst in inst_hits {
    let tags : Array[Json] = []
    tags.push(
      make_search_tag(if is_en { "Instrument" } else { "量检具" }, "info"),
    )
    let (st_label, st_tone) = instrument_status_tag(
      inst.status,
      inst.days_until_due,
      is_en,
    )
    tags.push(make_search_tag(st_label, st_tone))
    if inst.paused {
      tags.push(make_search_tag(if is_en { "Paused" } else { "已暂停" }, "muted"))
    } else if inst.department != "" {
      tags.push(make_search_tag(inst.department, "muted"))
    }

    let due_part = if inst.next_due_date != "" {
      if is_en {
        "Due \{inst.next_due_date}"
      } else {
        "到期 \{inst.next_due_date}"
      }
    } else {
      ""
    }
    let sn_part = if inst.serial_no != "" { "SN \{inst.serial_no}" } else { "" }
    let desc = truncate_search_desc(
      [
        inst.model,
        sn_part,
        inst.location,
        inst.owner_name,
        due_part,
        inst.range_display,
      ],
      160,
    )

    let open_query : Map[String, Json] = Map([])
    open_query["tab"] = Json::string("ledger")
    open_query["instrument_id"] = Json::string(inst.id)
    let open_obj : Map[String, Json] = Map([])
    open_obj["key"] = Json::string("home")
    open_obj["query"] = Json::object(open_query)

    let entry : Map[String, Json] = Map([])
    entry["id"] = Json::string("instrument:\{inst.id}")
    entry["title"] = Json::string("\{inst.code} · \{inst.name}")
    entry["desc"] = Json::string(desc)
    entry["activity"] = Json::string(format_search_activity(inst.updated_at))
    entry["icon"] = Json::string("")
    entry["tags"] = Json::array(tags)
    entry["open"] = Json::object(open_obj)
    all_entries.push(Json::object(entry))
  }

  // 2. Calibration records & certificates
  let job_sql =
    "SELECT j.id, j.job_no, j.instrument_id, i.code, i.name, j.mode, j.status, " +
    "j.lab_name, j.conclusion, j.uncertainty_display, j.calibration_date, j.valid_until, " +
    "j.certificate_no, COALESCE((SELECT c.cert_no FROM certificates c WHERE c.job_id = j.id LIMIT 1), '') AS cert_no, " +
    "j.review_comment, j.updated_at " +
    "FROM calibration_jobs j JOIN instruments i ON i.id = j.instrument_id " +
    "WHERE j.scope = ? AND (" +
    "LOWER(j.job_no) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(j.certificate_no) LIKE LOWER(?) ESCAPE '\\' " +
    "OR EXISTS (SELECT 1 FROM certificates c2 WHERE c2.job_id = j.id AND LOWER(c2.cert_no) LIKE LOWER(?) ESCAPE '\\') " +
    "OR LOWER(j.lab_name) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(j.conclusion) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(j.status) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(j.calibration_date) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(j.valid_until) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(j.review_comment) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.code) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.name) LIKE LOWER(?) ESCAPE '\\'" +
    ") ORDER BY CASE WHEN LOWER(j.certificate_no) = LOWER(?) OR LOWER(j.job_no) = LOWER(?) THEN 0 ELSE 1 END, j.updated_at DESC, j.job_no DESC LIMIT ?"
  let job_stmt = prepare_stmt(self.conn, job_sql)
  bind_str(job_stmt, 1, DEFAULT_SCOPE)
  for i = 2; i <= 12; i = i + 1 {
    bind_str(job_stmt, i, pat)
  }
  bind_str(job_stmt, 13, term)
  bind_str(job_stmt, 14, term)
  bind_int(job_stmt, 15, fetch_limit)
  try {
    while job_stmt.step() {
      let job_id = col_str(job_stmt, 0)
      let job_no = col_str(job_stmt, 1)
      let inst_id = col_str(job_stmt, 2)
      let inst_code = col_str(job_stmt, 3)
      let inst_name = col_str(job_stmt, 4)
      let mode = col_str(job_stmt, 5)
      let status = col_str(job_stmt, 6)
      let lab_name = col_str(job_stmt, 7)
      let conclusion = col_str(job_stmt, 8)
      let uncertainty = col_str(job_stmt, 9)
      let cal_date = col_str(job_stmt, 10)
      let valid_until = col_str(job_stmt, 11)
      let j_cert = col_str(job_stmt, 12)
      let c_cert = col_str(job_stmt, 13)
      let review_comment = col_str(job_stmt, 14)
      let updated_at = col_str(job_stmt, 15)

      let cert_no = if j_cert != "" { j_cert } else { c_cert }
      let title = if cert_no != "" {
        "\{cert_no} · \{inst_code} \{inst_name}"
      } else {
        "\{job_no} · \{inst_code} \{inst_name}"
      }
      let period = if cal_date != "" && valid_until != "" {
        "\{cal_date} ~ \{valid_until}"
      } else if valid_until != "" {
        if is_en { "Valid until \{valid_until}" } else { "有效期至 \{valid_until}" }
      } else {
        cal_date
      }
      let desc = truncate_search_desc(
        [
          if cert_no != "" { job_no } else { "" },
          lab_name,
          period,
          uncertainty,
          review_comment,
        ],
        160,
      )

      let tags : Array[Json] = []
      tags.push(
        make_search_tag(
          if cert_no != "" {
            if is_en { "Certificate" } else { "校准证书" }
          } else if is_en {
            "Calibration"
          } else {
            "校准记录"
          },
          "info",
        ),
      )
      let (st_label, st_tone) = job_status_tag(status, conclusion, is_en)
      tags.push(make_search_tag(st_label, st_tone))
      let mode_label = if mode == "internal" {
        if is_en { "Internal" } else { "内校" }
      } else if is_en {
        "External"
      } else {
        "外校"
      }
      tags.push(make_search_tag(mode_label, "muted"))

      let open_query : Map[String, Json] = Map([])
      open_query["tab"] = Json::string("jobs")
      open_query["job_id"] = Json::string(job_id)
      open_query["instrument_id"] = Json::string(inst_id)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_query)

      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string("job:\{job_id}")
      entry["title"] = Json::string(title)
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(format_search_activity(updated_at))
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)
      all_entries.push(Json::object(entry))
    }
  } catch {
    e => {
      job_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("unified_search jobs failed: \{@debug.to_string(e)}")
    }
  }
  job_stmt.finalize() catch { _ => () }

  // 3. OOT Impact Assessments
  let ia_sql =
    "SELECT a.id, a.assessment_no, a.instrument_id, i.code, i.name, " +
    "a.affected_usage_count, a.severity, a.status, a.initial_finding, " +
    "a.recheck_task_summary, a.updated_at " +
    "FROM impact_assessments a JOIN instruments i ON i.id = a.instrument_id " +
    "WHERE a.scope = ? AND (" +
    "LOWER(a.assessment_no) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(a.initial_finding) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(a.recheck_task_summary) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(a.affected_work_orders_json) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(a.severity) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(a.status) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.code) LIKE LOWER(?) ESCAPE '\\' " +
    "OR LOWER(i.name) LIKE LOWER(?) ESCAPE '\\'" +
    ") ORDER BY a.updated_at DESC, a.assessment_no DESC LIMIT ?"
  let ia_stmt = prepare_stmt(self.conn, ia_sql)
  bind_str(ia_stmt, 1, DEFAULT_SCOPE)
  for i = 2; i <= 9; i = i + 1 {
    bind_str(ia_stmt, i, pat)
  }
  bind_int(ia_stmt, 10, fetch_limit)
  try {
    while ia_stmt.step() {
      let ia_id = col_str(ia_stmt, 0)
      let ia_no = col_str(ia_stmt, 1)
      let inst_id = col_str(ia_stmt, 2)
      let inst_code = col_str(ia_stmt, 3)
      let inst_name = col_str(ia_stmt, 4)
      let usage_cnt = col_int(ia_stmt, 5)
      let severity = col_str(ia_stmt, 6)
      let status = col_str(ia_stmt, 7)
      let finding = col_str(ia_stmt, 8)
      let recheck = col_str(ia_stmt, 9)
      let updated_at = col_str(ia_stmt, 10)

      let usage_part = if usage_cnt > 0 {
        if is_en {
          "\{usage_cnt} affected usages"
        } else {
          "受影响使用 \{usage_cnt} 次"
        }
      } else {
        ""
      }
      let desc = truncate_search_desc([finding, recheck, usage_part], 160)

      let tags : Array[Json] = []
      tags.push(
        make_search_tag(if is_en { "OOT Impact" } else { "超差评估" }, "danger"),
      )
      let (st_label, st_tone) = impact_status_tag(status, is_en)
      tags.push(make_search_tag(st_label, st_tone))
      let (sev_label, sev_tone) = impact_severity_tag(severity, is_en)
      if sev_label != "" {
        tags.push(make_search_tag(sev_label, sev_tone))
      }

      let open_query : Map[String, Json] = Map([])
      open_query["tab"] = Json::string("oot")
      open_query["assessment_id"] = Json::string(ia_id)
      open_query["instrument_id"] = Json::string(inst_id)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_query)

      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string("impact:\{ia_id}")
      entry["title"] = Json::string("\{ia_no} · \{inst_code} \{inst_name}")
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(format_search_activity(updated_at))
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)
      all_entries.push(Json::object(entry))
    }
  } catch {
    e => {
      ia_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("unified_search impacts failed: \{@debug.to_string(e)}")
    }
  }
  ia_stmt.finalize() catch { _ => () }

  let total = all_entries.length()
  let page_entries : Array[Json] = []
  let end_idx = if offset + limit < total { offset + limit } else { total }
  if offset < total {
    for i = offset; i < end_idx; i = i + 1 {
      page_entries.push(all_entries[i])
    }
  }
  let has_more = page_entries.length() > 0 && total > offset + limit
  let res : Map[String, Json] = Map([])
  res["entries"] = Json::array(page_entries)
  res["isPaginated"] = Json::boolean(has_more)
  res["cursor"] = if has_more {
    Json::string((offset + limit).to_string())
  } else {
    Json::null()
  }
  Json::object(res)
}
