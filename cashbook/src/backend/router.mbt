///|
/// HTTP router, actor role authentication, 422 semantic error mapping,
/// file upload/download, and static SPA serving for Cashbook.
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
    admin_user_ids=config.supervisor_user_ids,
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
  let raw_status = @plugin_kit.api_fail_status(err)
  let status = if raw_status == 400 && is_422_error_code(code) {
    422
  } else {
    raw_status
  }
  let obj : Map[String, Json] = Map([])
  obj["request_id"] = Json::string(
    if request_id == "" { next_id("req") } else { request_id },
  )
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
  if pathname == "/apps/cashbook/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/cashbook/api/") {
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
  let nick = u.nickname.trim().to_owned()
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  let no_explicit_roles = self.config.supervisor_user_ids.is_empty() &&
    self.config.cashier_user_ids.is_empty() &&
    self.config.reviewer_user_ids.is_empty()
  let is_supervisor = self.config.supervisor_user_ids.contains(u.userid) ||
    (no_explicit_roles && u.is_admin)
  let is_cashier = self.config.cashier_user_ids.contains(u.userid) ||
    is_supervisor ||
    no_explicit_roles
  let is_reviewer = self.config.reviewer_user_ids.contains(u.userid) ||
    is_supervisor
  let is_ai = header_val(headers, "x-ai-caller").to_lower() == "true" ||
    header_val(headers, "x-agent-caller").to_lower() == "true"
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin: u.is_admin,
    is_supervisor: if is_ai { false } else { is_supervisor },
    is_cashier: if is_ai { false } else { is_cashier },
    is_reviewer: if is_ai { false } else { is_reviewer },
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
    "/apps/cashbook",
    raw_path,
    is_head,
    req.headers,
    conn,
  )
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
    m["service"] = Json::string("cashbook")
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

  // GET /api/dashboard & GET /api/cash-metrics
  if segs.length() == 2 &&
    (segs[1] == "dashboard" || segs[1] == "cash-metrics") &&
    meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_cash_metrics(user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/cash-locations
  if segs.length() == 2 && segs[1] == "cash-locations" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_cash_locations(
        user,
        currency=query_str(query, "currency"),
        status=query_str(query, "status"),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_cash_location(
        body,
        user,
        idempotency_key=idem_key,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // POST /api/cash-locations/{id}/rebuild-balance
  if segs.length() == 4 &&
    segs[1] == "cash-locations" &&
    segs[3] == "rebuild-balance" &&
    meth is @http.Post {
    drain_body(body_reader)
    if !user.can_supervise() {
      raise @plugin_kit.Forbidden("仅现金主管可执行余额缓存核验")
    }
    let lid = @plugin_kit.url_decode(segs[2])
    let (rebuilt, cached, consistent) = self.store.rebuild_location_balance(lid)
    let m : Map[String, Json] = Map([])
    m["location_id"] = Json::string(lid)
    m["rebuilt_minor"] = Json::number(rebuilt.to_double())
    m["cached_minor"] = Json::number(cached.to_double())
    m["consistent"] = Json::boolean(consistent)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/denominations
  if segs.length() == 2 && segs[1] == "denominations" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_denominations(
      currency=query_str(query, "currency"),
      business_date=query_str(query, "business_date"),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/shifts/open-preview
  if segs.length() == 3 &&
    segs[1] == "shifts" &&
    segs[2] == "open-preview" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.preview_shift_opening(body, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/shifts
  if segs.length() == 2 && segs[1] == "shifts" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_shifts(
        user,
        location_id=query_str(query, "location_id"),
        status=query_str(query, "status"),
        business_date=query_str(query, "business_date"),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.open_shift(body, user, idempotency_key=idem_key)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // /api/shifts/{id} and sub-routes
  if segs.length() >= 3 && segs[1] == "shifts" {
    let sid = @plugin_kit.url_decode(segs[2])
    if segs.length() == 3 && meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.get_shift(sid, user)
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if segs.length() == 4 {
      let sub = segs[3]
      if sub == "entries" && meth is @http.Get {
        drain_body(body_reader)
        let res = self.store.list_cash_entries(sid, user)
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      if sub == "counts" && meth is @http.Post {
        let body = read_optional_json_object(body_reader)
        let res = self.store.start_cash_count(
          sid,
          body,
          user,
          idempotency_key=idem_key,
        )
        @plugin_kit.send_json(conn, 201, res)
        return
      }
      if sub == "close" && meth is @http.Post {
        let body = read_optional_json_object(body_reader)
        let res = self.store.close_shift(
          sid,
          body,
          user,
          idempotency_key=idem_key,
        )
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      if sub == "amendments" && meth is @http.Post {
        let body = read_optional_json_object(body_reader)
        let res = self.store.amend_closed_shift(
          sid,
          body,
          user,
          idempotency_key=idem_key,
        )
        @plugin_kit.send_json(conn, 201, res)
        return
      }
    }
  }

  // POST /api/entries/preview
  if segs.length() == 3 &&
    segs[1] == "entries" &&
    segs[2] == "preview" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.preview_cash_entry(body, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/entries
  if segs.length() == 2 && segs[1] == "entries" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.post_cash_entry(body, user, idempotency_key=idem_key)
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // POST /api/entries/{id}/reverse
  if segs.length() == 4 &&
    segs[1] == "entries" &&
    segs[3] == "reverse" &&
    meth is @http.Post {
    let eid = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    let res = self.store.request_entry_reversal(
      eid,
      body,
      user,
      idempotency_key=idem_key,
    )
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // GET /api/cash-reversals & POST /api/cash-reversals/{id}/review
  if segs.length() == 2 && segs[1] == "cash-reversals" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_reversals(status=query_str(query, "status"))
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 4 &&
    segs[1] == "cash-reversals" &&
    segs[3] == "review" &&
    meth is @http.Post {
    let rid = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    let res = self.store.review_entry_reversal(
      rid,
      body,
      user,
      idempotency_key=idem_key,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/counts/{id}/{lines|seal|recount|sign}
  if segs.length() == 4 && segs[1] == "counts" {
    let cid = @plugin_kit.url_decode(segs[2])
    let sub = segs[3]
    if sub == "lines" && meth is @http.Put {
      let body = read_optional_json_object(body_reader)
      let res = self.store.save_cash_count_draft(cid, body, user)
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if sub == "seal" && meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.seal_cash_count(
        cid,
        body,
        user,
        idempotency_key=idem_key,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if sub == "recount" && meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.request_cash_recount(cid, body, user)
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if sub == "sign" && meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.sign_cash_handoff(cid, body, user)
      @plugin_kit.send_json(conn, 200, res)
      return
    }
  }

  // /api/differences & /api/differences/{id}/adjustments
  if segs.length() == 2 && segs[1] == "differences" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_differences(status=query_str(query, "status"))
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 4 &&
    segs[1] == "differences" &&
    segs[3] == "adjustments" &&
    meth is @http.Post {
    let did = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    let res = self.store.request_cash_adjustment(
      did,
      body,
      user,
      idempotency_key=idem_key,
    )
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // /api/adjustments & /api/adjustments/{id}/review
  if segs.length() == 2 && segs[1] == "adjustments" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_adjustments(status=query_str(query, "status"))
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 4 &&
    segs[1] == "adjustments" &&
    segs[3] == "review" &&
    meth is @http.Post {
    let aid = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    let res = self.store.review_cash_adjustment(
      aid,
      body,
      user,
      idempotency_key=idem_key,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/transfers & sub-actions
  if segs.length() == 2 && segs[1] == "transfers" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_transfers(
        status=query_str(query, "status"),
        currency=query_str(query, "currency"),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_cash_transfer(
        body,
        user,
        idempotency_key=idem_key,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }
  if segs.length() == 4 && segs[1] == "transfers" && meth is @http.Post {
    let tid = @plugin_kit.url_decode(segs[2])
    let sub = segs[3]
    match sub {
      "send" => {
        drain_body(body_reader)
        let res = self.store.send_cash_transfer(
          tid,
          user,
          idempotency_key=idem_key,
        )
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      "receive" => {
        let body = read_optional_json_object(body_reader)
        let res = self.store.receive_cash_transfer(
          tid,
          body,
          user,
          idempotency_key=idem_key,
        )
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      "return" => {
        let body = read_optional_json_object(body_reader)
        let res = self.store.return_cash_transfer(
          tid,
          body,
          user,
          idempotency_key=idem_key,
        )
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      "loss-review" => {
        let body = read_optional_json_object(body_reader)
        let res = self.store.review_cash_transfer_loss(
          tid,
          body,
          user,
          idempotency_key=idem_key,
        )
        @plugin_kit.send_json(conn, 200, res)
        return
      }
      _ => ()
    }
  }

  // Common C5 endpoints: imports, exports, jobs, audit-events, settings, templates, drafts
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
    let rid = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    let allow_partial = json_bool(body, "allow_partial", default_val=true)
    let res = self.store.commit_import(rid, user, allow_partial=allow_partial)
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
  if segs.length() == 2 && segs[1] == "exports" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.create_export(body, user)
    @plugin_kit.send_json(conn, 201, res)
    return
  }
  if segs.length() == 3 && segs[1] == "jobs" && meth is @http.Get {
    drain_body(body_reader)
    let jid = @plugin_kit.url_decode(segs[2])
    let res = self.store.get_job(jid)
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 2 && segs[1] == "audit-events" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_audit_events(
      limit=query_int(query, "limit", default_val=50),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }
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
  if segs.length() == 2 && segs[1] == "templates" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_templates()
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_template(body, user)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }
  if segs.length() == 4 &&
    segs[1] == "templates" &&
    segs[3] == "versions" &&
    meth is @http.Post {
    let tid = @plugin_kit.url_decode(segs[2])
    let body = read_optional_json_object(body_reader)
    let res = self.store.create_template_version(tid, body, user)
    @plugin_kit.send_json(conn, 201, res)
    return
  }
  if segs.length() == 4 && segs[1] == "drafts" && meth is @http.Delete {
    drain_body(body_reader)
    let kind = @plugin_kit.url_decode(segs[2])
    let id = @plugin_kit.url_decode(segs[3])
    let res = self.store.delete_draft(kind, id, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口不存在：\{api_path}")
}
