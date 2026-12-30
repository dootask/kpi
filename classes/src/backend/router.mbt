///|
/// HTTP router, authentication, RBAC, federated search (§1.5), AI guardrails,
/// private file upload/download, and pre-compressed static SPA serving for Class Scheduling (`classes`).
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  mut auth_hook : ((String) -> AuthUser?)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path, skip_seed=config.skip_seed)
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.admin_user_ids,
    dev_bypass_auth=config.dev_bypass_auth,
  )
  { config, store, auth, auth_hook: None }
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
async fn drain_body(body_reader : &@io.Reader) -> Unit {
  let _ = body_reader.read_all() catch { _ => return }
}

///|
async fn send_err(
  conn : @http.ServerConnection,
  err : @plugin_kit.ApiFail,
  request_id~ : String = "",
) -> Unit {
  let code = @plugin_kit.api_fail_code(err)
  let msg = @plugin_kit.api_fail_message(err)
  let status = @plugin_kit.api_fail_status(err)
  let obj : Map[String, Json] = Map([])
  obj["request_id"] = Json::string(
    if request_id == "" { next_id("req") } else { request_id },
  )
  obj["code"] = Json::string(code)
  obj["error"] = Json::string(msg)
  obj["message"] = Json::string(msg)
  obj["field_errors"] = Json::array([])
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 10 * 1024 * 1024,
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
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  name : String,
) -> String {
  headers.get(@http.CaseInsensitiveString(name)).unwrap_or("")
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/classes/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/classes/api/") {
    return pathname[13:].to_owned()
  }
  pathname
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
  let nick = u.nickname.trim().to_owned()
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  let is_admin = u.is_admin || self.config.admin_user_ids.contains(u.userid)
  let is_academic = is_admin ||
    self.config.admin_user_ids.is_empty()
  let is_teacher = is_admin ||
    self.config.teacher_user_ids.contains(u.userid) ||
    self.store.teacher_id_for_user(u.userid) is Some(_) ||
    self.config.teacher_user_ids.is_empty()
  let is_reviewer = is_admin ||
    self.config.reviewer_user_ids.contains(u.userid) ||
    self.config.reviewer_user_ids.is_empty()
  // C2/C7 strict least-privilege: system admins do NOT automatically inherit guardian contact read access!
  let can_view_guardian_contact = self.config.guardian_viewer_ids.contains(
    u.userid,
  )
  let is_guardian = !self.store.guardian_student_ids(u.userid).is_empty()
  let is_ai = header_val(headers, "x-ai-caller").to_lower() == "true" ||
    header_val(headers, "x-agent-caller").to_lower() == "true"
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin,
    is_academic,
    is_teacher,
    is_reviewer,
    can_view_guardian_contact,
    is_guardian,
    is_ai,
    token: u.token,
  }
}

///|
pub async fn AppState::serve(self : AppState, server : @http.Server) -> Unit {
  server.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  ) catch {
    e => println("HTTP server stopped: \{e}")
  }
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_path)

  if api_path.has_prefix("/api/") || api_path == "/api" {
    let req_id = header_val(req.headers, "x-request-id")
    self.handle_api(req.meth, api_path, query, req.headers, body_reader, conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e), request_id=req_id)
    }
    return
  }

  drain_body(body_reader)
  let is_head = req.meth is @http.Head
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/classes",
    raw_path,
    is_head,
    req.headers,
    conn,
  )
}

///|
fn query_int(
  query : Map[String, String],
  key : String,
  default_val~ : Int32 = 0,
) -> Int32 {
  match query.get(key) {
    Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    None => default_val
  }
}

///|
fn query_str(query : Map[String, String], key : String) -> String {
  match query.get(key) {
    Some(s) => s.trim().to_owned()
    None => ""
  }
}

///|
async fn AppState::handle_api(
  self : AppState,
  meth : @http.RequestMethod,
  api_path : String,
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(api_path)

  // Public health probe
  if segs.length() == 2 && segs[1] == "health" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      json_obj_of([
        ("status", Json::string("ok")),
        ("service", Json::string("classes")),
        ("version", Json::string(self.config.version)),
      ]),
    )
    return
  }

  let user = self.authenticate_request(headers)
  let idem_key = header_val(headers, "idempotency-key").trim().to_owned()
  let request_id = header_val(headers, "x-request-id").trim().to_owned()

  // GET /api/me
  if segs.length() == 2 && segs[1] == "me" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, user.to_json())
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if segs.length() == 2 && segs[1] == "unified-search" && meth is @http.Get {
    drain_body(body_reader)
    let term_val = query.get("term").unwrap_or("").trim().to_owned()
    let raw_term = if term_val != "" {
      term_val
    } else {
      query.get("q").unwrap_or("").trim().to_owned()
    }
    let limit = parse_non_neg_int(query.get("limit").unwrap_or("10"), 10)
    let offset = parse_non_neg_int(query.get("cursor").unwrap_or("0"), 0)
    let lang = header_val(headers, "accept-language")
      .trim()
      .to_owned()
      .to_lower()
    let is_en = lang.has_prefix("en")
    let res = self.store.unified_search(
      user,
      raw_term,
      limit~,
      cursor=offset,
      is_en~,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/dashboard & GET /api/classes-metrics
  if segs.length() == 2 &&
    (segs[1] == "dashboard" || segs[1] == "classes-metrics") &&
    meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_teaching_metrics(
      user,
      campus_id=query_str(query, "campus_id"),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/resources
  if segs.length() == 2 && segs[1] == "resources" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.list_resources(user))
    return
  }

  // /api/classes
  if segs.length() == 2 && segs[1] == "classes" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_classes(
        user,
        campus_id=query_str(query, "campus_id"),
        course_id=query_str(query, "course_id"),
        status=query_str(query, "status"),
        q=query_str(query, "q"),
        limit=query_int(query, "limit", default_val=100),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_class(body, user, idem_key~, request_id~)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // POST /api/classes/{id}/enrollments
  if segs.length() == 4 && segs[1] == "classes" && segs[3] == "enrollments" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.enroll_student(
      segs[2],
      body,
      user,
      idem_key~,
      request_id~,
    )
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // POST /api/enrollments/{id}/transfer
  if segs.length() == 4 && segs[1] == "enrollments" && segs[3] == "transfer" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.transfer_enrollment(
      segs[2],
      body,
      user,
      idem_key~,
      request_id~,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/students
  if segs.length() == 2 && segs[1] == "students" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_students(
        user,
        q=query_str(query, "q"),
        status=query_str(query, "status"),
        limit=query_int(query, "limit", default_val=100),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_student(body, user, idem_key~, request_id~)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // GET /api/students/{id}/hour-ledger
  if segs.length() == 4 && segs[1] == "students" && segs[3] == "hour-ledger" &&
    meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_student_hour_ledger(segs[2], user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/resource-blocks
  if segs.length() == 2 && segs[1] == "resource-blocks" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_resource_blocks())
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_resource_block(
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // POST /api/schedules/preview & POST /api/schedules
  if segs.length() == 3 && segs[1] == "schedules" && segs[2] == "preview" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.preview_schedule(body, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 2 && segs[1] == "schedules" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.commit_schedule(body, user, idem_key~, request_id~)
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // GET /api/sessions
  if segs.length() == 2 && segs[1] == "sessions" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_sessions(
      user,
      campus_id=query_str(query, "campus_id"),
      class_id=query_str(query, "class_id"),
      teacher_id=query_str(query, "teacher_id"),
      status=query_str(query, "status"),
      from=query_str(query, "from"),
      to=query_str(query, "to"),
      limit=query_int(query, "limit", default_val=100),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/sessions/{id}
  if segs.length() == 3 && segs[1] == "sessions" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_session(segs[2], user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/sessions/{id}/{action}
  if segs.length() == 4 && segs[1] == "sessions" {
    let sid = segs[2]
    let act = segs[3]
    if act == "publish" && meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.publish_session(sid, body, user, idem_key~, request_id~),
      )
      return
    }
    if act == "start" && meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.start_session(sid, body, user, idem_key~, request_id~),
      )
      return
    }
    if act == "reschedule" && meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.reschedule_session(sid, body, user, idem_key~, request_id~),
      )
      return
    }
    if act == "substitute" && meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.substitute_teacher(sid, body, user, idem_key~, request_id~),
      )
      return
    }
    if act == "cancel" && meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.cancel_session(sid, body, user, idem_key~, request_id~),
      )
      return
    }
    if act == "attendance-preview" && meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.preview_consumption(sid, body, user),
      )
      return
    }
    if act == "attendance" && meth is @http.Put {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.save_attendance(sid, body, user, idem_key~, request_id~),
      )
      return
    }
  }

  // POST /api/sessions/{id}/attendance/confirm
  if segs.length() == 5 && segs[1] == "sessions" && segs[3] == "attendance" &&
    segs[4] == "confirm" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.confirm_attendance(
        segs[2],
        body,
        user,
        idem_key~,
        request_id~,
      ),
    )
    return
  }

  // /api/attendance/{id}/{acknowledge|correct|settle}
  if segs.length() == 4 && segs[1] == "attendance" && meth is @http.Post {
    let aid = segs[2]
    let act = segs[3]
    if act == "acknowledge" {
      drain_body(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.acknowledge_attendance(aid, user, request_id~),
      )
      return
    }
    if act == "correct" {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.correct_attendance(aid, body, user, idem_key~, request_id~),
      )
      return
    }
    if act == "settle" {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.retry_settlement(aid, body, user, idem_key~, request_id~),
      )
      return
    }
  }

  // /api/leave-requests & review
  if segs.length() == 2 && segs[1] == "leave-requests" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_leave_requests(user))
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        201,
        self.store.request_leave(body, user, idem_key~, request_id~),
      )
      return
    }
  }
  if segs.length() == 4 && segs[1] == "leave-requests" && segs[3] == "review" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.review_leave(segs[2], body, user, idem_key~, request_id~),
    )
    return
  }

  // /api/makeup-sessions
  if segs.length() == 2 && segs[1] == "makeup-sessions" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_makeup_links(user))
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        201,
        self.store.arrange_makeup(body, user, idem_key~, request_id~),
      )
      return
    }
  }

  // /api/hour-packages
  if segs.length() == 2 && segs[1] == "hour-packages" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.list_hour_packages(
          user,
          student_id=query_str(query, "student_id"),
        ),
      )
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        201,
        self.store.create_hour_package(body, user, idem_key~, request_id~),
      )
      return
    }
  }

  // /api/hour-adjustments & review
  if segs.length() == 2 && segs[1] == "hour-adjustments" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_hour_adjustments(user))
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        201,
        self.store.request_hour_adjustment(body, user, idem_key~, request_id~),
      )
      return
    }
  }
  if segs.length() == 4 && segs[1] == "hour-adjustments" && segs[3] == "review" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.review_hour_adjustment(
        segs[2],
        body,
        user,
        idem_key~,
        request_id~,
      ),
    )
    return
  }

  // Common C5 endpoints: settings, templates, imports, exports, jobs, files, audit-events, drafts
  if segs.length() == 2 && segs[1] == "settings" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.get_settings(user))
      return
    }
    if meth is @http.Put {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.update_settings(body, user, request_id~),
      )
      return
    }
  }
  if segs.length() == 2 && segs[1] == "templates" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_templates(user))
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(conn, 201, self.store.create_template(body, user))
      return
    }
  }
  if segs.length() == 4 && segs[1] == "templates" && segs[3] == "versions" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(
      conn,
      201,
      self.store.create_template_version(segs[2], body, user),
    )
    return
  }
  if segs.length() == 3 && segs[1] == "imports" && segs[2] == "preview" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.preview_import(body, user))
    return
  }
  if segs.length() == 4 && segs[1] == "imports" && segs[3] == "commit" &&
    meth is @http.Post {
    drain_body(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.commit_import(segs[2], user, request_id~),
    )
    return
  }
  if segs.length() == 3 && segs[1] == "imports" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_import(segs[2], user))
    return
  }
  if segs.length() == 2 && segs[1] == "exports" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.create_export(body, user, request_id~),
    )
    return
  }
  if segs.length() == 3 && segs[1] == "jobs" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_job(segs[2], user))
    return
  }
  if segs.length() == 2 && segs[1] == "files" && meth is @http.Post {
    require_human(user)
    let ct = header_val(headers, "content-type")
    let raw_bytes = @plugin_kit.read_body_bytes(
      body_reader,
      @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
    )
    let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
    let mut target : @plugin_kit.MultipartPart? = None
    for p in parts {
      if p.filename is Some(_) {
        target = Some(p)
        break
      }
    }
    let part = match target {
      Some(p) => p
      None => raise @plugin_kit.BadRequest("MISSING_FILE", "请上传文件字段")
    }
    let orig_name = part.filename.unwrap_or("upload.bin")
    let validated = match
      @plugin_kit.validate_upload(
        orig_name,
        part.content_type,
        part.data,
        allowed_exts=["pdf", "png", "jpg", "jpeg", "webp", "csv", "txt"],
      ) {
      Ok(v) => v
      Err(e) => raise e
    }
    let rand_key = @plugin_kit.random_hex(16) + "." + validated.ext
    let dest = self.config.uploads_dir + "/" + rand_key
    @fs.write_file(dest, part.data) catch {
      e => raise @plugin_kit.Internal("保存附件失败: \{e}")
    }
    let sha = @plugin_kit.sha256_hex(part.data)
    let meta = self.store.record_file_meta(
      rand_key,
      validated.filename,
      validated.content_type,
      validated.size,
      sha,
      user,
    )
    @plugin_kit.send_json(conn, 201, meta)
    return
  }
  if segs.length() == 4 && segs[1] == "files" && segs[3] == "download" &&
    meth is @http.Get {
    require_human(user)
    drain_body(body_reader)
    match self.store.get_file_meta(segs[2]) {
      None => raise @plugin_kit.NotFound("附件不存在")
      Some((storage_key, orig_name, mime)) => {
        let full = self.config.uploads_dir + "/" + storage_key
        let data = @fs.read_file(full).binary() catch {
          _ => raise @plugin_kit.NotFound("附件文件丢失")
        }
        let disp = @plugin_kit.content_disposition_header(
          if @plugin_kit.is_safe_inline_mime(mime) { "inline" } else { "attachment" },
          orig_name,
        )
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra[@http.CaseInsensitiveString("Content-Disposition")] = disp
        @plugin_kit.send_bytes(
          conn,
          200,
          data,
          content_type=mime,
          extra_headers=extra,
        )
        return
      }
    }
  }
  if segs.length() == 2 && segs[1] == "audit-events" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.list_audit_events(
        user,
        limit=query_int(query, "limit", default_val=50),
      ),
    )
    return
  }
  if segs.length() == 4 && segs[1] == "drafts" && meth is @http.Delete {
    drain_body(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.delete_draft(segs[2], segs[3], user, request_id~),
    )
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口不存在")
}
