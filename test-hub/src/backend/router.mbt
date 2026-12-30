///|
/// Shared application state and HTTP router for DooTask Test Hub MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut projects_hook : ((String) -> Array[DooTaskProjectLite])?
  mut tasks_hook : ((String, Int32?, Int32?) -> Array[DooTaskTaskLite])?
  mut groups_hook : ((String, String) -> Array[DooTaskDialogLite])?
  mut message_hook : ((String, Int32, String) -> (Bool, String))?
  mut badge_hook : ((Int32, Int32) -> Unit)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path, skip_seed=config.skip_seed)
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
    projects_hook: None,
    tasks_hook: None,
    groups_hook: None,
    message_hook: None,
    badge_hook: None,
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
pub fn AppState::set_projects_hook(
  self : AppState,
  hook : ((String) -> Array[DooTaskProjectLite])?,
) -> Unit {
  self.projects_hook = hook
}

///|
pub fn AppState::set_tasks_hook(
  self : AppState,
  hook : ((String, Int32?, Int32?) -> Array[DooTaskTaskLite])?,
) -> Unit {
  self.tasks_hook = hook
}

///|
pub fn AppState::set_groups_hook(
  self : AppState,
  hook : ((String, String) -> Array[DooTaskDialogLite])?,
) -> Unit {
  self.groups_hook = hook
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
          Some(u) => return u
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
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
  if pathname == "/apps/test-hub/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/test-hub/api/") {
    return pathname[14:].to_owned()
  }
  pathname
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
fn safe_version_slug(v : String) -> String {
  let buf = StringBuilder()
  for ch in v {
    let ok = (ch >= 'a' && ch <= 'z') ||
      (ch >= 'A' && ch <= 'Z') ||
      (ch >= '0' && ch <= '9') ||
      ch == '.' ||
      ch == '_' ||
      ch == '-'
    buf.write_char(if ok { ch } else { '_' })
  }
  let out = buf.to_string()
  if out == "" { "v1" } else { out }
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

  // Non-API routes -> static file server with SPA fallback and path traversal guard
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/test-hub",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/test-hub",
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

  // GET /api/public/reports/:token (sanitized public quality report, no auth required)
  if segs.length() == 4 &&
    segs[1] == "public" &&
    segs[2] == "reports" &&
    req.meth == @http.Get {
    drain_body(body_reader)
    try {
      let token = segs[3]
      match self.store.get_public_report_by_token(token) {
        Some(report) => {
          let headers : Map[@http.CaseInsensitiveString, String] = Map([])
          headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
          let res : Map[String, Json] = Map([])
          res["report"] = report.to_json()
          @plugin_kit.send_json(
            conn,
            200,
            Json::object(res),
            extra_headers=headers,
          )
        }
        None =>
          send_err_code(
            conn,
            404,
            "NOT_FOUND",
            "公开质检报告不存在或已关闭分享",
          )
      }
    } catch {
      err => send_err(conn, @plugin_kit.to_api_fail(err))
    }
    return
  }

  // ---- 2. Internal endpoints (Bearer Token REQUIRED; missing/invalid -> HTTP 401) ----
  try {
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      self.clear_menu_badge(user.userid)
      let total_cases = self.store.count_all_cases()
      let (active_plans, failed_or_blocked, blocked_release_plans) = self.store.get_global_overview_counts()
      let counts : Map[String, Json] = Map([])
      counts["totalCases"] = Json::number(total_cases.to_double())
      counts["activePlans"] = Json::number(active_plans.to_double())
      counts["failedOrBlockedCount"] = Json::number(
        failed_or_blocked.to_double(),
      )
      counts["blockedReleasePlans"] = Json::number(
        blocked_release_plans.to_double(),
      )
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["counts"] = Json::object(counts)
      res["demoProjectId"] = Json::number(DEMO_PROJECT_ID.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (跨应用联邦搜索协议)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let term_param = query.get("term").unwrap_or("").trim().to_owned()
      let raw_term = if term_param != "" {
        term_param
      } else {
        query.get("q").unwrap_or("").trim().to_owned()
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
      let res = self.unified_search(user, raw_term, limit, offset, is_en)
      @plugin_kit.send_json(conn, 200, res)
      return
    }

    // POST /api/exports (SheetJS frontend Base64 -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "test-hub-export.xlsx")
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
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              }
          }
      }
      let token = self.downloads.create_base64(filename, b64, mime~)
      let safe_name = @plugin_kit.sanitize_filename(filename)
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/test-hub/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ---- DooTask proxy endpoints ----

    // GET /api/dootask/projects
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "projects" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.list_dootask_projects(user.token)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/tasks
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "tasks" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let project_id = parse_query_int(query, "projectId")
      let task_id = parse_query_int(query, "taskId")
      if project_id is None && task_id is None {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请提供 projectId 或 taskId")
      }
      let items = self.fetch_dootask_tasks(user.token, project_id?, task_id?)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(t => t.to_json()))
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

    // ---- Modules ----

    // GET / POST /api/modules
    if segs.length() == 2 && segs[1] == "modules" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let project_id = parse_query_int(query, "projectId").unwrap_or(
            DEMO_PROJECT_ID,
          )
          let items = self.store.list_modules(project_id)
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(m => m.to_json()))
          res["projectId"] = Json::number(project_id.to_double())
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let project_id = json_int(body, "projectId", 0)
          if project_id <= 0 {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "projectId 必须为正整数")
          }
          let name = json_str(body, "name", "").trim().to_owned()
          if name == "" || name.length() > 80 {
            raise @plugin_kit.BadRequest(
              "VALIDATION_ERROR",
              "请输入 1-80 字符的模块名称",
            )
          }
          let parent_id = json_opt_str(body, "parentId")
          let created = self.store.create_module(project_id, parent_id~, name)
          let res : Map[String, Json] = Map([])
          res["module"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PATCH / DELETE /api/modules/:id
    if segs.length() == 3 && segs[1] == "modules" {
      let id = segs[2]
      match req.meth {
        @http.Patch => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let name = match json_opt_str(body, "name") {
            Some(n) => {
              let t = n.trim().to_owned()
              if t == "" || t.length() > 80 {
                raise @plugin_kit.BadRequest(
                  "VALIDATION_ERROR",
                  "模块名称必须为 1-80 字符",
                )
              }
              Some(t)
            }
            None => None
          }
          let parent_id_specified = body.contains("parentId")
          let parent_id = json_opt_str(body, "parentId")
          let sort_order = json_opt_int(body, "sortOrder")
          match
            self.store.update_module(
              id,
              name?,
              parent_id_specified~,
              parent_id~,
              sort_order?,
            ) {
            Some(mod) => {
              let res : Map[String, Json] = Map([])
              res["module"] = mod.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("模块不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !self.store.delete_module(id) {
            raise @plugin_kit.NotFound("模块不存在")
          }
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // ---- Test Cases ----

    // POST /api/cases/batch
    if segs.length() == 3 &&
      segs[1] == "cases" &&
      segs[2] == "batch" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 1024 * 1024)
      let ids = json_str_array(body, "ids")
      if ids.is_empty() {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请至少勾选一条用例")
      }
      let action = json_str(body, "action", "")
      let priority = json_opt_str(body, "priority")
      let module_id = json_opt_str(body, "moduleId")
      let project_id = json_opt_int(body, "projectId")
      let affected = self.store.batch_cases_action(
        ids,
        action,
        priority?,
        module_id~,
        project_id?,
      )
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["affected"] = Json::number(affected.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/cases/template (SheetJS base64 or server CSV template -> 60s short link)
    if segs.length() == 3 &&
      segs[1] == "cases" &&
      segs[2] == "template" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=15 * 1024 * 1024)
      if json_opt_str(body, "contentBase64") is Some(b64) && b64 != "" {
        let filename = json_str(
          body,
          "filename",
          "test-hub-cases-template.xlsx",
        )
        let token = self.downloads.create_base64(
          filename,
          b64,
          mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string("/apps/test-hub/api/downloads/\{token}")
        res["filename"] = Json::string(@plugin_kit.sanitize_filename(filename))
        res["format"] = Json::string("xlsx")
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      let csv = build_cases_template_csv()
      let filename = "test-hub-cases-template.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/test-hub/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["format"] = Json::string("csv")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/cases/import-preview (multipart security guard + CSV parser)
    if segs.length() == 3 &&
      segs[1] == "cases" &&
      segs[2] == "import-preview" &&
      req.meth == @http.Post {
      let ct = req.headers
        .get(@http.CaseInsensitiveString("Content-Type"))
        .unwrap_or("")
      let raw_body = @plugin_kit.read_body_bytes(
        body_reader,
        20 * 1024 * 1024,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw_body)
      let mut file_part : @plugin_kit.MultipartPart? = None
      for p in parts {
        if p.name == "file" || p.filename is Some(_) {
          file_part = Some(p)
          break
        }
      }
      let fp = match file_part {
        Some(p) => p
        None =>
          raise @plugin_kit.BadRequest(
            "INVALID_IMPORT_FILE",
            "未找到上传文件字段 file",
          )
      }
      let fname = fp.filename.unwrap_or("")
      let (ext, safe_name) = validate_spreadsheet_upload(
        fname,
        fp.content_type,
        fp.data,
      )
      if ext == "csv" {
        let preview = parse_csv_import_preview(fp.data, safe_name)
        let res : Map[String, Json] = Map([])
        res["preview"] = preview.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      // Valid .xlsx ZIP file verified on server; frontend parses .xlsx via SheetJS
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["filename"] = Json::string(safe_name)
      res["format"] = Json::string("xlsx")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/cases/import-commit (strict XSS/malformed validation + batch insert)
    if segs.length() == 3 &&
      segs[1] == "cases" &&
      segs[2] == "import-commit" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 5 * 1024 * 1024)
      let project_id = json_int(body, "projectId", 0)
      if project_id <= 0 {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "projectId 必须为正整数")
      }
      let default_module_id = json_opt_str(body, "defaultModuleId")
      let raw_rows = match body.get("rows") {
        Some(Array(arr)) => arr
        _ =>
          raise @plugin_kit.BadRequest(
            "VALIDATION_ERROR",
            "没有可导入的有效用例",
          )
      }
      if raw_rows.is_empty() {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "没有可导入的有效用例")
      }
      if raw_rows.length() > 500 {
        raise @plugin_kit.BadRequest(
          "VALIDATION_ERROR",
          "单次最多导入 500 条用例",
        )
      }
      let rows : Array[ImportCaseRow] = []
      for item in raw_rows {
        let m = match item {
          Object(obj) => obj
          _ =>
            raise @plugin_kit.BadRequest(
              "VALIDATION_ERROR",
              "导入行格式无效，必须为对象",
            )
        }
        let title = json_str(m, "title", "").trim().to_owned()
        if title == "" || title.length() > 200 {
          raise @plugin_kit.BadRequest(
            "VALIDATION_ERROR",
            "用例标题不能为空且不超过 200 字符",
          )
        }
        let module_path = json_str(m, "modulePath", "").trim().to_owned()
        if module_path.length() > 200 {
          raise @plugin_kit.BadRequest(
            "VALIDATION_ERROR",
            "模块路径不能超过 200 字符",
          )
        }
        let preconditions = json_str(m, "preconditions", "")
        if preconditions.length() > 2000 {
          raise @plugin_kit.BadRequest(
            "VALIDATION_ERROR",
            "前置条件不能超过 2000 字符",
          )
        }
        if contains_dangerous_markup(title) ||
          contains_dangerous_markup(module_path) ||
          contains_dangerous_markup(preconditions) {
          raise @plugin_kit.BadRequest(
            "XSS_REJECTED",
            "导入数据包含非法脚本/HTML 标记，已安全拦截",
          )
        }
        let steps = match m.get("steps") {
          Some(sjson) => parse_steps_from_json(sjson)
          None => []
        }
        for st in steps {
          if contains_dangerous_markup(st.action) ||
            contains_dangerous_markup(st.expected) {
            raise @plugin_kit.BadRequest(
              "XSS_REJECTED",
              "导入步骤包含非法脚本/HTML 标记，已安全拦截",
            )
          }
        }
        let tags = normalize_tags(json_str_array(m, "tags"))
        for tg in tags {
          if contains_dangerous_markup(tg) {
            raise @plugin_kit.BadRequest(
              "XSS_REJECTED",
              "导入标签包含非法脚本/HTML 标记，已安全拦截",
            )
          }
        }
        let priority = normalize_priority(json_str(m, "priority", "P1"))
        let case_type = normalize_case_type(
          json_str(m, "caseType", "functional"),
        )
        rows.push({
          module_path,
          title,
          priority,
          case_type,
          preconditions,
          steps,
          tags,
        })
      }

      let created = self.store.bulk_import_cases(
        project_id,
        default_module_id,
        rows,
        user,
      )
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["createdCount"] = Json::number(created.length().to_double())
      res["cases"] = Json::array(created.map(c => c.to_json()))
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/cases/export (pre-rendered SheetJS base64 or server CSV)
    if segs.length() == 3 &&
      segs[1] == "cases" &&
      segs[2] == "export" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=20 * 1024 * 1024)
      let project_id = json_opt_int(body, "projectId").unwrap_or(DEMO_PROJECT_ID)
      let date_str = today_iso_date()

      if json_opt_str(body, "contentBase64") is Some(b64) && b64 != "" {
        let filename = json_str(
          body,
          "filename",
          "test-cases-\{project_id}-\{date_str}.xlsx",
        )
        let token = self.downloads.create_base64(
          filename,
          b64,
          mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string("/apps/test-hub/api/downloads/\{token}")
        res["filename"] = Json::string(@plugin_kit.sanitize_filename(filename))
        res["count"] = Json::number(json_int(body, "count", 0).to_double())
        res["format"] = Json::string("xlsx")
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      let items = self.store.list_cases(
        project_id,
        module_id=json_str(body, "moduleId", "all"),
        priority=json_str(body, "priority", "all"),
        case_type=json_str(body, "caseType", "all"),
        keyword=json_str(body, "keyword", ""),
      )
      let csv = build_cases_export_csv(items)
      let filename = "test-cases-\{project_id}-\{date_str}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/test-hub/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["count"] = Json::number(items.length().to_double())
      res["format"] = Json::string("csv")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/cases
    if segs.length() == 2 && segs[1] == "cases" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let project_id = parse_query_int(query, "projectId").unwrap_or(
            DEMO_PROJECT_ID,
          )
          let module_id = query.get("moduleId").unwrap_or("all")
          let priority = query.get("priority").unwrap_or("all")
          let case_type = query.get("caseType").unwrap_or("all")
          let keyword = query.get("keyword").unwrap_or("")
          let items = self.store.list_cases(
            project_id,
            module_id~,
            priority~,
            case_type~,
            keyword~,
          )
          let modules = self.store.list_modules(project_id)
          let all_project_cases = self.store.list_cases(project_id)
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(c => c.to_json()))
          res["total"] = Json::number(items.length().to_double())
          res["allProjectCasesCount"] = Json::number(
            all_project_cases.length().to_double(),
          )
          res["modules"] = Json::array(modules.map(m => m.to_json()))
          res["projectId"] = Json::number(project_id.to_double())
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 1024 * 1024)
          let project_id = json_int(body, "projectId", 0)
          if project_id <= 0 {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "projectId 必须为正整数")
          }
          let title = json_str(body, "title", "").trim().to_owned()
          if title == "" || title.length() > 200 {
            raise @plugin_kit.BadRequest(
              "VALIDATION_ERROR",
              "请填写 1-200 字符的用例标题",
            )
          }
          let priority = json_str(body, "priority", "P1")
          if !is_valid_priority(priority) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的优先级")
          }
          let case_type = json_str(body, "caseType", "functional")
          if !is_valid_case_type(case_type) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的用例类型")
          }
          let module_id = json_opt_str(body, "moduleId")
          let preconditions = json_str(body, "preconditions", "")
          let steps = match body.get("steps") {
            Some(sjson) => parse_steps_from_json(sjson)
            None => []
          }
          let tags = json_str_array(body, "tags")
          let owner_id = json_opt_int(body, "ownerId").unwrap_or(user.userid)
          let mut owner_name = json_str(body, "ownerName", "").trim().to_owned()
          let mut owner_avatar = json_str(body, "ownerAvatar", "")
          if owner_name == "" && owner_id != user.userid {
            let resolved = self.resolve_user_basic(owner_id, user.token)
            owner_name = resolved.nickname
            if owner_avatar == "" {
              owner_avatar = resolved.avatar
            }
          }
          if owner_name == "" {
            owner_name = user.nickname
            if owner_avatar == "" {
              owner_avatar = user.avatar
            }
          }
          let created = self.store.create_case(
            project_id,
            title,
            user,
            module_id~,
            priority~,
            case_type~,
            preconditions~,
            steps~,
            owner_id~,
            owner_name~,
            owner_avatar~,
            tags~,
          )
          let res : Map[String, Json] = Map([])
          res["testCase"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/cases/:id/duplicate
    if segs.length() == 4 &&
      segs[1] == "cases" &&
      segs[3] == "duplicate" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let id = segs[2]
      match self.store.duplicate_case(id, user) {
        Some(dup) => {
          let res : Map[String, Json] = Map([])
          res["testCase"] = dup.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
        }
        None => raise @plugin_kit.NotFound("测试用例不存在")
      }
      return
    }

    // GET / PATCH / DELETE /api/cases/:id
    if segs.length() == 3 && segs[1] == "cases" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          match self.store.get_case_by_id(id) {
            Some(tc) => {
              let res : Map[String, Json] = Map([])
              res["testCase"] = tc.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("测试用例不存在")
          }
          return
        }
        @http.Patch => {
          let body = @plugin_kit.read_body_json_object(body_reader, 1024 * 1024)
          let title = match json_opt_str(body, "title") {
            Some(t) => {
              let clean = t.trim().to_owned()
              if clean == "" || clean.length() > 200 {
                raise @plugin_kit.BadRequest(
                  "VALIDATION_ERROR",
                  "用例标题必须为 1-200 字符",
                )
              }
              Some(clean)
            }
            None => None
          }
          let priority = match json_opt_str(body, "priority") {
            Some(p) => {
              if !is_valid_priority(p) {
                raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的优先级")
              }
              Some(p)
            }
            None => None
          }
          let case_type = match json_opt_str(body, "caseType") {
            Some(ct) => {
              if !is_valid_case_type(ct) {
                raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的用例类型")
              }
              Some(ct)
            }
            None => None
          }
          let module_id_specified = body.contains("moduleId")
          let module_id = json_opt_str(body, "moduleId")
          let preconditions = json_opt_str(body, "preconditions")
          let steps = match body.get("steps") {
            Some(sjson) => Some(parse_steps_from_json(sjson))
            None => None
          }
          let tags = if body.contains("tags") {
            Some(json_str_array(body, "tags"))
          } else {
            None
          }
          let owner_id = json_opt_int(body, "ownerId")
          let owner_name = json_opt_str(body, "ownerName")
          let owner_avatar = json_opt_str(body, "ownerAvatar")
          match
            self.store.update_case(
              id,
              title?,
              module_id_specified~,
              module_id~,
              priority?,
              case_type?,
              preconditions?,
              steps?,
              owner_id?,
              owner_name?,
              owner_avatar?,
              tags?,
            ) {
            Some(updated) => {
              let res : Map[String, Json] = Map([])
              res["testCase"] = updated.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("测试用例不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !self.store.delete_case(id) {
            raise @plugin_kit.NotFound("测试用例不存在")
          }
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // ---- Test Plans & Execution ----

    // GET / POST /api/plans
    if segs.length() == 2 && segs[1] == "plans" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let project_id = parse_query_int(query, "projectId")
          let status = query.get("status").unwrap_or("all")
          let keyword = query.get("keyword").unwrap_or("")
          let items = self.store.list_plans(project_id?, status~, keyword~)
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(p => p.to_json()))
          res["total"] = Json::number(items.length().to_double())
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 1024 * 1024)
          let project_id = json_int(body, "projectId", 0)
          if project_id <= 0 {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "projectId 必须为正整数")
          }
          let title = json_str(body, "title", "").trim().to_owned()
          if title == "" || title.length() > 200 {
            raise @plugin_kit.BadRequest(
              "VALIDATION_ERROR",
              "请填写测试计划名称",
            )
          }
          let version = json_str(body, "version", "").trim().to_owned()
          if version == "" || version.length() > 60 {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写版本号")
          }
          let project_name = json_str(body, "projectName", "")
          let description = json_str(body, "description", "")
          let due_date = json_opt_str(body, "dueDate")
          let selection_mode = json_str(body, "selectionMode", "all")
          let module_ids = json_str_array(body, "moduleIds")
          let priorities = json_str_array(body, "priorities")
          let case_ids = json_str_array(body, "caseIds")

          let owner_id = json_opt_int(body, "ownerId").unwrap_or(user.userid)
          let mut owner_name = json_str(body, "ownerName", "").trim().to_owned()
          let mut owner_avatar = json_str(body, "ownerAvatar", "")
          if owner_name == "" && owner_id != user.userid {
            let resolved = self.resolve_user_basic(owner_id, user.token)
            owner_name = resolved.nickname
            if owner_avatar == "" {
              owner_avatar = resolved.avatar
            }
          }
          if owner_name == "" {
            owner_name = user.nickname
            if owner_avatar == "" {
              owner_avatar = user.avatar
            }
          }

          let plan = self.store.create_plan(
            project_id,
            title,
            version,
            user,
            project_name~,
            description~,
            owner_id~,
            owner_name~,
            owner_avatar~,
            due_date~,
            selection_mode~,
            module_ids~,
            priorities~,
            case_ids~,
          )
          let _ = self.sync_menu_badge(user.userid)
          let res : Map[String, Json] = Map([])
          res["plan"] = plan.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PATCH /api/plans/:id/items/:itemId
    if segs.length() == 5 &&
      segs[1] == "plans" &&
      segs[3] == "items" &&
      req.meth == @http.Patch {
      let plan_id = segs[2]
      let item_id = segs[4]
      let body = @plugin_kit.read_body_json_object(body_reader, 1024 * 1024)
      let status = match json_opt_str(body, "status") {
        Some(s) => {
          if !is_valid_exec_status_input(s) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的执行状态")
          }
          Some(normalize_exec_status(s))
        }
        None => None
      }
      let actual_result = match json_opt_str(body, "actualResult") {
        Some(ar) => Some(ar)
        None => json_opt_str(body, "notes")
      }
      let step_results = match body.get("stepResults") {
        Some(sr_json) => Some(parse_step_results_from_json(sr_json))
        None => None
      }
      let now_iso = @plugin_kit.now_iso()
      let linked_bugs : Array[LinkedBug]? = match body.get("linkedBugs") {
        Some(lb_json) => Some(parse_linked_bugs_from_json(lb_json, now_iso~))
        None =>
          match json_opt_int(body, "linkedTaskId") {
            Some(tid) if tid > 0 =>
              Some([
                {
                  task_id: tid,
                  title: json_str(body, "linkedTaskTitle", "任务 #\{tid}"),
                  completed: false,
                  project_id: json_opt_int(body, "projectId"),
                  linked_at: now_iso,
                  synced_at: None,
                },
              ])
            _ => None
          }
      }
      match
        self.store.update_plan_item(
          plan_id,
          item_id,
          user,
          status?,
          actual_result?,
          step_results?,
          linked_bugs?,
        ) {
        Some((item, plan)) => {
          let _ = self.sync_menu_badge(user.userid)
          let res : Map[String, Json] = Map([])
          res["item"] = item.to_json()
          res["plan"] = plan.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
        }
        None => raise @plugin_kit.NotFound("测试计划或用例执行项不存在")
      }
      return
    }

    // POST /api/plans/:id/sync-bugs
    if segs.length() == 4 &&
      segs[1] == "plans" &&
      segs[3] == "sync-bugs" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let plan_id = segs[2]
      let plan = match self.store.get_plan_by_id(plan_id, include_items=true) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("测试计划不存在")
      }
      let task_ids : Map[Int32, Bool] = Map([])
      for item in plan.items.unwrap_or([]) {
        for b in item.linked_bugs {
          if b.task_id > 0 {
            task_ids[b.task_id] = true
          }
        }
      }
      let synced_map : Map[Int32, (String, Bool)] = Map([])
      if !task_ids.is_empty() {
        let project_tasks = self.fetch_dootask_tasks(
          user.token,
          project_id=plan.project_id,
        )
        for t in project_tasks {
          if task_ids.contains(t.id) {
            synced_map[t.id] = (t.name, t.completed)
          }
        }
        for tid, _ in task_ids {
          if !synced_map.contains(tid) {
            let found = self.fetch_dootask_tasks(user.token, task_id=tid)
            if !found.is_empty() {
              synced_map[tid] = (found[0].name, found[0].completed)
            }
          }
        }
      }
      let refreshed = self.store
        .update_plan_item_bugs_synced(plan_id, synced_map)
        .unwrap_or(plan)
      let res : Map[String, Json] = Map([])
      res["plan"] = refreshed.to_json()
      res["syncedCount"] = Json::number(synced_map.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/plans/:id/export
    if segs.length() == 4 &&
      segs[1] == "plans" &&
      segs[3] == "export" &&
      req.meth == @http.Post {
      let plan_id = segs[2]
      let plan = match self.store.get_plan_by_id(plan_id, include_items=true) {
        Some(p) => p
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("测试计划不存在")
        }
      }
      let body = read_optional_json_object(body_reader, max_bytes=20 * 1024 * 1024)
      let safe_ver = safe_version_slug(plan.version)
      let date_str = today_iso_date()
      let items = plan.items.unwrap_or([])

      if json_opt_str(body, "contentBase64") is Some(b64) && b64 != "" {
        let filename = json_str(
          body,
          "filename",
          "qa-report-\{safe_ver}-\{date_str}.xlsx",
        )
        let token = self.downloads.create_base64(
          filename,
          b64,
          mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string("/apps/test-hub/api/downloads/\{token}")
        res["filename"] = Json::string(@plugin_kit.sanitize_filename(filename))
        res["count"] = Json::number(items.length().to_double())
        res["format"] = Json::string("xlsx")
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      let csv = build_quality_report_csv(plan, items)
      let filename = "qa-report-\{safe_ver}-\{date_str}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/test-hub/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["count"] = Json::number(items.length().to_double())
      res["format"] = Json::string("csv")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/plans/:id/notify
    if segs.length() == 4 &&
      segs[1] == "plans" &&
      segs[3] == "notify" &&
      req.meth == @http.Post {
      let plan_id = segs[2]
      let plan = match self.store.get_plan_by_id(plan_id, include_items=true) {
        Some(p) => p
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("测试计划不存在")
        }
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let dialog_ids = json_int_array(body, "dialogIds")
      let user_ids = json_int_array(body, "userIds")
      let note = json_str(body, "note", "")
      if dialog_ids.is_empty() && user_ids.is_empty() {
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "请至少选择一个目标群组或接收成员",
        )
      }
      let markdown = build_quality_report_markdown(
        plan,
        extra_note=note,
        app_id=self.config.app_id,
      )
      let mut sent_groups : Int32 = 0
      let mut sent_users : Int32 = 0
      let errors : Array[String] = []
      let seen_g : Map[Int32, Bool] = Map([])
      for gid in dialog_ids {
        if gid <= 0 || seen_g.contains(gid) {
          continue
        }
        seen_g[gid] = true
        let (ok, err_msg) = self.send_bot_card_to_group(
          gid,
          markdown,
          user.token,
        )
        if ok {
          sent_groups += 1
        } else if err_msg != "" {
          errors.push("群#\{gid}: \{err_msg}")
        }
      }
      let seen_u : Map[Int32, Bool] = Map([])
      for uid in user_ids {
        if uid <= 0 || seen_u.contains(uid) {
          continue
        }
        seen_u[uid] = true
        let (ok, err_msg) = self.send_bot_card_to_user(
          uid,
          markdown,
          user.token,
        )
        if ok {
          sent_users += 1
        } else if err_msg != "" {
          errors.push("成员#\{uid}: \{err_msg}")
        }
      }
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(sent_groups + sent_users > 0)
      res["sentGroups"] = Json::number(sent_groups.to_double())
      res["sentUsers"] = Json::number(sent_users.to_double())
      res["errors"] = Json::array(errors.map(Json::string))
      res["markdown"] = Json::string(markdown)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/plans/:id/share
    if segs.length() == 4 &&
      segs[1] == "plans" &&
      segs[3] == "share" &&
      req.meth == @http.Post {
      let plan_id = segs[2]
      let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
      let enabled = json_bool(body, "enabled", true)
      match self.store.toggle_plan_public_share(plan_id, enabled) {
        Some(plan) => {
          let res : Map[String, Json] = Map([])
          res["plan"] = plan.to_json()
          res["publicUrl"] = match plan.public_token {
            Some(tok) if tok != "" =>
              Json::string("/apps/test-hub/api/public/reports/\{tok}")
            _ => Json::null()
          }
          @plugin_kit.send_json(conn, 200, Json::object(res))
        }
        None => raise @plugin_kit.NotFound("测试计划不存在")
      }
      return
    }

    // GET / PATCH / DELETE /api/plans/:id
    if segs.length() == 3 && segs[1] == "plans" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          match self.store.get_plan_by_id(id, include_items=true) {
            Some(plan) => {
              let res : Map[String, Json] = Map([])
              res["plan"] = plan.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("测试计划不存在")
          }
          return
        }
        @http.Patch => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let title = json_opt_str(body, "title")
          let version = json_opt_str(body, "version")
          let description = json_opt_str(body, "description")
          let status = match json_opt_str(body, "status") {
            Some(s) => {
              if !is_valid_plan_status(s) {
                raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的计划状态")
              }
              Some(s)
            }
            None => None
          }
          let owner_id = json_opt_int(body, "ownerId")
          let owner_name = json_opt_str(body, "ownerName")
          let owner_avatar = json_opt_str(body, "ownerAvatar")
          let due_date_specified = body.contains("dueDate")
          let due_date = json_opt_str(body, "dueDate")
          match
            self.store.update_plan(
              id,
              title?,
              version?,
              description?,
              status?,
              owner_id?,
              owner_name?,
              owner_avatar?,
              due_date_specified~,
              due_date~,
            ) {
            Some(plan) => {
              let _ = self.sync_menu_badge(user.userid)
              let res : Map[String, Json] = Map([])
              res["plan"] = plan.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("测试计划不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !self.store.delete_plan(id) {
            raise @plugin_kit.NotFound("测试计划不存在")
          }
          let _ = self.sync_menu_badge(user.userid)
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // ---- Quality Reports Summary ----

    // GET /api/reports/summary
    if segs.length() == 3 &&
      segs[1] == "reports" &&
      segs[2] == "summary" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let project_id = parse_query_int(query, "projectId")
      let plan_id = match query.get("planId") {
        Some(p) if p.trim().to_owned() != "" => Some(p.trim().to_owned())
        _ => None
      }
      let summary = self.store.get_quality_report_summary_json(
        project_id?,
        plan_id?,
      )
      @plugin_kit.send_json(conn, 200, summary)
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
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
