///|
/// HTTP router, authentication, and static SPA serving for Customer Success (cs).
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  mut auth_hook : ((String) -> AuthUser?)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path, skip_seed=config.skip_seed)
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.admin_user_ids,
    dev_bypass_auth=config.dev_bypass_auth,
  )
  { config, store, auth, auth_hook: None }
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
  request_id~ : String = "",
) -> Unit {
  let code = @plugin_kit.api_fail_code(err)
  let msg = @plugin_kit.api_fail_message(err)
  let status = @plugin_kit.api_fail_status(err)
  let obj : Map[String, Json] = Map([])
  obj["request_id"] = Json::string(if request_id == "" { next_id("req") } else { request_id })
  obj["code"] = Json::string(code)
  obj["error"] = Json::string(msg)
  obj["message"] = Json::string(msg)
  obj["field_errors"] = Json::array([])
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 10 * 1024 * 1024,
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
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  name : String,
) -> String {
  headers.get(@http.CaseInsensitiveString(name)).unwrap_or("")
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/cs/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/cs/api/") {
    return pathname[8:].to_owned()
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
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  let is_admin = u.is_admin || self.config.admin_user_ids.contains(u.userid)
  let is_csm = is_admin || self.config.csm_user_ids.contains(u.userid)
  let is_reviewer = is_admin || self.config.reviewer_user_ids.contains(u.userid)
  // C2: System administrators do not automatically inherit sensitive contact read permissions
  // unless explicitly granted via CS_SENSITIVE_VIEWER_IDS or CS_CSM_USER_IDS.
  let can_view_sensitive = self.config.sensitive_viewer_ids.contains(u.userid) ||
    self.config.csm_user_ids.contains(u.userid)
  let is_ai = header_val(headers, "x-ai-caller").to_lower() == "true" ||
    header_val(headers, "x-agent-caller").to_lower() == "true"
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin,
    is_csm,
    is_reviewer,
    can_view_sensitive: if is_ai { false } else { can_view_sensitive },
    is_ai,
    token: u.token,
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  server : @http.Server,
) -> Unit {
  server.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  ) catch {
    e => println("HTTP server stopped: \{e}")
  }
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_path)

  if api_path.has_prefix("/api/") || api_path == "/api" {
    let req_id = header_val(req.headers, "x-request-id")
    self.handle_api(req.meth, api_path, query, req.headers, body_reader, conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e), request_id=req_id)
    }
    return
  }

  drain_body(body_reader)
  let is_head = req.meth is @http.Head
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/cs",
    raw_path,
    is_head,
    req.headers,
    conn,
  )
}

///|
fn query_int(query : Map[String, String], key : String, default_val~ : Int32 = 0) -> Int32 {
  match query.get(key) {
    Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    None => default_val
  }
}

///|
fn query_str(query : Map[String, String], key : String) -> String {
  match query.get(key) {
    Some(s) => s.trim().to_owned()
    None => ""
  }
}

///|
async fn AppState::handle_api(
  self : AppState,
  meth : @http.RequestMethod,
  api_path : String,
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(api_path)
  // segs[0] == "api"

  // Public health check
  if segs.length() == 2 && segs[1] == "health" && meth is @http.Get {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("cs")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  let user = self.authenticate_request(headers)
  let idem_key = header_val(headers, "idempotency-key").trim().to_owned()

  // GET /api/me
  if segs.length() == 2 && segs[1] == "me" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, user.to_json())
    return
  }

  // GET /api/unified-search?term=&limit=&cursor= (Federated Search §1.5)
  if segs.length() == 2 && segs[1] == "unified-search" && meth is @http.Get {
    drain_body(body_reader)
    let raw_term = match query.get("term") {
      Some(v) => v.trim().to_owned()
      None => query_str(query, "q")
    }
    let limit_raw = query_int(query, "limit", default_val=10)
    let limit = if limit_raw < 1 {
      1
    } else if limit_raw > 50 {
      50
    } else {
      limit_raw
    }
    let offset_raw = query_int(query, "cursor", default_val=0)
    let offset = if offset_raw < 0 { 0 } else { offset_raw }
    let is_en = header_val(headers, "accept-language").to_lower().has_prefix("en")

    let (entries, has_more) = if raw_term == "" {
      ([], false)
    } else {
      self.store.unified_search(user, raw_term, is_en, limit, offset)
    }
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

  // GET /api/dashboard & GET /api/cs-metrics
  if segs.length() == 2 && (segs[1] == "dashboard" || segs[1] == "cs-metrics") && meth is @http.Get {
    drain_body(body_reader)
    let _ = self.store.sync_overdue_renewals()
    let res = self.store.get_portfolio_metrics(user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/customers
  if segs.length() == 2 && segs[1] == "customers" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_customers(
        user,
        csm_id=query_int(query, "csm_id"),
        segment=query_str(query, "segment"),
        status=query_str(query, "status"),
        health_band=query_str(query, "health_band"),
        renewal_before=query_str(query, "renewal_before"),
        q=query_str(query, "q"),
        limit=query_int(query, "limit", default_val=50),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_customer_draft(body, user, idempotency_key=idem_key)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // /api/customers/{id} and sub-resources
  if segs.length() >= 3 && segs[1] == "customers" {
    let cid = @plugin_kit.url_decode(segs[2])
    if segs.length() == 3 && meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.get_customer_detail(cid, user)
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if segs.length() == 4 {
      let sub = segs[3]
      if sub == "health-history" && meth is @http.Get {
        drain_body(body_reader)
        let res = self.store.get_customer_health_history(cid)
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      if meth is @http.Post {
        let body = read_optional_json_object(body_reader)
        match sub {
          "activate" => {
            let res = self.store.activate_customer(cid, body, user, idempotency_key=idem_key)
            @plugin_kit.send_json(conn, 200, res)
            return
          }
          "handoff" => {
            let res = self.store.handoff_customer(cid, body, user, idempotency_key=idem_key)
            @plugin_kit.send_json(conn, 200, res)
            return
          }
          "merge" => {
            let res = self.store.merge_customers(cid, body, user, idempotency_key=idem_key)
            @plugin_kit.send_json(conn, 200, res)
            return
          }
          "contacts" => {
            let res = self.store.create_contact(cid, body, user)
            @plugin_kit.send_json(conn, 201, res)
            return
          }
          "plans" => {
            let res = self.store.create_success_plan_draft(cid, body, user, idempotency_key=idem_key)
            @plugin_kit.send_json(conn, 201, res)
            return
          }
          "touchpoints" => {
            let res = self.store.record_touchpoint(cid, body, user)
            @plugin_kit.send_json(conn, 201, res)
            return
          }
          _ => ()
        }
      }
    }
  }

  // /api/success-plans
  if segs.length() == 2 && segs[1] == "success-plans" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_success_plans(
      customer_id=query_str(query, "customer_id"),
      status=query_str(query, "status"),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 4 && segs[1] == "success-plans" && segs[3] == "activate" && meth is @http.Post {
    drain_body(body_reader)
    let pid = @plugin_kit.url_decode(segs[2])
    let res = self.store.activate_success_plan(pid, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/milestones/{id}/(submit|verify|extensions)
  if segs.length() == 4 && segs[1] == "milestones" && meth is @http.Post {
    let mid = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    match segs[3] {
      "submit" => {
        let res = self.store.submit_milestone(mid, body, user)
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      "verify" => {
        let res = self.store.verify_milestone(mid, body, user)
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      "extensions" => {
        let res = self.store.extend_milestone(mid, body, user)
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      _ => ()
    }
  }

  // /api/scorecards
  if segs.length() == 2 && segs[1] == "scorecards" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_scorecards()
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_scorecard_draft(body, user)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }
  if segs.length() == 4 && segs[1] == "scorecards" && segs[3] == "publish" && meth is @http.Post {
    drain_body(body_reader)
    let sid = @plugin_kit.url_decode(segs[2])
    let res = self.store.publish_scorecard(sid, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/metric-observations
  if segs.length() == 2 && segs[1] == "metric-observations" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.record_metric_observation(body, user)
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // /api/service-instances/{id}/health-preview
  if segs.length() == 4 && segs[1] == "service-instances" && segs[3] == "health-preview" && meth is @http.Post {
    let sid = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    let res = self.store.preview_customer_health(sid, body, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/signals
  if segs.length() == 2 && segs[1] == "signals" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_signals(
      state=query_str(query, "state"),
      customer_id=query_str(query, "customer_id"),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 4 && segs[1] == "signals" && meth is @http.Post {
    let sid = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    match segs[3] {
      "acknowledge" => {
        let res = self.store.acknowledge_signal(sid, body, user)
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      "playbooks" => {
        let res = self.store.start_recovery_playbook(sid, body, user)
        @plugin_kit.send_json(conn, 201, res)
        return
      }
      _ => ()
    }
  }

  // /api/renewals
  if segs.length() == 2 && segs[1] == "renewals" {
    if meth is @http.Get {
      drain_body(body_reader)
      let _ = self.store.sync_overdue_renewals()
      let res = self.store.list_renewals(
        user,
        status=query_str(query, "status"),
        customer_id=query_str(query, "customer_id"),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_renewal_cycle(body, user, idempotency_key=idem_key)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }
  if segs.length() == 4 && segs[1] == "renewals" && meth is @http.Post {
    let rid = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    match segs[3] {
      "followups" => {
        let res = self.store.record_renewal_followup(rid, body, user)
        @plugin_kit.send_json(conn, 201, res)
        return
      }
      "outcome" => {
        let res = self.store.confirm_renewal_outcome(rid, body, user, idempotency_key=idem_key)
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      _ => ()
    }
  }

  // /api/imports/*
  if segs.length() == 3 && segs[1] == "imports" && segs[2] == "preview" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.preview_import(body, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 4 && segs[1] == "imports" && segs[3] == "commit" && meth is @http.Post {
    drain_body(body_reader)
    let rid = @plugin_kit.url_decode(segs[2])
    let res = self.store.commit_import(rid, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 3 && segs[1] == "imports" && meth is @http.Get {
    drain_body(body_reader)
    let rid = @plugin_kit.url_decode(segs[2])
    let res = self.store.get_import(rid)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/audit-events
  if segs.length() == 2 && segs[1] == "audit-events" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_audit_events(
      user,
      entity_type=query_str(query, "entity_type"),
      limit=query_int(query, "limit", default_val=50),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/settings
  if segs.length() == 2 && segs[1] == "settings" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.get_settings()
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Put {
      let body = read_optional_json_object(body_reader)
      let res = self.store.update_settings(body, user)
      @plugin_kit.send_json(conn, 200, res)
      return
    }
  }

  // DELETE /api/drafts/{kind}/{id}
  if segs.length() == 4 && segs[1] == "drafts" && meth is @http.Delete {
    drain_body(body_reader)
    let kind = @plugin_kit.url_decode(segs[2])
    let did = @plugin_kit.url_decode(segs[3])
    let res = self.store.delete_draft(kind, did, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("未找到对应的 API 路由")
}
