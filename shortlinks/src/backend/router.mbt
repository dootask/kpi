///|
/// Shared application state and HTTP router for the Shortlinks MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut health_check_hook : ((String) -> (String, Int32, String))?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path, skip_seed=config.skip_seed)
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.admin_user_ids,
    dev_bypass_auth=config.dev_bypass_auth,
  )
  { config, store, auth, auth_hook: None, health_check_hook: None }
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
pub fn AppState::set_health_check_hook(
  self : AppState,
  hook : ((String) -> (String, Int32, String))?,
) -> Unit {
  self.health_check_hook = hook
}

///|
async fn drain_body(body_reader : &@io.Reader) -> Unit {
  let _ = body_reader.read_all() catch { _ => return }
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int32 = 2 * 1024 * 1024,
) -> Map[String, Json] raise @plugin_kit.ApiFail {
  let raw = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  if raw.length() == 0 {
    return Map([])
  }
  let text = @utf8.decode(raw) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体编码无效")
  }
  let trimmed = text.trim().to_owned()
  if trimmed == "" {
    return Map([])
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体 JSON 格式无效")
  }
  match parsed {
    Object(m) => m
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体须为 JSON 对象")
  }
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
  obj["error"] = Json::string(code)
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
  obj["error"] = Json::string(code)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn send_redirect(
  conn : @http.ServerConnection,
  location : String,
  is_head~ : Bool = false,
) -> Unit {
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("Location")] = location
  headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
  @plugin_kit.send_text(conn, 302, "", extra_headers=headers, is_head~)
}

///|
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  key : String,
) -> String {
  match headers.get(@http.CaseInsensitiveString(key)) {
    Some(v) => v
    None => ""
  }
}

///|
async fn AppState::authenticate(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser raise @plugin_kit.ApiFail {
  if self.auth_hook is Some(hook) {
    let tok = match @plugin_kit.extract_bearer_token(headers) {
      Some(t) => t
      None => ""
    }
    match hook(tok) {
      Some(u) => return u
      None => raise @plugin_kit.Unauthorized("缺少有效身份凭证")
    }
  }
  let ctx = self.auth.authenticate(headers)
  {
    userid: ctx.userid,
    nickname: ctx.nickname,
    email: ctx.email,
    userimg: ctx.userimg,
    is_admin: ctx.is_admin,
    token: ctx.token,
  }
}

///|
fn normalize_route_path(pathname : String) -> String {
  let decoded = @plugin_kit.url_decode(pathname)
  if decoded == "/apps/shortlinks" || decoded == "/apps/shortlinks/" {
    return "/"
  }
  if decoded.has_prefix("/apps/shortlinks/") {
    return "/" + decoded[17:].to_owned()
  }
  decoded
}

///|
fn build_public_redirect_url(
  code : String,
  query : Map[String, String],
) -> String {
  let passthrough_keys = [
    "embed", "hideHeader", "theme", "lang", "utm_source", "utm_medium",
    "utm_campaign", "utm_term", "utm_content",
  ]
  let pairs : Array[String] = []
  for k in passthrough_keys {
    match query.get(k) {
      Some(v) if v.trim().to_owned() != "" =>
        pairs.push("\{k}=\{@plugin_kit.url_encode(v.trim().to_owned())}")
      _ => ()
    }
  }
  let base = "/apps/shortlinks/p/\{@plugin_kit.url_encode(code)}"
  if pairs.length() == 0 {
    base
  } else {
    base + "?" + pairs.join("&")
  }
}

///|
/// Generate a clean deterministic decorative QR SVG for demo seed cards (zero external requests).
fn render_sample_qr_svg(slot : String) -> String {
  let accent = if slot.contains("east") {
    "#1FA97C"
  } else if slot.contains("south") {
    "#2F7AE5"
  } else if slot.contains("north") {
    "#6366F1"
  } else if slot.contains("checkin") {
    "#1C6BD5"
  } else {
    "#1F2329"
  }
  let hash = @plugin_kit.sha256_hex(@utf8.encode("sample-qr:" + slot))
  let sb = StringBuilder()
  sb.write_string(
    "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 210 210\" fill=\"none\">",
  )
  sb.write_string("<rect width=\"210\" height=\"210\" rx=\"16\" fill=\"#FFFFFF\"/>")
  // 3 Finder patterns
  sb.write_string(
    "<rect x=\"16\" y=\"16\" width=\"48\" height=\"48\" rx=\"8\" stroke=\"\{accent}\" stroke-width=\"8\"/>",
  )
  sb.write_string(
    "<rect x=\"30\" y=\"30\" width=\"20\" height=\"20\" rx=\"4\" fill=\"\{accent}\"/>",
  )
  sb.write_string(
    "<rect x=\"146\" y=\"16\" width=\"48\" height=\"48\" rx=\"8\" stroke=\"\{accent}\" stroke-width=\"8\"/>",
  )
  sb.write_string(
    "<rect x=\"160\" y=\"30\" width=\"20\" height=\"20\" rx=\"4\" fill=\"\{accent}\"/>",
  )
  sb.write_string(
    "<rect x=\"16\" y=\"146\" width=\"48\" height=\"48\" rx=\"8\" stroke=\"\{accent}\" stroke-width=\"8\"/>",
  )
  sb.write_string(
    "<rect x=\"30\" y=\"160\" width=\"20\" height=\"20\" rx=\"4\" fill=\"\{accent}\"/>",
  )
  // Deterministic data modules from hash
  let mut bit_idx = 0
  for row in 0..<15 {
    for col in 0..<15 {
      let in_tl = row < 5 && col < 5
      let in_tr = row < 5 && col >= 10
      let in_bl = row >= 10 && col < 5
      if in_tl || in_tr || in_bl {
        continue
      }
      let hex_char = hash[bit_idx % hash.length()].to_int()
      bit_idx += 1
      if (hex_char + row * 3 + col * 5) % 2 == 0 {
        let x = 18 + col * 12
        let y = 18 + row * 12
        sb.write_string(
          "<rect x=\"\{x}\" y=\"\{y}\" width=\"9\" height=\"9\" rx=\"2.5\" fill=\"#1F2329\"/>",
        )
      }
    }
  }
  sb.write_string("</svg>")
  sb.to_string()
}

///|
fn public_link_view_json(
  link : ShortLinkRecord,
  status : String,
  active_item : LiveItem?,
  resolved_target : String,
  all_cards_full~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["status"] = Json::string(status)
  m["code"] = Json::string(link.code)
  m["title"] = Json::string(link.title)
  m["mode"] = Json::string(link.mode)
  m["routingMode"] = Json::string(link.routing_mode)
  m["announcement"] = Json::string(link.announcement)
  m["rotationMode"] = Json::string(link.rotation_mode)
  m["startsAt"] = Json::string(link.starts_at)
  m["expiresAt"] = Json::string(link.expires_at)
  m["maxClicks"] = Json::number(link.max_clicks.to_double())
  m["clickCount"] = Json::number(link.click_count.to_double())
  m["allCardsFull"] = Json::boolean(all_cards_full)
  if resolved_target != "" {
    m["targetUrl"] = Json::string(resolved_target)
  }
  match active_item {
    Some(it) => m["activeItem"] = it.to_public_json()
    None => ()
  }
  Json::object(m)
}

///|
async fn AppState::resolve_redirect_target(
  _self : AppState,
  link : ShortLinkRecord,
  ua : String,
) -> (String, String) {
  if link.routing_mode == "device" {
    return (resolve_device_target(link, ua), "")
  }
  if link.routing_mode == "ab_split" && link.ab_variants.length() > 0 {
    let raw = @plugin_kit.random_bytes(4)
    let mut num : Int32 = 0
    for i in 0..<raw.length() {
      num = (num * 251 + raw[i].to_int()) & 0x3fffffff
    }
    match select_ab_variant(link.ab_variants, num) {
      Some(v) => return (v.target_url, v.id)
      None => ()
    }
  }
  (link.target_url, "")
}

///|
/// Probe a single URL with SSRF guard and 4s timeout.
pub async fn AppState::probe_url_health(
  self : AppState,
  raw_url : String,
) -> (String, Int32, String) noraise {
  let valid_url = match @plugin_kit.check_ssrf_url(raw_url, block_private=true) {
    Ok(u) => u
    Err(_) => return ("broken", 0, "安全策略拦截：非公网合法地址")
  }
  if self.health_check_hook is Some(hook) {
    return hook(valid_url)
  }
  let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
  hdrs[@http.CaseInsensitiveString("User-Agent")] = "Shortlinks-HealthCheck/1.0"
  hdrs[@http.CaseInsensitiveString("Accept")] = "*/*"
  let result : (String, Int32, String)? = @async.with_timeout_opt(4000, () => {
    let (res, _) = @http.request(valid_url, @http.Head, hdrs, b"") catch {
      _ => {
        let (gres, gclient) = @http.get_stream(valid_url, headers=hdrs) catch {
          _ => return ("broken", 0, "无法连接目标服务器")
        }
        gclient.close()
        if gres.code >= 200 && gres.code < 400 {
          return ("ok", gres.code, "")
        } else {
          return ("broken", gres.code, "HTTP \{gres.code}")
        }
      }
    }
    if res.code == 405 || res.code == 501 {
      let (gres, gclient) = @http.get_stream(valid_url, headers=hdrs) catch {
        _ => return ("broken", res.code, "HTTP \{res.code}")
      }
      gclient.close()
      if gres.code >= 200 && gres.code < 400 {
        return ("ok", gres.code, "")
      } else {
        return ("broken", gres.code, "HTTP \{gres.code}")
      }
    }
    if res.code >= 200 && res.code < 400 {
      ("ok", res.code, "")
    } else {
      ("broken", res.code, "HTTP \{res.code}")
    }
  }) catch {
    _ => Some(("broken", 0, "连接异常"))
  }
  match result {
    Some(r) => r
    None => ("broken", 0, "探测超时 (4s)")
  }
}

///|
fn collect_link_probe_urls(link : ShortLinkRecord) -> Array[String] {
  let urls : Array[String] = []
  let push_unique = fn(u : String) {
    let t = u.trim().to_owned()
    if t != "" && !urls.contains(t) {
      urls.push(t)
    }
  }
  push_unique(link.target_url)
  if link.mode == "redirect" && link.routing_mode == "device" {
    push_unique(link.device_rules.ios)
    push_unique(link.device_rules.android)
    push_unique(link.device_rules.desktop)
  } else if link.mode == "redirect" && link.routing_mode == "ab_split" {
    for v in link.ab_variants {
      push_unique(v.target_url)
    }
  }
  urls
}

///|
pub async fn AppState::check_link_health(
  self : AppState,
  link : ShortLinkRecord,
) -> ShortLinkRecord raise @plugin_kit.ApiFail {
  let urls = collect_link_probe_urls(link)
  let checked_at = @plugin_kit.now_iso()
  if urls.length() == 0 {
    return self.store.update_health_status(link.id, "ok", 200, checked_at, "")
  }
  let mut final_status = "ok"
  let mut final_code : Int32 = 200
  let mut final_err = ""
  for u in urls {
    let (st, code, err) = self.probe_url_health(u)
    final_code = code
    if st != "ok" {
      final_status = "broken"
      final_err = if urls.length() > 1 { "\{err} (\{u})" } else { err }
      break
    }
  }
  self.store.update_health_status(
    link.id,
    final_status,
    final_code,
    checked_at,
    final_err,
  )
}

///|
pub async fn AppState::patrol_links_health(
  self : AppState,
  limit~ : Int32 = 50,
) -> (Int32, Int32, Int32, Array[ShortLinkRecord]) raise @plugin_kit.ApiFail {
  let all = self.store.list_links()
  let mut checked : Int32 = 0
  let mut ok_cnt : Int32 = 0
  let mut broken_cnt : Int32 = 0
  let updated_links : Array[ShortLinkRecord] = []
  for link in all {
    if !link.enabled {
      continue
    }
    if checked >= limit {
      break
    }
    let urls = collect_link_probe_urls(link)
    if urls.length() == 0 {
      continue
    }
    // Skip links whose primary target is SSRF-blocked during periodic patrol
    if @plugin_kit.check_ssrf_url(urls[0], block_private=true) is Err(_) {
      continue
    }
    let updated = self.check_link_health(link)
    checked += 1
    if updated.health_status == "ok" {
      ok_cnt += 1
    } else if updated.health_status == "broken" {
      broken_cnt += 1
    }
    updated_links.push(updated)
  }
  (checked, ok_cnt, broken_cnt, updated_links)
}

///|
fn query_flag_true(query : Map[String, String], key : String) -> Bool {
  match query.get(key) {
    Some(v) => {
      let l = v.trim().to_owned().to_lower()
      l == "1" || l == "true" || l == "yes"
    }
    None => false
  }
}

///|
async fn AppState::generate_unique_code(self : AppState) -> String {
  let alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
  for _attempt in 0..<10 {
    let raw = @plugin_kit.random_bytes(6)
    let sb = StringBuilder()
    for i in 0..<6 {
      let b = if i < raw.length() { raw[i].to_int() } else { i * 17 }
      let idx = b % alphabet.length()
      sb.write_char(Int::unsafe_to_char(alphabet[idx].to_int()))
    }
    let candidate = sb.to_string()
    let exists = self.store.code_exists(candidate) catch { _ => false }
    if !exists {
      return candidate
    }
  }
  "sl" + @plugin_kit.random_hex(4)
}

///|
fn can_manage_link(user : AuthUser, link : ShortLinkRecord) -> Bool {
  user.is_admin || link.created_by == 0 || link.created_by == user.userid
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = normalize_route_path(raw_path)
  let segs = @plugin_kit.split_path_segments(path)
  let is_head = req.meth == @http.Head

  // CORS preflight support for embedded widgets if needed
  if req.meth == @http.Options {
    drain_body(body_reader)
    let headers : Map[@http.CaseInsensitiveString, String] = Map([])
    headers[@http.CaseInsensitiveString("Allow")] = "GET, POST, PUT, DELETE, OPTIONS"
    @plugin_kit.send_text(conn, 204, "", extra_headers=headers)
    return
  }

  try {
    // 1. Public Short Link Redirect: GET /r/:code
    if segs.length() == 2 &&
      segs[0] == "r" &&
      (req.meth == @http.Get || is_head) {
      drain_body(body_reader)
      let code = segs[1].trim().to_owned().to_lower()
      match self.store.get_link_by_code(code) {
        None => {
          send_redirect(conn, build_public_redirect_url(code, query), is_head~)
          return
        }
        Some(link) => {
          let now_ms = @plugin_kit.now_ms()
          let status = compute_link_status(link, now_ms)
          // Direct 302 redirect only for active, unlocked redirect links
          if status == "active" &&
            link.mode == "redirect" &&
            link.passcode_hash == "" &&
            (link.target_url != "" || link.ab_variants.length() > 0) {
            let ua = header_val(req.headers, "user-agent")
            let (resolved_url, variant_id) = self.resolve_redirect_target(
              link,
              ua,
            )
            let final_url = merge_redirect_utm(resolved_url, query)
            if !is_head {
              let meta = extract_click_meta(
                ua,
                header_val(req.headers, "referer"),
                query,
                final_url,
              )
              let ev_id = "ck-" + @plugin_kit.random_hex(10)
              self.store.record_click(ev_id, link.id, "", meta, variant_id~)
            }
            send_redirect(conn, final_url, is_head~)
            return
          }
          // Live QR, passcode-protected, or unavailable -> redirect to SPA public page /p/:code
          send_redirect(
            conn,
            build_public_redirect_url(link.code, query),
            is_head~,
          )
          return
        }
      }
    }

    // 2. Non-API routes -> Static SPA hosting (including /p/:code and /assets/*)
    if segs.length() == 0 || segs[0] != "api" {
      drain_body(body_reader)
      @plugin_kit.serve_static_with_headers(
        self.config.static_dir,
        "/apps/shortlinks",
        raw_path,
        is_head,
        req.headers,
        conn,
      )
      return
    }

    // 3. Public Health Check: GET /api/health
    if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
      drain_body(body_reader)
      let m : Map[String, Json] = Map([])
      m["status"] = Json::string("ok")
      m["service"] = Json::string("shortlinks")
      m["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // 4. Public Sample QR SVG for seeded demo cards: GET /api/public/sample-qr/:slot
    if segs.length() == 4 &&
      segs[1] == "public" &&
      segs[2] == "sample-qr" &&
      (req.meth == @http.Get || is_head) {
      drain_body(body_reader)
      let svg = render_sample_qr_svg(segs[3])
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=86400"
      @plugin_kit.send_text(
        conn,
        200,
        svg,
        content_type="image/svg+xml; charset=utf-8",
        extra_headers=extra,
        is_head~,
      )
      return
    }

    // 5. Public Uploaded QR Image Serving: GET /api/uploads/:filename
    if segs.length() == 3 &&
      segs[1] == "uploads" &&
      (req.meth == @http.Get || is_head) {
      drain_body(body_reader)
      let filename = segs[2]
      if !@plugin_kit.is_safe_relative_path(filename) ||
        filename.contains("/") ||
        filename.contains("..") {
        send_err_code(conn, 400, "INVALID_PATH", "非法文件路径")
        return
      }
      let full_path = "\{self.config.uploads_dir}/\{filename}"
      let exists = @fs.exists(full_path) catch { _ => false }
      if !exists {
        send_err_code(conn, 404, "NOT_FOUND", "图片不存在")
        return
      }
      let data = @fs.read_file(full_path).binary() catch {
        _ => {
          send_err_code(conn, 404, "NOT_FOUND", "无法读取图片")
          return
        }
      }
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=31536000, immutable"
      extra[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
      @plugin_kit.send_bytes(
        conn,
        200,
        data,
        content_type=@plugin_kit.mime_for_path(filename),
        extra_headers=extra,
        is_head~,
      )
      return
    }

    // 6. Public Link Metadata / Live QR Landing: GET /api/public/links/:code
    if segs.length() == 4 &&
      segs[1] == "public" &&
      segs[2] == "links" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let code = segs[3].trim().to_owned().to_lower()
      let is_preview = match query.get("preview") {
        Some("1") | Some("true") => true
        _ => false
      }
      match self.store.get_link_by_code(code) {
        None => {
          let m : Map[String, Json] = Map([])
          m["status"] = Json::string("not_found")
          m["code"] = Json::string(code)
          @plugin_kit.send_json(conn, 200, Json::object(m))
          return
        }
        Some(link) => {
          let now_ms = @plugin_kit.now_ms()
          let status = compute_link_status(link, now_ms)
          if status != "active" {
            @plugin_kit.send_json(
              conn,
              200,
              public_link_view_json(link, status, None, ""),
            )
            return
          }
          if link.passcode_hash != "" {
            @plugin_kit.send_json(
              conn,
              200,
              public_link_view_json(link, "passcode_required", None, ""),
            )
            return
          }
          if link.mode == "live_qr" {
            let (active_item, all_cards_full) = self.store.select_live_item(
              link,
              advance=!is_preview,
            )
            let item_id = match active_item {
              Some(it) => it.id
              None => ""
            }
            if !is_preview {
              let meta = extract_click_meta(
                header_val(req.headers, "user-agent"),
                header_val(req.headers, "referer"),
                query,
                link.target_url,
              )
              let ev_id = "ck-" + @plugin_kit.random_hex(10)
              self.store.record_click(ev_id, link.id, item_id, meta)
            }
            @plugin_kit.send_json(
              conn,
              200,
              public_link_view_json(
                link,
                "active",
                active_item,
                link.target_url,
                all_cards_full~,
              ),
            )
            return
          }
          // Redirect mode opened via /p/:code directly
          let ua = header_val(req.headers, "user-agent")
          let (resolved_url, variant_id) = self.resolve_redirect_target(
            link,
            ua,
          )
          let final_url = merge_redirect_utm(resolved_url, query)
          if !is_preview {
            let meta = extract_click_meta(
              ua,
              header_val(req.headers, "referer"),
              query,
              final_url,
            )
            let ev_id = "ck-" + @plugin_kit.random_hex(10)
            self.store.record_click(ev_id, link.id, "", meta, variant_id~)
          }
          @plugin_kit.send_json(
            conn,
            200,
            public_link_view_json(link, "active", None, final_url),
          )
          return
        }
      }
    }

    // 7. Public Passcode Verify: POST /api/public/links/:code/verify
    if segs.length() == 5 &&
      segs[1] == "public" &&
      segs[2] == "links" &&
      segs[4] == "verify" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let code = segs[3].trim().to_owned().to_lower()
      let passcode = json_str(body, "passcode", "")
      let link = match self.store.get_link_by_code(code) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
      }
      let now_ms = @plugin_kit.now_ms()
      let status = compute_link_status(link, now_ms)
      if status != "active" {
        @plugin_kit.send_json(
          conn,
          200,
          public_link_view_json(link, status, None, ""),
        )
        return
      }
      if !verify_passcode_hash(link.passcode_hash, passcode) {
        send_err_code(conn, 403, "INVALID_PASSCODE", "访问口令错误，请重试")
        return
      }
      if link.mode == "live_qr" {
        let (active_item, all_cards_full) = self.store.select_live_item(
          link,
          advance=true,
        )
        let item_id = match active_item {
          Some(it) => it.id
          None => ""
        }
        let meta = extract_click_meta(
          header_val(req.headers, "user-agent"),
          header_val(req.headers, "referer"),
          query,
          link.target_url,
        )
        let ev_id = "ck-" + @plugin_kit.random_hex(10)
        self.store.record_click(ev_id, link.id, item_id, meta)
        @plugin_kit.send_json(
          conn,
          200,
          public_link_view_json(
            link,
            "active",
            active_item,
            link.target_url,
            all_cards_full~,
          ),
        )
        return
      }
      let ua = header_val(req.headers, "user-agent")
      let (resolved_url, variant_id) = self.resolve_redirect_target(link, ua)
      let final_url = merge_redirect_utm(resolved_url, query)
      let meta = extract_click_meta(
        ua,
        header_val(req.headers, "referer"),
        query,
        final_url,
      )
      let ev_id = "ck-" + @plugin_kit.random_hex(10)
      self.store.record_click(ev_id, link.id, "", meta, variant_id~)
      @plugin_kit.send_json(
        conn,
        200,
        public_link_view_json(link, "active", None, final_url),
      )
      return
    }

    // --- Authenticated Workspace API ---
    let user = self.authenticate(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let m : Map[String, Json] = Map([])
      m["user"] = user.to_json()
      m["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
        _ => query.get("q").unwrap_or("").trim().to_owned()
      }
      let limit = parse_search_non_neg_int(
        query.get("limit").unwrap_or("10"),
        10,
      )
      let offset = parse_search_non_neg_int(
        query.get("cursor").unwrap_or("0"),
        0,
      )
      let lang = header_val(req.headers, "accept-language")
        .trim()
        .to_owned()
        .to_lower()
      let is_en = lang.has_prefix("en")
      let res = self.store.unified_search(
        user,
        raw_term,
        limit~,
        cursor=offset,
        is_en~,
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }

    // GET /api/links
    if segs.length() == 2 && segs[1] == "links" && req.meth == @http.Get {
      drain_body(body_reader)
      let all = self.store.list_links()
      let now_ms = @plugin_kit.now_ms()
      let search = match query.get("search") {
        Some(v) => v.trim().to_owned().to_lower()
        None => ""
      }
      let mode_filter = match query.get("mode") {
        Some(v) => v.trim().to_owned().to_lower()
        None => "all"
      }
      let status_filter = match query.get("status") {
        Some(v) => v.trim().to_owned().to_lower()
        None => "all"
      }
      let group_filter = match query.get("group") {
        Some(v) => v.trim().to_owned()
        None => ""
      }
      let tag_filter = match query.get("tag") {
        Some(v) => v.trim().to_owned()
        None => ""
      }
      let risk_filter = match query.get("risk") {
        Some(v) => v.trim().to_owned().to_lower()
        None => "all"
      }

      let groups : Array[String] = []
      let tags : Array[String] = []
      let mut total_clicks : Int32 = 0
      let mut today_clicks : Int32 = 0
      let mut active_live_qr : Int32 = 0
      let mut active_count : Int32 = 0
      let mut risk_total : Int32 = 0
      let mut broken_count : Int32 = 0
      let mut expiring_count : Int32 = 0
      let mut quota_high_count : Int32 = 0
      let mut low_cards_count : Int32 = 0

      let filtered : Array[Json] = []
      for link in all {
        let st = compute_link_status(link, now_ms)
        let risks = compute_link_risks(link, now_ms)
        if risks.length() > 0 {
          risk_total += 1
          if risks.contains("broken") {
            broken_count += 1
          }
          if risks.contains("expiring") {
            expiring_count += 1
          }
          if risks.contains("quota_high") {
            quota_high_count += 1
          }
          if risks.contains("low_cards") {
            low_cards_count += 1
          }
        }
        total_clicks += link.click_count
        today_clicks += link.today_clicks
        if st == "active" {
          active_count += 1
          if link.mode == "live_qr" {
            active_live_qr += 1
          }
        }
        if link.group_name != "" && !groups.contains(link.group_name) {
          groups.push(link.group_name)
        }
        for tg in link.tags {
          if !tags.contains(tg) {
            tags.push(tg)
          }
        }

        if mode_filter != "" && mode_filter != "all" && link.mode != mode_filter {
          continue
        }
        if status_filter != "" && status_filter != "all" {
          if status_filter == "expired" {
            if st != "expired" && st != "limit_reached" && st != "scheduled" {
              continue
            }
          } else if st != status_filter {
            continue
          }
        }
        if risk_filter != "" && risk_filter != "all" {
          if risk_filter == "any" {
            if risks.length() == 0 {
              continue
            }
          } else if !risks.contains(risk_filter) {
            continue
          }
        }
        if group_filter != "" &&
          group_filter != "all" &&
          link.group_name != group_filter {
          continue
        }
        if tag_filter != "" &&
          tag_filter != "all" &&
          !link.tags.contains(tag_filter) {
          continue
        }
        if search != "" {
          let in_title = link.title.to_lower().contains(search)
          let in_code = link.code.to_lower().contains(search)
          let in_url = link.target_url.to_lower().contains(search)
          let in_group = link.group_name.to_lower().contains(search)
          let mut in_tag = false
          for tg in link.tags {
            if tg.to_lower().contains(search) {
              in_tag = true
              break
            }
          }
          if !in_title && !in_code && !in_url && !in_group && !in_tag {
            continue
          }
        }
        filtered.push(link.to_json(now_ms))
      }

      let kpi : Map[String, Json] = Map([])
      kpi["totalLinks"] = Json::number(all.length().to_double())
      kpi["activeLinks"] = Json::number(active_count.to_double())
      kpi["totalClicks"] = Json::number(total_clicks.to_double())
      kpi["todayClicks"] = Json::number(today_clicks.to_double())
      kpi["activeLiveQr"] = Json::number(active_live_qr.to_double())

      let alerts : RiskAlertSummary = {
        total: risk_total,
        broken_count,
        expiring_count,
        quota_high_count,
        low_cards_count,
      }

      let res : Map[String, Json] = Map([])
      res["links"] = Json::array(filtered)
      res["kpi"] = Json::object(kpi)
      res["alerts"] = alerts.to_json()
      res["groups"] = Json::array(groups.map(fn(s) { Json::string(s) }))
      res["tags"] = Json::array(tags.map(fn(s) { Json::string(s) }))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/links/batch — Batch create short links from CSV or JSON items
    if segs.length() == 3 &&
      segs[1] == "links" &&
      segs[2] == "batch" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=4 * 1024 * 1024)
      let rows = parse_batch_payload(body)
      if rows.length() == 0 {
        raise @plugin_kit.BadRequest("EMPTY_BATCH", "未解析到有效的导入记录")
      }
      if rows.length() > 200 {
        raise @plugin_kit.BadRequest("BATCH_TOO_LARGE", "单次批量导入最多支持 200 条记录")
      }
      let now_ms = @plugin_kit.now_ms()
      let created_json : Array[Json] = []
      let failed_json : Array[Json] = []
      let batch_codes : Array[String] = []
      for item in rows {
        try {
          if item.title == "" {
            raise @plugin_kit.BadRequest("TITLE_REQUIRED", "标题不能为空")
          }
          let valid_url = validate_target_url(item.target_url)
          let utm_map : Map[String, String] = Map([])
          if item.utm_source != "" {
            utm_map["utm_source"] = item.utm_source
          }
          if item.utm_medium != "" {
            utm_map["utm_medium"] = item.utm_medium
          }
          if item.utm_campaign != "" {
            utm_map["utm_campaign"] = item.utm_campaign
          }
          let final_url = merge_redirect_utm(valid_url, utm_map)
          let final_code = if item.code != "" {
            let nc = normalize_short_code(item.code)
            if batch_codes.contains(nc) {
              raise @plugin_kit.Conflict("DUPLICATE_IN_BATCH", "短码「\{nc}」在本次导入中重复")
            }
            nc
          } else {
            self.generate_unique_code()
          }
          let id = "sl-" + @plugin_kit.random_hex(10)
          let payload : LinkPayload = {
            title: item.title,
            code: final_code,
            mode: "redirect",
            routing_mode: "direct",
            target_url: final_url,
            device_rules: DeviceRules::default(),
            ab_variants: [],
            group_name: item.group_name,
            tags: item.tags,
            enabled: true,
            passcode: "",
            clear_passcode: false,
            starts_at: "",
            expires_at: "",
            max_clicks: 0,
            rotation_mode: "manual",
            announcement: "",
            qr_style: QrStyle::default(),
            note: "",
            live_items: [],
            has_live_items: false,
          }
          let created = self.store.create_link(id, final_code, payload, user)
          batch_codes.push(created.code)
          created_json.push(created.to_json(now_ms))
        } catch {
          e => {
            let api_err = @plugin_kit.to_api_fail(e)
            let fm : Map[String, Json] = Map([])
            fm["row"] = Json::number(item.row.to_double())
            fm["title"] = Json::string(item.title)
            fm["code"] = Json::string(item.code)
            fm["targetUrl"] = Json::string(item.target_url)
            fm["errorCode"] = Json::string(@plugin_kit.api_fail_code(api_err))
            fm["message"] = Json::string(@plugin_kit.api_fail_message(api_err))
            failed_json.push(Json::object(fm))
          }
        }
      }
      let res : Map[String, Json] = Map([])
      res["total"] = Json::number(rows.length().to_double())
      res["createdCount"] = Json::number(created_json.length().to_double())
      res["failedCount"] = Json::number(failed_json.length().to_double())
      res["created"] = Json::array(created_json)
      res["failed"] = Json::array(failed_json)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/links/check-health — Bulk health check for enabled links
    if segs.length() == 3 &&
      segs[1] == "links" &&
      segs[2] == "check-health" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let (checked, ok_cnt, broken_cnt, updated_links) = self.patrol_links_health()
      let now_ms = @plugin_kit.now_ms()
      let res : Map[String, Json] = Map([])
      res["checked"] = Json::number(checked.to_double())
      res["ok"] = Json::number(ok_cnt.to_double())
      res["broken"] = Json::number(broken_cnt.to_double())
      res["links"] = Json::array(
        updated_links.map(fn(l) { l.to_json(now_ms) }),
      )
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/links
    if segs.length() == 2 && segs[1] == "links" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let payload = parse_link_payload(body)
      let id = "sl-" + @plugin_kit.random_hex(10)
      let code = if payload.code != "" {
        payload.code
      } else {
        self.generate_unique_code()
      }
      let created = self.store.create_link(id, code, payload, user)
      let res : Map[String, Json] = Map([])
      res["link"] = created.to_json(@plugin_kit.now_ms())
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET /api/links/:id
    if segs.length() == 3 && segs[1] == "links" && req.meth == @http.Get {
      drain_body(body_reader)
      let link = match self.store.get_link_by_id(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
      }
      let history = self.store.list_history(link.id)
      let res : Map[String, Json] = Map([])
      res["link"] = link.to_json(@plugin_kit.now_ms())
      res["history"] = Json::array(history.map(fn(h) { h.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT /api/links/:id
    if segs.length() == 3 && segs[1] == "links" && req.meth == @http.Put {
      let body = read_optional_json_object(body_reader)
      let existing = match self.store.get_link_by_id(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
      }
      if !can_manage_link(user, existing) {
        raise @plugin_kit.Forbidden("无权修改他人的短链记录")
      }
      let payload = parse_link_payload(body)
      let hist_id = "hist-" + @plugin_kit.random_hex(10)
      let updated = self.store.update_link(segs[2], payload, user, hist_id)
      let history = self.store.list_history(updated.id)
      let res : Map[String, Json] = Map([])
      res["link"] = updated.to_json(@plugin_kit.now_ms())
      res["history"] = Json::array(history.map(fn(h) { h.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/links/:id
    if segs.length() == 3 && segs[1] == "links" && req.meth == @http.Delete {
      drain_body(body_reader)
      let existing = match self.store.get_link_by_id(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
      }
      if !can_manage_link(user, existing) {
        raise @plugin_kit.Forbidden("无权删除他人的短链记录")
      }
      self.store.delete_link(segs[2])
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/links/:id/toggle
    if segs.length() == 4 &&
      segs[1] == "links" &&
      segs[3] == "toggle" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let existing = match self.store.get_link_by_id(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
      }
      if !can_manage_link(user, existing) {
        raise @plugin_kit.Forbidden("无权修改他人的短链状态")
      }
      let next_enabled = match body.get("enabled") {
        Some(True) => true
        Some(False) => false
        _ => !existing.enabled
      }
      let updated = self.store.toggle_link(segs[2], next_enabled)
      let res : Map[String, Json] = Map([])
      res["link"] = updated.to_json(@plugin_kit.now_ms())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/links/:id/check-health
    if segs.length() == 4 &&
      segs[1] == "links" &&
      segs[3] == "check-health" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let existing = match self.store.get_link_by_id(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
      }
      let updated = self.check_link_health(existing)
      let res : Map[String, Json] = Map([])
      res["link"] = updated.to_json(@plugin_kit.now_ms())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/links/:id/analytics
    if segs.length() == 4 &&
      segs[1] == "links" &&
      segs[3] == "analytics" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let link = match self.store.get_link_by_id(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
      }
      let days = match query.get("days") {
        Some(v) => @string.parse_int(v) catch { _ => 14 }
        None => 14
      }
      let exclude_bots = query_flag_true(query, "excludeBots")
      let data = self.store.get_analytics(link_id=link.id, days~, exclude_bots~)
      @plugin_kit.send_json(conn, 200, data.to_json())
      return
    }

    // GET /api/links/:id/export.csv
    if segs.length() == 4 &&
      segs[1] == "links" &&
      segs[3] == "export.csv" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let link = match self.store.get_link_by_id(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
      }
      let exclude_bots = query_flag_true(query, "excludeBots")
      let csv = self.store.export_clicks_csv(link_id=link.id, exclude_bots~)
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
        "attachment",
        "shortlinks-\{link.code}-clicks.csv",
      )
      extra[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
      @plugin_kit.send_text(
        conn,
        200,
        csv,
        content_type="text/csv; charset=utf-8",
        extra_headers=extra,
      )
      return
    }

    // GET /api/analytics/overview
    if segs.length() == 3 &&
      segs[1] == "analytics" &&
      segs[2] == "overview" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let days = match query.get("days") {
        Some(v) => @string.parse_int(v) catch { _ => 14 }
        None => 14
      }
      let exclude_bots = query_flag_true(query, "excludeBots")
      let data = self.store.get_analytics(days~, exclude_bots~)
      @plugin_kit.send_json(conn, 200, data.to_json())
      return
    }

    // GET /api/analytics/export.csv
    if segs.length() == 3 &&
      segs[1] == "analytics" &&
      segs[2] == "export.csv" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let exclude_bots = query_flag_true(query, "excludeBots")
      let csv = self.store.export_clicks_csv(exclude_bots~)
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
        "attachment",
        "shortlinks-all-clicks.csv",
      )
      extra[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
      @plugin_kit.send_text(
        conn,
        200,
        csv,
        content_type="text/csv; charset=utf-8",
        extra_headers=extra,
      )
      return
    }

    // POST /api/uploads (multipart/form-data OR JSON base64)
    if segs.length() == 2 && segs[1] == "uploads" && req.meth == @http.Post {
      let ct = header_val(req.headers, "content-type")
      let allowed = ["png", "jpg", "jpeg", "webp", "gif"]
      let (filename, content_type, data) = if ct
        .to_lower()
        .contains("multipart/form-data") {
        let raw = @plugin_kit.read_body_bytes(body_reader, 6 * 1024 * 1024)
        let parts = @plugin_kit.parse_multipart(ct, raw)
        let mut found : @plugin_kit.MultipartPart? = None
        for p in parts {
          if p.filename is Some(_) {
            found = Some(p)
            break
          }
        }
        match found {
          Some(p) => (
            match p.filename {
              Some(f) => f
              None => "qr.png"
            },
            p.content_type,
            p.data,
          )
          None => raise @plugin_kit.BadRequest("MISSING_FILE", "请选择要上传的图片文件")
        }
      } else {
        let body = read_optional_json_object(body_reader, max_bytes=8 * 1024 * 1024)
        let fname = json_str(body, "filename", "qr.png")
        let mime = json_str(body, "contentType", "image/png")
        let b64 = json_str(body, "dataBase64", "")
        if b64 == "" {
          raise @plugin_kit.BadRequest("MISSING_FILE", "图片数据不能为空")
        }
        let decoded = match @plugin_kit.base64_decode(b64) {
          Some(b) => b
          None => raise @plugin_kit.BadRequest("INVALID_BASE64", "图片 Base64 数据无效")
        }
        (fname, mime, decoded)
      }

      let validated = match
        @plugin_kit.validate_upload(
          filename,
          content_type,
          data,
          allowed_exts=allowed,
          max_bytes=5 * 1024 * 1024,
        ) {
        Ok(v) => v
        Err(e) => raise e
      }
      let stored_name = "qr-" +
        @plugin_kit.random_hex(12) +
        "." +
        validated.ext
      @fs.mkdir(
        self.config.uploads_dir,
        permission=0o755,
        recursive=true,
        allow_exist=true,
      ) catch {
        _ => ()
      }
      let out_path = "\{self.config.uploads_dir}/\{stored_name}"
      @fs.write_file(out_path, data) catch {
        e =>
          raise @plugin_kit.Internal(
            "Failed to save upload: \{@debug.to_string(e)}",
          )
      }
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/shortlinks/api/uploads/\{stored_name}")
      res["filename"] = Json::string(validated.filename)
      res["size"] = Json::number(validated.size.to_double())
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "接口不存在")
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    e => println("[shortlinks] server stopped: \{e}")
  }
}
