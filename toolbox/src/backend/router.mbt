///|
/// Shared application state and HTTP router for Toolbox MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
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
  { config, store, auth, auth_hook: None }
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
  max_bytes~ : Int32 = 1 * 1024 * 1024,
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
          Some(u) => return u
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
  {
    userid: u.userid,
    nickname: if u.nickname.trim().to_owned() == "" {
      "成员#\{u.userid}"
    } else {
      u.nickname
    },
    email: u.email,
    avatar: u.userimg,
    is_admin: u.is_admin,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/toolbox/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/toolbox/api/") {
    return pathname[13:].to_owned()
  }
  pathname
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_pathname)

  // Non-API routes -> static file server with zero-CPU .br/.gz negotiation & SPA fallback
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/toolbox",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/toolbox",
          raw_pathname,
          true,
          req.headers,
          conn,
        )
      _ =>
        send_err(conn, @plugin_kit.BadRequest("METHOD_NOT_ALLOWED", "不支持的请求方法"))
    }
    return
  }

  let sub = if api_path == "/api" { "" } else { api_path[5:].to_owned() }
  let segs = @plugin_kit.split_path_segments(sub)

  // ---- Public unauthenticated endpoints ----
  if req.meth == @http.Get && segs.length() == 1 && segs[0] == "health" {
    drain_body(body_reader)
    let mode = self.store.journal_mode() catch { _ => "unknown" }
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("toolbox")
    obj["version"] = Json::string(self.config.version)
    obj["runtime"] = Json::string("moonbit-native")
    obj["journalMode"] = Json::string(mode)
    obj["timestamp"] = Json::number(@plugin_kit.now_ms().to_double())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/public/snippets/:token
  if req.meth == @http.Get &&
    segs.length() == 3 &&
    segs[0] == "public" &&
    segs[1] == "snippets" {
    drain_body(body_reader)
    self.handle_public_snippet_get(segs[2], conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // POST /api/public/snippets/:token/reveal
  if req.meth == @http.Post &&
    segs.length() == 4 &&
    segs[0] == "public" &&
    segs[1] == "snippets" &&
    segs[3] == "reveal" {
    drain_body(body_reader)
    self.handle_public_snippet_reveal(segs[2], conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // ---- Authenticated API routes ----
  self.handle_auth_api(req, sub, segs, query, body_reader, conn) catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
async fn AppState::handle_public_snippet_get(
  self : AppState,
  token : String,
  conn : @http.ServerConnection,
) -> Unit {
  let rec = match self.store.get_public_snippet_by_token(token) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("片段不存在、未公开或已过期销毁")
  }
  let mut view_count = rec.view_count
  let include_content = !rec.burn_after_read
  if include_content {
    self.store.increment_snippet_view(rec.id)
    view_count = view_count + 1
  }
  let updated = { ..rec, view_count, }
  let resp : Map[String, Json] = Map([])
  resp["snippet"] = updated.to_detail_json(
    include_content~,
    is_public=true,
  )
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
  @plugin_kit.send_json(conn, 200, Json::object(resp), extra_headers=headers)
}

///|
async fn AppState::handle_public_snippet_reveal(
  self : AppState,
  token : String,
  conn : @http.ServerConnection,
) -> Unit {
  let rec = match self.store.get_public_snippet_by_token(token) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("片段不存在、未公开或已过期销毁")
  }
  if rec.burn_after_read {
    let deleted = self.store.delete_snippet(rec.id)
    if !deleted {
      raise @plugin_kit.NotFound("该阅后即焚片段已被阅读并销毁")
    }
  } else {
    self.store.increment_snippet_view(rec.id)
  }
  let updated = { ..rec, view_count: rec.view_count + 1 }
  let resp : Map[String, Json] = Map([])
  resp["snippet"] = updated.to_detail_json(
    include_content=true,
    is_public=true,
  )
  resp["burned"] = Json::boolean(rec.burn_after_read)
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
  @plugin_kit.send_json(conn, 200, Json::object(resp), extra_headers=headers)
}

///|
async fn AppState::handle_auth_api(
  self : AppState,
  req : @http.Request,
  sub : String,
  segs : Array[String],
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let user = self.authenticate_request(req.headers)
  let meth = req.meth

  // ---- GET /api/me ----
  if meth == @http.Get && segs.length() == 1 && segs[0] == "me" {
    drain_body(body_reader)
    let prefs = self.store.get_preferences(user.userid)
    let resp : Map[String, Json] = Map([])
    resp["user"] = user.to_json()
    resp["preferences"] = prefs.to_json()
    resp["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ---- PUT /api/preferences ----
  if meth == @http.Put && segs.length() == 1 && segs[0] == "preferences" {
    let body = read_optional_json_object(body_reader)
    let cur = self.store.get_preferences(user.userid)
    let favorites = if body.contains("favorites") {
      json_str_array(body, "favorites", max_len=64)
    } else {
      cur.favorites
    }
    let pinned = if body.contains("pinned") {
      json_str_array(body, "pinned", max_len=64)
    } else {
      cur.pinned
    }
    let recent = if body.contains("recent") {
      json_str_array(body, "recent", max_len=MAX_RECENT_TOOLS)
    } else {
      cur.recent
    }
    let saved = self.store.save_preferences(
      user.userid,
      favorites,
      pinned,
      recent,
    )
    let resp : Map[String, Json] = Map([])
    resp["preferences"] = saved.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ---- POST /api/preferences/recent ----
  if meth == @http.Post &&
    segs.length() == 2 &&
    segs[0] == "preferences" &&
    segs[1] == "recent" {
    let body = read_optional_json_object(body_reader)
    let tool_id = json_str(body, "toolId", "").trim().to_owned()
    if tool_id == "" || tool_id.length() > 64 {
      raise @plugin_kit.BadRequest("INVALID_TOOL_ID", "无效的工具标识")
    }
    let saved = self.store.record_recent_tool(user.userid, tool_id)
    let resp : Map[String, Json] = Map([])
    resp["preferences"] = saved.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ---- /api/presets ----
  if segs.length() >= 1 && segs[0] == "presets" {
    if meth == @http.Get && segs.length() == 1 {
      drain_body(body_reader)
      let tool_id = query.get("toolId").unwrap_or("")
      let scope = query.get("scope").unwrap_or("all")
      let q = query.get("q").unwrap_or("")
      let items = self.store.list_presets(user.userid, tool_id~, scope~, q~)
      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(items.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    if meth == @http.Post && segs.length() == 1 {
      let body = read_optional_json_object(body_reader)
      let tool_id = json_str(body, "toolId", "").trim().to_owned()
      let name = json_str(body, "name", "").trim().to_owned()
      let description = json_str(body, "description", "").trim().to_owned()
      let vis_raw = json_str(body, "visibility", "private").trim().to_owned()
      let visibility = if vis_raw == "team" { "team" } else { "private" }
      let tags = json_str_array(body, "tags", max_len=12)
      let payload = body.get("payload").unwrap_or(Json::object(Map([])))
      if tool_id == "" || tool_id.length() > 64 {
        raise @plugin_kit.BadRequest("INVALID_TOOL_ID", "请选择关联工具")
      }
      if name == "" || name.length() > 100 {
        raise @plugin_kit.BadRequest("INVALID_NAME", "预设名称不能为空且不超过 100 字")
      }
      let created = self.store.create_preset(
        tool_id,
        name,
        description,
        payload,
        visibility,
        tags,
        user,
      )
      let resp : Map[String, Json] = Map([])
      resp["preset"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }
    if meth == @http.Put && segs.length() == 2 {
      let existing = match self.store.get_preset(segs[1]) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("预设不存在")
      }
      if existing.is_builtin && !user.is_admin {
        raise @plugin_kit.Forbidden("系统预置预设仅管理员可编辑")
      }
      if !existing.is_builtin &&
        existing.created_by != user.userid &&
        !user.is_admin {
        raise @plugin_kit.Forbidden("仅创建者或管理员可编辑此预设")
      }
      let body = read_optional_json_object(body_reader)
      let name = if body.contains("name") {
        json_str(body, "name", "").trim().to_owned()
      } else {
        existing.name
      }
      if name == "" || name.length() > 100 {
        raise @plugin_kit.BadRequest("INVALID_NAME", "预设名称不能为空且不超过 100 字")
      }
      let description = if body.contains("description") {
        json_str(body, "description", "").trim().to_owned()
      } else {
        existing.description
      }
      let visibility = if body.contains("visibility") {
        if json_str(body, "visibility", existing.visibility) == "team" {
          "team"
        } else {
          "private"
        }
      } else {
        existing.visibility
      }
      let tags = if body.contains("tags") {
        json_str_array(body, "tags", max_len=12)
      } else {
        existing.tags
      }
      let payload = body.get("payload").unwrap_or(existing.payload)
      let updated = match
        self.store.update_preset(
          existing.id,
          name,
          description,
          payload,
          visibility,
          tags,
        ) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("预设不存在")
      }
      let resp : Map[String, Json] = Map([])
      resp["preset"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    if meth == @http.Delete && segs.length() == 2 {
      drain_body(body_reader)
      let existing = match self.store.get_preset(segs[1]) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("预设不存在")
      }
      if existing.is_builtin && !user.is_admin {
        raise @plugin_kit.Forbidden("系统预置预设仅管理员可删除")
      }
      if !existing.is_builtin &&
        existing.created_by != user.userid &&
        !user.is_admin {
        raise @plugin_kit.Forbidden("仅创建者或管理员可删除此预设")
      }
      let _ = self.store.delete_preset(existing.id)
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
  }

  // ---- /api/snippets ----
  if segs.length() >= 1 && segs[0] == "snippets" {
    if meth == @http.Get && segs.length() == 1 {
      drain_body(body_reader)
      let scope = query.get("scope").unwrap_or("all")
      let q = query.get("q").unwrap_or("")
      let items = self.store.list_snippets(user.userid, scope~, q~)
      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(items.map(s => s.to_summary_json()))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    if meth == @http.Post && segs.length() == 1 {
      let body = read_optional_json_object(body_reader)
      let title = json_str(body, "title", "").trim().to_owned()
      let content = json_str(body, "content", "")
      let language = json_str(body, "language", "plaintext").trim().to_owned()
      let tool_id = json_str(body, "toolId", "").trim().to_owned()
      let vis_raw = json_str(body, "visibility", "team").trim().to_owned()
      let visibility = if vis_raw == "public" { "public" } else { "team" }
      let burn_after_read = json_bool(body, "burnAfterRead", false)
      let expires_code = json_str(body, "expiresIn", "24h")
      let ttl_ms = match expires_in_to_ms(expires_code) {
        Some(ms) => ms
        None =>
          raise @plugin_kit.BadRequest(
            "INVALID_EXPIRES_IN",
            "有效期仅支持 1h / 24h / 7d / 30d",
          )
      }
      if title == "" || title.length() > 120 {
        raise @plugin_kit.BadRequest("INVALID_TITLE", "片段标题不能为空且不超过 120 字")
      }
      if content.trim().to_owned() == "" {
        raise @plugin_kit.BadRequest("EMPTY_CONTENT", "片段内容不能为空")
      }
      if content.length() > MAX_SNIPPET_BYTES {
        raise @plugin_kit.PayloadTooLarge("片段内容不能超过 256 KB")
      }
      let safe_lang = if language == "" { "plaintext" } else { language }
      let created = self.store.create_snippet(
        title,
        content,
        safe_lang,
        tool_id,
        visibility,
        burn_after_read,
        ttl_ms,
        user,
      )
      let resp : Map[String, Json] = Map([])
      resp["snippet"] = created.to_detail_json(
        include_content=true,
        is_public=false,
      )
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }
    if meth == @http.Get && segs.length() == 2 {
      drain_body(body_reader)
      let rec = match self.store.get_snippet_by_id(segs[1]) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("片段不存在或已过期销毁")
      }
      let include_content = !rec.burn_after_read
      let mut view_count = rec.view_count
      if include_content {
        self.store.increment_snippet_view(rec.id)
        view_count = view_count + 1
      }
      let updated = { ..rec, view_count, }
      let resp : Map[String, Json] = Map([])
      resp["snippet"] = updated.to_detail_json(
        include_content~,
        is_public=false,
      )
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    if meth == @http.Post && segs.length() == 3 && segs[2] == "reveal" {
      drain_body(body_reader)
      let rec = match self.store.get_snippet_by_id(segs[1]) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("片段不存在或已过期销毁")
      }
      if rec.burn_after_read {
        let deleted = self.store.delete_snippet(rec.id)
        if !deleted {
          raise @plugin_kit.NotFound("该阅后即焚片段已被阅读并销毁")
        }
      } else {
        self.store.increment_snippet_view(rec.id)
      }
      let updated = { ..rec, view_count: rec.view_count + 1 }
      let resp : Map[String, Json] = Map([])
      resp["snippet"] = updated.to_detail_json(
        include_content=true,
        is_public=false,
      )
      resp["burned"] = Json::boolean(rec.burn_after_read)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    if meth == @http.Delete && segs.length() == 2 {
      drain_body(body_reader)
      let rec = match self.store.get_snippet_by_id(segs[1]) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("片段不存在或已过期销毁")
      }
      if rec.created_by != user.userid && !user.is_admin {
        raise @plugin_kit.Forbidden("仅创建者或管理员可删除此片段")
      }
      let _ = self.store.delete_snippet(rec.id)
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
  }

  // ---- /api/stats ----
  if segs.length() >= 2 && segs[0] == "stats" {
    // POST /api/stats/tools/:id/use
    if meth == @http.Post &&
      segs.length() == 4 &&
      segs[1] == "tools" &&
      segs[3] == "use" {
      drain_body(body_reader)
      let tool_id = segs[2].trim().to_owned()
      if !is_valid_tool_id(tool_id) {
        raise @plugin_kit.BadRequest("INVALID_TOOL_ID", "无效的工具标识")
      }
      let stat = self.store.increment_tool_usage(tool_id)
      let resp : Map[String, Json] = Map([])
      resp["stat"] = stat.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
    // GET /api/stats/popular?limit=8
    if meth == @http.Get && segs.length() == 2 && segs[1] == "popular" {
      drain_body(body_reader)
      let limit = match query.get("limit") {
        Some(raw) => {
          let mut parsed = 0
          let mut ok = raw.length() > 0
          for c in raw {
            if c >= '0' && c <= '9' {
              parsed = parsed * 10 + (c.to_int() - '0'.to_int())
            } else {
              ok = false
              break
            }
          }
          if ok && parsed > 0 { parsed } else { 8 }
        }
        None => 8
      }
      let items = self.store.get_popular_tools(limit~)
      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(items.map(s => s.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口不存在: /api/\{sub}")
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  @async.with_task_group(group => {
    // Periodic expired snippet cleanup every 5 minutes
    group.spawn_bg(no_wait=true, () => @plugin_kit.run_periodic(
      300_000,
      () => {
        let _ = self.store.purge_expired_snippets() catch { _ => 0 }
      },
      label="snippet-cleanup",
      run_immediately=true,
    ))
    srv.run_forever((req, body, conn) => self.handle_request(req, body, conn)) catch {
      e => println("HTTP server stopped: \{e}")
    }
  })
}
