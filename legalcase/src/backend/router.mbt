///|
/// Shared application state and HTTP router for the Legal Case MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  notify_user_hook : ((Int32, String) -> Bool)?
  badge_hook : ((Int32, Int32) -> Unit)?
  departments_hook : ((String?) -> Array[DepartmentLite])?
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
    notify_user_hook: None,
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
async fn read_raw_body_and_json(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 8 * 1024 * 1024,
) -> (String, Map[String, Json]) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ("", Map([]))
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为有效 JSON")
  }
  match parsed {
    Object(m) => (trimmed, m)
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
fn parse_parties_input(body : Map[String, Json]) -> Array[PartyInput] {
  let out : Array[PartyInput] = []
  if body.get("parties") is Some(Array(arr)) {
    for item in arr {
      if item is Object(m) {
        out.push({
          role: json_str(m, "role", "applicant"),
          name: json_str(m, "name", ""),
          entity_type: json_str(m, "entityType", "company"),
          identifier: json_str(m, "identifier", ""),
          contact_info: json_str(m, "contactInfo", ""),
          is_adverse: json_bool(m, "isAdverse", false),
          notes: json_str(m, "notes", ""),
        })
      }
    }
  }
  out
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
  let nick = u.nickname.trim().to_owned()
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  let bindings = self.store.get_user_role_bindings(u.userid)
  let mut db_admin = false
  let mut db_head = false
  let mut db_compliance = false
  let mut db_auditor = false
  let mut db_export_priv = false
  let mut db_share_ext = false
  for b in bindings {
    if b.can_export_privileged {
      db_export_priv = true
    }
    if b.can_share_external {
      db_share_ext = true
    }
    match b.role {
      "admin" => db_admin = true
      "legal_head" => db_head = true
      "compliance" => db_compliance = true
      "auditor" => db_auditor = true
      _ => ()
    }
  }
  let is_admin = u.is_admin || db_admin
  let is_legal_head = is_admin ||
    db_head ||
    self.config.head_user_ids.contains(u.userid)
  let is_compliance = is_admin ||
    db_compliance ||
    self.config.compliance_user_ids.contains(u.userid)
  let is_auditor = is_admin ||
    db_auditor ||
    self.config.auditor_user_ids.contains(u.userid)
  if is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin,
    is_legal_head,
    is_compliance,
    is_auditor,
    can_export_privileged: is_admin || db_export_priv,
    can_share_external: is_admin || is_legal_head || db_share_ext,
    token: u.token,
  }
}

///|
fn AppState::build_case_detail_json(
  self : AppState,
  user : AuthUser,
  c : CaseRecord,
) -> Json raise @plugin_kit.ApiFail {
  let (can_read, can_priv) = self.store.can_user_access_case(user, c)
  if !can_read {
    raise @plugin_kit.Forbidden("您未被分配至该案件，无权查阅")
  }
  let parties = self.store.list_parties(c.id).map(fn(p) {
    p.to_json(redact_sensitive=!can_priv)
  })
  let checks = self.store.list_conflict_checks(c.id).map(fn(x) { x.to_json() })
  let members = self.store.list_case_members(c.id).map(fn(x) { x.to_json() })
  let deadlines = self.store
    .list_case_deadlines(case_id=c.id)
    .map(fn(x) { x.to_json() })
  let evidence = self.store
    .list_evidence(c.id)
    .filter(fn(e) { can_priv || !is_privileged_level(e.privilege_level) })
    .map(fn(x) { x.to_json() })
  let docs = self.store
    .list_documents(c.id)
    .filter(fn(d) { can_priv || !is_privileged_level(d.privilege_level) })
    .map(fn(x) { x.to_json() })
  let grants = self.store.list_external_grants(c.id).map(fn(x) { x.to_json() })
  let subs = self.store.list_external_submissions(c.id).map(fn(x) { x.to_json() })
  let events = self.store.list_case_events(c.id).map(fn(x) { x.to_json() })
  let checklist = self.store.evaluate_closing_checklist(c.id)

  let m : Map[String, Json] = Map([])
  m["case"] = c.to_json(include_privileged=can_priv)
  m["canViewPrivileged"] = Json::boolean(can_priv)
  m["parties"] = Json::array(parties)
  m["conflictChecks"] = Json::array(checks)
  m["members"] = Json::array(members)
  m["deadlines"] = Json::array(deadlines)
  m["evidence"] = Json::array(evidence)
  m["documents"] = Json::array(docs)
  m["externalGrants"] = Json::array(grants)
  m["externalSubmissions"] = Json::array(subs)
  m["events"] = Json::array(events)
  m["closingChecklist"] = checklist.to_json()
  Json::object(m)
}

///|
async fn AppState::handle_attachment_upload(
  self : AppState,
  case_id : String,
  user : AuthUser,
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
) -> AttachmentRecord raise @plugin_kit.ApiFail {
  let c = match self.store.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  let (can_read, _) = self.store.can_user_access_case(user, c)
  if !can_read {
    raise @plugin_kit.Forbidden("无权向该案件上传附件")
  }
  let ct = header_val(headers, "content-type")
  let mut filename = "attachment.bin"
  let mut mime = "application/octet-stream"
  let mut data : Bytes = Bytes::make(0, b'\x00')
  let mut entity_type = "case"
  let mut entity_id = c.id
  let mut priv_req = c.privilege_level

  if ct.to_lower().contains("multipart/form-data") {
    let raw = @plugin_kit.read_body_bytes(
      body_reader,
      DEFAULT_MAX_ATTACHMENT_BYTES + 1_048_576,
    )
    let parts = @plugin_kit.parse_multipart(ct, raw)
    for part in parts {
      match part.name {
        "file" => {
          filename = part.filename.unwrap_or("attachment.bin")
          mime = part.content_type
          data = part.data
        }
        "entityType" =>
          entity_type = @utf8.decode(part.data) catch { _ => "case" }
        "entityId" => entity_id = @utf8.decode(part.data) catch { _ => c.id }
        "privilegeLevel" =>
          priv_req = @utf8.decode(part.data) catch { _ => c.privilege_level }
        _ => ()
      }
    }
  } else {
    let (_, body) = read_raw_body_and_json(
      body_reader,
      max_bytes=DEFAULT_MAX_ATTACHMENT_BYTES + 8_388_608,
    )
    filename = json_str(body, "filename", "attachment.bin")
    mime = json_str(body, "mimeType", "application/octet-stream")
    entity_type = json_str(body, "entityType", "case")
    entity_id = json_str(body, "entityId", c.id)
    priv_req = json_str(body, "privilegeLevel", c.privilege_level)
    let b64 = json_str(body, "contentBase64", "")
    match @plugin_kit.base64_decode(b64) {
      Some(b) => data = b
      None =>
        raise @plugin_kit.BadRequest("INVALID_BASE64", "附件内容 Base64 编码无效")
    }
  }

  let validated = match
    @plugin_kit.validate_upload(
      filename,
      mime,
      data,
      max_bytes=DEFAULT_MAX_ATTACHMENT_BYTES,
    ) {
    Ok(v) => v
    Err(e) => raise e
  }
  let digest = @plugin_kit.sha256_hex(data)
  let file_key = @plugin_kit.generate_token(bytes=18)
  let storage_path = match self.store.find_attachment_storage_by_hash(digest) {
    Some(existing) => existing
    None => {
      let target = "\{self.config.uploads_dir}/\{digest}.blob"
      @fs.write_file(target, data, permission=0o644) catch {
        e =>
          raise @plugin_kit.Internal(
            "保存附件文件失败: \{@debug.to_string(e)}",
          )
      }
      target
    }
  }
  let eff_priv = enforce_privilege_floor(priv_req, c.privilege_level)
  let rec : AttachmentRecord = {
    file_key,
    sha256_hash: digest,
    storage_path,
    original_name: validated.filename,
    mime_type: validated.content_type,
    size_bytes: validated.size.to_int64(),
    case_id: c.id,
    entity_type,
    entity_id,
    privilege_level: eff_priv,
    uploaded_by: user.userid,
    created_at: @plugin_kit.now_iso(),
  }
  self.store.save_attachment(rec)
  let _ = self.store.append_case_event(
    c.id,
    "attachment_uploaded",
    user.userid,
    user.nickname,
    "counsel",
    "上传附件 \{validated.filename}（SHA-256: \{digest[:12].to_owned()}...）",
    payload_json="{\"fileKey\":\"\{file_key}\",\"sha256\":\"\{digest}\"}",
  )
  rec
}

///|
async fn AppState::handle_api(
  self : AppState,
  meth : @http.RequestMethod,
  path : String,
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(path)
  let is_get = meth == @http.Get || meth == @http.Head
  let is_post = meth == @http.Post
  let is_patch = meth == @http.Patch
  let is_delete = meth == @http.Delete

  // 1. Unauthenticated health endpoint
  if is_get && segs.length() == 2 && segs[0] == "api" && segs[1] == "health" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["app"] = Json::string("legalcase")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // 2. Scoped external counsel portal (short-lived token authenticated, NO host session needed)
  if segs.length() >= 3 && segs[0] == "api" && segs[1] == "external" {
    let token = segs[2]
    if is_get && segs.length() == 3 {
      drain_body(body_reader)
      let payload = self.store.get_external_portal_payload(token) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(conn, 200, payload)
      return
    }
    if is_post && segs.length() == 4 && segs[3] == "submissions" {
      let (_, body) = read_raw_body_and_json(body_reader) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let sub = self.store.create_external_submission(
        token,
        json_str(body, "submissionType", "receipt"),
        json_str(body, "title", ""),
        json_str(body, "content", ""),
        json_str(body, "fileKey", ""),
        json_str(body, "fileName", ""),
        json_i64(body, "fileSize", 0L),
        json_str(body, "sha256Hash", ""),
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(conn, 201, sub.to_json())
      return
    }
  }

  // 3. All other /api/* routes require authenticated workspace identity
  let user = self.authenticate_request(headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }
  let idem_key = header_val(headers, "idempotency-key")

  // GET /api/me
  if is_get && segs.length() == 2 && segs[1] == "me" {
    drain_body(body_reader)
    let badge = self.store.pending_badge_count_for_user(
      user.userid,
      user.can_open_or_close(),
    )
    let m : Map[String, Json] = Map([])
    m["user"] = user.to_json()
    m["pendingBadgeCount"] = Json::number(badge.to_double())
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/dashboard
  if is_get && segs.length() == 2 && segs[1] == "dashboard" {
    drain_body(body_reader)
    let data = self.store.build_dashboard(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, data)
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if is_get && segs.length() == 2 && segs[1] == "unified-search" {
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
    let lang_header = header_val(headers, "accept-language").to_lower()
    let is_en = lang_header.has_prefix("en")

    let (entries, has_more) = self.store.unified_search(
      user,
      raw_term,
      limit~,
      offset~,
      is_en~,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let has_next = has_more && entries.length() > 0
    let res : Map[String, Json] = Map([])
    res["entries"] = Json::array(entries)
    res["isPaginated"] = Json::boolean(has_next)
    res["cursor"] = if has_next {
      Json::string((offset + limit).to_string())
    } else {
      Json::null()
    }
    @plugin_kit.send_json(conn, 200, Json::object(res))
    return
  }

  // GET /api/departments
  if is_get && segs.length() == 2 && segs[1] == "departments" {
    drain_body(body_reader)
    let depts = self.fetch_departments(Some(user.token))
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(depts.map(fn(d) { d.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/holidays
  if is_get && segs.length() == 2 && segs[1] == "holidays" {
    drain_body(body_reader)
    let cal = query.get("calendarCode").unwrap_or("")
    let list = self.store.list_holidays(calendar_code=cal) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(list.map(fn(h) { h.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/views, POST /api/views, DELETE /api/views/{id}
  if segs.length() >= 2 && segs[1] == "views" {
    if is_get && segs.length() == 2 {
      drain_body(body_reader)
      let views = self.store.list_saved_views(user.userid) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(views.map(fn(v) { v.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if is_post && segs.length() == 2 {
      let (_, body) = read_raw_body_and_json(body_reader) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let filters_json = match body.get("filters") {
        Some(f) => f.stringify()
        None => "{}"
      }
      let v = self.store.create_saved_view(
        user.userid,
        json_str(body, "name", ""),
        filters_json,
        json_bool(body, "isShared", false) && user.can_open_or_close(),
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(conn, 201, v.to_json())
      return
    }
    if is_delete && segs.length() == 3 {
      drain_body(body_reader)
      self.store.delete_saved_view(segs[2], user.userid, user.is_admin) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(conn, 200, Json::object(Map([("deleted", Json::boolean(true))])))
      return
    }
  }

  // GET /api/outbox, POST /api/outbox/{id}/retry
  if segs.length() >= 2 && segs[1] == "outbox" {
    if is_get && segs.length() == 2 {
      drain_body(body_reader)
      let st = query.get("status").unwrap_or("")
      let items = self.store.list_outbox(status_filter=st) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if is_post && segs.length() == 4 && segs[3] == "retry" {
      drain_body(body_reader)
      let rec = self.store.retry_outbox(segs[2]) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(conn, 200, rec.to_json())
      return
    }
  }

  // GET/POST /api/role-bindings
  if segs.length() == 2 && segs[1] == "role-bindings" {
    if is_get {
      drain_body(body_reader)
      if !user.can_audit() && !user.can_open_or_close() {
        send_err(conn, @plugin_kit.Forbidden("无权查阅角色与特权导出授权列表"))
        return
      }
      let items = self.store.list_role_bindings() catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if is_post {
      if !user.is_admin {
        drain_body(body_reader)
        send_err(conn, @plugin_kit.Forbidden("仅管理员可配置角色及特权导出/外部分享授权"))
        return
      }
      let (_, body) = read_raw_body_and_json(body_reader) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let rb = self.store.upsert_role_binding(
        json_int(body, "userid", 0),
        json_str(body, "userName", ""),
        json_str(body, "role", "counsel"),
        json_bool(body, "canExportPrivileged", false),
        json_bool(body, "canShareExternal", false),
        json_bool(body, "isActive", true),
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(conn, 200, rb.to_json())
      return
    }
  }

  // GET /api/attachments/{fileKey} — re-authenticate, authorize, log audit event, serve file!
  if is_get && segs.length() == 3 && segs[1] == "attachments" {
    drain_body(body_reader)
    let file_key = segs[2]
    let att = match self.store.get_attachment(file_key) {
      Some(a) => a
      None => {
        send_err(conn, @plugin_kit.NotFound("附件不存在或已失效"))
        return
      }
    }
    if att.case_id != "" {
      match self.store.get_case(att.case_id) {
        Some(c) => {
          let (can_read, can_priv) = self.store.can_user_access_case(user, c)
          if !can_read || (is_privileged_level(att.privilege_level) && !can_priv) {
            send_err(conn, @plugin_kit.Forbidden("无权下载该案件特权附件"))
            return
          }
          try {
            let _ = self.store.append_case_event(
              c.id,
              "attachment_downloaded",
              user.userid,
              user.nickname,
              "counsel",
              "下载附件 \{att.original_name}（fileKey: \{att.file_key[:8].to_owned()}...）",
              payload_json="{\"fileKey\":\"\{att.file_key}\",\"sha256\":\"\{att.sha256_hash}\"}",
            )
          } catch {
            _ => ()
          }
        }
        None => ()
      }
    }
    let bytes = @fs.read_file(att.storage_path).binary() catch {
      _ => {
        send_err(conn, @plugin_kit.NotFound("附件存储文件不存在"))
        return
      }
    }
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      att.original_name,
    )
    extra[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
    @plugin_kit.send_bytes(
      conn,
      200,
      bytes,
      content_type=att.mime_type,
      extra_headers=extra,
      is_head=meth == @http.Head,
    )
    return
  }

  // GET /api/deadlines, POST /api/deadlines/preview, POST /api/deadlines/{id}/action
  if segs.length() >= 2 && segs[1] == "deadlines" {
    if is_get && segs.length() == 2 {
      drain_body(body_reader)
      let st_f = query.get("status").unwrap_or("")
      let cid_f = query.get("caseId").unwrap_or("")
      let (visible_cases, _) = self.store.list_cases(user, page=1, page_size=200) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let vis_map : Map[String, Bool] = Map([])
      for c in visible_cases {
        vis_map[c.id] = true
      }
      let all_dl = self.store.list_case_deadlines(
        case_id=cid_f,
        status_filter=st_f,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let items : Array[Json] = []
      for d in all_dl {
        if vis_map.contains(d.case_id) {
          items.push(d.to_json())
        }
      }
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(items)
      m["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if is_post && segs.length() == 3 && segs[2] == "preview" {
      let (_, body) = read_raw_body_and_json(body_reader) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let base_date = json_str(body, "baseDate", "")
      let days = json_int(body, "statutoryDays", 15)
      let grace = json_int(body, "graceDays", 0)
      let cal = json_str(body, "calendarCode", "CN_STATUTORY").to_upper()
      let holidays = self.store.load_holidays_map(cal)
      match compute_statutory_due_date(base_date, days, cal, holidays) {
        None => {
          send_err(
            conn,
            @plugin_kit.BadRequest("INVALID_DATE", "基准日期无效，请使用 YYYY-MM-DD"),
          )
          return
        }
        Some(due) => {
          let eff = compute_effective_due_date(due, grace, cal, holidays)
          let raw = add_calendar_days(base_date, days).unwrap_or(due)
          let m : Map[String, Json] = Map([])
          m["baseDate"] = Json::string(base_date)
          m["calendarCode"] = Json::string(cal)
          m["rawDate"] = Json::string(raw)
          m["dueDate"] = Json::string(due)
          m["effectiveDueDate"] = Json::string(eff)
          m["shiftedForHolidayOrWeekend"] = Json::boolean(due != raw)
          @plugin_kit.send_json(conn, 200, Json::object(m))
          return
        }
      }
    }
    if (is_post || is_patch) && segs.length() == 4 && segs[3] == "action" {
      let (_, body) = read_raw_body_and_json(body_reader) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let updated = self.store.update_deadline(
        segs[2],
        json_str(body, "action", "modify"),
        json_str(body, "dueDate", ""),
        json_int(body, "graceDays", -1),
        json_str(body, "changeReason", ""),
        json_int(body, "expectedVersion", 0),
        user,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(conn, 200, updated.to_json())
      return
    }
  }

  // POST /api/documents/{id}/review
  if is_post && segs.length() == 4 && segs[1] == "documents" &&
    segs[3] == "review" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let doc = self.store.review_document(
      segs[2],
      json_str(body, "action", "approve"),
      json_int(body, "revisionNo", 0),
      json_str(body, "comment", ""),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, doc.to_json())
    return
  }

  // /api/cases/*
  if segs.length() >= 2 && segs[1] == "cases" {
    // GET /api/cases/export
    if is_get && segs.length() == 3 && segs[2] == "export" {
      drain_body(body_reader)
      let case_no = query.get("caseNo").unwrap_or("")
      let jur = query.get("jurisdiction").unwrap_or("")
      let stg = query.get("stage").unwrap_or("")
      let sts = query.get("status").unwrap_or("")
      let inc_priv = query.get("includePrivileged").unwrap_or("false") == "true"
      let (cases, _) = self.store.list_cases(
        user,
        case_no=case_no,
        jurisdiction=jur,
        stage=stg,
        status=sts,
        page=1,
        page_size=200,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let scope_desc = "jurisdiction=\{jur};stage=\{stg};status=\{sts};caseNo=\{case_no}"
      let csv = self.store.export_cases_csv(
        user,
        cases,
        inc_priv,
        scope_desc,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("Content-Disposition")] = "attachment; filename=\"legalcase_export.csv\""
      @plugin_kit.send_text(
        conn,
        200,
        csv,
        content_type="text/csv; charset=utf-8",
        extra_headers=extra,
        is_head=meth == @http.Head,
      )
      return
    }

    // POST /api/cases/import/preview & /api/cases/import/commit
    if is_post && segs.length() == 4 && segs[2] == "import" {
      let (_, body) = read_raw_body_and_json(body_reader) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let csv_text = json_str(body, "csvText", "")
      if segs[3] == "preview" {
        let preview = self.store.preview_csv_import(csv_text)
        @plugin_kit.send_json(conn, 200, preview)
        return
      }
      if segs[3] == "commit" {
        let preview = self.store.preview_csv_import(csv_text)
        let created_ids : Array[Json] = []
        if preview is Object(pm) && pm.get("validRows") is Some(Array(rows)) {
          for rv in rows {
            if rv is Object(rm) {
              let parties : Array[PartyInput] = []
              let app_nm = json_str(rm, "applicant", "")
              if app_nm != "" {
                parties.push({
                  role: "applicant",
                  name: app_nm,
                  entity_type: "company",
                  identifier: "",
                  contact_info: "",
                  is_adverse: false,
                  notes: "CSV导入",
                })
              }
              let adv_nm = json_str(rm, "adverse", "")
              if adv_nm != "" {
                parties.push({
                  role: "respondent",
                  name: adv_nm,
                  entity_type: "company",
                  identifier: "",
                  contact_info: "",
                  is_adverse: true,
                  notes: "CSV导入",
                })
              }
              let amt_yuan = @string.parse_int64(
                json_str(rm, "amountYuan", "0"),
              ) catch {
                _ => 0L
              }
              let (c, _) = self.store.create_case(
                {
                  case_no: json_str(rm, "caseNo", ""),
                  external_docket_no: "",
                  title: json_str(rm, "title", ""),
                  summary: "通过 CSV 批量导入创建",
                  case_type: "dispute",
                  jurisdiction: json_str(rm, "jurisdiction", "中国大陆"),
                  forum: "",
                  dispute_amount_cents: amt_yuan * 100L,
                  currency: "CNY",
                  priority: "normal",
                  privilege_level: "confidential",
                  strategy_notes: "",
                  owner_userid: user.userid,
                  owner_name: user.nickname,
                  urgent_deadline: "",
                  hearing_date: json_str(rm, "hearingDate", ""),
                  external_source_system: "CSV_IMPORT",
                  external_source_id: json_str(rm, "caseNo", ""),
                  external_source_version: "1",
                  parties,
                },
                user,
              ) catch {
                _ => continue
              }
              created_ids.push(c.to_json(include_privileged=true))
            }
          }
        }
        let m : Map[String, Json] = Map([])
        m["importedCount"] = Json::number(created_ids.length().to_double())
        m["items"] = Json::array(created_ids)
        m["preview"] = preview
        @plugin_kit.send_json(conn, 201, Json::object(m))
        return
      }
    }

    // GET /api/cases (structured authorized filters only; NO host global search:)
    if is_get && segs.length() == 2 {
      drain_body(body_reader)
      let case_no = query.get("caseNo").unwrap_or("")
      let jur = query.get("jurisdiction").unwrap_or("")
      let stg = query.get("stage").unwrap_or("")
      let sts = query.get("status").unwrap_or("")
      let owner_id = @string.parse_int(query.get("ownerId").unwrap_or("0")) catch {
        _ => 0
      }
      let df = query.get("dateFrom").unwrap_or("")
      let dt = query.get("dateTo").unwrap_or("")
      let page = @string.parse_int(query.get("page").unwrap_or("1")) catch {
        _ => 1
      }
      let page_size = @string.parse_int(
        query.get("pageSize").unwrap_or("50"),
      ) catch {
        _ => 50
      }
      let (cases, total) = self.store.list_cases(
        user,
        case_no=case_no,
        jurisdiction=jur,
        stage=stg,
        status=sts,
        owner_id=owner_id,
        date_from=df,
        date_to=dt,
        page=page,
        page_size=page_size,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let items : Array[Json] = []
      for c in cases {
        let (_, can_priv) = self.store.can_user_access_case(user, c)
        items.push(c.to_json(include_privileged=can_priv))
      }
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(items)
      m["total"] = Json::number(total.to_double())
      m["page"] = Json::number(page.to_double())
      m["pageSize"] = Json::number(page_size.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // POST /api/cases (with Idempotency-Key guard!)
    if is_post && segs.length() == 2 {
      let (raw, body) = read_raw_body_and_json(body_reader) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let payload_hash = @plugin_kit.sha256_hex(@utf8.encode(raw))
      let cached = self.store.check_idempotency(
        idem_key,
        "POST:/api/cases",
        user.userid,
        payload_hash,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      match cached {
        Some((st_code, cached_body)) => {
          let parsed = @json.parse(cached_body) catch {
            _ => Json::object(Map([]))
          }
          @plugin_kit.send_json(conn, st_code, parsed)
          return
        }
        None => ()
      }
      let (created, chk) = self.store.create_case(
        {
          case_no: json_str(body, "caseNo", ""),
          external_docket_no: json_str(body, "externalDocketNo", ""),
          title: json_str(body, "title", ""),
          summary: json_str(body, "summary", ""),
          case_type: json_str(body, "caseType", "dispute"),
          jurisdiction: json_str(body, "jurisdiction", "中国大陆"),
          forum: json_str(body, "forum", ""),
          dispute_amount_cents: json_i64(body, "disputeAmountCents", 0L),
          currency: json_str(body, "currency", "CNY"),
          priority: json_str(body, "priority", "normal"),
          privilege_level: json_str(body, "privilegeLevel", "confidential"),
          strategy_notes: json_str(body, "strategyNotes", ""),
          owner_userid: json_int(body, "ownerUserid", user.userid),
          owner_name: json_str(body, "ownerName", user.nickname),
          urgent_deadline: json_str(body, "urgentDeadline", ""),
          hearing_date: json_str(body, "hearingDate", ""),
          external_source_system: json_str(body, "externalSourceSystem", ""),
          external_source_id: json_str(body, "externalSourceId", ""),
          external_source_version: json_str(body, "externalSourceVersion", ""),
          parties: parse_parties_input(body),
        },
        user,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let res : Map[String, Json] = Map([])
      res["case"] = created.to_json(
        include_privileged=created.status != "conflict_hold",
      )
      res["conflictCheck"] = chk.to_json()
      let res_json = Json::object(res)
      self.store.save_idempotency(
        idem_key,
        "POST:/api/cases",
        user.userid,
        payload_hash,
        201,
        res_json.stringify(),
      ) catch {
        _ => ()
      }
      @plugin_kit.send_json(conn, 201, res_json)
      return
    }

    // Routes with /api/cases/{id}
    if segs.length() >= 3 {
      let case_id = segs[2]
      // GET /api/cases/{id}
      if is_get && segs.length() == 3 {
        drain_body(body_reader)
        let c = match self.store.get_case(case_id) {
          Some(x) => x
          None => {
            send_err(conn, @plugin_kit.NotFound("案件不存在"))
            return
          }
        }
        let detail = self.build_case_detail_json(user, c) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 200, detail)
        return
      }

      // POST /api/cases/{id}/conflict-check
      if is_post && segs.length() == 4 && segs[3] == "conflict-check" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let decision = json_str(body, "decision", "").trim().to_owned()
        if decision != "" {
          let (uc, uchk) = self.store.resolve_conflict_check(
            case_id,
            decision,
            json_str(body, "resolutionNotes", ""),
            user,
          ) catch {
            e => {
              send_err(conn, e)
              return
            }
          }
          let m : Map[String, Json] = Map([])
          m["case"] = uc.to_json(include_privileged=uc.status != "conflict_hold")
          m["conflictCheck"] = uchk.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(m))
          return
        } else {
          let (chk, is_hit) = self.store.run_conflict_check(case_id, user) catch {
            e => {
              send_err(conn, e)
              return
            }
          }
          let uc = self.store.get_case(case_id).unwrap()
          let m : Map[String, Json] = Map([])
          m["case"] = uc.to_json(include_privileged=!is_hit)
          m["conflictCheck"] = chk.to_json()
          m["hit"] = Json::boolean(is_hit)
          @plugin_kit.send_json(conn, 200, Json::object(m))
          return
        }
      }

      // POST /api/cases/{id}/open
      if is_post && segs.length() == 4 && segs[3] == "open" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let uc = self.store.open_case(
          case_id,
          json_str(body, "externalDocketNo", ""),
          json_str(body, "forum", ""),
          json_str(body, "stage", "pleading"),
          json_int(body, "ownerUserid", 0),
          json_str(body, "ownerName", ""),
          json_str(body, "hearingDate", ""),
          json_bool(body, "activateNow", true),
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 200, uc.to_json(include_privileged=true))
        return
      }

      // POST /api/cases/{id}/stay | /reopen | /pending-close
      if is_post && segs.length() == 4 &&
        (segs[3] == "stay" || segs[3] == "reopen" || segs[3] == "pending-close") {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let target = if segs[3] == "stay" {
          if json_bool(body, "resume", false) { "active" } else { "stayed" }
        } else if segs[3] == "reopen" {
          "reopened"
        } else {
          "pending_close"
        }
        let uc = self.store.transition_case_status(
          case_id,
          target,
          json_str(body, "reason", "状态流转"),
          json_str(body, "stage", ""),
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 200, uc.to_json(include_privileged=true))
        return
      }

      // POST /api/cases/{id}/close
      if is_post && segs.length() == 4 && segs[3] == "close" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let (uc, checklist) = self.store.close_case(
          case_id,
          json_str(body, "retentionUntil", ""),
          json_str(body, "feeReference", ""),
          json_str(body, "closingSummary", ""),
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let m : Map[String, Json] = Map([])
        m["case"] = uc.to_json(include_privileged=true)
        m["closingChecklist"] = checklist.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(m))
        return
      }

      // POST /api/cases/{id}/preservation-events
      if is_post && segs.length() == 4 && segs[3] == "preservation-events" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let evt = self.store.append_preservation_event(
          case_id,
          json_str(body, "summary", ""),
          json_str(body, "detail", ""),
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 201, evt.to_json())
        return
      }

      // POST /api/cases/{id}/members
      if is_post && segs.length() == 4 && segs[3] == "members" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let mem = self.store.upsert_case_member(
          case_id,
          json_int(body, "userid", 0),
          json_str(body, "userName", ""),
          json_str(body, "role", "co_counsel"),
          json_bool(body, "canViewPrivileged", false),
          json_bool(body, "canExport", false),
          json_bool(body, "canShare", false),
          json_bool(body, "revoke", false),
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 200, mem.to_json())
        return
      }

      // POST /api/cases/{id}/deadlines
      if is_post && segs.length() == 4 && segs[3] == "deadlines" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let dl = self.store.create_deadline(
          case_id,
          json_str(body, "title", ""),
          json_str(body, "category", "statutory"),
          json_str(body, "calendarCode", "CN_STATUTORY"),
          json_str(body, "baseDate", ""),
          json_int(body, "statutoryDays", 0),
          json_str(body, "dueDate", ""),
          json_int(body, "graceDays", 0),
          json_int(body, "assignedUserid", 0),
          json_str(body, "assignedName", ""),
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 201, dl.to_json())
        return
      }

      // PATCH /api/cases/{id}/deadlines/{deadlineId}
      if (is_patch || is_post) && segs.length() == 5 && segs[3] == "deadlines" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let dl = self.store.update_deadline(
          segs[4],
          json_str(body, "action", "modify"),
          json_str(body, "dueDate", ""),
          json_int(body, "graceDays", -1),
          json_str(body, "changeReason", ""),
          json_int(body, "expectedVersion", 0),
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 200, dl.to_json())
        return
      }

      // POST /api/cases/{id}/evidence
      if is_post && segs.length() == 4 && segs[3] == "evidence" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let ev = self.store.create_evidence(
          case_id,
          json_str(body, "title", ""),
          json_str(body, "category", "electronic"),
          json_str(body, "source", ""),
          json_str(body, "collectedAt", ""),
          json_str(body, "custodian", ""),
          json_str(body, "preservationStatus", "collected"),
          json_str(body, "sha256Hash", ""),
          json_str(body, "privilegeLevel", "confidential"),
          json_str(body, "fileKey", ""),
          json_str(body, "fileName", ""),
          json_i64(body, "fileSize", 0L),
          json_str(body, "fileMime", ""),
          json_str(body, "notes", ""),
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 201, ev.to_json())
        return
      }

      // POST /api/cases/{id}/documents
      if is_post && segs.length() == 4 && segs[3] == "documents" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let doc = self.store.create_document_or_revision(
          case_id,
          json_str(body, "documentId", ""),
          json_str(body, "title", ""),
          json_str(body, "docType", "pleading"),
          json_str(body, "changeSummary", ""),
          json_str(body, "contentText", ""),
          json_str(body, "privilegeLevel", "confidential"),
          json_bool(body, "isExternalVisible", false),
          json_str(body, "fileKey", ""),
          json_str(body, "fileName", ""),
          json_i64(body, "fileSize", 0L),
          json_str(body, "fileMime", ""),
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 201, doc.to_json())
        return
      }

      // POST /api/cases/{id}/external-grants
      if is_post && segs.length() == 4 && segs[3] == "external-grants" {
        let (_, body) = read_raw_body_and_json(body_reader) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        let tok = @plugin_kit.generate_token(bytes=18)
        let grant = self.store.create_external_grant(
          case_id,
          json_str(body, "counselName", ""),
          json_str(body, "firmName", ""),
          json_str(body, "counselEmail", ""),
          json_str(body, "scope", "review_and_upload"),
          json_str_array(body, "allowedDocIds"),
          json_int(body, "expiresInDays", 7),
          tok,
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 201, grant.to_json())
        return
      }

      // POST /api/cases/{id}/external-grants/{grantId}/revoke
      if is_post && segs.length() == 6 && segs[3] == "external-grants" &&
        segs[5] == "revoke" {
        drain_body(body_reader)
        let revoked = self.store.revoke_external_grant(
          case_id,
          segs[4],
          user,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 200, revoked.to_json())
        return
      }

      // POST /api/cases/{id}/attachments
      if is_post && segs.length() == 4 && segs[3] == "attachments" {
        let att = self.handle_attachment_upload(
          case_id,
          user,
          headers,
          body_reader,
        ) catch {
          e => {
            send_err(conn, e)
            return
          }
        }
        @plugin_kit.send_json(conn, 201, att.to_json())
        return
      }
    }
  }

  drain_body(body_reader)
  send_err(conn, @plugin_kit.NotFound("未找到对应的接口路由: \{path}"))
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = "/" + @plugin_kit.strip_app_prefix("/apps/legalcase", raw_path)
  if req.meth == @http.Options {
    drain_body(body_reader)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Methods")] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Headers")] = "Authorization, Content-Type, Idempotency-Key"
    @plugin_kit.send_text(conn, 204, "", extra_headers=hdrs)
    return
  }
  if path == "/api" || path.has_prefix("/api/") {
    self.handle_api(req.meth, path, query, req.headers, body_reader, conn)
    return
  }
  if path.has_prefix("/downloads/") {
    drain_body(body_reader)
    let token = path[11:].to_owned()
    self.downloads.serve(token, conn, is_head=req.meth == @http.Head)
    return
  }
  drain_body(body_reader)
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/legalcase",
    raw_path,
    req.meth == @http.Head,
    req.headers,
    conn,
  )
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body, conn) => self.handle_request(req, body, conn))
}
