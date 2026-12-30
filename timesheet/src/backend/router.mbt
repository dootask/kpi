///|
/// Shared application state and HTTP router for the DooTask Timesheet MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut dept_hook : ((String) -> (Array[DepartmentLite], Array[DepartmentLite]))?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    timezone=config.timezone,
    weekly_capacity=config.weekly_capacity,
    skip_seed=config.skip_seed,
  )
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.admin_user_ids,
    dev_bypass_auth=config.dev_bypass_auth,
  )
  let service_tokens = @plugin_kit.ServiceTokenManager::new(
    dootask_server=config.dootask_server,
    appid=config.app_id,
    secret=config.app_secret,
  )
  let downloads = @plugin_kit.ShortLinkStore::new()
  {
    config,
    store,
    auth,
    service_tokens,
    downloads,
    auth_hook: None,
    notify_hook: None,
    badge_hook: None,
    dept_hook: None,
  }
}

///|
pub fn AppState::close(self : AppState) -> Unit {
  self.store.close()
}

///|
pub fn AppState::set_auth_hook(
  self : AppState,
  hook : ((String) -> AuthUser?)?,
) -> Unit {
  self.auth_hook = hook
}

///|
pub fn AppState::set_notify_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_hook = hook
}

///|
pub fn AppState::set_badge_hook(
  self : AppState,
  hook : ((Int32, Int32) -> Unit)?,
) -> Unit {
  self.badge_hook = hook
}

///|
pub fn AppState::set_dept_hook(
  self : AppState,
  hook : ((String) -> (Array[DepartmentLite], Array[DepartmentLite]))?,
) -> Unit {
  self.dept_hook = hook
}

///|
async fn drain_body(body_reader : &@io.Reader) -> Unit {
  let _ = body_reader.read_all() catch { _ => return }
}

///|
async fn send_err(
  conn : @http.ServerConnection,
  err : @plugin_kit.ApiFail,
) -> Unit {
  let code = @plugin_kit.api_fail_code(err)
  let msg = @plugin_kit.api_fail_message(err)
  let status = @plugin_kit.api_fail_status(err)
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(msg)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn send_err_code(
  conn : @http.ServerConnection,
  status : Int32,
  code : String,
  msg : String,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(msg)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int32 = 2 * 1024 * 1024,
) -> Map[String, Json] raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return Map([])
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON")
  }
  match parsed {
    Object(m) => m
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON 对象")
  }
}

///|
async fn AppState::authenticate_request(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser raise @plugin_kit.ApiFail {
  if self.auth_hook is Some(hook) {
    match @plugin_kit.extract_bearer_token(headers) {
      None => raise @plugin_kit.Unauthorized("未提供有效的身份令牌")
      Some(tok) =>
        match hook(tok) {
          Some(u) => {
            if u.is_admin {
              self.store.record_known_admin_id(u.userid) catch { _ => () }
            }
            return u
          }
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
  let is_admin = if self.config.admin_user_ids.length() > 0 {
    self.config.admin_user_ids.contains(u.userid)
  } else {
    u.is_admin
  }
  if is_admin {
    self.store.record_known_admin_id(u.userid) catch { _ => () }
  }
  {
    userid: u.userid,
    nickname: if u.nickname.trim().to_owned() == "" {
      "用户#\{u.userid}"
    } else {
      u.nickname
    },
    email: u.email,
    avatar: normalize_avatar(u.userimg, self.config.dootask_server),
    is_admin,
    token: u.token,
  }
}

///|
/// Normalize both stripped (`/api/...`) and prefixed (`/apps/timesheet/api/...`) API paths.
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/timesheet/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/timesheet/api/") {
    return pathname[15:].to_owned()
  }
  pathname
}

///|
async fn AppState::resolve_approver_context(
  self : AppState,
  auth : AuthUser,
) -> (Bool, Array[DepartmentLite]) {
  let user_depts = self.list_user_departments(auth.token)
  let managed : Array[DepartmentLite] = []
  for d in user_depts {
    if d.owner_user_id == auth.userid {
      managed.push(d)
    }
  }
  let assigned = self.store.has_assigned_approvals(auth.userid) catch { _ => false }
  let is_approver = auth.is_admin || managed.length() > 0 || assigned
  (is_approver, managed)
}

///|
fn AppState::resolve_date_range(
  self : AppState,
  range_opt : String?,
  start_opt : String?,
  end_opt : String?,
) -> (String, String)? {
  let range = range_opt.unwrap_or("30d").trim().to_owned()
  if range == "week" {
    let start = get_week_start(
      today_ymd(timezone=self.config.timezone),
      timezone=self.config.timezone,
    )
    return Some((start, get_week_end(start)))
  }
  if range == "month" {
    return Some(get_month_range(timezone=self.config.timezone))
  }
  if range == "custom" {
    match (start_opt, end_opt) {
      (Some(s), Some(e)) if is_valid_ymd(s) && is_valid_ymd(e) && s <= e =>
        return Some((s, e))
      _ => return None
    }
  }
  Some(get_last_30_days_range(timezone=self.config.timezone))
}

///|
fn budget_status_label_zh(status : String) -> String {
  match status {
    "normal" => "正常"
    "warning" => "预警"
    "exceeded" => "已超支"
    _ => "未设预算"
  }
}

///|
fn workload_status_label_zh(status : String) -> String {
  match status {
    "low" => "偏低"
    "normal" => "正常"
    "saturated" => "饱和"
    "overloaded" => "超载"
    _ => status
  }
}

///|
fn build_csv(headers : Array[String], rows : Array[Array[String]]) -> String {
  let lines : Array[String] = [headers.map(@plugin_kit.csv_escape).join(",")]
  for r in rows {
    lines.push(r.map(@plugin_kit.csv_escape).join(","))
  }
  "\u{FEFF}" + lines.join("\r\n")
}

///|
/// Main HTTP request dispatcher for API routes and static SPA files.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_pathname)

  // Non-API routes -> static SPA server (missing /assets/* returns 404)
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/timesheet",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/timesheet",
          raw_pathname,
          true,
          req.headers,
          conn,
        )
      _ => send_err_code(conn, 405, "METHOD_NOT_ALLOWED", "Method not allowed")
    }
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)
  // segs[0] == "api"

  // ---- 1. Public unauthenticated endpoints ----

  // GET /api/health
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let data : Map[String, Json] = Map([])
    data["ok"] = Json::boolean(true)
    data["status"] = Json::string("ok")
    data["app"] = Json::string("timesheet")
    data["service"] = Json::string("timesheet")
    data["engine"] = Json::string("moonbit-native")
    data["version"] = Json::string(self.config.version)
    data["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // GET / HEAD /api/downloads/:token (60s one-time short link; 2nd GET returns 404)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // ---- 2. All remaining /api/* endpoints strictly require Bearer Token ----
  try {
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let (is_approver, managed_depts) = self.resolve_approver_context(user)
      let pending = if user.is_admin {
        self.store.count_pending_approvals()
      } else if is_approver {
        self.store.count_pending_approvals(approver_user_id=user.userid)
      } else {
        0
      }
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["weeklyCapacity"] = Json::number(self.store.weekly_capacity)
      res["isApprover"] = Json::boolean(is_approver)
      res["managedDepartments"] = Json::array(
        managed_depts.map(d => d.to_json()),
      )
      res["pendingApprovalsCount"] = Json::number(pending.to_double())
      res["botReady"] = Json::boolean(bot.token != "")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/projects
    if segs.length() == 2 && segs[1] == "projects" && req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.list_dootask_projects(user.token)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/projects/:projectId/tasks
    if segs.length() == 4 &&
      segs[1] == "projects" &&
      segs[3] == "tasks" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let pid = @string.parse_int(segs[2]) catch { _ => 0 }
      if pid <= 0 {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的项目 ID")
      }
      let items = self.list_dootask_project_tasks(user.token, pid)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(t => t.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ==================== Timer ====================

    // GET /api/timer
    if segs.length() == 2 && segs[1] == "timer" && req.meth == @http.Get {
      drain_body(body_reader)
      let timer = self.store.get_running_timer(user.userid)
      let res : Map[String, Json] = Map([])
      res["timer"] = match timer {
        Some(t) => t.to_json()
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/timer/start
    if segs.length() == 3 &&
      segs[1] == "timer" &&
      segs[2] == "start" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
      let project_id = json_int(body, "projectId", 0)
      let project_name = json_str(body, "projectName", "").trim().to_owned()
      let task_id = json_int(body, "taskId", 0)
      let task_name = json_str(body, "taskName", "").trim().to_owned()
      let note = json_str(body, "note", "")
      let billable = json_bool(body, "billable", true)
      if project_name == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请选择或填写项目名称")
      }
      if task_name == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请选择或填写任务名称")
      }
      let timer = self.store.start_running_timer(
        user,
        if project_id < 0 { 0 } else { project_id },
        project_name,
        if task_id < 0 { 0 } else { task_id },
        task_name,
        note,
        billable,
      )
      let res : Map[String, Json] = Map([])
      res["timer"] = timer.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/timer/stop
    if segs.length() == 3 &&
      segs[1] == "timer" &&
      segs[2] == "stop" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=128 * 1024)
      let note_override = json_opt_str(body, "note")
      let billable_override : Bool? = match body.get("billable") {
        Some(True) => Some(true)
        Some(False) => Some(false)
        _ => None
      }
      let (timer, added_hours, entry) = self.store.stop_running_timer(
        user,
        note_override,
        billable_override,
      )
      if entry.project_id > 0 && added_hours > 0.0 {
        let _ = self.check_and_notify_project_budget(
          entry.project_id.to_string(),
          Some(user.token),
        )
      }
      let res : Map[String, Json] = Map([])
      res["timer"] = timer.to_json()
      res["addedHours"] = Json::number(added_hours)
      res["entry"] = entry.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/timer/cancel
    if segs.length() == 3 &&
      segs[1] == "timer" &&
      segs[2] == "cancel" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let cancelled = self.store.cancel_running_timer(user.userid)
      let res : Map[String, Json] = Map([])
      res["cancelled"] = Json::boolean(cancelled)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ==================== Weekly Timesheet ====================

    // GET /api/timesheet?week=YYYY-MM-DD
    if segs.length() == 2 && segs[1] == "timesheet" && req.meth == @http.Get {
      drain_body(body_reader)
      let week_opt = match query.get("week") {
        Some(w) if w.trim().to_owned() != "" => {
          let clean = w.trim().to_owned()
          if !is_valid_ymd(clean) {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "无效的日期参数 week（格式需为 YYYY-MM-DD）",
            )
          }
          Some(clean)
        }
        _ => None
      }
      let data = self.store.build_weekly_timesheet_response(user, week_opt)
      @plugin_kit.send_json(conn, 200, data.to_json())
      return
    }

    // PUT /api/timesheet/entries
    if segs.length() == 3 &&
      segs[1] == "timesheet" &&
      segs[2] == "entries" &&
      req.meth == @http.Put {
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let week_opt = json_opt_str(body, "weekStart")
      let project_id = json_int(body, "projectId", 0)
      let project_name = json_str(body, "projectName", "").trim().to_owned()
      let task_id = json_int(body, "taskId", 0)
      let task_name = json_str(body, "taskName", "").trim().to_owned()
      let work_date = json_str(body, "workDate", "").trim().to_owned()
      let hours = json_double(body, "hours", -1.0)
      let billable = json_bool(body, "billable", true)
      let note = json_str(body, "note", "")
      let keep_zero_row = json_bool(body, "keepZeroRow", false)

      if project_name == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请填写项目名称")
      }
      if task_name == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请填写任务名称")
      }
      if !is_valid_ymd(work_date) {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的工作日期")
      }
      if hours < 0.0 || hours > 24.0 || hours.is_nan() {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "工时需在 0 ~ 24 小时之间")
      }

      let entry = self.store.upsert_time_entry(
        user,
        week_opt,
        if project_id < 0 { 0 } else { project_id },
        project_name,
        if task_id < 0 { 0 } else { task_id },
        task_name,
        work_date,
        hours,
        billable,
        note,
        keep_zero_row,
      )
      if project_id > 0 && hours > 0.0 {
        let _ = self.check_and_notify_project_budget(
          project_id.to_string(),
          Some(user.token),
        )
      }
      let target_w = match week_opt {
        Some(w) if is_valid_ymd(w) => w
        _ => work_date
      }
      let sheet = self.store.build_weekly_timesheet_response(
        user,
        Some(get_week_start(target_w, timezone=self.config.timezone)),
      )
      let res : Map[String, Json] = Map([])
      res["entry"] = match entry {
        Some(e) => e.to_json()
        None => Json::null()
      }
      res["timesheet"] = sheet.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/timesheet/rows
    if segs.length() == 3 &&
      segs[1] == "timesheet" &&
      segs[2] == "rows" &&
      req.meth == @http.Delete {
      let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
      let week_start = json_str(body, "weekStart", "").trim().to_owned()
      let project_id = json_int(body, "projectId", 0)
      let project_name = json_str(body, "projectName", "").trim().to_owned()
      let task_id = json_int(body, "taskId", 0)
      let task_name = json_str(body, "taskName", "").trim().to_owned()
      if !is_valid_ymd(week_start) || project_name == "" || task_name == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "参数无效")
      }
      let deleted = self.store.delete_timesheet_row(
        user,
        week_start,
        project_id,
        project_name,
        task_id,
        task_name,
      )
      let sheet = self.store.build_weekly_timesheet_response(
        user,
        Some(week_start),
      )
      let res : Map[String, Json] = Map([])
      res["deleted"] = Json::number(deleted.to_double())
      res["timesheet"] = sheet.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/timesheet/copy-previous
    if segs.length() == 3 &&
      segs[1] == "timesheet" &&
      segs[2] == "copy-previous" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let week_start = json_str(body, "weekStart", "").trim().to_owned()
      if !is_valid_ymd(week_start) {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "缺少有效的 weekStart 参数")
      }
      let copied = self.store.copy_previous_week_rows(user, week_start)
      let sheet = self.store.build_weekly_timesheet_response(
        user,
        Some(week_start),
      )
      let res : Map[String, Json] = Map([])
      res["copiedCount"] = Json::number(copied.to_double())
      res["timesheet"] = sheet.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/timesheet/submit
    if segs.length() == 3 &&
      segs[1] == "timesheet" &&
      segs[2] == "submit" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
      let week_start = match json_opt_str(body, "weekStart") {
        Some(w) if w.trim().to_owned() != "" => w.trim().to_owned()
        _ =>
          get_week_start(
            today_ymd(timezone=self.config.timezone),
            timezone=self.config.timezone,
          )
      }
      if !is_valid_ymd(week_start) {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的 weekStart 参数")
      }
      let resolved = self.resolve_submitter_approver(user.token, user.userid)
      let (ts, total_hours) = self.store.submit_timesheet(
        user,
        week_start,
        resolved.approver_user_id,
        resolved.department_name,
      )
      self.notify_admins_on_submit(
        user.userid,
        user.nickname,
        ts.week_start,
        total_hours,
        resolved.approver_user_id,
        resolved.department_name,
        Some(user.token),
      )
      let sheet = self.store.build_weekly_timesheet_response(
        user,
        Some(ts.week_start),
      )
      let res : Map[String, Json] = Map([])
      res["timesheet"] = sheet.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/timesheet/withdraw
    if segs.length() == 3 &&
      segs[1] == "timesheet" &&
      segs[2] == "withdraw" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
      let week_start = match json_opt_str(body, "weekStart") {
        Some(w) if w.trim().to_owned() != "" => w.trim().to_owned()
        _ =>
          get_week_start(
            today_ymd(timezone=self.config.timezone),
            timezone=self.config.timezone,
          )
      }
      if !is_valid_ymd(week_start) {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的 weekStart 参数")
      }
      let updated = self.store.withdraw_timesheet(user, week_start)
      self.sync_admin_badges()
      let sheet = self.store.build_weekly_timesheet_response(
        user,
        Some(updated.week_start),
      )
      let res : Map[String, Json] = Map([])
      res["timesheet"] = sheet.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/timesheet/suggested-tasks?week=YYYY-MM-DD
    if segs.length() == 3 &&
      segs[1] == "timesheet" &&
      segs[2] == "suggested-tasks" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let week_raw = match query.get("week") {
        Some(w) if w.trim().to_owned() != "" => w.trim().to_owned()
        _ => today_ymd(timezone=self.config.timezone)
      }
      if !is_valid_ymd(week_raw) {
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "无效的日期参数 week（格式需为 YYYY-MM-DD）",
        )
      }
      let week_start = get_week_start(week_raw, timezone=self.config.timezone)
      let sheet = self.store.build_weekly_timesheet_response(
        user,
        Some(week_start),
      )
      let (tasks, standalone) = self.list_dootask_recent_tasks(user.token)
      let res : Map[String, Json] = Map([])
      res["weekStart"] = Json::string(week_start)
      if standalone {
        res["items"] = Json::array([])
        res["standalone"] = Json::boolean(true)
        res["message"] = Json::string(
          "当前处于独立运行模式，请在工作台内打开以自动拉取项目任务",
        )
      } else {
        let items = build_suggested_tasks(
          tasks,
          user.userid,
          week_start,
          sheet.rows,
        )
        res["items"] = Json::array(items.map(i => i.to_json()))
        res["standalone"] = Json::boolean(false)
        if items.length() == 0 {
          res["message"] = Json::string("暂无可导入的进行中或近期任务")
        }
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/timesheet/import-tasks
    if segs.length() == 3 &&
      segs[1] == "timesheet" &&
      segs[2] == "import-tasks" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
      let week_start = json_str(body, "weekStart", "").trim().to_owned()
      if !is_valid_ymd(week_start) {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的周起始日期 weekStart")
      }
      let items : Array[ImportTaskInput] = []
      match body.get("items") {
        Some(Array(arr)) => {
          if arr.length() == 0 {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "请至少选择一个待导入任务")
          }
          if arr.length() > 100 {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "单次最多导入 100 条任务")
          }
          for elem in arr {
            if elem is Object(m) {
              let pname = json_str(m, "projectName", "").trim().to_owned()
              let ttitle = json_str(m, "taskTitle", "").trim().to_owned()
              if pname == "" || ttitle == "" {
                raise @plugin_kit.BadRequest("BAD_REQUEST", "导入参数无效")
              }
              let dh = json_double(m, "defaultHours", 0.0)
              if dh < 0.0 || dh > 24.0 || dh.is_nan() {
                raise @plugin_kit.BadRequest("BAD_REQUEST", "预填工时需在 0 ~ 24 小时之间")
              }
              items.push({
                project_id: json_int(m, "projectId", 0),
                project_name: pname,
                task_id: json_int(m, "taskId", 0),
                task_title: ttitle,
                billable: json_bool(m, "billable", true),
                default_day: json_opt_str(m, "defaultDay"),
                default_hours: dh,
              })
            }
          }
        }
        _ => raise @plugin_kit.BadRequest("BAD_REQUEST", "请至少选择一个待导入任务")
      }
      let (imported, skipped, touched) = self.store.import_tasks_to_week(
        user,
        week_start,
        items,
      )
      for pid in touched {
        let _ = self.check_and_notify_project_budget(
          pid.to_string(),
          Some(user.token),
        )
      }
      let sheet = self.store.build_weekly_timesheet_response(
        user,
        Some(week_start),
      )
      let res : Map[String, Json] = Map([])
      res["importedCount"] = Json::number(imported.to_double())
      res["skippedCount"] = Json::number(skipped.to_double())
      res["timesheet"] = sheet.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ==================== Approvals ====================

    // GET /api/approvals
    if segs.length() == 2 && segs[1] == "approvals" && req.meth == @http.Get {
      drain_body(body_reader)
      let (is_approver, _) = self.resolve_approver_context(user)
      if !is_approver {
        raise @plugin_kit.Forbidden("仅管理员或部门负责人可查看审批列表")
      }
      let status_opt = query.get("status")
      let week_opt = match query.get("week") {
        Some(w) if w.trim().to_owned() != "" => {
          let clean = w.trim().to_owned()
          if !is_valid_ymd(clean) {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的 week 参数")
          }
          Some(clean)
        }
        _ => None
      }
      let scope = query.get("scope").unwrap_or("all")
      let items = if user.is_admin {
        if scope == "mine" {
          self.store.list_approvals(
            status_filter?=status_opt,
            week_filter?=week_opt,
            approver_user_id=user.userid,
          )
        } else {
          self.store.list_approvals(
            status_filter?=status_opt,
            week_filter?=week_opt,
          )
        }
      } else {
        self.store.list_approvals(
          status_filter?=status_opt,
          week_filter?=week_opt,
          approver_user_id=user.userid,
        )
      }
      let pending = if user.is_admin {
        self.store.count_pending_approvals()
      } else {
        self.store.count_pending_approvals(approver_user_id=user.userid)
      }
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(i => i.to_json()))
      res["pendingCount"] = Json::number(pending.to_double())
      res["canViewAll"] = Json::boolean(user.is_admin)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/approvals/batch
    if segs.length() == 3 &&
      segs[1] == "approvals" &&
      segs[2] == "batch" &&
      req.meth == @http.Post {
      let (is_approver, _) = self.resolve_approver_context(user)
      if !is_approver {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("您无权执行批量审批操作")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
      let action = json_str(body, "action", "")
      if action != "approve" && action != "reject" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的批量操作类型")
      }
      let reason = json_opt_str(body, "reason")
      if action == "reject" && reason.unwrap_or("").trim().to_owned() == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "批量驳回时必须填写驳回原因")
      }
      let ids : Array[String] = []
      if body.get("ids") is Some(Array(arr)) {
        for elem in arr {
          if elem is String(s) && s.trim().to_owned() != "" {
            ids.push(s.trim().to_owned())
          }
        }
      }
      if ids.length() == 0 {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请至少选择一条周报")
      }
      if !user.is_admin {
        for id in ids {
          match self.store.get_timesheet_by_id(id) {
            Some(target) if target.approver_user_id != Some(user.userid) =>
              raise @plugin_kit.Forbidden("所选周报中包含非您直属负责审批的记录")
            _ => ()
          }
        }
      }
      let mut succeeded : Int32 = 0
      let errors : Array[Json] = []
      for id in ids {
        try {
          let updated = self.store.review_timesheet(id, user, action, reason)
          succeeded += 1
          self.notify_owner_on_review(
            updated.userid,
            user.nickname,
            updated.week_start,
            action,
            reason,
            Some(user.token),
          )
        } catch {
          err => {
            let eo : Map[String, Json] = Map([])
            eo["id"] = Json::string(id)
            eo["error"] = Json::string(
              @plugin_kit.api_fail_message(@plugin_kit.to_api_fail(err)),
            )
            errors.push(Json::object(eo))
          }
        }
      }
      let pending = if user.is_admin {
        self.store.count_pending_approvals()
      } else {
        self.store.count_pending_approvals(approver_user_id=user.userid)
      }
      let res : Map[String, Json] = Map([])
      res["succeeded"] = Json::number(succeeded.to_double())
      res["failed"] = Json::number(errors.length().to_double())
      res["errors"] = Json::array(errors)
      res["pendingCount"] = Json::number(pending.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/approvals/:id/(approve|reject|unlock)
    if segs.length() == 4 &&
      segs[1] == "approvals" &&
      (segs[3] == "approve" || segs[3] == "reject" || segs[3] == "unlock") &&
      req.meth == @http.Post {
      let id = @plugin_kit.url_decode(segs[2])
      let action = segs[3]
      let (is_approver, _) = self.resolve_approver_context(user)
      if !is_approver {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("您无权执行审批操作")
      }
      let target = match self.store.get_timesheet_by_id(id) {
        Some(t) => t
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("周报记录不存在")
        }
      }
      if !user.is_admin && target.approver_user_id != Some(user.userid) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("您无权审批非本人直属负责成员的周报")
      }
      let reason : String? = if action == "reject" {
        let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
        json_opt_str(body, "reason")
      } else {
        drain_body(body_reader)
        None
      }
      let updated = self.store.review_timesheet(id, user, action, reason)
      self.notify_owner_on_review(
        updated.userid,
        user.nickname,
        updated.week_start,
        action,
        reason,
        Some(user.token),
      )
      let pending = if user.is_admin {
        self.store.count_pending_approvals()
      } else {
        self.store.count_pending_approvals(approver_user_id=user.userid)
      }
      let res : Map[String, Json] = Map([])
      res["timesheet"] = updated.to_json()
      res["pendingCount"] = Json::number(pending.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ==================== Reports & Exports ====================

    // GET /api/reports/workload?week=YYYY-MM-DD
    if segs.length() == 3 &&
      segs[1] == "reports" &&
      segs[2] == "workload" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let week = match query.get("week") {
        Some(w) if w.trim().to_owned() != "" => {
          let clean = w.trim().to_owned()
          if !is_valid_ymd(clean) {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的 week 参数")
          }
          clean
        }
        _ =>
          get_week_start(
            today_ymd(timezone=self.config.timezone),
            timezone=self.config.timezone,
          )
      }
      let report = if user.is_admin {
        self.store.get_workload_report(week)
      } else {
        self.store.get_workload_report(week, only_user_id=user.userid)
      }
      let scope = if user.is_admin { "team" } else { "self" }
      @plugin_kit.send_json(conn, 200, report.to_json(scope))
      return
    }

    // GET /api/reports/projects?range=...&start=...&end=...
    if segs.length() == 3 &&
      segs[1] == "reports" &&
      segs[2] == "projects" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let (start_d, end_d) = match
        self.resolve_date_range(
          query.get("range"),
          query.get("start"),
          query.get("end"),
        ) {
        Some(pair) => pair
        None => raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的日期区间参数")
      }
      let report = if user.is_admin {
        self.store.get_project_report(start_d, end_d)
      } else {
        self.store.get_project_report(start_d, end_d, only_user_id=user.userid)
      }
      let scope = if user.is_admin { "team" } else { "self" }
      @plugin_kit.send_json(conn, 200, report.to_json(scope))
      return
    }

    // GET /api/reports/export-data?type=timesheet|workload|projects&week=...&range=...&start=...&end=...
    if segs.length() == 3 &&
      segs[1] == "reports" &&
      segs[2] == "export-data" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let export_type = query.get("type").unwrap_or("projects")
      let (from_date, to_date) = if export_type == "projects" {
        match
          self.resolve_date_range(
            query.get("range"),
            query.get("start"),
            query.get("end"),
          ) {
          Some(pair) => pair
          None => raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的导出日期区间")
        }
      } else {
        let w = match query.get("week") {
          Some(raw) if is_valid_ymd(raw) =>
            get_week_start(raw, timezone=self.config.timezone)
          _ =>
            get_week_start(
              today_ymd(timezone=self.config.timezone),
              timezone=self.config.timezone,
            )
        }
        (w, get_week_end(w))
      }
      let only_self = export_type == "timesheet" || !user.is_admin
      let details = if only_self {
        self.store.list_export_detail_rows(
          from_date,
          to_date,
          only_user_id=user.userid,
        )
      } else {
        self.store.list_export_detail_rows(from_date, to_date)
      }
      let proj_report = if only_self {
        self.store.get_project_report(
          from_date,
          to_date,
          only_user_id=user.userid,
        )
      } else {
        self.store.get_project_report(from_date, to_date)
      }
      let scope = if only_self { "self" } else { "team" }
      let res : Map[String, Json] = Map([])
      res["fromDate"] = Json::string(from_date)
      res["toDate"] = Json::string(to_date)
      res["detailRows"] = Json::array(details.map(d => d.to_json()))
      res["projectReport"] = proj_report.to_json(scope)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports (Frontend SheetJS Base64 .xlsx / .csv -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "timesheet-report.xlsx")
      let b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => s
        _ =>
          match json_opt_str(body, "content_base64") {
            Some(s) if s != "" => s
            _ =>
              raise @plugin_kit.BadRequest(
                "MISSING_FIELD",
                "缺少导出文件内容 contentBase64",
              )
          }
      }
      let mime = match json_opt_str(body, "mime") {
        Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
        _ =>
          match json_opt_str(body, "mimeType") {
            Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
            _ =>
              if filename.to_lower().has_suffix(".csv") {
                "text/csv; charset=utf-8"
              } else {
                XLSX_MIME
              }
          }
      }
      let token = self.downloads.create_base64(filename, b64, mime~)
      let safe_name = @plugin_kit.sanitize_filename(filename)
      let url = "/apps/timesheet/api/downloads/\{token}"
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string(url)
      res["downloadUrl"] = Json::string(url)
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      res["format"] = Json::string(
        if safe_name.to_lower().has_suffix(".csv") { "csv" } else { "xlsx" },
      )
      res["expiresIn"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/downloads/sign (Backwards-compatible CSV export or Base64 upload -> 60s short link)
    if segs.length() == 3 &&
      segs[1] == "downloads" &&
      segs[2] == "sign" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(
        body_reader,
        max_bytes=20 * 1024 * 1024,
      )
      let maybe_b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => Some(s)
        _ => json_opt_str(body, "content_base64")
      }
      if maybe_b64 is Some(b64) && b64 != "" {
        let filename = json_str(body, "filename", "timesheet-report.xlsx")
        let mime = json_str(body, "mime", XLSX_MIME)
        let token = self.downloads.create_base64(filename, b64, mime~)
        let safe_name = @plugin_kit.sanitize_filename(filename)
        let url = "/apps/timesheet/api/downloads/\{token}"
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string(url)
        res["downloadUrl"] = Json::string(url)
        res["token"] = Json::string(token)
        res["filename"] = Json::string(safe_name)
        res["format"] = Json::string("xlsx")
        res["expiresIn"] = Json::number(60.0)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      let export_type = json_str(body, "type", "")
      if export_type != "workload" &&
        export_type != "projects" &&
        export_type != "timesheet" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的导出参数")
      }

      let mut csv = ""
      let mut filename = "timesheet-export.csv"
      if export_type == "workload" {
        let target_week = match json_opt_str(body, "week") {
          Some(w) if is_valid_ymd(w) => w
          _ =>
            get_week_start(
              today_ymd(timezone=self.config.timezone),
              timezone=self.config.timezone,
            )
        }
        let report = if user.is_admin {
          self.store.get_workload_report(target_week)
        } else {
          self.store.get_workload_report(target_week, only_user_id=user.userid)
        }
        csv = build_csv(
          [
            "成员", "周起始日", "已填工时(h)", "可计费工时(h)", "周容量(h)",
            "负荷率(%)", "负荷状态", "周报状态",
          ],
          report.members.map(m => [
            m.user_name,
            m.week_start,
            m.total_hours.to_string(),
            m.billable_hours.to_string(),
            m.capacity.to_string(),
            m.utilization_pct.to_string(),
            workload_status_label_zh(m.workload_status),
            m.status,
          ]),
        )
        filename = "workload-\{report.week_start}.csv"
      } else if export_type == "projects" {
        let (start_d, end_d) = match
          self.resolve_date_range(
            json_opt_str(body, "range"),
            json_opt_str(body, "start"),
            json_opt_str(body, "end"),
          ) {
          Some(pair) => pair
          None => raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的导出日期区间")
        }
        let report = if user.is_admin {
          self.store.get_project_report(start_d, end_d)
        } else {
          self.store.get_project_report(start_d, end_d, only_user_id=user.userid)
        }
        csv = build_csv(
          [
            "项目名称", "统计区间", "区间工时(h)", "折合人天(8h/天)",
            "可计费工时(h)", "不可计费工时(h)", "可计费占比(%)", "参与人数",
            "预算工时(h)", "预算人天", "累计已耗(h)", "预算消耗率(%)",
            "预算状态", "估算人力成本(元)", "估算计费产值(元)",
          ],
          report.projects.map(p => [
            p.project_name,
            "\{report.start_date} ~ \{report.end_date}",
            p.total_hours.to_string(),
            p.man_days.to_string(),
            p.billable_hours.to_string(),
            p.non_billable_hours.to_string(),
            p.billable_pct.to_string(),
            p.member_count.to_string(),
            match p.budget_hours {
              Some(v) => v.to_string()
              None => ""
            },
            match p.budget_person_days {
              Some(v) => v.to_string()
              None => ""
            },
            p.all_time_hours.to_string(),
            match p.burn_pct {
              Some(v) => v.to_string()
              None => ""
            },
            budget_status_label_zh(p.budget_status),
            if p.cost_rate > 0.0 { p.estimated_cost.to_string() } else { "" },
            if p.billable_rate > 0.0 { p.estimated_revenue.to_string() } else { "" },
          ]),
        )
        filename = "projects-report-\{report.start_date}_\{report.end_date}.csv"
      } else {
        let target_week = match json_opt_str(body, "week") {
          Some(w) if is_valid_ymd(w) => w
          _ =>
            get_week_start(
              today_ymd(timezone=self.config.timezone),
              timezone=self.config.timezone,
            )
        }
        let sheet = self.store.build_weekly_timesheet_response(
          user,
          Some(target_week),
        )
        csv = build_csv(
          ["成员", "日期", "项目", "任务", "工时(h)", "可计费", "备注"],
          sheet.entries.map(e => [
            sheet.timesheet.user_name,
            e.work_date,
            e.project_name,
            e.task_name,
            e.hours.to_string(),
            if e.billable { "是" } else { "否" },
            e.note,
          ]),
        )
        filename = "timesheet-\{sheet.week_start}.csv"
      }

      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let url = "/apps/timesheet/api/downloads/\{token}"
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string(url)
      res["downloadUrl"] = Json::string(url)
      res["token"] = Json::string(token)
      res["filename"] = Json::string(filename)
      res["format"] = Json::string("csv")
      res["expiresIn"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ==================== Budgets ====================

    // GET /api/budgets
    if segs.length() == 2 && segs[1] == "budgets" && req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.store.list_project_budgets()
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(b => b.to_json()))
      res["canManage"] = Json::boolean(user.is_admin)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT / DELETE /api/budgets/:projectId
    if segs.length() == 3 && segs[1] == "budgets" {
      let project_id = @plugin_kit.url_decode(segs[2]).trim().to_owned()
      match req.meth {
        @http.Put => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          if project_id == "" {
            drain_body(body_reader)
            raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的项目 ID")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
          let pname = json_str(body, "projectName", "").trim().to_owned()
          let bh = json_double(body, "budgetHours", 0.0)
          let cr = json_double(body, "costRate", 0.0)
          let br = json_double(body, "billableRate", 0.0)
          let thresh = json_int(body, "alertThresholdPct", 80)
          let owner = json_opt_int(body, "ownerUserId")
          if pname == "" {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "请填写项目名称")
          }
          let saved = self.store.upsert_project_budget(
            project_id,
            pname,
            bh,
            cr,
            br,
            thresh,
            owner,
            Some(user.userid),
          )
          let res : Map[String, Json] = Map([])
          res["budget"] = saved.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !user.is_admin {
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          let deleted = self.store.delete_project_budget(project_id)
          if !deleted {
            raise @plugin_kit.NotFound("该项目尚未配置预算")
          }
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // ==================== Reminder Settings ====================

    // GET / PUT /api/settings/reminder
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "reminder" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          if !user.is_admin {
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          let cfg = self.store.get_reminder_config()
          let bot = self.store.get_bot_config()
          let res : Map[String, Json] = Map([])
          res["config"] = cfg.to_json()
          res["botReady"] = Json::boolean(bot.token != "")
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Put => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let prev = self.store.get_reminder_config()
          let enabled = json_bool(body, "enabled", prev.enabled)
          let dow = json_int(body, "dayOfWeek", prev.day_of_week)
          let time_str = json_str(body, "time", prev.time)
          let min_h = json_double(body, "minHours", prev.min_hours)
          if dow < 1 || dow > 7 {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的星期参数")
          }
          if !is_valid_hhmm(time_str) {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "时间格式需为 HH:mm")
          }
          if min_h < 0.0 || min_h > 168.0 || min_h.is_nan() {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "最低工时阈值无效")
          }
          if enabled {
            let _ = self.ensure_bot(Some(user.token))
          }
          let saved = self.store.save_reminder_config({
            enabled,
            day_of_week: dow,
            time: time_str,
            min_hours: min_h,
            last_sent_week: prev.last_sent_week,
            last_sent_at: prev.last_sent_at,
          })
          let bot = self.store.get_bot_config()
          let res : Map[String, Json] = Map([])
          res["config"] = saved.to_json()
          res["botReady"] = Json::boolean(bot.token != "")
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/settings/reminder/test
    if segs.length() == 4 &&
      segs[1] == "settings" &&
      segs[2] == "reminder" &&
      segs[3] == "test" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅管理员可执行此操作")
      }
      let sent = self.send_test_reminder(user.userid, Some(user.token))
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(sent)
      res["botReady"] = Json::boolean(bot.token != "")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ==================== Work Calendar Overrides ====================

    // GET / PUT /api/calendar
    if segs.length() == 2 && segs[1] == "calendar" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let year_opt : Int32? = match query.get("year") {
            Some(yr) if yr.trim().to_owned() != "" => {
              let parsed = @string.parse_int(yr.trim().to_owned()) catch {
                _ => -1
              }
              if parsed < 2000 || parsed > 2100 {
                raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的年份参数 year")
              }
              Some(parsed)
            }
            _ => None
          }
          let items = self.store.list_calendar_overrides(year?=year_opt)
          let cur_year = get_zoned_parts(
            @plugin_kit.now_ms(),
            timezone=self.config.timezone,
          ).year
          let res : Map[String, Json] = Map([])
          res["year"] = Json::number(year_opt.unwrap_or(cur_year).to_double())
          res["items"] = Json::array(items.map(i => i.to_json()))
          res["canManage"] = Json::boolean(user.is_admin)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Put => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let date = json_str(body, "date", "").trim().to_owned()
          let kind = json_str(body, "kind", "")
          let name = json_str(body, "name", "")
          let hours_opt = json_opt_double(body, "hours")
          if !is_valid_ymd(date) {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的日期（需为 YYYY-MM-DD）")
          }
          if kind != "holiday" && kind != "workday" {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的日历类型")
          }
          let item = self.store.upsert_calendar_override(
            date,
            kind,
            name,
            hours_opt,
            Some(user.userid),
          )
          let res : Map[String, Json] = Map([])
          res["item"] = item.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/calendar/preset
    if segs.length() == 3 &&
      segs[1] == "calendar" &&
      segs[2] == "preset" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅管理员可执行此操作")
      }
      let (inserted, total) = self.store.import_preset_2026_calendar(
        Some(user.userid),
      )
      let items = self.store.list_calendar_overrides(year=2026)
      let res : Map[String, Json] = Map([])
      res["inserted"] = Json::number(inserted.to_double())
      res["total"] = Json::number(total.to_double())
      res["items"] = Json::array(items.map(i => i.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/calendar/:date
    if segs.length() == 3 && segs[1] == "calendar" && req.meth == @http.Delete {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅管理员可执行此操作")
      }
      let date = @plugin_kit.url_decode(segs[2]).trim().to_owned()
      if !is_valid_ymd(date) {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的日期参数")
      }
      let deleted = self.store.delete_calendar_override(date)
      if !deleted {
        raise @plugin_kit.NotFound("该日期无日历覆盖项")
      }
      let res : Map[String, Json] = Map([])
      res["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found: \{api_path}")
  } catch {
    err => send_err(conn, @plugin_kit.to_api_fail(err))
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
