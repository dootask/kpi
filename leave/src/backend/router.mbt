///|
/// Shared application state and HTTP router for the Leave Balance MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : ((String) -> Array[DepartmentLite])?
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
  {
    config,
    store,
    auth,
    service_tokens,
    user_cache: Map([]),
    auth_hook: None,
    notify_hook: None,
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
async fn read_json_obj(
  body_reader : &@io.Reader,
  max_bytes~ : Int32 = 4 * 1024 * 1024,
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
/// Authenticate request and enrich with role bindings (admin / hr / reviewer / manager / employee).
async fn AppState::authenticate_request(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser raise @plugin_kit.ApiFail {
  let raw_token = @plugin_kit.extract_bearer_token(headers).unwrap_or("")
  if self.auth_hook is Some(hook) {
    match hook(raw_token) {
      Some(u) => return u
      None => raise @plugin_kit.Unauthorized("无效或过期的身份令牌")
    }
  }
  let ctx = self.auth.authenticate(headers)
  let bindings = self.store.get_user_role_bindings(ctx.userid)
  let roles : Array[String] = ["employee"]
  let managed_dept_ids : Array[Int32] = []
  let mut is_admin = ctx.is_admin
  let mut is_hr = is_admin
  let mut is_reviewer = is_admin ||
    self.config.reviewer_user_ids.contains(ctx.userid)
  let mut is_manager = false

  for b in bindings {
    if b.role == "admin" {
      is_admin = true
      is_hr = true
      is_reviewer = true
    } else if b.role == "hr" {
      is_hr = true
    } else if b.role == "reviewer" {
      is_reviewer = true
    } else if b.role == "manager" {
      is_manager = true
      if b.dept_id > 0 && !managed_dept_ids.contains(b.dept_id) {
        managed_dept_ids.push(b.dept_id)
      }
    }
  }
  // Check if user is listed as manager_userid on any employee profile
  let all_emps = self.store.list_employees()
  for e in all_emps {
    if e.manager_userid == ctx.userid {
      is_manager = true
      if e.department_id > 0 && !managed_dept_ids.contains(e.department_id) {
        managed_dept_ids.push(e.department_id)
      }
    }
  }

  if is_admin {
    roles.push("admin")
    self.store.record_known_admin(ctx.userid) catch { _ => () }
  }
  if is_hr {
    roles.push("hr")
  }
  if is_reviewer {
    roles.push("reviewer")
  }
  if is_manager {
    roles.push("manager")
  }
  let avatar = normalize_avatar(
    ctx.userimg,
    dootask_server=self.config.dootask_server,
  )
  let auth_user : AuthUser = {
    userid: ctx.userid,
    nickname: ctx.nickname,
    email: ctx.email,
    avatar,
    roles,
    managed_dept_ids,
    is_admin,
    is_hr,
    is_reviewer,
    is_manager,
    token: ctx.token,
  }
  let _ = self.store.ensure_employee_for_auth(auth_user)
  auth_user
}

///|
fn require_hr(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_hr && !user.is_admin {
    raise @plugin_kit.Forbidden("仅 HR 或系统管理员可执行此操作")
  }
}

///|
fn require_admin(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅系统管理员可执行此操作")
  }
}

///|
fn require_reviewer(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("仅独立复核人或管理员可审批调账")
  }
}

///|
fn parse_query_int(query : Map[String, String], key : String, def : Int32) -> Int32 {
  match query.get(key) {
    Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => def }
    None => def
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_connection(req, body_reader, conn) catch {
      err => {
        let fail = @plugin_kit.to_api_fail(err)
        send_err(conn, fail) catch { _ => () }
      }
    }
  }) catch {
    _ => ()
  }
}

///|
async fn AppState::handle_connection(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit raise Error {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let rel_path = @plugin_kit.strip_app_prefix("/apps/leave", raw_path)
  let path = if rel_path == "" { "/" } else { "/" + rel_path }
  let method_str = match req.meth {
    @http.Get => "GET"
    @http.Post => "POST"
    @http.Put => "PUT"
    @http.Patch => "PATCH"
    @http.Delete => "DELETE"
    @http.Head => "HEAD"
    @http.Options => "OPTIONS"
    _ => "OTHER"
  }

  if method_str == "OPTIONS" {
    drain_body(body_reader)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Origin")] = "*"
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Methods")] = "GET,POST,PUT,PATCH,DELETE,OPTIONS"
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Headers")] = "Authorization,Content-Type,Idempotency-Key"
    @plugin_kit.send_text(conn, 204, "", extra_headers=hdrs)
    return
  }

  if !path.has_prefix("/api/") && path != "/api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/leave",
      raw_path,
      method_str == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  // Health check (unauthenticated)
  if method_str == "GET" && path == "/api/health" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["service"] = Json::string("leave")
    obj["version"] = Json::string(self.config.version)
    obj["timestamp"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  let user = self.authenticate_request(req.headers)
  let segs = @plugin_kit.split_path_segments(path)

  // Route dispatch
  match (method_str, segs) {
    // GET /api/me
    ("GET", ["api", "me"]) => {
      drain_body(body_reader)
      let pending_adj = self.store.list_adjustments(status="pending")
      let reviewable_adj = pending_adj.filter(a => a.initiator_userid != user.userid)
      let exceptions = self.store.list_source_events(status="exception")
      let pending_ord = self.store.list_source_events(status="pending_order")
      let disputes = self.store.list_disputes()
      let open_disputes = disputes.filter(d => d.status == "open" || d.status == "in_progress")
      let emp = self.store.get_employee(user.userid)
      let obj : Map[String, Json] = Map([])
      obj["userid"] = Json::number(user.userid.to_double())
      obj["nickname"] = Json::string(user.nickname)
      obj["email"] = Json::string(user.email)
      obj["avatar"] = Json::string(user.avatar)
      obj["roles"] = Json::array(user.roles.map(r => Json::string(r)))
      obj["managed_dept_ids"] = int_array_to_json(user.managed_dept_ids)
      obj["is_admin"] = Json::boolean(user.is_admin)
      obj["is_hr"] = Json::boolean(user.is_hr)
      obj["is_reviewer"] = Json::boolean(user.is_reviewer)
      obj["is_manager"] = Json::boolean(user.is_manager)
      obj["version"] = Json::string(self.config.version)
      obj["timezone"] = Json::string(self.config.default_timezone)
      obj["employee"] = match emp {
        Some(e) => e.to_json()
        None => Json::null()
      }
      let counters : Map[String, Json] = Map([])
      counters["pending_adjustments"] = Json::number(pending_adj.length().to_double())
      counters["reviewable_adjustments"] = Json::number(reviewable_adj.length().to_double())
      counters["source_exceptions"] = Json::number((exceptions.length() + pending_ord.length()).to_double())
      counters["open_disputes"] = Json::number(open_disputes.length().to_double())
      obj["counters"] = Json::object(counters)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/dashboard
    ("GET", ["api", "dashboard"]) => {
      drain_body(body_reader)
      let today = query.get("as_of").unwrap_or(today_iso_date())
      let my_balances = self.store.build_user_balances(user.userid, as_of=today)
      let all_emps = self.store.list_employees()
      let active_emps = all_emps.filter(e => e.status != "resigned")
      let all_grants = self.store.list_grants()
      let in_30d = add_days_ymd(today, 30)
      let mut expiring_30d_buckets : Int32 = 0
      let mut expiring_30d_minutes : Int32 = 0
      for g in all_grants {
        if !user.is_hr && !user.is_admin && g.userid != user.userid {
          continue
        }
        let a = g.available_minutes(today)
        if a > 0 && g.expiry_date != "" && g.expiry_date <= in_30d {
          expiring_30d_buckets += 1
          expiring_30d_minutes += a
        }
      }
      let pending_adj = self.store.list_adjustments(status="pending")
      let exceptions = self.store.list_source_events(status="exception")
      let open_disputes = self.store.list_disputes(
        userid=if user.is_hr || user.is_admin { 0 } else { user.userid },
      ).filter(d => d.status == "open" || d.status == "in_progress")
      let closed_periods = self.store.list_closed_period_keys()

      let obj : Map[String, Json] = Map([])
      obj["as_of"] = Json::string(today)
      obj["my_balances"] = Json::array(my_balances.map(b => b.to_json()))
      obj["active_employees"] = Json::number(active_emps.length().to_double())
      obj["expiring_30d_buckets"] = Json::number(expiring_30d_buckets.to_double())
      obj["expiring_30d_minutes"] = Json::number(expiring_30d_minutes.to_double())
      obj["pending_adjustments"] = Json::number(pending_adj.length().to_double())
      obj["source_exceptions"] = Json::number(exceptions.length().to_double())
      obj["open_disputes"] = Json::number(open_disputes.length().to_double())
      obj["closed_periods"] = Json::array(closed_periods.map(p => Json::string(p)))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/my/balance
    ("GET", ["api", "my", "balance"]) => {
      drain_body(body_reader)
      let req_uid = parse_query_int(query, "userid", user.userid)
      let target_uid = if req_uid != user.userid {
        require_hr(user)
        req_uid
      } else {
        user.userid
      }
      let today = query.get("as_of").unwrap_or(today_iso_date())
      let balances = self.store.build_user_balances(target_uid, as_of=today)
      let buckets = self.store.list_grants(userid=target_uid)
      let holds = self.store.list_holds(userid=target_uid)
      let ledger = self.store.list_ledger(userid=target_uid, limit=100)
      let emp = self.store.get_employee(target_uid)

      let obj : Map[String, Json] = Map([])
      obj["as_of"] = Json::string(today)
      obj["userid"] = Json::number(target_uid.to_double())
      obj["employee"] = match emp {
        Some(e) => e.to_json()
        None => Json::null()
      }
      obj["balances"] = Json::array(balances.map(b => b.to_json()))
      obj["buckets"] = Json::array(buckets.map(g => g.to_json(today)))
      obj["holds"] = Json::array(holds.map(h => h.to_json(include_reason=true)))
      obj["ledger"] = Json::array(ledger.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/my/statement
    ("GET", ["api", "my", "statement"]) => {
      drain_body(body_reader)
      let req_uid = parse_query_int(query, "userid", user.userid)
      let target_uid = if req_uid != user.userid {
        require_hr(user)
        req_uid
      } else {
        user.userid
      }
      let today = query.get("as_of").unwrap_or(today_iso_date())
      let period = query.get("period").unwrap_or("")
      let emp = self.store.get_employee(target_uid)
      let balances = self.store.build_user_balances(target_uid, as_of=today)
      let buckets = self.store.list_grants(userid=target_uid)
      let ledger = self.store.list_ledger(userid=target_uid, limit=500).filter(
        l => period == "" || l.period_key == period,
      )
      let obj : Map[String, Json] = Map([])
      obj["generated_at"] = Json::string(@plugin_kit.now_iso())
      obj["as_of"] = Json::string(today)
      obj["period"] = Json::string(period)
      obj["employee"] = match emp {
        Some(e) => e.to_json()
        None => Json::null()
      }
      obj["balances"] = Json::array(balances.map(b => b.to_json()))
      obj["buckets"] = Json::array(buckets.map(g => g.to_json(today)))
      obj["ledger"] = Json::array(ledger.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/simulate
    ("POST", ["api", "simulate"]) => {
      let body = read_json_obj(body_reader)
      let req_uid = json_int(body, "userid", user.userid)
      let target_uid = if req_uid > 0 && req_uid != user.userid {
        if !user.is_hr && !user.is_admin && !user.is_manager {
          raise @plugin_kit.Forbidden("无权代他人试算假期")
        }
        req_uid
      } else {
        user.userid
      }
      let lt_code = json_str(body, "leave_type_code", "annual")
      let start_at = json_str(body, "start_at", "")
      let end_at = json_str(body, "end_at", "")
      let as_of = json_str(body, "as_of", "")
      let shift_override = json_str(body, "shift_code", "")
      let res = self.store.simulate_leave(
        target_uid,
        lt_code,
        start_at,
        end_at,
        as_of~,
        shift_code_override=shift_override,
      )
      @plugin_kit.send_json(conn, 200, res.to_json())
    }

    // GET /api/buckets
    ("GET", ["api", "buckets"]) => {
      drain_body(body_reader)
      let req_uid = parse_query_int(query, "userid", 0)
      let effective_uid = if user.is_hr || user.is_admin {
        req_uid
      } else {
        user.userid
      }
      let lt_code = query.get("leave_type_code").unwrap_or("")
      let today = query.get("as_of").unwrap_or(today_iso_date())
      let exp_days = parse_query_int(query, "expiring_within_days", 0)
      let grants = self.store.list_grants(
        userid=effective_uid,
        leave_type_code=lt_code,
      )
      let filtered = if exp_days > 0 {
        let cutoff = add_days_ymd(today, exp_days)
        grants.filter(g => {
          g.available_minutes(today) > 0 &&
          g.expiry_date != "" &&
          g.expiry_date <= cutoff
        })
      } else {
        grants
      }
      let obj : Map[String, Json] = Map([])
      obj["as_of"] = Json::string(today)
      obj["buckets"] = Json::array(filtered.map(g => g.to_json(today)))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/grants (manual grant / opening bucket / comp-off conversion)
    ("POST", ["api", "grants"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let target_uid = json_int(body, "userid", 0)
      if target_uid <= 0 {
        raise @plugin_kit.BadRequest("MISSING_USERID", "必须选择目标成员")
      }
      let lt_code = json_str(body, "leave_type_code", "annual")
      let lt = match self.store.get_leave_type(lt_code) {
        Some(t) => t
        None => raise @plugin_kit.BadRequest("INVALID_LEAVE_TYPE", "未知假种代码")
      }
      let source_type = json_str(body, "source_type", "grant")
      let raw_minutes = json_int(body, "minutes", 0)
      let multiplier = if source_type == "comp_off" {
        let m = json_double(body, "multiplier", lt.comp_off_multiplier)
        if m > 0.0 { m } else { 1.0 }
      } else {
        1.0
      }
      let grant_minutes = (raw_minutes.to_double() * multiplier).to_int()
      if grant_minutes <= 0 {
        raise @plugin_kit.BadRequest("INVALID_MINUTES", "发放时长必须大于 0 分钟")
      }
      let today = today_iso_date()
      let effective_date = {
        let d = json_str(body, "effective_date", "")
        if d == "" { today } else { d }
      }
      let expiry_date = json_str(body, "expiry_date", "")
      let period_key = {
        let p = json_str(body, "period_key", "")
        if p != "" {
          p
        } else if effective_date.length() >= 4 {
          effective_date[0:4].to_owned()
        } else {
          "2026"
        }
      }
      if self.store.is_period_closed(period_key, lt_code) {
        raise @plugin_kit.Conflict(
          "PERIOD_CLOSED",
          "期间 \{period_key} 已关账，禁止向已关账期发放额度",
        )
      }
      let source_ref = json_str(body, "source_ref", "")
      let notes = json_str(body, "notes", "")
      let now = @plugin_kit.now_iso()
      let gid = "gr_" + @plugin_kit.random_hex(6)

      let created = self.store.with_tx(() => {
        let account_id = self.store.ensure_account(target_uid, lt_code)
        let bucket : GrantBucket = {
          id: gid,
          account_id,
          userid: target_uid,
          leave_type_code: lt_code,
          period_key,
          source_type,
          source_ref,
          original_minutes: grant_minutes,
          used_minutes: 0,
          held_minutes: 0,
          expired_minutes: 0,
          effective_date,
          expiry_date,
          status: if effective_date > today { "pending" } else { "active" },
          policy_version_id: "",
          notes,
          created_by: user.userid,
          created_at: now,
          updated_at: now,
        }
        self.store.insert_grant(bucket)
        let bal_after = self.store.compute_available_minutes(
          target_uid, lt_code, today,
        )
        self.store.insert_ledger({
          id: "led_" + gid,
          account_id,
          userid: target_uid,
          leave_type_code: lt_code,
          entry_type: source_type,
          delta_minutes: grant_minutes,
          balance_after_minutes: bal_after,
          grant_id: gid,
          hold_id: "",
          source_ref,
          period_key,
          reason: if notes != "" {
            notes
          } else if source_type == "comp_off" {
            "加班换休发放（倍率 \{multiplier}x）"
          } else {
            "人工发放假期额度"
          },
          operator_userid: user.userid,
          reviewer_userid: 0,
          created_at: now,
        })
        self.store.insert_audit(
          "grant.create",
          user.userid,
          "grant",
          gid,
          "",
          bucket.to_json(today).stringify(),
          notes,
          "",
        )
        bucket
      })
      @plugin_kit.send_json(conn, 201, created.to_json(today))
    }

    // POST /api/grants/import-csv (opening balance bucket batch import with preview/commit)
    ("POST", ["api", "grants", "import-csv"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let csv_text = json_str(body, "csv", "")
      let commit = json_bool(body, "commit", false)
      if csv_text.trim().to_owned() == "" {
        raise @plugin_kit.BadRequest("EMPTY_CSV", "请提供 CSV 内容")
      }
      let rows = parse_csv_rows(csv_text)
      if rows.length() < 2 {
        raise @plugin_kit.BadRequest("INVALID_CSV", "CSV 至少需包含表头与一行数据")
      }
      let today = today_iso_date()
      let now = @plugin_kit.now_iso()
      let mut imported : Int32 = 0
      let mut failed : Int32 = 0
      let preview : Array[Json] = []

      for idx in 1..<rows.length() {
        let r = rows[idx]
        if r.length() < 3 {
          failed += 1
          let err_o : Map[String, Json] = Map([])
          err_o["row"] = Json::number((idx + 1).to_double())
          err_o["status"] = Json::string("error")
          err_o["message"] = Json::string("列数不足（需至少包含工号/用户ID、假种、分钟或小时）")
          preview.push(Json::object(err_o))
          continue
        }
        let user_key = r[0]
        let lt_code = r[1]
        let amt_str = r[2]
        let eff_date = if r.length() > 3 && r[3] != "" { r[3] } else { today }
        let exp_date = if r.length() > 4 { r[4] } else { "" }
        let src_ref = if r.length() > 5 { r[5] } else { "OPENING-CSV" }
        let note = if r.length() > 6 { r[6] } else { "期初分桶导入" }

        let parsed_uid = @string.parse_int(user_key) catch { _ => 0 }
        let emp_opt = if parsed_uid > 0 {
          self.store.get_employee(parsed_uid)
        } else {
          self.store.get_employee_by_no(user_key)
        }
        let emp = match emp_opt {
          Some(e) => e
          None => {
            failed += 1
            let err_o : Map[String, Json] = Map([])
            err_o["row"] = Json::number((idx + 1).to_double())
            err_o["user_key"] = Json::string(user_key)
            err_o["status"] = Json::string("error")
            err_o["message"] = Json::string("未找到匹配员工")
            preview.push(Json::object(err_o))
            continue
          }
        }
        if self.store.get_leave_type(lt_code) is None {
          failed += 1
          let err_o : Map[String, Json] = Map([])
          err_o["row"] = Json::number((idx + 1).to_double())
          err_o["user_key"] = Json::string(user_key)
          err_o["status"] = Json::string("error")
          err_o["message"] = Json::string("未知假种：\{lt_code}")
          preview.push(Json::object(err_o))
          continue
        }
        let minutes = @string.parse_int(amt_str) catch { _ => 0 }
        if minutes <= 0 {
          failed += 1
          let err_o : Map[String, Json] = Map([])
          err_o["row"] = Json::number((idx + 1).to_double())
          err_o["user_key"] = Json::string(user_key)
          err_o["status"] = Json::string("error")
          err_o["message"] = Json::string("时长必须为正整数分钟")
          preview.push(Json::object(err_o))
          continue
        }

        if commit {
          let gid = "gr_imp_" + @plugin_kit.random_hex(6)
          let acc_id = self.store.ensure_account(emp.userid, lt_code)
          let pkey = if eff_date.length() >= 4 {
            eff_date[0:4].to_owned()
          } else {
            "2026"
          }
          self.store.insert_grant({
            id: gid,
            account_id: acc_id,
            userid: emp.userid,
            leave_type_code: lt_code,
            period_key: pkey,
            source_type: "opening",
            source_ref: src_ref,
            original_minutes: minutes,
            used_minutes: 0,
            held_minutes: 0,
            expired_minutes: 0,
            effective_date: eff_date,
            expiry_date: exp_date,
            status: "active",
            policy_version_id: "",
            notes: note,
            created_by: user.userid,
            created_at: now,
            updated_at: now,
          })
          let bal = self.store.compute_available_minutes(emp.userid, lt_code, today)
          self.store.insert_ledger({
            id: "led_" + gid,
            account_id: acc_id,
            userid: emp.userid,
            leave_type_code: lt_code,
            entry_type: "opening",
            delta_minutes: minutes,
            balance_after_minutes: bal,
            grant_id: gid,
            hold_id: "",
            source_ref: src_ref,
            period_key: pkey,
            reason: note,
            operator_userid: user.userid,
            reviewer_userid: 0,
            created_at: now,
          })
        }
        imported += 1
        let ok_o : Map[String, Json] = Map([])
        ok_o["row"] = Json::number((idx + 1).to_double())
        ok_o["userid"] = Json::number(emp.userid.to_double())
        ok_o["employee_name"] = Json::string(emp.name)
        ok_o["leave_type_code"] = Json::string(lt_code)
        ok_o["minutes"] = Json::number(minutes.to_double())
        ok_o["expiry_date"] = Json::string(exp_date)
        ok_o["status"] = Json::string(if commit { "imported" } else { "valid" })
        preview.push(Json::object(ok_o))
      }

      let res : Map[String, Json] = Map([])
      res["commit"] = Json::boolean(commit)
      res["imported"] = Json::number(imported.to_double())
      res["failed"] = Json::number(failed.to_double())
      res["rows"] = Json::array(preview)
      @plugin_kit.send_json(conn, 200, Json::object(res))
    }

    // GET /api/holds
    ("GET", ["api", "holds"]) => {
      drain_body(body_reader)
      let req_uid = parse_query_int(query, "userid", 0)
      let effective_uid = if user.is_hr || user.is_admin {
        req_uid
      } else {
        user.userid
      }
      let status = query.get("status").unwrap_or("")
      let holds = self.store.list_holds(userid=effective_uid, status~)
      let obj : Map[String, Json] = Map([])
      obj["holds"] = Json::array(holds.map(h => h.to_json(include_reason=true)))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/holds
    ("POST", ["api", "holds"]) => {
      let body = read_json_obj(body_reader)
      let req_uid = json_int(body, "userid", user.userid)
      let target_uid = if req_uid > 0 && req_uid != user.userid {
        require_hr(user)
        req_uid
      } else {
        user.userid
      }
      let lt_code = json_str(body, "leave_type_code", "annual")
      let start_at = json_str(body, "start_at", "")
      let end_at = json_str(body, "end_at", "")
      let reason = json_str(body, "reason", "")
      let auto_consume = if user.is_hr || user.is_admin {
        json_bool(body, "auto_consume", false)
      } else {
        false
      }
      let as_of = json_str(body, "as_of", "")
      let source_system = json_str(body, "source_system", "manual")
      let external_id = json_str(body, "external_id", "")
      let external_version = json_str(body, "external_version", "")
      let explicit_minutes = json_int(body, "explicit_minutes", 0)
      let hid = "hld_" + @plugin_kit.random_hex(6)
      let hold = self.store.create_hold(
        hid,
        target_uid,
        lt_code,
        start_at,
        end_at,
        source_system~,
        external_id~,
        external_version~,
        explicit_minutes~,
        reason~,
        actor_userid=user.userid,
        as_of~,
        auto_consume~,
      )
      @plugin_kit.send_json(conn, 201, hold.to_json(include_reason=true))
    }

    // POST /api/holds/:id/consume
    ("POST", ["api", "holds", hold_id, "consume"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let as_of = json_str(body, "as_of", "")
      let hold = self.store.consume_hold(hold_id, user.userid, as_of~)
      @plugin_kit.send_json(conn, 200, hold.to_json(include_reason=true))
    }

    // POST /api/holds/:id/release
    ("POST", ["api", "holds", hold_id, "release"]) => {
      let body = read_json_obj(body_reader)
      let existing = match self.store.get_hold(hold_id) {
        Some(h) => h
        None => raise @plugin_kit.NotFound("未找到冻结记录")
      }
      if existing.userid != user.userid {
        require_hr(user)
      }
      let reason = json_str(body, "reason", "撤回/驳回释放冻结")
      let as_of = json_str(body, "as_of", "")
      let (hold, restored, expired) = self.store.release_hold(
        hold_id,
        user.userid,
        reason~,
        as_of~,
      )
      let obj : Map[String, Json] = Map([])
      obj["hold"] = hold.to_json(include_reason=true)
      obj["restored_minutes"] = Json::number(restored.to_double())
      obj["expired_minutes"] = Json::number(expired.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/holds/:id/refund (partial or full cancel refund)
    ("POST", ["api", "holds", hold_id, "refund"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let refund_minutes = json_int(body, "refund_minutes", 0)
      let reason = json_str(body, "reason", "销假冲回")
      let as_of = json_str(body, "as_of", "")
      let (hold, restored, expired) = self.store.refund_hold(
        hold_id,
        refund_minutes,
        user.userid,
        reason~,
        as_of~,
      )
      let obj : Map[String, Json] = Map([])
      obj["hold"] = hold.to_json(include_reason=true)
      obj["restored_minutes"] = Json::number(restored.to_double())
      obj["expired_minutes"] = Json::number(expired.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/ledger (JSON or CSV with UTF-8 BOM)
    ("GET", ["api", "ledger"]) => {
      drain_body(body_reader)
      let req_uid = parse_query_int(query, "userid", 0)
      let effective_uid = if user.is_hr || user.is_admin {
        req_uid
      } else {
        user.userid
      }
      let lt_code = query.get("leave_type_code").unwrap_or("")
      let format = query.get("format").unwrap_or("json")
      let entries = self.store.list_ledger(
        userid=effective_uid,
        leave_type_code=lt_code,
        limit=500,
      )
      if format == "csv" {
        let sb = StringBuilder()
        sb.write_string("\u{FEFF}流水号,成员ID,假种,类型,变动分钟,变动后余额(分),期间,来源单号,原因,操作人,复核人,时间\r\n")
        for l in entries {
          sb.write_string(
            "\{safe_csv_cell(l.id)},\{l.userid},\{safe_csv_cell(l.leave_type_code)},\{safe_csv_cell(l.entry_type)},\{l.delta_minutes},\{l.balance_after_minutes},\{safe_csv_cell(l.period_key)},\{safe_csv_cell(l.source_ref)},\{safe_csv_cell(l.reason)},\{l.operator_userid},\{l.reviewer_userid},\{safe_csv_cell(l.created_at)}\r\n",
          )
        }
        let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
        hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
          "attachment", "leave-ledger.csv",
        )
        @plugin_kit.send_text(
          conn,
          200,
          sb.to_string(),
          content_type="text/csv; charset=utf-8",
          extra_headers=hdrs,
        )
      } else {
        let obj : Map[String, Json] = Map([])
        obj["entries"] = Json::array(entries.map(l => l.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }
    }

    // GET /api/adjustments
    ("GET", ["api", "adjustments"]) => {
      drain_body(body_reader)
      if !user.is_hr && !user.is_admin && !user.is_reviewer {
        raise @plugin_kit.Forbidden("无权查看调账复核列表")
      }
      let status = query.get("status").unwrap_or("")
      let list = self.store.list_adjustments(status~)
      let obj : Map[String, Json] = Map([])
      obj["adjustments"] = Json::array(list.map(a => a.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/adjustments (initiate dual-review adjustment)
    ("POST", ["api", "adjustments"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let target_uid = json_int(body, "userid", 0)
      let lt_code = json_str(body, "leave_type_code", "annual")
      let delta_minutes = json_int(body, "delta_minutes", 0)
      let expiry_date = json_str(body, "expiry_date", "")
      let period_key = json_str(body, "period_key", today_iso_date()[0:4].to_owned())
      let reason = json_str(body, "reason", "").trim().to_owned()
      if target_uid <= 0 {
        raise @plugin_kit.BadRequest("MISSING_USERID", "必须选择调账成员")
      }
      if delta_minutes == 0 {
        raise @plugin_kit.BadRequest("ZERO_DELTA", "调账分钟数不能为 0")
      }
      if reason == "" {
        raise @plugin_kit.BadRequest("MISSING_REASON", "必须填写调账原因")
      }
      if self.store.get_leave_type(lt_code) is None {
        raise @plugin_kit.BadRequest("INVALID_LEAVE_TYPE", "未知假种")
      }
      if self.store.is_period_closed(period_key, lt_code) {
        raise @plugin_kit.Conflict(
          "PERIOD_CLOSED",
          "期间 \{period_key} 已关账，请选择开放期发起调账",
        )
      }
      let id = "adj_" + @plugin_kit.random_hex(6)
      let now = @plugin_kit.now_iso()
      let req_rec : AdjustmentRequest = {
        id,
        userid: target_uid,
        leave_type_code: lt_code,
        delta_minutes,
        expiry_date,
        period_key,
        reason,
        status: "pending",
        initiator_userid: user.userid,
        reviewer_userid: 0,
        review_note: "",
        grant_id: "",
        created_at: now,
        reviewed_at: "",
      }
      self.store.insert_adjustment(req_rec)
      self.store.insert_audit(
        "adjustment.initiate",
        user.userid,
        "adjustment",
        id,
        "",
        req_rec.to_json().stringify(),
        reason,
        "",
      )
      @plugin_kit.send_json(conn, 201, req_rec.to_json())
    }

    // POST /api/adjustments/:id/review (STRICTLY FORBIDS SELF-REVIEW)
    ("POST", ["api", "adjustments", adj_id, "review"]) => {
      require_reviewer(user)
      let body = read_json_obj(body_reader)
      let decision = json_str(body, "decision", "")
      let review_note = json_str(body, "review_note", "")
      let as_of = json_str(body, "as_of", "")
      let updated = self.store.review_adjustment(
        adj_id,
        decision,
        user.userid,
        review_note~,
        as_of~,
      )
      @plugin_kit.send_json(conn, 200, updated.to_json())
    }

    // GET /api/source-events
    ("GET", ["api", "source-events"]) => {
      drain_body(body_reader)
      require_hr(user)
      let status = query.get("status").unwrap_or("")
      let list = self.store.list_source_events(status~)
      let obj : Map[String, Json] = Map([])
      obj["events"] = Json::array(list.map(e => e.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/source-events (single external approved leave event — idempotent!)
    ("POST", ["api", "source-events"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let source_system = json_str(body, "source_system", "approve")
      let external_id = json_str(body, "external_id", "").trim().to_owned()
      let external_version = json_str(body, "external_version", "v1")
      let event_type = json_str(body, "event_type", "approve")
      let userid = json_int(body, "userid", 0)
      let employee_no = json_str(body, "employee_no", "")
      let lt_code = json_str(body, "leave_type_code", "annual")
      let start_at = json_str(body, "start_at", "")
      let end_at = json_str(body, "end_at", "")
      let requested_minutes = json_int(body, "requested_minutes", 0)
      let as_of = json_str(body, "as_of", "")
      if external_id == "" {
        raise @plugin_kit.BadRequest("MISSING_EXTERNAL_ID", "必须提供外部来源单号")
      }
      let ev_id = "ev_" + @plugin_kit.random_hex(6)
      let (ev, duplicate) = self.store.ingest_source_event(
        ev_id,
        source_system,
        external_id,
        external_version,
        event_type,
        userid,
        employee_no,
        lt_code,
        start_at,
        end_at,
        requested_minutes,
        actor_userid=user.userid,
        as_of~,
      )
      let obj : Map[String, Json] = Map([])
      obj["event"] = ev.to_json()
      obj["duplicate"] = Json::boolean(duplicate)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/source-events/import-csv (external approved leave CSV reconciliation)
    ("POST", ["api", "source-events", "import-csv"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let csv_text = json_str(body, "csv", "")
      let source_system = json_str(body, "source_system", "approve_csv")
      let commit = json_bool(body, "commit", false)
      if csv_text.trim().to_owned() == "" {
        raise @plugin_kit.BadRequest("EMPTY_CSV", "请提供外部审批单 CSV 内容")
      }
      let rows = parse_csv_rows(csv_text)
      if rows.length() < 2 {
        raise @plugin_kit.BadRequest("INVALID_CSV", "CSV 至少包含表头与一行数据")
      }
      let batch_id = "bat_" + @plugin_kit.random_hex(4)
      let mut applied : Int32 = 0
      let mut duplicates : Int32 = 0
      let mut exceptions : Int32 = 0
      let items : Array[Json] = []

      for idx in 1..<rows.length() {
        let r = rows[idx]
        if r.length() < 5 {
          exceptions += 1
          let o : Map[String, Json] = Map([])
          o["row"] = Json::number((idx + 1).to_double())
          o["status"] = Json::string("exception")
          o["message"] = Json::string("列数不足（需：外部单号,版本,工号/ID,假种,开始时间,结束时间,分钟[可选],事件类型[可选]）")
          items.push(Json::object(o))
          continue
        }
        let ext_id = r[0]
        let ext_ver = if r[1] != "" { r[1] } else { "v1" }
        let user_key = r[2]
        let lt_code = r[3]
        let start_at = r[4]
        let end_at = if r.length() > 5 { r[5] } else { start_at }
        let req_min = if r.length() > 6 && r[6] != "" {
          @string.parse_int(r[6]) catch { _ => 0 }
        } else {
          0
        }
        let ev_type = if r.length() > 7 && r[7] != "" { r[7] } else { "approve" }
        let uid = @string.parse_int(user_key) catch { _ => 0 }
        let emp_no = if uid == 0 { user_key } else { "" }

        if !commit {
          let dup = self.store.find_source_event(
            source_system, ext_id, ext_ver, ev_type,
          ) is Some(_)
          let o : Map[String, Json] = Map([])
          o["row"] = Json::number((idx + 1).to_double())
          o["external_id"] = Json::string(ext_id)
          o["external_version"] = Json::string(ext_ver)
          o["user_key"] = Json::string(user_key)
          o["leave_type_code"] = Json::string(lt_code)
          o["start_at"] = Json::string(start_at)
          o["end_at"] = Json::string(end_at)
          o["status"] = Json::string(if dup { "duplicate" } else { "ready" })
          if dup { duplicates += 1 } else { applied += 1 }
          items.push(Json::object(o))
        } else {
          let ev_id = "ev_" + @plugin_kit.random_hex(6)
          let (ev, is_dup) = self.store.ingest_source_event(
            ev_id,
            source_system,
            ext_id,
            ext_ver,
            ev_type,
            uid,
            emp_no,
            lt_code,
            start_at,
            end_at,
            req_min,
            import_batch_id=batch_id,
            actor_userid=user.userid,
          )
          if is_dup {
            duplicates += 1
          } else if ev.status == "applied" {
            applied += 1
          } else {
            exceptions += 1
          }
          let o : Map[String, Json] = Map([])
          o["row"] = Json::number((idx + 1).to_double())
          o["duplicate"] = Json::boolean(is_dup)
          o["event"] = ev.to_json()
          items.push(Json::object(o))
        }
      }
      let obj : Map[String, Json] = Map([])
      obj["batch_id"] = Json::string(batch_id)
      obj["commit"] = Json::boolean(commit)
      obj["applied"] = Json::number(applied.to_double())
      obj["duplicates"] = Json::number(duplicates.to_double())
      obj["exceptions"] = Json::number(exceptions.to_double())
      obj["items"] = Json::array(items)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/source-events/:id/resolve
    ("POST", ["api", "source-events", ev_id, "resolve"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let resolution = json_str(body, "resolution", "已人工核对解决")
      self.store.resolve_source_event(ev_id, resolution, user.userid)
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/disputes
    ("GET", ["api", "disputes"]) => {
      drain_body(body_reader)
      let uid = if user.is_hr || user.is_admin { 0 } else { user.userid }
      let list = self.store.list_disputes(userid=uid)
      let obj : Map[String, Json] = Map([])
      obj["disputes"] = Json::array(list.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/disputes
    ("POST", ["api", "disputes"]) => {
      let body = read_json_obj(body_reader)
      let title = json_str(body, "title", "").trim().to_owned()
      if title == "" {
        raise @plugin_kit.BadRequest("MISSING_TITLE", "请填写异议标题")
      }
      let id = "dsp_" + @plugin_kit.random_hex(6)
      let now = @plugin_kit.now_iso()
      let rec : DisputeRecord = {
        id,
        userid: user.userid,
        leave_type_code: json_str(body, "leave_type_code", "annual"),
        ledger_id: json_str(body, "ledger_id", ""),
        title,
        description: json_str(body, "description", ""),
        expected_minutes: json_int(body, "expected_minutes", 0),
        status: "open",
        resolution_note: "",
        task_id: 0,
        task_name: "",
        handler_userid: 0,
        created_at: now,
        updated_at: now,
      }
      self.store.insert_dispute(rec)
      @plugin_kit.send_json(conn, 201, rec.to_json())
    }

    // PATCH /api/disputes/:id
    ("PATCH", ["api", "disputes", dsp_id]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let status = json_str(body, "status", "resolved")
      let resolution_note = json_str(body, "resolution_note", "")
      let task_id = json_int(body, "task_id", -1)
      let task_name = json_str(body, "task_name", "")
      self.store.update_dispute(
        dsp_id,
        status,
        resolution_note,
        user.userid,
        task_id~,
        task_name~,
      )
      self.store.insert_audit(
        "dispute.update",
        user.userid,
        "dispute",
        dsp_id,
        "",
        status,
        resolution_note,
        "",
      )
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/team/calendar (privacy-safe: NEVER returns private leave reason!)
    ("GET", ["api", "team", "calendar"]) => {
      drain_body(body_reader)
      let today = today_iso_date()
      let month_str = query.get("month").unwrap_or(today[0:7].to_owned())
      let dept_filter = parse_query_int(query, "department_id", 0)
      let y = @string.parse_int(month_str[0:4].to_owned()) catch { _ => 2026 }
      let m = @string.parse_int(month_str[5:7].to_owned()) catch { _ => 1 }
      let dim = days_in_month(y, m)
      let month_start = format_ymd(y, m, 1)
      let month_end = format_ymd(y, m, dim)

      let emps = self.store.list_employees().filter(e => {
        if e.status == "resigned" {
          return false
        }
        if dept_filter > 0 && e.department_id != dept_filter {
          return false
        }
        if user.is_hr || user.is_admin {
          return true
        }
        // Manager sees managed departments + direct reports + self; regular member sees same department
        if user.is_manager {
          return e.userid == user.userid ||
            e.manager_userid == user.userid ||
            user.managed_dept_ids.contains(e.department_id)
        }
        let my_dept = match self.store.get_employee(user.userid) {
          Some(me) => me.department_id
          None => 0
        }
        e.userid == user.userid || (my_dept > 0 && e.department_id == my_dept)
      })

      let overrides = self.store.list_calendar_overrides().filter(o => {
        o.calendar_date >= month_start && o.calendar_date <= month_end
      })
      let holds = self.store.list_holds().filter(h => {
        (h.status == "held" ||
          h.status == "consumed" ||
          h.status == "partially_refunded") &&
        h.start_at.length() >= 10 &&
        h.end_at.length() >= 10 &&
        h.start_at[0:10].to_owned() <= month_end &&
        h.end_at[0:10].to_owned() >= month_start
      })

      let rows_json : Array[Json] = []
      for e in emps {
        let user_slots : Array[Json] = []
        for h in holds {
          if h.userid != e.userid {
            continue
          }
          // Strictly privacy-safe projection: NO reason field!
          let so : Map[String, Json] = Map([])
          so["id"] = Json::string(h.id)
          so["leave_type_code"] = Json::string(h.leave_type_code)
          so["start_at"] = Json::string(h.start_at)
          so["end_at"] = Json::string(h.end_at)
          so["status"] = Json::string(h.status)
          so["net_minutes"] = Json::number(
            (h.total_minutes - h.refunded_minutes).to_double(),
          )
          user_slots.push(Json::object(so))
        }
        let row : Map[String, Json] = Map([])
        row["userid"] = Json::number(e.userid.to_double())
        row["name"] = Json::string(e.name)
        row["avatar"] = Json::string(e.avatar)
        row["department_id"] = Json::number(e.department_id.to_double())
        row["department_name"] = Json::string(e.department_name)
        row["shift_code"] = Json::string(e.shift_code)
        row["slots"] = Json::array(user_slots)
        rows_json.push(Json::object(row))
      }

      let obj : Map[String, Json] = Map([])
      obj["month"] = Json::string(month_str)
      obj["days_in_month"] = Json::number(dim.to_double())
      obj["overrides"] = Json::array(overrides.map(o => o.to_json()))
      obj["members"] = Json::array(rows_json)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/reports/department (Department balance & expiring summary; JSON or CSV)
    ("GET", ["api", "reports", "department"]) => {
      drain_body(body_reader)
      if !user.is_hr && !user.is_admin && !user.is_manager {
        raise @plugin_kit.Forbidden("仅主管、HR 或管理员可查看部门余额报表")
      }
      let today = query.get("as_of").unwrap_or(today_iso_date())
      let dept_filter = parse_query_int(query, "department_id", 0)
      let format = query.get("format").unwrap_or("json")
      let emps = self.store.list_employees().filter(e => {
        if dept_filter > 0 && e.department_id != dept_filter {
          return false
        }
        if !user.is_hr && !user.is_admin {
          return e.manager_userid == user.userid ||
            user.managed_dept_ids.contains(e.department_id)
        }
        true
      })

      let rows : Array[Json] = []
      let sb = StringBuilder()
      sb.write_string("\u{FEFF}成员ID,工号,姓名,部门,状态,假种,可用(分),可用(天),冻结(分),已用(分),30日内到期(分),最近到期日\r\n")
      for e in emps {
        let bals = self.store.build_user_balances(e.userid, as_of=today)
        for b in bals {
          if format == "csv" {
            let days = round_2(
              b.available_minutes.to_double() /
              (if b.unit_minutes > 0 { b.unit_minutes.to_double() } else { 480.0 }),
            )
            sb.write_string(
              "\{e.userid},\{safe_csv_cell(e.employee_no)},\{safe_csv_cell(e.name)},\{safe_csv_cell(e.department_name)},\{safe_csv_cell(e.status)},\{safe_csv_cell(b.leave_type_name_zh)},\{b.available_minutes},\{days},\{b.held_minutes},\{b.used_minutes},\{b.expiring_30d_minutes},\{safe_csv_cell(b.next_expiry_date)}\r\n",
            )
          } else {
            let ro : Map[String, Json] = Map([])
            ro["userid"] = Json::number(e.userid.to_double())
            ro["employee_no"] = Json::string(e.employee_no)
            ro["name"] = Json::string(e.name)
            ro["avatar"] = Json::string(e.avatar)
            ro["department_id"] = Json::number(e.department_id.to_double())
            ro["department_name"] = Json::string(e.department_name)
            ro["status"] = Json::string(e.status)
            ro["balance"] = b.to_json()
            rows.push(Json::object(ro))
          }
        }
      }
      if format == "csv" {
        let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
        hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
          "attachment", "department-leave-report.csv",
        )
        @plugin_kit.send_text(
          conn,
          200,
          sb.to_string(),
          content_type="text/csv; charset=utf-8",
          extra_headers=hdrs,
        )
      } else {
        let obj : Map[String, Json] = Map([])
        obj["as_of"] = Json::string(today)
        obj["rows"] = Json::array(rows)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }
    }

    // GET /api/leave-types
    ("GET", ["api", "leave-types"]) => {
      drain_body(body_reader)
      let types = self.store.list_leave_types()
      let obj : Map[String, Json] = Map([])
      obj["leave_types"] = Json::array(types.map(t => t.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/leave-types
    ("POST", ["api", "leave-types"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let code = json_str(body, "code", "").trim().to_owned()
      let name_zh = json_str(body, "name_zh", "").trim().to_owned()
      if code == "" || name_zh == "" {
        raise @plugin_kit.BadRequest("INVALID_LEAVE_TYPE", "假种代码和中文名称不能为空")
      }
      let now = @plugin_kit.now_iso()
      let lt : LeaveType = {
        code,
        name_zh,
        name_en: json_str(body, "name_en", code),
        unit_minutes: json_int(body, "unit_minutes", 480),
        min_unit_minutes: json_int(body, "min_unit_minutes", 60),
        is_paid: json_bool(body, "is_paid", true),
        allow_comp_off: json_bool(body, "allow_comp_off", false),
        comp_off_multiplier: json_double(body, "comp_off_multiplier", 1.0),
        remind_days: json_int_array(body, "remind_days", [30, 7, 1]),
        color: json_str(body, "color", "#2B9E6F"),
        sort_order: json_int(body, "sort_order", 10),
        active: json_bool(body, "active", true),
        created_at: now,
        updated_at: now,
      }
      self.store.upsert_leave_type(lt)
      @plugin_kit.send_json(conn, 200, lt.to_json())
    }

    // GET /api/policies
    ("GET", ["api", "policies"]) => {
      drain_body(body_reader)
      let list = self.store.list_policies()
      let obj : Map[String, Json] = Map([])
      obj["policies"] = Json::array(list.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/policies (create/update policy version)
    ("POST", ["api", "policies"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let lt_code = json_str(body, "leave_type_code", "annual")
      let name = json_str(body, "name", "").trim().to_owned()
      if name == "" {
        raise @plugin_kit.BadRequest("MISSING_NAME", "政策名称不能为空")
      }
      let scope_type = json_str(body, "scope_type", "global")
      let scope_target = json_str(body, "scope_target", "")
      let existing = self.store.list_policies().filter(p => {
        p.leave_type_code == lt_code &&
        p.scope_type == scope_type &&
        p.scope_target == scope_target
      })
      let mut max_ver : Int32 = 0
      for p in existing {
        if p.version > max_ver {
          max_ver = p.version
        }
      }
      let id = {
        let req_id = json_str(body, "id", "")
        if req_id != "" { req_id } else { "pol_" + @plugin_kit.random_hex(5) }
      }
      let version = json_int(body, "version", max_ver + 1)
      let tiers = match body.get("tenure_tiers") {
        Some(Array(arr)) => {
          let ts : Array[TenureTier] = []
          for item in arr {
            if item is Object(m) {
              ts.push({
                min_years: json_int(m, "min_years", 0),
                max_years: json_int(m, "max_years", 99),
                days: json_double(m, "days", 5.0),
              })
            }
          }
          ts
        }
        _ => [{ min_years: 0, max_years: 99, days: 5.0 }]
      }
      let now = @plugin_kit.now_iso()
      let pol : PolicyRecord = {
        id,
        leave_type_code: lt_code,
        version,
        name,
        scope_type,
        scope_target,
        cycle_type: json_str(body, "cycle_type", "calendar_year"),
        accrual_mode: json_str(body, "accrual_mode", "lump_sum"),
        tenure_tiers: tiers,
        prorate_hire: json_bool(body, "prorate_hire", true),
        prorate_resign: json_bool(body, "prorate_resign", true),
        probation_locked: json_bool(body, "probation_locked", false),
        carryover_cap_minutes: json_int(body, "carryover_cap_minutes", 0),
        carryover_expiry_days: json_int(body, "carryover_expiry_days", 90),
        expiry_months: json_int(body, "expiry_months", 12),
        comp_off_multiplier: json_double(body, "comp_off_multiplier", 1.0),
        negative_limit_minutes: json_int(body, "negative_limit_minutes", 0),
        effective_from: json_str(body, "effective_from", today_iso_date()),
        effective_to: json_str(body, "effective_to", ""),
        status: json_str(body, "status", "draft"),
        notes: json_str(body, "notes", ""),
        created_by: user.userid,
        created_at: now,
        updated_at: now,
      }
      self.store.upsert_policy(pol)
      self.store.insert_audit(
        "policy.upsert",
        user.userid,
        "policy",
        pol.id,
        "",
        pol.to_json().stringify(),
        pol.name,
        "",
      )
      @plugin_kit.send_json(conn, 201, pol.to_json())
    }

    // POST /api/policies/:id/preview (Pre-activation impact simulation; protects closed periods)
    ("POST", ["api", "policies", pol_id, "preview"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let target_pol = match self.store.get_policy(pol_id) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("未找到政策版本")
      }
      let lt = match self.store.get_leave_type(target_pol.leave_type_code) {
        Some(t) => t
        None => raise @plugin_kit.NotFound("未找到对应假种")
      }
      let as_of = json_str(body, "as_of", today_iso_date())
      let period_year = json_int(
        body,
        "period_year",
        match parse_ymd(as_of) {
          Some((y, _, _)) => y
          None => 2026
        },
      )
      let period_key = period_year.to_string()
      let is_closed = self.store.is_period_closed(
        period_key,
        target_pol.leave_type_code,
      )
      let all_pols = self.store.list_policies()
      let proposed_pols = all_pols.map(p => {
        if p.id == target_pol.id {
          { ..p, status: "active" }
        } else if p.leave_type_code == target_pol.leave_type_code &&
          p.scope_type == target_pol.scope_type &&
          p.scope_target == target_pol.scope_target &&
          p.status == "active" {
          { ..p, status: "archived" }
        } else {
          p
        }
      })

      let emps = self.store.list_employees()
      let impacts : Array[PolicyImpactItem] = []
      for emp in emps {
        let cur_pol = resolve_effective_policy(
          all_pols,
          target_pol.leave_type_code,
          emp.userid,
          emp.department_id,
          as_of,
        )
        let next_pol = resolve_effective_policy(
          proposed_pols,
          target_pol.leave_type_code,
          emp.userid,
          emp.department_id,
          as_of,
        )
        let (cur_min, _) = match cur_pol {
          Some(cp) =>
            compute_policy_entitlement_minutes(cp, lt, emp, period_year, as_of)
          None => (0, "")
        }
        let (prop_min, note) = match next_pol {
          Some(np) =>
            compute_policy_entitlement_minutes(np, lt, emp, period_year, as_of)
          None => (0, "")
        }
        let eff_delta = if is_closed { 0 } else { prop_min - cur_min }
        impacts.push({
          userid: emp.userid,
          employee_name: emp.name,
          department_name: emp.department_name,
          current_policy_id: match cur_pol {
            Some(cp) => cp.id
            None => ""
          },
          current_minutes: cur_min,
          proposed_minutes: if is_closed { cur_min } else { prop_min },
          delta_minutes: eff_delta,
          closed_period_protected: is_closed,
          note: if is_closed {
            "期间 \{period_key} 已关账，切换政策不重算历史已关账期"
          } else {
            note
          },
        })
      }

      let obj : Map[String, Json] = Map([])
      obj["policy"] = target_pol.to_json()
      obj["period_key"] = Json::string(period_key)
      obj["closed_period_protected"] = Json::boolean(is_closed)
      obj["affected_count"] = Json::number(
        impacts.filter(i => i.delta_minutes != 0).length().to_double(),
      )
      obj["items"] = Json::array(impacts.map(i => i.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/policies/:id/activate (Never recalculates closed periods!)
    ("POST", ["api", "policies", pol_id, "activate"]) => {
      require_hr(user)
      drain_body(body_reader)
      let (pol, closed_periods) = self.store.activate_policy(
        pol_id,
        user.userid,
      )
      let obj : Map[String, Json] = Map([])
      obj["policy"] = pol.to_json()
      obj["closed_periods_preserved"] = Json::array(
        closed_periods.map(p => Json::string(p)),
      )
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/shifts & POST /api/shifts
    ("GET", ["api", "shifts"]) => {
      drain_body(body_reader)
      let shifts = self.store.list_shifts()
      let obj : Map[String, Json] = Map([])
      obj["shifts"] = Json::array(shifts.map(s => s.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("POST", ["api", "shifts"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let shift_code = json_str(body, "shift_code", "").trim().to_owned()
      let name = json_str(body, "name", "").trim().to_owned()
      if shift_code == "" || name == "" {
        raise @plugin_kit.BadRequest("INVALID_SHIFT", "班次编码和名称不能为空")
      }
      let segs = match body.get("segments") {
        Some(Array(arr)) => {
          let out : Array[ShiftSegmentDef] = []
          for item in arr {
            if item is Object(m) {
              out.push({
                start: json_str(m, "start", "09:00"),
                end: json_str(m, "end", "13:00"),
                day_offset: json_int(m, "day_offset", 0),
              })
            }
          }
          out
        }
        _ => [{ start: "09:00", end: "13:00", day_offset: 0 }]
      }
      let mut daily_min : Int32 = 0
      for seg in segs {
        match (parse_hhmm(seg.start), parse_hhmm(seg.end)) {
          (Some(s), Some(e)) =>
            daily_min += if e > s { e - s } else { 1440 - s + e }
          _ => ()
        }
      }
      let now = @plugin_kit.now_iso()
      let def_shift : ShiftDefinition = {
        id: "shift_" + shift_code,
        shift_code,
        name,
        weekday_mask: json_int_array(body, "weekday_mask", [1, 2, 3, 4, 5]),
        segments: segs,
        break_minutes: json_int(body, "break_minutes", 60),
        daily_minutes: if daily_min > 0 { daily_min } else { 480 },
        timezone: json_str(body, "timezone", self.config.default_timezone),
        is_default: json_bool(body, "is_default", false),
        created_at: now,
        updated_at: now,
      }
      self.store.upsert_shift(def_shift)
      @plugin_kit.send_json(conn, 200, def_shift.to_json())
    }

    // Calendar overrides: GET / POST / import-csv / DELETE
    ("GET", ["api", "calendar-overrides"]) => {
      drain_body(body_reader)
      let list = self.store.list_calendar_overrides()
      let obj : Map[String, Json] = Map([])
      obj["overrides"] = Json::array(list.map(o => o.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("POST", ["api", "calendar-overrides"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let date = json_str(body, "calendar_date", "").trim().to_owned()
      let day_type = json_str(body, "day_type", "holiday")
      if parse_ymd(date) is None {
        raise @plugin_kit.BadRequest("INVALID_DATE", "日期格式须为 YYYY-MM-DD")
      }
      let ov : CalendarOverride = {
        id: "cal_" + date,
        calendar_date: date,
        day_type,
        name: json_str(body, "name", ""),
        shift_code: json_str(body, "shift_code", ""),
        source: "manual",
        created_at: @plugin_kit.now_iso(),
      }
      self.store.upsert_calendar_override(ov)
      @plugin_kit.send_json(conn, 200, ov.to_json())
    }

    ("POST", ["api", "calendar-overrides", "import-csv"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let csv = json_str(body, "csv", "")
      let rows = parse_csv_rows(csv)
      let now = @plugin_kit.now_iso()
      let mut imported : Int32 = 0
      for idx in 1..<rows.length() {
        let r = rows[idx]
        if r.length() < 2 {
          continue
        }
        let date = r[0]
        if parse_ymd(date) is None {
          continue
        }
        let dt = r[1]
        let name = if r.length() > 2 { r[2] } else { "" }
        self.store.upsert_calendar_override({
          id: "cal_" + date,
          calendar_date: date,
          day_type: if dt == "workday" || dt == "company_off" {
            dt
          } else {
            "holiday"
          },
          name,
          shift_code: "",
          source: "csv",
          created_at: now,
        })
        imported += 1
      }
      let obj : Map[String, Json] = Map([])
      obj["imported"] = Json::number(imported.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("DELETE", ["api", "calendar-overrides", cal_date]) => {
      require_hr(user)
      drain_body(body_reader)
      self.store.delete_calendar_override(cal_date)
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // Year-end close: GET / preview / commit
    ("GET", ["api", "year-close"]) => {
      drain_body(body_reader)
      require_hr(user)
      let runs = self.store.list_close_runs()
      let obj : Map[String, Json] = Map([])
      obj["runs"] = Json::array(runs.map(r => r.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("POST", ["api", "year-close", "preview"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let period_key = json_str(body, "period_key", today_iso_date()[0:4].to_owned())
      let lt_code = json_str(body, "leave_type_code", "")
      let as_of = json_str(body, "as_of", "")
      let (items, total_carry, total_exp, already_closed) = self.store.preview_year_close(
        period_key,
        leave_type_code=lt_code,
        as_of~,
      )
      let obj : Map[String, Json] = Map([])
      obj["period_key"] = Json::string(period_key)
      obj["leave_type_code"] = Json::string(lt_code)
      obj["already_closed"] = Json::boolean(already_closed)
      obj["affected_users"] = Json::number(items.length().to_double())
      obj["total_carryover_minutes"] = Json::number(total_carry.to_double())
      obj["total_expired_minutes"] = Json::number(total_exp.to_double())
      obj["items"] = Json::array(items.map(i => i.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("POST", ["api", "year-close", "commit"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let period_key = json_str(body, "period_key", today_iso_date()[0:4].to_owned())
      let lt_code = json_str(body, "leave_type_code", "")
      let as_of = json_str(body, "as_of", "")
      let run_id = "yc_" + period_key + "_" + @plugin_kit.random_hex(4)
      let rec = self.store.run_year_close(
        run_id,
        period_key,
        leave_type_code=lt_code,
        commit=true,
        actor_userid=user.userid,
        as_of~,
      )
      @plugin_kit.send_json(conn, 200, rec.to_json())
    }

    // POST /api/alerts/scan
    ("POST", ["api", "alerts", "scan"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let today = json_str(body, "as_of", "")
      let res = self.run_expiry_scan(
        today~,
        operator_token=Some(user.token),
      )
      let obj : Map[String, Json] = Map([])
      obj["scanned_buckets"] = Json::number(res.scanned_buckets.to_double())
      obj["expired_buckets"] = Json::number(res.expired_buckets.to_double())
      obj["expired_minutes"] = Json::number(res.expired_minutes.to_double())
      obj["reminders_sent"] = Json::number(res.reminders_sent.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // Employees & Org directory
    ("GET", ["api", "employees"]) => {
      drain_body(body_reader)
      let all = self.store.list_employees()
      let visible = if user.is_hr || user.is_admin {
        all
      } else {
        all.filter(e => e.userid == user.userid || e.manager_userid == user.userid)
      }
      let obj : Map[String, Json] = Map([])
      obj["employees"] = Json::array(visible.map(e => e.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("POST", ["api", "employees"]) => {
      require_hr(user)
      let body = read_json_obj(body_reader)
      let uid = json_int(body, "userid", 0)
      if uid <= 0 {
        raise @plugin_kit.BadRequest("MISSING_USERID", "必须提供成员 ID")
      }
      let now = @plugin_kit.now_iso()
      let existing = self.store.get_employee(uid)
      let emp : EmployeeProfile = {
        userid: uid,
        employee_no: json_str(
          body,
          "employee_no",
          match existing {
            Some(e) => e.employee_no
            None => "EMP-\{uid}"
          },
        ),
        name: json_str(
          body,
          "name",
          match existing {
            Some(e) => e.name
            None => "成员#\{uid}"
          },
        ),
        avatar: json_str(
          body,
          "avatar",
          match existing {
            Some(e) => e.avatar
            None => ""
          },
        ),
        department_id: json_int(
          body,
          "department_id",
          match existing {
            Some(e) => e.department_id
            None => 0
          },
        ),
        department_name: json_str(
          body,
          "department_name",
          match existing {
            Some(e) => e.department_name
            None => ""
          },
        ),
        manager_userid: json_int(
          body,
          "manager_userid",
          match existing {
            Some(e) => e.manager_userid
            None => 0
          },
        ),
        hire_date: json_str(
          body,
          "hire_date",
          match existing {
            Some(e) => e.hire_date
            None => today_iso_date()
          },
        ),
        probation_end_date: json_str(
          body,
          "probation_end_date",
          match existing {
            Some(e) => e.probation_end_date
            None => ""
          },
        ),
        resign_date: json_str(
          body,
          "resign_date",
          match existing {
            Some(e) => e.resign_date
            None => ""
          },
        ),
        status: json_str(
          body,
          "status",
          match existing {
            Some(e) => e.status
            None => "active"
          },
        ),
        shift_code: json_str(
          body,
          "shift_code",
          match existing {
            Some(e) => e.shift_code
            None => "standard"
          },
        ),
        work_timezone: json_str(
          body,
          "work_timezone",
          match existing {
            Some(e) => e.work_timezone
            None => self.config.default_timezone
          },
        ),
        created_at: match existing {
          Some(e) => e.created_at
          None => now
        },
        updated_at: now,
      }
      self.store.upsert_employee(emp)
      @plugin_kit.send_json(conn, 200, emp.to_json())
    }

    ("POST", ["api", "org", "sync"]) => {
      require_hr(user)
      drain_body(body_reader)
      let res = self.sync_organization(user)
      let obj : Map[String, Json] = Map([])
      obj["departments"] = Json::number(res.departments.to_double())
      obj["fetched_users"] = Json::number(res.fetched_users.to_double())
      obj["created"] = Json::number(res.created.to_double())
      obj["updated"] = Json::number(res.updated.to_double())
      obj["skipped"] = Json::number(res.skipped.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("GET", ["api", "org", "departments"]) => {
      drain_body(body_reader)
      let host_depts = self.list_host_departments(user.token)
      let seen : Map[Int32, DepartmentLite] = Map([])
      for d in host_depts {
        seen[d.id] = d
      }
      for e in self.store.list_employees() {
        if e.department_id > 0 && !seen.contains(e.department_id) {
          seen[e.department_id] = {
            id: e.department_id,
            name: if e.department_name != "" {
              e.department_name
            } else {
              "部门#\{e.department_id}"
            },
            parent_id: 0,
            level: 1,
            member_count: 1,
          }
        }
      }
      let list : Array[DepartmentLite] = []
      for _, d in seen {
        list.push(d)
      }
      let obj : Map[String, Json] = Map([])
      obj["departments"] = Json::array(list.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("GET", ["api", "users", "resolve"]) => {
      drain_body(body_reader)
      let raw = query.get("ids").unwrap_or("")
      let ids : Array[Int32] = []
      for part in raw.split(",") {
        let id = @string.parse_int(part.trim().to_owned()) catch { _ => 0 }
        if id > 0 && !ids.contains(id) {
          ids.push(id)
        }
      }
      let resolved = self.resolve_users(ids, Some(user.token))
      let list : Array[Json] = []
      for id in ids {
        if resolved.get(id) is Some(u) {
          list.push(u.to_json())
        }
      }
      let obj : Map[String, Json] = Map([])
      obj["users"] = Json::array(list)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // Roles & Audit Logs
    ("GET", ["api", "roles"]) => {
      drain_body(body_reader)
      require_hr(user)
      let list = self.store.list_role_bindings()
      let obj : Map[String, Json] = Map([])
      obj["roles"] = Json::array(list.map(r => r.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("POST", ["api", "roles"]) => {
      require_admin(user)
      let body = read_json_obj(body_reader)
      let uid = json_int(body, "userid", 0)
      let role = json_str(body, "role", "")
      let dept_id = json_int(body, "dept_id", 0)
      if uid <= 0 ||
        (role != "admin" && role != "hr" && role != "reviewer" && role != "manager") {
        raise @plugin_kit.BadRequest("INVALID_ROLE", "成员与角色参数无效")
      }
      let rb : RoleBinding = {
        id: "rb_" + @plugin_kit.random_hex(5),
        userid: uid,
        role,
        dept_id,
        created_by: user.userid,
        created_at: @plugin_kit.now_iso(),
      }
      self.store.upsert_role_binding(rb)
      self.store.insert_audit(
        "role.grant",
        user.userid,
        "role_binding",
        rb.id,
        "",
        rb.to_json().stringify(),
        "授予角色 \{role}",
        "",
      )
      @plugin_kit.send_json(conn, 201, rb.to_json())
    }

    ("DELETE", ["api", "roles", rb_id]) => {
      require_admin(user)
      drain_body(body_reader)
      self.store.delete_role_binding(rb_id)
      self.store.insert_audit(
        "role.revoke",
        user.userid,
        "role_binding",
        rb_id,
        "",
        "deleted",
        "撤销角色绑定",
        "",
      )
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    ("GET", ["api", "audit-logs"]) => {
      drain_body(body_reader)
      require_hr(user)
      let logs = self.store.list_audit_logs(limit=200)
      let obj : Map[String, Json] = Map([])
      obj["logs"] = Json::array(logs.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    _ => {
      drain_body(body_reader)
      raise @plugin_kit.NotFound("未找到接口：\{method_str} \{path}")
    }
  }
}
