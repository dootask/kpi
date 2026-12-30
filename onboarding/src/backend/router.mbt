///|
/// Shared application state and HTTP router for DooTask Onboarding & Offboarding Center.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : ((String) -> Array[DepartmentLite])?
  mut projects_hook : ((String) -> Array[DooTaskProjectLite])?
  mut pending_tasks_hook : ((Int32, String) -> Int32)?
  mut create_task_hook : ((Int32, String, String, Array[Int32]) -> @plugin_kit.CreatedTask)?
}

///|
pub fn AppState::init(
  config : AppConfig,
) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    uploads_dir=config.uploads_dir,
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
    user_cache: Map([]),
    auth_hook: None,
    notify_hook: None,
    badge_hook: None,
    departments_hook: None,
    projects_hook: None,
    pending_tasks_hook: None,
    create_task_hook: None,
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
pub fn AppState::set_departments_hook(
  self : AppState,
  hook : ((String) -> Array[DepartmentLite])?,
) -> Unit {
  self.departments_hook = hook
}

///|
pub fn AppState::set_projects_hook(
  self : AppState,
  hook : ((String) -> Array[DooTaskProjectLite])?,
) -> Unit {
  self.projects_hook = hook
}

///|
pub fn AppState::set_pending_tasks_hook(
  self : AppState,
  hook : ((Int32, String) -> Int32)?,
) -> Unit {
  self.pending_tasks_hook = hook
}

///|
pub fn AppState::set_create_task_hook(
  self : AppState,
  hook : ((Int32, String, String, Array[Int32]) -> @plugin_kit.CreatedTask)?,
) -> Unit {
  self.create_task_hook = hook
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
  max_bytes~ : Int = 2 * 1024 * 1024,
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
fn header_content_type(
  headers : Map[@http.CaseInsensitiveString, String],
) -> String {
  headers
    .get(@http.CaseInsensitiveString("content-type"))
    .unwrap_or("")
    .trim()
    .to_owned()
}

///|
fn multipart_field_str(
  parts : Array[@plugin_kit.MultipartPart],
  field_name : String,
) -> String {
  for p in parts {
    if p.name == field_name && p.filename is None {
      return (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
    }
  }
  ""
}

///|
fn multipart_file_part(
  parts : Array[@plugin_kit.MultipartPart],
  names : Array[String],
) -> @plugin_kit.MultipartPart? {
  for p in parts {
    if p.filename is Some(_) {
      for target in names {
        if p.name == target {
          return Some(p)
        }
      }
    }
  }
  None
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
    avatar: normalize_avatar(
      u.userimg,
      dootask_server=self.config.dootask_server,
    ),
    is_admin: u.is_admin,
    token: u.token,
  }
}

///|
fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim()
  if s.is_empty() {
    return default_val
  }
  let mut acc = 0
  for ch in s {
    let code = ch.to_int()
    if code < 48 || code > 57 {
      return default_val
    }
    acc = acc * 10 + (code - 48)
    if acc > 100000 {
      return 100000
    }
  }
  acc
}

///|
fn split_search_tokens(raw : String) -> Array[String] {
  let out : Array[String] = []
  let lower = raw.trim().to_owned().to_lower()
  if lower == "" {
    return out
  }
  for part in lower.split(" ") {
    let s = part.trim().to_owned()
    if s != "" {
      out.push(s)
    }
  }
  out
}

///|
fn haystack_matches(haystack : String, tokens : Array[String]) -> Bool {
  if tokens.is_empty() {
    return false
  }
  let h = haystack.to_lower()
  for tok in tokens {
    if !h.contains(tok) {
      return false
    }
  }
  true
}

///|
fn search_process_type_label(process_type : String, is_en : Bool) -> String {
  if process_type == "offboarding" {
    if is_en { "Offboarding" } else { "离职交接" }
  } else if is_en {
    "Onboarding"
  } else {
    "入职"
  }
}

///|
fn search_process_status_info(status : String, is_en : Bool) -> (String, String) {
  match status {
    "probation_review" =>
      (if is_en { "Probation Review" } else { "待转正" }, "warning")
    "completed" =>
      (if is_en { "Completed" } else { "已办结" }, "success")
    "cancelled" =>
      (if is_en { "Cancelled" } else { "已取消" }, "muted")
    _ => (if is_en { "In Progress" } else { "进行中" }, "info")
  }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let safe_tone = match tone {
    "success" | "danger" | "warning" | "info" | "muted" => tone
    _ => "muted"
  }
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(safe_tone)
  Json::object(t)
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/onboarding/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/onboarding/api/") {
    return pathname[16:].to_owned()
  }
  pathname
}

///|
fn build_ledger_csv(processes : Array[EmployeeProcess]) -> String {
  let lines : Array[String] = [
    "\u{FEFF}流程ID,类型,状态,员工姓名,岗位,部门,入/离职日期,试用期截止,直属主管,导师,HR,IT,总项数,已完成,逾期数,进度%,转正结论",
  ]
  for p in processes {
    let cols : Array[String] = [
      p.id,
      if p.process_type == "offboarding" { "离职交接" } else { "新员工入职" },
      p.status,
      p.employee_name,
      p.job_title,
      p.department_name,
      p.start_date,
      p.probation_end_date,
      p.manager_name,
      p.mentor_name,
      p.hr_name,
      p.it_name,
      p.metrics.total_items.to_string(),
      p.metrics.completed_items.to_string(),
      p.metrics.overdue_items.to_string(),
      p.metrics.progress_pct.to_string(),
      decision_label_zh(p.probation_decision),
    ]
    let escaped = cols.map(c => @plugin_kit.csv_escape(c))
    lines.push(escaped.join(","))
  }
  lines.join("\r\n")
}

///|
fn attachment_ext_mime(ext : String) -> String {
  match ext {
    ".pdf" => "application/pdf"
    ".png" => "image/png"
    ".jpg" | ".jpeg" => "image/jpeg"
    ".webp" => "image/webp"
    _ => "application/octet-stream"
  }
}

///|
/// Main HTTP request dispatcher for API routes and precompressed static SPA files.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_pathname)

  // Non-API routes -> precompressed .br/.gz static SPA server
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/onboarding",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/onboarding",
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

  try {
    // Public health check
    if segs.length() == 2 &&
      segs[1] == "health" &&
      (req.meth == @http.Get || req.meth == @http.Head) {
      drain_body(body_reader)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["service"] = Json::string("onboarding")
      res["version"] = Json::string(self.config.version)
      res["timestamp"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // Public 60-second single-use short-link download / preview
    if segs.length() == 3 &&
      segs[1] == "downloads" &&
      (req.meth == @http.Get || req.meth == @http.Head) {
      drain_body(body_reader)
      let token = segs[2]
      self.downloads.serve(
        token,
        conn,
        consume=true,
        is_head=req.meth == @http.Head,
      )
      return
    }

    // All remaining /api/* endpoints require authentication
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let default_it_users : Array[UserLite] = []
      if !self.config.default_it_user_ids.is_empty() {
        let resolved = self.resolve_users(
          self.config.default_it_user_ids,
          Some(user.token),
        )
        for uid in self.config.default_it_user_ids {
          if resolved.get(uid) is Some(u) {
            default_it_users.push(u)
          }
        }
      }
      let badge_count = self.store.count_user_badge(user.userid, user.is_admin)
      let my_ob = self.store.get_my_onboarding_detail(user)
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["badgeCount"] = Json::number(badge_count.to_double())
      res["defaultItUsers"] = Json::array(
        default_it_users.map(u => u.to_json()),
      )
      res["hasMyOnboarding"] = Json::boolean(my_ob is Some(_))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dashboard
    if segs.length() == 2 && segs[1] == "dashboard" && req.meth == @http.Get {
      drain_body(body_reader)
      let summary = self.store.get_dashboard_for_user(user)
      @plugin_kit.send_json(conn, 200, summary.to_json())
      return
    }

    // GET /api/my-onboarding (New hire personal onboarding pass view)
    if segs.length() == 2 &&
      segs[1] == "my-onboarding" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let detail = self.store.get_my_onboarding_detail(user)
      let res : Map[String, Json] = Map([])
      match detail {
        Some(d) => {
          res["found"] = Json::boolean(true)
          res["detail"] = d.to_json()
        }
        None => {
          res["found"] = Json::boolean(false)
          res["detail"] = Json::null()
        }
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/departments
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "departments" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let depts = self.list_dootask_departments(user.token)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(depts.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/projects
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "projects" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let projects = self.list_dootask_projects(user.token)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(projects.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/users/:userid/pending-tasks
    if segs.length() == 5 &&
      segs[1] == "dootask" &&
      segs[2] == "users" &&
      segs[4] == "pending-tasks" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let target_uid = @string.parse_int(segs[3]) catch {
        _ => raise @plugin_kit.BadRequest("INVALID_USERID", "无效的用户 ID")
      }
      let cnt = self.count_user_pending_tasks(target_uid, user.token)
      let res : Map[String, Json] = Map([])
      res["userid"] = Json::number(target_uid.to_double())
      res["pendingTasks"] = Json::number(cnt.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/templates
    if segs.length() == 2 && segs[1] == "templates" && req.meth == @http.Get {
      drain_body(body_reader)
      let ptype = query.get("type").unwrap_or("")
      let items = self.store.list_templates(process_type=ptype)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(t => t.to_json()))
      res["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/templates (Admin / HR only)
    if segs.length() == 2 && segs[1] == "templates" && req.meth == @http.Post {
      if !user.is_admin {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅 HR / 管理员可创建流程模板")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
      let name = json_str(body, "name", "")
      let process_type = json_str(body, "processType", "onboarding")
      let department_name = json_str(body, "departmentName", "")
      let description = json_str(body, "description", "")
      let is_default = json_bool(body, "isDefault", false)
      let raw_items : Array[Map[String, Json]] = []
      if body.get("items") is Some(Array(arr)) {
        for el in arr {
          if el is Object(m) {
            raw_items.push(m)
          }
        }
      }
      let tpl = self.store.create_template(
        name,
        process_type,
        department_name,
        description,
        is_default,
        raw_items,
        user.userid,
      )
      let res : Map[String, Json] = Map([])
      res["template"] = tpl.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // PATCH /api/templates/:id (Admin / HR only)
    if segs.length() == 3 && segs[1] == "templates" && req.meth == @http.Patch {
      if !user.is_admin {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅 HR / 管理员可编辑流程模板")
      }
      let tid = segs[2]
      let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
      match self.store.update_template(tid, body) {
        None => raise @plugin_kit.NotFound("模板不存在")
        Some(tpl) => {
          let res : Map[String, Json] = Map([])
          res["template"] = tpl.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
        }
      }
      return
    }

    // DELETE /api/templates/:id (Admin / HR only)
    if segs.length() == 3 &&
      segs[1] == "templates" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅 HR / 管理员可删除流程模板")
      }
      let tid = segs[2]
      if !self.store.delete_template(tid) {
        raise @plugin_kit.NotFound("模板不存在")
      }
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/processes
    if segs.length() == 2 && segs[1] == "processes" && req.meth == @http.Get {
      drain_body(body_reader)
      let ptype = query.get("type").unwrap_or("")
      let status = query.get("status").unwrap_or("")
      let department = query.get("department").unwrap_or("")
      let keyword = query.get("keyword").unwrap_or("")
      let probation_soon = query.get("probationSoon").unwrap_or("") == "true"
      let mine_only = query.get("mine").unwrap_or("") == "true"
      let list = self.store.list_processes_for_user(
        user,
        process_type=ptype,
        status~,
        department~,
        keyword~,
        probation_soon~,
        mine_only~,
      )
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(list.map(p => p.to_json()))
      res["total"] = Json::number(list.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/processes
    if segs.length() == 2 && segs[1] == "processes" && req.meth == @http.Post {
      if !user.is_admin {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅 HR / 管理员可发起员工入离职流程")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
      let process_type = json_str(body, "processType", "onboarding")
      let emp_uid = json_int(body, "employeeUserId", 0)
      let mut pending_tasks = json_int(body, "dootaskPendingTasks", -1)
      if process_type == "offboarding" && pending_tasks < 0 {
        pending_tasks = if emp_uid > 0 {
          self.count_user_pending_tasks(emp_uid, user.token)
        } else {
          0
        }
      }
      if pending_tasks < 0 {
        pending_tasks = 0
      }

      // If no IT user was passed in body, auto-fill default ONBOARDING_IT_USER_IDS[0]
      if json_int(body, "itId", 0) <= 0 &&
        json_str(body, "itName", "") == "" &&
        !self.config.default_it_user_ids.is_empty() {
        let def_it_id = self.config.default_it_user_ids[0]
        let resolved = self.resolve_users([def_it_id], Some(user.token))
        if resolved.get(def_it_id) is Some(it_u) {
          body["itId"] = Json::number(it_u.userid.to_double())
          body["itName"] = Json::string(it_u.nickname)
          body["itAvatar"] = Json::string(it_u.avatar)
        }
      }

      let detail = self.store.create_process(
        body,
        user,
        dootask_pending_tasks=pending_tasks,
      )
      let proc = detail.process

      // Send DooTask notification to key participants & optional group
      let type_title = if proc.process_type == "offboarding" {
        "离职交接与安全回收启动"
      } else {
        "新员工入职流程启动"
      }
      let lines : Array[String] = [
        "**【\{type_title}】\{proc.employee_name}（\{proc.department_name} · \{proc.job_title}）**",
        "- **模板**：\{proc.template_name}（共 \{detail.items.length()} 项清单）",
        "- **关键日期**：\{proc.start_date}",
      ]
      if proc.process_type == "offboarding" && proc.dootask_pending_tasks > 0 {
        lines.push(
          "- **任务交接提醒**：检测到工作区有 \{proc.dootask_pending_tasks} 项未完结任务待移交",
        )
      }
      if proc.process_type == "onboarding" && proc.probation_end_date != "" {
        lines.push("- **试用期截止**：\{proc.probation_end_date}")
      }
      lines.push("")
      lines.push(
        build_open_process_card(
          Some(proc.id),
          "查看流程清单并开始协作",
          app_id=self.config.app_id,
        ),
      )
      let md = lines.join("\n")

      let targets : Array[Int32] = []
      for uid in [
        proc.employee_user_id,
        proc.manager_id,
        proc.mentor_id,
        proc.it_id,
      ] {
        if uid > 0 && uid != user.userid && !targets.contains(uid) {
          targets.push(uid)
        }
      }
      for uid in targets {
        let _ = self.notify_user(uid, md, operator_token=Some(user.token))
      }
      if proc.notify_group_id > 0 {
        let _ = self.notify_group(
          proc.notify_group_id,
          md,
          operator_token=Some(user.token),
        )
      }

      self.refresh_all_user_badges(extra_user_ids=targets)
      @plugin_kit.send_json(conn, 201, detail.to_json())
      return
    }

    // GET /api/processes/:id
    if segs.length() == 3 && segs[1] == "processes" && req.meth == @http.Get {
      drain_body(body_reader)
      let pid = segs[2]
      let detail = match self.store.get_process_detail(pid) {
        Some(d) => d
        None => raise @plugin_kit.NotFound("流程档案不存在")
      }
      let assignees = detail.items.map(i => i.assignee_id)
      if !can_access_process(user, detail.process, assignees) {
        raise @plugin_kit.Forbidden("无权查看该员工的入离职档案")
      }
      @plugin_kit.send_json(conn, 200, detail.to_json())
      return
    }

    // PATCH /api/processes/:id
    if segs.length() == 3 && segs[1] == "processes" && req.meth == @http.Patch {
      let pid = segs[2]
      let detail = match self.store.get_process_detail(pid) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("流程档案不存在")
        }
      }
      if !can_manage_process(user, detail.process) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅 HR / 直属主管或管理员可修改流程档案")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
      match self.store.update_process(pid, body, user) {
        None => raise @plugin_kit.NotFound("流程档案不存在")
        Some(updated) => {
          self.refresh_all_user_badges()
          @plugin_kit.send_json(conn, 200, updated.to_json())
        }
      }
      return
    }

    // DELETE /api/processes/:id (Admin / HR only)
    if segs.length() == 3 &&
      segs[1] == "processes" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅 HR / 管理员可删除流程档案")
      }
      let pid = segs[2]
      if !self.store.delete_process(pid) {
        raise @plugin_kit.NotFound("流程档案不存在")
      }
      self.refresh_all_user_badges()
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/processes/:id/complete  (MANDATORY COMPLETION GATE -> HTTP 409 MANDATORY_ITEMS_PENDING)
    if segs.length() == 4 &&
      segs[1] == "processes" &&
      segs[3] == "complete" &&
      req.meth == @http.Post {
      let pid = segs[2]
      let detail = match self.store.get_process_detail(pid) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("流程档案不存在")
        }
      }
      if !can_manage_process(user, detail.process) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅 HR / 直属主管或管理员可办结此流程")
      }
      let body = read_optional_json_object(body_reader)
      let note = json_str(body, "note", "")
      match self.store.complete_process(pid, user, note~) {
        Err(pending) => {
          let obj : Map[String, Json] = Map([])
          let msg = "存在 \{pending.length()} 项强制签收清单未完成，禁止办结归档"
          obj["error"] = Json::string(msg)
          obj["message"] = Json::string(msg)
          obj["code"] = Json::string("MANDATORY_ITEMS_PENDING")
          obj["pendingCount"] = Json::number(pending.length().to_double())
          obj["pendingMandatoryItems"] = Json::array(
            pending.map(i => i.to_json()),
          )
          @plugin_kit.send_json(conn, 409, Json::object(obj))
          return
        }
        Ok(updated) => {
          self.refresh_all_user_badges()
          @plugin_kit.send_json(conn, 200, updated.to_json())
          return
        }
      }
    }

    // POST /api/processes/:id/remind (Manual nudge to pending assignees & optional group)
    if segs.length() == 4 &&
      segs[1] == "processes" &&
      segs[3] == "remind" &&
      req.meth == @http.Post {
      let pid = segs[2]
      let detail = match self.store.get_process_detail(pid) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("流程档案不存在")
        }
      }
      if !can_manage_process(user, detail.process) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅 HR / 直属主管或管理员可发送催办通知")
      }
      let body = read_optional_json_object(body_reader)
      let custom_msg = json_str(body, "message", "")
      let target_item_id = json_str(body, "itemId", "")
      let pending_items : Array[ProcessItem] = []
      for it in detail.items {
        if it.status != "completed" {
          if target_item_id == "" || it.id == target_item_id {
            pending_items.push(it)
          }
        }
      }
      let recipients : Array[Int32] = []
      for it in pending_items {
        if it.assignee_id > 0 && !recipients.contains(it.assignee_id) {
          recipients.push(it.assignee_id)
        }
      }
      let type_label = if detail.process.process_type == "offboarding" {
        "离职交接"
      } else {
        "入职流程"
      }
      let lines : Array[String] = [
        "**【\{type_label}催办提醒】\{detail.process.employee_name}（\{detail.process.department_name}）**",
        "- **发起催办人**：\{user.nickname}",
        "- **待办清单数**：\{pending_items.length()} 项",
      ]
      let mut shown = 0
      for it in pending_items {
        if shown >= 5 {
          break
        }
        let mand = if it.mandatory { " [强制签收]" } else { "" }
        lines.push("- 待办：\{it.title}\{mand}（截止 \{it.due_date}）")
        shown += 1
      }
      if custom_msg != "" {
        lines.push("- **附加说明**：\{custom_msg}")
      }
      lines.push("")
      lines.push(
        build_open_process_card(
          Some(pid),
          "立即查看并签收",
          app_id=self.config.app_id,
        ),
      )
      let md = lines.join("\n")

      let mut sent_count : Int32 = 0
      for uid in recipients {
        if self.notify_user(uid, md, operator_token=Some(user.token)) {
          sent_count += 1
        }
      }
      if detail.process.notify_group_id > 0 {
        let _ = self.notify_group(
          detail.process.notify_group_id,
          md,
          operator_token=Some(user.token),
        )
      }

      let tl_id = "tl_" + @plugin_kit.random_hex(6)
      self.store.add_timeline_event(
        tl_id,
        pid,
        "reminded",
        user.userid,
        user.nickname,
        "发送了清单催办提醒（\{pending_items.length()} 项待办）",
        custom_msg,
        @plugin_kit.now_iso(),
      )

      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["notifiedUsers"] = Json::number(sent_count.to_double())
      res["pendingItems"] = Json::number(pending_items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/processes/:id/items
    if segs.length() == 4 &&
      segs[1] == "processes" &&
      segs[3] == "items" &&
      req.meth == @http.Post {
      let pid = segs[2]
      let detail = match self.store.get_process_detail(pid) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("流程档案不存在")
        }
      }
      if !can_manage_process(user, detail.process) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅 HR / 直属主管或管理员可追加清单项")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let item = self.store.add_process_item(pid, body, user)
      self.refresh_all_user_badges()
      let res : Map[String, Json] = Map([])
      res["item"] = item.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // PATCH /api/items/:id
    if segs.length() == 3 && segs[1] == "items" && req.meth == @http.Patch {
      let item_id = segs[2]
      let existing = match self.store.get_process_item(item_id) {
        Some(i) => i
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("清单项不存在")
        }
      }
      let detail = match self.store.get_process_detail(existing.process_id) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("所属流程不存在")
        }
      }
      if !can_edit_process_item(user, detail.process, existing) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("您无权操作该角色负责的清单项")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let updated = match self.store.update_process_item(item_id, body, user) {
        Some(i) => i
        None => raise @plugin_kit.NotFound("清单项不存在")
      }
      self.refresh_all_user_badges()
      let refreshed = self.store.get_process_detail(existing.process_id)
      let res : Map[String, Json] = Map([])
      res["item"] = updated.to_json()
      res["process"] = match refreshed {
        Some(d) => d.process.to_json()
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/items/:id
    if segs.length() == 3 && segs[1] == "items" && req.meth == @http.Delete {
      drain_body(body_reader)
      let item_id = segs[2]
      let existing = match self.store.get_process_item(item_id) {
        Some(i) => i
        None => raise @plugin_kit.NotFound("清单项不存在")
      }
      let detail = match self.store.get_process_detail(existing.process_id) {
        Some(d) => d
        None => raise @plugin_kit.NotFound("所属流程不存在")
      }
      if !can_manage_process(user, detail.process) {
        raise @plugin_kit.Forbidden("仅 HR / 直属主管或管理员可删除清单项")
      }
      let _ = self.store.delete_process_item(item_id)
      self.refresh_all_user_badges()
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/items/:id/dispatch-task (One-click dispatch checklist item as real DooTask task)
    if segs.length() == 4 &&
      segs[1] == "items" &&
      segs[3] == "dispatch-task" &&
      req.meth == @http.Post {
      let item_id = segs[2]
      let existing = match self.store.get_process_item(item_id) {
        Some(i) => i
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("清单项不存在")
        }
      }
      let detail = match self.store.get_process_detail(existing.process_id) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("所属流程不存在")
        }
      }
      if !can_edit_process_item(user, detail.process, existing) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权派发该清单项任务")
      }
      let body = read_optional_json_object(body_reader)
      let project_id = json_int(
        body,
        "projectId",
        detail.process.dootask_project_id,
      )
      if project_id <= 0 {
        raise @plugin_kit.BadRequest(
          "MISSING_PROJECT_ID",
          "请先选择要派发的目标项目",
        )
      }
      let created = self.dispatch_item_as_task(
        detail.process,
        existing,
        project_id,
        user.token,
      )
      self.store.bind_item_dootask_task(item_id, created.project_id, created.id)
      let tl_id = "tl_" + @plugin_kit.random_hex(6)
      self.store.add_timeline_event(
        tl_id,
        existing.process_id,
        "task_dispatched",
        user.userid,
        user.nickname,
        "已将清单项「\{existing.title}」派发为协作任务 #\{created.id}",
        "项目 ID：\{created.project_id}",
        @plugin_kit.now_iso(),
      )
      let updated_item = self.store.get_process_item(item_id)
      let res : Map[String, Json] = Map([])
      res["task"] = created.to_json()
      res["item"] = match updated_item {
        Some(i) => i.to_json()
        None => existing.to_json()
      }
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET /api/processes/:id/probation
    if segs.length() == 4 &&
      segs[1] == "processes" &&
      segs[3] == "probation" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let pid = segs[2]
      let detail = match self.store.get_process_detail(pid) {
        Some(d) => d
        None => raise @plugin_kit.NotFound("流程档案不存在")
      }
      let assignees = detail.items.map(i => i.assignee_id)
      if !can_access_process(user, detail.process, assignees) {
        raise @plugin_kit.Forbidden("无权查看该员工的转正评估表")
      }
      let res : Map[String, Json] = Map([])
      res["probation"] = match detail.probation {
        Some(p) => p.to_json()
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT /api/processes/:id/probation
    if segs.length() == 4 &&
      segs[1] == "processes" &&
      segs[3] == "probation" &&
      (req.meth == @http.Put || req.meth == @http.Patch) {
      let pid = segs[2]
      let detail = match self.store.get_process_detail(pid) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("流程档案不存在")
        }
      }
      let assignees = detail.items.map(i => i.assignee_id)
      if !can_access_process(user, detail.process, assignees) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权提交该员工的转正评估")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
      let updated = self.store.save_probation_review(pid, body, user)

      // Notify manager/HR or employee on probation review milestone
      let proc = updated.process
      if updated.probation is Some(prob) {
        if prob.decision != "pending" && proc.employee_user_id > 0 {
          let md = [
            "**【转正评估结果通知】\{proc.employee_name}**",
            "- **评估结论**：\{decision_label_zh(prob.decision)}",
            "- **审批人**：\{user.nickname}",
            "",
            build_open_process_card(
              Some(pid),
              "查看转正评估详情",
              app_id=self.config.app_id,
              tab="probation",
            ),
          ].join("\n")
          let _ = self.notify_user(
            proc.employee_user_id,
            md,
            operator_token=Some(user.token),
          )
        }
      }

      self.refresh_all_user_badges()
      @plugin_kit.send_json(conn, 200, updated.to_json())
      return
    }

    // POST /api/processes/:id/attachments (Strict whitelist: JPG/PNG/WebP/PDF; blocks SVG/HTML/XSS)
    if segs.length() == 4 &&
      segs[1] == "processes" &&
      segs[3] == "attachments" &&
      req.meth == @http.Post {
      let pid = segs[2]
      let detail = match self.store.get_process_detail(pid) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("流程档案不存在")
        }
      }
      let assignees = detail.items.map(i => i.assignee_id)
      if !can_access_process(user, detail.process, assignees) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权向该流程上传附件")
      }
      let ct = header_content_type(req.headers)
      let raw_body = @plugin_kit.read_body_bytes(
        body_reader,
        MAX_ATTACHMENT_BYTES + 256 * 1024,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw_body)
      let file_part = match multipart_file_part(parts, ["file", "attachment"]) {
        Some(p) => p
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "请上传附件文件")
      }
      let orig_name = file_part.filename.unwrap_or("attachment")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          file_part.content_type,
          file_part.data,
          allowed_exts=[".jpg", ".jpeg", ".png", ".webp", ".pdf"],
          max_bytes=MAX_ATTACHMENT_BYTES,
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }
      let item_id = multipart_field_str(parts, "itemId")
      let stored_name = "att_" + @plugin_kit.random_hex(8) + validated.ext
      let full_path = "\{self.config.uploads_dir}/\{stored_name}"
      @fs.write_file(full_path, file_part.data) catch {
        e =>
          raise @plugin_kit.Internal(
            "保存附件失败: \{@debug.to_string(e)}",
          )
      }
      let canonical_mime = attachment_ext_mime(validated.ext)
      let att = self.store.create_attachment(
        pid,
        item_id,
        validated.filename,
        stored_name,
        canonical_mime,
        validated.size,
        user,
      )
      let res : Map[String, Json] = Map([])
      res["attachment"] = att.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/attachments/:id/sign (60-second single-use short link)
    if segs.length() == 4 &&
      segs[1] == "attachments" &&
      segs[3] == "sign" &&
      req.meth == @http.Post {
      let att_id = segs[2]
      let att = match self.store.get_attachment(att_id) {
        Some(a) => a
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("附件不存在")
        }
      }
      let detail = match self.store.get_process_detail(att.process_id) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("所属流程不存在")
        }
      }
      let assignees = detail.items.map(i => i.assignee_id)
      if !can_access_process(user, detail.process, assignees) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权访问该附件")
      }
      let body = read_optional_json_object(body_reader)
      let inline_preview = json_bool(body, "inline", false)
      let full_path = "\{self.config.uploads_dir}/\{att.stored_name}"
      let token = self.downloads.create_file(
        att.filename,
        full_path,
        mime=att.mime,
        inline=inline_preview,
        ttl_ms=60_000L,
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/onboarding/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(att.filename)
      res["mime"] = Json::string(att.mime)
      res["expiresInSeconds"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/attachments/:id
    if segs.length() == 3 &&
      segs[1] == "attachments" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      let att_id = segs[2]
      let att = match self.store.get_attachment(att_id) {
        Some(a) => a
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      let detail = match self.store.get_process_detail(att.process_id) {
        Some(d) => d
        None => raise @plugin_kit.NotFound("所属流程不存在")
      }
      if !can_manage_process(user, detail.process) &&
        att.uploaded_by != user.userid {
        raise @plugin_kit.Forbidden("无权删除该附件")
      }
      let _ = self.store.delete_attachment(att_id)
      let full_path = "\{self.config.uploads_dir}/\{att.stored_name}"
      @fs.remove(full_path) catch { _ => () }
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports (Dual-sheet .xlsx base64 passthrough or CSV fallback -> 60s short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = read_optional_json_object(
        body_reader,
        max_bytes=20 * 1024 * 1024,
      )
      let date_str = today_iso_date()
      let maybe_b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => Some(s)
        _ => json_opt_str(body, "content_base64")
      }
      if maybe_b64 is Some(b64) && b64 != "" {
        let filename = json_str(
          body,
          "filename",
          "onboarding-report-\{date_str}.xlsx",
        )
        let mime = json_str(
          body,
          "mime",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let token = self.downloads.create_base64(filename, b64, mime~)
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string("/apps/onboarding/api/downloads/\{token}")
        res["filename"] = Json::string(@plugin_kit.sanitize_filename(filename))
        res["format"] = Json::string("xlsx")
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      let procs = self.store.list_processes_for_user(user)
      let csv = build_ledger_csv(procs)
      let filename = "onboarding-ledger-\{date_str}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/onboarding/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["count"] = Json::number(procs.length().to_double())
      res["format"] = Json::string("csv")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (跨应用联邦搜索协议 1.5 节)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => v.trim().to_owned()
        None => query.get("q").unwrap_or("").trim().to_owned()
      }
      let limit_raw = parse_non_neg_int(query.get("limit").unwrap_or("10"), 10)
      let limit = if limit_raw < 1 {
        1
      } else if limit_raw > 50 {
        50
      } else {
        limit_raw
      }
      let offset = parse_non_neg_int(query.get("cursor").unwrap_or("0"), 0)
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let all_entries : Array[Json] = []
      let tokens = split_search_tokens(raw_term)
      if !tokens.is_empty() {
        // 1. Visible onboarding/offboarding processes (strict visibility filtering)
        let all_procs = self.store.list_all_processes_raw()
        for pair in all_procs {
          let (proc, items) = pair
          let assignees = items.map(i => i.assignee_id)
          if !can_access_process(user, proc, assignees) {
            continue
          }
          let type_kw = if proc.process_type == "offboarding" {
            "offboarding 离职 交接 回收"
          } else {
            "onboarding 入职 新人 试用期 转正"
          }
          let status_kw = match proc.status {
            "probation_review" => "probation_review 待转正 转正评估 试用期"
            "completed" => "completed 已办结 已完成"
            "cancelled" => "cancelled 已取消"
            _ => "in_progress 进行中"
          }
          let base_hay = [
            proc.id,
            proc.employee_name,
            proc.job_title,
            proc.department_name,
            proc.template_name,
            proc.start_date,
            proc.probation_end_date,
            proc.manager_name,
            proc.mentor_name,
            proc.hr_name,
            proc.it_name,
            proc.leave_reason,
            proc.notes,
            type_kw,
            status_kw,
          ].join(" ")
          let mut matched = haystack_matches(base_hay, tokens)
          let mut matched_item_title = ""
          if !matched {
            for it in items {
              let item_hay = "\{base_hay} \{it.title} \{it.description} \{it.assignee_name} \{it.signoff_note}"
              if haystack_matches(item_hay, tokens) {
                matched = true
                matched_item_title = it.title
                break
              }
            }
          }
          if !matched {
            continue
          }

          let type_lbl = search_process_type_label(proc.process_type, is_en)
          let title = if proc.job_title != "" {
            if is_en {
              "\{proc.employee_name} · \{type_lbl} (\{proc.job_title})"
            } else {
              "\{proc.employee_name} · \{type_lbl}（\{proc.job_title}）"
            }
          } else {
            "\{proc.employee_name} · \{type_lbl}"
          }

          let desc_parts : Array[String] = []
          if proc.department_name != "" {
            desc_parts.push(proc.department_name)
          }
          if proc.template_name != "" {
            desc_parts.push(proc.template_name)
          }
          desc_parts.push(
            if is_en {
              "Progress \{proc.metrics.completed_items}/\{proc.metrics.total_items} (\{proc.metrics.progress_pct}%)"
            } else {
              "进度 \{proc.metrics.completed_items}/\{proc.metrics.total_items}（\{proc.metrics.progress_pct}%）"
            },
          )
          if proc.start_date != "" {
            let date_text = if proc.process_type == "offboarding" {
              if is_en {
                "Last day \{proc.start_date}"
              } else {
                "离职 \{proc.start_date}"
              }
            } else if is_en {
              "Start \{proc.start_date}"
            } else {
              "入职 \{proc.start_date}"
            }
            desc_parts.push(date_text)
          }
          if matched_item_title != "" {
            desc_parts.push(
              if is_en {
                "Checklist: \{matched_item_title}"
              } else {
                "清单项：\{matched_item_title}"
              },
            )
          }

          let (st_lbl, st_tone) = search_process_status_info(proc.status, is_en)
          let tags : Array[Json] = [
            make_search_tag(
              type_lbl,
              if proc.process_type == "offboarding" { "warning" } else { "info" },
            ),
            make_search_tag(st_lbl, st_tone),
          ]
          if proc.metrics.overdue_items > 0 {
            tags.push(
              make_search_tag(
                if is_en {
                  "\{proc.metrics.overdue_items} Overdue"
                } else {
                  "逾期 \{proc.metrics.overdue_items} 项"
                },
                "danger",
              ),
            )
          } else if proc.metrics.probation_due_soon {
            tags.push(
              make_search_tag(
                if is_en { "Probation Soon" } else { "即将转正" },
                "warning",
              ),
            )
          } else if proc.department_name != "" {
            tags.push(make_search_tag(proc.department_name, "muted"))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["processId"] = Json::string(proc.id)
          open_query["tab"] = Json::string(
            if proc.status == "probation_review" {
              "probation"
            } else {
              "overview"
            },
          )
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(proc.id)
          entry["title"] = Json::string(title)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(proc.updated_at)
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }

        // 2. Onboarding/offboarding templates (readable by all authenticated users)
        let templates = self.store.list_templates()
        for tpl in templates {
          let type_kw = if tpl.process_type == "offboarding" {
            "offboarding 离职 模板 template"
          } else {
            "onboarding 入职 模板 template"
          }
          let base_hay = [
            tpl.id,
            tpl.name,
            tpl.department_name,
            tpl.description,
            type_kw,
          ].join(" ")
          let mut matched = haystack_matches(base_hay, tokens)
          let mut matched_item_title = ""
          if !matched {
            for it in tpl.items {
              let item_hay = "\{base_hay} \{it.title} \{it.description}"
              if haystack_matches(item_hay, tokens) {
                matched = true
                matched_item_title = it.title
                break
              }
            }
          }
          if !matched {
            continue
          }

          let type_lbl = search_process_type_label(tpl.process_type, is_en)
          let desc_parts : Array[String] = []
          if tpl.department_name != "" {
            desc_parts.push(tpl.department_name)
          }
          desc_parts.push(
            if is_en {
              "\{tpl.items.length()} checklist items"
            } else {
              "共 \{tpl.items.length()} 项清单"
            },
          )
          if matched_item_title != "" {
            desc_parts.push(
              if is_en {
                "Item: \{matched_item_title}"
              } else {
                "包含清单：\{matched_item_title}"
              },
            )
          } else if tpl.description != "" {
            desc_parts.push(tpl.description)
          }

          let tags : Array[Json] = [
            make_search_tag(
              if is_en { "Template" } else { "流程模板" },
              "muted",
            ),
            make_search_tag(
              type_lbl,
              if tpl.process_type == "offboarding" { "warning" } else { "info" },
            ),
          ]
          if tpl.is_default {
            tags.push(
              make_search_tag(
                if is_en { "Default" } else { "默认模板" },
                "success",
              ),
            )
          } else if tpl.department_name != "" {
            tags.push(make_search_tag(tpl.department_name, "muted"))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("templates")
          open_query["templateId"] = Json::string(tpl.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(tpl.id)
          entry["title"] = Json::string(tpl.name)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(tpl.updated_at)
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }
      }

      let total = all_entries.length()
      let entries : Array[Json] = []
      let start_idx = if offset < total { offset } else { total }
      let end_idx = if start_idx + limit < total {
        start_idx + limit
      } else {
        total
      }
      for i = start_idx; i < end_idx; i = i + 1 {
        entries.push(all_entries[i])
      }
      let has_more = end_idx < total

      let res : Map[String, Json] = Map([])
      res["entries"] = Json::array(entries)
      res["isPaginated"] = Json::boolean(has_more)
      res["cursor"] = if has_more {
        Json::string(end_idx.to_string())
      } else {
        Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/alerts/scan (Admin manual trigger for probation & overdue scan)
    if segs.length() == 3 &&
      segs[1] == "alerts" &&
      segs[2] == "scan" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅管理员可手动触发提醒扫描")
      }
      let result = self.run_reminder_scan(operator_token=Some(user.token))
      @plugin_kit.send_json(conn, 200, result.to_json())
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found: \{api_path}")
  } catch {
    err => send_err(conn, @plugin_kit.to_api_fail(err))
  }
}

///|
/// Run the HTTP server forever on `srv`.
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
