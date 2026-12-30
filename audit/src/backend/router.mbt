///|
/// Shared application state and HTTP router for the Internal Audit MoonBit Native server.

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
  let status = @plugin_kit.api_fail_status(err)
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
              raise @plugin_kit.Forbidden("账号已停用或离职，请联系管理员转交待办")
            }
            if u.is_admin || u.is_head {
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
  let mut db_head = false
  let mut db_lead = false
  let mut db_auditor = false
  let mut db_reviewer = false
  let mut db_risk_acceptor = false
  let mut db_auditee = false
  let mut domain_id = "internal_audit"

  for b in bindings {
    if b.active {
      has_active_binding = true
      domain_id = b.domain_id
      match b.role {
        "audit_admin" => db_admin = true
        "audit_head" => db_head = true
        "lead_auditor" => db_lead = true
        "auditor" => db_auditor = true
        "reviewer" => db_reviewer = true
        "risk_acceptor" => db_risk_acceptor = true
        "auditee" => db_auditee = true
        _ => ()
      }
    }
  }

  // If user had explicit bindings and ALL were deactivated (departed), block access
  let active = if has_any_binding && !has_active_binding { false } else { true }
  if !active {
    raise @plugin_kit.Forbidden("当前账号内审权限已停用，待办需由管理员显式转交")
  }

  let is_admin = u.is_admin || db_admin
  let env_head = self.config.head_user_ids.contains(u.userid)
  let env_lead = self.config.lead_user_ids.contains(u.userid)
  let env_reviewer = self.config.reviewer_user_ids.contains(u.userid)
  // Default bootstrap convenience: when a real host admin logs in with no explicit role binding
  // and no AUDIT_HEAD_USER_IDS configured, grant audit_head + lead + reviewer so the demo works out of the box
  // (while self-review separation is still strictly enforced per-object!).
  let default_host_head = u.is_admin && !has_any_binding &&
    self.config.head_user_ids.length() == 0

  let is_head = db_head || env_head || default_host_head
  let is_lead = is_head || db_lead || env_lead
  let is_auditor = is_lead || db_auditor
  let is_reviewer = db_reviewer || env_reviewer || default_host_head
  let is_risk_acceptor = is_head || db_risk_acceptor
  let is_auditee = db_auditee ||
    (!is_head && !is_lead && !is_auditor && !is_reviewer && !is_admin)

  if is_admin || is_head {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }

  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    token: u.token,
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id: if is_head || is_reviewer { "*" } else { domain_id },
    is_admin,
    is_head,
    is_lead,
    is_auditor,
    is_reviewer,
    is_risk_acceptor,
    is_auditee,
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
    self.route_request(req, body_reader, conn, req_id)
  } catch {
    err => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(err), req_id=req_id)
    }
  }
}

///|
async fn AppState::route_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  req_id : String,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = "/" + @plugin_kit.strip_app_prefix("/apps/audit", raw_path)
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

  // CORS / OPTIONS preflight
  if method_str == "OPTIONS" {
    drain_body(body_reader)
    @plugin_kit.send_text(conn, 204, "")
    return
  }

  // Health check (no auth required)
  if n == 2 && segs[0] == "api" && segs[1] == "health" &&
    (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("audit")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Short-link downloads (24h ephemeral exports)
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

  // Non-API requests -> serve SPA static files with precompressed .br / .gz
  if n == 0 || segs[0] != "api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/audit",
      raw_path,
      method_str == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  // All /api/* routes require host Bearer authentication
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
      self.store.workspace_storage_used_bytes().to_double(),
    )
    m["storageQuotaBytes"] = Json::number(WORKSPACE_QUOTA_BYTES.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if n == 2 && segs[1] == "unified-search" && method_str == "GET" {
    drain_body(body_reader)
    let term_param = query.get("term").unwrap_or("").trim().to_owned()
    let raw_term = if term_param != "" {
      term_param
    } else {
      query.get("q").unwrap_or("").trim().to_owned()
    }
    let limit = parse_non_neg_int(query.get("limit").unwrap_or("10"), 10)
    let offset = parse_non_neg_int(query.get("cursor").unwrap_or("0"), 0)
    let lang = header_val(req.headers, "Accept-Language")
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
  if n == 2 && segs[1] == "dashboard" && method_str == "GET" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_dashboard(user))
    return
  }

  // GET/POST /api/plans
  if n == 2 && segs[1] == "plans" && method_str == "GET" {
    drain_body(body_reader)
    if !user.can_access_audit_workspace() {
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array([])
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(
      self.store.list_plans().map(fn(pl) { pl.to_json() }),
    )
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "plans" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let created = self.store.create_plan(
      json_int(body, "year", 2027),
      json_str(body, "title", ""),
      json_int(body, "budgetHours", 400),
      json_str(body, "endDate", ""),
      user,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      created.to_json(),
    )
    return
  }

  // GET /api/projects (listAuditProjects)
  if n == 2 && segs[1] == "projects" && method_str == "GET" {
    drain_body(body_reader)
    let status_f = query.get("status").unwrap_or("")
    let year_f = @string.parse_int(query.get("year").unwrap_or("0")) catch {
      _ => 0
    }
    let kw = query.get("keyword").unwrap_or("")
    let items = self.store.list_projects(
      user,
      status_filter=status_f,
      year_filter=year_f,
      keyword=kw,
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(
      items.map(fn(p) {
        p.to_json(allowed_actions=self.store.project_allowed_actions(p, user))
      }),
    )
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/projects (createAuditProjectDraft)
  if n == 2 && segs[1] == "projects" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let created = self.store.create_project_draft(body, user)
    let out = created.to_json(
      allowed_actions=self.store.project_allowed_actions(created, user),
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      out,
    )
    return
  }

  // GET /api/projects/{id} (getAuditProject)
  if n == 3 && segs[1] == "projects" && method_str == "GET" {
    drain_body(body_reader)
    let pid = segs[2]
    let p = self.store.get_project_for_user(pid, user)
    let programs = self.store.list_program_versions(pid)
    let populations = self.store.list_populations(pid)
    let sample_sets = self.store.list_sample_sets(pid)
    let ev_reqs = self.store.list_evidence_requests(user, project_id=pid)
    let workpapers = self.store.list_workpapers(pid, user)
    let findings = self.store.list_findings(user, project_id=pid)
    let reports = self.store.list_report_versions(pid)
    let metrics = self.store.get_project_metrics(pid, "", user)

    let m : Map[String, Json] = Map([])
    m["project"] = p.to_json(
      allowed_actions=self.store.project_allowed_actions(p, user),
    )
    m["programVersions"] = Json::array(programs.map(fn(x) { x.to_json() }))
    m["populations"] = Json::array(populations.map(fn(x) { x.to_json() }))
    m["sampleSets"] = Json::array(
      sample_sets.map(fn(pair) { pair.0.to_json(items=pair.1) }),
    )
    m["evidenceRequests"] = Json::array(
      ev_reqs.map(fn(pair) { pair.0.to_json(items=pair.1) }),
    )
    m["workpapers"] = Json::array(
      workpapers.map(fn(w) {
        w.to_json(allowed_actions=self.store.workpaper_allowed_actions(w, user))
      }),
    )
    m["findings"] = Json::array(
      findings.map(fn(f) { self.store.finding_to_full_json(f, user) }),
    )
    m["reports"] = Json::array(reports.map(fn(r) { r.to_json() }))
    m["metrics"] = metrics
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // PATCH /api/projects/{id} (updateAuditProjectDraft)
  if n == 3 && segs[1] == "projects" && method_str == "PATCH" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let updated = self.store.update_project_draft(segs[2], body, user)
    let out = updated.to_json(
      allowed_actions=self.store.project_allowed_actions(updated, user),
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      out,
    )
    return
  }

  // POST /api/projects/{id}/approve (approveAuditProject)
  if n == 4 && segs[1] == "projects" && segs[3] == "approve" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let updated = self.store.approve_project(segs[2], body, user)
    let out = updated.to_json(
      allowed_actions=self.store.project_allowed_actions(updated, user),
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      out,
    )
    return
  }

  // POST /api/projects/{id}/start (startAuditFieldwork)
  if n == 4 && segs[1] == "projects" && segs[3] == "start" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let (proj, prog) = self.store.start_fieldwork(segs[2], body, user)
    let m : Map[String, Json] = Map([])
    m["project"] = proj.to_json(
      allowed_actions=self.store.project_allowed_actions(proj, user),
    )
    m["programVersion"] = prog.to_json()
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

  // POST /api/projects/{id}/populations (importAuditPopulation)
  if n == 4 && segs[1] == "projects" && segs[3] == "populations" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let name = json_str(body, "name", "")
    let append_from = json_str(body, "appendFromPopulationId", "")
    let rows_in : Array[(String, Int64, String, String, String)] = []
    match body.get("rows") {
      Some(Array(items)) =>
        for it in items {
          if it is Object(rm) {
            let sk = json_str(rm, "sourceKey", "")
            let amt = json_i64(rm, "amountMinor", 0L)
            let cur = json_str(rm, "currency", "CNY")
            let st = json_str(rm, "stratum", "常规采购")
            rows_in.push((sk, amt, cur, st, it.stringify()))
          }
        }
      _ => ()
    }
    let pop = self.store.import_population(
      segs[2],
      name,
      rows_in,
      append_from,
      user,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      pop.to_json(),
    )
    return
  }

  // POST /api/populations/{id}/sample-preview (previewAuditSample)
  if n == 4 && segs[1] == "populations" && segs[3] == "sample-preview" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let method_name = json_str(body, "method", "stratified")
    let seed = json_i64(body, "seed", 202701L)
    let sample_size = json_int(body, "sampleSize", 10)
    let manual_keys = json_str_array(body, "manualKeys")
    let justification = json_str(body, "justification", "")
    let (pop, picked) = self.store.preview_sample(
      segs[2],
      method_name,
      seed,
      sample_size,
      manual_keys,
      justification,
      user,
    )
    let m : Map[String, Json] = Map([])
    m["populationId"] = Json::string(pop.id)
    m["populationVersionNo"] = Json::number(pop.version_no.to_double())
    m["method"] = Json::string(method_name)
    m["seed"] = Json::number(seed.to_double())
    m["algorithmVersion"] = Json::string(SAMPLING_ALGORITHM_VERSION)
    m["selectedCount"] = Json::number(picked.length().to_double())
    m["items"] = Json::array(
      picked.map(fn(it) {
        let im : Map[String, Json] = Map([])
        im["rowId"] = Json::string(it.row.id)
        im["sourceKey"] = Json::string(it.row.source_key)
        im["amountMinor"] = Json::number(it.row.amount_minor.to_double())
        im["currency"] = Json::string(it.row.currency)
        im["stratum"] = Json::string(it.row.stratum)
        im["selectionReason"] = Json::string(it.selection_reason)
        im["payload"] = parse_json_or_object(it.row.payload_json)
        Json::object(im)
      }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/populations/{id}/sample-sets (freezeAuditSample)
  if n == 4 && segs[1] == "populations" && segs[3] == "sample-sets" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let method_name = json_str(body, "method", "stratified")
    let seed = json_i64(body, "seed", 202701L)
    let sample_size = json_int(body, "sampleSize", 10)
    let manual_keys = json_str_array(body, "manualKeys")
    let justification = json_str(body, "justification", "")
    let (set_rec, items) = self.store.freeze_sample_set(
      segs[2],
      method_name,
      seed,
      sample_size,
      manual_keys,
      justification,
      user,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      set_rec.to_json(items=items),
    )
    return
  }

  // GET /api/evidence-requests (scoped to auditee or audit team)
  if n == 2 && segs[1] == "evidence-requests" && method_str == "GET" {
    drain_body(body_reader)
    let pid = query.get("projectId").unwrap_or("")
    let list = self.store.list_evidence_requests(user, project_id=pid)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(
      list.map(fn(pair) { pair.0.to_json(items=pair.1) }),
    )
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/projects/{id}/evidence-requests (createEvidenceRequest)
  if n == 4 && segs[1] == "projects" && segs[3] == "evidence-requests" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let created = self.store.create_evidence_request(segs[2], body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      created.to_json(),
    )
    return
  }

  // POST /api/evidence-requests/{id}/responses (submitAuditEvidence)
  if n == 4 && segs[1] == "evidence-requests" && segs[3] == "responses" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let created = self.store.submit_evidence_response(segs[2], body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      created.to_json(),
    )
    return
  }

  // POST /api/evidence-requests/{id}/review (accept/return evidence request)
  if n == 4 && segs[1] == "evidence-requests" && segs[3] == "review" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let decision = json_str(body, "decision", "accept")
    let reason = json_str(body, "reason", "")
    self.store.return_or_accept_evidence_request(segs[2], decision, reason, user)
    let m : Map[String, Json] = Map([])
    m["ok"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/projects/{id}/workpapers (createWorkpaperDraft)
  if n == 4 && segs[1] == "projects" && segs[3] == "workpapers" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let created = self.store.create_workpaper_draft(segs[2], body, user)
    let out = created.to_json(
      allowed_actions=self.store.workpaper_allowed_actions(created, user),
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      out,
    )
    return
  }

  // POST /api/workpapers/{id}/submit (submitWorkpaper)
  if n == 4 && segs[1] == "workpapers" && segs[3] == "submit" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let updated = self.store.submit_workpaper(segs[2], body, user)
    let out = updated.to_json(
      allowed_actions=self.store.workpaper_allowed_actions(updated, user),
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      out,
    )
    return
  }

  // POST /api/workpapers/{id}/review (reviewWorkpaper)
  if n == 4 && segs[1] == "workpapers" && segs[3] == "review" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let decision = json_str(body, "decision", "")
    let note = json_str(body, "reason", json_str(body, "note", ""))
    let updated = self.store.review_workpaper(segs[2], decision, note, user)
    let out = updated.to_json(
      allowed_actions=self.store.workpaper_allowed_actions(updated, user),
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      out,
    )
    return
  }

  // GET /api/findings (listAuditFindings)
  if n == 2 && segs[1] == "findings" && method_str == "GET" {
    drain_body(body_reader)
    let pid = query.get("projectId").unwrap_or("")
    let sev = query.get("severity").unwrap_or("")
    let st = query.get("status").unwrap_or("")
    let kw = query.get("keyword").unwrap_or("")
    let owner_id = @string.parse_int(query.get("ownerId").unwrap_or("0")) catch {
      _ => 0
    }
    let overdue_only = query.get("overdue").unwrap_or("") == "true"
    let list = self.store.list_findings(
      user,
      project_id=pid,
      severity=sev,
      status=st,
      owner_id=owner_id,
      overdue_only=overdue_only,
      keyword=kw,
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(
      list.map(fn(f) { self.store.finding_to_full_json(f, user) }),
    )
    m["next_cursor"] = Json::null()
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/projects/{id}/findings (createFindingDraft)
  if n == 4 && segs[1] == "projects" && segs[3] == "findings" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let created = self.store.create_finding_draft(segs[2], body, user)
    let out = self.store.finding_to_full_json(created, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      out,
    )
    return
  }

  // POST /api/findings/{id}/responses (respondToFinding)
  if n == 4 && segs[1] == "findings" && segs[3] == "responses" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let created = self.store.respond_to_finding(
      segs[2],
      json_str(body, "kind", "confirm"),
      json_str(body, "text", ""),
      user,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      created.to_json(),
    )
    return
  }

  // POST /api/findings/{id}/issue (issueAuditFinding)
  if n == 4 && segs[1] == "findings" && segs[3] == "issue" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let updated = self.store.issue_finding(segs[2], body, user)
    let out = self.store.finding_to_full_json(updated, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      out,
    )
    return
  }

  // POST /api/findings/{id}/actions (assignRemediationAction)
  if n == 4 && segs[1] == "findings" && segs[3] == "actions" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let created = self.store.assign_action(segs[2], body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      created.to_json(),
    )
    return
  }

  // POST /api/actions/{id}/extensions (approveAuditExtension)
  if n == 4 && segs[1] == "actions" && segs[3] == "extensions" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let updated = self.store.approve_action_extension(
      segs[2],
      json_str(body, "newDue", ""),
      json_str(body, "reason", ""),
      user,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      updated.to_json(extensions=self.store.list_action_extensions(updated.id)),
    )
    return
  }

  // POST /api/actions/{id}/submit (submitRemediationEvidence)
  if n == 4 && segs[1] == "actions" && segs[3] == "submit" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let updated = self.store.submit_remediation(
      segs[2],
      json_str(body, "completionNote", ""),
      json_str(body, "evidenceFileId", ""),
      user,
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

  // POST /api/actions/{id}/verify (verifyAuditAction)
  if n == 4 && segs[1] == "actions" && segs[3] == "verify" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let (updated, finding_closed) = self.store.verify_action(
      segs[2],
      json_str(body, "result", ""),
      json_str(body, "note", json_str(body, "reason", "")),
      json_str(body, "evidenceId", ""),
      json_str(body, "verifiedAt", ""),
      user,
    )
    let m : Map[String, Json] = Map([])
    m["action"] = updated.to_json(
      verifications=self.store.list_action_verifications(updated.id),
    )
    m["findingClosed"] = Json::boolean(finding_closed)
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

  // POST /api/findings/{id}/risk-acceptances (acceptAuditFindingRisk)
  if n == 4 && segs[1] == "findings" && segs[3] == "risk-acceptances" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let (ra, finding) = self.store.accept_finding_risk(
      segs[2],
      json_str(body, "reason", ""),
      json_str(body, "expiresOn", ""),
      user,
    )
    let m : Map[String, Json] = Map([])
    m["riskAcceptance"] = ra.to_json()
    m["finding"] = self.store.finding_to_full_json(finding, user)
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

  // POST /api/findings/{id}/reopen (reopenAuditFinding)
  if n == 4 && segs[1] == "findings" && segs[3] == "reopen" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let (ro, finding) = self.store.reopen_finding(
      segs[2],
      json_str(body, "reason", ""),
      json_str(body, "evidenceId", ""),
      user,
    )
    let m : Map[String, Json] = Map([])
    m["reopen"] = ro.to_json()
    m["finding"] = self.store.finding_to_full_json(finding, user)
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

  // POST /api/projects/{id}/reports/preview (previewAuditReport)
  if n == 5 && segs[1] == "projects" && segs[3] == "reports" &&
    segs[4] == "preview" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let preview = self.store.preview_report(segs[2], body, user)
    @plugin_kit.send_json(conn, 200, preview)
    return
  }

  // POST /api/projects/{id}/reports (releaseAuditReport)
  if n == 4 && segs[1] == "projects" && segs[3] == "reports" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let released = self.store.release_report(segs[2], body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      released.to_json(),
    )
    return
  }

  // POST /api/projects/{id}/close (closeAuditProject) -> 422 with blockingItems if blocked
  if n == 4 && segs[1] == "projects" && segs[3] == "close" &&
    method_str == "POST" {
    let (raw, _) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    match self.store.close_project_check(segs[2], user) {
      Ok(proj) => {
        let out = proj.to_json(
          allowed_actions=self.store.project_allowed_actions(proj, user),
        )
        send_idempotent_json(
          self.store,
          conn,
          idem_key,
          route_sig,
          user.userid,
          p_hash,
          200,
          out,
        )
      }
      Err(blockers) =>
        send_422_blockers(
          conn,
          "PROJECT_CLOSE_BLOCKED",
          "存在未发布报告或未处置关闭的审计发现，不能强制关闭项目",
          blockers,
          req_id,
        )
    }
    return
  }

  // POST /api/projects/{id}/abort (abortAuditProject)
  if n == 4 && segs[1] == "projects" && segs[3] == "abort" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let proj = self.store.abort_project(
      segs[2],
      json_str(body, "reason", ""),
      user,
    )
    let out = proj.to_json(
      allowed_actions=self.store.project_allowed_actions(proj, user),
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      200,
      out,
    )
    return
  }

  // POST /api/projects/{id}/handover (lead departure handover)
  if n == 4 && segs[1] == "projects" && segs[3] == "handover" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let proj = self.store.handover_project(
      segs[2],
      json_int(body, "newLeadId", 0),
      json_str(body, "newLeadName", ""),
      json_str(body, "reason", ""),
      json_bool(body, "deactivatePrevious", false),
      user,
    )
    @plugin_kit.send_json(
      conn,
      200,
      proj.to_json(allowed_actions=self.store.project_allowed_actions(proj, user)),
    )
    return
  }

  // GET /api/projects/{id}/metrics (getAuditMetrics)
  if n == 4 && segs[1] == "projects" && segs[3] == "metrics" &&
    method_str == "GET" {
    drain_body(body_reader)
    let as_of = query.get("asOf").unwrap_or("")
    let metrics = self.store.get_project_metrics(segs[2], as_of, user)
    @plugin_kit.send_json(conn, 200, metrics)
    return
  }

  // POST /api/imports/preview (previewImport)
  if n == 3 && segs[1] == "imports" && segs[2] == "preview" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let pid = json_str(body, "projectId", "")
    let csv = json_str(body, "csv", "")
    let (run, errs) = self.store.preview_population_import(pid, csv, user)
    @plugin_kit.send_json(conn, 200, run.to_json(errors=errs))
    return
  }

  // GET /api/imports/{id} (getImport)
  if n == 3 && segs[1] == "imports" && method_str == "GET" {
    drain_body(body_reader)
    match self.store.get_import_run(segs[2]) {
      Some((run, errs)) =>
        @plugin_kit.send_json(conn, 200, run.to_json(errors=errs))
      None => raise @plugin_kit.NotFound("未找到导入批次")
    }
    return
  }

  // POST /api/imports/{id}/commit (commitImport)
  if n == 4 && segs[1] == "imports" && segs[3] == "commit" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let p_hash = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, route_sig, user.userid, p_hash)
      is Some((sc, payload)) {
      @plugin_kit.send_json(conn, sc, payload)
      return
    }
    let pop = self.store.commit_population_import(
      segs[2],
      json_str(body, "name", ""),
      json_str(body, "appendFromPopulationId", ""),
      user,
    )
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_sig,
      user.userid,
      p_hash,
      201,
      pop.to_json(),
    )
    return
  }

  // POST /api/exports (createExport)
  if n == 2 && segs[1] == "exports" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let kind = json_str(body, "kind", "findings")
    let pid = json_str(body, "projectId", "")
    let (filename, csv_str) = self.store.build_export_csv(kind, pid, user)
    let token = self.downloads.create_bytes(
      filename,
      @utf8.encode(csv_str),
      mime="text/csv; charset=utf-8",
      inline=false,
      ttl_ms=86_400_000L,
    )
    let res_obj : Map[String, Json] = Map([])
    res_obj["downloadUrl"] = Json::string("/apps/audit/downloads/\{token}")
    res_obj["filename"] = Json::string(filename)
    res_obj["kind"] = Json::string(kind)
    let job = self.store.create_job(
      "export.\{kind}",
      "completed",
      idem_key,
      Json::object(res_obj).stringify(),
      user.userid,
    )
    let out : Map[String, Json] = Map([])
    out["jobId"] = Json::string(job.id)
    out["status"] = Json::string("completed")
    out["filename"] = Json::string(filename)
    out["downloadUrl"] = Json::string("/apps/audit/downloads/\{token}")
    @plugin_kit.send_json(conn, 202, Json::object(out))
    return
  }

  // GET /api/jobs/{id} (getJob)
  if n == 3 && segs[1] == "jobs" && method_str == "GET" {
    drain_body(body_reader)
    match self.store.get_job(segs[2]) {
      Some(j) => @plugin_kit.send_json(conn, 200, j.to_json())
      None => raise @plugin_kit.NotFound("未找到任务记录")
    }
    return
  }

  // POST /api/files (uploadFile)
  if n == 2 && segs[1] == "files" && method_str == "POST" {
    let ct = header_val(req.headers, "Content-Type")
    let raw_bytes = @plugin_kit.read_body_bytes(
      body_reader,
      MAX_SINGLE_UPLOAD_BYTES,
    )
    let mut filename = "evidence.bin"
    let mut file_bytes = raw_bytes
    let mut classification = "restricted"
    if ct.to_lower().contains("multipart/form-data") {
      let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
      let mut got_file = false
      for part in parts {
        if part.name == "classification" {
          classification = (@utf8.decode(part.data) catch { _ => "restricted" })
            .trim()
            .to_owned()
        } else if part.filename is Some(fn_raw) && fn_raw != "" {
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
    let rec = self.store.insert_file_record(
      user.domain_id,
      storage_key,
      validated.filename,
      validated.content_type,
      file_bytes.length().to_int64(),
      sha,
      classification,
      user,
    )
    @plugin_kit.send_json(conn, 201, rec.to_json())
    return
  }

  // GET /api/files/{id}/download (downloadFile - per-request auth + missing-file check AU-07)
  if n == 4 && segs[1] == "files" && segs[3] == "download" &&
    method_str == "GET" {
    drain_body(body_reader)
    let rec = match self.store.get_file_record(segs[2]) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("未找到对应的附件记录")
    }
    // System admin without audit role cannot download restricted audit evidence unless uploader (C2)
    if !user.can_access_audit_workspace() && rec.uploaded_by != user.userid {
      raise @plugin_kit.NotFound("未找到对应的附件记录")
    }
    let disk_path = "\{self.config.uploads_dir}/\{rec.storage_key}"
    let exists = @fs.exists(disk_path)
    if !exists {
      let em : Map[String, Json] = Map([])
      em["request_id"] = Json::string(req_id)
      em["code"] = Json::string("FILE_MISSING")
      em["message"] = Json::string("附件实体文件缺失，请依据备份清单核对并恢复")
      em["fileId"] = Json::string(rec.id)
      em["expectedSha256"] = Json::string(rec.sha256)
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
      rec.filename,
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

  // GET /api/backup/manifest (AU-07 backup & attachment integrity verification)
  if n == 3 && segs[1] == "backup" && segs[2] == "manifest" &&
    method_str == "GET" {
    drain_body(body_reader)
    if !user.can_manage_settings() {
      raise @plugin_kit.Forbidden("仅管理员或内审负责人可校验备份完整性清单")
    }
    let files = self.store.list_all_files()
    let mut missing_cnt = 0
    let mut verified_cnt = 0
    let manifest_items : Array[Json] = []
    for f in files {
      let disk_path = "\{self.config.uploads_dir}/\{f.storage_key}"
      let present = @fs.exists(disk_path)
      let mut sha_ok = false
      if present {
        let b = @fs.read_file(disk_path).binary() catch { _ => b"" }
        sha_ok = @plugin_kit.sha256_hex(b) == f.sha256
      }
      if present && sha_ok {
        verified_cnt = verified_cnt + 1
      } else {
        missing_cnt = missing_cnt + 1
      }
      let fm : Map[String, Json] = Map([])
      fm["fileId"] = Json::string(f.id)
      fm["filename"] = Json::string(f.filename)
      fm["sha256"] = Json::string(f.sha256)
      fm["present"] = Json::boolean(present)
      fm["shaMatch"] = Json::boolean(sha_ok)
      manifest_items.push(Json::object(fm))
    }
    let m : Map[String, Json] = Map([])
    m["generatedAt"] = Json::string(@plugin_kit.now_iso())
    m["dbIntegrity"] = Json::string("ok")
    m["totalFiles"] = Json::number(files.length().to_double())
    m["verifiedFiles"] = Json::number(verified_cnt.to_double())
    m["missingOrCorruptFiles"] = Json::number(missing_cnt.to_double())
    m["files"] = Json::array(manifest_items)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/audit-events (listAuditEvents)
  if n == 2 && segs[1] == "audit-events" && method_str == "GET" {
    drain_body(body_reader)
    if !user.can_manage_settings() && !user.can_review() && !user.can_lead_project() {
      raise @plugin_kit.Forbidden("无权查看审计追踪日志")
    }
    let limit = @string.parse_int(query.get("limit").unwrap_or("100")) catch {
      _ => 100
    }
    let items = self.store.list_audit_events(
      limit=if limit > 200 { 200 } else if limit <= 0 { 50 } else { limit },
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(e) { e.to_json() }))
    m["as_of"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET/PUT /api/settings (getSettings / updateSettings)
  if n == 2 && segs[1] == "settings" && method_str == "GET" {
    drain_body(body_reader)
    if !user.can_manage_settings() {
      raise @plugin_kit.Forbidden("仅管理员或内审负责人可查看系统设置")
    }
    let raw = self.store.get_kv("settings").unwrap_or("{}")
    let m : Map[String, Json] = Map([])
    m["settings"] = parse_json_or_object(raw)
    m["roles"] = Json::array(
      self.store.list_role_bindings().map(fn(r) { r.to_json() }),
    )
    m["storageUsedBytes"] = Json::number(
      self.store.workspace_storage_used_bytes().to_double(),
    )
    m["storageQuotaBytes"] = Json::number(WORKSPACE_QUOTA_BYTES.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "settings" && method_str == "PUT" {
    let (_, body) = read_body_raw_and_object(body_reader)
    if !user.can_manage_settings() {
      raise @plugin_kit.Forbidden("仅管理员或内审负责人可修改系统设置")
    }
    let next_json = Json::object(body).stringify()
    self.store.set_kv("settings", next_json)
    self.store.record_audit_event(
      "internal_audit",
      "settings",
      "global",
      user.userid,
      user.nickname,
      "settings.update",
      after_json=next_json,
    )
    @plugin_kit.send_json(conn, 200, Json::object(body))
    return
  }

  // GET/POST /api/templates & POST /api/templates/{id}/versions
  if n == 2 && segs[1] == "templates" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(
      self.store.list_templates().map(fn(t) { t.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "templates" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let content = match body.get("content") {
      Some(j) => j.stringify()
      None => "{}"
    }
    let created = self.store.create_template(
      json_str(body, "code", ""),
      json_str(body, "name", ""),
      json_str(body, "kind", "program"),
      content,
      user,
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }
  if n == 4 && segs[1] == "templates" && segs[3] == "versions" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let content = match body.get("content") {
      Some(j) => j.stringify()
      None => "{}"
    }
    let ver = self.store.create_template_version(segs[2], content, user)
    let m : Map[String, Json] = Map([])
    m["templateId"] = Json::string(segs[2])
    m["versionNo"] = Json::number(ver.to_double())
    @plugin_kit.send_json(conn, 201, Json::object(m))
    return
  }

  // DELETE /api/drafts/{kind}/{id} (deleteDraft)
  if n == 4 && segs[1] == "drafts" && method_str == "DELETE" {
    drain_body(body_reader)
    self.store.delete_draft(segs[2], segs[3], user)
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET/POST/DELETE /api/roles
  if n == 2 && segs[1] == "roles" && method_str == "GET" {
    drain_body(body_reader)
    if !user.can_manage_settings() {
      raise @plugin_kit.Forbidden("无权查看角色绑定")
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(
      self.store.list_role_bindings().map(fn(r) { r.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "roles" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let created = self.store.upsert_role_binding(
      json_int(body, "userid", 0),
      json_str(body, "nickname", ""),
      json_str(body, "role", ""),
      json_str(body, "domainId", "internal_audit"),
      json_bool(body, "active", true),
      user,
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }
  if n == 3 && segs[1] == "roles" && method_str == "DELETE" {
    drain_body(body_reader)
    self.store.delete_role_binding(segs[2], user)
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/task-links (associate real host task after addTask confirmation)
  if n == 2 && segs[1] == "task-links" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let link = self.store.record_task_link(
      json_str(body, "entityType", "action"),
      json_str(body, "entityId", ""),
      json_int(body, "hostTaskId", 0),
      json_str(body, "title", ""),
      user,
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
