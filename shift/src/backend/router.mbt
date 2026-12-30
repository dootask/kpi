///|
/// Shared application state and HTTP router for the Staff Shift MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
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
async fn read_body_raw_and_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 8 * 1024 * 1024,
) -> (String, Map[String, Json]) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ("{}", Map([]))
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON")
  }
  match parsed {
    Object(m) => (trimmed, m)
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
fn payload_sha256(raw : String) -> String {
  @plugin_kit.sha256_hex(@utf8.encode(raw))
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
  let mut db_manager = false
  let mut db_supervisor = false
  let mut db_auditor = false
  let store_ids : Array[String] = []
  for b in bindings {
    match b.role {
      "admin" => db_admin = true
      "manager" => {
        db_manager = true
        if b.store_id != "" && !store_ids.contains(b.store_id) {
          store_ids.push(b.store_id)
        }
      }
      "supervisor" => {
        db_supervisor = true
        if b.store_id != "" && !store_ids.contains(b.store_id) {
          store_ids.push(b.store_id)
        }
      }
      "auditor" => db_auditor = true
      _ => ()
    }
  }
  let is_admin = u.is_admin || db_admin
  if is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  let is_manager = is_admin ||
    self.config.manager_user_ids.contains(u.userid) ||
    db_manager
  let is_supervisor = is_manager ||
    self.config.supervisor_user_ids.contains(u.userid) ||
    db_supervisor
  let is_auditor = is_admin ||
    self.config.auditor_user_ids.contains(u.userid) ||
    db_auditor

  let (emp_id, emp_status) = match self.store.find_employee_by_userid(u.userid) {
    Some(emp) => (emp.id, emp.employment_status)
    None => ("", "active")
  }
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    token: u.token,
    is_admin,
    is_manager,
    is_supervisor,
    is_auditor,
    store_ids,
    employee_id: emp_id,
    employment_status: emp_status,
  }
}

///|
async fn send_idempotent_json(
  store : Store,
  conn : @http.ServerConnection,
  idem_key : String,
  route : String,
  actor_userid : Int32,
  p_hash : String,
  status : Int32,
  payload : Json,
) -> Unit {
  if idem_key != "" {
    store.save_idempotency(
      idem_key,
      route,
      actor_userid,
      p_hash,
      status,
      payload.stringify(),
    ) catch {
      _ => ()
    }
  }
  @plugin_kit.send_json(conn, status, payload)
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  try {
    self.route_request(req, body_reader, conn)
  } catch {
    err => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(err))
    }
  }
}

///|
async fn AppState::route_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = "/" + @plugin_kit.strip_app_prefix("/apps/shift", raw_path)
  let segs = @plugin_kit.split_path_segments(path)
  let n = segs.length()
  let method_str = match req.meth {
    Get => "GET"
    Head => "HEAD"
    Post => "POST"
    Put => "PUT"
    Delete => "DELETE"
    Patch => "PATCH"
    Options => "OPTIONS"
    _ => "OTHER"
  }

  // CORS / OPTIONS preflight
  if method_str == "OPTIONS" {
    drain_body(body_reader)
    @plugin_kit.send_text(conn, 204, "")
    return
  }

  // Health check (no auth required)
  if n == 2 && segs[0] == "api" && segs[1] == "health" &&
    (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("shift")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Short-link file downloads (signed short-lived random token)
  if n == 2 && segs[0] == "downloads" &&
    (method_str == "GET" || method_str == "HEAD") {
    drain_body(body_reader)
    self.downloads.serve(
      segs[1],
      conn,
      consume=false,
      is_head=method_str == "HEAD",
    )
    return
  }

  // Non-API requests -> serve SPA static files with precompressed .br / .gz
  if n == 0 || segs[0] != "api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/shift",
      raw_path,
      method_str == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  // All /api/* routes require host platform Bearer authentication
  let user = self.authenticate_request(req.headers)
  let is_staff_only = !user.can_approve_swap() && !user.can_audit()
  let only_emp = if is_staff_only { user.employee_id } else { "" }
  let idem_key = header_val(req.headers, "Idempotency-Key").trim().to_owned()

  // GET /api/me
  if n == 2 && segs[1] == "me" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["user"] = user.to_json()
    m["version"] = Json::string(self.config.version)
    m["pendingBadgeCount"] = Json::number(
      (if user.can_approve_swap() {
          self.store.pending_badge_count_for_manager()
        } else {
          0
        }).to_double(),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/dashboard
  if n == 2 && segs[1] == "dashboard" && method_str == "GET" {
    drain_body(body_reader)
    let store_id = query.get("storeId").unwrap_or("")
    let data = self.store.build_dashboard(user, store_id=store_id)
    @plugin_kit.send_json(conn, 200, data)
    return
  }

  // GET /api/stores & POST /api/stores
  if n == 2 && segs[1] == "stores" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["stores"] = Json::array(
      self.store.list_stores().map(fn(s) { s.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "stores" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    if self.store.check_idempotency(idem_key, "POST /api/stores", user.userid, ph)
      is Some((sc, saved)) {
      @plugin_kit.send_text(
        conn,
        sc,
        saved,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let created = self.store.create_store(body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      "POST /api/stores",
      user.userid,
      ph,
      201,
      created.to_json(),
    )
    return
  }

  // GET /api/employees, POST /api/employees, POST /api/employees/import-preview, POST /api/employees/import, POST /api/employees/{id}/resign
  if n == 2 && segs[1] == "employees" && method_str == "GET" {
    drain_body(body_reader)
    let store_id = query.get("storeId").unwrap_or("")
    let position = query.get("position").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let list = self.store.list_employees(
      store_id=store_id,
      position=position,
      status=status,
      only_employee_id=only_emp,
    )
    let redact = !user.can_manage()
    let m : Map[String, Json] = Map([])
    m["employees"] = Json::array(
      list.map(fn(e) { e.to_json(redact_sensitive=redact) }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "employees" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    if self.store.check_idempotency(
        idem_key,
        "POST /api/employees",
        user.userid,
        ph,
      )
      is Some((sc, saved)) {
      @plugin_kit.send_text(
        conn,
        sc,
        saved,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let created = self.store.create_employee(body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      "POST /api/employees",
      user.userid,
      ph,
      201,
      created.to_json(),
    )
    return
  }
  if n == 3 && segs[1] == "employees" && segs[2] == "import-preview" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let csv = json_str(body, "csv", "")
    let rows = self.store.preview_employees_csv(csv)
    let mut valid_cnt : Int32 = 0
    let mut err_cnt : Int32 = 0
    for r in rows {
      if r.valid { valid_cnt += 1 } else { err_cnt += 1 }
    }
    let m : Map[String, Json] = Map([])
    m["rows"] = Json::array(rows.map(fn(r) { r.to_json() }))
    m["validCount"] = Json::number(valid_cnt.to_double())
    m["errorCount"] = Json::number(err_cnt.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 3 && segs[1] == "employees" && segs[2] == "import" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let csv = json_str(body, "csv", "")
    let (imported, skipped, rows) = self.store.import_employees_csv(csv, user)
    let m : Map[String, Json] = Map([])
    m["importedCount"] = Json::number(imported.to_double())
    m["skippedCount"] = Json::number(skipped.to_double())
    m["rows"] = Json::array(rows.map(fn(r) { r.to_json() }))
    @plugin_kit.send_json(conn, 201, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "employees" && segs[3] == "resign" &&
    method_str == "POST" {
    drain_body(body_reader)
    let updated = self.store.resign_employee(segs[2], user)
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }

  // GET /api/qualifications & POST /api/qualifications
  if n == 2 && segs[1] == "qualifications" && method_str == "GET" {
    drain_body(body_reader)
    let store_id = query.get("storeId").unwrap_or("")
    let employee_id = if only_emp != "" {
      only_emp
    } else {
      query.get("employeeId").unwrap_or("")
    }
    let position = query.get("position").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let list = self.store.list_qualifications(
      store_id=store_id,
      employee_id=employee_id,
      position=position,
      status=status,
    )
    let m : Map[String, Json] = Map([])
    m["qualifications"] = Json::array(list.map(fn(q) { q.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "qualifications" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let created = self.store.create_qualification(body, user)
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }

  // GET /api/availability & POST /api/availability
  if n == 2 && segs[1] == "availability" && method_str == "GET" {
    drain_body(body_reader)
    let store_id = query.get("storeId").unwrap_or("")
    let employee_id = if only_emp != "" {
      only_emp
    } else {
      query.get("employeeId").unwrap_or("")
    }
    let list = self.store.list_availability(
      store_id=store_id,
      employee_id=employee_id,
    )
    let m : Map[String, Json] = Map([])
    m["availability"] = Json::array(list.map(fn(a) { a.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "availability" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let created = self.store.create_availability(body, user)
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }

  // GET /api/shift-templates & POST /api/shift-templates
  if n == 2 && segs[1] == "shift-templates" && method_str == "GET" {
    drain_body(body_reader)
    let store_id = query.get("storeId").unwrap_or("")
    let m : Map[String, Json] = Map([])
    m["templates"] = Json::array(
      self.store.list_shift_templates(store_id=store_id).map(fn(t) { t.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "shift-templates" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let created = self.store.create_shift_template(body, user)
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }

  // GET /api/coverage & POST /api/coverage-rules
  if n == 2 && segs[1] == "coverage" && method_str == "GET" {
    drain_body(body_reader)
    let store_id = query.get("storeId").unwrap_or("")
    let roster_id = query.get("rosterId").unwrap_or("")
    let rules = self.store.list_coverage_rules(store_id=store_id)
    let m : Map[String, Json] = Map([])
    m["rules"] = Json::array(rules.map(fn(r) { r.to_json() }))
    let resolved_roster_id = if roster_id != "" {
      roster_id
    } else {
      let rs = self.store.list_rosters(store_id=store_id)
      if rs.is_empty() { "" } else { rs[0].id }
    }
    if resolved_roster_id != "" {
      let check = self.store.evaluate_roster_publish_check(resolved_roster_id)
      m["rosterId"] = Json::string(resolved_roster_id)
      m["publishCheck"] = check.to_json()
    }
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "coverage-rules" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let created = self.store.upsert_coverage_rule(body, user)
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }

  // Rosters endpoints:
  // GET /api/rosters, POST /api/rosters
  if n == 2 && segs[1] == "rosters" && method_str == "GET" {
    drain_body(body_reader)
    let store_id = query.get("storeId").unwrap_or("")
    let week_start = query.get("weekStart").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let list = self.store.list_rosters(
      store_id=store_id,
      week_start=week_start,
      status=status,
      only_published_or_active=is_staff_only,
    )
    let m : Map[String, Json] = Map([])
    m["rosters"] = Json::array(list.map(fn(r) { r.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "rosters" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    if self.store.check_idempotency(
        idem_key,
        "POST /api/rosters",
        user.userid,
        ph,
      )
      is Some((sc, saved)) {
      @plugin_kit.send_text(
        conn,
        sc,
        saved,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let created = self.store.create_roster(body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      "POST /api/rosters",
      user.userid,
      ph,
      201,
      created.to_json(),
    )
    return
  }

  // GET /api/rosters/{id} (roster detail + filtered assignments + publish check + versions)
  if n == 3 && segs[1] == "rosters" && method_str == "GET" {
    drain_body(body_reader)
    let rid = segs[2]
    let roster = match self.store.get_roster(rid) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("排班表不存在")
    }
    if is_staff_only &&
      roster.status != "published" &&
      roster.status != "active" &&
      roster.status != "closed" {
      raise @plugin_kit.Forbidden("员工仅可查看已发布的排班表")
    }
    let position = query.get("position").unwrap_or("")
    let work_date = query.get("date").unwrap_or("")
    let emp_filter = if only_emp != "" {
      only_emp
    } else {
      query.get("employeeId").unwrap_or("")
    }
    let assigns = self.store.list_assignments(
      roster_id=rid,
      employee_id=emp_filter,
      position=position,
      work_date=work_date,
    )
    let versions = self.store.list_rosters(
      store_id=roster.store_id,
      week_start=roster.week_start,
      only_published_or_active=is_staff_only,
    )
    let check = self.store.evaluate_roster_publish_check(rid)
    let m : Map[String, Json] = Map([])
    m["roster"] = roster.to_json()
    m["assignments"] = Json::array(assigns.map(fn(a) { a.to_json() }))
    m["publishCheck"] = check.to_json()
    m["versions"] = Json::array(versions.map(fn(v) { v.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/rosters/{id}/generate-preview
  if n == 4 && segs[1] == "rosters" && segs[3] == "generate-preview" &&
    method_str == "POST" {
    drain_body(body_reader)
    let (suggestions, remaining_gaps) = self.store.generate_roster_preview(segs[2])
    let m : Map[String, Json] = Map([])
    m["rosterId"] = Json::string(segs[2])
    m["suggestions"] = Json::array(suggestions.map(fn(s) { s.to_json() }))
    m["remainingGaps"] = Json::array(remaining_gaps.map(fn(g) { g.to_json() }))
    m["dryRun"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/rosters/{id}/assignments
  if n == 4 && segs[1] == "rosters" && segs[3] == "assignments" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    let route_key = "POST /api/rosters/\{segs[2]}/assignments"
    if self.store.check_idempotency(idem_key, route_key, user.userid, ph)
      is Some((sc, saved)) {
      @plugin_kit.send_text(
        conn,
        sc,
        saved,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let created = self.store.add_assignment(segs[2], body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_key,
      user.userid,
      ph,
      201,
      created.to_json(),
    )
    return
  }

  // DELETE /api/rosters/{id}/assignments/{aid}
  if n == 5 && segs[1] == "rosters" && segs[3] == "assignments" &&
    method_str == "DELETE" {
    drain_body(body_reader)
    self.store.delete_assignment(segs[2], segs[4], user)
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/rosters/{id}/submit-review, publish, activate, close, new-version
  if n == 4 && segs[1] == "rosters" && segs[3] == "submit-review" &&
    method_str == "POST" {
    drain_body(body_reader)
    let updated = self.store.transition_roster_status(segs[2], "review", user)
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }
  if n == 4 && segs[1] == "rosters" && segs[3] == "publish" &&
    method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    let route_key = "POST /api/rosters/\{segs[2]}/publish"
    if self.store.check_idempotency(idem_key, route_key, user.userid, ph)
      is Some((sc, saved)) {
      @plugin_kit.send_text(
        conn,
        sc,
        saved,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let confirm_gaps = json_bool(body, "confirmGaps", false)
    let confirm_reason = json_str(body, "confirmReason", "")
    let (updated, check, notified) = self.store.publish_roster(
      segs[2],
      confirm_gaps,
      confirm_reason,
      user,
    )
    let m : Map[String, Json] = Map([])
    m["roster"] = updated.to_json()
    m["publishCheck"] = check.to_json()
    m["notifiedCount"] = Json::number(notified.to_double())
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      route_key,
      user.userid,
      ph,
      200,
      Json::object(m),
    )
    return
  }
  if n == 4 && segs[1] == "rosters" && segs[3] == "activate" &&
    method_str == "POST" {
    drain_body(body_reader)
    let updated = self.store.transition_roster_status(segs[2], "active", user)
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }
  if n == 4 && segs[1] == "rosters" && segs[3] == "close" &&
    method_str == "POST" {
    drain_body(body_reader)
    let updated = self.store.transition_roster_status(segs[2], "closed", user)
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }
  if n == 4 && segs[1] == "rosters" && segs[3] == "new-version" &&
    method_str == "POST" {
    drain_body(body_reader)
    let created = self.store.create_roster_new_version(segs[2], user)
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }

  // Swap Requests:
  // GET /api/swap-requests, POST /api/swap-requests
  if n == 2 && segs[1] == "swap-requests" && method_str == "GET" {
    drain_body(body_reader)
    let store_id = query.get("storeId").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let list = self.store.list_swap_requests(
      store_id=store_id,
      status=status,
      only_employee_id=only_emp,
    )
    let m : Map[String, Json] = Map([])
    m["swapRequests"] = Json::array(list.map(fn(s) { s.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "swap-requests" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    if self.store.check_idempotency(
        idem_key,
        "POST /api/swap-requests",
        user.userid,
        ph,
      )
      is Some((sc, saved)) {
      @plugin_kit.send_text(
        conn,
        sc,
        saved,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let created = self.store.create_swap_request(body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      "POST /api/swap-requests",
      user.userid,
      ph,
      201,
      created.to_json(),
    )
    return
  }
  if n == 4 && segs[1] == "swap-requests" && segs[3] == "accept" &&
    method_str == "POST" {
    drain_body(body_reader)
    let updated = self.store.accept_swap_request(segs[2], user)
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }
  if n == 4 && segs[1] == "swap-requests" && segs[3] == "approve" &&
    method_str == "POST" {
    drain_body(body_reader)
    let updated = self.store.approve_swap_request(segs[2], user)
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }
  if n == 4 && segs[1] == "swap-requests" && segs[3] == "reject" &&
    method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let reason = json_str(body, "reason", "未通过审批")
    let updated = self.store.reject_swap_request(segs[2], reason, user)
    @plugin_kit.send_json(conn, 200, updated.to_json())
    return
  }

  // Attendance:
  // GET /api/attendance, POST /api/attendance
  if n == 2 && segs[1] == "attendance" && method_str == "GET" {
    drain_body(body_reader)
    let store_id = query.get("storeId").unwrap_or("")
    let work_date = query.get("date").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let list = self.store.list_attendance(
      store_id=store_id,
      work_date=work_date,
      status=status,
      only_employee_id=only_emp,
    )
    let m : Map[String, Json] = Map([])
    m["attendance"] = Json::array(list.map(fn(a) { a.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "attendance" && method_str == "POST" {
    let (raw, body) = read_body_raw_and_object(body_reader)
    let ph = payload_sha256(raw)
    if self.store.check_idempotency(
        idem_key,
        "POST /api/attendance",
        user.userid,
        ph,
      )
      is Some((sc, saved)) {
      @plugin_kit.send_text(
        conn,
        sc,
        saved,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let created = self.store.record_attendance(body, user)
    send_idempotent_json(
      self.store,
      conn,
      idem_key,
      "POST /api/attendance",
      user.userid,
      ph,
      201,
      created.to_json(),
    )
    return
  }

  // Reports & CSV handoff export
  if n == 2 && segs[1] == "reports" && method_str == "GET" {
    drain_body(body_reader)
    if !user.can_approve_swap() && !user.can_audit() {
      raise @plugin_kit.Forbidden("仅班组主管、门店经理或审计员可查看排班统计报表")
    }
    let store_id = query.get("storeId").unwrap_or("")
    let roster_id = query.get("rosterId").unwrap_or("")
    let rep = self.store.build_reports(store_id=store_id, roster_id=roster_id)
    @plugin_kit.send_json(conn, 200, rep)
    return
  }
  if n == 3 && segs[1] == "reports" && segs[2] == "export" &&
    method_str == "GET" {
    drain_body(body_reader)
    if !user.can_approve_swap() && !user.can_audit() {
      raise @plugin_kit.Forbidden("仅授权管理人员可导出交接班与工时明细")
    }
    let store_id = query.get("storeId").unwrap_or("")
    let roster_id = query.get("rosterId").unwrap_or("")
    let csv = self.store.export_handoff_csv(
      store_id=store_id,
      roster_id=roster_id,
    )
    if query.get("mode").unwrap_or("") == "shortlink" {
      let token = self.downloads.create_bytes(
        "shift-handoff-\{store_id}.csv",
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
        inline=false,
      )
      let m : Map[String, Json] = Map([])
      m["url"] = Json::string("/apps/shift/downloads/\{token}")
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      "shift-handoff.csv",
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

  // Outbox notifications (visible & retryable)
  if n == 2 && segs[1] == "outbox" && method_str == "GET" {
    drain_body(body_reader)
    if !user.can_approve_swap() && !user.can_audit() {
      raise @plugin_kit.Forbidden("无权查看通知队列")
    }
    let status = query.get("status").unwrap_or("")
    let m : Map[String, Json] = Map([])
    m["outbox"] = Json::array(
      self.store.list_outbox(status=status).map(fn(o) { o.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 4 && segs[1] == "outbox" && segs[3] == "retry" &&
    method_str == "POST" {
    drain_body(body_reader)
    if !user.can_approve_swap() {
      raise @plugin_kit.Forbidden("无权重试通知投递")
    }
    let item = match self.store.get_outbox(segs[2]) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("通知记录不存在")
    }
    let ok = self.deliver_outbox_item(item, operator_token=Some(user.token))
    let refreshed = self.store.get_outbox(segs[2]).unwrap_or(item)
    let m : Map[String, Json] = Map([])
    m["delivered"] = Json::boolean(ok)
    m["record"] = refreshed.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Uploads (20MB max, sha256 dedupe, random key, re-auth on download)
  if n == 2 && segs[1] == "uploads" && method_str == "POST" {
    let ct = header_val(req.headers, "Content-Type")
    let raw_bytes = @plugin_kit.read_body_bytes(
      body_reader,
      @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
    )
    let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
    let mut store_id = ""
    let mut entity_type = "attendance"
    let mut entity_id = ""
    let mut file_part : @plugin_kit.MultipartPart? = None
    for p in parts {
      if p.filename is Some(_) {
        file_part = Some(p)
      } else {
        let val = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
        if p.name == "storeId" {
          store_id = val
        } else if p.name == "entityType" {
          entity_type = val
        } else if p.name == "entityId" {
          entity_id = val
        }
      }
    }
    let fp = match file_part {
      Some(p) => p
      None => raise @plugin_kit.BadRequest("MISSING_FILE", "请上传附件文件")
    }
    let fname = fp.filename.unwrap_or("evidence.bin")
    let validated = match
      @plugin_kit.validate_upload(
        fname,
        fp.content_type,
        fp.data,
        allowed_exts=[".jpg", ".jpeg", ".png", ".webp", ".pdf"],
        max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
      ) {
      Ok(v) => v
      Err(e) => raise e
    }
    let digest = @plugin_kit.sha256_hex(fp.data)
    // SHA-256 deduplication per store
    if self.store.find_upload_by_sha256(digest, store_id) is Some(existing) {
      @plugin_kit.send_json(conn, 200, existing.to_json())
      return
    }
    let rand_key = @plugin_kit.random_hex(12)
    let uid = "upl_\{rand_key}"
    let storage_path = "\{self.config.uploads_dir}/\{uid}\{validated.ext}"
    @fs.write_file(storage_path, fp.data) catch {
      e => raise @plugin_kit.Internal("保存附件失败: \{e}")
    }
    let rec : UploadRecord = {
      id: uid,
      store_id,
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
        // Re-authenticate & authorize download
        if !user.can_approve_swap() && !user.can_audit() &&
          u.uploaded_by != user.userid {
          raise @plugin_kit.Forbidden("无权下载该附件证据")
        }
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

  // Saved Views
  if n == 2 && segs[1] == "views" && method_str == "GET" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["views"] = Json::array(
      self.store.list_saved_views(user.userid).map(fn(v) { v.to_json() }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "views" && method_str == "POST" {
    let (_, body) = read_body_raw_and_object(body_reader)
    let created = self.store.create_saved_view(
      user.userid,
      json_str(body, "name", ""),
      json_str(body, "entityType", "roster"),
      json_str(body, "filterJson", "{}"),
    )
    @plugin_kit.send_json(conn, 201, created.to_json())
    return
  }
  if n == 3 && segs[1] == "views" && method_str == "DELETE" {
    drain_body(body_reader)
    self.store.delete_saved_view(segs[2], user.userid)
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Roles, Audit & Host Departments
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
    let (_, body) = read_body_raw_and_object(body_reader)
    let created = self.store.upsert_role_binding(
      json_int(body, "userid", 0),
      json_str(body, "role", ""),
      json_str(body, "storeId", ""),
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
    if !user.can_audit() && !user.can_approve_swap() {
      raise @plugin_kit.Forbidden("无权查看排班审计日志")
    }
    let store_id = query.get("storeId").unwrap_or("")
    let m : Map[String, Json] = Map([])
    m["events"] = Json::array(
      self.store.list_audit_events(store_id=store_id, limit=120).map(fn(e) {
        e.to_json()
      }),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if n == 2 && segs[1] == "departments" && method_str == "GET" {
    drain_body(body_reader)
    let deps = self.fetch_departments(Some(user.token))
    let m : Map[String, Json] = Map([])
    m["departments"] = Json::array(deps.map(fn(d) { d.to_json() }))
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
