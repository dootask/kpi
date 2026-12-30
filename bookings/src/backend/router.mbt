///|
/// Shared application state for the DooTask Bookings MoonBit Native HTTP server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    default_timezone=config.default_timezone,
    skip_seed=config.skip_seed,
  )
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
pub fn AppState::set_notify_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_hook = hook
}

///|
pub fn AppState::set_badge_hook(
  self : AppState,
  hook : ((Int32, Int32) -> Unit)?,
) -> Unit {
  self.badge_hook = hook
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
  max_bytes~ : Int = 2 * 1024 * 1024,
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
          Some(u) => return u
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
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
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/bookings/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/bookings/api/") {
    return pathname[14:].to_owned()
  }
  pathname
}

///|
async fn send_ics_response(
  conn : @http.ServerConnection,
  booking : Booking,
  is_head~ : Bool = false,
) -> Unit {
  let ics = build_ics_content(booking)
  let filename = "\{@plugin_kit.sanitize_filename(booking.booking_code)}.ics"
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("Content-Disposition")] =
    "attachment; filename=\"\{filename}\""
  headers[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
  headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
  @plugin_kit.send_text(
    conn,
    200,
    ics,
    content_type="text/calendar; charset=utf-8",
    extra_headers=headers,
    is_head~,
  )
}

///|
/// Main HTTP request dispatcher for API routes and static SPA files.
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
          "/apps/bookings",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/bookings",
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

  // GET /api/health
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let data : Map[String, Json] = Map([])
    data["status"] = Json::string("ok")
    data["engine"] = Json::string("moonbit-native")
    data["version"] = Json::string(APP_VERSION)
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // GET / HEAD /api/downloads/:token (60s one-time download short link)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // Public guest endpoints: /api/public/*
  if segs.length() >= 3 && segs[1] == "public" {
    try {
      // GET /api/public/event-types/:slug
      if segs.length() == 4 &&
        segs[2] == "event-types" &&
        req.meth == @http.Get {
        drain_body(body_reader)
        let slug = segs[3]
        match self.store.get_event_type_by_slug(slug) {
          Some(ev) if ev.is_active => {
            let res : Map[String, Json] = Map([])
            res["eventType"] = ev.to_public_json()
            @plugin_kit.send_json(conn, 200, Json::object(res))
          }
          _ =>
            send_err_code(
              conn,
              404,
              "EVENT_NOT_FOUND",
              "该预约链接不存在或已暂停预约",
            )
        }
        return
      }

      // GET /api/public/event-types/:slug/slots
      if segs.length() == 5 &&
        segs[2] == "event-types" &&
        segs[4] == "slots" &&
        req.meth == @http.Get {
        drain_body(body_reader)
        let slug = segs[3]
        let ev = match self.store.get_event_type_by_slug(slug) {
          Some(e) if e.is_active => e
          _ => {
            send_err_code(
              conn,
              404,
              "EVENT_NOT_FOUND",
              "该预约链接不存在或已暂停预约",
            )
            return
          }
        }
        let tz = resolve_timezone(
          ev.timezone,
          fallback=self.config.default_timezone,
        )
        let date_param = match query.get("date") {
          Some(d) if d.trim().to_owned() != "" => d.trim().to_owned()
          _ => get_zoned_parts(@plugin_kit.now_ms(), timezone=tz).iso_date
        }
        if !is_valid_iso_date(date_param) {
          raise @plugin_kit.BadRequest(
            "BAD_REQUEST",
            "日期参数格式必须为 YYYY-MM-DD",
          )
        }
        let mut restrict_to_host_id : Int32? = None
        let mut exclude_booking_id = ""
        if query.get("manageToken") is Some(mtok) &&
          mtok.trim().to_owned() != "" {
          if self.store.get_booking_by_manage_token(mtok) is Some(existing) &&
            existing.event_type_id == ev.id {
            restrict_to_host_id = Some(existing.host_user_id)
            exclude_booking_id = existing.id
          }
        }
        let (slots, _) = self.store.compute_event_type_day_slots_with_hosts(
          ev,
          date_param,
          restrict_to_host_id?,
          exclude_booking_id~,
        )
        let res : Map[String, Json] = Map([])
        res["date"] = Json::string(date_param)
        res["timezone"] = Json::string(tz)
        res["slots"] = Json::array(slots.map(s => s.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/public/bookings
      if segs.length() == 3 &&
        segs[2] == "bookings" &&
        req.meth == @http.Post {
        let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
        let slug = json_str(body, "slug", "").trim().to_owned()
        let start_time = json_str(body, "startTime", "").trim().to_owned()
        let guest_name = json_str(body, "guestName", "").trim().to_owned()
        let guest_contact = json_str(body, "guestContact", "").trim().to_owned()
        let guest_notes = json_str(body, "guestNotes", "")
        if slug.length() < 2 || start_time.length() < 10 {
          raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请完整填写预约信息")
        }
        if guest_name == "" || guest_name.length() > 80 {
          raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写您的姓名")
        }
        if guest_contact.length() < 3 || guest_contact.length() > 120 {
          raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写邮箱或手机号")
        }
        let answers : Map[String, String] = match body.get("answers") {
          Some(Object(am)) => {
            let out : Map[String, String] = Map([])
            for k, v in am {
              if v is String(s) {
                out[k] = s
              }
            }
            out
          }
          _ => Map([])
        }
        let booking = self.store.create_booking_transactional(
          slug,
          start_time,
          guest_name,
          guest_contact,
          guest_notes~,
          answers~,
        )
        // Best-effort notification to assigned host
        let _ = self.dispatch_booking_notification(booking, "created")
        let res : Map[String, Json] = Map([])
        res["booking"] = booking.to_public_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // GET / PATCH /api/public/manage/:token
      if segs.length() == 4 && segs[2] == "manage" {
        let token = segs[3]
        match req.meth {
          @http.Get => {
            drain_body(body_reader)
            let booking = match self.store.get_booking_by_manage_token(token) {
              Some(b) => b
              None => {
                send_err_code(
                  conn,
                  404,
                  "BOOKING_NOT_FOUND",
                  "预约凭证无效或不存在",
                )
                return
              }
            }
            let ev = self.store.get_event_type_by_id(booking.event_type_id)
            let res : Map[String, Json] = Map([])
            res["booking"] = booking.to_public_json()
            res["eventType"] = match ev {
              Some(e) => e.to_public_json()
              None => Json::null()
            }
            @plugin_kit.send_json(conn, 200, Json::object(res))
            return
          }
          @http.Patch => {
            let existing = match self.store.get_booking_by_manage_token(token) {
              Some(b) => b
              None => {
                drain_body(body_reader)
                send_err_code(
                  conn,
                  404,
                  "BOOKING_NOT_FOUND",
                  "预约凭证无效或不存在",
                )
                return
              }
            }
            let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
            let action = json_str(body, "action", "")
            if action == "cancel" {
              if existing.status == "cancelled" {
                let res : Map[String, Json] = Map([])
                res["booking"] = existing.to_public_json()
                @plugin_kit.send_json(conn, 200, Json::object(res))
                return
              }
              if existing.status != "confirmed" {
                raise @plugin_kit.BadRequest(
                  "BAD_REQUEST",
                  "当前状态的预约不可取消",
                )
              }
              let raw_reason = json_str(body, "cancelReason", "")
                .trim()
                .to_owned()
              let reason = if raw_reason == "" {
                "访客自助取消"
              } else {
                raw_reason
              }
              let updated = match
                self.store.update_booking_status(
                  existing.id,
                  "cancelled",
                  cancel_reason=reason,
                  cancelled_by="guest",
                ) {
                Some(b) => b
                None => raise @plugin_kit.NotFound("预约不存在")
              }
              let _ = self.dispatch_booking_notification(updated, "cancelled")
              let res : Map[String, Json] = Map([])
              res["booking"] = updated.to_public_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
              return
            }
            if action == "reschedule" {
              let start_time = json_str(body, "startTime", "")
                .trim()
                .to_owned()
              if start_time == "" {
                raise @plugin_kit.BadRequest(
                  "BAD_REQUEST",
                  "改期必须选择新的预约时间",
                )
              }
              let updated = self.store.reschedule_booking_transactional(
                existing.id,
                start_time,
              )
              let _ = self.dispatch_booking_notification(updated, "rescheduled")
              let res : Map[String, Json] = Map([])
              res["booking"] = updated.to_public_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
              return
            }
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "不支持的操作")
          }
          _ => ()
        }
      }

      // GET / HEAD /api/public/manage/:token/ics
      if segs.length() == 5 &&
        segs[2] == "manage" &&
        segs[4] == "ics" &&
        (req.meth == @http.Get || req.meth == @http.Head) {
        drain_body(body_reader)
        let token = segs[3]
        match self.store.get_booking_by_manage_token(token) {
          Some(booking) =>
            send_ics_response(conn, booking, is_head=req.meth == @http.Head)
          None =>
            send_err_code(
              conn,
              404,
              "BOOKING_NOT_FOUND",
              "预约凭证无效或不存在",
            )
        }
        return
      }

      drain_body(body_reader)
      send_err_code(
        conn,
        404,
        "NOT_FOUND",
        "Public endpoint not found: \{api_path}",
      )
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
      let default_scope = if user.is_admin { "all" } else { "mine" }
      let (_, kpi, counts) = self.store.list_bookings_for_user(
        user,
        scope=default_scope,
      )
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["kpi"] = kpi.to_json()
      res["counts"] = counts.to_json()
      res["defaultTimezone"] = Json::string(self.config.default_timezone)
      res["botReady"] = Json::boolean(bot.token is Some(_))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports  (Frontend SheetJS base64 -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "bookings-export.xlsx")
      let b64 = match json_opt_str(body, "contentBase64") {
        Some(s) => s
        None =>
          match json_opt_str(body, "content_base64") {
            Some(s) => s
            None =>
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
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/bookings/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/bookings
    if segs.length() == 2 && segs[1] == "bookings" && req.meth == @http.Get {
      drain_body(body_reader)
      let tab = query.get("tab").unwrap_or("upcoming")
      let scope = query
        .get("scope")
        .unwrap_or(if user.is_admin { "all" } else { "mine" })
      let event_type_id = query.get("eventTypeId").unwrap_or("all")
      let kpi_filter = query.get("kpiFilter").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let (items, kpi, counts) = self.store.list_bookings_for_user(
        user,
        tab~,
        scope~,
        event_type_id~,
        kpi_filter~,
        keyword~,
      )
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(b => b.to_json()))
      res["kpi"] = kpi.to_json()
      res["counts"] = counts.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/bookings/export (compat for CSV & base64 xlsx)
    if segs.length() == 3 &&
      segs[1] == "bookings" &&
      segs[2] == "export" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=20 * 1024 * 1024)
      let date_str = get_zoned_parts(
        @plugin_kit.now_ms(),
        timezone=self.config.default_timezone,
      ).iso_date

      // If caller supplies pre-rendered base64 (e.g. SheetJS xlsx), store directly
      let maybe_b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => Some(s)
        _ => json_opt_str(body, "content_base64")
      }
      if maybe_b64 is Some(b64) && b64 != "" {
        let filename = json_str(body, "filename", "bookings-\{date_str}.xlsx")
        let mime = json_str(
          body,
          "mime",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let token = self.downloads.create_base64(filename, b64, mime~)
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string("/apps/bookings/api/downloads/\{token}")
        res["filename"] = Json::string(@plugin_kit.sanitize_filename(filename))
        res["count"] = Json::number(json_int(body, "count", 0).to_double())
        res["format"] = Json::string("xlsx")
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // Server-side CSV export
      let tab = json_str(body, "tab", "all")
      let scope = json_str(
        body,
        "scope",
        if user.is_admin { "all" } else { "mine" },
      )
      let event_type_id = json_str(body, "eventTypeId", "all")
      let kpi_filter = json_str(body, "kpiFilter", "all")
      let keyword = json_str(body, "keyword", "")
      let (items, _, _) = self.store.list_bookings_for_user(
        user,
        tab~,
        scope~,
        event_type_id~,
        kpi_filter~,
        keyword~,
      )
      let csv = build_bookings_csv(items)
      let filename = "bookings-\{date_str}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/bookings/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["count"] = Json::number(items.length().to_double())
      res["format"] = Json::string("csv")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / PATCH /api/bookings/:id
    if segs.length() == 3 && segs[1] == "bookings" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let booking = match self.store.get_booking_by_id(id) {
            Some(b) => b
            None => raise @plugin_kit.NotFound("预约记录不存在")
          }
          if !can_access_booking(user, booking) {
            raise @plugin_kit.Forbidden("无权查看他人的预约记录")
          }
          let ev = self.store.get_event_type_by_id(booking.event_type_id)
          let res : Map[String, Json] = Map([])
          res["booking"] = booking.to_json()
          res["eventType"] = match ev {
            Some(e) => e.to_json()
            None => Json::null()
          }
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          let existing = match self.store.get_booking_by_id(id) {
            Some(b) => b
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("预约记录不存在")
            }
          }
          if !can_access_booking(user, existing) {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("无权操作该预约记录")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let action = json_str(body, "action", "")
          if action == "notes" {
            let notes = json_str(body, "hostNotes", "")
            let updated = match self.store.update_booking_host_notes(id, notes) {
              Some(b) => b
              None => raise @plugin_kit.NotFound("预约记录不存在")
            }
            let res : Map[String, Json] = Map([])
            res["booking"] = updated.to_json()
            @plugin_kit.send_json(conn, 200, Json::object(res))
            return
          }
          if action == "complete" {
            let updated = match
              self.store.update_booking_status(id, "completed") {
              Some(b) => b
              None => raise @plugin_kit.NotFound("预约记录不存在")
            }
            let _ = self.sync_host_badge(updated.host_user_id)
            let res : Map[String, Json] = Map([])
            res["booking"] = updated.to_json()
            @plugin_kit.send_json(conn, 200, Json::object(res))
            return
          }
          if action == "cancel" {
            let raw_reason = json_str(body, "cancelReason", "")
              .trim()
              .to_owned()
            let reason = if raw_reason == "" {
              "由接待方取消"
            } else {
              raw_reason
            }
            let updated = match
              self.store.update_booking_status(
                id,
                "cancelled",
                cancel_reason=reason,
                cancelled_by="host",
              ) {
              Some(b) => b
              None => raise @plugin_kit.NotFound("预约记录不存在")
            }
            let _ = self.dispatch_booking_notification(
              updated,
              "cancelled",
              operator_token=Some(user.token),
            )
            let res : Map[String, Json] = Map([])
            res["booking"] = updated.to_json()
            @plugin_kit.send_json(conn, 200, Json::object(res))
            return
          }
          if action == "reschedule" {
            let start_time = json_str(body, "startTime", "").trim().to_owned()
            if start_time == "" {
              raise @plugin_kit.BadRequest(
                "BAD_REQUEST",
                "改期必须提供新的 startTime",
              )
            }
            let updated = self.store.reschedule_booking_transactional(
              id,
              start_time,
            )
            let _ = self.dispatch_booking_notification(
              updated,
              "rescheduled",
              operator_token=Some(user.token),
            )
            let res : Map[String, Json] = Map([])
            res["booking"] = updated.to_json()
            @plugin_kit.send_json(conn, 200, Json::object(res))
            return
          }
          raise @plugin_kit.BadRequest("VALIDATION_ERROR", "不支持的操作")
        }
        _ => ()
      }
    }

    // GET / HEAD /api/bookings/:id/ics
    if segs.length() == 4 &&
      segs[1] == "bookings" &&
      segs[3] == "ics" &&
      (req.meth == @http.Get || req.meth == @http.Head) {
      drain_body(body_reader)
      let id = segs[2]
      let booking = match self.store.get_booking_by_id(id) {
        Some(b) => b
        None => raise @plugin_kit.NotFound("预约记录不存在")
      }
      if !can_access_booking(user, booking) {
        raise @plugin_kit.Forbidden("无权查看他人的预约记录")
      }
      send_ics_response(conn, booking, is_head=req.meth == @http.Head)
      return
    }

    // GET / POST /api/event-types
    if segs.length() == 2 && segs[1] == "event-types" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let items = self.store.list_event_types_for_user(user)
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(e => e.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let ev = self.store.create_event_type(body, user)
          let res : Map[String, Json] = Map([])
          res["eventType"] = ev.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / PATCH / DELETE /api/event-types/:id
    if segs.length() == 3 && segs[1] == "event-types" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let ev = match self.store.get_event_type_by_id(id) {
            Some(e) => e
            None => raise @plugin_kit.NotFound("预约类型不存在")
          }
          if !can_manage_event_type(user, ev) {
            raise @plugin_kit.Forbidden("无权访问该预约类型")
          }
          let res : Map[String, Json] = Map([])
          res["eventType"] = ev.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          let existing = match self.store.get_event_type_by_id(id) {
            Some(e) => e
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("预约类型不存在")
            }
          }
          if !can_manage_event_type(user, existing) {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("无权修改该预约类型")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let updated = match self.store.update_event_type(id, body) {
            Some(e) => e
            None => raise @plugin_kit.NotFound("预约类型不存在")
          }
          let res : Map[String, Json] = Map([])
          res["eventType"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let existing = match self.store.get_event_type_by_id(id) {
            Some(e) => e
            None => raise @plugin_kit.NotFound("预约类型不存在")
          }
          if !can_manage_event_type(user, existing) {
            raise @plugin_kit.Forbidden("无权删除该预约类型")
          }
          let _ = self.store.delete_event_type(id)
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / PUT /api/availability
    if segs.length() == 2 && segs[1] == "availability" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let sched = self.store.get_availability_for_user(
            user.userid,
            fallback_name=user.nickname,
          )
          let exceptions = self.store.list_exceptions_for_user(user.userid)
          let res : Map[String, Json] = Map([])
          res["schedule"] = sched.to_json()
          res["exceptions"] = Json::array(exceptions.map(e => e.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Put => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let tz = json_str(body, "timezone", "").trim().to_owned()
          if !is_valid_timezone(tz) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "不支持的时区标识")
          }
          let wh : Map[String, Array[TimeRange]] = match
            body.get("weeklyHours") {
            Some(Object(m)) => {
              let out : Map[String, Array[TimeRange]] = Map([])
              for d in 0..<=6 {
                let k = d.to_string()
                match m.get(k) {
                  Some(arr) => out[k] = parse_time_ranges_json(arr)
                  None => out[k] = []
                }
              }
              out
            }
            _ =>
              raise @plugin_kit.BadRequest(
                "VALIDATION_ERROR",
                "缺少 weeklyHours 参数",
              )
          }
          let sched = self.store.save_availability_for_user(
            user.userid,
            user.nickname,
            tz,
            wh,
          )
          let res : Map[String, Json] = Map([])
          res["schedule"] = sched.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/availability/exceptions
    if segs.length() == 3 &&
      segs[1] == "availability" &&
      segs[2] == "exceptions" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let date = json_str(body, "date", "").trim().to_owned()
      let is_unavailable = json_bool(body, "isUnavailable", true)
      let slots : Array[TimeRange] = match body.get("slots") {
        Some(arr) => parse_time_ranges_json(arr)
        None => []
      }
      let reason = json_str(body, "reason", "")
      let exc = self.store.upsert_exception_for_user(
        user.userid,
        date,
        is_unavailable~,
        slots~,
        reason~,
      )
      let res : Map[String, Json] = Map([])
      res["exception"] = exc.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // DELETE /api/availability/exceptions/:id
    if segs.length() == 4 &&
      segs[1] == "availability" &&
      segs[2] == "exceptions" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      let id = segs[3]
      let ok = self.store.delete_exception_for_user(user.userid, id)
      if !ok {
        raise @plugin_kit.NotFound("例外日期记录不存在")
      }
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/reminders/scan (Admin only)
    if segs.length() == 3 &&
      segs[1] == "reminders" &&
      segs[2] == "scan" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅管理员可手动触发扫描")
      }
      let (scanned, notified) = self.run_reminder_scan(
        operator_token=Some(user.token),
      )
      let r : Map[String, Json] = Map([])
      r["scanned"] = Json::number(scanned.to_double())
      r["notified"] = Json::number(notified.to_double())
      let res : Map[String, Json] = Map([])
      res["result"] = Json::object(r)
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
/// Run the HTTP server forever on `srv`.
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
