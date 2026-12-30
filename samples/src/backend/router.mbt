///|
/// HTTP router, authentication, RBAC, AI guardrails, C7 Public Confirmation Security Headers,
/// federated unified search (`GET /api/unified-search`), and pre-compressed static SPA serving
/// for Sample Management (samples).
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
fn public_security_headers(
  frame_ancestors : String,
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Cache-Control")] = "no-store, no-cache, must-revalidate"
  h[@http.CaseInsensitiveString("Pragma")] = "no-cache"
  h[@http.CaseInsensitiveString("Referrer-Policy")] = "no-referrer"
  h[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
  h[@http.CaseInsensitiveString("Content-Security-Policy")] = "default-src 'self'; frame-ancestors \{frame_ancestors}"
  h
}

///|
async fn send_err(
  conn : @http.ServerConnection,
  err : @plugin_kit.ApiFail,
  request_id~ : String = "",
  extra_headers~ : Map[@http.CaseInsensitiveString, String] = Map([]),
) -> Unit {
  let code = @plugin_kit.api_fail_code(err)
  let msg = @plugin_kit.api_fail_message(err)
  let status = @plugin_kit.api_fail_status(err)
  let obj : Map[String, Json] = Map([])
  obj["request_id"] = Json::string(
    if request_id == "" { next_id("req") } else { request_id },
  )
  obj["code"] = Json::string(code)
  obj["error"] = Json::string(msg)
  obj["message"] = Json::string(msg)
  obj["field_errors"] = Json::array([])
  @plugin_kit.send_json(conn, status, Json::object(obj), extra_headers~)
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
fn normalize_pathname(pathname : String) -> String {
  if pathname == "/apps/samples/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/samples/api/") {
    return pathname[13:].to_owned()
  }
  if pathname.has_prefix("/apps/samples/public/") {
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
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  let is_admin = u.is_admin || self.config.admin_user_ids.contains(u.userid)
  let is_sales = is_admin ||
    self.config.sales_user_ids.contains(u.userid) ||
    self.config.sales_user_ids.is_empty()
  let is_engineer = is_admin ||
    self.config.engineer_user_ids.contains(u.userid) ||
    self.config.engineer_user_ids.is_empty()
  let is_custodian = is_admin ||
    self.config.custodian_user_ids.contains(u.userid) ||
    self.config.custodian_user_ids.is_empty()
  let is_approver = is_admin ||
    self.config.approver_user_ids.contains(u.userid) ||
    self.config.approver_user_ids.is_empty()
  // C2/C7: Customer address access is explicitly scoped; if address_viewer_ids configured, only those + sales/custodian in pilot mode
  let can_view_address = if self.config.address_viewer_ids.is_empty() {
    is_sales || is_custodian
  } else {
    self.config.address_viewer_ids.contains(u.userid)
  }
  let is_ai = header_val(headers, "x-ai-caller").to_lower() == "true" ||
    header_val(headers, "x-agent-caller").to_lower() == "true"
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin,
    is_sales,
    is_engineer,
    is_custodian,
    is_approver,
    can_view_address,
    is_ai,
    token: u.token,
  }
}

///|
pub async fn AppState::serve(self : AppState, server : @http.Server) -> Unit {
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
  let norm_path = normalize_pathname(raw_path)

  // Public C7 Customer Confirmation endpoints (explicitly opted-in per spec grant)
  if norm_path.has_prefix("/public/sample-confirmations/") {
    let req_id = header_val(req.headers, "x-request-id")
    let sec_headers = public_security_headers(self.config.frame_ancestors)
    self.handle_public_confirmation(
      req.meth,
      norm_path,
      req_id,
      sec_headers,
      body_reader,
      conn,
    ) catch {
      e =>
        send_err(
          conn,
          @plugin_kit.to_api_fail(e),
          request_id=req_id,
          extra_headers=sec_headers,
        )
    }
    return
  }

  if norm_path.has_prefix("/api/") || norm_path == "/api" {
    let req_id = header_val(req.headers, "x-request-id")
    self.handle_api(req.meth, norm_path, query, req.headers, body_reader, conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e), request_id=req_id)
    }
    return
  }

  drain_body(body_reader)
  let is_head = req.meth is @http.Head
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/samples",
    raw_path,
    is_head,
    req.headers,
    conn,
  )
}

///|
async fn AppState::handle_public_confirmation(
  self : AppState,
  meth : @http.RequestMethod,
  norm_path : String,
  request_id : String,
  sec_headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(norm_path)
  if segs.length() != 3 ||
    segs[0] != "public" ||
    segs[1] != "sample-confirmations" {
    drain_body(body_reader)
    raise @plugin_kit.NotFound("无效的公开确认地址")
  }
  let raw_token = segs[2]
  if meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_public_confirmation_page(raw_token)
    @plugin_kit.send_json(conn, 200, res, extra_headers=sec_headers)
    return
  }
  if meth is @http.Post {
    let body = read_optional_json_object(body_reader, max_bytes=256 * 1024)
    let res = self.store.submit_public_confirmation(
      raw_token,
      body,
      request_id~,
    )
    @plugin_kit.send_json(conn, 200, res, extra_headers=sec_headers)
    return
  }
  drain_body(body_reader)
  raise @plugin_kit.BadRequest("METHOD_NOT_ALLOWED", "不支持的请求方法")
}

///|
fn query_int(
  query : Map[String, String],
  key : String,
  default_val~ : Int32 = 0,
) -> Int32 {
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

  // Public health check
  if segs.length() == 2 && segs[1] == "health" && meth is @http.Get {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("samples")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  let user = self.authenticate_request(headers)
  let idem_key = header_val(headers, "idempotency-key").trim().to_owned()
  let request_id = header_val(headers, "x-request-id").trim().to_owned()

  // GET /api/me
  if segs.length() == 2 && segs[1] == "me" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, user.to_json())
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if segs.length() == 2 && segs[1] == "unified-search" && meth is @http.Get {
    drain_body(body_reader)
    let t1 = query_str(query, "term")
    let raw_term = if t1 != "" { t1 } else { query_str(query, "q") }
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
    let res = self.store.unified_search(
      user,
      raw_term,
      limit~,
      offset~,
      is_en~,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/dashboard & GET /api/sample-metrics
  if segs.length() == 2 &&
    (segs[1] == "dashboard" || segs[1] == "sample-metrics") &&
    meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_sample_metrics(
      spec_version_id=query_str(query, "spec_version_id"),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/locations
  if segs.length() == 2 && segs[1] == "locations" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_locations())
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_location(body, user, idem_key~, request_id~)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // /api/sample-requests
  if segs.length() == 2 && segs[1] == "sample-requests" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_sample_requests(
        status=query_str(query, "status"),
        customer=query_str(query, "customer"),
        q=query_str(query, "q"),
        limit=query_int(query, "limit", default_val=100),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_sample_request(
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // GET /api/sample-requests/{id}
  if segs.length() == 3 && segs[1] == "sample-requests" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_sample_request(segs[2], user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/sample-requests/{id}/revisions
  if segs.length() == 4 &&
    segs[1] == "sample-requests" &&
    segs[3] == "revisions" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.create_spec_revision(
      segs[2],
      body,
      user,
      idem_key~,
      request_id~,
    )
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // /api/sample-specs/{id}/(approve|builds|confirmations|confirmation-grants)
  if segs.length() == 4 && segs[1] == "sample-specs" && meth is @http.Post {
    let spec_id = segs[2]
    let body = read_optional_json_object(body_reader)
    if segs[3] == "approve" {
      let res = self.store.approve_sample_spec(
        spec_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if segs[3] == "builds" {
      let res = self.store.create_sample_build(
        spec_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
    if segs[3] == "confirmations" {
      let res = self.store.record_sample_customer_feedback(
        spec_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
    if segs[3] == "confirmation-grants" {
      let raw_token = @plugin_kit.generate_token(bytes=32)
      let res = self.store.create_confirmation_grant_with_token(
        spec_id,
        body,
        raw_token,
        user,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // DELETE /api/confirmation-grants/{id}
  if segs.length() == 3 &&
    segs[1] == "confirmation-grants" &&
    meth is @http.Delete {
    drain_body(body_reader)
    let res = self.store.revoke_confirmation_grant(segs[2], user, request_id~)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/sample-builds/{id}/(progress|receive)
  if segs.length() == 4 && segs[1] == "sample-builds" && meth is @http.Post {
    let build_id = segs[2]
    let body = read_optional_json_object(body_reader)
    if segs[3] == "progress" {
      let res = self.store.record_build_progress(
        build_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if segs[3] == "receive" {
      let res = self.store.receive_sample_units(
        build_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // GET /api/sample-units
  if segs.length() == 2 && segs[1] == "sample-units" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_sample_units(
      custody_status=query_str(query, "custody_status"),
      spec_version_id=query_str(query, "spec_version_id"),
      location_id=query_str(query, "location_id"),
      unit_code=query_str(query, "unit_code"),
      q=query_str(query, "q"),
      limit=query_int(query, "limit", default_val=100),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/sample-units/{id}/(customer-return|dispositions)
  if segs.length() == 4 && segs[1] == "sample-units" && meth is @http.Post {
    let uid = segs[2]
    let body = read_optional_json_object(body_reader)
    if segs[3] == "customer-return" {
      let res = self.store.receive_customer_sample_return(
        uid,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if segs[3] == "dispositions" {
      let res = self.store.request_sample_disposition(
        uid,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // /api/sample-shipments
  if segs.length() == 2 && segs[1] == "sample-shipments" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_sample_shipments(
        user,
        status=query_str(query, "status"),
        request_id=query_str(query, "request_id"),
        q=query_str(query, "q"),
        limit=query_int(query, "limit", default_val=100),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_sample_shipment(
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // POST /api/sample-shipments/preview
  if segs.length() == 3 &&
    segs[1] == "sample-shipments" &&
    segs[2] == "preview" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.preview_sample_shipment(body, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/sample-shipments/{id}/(dispatch|tracking-events|receipt)
  if segs.length() == 4 && segs[1] == "sample-shipments" && meth is @http.Post {
    let sh_id = segs[2]
    let body = read_optional_json_object(body_reader)
    if segs[3] == "dispatch" {
      let res = self.store.dispatch_sample_shipment(
        sh_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if segs[3] == "tracking-events" {
      let res = self.store.record_sample_tracking(
        sh_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
    if segs[3] == "receipt" {
      let res = self.store.confirm_sample_physical_receipt(
        sh_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
  }

  // /api/golden-samples
  if segs.length() == 2 && segs[1] == "golden-samples" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_golden_samples(
        status=query_str(query, "status"),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.seal_golden_sample(
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // /api/golden-samples/{id}/(unseal-request|unseal-review)
  if segs.length() == 4 && segs[1] == "golden-samples" && meth is @http.Post {
    let gs_id = segs[2]
    let body = read_optional_json_object(body_reader)
    if segs[3] == "unseal-request" {
      let res = self.store.request_golden_unseal(
        gs_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if segs[3] == "unseal-review" {
      let res = self.store.review_golden_unseal(
        gs_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
  }

  // /api/sample-loans
  if segs.length() == 2 && segs[1] == "sample-loans" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_sample_loans(status=query_str(query, "status"))
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.borrow_sample_units(
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // /api/sample-loans/{id}/(extend|returns)
  if segs.length() == 4 && segs[1] == "sample-loans" && meth is @http.Post {
    let loan_id = segs[2]
    let body = read_optional_json_object(body_reader)
    if segs[3] == "extend" {
      let res = self.store.extend_sample_loan(
        loan_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if segs[3] == "returns" {
      let res = self.store.return_sample_units(
        loan_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
  }

  // /api/sample-dispositions & /api/sample-dispositions/{id}/review
  if segs.length() == 2 &&
    segs[1] == "sample-dispositions" &&
    meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_sample_dispositions(
      status=query_str(query, "status"),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 4 &&
    segs[1] == "sample-dispositions" &&
    segs[3] == "review" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.review_sample_disposition(
      segs[2],
      body,
      user,
      idem_key~,
      request_id~,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/sample-counts
  if segs.length() == 2 && segs[1] == "sample-counts" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_sample_counts())
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.count_sample_room(
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // C5 Common Endpoints
  if segs.length() == 2 && segs[1] == "audit-events" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_audit_events(
      entity_type=query_str(query, "entity_type"),
      limit=query_int(query, "limit", default_val=80),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  if segs.length() == 2 && segs[1] == "settings" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.get_settings())
      return
    }
    if meth is @http.Put {
      let body = read_optional_json_object(body_reader)
      let res = self.store.update_settings(body, user, request_id~)
      @plugin_kit.send_json(conn, 200, res)
      return
    }
  }

  if segs.length() == 2 && segs[1] == "templates" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_templates())
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_template(body, user, request_id~)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  if segs.length() == 4 &&
    segs[1] == "templates" &&
    segs[3] == "versions" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.create_template_version(
      segs[2],
      body,
      user,
      request_id~,
    )
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  if segs.length() == 3 &&
    segs[1] == "imports" &&
    segs[2] == "preview" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.preview_import(body, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  if segs.length() == 4 &&
    segs[1] == "imports" &&
    segs[3] == "commit" &&
    meth is @http.Post {
    drain_body(body_reader)
    let res = self.store.commit_import(segs[2], user, request_id~)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  if segs.length() == 3 && segs[1] == "imports" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_import(segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  if segs.length() == 2 && segs[1] == "exports" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.create_export(body, user, request_id~)
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  if segs.length() == 3 && segs[1] == "jobs" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_job(segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  if segs.length() == 2 && segs[1] == "task-links" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.create_task_link(body, user, request_id~)
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  if segs.length() == 4 && segs[1] == "drafts" && meth is @http.Delete {
    drain_body(body_reader)
    let res = self.store.delete_draft(segs[2], segs[3], user, request_id~)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/files (validated upload with magic/ext/size check)
  if segs.length() == 2 && segs[1] == "files" && meth is @http.Post {
    require_human(user, "upload_file")
    let ct = header_val(headers, "content-type")
    let raw = @plugin_kit.read_body_bytes(body_reader, MAX_UPLOAD_FILE_BYTES)
    let parts = @plugin_kit.parse_multipart(ct, raw)
    if parts.is_empty() {
      raise @plugin_kit.BadRequest("EMPTY_UPLOAD", "未收到上传文件")
    }
    let part = parts[0]
    let fname = part.filename.unwrap_or("upload.bin")
    match
      @plugin_kit.validate_upload(
        fname,
        part.content_type,
        part.data,
        allowed_exts=["png", "jpg", "jpeg", "webp", "pdf", "csv", "txt"],
        max_bytes=MAX_UPLOAD_FILE_BYTES,
      ) {
      Err(e) => raise e
      Ok(val) => {
        let storage_key = "\{@plugin_kit.random_hex(16)}.\{val.ext}"
        let disk_path = "\{self.config.uploads_dir}/\{storage_key}"
        @fs.write_file(disk_path, part.data, permission=0o644) catch {
          _ => raise @plugin_kit.Internal("附件写入磁盘失败")
        }
        let sha = @plugin_kit.sha256_hex(part.data)
        let rec = self.store.save_file_record(
          storage_key,
          val.filename,
          val.content_type,
          val.size,
          sha,
          user,
        )
        @plugin_kit.send_json(conn, 201, rec)
        return
      }
    }
  }

  // GET /api/files/{id}/download
  if segs.length() == 4 &&
    segs[1] == "files" &&
    segs[3] == "download" &&
    meth is @http.Get {
    drain_body(body_reader)
    require_human(user, "download_file")
    let (storage_key, orig_name, mime_type) = self.store.get_file_record(
      segs[2],
    )
    let disk_path = "\{self.config.uploads_dir}/\{storage_key}"
    let data = @fs.read_file(disk_path).binary() catch {
      _ => raise @plugin_kit.NotFound("附件文件不存在或已清理")
    }
    let disp = if @plugin_kit.is_safe_inline_mime(mime_type) {
      @plugin_kit.content_disposition_header("inline", orig_name)
    } else {
      @plugin_kit.content_disposition_header("attachment", orig_name)
    }
    let eh : Map[@http.CaseInsensitiveString, String] = Map([])
    eh[@http.CaseInsensitiveString("Content-Disposition")] = disp
    eh[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
    eh[@http.CaseInsensitiveString("Cache-Control")] = "private, no-store"
    @plugin_kit.send_bytes(
      conn,
      200,
      data,
      content_type=mime_type,
      extra_headers=eh,
    )
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("未找到对应的接口路径：\{api_path}")
}
