///|
/// Shared application state and HTTP router for the Risk Control MoonBit Native server.

///|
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
  req_id~ : String = "",
) -> Unit {
  let code = @plugin_kit.api_fail_code(err)
  let msg = @plugin_kit.api_fail_message(err)
  let mut status = @plugin_kit.api_fail_status(err)
  if status == 400 &&
    (code.has_suffix("_REQUIRED") ||
    code.has_prefix("INVALID_") ||
    code == "RISK_STATEMENT_INCOMPLETE" ||
    code == "NO_ACTIVE_MATRIX" ||
    code == "ASSESSMENT_NOT_APPROVED" ||
    code == "IMPORT_HAS_BAD_ROWS") {
    status = 422
  }
  let obj : Map[String, Json] = Map([])
  obj["request_id"] = Json::string(
    if req_id == "" { "req-\{@plugin_kit.now_ms()}" } else { req_id },
  )
  obj["code"] = Json::string(code)
  obj["error"] = Json::string(msg)
  obj["message"] = Json::string(msg)
  obj["field_errors"] = Json::array([])
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn send_422_blockers(
  conn : @http.ServerConnection,
  code : String,
  message : String,
  blockers : Array[Json],
  req_id : String,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["request_id"] = Json::string(req_id)
  obj["code"] = Json::string(code)
  obj["error"] = Json::string(message)
  obj["message"] = Json::string(message)
  obj["blockingItems"] = Json::array(blockers)
  obj["field_errors"] = Json::array([])
  @plugin_kit.send_json(conn, 422, Json::object(obj))
}

///|
async fn read_body_raw_and_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 12 * 1024 * 1024,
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
async fn send_idempotent_json(
  store : Store,
  conn : @http.ServerConnection,
  idem_key : String,
  route : String,
  actor_id : Int32,
  p_hash : String,
  status : Int32,
  payload : Json,
) -> Unit {
  if idem_key != "" {
    store.save_idempotency(
      idem_key,
      route,
      actor_id,
      p_hash,
      status,
      payload.stringify(),
    ) catch {
      _ => ()
    }
  }
  @plugin_kit.send_json(conn, status, payload)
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
            if !u.active {
              raise @plugin_kit.Forbidden("当前账号权限已停用，待办需显式转交")
            }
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

  let has_any_binding = bindings.length() > 0
  let mut has_active_binding = false
  let mut db_admin = false
  let mut db_owner = false
  let mut db_executor = false
  let mut db_reviewer = false
  let mut db_acceptor = false
  let mut domain_id = DEFAULT_DOMAIN_ID

  for b in bindings {
    if b.active {
      has_active_binding = true
      domain_id = b.domain_id
      match b.role {
        "risk_admin" => db_admin = true
        "risk_owner" => db_owner = true
        "control_executor" => db_executor = true
        "reviewer" => db_reviewer = true
        "risk_acceptor" => db_acceptor = true
        _ => ()
      }
    }
  }

  let active = if has_any_binding && !has_active_binding { false } else { true }
  if !active {
    raise @plugin_kit.Forbidden("当前账号风控权限已停用，待办需由管理员显式转交")
  }

  let is_admin = u.is_admin || db_admin
  let env_owner = self.config.owner_user_ids.contains(u.userid)
  let env_executor = self.config.executor_user_ids.contains(u.userid)
  let env_reviewer = self.config.reviewer_user_ids.contains(u.userid)

  // Default bootstrap convenience when host admin signs in with no explicit bindings
  let default_bootstrap = u.is_admin && !has_any_binding &&
    self.config.owner_user_ids.length() == 0

  let is_owner = db_owner || env_owner || default_bootstrap
  let is_executor = db_executor || env_executor || default_bootstrap
  let is_reviewer = db_reviewer || env_reviewer || default_bootstrap
  let is_acceptor = db_acceptor || is_reviewer || default_bootstrap

  if is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }

  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    token: u.token,
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id: if default_bootstrap || (is_admin && !has_any_binding) {
      "*"
    } else {
      domain_id
    },
    is_admin,
    is_owner,
    is_executor,
    is_reviewer,
    is_acceptor,
    active,
  }
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let req_id = "req-\{@plugin_kit.now_ms()}"
  try {
    self.dispatch_request(req, body_reader, conn, req_id)
  } catch {
    err => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(err), req_id=req_id)
    }
  }
}

///|
async fn AppState::dispatch_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  req_id : String,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = "/" + @plugin_kit.strip_app_prefix("/apps/risk", raw_path)
  let segs = @plugin_kit.split_path_segments(path)
  let n = segs.length()
  let method_str = match req.meth {
    Get => "GET"
    Head => "HEAD"
    Post => "POST"
    Put => "PUT"
    Delete => "DELETE"
    Patch => "PATCH"
    Options => "OPTIONS"
    _ => "OTHER"
  }

  if method_str == "OPTIONS" {
    drain_body(body_reader)
    @plugin_kit.send_text(conn, 204, "")
    return
  }

  if n == 2 && segs[0] == "api" && segs[1] == "health" &&
    (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("risk")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  if n == 2 && segs[0] == "downloads" &&
    (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    self.downloads.serve(
      segs[1],
      conn,
      consume=false,
      is_head=method_str == "HEAD",
    )
    return
  }

  // Non-API -> serve SPA with precompressed .br / .gz
  if n == 0 || segs[0] != "api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/risk",
      raw_path,
      method_str == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  let user = self.authenticate_request(req.headers)
  let idem_key = header_val(req.headers, "Idempotency-Key").trim().to_owned()
  let route_sig = "\{method_str} \{path}"

  // GET /api/me
  if n == 2 && segs[1] == "me" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["user"] = user.to_json()
    m["version"] = Json::string(self.config.version)
    m["storageUsedBytes"] = Json::number(
      self.store.workspace_storage_bytes().to_double(),
    )
    m["storageQuotaBytes"] = Json::number(WORKSPACE_QUOTA_BYTES.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/dashboard
  if n == 2 && segs[1] == "dashboard" && method_str == "GET" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_dashboard(user))
    return
  }

  // GET /api/heatmap
  if n == 2 && segs[1] == "heatmap" && method_str == "GET" {
    drain_body(body_reader)
    let mtx_id = query.get("matrix_version_id").unwrap_or("")
    let as_of = query.get("as_of").unwrap_or("")
    @plugin_kit.send_json(
      conn,
      200,
      self.store.get_heatmap(user, matrix_version_id=mtx_id, as_of~),
    )
    return
  }

  // GET/POST /api/risks
  if n == 2 && segs[1] == "risks" && method_str == "GET" {
    drain_body(body_reader)
    let status = query.get("status").unwrap_or("")
    let category = query.get("category").unwrap_or("")
    let band = query.get("band").unwrap_or("")
    let owner_id = @string.parse_int(query.get("owner_id").unwrap_or("0")) catch {
      _ => 0
    }
    let period = query.get("period").unwrap_or("")
    let q = query.get("q").unwrap_or("")
    let limit = @string.parse_int(query.get("limit").unwrap_or("50")) catch {
      _ => 50
    }
    let items = self.store.list_risks(
      user,
      status~,
      category~,
      band~,
      owner_id~,
      period~,
      q~,
      limit~,
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(r) { r.to_json() }))
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "risks" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      let parsed = @json.parse(payload) catch { _ => Json::object(Map([])) }
      @plugin_kit.send_json(conn, sc, parsed)
      return
    }
    let rec = self.store.create_risk_draft(user, body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      rec.to_json(),
    )
    return
  }

  // GET/PATCH /api/risks/{id}
  if n == 3 && segs[1] == "risks" && method_str == "GET" {
    drain_body(body_reader)
    let r = match self.store.find_risk_by_code_or_alias(user, segs[2]) {
      Some(x) => x
      None => raise @plugin_kit.NotFound("风险记录不存在")
    }
    let assessments = self.store.list_risk_assessments(r.id)
    let all_ctrls = self.store.list_controls(user)
    let linked_ctrls : Array[Json] = []
    for c in all_ctrls {
      if c.linked_risk_ids.contains(r.id) {
        linked_ctrls.push(c.to_json())
      }
    }
    let all_inds = self.store.list_indicators(user)
    let linked_inds : Array[Json] = []
    for ind in all_inds {
      if ind.linked_risk_ids.contains(r.id) {
        linked_inds.push(ind.to_json())
      }
    }
    let resps = self.store.list_responses(user, risk_id=r.id)
    let accs = self.store.list_acceptances(user, risk_id=r.id)
    let m : Map[String, Json] = Map([])
    m["risk"] = r.to_json()
    m["assessments"] = Json::array(assessments.map(fn(a) { a.to_json() }))
    m["controls"] = Json::array(linked_ctrls)
    m["indicators"] = Json::array(linked_inds)
    m["responses"] = Json::array(resps.map(fn(rp) { rp.to_json() }))
    m["acceptances"] = Json::array(accs.map(fn(ac) { ac.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 3 && segs[1] == "risks" && method_str == "PATCH" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      let parsed = @json.parse(payload) catch { _ => Json::object(Map([])) }
      @plugin_kit.send_json(conn, sc, parsed)
      return
    }
    let updated = self.store.update_risk_draft(user, segs[2], body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      updated.to_json(),
    )
    return
  }

  // POST /api/risks/{id}/activate
  if n == 4 && segs[1] == "risks" && segs[3] == "activate" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      let parsed = @json.parse(payload) catch { _ => Json::object(Map([])) }
      @plugin_kit.send_json(conn, sc, parsed)
      return
    }
    let updated = self.store.activate_risk(
      user,
      segs[2],
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      updated.to_json(),
    )
    return
  }

  // POST /api/risks/{id}/merge
  if n == 4 && segs[1] == "risks" && segs[3] == "merge" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      let parsed = @json.parse(payload) catch { _ => Json::object(Map([])) }
      @plugin_kit.send_json(conn, sc, parsed)
      return
    }
    let (src, dst) = self.store.merge_risks(
      user,
      segs[2],
      json_str(body, "targetRiskId", ""),
      json_str(body, "reason", ""),
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    let m : Map[String, Json] = Map([])
    m["source"] = src.to_json()
    m["target"] = dst.to_json()
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      Json::object(m),
    )
    return
  }

  // POST /api/risks/{id}/close
  if n == 4 && segs[1] == "risks" && segs[3] == "close" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      let parsed = @json.parse(payload) catch { _ => Json::object(Map([])) }
      @plugin_kit.send_json(conn, sc, parsed)
      return
    }
    let (closed_opt, blockers) = self.store.close_risk(
      user,
      segs[2],
      json_str(body, "reason", ""),
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    match closed_opt {
      None => {
        send_422_blockers(
          conn,
          "RISK_CLOSE_BLOCKED",
          "存在未恢复活跃警报或未独立验证的应对措施，无法关闭风险",
          blockers,
          req_id,
        )
        return
      }
      Some(r) => {
        send_idempotent_json(
          self.store,
          conn,
          idem_key,
          route_sig,
          user.userid,
          p_hash,
          200,
          r.to_json(),
        )
        return
      }
    }
  }

  // POST /api/risks/{id}/reopen
  if n == 4 && segs[1] == "risks" && segs[3] == "reopen" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let updated = self.store.reopen_risk(
      user,
      segs[2],
      json_str(body, "reason", ""),
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      updated.to_json(),
    )
    return
  }

  // POST /api/risks/{id}/assessments/preview
  if n == 5 && segs[1] == "risks" && segs[3] == "assessments" &&
    segs[4] == "preview" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.preview_assessment(user, segs[2], body)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/risks/{id}/assessments
  if n == 4 && segs[1] == "risks" && segs[3] == "assessments" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      let parsed = @json.parse(payload) catch { _ => Json::object(Map([])) }
      @plugin_kit.send_json(conn, sc, parsed)
      return
    }
    let rec = self.store.save_assessment_draft(user, segs[2], body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      rec.to_json(),
    )
    return
  }

  // POST /api/assessments/{id}/submit
  if n == 4 && segs[1] == "assessments" && segs[3] == "submit" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.submit_assessment(
      user,
      segs[2],
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      rec.to_json(),
    )
    return
  }

  // POST /api/assessments/{id}/review
  if n == 4 && segs[1] == "assessments" && segs[3] == "review" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.review_assessment(
      user,
      segs[2],
      json_str(body, "decision", ""),
      json_str(body, "comment", ""),
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      rec.to_json(),
    )
    return
  }

  // GET/POST /api/matrices & POST /api/matrices/{id}/publish
  if n == 2 && segs[1] == "matrices" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(
      self.store.list_matrices(user).map(fn(x) { x.to_json() }),
    )
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "matrices" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.create_matrix_draft(user, body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      rec.to_json(),
    )
    return
  }
  if n == 4 && segs[1] == "matrices" && segs[3] == "publish" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.publish_matrix(
      user,
      segs[2],
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      rec.to_json(),
    )
    return
  }

  // GET/POST /api/controls
  if n == 2 && segs[1] == "controls" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(
      self.store.list_controls(user).map(fn(c) { c.to_json() }),
    )
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "controls" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      let parsed = @json.parse(payload) catch { _ => Json::object(Map([])) }
      @plugin_kit.send_json(conn, sc, parsed)
      return
    }
    let (ctrl, run) = self.store.create_control(user, body, req_id)
    let m : Map[String, Json] = Map([])
    m["control"] = ctrl.to_json()
    m["initialRun"] = match run {
      Some(r) => r.to_json()
      None => Json::null()
    }
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      Json::object(m),
    )
    return
  }

  // GET /api/control-runs & POST /api/control-runs/{id}/submit|test
  if n == 2 && segs[1] == "control-runs" && method_str == "GET" {
    drain_body(body_reader)
    let period = query.get("period").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let (runs, metrics) = self.store.list_control_runs(user, period~, status~)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(runs.map(fn(r) { r.to_json() }))
    m["metrics"] = metrics
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "control-runs" && segs[3] == "submit" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.submit_control_evidence(
      user,
      segs[2],
      json_str_array(body, "evidenceIds"),
      json_str(body, "notes", ""),
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      rec.to_json(),
    )
    return
  }
  if n == 4 && segs[1] == "control-runs" && segs[3] == "test" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.test_control_run(
      user,
      segs[2],
      json_str(body, "result", ""),
      json_str(body, "reason", ""),
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      rec.to_json(),
    )
    return
  }

  // GET/POST /api/indicators & GET/POST /api/indicators/{id}/observations
  if n == 2 && segs[1] == "indicators" && method_str == "GET" {
    drain_body(body_reader)
    let items = self.store.list_indicators(user)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(i) { i.to_json() }))
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "indicators" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.configure_indicator(user, body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      rec.to_json(),
    )
    return
  }
  if n == 4 && segs[1] == "indicators" && segs[3] == "observations" &&
    method_str == "GET" {
    drain_body(body_reader)
    let ind = match self.store.get_indicator_by_id(segs[2]) {
      Some(i) if user.can_access_domain(i.domain_id) => i
      _ => raise @plugin_kit.NotFound("KRI 指标不存在")
    }
    let obs = self.store.list_observations_for_indicator(ind.id)
    let m : Map[String, Json] = Map([])
    m["indicator"] = ind.to_json()
    m["items"] = Json::array(obs.map(fn(o) { o.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "indicators" && segs[3] == "observations" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let (obs, active_al, deduplicated) = self.store.record_observation(
      user,
      segs[2],
      body,
      req_id,
    )
    let m : Map[String, Json] = Map([])
    m["observation"] = obs.to_json()
    m["activeAlert"] = match active_al {
      Some(a) => a.to_json()
      None => Json::null()
    }
    m["deduplicated"] = Json::boolean(deduplicated)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      if deduplicated { 200 } else { 201 },
      Json::object(m),
    )
    return
  }

  // GET /api/alerts & POST /api/alerts/{id}/acknowledge
  if n == 2 && segs[1] == "alerts" && method_str == "GET" {
    drain_body(body_reader)
    let st = query.get("state").unwrap_or("")
    let items = self.store.list_alerts(user, state=st)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(a) { a.to_json() }))
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "alerts" && segs[3] == "acknowledge" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.acknowledge_alert(
      user,
      segs[2],
      json_str(body, "note", ""),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      rec.to_json(),
    )
    return
  }

  // GET /api/responses & POST /api/risks/{id}/responses & submit/verify
  if n == 2 && segs[1] == "responses" && method_str == "GET" {
    drain_body(body_reader)
    let rid = query.get("risk_id").unwrap_or("")
    let items = self.store.list_responses(user, risk_id=rid)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(r) { r.to_json() }))
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "risks" && segs[3] == "responses" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.create_response(user, segs[2], body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      rec.to_json(),
    )
    return
  }
  if n == 4 && segs[1] == "responses" && segs[3] == "submit" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.submit_response(
      user,
      segs[2],
      json_str(body, "proofNote", ""),
      json_str_array(body, "fileIds"),
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      rec.to_json(),
    )
    return
  }
  if n == 4 && segs[1] == "responses" && segs[3] == "verify" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.verify_response(
      user,
      segs[2],
      json_str(body, "result", ""),
      json_str(body, "note", ""),
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      rec.to_json(),
    )
    return
  }

  // GET /api/acceptances & POST /api/risks/{id}/acceptances & /api/acceptances/{id}/review
  if n == 2 && segs[1] == "acceptances" && method_str == "GET" {
    drain_body(body_reader)
    let rid = query.get("risk_id").unwrap_or("")
    let items = self.store.list_acceptances(user, risk_id=rid)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(a) { a.to_json() }))
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "risks" && segs[3] == "acceptances" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.request_acceptance(user, segs[2], body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      rec.to_json(),
    )
    return
  }
  if n == 4 && segs[1] == "acceptances" && segs[3] == "review" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let rec = self.store.review_acceptance(
      user,
      segs[2],
      json_str(body, "decision", ""),
      json_str(body, "reason", ""),
      json_int(body, "expectedVersion", 0),
      req_id,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      rec.to_json(),
    )
    return
  }

  // GET /api/reviews & POST /api/reviews/sweep
  if n == 2 && segs[1] == "reviews" && method_str == "GET" {
    drain_body(body_reader)
    let items = self.store.list_reviews(user)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(rv) { rv.to_json() }))
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 3 && segs[1] == "reviews" && segs[2] == "sweep" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let as_of = json_str(body, "asOfDate", today_ymd_utc()).trim().to_owned()
    let expired_cnt = self.store.sweep_expired_acceptances(as_of)
    let m : Map[String, Json] = Map([])
    m["expiredCount"] = Json::number(expired_cnt.to_double())
    m["asOfDate"] = Json::string(as_of)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Imports: preview, commit, get
  if n == 3 && segs[1] == "imports" && segs[2] == "preview" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.preview_import(user, body)
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if n == 4 && segs[1] == "imports" && segs[3] == "commit" &&
    method_str == "POST" {
    let (raw, _) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let res = self.store.commit_import(user, segs[2], req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      res,
    )
    return
  }
  if n == 3 && segs[1] == "imports" && method_str == "GET" {
    drain_body(body_reader)
    let res = self.store.get_import_run(user, segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/exports (202 + job_id + downloadUrl)
  if n == 2 && segs[1] == "exports" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    let kind = json_str(body, "kind", "risk_register").trim().to_owned()
    let (csv_body, row_count) = self.store.build_risk_register_csv(user)
    let csv_bytes = @utf8.encode(csv_body)
    let fname = "risk-register-\{today_ymd_utc()}.csv"
    let token = self.downloads.create_bytes(
      fname,
      csv_bytes,
      mime="text/csv; charset=utf-8",
      ttl_ms=86_400_000L,
    )
    let download_url = "/apps/risk/downloads/\{token}"
    let res_obj : Map[String, Json] = Map([])
    res_obj["downloadUrl"] = Json::string(download_url)
    res_obj["filename"] = Json::string(fname)
    res_obj["rowCount"] = Json::number(row_count.to_double())
    res_obj["as_of"] = Json::string(now_iso_utc())
    let job_id = self.store.create_job_record(
      user,
      "export_" + kind,
      raw,
      Json::object(res_obj).stringify(),
    )
    res_obj["job_id"] = Json::string(job_id)
    res_obj["status"] = Json::string("completed")
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      202,
      Json::object(res_obj),
    )
    return
  }

  // GET /api/jobs/{id}
  if n == 3 && segs[1] == "jobs" && method_str == "GET" {
    drain_body(body_reader)
    let res = self.store.get_job_record(user, segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/files
  if n == 2 && segs[1] == "files" && method_str == "POST" {
    let used = self.store.workspace_storage_bytes()
    if used >= WORKSPACE_QUOTA_BYTES {
      raise @plugin_kit.PayloadTooLarge(
        "工作区附件配额（2 GB）已满，无法继续上传新附件",
      )
    }
    let ct = header_val(req.headers, "Content-Type")
    let raw_bytes = @plugin_kit.read_body_bytes(
      body_reader,
      MAX_SINGLE_UPLOAD_BYTES + 1024 * 1024,
    )
    let mut filename = "evidence.bin"
    let mut file_bytes = raw_bytes
    if ct.to_lower().contains("multipart/form-data") {
      let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
      let mut got_file = false
      for part in parts {
        if part.filename is Some(fn_raw) && fn_raw != "" {
          filename = fn_raw
          file_bytes = part.data
          got_file = true
        }
      }
      if !got_file {
        raise @plugin_kit.BadRequest("FILE_REQUIRED", "请上传有效附件")
      }
    } else {
      filename = header_val(req.headers, "X-Filename")
      if filename == "" {
        filename = "evidence.txt"
      }
    }
    let validated = match
      @plugin_kit.validate_upload(
        filename,
        "",
        file_bytes,
        allowed_exts=[
          "pdf", "png", "jpg", "jpeg", "webp", "csv", "txt", "xlsx", "xls", "docx",
          "doc", "zip",
        ],
        max_bytes=MAX_SINGLE_UPLOAD_BYTES,
      ) {
      Ok(v) => v
      Err(fail) => raise fail
    }
    let sha = @plugin_kit.sha256_hex(file_bytes)
    let rand_key = @plugin_kit.random_hex(16)
    let storage_key = "\{rand_key}.\{validated.ext}"
    let disk_path = "\{self.config.uploads_dir}/\{storage_key}"
    @fs.write_file(disk_path, file_bytes, permission=0o644) catch {
      e => raise @plugin_kit.Internal("保存附件失败: \{e}")
    }
    let rec = self.store.save_file_record(
      user,
      validated.filename,
      validated.content_type,
      file_bytes.length().to_int64(),
      sha,
      storage_key,
    )
    @plugin_kit.send_json(conn, 201, rec.to_json())
    return
  }

  // GET /api/files/{id}/download
  if n == 4 && segs[1] == "files" && segs[3] == "download" &&
    method_str == "GET" {
    drain_body(body_reader)
    let rec = match self.store.get_file_by_id(segs[2]) {
      Some(r) if user.can_access_domain(r.domain_id) => r
      _ => raise @plugin_kit.NotFound("未找到对应的附件记录")
    }
    let disk_path = "\{self.config.uploads_dir}/\{rec.storage_key}"
    if !@fs.exists(disk_path) {
      let em : Map[String, Json] = Map([])
      em["request_id"] = Json::string(req_id)
      em["code"] = Json::string("FILE_MISSING")
      em["message"] = Json::string("附件实体文件缺失，请依据备份清单核对并恢复")
      @plugin_kit.send_json(conn, 404, Json::object(em))
      return
    }
    let bytes = @fs.read_file(disk_path).binary() catch {
      _ => raise @plugin_kit.Internal("读取附件文件失败")
    }
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    let disp = if @plugin_kit.is_safe_inline_mime(rec.mime_type) &&
      query.get("inline").unwrap_or("") == "1" {
      "inline"
    } else {
      "attachment"
    }
    hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      disp,
      rec.file_name,
    )
    hdrs[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
    @plugin_kit.send_bytes(
      conn,
      200,
      bytes,
      content_type=rec.mime_type,
      extra_headers=hdrs,
    )
    return
  }

  // GET /api/audit-events
  if n == 2 && segs[1] == "audit-events" && method_str == "GET" {
    drain_body(body_reader)
    let limit = @string.parse_int(query.get("limit").unwrap_or("50")) catch {
      _ => 50
    }
    let items = self.store.list_audit_events(user, limit~)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(e) { e.to_json() }))
    m["as_of"] = Json::string(now_iso_utc())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET/PUT /api/settings
  if n == 2 && segs[1] == "settings" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["orgName"] = Json::string(self.store.kv_get("org_name", "澄川食品"))
    m["timezone"] = Json::string(self.store.kv_get("timezone", "Asia/Shanghai"))
    m["defaultPeriod"] = Json::string(
      self.store.kv_get("default_period", "2027-Q1"),
    )
    m["retentionDays"] = Json::number(
      (@string.parse_int(self.store.kv_get("retention_days", "2555")) catch {
        _ => 2555
      }).to_double(),
    )
    m["roleBindings"] = Json::array(
      self.store.list_all_role_bindings().map(fn(r) { r.to_json() }),
    )
    m["storageUsedBytes"] = Json::number(
      self.store.workspace_storage_bytes().to_double(),
    )
    m["storageQuotaBytes"] = Json::number(WORKSPACE_QUOTA_BYTES.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "settings" && method_str == "PUT" {
    let (_, body) = read_body_raw_and_object(body_reader)
    if !user.can_manage_settings() {
      raise @plugin_kit.Forbidden("仅风险管理员可修改系统设置")
    }
    let org = json_str(body, "orgName", "").trim().to_owned()
    if org != "" {
      self.store.kv_set("org_name", org)
    }
    let tz = json_str(body, "timezone", "").trim().to_owned()
    if tz != "" {
      self.store.kv_set("timezone", tz)
    }
    let dp = json_str(body, "defaultPeriod", "").trim().to_owned()
    if dp != "" {
      self.store.kv_set("default_period", dp)
    }
    if body.get("roleBinding") is Some(Object(rb)) {
      let dom = json_str(rb, "domainId", DEFAULT_DOMAIN_ID).trim().to_owned()
      let uid = json_int(rb, "userid", 0)
      let nick = json_str(rb, "nickname", "").trim().to_owned()
      let role = json_str(rb, "role", "risk_owner").trim().to_owned()
      let act = json_bool(rb, "active", true)
      if uid > 0 {
        self.store.upsert_role_binding(dom, uid, nick, role, act)
      }
    }
    let m : Map[String, Json] = Map([])
    m["updated"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Templates
  if n == 2 && segs[1] == "templates" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(self.store.list_templates())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "templates" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let created = self.store.create_template(user, body)
    @plugin_kit.send_json(conn, 201, created)
    return
  }
  if n == 4 && segs[1] == "templates" && segs[3] == "versions" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let created = self.store.create_template_version(
      user,
      segs[2],
      json_str(body, "contentJson", "{}"),
    )
    @plugin_kit.send_json(conn, 201, created)
    return
  }

  // DELETE /api/drafts/{kind}/{id}
  if n == 4 && segs[1] == "drafts" && method_str == "DELETE" {
    drain_body(body_reader)
    self.store.delete_draft(user, segs[2], segs[3], req_id)
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/task-links
  if n == 2 && segs[1] == "task-links" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let link = self.store.link_host_task(
      user,
      json_str(body, "entityType", "response"),
      json_str(body, "entityId", ""),
      json_int(body, "hostTaskId", 0),
      json_str(body, "title", ""),
    )
    @plugin_kit.send_json(conn, 201, link)
    return
  }

  // GET /api/departments
  if n == 2 && segs[1] == "departments" && method_str == "GET" {
    drain_body(body_reader)
    let deps = self.fetch_departments(Some(user.token))
    let m : Map[String, Json] = Map([])
    m["departments"] = Json::array(deps.map(fn(d) { d.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("未找到对应的 API 路由")
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
  ) catch {
    e => println("HTTP server stopped: \{e}")
  }
}
