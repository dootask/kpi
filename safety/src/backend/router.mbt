///|
/// Shared application state and HTTP router for the Safety Incident MoonBit Native server.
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
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  name : String,
) -> String {
  headers.get(@http.CaseInsensitiveString(name)).unwrap_or("")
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
  let is_safety_manager = u.is_admin ||
    self.config.admin_user_ids.contains(u.userid)
  let is_medical_hr = self.config.medical_hr_user_ids.contains(u.userid) ||
    (u.is_admin && self.config.medical_hr_user_ids.length() == 0)
  let is_investigator = is_safety_manager ||
    self.config.investigator_user_ids.contains(u.userid)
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
    is_safety_manager,
    is_medical_hr,
    is_investigator,
    token: u.token,
  }
}

///|
fn parse_int_query(query : Map[String, String], key : String, fallback : Int32) -> Int32 {
  match query.get(key) {
    Some(v) => @string.parse_int(v.trim().to_owned()) catch { _ => fallback }
    None => fallback
  }
}

///|
fn first_query(
  query : Map[String, String],
  keys : Array[String],
  fallback : String,
) -> String {
  for k in keys {
    match query.get(k) {
      Some(v) if v.trim().to_owned() != "" => return v.trim().to_owned()
      _ => ()
    }
  }
  fallback
}

///|
///|
fn normalize_route_path(raw_path : String) -> String {
  let rel = @plugin_kit.strip_app_prefix("/apps/safety", raw_path)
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
  let raw_method = match req.meth {
    @http.Get => "GET"
    @http.Head => "HEAD"
    @http.Post => "POST"
    @http.Put => "PUT"
    @http.Patch => "PATCH"
    @http.Delete => "DELETE"
    @http.Options => "OPTIONS"
    _ => "OTHER"
  }
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = normalize_route_path(raw_path)
  let segs = @plugin_kit.split_path_segments(path)

  // CORS preflight
  if raw_method == "OPTIONS" {
    drain_body(body_reader)
    @plugin_kit.send_text(conn, 204, "")
    return
  }

  // Health check (unauthenticated)
  if (raw_method == "GET" || raw_method == "HEAD") &&
    (path == "/health" || path == "/api/health") {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["service"] = Json::string("safety")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Short-link download (pre-authorized ephemeral token)
  if (raw_method == "GET" || raw_method == "HEAD") &&
    segs.length() == 3 &&
    segs[0] == "api" &&
    segs[1] == "dl" {
    drain_body(body_reader)
    self.downloads.serve(segs[2], conn, consume=false, is_head=raw_method == "HEAD")
    return
  }

  // Non-API routes -> static SPA with precompressed .br/.gz support
  if segs.length() == 0 || segs[0] != "api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/safety",
      raw_path,
      raw_method == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  // All /api/* endpoints require valid Bearer auth
  try {
    let user = self.authenticate_request(req.headers)
    self.route_api(raw_method, segs, query, req.headers, body_reader, conn, user)
  } catch {
    e => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(e))
    }
  }
}

///|
async fn AppState::route_api(
  self : AppState,
  meth : String,
  segs : Array[String],
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  user : AuthUser,
) -> Unit {
  let idem_key = header_val(headers, "idempotency-key").trim().to_owned()
  let endpoint_sig = "\{meth}:/" + segs.join("/")

  if (meth == "POST" || meth == "PATCH" || meth == "PUT") && idem_key != "" {
    match self.store.lookup_idempotency(idem_key, endpoint_sig) {
      Some((code, cached)) => {
        drain_body(body_reader)
        @plugin_kit.send_json(conn, code, cached)
        return
      }
      None => ()
    }
  }

  let seg1 = if segs.length() >= 2 { segs[1] } else { "" }

  match (meth, segs.length(), seg1) {
    // GET /api/me
    ("GET", 2, "me") => {
      drain_body(body_reader)
      let obj : Map[String, Json] = Map([])
      obj["userid"] = Json::number(user.userid.to_double())
      obj["nickname"] = Json::string(user.nickname)
      obj["email"] = Json::string(user.email)
      obj["avatar"] = Json::string(user.avatar)
      obj["isAdmin"] = Json::boolean(user.is_admin)
      obj["isSafetyManager"] = Json::boolean(user.is_safety_manager)
      obj["isMedicalHr"] = Json::boolean(user.is_medical_hr)
      obj["isInvestigator"] = Json::boolean(user.is_investigator)
      obj["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/unified-search?term=&limit=10&cursor=0 (Federated Search Protocol §1.5)
    ("GET", 2, "unified-search") => {
      drain_body(body_reader)
      let raw_term = first_query(query, ["term", "q"], "")
      let limit_raw = parse_int_query(query, "limit", 10)
      let limit = if limit_raw < 1 {
        1
      } else if limit_raw > 50 {
        50
      } else {
        limit_raw
      }
      let offset_raw = parse_int_query(query, "cursor", 0)
      let offset = if offset_raw < 0 { 0 } else { offset_raw }
      let lang_header = header_val(headers, "accept-language")
        .trim()
        .to_owned()
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let (entries, has_more) = if raw_term == "" {
        ([], false)
      } else {
        self.store.unified_search(raw_term, user, limit, offset, is_en)
      }

      let res : Map[String, Json] = Map([])
      res["entries"] = Json::array(entries)
      res["isPaginated"] = Json::boolean(has_more && entries.length() > 0)
      res["cursor"] = if has_more && entries.length() > 0 {
        Json::string((offset + entries.length()).to_string())
      } else {
        Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
    }

    // GET /api/dashboard
    ("GET", 2, "dashboard") => {
      drain_body(body_reader)
      let project_id = first_query(query, ["projectId", "project_id"], "")
      let date_from = first_query(query, ["dateFrom", "date_from"], "")
      let date_to = first_query(query, ["dateTo", "date_to"], "")
      let dash = self.store.get_dashboard(project_id, date_from, date_to)
      @plugin_kit.send_json(conn, 200, dash)
    }

    // GET /api/metrics
    ("GET", 2, "metrics") => {
      drain_body(body_reader)
      let project_id = first_query(query, ["projectId", "project_id"], "")
      let crew_name = first_query(query, ["crewName", "crew_name"], "")
      let date_from = first_query(query, ["dateFrom", "date_from"], "")
      let date_to = first_query(query, ["dateTo", "date_to"], "")
      let m = self.store.get_metrics(project_id, crew_name, date_from, date_to)
      @plugin_kit.send_json(conn, 200, m)
    }

    // GET /api/projects
    ("GET", 2, "projects") => {
      drain_body(body_reader)
      let list = self.store.list_projects()
      let obj : Map[String, Json] = Map([])
      obj["projects"] = Json::array(list.map(fn(p) { p.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/projects
    ("POST", 2, "projects") => {
      let body = read_optional_json_object(body_reader)
      let proj = self.store.create_project(body, user)
      let obj : Map[String, Json] = Map([])
      obj["project"] = proj.to_json()
      let payload = Json::object(obj)
      self.store.save_idempotency(idem_key, endpoint_sig, 201, payload)
      @plugin_kit.send_json(conn, 201, payload)
    }

    // GET /api/workhours
    ("GET", 2, "workhours") => {
      drain_body(body_reader)
      let project_id = first_query(query, ["projectId", "project_id"], "")
      let list = self.store.list_workhours(project_id)
      let obj : Map[String, Json] = Map([])
      obj["records"] = Json::array(list.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/workhours
    ("POST", 2, "workhours") => {
      let body = read_optional_json_object(body_reader)
      let rec = self.store.create_workhour_record(body, user)
      let obj : Map[String, Json] = Map([])
      obj["record"] = rec.to_json()
      let payload = Json::object(obj)
      self.store.save_idempotency(idem_key, endpoint_sig, 201, payload)
      @plugin_kit.send_json(conn, 201, payload)
    }

    // GET /api/incidents (explicit filters ONLY — no global search: protocol)
    ("GET", 2, "incidents") => {
      drain_body(body_reader)
      let project_id = first_query(query, ["projectId", "project_id"], "")
      let severity = first_query(query, ["severity"], "all")
      let incident_type = first_query(query, ["incidentType", "incident_type", "type"], "all")
      let status = first_query(query, ["status"], "all")
      let date_from = first_query(query, ["dateFrom", "date_from"], "")
      let date_to = first_query(query, ["dateTo", "date_to"], "")
      let crew_name = first_query(query, ["crewName", "crew_name"], "")
      let page = parse_int_query(query, "page", 1)
      let page_size = parse_int_query(
        query,
        "pageSize",
        parse_int_query(query, "page_size", 20),
      )
      let (list, total) = self.store.list_incidents(
        project_id, severity, incident_type, status, date_from, date_to, crew_name,
        page, page_size,
      )
      let obj : Map[String, Json] = Map([])
      obj["incidents"] = Json::array(list.map(fn(i) { i.to_json() }))
      obj["total"] = Json::number(total.to_double())
      obj["page"] = Json::number(page.to_double())
      obj["pageSize"] = Json::number(page_size.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/incidents
    ("POST", 2, "incidents") => {
      let body = read_optional_json_object(body_reader)
      let (inc, deduped, auto_ctrl) = self.store.create_incident(body, user)
      if !deduped && is_emergency_severity(inc.severity) && inc.safety_manager_id > 0 {
        let q : Map[String, String] = Map([])
        q["incidentId"] = inc.id
        let link = build_open_safety_card(
          q,
          "立即查看并处置 \{inc.incident_no}",
          app_id=self.config.app_id,
        )
        let msg = "**【紧急安全事件】** \{inc.incident_no} · \{inc.title}\n地点：\{inc.location}\n已自动生成现场隔离任务，请立即介入处置。\n\{link}"
        let _ = self.notify_user_dedup(
          "emergency:\{inc.id}:\{inc.safety_manager_id}",
          inc.safety_manager_id,
          msg,
          operator_token=Some(user.token),
        )
      }
      self.refresh_all_user_badges()
      let obj : Map[String, Json] = Map([])
      obj["incident"] = inc.to_json()
      obj["deduplicated"] = Json::boolean(deduped)
      obj["autoIsolationControl"] = match auto_ctrl {
        Some(c) => c.to_json()
        None => Json::null()
      }
      let payload = Json::object(obj)
      let code = if deduped { 200 } else { 201 }
      self.store.save_idempotency(idem_key, endpoint_sig, code, payload)
      @plugin_kit.send_json(conn, code, payload)
    }

    // GET /api/incidents/:id
    ("GET", 3, "incidents") => {
      drain_body(body_reader)
      let detail = self.store.get_incident_detail(segs[2], user)
      @plugin_kit.send_json(conn, 200, detail)
    }

    // POST /api/incidents/:id/triage
    ("POST", 4, "incidents") if segs[3] == "triage" => {
      let body = read_optional_json_object(body_reader)
      let (inc, auto_ctrl) = self.store.triage_incident(segs[2], body, user)
      self.refresh_all_user_badges()
      let obj : Map[String, Json] = Map([])
      obj["incident"] = inc.to_json()
      obj["autoIsolationControl"] = match auto_ctrl {
        Some(c) => c.to_json()
        None => Json::null()
      }
      let payload = Json::object(obj)
      self.store.save_idempotency(idem_key, endpoint_sig, 200, payload)
      @plugin_kit.send_json(conn, 200, payload)
    }

    // POST /api/incidents/:id/controls
    ("POST", 4, "incidents") if segs[3] == "controls" => {
      let body = read_optional_json_object(body_reader)
      let ctrl = self.store.add_scene_control(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["control"] = ctrl.to_json()
      let payload = Json::object(obj)
      self.store.save_idempotency(idem_key, endpoint_sig, 201, payload)
      @plugin_kit.send_json(conn, 201, payload)
    }

    // PATCH /api/controls/:id
    ("PATCH", 3, "controls") => {
      let body = read_optional_json_object(body_reader)
      let ctrl = self.store.update_scene_control(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["control"] = ctrl.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/incidents/:id/people
    ("POST", 4, "incidents") if segs[3] == "people" => {
      let body = read_optional_json_object(body_reader)
      let person = self.store.add_incident_person(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["person"] = person.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/incidents/:id/people-acl
    ("GET", 4, "incidents") if segs[3] == "people-acl" => {
      drain_body(body_reader)
      let inc = self.store.require_incident_row(segs[2])
      if !user.is_safety_manager && !user.is_admin && !user.is_medical_hr {
        raise @plugin_kit.Forbidden("无权查看伤者隐私授权清单")
      }
      let list = self.store.list_people_acl(inc.id)
      let obj : Map[String, Json] = Map([])
      obj["acl"] = Json::array(list.map(fn(a) { a.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/incidents/:id/people-acl
    ("POST", 4, "incidents") if segs[3] == "people-acl" => {
      let body = read_optional_json_object(body_reader)
      let entry = self.store.grant_people_acl(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["acl"] = entry.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/incidents/:id/evidence (multipart or base64 JSON with magic-byte guard)
    ("POST", 4, "incidents") if segs[3] == "evidence" => {
      let ct = header_val(headers, "content-type")
      let mut title = ""
      let mut description = ""
      let mut evidence_type = "photo"
      let mut device_seq = ""
      let mut captured_at = ""
      let mut location_note = ""
      let mut raw_filename = "evidence.png"
      let mut raw_mime = "image/png"
      let mut file_bytes = Bytes::make(0, b'\x00')

      if ct.to_lower().contains("multipart/form-data") {
        let body_bytes = @plugin_kit.read_body_bytes(
          body_reader,
          @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        )
        let parts = @plugin_kit.parse_multipart(ct, body_bytes)
        for p in parts {
          match p.name {
            "title" => title = @utf8.decode(p.data) catch { _ => "" }
            "description" => description = @utf8.decode(p.data) catch { _ => "" }
            "evidenceType" | "evidence_type" =>
              evidence_type = @utf8.decode(p.data) catch { _ => "photo" }
            "deviceSeq" | "device_seq" =>
              device_seq = @utf8.decode(p.data) catch { _ => "" }
            "capturedAt" | "captured_at" =>
              captured_at = @utf8.decode(p.data) catch { _ => "" }
            "locationNote" | "location_note" =>
              location_note = @utf8.decode(p.data) catch { _ => "" }
            "file" => {
              raw_filename = p.filename.unwrap_or("evidence.png")
              raw_mime = p.content_type
              file_bytes = p.data
            }
            _ => ()
          }
        }
      } else {
        let body = read_optional_json_object(
          body_reader,
          max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        )
        title = json_str(body, "title", "")
        description = json_str(body, "description", "")
        evidence_type = json_str_any(body, ["evidenceType", "evidence_type"], "photo")
        device_seq = json_str_any(body, ["deviceSeq", "device_seq"], "")
        captured_at = json_str_any(body, ["capturedAt", "captured_at"], "")
        location_note = json_str_any(body, ["locationNote", "location_note"], "")
        raw_filename = json_str_any(body, ["fileName", "file_name"], "evidence.png")
        raw_mime = json_str_any(body, ["mimeType", "mime_type"], "image/png")
        let b64 = json_str_any(body, ["contentBase64", "dataBase64", "base64"], "").trim().to_owned()
        if b64 != "" {
          let stripped = match b64.find(",") {
            Some(idx) => b64[idx + 1:].to_owned()
            None => b64
          }
          file_bytes = match @plugin_kit.base64_decode(stripped) {
            Some(b) => b
            None => raise @plugin_kit.BadRequest("INVALID_BASE64", "附件 Base64 内容无效")
          }
        } else {
          file_bytes = make_seed_png(0)
        }
      }

      let validated = match
        @plugin_kit.validate_upload(
          raw_filename,
          raw_mime,
          file_bytes,
          allowed_exts=[".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".txt", ".csv"],
          max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        ) {
        Ok(v) => v
        Err(e) => raise e
      }

      let digest = @plugin_kit.sha256_hex(file_bytes)
      let rel_name = "\{next_id("evf")}\{validated.ext}"
      let full_path = "\{self.config.uploads_dir}/\{rel_name}"
      @fs.write_file(full_path, file_bytes) catch {
        _ => raise @plugin_kit.Internal("保存现场证据附件失败")
      }

      let (ev, deduped) = self.store.add_evidence(
        segs[2],
        evidence_type,
        title,
        description,
        validated.filename,
        validated.ext,
        validated.content_type,
        validated.size,
        rel_name,
        digest,
        device_seq,
        captured_at,
        location_note,
        user,
      )
      let obj : Map[String, Json] = Map([])
      obj["evidence"] = ev.to_json()
      obj["deduplicated"] = Json::boolean(deduped)
      @plugin_kit.send_json(conn, if deduped { 200 } else { 201 }, Json::object(obj))
    }

    // GET /api/evidence/:id/download (secondary auth check!)
    ("GET", 4, "evidence") if segs[3] == "download" => {
      drain_body(body_reader)
      let ev = match self.store.get_evidence_by_id(segs[2]) {
        Some(e) => e
        None => raise @plugin_kit.NotFound("证据附件不存在")
      }
      let _ = self.store.require_incident_row(ev.incident_id)
      let data = if ev.stored_path.has_prefix("seed:") {
        let variant = @string.parse_int(ev.stored_path[5:].to_owned()) catch { _ => 0 }
        make_seed_png(variant)
      } else {
        if !@plugin_kit.is_safe_relative_path(ev.stored_path) {
          raise @plugin_kit.Forbidden("非法附件路径")
        }
        let full_path = "\{self.config.uploads_dir}/\{ev.stored_path}"
        @fs.read_file(full_path).binary() catch {
          _ => raise @plugin_kit.NotFound("证据文件已丢失")
        }
      }
      let disp = if @plugin_kit.is_safe_inline_mime(ev.mime_type) {
        "inline"
      } else {
        "attachment"
      }
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
        disp,
        ev.file_name,
      )
      extra[@http.CaseInsensitiveString("cache-control")] = "private, max-age=300"
      @plugin_kit.send_bytes(
        conn,
        200,
        data,
        content_type=ev.mime_type,
        extra_headers=extra,
      )
    }

    // POST /api/evidence/:id/short-link (for host previewImage after auth check)
    ("POST", 4, "evidence") if segs[3] == "short-link" => {
      drain_body(body_reader)
      let ev = match self.store.get_evidence_by_id(segs[2]) {
        Some(e) => e
        None => raise @plugin_kit.NotFound("证据附件不存在")
      }
      let _ = self.store.require_incident_row(ev.incident_id)
      let token = if ev.stored_path.has_prefix("seed:") {
        let variant = @string.parse_int(ev.stored_path[5:].to_owned()) catch { _ => 0 }
        self.downloads.create_bytes(
          ev.file_name,
          make_seed_png(variant),
          mime=ev.mime_type,
          inline=true,
        )
      } else {
        if !@plugin_kit.is_safe_relative_path(ev.stored_path) {
          raise @plugin_kit.Forbidden("非法附件路径")
        }
        let full_path = "\{self.config.uploads_dir}/\{ev.stored_path}"
        self.downloads.create_file(
          ev.file_name,
          full_path,
          mime=ev.mime_type,
          inline=true,
        )
      }
      let obj : Map[String, Json] = Map([])
      obj["token"] = Json::string(token)
      obj["url"] = Json::string("/apps/safety/api/dl/\{token}")
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/incidents/:id/investigation
    ("POST", 4, "incidents") if segs[3] == "investigation" => {
      let body = read_optional_json_object(body_reader)
      let (inv, causes) = self.store.save_investigation(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["investigation"] = inv.to_json()
      obj["rootCauses"] = Json::array(causes.map(fn(c) { c.to_json() }))
      let payload = Json::object(obj)
      self.store.save_idempotency(idem_key, endpoint_sig, 200, payload)
      @plugin_kit.send_json(conn, 200, payload)
    }

    // POST /api/incidents/:id/actions
    ("POST", 4, "incidents") if segs[3] == "actions" => {
      let body = read_optional_json_object(body_reader)
      let act = self.store.add_corrective_action(segs[2], body, user)
      self.refresh_all_user_badges()
      let obj : Map[String, Json] = Map([])
      obj["action"] = act.to_json()
      let payload = Json::object(obj)
      self.store.save_idempotency(idem_key, endpoint_sig, 201, payload)
      @plugin_kit.send_json(conn, 201, payload)
    }

    // GET /api/actions
    ("GET", 2, "actions") => {
      drain_body(body_reader)
      let project_id = first_query(query, ["projectId", "project_id"], "")
      let status = first_query(query, ["status"], "all")
      let hierarchy = first_query(query, ["hierarchyType", "hierarchy_type"], "all")
      let list = self.store.list_all_actions(project_id, status, hierarchy)
      let obj : Map[String, Json] = Map([])
      obj["actions"] = Json::array(list.map(fn(a) { a.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/actions/:id/verify
    ("POST", 4, "actions") if segs[3] == "verify" => {
      let body = read_optional_json_object(body_reader)
      let (act, ver, inc) = self.store.verify_action(segs[2], body, user)
      self.refresh_all_user_badges()
      let obj : Map[String, Json] = Map([])
      obj["action"] = act.to_json()
      obj["verification"] = ver.to_json()
      obj["incident"] = inc.to_json()
      let payload = Json::object(obj)
      self.store.save_idempotency(idem_key, endpoint_sig, 200, payload)
      @plugin_kit.send_json(conn, 200, payload)
    }

    // POST /api/incidents/:id/close
    ("POST", 4, "incidents") if segs[3] == "close" => {
      let body = read_optional_json_object(body_reader)
      let inc = self.store.close_incident(segs[2], body, user)
      self.refresh_all_user_badges()
      let obj : Map[String, Json] = Map([])
      obj["incident"] = inc.to_json()
      let payload = Json::object(obj)
      self.store.save_idempotency(idem_key, endpoint_sig, 200, payload)
      @plugin_kit.send_json(conn, 200, payload)
    }

    // POST /api/incidents/:id/reopen
    ("POST", 4, "incidents") if segs[3] == "reopen" => {
      let body = read_optional_json_object(body_reader)
      let inc = self.store.reopen_incident(segs[2], body, user)
      self.refresh_all_user_badges()
      let obj : Map[String, Json] = Map([])
      obj["incident"] = inc.to_json()
      let payload = Json::object(obj)
      self.store.save_idempotency(idem_key, endpoint_sig, 200, payload)
      @plugin_kit.send_json(conn, 200, payload)
    }

    // POST /api/incidents/:id/addenda
    ("POST", 4, "incidents") if segs[3] == "addenda" => {
      let body = read_optional_json_object(body_reader)
      let add = self.store.add_incident_addendum(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["addendum"] = add.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/incidents/:id/regulatory-packets
    ("POST", 4, "incidents") if segs[3] == "regulatory-packets" => {
      let body = read_optional_json_object(body_reader)
      let pkt = self.store.create_regulatory_packet(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["packet"] = pkt.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/regulatory-packets
    ("GET", 2, "regulatory-packets") => {
      drain_body(body_reader)
      let incident_id = first_query(query, ["incidentId", "incident_id"], "")
      let list = self.store.list_regulatory_packets(incident_id)
      let obj : Map[String, Json] = Map([])
      obj["packets"] = Json::array(list.map(fn(p) { p.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/regulatory-packets/:id
    ("GET", 3, "regulatory-packets") => {
      drain_body(body_reader)
      match self.store.get_regulatory_packet(segs[2]) {
        Some(pkt) => {
          let obj : Map[String, Json] = Map([])
          obj["packet"] = pkt.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(obj))
        }
        None => raise @plugin_kit.NotFound("监管报送包不存在")
      }
    }

    // POST /api/offline/sync
    ("POST", 3, "offline") if segs[2] == "sync" => {
      let body = read_optional_json_object(body_reader)
      let res = self.store.sync_offline_events(body, user)
      self.refresh_all_user_badges()
      @plugin_kit.send_json(conn, 200, res)
    }

    // GET /api/export/incidents.csv
    ("GET", 3, "export") if segs[2] == "incidents.csv" => {
      drain_body(body_reader)
      let project_id = first_query(query, ["projectId", "project_id"], "")
      let severity = first_query(query, ["severity"], "all")
      let incident_type = first_query(query, ["incidentType", "incident_type"], "all")
      let status = first_query(query, ["status"], "all")
      let date_from = first_query(query, ["dateFrom", "date_from"], "")
      let date_to = first_query(query, ["dateTo", "date_to"], "")
      let crew_name = first_query(query, ["crewName", "crew_name"], "")
      let csv = self.store.export_incidents_csv(
        project_id, severity, incident_type, status, date_from, date_to, crew_name,
      )
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
        "attachment",
        "safety-incidents-anonymized.csv",
      )
      @plugin_kit.send_text(
        conn,
        200,
        csv,
        content_type="text/csv; charset=utf-8",
        extra_headers=extra,
      )
    }

    // POST /api/import/preview
    ("POST", 3, "import") if segs[2] == "preview" => {
      let body = read_optional_json_object(body_reader)
      let res = self.store.preview_or_commit_csv_import(body, user, false)
      @plugin_kit.send_json(conn, 200, res)
    }

    // POST /api/import/commit
    ("POST", 3, "import") if segs[2] == "commit" => {
      let body = read_optional_json_object(body_reader)
      let res = self.store.preview_or_commit_csv_import(body, user, true)
      self.refresh_all_user_badges()
      @plugin_kit.send_json(conn, 200, res)
    }

    // GET /api/host/departments
    ("GET", 3, "host") if segs[2] == "departments" => {
      drain_body(body_reader)
      let deps = self.fetch_host_departments(Some(user.token))
      let obj : Map[String, Json] = Map([])
      obj["departments"] = Json::array(deps.map(fn(d) { d.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    _ => {
      drain_body(body_reader)
      raise @plugin_kit.NotFound("接口不存在")
    }
  }
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  ) catch {
    _ => ()
  }
}
