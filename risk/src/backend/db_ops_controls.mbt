///|
/// Risk Control operations for:
/// - Controls, Shared Single-Denominator Control Runs & Independent Tests (RI-02)
/// - KRI Indicators, Source-Key Idempotent Observations, Missing-Data Isolation & Hysteresis Alerts (RI-03)
/// - Responses & Verification
/// - Time-Boxed Risk Acceptances & Idempotent Expiry Sweep (RI-04)
/// - Inherent/Residual Dual Heatmaps with Methodology Shift Detection & Domain Isolation (RI-05, RI-06)
/// - Dashboard, Imports, Exports, Files, Templates, Audit Events, Draft Deletion

///|
fn Store::linked_risks_for_control(
  self : Store,
  control_id : String,
) -> (Array[String], Array[String]) {
  let ids : Array[String] = []
  let codes : Array[String] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.code FROM risk_controls rc INNER JOIN risks r ON r.id = rc.risk_id WHERE rc.control_id = ?1 ORDER BY r.code",
  ) catch {
    _ => return (ids, codes)
  }
  bind_str(stmt, 1, control_id)
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
      codes.push(col_str(stmt, 1))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  (ids, codes)
}

///|
pub fn Store::get_control_by_id(self : Store, id : String) -> ControlRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, code, title, control_type, frequency, owner_id, owner_name, description, effectiveness, status, row_version, created_at, updated_at FROM controls WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut rec : ControlRecord? = None
  try {
    if stmt.step() {
      let (rids, rcodes) = self.linked_risks_for_control(id)
      rec = Some({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        code: col_str(stmt, 3),
        title: col_str(stmt, 4),
        control_type: col_str(stmt, 5),
        frequency: col_str(stmt, 6),
        owner_id: col_int(stmt, 7),
        owner_name: col_str(stmt, 8),
        description: col_str(stmt, 9),
        effectiveness: col_str(stmt, 10),
        status: col_str(stmt, 11),
        row_version: col_int(stmt, 12),
        created_at: col_str(stmt, 13),
        updated_at: col_str(stmt, 14),
        linked_risk_ids: rids,
        linked_risk_codes: rcodes,
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::list_controls(
  self : Store,
  user : AuthUser,
) -> Array[ControlRecord] {
  let out : Array[ControlRecord] = []
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT id FROM controls WHERE workspace_id = ?1 ORDER BY code",
    ) catch {
      _ => return out
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id FROM controls WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY code",
    ) catch {
      _ => return out
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id != "*" {
    bind_str(stmt, 2, user.domain_id)
  }
  let ids : Array[String] = []
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  for cid in ids {
    if self.get_control_by_id(cid) is Some(c) {
      out.push(c)
    }
  }
  out
}

///|
/// Create a control linked to one or more risks and ensure exactly ONE periodic
/// control_run is generated per (control_id, period) (RI-02).
pub fn Store::create_control(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> (ControlRecord, ControlRunRecord?) raise @plugin_kit.ApiFail {
  if !user.can_manage_risks() && !user.can_review() {
    raise @plugin_kit.Forbidden("无权创建控制项")
  }
  let code = json_str(body, "code", "").trim().to_owned()
  let title = json_str(body, "title", "").trim().to_owned()
  let control_type = json_str(body, "controlType", "preventive").trim().to_owned()
  let frequency = json_str(body, "frequency", "quarterly").trim().to_owned()
  let owner_id = json_int(body, "ownerId", 0)
  let owner_name = json_str(body, "ownerName", "").trim().to_owned()
  let description = json_str(body, "description", "").trim().to_owned()
  let period = json_str(body, "period", "2027-Q1").trim().to_owned()
  let due_date = json_str(body, "dueDate", "2027-03-31").trim().to_owned()
  let risk_ids = json_str_array(body, "riskIds")

  if code == "" || title == "" || owner_id <= 0 {
    raise @plugin_kit.BadRequest(
      "CONTROL_FIELDS_REQUIRED",
      "控制编码、名称与控制执行人为必填项",
    )
  }
  let req_domain = json_str(body, "domainId", "").trim().to_owned()
  let domain_id = if user.domain_id == "*" {
    if req_domain == "" { DEFAULT_DOMAIN_ID } else { req_domain }
  } else {
    if req_domain != "" && req_domain != user.domain_id {
      raise @plugin_kit.Forbidden("无权跨业务域创建控制")
    }
    user.domain_id
  }

  for rid in risk_ids {
    match self.get_risk_by_id(rid) {
      Some(r) if r.domain_id == domain_id => ()
      _ =>
        raise @plugin_kit.BadRequest(
          "INVALID_LINKED_RISK",
          "关联风险不存在或不属于同一业务域: \{rid}",
        )
    }
  }

  let cid = self.next_id("ctl")
  let run_id = self.next_id("run")
  let now = now_iso_utc()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let s1 = prepare_stmt(
      self.conn,
      "INSERT INTO controls(id, workspace_id, domain_id, code, title, control_type, frequency, owner_id, owner_name, description, effectiveness, status, row_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'untested','active',1,?11,?12)",
    )
    bind_str(s1, 1, cid)
    bind_str(s1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(s1, 3, domain_id)
    bind_str(s1, 4, code)
    bind_str(s1, 5, title)
    bind_str(s1, 6, control_type)
    bind_str(s1, 7, frequency)
    bind_int(s1, 8, owner_id)
    bind_str(s1, 9, owner_name)
    bind_str(s1, 10, description)
    bind_str(s1, 11, now)
    bind_str(s1, 12, now)
    step_and_finalize(s1)

    for rid in risk_ids {
      let s2 = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO risk_controls(risk_id, control_id, coverage_note, created_at) VALUES (?1,?2,'',?3)",
      )
      bind_str(s2, 1, rid)
      bind_str(s2, 2, cid)
      bind_str(s2, 3, now)
      step_and_finalize(s2)
    }

    // RI-02: Single control run per (control_id, period) regardless of how many risks are linked!
    if period != "" {
      let s3 = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO control_runs(id, workspace_id, domain_id, control_id, period, due_date, evidence_manifest, notes, submitted_by, submitted_by_name, submitted_at, result, status, row_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,'[]','',0,'','','pending','pending',1,?7,?8)",
      )
      bind_str(s3, 1, run_id)
      bind_str(s3, 2, DEFAULT_WORKSPACE_ID)
      bind_str(s3, 3, domain_id)
      bind_str(s3, 4, cid)
      bind_str(s3, 5, period)
      bind_str(s3, 6, due_date)
      bind_str(s3, 7, now)
      bind_str(s3, 8, now)
      step_and_finalize(s3)
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let ctrl = match self.get_control_by_id(cid) {
    Some(c) => c
    None => raise @plugin_kit.Internal("Failed to reload control")
  }
  let run = self.get_control_run_by_id(run_id)
  self.append_audit(
    domain_id,
    "control",
    cid,
    user.userid,
    user.nickname,
    "create",
    "{}",
    ctrl.to_json().stringify(),
    "新建控制项并生成单周期执行单",
    "api",
    req_id,
  )
  (ctrl, run)
}

///|
pub fn Store::get_control_run_by_id(
  self : Store,
  id : String,
) -> ControlRunRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT cr.id, cr.workspace_id, cr.domain_id, cr.control_id, c.code, c.title, c.control_type, c.owner_id, c.owner_name, cr.period, cr.due_date, cr.evidence_manifest, cr.notes, cr.submitted_by, cr.submitted_by_name, cr.submitted_at, cr.result, cr.status, cr.row_version FROM control_runs cr INNER JOIN controls c ON c.id = cr.control_id WHERE cr.id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut rec : ControlRunRecord? = None
  try {
    if stmt.step() {
      let cid = col_str(stmt, 3)
      let (_, rcodes) = self.linked_risks_for_control(cid)
      let due = col_str(stmt, 10)
      let st = col_str(stmt, 17)
      let overdue = (st == "pending" || st == "failed") &&
        due != "" &&
        due < today_ymd_utc()

      // Load latest test if any
      let mut tester_id : Int32 = 0
      let mut tester_name = ""
      let mut test_reason = ""
      let mut tested_at = ""
      let ts = prepare_stmt(
        self.conn,
        "SELECT tester_id, tester_name, reason, created_at FROM control_tests WHERE run_id = ?1 ORDER BY created_at DESC LIMIT 1",
      ) catch {
        _ => {
          finish_stmt(stmt)
          return None
        }
      }
      bind_str(ts, 1, id)
      try {
        if ts.step() {
          tester_id = col_int(ts, 0)
          tester_name = col_str(ts, 1)
          test_reason = col_str(ts, 2)
          tested_at = col_str(ts, 3)
        }
      } catch {
        _ => ()
      }
      finish_stmt(ts)

      rec = Some({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        control_id: cid,
        control_code: col_str(stmt, 4),
        control_title: col_str(stmt, 5),
        control_type: col_str(stmt, 6),
        owner_id: col_int(stmt, 7),
        owner_name: col_str(stmt, 8),
        period: col_str(stmt, 9),
        due_date: due,
        evidence_manifest: col_str(stmt, 11),
        notes: col_str(stmt, 12),
        submitted_by: col_int(stmt, 13),
        submitted_by_name: col_str(stmt, 14),
        submitted_at: col_str(stmt, 15),
        result: col_str(stmt, 16),
        status: st,
        overdue,
        tester_id,
        tester_name,
        test_reason,
        tested_at,
        row_version: col_int(stmt, 18),
        linked_risk_codes: rcodes,
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  rec
}

///|
/// List periodic control runs and compute single-denominator completion metrics (RI-02).
pub fn Store::list_control_runs(
  self : Store,
  user : AuthUser,
  period~ : String = "",
  status~ : String = "",
) -> (Array[ControlRunRecord], Json) {
  let out : Array[ControlRunRecord] = []
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT id FROM control_runs WHERE workspace_id = ?1 ORDER BY period DESC, due_date ASC",
    ) catch {
      _ => return (out, Json::object(Map([])))
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id FROM control_runs WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY period DESC, due_date ASC",
    ) catch {
      _ => return (out, Json::object(Map([])))
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id != "*" {
    bind_str(stmt, 2, user.domain_id)
  }
  let ids : Array[String] = []
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)

  let mut total_runs : Int32 = 0
  let mut passed_runs : Int32 = 0
  let mut submitted_runs : Int32 = 0
  let mut missing_evidence : Int32 = 0
  let mut failed_tests : Int32 = 0

  for rid in ids {
    if self.get_control_run_by_id(rid) is Some(run) {
      if period != "" && period != "all" && run.period != period {
        continue
      }
      total_runs = total_runs + 1
      match run.status {
        "passed" => passed_runs = passed_runs + 1
        "submitted" => submitted_runs = submitted_runs + 1
        "failed" => failed_tests = failed_tests + 1
        _ => missing_evidence = missing_evidence + 1
      }
      if status != "" && status != "all" && run.status != status {
        continue
      }
      out.push(run)
    }
  }

  let rate_bp = if total_runs > 0 {
    passed_runs * 10000 / total_runs
  } else {
    0
  }
  let missing_bp = if total_runs > 0 {
    missing_evidence * 10000 / total_runs
  } else {
    0
  }
  let metrics : Map[String, Json] = Map([])
  metrics["denominatorRule"] = Json::string("unique_control_runs_per_period")
  metrics["totalRuns"] = Json::number(total_runs.to_double())
  metrics["passedRuns"] = Json::number(passed_runs.to_double())
  metrics["submittedRuns"] = Json::number(submitted_runs.to_double())
  metrics["missingEvidenceCount"] = Json::number(missing_evidence.to_double())
  metrics["failedTestCount"] = Json::number(failed_tests.to_double())
  metrics["completionRateBp"] = Json::number(rate_bp.to_double())
  metrics["missingRateBp"] = Json::number(missing_bp.to_double())
  (out, Json::object(metrics))
}

///|
/// Submit execution evidence for a control run (never auto-marks control effective).
pub fn Store::submit_control_evidence(
  self : Store,
  user : AuthUser,
  run_id : String,
  evidence_ids : Array[String],
  notes : String,
  expected_version : Int32,
  req_id : String,
) -> ControlRunRecord raise @plugin_kit.ApiFail {
  if !user.can_execute_controls() {
    raise @plugin_kit.Forbidden("无权提交控制执行证据")
  }
  let cur = match self.get_control_run_by_id(run_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("控制执行单不存在")
  }
  if cur.status != "pending" && cur.status != "failed" {
    raise @plugin_kit.Conflict("RUN_NOT_SUBMITTABLE", "当前控制执行状态不可提交证据")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "控制执行版本冲突")
  }
  if evidence_ids.length() == 0 && notes.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest(
      "EVIDENCE_REQUIRED",
      "提交控制执行必须附带证据文件或执行说明",
    )
  }
  let now = now_iso_utc()
  let ev_json = Json::array(evidence_ids.map(fn(s) { Json::string(s) })).stringify()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE control_runs SET evidence_manifest=?1, notes=?2, submitted_by=?3, submitted_by_name=?4, submitted_at=?5, status='submitted', result='pending', row_version=row_version+1, updated_at=?6 WHERE id=?7 AND row_version=?8",
  )
  bind_str(stmt, 1, ev_json)
  bind_str(stmt, 2, notes.trim().to_owned())
  bind_int(stmt, 3, user.userid)
  bind_str(stmt, 4, user.nickname)
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, now)
  bind_str(stmt, 7, cur.id)
  bind_int(stmt, 8, cur.row_version)
  step_and_finalize(stmt)

  let updated = match self.get_control_run_by_id(run_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload control run")
  }
  self.append_audit(
    cur.domain_id,
    "control_run",
    run_id,
    user.userid,
    user.nickname,
    "submit_evidence",
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    "提交控制执行证据等待独立测试",
    "api",
    req_id,
  )
  updated
}

///|
/// Independent test of a submitted control run (forbids executor self-test).
pub fn Store::test_control_run(
  self : Store,
  user : AuthUser,
  run_id : String,
  result : String,
  reason : String,
  expected_version : Int32,
  req_id : String,
) -> ControlRunRecord raise @plugin_kit.ApiFail {
  if !user.can_review() {
    raise @plugin_kit.Forbidden("仅独立测试/复核人可出具控制测试结论")
  }
  let cur = match self.get_control_run_by_id(run_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("控制执行单不存在")
  }
  if cur.status != "submitted" {
    raise @plugin_kit.Conflict("RUN_NOT_SUBMITTED", "仅已提交证据的控制执行可测试")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "控制执行版本冲突")
  }
  if cur.submitted_by > 0 && cur.submitted_by == user.userid {
    raise @plugin_kit.Forbidden("控制执行提交人不可自测本人证据")
  }
  let clean_res = result.trim().to_owned()
  if clean_res != "passed" && clean_res != "failed" {
    raise @plugin_kit.BadRequest("INVALID_TEST_RESULT", "测试结果必须为 passed 或 failed")
  }
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("TEST_REASON_REQUIRED", "控制测试必须填写测试结论依据")
  }

  let now = now_iso_utc()
  let tid = self.next_id("tst")
  let eff = if clean_res == "passed" { "effective" } else { "ineffective" }
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let s1 = prepare_stmt(
      self.conn,
      "INSERT INTO control_tests(id, run_id, tester_id, tester_name, result, reason, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
    )
    bind_str(s1, 1, tid)
    bind_str(s1, 2, cur.id)
    bind_int(s1, 3, user.userid)
    bind_str(s1, 4, user.nickname)
    bind_str(s1, 5, clean_res)
    bind_str(s1, 6, clean_reason)
    bind_str(s1, 7, now)
    step_and_finalize(s1)

    let s2 = prepare_stmt(
      self.conn,
      "UPDATE control_runs SET result=?1, status=?2, row_version=row_version+1, updated_at=?3 WHERE id=?4 AND row_version=?5",
    )
    bind_str(s2, 1, clean_res)
    bind_str(s2, 2, clean_res)
    bind_str(s2, 3, now)
    bind_str(s2, 4, cur.id)
    bind_int(s2, 5, cur.row_version)
    step_and_finalize(s2)

    let s3 = prepare_stmt(
      self.conn,
      "UPDATE controls SET effectiveness=?1, row_version=row_version+1, updated_at=?2 WHERE id=?3",
    )
    bind_str(s3, 1, eff)
    bind_str(s3, 2, now)
    bind_str(s3, 3, cur.control_id)
    step_and_finalize(s3)

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let updated = match self.get_control_run_by_id(run_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload control run")
  }
  self.append_audit(
    cur.domain_id,
    "control_run",
    run_id,
    user.userid,
    user.nickname,
    "test_" + clean_res,
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    clean_reason,
    "api",
    req_id,
  )
  updated
}

///|
fn Store::linked_risks_for_indicator(
  self : Store,
  indicator_id : String,
) -> (Array[String], Array[String]) {
  let ids : Array[String] = []
  let codes : Array[String] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.code FROM risk_indicators ri INNER JOIN risks r ON r.id = ri.risk_id WHERE ri.indicator_id = ?1 ORDER BY r.code",
  ) catch {
    _ => return (ids, codes)
  }
  bind_str(stmt, 1, indicator_id)
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
      codes.push(col_str(stmt, 1))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  (ids, codes)
}

///|
pub fn Store::list_observations_for_indicator(
  self : Store,
  indicator_id : String,
) -> Array[ObservationRecord] {
  let out : Array[ObservationRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, indicator_id, period, revision_no, has_value, value_scaled, quality, source_key, observed_at, note, recorded_by, recorded_by_name, created_at FROM observations WHERE indicator_id = ?1 ORDER BY period ASC, revision_no ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, indicator_id)
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        indicator_id: col_str(stmt, 1),
        period: col_str(stmt, 2),
        revision_no: col_int(stmt, 3),
        has_value: col_bool(stmt, 4),
        value_scaled: col_i64(stmt, 5),
        quality: col_str(stmt, 6),
        source_key: col_str(stmt, 7),
        observed_at: col_str(stmt, 8),
        note: col_str(stmt, 9),
        recorded_by: col_int(stmt, 10),
        recorded_by_name: col_str(stmt, 11),
        created_at: col_str(stmt, 12),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
fn Store::latest_observation_for_indicator(
  self : Store,
  indicator_id : String,
) -> ObservationRecord? {
  let all = self.list_observations_for_indicator(indicator_id)
  if all.length() == 0 {
    None
  } else {
    Some(all[all.length() - 1])
  }
}

///|
pub fn Store::get_alert_by_id(self : Store, id : String) -> AlertRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.workspace_id, a.domain_id, a.indicator_id, i.code, i.name, i.unit, a.episode_no, a.threshold_version, a.opened_period, a.opened_at, a.closed_period, a.closed_at, a.acknowledged_by, a.acknowledged_by_name, a.acknowledged_at, a.ack_note, a.state, a.row_version FROM alerts a INNER JOIN indicators i ON i.id = a.indicator_id WHERE a.id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut rec : AlertRecord? = None
  try {
    if stmt.step() {
      let ind_id = col_str(stmt, 3)
      let latest = self.latest_observation_for_indicator(ind_id)
      let (lq, lh, lv) = match latest {
        Some(o) => (o.quality, o.has_value, o.value_scaled)
        None => ("unknown", false, 0L)
      }
      rec = Some({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        indicator_id: ind_id,
        indicator_code: col_str(stmt, 4),
        indicator_name: col_str(stmt, 5),
        unit: col_str(stmt, 6),
        episode_no: col_int(stmt, 7),
        threshold_version: col_int(stmt, 8),
        opened_period: col_str(stmt, 9),
        opened_at: col_str(stmt, 10),
        closed_period: col_str(stmt, 11),
        closed_at: col_str(stmt, 12),
        acknowledged_by: col_int(stmt, 13),
        acknowledged_by_name: col_str(stmt, 14),
        acknowledged_at: col_str(stmt, 15),
        ack_note: col_str(stmt, 16),
        state: col_str(stmt, 17),
        latest_quality: lq,
        latest_has_value: lh,
        latest_value_scaled: lv,
        row_version: col_int(stmt, 18),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  rec
}

///|
fn Store::active_alert_for_indicator(
  self : Store,
  indicator_id : String,
) -> AlertRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM alerts WHERE indicator_id = ?1 AND state IN ('open','acknowledged') ORDER BY episode_no DESC LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, indicator_id)
  let mut aid = ""
  try {
    if stmt.step() {
      aid = col_str(stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  if aid == "" {
    None
  } else {
    self.get_alert_by_id(aid)
  }
}

///|
pub fn Store::get_indicator_by_id(
  self : Store,
  id : String,
) -> IndicatorRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, code, name, unit, direction, upper_limit_scaled, lower_limit_scaled, recovery_limit_scaled, consecutive_periods, threshold_version, freshness_days, missing_policy, status, row_version, created_at FROM indicators WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut rec : IndicatorRecord? = None
  try {
    if stmt.step() {
      let (rids, rcodes) = self.linked_risks_for_indicator(id)
      rec = Some({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        code: col_str(stmt, 3),
        name: col_str(stmt, 4),
        unit: col_str(stmt, 5),
        direction: col_str(stmt, 6),
        upper_limit_scaled: col_i64(stmt, 7),
        lower_limit_scaled: col_i64(stmt, 8),
        recovery_limit_scaled: col_i64(stmt, 9),
        consecutive_periods: col_int(stmt, 10),
        threshold_version: col_int(stmt, 11),
        freshness_days: col_int(stmt, 12),
        missing_policy: col_str(stmt, 13),
        status: col_str(stmt, 14),
        row_version: col_int(stmt, 15),
        created_at: col_str(stmt, 16),
        linked_risk_ids: rids,
        linked_risk_codes: rcodes,
        latest_observation: self.latest_observation_for_indicator(id),
        active_alert: self.active_alert_for_indicator(id),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::list_indicators(
  self : Store,
  user : AuthUser,
) -> Array[IndicatorRecord] {
  let out : Array[IndicatorRecord] = []
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT id FROM indicators WHERE workspace_id = ?1 ORDER BY code",
    ) catch {
      _ => return out
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id FROM indicators WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY code",
    ) catch {
      _ => return out
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id != "*" {
    bind_str(stmt, 2, user.domain_id)
  }
  let ids : Array[String] = []
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  for id in ids {
    if self.get_indicator_by_id(id) is Some(ind) {
      out.push(ind)
    }
  }
  out
}

///|
pub fn Store::configure_indicator(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> IndicatorRecord raise @plugin_kit.ApiFail {
  if !user.can_manage_risks() && !user.can_review() {
    raise @plugin_kit.Forbidden("无权配置 KRI 指标")
  }
  let code = json_str(body, "code", "").trim().to_owned()
  let name = json_str(body, "name", "").trim().to_owned()
  let unit = json_str(body, "unit", "%").trim().to_owned()
  let direction = json_str(body, "direction", "above").trim().to_owned()
  let upper = json_i64(body, "upperLimitScaled", 6000L)
  let lower = json_i64(body, "lowerLimitScaled", 0L)
  let recovery = json_i64(body, "recoveryLimitScaled", 5500L)
  let consec = json_int(body, "consecutivePeriods", 2)
  let freshness = json_int(body, "freshnessDays", 35)
  let missing_policy = json_str(body, "missingPolicy", "hold_state")
    .trim()
    .to_owned()
  let risk_ids = json_str_array(body, "riskIds")

  if code == "" || name == "" || consec < 1 {
    raise @plugin_kit.BadRequest(
      "INDICATOR_FIELDS_REQUIRED",
      "指标编码、名称必填且连续超限期数至少为 1",
    )
  }
  let req_domain = json_str(body, "domainId", "").trim().to_owned()
  let domain_id = if user.domain_id == "*" {
    if req_domain == "" { DEFAULT_DOMAIN_ID } else { req_domain }
  } else {
    if req_domain != "" && req_domain != user.domain_id {
      raise @plugin_kit.Forbidden("无权跨业务域配置 KRI")
    }
    user.domain_id
  }

  let id = self.next_id("kri")
  let now = now_iso_utc()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let s1 = prepare_stmt(
      self.conn,
      "INSERT INTO indicators(id, workspace_id, domain_id, code, name, unit, direction, upper_limit_scaled, lower_limit_scaled, recovery_limit_scaled, consecutive_periods, threshold_version, freshness_days, missing_policy, status, row_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,1,?12,?13,'active',1,?14,?15)",
    )
    bind_str(s1, 1, id)
    bind_str(s1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(s1, 3, domain_id)
    bind_str(s1, 4, code)
    bind_str(s1, 5, name)
    bind_str(s1, 6, unit)
    bind_str(s1, 7, direction)
    bind_i64(s1, 8, upper)
    bind_i64(s1, 9, lower)
    bind_i64(s1, 10, recovery)
    bind_int(s1, 11, consec)
    bind_int(s1, 12, freshness)
    bind_str(s1, 13, missing_policy)
    bind_str(s1, 14, now)
    bind_str(s1, 15, now)
    step_and_finalize(s1)

    for rid in risk_ids {
      let s2 = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO risk_indicators(risk_id, indicator_id, created_at) VALUES (?1,?2,?3)",
      )
      bind_str(s2, 1, rid)
      bind_str(s2, 2, id)
      bind_str(s2, 3, now)
      step_and_finalize(s2)
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let rec = match self.get_indicator_by_id(id) {
    Some(i) => i
    None => raise @plugin_kit.Internal("Failed to reload indicator")
  }
  self.append_audit(
    domain_id,
    "indicator",
    id,
    user.userid,
    user.nickname,
    "configure",
    "{}",
    rec.to_json().stringify(),
    "配置 KRI 指标与阈值",
    "api",
    req_id,
  )
  rec
}

///|
/// Record a KRI observation and evaluate hysteresis alert engine (RI-03):
/// - Idempotent on source_key (re-importing same period does NOT duplicate observation or alert)
/// - Missing/unknown values are isolated (has_value=0, NOT 0, never trigger recovery)
/// - Consecutive valid breaches >= consecutive_periods opens at most ONE active alert episode
/// - Active alert closes ONLY when a valid observation crosses recovery threshold
pub fn Store::record_observation(
  self : Store,
  user : AuthUser,
  indicator_id : String,
  body : Map[String, Json],
  req_id : String,
) -> (ObservationRecord, AlertRecord?, Bool) raise @plugin_kit.ApiFail {
  if !user.can_manage_risks() && !user.can_execute_controls() && !user.can_review() {
    raise @plugin_kit.Forbidden("无权录入 KRI 观察值")
  }
  let ind = match self.get_indicator_by_id(indicator_id) {
    Some(i) if user.can_access_domain(i.domain_id) => i
    _ => raise @plugin_kit.NotFound("KRI 指标不存在")
  }
  let period = json_str(body, "period", "").trim().to_owned()
  let quality = json_str(body, "quality", "verified").trim().to_owned()
  let source_key = json_str(body, "sourceKey", "").trim().to_owned()
  let note = json_str(body, "note", "").trim().to_owned()
  let observed_at = json_str(body, "observedAt", now_iso_utc()).trim().to_owned()
  if period == "" {
    raise @plugin_kit.BadRequest("PERIOD_REQUIRED", "取数期不能为空")
  }
  if quality != "verified" && quality != "estimated" && quality != "missing" &&
    quality != "unknown" {
    raise @plugin_kit.BadRequest(
      "INVALID_QUALITY",
      "数据质量必须为 verified/estimated/missing/unknown",
    )
  }

  // Deduplicate by source_key first (RI-03: re-importing Feb does NOT create duplicate alert!)
  if source_key != "" {
    let chk = prepare_stmt(
      self.conn,
      "SELECT id, indicator_id, period, revision_no, has_value, value_scaled, quality, source_key, observed_at, note, recorded_by, recorded_by_name, created_at FROM observations WHERE workspace_id = ?1 AND indicator_id = ?2 AND source_key = ?3",
    )
    bind_str(chk, 1, DEFAULT_WORKSPACE_ID)
    bind_str(chk, 2, ind.id)
    bind_str(chk, 3, source_key)
    let mut existing : ObservationRecord? = None
    try {
      if chk.step() {
        existing = Some({
          id: col_str(chk, 0),
          indicator_id: col_str(chk, 1),
          period: col_str(chk, 2),
          revision_no: col_int(chk, 3),
          has_value: col_bool(chk, 4),
          value_scaled: col_i64(chk, 5),
          quality: col_str(chk, 6),
          source_key: col_str(chk, 7),
          observed_at: col_str(chk, 8),
          note: col_str(chk, 9),
          recorded_by: col_int(chk, 10),
          recorded_by_name: col_str(chk, 11),
          created_at: col_str(chk, 12),
        })
      }
    } catch {
      _ => ()
    }
    finish_stmt(chk)
    if existing is Some(ex) {
      return (ex, self.active_alert_for_indicator(ind.id), true)
    }
  }

  let is_missing = quality == "missing" || quality == "unknown"
  let (has_value, value_scaled) = if is_missing {
    (false, 0L)
  } else {
    match json_opt_i64(body, "valueScaled") {
      Some(v) => (true, v)
      None =>
        raise @plugin_kit.BadRequest(
          "VALUE_REQUIRED",
          "有效数据质量必须提供数值（缺数请标记 quality=missing）",
        )
    }
  }

  // Next revision for this period
  let sr = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM observations WHERE workspace_id = ?1 AND indicator_id = ?2 AND period = ?3",
  )
  bind_str(sr, 1, DEFAULT_WORKSPACE_ID)
  bind_str(sr, 2, ind.id)
  bind_str(sr, 3, period)
  let mut max_rev : Int32 = 0
  try {
    if sr.step() {
      max_rev = col_int(sr, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(sr)
  let rev_no = max_rev + 1

  let obs_id = self.next_id("obs")
  let now = now_iso_utc()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let s1 = prepare_stmt(
      self.conn,
      "INSERT INTO observations(id, workspace_id, domain_id, indicator_id, period, revision_no, has_value, value_scaled, quality, source_key, observed_at, note, recorded_by, recorded_by_name, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
    )
    bind_str(s1, 1, obs_id)
    bind_str(s1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(s1, 3, ind.domain_id)
    bind_str(s1, 4, ind.id)
    bind_str(s1, 5, period)
    bind_int(s1, 6, rev_no)
    bind_bool(s1, 7, has_value)
    bind_i64(s1, 8, value_scaled)
    bind_str(s1, 9, quality)
    bind_str(s1, 10, source_key)
    bind_str(s1, 11, observed_at)
    bind_str(s1, 12, note)
    bind_int(s1, 13, user.userid)
    bind_str(s1, 14, user.nickname)
    bind_str(s1, 15, now)
    step_and_finalize(s1)

    // Evaluate latest revision per period for hysteresis state machine (RI-03)
    let all_obs = self.list_observations_for_indicator(ind.id)
    let latest_by_period : Array[ObservationRecord] = []
    for o in all_obs {
      if latest_by_period.length() > 0 &&
        latest_by_period[latest_by_period.length() - 1].period == o.period {
        latest_by_period[latest_by_period.length() - 1] = o
      } else {
        latest_by_period.push(o)
      }
    }

    let active_alert = self.active_alert_for_indicator(ind.id)
    match active_alert {
      Some(al) =>
        // Only recover and close when the new observation is valid (NOT missing/unknown)
        // AND satisfies recovery threshold!
        if has_value &&
          is_kri_recovered(
            ind.direction,
            ind.recovery_limit_scaled,
            ind.lower_limit_scaled,
            ind.upper_limit_scaled,
            value_scaled,
          ) {
          let sc = prepare_stmt(
            self.conn,
            "UPDATE alerts SET state='closed', closed_period=?1, closed_at=?2, row_version=row_version+1, updated_at=?3 WHERE id=?4",
          )
          bind_str(sc, 1, period)
          bind_str(sc, 2, now)
          bind_str(sc, 3, now)
          bind_str(sc, 4, al.id)
          step_and_finalize(sc)
        }
      None => {
        // Count trailing consecutive breaches ending at the latest period
        // Missing/unknown breaks breach streak (never treated as breach nor 0)
        let mut streak : Int32 = 0
        let mut idx = latest_by_period.length() - 1
        while idx >= 0 {
          let item = latest_by_period[idx]
          if !item.has_value {
            break
          }
          if is_kri_breach(
            ind.direction,
            ind.upper_limit_scaled,
            ind.lower_limit_scaled,
            item.value_scaled,
          ) {
            streak = streak + 1
          } else {
            break
          }
          idx = idx - 1
        }
        if streak >= ind.consecutive_periods {
          let se = prepare_stmt(
            self.conn,
            "SELECT COALESCE(MAX(episode_no), 0) FROM alerts WHERE indicator_id = ?1",
          )
          bind_str(se, 1, ind.id)
          let mut max_ep : Int32 = 0
          try {
            if se.step() {
              max_ep = col_int(se, 0)
            }
          } catch {
            _ => ()
          }
          finish_stmt(se)
          let next_ep = max_ep + 1
          let alt_id = self.next_id("alt")
          let sa = prepare_stmt(
            self.conn,
            "INSERT INTO alerts(id, workspace_id, domain_id, indicator_id, episode_no, threshold_version, opened_period, opened_at, closed_period, closed_at, acknowledged_by, acknowledged_by_name, acknowledged_at, ack_note, state, row_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'','',0,'','','','open',1,?9,?10)",
          )
          bind_str(sa, 1, alt_id)
          bind_str(sa, 2, DEFAULT_WORKSPACE_ID)
          bind_str(sa, 3, ind.domain_id)
          bind_str(sa, 4, ind.id)
          bind_int(sa, 5, next_ep)
          bind_int(sa, 6, ind.threshold_version)
          bind_str(sa, 7, period)
          bind_str(sa, 8, now)
          bind_str(sa, 9, now)
          bind_str(sa, 10, now)
          step_and_finalize(sa)
        }
      }
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let obs : ObservationRecord = {
    id: obs_id,
    indicator_id: ind.id,
    period,
    revision_no: rev_no,
    has_value,
    value_scaled,
    quality,
    source_key,
    observed_at,
    note,
    recorded_by: user.userid,
    recorded_by_name: user.nickname,
    created_at: now,
  }
  self.append_audit(
    ind.domain_id,
    "observation",
    obs_id,
    user.userid,
    user.nickname,
    "record",
    "{}",
    obs.to_json().stringify(),
    "录入 KRI 观察值",
    "api",
    req_id,
  )
  (obs, self.active_alert_for_indicator(ind.id), false)
}

///|
pub fn Store::list_alerts(
  self : Store,
  user : AuthUser,
  state~ : String = "",
) -> Array[AlertRecord] {
  let out : Array[AlertRecord] = []
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT id FROM alerts WHERE workspace_id = ?1 ORDER BY CASE state WHEN 'open' THEN 1 WHEN 'acknowledged' THEN 2 ELSE 3 END, opened_at DESC",
    ) catch {
      _ => return out
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id FROM alerts WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY CASE state WHEN 'open' THEN 1 WHEN 'acknowledged' THEN 2 ELSE 3 END, opened_at DESC",
    ) catch {
      _ => return out
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id != "*" {
    bind_str(stmt, 2, user.domain_id)
  }
  let ids : Array[String] = []
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  for aid in ids {
    if self.get_alert_by_id(aid) is Some(al) {
      if state != "" && state != "all" && al.state != state {
        continue
      }
      out.push(al)
    }
  }
  out
}

///|
pub fn Store::acknowledge_alert(
  self : Store,
  user : AuthUser,
  alert_id : String,
  note : String,
  req_id : String,
) -> AlertRecord raise @plugin_kit.ApiFail {
  let cur = match self.get_alert_by_id(alert_id) {
    Some(a) if user.can_access_domain(a.domain_id) => a
    _ => raise @plugin_kit.NotFound("警报不存在")
  }
  if cur.state == "closed" {
    raise @plugin_kit.Conflict("ALERT_ALREADY_CLOSED", "已恢复关闭的警报无需确认")
  }
  let now = now_iso_utc()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE alerts SET state='acknowledged', acknowledged_by=?1, acknowledged_by_name=?2, acknowledged_at=?3, ack_note=?4, row_version=row_version+1, updated_at=?5 WHERE id=?6",
  )
  bind_int(stmt, 1, user.userid)
  bind_str(stmt, 2, user.nickname)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, note.trim().to_owned())
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, cur.id)
  step_and_finalize(stmt)

  let updated = match self.get_alert_by_id(alert_id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("Failed to reload alert")
  }
  self.append_audit(
    cur.domain_id,
    "alert",
    alert_id,
    user.userid,
    user.nickname,
    "acknowledge",
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    "确认已知晓警报（不等于指标恢复）",
    "api",
    req_id,
  )
  updated
}

///|
pub fn Store::get_response_by_id(self : Store, id : String) -> ResponseRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT rp.id, rp.workspace_id, rp.domain_id, rp.risk_id, r.code, r.title, rp.response_type, rp.title, rp.description, rp.owner_id, rp.owner_name, rp.due_date, rp.proof_note, rp.proof_file_ids_json, rp.verifier_id, rp.verifier_name, rp.verify_note, rp.status, rp.row_version, rp.created_at, rp.updated_at FROM responses rp INNER JOIN risks r ON r.id = rp.risk_id WHERE rp.id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut rec : ResponseRecord? = None
  try {
    if stmt.step() {
      rec = Some({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        risk_id: col_str(stmt, 3),
        risk_code: col_str(stmt, 4),
        risk_title: col_str(stmt, 5),
        response_type: col_str(stmt, 6),
        title: col_str(stmt, 7),
        description: col_str(stmt, 8),
        owner_id: col_int(stmt, 9),
        owner_name: col_str(stmt, 10),
        due_date: col_str(stmt, 11),
        proof_note: col_str(stmt, 12),
        proof_file_ids_json: col_str(stmt, 13),
        verifier_id: col_int(stmt, 14),
        verifier_name: col_str(stmt, 15),
        verify_note: col_str(stmt, 16),
        status: col_str(stmt, 17),
        row_version: col_int(stmt, 18),
        created_at: col_str(stmt, 19),
        updated_at: col_str(stmt, 20),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::list_responses(
  self : Store,
  user : AuthUser,
  risk_id~ : String = "",
) -> Array[ResponseRecord] {
  let out : Array[ResponseRecord] = []
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT id FROM responses WHERE workspace_id = ?1 ORDER BY due_date ASC",
    ) catch {
      _ => return out
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id FROM responses WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY due_date ASC",
    ) catch {
      _ => return out
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id != "*" {
    bind_str(stmt, 2, user.domain_id)
  }
  let ids : Array[String] = []
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  for id in ids {
    if self.get_response_by_id(id) is Some(rp) {
      if risk_id != "" && rp.risk_id != risk_id {
        continue
      }
      out.push(rp)
    }
  }
  out
}

///|
pub fn Store::create_response(
  self : Store,
  user : AuthUser,
  risk_id : String,
  body : Map[String, Json],
  req_id : String,
) -> ResponseRecord raise @plugin_kit.ApiFail {
  if !user.can_manage_risks() && !user.can_review() {
    raise @plugin_kit.Forbidden("无权创建应对措施")
  }
  let risk = match self.get_risk_by_id(risk_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("风险记录不存在")
  }
  let rtype = json_str(body, "type", "reduce").trim().to_owned()
  if rtype != "avoid" && rtype != "reduce" && rtype != "transfer" &&
    rtype != "accept" {
    raise @plugin_kit.BadRequest(
      "INVALID_RESPONSE_TYPE",
      "应对策略必须为 avoid/reduce/transfer/accept",
    )
  }
  let title = json_str(body, "title", "").trim().to_owned()
  let desc = json_str(body, "description", "").trim().to_owned()
  let owner_id = json_int(body, "ownerId", user.userid)
  let owner_name = json_str(body, "ownerName", user.nickname).trim().to_owned()
  let due_date = json_str(body, "dueDate", "").trim().to_owned()
  if title == "" || due_date == "" || owner_id <= 0 {
    raise @plugin_kit.BadRequest(
      "RESPONSE_FIELDS_REQUIRED",
      "措施标题、责任人与截止日期为必填项",
    )
  }
  let id = self.next_id("rsp")
  let now = now_iso_utc()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO responses(id, workspace_id, domain_id, risk_id, response_type, title, description, owner_id, owner_name, due_date, proof_note, proof_file_ids_json, verifier_id, verifier_name, verify_note, status, row_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'','[]',0,'','','open',1,?11,?12)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, risk.domain_id)
  bind_str(stmt, 4, risk.id)
  bind_str(stmt, 5, rtype)
  bind_str(stmt, 6, title)
  bind_str(stmt, 7, desc)
  bind_int(stmt, 8, owner_id)
  bind_str(stmt, 9, owner_name)
  bind_str(stmt, 10, due_date)
  bind_str(stmt, 11, now)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  let rec = match self.get_response_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload response")
  }
  self.append_audit(
    risk.domain_id,
    "response",
    id,
    user.userid,
    user.nickname,
    "create",
    "{}",
    rec.to_json().stringify(),
    "新增风险应对措施",
    "api",
    req_id,
  )
  rec
}

///|
pub fn Store::submit_response(
  self : Store,
  user : AuthUser,
  id : String,
  proof_note : String,
  file_ids : Array[String],
  expected_version : Int32,
  req_id : String,
) -> ResponseRecord raise @plugin_kit.ApiFail {
  let cur = match self.get_response_by_id(id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("应对措施不存在")
  }
  if cur.status != "open" && cur.status != "returned" {
    raise @plugin_kit.Conflict("RESPONSE_NOT_SUBMITTABLE", "当前措施状态不可提交完成证明")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "应对措施版本冲突")
  }
  let clean = proof_note.trim().to_owned()
  if clean == "" && file_ids.length() == 0 {
    raise @plugin_kit.BadRequest("PROOF_REQUIRED", "提交完成必须填写说明或附带证明材料")
  }
  let fjson = Json::array(file_ids.map(fn(s) { Json::string(s) })).stringify()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE responses SET proof_note=?1, proof_file_ids_json=?2, status='submitted', row_version=row_version+1, updated_at=?3 WHERE id=?4 AND row_version=?5",
  )
  bind_str(stmt, 1, clean)
  bind_str(stmt, 2, fjson)
  bind_str(stmt, 3, now_iso_utc())
  bind_str(stmt, 4, cur.id)
  bind_int(stmt, 5, cur.row_version)
  step_and_finalize(stmt)

  let updated = match self.get_response_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload response")
  }
  self.append_audit(
    cur.domain_id,
    "response",
    id,
    user.userid,
    user.nickname,
    "submit",
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    "提交应对完成证明",
    "api",
    req_id,
  )
  updated
}

///|
pub fn Store::verify_response(
  self : Store,
  user : AuthUser,
  id : String,
  result : String,
  note : String,
  expected_version : Int32,
  req_id : String,
) -> ResponseRecord raise @plugin_kit.ApiFail {
  if !user.can_review() {
    raise @plugin_kit.Forbidden("仅独立复核人可验证应对措施")
  }
  let cur = match self.get_response_by_id(id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("应对措施不存在")
  }
  if cur.status != "submitted" {
    raise @plugin_kit.Conflict("RESPONSE_NOT_SUBMITTED", "仅已提交的措施可验证")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "应对措施版本冲突")
  }
  if cur.owner_id > 0 && cur.owner_id == user.userid {
    raise @plugin_kit.Forbidden("措施责任人不可独立验证本人提交的措施")
  }
  let clean_res = result.trim().to_owned()
  if clean_res != "verified" && clean_res != "returned" {
    raise @plugin_kit.BadRequest("INVALID_RESULT", "验证结果必须为 verified 或 returned")
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE responses SET status=?1, verifier_id=?2, verifier_name=?3, verify_note=?4, row_version=row_version+1, updated_at=?5 WHERE id=?6 AND row_version=?7",
  )
  bind_str(stmt, 1, clean_res)
  bind_int(stmt, 2, user.userid)
  bind_str(stmt, 3, user.nickname)
  bind_str(stmt, 4, note.trim().to_owned())
  bind_str(stmt, 5, now_iso_utc())
  bind_str(stmt, 6, cur.id)
  bind_int(stmt, 7, cur.row_version)
  step_and_finalize(stmt)

  let updated = match self.get_response_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload response")
  }
  self.append_audit(
    cur.domain_id,
    "response",
    id,
    user.userid,
    user.nickname,
    "verify_" + clean_res,
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    note,
    "api",
    req_id,
  )
  updated
}

///|
pub fn Store::get_acceptance_by_id(
  self : Store,
  id : String,
) -> AcceptanceRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT ac.id, ac.workspace_id, ac.domain_id, ac.risk_id, r.code, r.title, ac.assessment_id, a.residual_score, a.residual_band, ac.requested_by, ac.requested_by_name, ac.approver_id, ac.approver_name, ac.expires_on, ac.review_frequency, ac.rationale, ac.decision_reason, ac.status, ac.row_version, ac.created_at, ac.updated_at FROM risk_acceptances ac INNER JOIN risks r ON r.id = ac.risk_id INNER JOIN assessments a ON a.id = ac.assessment_id WHERE ac.id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut rec : AcceptanceRecord? = None
  try {
    if stmt.step() {
      rec = Some({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        risk_id: col_str(stmt, 3),
        risk_code: col_str(stmt, 4),
        risk_title: col_str(stmt, 5),
        assessment_id: col_str(stmt, 6),
        assessment_score: col_int(stmt, 7),
        assessment_band: col_str(stmt, 8),
        requested_by: col_int(stmt, 9),
        requested_by_name: col_str(stmt, 10),
        approver_id: col_int(stmt, 11),
        approver_name: col_str(stmt, 12),
        expires_on: col_str(stmt, 13),
        review_frequency: col_str(stmt, 14),
        rationale: col_str(stmt, 15),
        decision_reason: col_str(stmt, 16),
        status: col_str(stmt, 17),
        row_version: col_int(stmt, 18),
        created_at: col_str(stmt, 19),
        updated_at: col_str(stmt, 20),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::list_acceptances(
  self : Store,
  user : AuthUser,
  risk_id~ : String = "",
) -> Array[AcceptanceRecord] {
  let out : Array[AcceptanceRecord] = []
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT id FROM risk_acceptances WHERE workspace_id = ?1 ORDER BY updated_at DESC",
    ) catch {
      _ => return out
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id FROM risk_acceptances WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY updated_at DESC",
    ) catch {
      _ => return out
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id != "*" {
    bind_str(stmt, 2, user.domain_id)
  }
  let ids : Array[String] = []
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  for id in ids {
    if self.get_acceptance_by_id(id) is Some(ac) {
      if risk_id != "" && ac.risk_id != risk_id {
        continue
      }
      out.push(ac)
    }
  }
  out
}

///|
pub fn Store::request_acceptance(
  self : Store,
  user : AuthUser,
  risk_id : String,
  body : Map[String, Json],
  req_id : String,
) -> AcceptanceRecord raise @plugin_kit.ApiFail {
  let risk = match self.get_risk_by_id(risk_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("风险记录不存在")
  }
  let assessment_id = json_str(body, "assessmentId", "").trim().to_owned()
  let approver_id = json_int(body, "approverId", 0)
  let approver_name = json_str(body, "approverName", "").trim().to_owned()
  let expires_on = json_str(body, "expiresOn", "").trim().to_owned()
  let review_freq = json_str(body, "reviewFrequency", "quarterly")
    .trim()
    .to_owned()
  let rationale = json_str(body, "rationale", "").trim().to_owned()
  if assessment_id == "" || expires_on == "" || rationale == "" {
    raise @plugin_kit.BadRequest(
      "ACCEPTANCE_FIELDS_REQUIRED",
      "风险接受必须指定关联评估版本、失效日期与充分理由",
    )
  }
  match self.get_assessment_by_id(assessment_id) {
    Some(a) if a.risk_id == risk.id && a.status == "approved" => ()
    _ =>
      raise @plugin_kit.BadRequest(
        "ASSESSMENT_NOT_APPROVED",
        "风险接受必须关联该风险已批准的评估版本",
      )
  }

  let id = self.next_id("acc")
  let now = now_iso_utc()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO risk_acceptances(id, workspace_id, domain_id, risk_id, assessment_id, requested_by, requested_by_name, approver_id, approver_name, expires_on, review_frequency, rationale, decision_reason, status, row_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'','proposed',1,?13,?14)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, risk.domain_id)
  bind_str(stmt, 4, risk.id)
  bind_str(stmt, 5, assessment_id)
  bind_int(stmt, 6, user.userid)
  bind_str(stmt, 7, user.nickname)
  bind_int(stmt, 8, approver_id)
  bind_str(stmt, 9, approver_name)
  bind_str(stmt, 10, expires_on)
  bind_str(stmt, 11, review_freq)
  bind_str(stmt, 12, rationale)
  bind_str(stmt, 13, now)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)

  let rec = match self.get_acceptance_by_id(id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("Failed to reload acceptance")
  }
  self.append_audit(
    risk.domain_id,
    "risk_acceptance",
    id,
    user.userid,
    user.nickname,
    "request",
    "{}",
    rec.to_json().stringify(),
    rationale,
    "api",
    req_id,
  )
  rec
}

///|
/// Approve, reject, or revoke a risk acceptance (RI-04: never lowers heatmap score).
pub fn Store::review_acceptance(
  self : Store,
  user : AuthUser,
  id : String,
  decision : String,
  reason : String,
  expected_version : Int32,
  req_id : String,
) -> AcceptanceRecord raise @plugin_kit.ApiFail {
  if !user.can_accept_risk() {
    raise @plugin_kit.Forbidden("仅授权风险接受审批人可执行该操作")
  }
  let cur = match self.get_acceptance_by_id(id) {
    Some(a) if user.can_access_domain(a.domain_id) => a
    _ => raise @plugin_kit.NotFound("风险接受记录不存在")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "风险接受记录版本冲突")
  }
  let dec = decision.trim().to_owned()
  let next_status = match (cur.status, dec) {
    ("proposed", "approve") => "approved"
    ("proposed", "reject") => "rejected"
    ("approved", "revoke") => "revoked"
    _ =>
      raise @plugin_kit.Conflict(
        "INVALID_ACCEPTANCE_TRANSITION",
        "当前状态不允许执行 \{dec}",
      )
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE risk_acceptances SET status=?1, approver_id=?2, approver_name=?3, decision_reason=?4, row_version=row_version+1, updated_at=?5 WHERE id=?6 AND row_version=?7",
  )
  bind_str(stmt, 1, next_status)
  bind_int(stmt, 2, user.userid)
  bind_str(stmt, 3, user.nickname)
  bind_str(stmt, 4, reason.trim().to_owned())
  bind_str(stmt, 5, now_iso_utc())
  bind_str(stmt, 6, cur.id)
  bind_int(stmt, 7, cur.row_version)
  step_and_finalize(stmt)

  let updated = match self.get_acceptance_by_id(id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("Failed to reload acceptance")
  }
  self.append_audit(
    cur.domain_id,
    "risk_acceptance",
    id,
    user.userid,
    user.nickname,
    "review_" + dec,
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    reason,
    "api",
    req_id,
  )
  updated
}

///|
/// Sweep expired approved acceptances as of `as_of_date` (YYYY-MM-DD) (RI-04):
/// - Marks status='expired' without closing risk or lowering score
/// - Generates AT MOST ONE deduplicated review todo (trigger_key unique) and AT MOST ONE outbox notice
pub fn Store::sweep_expired_acceptances(
  self : Store,
  as_of_date : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT ac.id, ac.domain_id, ac.risk_id, ac.expires_on, r.code, r.title, r.owner_id FROM risk_acceptances ac INNER JOIN risks r ON r.id = ac.risk_id WHERE ac.workspace_id = ?1 AND ac.status = 'approved' AND ac.expires_on < ?2",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, as_of_date)
  let expired_rows : Array[(String, String, String, String, String, String, Int32)] = []
  try {
    while stmt.step() {
      expired_rows.push(
        (
          col_str(stmt, 0),
          col_str(stmt, 1),
          col_str(stmt, 2),
          col_str(stmt, 3),
          col_str(stmt, 4),
          col_str(stmt, 5),
          col_int(stmt, 6),
        ),
      )
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)

  if expired_rows.length() == 0 {
    return 0
  }
  let now = now_iso_utc()
  let mut count : Int32 = 0
  for row in expired_rows {
    let (acc_id, domain_id, risk_id, expires_on, rcode, rtitle, owner_id) = row
    let trig = "acceptance-expired:" + acc_id
    exec_sql(self.conn, "BEGIN IMMEDIATE")
    try {
      let s1 = prepare_stmt(
        self.conn,
        "UPDATE risk_acceptances SET status='expired', row_version=row_version+1, updated_at=?1 WHERE id=?2 AND status='approved'",
      )
      bind_str(s1, 1, now)
      bind_str(s1, 2, acc_id)
      step_and_finalize(s1)

      // Return monitoring risk to active for reassessment, never close or zero score
      let s2 = prepare_stmt(
        self.conn,
        "UPDATE risks SET status='active', row_version=row_version+1, updated_at=?1 WHERE id=?2 AND status='monitoring'",
      )
      bind_str(s2, 1, now)
      bind_str(s2, 2, risk_id)
      step_and_finalize(s2)

      // Idempotent single review todo via UNIQUE(workspace_id, trigger_key)
      let rev_id = self.next_id("rev")
      let s3 = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO reviews(id, workspace_id, domain_id, risk_id, trigger_key, due_date, outcome, status, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,'风险接受到期需复评','pending',?7,?8)",
      )
      bind_str(s3, 1, rev_id)
      bind_str(s3, 2, DEFAULT_WORKSPACE_ID)
      bind_str(s3, 3, domain_id)
      bind_str(s3, 4, risk_id)
      bind_str(s3, 5, trig)
      bind_str(s3, 6, as_of_date)
      bind_str(s3, 7, now)
      bind_str(s3, 8, now)
      step_and_finalize(s3)

      exec_sql(self.conn, "COMMIT")
      count = count + 1
    } catch {
      e => {
        exec_sql(self.conn, "ROLLBACK") catch { _ => () }
        raise e
      }
    }

    self.enqueue_outbox(
      domain_id,
      owner_id,
      "风险接受到期提醒：\{rcode}",
      "风险「\{rtitle}」的风险接受已于 \{expires_on} 到期，系统已标记为 expired 并生成复评待办。",
      "responses",
      trig,
    ) catch {
      _ => ()
    }
    self.append_audit(
      domain_id,
      "risk_acceptance",
      acc_id,
      0,
      "system",
      "auto_expire",
      "{\"status\":\"approved\"}",
      "{\"status\":\"expired\",\"triggerKey\":\"\{trig}\"}",
      "风险接受到期自动失效并生成唯一复评待办",
      "worker",
      "sweep-" + as_of_date,
    ) catch {
      _ => ()
    }
  }
  count
}

///|
pub fn Store::list_reviews(
  self : Store,
  user : AuthUser,
) -> Array[ReviewTodoRecord] {
  let out : Array[ReviewTodoRecord] = []
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT rv.id, rv.workspace_id, rv.domain_id, rv.risk_id, r.code, r.title, rv.trigger_key, rv.due_date, rv.outcome, rv.status, rv.created_at FROM reviews rv INNER JOIN risks r ON r.id = rv.risk_id WHERE rv.workspace_id = ?1 ORDER BY rv.created_at DESC",
    ) catch {
      _ => return out
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT rv.id, rv.workspace_id, rv.domain_id, rv.risk_id, r.code, r.title, rv.trigger_key, rv.due_date, rv.outcome, rv.status, rv.created_at FROM reviews rv INNER JOIN risks r ON r.id = rv.risk_id WHERE rv.workspace_id = ?1 AND rv.domain_id = ?2 ORDER BY rv.created_at DESC",
    ) catch {
      _ => return out
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id != "*" {
    bind_str(stmt, 2, user.domain_id)
  }
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        risk_id: col_str(stmt, 3),
        risk_code: col_str(stmt, 4),
        risk_title: col_str(stmt, 5),
        trigger_key: col_str(stmt, 6),
        due_date: col_str(stmt, 7),
        outcome: col_str(stmt, 8),
        status: col_str(stmt, 9),
        created_at: col_str(stmt, 10),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
/// Build inherent + residual 5x5 heatmaps with strict domain isolation,
/// explicit `as_of`, active matrix version, unassessed group, accepted badge without
/// lowering score (RI-04), and cross-version `methodologyChanged` notice (RI-05, RI-06).
pub fn Store::get_heatmap(
  self : Store,
  user : AuthUser,
  matrix_version_id~ : String = "",
  as_of~ : String = "",
) -> Json {
  let effective_as_of = if as_of.trim().to_owned() == "" {
    now_iso_utc()
  } else {
    as_of.trim().to_owned()
  }
  let target_domain = if user.domain_id == "*" {
    DEFAULT_DOMAIN_ID
  } else {
    user.domain_id
  }
  let active_mtx = if matrix_version_id != "" {
    match self.get_matrix_by_id(matrix_version_id) {
      Some(m) if user.can_access_domain(m.domain_id) => Some(m)
      _ => self.get_active_matrix_for_domain(target_domain)
    }
  } else {
    self.get_active_matrix_for_domain(target_domain)
  }
  let active_mid = match active_mtx {
    Some(m) => m.id
    None => ""
  }
  let bands = match active_mtx {
    Some(m) => parse_matrix_bands(m.bands_json)
    None => default_matrix_bands()
  }

  let risks = self.list_risks(user, limit=100)
  let inherent_cells : Map[String, Array[Json]] = Map([])
  let residual_cells : Map[String, Array[Json]] = Map([])
  let unassessed : Array[Json] = []
  let mut methodology_changed = false
  let seen_matrix_ids : Array[String] = []

  for r in risks {
    if r.status == "merged" || r.status == "closed" {
      continue
    }
    match r.latest_assessment {
      None => {
        let u : Map[String, Json] = Map([])
        u["id"] = Json::string(r.id)
        u["code"] = Json::string(r.code)
        u["title"] = Json::string(r.title)
        u["ownerName"] = Json::string(r.owner_name)
        u["status"] = Json::string(r.status)
        unassessed.push(Json::object(u))
      }
      Some(a) => {
        if !seen_matrix_ids.contains(a.matrix_version_id) {
          seen_matrix_ids.push(a.matrix_version_id)
        }
        let item_shifted = active_mid != "" && a.matrix_version_id != active_mid
        if item_shifted {
          methodology_changed = true
        }
        let accepted = r.active_acceptance is Some(_)
        let acc_exp = match r.active_acceptance {
          Some(ac) => ac.expires_on
          None => ""
        }

        let make_entry = fn(score : Int32, band : String) -> Json {
          let e : Map[String, Json] = Map([])
          e["id"] = Json::string(r.id)
          e["code"] = Json::string(r.code)
          e["title"] = Json::string(r.title)
          e["score"] = Json::number(score.to_double())
          e["band"] = Json::string(band)
          e["period"] = Json::string(a.period)
          e["matrixVersionId"] = Json::string(a.matrix_version_id)
          e["matrixVersionNo"] = Json::number(a.matrix_version_no.to_double())
          e["methodologyChanged"] = Json::boolean(item_shifted)
          e["accepted"] = Json::boolean(accepted)
          e["acceptanceExpiresOn"] = Json::string(acc_exp)
          Json::object(e)
        }

        let ikey = "\{a.inherent_l}-\{a.inherent_i}"
        match inherent_cells.get(ikey) {
          Some(arr) => arr.push(make_entry(a.inherent_score, a.inherent_band))
          None =>
            inherent_cells[ikey] = [make_entry(a.inherent_score, a.inherent_band)]
        }

        let rkey = "\{a.residual_l}-\{a.residual_i}"
        match residual_cells.get(rkey) {
          Some(arr) => arr.push(make_entry(a.residual_score, a.residual_band))
          None =>
            residual_cells[rkey] = [make_entry(a.residual_score, a.residual_band)]
        }
      }
    }
  }
  if seen_matrix_ids.length() > 1 {
    methodology_changed = true
  }

  let build_grid = fn(cell_map : Map[String, Array[Json]]) -> Json {
    let grid : Array[Json] = []
    let mut l : Int32 = 5
    while l >= 1 {
      let mut i : Int32 = 1
      while i <= 5 {
        let key = "\{l}-\{i}"
        let sc = l * i
        let b = compute_band(sc, bands)
        let items = cell_map.get(key).unwrap_or([])
        let cm : Map[String, Json] = Map([])
        cm["likelihood"] = Json::number(l.to_double())
        cm["impact"] = Json::number(i.to_double())
        cm["score"] = Json::number(sc.to_double())
        cm["band"] = Json::string(b)
        cm["count"] = Json::number(items.length().to_double())
        cm["risks"] = Json::array(items)
        grid.push(Json::object(cm))
        i = i + 1
      }
      l = l - 1
    }
    Json::array(grid)
  }

  let out : Map[String, Json] = Map([])
  out["as_of"] = Json::string(effective_as_of)
  out["domainId"] = Json::string(user.domain_id)
  out["matrix"] = match active_mtx {
    Some(m) => m.to_json()
    None => Json::null()
  }
  out["methodologyChanged"] = Json::boolean(methodology_changed)
  out["inherentCells"] = build_grid(inherent_cells)
  out["residualCells"] = build_grid(residual_cells)
  out["unassessedRisks"] = Json::array(unassessed)
  out["totalAssessed"] = Json::number(
    (risks.length() - unassessed.length()).to_double(),
  )
  Json::object(out)
}

///|
pub fn Store::get_dashboard(self : Store, user : AuthUser) -> Json {
  let risks = self.list_risks(user, limit=100)
  let mut active_risks : Int32 = 0
  let mut critical_high_residual : Int32 = 0
  let mut accepted_risks : Int32 = 0
  let mut unassessed_count : Int32 = 0
  for r in risks {
    if r.status == "merged" || r.status == "closed" {
      continue
    }
    active_risks = active_risks + 1
    if r.active_acceptance is Some(_) {
      accepted_risks = accepted_risks + 1
    }
    match r.latest_assessment {
      None => unassessed_count = unassessed_count + 1
      Some(a) =>
        if a.residual_band == "critical" || a.residual_band == "high" {
          critical_high_residual = critical_high_residual + 1
        }
    }
  }
  let (_, ctrl_metrics) = self.list_control_runs(user)
  let alerts = self.list_alerts(user)
  let mut active_alerts : Int32 = 0
  for a in alerts {
    if a.state == "open" || a.state == "acknowledged" {
      active_alerts = active_alerts + 1
    }
  }
  let responses = self.list_responses(user)
  let today = today_ymd_utc()
  let mut open_responses : Int32 = 0
  let mut overdue_responses : Int32 = 0
  for rp in responses {
    if rp.status != "verified" {
      open_responses = open_responses + 1
      if rp.due_date != "" && rp.due_date < today {
        overdue_responses = overdue_responses + 1
      }
    }
  }
  let reviews = self.list_reviews(user)
  let mut pending_reviews : Int32 = 0
  for rv in reviews {
    if rv.status == "pending" {
      pending_reviews = pending_reviews + 1
    }
  }

  let out : Map[String, Json] = Map([])
  out["as_of"] = Json::string(now_iso_utc())
  out["orgName"] = Json::string(self.kv_get("org_name", "澄川食品"))
  out["timezone"] = Json::string(self.kv_get("timezone", "Asia/Shanghai"))
  out["domainId"] = Json::string(user.domain_id)
  out["activeRiskCount"] = Json::number(active_risks.to_double())
  out["highCriticalCount"] = Json::number(critical_high_residual.to_double())
  out["acceptedRiskCount"] = Json::number(accepted_risks.to_double())
  out["unassessedRiskCount"] = Json::number(unassessed_count.to_double())
  out["activeAlertCount"] = Json::number(active_alerts.to_double())
  out["openResponseCount"] = Json::number(open_responses.to_double())
  out["overdueResponseCount"] = Json::number(overdue_responses.to_double())
  out["pendingReviewCount"] = Json::number(pending_reviews.to_double())
  out["controlMetrics"] = ctrl_metrics
  Json::object(out)
}

///|
pub fn Store::list_audit_events(
  self : Store,
  user : AuthUser,
  limit~ : Int32 = 50,
) -> Array[AuditEventRecord] {
  let out : Array[AuditEventRecord] = []
  let cap = if limit <= 0 || limit > 100 { 50 } else { limit }
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT id, domain_id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at FROM audit_events WHERE workspace_id = ?1 ORDER BY created_at DESC LIMIT ?2",
    ) catch {
      _ => return out
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id, domain_id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at FROM audit_events WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY created_at DESC LIMIT ?3",
    ) catch {
      _ => return out
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id == "*" {
    bind_int(stmt, 2, cap)
  } else {
    bind_str(stmt, 2, user.domain_id)
    bind_int(stmt, 3, cap)
  }
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        domain_id: col_str(stmt, 1),
        entity_type: col_str(stmt, 2),
        entity_id: col_str(stmt, 3),
        actor_id: col_int(stmt, 4),
        actor_name: col_str(stmt, 5),
        action: col_str(stmt, 6),
        before_json: col_str(stmt, 7),
        after_json: col_str(stmt, 8),
        reason: col_str(stmt, 9),
        source: col_str(stmt, 10),
        request_id: col_str(stmt, 11),
        created_at: col_str(stmt, 12),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
/// Delete an unreferenced draft object (whitelisted kinds: risk, matrix, assessment).
pub fn Store::delete_draft(
  self : Store,
  user : AuthUser,
  kind : String,
  id : String,
  req_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  match kind {
    "risk" => {
      let r = match self.get_risk_by_id(id) {
        Some(x) if user.can_access_domain(x.domain_id) => x
        _ => raise @plugin_kit.NotFound("风险草稿不存在")
      }
      if r.status != "draft" {
        raise @plugin_kit.Conflict("NOT_A_DRAFT", "仅允许删除未生效的风险草稿")
      }
      let stmt = prepare_stmt(
        self.conn,
        "DELETE FROM risks WHERE id = ?1 AND status = 'draft'",
      )
      bind_str(stmt, 1, id)
      step_and_finalize(stmt)
      self.append_audit(
        r.domain_id,
        "risk",
        id,
        user.userid,
        user.nickname,
        "delete_draft",
        r.to_json().stringify(),
        "{}",
        "删除未引用风险草稿",
        "api",
        req_id,
      )
    }
    "matrix" => {
      if !user.can_manage_settings() {
        raise @plugin_kit.Forbidden("仅管理员可删除矩阵草稿")
      }
      let m = match self.get_matrix_by_id(id) {
        Some(x) if user.can_access_domain(x.domain_id) => x
        _ => raise @plugin_kit.NotFound("矩阵草稿不存在")
      }
      if m.status != "draft" {
        raise @plugin_kit.Conflict("NOT_A_DRAFT", "已发布矩阵不可删除")
      }
      let stmt = prepare_stmt(
        self.conn,
        "DELETE FROM matrix_versions WHERE id = ?1 AND status = 'draft'",
      )
      bind_str(stmt, 1, id)
      step_and_finalize(stmt)
      self.append_audit(
        m.domain_id,
        "matrix_version",
        id,
        user.userid,
        user.nickname,
        "delete_draft",
        m.to_json().stringify(),
        "{}",
        "删除未发布矩阵草稿",
        "api",
        req_id,
      )
    }
    "assessment" => {
      let a = match self.get_assessment_by_id(id) {
        Some(x) if user.can_access_domain(x.domain_id) => x
        _ => raise @plugin_kit.NotFound("评估草稿不存在")
      }
      if a.status != "draft" {
        raise @plugin_kit.Conflict("NOT_A_DRAFT", "仅允许删除评估草稿")
      }
      let stmt = prepare_stmt(
        self.conn,
        "DELETE FROM assessments WHERE id = ?1 AND status = 'draft'",
      )
      bind_str(stmt, 1, id)
      step_and_finalize(stmt)
      self.append_audit(
        a.domain_id,
        "assessment",
        id,
        user.userid,
        user.nickname,
        "delete_draft",
        a.to_json().stringify(),
        "{}",
        "删除评估草稿",
        "api",
        req_id,
      )
    }
    _ =>
      raise @plugin_kit.BadRequest(
        "UNSUPPORTED_DRAFT_KIND",
        "仅支持删除 risk、matrix、assessment 草稿",
      )
  }
}

///|
/// Preview CSV import for risks or KRI observations with row-level validation.
pub fn Store::preview_import(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let kind = json_str(body, "kind", "risks").trim().to_owned()
  let target_id = json_str(body, "targetId", "").trim().to_owned()
  let file_name = json_str(body, "fileName", "import.csv").trim().to_owned()
  let csv_text = json_str(body, "csvText", "")
  if kind != "risks" && kind != "observations" {
    raise @plugin_kit.BadRequest("INVALID_IMPORT_KIND", "仅支持 risks 或 observations 导入")
  }
  if kind == "observations" && target_id == "" {
    raise @plugin_kit.BadRequest("TARGET_INDICATOR_REQUIRED", "导入观察值必须指定指标 ID")
  }
  let domain_id = if user.domain_id == "*" {
    DEFAULT_DOMAIN_ID
  } else {
    user.domain_id
  }

  let run_id = self.next_id("imp")
  let now = now_iso_utc()
  let lines : Array[String] = []
  for raw_line in csv_text.split("\n") {
    let clean = raw_line.trim().to_owned()
    if clean != "" {
      lines.push(clean)
    }
  }
  let rows_preview : Array[Json] = []
  let mut total : Int32 = 0
  let mut valid_cnt : Int32 = 0
  let mut err_cnt : Int32 = 0

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let s_run = prepare_stmt(
      self.conn,
      "INSERT INTO import_runs(id, workspace_id, domain_id, kind, target_id, file_name, total_rows, valid_rows, error_rows, status, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,0,0,0,'previewed',?7,?8,?9)",
    )
    bind_str(s_run, 1, run_id)
    bind_str(s_run, 2, DEFAULT_WORKSPACE_ID)
    bind_str(s_run, 3, domain_id)
    bind_str(s_run, 4, kind)
    bind_str(s_run, 5, target_id)
    bind_str(s_run, 6, file_name)
    bind_int(s_run, 7, user.userid)
    bind_str(s_run, 8, now)
    bind_str(s_run, 9, now)
    step_and_finalize(s_run)

    for idx in 1..<lines.length() {
      total = total + 1
      let line = lines[idx]
      let cols : Array[String] = []
      for c in line.split(",") {
        cols.push(c.trim().to_owned())
      }
      let mut ok = true
      let mut err_msg = ""
      let mut skey = ""
      let p : Map[String, Json] = Map([])

      if kind == "risks" {
        let code = if cols.length() > 0 { cols[0] } else { "" }
        let title = if cols.length() > 1 { cols[1] } else { "" }
        let cat = if cols.length() > 2 && cols[2] != "" {
          cols[2]
        } else {
          "supply_chain"
        }
        let obj = if cols.length() > 3 { cols[3] } else { "" }
        let ev = if cols.length() > 4 { cols[4] } else { "" }
        let cause = if cols.length() > 5 { cols[5] } else { "" }
        let cons = if cols.length() > 6 { cols[6] } else { "" }
        let oid = if cols.length() > 7 {
          @string.parse_int(cols[7]) catch { _ => 0 }
        } else {
          0
        }
        let oname = if cols.length() > 8 { cols[8] } else { "" }
        skey = code
        if code == "" || title == "" || ev == "" || cause == "" || cons == "" {
          ok = false
          err_msg = "缺少必填列（code/title/event_desc/cause/consequence）"
        }
        p["code"] = Json::string(code)
        p["title"] = Json::string(title)
        p["category"] = Json::string(cat)
        p["objective"] = Json::string(obj)
        p["eventDesc"] = Json::string(ev)
        p["cause"] = Json::string(cause)
        p["consequence"] = Json::string(cons)
        p["ownerId"] = Json::number(oid.to_double())
        p["ownerName"] = Json::string(oname)
      } else {
        let period = if cols.length() > 0 { cols[0] } else { "" }
        let val_raw = if cols.length() > 1 { cols[1] } else { "" }
        let qual = if cols.length() > 2 && cols[2] != "" {
          cols[2]
        } else {
          "verified"
        }
        skey = if cols.length() > 3 { cols[3] } else { "\{target_id}:\{period}" }
        let note = if cols.length() > 4 { cols[4] } else { "" }
        if period == "" {
          ok = false
          err_msg = "缺少取数期 period"
        }
        p["period"] = Json::string(period)
        p["quality"] = Json::string(qual)
        p["sourceKey"] = Json::string(skey)
        p["note"] = Json::string(note)
        if qual != "missing" && qual != "unknown" {
          let parsed_f = @string.parse_double(val_raw) catch {
            _ => {
              ok = false
              err_msg = "数值格式错误: \{val_raw}"
              0.0
            }
          }
          p["valueScaled"] = Json::number((parsed_f * 100.0).to_int64().to_double())
        } else {
          p["valueScaled"] = Json::null()
        }
      }

      if ok {
        valid_cnt = valid_cnt + 1
      } else {
        err_cnt = err_cnt + 1
      }

      let row_id = self.next_id("imr")
      let sr = prepare_stmt(
        self.conn,
        "INSERT INTO import_rows(id, import_run_id, row_no, source_key, payload_json, valid, error_msg) VALUES (?1,?2,?3,?4,?5,?6,?7)",
      )
      bind_str(sr, 1, row_id)
      bind_str(sr, 2, run_id)
      bind_int(sr, 3, total)
      bind_str(sr, 4, skey)
      bind_str(sr, 5, Json::object(p).stringify())
      bind_bool(sr, 6, ok)
      bind_str(sr, 7, err_msg)
      step_and_finalize(sr)

      let rp : Map[String, Json] = Map([])
      rp["rowNo"] = Json::number(total.to_double())
      rp["sourceKey"] = Json::string(skey)
      rp["valid"] = Json::boolean(ok)
      rp["error"] = Json::string(err_msg)
      rp["payload"] = Json::object(p)
      rows_preview.push(Json::object(rp))
    }

    let su = prepare_stmt(
      self.conn,
      "UPDATE import_runs SET total_rows=?1, valid_rows=?2, error_rows=?3, updated_at=?4 WHERE id=?5",
    )
    bind_int(su, 1, total)
    bind_int(su, 2, valid_cnt)
    bind_int(su, 3, err_cnt)
    bind_str(su, 4, now)
    bind_str(su, 5, run_id)
    step_and_finalize(su)

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(run_id)
  out["kind"] = Json::string(kind)
  out["targetId"] = Json::string(target_id)
  out["fileName"] = Json::string(file_name)
  out["totalRows"] = Json::number(total.to_double())
  out["validRows"] = Json::number(valid_cnt.to_double())
  out["errorRows"] = Json::number(err_cnt.to_double())
  out["status"] = Json::string("previewed")
  out["rows"] = Json::array(rows_preview)
  Json::object(out)
}

///|
pub fn Store::commit_import(
  self : Store,
  user : AuthUser,
  run_id : String,
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_manage_risks() {
    raise @plugin_kit.Forbidden("无权提交导入批次")
  }
  let s1 = prepare_stmt(
    self.conn,
    "SELECT domain_id, kind, target_id, status, error_rows FROM import_runs WHERE id = ?1",
  )
  bind_str(s1, 1, run_id)
  let mut found = false
  let mut domain_id = ""
  let mut kind = ""
  let mut target_id = ""
  let mut status = ""
  let mut error_rows : Int32 = 0
  try {
    if s1.step() {
      found = true
      domain_id = col_str(s1, 0)
      kind = col_str(s1, 1)
      target_id = col_str(s1, 2)
      status = col_str(s1, 3)
      error_rows = col_int(s1, 4)
    }
  } catch {
    _ => ()
  }
  finish_stmt(s1)
  if !found || !user.can_access_domain(domain_id) {
    raise @plugin_kit.NotFound("导入批次不存在")
  }
  if status != "previewed" {
    raise @plugin_kit.Conflict("IMPORT_ALREADY_COMMITTED", "该导入批次已提交")
  }
  if error_rows > 0 {
    raise @plugin_kit.BadRequest(
      "IMPORT_HAS_BAD_ROWS",
      "存在 \{error_rows} 条校验失败行，修正后才能提交正式导入",
    )
  }

  let s2 = prepare_stmt(
    self.conn,
    "SELECT payload_json FROM import_rows WHERE import_run_id = ?1 AND valid = 1 ORDER BY row_no ASC",
  )
  bind_str(s2, 1, run_id)
  let payloads : Array[String] = []
  try {
    while s2.step() {
      payloads.push(col_str(s2, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(s2)

  let mut committed : Int32 = 0
  let mut skipped : Int32 = 0
  for pstr in payloads {
    let parsed = @json.parse(pstr) catch { _ => continue }
    if parsed is Object(m) {
      if kind == "risks" {
        let _ = self.create_risk_draft(user, m, req_id) catch {
          _ => {
            skipped = skipped + 1
            continue
          }
        }
        committed = committed + 1
      } else {
        let (_, _, dedup) = self.record_observation(user, target_id, m, req_id)
        if dedup {
          skipped = skipped + 1
        } else {
          committed = committed + 1
        }
      }
    }
  }

  let su = prepare_stmt(
    self.conn,
    "UPDATE import_runs SET status='committed', updated_at=?1 WHERE id=?2",
  )
  bind_str(su, 1, now_iso_utc())
  bind_str(su, 2, run_id)
  step_and_finalize(su)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(run_id)
  out["status"] = Json::string("committed")
  out["committedCount"] = Json::number(committed.to_double())
  out["skippedCount"] = Json::number(skipped.to_double())
  Json::object(out)
}

///|
pub fn Store::get_import_run(
  self : Store,
  user : AuthUser,
  run_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let s1 = prepare_stmt(
    self.conn,
    "SELECT id, domain_id, kind, target_id, file_name, total_rows, valid_rows, error_rows, status, created_at FROM import_runs WHERE id = ?1",
  )
  bind_str(s1, 1, run_id)
  let mut found = false
  let m : Map[String, Json] = Map([])
  let mut dom = ""
  try {
    if s1.step() {
      found = true
      dom = col_str(s1, 1)
      m["id"] = Json::string(col_str(s1, 0))
      m["domainId"] = Json::string(dom)
      m["kind"] = Json::string(col_str(s1, 2))
      m["targetId"] = Json::string(col_str(s1, 3))
      m["fileName"] = Json::string(col_str(s1, 4))
      m["totalRows"] = Json::number(col_int(s1, 5).to_double())
      m["validRows"] = Json::number(col_int(s1, 6).to_double())
      m["errorRows"] = Json::number(col_int(s1, 7).to_double())
      m["status"] = Json::string(col_str(s1, 8))
      m["createdAt"] = Json::string(col_str(s1, 9))
    }
  } catch {
    _ => ()
  }
  finish_stmt(s1)
  if !found || !user.can_access_domain(dom) {
    raise @plugin_kit.NotFound("导入批次不存在")
  }
  Json::object(m)
}

///|
pub fn Store::list_templates(self : Store) -> Array[Json] {
  let out : Array[Json] = []
  let s = prepare_stmt(
    self.conn,
    "SELECT t.id, t.code, t.name, t.kind, COALESCE(v.version_no, 1), COALESCE(v.content_json, '{}'), t.updated_at FROM risk_templates t LEFT JOIN risk_template_versions v ON v.template_id = t.id AND v.version_no = (SELECT MAX(v2.version_no) FROM risk_template_versions v2 WHERE v2.template_id = t.id) ORDER BY t.code",
  ) catch {
    _ => return out
  }
  try {
    while s.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(s, 0))
      m["code"] = Json::string(col_str(s, 1))
      m["name"] = Json::string(col_str(s, 2))
      m["kind"] = Json::string(col_str(s, 3))
      m["latestVersion"] = Json::number(col_int(s, 4).to_double())
      m["contentJson"] = Json::string(col_str(s, 5))
      m["updatedAt"] = Json::string(col_str(s, 6))
      out.push(Json::object(m))
    }
  } catch {
    _ => ()
  }
  finish_stmt(s)
  out
}

///|
pub fn Store::create_template(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅管理员可管理模板")
  }
  let code = json_str(body, "code", "").trim().to_owned()
  let name = json_str(body, "name", "").trim().to_owned()
  let kind = json_str(body, "kind", "risk_register").trim().to_owned()
  let content = json_str(body, "contentJson", "{}")
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("TEMPLATE_FIELDS_REQUIRED", "模板编码与名称必填")
  }
  let id = self.next_id("tpl")
  let vid = self.next_id("tplv")
  let now = now_iso_utc()
  let s1 = prepare_stmt(
    self.conn,
    "INSERT INTO risk_templates(id, workspace_id, domain_id, code, name, kind, created_at, updated_at) VALUES (?1,?2,'*',?3,?4,?5,?6,?7)",
  )
  bind_str(s1, 1, id)
  bind_str(s1, 2, DEFAULT_WORKSPACE_ID)
  bind_str(s1, 3, code)
  bind_str(s1, 4, name)
  bind_str(s1, 5, kind)
  bind_str(s1, 6, now)
  bind_str(s1, 7, now)
  step_and_finalize(s1)

  let s2 = prepare_stmt(
    self.conn,
    "INSERT INTO risk_template_versions(id, template_id, version_no, content_json, created_by, created_at) VALUES (?1,?2,1,?3,?4,?5)",
  )
  bind_str(s2, 1, vid)
  bind_str(s2, 2, id)
  bind_str(s2, 3, content)
  bind_int(s2, 4, user.userid)
  bind_str(s2, 5, now)
  step_and_finalize(s2)

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["code"] = Json::string(code)
  m["name"] = Json::string(name)
  m["kind"] = Json::string(kind)
  m["latestVersion"] = Json::number(1.0)
  Json::object(m)
}

///|
pub fn Store::create_template_version(
  self : Store,
  user : AuthUser,
  template_id : String,
  content_json : String,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅管理员可新增模板版本")
  }
  let s1 = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM risk_template_versions WHERE template_id = ?1",
  )
  bind_str(s1, 1, template_id)
  let mut max_v : Int32 = 0
  try {
    if s1.step() {
      max_v = col_int(s1, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(s1)
  if max_v == 0 {
    raise @plugin_kit.NotFound("模板不存在")
  }
  let next_v = max_v + 1
  let vid = self.next_id("tplv")
  let now = now_iso_utc()
  let s2 = prepare_stmt(
    self.conn,
    "INSERT INTO risk_template_versions(id, template_id, version_no, content_json, created_by, created_at) VALUES (?1,?2,?3,?4,?5,?6)",
  )
  bind_str(s2, 1, vid)
  bind_str(s2, 2, template_id)
  bind_int(s2, 3, next_v)
  bind_str(s2, 4, content_json)
  bind_int(s2, 5, user.userid)
  bind_str(s2, 6, now)
  step_and_finalize(s2)

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(vid)
  m["templateId"] = Json::string(template_id)
  m["versionNo"] = Json::number(next_v.to_double())
  Json::object(m)
}

///|
pub fn Store::save_file_record(
  self : Store,
  user : AuthUser,
  file_name : String,
  mime_type : String,
  size_bytes : Int64,
  sha256 : String,
  storage_key : String,
) -> FileRecord raise @plugin_kit.ApiFail {
  let id = self.next_id("fil")
  let now = now_iso_utc()
  let domain_id = if user.domain_id == "*" {
    DEFAULT_DOMAIN_ID
  } else {
    user.domain_id
  }
  let s = prepare_stmt(
    self.conn,
    "INSERT INTO files(id, workspace_id, domain_id, file_name, mime_type, size_bytes, sha256, storage_key, uploaded_by, uploaded_by_name, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
  )
  bind_str(s, 1, id)
  bind_str(s, 2, DEFAULT_WORKSPACE_ID)
  bind_str(s, 3, domain_id)
  bind_str(s, 4, file_name)
  bind_str(s, 5, mime_type)
  bind_i64(s, 6, size_bytes)
  bind_str(s, 7, sha256)
  bind_str(s, 8, storage_key)
  bind_int(s, 9, user.userid)
  bind_str(s, 10, user.nickname)
  bind_str(s, 11, now)
  step_and_finalize(s)
  {
    id,
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id,
    file_name,
    mime_type,
    size_bytes,
    sha256,
    storage_key,
    uploaded_by: user.userid,
    uploaded_by_name: user.nickname,
    created_at: now,
  }
}

///|
pub fn Store::get_file_by_id(self : Store, id : String) -> FileRecord? {
  let s = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, file_name, mime_type, size_bytes, sha256, storage_key, uploaded_by, uploaded_by_name, created_at FROM files WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(s, 1, id)
  let mut rec : FileRecord? = None
  try {
    if s.step() {
      rec = Some({
        id: col_str(s, 0),
        workspace_id: col_str(s, 1),
        domain_id: col_str(s, 2),
        file_name: col_str(s, 3),
        mime_type: col_str(s, 4),
        size_bytes: col_i64(s, 5),
        sha256: col_str(s, 6),
        storage_key: col_str(s, 7),
        uploaded_by: col_int(s, 8),
        uploaded_by_name: col_str(s, 9),
        created_at: col_str(s, 10),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(s)
  rec
}

///|
pub fn Store::create_job_record(
  self : Store,
  user : AuthUser,
  kind : String,
  payload_json : String,
  result_json : String,
) -> String raise @plugin_kit.ApiFail {
  let id = self.next_id("job")
  let now = now_iso_utc()
  let domain_id = if user.domain_id == "*" {
    DEFAULT_DOMAIN_ID
  } else {
    user.domain_id
  }
  let s = prepare_stmt(
    self.conn,
    "INSERT INTO jobs(id, workspace_id, domain_id, kind, dedup_key, status, payload_json, result_json, error_text, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,'','completed',?5,?6,'',?7,?8,?9)",
  )
  bind_str(s, 1, id)
  bind_str(s, 2, DEFAULT_WORKSPACE_ID)
  bind_str(s, 3, domain_id)
  bind_str(s, 4, kind)
  bind_str(s, 5, payload_json)
  bind_str(s, 6, result_json)
  bind_int(s, 7, user.userid)
  bind_str(s, 8, now)
  bind_str(s, 9, now)
  step_and_finalize(s)
  id
}

///|
pub fn Store::get_job_record(
  self : Store,
  user : AuthUser,
  id : String,
) -> Json raise @plugin_kit.ApiFail {
  let s = prepare_stmt(
    self.conn,
    "SELECT id, domain_id, kind, status, result_json, error_text, created_at, updated_at FROM jobs WHERE id = ?1",
  )
  bind_str(s, 1, id)
  let mut found = false
  let mut dom = ""
  let m : Map[String, Json] = Map([])
  try {
    if s.step() {
      found = true
      dom = col_str(s, 1)
      m["id"] = Json::string(col_str(s, 0))
      m["domainId"] = Json::string(dom)
      m["kind"] = Json::string(col_str(s, 2))
      m["status"] = Json::string(col_str(s, 3))
      m["result"] = @json.parse(col_str(s, 4)) catch { _ => Json::object(Map([])) }
      m["error"] = Json::string(col_str(s, 5))
      m["createdAt"] = Json::string(col_str(s, 6))
      m["updatedAt"] = Json::string(col_str(s, 7))
    }
  } catch {
    _ => ()
  }
  finish_stmt(s)
  if !found || !user.can_access_domain(dom) {
    raise @plugin_kit.NotFound("任务不存在")
  }
  Json::object(m)
}

///|
pub fn Store::build_risk_register_csv(self : Store, user : AuthUser) -> (String, Int32) {
  let risks = self.list_risks(user, limit=100)
  let lines : Array[String] = []
  lines.push(
    "\u{FEFF}code,aliases,title,domain,category,owner,status,inherent_score,inherent_band,residual_score,residual_band,matrix_version,accepted,acceptance_expires_on,active_alerts",
  )
  for r in risks {
    let aliases = r.aliases.join("|")
    let (in_s, in_b, res_s, res_b, mv) = match r.latest_assessment {
      Some(a) =>
        (
          a.inherent_score.to_string(),
          a.inherent_band,
          a.residual_score.to_string(),
          a.residual_band,
          "\{a.matrix_code} v\{a.matrix_version_no}",
        )
      None => ("", "unassessed", "", "unassessed", "")
    }
    let (acc_flag, acc_exp) = match r.active_acceptance {
      Some(ac) => ("yes", ac.expires_on)
      None => ("no", "")
    }
    let row = [
      csv_safe_cell(r.code),
      csv_safe_cell(aliases),
      csv_safe_cell(r.title),
      csv_safe_cell(r.domain_id),
      csv_safe_cell(r.category),
      csv_safe_cell(r.owner_name),
      csv_safe_cell(r.status),
      csv_safe_cell(in_s),
      csv_safe_cell(in_b),
      csv_safe_cell(res_s),
      csv_safe_cell(res_b),
      csv_safe_cell(mv),
      csv_safe_cell(acc_flag),
      csv_safe_cell(acc_exp),
      csv_safe_cell(r.active_alert_count.to_string()),
    ].join(",")
    lines.push(row)
  }
  (lines.join("\n"), risks.length())
}

///|
pub fn Store::link_host_task(
  self : Store,
  user : AuthUser,
  entity_type : String,
  entity_id : String,
  host_task_id : Int32,
  title : String,
) -> Json raise @plugin_kit.ApiFail {
  if host_task_id <= 0 {
    raise @plugin_kit.BadRequest("INVALID_TASK_ID", "必须提供有效的宿主任务 ID")
  }
  let id = self.next_id("tsk")
  let now = now_iso_utc()
  let domain_id = if user.domain_id == "*" {
    DEFAULT_DOMAIN_ID
  } else {
    user.domain_id
  }
  let s = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO task_links(id, workspace_id, domain_id, entity_type, entity_id, host_task_id, title, created_by, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
  )
  bind_str(s, 1, id)
  bind_str(s, 2, DEFAULT_WORKSPACE_ID)
  bind_str(s, 3, domain_id)
  bind_str(s, 4, entity_type)
  bind_str(s, 5, entity_id)
  bind_int(s, 6, host_task_id)
  bind_str(s, 7, title)
  bind_int(s, 8, user.userid)
  bind_str(s, 9, now)
  step_and_finalize(s)

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["entityType"] = Json::string(entity_type)
  m["entityId"] = Json::string(entity_id)
  m["hostTaskId"] = Json::number(host_task_id.to_double())
  m["title"] = Json::string(title)
  Json::object(m)
}
