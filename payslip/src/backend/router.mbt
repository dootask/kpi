///|
/// Complete HTTP router for DooTask Payslip MoonBit Native server.
/// Implements all 30 API route endpoints with 100% contract compatibility + static SPA hosting.

///|
async fn drain_body(body_reader : &@io.Reader) -> Unit {
  let _ = body_reader.read_all() catch { _ => return }
}

///|
async fn send_ok(
  conn : @http.ServerConnection,
  data : Json,
  status~ : Int32 = 200,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["data"] = data
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn send_err_msg(
  conn : @http.ServerConnection,
  status : Int32,
  error : String,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(error)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn send_conflict_extra(
  conn : @http.ServerConnection,
  error : String,
  extra : Map[String, Json],
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(error)
  for k, v in extra {
    obj[k] = v
  }
  @plugin_kit.send_json(conn, 409, Json::object(obj))
}

///|
async fn send_view_password_locked(
  conn : @http.ServerConnection,
  lang : String,
  retry_after_sec : Int64,
) -> Unit {
  let secs = if retry_after_sec < 1L { 1L } else { retry_after_sec }
  let mins = (secs + 59L) / 60L
  let msg = st(
    lang,
    "查看密码连续输错次数过多，已暂时锁定，请在 \{mins} 分钟后重试",
    "Too many incorrect view password attempts. Locked for \{mins} minute(s); please try again later",
  )
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(msg)
  obj["retryAfterSec"] = Json::number(secs.to_double())
  let extra : Map[@http.CaseInsensitiveString, String] = Map([])
  extra[@http.CaseInsensitiveString("Retry-After")] = secs.to_string()
  @plugin_kit.send_json(conn, 429, Json::object(obj), extra_headers=extra)
}

///|
/// Extract view password from request headers:
/// 1. Prefer UTF-8 Base64 encoded `x-view-password-b64` (pure ASCII, supports Chinese/Unicode in browsers)
/// 2. Fall back to raw ASCII `x-view-password` for backward compatibility with external scripts
fn extract_view_password_header(
  headers : Map[@http.CaseInsensitiveString, String],
) -> String? {
  match headers.get(@http.CaseInsensitiveString("x-view-password-b64")) {
    Some(b64) if b64.trim().to_owned() != "" =>
      match @plugin_kit.base64_decode(b64) {
        Some(raw_bytes) => {
          let decoded = @utf8.decode(raw_bytes) catch { _ => return Some("") }
          Some(decoded)
        }
        None => Some("")
      }
    _ =>
      match headers.get(@http.CaseInsensitiveString("x-view-password")) {
        Some(raw) if raw != "" => Some(raw)
        _ => None
      }
  }
}

///|
async fn read_json_object_opt(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 8 * 1024 * 1024,
) -> Map[String, Json]? {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes) catch {
    _ => return None
  }
  let raw = @utf8.decode(bytes) catch { _ => return None }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return None
  }
  let parsed = @json.parse(trimmed) catch { _ => return None }
  match parsed {
    Object(m) => Some(m)
    _ => None
  }
}

///|
fn parse_pos_int32(raw : String?) -> Int32? {
  match raw {
    None => None
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        return None
      }
      let n = @string.parse_int(t) catch { _ => return None }
      if n > 0 { Some(n) } else { None }
    }
  }
}

///|
fn parse_int32_opt(raw : String?) -> Int32? {
  match raw {
    None => None
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        return None
      }
      let n = @string.parse_int(t) catch { _ => return None }
      Some(n)
    }
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/payslip/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/payslip/api/") {
    return pathname[13:].to_owned()
  }
  pathname
}

///|
fn is_valid_payslip_status(s : String) -> Bool {
  s == "draft" || s == "scheduled" || s == "issued" || s == "revoked"
}

///|
fn is_transition_allowed(from_status : String, to_status : String) -> Bool {
  match from_status {
    "draft" => to_status == "issued" || to_status == "revoked"
    "scheduled" =>
      to_status == "issued" || to_status == "draft" || to_status == "revoked"
    "issued" =>
      to_status == "issued" || to_status == "revoked" || to_status == "draft"
    "revoked" => to_status == "issued" || to_status == "draft"
    _ => false
  }
}

///|
fn status_label_i18n(status : String, lang : String) -> String {
  if lang == "zh" {
    match status {
      "draft" => "草稿"
      "scheduled" => "定时发放"
      "issued" => "已发放"
      "revoked" => "已撤回"
      _ => status
    }
  } else {
    match status {
      "draft" => "Draft"
      "scheduled" => "Scheduled"
      "issued" => "Issued"
      "revoked" => "Revoked"
      _ => status
    }
  }
}

///|
fn has_file_extension(normalized : String) -> Bool {
  let mut last_slash = -1
  let mut last_dot = -1
  for i in 0..<normalized.length() {
    let ch = normalized[i]
    if ch == '/' {
      last_slash = i
    } else if ch == '.' {
      last_dot = i
    }
  }
  last_dot > last_slash + 1 && last_dot < normalized.length() - 1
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
fn is_compressible_asset(path : String) -> Bool {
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
  lower.has_suffix(".csv") ||
  lower.has_suffix(".map")
}

///|
fn join_static(root : String, rel : String) -> String {
  let mut r = root
  while r.length() > 1 && r[r.length() - 1] == '/' {
    r = r[:r.length() - 1].to_owned()
  }
  if rel == "" { r } else { "\{r}/\{rel}" }
}

///|
/// Static SPA serving with exact caching & 404 semantics:
/// - Path traversal -> 400 + `Cache-Control: no-store`
/// - Missing `/assets/*` or missing file with extension -> 404 + `Cache-Control: no-store`
/// - `/assets/*` -> `Cache-Control: public, max-age=31536000, immutable`
/// - HTML / SPA fallback (`index.html`) -> `Cache-Control: no-cache`
/// - Pre-compressed `.br` / `.gz` negotiation with `Vary: Accept-Encoding`
pub async fn serve_payslip_static(
  static_dir : String,
  pathname : String,
  is_head : Bool,
  req_headers : Map[@http.CaseInsensitiveString, String],
  conn : @http.ServerConnection,
) -> Unit {
  let no_store : Map[@http.CaseInsensitiveString, String] = Map([])
  no_store[@http.CaseInsensitiveString("Cache-Control")] = "no-store"

  if !@plugin_kit.is_safe_relative_path(pathname) {
    @plugin_kit.send_text(
      conn,
      400,
      "Invalid path",
      extra_headers=no_store,
      is_head~,
    )
    return
  }

  let decoded = @plugin_kit.url_decode(pathname)
  let normalized = @plugin_kit.strip_app_prefix("/apps/payslip", decoded)
  let candidate = if normalized == "" {
    join_static(static_dir, "index.html")
  } else {
    join_static(static_dir, normalized)
  }

  let target_path = if is_regular_file(candidate) {
    Some(candidate)
  } else if normalized.has_prefix("assets/") || has_file_extension(normalized) {
    None
  } else {
    let fallback = join_static(static_dir, "index.html")
    if is_regular_file(fallback) {
      Some(fallback)
    } else {
      None
    }
  }

  match target_path {
    None =>
      @plugin_kit.send_text(
        conn,
        404,
        "Not Found",
        extra_headers=no_store,
        is_head~,
      )
    Some(file_path) => {
      let accept_encoding = req_headers
        .get(@http.CaseInsensitiveString("Accept-Encoding"))
        .unwrap_or("")
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      let mut read_path = file_path
      if is_compressible_asset(file_path) {
        extra[@http.CaseInsensitiveString("Vary")] = "Accept-Encoding"
        if @plugin_kit.accepts_encoding(accept_encoding, "br") &&
          is_regular_file(file_path + ".br") {
          read_path = file_path + ".br"
          extra[@http.CaseInsensitiveString("Content-Encoding")] = "br"
        } else if @plugin_kit.accepts_encoding(accept_encoding, "gzip") &&
          is_regular_file(file_path + ".gz") {
          read_path = file_path + ".gz"
          extra[@http.CaseInsensitiveString("Content-Encoding")] = "gzip"
        }
      }
      let data = @fs.read_file(read_path) catch {
        _ => {
          @plugin_kit.send_text(
            conn,
            500,
            "Internal Server Error",
            extra_headers=no_store,
            is_head~,
          )
          return
        }
      }
      let bytes = data.binary()
      if normalized.has_prefix("assets/") {
        extra[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=31536000, immutable"
      } else {
        extra[@http.CaseInsensitiveString("Cache-Control")] = "no-cache"
      }
      @plugin_kit.send_bytes(
        conn,
        200,
        bytes,
        content_type=@plugin_kit.mime_for_path(file_path),
        extra_headers=extra,
        is_head~,
      )
    }
  }
}

///|
/// Main HTTP request handler covering all 30 API endpoints and static SPA fallback.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)

  // Public health check endpoint: /healthz and /apps/payslip/healthz
  if (raw_pathname == "/healthz" || raw_pathname == "/apps/payslip/healthz") &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["app"] = Json::string("payslip")
    obj["version"] = Json::string(self.config.version)
    let h : Map[@http.CaseInsensitiveString, String] = Map([])
    h[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
    @plugin_kit.send_bytes(
      conn,
      200,
      @utf8.encode(Json::object(obj).stringify()),
      content_type="application/json; charset=utf-8",
      extra_headers=h,
      is_head=req.meth == @http.Head,
    )
    return
  }

  let api_path = normalize_api_pathname(raw_pathname)

  // Non-API routes -> static SPA
  if api_path != "/api" && !api_path.has_prefix("/api/") {
    drain_body(body_reader)
    if req.meth != @http.Get && req.meth != @http.Head {
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
      @plugin_kit.send_text(conn, 405, "Method Not Allowed", extra_headers=h)
      return
    }
    serve_payslip_static(
      self.config.static_dir,
      raw_pathname,
      req.meth == @http.Head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)
  let lang = req_lang(req.headers)
  let token = @plugin_kit.extract_bearer_token(req.headers)

  try {
    // 1. GET /api/ping (healthcheck)
    if segs.length() == 2 &&
      segs[1] == "ping" &&
      (req.meth == @http.Get || req.meth == @http.Head) {
      drain_body(body_reader)
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      obj["app"] = Json::string("payslip")
      obj["version"] = Json::string(self.config.version)
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
      @plugin_kit.send_bytes(
        conn,
        200,
        @utf8.encode(Json::object(obj).stringify()),
        content_type="application/json; charset=utf-8",
        extra_headers=h,
        is_head=req.meth == @http.Head,
      )
      return
    }

    // 2. GET /api/downloads/:id (unauthenticated 60s short-lived random-token link)
    if segs.length() == 3 &&
      segs[1] == "downloads" &&
      (req.meth == @http.Get || req.meth == @http.Head) {
      drain_body(body_reader)
      let dl_id = segs[2]
      match self.get_download_entry(dl_id) {
        None =>
          send_err_msg(
            conn,
            404,
            st(
              lang,
              "下载链接已失效，请重新下载",
              "The download link has expired, please download again",
            ),
          )
        Some((body, name, ct)) => {
          let extra : Map[@http.CaseInsensitiveString, String] = Map([])
          extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
            "attachment",
            name,
          )
          extra[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
          @plugin_kit.send_bytes(
            conn,
            200,
            body,
            content_type=ct,
            extra_headers=extra,
            is_head=req.meth == @http.Head,
          )
        }
      }
      return
    }

    // 3. GET /api/me (returns { userId: 0, isAdmin: false } when unauthenticated)
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let user = self.resolve_user(req.headers)
      send_ok(conn, user.to_json())
      return
    }

    // Mandatory authentication gate: ALL business /api/* routes below require a valid token (401 otherwise).
    let user = self.resolve_user(req.headers)
    if user.user_id <= 0 {
      drain_body(body_reader)
      send_err_msg(
        conn,
        401,
        st(
          lang,
          "未登录或令牌无效，请先登录",
          "Unauthorized: missing or invalid token",
        ),
      )
      return
    }

    // 4. GET /api/audit
    if segs.length() == 2 && segs[1] == "audit" && req.meth == @http.Get {
      drain_body(body_reader)
      if !user.is_admin {
        send_err_msg(
          conn,
          403,
          st(lang, "仅管理员可查看审计日志", "Only admins can view audit logs"),
        )
        return
      }
      let target_type = query.get("target_type")
      let target_id = query.get("target_id")
      let action = query.get("action")
      let raw_limit = parse_int32_opt(query.get("limit"))
      let raw_offset = parse_int32_opt(query.get("offset"))
      let eff_limit = match raw_limit {
        Some(n) => if n < 1 { 1 } else if n > 200 { 200 } else { n }
        None => 50
      }
      let eff_offset = match raw_offset {
        Some(n) => if n < 0 { 0 } else { n }
        None => 0
      }
      let (items, total) = self.store.list_audit_logs(
        target_type?,
        target_id?,
        action?,
        limit=eff_limit,
        offset=eff_offset,
      )
      let actor_ids : Array[Int32] = []
      for it in items {
        if it.actor_user_id > 0 && !actor_ids.contains(it.actor_user_id) {
          actor_ids.push(it.actor_user_id)
        }
      }
      let names = if actor_ids.is_empty() {
        Map([])
      } else {
        self.nicknames_of(actor_ids, token)
      }
      for it in items {
        it.actor_name = Some(
          if it.actor_user_id == 0 {
            st(lang, "系统", "System")
          } else {
            names.get(it.actor_user_id).unwrap_or("用户#\{it.actor_user_id}")
          },
        )
      }
      let data : Map[String, Json] = Map([])
      data["items"] = Json::array(items.map(fn(i) { i.to_json() }))
      data["total"] = Json::number(total.to_double())
      data["limit"] = Json::number(eff_limit.to_double())
      data["offset"] = Json::number(eff_offset.to_double())
      send_ok(conn, Json::object(data))
      return
    }

    // 5. GET|POST /api/backups
    if segs.length() == 2 && segs[1] == "backups" {
      drain_body(body_reader)
      if !user.is_admin {
        send_err_msg(
          conn,
          403,
          st(lang, "仅管理员可管理备份", "Only admins can manage backups"),
        )
        return
      }
      if req.meth == @http.Get {
        let items = self.list_backups()
        let data : Map[String, Json] = Map([])
        data["items"] = Json::array(items.map(fn(b) { b.to_json() }))
        send_ok(conn, Json::object(data))
        return
      }
      if req.meth == @http.Post {
        let entry = self.perform_backup(user.user_id, "manual")
        send_ok(conn, entry.to_json())
        return
      }
    }

    // 6. GET|POST|DELETE /api/backups/:name
    if segs.length() == 3 && segs[1] == "backups" {
      drain_body(body_reader)
      let name = segs[2]
      if req.meth == @http.Get {
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可下载备份", "Only admins can download backups"),
          )
          return
        }
        let full = match self.resolve_backup_path(name) {
          Some(p) => p
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "备份不存在", "Backup not found"),
            )
            return
          }
        }
        let fdata = @fs.read_file(full) catch {
          _ => {
            send_err_msg(conn, 404, st(lang, "备份不存在", "Backup not found"))
            return
          }
        }
        let url = self.create_download_link(
          fdata.binary(),
          name,
          "application/octet-stream",
        )
        let data : Map[String, Json] = Map([])
        data["url"] = Json::string(url)
        send_ok(conn, Json::object(data))
        return
      }
      if req.meth == @http.Post {
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可还原备份", "Only admins can restore backups"),
          )
          return
        }
        let ok = self.restore_backup(name)
        if !ok {
          send_err_msg(conn, 404, st(lang, "备份不存在", "Backup not found"))
          return
        }
        let d : Map[String, Json] = Map([])
        d["via"] = Json::string("manual")
        self.store.insert_audit_log(
          user.user_id,
          "backup.restore",
          target_type=Some("backup"),
          target_id=Some(name),
          detail=Some(Json::object(d)),
        )
        let data : Map[String, Json] = Map([])
        data["restored"] = Json::boolean(true)
        send_ok(conn, Json::object(data))
        return
      }
      if req.meth == @http.Delete {
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可删除备份", "Only admins can delete backups"),
          )
          return
        }
        if !self.delete_backup(name) {
          send_err_msg(conn, 404, st(lang, "备份不存在", "Backup not found"))
          return
        }
        self.store.insert_audit_log(
          user.user_id,
          "backup.delete",
          target_type=Some("backup"),
          target_id=Some(name),
          detail=Some(Json::object(Map([]))),
        )
        let data : Map[String, Json] = Map([])
        data["deleted"] = Json::boolean(true)
        send_ok(conn, Json::object(data))
        return
      }
    }

    // 7. GET /api/disputes
    if segs.length() == 2 && segs[1] == "disputes" && req.meth == @http.Get {
      drain_body(body_reader)
      if !user.is_admin {
        send_err_msg(
          conn,
          403,
          st(
            lang,
            "仅管理员可查看异议清单",
            "Only admins can view the dispute list",
          ),
        )
        return
      }
      let status_filter = match query.get("status") {
        Some("open") => Some("open")
        Some("resolved") => Some("resolved")
        _ => None
      }
      let rows = self.store.list_all_disputes(status?=status_filter)
      if !rows.is_empty() {
        let names = self.resolve_users(rows.map(fn(r) { r.user_id }), token)
        for r in rows {
          if names.get(r.user_id) is Some(u) {
            r.employee_name = Some(u.nickname)
          }
        }
      }
      send_ok(conn, Json::array(rows.map(fn(r) { r.to_json() })))
      return
    }

    // 8. PATCH /api/disputes/:id
    if segs.length() == 3 && segs[1] == "disputes" && req.meth == @http.Patch {
      if !user.is_admin {
        drain_body(body_reader)
        send_err_msg(
          conn,
          403,
          st(lang, "仅管理员可处理异议", "Only admins can handle disputes"),
        )
        return
      }
      let id = match parse_pos_int32(Some(segs[2])) {
        Some(v) => v
        None => {
          drain_body(body_reader)
          send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
          return
        }
      }
      let body = read_json_object_opt(body_reader).unwrap_or(Map([]))
      let reply : String? = match body.get("reply") {
        Some(String(s)) => {
          let t = s.trim().to_owned()
          if t == "" { None } else { Some(t) }
        }
        _ => None
      }
      let resolve = body.get("resolve") == Some(Json::boolean(true))
      if reply is Some(r) && r.length() > MAX_DISPUTE_LEN {
        send_err_msg(
          conn,
          400,
          st(
            lang,
            "回复内容过长，请精简后再提交",
            "Reply is too long, please shorten it and try again",
          ),
        )
        return
      }
      if reply is None && !resolve {
        send_err_msg(
          conn,
          400,
          st(
            lang,
            "请填写回复或标记解决",
            "Please enter a reply or mark as resolved",
          ),
        )
        return
      }
      let before = match self.store.get_dispute(id) {
        Some(d) => d
        None => {
          send_err_msg(conn, 404, st(lang, "异议不存在", "Dispute not found"))
          return
        }
      }
      let updated = match self.store.reply_dispute(id, reply, resolve) {
        Some(d) => d
        None => {
          send_err_msg(conn, 404, st(lang, "异议不存在", "Dispute not found"))
          return
        }
      }
      if reply is Some(r) {
        let d : Map[String, Json] = Map([])
        d["payslipId"] = Json::number(updated.payslip_id.to_double())
        d["replyLen"] = Json::number(r.length().to_double())
        self.store.insert_audit_log(
          user.user_id,
          "dispute.reply",
          target_type=Some("dispute"),
          target_id=Some(id.to_string()),
          detail=Some(Json::object(d)),
        )
      }
      if resolve && before.status != "resolved" {
        let d : Map[String, Json] = Map([])
        d["payslipId"] = Json::number(updated.payslip_id.to_double())
        self.store.insert_audit_log(
          user.user_id,
          "dispute.resolve",
          target_type=Some("dispute"),
          target_id=Some(id.to_string()),
          detail=Some(Json::object(d)),
        )
      }
      if (self.store.get_payslip(updated.payslip_id) catch { _ => None }) is Some(p) {
        let names = self.nicknames_of([updated.user_id], token)
        let nick = names
          .get(updated.user_id)
          .unwrap_or("用户#\{updated.user_id}")
        let _ = self.notify_dispute_replied(
          updated.user_id,
          p.period,
          nick,
          reply,
          resolve,
          token,
        )
      }
      self.push_admin_badges(token_opt=token)
      send_ok(conn, updated.to_json())
      return
    }

    // 9. POST /api/users/resolve
    if segs.length() == 3 &&
      segs[1] == "users" &&
      segs[2] == "resolve" &&
      req.meth == @http.Post {
      if !user.is_admin {
        drain_body(body_reader)
        send_err_msg(
          conn,
          403,
          st(lang, "仅管理员可解析员工", "Only admins can resolve employees"),
        )
        return
      }
      let body = match read_json_object_opt(body_reader) {
        Some(m) => m
        None => {
          send_err_msg(conn, 400, st(lang, "请求体无效", "Invalid request body"))
          return
        }
      }
      let raw_ids = match body.get("ids") {
        Some(Array(arr)) => arr
        _ => {
          send_err_msg(conn, 400, st(lang, "请求体无效", "Invalid request body"))
          return
        }
      }
      let ids : Array[Int32] = []
      for item in raw_ids {
        if parse_json_number_to_int32(Some(item)) is Some(n) && n > 0 {
          ids.push(n)
        }
      }
      if ids.is_empty() {
        send_ok(conn, Json::object(Map([])))
        return
      }
      if ids.length() > 500 {
        send_err_msg(
          conn,
          400,
          st(
            lang,
            "单次最多解析 500 个用户",
            "At most 500 users can be resolved at once",
          ),
        )
        return
      }
      let resolved = self.resolve_users(ids, token)
      let out : Map[String, Json] = Map([])
      for id, lite in resolved {
        out[id.to_string()] = lite.to_json()
      }
      send_ok(conn, Json::object(out))
      return
    }

    // 10. GET|PUT /api/view-password
    if segs.length() == 2 && segs[1] == "view-password" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let data : Map[String, Json] = Map([])
        data["configured"] = Json::boolean(self.store.is_view_password_set())
        send_ok(conn, Json::object(data))
        return
      }
      if req.meth == @http.Put {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可设置查看密码",
              "Only admins can set the view password",
            ),
          )
          return
        }
        let body = read_json_object_opt(body_reader).unwrap_or(Map([]))
        let pw = match body.get("password") {
          Some(String(s)) => s
          _ => ""
        }
        self.store.set_view_password(Some(pw))
        self.clear_all_view_password_failures()
        let configured = self.store.is_view_password_set()
        let d : Map[String, Json] = Map([])
        d["configured"] = Json::boolean(configured)
        self.store.insert_audit_log(
          user.user_id,
          "settings.view-password",
          target_type=Some("settings"),
          target_id=Some("view-password"),
          detail=Some(Json::object(d)),
        )
        let data : Map[String, Json] = Map([])
        data["configured"] = Json::boolean(configured)
        send_ok(conn, Json::object(data))
        return
      }
    }

    // 11. POST /api/view-password/verify
    if segs.length() == 3 &&
      segs[1] == "view-password" &&
      segs[2] == "verify" &&
      req.meth == @http.Post {
      let body = read_json_object_opt(body_reader).unwrap_or(Map([]))
      let pw = match body.get("password") {
        Some(String(s)) => s
        _ => ""
      }
      if !self.store.is_view_password_set() {
        let data : Map[String, Json] = Map([])
        data["ok"] = Json::boolean(true)
        send_ok(conn, Json::object(data))
        return
      }
      if self.check_view_password_lockout(user.user_id) is Some(retry_sec) {
        send_view_password_locked(conn, lang, retry_sec)
        return
      }
      if self.store.verify_view_password(Some(pw)) {
        self.clear_view_password_failures_for_user(user.user_id)
        let data : Map[String, Json] = Map([])
        data["ok"] = Json::boolean(true)
        send_ok(conn, Json::object(data))
        return
      }
      if self.record_view_password_failure(user.user_id) is Some(retry_sec) {
        send_view_password_locked(conn, lang, retry_sec)
        return
      }
      let data : Map[String, Json] = Map([])
      data["ok"] = Json::boolean(false)
      send_ok(conn, Json::object(data))
      return
    }

    // 12. GET|PUT /api/settings/cost
    if segs.length() == 3 && segs[1] == "settings" && segs[2] == "cost" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let cfg = self.store.get_cost_config()
        if !user.is_admin {
          let restricted : CostConfig = {
            monthly_total_cents: None,
            per_person_net_cents: None,
            company_name: cfg.company_name,
          }
          send_ok(conn, restricted.to_json())
          return
        }
        send_ok(conn, cfg.to_json())
        return
      }
      if req.meth == @http.Put {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可设置成本预警",
              "Only admins can configure cost alerts",
            ),
          )
          return
        }
        let body = match read_json_object_opt(body_reader) {
          Some(m) => m
          None => {
            send_err_msg(
              conn,
              400,
              st(lang, "请求体无效", "Invalid request body"),
            )
            return
          }
        }
        let mut has_monthly = false
        let mut monthly : Int64? = None
        let mut has_per_person = false
        let mut per_person : Int64? = None
        let mut has_company = false
        let mut company : String? = None
        let patch_detail : Map[String, Json] = Map([])

        if body.contains("monthlyTotalCents") {
          has_monthly = true
          match body.get("monthlyTotalCents") {
            None | Some(Null) | Some(String("")) => {
              monthly = None
              patch_detail["monthlyTotalCents"] = Json::null()
            }
            Some(v) =>
              match parse_json_number_to_int64(Some(v)) {
                Some(n) if n >= 0L => {
                  monthly = Some(n)
                  patch_detail["monthlyTotalCents"] = Json::number(n.to_double())
                }
                _ => {
                  send_err_msg(
                    conn,
                    400,
                    st(lang, "阈值金额无效", "Invalid threshold amount"),
                  )
                  return
                }
              }
          }
        }
        if body.contains("perPersonNetCents") {
          has_per_person = true
          match body.get("perPersonNetCents") {
            None | Some(Null) | Some(String("")) => {
              per_person = None
              patch_detail["perPersonNetCents"] = Json::null()
            }
            Some(v) =>
              match parse_json_number_to_int64(Some(v)) {
                Some(n) if n >= 0L => {
                  per_person = Some(n)
                  patch_detail["perPersonNetCents"] = Json::number(n.to_double())
                }
                _ => {
                  send_err_msg(
                    conn,
                    400,
                    st(lang, "阈值金额无效", "Invalid threshold amount"),
                  )
                  return
                }
              }
          }
        }
        if body.contains("companyName") {
          has_company = true
          match body.get("companyName") {
            None | Some(Null) => {
              company = None
              patch_detail["companyName"] = Json::null()
            }
            Some(String(s)) => {
              if s.length() > 100 {
                send_err_msg(
                  conn,
                  400,
                  st(
                    lang,
                    "企业抬头过长（上限 100 字）",
                    "Company name is too long (max 100 characters)",
                  ),
                )
                return
              }
              company = Some(s)
              patch_detail["companyName"] = Json::string(s)
            }
            _ => {
              send_err_msg(
                conn,
                400,
                st(lang, "企业抬头无效", "Invalid company name"),
              )
              return
            }
          }
        }
        let saved = self.store.set_cost_config(
          has_monthly,
          monthly,
          has_per_person,
          per_person,
          has_company,
          company,
        )
        self.store.insert_audit_log(
          user.user_id,
          "settings.cost",
          target_type=Some("settings"),
          target_id=Some("cost"),
          detail=Some(Json::object(patch_detail)),
        )
        send_ok(conn, saved.to_json())
        return
      }
    }

    // 13. GET|PUT /api/settings/notify-template
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "notify-template" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可查看通知模板",
              "Only admins can view notification templates",
            ),
          )
          return
        }
        let data : Map[String, Json] = Map([])
        data["items"] = Json::array(list_notify_configs_json(self.store, lang))
        send_ok(conn, Json::object(data))
        return
      }
      if req.meth == @http.Put {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可修改通知模板",
              "Only admins can edit notification templates",
            ),
          )
          return
        }
        let body = read_json_object_opt(body_reader).unwrap_or(Map([]))
        let ntype = match body.get("type") {
          Some(String(s)) => s
          _ => ""
        }
        if !is_valid_notify_type(ntype) {
          send_err_msg(
            conn,
            400,
            st(lang, "无效的通知类型", "Invalid notification type"),
          )
          return
        }
        let mode = match body.get("mode") {
          Some(String(s)) => s
          _ => ""
        }
        if mode != "zh" && mode != "en" && mode != "custom" {
          send_err_msg(conn, 400, st(lang, "无效的模式", "Invalid mode"))
          return
        }
        let custom : String? = match body.get("custom") {
          Some(String(s)) => Some(s)
          _ => None
        }
        if mode == "custom" {
          let c = custom.unwrap_or("")
          if c.trim().to_owned() == "" {
            send_err_msg(
              conn,
              400,
              st(
                lang,
                "自定义模式下模板内容不能为空",
                "Custom template content cannot be empty",
              ),
            )
            return
          }
          if c.length() > MAX_NOTIFY_TEMPLATE_LEN {
            send_err_msg(
              conn,
              400,
              st(
                lang,
                "模板内容过长（上限 4000 字）",
                "Template too long (4000 characters max)",
              ),
            )
            return
          }
        }
        set_notify_config(self.store, ntype, mode, custom)
        let d : Map[String, Json] = Map([])
        d["type"] = Json::string(ntype)
        d["mode"] = Json::string(mode)
        d["customLen"] = Json::number(
          if mode == "custom" {
            custom.unwrap_or("").length().to_double()
          } else {
            0.0
          },
        )
        self.store.insert_audit_log(
          user.user_id,
          "settings.notify-template",
          target_type=Some("settings"),
          target_id=Some("notify-template:\{ntype}"),
          detail=Some(Json::object(d)),
        )
        let data : Map[String, Json] = Map([])
        data["items"] = Json::array(list_notify_configs_json(self.store, lang))
        send_ok(conn, Json::object(data))
        return
      }
    }

    // 14. GET|POST /api/salary-templates
    if segs.length() == 2 && segs[1] == "salary-templates" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可查看模板", "Only admins can view templates"),
          )
          return
        }
        let list = self.store.list_templates()
        send_ok(conn, Json::array(list.map(fn(t) { t.to_json() })))
        return
      }
      if req.meth == @http.Post {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可新增模板", "Only admins can add templates"),
          )
          return
        }
        let body = match read_json_object_opt(body_reader) {
          Some(m) => m
          None => {
            send_err_msg(
              conn,
              400,
              st(lang, "请求体无效", "Invalid request body"),
            )
            return
          }
        }
        let parsed = match parse_template_input(body, lang) {
          Ok(inp) => inp
          Err(msg) => {
            send_err_msg(conn, 400, msg)
            return
          }
        }
        let created = self.store.create_template(parsed, user.user_id)
        let d : Map[String, Json] = Map([])
        d["name"] = Json::string(created.name)
        d["itemCount"] = Json::number(created.items.length().to_double())
        self.store.insert_audit_log(
          user.user_id,
          "template.create",
          target_type=Some("template"),
          target_id=Some(created.id.to_string()),
          detail=Some(Json::object(d)),
        )
        send_ok(conn, created.to_json(), status=201)
        return
      }
    }

    // 15. PUT|DELETE /api/salary-templates/:id
    if segs.length() == 3 && segs[1] == "salary-templates" {
      if req.meth == @http.Put {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可修改模板", "Only admins can edit templates"),
          )
          return
        }
        let id = match parse_pos_int32(Some(segs[2])) {
          Some(v) => v
          None => {
            drain_body(body_reader)
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        let body = match read_json_object_opt(body_reader) {
          Some(m) => m
          None => {
            send_err_msg(
              conn,
              400,
              st(lang, "请求体无效", "Invalid request body"),
            )
            return
          }
        }
        let parsed = match parse_template_input(body, lang) {
          Ok(inp) => inp
          Err(msg) => {
            send_err_msg(conn, 400, msg)
            return
          }
        }
        let updated = match self.store.update_template(id, parsed) {
          Some(t) => t
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "模板不存在", "Template does not exist"),
            )
            return
          }
        }
        let d : Map[String, Json] = Map([])
        d["name"] = Json::string(updated.name)
        d["itemCount"] = Json::number(updated.items.length().to_double())
        self.store.insert_audit_log(
          user.user_id,
          "template.update",
          target_type=Some("template"),
          target_id=Some(updated.id.to_string()),
          detail=Some(Json::object(d)),
        )
        send_ok(conn, updated.to_json())
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可删除模板", "Only admins can delete templates"),
          )
          return
        }
        let id = match parse_pos_int32(Some(segs[2])) {
          Some(v) => v
          None => {
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        if !self.store.delete_template(id) {
          send_err_msg(
            conn,
            404,
            st(lang, "模板不存在", "Template does not exist"),
          )
          return
        }
        self.store.insert_audit_log(
          user.user_id,
          "template.delete",
          target_type=Some("template"),
          target_id=Some(id.to_string()),
        )
        let data : Map[String, Json] = Map([])
        data["id"] = Json::number(id.to_double())
        send_ok(conn, Json::object(data))
        return
      }
    }

    // ---- Payslips static sub-routes MUST precede dynamic /api/payslips/:id ----

    // 16. POST /api/payslips/batch/validate
    if segs.length() == 4 &&
      segs[1] == "payslips" &&
      segs[2] == "batch" &&
      segs[3] == "validate" &&
      req.meth == @http.Post {
      if !user.is_admin {
        drain_body(body_reader)
        send_err_msg(
          conn,
          403,
          st(lang, "仅管理员可批量发放", "Only admins can issue payslips in batch"),
        )
        return
      }
      let body = match read_json_object_opt(body_reader) {
        Some(m) => m
        None => {
          send_err_msg(conn, 400, st(lang, "请求体无效", "Invalid request body"))
          return
        }
      }
      let rows = match body.get("rows") {
        Some(Array(arr)) => arr
        _ => {
          send_err_msg(conn, 400, st(lang, "请求体无效", "Invalid request body"))
          return
        }
      }
      if rows.is_empty() {
        send_err_msg(
          conn,
          400,
          st(lang, "没有可校验的数据", "No data to validate"),
        )
        return
      }
      if rows.length() > 500 {
        send_err_msg(
          conn,
          400,
          st(
            lang,
            "单次最多校验 500 行",
            "At most 500 rows can be validated at once",
          ),
        )
        return
      }
      let key_cache : Map[String, ResolveKeyResult] = Map([])
      let results : Array[BatchValidatedRow] = []
      let direct_ids : Array[Int32] = []
      for i, row_json in rows {
        let m = match row_json {
          Object(obj) => obj
          _ => Map([])
        }
        let idx = parse_json_number_to_int32(m.get("idx")).unwrap_or(i)
        let errors : Array[String] = []
        let mut uid_opt : Int32? = None
        let mut emp_name : String? = None
        let raw_id = parse_json_number_to_int32(m.get("userId")).unwrap_or(0)
        if raw_id > 0 {
          uid_opt = Some(raw_id)
          if !direct_ids.contains(raw_id) {
            direct_ids.push(raw_id)
          }
        } else {
          let email_key = match m.get("email") {
            Some(String(s)) => s.trim().to_owned()
            _ => ""
          }
          let name_key = match m.get("name") {
            Some(String(s)) => s.trim().to_owned()
            _ => ""
          }
          let key = if email_key != "" { email_key } else { name_key }
          if key == "" {
            errors.push(
              st(
                lang,
                "缺少员工标识（用户ID/邮箱/姓名至少填一项）",
                "Missing employee identifier (provide at least one of user ID/email/name)",
              ),
            )
          } else {
            match self.resolve_user_id_by_key(key, token, key_cache, lang) {
              Found(uid, nick) => {
                uid_opt = Some(uid)
                emp_name = Some(nick)
              }
              Failed(reason) => errors.push(reason)
            }
          }
        }
        let period = match m.get("period") {
          Some(String(s)) => s.trim().to_owned()
          _ => ""
        }
        if !is_valid_period(period) {
          errors.push(
            st(lang, "月份格式应为 YYYY-MM", "Month format should be YYYY-MM"),
          )
        }
        let items = normalize_items_from_json(m.get("items"))
        if items.is_empty() {
          errors.push(
            st(
              lang,
              "至少需要一条有效明细",
              "At least one valid line item is required",
            ),
          )
        }
        let (gross, deduction, net) = totals_of_items(items)
        let remark : String? = match m.get("remark") {
          Some(String(s)) => {
            let t = s.trim().to_owned()
            if t == "" { None } else { Some(t) }
          }
          _ => None
        }
        results.push({
          idx,
          user_id: uid_opt,
          employee_name: emp_name,
          period,
          gross,
          deduction,
          net,
          items,
          remark,
          errors,
        })
      }
      if !direct_ids.is_empty() {
        let names = self.resolve_users(direct_ids, token)
        for r in results {
          if r.user_id is Some(uid) && r.employee_name is None {
            r.employee_name = Some(
              match names.get(uid) {
                Some(u) => u.nickname
                None => "用户#\{uid}"
              },
            )
          }
        }
      }
      send_ok(conn, Json::array(results.map(fn(r) { r.to_json() })))
      return
    }

    // 17. GET|POST /api/payslips/batch
    if segs.length() == 3 && segs[1] == "payslips" && segs[2] == "batch" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可查看批次", "Only admins can view batches"),
          )
          return
        }
        let batches = self.store.list_batches()
        send_ok(conn, Json::array(batches.map(fn(b) { b.to_json() })))
        return
      }
      if req.meth == @http.Post {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可批量发放",
              "Only admins can issue payslips in batch",
            ),
          )
          return
        }
        let body = match read_json_object_opt(body_reader) {
          Some(m) => m
          None => {
            send_err_msg(
              conn,
              400,
              st(lang, "请求体无效", "Invalid request body"),
            )
            return
          }
        }
        let batch_period = match body.get("period") {
          Some(String(s)) => s.trim().to_owned()
          _ => ""
        }
        if !is_valid_period(batch_period) {
          send_err_msg(
            conn,
            400,
            st(
              lang,
              "批次月份格式应为 YYYY-MM",
              "Batch month format should be YYYY-MM",
            ),
          )
          return
        }
        let status = match body.get("status") {
          Some(String("draft")) => "draft"
          Some(String("scheduled")) => "scheduled"
          _ => "issued"
        }
        let mut scheduled_at : String? = None
        if status == "scheduled" {
          let raw_sched : String? = match body.get("scheduledAt") {
            Some(String(s)) => Some(s)
            _ => None
          }
          match parse_scheduled_at(raw_sched, @plugin_kit.now_ms(), lang) {
            Ok(iso) => scheduled_at = Some(iso)
            Err(reason) => {
              send_err_msg(conn, 400, reason)
              return
            }
          }
        }
        let rows = match body.get("rows") {
          Some(Array(arr)) if !arr.is_empty() => arr
          _ => {
            send_err_msg(
              conn,
              400,
              st(lang, "没有可提交的数据", "No data to submit"),
            )
            return
          }
        }
        if rows.length() > 500 {
          send_err_msg(
            conn,
            400,
            st(
              lang,
              "单次最多提交 500 行",
              "At most 500 rows can be submitted at once",
            ),
          )
          return
        }
        let parsed : Array[ParsedBatchRow] = []
        let valid_entries : Array[IssueEntry] = []
        for i, row_json in rows {
          let p = parse_batch_row(row_json, i, batch_period, lang)
          parsed.push(p)
          if p.ok {
            valid_entries.push({
              user_id: p.user_id,
              period: p.period,
              gross: p.gross,
              net: p.net,
              name: None,
            })
          }
        }
        let confirm = body.get("confirm") == Some(Json::boolean(true))
        let mut override_breaches : Array[CostBreachResult] = []
        if status == "issued" && !valid_entries.is_empty() {
          let breaches = evaluate_issue_breaches(self.store, valid_entries)
          if !breaches.is_empty() {
            if !confirm {
              let extra : Map[String, Json] = Map([])
              extra["needConfirm"] = Json::boolean(true)
              extra["breaches"] = Json::array(
                breaches.map(fn(b) { b.to_json() }),
              )
              send_conflict_extra(
                conn,
                format_breach_message(breaches, lang),
                extra,
              )
              return
            }
            override_breaches = breaches
          }
        }
        let batch = self.store.create_batch(
          batch_period,
          status,
          rows.length(),
          user.user_id,
        )
        let out : Array[BatchCommitRow] = []
        let issued_saved : Array[Payslip] = []
        let archived_acks : Array[AckArchiveMeta] = []
        let mut ok_count : Int32 = 0
        for p in parsed {
          if !p.ok {
            out.push({
              idx: p.idx,
              user_id: p.user_id,
              ok: false,
              error: p.error,
            })
            continue
          }
          try {
            if status == "issued" || status == "scheduled" {
              if self.store.get_payslip_by_user_period(p.user_id, p.period)
                is Some(existing) {
                if existing.acknowledged_at is Some(_) {
                  let reason = if status == "scheduled" {
                    "reschedule"
                  } else {
                    "reissue"
                  }
                  if self.store.archive_ack_by_id(
                      existing.id,
                      reason,
                      user.user_id,
                    )
                    is Some(meta) {
                    archived_acks.push(meta)
                  }
                }
              }
            }
            let saved = self.store.upsert_payslip(
              {
                user_id: p.user_id,
                period: p.period,
                gross: p.gross,
                deduction: p.deduction,
                items: p.items,
                remark: p.remark,
              },
              user.user_id,
              status~,
              batch_id=Some(batch.id),
              scheduled_at~,
            )
            if status == "issued" {
              issued_saved.push(saved)
            }
            ok_count += 1
            out.push({ idx: p.idx, user_id: p.user_id, ok: true, error: None })
          } catch {
            e =>
              out.push({
                idx: p.idx,
                user_id: p.user_id,
                ok: false,
                error: Some(@plugin_kit.api_fail_message(e)),
              })
          }
        }
        self.store.set_batch_total(batch.id, ok_count)
        let bd : Map[String, Json] = Map([])
        bd["period"] = Json::string(batch_period)
        bd["status"] = Json::string(status)
        bd["requested"] = Json::number(rows.length().to_double())
        bd["committed"] = Json::number(ok_count.to_double())
        bd["failed"] = Json::number((rows.length() - ok_count).to_double())
        bd["scheduledAt"] = opt_str_json(scheduled_at)
        self.store.insert_audit_log(
          user.user_id,
          "batch.commit",
          target_type=Some("batch"),
          target_id=Some(batch.id.to_string()),
          detail=Some(Json::object(bd)),
        )
        for a in archived_acks {
          self.store.insert_audit_log(
            user.user_id,
            "payslip.ack-archive",
            target_type=Some("payslip"),
            target_id=Some(a.payslip_id.to_string()),
            detail=Some(a.to_json(trigger="batch-overwrite", batch_id=batch.id)),
          )
        }
        if !override_breaches.is_empty() {
          let od : Map[String, Json] = Map([])
          od["period"] = Json::string(batch_period)
          od["breaches"] = Json::array(
            override_breaches.map(fn(b) { b.to_json() }),
          )
          self.store.insert_audit_log(
            user.user_id,
            "cost.override",
            target_type=Some("batch"),
            target_id=Some(batch.id.to_string()),
            detail=Some(Json::object(od)),
          )
        }
        let mut notified : Int32 = 0
        if !issued_saved.is_empty() {
          let names = self.nicknames_of(
            issued_saved.map(fn(p) { p.user_id }),
            token,
          )
          for p in issued_saved {
            let nick = names.get(p.user_id).unwrap_or("用户#\{p.user_id}")
            if self.notify_payslip_issued(p, nick, token) {
              notified += 1
            }
          }
          for p in issued_saved {
            self.push_user_badge(p.user_id, token_opt=token)
          }
          self.push_admin_badges(token_opt=token)
        }
        let resp : Map[String, Json] = Map([])
        resp["batchId"] = Json::number(batch.id.to_double())
        resp["period"] = Json::string(batch_period)
        resp["status"] = Json::string(status)
        resp["total"] = Json::number(ok_count.to_double())
        resp["notified"] = Json::number(notified.to_double())
        resp["results"] = Json::array(out.map(fn(r) { r.to_json() }))
        send_ok(conn, Json::object(resp), status=201)
        return
      }
    }

    // 18. GET|POST|DELETE /api/payslips/batch/:batchId
    if segs.length() == 4 && segs[1] == "payslips" && segs[2] == "batch" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可查看批次明细",
              "Only admins can view batch details",
            ),
          )
          return
        }
        let id = match parse_pos_int32(Some(segs[3])) {
          Some(v) => v
          None => {
            send_err_msg(
              conn,
              400,
              st(lang, "无效的批次 id", "Invalid batch id"),
            )
            return
          }
        }
        let batch = match self.store.get_batch(id) {
          Some(b) => b
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "批次不存在", "Batch does not exist"),
            )
            return
          }
        }
        let rows = self.store.get_batch_rows(id)
        if !rows.is_empty() {
          let names = self.resolve_users(rows.map(fn(r) { r.user_id }), token)
          for r in rows {
            if names.get(r.user_id) is Some(u) {
              r.employee_name = Some(u.nickname)
            }
          }
        }
        let data : Map[String, Json] = Map([])
        data["batch"] = batch.to_json()
        data["rows"] = Json::array(rows.map(fn(r) { r.to_json() }))
        send_ok(conn, Json::object(data))
        return
      }
      if req.meth == @http.Post {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可批量操作批次",
              "Only admins can perform batch operations",
            ),
          )
          return
        }
        let id = match parse_pos_int32(Some(segs[3])) {
          Some(v) => v
          None => {
            drain_body(body_reader)
            send_err_msg(
              conn,
              400,
              st(lang, "无效的批次 id", "Invalid batch id"),
            )
            return
          }
        }
        let body = read_json_object_opt(body_reader).unwrap_or(Map([]))
        let action = match body.get("action") {
          Some(String(s)) => s
          _ => ""
        }
        if action != "revoke" && action != "draft" {
          send_err_msg(conn, 400, st(lang, "无效的操作", "Invalid operation"))
          return
        }
        let batch = match self.store.get_batch(id) {
          Some(b) => b
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "批次不存在", "Batch does not exist"),
            )
            return
          }
        }
        let to_status = if action == "revoke" { "revoked" } else { "draft" }
        let affected = self.store.set_batch_payslips_status(
          id,
          to_status,
          ["issued", "scheduled"],
          user.user_id,
        )
        if affected.is_empty() {
          send_err_msg(
            conn,
            400,
            st(
              lang,
              "该批次没有可操作的已发放/定时工资条",
              "This batch has no issued/scheduled payslips to operate on",
            ),
          )
          return
        }
        let from_counts : Map[String, Int32] = Map([])
        for a in affected {
          from_counts[a.from_status] = from_counts.get(a.from_status).unwrap_or(0) +
            1
        }
        let fc_obj : Map[String, Json] = Map([])
        for k, v in from_counts {
          fc_obj[k] = Json::number(v.to_double())
        }
        let d : Map[String, Json] = Map([])
        d["period"] = Json::string(batch.period)
        d["count"] = Json::number(affected.length().to_double())
        d["payslipIds"] = Json::array(
          affected.map(fn(a) { Json::number(a.id.to_double()) }),
        )
        d["fromStatuses"] = Json::object(fc_obj)
        d["toStatus"] = Json::string(to_status)
        self.store.insert_audit_log(
          user.user_id,
          if action == "revoke" { "batch.revoke" } else { "batch.draft" },
          target_type=Some("batch"),
          target_id=Some(id.to_string()),
          detail=Some(Json::object(d)),
        )
        let data : Map[String, Json] = Map([])
        data["batchId"] = Json::number(id.to_double())
        data["action"] = Json::string(action)
        data["count"] = Json::number(affected.length().to_double())
        send_ok(conn, Json::object(data))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可删除批次", "Only admins can delete batches"),
          )
          return
        }
        let id = match parse_pos_int32(Some(segs[3])) {
          Some(v) => v
          None => {
            send_err_msg(
              conn,
              400,
              st(lang, "无效的批次 id", "Invalid batch id"),
            )
            return
          }
        }
        let batch = match self.store.get_batch(id) {
          Some(b) => b
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "批次不存在", "Batch does not exist"),
            )
            return
          }
        }
        let deleted_drafts = match self.store.delete_draft_only_batch(id) {
          Some(n) => n
          None => {
            send_err_msg(
              conn,
              400,
              st(
                lang,
                "该批次仍有已发放/定时/撤回的工资条，无法删除；请先撤回或单独处理。",
                "This batch still has issued/scheduled/revoked payslips and cannot be deleted; please revoke or handle them individually first.",
              ),
            )
            return
          }
        }
        let d : Map[String, Json] = Map([])
        d["period"] = Json::string(batch.period)
        d["deletedDrafts"] = Json::number(deleted_drafts.to_double())
        self.store.insert_audit_log(
          user.user_id,
          "batch.delete",
          target_type=Some("batch"),
          target_id=Some(id.to_string()),
          detail=Some(Json::object(d)),
        )
        let data : Map[String, Json] = Map([])
        data["batchId"] = Json::number(id.to_double())
        data["deletedDrafts"] = Json::number(deleted_drafts.to_double())
        send_ok(conn, Json::object(data))
        return
      }
    }

    // 19. GET /api/payslips/unviewed
    if segs.length() == 3 &&
      segs[1] == "payslips" &&
      segs[2] == "unviewed" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      if !user.is_admin {
        send_err_msg(
          conn,
          403,
          st(
            lang,
            "仅管理员可查看未查看清单",
            "Only admins can view the unviewed list",
          ),
        )
        return
      }
      let rows = self.store.list_unviewed_payslips()
      if !rows.is_empty() {
        let names = self.resolve_users(rows.map(fn(r) { r.user_id }), token)
        for r in rows {
          if names.get(r.user_id) is Some(u) {
            r.employee_name = Some(u.nickname)
          }
        }
      }
      send_ok(conn, Json::array(rows.map(fn(r) { r.to_json() })))
      return
    }

    // 20. GET /api/payslips/scheduled
    if segs.length() == 3 &&
      segs[1] == "payslips" &&
      segs[2] == "scheduled" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      if !user.is_admin {
        send_err_msg(
          conn,
          403,
          st(
            lang,
            "仅管理员可查看定时发放清单",
            "Only admins can view the scheduled issue list",
          ),
        )
        return
      }
      let rows = self.store.list_scheduled_payslips()
      if !rows.is_empty() {
        let names = self.resolve_users(rows.map(fn(r) { r.user_id }), token)
        for r in rows {
          if names.get(r.user_id) is Some(u) {
            r.employee_name = Some(u.nickname)
          }
        }
      }
      send_ok(conn, Json::array(rows.map(fn(r) { r.to_json() })))
      return
    }

    // 21. GET /api/payslips/notify-failed
    if segs.length() == 3 &&
      segs[1] == "payslips" &&
      segs[2] == "notify-failed" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      if !user.is_admin {
        send_err_msg(
          conn,
          403,
          st(
            lang,
            "仅管理员可查看通知失败清单",
            "Only admins can view the failed-notification list",
          ),
        )
        return
      }
      let rows = self.store.list_failed_notify_payslips()
      if !rows.is_empty() {
        let names = self.resolve_users(rows.map(fn(r) { r.user_id }), token)
        for r in rows {
          if names.get(r.user_id) is Some(u) {
            r.employee_name = Some(u.nickname)
          }
        }
      }
      send_ok(conn, Json::array(rows.map(fn(r) { r.to_json() })))
      return
    }

    // 22. GET|POST /api/payslips
    if segs.length() == 2 && segs[1] == "payslips" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let period : String? = match query.get("period") {
          Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
          _ => None
        }
        let search : String? = match query.get("search") {
          Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
          _ => None
        }
        let status : String? = match query.get("status") {
          Some(s) if is_valid_payslip_status(s.trim().to_owned()) =>
            Some(s.trim().to_owned())
          _ => None
        }
        let page = parse_pos_int32(query.get("page"))
        let page_size = parse_pos_int32(query.get("pageSize"))

        let result : PayslipPage = if !user.is_admin {
          self.store.list_payslips(
            user_id=user.user_id,
            period?,
            page?,
            page_size?,
          )
        } else if search is Some(sq) {
          let candidates = self.store.distinct_payslip_user_ids(
            period?,
            status?,
          )
          let names = self.resolve_users(candidates, token)
          let q_low = sq.to_lower()
          let matched : Array[Int32] = []
          for cid in candidates {
            let nick_low = match names.get(cid) {
              Some(u) => u.nickname.to_lower()
              None => ""
            }
            if cid.to_string().contains(q_low) || nick_low.contains(q_low) {
              matched.push(cid)
            }
          }
          let res = self.store.list_payslips(
            period?,
            status?,
            user_ids=matched,
            page?,
            page_size?,
          )
          for r in res.items {
            if names.get(r.user_id) is Some(u) {
              r.employee_name = Some(u.nickname)
            }
          }
          res
        } else {
          let res = self.store.list_payslips(
            period?,
            status?,
            page?,
            page_size?,
          )
          if !res.items.is_empty() {
            let names = self.resolve_users(
              res.items.map(fn(r) { r.user_id }),
              token,
            )
            for r in res.items {
              if names.get(r.user_id) is Some(u) {
                r.employee_name = Some(u.nickname)
              }
            }
          }
          res
        }

        let mut items = result.items
        if !user.is_admin && self.store.is_view_password_set() {
          match extract_view_password_header(req.headers) {
            None => items = items.map(redact_payslip)
            Some(pw) => {
              if self.check_view_password_lockout(user.user_id)
                is Some(retry_sec) {
                send_view_password_locked(conn, lang, retry_sec)
                return
              }
              if self.store.verify_view_password(Some(pw)) {
                self.clear_view_password_failures_for_user(user.user_id)
              } else {
                if self.record_view_password_failure(user.user_id)
                  is Some(retry_sec) {
                  send_view_password_locked(conn, lang, retry_sec)
                  return
                }
                items = items.map(redact_payslip)
              }
            }
          }
        }
        let out_page : PayslipPage = {
          items,
          total: result.total,
          page: result.page,
          page_size: result.page_size,
        }
        send_ok(conn, out_page.to_json())
        return
      }
      if req.meth == @http.Post {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可发放工资条",
              "Only administrators can issue payslips",
            ),
          )
          return
        }
        let body = match read_json_object_opt(body_reader) {
          Some(m) => m
          None => {
            send_err_msg(
              conn,
              400,
              st(lang, "请求体无效", "Invalid request body"),
            )
            return
          }
        }
        let user_id = parse_json_number_to_int32(body.get("userId")).unwrap_or(0)
        let period = match body.get("period") {
          Some(String(s)) => s.trim().to_owned()
          _ => ""
        }
        if user_id <= 0 {
          send_err_msg(
            conn,
            400,
            st(lang, "请选择员工", "Please select an employee"),
          )
          return
        }
        if !is_valid_period(period) {
          send_err_msg(
            conn,
            400,
            st(
              lang,
              "月份格式应为 YYYY-MM",
              "Month must be in YYYY-MM format",
            ),
          )
          return
        }
        let gross = match parse_json_number_to_int64(body.get("gross")) {
          Some(v) => v
          None => {
            send_err_msg(
              conn,
              400,
              st(lang, "应发金额金额无效", "Gross amount: Invalid amount"),
            )
            return
          }
        }
        let deduction = match parse_json_number_to_int64(body.get("deduction")) {
          Some(v) => v
          None => {
            send_err_msg(
              conn,
              400,
              st(lang, "扣除金额金额无效", "Deduction amount: Invalid amount"),
            )
            return
          }
        }
        if check_amount(gross, lang) is Some(err) {
          send_err_msg(
            conn,
            400,
            st(lang, "应发金额\{err}", "Gross amount: \{err}"),
          )
          return
        }
        if check_amount(deduction, lang) is Some(err) {
          send_err_msg(
            conn,
            400,
            st(lang, "扣除金额\{err}", "Deduction amount: \{err}"),
          )
          return
        }
        let items = normalize_items_from_json(body.get("items"))
        let status = match body.get("status") {
          Some(String("draft")) => "draft"
          Some(String("scheduled")) => "scheduled"
          _ => "issued"
        }
        let mut scheduled_at : String? = None
        if status == "scheduled" {
          let raw_sched : String? = match body.get("scheduledAt") {
            Some(String(s)) => Some(s)
            _ => None
          }
          match parse_scheduled_at(raw_sched, @plugin_kit.now_ms(), lang) {
            Ok(iso) => scheduled_at = Some(iso)
            Err(reason) => {
              send_err_msg(conn, 400, reason)
              return
            }
          }
        }
        let net = gross - deduction
        let confirm = body.get("confirm") == Some(Json::boolean(true))
        let mut override_breaches : Array[CostBreachResult] = []
        if status == "issued" {
          let breaches = evaluate_issue_breaches(
            self.store,
            [{ user_id, period, gross, net, name: None }],
          )
          if !breaches.is_empty() {
            if !confirm {
              let extra : Map[String, Json] = Map([])
              extra["needConfirm"] = Json::boolean(true)
              extra["breaches"] = Json::array(
                breaches.map(fn(b) { b.to_json() }),
              )
              send_conflict_extra(
                conn,
                format_breach_message(breaches, lang),
                extra,
              )
              return
            }
            override_breaches = breaches
          }
        }
        let mut archived : AckArchiveMeta? = None
        if status == "issued" || status == "scheduled" {
          if self.store.get_payslip_by_user_period(user_id, period)
            is Some(existing) {
            if existing.acknowledged_at is Some(_) {
              let reason = if status == "scheduled" {
                "reschedule"
              } else {
                "reissue"
              }
              archived = self.store.archive_ack_by_id(
                existing.id,
                reason,
                user.user_id,
              )
            }
          }
        }
        let remark : String? = match body.get("remark") {
          Some(String(s)) => Some(s)
          _ => None
        }
        let saved = self.store.upsert_payslip(
          { user_id, period, gross, deduction, items, remark },
          user.user_id,
          status~,
          scheduled_at~,
        )
        if archived is Some(meta) {
          self.store.insert_audit_log(
            user.user_id,
            "payslip.ack-archive",
            target_type=Some("payslip"),
            target_id=Some(saved.id.to_string()),
            detail=Some(meta.to_json(trigger="overwrite")),
          )
        }
        if !override_breaches.is_empty() {
          let od : Map[String, Json] = Map([])
          od["period"] = Json::string(period)
          od["gross"] = Json::number(gross.to_double())
          od["net"] = Json::number(net.to_double())
          od["breaches"] = Json::array(
            override_breaches.map(fn(b) { b.to_json() }),
          )
          self.store.insert_audit_log(
            user.user_id,
            "cost.override",
            target_type=Some("payslip"),
            target_id=Some(saved.id.to_string()),
            detail=Some(Json::object(od)),
          )
        }
        let ad : Map[String, Json] = Map([])
        ad["userId"] = Json::number(saved.user_id.to_double())
        ad["period"] = Json::string(saved.period)
        ad["gross"] = Json::number(saved.gross.to_double())
        ad["deduction"] = Json::number(saved.deduction.to_double())
        ad["net"] = Json::number(saved.net.to_double())
        ad["status"] = Json::string(saved.status)
        ad["scheduledAt"] = opt_str_json(saved.scheduled_at)
        let action_name = match status {
          "issued" => "payslip.issue"
          "scheduled" => "payslip.schedule"
          _ => "payslip.draft"
        }
        self.store.insert_audit_log(
          user.user_id,
          action_name,
          target_type=Some("payslip"),
          target_id=Some(saved.id.to_string()),
          detail=Some(Json::object(ad)),
        )
        if status == "issued" {
          let names = self.resolve_users([saved.user_id], token)
          let nick = match names.get(saved.user_id) {
            Some(u) => u.nickname
            None => "用户#\{saved.user_id}"
          }
          let _ = self.notify_payslip_issued(saved, nick, token)
          self.push_user_badge(saved.user_id, token_opt=token)
          self.push_admin_badges(token_opt=token)
        }
        send_ok(conn, saved.to_json(), status=201)
        return
      }
    }

    // 23. PATCH|DELETE /api/payslips/:id
    if segs.length() == 3 && segs[1] == "payslips" {
      if req.meth == @http.Patch {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可变更工资条状态",
              "Only administrators can change payslip status",
            ),
          )
          return
        }
        let id = match parse_pos_int32(Some(segs[2])) {
          Some(v) => v
          None => {
            drain_body(body_reader)
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        let body = read_json_object_opt(body_reader).unwrap_or(Map([]))
        let status = match body.get("status") {
          Some(String(s)) => s
          _ => ""
        }
        if status != "draft" && status != "issued" && status != "revoked" {
          send_err_msg(conn, 400, st(lang, "无效的状态", "Invalid status"))
          return
        }
        let before = match self.store.get_payslip(id) {
          Some(p) => p
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "工资条不存在", "Payslip not found"),
            )
            return
          }
        }
        if !is_transition_allowed(before.status, status) {
          send_err_msg(
            conn,
            400,
            st(
              lang,
              "不支持从「\{status_label_i18n(before.status, "zh")}」变更为「\{status_label_i18n(status, "zh")}」",
              "Cannot change from \"\{status_label_i18n(before.status, "en")}\" to \"\{status_label_i18n(status, "en")}\"",
            ),
          )
          return
        }
        let force = body.get("force") == Some(Json::boolean(true))
        let is_acked_sensitive = before.acknowledged_at is Some(_) &&
          (status == "issued" || status == "revoked")
        if is_acked_sensitive && !force {
          let extra : Map[String, Json] = Map([])
          extra["needConfirm"] = Json::boolean(true)
          let msg = if status == "issued" {
            st(
              lang,
              "该工资条已签收（含手写签名凭证）。重发将归档原签收回执并要求员工重新查看/签收，请确认后重试。",
              "This payslip has been acknowledged (with a handwritten signature). Reissuing will archive the original acknowledgement and require the employee to review/acknowledge again. Please confirm and retry.",
            )
          } else {
            st(
              lang,
              "该工资条已签收（含手写签名凭证）。撤回将对员工隐藏该条，请确认后重试。",
              "This payslip has been acknowledged (with a handwritten signature). Revoking it will hide the payslip from the employee. Please confirm and retry.",
            )
          }
          send_conflict_extra(conn, msg, extra)
          return
        }
        let mut override_breaches : Array[CostBreachResult] = []
        if status == "issued" {
          let breaches = evaluate_issue_breaches(
            self.store,
            [
              {
                user_id: before.user_id,
                period: before.period,
                gross: before.gross,
                net: before.net,
                name: None,
              },
            ],
          )
          if !breaches.is_empty() {
            if !force {
              let extra : Map[String, Json] = Map([])
              extra["needConfirm"] = Json::boolean(true)
              extra["breaches"] = Json::array(
                breaches.map(fn(b) { b.to_json() }),
              )
              send_conflict_extra(
                conn,
                format_breach_message(breaches, lang),
                extra,
              )
              return
            }
            override_breaches = breaches
          }
        }
        let mut archived : AckArchiveMeta? = None
        if before.acknowledged_at is Some(_) && status == "issued" {
          archived = self.store.archive_ack_by_id(id, "reissue", user.user_id)
        }
        let updated = match self.store.set_payslip_status(id, status) {
          Some(p) => p
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "工资条不存在", "Payslip not found"),
            )
            return
          }
        }
        if !override_breaches.is_empty() {
          let od : Map[String, Json] = Map([])
          od["period"] = Json::string(updated.period)
          od["net"] = Json::number(updated.net.to_double())
          od["breaches"] = Json::array(
            override_breaches.map(fn(b) { b.to_json() }),
          )
          self.store.insert_audit_log(
            user.user_id,
            "cost.override",
            target_type=Some("payslip"),
            target_id=Some(updated.id.to_string()),
            detail=Some(Json::object(od)),
          )
        }
        if archived is Some(meta) {
          self.store.insert_audit_log(
            user.user_id,
            "payslip.ack-archive",
            target_type=Some("payslip"),
            target_id=Some(updated.id.to_string()),
            detail=Some(meta.to_json(trigger="reissue")),
          )
        }
        let ad : Map[String, Json] = Map([])
        ad["userId"] = Json::number(updated.user_id.to_double())
        ad["period"] = Json::string(updated.period)
        ad["net"] = Json::number(updated.net.to_double())
        ad["fromStatus"] = Json::string(before.status)
        ad["toStatus"] = Json::string(status)
        let action_name = match status {
          "issued" => "payslip.issue"
          "revoked" => "payslip.revoke"
          _ => "payslip.draft"
        }
        self.store.insert_audit_log(
          user.user_id,
          action_name,
          target_type=Some("payslip"),
          target_id=Some(updated.id.to_string()),
          detail=Some(Json::object(ad)),
        )
        if status == "issued" {
          let names = self.resolve_users([updated.user_id], token)
          let nick = match names.get(updated.user_id) {
            Some(u) => u.nickname
            None => "用户#\{updated.user_id}"
          }
          let _ = self.notify_payslip_issued(updated, nick, token)
        }
        self.push_user_badge(updated.user_id, token_opt=token)
        self.push_admin_badges(token_opt=token)
        send_ok(conn, updated.to_json())
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可删除工资条",
              "Only administrators can delete payslips",
            ),
          )
          return
        }
        let id = match parse_pos_int32(Some(segs[2])) {
          Some(v) => v
          None => {
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        let before = self.store.get_payslip(id)
        if !self.store.delete_payslip(id) {
          send_err_msg(conn, 404, st(lang, "工资条不存在", "Payslip not found"))
          return
        }
        let detail_json : Json? = match before {
          Some(b) => {
            let d : Map[String, Json] = Map([])
            d["userId"] = Json::number(b.user_id.to_double())
            d["period"] = Json::string(b.period)
            d["gross"] = Json::number(b.gross.to_double())
            d["deduction"] = Json::number(b.deduction.to_double())
            d["net"] = Json::number(b.net.to_double())
            d["status"] = Json::string(b.status)
            Some(Json::object(d))
          }
          None => None
        }
        self.store.insert_audit_log(
          user.user_id,
          "payslip.delete",
          target_type=Some("payslip"),
          target_id=Some(id.to_string()),
          detail=detail_json,
        )
        if before is Some(b) && b.user_id > 0 {
          self.push_user_badge(b.user_id, token_opt=token)
        }
        self.push_admin_badges(token_opt=token)
        let data : Map[String, Json] = Map([])
        data["id"] = Json::number(id.to_double())
        send_ok(conn, Json::object(data))
        return
      }
    }

    // ---- Payslip /:id/<action> routes ----
    if segs.length() == 4 && segs[1] == "payslips" {
      let id_raw = segs[2]
      let sub = segs[3]

      // 24. POST /api/payslips/:id/view
      if sub == "view" && req.meth == @http.Post {
        drain_body(body_reader)
        let id = match parse_pos_int32(Some(id_raw)) {
          Some(v) => v
          None => {
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        match self.store.get_payslip(id) {
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "工资条不存在", "Payslip not found"),
            )
            return
          }
          Some(row) if row.user_id != user.user_id => {
            send_err_msg(
              conn,
              403,
              st(
                lang,
                "只能查看自己的工资条",
                "You can only mark your own payslip as viewed",
              ),
            )
            return
          }
          _ => ()
        }
        let res = self.store.mark_viewed(id, user.user_id)
        self.push_user_badge(user.user_id, token_opt=token)
        let viewed_at : String? = match res {
          Some(v) => v
          None => None
        }
        let data : Map[String, Json] = Map([])
        data["viewedAt"] = opt_str_json(viewed_at)
        send_ok(conn, Json::object(data))
        return
      }

      // 25. POST /api/payslips/:id/ack
      if sub == "ack" && req.meth == @http.Post {
        let id = match parse_pos_int32(Some(id_raw)) {
          Some(v) => v
          None => {
            drain_body(body_reader)
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        let body = read_json_object_opt(body_reader).unwrap_or(Map([]))
        let feedback : String? = match body.get("feedback") {
          Some(String(s)) => Some(s)
          _ => None
        }
        let signature = match body.get("signature") {
          Some(String(s)) => s.trim().to_owned()
          _ => ""
        }
        if signature != "" {
          if !signature.has_prefix("data:image/png;base64,") {
            send_err_msg(
              conn,
              400,
              st(lang, "签名图格式不正确", "Invalid signature image format"),
            )
            return
          }
          if signature.length() > MAX_SIGNATURE_BYTES {
            send_err_msg(
              conn,
              400,
              st(
                lang,
                "签名图过大，请重写后再提交",
                "Signature image is too large, please redraw and resubmit",
              ),
            )
            return
          }
        }
        let p = self.store.get_payslip(id)
        match p {
          None => {
            send_err_msg(
              conn,
              403,
              st(
                lang,
                "只能签收自己的工资条",
                "You can only acknowledge your own payslip",
              ),
            )
            return
          }
          Some(row) if row.user_id != user.user_id => {
            send_err_msg(
              conn,
              403,
              st(
                lang,
                "只能签收自己的工资条",
                "You can only acknowledge your own payslip",
              ),
            )
            return
          }
          Some(row) if row.status != "issued" => {
            send_err_msg(
              conn,
              400,
              st(
                lang,
                "该工资条尚未发放，无法签收",
                "This payslip has not been issued and cannot be acknowledged",
              ),
            )
            return
          }
          Some(row) if row.acknowledged_at is Some(_) => {
            send_err_msg(
              conn,
              400,
              st(
                lang,
                "该工资条已签收，无需重复签收",
                "This payslip has already been acknowledged",
              ),
            )
            return
          }
          _ => ()
        }
        let sig_opt = if signature == "" { None } else { Some(signature) }
        let updated = match
          self.store.acknowledge_payslip(id, user.user_id, feedback, sig_opt) {
          Some(u) => u
          None => {
            send_err_msg(
              conn,
              400,
              st(
                lang,
                "签收失败，请刷新后重试",
                "Acknowledgement failed, please refresh and retry",
              ),
            )
            return
          }
        }
        send_ok(conn, updated.to_json())
        return
      }

      // 26. GET /api/payslips/:id/signature
      if sub == "signature" && req.meth == @http.Get {
        drain_body(body_reader)
        let id = match parse_pos_int32(Some(id_raw)) {
          Some(v) => v
          None => {
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        let (owner_id, sig) = match self.store.get_payslip_signature(id) {
          Some(pair) => pair
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "工资条不存在", "Payslip not found"),
            )
            return
          }
        }
        if !user.is_admin && owner_id != user.user_id {
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "无权查看该签名",
              "You are not allowed to view this signature",
            ),
          )
          return
        }
        let data : Map[String, Json] = Map([])
        data["signature"] = opt_str_json(sig)
        send_ok(conn, Json::object(data))
        return
      }

      // 27. GET|POST /api/payslips/:id/disputes
      if sub == "disputes" {
        if req.meth == @http.Get {
          drain_body(body_reader)
          let id = match parse_pos_int32(Some(id_raw)) {
            Some(v) => v
            None => {
              send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
              return
            }
          }
          let p = match self.store.get_payslip(id) {
            Some(row) => row
            None => {
              send_err_msg(
                conn,
                404,
                st(lang, "工资条不存在", "Payslip not found"),
              )
              return
            }
          }
          if p.user_id != user.user_id && !user.is_admin {
            send_err_msg(
              conn,
              403,
              st(
                lang,
                "只能查看自己工资条的异议",
                "You can only view disputes on your own payslip",
              ),
            )
            return
          }
          let list = self.store.list_disputes_for_payslip(id, p.user_id)
          send_ok(conn, Json::array(list.map(fn(d) { d.to_json() })))
          return
        }
        if req.meth == @http.Post {
          let id = match parse_pos_int32(Some(id_raw)) {
            Some(v) => v
            None => {
              drain_body(body_reader)
              send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
              return
            }
          }
          let body = read_json_object_opt(body_reader).unwrap_or(Map([]))
          let message = match body.get("message") {
            Some(String(s)) => s.trim().to_owned()
            _ => ""
          }
          if message == "" {
            send_err_msg(
              conn,
              400,
              st(lang, "请填写异议内容", "Please enter the dispute content"),
            )
            return
          }
          if message.length() > MAX_DISPUTE_LEN {
            send_err_msg(
              conn,
              400,
              st(
                lang,
                "异议内容过长，请精简后再提交",
                "Dispute content is too long, please shorten and resubmit",
              ),
            )
            return
          }
          let p = match self.store.get_payslip(id) {
            Some(row) if row.user_id == user.user_id => row
            _ => {
              send_err_msg(
                conn,
                403,
                st(
                  lang,
                  "只能对自己的工资条提异议",
                  "You can only raise disputes on your own payslip",
                ),
              )
              return
            }
          }
          if p.status != "issued" {
            send_err_msg(
              conn,
              400,
              st(
                lang,
                "该工资条尚未发放，无法提异议",
                "This payslip has not been issued, disputes cannot be raised",
              ),
            )
            return
          }
          let dispute = self.store.create_dispute(id, user.user_id, message)
          let d : Map[String, Json] = Map([])
          d["disputeId"] = Json::number(dispute.id.to_double())
          d["period"] = Json::string(p.period)
          d["messageLen"] = Json::number(message.length().to_double())
          self.store.insert_audit_log(
            user.user_id,
            "dispute.open",
            target_type=Some("payslip"),
            target_id=Some(id.to_string()),
            detail=Some(Json::object(d)),
          )
          let names = self.nicknames_of([user.user_id], token)
          let admin_ids = self.resolve_admin_user_ids(token)
          let emp_name = names.get(user.user_id).unwrap_or("用户#\{user.user_id}")
          let _ = self.notify_dispute_raised(
            p.period,
            p.net,
            emp_name,
            message,
            admin_ids,
            token,
          )
          self.push_admin_badges(token_opt=token)
          send_ok(conn, dispute.to_json(), status=201)
          return
        }
      }

      // 28. POST /api/payslips/:id/note
      if sub == "note" && req.meth == @http.Post {
        if !user.is_admin {
          drain_body(body_reader)
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可修改备注",
              "Only administrators can edit remarks",
            ),
          )
          return
        }
        let id = match parse_pos_int32(Some(id_raw)) {
          Some(v) => v
          None => {
            drain_body(body_reader)
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        let body = read_json_object_opt(body_reader).unwrap_or(Map([]))
        let note = match body.get("remark") {
          Some(String(s)) => s.trim().to_owned()
          _ => ""
        }
        if note == "" {
          send_err_msg(
            conn,
            400,
            st(lang, "备注内容不能为空", "Remark content cannot be empty"),
          )
          return
        }
        let p = match self.store.get_payslip(id) {
          Some(row) => row
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "工资条不存在", "Payslip not found"),
            )
            return
          }
        }
        let append = body.get("append") != Some(Json::boolean(false))
        let next_remark = match (append, p.remark) {
          (true, Some(existing)) if existing != "" => "\{existing}\n\{note}"
          _ => note
        }
        let updated = match self.store.update_payslip_remark(id, Some(next_remark)) {
          Some(row) => row
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "工资条不存在", "Payslip not found"),
            )
            return
          }
        }
        let do_notify = body.get("notify") == Some(Json::boolean(true))
        let d : Map[String, Json] = Map([])
        d["userId"] = Json::number(updated.user_id.to_double())
        d["period"] = Json::string(updated.period)
        d["append"] = Json::boolean(append)
        d["note"] = Json::string(note)
        d["notify"] = Json::boolean(do_notify)
        self.store.insert_audit_log(
          user.user_id,
          "payslip.note",
          target_type=Some("payslip"),
          target_id=Some(updated.id.to_string()),
          detail=Some(Json::object(d)),
        )
        let mut notified_json : Json = Json::null()
        if do_notify {
          let names = self.resolve_users([updated.user_id], token)
          let nick = match names.get(updated.user_id) {
            Some(u) => u.nickname
            None => "用户#\{updated.user_id}"
          }
          let sent = self.notify_payslip_remark(updated, nick, note, token)
          notified_json = Json::boolean(sent)
        }
        let data : Map[String, Json] = Map([])
        data["payslip"] = updated.to_json()
        data["notified"] = notified_json
        send_ok(conn, Json::object(data))
        return
      }

      // 29. POST /api/payslips/:id/remind
      if sub == "remind" && req.meth == @http.Post {
        drain_body(body_reader)
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(lang, "仅管理员可催办", "Only administrators can send reminders"),
          )
          return
        }
        let id = match parse_pos_int32(Some(id_raw)) {
          Some(v) => v
          None => {
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        let p = match self.store.get_payslip(id) {
          Some(row) => row
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "工资条不存在", "Payslip not found"),
            )
            return
          }
        }
        if p.status != "issued" {
          send_err_msg(
            conn,
            400,
            st(
              lang,
              "仅已发放的工资条可催办",
              "Only issued payslips can be reminded",
            ),
          )
          return
        }
        let names = self.resolve_users([p.user_id], token)
        let nick = match names.get(p.user_id) {
          Some(u) => u.nickname
          None => "用户#\{p.user_id}"
        }
        let sent = self.notify_payslip_reminder(p, nick, token)
        let data : Map[String, Json] = Map([])
        data["id"] = Json::number(id.to_double())
        data["sent"] = Json::boolean(sent)
        send_ok(conn, Json::object(data))
        return
      }

      // 30. POST /api/payslips/:id/renotify
      if sub == "renotify" && req.meth == @http.Post {
        drain_body(body_reader)
        if !user.is_admin {
          send_err_msg(
            conn,
            403,
            st(
              lang,
              "仅管理员可重发通知",
              "Only administrators can resend notifications",
            ),
          )
          return
        }
        let id = match parse_pos_int32(Some(id_raw)) {
          Some(v) => v
          None => {
            send_err_msg(conn, 400, st(lang, "无效的 id", "Invalid id"))
            return
          }
        }
        let p = match self.store.get_payslip(id) {
          Some(row) => row
          None => {
            send_err_msg(
              conn,
              404,
              st(lang, "工资条不存在", "Payslip not found"),
            )
            return
          }
        }
        if p.status != "issued" {
          send_err_msg(
            conn,
            400,
            st(
              lang,
              "仅已发放的工资条可重发通知",
              "Only issued payslips can have notifications resent",
            ),
          )
          return
        }
        let names = self.resolve_users([p.user_id], token)
        let nick = match names.get(p.user_id) {
          Some(u) => u.nickname
          None => "用户#\{p.user_id}"
        }
        let sent = self.notify_payslip_issued(p, nick, token)
        let d : Map[String, Json] = Map([])
        d["userId"] = Json::number(p.user_id.to_double())
        d["period"] = Json::string(p.period)
        d["prevNotifyStatus"] = opt_str_json(p.notify_status)
        d["sent"] = Json::boolean(sent)
        self.store.insert_audit_log(
          user.user_id,
          "payslip.renotify",
          target_type=Some("payslip"),
          target_id=Some(id.to_string()),
          detail=Some(Json::object(d)),
        )
        if sent {
          self.push_admin_badges(token_opt=token)
        }
        let data : Map[String, Json] = Map([])
        data["id"] = Json::number(id.to_double())
        data["sent"] = Json::boolean(sent)
        send_ok(conn, Json::object(data))
        return
      }
    }

    drain_body(body_reader)
    send_err_msg(conn, 404, "API endpoint not found")
  } catch {
    e => {
      let f = @plugin_kit.to_api_fail(e)
      send_err_msg(
        conn,
        @plugin_kit.api_fail_status(f),
        @plugin_kit.api_fail_message(f),
      )
    }
  }
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    e => println("[payslip] server stopped: \{e}")
  }
}
