///|
/// Shared application state and HTTP router for the Visitors MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut dir_synced_at : Int64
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
  {
    config,
    store,
    auth,
    service_tokens,
    user_cache: Map([]),
    auth_hook: None,
    notify_hook: None,
    badge_hook: None,
    dir_synced_at: 0L,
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
  extra~ : Map[String, Json] = Map([]),
) -> Unit {
  let obj : Map[String, Json] = Map([])
  for k, v in extra {
    obj[k] = v
  }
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
          Some(u) => {
            if u.is_admin {
              self.store.record_known_admin(u.userid) catch { _ => () }
            }
            self.store.record_known_host(u.userid, u.nickname) catch { _ => () }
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
  let resolved_nick = if nick == "" { "用户#\{u.userid}" } else { nick }
  let is_reception = u.is_admin ||
    self.config.reception_user_ids.contains(u.userid)
  if u.is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  self.store.record_known_host(u.userid, resolved_nick) catch { _ => () }
  self.user_cache[u.userid] = {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
  }
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin: u.is_admin,
    is_reception,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/visitors/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/visitors/api/") {
    return pathname[14:].to_owned()
  }
  pathname
}

///|
fn can_view_visit(user : AuthUser, v : VisitRecord) -> Bool {
  user.is_admin ||
  user.is_reception ||
  v.host_userid == user.userid ||
  v.created_by == user.userid
}

///|
fn can_manage_visit(user : AuthUser, v : VisitRecord) -> Bool {
  user.is_admin || v.host_userid == user.userid || v.created_by == user.userid
}

///|
fn can_approve_visit(user : AuthUser, v : VisitRecord) -> Bool {
  user.is_admin || v.host_userid == user.userid
}

///|
fn can_checkin_visit(user : AuthUser, v : VisitRecord) -> Bool {
  user.is_admin || user.is_reception || v.host_userid == user.userid
}

///|
async fn AppState::enforce_blacklist(
  self : AppState,
  stage : String,
  visitor_name : String,
  visitor_phone : String,
  visitor_company : String,
  visitor_id_no : String,
  operator_name : String,
) -> BlacklistRule? {
  match
    self.store.check_blacklist(
      visitor_name, visitor_phone, visitor_company, visitor_id_no,
    ) {
    None => None
    Some(rule) => {
      let log_id = generate_entity_id("bll")
      let now = @plugin_kit.now_iso()
      self.store.record_blacklist_hit({
        id: log_id,
        rule_id: rule.id,
        match_type: rule.match_type,
        match_value: rule.match_value,
        stage,
        visitor_name,
        visitor_phone,
        visitor_company,
        visitor_id_no,
        operator_name,
        reason: rule.reason,
        created_at: now,
      })
      Some(rule)
    }
  }
}

///|
/// Check primary visitor AND every group companion against active blacklist rules.
/// Returns Some((matched_rule, matched_person_name)) if any member hits the blacklist.
async fn AppState::enforce_group_blacklist(
  self : AppState,
  stage : String,
  visitor_name : String,
  visitor_phone : String,
  visitor_company : String,
  visitor_id_no : String,
  companions : Array[CompanionInput],
  operator_name : String,
) -> (BlacklistRule, String)? {
  match
    self.enforce_blacklist(
      stage, visitor_name, visitor_phone, visitor_company, visitor_id_no, operator_name,
    ) {
    Some(rule) => return Some((rule, visitor_name))
    None => ()
  }
  for c in companions {
    match
      self.enforce_blacklist(
        stage, c.name, c.phone, visitor_company, c.id_no, operator_name,
      ) {
      Some(rule) => return Some((rule, "随行人员「\{c.name}」"))
      None => ()
    }
  }
  None
}

///|
fn Store::check_group_blacklist_readonly(
  self : Store,
  v : VisitRecord,
) -> (BlacklistRule, String)? raise @plugin_kit.ApiFail {
  match
    self.check_blacklist(
      v.visitor_name, v.visitor_phone, v.visitor_company, v.visitor_id_no,
    ) {
    Some(rule) => return Some((rule, v.visitor_name))
    None => ()
  }
  for c in v.companions {
    match self.check_blacklist(c.name, c.phone, v.visitor_company, c.id_no) {
      Some(rule) => return Some((rule, "随行人员「\{c.name}」"))
      None => ()
    }
  }
  None
}

///|
/// Validate parking spot availability before creating/updating a visit.
fn Store::validate_parking_spot_for_visit(
  self : Store,
  spot_id : String,
  visit_id : String,
) -> ParkingSpot raise @plugin_kit.ApiFail {
  let spot = match self.get_parking_spot(spot_id) {
    None => raise @plugin_kit.NotFound("指定的临时车位不存在")
    Some(s) => s
  }
  if spot.status == "disabled" {
    raise @plugin_kit.BadRequest(
      "PARKING_SPOT_DISABLED",
      "车位「\{spot.code}」当前已停用",
    )
  }
  if spot.status == "occupied" &&
    spot.current_visit_id != "" &&
    spot.current_visit_id != visit_id {
    raise @plugin_kit.Conflict(
      "PARKING_SPOT_CONFLICT",
      "临时车位「\{spot.code}」已被访客「\{spot.current_visitor_name}」占用，请选择其他空余车位",
    )
  }
  spot
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever(
    (req, body, conn) => {
      self.handle_request(req, body, conn) catch {
        e => {
          let fail = @plugin_kit.to_api_fail(e)
          send_err(conn, fail) catch { _ => () }
        }
      }
    },
    allow_failure=true,
  ) catch {
    _ => ()
  }
}

///|
async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_path)
  let is_api = api_path == "/api" || api_path.has_prefix("/api/")
  if !is_api {
    drain_body(body)
    let is_head = req.meth == @http.Head
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/visitors",
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)
  if segs.length() < 2 {
    drain_body(body)
    send_err(conn, @plugin_kit.NotFound("接口不存在"))
    return
  }

  // 1. Public health check
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["version"] = Json::string(self.config.version)
    obj["app"] = Json::string("visitors")
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // 2. Public unauthenticated endpoints: /api/public/*
  if segs[1] == "public" {
    self.handle_public_routes(segs, req.meth, body, conn)
    return
  }

  // 3. Authenticated endpoints
  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body)
      send_err(conn, e)
      return
    }
  }

  match (segs.length(), segs[1], req.meth) {
    // GET /api/me
    (2, "me", @http.Get) => {
      drain_body(body)
      let now_ts = @plugin_kit.now_ms()
      if self.auth_hook is None && now_ts - self.dir_synced_at > 300_000L {
        self.dir_synced_at = now_ts
        self.sync_directory_from_token(user.token)
      }
      let settings = self.store.get_settings()
      let scope_uid = if user.is_admin || user.is_reception {
        0
      } else {
        user.userid
      }
      let stats = self.store.get_stats(only_userid=scope_uid)
      let hosts = self.store.list_known_hosts()
      let obj : Map[String, Json] = Map([])
      obj["user"] = user.to_json()
      obj["settings"] = settings.to_json()
      obj["stats"] = stats.to_json()
      obj["hosts"] = Json::array(hosts.map(h => h.to_json()))
      obj["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/stats
    (2, "stats", @http.Get) => {
      drain_body(body)
      let scope_uid = if user.is_admin || user.is_reception {
        0
      } else {
        user.userid
      }
      let stats = self.store.get_stats(only_userid=scope_uid)
      let obj : Map[String, Json] = Map([])
      obj["stats"] = stats.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/analytics?days=14
    (2, "analytics", @http.Get) => {
      drain_body(body)
      let days = match query.get("days") {
        Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 14 }
        None => 14
      }
      let scope_uid = if user.is_admin || user.is_reception {
        0
      } else {
        user.userid
      }
      let report = self.store.get_analytics(days~, only_userid=scope_uid)
      let obj : Map[String, Json] = Map([])
      obj["analytics"] = report.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/overstays
    (2, "overstays", @http.Get) => {
      drain_body(body)
      let settings = self.store.get_settings()
      let now_ms = @plugin_kit.now_ms()
      let scope_uid = if user.is_admin || user.is_reception {
        0
      } else {
        user.userid
      }
      let in_house = self.store.list_visits(
        status="checked_in",
        only_userid=scope_uid,
      )
      let overstays : Array[VisitRecord] = []
      for v in in_house {
        if compute_overstay_info(v, settings, now_ms).is_overstay {
          overstays.push(v)
        }
      }
      let obj : Map[String, Json] = Map([])
      obj["visits"] = Json::array(
        overstays.map(v => v.to_json(include_signature=false, settings~)),
      )
      obj["count"] = Json::number(overstays.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/overstays/check
    (3, "overstays", @http.Post) if segs[2] == "check" => {
      drain_body(body)
      if !user.is_admin && !user.is_reception {
        send_err(
          conn,
          @plugin_kit.Forbidden("仅管理员或前台核验员可手动触发超时未签出检查"),
        )
        return
      }
      let settings = self.store.get_settings()
      let (visits, alerted_count, skipped_count) = self.scan_and_notify_overstays(
        operator_token=Some(user.token),
      )
      let obj : Map[String, Json] = Map([])
      obj["overstayCount"] = Json::number(visits.length().to_double())
      obj["alertedCount"] = Json::number(alerted_count.to_double())
      obj["skippedCount"] = Json::number(skipped_count.to_double())
      obj["visits"] = Json::array(
        visits.map(v => v.to_json(include_signature=false, settings~)),
      )
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/parking
    (2, "parking", @http.Get) => {
      drain_body(body)
      let spots = self.store.list_parking_spots()
      let mut occupied : Int32 = 0
      let mut available : Int32 = 0
      let mut disabled : Int32 = 0
      for s in spots {
        if s.status == "occupied" {
          occupied += 1
        } else if s.status == "disabled" {
          disabled += 1
        } else {
          available += 1
        }
      }
      let summary : Map[String, Json] = Map([])
      summary["total"] = Json::number(spots.length().to_double())
      summary["occupied"] = Json::number(occupied.to_double())
      summary["available"] = Json::number(available.to_double())
      summary["disabled"] = Json::number(disabled.to_double())
      let obj : Map[String, Json] = Map([])
      obj["spots"] = Json::array(spots.map(s => s.to_json()))
      obj["summary"] = Json::object(summary)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/parking
    (2, "parking", @http.Post) => {
      if !user.is_admin && !user.is_reception {
        drain_body(body)
        send_err(conn, @plugin_kit.Forbidden("仅管理员或前台核验员可新增访客车位"))
        return
      }
      let payload = read_optional_json_object(body)
      let zone = {
        let z = json_str(payload, "zone", "B1").trim().to_owned()
        if z == "" { "B1" } else { z }
      }
      let code = json_str(payload, "code", "").trim().to_owned()
      let label = json_str(payload, "label", "").trim().to_owned()
      if code == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_CODE", "请填写车位编号"))
        return
      }
      let now = @plugin_kit.now_iso()
      let spot : ParkingSpot = {
        id: generate_entity_id("pk"),
        zone,
        code,
        label,
        status: "available",
        current_visit_id: "",
        current_plate: "",
        current_visitor_name: "",
        assigned_at: None,
        updated_at: now,
      }
      self.store.create_parking_spot(spot)
      let obj : Map[String, Json] = Map([])
      obj["spot"] = spot.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // PATCH /api/parking/:id
    (3, "parking", @http.Patch) => {
      if !user.is_admin && !user.is_reception {
        drain_body(body)
        send_err(conn, @plugin_kit.Forbidden("仅管理员或前台核验员可管理临时车位"))
        return
      }
      let payload = read_optional_json_object(body)
      let spot_id = segs[2]
      let action = json_str(payload, "action", "").trim().to_owned()
      if action == "release" {
        match self.store.release_parking_spot(spot_id) {
          None => send_err(conn, @plugin_kit.NotFound("车位不存在"))
          Some(spot) => {
            let obj : Map[String, Json] = Map([])
            obj["spot"] = spot.to_json()
            @plugin_kit.send_json(conn, 200, Json::object(obj))
          }
        }
        return
      }
      match self.store.get_parking_spot(spot_id) {
        None => send_err(conn, @plugin_kit.NotFound("车位不存在"))
        Some(existing) => {
          let next_status = json_str(payload, "status", existing.status)
            .trim()
            .to_owned()
          let next_label = json_str(payload, "label", existing.label)
            .trim()
            .to_owned()
          match self.store.update_parking_spot(spot_id, next_status, next_label) {
            None => send_err(conn, @plugin_kit.NotFound("车位不存在"))
            Some(updated) => {
              let obj : Map[String, Json] = Map([])
              obj["spot"] = updated.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(obj))
            }
          }
        }
      }
    }

    // DELETE /api/parking/:id
    (3, "parking", @http.Delete) => {
      drain_body(body)
      if !user.is_admin {
        send_err(conn, @plugin_kit.Forbidden("仅管理员可删除访客车位"))
        return
      }
      let deleted = self.store.delete_parking_spot(segs[2])
      if !deleted {
        send_err(conn, @plugin_kit.NotFound("车位不存在"))
        return
      }
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/visits
    (2, "visits", @http.Get) => {
      drain_body(body)
      let settings = self.store.get_settings()
      let status = query.get("status").unwrap_or("")
      let source = query.get("source").unwrap_or("")
      let keyword = query.get("keyword").unwrap_or("")
      let date_from = query.get("dateFrom").unwrap_or("")
      let date_to = query.get("dateTo").unwrap_or("")
      let only_overstay = query.get("overstay").unwrap_or("") == "true"
      let mine = query.get("mine").unwrap_or("") == "true"
      let only_uid = if mine || (!user.is_admin && !user.is_reception) {
        user.userid
      } else {
        0
      }
      let raw_visits = self.store.list_visits(
        status~,
        source~,
        keyword~,
        date_from~,
        date_to~,
        only_userid=only_uid,
      )
      let now_ms = @plugin_kit.now_ms()
      let visits = if only_overstay {
        raw_visits.filter(v =>
          compute_overstay_info(v, settings, now_ms).is_overstay,
        )
      } else {
        raw_visits
      }
      let stats = self.store.get_stats(
        only_userid=if user.is_admin || user.is_reception {
          0
        } else {
          user.userid
        },
      )
      let obj : Map[String, Json] = Map([])
      obj["visits"] = Json::array(
        visits.map(v => v.to_json(include_signature=false, settings~)),
      )
      obj["stats"] = stats.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/visits (Employee invitation, supports group companions + parking spot)
    (2, "visits", @http.Post) => {
      let payload = read_optional_json_object(body)
      let visitor_name = json_str(payload, "visitorName", "").trim().to_owned()
      let visitor_phone = json_str(payload, "visitorPhone", "").trim().to_owned()
      let visitor_company = json_str(payload, "visitorCompany", "").trim().to_owned()
      let visitor_id_no = json_str(payload, "visitorIdNo", "").trim().to_owned()
      let purpose = json_str(payload, "purpose", "").trim().to_owned()
      let expected_at = json_str(payload, "expectedAt", "").trim().to_owned()
      let expected_end_at = json_str(payload, "expectedEndAt", "").trim().to_owned()
      let comp_inputs = parse_companions_input(payload)
      let req_count = json_int(payload, "companionCount", 1)
      let min_group = 1 + comp_inputs.length()
      let companion_count = {
        let base = if req_count > min_group { req_count } else { min_group }
        if base < 1 { 1 } else if base > 99 { 99 } else { base }
      }
      let plate_number = json_str(payload, "plateNumber", "").trim().to_owned()
      let parking_spot_id = json_str(payload, "parkingSpotId", "")
        .trim()
        .to_owned()
      let belongings = json_str(payload, "belongings", "").trim().to_owned()
      let settings = self.store.get_settings()
      let reception_location = {
        let loc = json_str(payload, "receptionLocation", "").trim().to_owned()
        if loc == "" { settings.default_location } else { loc }
      }
      let require_nda = json_bool(
        payload,
        "requireNda",
        settings.default_require_nda,
      )
      let notes = json_str(payload, "notes", "").trim().to_owned()
      let save_as_frequent = json_bool(payload, "saveAsFrequent", false)

      if visitor_name == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_NAME", "请填写访客姓名"))
        return
      }
      if visitor_phone == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_PHONE", "请填写访客手机号"))
        return
      }
      if expected_at == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_TIME", "请选择预计到访时间"))
        return
      }

      // Blacklist enforcement across primary visitor + ALL companions (Stage 1: invite)
      match
        self.enforce_group_blacklist(
          "invite",
          visitor_name,
          visitor_phone,
          visitor_company,
          visitor_id_no,
          comp_inputs,
          user.nickname,
        ) {
        Some((rule, who)) => {
          let extra : Map[String, Json] = Map([])
          extra["ruleId"] = Json::string(rule.id)
          extra["matchType"] = Json::string(rule.match_type)
          extra["reason"] = Json::string(rule.reason)
          extra["matchedMember"] = Json::string(who)
          send_err_code(
            conn,
            403,
            "BLACKLIST_BLOCKED",
            "\{who}命中黑名单规则（\{rule.reason}），已拦截本次邀约",
            extra~,
          )
          return
        }
        None => ()
      }

      let id = generate_entity_id("vis")
      let mut resolved_spot_id = ""
      let mut resolved_spot_code = ""
      if parking_spot_id != "" {
        let spot = self.store.validate_parking_spot_for_visit(
          parking_spot_id, id,
        )
        resolved_spot_id = spot.id
        resolved_spot_code = spot.code
      }

      let raw_host_uid = json_int(payload, "hostUserid", 0)
      let host_userid = if raw_host_uid > 0 { raw_host_uid } else { user.userid }
      let raw_host_name = json_str(payload, "hostName", "").trim().to_owned()
      let host_name = if raw_host_name != "" {
        raw_host_name
      } else if host_userid == user.userid {
        user.nickname
      } else {
        "成员#\{host_userid}"
      }
      let host_dept = json_str(payload, "hostDept", "").trim().to_owned()
      self.store.record_known_host(host_userid, host_name, dept=host_dept) catch {
        _ => ()
      }

      let now = @plugin_kit.now_iso()
      let pass_token = generate_pass_token()
      let pass_code = generate_pass_code()
      let companions : Array[VisitCompanion] = []
      for ci in comp_inputs {
        companions.push({
          id: generate_entity_id("cmp"),
          visit_id: id,
          name: ci.name,
          phone: ci.phone,
          id_no: ci.id_no,
          status: "expected",
          checked_in_at: None,
          checked_out_at: None,
          created_at: now,
        })
      }
      let visit : VisitRecord = {
        id,
        pass_token,
        pass_code,
        source: "invite",
        status: "approved",
        visitor_name,
        visitor_phone,
        visitor_company,
        visitor_id_no,
        purpose,
        expected_at,
        expected_end_at,
        companion_count,
        companions,
        plate_number,
        parking_spot_id: resolved_spot_id,
        parking_spot_code: resolved_spot_code,
        belongings,
        reception_location,
        host_userid,
        host_name,
        host_dept,
        created_by: user.userid,
        created_by_name: user.nickname,
        approved_by: Some(user.userid),
        approved_by_name: user.nickname,
        approved_at: Some(now),
        reject_reason: "",
        require_nda,
        nda_signed: false,
        nda_signed_at: None,
        nda_signer_name: "",
        nda_signature_data: "",
        nda_version: settings.nda_version,
        checked_in_at: None,
        checked_in_by: None,
        checked_in_by_name: "",
        checked_out_at: None,
        checked_out_by: None,
        checked_out_by_name: "",
        arrival_notified: false,
        arrival_notified_at: None,
        arrival_notify_status: "",
        overstay_alerted_at: None,
        overstay_alert_count: 0,
        notes,
        created_at: now,
        updated_at: now,
      }
      self.store.insert_visit(visit)
      if resolved_spot_id != "" {
        let _ = self.store.assign_parking_spot(
          resolved_spot_id, id, plate_number, visitor_name,
        )
      }

      if save_as_frequent {
        let fv_id = generate_entity_id("fv")
        let _ = self.store.upsert_frequent_visitor({
          id: fv_id,
          owner_userid: user.userid,
          is_shared: true,
          visitor_name,
          visitor_phone,
          visitor_company,
          visitor_id_no,
          plate_number,
          default_purpose: purpose,
          visit_count: 1,
          last_visit_at: Some(now),
          notes,
          created_at: now,
          updated_at: now,
        }) catch {
          _ =>
            {
              id: fv_id,
              owner_userid: user.userid,
              is_shared: true,
              visitor_name,
              visitor_phone,
              visitor_company,
              visitor_id_no,
              plate_number,
              default_purpose: purpose,
              visit_count: 1,
              last_visit_at: Some(now),
              notes,
              created_at: now,
              updated_at: now,
            }
        }
      }

      let obj : Map[String, Json] = Map([])
      obj["visit"] = visit.to_json(include_signature=true, settings~)
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/visits/:id
    (3, "visits", @http.Get) => {
      drain_body(body)
      let id = segs[2]
      match self.store.get_visit(id) {
        None => send_err(conn, @plugin_kit.NotFound("访客记录不存在"))
        Some(v) => {
          if !can_view_visit(user, v) {
            send_err(conn, @plugin_kit.Forbidden("无权查看该访客记录"))
            return
          }
          let settings = self.store.get_settings()
          let obj : Map[String, Json] = Map([])
          obj["visit"] = v.to_json(include_signature=true, settings~)
          obj["ndaTitle"] = Json::string(settings.nda_title)
          obj["ndaContent"] = Json::string(settings.nda_content)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }
      }
    }

    // PUT /api/visits/:id
    (3, "visits", @http.Put) => {
      let id = segs[2]
      let payload = read_optional_json_object(body)
      match self.store.get_visit(id) {
        None => send_err(conn, @plugin_kit.NotFound("访客记录不存在"))
        Some(existing) => {
          if !can_manage_visit(user, existing) {
            send_err(conn, @plugin_kit.Forbidden("无权编辑该访客记录"))
            return
          }
          if existing.status == "checked_out" {
            send_err(
              conn,
              @plugin_kit.BadRequest("ALREADY_CHECKED_OUT", "已签离的记录不支持修改"),
            )
            return
          }
          let visitor_name = {
            let s = json_str(payload, "visitorName", existing.visitor_name)
              .trim()
              .to_owned()
            if s == "" { existing.visitor_name } else { s }
          }
          let visitor_phone = {
            let s = json_str(payload, "visitorPhone", existing.visitor_phone)
              .trim()
              .to_owned()
            if s == "" { existing.visitor_phone } else { s }
          }
          let visitor_company = json_str(
            payload,
            "visitorCompany",
            existing.visitor_company,
          )
            .trim()
            .to_owned()
          let visitor_id_no = json_str(
            payload,
            "visitorIdNo",
            existing.visitor_id_no,
          )
            .trim()
            .to_owned()

          let has_companions_field = payload.contains("companions")
          let comp_inputs : Array[CompanionInput] = if has_companions_field {
            parse_companions_input(payload)
          } else {
            existing.companions.map(c =>
              { name: c.name, phone: c.phone, id_no: c.id_no },
            )
          }

          match
            self.enforce_group_blacklist(
              "invite",
              visitor_name,
              visitor_phone,
              visitor_company,
              visitor_id_no,
              comp_inputs,
              user.nickname,
            ) {
            Some((rule, who)) => {
              let extra : Map[String, Json] = Map([])
              extra["ruleId"] = Json::string(rule.id)
              extra["reason"] = Json::string(rule.reason)
              extra["matchedMember"] = Json::string(who)
              send_err_code(
                conn,
                403,
                "BLACKLIST_BLOCKED",
                "\{who}命中黑名单规则（\{rule.reason}），无法保存",
                extra~,
              )
              return
            }
            None => ()
          }

          let plate_number = json_str(
            payload,
            "plateNumber",
            existing.plate_number,
          )
            .trim()
            .to_owned()

          // Parking spot change handling
          let has_spot_field = payload.contains("parkingSpotId")
          let mut next_spot_id = existing.parking_spot_id
          let mut next_spot_code = existing.parking_spot_code
          if has_spot_field {
            let req_spot_id = json_str(payload, "parkingSpotId", "")
              .trim()
              .to_owned()
            if req_spot_id == "" {
              self.store.release_parking_for_visit(id)
              next_spot_id = ""
              next_spot_code = ""
            } else {
              let spot = self.store.assign_parking_spot(
                req_spot_id, id, plate_number, visitor_name,
              )
              next_spot_id = spot.id
              next_spot_code = spot.code
            }
          } else if next_spot_id != "" {
            let _ = self.store.assign_parking_spot(
              next_spot_id, id, plate_number, visitor_name,
            ) catch {
              _ =>
                {
                  id: next_spot_id,
                  zone: "",
                  code: next_spot_code,
                  label: "",
                  status: "occupied",
                  current_visit_id: id,
                  current_plate: plate_number,
                  current_visitor_name: visitor_name,
                  assigned_at: None,
                  updated_at: @plugin_kit.now_iso(),
                }
            }
          }

          let now = @plugin_kit.now_iso()
          let next_companions : Array[VisitCompanion] = if has_companions_field {
            let built : Array[VisitCompanion] = []
            for ci in comp_inputs {
              built.push({
                id: generate_entity_id("cmp"),
                visit_id: id,
                name: ci.name,
                phone: ci.phone,
                id_no: ci.id_no,
                status: if existing.status == "checked_in" {
                  "checked_in"
                } else {
                  "expected"
                },
                checked_in_at: existing.checked_in_at,
                checked_out_at: None,
                created_at: now,
              })
            }
            self.store.replace_companions(id, built)
            built
          } else {
            existing.companions
          }

          let host_userid = {
            let h = json_int(payload, "hostUserid", existing.host_userid)
            if h > 0 { h } else { existing.host_userid }
          }
          let host_name = {
            let hn = json_str(payload, "hostName", existing.host_name)
              .trim()
              .to_owned()
            if hn == "" { existing.host_name } else { hn }
          }
          let req_count = json_int(
            payload,
            "companionCount",
            existing.companion_count,
          )
          let min_group = 1 + next_companions.length()
          let final_count = {
            let base = if has_companions_field {
              if req_count > min_group { req_count } else { min_group }
            } else if req_count > min_group {
              req_count
            } else {
              min_group
            }
            if base < 1 { 1 } else if base > 99 { 99 } else { base }
          }
          let updated : VisitRecord = {
            ..existing,
            visitor_name,
            visitor_phone,
            visitor_company,
            visitor_id_no,
            purpose: json_str(payload, "purpose", existing.purpose)
              .trim()
              .to_owned(),
            expected_at: json_str(payload, "expectedAt", existing.expected_at)
              .trim()
              .to_owned(),
            expected_end_at: json_str(
              payload,
              "expectedEndAt",
              existing.expected_end_at,
            )
              .trim()
              .to_owned(),
            companion_count: final_count,
            companions: next_companions,
            plate_number,
            parking_spot_id: next_spot_id,
            parking_spot_code: next_spot_code,
            belongings: json_str(payload, "belongings", existing.belongings)
              .trim()
              .to_owned(),
            reception_location: json_str(
              payload,
              "receptionLocation",
              existing.reception_location,
            )
              .trim()
              .to_owned(),
            host_userid,
            host_name,
            host_dept: json_str(payload, "hostDept", existing.host_dept)
              .trim()
              .to_owned(),
            require_nda: json_bool(payload, "requireNda", existing.require_nda),
            notes: json_str(payload, "notes", existing.notes).trim().to_owned(),
            updated_at: now,
          }
          self.store.update_visit(updated)
          let settings = self.store.get_settings()
          let obj : Map[String, Json] = Map([])
          obj["visit"] = updated.to_json(include_signature=true, settings~)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }
      }
    }

    // DELETE /api/visits/:id
    (3, "visits", @http.Delete) => {
      drain_body(body)
      let id = segs[2]
      match self.store.get_visit(id) {
        None => send_err(conn, @plugin_kit.NotFound("访客记录不存在"))
        Some(existing) => {
          if !can_manage_visit(user, existing) {
            send_err(conn, @plugin_kit.Forbidden("无权删除该访客记录"))
            return
          }
          let _ = self.store.delete_visit(id)
          self.sync_pending_badges()
          let obj : Map[String, Json] = Map([])
          obj["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }
      }
    }

    // POST /api/visits/:id/:action
    (4, "visits", @http.Post) => {
      let id = segs[2]
      let action = segs[3]
      let payload = read_optional_json_object(body)
      self.handle_visit_action(user, id, action, payload, conn)
    }

    // POST /api/visits/:id/companions/:cid/:action (member-by-member check-in / check-out)
    (6, "visits", @http.Post) if segs[3] == "companions" => {
      let visit_id = segs[2]
      let companion_id = segs[4]
      let action = segs[5]
      drain_body(body)
      match self.store.get_visit(visit_id) {
        None => send_err(conn, @plugin_kit.NotFound("访客记录不存在"))
        Some(existing) => {
          if !can_checkin_visit(user, existing) {
            send_err(conn, @plugin_kit.Forbidden("无权核验随行人员进出"))
            return
          }
          let mut target_comp : VisitCompanion? = None
          for c in existing.companions {
            if c.id == companion_id {
              target_comp = Some(c)
              break
            }
          }
          match target_comp {
            None => send_err(conn, @plugin_kit.NotFound("随行人员不存在"))
            Some(comp) => {
              let now = @plugin_kit.now_iso()
              let settings = self.store.get_settings()
              match action {
                "checkin" => {
                  match
                    self.enforce_blacklist(
                      "checkin",
                      comp.name,
                      comp.phone,
                      existing.visitor_company,
                      comp.id_no,
                      user.nickname,
                    ) {
                    Some(rule) => {
                      let extra : Map[String, Json] = Map([])
                      extra["ruleId"] = Json::string(rule.id)
                      extra["reason"] = Json::string(rule.reason)
                      send_err_code(
                        conn,
                        403,
                        "BLACKLIST_BLOCKED",
                        "安全拦截：随行人员「\{comp.name}」命中黑名单（\{rule.reason}），禁止签入",
                        extra~,
                      )
                      return
                    }
                    None => ()
                  }
                  let _ = self.store.update_companion_status(
                    visit_id, companion_id, "checked_in", now,
                  )
                  let refreshed = self.store.get_visit(visit_id).unwrap_or(existing)
                  let obj : Map[String, Json] = Map([])
                  obj["visit"] = refreshed.to_json(
                    include_signature=true,
                    settings~,
                  )
                  @plugin_kit.send_json(conn, 200, Json::object(obj))
                }
                "checkout" => {
                  let _ = self.store.update_companion_status(
                    visit_id, companion_id, "checked_out", now,
                  )
                  let refreshed = self.store.get_visit(visit_id).unwrap_or(existing)
                  let obj : Map[String, Json] = Map([])
                  obj["visit"] = refreshed.to_json(
                    include_signature=true,
                    settings~,
                  )
                  @plugin_kit.send_json(conn, 200, Json::object(obj))
                }
                _ => send_err(conn, @plugin_kit.NotFound("不支持的操作"))
              }
            }
          }
        }
      }
    }

    // GET /api/checkin/lookup?q=...
    (3, "checkin", @http.Get) if segs[2] == "lookup" => {
      drain_body(body)
      let settings = self.store.get_settings()
      let q = query.get("q").unwrap_or("").trim().to_owned()
      let found = self.store.lookup_visits_for_checkin(q)
      let visible : Array[VisitRecord] = []
      for v in found {
        if can_view_visit(user, v) {
          visible.push(v)
        }
      }
      let items : Array[Json] = []
      for v in visible {
        let bl = self.store.check_group_blacklist_readonly(v)
        let row : Map[String, Json] = Map([])
        row["visit"] = v.to_json(include_signature=true, settings~)
        match bl {
          Some((r, who)) => {
            row["blacklisted"] = Json::boolean(true)
            row["blacklistReason"] = Json::string("\{who}：\{r.reason}")
          }
          None => {
            row["blacklisted"] = Json::boolean(false)
            row["blacklistReason"] = Json::string("")
          }
        }
        items.push(Json::object(row))
      }
      let obj : Map[String, Json] = Map([])
      obj["matches"] = Json::array(items)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/frequent
    (2, "frequent", @http.Get) => {
      drain_body(body)
      let list = self.store.list_frequent_visitors(user.userid)
      let obj : Map[String, Json] = Map([])
      obj["frequentVisitors"] = Json::array(list.map(f => f.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/frequent
    (2, "frequent", @http.Post) => {
      let payload = read_optional_json_object(body)
      let from_visit_id = json_str(payload, "fromVisitId", "").trim().to_owned()
      let now = @plugin_kit.now_iso()
      let fv_id = generate_entity_id("fv")
      let record : FrequentVisitor = if from_visit_id != "" {
        match self.store.get_visit(from_visit_id) {
          None => {
            send_err(conn, @plugin_kit.NotFound("来源访客记录不存在"))
            return
          }
          Some(v) =>
            {
              id: fv_id,
              owner_userid: user.userid,
              is_shared: json_bool(payload, "isShared", true),
              visitor_name: v.visitor_name,
              visitor_phone: v.visitor_phone,
              visitor_company: v.visitor_company,
              visitor_id_no: v.visitor_id_no,
              plate_number: v.plate_number,
              default_purpose: v.purpose,
              visit_count: 1,
              last_visit_at: Some(now),
              notes: v.notes,
              created_at: now,
              updated_at: now,
            }
        }
      } else {
        let name = json_str(payload, "visitorName", "").trim().to_owned()
        let phone = json_str(payload, "visitorPhone", "").trim().to_owned()
        if name == "" || phone == "" {
          send_err(
            conn,
            @plugin_kit.BadRequest("MISSING_FIELDS", "常客姓名与手机号不能为空"),
          )
          return
        }
        {
          id: fv_id,
          owner_userid: user.userid,
          is_shared: json_bool(payload, "isShared", true),
          visitor_name: name,
          visitor_phone: phone,
          visitor_company: json_str(payload, "visitorCompany", "")
            .trim()
            .to_owned(),
          visitor_id_no: json_str(payload, "visitorIdNo", "").trim().to_owned(),
          plate_number: json_str(payload, "plateNumber", "").trim().to_owned(),
          default_purpose: json_str(payload, "defaultPurpose", "")
            .trim()
            .to_owned(),
          visit_count: 1,
          last_visit_at: Some(now),
          notes: json_str(payload, "notes", "").trim().to_owned(),
          created_at: now,
          updated_at: now,
        }
      }
      let saved = self.store.upsert_frequent_visitor(record)
      let obj : Map[String, Json] = Map([])
      obj["frequentVisitor"] = saved.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // DELETE /api/frequent/:id
    (3, "frequent", @http.Delete) => {
      drain_body(body)
      let _ = self.store.delete_frequent_visitor(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/blacklist
    (2, "blacklist", @http.Get) => {
      drain_body(body)
      let rules = self.store.list_blacklist_rules()
      let logs = self.store.list_blacklist_logs(limit=60)
      let obj : Map[String, Json] = Map([])
      obj["rules"] = Json::array(rules.map(r => r.to_json()))
      obj["logs"] = Json::array(logs.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/blacklist
    (2, "blacklist", @http.Post) => {
      if !user.is_admin && !user.is_reception {
        drain_body(body)
        send_err(conn, @plugin_kit.Forbidden("仅管理员或前台核验员可添加黑名单规则"))
        return
      }
      let payload = read_optional_json_object(body)
      let match_type = json_str(payload, "matchType", "phone").trim().to_owned()
      let match_value = json_str(payload, "matchValue", "").trim().to_owned()
      let reason = json_str(payload, "reason", "").trim().to_owned()
      if !is_valid_blacklist_type(match_type) {
        send_err(
          conn,
          @plugin_kit.BadRequest("INVALID_MATCH_TYPE", "不支持的拦截匹配类型"),
        )
        return
      }
      if match_value == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_VALUE", "请填写拦截匹配值"))
        return
      }
      let now = @plugin_kit.now_iso()
      let rule : BlacklistRule = {
        id: generate_entity_id("bl"),
        match_type,
        match_value,
        reason: if reason == "" { "安全风控拦截" } else { reason },
        active: true,
        hit_count: 0,
        created_by: user.userid,
        created_by_name: user.nickname,
        created_at: now,
        updated_at: now,
      }
      self.store.insert_blacklist_rule(rule)
      let obj : Map[String, Json] = Map([])
      obj["rule"] = rule.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // PATCH /api/blacklist/:id
    (3, "blacklist", @http.Patch) => {
      if !user.is_admin && !user.is_reception {
        drain_body(body)
        send_err(conn, @plugin_kit.Forbidden("仅管理员或前台核验员可修改黑名单规则"))
        return
      }
      let payload = read_optional_json_object(body)
      let id = segs[2]
      let rules = self.store.list_blacklist_rules()
      let mut cur : BlacklistRule? = None
      for r in rules {
        if r.id == id {
          cur = Some(r)
          break
        }
      }
      match cur {
        None => send_err(conn, @plugin_kit.NotFound("黑名单规则不存在"))
        Some(existing) => {
          let active = json_bool(payload, "active", existing.active)
          let reason = json_str(payload, "reason", existing.reason)
            .trim()
            .to_owned()
          match self.store.update_blacklist_rule(id, active, reason) {
            None => send_err(conn, @plugin_kit.NotFound("黑名单规则不存在"))
            Some(updated) => {
              let obj : Map[String, Json] = Map([])
              obj["rule"] = updated.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(obj))
            }
          }
        }
      }
    }

    // DELETE /api/blacklist/:id
    (3, "blacklist", @http.Delete) => {
      drain_body(body)
      if !user.is_admin && !user.is_reception {
        send_err(conn, @plugin_kit.Forbidden("仅管理员或前台核验员可删除黑名单规则"))
        return
      }
      let _ = self.store.delete_blacklist_rule(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/settings
    (2, "settings", @http.Get) => {
      drain_body(body)
      let settings = self.store.get_settings()
      let obj : Map[String, Json] = Map([])
      obj["settings"] = settings.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // PUT /api/settings
    (2, "settings", @http.Put) => {
      if !user.is_admin {
        drain_body(body)
        send_err(conn, @plugin_kit.Forbidden("仅管理员可修改访客与保密协议配置"))
        return
      }
      let payload = read_optional_json_object(body)
      let cur = self.store.get_settings()
      let raw_hours = json_int(
        payload,
        "overstayMaxHours",
        cur.overstay_max_hours,
      )
      let safe_hours = if raw_hours < 1 {
        1
      } else if raw_hours > 48 {
        48
      } else {
        raw_hours
      }
      let raw_cutoff = json_str(
        payload,
        "overstayCutoffTime",
        cur.overstay_cutoff_time,
      )
        .trim()
        .to_owned()
      let safe_cutoff = if is_valid_hhmm(raw_cutoff) {
        raw_cutoff
      } else {
        cur.overstay_cutoff_time
      }
      let next : VisitorSettings = {
        public_register_enabled: json_bool(
          payload,
          "publicRegisterEnabled",
          cur.public_register_enabled,
        ),
        public_require_approval: json_bool(
          payload,
          "publicRequireApproval",
          cur.public_require_approval,
        ),
        default_require_nda: json_bool(
          payload,
          "defaultRequireNda",
          cur.default_require_nda,
        ),
        default_location: {
          let loc = json_str(payload, "defaultLocation", cur.default_location)
            .trim()
            .to_owned()
          if loc == "" { cur.default_location } else { loc }
        },
        nda_title: {
          let t = json_str(payload, "ndaTitle", cur.nda_title).trim().to_owned()
          if t == "" { cur.nda_title } else { t }
        },
        nda_content: {
          let c = json_str(payload, "ndaContent", cur.nda_content)
            .trim()
            .to_owned()
          if c == "" { cur.nda_content } else { c }
        },
        nda_version: {
          let v = json_str(payload, "ndaVersion", cur.nda_version)
            .trim()
            .to_owned()
          if v == "" { cur.nda_version } else { v }
        },
        kiosk_enabled: json_bool(payload, "kioskEnabled", cur.kiosk_enabled),
        kiosk_auto_approve: json_bool(
          payload,
          "kioskAutoApprove",
          cur.kiosk_auto_approve,
        ),
        overstay_enabled: json_bool(
          payload,
          "overstayEnabled",
          cur.overstay_enabled,
        ),
        overstay_max_hours: safe_hours,
        overstay_cutoff_time: safe_cutoff,
      }
      self.store.save_settings(next)
      let obj : Map[String, Json] = Map([])
      obj["settings"] = next.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/export/csv
    (3, "export", @http.Get) if segs[2] == "csv" => {
      drain_body(body)
      let status = query.get("status").unwrap_or("")
      let keyword = query.get("keyword").unwrap_or("")
      let date_from = query.get("dateFrom").unwrap_or("")
      let date_to = query.get("dateTo").unwrap_or("")
      let only_uid = if user.is_admin || user.is_reception {
        0
      } else {
        user.userid
      }
      let visits = self.store.list_visits(
        status~,
        keyword~,
        date_from~,
        date_to~,
        only_userid=only_uid,
      )
      let csv = build_visits_csv(visits)
      let headers : Map[@http.CaseInsensitiveString, String] = Map([])
      headers[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
        "attachment",
        "visitors-ledger-\{today_date_str()}.csv",
      )
      @plugin_kit.send_text(
        conn,
        200,
        csv,
        content_type="text/csv; charset=utf-8",
        extra_headers=headers,
      )
    }

    _ => {
      drain_body(body)
      send_err(conn, @plugin_kit.NotFound("接口不存在"))
    }
  }
}

///|
async fn AppState::handle_visit_action(
  self : AppState,
  user : AuthUser,
  id : String,
  action : String,
  payload : Map[String, Json],
  conn : @http.ServerConnection,
) -> Unit {
  match self.store.get_visit(id) {
    None => {
      send_err(conn, @plugin_kit.NotFound("访客记录不存在"))
      return
    }
    Some(existing) => {
      let now = @plugin_kit.now_iso()
      let settings = self.store.get_settings()
      match action {
        "approve" => {
          if !can_approve_visit(user, existing) {
            send_err(conn, @plugin_kit.Forbidden("无权审批该访客预约"))
            return
          }
          if existing.status != "pending" {
            send_err(
              conn,
              @plugin_kit.BadRequest("INVALID_STATUS", "当前状态不可审批"),
            )
            return
          }
          let updated : VisitRecord = {
            ..existing,
            status: "approved",
            approved_by: Some(user.userid),
            approved_by_name: user.nickname,
            approved_at: Some(now),
            reject_reason: "",
            updated_at: now,
          }
          self.store.update_visit(updated)
          self.sync_pending_badges()
          let obj : Map[String, Json] = Map([])
          obj["visit"] = updated.to_json(include_signature=true, settings~)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }

        "reject" => {
          if !can_approve_visit(user, existing) {
            send_err(conn, @plugin_kit.Forbidden("无权审批拒绝该访客预约"))
            return
          }
          if existing.status != "pending" {
            send_err(
              conn,
              @plugin_kit.BadRequest("INVALID_STATUS", "当前状态不可拒绝"),
            )
            return
          }
          let reason = json_str(payload, "reason", "").trim().to_owned()
          self.store.release_parking_for_visit(id)
          let updated : VisitRecord = {
            ..existing,
            status: "rejected",
            parking_spot_id: "",
            parking_spot_code: "",
            approved_by: Some(user.userid),
            approved_by_name: user.nickname,
            approved_at: Some(now),
            reject_reason: if reason == "" { "暂不便接待" } else { reason },
            updated_at: now,
          }
          self.store.update_visit(updated)
          self.sync_pending_badges()
          let obj : Map[String, Json] = Map([])
          obj["visit"] = updated.to_json(include_signature=true, settings~)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }

        "cancel" => {
          if !can_manage_visit(user, existing) {
            send_err(conn, @plugin_kit.Forbidden("无权取消该访客记录"))
            return
          }
          if existing.status == "checked_in" || existing.status == "checked_out" {
            send_err(
              conn,
              @plugin_kit.BadRequest(
                "INVALID_STATUS",
                "已签入或已签离的记录不可取消",
              ),
            )
            return
          }
          self.store.release_parking_for_visit(id)
          let updated : VisitRecord = {
            ..existing,
            status: "cancelled",
            parking_spot_id: "",
            parking_spot_code: "",
            updated_at: now,
          }
          self.store.update_visit(updated)
          self.sync_pending_badges()
          let obj : Map[String, Json] = Map([])
          obj["visit"] = updated.to_json(include_signature=true, settings~)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }

        "sign-nda" => {
          if !can_checkin_visit(user, existing) {
            send_err(conn, @plugin_kit.Forbidden("无权代为采集保密协议签名"))
            return
          }
          let raw_sig = json_str(payload, "signatureData", "")
          let valid_sig = match validate_signature_data(raw_sig) {
            Ok(s) => s
            Err(fail) => {
              send_err(conn, fail)
              return
            }
          }
          let signer = {
            let s = json_str(payload, "signerName", existing.visitor_name)
              .trim()
              .to_owned()
            if s == "" { existing.visitor_name } else { s }
          }
          let updated : VisitRecord = {
            ..existing,
            nda_signed: true,
            nda_signed_at: Some(now),
            nda_signer_name: signer,
            nda_signature_data: valid_sig,
            nda_version: settings.nda_version,
            updated_at: now,
          }
          self.store.update_visit(updated)
          let obj : Map[String, Json] = Map([])
          obj["visit"] = updated.to_json(include_signature=true, settings~)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }

        "checkin" => {
          if !can_checkin_visit(user, existing) {
            send_err(
              conn,
              @plugin_kit.Forbidden("仅前台核验员、管理员或被访人可执行签入"),
            )
            return
          }
          if existing.status != "approved" {
            send_err(
              conn,
              @plugin_kit.BadRequest(
                "INVALID_STATUS",
                "仅「待到访」状态的通行证可签入（当前：\{status_label_zh(existing.status)}）",
              ),
            )
            return
          }
          // Blacklist enforcement across primary visitor + ALL companions (Stage 3: gate check-in)
          let comp_inputs = existing.companions.map(c =>
            { name: c.name, phone: c.phone, id_no: c.id_no },
          )
          match
            self.enforce_group_blacklist(
              "checkin",
              existing.visitor_name,
              existing.visitor_phone,
              existing.visitor_company,
              existing.visitor_id_no,
              comp_inputs,
              user.nickname,
            ) {
            Some((rule, who)) => {
              let extra : Map[String, Json] = Map([])
              extra["ruleId"] = Json::string(rule.id)
              extra["matchType"] = Json::string(rule.match_type)
              extra["reason"] = Json::string(rule.reason)
              extra["matchedMember"] = Json::string(who)
              send_err_code(
                conn,
                403,
                "BLACKLIST_BLOCKED",
                "安全拦截：\{who}已列入黑名单（\{rule.reason}），禁止签入放行",
                extra~,
              )
              return
            }
            None => ()
          }

          // Optional inline NDA signature submitted together with check-in
          let mut nda_signed = existing.nda_signed
          let mut nda_signed_at = existing.nda_signed_at
          let mut nda_signer_name = existing.nda_signer_name
          let mut nda_signature_data = existing.nda_signature_data
          let inline_sig = json_str(payload, "signatureData", "")
            .trim()
            .to_owned()
          if inline_sig != "" {
            match validate_signature_data(inline_sig) {
              Ok(valid) => {
                nda_signed = true
                nda_signed_at = Some(now)
                nda_signer_name = {
                  let sn = json_str(
                    payload,
                    "signerName",
                    existing.visitor_name,
                  )
                    .trim()
                    .to_owned()
                  if sn == "" { existing.visitor_name } else { sn }
                }
                nda_signature_data = valid
              }
              Err(fail) => {
                send_err(conn, fail)
                return
              }
            }
          }

          let force_without_nda = json_bool(payload, "skipNdaCheck", false)
          if existing.require_nda && !nda_signed && !force_without_nda {
            send_err_code(
              conn,
              400,
              "NDA_REQUIRED",
              "该访客尚未签署入场保密协议，请先完成手写签字后再签入",
            )
            return
          }

          // Optional parking spot assignment at check-in
          let plate_number = {
            let p = json_str(payload, "plateNumber", existing.plate_number)
              .trim()
              .to_owned()
            p
          }
          let mut spot_id = existing.parking_spot_id
          let mut spot_code = existing.parking_spot_code
          let req_spot = json_str(payload, "parkingSpotId", "").trim().to_owned()
          if req_spot != "" {
            let spot = self.store.assign_parking_spot(
              req_spot, id, plate_number, existing.visitor_name,
            )
            spot_id = spot.id
            spot_code = spot.code
          }

          // Whole-group check-in or selective companions
          let check_in_all = json_bool(payload, "checkInAllCompanions", true)
          let selected_ids = parse_string_array(payload, "companionIds")
          if !selected_ids.is_empty() {
            self.store.checkin_companions(id, now, only_ids=selected_ids)
          } else if check_in_all {
            self.store.checkin_companions(id, now)
          }
          let updated_companions = self.store.list_companions(id)

          let note_append = json_str(payload, "notes", "").trim().to_owned()
          let next_notes = if note_append != "" {
            note_append
          } else {
            existing.notes
          }
          let checked_in_visit : VisitRecord = {
            ..existing,
            status: "checked_in",
            companions: updated_companions,
            plate_number,
            parking_spot_id: spot_id,
            parking_spot_code: spot_code,
            nda_signed,
            nda_signed_at,
            nda_signer_name,
            nda_signature_data,
            checked_in_at: Some(now),
            checked_in_by: Some(user.userid),
            checked_in_by_name: user.nickname,
            notes: next_notes,
            updated_at: now,
          }
          let notified = self.notify_visitor_arrival(
            checked_in_visit,
            operator_token=Some(user.token),
          )
          let final_visit : VisitRecord = {
            ..checked_in_visit,
            arrival_notified: notified,
            arrival_notified_at: if notified { Some(now) } else { None },
            arrival_notify_status: if checked_in_visit.host_userid <= 0 {
              "skipped"
            } else if notified {
              "sent"
            } else {
              "failed"
            },
          }
          self.store.update_visit(final_visit)
          let obj : Map[String, Json] = Map([])
          obj["visit"] = final_visit.to_json(include_signature=true, settings~)
          obj["notified"] = Json::boolean(notified)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }

        "checkout" => {
          if !can_checkin_visit(user, existing) {
            send_err(conn, @plugin_kit.Forbidden("无权执行访客签出"))
            return
          }
          if existing.status != "checked_in" {
            send_err(
              conn,
              @plugin_kit.BadRequest(
                "INVALID_STATUS",
                "仅「在访中」的访客可执行签出",
              ),
            )
            return
          }
          self.store.checkout_all_companions(id, now)
          self.store.release_parking_for_visit(id)
          let updated_companions = self.store.list_companions(id)
          let updated : VisitRecord = {
            ..existing,
            status: "checked_out",
            companions: updated_companions,
            checked_out_at: Some(now),
            checked_out_by: Some(user.userid),
            checked_out_by_name: user.nickname,
            updated_at: now,
          }
          self.store.update_visit(updated)
          let obj : Map[String, Json] = Map([])
          obj["visit"] = updated.to_json(include_signature=true, settings~)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }

        "notify" => {
          if !can_checkin_visit(user, existing) {
            send_err(conn, @plugin_kit.Forbidden("无权发送到达提醒"))
            return
          }
          let notified = self.notify_visitor_arrival(
            existing,
            operator_token=Some(user.token),
          )
          let updated : VisitRecord = {
            ..existing,
            arrival_notified: existing.arrival_notified || notified,
            arrival_notified_at: if notified {
              Some(now)
            } else {
              existing.arrival_notified_at
            },
            arrival_notify_status: if notified { "sent" } else { "failed" },
            updated_at: now,
          }
          self.store.update_visit(updated)
          let obj : Map[String, Json] = Map([])
          obj["visit"] = updated.to_json(include_signature=true, settings~)
          obj["notified"] = Json::boolean(notified)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }

        _ => send_err(conn, @plugin_kit.NotFound("不支持的操作"))
      }
    }
  }
}

///|
async fn AppState::handle_public_routes(
  self : AppState,
  segs : Array[String],
  meth : @http.RequestMethod,
  body : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  match (segs.length(), meth) {
    // GET /api/public/config
    (3, @http.Get) if segs[2] == "config" => {
      drain_body(body)
      let settings = self.store.get_settings()
      let hosts = self.store.list_known_hosts()
      let obj : Map[String, Json] = Map([])
      obj["publicRegisterEnabled"] = Json::boolean(
        settings.public_register_enabled,
      )
      obj["publicRequireApproval"] = Json::boolean(
        settings.public_require_approval,
      )
      obj["kioskEnabled"] = Json::boolean(settings.kiosk_enabled)
      obj["kioskAutoApprove"] = Json::boolean(settings.kiosk_auto_approve)
      obj["defaultRequireNda"] = Json::boolean(settings.default_require_nda)
      obj["defaultLocation"] = Json::string(settings.default_location)
      obj["ndaTitle"] = Json::string(settings.nda_title)
      obj["ndaContent"] = Json::string(settings.nda_content)
      obj["ndaVersion"] = Json::string(settings.nda_version)
      obj["hosts"] = Json::array(hosts.map(h => h.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/public/register
    (3, @http.Post) if segs[2] == "register" => {
      let settings = self.store.get_settings()
      if !settings.public_register_enabled {
        drain_body(body)
        send_err_code(
          conn,
          403,
          "PUBLIC_DISABLED",
          "当前未开放外部访客自助预约，请联系被访人直接发起邀约",
        )
        return
      }
      let payload = read_optional_json_object(body)
      let visitor_name = json_str(payload, "visitorName", "").trim().to_owned()
      let visitor_phone = json_str(payload, "visitorPhone", "").trim().to_owned()
      let visitor_company = json_str(payload, "visitorCompany", "").trim().to_owned()
      let visitor_id_no = json_str(payload, "visitorIdNo", "").trim().to_owned()
      let purpose = json_str(payload, "purpose", "").trim().to_owned()
      let expected_at = json_str(payload, "expectedAt", "").trim().to_owned()
      let expected_end_at = json_str(payload, "expectedEndAt", "").trim().to_owned()
      let comp_inputs = parse_companions_input(payload)
      let req_count = json_int(payload, "companionCount", 1)
      let min_group = 1 + comp_inputs.length()
      let companion_count = {
        let base = if req_count > min_group { req_count } else { min_group }
        if base < 1 { 1 } else if base > 99 { 99 } else { base }
      }
      let plate_number = json_str(payload, "plateNumber", "").trim().to_owned()
      let belongings = json_str(payload, "belongings", "").trim().to_owned()
      let notes = json_str(payload, "notes", "").trim().to_owned()
      let raw_host_uid = json_int(payload, "hostUserid", 0)
      let mut host_name = json_str(payload, "hostName", "").trim().to_owned()
      let mut host_dept = json_str(payload, "hostDept", "").trim().to_owned()

      if visitor_name == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_NAME", "请填写您的姓名"))
        return
      }
      if visitor_phone == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_PHONE", "请填写联系手机号"))
        return
      }
      if expected_at == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_TIME", "请选择预计到访时间"))
        return
      }
      if raw_host_uid <= 0 && host_name == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_HOST", "请选择或填写被访人"))
        return
      }

      if raw_host_uid > 0 {
        let hosts = self.store.list_known_hosts()
        for h in hosts {
          if h.userid == raw_host_uid {
            if host_name == "" {
              host_name = h.nickname
            }
            if host_dept == "" {
              host_dept = h.dept
            }
            break
          }
        }
      }

      // Blacklist enforcement across primary + all companions (Stage 2: public registration)
      match
        self.enforce_group_blacklist(
          "public_register",
          visitor_name,
          visitor_phone,
          visitor_company,
          visitor_id_no,
          comp_inputs,
          "外部公开预约",
        ) {
        Some(_) => {
          send_err_code(
            conn,
            403,
            "BLACKLIST_BLOCKED",
            "您的预约请求未能通过安全核验，如有疑问请联系被访人或前台工作人员",
          )
          return
        }
        None => ()
      }

      let now = @plugin_kit.now_iso()
      let id = generate_entity_id("vis")
      let pass_token = generate_pass_token()
      let pass_code = generate_pass_code()
      let init_status = if settings.public_require_approval {
        "pending"
      } else {
        "approved"
      }
      let companions : Array[VisitCompanion] = []
      for ci in comp_inputs {
        companions.push({
          id: generate_entity_id("cmp"),
          visit_id: id,
          name: ci.name,
          phone: ci.phone,
          id_no: ci.id_no,
          status: "expected",
          checked_in_at: None,
          checked_out_at: None,
          created_at: now,
        })
      }
      let visit : VisitRecord = {
        id,
        pass_token,
        pass_code,
        source: "public",
        status: init_status,
        visitor_name,
        visitor_phone,
        visitor_company,
        visitor_id_no,
        purpose,
        expected_at,
        expected_end_at,
        companion_count,
        companions,
        plate_number,
        parking_spot_id: "",
        parking_spot_code: "",
        belongings,
        reception_location: settings.default_location,
        host_userid: raw_host_uid,
        host_name,
        host_dept,
        created_by: 0,
        created_by_name: "外部公开预约",
        approved_by: None,
        approved_by_name: if init_status == "approved" {
          "系统自动通过"
        } else {
          ""
        },
        approved_at: if init_status == "approved" { Some(now) } else { None },
        reject_reason: "",
        require_nda: settings.default_require_nda,
        nda_signed: false,
        nda_signed_at: None,
        nda_signer_name: "",
        nda_signature_data: "",
        nda_version: settings.nda_version,
        checked_in_at: None,
        checked_in_by: None,
        checked_in_by_name: "",
        checked_out_at: None,
        checked_out_by: None,
        checked_out_by_name: "",
        arrival_notified: false,
        arrival_notified_at: None,
        arrival_notify_status: "",
        overstay_alerted_at: None,
        overstay_alert_count: 0,
        notes,
        created_at: now,
        updated_at: now,
      }
      self.store.insert_visit(visit)
      self.notify_public_registration(visit)
      self.sync_pending_badges()

      let obj : Map[String, Json] = Map([])
      obj["visit"] = visit.to_public_json(settings)
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/public/kiosk/register (Unauthenticated lobby tablet Kiosk 3-step self-registration)
    (4, @http.Post) if segs[2] == "kiosk" && segs[3] == "register" => {
      let settings = self.store.get_settings()
      if !settings.kiosk_enabled {
        drain_body(body)
        send_err_code(
          conn,
          403,
          "KIOSK_DISABLED",
          "当前未开启前台自助登记终端，请联系前台工作人员办理登记",
        )
        return
      }
      let payload = read_optional_json_object(body)
      let visitor_name = json_str(payload, "visitorName", "").trim().to_owned()
      let visitor_phone = json_str(payload, "visitorPhone", "").trim().to_owned()
      let visitor_company = json_str(payload, "visitorCompany", "").trim().to_owned()
      let visitor_id_no = json_str(payload, "visitorIdNo", "").trim().to_owned()
      let purpose = json_str(payload, "purpose", "").trim().to_owned()
      let comp_inputs = parse_companions_input(payload)
      let req_count = json_int(payload, "companionCount", 1)
      let min_group = 1 + comp_inputs.length()
      let companion_count = {
        let base = if req_count > min_group { req_count } else { min_group }
        if base < 1 { 1 } else if base > 99 { 99 } else { base }
      }
      let plate_number = json_str(payload, "plateNumber", "").trim().to_owned()
      let belongings = json_str(payload, "belongings", "").trim().to_owned()
      let notes = json_str(payload, "notes", "").trim().to_owned()
      let raw_host_uid = json_int(payload, "hostUserid", 0)
      let mut host_name = json_str(payload, "hostName", "").trim().to_owned()
      let mut host_dept = json_str(payload, "hostDept", "").trim().to_owned()

      if visitor_name == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_NAME", "请填写访客姓名"))
        return
      }
      if visitor_phone == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_PHONE", "请填写联系手机号"))
        return
      }
      if raw_host_uid <= 0 && host_name == "" {
        send_err(conn, @plugin_kit.BadRequest("MISSING_HOST", "请选择或填写被访人"))
        return
      }

      if raw_host_uid > 0 {
        let hosts = self.store.list_known_hosts()
        for h in hosts {
          if h.userid == raw_host_uid {
            if host_name == "" {
              host_name = h.nickname
            }
            if host_dept == "" {
              host_dept = h.dept
            }
            break
          }
        }
      }

      // Blacklist strong enforcement across primary + all companions
      match
        self.enforce_group_blacklist(
          "kiosk",
          visitor_name,
          visitor_phone,
          visitor_company,
          visitor_id_no,
          comp_inputs,
          "前台自助终端",
        ) {
        Some(_) => {
          send_err_code(
            conn,
            403,
            "BLACKLIST_BLOCKED",
            "安全核验未通过，无法自助签发通行证，请联系前台工作人员处理",
          )
          return
        }
        None => ()
      }

      let now = @plugin_kit.now_iso()
      let now_ms = @plugin_kit.now_ms()
      let expected_at = "\{local_date_str(now_ms)}T\{local_time_hhmm(now_ms)}"
      let raw_sig = json_str(payload, "signatureData", "").trim().to_owned()
      let mut nda_signed = false
      let mut nda_signed_at : String? = None
      let mut nda_signer_name = ""
      let mut nda_signature_data = ""
      if raw_sig != "" {
        match validate_signature_data(raw_sig) {
          Ok(valid) => {
            nda_signed = true
            nda_signed_at = Some(now)
            nda_signer_name = {
              let sn = json_str(payload, "signerName", visitor_name)
                .trim()
                .to_owned()
              if sn == "" { visitor_name } else { sn }
            }
            nda_signature_data = valid
          }
          Err(fail) => {
            send_err(conn, fail)
            return
          }
        }
      } else if settings.default_require_nda {
        send_err_code(
          conn,
          400,
          "NDA_REQUIRED",
          "请先阅读并手写签署入场保密协议后再提交登记",
        )
        return
      }

      let id = generate_entity_id("vis")
      let pass_token = generate_pass_token()
      let pass_code = generate_pass_code()
      let init_status = if settings.kiosk_auto_approve {
        "approved"
      } else {
        "pending"
      }
      let companions : Array[VisitCompanion] = []
      for ci in comp_inputs {
        companions.push({
          id: generate_entity_id("cmp"),
          visit_id: id,
          name: ci.name,
          phone: ci.phone,
          id_no: ci.id_no,
          status: "expected",
          checked_in_at: None,
          checked_out_at: None,
          created_at: now,
        })
      }
      let visit : VisitRecord = {
        id,
        pass_token,
        pass_code,
        source: "kiosk",
        status: init_status,
        visitor_name,
        visitor_phone,
        visitor_company,
        visitor_id_no,
        purpose: if purpose == "" { "现场到访登记" } else { purpose },
        expected_at,
        expected_end_at: "",
        companion_count,
        companions,
        plate_number,
        parking_spot_id: "",
        parking_spot_code: "",
        belongings,
        reception_location: settings.default_location,
        host_userid: raw_host_uid,
        host_name,
        host_dept,
        created_by: 0,
        created_by_name: "前台自助终端",
        approved_by: None,
        approved_by_name: if init_status == "approved" {
          "前台自助直通"
        } else {
          ""
        },
        approved_at: if init_status == "approved" { Some(now) } else { None },
        reject_reason: "",
        require_nda: settings.default_require_nda,
        nda_signed,
        nda_signed_at,
        nda_signer_name,
        nda_signature_data,
        nda_version: settings.nda_version,
        checked_in_at: None,
        checked_in_by: None,
        checked_in_by_name: "",
        checked_out_at: None,
        checked_out_by: None,
        checked_out_by_name: "",
        arrival_notified: false,
        arrival_notified_at: None,
        arrival_notify_status: "",
        overstay_alerted_at: None,
        overstay_alert_count: 0,
        notes,
        created_at: now,
        updated_at: now,
      }
      self.store.insert_visit(visit)
      self.notify_public_registration(visit)
      self.sync_pending_badges()

      let obj : Map[String, Json] = Map([])
      obj["visit"] = visit.to_public_json(settings)
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/public/pass/:token
    (4, @http.Get) if segs[2] == "pass" => {
      drain_body(body)
      let token = segs[3]
      match self.store.get_visit_by_token(token) {
        None => send_err(conn, @plugin_kit.NotFound("通行证不存在或已失效"))
        Some(v) => {
          let settings = self.store.get_settings()
          let obj : Map[String, Json] = Map([])
          obj["visit"] = v.to_public_json(settings)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }
      }
    }

    // POST /api/public/pass/:token/sign-nda
    (5, @http.Post) if segs[2] == "pass" && segs[4] == "sign-nda" => {
      let token = segs[3]
      let payload = read_optional_json_object(body)
      match self.store.get_visit_by_token(token) {
        None => send_err(conn, @plugin_kit.NotFound("通行证不存在或已失效"))
        Some(existing) => {
          if existing.status == "rejected" || existing.status == "cancelled" {
            send_err(
              conn,
              @plugin_kit.BadRequest(
                "INVALID_STATUS",
                "当前通行证已失效，无法签署协议",
              ),
            )
            return
          }
          let raw_sig = json_str(payload, "signatureData", "")
          let valid_sig = match validate_signature_data(raw_sig) {
            Ok(s) => s
            Err(fail) => {
              send_err(conn, fail)
              return
            }
          }
          let signer = {
            let s = json_str(payload, "signerName", existing.visitor_name)
              .trim()
              .to_owned()
            if s == "" { existing.visitor_name } else { s }
          }
          let settings = self.store.get_settings()
          let now = @plugin_kit.now_iso()
          let updated : VisitRecord = {
            ..existing,
            nda_signed: true,
            nda_signed_at: Some(now),
            nda_signer_name: signer,
            nda_signature_data: valid_sig,
            nda_version: settings.nda_version,
            updated_at: now,
          }
          self.store.update_visit(updated)
          let obj : Map[String, Json] = Map([])
          obj["visit"] = updated.to_public_json(settings)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }
      }
    }

    _ => {
      drain_body(body)
      send_err(conn, @plugin_kit.NotFound("公开接口不存在"))
    }
  }
}
