///|
/// Shared application state and HTTP router for DooTask BI Insights MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut projects_raw_hook : ((String, Bool) -> Array[Json])?
  mut tasks_raw_hook : ((String, Int32) -> Array[Json])?
  mut message_hook : ((String, Int32, String) -> (Bool, String))?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  seen_risk_counts : Map[Int32, Int32]
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path)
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
    projects_raw_hook: None,
    tasks_raw_hook: None,
    message_hook: None,
    badge_hook: None,
    seen_risk_counts: Map([]),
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
pub fn AppState::set_tasks_raw_hook(
  self : AppState,
  hook : ((String, Int32) -> Array[Json])?,
) -> Unit {
  self.tasks_raw_hook = hook
}

///|
pub fn AppState::set_message_hook(
  self : AppState,
  hook : ((String, Int32, String) -> (Bool, String))?,
) -> Unit {
  self.message_hook = hook
}

///|
pub fn AppState::set_badge_hook(
  self : AppState,
  hook : ((Int32, Int32) -> Unit)?,
) -> Unit {
  self.badge_hook = hook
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
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/bi-insights/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/bi-insights/api/") {
    return pathname[17:].to_owned()
  }
  pathname
}

///|
fn parse_csv_ints(raw : String) -> Array[Int32] {
  let out : Array[Int32] = []
  for part in raw.split(",") {
    let t = part.to_owned().trim().to_owned()
    if t == "" || t == "all" {
      continue
    }
    let v = @string.parse_int(t) catch { _ => continue }
    if v > 0 && !out.contains(v) {
      out.push(v)
    }
  }
  out
}

///|
fn parse_query_int(query : Map[String, String], key : String) -> Int32? {
  match query.get(key) {
    Some(raw) => {
      let t = raw.trim().to_owned()
      if t == "" || t == "all" {
        None
      } else {
        let v = @string.parse_int(t) catch { _ => return None }
        if v > 0 { Some(v) } else { None }
      }
    }
    None => None
  }
}

///|
fn validate_send_time(raw : String) -> String raise @plugin_kit.ApiFail {
  let s = raw.trim().to_owned()
  if s.length() != 5 || s[2] != ':' {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "推送时间格式必须为 HH:MM")
  }
  let hh = @string.parse_int(s[0:2].to_owned()) catch {
    _ => raise @plugin_kit.BadRequest("VALIDATION_ERROR", "推送时间小时无效")
  }
  let mm = @string.parse_int(s[3:5].to_owned()) catch {
    _ => raise @plugin_kit.BadRequest("VALIDATION_ERROR", "推送时间分钟无效")
  }
  if hh < 0 || hh > 23 || mm < 0 || mm > 59 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "推送时间范围必须为 00:00-23:59")
  }
  s
}

///|
/// Build overview payload for a user with optional project filter and time range.
fn AppState::build_analytics_payload(
  self : AppState,
  user : AuthUser,
  filter_project_ids : Array[Int32],
  range_preset : String,
  start_date : String,
  end_date : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (
  PortfolioKpi,
  Array[ProjectHealthItem],
  Array[ProjectRecord],
  DeliveryTrendSummary,
  Array[MemberWorkloadItem],
  Array[RiskTaskItem],
) raise @plugin_kit.ApiFail {
  let all_visible_projects = self.store.list_visible_projects(
    user.userid,
    user.is_admin,
  )
  let scoped_projects = if filter_project_ids.is_empty() {
    all_visible_projects
  } else {
    let arr : Array[ProjectRecord] = []
    for p in all_visible_projects {
      if filter_project_ids.contains(p.project_id) {
        arr.push(p)
      }
    }
    arr
  }

  let pids = scoped_projects.map(p => p.project_id)
  let tasks = self.store.list_tasks_for_projects(pids)
  let (win_start_ms, win_end_ms, _) = resolve_date_window(
    now_ms,
    range_preset,
    start_date,
    end_date,
  )
  let snapshots = self.store.list_snapshots(
    pids,
    utc_ymd_from_ms(win_start_ms),
    utc_ymd_from_ms(win_end_ms),
  )

  let project_names : Map[Int32, String] = Map([])
  let tasks_by_proj : Map[Int32, Array[TaskRecord]] = Map([])
  for p in scoped_projects {
    project_names[p.project_id] = p.name
    tasks_by_proj[p.project_id] = []
  }
  for t in tasks {
    if tasks_by_proj.get(t.project_id) is Some(arr) {
      arr.push(t)
    }
  }

  let project_health : Array[ProjectHealthItem] = []
  for p in scoped_projects {
    project_health.push(
      compute_project_health(
        p,
        tasks_by_proj.get(p.project_id).unwrap_or([]),
        now_ms,
        self.config.stale_days,
      ),
    )
  }
  // Sort: red first, then yellow, then green; lower health score first
  let status_rank = fn(s : String) -> Int32 {
    if s == "red" { 0 } else if s == "yellow" { 1 } else { 2 }
  }
  project_health.sort_by(fn(a, b) {
    let ra = status_rank(a.health_status)
    let rb = status_rank(b.health_status)
    if ra != rb {
      return ra - rb
    }
    if a.health_score != b.health_score {
      return a.health_score - b.health_score
    }
    b.in_progress_tasks - a.in_progress_tasks
  })

  let trend = compute_delivery_trend(
    tasks,
    snapshots,
    now_ms,
    range_preset,
    start_date,
    end_date,
  )
  let workload = compute_member_workload(
    tasks,
    now_ms,
    self.config.overload_threshold,
    self.config.stale_days,
  )
  let risks = compute_risk_tasks(
    tasks,
    project_names,
    now_ms,
    self.config.stale_days,
  )
  let kpi = compute_portfolio_kpi(project_health, trend, workload)
  (kpi, project_health, all_visible_projects, trend, workload, risks)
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

  // Non-API routes -> static SPA hosting with zero-CPU .br/.gz negotiation
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/bi-insights",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/bi-insights",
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

  // ---- 1. Public unauthenticated endpoints ----

  // GET /api/health
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let data : Map[String, Json] = Map([])
    data["status"] = Json::string("ok")
    data["engine"] = Json::string("moonbit-native")
    data["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // GET / HEAD /api/downloads/:token (60s one-time download short link; 2nd GET -> 404)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // ---- 2. Internal authenticated endpoints (Bearer Token REQUIRED) ----
  try {
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let visible = self.store.list_visible_projects(user.userid, user.is_admin)
      let (red_projects, overdue_tasks, stale_tasks, overloaded_members) = self.compute_user_risk_badge(
        user.userid,
        user.is_admin,
      )
      self.seen_risk_counts[user.userid] = red_projects + overdue_tasks
      self.clear_user_badge(user.userid)
      let latest_sync = self.store.get_latest_sync_run()
      let thresholds : Map[String, Json] = Map([])
      thresholds["overloadThreshold"] = Json::number(
        self.config.overload_threshold.to_double(),
      )
      thresholds["staleDays"] = Json::number(self.config.stale_days.to_double())
      thresholds["syncIntervalMinutes"] = Json::number(
        self.config.sync_interval_minutes.to_double(),
      )
      let counts : Map[String, Json] = Map([])
      counts["accessibleProjects"] = Json::number(visible.length().to_double())
      counts["redProjects"] = Json::number(red_projects.to_double())
      counts["overdueTasks"] = Json::number(overdue_tasks.to_double())
      counts["staleTasks"] = Json::number(stale_tasks.to_double())
      counts["overloadedMembers"] = Json::number(overloaded_members.to_double())

      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["thresholds"] = Json::object(thresholds)
      res["counts"] = Json::object(counts)
      res["lastSync"] = match latest_sync {
        Some(r) => r.to_json()
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/sync (trigger immediate incremental sync from DooTask)
    if segs.length() == 2 && segs[1] == "sync" && req.meth == @http.Post {
      drain_body(body_reader)
      let run = self.sync_from_dootask(
        user.token,
        trigger_type="manual",
        triggered_by=user.userid,
        is_admin=user.is_admin,
      )
      let res : Map[String, Json] = Map([])
      res["run"] = run.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/sync/status
    if segs.length() == 3 &&
      segs[1] == "sync" &&
      segs[2] == "status" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let runs = self.store.list_recent_sync_runs(limit=10)
      let visible = self.store.list_visible_projects(user.userid, user.is_admin)
      let pids = visible.map(p => p.project_id)
      let tasks = self.store.list_tasks_for_projects(pids)
      let res : Map[String, Json] = Map([])
      res["lastSync"] = if runs.is_empty() {
        Json::null()
      } else {
        runs[0].to_json()
      }
      res["history"] = Json::array(runs.map(r => r.to_json()))
      res["cachedProjects"] = Json::number(visible.length().to_double())
      res["cachedTasks"] = Json::number(tasks.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/analytics/overview
    if segs.length() == 3 &&
      segs[1] == "analytics" &&
      segs[2] == "overview" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let filter_pids = parse_csv_ints(query.get("projectIds").unwrap_or(""))
      let range_preset = query.get("range").unwrap_or("30d")
      let start_date = query.get("startDate").unwrap_or("")
      let end_date = query.get("endDate").unwrap_or("")
      let (kpi, project_health, all_projects, trend, workload, risks) = self.build_analytics_payload(
        user,
        filter_pids,
        range_preset,
        start_date,
        end_date,
      )
      let latest_sync = self.store.get_latest_sync_run()
      let res : Map[String, Json] = Map([])
      res["kpi"] = kpi.to_json()
      res["projects"] = Json::array(project_health.map(p => p.to_json()))
      res["availableProjects"] = Json::array(all_projects.map(p => p.to_json()))
      res["trend"] = trend.to_json()
      res["workloadCount"] = Json::number(workload.length().to_double())
      res["riskCount"] = Json::number(risks.length().to_double())
      res["overloadThreshold"] = Json::number(
        self.config.overload_threshold.to_double(),
      )
      res["staleDays"] = Json::number(self.config.stale_days.to_double())
      res["lastSync"] = match latest_sync {
        Some(r) => r.to_json()
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/analytics/workload
    if segs.length() == 3 &&
      segs[1] == "analytics" &&
      segs[2] == "workload" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let filter_pids = parse_csv_ints(query.get("projectIds").unwrap_or(""))
      let only_overloaded = query.get("onlyOverloaded").unwrap_or("") == "true"
      let detail_userid = parse_query_int(query, "userid")
      let visible = self.store.list_visible_projects(
        user.userid,
        user.is_admin,
        filter_project_ids=filter_pids,
      )
      let pids = visible.map(p => p.project_id)
      let tasks = self.store.list_tasks_for_projects(pids)
      let now_ms = @plugin_kit.now_ms()
      let project_names : Map[Int32, String] = Map([])
      for p in visible {
        project_names[p.project_id] = p.name
      }

      let all_members = compute_member_workload(
        tasks,
        now_ms,
        self.config.overload_threshold,
        self.config.stale_days,
      )
      let members = if only_overloaded {
        let arr : Array[MemberWorkloadItem] = []
        for m in all_members {
          if m.is_overloaded {
            arr.push(m)
          }
        }
        arr
      } else {
        all_members
      }

      let res : Map[String, Json] = Map([])
      res["members"] = Json::array(members.map(m => m.to_json()))
      res["overloadThreshold"] = Json::number(
        self.config.overload_threshold.to_double(),
      )
      res["totalMembers"] = Json::number(all_members.length().to_double())

      // Optional member task drill-down
      if detail_userid is Some(target_uid) {
        let member_tasks : Array[Json] = []
        for t in tasks {
          let belongs = t.assignee_ids.contains(target_uid) ||
            (t.assignee_ids.is_empty() && t.owner_userid == target_uid)
          if !belongs {
            continue
          }
          if is_task_completed(t) {
            continue
          }
          let ov = is_task_overdue(t, now_ms)
          let st = is_task_stale(t, now_ms, self.config.stale_days)
          let (_, p_label, p_col) = normalize_priority_label(
            t.p_level,
            t.p_name,
          )
          let obj : Map[String, Json] = Map([])
          obj["taskId"] = Json::number(t.task_id.to_double())
          obj["projectId"] = Json::number(t.project_id.to_double())
          obj["projectName"] = Json::string(
            project_names.get(t.project_id).unwrap_or("项目#\{t.project_id}"),
          )
          obj["name"] = Json::string(t.name)
          obj["columnName"] = Json::string(t.column_name)
          obj["pLevel"] = Json::number(t.p_level.to_double())
          obj["pName"] = Json::string(p_label)
          obj["pColor"] = Json::string(
            if t.p_color != "" { t.p_color } else { p_col },
          )
          obj["endAt"] = Json::string(format_opt_date_ms(t.end_at_ms))
          obj["updatedAt"] = Json::string(format_opt_date_ms(t.updated_at_ms))
          obj["isOverdue"] = Json::boolean(ov)
          obj["isStale"] = Json::boolean(st)
          member_tasks.push(Json::object(obj))
        }
        res["memberTasks"] = Json::array(member_tasks)
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/analytics/risks
    if segs.length() == 3 &&
      segs[1] == "analytics" &&
      segs[2] == "risks" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let filter_pids = parse_csv_ints(query.get("projectIds").unwrap_or(""))
      let assignee_id = parse_query_int(query, "assigneeId")
      let priority_filter = query.get("priority").unwrap_or("all")
      let risk_type_filter = query.get("riskType").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("").trim().to_owned().to_lower()

      let visible = self.store.list_visible_projects(
        user.userid,
        user.is_admin,
        filter_project_ids=filter_pids,
      )
      let pids = visible.map(p => p.project_id)
      let tasks = self.store.list_tasks_for_projects(pids)
      let project_names : Map[Int32, String] = Map([])
      for p in visible {
        project_names[p.project_id] = p.name
      }
      let all_risks = compute_risk_tasks(
        tasks,
        project_names,
        @plugin_kit.now_ms(),
        self.config.stale_days,
      )

      let filtered : Array[RiskTaskItem] = []
      let mut overdue_total : Int32 = 0
      let mut stale_total : Int32 = 0
      for r in all_risks {
        if r.is_overdue {
          overdue_total += 1
        }
        if r.is_stale {
          stale_total += 1
        }
        if risk_type_filter == "overdue" && !r.is_overdue {
          continue
        }
        if risk_type_filter == "stale" && !r.is_stale {
          continue
        }
        if risk_type_filter == "both" && r.risk_type != "both" {
          continue
        }
        if assignee_id is Some(aid) {
          let matched = r.assignee_ids.contains(aid) || r.owner_userid == aid
          if !matched {
            continue
          }
        }
        if priority_filter != "" && priority_filter != "all" {
          let wanted = @string.parse_int(priority_filter) catch { _ => -1 }
          if wanted >= 0 && r.p_level != wanted {
            continue
          }
        }
        if keyword != "" {
          let hit = r.name.to_lower().contains(keyword) ||
            r.project_name.to_lower().contains(keyword) ||
            r.column_name.to_lower().contains(keyword)
          if !hit {
            continue
          }
        }
        filtered.push(r)
      }

      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(filtered.map(r => r.to_json()))
      res["total"] = Json::number(filtered.length().to_double())
      res["overdueTotal"] = Json::number(overdue_total.to_double())
      res["staleTotal"] = Json::number(stale_total.to_double())
      res["staleDaysThreshold"] = Json::number(self.config.stale_days.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/analytics/export-data (returns complete 3-sheet payload for frontend SheetJS .xlsx generation)
    if segs.length() == 3 &&
      segs[1] == "analytics" &&
      segs[2] == "export-data" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let filter_pids = parse_csv_ints(query.get("projectIds").unwrap_or(""))
      let range_preset = query.get("range").unwrap_or("30d")
      let start_date = query.get("startDate").unwrap_or("")
      let end_date = query.get("endDate").unwrap_or("")
      let (kpi, project_health, _, trend, workload, risks) = self.build_analytics_payload(
        user,
        filter_pids,
        range_preset,
        start_date,
        end_date,
      )
      let res : Map[String, Json] = Map([])
      res["kpi"] = kpi.to_json()
      res["projects"] = Json::array(project_health.map(p => p.to_json()))
      res["workload"] = Json::array(workload.map(m => m.to_json()))
      res["risks"] = Json::array(risks.map(r => r.to_json()))
      res["trend"] = trend.to_json()
      res["generatedDate"] = Json::string(utc_ymd_from_ms(@plugin_kit.now_ms()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/risks/:taskId/nudge
    if segs.length() == 4 &&
      segs[1] == "risks" &&
      segs[3] == "nudge" &&
      req.meth == @http.Post {
      let task_id = @string.parse_int(segs[2]) catch {
        _ => raise @plugin_kit.BadRequest("INVALID_TASK_ID", "无效的任务 ID")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
      let note = json_str(body, "note", "")
      let task = match self.store.get_task_by_id(task_id) {
        Some(t) => t
        None => raise @plugin_kit.NotFound("未找到缓存的任务记录，请先同步")
      }
      if !self.store.user_can_access_project(
        user.userid,
        user.is_admin,
        task.project_id,
      ) {
        raise @plugin_kit.Forbidden("无权限访问该任务所属项目")
      }
      let pname = match self.store.get_project_by_id(task.project_id) {
        Some(p) => p.name
        None => "项目#\{task.project_id}"
      }
      let (sent_count, errors) = self.send_task_nudge(user, task, pname, note)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(sent_count > 0)
      res["sentCount"] = Json::number(sent_count.to_double())
      res["errors"] = Json::array(errors.map(Json::string))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ---- Saved Custom Report Views CRUD ----

    // GET / POST /api/views
    if segs.length() == 2 && segs[1] == "views" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let items = self.store.list_saved_views(user.userid)
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(v => v.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let name = json_str(body, "name", "").trim().to_owned()
          if name == "" || name.length() > 80 {
            raise @plugin_kit.BadRequest(
              "VALIDATION_ERROR",
              "请输入 1-80 字符的视图名称",
            )
          }
          let description = json_str(body, "description", "").trim().to_owned()
          let is_shared = json_bool(body, "isShared", false)
          let project_ids = json_int_array(body, "projectIds")
          let date_range_preset = json_str(body, "dateRangePreset", "30d")
          let start_date = json_str(body, "startDate", "")
          let end_date = json_str(body, "endDate", "")
          let group_by = json_str(body, "groupBy", "project")
          let risk_filter = json_str(body, "riskFilter", "all")
          let created = self.store.create_saved_view(
            user.userid,
            name,
            description~,
            is_shared~,
            project_ids~,
            date_range_preset~,
            start_date~,
            end_date~,
            group_by~,
            risk_filter~,
          )
          let res : Map[String, Json] = Map([])
          res["view"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PATCH / DELETE /api/views/:id
    if segs.length() == 3 && segs[1] == "views" {
      let id = segs[2]
      let existing = match self.store.get_saved_view(id) {
        Some(v) => v
        None => raise @plugin_kit.NotFound("自定义报表视图不存在")
      }
      if existing.owner_userid != user.userid && !user.is_admin {
        raise @plugin_kit.Forbidden("仅视图创建者或 BI 管理员可修改")
      }
      match req.meth {
        @http.Patch => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let name = match json_opt_str(body, "name") {
            Some(n) => {
              let t = n.trim().to_owned()
              if t == "" || t.length() > 80 {
                raise @plugin_kit.BadRequest(
                  "VALIDATION_ERROR",
                  "视图名称必须为 1-80 字符",
                )
              }
              Some(t)
            }
            None => None
          }
          let description = json_opt_str(body, "description")
          let is_shared : Bool? = if body.contains("isShared") {
            Some(json_bool(body, "isShared", existing.is_shared))
          } else {
            None
          }
          let project_ids : Array[Int32]? = if body.contains("projectIds") {
            Some(json_int_array(body, "projectIds"))
          } else {
            None
          }
          let date_range_preset = json_opt_str(body, "dateRangePreset")
          let start_date = json_opt_str(body, "startDate")
          let end_date = json_opt_str(body, "endDate")
          let group_by = json_opt_str(body, "groupBy")
          let risk_filter = json_opt_str(body, "riskFilter")
          match
            self.store.update_saved_view(
              id,
              name?,
              description?,
              is_shared?,
              project_ids?,
              date_range_preset?,
              start_date?,
              end_date?,
              group_by?,
              risk_filter?,
            ) {
            Some(v) => {
              let res : Map[String, Json] = Map([])
              res["view"] = v.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("自定义报表视图不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let _ = self.store.delete_saved_view(id)
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // ---- Weekly Report Schedules CRUD & Test Send ----

    // GET / POST /api/weekly-reports
    if segs.length() == 2 && segs[1] == "weekly-reports" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let items = self.store.list_weekly_schedules()
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(s => s.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let name = json_str(body, "name", "").trim().to_owned()
          if name == "" || name.length() > 80 {
            raise @plugin_kit.BadRequest(
              "VALIDATION_ERROR",
              "请输入 1-80 字符的周报任务名称",
            )
          }
          let enabled = json_bool(body, "enabled", true)
          let day_of_week = json_int(body, "dayOfWeek", 5)
          if day_of_week < 1 || day_of_week > 7 {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "周几范围必须为 1-7")
          }
          let send_time = validate_send_time(json_str(body, "sendTime", "17:00"))
          let target_dialog_ids = json_int_array(body, "targetDialogIds")
          let target_user_ids = json_int_array(body, "targetUserIds")
          let project_ids = json_int_array(body, "projectIds")
          let include_overload = json_bool(body, "includeOverload", true)
          let include_risks = json_bool(body, "includeRisks", true)
          let created = self.store.create_weekly_schedule(
            name,
            user.userid,
            enabled~,
            day_of_week~,
            send_time~,
            target_dialog_ids~,
            target_user_ids~,
            project_ids~,
            include_overload~,
            include_risks~,
          )
          let res : Map[String, Json] = Map([])
          res["schedule"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/weekly-reports/:id/send-test
    if segs.length() == 4 &&
      segs[1] == "weekly-reports" &&
      segs[3] == "send-test" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let id = segs[2]
      let schedule = match self.store.get_weekly_schedule(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("定时周报配置不存在")
      }
      let (sent_groups, sent_users, preview_md, errors) = self.dispatch_weekly_report(
        schedule,
        operator_token=Some(user.token),
        is_admin=user.is_admin,
        viewer_userid=user.userid,
      )
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(sent_groups > 0 || sent_users > 0)
      res["sentGroups"] = Json::number(sent_groups.to_double())
      res["sentUsers"] = Json::number(sent_users.to_double())
      res["preview"] = Json::string(preview_md)
      res["errors"] = Json::array(errors.map(Json::string))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PATCH / DELETE /api/weekly-reports/:id
    if segs.length() == 3 && segs[1] == "weekly-reports" {
      let id = segs[2]
      let existing = match self.store.get_weekly_schedule(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("定时周报配置不存在")
      }
      if existing.created_by != user.userid && !user.is_admin {
        raise @plugin_kit.Forbidden("仅创建者或 BI 管理员可修改周报配置")
      }
      match req.meth {
        @http.Patch => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let name = match json_opt_str(body, "name") {
            Some(n) => {
              let t = n.trim().to_owned()
              if t == "" || t.length() > 80 {
                raise @plugin_kit.BadRequest(
                  "VALIDATION_ERROR",
                  "周报名称必须为 1-80 字符",
                )
              }
              Some(t)
            }
            None => None
          }
          let enabled : Bool? = if body.contains("enabled") {
            Some(json_bool(body, "enabled", existing.enabled))
          } else {
            None
          }
          let day_of_week : Int32? = match json_opt_int(body, "dayOfWeek") {
            Some(d) => {
              if d < 1 || d > 7 {
                raise @plugin_kit.BadRequest(
                  "VALIDATION_ERROR",
                  "周几范围必须为 1-7",
                )
              }
              Some(d)
            }
            None => None
          }
          let send_time : String? = match json_opt_str(body, "sendTime") {
            Some(st) => Some(validate_send_time(st))
            None => None
          }
          let target_dialog_ids : Array[Int32]? = if body.contains(
            "targetDialogIds",
          ) {
            Some(json_int_array(body, "targetDialogIds"))
          } else {
            None
          }
          let target_user_ids : Array[Int32]? = if body.contains(
            "targetUserIds",
          ) {
            Some(json_int_array(body, "targetUserIds"))
          } else {
            None
          }
          let project_ids : Array[Int32]? = if body.contains("projectIds") {
            Some(json_int_array(body, "projectIds"))
          } else {
            None
          }
          let include_overload : Bool? = if body.contains("includeOverload") {
            Some(json_bool(body, "includeOverload", existing.include_overload))
          } else {
            None
          }
          let include_risks : Bool? = if body.contains("includeRisks") {
            Some(json_bool(body, "includeRisks", existing.include_risks))
          } else {
            None
          }
          match
            self.store.update_weekly_schedule(
              id,
              name?,
              enabled?,
              day_of_week?,
              send_time?,
              target_dialog_ids?,
              target_user_ids?,
              project_ids?,
              include_overload?,
              include_risks?,
            ) {
            Some(s) => {
              let res : Map[String, Json] = Map([])
              res["schedule"] = s.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("定时周报配置不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let _ = self.store.delete_weekly_schedule(id)
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/exports (SheetJS frontend Base64 -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "bi-insights-report.xlsx")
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
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      }
      let token = self.downloads.create_base64(filename, b64, mime~)
      let safe_name = @plugin_kit.sanitize_filename(filename)
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/bi-insights/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/groups
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "groups" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let q = query.get("q").unwrap_or("")
      let items = self.list_dootask_groups(user.token, query=q)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(g => g.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found")
  } catch {
    err => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(err))
    }
  }
}

///|
/// Start the HTTP server loop bound to `srv`.
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  )
}
