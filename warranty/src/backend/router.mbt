///|
/// Shared application state and HTTP router for the Warranty Service MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  notify_user_hook : ((Int32, String) -> Bool)?
  badge_hook : ((Int32, Int32) -> Unit)?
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
async fn read_body_raw_and_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 8 * 1024 * 1024,
) -> (String, Map[String, Json]) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ("{}", Map([]))
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON")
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
fn payload_sha256(raw : String) -> String {
  @plugin_kit.sha256_hex(@utf8.encode(raw))
}

///|
fn query_str(query : Map[String, String], key : String) -> String {
  query.get(key).unwrap_or("").trim().to_owned()
}

///|
fn query_int(query : Map[String, String], key : String, fallback : Int32) -> Int32 {
  let raw = query_str(query, key)
  if raw == "" {
    return fallback
  }
  @string.parse_int(raw) catch { _ => fallback }
}

///|
fn query_bool(query : Map[String, String], key : String) -> Bool {
  let raw = query_str(query, key).to_lower()
  raw == "1" || raw == "true" || raw == "yes"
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
  let mut db_manager = false
  let mut db_tech = false
  let mut db_auditor = false
  let mut db_export = false
  let mut db_sensitive = false
  let mut has_any_binding = false
  let mut has_active_binding = false
  let regions : Array[String] = []
  for b in bindings {
    has_any_binding = true
    if b.revoked_at != "" {
      continue
    }
    has_active_binding = true
    if b.can_export {
      db_export = true
    }
    if b.can_view_sensitive {
      db_sensitive = true
    }
    if b.region_scope != "" && !regions.contains(b.region_scope) {
      regions.push(b.region_scope)
    }
    match b.role {
      "admin" => db_admin = true
      "service_manager" | "manager" => db_manager = true
      "technician" | "specialist" => db_tech = true
      "auditor" => db_auditor = true
      _ => ()
    }
  }
  let is_admin = u.is_admin || db_admin
  if is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  let is_revoked = has_any_binding && !has_active_binding && !is_admin
  let is_manager = is_admin ||
    self.config.manager_user_ids.contains(u.userid) ||
    db_manager
  let is_technician = is_manager ||
    self.config.technician_user_ids.contains(u.userid) ||
    db_tech ||
    (!has_any_binding && !is_revoked)
  let is_auditor = is_admin ||
    self.config.auditor_user_ids.contains(u.userid) ||
    db_auditor
  let can_export = is_admin || is_manager || db_export
  let can_view_sensitive = is_admin || db_sensitive

  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    token: u.token,
    is_admin,
    is_manager,
    is_technician,
    is_auditor,
    can_export,
    can_view_sensitive,
    is_revoked,
    regions,
  }
}

///|
fn AppState::claim_detail_json(
  self : AppState,
  user : AuthUser,
  claim : ClaimRecord,
) -> Json {
  let inc = user.can_see_contact_full()
  let asset = if claim.asset_id != "" {
    self.store.get_asset_by_id(claim.asset_id)
  } else {
    self.store.get_asset_by_serial(claim.serial_no)
  }
  let elgs = self.store.list_claim_eligibilities(claim.id)
  let auths = self.store.list_claim_authorizations(claim.id)
  let repairs = self.store.list_claim_repair_actions(claim.id)
  let replacements = self.store.list_claim_replacements(claim.id)
  let confirmations = self.store.list_claim_confirmations(claim.id)
  let attachments = self.store.list_claim_attachments(claim.id)
  let events = self.store.list_claim_events(claim_id=claim.id, limit=100)

  let m : Map[String, Json] = Map([])
  m["claim"] = claim.to_json(include_sensitive=inc)
  m["asset"] = match asset {
    Some(a) => a.to_json(include_sensitive=inc)
    None => Json::null()
  }
  m["eligibilityChecks"] = Json::array(elgs.map(fn(e) { e.to_json() }))
  m["authorizations"] = Json::array(auths.map(fn(a) { a.to_json() }))
  m["repairActions"] = Json::array(repairs.map(fn(r) { r.to_json() }))
  m["replacements"] = Json::array(replacements.map(fn(r) { r.to_json() }))
  m["confirmations"] = Json::array(confirmations.map(fn(c) { c.to_json() }))
  m["attachments"] = Json::array(attachments.map(fn(a) { a.to_json() }))
  m["events"] = Json::array(events.map(fn(e) { e.to_json() }))
  Json::object(m)
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let stripped = @plugin_kit.strip_app_prefix("/apps/warranty", raw_path)
  let path = if stripped.has_prefix("/") { stripped } else { "/" + stripped }
  let method_str = match req.meth {
    @http.Get => "GET"
    @http.Post => "POST"
    @http.Put => "PUT"
    @http.Patch => "PATCH"
    @http.Delete => "DELETE"
    @http.Head => "HEAD"
    @http.Options => "OPTIONS"
    _ => "OTHER"
  }

  if method_str == "OPTIONS" {
    drain_body(body_reader)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Allow")] = "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS"
    @plugin_kit.send_bytes(conn, 204, Bytes::make(0, b'\x00'), extra_headers=hdrs)
    return
  }

  // Public liveness check
  if path == "/api/health" && (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("warranty")
    m["version"] = Json::string(self.config.version)
    m["runtime"] = Json::string("moonbit-native")
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Short-link download endpoint (token-gated, short TTL)
  if path.has_prefix("/downloads/") &&
    (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    let token = path[11:].to_owned()
    self.downloads.serve(token, conn, consume=false, is_head=method_str == "HEAD")
    return
  }

  // Non-API requests -> serve static SPA with pre-compressed .br/.gz support
  if !path.has_prefix("/api/") && path != "/api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/warranty",
      raw_path,
      method_str == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  // All /api/* endpoints require authentication
  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }
  if user.is_revoked {
    drain_body(body_reader)
    send_err(
      conn,
      @plugin_kit.Forbidden("当前账号权限已撤销，无法访问保修服务"),
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(path)
  // segs[0] == "api"
  try {
    self.dispatch_api(method_str, path, segs, query, req.headers, body_reader, conn, user)
  } catch {
    e => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(e))
    }
  }
}

///|
async fn AppState::dispatch_api(
  self : AppState,
  method_str : String,
  path : String,
  segs : Array[String],
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  user : AuthUser,
) -> Unit {
  let idem_key = header_val(headers, "Idempotency-Key").trim().to_owned()

  // GET /api/me
  if segs.length() == 2 && segs[1] == "me" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["user"] = user.to_json()
    m["version"] = Json::string(self.config.version)
    m["timezone"] = Json::string(DEFAULT_TIMEZONE)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if segs.length() == 2 && segs[1] == "unified-search" && method_str == "GET" {
    drain_body(body_reader)
    let term_param = query_str(query, "term")
    let raw_term = if term_param != "" {
      term_param
    } else {
      query_str(query, "q")
    }
    let limit = parse_clamped_limit(query.get("limit").unwrap_or(""), 10)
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

  // GET /api/dashboard
  if segs.length() == 2 && segs[1] == "dashboard" && method_str == "GET" {
    drain_body(body_reader)
    let region = query_str(query, "region")
    let metrics = self.store.compute_metrics(user, region=region)
    let (recent, total) = self.store.list_claims(
      user,
      region=region,
      page=1,
      page_size=8,
    )
    let pending_outbox = self.store.list_outbox(status="failed", limit=10)
    let m : Map[String, Json] = Map([])
    m["metrics"] = metrics
    m["recentClaims"] = Json::array(
      recent.map(fn(c) { c.to_json(include_sensitive=user.can_see_contact_full()) }),
    )
    m["totalClaims"] = Json::number(total.to_double())
    m["failedOutboxCount"] = Json::number(pending_outbox.length().to_double())
    m["timezone"] = Json::string(DEFAULT_TIMEZONE)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/metrics
  if segs.length() == 2 && segs[1] == "metrics" && method_str == "GET" {
    drain_body(body_reader)
    let metrics = self.store.compute_metrics(
      user,
      region=query_str(query, "region"),
      supplier=query_str(query, "supplier"),
      date_from=query_str(query, "date_from"),
      date_to=query_str(query, "date_to"),
    )
    @plugin_kit.send_json(conn, 200, metrics)
    return
  }

  // GET/POST /api/policies
  if segs.length() == 2 && segs[1] == "policies" {
    if method_str == "GET" {
      drain_body(body_reader)
      let list = self.store.list_policies(
        code=query_str(query, "code"),
        status=query_str(query, "status"),
        region=query_str(query, "region"),
      )
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(list.map(fn(p) { p.to_json() }))
      m["total"] = Json::number(list.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if method_str == "POST" {
      if !user.can_manage_policies() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅管理员或保修主管可发布保修政策")
      }
      let (raw, body) = read_body_raw_and_object(body_reader)
      let p_hash = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, method_str, path, p_hash) is Some((sc, resp)) {
        @plugin_kit.send_json(conn, sc, resp)
        return
      }
      let created = self.store.create_policy(user, body)
      let m : Map[String, Json] = Map([])
      m["policy"] = created.to_json()
      let resp = Json::object(m)
      self.store.save_idempotency(idem_key, method_str, path, p_hash, 201, resp)
      @plugin_kit.send_json(conn, 201, resp)
      return
    }
  }

  // POST /api/policies/{id}/versions
  if segs.length() == 4 && segs[1] == "policies" && segs[3] == "versions" && method_str == "POST" {
    if !user.can_manage_policies() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("仅管理员或保修主管可发布新版本保修政策")
    }
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, method_str, path, p_hash) is Some((sc, resp)) {
      @plugin_kit.send_json(conn, sc, resp)
      return
    }
    let created = self.store.create_policy(user, body, parent_id=segs[2])
    let m : Map[String, Json] = Map([])
    m["policy"] = created.to_json()
    let resp = Json::object(m)
    self.store.save_idempotency(idem_key, method_str, path, p_hash, 201, resp)
    @plugin_kit.send_json(conn, 201, resp)
    return
  }

  // GET/POST /api/assets
  if segs.length() == 2 && segs[1] == "assets" {
    if method_str == "GET" {
      drain_body(body_reader)
      let list = self.store.list_assets(
        user,
        serial_no=query_str(query, "serial_no"),
        batch_no=query_str(query, "batch_no"),
        region=query_str(query, "region"),
        supplier=query_str(query, "supplier"),
        status=query_str(query, "status"),
      )
      let inc = user.can_see_contact_full()
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(list.map(fn(a) { a.to_json(include_sensitive=inc) }))
      m["total"] = Json::number(list.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if method_str == "POST" {
      if !user.can_operate_claims() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权登记在保资产")
      }
      let (raw, body) = read_body_raw_and_object(body_reader)
      let p_hash = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, method_str, path, p_hash) is Some((sc, resp)) {
        @plugin_kit.send_json(conn, sc, resp)
        return
      }
      let asset = self.store.create_asset(user, body)
      let m : Map[String, Json] = Map([])
      m["asset"] = asset.to_json(include_sensitive=user.can_see_contact_full())
      let resp = Json::object(m)
      self.store.save_idempotency(idem_key, method_str, path, p_hash, 201, resp)
      @plugin_kit.send_json(conn, 201, resp)
      return
    }
  }

  // POST /api/assets/import-preview & /api/assets/import-commit
  if segs.length() == 3 && segs[1] == "assets" && method_str == "POST" {
    if !user.can_operate_claims() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权导入在保资产")
    }
    let (_, body) = read_body_raw_and_object(body_reader)
    let csv_text = json_str(body, "csv", "")
    let (valid, errors) = self.store.preview_assets_csv(csv_text)
    if segs[2] == "import-preview" {
      let m : Map[String, Json] = Map([])
      m["validCount"] = Json::number(valid.length().to_double())
      m["errorCount"] = Json::number(errors.length().to_double())
      m["validRows"] = Json::array(valid.map(fn(v) { Json::object(v) }))
      m["errorRows"] = Json::array(errors.map(fn(e) { Json::object(e) }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if segs[2] == "import-commit" {
      let mut imported = 0
      let commit_errors : Array[Json] = errors.map(fn(e) { Json::object(e) })
      for row in valid {
        let _ = self.store.create_asset(user, row) catch {
          e => {
            let em : Map[String, Json] = Map([])
            em["serialNo"] = Json::string(json_str(row, "serialNo", ""))
            em["error"] = Json::string(@plugin_kit.api_fail_message(e))
            commit_errors.push(Json::object(em))
            continue
          }
        }
        imported += 1
      }
      let m : Map[String, Json] = Map([])
      m["importedCount"] = Json::number(imported.to_double())
      m["errorCount"] = Json::number(commit_errors.length().to_double())
      m["errorRows"] = Json::array(commit_errors)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
  }

  // GET/POST /api/claims (Strictly NO global search: protocol — only allowed structured filters)
  if segs.length() == 2 && segs[1] == "claims" {
    if method_str == "GET" {
      drain_body(body_reader)
      let (items, total) = self.store.list_claims(
        user,
        serial_no=query_str(query, "serial_no"),
        claim_no=query_str(query, "claim_no"),
        policy_id=query_str(query, "policy_id"),
        status=query_str(query, "status"),
        region=query_str(query, "region"),
        supplier=query_str(query, "supplier"),
        date_from=query_str(query, "date_from"),
        date_to=query_str(query, "date_to"),
        repeat_only=query_bool(query, "repeat_only"),
        page=query_int(query, "page", 1),
        page_size=query_int(query, "page_size", 50),
      )
      let inc = user.can_see_contact_full()
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(items.map(fn(c) { c.to_json(include_sensitive=inc) }))
      m["total"] = Json::number(total.to_double())
      m["page"] = Json::number(query_int(query, "page", 1).to_double())
      m["pageSize"] = Json::number(query_int(query, "page_size", 50).to_double())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if method_str == "POST" {
      if !user.can_operate_claims() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权创建保修案件")
      }
      let (raw, body) = read_body_raw_and_object(body_reader)
      let p_hash = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, method_str, path, p_hash) is Some((sc, resp)) {
        @plugin_kit.send_json(conn, sc, resp)
        return
      }
      let claim = self.store.create_claim(user, body)
      let resp = self.claim_detail_json(user, claim)
      self.store.save_idempotency(idem_key, method_str, path, p_hash, 201, resp)
      @plugin_kit.send_json(conn, 201, resp)
      return
    }
  }

  // GET /api/claims/{id}
  if segs.length() == 3 && segs[1] == "claims" && method_str == "GET" {
    drain_body(body_reader)
    let claim = match self.store.get_claim(segs[2]) {
      Some(c) => c
      None => raise @plugin_kit.NotFound("未找到报修案件")
    }
    if !user.can_access_region(claim.region) {
      raise @plugin_kit.Forbidden("无权查阅该区域案件")
    }
    @plugin_kit.send_json(conn, 200, self.claim_detail_json(user, claim))
    return
  }

  // Claim action routes: /api/claims/{id}/{action}
  if segs.length() == 4 && segs[1] == "claims" {
    let claim_id = segs[2]
    let action = segs[3]

    // GET /api/claims/{id}/ai-brief (Read-only AI helper)
    if action == "ai-brief" && method_str == "GET" {
      drain_body(body_reader)
      let claim = match self.store.get_claim(claim_id) {
        Some(c) => c
        None => raise @plugin_kit.NotFound("未找到报修案件")
      }
      if !user.can_access_region(claim.region) {
        raise @plugin_kit.Forbidden("无权查阅该区域案件")
      }
      @plugin_kit.send_json(conn, 200, self.store.build_ai_brief(claim))
      return
    }

    // POST /api/claims/{id}/attachments (multipart upload <= 20MB, SHA-256 dedup, random file key)
    if action == "attachments" && method_str == "POST" {
      if !user.can_operate_claims() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权上传附件")
      }
      let claim = match self.store.get_claim(claim_id) {
        Some(c) => c
        None => raise @plugin_kit.NotFound("未找到报修案件")
      }
      if !user.can_access_region(claim.region) {
        raise @plugin_kit.Forbidden("无权为该区域案件上传附件")
      }
      let ct = header_val(headers, "Content-Type")
      let raw_bytes = @plugin_kit.read_body_bytes(
        body_reader,
        @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
      let mut file_part : @plugin_kit.MultipartPart? = None
      let mut entity_type = "claim"
      let mut entity_id = claim.id
      for part in parts {
        if part.filename is Some(_) {
          file_part = Some(part)
        } else if part.name == "entityType" {
          let v = (@utf8.decode(part.data) catch { _ => "" }).trim().to_owned()
          if v != "" {
            entity_type = v
          }
        } else if part.name == "entityId" {
          let v = (@utf8.decode(part.data) catch { _ => "" }).trim().to_owned()
          if v != "" {
            entity_id = v
          }
        }
      }
      let fp = match file_part {
        Some(p) => p
        None => raise @plugin_kit.BadRequest("FILE_REQUIRED", "请上传有效的附件文件")
      }
      let orig_name = fp.filename.unwrap_or("attachment.bin")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          fp.content_type,
          fp.data,
          allowed_exts=[
            ".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".txt", ".csv",
            ".mp4",
          ],
          max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        ) {
        Ok(v) => v
        Err(e) => raise e
      }
      let sha = @plugin_kit.sha256_hex(fp.data)
      let file_key = @plugin_kit.random_hex(16)
      // Content-addressed deduplication on disk
      let storage_path = match self.store.find_attachment_storage_by_sha(sha) {
        Some(existing_path) => existing_path
        None => {
          let p = "\{self.config.uploads_dir}/\{sha}\{validated.ext}"
          @fs.write_file(p, fp.data) catch {
            e =>
              raise @plugin_kit.Internal("保存附件失败: \{@debug.to_string(e)}")
          }
          p
        }
      }
      let rec = self.store.insert_attachment(
        file_key,
        claim.id,
        entity_type,
        entity_id,
        validated.filename,
        validated.content_type,
        validated.size,
        sha,
        storage_path,
        user,
        claim.region,
      )
      let m : Map[String, Json] = Map([])
      m["attachment"] = rec.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(m))
      return
    }

    if method_str == "POST" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let p_hash = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, method_str, path, p_hash) is Some((sc, resp)) {
        @plugin_kit.send_json(conn, sc, resp)
        return
      }
      if action == "eligibility" {
        if !user.can_operate_claims() {
          raise @plugin_kit.Forbidden("无权执行保修资格校验")
        }
        let (claim, check) = self.store.check_claim_eligibility(user, claim_id, body)
        let m : Map[String, Json] = Map([])
        m["claim"] = claim.to_json(include_sensitive=user.can_see_contact_full())
        m["eligibilityCheck"] = check.to_json()
        let resp = Json::object(m)
        self.store.save_idempotency(idem_key, method_str, path, p_hash, 200, resp)
        @plugin_kit.send_json(conn, 200, resp)
        return
      }
      if action == "authorize" {
        if !user.can_authorize() {
          raise @plugin_kit.Forbidden("仅管理员或保修主管可审批保修授权")
        }
        let (claim, auth_rec) = self.store.create_authorization(user, claim_id, body)
        let m : Map[String, Json] = Map([])
        m["claim"] = claim.to_json(include_sensitive=user.can_see_contact_full())
        m["authorization"] = auth_rec.to_json()
        let resp = Json::object(m)
        self.store.save_idempotency(idem_key, method_str, path, p_hash, 201, resp)
        @plugin_kit.send_json(conn, 201, resp)
        return
      }
      if action == "repair-actions" {
        if !user.can_operate_claims() {
          raise @plugin_kit.Forbidden("无权登记维修动作")
        }
        let (claim, rep) = self.store.create_repair_action(user, claim_id, body)
        let m : Map[String, Json] = Map([])
        m["claim"] = claim.to_json(include_sensitive=user.can_see_contact_full())
        m["repairAction"] = rep.to_json()
        let resp = Json::object(m)
        self.store.save_idempotency(idem_key, method_str, path, p_hash, 201, resp)
        @plugin_kit.send_json(conn, 201, resp)
        return
      }
      if action == "replacement" {
        if !user.can_operate_claims() {
          raise @plugin_kit.Forbidden("无权办理换新资产关联")
        }
        let (claim, rpl) = self.store.bind_replacement_asset(user, claim_id, body)
        let m : Map[String, Json] = Map([])
        m["claim"] = claim.to_json(include_sensitive=user.can_see_contact_full())
        m["replacement"] = rpl.to_json()
        let resp = Json::object(m)
        self.store.save_idempotency(idem_key, method_str, path, p_hash, 201, resp)
        @plugin_kit.send_json(conn, 201, resp)
        return
      }
      if action == "customer-confirmation" {
        if !user.can_operate_claims() {
          raise @plugin_kit.Forbidden("无权录入客户确认")
        }
        let (claim, cnf) = self.store.record_customer_confirmation(user, claim_id, body)
        let m : Map[String, Json] = Map([])
        m["claim"] = claim.to_json(include_sensitive=user.can_see_contact_full())
        m["confirmation"] = cnf.to_json()
        let resp = Json::object(m)
        self.store.save_idempotency(idem_key, method_str, path, p_hash, 201, resp)
        @plugin_kit.send_json(conn, 201, resp)
        return
      }
      if action == "hold" {
        if !user.can_operate_claims() {
          raise @plugin_kit.Forbidden("无权挂起案件")
        }
        let claim = self.store.hold_claim(user, claim_id, json_str(body, "reason", ""))
        let m : Map[String, Json] = Map([])
        m["claim"] = claim.to_json(include_sensitive=user.can_see_contact_full())
        let resp = Json::object(m)
        self.store.save_idempotency(idem_key, method_str, path, p_hash, 200, resp)
        @plugin_kit.send_json(conn, 200, resp)
        return
      }
      if action == "close" {
        if !user.can_operate_claims() {
          raise @plugin_kit.Forbidden("无权关闭保修案件")
        }
        let claim = self.store.close_claim(user, claim_id, body)
        let m : Map[String, Json] = Map([])
        m["claim"] = claim.to_json(include_sensitive=user.can_see_contact_full())
        let resp = Json::object(m)
        self.store.save_idempotency(idem_key, method_str, path, p_hash, 200, resp)
        @plugin_kit.send_json(conn, 200, resp)
        return
      }
      if action == "reopen" {
        if !user.can_authorize() {
          raise @plugin_kit.Forbidden("仅管理员或保修主管可重开案件")
        }
        let claim = self.store.reopen_claim(user, claim_id, json_str(body, "reason", ""))
        let m : Map[String, Json] = Map([])
        m["claim"] = claim.to_json(include_sensitive=user.can_see_contact_full())
        let resp = Json::object(m)
        self.store.save_idempotency(idem_key, method_str, path, p_hash, 200, resp)
        @plugin_kit.send_json(conn, 200, resp)
        return
      }
    }
  }

  // POST /api/claims/{id}/authorizations/{auth_id}/cancel
  if segs.length() == 6 &&
    segs[1] == "claims" &&
    segs[3] == "authorizations" &&
    segs[5] == "cancel" &&
    method_str == "POST" {
    if !user.can_authorize() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("仅管理员或保修主管可取消授权剩余额度")
    }
    let (_, body) = read_body_raw_and_object(body_reader)
    let auth = self.store.cancel_authorization_remaining(
      user,
      segs[2],
      segs[4],
      json_str(body, "reason", "方案调整取消剩余额度"),
    )
    let m : Map[String, Json] = Map([])
    m["authorization"] = auth.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Attachment re-authorized download & short link
  if segs.length() == 4 && segs[1] == "attachments" {
    let file_key = segs[2]
    let att = match self.store.get_attachment_by_key(file_key) {
      Some(a) => a
      None => {
        drain_body(body_reader)
        raise @plugin_kit.NotFound("附件不存在")
      }
    }
    if !user.can_access_region(att.scope_region) {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("附件越权访问被拒绝：您无权下载该区域案件附件")
    }
    if segs[3] == "download" && (method_str == "GET" || method_str == "HEAD") {
      drain_body(body_reader)
      let data = @fs.read_file(att.storage_path).binary() catch {
        _ => raise @plugin_kit.NotFound("附件文件内容丢失")
      }
      let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
      let disp = if @plugin_kit.is_safe_inline_mime(att.mime_type) {
        "inline"
      } else {
        "attachment"
      }
      hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
        disp,
        att.filename,
      )
      hdrs[@http.CaseInsensitiveString("Cache-Control")] = "private, no-store"
      @plugin_kit.send_bytes(
        conn,
        200,
        data,
        content_type=att.mime_type,
        extra_headers=hdrs,
        is_head=method_str == "HEAD",
      )
      return
    }
    if segs[3] == "short-link" && method_str == "POST" {
      drain_body(body_reader)
      let tok = self.downloads.create_file(
        att.filename,
        att.storage_path,
        mime=att.mime_type,
        inline=@plugin_kit.is_safe_inline_mime(att.mime_type),
      )
      let m : Map[String, Json] = Map([])
      m["url"] = Json::string("/apps/warranty/downloads/\{tok}")
      m["expiresInSec"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
  }

  // Export CSV (export-permission gated, includes statistical denominator & timezone)
  if segs.length() == 3 && segs[1] == "export" && method_str == "GET" {
    drain_body(body_reader)
    if !user.can_export_data() {
      raise @plugin_kit.Forbidden("需要单独授予导出权限后方可导出保修数据")
    }
    if segs[2] == "claims.csv" {
      let region = query_str(query, "region")
      let status = query_str(query, "status")
      let (items, _) = self.store.list_claims(
        user,
        serial_no=query_str(query, "serial_no"),
        claim_no=query_str(query, "claim_no"),
        policy_id=query_str(query, "policy_id"),
        status=status,
        region=region,
        supplier=query_str(query, "supplier"),
        date_from=query_str(query, "date_from"),
        date_to=query_str(query, "date_to"),
        repeat_only=query_bool(query, "repeat_only"),
        page=1,
        page_size=200,
      )
      let sb = StringBuilder()
      sb.write_string("\u{FEFF}")
      sb.write_string("# 口径说明: 当前筛选结果导出, 时区=\{DEFAULT_TIMEZONE}, 导出时间=\{@plugin_kit.now_iso()}, 区域=\{if region == "" { "全部" } else { region }}, 状态=\{if status == "" { "全部" } else { status }}\n")
      sb.write_string("案件号,序列号,批次号,产品名称,型号,供应商,区域,客户姓名,联系方式,购机日期,故障码,服务方式,状态,资格结论,政策版本,是否90天重复故障,关联原案,受理时间,关闭时间\n")
      for c in items {
        let contact = if user.can_see_contact_full() && c.customer_contact_full != "" {
          c.customer_contact_full
        } else {
          c.customer_contact_masked
        }
        let cols : Array[String] = [
          csv_formula_safe(c.claim_no),
          csv_formula_safe(c.serial_no),
          csv_formula_safe(c.batch_no),
          csv_formula_safe(c.product_name),
          csv_formula_safe(c.product_model),
          csv_formula_safe(c.supplier),
          csv_formula_safe(c.region),
          csv_formula_safe(c.customer_name),
          csv_formula_safe(contact),
          csv_formula_safe(c.purchase_date),
          csv_formula_safe(c.fault_code),
          csv_formula_safe(c.service_mode),
          csv_formula_safe(c.status),
          csv_formula_safe(c.eligibility_result),
          csv_formula_safe("\{c.eligibility_policy_id} v\{c.eligibility_policy_version}"),
          csv_formula_safe(if c.is_repeat_fault { "是" } else { "否" }),
          csv_formula_safe(c.repeat_of_claim_no),
          csv_formula_safe(c.received_at),
          csv_formula_safe(c.closed_at),
        ]
        sb.write_string(cols.join(",") + "\n")
      }
      let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
      hdrs[@http.CaseInsensitiveString("Content-Disposition")] = "attachment; filename=\"warranty-claims.csv\""
      @plugin_kit.send_text(
        conn,
        200,
        sb.to_string(),
        content_type="text/csv; charset=utf-8",
        extra_headers=hdrs,
      )
      return
    }
    if segs[2] == "metrics.csv" {
      let region = query_str(query, "region")
      let supplier = query_str(query, "supplier")
      let metrics = self.store.compute_metrics(
        user,
        region=region,
        supplier=supplier,
        date_from=query_str(query, "date_from"),
        date_to=query_str(query, "date_to"),
      )
      let sb = StringBuilder()
      sb.write_string("\u{FEFF}")
      sb.write_string("# 保修分析报表, 固定分母=已关闭案件(closed_claims), 时区=\{DEFAULT_TIMEZONE}, 导出时间=\{@plugin_kit.now_iso()}\n")
      sb.write_string("指标项,数值,口径说明\n")
      match metrics {
        Object(m) => {
          sb.write_string("在保资产数,\{json_int(m, "totalAssets", 0)},当前权限范围在保台账\n")
          sb.write_string("报修案件总数,\{json_int(m, "totalClaims", 0)},筛选范围内全部案件\n")
          sb.write_string("已关闭案件数(分母),\{json_int(m, "closedClaims", 0)},一次修复率/平均时长/重复故障率固定分母\n")
          sb.write_string("已关闭政策成本(分),\{json_i64(m, "closedPolicyCostCents", 0L)},仅统计已关闭案件实际核销金额\n")
        }
        _ => ()
      }
      let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
      hdrs[@http.CaseInsensitiveString("Content-Disposition")] = "attachment; filename=\"warranty-metrics.csv\""
      @plugin_kit.send_text(
        conn,
        200,
        sb.to_string(),
        content_type="text/csv; charset=utf-8",
        extra_headers=hdrs,
      )
      return
    }
  }

  // Saved Views: GET/POST /api/views & DELETE /api/views/{id}
  if segs.length() == 2 && segs[1] == "views" {
    if method_str == "GET" {
      drain_body(body_reader)
      let views = self.store.list_saved_views(user.userid)
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(views.map(fn(v) { v.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if method_str == "POST" {
      let (_, body) = read_body_raw_and_object(body_reader)
      let view = self.store.create_saved_view(user, body)
      let m : Map[String, Json] = Map([])
      m["view"] = view.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(m))
      return
    }
  }
  if segs.length() == 3 && segs[1] == "views" && method_str == "DELETE" {
    drain_body(body_reader)
    self.store.delete_saved_view(user, segs[2])
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Outbox notifications: GET /api/outbox & POST /api/outbox/{id}/retry
  if segs.length() == 2 && segs[1] == "outbox" && method_str == "GET" {
    drain_body(body_reader)
    let items = self.store.list_outbox(status=query_str(query, "status"), limit=100)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(o) { o.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if segs.length() == 4 && segs[1] == "outbox" && segs[3] == "retry" && method_str == "POST" {
    drain_body(body_reader)
    let item = match self.store.get_outbox(segs[2]) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("未找到通知记录")
    }
    let ok = self.deliver_outbox_item(item, operator_token=Some(user.token))
    let updated = self.store.get_outbox(segs[2]).unwrap_or(item)
    let m : Map[String, Json] = Map([])
    m["delivered"] = Json::boolean(ok)
    m["item"] = updated.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Audit events: GET /api/audit-events
  if segs.length() == 2 && segs[1] == "audit-events" && method_str == "GET" {
    drain_body(body_reader)
    if !user.can_audit() && !user.can_operate_claims() {
      raise @plugin_kit.Forbidden("无权查阅审计事件")
    }
    let events = self.store.list_claim_events(
      claim_id=query_str(query, "claim_id"),
      limit=query_int(query, "limit", 100),
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(events.map(fn(e) { e.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Role management: GET/POST /api/roles & DELETE /api/roles/{id}
  if segs.length() == 2 && segs[1] == "roles" {
    if method_str == "GET" {
      drain_body(body_reader)
      let items = self.store.list_role_bindings()
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(items.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if method_str == "POST" {
      if !user.is_admin {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅管理员可配置角色、区域与导出授权")
      }
      let (_, body) = read_body_raw_and_object(body_reader)
      let role = self.store.grant_role(user, body)
      let m : Map[String, Json] = Map([])
      m["role"] = role.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(m))
      return
    }
  }
  if segs.length() == 3 && segs[1] == "roles" && method_str == "DELETE" {
    drain_body(body_reader)
    if !user.is_admin {
      raise @plugin_kit.Forbidden("仅管理员可撤销角色授权")
    }
    self.store.revoke_role(user, segs[2])
    let m : Map[String, Json] = Map([])
    m["revoked"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("未找到接口路径: \{path}")
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    e => println("HTTP server stopped: \{@debug.to_string(e)}")
  }
}
