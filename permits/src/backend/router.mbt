///|
/// Shared application state and HTTP router for Permit to Work MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_user_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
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
  let is_safety_officer = u.is_admin ||
    self.config.safety_officer_ids.contains(u.userid)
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
    is_safety_officer,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/permits/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/permits/api/") {
    return pathname[13:].to_owned()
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
pub async fn AppState::serve(
  self : AppState,
  server : @http.Server,
) -> Unit {
  server.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  ) catch {
    e => println("HTTP server stopped: \{e}")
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
  let api_path = normalize_api_pathname(raw_path)

  if api_path.has_prefix("/api/") || api_path == "/api" {
    self.handle_api(req.meth, api_path, query, req.headers, body_reader, conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // Static SPA serving (supports precompressed .br / .gz)
  drain_body(body_reader)
  let is_head = req.meth is @http.Head
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/permits",
    raw_path,
    is_head,
    req.headers,
    conn,
  )
}

///|
async fn AppState::handle_api(
  self : AppState,
  meth : @http.RequestMethod,
  api_path : String,
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(api_path)
  // segs[0] == "api"

  // Public health endpoint
  if segs.length() == 2 && segs[1] == "health" && meth is @http.Get {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["service"] = Json::string("permits")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Public QR code verification endpoint (desensitized)
  if segs.length() == 3 && segs[1] == "verify" && meth is @http.Get {
    drain_body(body_reader)
    let code = @plugin_kit.url_decode(segs[2])
    let res = self.store.verify_permit_by_code(code)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // All remaining API routes require valid Bearer token
  let user = self.authenticate_request(headers)
  let idem_header = header_val(headers, "idempotency-key").trim().to_owned()

  // GET /api/me
  if segs.length() == 2 && segs[1] == "me" && meth is @http.Get {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["userid"] = Json::number(user.userid.to_double())
    obj["nickname"] = Json::string(user.nickname)
    obj["email"] = Json::string(user.email)
    obj["avatar"] = Json::string(user.avatar)
    obj["isAdmin"] = Json::boolean(user.is_admin)
    obj["isSafetyOfficer"] = Json::boolean(user.is_safety_officer)
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/permit-types
  if segs.length() == 2 && segs[1] == "permit-types" && meth is @http.Get {
    drain_body(body_reader)
    let items = self.store.list_permit_types()
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(items.map(fn(t) { t.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/projects
  if segs.length() == 2 && segs[1] == "projects" && meth is @http.Get {
    drain_body(body_reader)
    let items = self.store.list_project_areas()
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(items.map(fn(p) { p.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/dashboard
  if segs.length() == 2 && segs[1] == "dashboard" && meth is @http.Get {
    drain_body(body_reader)
    let project = query.get("project").unwrap_or("")
    let area = query.get("area").unwrap_or("")
    let data = self.store.get_dashboard(project=project, area=area)
    @plugin_kit.send_json(conn, 200, data)
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (federated search protocol §1.5)
  if segs.length() == 2 && segs[1] == "unified-search" && meth is @http.Get {
    drain_body(body_reader)
    let raw_term = match query.get("term") {
      Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
      _ => query.get("q").unwrap_or("").trim().to_owned()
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
    let is_en = header_val(headers, "Accept-Language")
      .trim()
      .to_owned()
      .to_lower()
      .has_prefix("en")
    let res = self.store.unified_search(
      raw_term,
      user,
      limit=limit,
      cursor=offset,
      is_en=is_en,
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/offline/sync
  if segs.length() == 3 &&
    segs[1] == "offline" &&
    segs[2] == "sync" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let items = match body.get("items") {
      Some(Array(arr)) => arr
      _ => []
    }
    let res = self.store.sync_offline_queue(items, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/permits/export
  if segs.length() == 3 &&
    segs[1] == "permits" &&
    segs[2] == "export" &&
    meth is @http.Get {
    drain_body(body_reader)
    let csv = self.store.export_permits_csv(
      project=query.get("project").unwrap_or(""),
      area=query.get("area").unwrap_or(""),
      permit_type=query.get("type").unwrap_or(""),
      status=query.get("status").unwrap_or(""),
      from=query.get("from").unwrap_or(""),
      to=query.get("to").unwrap_or(""),
      desensitize=query.get("desensitize").unwrap_or("") == "true" ||
        !(user.is_admin || user.is_safety_officer),
    )
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      "permits_export.csv",
    )
    @plugin_kit.send_text(
      conn,
      200,
      csv,
      content_type="text/csv; charset=utf-8",
      extra_headers=extra,
    )
    return
  }

  // POST /api/permits/import-csv
  if segs.length() == 3 &&
    segs[1] == "permits" &&
    segs[2] == "import-csv" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let csv_raw = json_str(body, "csv", "")
    let dry_run = json_bool(body, "dryRun", true)
    let res = self.store.import_permits_csv(csv_raw, dry_run, user)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/permits (explicit filters only; no global search protocol)
  if segs.length() == 2 && segs[1] == "permits" && meth is @http.Get {
    drain_body(body_reader)
    let project = query.get("project").unwrap_or("")
    let area = query.get("area").unwrap_or("")
    let permit_type = query.get("type").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let from = query.get("from").unwrap_or("")
    let to = query.get("to").unwrap_or("")
    let include_history = query.get("includeHistory").unwrap_or("") == "true"
    let page_raw = @string.parse_int(query.get("page").unwrap_or("1")) catch {
      _ => 1
    }
    let page = if page_raw < 1 { 1 } else { page_raw }
    let ps_raw = @string.parse_int(query.get("pageSize").unwrap_or("50")) catch {
      _ => 50
    }
    let page_size = if ps_raw < 1 {
      20
    } else if ps_raw > 100 {
      100
    } else {
      ps_raw
    }
    let all = self.store.list_permits(
      project=project,
      area=area,
      permit_type=permit_type,
      status=status,
      from=from,
      to=to,
      include_history=include_history,
    )
    let total = all.length()
    let start_idx = (page - 1) * page_size
    let mask = !(user.is_admin || user.is_safety_officer)
    let paged : Array[Json] = []
    for i in start_idx..<total {
      if paged.length() >= page_size {
        break
      }
      paged.push(all[i].to_json(mask_sensitive=mask))
    }
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(paged)
    obj["total"] = Json::number(total.to_double())
    obj["page"] = Json::number(page.to_double())
    obj["pageSize"] = Json::number(page_size.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/permits
  if segs.length() == 2 && segs[1] == "permits" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let idem_key = if idem_header != "" {
      idem_header
    } else {
      json_str(body, "idempotencyKey", "").trim().to_owned()
    }
    if self.store.get_idempotency(idem_key) is Some((st, cached_body)) {
      @plugin_kit.send_text(
        conn,
        st,
        cached_body,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let detail = self.store.create_permit(body, user)
    let resp_json = detail.to_json()
    self.store.save_idempotency(
      idem_key,
      "POST",
      api_path,
      201,
      resp_json.stringify(),
    )
    @plugin_kit.send_json(conn, 201, resp_json)
    return
  }

  // GET /api/attachments/{id}/download (secondary auth check!)
  if segs.length() == 4 &&
    segs[1] == "attachments" &&
    segs[3] == "download" &&
    meth is @http.Get {
    drain_body(body_reader)
    let att_id = segs[2]
    let (att, stored_path) = self.store.get_attachment_file(att_id)
    // Secondary verification: ensure permit exists and user is authenticated
    let _ = self.store.get_permit(att.permit_id)
    let bytes = @fs.read_file(stored_path).binary() catch {
      _ => raise @plugin_kit.NotFound("附件文件不存在或已归档清理")
    }
    let disp_type = if @plugin_kit.is_safe_inline_mime(att.mime_type) {
      "inline"
    } else {
      "attachment"
    }
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      disp_type,
      att.filename,
    )
    extra[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
    @plugin_kit.send_bytes(
      conn,
      200,
      bytes,
      content_type=att.mime_type,
      extra_headers=extra,
    )
    return
  }

  // /api/permits/{id} and sub-actions
  if segs.length() >= 3 && segs[1] == "permits" {
    let pid = @plugin_kit.url_decode(segs[2])
    let mask = !(user.is_admin || user.is_safety_officer)

    if segs.length() == 3 && meth is @http.Get {
      drain_body(body_reader)
      let detail = self.store.get_permit_detail(pid)
      @plugin_kit.send_json(conn, 200, detail.to_json(mask_sensitive=mask))
      return
    }

    if segs.length() == 3 && meth is @http.Patch {
      let body = read_optional_json_object(body_reader)
      let detail = self.store.update_permit_draft(pid, body, user)
      @plugin_kit.send_json(conn, 200, detail.to_json(mask_sensitive=mask))
      return
    }

    if segs.length() == 4 {
      let action = segs[3]
      if action == "audit-pack" && meth is @http.Get {
        drain_body(body_reader)
        let detail = self.store.get_permit_detail(pid)
        let pack : Map[String, Json] = Map([])
        pack["exportedAt"] = Json::string(@plugin_kit.now_iso())
        pack["exportedBy"] = Json::string(user.nickname)
        pack["schemaVersion"] = Json::string("ptw-audit-pack-v1")
        pack["data"] = detail.to_json(mask_sensitive=mask)
        @plugin_kit.send_json(conn, 200, Json::object(pack))
        return
      }

      if action == "attachments" && meth is @http.Post {
        let content_type = header_val(headers, "content-type")
        let raw_bytes = @plugin_kit.read_body_bytes(
          body_reader,
          @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        )
        let parts = @plugin_kit.parse_multipart(content_type, raw_bytes)
        let mut category = "isolation_photo"
        let mut file_part : @plugin_kit.MultipartPart? = None
        for p in parts {
          if p.name == "category" {
            let v = @utf8.decode(p.data) catch { _ => "" }
            if v.trim().to_owned() != "" {
              category = v.trim().to_owned()
            }
          } else if p.filename is Some(_) {
            file_part = Some(p)
          }
        }
        let fp = match file_part {
          Some(f) => f
          None => raise @plugin_kit.BadRequest("MISSING_FILE", "请上传附件文件")
        }
        let orig_name = fp.filename.unwrap_or("attachment.bin")
        let validated = match
          @plugin_kit.validate_upload(
            orig_name,
            fp.content_type,
            fp.data,
            allowed_exts=["png", "jpg", "jpeg", "webp", "pdf", "txt", "csv"],
          ) {
          Ok(v) => v
          Err(err) => raise err
        }
        let sha = @plugin_kit.sha256_hex(fp.data)
        let fid = next_id("file")
        let safe_stored = "\{self.config.uploads_dir}/\{fid}.\{validated.ext}"
        @fs.write_file(safe_stored, fp.data) catch {
          e =>
            raise @plugin_kit.Internal("Failed to store attachment: \{e}")
        }
        let att = self.store.save_attachment(
          pid,
          category,
          validated.filename,
          safe_stored,
          validated.content_type,
          validated.size,
          sha,
          user,
        )
        @plugin_kit.send_json(conn, 201, att.to_json())
        return
      }

      if meth is @http.Post {
        let body = read_optional_json_object(body_reader)
        let idem_key = if idem_header != "" {
          idem_header
        } else {
          json_str(body, "idempotencyKey", "").trim().to_owned()
        }
        if idem_key != "" &&
          (action == "issue" || action == "extend" || action == "close") {
          if self.store.get_idempotency(idem_key) is Some((st, cached_body)) {
            @plugin_kit.send_text(
              conn,
              st,
              cached_body,
              content_type="application/json; charset=utf-8",
            )
            return
          }
        }
        let (status_code, detail) = match action {
          "submit" => (200, self.store.submit_permit(pid, user))
          "risk-review" => (200, self.store.risk_review_permit(pid, body, user))
          "isolations" => (200, self.store.upsert_isolation(pid, body, user))
          "gas-tests" => (201, self.store.record_gas_test(pid, body, user))
          "sign" => (200, self.store.sign_permit(pid, body, user))
          "issue" =>
            (
              200,
              self.store.issue_permit(
                pid,
                body,
                user,
                idempotency_key=idem_key,
              ),
            )
          "activate" => (200, self.store.activate_permit(pid, body, user))
          "suspend" => (200, self.store.suspend_permit(pid, body, user))
          "resume" => (200, self.store.resume_permit(pid, body, user))
          "extend" => (201, self.store.extend_permit(pid, body, user))
          "handover" => (200, self.store.handover_permit(pid, body, user))
          "close" => (200, self.store.close_permit(pid, body, user))
          "revoke" => (200, self.store.revoke_permit(pid, body, user))
          _ => raise @plugin_kit.NotFound("未知的作业许可操作: \{action}")
        }
        let resp_json = detail.to_json(mask_sensitive=mask)
        if idem_key != "" &&
          (action == "issue" || action == "extend" || action == "close") {
          self.store.save_idempotency(
            idem_key,
            "POST",
            api_path,
            status_code,
            resp_json.stringify(),
          )
        }
        @plugin_kit.send_json(conn, status_code, resp_json)
        return
      }
    }
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("未找到对应的 API 路由")
}
