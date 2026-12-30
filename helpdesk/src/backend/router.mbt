///|
/// Shared application state and HTTP router for DooTask Helpdesk MoonBit Native server.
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
  mut list_projects_hook : ((String?) -> Array[DooTaskProjectLite])?
  mut list_tasks_hook : ((String?, Int32?, String?) -> Array[DooTaskTaskLite])?
  mut get_task_one_hook : ((String?, Int32) -> DooTaskTaskLite?)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    agent_user_ids=config.agent_user_ids,
    skip_seed=config.skip_seed,
  )
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.agent_user_ids,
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
    list_projects_hook: None,
    list_tasks_hook: None,
    get_task_one_hook: None,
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
pub fn AppState::set_task_hooks(
  self : AppState,
  list_projects~ : ((String?) -> Array[DooTaskProjectLite])? = None,
  list_tasks~ : ((String?, Int32?, String?) -> Array[DooTaskTaskLite])? = None,
  get_task_one~ : ((String?, Int32) -> DooTaskTaskLite?)? = None,
) -> Unit {
  self.list_projects_hook = list_projects
  self.list_tasks_hook = list_tasks
  self.get_task_one_hook = get_task_one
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
fn parse_search_non_neg_int(raw : String, fallback : Int) -> Int {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return fallback
  }
  let mut acc = 0
  for ch in trimmed {
    if ch < '0' || ch > '9' {
      return fallback
    }
    acc = acc * 10 + (ch.to_int() - '0'.to_int())
    if acc > 1000000 {
      return 1000000
    }
  }
  acc
}

///|
fn clean_search_snippet(raw : String, max_chars : Int) -> String {
  let buf = StringBuilder()
  let mut prev_space = true
  let mut count = 0
  let mut truncated = false
  for ch in raw {
    let is_ws = ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
    if is_ws {
      if !prev_space && count > 0 {
        if count >= max_chars {
          truncated = true
          break
        }
        buf.write_char(' ')
        count += 1
        prev_space = true
      }
    } else {
      if count >= max_chars {
        truncated = true
        break
      }
      buf.write_char(ch)
      count += 1
      prev_space = false
    }
  }
  let out = buf.to_string().trim().to_owned()
  if truncated && out != "" {
    "\{out}…"
  } else {
    out
  }
}

///|
fn format_search_activity(iso : String) -> String {
  let s = iso.trim().to_owned()
  if s.length() >= 19 && s[10] == 'T' {
    let date_part = s[:10].to_owned()
    let time_part = s[11:19].to_owned()
    "\{date_part} \{time_part}"
  } else {
    s
  }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
fn ticket_status_tag(status : String, is_en : Bool) -> Json {
  match status {
    "open" => make_search_tag(if is_en { "Open" } else { "待处理" }, "info")
    "in_progress" =>
      make_search_tag(if is_en { "In Progress" } else { "处理中" }, "info")
    "pending" =>
      make_search_tag(if is_en { "Pending" } else { "等待回复" }, "warning")
    "resolved" =>
      make_search_tag(if is_en { "Resolved" } else { "已解决" }, "success")
    "closed" =>
      make_search_tag(if is_en { "Closed" } else { "已关闭" }, "muted")
    "merged" =>
      make_search_tag(if is_en { "Merged" } else { "已合并" }, "muted")
    _ => make_search_tag(status, "muted")
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/helpdesk/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/helpdesk/api/") {
    return pathname[14:].to_owned()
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
  let (is_agent, is_admin) = resolve_roles(
    u.userid,
    u.identity,
    self.config.agent_user_ids,
  )
  let avatar = normalize_avatar(u.userimg, self.config.dootask_server)
  let nick = if u.nickname.trim().to_owned() == "" {
    "用户#\{u.userid}"
  } else {
    u.nickname.trim().to_owned()
  }
  self.user_cache[u.userid] = {
    userid: u.userid,
    nickname: nick,
    email: u.email,
    avatar,
  }
  {
    userid: u.userid,
    nickname: nick,
    email: u.email,
    avatar,
    is_agent,
    is_admin,
    token: u.token,
  }
}

///|
fn require_agent(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_agent {
    raise @plugin_kit.Forbidden("仅坐席/管理员可执行此操作")
  }
}

///|
fn parse_attachments_from_body(
  body : Map[String, Json],
  max_count : Int,
) -> Array[UploadedFileRef] {
  match body.get("attachments") {
    Some(Array(items)) => {
      let out : Array[UploadedFileRef] = []
      for item in items {
        if out.length() >= max_count {
          break
        }
        if uploaded_file_ref_from_json(item) is Some(f) {
          out.push(f)
        }
      }
      out
    }
    _ => []
  }
}

///|
fn header_content_type(
  headers : Map[@http.CaseInsensitiveString, String],
) -> String {
  headers.get(@http.CaseInsensitiveString("content-type")).unwrap_or("")
}

///|
/// Persist a validated multipart file upload to `uploads_dir` and SQLite `uploaded_files`.
async fn AppState::handle_multipart_upload(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  allowed_exts~ : Array[String] = [],
  max_bytes~ : Int = 10 * 1024 * 1024,
  is_logo~ : Bool = false,
) -> UploadedFileRef raise @plugin_kit.ApiFail {
  let ct = header_content_type(req.headers)
  let raw_body = @plugin_kit.read_body_bytes(body_reader, max_bytes + 512 * 1024)
  let parts = @plugin_kit.parse_multipart(ct, raw_body)

  let mut file_part : @plugin_kit.MultipartPart? = None
  let mut ticket_id : String? = None
  for p in parts {
    if p.name == "file" && p.filename is Some(_) {
      file_part = Some(p)
    } else if p.name == "ticketId" {
      let s = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
      if s != "" {
        ticket_id = Some(s)
      }
    }
  }

  let fp = match file_part {
    Some(p) => p
    None =>
      raise @plugin_kit.BadRequest(
        "MISSING_FILE",
        "未找到上传文件字段 file",
      )
  }

  if fp.data.length() <= 0 {
    raise @plugin_kit.BadRequest(
      "EMPTY_FILE",
      if is_logo { "图标文件不能为空" } else { "文件内容为空" },
    )
  }
  if fp.data.length() > max_bytes {
    raise @plugin_kit.BadRequest(
      "FILE_TOO_LARGE",
      if is_logo { "门户图标大小不能超过 2MB" } else { "单个文件大小不能超过 10MB" },
    )
  }

  let raw_filename = fp.filename.unwrap_or("unnamed")
  let validated = match
    @plugin_kit.validate_upload(
      raw_filename,
      fp.content_type,
      fp.data,
      allowed_exts~,
      max_bytes~,
    ) {
    Ok(v) => v
    Err(api_err) => raise api_err
  }

  let is_img = is_raster_image_ext(validated.ext) ||
    is_raster_image_mime(validated.content_type)
  let kind = if is_img { "image" } else { "file" }

  let hex = @plugin_kit.random_hex(10)
  let id = "upl_" + hex
  let safe_ext = if validated.ext != "" {
    validated.ext
  } else if is_img {
    ".png"
  } else {
    ".bin"
  }
  let stored_name = id + safe_ext

  @fs.mkdir(
    self.config.uploads_dir,
    permission=0o755,
    recursive=true,
    allow_exist=true,
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to create uploads directory: \{@debug.to_string(e)}",
      )
  }
  let dest_path = "\{self.config.uploads_dir}/\{stored_name}"
  @fs.write_file(dest_path, fp.data) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to write uploaded file: \{@debug.to_string(e)}",
      )
  }

  let now_iso = @plugin_kit.now_iso()
  let rec : StoredFileRecord = {
    id,
    ticket_id: if is_logo { None } else { ticket_id },
    kind,
    original_name: validated.filename,
    stored_name,
    mime_type: validated.content_type,
    size: validated.size,
    created_at: now_iso,
  }
  self.store.insert_uploaded_file(rec)

  {
    id,
    name: validated.filename,
    size: validated.size,
    mime_type: validated.content_type,
    url: "/apps/helpdesk/api/uploads/\{id}",
    kind,
  }
}

///|
async fn AppState::serve_uploaded_file(
  self : AppState,
  id : String,
  query : Map[String, String],
  is_head : Bool,
  conn : @http.ServerConnection,
) -> Unit {
  let rec = match (self.store.get_uploaded_file(id) catch { _ => None }) {
    Some(r) => r
    None => {
      send_err_code(conn, 404, "NOT_FOUND", "文件不存在")
      return
    }
  }
  let safe_stored = @plugin_kit.sanitize_filename(rec.stored_name, fallback="")
  if safe_stored == "" || !@plugin_kit.is_safe_relative_path(safe_stored) {
    send_err_code(conn, 404, "NOT_FOUND", "文件不存在")
    return
  }
  let full_path = "\{self.config.uploads_dir}/\{safe_stored}"
  let data = @fs.read_file(full_path) catch {
    _ => {
      send_err_code(conn, 404, "NOT_FOUND", "文件内容已丢失")
      return
    }
  }
  let bytes = data.binary()
  let force_download = query.get("download").unwrap_or("") == "1"
  let can_inline = !force_download &&
    rec.kind == "image" &&
    @plugin_kit.is_safe_inline_mime(rec.mime_type)

  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
  headers[@http.CaseInsensitiveString("Cache-Control")] = "private, max-age=86400"
  if can_inline {
    headers[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "inline",
      rec.original_name,
    )
    headers[@http.CaseInsensitiveString("Content-Security-Policy")] = "default-src 'none'; sandbox"
  } else {
    headers[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      rec.original_name,
    )
  }
  @plugin_kit.send_bytes(
    conn,
    200,
    bytes,
    content_type=if rec.mime_type == "" {
      "application/octet-stream"
    } else {
      rec.mime_type
    },
    extra_headers=headers,
    is_head~,
  )
}

///|
async fn AppState::handle_portal_endpoint(
  self : AppState,
  portal_segs : Array[String],
  req : @http.Request,
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  try {
  // portal_segs starts after "portal" (e.g. [] for /portal, ["lookup"] for /portal/lookup)

  // GET /portal
  if portal_segs.is_empty() && req.meth == @http.Get {
    drain_body(body_reader)
    let res : Map[String, Json] = Map([])
    res["portal"] = self.store.get_portal_settings().to_json()
    res["queues"] = Json::array(self.store.list_queues().map(q => q.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(res))
    return
  }

  // POST /portal
  if portal_segs.is_empty() && req.meth == @http.Post {
    let portal = self.store.get_portal_settings()
    if !portal.enabled {
      drain_body(body_reader)
      send_err_code(
        conn,
        403,
        "PORTAL_DISABLED",
        "对外自助提单门户当前已关闭",
      )
      return
    }
    let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
    let title = json_str(body, "title", "").trim().to_owned()
    if title.length() < 2 || title.length() > 200 {
      raise @plugin_kit.BadRequest(
        "INVALID_TITLE",
        "请输入 2 到 200 字的问题标题",
      )
    }
    let description = json_str(body, "description", "").trim().to_owned()
    if description.length() < 5 || description.length() > 10000 {
      raise @plugin_kit.BadRequest(
        "INVALID_DESCRIPTION",
        "请提供至少 5 字的详细问题描述",
      )
    }
    let requester_name = json_str(body, "requesterName", "").trim().to_owned()
    if requester_name == "" || requester_name.length() > 60 {
      raise @plugin_kit.BadRequest("INVALID_NAME", "请输入您的联系人姓名")
    }
    let requester_email = json_str(body, "requesterEmail", "").trim().to_owned()
    if !is_valid_email(requester_email) {
      raise @plugin_kit.BadRequest("INVALID_EMAIL", "请输入有效的联系邮箱")
    }
    let raw_prio = json_str(body, "priority", "normal")
    let priority = if is_valid_priority(raw_prio) { raw_prio } else { "normal" }
    let req_qid = json_str(body, "queueId", "").trim().to_owned()
    let target_qid = if req_qid != "" { req_qid } else { portal.default_queue_id }

    let auto = self.store.auto_assign_for_queue(target_qid)
    let mut assignee_id : Int32? = None
    let mut assignee_name = ""
    let mut assignee_avatar = ""
    if auto is Some(a) {
      assignee_id = Some(a.assignee_id)
      let resolved = self.resolve_users([a.assignee_id])
      match resolved.get(a.assignee_id) {
        Some(u) => {
          assignee_name = u.nickname
          assignee_avatar = u.avatar
        }
        None => assignee_name = "用户#\{a.assignee_id}"
      }
    }

    let attachments = parse_attachments_from_body(body, 6)
    let ticket = self.store.create_ticket(
      title,
      description,
      priority~,
      queue_id=target_qid,
      source="portal",
      requester_type="external",
      requester_id=None,
      requester_name~,
      requester_email~,
      assignee_id~,
      assignee_name~,
      assignee_avatar~,
      attachments~,
    )

    if auto is Some(a) {
      let _ = self.store.add_ticket_comment(
        ticket.id,
        "internal",
        "system",
        None,
        "系统",
        "系统自动分派给 \{assignee_name}（策略：\{assign_strategy_label_zh(a.strategy)}）",
      )
      self.notify_auto_assigned_ticket(ticket, a.strategy)
    } else {
      self.notify_new_ticket(ticket)
    }

    let res : Map[String, Json] = Map([])
    res["ticketNo"] = Json::string(ticket.ticket_no)
    res["trackToken"] = Json::string(ticket.track_token)
    res["trackUrl"] = Json::string("/apps/helpdesk/track/\{ticket.track_token}")
    @plugin_kit.send_json(conn, 201, Json::object(res))
    return
  }

  // POST /portal/lookup
  if portal_segs.length() == 1 &&
    portal_segs[0] == "lookup" &&
    req.meth == @http.Post {
    let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
    let track_token = json_str(body, "trackToken", "").trim().to_owned()
    if track_token == "" {
      raise @plugin_kit.BadRequest("BAD_REQUEST", "请输入有效的查询码")
    }
    let ticket_no = json_str(body, "ticketNo", "").trim().to_owned()
    let view = if ticket_no != "" {
      self.store.lookup_public_ticket(ticket_no, track_token)
    } else {
      self.store.get_public_ticket_by_token(track_token)
    }
    match view {
      Some(v) => {
        let res : Map[String, Json] = Map([])
        res["ticket"] = v.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
      }
      None =>
        send_err_code(
          conn,
          404,
          "NOT_FOUND",
          "未找到匹配的工单，请核对工单号与查询码",
        )
    }
    return
  }

  // POST /portal/upload
  if portal_segs.length() == 1 &&
    portal_segs[0] == "upload" &&
    req.meth == @http.Post {
    let portal = self.store.get_portal_settings()
    if !portal.enabled {
      drain_body(body_reader)
      send_err_code(
        conn,
        403,
        "PORTAL_DISABLED",
        "对外门户已关闭，暂不支持上传",
      )
      return
    }
    let saved = self.handle_multipart_upload(
      req,
      body_reader,
      max_bytes=10 * 1024 * 1024,
    )
    let res : Map[String, Json] = Map([])
    res["file"] = saved.to_json()
    @plugin_kit.send_json(conn, 201, Json::object(res))
    return
  }

  // GET /portal/faq-suggest
  if portal_segs.length() == 1 &&
    portal_segs[0] == "faq-suggest" &&
    req.meth == @http.Get {
    drain_body(body_reader)
    let q = query.get("q").unwrap_or("")
    let qid = match query.get("queueId") {
      Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
      _ => None
    }
    let items = self.store.suggest_public_faqs(q, qid)
    let res : Map[String, Json] = Map([])
    res["items"] = Json::array(
      items.map(f => f.to_public_suggestion_json()),
    )
    @plugin_kit.send_json(conn, 200, Json::object(res))
    return
  }

  // POST /portal/faq-helpful/:id
  if portal_segs.length() == 2 &&
    portal_segs[0] == "faq-helpful" &&
    req.meth == @http.Post {
    drain_body(body_reader)
    match self.store.increment_faq_helpful(portal_segs[1]) {
      Some(faq) => {
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        res["helpfulCount"] = Json::number(faq.helpful_count.to_double())
        @plugin_kit.send_json(conn, 200, Json::object(res))
      }
      None => send_err_code(conn, 404, "NOT_FOUND", "FAQ 不存在或未公开")
    }
    return
  }

  drain_body(body_reader)
  send_err_code(conn, 404, "NOT_FOUND", "Portal endpoint not found")
  } catch {
    err => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(err))
    }
  }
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
          "/apps/helpdesk",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/helpdesk",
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

  // POST /api/downloads/sign (sign attachment into 60s one-time download short link)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    segs[2] == "sign" &&
    req.meth == @http.Post {
    try {
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let file_id = json_str(body, "fileId", "").trim().to_owned()
      if file_id == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "缺少 fileId")
      }
      let rec = match self.store.get_uploaded_file(file_id) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("文件不存在")
      }
      let safe_stored = @plugin_kit.sanitize_filename(
        rec.stored_name,
        fallback="",
      )
      let full_path = "\{self.config.uploads_dir}/\{safe_stored}"
      let token = self.downloads.create_file(
        rec.original_name,
        full_path,
        mime=rec.mime_type,
        inline=false,
        ttl_ms=60_000L,
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/helpdesk/api/downloads/\{token}")
      res["filename"] = Json::string(rec.original_name)
      res["expiresIn"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
    } catch {
      err => send_err(conn, @plugin_kit.to_api_fail(err))
    }
    return
  }

  // GET / HEAD /api/downloads/:token (60s one-time download short link; 2nd GET returns 404)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let is_head = req.meth == @http.Head
    self.downloads.serve(segs[2], conn, consume=!is_head, is_head~)
    return
  }

  // GET / HEAD /api/uploads/:id (serves raster images / attachments referenced by DB URLs)
  if segs.length() == 3 &&
    segs[1] == "uploads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    self.serve_uploaded_file(segs[2], query, req.meth == @http.Head, conn)
    return
  }

  // /api/portal* (backward-compatible public portal routes)
  if segs.length() >= 2 && segs[1] == "portal" {
    let rest : Array[String] = if segs.length() > 2 {
      segs[2:].to_owned()
    } else {
      []
    }
    self.handle_portal_endpoint(rest, req, query, body_reader, conn)
    return
  }

  // /api/public/*
  if segs.length() >= 3 && segs[1] == "public" {
    try {
      // /api/public/portal*
      if segs[2] == "portal" {
        let rest : Array[String] = if segs.length() > 3 {
          segs[3:].to_owned()
        } else {
          []
        }
        self.handle_portal_endpoint(rest, req, query, body_reader, conn)
        return
      }

      // GET / HEAD /api/public/uploads/:id
      if segs.length() == 4 &&
        segs[2] == "uploads" &&
        (req.meth == @http.Get || req.meth == @http.Head) {
        drain_body(body_reader)
        self.serve_uploaded_file(segs[3], query, req.meth == @http.Head, conn)
        return
      }

      // GET /api/public/track/:token
      if segs.length() == 4 && segs[2] == "track" && req.meth == @http.Get {
        drain_body(body_reader)
        match self.store.get_public_ticket_by_token(segs[3]) {
          Some(v) => {
            let res : Map[String, Json] = Map([])
            res["ticket"] = v.to_json()
            @plugin_kit.send_json(conn, 200, Json::object(res))
          }
          None => send_err_code(conn, 404, "NOT_FOUND", "工单不存在或查询码无效")
        }
        return
      }

      // POST /api/public/track/:token/reply
      if segs.length() == 5 &&
        segs[2] == "track" &&
        segs[4] == "reply" &&
        req.meth == @http.Post {
        let token = segs[3]
        let ticket_id = match
          self.store.get_ticket_internal_id_by_track_token(token) {
          Some(tid) => tid
          None => {
            drain_body(body_reader)
            send_err_code(conn, 404, "NOT_FOUND", "工单不存在或查询码无效")
            return
          }
        }
        let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
        let content = json_str(body, "content", "").trim().to_owned()
        let attachments = parse_attachments_from_body(body, 6)
        if content == "" && attachments.is_empty() {
          raise @plugin_kit.BadRequest(
            "BAD_REQUEST",
            "补充追问内容或附件不能为空",
          )
        }
        let pub_before = match self.store.get_public_ticket_by_token(token) {
          Some(v) => v
          None => raise @plugin_kit.NotFound("工单不存在")
        }
        if pub_before.status == "closed" {
          raise @plugin_kit.BadRequest(
            "TICKET_CLOSED",
            "该工单已关闭，如需继续支持请提交新工单",
          )
        }
        let raw_author = json_str(body, "authorName", "").trim().to_owned()
        let guest_name = if raw_author != "" {
          raw_author
        } else if pub_before.requester_name != "" {
          pub_before.requester_name
        } else {
          "访客"
        }
        let (_, updated_ticket) = self.store.add_ticket_comment(
          ticket_id,
          "public",
          "guest",
          None,
          guest_name,
          if content == "" { "（附件）" } else { content },
          attachments~,
        )
        self.notify_guest_follow_up(
          updated_ticket,
          guest_name,
          if content == "" { "上传了新附件" } else { content },
        )
        let res : Map[String, Json] = Map([])
        res["ticket"] = self.store
          .get_public_ticket_by_token(token)
          .unwrap()
          .to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // POST /api/public/track/:token/csat
      if segs.length() == 5 &&
        segs[2] == "track" &&
        segs[4] == "csat" &&
        req.meth == @http.Post {
        let token = segs[3]
        let ticket_id = match
          self.store.get_ticket_internal_id_by_track_token(token) {
          Some(tid) => tid
          None => {
            drain_body(body_reader)
            send_err_code(conn, 404, "NOT_FOUND", "工单不存在或查询码无效")
            return
          }
        }
        let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
        let score = json_int(body, "score", 0)
        if score < 1 || score > 5 {
          raise @plugin_kit.BadRequest("BAD_REQUEST", "请选择 1 到 5 星评分")
        }
        let comment = json_str(body, "comment", "")
        let _ = self.store.submit_ticket_csat(ticket_id, score, comment)
        let res : Map[String, Json] = Map([])
        res["ticket"] = self.store
          .get_public_ticket_by_token(token)
          .unwrap()
          .to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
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

  // ---- 2. Internal endpoints (Bearer Token Strictly Required -> 401) ----
  try {
    let user = self.authenticate_request(req.headers)

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => v.trim().to_owned()
        None => query.get("q").unwrap_or("").trim().to_owned()
      }
      let limit_raw = parse_search_non_neg_int(
        query.get("limit").unwrap_or("10"),
        10,
      )
      let limit = if limit_raw < 1 {
        1
      } else if limit_raw > 50 {
        50
      } else {
        limit_raw
      }
      let offset = parse_search_non_neg_int(
        query.get("cursor").unwrap_or("0"),
        0,
      )
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let all_entries : Array[Json] = []
      if raw_term != "" {
        let kw = raw_term.to_lower()
        // 1. Tickets (strictly filtered by list_tickets visibility: agents see all; members see own submitted only)
        let (visible_tickets, _) = self.store.list_tickets(user, view="all")
        for tk in visible_tickets {
          let hit = tk.ticket_no.to_lower().contains(kw) ||
            tk.title.to_lower().contains(kw) ||
            tk.description.to_lower().contains(kw) ||
            tk.requester_name.to_lower().contains(kw) ||
            tk.requester_email.to_lower().contains(kw) ||
            tk.queue_name.to_lower().contains(kw) ||
            tk.assignee_name.to_lower().contains(kw)
          if !hit {
            continue
          }
          let tags : Array[Json] = []
          tags.push(ticket_status_tag(tk.status, is_en))
          if tk.queue_name != "" {
            tags.push(make_search_tag(tk.queue_name, "muted"))
          }
          if tk.sla_status.overall == "breached" {
            tags.push(
              make_search_tag(
                if is_en { "SLA Breached" } else { "SLA 超时" },
                "danger",
              ),
            )
          } else if tk.priority == "urgent" {
            tags.push(
              make_search_tag(if is_en { "Urgent" } else { "紧急" }, "danger"),
            )
          } else if tk.priority == "high" {
            tags.push(
              make_search_tag(if is_en { "High" } else { "高优" }, "warning"),
            )
          }

          let open_query : Map[String, Json] = Map([])
          open_query["ticket_id"] = Json::string(tk.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let title = if tk.ticket_no != "" {
            "\{tk.ticket_no} \{tk.title}"
          } else {
            tk.title
          }
          let desc_base = clean_search_snippet(tk.description, 140)
          let desc = if desc_base != "" {
            desc_base
          } else if tk.requester_name != "" {
            if is_en {
              "Requester: \{tk.requester_name}"
            } else {
              "提交人：\{tk.requester_name}"
            }
          } else {
            ""
          }
          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(tk.id)
          entry["title"] = Json::string(title)
          entry["desc"] = Json::string(desc)
          entry["activity"] = Json::string(format_search_activity(tk.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }

        // 2. FAQ Knowledge Articles (agents only, matching /api/faqs & SettingsView permission)
        if user.is_agent {
          let faqs = self.store.list_faqs(published_only=false)
          for faq in faqs {
            let hit = faq.title.to_lower().contains(kw) ||
              faq.content.to_lower().contains(kw) ||
              faq.keywords.to_lower().contains(kw)
            if !hit {
              continue
            }
            let tags : Array[Json] = []
            tags.push(
              make_search_tag(if is_en { "FAQ" } else { "知识库" }, "info"),
            )
            if faq.published {
              tags.push(
                make_search_tag(
                  if is_en { "Published" } else { "已发布" },
                  "success",
                ),
              )
            } else {
              tags.push(
                make_search_tag(if is_en { "Draft" } else { "未发布" }, "muted"),
              )
            }
            let open_query : Map[String, Json] = Map([])
            open_query["tab"] = Json::string("settings")
            open_query["faq_id"] = Json::string(faq.id)
            let open_obj : Map[String, Json] = Map([])
            open_obj["key"] = Json::string("home")
            open_obj["query"] = Json::object(open_query)

            let entry : Map[String, Json] = Map([])
            entry["id"] = Json::string("faq:\{faq.id}")
            entry["title"] = Json::string(faq.title)
            entry["desc"] = Json::string(clean_search_snippet(faq.content, 140))
            entry["activity"] = Json::string(
              format_search_activity(faq.updated_at),
            )
            entry["icon"] = Json::string("")
            entry["tags"] = Json::array(tags)
            entry["open"] = Json::object(open_obj)
            all_entries.push(Json::object(entry))
          }
        }
      }

      let entries : Array[Json] = []
      let end_idx = if offset + limit < all_entries.length() {
        offset + limit
      } else {
        all_entries.length()
      }
      if offset < end_idx {
        for i = offset; i < end_idx; i = i + 1 {
          entries.push(all_entries[i])
        }
      }
      let has_more = entries.length() > 0 && all_entries.length() > offset + limit
      let res : Map[String, Json] = Map([])
      res["entries"] = Json::array(entries)
      res["isPaginated"] = Json::boolean(has_more)
      res["cursor"] = if has_more {
        Json::string((offset + limit).to_string())
      } else {
        Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      if user.is_agent {
        self.store.record_known_admin_agent_id(user.userid)
      }
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["queues"] = Json::array(self.store.list_queues().map(q => q.to_json()))
      res["slaPolicies"] = Json::array(
        self.store.list_sla_policies().map(p => p.to_json()),
      )
      res["cannedResponses"] = if user.is_agent {
        Json::array(self.store.list_canned_responses().map(c => c.to_json()))
      } else {
        Json::array([])
      }
      res["faqs"] = if user.is_agent {
        Json::array(self.store.list_faqs().map(f => f.to_json()))
      } else {
        Json::array([])
      }
      res["portalSettings"] = self.store.get_portal_settings().to_json()
      res["botReady"] = Json::boolean(bot.token is Some(_))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports (SheetJS .xlsx / CSV base64 -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      require_agent(user)
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "helpdesk-tickets.xlsx")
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
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/helpdesk/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/uploads (authenticated attachment upload)
    if segs.length() == 2 && segs[1] == "uploads" && req.meth == @http.Post {
      let saved = self.handle_multipart_upload(
        req,
        body_reader,
        max_bytes=10 * 1024 * 1024,
      )
      let res : Map[String, Json] = Map([])
      res["file"] = saved.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET /api/tickets & POST /api/tickets
    if segs.length() == 2 && segs[1] == "tickets" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let view = query
            .get("view")
            .unwrap_or(if user.is_agent { "all" } else { "submitted" })
          let status = query.get("status").unwrap_or("all")
          let priority = query.get("priority").unwrap_or("all")
          let queue_id = query.get("queueId").unwrap_or("all")
          let keyword = query.get("keyword").unwrap_or("")
          let (items, counts) = self.store.list_tickets(
            user,
            view~,
            status~,
            priority~,
            queue_id~,
            keyword~,
          )
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(tk => tk.to_json()))
          res["total"] = Json::number(items.length().to_double())
          res["counts"] = counts.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let title = json_str(body, "title", "").trim().to_owned()
          if title.length() < 2 || title.length() > 200 {
            raise @plugin_kit.BadRequest(
              "INVALID_TITLE",
              "工单标题需为 2 到 200 个字符",
            )
          }
          let description = json_str(body, "description", "").trim().to_owned()
          if description.length() > 10000 {
            raise @plugin_kit.BadRequest(
              "INVALID_DESCRIPTION",
              "工单描述不能超过 10000 字符",
            )
          }
          let raw_prio = json_str(body, "priority", "normal")
          let priority = if is_valid_priority(raw_prio) {
            raw_prio
          } else {
            "normal"
          }
          let req_qid = json_str(body, "queueId", "").trim().to_owned()
          let queues = self.store.list_queues()
          let resolved_qid = if req_qid != "" {
            req_qid
          } else if !queues.is_empty() {
            queues[0].id
          } else {
            "q_tech"
          }

          let mut assignee_id : Int32? = None
          let mut assignee_name = ""
          let mut assignee_avatar = ""
          let mut auto_strategy : String? = None

          if user.is_agent &&
            json_opt_int(body, "assigneeId") is Some(aid) &&
            aid > 0 {
            assignee_id = Some(aid)
          } else if self.store.auto_assign_for_queue(resolved_qid) is Some(auto) {
            assignee_id = Some(auto.assignee_id)
            auto_strategy = Some(auto.strategy)
          }

          if assignee_id is Some(aid) {
            let resolved = self.resolve_users(
              [aid],
              operator_token=Some(user.token),
            )
            match resolved.get(aid) {
              Some(u) => {
                assignee_name = u.nickname
                assignee_avatar = u.avatar
              }
              None => assignee_name = "用户#\{aid}"
            }
          }

          let attachments = parse_attachments_from_body(body, 10)
          let ticket = self.store.create_ticket(
            title,
            description,
            priority~,
            queue_id=resolved_qid,
            source="internal",
            requester_type="internal",
            requester_id=Some(user.userid),
            requester_name=user.nickname,
            requester_email=user.email,
            requester_avatar=user.avatar,
            assignee_id~,
            assignee_name~,
            assignee_avatar~,
            attachments~,
          )

          if auto_strategy is Some(strat) && assignee_id is Some(_) {
            let _ = self.store.add_ticket_comment(
              ticket.id,
              "internal",
              "system",
              None,
              "系统",
              "系统自动分派给 \{assignee_name}（策略：\{assign_strategy_label_zh(strat)}）",
            )
            self.notify_auto_assigned_ticket(
              ticket,
              strat,
              operator_token=Some(user.token),
            )
          } else {
            self.notify_new_ticket(ticket, operator_token=Some(user.token))
          }

          let res : Map[String, Json] = Map([])
          res["ticket"] = ticket.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET /api/tickets/export (CSV short-link compatibility)
    if segs.length() == 3 &&
      segs[1] == "tickets" &&
      segs[2] == "export" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      require_agent(user)
      let view = query.get("view").unwrap_or("all")
      let status = query.get("status").unwrap_or("all")
      let priority = query.get("priority").unwrap_or("all")
      let queue_id = query.get("queueId").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let (items, _) = self.store.list_tickets(
        user,
        view~,
        status~,
        priority~,
        queue_id~,
        keyword~,
      )
      let csv = build_tickets_csv(items)
      let date_str = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
      let filename = "helpdesk-tickets-\{date_str}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
        ttl_ms=60_000L,
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/helpdesk/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["count"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / PATCH / DELETE /api/tickets/:id
    if segs.length() == 3 && segs[1] == "tickets" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let ticket = match self.store.get_ticket_by_id(id) {
            Some(t) => t
            None => raise @plugin_kit.NotFound("工单不存在")
          }
          if !can_user_view_ticket(user, ticket) {
            raise @plugin_kit.Forbidden("无权查看此工单")
          }
          let comments = self.store.get_ticket_comments(ticket.id, user.is_agent)
          let merged_from = if user.is_agent {
            self.store.list_merged_from_tickets(ticket.id)
          } else {
            []
          }
          let res : Map[String, Json] = Map([])
          res["ticket"] = ticket.to_json()
          res["comments"] = Json::array(comments.map(c => c.to_json()))
          res["mergedFrom"] = Json::array(merged_from.map(m => m.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          require_agent(user)
          let existing = match self.store.get_ticket_by_id(id) {
            Some(t) => t
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("工单不存在")
            }
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let status = json_opt_str(body, "status")
          if status is Some(s) && !is_valid_status(s) {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的工单状态")
          }
          let priority = json_opt_str(body, "priority")
          if priority is Some(p) && !is_valid_priority(p) {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的优先级")
          }

          let has_assignee_patch = body.contains("assigneeId")
          let assignee_id : Int32? = match body.get("assigneeId") {
            Some(Null) => None
            Some(Number(n, ..)) => {
              let v = n.to_int()
              if v > 0 { Some(v) } else { None }
            }
            Some(String(s)) =>
              match parse_int32(s) {
                Some(v) if v > 0 => Some(v)
                _ => None
              }
            _ => None
          }
          let mut assignee_name = json_opt_str(body, "assigneeName")
          let mut assignee_avatar = json_opt_str(body, "assigneeAvatar")
          if has_assignee_patch &&
            assignee_id is Some(aid) &&
            assignee_name is None {
            let resolved = self.resolve_users(
              [aid],
              operator_token=Some(user.token),
            )
            match resolved.get(aid) {
              Some(u) => {
                assignee_name = Some(u.nickname)
                if assignee_avatar is None {
                  assignee_avatar = Some(u.avatar)
                }
              }
              None => assignee_name = Some("用户#\{aid}")
            }
          }

          let updated = match
            self.store.update_ticket(
              existing.id,
              title=json_opt_str(body, "title"),
              description=json_opt_str(body, "description"),
              status~,
              priority~,
              queue_id=json_opt_str(body, "queueId"),
              has_assignee_patch~,
              assignee_id~,
              assignee_name~,
              assignee_avatar~,
            ) {
            Some(t) => t
            None => raise @plugin_kit.NotFound("工单不存在")
          }

          if has_assignee_patch &&
            assignee_id is Some(aid) &&
            existing.assignee_id != Some(aid) {
            self.notify_ticket_assigned(
              updated,
              user.nickname,
              operator_token=Some(user.token),
            )
          } else {
            let extra : Array[Int32] = []
            if existing.assignee_id is Some(a1) {
              extra.push(a1)
            }
            if updated.assignee_id is Some(a2) {
              extra.push(a2)
            }
            self.refresh_all_agent_badges(extra_user_ids=extra)
          }

          let res : Map[String, Json] = Map([])
          res["ticket"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          require_agent(user)
          let existing = match self.store.get_ticket_by_id(id) {
            Some(t) => t
            None => raise @plugin_kit.NotFound("工单不存在")
          }
          if !self.store.delete_ticket(existing.id) {
            raise @plugin_kit.NotFound("工单不存在")
          }
          let extra : Array[Int32] = match existing.assignee_id {
            Some(aid) => [aid]
            None => []
          }
          self.refresh_all_agent_badges(extra_user_ids=extra)
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/tickets/:id/comments
    if segs.length() == 4 &&
      segs[1] == "tickets" &&
      segs[3] == "comments" &&
      req.meth == @http.Post {
      let ticket = match self.store.get_ticket_by_id(segs[2]) {
        Some(t) => t
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("工单不存在")
        }
      }
      if !can_user_view_ticket(user, ticket) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权操作此工单")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
      let content = json_str(body, "content", "").trim().to_owned()
      let attachments = parse_attachments_from_body(body, 10)
      if content == "" && attachments.is_empty() {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "回复内容或附件不能为空")
      }
      // Security: non-agents can NEVER post internal notes
      let visibility = if user.is_agent &&
        json_str(body, "visibility", "public") == "internal" {
        "internal"
      } else {
        "public"
      }
      let (comment, updated) = self.store.add_ticket_comment(
        ticket.id,
        visibility,
        if user.is_agent { "agent" } else { "requester" },
        Some(user.userid),
        user.nickname,
        author_avatar=user.avatar,
        if content == "" { "（附件）" } else { content },
        attachments~,
      )
      let res : Map[String, Json] = Map([])
      res["comment"] = comment.to_json()
      res["ticket"] = updated.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/tickets/:id/merge
    if segs.length() == 4 &&
      segs[1] == "tickets" &&
      segs[3] == "merge" &&
      req.meth == @http.Post {
      require_agent(user)
      let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
      let target_id = json_str(body, "targetTicketId", "").trim().to_owned()
      if target_id == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请选择要合并到的主工单")
      }
      let public_note = json_str(body, "publicNote", "")
      let (src_ticket, tgt_ticket) = self.store.merge_ticket_into_target(
        segs[2],
        target_id,
        user.userid,
        user.nickname,
        operator_avatar=user.avatar,
        public_note~,
      )
      let extra : Array[Int32] = []
      if src_ticket.assignee_id is Some(a1) {
        extra.push(a1)
      }
      if tgt_ticket.assignee_id is Some(a2) {
        extra.push(a2)
      }
      self.refresh_all_agent_badges(extra_user_ids=extra)

      let tgt_obj : Map[String, Json] = Map([])
      tgt_obj["id"] = Json::string(tgt_ticket.id)
      tgt_obj["ticketNo"] = Json::string(tgt_ticket.ticket_no)
      tgt_obj["title"] = Json::string(tgt_ticket.title)
      tgt_obj["status"] = Json::string(tgt_ticket.status)
      let res : Map[String, Json] = Map([])
      res["ticket"] = src_ticket.to_json()
      res["targetTicket"] = Json::object(tgt_obj)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/tickets/:id/csat
    if segs.length() == 4 &&
      segs[1] == "tickets" &&
      segs[3] == "csat" &&
      req.meth == @http.Post {
      let ticket = match self.store.get_ticket_by_id(segs[2]) {
        Some(t) => t
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("工单不存在")
        }
      }
      if !can_user_view_ticket(user, ticket) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权评价此工单")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let score = json_int(body, "score", 0)
      if score < 1 || score > 5 {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请选择 1 到 5 星评分")
      }
      let comment = json_str(body, "comment", "")
      let updated = match
        self.store.submit_ticket_csat(ticket.id, score, comment) {
        Some(t) => t
        None => raise @plugin_kit.NotFound("工单不存在")
      }
      let res : Map[String, Json] = Map([])
      res["ticket"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/tickets/:id/tasks
    if segs.length() == 4 && segs[1] == "tickets" && segs[3] == "tasks" {
      require_agent(user)
      let ticket = match self.store.get_ticket_by_id(segs[2]) {
        Some(t) => t
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("工单不存在")
        }
      }
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let links = self.store.list_ticket_task_links(ticket.id)
          let tasks : Array[EnrichedTicketTaskLink] = []
          for l in links {
            tasks.push(self.enrich_task_link(l, Some(user.token)))
          }
          let res : Map[String, Json] = Map([])
          res["tasks"] = Json::array(tasks.map(t => t.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let task_id = json_int(body, "taskId", 0)
          if task_id <= 0 {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "请输入有效的任务 ID",
            )
          }
          let live = match
            self.get_dootask_task_one(Some(user.token), task_id) {
            Some(l) => l
            None =>
              raise @plugin_kit.NotFound(
                "未找到该任务或当前账号无访问权限",
              )
          }
          let (link, created) = self.store.link_ticket_task(
            ticket.id,
            live.id,
            live.name,
            live.project_id,
            live.project_name,
            Some(user.userid),
          )
          if created {
            let _ = self.store.add_ticket_comment(
              ticket.id,
              "internal",
              "agent",
              Some(user.userid),
              user.nickname,
              author_avatar=user.avatar,
              "关联了研发任务 #\{live.id} \{live.name}",
            )
          }
          let enriched : EnrichedTicketTaskLink = {
            id: link.id,
            ticket_id: link.ticket_id,
            task_id: link.task_id,
            task_title: link.task_title,
            project_id: link.project_id,
            project_name: link.project_name,
            linked_by: link.linked_by,
            created_at: link.created_at,
            accessible: true,
            completed: live.completed,
            complete_at: live.complete_at,
            flow_item_name: live.flow_item_name,
            column_name: live.column_name,
            assignees: live.assignees,
            updated_at: live.updated_at,
          }
          let res : Map[String, Json] = Map([])
          res["task"] = enriched.to_json()
          res["alreadyLinked"] = Json::boolean(!created)
          @plugin_kit.send_json(
            conn,
            if created { 201 } else { 200 },
            Json::object(res),
          )
          return
        }
        _ => ()
      }
    }

    // DELETE /api/tickets/:id/tasks/:taskId
    if segs.length() == 5 &&
      segs[1] == "tickets" &&
      segs[3] == "tasks" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      require_agent(user)
      let ticket = match self.store.get_ticket_by_id(segs[2]) {
        Some(t) => t
        None => raise @plugin_kit.NotFound("工单不存在")
      }
      let task_id = match parse_int32(segs[4]) {
        Some(tid) if tid > 0 => tid
        _ => raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的任务 ID")
      }
      if !self.store.unlink_ticket_task(ticket.id, task_id) {
        raise @plugin_kit.NotFound("未找到该关联记录")
      }
      let res : Map[String, Json] = Map([])
      res["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/analytics
    if segs.length() == 2 && segs[1] == "analytics" && req.meth == @http.Get {
      drain_body(body_reader)
      require_agent(user)
      let res : Map[String, Json] = Map([])
      res["analytics"] = self.store.get_analytics_summary().to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/settings
    if segs.length() == 2 && segs[1] == "settings" && req.meth == @http.Get {
      drain_body(body_reader)
      require_agent(user)
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["queues"] = Json::array(self.store.list_queues().map(q => q.to_json()))
      res["slaPolicies"] = Json::array(
        self.store.list_sla_policies().map(p => p.to_json()),
      )
      res["cannedResponses"] = Json::array(
        self.store.list_canned_responses().map(c => c.to_json()),
      )
      res["portalSettings"] = self.store.get_portal_settings().to_json()
      res["botReady"] = Json::boolean(bot.token is Some(_))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT /api/settings/sla
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "sla" &&
      req.meth == @http.Put {
      require_agent(user)
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let items : Array[SlaPolicy] = []
      match body.get("policies") {
        Some(Array(arr)) =>
          for item in arr {
            if item is Object(m) {
              let prio = json_str(m, "priority", "")
              let fr = json_int(m, "firstResponseMinutes", 0)
              let res_m = json_int(m, "resolutionMinutes", 0)
              if is_valid_priority(prio) && fr > 0 && res_m > 0 {
                items.push({
                  priority: prio,
                  first_response_minutes: fr,
                  resolution_minutes: res_m,
                })
              }
            }
          }
        _ => ()
      }
      if items.is_empty() {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "请提供有效的 SLA 策略配置")
      }
      let updated = self.store.update_sla_policies(items)
      let res : Map[String, Json] = Map([])
      res["slaPolicies"] = Json::array(updated.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT /api/settings/portal
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "portal" &&
      req.meth == @http.Put {
      require_agent(user)
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let updated = self.store.update_portal_settings(body)
      let res : Map[String, Json] = Map([])
      res["portalSettings"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/settings/portal-logo (strictly raster images only, <= 2MB, SVG rejected 400!)
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "portal-logo" &&
      req.meth == @http.Post {
      require_agent(user)
      let saved = self.handle_multipart_upload(
        req,
        body_reader,
        allowed_exts=[".png", ".jpg", ".jpeg", ".webp", ".gif"],
        max_bytes=2 * 1024 * 1024,
        is_logo=true,
      )
      let res : Map[String, Json] = Map([])
      res["logoUrl"] = Json::string(saved.url)
      res["file"] = saved.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/settings/test-notify
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "test-notify" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      require_agent(user)
      self.store.record_known_admin_agent_id(user.userid)
      let md = [
        "**【工单中心】机器人通知测试**",
        "- **触发人**：\{user.nickname}",
        "- **状态**：机器人通知通道运行正常，新工单与 SLA 告警将实时推送至此对话。",
        "",
        build_open_ticket_card(None, "打开工单中心", app_id=self.config.app_id),
      ].join("\n")
      let ok = self.notify_user(
        user.userid,
        md,
        operator_token=Some(user.token),
      )
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(ok)
      res["botReady"] = Json::boolean(bot.token is Some(_))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/queues
    if segs.length() == 2 && segs[1] == "queues" {
      require_agent(user)
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let res : Map[String, Json] = Map([])
          res["queues"] = Json::array(
            self.store.list_queues().map(q => q.to_json()),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let name = json_str(body, "name", "").trim().to_owned()
          if name == "" {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "队列名称不能为空")
          }
          let queue = self.store.create_queue(
            name,
            description=json_str(body, "description", ""),
            color=json_str(body, "color", "#84C56A"),
            assign_mode=json_str(body, "assignMode", "manual"),
            agent_user_ids=json_int_array(body, "agentUserIds").unwrap_or([]),
          )
          let res : Map[String, Json] = Map([])
          res["queue"] = queue.to_json()
          res["queues"] = Json::array(
            self.store.list_queues().map(q => q.to_json()),
          )
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PATCH / DELETE /api/queues/:id
    if segs.length() == 3 && segs[1] == "queues" {
      require_agent(user)
      let qid = segs[2]
      match req.meth {
        @http.Patch => {
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let queue = match self.store.update_queue(qid, body) {
            Some(q) => q
            None => raise @plugin_kit.NotFound("队列不存在")
          }
          let res : Map[String, Json] = Map([])
          res["queue"] = queue.to_json()
          res["queues"] = Json::array(
            self.store.list_queues().map(q => q.to_json()),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !self.store.delete_queue(qid) {
            raise @plugin_kit.NotFound("队列不存在")
          }
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          res["queues"] = Json::array(
            self.store.list_queues().map(q => q.to_json()),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / POST /api/canned
    if segs.length() == 2 && segs[1] == "canned" {
      require_agent(user)
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let res : Map[String, Json] = Map([])
          res["cannedResponses"] = Json::array(
            self.store.list_canned_responses().map(c => c.to_json()),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
          let title = json_str(body, "title", "").trim().to_owned()
          let content = json_str(body, "content", "").trim().to_owned()
          if title == "" || content == "" {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "标题与回复内容不能为空")
          }
          let item = self.store.create_canned_response(
            title,
            content,
            category=json_str(body, "category", "通用"),
          )
          let res : Map[String, Json] = Map([])
          res["item"] = item.to_json()
          res["cannedResponses"] = Json::array(
            self.store.list_canned_responses().map(c => c.to_json()),
          )
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PATCH / DELETE /api/canned/:id
    if segs.length() == 3 && segs[1] == "canned" {
      require_agent(user)
      let cid = segs[2]
      match req.meth {
        @http.Patch => {
          let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
          let item = match self.store.update_canned_response(cid, body) {
            Some(c) => c
            None => raise @plugin_kit.NotFound("快捷回复不存在")
          }
          let res : Map[String, Json] = Map([])
          res["item"] = item.to_json()
          res["cannedResponses"] = Json::array(
            self.store.list_canned_responses().map(c => c.to_json()),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !self.store.delete_canned_response(cid) {
            raise @plugin_kit.NotFound("快捷回复不存在")
          }
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          res["cannedResponses"] = Json::array(
            self.store.list_canned_responses().map(c => c.to_json()),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / POST /api/faqs
    if segs.length() == 2 && segs[1] == "faqs" {
      require_agent(user)
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let res : Map[String, Json] = Map([])
          res["faqs"] = Json::array(self.store.list_faqs().map(f => f.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let title = json_str(body, "title", "").trim().to_owned()
          let content = json_str(body, "content", "").trim().to_owned()
          if title == "" || content == "" {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "FAQ 标题与解决方案正文不能为空",
            )
          }
          let qid = match json_opt_str(body, "queueId") {
            Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
            _ => None
          }
          let published = json_bool(body, "published", true)
          let faq = self.store.create_faq(
            title,
            content,
            keywords=json_str(body, "keywords", ""),
            queue_id=qid,
            published~,
            updated_by=Some(user.userid),
          )
          let res : Map[String, Json] = Map([])
          res["faq"] = faq.to_json()
          res["faqs"] = Json::array(self.store.list_faqs().map(f => f.to_json()))
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PATCH / DELETE /api/faqs/:id
    if segs.length() == 3 && segs[1] == "faqs" {
      require_agent(user)
      let fid = segs[2]
      match req.meth {
        @http.Patch => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let faq = match
            self.store.update_faq(fid, body, updated_by=Some(user.userid)) {
            Some(f) => f
            None => raise @plugin_kit.NotFound("FAQ 不存在")
          }
          let res : Map[String, Json] = Map([])
          res["faq"] = faq.to_json()
          res["faqs"] = Json::array(self.store.list_faqs().map(f => f.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !self.store.delete_faq(fid) {
            raise @plugin_kit.NotFound("FAQ 不存在")
          }
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          res["faqs"] = Json::array(self.store.list_faqs().map(f => f.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/faqs/:id/use
    if segs.length() == 4 &&
      segs[1] == "faqs" &&
      segs[3] == "use" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      require_agent(user)
      let faq = match self.store.increment_faq_usage(segs[2]) {
        Some(f) => f
        None => raise @plugin_kit.NotFound("FAQ 不存在")
      }
      let res : Map[String, Json] = Map([])
      res["faq"] = faq.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/users/resolve
    if segs.length() == 3 &&
      segs[1] == "users" &&
      segs[2] == "resolve" &&
      req.meth == @http.Post {
      require_agent(user)
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let raw_ids = json_int_array(body, "userIds").unwrap_or([])
      let limited = if raw_ids.length() > 50 {
        raw_ids[:50].to_owned()
      } else {
        raw_ids
      }
      let resolved = self.resolve_users(limited, operator_token=Some(user.token))
      let users_obj : Map[String, Json] = Map([])
      for uid, u in resolved {
        users_obj[uid.to_string()] = u.to_json()
      }
      let res : Map[String, Json] = Map([])
      res["users"] = Json::object(users_obj)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/projects
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "projects" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      require_agent(user)
      let projects = self.list_dootask_projects(Some(user.token))
      let res : Map[String, Json] = Map([])
      res["projects"] = Json::array(projects.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/tasks
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "tasks" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      require_agent(user)
      let pid : Int32? = match query.get("project_id") {
        Some(s) =>
          match parse_int32(s) {
            Some(v) if v > 0 => Some(v)
            _ => None
          }
        None => None
      }
      let kw = query.get("keyword")
      let tasks = self.list_dootask_tasks(Some(user.token), pid, kw)
      let res : Map[String, Json] = Map([])
      res["tasks"] = Json::array(tasks.map(t => t.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found: \{api_path}")
  } catch {
    err => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(err))
    }
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    _ => ()
  }
}
