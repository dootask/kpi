///|
/// Shared application state and HTTP router for the Site Log MoonBit Native server.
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
  let is_supervisor = u.is_admin ||
    self.config.supervisor_user_ids.contains(u.userid)
  let can_weather_stop = u.is_admin ||
    self.config.weather_stop_user_ids.contains(u.userid)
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
    can_weather_stop,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/site-log/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/site-log/api/") {
    return pathname[14:].to_owned()
  }
  pathname
}

///|
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  name : String,
) -> String {
  headers.get(@http.CaseInsensitiveString(name)).unwrap_or("")
}

///|
fn log_status_counts(logs : Array[DailyLog]) -> Json {
  let mut draft = 0
  let mut submitted = 0
  let mut reviewed = 0
  let mut locked = 0
  let mut returned = 0
  for l in logs {
    match l.status {
      "draft" => draft = draft + 1
      "submitted" => submitted = submitted + 1
      "reviewed" => reviewed = reviewed + 1
      "locked" => locked = locked + 1
      "returned" => returned = returned + 1
      _ => ()
    }
  }
  let obj : Map[String, Json] = Map([])
  obj["all"] = Json::number(logs.length().to_double())
  obj["draft"] = Json::number(draft.to_double())
  obj["submitted"] = Json::number(submitted.to_double())
  obj["reviewed"] = Json::number(reviewed.to_double())
  obj["locked"] = Json::number(locked.to_double())
  obj["returned"] = Json::number(returned.to_double())
  Json::object(obj)
}

///|
fn multipart_field_str(
  parts : Array[@plugin_kit.MultipartPart],
  name : String,
  def : String,
) -> String {
  for p in parts {
    if p.name == name && p.filename is None {
      let s = @utf8.decode(p.data) catch { _ => def }
      return s.trim().to_owned()
    }
  }
  def
}

///|
fn multipart_field_double(
  parts : Array[@plugin_kit.MultipartPart],
  name : String,
  def : Double,
) -> Double {
  let s = multipart_field_str(parts, name, "")
  if s == "" {
    return def
  }
  @string.parse_double(s) catch {
    _ => def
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
  let pathname = normalize_api_pathname(raw_path)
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

  // CORS preflight
  if method_str == "OPTIONS" {
    drain_body(body_reader)
    @plugin_kit.send_bytes(conn, 204, b"")
    return
  }

  // Public health check
  if (method_str == "GET" || method_str == "HEAD") && pathname == "/api/health" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("site-log")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Ephemeral short-link download (/api/dl/:token) issued only after auth + scope check
  if (method_str == "GET" || method_str == "HEAD") &&
    pathname.has_prefix("/api/dl/") {
    drain_body(body_reader)
    let token = pathname[8:].to_owned()
    self.downloads.serve(
      token,
      conn,
      consume=false,
      is_head=method_str == "HEAD",
    )
    return
  }

  // Static SPA fallback for non-API paths
  if !pathname.has_prefix("/api") {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/site-log",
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
    self.dispatch_api(
      method_str,
      pathname,
      query,
      req.headers,
      body_reader,
      conn,
      user,
    )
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
  pathname : String,
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  user : AuthUser,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(pathname)
  if segs.length() < 2 || segs[0] != "api" {
    drain_body(body_reader)
    raise @plugin_kit.NotFound("接口不存在")
  }

  match (method_str, segs.length(), segs[1]) {
    // GET /api/me
    ("GET", 2, "me") => {
      drain_body(body_reader)
      let kpi = self.store.get_dashboard_kpi("", "", "")
      let obj : Map[String, Json] = Map([])
      obj["userid"] = Json::number(user.userid.to_double())
      obj["nickname"] = Json::string(user.nickname)
      obj["email"] = Json::string(user.email)
      obj["avatar"] = Json::string(user.avatar)
      obj["isAdmin"] = Json::boolean(user.is_admin)
      obj["isSupervisor"] = Json::boolean(user.is_supervisor)
      obj["canWeatherStop"] = Json::boolean(user.can_weather_stop)
      obj["version"] = Json::string(self.config.version)
      obj["badgeCount"] = Json::number(
        (kpi.submitted_logs + kpi.open_obstacles).to_double(),
      )
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/dashboard
    ("GET", 2, "dashboard") => {
      drain_body(body_reader)
      let project_id = query.get("projectId").unwrap_or("")
      let date_from = query.get("dateFrom").unwrap_or("")
      let date_to = query.get("dateTo").unwrap_or("")
      let kpi = self.store.get_dashboard_kpi(project_id, date_from, date_to)
      let obj : Map[String, Json] = Map([])
      obj["kpi"] = kpi.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/projects
    ("GET", 2, "projects") => {
      drain_body(body_reader)
      let status = query.get("status").unwrap_or("all")
      let projects = self.store.list_projects(user, status)
      let obj : Map[String, Json] = Map([])
      obj["projects"] = Json::array(projects.map(fn(p) { p.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/projects
    ("POST", 2, "projects") => {
      let body = read_optional_json_object(body_reader)
      let proj = self.store.create_project(body, user)
      let obj : Map[String, Json] = Map([])
      obj["project"] = proj.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/projects/:id/areas
    ("POST", 4, "projects") if segs[3] == "areas" => {
      let body = read_optional_json_object(body_reader)
      let area = self.store.add_area(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["area"] = area.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/daily-logs (explicit filters only; NO global search: protocol)
    ("GET", 2, "daily-logs") => {
      drain_body(body_reader)
      let project_id = query.get("projectId").unwrap_or("")
      let area_id = query.get("areaId").unwrap_or("")
      let date_from = query.get("dateFrom").unwrap_or("")
      let date_to = query.get("dateTo").unwrap_or("")
      let status = query.get("status").unwrap_or("all")
      let page = {
        let p = @string.parse_int(query.get("page").unwrap_or("1")) catch {
          _ => 1
        }
        if p < 1 { 1 } else { p }
      }
      let page_size = {
        let ps = @string.parse_int(query.get("pageSize").unwrap_or("50")) catch {
          _ => 50
        }
        if ps < 1 { 20 } else if ps > 200 { 200 } else { ps }
      }

      let all_for_counts = self.store.list_daily_logs(
        user, project_id, area_id, date_from, date_to, "all",
      )
      let filtered = if status == "" || status == "all" {
        all_for_counts
      } else {
        all_for_counts.filter(fn(l) { l.status == status })
      }
      let total = filtered.length()
      let start = (page - 1) * page_size
      let paged : Array[DailyLog] = []
      let mut idx = start
      while idx < total && paged.length() < page_size {
        paged.push(filtered[idx])
        idx = idx + 1
      }

      let obj : Map[String, Json] = Map([])
      obj["logs"] = Json::array(paged.map(fn(l) { l.to_json() }))
      obj["total"] = Json::number(total.to_double())
      obj["page"] = Json::number(page.to_double())
      obj["pageSize"] = Json::number(page_size.to_double())
      obj["counts"] = log_status_counts(all_for_counts)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/daily-logs (supports Idempotency-Key & collaborative draft merge)
    ("POST", 2, "daily-logs") => {
      let idem_key = header_val(headers, "idempotency-key").trim().to_owned()
      if idem_key != "" {
        if self.store.get_idempotency(idem_key) is Some((code, cached)) {
          drain_body(body_reader)
          let parsed = @json.parse(cached) catch { _ => Json::null() }
          @plugin_kit.send_json(conn, code, parsed)
          return
        }
      }
      let body = read_optional_json_object(body_reader)
      let (log, merged) = self.store.create_or_merge_daily_log(body, user)
      let obj : Map[String, Json] = Map([])
      obj["log"] = log.to_json()
      obj["merged"] = Json::boolean(merged)
      let resp = Json::object(obj)
      let status_code = if merged { 200 } else { 201 }
      if idem_key != "" {
        self.store.save_idempotency(
          idem_key,
          "POST /api/daily-logs",
          status_code,
          resp.stringify(),
        )
      }
      @plugin_kit.send_json(conn, status_code, resp)
    }

    // GET /api/daily-logs/export
    ("GET", 3, "daily-logs") if segs[2] == "export" => {
      drain_body(body_reader)
      let project_id = query.get("projectId").unwrap_or("")
      let date_from = query.get("dateFrom").unwrap_or("")
      let date_to = query.get("dateTo").unwrap_or("")
      let status = query.get("status").unwrap_or("all")
      let desensitize = query.get("desensitize").unwrap_or("0") == "1"
      let csv = self.store.export_logs_csv(
        user, project_id, date_from, date_to, status, desensitize,
      )
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      let fname = if desensitize {
        "site-logs-desensitized.csv"
      } else {
        "site-logs.csv"
      }
      extra[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
        "attachment",
        fname,
      )
      @plugin_kit.send_text(
        conn,
        200,
        csv,
        content_type="text/csv; charset=utf-8",
        extra_headers=extra,
      )
    }

    // POST /api/daily-logs/import-csv
    ("POST", 3, "daily-logs") if segs[2] == "import-csv" => {
      let body = read_optional_json_object(body_reader)
      let res = self.store.import_csv_logs(body, user)
      @plugin_kit.send_json(conn, 200, res)
    }

    // GET /api/daily-logs/:id
    ("GET", 3, "daily-logs") => {
      drain_body(body_reader)
      let detail = self.store.get_daily_log_detail(segs[2], user)
      @plugin_kit.send_json(conn, 200, detail.to_json())
    }

    // PATCH /api/daily-logs/:id
    ("PATCH", 3, "daily-logs") => {
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_daily_log(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["log"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/daily-logs/:id/crew
    ("POST", 4, "daily-logs") if segs[3] == "crew" => {
      let body = read_optional_json_object(body_reader)
      let entry = self.store.add_crew_entry(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["entry"] = entry.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/daily-logs/:id/equipment
    ("POST", 4, "daily-logs") if segs[3] == "equipment" => {
      let body = read_optional_json_object(body_reader)
      let entry = self.store.add_equipment_entry(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["entry"] = entry.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/daily-logs/:id/materials
    ("POST", 4, "daily-logs") if segs[3] == "materials" => {
      let body = read_optional_json_object(body_reader)
      let entry = self.store.add_material_delivery(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["entry"] = entry.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/daily-logs/:id/progress
    ("POST", 4, "daily-logs") if segs[3] == "progress" => {
      let body = read_optional_json_object(body_reader)
      let entry = self.store.add_progress_entry(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["entry"] = entry.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/daily-logs/:id/observations
    ("POST", 4, "daily-logs") if segs[3] == "observations" => {
      let body = read_optional_json_object(body_reader)
      let entry = self.store.add_observation(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["entry"] = entry.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/daily-logs/:id/obstacles
    ("POST", 4, "daily-logs") if segs[3] == "obstacles" => {
      let body = read_optional_json_object(body_reader)
      let entry = self.store.add_obstacle(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["obstacle"] = entry.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/daily-logs/:id/photos (multipart OR JSON base64)
    ("POST", 4, "daily-logs") if segs[3] == "photos" => {
      let log_id = segs[2]
      let ct = header_val(headers, "content-type")
      if ct.to_lower().has_prefix("multipart/") {
        let raw_bytes = @plugin_kit.read_body_bytes(
          body_reader,
          12 * 1024 * 1024,
        )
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
          None => raise @plugin_kit.BadRequest("MISSING_FILE", "请选择要上传的现场照片")
        }
        let orig_name = part.filename.unwrap_or("photo.png")
        let validated = match
          @plugin_kit.validate_upload(
            orig_name,
            part.content_type,
            part.data,
            allowed_exts=[".jpg", ".jpeg", ".png", ".webp"],
            max_bytes=10 * 1024 * 1024,
          ) {
          Ok(v) => v
          Err(fail) => raise fail
        }
        let digest = @plugin_kit.sha256_hex(part.data)
        let device_id = multipart_field_str(parts, "deviceId", "web-client")
        let device_seq = multipart_field_str(parts, "deviceSeq", "")
        let area_id = multipart_field_str(parts, "areaId", "")
        let area_name = multipart_field_str(parts, "areaName", "")
        let caption = multipart_field_str(parts, "caption", validated.filename)
        let category = multipart_field_str(parts, "category", "progress")
        let captured_at = multipart_field_str(parts, "capturedAt", "")
        let geo_lat = multipart_field_double(parts, "geoLat", 0.0)
        let geo_lng = multipart_field_double(parts, "geoLng", 0.0)
        let geo_acc = multipart_field_double(parts, "geoAccuracyM", 0.0)

        // Check deviceSeq dedup BEFORE writing file to disk
        if self.store.find_photo_by_device_seq(log_id, device_id, device_seq)
          is Some(existing) {
          let obj : Map[String, Json] = Map([])
          obj["photo"] = existing.to_json()
          obj["deduplicated"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
          return
        }

        let rand = @plugin_kit.random_hex(6)
        let storage_name = "\{next_id("phf")}_\{rand}\{validated.ext}"
        let full_path = "\{self.config.uploads_dir}/\{storage_name}"
        @fs.write_file(full_path, part.data) catch {
          e => raise @plugin_kit.Internal("保存照片失败: \{e}")
        }
        let (photo, dedup) = self.store.record_photo(
          log_id,
          area_id,
          area_name,
          validated.filename,
          storage_name,
          validated.content_type,
          validated.size,
          digest,
          device_id,
          device_seq,
          captured_at,
          geo_lat,
          geo_lng,
          geo_acc,
          caption,
          category,
          user,
        )
        let obj : Map[String, Json] = Map([])
        obj["photo"] = photo.to_json()
        obj["deduplicated"] = Json::boolean(dedup)
        @plugin_kit.send_json(
          conn,
          if dedup { 200 } else { 201 },
          Json::object(obj),
        )
      } else {
        // JSON base64 upload path (convenient for offline queue & mobile capture)
        let body = read_optional_json_object(body_reader, max_bytes=12 * 1024 * 1024)
        let filename = json_str(body, "filename", "site_photo.png")
        let mime_raw = json_str(body, "mimeType", "image/png")
        let b64 = json_str(body, "dataBase64", "").trim().to_owned()
        let raw_bytes = match @plugin_kit.base64_decode(b64) {
          Some(b) if b.length() > 0 => b
          _ => raise @plugin_kit.BadRequest("INVALID_IMAGE_DATA", "图片内容无效")
        }
        let validated = match
          @plugin_kit.validate_upload(
            filename,
            mime_raw,
            raw_bytes,
            allowed_exts=[".jpg", ".jpeg", ".png", ".webp"],
            max_bytes=10 * 1024 * 1024,
          ) {
          Ok(v) => v
          Err(fail) => raise fail
        }
        let digest = @plugin_kit.sha256_hex(raw_bytes)
        let device_id = json_str(body, "deviceId", "web-client")
        let device_seq = json_str(body, "deviceSeq", "")
        if self.store.find_photo_by_device_seq(log_id, device_id, device_seq)
          is Some(existing) {
          let obj : Map[String, Json] = Map([])
          obj["photo"] = existing.to_json()
          obj["deduplicated"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(obj))
          return
        }
        let rand = @plugin_kit.random_hex(6)
        let storage_name = "\{next_id("phf")}_\{rand}\{validated.ext}"
        let full_path = "\{self.config.uploads_dir}/\{storage_name}"
        @fs.write_file(full_path, raw_bytes) catch {
          e => raise @plugin_kit.Internal("保存照片失败: \{e}")
        }
        let (photo, dedup) = self.store.record_photo(
          log_id,
          json_str(body, "areaId", ""),
          json_str(body, "areaName", ""),
          validated.filename,
          storage_name,
          validated.content_type,
          validated.size,
          digest,
          device_id,
          device_seq,
          json_str(body, "capturedAt", ""),
          json_double(body, "geoLat", 0.0),
          json_double(body, "geoLng", 0.0),
          json_double(body, "geoAccuracyM", 0.0),
          json_str(body, "caption", validated.filename),
          json_str(body, "category", "progress"),
          user,
        )
        let obj : Map[String, Json] = Map([])
        obj["photo"] = photo.to_json()
        obj["deduplicated"] = Json::boolean(dedup)
        @plugin_kit.send_json(
          conn,
          if dedup { 200 } else { 201 },
          Json::object(obj),
        )
      }
    }

    // PATCH /api/daily-logs/:id/photos/reorder
    ("PATCH", 5, "daily-logs") if segs[3] == "photos" && segs[4] == "reorder" => {
      let body = read_optional_json_object(body_reader)
      let photo_ids = json_str_array(body, "photoIds")
      self.store.reorder_photos(segs[2], photo_ids, user)
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/daily-logs/:id/weather-stop
    ("POST", 4, "daily-logs") if segs[3] == "weather-stop" => {
      let body = read_optional_json_object(body_reader)
      let updated = self.store.authorize_weather_stop(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["log"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/daily-logs/:id/submit
    ("POST", 4, "daily-logs") if segs[3] == "submit" => {
      let body = read_optional_json_object(body_reader)
      let comment = json_str(body, "comment", "")
      let updated = self.store.submit_daily_log(segs[2], comment, user)
      self.refresh_all_user_badges()
      let obj : Map[String, Json] = Map([])
      obj["log"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/daily-logs/:id/review
    ("POST", 4, "daily-logs") if segs[3] == "review" => {
      let body = read_optional_json_object(body_reader)
      let decision = json_str(body, "decision", "approve")
      let comment = json_str(body, "comment", "")
      let updated = self.store.review_daily_log(segs[2], decision, comment, user)
      self.refresh_all_user_badges()
      let obj : Map[String, Json] = Map([])
      obj["log"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/daily-logs/:id/lock
    ("POST", 4, "daily-logs") if segs[3] == "lock" => {
      let body = read_optional_json_object(body_reader)
      let comment = json_str(body, "comment", "")
      let updated = self.store.lock_daily_log(segs[2], comment, user)
      let obj : Map[String, Json] = Map([])
      obj["log"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/daily-logs/:id/amend
    ("POST", 4, "daily-logs") if segs[3] == "amend" => {
      let body = read_optional_json_object(body_reader)
      let rev = self.store.amend_daily_log(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["amendment"] = rev.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/obstacles
    ("GET", 2, "obstacles") => {
      drain_body(body_reader)
      let project_id = query.get("projectId").unwrap_or("")
      let status = query.get("status").unwrap_or("all")
      let severity = query.get("severity").unwrap_or("all")
      let list = self.store.list_obstacles(user, project_id, status, severity)
      let obj : Map[String, Json] = Map([])
      obj["obstacles"] = Json::array(list.map(fn(o) { o.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // PATCH /api/obstacles/:id
    ("PATCH", 3, "obstacles") => {
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_obstacle(segs[2], body, user)
      self.refresh_all_user_badges()
      let obj : Map[String, Json] = Map([])
      obj["obstacle"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/photos/:id/file (secondary authentication + project scope verification!)
    ("GET", 4, "photos") if segs[3] == "file" => {
      drain_body(body_reader)
      let photo = match self.store.get_photo_by_id(segs[2]) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("照片不存在")
      }
      // Secondary project scope authorization check
      let _ = self.store.require_log_access(photo.log_id, user)
      let data = if photo.stored_path.has_prefix("seed:") {
        let variant = @string.parse_int(photo.stored_path[5:].to_owned()) catch {
          _ => 0
        }
        make_seed_png(variant)
      } else {
        if !@plugin_kit.is_safe_relative_path(photo.stored_path) {
          raise @plugin_kit.Forbidden("非法附件路径")
        }
        let full_path = "\{self.config.uploads_dir}/\{photo.stored_path}"
        @fs.read_file(full_path).binary() catch {
          _ => raise @plugin_kit.NotFound("照片文件已丢失")
        }
      }
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
        "inline",
        photo.filename,
      )
      extra[@http.CaseInsensitiveString("cache-control")] = "private, max-age=300"
      @plugin_kit.send_bytes(
        conn,
        200,
        data,
        content_type=photo.mime_type,
        extra_headers=extra,
      )
    }

    // POST /api/photos/:id/short-link (for host previewImage after scope verification)
    ("POST", 4, "photos") if segs[3] == "short-link" => {
      drain_body(body_reader)
      let photo = match self.store.get_photo_by_id(segs[2]) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("照片不存在")
      }
      let _ = self.store.require_log_access(photo.log_id, user)
      let token = if photo.stored_path.has_prefix("seed:") {
        let variant = @string.parse_int(photo.stored_path[5:].to_owned()) catch {
          _ => 0
        }
        self.downloads.create_bytes(
          photo.filename,
          make_seed_png(variant),
          mime=photo.mime_type,
          inline=true,
        )
      } else {
        if !@plugin_kit.is_safe_relative_path(photo.stored_path) {
          raise @plugin_kit.Forbidden("非法附件路径")
        }
        let full_path = "\{self.config.uploads_dir}/\{photo.stored_path}"
        self.downloads.create_file(
          photo.filename,
          full_path,
          mime=photo.mime_type,
          inline=true,
        )
      }
      let obj : Map[String, Json] = Map([])
      obj["token"] = Json::string(token)
      obj["url"] = Json::string("/apps/site-log/api/dl/\{token}")
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated search protocol 1.5)
    ("GET", 2, "unified-search") => {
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
      let lang_header = header_val(headers, "accept-language").to_lower()
      let is_en = lang_header.has_prefix("en")

      let (entries, has_more, next_cursor) = if raw_term == "" {
        ([], false, None)
      } else {
        self.store.unified_search(user, raw_term, limit, offset, is_en)
      }
      let res : Map[String, Json] = Map([])
      res["entries"] = Json::array(entries)
      res["isPaginated"] = Json::boolean(has_more)
      res["cursor"] = match next_cursor {
        Some(c) => Json::string(c)
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
    }

    // GET /api/weekly-reports
    ("GET", 2, "weekly-reports") => {
      drain_body(body_reader)
      let project_id = query.get("projectId").unwrap_or("")
      let week_start = query.get("weekStart").unwrap_or("2026-04-24")
      let week_end = query.get("weekEnd").unwrap_or("2026-04-30")
      let report = self.store.get_weekly_report(
        user, project_id, week_start, week_end,
      )
      @plugin_kit.send_json(conn, 200, report)
    }

    // POST /api/offline/sync
    ("POST", 3, "offline") if segs[2] == "sync" => {
      let body = read_optional_json_object(body_reader)
      let res = self.store.sync_offline_events(body, user)
      @plugin_kit.send_json(conn, 200, res)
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
