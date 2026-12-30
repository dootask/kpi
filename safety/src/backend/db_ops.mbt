///|
/// Database operations, state machine transitions, privacy ACL gating,
/// verification auto-reopen, independent closure, HSE metrics, offline sync,
/// and CSV import/export for Safety Incident.

///|
fn Store::require_incident_row(
  self : Store,
  id : String,
) -> Incident raise @plugin_kit.ApiFail {
  match self.get_incident_by_id(id) {
    Some(inc) => inc
    None => raise @plugin_kit.NotFound("安全事件不存在")
  }
}

///|
fn ensure_incident_mutable(inc : Incident) -> Unit raise @plugin_kit.ApiFail {
  if inc.status == "closed" {
    raise @plugin_kit.Conflict(
      "INCIDENT_CLOSED_READONLY",
      "该安全事件已关闭，原始事实记录只读不可覆盖；如需补充请追加新版本说明，或由安全负责人重开事件",
    )
  }
}

///|
fn check_expected_version(
  inc : Incident,
  body : Map[String, Json],
) -> Unit raise @plugin_kit.ApiFail {
  let expected = json_int_any(body, ["expectedVersion", "version"], 0)
  if expected > 0 && expected != inc.version {
    raise @plugin_kit.Conflict(
      "VERSION_CONFLICT",
      "事件已被他人更新（当前版本 v\{inc.version}，提交基于 v\{expected}），请刷新后重试",
    )
  }
}

///|
pub fn Store::can_view_incident_people(
  self : Store,
  incident_id : String,
  user : AuthUser,
) -> Bool {
  if user.is_medical_hr {
    return true
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM incident_people_acl WHERE userid = ? AND (incident_id = ? OR incident_id = '*') LIMIT 1",
  ) catch {
    _ => return false
  }
  bind_int(stmt, 1, user.userid)
  bind_str(stmt, 2, incident_id)
  let ok = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  ok
}

///|
pub fn Store::list_projects(self : Store) -> Array[Project] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  p.id, p.code, p.name, p.location, p.timezone,
      #|  p.safety_manager_id, p.safety_manager_name, p.crews_json, p.status, p.created_at,
      #|  (SELECT COUNT(*) FROM incidents i WHERE i.project_id = p.id) AS inc_cnt,
      #|  (SELECT COUNT(*) FROM incidents i WHERE i.project_id = p.id AND i.status != 'closed') AS open_cnt,
      #|  (SELECT SUM(w.hours_worked) FROM workhour_records w WHERE w.project_id = p.id) AS total_wh
      #|FROM projects p
      #|ORDER BY p.created_at ASC
    ),
  )
  let out : Array[Project] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      location: col_str(stmt, 3),
      timezone: col_str(stmt, 4),
      safety_manager_id: col_int(stmt, 5),
      safety_manager_name: col_str(stmt, 6),
      crews: decode_string_list_json(col_str(stmt, 7)),
      status: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
      incident_count: col_int(stmt, 10),
      open_incident_count: col_int(stmt, 11),
      total_workhours: col_double_opt(stmt, 12),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_project_by_id(
  self : Store,
  id : String,
) -> Project? raise @plugin_kit.ApiFail {
  let list = self.list_projects()
  for p in list {
    if p.id == id {
      return Some(p)
    }
  }
  None
}

///|
pub fn Store::create_project(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Project raise @plugin_kit.ApiFail {
  if !user.is_safety_manager && !user.is_admin {
    raise @plugin_kit.Forbidden("仅安全负责人或管理员可创建项目")
  }
  let name = json_str(body, "name", "").trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("PROJECT_NAME_REQUIRED", "项目名称不能为空")
  }
  let code_raw = json_str(body, "code", "").trim().to_owned()
  let code = if code_raw == "" {
    "PRJ-\{@plugin_kit.now_sec() % 100000L}"
  } else {
    code_raw
  }
  let location = json_str(body, "location", "").trim().to_owned()
  let timezone = {
    let tz = json_str(body, "timezone", "Asia/Shanghai").trim().to_owned()
    if tz == "" { "Asia/Shanghai" } else { tz }
  }
  let mgr_id = json_int_any(body, ["safetyManagerId", "safety_manager_id"], user.userid)
  let mgr_name = {
    let n = json_str_any(body, ["safetyManagerName", "safety_manager_name"], "").trim().to_owned()
    if n == "" { user.nickname } else { n }
  }
  let crews : Array[String] = []
  match body.get("crews") {
    Some(Array(arr)) =>
      for it in arr {
        if it is String(s) && s.trim().to_owned() != "" {
          crews.push(s.trim().to_owned())
        }
      }
    Some(String(s)) =>
      for part in s.split(",") {
        let trimmed = part.to_owned().trim().to_owned()
        if trimmed != "" {
          crews.push(trimmed)
        }
      }
    _ => ()
  }
  let id = next_id("proj")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO projects(id, code, name, location, timezone, safety_manager_id, safety_manager_name, crews_json, status, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, code)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, location)
  bind_str(stmt, 5, timezone)
  bind_int(stmt, 6, mgr_id)
  bind_str(stmt, 7, mgr_name)
  bind_str(stmt, 8, encode_string_list_json(crews))
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)
  self.append_audit("project", id, "project.created", user, "{\"code\":\"\{code}\"}")
  match self.get_project_by_id(id) {
    Some(p) => p
    None => raise @plugin_kit.Internal("创建项目后读取失败")
  }
}

///|
pub fn Store::list_workhours(
  self : Store,
  project_id : String,
) -> Array[WorkhourRecord] raise @plugin_kit.ApiFail {
  let pid = project_id.trim().to_owned()
  let sql = if pid != "" && pid != "all" {
    "SELECT w.id, w.project_id, p.name, w.period_month, w.crew_name, w.hours_worked, w.headcount, w.note, w.recorded_by, w.recorded_by_name, w.recorded_at FROM workhour_records w JOIN projects p ON p.id = w.project_id WHERE w.project_id = ? ORDER BY w.period_month DESC, w.recorded_at DESC"
  } else {
    "SELECT w.id, w.project_id, p.name, w.period_month, w.crew_name, w.hours_worked, w.headcount, w.note, w.recorded_by, w.recorded_by_name, w.recorded_at FROM workhour_records w JOIN projects p ON p.id = w.project_id ORDER BY w.period_month DESC, w.recorded_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if pid != "" && pid != "all" {
    bind_str(stmt, 1, pid)
  }
  let out : Array[WorkhourRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      project_id: col_str(stmt, 1),
      project_name: col_str(stmt, 2),
      period_month: col_str(stmt, 3),
      crew_name: col_str(stmt, 4),
      hours_worked: col_double(stmt, 5),
      headcount: col_int(stmt, 6),
      note: col_str(stmt, 7),
      recorded_by: col_int(stmt, 8),
      recorded_by_name: col_str(stmt, 9),
      recorded_at: col_str(stmt, 10),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::create_workhour_record(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> WorkhourRecord raise @plugin_kit.ApiFail {
  if !user.is_safety_manager && !user.is_admin {
    raise @plugin_kit.Forbidden("仅安全负责人或管理员可录入工时分母")
  }
  let project_id = json_str_any(body, ["projectId", "project_id"], "").trim().to_owned()
  let proj = match self.get_project_by_id(project_id) {
    Some(p) => p
    None => raise @plugin_kit.BadRequest("PROJECT_NOT_FOUND", "所属项目不存在")
  }
  let period_month = json_str_any(body, ["periodMonth", "period_month"], "").trim().to_owned()
  if period_month == "" {
    raise @plugin_kit.BadRequest("PERIOD_REQUIRED", "统计月份不能为空（如 2026-05）")
  }
  let hours_worked = json_double_any(body, ["hoursWorked", "hours_worked"], 0.0)
  if hours_worked <= 0.0 {
    raise @plugin_kit.BadRequest("HOURS_POSITIVE", "可用工时必须大于 0")
  }
  let crew_name = json_str_any(body, ["crewName", "crew_name"], "").trim().to_owned()
  let headcount = json_int(body, "headcount", 0)
  if headcount < 0 {
    raise @plugin_kit.BadRequest("HEADCOUNT_INVALID", "人数不能为负数")
  }
  let note = json_str(body, "note", "").trim().to_owned()
  let id = next_id("wh")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO workhour_records(id, project_id, period_month, crew_name, hours_worked, headcount, note, recorded_by, recorded_by_name, recorded_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, project_id)
  bind_str(stmt, 3, period_month)
  bind_str(stmt, 4, crew_name)
  bind_double(stmt, 5, hours_worked)
  bind_int(stmt, 6, headcount)
  bind_str(stmt, 7, note)
  bind_int(stmt, 8, user.userid)
  bind_str(stmt, 9, user.nickname)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
  self.append_audit(
    "workhours",
    id,
    "workhours.recorded",
    user,
    "{\"projectId\":\"\{project_id}\",\"period\":\"\{period_month}\",\"hours\":\{hours_worked}}",
  )
  {
    id,
    project_id,
    project_name: proj.name,
    period_month,
    crew_name,
    hours_worked,
    headcount,
    note,
    recorded_by: user.userid,
    recorded_by_name: user.nickname,
    recorded_at: now,
  }
}

///|
fn read_incident_from_stmt(stmt : @sqlite3.Statement) -> Incident {
  {
    id: col_str(stmt, 0),
    incident_no: col_str(stmt, 1),
    project_id: col_str(stmt, 2),
    project_name: col_str(stmt, 3),
    project_timezone: col_str(stmt, 4),
    crew_name: col_str(stmt, 5),
    title: col_str(stmt, 6),
    incident_type: col_str(stmt, 7),
    severity: col_str(stmt, 8),
    status: col_str(stmt, 9),
    location: col_str(stmt, 10),
    occurred_at: col_str(stmt, 11),
    description: col_str(stmt, 12),
    immediate_action: col_str(stmt, 13),
    people_count: col_int(stmt, 14),
    injury_level: col_str(stmt, 15),
    recordable: col_int(stmt, 16) != 0,
    reporter_id: col_int(stmt, 17),
    reporter_name: col_str(stmt, 18),
    safety_manager_id: col_int(stmt, 19),
    safety_manager_name: col_str(stmt, 20),
    related_incident_id: col_str(stmt, 21),
    related_incident_no: col_str(stmt, 22),
    is_repeat: col_int(stmt, 23) != 0,
    client_seq: col_str(stmt, 24),
    device_id: col_str(stmt, 25),
    version: col_int(stmt, 26),
    closed_at: col_str(stmt, 27),
    closed_by: col_int(stmt, 28),
    closed_by_name: col_str(stmt, 29),
    close_note: col_str(stmt, 30),
    created_at: col_str(stmt, 31),
    updated_at: col_str(stmt, 32),
    evidence_count: col_int(stmt, 33),
    control_count: col_int(stmt, 34),
    open_action_count: col_int(stmt, 35),
    total_action_count: col_int(stmt, 36),
    restricted_people_count: col_int(stmt, 37),
  }
}

///|
let incident_select_prefix : String =
  #|SELECT
  #|  i.id, i.incident_no, i.project_id, p.name, p.timezone,
  #|  i.crew_name, i.title, i.incident_type, i.severity, i.status,
  #|  i.location, i.occurred_at, i.description, i.immediate_action,
  #|  i.people_count, i.injury_level, i.recordable,
  #|  i.reporter_id, i.reporter_name, i.safety_manager_id, i.safety_manager_name,
  #|  i.related_incident_id,
  #|  COALESCE((SELECT r.incident_no FROM incidents r WHERE r.id = i.related_incident_id), '') AS rel_no,
  #|  i.is_repeat, i.client_seq, i.device_id, i.version,
  #|  i.closed_at, i.closed_by, i.closed_by_name, i.close_note, i.created_at, i.updated_at,
  #|  (SELECT COUNT(*) FROM evidence e WHERE e.incident_id = i.id) AS ev_cnt,
  #|  (SELECT COUNT(*) FROM scene_controls c WHERE c.incident_id = i.id) AS ctrl_cnt,
  #|  (SELECT COUNT(*) FROM corrective_actions a WHERE a.incident_id = i.id AND a.status NOT IN ('verified','waived')) AS open_act_cnt,
  #|  (SELECT COUNT(*) FROM corrective_actions a WHERE a.incident_id = i.id) AS tot_act_cnt,
  #|  (SELECT COUNT(*) FROM incident_people ip WHERE ip.incident_id = i.id) AS ppl_cnt
  #|FROM incidents i
  #|JOIN projects p ON p.id = i.project_id

///|
pub fn Store::get_incident_by_id(
  self : Store,
  id : String,
) -> Incident? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{incident_select_prefix} WHERE i.id = ? OR i.incident_no = ? LIMIT 1",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, id)
  let mut out : Incident? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(read_incident_from_stmt(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_incidents(
  self : Store,
  project_id : String,
  severity : String,
  incident_type : String,
  status : String,
  date_from : String,
  date_to : String,
  crew_name : String,
  page : Int32,
  page_size : Int32,
) -> (Array[Incident], Int32) raise @plugin_kit.ApiFail {
  let clauses : Array[String] = []
  let params : Array[String] = []

  let pid = project_id.trim().to_owned()
  if pid != "" && pid != "all" {
    clauses.push("i.project_id = ?")
    params.push(pid)
  }
  let sev = severity.trim().to_owned()
  if sev != "" && sev != "all" {
    clauses.push("i.severity = ?")
    params.push(normalize_severity(sev))
  }
  let itype = incident_type.trim().to_owned()
  if itype != "" && itype != "all" {
    clauses.push("i.incident_type = ?")
    params.push(normalize_incident_type(itype))
  }
  let st = status.trim().to_owned()
  if st != "" && st != "all" {
    clauses.push("i.status = ?")
    params.push(st)
  }
  let df = date_from.trim().to_owned()
  if df != "" {
    clauses.push("substr(i.occurred_at, 1, 10) >= ?")
    params.push(df)
  }
  let dt = date_to.trim().to_owned()
  if dt != "" {
    clauses.push("substr(i.occurred_at, 1, 10) <= ?")
    params.push(dt)
  }
  let crew = crew_name.trim().to_owned()
  if crew != "" && crew != "all" {
    clauses.push("i.crew_name = ?")
    params.push(crew)
  }

  let where_sql = if clauses.length() == 0 {
    ""
  } else {
    " WHERE " + clauses.join(" AND ")
  }

  let cnt_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM incidents i\{where_sql}",
  )
  for idx in 0..<params.length() {
    bind_str(cnt_stmt, idx + 1, params[idx])
  }
  let mut total : Int32 = 0
  if (cnt_stmt.step() catch { _ => false }) {
    total = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }

  let safe_page = if page < 1 { 1 } else { page }
  let safe_size = if page_size < 1 { 20 } else if page_size > 100 { 100 } else { page_size }
  let offset = (safe_page - 1) * safe_size

  let stmt = prepare_stmt(
    self.conn,
    "\{incident_select_prefix}\{where_sql} ORDER BY i.occurred_at DESC, i.created_at DESC LIMIT ? OFFSET ?",
  )
  for idx in 0..<params.length() {
    bind_str(stmt, idx + 1, params[idx])
  }
  bind_int(stmt, params.length() + 1, safe_size)
  bind_int(stmt, params.length() + 2, offset)
  let out : Array[Incident] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_incident_from_stmt(stmt))
  }
  stmt.finalize() catch { _ => () }
  (out, total)
}

///|
fn Store::generate_incident_no(
  self : Store,
  project_code : String,
  occurred_at : String,
) -> String raise @plugin_kit.ApiFail {
  let clean_code = if project_code.length() >= 2 {
    project_code[:2].to_owned().to_upper()
  } else {
    "SI"
  }
  // Extract YYMMDD from ISO date
  let yymmdd = if occurred_at.length() >= 10 {
    occurred_at[2:4].to_owned() +
    occurred_at[5:7].to_owned() +
    occurred_at[8:10].to_owned()
  } else {
    "260504"
  }
  let prefix = "SI-\{clean_code}-\{yymmdd}-"
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM incidents WHERE incident_no LIKE ?",
  )
  bind_str(stmt, 1, "\{prefix}%")
  let mut cnt = 0
  if (stmt.step() catch { _ => false }) {
    cnt = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  let seq = cnt + 1
  let seq_str = if seq < 10 {
    "00\{seq}"
  } else if seq < 100 {
    "0\{seq}"
  } else {
    "\{seq}"
  }
  "\{prefix}\{seq_str}"
}

///|
fn Store::find_incident_by_client_seq(
  self : Store,
  client_seq : String,
) -> Incident? raise @plugin_kit.ApiFail {
  let seq = client_seq.trim().to_owned()
  if seq == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "\{incident_select_prefix} WHERE i.client_seq = ? LIMIT 1",
  )
  bind_str(stmt, 1, seq)
  let mut out : Incident? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(read_incident_from_stmt(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::create_incident(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> (Incident, Bool, SceneControl?) raise @plugin_kit.ApiFail {
  let client_seq = json_str_any(body, ["clientSeq", "client_seq"], "").trim().to_owned()
  if client_seq != "" {
    match self.find_incident_by_client_seq(client_seq) {
      Some(existing) => return (existing, true, None)
      None => ()
    }
  }

  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "事件标题不能为空")
  }
  let location = json_str(body, "location", "").trim().to_owned()
  if location == "" {
    raise @plugin_kit.BadRequest("LOCATION_REQUIRED", "发生地点不能为空")
  }
  let mut project_id = json_str_any(body, ["projectId", "project_id"], "").trim().to_owned()
  let proj = if project_id != "" {
    match self.get_project_by_id(project_id) {
      Some(p) => p
      None => raise @plugin_kit.BadRequest("PROJECT_NOT_FOUND", "所选项目不存在")
    }
  } else {
    let all = self.list_projects()
    if all.length() == 0 {
      raise @plugin_kit.BadRequest("PROJECT_REQUIRED", "请先创建所属项目")
    }
    project_id = all[0].id
    all[0]
  }

  let incident_type = normalize_incident_type(
    json_str_any(body, ["incidentType", "incident_type"], "near_miss"),
  )
  let severity = normalize_severity(json_str(body, "severity", "moderate"))
  let injury_level = normalize_injury_level(
    json_str_any(body, ["injuryLevel", "injury_level"], "none"),
  )
  let recordable = if body.contains("recordable") {
    json_bool(body, "recordable", is_recordable_injury(injury_level))
  } else {
    is_recordable_injury(injury_level)
  }
  let people_count = {
    let n = json_int_any(body, ["peopleCount", "people_count"], 0)
    if n < 0 { 0 } else { n }
  }
  let crew_name = json_str_any(body, ["crewName", "crew_name"], "").trim().to_owned()
  let now = @plugin_kit.now_iso()
  let occurred_at = {
    let o = json_str_any(body, ["occurredAt", "occurred_at"], "").trim().to_owned()
    if o == "" { now } else { o }
  }
  let description = json_str(body, "description", "").trim().to_owned()
  let immediate_action = json_str_any(
    body,
    ["immediateAction", "immediate_action"],
    "",
  ).trim().to_owned()
  let device_id = json_str_any(body, ["deviceId", "device_id"], "").trim().to_owned()

  let related_incident_id = json_str_any(
    body,
    ["relatedIncidentId", "related_incident_id"],
    "",
  ).trim().to_owned()
  let mut resolved_rel_id = ""
  let mut is_repeat = json_bool_any(body, ["isRepeat", "is_repeat"], false)
  if related_incident_id != "" {
    match self.get_incident_by_id(related_incident_id) {
      Some(rel) => {
        resolved_rel_id = rel.id
        is_repeat = true
      }
      None =>
        raise @plugin_kit.BadRequest(
          "RELATED_INCIDENT_NOT_FOUND",
          "关联的重复事件不存在",
        )
    }
  }

  let explicit_no = json_str_any(body, ["incidentNo", "incident_no"], "").trim().to_owned()
  let incident_no = if explicit_no != "" {
    explicit_no
  } else {
    self.generate_incident_no(proj.code, occurred_at)
  }

  let id = next_id("inc")
  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO incidents(
      #|  id, incident_no, project_id, crew_name, title, incident_type, severity, status,
      #|  location, occurred_at, description, immediate_action, people_count, injury_level, recordable,
      #|  reporter_id, reporter_name, safety_manager_id, safety_manager_name,
      #|  related_incident_id, is_repeat, client_seq, device_id, version,
      #|  closed_at, closed_by, closed_by_name, close_note, created_at, updated_at
      #|) VALUES(?, ?, ?, ?, ?, ?, ?, 'reported', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '', 0, '', '', ?, ?)
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, incident_no)
  bind_str(stmt, 3, proj.id)
  bind_str(stmt, 4, crew_name)
  bind_str(stmt, 5, title)
  bind_str(stmt, 6, incident_type)
  bind_str(stmt, 7, severity)
  bind_str(stmt, 8, location)
  bind_str(stmt, 9, occurred_at)
  bind_str(stmt, 10, description)
  bind_str(stmt, 11, immediate_action)
  bind_int(stmt, 12, people_count)
  bind_str(stmt, 13, injury_level)
  bind_int(stmt, 14, if recordable { 1 } else { 0 })
  bind_int(stmt, 15, user.userid)
  bind_str(stmt, 16, user.nickname)
  bind_int(stmt, 17, proj.safety_manager_id)
  bind_str(stmt, 18, proj.safety_manager_name)
  bind_str(stmt, 19, resolved_rel_id)
  bind_int(stmt, 20, if is_repeat { 1 } else { 0 })
  bind_str(stmt, 21, client_seq)
  bind_str(stmt, 22, device_id)
  bind_str(stmt, 23, now)
  bind_str(stmt, 24, now)
  step_and_finalize(stmt)

  self.append_audit(
    "incident",
    id,
    "incident.reported",
    user,
    "{\"incidentNo\":\"\{incident_no}\",\"severity\":\"\{severity}\",\"type\":\"\{incident_type}\"}",
  )

  // Emergency severity IMMEDIATELY auto-generates an urgent on-site isolation task!
  let mut auto_ctrl : SceneControl? = None
  if is_emergency_severity(severity) {
    let ctrl_id = next_id("sc")
    let ctrl_title = "【紧急自动派发】\{location} 现场隔离与应急处置"
    let ctrl_stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO scene_controls(
        #|  id, incident_id, control_type, title, zone, priority, status,
        #|  owner_id, owner_name, due_at, completed_at, notes, auto_generated, created_by, created_at
        #|) VALUES(?, ?, 'isolation', ?, ?, 'urgent', 'open', ?, ?, ?, '', ?, 1, ?, ?)
      ),
    )
    bind_str(ctrl_stmt, 1, ctrl_id)
    bind_str(ctrl_stmt, 2, id)
    bind_str(ctrl_stmt, 3, ctrl_title)
    bind_str(ctrl_stmt, 4, location)
    bind_int(ctrl_stmt, 5, proj.safety_manager_id)
    bind_str(ctrl_stmt, 6, proj.safety_manager_name)
    bind_str(ctrl_stmt, 7, now)
    bind_str(
      ctrl_stmt,
      8,
      "系统因紧急（emergency）事件上报自动生成现场隔离任务，请立即警戒隔离、确认救援并封存现场证据。",
    )
    bind_int(ctrl_stmt, 9, user.userid)
    bind_str(ctrl_stmt, 10, now)
    step_and_finalize(ctrl_stmt)

    self.append_audit(
      "incident",
      id,
      "control.auto_isolation",
      user,
      "{\"controlId\":\"\{ctrl_id}\",\"severity\":\"emergency\"}",
    )

    auto_ctrl = Some({
      id: ctrl_id,
      incident_id: id,
      control_type: "isolation",
      title: ctrl_title,
      zone: location,
      priority: "urgent",
      status: "open",
      owner_id: proj.safety_manager_id,
      owner_name: proj.safety_manager_name,
      due_at: now,
      completed_at: "",
      notes: "系统因紧急（emergency）事件上报自动生成现场隔离任务，请立即警戒隔离、确认救援并封存现场证据。",
      auto_generated: true,
      created_by: user.userid,
      created_at: now,
    })
  }

  let created = self.require_incident_row(id)
  (created, false, auto_ctrl)
}

///|
pub fn Store::triage_incident(
  self : Store,
  id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> (Incident, SceneControl?) raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(id)
  ensure_incident_mutable(inc)
  check_expected_version(inc, body)

  let next_sev = if body.contains("severity") {
    normalize_severity(json_str(body, "severity", inc.severity))
  } else {
    inc.severity
  }
  let basis = json_str_any(
    body,
    ["severityReason", "severity_reason", "downgradeApprovalNote", "basis", "reason"],
    "",
  ).trim().to_owned()

  let dir = validate_severity_change(
    inc.severity,
    next_sev,
    basis,
    user.is_safety_manager || user.is_admin,
  )

  let next_injury = if body.contains("injuryLevel") || body.contains("injury_level") {
    normalize_injury_level(
      json_str_any(body, ["injuryLevel", "injury_level"], inc.injury_level),
    )
  } else {
    inc.injury_level
  }
  let next_recordable = if body.contains("recordable") {
    json_bool(body, "recordable", is_recordable_injury(next_injury))
  } else if next_injury != inc.injury_level {
    is_recordable_injury(next_injury)
  } else {
    inc.recordable
  }
  let next_mgr_id = json_int_any(
    body,
    ["safetyManagerId", "safety_manager_id"],
    inc.safety_manager_id,
  )
  let next_mgr_name = {
    let n = json_str_any(
      body,
      ["safetyManagerName", "safety_manager_name"],
      inc.safety_manager_name,
    ).trim().to_owned()
    if n == "" { inc.safety_manager_name } else { n }
  }
  let next_desc = if body.contains("description") {
    json_str(body, "description", inc.description).trim().to_owned()
  } else {
    inc.description
  }
  let next_immediate = if body.contains("immediateAction") || body.contains("immediate_action") {
    json_str_any(
      body,
      ["immediateAction", "immediate_action"],
      inc.immediate_action,
    ).trim().to_owned()
  } else {
    inc.immediate_action
  }
  let mut next_rel_id = inc.related_incident_id
  let mut next_repeat = inc.is_repeat
  if body.contains("relatedIncidentId") || body.contains("related_incident_id") {
    let rel_raw = json_str_any(
      body,
      ["relatedIncidentId", "related_incident_id"],
      "",
    ).trim().to_owned()
    if rel_raw == "" {
      next_rel_id = ""
      next_repeat = false
    } else if rel_raw == inc.id {
      raise @plugin_kit.BadRequest("SELF_LINK_INVALID", "事件不能关联自身")
    } else {
      match self.get_incident_by_id(rel_raw) {
        Some(r) => {
          next_rel_id = r.id
          next_repeat = true
        }
        None => raise @plugin_kit.BadRequest("RELATED_INCIDENT_NOT_FOUND", "关联的重复事件不存在")
      }
    }
  }

  let next_status = if inc.status == "reported" { "triaged" } else { inc.status }
  let now = @plugin_kit.now_iso()
  let next_ver = inc.version + 1

  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE incidents SET
      #|  severity = ?, status = ?, injury_level = ?, recordable = ?,
      #|  safety_manager_id = ?, safety_manager_name = ?,
      #|  description = ?, immediate_action = ?,
      #|  related_incident_id = ?, is_repeat = ?,
      #|  version = ?, updated_at = ?
      #|WHERE id = ?
    ),
  )
  bind_str(stmt, 1, next_sev)
  bind_str(stmt, 2, next_status)
  bind_str(stmt, 3, next_injury)
  bind_int(stmt, 4, if next_recordable { 1 } else { 0 })
  bind_int(stmt, 5, next_mgr_id)
  bind_str(stmt, 6, next_mgr_name)
  bind_str(stmt, 7, next_desc)
  bind_str(stmt, 8, next_immediate)
  bind_str(stmt, 9, next_rel_id)
  bind_int(stmt, 10, if next_repeat { 1 } else { 0 })
  bind_int(stmt, 11, next_ver)
  bind_str(stmt, 12, now)
  bind_str(stmt, 13, inc.id)
  step_and_finalize(stmt)

  if dir != "unchanged" {
    let chg_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO severity_changes(id, incident_id, from_severity, to_severity, direction, basis, approver_id, approver_name, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(chg_stmt, 1, next_id("sev"))
    bind_str(chg_stmt, 2, inc.id)
    bind_str(chg_stmt, 3, inc.severity)
    bind_str(chg_stmt, 4, next_sev)
    bind_str(chg_stmt, 5, dir)
    bind_str(chg_stmt, 6, basis)
    bind_int(chg_stmt, 7, user.userid)
    bind_str(chg_stmt, 8, user.nickname)
    bind_str(chg_stmt, 9, now)
    step_and_finalize(chg_stmt)
  }

  let mut auto_ctrl : SceneControl? = None
  if dir == "upgrade" && is_emergency_severity(next_sev) {
    let ctrl_id = next_id("sc")
    let ctrl_title = "【紧急升级隔离】\{inc.location} 现场隔离与警戒"
    let ctrl_stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO scene_controls(
        #|  id, incident_id, control_type, title, zone, priority, status,
        #|  owner_id, owner_name, due_at, completed_at, notes, auto_generated, created_by, created_at
        #|) VALUES(?, ?, 'isolation', ?, ?, 'urgent', 'open', ?, ?, ?, '', ?, 1, ?, ?)
      ),
    )
    bind_str(ctrl_stmt, 1, ctrl_id)
    bind_str(ctrl_stmt, 2, inc.id)
    bind_str(ctrl_stmt, 3, ctrl_title)
    bind_str(ctrl_stmt, 4, inc.location)
    bind_int(ctrl_stmt, 5, next_mgr_id)
    bind_str(ctrl_stmt, 6, next_mgr_name)
    bind_str(ctrl_stmt, 7, now)
    bind_str(ctrl_stmt, 8, "严重度升级至紧急（emergency）自动派发现场隔离任务：\{basis}")
    bind_int(ctrl_stmt, 9, user.userid)
    bind_str(ctrl_stmt, 10, now)
    step_and_finalize(ctrl_stmt)
    auto_ctrl = Some({
      id: ctrl_id,
      incident_id: inc.id,
      control_type: "isolation",
      title: ctrl_title,
      zone: inc.location,
      priority: "urgent",
      status: "open",
      owner_id: next_mgr_id,
      owner_name: next_mgr_name,
      due_at: now,
      completed_at: "",
      notes: "严重度升级至紧急（emergency）自动派发现场隔离任务：\{basis}",
      auto_generated: true,
      created_by: user.userid,
      created_at: now,
    })
  }

  self.append_audit(
    "incident",
    inc.id,
    "incident.triaged",
    user,
    "{\"from\":\"\{inc.severity}\",\"to\":\"\{next_sev}\",\"direction\":\"\{dir}\"}",
  )

  (self.require_incident_row(inc.id), auto_ctrl)
}

///|
pub fn Store::add_scene_control(
  self : Store,
  incident_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> SceneControl raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(incident_id)
  ensure_incident_mutable(inc)

  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("CONTROL_TITLE_REQUIRED", "隔离/控制措施标题不能为空")
  }
  let control_type = normalize_control_type(
    json_str_any(body, ["controlType", "control_type"], "isolation"),
  )
  let zone = {
    let z = json_str(body, "zone", "").trim().to_owned()
    if z == "" { inc.location } else { z }
  }
  let priority = {
    let p = json_str(body, "priority", "high").trim().to_owned().to_lower()
    if p == "urgent" || p == "high" || p == "normal" { p } else { "high" }
  }
  let owner_id = json_int_any(body, ["ownerId", "owner_id"], user.userid)
  let owner_name = {
    let n = json_str_any(body, ["ownerName", "owner_name"], "").trim().to_owned()
    if n == "" { user.nickname } else { n }
  }
  let due_at = json_str_any(body, ["dueAt", "due_at"], "").trim().to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()
  let status = {
    let s = json_str(body, "status", "open").trim().to_owned().to_lower()
    if s == "open" || s == "in_progress" || s == "completed" { s } else { "open" }
  }
  let now = @plugin_kit.now_iso()
  let completed_at = if status == "completed" { now } else { "" }
  let id = next_id("sc")

  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO scene_controls(
      #|  id, incident_id, control_type, title, zone, priority, status,
      #|  owner_id, owner_name, due_at, completed_at, notes, auto_generated, created_by, created_at
      #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, inc.id)
  bind_str(stmt, 3, control_type)
  bind_str(stmt, 4, title)
  bind_str(stmt, 5, zone)
  bind_str(stmt, 6, priority)
  bind_str(stmt, 7, status)
  bind_int(stmt, 8, owner_id)
  bind_str(stmt, 9, owner_name)
  bind_str(stmt, 10, due_at)
  bind_str(stmt, 11, completed_at)
  bind_str(stmt, 12, notes)
  bind_int(stmt, 13, user.userid)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)

  if inc.status == "reported" || inc.status == "triaged" {
    let up = prepare_stmt(
      self.conn,
      "UPDATE incidents SET status = 'controlled', version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, now)
    bind_str(up, 2, inc.id)
    step_and_finalize(up)
  }

  self.append_audit(
    "scene_control",
    id,
    "control.created",
    user,
    "{\"incidentId\":\"\{inc.id}\",\"type\":\"\{control_type}\"}",
  )

  {
    id,
    incident_id: inc.id,
    control_type,
    title,
    zone,
    priority,
    status,
    owner_id,
    owner_name,
    due_at,
    completed_at,
    notes,
    auto_generated: false,
    created_by: user.userid,
    created_at: now,
  }
}

///|
pub fn Store::update_scene_control(
  self : Store,
  control_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> SceneControl raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, control_type, title, zone, priority, status, owner_id, owner_name, due_at, completed_at, notes, auto_generated, created_by, created_at FROM scene_controls WHERE id = ?",
  )
  bind_str(stmt, 1, control_id)
  let found = stmt.step() catch { _ => false }
  if !found {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("现场控制措施不存在")
  }
  let cur : SceneControl = {
    id: col_str(stmt, 0),
    incident_id: col_str(stmt, 1),
    control_type: col_str(stmt, 2),
    title: col_str(stmt, 3),
    zone: col_str(stmt, 4),
    priority: col_str(stmt, 5),
    status: col_str(stmt, 6),
    owner_id: col_int(stmt, 7),
    owner_name: col_str(stmt, 8),
    due_at: col_str(stmt, 9),
    completed_at: col_str(stmt, 10),
    notes: col_str(stmt, 11),
    auto_generated: col_int(stmt, 12) != 0,
    created_by: col_int(stmt, 13),
    created_at: col_str(stmt, 14),
  }
  stmt.finalize() catch { _ => () }

  let inc = self.require_incident_row(cur.incident_id)
  ensure_incident_mutable(inc)

  let next_status = {
    let s = json_str(body, "status", cur.status).trim().to_owned().to_lower()
    if s == "open" || s == "in_progress" || s == "completed" { s } else { cur.status }
  }
  let next_notes = if body.contains("notes") {
    json_str(body, "notes", cur.notes).trim().to_owned()
  } else {
    cur.notes
  }
  let now = @plugin_kit.now_iso()
  let next_completed = if next_status == "completed" {
    if cur.completed_at == "" { now } else { cur.completed_at }
  } else {
    ""
  }

  let up = prepare_stmt(
    self.conn,
    "UPDATE scene_controls SET status = ?, notes = ?, completed_at = ? WHERE id = ?",
  )
  bind_str(up, 1, next_status)
  bind_str(up, 2, next_notes)
  bind_str(up, 3, next_completed)
  bind_str(up, 4, cur.id)
  step_and_finalize(up)

  self.append_audit(
    "scene_control",
    cur.id,
    "control.updated",
    user,
    "{\"status\":\"\{next_status}\"}",
  )

  {
    ..cur,
    status: next_status,
    notes: next_notes,
    completed_at: next_completed,
  }
}

///|
pub fn Store::add_incident_person(
  self : Store,
  incident_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> IncidentPerson raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(incident_id)
  ensure_incident_mutable(inc)

  let can_view = self.can_view_incident_people(inc.id, user)
  if !can_view && !user.is_safety_manager && !user.is_admin {
    raise @plugin_kit.Forbidden(
      "仅授权医疗/人事角色或安全负责人可登记受限人员健康信息",
    )
  }

  let full_name = json_str_any(body, ["fullName", "full_name"], "").trim().to_owned()
  if full_name == "" {
    raise @plugin_kit.BadRequest("PERSON_NAME_REQUIRED", "涉事人员姓名不能为空")
  }
  let person_role = {
    let r = json_str_any(body, ["personRole", "person_role"], "injured").trim().to_owned().to_lower()
    if r == "injured" || r == "witness" || r == "involved" || r == "rescuer" {
      r
    } else {
      "injured"
    }
  }
  let person_userid = json_int_any(body, ["personUserid", "person_userid"], 0)
  let crew_name = json_str_any(body, ["crewName", "crew_name"], inc.crew_name).trim().to_owned()
  let contact_phone = json_str_any(body, ["contactPhone", "contact_phone"], "").trim().to_owned()
  let id_last4 = json_str_any(body, ["idLast4", "id_last4"], "").trim().to_owned()
  let injury_level = normalize_injury_level(
    json_str_any(body, ["injuryLevel", "injury_level"], "none"),
  )
  let body_part = json_str_any(body, ["bodyPart", "body_part"], "").trim().to_owned()
  let medical_notes = json_str_any(body, ["medicalNotes", "medical_notes"], "").trim().to_owned()
  let hospital_name = json_str_any(body, ["hospitalName", "hospital_name"], "").trim().to_owned()
  let lost_workdays = {
    let d = json_int_any(body, ["lostWorkdays", "lost_workdays"], 0)
    if d < 0 { 0 } else { d }
  }
  let id = next_id("ip")
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO incident_people(
      #|  id, incident_id, person_role, person_userid, full_name, crew_name,
      #|  contact_phone, id_last4, injury_level, body_part, medical_notes,
      #|  hospital_name, lost_workdays, created_by, created_at
      #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, inc.id)
  bind_str(stmt, 3, person_role)
  bind_int(stmt, 4, person_userid)
  bind_str(stmt, 5, full_name)
  bind_str(stmt, 6, crew_name)
  bind_str(stmt, 7, contact_phone)
  bind_str(stmt, 8, id_last4)
  bind_str(stmt, 9, injury_level)
  bind_str(stmt, 10, body_part)
  bind_str(stmt, 11, medical_notes)
  bind_str(stmt, 12, hospital_name)
  bind_int(stmt, 13, lost_workdays)
  bind_int(stmt, 14, user.userid)
  bind_str(stmt, 15, now)
  step_and_finalize(stmt)

  // Update recordable flag on incident if injury_level is recordable
  if is_recordable_injury(injury_level) && !inc.recordable {
    let up = prepare_stmt(
      self.conn,
      "UPDATE incidents SET recordable = 1, injury_level = ?, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, injury_level)
    bind_str(up, 2, now)
    bind_str(up, 3, inc.id)
    step_and_finalize(up)
  }

  // Audit log NEVER records plaintext PII
  self.append_audit(
    "incident_people",
    id,
    "people.recorded",
    user,
    "{\"incidentId\":\"\{inc.id}\",\"role\":\"\{person_role}\",\"injuryLevel\":\"\{injury_level}\"}",
  )

  {
    id,
    incident_id: inc.id,
    person_role,
    person_userid,
    full_name,
    crew_name,
    contact_phone,
    id_last4,
    injury_level,
    body_part,
    medical_notes,
    hospital_name,
    lost_workdays,
    masked: !can_view,
    created_by: user.userid,
    created_at: now,
  }
}

///|
pub fn Store::grant_people_acl(
  self : Store,
  incident_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> PeopleAclEntry raise @plugin_kit.ApiFail {
  if !user.is_safety_manager && !user.is_admin && !user.is_medical_hr {
    raise @plugin_kit.Forbidden("仅安全负责人、管理员或医疗人事负责人可授予隐私查看权限")
  }
  let target_inc = if incident_id == "*" {
    "*"
  } else {
    let inc = self.require_incident_row(incident_id)
    inc.id
  }
  let target_uid = json_int_any(body, ["userid", "userId"], 0)
  if target_uid <= 0 {
    raise @plugin_kit.BadRequest("USERID_REQUIRED", "请选择被授权人员")
  }
  let user_name = json_str_any(body, ["userName", "user_name"], "成员#\{target_uid}").trim().to_owned()
  let role_scope = {
    let r = json_str_any(body, ["roleScope", "role_scope"], "medical").trim().to_owned().to_lower()
    if r == "medical" || r == "hr" || r == "safety_lead" { r } else { "medical" }
  }
  let reason = json_str(body, "reason", "").trim().to_owned()
  if reason == "" {
    raise @plugin_kit.BadRequest("ACL_REASON_REQUIRED", "授予隐私访问权限必须填写授权事由")
  }
  let id = next_id("acl")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO incident_people_acl(id, incident_id, userid, user_name, role_scope, granted_by, granted_by_name, reason, created_at)
      #|VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
      #|ON CONFLICT(incident_id, userid) DO UPDATE SET
      #|  user_name = excluded.user_name,
      #|  role_scope = excluded.role_scope,
      #|  granted_by = excluded.granted_by,
      #|  granted_by_name = excluded.granted_by_name,
      #|  reason = excluded.reason
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, target_inc)
  bind_int(stmt, 3, target_uid)
  bind_str(stmt, 4, user_name)
  bind_str(stmt, 5, role_scope)
  bind_int(stmt, 6, user.userid)
  bind_str(stmt, 7, user.nickname)
  bind_str(stmt, 8, reason)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)

  self.append_audit(
    "incident_people_acl",
    target_inc,
    "people_acl.granted",
    user,
    "{\"targetUserid\":\{target_uid},\"scope\":\"\{role_scope}\"}",
  )

  {
    id,
    incident_id: target_inc,
    userid: target_uid,
    user_name,
    role_scope,
    granted_by: user.userid,
    granted_by_name: user.nickname,
    reason,
    created_at: now,
  }
}

///|
pub fn Store::add_evidence(
  self : Store,
  incident_id : String,
  evidence_type : String,
  title : String,
  description : String,
  file_name : String,
  file_ext : String,
  mime_type : String,
  file_size : Int32,
  stored_path : String,
  sha256 : String,
  device_seq : String,
  captured_at : String,
  location_note : String,
  user : AuthUser,
) -> (Evidence, Bool) raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(incident_id)
  ensure_incident_mutable(inc)

  let seq = device_seq.trim().to_owned()
  if seq != "" {
    let chk = prepare_stmt(
      self.conn,
      "SELECT id, incident_id, evidence_type, title, description, file_name, file_ext, mime_type, file_size, stored_path, sha256, device_seq, captured_at, location_note, uploaded_by, uploaded_by_name, created_at FROM evidence WHERE incident_id = ? AND device_seq = ? LIMIT 1",
    )
    bind_str(chk, 1, inc.id)
    bind_str(chk, 2, seq)
    if (chk.step() catch { _ => false }) {
      let existing : Evidence = {
        id: col_str(chk, 0),
        incident_id: col_str(chk, 1),
        evidence_type: col_str(chk, 2),
        title: col_str(chk, 3),
        description: col_str(chk, 4),
        file_name: col_str(chk, 5),
        file_ext: col_str(chk, 6),
        mime_type: col_str(chk, 7),
        file_size: col_int(chk, 8),
        stored_path: col_str(chk, 9),
        sha256: col_str(chk, 10),
        device_seq: col_str(chk, 11),
        captured_at: col_str(chk, 12),
        location_note: col_str(chk, 13),
        uploaded_by: col_int(chk, 14),
        uploaded_by_name: col_str(chk, 15),
        created_at: col_str(chk, 16),
      }
      chk.finalize() catch { _ => () }
      return (existing, true)
    }
    chk.finalize() catch { _ => () }
  }

  let id = next_id("ev")
  let now = @plugin_kit.now_iso()
  let safe_type = {
    let t = evidence_type.trim().to_owned().to_lower()
    if t == "photo" ||
      t == "video" ||
      t == "document" ||
      t == "sketch" ||
      t == "witness_statement" ||
      t == "measurement" {
      t
    } else {
      "photo"
    }
  }
  let safe_title = if title.trim().to_owned() == "" {
    file_name
  } else {
    title.trim().to_owned()
  }
  let safe_captured = if captured_at.trim().to_owned() == "" {
    now
  } else {
    captured_at.trim().to_owned()
  }

  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO evidence(
      #|  id, incident_id, evidence_type, title, description, file_name, file_ext,
      #|  mime_type, file_size, stored_path, sha256, device_seq, captured_at,
      #|  location_note, uploaded_by, uploaded_by_name, created_at
      #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, inc.id)
  bind_str(stmt, 3, safe_type)
  bind_str(stmt, 4, safe_title)
  bind_str(stmt, 5, description.trim().to_owned())
  bind_str(stmt, 6, file_name)
  bind_str(stmt, 7, file_ext)
  bind_str(stmt, 8, mime_type)
  bind_int(stmt, 9, file_size)
  bind_str(stmt, 10, stored_path)
  bind_str(stmt, 11, sha256)
  bind_str(stmt, 12, seq)
  bind_str(stmt, 13, safe_captured)
  bind_str(stmt, 14, location_note.trim().to_owned())
  bind_int(stmt, 15, user.userid)
  bind_str(stmt, 16, user.nickname)
  bind_str(stmt, 17, now)
  step_and_finalize(stmt)

  self.append_audit(
    "evidence",
    id,
    "evidence.uploaded",
    user,
    "{\"incidentId\":\"\{inc.id}\",\"fileName\":\"\{file_name}\"}",
  )

  (
    {
      id,
      incident_id: inc.id,
      evidence_type: safe_type,
      title: safe_title,
      description: description.trim().to_owned(),
      file_name,
      file_ext,
      mime_type,
      file_size,
      stored_path,
      sha256,
      device_seq: seq,
      captured_at: safe_captured,
      location_note: location_note.trim().to_owned(),
      uploaded_by: user.userid,
      uploaded_by_name: user.nickname,
      created_at: now,
    },
    false,
  )
}

///|
pub fn Store::get_evidence_by_id(
  self : Store,
  id : String,
) -> Evidence? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, evidence_type, title, description, file_name, file_ext, mime_type, file_size, stored_path, sha256, device_seq, captured_at, location_note, uploaded_by, uploaded_by_name, created_at FROM evidence WHERE id = ?",
  )
  bind_str(stmt, 1, id)
  let mut out : Evidence? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      evidence_type: col_str(stmt, 2),
      title: col_str(stmt, 3),
      description: col_str(stmt, 4),
      file_name: col_str(stmt, 5),
      file_ext: col_str(stmt, 6),
      mime_type: col_str(stmt, 7),
      file_size: col_int(stmt, 8),
      stored_path: col_str(stmt, 9),
      sha256: col_str(stmt, 10),
      device_seq: col_str(stmt, 11),
      captured_at: col_str(stmt, 12),
      location_note: col_str(stmt, 13),
      uploaded_by: col_int(stmt, 14),
      uploaded_by_name: col_str(stmt, 15),
      created_at: col_str(stmt, 16),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::save_investigation(
  self : Store,
  incident_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> (Investigation, Array[RootCause]) raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(incident_id)
  ensure_incident_mutable(inc)

  // Parse root causes if supplied and validate non-compliance-only guard
  let parsed_causes : Array[(String, String, String, String)] = []
  let has_causes_field = body.contains("rootCauses") || body.contains("root_causes")
  if has_causes_field {
    let raw_arr = match body.get("rootCauses") {
      Some(v) => Some(v)
      None => body.get("root_causes")
    }
    if raw_arr is Some(Array(items)) {
      let check_pairs : Array[(String, String)] = []
      for it in items {
        if it is Object(cm) {
          let desc = json_str(cm, "description", "").trim().to_owned()
          if desc == "" {
            continue
          }
          let cat = normalize_cause_category(
            json_str_any(cm, ["causeCategory", "cause_category"], "root"),
          )
          let code = normalize_factor_code(
            json_str_any(cm, ["factorCode", "factor_code"], "procedure_gap"),
          )
          let ev_ref = json_str_any(cm, ["evidenceRef", "evidence_ref"], "").trim().to_owned()
          check_pairs.push((cat, code))
          parsed_causes.push((cat, code, desc, ev_ref))
        }
      }
      validate_root_causes_not_solely_non_compliance(check_pairs)
    }
  }

  let now = @plugin_kit.now_iso()
  let lead_id = json_int_any(body, ["leadId", "lead_id"], user.userid)
  let lead_name = {
    let n = json_str_any(body, ["leadName", "lead_name"], "").trim().to_owned()
    if n == "" { user.nickname } else { n }
  }
  let methodology = {
    let m = json_str(body, "methodology", "combined").trim().to_owned().to_lower()
    if m == "five_why" || m == "barrier_analysis" || m == "combined" { m } else { "combined" }
  }
  let team_members_json = match body.get("teamMembers") {
    Some(Array(a)) => Json::array(a).stringify()
    _ => "[]"
  }
  let timeline_json = match body.get("timeline") {
    Some(Array(a)) => Json::array(a).stringify()
    _ => "[]"
  }
  let five_why_json = match body.get("fiveWhy") {
    Some(Array(a)) => Json::array(a).stringify()
    _ => "[]"
  }
  let barriers_json = match body.get("barriers") {
    Some(Array(a)) => Json::array(a).stringify()
    _ => "[]"
  }
  let witness_summary = json_str_any(body, ["witnessSummary", "witness_summary"], "").trim().to_owned()
  let findings_summary = json_str_any(body, ["findingsSummary", "findings_summary"], "").trim().to_owned()
  let inv_status = {
    let s = json_str(body, "status", "in_progress").trim().to_owned().to_lower()
    if s == "draft" || s == "in_progress" || s == "completed" { s } else { "in_progress" }
  }

  // Upsert investigation
  let chk = prepare_stmt(
    self.conn,
    "SELECT id, version, created_at FROM investigations WHERE incident_id = ?",
  )
  bind_str(chk, 1, inc.id)
  let mut inv_id = ""
  let mut inv_ver : Int32 = 1
  let mut inv_created = now
  if (chk.step() catch { _ => false }) {
    inv_id = col_str(chk, 0)
    inv_ver = col_int(chk, 1) + 1
    inv_created = col_str(chk, 2)
  }
  chk.finalize() catch { _ => () }

  if inv_id == "" {
    inv_id = next_id("inv")
    let ins = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO investigations(
        #|  id, incident_id, lead_id, lead_name, team_members_json, methodology,
        #|  timeline_json, five_why_json, barriers_json, witness_summary, findings_summary,
        #|  status, version, updated_by, updated_at, created_at
        #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      ),
    )
    bind_str(ins, 1, inv_id)
    bind_str(ins, 2, inc.id)
    bind_int(ins, 3, lead_id)
    bind_str(ins, 4, lead_name)
    bind_str(ins, 5, team_members_json)
    bind_str(ins, 6, methodology)
    bind_str(ins, 7, timeline_json)
    bind_str(ins, 8, five_why_json)
    bind_str(ins, 9, barriers_json)
    bind_str(ins, 10, witness_summary)
    bind_str(ins, 11, findings_summary)
    bind_str(ins, 12, inv_status)
    bind_int(ins, 13, user.userid)
    bind_str(ins, 14, now)
    bind_str(ins, 15, now)
    step_and_finalize(ins)
  } else {
    let up = prepare_stmt(
      self.conn,
      (
        #|UPDATE investigations SET
        #|  lead_id = ?, lead_name = ?, team_members_json = ?, methodology = ?,
        #|  timeline_json = ?, five_why_json = ?, barriers_json = ?,
        #|  witness_summary = ?, findings_summary = ?, status = ?,
        #|  version = ?, updated_by = ?, updated_at = ?
        #|WHERE id = ?
      ),
    )
    bind_int(up, 1, lead_id)
    bind_str(up, 2, lead_name)
    bind_str(up, 3, team_members_json)
    bind_str(up, 4, methodology)
    bind_str(up, 5, timeline_json)
    bind_str(up, 6, five_why_json)
    bind_str(up, 7, barriers_json)
    bind_str(up, 8, witness_summary)
    bind_str(up, 9, findings_summary)
    bind_str(up, 10, inv_status)
    bind_int(up, 11, inv_ver)
    bind_int(up, 12, user.userid)
    bind_str(up, 13, now)
    bind_str(up, 14, inv_id)
    step_and_finalize(up)
  }

  if has_causes_field {
    let del = prepare_stmt(
      self.conn,
      "DELETE FROM root_causes WHERE incident_id = ?",
    )
    bind_str(del, 1, inc.id)
    step_and_finalize(del)

    for c in parsed_causes {
      let (cat, code, desc, ev_ref) = c
      let ins_c = prepare_stmt(
        self.conn,
        "INSERT INTO root_causes(id, incident_id, investigation_id, cause_category, factor_code, description, evidence_ref, created_by, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ins_c, 1, next_id("rc"))
      bind_str(ins_c, 2, inc.id)
      bind_str(ins_c, 3, inv_id)
      bind_str(ins_c, 4, cat)
      bind_str(ins_c, 5, code)
      bind_str(ins_c, 6, desc)
      bind_str(ins_c, 7, ev_ref)
      bind_int(ins_c, 8, user.userid)
      bind_str(ins_c, 9, now)
      step_and_finalize(ins_c)
    }
  }

  if inc.status == "reported" || inc.status == "triaged" || inc.status == "controlled" {
    let up_inc = prepare_stmt(
      self.conn,
      "UPDATE incidents SET status = 'investigating', version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up_inc, 1, now)
    bind_str(up_inc, 2, inc.id)
    step_and_finalize(up_inc)
  }

  self.append_audit(
    "investigation",
    inv_id,
    "investigation.saved",
    user,
    "{\"incidentId\":\"\{inc.id}\",\"status\":\"\{inv_status}\",\"rootCauses\":\{parsed_causes.length()}}",
  )

  let inv : Investigation = {
    id: inv_id,
    incident_id: inc.id,
    lead_id,
    lead_name,
    team_members_json,
    methodology,
    timeline_json,
    five_why_json,
    barriers_json,
    witness_summary,
    findings_summary,
    status: inv_status,
    version: inv_ver,
    updated_by: user.userid,
    updated_at: now,
    created_at: inv_created,
  }
  let causes = self.list_root_causes_for_incident(inc.id)
  (inv, causes)
}

///|
pub fn Store::add_corrective_action(
  self : Store,
  incident_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> CorrectiveAction raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(incident_id)
  ensure_incident_mutable(inc)

  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("ACTION_TITLE_REQUIRED", "整改措施标题不能为空")
  }
  let criteria = json_str_any(
    body,
    ["verificationCriteria", "verification_criteria"],
    "",
  ).trim().to_owned()
  if criteria == "" {
    raise @plugin_kit.BadRequest("CRITERIA_REQUIRED", "必须设定整改验证标准")
  }
  let due_date = json_str_any(body, ["dueDate", "due_date"], "").trim().to_owned()
  if due_date == "" {
    raise @plugin_kit.BadRequest("DUE_DATE_REQUIRED", "必须设定整改截止日期")
  }
  let hierarchy_type = normalize_hierarchy_type(
    json_str_any(body, ["hierarchyType", "hierarchy_type"], "engineering"),
  )
  let description = json_str(body, "description", "").trim().to_owned()
  let owner_id = json_int_any(body, ["ownerId", "owner_id"], user.userid)
  let owner_name = {
    let n = json_str_any(body, ["ownerName", "owner_name"], "").trim().to_owned()
    if n == "" { user.nickname } else { n }
  }
  let evidence_note = json_str_any(body, ["evidenceNote", "evidence_note"], "").trim().to_owned()

  // Generate action_no
  let cnt_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM corrective_actions WHERE incident_id = ?",
  )
  bind_str(cnt_stmt, 1, inc.id)
  let mut cnt = 0
  if (cnt_stmt.step() catch { _ => false }) {
    cnt = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }
  let seq = cnt + 1
  let seq_str = if seq < 10 { "0\{seq}" } else { "\{seq}" }
  let action_no = "CA-\{inc.incident_no}-\{seq_str}"

  let id = next_id("ca")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO corrective_actions(
      #|  id, incident_id, action_no, hierarchy_type, title, description,
      #|  verification_criteria, owner_id, owner_name, due_date, status,
      #|  reopen_count, evidence_note, completed_at, created_by, created_by_name, created_at, updated_at
      #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 0, ?, '', ?, ?, ?, ?)
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, inc.id)
  bind_str(stmt, 3, action_no)
  bind_str(stmt, 4, hierarchy_type)
  bind_str(stmt, 5, title)
  bind_str(stmt, 6, description)
  bind_str(stmt, 7, criteria)
  bind_int(stmt, 8, owner_id)
  bind_str(stmt, 9, owner_name)
  bind_str(stmt, 10, due_date)
  bind_str(stmt, 11, evidence_note)
  bind_int(stmt, 12, user.userid)
  bind_str(stmt, 13, user.nickname)
  bind_str(stmt, 14, now)
  bind_str(stmt, 15, now)
  step_and_finalize(stmt)

  if inc.status != "actions_open" && inc.status != "reopened" {
    let up = prepare_stmt(
      self.conn,
      "UPDATE incidents SET status = 'actions_open', version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, now)
    bind_str(up, 2, inc.id)
    step_and_finalize(up)
  }

  self.append_audit(
    "action",
    id,
    "action.created",
    user,
    "{\"incidentId\":\"\{inc.id}\",\"hierarchy\":\"\{hierarchy_type}\",\"dueDate\":\"\{due_date}\"}",
  )

  {
    id,
    incident_id: inc.id,
    incident_no: inc.incident_no,
    action_no,
    hierarchy_type,
    title,
    description,
    verification_criteria: criteria,
    owner_id,
    owner_name,
    due_date,
    status: "open",
    reopen_count: 0,
    evidence_note,
    completed_at: "",
    created_by: user.userid,
    created_by_name: user.nickname,
    created_at: now,
    updated_at: now,
    verifications: [],
  }
}

///|
pub fn Store::verify_action(
  self : Store,
  action_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> (CorrectiveAction, Verification, Incident) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, action_no, hierarchy_type, title, description, verification_criteria, owner_id, owner_name, due_date, status, reopen_count, evidence_note, completed_at, created_by, created_by_name, created_at, updated_at FROM corrective_actions WHERE id = ?",
  )
  bind_str(stmt, 1, action_id)
  if !(stmt.step() catch { _ => false }) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("整改措施不存在")
  }
  let inc_id = col_str(stmt, 1)
  let action_no = col_str(stmt, 2)
  let hierarchy_type = col_str(stmt, 3)
  let title = col_str(stmt, 4)
  let description = col_str(stmt, 5)
  let criteria = col_str(stmt, 6)
  let owner_id = col_int(stmt, 7)
  let owner_name = col_str(stmt, 8)
  let due_date = col_str(stmt, 9)
  let cur_reopen = col_int(stmt, 11)
  let evidence_note = col_str(stmt, 12)
  let created_by = col_int(stmt, 14)
  let created_by_name = col_str(stmt, 15)
  let created_at = col_str(stmt, 16)
  stmt.finalize() catch { _ => () }

  let inc = self.require_incident_row(inc_id)
  ensure_incident_mutable(inc)

  let result = normalize_verification_result(json_str(body, "result", ""))
  if result == "" {
    raise @plugin_kit.BadRequest(
      "VERIFICATION_RESULT_INVALID",
      "验证结论必须为 pass（通过）、fail（失败）或 waived（豁免）",
    )
  }
  let reason = json_str(body, "reason", "").trim().to_owned()
  if reason == "" {
    raise @plugin_kit.BadRequest(
      "VERIFICATION_REASON_REQUIRED",
      "无论验证通过、失败或豁免，均必须填写验证依据与理由",
    )
  }
  if result == "waived" && !user.is_safety_manager && !user.is_admin {
    raise @plugin_kit.Forbidden("仅安全负责人或管理员可批准整改豁免（waived）")
  }
  let evidence_ref = json_str_any(body, ["evidenceRef", "evidence_ref"], "").trim().to_owned()

  let now = @plugin_kit.now_iso()
  let ver_id = next_id("ver")
  let ins_v = prepare_stmt(
    self.conn,
    "INSERT INTO verifications(id, action_id, incident_id, result, reason, evidence_ref, verifier_id, verifier_name, verified_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins_v, 1, ver_id)
  bind_str(ins_v, 2, action_id)
  bind_str(ins_v, 3, inc.id)
  bind_str(ins_v, 4, result)
  bind_str(ins_v, 5, reason)
  bind_str(ins_v, 6, evidence_ref)
  bind_int(ins_v, 7, user.userid)
  bind_str(ins_v, 8, user.nickname)
  bind_str(ins_v, 9, now)
  step_and_finalize(ins_v)

  // Compute next action status & reopen count
  let (next_act_status, next_reopen, next_completed) = match result {
    "pass" => ("verified", cur_reopen, now)
    "waived" => ("waived", cur_reopen, now)
    _ => ("reopened", cur_reopen + 1, "")
  }
  let up_act = prepare_stmt(
    self.conn,
    "UPDATE corrective_actions SET status = ?, reopen_count = ?, completed_at = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(up_act, 1, next_act_status)
  bind_int(up_act, 2, next_reopen)
  bind_str(up_act, 3, next_completed)
  bind_str(up_act, 4, now)
  bind_str(up_act, 5, action_id)
  step_and_finalize(up_act)

  // Update incident status:
  // - On verification FAIL -> automatically reopen incident!
  // - On pass/waived -> if all actions are now verified/waived, move to 'verifying' ready for independent close.
  if result == "fail" {
    let up_inc = prepare_stmt(
      self.conn,
      "UPDATE incidents SET status = 'reopened', version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up_inc, 1, now)
    bind_str(up_inc, 2, inc.id)
    step_and_finalize(up_inc)
    self.append_audit(
      "action",
      action_id,
      "verification.failed_auto_reopen",
      user,
      "{\"incidentId\":\"\{inc.id}\",\"reopenCount\":\{next_reopen}}",
    )
  } else {
    let chk_open = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM corrective_actions WHERE incident_id = ? AND status NOT IN ('verified','waived')",
    )
    bind_str(chk_open, 1, inc.id)
    let mut remaining = 0
    if (chk_open.step() catch { _ => false }) {
      remaining = col_int(chk_open, 0)
    }
    chk_open.finalize() catch { _ => () }
    let target_inc_status = if remaining == 0 { "verifying" } else { "actions_open" }
    let up_inc = prepare_stmt(
      self.conn,
      "UPDATE incidents SET status = ?, version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up_inc, 1, target_inc_status)
    bind_str(up_inc, 2, now)
    bind_str(up_inc, 3, inc.id)
    step_and_finalize(up_inc)
    self.append_audit(
      "action",
      action_id,
      "verification.recorded",
      user,
      "{\"incidentId\":\"\{inc.id}\",\"result\":\"\{result}\"}",
    )
  }

  let ver : Verification = {
    id: ver_id,
    action_id,
    incident_id: inc.id,
    result,
    reason,
    evidence_ref,
    verifier_id: user.userid,
    verifier_name: user.nickname,
    verified_at: now,
  }
  let all_vers = self.list_verifications_for_action(action_id)
  let updated_act : CorrectiveAction = {
    id: action_id,
    incident_id: inc.id,
    incident_no: inc.incident_no,
    action_no,
    hierarchy_type,
    title,
    description,
    verification_criteria: criteria,
    owner_id,
    owner_name,
    due_date,
    status: next_act_status,
    reopen_count: next_reopen,
    evidence_note,
    completed_at: next_completed,
    created_by,
    created_by_name,
    created_at,
    updated_at: now,
    verifications: all_vers,
  }
  (updated_act, ver, self.require_incident_row(inc.id))
}

///|
pub fn Store::close_incident(
  self : Store,
  incident_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Incident raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(incident_id)
  if inc.status == "closed" {
    raise @plugin_kit.Conflict("ALREADY_CLOSED", "该安全事件已处于关闭状态")
  }
  check_expected_version(inc, body)

  // Mandatory PRD invariant: Independent reviewer (reporter CANNOT self-close!)
  if inc.reporter_id > 0 && inc.reporter_id == user.userid {
    raise @plugin_kit.Forbidden(
      "发起人不能自审关闭安全事件，必须由不同于发起人的安全复核人执行关闭",
    )
  }

  // Mandatory PRD invariant: Every corrective action must have a verified/waived conclusion before close
  let chk = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM corrective_actions WHERE incident_id = ? AND status NOT IN ('verified','waived')",
  )
  bind_str(chk, 1, inc.id)
  let mut unverified = 0
  if (chk.step() catch { _ => false }) {
    unverified = col_int(chk, 0)
  }
  chk.finalize() catch { _ => () }
  if unverified > 0 {
    raise @plugin_kit.Conflict(
      "ACTIONS_UNVERIFIED",
      "尚有 \{unverified} 项整改措施未完成验证（通过或豁免），不可关闭事件",
    )
  }

  let close_note = json_str_any(body, ["closeNote", "close_note", "reason"], "").trim().to_owned()
  if close_note == "" {
    raise @plugin_kit.BadRequest("CLOSE_NOTE_REQUIRED", "关闭复核意见不能为空")
  }
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "UPDATE incidents SET status = 'closed', closed_at = ?, closed_by = ?, closed_by_name = ?, close_note = ?, version = version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(up, 1, now)
  bind_int(up, 2, user.userid)
  bind_str(up, 3, user.nickname)
  bind_str(up, 4, close_note)
  bind_str(up, 5, now)
  bind_str(up, 6, inc.id)
  step_and_finalize(up)

  self.append_audit(
    "incident",
    inc.id,
    "incident.closed",
    user,
    "{\"reporterId\":\{inc.reporter_id},\"closedBy\":\{user.userid}}",
  )
  self.require_incident_row(inc.id)
}

///|
pub fn Store::reopen_incident(
  self : Store,
  incident_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Incident raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(incident_id)
  let reason = json_str(body, "reason", "").trim().to_owned()
  if reason == "" {
    raise @plugin_kit.BadRequest("REOPEN_REASON_REQUIRED", "重开安全事件必须填写原因")
  }
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "UPDATE incidents SET status = 'reopened', version = version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(up, 1, now)
  bind_str(up, 2, inc.id)
  step_and_finalize(up)

  self.append_audit(
    "incident",
    inc.id,
    "incident.reopened",
    user,
    "{\"fromStatus\":\"\{inc.status}\",\"reason\":\"\{reason}\"}",
  )
  self.require_incident_row(inc.id)
}

///|
pub fn Store::add_incident_addendum(
  self : Store,
  incident_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> IncidentAddendum raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(incident_id)
  let reason = json_str(body, "reason", "").trim().to_owned()
  let content = json_str(body, "content", "").trim().to_owned()
  if reason == "" || content == "" {
    raise @plugin_kit.BadRequest(
      "ADDENDUM_FIELDS_REQUIRED",
      "追加补充版本必须填写补充原因和补充说明内容",
    )
  }
  let stmt_v = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 1) FROM incident_addenda WHERE incident_id = ?",
  )
  bind_str(stmt_v, 1, inc.id)
  let mut max_v : Int32 = 1
  if (stmt_v.step() catch { _ => false }) {
    max_v = col_int(stmt_v, 0)
  }
  stmt_v.finalize() catch { _ => () }
  let next_v = max_v + 1
  let id = next_id("add")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO incident_addenda(id, incident_id, version_no, reason, content, author_id, author_name, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, inc.id)
  bind_int(ins, 3, next_v)
  bind_str(ins, 4, reason)
  bind_str(ins, 5, content)
  bind_int(ins, 6, user.userid)
  bind_str(ins, 7, user.nickname)
  bind_str(ins, 8, now)
  step_and_finalize(ins)

  self.append_audit(
    "incident",
    inc.id,
    "incident.addendum_appended",
    user,
    "{\"versionNo\":\{next_v}}",
  )

  {
    id,
    incident_id: inc.id,
    version_no: next_v,
    reason,
    content,
    author_id: user.userid,
    author_name: user.nickname,
    created_at: now,
  }
}

///|
pub fn Store::create_regulatory_packet(
  self : Store,
  incident_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> RegulatoryPacket raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(incident_id)
  let jurisdiction = {
    let j = json_str(body, "jurisdiction", "市应急管理局 / 住建质安站").trim().to_owned()
    if j == "" { "市应急管理局 / 住建质安站" } else { j }
  }
  let report_type = {
    let rt = json_str_any(body, ["reportType", "report_type"], "internal_brief").trim().to_owned().to_lower()
    if rt == "internal_brief" ||
      rt == "work_safety_authority" ||
      rt == "environmental_agency" ||
      rt == "insurance_notice" {
      rt
    } else {
      "internal_brief"
    }
  }
  let status = {
    let s = json_str(body, "status", "draft").trim().to_owned().to_lower()
    if s == "draft" || s == "ready" || s == "submitted" { s } else { "draft" }
  }

  let causes = self.list_root_causes_for_incident(inc.id)
  let actions = self.list_actions_for_incident(inc.id, inc.incident_no)
  let evs = self.list_evidence_for_incident(inc.id)
  let mut verified_cnt = 0
  for a in actions {
    if a.status == "verified" || a.status == "waived" {
      verified_cnt = verified_cnt + 1
    }
  }

  // Strictly anonymized summary & facts snapshot (NO injured person names/phones!)
  let summary = {
    let custom = json_str_any(body, ["anonymizedSummary", "anonymized_summary"], "").trim().to_owned()
    if custom != "" {
      custom
    } else {
      "\{inc.project_name} 安全事件（\{inc.incident_no}，类型：\{inc.incident_type}，等级：\{inc.severity}）：涉事 \{inc.people_count} 人（个人信息已按最小权限脱敏隐藏），已记录根因 \{causes.length()} 项、整改 \{verified_cnt}/\{actions.length()} 项闭环，供人工复核后报送。"
    }
  }

  let facts : Map[String, Json] = Map([])
  facts["incidentNo"] = Json::string(inc.incident_no)
  facts["project"] = Json::string(inc.project_name)
  facts["crewName"] = Json::string(inc.crew_name)
  facts["incidentType"] = Json::string(inc.incident_type)
  facts["severity"] = Json::string(inc.severity)
  facts["status"] = Json::string(inc.status)
  facts["location"] = Json::string(inc.location)
  facts["occurredAt"] = Json::string(inc.occurred_at)
  facts["peopleCount"] = Json::number(inc.people_count.to_double())
  facts["injuryLevel"] = Json::string(inc.injury_level)
  facts["rootCauseCount"] = Json::number(causes.length().to_double())
  facts["verifiedActions"] = Json::number(verified_cnt.to_double())
  facts["totalActions"] = Json::number(actions.length().to_double())
  let facts_json = Json::object(facts).stringify()

  let manifest : Array[Json] = []
  for e in evs {
    let em : Map[String, Json] = Map([])
    em["id"] = Json::string(e.id)
    em["title"] = Json::string(e.title)
    em["fileName"] = Json::string(e.file_name)
    em["sha256"] = Json::string(e.sha256)
    manifest.push(Json::object(em))
  }
  let manifest_json = Json::array(manifest).stringify()

  let id = next_id("rp")
  let packet_no = "RP-\{inc.incident_no}-\{@plugin_kit.now_sec() % 1000L}"
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO regulatory_packets(
      #|  id, incident_id, packet_no, jurisdiction, report_type, status,
      #|  anonymized_summary, facts_snapshot_json, evidence_manifest_json,
      #|  prepared_by, prepared_by_name, reviewed_by, reviewed_by_name, generated_at, updated_at
      #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)
    ),
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, inc.id)
  bind_str(ins, 3, packet_no)
  bind_str(ins, 4, jurisdiction)
  bind_str(ins, 5, report_type)
  bind_str(ins, 6, status)
  bind_str(ins, 7, summary)
  bind_str(ins, 8, facts_json)
  bind_str(ins, 9, manifest_json)
  bind_int(ins, 10, user.userid)
  bind_str(ins, 11, user.nickname)
  bind_str(ins, 12, now)
  bind_str(ins, 13, now)
  step_and_finalize(ins)

  self.append_audit(
    "regulatory_packet",
    id,
    "regulatory_packet.generated",
    user,
    "{\"incidentId\":\"\{inc.id}\",\"packetNo\":\"\{packet_no}\"}",
  )

  {
    id,
    incident_id: inc.id,
    incident_no: inc.incident_no,
    packet_no,
    jurisdiction,
    report_type,
    status,
    anonymized_summary: summary,
    facts_snapshot_json: facts_json,
    evidence_manifest_json: manifest_json,
    prepared_by: user.userid,
    prepared_by_name: user.nickname,
    reviewed_by: 0,
    reviewed_by_name: "",
    generated_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::get_regulatory_packet(
  self : Store,
  id : String,
) -> RegulatoryPacket? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  r.id, r.incident_id, i.incident_no, r.packet_no, r.jurisdiction,
      #|  r.report_type, r.status, r.anonymized_summary, r.facts_snapshot_json,
      #|  r.evidence_manifest_json, r.prepared_by, r.prepared_by_name,
      #|  r.reviewed_by, r.reviewed_by_name, r.generated_at, r.updated_at
      #|FROM regulatory_packets r
      #|JOIN incidents i ON i.id = r.incident_id
      #|WHERE r.id = ? OR r.packet_no = ? LIMIT 1
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, id)
  let mut out : RegulatoryPacket? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      incident_no: col_str(stmt, 2),
      packet_no: col_str(stmt, 3),
      jurisdiction: col_str(stmt, 4),
      report_type: col_str(stmt, 5),
      status: col_str(stmt, 6),
      anonymized_summary: col_str(stmt, 7),
      facts_snapshot_json: col_str(stmt, 8),
      evidence_manifest_json: col_str(stmt, 9),
      prepared_by: col_int(stmt, 10),
      prepared_by_name: col_str(stmt, 11),
      reviewed_by: col_int(stmt, 12),
      reviewed_by_name: col_str(stmt, 13),
      generated_at: col_str(stmt, 14),
      updated_at: col_str(stmt, 15),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_regulatory_packets(
  self : Store,
  incident_id : String,
) -> Array[RegulatoryPacket] raise @plugin_kit.ApiFail {
  let iid = incident_id.trim().to_owned()
  let sql = if iid != "" && iid != "all" {
    "SELECT r.id, r.incident_id, i.incident_no, r.packet_no, r.jurisdiction, r.report_type, r.status, r.anonymized_summary, r.facts_snapshot_json, r.evidence_manifest_json, r.prepared_by, r.prepared_by_name, r.reviewed_by, r.reviewed_by_name, r.generated_at, r.updated_at FROM regulatory_packets r JOIN incidents i ON i.id = r.incident_id WHERE r.incident_id = ? ORDER BY r.generated_at DESC"
  } else {
    "SELECT r.id, r.incident_id, i.incident_no, r.packet_no, r.jurisdiction, r.report_type, r.status, r.anonymized_summary, r.facts_snapshot_json, r.evidence_manifest_json, r.prepared_by, r.prepared_by_name, r.reviewed_by, r.reviewed_by_name, r.generated_at, r.updated_at FROM regulatory_packets r JOIN incidents i ON i.id = r.incident_id ORDER BY r.generated_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if iid != "" && iid != "all" {
    bind_str(stmt, 1, iid)
  }
  let out : Array[RegulatoryPacket] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      incident_no: col_str(stmt, 2),
      packet_no: col_str(stmt, 3),
      jurisdiction: col_str(stmt, 4),
      report_type: col_str(stmt, 5),
      status: col_str(stmt, 6),
      anonymized_summary: col_str(stmt, 7),
      facts_snapshot_json: col_str(stmt, 8),
      evidence_manifest_json: col_str(stmt, 9),
      prepared_by: col_int(stmt, 10),
      prepared_by_name: col_str(stmt, 11),
      reviewed_by: col_int(stmt, 12),
      reviewed_by_name: col_str(stmt, 13),
      generated_at: col_str(stmt, 14),
      updated_at: col_str(stmt, 15),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_people_for_incident(
  self : Store,
  incident_id : String,
  can_view_pii : Bool,
) -> Array[IncidentPerson] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, person_role, person_userid, full_name, crew_name, contact_phone, id_last4, injury_level, body_part, medical_notes, hospital_name, lost_workdays, created_by, created_at FROM incident_people WHERE incident_id = ? ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, incident_id)
  let out : Array[IncidentPerson] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      person_role: col_str(stmt, 2),
      person_userid: col_int(stmt, 3),
      full_name: col_str(stmt, 4),
      crew_name: col_str(stmt, 5),
      contact_phone: col_str(stmt, 6),
      id_last4: col_str(stmt, 7),
      injury_level: col_str(stmt, 8),
      body_part: col_str(stmt, 9),
      medical_notes: col_str(stmt, 10),
      hospital_name: col_str(stmt, 11),
      lost_workdays: col_int(stmt, 12),
      masked: !can_view_pii,
      created_by: col_int(stmt, 13),
      created_at: col_str(stmt, 14),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_people_acl(
  self : Store,
  incident_id : String,
) -> Array[PeopleAclEntry] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, userid, user_name, role_scope, granted_by, granted_by_name, reason, created_at FROM incident_people_acl WHERE incident_id = ? OR incident_id = '*' ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, incident_id)
  let out : Array[PeopleAclEntry] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      userid: col_int(stmt, 2),
      user_name: col_str(stmt, 3),
      role_scope: col_str(stmt, 4),
      granted_by: col_int(stmt, 5),
      granted_by_name: col_str(stmt, 6),
      reason: col_str(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_evidence_for_incident(
  self : Store,
  incident_id : String,
) -> Array[Evidence] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, evidence_type, title, description, file_name, file_ext, mime_type, file_size, stored_path, sha256, device_seq, captured_at, location_note, uploaded_by, uploaded_by_name, created_at FROM evidence WHERE incident_id = ? ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, incident_id)
  let out : Array[Evidence] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      evidence_type: col_str(stmt, 2),
      title: col_str(stmt, 3),
      description: col_str(stmt, 4),
      file_name: col_str(stmt, 5),
      file_ext: col_str(stmt, 6),
      mime_type: col_str(stmt, 7),
      file_size: col_int(stmt, 8),
      stored_path: col_str(stmt, 9),
      sha256: col_str(stmt, 10),
      device_seq: col_str(stmt, 11),
      captured_at: col_str(stmt, 12),
      location_note: col_str(stmt, 13),
      uploaded_by: col_int(stmt, 14),
      uploaded_by_name: col_str(stmt, 15),
      created_at: col_str(stmt, 16),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_controls_for_incident(
  self : Store,
  incident_id : String,
) -> Array[SceneControl] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, control_type, title, zone, priority, status, owner_id, owner_name, due_at, completed_at, notes, auto_generated, created_by, created_at FROM scene_controls WHERE incident_id = ? ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, incident_id)
  let out : Array[SceneControl] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      control_type: col_str(stmt, 2),
      title: col_str(stmt, 3),
      zone: col_str(stmt, 4),
      priority: col_str(stmt, 5),
      status: col_str(stmt, 6),
      owner_id: col_int(stmt, 7),
      owner_name: col_str(stmt, 8),
      due_at: col_str(stmt, 9),
      completed_at: col_str(stmt, 10),
      notes: col_str(stmt, 11),
      auto_generated: col_int(stmt, 12) != 0,
      created_by: col_int(stmt, 13),
      created_at: col_str(stmt, 14),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::get_investigation_for_incident(
  self : Store,
  incident_id : String,
) -> Investigation? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, lead_id, lead_name, team_members_json, methodology, timeline_json, five_why_json, barriers_json, witness_summary, findings_summary, status, version, updated_by, updated_at, created_at FROM investigations WHERE incident_id = ? LIMIT 1",
  )
  bind_str(stmt, 1, incident_id)
  let mut out : Investigation? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      lead_id: col_int(stmt, 2),
      lead_name: col_str(stmt, 3),
      team_members_json: col_str(stmt, 4),
      methodology: col_str(stmt, 5),
      timeline_json: col_str(stmt, 6),
      five_why_json: col_str(stmt, 7),
      barriers_json: col_str(stmt, 8),
      witness_summary: col_str(stmt, 9),
      findings_summary: col_str(stmt, 10),
      status: col_str(stmt, 11),
      version: col_int(stmt, 12),
      updated_by: col_int(stmt, 13),
      updated_at: col_str(stmt, 14),
      created_at: col_str(stmt, 15),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_root_causes_for_incident(
  self : Store,
  incident_id : String,
) -> Array[RootCause] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, investigation_id, cause_category, factor_code, description, evidence_ref, created_by, created_at FROM root_causes WHERE incident_id = ? ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, incident_id)
  let out : Array[RootCause] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      investigation_id: col_str(stmt, 2),
      cause_category: col_str(stmt, 3),
      factor_code: col_str(stmt, 4),
      description: col_str(stmt, 5),
      evidence_ref: col_str(stmt, 6),
      created_by: col_int(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_verifications_for_action(
  self : Store,
  action_id : String,
) -> Array[Verification] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, action_id, incident_id, result, reason, evidence_ref, verifier_id, verifier_name, verified_at FROM verifications WHERE action_id = ? ORDER BY verified_at DESC",
  )
  bind_str(stmt, 1, action_id)
  let out : Array[Verification] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      action_id: col_str(stmt, 1),
      incident_id: col_str(stmt, 2),
      result: col_str(stmt, 3),
      reason: col_str(stmt, 4),
      evidence_ref: col_str(stmt, 5),
      verifier_id: col_int(stmt, 6),
      verifier_name: col_str(stmt, 7),
      verified_at: col_str(stmt, 8),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_actions_for_incident(
  self : Store,
  incident_id : String,
  incident_no : String,
) -> Array[CorrectiveAction] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, action_no, hierarchy_type, title, description, verification_criteria, owner_id, owner_name, due_date, status, reopen_count, evidence_note, completed_at, created_by, created_by_name, created_at, updated_at FROM corrective_actions WHERE incident_id = ? ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, incident_id)
  let out : Array[CorrectiveAction] = []
  while (stmt.step() catch { _ => false }) {
    let act_id = col_str(stmt, 0)
    out.push({
      id: act_id,
      incident_id: col_str(stmt, 1),
      incident_no,
      action_no: col_str(stmt, 2),
      hierarchy_type: col_str(stmt, 3),
      title: col_str(stmt, 4),
      description: col_str(stmt, 5),
      verification_criteria: col_str(stmt, 6),
      owner_id: col_int(stmt, 7),
      owner_name: col_str(stmt, 8),
      due_date: col_str(stmt, 9),
      status: col_str(stmt, 10),
      reopen_count: col_int(stmt, 11),
      evidence_note: col_str(stmt, 12),
      completed_at: col_str(stmt, 13),
      created_by: col_int(stmt, 14),
      created_by_name: col_str(stmt, 15),
      created_at: col_str(stmt, 16),
      updated_at: col_str(stmt, 17),
      verifications: self.list_verifications_for_action(act_id),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_all_actions(
  self : Store,
  project_id : String,
  status : String,
  hierarchy_type : String,
) -> Array[CorrectiveAction] raise @plugin_kit.ApiFail {
  let clauses : Array[String] = []
  let params : Array[String] = []
  let pid = project_id.trim().to_owned()
  if pid != "" && pid != "all" {
    clauses.push("i.project_id = ?")
    params.push(pid)
  }
  let st = status.trim().to_owned()
  if st != "" && st != "all" {
    clauses.push("a.status = ?")
    params.push(st)
  }
  let ht = hierarchy_type.trim().to_owned()
  if ht != "" && ht != "all" {
    clauses.push("a.hierarchy_type = ?")
    params.push(normalize_hierarchy_type(ht))
  }
  let where_sql = if clauses.length() == 0 {
    ""
  } else {
    " WHERE " + clauses.join(" AND ")
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.incident_id, i.incident_no, a.action_no, a.hierarchy_type, a.title, a.description, a.verification_criteria, a.owner_id, a.owner_name, a.due_date, a.status, a.reopen_count, a.evidence_note, a.completed_at, a.created_by, a.created_by_name, a.created_at, a.updated_at FROM corrective_actions a JOIN incidents i ON i.id = a.incident_id\{where_sql} ORDER BY a.due_date ASC, a.created_at DESC",
  )
  for idx in 0..<params.length() {
    bind_str(stmt, idx + 1, params[idx])
  }
  let out : Array[CorrectiveAction] = []
  while (stmt.step() catch { _ => false }) {
    let act_id = col_str(stmt, 0)
    out.push({
      id: act_id,
      incident_id: col_str(stmt, 1),
      incident_no: col_str(stmt, 2),
      action_no: col_str(stmt, 3),
      hierarchy_type: col_str(stmt, 4),
      title: col_str(stmt, 5),
      description: col_str(stmt, 6),
      verification_criteria: col_str(stmt, 7),
      owner_id: col_int(stmt, 8),
      owner_name: col_str(stmt, 9),
      due_date: col_str(stmt, 10),
      status: col_str(stmt, 11),
      reopen_count: col_int(stmt, 12),
      evidence_note: col_str(stmt, 13),
      completed_at: col_str(stmt, 14),
      created_by: col_int(stmt, 15),
      created_by_name: col_str(stmt, 16),
      created_at: col_str(stmt, 17),
      updated_at: col_str(stmt, 18),
      verifications: self.list_verifications_for_action(act_id),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_addenda_for_incident(
  self : Store,
  incident_id : String,
) -> Array[IncidentAddendum] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, version_no, reason, content, author_id, author_name, created_at FROM incident_addenda WHERE incident_id = ? ORDER BY version_no DESC",
  )
  bind_str(stmt, 1, incident_id)
  let out : Array[IncidentAddendum] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      version_no: col_int(stmt, 2),
      reason: col_str(stmt, 3),
      content: col_str(stmt, 4),
      author_id: col_int(stmt, 5),
      author_name: col_str(stmt, 6),
      created_at: col_str(stmt, 7),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_severity_changes_for_incident(
  self : Store,
  incident_id : String,
) -> Array[SeverityChange] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, incident_id, from_severity, to_severity, direction, basis, approver_id, approver_name, created_at FROM severity_changes WHERE incident_id = ? ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, incident_id)
  let out : Array[SeverityChange] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      from_severity: col_str(stmt, 2),
      to_severity: col_str(stmt, 3),
      direction: col_str(stmt, 4),
      basis: col_str(stmt, 5),
      approver_id: col_int(stmt, 6),
      approver_name: col_str(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_audit_for_incident(
  self : Store,
  incident_id : String,
) -> Array[AuditEntry] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, action, actor_id, actor_name, detail_json, created_at FROM audit_logs WHERE entity_id = ? OR detail_json LIKE ? ORDER BY created_at DESC LIMIT 50",
  )
  bind_str(stmt, 1, incident_id)
  bind_str(stmt, 2, "%\"incidentId\":\"\{incident_id}\"%")
  let out : Array[AuditEntry] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      entity_type: col_str(stmt, 1),
      entity_id: col_str(stmt, 2),
      action: col_str(stmt, 3),
      actor_id: col_int(stmt, 4),
      actor_name: col_str(stmt, 5),
      detail: col_str(stmt, 6),
      created_at: col_str(stmt, 7),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_incident_detail(
  self : Store,
  id : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let inc = self.require_incident_row(id)
  let can_view_pii = self.can_view_incident_people(inc.id, user)
  let people = self.list_people_for_incident(inc.id, can_view_pii)
  let acl = if can_view_pii || user.is_safety_manager || user.is_admin {
    self.list_people_acl(inc.id)
  } else {
    []
  }
  let evidence = self.list_evidence_for_incident(inc.id)
  let controls = self.list_controls_for_incident(inc.id)
  let investigation = self.get_investigation_for_incident(inc.id)
  let root_causes = self.list_root_causes_for_incident(inc.id)
  let actions = self.list_actions_for_incident(inc.id, inc.incident_no)
  let addenda = self.list_addenda_for_incident(inc.id)
  let sev_changes = self.list_severity_changes_for_incident(inc.id)
  let packets = self.list_regulatory_packets(inc.id)
  let audits = self.list_audit_for_incident(inc.id)

  let obj : Map[String, Json] = Map([])
  obj["incident"] = inc.to_json()
  obj["canViewPeoplePii"] = Json::boolean(can_view_pii)
  obj["people"] = Json::array(people.map(fn(p) { p.to_json() }))
  obj["peopleAcl"] = Json::array(acl.map(fn(a) { a.to_json() }))
  obj["evidence"] = Json::array(evidence.map(fn(e) { e.to_json() }))
  obj["sceneControls"] = Json::array(controls.map(fn(c) { c.to_json() }))
  obj["investigation"] = match investigation {
    Some(inv) => inv.to_json()
    None => Json::null()
  }
  obj["rootCauses"] = Json::array(root_causes.map(fn(r) { r.to_json() }))
  obj["correctiveActions"] = Json::array(actions.map(fn(a) { a.to_json() }))
  obj["addenda"] = Json::array(addenda.map(fn(ad) { ad.to_json() }))
  obj["severityChanges"] = Json::array(sev_changes.map(fn(s) { s.to_json() }))
  obj["regulatoryPackets"] = Json::array(packets.map(fn(p) { p.to_json() }))
  obj["auditLogs"] = Json::array(audits.map(fn(a) { a.to_json() }))
  Json::object(obj)
}

///|
pub fn Store::get_metrics(
  self : Store,
  project_id : String,
  crew_name : String,
  date_from : String,
  date_to : String,
) -> Json raise @plugin_kit.ApiFail {
  let pid = project_id.trim().to_owned()
  let crew = crew_name.trim().to_owned()
  let projects = self.list_projects()
  let (incidents, _) = self.list_incidents(
    pid, "all", "all", "all", date_from, date_to, crew, 1, 500,
  )
  let actions = self.list_all_actions(pid, "all", "all")

  // Calculate workhours denominator for selected filter
  let mut total_workhours : Double? = None
  let missing_projects : Array[String] = []
  let by_project_arr : Array[Json] = []

  for p in projects {
    if pid != "" && pid != "all" && p.id != pid {
      continue
    }
    let wh_opt : Double? = if crew != "" && crew != "all" {
      let s = prepare_stmt(
        self.conn,
        "SELECT SUM(hours_worked) FROM workhour_records WHERE project_id = ? AND crew_name = ?",
      )
      bind_str(s, 1, p.id)
      bind_str(s, 2, crew)
      let mut res : Double? = None
      if (s.step() catch { _ => false }) {
        res = col_double_opt(s, 0)
      }
      s.finalize() catch { _ => () }
      res
    } else {
      p.total_workhours
    }

    let mut p_inc = 0
    let mut p_recordable = 0
    let mut p_near_miss = 0
    let mut p_repeat = 0
    for inc in incidents {
      if inc.project_id == p.id {
        p_inc = p_inc + 1
        if inc.recordable {
          p_recordable = p_recordable + 1
        }
        if inc.incident_type == "near_miss" {
          p_near_miss = p_near_miss + 1
        }
        if inc.is_repeat {
          p_repeat = p_repeat + 1
        }
      }
    }

    let has_wh = match wh_opt {
      Some(h) if h > 0.0 => true
      _ => false
    }
    if !has_wh {
      missing_projects.push(p.name)
    } else if wh_opt is Some(h) {
      total_workhours = Some(total_workhours.unwrap_or(0.0) + h)
    }

    let (p_trir, p_trir_disp) = compute_rate_per_200k(p_recordable, wh_opt)
    let (p_nmr, p_nmr_disp) = compute_rate_per_200k(p_near_miss, wh_opt)

    let pm : Map[String, Json] = Map([])
    pm["projectId"] = Json::string(p.id)
    pm["projectName"] = Json::string(p.name)
    pm["incidentCount"] = Json::number(p_inc.to_double())
    pm["recordableCount"] = Json::number(p_recordable.to_double())
    pm["nearMissCount"] = Json::number(p_near_miss.to_double())
    pm["repeatCount"] = Json::number(p_repeat.to_double())
    pm["workhours"] = match wh_opt {
      Some(h) if h > 0.0 => Json::number(h)
      _ => Json::null()
    }
    pm["workhoursMissing"] = Json::boolean(!has_wh)
    pm["trir"] = match p_trir {
      Some(v) => Json::number(v)
      None => Json::null()
    }
    pm["trirDisplay"] = Json::string(p_trir_disp)
    pm["nearMissRate"] = match p_nmr {
      Some(v) => Json::number(v)
      None => Json::null()
    }
    pm["nearMissRateDisplay"] = Json::string(p_nmr_disp)
    by_project_arr.push(Json::object(pm))
  }

  let mut recordable_total = 0
  let mut near_miss_total = 0
  let mut repeat_total = 0
  let crew_counts : Map[String, (Int32, Int32, Int32)] = Map([])

  for inc in incidents {
    if inc.recordable {
      recordable_total = recordable_total + 1
    }
    if inc.incident_type == "near_miss" {
      near_miss_total = near_miss_total + 1
    }
    if inc.is_repeat {
      repeat_total = repeat_total + 1
    }
    let cname = if inc.crew_name == "" { "未分班组" } else { inc.crew_name }
    let (c_tot, c_rec, c_nm) = crew_counts.get(cname).unwrap_or((0, 0, 0))
    crew_counts[cname] = (
      c_tot + 1,
      c_rec + (if inc.recordable { 1 } else { 0 }),
      c_nm + (if inc.incident_type == "near_miss" { 1 } else { 0 }),
    )
  }

  // On-time action closure rate
  let mut total_actions = 0
  let mut closed_actions = 0
  let mut on_time_actions = 0
  let mut reopened_actions = 0
  for a in actions {
    total_actions = total_actions + 1
    if a.reopen_count > 0 {
      reopened_actions = reopened_actions + 1
    }
    if a.status == "verified" || a.status == "waived" {
      closed_actions = closed_actions + 1
      let comp_date = if a.completed_at.length() >= 10 {
        a.completed_at[:10].to_owned()
      } else {
        ""
      }
      if a.due_date == "" || comp_date == "" || comp_date <= a.due_date {
        on_time_actions = on_time_actions + 1
      }
    }
  }
  let (on_time_rate, on_time_disp) = if total_actions > 0 {
    let r = round2(on_time_actions.to_double() * 100.0 / total_actions.to_double())
    (Some(r), "\{format_rate_2(r)}%")
  } else {
    (None, "—")
  }

  // If a specific project is selected and its workhours are missing, total_workhours is None -> "—"!
  // If ALL projects are selected and ANY project is missing workhours, mark workhoursMissing = true
  // and if total_workhours is None (0 recorded across selection), return "—" rather than 0!
  let (trir_val, trir_disp) = compute_rate_per_200k(
    recordable_total, total_workhours,
  )
  let (nmr_val, nmr_disp) = compute_rate_per_200k(
    near_miss_total, total_workhours,
  )

  let by_crew_arr : Array[Json] = []
  for cname, tuple in crew_counts {
    let (c_tot, c_rec, c_nm) = tuple
    let s = prepare_stmt(
      self.conn,
      "SELECT SUM(hours_worked) FROM workhour_records WHERE crew_name = ?",
    )
    bind_str(s, 1, cname)
    let mut c_wh : Double? = None
    if (s.step() catch { _ => false }) {
      c_wh = col_double_opt(s, 0)
    }
    s.finalize() catch { _ => () }
    let (c_trir, c_trir_disp) = compute_rate_per_200k(c_rec, c_wh)
    let cm : Map[String, Json] = Map([])
    cm["crewName"] = Json::string(cname)
    cm["incidentCount"] = Json::number(c_tot.to_double())
    cm["recordableCount"] = Json::number(c_rec.to_double())
    cm["nearMissCount"] = Json::number(c_nm.to_double())
    cm["workhours"] = match c_wh {
      Some(h) if h > 0.0 => Json::number(h)
      _ => Json::null()
    }
    cm["trir"] = match c_trir {
      Some(v) => Json::number(v)
      None => Json::null()
    }
    cm["trirDisplay"] = Json::string(c_trir_disp)
    by_crew_arr.push(Json::object(cm))
  }

  let out : Map[String, Json] = Map([])
  out["totalIncidents"] = Json::number(incidents.length().to_double())
  out["recordableInjuries"] = Json::number(recordable_total.to_double())
  out["nearMissCount"] = Json::number(near_miss_total.to_double())
  out["repeatIncidentCount"] = Json::number(repeat_total.to_double())
  out["totalWorkhours"] = match total_workhours {
    Some(h) if h > 0.0 => Json::number(h)
    _ => Json::null()
  }
  out["workhoursMissing"] = Json::boolean(
    total_workhours is None || missing_projects.length() > 0,
  )
  out["missingWorkhourProjects"] = Json::array(
    missing_projects.map(fn(s) { Json::string(s) }),
  )
  out["trir"] = match trir_val {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  out["trirDisplay"] = Json::string(trir_disp)
  out["nearMissRate"] = match nmr_val {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  out["nearMissRateDisplay"] = Json::string(nmr_disp)
  out["totalActions"] = Json::number(total_actions.to_double())
  out["closedActions"] = Json::number(closed_actions.to_double())
  out["reopenedActions"] = Json::number(reopened_actions.to_double())
  out["onTimeActionRate"] = match on_time_rate {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  out["onTimeActionRateDisplay"] = Json::string(on_time_disp)
  out["byProject"] = Json::array(by_project_arr)
  out["byCrew"] = Json::array(by_crew_arr)
  Json::object(out)
}

///|
pub fn Store::get_dashboard(
  self : Store,
  project_id : String,
  date_from : String,
  date_to : String,
) -> Json raise @plugin_kit.ApiFail {
  let (incidents, total) = self.list_incidents(
    project_id, "all", "all", "all", date_from, date_to, "", 1, 200,
  )
  let actions = self.list_all_actions(project_id, "all", "all")
  let metrics = self.get_metrics(project_id, "", date_from, date_to)

  let mut open_incidents = 0
  let mut emergency_count = 0
  let mut reopened_count = 0
  let mut closed_count = 0
  let sev_map : Map[String, Int32] = Map([])
  let status_map : Map[String, Int32] = Map([])
  let type_map : Map[String, Int32] = Map([])

  for inc in incidents {
    if inc.status == "closed" {
      closed_count = closed_count + 1
    } else {
      open_incidents = open_incidents + 1
    }
    if inc.severity == "emergency" || inc.severity == "critical" {
      emergency_count = emergency_count + 1
    }
    if inc.status == "reopened" {
      reopened_count = reopened_count + 1
    }
    sev_map[inc.severity] = sev_map.get(inc.severity).unwrap_or(0) + 1
    status_map[inc.status] = status_map.get(inc.status).unwrap_or(0) + 1
    type_map[inc.incident_type] = type_map.get(inc.incident_type).unwrap_or(0) + 1
  }

  let mut open_actions = 0
  for a in actions {
    if a.status != "verified" && a.status != "waived" {
      open_actions = open_actions + 1
    }
  }

  let sev_json : Map[String, Json] = Map([])
  for k, v in sev_map {
    sev_json[k] = Json::number(v.to_double())
  }
  let st_json : Map[String, Json] = Map([])
  for k, v in status_map {
    st_json[k] = Json::number(v.to_double())
  }
  let tp_json : Map[String, Json] = Map([])
  for k, v in type_map {
    tp_json[k] = Json::number(v.to_double())
  }

  // Anonymized recent incidents (no PII)
  let recent : Array[Json] = []
  let max_recent = if incidents.length() < 6 { incidents.length() } else { 6 }
  for i in 0..<max_recent {
    recent.push(incidents[i].to_json())
  }

  let out : Map[String, Json] = Map([])
  out["totalIncidents"] = Json::number(total.to_double())
  out["openIncidents"] = Json::number(open_incidents.to_double())
  out["emergencyCount"] = Json::number(emergency_count.to_double())
  out["reopenedCount"] = Json::number(reopened_count.to_double())
  out["closedCount"] = Json::number(closed_count.to_double())
  out["openActions"] = Json::number(open_actions.to_double())
  out["bySeverity"] = Json::object(sev_json)
  out["byStatus"] = Json::object(st_json)
  out["byType"] = Json::object(tp_json)
  out["recentIncidents"] = Json::array(recent)
  out["metrics"] = metrics
  Json::object(out)
}

///|
pub fn Store::sync_offline_events(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let items = match body.get("events") {
    Some(Array(arr)) => arr
    _ => raise @plugin_kit.BadRequest("EVENTS_REQUIRED", "请提供离线事件队列数组 events")
  }
  let results : Array[Json] = []
  let mut accepted = 0
  let mut deduplicated = 0
  let mut rejected = 0

  for raw in items {
    guard raw is Object(ev) else { continue }
    let action = json_str(ev, "action", "quick_report").trim().to_owned().to_lower()
    let client_seq = json_str_any(ev, ["clientSeq", "client_seq"], "").trim().to_owned()
    let res_obj : Map[String, Json] = Map([])
    res_obj["clientSeq"] = Json::string(client_seq)
    res_obj["action"] = Json::string(action)

    if is_offline_blocked_action(action) {
      rejected = rejected + 1
      res_obj["status"] = Json::string("rejected")
      res_obj["error"] = Json::string("高风险动作（关闭、降级审批、验证、报送）必须在线复核，禁止离线提交")
      results.push(Json::object(res_obj))
      continue
    }

    let payload = match ev.get("payload") {
      Some(Object(p)) => p
      _ => ev
    }
    if client_seq != "" && !payload.contains("clientSeq") {
      payload["clientSeq"] = Json::string(client_seq)
    }

    if action == "quick_report" || action == "report_incident" {
      try {
        let (inc, dup, _) = self.create_incident(payload, user)
        if dup {
          deduplicated = deduplicated + 1
          res_obj["status"] = Json::string("deduplicated")
        } else {
          accepted = accepted + 1
          res_obj["status"] = Json::string("accepted")
        }
        res_obj["incidentId"] = Json::string(inc.id)
        res_obj["incidentNo"] = Json::string(inc.incident_no)
      } catch {
        e => {
          rejected = rejected + 1
          res_obj["status"] = Json::string("rejected")
          res_obj["error"] = Json::string(@plugin_kit.api_fail_message(e))
        }
      }
      results.push(Json::object(res_obj))
    } else if action == "evidence_summary" {
      let inc_id = json_str_any(payload, ["incidentId", "incident_id"], "").trim().to_owned()
      let title = json_str(payload, "title", "离线照片摘要").trim().to_owned()
      let file_name = json_str_any(payload, ["fileName", "file_name"], "offline_photo.png").trim().to_owned()
      let sha = json_str(payload, "sha256", "").trim().to_owned()
      try {
        let (ev_row, dup) = self.add_evidence(
          inc_id,
          "photo",
          title,
          json_str(payload, "description", ""),
          file_name,
          ".png",
          "image/png",
          json_int_any(payload, ["fileSize", "file_size"], 1024),
          "seed:0",
          sha,
          client_seq,
          json_str_any(payload, ["capturedAt", "captured_at"], ""),
          json_str_any(payload, ["locationNote", "location_note"], ""),
          user,
        )
        if dup {
          deduplicated = deduplicated + 1
          res_obj["status"] = Json::string("deduplicated")
        } else {
          accepted = accepted + 1
          res_obj["status"] = Json::string("accepted")
        }
        res_obj["evidenceId"] = Json::string(ev_row.id)
      } catch {
        e => {
          rejected = rejected + 1
          res_obj["status"] = Json::string("rejected")
          res_obj["error"] = Json::string(@plugin_kit.api_fail_message(e))
        }
      }
      results.push(Json::object(res_obj))
    } else {
      rejected = rejected + 1
      res_obj["status"] = Json::string("rejected")
      res_obj["error"] = Json::string("不支持的离线动作类型：\{action}")
      results.push(Json::object(res_obj))
    }
  }

  let out : Map[String, Json] = Map([])
  out["accepted"] = Json::number(accepted.to_double())
  out["deduplicated"] = Json::number(deduplicated.to_double())
  out["rejected"] = Json::number(rejected.to_double())
  out["results"] = Json::array(results)
  Json::object(out)
}

///|
/// Anonymized UTF-8 BOM CSV export with spreadsheet formula-injection neutralization.
/// Never exports `incident_people` personal names, phone numbers, or medical notes.
pub fn Store::export_incidents_csv(
  self : Store,
  project_id : String,
  severity : String,
  incident_type : String,
  status : String,
  date_from : String,
  date_to : String,
  crew_name : String,
) -> String raise @plugin_kit.ApiFail {
  let (list, _) = self.list_incidents(
    project_id, severity, incident_type, status, date_from, date_to, crew_name, 1,
    1000,
  )
  let buf = StringBuilder()
  buf.write_string("\u{FEFF}")
  buf.write_string(
    "incident_no,project_name,timezone,occurred_at,crew_name,title,incident_type,severity,status,location,people_count,injury_level,recordable,reporter_masked,open_actions,total_actions\r\n",
  )
  for inc in list {
    let row = [
      csv_safe_cell(inc.incident_no),
      csv_safe_cell(inc.project_name),
      csv_safe_cell(inc.project_timezone),
      csv_safe_cell(inc.occurred_at),
      csv_safe_cell(inc.crew_name),
      csv_safe_cell(inc.title),
      csv_safe_cell(inc.incident_type),
      csv_safe_cell(inc.severity),
      csv_safe_cell(inc.status),
      csv_safe_cell(inc.location),
      inc.people_count.to_string(),
      csv_safe_cell(inc.injury_level),
      if inc.recordable { "true" } else { "false" },
      csv_safe_cell(desensitize_name(inc.reporter_name)),
      inc.open_action_count.to_string(),
      inc.total_action_count.to_string(),
    ].join(",")
    buf.write_string(row)
    buf.write_string("\r\n")
  }
  buf.to_string()
}

///|
pub fn Store::preview_or_commit_csv_import(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  commit : Bool,
) -> Json raise @plugin_kit.ApiFail {
  let csv_raw = strip_utf8_bom(json_str(body, "csv", ""))
  let default_project_id = json_str_any(body, ["projectId", "project_id"], "").trim().to_owned()
  let lines : Array[String] = []
  for part in csv_raw.split("\n") {
    let trimmed = part.to_owned().trim().to_owned()
    if trimmed != "" {
      lines.push(trimmed)
    }
  }
  if lines.length() < 2 {
    raise @plugin_kit.BadRequest("CSV_EMPTY", "CSV 至少需要包含表头与一行数据")
  }
  let preview_rows : Array[Json] = []
  let errors : Array[Json] = []
  let mut valid_count = 0
  let mut duplicate_count = 0
  let mut created_count = 0

  for i in 1..<lines.length() {
    let cols = parse_csv_line(lines[i])
    let row_no = i + 1
    let source_key = if cols.length() > 0 { cols[0] } else { "" }
    let title = if cols.length() > 1 { cols[1] } else { "" }
    let incident_type = normalize_incident_type(
      if cols.length() > 2 { cols[2] } else { "near_miss" },
    )
    let severity = normalize_severity(
      if cols.length() > 3 { cols[3] } else { "moderate" },
    )
    let location = if cols.length() > 4 { cols[4] } else { "" }
    let crew_name = if cols.length() > 5 { cols[5] } else { "" }
    let occurred_at = if cols.length() > 6 && cols[6] != "" {
      cols[6]
    } else {
      @plugin_kit.now_iso()
    }
    let description = if cols.length() > 7 { cols[7] } else { "" }

    if title == "" || location == "" {
      let em : Map[String, Json] = Map([])
      em["row"] = Json::number(row_no.to_double())
      em["sourceKey"] = Json::string(source_key)
      em["error"] = Json::string("标题或发生地点缺失")
      errors.push(Json::object(em))
      continue
    }

    let dup = if source_key != "" {
      self.find_incident_by_client_seq("csv:" + source_key) is Some(_)
    } else {
      false
    }
    if dup {
      duplicate_count = duplicate_count + 1
    } else {
      valid_count = valid_count + 1
    }

    if commit && !dup {
      let p : Map[String, Json] = Map([])
      p["projectId"] = Json::string(default_project_id)
      p["title"] = Json::string(title)
      p["incidentType"] = Json::string(incident_type)
      p["severity"] = Json::string(severity)
      p["location"] = Json::string(location)
      p["crewName"] = Json::string(crew_name)
      p["occurredAt"] = Json::string(occurred_at)
      p["description"] = Json::string(description)
      if source_key != "" {
        p["clientSeq"] = Json::string("csv:" + source_key)
      }
      let (_, was_dup, _) = self.create_incident(p, user)
      if !was_dup {
        created_count = created_count + 1
      }
    }

    let rm : Map[String, Json] = Map([])
    rm["row"] = Json::number(row_no.to_double())
    rm["sourceKey"] = Json::string(source_key)
    rm["title"] = Json::string(title)
    rm["incidentType"] = Json::string(incident_type)
    rm["severity"] = Json::string(severity)
    rm["location"] = Json::string(location)
    rm["crewName"] = Json::string(crew_name)
    rm["duplicate"] = Json::boolean(dup)
    preview_rows.push(Json::object(rm))
  }

  let out : Map[String, Json] = Map([])
  out["committed"] = Json::boolean(commit)
  out["validCount"] = Json::number(valid_count.to_double())
  out["duplicateCount"] = Json::number(duplicate_count.to_double())
  out["createdCount"] = Json::number(created_count.to_double())
  out["errorCount"] = Json::number(errors.length().to_double())
  out["rows"] = Json::array(preview_rows)
  out["errors"] = Json::array(errors)
  Json::object(out)
}

///|
pub fn Store::compute_pending_badge_counts(
  self : Store,
  admin_ids : Array[Int32],
) -> Map[Int32, Int32] raise @plugin_kit.ApiFail {
  let counts : Map[Int32, Int32] = Map([])
  // Open actions assigned to specific owners
  let stmt = prepare_stmt(
    self.conn,
    "SELECT owner_id, COUNT(*) FROM corrective_actions WHERE status NOT IN ('verified','waived') AND owner_id > 0 GROUP BY owner_id",
  )
  while (stmt.step() catch { _ => false }) {
    let uid = col_int(stmt, 0)
    let cnt = col_int(stmt, 1)
    counts[uid] = counts.get(uid).unwrap_or(0) + cnt
  }
  stmt.finalize() catch { _ => () }

  // Emergency/reopened incidents for safety managers/admins
  let stmt2 = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM incidents WHERE status IN ('reported','reopened','verifying') OR (severity = 'emergency' AND status != 'closed')",
  )
  let mut urgent_cnt = 0
  if (stmt2.step() catch { _ => false }) {
    urgent_cnt = col_int(stmt2, 0)
  }
  stmt2.finalize() catch { _ => () }

  for aid in admin_ids {
    if aid > 0 {
      counts[aid] = counts.get(aid).unwrap_or(0) + urgent_cnt
    }
  }
  counts
}
