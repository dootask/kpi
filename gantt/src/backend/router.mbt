///|
/// Shared application state and HTTP router for DooTask Project Gantt MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut projects_raw_hook : ((String, Bool) -> Array[Json])?
  mut columns_raw_hook : ((String, Int32) -> Array[Json])?
  mut tasks_raw_hook : ((String, Int32) -> Array[Json])?
  mut task_update_hook : ((String, Int32, String, String) -> (Bool, String))?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path)
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.admin_user_ids,
    dev_bypass_auth=config.dev_bypass_auth,
  )
  let downloads = @plugin_kit.ShortLinkStore::new()
  {
    config,
    store,
    auth,
    downloads,
    auth_hook: None,
    projects_raw_hook: None,
    columns_raw_hook: None,
    tasks_raw_hook: None,
    task_update_hook: None,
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
pub fn AppState::set_projects_raw_hook(
  self : AppState,
  hook : ((String, Bool) -> Array[Json])?,
) -> Unit {
  self.projects_raw_hook = hook
}

///|
pub fn AppState::set_columns_raw_hook(
  self : AppState,
  hook : ((String, Int32) -> Array[Json])?,
) -> Unit {
  self.columns_raw_hook = hook
}

///|
pub fn AppState::set_tasks_raw_hook(
  self : AppState,
  hook : ((String, Int32) -> Array[Json])?,
) -> Unit {
  self.tasks_raw_hook = hook
}

///|
pub fn AppState::set_task_update_hook(
  self : AppState,
  hook : ((String, Int32, String, String) -> (Bool, String))?,
) -> Unit {
  self.task_update_hook = hook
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
async fn send_err_extra(
  conn : @http.ServerConnection,
  status : Int32,
  code : String,
  msg : String,
  extra? : Map[String, Json] = Map([]),
) -> Unit {
  let obj : Map[String, Json] = Map([])
  for k, v in extra {
    obj[k] = v
  }
  obj["error"] = Json::string(msg)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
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
              self.store.record_known_admin(u.userid) catch { _ => () }
            }
            return u
          }
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
  if u.is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  {
    userid: u.userid,
    nickname: if u.nickname.trim().to_owned() == "" {
      "用户#\{u.userid}"
    } else {
      u.nickname
    },
    email: u.email,
    avatar: u.userimg,
    is_admin: u.is_admin,
    token: u.token,
  }
}

///|
fn build_gantt_payload(
  projects : Array[ProjectRecord],
  columns : Array[ColumnRecord],
  tasks : Array[TaskRecord],
  deps : Array[DependencyRecord],
  milestones : Array[MilestoneRecord],
  baselines : Array[BaselineRecord],
  active_baseline : BaselineRecord?,
  active_baseline_items : Array[BaselineItemRecord],
  now_ms : Int64,
  include_completed_members~ : Bool = false,
  sanitized~ : Bool = false,
  upstream_error~ : String = "",
) -> Json {
  let cpm = compute_critical_path(tasks, deps)
  let crit_task_set : Map[Int32, Bool] = Map([])
  for tid in cpm.critical_task_ids {
    crit_task_set[tid] = true
  }
  let crit_dep_set : Map[String, Bool] = Map([])
  for did in cpm.critical_dependency_ids {
    crit_dep_set[did] = true
  }

  let (b_diffs, b_summary_opt) : (Map[Int32, BaselineDiff], BaselineSummary?) = match
    active_baseline {
    Some(b) => {
      let (diffs, summary) = compute_baseline_diffs(
        b,
        active_baseline_items,
        tasks,
      )
      (diffs, Some(summary))
    }
    None => (Map([]), None)
  }

  let scheduled_json : Array[Json] = []
  let unscheduled_json : Array[Json] = []
  let mut completed_count : Int32 = 0
  let mut overdue_count : Int32 = 0

  for t in tasks {
    let diff = b_diffs.get(t.task_id)
    let is_crit = crit_task_set.contains(t.task_id)
    let slack = cpm.slack_days_by_task.get(t.task_id).unwrap_or(-1)
    let tj = t.to_json(
      now_ms,
      baseline_diff=diff,
      is_critical=is_crit,
      slack_days=slack,
    )
    if t.complete_at_ms > 0L {
      completed_count += 1
    } else if t.end_at_ms > 0L && t.end_at_ms < now_ms {
      overdue_count += 1
    }
    if t.start_at_ms > 0L && t.end_at_ms > 0L {
      scheduled_json.push(tj)
    } else {
      unscheduled_json.push(tj)
    }
  }

  let member_schedules = compute_member_schedules(
    tasks,
    now_ms,
    include_completed=include_completed_members,
  )
  let mut conflict_members : Int32 = 0
  for ms in member_schedules {
    if ms.has_conflict {
      conflict_members += 1
    }
  }

  let summary : Map[String, Json] = Map([])
  summary["projectCount"] = Json::number(projects.length().to_double())
  summary["totalTasks"] = Json::number(tasks.length().to_double())
  summary["scheduledTasks"] = Json::number(scheduled_json.length().to_double())
  summary["unscheduledTasks"] = Json::number(
    unscheduled_json.length().to_double(),
  )
  summary["completedTasks"] = Json::number(completed_count.to_double())
  summary["overdueTasks"] = Json::number(overdue_count.to_double())
  summary["conflictMembers"] = Json::number(conflict_members.to_double())
  summary["milestoneCount"] = Json::number(milestones.length().to_double())
  summary["dependencyCount"] = Json::number(deps.length().to_double())

  let m : Map[String, Json] = Map([])
  m["nowMs"] = Json::number(now_ms.to_double())
  m["projects"] = Json::array(projects.map(p => p.to_json(sanitized~)))
  m["columns"] = Json::array(columns.map(c => c.to_json()))
  m["tasks"] = Json::array(scheduled_json)
  m["unscheduledTasks"] = Json::array(unscheduled_json)
  m["memberSchedules"] = Json::array(member_schedules.map(ms => ms.to_json()))
  m["dependencies"] = Json::array(
    deps.map(d => d.to_json(is_critical=crit_dep_set.contains(d.id))),
  )
  m["criticalPath"] = cpm.to_json()
  m["milestones"] = Json::array(milestones.map(ms => ms.to_json()))
  m["baselines"] = Json::array(baselines.map(b => b.to_json()))
  match b_summary_opt {
    Some(s) => m["baselineSummary"] = s.to_json()
    None => m["baselineSummary"] = Json::null()
  }
  m["summary"] = Json::object(summary)
  if !sanitized && upstream_error != "" {
    m["upstreamError"] = Json::string(upstream_error)
  }
  Json::object(m)
}

///|
fn AppState::resolve_allowed_projects(
  self : AppState,
  user : AuthUser,
) -> (Array[ProjectRecord], Map[Int32, Bool]) raise @plugin_kit.ApiFail {
  let visible = self.store.list_visible_projects(user.userid, user.is_admin)
  let allowed : Map[Int32, Bool] = Map([])
  for p in visible {
    allowed[p.project_id] = true
  }
  (visible, allowed)
}

///|
fn filter_allowed_ids(
  requested : Array[Int32],
  allowed : Map[Int32, Bool],
  is_admin : Bool,
) -> Array[Int32] {
  let out : Array[Int32] = []
  for pid in requested {
    if pid > 0 && (is_admin || allowed.contains(pid)) && !out.contains(pid) {
      out.push(pid)
    }
  }
  out
}

///|
async fn AppState::handle_public_share(
  self : AppState,
  token : String,
  candidate_password : String,
  conn : @http.ServerConnection,
) -> Unit {
  let now_ms = @plugin_kit.now_ms()
  let share_opt = self.store.get_share_by_token(token) catch {
    e => {
      send_err(conn, e)
      return
    }
  }
  guard share_opt is Some(share) else {
    send_err_extra(conn, 404, "SHARE_NOT_FOUND", "分享链接不存在或已撤销")
    return
  }
  if share.expires_at_ms > 0L && share.expires_at_ms < now_ms {
    send_err_extra(conn, 410, "SHARE_EXPIRED", "该只读进度分享链接已过期")
    return
  }
  if share.password_hash != "" {
    if candidate_password == "" {
      let extra : Map[String, Json] = Map([])
      extra["requiresPassword"] = Json::boolean(true)
      extra["title"] = Json::string(share.title)
      extra["expiresAtMs"] = Json::number(share.expires_at_ms.to_double())
      send_err_extra(
        conn,
        401,
        "PASSWORD_REQUIRED",
        "该分享链接受访问密码保护，请输入密码",
        extra~,
      )
      return
    }
    if !verify_share_password(
        share.password_salt,
        share.password_hash,
        candidate_password,
      ) {
      let extra : Map[String, Json] = Map([])
      extra["requiresPassword"] = Json::boolean(true)
      send_err_extra(conn, 403, "INVALID_PASSWORD", "访问密码错误", extra~)
      return
    }
  }

  // Strictly isolated: ONLY load the selected project_ids bound to this share link!
  let projects = self.store.list_projects_by_ids(share.project_ids) catch {
    _ => []
  }
  let columns = self.store.list_columns_for_projects(share.project_ids) catch {
    _ => []
  }
  let tasks = self.store.list_tasks_for_projects(share.project_ids) catch {
    _ => []
  }
  let task_ids = tasks.map(t => t.task_id)
  let deps = self.store.list_dependencies_for_tasks(task_ids) catch { _ => [] }
  let milestones = self.store.list_milestones_for_projects(share.project_ids) catch {
    _ => []
  }
  let active_baseline : BaselineRecord? = if share.baseline_id != "" {
    self.store.get_baseline(share.baseline_id) catch { _ => None }
  } else {
    None
  }
  let active_baseline_items : Array[BaselineItemRecord] = match active_baseline {
    Some(b) => self.store.list_baseline_items(b.id) catch { _ => [] }
    None => []
  }
  let gantt_payload = build_gantt_payload(
    projects,
    columns,
    tasks,
    deps,
    milestones,
    [],
    active_baseline,
    active_baseline_items,
    now_ms,
    sanitized=true,
  )

  let share_meta : Map[String, Json] = Map([])
  share_meta["title"] = Json::string(share.title)
  share_meta["allowMemberView"] = Json::boolean(share.allow_member_view)
  share_meta["expiresAtMs"] = Json::number(share.expires_at_ms.to_double())
  share_meta["expiresDate"] = Json::string(
    format_opt_ymd_ms(share.expires_at_ms),
  )
  share_meta["createdAtMs"] = Json::number(share.created_at_ms.to_double())

  let resp : Map[String, Json] = Map([])
  resp["share"] = Json::object(share_meta)
  resp["data"] = gantt_payload
  @plugin_kit.send_json(conn, 200, Json::object(resp))
}

///|
/// Main HTTP request handler.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let rel_path = @plugin_kit.strip_app_prefix(APP_PREFIX, raw_path)
  let path = "/" + rel_path
  let segments = @plugin_kit.split_path_segments(path)

  // CORS / OPTIONS preflight
  if req.meth == Options {
    drain_body(body_reader)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Allow")] = "GET, POST, PUT, DELETE, OPTIONS"
    @plugin_kit.send_text(conn, 204, "", extra_headers=hdrs)
    return
  }

  // Non-API routes => Static SPA hosting with precompressed .br/.gz + Vary: Accept-Encoding
  if segments.is_empty() || segments[0] != "api" {
    drain_body(body_reader)
    let is_head = req.meth == Head
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      APP_PREFIX,
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  // 1. Public health check
  if segments.length() == 2 && segments[1] == "health" && req.meth == Get {
    drain_body(body_reader)
    let jm = self.store.journal_mode() catch { _ => "unknown" }
    let m : Map[String, Json] = Map([])
    m["ok"] = Json::boolean(true)
    m["status"] = Json::string("ok")
    m["app"] = Json::string(self.config.app_id)
    m["version"] = Json::string(self.config.version)
    m["defaultScale"] = Json::string(self.config.default_scale)
    m["journalMode"] = Json::string(jm)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // 2. Public 60s one-time download short link
  if segments.length() == 3 &&
    segments[1] == "downloads" &&
    (req.meth == Get || req.meth == Head) {
    drain_body(body_reader)
    let token = segments[2]
    let is_head = req.meth == Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // 3. Public read-only share view (`GET /api/public/shares/:token` & `POST /api/public/shares/:token/unlock`)
  if segments.length() >= 4 &&
    segments[1] == "public" &&
    segments[2] == "shares" {
    let token = segments[3]
    if segments.length() == 4 && req.meth == Get {
      drain_body(body_reader)
      let hdr_pw = req.headers.get(
        @http.CaseInsensitiveString("x-share-password"),
      ).unwrap_or("")
      let q_pw = query.get("password").unwrap_or("")
      let pw = if hdr_pw != "" { hdr_pw } else { q_pw }
      self.handle_public_share(token, pw, conn)
      return
    }
    if segments.length() == 5 && segments[4] == "unlock" && req.meth == Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 16_384) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let pw = json_str(body, "password", "")
      self.handle_public_share(token, pw, conn)
      return
    }
  }

  // ---- All remaining /api/* routes require Authorization: Bearer <token> ----
  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }

  // Route dispatch
  try {
    match (req.meth, segments) {
      // GET /api/bootstrap
      (Get, ["api", "bootstrap"]) => {
        drain_body(body_reader)
        let now_ms = @plugin_kit.now_ms()
        let (projects, upstream_err) = self.sync_user_projects(user, now_ms~)
        let pref = self.store.get_user_preference(user.userid)
        let allowed_set : Map[Int32, Bool] = Map([])
        for p in projects {
          allowed_set[p.project_id] = true
        }
        let mut selected_ids : Array[Int32] = match pref {
          Some(pr) =>
            pr.selected_project_ids.filter(pid => allowed_set.contains(pid))
          None => []
        }
        if selected_ids.is_empty() && !projects.is_empty() {
          selected_ids = [projects[0].project_id]
        }
        let scale = match pref {
          Some(pr) if pr.default_scale != "" => pr.default_scale
          _ => self.config.default_scale
        }
        let view_mode = match pref {
          Some(pr) if pr.view_mode != "" => pr.view_mode
          _ => "gantt"
        }

        let resp : Map[String, Json] = Map([])
        resp["user"] = user.to_json()
        resp["defaultScale"] = Json::string(scale)
        resp["viewMode"] = Json::string(view_mode)
        resp["selectedProjectIds"] = int_array_to_json(selected_ids)
        resp["projects"] = Json::array(projects.map(p => p.to_json()))
        resp["nowMs"] = Json::number(now_ms.to_double())
        if upstream_err != "" {
          resp["upstreamError"] = Json::string(upstream_err)
        }
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // GET /api/projects
      (Get, ["api", "projects"]) => {
        drain_body(body_reader)
        let now_ms = @plugin_kit.now_ms()
        let (projects, upstream_err) = self.sync_user_projects(user, now_ms~)
        let resp : Map[String, Json] = Map([])
        resp["projects"] = Json::array(projects.map(p => p.to_json()))
        if upstream_err != "" {
          resp["upstreamError"] = Json::string(upstream_err)
        }
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // PUT /api/preferences/projects
      (Put, ["api", "preferences", "projects"]) => {
        let body = @plugin_kit.read_body_json_object(body_reader, 32_768)
        let (_, allowed) = self.resolve_allowed_projects(user)
        let req_ids = json_int_array(body, "projectIds")
        let safe_ids = filter_allowed_ids(req_ids, allowed, user.is_admin)
        let existing = self.store.get_user_preference(user.userid)
        let raw_scale = json_str(body, "scale", "").trim().to_owned()
        let scale = if raw_scale == "day" ||
          raw_scale == "week" ||
          raw_scale == "month" ||
          raw_scale == "quarter" {
          raw_scale
        } else {
          match existing {
            Some(pr) => pr.default_scale
            None => self.config.default_scale
          }
        }
        let raw_view = json_str(body, "viewMode", "").trim().to_owned()
        let view_mode = if raw_view == "gantt" || raw_view == "members" {
          raw_view
        } else {
          match existing {
            Some(pr) => pr.view_mode
            None => "gantt"
          }
        }
        let pref : UserPreference = {
          userid: user.userid,
          selected_project_ids: safe_ids,
          default_scale: scale,
          view_mode,
          updated_at_ms: @plugin_kit.now_ms(),
        }
        self.store.save_user_preference(pref)
        let resp : Map[String, Json] = Map([])
        resp["ok"] = Json::boolean(true)
        resp["selectedProjectIds"] = int_array_to_json(safe_ids)
        resp["scale"] = Json::string(scale)
        resp["viewMode"] = Json::string(view_mode)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // GET /api/gantt/data
      (Get, ["api", "gantt", "data"]) => {
        drain_body(body_reader)
        let now_ms = @plugin_kit.now_ms()
        let (visible, allowed) = self.resolve_allowed_projects(user)
        let req_ids = parse_csv_int_ids(query.get("project_ids").unwrap_or(""))
        let mut target_ids = filter_allowed_ids(req_ids, allowed, user.is_admin)
        if target_ids.is_empty() && req_ids.is_empty() {
          match self.store.get_user_preference(user.userid) {
            Some(pr) =>
              target_ids = filter_allowed_ids(
                pr.selected_project_ids,
                allowed,
                user.is_admin,
              )
            None => ()
          }
          if target_ids.is_empty() && !visible.is_empty() {
            target_ids = [visible[0].project_id]
          }
        }

        let should_refresh = query.get("refresh").unwrap_or("1") != "0"
        let upstream_err = if should_refresh && !target_ids.is_empty() {
          self.sync_projects_details(user, target_ids, now_ms~)
        } else {
          ""
        }

        let projects = self.store.list_projects_by_ids(target_ids)
        let columns = self.store.list_columns_for_projects(target_ids)
        let tasks = self.store.list_tasks_for_projects(target_ids)
        let task_ids = tasks.map(t => t.task_id)
        let deps = self.store.list_dependencies_for_tasks(task_ids)
        let milestones = self.store.list_milestones_for_projects(target_ids)
        let all_baselines = self.store.list_baselines()
        // Filter baselines relevant to at least one selected project
        let target_set : Map[Int32, Bool] = Map([])
        for pid in target_ids {
          target_set[pid] = true
        }
        let baselines = all_baselines.filter(fn(b) {
          for pid in b.project_ids {
            if target_set.contains(pid) {
              return true
            }
          }
          false
        })
        let bid = query.get("baseline_id").unwrap_or("").trim().to_owned()
        let active_baseline : BaselineRecord? = if bid != "" {
          self.store.get_baseline(bid)
        } else {
          None
        }
        let active_baseline_items = match active_baseline {
          Some(b) => self.store.list_baseline_items(b.id)
          None => []
        }
        let include_completed = query.get("show_completed").unwrap_or("0") ==
          "1"

        let payload = build_gantt_payload(
          projects,
          columns,
          tasks,
          deps,
          milestones,
          baselines,
          active_baseline,
          active_baseline_items,
          now_ms,
          include_completed_members=include_completed,
          upstream_error=upstream_err,
        )
        @plugin_kit.send_json(conn, 200, payload)
      }

      // POST /api/gantt/tasks/batch-schedule
      (Post, ["api", "gantt", "tasks", "batch-schedule"]) => {
        let body = @plugin_kit.read_body_json_object(body_reader, 131_072)
        let raw_updates = match body.get("updates") {
          Some(Array(arr)) => arr
          _ => raise @plugin_kit.BadRequest("INVALID_UPDATES", "缺少 updates 数组")
        }
        if raw_updates.is_empty() {
          raise @plugin_kit.BadRequest("EMPTY_UPDATES", "排期变更列表不能为空")
        }
        let inputs : Array[BatchScheduleInput] = []
        for item in raw_updates {
          if item is Object(m) {
            let tid = json_int(m, "taskId", json_int(m, "task_id", 0))
            let start_str = json_str(m, "startStr", "")
            let end_str = json_str(m, "endStr", "")
            let mut s_ms = json_int64(m, "startAtMs", 0L)
            let mut e_ms = json_int64(m, "endAtMs", 0L)
            if s_ms <= 0L && start_str != "" {
              s_ms = parse_dootask_datetime_ms(start_str)
            }
            if e_ms <= 0L && end_str != "" {
              e_ms = parse_dootask_datetime_ms(end_str)
            }
            inputs.push({
              task_id: tid,
              start_at_ms: s_ms,
              end_at_ms: e_ms,
              start_str,
              end_str,
            })
          }
        }
        let (_, allowed) = self.resolve_allowed_projects(user)
        let results = self.batch_update_task_schedules(user, inputs, allowed)
        let mut updated_count : Int32 = 0
        let mut failed_count : Int32 = 0
        for r in results {
          if r.ok {
            updated_count += 1
          } else {
            failed_count += 1
          }
        }
        let resp : Map[String, Json] = Map([])
        resp["updatedCount"] = Json::number(updated_count.to_double())
        resp["failedCount"] = Json::number(failed_count.to_double())
        resp["results"] = Json::array(results.map(r => r.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // GET /api/dependencies
      (Get, ["api", "dependencies"]) => {
        drain_body(body_reader)
        let (_, allowed) = self.resolve_allowed_projects(user)
        let req_ids = parse_csv_int_ids(query.get("project_ids").unwrap_or(""))
        let target_ids = filter_allowed_ids(req_ids, allowed, user.is_admin)
        let deps = if target_ids.is_empty() {
          self.store.list_all_dependencies()
        } else {
          let tasks = self.store.list_tasks_for_projects(target_ids)
          self.store.list_dependencies_for_tasks(tasks.map(t => t.task_id))
        }
        let resp : Map[String, Json] = Map([])
        resp["dependencies"] = Json::array(deps.map(d => d.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // POST /api/dependencies (with strict cycle detection -> HTTP 409 CYCLE_DETECTED)
      (Post, ["api", "dependencies"]) => {
        let body = @plugin_kit.read_body_json_object(body_reader, 16_384)
        let pred_id = json_int(body, "predecessorTaskId", 0)
        let succ_id = json_int(body, "successorTaskId", 0)
        if pred_id <= 0 || succ_id <= 0 {
          raise @plugin_kit.BadRequest(
            "INVALID_TASK_ID",
            "前置任务与后置任务 ID 不能为空",
          )
        }
        let dep_type = match
          normalize_dep_type(json_str(body, "depType", "FS")) {
          Some(dt) => dt
          None =>
            raise @plugin_kit.BadRequest(
              "INVALID_DEP_TYPE",
              "依赖类型仅支持 FS / SS / FF",
            )
        }
        let lag_days = json_int(body, "lagDays", 0)
        let project_id = json_int(body, "projectId", 0)

        let existing = self.store.list_all_dependencies()
        if detect_dependency_cycle(existing, pred_id, succ_id) is Some(cycle_path) {
          let extra : Map[String, Json] = Map([])
          extra["cyclePath"] = int_array_to_json(cycle_path)
          send_err_extra(
            conn,
            409,
            "CYCLE_DETECTED",
            "检测到循环依赖，已阻止创建以防止排期死循环",
            extra~,
          )
          return
        }

        let id = "dep_\{@plugin_kit.random_hex(8)}"
        let dep : DependencyRecord = {
          id,
          project_id,
          predecessor_task_id: pred_id,
          successor_task_id: succ_id,
          dep_type,
          lag_days,
          created_by: user.userid,
          created_at_ms: @plugin_kit.now_ms(),
        }
        self.store.insert_dependency(dep)
        let resp : Map[String, Json] = Map([])
        resp["dependency"] = dep.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(resp))
      }

      // DELETE /api/dependencies/:id
      (Delete, ["api", "dependencies", id]) => {
        drain_body(body_reader)
        let ok = self.store.delete_dependency(id)
        if !ok {
          raise @plugin_kit.NotFound("依赖关系不存在")
        }
        let resp : Map[String, Json] = Map([])
        resp["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // POST /api/dependencies/cascade
      (Post, ["api", "dependencies", "cascade"]) => {
        let body = @plugin_kit.read_body_json_object(body_reader, 65_536)
        let anchor_id = json_int(body, "anchorTaskId", 0)
        let new_start_ms = json_int64(body, "newStartAtMs", 0L)
        let new_end_ms = json_int64(body, "newEndAtMs", 0L)
        if anchor_id <= 0 || new_start_ms <= 0L || new_end_ms <= 0L {
          raise @plugin_kit.BadRequest(
            "INVALID_CASCADE_PARAMS",
            "缺少有效的基准任务及新起止日期",
          )
        }
        let (_, allowed) = self.resolve_allowed_projects(user)
        let req_pids = json_int_array(body, "projectIds")
        let target_pids = filter_allowed_ids(req_pids, allowed, user.is_admin)
        let raw_tasks = self.store.list_tasks_for_projects(target_pids)

        // Apply any pending frontend overrides before cascade propagation
        let override_map : Map[Int32, (Int64, Int64)] = Map([])
        if body.get("pendingOverrides") is Some(Array(arr)) {
          for item in arr {
            if item is Object(om) {
              let tid = json_int(om, "taskId", 0)
              let s = json_int64(om, "startAtMs", 0L)
              let e = json_int64(om, "endAtMs", 0L)
              if tid > 0 && s > 0L && e > 0L {
                override_map[tid] = (s, e)
              }
            }
          }
        }
        let tasks = raw_tasks.map(fn(t) {
          match override_map.get(t.task_id) {
            Some((s, e)) => { ..t, start_at_ms: s, end_at_ms: e }
            None => t
          }
        })
        let deps = self.store.list_dependencies_for_tasks(
          tasks.map(t => t.task_id),
        )
        let shifts = compute_cascade_shifts(
          tasks,
          deps,
          anchor_id,
          new_start_ms,
          new_end_ms,
        )
        let resp : Map[String, Json] = Map([])
        resp["shifts"] = Json::array(shifts.map(s => s.to_json()))
        resp["count"] = Json::number(shifts.length().to_double())
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // GET /api/milestones
      (Get, ["api", "milestones"]) => {
        drain_body(body_reader)
        let (_, allowed) = self.resolve_allowed_projects(user)
        let req_ids = parse_csv_int_ids(query.get("project_ids").unwrap_or(""))
        let target_ids = filter_allowed_ids(req_ids, allowed, user.is_admin)
        let milestones = self.store.list_milestones_for_projects(target_ids)
        let resp : Map[String, Json] = Map([])
        resp["milestones"] = Json::array(milestones.map(m => m.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // POST /api/milestones
      (Post, ["api", "milestones"]) => {
        let body = @plugin_kit.read_body_json_object(body_reader, 16_384)
        let project_id = json_int(body, "projectId", 0)
        let title = json_str(body, "title", "").trim().to_owned()
        let target_date = json_str(body, "targetDate", "").trim().to_owned()
        let target_ms = match parse_ymd_to_ms(target_date) {
          Some(ms) => ms
          None => json_int64(body, "targetDateMs", 0L)
        }
        if project_id <= 0 || title == "" || target_ms <= 0L {
          raise @plugin_kit.BadRequest(
            "INVALID_MILESTONE",
            "请填写里程碑所属项目、名称和目标日期",
          )
        }
        let (_, allowed) = self.resolve_allowed_projects(user)
        if !user.is_admin && !allowed.contains(project_id) {
          raise @plugin_kit.Forbidden("无权在该项目下创建里程碑")
        }
        let raw_status = json_str(body, "status", "upcoming")
        let status = if raw_status == "achieved" || raw_status == "delayed" {
          raw_status
        } else {
          "upcoming"
        }
        let color = json_str(body, "color", "#84c56a").trim().to_owned()
        let note = json_str(body, "note", "").trim().to_owned()
        let now_ms = @plugin_kit.now_ms()
        let ms_rec : MilestoneRecord = {
          id: "ms_\{@plugin_kit.random_hex(8)}",
          project_id,
          title,
          target_date_ms: day_start_utc_ms(target_ms),
          status,
          color: if color == "" { "#84c56a" } else { color },
          note,
          created_by: user.userid,
          created_at_ms: now_ms,
          updated_at_ms: now_ms,
        }
        self.store.insert_milestone(ms_rec)
        let resp : Map[String, Json] = Map([])
        resp["milestone"] = ms_rec.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(resp))
      }

      // PUT /api/milestones/:id
      (Put, ["api", "milestones", id]) => {
        let body = @plugin_kit.read_body_json_object(body_reader, 16_384)
        guard self.store.get_milestone(id) is Some(existing) else {
          raise @plugin_kit.NotFound("里程碑不存在")
        }
        let title = json_str(body, "title", existing.title).trim().to_owned()
        let target_date = json_str(body, "targetDate", "").trim().to_owned()
        let target_ms = match parse_ymd_to_ms(target_date) {
          Some(ms) => day_start_utc_ms(ms)
          None => {
            let v = json_int64(body, "targetDateMs", 0L)
            if v > 0L { day_start_utc_ms(v) } else { existing.target_date_ms }
          }
        }
        let raw_status = json_str(body, "status", existing.status)
        let status = if raw_status == "achieved" ||
          raw_status == "delayed" ||
          raw_status == "upcoming" {
          raw_status
        } else {
          existing.status
        }
        let color = json_str(body, "color", existing.color).trim().to_owned()
        let note = json_str(body, "note", existing.note).trim().to_owned()
        let updated : MilestoneRecord = {
          ..existing,
          title: if title == "" { existing.title } else { title },
          target_date_ms: target_ms,
          status,
          color: if color == "" { existing.color } else { color },
          note,
          updated_at_ms: @plugin_kit.now_ms(),
        }
        let _ = self.store.update_milestone(updated)
        let resp : Map[String, Json] = Map([])
        resp["milestone"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // DELETE /api/milestones/:id
      (Delete, ["api", "milestones", id]) => {
        drain_body(body_reader)
        let ok = self.store.delete_milestone(id)
        if !ok {
          raise @plugin_kit.NotFound("里程碑不存在")
        }
        let resp : Map[String, Json] = Map([])
        resp["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // GET /api/baselines
      (Get, ["api", "baselines"]) => {
        drain_body(body_reader)
        let (_, allowed) = self.resolve_allowed_projects(user)
        let req_ids = parse_csv_int_ids(query.get("project_ids").unwrap_or(""))
        let all_baselines = self.store.list_baselines()
        let filtered = all_baselines.filter(fn(b) {
          if !req_ids.is_empty() {
            for pid in b.project_ids {
              if req_ids.contains(pid) &&
                (user.is_admin || allowed.contains(pid)) {
                return true
              }
            }
            false
          } else if user.is_admin {
            true
          } else {
            for pid in b.project_ids {
              if allowed.contains(pid) {
                return true
              }
            }
            false
          }
        })
        let resp : Map[String, Json] = Map([])
        resp["baselines"] = Json::array(filtered.map(b => b.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // POST /api/baselines
      (Post, ["api", "baselines"]) => {
        let body = @plugin_kit.read_body_json_object(body_reader, 32_768)
        let name = json_str(body, "name", "").trim().to_owned()
        let note = json_str(body, "note", "").trim().to_owned()
        let req_pids = json_int_array(body, "projectIds")
        let (_, allowed) = self.resolve_allowed_projects(user)
        let safe_pids = filter_allowed_ids(req_pids, allowed, user.is_admin)
        if name == "" || safe_pids.is_empty() {
          raise @plugin_kit.BadRequest(
            "INVALID_BASELINE",
            "请填写基线名称并至少选择一个有权限的项目",
          )
        }
        let tasks = self.store.list_tasks_for_projects(safe_pids)
        let bid = "bl_\{@plugin_kit.random_hex(8)}"
        let items : Array[BaselineItemRecord] = []
        for t in tasks {
          if t.start_at_ms > 0L && t.end_at_ms > 0L {
            items.push({
              baseline_id: bid,
              task_id: t.task_id,
              project_id: t.project_id,
              task_name: t.name,
              start_at_ms: t.start_at_ms,
              end_at_ms: t.end_at_ms,
            })
          }
        }
        let rec : BaselineRecord = {
          id: bid,
          name,
          note,
          project_ids: safe_pids,
          task_count: items.length(),
          created_by: user.userid,
          created_by_name: user.nickname,
          created_at_ms: @plugin_kit.now_ms(),
        }
        self.store.insert_baseline(rec, items)
        let resp : Map[String, Json] = Map([])
        resp["baseline"] = rec.to_json()
        resp["items"] = Json::array(items.map(it => it.to_json()))
        @plugin_kit.send_json(conn, 201, Json::object(resp))
      }

      // GET /api/baselines/:id
      (Get, ["api", "baselines", id]) => {
        drain_body(body_reader)
        guard self.store.get_baseline(id) is Some(b) else {
          raise @plugin_kit.NotFound("计划基线不存在")
        }
        let items = self.store.list_baseline_items(id)
        let resp : Map[String, Json] = Map([])
        resp["baseline"] = b.to_json()
        resp["items"] = Json::array(items.map(it => it.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // DELETE /api/baselines/:id
      (Delete, ["api", "baselines", id]) => {
        drain_body(body_reader)
        let ok = self.store.delete_baseline(id)
        if !ok {
          raise @plugin_kit.NotFound("计划基线不存在")
        }
        let resp : Map[String, Json] = Map([])
        resp["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // GET /api/shares
      (Get, ["api", "shares"]) => {
        drain_body(body_reader)
        let now_ms = @plugin_kit.now_ms()
        let links = self.store.list_share_links(user.userid, user.is_admin)
        let resp : Map[String, Json] = Map([])
        resp["shares"] = Json::array(links.map(s => s.to_json(now_ms)))
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // POST /api/shares
      (Post, ["api", "shares"]) => {
        let body = @plugin_kit.read_body_json_object(body_reader, 32_768)
        let title = json_str(body, "title", "").trim().to_owned()
        let req_pids = json_int_array(body, "projectIds")
        let (_, allowed) = self.resolve_allowed_projects(user)
        let safe_pids = filter_allowed_ids(req_pids, allowed, user.is_admin)
        if title == "" || safe_pids.is_empty() {
          raise @plugin_kit.BadRequest(
            "INVALID_SHARE",
            "请填写分享标题并至少选择一个有权限的项目",
          )
        }
        let baseline_id = json_str(body, "baselineId", "").trim().to_owned()
        let allow_member_view = json_bool(body, "allowMemberView", true)
        let password = json_str(body, "password", "").trim().to_owned()
        let expires_in_days = json_int(body, "expiresInDays", 0)
        let now_ms = @plugin_kit.now_ms()
        let expires_at_ms = if expires_in_days > 0 {
          now_ms + expires_in_days.to_int64() * DAY_MS
        } else {
          0L
        }
        let salt = if password != "" { @plugin_kit.random_hex(12) } else { "" }
        let pw_hash = hash_share_password(salt, password)
        let token = @plugin_kit.generate_token(bytes=24)
        let rec : ShareLinkRecord = {
          id: "sh_\{@plugin_kit.random_hex(8)}",
          token,
          title,
          project_ids: safe_pids,
          baseline_id,
          allow_member_view,
          password_salt: salt,
          password_hash: pw_hash,
          expires_at_ms,
          created_by: user.userid,
          created_by_name: user.nickname,
          created_at_ms: now_ms,
          revoked: false,
        }
        self.store.insert_share_link(rec)
        let resp : Map[String, Json] = Map([])
        resp["share"] = rec.to_json(now_ms)
        @plugin_kit.send_json(conn, 201, Json::object(resp))
      }

      // DELETE /api/shares/:id
      (Delete, ["api", "shares", id]) => {
        drain_body(body_reader)
        guard self.store.get_share_by_id(id) is Some(existing) else {
          raise @plugin_kit.NotFound("分享链接不存在")
        }
        if !user.is_admin && existing.created_by != user.userid {
          raise @plugin_kit.Forbidden("无权撤销他人的分享链接")
        }
        let _ = self.store.delete_share_link(id)
        let resp : Map[String, Json] = Map([])
        resp["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }

      // POST /api/exports (create 60s one-time download short link)
      (Post, ["api", "exports"]) => {
        let body = @plugin_kit.read_body_json_object(body_reader, 12_582_912)
        let filename = @plugin_kit.sanitize_filename(
          json_str(body, "filename", "gantt-schedule.xlsx"),
          fallback="gantt-schedule.xlsx",
        )
        let b64 = json_str(body, "contentBase64", "").trim().to_owned()
        if b64 == "" {
          raise @plugin_kit.BadRequest("EMPTY_EXPORT", "导出文件内容不能为空")
        }
        let mime = json_str(
          body,
          "mime",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let token = self.downloads.create_base64(
          filename,
          b64,
          mime~,
          inline=false,
        )
        let resp : Map[String, Json] = Map([])
        resp["token"] = Json::string(token)
        resp["downloadUrl"] = Json::string("\{APP_PREFIX}/api/downloads/\{token}")
        resp["expiresInSec"] = Json::number(60.0)
        @plugin_kit.send_json(conn, 201, Json::object(resp))
      }

      _ => {
        drain_body(body_reader)
        raise @plugin_kit.NotFound("API 路由不存在: \{path}")
      }
    }
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
/// Start serving HTTP connections on the given bound server.
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever(
    (req, body, conn) => self.handle_request(req, body, conn),
    allow_failure=true,
  )
}
