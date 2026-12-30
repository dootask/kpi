///|
/// Shared application state and HTTP router for the Sales Commission MoonBit Native server.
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
  max_bytes~ : Int = 6 * 1024 * 1024,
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
  let is_supervisor = u.is_admin ||
    self.config.supervisor_user_ids.contains(u.userid) ||
    db_roles.contains("supervisor")
  let is_ops = u.is_admin ||
    self.config.ops_user_ids.contains(u.userid) ||
    db_roles.contains("ops")
  let is_payroll = u.is_admin ||
    self.config.payroll_user_ids.contains(u.userid) ||
    db_roles.contains("payroll")
  let is_finance = u.is_admin ||
    self.config.finance_user_ids.contains(u.userid) ||
    db_roles.contains("finance")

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
    is_supervisor,
    is_ops,
    is_payroll,
    is_finance,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/commission/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/commission/api/") {
    return pathname[16:].to_owned()
  }
  pathname
}

///|
fn is_image_upload(ext : String, mime : String) -> Bool {
  match ext.to_lower() {
    ".jpg" | ".jpeg" | ".png" | ".webp" => true
    _ =>
      match mime {
        "image/jpeg" | "image/png" | "image/webp" => true
        _ => false
      }
  }
}

///|
fn header_content_type(
  headers : Map[@http.CaseInsensitiveString, String],
) -> String {
  headers
  .get(@http.CaseInsensitiveString("content-type"))
  .unwrap_or("")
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
    Connect => "CONNECT"
    Trace => "TRACE"
  }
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
  let pathname = normalize_api_pathname(raw_path)

  if meth == "OPTIONS" {
    drain_body(body_reader)
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra[@http.CaseInsensitiveString("access-control-allow-origin")] = "*"
    extra[@http.CaseInsensitiveString("access-control-allow-methods")] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    extra[@http.CaseInsensitiveString("access-control-allow-headers")] = "Authorization, Content-Type"
    @plugin_kit.send_text(conn, 204, "", extra_headers=extra)
    return
  }

  // Static SPA serving for non-API routes
  if !pathname.has_prefix("/api") {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/commission",
      raw_path,
      meth == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(pathname)

  // Public unauthenticated endpoints: /api/health and /api/dl/:token
  if (meth == "GET" || meth == "HEAD") &&
    segs.length() == 2 &&
    segs[0] == "api" &&
    segs[1] == "health" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["status"] = Json::string("ok")
    obj["app"] = Json::string("commission")
    obj["version"] = Json::string(self.config.version)
    obj["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if (meth == "GET" || meth == "HEAD") &&
    segs.length() == 3 &&
    segs[0] == "api" &&
    segs[1] == "dl" {
    drain_body(body_reader)
    self.downloads.serve(segs[2], conn, consume=false, is_head=meth == "HEAD")
    return
  }

  // All remaining /api/* endpoints require valid Bearer auth
  self.handle_api(meth, segs, query, req.headers, body_reader, conn) catch {
    err => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(err))
    }
  }
}

///|
async fn AppState::handle_api(
  self : AppState,
  meth : String,
  segs : Array[String],
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let user = self.authenticate_request(headers)
  let seg1 = if segs.length() > 1 { segs[1] } else { "" }

  match (meth, segs.length(), seg1) {
    // GET /api/me
    ("GET", 2, "me") => {
      drain_body(body_reader)
      let pending_badge = self.store.pending_badge_count_for_user(
        user.userid,
        user.can_view_team(),
      )
      let obj : Map[String, Json] = Map([])
      obj["user"] = user.to_json()
      obj["version"] = Json::string(self.config.version)
      obj["pendingBadgeCount"] = Json::number(pending_badge.to_double())
      obj["defaultPeriod"] = Json::string("2026-12")
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/dashboard
    ("GET", 2, "dashboard") => {
      drain_body(body_reader)
      let period = query.get("period").unwrap_or("2026-12")
      let payload = self.store.get_dashboard_payload(period, user)
      @plugin_kit.send_json(conn, 200, payload)
    }

    // GET /api/departments
    ("GET", 2, "departments") => {
      drain_body(body_reader)
      let depts = self.fetch_departments(Some(user.token))
      let obj : Map[String, Json] = Map([])
      obj["departments"] = Json::array(depts.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/my/earnings — Strictly personal commission view!
    ("GET", 3, "my") if segs[2] == "earnings" => {
      drain_body(body_reader)
      let period = query.get("period").unwrap_or("2026-12")
      let stage = query.get("stage").unwrap_or("")
      let entry_kind = query.get("entryKind").unwrap_or("")
      let target_uid : Int32 = match query.get("userId") {
        Some(raw_uid) if raw_uid.trim().to_owned() != "" => {
          let parsed = @string.parse_int(raw_uid.trim().to_owned()) catch {
            _ => user.userid
          }
          if parsed != user.userid && !user.can_view_team() {
            raise @plugin_kit.Forbidden("权限受限：仅允许查看本人的提成明细")
          }
          parsed
        }
        _ => user.userid
      }
      let entries = self.store.list_earnings(
        period=period,
        user_id=Some(target_uid),
        stage=stage,
        entry_kind=entry_kind,
      )
      let stmt = self.store.get_statement_by_period_user(period, target_uid)
      let my_appeals = self.store.list_appeals(
        period=period,
        user_id=Some(target_uid),
      )
      let obj : Map[String, Json] = Map([])
      obj["period"] = Json::string(period)
      obj["userId"] = Json::number(target_uid.to_double())
      obj["statement"] = match stmt {
        Some(s) => s.to_json()
        None => Json::null()
      }
      obj["entries"] = Json::array(entries.map(e => e.to_json()))
      obj["appeals"] = Json::array(my_appeals.map(a => a.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/earnings/:id/explain — Complete formula & tier audit trail with strict privacy check
    ("GET", 4, "earnings") if segs[3] == "explain" => {
      drain_body(body_reader)
      let entry = match self.store.get_earning_entry(segs[2]) {
        Some(e) => e
        None => raise @plugin_kit.NotFound("提成明细不存在")
      }
      if entry.user_id != user.userid && !user.can_view_team() {
        raise @plugin_kit.Forbidden("权限受限：禁止查看他人提成公式与佣金明细")
      }
      let line_json = match self.store.get_sales_line(entry.sales_line_id) {
        Some(l) => l.to_json()
        None => Json::null()
      }
      let obj : Map[String, Json] = Map([])
      obj["entry"] = entry.to_json()
      obj["planSnapshot"] = parse_json_or_null(entry.plan_snapshot_json)
      obj["salesLine"] = line_json
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/plans
    ("GET", 2, "plans") => {
      drain_body(body_reader)
      let plans = self.store.list_plans()
      let obj : Map[String, Json] = Map([])
      obj["plans"] = Json::array(plans.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/plans
    ("POST", 2, "plans") => {
      if !user.can_manage_plans() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅薪酬岗或管理员可创建提成方案")
      }
      let body = read_optional_json_object(body_reader)
      let created = self.store.create_plan(body, user)
      let obj : Map[String, Json] = Map([])
      obj["plan"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/plans/simulate
    ("POST", 3, "plans") if segs[2] == "simulate" => {
      let body = read_optional_json_object(body_reader)
      let period = json_str(body, "period", "2026-12")
      let plan_a = json_str(body, "planAId", "")
      let plan_b = json_str(body, "planBId", "")
      if plan_a == "" || plan_b == "" {
        raise @plugin_kit.BadRequest("MISSING_PLANS", "请选择需要对比的基准方案与试算方案")
      }
      let sim = self.store.simulate_plan(period, plan_a, plan_b, user)
      @plugin_kit.send_json(conn, 200, sim)
    }

    // GET /api/plans/:id
    ("GET", 3, "plans") => {
      drain_body(body_reader)
      match self.store.get_plan(segs[2]) {
        Some(p) => {
          let obj : Map[String, Json] = Map([])
          obj["plan"] = p.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }
        None => raise @plugin_kit.NotFound("方案不存在")
      }
    }

    // PUT /api/plans/:id
    ("PUT", 3, "plans") => {
      if !user.can_manage_plans() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅薪酬岗或管理员可修改提成方案")
      }
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_plan(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["plan"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/plans/:id/clone
    ("POST", 4, "plans") if segs[3] == "clone" => {
      if !user.can_manage_plans() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅薪酬岗或管理员可复制方案版本")
      }
      drain_body(body_reader)
      let cloned = self.store.clone_plan_version(segs[2], user)
      let obj : Map[String, Json] = Map([])
      obj["plan"] = cloned.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/sales
    ("GET", 2, "sales") => {
      drain_body(body_reader)
      let period = query.get("period").unwrap_or("")
      let status = query.get("status").unwrap_or("")
      let category = query.get("category").unwrap_or("")
      let keyword = query.get("keyword").unwrap_or("")
      let scope_uid : Int32? = if user.can_view_team() { None } else { Some(user.userid) }
      let lines = self.store.list_sales_lines(
        period=period,
        status=status,
        category=category,
        keyword=keyword,
        only_user_id=scope_uid,
      )
      let mut exc_count = 0
      for l in lines {
        if l.status == "exception" {
          exc_count = exc_count + 1
        }
      }
      let obj : Map[String, Json] = Map([])
      obj["lines"] = Json::array(lines.map(l => l.to_json()))
      obj["exceptionCount"] = Json::number(exc_count.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/sales
    ("POST", 2, "sales") => {
      if !user.can_manage_sales() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅运营、薪酬或管理员可录入业绩订单")
      }
      let body = read_optional_json_object(body_reader)
      let line = self.store.create_sales_line(body, user)
      let _ = self.store.recalculate_period(line.period, user)
      let obj : Map[String, Json] = Map([])
      obj["line"] = line.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/sales/import-csv
    ("POST", 3, "sales") if segs[2] == "import-csv" => {
      if !user.can_manage_sales() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅运营、薪酬或管理员可导入业绩 CSV")
      }
      let body = read_optional_json_object(body_reader)
      let import_type = json_str(body, "importType", "orders")
      let csv_text = json_str(body, "csvText", "")
      let dry_run = json_bool(body, "dryRun", false)
      let res = self.store.import_csv(import_type, csv_text, dry_run, user)
      if !dry_run {
        let period = json_str(body, "period", "2026-12")
        let _ = self.store.recalculate_period(period, user)
      }
      @plugin_kit.send_json(conn, 200, res)
    }

    // GET /api/sales/:id
    ("GET", 3, "sales") => {
      drain_body(body_reader)
      let line = match self.store.get_sales_line(segs[2]) {
        Some(l) => l
        None => raise @plugin_kit.NotFound("业绩订单不存在")
      }
      if !user.can_view_team() {
        let mut mine = false
        for sp in line.splits {
          if sp.user_id == user.userid {
            mine = true
            break
          }
        }
        if !mine {
          raise @plugin_kit.Forbidden("无权查看他人业绩订单")
        }
      }
      let obj : Map[String, Json] = Map([])
      obj["line"] = line.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // PUT /api/sales/:id/splits
    ("PUT", 4, "sales") if segs[3] == "splits" => {
      if !user.can_manage_sales() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅运营、薪酬或管理员可调整订单分摊")
      }
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_sales_line_splits(segs[2], body, user)
      let _ = self.store.recalculate_period(updated.period, user)
      let obj : Map[String, Json] = Map([])
      obj["line"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/sales/:id/receipts
    ("POST", 4, "sales") if segs[3] == "receipts" => {
      if !user.can_manage_sales() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅运营、薪酬或管理员可登记回款或退款")
      }
      let body = read_optional_json_object(body_reader)
      let rc = self.store.add_receipt_or_refund(segs[2], body, user)
      let _ = self.store.recalculate_period(rc.period, user)
      let obj : Map[String, Json] = Map([])
      obj["receipt"] = rc.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/calculations/run
    ("POST", 3, "calculations") if segs[2] == "run" => {
      if !user.can_manage_plans() && !user.can_manage_sales() && !user.can_lock_statements() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权触发提成重算")
      }
      let body = read_optional_json_object(body_reader)
      let period = json_str(body, "period", "2026-12")
      let stmts = self.store.recalculate_period(period, user)
      let obj : Map[String, Json] = Map([])
      obj["period"] = Json::string(period)
      obj["statements"] = Json::array(stmts.map(s => s.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/statements
    ("GET", 2, "statements") => {
      drain_body(body_reader)
      let period = query.get("period").unwrap_or("")
      let status = query.get("status").unwrap_or("")
      let uid_scope : Int32? = if user.can_view_team() { None } else { Some(user.userid) }
      let stmts = self.store.list_statements(
        period=period,
        status=status,
        user_id=uid_scope,
      )
      let obj : Map[String, Json] = Map([])
      obj["statements"] = Json::array(stmts.map(s => s.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/statements/export-csv
    ("POST", 3, "statements") if segs[2] == "export-csv" => {
      let body = read_optional_json_object(body_reader)
      let period = json_str(body, "period", "2026-12")
      let mark_exported = json_bool(body, "markExported", false)
      let cols : Array[String] = []
      match body.get("columns") {
        Some(Array(arr)) =>
          for item in arr {
            if item is String(s) && s.trim().to_owned() != "" {
              cols.push(s.trim().to_owned())
            }
          }
        _ => ()
      }
      let csv_str = self.store.export_payroll_csv(period, cols, mark_exported, user)
      let filename = "commission-payroll-\{period}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv_str),
        mime="text/csv; charset=utf-8",
        inline=false,
      )
      let obj : Map[String, Json] = Map([])
      obj["filename"] = Json::string(filename)
      obj["downloadUrl"] = Json::string("/apps/commission/api/dl/\{token}")
      obj["csv"] = Json::string(csv_str)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/statements/:id
    ("GET", 3, "statements") => {
      drain_body(body_reader)
      let stmt = match self.store.get_statement(segs[2]) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("结算单不存在")
      }
      if stmt.user_id != user.userid && !user.can_view_team() {
        raise @plugin_kit.Forbidden("权限受限：禁止查看他人结算单")
      }
      let entries = self.store.list_earnings(
        period=stmt.period,
        user_id=Some(stmt.user_id),
      )
      let appeals = self.store.list_appeals(
        period=stmt.period,
        user_id=Some(stmt.user_id),
      )
      let logs = self.store.list_audit_logs(entity_type="statement", entity_id=stmt.id)
      let obj : Map[String, Json] = Map([])
      obj["statement"] = stmt.to_json()
      obj["entries"] = Json::array(entries.map(e => e.to_json()))
      obj["appeals"] = Json::array(appeals.map(a => a.to_json()))
      obj["auditLogs"] = Json::array(logs.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/statements/:id/confirm
    ("POST", 4, "statements") if segs[3] == "confirm" => {
      drain_body(body_reader)
      let st = self.store.confirm_statement(segs[2], user)
      let obj : Map[String, Json] = Map([])
      obj["statement"] = st.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/statements/:id/approve
    ("POST", 4, "statements") if segs[3] == "approve" => {
      drain_body(body_reader)
      let st = self.store.approve_statement(segs[2], user)
      let obj : Map[String, Json] = Map([])
      obj["statement"] = st.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/statements/:id/lock
    ("POST", 4, "statements") if segs[3] == "lock" => {
      drain_body(body_reader)
      let st = self.store.lock_statement(segs[2], user)
      let q : Map[String, String] = Map([("tab", "mine"), ("period", st.period)])
      let _ = self.notify_user_dm(
        st.user_id,
        "提成结算单已锁单",
        ["结算期：\{st.period}", "单号：\{st.statement_no}", "状态：财务复核已锁单"],
        "查看个人提成明细",
        q,
        operator_token=Some(user.token),
      )
      let obj : Map[String, Json] = Map([])
      obj["statement"] = st.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/statements/:id/payout
    ("POST", 4, "statements") if segs[3] == "payout" => {
      let body = read_optional_json_object(body_reader)
      let payout_ref = json_str(body, "payoutRef", "")
      let st = self.store.record_payout_receipt(segs[2], payout_ref, user)
      let obj : Map[String, Json] = Map([])
      obj["statement"] = st.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/issues — Settlement issues overview (appeals + exceptions + clawbacks), role-scoped
    ("GET", 2, "issues") => {
      drain_body(body_reader)
      let period = query.get("period").unwrap_or("2026-12")
      let uid_scope : Int32? = if user.can_view_team() { None } else { Some(user.userid) }
      let appeals = self.store.list_appeals(period=period, user_id=uid_scope)
      let exceptions = if user.can_view_team() {
        self.store.list_sales_lines(status="exception")
      } else {
        []
      }
      let clawbacks = self.store.list_earnings(
        period=period,
        user_id=uid_scope,
        entry_kind="clawback",
      )
      let obj : Map[String, Json] = Map([])
      obj["period"] = Json::string(period)
      obj["appeals"] = Json::array(appeals.map(a => a.to_json()))
      obj["exceptionSalesLines"] = Json::array(exceptions.map(l => l.to_json()))
      obj["clawbacks"] = Json::array(clawbacks.map(c => c.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/appeals
    ("GET", 2, "appeals") => {
      drain_body(body_reader)
      let period = query.get("period").unwrap_or("")
      let status = query.get("status").unwrap_or("")
      let uid_scope : Int32? = if user.can_view_team() { None } else { Some(user.userid) }
      let appeals = self.store.list_appeals(
        period=period,
        status=status,
        user_id=uid_scope,
      )
      let obj : Map[String, Json] = Map([])
      obj["appeals"] = Json::array(appeals.map(a => a.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/appeals
    ("POST", 2, "appeals") => {
      let body = read_optional_json_object(body_reader)
      let ap = self.store.create_appeal(body, user)
      let obj : Map[String, Json] = Map([])
      obj["appeal"] = ap.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/appeals/:id/resolve
    ("POST", 4, "appeals") if segs[3] == "resolve" => {
      let body = read_optional_json_object(body_reader)
      let ap = self.store.resolve_appeal(segs[2], body, user)
      let q : Map[String, String] = Map([("tab", "settlement"), ("period", ap.period)])
      let _ = self.notify_user_dm(
        ap.user_id,
        "提成异议已裁决",
        ["异议单号：\{ap.appeal_no}", "关联订单：\{ap.order_no}", "裁决结果：\{ap.status}"],
        "查看异议裁决详情",
        q,
        operator_token=Some(user.token),
      )
      let obj : Map[String, Json] = Map([])
      obj["appeal"] = ap.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/appeals/:id/task-linked
    ("POST", 4, "appeals") if segs[3] == "task-linked" => {
      let body = read_optional_json_object(body_reader)
      let task_id = json_int(body, "taskId", 0)
      let task_title = json_str(body, "taskTitle", "")
      let ap = self.store.mark_appeal_task_converted(segs[2], task_id, task_title, user)
      let obj : Map[String, Json] = Map([])
      obj["appeal"] = ap.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/analytics
    ("GET", 2, "analytics") => {
      drain_body(body_reader)
      let period = query.get("period").unwrap_or("2026-12")
      let payload = self.store.get_analytics_payload(period, user)
      @plugin_kit.send_json(conn, 200, payload)
    }

    // GET /api/audit-logs
    ("GET", 2, "audit-logs") => {
      drain_body(body_reader)
      if !user.can_view_team() {
        raise @plugin_kit.Forbidden("无权查看审计日志")
      }
      let et = query.get("entityType").unwrap_or("")
      let eid = query.get("entityId").unwrap_or("")
      let logs = self.store.list_audit_logs(entity_type=et, entity_id=eid)
      let obj : Map[String, Json] = Map([])
      obj["logs"] = Json::array(logs.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/uploads
    ("POST", 2, "uploads") => {
      let ct = header_content_type(headers)
      let raw_bytes = @plugin_kit.read_body_bytes(body_reader, 12 * 1024 * 1024)
      let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
      let mut file_part : @plugin_kit.MultipartPart? = None
      for p in parts {
        if p.filename is Some(_) && p.data.length() > 0 {
          file_part = Some(p)
          break
        }
      }
      let part = match file_part {
        Some(fp) => fp
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "请选择要上传的证据附件")
      }
      let orig_name = part.filename.unwrap_or("evidence.bin")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          part.content_type,
          part.data,
          allowed_exts=[".jpg", ".jpeg", ".png", ".webp", ".pdf", ".csv"],
          max_bytes=10 * 1024 * 1024,
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }
      let att_id = next_id("att")
      let rand = @plugin_kit.random_hex(6)
      let storage_name = "\{att_id}_\{rand}\{validated.ext}"
      let full_path = "\{self.config.uploads_dir}/\{storage_name}"
      @fs.write_file(full_path, part.data) catch {
        e => raise @plugin_kit.Internal("保存附件失败: \{e}")
      }
      let rec = self.store.save_upload(
        att_id,
        validated.filename,
        validated.ext,
        validated.content_type,
        validated.size,
        is_image_upload(validated.ext, validated.content_type),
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
      if rec.uploaded_by != user.userid && !user.can_view_team() {
        raise @plugin_kit.Forbidden("无权下载他人上传的证据附件")
      }
      let full_path = "\{self.config.uploads_dir}/\{rec.storage_name}"
      let data = @fs.read_file(full_path).binary() catch {
        _ => raise @plugin_kit.NotFound("附件文件已丢失")
      }
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      let disp = if rec.is_image { "inline" } else { "attachment" }
      extra[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
        disp,
        rec.filename,
      )
      @plugin_kit.send_bytes(conn, 200, data, content_type=rec.mime, extra_headers=extra)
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
