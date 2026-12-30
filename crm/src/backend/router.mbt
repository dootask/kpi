///|
/// Shared application state, HTTP API router, and precompressed static SPA server
/// for DooTask CRM MoonBit 1.0 Native backend.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  downloads : @plugin_kit.ShortLinkStore
  token_cache : Map[String, TokenCacheEntry]
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String?) -> (Int32, Array[String])?)?
  mut send_msg_hook : ((Int32, String) -> Bool)?
  mut add_bot_hook : ((Int32, String?) -> AddBotResult)?
  mut verify_bot_hook : ((String) -> (Int32, String)?)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let seed_owner = if !config.admin_user_ids.is_empty() {
    config.admin_user_ids[0]
  } else {
    1
  }
  let store = Store::open(
    config.db_path,
    seed_owner_id=seed_owner,
    skip_seed=config.skip_seed,
  )
  let downloads = @plugin_kit.ShortLinkStore::new()
  {
    config,
    store,
    downloads,
    token_cache: Map([]),
    user_cache: Map([]),
    auth_hook: None,
    send_msg_hook: None,
    add_bot_hook: None,
    verify_bot_hook: None,
  }
}

///|
pub fn AppState::close(self : AppState) -> Unit {
  self.store.close()
}

///|
pub fn AppState::set_auth_hook(
  self : AppState,
  hook : ((String?) -> (Int32, Array[String])?)?,
) -> Unit {
  self.auth_hook = hook
}

///|
pub fn AppState::set_send_msg_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.send_msg_hook = hook
}

///|
pub fn AppState::set_add_bot_hook(
  self : AppState,
  hook : ((Int32, String?) -> AddBotResult)?,
) -> Unit {
  self.add_bot_hook = hook
}

///|
pub fn AppState::set_verify_bot_hook(
  self : AppState,
  hook : ((String) -> (Int32, String)?)?,
) -> Unit {
  self.verify_bot_hook = hook
}

// ============================================================
// Response & Parsing Helpers
// ============================================================

///|
async fn send_ok(conn : @http.ServerConnection, data : Json) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["data"] = data
  @plugin_kit.send_json(conn, 200, Json::object(obj))
}

///|
async fn send_created(conn : @http.ServerConnection, data : Json) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["data"] = data
  @plugin_kit.send_json(conn, 201, Json::object(obj))
}

///|
async fn send_err(
  conn : @http.ServerConnection,
  status : Int32,
  message : String,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(message)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn send_api_fail(
  conn : @http.ServerConnection,
  err : @plugin_kit.ApiFail,
) -> Unit {
  send_err(
    conn,
    @plugin_kit.api_fail_status(err),
    @plugin_kit.api_fail_message(err),
  )
}

///|
async fn drain_body(reader : &@io.Reader) -> Unit {
  let _ = reader.read_all() catch { _ => return }
}

///|
async fn read_json_obj_or_none(
  reader : &@io.Reader,
  max_bytes~ : Int = 4 * 1024 * 1024,
) -> Map[String, Json]? {
  let parsed = @plugin_kit.read_body_json_object(reader, max_bytes) catch {
    _ => return None
  }
  Some(parsed)
}

///|
fn parse_int32_opt(raw : String?) -> Int32? {
  match raw {
    None => None
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int(t) catch { _ => return None })
      }
    }
  }
}

///|
fn parse_id_seg(seg : String) -> Int32? {
  let t = seg.trim().to_owned()
  if t == "" {
    return None
  }
  Some(@string.parse_int(t) catch { _ => return None })
}

///|
fn normalize_api_path(pathname : String) -> String? {
  if pathname == "/healthz" {
    return Some("/api/ping")
  }
  if pathname == "/apps/crm/api" || pathname == "/apps/crm/api/" {
    return Some("/api")
  }
  if pathname.has_prefix("/apps/crm/api/") {
    return Some(pathname[9:].to_owned())
  }
  if pathname == "/api" || pathname.has_prefix("/api/") {
    return Some(pathname)
  }
  None
}

// ============================================================
// Access Guards
// ============================================================

///|
async fn AppState::require_customer(
  self : AppState,
  conn : @http.ServerConnection,
  user : AuthUser,
  id : Int32,
) -> Customer? {
  match self.store.get_customer(id) {
    None => {
      send_err(conn, 404, "客户不存在")
      None
    }
    Some(c) =>
      if !can_access(user, c.owner_id) {
        send_err(conn, 403, "无权访问该客户")
        None
      } else {
        Some(c)
      }
  }
}

///|
async fn AppState::require_opportunity(
  self : AppState,
  conn : @http.ServerConnection,
  user : AuthUser,
  id : Int32,
) -> Opportunity? {
  match self.store.get_opportunity(id) {
    None => {
      send_err(conn, 404, "商机不存在")
      None
    }
    Some(o) =>
      if !can_access(user, o.owner_id) {
        send_err(conn, 403, "无权访问该商机")
        None
      } else {
        Some(o)
      }
  }
}

// ============================================================
// Static SPA Serving (with .br/.gz, immutable assets, no-cache HTML, 404 + no-store)
// ============================================================

///|
fn is_static_asset_extension(rel : String) -> Bool {
  let lower = rel.to_lower()
  lower.has_suffix(".js") ||
  lower.has_suffix(".mjs") ||
  lower.has_suffix(".cjs") ||
  lower.has_suffix(".css") ||
  lower.has_suffix(".map") ||
  lower.has_suffix(".png") ||
  lower.has_suffix(".jpg") ||
  lower.has_suffix(".jpeg") ||
  lower.has_suffix(".gif") ||
  lower.has_suffix(".webp") ||
  lower.has_suffix(".avif") ||
  lower.has_suffix(".svg") ||
  lower.has_suffix(".ico") ||
  lower.has_suffix(".woff") ||
  lower.has_suffix(".woff2") ||
  lower.has_suffix(".ttf") ||
  lower.has_suffix(".otf") ||
  lower.has_suffix(".eot") ||
  lower.has_suffix(".wasm") ||
  lower.has_suffix(".json") ||
  lower.has_suffix(".txt") ||
  lower.has_suffix(".xml")
}

///|
fn is_compressible_static(path : String) -> Bool {
  let lower = path.to_lower()
  lower.has_suffix(".html") ||
  lower.has_suffix(".htm") ||
  lower.has_suffix(".js") ||
  lower.has_suffix(".mjs") ||
  lower.has_suffix(".cjs") ||
  lower.has_suffix(".css") ||
  lower.has_suffix(".svg") ||
  lower.has_suffix(".json") ||
  lower.has_suffix(".wasm") ||
  lower.has_suffix(".txt") ||
  lower.has_suffix(".xml") ||
  lower.has_suffix(".map")
}

///|
async fn is_regular_file(path : String) -> Bool {
  let ex = @fs.exists(path) catch { _ => false }
  if !ex {
    return false
  }
  let k = @fs.kind(path) catch { _ => return false }
  k == @fs.Regular
}

///|
async fn serve_crm_static(
  static_dir : String,
  pathname : String,
  is_head : Bool,
  req_headers : Map[@http.CaseInsensitiveString, String],
  conn : @http.ServerConnection,
) -> Unit {
  let no_store_headers : Map[@http.CaseInsensitiveString, String] = Map([])
  no_store_headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"

  if !@plugin_kit.is_safe_relative_path(pathname) {
    @plugin_kit.send_text(
      conn,
      400,
      "Invalid path",
      extra_headers=no_store_headers,
      is_head~,
    )
    return
  }

  let decoded = @plugin_kit.url_decode(pathname)
  let normalized = @plugin_kit.strip_app_prefix("/apps/crm", decoded)

  let mut clean_root = static_dir
  while clean_root.length() > 1 && clean_root[clean_root.length() - 1] == '/' {
    clean_root = clean_root[:clean_root.length() - 1].to_owned()
  }

  let candidate = if normalized == "" {
    "\{clean_root}/index.html"
  } else {
    "\{clean_root}/\{normalized}"
  }

  let is_asset_path = normalized.has_prefix("assets/")
  let (target_path, is_immutable) : (String?, Bool) = if is_regular_file(
      candidate,
    ) {
    (Some(candidate), is_asset_path)
  } else if is_asset_path || is_static_asset_extension(normalized) {
    // Missing fingerprinted/static asset MUST return 404 + Cache-Control: no-store
    (None, false)
  } else {
    let fallback = "\{clean_root}/index.html"
    if is_regular_file(fallback) {
      (Some(fallback), false)
    } else {
      (None, false)
    }
  }

  match target_path {
    None =>
      @plugin_kit.send_text(
        conn,
        404,
        "Not Found",
        extra_headers=no_store_headers,
        is_head~,
      )
    Some(file_path) => {
      let accept_encoding = req_headers
        .get(@http.CaseInsensitiveString("Accept-Encoding"))
        .unwrap_or("")
      let extra_headers : Map[@http.CaseInsensitiveString, String] = Map([])
      let mut read_path = file_path
      if is_compressible_static(file_path) {
        extra_headers[@http.CaseInsensitiveString("Vary")] = "Accept-Encoding"
        if @plugin_kit.accepts_encoding(accept_encoding, "br") &&
          is_regular_file(file_path + ".br") {
          read_path = file_path + ".br"
          extra_headers[@http.CaseInsensitiveString("Content-Encoding")] = "br"
        } else if @plugin_kit.accepts_encoding(accept_encoding, "gzip") &&
          is_regular_file(file_path + ".gz") {
          read_path = file_path + ".gz"
          extra_headers[@http.CaseInsensitiveString("Content-Encoding")] = "gzip"
        }
      }
      let data = @fs.read_file(read_path) catch {
        _ => {
          @plugin_kit.send_text(
            conn,
            500,
            "Internal Server Error",
            extra_headers=no_store_headers,
            is_head~,
          )
          return
        }
      }
      if is_immutable {
        extra_headers[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=31536000, immutable"
      } else {
        extra_headers[@http.CaseInsensitiveString("Cache-Control")] = "no-cache"
      }
      @plugin_kit.send_bytes(
        conn,
        200,
        data.binary(),
        content_type=@plugin_kit.mime_for_path(file_path),
        extra_headers~,
        is_head~,
      )
    }
  }
}

// ============================================================
// API Route Handlers
// ============================================================

///|
fn AppState::admin_settings_public_json(
  self : AppState,
) -> Json raise @plugin_kit.ApiFail {
  let bot = self.store.get_bot_config()
  let configured = bot.token is Some(t) &&
    t != "" &&
    bot.userid is Some(u) &&
    u > 0
  let obj : Map[String, Json] = Map([])
  obj["bot_configured"] = Json::boolean(configured)
  obj["bot_userid"] = opt_int_json(bot.userid)
  obj["bot_name"] = opt_str_json(bot.name)
  obj["notify_enabled"] = Json::boolean(self.store.is_notify_enabled())
  Json::object(obj)
}

///|
async fn AppState::handle_api(
  self : AppState,
  req : @http.Request,
  api_path : String,
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(api_path)
  // segs[0] == "api"
  let rest : Array[String] = []
  for i in 1..<segs.length() {
    rest.push(segs[i])
  }
  let meth = req.meth
  let headers = req.headers

  // 1) GET /api/ping (and /healthz) — public healthcheck
  if rest.length() == 1 && rest[0] == "ping" && (meth == @http.Get || meth == @http.Head) {
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["app"] = Json::string("crm")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // 2) GET /api/me — returns { userId, isAdmin } (0/false when unauthenticated)
  if rest.length() == 1 && rest[0] == "me" && meth == @http.Get {
    let user = self.resolve_user(headers)
    send_ok(conn, user.to_json())
    return
  }

  // 3) GET /api/uploads/:name — capability-URL UUIDv4 media/attachment download
  //    (needed by browser <img> and <a href> which cannot send Authorization header)
  if rest.length() == 2 &&
    rest[0] == "uploads" &&
    (meth == @http.Get || meth == @http.Head) {
    let name = rest[1]
    let full = match resolve_upload_path(self.config.uploads_dir, name) {
      Some(p) => p
      None => {
        send_err(conn, 404, "文件不存在")
        return
      }
    }
    if !is_regular_file(full) {
      send_err(conn, 404, "文件不存在")
      return
    }
    let fdata = @fs.read_file(full) catch {
      _ => {
        send_err(conn, 404, "文件不存在")
        return
      }
    }
    let bytes = fdata.binary()
    let img_type = sniff_image_type(bytes)
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=31536000, immutable"
    extra[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
    if query.contains("download") || img_type is None {
      let fname = match query.get("name") {
        Some(n) if n != "" => n
        _ => name
      }
      extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
        "attachment",
        fname,
      )
    }
    @plugin_kit.send_bytes(
      conn,
      200,
      bytes,
      content_type=img_type.unwrap_or("application/octet-stream"),
      extra_headers=extra,
      is_head=meth == @http.Head,
    )
    return
  }

  // 4) GET /api/downloads/:id — 60s-TTL signed random short-link download
  //    (issued exclusively by authenticated admin GET /api/admin/backups/:name)
  if rest.length() == 2 &&
    rest[0] == "downloads" &&
    (meth == @http.Get || meth == @http.Head) {
    let id = rest[1]
    match self.downloads.get(id, consume=false) {
      None => {
        send_err(conn, 404, "下载链接已失效，请重新下载")
        return
      }
      Some(_) => {
        self.downloads.serve(id, conn, consume=false, is_head=meth == @http.Head)
        return
      }
    }
  }

  // ---- Global authentication gate: ALL business read/write & admin APIs require valid login ----
  let user = self.resolve_user(headers)
  if user.user_id <= 0 {
    drain_body(body_reader)
    send_err(conn, 401, "未登录")
    return
  }

  // 5) GET /api/users?ids=1,2,3
  if rest.length() == 1 && rest[0] == "users" && meth == @http.Get {
    let raw_ids = query.get("ids").unwrap_or("")
    let ids = @plugin_kit.parse_admin_ids(raw_ids)
    if ids.is_empty() {
      send_ok(conn, Json::array([]))
      return
    }
    let map = self.resolve_users(ids, @plugin_kit.extract_bearer_token(headers))
    let arr : Array[Json] = []
    for _, u in map {
      arr.push(u.to_json())
    }
    send_ok(conn, Json::array(arr))
    return
  }

  // 6) GET /api/options
  if rest.length() == 1 && rest[0] == "options" && meth == @http.Get {
    let cs = self.store.list_options("customer_status", include_archived=true)
    let os = self.store.list_options("opportunity_stage", include_archived=true)
    let obj : Map[String, Json] = Map([])
    obj["customer_status"] = Json::array(cs.map(o => o.to_json()))
    obj["opportunity_stage"] = Json::array(os.map(o => o.to_json()))
    send_ok(conn, Json::object(obj))
    return
  }

  // 6b) GET /api/unified-search?term=&limit=&cursor= (Federated Search §1.5)
  if rest.length() == 1 && rest[0] == "unified-search" && meth == @http.Get {
    drain_body(body_reader)
    let raw_term = match query.get("term") {
      Some(v) => v.trim().to_owned()
      None => query.get("q").unwrap_or("").trim().to_owned()
    }
    let limit_raw = parse_int32_opt(query.get("limit")).unwrap_or(10)
    let limit = if limit_raw < 1 {
      1
    } else if limit_raw > 50 {
      50
    } else {
      limit_raw
    }
    let offset_raw = parse_int32_opt(query.get("cursor")).unwrap_or(0)
    let offset = if offset_raw < 0 { 0 } else { offset_raw }
    let lang_header = headers
      .get(@http.CaseInsensitiveString("Accept-Language"))
      .unwrap_or("zh")
      .to_lower()
    let is_en = lang_header.has_prefix("en")

    let (entries, has_more) = if raw_term == "" {
      ([], false)
    } else {
      self.store.unified_search(user, raw_term, is_en, limit, offset)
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

  // 7) GET /api/my/follow-ups
  if rest.length() == 2 &&
    rest[0] == "my" &&
    rest[1] == "follow-ups" &&
    meth == @http.Get {
    let (items, overdue) = self.store.my_follow_ups(user)
    self.sync_user_badge(user.user_id, overdue)
    let st = self.store.dashboard_stats(user)
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(items.map(i => i.to_json()))
    obj["overdue"] = Json::number(overdue.to_double())
    obj["stats"] = st.to_json()
    send_ok(conn, Json::object(obj))
    return
  }

  // 6) GET /api/dootask/projects
  if rest.length() == 2 &&
    rest[0] == "dootask" &&
    rest[1] == "projects" &&
    meth == @http.Get {
    let items = self.list_projects_with_columns(
      @plugin_kit.extract_bearer_token(headers),
    )
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(items.map(p => p.to_json()))
    send_ok(conn, Json::object(obj))
    return
  }

  // 7) /api/customers
  if rest.length() == 1 && rest[0] == "customers" {
    if meth == @http.Get {
      let owner_id = parse_int32_opt(query.get("owner_id"))
      let page = parse_int32_opt(query.get("page"))
      let page_size = parse_int32_opt(query.get("pageSize"))
      let (limit, offset) : (Int32?, Int32) = match (page, page_size) {
        (Some(p), Some(ps)) if ps > 0 => {
          let safe_p = if p < 1 { 1 } else { p }
          (Some(ps), (safe_p - 1) * ps)
        }
        _ => (None, 0)
      }
      let search = match query.get("search") {
        Some(s) if s != "" => Some(s)
        _ => None
      }
      let status = match query.get("status") {
        Some(s) if s != "" => Some(s)
        _ => None
      }
      let res = self.store.list_customers(
        user,
        search~,
        status~,
        owner_id~,
        limit~,
        offset~,
        last_follow=query.get("detail") == Some("1"),
        status_counts=query.get("counts") == Some("1"),
      )
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(res.items.map(c => c.to_json()))
      obj["total"] = Json::number(res.total.to_double())
      if res.status_counts is Some(sc) {
        let sc_obj : Map[String, Json] = Map([])
        for k, v in sc {
          sc_obj[k] = Json::number(v.to_double())
        }
        obj["statusCounts"] = Json::object(sc_obj)
      }
      send_ok(conn, Json::object(obj))
      return
    }
    if meth == @http.Post {
      let body = match read_json_obj_or_none(body_reader) {
        Some(m) => m
        None => {
          send_err(conn, 400, "请求体无效")
          return
        }
      }
      let name = json_str(body, "name", "").trim().to_owned()
      if name == "" {
        send_err(conn, 400, "客户名称必填")
        return
      }
      let status = match json_opt_str(body, "status") {
        Some(st) => {
          if !self.store.is_active_option_value("customer_status", st) {
            send_err(conn, 400, "客户状态无效")
            return
          }
          st
        }
        None => "lead"
      }
      let owner_id = if user.is_admin {
        match json_opt_int(body, "owner_id") {
          Some(oid) if oid > 0 => oid
          _ => user.user_id
        }
      } else {
        user.user_id
      }
      let customer = self.store.create_customer(
        name,
        json_opt_str(body, "company"),
        status,
        json_opt_str(body, "source"),
        json_opt_str(body, "tags"),
        json_opt_str(body, "note"),
        owner_id,
        json_opt_str(body, "next_follow_at"),
        user.user_id,
      )
      self.sync_overdue_badges([customer.owner_id], request_user=Some(user))
      send_created(conn, customer.to_json())
      return
    }
  }

  // 8) /api/customers/:id
  if rest.length() == 2 && rest[0] == "customers" {
    let id = match parse_id_seg(rest[1]) {
      Some(i) => i
      None => {
        send_err(conn, 404, "客户不存在")
        return
      }
    }
    if meth == @http.Get {
      let customer = match self.require_customer(conn, user, id) {
        Some(c) => c
        None => return
      }
      let contacts = self.store.list_contacts(id)
      let opps = self.store.list_opportunities(user, customer_id=Some(id)).items
      let follow_ups = self.store.list_follow_ups(customer_id=Some(id))
      let task_links = self.store.list_task_links("customer", id)
      let obj : Map[String, Json] = Map([])
      obj["customer"] = customer.to_json()
      obj["contacts"] = Json::array(contacts.map(c => c.to_json()))
      obj["opportunities"] = Json::array(opps.map(o => o.to_json()))
      obj["follow_ups"] = Json::array(follow_ups.map(f => f.to_json()))
      obj["task_links"] = Json::array(task_links.map(t => t.to_json()))
      send_ok(conn, Json::object(obj))
      return
    }
    if meth == @http.Patch {
      let before = match self.require_customer(conn, user, id) {
        Some(c) => c
        None => return
      }
      let body = match read_json_obj_or_none(body_reader) {
        Some(m) => m
        None => {
          send_err(conn, 400, "请求体无效")
          return
        }
      }
      let status_patch = json_patch_str(body, "status")
      if status_patch is Set(st) {
        if !self.store.is_active_option_value("customer_status", st) {
          send_err(conn, 400, "客户状态无效")
          return
        }
      }
      let requested_owner = json_opt_int(body, "owner_id")
      if !user.is_admin {
        if requested_owner is Some(oid) && oid != before.owner_id {
          send_err(conn, 403, "仅管理员可修改负责人")
          return
        }
      }
      let next_owner_id : Int32? = if user.is_admin {
        match requested_owner {
          Some(oid) if oid > 0 => Some(oid)
          _ => None
        }
      } else {
        None
      }
      let patch : CustomerPatch = {
        name: json_patch_str(body, "name"),
        company: json_patch_str(body, "company"),
        status: status_patch,
        source: json_patch_str(body, "source"),
        tags: json_patch_str(body, "tags"),
        note: json_patch_str(body, "note"),
        owner_id: next_owner_id,
        next_follow_at: json_patch_str(body, "next_follow_at"),
      }
      let updated = self.store.update_customer(id, patch)
      if updated is Some(after) {
        let change = log_customer_changes(
          self,
          before,
          after,
          user.user_id,
          @plugin_kit.extract_bearer_token(headers),
        )
        if change is Some(ch) && should_notify("customer", ch.changed) {
          self.notify_task_links("customer", id, "✏️ \{ch.content}")
        }
        self.sync_overdue_badges(
          [before.owner_id, after.owner_id],
          request_user=Some(user),
        )
        send_ok(conn, after.to_json())
      } else {
        send_err(conn, 404, "客户不存在")
      }
      return
    }
    if meth == @http.Delete {
      let target = match self.require_customer(conn, user, id) {
        Some(c) => c
        None => return
      }
      let _ = self.store.delete_customer(id)
      self.sync_overdue_badges([target.owner_id], request_user=Some(user))
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      send_ok(conn, Json::object(obj))
      return
    }
  }

  // 9) /api/contacts
  if rest.length() == 1 && rest[0] == "contacts" {
    if meth == @http.Get {
      let cid = match parse_int32_opt(query.get("customer_id")) {
        Some(c) => c
        None => {
          send_err(conn, 400, "缺少 customer_id")
          return
        }
      }
      if self.require_customer(conn, user, cid) is None {
        return
      }
      let list = self.store.list_contacts(cid)
      send_ok(conn, Json::array(list.map(c => c.to_json())))
      return
    }
    if meth == @http.Post {
      let body = match read_json_obj_or_none(body_reader) {
        Some(m) => m
        None => {
          send_err(conn, 400, "请求体无效")
          return
        }
      }
      let cid = match json_opt_int(body, "customer_id") {
        Some(c) => c
        None => {
          send_err(conn, 400, "缺少 customer_id")
          return
        }
      }
      let name = json_str(body, "name", "").trim().to_owned()
      if name == "" {
        send_err(conn, 400, "联系人姓名必填")
        return
      }
      if self.require_customer(conn, user, cid) is None {
        return
      }
      let contact = self.store.create_contact(
        cid,
        name,
        json_opt_str(body, "title"),
        json_opt_str(body, "phone"),
        json_opt_str(body, "email"),
        json_bool(body, "is_primary", false),
        json_opt_str(body, "note"),
      )
      send_created(conn, contact.to_json())
      return
    }
  }

  // 10) /api/contacts/:id
  if rest.length() == 2 && rest[0] == "contacts" {
    let id = match parse_id_seg(rest[1]) {
      Some(i) => i
      None => {
        if meth == @http.Delete {
          let obj : Map[String, Json] = Map([])
          obj["deleted"] = Json::boolean(true)
          send_ok(conn, Json::object(obj))
        } else {
          send_err(conn, 400, "联系人不存在")
        }
        return
      }
    }
    if meth == @http.Patch {
      let contact = match self.store.get_contact(id) {
        Some(c) => c
        None => {
          send_err(conn, 400, "联系人不存在")
          return
        }
      }
      if self.require_customer(conn, user, contact.customer_id) is None {
        return
      }
      let body = match read_json_obj_or_none(body_reader) {
        Some(m) => m
        None => {
          send_err(conn, 400, "请求体无效")
          return
        }
      }
      let is_primary : Bool? = match body.get("is_primary") {
        None => None
        Some(_) => Some(json_bool(body, "is_primary", false))
      }
      let updated = self.store.update_contact(id, {
        name: json_patch_str(body, "name"),
        title: json_patch_str(body, "title"),
        phone: json_patch_str(body, "phone"),
        email: json_patch_str(body, "email"),
        note: json_patch_str(body, "note"),
        is_primary,
      })
      match updated {
        Some(c) => send_ok(conn, c.to_json())
        None => send_err(conn, 400, "联系人不存在")
      }
      return
    }
    if meth == @http.Delete {
      match self.store.get_contact(id) {
        None => {
          let obj : Map[String, Json] = Map([])
          obj["deleted"] = Json::boolean(true)
          send_ok(conn, Json::object(obj))
          return
        }
        Some(contact) => {
          if self.require_customer(conn, user, contact.customer_id) is None {
            return
          }
          let _ = self.store.delete_contact(id)
          let obj : Map[String, Json] = Map([])
          obj["deleted"] = Json::boolean(true)
          send_ok(conn, Json::object(obj))
          return
        }
      }
    }
  }

  // 11) /api/opportunities
  if rest.length() == 1 && rest[0] == "opportunities" {
    if meth == @http.Get {
      let customer_id = parse_int32_opt(query.get("customer_id"))
      let owner_id = parse_int32_opt(query.get("owner_id"))
      let page = parse_int32_opt(query.get("page"))
      let page_size = parse_int32_opt(query.get("pageSize"))
      let (limit, offset) : (Int32?, Int32) = match (page, page_size) {
        (Some(p), Some(ps)) if ps > 0 => {
          let safe_p = if p < 1 { 1 } else { p }
          (Some(ps), (safe_p - 1) * ps)
        }
        _ => (None, 0)
      }
      let stage = match query.get("stage") {
        Some(s) if s != "" => Some(s)
        _ => None
      }
      let status = match query.get("status") {
        Some(s) if s != "" => Some(s)
        _ => None
      }
      let search = match query.get("search") {
        Some(s) if s != "" => Some(s)
        _ => None
      }
      let res = self.store.list_opportunities(
        user,
        customer_id~,
        stage~,
        status~,
        owner_id~,
        search~,
        limit~,
        offset~,
        last_follow=query.get("detail") == Some("1"),
      )
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(res.items.map(o => o.to_json()))
      obj["total"] = Json::number(res.total.to_double())
      send_ok(conn, Json::object(obj))
      return
    }
    if meth == @http.Post {
      let body = match read_json_obj_or_none(body_reader) {
        Some(m) => m
        None => {
          send_err(conn, 400, "请求体无效")
          return
        }
      }
      let cid = match json_opt_int(body, "customer_id") {
        Some(c) => c
        None => {
          send_err(conn, 400, "缺少 customer_id")
          return
        }
      }
      let title = json_str(body, "title", "").trim().to_owned()
      if title == "" {
        send_err(conn, 400, "商机标题必填")
        return
      }
      let stage = match json_opt_str(body, "stage") {
        Some(st) => {
          if !self.store.is_active_option_value("opportunity_stage", st) {
            send_err(conn, 400, "商机阶段无效")
            return
          }
          st
        }
        None => "initial"
      }
      if self.require_customer(conn, user, cid) is None {
        return
      }
      let status = match json_opt_str(body, "status") {
        Some(s) if s != "" => s
        _ => "open"
      }
      let owner_id = if user.is_admin {
        match json_opt_int(body, "owner_id") {
          Some(oid) if oid > 0 => oid
          _ => user.user_id
        }
      } else {
        user.user_id
      }
      let opp = self.store.create_opportunity(
        cid,
        title,
        stage,
        status,
        owner_id,
        json_opt_double(body, "amount"),
        json_opt_str(body, "expected_close_at"),
        json_opt_str(body, "lost_reason"),
        json_opt_str(body, "next_follow_at"),
        user.user_id,
      )
      self.sync_overdue_badges([opp.owner_id], request_user=Some(user))
      send_created(conn, opp.to_json())
      return
    }
  }

  // 12) /api/opportunities/:id
  if rest.length() == 2 && rest[0] == "opportunities" {
    let id = match parse_id_seg(rest[1]) {
      Some(i) => i
      None => {
        send_err(conn, 404, "商机不存在")
        return
      }
    }
    if meth == @http.Get {
      let opp = match self.require_opportunity(conn, user, id) {
        Some(o) => o
        None => return
      }
      let customer = self.store.get_customer(opp.customer_id)
      let follow_ups = self.store.list_follow_ups(opportunity_id=Some(opp.id))
      let task_links = self.store.list_task_links("opportunity", opp.id)
      let obj : Map[String, Json] = Map([])
      obj["opportunity"] = opp.to_json()
      obj["customer"] = match customer {
        Some(c) => c.to_json()
        None => Json::null()
      }
      obj["follow_ups"] = Json::array(follow_ups.map(f => f.to_json()))
      obj["task_links"] = Json::array(task_links.map(t => t.to_json()))
      send_ok(conn, Json::object(obj))
      return
    }
    if meth == @http.Patch {
      let before = match self.require_opportunity(conn, user, id) {
        Some(o) => o
        None => return
      }
      let body = match read_json_obj_or_none(body_reader) {
        Some(m) => m
        None => {
          send_err(conn, 400, "请求体无效")
          return
        }
      }
      let stage_patch = json_patch_str(body, "stage")
      if stage_patch is Set(st) {
        if !self.store.is_active_option_value("opportunity_stage", st) {
          send_err(conn, 400, "商机阶段无效")
          return
        }
      }
      let requested_owner = json_opt_int(body, "owner_id")
      if !user.is_admin {
        if requested_owner is Some(oid) && oid != before.owner_id {
          send_err(conn, 403, "仅管理员可修改负责人")
          return
        }
      }
      let next_owner_id : Int32? = if user.is_admin {
        match requested_owner {
          Some(oid) if oid > 0 => Some(oid)
          _ => None
        }
      } else {
        None
      }
      let updated = self.store.update_opportunity(id, {
        title: json_patch_str(body, "title"),
        stage: stage_patch,
        status: json_patch_str(body, "status"),
        owner_id: next_owner_id,
        amount: json_patch_double(body, "amount"),
        expected_close_at: json_patch_str(body, "expected_close_at"),
        lost_reason: json_patch_str(body, "lost_reason"),
        next_follow_at: json_patch_str(body, "next_follow_at"),
      })
      if updated is Some(after) {
        let change = log_opportunity_changes(
          self,
          before,
          after,
          user.user_id,
          @plugin_kit.extract_bearer_token(headers),
        )
        if change is Some(ch) && should_notify("opportunity", ch.changed) {
          self.notify_task_links("opportunity", before.id, "✏️ \{ch.content}")
        }
        self.sync_overdue_badges(
          [before.owner_id, after.owner_id],
          request_user=Some(user),
        )
        send_ok(conn, after.to_json())
      } else {
        send_err(conn, 404, "商机不存在")
      }
      return
    }
    if meth == @http.Delete {
      let target = match self.require_opportunity(conn, user, id) {
        Some(o) => o
        None => return
      }
      let _ = self.store.delete_opportunity(id)
      self.sync_overdue_badges([target.owner_id], request_user=Some(user))
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      send_ok(conn, Json::object(obj))
      return
    }
  }

  // 13) /api/follow-ups
  if rest.length() == 1 && rest[0] == "follow-ups" {
    if meth == @http.Get {
      let cid = match parse_int32_opt(query.get("customer_id")) {
        Some(c) => c
        None => {
          send_err(conn, 400, "缺少 customer_id")
          return
        }
      }
      if self.require_customer(conn, user, cid) is None {
        return
      }
      let oid = parse_int32_opt(query.get("opportunity_id"))
      let list = self.store.list_follow_ups(
        customer_id=Some(cid),
        opportunity_id=oid,
      )
      send_ok(conn, Json::array(list.map(f => f.to_json())))
      return
    }
    if meth == @http.Post {
      let body = match read_json_obj_or_none(body_reader) {
        Some(m) => m
        None => {
          send_err(conn, 400, "请求体无效")
          return
        }
      }
      let cid = match json_opt_int(body, "customer_id") {
        Some(c) => c
        None => {
          send_err(conn, 400, "缺少 customer_id")
          return
        }
      }
      let raw = json_str(body, "content", "")
      let trimmed = raw.trim().to_owned()
      let content = if trimmed.has_prefix("<") {
        sanitize_follow_up_html(raw)
      } else {
        trimmed
      }
      let attachments = sanitize_attachments(body.get("attachments"))
      let plain = strip_tags(content).trim().to_owned()
      let has_img = html_has_image(content)
      if plain == "" && !has_img && attachments.is_empty() {
        send_err(conn, 400, "跟进内容必填")
        return
      }
      let customer = match self.require_customer(conn, user, cid) {
        Some(c) => c
        None => return
      }
      let oid = json_opt_int(body, "opportunity_id")
      let next_patch : PatchField[String] = match
        json_opt_str(body, "next_follow_at") {
        Some(s) if s != "" => Set(s)
        _ => Clear
      }
      let follow = self.store.create_follow_up(
        cid,
        oid,
        content,
        attachments,
        user.user_id,
        next_patch,
      )
      let affected_owners : Array[Int32] = [customer.owner_id]
      if oid is Some(opp_id) {
        if self.store.get_opportunity(opp_id) is Some(opp) {
          affected_owners.push(opp.owner_id)
        }
      }
      self.sync_overdue_badges(affected_owners, request_user=Some(user))
      let summary = if plain != "" {
        if plain.length() > 200 {
          "\{plain[:200]}…"
        } else {
          plain
        }
      } else {
        "（含图片/附件）"
      }
      let next_line = match follow.next_follow_at {
        Some(d) if d != "" => "\n下次跟进：\{d}"
        _ => ""
      }
      let text = "📝 新增跟进：\{summary}\{next_line}"
      self.notify_task_links("customer", cid, text)
      if oid is Some(opp_id) {
        self.notify_task_links("opportunity", opp_id, text)
      }
      send_created(conn, follow.to_json())
      return
    }
  }

  // 14) /api/task-links
  if rest.length() == 1 && rest[0] == "task-links" {
    if meth == @http.Get {
      let entity_type = query.get("entity_type").unwrap_or("")
      let entity_id = parse_int32_opt(query.get("entity_id"))
      if (entity_type != "customer" && entity_type != "opportunity") ||
        entity_id is None {
        send_err(conn, 400, "参数无效")
        return
      }
      let eid = entity_id.unwrap()
      if entity_type == "opportunity" {
        if self.require_opportunity(conn, user, eid) is None {
          return
        }
      } else if self.require_customer(conn, user, eid) is None {
        return
      }
      let links = self.store.list_task_links(entity_type, eid)
      send_ok(conn, Json::array(links.map(l => l.to_json())))
      return
    }
    if meth == @http.Post {
      let token = @plugin_kit.extract_bearer_token(headers)
      let body = match read_json_obj_or_none(body_reader) {
        Some(m) => m
        None => {
          send_err(conn, 400, "请求体无效")
          return
        }
      }
      let entity_type = json_str(body, "entity_type", "")
      let entity_id_opt = json_opt_int(body, "entity_id")
      if (entity_type != "customer" && entity_type != "opportunity") ||
        entity_id_opt is None {
        send_err(conn, 400, "参数无效")
        return
      }
      let eid = entity_id_opt.unwrap()
      let (entity_name, owner_id) : (String, Int32) = if entity_type ==
        "opportunity" {
        match self.require_opportunity(conn, user, eid) {
          Some(o) => (o.title, o.owner_id)
          None => return
        }
      } else {
        match self.require_customer(conn, user, eid) {
          Some(c) => (c.name, c.owner_id)
          None => return
        }
      }

      let mut task_id : Int32 = 0
      let mut title : String? = match json_opt_str(body, "title") {
        Some(s) => {
          let t = s.trim().to_owned()
          if t == "" { None } else { Some(t) }
        }
        None => None
      }
      let mut preset_dialog : Int32? = None

      if body.get("create") is Some(Object(cm)) {
        let project_id = json_int(cm, "project_id", 0)
        let name = json_str(cm, "name", "").trim().to_owned()
        if project_id <= 0 {
          send_err(conn, 400, "请选择项目")
          return
        }
        if name == "" {
          send_err(conn, 400, "请输入任务标题")
          return
        }
        let col_id = json_opt_int(cm, "column_id")
        match self.create_dootask_task(project_id, col_id, name, token) {
          None => {
            send_err(conn, 400, "创建任务失败，请稍后重试")
            return
          }
          Some(created_task) => {
            task_id = created_task.task_id
            if title is None {
              title = Some(created_task.name)
            }
            preset_dialog = created_task.dialog_id
          }
        }
      } else {
        task_id = json_int(body, "task_id", 0)
        if task_id <= 0 {
          send_err(conn, 400, "请选择要关联的任务")
          return
        }
      }

      let mut dialog_id = preset_dialog
      let mut warning : String? = None
      let mut added_ok = false
      match self.add_bot_to_task(task_id, token) {
        Ok(did_opt) => {
          added_ok = true
          if did_opt is Some(d) {
            dialog_id = Some(d)
          }
        }
        NoPermission(msg) => {
          send_err(conn, 400, msg)
          return
        }
        BotUnconfigured(msg) | Error(msg) =>
          warning = Some("已关联，但未能接入任务聊天：\{msg}")
      }

      let link = self.store.create_task_link(
        entity_type,
        eid,
        task_id,
        dialog_id,
        title,
        user.user_id,
      )
      if added_ok && dialog_id is Some(did) {
        let users = self.resolve_users([owner_id], token)
        let owner_nick = match users.get(owner_id) {
          Some(u) => u.nickname
          None => "用户#\{owner_id}"
        }
        let label = if entity_type == "customer" { "客户" } else { "商机" }
        let _ = self.send_task_message(
          Some(did),
          "🔗 已关联 CRM\{label}：**\{entity_name}**（负责人：\{owner_nick}）",
        )
      }
      send_created(conn, link.to_json(warning?))
      return
    }
  }

  // 15) DELETE /api/task-links/:id
  if rest.length() == 2 && rest[0] == "task-links" && meth == @http.Delete {
    let id = match parse_id_seg(rest[1]) {
      Some(i) => i
      None => {
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        send_ok(conn, Json::object(obj))
        return
      }
    }
    match self.store.get_task_link(id) {
      None => {
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        send_ok(conn, Json::object(obj))
        return
      }
      Some(link) => {
        if link.entity_type == "opportunity" {
          if self.require_opportunity(conn, user, link.entity_id) is None {
            return
          }
        } else if self.require_customer(conn, user, link.entity_id) is None {
          return
        }
        let _ = self.store.delete_task_link(id)
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        send_ok(conn, Json::object(obj))
        return
      }
    }
  }

  // 16) POST /api/uploads
  if rest.length() == 1 && rest[0] == "uploads" && meth == @http.Post {
    let ct = headers
      .get(@http.CaseInsensitiveString("Content-Type"))
      .unwrap_or("")
    if !ct.to_lower().contains("multipart/") {
      drain_body(body_reader)
      send_err(conn, 400, "请求体不是 multipart/form-data")
      return
    }
    // Allow slight overhead for multipart boundaries/headers above 20MB file limit
    let raw_body = @plugin_kit.read_body_bytes(
      body_reader,
      MAX_UPLOAD_BYTES + 262_144,
    ) catch {
      @plugin_kit.PayloadTooLarge(_) => {
        send_err(conn, 400, "文件超过 20MB 上限")
        return
      }
      e => {
        send_api_fail(conn, e)
        return
      }
    }
    let parts = @plugin_kit.parse_multipart(ct, raw_body) catch {
      _ => {
        send_err(conn, 400, "请求体不是 multipart/form-data")
        return
      }
    }
    let mut file_part : @plugin_kit.MultipartPart? = None
    let mut client_transparent = false
    for p in parts {
      if p.name == "file" {
        file_part = Some(p)
      } else if p.name == "transparent" {
        let v = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned().to_lower()
        if v == "1" || v == "true" {
          client_transparent = true
        }
      }
    }
    match file_part {
      None => {
        send_err(conn, 400, "缺少文件")
        return
      }
      Some(fp) => {
        if fp.data.length() == 0 {
          send_err(conn, 400, "缺少文件")
          return
        }
        if fp.data.length() > MAX_UPLOAD_BYTES {
          send_err(conn, 400, "文件超过 20MB 上限")
          return
        }
        let saved = save_upload(
          self.config.uploads_dir,
          fp.filename.unwrap_or("未命名文件"),
          fp.content_type,
          fp.data,
          client_transparent~,
        )
        send_created(conn, saved.to_json())
        return
      }
    }
  }

  // 17) /api/admin/*
  if rest.length() >= 2 && rest[0] == "admin" {
    if !user.is_admin {
      drain_body(body_reader)
      send_err(conn, 403, "forbidden")
      return
    }

    // 19a) /api/admin/backups
    if rest.length() == 2 && rest[1] == "backups" {
      if meth == @http.Get {
        let items = list_backups(self.config.data_dir)
        let obj : Map[String, Json] = Map([])
        obj["items"] = Json::array(items.map(b => b.to_json()))
        send_ok(conn, Json::object(obj))
        return
      }
      if meth == @http.Post {
        let entry = create_backup(
          self.store,
          self.config.data_dir,
          self.config.uploads_dir,
        )
        send_ok(conn, entry.to_json())
        return
      }
    }

    // 19b) /api/admin/backups/:name
    if rest.length() == 3 && rest[1] == "backups" {
      let name = rest[2]
      if meth == @http.Get {
        let full = match resolve_backup_path(self.config.data_dir, name) {
          Some(p) => p
          None => {
            send_err(conn, 404, "备份不存在")
            return
          }
        }
        let mime = if name.has_suffix(".zip") {
          "application/zip"
        } else {
          "application/octet-stream"
        }
        let token = self.downloads.create_file(name, full, mime~)
        let obj : Map[String, Json] = Map([])
        obj["url"] = Json::string("\{DOWNLOAD_URL_PREFIX}\{token}")
        send_ok(conn, Json::object(obj))
        return
      }
      if meth == @http.Post {
        let prev_owners = self.store.list_overdue_owner_ids() catch { _ => [] }
        let ok = restore_backup(
          self.store,
          self.config.data_dir,
          self.config.uploads_dir,
          name,
        )
        if !ok {
          send_err(conn, 404, "备份不存在")
          return
        }
        self.sync_all_overdue_badges(extra_user_ids=prev_owners)
        let obj : Map[String, Json] = Map([])
        obj["restored"] = Json::boolean(true)
        send_ok(conn, Json::object(obj))
        return
      }
      if meth == @http.Delete {
        let ok = delete_backup(self.config.data_dir, name)
        if !ok {
          send_err(conn, 404, "备份不存在")
          return
        }
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        send_ok(conn, Json::object(obj))
        return
      }
    }

    // 19c) /api/admin/options/:category
    if rest.length() == 3 && rest[1] == "options" {
      let category = rest[2]
      if !is_option_category(category) {
        send_err(conn, 404, "分类不存在")
        return
      }
      if meth == @http.Get {
        let rows = self.store.list_options(category, include_archived=true)
        let items : Array[Json] = []
        for o in rows {
          let usage = self.store.option_usage_count(category, o.value)
          items.push(o.to_json_with_usage(usage))
        }
        let obj : Map[String, Json] = Map([])
        obj["items"] = Json::array(items)
        send_ok(conn, Json::object(obj))
        return
      }
      if meth == @http.Post {
        let body = match read_json_obj_or_none(body_reader) {
          Some(m) => m
          None => {
            send_err(conn, 400, "请求体无效")
            return
          }
        }
        let label = json_str(body, "label", "").trim().to_owned()
        if label == "" {
          send_err(conn, 400, "名称必填")
          return
        }
        let tone = match json_opt_str(body, "tone") {
          Some(t) => t
          None => "gray"
        }
        if !is_option_tone(tone) {
          send_err(conn, 400, "颜色无效")
          return
        }
        let item = self.store.create_option(category, label, tone)
        send_created(conn, item.to_json())
        return
      }
    }

    // 19d) /api/admin/options/:category/:id
    if rest.length() == 4 && rest[1] == "options" {
      let category = rest[2]
      if !is_option_category(category) {
        send_err(conn, 404, "分类不存在")
        return
      }
      let id = match parse_id_seg(rest[3]) {
        Some(i) => i
        None => {
          send_err(conn, 404, "选项不存在")
          return
        }
      }
      match self.store.get_option(id) {
        Some(existing) if existing.category == category => ()
        _ => {
          send_err(conn, 404, "选项不存在")
          return
        }
      }
      if meth == @http.Patch {
        let body = match read_json_obj_or_none(body_reader) {
          Some(m) => m
          None => {
            send_err(conn, 400, "请求体无效")
            return
          }
        }
        if body.get("move") is Some(String(dir)) &&
          (dir == "up" || dir == "down") {
          let opt = self.store.move_option(id, dir)
          send_ok(conn, opt.to_json())
          return
        }
        if body.get("archived") is Some(True) {
          let opt = self.store.set_option_archived(id, true)
          send_ok(conn, opt.to_json())
          return
        }
        if body.get("archived") is Some(False) {
          let opt = self.store.set_option_archived(id, false)
          send_ok(conn, opt.to_json())
          return
        }
        let mut label : String? = None
        if body.contains("label") {
          let l = json_str(body, "label", "").trim().to_owned()
          if l == "" {
            send_err(conn, 400, "名称必填")
            return
          }
          label = Some(l)
        }
        let mut tone : String? = None
        if body.contains("tone") {
          let t = json_str(body, "tone", "")
          if !is_option_tone(t) {
            send_err(conn, 400, "颜色无效")
            return
          }
          tone = Some(t)
        }
        match self.store.update_option(id, label, tone) {
          Some(o) => send_ok(conn, o.to_json())
          None => send_err(conn, 404, "选项不存在")
        }
        return
      }
      if meth == @http.Delete {
        self.store.delete_option(id)
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        send_ok(conn, Json::object(obj))
        return
      }
    }

    // 19e) /api/admin/settings
    if rest.length() == 2 && rest[1] == "settings" {
      if meth == @http.Get {
        send_ok(conn, self.admin_settings_public_json())
        return
      }
      if meth == @http.Put {
        let body = match read_json_obj_or_none(body_reader) {
          Some(m) => m
          None => {
            send_err(conn, 400, "请求体无效")
            return
          }
        }
        if body.contains("bot_token") {
          let tok = json_str(body, "bot_token", "").trim().to_owned()
          if tok == "" {
            self.store.set_setting(SETTING_BOT_TOKEN, None)
            self.store.set_setting(SETTING_BOT_USERID, None)
          } else {
            match self.verify_bot_token(tok) {
              None => {
                send_err(
                  conn,
                  400,
                  "机器人 Token 无效或无法连接主程序，请检查后重试",
                )
                return
              }
              Some((uid, nick)) => {
                self.store.set_setting(SETTING_BOT_TOKEN, Some(tok))
                self.store.set_setting(SETTING_BOT_USERID, Some(uid.to_string()))
                self.store.set_setting(SETTING_BOT_NAME, Some(nick))
              }
            }
          }
        }
        if body.contains("bot_name") {
          let name = json_str(body, "bot_name", "").trim().to_owned()
          let char_len = name.iter().count()
          if char_len < 2 || char_len > 20 {
            send_err(conn, 400, "机器人名称需 2-20 个字符")
            return
          }
          self.store.set_setting(SETTING_BOT_NAME, Some(name))
          let cfg = self.store.get_bot_config()
          if cfg.userid is Some(uid) && uid > 0 {
            let _ = self.rename_bot(
              uid,
              name,
              @plugin_kit.extract_bearer_token(headers),
            )
          }
        }
        if body.contains("notify_enabled") {
          let en = json_bool(body, "notify_enabled", true)
          self.store.set_setting(
            SETTING_NOTIFY_ENABLED,
            Some(if en { "1" } else { "0" }),
          )
        }
        send_ok(conn, self.admin_settings_public_json())
        return
      }
    }

    // 19f) POST /api/admin/run-reminder
    if rest.length() == 2 && rest[1] == "run-reminder" && meth == @http.Post {
      let res = self.run_follow_reminder()
      send_ok(conn, res.to_json())
      return
    }
  }

  send_err(conn, 404, "not found")
}

// ============================================================
// Main Request Dispatcher & Server Entrypoint
// ============================================================

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (pathname, query) = @plugin_kit.parse_target(req.path)

  match normalize_api_path(pathname) {
    Some(api_path) => {
      if req.meth == @http.Options {
        let h : Map[@http.CaseInsensitiveString, String] = Map([])
        h[@http.CaseInsensitiveString("Allow")] = "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS"
        @plugin_kit.send_text(conn, 204, "", extra_headers=h)
        return
      }
      self.handle_api(req, api_path, query, body_reader, conn) catch {
        err => send_api_fail(conn, @plugin_kit.to_api_fail(err))
      }
    }
    None =>
      if req.meth == @http.Get || req.meth == @http.Head {
        serve_crm_static(
          self.config.static_dir,
          pathname,
          req.meth == @http.Head,
          req.headers,
          conn,
        )
      } else {
        drain_body(body_reader)
        send_err(conn, 404, "not found")
      }
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body, conn) => self.handle_request(req, body, conn)) catch {
    e => println("[crm] HTTP server stopped: \{@debug.to_string(e)}")
  }
}
