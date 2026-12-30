///|
/// Shared application state and HTTP router for DooTask Uptime MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut group_notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut oncall_hook : ((String, String) -> Array[UserLite])?
  mut probe_hook : ((Monitor) -> ProbeOutcome)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path, skip_seed=config.skip_seed)
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.admin_user_ids,
    dev_bypass_auth=config.dev_bypass_auth,
  )
  let service_tokens = @plugin_kit.ServiceTokenManager::new(
    dootask_server=config.dootask_server,
    appid=config.app_id,
    secret=config.app_secret,
  )
  let downloads = @plugin_kit.ShortLinkStore::new()
  {
    config,
    store,
    auth,
    service_tokens,
    downloads,
    auth_hook: None,
    notify_hook: None,
    group_notify_hook: None,
    badge_hook: None,
    oncall_hook: None,
    probe_hook: None,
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
pub fn AppState::set_notify_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_hook = hook
}

///|
pub fn AppState::set_group_notify_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.group_notify_hook = hook
}

///|
pub fn AppState::set_badge_hook(
  self : AppState,
  hook : ((Int32, Int32) -> Unit)?,
) -> Unit {
  self.badge_hook = hook
}

///|
pub fn AppState::set_oncall_hook(
  self : AppState,
  hook : ((String, String) -> Array[UserLite])?,
) -> Unit {
  self.oncall_hook = hook
}

///|
pub fn AppState::set_probe_hook(
  self : AppState,
  hook : ((Monitor) -> ProbeOutcome)?,
) -> Unit {
  self.probe_hook = hook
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
async fn send_err_code(
  conn : @http.ServerConnection,
  status : Int32,
  code : String,
  msg : String,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(msg)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int32 = 2 * 1024 * 1024,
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
              self.store.remember_admin_id(u.userid) catch { _ => () }
            }
            return u
          }
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
  if u.is_admin {
    self.store.remember_admin_id(u.userid) catch { _ => () }
  }
  {
    userid: u.userid,
    nickname: if u.nickname.trim().to_owned() == "" {
      "用户#\{u.userid}"
    } else {
      u.nickname
    },
    email: u.email,
    avatar: u.userimg,
    is_admin: u.is_admin,
    token: u.token,
  }
}

///|
fn require_admin(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅巡检管理员可执行此操作")
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/uptime/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/uptime/api/") {
    return pathname[12:].to_owned()
  }
  pathname
}

///|
fn canonical_logo_mime(ext : String) -> String {
  match ext {
    ".png" => "image/png"
    ".jpg" | ".jpeg" => "image/jpeg"
    ".webp" => "image/webp"
    ".gif" => "image/gif"
    _ => "application/octet-stream"
  }
}

///|
fn default_export_range() -> (String, String) {
  let now_ms = @plugin_kit.now_ms()
  let start = iso_date_days_ago(29, now_ms~)
  let end = @plugin_kit.format_date_utc(now_ms)
  (start, end)
}

///|
/// Main HTTP request dispatcher for API endpoints and static SPA hosting.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_pathname)

  // Non-API routes -> static file server with SPA fallback
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/uptime",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/uptime",
          raw_pathname,
          true,
          req.headers,
          conn,
        )
      _ => send_err_code(conn, 405, "METHOD_NOT_ALLOWED", "Method not allowed")
    }
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)
  // segs[0] == "api"

  // ---- 1. Public unauthenticated endpoints ----

  // GET /api/health & GET /api/public/health
  if ((segs.length() == 2 && segs[1] == "health") ||
    (segs.length() == 3 && segs[1] == "public" && segs[2] == "health")) &&
    req.meth == @http.Get {
    drain_body(body_reader)
    let data : Map[String, Json] = Map([])
    data["ok"] = Json::boolean(true)
    data["status"] = Json::string("ok")
    data["service"] = Json::string("uptime")
    data["engine"] = Json::string("moonbit-native")
    data["version"] = Json::string(self.config.version)
    data["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // GET / HEAD /api/downloads/:token (60s one-time short link)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // Public endpoints under /api/public/*
  if segs.length() >= 3 && segs[1] == "public" {
    try {
      // GET /api/public/status/:slug
      if segs.length() == 4 &&
        segs[2] == "status" &&
        req.meth == @http.Get {
        drain_body(body_reader)
        let slug = @plugin_kit.url_decode(segs[3])
        match self.store.build_public_status_page_json(slug) {
          Some(payload) => {
            let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
            hdrs[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=15"
            @plugin_kit.send_json(conn, 200, payload, extra_headers=hdrs)
          }
          None => send_err_code(conn, 404, "NOT_FOUND", "状态页不存在或未发布")
        }
        return
      }

      // GET / HEAD /api/public/logos/:id
      if segs.length() == 4 &&
        segs[2] == "logos" &&
        (req.meth == @http.Get || req.meth == @http.Head) {
        drain_body(body_reader)
        let id = segs[3]
        let is_head = req.meth == @http.Head
        match self.store.get_uploaded_logo(id) {
          None => send_err_code(conn, 404, "NOT_FOUND", "Logo 不存在")
          Some(rec) => {
            let safe_name = @plugin_kit.sanitize_filename(rec.stored_name)
            let full_path = "\{self.config.logos_dir}/\{safe_name}"
            let data_opt = try {
              Some(@fs.read_file(full_path))
            } catch {
              _ => None
            }
            match data_opt {
              None => send_err_code(conn, 404, "NOT_FOUND", "Logo 文件缺失")
              Some(data) => {
                let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
                hdrs[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
                hdrs[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=86400"
                @plugin_kit.send_bytes(
                  conn,
                  200,
                  data.binary(),
                  content_type=rec.mime_type,
                  extra_headers=hdrs,
                  is_head~,
                )
              }
            }
          }
        }
        return
      }

      // GET / POST /api/public/push/:token  AND  /api/public/heartbeat/:token
      if segs.length() == 4 &&
        (segs[2] == "push" || segs[2] == "heartbeat") &&
        (req.meth == @http.Get || req.meth == @http.Post) {
        let token = segs[3]
        let body_opt : Map[String, Json]? = if req.meth == @http.Post {
          let b = read_optional_json_object(body_reader, max_bytes=64 * 1024) catch {
            _ => Map([])
          }
          Some(b)
        } else {
          drain_body(body_reader)
          None
        }

        let monitor = match self.store.get_monitor_by_heartbeat_token(token) {
          Some(m) if m.mtype == "heartbeat" => m
          _ => {
            send_err_code(conn, 404, "NOT_FOUND", "无效的心跳 Token")
            return
          }
        }

        if monitor.paused {
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          res["paused"] = Json::boolean(true)
          res["monitorId"] = Json::string(monitor.id)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }

        let mut raw_status = query.get("status").unwrap_or("up")
        let mut msg = query.get("msg").unwrap_or("Heartbeat push OK")
        let mut ping = parse_i32_or(query.get("ping").unwrap_or("0"), 0)

        if body_opt is Some(bm) {
          if json_opt_str(bm, "status") is Some(s) {
            raw_status = s
          }
          if json_opt_str(bm, "msg") is Some(s) {
            msg = s
          } else if json_opt_str(bm, "message") is Some(s) {
            msg = s
          }
          if json_opt_int(bm, "ping") is Some(n) {
            ping = n
          } else if json_opt_int(bm, "latencyMs") is Some(n) {
            ping = n
          }
        }

        let normalized_status = if raw_status == "down" {
          "down"
        } else if raw_status == "degraded" {
          "degraded"
        } else {
          "up"
        }
        let latency_ms = if ping > 0 {
          if ping > 60_000 { 60_000 } else { ping }
        } else {
          1
        }
        let outcome : ProbeOutcome = {
          status: normalized_status,
          latency_ms,
          status_code: None,
          message: truncate_str(msg, 300),
          ssl_days_remaining: None,
          ssl_expires_at: None,
          ssl_issuer: None,
        }
        let recorded = self.store.record_probe_result(monitor.id, outcome)
        if recorded is Some(rec) {
          if rec.flipped_to_down {
            let (inc, created) = self.store.ensure_auto_incident_for_monitor(
              rec.monitor.id,
              rec.monitor.name,
              outcome.message,
            )
            if created {
              let _ = self.dispatch_flip_alerts(rec.monitor, inc, "down")
            }
            self.refresh_all_user_badges()
          } else if rec.flipped_to_up {
            let resolved = self.store.resolve_auto_incidents_for_monitor(
              rec.monitor.id,
            )
            if !resolved.is_empty() {
              let _ = self.dispatch_flip_alerts(
                rec.monitor,
                resolved[0],
                "recovered",
              )
            }
            self.refresh_all_user_badges()
          }
        }

        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        res["status"] = Json::string(
          match recorded {
            Some(r) => r.next_status
            None => normalized_status
          },
        )
        res["receivedAt"] = Json::string(@plugin_kit.now_iso())
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      drain_body(body_reader)
      send_err_code(conn, 404, "NOT_FOUND", "Public endpoint not found")
    } catch {
      err => send_err(conn, @plugin_kit.to_api_fail(err))
    }
    return
  }

  // ---- 2. Internal endpoints (Bearer Token Required) ----
  try {
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["unresolvedIncidents"] = Json::number(
        self.store.count_unresolved_incidents().to_double(),
      )
      res["botReady"] = Json::boolean(bot.token is Some(_))
      res["allowPrivateNet"] = Json::boolean(self.config.allow_private_net)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ---- Monitors ----

    // GET / POST /api/monitors
    if segs.length() == 2 && segs[1] == "monitors" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let (items, kpi, groups) = self.store.list_monitors(
            status=query.get("status").unwrap_or("all"),
            mtype=query.get("type").unwrap_or("all"),
            group=query.get("group").unwrap_or("all"),
            keyword=query.get("keyword").unwrap_or(""),
          )
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(m => m.to_json()))
          res["kpi"] = kpi.to_json()
          res["groups"] = Json::array(groups.map(g => Json::string(g)))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          require_admin(user)
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let name = json_str(body, "name", "").trim().to_owned()
          if name == "" {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "监控名称不能为空")
          }
          let mtype = json_str(body, "type", "").trim().to_owned()
          if !is_valid_monitor_type(mtype) {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "无效的监控类型，支持 http / tcp / dns / heartbeat",
            )
          }
          let target = json_str(body, "target", "").trim().to_owned()
          match
            validate_probe_target_input(
              mtype,
              target,
              allow_private=self.config.allow_private_net,
            ) {
            Err(msg) =>
              raise @plugin_kit.BadRequest("SSRF_OR_INVALID_TARGET", msg)
            Ok(_) => ()
          }
          let raw_method = json_str(body, "method", "GET")
          let http_method = if is_valid_http_method(raw_method) {
            raw_method
          } else {
            "GET"
          }
          let raw_dns = json_str(body, "dnsRecordType", "A")
          let dns_record_type = if is_valid_dns_type(raw_dns) {
            raw_dns
          } else {
            "A"
          }
          let headers : Map[String, String] = match body.get("headers") {
            Some(Object(hm)) => {
              let out : Map[String, String] = Map([])
              for k, v in hm {
                let tk = k.trim().to_owned()
                if tk != "" && v is String(s) {
                  out[tk] = s
                }
              }
              out
            }
            _ => Map([])
          }
          let input : CreateMonitorInput = {
            name,
            group_name: json_str(body, "groupName", "核心业务"),
            mtype,
            target,
            http_method,
            expected_status: json_int(body, "expectedStatus", 200),
            keyword: json_str(body, "keyword", ""),
            headers,
            dns_record_type,
            dns_expected: json_str(body, "dnsExpected", ""),
            interval_sec: json_int(body, "intervalSec", 60),
            timeout_ms: json_int(body, "timeoutMs", 5000),
            retry_threshold: json_int(body, "retryThreshold", 2),
            paused: json_bool(body, "paused", false),
          }
          let monitor = self.store.create_monitor(input, user.userid)
          let res : Map[String, Json] = Map([])
          res["monitor"] = monitor.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/monitors/:id/probe
    if segs.length() == 4 &&
      segs[1] == "monitors" &&
      segs[3] == "probe" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let id = @plugin_kit.url_decode(segs[2])
      let existing = match self.store.get_monitor_by_id(id) {
        Some(m) => m
        None => raise @plugin_kit.NotFound("监控项不存在")
      }
      // Re-validate SSRF before running immediate probe
      match
        validate_probe_target_input(
          existing.mtype,
          existing.target,
          allow_private=self.config.allow_private_net,
        ) {
        Err(msg) => raise @plugin_kit.BadRequest("SSRF_OR_INVALID_TARGET", msg)
        Ok(_) => ()
      }
      let (updated_mon, flipped_down, flipped_up, inc_opt) = self.probe_and_handle_monitor(
        existing,
        operator_token=Some(user.token),
      )
      let detail = self.store.get_monitor_detail(id)
      let res : Map[String, Json] = Map([])
      res["monitor"] = match detail {
        Some(d) => d.to_json()
        None => updated_mon.to_json()
      }
      res["flippedToDown"] = Json::boolean(flipped_down)
      res["flippedToUp"] = Json::boolean(flipped_up)
      res["incident"] = match inc_opt {
        Some(i) => i.to_json()
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / PATCH / DELETE /api/monitors/:id
    if segs.length() == 3 && segs[1] == "monitors" {
      let id = @plugin_kit.url_decode(segs[2])
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          match self.store.get_monitor_detail(id) {
            Some(detail) => {
              let res : Map[String, Json] = Map([])
              res["monitor"] = detail.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("监控项不存在")
          }
          return
        }
        @http.Patch => {
          require_admin(user)
          let existing = match self.store.get_monitor_by_id(id) {
            Some(m) => m
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("监控项不存在")
            }
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let next_type = match json_opt_str(body, "type") {
            Some(s) if is_valid_monitor_type(s) => s
            _ => existing.mtype
          }
          let next_target = match json_opt_str(body, "target") {
            Some(s) => s.trim().to_owned()
            None => existing.target
          }
          if body.contains("target") || body.contains("type") {
            match
              validate_probe_target_input(
                next_type,
                next_target,
                allow_private=self.config.allow_private_net,
              ) {
              Err(msg) =>
                raise @plugin_kit.BadRequest("SSRF_OR_INVALID_TARGET", msg)
              Ok(_) => ()
            }
          }
          match self.store.update_monitor(id, body) {
            Some(updated) => {
              let res : Map[String, Json] = Map([])
              res["monitor"] = updated.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("监控项不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          require_admin(user)
          if !self.store.delete_monitor(id) {
            raise @plugin_kit.NotFound("监控项不存在")
          }
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // ---- Incidents ----

    // GET / POST /api/incidents
    if segs.length() == 2 && segs[1] == "incidents" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let items = self.store.list_incidents(
            kind=query.get("kind").unwrap_or("all"),
            status=query.get("status").unwrap_or("all"),
            monitor_id=query.get("monitorId"),
          )
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(i => i.to_json()))
          res["unresolvedCount"] = Json::number(
            self.store.count_unresolved_incidents().to_double(),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          require_admin(user)
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let title = json_str(body, "title", "").trim().to_owned()
          if title == "" {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "标题不能为空")
          }
          let kind = if json_str(body, "kind", "incident") == "maintenance" {
            "maintenance"
          } else {
            "incident"
          }
          let severity = json_str(body, "severity", "")
          let status = json_str(body, "status", "")
          let monitor_id = match json_opt_str(body, "monitorId") {
            Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
            _ => None
          }
          let mut monitor_name = ""
          if monitor_id is Some(mid) {
            if self.store.get_monitor_by_id(mid) is Some(mon) {
              monitor_name = mon.name
            }
          }
          let inc = self.store.create_incident(
            kind~,
            title~,
            severity~,
            status~,
            monitor_id~,
            monitor_name~,
            auto_generated=false,
            summary=json_str(body, "summary", ""),
            error_detail=json_str(body, "errorDetail", ""),
            scheduled_start=json_opt_str(body, "scheduledStart"),
            scheduled_end=json_opt_str(body, "scheduledEnd"),
            initial_message=json_str(body, "initialMessage", ""),
            created_by=user.userid,
            created_by_name=user.nickname,
          )
          self.refresh_all_user_badges(extra_user_ids=[user.userid])
          let res : Map[String, Json] = Map([])
          res["incident"] = inc.to_json()
          res["unresolvedCount"] = Json::number(
            self.store.count_unresolved_incidents().to_double(),
          )
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/incidents/:id/updates
    if segs.length() == 4 &&
      segs[1] == "incidents" &&
      segs[3] == "updates" &&
      req.meth == @http.Post {
      require_admin(user)
      let id = @plugin_kit.url_decode(segs[2])
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let message = json_str(body, "message", "").trim().to_owned()
      if message == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "更新内容不能为空")
      }
      let status = json_str(body, "status", "")
      if !is_valid_incident_status(status) {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的状态值")
      }
      match
        self.store.add_incident_timeline_update(
          id,
          status,
          message,
          user.userid,
          user.nickname,
        ) {
        None => raise @plugin_kit.NotFound("故障或维护记录不存在")
        Some(updated) => {
          self.refresh_all_user_badges(extra_user_ids=[user.userid])
          let res : Map[String, Json] = Map([])
          res["incident"] = updated.to_json()
          res["unresolvedCount"] = Json::number(
            self.store.count_unresolved_incidents().to_double(),
          )
          @plugin_kit.send_json(conn, 201, Json::object(res))
        }
      }
      return
    }

    // GET / DELETE /api/incidents/:id
    if segs.length() == 3 && segs[1] == "incidents" {
      let id = @plugin_kit.url_decode(segs[2])
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          match self.store.get_incident_by_id(id) {
            Some(inc) => {
              let res : Map[String, Json] = Map([])
              res["incident"] = inc.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("故障或维护记录不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          require_admin(user)
          if !self.store.delete_incident(id) {
            raise @plugin_kit.NotFound("记录不存在")
          }
          self.refresh_all_user_badges(extra_user_ids=[user.userid])
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          res["unresolvedCount"] = Json::number(
            self.store.count_unresolved_incidents().to_double(),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // ---- Status Pages ----

    // GET / POST /api/status-pages
    if segs.length() == 2 && segs[1] == "status-pages" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let items = self.store.list_status_pages()
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(p => p.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          require_admin(user)
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let slug = json_str(body, "slug", "").trim().to_owned()
          let title = json_str(body, "title", "").trim().to_owned()
          if slug == "" || title == "" {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "状态页路径标识 (slug) 与标题不能为空",
            )
          }
          let groups : Array[String] = match body.get("groups") {
            Some(Array(arr)) => {
              let out : Array[String] = []
              for item in arr {
                if item is String(s) && s.trim().to_owned() != "" {
                  out.push(s.trim().to_owned())
                }
              }
              out
            }
            _ => []
          }
          let page = self.store.create_status_page(
            slug,
            title,
            json_str(body, "subtitle", ""),
            json_opt_str(body, "logoFileId"),
            json_str(body, "logoUrl", ""),
            groups,
            json_bool(body, "showIncidents", true),
            json_bool(body, "published", true),
            user.userid,
          )
          let res : Map[String, Json] = Map([])
          res["statusPage"] = page.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PATCH / DELETE /api/status-pages/:id
    if segs.length() == 3 && segs[1] == "status-pages" {
      let id = @plugin_kit.url_decode(segs[2])
      match req.meth {
        @http.Patch => {
          require_admin(user)
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          match self.store.update_status_page(id, body) {
            Some(page) => {
              let res : Map[String, Json] = Map([])
              res["statusPage"] = page.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("状态页不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          require_admin(user)
          if !self.store.delete_status_page(id) {
            raise @plugin_kit.NotFound("状态页不存在")
          }
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // ---- Brand Logo Upload (strict raster png/jpg/jpeg/webp/gif only via @plugin_kit.validate_upload) ----

    // POST /api/logos
    if segs.length() == 2 && segs[1] == "logos" && req.meth == @http.Post {
      require_admin(user)
      let ct = req.headers
        .get(@http.CaseInsensitiveString("content-type"))
        .unwrap_or("")
      let raw_body = @plugin_kit.read_body_bytes(body_reader, 4 * 1024 * 1024)
      let parts = @plugin_kit.parse_multipart(ct, raw_body)
      let mut file_part : @plugin_kit.MultipartPart? = None
      for p in parts {
        if p.name == "file" {
          file_part = Some(p)
          break
        }
      }
      let part = match file_part {
        Some(p) => p
        None => raise @plugin_kit.BadRequest("BAD_REQUEST", "缺少上传文件字段 file")
      }
      let orig_name = part.filename.unwrap_or("logo")
      if part.data.length() == 0 {
        raise @plugin_kit.BadRequest("INVALID_LOGO", "文件内容为空")
      }
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          part.content_type,
          part.data,
          allowed_exts=[".png", ".jpg", ".jpeg", ".webp", ".gif"],
          max_bytes=2 * 1024 * 1024,
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }
      let logo_id = self.store.next_logo_id()
      let stored_name = "\{logo_id}\{validated.ext}"
      let mime = canonical_logo_mime(validated.ext)
      @fs.mkdir(
        self.config.logos_dir,
        permission=0o755,
        recursive=true,
        allow_exist=true,
      ) catch {
        e => raise @plugin_kit.Internal("Failed to create logos dir: \{e}")
      }
      let full_path = "\{self.config.logos_dir}/\{stored_name}"
      @fs.write_file(full_path, part.data) catch {
        e => raise @plugin_kit.Internal("Failed to write logo file: \{e}")
      }
      self.store.insert_uploaded_logo(
        logo_id,
        truncate_str(validated.filename, 120),
        stored_name,
        mime,
        validated.size,
        user.userid,
      )
      let logo_obj : Map[String, Json] = Map([])
      logo_obj["id"] = Json::string(logo_id)
      logo_obj["url"] = Json::string("/apps/uptime/api/public/logos/\{logo_id}")
      logo_obj["mimeType"] = Json::string(mime)
      logo_obj["size"] = Json::number(validated.size.to_double())
      let res : Map[String, Json] = Map([])
      res["logo"] = Json::object(logo_obj)
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // ---- Settings & Test Alert ----

    // GET / PATCH /api/settings
    if segs.length() == 2 && segs[1] == "settings" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let bot = self.store.get_bot_config()
          let res : Map[String, Json] = Map([])
          res["settings"] = self.store.get_alert_settings().to_json()
          res["botReady"] = Json::boolean(bot.token is Some(_))
          res["allowPrivateNet"] = Json::boolean(self.config.allow_private_net)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          require_admin(user)
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let updated = self.store.update_alert_settings(body)
          let res : Map[String, Json] = Map([])
          res["settings"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/settings/test-alert
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "test-alert" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let sent = self.send_test_alert(user.userid, Some(user.token))
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(sent)
      res["message"] = Json::string(
        if sent {
          "测试告警已发送至您的消息对话"
        } else {
          "未检测到机器人告警通道（本地开发模式可忽略）"
        },
      )
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ---- Exports (SheetJS Base64 -> 60s short link + SLA Data + CSV) ----

    // POST /api/exports  (Frontend SheetJS Base64 -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "uptime-sla-export.xlsx")
      let b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => s
        _ =>
          match json_opt_str(body, "content_base64") {
            Some(s) if s != "" => s
            _ =>
              raise @plugin_kit.BadRequest(
                "MISSING_FIELD",
                "缺少导出文件内容 contentBase64",
              )
          }
      }
      let mime = match json_opt_str(body, "mime") {
        Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
        _ =>
          match json_opt_str(body, "mimeType") {
            Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
            _ =>
              if filename.to_lower().has_suffix(".csv") {
                "text/csv; charset=utf-8"
              } else {
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              }
          }
      }
      let token = self.downloads.create_base64(filename, b64, mime~)
      let safe_name = @plugin_kit.sanitize_filename(filename)
      let dl_url = "/apps/uptime/api/downloads/\{token}"
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string(dl_url)
      res["downloadUrl"] = Json::string(dl_url)
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      res["format"] = Json::string(
        if safe_name.to_lower().has_suffix(".csv") { "csv" } else { "xlsx" },
      )
      res["expiresIn"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/exports/sla-data (Returns aggregated SLA summary + incidents for frontend SheetJS .xlsx)
    if segs.length() == 3 &&
      segs[1] == "exports" &&
      segs[2] == "sla-data" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let (def_start, def_end) = default_export_range()
      let start_date = match query.get("startDate") {
        Some(s) if is_valid_ymd(s) => s
        _ => def_start
      }
      let end_date = match query.get("endDate") {
        Some(s) if is_valid_ymd(s) => s
        _ => def_end
      }
      if start_date > end_date {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "开始日期不能晚于结束日期")
      }
      let summary = self.store.query_sla_summary_for_range(start_date, end_date)
      let incidents = self.store.list_incidents_in_date_range(
        start_date,
        end_date,
      )
      let res : Map[String, Json] = Map([])
      res["startDate"] = Json::string(start_date)
      res["endDate"] = Json::string(end_date)
      res["summary"] = Json::array(summary.map(s => s.to_json()))
      res["incidents"] = Json::array(incidents.map(i => i.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports/sla (Accepts Base64 xlsx OR returns CSV one-time short link / JSON data)
    if segs.length() == 3 &&
      segs[1] == "exports" &&
      segs[2] == "sla" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(
        body_reader,
        max_bytes=20 * 1024 * 1024,
      )
      let (def_start, def_end) = default_export_range()
      let start_date = match json_opt_str(body, "startDate") {
        Some(s) if is_valid_ymd(s) => s
        _ => def_start
      }
      let end_date = match json_opt_str(body, "endDate") {
        Some(s) if is_valid_ymd(s) => s
        _ => def_end
      }
      if start_date > end_date {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "开始日期不能晚于结束日期")
      }

      // If caller supplies pre-rendered SheetJS base64 .xlsx, store directly
      let maybe_b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => Some(s)
        _ => json_opt_str(body, "content_base64")
      }
      if maybe_b64 is Some(b64) && b64 != "" {
        let filename = json_str(
          body,
          "filename",
          "uptime-sla-\{start_date}_\{end_date}.xlsx",
        )
        let mime = json_str(
          body,
          "mime",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let token = self.downloads.create_base64(filename, b64, mime~)
        let dl_url = "/apps/uptime/api/downloads/\{token}"
        let res : Map[String, Json] = Map([])
        res["downloadUrl"] = Json::string(dl_url)
        res["url"] = Json::string(dl_url)
        res["token"] = Json::string(token)
        res["filename"] = Json::string(@plugin_kit.sanitize_filename(filename))
        res["format"] = Json::string("xlsx")
        res["expiresIn"] = Json::number(60.0)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      let fmt = json_str(
        body,
        "format",
        query.get("format").unwrap_or("csv"),
      )
      if fmt == "json" {
        let summary = self.store.query_sla_summary_for_range(
          start_date,
          end_date,
        )
        let incidents = self.store.list_incidents_in_date_range(
          start_date,
          end_date,
        )
        let res : Map[String, Json] = Map([])
        res["startDate"] = Json::string(start_date)
        res["endDate"] = Json::string(end_date)
        res["summary"] = Json::array(summary.map(s => s.to_json()))
        res["incidents"] = Json::array(incidents.map(i => i.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // Server-side CSV export
      let summary = self.store.query_sla_summary_for_range(start_date, end_date)
      let csv = build_sla_report_csv(summary)
      let filename = "uptime-sla-\{start_date}_\{end_date}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let dl_url = "/apps/uptime/api/downloads/\{token}"
      let res : Map[String, Json] = Map([])
      res["downloadUrl"] = Json::string(dl_url)
      res["url"] = Json::string(dl_url)
      res["token"] = Json::string(token)
      res["filename"] = Json::string(filename)
      res["format"] = Json::string("csv")
      res["expiresIn"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found: \{api_path}")
  } catch {
    err => send_err(conn, @plugin_kit.to_api_fail(err))
  }
}

///|
/// Run the HTTP accept loop on `srv`.
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
