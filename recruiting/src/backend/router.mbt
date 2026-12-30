///|
/// Shared application state for the DooTask Recruiting MoonBit Native HTTP server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : ((String) -> Array[DepartmentLite])?
}

///|
pub async fn AppState::init(
  config : AppConfig,
) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    uploads_dir=config.uploads_dir,
    skip_seed=config.skip_seed,
  )
  store.ensure_seed_resume_files()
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
    departments_hook: None,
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
    _ =>
      raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON 对象")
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
  if pathname == "/apps/recruiting/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/recruiting/api/") {
    return pathname[16:].to_owned()
  }
  pathname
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

  // Non-API routes -> static file server with SPA fallback
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/recruiting",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/recruiting",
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
    data["version"] = Json::string(APP_VERSION)
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // GET / HEAD /api/downloads/:token (60s one-time download short link)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    self.downloads.serve(token, conn, consume=true, is_head=req.meth == @http.Head)
    return
  }

  // /api/public/* (No login required, strictly sanitized responses)
  if segs.length() >= 2 && segs[1] == "public" {
    try {
      // GET /api/public/jobs
      if segs.length() == 3 && segs[2] == "jobs" && req.meth == @http.Get {
        drain_body(body_reader)
        let department = query.get("department").unwrap_or("all")
        let employment_type = query.get("employmentType").unwrap_or("all")
        let keyword = query.get("keyword").unwrap_or("")
        let items = self.store.list_public_open_jobs(
          department~,
          employment_type~,
          keyword~,
        )
        let depts : Array[String] = []
        let seen : Map[String, Bool] = Map([])
        for item in items {
          if item.department_name != "" && !seen.contains(item.department_name) {
            seen[item.department_name] = true
            depts.push(item.department_name)
          }
        }
        let res : Map[String, Json] = Map([])
        res["items"] = Json::array(items.map(j => j.to_json()))
        res["departments"] = Json::array(depts.map(Json::string))
        res["total"] = Json::number(items.length().to_double())
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/public/jobs/:slug
      if segs.length() == 4 && segs[2] == "jobs" && req.meth == @http.Get {
        drain_body(body_reader)
        let slug = segs[3]
        match self.store.get_public_open_job_by_slug(slug) {
          Some(job) => {
            let res : Map[String, Json] = Map([])
            res["job"] = job.to_json()
            @plugin_kit.send_json(conn, 200, Json::object(res))
          }
          None =>
            send_err_code(conn, 404, "NOT_FOUND", "该职位已暂停或已关闭招聘")
        }
        return
      }

      // POST /api/public/jobs/:slug/apply
      if segs.length() == 5 &&
        segs[2] == "jobs" &&
        segs[4] == "apply" &&
        req.meth == @http.Post {
        let slug = segs[3]
        let job = match self.store.get_job_by_slug(slug) {
          Some(j) if j.status == "open" && j.public_enabled => j
          _ => {
            drain_body(body_reader)
            raise @plugin_kit.NotFound("该职位暂不接受外部投递")
          }
        }

        let ct = header_content_type(req.headers)
        let mut name = ""
        let mut phone = ""
        let mut email = ""
        let mut expected_salary = ""
        let mut intro = ""
        let mut resume_part : @plugin_kit.MultipartPart? = None

        if ct.to_lower().contains("multipart/form-data") {
          let raw_body = @plugin_kit.read_body_bytes(
            body_reader,
            16 * 1024 * 1024,
          )
          let parts = @plugin_kit.parse_multipart(ct, raw_body)
          name = multipart_field_str(parts, "name")
          phone = multipart_field_str(parts, "phone")
          email = multipart_field_str(parts, "email")
          expected_salary = multipart_field_str(parts, "expectedSalary")
          intro = multipart_field_str(parts, "intro")
          resume_part = multipart_file_part(parts, ["resume", "file"])
        } else {
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          name = json_str(body, "name", "").trim().to_owned()
          phone = json_str(body, "phone", "").trim().to_owned()
          email = json_str(body, "email", "").trim().to_owned()
          expected_salary = json_str(body, "expectedSalary", "").trim().to_owned()
          intro = json_str(body, "intro", "").trim().to_owned()
        }

        if name == "" || name.length() > 80 {
          raise @plugin_kit.BadRequest(
            "VALIDATION_ERROR",
            "请填写您的姓名（1-80 字符）",
          )
        }
        if phone == "" && email == "" {
          raise @plugin_kit.BadRequest(
            "VALIDATION_ERROR",
            "请至少填写手机号或邮箱中的一项",
          )
        }
        if email != "" && !is_valid_email(email) {
          raise @plugin_kit.BadRequest("VALIDATION_ERROR", "邮箱格式不正确")
        }

        let mut saved_resume : UploadedFileRecord? = None
        if resume_part is Some(part) {
          let fname = part.filename.unwrap_or("")
          if fname != "" || part.data.length() > 0 {
            saved_resume = Some(
              self.store.save_resume_bytes(fname, part.content_type, part.data),
            )
          }
        }

        let candidate = self.store.create_candidate(
          job.id,
          name,
          phone~,
          email~,
          expected_salary~,
          source="portal",
          intro~,
          stage="new",
          resume_file_id=match saved_resume {
            Some(r) => Some(r.id)
            None => None
          },
          resume_file_name=match saved_resume {
            Some(r) => r.original_name
            None => ""
          },
          resume_file_size=match saved_resume {
            Some(r) => r.size
            None => 0
          },
          resume_mime_type=match saved_resume {
            Some(r) => r.mime_type
            None => ""
          },
          owner_id=job.owner_id,
          owner_name=job.owner_name,
          owner_avatar=job.owner_avatar,
          created_by=0,
        )

        let contact = if candidate.phone != "" && candidate.email != "" {
          "\{candidate.phone} / \{candidate.email}"
        } else if candidate.phone != "" {
          candidate.phone
        } else if candidate.email != "" {
          candidate.email
        } else {
          "-"
        }
        let salary_disp = if candidate.expected_salary != "" {
          candidate.expected_salary
        } else {
          "面议"
        }
        let resume_disp = if candidate.resume_file_name != "" {
          candidate.resume_file_name
        } else {
          "未上传附件"
        }
        let md = [
          "**【收到新简历投递】\{job.title}**",
          "- **投递编号**：\{candidate.application_code}",
          "- **候选人**：\{candidate.name}",
          "- **联系方式**：\{contact}",
          "- **期望薪资**：\{salary_disp}",
          "- **简历附件**：\{resume_disp}",
          "",
          build_open_candidate_card(
            candidate.id,
            "查看候选人与预览简历",
            app_id=self.config.app_id,
          ),
        ].join("\n")

        let _ = self.notify_user(job.owner_id, md)
        self.refresh_recruiting_badges(extra_user_ids=[job.owner_id])

        // Strictly sanitized public receipt (never leaks internal candidate.id / ownerId / resumeFileId)
        let res : Map[String, Json] = Map([])
        res["applicationCode"] = Json::string(candidate.application_code)
        res["jobSlug"] = Json::string(job.slug)
        res["jobTitle"] = Json::string(job.title)
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      drain_body(body_reader)
      send_err_code(
        conn,
        404,
        "NOT_FOUND",
        "Public endpoint not found: \{api_path}",
      )
    } catch {
      err => send_err(conn, @plugin_kit.to_api_fail(err))
    }
    return
  }

  // ---- 2. Internal endpoints (Bearer Token Required) ----
  try {
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let pending = self.store.count_pending_new_for_user(
        user.userid,
        user.is_admin,
      )
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["pendingNewCount"] = Json::number(pending.to_double())
      res["version"] = Json::string(APP_VERSION)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/departments
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "departments" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.list_contacts_departments(user.token)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports (Frontend SheetJS base64 .xlsx/.csv -> 60s one-time short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let date_str = @plugin_kit.format_date_utc(
        @plugin_kit.now_ms() + 8L * 3_600_000L,
      )
      let filename = json_str(
        body,
        "filename",
        "recruiting-report-\{date_str}.xlsx",
      )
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
      let fmt = if safe_name.to_lower().has_suffix(".csv") {
        "csv"
      } else {
        "xlsx"
      }
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/recruiting/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      res["count"] = Json::number(json_int(body, "count", 0).to_double())
      res["format"] = Json::string(fmt)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/downloads/sign (Authenticated 60s one-time signed URL for resume files)
    if segs.length() == 3 &&
      segs[1] == "downloads" &&
      segs[2] == "sign" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let file_id = json_str(body, "fileId", "").trim().to_owned()
      if file_id == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请提供有效的简历文件 ID")
      }
      let record = match self.store.get_uploaded_file_record(file_id) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("简历文件不存在")
      }
      match self.store.get_candidate_by_resume_file_id(record.id) {
        Some(access) =>
          if !can_access_candidate(
            user,
            access.candidate.owner_id,
            access.candidate.created_by,
            access.job_owner_id,
            access.job_interviewer_ids,
            access.interview_interviewer_ids,
          ) {
            raise @plugin_kit.Forbidden("无权访问该候选人的简历附件")
          }
        None =>
          if !user.is_admin {
            raise @plugin_kit.Forbidden("无权访问该文件")
          }
      }
      let full_path = match self.store.resolve_upload_path(record) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("简历文件路径无效")
      }
      let inline = json_bool(body, "inline", false) &&
        record.mime_type == "application/pdf"
      let token = self.downloads.create_file(
        record.original_name,
        full_path,
        mime=record.mime_type,
        inline~,
        ttl_ms=60_000L,
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/recruiting/api/downloads/\{token}")
      res["filename"] = Json::string(record.original_name)
      res["mimeType"] = Json::string(record.mime_type)
      res["expiresInSeconds"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/jobs
    if segs.length() == 2 && segs[1] == "jobs" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let status = query.get("status").unwrap_or("all")
          let department_name = query.get("department").unwrap_or("all")
          let keyword = query.get("keyword").unwrap_or("")
          let items = self.store.list_jobs(status~, department_name~, keyword~)
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(j => j.to_json()))
          res["total"] = Json::number(items.length().to_double())
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let job = self.store.create_job(body, user)
          let res : Map[String, Json] = Map([])
          res["job"] = job.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / PATCH / DELETE /api/jobs/:id
    if segs.length() == 3 && segs[1] == "jobs" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let job = match self.store.get_job_by_id(id) {
            Some(j) => j
            None => raise @plugin_kit.NotFound("职位不存在")
          }
          let res : Map[String, Json] = Map([])
          res["job"] = job.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          let existing = match self.store.get_job_by_id(id) {
            Some(j) => j
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("职位不存在")
            }
          }
          if !can_manage_job(user, existing) {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅招聘管理员或职位负责人可修改该职位")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let updated = match self.store.update_job(id, body) {
            Some(j) => j
            None => raise @plugin_kit.NotFound("职位不存在")
          }
          let res : Map[String, Json] = Map([])
          res["job"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let existing = match self.store.get_job_by_id(id) {
            Some(j) => j
            None => raise @plugin_kit.NotFound("职位不存在")
          }
          if !can_manage_job(user, existing) {
            raise @plugin_kit.Forbidden("仅招聘管理员或职位负责人可删除该职位")
          }
          let _ = self.store.delete_job(id)
          self.refresh_recruiting_badges(
            extra_user_ids=[existing.owner_id, user.userid],
          )
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / POST /api/candidates
    if segs.length() == 2 && segs[1] == "candidates" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let job_id = query.get("jobId").unwrap_or("all")
          let stage = query.get("stage").unwrap_or("all")
          let source = query.get("source").unwrap_or("all")
          let keyword = query.get("keyword").unwrap_or("")
          let (items, stage_counts) = self.store.list_candidates_for_user(
            user,
            job_id~,
            stage~,
            source~,
            keyword~,
          )
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(c => c.to_json()))
          res["stageCounts"] = stage_counts.to_json()
          res["total"] = Json::number(items.length().to_double())
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let ct = header_content_type(req.headers)
          let mut job_id = ""
          let mut name = ""
          let mut phone = ""
          let mut email = ""
          let mut expected_salary = ""
          let mut source = "direct"
          let mut intro = ""
          let mut stage = "new"
          let mut notes = ""
          let mut owner_id : Int32? = None
          let mut owner_name : String? = None
          let mut owner_avatar : String? = None
          let mut resume_part : @plugin_kit.MultipartPart? = None

          if ct.to_lower().contains("multipart/form-data") {
            let raw_body = @plugin_kit.read_body_bytes(
              body_reader,
              16 * 1024 * 1024,
            )
            let parts = @plugin_kit.parse_multipart(ct, raw_body)
            job_id = multipart_field_str(parts, "jobId")
            name = multipart_field_str(parts, "name")
            phone = multipart_field_str(parts, "phone")
            email = multipart_field_str(parts, "email")
            expected_salary = multipart_field_str(parts, "expectedSalary")
            let s = multipart_field_str(parts, "source")
            if s != "" {
              source = s
            }
            intro = multipart_field_str(parts, "intro")
            let st = multipart_field_str(parts, "stage")
            if st != "" {
              stage = st
            }
            notes = multipart_field_str(parts, "notes")
            resume_part = multipart_file_part(parts, ["resume", "file"])
          } else {
            let body = @plugin_kit.read_body_json_object(
              body_reader,
              512 * 1024,
            )
            job_id = json_str(body, "jobId", "").trim().to_owned()
            name = json_str(body, "name", "").trim().to_owned()
            phone = json_str(body, "phone", "").trim().to_owned()
            email = json_str(body, "email", "").trim().to_owned()
            expected_salary = json_str(body, "expectedSalary", "")
              .trim()
              .to_owned()
            source = json_str(body, "source", "direct")
            intro = json_str(body, "intro", "").trim().to_owned()
            stage = json_str(body, "stage", "new")
            notes = json_str(body, "notes", "").trim().to_owned()
            owner_id = json_opt_int(body, "ownerId")
            owner_name = json_opt_str(body, "ownerName")
            owner_avatar = json_opt_str(body, "ownerAvatar")
          }

          if job_id == "" {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请选择应聘职位")
          }
          if name == "" || name.length() > 80 {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写候选人姓名")
          }
          if !is_valid_source(source) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "渠道来源不合法")
          }
          if !is_valid_stage(stage) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "候选人阶段不合法")
          }

          let job = match self.store.get_job_by_id(job_id) {
            Some(j) => j
            None => raise @plugin_kit.NotFound("所选职位不存在")
          }

          let mut saved_resume : UploadedFileRecord? = None
          if resume_part is Some(part) {
            let fname = part.filename.unwrap_or("")
            if fname != "" || part.data.length() > 0 {
              saved_resume = Some(
                self.store.save_resume_bytes(
                  fname,
                  part.content_type,
                  part.data,
                ),
              )
            }
          }

          let eff_owner_id = match owner_id {
            Some(n) if n > 0 => n
            _ => if job.owner_id > 0 { job.owner_id } else { user.userid }
          }
          let eff_owner_name = match owner_name {
            Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
            _ =>
              if job.owner_name != "" {
                job.owner_name
              } else {
                user.nickname
              }
          }
          let eff_owner_avatar = match owner_avatar {
            Some(s) => s
            None =>
              if job.owner_avatar != "" {
                job.owner_avatar
              } else {
                user.avatar
              }
          }

          let candidate = self.store.create_candidate(
            job.id,
            name,
            phone~,
            email~,
            expected_salary~,
            source~,
            intro~,
            stage~,
            notes~,
            resume_file_id=match saved_resume {
              Some(r) => Some(r.id)
              None => None
            },
            resume_file_name=match saved_resume {
              Some(r) => r.original_name
              None => ""
            },
            resume_file_size=match saved_resume {
              Some(r) => r.size
              None => 0
            },
            resume_mime_type=match saved_resume {
              Some(r) => r.mime_type
              None => ""
            },
            owner_id=eff_owner_id,
            owner_name=eff_owner_name,
            owner_avatar=eff_owner_avatar,
            created_by=user.userid,
          )
          self.refresh_recruiting_badges(
            extra_user_ids=[candidate.owner_id, job.owner_id, user.userid],
          )
          let res : Map[String, Json] = Map([])
          res["candidate"] = candidate.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / PATCH / DELETE /api/candidates/:id
    if segs.length() == 3 && segs[1] == "candidates" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let detail = match self.store.get_candidate_detail(id) {
            Some(d) => d
            None => raise @plugin_kit.NotFound("候选人不存在")
          }
          if !can_access_candidate(
            user,
            detail.candidate.owner_id,
            detail.candidate.created_by,
            detail.job_owner_id,
            detail.job_interviewer_ids,
            detail.interview_interviewer_ids,
          ) {
            raise @plugin_kit.Forbidden("您无权查看该候选人资料")
          }
          let res : Map[String, Json] = Map([])
          res["candidate"] = detail.candidate.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          let detail = match self.store.get_candidate_detail(id) {
            Some(d) => d
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("候选人不存在")
            }
          }
          if !can_access_candidate(
            user,
            detail.candidate.owner_id,
            detail.candidate.created_by,
            detail.job_owner_id,
            detail.job_interviewer_ids,
            detail.interview_interviewer_ids,
          ) {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("您无权操作该候选人")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let updated = match self.store.update_candidate(id, body) {
            Some(c) => c
            None => raise @plugin_kit.NotFound("候选人不存在")
          }
          if updated.stage != detail.candidate.stage {
            self.refresh_recruiting_badges(
              extra_user_ids=[
                updated.owner_id,
                detail.job_owner_id,
                user.userid,
              ],
            )
          }
          let res : Map[String, Json] = Map([])
          res["candidate"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let detail = match self.store.get_candidate_detail(id) {
            Some(d) => d
            None => raise @plugin_kit.NotFound("候选人不存在")
          }
          if !user.is_admin &&
            detail.candidate.owner_id != user.userid &&
            detail.job_owner_id != user.userid {
            raise @plugin_kit.Forbidden("仅招聘管理员或负责人可删除候选人记录")
          }
          let _ = self.store.delete_candidate(id)
          self.refresh_recruiting_badges(
            extra_user_ids=[
              detail.candidate.owner_id,
              detail.job_owner_id,
              user.userid,
            ],
          )
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/candidates/:id/resume
    if segs.length() == 4 &&
      segs[1] == "candidates" &&
      segs[3] == "resume" &&
      req.meth == @http.Post {
      let id = segs[2]
      let detail = match self.store.get_candidate_detail(id) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("候选人不存在")
        }
      }
      if !can_access_candidate(
        user,
        detail.candidate.owner_id,
        detail.candidate.created_by,
        detail.job_owner_id,
        detail.job_interviewer_ids,
        detail.interview_interviewer_ids,
      ) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权上传该候选人简历")
      }
      let ct = header_content_type(req.headers)
      if !ct.to_lower().contains("multipart/form-data") {
        drain_body(body_reader)
        raise @plugin_kit.BadRequest(
          "INVALID_MULTIPART",
          "请使用 multipart/form-data 上传简历",
        )
      }
      let raw_body = @plugin_kit.read_body_bytes(body_reader, 16 * 1024 * 1024)
      let parts = @plugin_kit.parse_multipart(ct, raw_body)
      let file_part = match multipart_file_part(parts, ["resume", "file"]) {
        Some(p) => p
        None =>
          raise @plugin_kit.BadRequest("MISSING_FILE", "请选择要上传的简历文件")
      }
      let saved = self.store.save_resume_bytes(
        file_part.filename.unwrap_or(""),
        file_part.content_type,
        file_part.data,
        candidate_id=Some(id),
      )
      let updated = match
        self.store.update_candidate_resume(
          id,
          saved.id,
          saved.original_name,
          saved.size,
          saved.mime_type,
        ) {
        Some(c) => c
        None => raise @plugin_kit.NotFound("候选人不存在")
      }
      let res : Map[String, Json] = Map([])
      res["candidate"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/candidates/:id/interviews
    if segs.length() == 4 &&
      segs[1] == "candidates" &&
      segs[3] == "interviews" &&
      req.meth == @http.Post {
      let candidate_id = segs[2]
      let detail = match self.store.get_candidate_detail(candidate_id) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("候选人不存在")
        }
      }
      if !can_access_candidate(
        user,
        detail.candidate.owner_id,
        detail.candidate.created_by,
        detail.job_owner_id,
        detail.job_interviewer_ids,
        detail.interview_interviewer_ids,
      ) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权为该候选人安排面试")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let round_name = json_str(body, "roundName", "").trim().to_owned()
      let scheduled_at = json_str(body, "scheduledAt", "").trim().to_owned()
      if round_name == "" {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写面试轮次")
      }
      if scheduled_at == "" {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请选择面试时间")
      }
      let location_or_link = json_str(body, "locationOrLink", "")
      let notes = json_str(body, "notes", "")

      let mut interviewers = match body.get("interviewers") {
        Some(arr) => parse_user_lite_from_json(arr)
        None => []
      }
      if interviewers.is_empty() {
        let raw_ids : Array[Int32] = match body.get("interviewerIds") {
          Some(Array(items)) => {
            let ids : Array[Int32] = []
            for it in items {
              if it is Number(n, ..) {
                let v = n.to_int()
                if v > 0 {
                  ids.push(v)
                }
              }
            }
            ids
          }
          _ => []
        }
        if !raw_ids.is_empty() {
          interviewers = self.resolve_users(raw_ids, user.token)
        }
      }
      if interviewers.is_empty() {
        interviewers = [
          {
            userid: user.userid,
            nickname: user.nickname,
            email: user.email,
            avatar: user.avatar,
          },
        ]
      }

      let interview = self.store.create_interview(
        candidate_id,
        round_name,
        scheduled_at,
        location_or_link,
        interviewers,
        notes,
        user,
      )

      // Notify all interviewers via DooTask bot card with .open-micro-app deep link
      let loc_disp = if interview.location_or_link != "" {
        interview.location_or_link
      } else {
        "待补充"
      }
      let lines : Array[String] = [
        "**【面试安排通知】\{detail.candidate.name} · \{interview.round_name}**",
        "- **应聘职位**：\{detail.candidate.job_title}",
        "- **面试时间**：\{interview.scheduled_at}",
        "- **面试地点 / 会议链接**：\{loc_disp}",
        "- **安排人**：\{user.nickname}",
      ]
      if interview.notes != "" {
        lines.push("- **备注**：\{interview.notes}")
      }
      lines.push("")
      lines.push(
        build_open_candidate_card(
          candidate_id,
          "打开候选人抽屉查看简历与填写面评",
          app_id=self.config.app_id,
        ),
      )
      let md = lines.join("\n")

      let extra_badge_ids : Array[Int32] = [
        detail.candidate.owner_id,
        detail.job_owner_id,
      ]
      for iv in interviewers {
        if iv.userid > 0 {
          let _ = self.notify_user(
            iv.userid,
            md,
            operator_token=Some(user.token),
          )
          extra_badge_ids.push(iv.userid)
        }
      }

      // Optional server-side DooTask task creation when projectId is supplied
      if json_opt_int(body, "projectId") is Some(project_id) &&
        project_id > 0 &&
        user.token != "" {
        let client = @server.DooTaskClient::new(
          user.token,
          server=self.config.dootask_server,
          appid=self.config.app_id,
          secret=self.config.app_secret,
          user_cache_ttl_ms=0L,
        )
        try {
          let _ = @plugin_kit.create_task(
            client,
            project_id,
            "【面试】\{detail.candidate.name} - \{detail.candidate.job_title}（\{interview.round_name}）",
            content="面试时间：\{interview.scheduled_at}\n地点/链接：\{loc_disp}",
            owner=interviewers.map(u => u.userid),
          )
        } catch {
          _ => ()
        }
      }

      self.refresh_recruiting_badges(extra_user_ids=extra_badge_ids)
      let updated = self.store.get_candidate_detail(candidate_id)
      let res : Map[String, Json] = Map([])
      res["interview"] = interview.to_json()
      res["candidate"] = match updated {
        Some(d) => d.candidate.to_json()
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // PATCH /api/interviews/:id
    if segs.length() == 3 && segs[1] == "interviews" && req.meth == @http.Patch {
      let interview_id = segs[2]
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let updated = match self.store.update_interview(interview_id, body) {
        Some(iv) => iv
        None => raise @plugin_kit.NotFound("面试记录不存在")
      }
      let res : Map[String, Json] = Map([])
      res["interview"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/candidates/:id/evaluations
    if segs.length() == 4 &&
      segs[1] == "candidates" &&
      segs[3] == "evaluations" &&
      req.meth == @http.Post {
      let candidate_id = segs[2]
      let detail = match self.store.get_candidate_detail(candidate_id) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("候选人不存在")
        }
      }
      if !can_access_candidate(
        user,
        detail.candidate.owner_id,
        detail.candidate.created_by,
        detail.job_owner_id,
        detail.job_interviewer_ids,
        detail.interview_interviewer_ids,
      ) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权为该候选人提交面评")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let interview_id = match body.get("interviewId") {
        Some(String(s)) if s.trim().to_owned() != "" =>
          Some(s.trim().to_owned())
        _ => None
      }
      let score_skill = json_int(body, "scoreSkill", 0)
      let score_communication = json_int(body, "scoreCommunication", 0)
      let score_culture = json_int(body, "scoreCulture", 0)
      let recommendation = json_str(body, "recommendation", "")
      let comment = json_str(body, "comment", "")

      let evaluation = self.store.create_evaluation(
        candidate_id,
        interview_id,
        score_skill,
        score_communication,
        score_culture,
        recommendation,
        comment,
        user,
      )

      // Notify job owner when reviewer is different
      if detail.job_owner_id > 0 && detail.job_owner_id != user.userid {
        let lines : Array[String] = [
          "**【收到新面试评价】\{detail.candidate.name}（\{detail.candidate.job_title}）**",
          "- **面试官**：\{user.nickname}",
          "- **综合评分**：\{evaluation.avg_score} / 5（专业 \{evaluation.score_skill} · 沟通 \{evaluation.score_communication} · 匹配 \{evaluation.score_culture}）",
          "- **推荐结论**：\{recommendation_label_zh(evaluation.recommendation)}",
        ]
        if evaluation.comment != "" {
          let short_comment = if evaluation.comment.length() > 140 {
            evaluation.comment[:140].to_owned()
          } else {
            evaluation.comment
          }
          lines.push("- **面评纪要**：\{short_comment}")
        }
        lines.push("")
        lines.push(
          build_open_candidate_card(
            candidate_id,
            "查看完整面评并推进流程",
            app_id=self.config.app_id,
          ),
        )
        let _ = self.notify_user(
          detail.job_owner_id,
          lines.join("\n"),
          operator_token=Some(user.token),
        )
      }

      self.refresh_recruiting_badges(
        extra_user_ids=[detail.job_owner_id, detail.candidate.owner_id],
      )
      let updated = self.store.get_candidate_detail(candidate_id)
      let res : Map[String, Json] = Map([])
      res["evaluation"] = evaluation.to_json()
      res["candidate"] = match updated {
        Some(d) => d.candidate.to_json()
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (联邦搜索协议 1.5 节)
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

      let entries : Array[Json] = []
      let mut has_more = false
      let mut next_cursor : Json = Json::null()

      if raw_term != "" {
        let kw = raw_term.to_lower()
        let hits : Array[UnifiedSearchHit] = []

        // 1. Search jobs (all authenticated internal users can browse internal positions)
        let all_jobs = self.store.list_jobs()
        for job in all_jobs {
          let title_l = job.title.to_lower()
          let meta_l = "\{job.department_name} \{job.location} \{job.salary_range} \{job.slug} \{job.owner_name} \{job_status_label_zh(job.status)} \{job_status_label_en(job.status)} \{employment_type_label_zh(job.employment_type)} \{employment_type_label_en(job.employment_type)}".to_lower()
          let desc_l = job.description_md.to_lower()
          let score = if title_l == kw {
            100
          } else if title_l.has_prefix(kw) {
            85
          } else if title_l.contains(kw) {
            70
          } else if meta_l.contains(kw) {
            45
          } else if desc_l.contains(kw) {
            25
          } else {
            0
          }
          if score == 0 {
            continue
          }

          let desc_parts : Array[String] = []
          if job.department_name != "" {
            desc_parts.push(job.department_name)
          }
          if job.location != "" {
            desc_parts.push(job.location)
          }
          if job.salary_range != "" {
            desc_parts.push(job.salary_range)
          }
          let jd_summary = summarize_markdown(job.description_md, max_len=80)
          if jd_summary != "" {
            desc_parts.push(jd_summary)
          }

          let tags : Array[Json] = []
          tags.push(make_search_tag(if is_en { "Job" } else { "职位" }, "info"))
          tags.push(
            make_search_tag(
              if is_en {
                job_status_label_en(job.status)
              } else {
                job_status_label_zh(job.status)
              },
              job_status_tone(job.status),
            ),
          )
          if job.department_name != "" {
            tags.push(make_search_tag(job.department_name, "muted"))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("jobs")
          open_query["job_id"] = Json::string(job.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(job.id)
          entry["title"] = Json::string(job.title)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(job.updated_at)
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)

          hits.push({
            score,
            activity: job.updated_at,
            id: job.id,
            entry: Json::object(entry),
          })
        }

        // 2. Search candidates strictly within user's authorized visibility scope
        let (visible_candidates, _) = self.store.list_candidates_for_user(user)
        for cand in visible_candidates {
          let name_l = cand.name.to_lower()
          let code_l = cand.application_code.to_lower()
          let meta_l = "\{cand.job_title} \{cand.job_department_name} \{cand.email} \{cand.phone} \{cand.stage} \{stage_label_zh(cand.stage)} \{stage_label_en(cand.stage)} \{cand.source} \{source_label_zh(cand.source)} \{source_label_en(cand.source)}".to_lower()
          let body_l = "\{cand.intro} \{cand.notes}".to_lower()
          let score = if name_l == kw || code_l == kw {
            100
          } else if name_l.has_prefix(kw) || code_l.has_prefix(kw) {
            85
          } else if name_l.contains(kw) || code_l.contains(kw) {
            75
          } else if meta_l.contains(kw) {
            50
          } else if body_l.contains(kw) {
            25
          } else {
            0
          }
          if score == 0 {
            continue
          }

          let title = if cand.job_title != "" {
            "\{cand.name} · \{cand.job_title}"
          } else {
            cand.name
          }
          let desc_parts : Array[String] = []
          if cand.application_code != "" {
            desc_parts.push(cand.application_code)
          }
          if cand.job_department_name != "" {
            desc_parts.push(cand.job_department_name)
          }
          if cand.email != "" {
            desc_parts.push(cand.email)
          } else if cand.phone != "" {
            desc_parts.push(cand.phone)
          }
          let intro_summary = summarize_markdown(cand.intro, max_len=80)
          if intro_summary != "" {
            desc_parts.push(intro_summary)
          }

          let tags : Array[Json] = []
          tags.push(
            make_search_tag(if is_en { "Candidate" } else { "候选人" }, "info"),
          )
          tags.push(
            make_search_tag(
              if is_en {
                stage_label_en(cand.stage)
              } else {
                stage_label_zh(cand.stage)
              },
              stage_tone(cand.stage),
            ),
          )
          if cand.source != "" {
            tags.push(
              make_search_tag(
                if is_en {
                  source_label_en(cand.source)
                } else {
                  source_label_zh(cand.source)
                },
                "muted",
              ),
            )
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("candidates")
          open_query["candidate_id"] = Json::string(cand.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(cand.id)
          entry["title"] = Json::string(title)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(cand.updated_at)
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)

          hits.push({
            score,
            activity: cand.updated_at,
            id: cand.id,
            entry: Json::object(entry),
          })
        }

        hits.sort_by((a, b) => {
          let sc = b.score.compare(a.score)
          if sc != 0 {
            sc
          } else {
            let ac = b.activity.compare(a.activity)
            if ac != 0 {
              ac
            } else {
              a.id.compare(b.id)
            }
          }
        })

        let total = hits.length()
        let start = if offset < total { offset } else { total }
        let end_idx = if start + limit < total { start + limit } else { total }
        has_more = end_idx < total
        for i = start; i < end_idx; i = i + 1 {
          entries.push(hits[i].entry)
        }
        if has_more {
          next_cursor = Json::string(end_idx.to_string())
        }
      }

      let res : Map[String, Json] = Map([])
      res["entries"] = Json::array(entries)
      res["isPaginated"] = Json::boolean(has_more)
      res["cursor"] = next_cursor
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/analytics
    if segs.length() == 2 && segs[1] == "analytics" && req.meth == @http.Get {
      drain_body(body_reader)
      let analytics = self.store.get_analytics_for_user(user)
      @plugin_kit.send_json(conn, 200, analytics.to_json())
      return
    }

    // POST /api/analytics/export (Supports SheetJS base64 .xlsx passthrough AND server-side CSV compatibility)
    if segs.length() == 3 &&
      segs[1] == "analytics" &&
      segs[2] == "export" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(
        body_reader,
        max_bytes=20 * 1024 * 1024,
      )
      let date_str = @plugin_kit.format_date_utc(
        @plugin_kit.now_ms() + 8L * 3_600_000L,
      )
      let maybe_b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => Some(s)
        _ => json_opt_str(body, "content_base64")
      }
      if maybe_b64 is Some(b64) && b64 != "" {
        let filename = json_str(
          body,
          "filename",
          "recruiting-report-\{date_str}.xlsx",
        )
        let mime = json_str(
          body,
          "mime",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let token = self.downloads.create_base64(filename, b64, mime~)
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string("/apps/recruiting/api/downloads/\{token}")
        res["filename"] = Json::string(@plugin_kit.sanitize_filename(filename))
        res["count"] = Json::number(json_int(body, "count", 0).to_double())
        res["format"] = Json::string("xlsx")
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // Server-side CSV export (compatible with ?format=csv or OpenAPI CLI calls)
      let (candidates, _) = self.store.list_candidates_for_user(user)
      let csv = build_candidates_csv(candidates)
      let filename = "recruiting-report-\{date_str}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/recruiting/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["count"] = Json::number(candidates.length().to_double())
      res["format"] = Json::string("csv")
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
priv struct UnifiedSearchHit {
  score : Int
  activity : String
  id : String
  entry : Json
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(name)
  obj["tone"] = Json::string(tone)
  Json::object(obj)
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
/// Run the HTTP server forever on `srv`.
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
