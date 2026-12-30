///|
/// HTTP router, RBAC scope enforcement, public vendor projection, notifications,
/// and static SPA serving for the Team Lunch MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  mut auth_hook : ((String) -> AuthUser?)?
  mut clock_hook : (() -> Int64)?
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
    auth_hook: None,
    clock_hook: None,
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
pub fn AppState::set_clock_hook(
  self : AppState,
  hook : (() -> Int64)?,
) -> Unit {
  self.clock_hook = hook
}

///|
pub fn AppState::current_time_ms(self : AppState) -> Int64 {
  match self.clock_hook {
    Some(f) => f()
    None => @plugin_kit.now_ms()
  }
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
  max_bytes~ : Int = 4 * 1024 * 1024,
) -> (Map[String, Json], String) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return (Map([]), "")
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON")
  }
  match parsed {
    Object(m) => (m, trimmed)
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
  if pathname == "/apps/lunch/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/lunch/api/") {
    return pathname[11:].to_owned()
  }
  pathname
}

///|
fn is_workspace_admin(user : AuthUser, roles : Array[RoleBinding]) -> Bool {
  if user.is_admin {
    return true
  }
  for r in roles {
    if r.role == "admin" {
      return true
    }
  }
  false
}

///|
fn can_manage_site(
  user : AuthUser,
  roles : Array[RoleBinding],
  site_id : String,
) -> Bool {
  if is_workspace_admin(user, roles) {
    return true
  }
  for r in roles {
    if r.role == "site_admin" &&
      (r.scope_type == "global" || r.scope_id == "" || r.scope_id == site_id) {
      return true
    }
  }
  false
}

///|
fn can_manage_any_site(user : AuthUser, roles : Array[RoleBinding]) -> Bool {
  if is_workspace_admin(user, roles) {
    return true
  }
  for r in roles {
    if r.role == "site_admin" {
      return true
    }
  }
  false
}

///|
fn can_verify_site(
  user : AuthUser,
  roles : Array[RoleBinding],
  site_id : String,
) -> Bool {
  if can_manage_site(user, roles, site_id) {
    return true
  }
  for r in roles {
    if r.role == "pickup_staff" &&
      (r.scope_type == "global" || r.scope_id == "" || r.scope_id == site_id) {
      return true
    }
  }
  false
}

///|
fn can_verify_any(user : AuthUser, roles : Array[RoleBinding]) -> Bool {
  if can_manage_any_site(user, roles) {
    return true
  }
  for r in roles {
    if r.role == "pickup_staff" {
      return true
    }
  }
  false
}

///|
fn can_view_vendor_batch(
  user : AuthUser,
  roles : Array[RoleBinding],
  batch : VendorBatchRecord,
) -> Bool {
  if can_manage_site(user, roles, batch.site_id) {
    return true
  }
  for r in roles {
    if r.role == "vendor" && r.scope_id == batch.vendor_id {
      return true
    }
  }
  false
}

///|
fn vendor_scope_ids(roles : Array[RoleBinding]) -> Array[String] {
  let out : Array[String] = []
  for r in roles {
    if r.role == "vendor" && r.scope_id != "" {
      out.push(r.scope_id)
    }
  }
  out
}

///|
fn can_proxy_dept(
  user : AuthUser,
  roles : Array[RoleBinding],
  dept_id : Int32,
) -> Bool {
  if can_manage_any_site(user, roles) {
    return true
  }
  for r in roles {
    if r.role == "dept_agent" &&
      (
        r.scope_type == "global" ||
        r.scope_id == "" ||
        (dept_id > 0 && r.scope_id == dept_id.to_string())
      ) {
      return true
    }
  }
  false
}

///|
fn can_view_settlement(user : AuthUser, roles : Array[RoleBinding]) -> Bool {
  if can_manage_any_site(user, roles) {
    return true
  }
  for r in roles {
    if r.role == "finance" {
      return true
    }
  }
  false
}

///|
fn can_access_order(
  user : AuthUser,
  roles : Array[RoleBinding],
  ord : OrderRecord,
) -> Bool {
  if can_manage_site(user, roles, ord.site_id) {
    return true
  }
  if ord.owner_userid == user.userid ||
    ord.ordered_by_userid == user.userid ||
    ord.delegate_userid == user.userid {
    return true
  }
  false
}

///|
fn parse_order_items(body : Map[String, Json]) -> Array[OrderItemInput] {
  let out : Array[OrderItemInput] = []
  match body.get("items") {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Object(m) => {
            let mid = json_str(m, "menuItemId", "")
            let opt = json_str(m, "optionSelected", "")
            let qty = json_int(m, "qty", 1)
            if mid != "" && qty > 0 {
              out.push({ menu_item_id: mid, option_selected: opt, qty })
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
/// Background periodic auto-lock job.
pub fn AppState::run_auto_lock_scan(self : AppState) -> Int32 {
  let now = self.current_time_ms()
  self.store.auto_lock_due_slots(now) catch { _ => 0 }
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
  )
}

///|
async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let pathname = normalize_api_pathname(raw_path)
  let is_head = req.meth == @http.Head

  if pathname == "/api/health" && (req.meth == @http.Get || is_head) {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["app"] = Json::string("lunch")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Public read-only vendor projection route (no user login required, strict token hash + no-store)
  if pathname.has_prefix("/api/public/vendor-batch/") && req.meth == @http.Get {
    drain_body(body_reader)
    let token = pathname[25:].to_owned().trim().to_owned()
    let now = self.current_time_ms()
    let hash = @plugin_kit.sha256_hex(@utf8.encode(token))
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra["Cache-Control"] = "no-store, no-cache, must-revalidate"
    extra["Referrer-Policy"] = "no-referrer"
    extra["X-Content-Type-Options"] = "nosniff"
    match self.store.get_public_vendor_batch_by_hash(hash, now) {
      None => {
        let err_m : Map[String, Json] = Map([])
        err_m["code"] = Json::string("NOT_FOUND")
        err_m["error"] = Json::string("该供应商备餐链接无效或已过期")
        @plugin_kit.send_json(conn, 404, Json::object(err_m), extra_headers=extra)
      }
      Some(b) => {
        // Strict projection: ONLY aggregate counts for THIS vendor batch; zero PII!
        let proj : Map[String, Json] = Map([])
        proj["batchNo"] = Json::string(b.batch_no)
        proj["vendorName"] = Json::string(b.vendor_name)
        proj["siteName"] = Json::string(b.site_name)
        proj["serviceDate"] = Json::string(b.service_date)
        proj["mealType"] = Json::string(b.meal_type)
        proj["batchType"] = Json::string(b.batch_type)
        proj["status"] = Json::string(b.status)
        proj["totalPortions"] = Json::number(b.total_portions.to_double())
        proj["totalAmountCents"] = Json::number(b.total_amount_cents.to_double())
        let snap = @json.parse(b.snapshot_json) catch { _ => Json::array([]) }
        proj["snapshot"] = snap
        proj["confirmedAt"] = Json::number(b.confirmed_at.to_double())
        proj["confirmedBy"] = Json::string(b.confirmed_by)
        proj["note"] = Json::string(b.note)
        proj["expiresAt"] = Json::number(b.share_expires_at.to_double())
        @plugin_kit.send_json(conn, 200, Json::object(proj), extra_headers=extra)
      }
    }
    return
  }

  // All other /api/* routes require authenticated user
  if pathname.has_prefix("/api/") || pathname == "/api" {
    let res = try {
      self.handle_api(req, pathname, query, body_reader, conn)
      Ok(())
    } catch {
      e => Err(@plugin_kit.to_api_fail(e))
    }
    match res {
      Ok(_) => ()
      Err(e) => {
        drain_body(body_reader)
        send_err(conn, e)
      }
    }
    return
  }

  // Static SPA serving (with .br / .gz pre-compressed asset negotiation)
  drain_body(body_reader)
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/lunch/",
    raw_path,
    is_head,
    req.headers,
    conn,
  )
}

///|
async fn AppState::handle_api(
  self : AppState,
  req : @http.Request,
  pathname : String,
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let user = self.authenticate_request(req.headers)
  let my_roles = self.store.list_roles(userid_filter=user.userid)
  let now = self.current_time_ms()
  let segs = @plugin_kit.split_path_segments(pathname)
  // segs[0] == "api"

  // GET /api/me
  if pathname == "/api/me" && req.meth == @http.Get {
    drain_body(body_reader)
    let sites = self.store.list_sites()
    let pref = self.store.get_reminder_pref(user.userid)
    let today = local_date_from_ms(now, 480)
    let uobj : Map[String, Json] = Map([])
    uobj["userid"] = Json::number(user.userid.to_double())
    uobj["nickname"] = Json::string(user.nickname)
    uobj["email"] = Json::string(user.email)
    uobj["avatar"] = Json::string(user.avatar)
    uobj["isAdmin"] = Json::boolean(is_workspace_admin(user, my_roles))

    let caps : Map[String, Json] = Map([])
    caps["isAdmin"] = Json::boolean(is_workspace_admin(user, my_roles))
    caps["canManageCatering"] = Json::boolean(
      can_manage_any_site(user, my_roles),
    )
    caps["canVerifyPickup"] = Json::boolean(can_verify_any(user, my_roles))
    caps["canViewSettlement"] = Json::boolean(
      can_view_settlement(user, my_roles),
    )
    caps["canProxyOrder"] = Json::boolean(
      can_manage_any_site(user, my_roles) ||
      my_roles.iter().any(fn(r) { r.role == "dept_agent" }),
    )
    caps["vendorIds"] = Json::array(
      vendor_scope_ids(my_roles).map(Json::string),
    )

    let out : Map[String, Json] = Map([])
    out["user"] = Json::object(uobj)
    out["roles"] = Json::array(my_roles.map(fn(r) { r.to_json() }))
    out["capabilities"] = Json::object(caps)
    out["sites"] = Json::array(sites.map(fn(s) { s.to_json() }))
    out["reminderPref"] = pref.to_json()
    out["today"] = Json::string(today)
    out["serverTimeMs"] = Json::number(now.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // GET /api/dashboard
  if pathname == "/api/dashboard" && req.meth == @http.Get {
    drain_body(body_reader)
    let site_id = query.get("siteId").unwrap_or("")
    let today = local_date_from_ms(now, 480)
    let slots = self.store.list_meal_slots(
      site_id~,
      from_date=today,
      to_date=today,
    )
    let my_today_orders = self.store.list_orders(
      owner_or_ordered_userid=user.userid,
      from_date=today,
      to_date=today,
    )
    let active_today = my_today_orders
      .iter()
      .filter(fn(o) { o.status != "cancelled" && o.status != "halted_refunded" })
      .collect()
    let month_start = "\{today[:7].to_owned()}-01"
    let summary = self.store.settlement_summary(
      site_id~,
      month_start,
      today,
    )
    let out : Map[String, Json] = Map([])
    out["today"] = Json::string(today)
    out["serverTimeMs"] = Json::number(now.to_double())
    out["todaySlots"] = Json::array(slots.map(fn(s) { s.to_json() }))
    out["myTodayOrders"] = Json::array(active_today.map(fn(o) { o.to_json() }))
    out["monthSummary"] = summary
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // GET /api/departments (proxy real host organization tree with graceful fallback)
  if pathname == "/api/departments" && req.meth == @http.Get {
    drain_body(body_reader)
    let depts : Array[Json] = []
    if self.auth_hook is None && user.token != "" {
      let client = @server.DooTaskClient::new(
        user.token,
        server=self.config.dootask_server,
      )
      let host_depts = @plugin_kit.get_departments(client) catch { _ => [] }
      for d in host_depts {
        depts.push(d.to_json())
      }
    }
    let out : Map[String, Json] = Map([])
    out["departments"] = Json::array(depts)
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // Sites CRUD
  if pathname == "/api/sites" && req.meth == @http.Get {
    drain_body(body_reader)
    let sites = self.store.list_sites()
    let out : Map[String, Json] = Map([])
    out["sites"] = Json::array(sites.map(fn(s) { s.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if (pathname == "/api/sites" && req.meth == @http.Post) ||
    (segs.length() == 3 && segs[1] == "sites" && req.meth == @http.Put) {
    if !can_manage_any_site(user, my_roles) {
      raise @plugin_kit.Forbidden("无权维护供餐园区")
    }
    let (body, _) = read_optional_json_object(body_reader)
    let id = if segs.length() == 3 {
      segs[2]
    } else {
      let custom = json_str(body, "id", "")
      if custom != "" { custom } else { "site_\{@plugin_kit.random_hex(4)}" }
    }
    let name = json_str(body, "name", "")
    if name == "" {
      raise @plugin_kit.BadRequest("MISSING_NAME", "园区名称不能为空")
    }
    let tz = json_str(body, "timezone", "Asia/Shanghai")
    let tz_off = json_int(body, "tzOffsetMinutes", 480)
    let pp_json = match body.get("pickupPoints") {
      Some(v) => v.stringify()
      None => "[]"
    }
    let ex_json = match body.get("calendarExceptions") {
      Some(v) => v.stringify()
      None => "[]"
    }
    let gid = json_int(body, "defaultGroupDialogId", 0)
    let gname = json_str(body, "defaultGroupName", "")
    let active = json_bool(body, "active", true)
    let saved = self.store.save_site(
      id,
      name,
      tz,
      tz_off,
      pp_json,
      ex_json,
      gid,
      gname,
      active,
      now,
    )
    self.store.write_audit(
      user.userid,
      user.nickname,
      "site.save",
      "site",
      saved.id,
      reason=saved.name,
      now,
    )
    let out : Map[String, Json] = Map([])
    out["site"] = saved.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // Vendors CRUD
  if pathname == "/api/vendors" && req.meth == @http.Get {
    drain_body(body_reader)
    let vendors = self.store.list_vendors()
    let out : Map[String, Json] = Map([])
    out["vendors"] = Json::array(vendors.map(fn(v) { v.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if (pathname == "/api/vendors" && req.meth == @http.Post) ||
    (segs.length() == 3 && segs[1] == "vendors" && req.meth == @http.Put) {
    if !can_manage_any_site(user, my_roles) {
      raise @plugin_kit.Forbidden("无权维护供应商")
    }
    let (body, _) = read_optional_json_object(body_reader)
    let id = if segs.length() == 3 {
      segs[2]
    } else {
      let custom = json_str(body, "id", "")
      if custom != "" { custom } else { "vnd_\{@plugin_kit.random_hex(4)}" }
    }
    let name = json_str(body, "name", "")
    if name == "" {
      raise @plugin_kit.BadRequest("MISSING_NAME", "供应商名称不能为空")
    }
    let rest_days = json_int_array(body, "restDays")
    let rest_json = Json::array(
      rest_days.map(fn(d) { Json::number(d.to_double()) }),
    ).stringify()
    let saved = self.store.save_vendor(
      id,
      name,
      json_str(body, "contactName", ""),
      json_str(body, "contactPhone", ""),
      json_int(body, "contactUserid", 0),
      rest_json,
      json_bool(body, "active", true),
      now,
    )
    let out : Map[String, Json] = Map([])
    out["vendor"] = saved.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // Roles CRUD (admin only)
  if pathname == "/api/roles" && req.meth == @http.Get {
    drain_body(body_reader)
    if !is_workspace_admin(user, my_roles) {
      raise @plugin_kit.Forbidden("仅管理员可查看角色绑定")
    }
    let roles = self.store.list_roles()
    let out : Map[String, Json] = Map([])
    out["roles"] = Json::array(roles.map(fn(r) { r.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if pathname == "/api/roles" && req.meth == @http.Post {
    if !is_workspace_admin(user, my_roles) {
      raise @plugin_kit.Forbidden("仅管理员可分配角色")
    }
    let (body, _) = read_optional_json_object(body_reader)
    let uid = json_int(body, "userid", 0)
    let role = json_str(body, "role", "")
    if uid <= 0 || role == "" {
      raise @plugin_kit.BadRequest("INVALID_ROLE", "必须指定用户和角色")
    }
    let id = "rb_\{@plugin_kit.random_hex(6)}"
    let saved = self.store.upsert_role(
      id,
      uid,
      json_str(body, "userName", ""),
      role,
      json_str(body, "scopeType", "global"),
      json_str(body, "scopeId", ""),
      json_str(body, "scopeName", ""),
      now,
    )
    let out : Map[String, Json] = Map([])
    out["role"] = saved.to_json()
    @plugin_kit.send_json(conn, 201, Json::object(out))
    return
  }
  if segs.length() == 3 && segs[1] == "roles" && req.meth == @http.Delete {
    drain_body(body_reader)
    if !is_workspace_admin(user, my_roles) {
      raise @plugin_kit.Forbidden("仅管理员可移除角色")
    }
    self.store.delete_role(segs[2])
    let out : Map[String, Json] = Map([])
    out["ok"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // GET /api/menus (listMenus)
  if pathname == "/api/menus" && req.meth == @http.Get {
    drain_body(body_reader)
    let today = local_date_from_ms(now, 480)
    let site_id = query.get("siteId").unwrap_or("")
    let from_date = query.get("fromDate").unwrap_or(today)
    let to_date = query.get("toDate").unwrap_or(add_days_ymd(from_date, 6))
    let meal_type = query.get("mealType").unwrap_or("")
    let slots = self.store.list_meal_slots(
      site_id~,
      from_date~,
      to_date~,
      meal_type~,
    )
    let my_orders = self.store.list_orders(
      owner_or_ordered_userid=user.userid,
      site_id~,
      from_date~,
      to_date~,
    )
    let sites = self.store.list_sites()
    let vendors = self.store.list_vendors()
    let out : Map[String, Json] = Map([])
    out["slots"] = Json::array(slots.map(fn(s) { s.to_json() }))
    out["myOrders"] = Json::array(my_orders.map(fn(o) { o.to_json() }))
    out["sites"] = Json::array(sites.map(fn(s) { s.to_json() }))
    out["vendors"] = Json::array(vendors.map(fn(v) { v.to_json() }))
    out["serverTimeMs"] = Json::number(now.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // POST /api/menus/copy-week
  if pathname == "/api/menus/copy-week" && req.meth == @http.Post {
    let (body, _) = read_optional_json_object(body_reader)
    let site_id = json_str(body, "siteId", "")
    if !can_manage_site(user, my_roles, site_id) {
      raise @plugin_kit.Forbidden("无权管理该园区菜单")
    }
    let src_start = json_str(body, "sourceStartDate", "")
    let dst_start = json_str(body, "targetStartDate", "")
    if site_id == "" || src_start == "" || dst_start == "" {
      raise @plugin_kit.BadRequest("MISSING_PARAMS", "请指定园区、源周起始日与目标周起始日")
    }
    let (slots_n, items_n) = self.store.copy_week_menus(
      site_id,
      src_start,
      dst_start,
      user.userid,
      user.nickname,
      now,
    )
    let out : Map[String, Json] = Map([])
    out["createdSlots"] = Json::number(slots_n.to_double())
    out["createdItems"] = Json::number(items_n.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // GET /api/menus/export-csv
  if pathname == "/api/menus/export-csv" && req.meth == @http.Get {
    drain_body(body_reader)
    let today = local_date_from_ms(now, 480)
    let site_id = query.get("siteId").unwrap_or("")
    let from_date = query.get("fromDate").unwrap_or(today)
    let to_date = query.get("toDate").unwrap_or(add_days_ymd(from_date, 6))
    let csv = self.store.export_menus_csv(site_id, from_date, to_date)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs["Content-Disposition"] = @plugin_kit.content_disposition_header(
      "attachment",
      "lunch-menus-\{from_date}.csv",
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

  // POST /api/menus/import-csv
  if pathname == "/api/menus/import-csv" && req.meth == @http.Post {
    let (body, _) = read_optional_json_object(body_reader)
    let site_id = json_str(body, "siteId", "")
    if !can_manage_site(user, my_roles, site_id) {
      raise @plugin_kit.Forbidden("无权导入该园区菜单")
    }
    let csv_text = json_str(body, "csv", "")
    let dry_run = json_bool(body, "dryRun", false)
    let res = self.store.import_menus_csv(
      site_id,
      csv_text,
      dry_run,
      user.userid,
      user.nickname,
      now,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // Meal Slots CRUD & Lifecycle
  if pathname == "/api/slots" && req.meth == @http.Post {
    let (body, _) = read_optional_json_object(body_reader)
    let site_id = json_str(body, "siteId", "")
    if !can_manage_site(user, my_roles, site_id) {
      raise @plugin_kit.Forbidden("无权维护该园区餐次")
    }
    let site = match self.store.get_site(site_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("园区不存在")
    }
    let service_date = json_str(body, "serviceDate", "")
    let meal_type = json_str(body, "mealType", "lunch")
    if service_date == "" {
      raise @plugin_kit.BadRequest("MISSING_DATE", "供餐日期不能为空")
    }
    let cutoff_at = match body.get("cutoffAt") {
      Some(Number(n, ..)) if n > 0.0 => n.to_int64()
      _ => {
        let hm = json_str(body, "cutoffTime", "10:30")
        local_datetime_to_ms(service_date, hm, site.tz_offset_minutes)
      }
    }
    let id = json_str(body, "id", "slot_\{site_id}_\{service_date}_\{meal_type}")
    let saved = self.store.save_meal_slot(
      id,
      site_id,
      service_date,
      meal_type,
      json_str(body, "title", "工作日午餐"),
      cutoff_at,
      json_str(body, "pickupStart", "11:45"),
      json_str(body, "pickupEnd", "13:15"),
      json_bool(body, "crossDay", meal_type == "supper"),
      now,
    )
    let out : Map[String, Json] = Map([])
    out["slot"] = saved.to_json()
    @plugin_kit.send_json(conn, 201, Json::object(out))
    return
  }

  // POST /api/slots/:id/items
  if segs.length() == 4 && segs[1] == "slots" && segs[3] == "items" && req.meth == @http.Post {
    let slot_id = segs[2]
    let slot = match self.store.get_meal_slot(slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if !can_manage_site(user, my_roles, slot.site_id) {
      raise @plugin_kit.Forbidden("无权维护该餐次菜单")
    }
    let (body, _) = read_optional_json_object(body_reader)
    let id = json_str(body, "id", "mi_\{@plugin_kit.random_hex(6)}")
    let vendor_id = json_str(body, "vendorId", "")
    let name = json_str(body, "name", "")
    if vendor_id == "" || name == "" {
      raise @plugin_kit.BadRequest("MISSING_FIELDS", "必须指定供应商与菜品名称")
    }
    let allergens = json_str_array(body, "allergens")
    let options = json_str_array(body, "options")
    let saved = self.store.save_menu_item(
      id,
      slot_id,
      vendor_id,
      name,
      json_str(body, "category", "set_meal"),
      json_str(body, "description", ""),
      json_int(body, "priceCents", 0),
      json_str(body, "imageUrl", ""),
      Json::array(allergens.map(Json::string)).stringify(),
      Json::array(options.map(Json::string)).stringify(),
      json_int(body, "stockLimit", 0),
      json_str(body, "sharedQuotaGroup", ""),
      json_int(body, "sharedQuotaLimit", 0),
      json_str(body, "substituteItemId", ""),
      json_str(body, "soldOutStatus", "available"),
      json_int(body, "sortOrder", 0),
      now,
    )
    let out : Map[String, Json] = Map([])
    out["item"] = saved.to_json()
    @plugin_kit.send_json(conn, 201, Json::object(out))
    return
  }

  // PUT / DELETE /api/menu-items/:id
  if segs.length() == 3 && segs[1] == "menu-items" && req.meth == @http.Put {
    let item_id = segs[2]
    let (body, _) = read_optional_json_object(body_reader)
    let slot_id = json_str(body, "slotId", "")
    let slot = match self.store.get_meal_slot(slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if !can_manage_site(user, my_roles, slot.site_id) {
      raise @plugin_kit.Forbidden("无权修改菜品")
    }
    let allergens = json_str_array(body, "allergens")
    let options = json_str_array(body, "options")
    let saved = self.store.save_menu_item(
      item_id,
      slot_id,
      json_str(body, "vendorId", ""),
      json_str(body, "name", ""),
      json_str(body, "category", "set_meal"),
      json_str(body, "description", ""),
      json_int(body, "priceCents", 0),
      json_str(body, "imageUrl", ""),
      Json::array(allergens.map(Json::string)).stringify(),
      Json::array(options.map(Json::string)).stringify(),
      json_int(body, "stockLimit", 0),
      json_str(body, "sharedQuotaGroup", ""),
      json_int(body, "sharedQuotaLimit", 0),
      json_str(body, "substituteItemId", ""),
      json_str(body, "soldOutStatus", "available"),
      json_int(body, "sortOrder", 0),
      now,
    )
    let out : Map[String, Json] = Map([])
    out["item"] = saved.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if segs.length() == 3 && segs[1] == "menu-items" && req.meth == @http.Delete {
    drain_body(body_reader)
    if !can_manage_any_site(user, my_roles) {
      raise @plugin_kit.Forbidden("无权下架菜品")
    }
    self.store.delete_menu_item(segs[2], now)
    let out : Map[String, Json] = Map([])
    out["ok"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // POST /api/slots/:id/lock | halt | mark-ready | supplement | remind
  if segs.length() == 4 && segs[1] == "slots" && req.meth == @http.Post {
    let slot_id = segs[2]
    let action = segs[3]
    let slot = match self.store.get_meal_slot(slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if !can_manage_site(user, my_roles, slot.site_id) {
      raise @plugin_kit.Forbidden("无权操作该餐次")
    }
    let (body, _) = read_optional_json_object(body_reader)
    if action == "lock" {
      let batches = self.store.lock_slot(slot_id, user.userid, user.nickname, now)
      let out : Map[String, Json] = Map([])
      out["batches"] = Json::array(batches.map(fn(b) { b.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if action == "halt" {
      let reason = json_str(body, "reason", "供应商临时停餐")
      let (orders_n, cents_n) = self.store.halt_slot(
        slot_id,
        reason,
        user.userid,
        user.nickname,
        now,
      )
      self.store.record_reminder_log(
        slot_id,
        "halt",
        "slot",
        slot_id,
        "停餐通知: \{reason}（已自动退回 \{orders_n} 单补贴）",
        "sent",
        now,
      )
      let out : Map[String, Json] = Map([])
      out["refundedOrders"] = Json::number(orders_n.to_double())
      out["refundedSubsidyCents"] = Json::number(cents_n.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if action == "mark-ready" {
      self.store.mark_slot_ready(slot_id, user.userid, user.nickname, now)
      let out : Map[String, Json] = Map([])
      out["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if action == "supplement" {
      let btype = json_str(body, "batchType", "supplement")
      let vid = json_str(body, "vendorId", "")
      let bid = "vb_adj_\{@plugin_kit.random_hex(6)}"
      let bno = "VB-ADJ-\{@plugin_kit.random_hex(3).to_upper()}"
      let batch = self.store.create_supplement_batch(
        bid,
        bno,
        slot_id,
        vid,
        btype,
        json_str(body, "pickupPointName", "默认取餐点"),
        json_str(body, "itemName", ""),
        json_str(body, "optionSelected", ""),
        json_int(body, "qtyDelta", 1),
        json_int(body, "unitPriceCents", 0),
        json_str(body, "note", ""),
        user.userid,
        user.nickname,
        now,
      )
      let out : Map[String, Json] = Map([])
      out["batch"] = batch.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(out))
      return
    }
    if action == "remind" {
      let kind = json_str(body, "kind", "open")
      let dialog_id = json_int(body, "dialogId", 0)
      let custom_msg = json_str(body, "message", "")
      let title_text = match kind {
        "cutoff" => "订餐即将截止提醒"
        "ready" => "餐品已送达可取提醒"
        "halt" => "临时停餐紧急通知"
        _ => "今日订餐已开放"
      }
      let msg_text = if custom_msg != "" {
        custom_msg
      } else {
        "\{slot.site_name} · \{slot.service_date} \{slot.title}（\{title_text}）"
      }
      let mut send_status = "logged"
      if dialog_id > 0 && self.auth_hook is None && user.token != "" {
        let client = @server.DooTaskClient::new(
          user.token,
          server=self.config.dootask_server,
        )
        let sent_ok = try {
          let _ = @plugin_kit.send_bot_card_link(
            client,
            dialog_id,
            title_text,
            [msg_text],
            self.config.app_id,
            "立即查看订餐",
            query=Map([("slotId", slot_id)]),
          )
          true
        } catch {
          _ => false
        }
        send_status = if sent_ok { "sent" } else { "fallback_logged" }
      }
      self.store.record_reminder_log(
        slot_id,
        kind,
        if dialog_id > 0 { "group" } else { "slot" },
        if dialog_id > 0 { dialog_id.to_string() } else { slot_id },
        msg_text,
        send_status,
        now,
      )
      let out : Map[String, Json] = Map([])
      out["status"] = Json::string(send_status)
      out["message"] = Json::string(msg_text)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
  }

  // POST /api/orders/preview (previewMealOrder)
  if pathname == "/api/orders/preview" && req.meth == @http.Post {
    let (body, _) = read_optional_json_object(body_reader)
    let slot_id = json_str(body, "slotId", "")
    let owner_uid = json_int(body, "ownerUserid", user.userid)
    let owner_dept = json_int(body, "ownerDeptId", 0)
    let payer_type = json_str(body, "payerType", "employee")
    let exclude_oid = json_str(body, "excludeOrderId", "")
    let items = parse_order_items(body)
    let preview = self.store.preview_order(
      slot_id,
      owner_uid,
      owner_dept,
      payer_type,
      items,
      now,
      exclude_order_id=exclude_oid,
    )
    @plugin_kit.send_json(conn, 200, preview.to_json())
    return
  }

  // GET /api/orders
  if pathname == "/api/orders" && req.meth == @http.Get {
    drain_body(body_reader)
    let scope = query.get("scope").unwrap_or("mine")
    let slot_id = query.get("slotId").unwrap_or("")
    let site_id = query.get("siteId").unwrap_or("")
    let from_date = query.get("fromDate").unwrap_or("")
    let to_date = query.get("toDate").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let filter_uid = if scope == "all" {
      if !can_manage_any_site(user, my_roles) {
        raise @plugin_kit.Forbidden("无权查看全员订单")
      }
      0
    } else {
      user.userid
    }
    let orders = self.store.list_orders(
      owner_or_ordered_userid=filter_uid,
      slot_id~,
      site_id~,
      from_date~,
      to_date~,
      status~,
    )
    let out : Map[String, Json] = Map([])
    out["orders"] = Json::array(orders.map(fn(o) { o.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // POST /api/orders (create order with idempotency key + RBAC proxy check)
  if pathname == "/api/orders" && req.meth == @http.Post {
    let (body, raw_body) = read_optional_json_object(body_reader)
    let idem_key = req.headers.get("x-idempotency-key").unwrap_or("")
    let payload_hash = @plugin_kit.sha256_hex(@utf8.encode(raw_body))
    if idem_key != "" {
      match
        self.store.check_idempotency(
          idem_key,
          user.userid,
          "POST /api/orders",
          payload_hash,
        ) {
        Some((st, cached_body)) => {
          @plugin_kit.send_text(
            conn,
            st,
            cached_body,
            content_type="application/json; charset=utf-8",
          )
          return
        }
        None => ()
      }
    }

    let slot_id = json_str(body, "slotId", "")
    let payer_type = json_str(body, "payerType", "employee")
    let is_proxy = json_bool(body, "isProxy", false)
    let owner_uid = if payer_type == "company_guest" {
      0
    } else {
      json_int(body, "ownerUserid", user.userid)
    }
    let owner_dept_id = json_int(body, "ownerDeptId", 0)
    // Enforce cross-scope RBAC for proxy ordering!
    if is_proxy || (owner_uid > 0 && owner_uid != user.userid) {
      if !can_proxy_dept(user, my_roles, owner_dept_id) {
        raise @plugin_kit.Forbidden("无权为该部门或该成员代订餐品")
      }
    }
    let owner_name = if payer_type == "company_guest" {
      json_str(body, "guestName", "外部访客")
    } else {
      let n = json_str(body, "ownerName", "")
      if n != "" { n } else { user.nickname }
    }
    let items = parse_order_items(body)
    let oid = "ord_\{@plugin_kit.random_hex(6)}"
    let ono = "LCH-\{@plugin_kit.random_hex(4).to_upper()}"
    let pcode = generate_pickup_code()
    let ord = self.store.create_order(
      oid,
      ono,
      pcode,
      slot_id,
      json_str(body, "pickupPointId", ""),
      json_str(body, "pickupPointName", "默认取餐点"),
      user.userid,
      user.nickname,
      owner_uid,
      owner_name,
      owner_dept_id,
      json_str(body, "ownerDeptName", ""),
      payer_type,
      is_proxy || (owner_uid != user.userid),
      json_str(body, "guestName", ""),
      items,
      json_str(body, "note", ""),
      now,
    )
    let out : Map[String, Json] = Map([])
    out["order"] = ord.to_json()
    let resp_str = Json::object(out).stringify()
    if idem_key != "" {
      self.store.save_idempotency(
        idem_key,
        user.userid,
        "POST /api/orders",
        payload_hash,
        201,
        resp_str,
        now,
      )
    }
    @plugin_kit.send_text(
      conn,
      201,
      resp_str,
      content_type="application/json; charset=utf-8",
    )
    return
  }

  // POST /api/orders/batch (group proxy ordering with partial-failure per-person listing)
  if pathname == "/api/orders/batch" && req.meth == @http.Post {
    let (body, _) = read_optional_json_object(body_reader)
    let slot_id = json_str(body, "slotId", "")
    let pickup_point_id = json_str(body, "pickupPointId", "")
    let pickup_point_name = json_str(body, "pickupPointName", "默认取餐点")
    let payer_type = json_str(body, "payerType", "department")
    let note = json_str(body, "note", "")
    let items = parse_order_items(body)
    let succeeded : Array[Json] = []
    let failed : Array[Json] = []
    match body.get("recipients") {
      Some(Array(arr)) =>
        for rec in arr {
          match rec {
            Object(rm) => {
              let ruid = json_int(rm, "userid", 0)
              let rname = json_str(rm, "name", "成员#\{ruid}")
              let rdept = json_int(rm, "deptId", 0)
              let rdept_name = json_str(rm, "deptName", "")
              if !can_proxy_dept(user, my_roles, rdept) {
                let fobj : Map[String, Json] = Map([])
                fobj["userid"] = Json::number(ruid.to_double())
                fobj["name"] = Json::string(rname)
                fobj["error"] = Json::string("无权代订该部门成员")
                failed.push(Json::object(fobj))
                continue
              }
              let oid = "ord_\{@plugin_kit.random_hex(6)}"
              let ono = "LCH-\{@plugin_kit.random_hex(4).to_upper()}"
              let pcode = generate_pickup_code()
              let placed = try {
                let o = self.store.create_order(
                  oid,
                  ono,
                  pcode,
                  slot_id,
                  pickup_point_id,
                  pickup_point_name,
                  user.userid,
                  user.nickname,
                  ruid,
                  rname,
                  rdept,
                  rdept_name,
                  payer_type,
                  true,
                  if ruid == 0 { rname } else { "" },
                  items,
                  note,
                  now,
                )
                Ok(o)
              } catch {
                e => Err(@plugin_kit.api_fail_message(e))
              }
              match placed {
                Ok(o) => succeeded.push(o.to_json())
                Err(msg) => {
                  let fobj : Map[String, Json] = Map([])
                  fobj["userid"] = Json::number(ruid.to_double())
                  fobj["name"] = Json::string(rname)
                  fobj["error"] = Json::string(msg)
                  failed.push(Json::object(fobj))
                }
              }
            }
            _ => ()
          }
        }
      _ => raise @plugin_kit.BadRequest("MISSING_RECIPIENTS", "请指定代订人员名单")
    }
    let out : Map[String, Json] = Map([])
    out["succeeded"] = Json::array(succeeded)
    out["failed"] = Json::array(failed)
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // Order single-item routes: GET/PUT /api/orders/:id, POST /api/orders/:id/{cancel,delegate,reorder,substitute-consent}
  if segs.length() >= 3 && segs[1] == "orders" {
    let oid = segs[2]
    let existing = match self.store.get_order(oid) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("订单不存在")
    }
    if !can_access_order(user, my_roles, existing) {
      raise @plugin_kit.Forbidden("无权访问他人订单")
    }
    if segs.length() == 3 && req.meth == @http.Get {
      drain_body(body_reader)
      let out : Map[String, Json] = Map([])
      out["order"] = existing.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if segs.length() == 3 && req.meth == @http.Put {
      let (body, _) = read_optional_json_object(body_reader)
      let items = parse_order_items(body)
      let updated = self.store.modify_order(
        oid,
        json_str(body, "pickupPointId", existing.pickup_point_id),
        json_str(body, "pickupPointName", existing.pickup_point_name),
        items,
        json_str(body, "note", existing.note),
        user.userid,
        user.nickname,
        now,
      )
      let out : Map[String, Json] = Map([])
      out["order"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if segs.length() == 4 && req.meth == @http.Post {
      let action = segs[3]
      let (body, _) = read_optional_json_object(body_reader)
      if action == "cancel" {
        let admin_override = json_bool(body, "adminOverride", false) &&
          can_manage_site(user, my_roles, existing.site_id)
        let cancelled = self.store.cancel_order(
          oid,
          user.userid,
          user.nickname,
          json_str(body, "reason", ""),
          now,
          admin_override~,
        )
        let out : Map[String, Json] = Map([])
        out["order"] = cancelled.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if action == "delegate" {
        let duid = json_int(body, "delegateUserid", 0)
        let dname = json_str(body, "delegateName", "")
        let updated = self.store.delegate_order(
          oid,
          duid,
          dname,
          user.userid,
          user.nickname,
          now,
        )
        let out : Map[String, Json] = Map([])
        out["order"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if action == "substitute-consent" {
        let pid = json_str(body, "portionId", "")
        let accept = json_bool(body, "accept", true)
        let updated = self.store.respond_substitute_consent(
          oid,
          pid,
          accept,
          user.userid,
          user.nickname,
          now,
        )
        let out : Map[String, Json] = Map([])
        out["order"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if action == "reorder" {
        let target_slot_id = json_str(body, "targetSlotId", "")
        let target_slot = match self.store.get_meal_slot(target_slot_id) {
          Some(s) => s
          None => raise @plugin_kit.NotFound("目标餐次不存在")
        }
        // Match previous items by name in target slot
        let matched : Array[OrderItemInput] = []
        for p in existing.portions {
          for mi in target_slot.items {
            if mi.name == p.item_name {
              matched.push({
                menu_item_id: mi.id,
                option_selected: p.option_selected,
                qty: 1,
              })
              break
            }
          }
        }
        if matched.length() == 0 {
          raise @plugin_kit.Conflict(
            "NO_MATCHING_MENU",
            "目标餐次暂无原订单同名菜品，请手动选餐",
          )
        }
        let new_oid = "ord_\{@plugin_kit.random_hex(6)}"
        let new_ono = "LCH-\{@plugin_kit.random_hex(4).to_upper()}"
        let pcode = generate_pickup_code()
        let created = self.store.create_order(
          new_oid,
          new_ono,
          pcode,
          target_slot_id,
          existing.pickup_point_id,
          existing.pickup_point_name,
          user.userid,
          user.nickname,
          user.userid,
          user.nickname,
          existing.owner_dept_id,
          existing.owner_dept_name,
          "employee",
          false,
          "",
          matched,
          existing.note,
          now,
        )
        let out : Map[String, Json] = Map([])
        out["order"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }
    }
  }

  // GET /api/subsidy/me (getMySubsidy)
  if pathname == "/api/subsidy/me" && req.meth == @http.Get {
    drain_body(body_reader)
    let today = local_date_from_ms(now, 480)
    let service_date = query.get("serviceDate").unwrap_or(today)
    let meal_type = query.get("mealType").unwrap_or("lunch")
    let site_id = query.get("siteId").unwrap_or("site_hq")
    let dept_id = @string.parse_int(query.get("deptId").unwrap_or("0")) catch {
      _ => 0
    }
    let slot_id = query.get("slotId").unwrap_or("")
    let policy = self.store.resolve_subsidy_policy(
      user.userid,
      dept_id,
      site_id,
      service_date,
      meal_type,
    )
    let entries = self.store.list_subsidy_entries(user.userid)
    let mut limit_cents : Int32 = 0
    let mut used_cents : Int32 = 0
    let mut pol_json : Json = Json::null()
    if policy is Some(p) {
      limit_cents = p.amount_cents
      used_cents = self.store.get_used_subsidy_cents(
        user.userid,
        service_date,
        slot_id,
        p.period_type,
      )
      pol_json = p.to_json()
    }
    let avail = if limit_cents > used_cents { limit_cents - used_cents } else { 0 }
    let out : Map[String, Json] = Map([])
    out["serviceDate"] = Json::string(service_date)
    out["mealType"] = Json::string(meal_type)
    out["policy"] = pol_json
    out["limitCents"] = Json::number(limit_cents.to_double())
    out["usedCents"] = Json::number(used_cents.to_double())
    out["availableCents"] = Json::number(avail.to_double())
    out["entries"] = Json::array(entries.map(fn(e) { e.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // Subsidy Policies CRUD
  if pathname == "/api/subsidy/policies" && req.meth == @http.Get {
    drain_body(body_reader)
    let policies = self.store.list_subsidy_policies()
    let out : Map[String, Json] = Map([])
    out["policies"] = Json::array(policies.map(fn(p) { p.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if (pathname == "/api/subsidy/policies" && req.meth == @http.Post) ||
    (
      segs.length() == 4 &&
      segs[1] == "subsidy" &&
      segs[2] == "policies" &&
      req.meth == @http.Put
    ) {
    if !can_manage_any_site(user, my_roles) {
      raise @plugin_kit.Forbidden("无权维护餐补规则")
    }
    let (body, _) = read_optional_json_object(body_reader)
    let id = if segs.length() == 4 {
      segs[3]
    } else {
      json_str(body, "id", "pol_\{@plugin_kit.random_hex(6)}")
    }
    let name = json_str(body, "name", "")
    if name == "" {
      raise @plugin_kit.BadRequest("MISSING_NAME", "规则名称不能为空")
    }
    let mtypes = json_str_array(body, "mealTypes")
    let saved = self.store.save_subsidy_policy(
      id,
      name,
      json_str(body, "scopeType", "global"),
      json_str(body, "scopeId", ""),
      json_str(body, "scopeName", ""),
      json_str(body, "periodType", "per_meal"),
      Json::array(mtypes.map(Json::string)).stringify(),
      json_int(body, "amountCents", 2000),
      json_str(body, "effectiveFrom", "2026-01-01"),
      json_str(body, "effectiveTo", ""),
      json_bool(body, "active", true),
      now,
    )
    let out : Map[String, Json] = Map([])
    out["policy"] = saved.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if segs.length() == 4 &&
    segs[1] == "subsidy" &&
    segs[2] == "policies" &&
    req.meth == @http.Delete {
    drain_body(body_reader)
    if !can_manage_any_site(user, my_roles) {
      raise @plugin_kit.Forbidden("无权删除餐补规则")
    }
    self.store.delete_subsidy_policy(segs[3])
    let out : Map[String, Json] = Map([])
    out["ok"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // GET /api/batches (getBatchTotals — scope-filtered by site_admin or vendor!)
  if pathname == "/api/batches" && req.meth == @http.Get {
    drain_body(body_reader)
    let slot_id = query.get("slotId").unwrap_or("")
    let req_vid = query.get("vendorId").unwrap_or("")
    let from_date = query.get("fromDate").unwrap_or("")
    let to_date = query.get("toDate").unwrap_or("")
    let all_batches = self.store.list_vendor_batches(
      slot_id~,
      vendor_id=req_vid,
      from_date~,
      to_date~,
    )
    let visible : Array[VendorBatchRecord] = []
    for b in all_batches {
      if can_view_vendor_batch(user, my_roles, b) {
        visible.push(b)
      }
    }
    if visible.length() == 0 && !can_manage_any_site(user, my_roles) && vendor_scope_ids(my_roles).length() == 0 {
      raise @plugin_kit.Forbidden("无权查看备餐批次")
    }
    let out : Map[String, Json] = Map([])
    out["batches"] = Json::array(visible.map(fn(b) { b.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // Batch single actions: GET /api/batches/:id, POST /api/batches/:id/{confirm,share,revoke-share}
  if segs.length() >= 3 && segs[1] == "batches" {
    let bid = segs[2]
    let batch = match self.store.get_vendor_batch(bid) {
      Some(b) => b
      None => raise @plugin_kit.NotFound("备餐批次不存在")
    }
    if !can_view_vendor_batch(user, my_roles, batch) {
      raise @plugin_kit.Forbidden("无权访问该供应商备餐批次")
    }
    if segs.length() == 3 && req.meth == @http.Get {
      drain_body(body_reader)
      let out : Map[String, Json] = Map([])
      out["batch"] = batch.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if segs.length() == 4 && req.meth == @http.Post {
      let action = segs[3]
      let (body, _) = read_optional_json_object(body_reader)
      if action == "confirm" {
        let confirmed = self.store.confirm_vendor_batch(
          bid,
          user.userid,
          user.nickname,
          now,
        )
        let out : Map[String, Json] = Map([])
        out["batch"] = confirmed.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if action == "share" {
        if !can_manage_site(user, my_roles, batch.site_id) {
          raise @plugin_kit.Forbidden("仅管理员或站点行政可签发供应商限时链接")
        }
        let ttl_hours = json_int(body, "ttlHours", 24)
        let clamped_h = if ttl_hours < 1 {
          1
        } else if ttl_hours > 168 {
          168
        } else {
          ttl_hours
        }
        let raw_token = @plugin_kit.generate_token(bytes=24)
        let token_hash = @plugin_kit.sha256_hex(@utf8.encode(raw_token))
        let expires_at = now + clamped_h.to_int64() * 3_600_000L
        let updated = self.store.set_batch_share_token(
          bid,
          token_hash,
          expires_at,
          now,
        )
        let out : Map[String, Json] = Map([])
        out["token"] = Json::string(raw_token)
        out["expiresAt"] = Json::number(expires_at.to_double())
        out["batch"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if action == "revoke-share" {
        if !can_manage_site(user, my_roles, batch.site_id) {
          raise @plugin_kit.Forbidden("无权撤销供应商链接")
        }
        self.store.revoke_batch_share(bid, now)
        let out : Map[String, Json] = Map([])
        out["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
    }
  }

  // Pickup Desk: GET /api/pickup/lookup, POST /api/pickup/verify, POST /api/pickup/mark-unclaimed
  if pathname == "/api/pickup/lookup" && req.meth == @http.Get {
    drain_body(body_reader)
    let code = query.get("code").unwrap_or("")
    let ord = match self.store.get_order_by_pickup_code(code) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("未找到对应取餐码")
    }
    if !can_verify_site(user, my_roles, ord.site_id) &&
      !can_access_order(user, my_roles, ord) {
      raise @plugin_kit.Forbidden("无权查询该取餐码")
    }
    let out : Map[String, Json] = Map([])
    out["order"] = ord.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if pathname == "/api/pickup/verify" && req.meth == @http.Post {
    let (body, _) = read_optional_json_object(body_reader)
    let code = json_str(body, "pickupCode", "")
    let ord_preview = match self.store.get_order_by_pickup_code(code) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("未找到对应取餐码")
    }
    if !can_verify_site(user, my_roles, ord_preview.site_id) {
      raise @plugin_kit.Forbidden("无权在该园区执行取餐核销")
    }
    let portion_ids = json_str_array(body, "portionIds")
    let (updated, count) = self.store.verify_pickup(
      code,
      portion_ids,
      json_int(body, "pickedByUserid", 0),
      json_str(body, "pickedByName", ""),
      user.userid,
      user.nickname,
      now,
    )
    let out : Map[String, Json] = Map([])
    out["order"] = updated.to_json()
    out["verifiedCount"] = Json::number(count.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if pathname == "/api/pickup/mark-unclaimed" && req.meth == @http.Post {
    let (body, _) = read_optional_json_object(body_reader)
    let slot_id = json_str(body, "slotId", "")
    let slot = match self.store.get_meal_slot(slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if !can_verify_site(user, my_roles, slot.site_id) {
      raise @plugin_kit.Forbidden("无权标记未取餐")
    }
    let cnt = self.store.mark_slot_unclaimed(
      slot_id,
      user.userid,
      user.nickname,
      now,
    )
    let out : Map[String, Json] = Map([])
    out["unclaimedPortions"] = Json::number(cnt.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // Settlement: GET /api/settlement/summary & GET /api/settlement/export-csv
  if pathname == "/api/settlement/summary" && req.meth == @http.Get {
    drain_body(body_reader)
    if !can_view_settlement(user, my_roles) {
      raise @plugin_kit.Forbidden("无权查看财务结算汇总")
    }
    let today = local_date_from_ms(now, 480)
    let default_from = "\{today[:7].to_owned()}-01"
    let from_date = query.get("fromDate").unwrap_or(default_from)
    let to_date = query.get("toDate").unwrap_or(today)
    let site_id = query.get("siteId").unwrap_or("")
    let summary = self.store.settlement_summary(site_id~, from_date, to_date)
    @plugin_kit.send_json(conn, 200, summary)
    return
  }
  if pathname == "/api/settlement/export-csv" && req.meth == @http.Get {
    drain_body(body_reader)
    if !can_view_settlement(user, my_roles) {
      raise @plugin_kit.Forbidden("无权导出财务结算表")
    }
    let today = local_date_from_ms(now, 480)
    let default_from = "\{today[:7].to_owned()}-01"
    let from_date = query.get("fromDate").unwrap_or(default_from)
    let to_date = query.get("toDate").unwrap_or(today)
    let site_id = query.get("siteId").unwrap_or("")
    let dimension = query.get("dimension").unwrap_or("vendor")
    let csv = self.store.export_settlement_csv(
      site_id~,
      from_date,
      to_date,
      dimension,
    )
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs["Content-Disposition"] = @plugin_kit.content_disposition_header(
      "attachment",
      "lunch-settlement-\{dimension}-\{from_date}-\{to_date}.csv",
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

  // Reminder Preferences
  if pathname == "/api/reminders/prefs" && req.meth == @http.Get {
    drain_body(body_reader)
    let pref = self.store.get_reminder_pref(user.userid)
    let out : Map[String, Json] = Map([])
    out["pref"] = pref.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if pathname == "/api/reminders/prefs" && req.meth == @http.Put {
    let (body, _) = read_optional_json_object(body_reader)
    let pref : ReminderPref = {
      userid: user.userid,
      dnd_enabled: json_bool(body, "dndEnabled", false),
      dnd_start: json_str(body, "dndStart", "21:00"),
      dnd_end: json_str(body, "dndEnd", "08:30"),
      notify_open: json_bool(body, "notifyOpen", true),
      notify_cutoff: json_bool(body, "notifyCutoff", true),
      notify_ready: json_bool(body, "notifyReady", true),
      updated_at: now,
    }
    let saved = self.store.save_reminder_pref(pref, now)
    let out : Map[String, Json] = Map([])
    out["pref"] = saved.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // Audit Logs
  if pathname == "/api/audit-logs" && req.meth == @http.Get {
    drain_body(body_reader)
    if !can_view_settlement(user, my_roles) {
      raise @plugin_kit.Forbidden("无权查看审计日志")
    }
    let logs = self.store.list_audit_logs()
    let out : Map[String, Json] = Map([])
    out["logs"] = Json::array(logs.map(fn(l) { l.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  raise @plugin_kit.NotFound("接口不存在: \{pathname}")
}
