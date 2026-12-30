///|
/// Business data operations, invariants, workflow transitions, weekly reports,
/// offline sync, and CSV import/export for Site Log.

///|
pub fn Store::can_access_project(
  self : Store,
  project : Project,
  user : AuthUser,
) -> Bool {
  let _ = self
  if user.is_admin || user.is_supervisor {
    return true
  }
  if project.member_ids.is_empty() {
    return true
  }
  if project.manager_id == user.userid ||
    project.supervisor_id == user.userid ||
    project.created_by == user.userid {
    return true
  }
  project.member_ids.contains(user.userid)
}

///|
pub fn Store::can_authorize_weather_stop(
  self : Store,
  project : Project,
  user : AuthUser,
) -> Bool {
  let _ = self
  user.is_admin || user.can_weather_stop || project.manager_id == user.userid
}

///|
fn Store::list_areas_for_project(
  self : Store,
  project_id : String,
) -> Array[Area] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, code, name, area_type, sort_order, created_at FROM areas WHERE project_id = ?1 ORDER BY sort_order ASC, created_at ASC",
  )
  bind_str(stmt, 1, project_id)
  let out : Array[Area] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        project_id: col_str(stmt, 1),
        code: col_str(stmt, 2),
        name: col_str(stmt, 3),
        area_type: col_str(stmt, 4),
        sort_order: col_int(stmt, 5),
        created_at: col_str(stmt, 6),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::project_stats(
  self : Store,
  project_id : String,
) -> (Int32, Int32) raise @plugin_kit.ApiFail {
  let s1 = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM daily_logs WHERE project_id = ?1",
  )
  bind_str(s1, 1, project_id)
  let mut log_cnt : Int32 = 0
  try {
    if s1.step() {
      log_cnt = col_int(s1, 0)
    }
  } catch {
    _ => ()
  }
  s1.finalize() catch { _ => () }

  let s2 = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM obstacles WHERE project_id = ?1 AND status != 'resolved'",
  )
  bind_str(s2, 1, project_id)
  let mut obs_cnt : Int32 = 0
  try {
    if s2.step() {
      obs_cnt = col_int(s2, 0)
    }
  } catch {
    _ => ()
  }
  s2.finalize() catch { _ => () }
  (log_cnt, obs_cnt)
}

///|
pub fn Store::get_project(
  self : Store,
  project_id : String,
) -> Project? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, section_name, timezone, weather_source, manager_id, manager_name, supervisor_id, supervisor_name, status, member_ids_json, created_by, created_at, updated_at FROM projects WHERE id = ?1",
  )
  bind_str(stmt, 1, project_id)
  let mut proj : Project? = None
  try {
    if stmt.step() {
      let id = col_str(stmt, 0)
      let areas = self.list_areas_for_project(id)
      let (log_count, open_obstacle_count) = self.project_stats(id)
      proj = Some({
        id,
        code: col_str(stmt, 1),
        name: col_str(stmt, 2),
        section_name: col_str(stmt, 3),
        timezone: col_str(stmt, 4),
        weather_source: col_str(stmt, 5),
        manager_id: col_int(stmt, 6),
        manager_name: col_str(stmt, 7),
        supervisor_id: col_int(stmt, 8),
        supervisor_name: col_str(stmt, 9),
        status: col_str(stmt, 10),
        member_ids: decode_int_list_json(col_str(stmt, 11)),
        areas,
        log_count,
        open_obstacle_count,
        created_by: col_int(stmt, 12),
        created_at: col_str(stmt, 13),
        updated_at: col_str(stmt, 14),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  proj
}

///|
pub fn Store::list_projects(
  self : Store,
  user : AuthUser,
  status_filter : String,
) -> Array[Project] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, section_name, timezone, weather_source, manager_id, manager_name, supervisor_id, supervisor_name, status, member_ids_json, created_by, created_at, updated_at FROM projects ORDER BY updated_at DESC, created_at DESC",
  )
  let rows : Array[Project] = []
  try {
    while stmt.step() {
      let id = col_str(stmt, 0)
      let status = col_str(stmt, 10)
      if status_filter != "" && status_filter != "all" && status != status_filter {
        continue
      }
      let areas = self.list_areas_for_project(id)
      let (log_count, open_obstacle_count) = self.project_stats(id)
      let p : Project = {
        id,
        code: col_str(stmt, 1),
        name: col_str(stmt, 2),
        section_name: col_str(stmt, 3),
        timezone: col_str(stmt, 4),
        weather_source: col_str(stmt, 5),
        manager_id: col_int(stmt, 6),
        manager_name: col_str(stmt, 7),
        supervisor_id: col_int(stmt, 8),
        supervisor_name: col_str(stmt, 9),
        status,
        member_ids: decode_int_list_json(col_str(stmt, 11)),
        areas,
        log_count,
        open_obstacle_count,
        created_by: col_int(stmt, 12),
        created_at: col_str(stmt, 13),
        updated_at: col_str(stmt, 14),
      }
      if self.can_access_project(p, user) {
        rows.push(p)
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  rows
}

///|
pub fn Store::create_project(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Project raise @plugin_kit.ApiFail {
  let name = json_str(body, "name", "").trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("MISSING_NAME", "项目名称不能为空")
  }
  let id = next_id("prj")
  let raw_code = json_str(body, "code", "").trim().to_owned()
  let code = if raw_code == "" {
    "PRJ-\{@plugin_kit.now_sec()}"
  } else {
    raw_code
  }
  let section_name = json_str(body, "sectionName", "").trim().to_owned()
  let tz_raw = json_str(body, "timezone", "Asia/Shanghai").trim().to_owned()
  let timezone = if tz_raw == "" { "Asia/Shanghai" } else { tz_raw }
  let weather_source = json_str(body, "weatherSource", "当地气象自动站")
    .trim()
    .to_owned()
  let manager_id = json_int(body, "managerId", user.userid)
  let manager_name = {
    let m = json_str(body, "managerName", "").trim().to_owned()
    if m == "" { user.nickname } else { m }
  }
  let supervisor_id = json_int(body, "supervisorId", 0)
  let supervisor_name = json_str(body, "supervisorName", "").trim().to_owned()
  let member_ids = json_int_array(body, "memberIds")
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO projects (id, code, name, section_name, timezone, weather_source, manager_id, manager_name, supervisor_id, supervisor_name, status, member_ids_json, created_by, created_at, updated_at)
      #|VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'active', ?11, ?12, ?13, ?13)
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, code)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, section_name)
  bind_str(stmt, 5, timezone)
  bind_str(stmt, 6, weather_source)
  bind_int(stmt, 7, manager_id)
  bind_str(stmt, 8, manager_name)
  bind_int(stmt, 9, supervisor_id)
  bind_str(stmt, 10, supervisor_name)
  bind_str(stmt, 11, encode_int_list_json(member_ids))
  bind_int(stmt, 12, user.userid)
  bind_str(stmt, 13, now)
  step_and_finalize(stmt)

  let initial_areas = json_str_array(body, "areas")
  let mut idx : Int32 = 1
  for area_name in initial_areas {
    let a_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO areas (id, project_id, code, name, area_type, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, 'floor', ?5, ?6)",
    )
    bind_str(a_stmt, 1, next_id("area"))
    bind_str(a_stmt, 2, id)
    bind_str(a_stmt, 3, "Z\{idx}")
    bind_str(a_stmt, 4, area_name)
    bind_int(a_stmt, 5, idx)
    bind_str(a_stmt, 6, now)
    step_and_finalize(a_stmt)
    idx = idx + 1
  }

  self.append_audit(
    "project",
    id,
    "create",
    user.userid,
    user.nickname,
    "{\"code\":\"\{code}\",\"name\":\"\{name}\"}",
  )
  match self.get_project(id) {
    Some(p) => p
    None => raise @plugin_kit.Internal("创建项目后读取失败")
  }
}

///|
pub fn Store::add_area(
  self : Store,
  project_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Area raise @plugin_kit.ApiFail {
  let proj = match self.get_project(project_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("项目不存在")
  }
  if !self.can_access_project(proj, user) {
    raise @plugin_kit.Forbidden("无权操作该项目")
  }
  let name = json_str(body, "name", "").trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("MISSING_AREA_NAME", "区域/楼栋名称不能为空")
  }
  let area_id = next_id("area")
  let sort_order = proj.areas.length() + 1
  let raw_code = json_str(body, "code", "").trim().to_owned()
  let code = if raw_code == "" { "Z\{sort_order}" } else { raw_code }
  let area_type = {
    let t = json_str(body, "areaType", "floor").trim().to_owned()
    if t == "" { "floor" } else { t }
  }
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO areas (id, project_id, code, name, area_type, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  )
  bind_str(stmt, 1, area_id)
  bind_str(stmt, 2, project_id)
  bind_str(stmt, 3, code)
  bind_str(stmt, 4, name)
  bind_str(stmt, 5, area_type)
  bind_int(stmt, 6, sort_order)
  bind_str(stmt, 7, now)
  step_and_finalize(stmt)

  {
    id: area_id,
    project_id,
    code,
    name,
    area_type,
    sort_order,
    created_at: now,
  }
}

///|
fn Store::hydrate_log_aggregates(
  self : Store,
  log_id : String,
) -> (Int32, Double, Double, Int32, String, Int32, Int32, Int32, Int32) raise @plugin_kit.ApiFail {
  let mut headcount : Int32 = 0
  let mut crew_hours : Double = 0.0
  let s_crew = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(headcount), 0), COALESCE(SUM(headcount * (work_hours + overtime_hours)), 0) FROM crew_entries WHERE log_id = ?1",
  )
  bind_str(s_crew, 1, log_id)
  if (s_crew.step() catch { _ => false }) {
    headcount = col_int(s_crew, 0)
    crew_hours = round2(col_double(s_crew, 1))
  }
  s_crew.finalize() catch { _ => () }

  let mut eq_hours : Double = 0.0
  let s_eq = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(run_hours * quantity), 0) FROM equipment_entries WHERE log_id = ?1",
  )
  bind_str(s_eq, 1, log_id)
  if (s_eq.step() catch { _ => false }) {
    eq_hours = round2(col_double(s_eq, 0))
  }
  s_eq.finalize() catch { _ => () }

  let mut prog_cnt : Int32 = 0
  let prog_parts : Array[String] = []
  let s_prog = prepare_stmt(
    self.conn,
    "SELECT work_item, quantity, unit, area_name FROM progress_entries WHERE log_id = ?1 ORDER BY created_at ASC",
  )
  bind_str(s_prog, 1, log_id)
  try {
    while s_prog.step() {
      prog_cnt = prog_cnt + 1
      if prog_parts.length() < 2 {
        let item = col_str(s_prog, 0)
        let qty = col_double(s_prog, 1)
        let unit = col_str(s_prog, 2)
        prog_parts.push("\{item} \{qty} \{unit}")
      }
    }
  } catch {
    _ => ()
  }
  s_prog.finalize() catch { _ => () }
  let prog_summary = prog_parts.join("；")

  let mut obs_cnt : Int32 = 0
  let mut open_obs_cnt : Int32 = 0
  let s_obs = prepare_stmt(
    self.conn,
    "SELECT COUNT(*), COALESCE(SUM(CASE WHEN status != 'resolved' THEN 1 ELSE 0 END), 0) FROM obstacles WHERE log_id = ?1",
  )
  bind_str(s_obs, 1, log_id)
  if (s_obs.step() catch { _ => false }) {
    obs_cnt = col_int(s_obs, 0)
    open_obs_cnt = col_int(s_obs, 1)
  }
  s_obs.finalize() catch { _ => () }

  let mut photo_cnt : Int32 = 0
  let s_ph = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM log_photos WHERE log_id = ?1",
  )
  bind_str(s_ph, 1, log_id)
  if (s_ph.step() catch { _ => false }) {
    photo_cnt = col_int(s_ph, 0)
  }
  s_ph.finalize() catch { _ => () }

  let mut amend_cnt : Int32 = 0
  let s_am = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM log_reviews WHERE log_id = ?1 AND action = 'amend'",
  )
  bind_str(s_am, 1, log_id)
  if (s_am.step() catch { _ => false }) {
    amend_cnt = col_int(s_am, 0)
  }
  s_am.finalize() catch { _ => () }

  (
    headcount, crew_hours, eq_hours, prog_cnt, prog_summary, obs_cnt, open_obs_cnt,
    photo_cnt, amend_cnt,
  )
}

///|
fn Store::read_daily_log_row(
  self : Store,
  stmt : @sqlite3.Statement,
) -> DailyLog raise @plugin_kit.ApiFail {
  let id = col_str(stmt, 0)
  let (
    total_headcount,
    total_crew_hours,
    total_equipment_hours,
    progress_count,
    progress_summary,
    obstacle_count,
    open_obstacle_count,
    photo_count,
    amendment_count,
  ) = self.hydrate_log_aggregates(id)
  {
    id,
    log_no: col_str(stmt, 1),
    project_id: col_str(stmt, 2),
    project_name: col_str(stmt, 3),
    project_timezone: col_str(stmt, 4),
    section_name: col_str(stmt, 5),
    log_date: col_str(stmt, 6),
    status: col_str(stmt, 7),
    version: col_int(stmt, 8),
    weather_condition: col_str(stmt, 9),
    temp_min_c: col_double(stmt, 10),
    temp_max_c: col_double(stmt, 11),
    wind_level: col_str(stmt, 12),
    work_start_time: col_str(stmt, 13),
    work_end_time: col_str(stmt, 14),
    stoppage_minutes: col_int(stmt, 15),
    stoppage_reason: col_str(stmt, 16),
    weather_stop_authorized_by: col_int(stmt, 17),
    weather_stop_authorized_name: col_str(stmt, 18),
    weather_stop_authorized_at: col_str(stmt, 19),
    summary: col_str(stmt, 20),
    safety_notes: col_str(stmt, 21),
    author_id: col_int(stmt, 22),
    author_name: col_str(stmt, 23),
    collaborators: decode_string_list_json(col_str(stmt, 24)),
    submitted_by: col_int(stmt, 25),
    submitted_name: col_str(stmt, 26),
    submitted_at: col_str(stmt, 27),
    reviewed_by: col_int(stmt, 28),
    reviewed_name: col_str(stmt, 29),
    reviewed_at: col_str(stmt, 30),
    locked_by: col_int(stmt, 31),
    locked_name: col_str(stmt, 32),
    locked_at: col_str(stmt, 33),
    pdf_snapshot_hash: col_str(stmt, 34),
    source_key: col_str(stmt, 35),
    created_at: col_str(stmt, 36),
    updated_at: col_str(stmt, 37),
    total_headcount,
    total_crew_hours,
    total_equipment_hours,
    progress_count,
    progress_summary,
    obstacle_count,
    open_obstacle_count,
    photo_count,
    amendment_count,
  }
}

///|
const SELECT_DAILY_LOG_SQL : String =
  #|SELECT l.id, l.log_no, l.project_id, p.name, p.timezone, p.section_name,
  #|       l.log_date, l.status, l.version, l.weather_condition, l.temp_min_c, l.temp_max_c,
  #|       l.wind_level, l.work_start_time, l.work_end_time, l.stoppage_minutes, l.stoppage_reason,
  #|       l.weather_stop_authorized_by, l.weather_stop_authorized_name, l.weather_stop_authorized_at,
  #|       l.summary, l.safety_notes, l.author_id, l.author_name, l.collaborators_json,
  #|       l.submitted_by, l.submitted_name, l.submitted_at,
  #|       l.reviewed_by, l.reviewed_name, l.reviewed_at,
  #|       l.locked_by, l.locked_name, l.locked_at,
  #|       l.pdf_snapshot_hash, l.source_key, l.created_at, l.updated_at
  #|FROM daily_logs l
  #|JOIN projects p ON p.id = l.project_id

///|
pub fn Store::get_daily_log(
  self : Store,
  log_id : String,
) -> DailyLog? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "\{SELECT_DAILY_LOG_SQL} WHERE l.id = ?1")
  bind_str(stmt, 1, log_id)
  let mut res : DailyLog? = None
  try {
    if stmt.step() {
      res = Some(self.read_daily_log_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::find_daily_log_by_project_date(
  self : Store,
  project_id : String,
  log_date : String,
) -> DailyLog? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{SELECT_DAILY_LOG_SQL} WHERE l.project_id = ?1 AND l.log_date = ?2",
  )
  bind_str(stmt, 1, project_id)
  bind_str(stmt, 2, log_date)
  let mut res : DailyLog? = None
  try {
    if stmt.step() {
      res = Some(self.read_daily_log_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
fn Store::log_matches_area(
  self : Store,
  log_id : String,
  area_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT 1 FROM crew_entries WHERE log_id = ?1 AND area_id = ?2
      #|UNION SELECT 1 FROM equipment_entries WHERE log_id = ?1 AND area_id = ?2
      #|UNION SELECT 1 FROM material_deliveries WHERE log_id = ?1 AND area_id = ?2
      #|UNION SELECT 1 FROM progress_entries WHERE log_id = ?1 AND area_id = ?2
      #|UNION SELECT 1 FROM observations WHERE log_id = ?1 AND area_id = ?2
      #|UNION SELECT 1 FROM obstacles WHERE log_id = ?1 AND area_id = ?2
      #|UNION SELECT 1 FROM log_photos WHERE log_id = ?1 AND area_id = ?2
      #|LIMIT 1
    ),
  )
  bind_str(stmt, 1, log_id)
  bind_str(stmt, 2, area_id)
  let matched = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  matched
}

///|
pub fn Store::list_daily_logs(
  self : Store,
  user : AuthUser,
  project_id : String,
  area_id : String,
  date_from : String,
  date_to : String,
  status : String,
) -> Array[DailyLog] raise @plugin_kit.ApiFail {
  let allowed_projects = self.list_projects(user, "all")
  let allowed_ids : Map[String, Bool] = Map([])
  for p in allowed_projects {
    allowed_ids[p.id] = true
  }

  let stmt = prepare_stmt(
    self.conn,
    "\{SELECT_DAILY_LOG_SQL} ORDER BY l.log_date DESC, l.updated_at DESC",
  )
  let rows : Array[DailyLog] = []
  try {
    while stmt.step() {
      let item = self.read_daily_log_row(stmt)
      if !allowed_ids.contains(item.project_id) {
        continue
      }
      if project_id != "" && project_id != "all" && item.project_id != project_id {
        continue
      }
      if status != "" && status != "all" && item.status != status {
        continue
      }
      if date_from != "" && item.log_date < date_from {
        continue
      }
      if date_to != "" && item.log_date > date_to {
        continue
      }
      if area_id != "" && area_id != "all" && !self.log_matches_area(item.id, area_id) {
        continue
      }
      rows.push(item)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  rows
}

///|
fn Store::require_log_access(
  self : Store,
  log_id : String,
  user : AuthUser,
) -> (DailyLog, Project) raise @plugin_kit.ApiFail {
  let log = match self.get_daily_log(log_id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("施工日报不存在")
  }
  let proj = match self.get_project(log.project_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("所属项目不存在")
  }
  if !self.can_access_project(proj, user) {
    raise @plugin_kit.Forbidden("当前账号无权访问该项目日志")
  }
  (log, proj)
}

///|
fn Store::require_editable_log(
  self : Store,
  log_id : String,
  user : AuthUser,
) -> (DailyLog, Project) raise @plugin_kit.ApiFail {
  let (log, proj) = self.require_log_access(log_id, user)
  if log.status == "locked" {
    raise @plugin_kit.Conflict(
      "LOG_LOCKED",
      "日报已锁定归档，原始字段不可覆盖，请使用「锁后补录」追加更正记录",
    )
  }
  if !is_editable_status(log.status) {
    raise @plugin_kit.Conflict(
      "LOG_NOT_EDITABLE",
      "当前状态（\{log.status}）不可直接编辑，请先退回草稿后再修订",
    )
  }
  (log, proj)
}

///|
pub fn Store::get_daily_log_detail(
  self : Store,
  log_id : String,
  user : AuthUser,
) -> DailyLogDetail raise @plugin_kit.ApiFail {
  let (log, _) = self.require_log_access(log_id, user)

  let crew : Array[CrewEntry] = []
  let s_crew = prepare_stmt(
    self.conn,
    "SELECT id, log_id, area_id, area_name, team_name, trade, headcount, work_hours, overtime_hours, leader_name, notes, created_by, created_at FROM crew_entries WHERE log_id = ?1 ORDER BY created_at ASC",
  )
  bind_str(s_crew, 1, log_id)
  try {
    while s_crew.step() {
      crew.push({
        id: col_str(s_crew, 0),
        log_id: col_str(s_crew, 1),
        area_id: col_str(s_crew, 2),
        area_name: col_str(s_crew, 3),
        team_name: col_str(s_crew, 4),
        trade: col_str(s_crew, 5),
        headcount: col_int(s_crew, 6),
        work_hours: col_double(s_crew, 7),
        overtime_hours: col_double(s_crew, 8),
        leader_name: col_str(s_crew, 9),
        notes: col_str(s_crew, 10),
        created_by: col_int(s_crew, 11),
        created_at: col_str(s_crew, 12),
      })
    }
  } catch {
    _ => ()
  }
  s_crew.finalize() catch { _ => () }

  let equipment : Array[EquipmentEntry] = []
  let s_eq = prepare_stmt(
    self.conn,
    "SELECT id, log_id, area_id, area_name, equipment_name, model_spec, quantity, run_hours, idle_hours, operator_name, fuel_or_power, notes, created_by, created_at FROM equipment_entries WHERE log_id = ?1 ORDER BY created_at ASC",
  )
  bind_str(s_eq, 1, log_id)
  try {
    while s_eq.step() {
      equipment.push({
        id: col_str(s_eq, 0),
        log_id: col_str(s_eq, 1),
        area_id: col_str(s_eq, 2),
        area_name: col_str(s_eq, 3),
        equipment_name: col_str(s_eq, 4),
        model_spec: col_str(s_eq, 5),
        quantity: col_int(s_eq, 6),
        run_hours: col_double(s_eq, 7),
        idle_hours: col_double(s_eq, 8),
        operator_name: col_str(s_eq, 9),
        fuel_or_power: col_str(s_eq, 10),
        notes: col_str(s_eq, 11),
        created_by: col_int(s_eq, 12),
        created_at: col_str(s_eq, 13),
      })
    }
  } catch {
    _ => ()
  }
  s_eq.finalize() catch { _ => () }

  let materials : Array[MaterialDelivery] = []
  let s_mat = prepare_stmt(
    self.conn,
    "SELECT id, log_id, area_id, area_name, material_name, spec, quantity, unit, base_unit, conversion_factor, base_quantity, supplier_name, batch_no, inspected_status, notes, created_by, created_at FROM material_deliveries WHERE log_id = ?1 ORDER BY created_at ASC",
  )
  bind_str(s_mat, 1, log_id)
  try {
    while s_mat.step() {
      materials.push({
        id: col_str(s_mat, 0),
        log_id: col_str(s_mat, 1),
        area_id: col_str(s_mat, 2),
        area_name: col_str(s_mat, 3),
        material_name: col_str(s_mat, 4),
        spec: col_str(s_mat, 5),
        quantity: col_double(s_mat, 6),
        unit: col_str(s_mat, 7),
        base_unit: col_str(s_mat, 8),
        conversion_factor: col_double(s_mat, 9),
        base_quantity: col_double(s_mat, 10),
        supplier_name: col_str(s_mat, 11),
        batch_no: col_str(s_mat, 12),
        inspected_status: col_str(s_mat, 13),
        notes: col_str(s_mat, 14),
        created_by: col_int(s_mat, 15),
        created_at: col_str(s_mat, 16),
      })
    }
  } catch {
    _ => ()
  }
  s_mat.finalize() catch { _ => () }

  let progress : Array[ProgressEntry] = []
  let s_prog = prepare_stmt(
    self.conn,
    "SELECT id, log_id, area_id, area_name, work_item, quantity, unit, planned_quantity, source_ref, location_detail, completion_pct, notes, created_by, created_at FROM progress_entries WHERE log_id = ?1 ORDER BY created_at ASC",
  )
  bind_str(s_prog, 1, log_id)
  try {
    while s_prog.step() {
      progress.push({
        id: col_str(s_prog, 0),
        log_id: col_str(s_prog, 1),
        area_id: col_str(s_prog, 2),
        area_name: col_str(s_prog, 3),
        work_item: col_str(s_prog, 4),
        quantity: col_double(s_prog, 5),
        unit: col_str(s_prog, 6),
        planned_quantity: col_double(s_prog, 7),
        source_ref: col_str(s_prog, 8),
        location_detail: col_str(s_prog, 9),
        completion_pct: col_double(s_prog, 10),
        notes: col_str(s_prog, 11),
        created_by: col_int(s_prog, 12),
        created_at: col_str(s_prog, 13),
      })
    }
  } catch {
    _ => ()
  }
  s_prog.finalize() catch { _ => () }

  let observations : Array[Observation] = []
  let s_obs = prepare_stmt(
    self.conn,
    "SELECT id, log_id, area_id, area_name, obs_type, title, content, inspector_id, inspector_name, conclusion, directive_ref, created_by, created_at FROM observations WHERE log_id = ?1 ORDER BY created_at ASC",
  )
  bind_str(s_obs, 1, log_id)
  try {
    while s_obs.step() {
      observations.push({
        id: col_str(s_obs, 0),
        log_id: col_str(s_obs, 1),
        area_id: col_str(s_obs, 2),
        area_name: col_str(s_obs, 3),
        obs_type: col_str(s_obs, 4),
        title: col_str(s_obs, 5),
        content: col_str(s_obs, 6),
        inspector_id: col_int(s_obs, 7),
        inspector_name: col_str(s_obs, 8),
        conclusion: col_str(s_obs, 9),
        directive_ref: col_str(s_obs, 10),
        created_by: col_int(s_obs, 11),
        created_at: col_str(s_obs, 12),
      })
    }
  } catch {
    _ => ()
  }
  s_obs.finalize() catch { _ => () }

  let obstacles : Array[Obstacle] = []
  let s_ob = prepare_stmt(
    self.conn,
    "SELECT o.id, o.obstacle_no, o.log_id, l.log_date, o.project_id, p.name, o.area_id, o.area_name, o.category, o.severity, o.title, o.description, o.owner_id, o.owner_name, o.due_date, o.escalation_rule, o.status, o.impact_hours, o.resolution_notes, o.resolved_at, o.created_by, o.created_at, o.updated_at FROM obstacles o JOIN daily_logs l ON l.id = o.log_id JOIN projects p ON p.id = o.project_id WHERE o.log_id = ?1 ORDER BY o.created_at ASC",
  )
  bind_str(s_ob, 1, log_id)
  try {
    while s_ob.step() {
      obstacles.push({
        id: col_str(s_ob, 0),
        obstacle_no: col_str(s_ob, 1),
        log_id: col_str(s_ob, 2),
        log_date: col_str(s_ob, 3),
        project_id: col_str(s_ob, 4),
        project_name: col_str(s_ob, 5),
        area_id: col_str(s_ob, 6),
        area_name: col_str(s_ob, 7),
        category: col_str(s_ob, 8),
        severity: col_str(s_ob, 9),
        title: col_str(s_ob, 10),
        description: col_str(s_ob, 11),
        owner_id: col_int(s_ob, 12),
        owner_name: col_str(s_ob, 13),
        due_date: col_str(s_ob, 14),
        escalation_rule: col_str(s_ob, 15),
        status: col_str(s_ob, 16),
        impact_hours: col_double(s_ob, 17),
        resolution_notes: col_str(s_ob, 18),
        resolved_at: col_str(s_ob, 19),
        created_by: col_int(s_ob, 20),
        created_at: col_str(s_ob, 21),
        updated_at: col_str(s_ob, 22),
      })
    }
  } catch {
    _ => ()
  }
  s_ob.finalize() catch { _ => () }

  let photos : Array[LogPhoto] = []
  let s_ph = prepare_stmt(
    self.conn,
    "SELECT id, log_id, area_id, area_name, filename, stored_path, mime_type, file_size, sha256_digest, device_id, device_seq, captured_at, geo_lat, geo_lng, geo_accuracy_m, caption, category, sort_order, uploaded_by, uploaded_name, created_at FROM log_photos WHERE log_id = ?1 ORDER BY sort_order ASC, created_at ASC",
  )
  bind_str(s_ph, 1, log_id)
  try {
    while s_ph.step() {
      photos.push({
        id: col_str(s_ph, 0),
        log_id: col_str(s_ph, 1),
        area_id: col_str(s_ph, 2),
        area_name: col_str(s_ph, 3),
        filename: col_str(s_ph, 4),
        stored_path: col_str(s_ph, 5),
        mime_type: col_str(s_ph, 6),
        file_size: col_int(s_ph, 7),
        sha256_digest: col_str(s_ph, 8),
        device_id: col_str(s_ph, 9),
        device_seq: col_str(s_ph, 10),
        captured_at: col_str(s_ph, 11),
        geo_lat: col_double(s_ph, 12),
        geo_lng: col_double(s_ph, 13),
        geo_accuracy_m: col_double(s_ph, 14),
        caption: col_str(s_ph, 15),
        category: col_str(s_ph, 16),
        sort_order: col_int(s_ph, 17),
        uploaded_by: col_int(s_ph, 18),
        uploaded_name: col_str(s_ph, 19),
        created_at: col_str(s_ph, 20),
      })
    }
  } catch {
    _ => ()
  }
  s_ph.finalize() catch { _ => () }

  let reviews : Array[LogReview] = []
  let s_rev = prepare_stmt(
    self.conn,
    "SELECT id, log_id, action, from_status, to_status, log_version, actor_id, actor_name, actor_role, comment, amend_date, original_log_date, field_name, old_value, new_value, reason, approver_id, approver_name, created_at FROM log_reviews WHERE log_id = ?1 ORDER BY created_at DESC",
  )
  bind_str(s_rev, 1, log_id)
  try {
    while s_rev.step() {
      reviews.push({
        id: col_str(s_rev, 0),
        log_id: col_str(s_rev, 1),
        action: col_str(s_rev, 2),
        from_status: col_str(s_rev, 3),
        to_status: col_str(s_rev, 4),
        log_version: col_int(s_rev, 5),
        actor_id: col_int(s_rev, 6),
        actor_name: col_str(s_rev, 7),
        actor_role: col_str(s_rev, 8),
        comment: col_str(s_rev, 9),
        amend_date: col_str(s_rev, 10),
        original_log_date: col_str(s_rev, 11),
        field_name: col_str(s_rev, 12),
        old_value: col_str(s_rev, 13),
        new_value: col_str(s_rev, 14),
        reason: col_str(s_rev, 15),
        approver_id: col_int(s_rev, 16),
        approver_name: col_str(s_rev, 17),
        created_at: col_str(s_rev, 18),
      })
    }
  } catch {
    _ => ()
  }
  s_rev.finalize() catch { _ => () }

  let audits : Array[AuditEvent] = []
  let s_aud = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, action, actor_id, actor_name, detail_json, created_at FROM audit_events WHERE entity_type = 'daily_log' AND entity_id = ?1 ORDER BY created_at DESC LIMIT 50",
  )
  bind_str(s_aud, 1, log_id)
  try {
    while s_aud.step() {
      audits.push({
        id: col_str(s_aud, 0),
        entity_type: col_str(s_aud, 1),
        entity_id: col_str(s_aud, 2),
        action: col_str(s_aud, 3),
        actor_id: col_int(s_aud, 4),
        actor_name: col_str(s_aud, 5),
        detail_json: col_str(s_aud, 6),
        created_at: col_str(s_aud, 7),
      })
    }
  } catch {
    _ => ()
  }
  s_aud.finalize() catch { _ => () }

  {
    log,
    crew,
    equipment,
    materials,
    progress,
    observations,
    obstacles,
    photos,
    reviews,
    audits,
  }
}

///|
fn merge_text_note(existing : String, incoming : String, actor : String) -> String {
  let inc = incoming.trim().to_owned()
  if inc == "" {
    return existing
  }
  let ex = existing.trim().to_owned()
  if ex == "" || ex == inc {
    return inc
  }
  if ex.contains(inc) {
    return ex
  }
  "\{ex}\n[\{actor} 合并补充] \{inc}"
}

///|
pub fn Store::create_or_merge_daily_log(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> (DailyLog, Bool) raise @plugin_kit.ApiFail {
  let project_id = json_str(body, "projectId", "").trim().to_owned()
  let log_date = json_str(body, "logDate", "").trim().to_owned()
  if project_id == "" {
    raise @plugin_kit.BadRequest("MISSING_PROJECT", "请选择项目")
  }
  if !is_valid_log_date(log_date) {
    raise @plugin_kit.BadRequest("INVALID_DATE", "日志日期格式必须为 YYYY-MM-DD")
  }
  let proj = match self.get_project(project_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("所选项目不存在")
  }
  if !self.can_access_project(proj, user) {
    raise @plugin_kit.Forbidden("无权为该项目创建日报")
  }

  let stoppage_minutes = json_int(body, "stoppageMinutes", 0)
  if stoppage_minutes < 0 {
    raise @plugin_kit.BadRequest("NEGATIVE_STOPPAGE", "停工分钟数不能为负")
  }
  let weather_condition = normalize_weather_condition(
    json_str(body, "weatherCondition", "cloudy"),
  )
  let summary = json_str(body, "summary", "").trim().to_owned()
  let safety_notes = json_str(body, "safetyNotes", "").trim().to_owned()
  let merge_draft = json_bool(body, "mergeDraft", false)

  // Enforce invariant: single primary log per (project_id, log_date)
  match self.find_daily_log_by_project_date(project_id, log_date) {
    Some(existing) => {
      if !merge_draft {
        raise @plugin_kit.Conflict(
          "DUPLICATE_LOG_DATE",
          "该项目在 \{log_date} 已存在主日报（\{existing.log_no}，v\{existing.version}）；如需多人协同合并草稿请启用 mergeDraft",
        )
      }
      if !is_editable_status(existing.status) {
        raise @plugin_kit.Conflict(
          "CANNOT_MERGE_NON_DRAFT",
          "该日期日报当前状态为 \{existing.status}，不可直接合并草稿",
        )
      }
      let next_ver = existing.version + 1
      let merged_summary = merge_text_note(
        existing.summary,
        summary,
        user.nickname,
      )
      let merged_safety = merge_text_note(
        existing.safety_notes,
        safety_notes,
        user.nickname,
      )
      let collabs = existing.collaborators
      if !collabs.contains(user.nickname) {
        collabs.push(user.nickname)
      }
      let now = @plugin_kit.now_iso()
      let stmt = prepare_stmt(
        self.conn,
        "UPDATE daily_logs SET version = ?1, summary = ?2, safety_notes = ?3, collaborators_json = ?4, updated_at = ?5 WHERE id = ?6",
      )
      bind_int(stmt, 1, next_ver)
      bind_str(stmt, 2, merged_summary)
      bind_str(stmt, 3, merged_safety)
      bind_str(stmt, 4, encode_string_list_json(collabs))
      bind_str(stmt, 5, now)
      bind_str(stmt, 6, existing.id)
      step_and_finalize(stmt)

      let _ = self.insert_log_review(
        existing.id,
        "merge",
        existing.status,
        existing.status,
        next_ver,
        user,
        "collaborator",
        "多人协同合并草稿，版本升至 v\{next_ver}",
        "",
        existing.log_date,
        "summary",
        existing.summary,
        merged_summary,
        "同日多人草稿合并",
        0,
        "",
      )
      self.append_audit(
        "daily_log",
        existing.id,
        "draft_merged",
        user.userid,
        user.nickname,
        "{\"version\":\{next_ver}}",
      )
      match self.get_daily_log(existing.id) {
        Some(updated) => return (updated, true)
        None => raise @plugin_kit.Internal("合并后读取日报失败")
      }
    }
    None => ()
  }

  // If setting severe weather stoppage during creation, verify authorization
  let mut ws_by : Int32 = 0
  let mut ws_name = ""
  let mut ws_at = ""
  let stoppage_reason = json_str(body, "stoppageReason", "").trim().to_owned()
  if stoppage_minutes > 0 && is_hazardous_weather(weather_condition) {
    if !self.can_authorize_weather_stop(proj, user) {
      raise @plugin_kit.Forbidden(
        "危险天气停工标记须由项目经理或授权角色发布",
      )
    }
    ws_by = user.userid
    ws_name = user.nickname
    ws_at = @plugin_kit.now_iso()
  }

  let id = next_id("log")
  let date_compact = log_date.replace(old="-", new="")
  let short_date = if date_compact.length() >= 8 {
    date_compact[2:8].to_owned()
  } else {
    date_compact
  }
  let code_prefix = if proj.code.length() >= 6 {
    proj.code[4:6].to_owned()
  } else {
    "SL"
  }
  let log_no = "LOG-\{code_prefix}-\{short_date}"
  let temp_min = json_double(body, "tempMinC", 20.0)
  let temp_max = json_double(body, "tempMaxC", 28.0)
  let wind_level = {
    let w = json_str(body, "windLevel", "3级").trim().to_owned()
    if w == "" { "3级" } else { w }
  }
  let work_start = {
    let s = json_str(body, "workStartTime", "07:30").trim().to_owned()
    if s == "" { "07:30" } else { s }
  }
  let work_end = {
    let e = json_str(body, "workEndTime", "17:30").trim().to_owned()
    if e == "" { "17:30" } else { e }
  }
  let source_key = json_str(body, "sourceKey", "").trim().to_owned()
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO daily_logs (id, log_no, project_id, log_date, status, version, weather_condition, temp_min_c, temp_max_c, wind_level, work_start_time, work_end_time, stoppage_minutes, stoppage_reason, weather_stop_authorized_by, weather_stop_authorized_name, weather_stop_authorized_at, summary, safety_notes, author_id, author_name, collaborators_json, source_key, created_at, updated_at)
      #|VALUES (?1, ?2, ?3, ?4, 'draft', 1, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?22)
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, log_no)
  bind_str(stmt, 3, project_id)
  bind_str(stmt, 4, log_date)
  bind_str(stmt, 5, weather_condition)
  bind_double(stmt, 6, temp_min)
  bind_double(stmt, 7, temp_max)
  bind_str(stmt, 8, wind_level)
  bind_str(stmt, 9, work_start)
  bind_str(stmt, 10, work_end)
  bind_int(stmt, 11, stoppage_minutes)
  bind_str(stmt, 12, stoppage_reason)
  bind_int(stmt, 13, ws_by)
  bind_str(stmt, 14, ws_name)
  bind_str(stmt, 15, ws_at)
  bind_str(stmt, 16, summary)
  bind_str(stmt, 17, safety_notes)
  bind_int(stmt, 18, user.userid)
  bind_str(stmt, 19, user.nickname)
  bind_str(stmt, 20, encode_string_list_json([user.nickname]))
  bind_str(stmt, 21, source_key)
  bind_str(stmt, 22, now)
  step_and_finalize(stmt)

  self.append_audit(
    "daily_log",
    id,
    "create",
    user.userid,
    user.nickname,
    "{\"logNo\":\"\{log_no}\",\"logDate\":\"\{log_date}\"}",
  )
  match self.get_daily_log(id) {
    Some(created) => (created, false)
    None => raise @plugin_kit.Internal("创建日报后读取失败")
  }
}

///|
pub fn Store::update_daily_log(
  self : Store,
  log_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> DailyLog raise @plugin_kit.ApiFail {
  let (existing, proj) = self.require_editable_log(log_id, user)
  let expected_ver = json_int(body, "expectedVersion", 0)
  let allow_merge = json_bool(body, "merge", false)

  if expected_ver > 0 && expected_ver != existing.version && !allow_merge {
    raise @plugin_kit.Conflict(
      "VERSION_CONFLICT",
      "日报版本已更新至 v\{existing.version}（本地为 v\{expected_ver}），请刷新或选择协同合并以保留输入",
    )
  }

  let weather_condition = match body.get("weatherCondition") {
    Some(String(s)) if s.trim().to_owned() != "" =>
      normalize_weather_condition(s)
    _ => existing.weather_condition
  }
  let temp_min = json_double(body, "tempMinC", existing.temp_min_c)
  let temp_max = json_double(body, "tempMaxC", existing.temp_max_c)
  let wind_level = json_str(body, "windLevel", existing.wind_level)
  let work_start = json_str(body, "workStartTime", existing.work_start_time)
  let work_end = json_str(body, "workEndTime", existing.work_end_time)
  let stoppage_minutes = json_int(
    body,
    "stoppageMinutes",
    existing.stoppage_minutes,
  )
  if stoppage_minutes < 0 {
    raise @plugin_kit.BadRequest("NEGATIVE_STOPPAGE", "停工分钟数不能为负")
  }
  let stoppage_reason = json_str(
    body,
    "stoppageReason",
    existing.stoppage_reason,
  )

  if stoppage_minutes != existing.stoppage_minutes &&
    stoppage_minutes > 0 &&
    is_hazardous_weather(weather_condition) &&
    !self.can_authorize_weather_stop(proj, user) {
    raise @plugin_kit.Forbidden(
      "危险天气停工标记须由项目经理或授权角色发布",
    )
  }

  let incoming_summary = json_str(body, "summary", existing.summary)
  let incoming_safety = json_str(body, "safetyNotes", existing.safety_notes)
  let final_summary = if allow_merge && expected_ver > 0 && expected_ver != existing.version {
    merge_text_note(existing.summary, incoming_summary, user.nickname)
  } else {
    incoming_summary
  }
  let final_safety = if allow_merge && expected_ver > 0 && expected_ver != existing.version {
    merge_text_note(existing.safety_notes, incoming_safety, user.nickname)
  } else {
    incoming_safety
  }

  let collabs = existing.collaborators
  if !collabs.contains(user.nickname) {
    collabs.push(user.nickname)
  }
  let next_ver = existing.version + 1
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE daily_logs
      #|SET version = ?1, weather_condition = ?2, temp_min_c = ?3, temp_max_c = ?4,
      #|    wind_level = ?5, work_start_time = ?6, work_end_time = ?7,
      #|    stoppage_minutes = ?8, stoppage_reason = ?9, summary = ?10,
      #|    safety_notes = ?11, collaborators_json = ?12, updated_at = ?13
      #|WHERE id = ?14
    ),
  )
  bind_int(stmt, 1, next_ver)
  bind_str(stmt, 2, weather_condition)
  bind_double(stmt, 3, temp_min)
  bind_double(stmt, 4, temp_max)
  bind_str(stmt, 5, wind_level)
  bind_str(stmt, 6, work_start)
  bind_str(stmt, 7, work_end)
  bind_int(stmt, 8, stoppage_minutes)
  bind_str(stmt, 9, stoppage_reason)
  bind_str(stmt, 10, final_summary)
  bind_str(stmt, 11, final_safety)
  bind_str(stmt, 12, encode_string_list_json(collabs))
  bind_str(stmt, 13, now)
  bind_str(stmt, 14, log_id)
  step_and_finalize(stmt)

  if allow_merge && expected_ver > 0 && expected_ver != existing.version {
    let _ = self.insert_log_review(
      log_id,
      "merge",
      existing.status,
      existing.status,
      next_ver,
      user,
      "collaborator",
      "并发编辑已协同合并为 v\{next_ver}",
      "",
      existing.log_date,
      "summary",
      existing.summary,
      final_summary,
      "版本冲突协同合并",
      0,
      "",
    )
  }

  self.append_audit(
    "daily_log",
    log_id,
    "update",
    user.userid,
    user.nickname,
    "{\"version\":\{next_ver}}",
  )
  match self.get_daily_log(log_id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("更新后读取日报失败")
  }
}

///|
fn Store::resolve_area_name(
  self : Store,
  project_id : String,
  area_id : String,
  fallback_name : String,
) -> (String, String) {
  let clean_id = area_id.trim().to_owned()
  let clean_name = fallback_name.trim().to_owned()
  if clean_id != "" {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT id, name FROM areas WHERE id = ?1 AND project_id = ?2",
    ) catch {
      _ => return (clean_id, clean_name)
    }
    bind_str(stmt, 1, clean_id)
    bind_str(stmt, 2, project_id)
    let mut found_name = clean_name
    if (stmt.step() catch { _ => false }) {
      found_name = col_str(stmt, 1)
    }
    stmt.finalize() catch { _ => () }
    return (clean_id, found_name)
  }
  ("", clean_name)
}

///|
fn Store::bump_log_version(
  self : Store,
  log : DailyLog,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let collabs = log.collaborators
  if !collabs.contains(user.nickname) {
    collabs.push(user.nickname)
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE daily_logs SET version = version + 1, collaborators_json = ?1, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(stmt, 1, encode_string_list_json(collabs))
  bind_str(stmt, 2, @plugin_kit.now_iso())
  bind_str(stmt, 3, log.id)
  step_and_finalize(stmt)
}

///|
pub fn Store::add_crew_entry(
  self : Store,
  log_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> CrewEntry raise @plugin_kit.ApiFail {
  let (log, _) = self.require_editable_log(log_id, user)
  let team_name = json_str(body, "teamName", "").trim().to_owned()
  if team_name == "" {
    raise @plugin_kit.BadRequest("MISSING_TEAM", "班组名称不能为空")
  }
  let headcount = json_int(body, "headcount", 0)
  let work_hours = json_double(body, "workHours", 0.0)
  let overtime_hours = json_double(body, "overtimeHours", 0.0)
  if headcount < 0 || work_hours < 0.0 || overtime_hours < 0.0 {
    raise @plugin_kit.BadRequest(
      "NEGATIVE_CREW_VALUE",
      "班组人数、正常工时与加班工时均不能为负",
    )
  }
  let (area_id, area_name) = self.resolve_area_name(
    log.project_id,
    json_str(body, "areaId", ""),
    json_str(body, "areaName", ""),
  )
  let id = next_id("crew")
  let trade = json_str(body, "trade", "").trim().to_owned()
  let leader_name = json_str(body, "leaderName", "").trim().to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO crew_entries (id, log_id, area_id, area_name, team_name, trade, headcount, work_hours, overtime_hours, leader_name, notes, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, log_id)
  bind_str(stmt, 3, area_id)
  bind_str(stmt, 4, area_name)
  bind_str(stmt, 5, team_name)
  bind_str(stmt, 6, trade)
  bind_int(stmt, 7, headcount)
  bind_double(stmt, 8, round2(work_hours))
  bind_double(stmt, 9, round2(overtime_hours))
  bind_str(stmt, 10, leader_name)
  bind_str(stmt, 11, notes)
  bind_int(stmt, 12, user.userid)
  bind_str(stmt, 13, now)
  step_and_finalize(stmt)

  self.bump_log_version(log, user)
  self.append_audit(
    "daily_log",
    log_id,
    "add_crew",
    user.userid,
    user.nickname,
    "{\"team\":\"\{team_name}\",\"headcount\":\{headcount}}",
  )
  {
    id,
    log_id,
    area_id,
    area_name,
    team_name,
    trade,
    headcount,
    work_hours: round2(work_hours),
    overtime_hours: round2(overtime_hours),
    leader_name,
    notes,
    created_by: user.userid,
    created_at: now,
  }
}

///|
pub fn Store::add_equipment_entry(
  self : Store,
  log_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> EquipmentEntry raise @plugin_kit.ApiFail {
  let (log, _) = self.require_editable_log(log_id, user)
  let equipment_name = json_str(body, "equipmentName", "").trim().to_owned()
  if equipment_name == "" {
    raise @plugin_kit.BadRequest("MISSING_EQUIPMENT", "机械名称不能为空")
  }
  let quantity = json_int(body, "quantity", 1)
  let run_hours = json_double(body, "runHours", 0.0)
  let idle_hours = json_double(body, "idleHours", 0.0)
  if quantity < 0 || run_hours < 0.0 || idle_hours < 0.0 {
    raise @plugin_kit.BadRequest(
      "NEGATIVE_EQUIPMENT_VALUE",
      "机械台数、运行时长与闲置时长均不能为负",
    )
  }
  let (area_id, area_name) = self.resolve_area_name(
    log.project_id,
    json_str(body, "areaId", ""),
    json_str(body, "areaName", ""),
  )
  let id = next_id("eq")
  let model_spec = json_str(body, "modelSpec", "").trim().to_owned()
  let operator_name = json_str(body, "operatorName", "").trim().to_owned()
  let fuel_or_power = json_str(body, "fuelOrPower", "").trim().to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO equipment_entries (id, log_id, area_id, area_name, equipment_name, model_spec, quantity, run_hours, idle_hours, operator_name, fuel_or_power, notes, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, log_id)
  bind_str(stmt, 3, area_id)
  bind_str(stmt, 4, area_name)
  bind_str(stmt, 5, equipment_name)
  bind_str(stmt, 6, model_spec)
  bind_int(stmt, 7, quantity)
  bind_double(stmt, 8, round2(run_hours))
  bind_double(stmt, 9, round2(idle_hours))
  bind_str(stmt, 10, operator_name)
  bind_str(stmt, 11, fuel_or_power)
  bind_str(stmt, 12, notes)
  bind_int(stmt, 13, user.userid)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)

  self.bump_log_version(log, user)
  {
    id,
    log_id,
    area_id,
    area_name,
    equipment_name,
    model_spec,
    quantity,
    run_hours: round2(run_hours),
    idle_hours: round2(idle_hours),
    operator_name,
    fuel_or_power,
    notes,
    created_by: user.userid,
    created_at: now,
  }
}

///|
pub fn Store::add_material_delivery(
  self : Store,
  log_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> MaterialDelivery raise @plugin_kit.ApiFail {
  let (log, _) = self.require_editable_log(log_id, user)
  let material_name = json_str(body, "materialName", "").trim().to_owned()
  if material_name == "" {
    raise @plugin_kit.BadRequest("MISSING_MATERIAL", "材料名称不能为空")
  }
  let quantity = json_double(body, "quantity", -1.0)
  if quantity < 0.0 {
    raise @plugin_kit.BadRequest("NEGATIVE_MATERIAL_QTY", "材料到场数量不能为负")
  }
  let raw_unit = json_str(body, "unit", "").trim().to_owned()
  if raw_unit == "" {
    raise @plugin_kit.BadRequest("MISSING_UNIT", "必须填写材料计量单位")
  }
  let (unit, base_unit, conversion_factor, base_quantity) = normalize_material_unit(
    raw_unit,
    quantity,
  )
  let (area_id, area_name) = self.resolve_area_name(
    log.project_id,
    json_str(body, "areaId", ""),
    json_str(body, "areaName", ""),
  )
  let id = next_id("mat")
  let spec = json_str(body, "spec", "").trim().to_owned()
  let supplier_name = json_str(body, "supplierName", "").trim().to_owned()
  let batch_no = json_str(body, "batchNo", "").trim().to_owned()
  let inspected_status = match json_str(body, "inspectedStatus", "passed") {
    "pending" | "passed" | "rejected" as s => s
    _ => "passed"
  }
  let notes = json_str(body, "notes", "").trim().to_owned()
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO material_deliveries (id, log_id, area_id, area_name, material_name, spec, quantity, unit, base_unit, conversion_factor, base_quantity, supplier_name, batch_no, inspected_status, notes, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, log_id)
  bind_str(stmt, 3, area_id)
  bind_str(stmt, 4, area_name)
  bind_str(stmt, 5, material_name)
  bind_str(stmt, 6, spec)
  bind_double(stmt, 7, round4(quantity))
  bind_str(stmt, 8, unit)
  bind_str(stmt, 9, base_unit)
  bind_double(stmt, 10, conversion_factor)
  bind_double(stmt, 11, base_quantity)
  bind_str(stmt, 12, supplier_name)
  bind_str(stmt, 13, batch_no)
  bind_str(stmt, 14, inspected_status)
  bind_str(stmt, 15, notes)
  bind_int(stmt, 16, user.userid)
  bind_str(stmt, 17, now)
  step_and_finalize(stmt)

  self.bump_log_version(log, user)
  {
    id,
    log_id,
    area_id,
    area_name,
    material_name,
    spec,
    quantity: round4(quantity),
    unit,
    base_unit,
    conversion_factor,
    base_quantity,
    supplier_name,
    batch_no,
    inspected_status,
    notes,
    created_by: user.userid,
    created_at: now,
  }
}

///|
pub fn Store::add_progress_entry(
  self : Store,
  log_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> ProgressEntry raise @plugin_kit.ApiFail {
  let (log, _) = self.require_editable_log(log_id, user)
  let work_item = json_str(body, "workItem", "").trim().to_owned()
  let unit = json_str(body, "unit", "").trim().to_owned()
  let source_ref = json_str(body, "sourceRef", "").trim().to_owned()
  let (area_id, area_name) = self.resolve_area_name(
    log.project_id,
    json_str(body, "areaId", ""),
    json_str(body, "areaName", ""),
  )
  if work_item == "" {
    raise @plugin_kit.BadRequest("MISSING_WORK_ITEM", "工序/分项名称不能为空")
  }
  if unit == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_PROGRESS_UNIT",
      "完成量必须绑定明确的计量单位（如 m³、t、m²），禁止只写“已完成”",
    )
  }
  if area_name == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_PROGRESS_LOCATION",
      "完成量必须绑定楼栋/区域位置",
    )
  }
  if source_ref == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_PROGRESS_SOURCE",
      "完成量必须填写核验来源（如过磅单号、实测记录表编号）",
    )
  }
  let quantity = json_double(body, "quantity", -1.0)
  let planned_quantity = json_double(body, "plannedQuantity", 0.0)
  if quantity < 0.0 || planned_quantity < 0.0 {
    raise @plugin_kit.BadRequest(
      "NEGATIVE_PROGRESS_QTY",
      "完成量与计划量均不能为负",
    )
  }
  let completion_pct = if planned_quantity > 0.0 {
    let pct = round2(quantity / planned_quantity * 100.0)
    if pct > 100.0 { 100.0 } else { pct }
  } else {
    round2(json_double(body, "completionPct", 100.0))
  }
  let id = next_id("prog")
  let location_detail = json_str(body, "locationDetail", "").trim().to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO progress_entries (id, log_id, area_id, area_name, work_item, quantity, unit, planned_quantity, source_ref, location_detail, completion_pct, notes, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, log_id)
  bind_str(stmt, 3, area_id)
  bind_str(stmt, 4, area_name)
  bind_str(stmt, 5, work_item)
  bind_double(stmt, 6, round4(quantity))
  bind_str(stmt, 7, unit)
  bind_double(stmt, 8, round4(planned_quantity))
  bind_str(stmt, 9, source_ref)
  bind_str(stmt, 10, location_detail)
  bind_double(stmt, 11, completion_pct)
  bind_str(stmt, 12, notes)
  bind_int(stmt, 13, user.userid)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)

  self.bump_log_version(log, user)
  {
    id,
    log_id,
    area_id,
    area_name,
    work_item,
    quantity: round4(quantity),
    unit,
    planned_quantity: round4(planned_quantity),
    source_ref,
    location_detail,
    completion_pct,
    notes,
    created_by: user.userid,
    created_at: now,
  }
}

///|
pub fn Store::add_observation(
  self : Store,
  log_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Observation raise @plugin_kit.ApiFail {
  let (log, _) = self.require_log_access(log_id, user)
  if log.status == "locked" {
    raise @plugin_kit.Conflict(
      "LOG_LOCKED",
      "日报已锁定归档，不可追加原始旁站记录",
    )
  }
  let title = json_str(body, "title", "").trim().to_owned()
  let content = json_str(body, "content", "").trim().to_owned()
  if title == "" || content == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_OBSERVATION",
      "监理记录标题与内容不能为空",
    )
  }
  let obs_type = match json_str(body, "obsType", "side_station") {
    "side_station" | "witness_sampling" | "concealed_acceptance" | "verbal_directive" as t =>
      t
    _ => "side_station"
  }
  let conclusion = match json_str(body, "conclusion", "normal") {
    "normal" | "follow_up" | "rectify" as c => c
    _ => "normal"
  }
  let (area_id, area_name) = self.resolve_area_name(
    log.project_id,
    json_str(body, "areaId", ""),
    json_str(body, "areaName", ""),
  )
  let id = next_id("obs")
  let directive_ref = json_str(body, "directiveRef", "").trim().to_owned()
  let inspector_id = json_int(body, "inspectorId", user.userid)
  let inspector_name = {
    let n = json_str(body, "inspectorName", "").trim().to_owned()
    if n == "" { user.nickname } else { n }
  }
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO observations (id, log_id, area_id, area_name, obs_type, title, content, inspector_id, inspector_name, conclusion, directive_ref, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, log_id)
  bind_str(stmt, 3, area_id)
  bind_str(stmt, 4, area_name)
  bind_str(stmt, 5, obs_type)
  bind_str(stmt, 6, title)
  bind_str(stmt, 7, content)
  bind_int(stmt, 8, inspector_id)
  bind_str(stmt, 9, inspector_name)
  bind_str(stmt, 10, conclusion)
  bind_str(stmt, 11, directive_ref)
  bind_int(stmt, 12, user.userid)
  bind_str(stmt, 13, now)
  step_and_finalize(stmt)

  self.bump_log_version(log, user)
  {
    id,
    log_id,
    area_id,
    area_name,
    obs_type,
    title,
    content,
    inspector_id,
    inspector_name,
    conclusion,
    directive_ref,
    created_by: user.userid,
    created_at: now,
  }
}

///|
pub fn Store::add_obstacle(
  self : Store,
  log_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Obstacle raise @plugin_kit.ApiFail {
  let (log, _) = self.require_log_access(log_id, user)
  if log.status == "locked" {
    raise @plugin_kit.Conflict(
      "LOG_LOCKED",
      "日报已锁定归档，不可在原日志新增阻碍",
    )
  }
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("MISSING_OBSTACLE_TITLE", "阻碍事项标题不能为空")
  }
  let impact_hours = json_double(body, "impactHours", 0.0)
  if impact_hours < 0.0 {
    raise @plugin_kit.BadRequest("NEGATIVE_IMPACT_HOURS", "影响工时不能为负")
  }
  let category = match json_str(body, "category", "weather") {
    "weather" | "material" | "design" | "safety" | "equipment" | "labor" | "permit" as c =>
      c
    _ => "weather"
  }
  let severity = match json_str(body, "severity", "medium") {
    "low" | "medium" | "high" | "critical" as s => s
    _ => "medium"
  }
  let (area_id, area_name) = self.resolve_area_name(
    log.project_id,
    json_str(body, "areaId", ""),
    json_str(body, "areaName", ""),
  )

  let cnt_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM obstacles WHERE log_id = ?1",
  )
  bind_str(cnt_stmt, 1, log_id)
  let mut seq : Int32 = 1
  if (cnt_stmt.step() catch { _ => false }) {
    seq = col_int(cnt_stmt, 0) + 1
  }
  cnt_stmt.finalize() catch { _ => () }

  let date_compact = log.log_date.replace(old="-", new="")
  let short_date = if date_compact.length() >= 8 {
    date_compact[2:8].to_owned()
  } else {
    date_compact
  }
  let seq_str = if seq < 10 { "0\{seq}" } else { "\{seq}" }
  let raw_no = json_str(body, "obstacleNo", "").trim().to_owned()
  let obstacle_no = if raw_no != "" {
    raw_no
  } else {
    "OBS-\{short_date}-\{seq_str}"
  }

  let id = next_id("ob")
  let description = json_str(body, "description", "").trim().to_owned()
  let owner_id = json_int(body, "ownerId", user.userid)
  let owner_name = {
    let n = json_str(body, "ownerName", "").trim().to_owned()
    if n == "" { user.nickname } else { n }
  }
  let due_date = json_str(body, "dueDate", log.log_date).trim().to_owned()
  let escalation_rule = json_str(
    body,
    "escalationRule",
    "逾期 4 小时自动升级至项目经理",
  )
    .trim()
    .to_owned()
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO obstacles (id, obstacle_no, log_id, project_id, area_id, area_name, category, severity, title, description, owner_id, owner_name, due_date, escalation_rule, status, impact_hours, resolution_notes, resolved_at, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'open', ?15, '', '', ?16, ?17, ?17)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, obstacle_no)
  bind_str(stmt, 3, log_id)
  bind_str(stmt, 4, log.project_id)
  bind_str(stmt, 5, area_id)
  bind_str(stmt, 6, area_name)
  bind_str(stmt, 7, category)
  bind_str(stmt, 8, severity)
  bind_str(stmt, 9, title)
  bind_str(stmt, 10, description)
  bind_int(stmt, 11, owner_id)
  bind_str(stmt, 12, owner_name)
  bind_str(stmt, 13, due_date)
  bind_str(stmt, 14, escalation_rule)
  bind_double(stmt, 15, round2(impact_hours))
  bind_int(stmt, 16, user.userid)
  bind_str(stmt, 17, now)
  step_and_finalize(stmt)

  self.bump_log_version(log, user)
  self.append_audit(
    "daily_log",
    log_id,
    "add_obstacle",
    user.userid,
    user.nickname,
    "{\"obstacleNo\":\"\{obstacle_no}\",\"severity\":\"\{severity}\"}",
  )
  {
    id,
    obstacle_no,
    log_id,
    log_date: log.log_date,
    project_id: log.project_id,
    project_name: log.project_name,
    area_id,
    area_name,
    category,
    severity,
    title,
    description,
    owner_id,
    owner_name,
    due_date,
    escalation_rule,
    status: "open",
    impact_hours: round2(impact_hours),
    resolution_notes: "",
    resolved_at: "",
    created_by: user.userid,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::list_obstacles(
  self : Store,
  user : AuthUser,
  project_id : String,
  status : String,
  severity : String,
) -> Array[Obstacle] raise @plugin_kit.ApiFail {
  let allowed_projects = self.list_projects(user, "all")
  let allowed_ids : Map[String, Bool] = Map([])
  for p in allowed_projects {
    allowed_ids[p.id] = true
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT o.id, o.obstacle_no, o.log_id, l.log_date, o.project_id, p.name, o.area_id, o.area_name, o.category, o.severity, o.title, o.description, o.owner_id, o.owner_name, o.due_date, o.escalation_rule, o.status, o.impact_hours, o.resolution_notes, o.resolved_at, o.created_by, o.created_at, o.updated_at FROM obstacles o JOIN daily_logs l ON l.id = o.log_id JOIN projects p ON p.id = o.project_id ORDER BY CASE o.status WHEN 'escalated' THEN 0 WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 ELSE 3 END, o.updated_at DESC",
  )
  let out : Array[Obstacle] = []
  try {
    while stmt.step() {
      let pid = col_str(stmt, 4)
      let st = col_str(stmt, 16)
      let sev = col_str(stmt, 9)
      if !allowed_ids.contains(pid) {
        continue
      }
      if project_id != "" && project_id != "all" && pid != project_id {
        continue
      }
      if status != "" && status != "all" && st != status {
        continue
      }
      if severity != "" && severity != "all" && sev != severity {
        continue
      }
      out.push({
        id: col_str(stmt, 0),
        obstacle_no: col_str(stmt, 1),
        log_id: col_str(stmt, 2),
        log_date: col_str(stmt, 3),
        project_id: pid,
        project_name: col_str(stmt, 5),
        area_id: col_str(stmt, 6),
        area_name: col_str(stmt, 7),
        category: col_str(stmt, 8),
        severity: sev,
        title: col_str(stmt, 10),
        description: col_str(stmt, 11),
        owner_id: col_int(stmt, 12),
        owner_name: col_str(stmt, 13),
        due_date: col_str(stmt, 14),
        escalation_rule: col_str(stmt, 15),
        status: st,
        impact_hours: col_double(stmt, 17),
        resolution_notes: col_str(stmt, 18),
        resolved_at: col_str(stmt, 19),
        created_by: col_int(stmt, 20),
        created_at: col_str(stmt, 21),
        updated_at: col_str(stmt, 22),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::update_obstacle(
  self : Store,
  obstacle_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Obstacle raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT o.id, o.obstacle_no, o.log_id, l.log_date, o.project_id, p.name, o.area_id, o.area_name, o.category, o.severity, o.title, o.description, o.owner_id, o.owner_name, o.due_date, o.escalation_rule, o.status, o.impact_hours, o.resolution_notes, o.resolved_at, o.created_by, o.created_at, o.updated_at FROM obstacles o JOIN daily_logs l ON l.id = o.log_id JOIN projects p ON p.id = o.project_id WHERE o.id = ?1",
  )
  bind_str(stmt, 1, obstacle_id)
  let mut found : Obstacle? = None
  if (stmt.step() catch { _ => false }) {
    found = Some({
      id: col_str(stmt, 0),
      obstacle_no: col_str(stmt, 1),
      log_id: col_str(stmt, 2),
      log_date: col_str(stmt, 3),
      project_id: col_str(stmt, 4),
      project_name: col_str(stmt, 5),
      area_id: col_str(stmt, 6),
      area_name: col_str(stmt, 7),
      category: col_str(stmt, 8),
      severity: col_str(stmt, 9),
      title: col_str(stmt, 10),
      description: col_str(stmt, 11),
      owner_id: col_int(stmt, 12),
      owner_name: col_str(stmt, 13),
      due_date: col_str(stmt, 14),
      escalation_rule: col_str(stmt, 15),
      status: col_str(stmt, 16),
      impact_hours: col_double(stmt, 17),
      resolution_notes: col_str(stmt, 18),
      resolved_at: col_str(stmt, 19),
      created_by: col_int(stmt, 20),
      created_at: col_str(stmt, 21),
      updated_at: col_str(stmt, 22),
    })
  }
  stmt.finalize() catch { _ => () }
  let cur = match found {
    Some(o) => o
    None => raise @plugin_kit.NotFound("阻碍事项不存在")
  }
  let _ = self.require_log_access(cur.log_id, user)

  let next_status = match json_str(body, "status", cur.status) {
    "open" | "in_progress" | "resolved" | "escalated" as s => s
    _ => cur.status
  }
  let owner_id = json_int(body, "ownerId", cur.owner_id)
  let owner_name = json_str(body, "ownerName", cur.owner_name)
  let due_date = json_str(body, "dueDate", cur.due_date)
  let resolution_notes = json_str(
    body,
    "resolutionNotes",
    cur.resolution_notes,
  )
  let now = @plugin_kit.now_iso()
  let resolved_at = if next_status == "resolved" {
    if cur.resolved_at == "" { now } else { cur.resolved_at }
  } else {
    ""
  }

  let u = prepare_stmt(
    self.conn,
    "UPDATE obstacles SET status = ?1, owner_id = ?2, owner_name = ?3, due_date = ?4, resolution_notes = ?5, resolved_at = ?6, updated_at = ?7 WHERE id = ?8",
  )
  bind_str(u, 1, next_status)
  bind_int(u, 2, owner_id)
  bind_str(u, 3, owner_name)
  bind_str(u, 4, due_date)
  bind_str(u, 5, resolution_notes)
  bind_str(u, 6, resolved_at)
  bind_str(u, 7, now)
  bind_str(u, 8, obstacle_id)
  step_and_finalize(u)

  self.append_audit(
    "daily_log",
    cur.log_id,
    "update_obstacle",
    user.userid,
    user.nickname,
    "{\"obstacleNo\":\"\{cur.obstacle_no}\",\"status\":\"\{next_status}\"}",
  )
  {
    ..cur,
    status: next_status,
    owner_id,
    owner_name,
    due_date,
    resolution_notes,
    resolved_at,
    updated_at: now,
  }
}

///|
pub fn Store::find_photo_by_device_seq(
  self : Store,
  log_id : String,
  device_id : String,
  device_seq : String,
) -> LogPhoto? raise @plugin_kit.ApiFail {
  if device_id == "" || device_seq == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, log_id, area_id, area_name, filename, stored_path, mime_type, file_size, sha256_digest, device_id, device_seq, captured_at, geo_lat, geo_lng, geo_accuracy_m, caption, category, sort_order, uploaded_by, uploaded_name, created_at FROM log_photos WHERE log_id = ?1 AND device_id = ?2 AND device_seq = ?3 LIMIT 1",
  )
  bind_str(stmt, 1, log_id)
  bind_str(stmt, 2, device_id)
  bind_str(stmt, 3, device_seq)
  let mut res : LogPhoto? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_str(stmt, 0),
      log_id: col_str(stmt, 1),
      area_id: col_str(stmt, 2),
      area_name: col_str(stmt, 3),
      filename: col_str(stmt, 4),
      stored_path: col_str(stmt, 5),
      mime_type: col_str(stmt, 6),
      file_size: col_int(stmt, 7),
      sha256_digest: col_str(stmt, 8),
      device_id: col_str(stmt, 9),
      device_seq: col_str(stmt, 10),
      captured_at: col_str(stmt, 11),
      geo_lat: col_double(stmt, 12),
      geo_lng: col_double(stmt, 13),
      geo_accuracy_m: col_double(stmt, 14),
      caption: col_str(stmt, 15),
      category: col_str(stmt, 16),
      sort_order: col_int(stmt, 17),
      uploaded_by: col_int(stmt, 18),
      uploaded_name: col_str(stmt, 19),
      created_at: col_str(stmt, 20),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::has_photo_digest(
  self : Store,
  log_id : String,
  sha256_digest : String,
) -> Bool {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM log_photos WHERE log_id = ?1 AND sha256_digest = ?2 LIMIT 1",
  ) catch {
    _ => return false
  }
  bind_str(stmt, 1, log_id)
  bind_str(stmt, 2, sha256_digest)
  let found = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::record_photo(
  self : Store,
  log_id : String,
  area_id_raw : String,
  area_name_raw : String,
  filename : String,
  stored_path : String,
  mime_type : String,
  file_size : Int32,
  sha256_digest : String,
  device_id : String,
  device_seq : String,
  captured_at : String,
  geo_lat : Double,
  geo_lng : Double,
  geo_accuracy_m : Double,
  caption : String,
  category : String,
  user : AuthUser,
) -> (LogPhoto, Bool) raise @plugin_kit.ApiFail {
  let (log, _) = self.require_editable_log(log_id, user)
  // 1. Idempotent retry by (log_id, device_id, device_seq): weak-network uploads never duplicate!
  match self.find_photo_by_device_seq(log_id, device_id, device_seq) {
    Some(existing) => return (existing, true)
    None => ()
  }
  // 2. Prevent identical image reuse within the same daily log
  if self.has_photo_digest(log_id, sha256_digest) {
    raise @plugin_kit.Conflict(
      "DUPLICATE_PHOTO_DIGEST",
      "检测到相同图片摘要（SHA-256 重复），禁止同图重复充数",
    )
  }

  let (area_id, area_name) = self.resolve_area_name(
    log.project_id,
    area_id_raw,
    area_name_raw,
  )
  let ord_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM log_photos WHERE log_id = ?1",
  )
  bind_str(ord_stmt, 1, log_id)
  let mut sort_order : Int32 = 1
  if (ord_stmt.step() catch { _ => false }) {
    sort_order = col_int(ord_stmt, 0)
  }
  ord_stmt.finalize() catch { _ => () }

  let id = next_id("ph")
  let now = @plugin_kit.now_iso()
  let cap_time = if captured_at == "" { now } else { captured_at }
  let cat = match category {
    "progress" | "weather" | "safety" | "material" | "concealed" | "obstacle" as c =>
      c
    _ => "progress"
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO log_photos (id, log_id, area_id, area_name, filename, stored_path, mime_type, file_size, sha256_digest, device_id, device_seq, captured_at, geo_lat, geo_lng, geo_accuracy_m, caption, category, sort_order, uploaded_by, uploaded_name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, log_id)
  bind_str(stmt, 3, area_id)
  bind_str(stmt, 4, area_name)
  bind_str(stmt, 5, filename)
  bind_str(stmt, 6, stored_path)
  bind_str(stmt, 7, mime_type)
  bind_int(stmt, 8, file_size)
  bind_str(stmt, 9, sha256_digest)
  bind_str(stmt, 10, device_id)
  bind_str(stmt, 11, device_seq)
  bind_str(stmt, 12, cap_time)
  bind_double(stmt, 13, geo_lat)
  bind_double(stmt, 14, geo_lng)
  bind_double(stmt, 15, geo_accuracy_m)
  bind_str(stmt, 16, caption)
  bind_str(stmt, 17, cat)
  bind_int(stmt, 18, sort_order)
  bind_int(stmt, 19, user.userid)
  bind_str(stmt, 20, user.nickname)
  bind_str(stmt, 21, now)
  step_and_finalize(stmt)

  self.bump_log_version(log, user)
  self.append_audit(
    "daily_log",
    log_id,
    "upload_photo",
    user.userid,
    user.nickname,
    "{\"photoId\":\"\{id}\",\"deviceSeq\":\"\{device_seq}\"}",
  )
  (
    {
      id,
      log_id,
      area_id,
      area_name,
      filename,
      stored_path,
      mime_type,
      file_size,
      sha256_digest,
      device_id,
      device_seq,
      captured_at: cap_time,
      geo_lat,
      geo_lng,
      geo_accuracy_m,
      caption,
      category: cat,
      sort_order,
      uploaded_by: user.userid,
      uploaded_name: user.nickname,
      created_at: now,
    },
    false,
  )
}

///|
pub fn Store::get_photo_by_id(
  self : Store,
  photo_id : String,
) -> LogPhoto? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, log_id, area_id, area_name, filename, stored_path, mime_type, file_size, sha256_digest, device_id, device_seq, captured_at, geo_lat, geo_lng, geo_accuracy_m, caption, category, sort_order, uploaded_by, uploaded_name, created_at FROM log_photos WHERE id = ?1",
  )
  bind_str(stmt, 1, photo_id)
  let mut res : LogPhoto? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_str(stmt, 0),
      log_id: col_str(stmt, 1),
      area_id: col_str(stmt, 2),
      area_name: col_str(stmt, 3),
      filename: col_str(stmt, 4),
      stored_path: col_str(stmt, 5),
      mime_type: col_str(stmt, 6),
      file_size: col_int(stmt, 7),
      sha256_digest: col_str(stmt, 8),
      device_id: col_str(stmt, 9),
      device_seq: col_str(stmt, 10),
      captured_at: col_str(stmt, 11),
      geo_lat: col_double(stmt, 12),
      geo_lng: col_double(stmt, 13),
      geo_accuracy_m: col_double(stmt, 14),
      caption: col_str(stmt, 15),
      category: col_str(stmt, 16),
      sort_order: col_int(stmt, 17),
      uploaded_by: col_int(stmt, 18),
      uploaded_name: col_str(stmt, 19),
      created_at: col_str(stmt, 20),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::reorder_photos(
  self : Store,
  log_id : String,
  photo_ids : Array[String],
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let (log, _) = self.require_editable_log(log_id, user)
  let mut idx : Int32 = 1
  for pid in photo_ids {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE log_photos SET sort_order = ?1 WHERE id = ?2 AND log_id = ?3",
    )
    bind_int(stmt, 1, idx)
    bind_str(stmt, 2, pid)
    bind_str(stmt, 3, log_id)
    step_and_finalize(stmt)
    idx = idx + 1
  }
  self.bump_log_version(log, user)
}

///|
fn Store::insert_log_review(
  self : Store,
  log_id : String,
  action : String,
  from_status : String,
  to_status : String,
  log_version : Int32,
  actor : AuthUser,
  actor_role : String,
  comment : String,
  amend_date : String,
  original_log_date : String,
  field_name : String,
  old_value : String,
  new_value : String,
  reason : String,
  approver_id : Int32,
  approver_name : String,
) -> LogReview raise @plugin_kit.ApiFail {
  let id = next_id("rev")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO log_reviews (id, log_id, action, from_status, to_status, log_version, actor_id, actor_name, actor_role, comment, amend_date, original_log_date, field_name, old_value, new_value, reason, approver_id, approver_name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, log_id)
  bind_str(stmt, 3, action)
  bind_str(stmt, 4, from_status)
  bind_str(stmt, 5, to_status)
  bind_int(stmt, 6, log_version)
  bind_int(stmt, 7, actor.userid)
  bind_str(stmt, 8, actor.nickname)
  bind_str(stmt, 9, actor_role)
  bind_str(stmt, 10, comment)
  bind_str(stmt, 11, amend_date)
  bind_str(stmt, 12, original_log_date)
  bind_str(stmt, 13, field_name)
  bind_str(stmt, 14, old_value)
  bind_str(stmt, 15, new_value)
  bind_str(stmt, 16, reason)
  bind_int(stmt, 17, approver_id)
  bind_str(stmt, 18, approver_name)
  bind_str(stmt, 19, now)
  step_and_finalize(stmt)

  {
    id,
    log_id,
    action,
    from_status,
    to_status,
    log_version,
    actor_id: actor.userid,
    actor_name: actor.nickname,
    actor_role,
    comment,
    amend_date,
    original_log_date,
    field_name,
    old_value,
    new_value,
    reason,
    approver_id,
    approver_name,
    created_at: now,
  }
}

///|
pub fn Store::authorize_weather_stop(
  self : Store,
  log_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> DailyLog raise @plugin_kit.ApiFail {
  let (log, proj) = self.require_log_access(log_id, user)
  if log.status == "locked" {
    raise @plugin_kit.Conflict("LOG_LOCKED", "已锁定日报不可修改停工字段")
  }
  if !self.can_authorize_weather_stop(proj, user) {
    raise @plugin_kit.Forbidden(
      "无危险天气停工授权权限（仅系统管理员、项目经理或指定停工授权人可发布）",
    )
  }
  let minutes = json_int(body, "stoppageMinutes", 0)
  if minutes <= 0 {
    raise @plugin_kit.BadRequest("INVALID_STOPPAGE", "停工分钟数必须大于 0")
  }
  let reason = json_str(body, "stoppageReason", "").trim().to_owned()
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "请填写危险天气停工原因")
  }
  let condition = normalize_weather_condition(
    json_str(body, "weatherCondition", "heavy_rain"),
  )
  let now = @plugin_kit.now_iso()
  let next_ver = log.version + 1
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE daily_logs SET version = ?1, weather_condition = ?2, stoppage_minutes = ?3, stoppage_reason = ?4, weather_stop_authorized_by = ?5, weather_stop_authorized_name = ?6, weather_stop_authorized_at = ?7, updated_at = ?7 WHERE id = ?8",
  )
  bind_int(stmt, 1, next_ver)
  bind_str(stmt, 2, condition)
  bind_int(stmt, 3, minutes)
  bind_str(stmt, 4, reason)
  bind_int(stmt, 5, user.userid)
  bind_str(stmt, 6, user.nickname)
  bind_str(stmt, 7, now)
  bind_str(stmt, 8, log_id)
  step_and_finalize(stmt)

  let _ = self.insert_log_review(
    log_id,
    "weather_stop",
    log.status,
    log.status,
    next_ver,
    user,
    "authorizer",
    "授权危险天气停工 \{minutes} 分钟",
    "",
    log.log_date,
    "stoppage_minutes",
    log.stoppage_minutes.to_string(),
    minutes.to_string(),
    reason,
    user.userid,
    user.nickname,
  )
  self.append_audit(
    "daily_log",
    log_id,
    "weather_stop",
    user.userid,
    user.nickname,
    "{\"minutes\":\{minutes},\"condition\":\"\{condition}\"}",
  )
  match self.get_daily_log(log_id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("更新天气停工后读取失败")
  }
}

///|
pub fn Store::submit_daily_log(
  self : Store,
  log_id : String,
  comment : String,
  user : AuthUser,
) -> DailyLog raise @plugin_kit.ApiFail {
  let (log, _) = self.require_log_access(log_id, user)
  if !can_transition_status(log.status, "submit") {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "当前状态（\{log.status}）不可提交审核",
    )
  }
  let now = @plugin_kit.now_iso()
  let next_ver = log.version + 1
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE daily_logs SET status = 'submitted', version = ?1, submitted_by = ?2, submitted_name = ?3, submitted_at = ?4, updated_at = ?4 WHERE id = ?5",
  )
  bind_int(stmt, 1, next_ver)
  bind_int(stmt, 2, user.userid)
  bind_str(stmt, 3, user.nickname)
  bind_str(stmt, 4, now)
  bind_str(stmt, 5, log_id)
  step_and_finalize(stmt)

  let _ = self.insert_log_review(
    log_id,
    "submit",
    log.status,
    "submitted",
    next_ver,
    user,
    "engineer",
    if comment == "" { "提交施工日报审核" } else { comment },
    "",
    log.log_date,
    "",
    "",
    "",
    "",
    0,
    "",
  )
  self.append_audit(
    "daily_log",
    log_id,
    "submit",
    user.userid,
    user.nickname,
    "{\"version\":\{next_ver}}",
  )
  self.enqueue_outbox(
    "daily_log.submitted",
    "{\"logId\":\"\{log_id}\",\"logNo\":\"\{log.log_no}\"}",
  )
  match self.get_daily_log(log_id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("提交后读取失败")
  }
}

///|
pub fn Store::review_daily_log(
  self : Store,
  log_id : String,
  decision : String,
  comment : String,
  user : AuthUser,
) -> DailyLog raise @plugin_kit.ApiFail {
  let (log, proj) = self.require_log_access(log_id, user)
  let can_review = user.is_admin ||
    user.is_supervisor ||
    proj.manager_id == user.userid ||
    proj.supervisor_id == user.userid
  if !can_review {
    raise @plugin_kit.Forbidden("仅监理工程师、项目经理或管理员可审核或退回日报")
  }
  let action = match decision.trim().to_owned().to_lower() {
    "approve" | "reviewed" => "approve"
    "return" | "returned" => "return"
    _ => raise @plugin_kit.BadRequest("INVALID_DECISION", "审核决定必须为 approve 或 return")
  }
  if !can_transition_status(log.status, action) {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "当前状态（\{log.status}）不可执行 \{action}",
    )
  }
  if action == "return" && comment.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("MISSING_RETURN_COMMENT", "退回修订必须填写原因")
  }
  let to_status = if action == "approve" { "reviewed" } else { "returned" }
  let next_ver = log.version + 1
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "UPDATE daily_logs SET status = ?1, version = ?2, reviewed_by = ?3, reviewed_name = ?4, reviewed_at = ?5, updated_at = ?5 WHERE id = ?6",
  )
  bind_str(stmt, 1, to_status)
  bind_int(stmt, 2, next_ver)
  bind_int(stmt, 3, user.userid)
  bind_str(stmt, 4, user.nickname)
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, log_id)
  step_and_finalize(stmt)

  let _ = self.insert_log_review(
    log_id,
    if action == "approve" { "review" } else { "return" },
    log.status,
    to_status,
    next_ver,
    user,
    if user.is_supervisor { "supervisor" } else { "manager" },
    if comment == "" { "审核通过" } else { comment },
    "",
    log.log_date,
    "",
    "",
    "",
    "",
    user.userid,
    user.nickname,
  )
  self.append_audit(
    "daily_log",
    log_id,
    to_status,
    user.userid,
    user.nickname,
    "{\"version\":\{next_ver},\"decision\":\"\{action}\"}",
  )
  match self.get_daily_log(log_id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("审核后读取失败")
  }
}

///|
pub fn Store::lock_daily_log(
  self : Store,
  log_id : String,
  comment : String,
  user : AuthUser,
) -> DailyLog raise @plugin_kit.ApiFail {
  let (log, proj) = self.require_log_access(log_id, user)
  let can_lock = user.is_admin || proj.manager_id == user.userid
  if !can_lock {
    raise @plugin_kit.Forbidden("仅项目经理或管理员可锁定归档日报")
  }
  if !can_transition_status(log.status, "lock") {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "仅「已审核」状态的日报可执行锁定归档（当前：\{log.status}）",
    )
  }
  let detail = self.get_daily_log_detail(log_id, user)
  let snap_hash = compute_log_snapshot_hash(
    log,
    detail.crew.length(),
    detail.equipment.length(),
    detail.materials.length(),
    detail.progress.length(),
    detail.obstacles.length(),
    detail.photos.length(),
  )
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE daily_logs SET status = 'locked', locked_by = ?1, locked_name = ?2, locked_at = ?3, pdf_snapshot_hash = ?4, updated_at = ?3 WHERE id = ?5",
  )
  bind_int(stmt, 1, user.userid)
  bind_str(stmt, 2, user.nickname)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, snap_hash)
  bind_str(stmt, 5, log_id)
  step_and_finalize(stmt)

  let _ = self.insert_log_review(
    log_id,
    "lock",
    log.status,
    "locked",
    log.version,
    user,
    "manager",
    if comment == "" { "锁定归档并生成不可变快照摘要" } else { comment },
    "",
    log.log_date,
    "",
    "",
    "",
    "",
    user.userid,
    user.nickname,
  )
  self.append_audit(
    "daily_log",
    log_id,
    "lock",
    user.userid,
    user.nickname,
    "{\"snapshotHash\":\"\{snap_hash}\"}",
  )
  match self.get_daily_log(log_id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("锁定后读取失败")
  }
}

///|
pub fn Store::amend_daily_log(
  self : Store,
  log_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> LogReview raise @plugin_kit.ApiFail {
  let (log, proj) = self.require_log_access(log_id, user)
  if log.status != "locked" {
    raise @plugin_kit.Conflict(
      "NOT_LOCKED",
      "仅已锁定日报支持锁后补录；草稿或退回状态请直接编辑",
    )
  }
  let field_name = json_str(body, "fieldName", "").trim().to_owned()
  let old_value = json_str(body, "oldValue", "").trim().to_owned()
  let new_value = json_str(body, "newValue", "").trim().to_owned()
  let reason = json_str(body, "reason", "").trim().to_owned()
  if field_name == "" || new_value == "" || reason == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_AMEND_FIELDS",
      "锁后补录必须填写字段名、新值与补录原因",
    )
  }
  let raw_amend_date = json_str(body, "amendDate", "").trim().to_owned()
  let amend_date = if is_valid_log_date(raw_amend_date) {
    raw_amend_date
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_sec())
  }
  let approver_id = json_int(
    body,
    "approverId",
    if proj.manager_id > 0 { proj.manager_id } else { user.userid },
  )
  let approver_name = {
    let n = json_str(body, "approverName", "").trim().to_owned()
    if n != "" {
      n
    } else if proj.manager_name != "" {
      proj.manager_name
    } else {
      user.nickname
    }
  }
  let comment = "补录日期 \{amend_date}（原日期 \{log.log_date}）：\{field_name} 由「\{old_value}」更正为「\{new_value}」"
  let rev = self.insert_log_review(
    log_id,
    "amend",
    "locked",
    "locked",
    log.version,
    user,
    "engineer",
    comment,
    amend_date,
    log.log_date,
    field_name,
    old_value,
    new_value,
    reason,
    approver_id,
    approver_name,
  )
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE daily_logs SET updated_at = ?1 WHERE id = ?2",
  )
  bind_str(stmt, 1, @plugin_kit.now_iso())
  bind_str(stmt, 2, log_id)
  step_and_finalize(stmt)

  self.append_audit(
    "daily_log",
    log_id,
    "amend",
    user.userid,
    user.nickname,
    "{\"amendDate\":\"\{amend_date}\",\"originalDate\":\"\{log.log_date}\",\"field\":\"\{field_name}\"}",
  )
  rev
}

///|
pub fn Store::get_dashboard_kpi(
  self : Store,
  project_id : String,
  date_from : String,
  date_to : String,
) -> DashboardKpi raise @plugin_kit.ApiFail {
  let admin_user : AuthUser = {
    userid: 0,
    nickname: "system",
    email: "",
    avatar: "",
    is_admin: true,
    is_supervisor: true,
    can_weather_stop: true,
    token: "",
  }
  let projects = self.list_projects(admin_user, "active")
  let logs = self.list_daily_logs(
    admin_user, project_id, "", date_from, date_to, "all",
  )
  let obstacles = self.list_obstacles(admin_user, project_id, "all", "all")

  let mut draft = 0
  let mut submitted = 0
  let mut reviewed = 0
  let mut locked = 0
  let mut returned = 0
  let mut total_headcount = 0
  let mut total_eq_hours = 0.0
  let mut total_stop_min = 0
  let mut total_photos = 0
  let mut photo_gap_days = 0

  for l in logs {
    match l.status {
      "draft" => draft = draft + 1
      "submitted" => submitted = submitted + 1
      "reviewed" => reviewed = reviewed + 1
      "locked" => locked = locked + 1
      "returned" => returned = returned + 1
      _ => ()
    }
    total_headcount = total_headcount + l.total_headcount
    total_eq_hours = total_eq_hours + l.total_equipment_hours
    total_stop_min = total_stop_min + l.stoppage_minutes
    total_photos = total_photos + l.photo_count
    if l.photo_count < 3 {
      photo_gap_days = photo_gap_days + 1
    }
  }

  let mut open_obs = 0
  let mut high_obs = 0
  for o in obstacles {
    if o.status != "resolved" {
      open_obs = open_obs + 1
      if o.severity == "high" || o.severity == "critical" {
        high_obs = high_obs + 1
      }
    }
  }

  {
    project_count: projects.length(),
    total_logs: logs.length(),
    draft_logs: draft,
    submitted_logs: submitted,
    reviewed_logs: reviewed,
    locked_logs: locked,
    returned_logs: returned,
    open_obstacles: open_obs,
    high_severity_obstacles: high_obs,
    total_headcount,
    total_equipment_hours: round2(total_eq_hours),
    total_stoppage_minutes: total_stop_min,
    total_photos,
    photo_gap_days,
  }
}

///|
pub fn Store::get_weekly_report(
  self : Store,
  user : AuthUser,
  project_id : String,
  week_start : String,
  week_end : String,
) -> Json raise @plugin_kit.ApiFail {
  let ws = if is_valid_log_date(week_start) { week_start } else { "2026-04-24" }
  let we = if is_valid_log_date(week_end) { week_end } else { "2026-04-30" }
  let logs = self.list_daily_logs(user, project_id, "", ws, we, "all")
  let obstacles = self.list_obstacles(user, project_id, "all", "all")

  let mut total_headcount = 0
  let mut total_crew_hours = 0.0
  let mut total_eq_hours = 0.0
  let mut total_stop_min = 0
  let mut total_photos = 0
  let mut locked_count = 0
  let photo_gaps : Array[Json] = []
  let progress_variances : Array[Json] = []

  for l in logs {
    total_headcount = total_headcount + l.total_headcount
    total_crew_hours = total_crew_hours + l.total_crew_hours
    total_eq_hours = total_eq_hours + l.total_equipment_hours
    total_stop_min = total_stop_min + l.stoppage_minutes
    total_photos = total_photos + l.photo_count
    if l.status == "locked" {
      locked_count = locked_count + 1
    }
    if l.photo_count < 3 {
      let g : Map[String, Json] = Map([])
      g["logId"] = Json::string(l.id)
      g["logNo"] = Json::string(l.log_no)
      g["logDate"] = Json::string(l.log_date)
      g["projectName"] = Json::string(l.project_name)
      g["photoCount"] = Json::number(l.photo_count.to_double())
      g["requiredMin"] = Json::number(3.0)
      g["shortfall"] = Json::number((3 - l.photo_count).to_double())
      photo_gaps.push(Json::object(g))
    }

    // Aggregate progress deviations for this log
    let s_prog = prepare_stmt(
      self.conn,
      "SELECT area_name, work_item, quantity, planned_quantity, unit, source_ref FROM progress_entries WHERE log_id = ?1",
    )
    bind_str(s_prog, 1, l.id)
    try {
      while s_prog.step() {
        let actual = col_double(s_prog, 2)
        let planned = col_double(s_prog, 3)
        let variance = round2(actual - planned)
        let pv : Map[String, Json] = Map([])
        pv["logId"] = Json::string(l.id)
        pv["logDate"] = Json::string(l.log_date)
        pv["projectName"] = Json::string(l.project_name)
        pv["areaName"] = Json::string(col_str(s_prog, 0))
        pv["workItem"] = Json::string(col_str(s_prog, 1))
        pv["actualQty"] = Json::number(actual)
        pv["plannedQty"] = Json::number(planned)
        pv["varianceQty"] = Json::number(variance)
        pv["unit"] = Json::string(col_str(s_prog, 4))
        pv["sourceRef"] = Json::string(col_str(s_prog, 5))
        progress_variances.push(Json::object(pv))
      }
    } catch {
      _ => ()
    }
    s_prog.finalize() catch { _ => () }
  }

  let open_obstacles : Array[Json] = []
  for o in obstacles {
    if o.status != "resolved" {
      open_obstacles.push(o.to_json())
    }
  }

  let denom_days : Int32 = 7
  let recorded_days = logs.length()
  let coverage_pct = if denom_days > 0 {
    round2(recorded_days.to_double() / denom_days.to_double() * 100.0)
  } else {
    0.0
  }

  let obj : Map[String, Json] = Map([])
  obj["weekStart"] = Json::string(ws)
  obj["weekEnd"] = Json::string(we)
  obj["projectId"] = Json::string(project_id)
  obj["denominatorDays"] = Json::number(denom_days.to_double())
  obj["recordedLogDays"] = Json::number(recorded_days.to_double())
  obj["logCoveragePct"] = Json::number(coverage_pct)
  obj["lockedCount"] = Json::number(locked_count.to_double())
  obj["totalHeadcount"] = Json::number(total_headcount.to_double())
  obj["totalCrewHours"] = Json::number(round2(total_crew_hours))
  obj["totalEquipmentHours"] = Json::number(round2(total_eq_hours))
  obj["totalStoppageMinutes"] = Json::number(total_stop_min.to_double())
  obj["totalPhotos"] = Json::number(total_photos.to_double())
  obj["photoGapCount"] = Json::number(photo_gaps.length().to_double())
  obj["photoGaps"] = Json::array(photo_gaps)
  obj["openObstacleCount"] = Json::number(open_obstacles.length().to_double())
  obj["openObstacles"] = Json::array(open_obstacles)
  obj["progressVariances"] = Json::array(progress_variances)
  obj["logs"] = Json::array(logs.map(fn(l) { l.to_json() }))
  Json::object(obj)
}

///|
pub fn Store::sync_offline_events(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let device_id = json_str(body, "deviceId", "").trim().to_owned()
  if device_id == "" {
    raise @plugin_kit.BadRequest("MISSING_DEVICE_ID", "离线同步必须提供 deviceId")
  }
  let raw_events = match body.get("events") {
    Some(Array(arr)) => arr
    _ => raise @plugin_kit.BadRequest("MISSING_EVENTS", "请提供 events 数组")
  }

  // Parse and sort events strictly by deviceSeq ascending
  let parsed : Array[(Int32, String, String, Map[String, Json])] = []
  for ev in raw_events {
    if ev is Object(m) {
      let seq = json_int(m, "deviceSeq", 0)
      let action = json_str(m, "action", "").trim().to_owned()
      let log_id = json_str(m, "logId", "").trim().to_owned()
      let payload = match m.get("payload") {
        Some(Object(pm)) => pm
        _ => Map([])
      }
      parsed.push((seq, action, log_id, payload))
    }
  }
  parsed.sort_by(fn(a, b) { a.0.compare(b.0) })

  let results : Array[Json] = []
  let mut applied = 0
  let mut deduplicated = 0
  let mut rejected = 0

  for item in parsed {
    let (seq, action, log_id, payload) = item
    // Check high-risk actions strictly forbidden offline
    if is_offline_blocked_action(action) {
      rejected = rejected + 1
      let r : Map[String, Json] = Map([])
      r["deviceSeq"] = Json::number(seq.to_double())
      r["action"] = Json::string(action)
      r["status"] = Json::string("rejected")
      r["code"] = Json::string("ONLINE_REQUIRED")
      r["message"] = Json::string("高风险签发/提交/审核/锁定/停工操作必须在线复核，禁止离线队列代提交")
      results.push(Json::object(r))
      continue
    }

    // Check idempotency in offline_sync_events
    let check_stmt = prepare_stmt(
      self.conn,
      "SELECT result_json FROM offline_sync_events WHERE device_id = ?1 AND device_seq = ?2",
    )
    bind_str(check_stmt, 1, device_id)
    bind_int(check_stmt, 2, seq)
    let mut prev_res : String? = None
    if (check_stmt.step() catch { _ => false }) {
      prev_res = Some(col_str(check_stmt, 0))
    }
    check_stmt.finalize() catch { _ => () }

    if prev_res is Some(_) {
      deduplicated = deduplicated + 1
      let r : Map[String, Json] = Map([])
      r["deviceSeq"] = Json::number(seq.to_double())
      r["action"] = Json::string(action)
      r["status"] = Json::string("deduplicated")
      results.push(Json::object(r))
      continue
    }

    // Execute allowed draft/field mutation
    let mut ok = true
    let mut err_code = ""
    let mut err_msg = ""
    try {
      match action {
        "draft_patch" => {
          payload["merge"] = Json::boolean(true)
          let _ = self.update_daily_log(log_id, payload, user)
        }
        "crew_add" => {
          let _ = self.add_crew_entry(log_id, payload, user)
        }
        "equipment_add" => {
          let _ = self.add_equipment_entry(log_id, payload, user)
        }
        "material_add" => {
          let _ = self.add_material_delivery(log_id, payload, user)
        }
        "progress_add" => {
          let _ = self.add_progress_entry(log_id, payload, user)
        }
        "obstacle_add" => {
          let _ = self.add_obstacle(log_id, payload, user)
        }
        "observation_add" => {
          let _ = self.add_observation(log_id, payload, user)
        }
        _ => {
          ok = false
          err_code = "UNSUPPORTED_OFFLINE_ACTION"
          err_msg = "不支持的离线动作类型：\{action}"
        }
      }
    } catch {
      e => {
        ok = false
        err_code = @plugin_kit.api_fail_code(e)
        err_msg = @plugin_kit.api_fail_message(e)
      }
    }

    if ok {
      applied = applied + 1
      let r : Map[String, Json] = Map([])
      r["deviceSeq"] = Json::number(seq.to_double())
      r["action"] = Json::string(action)
      r["status"] = Json::string("applied")
      let rj = Json::object(r)
      let ins = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO offline_sync_events (device_id, device_seq, action, log_id, result_json, synced_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
      )
      bind_str(ins, 1, device_id)
      bind_int(ins, 2, seq)
      bind_str(ins, 3, action)
      bind_str(ins, 4, log_id)
      bind_str(ins, 5, rj.stringify())
      bind_str(ins, 6, @plugin_kit.now_iso())
      step_and_finalize(ins)
      results.push(rj)
    } else {
      rejected = rejected + 1
      let r : Map[String, Json] = Map([])
      r["deviceSeq"] = Json::number(seq.to_double())
      r["action"] = Json::string(action)
      r["status"] = Json::string("rejected")
      r["code"] = Json::string(err_code)
      r["message"] = Json::string(err_msg)
      results.push(Json::object(r))
    }
  }

  let out : Map[String, Json] = Map([])
  out["deviceId"] = Json::string(device_id)
  out["applied"] = Json::number(applied.to_double())
  out["deduplicated"] = Json::number(deduplicated.to_double())
  out["rejected"] = Json::number(rejected.to_double())
  out["results"] = Json::array(results)
  Json::object(out)
}

///|
/// Export filtered daily logs as UTF-8 BOM CSV with formula injection protection
/// and optional personal-name desensitization.
pub fn Store::export_logs_csv(
  self : Store,
  user : AuthUser,
  project_id : String,
  date_from : String,
  date_to : String,
  status : String,
  desensitize : Bool,
) -> String raise @plugin_kit.ApiFail {
  let logs = self.list_daily_logs(
    user, project_id, "", date_from, date_to, status,
  )
  let buf = StringBuilder()
  buf.write_string("\u{FEFF}")
  buf.write_string(
    "日报编号,项目名称,标段,日期,时区,状态,版本,天气,停工分钟,总人数,总工时,机械台班小时,照片数,未闭阻碍数,填报人,审核人,锁定人,当日摘要\r\n",
  )
  for l in logs {
    let author = if desensitize {
      desensitize_name(l.author_name)
    } else {
      l.author_name
    }
    let reviewer = if desensitize {
      desensitize_name(l.reviewed_name)
    } else {
      l.reviewed_name
    }
    let locker = if desensitize {
      desensitize_name(l.locked_name)
    } else {
      l.locked_name
    }
    let cols : Array[String] = [
      l.log_no,
      l.project_name,
      l.section_name,
      l.log_date,
      l.project_timezone,
      l.status,
      "v\{l.version}",
      l.weather_condition,
      l.stoppage_minutes.to_string(),
      l.total_headcount.to_string(),
      l.total_crew_hours.to_string(),
      l.total_equipment_hours.to_string(),
      l.photo_count.to_string(),
      l.open_obstacle_count.to_string(),
      author,
      reviewer,
      locker,
      l.summary,
    ]
    let escaped = cols.map(fn(c) { @plugin_kit.csv_escape(c) })
    buf.write_string(escaped.join(","))
    buf.write_string("\r\n")
  }
  buf.to_string()
}

///|
/// UTF-8 BOM CSV import with preview, per-line error reporting, and sourceKey deduplication.
/// Expected columns: source_key,log_date,weather,temp_min,temp_max,wind_level,summary
pub fn Store::import_csv_logs(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let project_id = json_str(body, "projectId", "").trim().to_owned()
  let csv_raw = strip_utf8_bom(json_str(body, "csv", ""))
  let preview = json_bool(body, "preview", true)
  if project_id == "" {
    raise @plugin_kit.BadRequest("MISSING_PROJECT", "请选择导入目标项目")
  }
  let proj = match self.get_project(project_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("目标项目不存在")
  }
  if !self.can_access_project(proj, user) {
    raise @plugin_kit.Forbidden("无权向该项目导入日报")
  }

  let lines : Array[String] = []
  for seg in csv_raw.split("\n") {
    let trimmed = seg.trim().to_owned()
    if trimmed != "" {
      lines.push(trimmed)
    }
  }
  if lines.length() <= 1 {
    raise @plugin_kit.BadRequest(
      "EMPTY_CSV",
      "CSV 内容至少包含表头与一行数据（列：source_key,log_date,weather,temp_min,temp_max,wind_level,summary）",
    )
  }

  let seen_keys : Map[String, Bool] = Map([])
  let valid_rows : Array[Json] = []
  let error_rows : Array[Json] = []
  let mut duplicate_count = 0
  let mut imported_count = 0

  for i in 1..<lines.length() {
    let line_no = i + 1
    let cols = parse_csv_line(lines[i])
    if cols.length() < 3 {
      let er : Map[String, Json] = Map([])
      er["line"] = Json::number(line_no.to_double())
      er["reason"] = Json::string("列数不足（至少需 source_key,log_date,weather）")
      error_rows.push(Json::object(er))
      continue
    }
    let source_key = cols[0]
    let log_date = cols[1]
    let weather = normalize_weather_condition(cols[2])
    let temp_min = if cols.length() > 3 {
      @string.parse_double(cols[3]) catch { _ => 20.0 }
    } else {
      20.0
    }
    let temp_max = if cols.length() > 4 {
      @string.parse_double(cols[4]) catch { _ => 28.0 }
    } else {
      28.0
    }
    let wind_level = if cols.length() > 5 && cols[5] != "" {
      cols[5]
    } else {
      "3级"
    }
    let summary = if cols.length() > 6 { cols[6] } else { "" }

    if !is_valid_log_date(log_date) {
      let er : Map[String, Json] = Map([])
      er["line"] = Json::number(line_no.to_double())
      er["sourceKey"] = Json::string(source_key)
      er["reason"] = Json::string("日期格式非法：\{log_date}")
      error_rows.push(Json::object(er))
      continue
    }

    // Check in-batch & DB deduplication by source_key or (project_id, log_date)
    let mut is_dup = false
    if source_key != "" {
      if seen_keys.contains(source_key) {
        is_dup = true
      } else {
        seen_keys[source_key] = true
        let s = prepare_stmt(
          self.conn,
          "SELECT 1 FROM daily_logs WHERE project_id = ?1 AND source_key = ?2 LIMIT 1",
        )
        bind_str(s, 1, project_id)
        bind_str(s, 2, source_key)
        if (s.step() catch { _ => false }) {
          is_dup = true
        }
        s.finalize() catch { _ => () }
      }
    }
    if !is_dup && self.find_daily_log_by_project_date(project_id, log_date) is Some(_) {
      is_dup = true
    }

    if is_dup {
      duplicate_count = duplicate_count + 1
      let vr : Map[String, Json] = Map([])
      vr["line"] = Json::number(line_no.to_double())
      vr["sourceKey"] = Json::string(source_key)
      vr["logDate"] = Json::string(log_date)
      vr["status"] = Json::string("duplicate_skipped")
      valid_rows.push(Json::object(vr))
      continue
    }

    if !preview {
      let payload : Map[String, Json] = Map([])
      payload["projectId"] = Json::string(project_id)
      payload["logDate"] = Json::string(log_date)
      payload["weatherCondition"] = Json::string(weather)
      payload["tempMinC"] = Json::number(temp_min)
      payload["tempMaxC"] = Json::number(temp_max)
      payload["windLevel"] = Json::string(wind_level)
      payload["summary"] = Json::string(summary)
      payload["sourceKey"] = Json::string(source_key)
      let _ = self.create_or_merge_daily_log(payload, user)
      imported_count = imported_count + 1
    }

    let vr : Map[String, Json] = Map([])
    vr["line"] = Json::number(line_no.to_double())
    vr["sourceKey"] = Json::string(source_key)
    vr["logDate"] = Json::string(log_date)
    vr["weatherCondition"] = Json::string(weather)
    vr["summary"] = Json::string(summary)
    vr["status"] = Json::string(if preview { "ready" } else { "imported" })
    valid_rows.push(Json::object(vr))
  }

  let out : Map[String, Json] = Map([])
  out["preview"] = Json::boolean(preview)
  out["projectId"] = Json::string(project_id)
  out["validCount"] = Json::number(valid_rows.length().to_double())
  out["duplicateCount"] = Json::number(duplicate_count.to_double())
  out["errorCount"] = Json::number(error_rows.length().to_double())
  out["importedCount"] = Json::number(imported_count.to_double())
  out["rows"] = Json::array(valid_rows)
  out["errors"] = Json::array(error_rows)
  Json::object(out)
}
