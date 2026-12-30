///|
/// Shared application state and HTTP router for DooTask Webhook & DevOps Hub MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut message_hook : ((String, Int32, String) -> (Bool, String?))?
  mut task_hook : ((Int32, String, String) -> (Bool, Int32?, String?))?
  mut outbound_hook : ((String, String, Map[String, String], String) -> OutboundHttpResponse)?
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
    user_cache: Map([]),
    auth_hook: None,
    message_hook: None,
    task_hook: None,
    outbound_hook: None,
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
pub fn AppState::set_message_hook(
  self : AppState,
  hook : ((String, Int32, String) -> (Bool, String?))?,
) -> Unit {
  self.message_hook = hook
}

///|
pub fn AppState::set_task_hook(
  self : AppState,
  hook : ((Int32, String, String) -> (Bool, Int32?, String?))?,
) -> Unit {
  self.task_hook = hook
}

///|
pub fn AppState::set_outbound_hook(
  self : AppState,
  hook : ((String, String, Map[String, String], String) -> OutboundHttpResponse)?,
) -> Unit {
  self.outbound_hook = hook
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
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn read_body_text(
  body_reader : &@io.Reader,
  max_bytes~ : Int32 = 4 * 1024 * 1024,
) -> String raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int32 = 2 * 1024 * 1024,
) -> Map[String, Json] raise @plugin_kit.ApiFail {
  let raw = read_body_text(body_reader, max_bytes~)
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
async fn AppState::authenticate_request(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> (AuthUser, String?) raise @plugin_kit.ApiFail {
  let token_opt = @plugin_kit.extract_bearer_token(headers)
  if self.auth_hook is Some(hook) {
    match token_opt {
      None =>
        if self.config.dev_bypass_auth {
          let fallback_id = if !self.config.admin_user_ids.is_empty() {
            self.config.admin_user_ids[0]
          } else {
            1
          }
          return (
            {
              userid: fallback_id,
              nickname: "演示管理员",
              email: "demo@local",
              avatar: "",
              is_admin: true,
            },
            None,
          )
        } else {
          raise @plugin_kit.Unauthorized("未提供有效的身份令牌")
        }
      Some(tok) =>
        match hook(tok) {
          Some(u) => return (u, Some(tok))
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let ctx = self.auth.authenticate(headers)
  let client = make_dootask_client(self.config, ctx.token)
  let avatar = client.normalize_avatar(ctx.userimg)
  let is_admin = if !self.config.admin_user_ids.is_empty() {
    self.config.admin_user_ids.contains(ctx.userid)
  } else {
    ctx.is_admin
  }
  let user : AuthUser = {
    userid: ctx.userid,
    nickname: if ctx.nickname.trim().to_owned() != "" {
      ctx.nickname.trim().to_owned()
    } else {
      "用户#\{ctx.userid}"
    },
    email: ctx.email,
    avatar,
    is_admin,
  }
  self.user_cache[user.userid] = {
    userid: user.userid,
    nickname: user.nickname,
    email: user.email,
    avatar: user.avatar,
  }
  (user, token_opt)
}

///|
fn require_admin(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("无权执行此操作（仅管理员可操作）")
  }
}

///|
fn normalize_route_path(pathname : String) -> String {
  let decoded = @plugin_kit.url_decode(pathname)
  let rel = @plugin_kit.strip_app_prefix(APP_PREFIX, decoded)
  if rel == "" {
    "/"
  } else {
    "/" + rel
  }
}

///|
fn validate_rule_actions_ssrf(
  actions : Array[Json],
) -> Unit raise @plugin_kit.ApiFail {
  for act_json in actions {
    if act_json is Object(act) {
      let act_type = json_str(act, "type", "")
      if act_type == "outbound_webhook" {
        let url = json_str(act, "url", "")
        // Always validate outbound webhook URL against SSRF (blocks private/loopback/cloud metadata -> HTTP 400)
        if json_bool(act, "enabled", true) || url.trim().to_owned() != "" {
          match validate_outbound_url(url) {
            Ok(_) => ()
            Err(reason) =>
              raise @plugin_kit.BadRequest("SSRF_BLOCKED", reason)
          }
        }
      }
    }
  }
}

///|
fn validate_rule_conditions(
  val : Json,
) -> RuleConditions raise @plugin_kit.ApiFail {
  let conds = parse_rule_conditions_from_value(val)
  for c in conds.field_conditions {
    if !is_valid_operator(c.operator) {
      raise @plugin_kit.BadRequest(
        "VALIDATION_ERROR",
        "不支持的条件操作符：\{c.operator}",
      )
    }
  }
  conds
}

///|
fn validate_hhmm_if_present(
  val : String?,
  label : String,
) -> Unit raise @plugin_kit.ApiFail {
  if val is Some(s) {
    if parse_hhmm(s) is None {
      raise @plugin_kit.BadRequest(
        "VALIDATION_ERROR",
        "\{label}格式无效（应为 HH:MM）",
      )
    }
  }
}

///|
fn headers_to_lower_map(
  headers : Map[@http.CaseInsensitiveString, String],
) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  for k, v in headers {
    out[k.to_string().to_lower()] = v
  }
  out
}

///|
async fn AppState::handle_public_inbound(
  self : AppState,
  meth : @http.RequestMethod,
  slug : String,
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let connector = self.store.get_connector_by_slug(slug) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }
  match connector {
    None => {
      drain_body(body_reader)
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(false)
      obj["error"] = Json::string("Connector not found")
      obj["code"] = Json::string("NOT_FOUND")
      @plugin_kit.send_json(conn, 404, Json::object(obj))
    }
    Some(c) =>
      match meth {
        @http.Get => {
          drain_body(body_reader)
          let obj : Map[String, Json] = Map([])
          obj["ok"] = Json::boolean(true)
          obj["slug"] = Json::string(c.slug)
          obj["provider"] = Json::string(c.provider)
          obj["enabled"] = Json::boolean(c.enabled)
          obj["hint"] = Json::string(
            "Send HTTP POST with JSON payload to trigger this webhook connector.",
          )
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }
        @http.Post => {
          let raw_body = read_body_text(body_reader, max_bytes=16 * 1024 * 1024) catch {
            e => {
              send_err(conn, e)
              return
            }
          }
          let lower_headers = headers_to_lower_map(headers)
          let query_token = query.get("token")
          let result = self.process_webhook_ingest(
            c,
            raw_body,
            lower_headers,
            query_token~,
          ) catch {
            e => {
              send_err(conn, @plugin_kit.to_api_fail(e))
              return
            }
          }
          let ok = result.http_status == 200 &&
            result.delivery.status != "failed" &&
            result.delivery.status != "rejected"
          let obj : Map[String, Json] = Map([])
          obj["ok"] = Json::boolean(ok)
          obj["deliveryId"] = Json::string(result.delivery.id)
          obj["status"] = Json::string(result.delivery.status)
          obj["eventType"] = Json::string(result.delivery.event_type)
          obj["matchedRules"] = Json::number(
            result.delivery.matched_rule_ids.length().to_double(),
          )
          obj["error"] = match result.delivery.error_message {
            Some(em) => Json::string(em)
            None => Json::null()
          }
          @plugin_kit.send_json(conn, result.http_status, Json::object(obj))
        }
        _ => {
          drain_body(body_reader)
          send_err_code(conn, 405, "METHOD_NOT_ALLOWED", "Method not allowed")
        }
      }
  }
}

///|
/// Main HTTP request dispatcher.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let route_path = normalize_route_path(raw_pathname)
  let segs = @plugin_kit.split_path_segments(route_path)

  // Public health check (no auth)
  if route_path == "/api/health" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["app"] = Json::string("webhook-hub")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Public inbound webhook endpoints:
  // - /hooks/:slug (original 0.3.1 path)
  // - /api/in/:slug (compatible alias)
  if segs.length() == 2 && segs[0] == "hooks" {
    self.handle_public_inbound(
      req.meth,
      segs[1],
      query,
      req.headers,
      body_reader,
      conn,
    )
    return
  }
  if segs.length() == 3 && segs[0] == "api" && segs[1] == "in" {
    self.handle_public_inbound(
      req.meth,
      segs[2],
      query,
      req.headers,
      body_reader,
      conn,
    )
    return
  }

  // One-time signed CSV download endpoint: GET /api/downloads/:token (no Bearer header, token is auth)
  if segs.length() == 3 &&
    segs[0] == "api" &&
    segs[1] == "downloads" &&
    segs[2] != "sign" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let tok = segs[2]
    match self.downloads.get(tok, consume=true) {
      None =>
        send_err_code(
          conn,
          410,
          "EXPIRED",
          "下载链接已过期或无效，请重新导出",
        )
      Some(entry) => {
        let data = match entry.payload {
          @plugin_kit.Memory(b) => b
          @plugin_kit.FilePath(_) => Bytes::make(0, b'\x00')
        }
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
          "attachment",
          entry.filename,
        )
        extra[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
        @plugin_kit.send_bytes(
          conn,
          200,
          data,
          content_type=entry.mime,
          extra_headers=extra,
          is_head=req.meth == @http.Head,
        )
      }
    }
    return
  }

  // All other /api/* endpoints strictly require authentication (HTTP 401 without Bearer token)
  if segs.length() >= 1 && segs[0] == "api" {
    try {
      self.handle_api(req, segs, query, body_reader, conn)
    } catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // Static assets & SPA fallback (missing /assets/* strictly returns 404)
  drain_body(body_reader)
  if req.meth != @http.Get && req.meth != @http.Head {
    send_err_code(conn, 405, "METHOD_NOT_ALLOWED", "Method not allowed")
    return
  }
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    APP_PREFIX,
    raw_pathname,
    req.meth == @http.Head,
    req.headers,
    conn,
  )
}

///|
async fn AppState::handle_api(
  self : AppState,
  req : @http.Request,
  segs : Array[String],
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (user, token_opt) = self.authenticate_request(req.headers)

  // GET /api/me
  if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
    drain_body(body_reader)
    if user.is_admin {
      self.sync_user_badge(user.userid, 0)
      if token_opt is Some(tok) && self.auth_hook is None {
        let _ = self.ensure_bot(Some(tok))
      }
    }
    let settings = self.store.get_alert_settings()
    let obj : Map[String, Json] = Map([])
    obj["user"] = user.to_json()
    obj["settings"] = settings.to_json()
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/overview
  if segs.length() == 2 && segs[1] == "overview" && req.meth == @http.Get {
    drain_body(body_reader)
    let allowed : Array[String]? = if user.is_admin {
      None
    } else {
      Some(self.store.list_connectors(user).map(fn(c) { c.id }))
    }
    let stats = self.store.get_overview_stats(allowed)
    @plugin_kit.send_json(conn, 200, stats.to_json())
    return
  }

  // /api/connectors
  if segs.length() == 2 && segs[1] == "connectors" {
    if req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.store.list_connectors(user)
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items.map(fn(c) { c.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth == @http.Post {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let name = json_str(body, "name", "").trim().to_owned()
      if name == "" || name.length() > 80 {
        raise @plugin_kit.BadRequest(
          "VALIDATION_ERROR",
          "请输入合法的连接器名称（1–80 字符）",
        )
      }
      let provider = json_str(body, "provider", "").trim().to_owned()
      if !is_valid_provider(provider) {
        raise @plugin_kit.BadRequest(
          "VALIDATION_ERROR",
          "不支持的来源平台类型：\{provider}",
        )
      }
      let slug_opt = json_opt_str(body, "slug")
      if slug_opt is Some(sl) && sl.trim().to_owned().length() > 48 {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "Slug 最长 48 字符")
      }
      let description = json_str(body, "description", "")
      if description.length() > 400 {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "描述最长 400 字符")
      }
      let enabled = json_bool(body, "enabled", true)
      let secret_opt = json_opt_str(body, "secret")
      let field_mapping = match body.get("fieldMapping") {
        Some(v) => parse_field_mapping_from_value(v)
        None => GenericFieldMapping::empty()
      }
      let allowed_user_ids = json_int_array(body, "allowedUserIds")

      let created = self.store.create_connector(
        name,
        provider,
        user,
        slug=slug_opt,
        description~,
        enabled~,
        secret=secret_opt,
        field_mapping~,
        allowed_user_ids~,
      )
      let dto = self.store.enrich_connector_dto(created, include_secret=true)
      let obj : Map[String, Json] = Map([])
      obj["item"] = dto.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }
  }

  // /api/connectors/:id
  if segs.length() == 3 && segs[1] == "connectors" {
    let cid = segs[2]
    if req.meth == @http.Get {
      drain_body(body_reader)
      let rec = match self.store.get_connector_by_id(cid) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("连接器不存在")
      }
      if !can_access_connector(rec, user) {
        raise @plugin_kit.Forbidden("无权查看此连接器")
      }
      let reveal = query.get("revealSecret") == Some("1") && user.is_admin
      let rules = self.store.list_rules_by_connector(rec.id)
      let obj : Map[String, Json] = Map([])
      obj["item"] = self.store
        .enrich_connector_dto(rec, include_secret=reveal)
        .to_json()
      obj["rules"] = Json::array(rules.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth == @http.Patch {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let name_opt = json_opt_str(body, "name")
      if name_opt is Some(n) {
        let t = n.trim().to_owned()
        if t == "" || t.length() > 80 {
          raise @plugin_kit.BadRequest("VALIDATION_ERROR", "连接器名称无效")
        }
      }
      let desc_opt = json_opt_str(body, "description")
      let enabled_opt : Bool? = match body.get("enabled") {
        Some(True) => Some(true)
        Some(False) => Some(false)
        _ => None
      }
      let secret_opt = json_opt_str(body, "secret")
      let fm_opt : GenericFieldMapping? = match body.get("fieldMapping") {
        Some(v) => Some(parse_field_mapping_from_value(v))
        None => None
      }
      let allowed_opt : Array[Int32]? = if body.get("allowedUserIds") is Some(_) {
        Some(json_int_array(body, "allowedUserIds"))
      } else {
        None
      }
      let updated = match
        self.store.update_connector(
          cid,
          name=name_opt,
          description=desc_opt,
          enabled=enabled_opt,
          secret=secret_opt,
          field_mapping=fm_opt,
          allowed_user_ids=allowed_opt,
        ) {
        Some(u) => u
        None => raise @plugin_kit.NotFound("连接器不存在")
      }
      let obj : Map[String, Json] = Map([])
      obj["item"] = self.store
        .enrich_connector_dto(updated, include_secret=false)
        .to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth == @http.Delete {
      drain_body(body_reader)
      require_admin(user)
      if !self.store.delete_connector(cid) {
        raise @plugin_kit.NotFound("连接器不存在")
      }
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
  }

  // POST /api/connectors/:id/toggle
  if segs.length() == 4 &&
    segs[1] == "connectors" &&
    segs[3] == "toggle" &&
    req.meth == @http.Post {
    require_admin(user)
    let cid = segs[2]
    let existing = match self.store.get_connector_by_id(cid) {
      Some(c) => c
      None => raise @plugin_kit.NotFound("连接器不存在")
    }
    let body = read_optional_json_object(body_reader)
    let next_enabled = match body.get("enabled") {
      Some(True) => true
      Some(False) => false
      _ => !existing.enabled
    }
    let updated = match
      self.store.update_connector(cid, enabled=Some(next_enabled)) {
      Some(u) => u
      None => raise @plugin_kit.NotFound("连接器不存在")
    }
    let obj : Map[String, Json] = Map([])
    obj["item"] = self.store
      .enrich_connector_dto(updated, include_secret=false)
      .to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/connectors/:id/rotate-secret
  if segs.length() == 4 &&
    segs[1] == "connectors" &&
    segs[3] == "rotate-secret" &&
    req.meth == @http.Post {
    drain_body(body_reader)
    require_admin(user)
    let updated = match self.store.rotate_connector_secret(segs[2]) {
      Some(u) => u
      None => raise @plugin_kit.NotFound("连接器不存在")
    }
    let obj : Map[String, Json] = Map([])
    obj["item"] = self.store
      .enrich_connector_dto(updated, include_secret=true)
      .to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/connectors/:id/test
  if segs.length() == 4 &&
    segs[1] == "connectors" &&
    segs[3] == "test" &&
    req.meth == @http.Post {
    require_admin(user)
    let connector = match self.store.get_connector_by_id(segs[2]) {
      Some(c) => c
      None => raise @plugin_kit.NotFound("连接器不存在")
    }
    let body = read_optional_json_object(body_reader)
    let sample = find_provider_sample(
      connector.provider,
      json_opt_str(body, "sampleKey"),
    )
    let raw_body = match body.get("payload") {
      Some(String(s)) => s
      Some(other) => other.stringify(indent=2)
      None => sample.payload_json
    }
    if raw_body.trim().to_owned() == "" {
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "测试 Payload 不能为空")
    }
    let base_headers : Map[String, String] = Map([])
    for k, v in sample.headers {
      base_headers[k] = v
    }
    if body.get("headers") is Some(Object(hm)) {
      for k, v in hm {
        if v is String(s) {
          base_headers[k] = s
        }
      }
    }
    let sim_invalid = json_bool(body, "simulateInvalidSignature", false)
    let signed_headers = if sim_invalid {
      let bad : Map[String, String] = Map([])
      for k, v in base_headers {
        bad[k] = v
      }
      bad["content-type"] = "application/json"
      bad["X-Hub-Signature-256"] = "sha256=invalid_test_signature"
      bad["X-Gitlab-Token"] = "invalid_test_token"
      bad["X-Gitea-Signature"] = "invalid_test_signature"
      bad["X-Webhook-Secret"] = "invalid_test_secret"
      bad["X-Jenkins-Token"] = "invalid_test_token"
      bad["X-Yunxiao-Token"] = "invalid_test_token"
      bad
    } else {
      build_signed_headers(
        connector.provider,
        connector.secret,
        raw_body,
        base_headers~,
      )
    }

    let result = self.process_webhook_ingest(
      connector,
      raw_body,
      signed_headers,
      is_test=true,
      operator_token=token_opt,
    )
    let obj : Map[String, Json] = Map([])
    obj["httpStatus"] = Json::number(result.http_status.to_double())
    obj["delivery"] = result.delivery.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET / POST /api/connectors/:id/rules
  if segs.length() == 4 && segs[1] == "connectors" && segs[3] == "rules" {
    let cid = segs[2]
    let connector = match self.store.get_connector_by_id(cid) {
      Some(c) => c
      None => raise @plugin_kit.NotFound("连接器不存在")
    }
    if req.meth == @http.Get {
      drain_body(body_reader)
      if !can_access_connector(connector, user) {
        raise @plugin_kit.Forbidden("无权查看此连接器的规则")
      }
      let items = self.store.list_rules_by_connector(connector.id)
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth == @http.Post {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let name = json_str(body, "name", "").trim().to_owned()
      if name == "" || name.length() > 80 {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请输入规则名称")
      }
      let priority = json_int(body, "priority", 10)
      if priority < 1 || priority > 999 {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "优先级范围 1–999")
      }
      let conditions = match body.get("conditions") {
        Some(v) => validate_rule_conditions(v)
        None => { event_types: [], field_conditions: [] }
      }
      let actions = match body.get("actions") {
        Some(Array(arr)) if !arr.is_empty() => arr
        _ =>
          raise @plugin_kit.BadRequest(
            "VALIDATION_ERROR",
            "请至少配置一个执行动作",
          )
      }
      validate_rule_actions_ssrf(actions)

      let dedup_sec = json_int(body, "dedupWindowSec", 0)
      if dedup_sec < 0 || dedup_sec > 86400 {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "去重窗口范围 0–86400s")
      }
      let q_start_opt = json_opt_str(body, "quietHoursStart")
      let q_end_opt = json_opt_str(body, "quietHoursEnd")
      validate_hhmm_if_present(q_start_opt, "静默开始时间")
      validate_hhmm_if_present(q_end_opt, "静默结束时间")

      let created = self.store.create_rule(
        connector.id,
        name,
        conditions,
        actions,
        enabled=json_bool(body, "enabled", true),
        priority~,
        dedup_window_sec=dedup_sec,
        dedup_key_template=json_str(
          body,
          "dedupKeyTemplate",
          "{{event}}:{{title}}",
        ),
        quiet_hours_enabled=json_bool(body, "quietHoursEnabled", false),
        quiet_hours_start=q_start_opt.unwrap_or("23:00"),
        quiet_hours_end=q_end_opt.unwrap_or("08:00"),
        quiet_bypass_critical=json_bool(body, "quietBypassCritical", true),
      )

      let group_notices : Array[Json] = []
      if token_opt is Some(tok) && self.auth_hook is None {
        let _ = self.ensure_bot(Some(tok))
        for act_json in actions {
          if act_json is Object(act) &&
            json_str(act, "type", "") == "dootask_message" &&
            json_bool(act, "enabled", true) &&
            json_str(act, "targetType", "") == "group" {
            let did = json_int(act, "targetDialogId", 0)
            if did > 0 {
              let (ok, msg) = self.invite_bot_to_group(did, Some(tok))
              let n_obj : Map[String, Json] = Map([])
              n_obj["dialogId"] = Json::number(did.to_double())
              n_obj["ok"] = Json::boolean(ok)
              n_obj["message"] = Json::string(msg)
              group_notices.push(Json::object(n_obj))
            }
          }
        }
      }

      let obj : Map[String, Json] = Map([])
      obj["item"] = created.to_json()
      obj["groupJoinNotices"] = Json::array(group_notices)
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }
  }

  // PATCH / DELETE /api/rules/:id
  if segs.length() == 3 && segs[1] == "rules" {
    let rid = segs[2]
    if req.meth == @http.Patch {
      require_admin(user)
      if self.store.get_rule_by_id(rid) is None {
        raise @plugin_kit.NotFound("规则不存在")
      }
      let body = read_optional_json_object(body_reader)
      let name_opt = json_opt_str(body, "name")
      if name_opt is Some(n) {
        let t = n.trim().to_owned()
        if t == "" || t.length() > 80 {
          raise @plugin_kit.BadRequest("VALIDATION_ERROR", "规则名称无效")
        }
      }
      let prio_opt = json_opt_int(body, "priority")
      if prio_opt is Some(p) && (p < 1 || p > 999) {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "优先级范围 1–999")
      }
      let conds_opt : RuleConditions? = match body.get("conditions") {
        Some(v) => Some(validate_rule_conditions(v))
        None => None
      }
      let actions_opt : Array[Json]? = match body.get("actions") {
        Some(Array(arr)) => {
          validate_rule_actions_ssrf(arr)
          Some(arr)
        }
        Some(_) =>
          raise @plugin_kit.BadRequest("VALIDATION_ERROR", "actions 必须为数组")
        None => None
      }
      let dedup_sec_opt = json_opt_int(body, "dedupWindowSec")
      if dedup_sec_opt is Some(d) && (d < 0 || d > 86400) {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "去重窗口范围 0–86400s")
      }
      let q_start_opt = json_opt_str(body, "quietHoursStart")
      let q_end_opt = json_opt_str(body, "quietHoursEnd")
      validate_hhmm_if_present(q_start_opt, "静默开始时间")
      validate_hhmm_if_present(q_end_opt, "静默结束时间")

      let enabled_opt : Bool? = match body.get("enabled") {
        Some(True) => Some(true)
        Some(False) => Some(false)
        _ => None
      }
      let q_en_opt : Bool? = match body.get("quietHoursEnabled") {
        Some(True) => Some(true)
        Some(False) => Some(false)
        _ => None
      }
      let q_byp_opt : Bool? = match body.get("quietBypassCritical") {
        Some(True) => Some(true)
        Some(False) => Some(false)
        _ => None
      }

      let updated = match
        self.store.update_rule(
          rid,
          name=name_opt,
          enabled=enabled_opt,
          priority=prio_opt,
          conditions=conds_opt,
          actions=actions_opt,
          dedup_window_sec=dedup_sec_opt,
          dedup_key_template=json_opt_str(body, "dedupKeyTemplate"),
          quiet_hours_enabled=q_en_opt,
          quiet_hours_start=q_start_opt,
          quiet_hours_end=q_end_opt,
          quiet_bypass_critical=q_byp_opt,
        ) {
        Some(u) => u
        None => raise @plugin_kit.NotFound("规则不存在")
      }

      let group_notices : Array[Json] = []
      if token_opt is Some(tok) &&
        actions_opt is Some(_) &&
        self.auth_hook is None {
        let _ = self.ensure_bot(Some(tok))
        for act_json in updated.actions {
          if act_json is Object(act) &&
            json_str(act, "type", "") == "dootask_message" &&
            json_bool(act, "enabled", true) &&
            json_str(act, "targetType", "") == "group" {
            let did = json_int(act, "targetDialogId", 0)
            if did > 0 {
              let (ok, msg) = self.invite_bot_to_group(did, Some(tok))
              let n_obj : Map[String, Json] = Map([])
              n_obj["dialogId"] = Json::number(did.to_double())
              n_obj["ok"] = Json::boolean(ok)
              n_obj["message"] = Json::string(msg)
              group_notices.push(Json::object(n_obj))
            }
          }
        }
      }

      let obj : Map[String, Json] = Map([])
      obj["item"] = updated.to_json()
      obj["groupJoinNotices"] = Json::array(group_notices)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth == @http.Delete {
      drain_body(body_reader)
      require_admin(user)
      if !self.store.delete_rule(rid) {
        raise @plugin_kit.NotFound("规则不存在")
      }
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
  }

  // GET / DELETE /api/deliveries
  if segs.length() == 2 && segs[1] == "deliveries" {
    if req.meth == @http.Get {
      drain_body(body_reader)
      let allowed : Array[String]? = if user.is_admin {
        None
      } else {
        Some(self.store.list_connectors(user).map(fn(c) { c.id }))
      }
      let limit = match query.get("limit") {
        Some(s) => @string.parse_int(s) catch { _ => 50 }
        None => 50
      }
      let offset = match query.get("offset") {
        Some(s) => @string.parse_int(s) catch { _ => 0 }
        None => 0
      }
      let (items, total) = self.store.list_deliveries(
        connector_id=query.get("connectorId"),
        status=query.get("status"),
        q=query.get("q"),
        allowed_connector_ids=allowed,
        limit~,
        offset~,
      )
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items.map(fn(d) { d.to_json() }))
      obj["total"] = Json::number(total.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth == @http.Delete {
      drain_body(body_reader)
      require_admin(user)
      let deleted = self.store.clear_deliveries(
        connector_id=query.get("connectorId"),
      )
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      obj["deleted"] = Json::number(deleted.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
  }

  // GET /api/deliveries/:id
  if segs.length() == 3 && segs[1] == "deliveries" && req.meth == @http.Get {
    drain_body(body_reader)
    let delivery = match self.store.get_delivery_by_id(segs[2]) {
      Some(d) => d
      None => raise @plugin_kit.NotFound("投递记录不存在")
    }
    if self.store.get_connector_by_id(delivery.connector_id) is Some(c) {
      if !can_access_connector(c, user) {
        raise @plugin_kit.Forbidden("无权查看此投递记录")
      }
    }
    let obj : Map[String, Json] = Map([])
    obj["item"] = delivery.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/deliveries/:id/replay
  if segs.length() == 4 &&
    segs[1] == "deliveries" &&
    segs[3] == "replay" &&
    req.meth == @http.Post {
    drain_body(body_reader)
    require_admin(user)
    let original = match self.store.get_delivery_by_id(segs[2]) {
      Some(d) => d
      None => raise @plugin_kit.NotFound("原投递记录不存在")
    }
    let connector = match self.store.get_connector_by_id(original.connector_id) {
      Some(c) => c
      None => raise @plugin_kit.NotFound("所属连接器已被删除")
    }
    let result = self.process_webhook_ingest(
      connector,
      original.raw_payload,
      original.request_headers,
      replayed_from_id=Some(original.id),
      skip_signature_check=true,
      operator_token=token_opt,
    )
    let obj : Map[String, Json] = Map([])
    obj["httpStatus"] = Json::number(result.http_status.to_double())
    obj["delivery"] = result.delivery.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET / PATCH /api/settings
  if segs.length() == 2 && segs[1] == "settings" {
    if req.meth == @http.Get {
      drain_body(body_reader)
      let settings = self.store.get_alert_settings()
      let obj : Map[String, Json] = Map([])
      obj["settings"] = settings.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth == @http.Patch {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      if json_bool(body, "initBot", false) && self.auth_hook is None {
        let _ = self.ensure_bot(token_opt)
      }
      let en_opt : Bool? = match body.get("failureAlertEnabled") {
        Some(True) => Some(true)
        Some(False) => Some(false)
        _ => None
      }
      let ids_opt : Array[Int32]? = if body.get("alertAdminUserIds") is Some(_) {
        Some(json_int_array(body, "alertAdminUserIds"))
      } else {
        None
      }
      let deb_opt = json_opt_int(body, "debounceMinutes")
      let settings = self.store.update_alert_settings(
        failure_alert_enabled=en_opt,
        alert_admin_user_ids=ids_opt,
        debounce_minutes=deb_opt,
      )
      let obj : Map[String, Json] = Map([])
      obj["settings"] = settings.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
  }

  // GET /api/dialogs
  if segs.length() == 2 && segs[1] == "dialogs" && req.meth == @http.Get {
    drain_body(body_reader)
    let items = self.list_dootask_groups(token_opt, query=query.get("q"))
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(items.map(fn(d) { d.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/projects
  if segs.length() == 2 && segs[1] == "projects" && req.meth == @http.Get {
    drain_body(body_reader)
    let items = self.list_dootask_projects(token_opt)
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(items.map(fn(p) { p.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/users/resolve
  if segs.length() == 3 &&
    segs[1] == "users" &&
    segs[2] == "resolve" &&
    req.meth == @http.Post {
    let body = read_optional_json_object(body_reader)
    let ids = json_int_array(body, "userIds")
    let users = self.resolve_users(ids, token_opt)
    let u_obj : Map[String, Json] = Map([])
    for k, v in users {
      u_obj[k] = v.to_json()
    }
    let obj : Map[String, Json] = Map([])
    obj["users"] = Json::object(u_obj)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/downloads/sign
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    segs[2] == "sign" &&
    req.meth == @http.Post {
    let body = read_optional_json_object(body_reader)
    let allowed : Array[String]? = if user.is_admin {
      None
    } else {
      Some(self.store.list_connectors(user).map(fn(c) { c.id }))
    }
    let (items, _) = self.store.list_deliveries(
      connector_id=json_opt_str(body, "connectorId"),
      status=json_opt_str(body, "status"),
      q=json_opt_str(body, "q"),
      allowed_connector_ids=allowed,
      limit=500,
      offset=0,
    )
    let csv = build_deliveries_csv(items)
    let stamp = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
    let filename = "webhook-deliveries-\{stamp}.csv"
    let tok = self.downloads.create_bytes(
      filename,
      @utf8.encode(csv),
      mime="text/csv; charset=utf-8",
      inline=false,
      ttl_ms=60_000L,
    )
    let obj : Map[String, Json] = Map([])
    obj["url"] = Json::string("\{APP_PREFIX}/api/downloads/\{tok}")
    obj["expiresInSeconds"] = Json::number(60.0)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口不存在")
}

///|
/// Serve HTTP requests forever on `server`.
pub async fn AppState::serve(
  self : AppState,
  server : @http.Server,
) -> Unit {
  server.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  )
}
