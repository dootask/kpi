///|
/// Shared application state and HTTP router for the DooTask Inspect MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut group_notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
}

///|
pub async fn AppState::init(
  config : AppConfig,
) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    default_alert_dialog_id=config.default_alert_dialog_id,
  )
  store.seed_if_needed(config.skip_seed)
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
    group_notify_hook: None,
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
pub fn AppState::set_notify_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_hook = hook
}

///|
pub fn AppState::set_group_notify_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.group_notify_hook = hook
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
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/inspect/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/inspect/api/") {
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
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  {
    userid: u.userid,
    nickname: if nick == "" { "用户#\{u.userid}" } else { nick },
    email: u.email,
    avatar,
    is_admin: u.is_admin,
    token: u.token,
  }
}

///|
async fn AppState::try_authenticate_optional(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser? {
  if @plugin_kit.extract_bearer_token(headers) is None {
    return None
  }
  let u = self.authenticate_request(headers) catch { _ => return None }
  Some(u)
}

///|
fn parse_submissions_from_body(
  body : Map[String, Json],
) -> Array[AnswerSubmission] {
  let out : Array[AnswerSubmission] = []
  match body.get("answers") {
    Some(Array(arr)) =>
      for item in arr {
        if item is Object(m) {
          let item_id = json_str(m, "itemId", "").trim().to_owned()
          if item_id == "" {
            continue
          }
          let st = match json_opt_str(m, "status") {
            Some(s) if s == "normal" || s == "abnormal" => Some(s)
            _ => None
          }
          out.push({
            item_id,
            value: json_str(m, "value", ""),
            status: st,
            note: json_str(m, "note", ""),
          })
        }
      }
    _ => ()
  }
  out
}

///|
/// Shared multipart photo save helper with strict JPG/PNG/WebP whitelist.
async fn AppState::handle_photo_multipart(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  purpose : String,
  point_id : String,
  uploaded_by : Int32,
  expected_verify_code~ : String = "",
) -> UploadedFileRecord raise @plugin_kit.ApiFail {
  let ct = match headers.get(@http.CaseInsensitiveString("content-type")) {
    Some(v) => v
    None => raise @plugin_kit.BadRequest("MISSING_CONTENT_TYPE", "缺少 Content-Type")
  }
  let raw_bytes = @plugin_kit.read_body_bytes(
    body_reader,
    MAX_PHOTO_UPLOAD_BYTES + 256 * 1024,
  )
  let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
  let mut file_part : @plugin_kit.MultipartPart? = None
  let mut verify_code_part = ""
  for part in parts {
    if part.name == "file" {
      file_part = Some(part)
    } else if part.name == "verifyCode" {
      verify_code_part = (@utf8.decode(part.data) catch { _ => "" })
        .trim()
        .to_owned()
    }
  }
  if expected_verify_code != "" &&
    !@plugin_kit.constant_time_eq_str(verify_code_part, expected_verify_code) {
    raise @plugin_kit.Forbidden("防伪校验码错误，无法上传现场照片")
  }
  let fp = match file_part {
    Some(p) => p
    None => raise @plugin_kit.BadRequest("MISSING_FILE", "未找到上传字段 file")
  }
  let orig_name = fp.filename.unwrap_or("photo.jpg")
  let validated = match
    validate_photo_upload(orig_name, fp.content_type, fp.data) {
    Ok(v) => v
    Err(e) => raise e
  }

  let file_id = "ph_" + @plugin_kit.random_hex(10)
  let stored_name = "\{file_id}\{validated.ext}"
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
  let dest = "\{self.config.uploads_dir}/\{stored_name}"
  @fs.write_file(dest, fp.data) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to store photo: \{@debug.to_string(e)}",
      )
  }

  let rec : UploadedFileRecord = {
    id: file_id,
    original_name: validated.filename,
    stored_name,
    mime_type: validated.content_type,
    size_bytes: validated.size,
    purpose,
    point_id,
    uploaded_by,
    created_at: @plugin_kit.now_iso(),
  }
  self.store.insert_uploaded_file(rec)
  rec
}

///|
/// Shared submission logic for both public QR scan and authenticated check-in.
async fn AppState::submit_inspection(
  self : AppState,
  point : InspectionPoint,
  body : Map[String, Json],
  source : String,
  auth_user : AuthUser?,
  now_ms~ : Int64 = 0L,
) -> (InspectionRecord, AbnormalTicket?) raise @plugin_kit.ApiFail {
  if !point.active {
    raise @plugin_kit.BadRequest("POINT_INACTIVE", "该巡检点位已停用")
  }
  let eff_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }

  // 1. Cooldown anti-duplicate check
  if check_cooldown_remaining_sec(
      point.cooldown_minutes,
      point.last_checked_at_ms,
      eff_now,
    ) is Some(rem_sec) {
    let rem_min = (rem_sec + 59) / 60
    raise @plugin_kit.Conflict(
      "COOLDOWN_ACTIVE",
      "防重复打卡冷却中，请在 \{rem_min} 分钟（\{rem_sec} 秒）后再提交",
    )
  }

  // 2. Load template & previous numeric readings
  let template = match self.store.get_template(point.template_id) {
    Some(t) => t
    None => raise @plugin_kit.NotFound("该点位绑定的检查表模板不存在")
  }
  let prev_readings = self.store.get_last_numeric_readings(point.id)
  let submissions = parse_submissions_from_body(body)
  let photos = json_str_array(body, "photos")
  let remark = json_str(body, "remark", "").trim().to_owned()

  // 3. Evaluate answers (auto-abnormal + delta + photo requirement)
  let eval = evaluate_inspection_answers(
    template,
    submissions,
    prev_readings,
    photos.length(),
  )

  let (inspector_id, inspector_name, inspector_avatar) = match auth_user {
    Some(u) => (u.userid, u.nickname, u.avatar)
    None => {
      let submitted_name = json_str(body, "inspectorName", "").trim().to_owned()
      let resolved = if submitted_name == "" {
        "扫码巡检员"
      } else {
        submitted_name
      }
      (0, resolved, "")
    }
  }

  let rec_id = "rec_" + @plugin_kit.random_hex(10)
  let checked_at = @plugin_kit.format_iso_ms(eff_now)
  let record : InspectionRecord = {
    id: rec_id,
    point_id: point.id,
    point_code: point.code,
    point_name: point.name,
    point_area: point.area,
    template_id: template.id,
    template_name: template.name,
    inspector_id,
    inspector_name,
    inspector_avatar,
    source,
    result: eval.result,
    abnormal_count: eval.abnormal_count,
    answers: eval.answers,
    photos,
    remark,
    checked_at,
    checked_at_ms: eff_now,
  }
  self.store.insert_record(record)
  self.store.update_point_last_check(
    point.id,
    checked_at,
    eff_now,
    eval.result,
    inspector_name,
  )

  let mut created_ticket : AbnormalTicket? = None
  if eval.abnormal_count > 0 {
    let tkt_id = "tkt_" + @plugin_kit.random_hex(10)
    let tkt_no = self.store.next_ticket_no(eff_now)
    let ticket : AbnormalTicket = {
      id: tkt_id,
      ticket_no: tkt_no,
      record_id: rec_id,
      point_id: point.id,
      point_code: point.code,
      point_name: point.name,
      point_area: point.area,
      status: "pending",
      severity: eval.severity,
      summary: eval.summary,
      abnormal_items: eval.abnormal_items,
      issue_photos: photos,
      assignee_id: point.owner_id,
      assignee_name: point.owner_name,
      assignee_avatar: point.owner_avatar,
      reporter_id: inspector_id,
      reporter_name: inspector_name,
      dootask_task_id: 0,
      dootask_project_id: 0,
      rectify_note: "",
      rectify_photos: [],
      rectified_by: 0,
      rectified_by_name: "",
      rectified_at: None,
      review_note: "",
      reviewed_by: 0,
      reviewed_by_name: "",
      reviewed_at: None,
      created_at: checked_at,
      updated_at: checked_at,
    }
    self.store.insert_ticket(ticket)
    created_ticket = Some(ticket)
    let op_tok = match auth_user {
      Some(u) => Some(u.token)
      None => None
    }
    self.notify_abnormal_ticket(point, ticket, operator_token=op_tok) catch {
      _ => ()
    }
  }

  let extra_ids = match auth_user {
    Some(u) => [u.userid]
    None => []
  }
  self.refresh_all_badges(extra_user_ids=extra_ids, now_ms=eff_now) catch {
    _ => ()
  }
  (record, created_ticket)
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

  // Non-API routes -> precompressed static asset server (.br/.gz + Vary: Accept-Encoding) + SPA fallback
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/inspect",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/inspect",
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

  // ---- 1. Public Unauthenticated Endpoints ----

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

  // GET / HEAD /api/downloads/:token (60s one-time download/preview short link; 2nd GET -> 404)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // Public QR scan endpoints: /api/public/scan/:code[/*]
  if segs.length() >= 4 && segs[1] == "public" && segs[2] == "scan" {
    try {
      let code = @plugin_kit.url_decode(segs[3]).trim().to_owned()
      let opt_user = self.try_authenticate_optional(req.headers)
      let point = match self.store.get_point_by_scan_code(code) {
        Some(p) => p
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("巡检二维码无效或点位不存在")
        }
      }
      if !point.active {
        drain_body(body_reader)
        raise @plugin_kit.BadRequest("POINT_INACTIVE", "该巡检点位已停用")
      }
      if !point.public_scan_enabled && opt_user is None {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("该点位未开启免登录扫码，请在工作台客户端内扫码打卡")
      }

      // GET /api/public/scan/:code
      if segs.length() == 4 && req.meth == @http.Get {
        drain_body(body_reader)
        let template = match self.store.get_template(point.template_id) {
          Some(t) => t
          None => raise @plugin_kit.NotFound("绑定的检查表模板不存在")
        }
        let readings = self.store.get_last_numeric_readings(point.id)
        let rem_sec = check_cooldown_remaining_sec(
          point.cooldown_minutes,
          point.last_checked_at_ms,
          @plugin_kit.now_ms(),
        ).unwrap_or(0)
        @plugin_kit.send_json(
          conn,
          200,
          build_public_scan_json(point, template, readings, rem_sec),
        )
        return
      }

      // POST /api/public/scan/:code/upload
      if segs.length() == 5 && segs[4] == "upload" && req.meth == @http.Post {
        let uid = match opt_user {
          Some(u) => u.userid
          None => 0
        }
        let expected_vc = if opt_user is Some(_) { "" } else { point.verify_code }
        let rec = self.handle_photo_multipart(
          req.headers,
          body_reader,
          "inspection",
          point.id,
          uid,
          expected_verify_code=expected_vc,
        )
        let full_path = "\{self.config.uploads_dir}/\{@plugin_kit.sanitize_filename(rec.stored_name)}"
        let preview_tok = self.downloads.create_file(
          rec.original_name,
          full_path,
          mime=rec.mime_type,
          inline=true,
        )
        let res : Map[String, Json] = Map([])
        res["fileId"] = Json::string(rec.id)
        res["filename"] = Json::string(rec.original_name)
        res["mimeType"] = Json::string(rec.mime_type)
        res["size"] = Json::number(rec.size_bytes.to_double())
        res["previewUrl"] = Json::string(
          "/apps/inspect/api/downloads/\{preview_tok}",
        )
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // POST /api/public/scan/:code/submit
      if segs.length() == 5 && segs[4] == "submit" && req.meth == @http.Post {
        let body = @plugin_kit.read_body_json_object(body_reader, 2 * 1024 * 1024)
        if opt_user is None && point.verify_code != "" {
          let provided = json_str(body, "verifyCode", "").trim().to_owned()
          if !@plugin_kit.constant_time_eq_str(provided, point.verify_code) {
            raise @plugin_kit.Forbidden("防伪校验码错误，请核对设备贴纸上的校验码")
          }
        }
        let source = if opt_user is Some(_) { "internal" } else { "public_qr" }
        let (record, ticket) = self.submit_inspection(
          point,
          body,
          source,
          opt_user,
        )
        let res : Map[String, Json] = Map([])
        res["recordId"] = Json::string(record.id)
        res["result"] = Json::string(record.result)
        res["abnormalCount"] = Json::number(record.abnormal_count.to_double())
        res["checkedAt"] = Json::string(record.checked_at)
        res["ticketCreated"] = Json::boolean(ticket is Some(_))
        if ticket is Some(tk) {
          res["ticketNo"] = Json::string(tk.ticket_no)
        }
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      drain_body(body_reader)
      send_err_code(conn, 404, "NOT_FOUND", "Public scan route not found")
      return
    } catch {
      err => {
        send_err(conn, @plugin_kit.to_api_fail(err))
        return
      }
    }
  }

  // ---- 2. Internal Authenticated Endpoints (Bearer Token Required) ----
  try {
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      if user.is_admin {
        self.store.record_known_admin(user.userid) catch { _ => () }
      }
      let summary = self.store.compute_dashboard()
      self.sync_user_badge(user.userid, summary.badge_count)
      let bot = self.store.get_bot_config()
      let settings = self.store.get_alert_settings(
        fallback_dialog_id=self.config.default_alert_dialog_id,
      )
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["summary"] = summary.to_json()
      res["alertSettings"] = settings.to_json()
      res["botReady"] = Json::boolean(bot.token != "")
      res["botName"] = Json::string(bot.name)
      res["configuredAdminIds"] = Json::array(
        self.config.admin_user_ids.map(id => Json::number(id.to_double())),
      )
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dashboard
    if segs.length() == 2 && segs[1] == "dashboard" && req.meth == @http.Get {
      drain_body(body_reader)
      let summary = self.store.compute_dashboard()
      let points = self.store.list_points()
      let overdue = points.filter(p => p.active && p.is_overdue)
      let res : Map[String, Json] = Map([])
      res["summary"] = summary.to_json()
      res["overduePoints"] = Json::array(overdue.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Contract §1.5)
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

      let (entries, is_paginated, next_cursor) = self.store.unified_search(
        raw_term,
        limit,
        offset,
        is_en,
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

    // GET / POST /api/templates
    if segs.length() == 2 && segs[1] == "templates" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let items = self.store.list_templates()
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(t => t.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let name = json_str(body, "name", "").trim().to_owned()
          if name == "" {
            raise @plugin_kit.BadRequest("MISSING_FIELD", "模板名称不能为空")
          }
          let items = match body.get("items") {
            Some(Array(arr)) => parse_template_items_array(arr)
            _ => []
          }
          if items.is_empty() {
            raise @plugin_kit.BadRequest("MISSING_ITEMS", "请至少添加 1 条检查项")
          }
          let now_iso = @plugin_kit.now_iso()
          let tpl : ChecklistTemplate = {
            id: "tpl_" + @plugin_kit.random_hex(8),
            name,
            category: json_str(body, "category", "").trim().to_owned(),
            description: json_str(body, "description", "").trim().to_owned(),
            items,
            require_photo_on_abnormal: json_bool(
              body,
              "requirePhotoOnAbnormal",
              true,
            ),
            force_camera: json_bool(body, "forceCamera", false),
            created_by: user.userid,
            created_at: now_iso,
            updated_at: now_iso,
          }
          let saved = self.store.insert_template(tpl)
          let res : Map[String, Json] = Map([])
          res["template"] = saved.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PATCH / DELETE /api/templates/:id
    if segs.length() == 3 && segs[1] == "templates" {
      let id = segs[2]
      match req.meth {
        @http.Patch => {
          let existing = match self.store.get_template(id) {
            Some(t) => t
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("检查表模板不存在")
            }
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let name = if body.contains("name") {
            json_str(body, "name", existing.name).trim().to_owned()
          } else {
            existing.name
          }
          if name == "" {
            raise @plugin_kit.BadRequest("MISSING_FIELD", "模板名称不能为空")
          }
          let items = match body.get("items") {
            Some(Array(arr)) => {
              let parsed = parse_template_items_array(arr)
              if parsed.is_empty() {
                raise @plugin_kit.BadRequest("MISSING_ITEMS", "请至少保留 1 条检查项")
              }
              parsed
            }
            _ => existing.items
          }
          let updated : ChecklistTemplate = {
            ..existing,
            name,
            category: if body.contains("category") {
              json_str(body, "category", existing.category).trim().to_owned()
            } else {
              existing.category
            },
            description: if body.contains("description") {
              json_str(body, "description", existing.description)
              .trim()
              .to_owned()
            } else {
              existing.description
            },
            items,
            require_photo_on_abnormal: if body.contains(
                "requirePhotoOnAbnormal",
              ) {
              json_bool(
                body,
                "requirePhotoOnAbnormal",
                existing.require_photo_on_abnormal,
              )
            } else {
              existing.require_photo_on_abnormal
            },
            force_camera: if body.contains("forceCamera") {
              json_bool(body, "forceCamera", existing.force_camera)
            } else {
              existing.force_camera
            },
            updated_at: @plugin_kit.now_iso(),
          }
          let saved = self.store.update_template(updated)
          let res : Map[String, Json] = Map([])
          res["template"] = saved.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !user.is_admin {
            raise @plugin_kit.Forbidden("仅巡检管理员可删除检查表模板")
          }
          self.store.delete_template(id)
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / POST /api/points
    if segs.length() == 2 && segs[1] == "points" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let area_filter = query.get("area").unwrap_or("all")
          let status_filter = query.get("status").unwrap_or("all")
          let freq_filter = query.get("frequency").unwrap_or("all")
          let kw = query.get("keyword").unwrap_or("").trim().to_owned().to_lower()
          let all = self.store.list_points()
          let areas : Array[String] = []
          let filtered : Array[InspectionPoint] = []
          for p in all {
            if p.area != "" && !areas.contains(p.area) {
              areas.push(p.area)
            }
            if area_filter != "" && area_filter != "all" && p.area != area_filter {
              continue
            }
            if freq_filter != "" &&
              freq_filter != "all" &&
              p.frequency != freq_filter {
              continue
            }
            if status_filter == "overdue" && (!p.active || !p.is_overdue) {
              continue
            } else if status_filter == "abnormal" &&
              p.last_status != "abnormal" &&
              p.open_ticket_count == 0 {
              continue
            } else if status_filter == "normal" && p.last_status != "normal" {
              continue
            }
            if kw != "" {
              let hay = "\{p.name} \{p.code} \{p.area} \{p.category} \{p.location} \{p.owner_name}".to_lower()
              if !hay.contains(kw) {
                continue
              }
            }
            filtered.push(p)
          }
          let summary = self.store.compute_dashboard()
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(filtered.map(p => p.to_json()))
          res["areas"] = Json::array(areas.map(a => Json::string(a)))
          res["summary"] = summary.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let name = json_str(body, "name", "").trim().to_owned()
          let code = json_str(body, "code", "").trim().to_owned()
          let template_id = json_str(body, "templateId", "").trim().to_owned()
          if name == "" {
            raise @plugin_kit.BadRequest("MISSING_FIELD", "点位名称不能为空")
          }
          if code == "" {
            raise @plugin_kit.BadRequest("MISSING_FIELD", "点位编号不能为空")
          }
          if self.store.get_template(template_id) is None {
            raise @plugin_kit.BadRequest("INVALID_TEMPLATE", "请选择有效的检查表模板")
          }
          let scan_token = generate_scan_token()
          let enable_verify = json_bool(body, "generateVerifyCode", false)
          let raw_vc = json_str(body, "verifyCode", "").trim().to_owned()
          let verify_code = if raw_vc != "" {
            raw_vc
          } else if enable_verify {
            generate_verify_code()
          } else {
            ""
          }
          let now_iso = @plugin_kit.now_iso()
          let cooldown = json_int(body, "cooldownMinutes", 10)
          let pt : InspectionPoint = {
            id: "pt_" + @plugin_kit.random_hex(8),
            code,
            scan_token,
            name,
            area: json_str(body, "area", "").trim().to_owned(),
            category: json_str(body, "category", "").trim().to_owned(),
            location: json_str(body, "location", "").trim().to_owned(),
            owner_id: json_int(body, "ownerId", user.userid),
            owner_name: {
              let on = json_str(body, "ownerName", "").trim().to_owned()
              if on == "" { user.nickname } else { on }
            },
            owner_avatar: json_str(body, "ownerAvatar", "").trim().to_owned(),
            template_id,
            template_name: "",
            frequency: normalize_frequency(json_str(body, "frequency", "daily")),
            public_scan_enabled: json_bool(body, "publicScanEnabled", true),
            verify_code,
            cooldown_minutes: if cooldown < 0 { 0 } else { cooldown },
            alert_dialog_id: json_int(body, "alertDialogId", 0),
            active: json_bool(body, "active", true),
            last_checked_at: None,
            last_checked_at_ms: 0L,
            last_status: "never",
            last_inspector_name: "",
            is_overdue: false,
            overdue_hours: 0,
            open_ticket_count: 0,
            created_by: user.userid,
            created_at: now_iso,
            updated_at: now_iso,
          }
          let created = self.store.create_point(pt)
          self.refresh_all_badges(extra_user_ids=[user.userid])
          let res : Map[String, Json] = Map([])
          res["point"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / PATCH / DELETE /api/points/:id
    if segs.length() == 3 && segs[1] == "points" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let pt = match self.store.get_point_by_id(id) {
            Some(p) => p
            None => raise @plugin_kit.NotFound("巡检点位不存在")
          }
          let tpl = self.store.get_template(pt.template_id)
          let recs = self.store.list_records(point_id=pt.id, limit=30)
          let tkts = self.store.list_tickets(point_id=pt.id)
          let res : Map[String, Json] = Map([])
          res["point"] = pt.to_json()
          match tpl {
            Some(t) => res["template"] = t.to_json()
            None => res["template"] = Json::null()
          }
          res["records"] = Json::array(recs.map(r => r.to_json()))
          res["tickets"] = Json::array(tkts.map(t => t.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          let existing = match self.store.get_point_by_id(id) {
            Some(p) => p
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("巡检点位不存在")
            }
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let template_id = if body.contains("templateId") {
            let tid = json_str(body, "templateId", existing.template_id)
              .trim()
              .to_owned()
            if self.store.get_template(tid) is None {
              raise @plugin_kit.BadRequest("INVALID_TEMPLATE", "检查表模板不存在")
            }
            tid
          } else {
            existing.template_id
          }
          let cooldown = if body.contains("cooldownMinutes") {
            let c = json_int(body, "cooldownMinutes", existing.cooldown_minutes)
            if c < 0 { 0 } else { c }
          } else {
            existing.cooldown_minutes
          }
          let updated : InspectionPoint = {
            ..existing,
            code: if body.contains("code") {
              json_str(body, "code", existing.code).trim().to_owned()
            } else {
              existing.code
            },
            name: if body.contains("name") {
              json_str(body, "name", existing.name).trim().to_owned()
            } else {
              existing.name
            },
            area: if body.contains("area") {
              json_str(body, "area", existing.area).trim().to_owned()
            } else {
              existing.area
            },
            category: if body.contains("category") {
              json_str(body, "category", existing.category).trim().to_owned()
            } else {
              existing.category
            },
            location: if body.contains("location") {
              json_str(body, "location", existing.location).trim().to_owned()
            } else {
              existing.location
            },
            owner_id: if body.contains("ownerId") {
              json_int(body, "ownerId", existing.owner_id)
            } else {
              existing.owner_id
            },
            owner_name: if body.contains("ownerName") {
              json_str(body, "ownerName", existing.owner_name).trim().to_owned()
            } else {
              existing.owner_name
            },
            owner_avatar: if body.contains("ownerAvatar") {
              json_str(body, "ownerAvatar", existing.owner_avatar)
              .trim()
              .to_owned()
            } else {
              existing.owner_avatar
            },
            template_id,
            frequency: if body.contains("frequency") {
              normalize_frequency(
                json_str(body, "frequency", existing.frequency),
              )
            } else {
              existing.frequency
            },
            public_scan_enabled: if body.contains("publicScanEnabled") {
              json_bool(body, "publicScanEnabled", existing.public_scan_enabled)
            } else {
              existing.public_scan_enabled
            },
            verify_code: if body.contains("verifyCode") {
              json_str(body, "verifyCode", existing.verify_code)
              .trim()
              .to_owned()
            } else {
              existing.verify_code
            },
            cooldown_minutes: cooldown,
            alert_dialog_id: if body.contains("alertDialogId") {
              json_int(body, "alertDialogId", existing.alert_dialog_id)
            } else {
              existing.alert_dialog_id
            },
            active: if body.contains("active") {
              json_bool(body, "active", existing.active)
            } else {
              existing.active
            },
            updated_at: @plugin_kit.now_iso(),
          }
          let saved = self.store.update_point(updated)
          self.refresh_all_badges(extra_user_ids=[user.userid])
          let res : Map[String, Json] = Map([])
          res["point"] = saved.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !user.is_admin {
            raise @plugin_kit.Forbidden("仅巡检管理员可删除点位")
          }
          self.store.delete_point(id)
          self.refresh_all_badges(extra_user_ids=[user.userid])
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/points/:id/regenerate-code
    if segs.length() == 4 &&
      segs[1] == "points" &&
      segs[3] == "regenerate-code" &&
      req.meth == @http.Post {
      let id = segs[2]
      let existing = match self.store.get_point_by_id(id) {
        Some(p) => p
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("巡检点位不存在")
        }
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 32 * 1024)
      let regen_token = json_bool(body, "regenerateToken", true)
      let regen_verify = json_bool(body, "regenerateVerifyCode", false)
      let next_token = if regen_token {
        generate_scan_token()
      } else {
        existing.scan_token
      }
      let next_vc = if regen_verify {
        generate_verify_code()
      } else {
        existing.verify_code
      }
      let saved = self.store.update_point_tokens(
        id,
        next_token,
        next_vc,
        @plugin_kit.now_iso(),
      )
      let res : Map[String, Json] = Map([])
      res["point"] = saved.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/records
    if segs.length() == 2 && segs[1] == "records" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let point_id = query.get("pointId").unwrap_or("")
          let result_filter = query.get("result").unwrap_or("all")
          let keyword = query.get("keyword").unwrap_or("")
          let items = self.store.list_records(
            point_id~,
            result=result_filter,
            keyword~,
          )
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(r => r.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(
            body_reader,
            2 * 1024 * 1024,
          )
          let point_id = json_str(body, "pointId", "").trim().to_owned()
          let point = match self.store.get_point_by_id(point_id) {
            Some(p) => p
            None => raise @plugin_kit.NotFound("巡检点位不存在")
          }
          let (record, ticket) = self.submit_inspection(
            point,
            body,
            "internal",
            Some(user),
          )
          let res : Map[String, Json] = Map([])
          res["record"] = record.to_json()
          match ticket {
            Some(t) => res["ticket"] = t.to_json()
            None => res["ticket"] = Json::null()
          }
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET /api/records/:id
    if segs.length() == 3 && segs[1] == "records" && req.meth == @http.Get {
      drain_body(body_reader)
      let rec = match self.store.get_record_by_id(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("巡检记录不存在")
      }
      let res : Map[String, Json] = Map([])
      res["record"] = rec.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/tickets
    if segs.length() == 2 && segs[1] == "tickets" && req.meth == @http.Get {
      drain_body(body_reader)
      let status_filter = query.get("status").unwrap_or("all")
      let point_id = query.get("pointId").unwrap_or("")
      let keyword = query.get("keyword").unwrap_or("")
      let items = self.store.list_tickets(
        status=status_filter,
        point_id~,
        keyword~,
      )
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(t => t.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / PATCH /api/tickets/:id
    if segs.length() == 3 && segs[1] == "tickets" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let t = match self.store.get_ticket_by_id(id) {
            Some(v) => v
            None => raise @plugin_kit.NotFound("异常工单不存在")
          }
          let res : Map[String, Json] = Map([])
          res["ticket"] = t.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          let existing = match self.store.get_ticket_by_id(id) {
            Some(v) => v
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("异常工单不存在")
            }
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let next_status = if body.contains("status") {
            let desired = json_str(body, "status", existing.status)
              .trim()
              .to_owned()
            match validate_ticket_transition(existing.status, desired, user.is_admin) {
              Ok(st) => st
              Err(e) => raise e
            }
          } else {
            existing.status
          }

          let now_iso = @plugin_kit.now_iso()
          let rectify_note = if body.contains("rectifyNote") {
            json_str(body, "rectifyNote", existing.rectify_note).trim().to_owned()
          } else {
            existing.rectify_note
          }
          let rectify_photos = if body.contains("rectifyPhotos") {
            json_str_array(body, "rectifyPhotos")
          } else {
            existing.rectify_photos
          }
          if next_status == "pending_review" && rectify_note == "" {
            raise @plugin_kit.BadRequest(
              "MISSING_RECTIFY_NOTE",
              "提交复检前请填写整改处理说明",
            )
          }

          let review_note = if body.contains("reviewNote") {
            json_str(body, "reviewNote", existing.review_note).trim().to_owned()
          } else {
            existing.review_note
          }

          let (rectified_by, rectified_by_name, rectified_at) = if next_status ==
            "pending_review" {
            (user.userid, user.nickname, Some(now_iso))
          } else {
            (
              existing.rectified_by,
              existing.rectified_by_name,
              existing.rectified_at,
            )
          }

          let (reviewed_by, reviewed_by_name, reviewed_at) = if next_status ==
            "closed" {
            (user.userid, user.nickname, Some(now_iso))
          } else {
            (existing.reviewed_by, existing.reviewed_by_name, existing.reviewed_at)
          }

          let updated : AbnormalTicket = {
            ..existing,
            status: next_status,
            severity: if body.contains("severity") {
              json_str(body, "severity", existing.severity)
            } else {
              existing.severity
            },
            assignee_id: if body.contains("assigneeId") {
              json_int(body, "assigneeId", existing.assignee_id)
            } else {
              existing.assignee_id
            },
            assignee_name: if body.contains("assigneeName") {
              json_str(body, "assigneeName", existing.assignee_name)
              .trim()
              .to_owned()
            } else {
              existing.assignee_name
            },
            assignee_avatar: if body.contains("assigneeAvatar") {
              json_str(body, "assigneeAvatar", existing.assignee_avatar)
              .trim()
              .to_owned()
            } else {
              existing.assignee_avatar
            },
            dootask_task_id: if body.contains("dootaskTaskId") {
              json_int(body, "dootaskTaskId", existing.dootask_task_id)
            } else {
              existing.dootask_task_id
            },
            dootask_project_id: if body.contains("dootaskProjectId") {
              json_int(body, "dootaskProjectId", existing.dootask_project_id)
            } else {
              existing.dootask_project_id
            },
            rectify_note,
            rectify_photos,
            rectified_by,
            rectified_by_name,
            rectified_at,
            review_note,
            reviewed_by,
            reviewed_by_name,
            reviewed_at,
            updated_at: now_iso,
          }
          let saved = self.store.update_ticket(updated)

          // If ticket is closed and point has no other open tickets, refresh point status to normal
          if next_status == "closed" {
            if self.store.get_point_by_id(saved.point_id) is Some(pt) {
              if pt.open_ticket_count == 0 && pt.last_status == "abnormal" {
                self.store.update_point_last_check(
                  pt.id,
                  now_iso,
                  @plugin_kit.now_ms(),
                  "normal",
                  user.nickname,
                )
              }
            }
          }

          self.refresh_all_badges(extra_user_ids=[user.userid])
          let res : Map[String, Json] = Map([])
          res["ticket"] = saved.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/tickets/:id/create-task
    if segs.length() == 4 &&
      segs[1] == "tickets" &&
      segs[3] == "create-task" &&
      req.meth == @http.Post {
      let id = segs[2]
      let ticket = match self.store.get_ticket_by_id(id) {
        Some(v) => v
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("异常工单不存在")
        }
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let project_id = json_int(body, "projectId", 0)
      if project_id <= 0 {
        raise @plugin_kit.BadRequest("MISSING_PROJECT", "请选择目标项目")
      }
      let owners : Array[Int32] = if ticket.assignee_id > 0 {
        [ticket.assignee_id]
      } else {
        [user.userid]
      }
      let created = self.create_maintenance_task(
        user.token,
        project_id,
        ticket,
        owners,
      )
      let updated = self.store.update_ticket({
        ..ticket,
        status: if ticket.status == "pending" {
          "in_progress"
        } else {
          ticket.status
        },
        dootask_task_id: created.id,
        dootask_project_id: created.project_id,
        updated_at: @plugin_kit.now_iso(),
      })
      let res : Map[String, Json] = Map([])
      res["task"] = created.to_json()
      res["ticket"] = updated.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/uploads (Authenticated multipart photo upload)
    if segs.length() == 2 && segs[1] == "uploads" && req.meth == @http.Post {
      let purpose = query.get("purpose").unwrap_or("inspection")
      let point_id = query.get("pointId").unwrap_or("")
      let rec = self.handle_photo_multipart(
        req.headers,
        body_reader,
        purpose,
        point_id,
        user.userid,
      )
      let full_path = "\{self.config.uploads_dir}/\{@plugin_kit.sanitize_filename(rec.stored_name)}"
      let preview_tok = self.downloads.create_file(
        rec.original_name,
        full_path,
        mime=rec.mime_type,
        inline=true,
      )
      let res : Map[String, Json] = Map([])
      res["fileId"] = Json::string(rec.id)
      res["filename"] = Json::string(rec.original_name)
      res["mimeType"] = Json::string(rec.mime_type)
      res["size"] = Json::number(rec.size_bytes.to_double())
      res["previewUrl"] = Json::string(
        "/apps/inspect/api/downloads/\{preview_tok}",
      )
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/files/sign (Generate 60s one-time short links for photo preview/download)
    if segs.length() == 3 &&
      segs[1] == "files" &&
      segs[2] == "sign" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let inline_flag = json_bool(body, "inline", true)
      let single_id = json_str(body, "fileId", "").trim().to_owned()
      let batch_ids = json_str_array(body, "fileIds")
      if single_id != "" && !batch_ids.contains(single_id) {
        batch_ids.push(single_id)
      }
      if batch_ids.is_empty() {
        raise @plugin_kit.BadRequest("MISSING_FIELD", "缺少 fileId 或 fileIds")
      }
      let links : Map[String, Json] = Map([])
      let mut first_url = ""
      let mut first_filename = ""
      for fid in batch_ids {
        let rec = match self.store.get_uploaded_file(fid) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("图片附件不存在：\{fid}")
        }
        let full_path = "\{self.config.uploads_dir}/\{@plugin_kit.sanitize_filename(rec.stored_name)}"
        let tok = self.downloads.create_file(
          rec.original_name,
          full_path,
          mime=rec.mime_type,
          inline=inline_flag,
        )
        let url = "/apps/inspect/api/downloads/\{tok}"
        if first_url == "" {
          first_url = url
          first_filename = rec.original_name
        }
        links[fid] = Json::string(url)
      }
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string(first_url)
      res["filename"] = Json::string(first_filename)
      res["links"] = Json::object(links)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports (SheetJS base64 .xlsx -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "inspect-report.xlsx")
      let b64 = json_str(body, "contentBase64", "").trim().to_owned()
      if b64 == "" {
        raise @plugin_kit.BadRequest("MISSING_FIELD", "缺少 contentBase64")
      }
      let mime = json_str(
        body,
        "mime",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      )
      let token = self.downloads.create_base64(filename, b64, mime~)
      let safe_name = @plugin_kit.sanitize_filename(filename)
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/inspect/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/projects
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "projects" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let projects = self.list_dootask_projects(Some(user.token))
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(projects.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / PATCH /api/settings
    if segs.length() == 2 && segs[1] == "settings" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let settings = self.store.get_alert_settings(
            fallback_dialog_id=self.config.default_alert_dialog_id,
          )
          let bot = self.store.get_bot_config()
          let res : Map[String, Json] = Map([])
          res["alertSettings"] = settings.to_json()
          res["botReady"] = Json::boolean(bot.token != "")
          res["botName"] = Json::string(bot.name)
          res["configuredAdminIds"] = Json::array(
            self.config.admin_user_ids.map(id => Json::number(id.to_double())),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅巡检管理员可修改告警设置")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let updated = self.store.update_alert_settings(
            body,
            fallback_dialog_id=self.config.default_alert_dialog_id,
          )
          let res : Map[String, Json] = Map([])
          res["alertSettings"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/settings/scan-overdue
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "scan-overdue" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅巡检管理员可手动触发漏检扫描")
      }
      let result = self.run_overdue_scan(operator_token=Some(user.token))
      let res : Map[String, Json] = Map([])
      res["result"] = result.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/settings/test-alert
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "test-alert" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let settings = self.store.get_alert_settings(
        fallback_dialog_id=self.config.default_alert_dialog_id,
      )
      let q : Map[String, String] = Map([])
      q["tab"] = "points"
      let md = [
        "**【巡检维保测试告警】通知通道已连通**",
        "- 当扫码提交异常项或后台扫描到漏检点位时，将自动推送到此通道。",
        "",
        build_open_inspect_card(q, "打开巡检维保中心", app_id=self.config.app_id),
      ].join("\n")
      let mut sent = false
      if settings.default_alert_dialog_id > 0 {
        sent = self.notify_group(
          settings.default_alert_dialog_id,
          md,
          operator_token=Some(user.token),
        )
      }
      if !sent {
        sent = self.notify_user(
          user.userid,
          md,
          operator_token=Some(user.token),
        )
      }
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(sent)
      res["message"] = Json::string(
        if sent {
          "测试通知已发送"
        } else {
          "未能发送消息（请确认在工作台内打开并已配置告警群或机器人权限）"
        },
      )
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
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
