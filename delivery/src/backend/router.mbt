///|
/// Shared application state and HTTP router for the Proof of Delivery MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_user_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : ((String?) -> Array[DepartmentLite])?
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
    notify_user_hook: None,
    badge_hook: None,
    departments_hook: None,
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
pub fn AppState::set_notify_user_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_user_hook = hook
}

///|
pub fn AppState::set_badge_hook(
  self : AppState,
  hook : ((Int32, Int32) -> Unit)?,
) -> Unit {
  self.badge_hook = hook
}

///|
pub fn AppState::set_departments_hook(
  self : AppState,
  hook : ((String?) -> Array[DepartmentLite])?,
) -> Unit {
  self.departments_hook = hook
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
fn header_content_type(
  headers : Map[@http.CaseInsensitiveString, String],
) -> String {
  headers.get(@http.CaseInsensitiveString("content-type")).unwrap_or("")
}

///|
fn is_image_upload(ext : String, mime : String) -> Bool {
  mime.has_prefix("image/") ||
  ext == ".jpg" ||
  ext == ".jpeg" ||
  ext == ".png" ||
  ext == ".webp"
}

///|
fn parse_pod_submit_input(
  body : Map[String, Json],
) -> PodSubmitInput {
  let lines : Array[PodLineInput] = []
  if body.get("lines") is Some(Array(arr)) {
    for item in arr {
      if item is Object(lm) {
        lines.push({
          line_id: json_str(lm, "lineId", ""),
          signed_qty: json_int(lm, "signedQty", 0),
          rejected_qty: json_int(lm, "rejectedQty", 0),
          shortage_qty: json_int(lm, "shortageQty", 0),
          damaged_qty: json_int(lm, "damagedQty", 0),
          redelivery_qty: json_int(lm, "redeliveryQty", 0),
          exception_reason: json_str(lm, "exceptionReason", ""),
        })
      }
    }
  }
  {
    dispatch_version: json_int(body, "dispatchVersion", 0),
    device_event_id: json_str(body, "deviceEventId", ""),
    signer_name: json_str(body, "signerName", ""),
    signer_relation: json_str(body, "signerRelation", "self"),
    is_proxy_sign: json_bool(body, "isProxySign", false),
    proxy_reason: json_str(body, "proxyReason", ""),
    signature_data: json_str(body, "signatureData", ""),
    photo_ids: json_str_array(body, "photoIds"),
    notes: json_str(body, "notes", ""),
    lines,
  }
}

///|
fn parse_stop_lines_spec(
  body : Map[String, Json],
) -> Array[(String, String, String, Int64, Int32)] {
  let out : Array[(String, String, String, Int64, Int32)] = []
  if body.get("lines") is Some(Array(arr)) {
    for item in arr {
      if item is Object(lm) {
        let sku = json_str(lm, "sku", "")
        let name = json_str(lm, "itemName", "")
        let unit = json_str(lm, "unit", "件")
        let price = json_i64(lm, "unitPriceCents", 0L)
        let qty = json_int(lm, "dispatchedQty", 0)
        if sku != "" && qty > 0 {
          out.push((sku, if name == "" { sku } else { name }, unit, price, qty))
        }
      }
    }
  }
  out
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
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  let db_roles = self.store.get_user_roles(u.userid)
  let is_dispatcher = u.is_admin ||
    self.config.dispatcher_user_ids.contains(u.userid) ||
    db_roles.contains("dispatcher")
  let is_clerk = u.is_admin ||
    self.config.clerk_user_ids.contains(u.userid) ||
    db_roles.contains("clerk")
  let is_driver = u.is_admin ||
    self.config.driver_user_ids.contains(u.userid) ||
    db_roles.contains("driver") ||
    (!is_dispatcher && !is_clerk)

  if u.is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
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
    is_dispatcher,
    is_driver,
    is_clerk,
    token: u.token,
  }
}

///|
fn method_to_string(m : @http.RequestMethod) -> String {
  match m {
    Get => "GET"
    Post => "POST"
    Put => "PUT"
    Delete => "DELETE"
    Patch => "PATCH"
    Head => "HEAD"
    Options => "OPTIONS"
    _ => "OTHER"
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/delivery/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/delivery/api/") {
    return pathname[14:].to_owned()
  }
  pathname
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let meth = method_to_string(req.meth)
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = normalize_api_pathname(raw_path)

  if meth == "OPTIONS" {
    drain_body(body_reader)
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra[@http.CaseInsensitiveString("access-control-allow-methods")] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    extra[@http.CaseInsensitiveString("access-control-allow-headers")] = "Authorization, Content-Type"
    @plugin_kit.send_text(conn, 204, "", extra_headers=extra)
    return
  }

  // Static SPA files (non-/api routes, including /p/:token public POD page)
  if !path.has_prefix("/api/") && path != "/api" {
    drain_body(body_reader)
    let is_head = meth == "HEAD"
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/delivery",
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(path)

  // Public unauthenticated endpoints
  if segs.length() == 2 && segs[0] == "api" && segs[1] == "health" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["app"] = Json::string("delivery")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  if segs.length() == 3 && segs[0] == "api" && segs[1] == "downloads" {
    drain_body(body_reader)
    self.downloads.serve(segs[2], conn, consume=false, is_head=meth == "HEAD")
    return
  }

  // Public customer POD portal: GET /api/public/pod/:token & POST /api/public/pod/:token/sign
  if segs.length() >= 4 && segs[0] == "api" && segs[1] == "public" && segs[2] == "pod" {
    let raw_token = segs[3]
    if meth == "GET" && segs.length() == 4 {
      drain_body(body_reader)
      try {
        let (grant, stop) = self.store.resolve_public_share_token(raw_token)
        let pod_json = build_single_stop_pod_json(stop, [], is_public=true)
        let obj : Map[String, Json] = Map([])
        obj["pod"] = pod_json
        obj["expiresAt"] = Json::string(grant.expires_at)
        obj["canSign"] = Json::boolean(
          stop.status != "cleared" && stop.status != "delivered",
        )
        obj["requiresVerifyCode"] = Json::boolean(true)
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra[@http.CaseInsensitiveString("cache-control")] = "no-store, private"
        extra[@http.CaseInsensitiveString("referrer-policy")] = "no-referrer"
        @plugin_kit.send_json(conn, 200, Json::object(obj), extra_headers=extra)
      } catch {
        e => send_err(conn, @plugin_kit.to_api_fail(e))
      }
      return
    }
    if meth == "POST" && segs.length() == 5 && segs[4] == "sign" {
      try {
        let body = read_optional_json_object(body_reader)
        let (grant, stop) = self.store.resolve_public_share_token(raw_token)
        let submitted_code = json_str(body, "verifyCode", "").trim().to_owned()
        if submitted_code == "" ||
          !@plugin_kit.constant_time_eq_str(submitted_code, grant.verify_code) {
          raise @plugin_kit.Forbidden("核验码不正确，请核对短信或收货人手机号后四位")
        }
        let pod_inp = parse_pod_submit_input(body)
        let customer_actor : AuthUser = {
          userid: 0,
          nickname: if pod_inp.signer_name != "" {
            "客户:" + pod_inp.signer_name
          } else {
            "外部客户"
          },
          email: "",
          avatar: "",
          is_admin: false,
          is_dispatcher: false,
          is_driver: false,
          is_clerk: false,
          token: "",
        }
        let (updated_stop, idempotent) = self.store.submit_pod(
          stop.id,
          pod_inp,
          customer_actor,
          is_customer_portal=true,
        )
        if !idempotent {
          self.store.increment_share_use(grant.id)
        }
        let obj : Map[String, Json] = Map([])
        obj["pod"] = build_single_stop_pod_json(updated_stop, [], is_public=true)
        obj["idempotent"] = Json::boolean(idempotent)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      } catch {
        e => send_err(conn, @plugin_kit.to_api_fail(e))
      }
      return
    }
  }

  // Authenticated API routes
  try {
    let user = self.authenticate_request(req.headers)
    self.dispatch_api(meth, segs, query, req.headers, body_reader, conn, user)
  } catch {
    e => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(e))
    }
  }
}

///|
async fn AppState::dispatch_api(
  self : AppState,
  meth : String,
  segs : Array[String],
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  user : AuthUser,
) -> Unit raise {
  if segs.length() < 2 || segs[0] != "api" {
    drain_body(body_reader)
    raise @plugin_kit.NotFound("接口不存在")
  }

  match (meth, segs.length(), segs[1]) {
    // GET /api/me
    ("GET", 2, "me") => {
      drain_body(body_reader)
      let badge = self.store.pending_badge_count_for_user(
        user.userid,
        user.can_view_all(),
      )
      let obj : Map[String, Json] = Map([])
      obj["user"] = user.to_json()
      obj["pendingBadgeCount"] = Json::number(badge.to_double())
      obj["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/dashboard
    ("GET", 2, "dashboard") => {
      drain_body(body_reader)
      let date = query.get("date").unwrap_or("")
      let dash = self.store.build_dashboard(user, route_date=date)
      @plugin_kit.send_json(conn, 200, dash)
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated search contract §1.5)
    ("GET", 2, "unified-search") => {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => {
          let t = v.trim().to_owned()
          if t != "" { t } else { query.get("q").unwrap_or("").trim().to_owned() }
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
      let lang_header = headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")
      let res = self.store.unified_search(
        user,
        raw_term,
        limit~,
        offset~,
        is_en~,
      )
      @plugin_kit.send_json(conn, 200, res)
    }

    // GET /api/my/stops (OpenAPI: listMyStops)
    ("GET", 3, "my") if segs[2] == "stops" => {
      drain_body(body_reader)
      let date = query.get("date").unwrap_or("")
      let stops = if user.can_view_all() && query.get("scope").unwrap_or("") == "all" {
        let all_routes = self.store.list_routes(route_date=date)
        let flat : Array[DeliveryStop] = []
        for r in all_routes {
          for s in r.stops {
            flat.push(s)
          }
        }
        flat
      } else {
        self.store.list_stops_for_driver(user.userid, route_date=date)
      }
      let obj : Map[String, Json] = Map([])
      obj["stops"] = Json::array(stops.map(fn(s) { s.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/routes
    ("GET", 2, "routes") => {
      drain_body(body_reader)
      let date = query.get("date").unwrap_or("")
      let status = query.get("status").unwrap_or("")
      let routes = if user.can_view_all() {
        self.store.list_routes(route_date=date, status=status)
      } else {
        self.store.list_routes(
          route_date=date,
          status=status,
          driver_user_id=user.userid,
        )
      }
      let obj : Map[String, Json] = Map([])
      obj["routes"] = Json::array(routes.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/routes or POST /api/routes/draft (OpenAPI: draftRoute)
    ("POST", 2, "routes") => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可创建配送线路")
      }
      let body = read_optional_json_object(body_reader)
      let title = json_str(body, "title", "").trim().to_owned()
      if title == "" {
        raise @plugin_kit.BadRequest("MISSING_TITLE", "请填写线路名称")
      }
      let rdate = {
        let d = json_str(body, "routeDate", "").trim().to_owned()
        if d == "" { @plugin_kit.format_date_utc(@plugin_kit.now_ms()) } else { d }
      }
      let route = self.store.create_route(
        title,
        rdate,
        json_int(body, "depotDepartmentId", 0),
        json_str(body, "depotName", ""),
        json_str(body, "zone", ""),
        json_int(body, "driverUserId", 0),
        json_str(body, "driverName", ""),
        json_str(body, "vehicleNo", ""),
        json_str(body, "notes", ""),
        json_str(body, "status", "draft"),
        json_bool(body, "isTemplate", false),
        json_str(body, "templateName", ""),
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["route"] = route.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    ("POST", 3, "routes") if segs[2] == "draft" => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可生成草稿线路")
      }
      let body = read_optional_json_object(body_reader)
      let title = {
        let t = json_str(body, "title", "").trim().to_owned()
        if t == "" { "AI 草稿配送线路" } else { t }
      }
      let rdate = {
        let d = json_str(body, "routeDate", "").trim().to_owned()
        if d == "" { @plugin_kit.format_date_utc(@plugin_kit.now_ms()) } else { d }
      }
      let route = self.store.create_route(
        title,
        rdate,
        json_int(body, "depotDepartmentId", 0),
        json_str(body, "depotName", "默认发运仓"),
        json_str(body, "zone", ""),
        json_int(body, "driverUserId", 0),
        json_str(body, "driverName", ""),
        json_str(body, "vehicleNo", ""),
        json_str(body, "notes", "草稿路线，请调度员复核后派单"),
        "draft",
        false,
        "",
        user,
      )
      if body.get("stops") is Some(Array(stop_arr)) {
        for s_item in stop_arr {
          if s_item is Object(sm) {
            let lines = parse_stop_lines_spec(sm)
            if lines.length() > 0 {
              let _ = self.store.add_stop_with_consignment(
                route.id,
                json_str(sm, "customerName", "客户"),
                json_str(sm, "contactName", ""),
                json_str(sm, "contactPhone", ""),
                json_str(sm, "address", ""),
                json_str(sm, "zone", ""),
                json_str(sm, "timeWindowStart", "09:00"),
                json_str(sm, "timeWindowEnd", "18:00"),
                json_str(sm, "orderNo", "ORD-DRAFT"),
                json_i64(sm, "amountCents", 0L),
                json_int(sm, "splitSeq", 1),
                json_str(sm, "notes", ""),
                lines,
                user,
              )
            }
          }
        }
      }
      let refreshed = self.store.get_route(route.id).unwrap_or(route)
      let obj : Map[String, Json] = Map([])
      obj["route"] = refreshed.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/routes/:id
    ("GET", 3, "routes") => {
      drain_body(body_reader)
      let route = match self.store.get_route(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("线路不存在")
      }
      if !user.can_view_all() && route.driver_user_id != user.userid {
        raise @plugin_kit.Forbidden("无权查看非本人分派的配送线路")
      }
      let obj : Map[String, Json] = Map([])
      obj["route"] = route.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/routes/:id/dispatch
    ("POST", 4, "routes") if segs[3] == "dispatch" => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可执行派单")
      }
      let body = read_optional_json_object(body_reader)
      let driver_id = json_int(body, "driverUserId", 0)
      let driver_name = json_str(body, "driverName", "")
      let vehicle_no = json_str(body, "vehicleNo", "")
      let route = self.store.dispatch_route(
        segs[2],
        driver_id,
        driver_name,
        vehicle_no,
        user,
      )
      if driver_id > 0 {
        let q : Map[String, String] = Map([])
        q["tab"] = "today"
        let _ = self.notify_user_dm(
          driver_id,
          "新配送线路派单通知",
          ["线路号：\{route.route_no}", "线路：\{route.title}", "停靠点数：\{route.stops.length()}"],
          "查看今日线路",
          q,
          operator_token=Some(user.token),
        )
      }
      let obj : Map[String, Json] = Map([])
      obj["route"] = route.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/routes/:id/reassign
    ("POST", 4, "routes") if segs[3] == "reassign" => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可改派线路")
      }
      let body = read_optional_json_object(body_reader)
      let (route, rec) = self.store.reassign_route(
        segs[2],
        json_int(body, "driverUserId", 0),
        json_str(body, "driverName", ""),
        json_str(body, "vehicleNo", ""),
        json_str(body, "reason", ""),
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["route"] = route.to_json()
      obj["reassignment"] = rec.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/routes/:id/reorder
    ("POST", 4, "routes") if segs[3] == "reorder" => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可调整站序")
      }
      let body = read_optional_json_object(body_reader)
      let stop_ids = json_str_array(body, "stopIds")
      let route = self.store.reorder_route_stops(segs[2], stop_ids, user)
      let obj : Map[String, Json] = Map([])
      obj["route"] = route.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/routes/:id/clone
    ("POST", 4, "routes") if segs[3] == "clone" => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可复用线路模板")
      }
      let body = read_optional_json_object(body_reader)
      let new_date = {
        let d = json_str(body, "routeDate", "").trim().to_owned()
        if d == "" { @plugin_kit.format_date_utc(@plugin_kit.now_ms()) } else { d }
      }
      let route = self.store.clone_route_template(
        segs[2],
        new_date,
        json_str(body, "title", ""),
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["route"] = route.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/routes/:id/close
    ("POST", 4, "routes") if segs[3] == "close" => {
      drain_body(body_reader)
      if !user.can_review() {
        raise @plugin_kit.Forbidden("仅调度员、文员复核或管理员可关闭线路")
      }
      let route = self.store.close_route(segs[2], user)
      let obj : Map[String, Json] = Map([])
      obj["route"] = route.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/routes/:id/manifest
    ("GET", 4, "routes") if segs[3] == "manifest" => {
      drain_body(body_reader)
      let route = match self.store.get_route(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("线路不存在")
      }
      if !user.can_view_all() && route.driver_user_id != user.userid {
        raise @plugin_kit.Forbidden("无权查看装车清单")
      }
      let obj : Map[String, Json] = Map([])
      obj["route"] = route.to_json()
      obj["generatedAt"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/routes/:id/stops
    ("POST", 4, "routes") if segs[3] == "stops" => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可追加站点或订单")
      }
      let body = read_optional_json_object(body_reader)
      let lines = parse_stop_lines_spec(body)
      let stop = self.store.add_stop_with_consignment(
        segs[2],
        json_str(body, "customerName", ""),
        json_str(body, "contactName", ""),
        json_str(body, "contactPhone", ""),
        json_str(body, "address", ""),
        json_str(body, "zone", ""),
        json_str(body, "timeWindowStart", "09:00"),
        json_str(body, "timeWindowEnd", "18:00"),
        json_str(body, "orderNo", ""),
        json_i64(body, "amountCents", 0L),
        json_int(body, "splitSeq", 1),
        json_str(body, "notes", ""),
        lines,
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["stop"] = stop.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/stops/:id
    ("GET", 3, "stops") => {
      drain_body(body_reader)
      let stop = match self.store.get_stop(segs[2]) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("停靠点不存在")
      }
      if !user.can_view_all() && stop.driver_user_id != user.userid {
        raise @plugin_kit.Forbidden("无权查看非本人分派的停靠点")
      }
      let files = self.store.list_files_for_stop(stop.id)
      let obj : Map[String, Json] = Map([])
      obj["stop"] = stop.to_json()
      obj["files"] = Json::array(files.map(fn(f) { f.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/stops/:id/pod (OpenAPI: getPodStatus — strict single-stop isolation!)
    ("GET", 4, "stops") if segs[3] == "pod" => {
      drain_body(body_reader)
      let stop = match self.store.get_stop(segs[2]) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("停靠点不存在")
      }
      if !user.can_view_all() && stop.driver_user_id != user.userid {
        raise @plugin_kit.Forbidden("无权查看该停靠点回单")
      }
      let files = self.store.list_files_for_stop(stop.id)
      let obj : Map[String, Json] = Map([])
      obj["pod"] = build_single_stop_pod_json(stop, files, is_public=false)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/stops/:id/reassign
    ("POST", 4, "stops") if segs[3] == "reassign" => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可改派站点")
      }
      let body = read_optional_json_object(body_reader)
      let (stop, rec) = self.store.reassign_stop(
        segs[2],
        json_int(body, "driverUserId", 0),
        json_str(body, "driverName", ""),
        json_str(body, "reason", ""),
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["stop"] = stop.to_json()
      obj["reassignment"] = rec.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/stops/:id/load-scan
    ("POST", 4, "stops") if segs[3] == "load-scan" => {
      let body = read_optional_json_object(body_reader)
      let stop = self.store.load_scan_stop(
        segs[2],
        json_str(body, "scanCode", ""),
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["stop"] = stop.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/stops/:id/arrive
    ("POST", 4, "stops") if segs[3] == "arrive" => {
      drain_body(body_reader)
      let stop = self.store.arrive_stop(segs[2], user)
      let obj : Map[String, Json] = Map([])
      obj["stop"] = stop.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/stops/:id/pod (Idempotent + dispatch_version protected POD submit)
    ("POST", 4, "stops") if segs[3] == "pod" => {
      let body = read_optional_json_object(body_reader)
      let inp = parse_pod_submit_input(body)
      let (stop, idempotent) = self.store.submit_pod(
        segs[2],
        inp,
        user,
        is_customer_portal=false,
      )
      let obj : Map[String, Json] = Map([])
      obj["stop"] = stop.to_json()
      obj["idempotent"] = Json::boolean(idempotent)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/stops/:id/redeliver
    ("POST", 4, "stops") if segs[3] == "redeliver" => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可安排重投")
      }
      let body = read_optional_json_object(body_reader)
      let target_route_id = json_str(body, "targetRouteId", "")
      let new_stop = self.store.schedule_redelivery(segs[2], target_route_id, user)
      let obj : Map[String, Json] = Map([])
      obj["stop"] = new_stop.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/stops/:id/amendment
    ("POST", 4, "stops") if segs[3] == "amendment" => {
      if !user.can_review() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅文员复核、调度或管理员可追加争议更正记录")
      }
      let body = read_optional_json_object(body_reader)
      let inp = parse_pod_submit_input(body)
      let reason = json_str(body, "reason", "")
      let stop = self.store.append_dispute_amendment(
        segs[2],
        reason,
        inp.lines,
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["stop"] = stop.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/stops/:id/shares
    ("GET", 4, "stops") if segs[3] == "shares" => {
      drain_body(body_reader)
      if !user.can_review() {
        raise @plugin_kit.Forbidden("无权查看分享令牌列表")
      }
      let list = self.store.list_share_grants_for_stop(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["shares"] = Json::array(list.map(fn(s) { s.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/stops/:id/share
    ("POST", 4, "stops") if segs[3] == "share" => {
      if !user.can_review() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度、文员或管理员可签发客户分享链接")
      }
      let body = read_optional_json_object(body_reader)
      let (grant, raw_token) = self.store.create_share_grant(
        segs[2],
        json_int(body, "ttlHours", 24),
        json_int(body, "maxUses", 20),
        json_str(body, "verifyCode", ""),
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["share"] = grant.to_json()
      obj["token"] = Json::string(raw_token)
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/shares/:id/revoke
    ("POST", 4, "shares") if segs[3] == "revoke" => {
      drain_body(body_reader)
      if !user.can_review() {
        raise @plugin_kit.Forbidden("仅调度、文员或管理员可撤销分享链接")
      }
      self.store.revoke_share_grant(segs[2], user)
      let obj : Map[String, Json] = Map([])
      obj["revoked"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/returns/uncleared (OpenAPI: listUnclearedReturns)
    ("GET", 3, "returns") if segs[2] == "uncleared" => {
      drain_body(body_reader)
      if !user.can_view_all() {
        raise @plugin_kit.Forbidden("仅调度、文员或管理员可查看全局待返仓与异常队列")
      }
      let items = self.store.list_uncleared_exceptions()
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/returns/handoffs
    ("GET", 3, "returns") if segs[2] == "handoffs" => {
      drain_body(body_reader)
      if !user.can_view_all() {
        raise @plugin_kit.Forbidden("无权查看返仓销账记录")
      }
      let handoffs = self.store.list_return_handoffs()
      let obj : Map[String, Json] = Map([])
      obj["handoffs"] = Json::array(handoffs.map(fn(h) { h.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/returns/handoff
    ("POST", 3, "returns") if segs[2] == "handoff" => {
      if !user.can_review() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅文员复核、调度或管理员可执行返仓扫码销账")
      }
      let body = read_optional_json_object(body_reader)
      let (handoff, stop) = self.store.record_return_handoff(
        json_str(body, "lineId", ""),
        json_int(body, "qty", 0),
        json_str(body, "condition", "intact"),
        json_str(body, "scanCode", ""),
        json_str(body, "reason", ""),
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["handoff"] = handoff.to_json()
      obj["stop"] = stop.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/returns/export (Formula-injection safe UTF-8 BOM CSV for `returns` import)
    ("POST", 3, "returns") if segs[2] == "export" => {
      drain_body(body_reader)
      if !user.can_review() {
        raise @plugin_kit.Forbidden("仅文员复核、调度或管理员可导出退回明细")
      }
      let handoffs = self.store.list_return_handoffs()
      let csv = build_returns_export_csv(handoffs)
      let filename = "delivery-returns-\{@plugin_kit.format_date_utc(@plugin_kit.now_ms())}.csv"
      let dl_tok = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
        inline=false,
      )
      let obj : Map[String, Json] = Map([])
      obj["filename"] = Json::string(filename)
      obj["count"] = Json::number(handoffs.length().to_double())
      obj["downloadUrl"] = Json::string(
        "/apps/\{self.config.app_id}/api/downloads/\{dl_tok}",
      )
      obj["csv"] = Json::string(csv)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/lines/:id/resolve-loss
    ("POST", 4, "lines") if segs[3] == "resolve-loss" => {
      if !user.can_review() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度、文员复核或管理员可裁决少货/破损")
      }
      let body = read_optional_json_object(body_reader)
      let stop = self.store.resolve_line_loss(
        segs[2],
        json_int(body, "qty", 0),
        json_str(body, "resolution", ""),
        json_str(body, "note", ""),
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["stop"] = stop.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/import/csv
    ("POST", 3, "import") if segs[2] == "csv" => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可批量导入订单 CSV")
      }
      let body = read_optional_json_object(body_reader)
      let res = self.store.import_csv_orders(
        json_str(body, "routeId", ""),
        json_str(body, "csvText", ""),
        json_bool(body, "commit", false),
        user,
      )
      @plugin_kit.send_json(conn, 200, res)
    }

    // GET /api/pods
    ("GET", 2, "pods") => {
      drain_body(body_reader)
      let routes = if user.can_view_all() {
        self.store.list_routes()
      } else {
        self.store.list_routes(driver_user_id=user.userid)
      }
      let pods : Array[Json] = []
      for r in routes {
        for s in r.stops {
          if s.pod_no != "" {
            let files = self.store.list_files_for_stop(s.id)
            pods.push(build_single_stop_pod_json(s, files, is_public=false))
          }
        }
      }
      let obj : Map[String, Json] = Map([])
      obj["pods"] = Json::array(pods)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/templates & POST /api/templates
    ("GET", 2, "templates") => {
      drain_body(body_reader)
      let templates = self.store.list_address_templates()
      let obj : Map[String, Json] = Map([])
      obj["templates"] = Json::array(templates.map(fn(t) { t.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("POST", 2, "templates") => {
      if !user.can_dispatch() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅调度员或管理员可维护地址模板")
      }
      let body = read_optional_json_object(body_reader)
      let tpl = self.store.create_address_template(
        json_str(body, "name", ""),
        json_str(body, "customerName", ""),
        json_str(body, "contactName", ""),
        json_str(body, "contactPhone", ""),
        json_str(body, "address", ""),
        json_str(body, "zone", ""),
        json_str(body, "defaultWindowStart", "09:00"),
        json_str(body, "defaultWindowEnd", "18:00"),
      )
      let obj : Map[String, Json] = Map([])
      obj["template"] = tpl.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/reassignments & POST /api/reassignments/:id/task
    ("GET", 2, "reassignments") => {
      drain_body(body_reader)
      if !user.can_view_all() {
        raise @plugin_kit.Forbidden("无权查看改派记录")
      }
      let list = self.store.list_reassignments(
        route_id=query.get("routeId").unwrap_or(""),
      )
      let obj : Map[String, Json] = Map([])
      obj["reassignments"] = Json::array(list.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("POST", 4, "reassignments") if segs[3] == "task" => {
      let body = read_optional_json_object(body_reader)
      let task_id = json_int(body, "taskId", 0)
      let task_title = json_str(body, "taskTitle", "")
      if task_id <= 0 {
        raise @plugin_kit.BadRequest("INVALID_TASK_ID", "必须提供有效的任务 ID")
      }
      self.store.link_reassignment_task(segs[2], task_id, task_title)
      let obj : Map[String, Json] = Map([])
      obj["linked"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/analytics
    ("GET", 2, "analytics") => {
      drain_body(body_reader)
      if !user.can_view_all() {
        raise @plugin_kit.Forbidden("仅调度、文员或管理员可查看全局分析报表")
      }
      @plugin_kit.send_json(conn, 200, self.store.build_analytics())
    }

    // GET /api/audit-logs
    ("GET", 2, "audit-logs") => {
      drain_body(body_reader)
      if !user.can_view_all() {
        raise @plugin_kit.Forbidden("无权查看审计日志")
      }
      let logs = self.store.list_audit_logs(
        entity_type=query.get("entityType").unwrap_or(""),
        entity_id=query.get("entityId").unwrap_or(""),
      )
      let obj : Map[String, Json] = Map([])
      obj["logs"] = Json::array(logs.map(fn(l) { l.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/departments
    ("GET", 2, "departments") => {
      drain_body(body_reader)
      let depts = self.fetch_departments(Some(user.token))
      let obj : Map[String, Json] = Map([])
      obj["departments"] = Json::array(depts.map(fn(d) { d.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/uploads (Evidence photo / signature upload with sniffing guard)
    ("POST", 2, "uploads") => {
      let ct = header_content_type(headers)
      let raw_bytes = @plugin_kit.read_body_bytes(body_reader, 12 * 1024 * 1024)
      let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
      let mut file_part : @plugin_kit.MultipartPart? = None
      let mut stop_id = ""
      let mut route_id = ""
      let mut file_kind = "photo"
      for p in parts {
        if p.filename is Some(_) && p.data.length() > 0 {
          file_part = Some(p)
        } else {
          let val = @utf8.decode(p.data) catch { _ => "" }
          if p.name == "stopId" {
            stop_id = val.trim().to_owned()
          } else if p.name == "routeId" {
            route_id = val.trim().to_owned()
          } else if p.name == "fileKind" {
            file_kind = val.trim().to_owned()
          }
        }
      }
      let part = match file_part {
        Some(fp) => fp
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "请选择要上传的签收证据照片")
      }
      let orig_name = part.filename.unwrap_or("pod_photo.jpg")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          part.content_type,
          part.data,
          allowed_exts=[".jpg", ".jpeg", ".png", ".webp", ".pdf"],
          max_bytes=10 * 1024 * 1024,
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }
      let att_id = next_id("pf")
      let rand = @plugin_kit.random_hex(6)
      let storage_name = "\{att_id}_\{rand}\{validated.ext}"
      let full_path = "\{self.config.uploads_dir}/\{storage_name}"
      @fs.write_file(full_path, part.data) catch {
        e => raise @plugin_kit.Internal("保存附件失败: \{e}")
      }
      let sha = @plugin_kit.sha256_hex(part.data)
      let rec = self.store.save_upload(
        att_id,
        stop_id,
        route_id,
        file_kind,
        validated.filename,
        validated.ext,
        validated.content_type,
        validated.size,
        sha,
        storage_name,
        user.userid,
      )
      let obj : Map[String, Json] = Map([])
      obj["file"] = rec.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/uploads/:id/download
    ("GET", 4, "uploads") if segs[3] == "download" => {
      drain_body(body_reader)
      let rec = match self.store.get_upload(segs[2]) {
        Some(u) => u
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      if rec.uploaded_by != user.userid && !user.can_view_all() {
        raise @plugin_kit.Forbidden("无权查看他人上传的签收证据")
      }
      let full_path = "\{self.config.uploads_dir}/\{rec.storage_name}"
      let data = @fs.read_file(full_path).binary() catch {
        _ => raise @plugin_kit.NotFound("附件文件已丢失")
      }
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      let disp = if is_image_upload(rec.ext, rec.mime) {
        "inline"
      } else {
        "attachment"
      }
      extra[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
        disp,
        rec.filename,
      )
      @plugin_kit.send_bytes(
        conn,
        200,
        data,
        content_type=rec.mime,
        extra_headers=extra,
      )
    }

    _ => {
      drain_body(body_reader)
      raise @plugin_kit.NotFound("接口不存在")
    }
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  ) catch {
    _ => ()
  }
}
