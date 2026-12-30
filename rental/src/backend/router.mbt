///|
/// Shared application state and HTTP router for the Item Rental MoonBit Native server.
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
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  name : String,
) -> String {
  headers.get(@http.CaseInsensitiveString(name)).unwrap_or("")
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
  if cleaned.length() <= max_chars {
    cleaned
  } else {
    cleaned[:max_chars].to_owned() + "…"
  }
}

///|
fn format_compact_iso(ms : Int64) -> String {
  let iso = @plugin_kit.format_iso_ms(ms)
  if iso.length() >= 16 {
    iso[:16].to_owned().replace(old="T", new=" ")
  } else {
    iso
  }
}

///|
fn can_view_booking_in_search(user : AuthUser, bk : Booking) -> Bool {
  if user.is_admin ||
    user.can_dispatch() ||
    user.can_finance() ||
    user.can_audit() {
    return true
  }
  if bk.borrower_userid > 0 && bk.borrower_userid == user.userid {
    return true
  }
  if user.is_custodian {
    if user.custodian_depot_ids.length() == 0 {
      return true
    }
    return user.custodian_depot_ids.contains(bk.depot_id)
  }
  false
}

///|
fn has_staff_catalog_view(user : AuthUser) -> Bool {
  user.is_admin ||
  user.is_custodian ||
  user.can_dispatch() ||
  user.can_finance() ||
  user.can_audit()
}

///|
fn can_view_pool_in_search(
  user : AuthUser,
  p : Pool,
  depots : Map[String, Depot],
) -> Bool {
  if has_staff_catalog_view(user) {
    if user.is_admin ||
      user.can_dispatch() ||
      user.can_finance() ||
      user.can_audit() ||
      user.custodian_depot_ids.length() == 0 {
      return true
    }
    if user.custodian_depot_ids.contains(p.depot_id) {
      return true
    }
  }
  if p.status != "active" {
    return false
  }
  match depots.get(p.depot_id) {
    Some(d) => {
      if !d.is_active {
        return false
      }
      if d.allowed_user_ids.length() > 0 &&
        !d.allowed_user_ids.contains(user.userid) {
        return false
      }
      true
    }
    None => true
  }
}

///|
fn can_view_unit_in_search(
  user : AuthUser,
  u : UnitItem,
  pools : Map[String, Pool],
  depots : Map[String, Depot],
) -> Bool {
  if has_staff_catalog_view(user) {
    if user.is_admin ||
      user.can_dispatch() ||
      user.can_finance() ||
      user.can_audit() ||
      user.custodian_depot_ids.length() == 0 {
      return true
    }
    if user.custodian_depot_ids.contains(u.depot_id) {
      return true
    }
  }
  if u.status == "lost" {
    return false
  }
  match pools.get(u.pool_id) {
    Some(p) => can_view_pool_in_search(user, p, depots)
    None => false
  }
}

///|
fn pool_category_label(cat : String, is_en : Bool) -> String {
  match cat {
    "camera" => if is_en { "Camera" } else { "影像主机" }
    "lens" => if is_en { "Lens" } else { "镜头" }
    "bundle" => if is_en { "Bundle Kit" } else { "组合套装" }
    "audio" => if is_en { "Audio" } else { "音频收音" }
    "device" => if is_en { "Test Device" } else { "测试样机" }
    "support" => if is_en { "Support" } else { "支架配件" }
    "instrument" => if is_en { "Instrument" } else { "仪器仪表" }
    _ => if is_en { "Equipment" } else { "借还设备" }
  }
}

///|
fn booking_status_tag(bk : Booking, is_en : Bool) -> (String, String) {
  if bk.is_overdue {
    return (if is_en { "Overdue" } else { "已超期" }, "danger")
  }
  match bk.status {
    "hold" => (if is_en { "Hold" } else { "临时占位" }, "warning")
    "pending_approval" =>
      (if is_en { "Pending Approval" } else { "待审批" }, "warning")
    "reserved" => (if is_en { "Reserved" } else { "已预约" }, "info")
    "staging" => (if is_en { "Staging" } else { "备货中" }, "info")
    "partially_out" =>
      (if is_en { "Partially Out" } else { "部分借出" }, "info")
    "checked_out" => (if is_en { "Checked Out" } else { "借出中" }, "info")
    "partially_returned" =>
      (if is_en { "Partially Returned" } else { "部分归还" }, "warning")
    "returned" => (if is_en { "Returned" } else { "已归还" }, "info")
    "pending_inspect" =>
      (if is_en { "Pending Inspect" } else { "待复检" }, "warning")
    "pending_settlement" =>
      (if is_en { "Pending Settlement" } else { "待结算" }, "warning")
    "closed" => (if is_en { "Closed" } else { "已结单" }, "success")
    "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "muted")
    "no_show" => (if is_en { "No-Show" } else { "未取件" }, "muted")
    _ => (bk.status, "muted")
  }
}

///|
fn unit_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "available" => (if is_en { "Available" } else { "可用" }, "success")
    "out" => (if is_en { "Checked Out" } else { "借出中" }, "info")
    "pending_inspect" =>
      (if is_en { "Pending Inspect" } else { "待复检" }, "warning")
    "in_transit" => (if is_en { "In Transit" } else { "转运中" }, "warning")
    "maintenance" => (if is_en { "Maintenance" } else { "维护中" }, "danger")
    "lost" => (if is_en { "Lost" } else { "已遗失" }, "danger")
    _ => (status, "muted")
  }
}

///|
fn parse_time_param(raw : String, fallback : Int64) -> Int64 {
  let s = raw.trim().to_owned()
  if s == "" {
    return fallback
  }
  match (@string.parse_int64(s) catch { _ => -1L }) {
    v if v > 0L => v
    _ =>
      match @plugin_kit.parse_iso_to_ms(s) {
        Some(ms) => ms
        None => fallback
      }
  }
}

///|
fn parse_time_json(
  body : Map[String, Json],
  ms_key : String,
  iso_key : String,
  fallback : Int64,
) -> Int64 {
  let ms = json_i64(body, ms_key, 0L)
  if ms > 0L {
    return ms
  }
  let iso = json_str(body, iso_key, "").trim().to_owned()
  if iso != "" {
    match @plugin_kit.parse_iso_to_ms(iso) {
      Some(v) => return v
      None => ()
    }
  }
  fallback
}

///|
fn parse_check_items(body : Map[String, Json]) -> Array[HandoffCheckInput] {
  let out : Array[HandoffCheckInput] = []
  if body.get("checkItems") is Some(Array(arr)) {
    for item in arr {
      if item is Object(m) {
        out.push({
          item_name: json_str(m, "itemName", ""),
          expected_qty: json_int(m, "expectedQty", 1),
          actual_qty: json_int(m, "actualQty", 1),
          is_accessory: json_bool(m, "isAccessory", false),
          status: json_str(m, "status", "ok"),
          notes: json_str(m, "notes", ""),
        })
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
  let bindings = self.store.get_user_role_bindings(u.userid)
  let mut db_admin = false
  let mut db_custodian = false
  let mut db_dispatcher = false
  let mut db_finance = false
  let mut db_auditor = false
  let depot_ids : Array[String] = []
  for b in bindings {
    match b.role {
      "admin" => db_admin = true
      "custodian" => {
        db_custodian = true
        if b.depot_id != "" && !depot_ids.contains(b.depot_id) {
          depot_ids.push(b.depot_id)
        }
      }
      "dispatcher" => db_dispatcher = true
      "finance" => db_finance = true
      "auditor" => db_auditor = true
      _ => ()
    }
  }
  let is_admin = u.is_admin || db_admin
  if is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  let is_custodian = is_admin ||
    self.config.custodian_user_ids.contains(u.userid) ||
    db_custodian
  let is_dispatcher = is_admin ||
    self.config.dispatcher_user_ids.contains(u.userid) ||
    db_dispatcher
  let is_finance = is_admin ||
    self.config.finance_user_ids.contains(u.userid) ||
    db_finance
  let is_auditor = is_admin ||
    self.config.auditor_user_ids.contains(u.userid) ||
    db_auditor

  self.user_cache[u.userid] = {
    userid: u.userid,
    nickname: resolved_nick,
    avatar,
  }
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin,
    is_custodian,
    is_dispatcher,
    is_finance,
    is_auditor,
    custodian_depot_ids: depot_ids,
    token: u.token,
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
  let path = "/" + @plugin_kit.strip_app_prefix("/apps/rental", raw_path)
  let method_str = match req.meth {
    @http.Get => "GET"
    @http.Head => "HEAD"
    @http.Post => "POST"
    @http.Put => "PUT"
    @http.Patch => "PATCH"
    @http.Delete => "DELETE"
    @http.Options => "OPTIONS"
    _ => "OTHER"
  }

  if method_str == "OPTIONS" {
    drain_body(body_reader)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Methods")] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Headers")] = "Authorization, Content-Type, Idempotency-Key"
    @plugin_kit.send_text(conn, 204, "", extra_headers=hdrs)
    return
  }

  let segs = @plugin_kit.split_path_segments(path)
  let n = segs.length()

  // Short-link downloads
  if n == 2 && segs[0] == "downloads" && (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    self.downloads.serve(segs[1], conn, consume=false, is_head=method_str == "HEAD")
    return
  }

  // API routing
  if n >= 1 && segs[0] == "api" {
    self.handle_api(method_str, segs, query, req.headers, body_reader, conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // Static SPA serving (precompressed .br / .gz)
  drain_body(body_reader)
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/rental",
    raw_path,
    method_str == "HEAD",
    req.headers,
    conn,
  )
}

///|
async fn AppState::handle_api(
  self : AppState,
  method_str : String,
  segs : Array[String],
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit raise {
  let n = segs.length()

  // 1. Health check (public)
  if n == 2 && segs[1] == "health" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("rental")
    m["version"] = Json::string(self.config.version)
    m["timestamp"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // 2. Public External Guest endpoints (strictly scoped by share_grants token!)
  if n >= 3 && segs[1] == "public" {
    let tok = query.get("token").unwrap_or("")
    let passcode = query.get("passcode").unwrap_or("")
    let public_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    public_hdrs[@http.CaseInsensitiveString("Cache-Control")] = "no-store, private"
    public_hdrs[@http.CaseInsensitiveString("Referrer-Policy")] = "no-referrer"

    if n == 3 && segs[2] == "availability" && method_str == "GET" {
      drain_body(body_reader)
      let grant = self.store.verify_share_token(tok, passcode=passcode)
      let now = @plugin_kit.now_ms()
      let start_ms = parse_time_param(
        query.get("startMs").unwrap_or(query.get("start").unwrap_or("")),
        now + 3_600_000L,
      )
      let end_ms = parse_time_param(
        query.get("endMs").unwrap_or(query.get("end").unwrap_or("")),
        start_ms + 86_400_000L,
      )
      let res = self.store.search_availability(
        start_ms,
        end_ms,
        depot_id=if grant.depot_id != "" {
          grant.depot_id
        } else {
          query.get("depotId").unwrap_or("")
        },
        category=query.get("category").unwrap_or(""),
        booking_type="external",
        guest_mode=true,
      )
      @plugin_kit.send_json(conn, 200, res, extra_headers=public_hdrs)
      return
    }

    if n == 3 && segs[2] == "preview-price" && method_str == "POST" {
      let body = read_optional_json_object(body_reader)
      let _ = self.store.verify_share_token(
        if tok != "" { tok } else { json_str(body, "token", "") },
        passcode=if passcode != "" { passcode } else { json_str(body, "passcode", "") },
      )
      let now = @plugin_kit.now_ms()
      let start_ms = parse_time_json(body, "startMs", "startIso", now + 3_600_000L)
      let end_ms = parse_time_json(body, "endMs", "endIso", start_ms + 86_400_000L)
      let res = self.store.preview_price(
        json_str(body, "poolId", ""),
        "external",
        start_ms,
        end_ms,
        json_int(body, "qty", 1),
      )
      @plugin_kit.send_json(conn, 200, res, extra_headers=public_hdrs)
      return
    }

    if n == 3 && segs[2] == "bookings" && method_str == "POST" {
      let body = read_optional_json_object(body_reader)
      let grant = self.store.verify_share_token(
        if tok != "" { tok } else { json_str(body, "token", "") },
        passcode=if passcode != "" { passcode } else { json_str(body, "passcode", "") },
      )
      if grant.grant_type != "guest_portal" {
        raise @plugin_kit.Forbidden("该链接仅支持查看指定订单，不能提交新申请")
      }
      let guest_name = json_str(body, "guestName", "").trim().to_owned()
      let guest_contact = json_str(body, "guestContact", "").trim().to_owned()
      if guest_name == "" || guest_contact == "" {
        raise @plugin_kit.BadRequest("MISSING_GUEST_INFO", "请填写联系人姓名与联系方式")
      }
      let now = @plugin_kit.now_ms()
      let start_ms = parse_time_json(body, "startMs", "startIso", now + 3_600_000L)
      let end_ms = parse_time_json(body, "endMs", "endIso", start_ms + 86_400_000L)
      let (bk, guest_tok) = self.store.create_booking(
        {
          pool_id: json_str(body, "poolId", ""),
          unit_id: "",
          qty: json_int(body, "qty", 1),
          booking_type: "external",
          start_ms,
          end_ms,
          purpose: json_str(body, "purpose", ""),
          is_hold: false,
          hold_minutes: 0,
          allow_waitlist: false,
          borrower_userid: 0,
          borrower_name: "",
          external_guest_name: guest_name,
          external_guest_contact: guest_contact,
          external_guest_org: json_str(body, "guestOrg", ""),
          rate_version_id: "",
        },
        0,
        "外客:" + guest_name,
        bypass_approval=false,
      )
      let out : Map[String, Json] = Map([])
      out["booking"] = bk.to_guest_json()
      out["guestToken"] = Json::string(guest_tok)
      @plugin_kit.send_json(conn, 201, Json::object(out), extra_headers=public_hdrs)
      return
    }

    if n == 3 && segs[2] == "booking" && method_str == "GET" {
      drain_body(body_reader)
      let grant = self.store.verify_share_token(tok, passcode=passcode)
      if grant.booking_id == "" {
        raise @plugin_kit.NotFound("未绑定外客订单")
      }
      match self.store.get_booking(grant.booking_id) {
        Some(bk) => {
          let m : Map[String, Json] = Map([])
          m["booking"] = bk.to_guest_json()
          m["terms"] = Json::string(
            "1. 租金按签约时冻结的计费模板核算，不中途变价；2. 押金仅作履约担保记录，验收无误后全额退还，如有缺损经双方确认后抵扣；3. 请按时归还全部主机及随行配件，超期或缺件将影响结单。",
          )
          @plugin_kit.send_json(conn, 200, Json::object(m), extra_headers=public_hdrs)
        }
        None => raise @plugin_kit.NotFound("订单不存在")
      }
      return
    }
  }

  // 3. Authenticated workspace APIs
  let user = self.authenticate_request(headers)
  let idem_key = header_val(headers, "idempotency-key").trim().to_owned()

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if n == 2 && segs[1] == "unified-search" && method_str == "GET" {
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
    let lang_header = header_val(headers, "Accept-Language").to_lower()
    let is_en = lang_header.has_prefix("en")

    if raw_term == "" {
      let empty_res : Map[String, Json] = Map([])
      empty_res["entries"] = Json::array([])
      empty_res["isPaginated"] = Json::boolean(false)
      empty_res["cursor"] = Json::null()
      @plugin_kit.send_json(conn, 200, Json::object(empty_res))
      return
    }

    let kw = raw_term.to_lower()
    let depots_list = self.store.list_depots()
    let depot_map : Map[String, Depot] = Map([])
    for d in depots_list {
      depot_map[d.id] = d
    }

    let pools_list = self.store.list_pools()
    let pool_map : Map[String, Pool] = Map([])
    for p in pools_list {
      pool_map[p.id] = p
    }

    let all_entries : Array[Json] = []

    // 1) Rental Bookings / Orders (strictly filtered by caller's role & ownership)
    let bookings = self.store.list_bookings()
    for bk in bookings {
      if !can_view_booking_in_search(user, bk) {
        continue
      }
      let depot_extra = match depot_map.get(bk.depot_id) {
        Some(d) => d.code + " " + d.address
        None => ""
      }
      let res_names : Array[String] = []
      let res_serials : Array[String] = []
      for r in bk.reservations {
        if r.pool_name != "" && !res_names.contains(r.pool_name) {
          res_names.push(r.pool_name)
        }
        if r.unit_serial != "" && !res_serials.contains(r.unit_serial) {
          res_serials.push(r.unit_serial)
        }
      }
      let (st_zh, _) = booking_status_tag(bk, false)
      let (st_en, _) = booking_status_tag(bk, true)
      let hay = (
        bk.booking_no +
        " " +
        bk.purpose +
        " " +
        bk.borrower_name +
        " " +
        bk.external_guest_name +
        " " +
        bk.external_guest_org +
        " " +
        bk.external_guest_contact +
        " " +
        bk.depot_name +
        " " +
        depot_extra +
        " " +
        bk.status +
        " " +
        st_zh +
        " " +
        st_en +
        " " +
        bk.booking_type +
        " " +
        bk.conflict_risk_note +
        " " +
        res_names.join(" ") +
        " " +
        res_serials.join(" ")
      ).to_lower()

      if hay.contains(kw) {
        let tags : Array[Json] = []
        let type_lbl = if bk.booking_type == "external" {
          if is_en { "External Rental" } else { "外租单" }
        } else {
          if is_en { "Booking" } else { "借用单" }
        }
        tags.push(make_search_tag(type_lbl, "info"))
        let (st_lbl, st_tone) = booking_status_tag(bk, is_en)
        tags.push(make_search_tag(st_lbl, st_tone))
        if bk.depot_name != "" && tags.length() < 3 {
          tags.push(make_search_tag(bk.depot_name, "muted"))
        }

        let joined_names = res_names.join(" + ")
        let title = if bk.purpose != "" {
          "\{bk.booking_no} · \{truncate_snippet(bk.purpose, 48)}"
        } else if joined_names != "" {
          "\{bk.booking_no} · \{joined_names}"
        } else {
          bk.booking_no
        }

        let desc_parts : Array[String] = []
        let party = if bk.booking_type == "external" {
          if bk.external_guest_org != "" {
            "\{bk.external_guest_name} (\{bk.external_guest_org})"
          } else {
            bk.external_guest_name
          }
        } else {
          bk.borrower_name
        }
        if party != "" {
          desc_parts.push(party)
        }
        if res_names.length() > 0 {
          desc_parts.push(res_names.join(" + "))
        }
        if res_serials.length() > 0 {
          desc_parts.push(res_serials.join(", "))
        }
        let win = "\{format_compact_iso(bk.start_ms)} ~ \{format_compact_iso(bk.end_ms)}"
        desc_parts.push(win)
        if bk.conflict_risk_note != "" {
          desc_parts.push(truncate_snippet(bk.conflict_risk_note, 48))
        }

        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("my")
        open_query["booking_id"] = Json::string(bk.id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string("order:\{bk.id}")
        entry["title"] = Json::string(title)
        entry["desc"] = Json::string(desc_parts.join(" · "))
        entry["activity"] = Json::string(
          if bk.updated_at != "" { bk.updated_at } else { bk.created_at },
        )
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        all_entries.push(Json::object(entry))
      }
    }

    // 2) Resource Pools & Bundle Kits
    for p in pools_list {
      if !can_view_pool_in_search(user, p, depot_map) {
        continue
      }
      let depot_addr = match depot_map.get(p.depot_id) {
        Some(d) => d.code + " " + d.address
        None => ""
      }
      let part_names : Array[String] = []
      for pt in p.parts {
        if pt.label != "" {
          part_names.push(pt.label)
        }
        if pt.component_pool_name != "" {
          part_names.push(pt.component_pool_name)
        }
        if pt.component_unit_serial != "" {
          part_names.push(pt.component_unit_serial)
        }
      }
      let cat_zh = pool_category_label(p.category, false)
      let cat_en = pool_category_label(p.category, true)
      let hay = (
        p.code +
        " " +
        p.name +
        " " +
        p.category +
        " " +
        cat_zh +
        " " +
        cat_en +
        " " +
        p.pool_type +
        " " +
        p.depot_name +
        " " +
        depot_addr +
        " " +
        p.description +
        " " +
        p.checklist_template.join(" ") +
        " " +
        part_names.join(" ")
      ).to_lower()

      if hay.contains(kw) {
        let tags : Array[Json] = []
        let primary_cat = if p.pool_type == "bundle" {
          if is_en { "Bundle Kit" } else { "组合套装" }
        } else {
          pool_category_label(p.category, is_en)
        }
        tags.push(make_search_tag(primary_cat, "info"))
        if p.status == "active" {
          tags.push(
            make_search_tag(
              if is_en { "Borrowable" } else { "可借用" },
              "success",
            ),
          )
        } else {
          tags.push(
            make_search_tag(
              if is_en { "Inactive" } else { "已停用" },
              "muted",
            ),
          )
        }
        if p.code != "" && tags.length() < 3 {
          tags.push(make_search_tag(p.code, "muted"))
        }

        let desc_parts : Array[String] = []
        if p.code != "" {
          desc_parts.push(p.code)
        }
        if p.depot_name != "" {
          desc_parts.push(p.depot_name)
        }
        match depot_map.get(p.depot_id) {
          Some(d) if d.address != "" => desc_parts.push(d.address)
          _ => ()
        }
        desc_parts.push(
          if is_en { "Qty \{p.total_qty}" } else { "总量 \{p.total_qty} 件" },
        )
        if p.description != "" {
          desc_parts.push(truncate_snippet(p.description, 56))
        }

        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("availability")
        open_query["pool_id"] = Json::string(p.id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string("pool:\{p.id}")
        entry["title"] = Json::string(p.name)
        entry["desc"] = Json::string(desc_parts.join(" · "))
        entry["activity"] = Json::string(
          if p.updated_at != "" { p.updated_at } else { p.created_at },
        )
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        all_entries.push(Json::object(entry))
      }
    }

    // 3) Physical Equipment Units (serial, QR, asset code, model, depot, accessories)
    let units_list = self.store.list_units()
    for u in units_list {
      if !can_view_unit_in_search(user, u, pool_map, depot_map) {
        continue
      }
      let depot_name = match depot_map.get(u.depot_id) {
        Some(d) => d.name
        None => ""
      }
      let depot_addr = match depot_map.get(u.depot_id) {
        Some(d) => d.code + " " + d.address
        None => ""
      }
      let (ust_zh, _) = unit_status_tag(u.status, false)
      let (ust_en, _) = unit_status_tag(u.status, true)
      let hay = (
        u.serial_no +
        " " +
        u.qr_code +
        " " +
        u.asset_hub_ref +
        " " +
        u.model_name +
        " " +
        u.pool_name +
        " " +
        depot_name +
        " " +
        depot_addr +
        " " +
        u.status +
        " " +
        ust_zh +
        " " +
        ust_en +
        " " +
        u.accessories.join(" ") +
        " " +
        u.notes +
        " " +
        u.maintenance_reason
      ).to_lower()

      if hay.contains(kw) {
        let tags : Array[Json] = []
        tags.push(
          make_search_tag(
            if is_en { "Equipment" } else { "实物设备" },
            "info",
          ),
        )
        let (st_lbl, st_tone) = unit_status_tag(u.status, is_en)
        tags.push(make_search_tag(st_lbl, st_tone))
        let ref_tag = if u.asset_hub_ref != "" {
          u.asset_hub_ref
        } else {
          u.serial_no
        }
        if ref_tag != "" && tags.length() < 3 {
          tags.push(make_search_tag(ref_tag, "muted"))
        }

        let title = if u.model_name != "" && u.model_name != u.serial_no {
          "\{u.model_name} (\{u.serial_no})"
        } else if u.pool_name != "" {
          "\{u.pool_name} (\{u.serial_no})"
        } else {
          u.serial_no
        }

        let desc_parts : Array[String] = []
        if u.pool_name != "" {
          desc_parts.push(u.pool_name)
        }
        if u.asset_hub_ref != "" {
          desc_parts.push(u.asset_hub_ref)
        }
        if depot_name != "" {
          desc_parts.push(depot_name)
        }
        if u.notes != "" {
          desc_parts.push(truncate_snippet(u.notes, 56))
        } else if u.accessories.length() > 0 {
          desc_parts.push(truncate_snippet(u.accessories.join("、"), 56))
        }

        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("pools")
        open_query["unit_id"] = Json::string(u.id)
        open_query["serial_no"] = Json::string(u.serial_no)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string("item:\{u.id}")
        entry["title"] = Json::string(title)
        entry["desc"] = Json::string(desc_parts.join(" · "))
        entry["activity"] = Json::string(
          if u.updated_at != "" { u.updated_at } else { u.created_at },
        )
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
  if n == 2 && segs[1] == "me" && method_str == "GET" {
    drain_body(body_reader)
    let badge = self.store.pending_badge_count_for_user(
      user.userid,
      user.can_dispatch(),
      user.can_handoff(""),
      user.can_finance(),
    )
    let m : Map[String, Json] = Map([])
    m["user"] = user.to_json()
    m["pendingBadgeCount"] = Json::number(badge.to_double())
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/dashboard
  if n == 2 && segs[1] == "dashboard" && method_str == "GET" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.get_dashboard_and_reports())
    return
  }

  // GET /api/departments
  if n == 2 && segs[1] == "departments" && method_str == "GET" {
    drain_body(body_reader)
    let depts = self.fetch_departments(Some(user.token))
    let m : Map[String, Json] = Map([])
    m["departments"] = Json::array(depts.map(fn(d) { d.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/availability (OpenAPI: searchAvailability)
  if n == 2 && segs[1] == "availability" && method_str == "GET" {
    drain_body(body_reader)
    let now = @plugin_kit.now_ms()
    let start_ms = parse_time_param(
      query.get("startMs").unwrap_or(query.get("start").unwrap_or("")),
      now + 3_600_000L,
    )
    let end_ms = parse_time_param(
      query.get("endMs").unwrap_or(query.get("end").unwrap_or("")),
      start_ms + 4L * 3_600_000L,
    )
    let res = self.store.search_availability(
      start_ms,
      end_ms,
      depot_id=query.get("depotId").unwrap_or(""),
      category=query.get("category").unwrap_or(""),
      booking_type=query.get("bookingType").unwrap_or("internal"),
      guest_mode=false,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/price-preview (OpenAPI: previewRentalPrice)
  if n == 2 && segs[1] == "price-preview" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let now = @plugin_kit.now_ms()
    let start_ms = parse_time_json(body, "startMs", "startIso", now + 3_600_000L)
    let end_ms = parse_time_json(body, "endMs", "endIso", start_ms + 86_400_000L)
    let res = self.store.preview_price(
      json_str(body, "poolId", ""),
      json_str(body, "bookingType", "internal"),
      start_ms,
      end_ms,
      json_int(body, "qty", 1),
      rate_version_id=json_str(body, "rateVersionId", ""),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/my-rentals (OpenAPI: getMyRentals)
  if n == 2 && segs[1] == "my-rentals" && method_str == "GET" {
    drain_body(body_reader)
    let list = self.store.list_bookings(
      borrower_userid=user.userid,
      status=query.get("status").unwrap_or(""),
    )
    let m : Map[String, Json] = Map([])
    m["bookings"] = Json::array(list.map(fn(b) { b.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/at-risk (OpenAPI: listAtRiskBookings)
  if n == 2 && segs[1] == "at-risk" && method_str == "GET" {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.list_at_risk_bookings())
    return
  }

  // Depots
  if n == 2 && segs[1] == "depots" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["depots"] = Json::array(
      self.store.list_depots().map(fn(d) { d.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "depots" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let created = self.store.create_depot(
      json_str(body, "code", ""),
      json_str(body, "name", ""),
      json_str(body, "timezone", "Asia/Shanghai"),
      json_str(body, "address", ""),
      json_int(body, "groupDialogId", 0),
      json_int_array(body, "allowedDeptIds"),
      json_int_array(body, "allowedUserIds"),
      user,
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }

  // Rate templates
  if n == 2 && segs[1] == "rates" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["rates"] = Json::array(
      self.store.list_rate_versions().map(fn(r) { r.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "rates" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let created = self.store.create_rate_version(
      json_str(body, "code", ""),
      json_str(body, "name", ""),
      json_str(body, "rentalType", "external_paid"),
      json_str(body, "billingMode", "rolling_24h"),
      json_i64(body, "hourlyRateCents", 0L),
      json_i64(body, "dailyRateCents", 0L),
      json_i64(body, "tier3DayRateCents", 0L),
      json_i64(body, "tier7DayRateCents", 0L),
      json_int(body, "graceMinutes", 30),
      json_i64(body, "depositCents", 0L),
      json_bool(body, "freeDepositExempt", true),
      user,
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }

  // Pools
  if n == 2 && segs[1] == "pools" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["pools"] = Json::array(
      self.store
        .list_pools(
          depot_id=query.get("depotId").unwrap_or(""),
          category=query.get("category").unwrap_or(""),
        )
        .map(fn(p) { p.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "pools" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let parts : Array[(String, String, Int32, String)] = []
    if body.get("parts") is Some(Array(arr)) {
      for item in arr {
        if item is Object(pm) {
          parts.push((
            json_str(pm, "componentPoolId", ""),
            json_str(pm, "componentUnitId", ""),
            json_int(pm, "requiredQty", 1),
            json_str(pm, "label", ""),
          ))
        }
      }
    }
    let created = self.store.create_pool(
      json_str(body, "depotId", "depot_hq"),
      json_str(body, "code", ""),
      json_str(body, "name", ""),
      json_str(body, "category", "equipment"),
      json_str(body, "poolType", "serialized"),
      json_int(body, "totalQty", 1),
      json_int(body, "bufferBeforeMin", 0),
      json_int(body, "bufferAfterMin", 30),
      json_int(body, "transferBufferMin", 60),
      json_str(body, "rateVersionId", "rate_internal_free"),
      json_str_array(body, "checklistTemplate"),
      json_str(body, "replacementPoolId", ""),
      json_bool(body, "allowExternal", false),
      json_bool(body, "requireApproval", false),
      json_str(body, "description", ""),
      parts,
      user,
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }

  // Units
  if n == 2 && segs[1] == "units" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["units"] = Json::array(
      self.store
        .list_units(
          pool_id=query.get("poolId").unwrap_or(""),
          depot_id=query.get("depotId").unwrap_or(""),
          status=query.get("status").unwrap_or(""),
        )
        .map(fn(u) { u.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 3 && segs[1] == "units" && segs[2] == "lookup" && method_str == "GET" {
    drain_body(body_reader)
    let code = query.get("code").unwrap_or("")
    match self.store.get_unit(code) {
      Some(u) => {
        let m : Map[String, Json] = Map([])
        m["unit"] = u.to_json()
        m["currentBooking"] = if u.current_booking_id != "" {
          match self.store.get_booking(u.current_booking_id) {
            Some(b) => b.to_json()
            None => Json::null()
          }
        } else {
          Json::null()
        }
        @plugin_kit.send_json(conn, 200, Json::object(m))
      }
      None => raise @plugin_kit.NotFound("未找到序列号或二维码对应的实物")
    }
    return
  }
  if n == 2 && segs[1] == "units" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let created = self.store.create_unit(
      json_str(body, "poolId", ""),
      json_str(body, "serialNo", ""),
      json_str(body, "assetHubRef", ""),
      json_str(body, "modelName", ""),
      json_str(body, "conditionGrade", "A"),
      json_str_array(body, "accessories"),
      json_str(body, "notes", ""),
      user,
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }
  if n == 4 && segs[1] == "units" && segs[3] == "inspect" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let updated = self.store.inspect_unit(
      segs[2],
      json_str(body, "outcome", "pass"),
      json_str(body, "reason", ""),
      parse_time_json(body, "maintenanceUntilMs", "maintenanceUntilIso", 0L),
      user,
    )
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }

  // Bookings
  if n == 2 && segs[1] == "bookings" && method_str == "GET" {
    drain_body(body_reader)
    let only_mine = query.get("mine").unwrap_or("") == "1" ||
      (!user.can_dispatch() &&
      !user.is_custodian &&
      !user.can_finance() &&
      !user.can_audit())
    let list = self.store.list_bookings(
      depot_id=query.get("depotId").unwrap_or(""),
      status=query.get("status").unwrap_or(""),
      borrower_userid=if only_mine { user.userid } else { 0 },
      booking_type=query.get("bookingType").unwrap_or(""),
      keyword=query.get("keyword").unwrap_or(""),
    )
    let m : Map[String, Json] = Map([])
    m["bookings"] = Json::array(list.map(fn(b) { b.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "bookings" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let payload_hash = @plugin_kit.sha256_hex(
      @utf8.encode(Json::object(body).stringify()),
    )
    if self.store.check_idempotency(idem_key, "POST /api/bookings", payload_hash)
      is Some((st_code, cached_json)) {
      @plugin_kit.send_json(conn, st_code, cached_json)
      return
    }
    let now = @plugin_kit.now_ms()
    let start_ms = parse_time_json(body, "startMs", "startIso", now + 3_600_000L)
    let end_ms = parse_time_json(body, "endMs", "endIso", start_ms + 4L * 3_600_000L)
    let btype = json_str(body, "bookingType", "internal")
    let borrower_uid = if btype == "external" {
      0
    } else {
      let req_uid = json_int(body, "borrowerUserid", 0)
      if req_uid > 0 && (user.can_dispatch() || user.is_custodian) {
        req_uid
      } else {
        user.userid
      }
    }
    let borrower_name = if btype == "external" {
      ""
    } else {
      let req_name = json_str(body, "borrowerName", "").trim().to_owned()
      if req_name != "" { req_name } else { user.nickname }
    }
    let (bk, guest_tok) = self.store.create_booking(
      {
        pool_id: json_str(body, "poolId", ""),
        unit_id: json_str(body, "unitId", ""),
        qty: json_int(body, "qty", 1),
        booking_type: btype,
        start_ms,
        end_ms,
        purpose: json_str(body, "purpose", ""),
        is_hold: json_bool(body, "isHold", false),
        hold_minutes: json_int(body, "holdMinutes", 30),
        allow_waitlist: json_bool(body, "allowWaitlist", false),
        borrower_userid: borrower_uid,
        borrower_name,
        external_guest_name: json_str(body, "externalGuestName", ""),
        external_guest_contact: json_str(body, "externalGuestContact", ""),
        external_guest_org: json_str(body, "externalGuestOrg", ""),
        rate_version_id: json_str(body, "rateVersionId", ""),
      },
      user.userid,
      user.nickname,
      bypass_approval=user.can_dispatch(),
    )
    let m : Map[String, Json] = Map([])
    m["booking"] = bk.to_json()
    if guest_tok != "" {
      m["guestToken"] = Json::string(guest_tok)
    }
    let resp = Json::object(m)
    self.store.save_idempotency(idem_key, "POST /api/bookings", payload_hash, 201, resp)
    @plugin_kit.send_json(conn, 201, resp)
    return
  }
  if n == 3 && segs[1] == "bookings" && method_str == "GET" {
    drain_body(body_reader)
    let bk = match self.store.get_booking(segs[2]) {
      Some(b) => b
      None => raise @plugin_kit.NotFound("预约单不存在")
    }
    let is_owner = bk.borrower_userid > 0 && bk.borrower_userid == user.userid
    if !is_owner &&
      !user.can_dispatch() &&
      !user.is_custodian &&
      !user.can_finance() &&
      !user.can_audit() {
      raise @plugin_kit.Forbidden("无权查看他人预约单详情")
    }
    let m : Map[String, Json] = Map([])
    m["booking"] = bk.to_json()
    m["handoffs"] = Json::array(
      self.store.list_handoffs(booking_id=bk.id).map(fn(h) { h.to_json() }),
    )
    m["deposits"] = Json::array(
      self.store.list_deposit_entries(booking_id=bk.id).map(fn(d) { d.to_json() }),
    )
    m["damageCases"] = Json::array(
      self.store.list_damage_cases(booking_id=bk.id).map(fn(c) { c.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "bookings" && segs[3] == "transition" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let updated = self.store.transition_booking_status(
      segs[2],
      json_str(body, "status", ""),
      json_str(body, "reason", ""),
      user,
    )
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }
  if n == 4 && segs[1] == "bookings" && segs[3] == "reschedule" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let bk = match self.store.get_booking(segs[2]) {
      Some(b) => b
      None => raise @plugin_kit.NotFound("预约单不存在")
    }
    let new_s = parse_time_json(body, "startMs", "startIso", bk.start_ms)
    let new_e = parse_time_json(body, "endMs", "endIso", bk.end_ms)
    let res = self.store.reschedule_or_extend_booking(
      bk.id,
      new_s,
      new_e,
      json_str(body, "swapUnitId", ""),
      json_bool(body, "dryRun", false),
      user,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // Handoffs
  if n == 2 && segs[1] == "handoffs" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["handoffs"] = Json::array(
      self.store
        .list_handoffs(booking_id=query.get("bookingId").unwrap_or(""))
        .map(fn(h) { h.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 3 && segs[1] == "handoffs" && segs[2] == "checkout" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let (ho, bk) = self.store.perform_checkout(
      json_str(body, "bookingId", ""),
      json_str(body, "unitKey", ""),
      json_int(body, "qty", 1),
      json_str(body, "conditionGrade", "A"),
      json_str(body, "notes", ""),
      json_str_array(body, "photoIds"),
      json_str(body, "borrowerSignature", ""),
      json_str(body, "custodianSignature", ""),
      parse_check_items(body),
      user,
    )
    let m : Map[String, Json] = Map([])
    m["handoff"] = ho.to_json()
    m["booking"] = bk.to_json()
    @plugin_kit.send_json(conn, 201, Json::object(m))
    return
  }
  if n == 3 && segs[1] == "handoffs" && segs[2] == "return" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let (ho, bk) = self.store.perform_return(
      json_str(body, "bookingId", ""),
      json_str(body, "unitKey", ""),
      json_int(body, "qty", 1),
      json_str(body, "returnDepotId", ""),
      json_str(body, "conditionGrade", "A"),
      json_str_array(body, "returnedAccessories"),
      json_str(body, "notes", ""),
      json_str_array(body, "photoIds"),
      json_str(body, "borrowerSignature", ""),
      json_str(body, "custodianSignature", ""),
      parse_check_items(body),
      user,
    )
    let m : Map[String, Json] = Map([])
    m["handoff"] = ho.to_json()
    m["booking"] = bk.to_json()
    @plugin_kit.send_json(conn, 201, Json::object(m))
    return
  }

  // Damage cases
  if n == 2 && segs[1] == "damage-cases" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["damageCases"] = Json::array(
      self.store
        .list_damage_cases(booking_id=query.get("bookingId").unwrap_or(""))
        .map(fn(c) { c.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "damage-cases" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let created = self.store.create_damage_case(
      json_str(body, "bookingId", ""),
      json_str(body, "unitId", ""),
      json_str(body, "handoffId", ""),
      json_str(body, "caseType", "damage"),
      json_str(body, "severity", "minor"),
      json_str(body, "description", ""),
      json_str_array(body, "photoIds"),
      json_i64(body, "claimCents", 0L),
      user,
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }
  if n == 3 && segs[1] == "damage-cases" && (method_str == "PATCH" || method_str == "POST") {
    let body = read_optional_json_object(body_reader)
    let updated = self.store.update_damage_case(
      segs[2],
      json_str(body, "status", ""),
      json_i64(body, "approvedCents", -1L),
      json_int(body, "linkedTaskId", 0),
      user,
    )
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }

  // Deposits
  if n == 2 && segs[1] == "deposits" && method_str == "GET" {
    drain_body(body_reader)
    let entries = self.store.list_deposit_entries(
      booking_id=query.get("bookingId").unwrap_or(""),
    )
    let sum = compute_deposit_summary(entries)
    let m : Map[String, Json] = Map([])
    m["entries"] = Json::array(entries.map(fn(e) { e.to_json() }))
    m["collectedCents"] = Json::number(sum.collected_cents.to_double())
    m["refundedCents"] = Json::number(sum.refunded_cents.to_double())
    m["deductedCents"] = Json::number(sum.deducted_cents.to_double())
    m["pendingDeductionCents"] = Json::number(
      sum.pending_deduction_cents.to_double(),
    )
    m["extraReceivableCents"] = Json::number(
      sum.extra_receivable_cents.to_double(),
    )
    m["balanceCents"] = Json::number(sum.balance_cents.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "deposits" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let (entry, sum) = self.store.create_deposit_entry(
      json_str(body, "bookingId", ""),
      json_str(body, "entryType", "collect"),
      json_i64(body, "amountCents", 0L),
      json_str(body, "damageCaseId", ""),
      json_str(body, "reason", ""),
      user,
    )
    let m : Map[String, Json] = Map([])
    m["entry"] = entry.to_json()
    m["balanceCents"] = Json::number(sum.balance_cents.to_double())
    @plugin_kit.send_json(conn, 201, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "deposits" && segs[3] == "review" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let (entry, sum) = self.store.review_deposit_deduction(
      segs[2],
      json_bool(body, "approve", true),
      json_str(body, "reason", ""),
      user,
    )
    let m : Map[String, Json] = Map([])
    m["entry"] = entry.to_json()
    m["balanceCents"] = Json::number(sum.balance_cents.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Maintenance blocks
  if n == 2 && segs[1] == "maintenance-blocks" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["blocks"] = Json::array(
      self.store.list_maintenance_blocks().map(fn(b) { b.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "maintenance-blocks" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let now = @plugin_kit.now_ms()
    let created = self.store.create_maintenance_block(
      json_str(body, "poolId", ""),
      json_str(body, "unitId", ""),
      json_str(body, "blockType", "maintenance"),
      json_str(body, "reason", ""),
      parse_time_json(body, "startMs", "startIso", now),
      parse_time_json(body, "endMs", "endIso", now + 24L * 3_600_000L),
      user,
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }

  // Share grants
  if n == 2 && segs[1] == "share-grants" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["grants"] = Json::array(
      self.store.list_share_grants().map(fn(g) { g.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "share-grants" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let (grant, raw_token) = self.store.create_share_grant(
      json_str(body, "grantType", "guest_portal"),
      json_str(body, "depotId", ""),
      json_str(body, "bookingId", ""),
      json_str(body, "label", "外客预约门户"),
      json_str(body, "passcode", ""),
      json_int(body, "maxUses", 0),
      json_int(body, "expiresHours", 168),
      user,
    )
    let m : Map[String, Json] = Map([])
    m["grant"] = grant.to_json()
    m["token"] = Json::string(raw_token)
    @plugin_kit.send_json(conn, 201, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "share-grants" && segs[3] == "revoke" && method_str == "POST" {
    drain_body(body_reader)
    self.store.revoke_share_grant(segs[2], user)
    let m : Map[String, Json] = Map([])
    m["revoked"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // CSV Import & Export
  if n == 3 && segs[1] == "import" && segs[2] == "units-csv" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let res = self.store.import_units_csv(
      json_str(body, "csv", ""),
      json_bool(body, "dryRun", true),
      user,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }
  if n == 3 && segs[1] == "exports" && segs[2] == "bookings-csv" && method_str == "POST" {
    drain_body(body_reader)
    let csv = self.store.export_bookings_csv()
    let tok = self.downloads.create_bytes(
      "rental-bookings.csv",
      @utf8.encode(csv),
      mime="text/csv; charset=utf-8",
      inline=false,
    )
    let m : Map[String, Json] = Map([])
    m["downloadUrl"] = Json::string("/apps/rental/downloads/\{tok}")
    m["filename"] = Json::string("rental-bookings.csv")
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 3 && segs[1] == "exports" && segs[2] == "deposits-csv" && method_str == "POST" {
    drain_body(body_reader)
    let csv = self.store.export_deposits_csv()
    let tok = self.downloads.create_bytes(
      "rental-deposits.csv",
      @utf8.encode(csv),
      mime="text/csv; charset=utf-8",
      inline=false,
    )
    let m : Map[String, Json] = Map([])
    m["downloadUrl"] = Json::string("/apps/rental/downloads/\{tok}")
    m["filename"] = Json::string("rental-deposits.csv")
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Uploads (handoff & damage evidence photos)
  if n == 2 && segs[1] == "uploads" && method_str == "POST" {
    let ct = header_val(headers, "content-type")
    let raw = @plugin_kit.read_body_bytes(
      body_reader,
      @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
    )
    let parts = @plugin_kit.parse_multipart(ct, raw)
    let mut file_part : @plugin_kit.MultipartPart? = None
    let mut entity_type = "handoff"
    let mut entity_id = ""
    let mut depot_id = ""
    for p in parts {
      if p.filename is Some(_) {
        file_part = Some(p)
      } else if p.name == "entityType" {
        entity_type = @utf8.decode(p.data) catch { _ => "handoff" }
      } else if p.name == "entityId" {
        entity_id = @utf8.decode(p.data) catch { _ => "" }
      } else if p.name == "depotId" {
        depot_id = @utf8.decode(p.data) catch { _ => "" }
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
        max_bytes=20 * 1024 * 1024,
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
      depot_id,
      entity_type,
      entity_id,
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

  // Roles & Audit
  if n == 2 && segs[1] == "roles" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["bindings"] = Json::array(
      self.store.list_role_bindings().map(fn(r) { r.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "roles" && method_str == "POST" {
    let body = read_optional_json_object(body_reader)
    let created = self.store.upsert_role_binding(
      json_int(body, "userid", 0),
      json_str(body, "role", ""),
      json_str(body, "depotId", ""),
      user,
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }
  if n == 3 && segs[1] == "roles" && method_str == "DELETE" {
    drain_body(body_reader)
    self.store.delete_role_binding(segs[2], user)
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "audit" && method_str == "GET" {
    drain_body(body_reader)
    if !user.can_audit() && !user.can_dispatch() {
      raise @plugin_kit.Forbidden("无权查看审计日志")
    }
    let m : Map[String, Json] = Map([])
    m["events"] = Json::array(
      self.store.list_audit_events(limit=120).map(fn(e) { e.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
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
