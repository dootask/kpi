///|
/// Shared application state and HTTP router for the DooTask Forms MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut group_push_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut task_hook : ((Int32, String, String, Array[Int32]) -> (Int32, String))?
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
    notify_hook: None,
    group_push_hook: None,
    badge_hook: None,
    task_hook: None,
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
pub fn AppState::set_group_push_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.group_push_hook = hook
}

///|
pub fn AppState::set_badge_hook(
  self : AppState,
  hook : ((Int32, Int32) -> Unit)?,
) -> Unit {
  self.badge_hook = hook
}

///|
pub fn AppState::set_task_hook(
  self : AppState,
  hook : ((Int32, String, String, Array[Int32]) -> (Int32, String))?,
) -> Unit {
  self.task_hook = hook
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
  details? : Json,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(msg)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  if details is Some(d) {
    obj["details"] = d
  }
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
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为合法 JSON")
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
) -> String? {
  headers.get(@http.CaseInsensitiveString(name))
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
async fn AppState::try_resolve_user(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser? {
  match @plugin_kit.extract_bearer_token(headers) {
    None => None
    Some(_) => Some(self.authenticate_request(headers)) catch { _ => None }
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/forms/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/forms/api/") {
    return pathname[11:].to_owned()
  }
  pathname
}

///|
fn is_image_ext(ext : String) -> Bool {
  ext == ".jpg" ||
  ext == ".jpeg" ||
  ext == ".png" ||
  ext == ".webp" ||
  ext == ".gif"
}

///|
fn is_image_mime(mime : String) -> Bool {
  mime == "image/jpeg" ||
  mime == "image/png" ||
  mime == "image/webp" ||
  mime == "image/gif"
}

///|
async fn AppState::save_uploaded_part(
  self : AppState,
  file_part : @plugin_kit.MultipartPart,
  kind : String,
  form_id~ : String? = None,
  field_id~ : String? = None,
  max_size_mb~ : Int32? = None,
  allowed_extensions~ : Array[String]? = None,
) -> UploadedFileRecord raise @plugin_kit.ApiFail {
  let raw_name = file_part.filename.unwrap_or("unnamed")
  let clipped_name = if raw_name.length() > 200 {
    raw_name[:200].to_owned()
  } else {
    raw_name
  }
  if file_part.data.is_empty() {
    raise @plugin_kit.BadRequest("UPLOAD_ERROR", "文件内容为空")
  }
  let default_max_mb : Int32 = if kind == "image" { 10 } else { 20 }
  let hard_cap_mb : Int32 = if kind == "image" { 20 } else { 50 }
  let req_mb = max_size_mb.unwrap_or(default_max_mb)
  let eff_mb = if req_mb < 1 {
    1
  } else if req_mb > hard_cap_mb {
    hard_cap_mb
  } else {
    req_mb
  }
  let max_bytes = eff_mb * 1024 * 1024
  let allowed_exts : Array[String] = if kind == "image" {
    [".jpg", ".jpeg", ".png", ".webp", ".gif"]
  } else {
    allowed_extensions.unwrap_or([])
  }

  let validated = match
    @plugin_kit.validate_upload(
      clipped_name,
      file_part.content_type,
      file_part.data,
      allowed_exts~,
      max_bytes~,
    ) {
    Ok(v) => v
    Err(e) => raise e
  }

  if kind == "image" &&
    !is_image_ext(validated.ext) &&
    !is_image_mime(validated.content_type) {
    raise @plugin_kit.BadRequest(
      "UPLOAD_ERROR",
      "仅支持 JPG / PNG / WebP / GIF 格式图片",
    )
  }

  let rand_hex = @plugin_kit.random_hex(10)
  let id = "upl_\{rand_hex}"
  let safe_ext = if validated.ext != "" {
    validated.ext
  } else if kind == "image" {
    ".png"
  } else {
    ".bin"
  }
  let stored_name = "\{id}\{safe_ext}"
  @fs.mkdir(
    self.config.uploads_dir,
    permission=0o755,
    recursive=true,
    allow_exist=true,
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to create uploads dir: \{@debug.to_string(e)}",
      )
  }
  let dest_path = "\{self.config.uploads_dir}/\{stored_name}"
  @fs.write_file(dest_path, file_part.data) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to write uploaded file: \{@debug.to_string(e)}",
      )
  }

  let rec : UploadedFileRecord = {
    id,
    form_id,
    field_id,
    kind,
    original_name: validated.filename,
    stored_name,
    mime_type: validated.content_type,
    size: validated.size,
    created_at: @plugin_kit.now_iso(),
  }
  self.store.save_uploaded_file_record(rec)
  rec
}

///|
async fn AppState::run_submission_automations(
  self : AppState,
  form : FormDTO,
  resp : FormResponseDTO,
  answers : Map[String, Json],
  display_submitter : String,
  total_responses : Int32,
  operator_token : String?,
) -> FormResponseDTO {
  let mut final_resp = resp

  // Automation 1: Auto-create DooTask task in target project
  if form.settings.auto_create_task_enabled &&
    form.settings.target_project_id is Some(proj_id) &&
    proj_id > 0 {
    let task_name = render_task_title_template(
      form.settings.task_title_template,
      form.title,
      display_submitter,
      final_resp.receipt_code.unwrap_or(""),
      answers,
      form.fields,
    )
    let qa_parts : Array[String] = []
    for f in form.fields {
      if f.ftype == "section" || f.ftype == "page_break" {
        continue
      }
      let txt = format_answer_text(f, answers.get(f.id))
      qa_parts.push(format_qa_html(f.title, txt))
    }
    let task_content =
      "<p><strong>来源表单：</strong>\{escape_html(form.title)}</p>" +
      "<p><strong>回执编号：</strong>\{escape_html(final_resp.receipt_code.unwrap_or(""))}</p>" +
      "<p><strong>提交人：</strong>\{escape_html(display_submitter)}</p><hr/>" +
      qa_parts.join("")

    if self.create_automated_submission_task(
        proj_id,
        task_name,
        task_content,
        owner_ids=form.settings.task_owner_ids,
        operator_token~,
      )
      is Some((tid, tname)) {
      if (self.store.link_response_task(
          form.id,
          final_resp.id,
          tid,
          proj_id,
          tname,
        ) catch {
          _ => None
        })
        is Some(linked) {
        final_resp = linked
      }
    }
  }

  // Build up to 4 summary lines
  let summary_lines : Array[String] = []
  let mut count = 0
  for f in form.fields {
    if f.ftype == "section" || f.ftype == "page_break" {
      continue
    }
    if count >= 4 {
      break
    }
    count += 1
    let txt = format_answer_text(f, answers.get(f.id))
    if txt != "" {
      summary_lines.push("- **\{f.title}**：\{txt}")
    }
  }
  let summary_text = summary_lines.join("\n")

  // Automation 2: Auto-push Markdown card to target group
  if form.settings.auto_push_group_enabled &&
    form.settings.target_dialog_id is Some(dlg_id) &&
    dlg_id > 0 {
    let _ = self.push_group_submission_card(
      dlg_id,
      form.id,
      final_resp.id,
      form.title,
      display_submitter,
      final_resp.receipt_code,
      final_resp.submitted_at,
      total_responses,
      summary_text,
      operator_token~,
    )
  }

  // Automation 3: Notify subscribers + update unread badges
  if !form.settings.notify_user_ids.is_empty() {
    self.send_submission_notifications(
      form.id,
      final_resp.id,
      form.settings.notify_user_ids,
      form.title,
      display_submitter,
      final_resp.receipt_code,
      final_resp.submitted_at,
      total_responses,
      summary_text,
      operator_token~,
    )
  }

  final_resp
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

  // Non-API routes -> static file server with SPA fallback (missing /assets/* returns 404)
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/forms",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/forms",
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

  // ==========================================================
  // 1. Public unauthenticated endpoints
  // ==========================================================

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

  // GET / HEAD /api/downloads/:token (60s one-time download short link; second GET -> 404)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // GET / HEAD /api/uploads/:id (uploaded image thumbnails / files)
  if segs.length() == 3 &&
    segs[1] == "uploads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let id = segs[2]
    let is_head = req.meth == @http.Head
    try {
      let rec = match self.store.get_uploaded_file_record(id) {
        Some(r) => r
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "文件不存在")
          return
        }
      }
      let safe_stored = @plugin_kit.sanitize_filename(rec.stored_name, fallback="")
      if safe_stored == "" {
        send_err_code(conn, 404, "NOT_FOUND", "文件不存在")
        return
      }
      let full_path = "\{self.config.uploads_dir}/\{safe_stored}"
      let file_data = @fs.read_file(full_path) catch {
        _ => {
          send_err_code(conn, 404, "NOT_FOUND", "文件内容不存在")
          return
        }
      }
      let bytes = file_data.binary()
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
      extra[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=86400"
      let inline_safe = rec.kind == "image" &&
        @plugin_kit.is_safe_inline_mime(rec.mime_type)
      if inline_safe {
        extra[@http.CaseInsensitiveString("Content-Disposition")] =
          @plugin_kit.content_disposition_header("inline", rec.original_name)
        extra[@http.CaseInsensitiveString("Content-Security-Policy")] =
          "default-src 'none'; sandbox"
      } else {
        extra[@http.CaseInsensitiveString("Content-Disposition")] =
          @plugin_kit.content_disposition_header("attachment", rec.original_name)
      }
      @plugin_kit.send_bytes(
        conn,
        200,
        bytes,
        content_type=rec.mime_type,
        extra_headers=extra,
        is_head~,
      )
    } catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // Public form endpoints: /api/public/:token*
  if segs.length() >= 3 && segs[1] == "public" {
    let share_token = segs[2]
    try {
      // GET /api/public/:token
      if segs.length() == 3 && req.meth == @http.Get {
        drain_body(body_reader)
        let form = match self.store.get_form_by_share_token(share_token) {
          Some(f) => f
          None => {
            send_err_code(conn, 404, "NOT_FOUND", "表单不存在或链接已失效")
            return
          }
        }
        let requires_pwd = form.settings.access_mode == "password" &&
          form.settings.access_password != ""
        if requires_pwd {
          match header_val(req.headers, "x-form-password") {
            None => {
              let res : Map[String, Json] = Map([])
              res["form"] = form.to_public_json(password_unlocked=false)
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            Some(pwd) =>
              if !@plugin_kit.constant_time_eq_str(
                  pwd,
                  form.settings.access_password,
                ) {
                send_err_code(conn, 403, "INVALID_PASSWORD", "访问密码不正确")
              } else {
                let res : Map[String, Json] = Map([])
                res["form"] = form.to_public_json(password_unlocked=true)
                @plugin_kit.send_json(conn, 200, Json::object(res))
              }
          }
          return
        }
        let res : Map[String, Json] = Map([])
        res["form"] = form.to_public_json(password_unlocked=true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/public/:token/receipt/:code
      if segs.length() == 5 && segs[3] == "receipt" && req.meth == @http.Get {
        drain_body(body_reader)
        let code = segs[4]
        let form = match self.store.get_form_by_share_token(share_token) {
          Some(f) => f
          None => {
            send_err_code(conn, 404, "NOT_FOUND", "表单不存在或链接已失效")
            return
          }
        }
        match self.store.get_response_by_receipt_code(form.id, code) {
          None =>
            send_err_code(conn, 404, "NOT_FOUND", "未找到对应的回执记录")
          Some(resp) => {
            let rec : Map[String, Json] = Map([])
            rec["receiptCode"] = Json::string(resp.receipt_code.unwrap_or(code))
            rec["formId"] = Json::string(form.id)
            rec["formTitle"] = Json::string(form.title)
            rec["submitterName"] = Json::string(resp.submitter_name)
            rec["submittedAt"] = Json::string(resp.submitted_at)
            rec["linkedTaskId"] = match resp.linked_task_id {
              Some(tid) => Json::number(tid.to_double())
              None => Json::null()
            }
            let res : Map[String, Json] = Map([])
            res["receipt"] = Json::object(rec)
            @plugin_kit.send_json(conn, 200, Json::object(res))
          }
        }
        return
      }

      // POST /api/public/:token/submit
      if segs.length() == 4 && segs[3] == "submit" && req.meth == @http.Post {
        let form = match self.store.get_form_by_share_token(share_token) {
          Some(f) => f
          None => {
            drain_body(body_reader)
            send_err_code(conn, 404, "NOT_FOUND", "表单不存在或链接已失效")
            return
          }
        }
        let body = @plugin_kit.read_body_json_object(body_reader, 4 * 1024 * 1024)
        if form.status != "published" {
          send_err_code(
            conn,
            400,
            "FORM_NOT_ACCEPTING",
            "该表单当前未开放收集",
          )
          return
        }
        if form.settings.max_responses is Some(max_r) &&
          form.response_count >= max_r {
          send_err_code(conn, 400, "QUOTA_REACHED", "该表单已达到收集份数上限")
          return
        }
        if form.settings.deadline_at is Some(dl) &&
          is_deadline_passed(dl, @plugin_kit.now_ms()) {
          send_err_code(conn, 400, "DEADLINE_PASSED", "该表单已超过截止时间")
          return
        }

        let answers = match body.get("answers") {
          Some(Object(m)) => m
          _ => {
            send_err_code(
              conn,
              400,
              "BAD_REQUEST",
              "缺少有效的提交内容 answers",
            )
            return
          }
        }

        let resolved_user = self.try_resolve_user(req.headers)
        if form.settings.access_mode == "internal" {
          if resolved_user is None {
            send_err_code(
              conn,
              401,
              "INTERNAL_ONLY",
              "此表单仅限工作区内部成员填写，请在工作台内打开",
            )
            return
          }
        } else if form.settings.access_mode == "password" &&
          form.settings.access_password != "" {
          let pwd = json_str(body, "password", "")
          if !@plugin_kit.constant_time_eq_str(
              pwd,
              form.settings.access_password,
            ) {
            send_err_code(conn, 403, "INVALID_PASSWORD", "访问密码不正确")
            return
          }
        }

        let fingerprint : String? = match json_opt_str(body, "clientFingerprint") {
          Some(s) => {
            let t = s.trim().to_owned()
            if t == "" {
              None
            } else if t.length() > 128 {
              Some(t[:128].to_owned())
            } else {
              Some(t)
            }
          }
          None => None
        }
        let resolved_uid : Int32? = match resolved_user {
          Some(u) => Some(u.userid)
          None => None
        }

        if form.settings.limit_one_per_user &&
          self.store.has_submitted_before(
            form.id,
            submitter_id=resolved_uid,
            client_fingerprint=fingerprint,
          ) {
          send_err_code(
            conn,
            400,
            "DUPLICATE_SUBMISSION",
            "该表单限每人/每浏览器填写一次，您已提交过",
          )
          return
        }

        let validation = validate_submission_answers(form.fields, answers)
        if !validation.valid {
          send_err_code(
            conn,
            400,
            "VALIDATION_ERROR",
            "部分题目填写有误，请检查后重试",
            details=errors_to_json(validation.errors),
          )
          return
        }

        let is_anonymous = form.settings.access_mode == "internal" &&
          form.settings.anonymous
        let submitter_name = if is_anonymous {
          "匿名成员"
        } else {
          match resolved_user {
            Some(u) if u.nickname != "" => u.nickname
            _ => {
              let guest = json_str(body, "submitterName", "").trim().to_owned()
              if guest != "" { guest } else { "外部访客" }
            }
          }
        }
        let submitter_avatar = match resolved_user {
          Some(u) => u.avatar
          None => ""
        }

        match
          self.store.create_response_transactional(
            form,
            validation.sanitized_answers,
            submitter_id=resolved_uid,
            submitter_name~,
            submitter_avatar~,
            is_anonymous~,
            client_fingerprint=fingerprint,
          ) {
          QuotaReached(msg) => {
            send_err_code(conn, 400, "QUOTA_REACHED", msg)
            return
          }
          OptionQuotaFull(msg, errs) => {
            send_err_code(
              conn,
              400,
              "VALIDATION_ERROR",
              msg,
              details=errors_to_json(errs),
            )
            return
          }
          Created(created_resp, total_responses) => {
            let op_token = @plugin_kit.extract_bearer_token(req.headers)
            let final_resp = self.run_submission_automations(
              form,
              created_resp,
              validation.sanitized_answers,
              submitter_name,
              total_responses,
              op_token,
            )
            let res : Map[String, Json] = Map([])
            res["response"] = final_resp.to_json()
            res["receiptCode"] = match final_resp.receipt_code {
              Some(rc) => Json::string(rc)
              None => Json::null()
            }
            res["linkedTaskId"] = match final_resp.linked_task_id {
              Some(tid) => Json::number(tid.to_double())
              None => Json::null()
            }
            res["successMessage"] = Json::string(
              if form.settings.success_message != "" {
                form.settings.success_message
              } else {
                "提交成功，感谢您的参与！"
              },
            )
            @plugin_kit.send_json(conn, 201, Json::object(res))
            return
          }
        }
      }

      // POST /api/public/:token/upload
      if segs.length() == 4 && segs[3] == "upload" && req.meth == @http.Post {
        let form = match self.store.get_form_by_share_token(share_token) {
          Some(f) => f
          None => {
            drain_body(body_reader)
            send_err_code(conn, 404, "NOT_FOUND", "表单不存在或链接已失效")
            return
          }
        }
        if form.status != "published" {
          drain_body(body_reader)
          send_err_code(
            conn,
            400,
            "FORM_NOT_ACCEPTING",
            "该表单当前未开放收集",
          )
          return
        }
        if form.settings.max_responses is Some(max_r) &&
          form.response_count >= max_r {
          drain_body(body_reader)
          send_err_code(conn, 400, "QUOTA_REACHED", "该表单已达到收集份数上限")
          return
        }
        if form.settings.deadline_at is Some(dl) &&
          is_deadline_passed(dl, @plugin_kit.now_ms()) {
          drain_body(body_reader)
          send_err_code(conn, 400, "DEADLINE_PASSED", "该表单已超过截止时间")
          return
        }
        if form.settings.access_mode == "internal" {
          if self.try_resolve_user(req.headers) is None {
            drain_body(body_reader)
            send_err_code(
              conn,
              401,
              "INTERNAL_ONLY",
              "此表单仅限工作区内部成员填写",
            )
            return
          }
        } else if form.settings.access_mode == "password" &&
          form.settings.access_password != "" {
          let pwd = header_val(req.headers, "x-form-password").unwrap_or("")
          if !@plugin_kit.constant_time_eq_str(
              pwd,
              form.settings.access_password,
            ) {
            drain_body(body_reader)
            send_err_code(
              conn,
              403,
              "INVALID_PASSWORD",
              "访问密码不正确，无法上传文件",
            )
            return
          }
        }

        let ct = header_val(req.headers, "content-type").unwrap_or("")
        let raw_body = @plugin_kit.read_body_bytes(
          body_reader,
          32 * 1024 * 1024,
        )
        let parts = @plugin_kit.parse_multipart(ct, raw_body)
        let mut file_part : @plugin_kit.MultipartPart? = None
        let mut field_id = ""
        for p in parts {
          if p.name == "file" && p.filename is Some(_) {
            file_part = Some(p)
          } else if p.name == "fieldId" {
            field_id = (@utf8.decode(p.data) catch { _ => "" })
              .trim()
              .to_owned()
          }
        }
        let fp = match file_part {
          Some(p) => p
          None => {
            send_err_code(conn, 400, "BAD_REQUEST", "缺少上传文件 file")
            return
          }
        }
        if field_id == "" {
          send_err_code(conn, 400, "BAD_REQUEST", "缺少目标题目 fieldId")
          return
        }
        let mut target_field : FormField? = None
        for f in form.fields {
          if f.id == field_id {
            target_field = Some(f)
            break
          }
        }
        let field = match target_field {
          Some(f) if f.ftype == "image" || f.ftype == "file" => f
          _ => {
            send_err_code(
              conn,
              400,
              "INVALID_UPLOAD_FIELD",
              "目标题目不支持文件上传",
            )
            return
          }
        }

        let saved = self.save_uploaded_part(
          fp,
          field.ftype,
          form_id=Some(form.id),
          field_id=Some(field.id),
          max_size_mb=field.max_file_size_mb,
          allowed_extensions=field.allowed_extensions,
        )
        let res : Map[String, Json] = Map([])
        res["file"] = saved.to_ref_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }
    } catch {
      e => {
        send_err(conn, @plugin_kit.to_api_fail(e))
        return
      }
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found")
    return
  }

  // ==========================================================
  // 2. Authenticated internal APIs (strict Bearer token -> 401)
  // ==========================================================
  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }
  let op_token : String? = if user.token != "" { Some(user.token) } else { None }

  try {
    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      self.store.clear_user_unread_count(user.userid) catch { _ => () }
      self.sync_user_badge(user.userid, 0)
      let bot = self.store.get_bot_config() catch {
        _ => { userid: None, token: None, name: DEFAULT_BOT_NAME }
      }
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["botReady"] = Json::boolean(bot.token is Some(_))
      res["botName"] = Json::string(bot.name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/unified-search?term=&limit=&cursor= (Federated Search Protocol 1.5)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = {
        let t = query.get("term").unwrap_or("").trim().to_owned()
        if t != "" {
          t
        } else {
          query.get("q").unwrap_or("").trim().to_owned()
        }
      }
      let limit = parse_limit_param(query.get("limit"))
      let offset = parse_cursor_param(query.get("cursor"))
      let lang_header = header_val(req.headers, "accept-language")
        .unwrap_or("zh")
        .trim()
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let (entries, is_paginated, next_cursor) = self.store.unified_search(
        user,
        raw_term,
        limit,
        offset,
        is_en~,
      )
      let res : Map[String, Json] = Map([])
      res["entries"] = Json::array(entries)
      res["isPaginated"] = Json::boolean(is_paginated)
      res["cursor"] = match next_cursor {
        Some(c) => Json::string(c)
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/users/resolve
    if segs.length() == 3 &&
      segs[1] == "users" &&
      segs[2] == "resolve" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let ids = match body.get("userIds") {
        Some(v) => json_positive_int_array(v)
        None => []
      }
      let users = self.resolve_users(ids, op_token)
      let res : Map[String, Json] = Map([])
      res["users"] = Json::object(users)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/templates
    if segs.length() == 2 && segs[1] == "templates" && req.meth == @http.Get {
      drain_body(body_reader)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(builtin_templates().map(t => t.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/projects
    if segs.length() == 2 && segs[1] == "projects" && req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.list_dootask_projects(op_token)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dialogs
    if segs.length() == 2 && segs[1] == "dialogs" && req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.list_dootask_dialogs(op_token)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/uploads (authenticated multipart upload)
    if segs.length() == 2 && segs[1] == "uploads" && req.meth == @http.Post {
      let ct = header_val(req.headers, "content-type").unwrap_or("")
      let raw_body = @plugin_kit.read_body_bytes(
        body_reader,
        32 * 1024 * 1024,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw_body)
      let mut file_part : @plugin_kit.MultipartPart? = None
      let mut kind = "file"
      let mut form_id : String? = None
      let mut field_id : String? = None
      let mut max_size_mb : Int32? = None
      for p in parts {
        if p.name == "file" && p.filename is Some(_) {
          file_part = Some(p)
        } else if p.name == "kind" {
          let k = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
          if k == "image" {
            kind = "image"
          }
        } else if p.name == "formId" {
          let v = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
          if v != "" {
            form_id = Some(v)
          }
        } else if p.name == "fieldId" {
          let v = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
          if v != "" {
            field_id = Some(v)
          }
        } else if p.name == "maxSizeMb" {
          let v = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
          let n = @string.parse_int(v) catch { _ => 0 }
          if n > 0 {
            max_size_mb = Some(n)
          }
        }
      }
      let fp = match file_part {
        Some(p) => p
        None =>
          raise @plugin_kit.BadRequest("BAD_REQUEST", "缺少上传文件 file")
      }
      let saved = self.save_uploaded_part(
        fp,
        kind,
        form_id~,
        field_id~,
        max_size_mb~,
      )
      let res : Map[String, Json] = Map([])
      res["file"] = saved.to_ref_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/exports (Frontend SheetJS base64 .xlsx -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "forms_responses.xlsx")
      let b64 = match json_opt_str(body, "contentBase64") {
        Some(s) => s
        None =>
          match json_opt_str(body, "content_base64") {
            Some(s) => s
            None =>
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
      let url = "/apps/forms/api/downloads/\{token}"
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string(url)
      res["downloadUrl"] = Json::string(url)
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      res["expiresIn"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/downloads/sign (60s one-time download link for attachment or CSV export)
    if segs.length() == 3 &&
      segs[1] == "downloads" &&
      segs[2] == "sign" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      if json_opt_str(body, "exportFormId") is Some(raw_fid) &&
        raw_fid.trim().to_owned() != "" {
        let fid = raw_fid.trim().to_owned()
        let (filename, csv) = match self.store.export_responses_csv(fid) {
          Some(x) => x
          None => raise @plugin_kit.NotFound("表单不存在")
        }
        let token = self.downloads.create_bytes(
          filename,
          @utf8.encode(csv),
          mime="text/csv; charset=utf-8",
        )
        let url = "/apps/forms/api/downloads/\{token}"
        let res : Map[String, Json] = Map([])
        res["downloadUrl"] = Json::string(url)
        res["url"] = Json::string(url)
        res["token"] = Json::string(token)
        res["filename"] = Json::string(filename)
        res["expiresIn"] = Json::number(60.0)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      let file_id = json_str(body, "fileId", "").trim().to_owned()
      if file_id == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "缺少 fileId 或 exportFormId")
      }
      let rec = match self.store.get_uploaded_file_record(file_id) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("文件不存在")
      }
      let safe_stored = @plugin_kit.sanitize_filename(rec.stored_name, fallback="")
      let full_path = "\{self.config.uploads_dir}/\{safe_stored}"
      let token = self.downloads.create_file(
        rec.original_name,
        full_path,
        mime=rec.mime_type,
      )
      let url = "/apps/forms/api/downloads/\{token}"
      let res : Map[String, Json] = Map([])
      res["downloadUrl"] = Json::string(url)
      res["url"] = Json::string(url)
      res["token"] = Json::string(token)
      res["filename"] = Json::string(rec.original_name)
      res["expiresIn"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/forms
    if segs.length() == 2 && segs[1] == "forms" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let status = query.get("status").unwrap_or("")
          let keyword = query.get("keyword").unwrap_or("")
          let items = self.store.list_forms(status~, keyword~)
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(f => f.to_json()))
          res["total"] = Json::number(items.length().to_double())
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(
            body_reader,
            2 * 1024 * 1024,
          )
          let settings_map = match body.get("settings") {
            Some(Object(m)) => m
            _ => Map([])
          }
          let has_explicit_notify = settings_map.contains("notifyUserIds")

          if json_opt_str(body, "templateKey") is Some(tkey) &&
            tkey.trim().to_owned() != "" {
            let tpl = match get_template_by_key(tkey.trim().to_owned()) {
              Some(t) => t
              None =>
                raise @plugin_kit.BadRequest(
                  "TEMPLATE_NOT_FOUND",
                  "指定的内置模板不存在",
                )
            }
            let base_settings : FormSettings = {
              ..default_form_settings(),
              access_mode: tpl.default_access_mode,
              anonymous: tpl.default_anonymous,
              success_message: tpl.success_message_zh,
              notify_user_ids: [user.userid],
            }
            let merged_settings = normalize_settings_from_map(
              settings_map,
              base=base_settings,
            )
            let final_settings = if has_explicit_notify {
              merged_settings
            } else {
              { ..merged_settings, notify_user_ids: [user.userid] }
            }
            let title = match json_opt_str(body, "title") {
              Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
              _ => tpl.title_zh
            }
            let desc = match json_opt_str(body, "description") {
              Some(s) => s.trim().to_owned()
              None => tpl.description_zh
            }
            let fields = match body.get("fields") {
              Some(Array(_)) as arr => parse_form_fields_json(arr.unwrap())
              _ => tpl.fields
            }
            let status = json_str(body, "status", "draft")
            let created = self.store.create_form(
              title,
              description=desc,
              status~,
              fields~,
              settings=final_settings,
              creator_id=user.userid,
              creator_name=user.nickname,
            )
            let res : Map[String, Json] = Map([])
            res["form"] = created.to_json()
            @plugin_kit.send_json(conn, 201, Json::object(res))
            return
          }

          let title = json_str(body, "title", "").trim().to_owned()
          if title == "" {
            raise @plugin_kit.BadRequest("TITLE_REQUIRED", "表单标题不能为空")
          }
          let base_settings : FormSettings = {
            ..default_form_settings(),
            notify_user_ids: [user.userid],
          }
          let merged_settings = normalize_settings_from_map(
            settings_map,
            base=base_settings,
          )
          let final_settings = if has_explicit_notify {
            merged_settings
          } else {
            { ..merged_settings, notify_user_ids: [user.userid] }
          }
          let desc = json_str(body, "description", "")
          let status = json_str(body, "status", "draft")
          let fields = match body.get("fields") {
            Some(Array(_)) as arr => parse_form_fields_json(arr.unwrap())
            _ => []
          }
          let created = self.store.create_form(
            title,
            description=desc,
            status~,
            fields~,
            settings=final_settings,
            creator_id=user.userid,
            creator_name=user.nickname,
          )
          let res : Map[String, Json] = Map([])
          res["form"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // /api/forms/:id
    if segs.length() == 3 && segs[1] == "forms" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let form = match self.store.get_form_by_id(id) {
            Some(f) => f
            None => raise @plugin_kit.NotFound("表单不存在")
          }
          let res : Map[String, Json] = Map([])
          res["form"] = form.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          let body = @plugin_kit.read_body_json_object(
            body_reader,
            2 * 1024 * 1024,
          )
          let updated = match self.store.update_form(id, body) {
            Some(f) => f
            None => raise @plugin_kit.NotFound("表单不存在")
          }
          let notices : Array[String] = []
          if op_token is Some(_) {
            if updated.settings.auto_push_group_enabled &&
              updated.settings.target_dialog_id is Some(dlg_id) &&
              dlg_id > 0 {
              let (ok, msg_opt) = self.ensure_bot_in_dialog(dlg_id, op_token)
              if !ok && msg_opt is Some(m) {
                notices.push(m)
              }
            }
            if updated.settings.auto_create_task_enabled &&
              updated.settings.target_project_id is Some(pid) &&
              pid > 0 {
              let (ok, msg_opt) = self.ensure_bot_in_project(pid, op_token)
              if !ok && msg_opt is Some(m) {
                notices.push(m)
              }
            }
          }
          let res : Map[String, Json] = Map([])
          res["form"] = updated.to_json()
          res["automationNotices"] = Json::array(notices.map(Json::string))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !self.store.delete_form(id) {
            raise @plugin_kit.NotFound("表单不存在")
          }
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // /api/forms/:id/<subresource>
    if segs.length() == 4 && segs[1] == "forms" {
      let id = segs[2]
      let sub = segs[3]

      // PATCH /api/forms/:id/status
      if sub == "status" && req.meth == @http.Patch {
        let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
        let st = json_str(body, "status", "")
        if !is_valid_form_status(st) {
          raise @plugin_kit.BadRequest(
            "BAD_REQUEST",
            "无效的表单状态，应为 draft / published / paused / archived",
          )
        }
        let patch : Map[String, Json] = Map([])
        patch["status"] = Json::string(st)
        let updated = match self.store.update_form(id, patch) {
          Some(f) => f
          None => raise @plugin_kit.NotFound("表单不存在")
        }
        let res : Map[String, Json] = Map([])
        res["form"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/forms/:id/duplicate
      if sub == "duplicate" && req.meth == @http.Post {
        drain_body(body_reader)
        let dup = match
          self.store.duplicate_form(id, user.userid, user.nickname) {
          Some(f) => f
          None => raise @plugin_kit.NotFound("表单不存在")
        }
        let res : Map[String, Json] = Map([])
        res["form"] = dup.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // POST /api/forms/:id/subscription
      if sub == "subscription" && req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let form = match self.store.get_form_by_id(id) {
          Some(f) => f
          None => raise @plugin_kit.NotFound("表单不存在")
        }
        let mut currently_sub = false
        for uid in form.settings.notify_user_ids {
          if uid == user.userid {
            currently_sub = true
            break
          }
        }
        let next_sub = match json_opt_bool(body, "subscribed") {
          Some(b) => b
          None => !currently_sub
        }
        let next_ids : Array[Int32] = []
        for uid in form.settings.notify_user_ids {
          if uid != user.userid {
            next_ids.push(uid)
          }
        }
        if next_sub {
          next_ids.push(user.userid)
        }
        let s_patch : Map[String, Json] = Map([])
        s_patch["notifyUserIds"] = Json::array(
          next_ids.map(n => Json::number(n.to_double())),
        )
        let patch : Map[String, Json] = Map([])
        patch["settings"] = Json::object(s_patch)
        let updated = match self.store.update_form(id, patch) {
          Some(f) => f
          None => raise @plugin_kit.NotFound("表单不存在")
        }
        let res : Map[String, Json] = Map([])
        res["subscribed"] = Json::boolean(next_sub)
        res["notifyUserIds"] = Json::array(
          next_ids.map(n => Json::number(n.to_double())),
        )
        res["form"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/forms/:id/test-notify
      if sub == "test-notify" && req.meth == @http.Post {
        drain_body(body_reader)
        let form = match self.store.get_form_by_id(id) {
          Some(f) => f
          None => raise @plugin_kit.NotFound("表单不存在")
        }
        let _ = self.ensure_bot(op_token)
        let q : Map[String, String] = Map([])
        q["formId"] = form.id
        q["tab"] = "settings"
        let text = [
          "**【通知测试】\{form.title}**",
          "- **接收人**：\{user.nickname}",
          "- **状态**：机器人推送通道已连通，后续收到新回复（含外部免登录填写）将自动推送至此对话。",
          "",
          build_open_form_card(q, "打开表单设置", app_id=self.config.app_id),
        ].join("\n")
        let sent = self.notify_user(user.userid, text, operator_token=op_token)
        let bot = self.store.get_bot_config() catch {
          _ => { userid: None, token: None, name: DEFAULT_BOT_NAME }
        }
        if !sent {
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(false)
          res["botReady"] = Json::boolean(bot.token is Some(_))
          res["error"] = Json::string(
            "发送测试通知失败，请确认插件已在工作台宿主内运行且已授权机器人接口权限",
          )
          @plugin_kit.send_json(conn, 502, Json::object(res))
          return
        }
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        res["botReady"] = Json::boolean(bot.token is Some(_))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/forms/:id/stats
      if sub == "stats" && req.meth == @http.Get {
        drain_body(body_reader)
        let days = @string.parse_int(query.get("days").unwrap_or("7")) catch {
          _ => 7
        }
        let stats = match self.store.get_form_stats_json(id, trend_days=days) {
          Some(s) => s
          None => raise @plugin_kit.NotFound("表单不存在")
        }
        let res : Map[String, Json] = Map([])
        res["stats"] = stats
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/forms/:id/export (CSV fallback)
      if sub == "export" && req.meth == @http.Get {
        drain_body(body_reader)
        let (filename, csv) = match self.store.export_responses_csv(id) {
          Some(x) => x
          None => raise @plugin_kit.NotFound("表单不存在")
        }
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra[@http.CaseInsensitiveString("Content-Disposition")] =
          @plugin_kit.content_disposition_header("attachment", filename)
        extra[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
        extra[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
        @plugin_kit.send_text(
          conn,
          200,
          csv,
          content_type="text/csv; charset=utf-8",
          extra_headers=extra,
        )
        return
      }

      // GET / POST /api/forms/:id/responses
      if sub == "responses" {
        match req.meth {
          @http.Get => {
            drain_body(body_reader)
            if self.store.get_form_by_id(id) is None {
              raise @plugin_kit.NotFound("表单不存在")
            }
            self.store.clear_user_unread_count(user.userid) catch { _ => () }
            self.sync_user_badge(user.userid, 0)
            let keyword = query.get("keyword").unwrap_or("")
            let page = @string.parse_int(query.get("page").unwrap_or("1")) catch {
              _ => 1
            }
            let page_size = @string.parse_int(
              query.get("pageSize").unwrap_or("20"),
            ) catch {
              _ => 20
            }
            let (items, total, p, ps) = self.store.list_responses(
              id,
              keyword~,
              page~,
              page_size~,
            )
            let res : Map[String, Json] = Map([])
            res["items"] = Json::array(items.map(r => r.to_json()))
            res["total"] = Json::number(total.to_double())
            res["page"] = Json::number(p.to_double())
            res["pageSize"] = Json::number(ps.to_double())
            @plugin_kit.send_json(conn, 200, Json::object(res))
            return
          }
          @http.Post => {
            let form = match self.store.get_form_by_id(id) {
              Some(f) => f
              None => {
                drain_body(body_reader)
                raise @plugin_kit.NotFound("表单不存在")
              }
            }
            let body = @plugin_kit.read_body_json_object(
              body_reader,
              4 * 1024 * 1024,
            )
            if form.status != "published" {
              raise @plugin_kit.BadRequest(
                "FORM_NOT_ACCEPTING",
                "该表单当前未在收集中，无法提交",
              )
            }
            if form.settings.max_responses is Some(max_r) &&
              form.response_count >= max_r {
              raise @plugin_kit.BadRequest("QUOTA_REACHED", "该表单已达到总份数上限")
            }
            if form.settings.deadline_at is Some(dl) &&
              is_deadline_passed(dl, @plugin_kit.now_ms()) {
              raise @plugin_kit.BadRequest(
                "DEADLINE_PASSED",
                "该表单已超过截止时间",
              )
            }
            if form.settings.limit_one_per_user &&
              self.store.has_submitted_before(
                form.id,
                submitter_id=Some(user.userid),
              ) {
              raise @plugin_kit.BadRequest(
                "DUPLICATE_SUBMISSION",
                "每人限填一次，您已提交过该表单",
              )
            }
            let answers = match body.get("answers") {
              Some(Object(m)) => m
              _ =>
                raise @plugin_kit.BadRequest("BAD_REQUEST", "缺少 answers 提交内容")
            }
            if form.settings.access_mode == "password" &&
              form.settings.access_password != "" {
              let pwd = json_str(body, "password", "")
              if !@plugin_kit.constant_time_eq_str(
                  pwd,
                  form.settings.access_password,
                ) {
                send_err_code(conn, 403, "INVALID_PASSWORD", "访问密码不正确")
                return
              }
            }
            let validation = validate_submission_answers(form.fields, answers)
            if !validation.valid {
              send_err_code(
                conn,
                400,
                "VALIDATION_ERROR",
                "表单校验未通过",
                details=errors_to_json(validation.errors),
              )
              return
            }
            let is_anonymous = form.settings.access_mode == "internal" &&
              form.settings.anonymous
            let display_submitter = if is_anonymous {
              "匿名成员"
            } else {
              user.nickname
            }
            match
              self.store.create_response_transactional(
                form,
                validation.sanitized_answers,
                submitter_id=Some(user.userid),
                submitter_name=user.nickname,
                submitter_avatar=user.avatar,
                is_anonymous~,
              ) {
              QuotaReached(msg) => {
                send_err_code(conn, 400, "QUOTA_REACHED", msg)
                return
              }
              OptionQuotaFull(msg, errs) => {
                send_err_code(
                  conn,
                  400,
                  "VALIDATION_ERROR",
                  msg,
                  details=errors_to_json(errs),
                )
                return
              }
              Created(created_resp, total_responses) => {
                let final_resp = self.run_submission_automations(
                  form,
                  created_resp,
                  validation.sanitized_answers,
                  display_submitter,
                  total_responses,
                  op_token,
                )
                let res : Map[String, Json] = Map([])
                res["response"] = final_resp.to_json()
                res["receiptCode"] = match final_resp.receipt_code {
                  Some(rc) => Json::string(rc)
                  None => Json::null()
                }
                res["linkedTaskId"] = match final_resp.linked_task_id {
                  Some(tid) => Json::number(tid.to_double())
                  None => Json::null()
                }
                res["successMessage"] = Json::string(
                  if form.settings.success_message != "" {
                    form.settings.success_message
                  } else {
                    "提交成功，感谢您的参与！"
                  },
                )
                @plugin_kit.send_json(conn, 201, Json::object(res))
                return
              }
            }
          }
          _ => ()
        }
      }
    }

    // GET / DELETE /api/forms/:id/responses/:responseId
    if segs.length() == 5 && segs[1] == "forms" && segs[3] == "responses" {
      let form_id = segs[2]
      let resp_id = segs[4]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let resp = match self.store.get_response_by_id(form_id, resp_id) {
            Some(r) => r
            None => raise @plugin_kit.NotFound("回复记录不存在")
          }
          let res : Map[String, Json] = Map([])
          res["response"] = resp.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !self.store.delete_response(form_id, resp_id) {
            raise @plugin_kit.NotFound("回复记录不存在")
          }
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/forms/:id/responses/:responseId/task
    if segs.length() == 6 &&
      segs[1] == "forms" &&
      segs[3] == "responses" &&
      segs[5] == "task" &&
      req.meth == @http.Post {
      let form_id = segs[2]
      let resp_id = segs[4]
      let form = match self.store.get_form_by_id(form_id) {
        Some(f) => f
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("表单不存在")
        }
      }
      let resp = match self.store.get_response_by_id(form_id, resp_id) {
        Some(r) => r
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("回复记录不存在")
        }
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
      let project_id = json_int(body, "projectId", 0)
      if project_id <= 0 {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请选择目标项目 projectId")
      }
      let default_title = "[\{form.title}] \{resp.submitter_name} 的提交"
      let title = match json_opt_str(body, "title") {
        Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
        _ => default_title
      }
      let qa_lines : Array[String] = []
      for f in form.fields {
        if f.ftype == "section" || f.ftype == "page_break" {
          continue
        }
        let txt = format_answer_text(f, resp.answers.get(f.id))
        qa_lines.push(format_qa_html(f.title, txt))
      }
      let default_content =
        "<p>来源表单：\{escape_html(form.title)}</p>" +
        "<p>提交人：\{escape_html(resp.submitter_name)}</p>" +
        "<p>提交时间：\{escape_html(resp.submitted_at)}</p><hr/>" +
        qa_lines.join("")
      let content = match json_opt_str(body, "content") {
        Some(s) if s.trim().to_owned() != "" => {
          let trimmed = s.trim().to_owned()
          if trimmed.contains("<p") || trimmed.contains("<div") || trimmed.contains("<br") {
            trimmed
          } else {
            plain_text_to_html_paragraphs(trimmed)
          }
        }
        _ => default_content
      }
      let owner_ids = match body.get("ownerIds") {
        Some(v) => json_positive_int_array(v)
        None => []
      }
      let (task_id, task_title) = self.create_dootask_task(
        op_token,
        project_id,
        title,
        content,
        owner_ids~,
      )
      let updated = self.store.link_response_task(
        form_id,
        resp_id,
        task_id,
        project_id,
        task_title,
      )
      let res : Map[String, Json] = Map([])
      res["taskId"] = Json::number(task_id.to_double())
      res["taskTitle"] = Json::string(task_title)
      if updated is Some(u) {
        res["response"] = u.to_json()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found")
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body, conn) => self.handle_request(req, body, conn)) catch {
    e => println("HTTP server stopped: \{e}")
  }
}
