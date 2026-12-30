///|
/// Shared application state and HTTP router for the Roster MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : ((String) -> Array[DepartmentLite])?
  mut org_sync_hook : ((String) -> (Array[@plugin_kit.DepartmentInfo], Array[@plugin_kit.UserSearchItem]))?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    default_company_name=config.default_company_name,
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
    user_cache: Map([]),
    auth_hook: None,
    notify_hook: None,
    badge_hook: None,
    departments_hook: None,
    org_sync_hook: None,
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
pub fn AppState::set_departments_hook(
  self : AppState,
  hook : ((String) -> Array[DepartmentLite])?,
) -> Unit {
  self.departments_hook = hook
}

///|
pub fn AppState::set_org_sync_hook(
  self : AppState,
  hook : ((String) -> (Array[@plugin_kit.DepartmentInfo], Array[@plugin_kit.UserSearchItem]))?,
) -> Unit {
  self.org_sync_hook = hook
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
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为有效 JSON")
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
  for k, v in headers {
    if k.to_string().to_lower() == "content-type" {
      return v
    }
  }
  ""
}

///|
fn multipart_file_part(
  parts : Array[@plugin_kit.MultipartPart],
  names : Array[String],
) -> @plugin_kit.MultipartPart? {
  for p in parts {
    if names.contains(p.name) && p.filename is Some(_) {
      return Some(p)
    }
  }
  for p in parts {
    if p.filename is Some(_) {
      return Some(p)
    }
  }
  None
}

///|
fn multipart_field_str(
  parts : Array[@plugin_kit.MultipartPart],
  name : String,
  fallback : String,
) -> String {
  for p in parts {
    if p.name == name && p.filename is None {
      let s = @utf8.decode(p.data) catch { _ => "" }
      let t = s.trim().to_owned()
      if t != "" {
        return t
      }
    }
  }
  fallback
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
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/roster/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/roster/api/") {
    return pathname[12:].to_owned()
  }
  pathname
}

///|
fn can_view_employee(user : AuthUser, emp : EmployeeRecord) -> Bool {
  user.is_admin || (emp.userid > 0 && emp.userid == user.userid)
}

///|
fn require_admin(user : AuthUser, msg : String) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden(msg)
  }
}

///|
fn matches_query(emp : EmployeeRecord, q : String) -> Bool {
  if q == "" {
    return true
  }
  let lq = q.to_lower()
  emp.name.to_lower().contains(lq) ||
  emp.english_name.to_lower().contains(lq) ||
  emp.employee_no.to_lower().contains(lq) ||
  emp.department_name.to_lower().contains(lq) ||
  emp.position.to_lower().contains(lq) ||
  emp.phone.to_lower().contains(lq) ||
  emp.email.to_lower().contains(lq) ||
  emp.work_location.to_lower().contains(lq)
}

///|
fn parse_non_neg_int(raw : String, fallback : Int32) -> Int32 {
  let s = raw.trim().to_owned()
  if s == "" {
    return fallback
  }
  let v = @string.parse_int(s) catch { _ => return fallback }
  if v < 0 { fallback } else { v }
}

///|
/// Match an employee record against a unified-search term using ONLY allowed
/// public/authorized roster fields (strictly excluding sensitive HR fields such
/// as ID card, salary, personal phone, emergency contacts, private notes, etc.).
fn matches_unified_search(emp : EmployeeRecord, term : String) -> Bool {
  let lq = term.trim().to_owned().to_lower()
  if lq == "" {
    return false
  }
  emp.name.to_lower().contains(lq) ||
  emp.english_name.to_lower().contains(lq) ||
  emp.employee_no.to_lower().contains(lq) ||
  emp.department_name.to_lower().contains(lq) ||
  emp.position.to_lower().contains(lq) ||
  emp.job_level.to_lower().contains(lq) ||
  emp.email.to_lower().contains(lq) ||
  emp.work_location.to_lower().contains(lq) ||
  emp.status.to_lower().contains(lq) ||
  status_label_zh(emp.status).to_lower().contains(lq) ||
  status_label_en(emp.status).to_lower().contains(lq) ||
  emp.employment_type.to_lower().contains(lq) ||
  employment_type_label_zh(emp.employment_type).to_lower().contains(lq) ||
  employment_type_label_en(emp.employment_type).to_lower().contains(lq)
}

///|
fn matches_contract_filter(
  emp : EmployeeRecord,
  filter : String,
  today : String,
) -> Bool {
  if filter == "" || filter == "all" {
    return true
  }
  let (days_opt, tier) = calc_contract_alert(
    emp.contract_end_date,
    emp.contract_type,
    emp.status,
    today,
  )
  match filter {
    "expired" => tier == "expired"
    "15" =>
      match days_opt {
        Some(d) => d <= 15
        None => false
      }
    "30" =>
      match days_opt {
        Some(d) => d <= 30
        None => false
      }
    "60" | "expiring" =>
      match days_opt {
        Some(d) => d <= 60
        None => false
      }
    _ => true
  }
}

///|
fn build_dashboard_json(
  employees : Array[EmployeeRecord],
  movements : Array[MovementRecord],
  credentials : Array[EmployeeCredential],
  pending_review_count : Int32,
  today : String,
) -> Json {
  let mut total_active : Int32 = 0
  let mut active_regular : Int32 = 0
  let mut probation_count : Int32 = 0
  let mut resigning_count : Int32 = 0
  let mut resigned_count : Int32 = 0
  let mut contract_expired : Int32 = 0
  let mut contract_15 : Int32 = 0
  let mut contract_30 : Int32 = 0
  let mut contract_60 : Int32 = 0
  let mut probation_overdue : Int32 = 0
  let mut probation_7 : Int32 = 0
  let mut probation_15 : Int32 = 0
  let mut probation_30 : Int32 = 0
  let mut credential_expired : Int32 = 0
  let mut credential_30 : Int32 = 0
  let mut credential_60 : Int32 = 0
  let mut upcoming_birthdays_30 : Int32 = 0
  let mut upcoming_anniversaries_30 : Int32 = 0

  let active_emp_ids : Map[String, Bool] = Map([])

  for e in employees {
    if e.status == "resigned" {
      resigned_count += 1
      continue
    }
    active_emp_ids[e.id] = true
    total_active += 1
    match e.status {
      "active" => active_regular += 1
      "probation" => probation_count += 1
      "resigning" => resigning_count += 1
      _ => ()
    }

    let (days_opt, tier) = calc_contract_alert(
      e.contract_end_date,
      e.contract_type,
      e.status,
      today,
    )
    if tier == "expired" {
      contract_expired += 1
    }
    if days_opt is Some(d) {
      if d <= 15 {
        contract_15 += 1
      }
      if d <= 30 {
        contract_30 += 1
      }
      if d <= 60 {
        contract_60 += 1
      }
    }

    let (pdays_opt, ptier) = calc_probation_alert(
      e.probation_end_date,
      e.regular_date,
      e.status,
      today,
    )
    if ptier == "overdue" {
      probation_overdue += 1
    }
    if pdays_opt is Some(pd) {
      if pd <= 7 {
        probation_7 += 1
      }
      if pd <= 15 {
        probation_15 += 1
      }
      if pd <= 30 {
        probation_30 += 1
      }
    }

    if days_until_month_day(e.birthday, today) is Some(bd) && bd <= 30 {
      upcoming_birthdays_30 += 1
    }
    let (ad_opt, _) = calc_next_anniversary(e.hire_date, e.status, today)
    if ad_opt is Some(ad) && ad <= 30 {
      upcoming_anniversaries_30 += 1
    }
  }

  for c in credentials {
    if !active_emp_ids.contains(c.employee_id) {
      continue
    }
    let (cdays_opt, ctier) = calc_credential_alert(c.expiry_date, today)
    if ctier == "expired" {
      credential_expired += 1
    }
    if cdays_opt is Some(cd) {
      if cd <= 30 {
        credential_30 += 1
      }
      if cd <= 60 {
        credential_60 += 1
      }
    }
  }

  let analytics = build_workforce_analytics_json(employees, today)

  let obj : Map[String, Json] = Map([])
  obj["totalEmployees"] = Json::number(employees.length().to_double())
  obj["totalActive"] = Json::number(total_active.to_double())
  obj["activeRegular"] = Json::number(active_regular.to_double())
  obj["probationCount"] = Json::number(probation_count.to_double())
  obj["resigningCount"] = Json::number(resigning_count.to_double())
  obj["resignedCount"] = Json::number(resigned_count.to_double())
  obj["contractExpired"] = Json::number(contract_expired.to_double())
  obj["contractExpiring15"] = Json::number(contract_15.to_double())
  obj["contractExpiring30"] = Json::number(contract_30.to_double())
  obj["contractExpiring60"] = Json::number(contract_60.to_double())
  obj["probationOverdue"] = Json::number(probation_overdue.to_double())
  obj["probationExpiring7"] = Json::number(probation_7.to_double())
  obj["probationExpiring15"] = Json::number(probation_15.to_double())
  obj["probationExpiring30"] = Json::number(probation_30.to_double())
  obj["credentialExpired"] = Json::number(credential_expired.to_double())
  obj["credentialExpiring30"] = Json::number(credential_30.to_double())
  obj["credentialExpiring60"] = Json::number(credential_60.to_double())
  obj["pendingReviewCount"] = Json::number(pending_review_count.to_double())
  obj["upcomingBirthdays30"] = Json::number(upcoming_birthdays_30.to_double())
  obj["upcomingAnniversaries30"] = Json::number(
    upcoming_anniversaries_30.to_double(),
  )
  obj["movementsCount"] = Json::number(movements.length().to_double())
  if analytics is Object(am) {
    obj["departmentBreakdown"] = am
      .get("departmentBreakdown")
      .unwrap_or(Json::array([]))
    obj["employmentTypeBreakdown"] = am
      .get("employmentTypeBreakdown")
      .unwrap_or(Json::array([]))
    obj["tenureBreakdown"] = am
      .get("tenureBreakdown")
      .unwrap_or(Json::array([]))
    obj["educationBreakdown"] = am
      .get("educationBreakdown")
      .unwrap_or(Json::array([]))
    obj["avgTenureYears"] = am
      .get("avgTenureYears")
      .unwrap_or(Json::number(0.0))
  }
  obj["today"] = Json::string(today)
  Json::object(obj)
}

///|
fn build_upcoming_events(
  employees : Array[EmployeeRecord],
  today : String,
  window_days~ : Int32 = 45,
) -> (Array[Json], Array[Json]) {
  let birthdays : Array[(Int32, Json)] = []
  let anniversaries : Array[(Int32, Json)] = []
  for e in employees {
    if e.status == "resigned" {
      continue
    }
    if days_until_month_day(e.birthday, today) is Some(bd) && bd <= window_days {
      let item : Map[String, Json] = Map([])
      item["employeeId"] = Json::string(e.id)
      item["userid"] = Json::number(e.userid.to_double())
      item["name"] = Json::string(e.name)
      item["avatar"] = Json::string(e.avatar)
      item["departmentName"] = Json::string(e.department_name)
      item["position"] = Json::string(e.position)
      item["birthday"] = Json::string(e.birthday)
      item["daysLeft"] = Json::number(bd.to_double())
      birthdays.push((bd, Json::object(item)))
    }
    let (ad_opt, years) = calc_next_anniversary(e.hire_date, e.status, today)
    if ad_opt is Some(ad) && ad <= window_days && years > 0 {
      let item : Map[String, Json] = Map([])
      item["employeeId"] = Json::string(e.id)
      item["userid"] = Json::number(e.userid.to_double())
      item["name"] = Json::string(e.name)
      item["avatar"] = Json::string(e.avatar)
      item["departmentName"] = Json::string(e.department_name)
      item["position"] = Json::string(e.position)
      item["hireDate"] = Json::string(e.hire_date)
      item["years"] = Json::number(years.to_double())
      item["daysLeft"] = Json::number(ad.to_double())
      anniversaries.push((ad, Json::object(item)))
    }
  }
  birthdays.sort_by((a, b) => a.0.compare(b.0))
  anniversaries.sort_by((a, b) => a.0.compare(b.0))
  (birthdays.map(x => x.1), anniversaries.map(x => x.1))
}

///|
/// Main HTTP request entry point.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_path)

  // Non-API requests -> serve precompressed SPA static assets
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    let is_head = req.meth == @http.Head
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/roster",
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)

  // 1. Unauthenticated health check: GET /api/health
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("roster")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // 2. Unauthenticated single-use short-link downloads: GET/HEAD /api/downloads/:token
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    self.downloads.serve(token, conn, consume=true, is_head=req.meth == @http.Head)
    return
  }

  // 3. All other /api/* endpoints require authentication
  try {
    let user = self.authenticate_request(req.headers)
    let today = today_iso_date()

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let cfg = self.store.get_celebration_config()
      let my_emp = self.store.get_employee_by_userid(user.userid)
      let all_emps = self.store.list_employees()
      let mut expiring_60 : Int32 = 0
      let mut prob_30 : Int32 = 0
      for e in all_emps {
        let (days_opt, _) = calc_contract_alert(
          e.contract_end_date,
          e.contract_type,
          e.status,
          today,
        )
        if days_opt is Some(d) && d <= 60 {
          expiring_60 += 1
        }
        let (pd_opt, _) = calc_probation_alert(
          e.probation_end_date,
          e.regular_date,
          e.status,
          today,
        )
        if pd_opt is Some(pd) && pd <= 30 {
          prob_30 += 1
        }
      }
      let all_creds = self.store.list_credentials()
      let mut cred_30 : Int32 = 0
      for c in all_creds {
        let (cd_opt, _) = calc_credential_alert(c.expiry_date, today)
        if cd_opt is Some(cd) && cd <= 30 {
          cred_30 += 1
        }
      }
      let pending_reviews = if user.is_admin {
        self.store.count_pending_profile_change_requests()
      } else {
        0
      }
      let obj : Map[String, Json] = Map([])
      obj["userid"] = Json::number(user.userid.to_double())
      obj["nickname"] = Json::string(user.nickname)
      obj["email"] = Json::string(user.email)
      obj["avatar"] = Json::string(user.avatar)
      obj["isAdmin"] = Json::boolean(user.is_admin)
      obj["companyName"] = Json::string(cfg.company_name)
      obj["myEmployeeId"] = match my_emp {
        Some(e) => Json::string(e.id)
        None => Json::null()
      }
      obj["contractExpiringCount"] = Json::number(expiring_60.to_double())
      obj["probationAlertCount"] = Json::number(prob_30.to_double())
      obj["credentialAlertCount"] = Json::number(cred_30.to_double())
      obj["pendingReviewCount"] = Json::number(pending_reviews.to_double())
      obj["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // GET /api/dashboard
    if segs.length() == 2 && segs[1] == "dashboard" && req.meth == @http.Get {
      drain_body(body_reader)
      let all_emps = self.store.list_employees()
      let visible_emps = if user.is_admin {
        all_emps
      } else {
        all_emps.filter(e => can_view_employee(user, e))
      }
      let all_movs = self.store.list_movements()
      let visible_movs = if user.is_admin {
        all_movs
      } else {
        let my_ids = visible_emps.map(e => e.id)
        all_movs.filter(m => my_ids.contains(m.employee_id))
      }
      let all_creds = self.store.list_credentials()
      let visible_creds = if user.is_admin {
        all_creds
      } else {
        let my_ids = visible_emps.map(e => e.id)
        all_creds.filter(c => my_ids.contains(c.employee_id))
      }
      let pending_reviews = if user.is_admin {
        self.store.count_pending_profile_change_requests()
      } else {
        0
      }
      @plugin_kit.send_json(
        conn,
        200,
        build_dashboard_json(
          visible_emps,
          visible_movs,
          visible_creds,
          pending_reviews,
          today,
        ),
      )
      return
    }

    // GET /api/org/tree (Reporting Tree + Department Tree + Workforce Structure Analytics)
    if segs.length() == 3 &&
      segs[1] == "org" &&
      segs[2] == "tree" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let include_resigned = query.get("includeResigned").unwrap_or("") == "1"
      let all_emps = self.store.list_employees()
      let res : Map[String, Json] = Map([])
      res["reportingTree"] = build_reporting_tree_json(
        all_emps,
        include_resigned~,
      )
      res["departmentTree"] = build_department_tree_json(
        all_emps,
        include_resigned~,
      )
      res["analytics"] = build_workforce_analytics_json(all_emps, today)
      res["today"] = Json::string(today)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/org/departments
    if segs.length() == 3 &&
      segs[1] == "org" &&
      segs[2] == "departments" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let host_depts = self.list_host_departments(user.token)
      let out : Array[DepartmentLite] = []
      let seen_names : Map[String, Bool] = Map([])
      for d in host_depts {
        if d.name != "" {
          seen_names[d.name] = true
          out.push(d)
        }
      }
      // Merge existing employee departments as fallback
      let emps = self.store.list_employees()
      let mut synthetic_id : Int32 = 9000
      for e in emps {
        let dn = e.department_name.trim().to_owned()
        if dn != "" && !seen_names.contains(dn) {
          seen_names[dn] = true
          synthetic_id += 1
          out.push({
            id: if e.department_id > 0 { e.department_id } else { synthetic_id },
            name: dn,
            parent_id: 0,
            level: 1,
            member_count: 0,
          })
        }
      }
      let res : Map[String, Json] = Map([])
      res["departments"] = Json::array(out.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/org/sync (also alias POST /api/sync-org)
    if (
        (segs.length() == 3 && segs[1] == "org" && segs[2] == "sync") ||
        (segs.length() == 2 && segs[1] == "sync-org")
      ) &&
      req.meth == @http.Post {
      drain_body(body_reader)
      require_admin(user, "仅 HR 或管理员可执行组织架构同步")
      let sync_res = self.sync_organization(user)
      @plugin_kit.send_json(conn, 200, sync_res.to_json())
      return
    }

    // GET /api/users/resolve?ids=1,2,3
    if segs.length() == 3 &&
      segs[1] == "users" &&
      segs[2] == "resolve" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let ids_raw = query.get("ids").unwrap_or("")
      let ids = @plugin_kit.parse_admin_ids(ids_raw)
      let resolved = self.resolve_users(ids, Some(user.token))
      let arr : Array[Json] = []
      for _, u in resolved {
        arr.push(u.to_json())
      }
      let res : Map[String, Json] = Map([])
      res["users"] = Json::array(arr)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated cross-app search)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = {
        let t1 = query.get("term").unwrap_or("").trim().to_owned()
        if t1 != "" {
          t1
        } else {
          query.get("q").unwrap_or("").trim().to_owned()
        }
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
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let entries : Array[Json] = []
      let mut has_more = false
      if raw_term != "" {
        let hits = self.store
          .list_employees()
          .filter(e => {
            can_view_employee(user, e) && matches_unified_search(e, raw_term)
          })
        if offset < hits.length() {
          let end_idx = if offset + limit < hits.length() {
            offset + limit
          } else {
            hits.length()
          }
          has_more = hits.length() > offset + limit
          for i = offset; i < end_idx; i = i + 1 {
            let emp = hits[i]
            let desc_parts : Array[String] = []
            if emp.employee_no != "" {
              desc_parts.push(emp.employee_no)
            }
            if emp.department_name != "" {
              desc_parts.push(emp.department_name)
            }
            if emp.position != "" {
              if emp.job_level != "" {
                desc_parts.push("\{emp.position} (\{emp.job_level})")
              } else {
                desc_parts.push(emp.position)
              }
            }
            if emp.work_location != "" {
              desc_parts.push(emp.work_location)
            }
            if emp.email != "" {
              desc_parts.push(emp.email)
            }

            let tags : Array[Json] = []
            let status_tone = match emp.status {
              "active" => "success"
              "probation" => "warning"
              "resigning" => "danger"
              _ => "muted"
            }
            let status_tag : Map[String, Json] = Map([])
            status_tag["name"] = Json::string(
              if is_en {
                status_label_en(emp.status)
              } else {
                status_label_zh(emp.status)
              },
            )
            status_tag["tone"] = Json::string(status_tone)
            tags.push(Json::object(status_tag))

            if emp.department_name != "" && tags.length() < 3 {
              let dept_tag : Map[String, Json] = Map([])
              dept_tag["name"] = Json::string(emp.department_name)
              dept_tag["tone"] = Json::string("info")
              tags.push(Json::object(dept_tag))
            }

            if emp.employment_type != "" && tags.length() < 3 {
              let et_tag : Map[String, Json] = Map([])
              et_tag["name"] = Json::string(
                if is_en {
                  employment_type_label_en(emp.employment_type)
                } else {
                  employment_type_label_zh(emp.employment_type)
                },
              )
              et_tag["tone"] = Json::string("muted")
              tags.push(Json::object(et_tag))
            }

            let open_query : Map[String, Json] = Map([])
            open_query["employeeId"] = Json::string(emp.id)
            let open_obj : Map[String, Json] = Map([])
            open_obj["key"] = Json::string("home")
            open_obj["query"] = Json::object(open_query)

            let activity = if emp.updated_at != "" {
              emp.updated_at
            } else if emp.created_at != "" {
              emp.created_at
            } else {
              emp.hire_date
            }

            let entry : Map[String, Json] = Map([])
            entry["id"] = Json::string(emp.id)
            entry["title"] = Json::string(emp.name)
            entry["desc"] = Json::string(desc_parts.join(" · "))
            entry["activity"] = Json::string(activity)
            entry["icon"] = Json::string(emp.avatar)
            entry["tags"] = Json::array(tags)
            entry["open"] = Json::object(open_obj)
            entries.push(Json::object(entry))
          }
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

    // GET /api/employees
    if segs.length() == 2 && segs[1] == "employees" && req.meth == @http.Get {
      drain_body(body_reader)
      let q = query.get("q").unwrap_or("").trim().to_owned()
      let dept = query.get("department").unwrap_or("").trim().to_owned()
      let status = query.get("status").unwrap_or("").trim().to_owned()
      let emp_type = query.get("employmentType").unwrap_or("").trim().to_owned()
      let contract_alert = query
        .get("contractAlert")
        .unwrap_or("")
        .trim()
        .to_owned()
      let all = self.store.list_employees()
      let mask = !user.is_admin
      let filtered = all.filter(e => {
        if !can_view_employee(user, e) {
          return false
        }
        if dept != "" && dept != "all" && e.department_name != dept {
          return false
        }
        if status != "" && status != "all" && e.status != status {
          return false
        }
        if emp_type != "" && emp_type != "all" && e.employment_type != emp_type {
          return false
        }
        if !matches_contract_filter(e, contract_alert, today) {
          return false
        }
        matches_query(e, q)
      })
      let res : Map[String, Json] = Map([])
      res["employees"] = Json::array(
        filtered.map(e => e.to_json(today~, mask_sensitive=mask)),
      )
      res["total"] = Json::number(filtered.length().to_double())
      res["isAdmin"] = Json::boolean(user.is_admin)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/employees
    if segs.length() == 2 && segs[1] == "employees" && req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可新增员工档案")
      let body = read_optional_json_object(body_reader)
      let name = json_str(body, "name", "").trim().to_owned()
      if name == "" {
        raise @plugin_kit.BadRequest("MISSING_NAME", "请填写员工姓名")
      }
      let status = {
        let s = json_str(body, "status", "active").trim().to_owned()
        if valid_employee_status(s) { s } else { "active" }
      }
      let emp_type = {
        let s = json_str(body, "employmentType", "full_time").trim().to_owned()
        if valid_employment_type(s) { s } else { "full_time" }
      }
      let userid = json_int(body, "userid", 0)
      if userid > 0 {
        if self.store.get_employee_by_userid(userid) is Some(dup) {
          raise @plugin_kit.Conflict(
            "USERID_EXISTS",
            "该组织成员已关联档案：\{dup.name}（\{dup.employee_no}）",
          )
        }
      }
      let emp_no = {
        let raw = json_str(body, "employeeNo", "").trim().to_owned()
        if raw == "" { self.store.next_employee_no() } else { raw }
      }
      let now = @plugin_kit.now_iso()
      let id = "emp_" + @plugin_kit.random_hex(6)
      let mut mgr_id = json_str(body, "managerId", "").trim().to_owned()
      let mut mgr_name = json_str(body, "managerName", "").trim().to_owned()
      if mgr_id != "" && mgr_name == "" {
        if self.store.get_employee(mgr_id) is Some(m_emp) {
          mgr_name = m_emp.name
        }
      } else if mgr_id == "" && mgr_name != "" {
        if self.store.get_employee_by_name(mgr_name) is Some(m_emp) {
          mgr_id = m_emp.id
        }
      }
      let cf_map = json_str_map(body, "customFields")
      let rec : EmployeeRecord = {
        id,
        userid,
        employee_no: emp_no,
        name,
        english_name: json_str(body, "englishName", "").trim().to_owned(),
        avatar: normalize_avatar(
          json_str(body, "avatar", ""),
          dootask_server=self.config.dootask_server,
        ),
        gender: json_str(body, "gender", "unknown").trim().to_owned(),
        phone: json_str(body, "phone", "").trim().to_owned(),
        email: json_str(body, "email", "").trim().to_owned(),
        department_id: json_int(body, "departmentId", 0),
        department_name: json_str(body, "departmentName", "").trim().to_owned(),
        position: json_str(body, "position", "").trim().to_owned(),
        job_level: json_str(body, "jobLevel", "").trim().to_owned(),
        manager_id: mgr_id,
        manager_userid: json_int(body, "managerUserid", 0),
        manager_name: mgr_name,
        employment_type: emp_type,
        status,
        hire_date: json_str(body, "hireDate", today).trim().to_owned(),
        probation_end_date: json_str(body, "probationEndDate", "")
          .trim()
          .to_owned(),
        regular_date: json_str(body, "regularDate", "").trim().to_owned(),
        resign_date: json_str(body, "resignDate", "").trim().to_owned(),
        contract_start_date: json_str(body, "contractStartDate", "")
          .trim()
          .to_owned(),
        contract_end_date: json_str(body, "contractEndDate", "")
          .trim()
          .to_owned(),
        contract_type: {
          let ct = json_str(body, "contractType", "fixed_term").trim().to_owned()
          if ct == "" { "fixed_term" } else { ct }
        },
        contract_count: {
          let c = json_int(body, "contractCount", 1)
          if c < 1 { 1 } else { c }
        },
        birthday: json_str(body, "birthday", "").trim().to_owned(),
        education: json_str(body, "education", "").trim().to_owned(),
        school: json_str(body, "school", "").trim().to_owned(),
        major: json_str(body, "major", "").trim().to_owned(),
        id_card_type: {
          let t = json_str(body, "idCardType", "id_card").trim().to_owned()
          if t == "" { "id_card" } else { t }
        },
        id_card_no: json_str(body, "idCardNo", "").trim().to_owned(),
        emergency_contact_name: json_str(body, "emergencyContactName", "")
          .trim()
          .to_owned(),
        emergency_contact_relation: json_str(
          body,
          "emergencyContactRelation",
          "",
        )
        .trim()
        .to_owned(),
        emergency_contact_phone: json_str(body, "emergencyContactPhone", "")
          .trim()
          .to_owned(),
        work_location: json_str(body, "workLocation", "").trim().to_owned(),
        monthly_salary: json_double(body, "monthlySalary", 0.0),
        custom_fields_json: str_map_to_json(cf_map).stringify(),
        notes: json_str(body, "notes", "").trim().to_owned(),
        created_by: user.userid,
        created_at: now,
        updated_at: now,
      }
      self.store.insert_employee(rec)
      self.refresh_admin_badges(today~)
      let res : Map[String, Json] = Map([])
      res["employee"] = rec.to_json(today~, mask_sensitive=false)
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/employees/import (Batch Excel/CSV import with conflict strategy & custom fields)
    if segs.length() == 3 &&
      segs[1] == "employees" &&
      segs[2] == "import" &&
      req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可执行批量导入")
      let body = read_optional_json_object(
        body_reader,
        max_bytes=16 * 1024 * 1024,
      )
      let strategy = {
        let s = json_str(body, "conflictStrategy", "skip")
          .trim()
          .to_owned()
          .to_lower()
        if s == "overwrite" || s == "update" { "overwrite" } else { "skip" }
      }
      let rows = match body.get("rows") {
        Some(Array(arr)) => arr
        _ =>
          raise @plugin_kit.BadRequest("MISSING_ROWS", "请提供需要导入的员工数据行")
      }
      if rows.is_empty() {
        raise @plugin_kit.BadRequest("EMPTY_ROWS", "导入数据为空")
      }
      let now = @plugin_kit.now_iso()
      let mut created : Int32 = 0
      let mut updated : Int32 = 0
      let mut skipped : Int32 = 0
      let mut failed : Int32 = 0
      let results : Array[Json] = []
      let errors : Array[Json] = []

      let mut idx : Int32 = 0
      for item in rows {
        idx += 1
        let rm = match item {
          Object(m) => m
          _ => {
            failed += 1
            let eo : Map[String, Json] = Map([])
            eo["rowNumber"] = Json::number(idx.to_double())
            eo["reason"] = Json::string("无效的行数据格式")
            errors.push(Json::object(eo))
            continue
          }
        }
        let row_num = json_int(rm, "rowNumber", idx + 1)
        let name = json_str(rm, "name", "").trim().to_owned()
        let emp_no = json_str(rm, "employeeNo", "").trim().to_owned()
        let phone = json_str(rm, "phone", "").trim().to_owned()
        let incoming_cf = json_str_map(rm, "customFields")

        // Detect conflict by employeeNo first, then phone
        let existing_opt = match
          (if emp_no != "" { self.store.get_employee_by_no(emp_no) } else { None }) {
          Some(found) => Some(found)
          None =>
            if phone != "" {
              self.store.get_employee_by_phone(phone)
            } else {
              None
            }
        }

        match existing_opt {
          Some(existing) =>
            if strategy == "skip" {
              skipped += 1
              let ro : Map[String, Json] = Map([])
              ro["rowNumber"] = Json::number(row_num.to_double())
              ro["status"] = Json::string("skipped")
              ro["employeeId"] = Json::string(existing.id)
              ro["employeeNo"] = Json::string(existing.employee_no)
              ro["name"] = Json::string(existing.name)
              ro["reason"] = Json::string("工号或手机号已存在，已按策略跳过")
              results.push(Json::object(ro))
            } else {
              // Merge non-empty incoming fields onto existing record
              let pick = fn(key : String, cur : String) -> String {
                let v = json_str(rm, key, "").trim().to_owned()
                if v != "" { v } else { cur }
              }
              let next_status = {
                let raw = json_str(rm, "status", "").trim().to_owned()
                if raw != "" { normalize_import_status(raw) } else { existing.status }
              }
              let next_type = {
                let raw = json_str(rm, "employmentType", "").trim().to_owned()
                if raw != "" {
                  normalize_import_employment_type(raw)
                } else {
                  existing.employment_type
                }
              }
              let next_ctype = {
                let raw = json_str(rm, "contractType", "").trim().to_owned()
                if raw != "" {
                  normalize_import_contract_type(raw)
                } else {
                  existing.contract_type
                }
              }
              let next_edu = {
                let raw = json_str(rm, "education", "").trim().to_owned()
                if raw != "" {
                  normalize_import_education(raw)
                } else {
                  existing.education
                }
              }
              let next_gender = {
                let raw = json_str(rm, "gender", "").trim().to_owned()
                if raw != "" {
                  normalize_import_gender(raw)
                } else {
                  existing.gender
                }
              }
              let next_mgr_name = pick("managerName", existing.manager_name)
              let next_mgr_id = {
                let raw_mid = json_str(rm, "managerId", "").trim().to_owned()
                if raw_mid != "" && raw_mid != existing.id {
                  raw_mid
                } else if next_mgr_name != existing.manager_name &&
                  next_mgr_name != "" {
                  match self.store.get_employee_by_name(next_mgr_name) {
                    Some(m_emp) if m_emp.id != existing.id => m_emp.id
                    _ => existing.manager_id
                  }
                } else {
                  existing.manager_id
                }
              }
              let merged_cf = parse_json_str_map(existing.custom_fields_json)
              for k, v in incoming_cf {
                if v != "" {
                  merged_cf[k] = v
                }
              }
              let next_salary = match json_opt_double(rm, "monthlySalary") {
                Some(s) if s > 0.0 => s
                _ => existing.monthly_salary
              }
              let upd : EmployeeRecord = {
                ..existing,
                employee_no: if emp_no != "" { emp_no } else { existing.employee_no },
                name: if name != "" { name } else { existing.name },
                english_name: pick("englishName", existing.english_name),
                gender: next_gender,
                phone: if phone != "" { phone } else { existing.phone },
                email: pick("email", existing.email),
                department_name: pick("departmentName", existing.department_name),
                position: pick("position", existing.position),
                job_level: pick("jobLevel", existing.job_level),
                manager_id: next_mgr_id,
                manager_name: next_mgr_name,
                employment_type: next_type,
                status: next_status,
                hire_date: pick("hireDate", existing.hire_date),
                probation_end_date: pick(
                  "probationEndDate",
                  existing.probation_end_date,
                ),
                regular_date: pick("regularDate", existing.regular_date),
                resign_date: pick("resignDate", existing.resign_date),
                contract_start_date: pick(
                  "contractStartDate",
                  existing.contract_start_date,
                ),
                contract_end_date: pick(
                  "contractEndDate",
                  existing.contract_end_date,
                ),
                contract_type: next_ctype,
                birthday: pick("birthday", existing.birthday),
                education: next_edu,
                school: pick("school", existing.school),
                major: pick("major", existing.major),
                id_card_no: pick("idCardNo", existing.id_card_no),
                emergency_contact_name: pick(
                  "emergencyContactName",
                  existing.emergency_contact_name,
                ),
                emergency_contact_relation: pick(
                  "emergencyContactRelation",
                  existing.emergency_contact_relation,
                ),
                emergency_contact_phone: pick(
                  "emergencyContactPhone",
                  existing.emergency_contact_phone,
                ),
                work_location: pick("workLocation", existing.work_location),
                monthly_salary: next_salary,
                custom_fields_json: str_map_to_json(merged_cf).stringify(),
                notes: pick("notes", existing.notes),
                updated_at: now,
              }
              self.store.update_employee(upd)
              updated += 1
              let ro : Map[String, Json] = Map([])
              ro["rowNumber"] = Json::number(row_num.to_double())
              ro["status"] = Json::string("updated")
              ro["employeeId"] = Json::string(upd.id)
              ro["employeeNo"] = Json::string(upd.employee_no)
              ro["name"] = Json::string(upd.name)
              results.push(Json::object(ro))
            }
          None => {
            if name == "" {
              failed += 1
              let eo : Map[String, Json] = Map([])
              eo["rowNumber"] = Json::number(row_num.to_double())
              eo["employeeNo"] = Json::string(emp_no)
              eo["name"] = Json::string("")
              eo["reason"] = Json::string("缺少必填字段：姓名")
              errors.push(Json::object(eo))
              let ro : Map[String, Json] = Map([])
              ro["rowNumber"] = Json::number(row_num.to_double())
              ro["status"] = Json::string("failed")
              ro["reason"] = Json::string("缺少必填字段：姓名")
              results.push(Json::object(ro))
              continue
            }
            let final_no = if emp_no != "" {
              emp_no
            } else {
              self.store.next_employee_no()
            }
            let mgr_name = json_str(rm, "managerName", "").trim().to_owned()
            let mgr_id = {
              let raw_mid = json_str(rm, "managerId", "").trim().to_owned()
              if raw_mid != "" {
                raw_mid
              } else if mgr_name != "" {
                match self.store.get_employee_by_name(mgr_name) {
                  Some(m_emp) => m_emp.id
                  None => ""
                }
              } else {
                ""
              }
            }
            let new_id = "emp_" + @plugin_kit.random_hex(6)
            let rec : EmployeeRecord = {
              id: new_id,
              userid: 0,
              employee_no: final_no,
              name,
              english_name: json_str(rm, "englishName", "").trim().to_owned(),
              avatar: "",
              gender: normalize_import_gender(json_str(rm, "gender", "")),
              phone,
              email: json_str(rm, "email", "").trim().to_owned(),
              department_id: 0,
              department_name: {
                let dn = json_str(rm, "departmentName", "").trim().to_owned()
                if dn == "" { "未分配部门" } else { dn }
              },
              position: json_str(rm, "position", "").trim().to_owned(),
              job_level: json_str(rm, "jobLevel", "").trim().to_owned(),
              manager_id: mgr_id,
              manager_userid: 0,
              manager_name: mgr_name,
              employment_type: normalize_import_employment_type(
                json_str(rm, "employmentType", "full_time"),
              ),
              status: normalize_import_status(json_str(rm, "status", "active")),
              hire_date: {
                let hd = json_str(rm, "hireDate", "").trim().to_owned()
                if hd == "" { today } else { hd }
              },
              probation_end_date: json_str(rm, "probationEndDate", "")
                .trim()
                .to_owned(),
              regular_date: json_str(rm, "regularDate", "").trim().to_owned(),
              resign_date: json_str(rm, "resignDate", "").trim().to_owned(),
              contract_start_date: json_str(rm, "contractStartDate", "")
                .trim()
                .to_owned(),
              contract_end_date: json_str(rm, "contractEndDate", "")
                .trim()
                .to_owned(),
              contract_type: normalize_import_contract_type(
                json_str(rm, "contractType", "fixed_term"),
              ),
              contract_count: 1,
              birthday: json_str(rm, "birthday", "").trim().to_owned(),
              education: normalize_import_education(
                json_str(rm, "education", ""),
              ),
              school: json_str(rm, "school", "").trim().to_owned(),
              major: json_str(rm, "major", "").trim().to_owned(),
              id_card_type: "id_card",
              id_card_no: json_str(rm, "idCardNo", "").trim().to_owned(),
              emergency_contact_name: json_str(rm, "emergencyContactName", "")
                .trim()
                .to_owned(),
              emergency_contact_relation: json_str(
                rm,
                "emergencyContactRelation",
                "",
              )
              .trim()
              .to_owned(),
              emergency_contact_phone: json_str(rm, "emergencyContactPhone", "")
                .trim()
                .to_owned(),
              work_location: json_str(rm, "workLocation", "").trim().to_owned(),
              monthly_salary: json_double(rm, "monthlySalary", 0.0),
              custom_fields_json: str_map_to_json(incoming_cf).stringify(),
              notes: json_str(rm, "notes", "").trim().to_owned(),
              created_by: user.userid,
              created_at: now,
              updated_at: now,
            }
            self.store.insert_employee(rec)
            created += 1
            let ro : Map[String, Json] = Map([])
            ro["rowNumber"] = Json::number(row_num.to_double())
            ro["status"] = Json::string("created")
            ro["employeeId"] = Json::string(rec.id)
            ro["employeeNo"] = Json::string(rec.employee_no)
            ro["name"] = Json::string(rec.name)
            results.push(Json::object(ro))
          }
        }
      }

      self.refresh_admin_badges(today~)
      let res : Map[String, Json] = Map([])
      res["total"] = Json::number(rows.length().to_double())
      res["created"] = Json::number(created.to_double())
      res["updated"] = Json::number(updated.to_double())
      res["skipped"] = Json::number(skipped.to_double())
      res["failed"] = Json::number(failed.to_double())
      res["errors"] = Json::array(errors)
      res["results"] = Json::array(results)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/employees/:id
    if segs.length() == 3 && segs[1] == "employees" && req.meth == @http.Get {
      drain_body(body_reader)
      let eid = segs[2]
      let emp = match self.store.get_employee(eid) {
        Some(e) => e
        None => raise @plugin_kit.NotFound("员工档案不存在")
      }
      if !can_view_employee(user, emp) {
        raise @plugin_kit.Forbidden("无权查看其他员工的完整档案")
      }
      let mask = !user.is_admin
      let movs = self.store.list_movements(employee_id=eid)
      let atts = self.store.list_attachments(eid)
      let certs = self.store.list_certificate_records(employee_id=eid)
      let creds = self.store.list_credentials(employee_id=eid)
      let reqs = self.store.list_profile_change_requests(employee_id=eid)
      let custom_defs = self.store.list_custom_fields()
      let res : Map[String, Json] = Map([])
      res["employee"] = emp.to_json(today~, mask_sensitive=mask)
      res["movements"] = Json::array(
        movs.map(m => m.to_json(mask_sensitive=mask)),
      )
      res["attachments"] = Json::array(atts.map(a => a.to_json()))
      res["certificates"] = Json::array(certs.map(c => c.to_json()))
      res["credentials"] = Json::array(creds.map(c => c.to_json(today~)))
      res["changeRequests"] = Json::array(reqs.map(r => r.to_json()))
      res["customFields"] = Json::array(custom_defs.map(f => f.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT /api/employees/:id
    if segs.length() == 3 && segs[1] == "employees" && req.meth == @http.Put {
      require_admin(user, "仅 HR 或管理员可编辑员工档案")
      let eid = segs[2]
      let existing = match self.store.get_employee(eid) {
        Some(e) => e
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("员工档案不存在")
        }
      }
      let body = read_optional_json_object(body_reader)
      let next_name = json_str(body, "name", existing.name).trim().to_owned()
      if next_name == "" {
        raise @plugin_kit.BadRequest("MISSING_NAME", "员工姓名不能为空")
      }
      let next_userid = json_int(body, "userid", existing.userid)
      if next_userid > 0 && next_userid != existing.userid {
        if self.store.get_employee_by_userid(next_userid) is Some(dup) &&
          dup.id != existing.id {
          raise @plugin_kit.Conflict(
            "USERID_EXISTS",
            "该组织成员已关联其他档案：\{dup.name}",
          )
        }
      }
      let next_status = {
        let s = json_str(body, "status", existing.status).trim().to_owned()
        if valid_employee_status(s) { s } else { existing.status }
      }
      let next_type = {
        let s = json_str(body, "employmentType", existing.employment_type)
          .trim()
          .to_owned()
        if valid_employment_type(s) { s } else { existing.employment_type }
      }
      let mut next_mgr_id = json_str(body, "managerId", existing.manager_id)
        .trim()
        .to_owned()
      let mut next_mgr_name = json_str(
        body,
        "managerName",
        existing.manager_name,
      )
      .trim()
      .to_owned()
      if next_mgr_id == existing.id {
        next_mgr_id = ""
      }
      if body.contains("managerId") && next_mgr_id != "" {
        if self.store.get_employee(next_mgr_id) is Some(m_emp) {
          next_mgr_name = m_emp.name
        }
      } else if body.contains("managerId") && next_mgr_id == "" && !body.contains("managerName") {
        next_mgr_name = ""
      } else if next_mgr_id == "" && next_mgr_name != "" {
        if self.store.get_employee_by_name(next_mgr_name) is Some(m_emp) &&
          m_emp.id != existing.id {
          next_mgr_id = m_emp.id
        }
      }
      let next_cf_json = if body.contains("customFields") {
        let incoming_cf = json_str_map(body, "customFields")
        str_map_to_json(incoming_cf).stringify()
      } else {
        existing.custom_fields_json
      }
      let updated : EmployeeRecord = {
        ..existing,
        userid: next_userid,
        employee_no: json_str(body, "employeeNo", existing.employee_no)
          .trim()
          .to_owned(),
        name: next_name,
        english_name: json_str(body, "englishName", existing.english_name)
          .trim()
          .to_owned(),
        avatar: normalize_avatar(
          json_str(body, "avatar", existing.avatar),
          dootask_server=self.config.dootask_server,
        ),
        gender: json_str(body, "gender", existing.gender).trim().to_owned(),
        phone: json_str(body, "phone", existing.phone).trim().to_owned(),
        email: json_str(body, "email", existing.email).trim().to_owned(),
        department_id: json_int(body, "departmentId", existing.department_id),
        department_name: json_str(
          body,
          "departmentName",
          existing.department_name,
        )
        .trim()
        .to_owned(),
        position: json_str(body, "position", existing.position)
          .trim()
          .to_owned(),
        job_level: json_str(body, "jobLevel", existing.job_level)
          .trim()
          .to_owned(),
        manager_id: next_mgr_id,
        manager_userid: json_int(body, "managerUserid", existing.manager_userid),
        manager_name: next_mgr_name,
        employment_type: next_type,
        status: next_status,
        hire_date: json_str(body, "hireDate", existing.hire_date)
          .trim()
          .to_owned(),
        probation_end_date: json_str(
          body,
          "probationEndDate",
          existing.probation_end_date,
        )
        .trim()
        .to_owned(),
        regular_date: json_str(body, "regularDate", existing.regular_date)
          .trim()
          .to_owned(),
        resign_date: json_str(body, "resignDate", existing.resign_date)
          .trim()
          .to_owned(),
        contract_start_date: json_str(
          body,
          "contractStartDate",
          existing.contract_start_date,
        )
        .trim()
        .to_owned(),
        contract_end_date: json_str(
          body,
          "contractEndDate",
          existing.contract_end_date,
        )
        .trim()
        .to_owned(),
        contract_type: json_str(body, "contractType", existing.contract_type)
          .trim()
          .to_owned(),
        contract_count: json_int(body, "contractCount", existing.contract_count),
        birthday: json_str(body, "birthday", existing.birthday)
          .trim()
          .to_owned(),
        education: json_str(body, "education", existing.education)
          .trim()
          .to_owned(),
        school: json_str(body, "school", existing.school).trim().to_owned(),
        major: json_str(body, "major", existing.major).trim().to_owned(),
        id_card_type: json_str(body, "idCardType", existing.id_card_type)
          .trim()
          .to_owned(),
        id_card_no: json_str(body, "idCardNo", existing.id_card_no)
          .trim()
          .to_owned(),
        emergency_contact_name: json_str(
          body,
          "emergencyContactName",
          existing.emergency_contact_name,
        )
        .trim()
        .to_owned(),
        emergency_contact_relation: json_str(
          body,
          "emergencyContactRelation",
          existing.emergency_contact_relation,
        )
        .trim()
        .to_owned(),
        emergency_contact_phone: json_str(
          body,
          "emergencyContactPhone",
          existing.emergency_contact_phone,
        )
        .trim()
        .to_owned(),
        work_location: json_str(body, "workLocation", existing.work_location)
          .trim()
          .to_owned(),
        monthly_salary: json_double(
          body,
          "monthlySalary",
          existing.monthly_salary,
        ),
        custom_fields_json: next_cf_json,
        notes: json_str(body, "notes", existing.notes).trim().to_owned(),
        updated_at: @plugin_kit.now_iso(),
      }
      self.store.update_employee(updated)
      self.refresh_admin_badges(today~)
      let res : Map[String, Json] = Map([])
      res["employee"] = updated.to_json(today~, mask_sensitive=false)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/employees/:id
    if segs.length() == 3 && segs[1] == "employees" && req.meth == @http.Delete {
      drain_body(body_reader)
      require_admin(user, "仅 HR 或管理员可删除员工档案")
      let eid = segs[2]
      let atts = self.store.list_attachments(eid)
      let deleted = self.store.delete_employee(eid)
      if !deleted {
        raise @plugin_kit.NotFound("员工档案不存在")
      }
      for a in atts {
        let full_path = "\{self.config.uploads_dir}/\{a.stored_name}"
        @fs.remove(full_path) catch { _ => () }
      }
      self.refresh_admin_badges(today~)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/employees/:id/renew-contract
    if segs.length() == 4 &&
      segs[1] == "employees" &&
      segs[3] == "renew-contract" &&
      req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可办理劳动合同续签")
      let eid = segs[2]
      let emp = match self.store.get_employee(eid) {
        Some(e) => e
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("员工档案不存在")
        }
      }
      let body = read_optional_json_object(body_reader)
      let new_start = json_str(body, "contractStartDate", today)
        .trim()
        .to_owned()
      let new_end = json_str(body, "contractEndDate", "").trim().to_owned()
      let new_type = {
        let ct = json_str(body, "contractType", emp.contract_type)
          .trim()
          .to_owned()
        if ct == "" { "fixed_term" } else { ct }
      }
      if new_type != "open_ended" && new_end == "" {
        raise @plugin_kit.BadRequest("MISSING_CONTRACT_END", "请选择续签后的合同到期日期")
      }
      let reason = {
        let r = json_str(body, "reason", "").trim().to_owned()
        if r == "" {
          if new_type == "open_ended" {
            "办理劳动合同续签（无固定期限）"
          } else {
            "办理劳动合同续签至 \{new_end}"
          }
        } else {
          r
        }
      }
      let now = @plugin_kit.now_iso()
      let updated : EmployeeRecord = {
        ..emp,
        contract_start_date: new_start,
        contract_end_date: new_end,
        contract_type: new_type,
        contract_count: emp.contract_count + 1,
        updated_at: now,
      }
      self.store.update_employee(updated)
      let mov : MovementRecord = {
        id: "mov_" + @plugin_kit.random_hex(6),
        employee_id: emp.id,
        employee_no: emp.employee_no,
        employee_name: emp.name,
        movement_type: "contract_renew",
        effective_date: new_start,
        before_department: emp.department_name,
        after_department: emp.department_name,
        before_position: emp.position,
        after_position: emp.position,
        before_level: emp.job_level,
        after_level: emp.job_level,
        before_status: emp.status,
        after_status: emp.status,
        before_salary: None,
        after_salary: None,
        reason,
        operator_id: user.userid,
        operator_name: user.nickname,
        created_at: now,
      }
      self.store.insert_movement(mov)
      self.refresh_admin_badges(today~)
      let res : Map[String, Json] = Map([])
      res["employee"] = updated.to_json(today~, mask_sensitive=false)
      res["movement"] = mov.to_json(mask_sensitive=false)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/employees/:id/regularize (One-click probation regularization)
    if segs.length() == 4 &&
      segs[1] == "employees" &&
      segs[3] == "regularize" &&
      req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可办理员工转正")
      let eid = segs[2]
      let emp = match self.store.get_employee(eid) {
        Some(e) => e
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("员工档案不存在")
        }
      }
      let body = read_optional_json_object(body_reader)
      let reg_date = {
        let d = json_str(body, "regularDate", today).trim().to_owned()
        if d == "" { today } else { d }
      }
      let after_pos = {
        let p = json_str(body, "afterPosition", emp.position).trim().to_owned()
        if p == "" { emp.position } else { p }
      }
      let after_level = {
        let l = json_str(body, "afterLevel", emp.job_level).trim().to_owned()
        if l == "" { emp.job_level } else { l }
      }
      let after_salary = json_opt_double(body, "afterSalary")
      let reason = {
        let r = json_str(body, "reason", "").trim().to_owned()
        if r == "" { "试用期考核通过，正式办理转正" } else { r }
      }
      let now = @plugin_kit.now_iso()
      let next_emp_type = if emp.employment_type == "probation" ||
        emp.employment_type == "intern" {
        "full_time"
      } else {
        emp.employment_type
      }
      let updated : EmployeeRecord = {
        ..emp,
        status: "active",
        employment_type: next_emp_type,
        position: after_pos,
        job_level: after_level,
        regular_date: reg_date,
        probation_end_date: reg_date,
        monthly_salary: after_salary.unwrap_or(emp.monthly_salary),
        updated_at: now,
      }
      self.store.update_employee(updated)
      let mov : MovementRecord = {
        id: "mov_" + @plugin_kit.random_hex(6),
        employee_id: emp.id,
        employee_no: emp.employee_no,
        employee_name: emp.name,
        movement_type: "regularization",
        effective_date: reg_date,
        before_department: emp.department_name,
        after_department: emp.department_name,
        before_position: emp.position,
        after_position: after_pos,
        before_level: emp.job_level,
        after_level: after_level,
        before_status: emp.status,
        after_status: "active",
        before_salary: match after_salary {
          Some(_) => Some(emp.monthly_salary)
          None => None
        },
        after_salary,
        reason,
        operator_id: user.userid,
        operator_name: user.nickname,
        created_at: now,
      }
      self.store.insert_movement(mov)
      self.refresh_admin_badges(today~)
      let res : Map[String, Json] = Map([])
      res["employee"] = updated.to_json(today~, mask_sensitive=false)
      res["movement"] = mov.to_json(mask_sensitive=false)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/employees/:id/credentials
    if segs.length() == 4 &&
      segs[1] == "employees" &&
      segs[3] == "credentials" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let eid = segs[2]
      let emp = match self.store.get_employee(eid) {
        Some(e) => e
        None => raise @plugin_kit.NotFound("员工档案不存在")
      }
      if !can_view_employee(user, emp) {
        raise @plugin_kit.Forbidden("无权查看该员工证件信息")
      }
      let creds = self.store.list_credentials(employee_id=eid)
      let res : Map[String, Json] = Map([])
      res["credentials"] = Json::array(creds.map(c => c.to_json(today~)))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/employees/:id/credentials
    if segs.length() == 4 &&
      segs[1] == "employees" &&
      segs[3] == "credentials" &&
      req.meth == @http.Post {
      let eid = segs[2]
      let emp = match self.store.get_employee(eid) {
        Some(e) => e
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("员工档案不存在")
        }
      }
      if !can_view_employee(user, emp) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权向该员工添加证件记录")
      }
      let body = read_optional_json_object(body_reader)
      let ctype = {
        let s = json_str(body, "credentialType", "other").trim().to_owned()
        if s == "" { "other" } else { s }
      }
      let cname = {
        let s = json_str(body, "credentialName", "").trim().to_owned()
        if s == "" { credential_type_label_zh(ctype) } else { s }
      }
      let now = @plugin_kit.now_iso()
      let cred : EmployeeCredential = {
        id: "cred_" + @plugin_kit.random_hex(6),
        employee_id: eid,
        credential_type: ctype,
        credential_name: cname,
        credential_no: json_str(body, "credentialNo", "").trim().to_owned(),
        issuing_authority: json_str(body, "issuingAuthority", "")
          .trim()
          .to_owned(),
        issue_date: json_str(body, "issueDate", "").trim().to_owned(),
        expiry_date: json_str(body, "expiryDate", "").trim().to_owned(),
        notes: json_str(body, "notes", "").trim().to_owned(),
        created_at: now,
        updated_at: now,
      }
      self.store.insert_credential(cred)
      self.refresh_admin_badges(today~)
      let res : Map[String, Json] = Map([])
      res["credential"] = cred.to_json(today~)
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // PUT /api/credentials/:id
    if segs.length() == 3 &&
      segs[1] == "credentials" &&
      req.meth == @http.Put {
      require_admin(user, "仅 HR 或管理员可编辑证件记录")
      let cid = segs[2]
      let existing = match self.store.get_credential(cid) {
        Some(c) => c
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("证件记录不存在")
        }
      }
      let body = read_optional_json_object(body_reader)
      let updated : EmployeeCredential = {
        ..existing,
        credential_type: json_str(
          body,
          "credentialType",
          existing.credential_type,
        )
        .trim()
        .to_owned(),
        credential_name: json_str(
          body,
          "credentialName",
          existing.credential_name,
        )
        .trim()
        .to_owned(),
        credential_no: json_str(body, "credentialNo", existing.credential_no)
          .trim()
          .to_owned(),
        issuing_authority: json_str(
          body,
          "issuingAuthority",
          existing.issuing_authority,
        )
        .trim()
        .to_owned(),
        issue_date: json_str(body, "issueDate", existing.issue_date)
          .trim()
          .to_owned(),
        expiry_date: json_str(body, "expiryDate", existing.expiry_date)
          .trim()
          .to_owned(),
        notes: json_str(body, "notes", existing.notes).trim().to_owned(),
        updated_at: @plugin_kit.now_iso(),
      }
      self.store.update_credential(updated)
      self.refresh_admin_badges(today~)
      let res : Map[String, Json] = Map([])
      res["credential"] = updated.to_json(today~)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/credentials/:id
    if segs.length() == 3 &&
      segs[1] == "credentials" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      let cid = segs[2]
      let existing = match self.store.get_credential(cid) {
        Some(c) => c
        None => raise @plugin_kit.NotFound("证件记录不存在")
      }
      if !user.is_admin {
        let emp_opt = self.store.get_employee(existing.employee_id)
        match emp_opt {
          Some(e) if can_view_employee(user, e) => ()
          _ => raise @plugin_kit.Forbidden("无权删除该证件记录")
        }
      }
      let _ = self.store.delete_credential(cid)
      self.refresh_admin_badges(today~)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/profile-change-requests
    if segs.length() == 2 &&
      segs[1] == "profile-change-requests" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let st = query.get("status").unwrap_or("").trim().to_owned()
      let eid = query.get("employeeId").unwrap_or("").trim().to_owned()
      let my_emp_id = match self.store.get_employee_by_userid(user.userid) {
        Some(e) => e.id
        None => ""
      }
      let raw = self.store.list_profile_change_requests(
        status=st,
        employee_id=if user.is_admin { eid } else { my_emp_id },
      )
      let visible = if user.is_admin {
        raw
      } else {
        raw.filter(r => r.employee_id == my_emp_id || r.submitted_by == user.userid)
      }
      let pending_cnt = if user.is_admin {
        self.store.count_pending_profile_change_requests()
      } else {
        visible.filter(r => r.status == "pending").length()
      }
      let res : Map[String, Json] = Map([])
      res["requests"] = Json::array(visible.map(r => r.to_json()))
      res["pendingCount"] = Json::number(pending_cnt.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/profile-change-requests (Employee self-service profile update submission)
    if segs.length() == 2 &&
      segs[1] == "profile-change-requests" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let req_emp_id = json_str(body, "employeeId", "").trim().to_owned()
      let emp = if req_emp_id != "" {
        match self.store.get_employee(req_emp_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("目标员工档案不存在")
        }
      } else {
        match self.store.get_employee_by_userid(user.userid) {
          Some(e) => e
          None =>
            raise @plugin_kit.NotFound("尚未关联您的员工档案，请联系 HR 建立档案")
        }
      }
      if !can_view_employee(user, emp) {
        raise @plugin_kit.Forbidden("无权为其他员工提交自助变更申请")
      }

      let raw_changes = json_str_map(body, "changes")
      let cur_cf = parse_json_str_map(emp.custom_fields_json)
      let allowed_std : Array[(String, String)] = [
        ("phone", emp.phone),
        ("email", emp.email),
        ("workLocation", emp.work_location),
        ("birthday", emp.birthday),
        ("education", emp.education),
        ("school", emp.school),
        ("major", emp.major),
        ("idCardNo", emp.id_card_no),
        ("emergencyContactName", emp.emergency_contact_name),
        ("emergencyContactRelation", emp.emergency_contact_relation),
        ("emergencyContactPhone", emp.emergency_contact_phone),
      ]
      let std_before : Map[String, String] = Map([])
      for pair in allowed_std {
        std_before[pair.0] = pair.1
      }

      let changes_out : Map[String, String] = Map([])
      let before_out : Map[String, String] = Map([])
      for k, new_val in raw_changes {
        let trimmed = new_val.trim().to_owned()
        if std_before.contains(k) {
          let old_val = std_before[k]
          if trimmed != old_val {
            before_out[k] = old_val
            changes_out[k] = trimmed
          }
        } else if k.has_prefix("cf:") {
          let cf_key = k[3:].to_owned()
          let old_val = cur_cf.get(cf_key).unwrap_or("")
          if trimmed != old_val {
            before_out[k] = old_val
            changes_out[k] = trimmed
          }
        }
      }
      if changes_out.is_empty() {
        raise @plugin_kit.BadRequest("NO_CHANGES", "未检测到任何修改项，请调整至少一项信息后再提交")
      }

      let reason = json_str(body, "reason", "").trim().to_owned()
      let now = @plugin_kit.now_iso()
      let req_rec : ProfileChangeRequest = {
        id: "pcr_" + @plugin_kit.random_hex(6),
        employee_id: emp.id,
        employee_no: emp.employee_no,
        employee_name: emp.name,
        department_name: emp.department_name,
        submitted_by: user.userid,
        submitted_by_name: user.nickname,
        changes_json: str_map_to_json(changes_out).stringify(),
        before_json: str_map_to_json(before_out).stringify(),
        reason,
        status: "pending",
        reviewer_id: 0,
        reviewer_name: "",
        review_note: "",
        reviewed_at: "",
        created_at: now,
      }
      self.store.insert_profile_change_request(req_rec)

      // Notify HR admins
      let hr_md = [
        "**【员工档案自助变更待审核】\{emp.name}（\{emp.employee_no}）**",
        "- **部门**：\{emp.department_name}",
        "- **申请修改项数**：\{changes_out.length()} 项",
        if reason != "" { "- **变更说明**：\{reason}" } else { "" },
        "",
        build_open_roster_card(
          Some(emp.id),
          "前往审核并生效",
          app_id=self.config.app_id,
        ),
      ]
      .filter(s => s != "")
      .join("\n")
      self.notify_all_admins(hr_md, operator_token=Some(user.token))
      self.refresh_admin_badges(today~)

      let res : Map[String, Json] = Map([])
      res["request"] = req_rec.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/profile-change-requests/:id/review (HR approve -> auto write-back / reject)
    if segs.length() == 4 &&
      segs[1] == "profile-change-requests" &&
      segs[3] == "review" &&
      req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可审核员工档案变更申请")
      let rid = segs[2]
      let pcr = match self.store.get_profile_change_request(rid) {
        Some(r) => r
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("变更申请不存在")
        }
      }
      if pcr.status != "pending" {
        drain_body(body_reader)
        raise @plugin_kit.BadRequest("ALREADY_REVIEWED", "该申请已处理，不可重复审核")
      }
      let body = read_optional_json_object(body_reader)
      let action = json_str(body, "action", "").trim().to_owned().to_lower()
      if action != "approve" && action != "reject" {
        raise @plugin_kit.BadRequest("INVALID_ACTION", "审核操作必须为 approve 或 reject")
      }
      let review_note = json_str(body, "reviewNote", "").trim().to_owned()
      let now = @plugin_kit.now_iso()
      let mut updated_emp_opt : EmployeeRecord? = None

      if action == "approve" {
        let emp = match self.store.get_employee(pcr.employee_id) {
          Some(e) => e
          None => raise @plugin_kit.NotFound("关联员工档案不存在")
        }
        let changes = parse_json_str_map(pcr.changes_json)
        let cf_map = parse_json_str_map(emp.custom_fields_json)
        for k, v in changes {
          if k.has_prefix("cf:") {
            cf_map[k[3:].to_owned()] = v
          }
        }
        let next_emp : EmployeeRecord = {
          ..emp,
          phone: changes.get("phone").unwrap_or(emp.phone),
          email: changes.get("email").unwrap_or(emp.email),
          work_location: changes.get("workLocation").unwrap_or(emp.work_location),
          birthday: changes.get("birthday").unwrap_or(emp.birthday),
          education: changes.get("education").unwrap_or(emp.education),
          school: changes.get("school").unwrap_or(emp.school),
          major: changes.get("major").unwrap_or(emp.major),
          id_card_no: changes.get("idCardNo").unwrap_or(emp.id_card_no),
          emergency_contact_name: changes
            .get("emergencyContactName")
            .unwrap_or(emp.emergency_contact_name),
          emergency_contact_relation: changes
            .get("emergencyContactRelation")
            .unwrap_or(emp.emergency_contact_relation),
          emergency_contact_phone: changes
            .get("emergencyContactPhone")
            .unwrap_or(emp.emergency_contact_phone),
          custom_fields_json: str_map_to_json(cf_map).stringify(),
          updated_at: now,
        }
        self.store.update_employee(next_emp)
        updated_emp_opt = Some(next_emp)
        if next_emp.userid > 0 {
          let _ = self.notify_user(
            next_emp.userid,
            "【档案变更已通过】您提交的个人档案修改申请已由 \{user.nickname} 审核通过并同步生效。",
            operator_token=Some(user.token),
          )
        }
      } else {
        if pcr.submitted_by > 0 {
          let note_suffix = if review_note != "" { "原因：\{review_note}" } else { "请联系 HR 了解详情。" }
          let _ = self.notify_user(
            pcr.submitted_by,
            "【档案变更已驳回】您提交的个人档案修改申请未通过审核，\{note_suffix}",
            operator_token=Some(user.token),
          )
        }
      }

      let reviewed : ProfileChangeRequest = {
        ..pcr,
        status: if action == "approve" { "approved" } else { "rejected" },
        reviewer_id: user.userid,
        reviewer_name: user.nickname,
        review_note,
        reviewed_at: now,
      }
      self.store.update_profile_change_request(reviewed)
      self.refresh_admin_badges(today~)

      let res : Map[String, Json] = Map([])
      res["request"] = reviewed.to_json()
      match updated_emp_opt {
        Some(e) => res["employee"] = e.to_json(today~, mask_sensitive=false)
        None => ()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/custom-fields
    if segs.length() == 2 && segs[1] == "custom-fields" && req.meth == @http.Get {
      drain_body(body_reader)
      let fields = self.store.list_custom_fields()
      let res : Map[String, Json] = Map([])
      res["fields"] = Json::array(fields.map(f => f.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/custom-fields
    if segs.length() == 2 &&
      segs[1] == "custom-fields" &&
      req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可配置自定义字段")
      let body = read_optional_json_object(body_reader)
      let label = json_str(body, "label", "").trim().to_owned()
      if label == "" {
        raise @plugin_kit.BadRequest("MISSING_LABEL", "请填写字段显示名称")
      }
      let ftype = {
        let s = json_str(body, "fieldType", "text").trim().to_owned()
        if valid_custom_field_type(s) { s } else { "text" }
      }
      let raw_key = json_str(body, "fieldKey", "").trim().to_owned()
      let mut fkey = sanitize_field_key(if raw_key == "" { label } else { raw_key })
      if fkey == "" {
        fkey = "cf_" + @plugin_kit.random_hex(4)
      }
      if self.store.get_custom_field_by_key(fkey) is Some(_) {
        fkey = fkey + "_" + @plugin_kit.random_hex(2)
      }
      let opts = json_str_array(body, "options")
      let now = @plugin_kit.now_iso()
      let existing_all = self.store.list_custom_fields()
      let field : CustomFieldDef = {
        id: "cf_" + @plugin_kit.random_hex(6),
        field_key: fkey,
        label,
        field_type: ftype,
        options_json: Json::array(opts.map(s => Json::string(s))).stringify(),
        required: json_bool(body, "required", false),
        sort_order: json_int(body, "sortOrder", existing_all.length() + 1),
        created_at: now,
        updated_at: now,
      }
      self.store.insert_custom_field(field)
      let res : Map[String, Json] = Map([])
      res["field"] = field.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // PUT /api/custom-fields/:id
    if segs.length() == 3 && segs[1] == "custom-fields" && req.meth == @http.Put {
      require_admin(user, "仅 HR 或管理员可编辑自定义字段")
      let fid = segs[2]
      let existing = match self.store.get_custom_field(fid) {
        Some(f) => f
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("自定义字段不存在")
        }
      }
      let body = read_optional_json_object(body_reader)
      let label = json_str(body, "label", existing.label).trim().to_owned()
      if label == "" {
        raise @plugin_kit.BadRequest("MISSING_LABEL", "字段名称不能为空")
      }
      let ftype = {
        let s = json_str(body, "fieldType", existing.field_type)
          .trim()
          .to_owned()
        if valid_custom_field_type(s) { s } else { existing.field_type }
      }
      let opts_json = if body.contains("options") {
        let opts = json_str_array(body, "options")
        Json::array(opts.map(s => Json::string(s))).stringify()
      } else {
        existing.options_json
      }
      let updated : CustomFieldDef = {
        ..existing,
        label,
        field_type: ftype,
        options_json: opts_json,
        required: json_bool(body, "required", existing.required),
        sort_order: json_int(body, "sortOrder", existing.sort_order),
        updated_at: @plugin_kit.now_iso(),
      }
      self.store.update_custom_field(updated)
      let res : Map[String, Json] = Map([])
      res["field"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/custom-fields/:id
    if segs.length() == 3 &&
      segs[1] == "custom-fields" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      require_admin(user, "仅 HR 或管理员可删除自定义字段")
      let _ = self.store.delete_custom_field(segs[2])
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/employees/:id/attachments (Secure upload via @plugin_kit.validate_upload)
    if segs.length() == 4 &&
      segs[1] == "employees" &&
      segs[3] == "attachments" &&
      req.meth == @http.Post {
      let eid = segs[2]
      let emp = match self.store.get_employee(eid) {
        Some(e) => e
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("员工档案不存在")
        }
      }
      if !can_view_employee(user, emp) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权向该员工档案上传附件")
      }
      let ct = header_content_type(req.headers)
      let raw_body = @plugin_kit.read_body_bytes(
        body_reader,
        MAX_ATTACHMENT_BYTES + 256 * 1024,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw_body)
      let file_part = match multipart_file_part(parts, ["file", "attachment"]) {
        Some(p) => p
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "请选择要上传的附件文件")
      }
      let orig_name = file_part.filename.unwrap_or("attachment")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          file_part.content_type,
          file_part.data,
          allowed_exts=[".jpg", ".jpeg", ".png", ".webp", ".pdf"],
          max_bytes=MAX_ATTACHMENT_BYTES,
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }
      let category = multipart_field_str(parts, "category", "other")
      let stored_name = "att_" + @plugin_kit.random_hex(8) + validated.ext
      let full_path = "\{self.config.uploads_dir}/\{stored_name}"
      @fs.write_file(full_path, file_part.data) catch {
        e =>
          raise @plugin_kit.Internal(
            "保存附件失败: \{@debug.to_string(e)}",
          )
      }
      let att : AttachmentRecord = {
        id: "att_" + @plugin_kit.random_hex(6),
        employee_id: eid,
        category,
        filename: validated.filename,
        stored_name,
        mime: attachment_ext_mime(validated.ext),
        size_bytes: validated.size,
        uploaded_by: user.userid,
        uploaded_by_name: user.nickname,
        created_at: @plugin_kit.now_iso(),
      }
      self.store.insert_attachment(att)
      let res : Map[String, Json] = Map([])
      res["attachment"] = att.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/attachments/:id/sign
    if segs.length() == 4 &&
      segs[1] == "attachments" &&
      segs[3] == "sign" &&
      req.meth == @http.Post {
      let att_id = segs[2]
      let att = match self.store.get_attachment(att_id) {
        Some(a) => a
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("附件不存在")
        }
      }
      let emp = match self.store.get_employee(att.employee_id) {
        Some(e) => e
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("关联员工档案不存在")
        }
      }
      if !can_view_employee(user, emp) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权访问该附件")
      }
      let body = read_optional_json_object(body_reader)
      let inline_preview = json_bool(body, "inline", false)
      let full_path = "\{self.config.uploads_dir}/\{att.stored_name}"
      let token = self.downloads.create_file(
        att.filename,
        full_path,
        mime=att.mime,
        inline=inline_preview,
        ttl_ms=60_000L,
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/roster/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(att.filename)
      res["mime"] = Json::string(att.mime)
      res["expiresInSeconds"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/attachments/:id
    if segs.length() == 3 && segs[1] == "attachments" && req.meth == @http.Delete {
      drain_body(body_reader)
      let att_id = segs[2]
      let att = match self.store.get_attachment(att_id) {
        Some(a) => a
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      if !user.is_admin && att.uploaded_by != user.userid {
        raise @plugin_kit.Forbidden("无权删除该附件")
      }
      let _ = self.store.delete_attachment(att_id)
      let full_path = "\{self.config.uploads_dir}/\{att.stored_name}"
      @fs.remove(full_path) catch { _ => () }
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/movements
    if segs.length() == 2 && segs[1] == "movements" && req.meth == @http.Get {
      drain_body(body_reader)
      let mtype = query.get("type").unwrap_or("").trim().to_owned()
      let eid_filter = query.get("employeeId").unwrap_or("").trim().to_owned()
      let q = query.get("q").unwrap_or("").trim().to_owned().to_lower()
      let date_from = query.get("dateFrom").unwrap_or("").trim().to_owned()
      let date_to = query.get("dateTo").unwrap_or("").trim().to_owned()

      let my_emp_id = match self.store.get_employee_by_userid(user.userid) {
        Some(e) => e.id
        None => ""
      }
      let raw = self.store.list_movements(employee_id=eid_filter)
      let mask = !user.is_admin
      let filtered = raw.filter(m => {
        if !user.is_admin && m.employee_id != my_emp_id {
          return false
        }
        if mtype != "" && mtype != "all" && m.movement_type != mtype {
          return false
        }
        if date_from != "" && m.effective_date < date_from {
          return false
        }
        if date_to != "" && m.effective_date > date_to {
          return false
        }
        if q != "" {
          let hit = m.employee_name.to_lower().contains(q) ||
            m.employee_no.to_lower().contains(q) ||
            m.before_department.to_lower().contains(q) ||
            m.after_department.to_lower().contains(q) ||
            m.before_position.to_lower().contains(q) ||
            m.after_position.to_lower().contains(q) ||
            m.reason.to_lower().contains(q)
          if !hit {
            return false
          }
        }
        true
      })
      let res : Map[String, Json] = Map([])
      res["movements"] = Json::array(
        filtered.map(m => m.to_json(mask_sensitive=mask)),
      )
      res["total"] = Json::number(filtered.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/movements (Creates movement AND auto-syncs employee profile fields!)
    if segs.length() == 2 && segs[1] == "movements" && req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可记录员工异动")
      let body = read_optional_json_object(body_reader)
      let employee_id = json_str(body, "employeeId", "").trim().to_owned()
      let emp = match self.store.get_employee(employee_id) {
        Some(e) => e
        None => raise @plugin_kit.NotFound("目标员工档案不存在")
      }
      let mtype = json_str(body, "movementType", "").trim().to_owned()
      if !valid_movement_type(mtype) {
        raise @plugin_kit.BadRequest("INVALID_MOVEMENT_TYPE", "不支持的异动类型")
      }
      let effective_date = {
        let d = json_str(body, "effectiveDate", today).trim().to_owned()
        if d == "" { today } else { d }
      }
      let after_dept = {
        let d = json_str(body, "afterDepartment", emp.department_name)
          .trim()
          .to_owned()
        if d == "" { emp.department_name } else { d }
      }
      let after_pos = {
        let p = json_str(body, "afterPosition", emp.position).trim().to_owned()
        if p == "" { emp.position } else { p }
      }
      let after_level = {
        let l = json_str(body, "afterLevel", emp.job_level).trim().to_owned()
        if l == "" { emp.job_level } else { l }
      }
      let default_next_status = match mtype {
        "regularization" => "active"
        "resignation" => "resigned"
        "rehire" => "active"
        _ => emp.status
      }
      let after_status = {
        let s = json_str(body, "afterStatus", default_next_status)
          .trim()
          .to_owned()
        if valid_employee_status(s) { s } else { default_next_status }
      }
      let after_salary = json_opt_double(body, "afterSalary")
      let before_salary = match after_salary {
        Some(_) => Some(emp.monthly_salary)
        None => None
      }
      let reason = json_str(body, "reason", "").trim().to_owned()
      let now = @plugin_kit.now_iso()

      let mov : MovementRecord = {
        id: "mov_" + @plugin_kit.random_hex(6),
        employee_id: emp.id,
        employee_no: emp.employee_no,
        employee_name: emp.name,
        movement_type: mtype,
        effective_date,
        before_department: emp.department_name,
        after_department: after_dept,
        before_position: emp.position,
        after_position: after_pos,
        before_level: emp.job_level,
        after_level: after_level,
        before_status: emp.status,
        after_status: after_status,
        before_salary,
        after_salary,
        reason,
        operator_id: user.userid,
        operator_name: user.nickname,
        created_at: now,
      }
      self.store.insert_movement(mov)

      // Auto-sync employee profile with movement changes
      let next_emp_type = if mtype == "regularization" &&
        emp.employment_type == "probation" {
        "full_time"
      } else {
        emp.employment_type
      }
      let next_regular_date = if mtype == "regularization" {
        effective_date
      } else {
        emp.regular_date
      }
      let next_resign_date = if mtype == "resignation" {
        effective_date
      } else if mtype == "rehire" {
        ""
      } else {
        emp.resign_date
      }
      let updated_emp : EmployeeRecord = {
        ..emp,
        department_name: after_dept,
        position: after_pos,
        job_level: after_level,
        status: after_status,
        employment_type: next_emp_type,
        regular_date: next_regular_date,
        resign_date: next_resign_date,
        monthly_salary: after_salary.unwrap_or(emp.monthly_salary),
        updated_at: now,
      }
      self.store.update_employee(updated_emp)
      self.refresh_admin_badges(today~)

      let res : Map[String, Json] = Map([])
      res["movement"] = mov.to_json(mask_sensitive=false)
      res["employee"] = updated_emp.to_json(today~, mask_sensitive=false)
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // DELETE /api/movements/:id
    if segs.length() == 3 && segs[1] == "movements" && req.meth == @http.Delete {
      drain_body(body_reader)
      require_admin(user, "仅 HR 或管理员可删除异动记录")
      let _ = self.store.delete_movement(segs[2])
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/certificates/templates
    if segs.length() == 3 &&
      segs[1] == "certificates" &&
      segs[2] == "templates" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let tpls = self.store.list_templates()
      let res : Map[String, Json] = Map([])
      res["templates"] = Json::array(tpls.map(t => t.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/certificates/templates
    if segs.length() == 3 &&
      segs[1] == "certificates" &&
      segs[2] == "templates" &&
      req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可新建证明模板")
      let body = read_optional_json_object(body_reader)
      let name = json_str(body, "name", "").trim().to_owned()
      let title = json_str(body, "title", name).trim().to_owned()
      let body_tpl = json_str(body, "bodyTemplate", "").trim().to_owned()
      if name == "" || body_tpl == "" {
        raise @plugin_kit.BadRequest(
          "INVALID_TEMPLATE",
          "请填写模板名称与正文模板内容",
        )
      }
      let now = @plugin_kit.now_iso()
      let tpl : CertificateTemplate = {
        id: "tpl_" + @plugin_kit.random_hex(6),
        code: json_str(body, "code", "custom").trim().to_owned(),
        name,
        title: if title == "" { name } else { title },
        subtitle: json_str(body, "subtitle", "").trim().to_owned(),
        body_template: body_tpl,
        footer_note: json_str(body, "footerNote", "").trim().to_owned(),
        is_builtin: false,
        sort_order: json_int(body, "sortOrder", 50),
        created_by: user.userid,
        created_at: now,
        updated_at: now,
      }
      self.store.insert_template(tpl)
      let res : Map[String, Json] = Map([])
      res["template"] = tpl.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // PUT /api/certificates/templates/:id
    if segs.length() == 4 &&
      segs[1] == "certificates" &&
      segs[2] == "templates" &&
      req.meth == @http.Put {
      require_admin(user, "仅 HR 或管理员可编辑证明模板")
      let tid = segs[3]
      let existing = match self.store.get_template(tid) {
        Some(t) => t
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("证明模板不存在")
        }
      }
      let body = read_optional_json_object(body_reader)
      let name = json_str(body, "name", existing.name).trim().to_owned()
      let body_tpl = json_str(body, "bodyTemplate", existing.body_template)
        .trim()
        .to_owned()
      if name == "" || body_tpl == "" {
        raise @plugin_kit.BadRequest("INVALID_TEMPLATE", "模板名称与正文内容不能为空")
      }
      let updated : CertificateTemplate = {
        ..existing,
        name,
        title: json_str(body, "title", existing.title).trim().to_owned(),
        subtitle: json_str(body, "subtitle", existing.subtitle)
          .trim()
          .to_owned(),
        body_template: body_tpl,
        footer_note: json_str(body, "footerNote", existing.footer_note)
          .trim()
          .to_owned(),
        sort_order: json_int(body, "sortOrder", existing.sort_order),
        updated_at: @plugin_kit.now_iso(),
      }
      self.store.update_template(updated)
      let res : Map[String, Json] = Map([])
      res["template"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/certificates/templates/:id
    if segs.length() == 4 &&
      segs[1] == "certificates" &&
      segs[2] == "templates" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      require_admin(user, "仅 HR 或管理员可删除证明模板")
      let tid = segs[3]
      let existing = match self.store.get_template(tid) {
        Some(t) => t
        None => raise @plugin_kit.NotFound("证明模板不存在")
      }
      if existing.is_builtin {
        raise @plugin_kit.BadRequest("BUILTIN_PROTECTED", "系统内置模板不可删除，可直接编辑内容")
      }
      let _ = self.store.delete_template(tid)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/certificates/preview & POST /api/certificates/issue
    if segs.length() == 3 &&
      segs[1] == "certificates" &&
      (segs[2] == "preview" || segs[2] == "issue") &&
      req.meth == @http.Post {
      let is_issue = segs[2] == "issue"
      let body = read_optional_json_object(body_reader)
      let template_id = json_str(body, "templateId", "").trim().to_owned()
      let employee_id = json_str(body, "employeeId", "").trim().to_owned()
      let tpl = match self.store.get_template(template_id) {
        Some(t) => t
        None => raise @plugin_kit.NotFound("证明模板不存在")
      }
      let emp = match self.store.get_employee(employee_id) {
        Some(e) => e
        None => raise @plugin_kit.NotFound("员工档案不存在")
      }
      if !can_view_employee(user, emp) {
        raise @plugin_kit.Forbidden("无权为该员工开具证明")
      }
      let cfg = self.store.get_celebration_config()
      let company_name = {
        let c = json_str(body, "companyName", cfg.company_name).trim().to_owned()
        if c == "" { cfg.company_name } else { c }
      }
      let purpose = {
        let p = json_str(body, "purpose", "办理个人相关事务").trim().to_owned()
        if p == "" { "办理个人相关事务" } else { p }
      }
      let issue_date = {
        let d = json_str(body, "issueDate", today).trim().to_owned()
        if d == "" { today } else { d }
      }
      let mask_id = json_bool(body, "maskIdCard", !user.is_admin)

      let rendered_title = render_certificate_text(
        tpl.title,
        emp,
        company_name~,
        purpose~,
        issue_date~,
        mask_id~,
      )
      let rendered_subtitle = tpl.subtitle
      let rendered_body = render_certificate_text(
        tpl.body_template,
        emp,
        company_name~,
        purpose~,
        issue_date~,
        mask_id~,
      )
      let rendered_footer = render_certificate_text(
        tpl.footer_note,
        emp,
        company_name~,
        purpose~,
        issue_date~,
        mask_id~,
      )

      if !is_issue {
        let res : Map[String, Json] = Map([])
        res["renderedTitle"] = Json::string(rendered_title)
        res["renderedSubtitle"] = Json::string(rendered_subtitle)
        res["renderedBody"] = Json::string(rendered_body)
        res["renderedFooter"] = Json::string(rendered_footer)
        res["companyName"] = Json::string(company_name)
        res["issueDate"] = Json::string(issue_date)
        res["purpose"] = Json::string(purpose)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      let cert_no = self.store.next_cert_no()
      let rec : CertificateRecord = {
        id: "cert_" + @plugin_kit.random_hex(6),
        cert_no,
        template_id: tpl.id,
        template_name: tpl.name,
        employee_id: emp.id,
        employee_name: emp.name,
        employee_no: emp.employee_no,
        department_name: emp.department_name,
        purpose,
        rendered_title,
        rendered_subtitle,
        rendered_body,
        rendered_footer,
        company_name,
        issue_date,
        issued_by: user.userid,
        issued_by_name: user.nickname,
        created_at: @plugin_kit.now_iso(),
      }
      self.store.insert_certificate_record(rec)
      let res : Map[String, Json] = Map([])
      res["record"] = rec.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET /api/certificates/records
    if segs.length() == 3 &&
      segs[1] == "certificates" &&
      segs[2] == "records" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let eid = query.get("employeeId").unwrap_or("").trim().to_owned()
      let my_emp_id = match self.store.get_employee_by_userid(user.userid) {
        Some(e) => e.id
        None => ""
      }
      let all = self.store.list_certificate_records(employee_id=eid)
      let visible = if user.is_admin {
        all
      } else {
        all.filter(r => r.employee_id == my_emp_id)
      }
      let res : Map[String, Json] = Map([])
      res["records"] = Json::array(visible.map(r => r.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/certificates/records/:id
    if segs.length() == 4 &&
      segs[1] == "certificates" &&
      segs[2] == "records" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      require_admin(user, "仅 HR 或管理员可删除证明开具记录")
      let _ = self.store.delete_certificate_record(segs[3])
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/celebrations/config
    if segs.length() == 3 &&
      segs[1] == "celebrations" &&
      segs[2] == "config" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let cfg = self.store.get_celebration_config()
      let all_emps = self.store.list_employees()
      let (birthdays, anniversaries) = build_upcoming_events(
        all_emps,
        today,
        window_days=45,
      )
      let expiring : Array[Json] = []
      let probation_alerts : Array[(Int32, Json)] = []
      let emp_by_id : Map[String, EmployeeRecord] = Map([])
      for e in all_emps {
        emp_by_id[e.id] = e
        let (days_opt, tier) = calc_contract_alert(
          e.contract_end_date,
          e.contract_type,
          e.status,
          today,
        )
        if days_opt is Some(d) && d <= 60 {
          if user.is_admin || can_view_employee(user, e) {
            let item : Map[String, Json] = Map([])
            item["employeeId"] = Json::string(e.id)
            item["employeeNo"] = Json::string(e.employee_no)
            item["name"] = Json::string(e.name)
            item["departmentName"] = Json::string(e.department_name)
            item["position"] = Json::string(e.position)
            item["contractEndDate"] = Json::string(e.contract_end_date)
            item["contractType"] = Json::string(e.contract_type)
            item["daysLeft"] = Json::number(d.to_double())
            item["tier"] = Json::string(tier)
            expiring.push(Json::object(item))
          }
        }
        let (pd_opt, ptier) = calc_probation_alert(
          e.probation_end_date,
          e.regular_date,
          e.status,
          today,
        )
        if pd_opt is Some(pd) && pd <= 30 {
          if user.is_admin || can_view_employee(user, e) {
            let eff_end = if e.probation_end_date != "" {
              e.probation_end_date
            } else {
              e.regular_date
            }
            let item : Map[String, Json] = Map([])
            item["employeeId"] = Json::string(e.id)
            item["employeeNo"] = Json::string(e.employee_no)
            item["name"] = Json::string(e.name)
            item["avatar"] = Json::string(e.avatar)
            item["departmentName"] = Json::string(e.department_name)
            item["position"] = Json::string(e.position)
            item["hireDate"] = Json::string(e.hire_date)
            item["probationEndDate"] = Json::string(eff_end)
            item["daysLeft"] = Json::number(pd.to_double())
            item["tier"] = Json::string(ptier)
            probation_alerts.push((pd, Json::object(item)))
          }
        }
      }
      probation_alerts.sort_by((a, b) => a.0.compare(b.0))

      let expiring_creds : Array[(Int32, Json)] = []
      let all_creds = self.store.list_credentials()
      for c in all_creds {
        match emp_by_id.get(c.employee_id) {
          Some(emp) if emp.status != "resigned" &&
            (user.is_admin || can_view_employee(user, emp)) => {
            let (cd_opt, ctier) = calc_credential_alert(c.expiry_date, today)
            if cd_opt is Some(cd) && cd <= 60 {
              let item : Map[String, Json] = Map([])
              item["id"] = Json::string(c.id)
              item["employeeId"] = Json::string(emp.id)
              item["employeeNo"] = Json::string(emp.employee_no)
              item["employeeName"] = Json::string(emp.name)
              item["departmentName"] = Json::string(emp.department_name)
              item["credentialType"] = Json::string(c.credential_type)
              item["credentialName"] = Json::string(c.credential_name)
              item["credentialNo"] = Json::string(c.credential_no)
              item["expiryDate"] = Json::string(c.expiry_date)
              item["daysLeft"] = Json::number(cd.to_double())
              item["tier"] = Json::string(ctier)
              expiring_creds.push((cd, Json::object(item)))
            }
          }
          _ => ()
        }
      }
      expiring_creds.sort_by((a, b) => a.0.compare(b.0))

      let logs = if user.is_admin {
        self.store.list_reminder_logs(limit=40)
      } else {
        []
      }
      let res : Map[String, Json] = Map([])
      res["config"] = cfg.to_json()
      res["upcomingBirthdays"] = Json::array(birthdays)
      res["upcomingAnniversaries"] = Json::array(anniversaries)
      res["expiringContracts"] = Json::array(expiring)
      res["probationAlerts"] = Json::array(probation_alerts.map(x => x.1))
      res["expiringCredentials"] = Json::array(expiring_creds.map(x => x.1))
      res["logs"] = Json::array(logs.map(l => l.to_json()))
      res["today"] = Json::string(today)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT /api/celebrations/config
    if segs.length() == 3 &&
      segs[1] == "celebrations" &&
      segs[2] == "config" &&
      req.meth == @http.Put {
      require_admin(user, "仅 HR 或管理员可修改祝福与预警配置")
      let body = read_optional_json_object(body_reader)
      let prev = self.store.get_celebration_config()
      let days = {
        let parsed = json_int_array(body, "contractAlertDays")
        if parsed.is_empty() { prev.contract_alert_days } else { parsed }
      }
      let next_cfg : CelebrationConfig = {
        company_name: {
          let c = json_str(body, "companyName", prev.company_name)
            .trim()
            .to_owned()
          if c == "" { prev.company_name } else { c }
        },
        group_dialog_id: json_int(body, "groupDialogId", prev.group_dialog_id),
        group_name: json_str(body, "groupName", prev.group_name)
          .trim()
          .to_owned(),
        birthday_enabled: json_bool(
          body,
          "birthdayEnabled",
          prev.birthday_enabled,
        ),
        birthday_template: json_str(
          body,
          "birthdayTemplate",
          prev.birthday_template,
        ),
        anniversary_enabled: json_bool(
          body,
          "anniversaryEnabled",
          prev.anniversary_enabled,
        ),
        anniversary_template: json_str(
          body,
          "anniversaryTemplate",
          prev.anniversary_template,
        ),
        contract_alert_enabled: json_bool(
          body,
          "contractAlertEnabled",
          prev.contract_alert_enabled,
        ),
        contract_alert_days: days,
        contract_alert_recipients: if body.contains("contractAlertRecipients") {
          json_int_array(body, "contractAlertRecipients")
        } else {
          prev.contract_alert_recipients
        },
        send_hour: {
          let h = json_int(body, "sendHour", prev.send_hour)
          if h < 0 || h > 23 { 9 } else { h }
        },
      }
      self.store.save_celebration_config(next_cfg)
      let res : Map[String, Json] = Map([])
      res["config"] = next_cfg.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/celebrations/test
    if segs.length() == 3 &&
      segs[1] == "celebrations" &&
      segs[2] == "test" &&
      req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可发送测试祝福")
      let body = read_optional_json_object(body_reader)
      let kind = json_str(body, "kind", "birthday").trim().to_owned()
      let cfg = self.store.get_celebration_config()
      let eid = json_str(body, "employeeId", "").trim().to_owned()
      let sample_emp : EmployeeRecord = match
        (if eid != "" { self.store.get_employee(eid) } else { None }) {
        Some(e) => e
        None => {
          let all = self.store.list_employees()
          if !all.is_empty() {
            all[0]
          } else {
            {
              id: "sample",
              userid: user.userid,
              employee_no: "EMP-001",
              name: user.nickname,
              english_name: "",
              avatar: "",
              gender: "unknown",
              phone: "",
              email: user.email,
              department_id: 0,
              department_name: "核心团队",
              position: "成员",
              job_level: "P6",
              manager_id: "",
              manager_userid: 0,
              manager_name: "",
              employment_type: "full_time",
              status: "active",
              hire_date: today,
              probation_end_date: "",
              regular_date: "",
              resign_date: "",
              contract_start_date: "",
              contract_end_date: "",
              contract_type: "fixed_term",
              contract_count: 1,
              birthday: today,
              education: "",
              school: "",
              major: "",
              id_card_type: "id_card",
              id_card_no: "",
              emergency_contact_name: "",
              emergency_contact_relation: "",
              emergency_contact_phone: "",
              work_location: "",
              monthly_salary: 0.0,
              custom_fields_json: "{}",
              notes: "",
              created_by: 0,
              created_at: "",
              updated_at: "",
            }
          }
        }
      }
      let (_, years) = calc_next_anniversary(
        sample_emp.hire_date,
        sample_emp.status,
        today,
      )
      let eff_years = if years > 0 { years } else { 3 }
      let tpl_str = if kind == "anniversary" {
        json_str(body, "template", cfg.anniversary_template)
      } else {
        json_str(body, "template", cfg.birthday_template)
      }
      let rendered = render_celebration_message(
        tpl_str,
        sample_emp,
        years=eff_years,
        company_name=cfg.company_name,
      )
      let target_group_id = json_int(body, "groupDialogId", cfg.group_dialog_id)
      let target_group_name = json_str(body, "groupName", cfg.group_name)
      let sent = if target_group_id > 0 {
        self.notify_group(
          target_group_id,
          rendered,
          operator_token=Some(user.token),
        )
      } else {
        self.notify_user(
          user.userid,
          "【祝福测试预览】\n" + rendered,
          operator_token=Some(user.token),
        )
      }
      let log : ReminderLog = {
        id: "log_" + @plugin_kit.random_hex(6),
        dedup_key: "",
        kind: if kind == "anniversary" {
          "test_anniversary"
        } else {
          "test_birthday"
        },
        employee_id: sample_emp.id,
        employee_name: sample_emp.name,
        target_type: if target_group_id > 0 { "group" } else { "user" },
        target_id: if target_group_id > 0 { target_group_id } else { user.userid },
        target_name: if target_group_id > 0 {
          if target_group_name == "" {
            "群聊#\{target_group_id}"
          } else {
            target_group_name
          }
        } else {
          user.nickname + "（私聊测试）"
        },
        message: rendered,
        status: if sent { "sent" } else { "failed" },
        sent_at: @plugin_kit.now_iso(),
      }
      self.store.insert_reminder_log(log)
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(sent)
      res["message"] = Json::string(rendered)
      res["log"] = log.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/alerts/scan
    if segs.length() == 3 &&
      segs[1] == "alerts" &&
      segs[2] == "scan" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      require_admin(user, "仅 HR 或管理员可触发合同预警与祝福扫描")
      let scan_res = self.run_alert_scan(operator_token=Some(user.token))
      @plugin_kit.send_json(conn, 200, scan_res.to_json())
      return
    }

    // POST /api/exports
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      require_admin(user, "仅 HR 或管理员可导出花名册与异动数据")
      let body = read_optional_json_object(
        body_reader,
        max_bytes=20 * 1024 * 1024,
      )
      let scope = json_str(body, "scope", "employees").trim().to_owned()
      let maybe_b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => Some(s)
        _ => json_opt_str(body, "content_base64")
      }
      if maybe_b64 is Some(b64) && b64 != "" {
        let filename = json_str(body, "filename", "roster-\{scope}-\{today}.xlsx")
        let mime = json_str(
          body,
          "mime",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let token = self.downloads.create_base64(filename, b64, mime~)
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string("/apps/roster/api/downloads/\{token}")
        res["filename"] = Json::string(@plugin_kit.sanitize_filename(filename))
        res["format"] = Json::string("xlsx")
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      let (csv_text, filename, count) = if scope == "movements" {
        let movs = self.store.list_movements()
        (build_movements_csv(movs), "roster-movements-\{today}.csv", movs.length())
      } else {
        let emps = self.store.list_employees()
        let custom_fields = self.store.list_custom_fields()
        (
          build_employees_csv(emps, custom_fields~, today~),
          "roster-employees-\{today}.csv",
          emps.length(),
        )
      }
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv_text),
        mime="text/csv; charset=utf-8",
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/roster/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["count"] = Json::number(count.to_double())
      res["format"] = Json::string("csv")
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
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
