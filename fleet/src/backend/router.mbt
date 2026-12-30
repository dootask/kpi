///|
/// Shared application state and HTTP router for the DooTask Fleet MoonBit Native server.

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
  mut projects_hook : ((String?) -> Array[DooTaskProjectLite])?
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
    projects_hook: None,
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
pub fn AppState::set_projects_hook(
  self : AppState,
  hook : ((String?) -> Array[DooTaskProjectLite])?,
) -> Unit {
  self.projects_hook = hook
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
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 8 * 1024 * 1024,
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
  headers.get(name).unwrap_or("")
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
  if u.is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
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
fn require_admin(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅车队管理员可执行此操作")
  }
}

///|
fn query_str(query : Map[String, String], key : String, def : String) -> String {
  match query.get(key) {
    Some(v) => v.trim().to_owned()
    None => def
  }
}

///|
fn query_int64(query : Map[String, String], key : String, def : Int64) -> Int64 {
  match query.get(key) {
    Some(v) => {
      let t = v.trim().to_owned()
      if t == "" { def } else { @string.parse_int64(t) catch { _ => def } }
    }
    None => def
  }
}

///|
fn parse_non_neg_int(raw : String, fallback : Int) -> Int {
  let t = raw.trim().to_owned()
  if t == "" {
    return fallback
  }
  let v = @string.parse_int(t) catch { _ => return fallback }
  if v < 0 { 0 } else { v }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
fn truncate_snippet(raw : String, max_chars : Int) -> String {
  let cleaned = raw
    .replace(old="\r", new=" ")
    .replace(old="\n", new=" ")
    .trim()
    .to_owned()
  let buf = StringBuilder()
  let mut count = 0
  for ch in cleaned {
    if count >= max_chars {
      buf.write_string("…")
      return buf.to_string()
    }
    buf.write_char(ch)
    count = count + 1
  }
  buf.to_string()
}

///|
fn vehicle_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "available" => (if is_en { "Available" } else { "空闲可用" }, "success")
    "in_use" => (if is_en { "In Use" } else { "出车中" }, "warning")
    "maintenance" => (if is_en { "Maintenance" } else { "维修中" }, "danger")
    "retired" => (if is_en { "Retired" } else { "已停用" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn vehicle_type_label(vtype : String, is_en : Bool) -> String {
  match vtype {
    "mpv" => "MPV"
    "sedan" => if is_en { "Sedan" } else { "轿车" }
    "suv" => "SUV"
    "van" => if is_en { "Van" } else { "厢式/物流车" }
    _ => if is_en { "Other" } else { "其他" }
  }
}

///|
fn fuel_type_label(ftype : String, is_en : Bool) -> String {
  match ftype {
    "petrol" => if is_en { "Petrol" } else { "汽油" }
    "ev" => if is_en { "EV" } else { "纯电" }
    "hybrid" => if is_en { "Hybrid" } else { "混动" }
    "diesel" => if is_en { "Diesel" } else { "柴油" }
    _ => ftype
  }
}

///|
fn trip_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "pending" => (if is_en { "Pending" } else { "待审批" }, "warning")
    "approved" => (if is_en { "Approved" } else { "已派车" }, "info")
    "in_use" => (if is_en { "In Use" } else { "出车中" }, "warning")
    "returned" => (if is_en { "Returned" } else { "已归还" }, "success")
    "rejected" => (if is_en { "Rejected" } else { "已驳回" }, "danger")
    "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "muted")
    _ => (status, "muted")
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever(
    async fn(req, body_reader, conn) {
      self.handle_request(req, body_reader, conn) catch {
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
fn normalize_api_pathname(raw : String) -> String {
  let rel = @plugin_kit.strip_app_prefix("/apps/fleet", raw)
  if rel == "" {
    "/"
  } else {
    "/" + rel
  }
}

///|
async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = normalize_api_pathname(raw_path)
  let is_head = req.meth is @http.Head

  if req.meth is @http.Options {
    drain_body(body_reader)
    @plugin_kit.send_bytes(conn, 204, b"")
    return
  }

  if !path.has_prefix("/api/") && path != "/api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/fleet",
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(path)

  // Public health check
  if (req.meth is @http.Get || is_head) &&
    segs.length() == 2 &&
    segs[0] == "api" &&
    segs[1] == "health" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("fleet")
    obj["version"] = Json::string(self.config.version)
    obj["time"] = Json::number(@plugin_kit.now_ms().to_double())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // One-time 60s signed download link (/api/downloads/:token)
  if (req.meth is @http.Get || is_head) &&
    segs.length() == 3 &&
    segs[0] == "api" &&
    segs[1] == "downloads" {
    drain_body(body_reader)
    self.downloads.serve(segs[2], conn, consume=!is_head, is_head~)
    return
  }

  // All remaining /api/* endpoints require valid DooTask bearer token
  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }

  self.dispatch_authed_api(req, segs, query, body_reader, conn, user) catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
async fn AppState::dispatch_authed_api(
  self : AppState,
  req : @http.Request,
  segs : Array[String],
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  user : AuthUser,
) -> Unit {
  let n = segs.length()

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if req.meth is @http.Get && n == 2 && segs[1] == "unified-search" {
    drain_body(body_reader)
    let raw_term = match query.get("term") {
      Some(v) => {
        let t = v.trim().to_owned()
        if t != "" {
          t
        } else {
          query.get("q").unwrap_or("").trim().to_owned()
        }
      }
      None => query.get("q").unwrap_or("").trim().to_owned()
    }
    let limit_raw = parse_non_neg_int(query.get("limit").unwrap_or("10"), 10)
    let limit = if limit_raw < 1 {
      1
    } else if limit_raw > 50 {
      50
    } else {
      limit_raw
    }
    let offset = parse_non_neg_int(query.get("cursor").unwrap_or("0"), 0)
    let lang_header = header_val(req.headers, "accept-language").to_lower()
    let is_en = lang_header.has_prefix("en")

    if raw_term == "" {
      let empty : Map[String, Json] = Map([])
      empty["entries"] = Json::array([])
      empty["isPaginated"] = Json::boolean(false)
      empty["cursor"] = Json::null()
      @plugin_kit.send_json(conn, 200, Json::object(empty))
      return
    }

    let kw = raw_term.to_lower()
    let all_entries : Array[Json] = []

    // 1. Vehicles (visible to all authenticated users, matching GET /api/vehicles)
    let vehicles = self.store.list_vehicles()
    for v in vehicles {
      let (st_zh, _) = vehicle_status_tag(v.status, false)
      let (st_en, _) = vehicle_status_tag(v.status, true)
      let hay = (
        v.plate_no +
        " " +
        v.brand +
        " " +
        v.model +
        " " +
        v.vehicle_type +
        " " +
        vehicle_type_label(v.vehicle_type, false) +
        " " +
        vehicle_type_label(v.vehicle_type, true) +
        " " +
        v.fuel_type +
        " " +
        fuel_type_label(v.fuel_type, false) +
        " " +
        fuel_type_label(v.fuel_type, true) +
        " " +
        v.color +
        " " +
        v.vin +
        " " +
        v.status +
        " " +
        st_zh +
        " " +
        st_en +
        " " +
        v.notes +
        " " +
        v.inspection_due_date +
        " " +
        v.compulsory_insurance_due +
        " " +
        v.commercial_insurance_due +
        " " +
        v.next_maintenance_date
      ).to_lower()
      if hay.contains(kw) {
        let tags : Array[Json] = []
        tags.push(
          make_search_tag(if is_en { "Vehicle" } else { "车辆" }, "info"),
        )
        let (st_lbl, st_tone) = vehicle_status_tag(v.status, is_en)
        tags.push(make_search_tag(st_lbl, st_tone))
        let fuel_lbl = fuel_type_label(v.fuel_type, is_en)
        if fuel_lbl != "" && tags.length() < 3 {
          tags.push(make_search_tag(fuel_lbl, "muted"))
        }

        let desc_parts : Array[String] = []
        desc_parts.push(vehicle_type_label(v.vehicle_type, is_en))
        desc_parts.push(
          if is_en { "\{v.seats} seats" } else { "\{v.seats}座" },
        )
        if v.color != "" {
          desc_parts.push(v.color)
        }
        if v.current_odometer > 0 {
          desc_parts.push("\{v.current_odometer} km")
        }
        if v.notes != "" {
          desc_parts.push(truncate_snippet(v.notes, 60))
        }
        let desc = desc_parts.join(" · ")

        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("vehicles")
        open_query["vehicleId"] = Json::string(v.id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string("vehicle:" + v.id)
        entry["title"] = Json::string(v.label())
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(format_datetime_cn(v.updated_at))
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        all_entries.push(Json::object(entry))
      }
    }

    // 2. Trip requests / dispatch orders (visible to all authenticated users, matching GET /api/trips)
    let trips = self.store.list_trips()
    for t in trips {
      let (ts_zh, _) = trip_status_tag(t.status, false)
      let (ts_en, _) = trip_status_tag(t.status, true)
      let hay = (
        t.request_no +
        " " +
        t.plate_no +
        " " +
        t.vehicle_brand +
        " " +
        t.vehicle_model +
        " " +
        t.applicant_name +
        " " +
        t.department +
        " " +
        t.origin +
        " " +
        t.destination +
        " " +
        t.purpose +
        " " +
        t.driver_name +
        " " +
        t.project_name +
        " " +
        t.status +
        " " +
        ts_zh +
        " " +
        ts_en +
        " " +
        t.approval_note +
        " " +
        t.checkout_note +
        " " +
        t.return_note
      ).to_lower()
      if hay.contains(kw) {
        let tags : Array[Json] = []
        tags.push(
          make_search_tag(if is_en { "Trip" } else { "用车申请" }, "info"),
        )
        let (st_lbl, st_tone) = trip_status_tag(t.status, is_en)
        tags.push(make_search_tag(st_lbl, st_tone))
        if t.plate_no != "" && tags.length() < 3 {
          tags.push(make_search_tag(t.plate_no, "muted"))
        }

        let title_subject = if t.purpose != "" {
          truncate_snippet(t.purpose, 48)
        } else {
          t.destination
        }
        let title = if title_subject != "" {
          "\{t.request_no} · \{title_subject}"
        } else {
          t.request_no
        }

        let desc_parts : Array[String] = []
        if t.origin != "" && t.destination != "" {
          desc_parts.push("\{t.origin} → \{t.destination}")
        } else if t.destination != "" {
          desc_parts.push(t.destination)
        }
        if t.plate_no != "" {
          desc_parts.push(t.plate_no)
        }
        if t.applicant_name != "" {
          desc_parts.push(t.applicant_name)
        }
        if t.driver_name != "" && t.driver_name != t.applicant_name {
          let drv_prefix = if is_en { "Driver: " } else { "司机：" }
          desc_parts.push(drv_prefix + t.driver_name)
        }
        if t.start_at > 0L {
          desc_parts.push(format_datetime_cn(t.start_at))
        }
        let desc = desc_parts.join(" · ")

        let open_query : Map[String, Json] = Map([])
        open_query["tripId"] = Json::string(t.id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string("booking:" + t.id)
        entry["title"] = Json::string(title)
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(format_datetime_cn(t.updated_at))
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        all_entries.push(Json::object(entry))
      }
    }

    let total = all_entries.length()
    let entries : Array[Json] = []
    let mut has_more = false
    if offset < total {
      let end_idx = if offset + limit < total {
        has_more = true
        offset + limit
      } else {
        total
      }
      for i = offset; i < end_idx; i = i + 1 {
        entries.push(all_entries[i])
      }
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

  // GET /api/me
  if req.meth is @http.Get && n == 2 && segs[1] == "me" {
    drain_body(body_reader)
    let now = @plugin_kit.now_ms()
    let kpi = self.store.compute_kpi(now)
    let settings = self.store.get_settings(self.config.default_alert_dialog_id)
    let badge = self.store.count_user_badge(
      user.userid,
      user.is_admin,
      kpi.alert_vehicle_count,
    )
    let obj : Map[String, Json] = Map([])
    obj["user"] = user.to_json()
    obj["isAdmin"] = Json::boolean(user.is_admin)
    obj["kpi"] = kpi.to_json()
    obj["settings"] = settings.to_json()
    obj["badgeCount"] = Json::number(badge.to_double())
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/projects
  if req.meth is @http.Get && n == 2 && segs[1] == "projects" {
    drain_body(body_reader)
    let list = self.list_dootask_projects(Some(user.token))
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(list.map(fn(p) { p.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // =========================================================================
  // Vehicles CRUD
  // =========================================================================
  if n == 2 && segs[1] == "vehicles" {
    if req.meth is @http.Get {
      drain_body(body_reader)
      let status_filter = query_str(query, "status", "all")
      let now = @plugin_kit.now_ms()
      let settings = self.store.get_settings(self.config.default_alert_dialog_id)
      let list = self.store.list_vehicles(status_filter~)
      let items : Array[Json] = []
      for v in list {
        let va = compute_vehicle_alerts(
          v,
          now,
          days_before=settings.alert_days_before,
          km_before=settings.alert_km_before,
        )
        items.push(v.to_json(alerts=va))
      }
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth is @http.Post {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let id = "veh-" + @plugin_kit.random_hex(6)
      let v = self.store.create_vehicle(
        id,
        json_str(body, "plateNo", ""),
        json_str(body, "brand", ""),
        json_str(body, "model", ""),
        json_str(body, "vehicleType", "sedan"),
        json_str(body, "fuelType", "petrol"),
        json_int(body, "seats", 5),
        json_str(body, "color", ""),
        json_str(body, "vin", ""),
        json_int(body, "currentOdometer", 0),
        json_str(body, "inspectionDueDate", ""),
        json_str(body, "compulsoryInsuranceDue", ""),
        json_str(body, "commercialInsuranceDue", ""),
        json_str(body, "nextMaintenanceDate", ""),
        json_int(body, "nextMaintenanceKm", 0),
        json_str(body, "status", "available"),
        json_str(body, "notes", ""),
      )
      self.refresh_badges()
      let now = @plugin_kit.now_ms()
      let settings = self.store.get_settings(self.config.default_alert_dialog_id)
      let va = compute_vehicle_alerts(
        v,
        now,
        days_before=settings.alert_days_before,
        km_before=settings.alert_km_before,
      )
      let obj : Map[String, Json] = Map([])
      obj["vehicle"] = v.to_json(alerts=va)
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }
  }

  if n == 3 && segs[1] == "vehicles" {
    let vid = segs[2]
    if req.meth is @http.Get {
      drain_body(body_reader)
      let v = match self.store.get_vehicle(vid) {
        Some(v) => v
        None => raise @plugin_kit.NotFound("车辆档案不存在")
      }
      let now = @plugin_kit.now_ms()
      let settings = self.store.get_settings(self.config.default_alert_dialog_id)
      let va = compute_vehicle_alerts(
        v,
        now,
        days_before=settings.alert_days_before,
        km_before=settings.alert_km_before,
      )
      let obj : Map[String, Json] = Map([])
      obj["vehicle"] = v.to_json(alerts=va)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth is @http.Put {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let existing = match self.store.get_vehicle(vid) {
        Some(v) => v
        None => raise @plugin_kit.NotFound("车辆档案不存在")
      }
      let v = self.store.update_vehicle(
        vid,
        json_str(body, "plateNo", existing.plate_no),
        json_str(body, "brand", existing.brand),
        json_str(body, "model", existing.model),
        json_str(body, "vehicleType", existing.vehicle_type),
        json_str(body, "fuelType", existing.fuel_type),
        json_int(body, "seats", existing.seats),
        json_str(body, "color", existing.color),
        json_str(body, "vin", existing.vin),
        json_int(body, "currentOdometer", existing.current_odometer),
        json_str(body, "inspectionDueDate", existing.inspection_due_date),
        json_str(
          body,
          "compulsoryInsuranceDue",
          existing.compulsory_insurance_due,
        ),
        json_str(
          body,
          "commercialInsuranceDue",
          existing.commercial_insurance_due,
        ),
        json_str(body, "nextMaintenanceDate", existing.next_maintenance_date),
        json_int(body, "nextMaintenanceKm", existing.next_maintenance_km),
        json_str(body, "status", existing.status),
        json_str(body, "notes", existing.notes),
      )
      self.refresh_badges()
      let now = @plugin_kit.now_ms()
      let settings = self.store.get_settings(self.config.default_alert_dialog_id)
      let va = compute_vehicle_alerts(
        v,
        now,
        days_before=settings.alert_days_before,
        km_before=settings.alert_km_before,
      )
      let obj : Map[String, Json] = Map([])
      obj["vehicle"] = v.to_json(alerts=va)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth is @http.Delete {
      require_admin(user)
      drain_body(body_reader)
      self.store.delete_vehicle(vid)
      self.refresh_badges()
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
  }

  // =========================================================================
  // Trips (Schedule Timeline + Lifecycle)
  // =========================================================================
  if n == 2 && segs[1] == "trips" {
    if req.meth is @http.Get {
      drain_body(body_reader)
      let scope = query_str(query, "scope", "all")
      let status_filter = if scope == "to_approve" {
        "pending"
      } else {
        query_str(query, "status", "all")
      }
      let vehicle_id = query_str(query, "vehicleId", "")
      let applicant_id = if scope == "mine" { user.userid } else { 0 }
      let from_ms = query_int64(query, "from", 0L)
      let to_ms = query_int64(query, "to", 0L)
      let keyword = query_str(query, "keyword", "")
      let list = self.store.list_trips(
        status_filter~,
        vehicle_id~,
        applicant_id~,
        from_ms~,
        to_ms~,
        keyword~,
      )
      let now = @plugin_kit.now_ms()
      let kpi = self.store.compute_kpi(now)
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(list.map(fn(t) { t.to_json() }))
      obj["kpi"] = kpi.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let id = "trip-" + @plugin_kit.random_hex(6)
      let trip = self.store.create_trip(
        id,
        json_str(body, "vehicleId", ""),
        user,
        json_str(body, "department", ""),
        json_int64(body, "startAt", 0L),
        json_int64(body, "endAt", 0L),
        json_str(body, "origin", ""),
        json_str(body, "destination", ""),
        json_str(body, "purpose", ""),
        json_int(body, "passengers", 1),
        json_bool(body, "needDriver", false),
        json_str(body, "driverName", ""),
        json_int(body, "projectId", 0),
        json_str(body, "projectName", ""),
      )
      // Notify fleet admins of new trip request
      let link = build_open_trip_link(
        Some(trip.id),
        "查看并审批派车单 \{trip.request_no}",
        app_id=self.config.app_id,
      )
      let msg = "**新的用车申请待审批**\n- 单号：\{trip.request_no}\n- 申请人：\{trip.applicant_name}\n- 车辆：\{trip.plate_no} \{trip.vehicle_brand} \{trip.vehicle_model}\n- 时段：\{format_datetime_cn(trip.start_at)} ~ \{format_datetime_cn(trip.end_at)}\n- 行程：\{trip.origin} → \{trip.destination}\n- 事由：\{trip.purpose}\n\n\{link}"
      for aid in self.all_admin_ids() {
        if aid != user.userid {
          let _ = self.notify_user(aid, msg, operator_token=Some(user.token))
        }
      }
      self.refresh_badges(extra_user_ids=[user.userid])
      let obj : Map[String, Json] = Map([])
      obj["trip"] = trip.to_json(attachments=Some([]))
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }
  }

  if n == 3 && segs[1] == "trips" {
    let tid = segs[2]
    if req.meth is @http.Get {
      drain_body(body_reader)
      let trip = match self.store.get_trip(tid) {
        Some(t) => t
        None => raise @plugin_kit.NotFound("派车单不存在")
      }
      let atts = self.store.list_attachments(tid)
      let obj : Map[String, Json] = Map([])
      obj["trip"] = trip.to_json(attachments=Some(atts))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
  }

  if n == 4 && segs[1] == "trips" {
    let tid = segs[2]
    let action = segs[3]

    // POST /api/trips/:id/approve
    if req.meth is @http.Post && action == "approve" {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let trip = self.store.approve_trip(
        tid,
        user,
        reassign_vehicle_id=json_str(body, "vehicleId", ""),
        driver_name=json_str(body, "driverName", ""),
        approval_note=json_str(body, "approvalNote", ""),
      )
      let link = build_open_trip_link(
        Some(trip.id),
        "查看派车单并出车领钥匙",
        app_id=self.config.app_id,
      )
      let note_line = if trip.approval_note != "" {
        "\n- 调度备注：\{trip.approval_note}"
      } else {
        ""
      }
      let msg = "**您的用车申请已批准派车**\n- 单号：\{trip.request_no}\n- 派车车辆：\{trip.plate_no} \{trip.vehicle_brand} \{trip.vehicle_model}\n- 驾驶人：\{if trip.driver_name != "" { trip.driver_name } else { trip.applicant_name }}\n- 时段：\{format_datetime_cn(trip.start_at)} ~ \{format_datetime_cn(trip.end_at)}\{note_line}\n\n\{link}"
      if trip.applicant_id != user.userid {
        let _ = self.notify_user(
          trip.applicant_id,
          msg,
          operator_token=Some(user.token),
        )
      }
      self.refresh_badges(extra_user_ids=[trip.applicant_id])
      let atts = self.store.list_attachments(tid)
      let obj : Map[String, Json] = Map([])
      obj["trip"] = trip.to_json(attachments=Some(atts))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/trips/:id/reject
    if req.meth is @http.Post && action == "reject" {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let note = json_str(body, "approvalNote", "")
      let trip = self.store.reject_trip(tid, user, note)
      let link = build_open_trip_link(
        Some(trip.id),
        "查看派车单详情",
        app_id=self.config.app_id,
      )
      let msg = "**您的用车申请已被驳回**\n- 单号：\{trip.request_no}\n- 车辆：\{trip.plate_no}\n- 驳回原因：\{if note != "" { note } else { "暂无法派车" }}\n\n\{link}"
      if trip.applicant_id != user.userid {
        let _ = self.notify_user(
          trip.applicant_id,
          msg,
          operator_token=Some(user.token),
        )
      }
      self.refresh_badges(extra_user_ids=[trip.applicant_id])
      let atts = self.store.list_attachments(tid)
      let obj : Map[String, Json] = Map([])
      obj["trip"] = trip.to_json(attachments=Some(atts))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/trips/:id/cancel
    if req.meth is @http.Post && action == "cancel" {
      drain_body(body_reader)
      let trip = self.store.cancel_trip(tid, user)
      self.refresh_badges(extra_user_ids=[trip.applicant_id])
      let atts = self.store.list_attachments(tid)
      let obj : Map[String, Json] = Map([])
      obj["trip"] = trip.to_json(attachments=Some(atts))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/trips/:id/checkout
    if req.meth is @http.Post && action == "checkout" {
      let body = read_optional_json_object(body_reader)
      let start_odo : Int32? = match body.get("startOdometer") {
        Some(Number(v, ..)) => Some(v.to_int())
        Some(String(s)) if s.trim().to_owned() != "" =>
          Some(@string.parse_int(s.trim().to_owned()) catch { _ => -1 })
        _ => None
      }
      let trip = self.store.checkout_trip(
        tid,
        user,
        start_odo,
        json_str(body, "checkoutNote", ""),
      )
      self.refresh_badges(extra_user_ids=[trip.applicant_id])
      let atts = self.store.list_attachments(tid)
      let obj : Map[String, Json] = Map([])
      obj["trip"] = trip.to_json(attachments=Some(atts))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/trips/:id/return
    if req.meth is @http.Post && action == "return" {
      let body = read_optional_json_object(body_reader)
      let end_odo = match body.get("endOdometer") {
        Some(Number(v, ..)) => v.to_int()
        Some(String(s)) if s.trim().to_owned() != "" =>
          @string.parse_int(s.trim().to_owned()) catch { _ => -1 }
        _ => raise @plugin_kit.BadRequest("MISSING_ODOMETER", "请录入还车结束里程")
      }
      let trip = self.store.return_trip(
        tid,
        user,
        end_odo,
        json_double(body, "parkingFee", 0.0),
        json_double(body, "tollFee", 0.0),
        json_double(body, "fuelFee", 0.0),
        json_str(body, "vehicleCondition", "normal"),
        json_str(body, "returnNote", ""),
      )
      // If vehicle damaged, alert fleet admins
      if trip.vehicle_condition == "damaged" {
        let link = build_open_trip_link(
          Some(trip.id),
          "查看受损还车记录",
          app_id=self.config.app_id,
        )
        let msg = "**还车车况受损预警**\n- 车辆：\{trip.plate_no}（已自动切换为维修中）\n- 单号：\{trip.request_no}\n- 用车人：\{trip.applicant_name}\n- 本次里程：\{trip.trip_distance_km} km\n- 车况说明：\{trip.return_note}\n\n\{link}"
        for aid in self.all_admin_ids() {
          let _ = self.notify_user(aid, msg, operator_token=Some(user.token))
        }
      }
      self.refresh_badges(extra_user_ids=[trip.applicant_id])
      let atts = self.store.list_attachments(tid)
      let obj : Map[String, Json] = Map([])
      obj["trip"] = trip.to_json(attachments=Some(atts))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/trips/:id/attachments
    if req.meth is @http.Post && action == "attachments" {
      let trip = match self.store.get_trip(tid) {
        Some(t) => t
        None => raise @plugin_kit.NotFound("派车单不存在")
      }
      if !user.is_admin && trip.applicant_id != user.userid {
        raise @plugin_kit.Forbidden("无权上传该派车单的车况照片")
      }
      let ct = header_val(req.headers, "content-type")
      let mut filename = ""
      let mut mime = ""
      let mut stage = "return"
      let mut raw_bytes : Bytes = b""

      if ct.to_lower().contains("multipart/form-data") {
        let body_bytes = @plugin_kit.read_body_bytes(
          body_reader,
          @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        )
        let parts = @plugin_kit.parse_multipart(ct, body_bytes)
        for p in parts {
          if p.name == "stage" {
            let s = @utf8.decode(p.data) catch { _ => "return" }
            stage = normalize_attachment_stage(s)
          } else if p.filename is Some(fname) && fname != "" {
            filename = fname
            mime = p.content_type
            raw_bytes = p.data
          }
        }
      } else {
        let body = read_optional_json_object(
          body_reader,
          max_bytes=16 * 1024 * 1024,
        )
        filename = json_str(body, "filename", "")
        mime = json_str(body, "mime", "")
        stage = normalize_attachment_stage(json_str(body, "stage", "return"))
        let b64 = json_str(body, "contentBase64", "")
        if b64 == "" {
          raise @plugin_kit.BadRequest("EMPTY_FILE", "缺少文件内容")
        }
        raw_bytes = match @plugin_kit.base64_decode(b64) {
          Some(b) => b
          None =>
            raise @plugin_kit.BadRequest("INVALID_BASE64", "照片 Base64 编码无效")
        }
      }

      if raw_bytes.length() == 0 {
        raise @plugin_kit.BadRequest("EMPTY_FILE", "上传照片不能为空")
      }

      // Strict photo whitelist validation (blocks .svg/.html/.js XSS uploads with HTTP 400)
      let validated = match
        @plugin_kit.validate_upload(
          filename,
          mime,
          raw_bytes,
          allowed_exts=allowed_photo_exts(),
          max_bytes=10 * 1024 * 1024,
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }

      let att_id = "att-" + @plugin_kit.random_hex(8)
      let stored_name = "\{att_id}\{validated.ext}"
      let stored_path = "\{self.config.uploads_dir}/\{stored_name}"
      @fs.write_file(stored_path, raw_bytes) catch {
        e =>
          raise @plugin_kit.Internal(
            "保存照片失败: \{@debug.to_string(e)}",
          )
      }

      let att : TripAttachment = {
        id: att_id,
        trip_id: tid,
        stage,
        filename: validated.filename,
        mime: validated.content_type,
        size_bytes: validated.size,
        stored_path,
        uploaded_by: user.userid,
        created_at: @plugin_kit.now_ms(),
      }
      self.store.insert_attachment(att)
      let obj : Map[String, Json] = Map([])
      obj["attachment"] = att.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }
  }

  // =========================================================================
  // Attachments Sign (60s One-Time Short Link) & Delete
  // =========================================================================
  if n == 4 && segs[1] == "attachments" && segs[3] == "sign" && req.meth is @http.Post {
    let att_id = segs[2]
    let body = read_optional_json_object(body_reader)
    let inline = json_bool(body, "inline", true)
    let att = match self.store.get_attachment(att_id) {
      Some(a) => a
      None => raise @plugin_kit.NotFound("附件不存在")
    }
    let token = self.downloads.create_file(
      att.filename,
      att.stored_path,
      mime=att.mime,
      inline~,
      ttl_ms=@plugin_kit.DEFAULT_SHORT_LINK_TTL_MS,
    )
    let obj : Map[String, Json] = Map([])
    obj["token"] = Json::string(token)
    obj["url"] = Json::string("/apps/fleet/api/downloads/\{token}")
    obj["filename"] = Json::string(att.filename)
    obj["mime"] = Json::string(att.mime)
    obj["expiresInSeconds"] = Json::number(60.0)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  if n == 3 && segs[1] == "attachments" && req.meth is @http.Delete {
    drain_body(body_reader)
    let att_id = segs[2]
    let att = match self.store.get_attachment(att_id) {
      Some(a) => a
      None => raise @plugin_kit.NotFound("附件不存在")
    }
    if !user.is_admin && att.uploaded_by != user.userid {
      raise @plugin_kit.Forbidden("无权删除他人上传的照片")
    }
    let _ = self.store.delete_attachment(att_id)
    @fs.remove(att.stored_path) catch { _ => () }
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // =========================================================================
  // Cost Records & Per-Vehicle Monthly Cost Analytics
  // =========================================================================
  if n == 2 && segs[1] == "costs" {
    if req.meth is @http.Get {
      drain_body(body_reader)
      let month = query_str(query, "month", format_month_cn(@plugin_kit.now_ms()))
      let vehicle_id = query_str(query, "vehicleId", "")
      let record_type = query_str(query, "recordType", "all")
      let items = self.store.list_cost_records(month~, vehicle_id~, record_type~)
      let summary = self.store.compute_vehicle_monthly_costs(month)
      let obj : Map[String, Json] = Map([])
      obj["month"] = Json::string(month)
      obj["items"] = Json::array(items.map(fn(c) { c.to_json() }))
      obj["summary"] = Json::array(summary.map(fn(s) { s.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let id = "cost-" + @plugin_kit.random_hex(6)
      let rec = self.store.create_cost_record(
        id,
        json_str(body, "vehicleId", ""),
        json_str(body, "recordType", "fuel"),
        json_str(body, "recordDate", format_date_cn(@plugin_kit.now_ms())),
        json_double(body, "amount", 0.0),
        json_int(body, "odometer", 0),
        json_double(body, "energyQty", 0.0),
        json_str(body, "vendor", ""),
        json_int(body, "driverId", user.userid),
        json_str(body, "driverName", user.nickname),
        json_int(body, "violationPoints", 0),
        json_str(body, "tripId", ""),
        json_str(body, "notes", ""),
        user,
      )
      self.refresh_badges()
      let obj : Map[String, Json] = Map([])
      obj["record"] = rec.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }
  }

  if n == 3 && segs[1] == "costs" {
    let cid = segs[2]
    if req.meth is @http.Put {
      let body = read_optional_json_object(body_reader)
      let existing = match self.store.get_cost_record(cid) {
        Some(c) => c
        None => raise @plugin_kit.NotFound("费用记录不存在")
      }
      if !user.is_admin && existing.created_by != user.userid {
        raise @plugin_kit.Forbidden("无权修改他人的费用记录")
      }
      let rec = self.store.update_cost_record(
        cid,
        json_str(body, "vehicleId", existing.vehicle_id),
        json_str(body, "recordType", existing.record_type),
        json_str(body, "recordDate", existing.record_date),
        json_double(body, "amount", existing.amount),
        json_int(body, "odometer", existing.odometer),
        json_double(body, "energyQty", existing.energy_qty),
        json_str(body, "vendor", existing.vendor),
        json_int(body, "driverId", existing.driver_id),
        json_str(body, "driverName", existing.driver_name),
        json_int(body, "violationPoints", existing.violation_points),
        json_str(body, "notes", existing.notes),
      )
      let obj : Map[String, Json] = Map([])
      obj["record"] = rec.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth is @http.Delete {
      drain_body(body_reader)
      let existing = match self.store.get_cost_record(cid) {
        Some(c) => c
        None => raise @plugin_kit.NotFound("费用记录不存在")
      }
      if !user.is_admin && existing.created_by != user.userid {
        raise @plugin_kit.Forbidden("无权删除他人的费用记录")
      }
      self.store.delete_cost_record(cid)
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
  }

  // =========================================================================
  // Alerts & Settings
  // =========================================================================
  if req.meth is @http.Get && n == 2 && segs[1] == "alerts" {
    drain_body(body_reader)
    let now = @plugin_kit.now_ms()
    let (alerts, vehicle_count) = self.store.list_all_alerts(now)
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(alerts.map(fn(a) { a.to_json() }))
    obj["vehicleCount"] = Json::number(vehicle_count.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  if req.meth is @http.Post && n == 3 && segs[1] == "alerts" && segs[2] == "push" {
    require_admin(user)
    drain_body(body_reader)
    let (count, pushed) = self.run_alert_scan(
      auto_push=true,
      force_push=true,
      operator_token=Some(user.token),
    )
    let obj : Map[String, Json] = Map([])
    obj["alertCount"] = Json::number(count.to_double())
    obj["pushed"] = Json::boolean(pushed)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  if n == 2 && segs[1] == "settings" {
    if req.meth is @http.Get {
      drain_body(body_reader)
      let settings = self.store.get_settings(self.config.default_alert_dialog_id)
      let obj : Map[String, Json] = Map([])
      obj["settings"] = settings.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
    if req.meth is @http.Put {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let current = self.store.get_settings(self.config.default_alert_dialog_id)
      let updated = self.store.update_settings(
        json_int(body, "alertDialogId", current.alert_dialog_id),
        json_str(body, "alertDialogName", current.alert_dialog_name),
        json_int(body, "alertDaysBefore", current.alert_days_before),
        json_int(body, "alertKmBefore", current.alert_km_before),
      )
      self.refresh_badges()
      let obj : Map[String, Json] = Map([])
      obj["settings"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }
  }

  // =========================================================================
  // Exports (60s One-Time Short Link for Dual-Sheet .xlsx)
  // =========================================================================
  if req.meth is @http.Post && n == 2 && segs[1] == "exports" {
    let body = read_optional_json_object(body_reader, max_bytes=16 * 1024 * 1024)
    let filename = @plugin_kit.sanitize_filename(
      json_str(body, "filename", "fleet-report.xlsx"),
      fallback="fleet-report.xlsx",
    )
    let b64 = json_str(body, "contentBase64", "")
    let mime = json_str(
      body,
      "mime",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    if b64 == "" {
      raise @plugin_kit.BadRequest("EMPTY_EXPORT", "导出内容不能为空")
    }
    let token = self.downloads.create_base64(
      filename,
      b64,
      mime~,
      inline=false,
      ttl_ms=@plugin_kit.DEFAULT_SHORT_LINK_TTL_MS,
    )
    let obj : Map[String, Json] = Map([])
    obj["token"] = Json::string(token)
    obj["url"] = Json::string("/apps/fleet/api/downloads/\{token}")
    obj["filename"] = Json::string(filename)
    obj["expiresInSeconds"] = Json::number(60.0)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口路径不存在: \{req.path}")
}
