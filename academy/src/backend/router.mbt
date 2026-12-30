///|
/// Shared application state and HTTP router for DooTask Academy MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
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
fn require_admin(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("该操作仅限培训管理员执行")
  }
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int32 = 4 * 1024 * 1024,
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
  if pathname == "/apps/academy/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/academy/api/") {
    return pathname[13:].to_owned()
  }
  pathname
}

///|
/// Internal helper to grade & finalize an in-progress attempt and auto-issue cert if passed.
async fn AppState::submit_attempt_internal(
  self : AppState,
  attempt : AttemptRecord,
  exam : ExamRecord,
  final_answers : Map[String, Json],
  final_flags : Array[String],
  force_submitted : Bool,
) -> (AttemptRecord, CertificateRecord?) raise @plugin_kit.ApiFail {
  let (grading, obj_score, has_essay) = grade_attempt_objective(
    attempt.paper,
    final_answers,
  )

  // Record wrongly answered objective questions into learner's wrong-question notebook
  for pq in attempt.paper {
    match grading.get(pq.question_id) {
      Some(gr) if !gr.needs_manual && !gr.correct => {
        let ua = final_answers.get(pq.question_id).unwrap_or(Json::string(""))
        self.store.record_wrong_question(attempt.user_id, pq, ua)
      }
      _ => ()
    }
  }

  let status = if has_essay { "pending_review" } else { "graded" }
  let passed = !has_essay && obj_score >= exam.pass_score

  self.store.finalize_attempt_submission(
    attempt.id,
    final_answers,
    final_flags,
    grading,
    obj_score,
    status,
    passed,
    force_submitted,
  )

  let updated = self.store.get_attempt(attempt.id).unwrap()
  let mut issued_cert : CertificateRecord? = None
  if passed && exam.cert_enabled {
    let now = @plugin_kit.now_ms()
    let code = generate_cert_code(now)
    let cert = self.store.insert_certificate(code, exam, updated, now)
    updated.cert_code = cert.cert_code
    issued_cert = Some(cert)
  }
  (updated, issued_cert)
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

  // Non-API routes -> static file server with zero-CPU .br/.gz negotiation & SPA fallback
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/academy",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/academy",
          raw_pathname,
          true,
          req.headers,
          conn,
        )
      _ =>
        send_err(conn, @plugin_kit.BadRequest("METHOD_NOT_ALLOWED", "不支持的请求方法"))
    }
    return
  }

  // Strip "/api/"
  let sub = if api_path == "/api" { "" } else { api_path[5:].to_owned() }
  let segs = @plugin_kit.split_path_segments(sub)

  // ---- Public unauthenticated endpoints ----
  // GET /api/health
  if req.meth == @http.Get && segs.length() == 1 && segs[0] == "health" {
    drain_body(body_reader)
    let jm = self.store.journal_mode() catch { _ => "unknown" }
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("academy")
    obj["version"] = Json::string(self.config.version)
    obj["journalMode"] = Json::string(jm)
    obj["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/downloads/:token (60s one-time short link)
  if (req.meth == @http.Get || req.meth == @http.Head) &&
    segs.length() == 2 &&
    segs[0] == "downloads" {
    drain_body(body_reader)
    let token = segs[1]
    self.downloads.serve(
      token,
      conn,
      consume=req.meth == @http.Get,
      is_head=req.meth == @http.Head,
    )
    return
  }

  // GET /api/public/certs/:code (login-free privacy-isolated certificate verification)
  if req.meth == @http.Get &&
    segs.length() == 3 &&
    segs[0] == "public" &&
    segs[1] == "certs" {
    drain_body(body_reader)
    let code = @plugin_kit.url_decode(segs[2])
    let cert_opt = self.store.get_certificate_by_code(code) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    match cert_opt {
      Some(cert) => {
        let resp : Map[String, Json] = Map([])
        resp["found"] = Json::boolean(true)
        resp["certificate"] = cert.to_public_json()
        @plugin_kit.send_json(conn, 200, Json::object(resp))
      }
      None =>
        send_err(
          conn,
          @plugin_kit.NotFound("未查询到该证书防伪编码，请核对后重试"),
        )
    }
    return
  }

  // ---- All remaining /api/* endpoints require valid DooTask Bearer token ----
  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }

  try {
    self.dispatch_authenticated(req, sub, segs, query, user, body_reader, conn)
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
async fn AppState::dispatch_authenticated(
  self : AppState,
  req : @http.Request,
  sub : String,
  segs : Array[String],
  query : Map[String, String],
  user : AuthUser,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let meth = req.meth

  // ---- GET /api/me ----
  if meth == @http.Get && segs.length() == 1 && segs[0] == "me" {
    drain_body(body_reader)
    let (pc, pe, pr, total) = self.sync_menu_badge(user.userid, user.is_admin)
    let my_certs = self.store.list_certificates(user_id=user.userid)
    let my_wrongs = self.store.list_wrong_questions(user.userid)
    let badges : Map[String, Json] = Map([])
    badges["pendingCourses"] = Json::number(pc.to_double())
    badges["pendingExams"] = Json::number(pe.to_double())
    badges["pendingReview"] = Json::number(pr.to_double())
    badges["total"] = Json::number(total.to_double())
    badges["myCerts"] = Json::number(my_certs.length().to_double())
    badges["wrongCount"] = Json::number(my_wrongs.length().to_double())
    let resp : Map[String, Json] = Map([])
    resp["user"] = user.to_json()
    resp["badges"] = Json::object(badges)
    resp["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ---- GET /api/dootask/departments ----
  if meth == @http.Get &&
    segs.length() == 2 &&
    segs[0] == "dootask" &&
    segs[1] == "departments" {
    drain_body(body_reader)
    let depts = self.list_dootask_departments(user.token)
    let resp : Map[String, Json] = Map([])
    resp["items"] = Json::array(depts.map(d => d.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ---- GET /api/dootask/users ----
  if meth == @http.Get &&
    segs.length() == 2 &&
    segs[0] == "dootask" &&
    segs[1] == "users" {
    drain_body(body_reader)
    let kw = query.get("keyword").unwrap_or("")
    let users = self.search_dootask_users(user.token, keyword=kw)
    let resp : Map[String, Json] = Map([])
    resp["items"] = Json::array(users.map(u => u.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ---- POST /api/exports (60s one-time short link for frontend SheetJS xlsx) ----
  if meth == @http.Post && segs.length() == 1 && segs[0] == "exports" {
    let body = read_optional_json_object(body_reader, max_bytes=16 * 1024 * 1024)
    let filename = @plugin_kit.sanitize_filename(
      json_str(body, "filename", "academy-export.xlsx"),
      fallback="academy-export.xlsx",
    )
    let b64 = json_str(body, "contentBase64", "").trim().to_owned()
    if b64 == "" {
      raise @plugin_kit.BadRequest("EMPTY_CONTENT", "导出内容不能为空")
    }
    let mime = json_str(
      body,
      "mime",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    let token = self.downloads.create_base64(filename, b64, mime~, inline=false)
    let resp : Map[String, Json] = Map([])
    resp["token"] = Json::string(token)
    resp["filename"] = Json::string(filename)
    resp["url"] = Json::string("/apps/academy/api/downloads/\{token}")
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ============================================================
  // Courses & Study Plans
  // ============================================================
  if segs.length() >= 1 && segs[0] == "courses" {
    // GET /api/courses
    if meth == @http.Get && segs.length() == 1 {
      drain_body(body_reader)
      let items = self.store.list_courses(
        user.userid,
        include_draft=user.is_admin,
      )
      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(items.map(c => c.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    // POST /api/courses
    if meth == @http.Post && segs.length() == 1 {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let title = json_str(body, "title", "").trim().to_owned()
      if title == "" {
        raise @plugin_kit.BadRequest("TITLE_REQUIRED", "课程名称不能为空")
      }
      let cid = self.store.create_course(
        title,
        json_str(body, "description", ""),
        json_str(body, "category", "通用培训"),
        json_str(body, "coverColor", "#84c56a"),
        json_str(body, "coverIcon", "book"),
        json_bool(body, "required", true),
        json_int(body, "estimatedMinutes", 30),
        json_str(body, "linkedExamId", ""),
        json_str(body, "status", "published"),
        user,
      )
      // Optional initial chapters array
      match body.get("chapters") {
        Some(Array(chs)) => {
          let mut idx = 1
          for ch in chs {
            if ch is Object(cm) {
              let ct = json_str(cm, "title", "").trim().to_owned()
              if ct != "" {
                let _ = self.store.create_chapter(
                  cid,
                  ct,
                  json_str(cm, "contentMd", ""),
                  idx,
                  json_int(cm, "durationMinutes", 10),
                  json_bool(cm, "required", true),
                )
                idx += 1
              }
            }
          }
        }
        _ => ()
      }
      let course = self.store.get_course_summary(cid, user.userid).unwrap()
      let resp : Map[String, Json] = Map([])
      resp["course"] = course.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }

    let course_id = segs[1]
    // GET /api/courses/:id
    if meth == @http.Get && segs.length() == 2 {
      drain_body(body_reader)
      let course = match self.store.get_course_summary(course_id, user.userid) {
        Some(c) if user.is_admin || c.status == "published" => c
        _ => raise @plugin_kit.NotFound("课程不存在")
      }
      let chapters = self.store.list_course_chapters(course_id, user.userid)
      let attachments = self.store.list_course_attachments(course_id)
      let learners = self.store.get_course_learner_statuses(course_id)
      let resp : Map[String, Json] = Map([])
      resp["course"] = course.to_json()
      resp["chapters"] = Json::array(chapters.map(ch => ch.to_json()))
      resp["attachments"] = Json::array(attachments.map(a => a.to_json()))
      resp["learners"] = Json::array(learners.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    // PATCH /api/courses/:id
    if meth == @http.Patch && segs.length() == 2 {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      if !self.store.update_course(course_id, body) {
        raise @plugin_kit.NotFound("课程不存在")
      }
      let course = self.store.get_course_summary(course_id, user.userid).unwrap()
      let resp : Map[String, Json] = Map([])
      resp["course"] = course.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    // DELETE /api/courses/:id
    if meth == @http.Delete && segs.length() == 2 {
      require_admin(user)
      drain_body(body_reader)
      if !self.store.delete_course(course_id) {
        raise @plugin_kit.NotFound("课程不存在")
      }
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/courses/:id/chapters
    if meth == @http.Post && segs.length() == 3 && segs[2] == "chapters" {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let title = json_str(body, "title", "").trim().to_owned()
      if title == "" {
        raise @plugin_kit.BadRequest("TITLE_REQUIRED", "章节标题不能为空")
      }
      let existing = self.store.list_course_chapters(course_id, user.userid)
      let ord = json_int(body, "sortOrder", existing.length() + 1)
      let ch_id = self.store.create_chapter(
        course_id,
        title,
        json_str(body, "contentMd", ""),
        ord,
        json_int(body, "durationMinutes", 10),
        json_bool(body, "required", true),
      )
      let chapters = self.store.list_course_chapters(course_id, user.userid)
      let resp : Map[String, Json] = Map([])
      resp["chapterId"] = Json::string(ch_id)
      resp["chapters"] = Json::array(chapters.map(c => c.to_json()))
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }
    // PATCH /api/courses/:id/chapters/:chapterId
    if meth == @http.Patch && segs.length() == 4 && segs[2] == "chapters" {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      if !self.store.update_chapter(segs[3], body) {
        raise @plugin_kit.NotFound("章节不存在")
      }
      let chapters = self.store.list_course_chapters(course_id, user.userid)
      let resp : Map[String, Json] = Map([])
      resp["chapters"] = Json::array(chapters.map(c => c.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    // DELETE /api/courses/:id/chapters/:chapterId
    if meth == @http.Delete && segs.length() == 4 && segs[2] == "chapters" {
      require_admin(user)
      drain_body(body_reader)
      if !self.store.delete_chapter(segs[3]) {
        raise @plugin_kit.NotFound("章节不存在")
      }
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    // POST /api/courses/:id/chapters/:chapterId/progress
    if meth == @http.Post &&
      segs.length() == 5 &&
      segs[2] == "chapters" &&
      segs[4] == "progress" {
      let body = read_optional_json_object(body_reader)
      let completed = json_bool(body, "completed", true)
      let add_sec = json_int(body, "addSeconds", 0)
      self.store.upsert_chapter_progress(
        course_id,
        segs[3],
        user,
        completed,
        add_sec,
      )
      let course = self.store.get_course_summary(course_id, user.userid).unwrap()
      let chapters = self.store.list_course_chapters(course_id, user.userid)
      let _ = self.sync_menu_badge(user.userid, user.is_admin)
      let resp : Map[String, Json] = Map([])
      resp["course"] = course.to_json()
      resp["chapters"] = Json::array(chapters.map(c => c.to_json()))
      resp["examUnlocked"] = Json::boolean(course.exam_unlocked)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/courses/:id/attachments (PDF & Image whitelist with XSS/SVG guard)
    if meth == @http.Post && segs.length() == 3 && segs[2] == "attachments" {
      require_admin(user)
      let ct = req.headers.get(@http.CaseInsensitiveString("content-type")).unwrap_or(
        "",
      )
      let raw_body = @plugin_kit.read_body_bytes(
        body_reader,
        @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw_body)
      let mut chapter_id = ""
      let mut file_part : @plugin_kit.MultipartPart? = None
      for p in parts {
        if p.name == "chapterId" {
          chapter_id = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
        } else if p.filename is Some(_) || p.name == "file" {
          file_part = Some(p)
        }
      }
      let fp = match file_part {
        Some(f) => f
        None => raise @plugin_kit.BadRequest("FILE_REQUIRED", "请上传课件文件")
      }
      let orig_name = fp.filename.unwrap_or("courseware.pdf")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          fp.content_type,
          fp.data,
          allowed_exts=["pdf", "png", "jpg", "jpeg", "webp", "gif"],
          max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }
      @fs.mkdir(
        self.config.uploads_dir,
        permission=0o755,
        recursive=true,
        allow_exist=true,
      ) catch {
        e => raise @plugin_kit.Internal("Failed to ensure uploads dir: \{e}")
      }
      let rand_id = @plugin_kit.random_hex(12)
      let stored_path = "\{self.config.uploads_dir}/\{rand_id}.\{validated.ext}"
      @fs.write_file(stored_path, fp.data) catch {
        e => raise @plugin_kit.Internal("Failed to save attachment: \{e}")
      }
      let att : CourseAttachment = {
        id: "att-" + rand_id[:12].to_owned(),
        course_id,
        chapter_id,
        filename: validated.filename,
        ext: validated.ext,
        mime: validated.content_type,
        size: validated.size,
        stored_path,
        uploaded_by: user.userid,
        created_at: @plugin_kit.now_ms(),
      }
      self.store.insert_attachment(att)
      let resp : Map[String, Json] = Map([])
      resp["attachment"] = att.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }

    // POST /api/courses/:id/attachments/:attId/link (60s one-time short link)
    if meth == @http.Post &&
      segs.length() == 5 &&
      segs[2] == "attachments" &&
      segs[4] == "link" {
      drain_body(body_reader)
      let att = match self.store.get_attachment(segs[3]) {
        Some(a) if a.course_id == course_id => a
        _ => raise @plugin_kit.NotFound("课件附件不存在")
      }
      let token = self.downloads.create_file(
        att.filename,
        att.stored_path,
        mime=att.mime,
        inline=@plugin_kit.is_safe_inline_mime(att.mime),
      )
      let resp : Map[String, Json] = Map([])
      resp["token"] = Json::string(token)
      resp["filename"] = Json::string(att.filename)
      resp["url"] = Json::string("/apps/academy/api/downloads/\{token}")
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // DELETE /api/courses/:id/attachments/:attId
    if meth == @http.Delete && segs.length() == 4 && segs[2] == "attachments" {
      require_admin(user)
      drain_body(body_reader)
      if self.store.get_attachment(segs[3]) is Some(att) {
        @fs.remove(att.stored_path) catch { _ => () }
      }
      let _ = self.store.delete_attachment(segs[3])
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/courses/:id/assignments
    if meth == @http.Post && segs.length() == 3 && segs[2] == "assignments" {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let target_type = match json_str(body, "targetType", "all") {
        "department" => "department"
        "users" => "users"
        _ => "all"
      }
      let target_ids = json_int_array(body, "targetIds")
      let target_names = match body.get("targetNames") {
        Some(j) => parse_target_refs_from_json(j)
        None => []
      }
      let due_at = json_int64_opt(body, "dueAt")
      let aid = self.store.create_assignment(
        course_id,
        target_type,
        target_ids,
        target_names,
        due_at,
        user,
      )
      let assigns = self.store.list_course_assignments(course_id)
      let resp : Map[String, Json] = Map([])
      resp["assignmentId"] = Json::string(aid)
      resp["assignments"] = Json::array(assigns.map(a => a.to_json()))
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }

    // DELETE /api/courses/:id/assignments/:assignId
    if meth == @http.Delete && segs.length() == 4 && segs[2] == "assignments" {
      require_admin(user)
      drain_body(body_reader)
      let _ = self.store.delete_assignment(segs[3])
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/courses/:id/remind (send DooTask bot reminder to incomplete learners)
    if meth == @http.Post && segs.length() == 3 && segs[2] == "remind" {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let course = match self.store.get_course_summary(course_id, user.userid) {
        Some(c) => c
        None => raise @plugin_kit.NotFound("课程不存在")
      }
      let note = json_str(body, "note", "")
      let explicit_ids = json_int_array(body, "userIds")
      let targets : Array[Int32] = if explicit_ids.length() > 0 {
        explicit_ids
      } else {
        let learners = self.store.get_course_learner_statuses(course_id)
        let incomplete : Array[Int32] = []
        for l in learners {
          if !l.completed && l.user_id > 0 {
            incomplete.push(l.user_id)
          }
        }
        incomplete
      }
      let md = build_course_reminder_md(course, note, self.config.app_id)
      let mut sent = 0
      let errors : Array[String] = []
      for uid in targets {
        let (ok, err_msg) = self.notify_user_markdown(uid, md, user.token)
        if ok {
          sent += 1
        } else {
          errors.push("用户#\{uid}: \{err_msg}")
        }
      }
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      resp["targetCount"] = Json::number(targets.length().to_double())
      resp["sentCount"] = Json::number(sent.to_double())
      resp["errors"] = Json::array(errors.map(s => Json::string(s)))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
  }

  // ============================================================
  // Question Bank
  // ============================================================
  if segs.length() >= 1 && segs[0] == "questions" {
    // GET /api/questions
    if meth == @http.Get && segs.length() == 1 {
      drain_body(body_reader)
      let all_q = self.store.list_questions()
      let items = self.store.list_questions(
        category=query.get("category").unwrap_or(""),
        q_type=query.get("qType").unwrap_or(""),
        difficulty=query.get("difficulty").unwrap_or(""),
        keyword=query.get("keyword").unwrap_or(""),
      )
      let cat_set : Map[String, Bool] = Map([])
      let cats : Array[String] = []
      for q in all_q {
        if !cat_set.contains(q.category) {
          cat_set[q.category] = true
          cats.push(q.category)
        }
      }
      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(items.map(q => q.to_json()))
      resp["total"] = Json::number(items.length().to_double())
      resp["allCount"] = Json::number(all_q.length().to_double())
      resp["categories"] = Json::array(cats.map(c => Json::string(c)))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    // POST /api/questions
    if meth == @http.Post && segs.length() == 1 {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let q_type = normalize_q_type(json_str(body, "qType", "single"))
      let stem = sanitize_import_text(json_str(body, "stem", ""))
      if stem == "" {
        raise @plugin_kit.BadRequest("STEM_REQUIRED", "题干不能为空")
      }
      let category = sanitize_import_text(json_str(body, "category", "综合知识"))
      let difficulty = normalize_difficulty(json_str(body, "difficulty", "medium"))
      let opts = match body.get("options") {
        Some(j) => parse_options_from_json(j)
        None =>
          if q_type == "judge" {
            [{ key: "T", text: "正确" }, { key: "F", text: "错误" }]
          } else {
            []
          }
      }
      let answer = body.get("answer").unwrap_or(Json::string(""))
      let explanation = sanitize_import_text(json_str(body, "explanation", ""))
      let default_score = json_double(body, "defaultScore", 10.0)
      let partial_rule = normalize_partial_rule(
        json_str(body, "partialCreditRule", "half"),
      )
      let created = self.store.create_question(
        q_type,
        if category == "" { "综合知识" } else { category },
        difficulty,
        stem,
        opts,
        answer,
        explanation,
        if default_score > 0.0 { default_score } else { 10.0 },
        partial_rule,
        user.userid,
      )
      let resp : Map[String, Json] = Map([])
      resp["question"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }
    // POST /api/questions/import (batch import with XSS & formula injection defense)
    if meth == @http.Post && segs.length() == 2 && segs[1] == "import" {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let rows = match body.get("rows") {
        Some(Array(arr)) => arr
        _ => raise @plugin_kit.BadRequest("ROWS_REQUIRED", "请提供导入题目列表")
      }
      if rows.is_empty() {
        raise @plugin_kit.BadRequest("EMPTY_ROWS", "导入列表不能为空")
      }
      let mut created_count = 0
      for r in rows {
        if r is Object(rm) {
          let q_type = normalize_q_type(json_str(rm, "qType", "single"))
          let stem = sanitize_import_text(json_str(rm, "stem", ""))
          if stem == "" {
            continue
          }
          let cat = sanitize_import_text(json_str(rm, "category", "综合知识"))
          let diff = normalize_difficulty(json_str(rm, "difficulty", "medium"))
          let raw_opts = match rm.get("options") {
            Some(j) => parse_options_from_json(j)
            None => []
          }
          let safe_opts : Array[QuestionOption] = []
          for o in raw_opts {
            safe_opts.push({ key: o.key, text: sanitize_import_text(o.text) })
          }
          let final_opts = if q_type == "judge" && safe_opts.is_empty() {
            [{ key: "T", text: "正确" }, { key: "F", text: "错误" }]
          } else {
            safe_opts
          }
          let expl = sanitize_import_text(json_str(rm, "explanation", ""))
          let score = json_double(rm, "defaultScore", 10.0)
          let rule = normalize_partial_rule(
            json_str(rm, "partialCreditRule", "half"),
          )
          let ans = match rm.get("answer") {
            Some(String(s)) => Json::string(sanitize_import_text(s))
            Some(Array(arr)) => {
              let safe_arr : Array[Json] = []
              for item in arr {
                match item {
                  String(s) => safe_arr.push(Json::string(sanitize_import_text(s)))
                  other => safe_arr.push(other)
                }
              }
              Json::array(safe_arr)
            }
            Some(other) => other
            None => Json::string("")
          }
          let _ = self.store.create_question(
            q_type,
            if cat == "" { "综合知识" } else { cat },
            diff,
            stem,
            final_opts,
            ans,
            expl,
            if score > 0.0 { score } else { 10.0 },
            rule,
            user.userid,
          )
          created_count += 1
        }
      }
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      resp["createdCount"] = Json::number(created_count.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    // PATCH /api/questions/:id
    if meth == @http.Patch && segs.length() == 2 {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      match self.store.update_question(segs[1], body) {
        Some(q) => {
          let resp : Map[String, Json] = Map([])
          resp["question"] = q.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(resp))
        }
        None => raise @plugin_kit.NotFound("题目不存在")
      }
      return
    }
    // DELETE /api/questions/:id
    if meth == @http.Delete && segs.length() == 2 {
      require_admin(user)
      drain_body(body_reader)
      if !self.store.delete_question(segs[1]) {
        raise @plugin_kit.NotFound("题目不存在")
      }
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
  }

  // ============================================================
  // Exams
  // ============================================================
  if segs.length() >= 1 && segs[0] == "exams" {
    // GET /api/exams
    if meth == @http.Get && segs.length() == 1 {
      drain_body(body_reader)
      let exams = self.store.list_exams(include_draft=user.is_admin)
      let now = @plugin_kit.now_ms()
      let items_json : Array[Json] = []
      for ex in exams {
        let (unlocked, req_done, req_total) = if ex.linked_course_id != "" {
          self.store.is_course_required_completed(ex.linked_course_id, user.userid)
        } else {
          (true, 0, 0)
        }
        let my_atts = self.store.list_user_exam_attempts(ex.id, user.userid)
        let mut active_attempt_id = ""
        let mut best_score : Double? = None
        let mut passed = false
        let mut pending_review = false
        for a in my_atts {
          if a.status == "in_progress" && a.deadline_at > now {
            active_attempt_id = a.id
          }
          if a.status == "pending_review" {
            pending_review = true
          }
          if a.status == "graded" {
            if a.passed {
              passed = true
            }
            let (_, rev_score) = evaluate_reveal_policy(
              ex,
              a,
              user.is_admin,
              now,
            )
            if rev_score {
              match best_score {
                None => best_score = Some(a.total_score)
                Some(prev) =>
                  if a.total_score > prev {
                    best_score = Some(a.total_score)
                  }
              }
            }
          }
        }
        let ex_obj = match ex.to_json() {
          Object(m) => m
          _ => Map([])
        }
        ex_obj["linkedCourseTitle"] = Json::string(
          self.store.get_course_title_by_id(ex.linked_course_id),
        )
        ex_obj["unlocked"] = Json::boolean(unlocked)
        ex_obj["courseReqCompleted"] = Json::number(req_done.to_double())
        ex_obj["courseReqTotal"] = Json::number(req_total.to_double())
        ex_obj["myAttemptCount"] = Json::number(my_atts.length().to_double())
        ex_obj["activeAttemptId"] = Json::string(active_attempt_id)
        ex_obj["myPassed"] = Json::boolean(passed)
        ex_obj["myPendingReview"] = Json::boolean(pending_review)
        ex_obj["myBestScore"] = match best_score {
          Some(s) => Json::number(s)
          None => Json::null()
        }
        // Lightweight attempt list for history
        let hist : Array[Json] = []
        for a in my_atts {
          let (_, rev_score) = evaluate_reveal_policy(ex, a, user.is_admin, now)
          let ho : Map[String, Json] = Map([])
          ho["id"] = Json::string(a.id)
          ho["status"] = Json::string(a.status)
          ho["totalScore"] = if rev_score {
            Json::number(a.total_score)
          } else {
            Json::null()
          }
          ho["maxScore"] = Json::number(a.max_score)
          ho["passed"] = if rev_score {
            Json::boolean(a.passed)
          } else {
            Json::null()
          }
          ho["tabSwitches"] = Json::number(a.tab_switches.to_double())
          ho["startedAt"] = Json::number(a.started_at.to_double())
          ho["submittedAt"] = match a.submitted_at {
            Some(ts) => Json::number(ts.to_double())
            None => Json::null()
          }
          ho["certCode"] = Json::string(a.cert_code)
          hist.push(Json::object(ho))
        }
        ex_obj["myAttempts"] = Json::array(hist)
        items_json.push(Json::object(ex_obj))
      }
      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(items_json)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/exams
    if meth == @http.Post && segs.length() == 1 {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let ex = self.store.create_exam(body, user)
      let resp : Map[String, Json] = Map([])
      resp["exam"] = ex.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }

    let exam_id = segs[1]
    // GET /api/exams/:id
    if meth == @http.Get && segs.length() == 2 {
      drain_body(body_reader)
      let ex = match self.store.get_exam(exam_id) {
        Some(e) if user.is_admin || e.status == "published" || e.status == "closed" =>
          e
        _ => raise @plugin_kit.NotFound("考试不存在")
      }
      let my_atts = self.store.list_user_exam_attempts(exam_id, user.userid)
      let now = @plugin_kit.now_ms()
      let resp : Map[String, Json] = Map([])
      resp["exam"] = ex.to_json()
      resp["myAttempts"] = Json::array(
        my_atts.map(a => {
          let (ra, rs) = evaluate_reveal_policy(ex, a, user.is_admin, now)
          a.to_json(reveal_answers=ra, reveal_score=rs)
        }),
      )
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    // PATCH /api/exams/:id
    if meth == @http.Patch && segs.length() == 2 {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      match self.store.update_exam(exam_id, body) {
        Some(ex) => {
          let resp : Map[String, Json] = Map([])
          resp["exam"] = ex.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(resp))
        }
        None => raise @plugin_kit.NotFound("考试不存在")
      }
      return
    }
    // DELETE /api/exams/:id
    if meth == @http.Delete && segs.length() == 2 {
      require_admin(user)
      drain_body(body_reader)
      if !self.store.delete_exam(exam_id) {
        raise @plugin_kit.NotFound("考试不存在")
      }
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/exams/:id/start (Start new attempt OR resume active draft)
    if meth == @http.Post && segs.length() == 3 && segs[2] == "start" {
      drain_body(body_reader)
      let ex = match self.store.get_exam(exam_id) {
        Some(e) => e
        None => raise @plugin_kit.NotFound("考试不存在")
      }
      if ex.status != "published" {
        raise @plugin_kit.BadRequest("EXAM_NOT_PUBLISHED", "该考试当前未开放作答")
      }
      let now = @plugin_kit.now_ms()
      if ex.start_at is Some(st) && now < st {
        raise @plugin_kit.BadRequest("EXAM_NOT_STARTED", "考试尚未开始")
      }
      if ex.end_at is Some(et) && now > et {
        raise @plugin_kit.BadRequest("EXAM_ENDED", "考试已过截止时间")
      }

      // Course-exam unlock guard
      if ex.linked_course_id != "" {
        let (unlocked, done, total) = self.store.is_course_required_completed(
          ex.linked_course_id,
          user.userid,
        )
        if !unlocked {
          let ctitle = self.store.get_course_title_by_id(ex.linked_course_id)
          raise @plugin_kit.Forbidden(
            "请先完成关联课程《\{ctitle}》的全部必修章节（当前已完成 \{done}/\{total}）以解锁本场考试",
          )
        }
      }

      // Resume existing in-progress attempt if not expired
      let existing = self.store.list_user_exam_attempts(exam_id, user.userid)
      for att in existing {
        if att.status == "in_progress" {
          if att.deadline_at > now {
            let resp : Map[String, Json] = Map([])
            resp["resumed"] = Json::boolean(true)
            resp["exam"] = ex.to_json()
            resp["attempt"] = att.to_json(
              reveal_answers=false,
              reveal_score=false,
            )
            @plugin_kit.send_json(conn, 200, Json::object(resp))
            return
          } else {
            // Auto-submit expired in-progress attempt
            let _ = self.submit_attempt_internal(
              att,
              ex,
              att.answers,
              att.flags,
              true,
            )
          }
        }
      }

      // Check max attempts
      let refreshed = self.store.list_user_exam_attempts(exam_id, user.userid)
      if ex.max_attempts > 0 && refreshed.length() >= ex.max_attempts {
        raise @plugin_kit.BadRequest(
          "MAX_ATTEMPTS_REACHED",
          "已达到本场考试最大作答次数（\{ex.max_attempts} 次）",
        )
      }

      // Generate paper (fixed or random rules + optional option shuffle)
      let all_questions = self.store.list_questions()
      let paper = assemble_exam_paper(ex, all_questions)
      let attempt = self.store.create_attempt(ex, user, paper)
      let resp : Map[String, Json] = Map([])
      resp["resumed"] = Json::boolean(false)
      resp["exam"] = ex.to_json()
      resp["attempt"] = attempt.to_json(
        reveal_answers=false,
        reveal_score=false,
      )
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }
  }

  // ============================================================
  // Attempts: Detail, Draft Save, Tab-Switch Anti-Cheat, Submit, Manual Grade
  // ============================================================
  if segs.length() >= 2 && segs[0] == "attempts" {
    let attempt_id = segs[1]
    let att = match self.store.get_attempt(attempt_id) {
      Some(a) => a
      None => raise @plugin_kit.NotFound("答题记录不存在")
    }
    let ex = match self.store.get_exam(att.exam_id) {
      Some(e) => e
      None => raise @plugin_kit.NotFound("关联考试不存在")
    }

    // GET /api/attempts/:attemptId
    if meth == @http.Get && segs.length() == 2 {
      drain_body(body_reader)
      if att.user_id != user.userid && !user.is_admin {
        raise @plugin_kit.Forbidden("无权查看他人的答题记录")
      }
      let now = @plugin_kit.now_ms()
      let (ra, rs) = evaluate_reveal_policy(ex, att, user.is_admin, now)
      let resp : Map[String, Json] = Map([])
      resp["exam"] = ex.to_json()
      resp["attempt"] = att.to_json(reveal_answers=ra, reveal_score=rs)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // PUT /api/attempts/:attemptId/draft
    if (meth == @http.Put || meth == @http.Post) &&
      segs.length() == 3 &&
      segs[2] == "draft" {
      if att.user_id != user.userid {
        raise @plugin_kit.Forbidden("只能保存本人的答题草稿")
      }
      if att.status != "in_progress" {
        raise @plugin_kit.Conflict("ATTEMPT_ALREADY_SUBMITTED", "试卷已交卷，无法修改草稿")
      }
      let body = read_optional_json_object(body_reader)
      let answers = match body.get("answers") {
        Some(Object(m)) => m
        _ => att.answers
      }
      let flags = if body.contains("flags") {
        json_str_array(body, "flags")
      } else {
        att.flags
      }
      self.store.save_attempt_draft(attempt_id, answers, flags)
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      resp["savedAt"] = Json::number(@plugin_kit.now_ms().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/attempts/:attemptId/tab-switch
    if meth == @http.Post && segs.length() == 3 && segs[2] == "tab-switch" {
      if att.user_id != user.userid {
        raise @plugin_kit.Forbidden("无权上报他人切屏记录")
      }
      let body = read_optional_json_object(body_reader)
      if att.status != "in_progress" {
        let resp : Map[String, Json] = Map([])
        resp["tabSwitches"] = Json::number(att.tab_switches.to_double())
        resp["maxTabSwitches"] = Json::number(ex.max_tab_switches.to_double())
        resp["forceSubmitted"] = Json::boolean(att.force_submitted)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }
      let switches = self.store.increment_tab_switch(attempt_id)
      let exceeded = ex.max_tab_switches > 0 && switches >= ex.max_tab_switches
      let mut force_submitted = false
      let mut submitted_att : AttemptRecord? = None
      if exceeded && ex.force_submit_on_switch {
        let answers = match body.get("answers") {
          Some(Object(m)) => m
          _ => att.answers
        }
        let flags = if body.contains("flags") {
          json_str_array(body, "flags")
        } else {
          att.flags
        }
        let (final_att, _) = self.submit_attempt_internal(
          att,
          ex,
          answers,
          flags,
          true,
        )
        force_submitted = true
        submitted_att = Some(final_att)
        let _ = self.sync_menu_badge(user.userid, user.is_admin)
      }
      let resp : Map[String, Json] = Map([])
      resp["tabSwitches"] = Json::number(switches.to_double())
      resp["maxTabSwitches"] = Json::number(ex.max_tab_switches.to_double())
      resp["exceeded"] = Json::boolean(exceeded)
      resp["forceSubmitted"] = Json::boolean(force_submitted)
      if submitted_att is Some(sa) {
        let (ra, rs) = evaluate_reveal_policy(
          ex,
          sa,
          user.is_admin,
          @plugin_kit.now_ms(),
        )
        resp["attempt"] = sa.to_json(reveal_answers=ra, reveal_score=rs)
      }
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/attempts/:attemptId/submit
    if meth == @http.Post && segs.length() == 3 && segs[2] == "submit" {
      if att.user_id != user.userid {
        raise @plugin_kit.Forbidden("只能提交本人的答卷")
      }
      let body = read_optional_json_object(body_reader)
      if att.status != "in_progress" {
        let (ra, rs) = evaluate_reveal_policy(
          ex,
          att,
          user.is_admin,
          @plugin_kit.now_ms(),
        )
        let resp : Map[String, Json] = Map([])
        resp["attempt"] = att.to_json(reveal_answers=ra, reveal_score=rs)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }
      let final_answers = match body.get("answers") {
        Some(Object(m)) => m
        _ => att.answers
      }
      let final_flags = if body.contains("flags") {
        json_str_array(body, "flags")
      } else {
        att.flags
      }
      let force_sub = json_bool(body, "forceSubmitted", false)
      let (updated, cert_opt) = self.submit_attempt_internal(
        att,
        ex,
        final_answers,
        final_flags,
        force_sub,
      )
      let _ = self.sync_menu_badge(user.userid, user.is_admin)
      let (ra, rs) = evaluate_reveal_policy(
        ex,
        updated,
        user.is_admin,
        @plugin_kit.now_ms(),
      )
      let resp : Map[String, Json] = Map([])
      resp["attempt"] = updated.to_json(reveal_answers=ra, reveal_score=rs)
      resp["certificate"] = match cert_opt {
        Some(c) => c.to_json()
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/attempts/:attemptId/grade (Admin manual essay grading)
    if meth == @http.Post && segs.length() == 3 && segs[2] == "grade" {
      require_admin(user)
      if att.status == "in_progress" {
        raise @plugin_kit.BadRequest("NOT_SUBMITTED", "考生尚未交卷，无法阅卷")
      }
      let body = read_optional_json_object(body_reader)
      let grades_arr = match body.get("grades") {
        Some(Array(arr)) => arr
        _ => raise @plugin_kit.BadRequest("GRADES_REQUIRED", "请提交主观题评分明细")
      }
      let updated_grading : Map[String, QuestionGradeResult] = Map([])
      for k, v in att.grading {
        updated_grading[k] = v
      }
      for g in grades_arr {
        if g is Object(gm) {
          let qid = json_str(gm, "questionId", "")
          let score = json_double(gm, "score", 0.0)
          let comment = json_str(gm, "comment", "")
          if qid != "" {
            let max_s = match updated_grading.get(qid) {
              Some(prev) => prev.max_score
              None => 0.0
            }
            let clamped = if score < 0.0 {
              0.0
            } else if max_s > 0.0 && score > max_s {
              max_s
            } else {
              round_score(score)
            }
            updated_grading[qid] = {
              awarded: clamped,
              max_score: max_s,
              correct: max_s > 0.0 && clamped >= max_s * 0.6,
              partial: max_s > 0.0 && clamped > 0.0 && clamped < max_s,
              needs_manual: false,
              comment,
            }
          }
        }
      }

      // Recalculate objective & subjective totals
      let mut obj_sum = 0.0
      let mut sub_sum = 0.0
      for pq in att.paper {
        match updated_grading.get(pq.question_id) {
          Some(gr) =>
            if pq.q_type == "essay" {
              sub_sum += gr.awarded
              if pq.score > 0.0 && gr.awarded < pq.score * 0.6 {
                let ua = att.answers.get(pq.question_id).unwrap_or(Json::string(""))
                self.store.record_wrong_question(att.user_id, pq, ua)
              }
            } else {
              obj_sum += gr.awarded
            }
          None => ()
        }
      }
      sub_sum = round_score(sub_sum)
      let total_score = round_score(obj_sum + sub_sum)
      let passed = total_score >= ex.pass_score

      self.store.save_manual_grading(
        attempt_id,
        updated_grading,
        sub_sum,
        total_score,
        passed,
        user,
      )
      let final_att = self.store.get_attempt(attempt_id).unwrap()
      let mut cert_opt : CertificateRecord? = None
      if passed && ex.cert_enabled {
        let now = @plugin_kit.now_ms()
        let code = generate_cert_code(now)
        let cert = self.store.insert_certificate(code, ex, final_att, now)
        final_att.cert_code = cert.cert_code
        cert_opt = Some(cert)
      }

      // Notify learner via DooTask bot
      let md = build_grading_done_md(
        ex,
        final_att,
        final_att.cert_code,
        self.config.app_id,
      )
      let (notified, _) = self.notify_user_markdown(
        final_att.user_id,
        md,
        user.token,
      )
      let _ = self.sync_menu_badge(user.userid, user.is_admin)

      let resp : Map[String, Json] = Map([])
      resp["attempt"] = final_att.to_json(reveal_answers=true, reveal_score=true)
      resp["certificate"] = match cert_opt {
        Some(c) => c.to_json()
        None => Json::null()
      }
      resp["notified"] = Json::boolean(notified)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
  }

  // ---- GET /api/grading/pending ----
  if meth == @http.Get &&
    segs.length() == 2 &&
    segs[0] == "grading" &&
    segs[1] == "pending" {
    require_admin(user)
    drain_body(body_reader)
    let pending = self.store.list_all_attempts(status_filter="pending_review")
    let graded = self.store.list_all_attempts(status_filter="graded")
    let recent_graded : Array[AttemptRecord] = []
    for a in graded {
      let mut has_essay = false
      for pq in a.paper {
        if pq.q_type == "essay" {
          has_essay = true
          break
        }
      }
      if has_essay && recent_graded.length() < 20 {
        recent_graded.push(a)
      }
    }
    let resp : Map[String, Json] = Map([])
    resp["pending"] = Json::array(
      pending.map(a => a.to_json(reveal_answers=true, reveal_score=true)),
    )
    resp["recentGraded"] = Json::array(
      recent_graded.map(a => a.to_json(reveal_answers=true, reveal_score=true)),
    )
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ============================================================
  // Wrong Questions Notebook
  // ============================================================
  if segs.length() >= 1 && segs[0] == "wrong-questions" {
    if meth == @http.Get && segs.length() == 1 {
      drain_body(body_reader)
      let cat = query.get("category").unwrap_or("")
      let inc_m = query.get("includeMastered").unwrap_or("false") == "true"
      let items = self.store.list_wrong_questions(
        user.userid,
        category=cat,
        include_mastered=inc_m,
      )
      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(items.map(w => w.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    if meth == @http.Post && segs.length() == 3 && segs[2] == "master" {
      let body = read_optional_json_object(body_reader)
      let mastered = json_bool(body, "mastered", true)
      let qid = @plugin_kit.url_decode(segs[1])
      if !self.store.set_wrong_question_mastered(user.userid, qid, mastered) {
        raise @plugin_kit.NotFound("错题记录不存在")
      }
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
  }

  // ============================================================
  // Certificates & Analytics
  // ============================================================
  if segs.length() >= 1 && segs[0] == "certificates" {
    if meth == @http.Get && segs.length() == 1 {
      drain_body(body_reader)
      let scope = query.get("scope").unwrap_or("mine")
      let certs = if scope == "all" && user.is_admin {
        self.store.list_certificates()
      } else {
        self.store.list_certificates(user_id=user.userid)
      }
      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(certs.map(c => c.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    if meth == @http.Get && segs.length() == 2 {
      drain_body(body_reader)
      let cert = match self.store.get_certificate_by_id(segs[1]) {
        Some(c) => c
        None => raise @plugin_kit.NotFound("证书不存在")
      }
      if cert.user_id != user.userid && !user.is_admin {
        raise @plugin_kit.Forbidden("无权查看他人证书详情")
      }
      let resp : Map[String, Json] = Map([])
      resp["certificate"] = cert.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    if meth == @http.Post && segs.length() == 3 && segs[2] == "revoke" {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let status = if json_str(body, "status", "revoked") == "valid" {
        "valid"
      } else {
        "revoked"
      }
      if !self.store.set_certificate_status(segs[1], status) {
        raise @plugin_kit.NotFound("证书不存在")
      }
      let cert = self.store.get_certificate_by_id(segs[1]).unwrap()
      let resp : Map[String, Json] = Map([])
      resp["certificate"] = cert.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
  }

  // ---- GET /api/unified-search?term=...&limit=10&cursor=0 (Contract §1.5) ----
  if meth == @http.Get && segs.length() == 1 && segs[0] == "unified-search" {
    drain_body(body_reader)
    let raw_term = match query.get("term") {
      Some(v) => {
        let t = v.trim().to_owned()
        if t != "" {
          t
        } else {
          query.get("q").unwrap_or("").trim().to_owned()
        }
      }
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

    let entries : Array[Json] = []
    let mut has_more = false
    if raw_term != "" {
      let kw = raw_term.to_lower()
      let candidates : Array[(Int, Int64, String, Json)] = []

      // 1. Search visible courses
      let courses = self.store.list_unified_search_courses(
        include_draft=user.is_admin,
      )
      for c in courses {
        let title_l = c.title.to_lower()
        let cat_l = c.category.to_lower()
        let desc_l = c.description.to_lower()
        let creator_l = c.created_by_name.to_lower()
        let linked_l = c.linked_exam_title.to_lower()
        let chapters_l = c.chapter_titles.to_lower()
        let req_kw = if c.required { "必修 required" } else { "选修 elective" }
        let status_kw = if c.status == "draft" {
          "草稿 draft"
        } else {
          "已发布 published"
        }
        let score = if title_l.contains(kw) {
          if title_l.has_prefix(kw) { 120 } else { 100 }
        } else if cat_l.contains(kw) ||
          creator_l.contains(kw) ||
          linked_l.contains(kw) {
          70
        } else if desc_l.contains(kw) ||
          chapters_l.contains(kw) ||
          req_kw.contains(kw) ||
          status_kw.contains(kw) {
          40
        } else {
          0
        }
        if score <= 0 {
          continue
        }

        let tags : Array[Json] = []
        tags.push(make_search_tag(if is_en { "Course" } else { "课程" }, "info"))
        if c.status == "draft" {
          tags.push(
            make_search_tag(if is_en { "Draft" } else { "草稿" }, "muted"),
          )
        } else if c.required {
          tags.push(
            make_search_tag(if is_en { "Required" } else { "必修" }, "warning"),
          )
        } else {
          tags.push(
            make_search_tag(if is_en { "Elective" } else { "选修" }, "success"),
          )
        }
        if c.category.trim().to_owned() != "" && tags.length() < 3 {
          tags.push(make_search_tag(c.category.trim().to_owned(), "muted"))
        }

        let desc = {
          let cleaned = clean_plain_snippet(c.description)
          if cleaned != "" {
            cleaned
          } else if is_en {
            "\{c.category} · \{c.chapter_count} chapters · \{c.estimated_minutes} min"
          } else {
            "\{c.category} · 共 \{c.chapter_count} 章节 · 约 \{c.estimated_minutes} 分钟"
          }
        }

        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("courses")
        open_query["courseId"] = Json::string(c.id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry_id = "course:\{c.id}"
        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string(entry_id)
        entry["title"] = Json::string(c.title)
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(format_activity_ts(c.updated_at))
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        candidates.push((score, c.updated_at, entry_id, Json::object(entry)))
      }

      // 2. Search visible exams
      let exams = self.store.list_unified_search_exams(
        include_draft=user.is_admin,
      )
      for ex in exams {
        let title_l = ex.title.to_lower()
        let cat_l = ex.category.to_lower()
        let desc_l = ex.description.to_lower()
        let linked_l = ex.linked_course_title.to_lower()
        let cert_l = ex.cert_title.to_lower()
        let creator_l = ex.created_by_name.to_lower()
        let status_kw = match ex.status {
          "draft" => "草稿 draft"
          "closed" => "已结束 closed"
          _ => "已发布 进行中 published"
        }
        let mode_kw = if ex.mode == "random" {
          "随机抽卷 random"
        } else {
          "固定卷 fixed"
        }
        let score = if title_l.contains(kw) {
          if title_l.has_prefix(kw) { 120 } else { 100 }
        } else if cat_l.contains(kw) ||
          linked_l.contains(kw) ||
          cert_l.contains(kw) ||
          creator_l.contains(kw) {
          70
        } else if desc_l.contains(kw) ||
          status_kw.contains(kw) ||
          mode_kw.contains(kw) {
          40
        } else {
          0
        }
        if score <= 0 {
          continue
        }

        let tags : Array[Json] = []
        tags.push(make_search_tag(if is_en { "Exam" } else { "考试" }, "info"))
        if ex.status == "draft" {
          tags.push(
            make_search_tag(if is_en { "Draft" } else { "草稿" }, "muted"),
          )
        } else if ex.status == "closed" {
          tags.push(
            make_search_tag(if is_en { "Closed" } else { "已结束" }, "muted"),
          )
        } else if ex.cert_enabled {
          tags.push(
            make_search_tag(if is_en { "Certified" } else { "含证书" }, "success"),
          )
        } else {
          tags.push(
            make_search_tag(if is_en { "Published" } else { "进行中" }, "success"),
          )
        }
        if ex.category.trim().to_owned() != "" && tags.length() < 3 {
          tags.push(make_search_tag(ex.category.trim().to_owned(), "muted"))
        }

        let desc = {
          let cleaned = clean_plain_snippet(ex.description)
          if cleaned != "" {
            cleaned
          } else if is_en {
            "\{ex.duration_minutes} min · Pass \{ex.pass_score}/\{ex.total_score}"
          } else {
            "时长 \{ex.duration_minutes} 分钟 · 及格线 \{ex.pass_score}/\{ex.total_score} 分"
          }
        }

        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("exams")
        open_query["examId"] = Json::string(ex.id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry_id = "exam:\{ex.id}"
        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string(entry_id)
        entry["title"] = Json::string(ex.title)
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(format_activity_ts(ex.updated_at))
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        candidates.push((score, ex.updated_at, entry_id, Json::object(entry)))
      }

      candidates.sort_by((a, b) => {
        let s_cmp = b.0.compare(a.0)
        if s_cmp != 0 {
          return s_cmp
        }
        let t_cmp = b.1.compare(a.1)
        if t_cmp != 0 {
          return t_cmp
        }
        a.2.compare(b.2)
      })

      let total = candidates.length()
      if offset < total {
        let end_idx = if offset + limit < total {
          offset + limit
        } else {
          total
        }
        has_more = total > offset + limit
        for i = offset; i < end_idx; i = i + 1 {
          entries.push(candidates[i].3)
        }
      }
    }

    let resp : Map[String, Json] = Map([])
    resp["entries"] = Json::array(entries)
    resp["isPaginated"] = Json::boolean(has_more)
    resp["cursor"] = if has_more {
      Json::string((offset + limit).to_string())
    } else {
      Json::null()
    }
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ---- GET /api/analytics ----
  if meth == @http.Get && segs.length() == 1 && segs[0] == "analytics" {
    drain_body(body_reader)
    let data = self.store.get_analytics()
    @plugin_kit.send_json(conn, 200, data)
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口不存在: /api/\{sub}")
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
fn pad_two(v : Int32) -> String {
  if v < 10 {
    "0\{v}"
  } else {
    v.to_string()
  }
}

///|
fn pad_four(v : Int32) -> String {
  let s = v.to_string()
  if s.length() >= 4 {
    s
  } else if s.length() == 3 {
    "0\{s}"
  } else if s.length() == 2 {
    "00\{s}"
  } else {
    "000\{s}"
  }
}

///|
fn format_activity_ts(ms : Int64) -> String {
  if ms <= 0L {
    return ""
  }
  let dt = @plugin_kit.unix_ms_to_datetime(ms)
  "\{pad_four(dt.year)}-\{pad_two(dt.month)}-\{pad_two(dt.day)} \{pad_two(dt.hour)}:\{pad_two(dt.minute)}:\{pad_two(dt.second)}"
}

///|
fn clean_plain_snippet(raw : String, max_chars~ : Int = 140) -> String {
  let b = StringBuilder()
  let mut prev_space = true
  let mut count = 0
  let mut truncated = false
  for ch in raw {
    let is_ws = ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r'
    if is_ws {
      if !prev_space && count < max_chars {
        b.write_char(' ')
        count += 1
        prev_space = true
      }
    } else {
      if count >= max_chars {
        truncated = true
        break
      }
      b.write_char(ch)
      count += 1
      prev_space = false
    }
  }
  let trimmed = b.to_string().trim().to_owned()
  if truncated && trimmed != "" {
    "\{trimmed}…"
  } else {
    trimmed
  }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let safe_tone = match tone {
    "success" | "danger" | "warning" | "info" | "muted" => tone
    _ => "muted"
  }
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(name)
  obj["tone"] = Json::string(safe_tone)
  Json::object(obj)
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body, conn) => self.handle_request(req, body, conn)) catch {
    e => println("HTTP server stopped: \{e}")
  }
}
