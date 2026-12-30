///|
/// Shared application state and HTTP router for the Shop Floor MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  notify_user_hook : ((Int32, String) -> Bool)?
  badge_hook : ((Int32, Int32) -> Unit)?
  departments_hook : ((String?) -> Array[DepartmentLite])?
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
fn header_idempotency_key(
  headers : Map[@http.CaseInsensitiveString, String],
) -> String {
  headers
    .get(@http.CaseInsensitiveString("idempotency-key"))
    .unwrap_or("")
    .trim()
    .to_owned()
}

///|
fn parse_route_steps(body : Map[String, Json]) -> Array[RouteStepInput] {
  let out : Array[RouteStepInput] = []
  if body.get("steps") is Some(Array(arr)) {
    for idx, item in arr {
      if item is Object(sm) {
        out.push({
          step_seq: json_int(sm, "stepSeq", (idx + 1) * 10),
          step_code: json_str(sm, "stepCode", "OP\{(idx + 1) * 10}"),
          step_name: json_str(sm, "stepName", ""),
          station_code: json_str(sm, "stationCode", ""),
          station_name: json_str(sm, "stationName", ""),
          team_dept_id: json_int(sm, "teamDeptId", 0),
          team_name: json_str(sm, "teamName", ""),
          std_minutes_per_unit: json_int(sm, "stdMinutesPerUnit", 10),
          require_qa: json_bool(sm, "requireQa", false),
          allow_skip: json_bool(sm, "allowSkip", false),
          authorized_operator_ids: json_int_array(sm, "authorizedOperatorIds"),
        })
      }
    }
  }
  out
}

///|
fn parse_report_input(
  body : Map[String, Json],
  idem_header : String,
) -> ReportSubmitInput {
  let dev_evt = json_str(body, "deviceEventId", "").trim().to_owned()
  {
    op_id: json_str(body, "opId", ""),
    good_qty: json_int(body, "goodQty", 0),
    hold_qty: json_int(body, "holdQty", 0),
    scrap_qty: json_int(body, "scrapQty", 0),
    material_qty: json_int(body, "materialQty", 0),
    defect_code: json_str(body, "defectCode", ""),
    defect_reason: json_str(body, "defectReason", ""),
    photo_ids: json_str_array(body, "photoIds"),
    notes: json_str(body, "notes", ""),
    device_event_id: if dev_evt != "" { dev_evt } else { idem_header },
    op_version_snapshot: json_int(body, "opVersionSnapshot", 0),
    offline_sync: json_bool(body, "offlineSync", false),
    original_operator_id: json_int(body, "originalOperatorId", 0),
    shift_id: json_str(body, "shiftId", ""),
    shift_date: json_str(body, "shiftDate", ""),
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
  let is_planner = u.is_admin ||
    self.config.planner_user_ids.contains(u.userid) ||
    db_roles.contains("planner")
  let is_lead = u.is_admin ||
    self.config.lead_user_ids.contains(u.userid) ||
    db_roles.contains("lead")
  let is_qa = u.is_admin ||
    self.config.qa_user_ids.contains(u.userid) ||
    db_roles.contains("qa")
  let is_operator = u.is_admin ||
    self.config.operator_user_ids.contains(u.userid) ||
    db_roles.contains("operator") ||
    (!is_planner && !is_lead && !is_qa)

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
    is_planner,
    is_lead,
    is_qa,
    is_operator,
    token: u.token,
  }
}

///|
fn method_to_string(m : @http.RequestMethod) -> String {
  match m {
    Get => "GET"
    Head => "HEAD"
    Post => "POST"
    Put => "PUT"
    Delete => "DELETE"
    Patch => "PATCH"
    Options => "OPTIONS"
    _ => "OTHER"
  }
}

///|
fn query_int(query : Map[String, String], key : String, def : Int32) -> Int32 {
  match query.get(key) {
    Some(v) => @string.parse_int(v.trim().to_owned()) catch { _ => def }
    None => def
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/shopfloor/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/shopfloor/api/") {
    return pathname[15:].to_owned()
  }
  if pathname.has_prefix("/apps/shopfloor/downloads/") {
    return pathname[15:].to_owned()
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
  let method_str = method_to_string(req.meth)
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = normalize_api_pathname(raw_path)
  let segs = @plugin_kit.split_path_segments(path)

  // CORS preflight
  if method_str == "OPTIONS" {
    drain_body(body_reader)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Origin")] = "*"
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Methods")] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Headers")] = "Authorization, Content-Type, Idempotency-Key"
    @plugin_kit.send_text(conn, 204, "", extra_headers=hdrs)
    return
  }

  // Health check (unauthenticated)
  if path == "/api/health" && (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("shopfloor")
    obj["version"] = Json::string(self.config.version)
    obj["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Short-link file downloads
  if segs.length() == 2 && segs[0] == "downloads" && (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    self.downloads.serve(segs[1], conn, is_head=method_str == "HEAD")
    return
  }

  // Public read-only display board API (unauthenticated, token-protected, strictly sanitized)
  if segs.length() == 4 &&
    segs[0] == "api" &&
    segs[1] == "public" &&
    segs[2] == "board" &&
    method_str == "GET" {
    drain_body(body_reader)
    let passcode = query.get("passcode").unwrap_or("")
    try {
      let data = self.store.get_public_display_board(segs[3], passcode)
      let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
      hdrs[@http.CaseInsensitiveString("Cache-Control")] = "no-store, private"
      hdrs[@http.CaseInsensitiveString("Referrer-Policy")] = "no-referrer"
      @plugin_kit.send_json(conn, 200, data, extra_headers=hdrs)
    } catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // Non-API routes -> static SPA
  if !(segs.length() >= 1 && segs[0] == "api") {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/shopfloor",
      raw_path,
      method_str == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  // Authenticated API routes
  try {
    let user = self.authenticate_request(req.headers)
    self.dispatch_api(method_str, segs, query, req.headers, body_reader, conn, user)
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
  method_str : String,
  segs : Array[String],
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  user : AuthUser,
) -> Unit {
  let n = segs.length()

  // GET /api/me
  if n == 2 && segs[1] == "me" && method_str == "GET" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["user"] = user.to_json()
    obj["pendingBadge"] = Json::number(
      self.store
        .pending_badge_count_for_user(user.userid, user.can_lead() || user.can_qa())
        .to_double(),
    )
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/dashboard
  if n == 2 && segs[1] == "dashboard" && method_str == "GET" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_dashboard())
    return
  }

  // GET /api/departments
  if n == 2 && segs[1] == "departments" && method_str == "GET" {
    drain_body(body_reader)
    let depts = self.fetch_departments(Some(user.token))
    let obj : Map[String, Json] = Map([])
    obj["departments"] = Json::array(depts.map(fn(d) { d.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/scan?code=...
  if n == 2 && segs[1] == "scan" && method_str == "GET" {
    drain_body(body_reader)
    let code = query.get("code").unwrap_or("")
    let res = self.store.scan_lookup(code)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/wip
  if n == 2 && segs[1] == "wip" && method_str == "GET" {
    drain_body(body_reader)
    let dept = query_int(query, "teamDeptId", 0)
    @plugin_kit.send_json(conn, 200, self.store.get_wip_board(team_dept_id=dept))
    return
  }

  // Routes CRUD
  if n == 2 && segs[1] == "routes" && method_str == "GET" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["routes"] = Json::array(
      self.store.list_routes().map(fn(r) { r.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 2 && segs[1] == "routes" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let rt = self.store.create_route(
      json_str(body, "routeCode", ""),
      json_str(body, "productCode", ""),
      json_str(body, "productName", ""),
      json_str(body, "unit", "件"),
      json_str(body, "description", ""),
      parse_route_steps(body),
      user,
    )
    @plugin_kit.send_json(conn, 201, rt.to_json())
    return
  }
  if n == 4 && segs[1] == "routes" && segs[3] == "status" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let rt = self.store.toggle_route_status(
      segs[2],
      json_str(body, "status", "active"),
      user,
    )
    @plugin_kit.send_json(conn, 200, rt.to_json())
    return
  }

  // Shifts CRUD
  if n == 2 && segs[1] == "shifts" && method_str == "GET" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["shifts"] = Json::array(
      self.store.list_shifts().map(fn(s) { s.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 2 && segs[1] == "shifts" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let sh = self.store.create_shift(
      json_str(body, "shiftCode", ""),
      json_str(body, "shiftName", ""),
      json_str(body, "startTime", "08:00"),
      json_str(body, "endTime", "16:00"),
      json_bool(body, "crossesMidnight", false),
      json_str(body, "timezone", "Asia/Shanghai"),
      json_int(body, "teamDeptId", 0),
      json_str(body, "teamName", ""),
      user,
    )
    @plugin_kit.send_json(conn, 201, sh.to_json())
    return
  }

  // Work Orders
  if n == 2 && segs[1] == "work-orders" && method_str == "GET" {
    drain_body(body_reader)
    let st = query.get("status").unwrap_or("")
    let dept = query_int(query, "teamDeptId", 0)
    let q = query.get("q").unwrap_or("")
    let list = self.store.list_work_orders(status=st, team_dept_id=dept, search=q)
    let obj : Map[String, Json] = Map([])
    obj["workOrders"] = Json::array(list.map(fn(w) { w.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 2 && segs[1] == "work-orders" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let wo = self.store.create_work_order(
      json_str(body, "woNo", ""),
      json_str(body, "routeId", ""),
      json_int(body, "plannedQty", 0),
      json_str(body, "priority", "normal"),
      json_int(body, "teamDeptId", 0),
      json_str(body, "teamName", ""),
      json_str(body, "shiftId", "sh_day"),
      json_str(body, "shiftName", "白班"),
      json_str(body, "shiftDate", ""),
      json_str(body, "dueDate", ""),
      json_str(body, "customerRef", ""),
      json_str(body, "notes", ""),
      json_bool(body, "autoRelease", false),
      user,
    )
    @plugin_kit.send_json(conn, 201, wo.to_json())
    return
  }
  if n == 3 && segs[1] == "work-orders" && segs[2] == "import" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let csv_text = json_str(body, "csvText", "")
    let commit = json_bool(body, "commit", false)
    let res = self.store.import_work_orders_csv(csv_text, commit, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if n == 4 &&
    segs[1] == "work-orders" &&
    segs[2] == "export" &&
    segs[3] == "inventory-suggestion" &&
    method_str == "GET" {
    drain_body(body_reader)
    let orders = self.store.list_work_orders()
    let csv = build_inventory_suggestion_csv(orders)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      "shopfloor-inventory-suggestions.csv",
    )
    @plugin_kit.send_text(
      conn,
      200,
      csv,
      content_type="text/csv; charset=utf-8",
      extra_headers=hdrs,
    )
    return
  }
  if n == 3 && segs[1] == "work-orders" && method_str == "GET" {
    drain_body(body_reader)
    match self.store.get_work_order(segs[2]) {
      Some(wo) => {
        let obj : Map[String, Json] = Map([])
        obj["workOrder"] = wo.to_json()
        obj["reports"] = Json::array(
          self.store.list_reports(wo_id=wo.id).map(fn(r) { r.to_json() }),
        )
        obj["transfers"] = Json::array(
          self.store.list_transfers(wo_id=wo.id).map(fn(t) { t.to_json() }),
        )
        obj["dispositions"] = Json::array(
          self.store.list_dispositions(wo_id=wo.id).map(fn(d) { d.to_json() }),
        )
        obj["reversals"] = Json::array(
          self.store.list_reversals(wo_id=wo.id).map(fn(v) { v.to_json() }),
        )
        obj["downtimes"] = Json::array(
          self.store.list_downtimes(wo_id=wo.id).map(fn(d) { d.to_json() }),
        )
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }
      None => raise @plugin_kit.NotFound("生产单不存在")
    }
    return
  }
  if n == 3 && segs[1] == "work-orders" && method_str == "DELETE" {
    drain_body(body_reader)
    self.store.delete_work_order(segs[2], user)
    let obj : Map[String, Json] = Map([])
    obj["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 4 && segs[1] == "work-orders" && segs[3] == "release" && method_str == "POST" {
    drain_body(body_reader)
    let wo = self.store.release_work_order(segs[2], user)
    @plugin_kit.send_json(conn, 200, wo.to_json())
    return
  }
  if n == 4 && segs[1] == "work-orders" && segs[3] == "close" && method_str == "POST" {
    drain_body(body_reader)
    let wo = self.store.close_work_order(segs[2], user)
    @plugin_kit.send_json(conn, 200, wo.to_json())
    return
  }

  // Lots: split & trace
  if n == 4 && segs[1] == "lots" && segs[3] == "split" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let child = self.store.split_lot(
      segs[2],
      json_int(body, "splitQty", 0),
      json_str(body, "reason", ""),
      user,
    )
    @plugin_kit.send_json(conn, 201, child.to_json())
    return
  }
  if n == 4 && segs[1] == "lots" && segs[3] == "trace" && method_str == "GET" {
    drain_body(body_reader)
    let trace = self.store.get_lot_trace(segs[2])
    @plugin_kit.send_json(conn, 200, trace)
    return
  }

  // Operations
  if n == 2 && segs[1] == "operations" && method_str == "GET" {
    drain_body(body_reader)
    let dept = query_int(query, "teamDeptId", 0)
    let stc = query.get("stationCode").unwrap_or("")
    let ops = self.store.list_all_operations(team_dept_id=dept, station_code=stc)
    let obj : Map[String, Json] = Map([])
    obj["operations"] = Json::array(ops.map(fn(o) { o.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 4 && segs[1] == "operations" && segs[3] == "start" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let op = self.store.claim_or_start_operation(
      segs[2],
      json_int(body, "materialAddQty", 0),
      json_int_array(body, "assignOperatorIds"),
      user,
    )
    @plugin_kit.send_json(conn, 200, op.to_json())
    return
  }
  if n == 4 && segs[1] == "operations" && segs[3] == "pause" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let op = self.store.pause_operation(
      segs[2],
      json_str(body, "category", "other"),
      json_str(body, "reason", ""),
      user,
    )
    @plugin_kit.send_json(conn, 200, op.to_json())
    return
  }
  if n == 4 && segs[1] == "operations" && segs[3] == "handoff" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let dev_evt = json_str(body, "deviceEventId", "")
    let idem = if dev_evt != "" { dev_evt } else { header_idempotency_key(headers) }
    let trf = self.store.handoff_to_next(
      segs[2],
      json_int(body, "qty", 0),
      json_bool(body, "autoReceive", false),
      idem,
      user,
    )
    @plugin_kit.send_json(conn, 201, trf.to_json())
    return
  }

  // Transfers
  if n == 2 && segs[1] == "transfers" && method_str == "GET" {
    drain_body(body_reader)
    let st = query.get("status").unwrap_or("")
    let list = self.store.list_transfers(status=st)
    let obj : Map[String, Json] = Map([])
    obj["transfers"] = Json::array(list.map(fn(t) { t.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 4 && segs[1] == "transfers" && segs[3] == "receive" && method_str == "POST" {
    drain_body(body_reader)
    let (trf, already) = self.store.receive_transfer(segs[2], user)
    let obj : Map[String, Json] = Map([])
    obj["transfer"] = trf.to_json()
    obj["alreadyReceived"] = Json::boolean(already)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Reports: list, preview, submit, reverse, shift yield & CSV export
  if n == 2 && segs[1] == "reports" && method_str == "GET" {
    drain_body(body_reader)
    let wo_id = query.get("woId").unwrap_or("")
    let lot_id = query.get("lotId").unwrap_or("")
    let sdate = query.get("shiftDate").unwrap_or("")
    let list = self.store.list_reports(wo_id=wo_id, lot_id=lot_id, shift_date=sdate)
    let obj : Map[String, Json] = Map([])
    obj["reports"] = Json::array(list.map(fn(r) { r.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 3 && segs[1] == "reports" && segs[2] == "preview" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let inp = parse_report_input(body, "")
    let preview = self.store.preview_report(inp)
    @plugin_kit.send_json(conn, 200, preview)
    return
  }
  if n == 3 && segs[1] == "reports" && segs[2] == "shift-yield" && method_str == "GET" {
    drain_body(body_reader)
    let sdate = query.get("shiftDate").unwrap_or("")
    @plugin_kit.send_json(conn, 200, self.store.get_shift_yield(shift_date=sdate))
    return
  }
  if n == 4 &&
    segs[1] == "reports" &&
    segs[2] == "export" &&
    segs[3] == "shift" &&
    method_str == "GET" {
    drain_body(body_reader)
    let sdate = query.get("shiftDate").unwrap_or("")
    let list = self.store.list_reports(shift_date=sdate, limit=5000)
    let csv = build_shift_report_csv(list, sdate)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      "shopfloor-shift-report.csv",
    )
    @plugin_kit.send_text(
      conn,
      200,
      csv,
      content_type="text/csv; charset=utf-8",
      extra_headers=hdrs,
    )
    return
  }
  if n == 2 && segs[1] == "reports" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let inp = parse_report_input(body, header_idempotency_key(headers))
    let (rep, op) = self.store.submit_report(inp, user)
    let obj : Map[String, Json] = Map([])
    obj["report"] = rep.to_json()
    obj["operation"] = op.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 4 && segs[1] == "reports" && segs[3] == "reverse" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let rev = self.store.reverse_report(
      segs[2],
      json_str(body, "reason", ""),
      user,
    )
    @plugin_kit.send_json(conn, 201, rev.to_json())
    return
  }

  // Quality Queue & Dispositions
  if n == 3 && segs[1] == "quality" && segs[2] == "queue" && method_str == "GET" {
    drain_body(body_reader)
    let all_ops = self.store.list_all_operations()
    let hold_ops : Array[Json] = []
    for op in all_ops {
      if op.hold_qty > 0 {
        hold_ops.push(op.to_json())
      }
    }
    let obj : Map[String, Json] = Map([])
    obj["holdOperations"] = Json::array(hold_ops)
    obj["dispositions"] = Json::array(
      self.store.list_dispositions().map(fn(d) { d.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 3 && segs[1] == "quality" && segs[2] == "dispositions" && method_str == "GET" {
    drain_body(body_reader)
    let wo_id = query.get("woId").unwrap_or("")
    let obj : Map[String, Json] = Map([])
    obj["dispositions"] = Json::array(
      self.store.list_dispositions(wo_id=wo_id).map(fn(d) { d.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 3 && segs[1] == "quality" && segs[2] == "dispositions" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let (disp, rw_lot) = self.store.dispose_quality(
      json_str(body, "opId", ""),
      json_int(body, "qty", 0),
      json_str(body, "decision", ""),
      json_int(body, "targetStepSeq", 0),
      json_str(body, "defectCode", ""),
      json_str(body, "defectReason", ""),
      json_str_array(body, "photoIds"),
      json_str(body, "notes", ""),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["disposition"] = disp.to_json()
    obj["reworkLot"] = match rw_lot {
      Some(l) => l.to_json()
      None => Json::null()
    }
    @plugin_kit.send_json(conn, 201, Json::object(obj))
    return
  }

  // Reversals & Downtimes & Offline Conflicts & Audit
  if n == 2 && segs[1] == "reversals" && method_str == "GET" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["reversals"] = Json::array(
      self.store.list_reversals().map(fn(r) { r.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 2 && segs[1] == "downtimes" && method_str == "GET" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["downtimes"] = Json::array(
      self.store.list_downtimes().map(fn(d) { d.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 2 && segs[1] == "offline-conflicts" && method_str == "GET" {
    drain_body(body_reader)
    let list = self.store.list_offline_conflicts(
      operator_id=user.userid,
      include_all=user.can_lead(),
    )
    let obj : Map[String, Json] = Map([])
    obj["conflicts"] = Json::array(list.map(fn(c) { c.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 4 && segs[1] == "offline-conflicts" && segs[3] == "dismiss" && method_str == "POST" {
    drain_body(body_reader)
    self.store.dismiss_offline_conflict(segs[2], user)
    let obj : Map[String, Json] = Map([])
    obj["dismissed"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Screen Grants
  if n == 2 && segs[1] == "screen-grants" && method_str == "GET" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["grants"] = Json::array(
      self.store.list_screen_grants().map(fn(g) { g.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if n == 2 && segs[1] == "screen-grants" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let (grant, raw_token) = self.store.create_screen_grant(
      json_str(body, "siteName", "车间电子看板"),
      json_int(body, "teamDeptId", 0),
      json_str(body, "teamName", ""),
      json_str(body, "stationCode", ""),
      json_str(body, "expiresAt", ""),
      json_str(body, "passcode", ""),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["grant"] = grant.to_json()
    obj["token"] = Json::string(raw_token)
    @plugin_kit.send_json(conn, 201, Json::object(obj))
    return
  }
  if n == 4 && segs[1] == "screen-grants" && segs[3] == "revoke" && method_str == "POST" {
    drain_body(body_reader)
    self.store.revoke_screen_grant(segs[2], user)
    let obj : Map[String, Json] = Map([])
    obj["revoked"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Uploads (defect photos, authenticated download)
  if n == 2 && segs[1] == "uploads" && method_str == "POST" {
    let ct = header_content_type(headers)
    let raw = @plugin_kit.read_body_bytes(
      body_reader,
      @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
    )
    let parts = @plugin_kit.parse_multipart(ct, raw)
    let mut file_part : @plugin_kit.MultipartPart? = None
    let mut ref_type = "defect"
    let mut ref_id = ""
    for p in parts {
      if p.filename is Some(_) {
        file_part = Some(p)
      } else if p.name == "refType" {
        ref_type = @utf8.decode(p.data) catch { _ => "defect" }
      } else if p.name == "refId" {
        ref_id = @utf8.decode(p.data) catch { _ => "" }
      }
    }
    let fp = match file_part {
      Some(p) => p
      None => raise @plugin_kit.BadRequest("MISSING_FILE", "未上传图片文件")
    }
    let fname = fp.filename.unwrap_or("photo.jpg")
    let validated = match
      @plugin_kit.validate_upload(
        fname,
        fp.content_type,
        fp.data,
        allowed_exts=[".jpg", ".jpeg", ".png", ".webp"],
        max_bytes=10 * 1024 * 1024,
      ) {
      Ok(v) => v
      Err(e) => raise e
    }
    let uid = next_id("upl")
    let digest = @plugin_kit.sha256_hex(fp.data)
    let storage_path = "\{self.config.uploads_dir}/\{uid}\{validated.ext}"
    @fs.write_file(storage_path, fp.data) catch {
      e => raise @plugin_kit.Internal("保存附件失败: \{e}")
    }
    let rec : UploadFile = {
      id: uid,
      ref_type,
      ref_id,
      filename: validated.filename,
      ext: validated.ext,
      mime: validated.content_type,
      size_bytes: validated.size,
      sha256: digest,
      storage_path,
      uploaded_by: user.userid,
      created_at: @plugin_kit.now_iso(),
    }
    self.store.save_upload(rec)
    @plugin_kit.send_json(conn, 201, rec.to_json())
    return
  }
  if n == 3 && segs[1] == "uploads" && method_str == "GET" {
    drain_body(body_reader)
    match self.store.get_upload(segs[2]) {
      Some(u) => {
        let data = @fs.read_file(u.storage_path) catch {
          _ => raise @plugin_kit.NotFound("附件文件已丢失")
        }
        let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
        hdrs[@http.CaseInsensitiveString("Cache-Control")] = "private, max-age=3600"
        hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
          "inline",
          u.filename,
        )
        @plugin_kit.send_bytes(
          conn,
          200,
          data.binary(),
          content_type=u.mime,
          extra_headers=hdrs,
        )
      }
      None => raise @plugin_kit.NotFound("附件不存在")
    }
    return
  }

  // Audit Events
  if n == 2 && segs[1] == "audit" && method_str == "GET" {
    drain_body(body_reader)
    let list = self.store.list_audit_events(limit=150)
    let obj : Map[String, Json] = Map([])
    obj["events"] = Json::array(list.map(fn(e) { e.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("未找到对应的 API 路由")
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
  ) catch {
    e => println("HTTP server stopped: \{e}")
  }
}
