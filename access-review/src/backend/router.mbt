///|
/// Shared application state and HTTP router for the Access Review MoonBit Native server.
/// Implements all C5 generic endpoints + Section 5 (access-review) 26 domain endpoints.
/// Explicitly DOES NOT register or expose host global search (`search:`).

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
    code == "CREDENTIAL_FIELD_FORBIDDEN" ||
    code == "HIGH_RISK_BATCH_RETAIN_FORBIDDEN" ||
    code == "SELF_REVIEW_SUBSTITUTE_REQUIRED" ||
    code == "OWNER_REQUIRED_BEFORE_DECISION" ||
    code == "SNAPSHOT_HAS_BAD_ROWS" ||
    code == "IMPORT_HAS_BAD_ROWS" ||
    code == "HIGH_RISK_EVIDENCE_REQUIRED" ||
    code == "NO_DRIFT_FOUND" ||
    code == "SNAPSHOT_SYSTEM_MISMATCH") {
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
pub fn require_human(actor : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if actor.is_ai_agent {
    raise @plugin_kit.Forbidden(
      "AI 越权拦截：该接口属于人工复核/授权执行动作（H 级），禁止由 AI 直接提交",
    )
  }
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
  let ai_hdr = header_val(headers, "X-AI-Agent").trim().to_owned().to_lower()
  let is_ai_hdr = ai_hdr == "true" || ai_hdr == "1" || ai_hdr == "yes"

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
            return { ..u, is_ai_agent: u.is_ai_agent || is_ai_hdr }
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
  let mut db_co = false
  let mut db_mgr = false
  let mut db_ro = false
  let mut db_exec = false
  let mut db_ver = false
  let mut db_aud = false
  let mut domain_id = DEFAULT_DOMAIN_ID

  for b in bindings {
    if b.active {
      has_active_binding = true
      domain_id = b.domain_id
      match b.role {
        "system_admin" => db_admin = true
        "campaign_owner" => db_co = true
        "manager" => db_mgr = true
        "resource_owner" => db_ro = true
        "it_executor" => db_exec = true
        "verifier" => db_ver = true
        "auditor" => db_aud = true
        _ => ()
      }
    }
  }

  let active = if has_any_binding && !has_active_binding { false } else { true }
  if !active {
    raise @plugin_kit.Forbidden("当前账号权限复核角色已停用，待办需由管理员显式转交")
  }

  let is_admin = u.is_admin || db_admin
  let env_rev = self.config.reviewer_user_ids.contains(u.userid)
  let env_exec = self.config.executor_user_ids.contains(u.userid)
  let env_ver = self.config.verifier_user_ids.contains(u.userid)
  let env_aud = self.config.auditor_user_ids.contains(u.userid)

  let default_bootstrap = u.is_admin && !has_any_binding &&
    self.config.reviewer_user_ids.length() == 0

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
    is_campaign_owner: db_co || default_bootstrap || is_admin,
    is_manager: db_mgr || env_rev || default_bootstrap,
    is_resource_owner: db_ro || env_rev || default_bootstrap,
    is_executor: db_exec || env_exec || default_bootstrap,
    is_verifier: db_ver || env_ver || default_bootstrap,
    is_auditor: db_aud || env_aud,
    is_ai_agent: is_ai_hdr,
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
  let path = "/" + @plugin_kit.strip_app_prefix("/apps/access-review", raw_path)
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

  // Health check
  if (method_str == "GET" || method_str == "HEAD") &&
    (path == "/api/health" || path == "/health") {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["app"] = Json::string("access-review")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Short-link downloads (token-gated)
  if (method_str == "GET" || method_str == "HEAD") &&
    n == 2 &&
    segs[0] == "downloads" {
    drain_body(body_reader)
    self.downloads.serve(
      segs[1],
      conn,
      consume=false,
      is_head=method_str == "HEAD",
    )
    return
  }

  // Non-API routes -> static SPA with precompressed .br / .gz
  if n == 0 || segs[0] != "api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/access-review",
      raw_path,
      method_str == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  // All /api/* endpoints require authenticated user
  let actor = self.authenticate_request(req.headers)
  let idem_key = header_val(req.headers, "Idempotency-Key").trim().to_owned()

  // GET /api/me
  if method_str == "GET" && n == 2 && segs[1] == "me" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["user"] = actor.to_json()
    m["version"] = Json::string(self.config.version)
    m["orgName"] = Json::string(self.store.get_kv("org_name", "远航贸易"))
    m["timezone"] = Json::string(self.store.get_kv("timezone", "Asia/Shanghai"))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/dashboard
  if method_str == "GET" && n == 2 && segs[1] == "dashboard" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_dashboard(actor))
    return
  }

  // GET /api/departments
  if method_str == "GET" && n == 2 && segs[1] == "departments" {
    drain_body(body_reader)
    let depts = self.fetch_departments(
      if actor.token == "" { None } else { Some(actor.token) },
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(depts.map(fn(d) { d.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/review-metrics
  if method_str == "GET" && n == 2 && segs[1] == "review-metrics" {
    drain_body(body_reader)
    let cid = query.get("campaign_id").unwrap_or(query.get("campaignId").unwrap_or(""))
    @plugin_kit.send_json(
      conn,
      200,
      self.store.get_review_metrics(actor, campaign_id=cid),
    )
    return
  }

  // --- SYSTEMS ---
  // GET /api/systems
  if method_str == "GET" && n == 2 && segs[1] == "systems" {
    drain_body(body_reader)
    let items = self.store.list_systems(actor)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items)
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/systems (H)
  if method_str == "POST" && n == 2 && segs[1] == "systems" {
    require_human(actor)
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    match self.store.check_idempotency(idem_key, "POST /api/systems", actor.userid, ph) {
      Some((sc, rj)) => {
        let parsed = @json.parse(rj) catch { _ => Json::object(Map([])) }
        @plugin_kit.send_json(conn, sc, parsed)
        return
      }
      None => ()
    }
    let created = self.store.create_system(actor, body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      "POST /api/systems",
      actor.userid,
      ph,
      201,
      created,
    )
    return
  }

  // --- SNAPSHOTS & PRINCIPALS ---
  // GET /api/principals
  if method_str == "GET" && n == 2 && segs[1] == "principals" {
    drain_body(body_reader)
    let sid = query.get("system_id").unwrap_or(query.get("systemId").unwrap_or(""))
    let anom = query.get("anomaly_only").unwrap_or("") == "true"
    let items = self.store.list_principals(actor, system_id=sid, anomaly_only=anom)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items)
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/principals/{id}/assign-owner (H)
  if method_str == "POST" && n == 4 && segs[1] == "principals" && segs[3] == "assign-owner" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let oid = json_int_opt(body, "ownerId", "owner_id", 0)
    let oname = json_str_opt(body, "ownerName", "owner_name", "成员#\{oid}")
    let res = self.store.assign_principal_owner(actor, segs[2], oid, oname, req_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/snapshots
  if method_str == "GET" && n == 2 && segs[1] == "snapshots" {
    drain_body(body_reader)
    let sid = query.get("system_id").unwrap_or(query.get("systemId").unwrap_or(""))
    let items = self.store.list_snapshots(actor, system_id=sid)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items)
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/snapshots/preview (D)
  if method_str == "POST" && n == 3 && segs[1] == "snapshots" && segs[2] == "preview" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.preview_snapshot(actor, body)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/snapshots (H)
  if method_str == "POST" && n == 2 && segs[1] == "snapshots" {
    require_human(actor)
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    match self.store.check_idempotency(idem_key, "POST /api/snapshots", actor.userid, ph) {
      Some((sc, rj)) => {
        let parsed = @json.parse(rj) catch { _ => Json::object(Map([])) }
        @plugin_kit.send_json(conn, sc, parsed)
        return
      }
      None => ()
    }
    let res = self.store.commit_snapshot(actor, body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      "POST /api/snapshots",
      actor.userid,
      ph,
      201,
      res,
    )
    return
  }

  // GET /api/snapshots/{id} (R)
  if method_str == "GET" && n == 3 && segs[1] == "snapshots" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_snapshot(actor, segs[2]))
    return
  }

  // --- CAMPAIGNS ---
  // GET /api/campaigns (R)
  if method_str == "GET" && n == 2 && segs[1] == "campaigns" {
    drain_body(body_reader)
    let st = query.get("status").unwrap_or("")
    let items = self.store.list_campaigns(actor, status_filter=st)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items)
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/campaigns (D - draft)
  if method_str == "POST" && n == 2 && segs[1] == "campaigns" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    match self.store.check_idempotency(idem_key, "POST /api/campaigns", actor.userid, ph) {
      Some((sc, rj)) => {
        let parsed = @json.parse(rj) catch { _ => Json::object(Map([])) }
        @plugin_kit.send_json(conn, sc, parsed)
        return
      }
      None => ()
    }
    let res = self.store.create_campaign_draft(actor, body, req_id)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      "POST /api/campaigns",
      actor.userid,
      ph,
      201,
      res,
    )
    return
  }

  // GET /api/campaigns/{id} (R)
  if method_str == "GET" && n == 3 && segs[1] == "campaigns" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_campaign(actor, segs[2]))
    return
  }

  // POST /api/campaigns/{id}/preview (D)
  if method_str == "POST" && n == 4 && segs[1] == "campaigns" && segs[3] == "preview" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let subs : Map[String, Json] = match body.get("substitutes") {
      Some(Object(m)) => m
      _ => Map([])
    }
    @plugin_kit.send_json(
      conn,
      200,
      self.store.preview_campaign(actor, segs[2], subs),
    )
    return
  }

  // POST /api/campaigns/{id}/start (H)
  if method_str == "POST" && n == 4 && segs[1] == "campaigns" && segs[3] == "start" {
    require_human(actor)
    let (raw, body) = read_body_raw_and_object(body_reader)
    let route_k = "POST /api/campaigns/\{segs[2]}/start"
    let ph = payload_sha256(raw)
    match self.store.check_idempotency(idem_key, route_k, actor.userid, ph) {
      Some((sc, rj)) => {
        let parsed = @json.parse(rj) catch { _ => Json::object(Map([])) }
        @plugin_kit.send_json(conn, sc, parsed)
        return
      }
      None => ()
    }
    let res = self.store.start_campaign(actor, segs[2], body, req_id)
    send_idempotent_json(self.store, conn, idem_key, route_k, actor.userid, ph, 200, res)
    return
  }

  // POST /api/campaigns/{id}/execution-lists (H)
  if method_str == "POST" && n == 4 && segs[1] == "campaigns" && segs[3] == "execution-lists" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.create_execution_list(actor, segs[2], body, req_id)
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // POST /api/campaigns/{id}/drift-preview (D)
  if method_str == "POST" && n == 4 && segs[1] == "campaigns" && segs[3] == "drift-preview" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let nsid = json_str_opt(body, "newSnapshotId", "new_snapshot_id", "")
    let res = self.store.preview_permission_drift(actor, segs[2], nsid)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/campaigns/{id}/supplement (H)
  if method_str == "POST" && n == 4 && segs[1] == "campaigns" && segs[3] == "supplement" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.create_supplemental_review(actor, segs[2], body, req_id)
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // POST /api/campaigns/{id}/close (H)
  if method_str == "POST" && n == 4 && segs[1] == "campaigns" && segs[3] == "close" {
    require_human(actor)
    drain_body(body_reader)
    match self.store.close_campaign(actor, segs[2], req_id) {
      Ok(camp) => @plugin_kit.send_json(conn, 200, camp)
      Err(blockers) =>
        send_422_blockers(
          conn,
          "CAMPAIGN_CLOSE_BLOCKED",
          "存在未决定复核项或未独立复验通过的回收任务，活动不能关闭",
          blockers,
          req_id,
        )
    }
    return
  }

  // POST /api/campaigns/{id}/abort (H)
  if method_str == "POST" && n == 4 && segs[1] == "campaigns" && segs[3] == "abort" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let reason = json_str(body, "reason", "")
    let res = self.store.abort_campaign(actor, segs[2], reason, req_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // --- REVIEW ITEMS ---
  // GET /api/review-items (R)
  if method_str == "GET" && n == 2 && segs[1] == "review-items" {
    drain_body(body_reader)
    let cid = query.get("campaign_id").unwrap_or(query.get("campaignId").unwrap_or(""))
    let st = query.get("status").unwrap_or("")
    let mine = query.get("mine").unwrap_or("") == "true"
    let conf = query.get("conflict_only").unwrap_or("") == "true"
    let items = self.store.list_review_items(
      actor,
      campaign_id=cid,
      status_filter=st,
      mine_only=mine,
      conflict_only=conf,
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items)
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/review-items/batch-decide (H)
  if method_str == "POST" && n == 3 && segs[1] == "review-items" && segs[2] == "batch-decide" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.batch_decide_review_items(actor, body, req_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/review-items/{id}/decision-preview (D)
  if method_str == "POST" && n == 4 && segs[1] == "review-items" && segs[3] == "decision-preview" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.preview_review_decision(actor, segs[2], body)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/review-items/{id}/decide (H)
  if method_str == "POST" && n == 4 && segs[1] == "review-items" && segs[3] == "decide" {
    require_human(actor)
    let (raw, body) = read_body_raw_and_object(body_reader)
    let route_k = "POST /api/review-items/\{segs[2]}/decide"
    let ph = payload_sha256(raw)
    match self.store.check_idempotency(idem_key, route_k, actor.userid, ph) {
      Some((sc, rj)) => {
        let parsed = @json.parse(rj) catch { _ => Json::object(Map([])) }
        @plugin_kit.send_json(conn, sc, parsed)
        return
      }
      None => ()
    }
    let res = self.store.decide_review_item(actor, segs[2], body, req_id)
    send_idempotent_json(self.store, conn, idem_key, route_k, actor.userid, ph, 200, res)
    return
  }

  // POST /api/review-items/{id}/delegate (H)
  if method_str == "POST" && n == 4 && segs[1] == "review-items" && segs[3] == "delegate" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.delegate_review_item(actor, segs[2], body, req_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/review-items/{id}/resolve-conflict (H)
  if method_str == "POST" && n == 4 && segs[1] == "review-items" && segs[3] == "resolve-conflict" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.resolve_review_conflict(actor, segs[2], body, req_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/review-items/{id}/reopen (H)
  if method_str == "POST" && n == 4 && segs[1] == "review-items" && segs[3] == "reopen" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.reopen_review_item(actor, segs[2], body, req_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // --- REVOCATIONS ---
  // GET /api/revocations (R)
  if method_str == "GET" && n == 2 && segs[1] == "revocations" {
    drain_body(body_reader)
    let cid = query.get("campaign_id").unwrap_or(query.get("campaignId").unwrap_or(""))
    let st = query.get("status").unwrap_or("")
    let items = self.store.list_revocation_tasks(
      actor,
      campaign_id=cid,
      status_filter=st,
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items)
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/revocations/{id}/dispatch (H)
  if method_str == "POST" && n == 4 && segs[1] == "revocations" && segs[3] == "dispatch" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.dispatch_revocation_task(actor, segs[2], body, req_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/revocations/{id}/report (H)
  if method_str == "POST" && n == 4 && segs[1] == "revocations" && segs[3] == "report" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.report_revocation_execution(actor, segs[2], body, req_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/revocations/{id}/verify (H)
  if method_str == "POST" && n == 4 && segs[1] == "revocations" && segs[3] == "verify" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let res = self.store.verify_revocation_execution(actor, segs[2], body, req_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // --- GENERIC C5 ENDPOINTS ---
  // POST /api/imports/preview (D)
  if method_str == "POST" && n == 3 && segs[1] == "imports" && segs[2] == "preview" {
    let (_, body) = read_body_raw_and_object(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.preview_generic_import(actor, body))
    return
  }

  // POST /api/imports/{id}/commit (H)
  if method_str == "POST" && n == 4 && segs[1] == "imports" && segs[3] == "commit" {
    require_human(actor)
    drain_body(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.commit_generic_import(actor, segs[2], req_id),
    )
    return
  }

  // GET /api/imports/{id} (R)
  if method_str == "GET" && n == 3 && segs[1] == "imports" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_import_run(actor, segs[2]))
    return
  }

  // POST /api/exports (H - AI cannot download full employee lists)
  if method_str == "POST" && n == 2 && segs[1] == "exports" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let kind = json_str(body, "kind", "reviews")
    let cid = json_str_opt(body, "campaignId", "campaign_id", "")
    let (exp_id, csv_text, row_cnt) = self.store.create_export_csv(
      actor,
      kind,
      cid,
      req_id,
    )
    let filename = "access-review-\{kind}-\{today_ymd_utc()}.csv"
    let dl_tok = self.downloads.create_bytes(
      filename,
      @utf8.encode(csv_text),
      mime="text/csv; charset=utf-8",
      inline=false,
      ttl_ms=300_000L,
    )
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(exp_id)
    m["kind"] = Json::string(kind)
    m["rowCount"] = Json::number(row_cnt.to_double())
    m["masked"] = Json::boolean(true)
    m["downloadUrl"] = Json::string("/apps/access-review/downloads/\{dl_tok}")
    m["filename"] = Json::string(filename)
    @plugin_kit.send_json(conn, 201, Json::object(m))
    return
  }

  // GET /api/jobs/{id}
  if method_str == "GET" && n == 3 && segs[1] == "jobs" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_job(actor, segs[2]))
    return
  }

  // POST /api/files (H)
  if method_str == "POST" && n == 2 && segs[1] == "files" {
    require_human(actor)
    let used = self.store.workspace_files_used_bytes()
    if used >= MAX_WORKSPACE_QUOTA_BYTES {
      raise @plugin_kit.PayloadTooLarge("工作区附件存储配额（2 GB）已满，已阻止新附件上传")
    }
    let ct = header_val(req.headers, "Content-Type")
    let raw_bytes = @plugin_kit.read_body_bytes(
      body_reader,
      MAX_SINGLE_FILE_BYTES.to_int(),
    )
    let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
    let mut file_part : @plugin_kit.MultipartPart? = None
    for p in parts {
      if p.filename is Some(_) {
        file_part = Some(p)
        break
      }
    }
    match file_part {
      None => raise @plugin_kit.BadRequest("FILE_REQUIRED", "请使用 multipart/form-data 上传文件")
      Some(fp) => {
        let orig_name = fp.filename.unwrap_or("evidence.bin")
        let validated = match
          @plugin_kit.validate_upload(
            orig_name,
            fp.content_type,
            fp.data,
            allowed_exts=[
              "pdf", "png", "jpg", "jpeg", "webp", "csv", "txt", "json", "xlsx",
            ],
            max_bytes=MAX_SINGLE_FILE_BYTES.to_int(),
          ) {
          Ok(v) => v
          Err(e) => raise e
        }
        let rand = @plugin_kit.random_hex(12)
        let skey = "\{rand}.\{validated.ext}"
        let full_path = "\{self.config.uploads_dir}/\{skey}"
        @fs.write_file(full_path, fp.data, permission=0o644) catch {
          e => raise @plugin_kit.Internal("保存附件失败: \{e}")
        }
        let digest = @plugin_kit.sha256_hex(fp.data)
        let meta = self.store.record_uploaded_file(
          actor,
          skey,
          validated.filename,
          validated.content_type,
          fp.data.length().to_int64(),
          digest,
          req_id,
        )
        @plugin_kit.send_json(conn, 201, meta)
      }
    }
    return
  }

  // GET /api/files/{id}/download (H)
  if method_str == "GET" && n == 4 && segs[1] == "files" && segs[3] == "download" {
    require_human(actor)
    drain_body(body_reader)
    let (skey, oname, mime) = self.store.get_file_meta(actor, segs[2])
    let full_path = "\{self.config.uploads_dir}/\{skey}"
    let data = @fs.read_file(full_path) catch {
      _ => raise @plugin_kit.NotFound("附件物理文件已丢失，请联系管理员核查备份清单")
    }
    let bytes = data.binary()
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      if @plugin_kit.is_safe_inline_mime(mime) { "inline" } else { "attachment" },
      oname,
    )
    @plugin_kit.send_bytes(
      conn,
      200,
      bytes,
      content_type=mime,
      extra_headers=extra,
    )
    return
  }

  // GET /api/audit-events
  if method_str == "GET" && n == 2 && segs[1] == "audit-events" {
    drain_body(body_reader)
    let lim = @string.parse_int(query.get("limit").unwrap_or("50")) catch {
      _ => 50
    }
    let items = self.store.list_audit_events(actor, limit=lim)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items)
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET / PUT /api/settings
  if method_str == "GET" && n == 2 && segs[1] == "settings" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_settings(actor))
    return
  }
  if method_str == "PUT" && n == 2 && segs[1] == "settings" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.update_settings(actor, body, req_id))
    return
  }

  // GET / POST /api/templates & POST /api/templates/{id}/versions
  if method_str == "GET" && n == 2 && segs[1] == "templates" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(self.store.list_templates(actor))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if method_str == "POST" && n == 2 && segs[1] == "templates" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    @plugin_kit.send_json(conn, 201, self.store.create_template(actor, body, req_id))
    return
  }
  if method_str == "POST" && n == 4 && segs[1] == "templates" && segs[3] == "versions" {
    require_human(actor)
    let (_, body) = read_body_raw_and_object(body_reader)
    let content = json_str_opt(body, "contentJson", "content_json", "{}")
    @plugin_kit.send_json(
      conn,
      201,
      self.store.create_template_version(actor, segs[2], content, req_id),
    )
    return
  }

  // DELETE /api/drafts/{kind}/{id} (H)
  if method_str == "DELETE" && n == 4 && segs[1] == "drafts" {
    require_human(actor)
    drain_body(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.delete_draft(actor, segs[2], segs[3], req_id),
    )
    return
  }

  // POST /api/maintenance/sweep-exceptions (H - manual trigger for expired exceptions)
  if method_str == "POST" && n == 3 && segs[1] == "maintenance" && segs[2] == "sweep-exceptions" {
    require_human(actor)
    if !(actor.is_admin || actor.is_campaign_owner) {
      raise @plugin_kit.Forbidden("仅管理员或活动负责人可手动触发例外到期巡检")
    }
    let (_, body) = read_body_raw_and_object(body_reader)
    let as_of = json_str_opt(body, "asOf", "as_of", today_ymd_utc())
    let created = self.store.sweep_expired_exceptions(as_of)
    let m : Map[String, Json] = Map([])
    m["asOf"] = Json::string(as_of)
    m["createdSupplementalCount"] = Json::number(created.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口路径不存在: \{method_str} \{path}")
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  ) catch {
    e => println("HTTP server stopped: \{e}")
  }
}
