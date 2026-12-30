///|
/// HTTP router, Bearer auth, role guards, idempotency replay middleware,
/// certificate upload/download security, QR label print & scan projection,
/// short-link CSV downloads, and precompressed static SPA server for Calibrate.

pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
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
  { config, store, auth, downloads, auth_hook: None }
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
fn contains_uid(list : Array[Int32], uid : Int32) -> Bool {
  for x in list {
    if x == uid {
      return true
    }
  }
  false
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
  let ctx = self.auth.authenticate(headers)
  let uid = ctx.userid
  let is_admin = ctx.is_admin || contains_uid(self.config.admin_user_ids, uid)
  let has_role_cfg = self.config.quality_user_ids.length() > 0 ||
    self.config.engineer_user_ids.length() > 0 ||
    self.config.operator_user_ids.length() > 0
  let is_quality = is_admin || contains_uid(self.config.quality_user_ids, uid)
  let is_engineer = is_admin ||
    contains_uid(self.config.engineer_user_ids, uid) ||
    !has_role_cfg
  let is_operator = is_admin ||
    is_quality ||
    is_engineer ||
    contains_uid(self.config.operator_user_ids, uid) ||
    !has_role_cfg
  {
    userid: uid,
    nickname: ctx.nickname,
    email: ctx.email,
    avatar: ctx.userimg,
    is_admin,
    is_quality,
    is_engineer,
    is_operator,
    token: ctx.token,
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
async fn read_body_raw_and_json(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 8 * 1024 * 1024,
) -> (Bytes, Map[String, Json]) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return (bytes, Map([]))
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为有效 JSON")
  }
  match parsed {
    Object(m) => (bytes, m)
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON 对象")
  }
}

///|
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  name : String,
) -> String {
  headers.get(@http.CaseInsensitiveString(name)).unwrap_or("").trim().to_owned()
}

///|
fn parse_points_array(body : Map[String, Json]) -> Array[PointInput] {
  let out : Array[PointInput] = []
  match body.get("points") {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Object(m) =>
            out.push({
              label: json_str(m, "label", ""),
              unit: json_str(m, "unit", ""),
              standard_value: json_str(m, "standardValue", ""),
              measured_value: json_str(m, "measuredValue", ""),
              tolerance_limit: json_str(m, "toleranceLimit", ""),
              conversion_unit: json_str(m, "conversionUnit", ""),
              conversion_factor: json_str(m, "conversionFactor", ""),
              rounding_mode: json_str(m, "roundingMode", "half_up"),
              uncertainty: json_str(m, "uncertainty", ""),
            })
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => {
      self.handle_connection(req, body_reader, conn)
    },
    allow_failure=true,
  ) catch {
    e => println("HTTP server stopped: \{e}")
  }
}

///|
async fn AppState::handle_connection(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let rel = @plugin_kit.strip_app_prefix("/apps/calibrate", raw_path)
  let path = if rel == "" { "/" } else { "/\{rel}" }
  let is_head = req.meth == @http.Head

  if path == "/api/health" || path == "/health" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["app"] = Json::string("calibrate")
    obj["version"] = Json::string(self.config.version)
    obj["db"] = Json::string("ok")
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Short-link download endpoint (time-limited token)
  if path.has_prefix("/api/downloads/") && (req.meth == @http.Get || is_head) {
    drain_body(body_reader)
    let tok = path[15:].to_owned()
    self.downloads.serve(tok, conn, consume=false, is_head~)
    return
  }

  if path.has_prefix("/api/") || path == "/api" {
    self.handle_api(req, path, query, body_reader, conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // Static SPA assets + index.html fallback with .br/.gz precompression
  drain_body(body_reader)
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/calibrate",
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
  path : String,
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit raise {
  let user = self.authenticate_request(req.headers)
  let segs = @plugin_kit.split_path_segments(path)
  let idem_key = header_val(req.headers, "idempotency-key")
  let meth_str = match req.meth {
    @http.Get => "GET"
    @http.Post => "POST"
    @http.Put => "PUT"
    @http.Delete => "DELETE"
    @http.Patch => "PATCH"
    @http.Head => "HEAD"
    _ => "OTHER"
  }

  let check_idem = fn(raw_bytes : Bytes) -> (Int32, String)? raise @plugin_kit.ApiFail {
    if idem_key == "" {
      return None
    }
    let hash = @plugin_kit.sha256_hex(raw_bytes)
    self.store.check_idempotency(idem_key, hash)
  }

  let send_idem_json = async fn(
    status : Int32,
    payload : Json,
    raw_bytes : Bytes,
  ) -> Unit raise {
    let text = payload.stringify()
    if idem_key != "" {
      let hash = @plugin_kit.sha256_hex(raw_bytes)
      self.store.save_idempotency(
        idem_key,
        meth_str,
        path,
        user.userid,
        hash,
        status,
        text,
      )
    }
    @plugin_kit.send_json(conn, status, payload)
  }

  // GET /api/me
  if req.meth == @http.Get && segs == ["api", "me"] {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["user"] = user.to_json()
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (federated search contract 1.5)
  if req.meth == @http.Get && segs == ["api", "unified-search"] {
    drain_body(body_reader)
    let term_param = query.get("term").unwrap_or("").trim().to_owned()
    let raw_term = if term_param != "" {
      term_param
    } else {
      query.get("q").unwrap_or("").trim().to_owned()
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
    let res = self.store.unified_search(raw_term, limit, offset, is_en)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/dashboard
  if req.meth == @http.Get && segs == ["api", "dashboard"] {
    drain_body(body_reader)
    let as_of = query.get("asOfDate").unwrap_or("")
    let dash = self.store.get_dashboard(as_of_ymd=as_of)
    @plugin_kit.send_json(conn, 200, dash)
    return
  }

  // POST /api/plans/scan-reminders
  if req.meth == @http.Post && segs == ["api", "plans", "scan-reminders"] {
    let (_, body) = read_body_raw_and_json(body_reader)
    let as_of = json_str(body, "asOfDate", "")
    let list = self.store.scan_reminders(as_of_ymd=as_of)
    let obj : Map[String, Json] = Map([])
    obj["reminders"] = Json::array(list.map(r => r.to_json()))
    obj["count"] = Json::number(list.length().to_double())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/instruments (explicit filters ONLY: code, type, location, department, status, dueBefore, dueAfter)
  if req.meth == @http.Get && segs == ["api", "instruments"] {
    drain_body(body_reader)
    let code = query.get("code").unwrap_or("")
    let itype = query.get("type").unwrap_or("")
    let location = query.get("location").unwrap_or("")
    let department = query.get("department").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let due_before = query.get("dueBefore").unwrap_or("")
    let due_after = query.get("dueAfter").unwrap_or("")
    let as_of = query.get("asOfDate").unwrap_or("")
    let page = @string.parse_int(query.get("page").unwrap_or("1")) catch { _ => 1 }
    let page_size = @string.parse_int(query.get("pageSize").unwrap_or("50")) catch { _ => 50 }
    let (items, total) = self.store.list_instruments(
      code~,
      instrument_type=itype,
      location~,
      department~,
      status~,
      due_before~,
      due_after~,
      page~,
      page_size~,
      as_of_ymd=as_of,
    )
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(items.map(i => i.to_json()))
    obj["total"] = Json::number(total.to_double())
    obj["page"] = Json::number(page.to_double())
    obj["pageSize"] = Json::number(page_size.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/instruments
  if req.meth == @http.Post && segs == ["api", "instruments"] {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限新增量检具台账")
    }
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, text)) => {
        @plugin_kit.send_text(conn, sc, text, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let inp : CreateInstrumentInput = {
      code: json_raw_str(body, "code", ""),
      name: json_str(body, "name", ""),
      instrument_type: json_str(body, "instrumentType", "caliper"),
      model: json_str(body, "model", ""),
      serial_no: json_str(body, "serialNo", ""),
      manufacturer: json_str(body, "manufacturer", ""),
      department: json_str(body, "department", ""),
      location: json_str(body, "location", ""),
      owner_userid: json_int(body, "ownerUserid", 0),
      owner_name: json_str(body, "ownerName", user.nickname),
      criticality: json_str(body, "criticality", "major"),
      calibration_mode: json_str(body, "calibrationMode", "external"),
      cycle_days: json_int(body, "cycleDays", 365),
      cycle_usage_limit: json_int(body, "cycleUsageLimit", 0),
      next_due_date: json_str(body, "nextDueDate", ""),
      range_display: json_str(body, "rangeDisplay", ""),
      unit: json_str(body, "unit", "mm"),
      resolution: json_str(body, "resolution", "0.01"),
      accuracy_class: json_str(body, "accuracyClass", "1级"),
      tolerance_plus: json_str(body, "tolerancePlus", "0.03"),
      tolerance_minus: json_str(body, "toleranceMinus", ""),
      rounding_mode: json_str(body, "roundingMode", "half_up"),
      conversion_unit: json_str(body, "conversionUnit", ""),
      conversion_factor: json_str(body, "conversionFactor", "1"),
      source_key: json_str(body, "sourceKey", ""),
    }
    let inst = self.store.create_instrument(inp, user)
    let obj : Map[String, Json] = Map([])
    obj["instrument"] = inst.to_json()
    send_idem_json(201, Json::object(obj), raw)
    return
  }

  // POST /api/instruments/import-preview
  if req.meth == @http.Post && segs == ["api", "instruments", "import-preview"] {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限导入量检具台账")
    }
    let (_, body) = read_body_raw_and_json(body_reader)
    let csv_text = json_raw_str(body, "csvText", "")
    let (preview, err_csv) = self.store.preview_csv_import(csv_text)
    let err_tok = self.downloads.create_bytes(
      "calibrate-import-errors.csv",
      @utf8.encode(err_csv),
      mime="text/csv; charset=utf-8",
      inline=false,
    )
    let out : Map[String, Json] = match preview {
      Object(m) => m
      _ => Map([])
    }
    out["errorCsvUrl"] = Json::string("/apps/calibrate/api/downloads/\{err_tok}")
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // POST /api/instruments/import-commit
  if req.meth == @http.Post && segs == ["api", "instruments", "import-commit"] {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限提交导入台账")
    }
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, text)) => {
        @plugin_kit.send_text(conn, sc, text, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let csv_text = json_raw_str(body, "csvText", "")
    let res = self.store.commit_csv_import(csv_text, user)
    send_idem_json(200, res, raw)
    return
  }

  // GET /api/instruments/{id}
  if req.meth == @http.Get && segs.length() == 3 && segs[0] == "api" && segs[1] == "instruments" {
    drain_body(body_reader)
    let inst = self.store.get_instrument(segs[2])
    let specs = self.store.get_instrument_specs(inst.id)
    let plans = self.store.get_instrument_plans(inst.id)
    let jobs = self.store.list_calibration_jobs(instrument_id=inst.id)
    let certs = self.store.get_instrument_certificates(inst.id)
    let usages = self.store.get_instrument_usage_logs(inst.id)
    let impacts = self.store.list_impact_assessments(instrument_id=inst.id)
    let changes = self.store.get_instrument_status_changes(inst.id)
    let obj : Map[String, Json] = Map([])
    obj["instrument"] = inst.to_json()
    obj["specs"] = Json::array(specs.map(s => s.to_json()))
    obj["plans"] = Json::array(plans.map(p => p.to_json()))
    obj["jobs"] = Json::array(jobs.map(j => j.to_json()))
    obj["certificates"] = Json::array(certs.map(c => c.to_json()))
    obj["usageLogs"] = Json::array(usages.map(u => u.to_json()))
    obj["impactAssessments"] = Json::array(impacts.map(a => a.to_json()))
    obj["statusChanges"] = Json::array(changes.map(sc => sc.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // PATCH /api/instruments/{id}
  if req.meth == @http.Patch && segs.length() == 3 && segs[0] == "api" && segs[1] == "instruments" {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限更新量检具台账或暂停计划")
    }
    let (_, body) = read_body_raw_and_json(body_reader)
    let loc = if body.contains("location") { Some(json_str(body, "location", "")) } else { None }
    let dept = if body.contains("department") { Some(json_str(body, "department", "")) } else { None }
    let owner = if body.contains("ownerName") { Some(json_str(body, "ownerName", "")) } else { None }
    let paused = if body.contains("paused") { Some(json_bool(body, "paused", false)) } else { None }
    let pr = if body.contains("pauseReason") { Some(json_str(body, "pauseReason", "")) } else { None }
    let sr = if body.contains("statusReason") { Some(json_str(body, "statusReason", "")) } else { None }
    let ver = json_int(body, "version", 0)
    let inst = self.store.update_instrument(segs[2], loc, dept, owner, paused, pr, sr, ver, user)
    let obj : Map[String, Json] = Map([])
    obj["instrument"] = inst.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/instruments/{id}/calibration-jobs
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "instruments" && segs[3] == "calibration-jobs" {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限创建校准任务")
    }
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, text)) => {
        @plugin_kit.send_text(conn, sc, text, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let job = self.store.create_calibration_job(
      segs[2],
      json_str(body, "mode", "external"),
      json_str(body, "labName", ""),
      json_str(body, "labContact", ""),
      json_str(body, "expectedReturnDate", ""),
      json_i64(body, "costCents", 0L),
      json_str(body, "costNote", ""),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["job"] = job.to_json()
    send_idem_json(201, Json::object(obj), raw)
    return
  }

  // POST /api/instruments/{id}/usage-check
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "instruments" && segs[3] == "usage-check" {
    if !user.can_log_usage() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限登记使用前确认")
    }
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, text)) => {
        @plugin_kit.send_text(conn, sc, text, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let log = self.store.usage_check_and_log(
      segs[2],
      json_str(body, "workOrderNo", ""),
      json_str(body, "productCode", ""),
      json_str(body, "lotNo", ""),
      json_str(body, "location", ""),
      json_str(body, "notes", ""),
      user,
      as_of_ymd=json_str(body, "asOfDate", ""),
    )
    let obj : Map[String, Json] = Map([])
    obj["allowed"] = Json::boolean(true)
    obj["usageLog"] = log.to_json()
    send_idem_json(201, Json::object(obj), raw)
    return
  }

  // POST /api/instruments/{id}/temp-release
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "instruments" && segs[3] == "temp-release" {
    let (_, body) = read_body_raw_and_json(body_reader)
    let inst = self.store.grant_temp_release(
      segs[2],
      json_str(body, "tempReleaseUntil", ""),
      json_str(body, "scopeLimit", ""),
      json_str(body, "reason", ""),
      user,
      as_of_ymd=json_str(body, "asOfDate", ""),
    )
    let obj : Map[String, Json] = Map([])
    obj["instrument"] = inst.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/instruments/{id}/retire (supports action: retire | restore)
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "instruments" && segs[3] == "retire" {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限停用或恢复设备")
    }
    let (_, body) = read_body_raw_and_json(body_reader)
    let inst = self.store.retire_or_restore_instrument(
      segs[2],
      json_str(body, "action", "retire"),
      json_str(body, "reason", ""),
      json_int(body, "version", 0),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["instrument"] = inst.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/calibration-jobs
  if req.meth == @http.Get && segs == ["api", "calibration-jobs"] {
    drain_body(body_reader)
    let list = self.store.list_calibration_jobs(
      instrument_id=query.get("instrumentId").unwrap_or(""),
      status=query.get("status").unwrap_or(""),
      mode=query.get("mode").unwrap_or(""),
    )
    let obj : Map[String, Json] = Map([])
    obj["jobs"] = Json::array(list.map(j => j.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/calibration-jobs/{id}
  if req.meth == @http.Get && segs.length() == 3 && segs[0] == "api" && segs[1] == "calibration-jobs" {
    drain_body(body_reader)
    let job = self.store.get_calibration_job(segs[2])
    let obj : Map[String, Json] = Map([])
    obj["job"] = job.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/calibration-jobs/{id}/send
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "calibration-jobs" && segs[3] == "send" {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限执行送检登记")
    }
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, text)) => {
        @plugin_kit.send_text(conn, sc, text, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let cost_opt = if body.contains("costCents") { Some(json_i64(body, "costCents", 0L)) } else { None }
    let job = self.store.send_calibration_job(
      segs[2],
      json_str(body, "labName", ""),
      json_str(body, "labContact", ""),
      json_str(body, "expectedReturnDate", ""),
      cost_opt,
      json_str(body, "costNote", ""),
      json_int(body, "version", 0),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["job"] = job.to_json()
    send_idem_json(200, Json::object(obj), raw)
    return
  }

  // POST /api/calibration-jobs/{id}/results
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "calibration-jobs" && segs[3] == "results" {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限录入校准数据")
    }
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, text)) => {
        @plugin_kit.send_text(conn, sc, text, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let pts = parse_points_array(body)
    let (job, ia_opt) = self.store.submit_calibration_results(
      segs[2],
      json_str(body, "certificateNo", ""),
      json_str(body, "calibrationDate", ""),
      json_str(body, "validUntil", ""),
      json_str(body, "uncertaintyDisplay", ""),
      json_str(body, "conclusion", "pass"),
      pts,
      json_int(body, "version", 0),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["job"] = job.to_json()
    match ia_opt {
      Some(ia) => obj["impactAssessment"] = ia.to_json()
      None => ()
    }
    send_idem_json(200, Json::object(obj), raw)
    return
  }

  // POST /api/calibration-jobs/{id}/review
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "calibration-jobs" && segs[3] == "review" {
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, text)) => {
        @plugin_kit.send_text(conn, sc, text, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let (job, ia_opt) = self.store.review_calibration_job(
      segs[2],
      json_str(body, "decision", ""),
      json_str(body, "comment", ""),
      json_int(body, "version", 0),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["job"] = job.to_json()
    match ia_opt {
      Some(ia) => obj["impactAssessment"] = ia.to_json()
      None => ()
    }
    send_idem_json(200, Json::object(obj), raw)
    return
  }

  // POST /api/calibration-jobs/{id}/certificate-file (multipart PDF/image with magic-byte + 20MB check)
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "calibration-jobs" && segs[3] == "certificate-file" {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限上传校准证书文件")
    }
    let ct = header_val(req.headers, "content-type")
    let raw = @plugin_kit.read_body_bytes(
      body_reader,
      @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES + 65536,
    )
    let parts = @plugin_kit.parse_multipart(ct, raw)
    let mut file_part : @plugin_kit.MultipartPart? = None
    for p in parts {
      if p.filename is Some(_) {
        file_part = Some(p)
        break
      }
    }
    match file_part {
      None => raise @plugin_kit.BadRequest("MISSING_FILE", "未找到上传证书文件字段")
      Some(fp) => {
        let fname = fp.filename.unwrap_or("certificate.pdf")
        let validated = match
          @plugin_kit.validate_upload(
            fname,
            fp.content_type,
            fp.data,
            allowed_exts=[".pdf", ".png", ".jpg", ".jpeg", ".webp"],
            max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
          ) {
          Ok(v) => v
          Err(fail) => raise fail
        }
        let hash = @plugin_kit.sha256_hex(fp.data)
        let fid = next_id("certfile")
        let full_path = "\{self.config.uploads_dir}/\{fid}\{validated.ext}"
        @fs.write_file(full_path, fp.data) catch {
          e => raise @plugin_kit.Internal("保存证书文件失败: \{@debug.to_string(e)}")
        }
        let cert = self.store.attach_certificate_file(
          segs[2],
          validated.filename,
          full_path,
          validated.content_type,
          validated.size,
          hash,
          user,
        )
        let obj : Map[String, Json] = Map([])
        obj["certificate"] = cert.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
        return
      }
    }
  }

  // GET /api/certificates/{id}/download (role & scope permission check — operator-only forbidden)
  if req.meth == @http.Get && segs.length() == 4 && segs[0] == "api" && segs[1] == "certificates" && segs[3] == "download" {
    drain_body(body_reader)
    if !user.can_manage_instruments() {
      raise @plugin_kit.Forbidden("无权限下载校准证书原件（仅管理员、质量负责人与计量工程师可下载）")
    }
    let cert = self.store.get_certificate_by_id(segs[2])
    if cert.file_path == "" {
      raise @plugin_kit.NotFound("该证书尚未上传电子原件")
    }
    let data = @fs.read_file(cert.file_path) catch {
      _ => raise @plugin_kit.NotFound("证书附件文件不存在")
    }
    let disp = if @plugin_kit.is_safe_inline_mime(cert.file_mime) { "inline" } else { "attachment" }
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
      disp,
      cert.file_name,
    )
    @plugin_kit.send_bytes(
      conn,
      200,
      data.binary(),
      content_type=cert.file_mime,
      extra_headers=hdrs,
    )
    return
  }

  // GET /api/impact-assessments
  if req.meth == @http.Get && segs == ["api", "impact-assessments"] {
    drain_body(body_reader)
    let list = self.store.list_impact_assessments(
      instrument_id=query.get("instrumentId").unwrap_or(""),
      status=query.get("status").unwrap_or(""),
    )
    let obj : Map[String, Json] = Map([])
    obj["assessments"] = Json::array(list.map(a => a.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/impact-assessments
  if req.meth == @http.Post && segs == ["api", "impact-assessments"] {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限创建影响评估单")
    }
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, text)) => {
        @plugin_kit.send_text(conn, sc, text, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let ia = self.store.create_impact_assessment(
      json_str(body, "instrumentId", ""),
      json_str(body, "jobId", ""),
      json_str(body, "severity", "high"),
      json_str(body, "recheckTaskSummary", ""),
      json_str(body, "initialFinding", ""),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["assessment"] = ia.to_json()
    send_idem_json(201, Json::object(obj), raw)
    return
  }

  // POST /api/impact-assessments/{id}/conclusions (append-only)
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "impact-assessments" && segs[3] == "conclusions" {
    if !user.can_manage_instruments() {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("无权限追加影响评估结论")
    }
    let (_, body) = read_body_raw_and_json(body_reader)
    let ia = self.store.append_impact_conclusion(
      segs[2],
      json_str(body, "conclusion", ""),
      json_str(body, "recheckResult", ""),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["assessment"] = ia.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/impact-assessments/{id}/approve
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "impact-assessments" && segs[3] == "approve" {
    let (_, body) = read_body_raw_and_json(body_reader)
    let ia = self.store.approve_impact_assessment(
      segs[2],
      json_str(body, "comment", ""),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["assessment"] = ia.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/reports/overdue
  if req.meth == @http.Get && segs == ["api", "reports", "overdue"] {
    drain_body(body_reader)
    let as_of = query.get("asOfDate").unwrap_or("")
    let year = query.get("year").unwrap_or("")
    let dept = query.get("department").unwrap_or("")
    let itype = query.get("type").unwrap_or("")
    let fmt = query.get("format").unwrap_or("json")
    let (report, csv_text) = self.store.get_overdue_report(
      as_of_ymd=as_of,
      year_filter=year,
      department=dept,
      instrument_type=itype,
    )
    let fname = "calibrate-audit-report-\{if year == "" { today_workspace_ymd()[:4].to_owned() } else { year }}.csv"
    let tok = self.downloads.create_bytes(
      fname,
      @utf8.encode(csv_text),
      mime="text/csv; charset=utf-8",
      inline=false,
    )
    if fmt == "csv" {
      let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
      hdrs[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
        "attachment",
        fname,
      )
      @plugin_kit.send_bytes(
        conn,
        200,
        @utf8.encode(csv_text),
        content_type="text/csv; charset=utf-8",
        extra_headers=hdrs,
      )
      return
    }
    let out : Map[String, Json] = match report {
      Object(m) => m
      _ => Map([])
    }
    out["csvDownloadUrl"] = Json::string("/apps/calibrate/api/downloads/\{tok}")
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // GET /api/labels/{id}/print
  if req.meth == @http.Get && segs.length() == 4 && segs[0] == "api" && segs[1] == "labels" && segs[3] == "print" {
    drain_body(body_reader)
    let (payload, html) = self.store.get_label_print(segs[2])
    if query.get("format").unwrap_or("json") == "html" {
      @plugin_kit.send_text(conn, 200, html, content_type="text/html; charset=utf-8")
      return
    }
    @plugin_kit.send_json(conn, 200, payload)
    return
  }

  // GET /api/labels/scan/{code} (strictly authorized scan-only field projection)
  if req.meth == @http.Get && segs.length() == 4 && segs[0] == "api" && segs[1] == "labels" && segs[2] == "scan" {
    drain_body(body_reader)
    let scan = self.store.get_label_scan_projection(
      @plugin_kit.url_decode(segs[3]),
      as_of_ymd=query.get("asOfDate").unwrap_or(""),
    )
    @plugin_kit.send_json(conn, 200, scan)
    return
  }

  // GET /api/outbox & POST /api/outbox/{id}/retry
  if req.meth == @http.Get && segs == ["api", "outbox"] {
    drain_body(body_reader)
    let list = self.store.list_outbox()
    let obj : Map[String, Json] = Map([])
    obj["events"] = Json::array(list.map(e => e.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "outbox" && segs[3] == "retry" {
    drain_body(body_reader)
    if !user.is_admin && !user.is_quality {
      raise @plugin_kit.Forbidden("仅管理员或质量负责人可重试 Outbox 事件")
    }
    let ev = self.store.retry_outbox_event(segs[2])
    let obj : Map[String, Json] = Map([])
    obj["event"] = ev.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/audit
  if req.meth == @http.Get && segs == ["api", "audit"] {
    drain_body(body_reader)
    let list = self.store.list_audit_logs()
    let obj : Map[String, Json] = Map([])
    obj["logs"] = Json::array(list.map(a => a.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口不存在: \{path}")
}

///|
fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim()
  if s.is_empty() {
    return default_val
  }
  let mut acc = 0
  for ch in s {
    let code = ch.to_int()
    if code < 48 || code > 57 {
      return default_val
    }
    acc = acc * 10 + (code - 48)
    if acc > 100000 {
      return 100000
    }
  }
  acc
}
