///|
/// HTTP router, authentication, RBAC + independent privacy gate, federated search (§1.5),
/// AI guardrails, idempotency wrapper, and pre-compressed static SPA serving for Insurance Claims (insurance).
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
) -> (Map[String, Json], String) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return (Map([]), sha256_str("{}"))
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON")
  }
  match parsed {
    Object(m) => (m, sha256_str(trimmed))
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
  if pathname == "/apps/insurance/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/insurance/api/") {
    return pathname[15:].to_owned()
  }
  pathname
}

///|
fn require_human(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if user.is_ai {
    raise @plugin_kit.Forbidden(
      "AI 助手仅可执行脱敏读取、试算与草稿校验，不可直接执行审核确认、核赔占额、到账核验、结案或敏感导出",
    )
  }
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
  let is_handler = is_admin ||
    self.config.handler_user_ids.contains(u.userid) ||
    self.config.handler_user_ids.is_empty()
  let is_reviewer = is_admin ||
    self.config.reviewer_user_ids.contains(u.userid) ||
    self.config.reviewer_user_ids.is_empty()
  let is_finance = is_admin ||
    self.config.finance_user_ids.contains(u.userid) ||
    self.config.finance_user_ids.is_empty()
  // C2/C7 CRITICAL: System admin configuration rights do NOT automatically grant
  // injury or beneficiary privacy access! Must be explicitly listed in privacy_user_ids.
  let has_privacy = self.config.privacy_user_ids.contains(u.userid)
  let is_ai = header_val(headers, "x-ai-caller").to_lower() == "true" ||
    header_val(headers, "x-agent-caller").to_lower() == "true"
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin,
    is_handler,
    is_reviewer,
    is_finance,
    has_privacy_access: has_privacy && !is_ai,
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
    "/apps/insurance",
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
async fn send_idempotent(
  store : Store,
  conn : @http.ServerConnection,
  idem_key : String,
  endpoint : String,
  payload_hash : String,
  status : Int32,
  res : Json,
) -> Unit {
  store.save_idempotency(idem_key, endpoint, payload_hash, status, res)
  @plugin_kit.send_json(conn, status, res)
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
    m["service"] = Json::string("insurance")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  let user = self.authenticate_request(headers)
  let idem_key = header_val(headers, "idempotency-key").trim().to_owned()
  let request_id = header_val(headers, "x-request-id").trim().to_owned()
  let endpoint_sig = "\{api_path}"

  // GET /api/me
  if segs.length() == 2 && segs[1] == "me" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, user.to_json())
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if segs.length() == 2 && segs[1] == "unified-search" && meth is @http.Get {
    drain_body(body_reader)
    let raw_term = match query.get("term") {
      Some(v) => v.trim().to_owned()
      None => query.get("q").unwrap_or("").trim().to_owned()
    }
    let limit = parse_non_neg_int(query.get("limit").unwrap_or("10"), 10)
    let offset = parse_non_neg_int(query.get("cursor").unwrap_or("0"), 0)
    let lang = header_val(headers, "accept-language").trim().to_owned().to_lower()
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

  // GET /api/dashboard & GET /api/insurance-metrics
  if segs.length() == 2 &&
    (segs[1] == "dashboard" || segs[1] == "insurance-metrics") &&
    meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_insurance_metrics(user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // Policies
  if segs.length() == 2 && segs[1] == "policies" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_policies(
        user,
        status=query_str(query, "status"),
        keyword=query_str(query, "q"),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let (body, phash) = read_optional_json_object(body_reader)
      if self.store.check_idempotency(idem_key, endpoint_sig, phash) is Some((st, prev)) {
        @plugin_kit.send_json(conn, st, prev)
        return
      }
      let res = self.store.create_policy_draft(user, body, request_id=request_id)
      send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 201, res)
      return
    }
  }

  if segs.length() == 3 && segs[1] == "policies" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_policy(user, segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  if segs.length() == 4 && segs[1] == "policies" && meth is @http.Post {
    require_human(user)
    let (body, phash) = read_optional_json_object(body_reader)
    if self.store.check_idempotency(idem_key, endpoint_sig, phash) is Some((st, prev)) {
      @plugin_kit.send_json(conn, st, prev)
      return
    }
    if segs[3] == "verify" {
      let res = self.store.verify_policy(user, segs[2], body, request_id=request_id)
      send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 200, res)
      return
    }
    if segs[3] == "endorsements" {
      let res = self.store.record_endorsement(user, segs[2], body, request_id=request_id)
      send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 201, res)
      return
    }
  }

  // Incidents
  if segs.length() == 2 && segs[1] == "incidents" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_incidents(user, keyword=query_str(query, "q"))
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let (body, phash) = read_optional_json_object(body_reader)
      if self.store.check_idempotency(idem_key, endpoint_sig, phash) is Some((st, prev)) {
        @plugin_kit.send_json(conn, st, prev)
        return
      }
      let res = self.store.create_incident_draft(user, body, request_id=request_id)
      send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 201, res)
      return
    }
  }

  if segs.length() == 4 && segs[1] == "incidents" && segs[3] == "coverage-preview" && meth is @http.Post {
    drain_body(body_reader)
    let res = self.store.preview_incident_coverage(user, segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // Claims list & create
  if segs.length() == 2 && segs[1] == "claims" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_claims(
        user,
        status=query_str(query, "status"),
        policy_id=query_str(query, "policy_id"),
        keyword=query_str(query, "q"),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      require_human(user)
      let (body, phash) = read_optional_json_object(body_reader)
      if self.store.check_idempotency(idem_key, endpoint_sig, phash) is Some((st, prev)) {
        @plugin_kit.send_json(conn, st, prev)
        return
      }
      let res = self.store.create_claim(user, body, request_id=request_id)
      send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 201, res)
      return
    }
  }

  // GET /api/claims/{id}
  if segs.length() == 3 && segs[1] == "claims" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_claim(user, segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // Claim sub-actions
  if segs.length() == 4 && segs[1] == "claims" && meth is @http.Post {
    let claim_id = segs[2]
    let sub = segs[3]
    let (body, phash) = read_optional_json_object(body_reader)
    if sub == "estimate" {
      let res = self.store.preview_recovery_estimate(user, claim_id, body, request_id=request_id)
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    require_human(user)
    if self.store.check_idempotency(idem_key, endpoint_sig, phash) is Some((st, prev)) {
      @plugin_kit.send_json(conn, st, prev)
      return
    }
    let res = match sub {
      "report" => self.store.record_report(user, claim_id, body, request_id=request_id)
      "documents" => self.store.add_claim_document(user, claim_id, body, request_id=request_id)
      "submissions" => self.store.record_claim_submission(user, claim_id, body, request_id=request_id)
      "supplements" => self.store.record_supplement_request(user, claim_id, body, request_id=request_id)
      "deadlines" => self.store.configure_claim_deadline(user, claim_id, body, request_id=request_id)
      "settlements" => self.store.record_settlement(user, claim_id, body, request_id=request_id)
      "receipts" => self.store.record_receipt(user, claim_id, body, request_id=request_id)
      "disputes" => self.store.open_dispute(user, claim_id, body, request_id=request_id)
      "close" => self.store.close_claim(user, claim_id, body, request_id=request_id)
      "reopen" => self.store.reopen_claim(user, claim_id, body, request_id=request_id)
      _ => raise @plugin_kit.NotFound("不支持的案件操作")
    }
    let status = if sub == "documents" || sub == "submissions" || sub == "supplements" || sub == "deadlines" || sub == "settlements" || sub == "receipts" || sub == "disputes" {
      201
    } else {
      200
    }
    send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, status, res)
    return
  }

  // POST /api/claims/{id}/submissions/preview (D)
  if segs.length() == 5 &&
    segs[1] == "claims" &&
    segs[3] == "submissions" &&
    segs[4] == "preview" &&
    meth is @http.Post {
    drain_body(body_reader)
    let res = self.store.preview_claim_submission(user, segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/claims/{id}/deadlines/{deadlineId}/extend (H)
  if segs.length() == 6 &&
    segs[1] == "claims" &&
    segs[3] == "deadlines" &&
    segs[5] == "extend" &&
    meth is @http.Post {
    require_human(user)
    let (body, phash) = read_optional_json_object(body_reader)
    if self.store.check_idempotency(idem_key, endpoint_sig, phash) is Some((st, prev)) {
      @plugin_kit.send_json(conn, st, prev)
      return
    }
    let res = self.store.extend_claim_deadline(user, segs[2], segs[4], body, request_id=request_id)
    send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 200, res)
    return
  }

  // POST /api/claim-documents/{id}/check (H)
  if segs.length() == 4 && segs[1] == "claim-documents" && segs[3] == "check" && meth is @http.Post {
    require_human(user)
    let (body, phash) = read_optional_json_object(body_reader)
    if self.store.check_idempotency(idem_key, endpoint_sig, phash) is Some((st, prev)) {
      @plugin_kit.send_json(conn, st, prev)
      return
    }
    let res = self.store.check_claim_document(user, segs[2], body, request_id=request_id)
    send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 200, res)
    return
  }

  // Settlements confirm & adjust (H)
  if segs.length() == 4 && segs[1] == "settlements" && meth is @http.Post {
    require_human(user)
    let (body, phash) = read_optional_json_object(body_reader)
    if self.store.check_idempotency(idem_key, endpoint_sig, phash) is Some((st, prev)) {
      @plugin_kit.send_json(conn, st, prev)
      return
    }
    if segs[3] == "confirm" {
      let res = self.store.confirm_settlement(user, segs[2], body, request_id=request_id)
      send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 200, res)
      return
    }
    if segs[3] == "adjustments" {
      let res = self.store.adjust_settlement(user, segs[2], body, request_id=request_id)
      send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 200, res)
      return
    }
  }

  // Receipts verify & reverse (H)
  if segs.length() == 4 && segs[1] == "receipts" && meth is @http.Post {
    require_human(user)
    let (body, phash) = read_optional_json_object(body_reader)
    if self.store.check_idempotency(idem_key, endpoint_sig, phash) is Some((st, prev)) {
      @plugin_kit.send_json(conn, st, prev)
      return
    }
    if segs[3] == "verify" {
      let res = self.store.verify_receipt(user, segs[2], body, request_id=request_id)
      send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 200, res)
      return
    }
    if segs[3] == "reverse" {
      let res = self.store.reverse_receipt(user, segs[2], body, request_id=request_id)
      send_idempotent(self.store, conn, idem_key, endpoint_sig, phash, 200, res)
      return
    }
  }

  // GET /api/deadlines
  if segs.length() == 2 && segs[1] == "deadlines" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.list_deadlines(status=query_str(query, "status"))
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // Imports (C5)
  if segs.length() == 3 && segs[1] == "imports" && segs[2] == "preview" && meth is @http.Post {
    let (body, _) = read_optional_json_object(body_reader)
    let res = self.store.preview_import(user, body)
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 3 && segs[1] == "imports" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_import(segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 4 && segs[1] == "imports" && segs[3] == "commit" && meth is @http.Post {
    require_human(user)
    drain_body(body_reader)
    let res = self.store.commit_import(user, segs[2], request_id=request_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // Exports & Jobs (C5)
  if segs.length() == 2 && segs[1] == "exports" && meth is @http.Post {
    require_human(user)
    let (body, _) = read_optional_json_object(body_reader)
    let res = self.store.create_export(user, body, request_id=request_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if segs.length() == 3 && segs[1] == "jobs" && meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_job(segs[2])
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // Files upload & download (C4/C5/IN-07)
  if segs.length() == 2 && segs[1] == "files" && meth is @http.Post {
    require_human(user)
    let ct = header_val(headers, "content-type")
    if ct.to_lower().contains("multipart/form-data") {
      let raw_bytes = @plugin_kit.read_body_bytes(
        body_reader,
        @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
      let mut classification = "standard"
      let mut file_part : @plugin_kit.MultipartPart? = None
      for p in parts {
        if p.name == "classification" {
          classification = (@utf8.decode(p.data) catch { _ => "standard" }).trim().to_owned()
        } else if p.filename is Some(_) {
          file_part = Some(p)
        }
      }
      match file_part {
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "未提供上传文件字段")
        Some(fp) => {
          let fname = fp.filename.unwrap_or("attachment.bin")
          let validated = match
            @plugin_kit.validate_upload(
              fname,
              fp.content_type,
              fp.data,
              max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
            ) {
            Ok(v) => v
            Err(e) => raise e
          }
          let rand_key = @plugin_kit.random_hex(16) + "." + validated.ext
          let full_path = self.config.uploads_dir + "/" + rand_key
          @fs.write_file(full_path, fp.data) catch {
            e => raise @plugin_kit.Internal("保存附件失败: \{e}")
          }
          let digest = @plugin_kit.sha256_hex(fp.data)
          let res = self.store.register_file_record(
            user,
            rand_key,
            validated.filename,
            validated.content_type,
            validated.size.to_int64(),
            digest,
            classification=classification,
            request_id=request_id,
          )
          @plugin_kit.send_json(conn, 201, res)
          return
        }
      }
    } else {
      let (body, _) = read_optional_json_object(body_reader)
      let fname = @plugin_kit.sanitize_filename(j_str(body, "filename"))
      let mime = {
        let m = j_str(body, "mime_type")
        if m == "" { "application/octet-stream" } else { m }
      }
      let content_b64 = j_str(body, "content_base64")
      let classification = {
        let c = j_str(body, "classification")
        if c == "" { "standard" } else { c }
      }
      let data = match @plugin_kit.base64_decode(content_b64) {
        Some(b) => b
        None => @utf8.encode(j_str(body, "content_text"))
      }
      let rand_key = @plugin_kit.random_hex(16) + "_" + fname
      let full_path = self.config.uploads_dir + "/" + rand_key
      @fs.write_file(full_path, data) catch {
        e => raise @plugin_kit.Internal("保存附件失败: \{e}")
      }
      let digest = @plugin_kit.sha256_hex(data)
      let res = self.store.register_file_record(
        user,
        rand_key,
        fname,
        mime,
        data.length().to_int64(),
        digest,
        classification=classification,
        request_id=request_id,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  if segs.length() == 4 && segs[1] == "files" && segs[3] == "download" && meth is @http.Get {
    require_human(user)
    drain_body(body_reader)
    let (storage_key, filename, mime, _) = self.store.get_file_for_download(user, segs[2])
    let full_path = self.config.uploads_dir + "/" + storage_key
    let bytes = @fs.read_file(full_path).binary() catch {
      _ => @utf8.encode("Demo attachment placeholder for " + filename)
    }
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      if @plugin_kit.is_safe_inline_mime(mime) { "inline" } else { "attachment" },
      filename,
    )
    extra[@http.CaseInsensitiveString("Cache-Control")] = "private, no-store"
    @plugin_kit.send_bytes(conn, 200, bytes, content_type=mime, extra_headers=extra)
    return
  }

  // Templates & Settings & Audit & Draft delete (C5)
  if segs.length() == 2 && segs[1] == "templates" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_templates())
      return
    }
    if meth is @http.Post {
      require_human(user)
      let (body, _) = read_optional_json_object(body_reader)
      let res = self.store.create_template_version(user, body, request_id=request_id)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }
  if segs.length() == 4 && segs[1] == "templates" && segs[3] == "versions" && meth is @http.Post {
    require_human(user)
    let (body, _) = read_optional_json_object(body_reader)
    let res = self.store.create_template_version(user, body, request_id=request_id)
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  if segs.length() == 2 && segs[1] == "settings" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.get_settings())
      return
    }
    if meth is @http.Put {
      require_human(user)
      let (body, _) = read_optional_json_object(body_reader)
      let res = self.store.update_settings(user, body, request_id=request_id)
      @plugin_kit.send_json(conn, 200, res)
      return
    }
  }

  if segs.length() == 2 && segs[1] == "audit-events" && meth is @http.Get {
    require_human(user)
    drain_body(body_reader)
    let lim = query_int(query, "limit", default_val=50)
    @plugin_kit.send_json(conn, 200, self.store.list_audit_events(limit=lim))
    return
  }

  if segs.length() == 4 && segs[1] == "drafts" && meth is @http.Delete {
    require_human(user)
    drain_body(body_reader)
    let res = self.store.delete_draft(user, segs[2], segs[3], request_id=request_id)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  if segs.length() == 3 && segs[1] == "retention" && segs[2] == "cleanup" && meth is @http.Post {
    require_human(user)
    if !user.is_admin {
      raise @plugin_kit.Forbidden("仅管理员可触发保留期清理任务")
    }
    drain_body(body_reader)
    let res = self.store.run_retention_cleanup()
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("未找到对应的接口路径：\{api_path}")
}
