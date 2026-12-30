///|
/// Shared application state and HTTP router for the Events Registration & Check-in MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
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
  let service_tokens = @plugin_kit.ServiceTokenManager::new(
    dootask_server=config.dootask_server,
    appid=config.app_id,
    secret=config.app_secret,
  )
  { config, store, auth, service_tokens, auth_hook: None }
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
  extra~ : Map[String, Json]? = None,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(msg)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  if extra is Some(m) {
    m.each(fn(k, v) { obj[k] = v })
  }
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
  let nick = u.nickname.trim().to_owned()
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin: u.is_admin,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/events/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/events/api/") {
    return pathname[12:].to_owned()
  }
  pathname
}

///|
fn parse_save_event_input(body : Map[String, Json]) -> SaveEventInput {
  let custom_fields = match body.get("customFields") {
    Some(v) => parse_custom_fields_from_json(v)
    None => []
  }
  let ticket_types : Array[TicketTypeInput]? = match body.get("ticketTypes") {
    Some(v) => Some(parse_ticket_types_from_json(v))
    None => None
  }
  let sessions : Array[EventSessionInput]? = match body.get("sessions") {
    Some(v) => Some(parse_sessions_from_json(v))
    None => None
  }
  {
    slug: json_str(body, "slug", ""),
    title: json_str(body, "title", ""),
    description: json_str(body, "description", ""),
    event_type: json_str(body, "eventType", "salon"),
    status: json_str(body, "status", "published"),
    start_time: json_str(body, "startTime", ""),
    end_time: json_str(body, "endTime", ""),
    location: json_str(body, "location", ""),
    online_url: json_str(body, "onlineUrl", ""),
    cover_color: json_str(body, "coverColor", "#347D1A"),
    cover_image: json_str(body, "coverImage", ""),
    organizer_userid: json_int(body, "organizerUserid", 0),
    organizer_name: json_str(body, "organizerName", ""),
    organizer_avatar: json_str(body, "organizerAvatar", ""),
    capacity: json_int(body, "capacity", 0),
    enable_waitlist: json_bool(body, "enableWaitlist", true),
    require_approval: json_bool(body, "requireApproval", false),
    visibility: json_str(body, "visibility", "both"),
    custom_fields,
    ticket_types,
    sessions,
    reminder_hours: json_int(body, "reminderHours", 0),
    reminder_dialog_id: json_int(body, "reminderDialogId", 0),
    reminder_dialog_name: json_str(body, "reminderDialogName", ""),
    enable_feedback: json_bool(body, "enableFeedback", true),
    enable_certificate: json_bool(body, "enableCertificate", true),
    certificate_issuer: json_str(body, "certificateIssuer", ""),
  }
}

///|
fn parse_register_input(
  body : Map[String, Json],
  default_name~ : String = "",
  default_email~ : String = "",
) -> RegisterInput {
  let answers = match body.get("answers") {
    Some(v) => parse_answers_from_json(v)
    None => Map([])
  }
  let companions = match body.get("companions") {
    Some(v) => parse_companions_from_json(v)
    None => []
  }
  let raw_name = json_str(body, "name", "").trim().to_owned()
  let raw_email = json_str(body, "email", "").trim().to_owned()
  {
    name: if raw_name != "" { raw_name } else { default_name },
    email: if raw_email != "" { raw_email } else { default_email },
    phone: json_str(body, "phone", ""),
    department: json_str(body, "department", ""),
    company: json_str(body, "company", ""),
    notes: json_str(body, "notes", ""),
    answers,
    ticket_type_id: json_str(body, "ticketTypeId", ""),
    session_ids: json_str_array(body, "sessionIds"),
    companions,
  }
}

///|
fn AppState::build_event_json(
  self : AppState,
  ev : EventRecord,
  my_registration~ : RegistrationRecord? = None,
  include_wall_key~ : Bool = false,
) -> (Json, EventStats) raise @plugin_kit.ApiFail {
  let stats = self.store.get_event_stats(ev.id, ev.capacity)
  let tts = self.store.list_ticket_types(ev.id)
  let ses = self.store.list_event_sessions(ev.id)
  let fb_sum = self.store.get_feedback_summary(ev.id)
  let wk : String? = if include_wall_key {
    Some(compute_wall_key(ev.id, self.config.app_secret))
  } else {
    None
  }
  let j = ev.to_json(
    stats=Some(stats),
    my_registration~,
    ticket_types=Some(tts),
    sessions=Some(ses),
    feedback_summary=Some(fb_sum),
    wall_key=wk,
  )
  (j, stats)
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

  // Non-API paths -> pre-compressed static SPA hosting (/p/:slug, /ticket/:code, /certificate/:code, /wall/:slug)
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/events",
      raw_path,
      req.meth == @http.Head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)

  // GET /api/health
  if req.meth == @http.Get && segs == ["api", "health"] {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("events")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  try {
    // Public Login-Free APIs: /api/public/*
    if segs.length() >= 2 && segs[0] == "api" && segs[1] == "public" {
      // GET /api/public/events/:slug
      if req.meth == @http.Get && segs.length() == 4 && segs[2] == "events" {
        drain_body(body_reader)
        let slug = @plugin_kit.url_decode(segs[3])
        let ev = match self.store.get_event_by_slug(slug) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在或已下线")
        }
        if ev.visibility == "internal" {
          send_err_code(conn, 403, "INTERNAL_ONLY", "该活动仅面向内部成员开放")
          return
        }
        if ev.status == "draft" {
          send_err_code(conn, 404, "NOT_PUBLISHED", "该活动尚未对外发布")
          return
        }
        let (ev_json, _) = self.build_event_json(ev)
        let out : Map[String, Json] = Map([])
        out["event"] = ev_json
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/public/events/:slug/register (supports ticketTypeId, sessionIds, companions[])
      if req.meth == @http.Post &&
        segs.length() == 5 &&
        segs[2] == "events" &&
        segs[4] == "register" {
        let body = read_optional_json_object(body_reader)
        let slug = @plugin_kit.url_decode(segs[3])
        let ev = match self.store.get_event_by_slug(slug) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在或已下线")
        }
        let input = parse_register_input(body)
        let (regs, group_code) = self.store.register_batch(ev, "public", 0, input)
        let (ev_json, _) = self.build_event_json(ev)
        let out : Map[String, Json] = Map([])
        out["registration"] = regs[0].to_json()
        out["registrations"] = Json::array(regs.map(fn(r) { r.to_json() }))
        out["groupCode"] = Json::string(group_code)
        out["event"] = ev_json
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }

      // POST /api/public/events/:slug/lookup (self-service ticket lookup by phone/email)
      if req.meth == @http.Post &&
        segs.length() == 5 &&
        segs[2] == "events" &&
        segs[4] == "lookup" {
        let body = read_optional_json_object(body_reader)
        let slug = @plugin_kit.url_decode(segs[3])
        let ev = match self.store.get_event_by_slug(slug) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在或已下线")
        }
        if ev.status == "draft" {
          send_err_code(conn, 404, "NOT_PUBLISHED", "该活动尚未对外发布")
          return
        }
        let contact = json_str(body, "contact", "")
        let matched = self.store.lookup_public_registrations(ev.id, contact)
        let out : Map[String, Json] = Map([])
        out["registrations"] = Json::array(matched.map(fn(r) { r.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/public/events/:slug/self-cancel (self-service cancel with contact verification)
      if req.meth == @http.Post &&
        segs.length() == 5 &&
        segs[2] == "events" &&
        segs[4] == "self-cancel" {
        let body = read_optional_json_object(body_reader)
        let slug = @plugin_kit.url_decode(segs[3])
        let ev = match self.store.get_event_by_slug(slug) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在或已下线")
        }
        let reg_id = json_str(body, "registrationId", "").trim().to_owned()
        let contact = json_str(body, "contact", "")
        let (cancelled, promoted) = self.store.self_cancel_by_contact(
          ev.id,
          reg_id,
          contact,
        )
        let (ev_json, _) = self.build_event_json(ev)
        let out : Map[String, Json] = Map([])
        out["registration"] = cancelled.to_json()
        out["promotedCount"] = Json::number(promoted.length().to_double())
        out["promoted"] = Json::array(promoted.map(fn(r) { r.to_json() }))
        out["event"] = ev_json
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // GET /api/public/events/:slug/wall (live check-in welcome wall with 3s incremental polling)
      if req.meth == @http.Get &&
        segs.length() == 5 &&
        segs[2] == "events" &&
        segs[4] == "wall" {
        drain_body(body_reader)
        let slug = @plugin_kit.url_decode(segs[3])
        let ev = match self.store.get_event_by_slug(slug) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在或已下线")
        }
        if ev.status == "draft" {
          send_err_code(conn, 404, "NOT_PUBLISHED", "该活动尚未对外发布")
          return
        }
        let since_raw = query.get("since").unwrap_or("0").trim().to_owned()
        let since_ms = @string.parse_int64(since_raw) catch { _ => 0L }
        let (ev_json, stats) = self.build_event_json(ev)
        let checkins = self.store.list_wall_checkins(ev.id, since_ms~)
        let all_latest = if since_ms > 0L {
          self.store.list_wall_checkins(ev.id, since_ms=0L)
        } else {
          checkins
        }
        let latest_ts = if !all_latest.is_empty() {
          all_latest[0].checked_in_at
        } else {
          since_ms
        }
        let draws = self.store.list_lottery_draws(ev.id)
        let wall_key_param = query.get("key").unwrap_or("").trim().to_owned()
        let expected_key = compute_wall_key(ev.id, self.config.app_secret)
        let can_draw = wall_key_param != "" &&
          @plugin_kit.constant_time_eq_str(wall_key_param, expected_key)
        let out : Map[String, Json] = Map([])
        out["event"] = ev_json
        out["stats"] = stats.to_json()
        out["recentCheckins"] = Json::array(checkins.map(fn(c) { c.to_json() }))
        out["latestCheckedInAt"] = Json::number(latest_ts.to_double())
        out["draws"] = Json::array(draws.map(fn(d) { d.to_json() }))
        out["canDraw"] = Json::boolean(can_draw)
        out["serverTime"] = Json::number(@plugin_kit.now_ms().to_double())
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/public/events/:slug/lottery/draw (authenticated via wallKey or Bearer token for projector wall)
      if req.meth == @http.Post &&
        segs.length() == 6 &&
        segs[2] == "events" &&
        segs[4] == "lottery" &&
        segs[5] == "draw" {
        let body = read_optional_json_object(body_reader)
        let slug = @plugin_kit.url_decode(segs[3])
        let ev = match self.store.get_event_by_slug(slug) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在或已下线")
        }
        let wall_key_param = {
          let from_body = json_str(body, "wallKey", "").trim().to_owned()
          if from_body != "" {
            from_body
          } else {
            query.get("key").unwrap_or("").trim().to_owned()
          }
        }
        let expected_key = compute_wall_key(ev.id, self.config.app_secret)
        let mut op_id : Int32 = 0
        let mut op_name = "现场大屏主持"
        if wall_key_param != "" &&
          @plugin_kit.constant_time_eq_str(wall_key_param, expected_key) {
          op_id = ev.organizer_userid
          op_name = if ev.organizer_name != "" {
            "\{ev.organizer_name}（欢迎大屏）"
          } else {
            "现场大屏主持"
          }
        } else {
          let u = self.authenticate_request(req.headers)
          if !Store::can_manage_event(u, ev) {
            raise @plugin_kit.Forbidden("无权执行现场抽奖")
          }
          op_id = u.userid
          op_name = u.nickname
        }
        let prize_name = json_str(body, "prizeName", "")
        let draw_count = json_int(body, "drawCount", 1)
        let pool_mode = json_str(body, "poolMode", "checked_in")
        let ticket_type_id = json_str(body, "ticketTypeId", "")
        let exclude_previous = json_bool(body, "excludePrevious", true)
        let (draw, candidates) = self.store.execute_lottery_draw(
          ev.id,
          prize_name,
          draw_count,
          pool_mode,
          ticket_type_id,
          exclude_previous,
          op_id,
          op_name,
        )
        let draws = self.store.list_lottery_draws(ev.id)
        let out : Map[String, Json] = Map([])
        out["draw"] = draw.to_json()
        out["draws"] = Json::array(draws.map(fn(d) { d.to_json() }))
        out["candidates"] = winners_to_json(candidates)
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }

      // GET /api/public/tickets/:code
      if req.meth == @http.Get && segs.length() == 4 && segs[2] == "tickets" {
        drain_body(body_reader)
        let code = @plugin_kit.url_decode(segs[3])
        let reg = match self.store.get_registration_by_ticket(code) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("未找到对应的电子门票")
        }
        let ev = match self.store.get_event_by_id(reg.event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("关联活动不存在")
        }
        let (ev_json, _) = self.build_event_json(ev)
        let group_regs = self.store.list_group_registrations(ev.id, reg.group_code)
        let fb = self.store.get_feedback_by_registration(reg.id)
        let out : Map[String, Json] = Map([])
        out["registration"] = reg.to_json()
        out["event"] = ev_json
        out["groupRegistrations"] = Json::array(group_regs.map(fn(r) { r.to_json() }))
        out["certificateEligible"] = Json::boolean(
          ev.enable_certificate && reg.checked_in && reg.status == "approved",
        )
        out["feedback"] = match fb {
          Some(f) => f.to_json()
          None => Json::null()
        }
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/public/tickets/:code/cancel
      if req.meth == @http.Post &&
        segs.length() == 5 &&
        segs[2] == "tickets" &&
        segs[4] == "cancel" {
        drain_body(body_reader)
        let code = @plugin_kit.url_decode(segs[3])
        let reg = match self.store.get_registration_by_ticket(code) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("未找到对应的电子门票")
        }
        let (cancelled, promoted) = self.store.cancel_registration(
          reg.event_id,
          reg.id,
          None,
          allow_public_self=true,
        )
        let out : Map[String, Json] = Map([])
        out["registration"] = cancelled.to_json()
        out["promotedCount"] = Json::number(promoted.length().to_double())
        out["promoted"] = Json::array(promoted.map(fn(r) { r.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/public/tickets/:code/feedback (submit satisfaction rating & suggestion)
      if req.meth == @http.Post &&
        segs.length() == 5 &&
        segs[2] == "tickets" &&
        segs[4] == "feedback" {
        let body = read_optional_json_object(body_reader)
        let code = @plugin_kit.url_decode(segs[3])
        let reg = match self.store.get_registration_by_ticket(code) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("未找到对应的电子门票")
        }
        let ev = match self.store.get_event_by_id(reg.event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("关联活动不存在")
        }
        let rating = json_int(body, "rating", 0)
        let comment = json_str(body, "comment", "")
        let fb = self.store.upsert_feedback(ev, reg, rating, comment)
        let summary = self.store.get_feedback_summary(ev.id)
        let out : Map[String, Json] = Map([])
        out["feedback"] = fb.to_json()
        out["summary"] = summary.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // GET /api/public/certificates/:code (electronic attendance certificate for checked-in attendees)
      if req.meth == @http.Get &&
        segs.length() == 4 &&
        segs[2] == "certificates" {
        drain_body(body_reader)
        let code = @plugin_kit.url_decode(segs[3])
        let reg = match self.store.get_registration_by_ticket(code) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("未找到对应的电子门票")
        }
        let ev = match self.store.get_event_by_id(reg.event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("关联活动不存在")
        }
        if !ev.enable_certificate {
          send_err_code(
            conn,
            403,
            "CERTIFICATE_DISABLED",
            "该活动未开启电子参会证书",
          )
          return
        }
        if !reg.checked_in || reg.status != "approved" {
          send_err_code(
            conn,
            403,
            "NOT_CHECKED_IN",
            "仅已完成现场签到的参会人可解锁电子参会证书",
          )
          return
        }
        let (ev_json, _) = self.build_event_json(ev)
        let fb = self.store.get_feedback_by_registration(reg.id)
        let cert_no = make_certificate_number(ev, reg)
        let issuer = if ev.certificate_issuer != "" {
          ev.certificate_issuer
        } else if ev.organizer_name != "" {
          "\{ev.organizer_name} · 活动组委会"
        } else {
          "活动组委会"
        }
        let out : Map[String, Json] = Map([])
        out["certificateNumber"] = Json::string(cert_no)
        out["issuer"] = Json::string(issuer)
        out["registration"] = reg.to_json()
        out["event"] = ev_json
        out["feedback"] = match fb {
          Some(f) => f.to_json()
          None => Json::null()
        }
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      drain_body(body_reader)
      send_err_code(conn, 404, "NOT_FOUND", "公开接口不存在")
      return
    }

    // Authenticated Workbench APIs
    let user = self.authenticate_request(req.headers)

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated search protocol §1.5)
    if req.meth == @http.Get && segs == ["api", "unified-search"] {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => v.trim().to_owned()
        None => query.get("q").unwrap_or("").trim().to_owned()
      }
      let limit = parse_limit_param(query.get("limit"), 10)
      let offset = parse_non_neg_int_param(query.get("cursor").unwrap_or("0"), 0)
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let entries : Array[Json] = []
      let mut has_more = false
      if raw_term != "" {
        let all_hits = self.store.unified_search(user, raw_term, is_en~)
        let total = all_hits.length()
        if offset < total {
          let end_idx = if offset + limit < total {
            offset + limit
          } else {
            total
          }
          for i = offset; i < end_idx; i = i + 1 {
            entries.push(all_hits[i])
          }
          has_more = end_idx < total
        }
      }

      let out : Map[String, Json] = Map([])
      out["entries"] = Json::array(entries)
      out["isPaginated"] = Json::boolean(has_more)
      out["cursor"] = if has_more {
        Json::string((offset + limit).to_string())
      } else {
        Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // GET /api/me
    if req.meth == @http.Get && segs == ["api", "me"] {
      drain_body(body_reader)
      let kpi = self.store.get_global_kpi()
      let out : Map[String, Json] = Map([])
      out["user"] = user.to_json()
      out["kpi"] = kpi.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // GET /api/my-registrations
    if req.meth == @http.Get && segs == ["api", "my-registrations"] {
      drain_body(body_reader)
      let pairs = self.store.list_user_registrations(user.userid)
      let arr : Array[Json] = []
      for pair in pairs {
        let (reg, ev) = pair
        let (ev_json, _) = self.build_event_json(ev)
        let item : Map[String, Json] = Map([])
        item["registration"] = reg.to_json()
        item["event"] = ev_json
        arr.push(Json::object(item))
      }
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(arr)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // POST /api/checkin (global ticket scanner across events)
    if req.meth == @http.Post && segs == ["api", "checkin"] {
      let body = read_optional_json_object(body_reader)
      let code = json_str(body, "ticketCode", "")
      let ev_id_raw = json_str(body, "eventId", "").trim().to_owned()
      let reg_id_raw = json_str(body, "registrationId", "").trim().to_owned()
      let ev_opt : String? = if ev_id_raw != "" { Some(ev_id_raw) } else { None }
      let reg_opt : String? = if reg_id_raw != "" { Some(reg_id_raw) } else { None }
      match self.store.checkin_ticket(ev_opt, code, reg_opt, user) {
        CheckedIn(reg, ev) => {
          let (ev_json, stats) = self.build_event_json(ev)
          let out : Map[String, Json] = Map([])
          out["ok"] = Json::boolean(true)
          out["registration"] = reg.to_json()
          out["event"] = ev_json
          out["stats"] = stats.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(out))
        }
        AlreadyCheckedIn(reg, ev) => {
          let extra : Map[String, Json] = Map([])
          extra["registration"] = reg.to_json()
          extra["event"] = ev.to_json()
          send_err_code(
            conn,
            409,
            "ALREADY_CHECKED_IN",
            "该门票已完成签到核销，请勿重复核销",
            extra=Some(extra),
          )
        }
      }
      return
    }

    // GET /api/events
    if req.meth == @http.Get && segs == ["api", "events"] {
      drain_body(body_reader)
      let evs = self.store.list_events(
        status=query.get("status").unwrap_or(""),
        event_type=query.get("type").unwrap_or(""),
        visibility=query.get("visibility").unwrap_or(""),
        keyword=query.get("q").unwrap_or(""),
      )
      let arr : Array[Json] = []
      for ev in evs {
        let my_reg = self.store.get_user_active_registration(ev.id, user.userid)
        let can_mgr = Store::can_manage_event(user, ev)
        let (ev_json, _) = self.build_event_json(
          ev,
          my_registration=my_reg,
          include_wall_key=can_mgr,
        )
        arr.push(ev_json)
      }
      let kpi = self.store.get_global_kpi()
      let out : Map[String, Json] = Map([])
      out["events"] = Json::array(arr)
      out["kpi"] = kpi.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // POST /api/events
    if req.meth == @http.Post && segs == ["api", "events"] {
      let body = read_optional_json_object(body_reader)
      let created = self.store.create_event(user, parse_save_event_input(body))
      let (ev_json, _) = self.build_event_json(created, include_wall_key=true)
      let out : Map[String, Json] = Map([])
      out["event"] = ev_json
      @plugin_kit.send_json(conn, 201, Json::object(out))
      return
    }

    // /api/events/:id/*
    if segs.length() >= 3 && segs[0] == "api" && segs[1] == "events" {
      let event_id = @plugin_kit.url_decode(segs[2])

      // GET /api/events/:id
      if req.meth == @http.Get && segs.length() == 3 {
        drain_body(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        let can_mgr = Store::can_manage_event(user, ev)
        let my_reg = self.store.get_user_active_registration(ev.id, user.userid)
        let (ev_json, stats) = self.build_event_json(
          ev,
          my_registration=my_reg,
          include_wall_key=can_mgr,
        )
        let regs = self.store.list_registrations(ev.id)
        let feedbacks = self.store.list_feedbacks(ev.id)
        let fb_sum = self.store.get_feedback_summary(ev.id)
        let reminders = self.store.list_reminder_logs(ev.id)
        let draws = self.store.list_lottery_draws(ev.id)
        let out : Map[String, Json] = Map([])
        out["event"] = ev_json
        out["stats"] = stats.to_json()
        out["registrations"] = Json::array(regs.map(fn(r) { r.to_json() }))
        out["feedbackSummary"] = fb_sum.to_json()
        out["feedbacks"] = Json::array(feedbacks.map(fn(f) { f.to_json() }))
        out["reminderLogs"] = Json::array(reminders.map(fn(l) { l.to_json() }))
        out["lotteryDraws"] = Json::array(draws.map(fn(d) { d.to_json() }))
        out["canManage"] = Json::boolean(can_mgr)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // PUT /api/events/:id
      if req.meth == @http.Put && segs.length() == 3 {
        let body = read_optional_json_object(body_reader)
        let (updated, promoted) = self.store.update_event(
          event_id,
          user,
          parse_save_event_input(body),
        )
        let my_reg = self.store.get_user_active_registration(updated.id, user.userid)
        let (ev_json, _) = self.build_event_json(
          updated,
          my_registration=my_reg,
          include_wall_key=true,
        )
        let out : Map[String, Json] = Map([])
        out["event"] = ev_json
        out["promotedCount"] = Json::number(promoted.length().to_double())
        out["promoted"] = Json::array(promoted.map(fn(r) { r.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // DELETE /api/events/:id
      if req.meth == @http.Delete && segs.length() == 3 {
        drain_body(body_reader)
        self.store.delete_event(event_id, user)
        let out : Map[String, Json] = Map([])
        out["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/events/:id/register (internal member + optional companions)
      if req.meth == @http.Post && segs.length() == 4 && segs[3] == "register" {
        let body = read_optional_json_object(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        let input = parse_register_input(
          body,
          default_name=user.nickname,
          default_email=user.email,
        )
        let (regs, group_code) = self.store.register_batch(
          ev,
          "internal",
          user.userid,
          input,
        )
        let (ev_json, _) = self.build_event_json(
          ev,
          my_registration=Some(regs[0]),
          include_wall_key=Store::can_manage_event(user, ev),
        )
        let out : Map[String, Json] = Map([])
        out["registration"] = regs[0].to_json()
        out["registrations"] = Json::array(regs.map(fn(r) { r.to_json() }))
        out["groupCode"] = Json::string(group_code)
        out["event"] = ev_json
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }

      // POST /api/events/:id/cancel-my-registration
      if req.meth == @http.Post &&
        segs.length() == 4 &&
        segs[3] == "cancel-my-registration" {
        drain_body(body_reader)
        let my_reg = match self.store.get_user_active_registration(event_id, user.userid) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("您当前未报名该活动")
        }
        let (cancelled, promoted) = self.store.cancel_registration(
          event_id,
          my_reg.id,
          Some(user),
        )
        let out : Map[String, Json] = Map([])
        out["registration"] = cancelled.to_json()
        out["promotedCount"] = Json::number(promoted.length().to_double())
        out["promoted"] = Json::array(promoted.map(fn(r) { r.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // GET /api/events/:id/registrations
      if req.meth == @http.Get && segs.length() == 4 && segs[3] == "registrations" {
        drain_body(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        let regs = self.store.list_registrations(
          ev.id,
          status=query.get("status").unwrap_or(""),
          checked_in=query.get("checkedIn").unwrap_or(""),
          ticket_type_id=query.get("ticketTypeId").unwrap_or(""),
          keyword=query.get("q").unwrap_or(""),
        )
        let stats = self.store.get_event_stats(ev.id, ev.capacity)
        let fb_sum = self.store.get_feedback_summary(ev.id)
        let draws = self.store.list_lottery_draws(ev.id)
        let out : Map[String, Json] = Map([])
        out["registrations"] = Json::array(regs.map(fn(r) { r.to_json() }))
        out["stats"] = stats.to_json()
        out["feedbackSummary"] = fb_sum.to_json()
        out["lotteryDraws"] = Json::array(draws.map(fn(d) { d.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/events/:id/checkin
      if req.meth == @http.Post && segs.length() == 4 && segs[3] == "checkin" {
        let body = read_optional_json_object(body_reader)
        let code = json_str(body, "ticketCode", "")
        let reg_id_raw = json_str(body, "registrationId", "").trim().to_owned()
        let reg_opt : String? = if reg_id_raw != "" { Some(reg_id_raw) } else { None }
        match self.store.checkin_ticket(Some(event_id), code, reg_opt, user) {
          CheckedIn(reg, ev) => {
            let (ev_json, stats) = self.build_event_json(ev)
            let out : Map[String, Json] = Map([])
            out["ok"] = Json::boolean(true)
            out["registration"] = reg.to_json()
            out["event"] = ev_json
            out["stats"] = stats.to_json()
            @plugin_kit.send_json(conn, 200, Json::object(out))
          }
          AlreadyCheckedIn(reg, ev) => {
            let extra : Map[String, Json] = Map([])
            extra["registration"] = reg.to_json()
            extra["event"] = ev.to_json()
            send_err_code(
              conn,
              409,
              "ALREADY_CHECKED_IN",
              "该门票已完成签到核销，请勿重复核销",
              extra=Some(extra),
            )
          }
        }
        return
      }

      // POST /api/events/:id/send-reminder (manual trigger pre-event reminder with graceful fallback)
      if req.meth == @http.Post && segs.length() == 4 && segs[3] == "send-reminder" {
        let body = read_optional_json_object(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        if !Store::can_manage_event(user, ev) {
          raise @plugin_kit.Forbidden("无权发送活动提醒")
        }
        let custom_note = json_str(body, "customNote", "")
        let log = self.send_event_reminder(
          ev,
          trigger_type="manual",
          operator_token=Some(user.token),
          triggered_by_name=user.nickname,
          custom_note~,
        )
        let logs = self.store.list_reminder_logs(ev.id)
        let out : Map[String, Json] = Map([])
        out["log"] = log.to_json()
        out["logs"] = Json::array(logs.map(fn(l) { l.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // GET /api/events/:id/reminders
      if req.meth == @http.Get && segs.length() == 4 && segs[3] == "reminders" {
        drain_body(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        let logs = self.store.list_reminder_logs(ev.id)
        let out : Map[String, Json] = Map([])
        out["logs"] = Json::array(logs.map(fn(l) { l.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // GET /api/events/:id/feedbacks
      if req.meth == @http.Get && segs.length() == 4 && segs[3] == "feedbacks" {
        drain_body(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        let summary = self.store.get_feedback_summary(ev.id)
        let feedbacks = self.store.list_feedbacks(ev.id)
        let out : Map[String, Json] = Map([])
        out["summary"] = summary.to_json()
        out["feedbacks"] = Json::array(feedbacks.map(fn(f) { f.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // GET /api/events/:id/lottery
      if req.meth == @http.Get && segs.length() == 4 && segs[3] == "lottery" {
        drain_body(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        let draws = self.store.list_lottery_draws(ev.id)
        let checked_pool = self.store.list_lottery_candidates(ev.id, "checked_in", "", true)
        let approved_pool = self.store.list_lottery_candidates(ev.id, "approved", "", true)
        let out : Map[String, Json] = Map([])
        out["draws"] = Json::array(draws.map(fn(d) { d.to_json() }))
        let elig : Map[String, Json] = Map([])
        elig["checkedIn"] = Json::number(checked_pool.length().to_double())
        elig["approved"] = Json::number(approved_pool.length().to_double())
        out["eligible"] = Json::object(elig)
        out["candidates"] = winners_to_json(checked_pool)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/events/:id/lottery/draw
      if req.meth == @http.Post &&
        segs.length() == 5 &&
        segs[3] == "lottery" &&
        segs[4] == "draw" {
        let body = read_optional_json_object(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        if !Store::can_manage_event(user, ev) {
          raise @plugin_kit.Forbidden("无权执行现场抽奖")
        }
        let prize_name = json_str(body, "prizeName", "")
        let draw_count = json_int(body, "drawCount", 1)
        let pool_mode = json_str(body, "poolMode", "checked_in")
        let ticket_type_id = json_str(body, "ticketTypeId", "")
        let exclude_previous = json_bool(body, "excludePrevious", true)
        let (draw, candidates) = self.store.execute_lottery_draw(
          ev.id,
          prize_name,
          draw_count,
          pool_mode,
          ticket_type_id,
          exclude_previous,
          user.userid,
          user.nickname,
        )
        let draws = self.store.list_lottery_draws(ev.id)
        let out : Map[String, Json] = Map([])
        out["draw"] = draw.to_json()
        out["draws"] = Json::array(draws.map(fn(d) { d.to_json() }))
        out["candidates"] = winners_to_json(candidates)
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }

      // GET /api/events/:id/lottery/export.csv
      if req.meth == @http.Get &&
        segs.length() == 5 &&
        segs[3] == "lottery" &&
        segs[4] == "export.csv" {
        drain_body(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        let csv_body = self.store.export_lottery_csv(ev)
        let payload = @utf8.encode("\u{FEFF}\{csv_body}")
        let filename = @plugin_kit.sanitize_filename(
          "\{ev.slug}-lottery-winners.csv",
          fallback="lottery-winners.csv",
        )
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra["Content-Disposition"] = @plugin_kit.content_disposition_header(
          "attachment",
          filename,
        )
        extra["Cache-Control"] = "no-store"
        @plugin_kit.send_bytes(
          conn,
          200,
          payload,
          content_type="text/csv; charset=utf-8",
          extra_headers=extra,
        )
        return
      }

      // DELETE /api/events/:id/lottery/:drawId
      if req.meth == @http.Delete && segs.length() == 5 && segs[3] == "lottery" {
        drain_body(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        if !Store::can_manage_event(user, ev) {
          raise @plugin_kit.Forbidden("无权删除抽奖记录")
        }
        let draw_id = @plugin_kit.url_decode(segs[4])
        self.store.delete_lottery_draw(ev.id, draw_id)
        let draws = self.store.list_lottery_draws(ev.id)
        let out : Map[String, Json] = Map([])
        out["ok"] = Json::boolean(true)
        out["draws"] = Json::array(draws.map(fn(d) { d.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // GET /api/events/:id/export.csv
      if req.meth == @http.Get && segs.length() == 4 && segs[3] == "export.csv" {
        drain_body(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        let csv_body = self.store.export_event_csv(ev)
        let bom_csv = "\u{FEFF}\{csv_body}"
        let payload = @utf8.encode(bom_csv)
        let filename = @plugin_kit.sanitize_filename(
          "\{ev.slug}-checkin.csv",
          fallback="event-checkin.csv",
        )
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra["Content-Disposition"] = @plugin_kit.content_disposition_header(
          "attachment",
          filename,
        )
        extra["Cache-Control"] = "no-store"
        @plugin_kit.send_bytes(
          conn,
          200,
          payload,
          content_type="text/csv; charset=utf-8",
          extra_headers=extra,
        )
        return
      }

      // GET /api/events/:id/export.xls (Excel-compatible SpreadsheetML workbook)
      if req.meth == @http.Get && segs.length() == 4 && segs[3] == "export.xls" {
        drain_body(body_reader)
        let ev = match self.store.get_event_by_id(event_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("活动不存在")
        }
        let xls_body = self.store.export_event_xls(ev)
        let payload = @utf8.encode(xls_body)
        let filename = @plugin_kit.sanitize_filename(
          "\{ev.slug}-checkin.xls",
          fallback="event-checkin.xls",
        )
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra["Content-Disposition"] = @plugin_kit.content_disposition_header(
          "attachment",
          filename,
        )
        extra["Cache-Control"] = "no-store"
        @plugin_kit.send_bytes(
          conn,
          200,
          payload,
          content_type="application/vnd.ms-excel; charset=utf-8",
          extra_headers=extra,
        )
        return
      }

      // POST /api/events/:id/registrations/:regId/(approve|reject|cancel|undo-checkin)
      if req.meth == @http.Post &&
        segs.length() == 6 &&
        segs[3] == "registrations" {
        drain_body(body_reader)
        let reg_id = @plugin_kit.url_decode(segs[4])
        let action = segs[5]
        if action == "approve" {
          let updated = self.store.approve_registration(event_id, reg_id, user)
          let out : Map[String, Json] = Map([])
          out["registration"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(out))
          return
        }
        if action == "reject" {
          let (updated, promoted) = self.store.reject_registration(
            event_id,
            reg_id,
            user,
          )
          let out : Map[String, Json] = Map([])
          out["registration"] = updated.to_json()
          out["promotedCount"] = Json::number(promoted.length().to_double())
          out["promoted"] = Json::array(promoted.map(fn(r) { r.to_json() }))
          @plugin_kit.send_json(conn, 200, Json::object(out))
          return
        }
        if action == "cancel" {
          let (updated, promoted) = self.store.cancel_registration(
            event_id,
            reg_id,
            Some(user),
          )
          let out : Map[String, Json] = Map([])
          out["registration"] = updated.to_json()
          out["promotedCount"] = Json::number(promoted.length().to_double())
          out["promoted"] = Json::array(promoted.map(fn(r) { r.to_json() }))
          @plugin_kit.send_json(conn, 200, Json::object(out))
          return
        }
        if action == "undo-checkin" {
          let updated = self.store.undo_checkin(event_id, reg_id, user)
          let out : Map[String, Json] = Map([])
          out["registration"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(out))
          return
        }
      }
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "接口不存在")
  } catch {
    err => send_err(conn, @plugin_kit.to_api_fail(err))
  }
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    _ => ()
  }
}
