///|
/// Shared application state and HTTP router for the Mailroom (收发室) MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : ((String) -> Array[DepartmentLite])?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    upload_dir=config.upload_dir,
    default_timezone=config.default_timezone,
    photo_retention_days=config.photo_retention_days,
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
/// Send structured JSON error with precise HTTP status mapping for domain error prefixes:
/// - `CODE_INVALIDATED:` -> 410 Gone
/// - `CODE_COOLDOWN:` -> 429 Too Many Requests
/// - `VALUABLE_NO_PROXY:` -> 403 Forbidden (code = "VALUABLE_NO_PROXY")
async fn send_err(
  conn : @http.ServerConnection,
  err : @plugin_kit.ApiFail,
) -> Unit {
  let mut code = @plugin_kit.api_fail_code(err)
  let mut msg = @plugin_kit.api_fail_message(err)
  let mut status = @plugin_kit.api_fail_status(err)

  if msg.has_prefix("CODE_INVALIDATED:") {
    status = 410
    code = "CODE_INVALIDATED"
    msg = msg[17:].to_owned().trim().to_owned()
  } else if msg.has_prefix("CODE_COOLDOWN:") {
    status = 429
    code = "CODE_COOLDOWN"
    msg = msg[14:].to_owned().trim().to_owned()
  } else if msg.has_prefix("VALUABLE_NO_PROXY:") {
    status = 403
    code = "VALUABLE_NO_PROXY"
    msg = msg[18:].to_owned().trim().to_owned()
  }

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
) -> (Map[String, Json], String) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return (Map([]), "")
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为有效 JSON")
  }
  match parsed {
    Object(m) => (m, @plugin_kit.sha256_hex(bytes))
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON 对象")
  }
}

///|
/// Authenticate request and enrich with role bindings (admin / supervisor / clerk / finance / employee).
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
  let depot_ids : Array[Int32] = []
  let supervisor_depot_ids : Array[Int32] = []
  let mut is_admin = ctx.is_admin
  let mut is_supervisor = is_admin ||
    self.config.supervisor_user_ids.contains(ctx.userid)
  let mut is_clerk = is_admin
  let mut is_finance = is_admin

  if self.config.supervisor_user_ids.contains(ctx.userid) {
    let all_depots = self.store.list_depots() catch { _ => [] }
    for d in all_depots {
      if !supervisor_depot_ids.contains(d.id) {
        supervisor_depot_ids.push(d.id)
      }
      if !depot_ids.contains(d.id) {
        depot_ids.push(d.id)
      }
    }
  }

  for b in bindings {
    if b.role == "admin" {
      is_admin = true
      is_supervisor = true
      is_clerk = true
      is_finance = true
    } else if b.role == "supervisor" {
      is_supervisor = true
      if b.depot_id > 0 {
        if !supervisor_depot_ids.contains(b.depot_id) {
          supervisor_depot_ids.push(b.depot_id)
        }
        if !depot_ids.contains(b.depot_id) {
          depot_ids.push(b.depot_id)
        }
      }
    } else if b.role == "clerk" {
      is_clerk = true
      if b.depot_id > 0 && !depot_ids.contains(b.depot_id) {
        depot_ids.push(b.depot_id)
      }
    } else if b.role == "finance" {
      is_finance = true
    }
  }

  if is_admin {
    let all_depots = self.store.list_depots() catch { _ => [] }
    for d in all_depots {
      if !depot_ids.contains(d.id) { depot_ids.push(d.id) }
      if !supervisor_depot_ids.contains(d.id) { supervisor_depot_ids.push(d.id) }
    }
  }

  if is_admin { roles.push("admin") }
  if is_supervisor { roles.push("supervisor") }
  if is_clerk { roles.push("clerk") }
  if is_finance { roles.push("finance") }

  // Keep user synced in local directory
  let now = @plugin_kit.now_iso()
  let nick = if ctx.nickname.trim().to_owned() == "" {
    "成员#\{ctx.userid}"
  } else {
    ctx.nickname.trim().to_owned()
  }
  self.store.upsert_directory_user({
    userid: ctx.userid,
    nickname: nick,
    avatar: normalize_avatar(
      ctx.userimg,
      dootask_server=self.config.dootask_server,
    ),
    department_id: 0,
    department_name: "",
    phone_tail: "",
    status: "active",
    updated_at: now,
  }) catch {
    _ => ()
  }

  {
    userid: ctx.userid,
    nickname: nick,
    email: ctx.email,
    avatar: normalize_avatar(
      ctx.userimg,
      dootask_server=self.config.dootask_server,
    ),
    roles,
    depot_ids,
    supervisor_depot_ids,
    is_admin,
    is_supervisor,
    is_clerk,
    is_finance,
    token: ctx.token,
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
fn query_int(query : Map[String, String], key : String, default_val : Int32) -> Int32 {
  match query.get(key) {
    Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    None => default_val
  }
}

///|
fn query_str(query : Map[String, String], key : String) -> String {
  query.get(key).unwrap_or("").trim().to_owned()
}

///|
fn require_staff(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_staff() {
    raise @plugin_kit.Forbidden("该操作仅限收发室前台、主管或管理员")
  }
}

///|
fn require_admin(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("该操作仅限收发室管理员")
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body, conn) => {
    self.handle_request(req, body, conn)
  }) catch {
    _ => ()
  }
}

///|
async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let rel_path = @plugin_kit.strip_app_prefix("/apps/mailroom", raw_path)
  let path = if rel_path == "" { "/" } else { "/" + rel_path }
  let method_str = match req.meth {
    Get => "GET"
    Post => "POST"
    Put => "PUT"
    Delete => "DELETE"
    Patch => "PATCH"
    Head => "HEAD"
    Options => "OPTIONS"
    _ => "OTHER"
  }

  if method_str == "OPTIONS" {
    drain_body(body)
    let hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    hdr[@http.CaseInsensitiveString("Access-Control-Allow-Origin")] = "*"
    hdr[@http.CaseInsensitiveString("Access-Control-Allow-Methods")] = "GET,POST,PUT,DELETE,OPTIONS"
    hdr[@http.CaseInsensitiveString("Access-Control-Allow-Headers")] = "Authorization,Content-Type,Idempotency-Key"
    @plugin_kit.send_text(conn, 204, "", extra_headers=hdr)
    return
  }

  // Non-API paths -> serve SPA static files with Brotli/Gzip support
  if !path.has_prefix("/api/") && path != "/api" {
    drain_body(body)
    let is_head = method_str == "HEAD"
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/mailroom",
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(path)

  // Public endpoints (no Bearer token required)
  if method_str == "GET" && path == "/api/health" {
    drain_body(body)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["app"] = Json::string("mailroom")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Public sanitized proxy voucher endpoint: /api/public/grants/:token
  if method_str == "GET" &&
    segs.length() == 4 &&
    segs[0] == "api" &&
    segs[1] == "public" &&
    segs[2] == "grants" {
    drain_body(body)
    let hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    hdr[@http.CaseInsensitiveString("Cache-Control")] = "no-store, private"
    hdr[@http.CaseInsensitiveString("Referrer-Policy")] = "no-referrer"
    let voucher = self.store.get_public_grant_voucher(segs[3]) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    match voucher {
      Some(v) => @plugin_kit.send_json(conn, 200, v, extra_headers=hdr)
      None => {
        // Neutral error without leaking existence/reason
        let m : Map[String, Json] = Map([])
        m["valid"] = Json::boolean(false)
        m["status"] = Json::string("invalid")
        m["message"] = Json::string("代领凭据无效、已使用或已过期")
        @plugin_kit.send_json(conn, 404, Json::object(m), extra_headers=hdr)
      }
    }
    return
  }

  // All remaining /api/* routes require authenticated user
  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body)
      send_err(conn, e)
      return
    }
  }

  try {
    self.dispatch_api(method_str, path, segs, query, req.headers, body, conn, user)
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
async fn AppState::dispatch_api(
  self : AppState,
  meth : String,
  path : String,
  segs : Array[String],
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body : &@io.Reader,
  conn : @http.ServerConnection,
  user : AuthUser,
) -> Unit {
  let idem_key = header_val(headers, "Idempotency-Key").trim().to_owned()

  // GET /api/me
  if meth == "GET" && path == "/api/me" {
    drain_body(body)
    let depots = self.store.list_depots()
    let visible_depots = if user.is_admin || user.is_finance || !user.is_staff() {
      depots
    } else {
      depots.filter(d => user.can_access_depot(d.id))
    }
    let m : Map[String, Json] = Map([])
    m["user"] = user.to_json()
    m["depots"] = Json::array(visible_depots.map(d => d.to_json()))
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/dashboard
  if meth == "GET" && path == "/api/dashboard" {
    drain_body(body)
    let did = query_int(query, "depot_id", 0)
    let stats = self.store.get_dashboard_stats(user, depot_id=did)
    @plugin_kit.send_json(conn, 200, stats)
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if meth == "GET" && path == "/api/unified-search" {
    drain_body(body)
    let raw_term = match query.get("term") {
      Some(v) => v.trim().to_owned()
      None => query.get("q").unwrap_or("").trim().to_owned()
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
    let lang_header = header_val(headers, "Accept-Language").to_lower()
    let is_en = lang_header.has_prefix("en")

    let entries : Array[Json] = []
    let mut has_more = false
    if raw_term != "" {
      let fetch_limit = offset + limit + 1
      let parcels = self.store.search_parcels_for_user(
        user,
        raw_term,
        limit=fetch_limit,
      )
      let outbounds = self.store.search_outbound_for_user(
        user,
        raw_term,
        limit=fetch_limit,
      )
      let grants = self.store.search_delegated_grants_for_user(
        user,
        raw_term,
        limit=fetch_limit,
      )

      let seen_parcel_ids : Map[String, Bool] = Map([])
      let rows : Array[UnifiedSearchRow] = []

      for p in parcels {
        seen_parcel_ids[p.id] = true
        let title = if p.recipient_name != "" {
          "\{p.parcel_no} · \{p.recipient_name}"
        } else if p.carrier != "" {
          "\{p.parcel_no} · \{p.carrier}"
        } else {
          p.parcel_no
        }
        let desc_parts : Array[String] = []
        if p.carrier != "" || p.tracking_no != "" {
          let carrier_part = if p.carrier != "" && p.tracking_no != "" {
            "\{p.carrier} \{p.tracking_no}"
          } else if p.carrier != "" {
            p.carrier
          } else {
            p.tracking_no
          }
          desc_parts.push(carrier_part)
        }
        if p.depot_name != "" || p.shelf_code != "" {
          let loc = if p.depot_name != "" && p.shelf_code != "" {
            if is_en {
              "\{p.depot_name} Shelf \{p.shelf_code}"
            } else {
              "\{p.depot_name} 货架 \{p.shelf_code}"
            }
          } else if p.depot_name != "" {
            p.depot_name
          } else {
            p.shelf_code
          }
          desc_parts.push(loc)
        }
        if p.unit_count > 1 {
          desc_parts.push(
            if is_en {
              "\{p.unit_count} units"
            } else {
              "共 \{p.unit_count} 件"
            },
          )
        }
        let note_clean = compact_summary(p.notes, 80)
        if note_clean != "" {
          desc_parts.push(note_clean)
        }

        let tags : Array[Json] = []
        tags.push(
          make_search_tag(if is_en { "Parcel" } else { "收件包裹" }, "info"),
        )
        let (st_label, st_tone) = parcel_status_tag(p.status, is_en)
        tags.push(make_search_tag(st_label, st_tone))
        if p.is_damaged {
          tags.push(
            make_search_tag(if is_en { "Damaged" } else { "破损" }, "danger"),
          )
        } else if p.is_cold {
          tags.push(
            make_search_tag(if is_en { "Cold" } else { "冷藏" }, "info"),
          )
        } else if p.is_valuable {
          tags.push(
            make_search_tag(
              if is_en { "Valuable" } else { "贵重" },
              "warning",
            ),
          )
        } else if p.shelf_code != "" {
          tags.push(make_search_tag(p.shelf_code, "muted"))
        }

        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string(
          if user.is_staff() && user.can_access_depot(p.depot_id) {
            "pending"
          } else {
            "my"
          },
        )
        open_query["parcel_id"] = Json::string(p.id)
        open_query["depot_id"] = Json::number(p.depot_id.to_double())

        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let activity = if p.updated_at != "" { p.updated_at } else { p.arrived_at }
        let entry_id = "parcel:\{p.id}"
        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string(entry_id)
        entry["title"] = Json::string(title)
        entry["desc"] = Json::string(desc_parts.join(" · "))
        entry["activity"] = Json::string(activity)
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        rows.push({ id: entry_id, activity, json: Json::object(entry) })
      }

      for o in outbounds {
        let title = if o.recipient_name != "" {
          "\{o.shipment_no} · \{o.recipient_name}"
        } else {
          o.shipment_no
        }
        let desc_parts : Array[String] = []
        if o.destination != "" {
          desc_parts.push(compact_summary(o.destination, 60))
        }
        if o.carrier != "" || o.tracking_no != "" {
          let carrier_part = if o.carrier != "" && o.tracking_no != "" {
            "\{o.carrier} \{o.tracking_no}"
          } else if o.carrier != "" {
            o.carrier
          } else {
            o.tracking_no
          }
          desc_parts.push(carrier_part)
        }
        if o.sender_name != "" {
          let sender_part = if o.department_name != "" {
            "\{o.sender_name} (\{o.department_name})"
          } else {
            o.sender_name
          }
          desc_parts.push(sender_part)
        }
        let note_clean = compact_summary(o.notes, 60)
        if note_clean != "" {
          desc_parts.push(note_clean)
        }

        let tags : Array[Json] = []
        tags.push(
          make_search_tag(if is_en { "Outbound" } else { "寄件" }, "info"),
        )
        let (st_label, st_tone) = outbound_status_tag(o.status, is_en)
        tags.push(make_search_tag(st_label, st_tone))
        if o.carrier != "" {
          tags.push(make_search_tag(o.carrier, "muted"))
        }

        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("outbound")
        open_query["outbound_id"] = Json::string(o.id)
        open_query["depot_id"] = Json::number(o.depot_id.to_double())

        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let activity = if o.updated_at != "" { o.updated_at } else { o.created_at }
        let entry_id = "outbound:\{o.id}"
        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string(entry_id)
        entry["title"] = Json::string(title)
        entry["desc"] = Json::string(desc_parts.join(" · "))
        entry["activity"] = Json::string(activity)
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        rows.push({ id: entry_id, activity, json: Json::object(entry) })
      }

      for g in grants {
        if seen_parcel_ids.contains(g.parcel_id) {
          continue
        }
        let title = if is_en {
          "\{g.parcel_no} · Proxy from \{g.grantor_name}"
        } else {
          "\{g.parcel_no} · 代领自 \{g.grantor_name}"
        }
        let desc = if is_en {
          "\{g.depot_name} · One-time proxy pickup grant"
        } else {
          "\{g.depot_name} · 一次代领授权凭据"
        }
        let tags : Array[Json] = [
          make_search_tag(if is_en { "Proxy" } else { "代领授权" }, "info"),
          make_search_tag(if is_en { "Active" } else { "生效中" }, "success"),
        ]
        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("my")
        open_query["grant_id"] = Json::string(g.id)

        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry_id = "grant:\{g.id}"
        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string(entry_id)
        entry["title"] = Json::string(title)
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(g.created_at)
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        rows.push({ id: entry_id, activity: g.created_at, json: Json::object(entry) })
      }

      rows.sort_by((a, b) => {
        let cmp = b.activity.compare(a.activity)
        if cmp != 0 { cmp } else { a.id.compare(b.id) }
      })

      let end_idx = if offset + limit < rows.length() {
        offset + limit
      } else {
        rows.length()
      }
      has_more = rows.length() > offset + limit
      for i = offset; i < end_idx; i = i + 1 {
        entries.push(rows[i].json)
      }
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

  // GET /api/depots
  if meth == "GET" && path == "/api/depots" {
    drain_body(body)
    let all = self.store.list_depots()
    let list = if user.is_admin || user.is_finance || !user.is_staff() {
      all
    } else {
      all.filter(d => user.can_access_depot(d.id))
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(list.map(d => d.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/depots or PUT /api/depots/:id
  if (meth == "POST" && path == "/api/depots") ||
    (meth == "PUT" && segs.length() == 3 && segs[1] == "depots") {
    require_admin(user)
    let (obj, _) = read_json_obj(body)
    let id = if segs.length() == 3 {
      @string.parse_int(segs[2]) catch { _ => 0 }
    } else {
      json_int(obj, "id", 0)
    }
    let depot = self.store.save_depot(
      id,
      json_str(obj, "code", ""),
      json_str(obj, "name", ""),
      json_str(obj, "campus", ""),
      json_str(obj, "timezone", self.config.default_timezone),
      json_int(obj, "photo_retention_days", self.config.photo_retention_days),
      json_str(obj, "remind_hours", "24,72"),
      json_int(obj, "max_code_failures", 5),
      json_int(obj, "cooldown_seconds", 300),
      json_int(obj, "group_dialog_id", 0),
    )
    @plugin_kit.send_json(conn, if id > 0 { 200 } else { 201 }, depot.to_json())
    return
  }

  // GET /api/shelves
  if meth == "GET" && path == "/api/shelves" {
    drain_body(body)
    let did = query_int(query, "depot_id", 0)
    if did > 0 && user.is_staff() && !user.can_access_depot(did) {
      raise @plugin_kit.Forbidden("无权查看非所属园区货架")
    }
    let all = self.store.list_shelves(depot_id=did)
    let filtered = if user.is_admin || !user.is_staff() {
      all
    } else {
      all.filter(s => user.can_access_depot(s.depot_id))
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(filtered.map(s => s.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/shelves
  if meth == "POST" && path == "/api/shelves" {
    require_staff(user)
    let (obj, _) = read_json_obj(body)
    let did = json_int(obj, "depot_id", 0)
    if !user.can_access_depot(did) {
      raise @plugin_kit.Forbidden("无权维护非所属园区货架")
    }
    let shelf = self.store.upsert_shelf(
      did,
      json_str(obj, "code", ""),
      json_str(obj, "zone", "A"),
      json_str(obj, "rack_type", "standard"),
      json_int(obj, "capacity", 40),
    )
    @plugin_kit.send_json(conn, 201, shelf.to_json())
    return
  }

  // POST /api/shelves/import-csv
  if meth == "POST" && path == "/api/shelves/import-csv" {
    require_staff(user)
    let (obj, _) = read_json_obj(body)
    let did = json_int(obj, "depot_id", 0)
    if !user.can_access_depot(did) {
      raise @plugin_kit.Forbidden("无权导入非所属园区货架模板")
    }
    let (imported, skipped, errors) = self.store.import_shelves_csv(
      did,
      json_str(obj, "csv", ""),
    )
    let m : Map[String, Json] = Map([])
    m["imported"] = Json::number(imported.to_double())
    m["skipped"] = Json::number(skipped.to_double())
    m["errors"] = Json::array(errors.map(e => Json::string(e)))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/roles, POST /api/roles, DELETE /api/roles/:id
  if meth == "GET" && path == "/api/roles" {
    drain_body(body)
    require_admin(user)
    let list = self.store.list_role_bindings()
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(list.map(r => r.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if meth == "POST" && path == "/api/roles" {
    require_admin(user)
    let (obj, _) = read_json_obj(body)
    let b = self.store.add_role_binding(
      json_int(obj, "userid", 0),
      json_str(obj, "nickname", ""),
      json_str(obj, "role", ""),
      json_int(obj, "depot_id", 0),
    )
    @plugin_kit.send_json(conn, 201, b.to_json())
    return
  }
  if meth == "DELETE" && segs.length() == 3 && segs[1] == "roles" {
    drain_body(body)
    require_admin(user)
    let id = @string.parse_int(segs[2]) catch { _ => 0 }
    self.store.delete_role_binding(id)
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/directory/users, GET /api/departments, POST /api/org/sync
  if meth == "GET" && path == "/api/directory/users" {
    drain_body(body)
    let kw = query_str(query, "keyword")
    let list = self.store.list_directory_users(keyword=kw)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(list.map(u => u.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if meth == "GET" && path == "/api/departments" {
    drain_body(body)
    let depts = self.list_host_departments(user.token)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(depts.map(d => d.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if meth == "POST" && path == "/api/org/sync" {
    drain_body(body)
    require_admin(user)
    let r = self.sync_organization(user)
    let m : Map[String, Json] = Map([])
    m["departments"] = Json::number(r.departments.to_double())
    m["fetched_users"] = Json::number(r.fetched_users.to_double())
    m["created"] = Json::number(r.created.to_double())
    m["updated"] = Json::number(r.updated.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/parcels/my (OpenAPI: listMyParcels)
  if meth == "GET" && path == "/api/parcels/my" {
    drain_body(body)
    let status = query_str(query, "status")
    let list = self.store.list_parcels(
      recipient_userid=user.userid,
      status~,
      limit=100,
    )
    let grants = self.store.list_my_delegated_grants(user.userid)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(list.map(p => p.to_json(include_pickup_code=true)))
    m["grants"] = Json::array(grants.map(g => g.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/parcels/overdue (OpenAPI: listOverdueParcels)
  if meth == "GET" && path == "/api/parcels/overdue" {
    drain_body(body)
    require_staff(user)
    let did = query_int(query, "depot_id", 0)
    let hours = query_int(query, "hours", 24)
    if did > 0 && !user.can_access_depot(did) {
      raise @plugin_kit.Forbidden("无权查看非所属园区滞留包裹")
    }
    let scope_depots = if did > 0 { [did] } else { user.depot_ids }
    let list = self.store.list_parcels(
      depot_ids=scope_depots,
      allow_all_depots=user.is_admin && did <= 0,
      overdue_hours=if hours > 0 { hours } else { 24 },
      limit=200,
    )
    let m : Map[String, Json] = Map([])
    m["hours"] = Json::number(hours.to_double())
    m["items"] = Json::array(list.map(p => p.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/parcels/scan?code=...&depot_id=...
  // BLOCKING INVARIANT #5: Cross-site clerk zero-leak scan lookup!
  if meth == "GET" && path == "/api/parcels/scan" {
    drain_body(body)
    require_staff(user)
    let code = query_str(query, "code")
    let did = query_int(query, "depot_id", 0)
    if code == "" {
      raise @plugin_kit.BadRequest("CODE_REQUIRED", "请扫描或输入运单号或包裹号")
    }
    if did > 0 && !user.can_access_depot(did) {
      raise @plugin_kit.Forbidden("无权扫描非所属园区包裹")
    }
    let allowed = if did > 0 { [did] } else { user.depot_ids }
    let found = self.store.find_parcel_by_tracking_in_depots(
      code,
      allowed,
      allow_all=user.is_admin && did <= 0,
    )
    match found {
      Some(p) => {
        let units = self.store.list_package_units(p.id)
        let m : Map[String, Json] = Map([])
        m["parcel"] = p.to_json()
        m["units"] = Json::array(units.map(u => u.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(m))
      }
      None =>
        // Sanitized 404: never reveals whether tracking number exists in another campus!
        raise @plugin_kit.NotFound("未在本园区找到该运单号对应的包裹")
    }
    return
  }

  // GET /api/parcels
  if meth == "GET" && path == "/api/parcels" {
    drain_body(body)
    require_staff(user)
    let did = query_int(query, "depot_id", 0)
    if did > 0 && !user.can_access_depot(did) {
      raise @plugin_kit.Forbidden("无权查看非所属园区包裹列表")
    }
    let status = query_str(query, "status")
    let keyword = query_str(query, "keyword")
    let flag = query_str(query, "flag")
    let overdue = query_int(query, "overdue_hours", 0)
    let scope_depots = if did > 0 { [did] } else { user.depot_ids }
    let list = self.store.list_parcels(
      depot_ids=scope_depots,
      allow_all_depots=user.is_admin && did <= 0,
      status~,
      keyword~,
      flag~,
      overdue_hours=overdue,
      limit=200,
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(list.map(p => p.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/parcels/intake
  if meth == "POST" && path == "/api/parcels/intake" {
    require_staff(user)
    let (obj, payload_hash) = read_json_obj(body)
    if idem_key != "" {
      match self.store.check_idempotency(idem_key, user.userid, meth, path, payload_hash) {
        Some((sc, cached)) => {
          @plugin_kit.send_text(conn, sc, cached, content_type="application/json; charset=utf-8")
          return
        }
        None => ()
      }
    }
    let did = {
      let x = json_int(obj, "depot_id", 0)
      if x > 0 { x } else if !user.depot_ids.is_empty() { user.depot_ids[0] } else { 1 }
    }
    if !user.can_access_depot(did) {
      raise @plugin_kit.Forbidden("无权向非所属园区录入包裹")
    }
    let parcel = self.store.intake_parcel(
      did,
      json_str(obj, "carrier", "顺丰速运"),
      json_str(obj, "tracking_no", ""),
      json_int(obj, "unit_count", 1),
      json_int(obj, "recipient_userid", 0),
      json_str(obj, "recipient_name", ""),
      json_str(obj, "recipient_dept", ""),
      json_str(obj, "recipient_tail", ""),
      json_int(obj, "shelf_id", 0),
      json_str(obj, "shelf_code", ""),
      json_bool(obj, "is_cold", false),
      json_bool(obj, "is_valuable", false),
      json_bool(obj, "is_damaged", false),
      json_str(obj, "batch_no", ""),
      json_str(obj, "notes", ""),
      user,
    )
    // Notify recipient on arrival (best-effort)
    if parcel.recipient_userid > 0 {
      let tag = if parcel.is_cold { "【冷藏件】" } else if parcel.is_valuable { "【贵重件·仅本人领】" } else { "" }
      let msg = "【包裹到件通知】\{tag}您的 \{parcel.carrier} 包裹（\{parcel.parcel_no}，共 \{parcel.unit_count} 件）已到达「\{parcel.depot_name}」货架 \{parcel.shelf_code}，请打开收发室应用查看实时取件码领取。"
      let _ = self.notify_user(parcel.recipient_userid, msg, operator_token=Some(user.token))
      self.sync_user_badge(parcel.recipient_userid)
    }
    let units = self.store.list_package_units(parcel.id)
    let m : Map[String, Json] = Map([])
    m["parcel"] = parcel.to_json(include_pickup_code=true)
    m["units"] = Json::array(units.map(u => u.to_json()))
    let resp_json = Json::object(m)
    if idem_key != "" {
      self.store.save_idempotency(
        idem_key,
        user.userid,
        meth,
        path,
        payload_hash,
        201,
        resp_json.stringify(),
      )
    }
    @plugin_kit.send_json(conn, 201, resp_json)
    return
  }

  // POST /api/parcels/void-batch
  if meth == "POST" && path == "/api/parcels/void-batch" {
    require_staff(user)
    let (obj, _) = read_json_obj(body)
    let count = self.store.void_intake(
      json_str(obj, "batch_no", ""),
      json_str(obj, "parcel_id", ""),
      json_str(obj, "reason", "批次错录撤回"),
      user,
    )
    let m : Map[String, Json] = Map([])
    m["voided_count"] = Json::number(count.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/pickup/verify
  if meth == "POST" && path == "/api/pickup/verify" {
    let (obj, _) = read_json_obj(body)
    let mode = json_str(obj, "mode", "code")
    if mode != "employee_confirm" {
      require_staff(user)
    }
    let (parcel, units, picked_now) = self.store.verify_and_pickup(
      json_int(obj, "depot_id", 0),
      json_str(obj, "parcel_id", ""),
      json_str(obj, "code", ""),
      mode,
      json_str_array(obj, "unit_ids"),
      json_int(obj, "pick_count", 0),
      json_str(obj, "signature_note", ""),
      user,
    )
    if parcel.recipient_userid > 0 {
      self.sync_user_badge(parcel.recipient_userid)
    }
    let m : Map[String, Json] = Map([])
    m["parcel"] = parcel.to_json()
    m["units"] = Json::array(units.map(u => u.to_json()))
    m["picked_now"] = Json::number(picked_now.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Parcel detail & sub-routes: /api/parcels/:id[/action]
  if segs.length() >= 3 && segs[0] == "api" && segs[1] == "parcels" {
    let pid = segs[2]
    if meth == "GET" && segs.length() == 3 {
      drain_body(body)
      let parcel = match self.store.get_parcel(pid) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("未找到指定包裹")
      }
      let is_owner = parcel.recipient_userid > 0 && parcel.recipient_userid == user.userid
      let can_depot = user.can_access_depot(parcel.depot_id)
      if !is_owner && !can_depot {
        // Cross-site clerk zero-leak!
        raise @plugin_kit.NotFound("未在本园区找到指定包裹")
      }
      let units = self.store.list_package_units(pid)
      let events = self.store.list_custody_events(pid)
      let grants = self.store.list_parcel_grants(pid)
      let photos = self.store.list_parcel_photos(pid)
      let m : Map[String, Json] = Map([])
      m["parcel"] = parcel.to_json(include_pickup_code=is_owner)
      m["units"] = Json::array(units.map(u => u.to_json()))
      m["events"] = Json::array(events.map(e => e.to_json()))
      m["grants"] = Json::array(grants.map(g => g.to_json()))
      m["photos"] = Json::array(photos.map(ph => ph.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if meth == "POST" && segs.length() == 4 {
      let action = segs[3]
      if action == "reassign" {
        require_staff(user)
        let (obj, _) = read_json_obj(body)
        let p = self.store.reassign_parcel(
          pid,
          json_int(obj, "recipient_userid", 0),
          json_str(obj, "recipient_name", ""),
          json_str(obj, "recipient_dept", ""),
          json_str(obj, "recipient_tail", ""),
          json_str(obj, "reason", "核验改派"),
          user,
        )
        if p.recipient_userid > 0 {
          let _ = self.notify_user(
            p.recipient_userid,
            "【包裹认领/改派通知】包裹 \{p.parcel_no} 已归属至您，请打开收发室应用查看最新取件码领取。",
            operator_token=Some(user.token),
          )
          self.sync_user_badge(p.recipient_userid)
        }
        @plugin_kit.send_json(conn, 200, p.to_json(include_pickup_code=true))
        return
      }
      if action == "move" {
        require_staff(user)
        let (obj, _) = read_json_obj(body)
        let p = self.store.move_parcel_shelf(
          pid,
          json_int(obj, "shelf_id", 0),
          json_str(obj, "shelf_code", ""),
          json_str_array(obj, "unit_ids"),
          user,
        )
        @plugin_kit.send_json(conn, 200, p.to_json())
        return
      }
      if action == "rotate-code" {
        drain_body(body)
        let p = self.store.rotate_pickup_code(pid, user)
        @plugin_kit.send_json(conn, 200, p.to_json(include_pickup_code=true))
        return
      }
      if action == "exception" {
        let (obj, _) = read_json_obj(body)
        let p = self.store.update_exception_state(
          pid,
          json_str(obj, "action", "confirm"),
          json_str(obj, "note", ""),
          user,
        )
        @plugin_kit.send_json(conn, 200, p.to_json())
        return
      }
      if action == "return" {
        require_staff(user)
        let (obj, _) = read_json_obj(body)
        let p = self.store.return_parcel_to_carrier(
          pid,
          json_str(obj, "receipt_no", ""),
          json_str(obj, "reason", "滞留超期退回承运商"),
          user,
        )
        if p.recipient_userid > 0 {
          self.sync_user_badge(p.recipient_userid)
        }
        @plugin_kit.send_json(conn, 200, p.to_json())
        return
      }
      if action == "grants" {
        let (obj, _) = read_json_obj(body)
        let g = self.store.create_pickup_grant(
          pid,
          json_int(obj, "delegate_userid", 0),
          json_str(obj, "delegate_name", ""),
          json_int(obj, "ttl_hours", 24),
          user,
        )
        if g.delegate_userid > 0 {
          let _ = self.notify_user(
            g.delegate_userid,
            "【一次代领授权】\{user.nickname} 授权您代领包裹（站点：\{g.depot_name}），代领短码：\{g.short_code}（一次有效，随时可撤回）。",
            operator_token=Some(user.token),
          )
        }
        @plugin_kit.send_json(conn, 201, g.to_json())
        return
      }
      if action == "photos" {
        require_staff(user)
        let ctype = header_val(headers, "Content-Type")
        let raw_bytes = @plugin_kit.read_body_bytes(body, 12 * 1024 * 1024)
        let (fname, mime, data, kind) = if ctype.to_lower().contains("multipart/form-data") {
          let parts = @plugin_kit.parse_multipart(ctype, raw_bytes)
          let mut f = "photo.jpg"
          let mut mt = "image/jpeg"
          let mut b : Bytes = b""
          let mut k = "damage"
          for pt in parts {
            if pt.name == "kind" {
              k = @utf8.decode(pt.data) catch { _ => "damage" }
            } else if pt.filename is Some(fnm) && fnm != "" {
              f = fnm
              mt = pt.content_type
              b = pt.data
            }
          }
          (f, mt, b, k)
        } else {
          let txt = @utf8.decode(raw_bytes) catch {
            _ => raise @plugin_kit.BadRequest("INVALID_BODY", "照片上传载荷无效")
          }
          let parsed = @json.parse(txt) catch {
            _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体需为 JSON 或 multipart")
          }
          match parsed {
            Object(m) => {
              let b64 = json_str(m, "data_base64", "")
              let decoded = match @plugin_kit.base64_decode(b64) {
                Some(d) => d
                None => raise @plugin_kit.BadRequest("INVALID_BASE64", "无效的图片 Base64")
              }
              (
                json_str(m, "filename", "damage.png"),
                json_str(m, "mime", "image/png"),
                decoded,
                json_str(m, "kind", "damage"),
              )
            }
            _ => raise @plugin_kit.BadRequest("INVALID_JSON", "无效的照片上传格式")
          }
        }
        let ph = self.store.save_parcel_photo(pid, kind, fname, mime, data, user)
        @plugin_kit.send_json(conn, 201, ph.to_json())
        return
      }
    }
  }

  // GET /api/photos/:id (authenticated & scoped download)
  if meth == "GET" && segs.length() == 3 && segs[1] == "photos" {
    drain_body(body)
    let ph = match self.store.get_parcel_photo(segs[2]) {
      Some(x) if x.deleted_at == "" => x
      _ => raise @plugin_kit.NotFound("照片不存在或已按保留期清理")
    }
    let parcel = self.store.get_parcel(ph.parcel_id)
    let is_owner = match parcel {
      Some(p) => p.recipient_userid > 0 && p.recipient_userid == user.userid
      None => false
    }
    if !is_owner && !user.can_access_depot(ph.depot_id) {
      raise @plugin_kit.NotFound("照片不存在")
    }
    let full_path = "\{self.config.upload_dir}/\{ph.file_key}"
    let data = @fs.read_file(full_path).binary() catch {
      _ => raise @plugin_kit.NotFound("照片文件已清理")
    }
    let hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    hdr[@http.CaseInsensitiveString("Cache-Control")] = "private, max-age=300"
    hdr[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "inline",
      ph.filename,
    )
    @plugin_kit.send_bytes(conn, 200, data, content_type=ph.mime, extra_headers=hdr)
    return
  }

  // POST /api/grants/:id/revoke
  if meth == "POST" &&
    segs.length() == 4 &&
    segs[1] == "grants" &&
    segs[3] == "revoke" {
    let (obj, _) = read_json_obj(body)
    let g = self.store.revoke_pickup_grant(
      segs[2],
      json_str(obj, "reason", "授权人主动撤回"),
      user,
    )
    @plugin_kit.send_json(conn, 200, g.to_json())
    return
  }

  // Disputes: GET /api/disputes, POST /api/disputes, POST /api/disputes/:id/witness-return, POST /api/disputes/:id/task
  if meth == "GET" && path == "/api/disputes" {
    drain_body(body)
    let list = if user.is_admin {
      self.store.list_disputes(allow_all=true)
    } else if user.is_staff() {
      self.store.list_disputes(depot_ids=user.depot_ids, allow_all=false)
    } else {
      self.store.list_disputes(owner_userid=user.userid)
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(list.map(d => d.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if meth == "POST" && path == "/api/disputes" {
    let (obj, _) = read_json_obj(body)
    let d = self.store.open_dispute(
      json_str(obj, "parcel_id", ""),
      json_str(obj, "reason", ""),
      user,
    )
    @plugin_kit.send_json(conn, 201, d.to_json())
    return
  }
  if meth == "POST" &&
    segs.length() == 4 &&
    segs[1] == "disputes" &&
    segs[3] == "witness-return" {
    let (obj, _) = read_json_obj(body)
    let (d, p) = self.store.witness_dispute_return(
      segs[2],
      json_str_array(obj, "unit_ids"),
      json_str(obj, "resolution_note", "主管见证实物归还，重发新取件码"),
      json_bool(obj, "unfreeze_photos", false),
      user,
    )
    if p.recipient_userid > 0 {
      let _ = self.notify_user(
        p.recipient_userid,
        "【错领归还重发通知】您的包裹 \{p.parcel_no} 已由站点主管见证实物归还，新取件码已生成，请打开收发室查看。",
        operator_token=Some(user.token),
      )
      self.sync_user_badge(p.recipient_userid)
    }
    let m : Map[String, Json] = Map([])
    m["dispute"] = d.to_json()
    m["parcel"] = p.to_json(include_pickup_code=true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if meth == "POST" &&
    segs.length() == 4 &&
    segs[1] == "disputes" &&
    segs[3] == "task" {
    let (obj, _) = read_json_obj(body)
    let tid = json_int(obj, "task_id", 0)
    if tid <= 0 {
      raise @plugin_kit.BadRequest("INVALID_TASK", "请提供有效任务 ID")
    }
    self.store.attach_dispute_task(segs[2], tid)
    let m : Map[String, Json] = Map([])
    m["attached"] = Json::boolean(true)
    m["task_id"] = Json::number(tid.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Outbound shipments & cost allocation
  if meth == "GET" && path == "/api/outbound" {
    drain_body(body)
    let status = query_str(query, "status")
    let did = query_int(query, "depot_id", 0)
    let list = if user.is_admin || user.is_finance {
      self.store.list_outbound_shipments(
        depot_ids=if did > 0 { [did] } else { [] },
        allow_all=did <= 0,
        status~,
      )
    } else if user.is_staff() {
      self.store.list_outbound_shipments(
        depot_ids=if did > 0 && user.can_access_depot(did) {
          [did]
        } else {
          user.depot_ids
        },
        allow_all=false,
        status~,
      )
    } else {
      self.store.list_outbound_shipments(sender_userid=user.userid, status~)
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(list.map(o => o.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if meth == "POST" && path == "/api/outbound" {
    let (obj, _) = read_json_obj(body)
    let did = {
      let x = json_int(obj, "depot_id", 0)
      if x > 0 { x } else { 1 }
    }
    let o = self.store.create_outbound_shipment(
      did,
      json_int(obj, "department_id", 0),
      json_str(obj, "department_name", ""),
      json_str(obj, "recipient_name", ""),
      json_str(obj, "recipient_phone_tail", ""),
      json_str(obj, "destination", ""),
      json_str(obj, "carrier", "顺丰速运"),
      json_double(obj, "weight_kg", 0.5),
      json_int(obj, "fee_cents", 0),
      json_str(obj, "cost_center", ""),
      json_str(obj, "notes", ""),
      user,
    )
    @plugin_kit.send_json(conn, 201, o.to_json())
    return
  }
  if meth == "POST" &&
    segs.length() == 4 &&
    segs[1] == "outbound" &&
    segs[3] == "advance" {
    let (obj, _) = read_json_obj(body)
    let o = self.store.advance_outbound_shipment(
      segs[2],
      json_str(obj, "status", "received_at_desk"),
      json_str(obj, "carrier", ""),
      json_str(obj, "tracking_no", ""),
      json_double(obj, "weight_kg", 0.0),
      json_int(obj, "fee_cents", -1),
      json_str(obj, "cost_center", ""),
      json_str(obj, "notes", ""),
      user,
    )
    @plugin_kit.send_json(conn, 200, o.to_json())
    return
  }
  if meth == "GET" && path == "/api/outbound/allocation" {
    drain_body(body)
    if !user.is_admin && !user.is_finance && !user.is_supervisor {
      raise @plugin_kit.Forbidden("寄件部门费用分摊仅限财务、站点主管或管理员查看")
    }
    let did = query_int(query, "depot_id", 0)
    let rows = self.store.outbound_cost_allocation(depot_id=did)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(rows)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Inventory counts & shift handovers
  if meth == "GET" && path == "/api/counts" {
    drain_body(body)
    require_staff(user)
    let list = self.store.list_inventory_counts(
      depot_ids=user.depot_ids,
      allow_all=user.is_admin,
    )
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(list.map(c => c.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if meth == "POST" && path == "/api/counts" {
    require_staff(user)
    let (obj, _) = read_json_obj(body)
    let did = {
      let x = json_int(obj, "depot_id", 0)
      if x > 0 { x } else if !user.depot_ids.is_empty() { user.depot_ids[0] } else { 1 }
    }
    let c = self.store.start_inventory_count(
      did,
      json_int(obj, "shelf_id", 0),
      json_str(obj, "shift_name", "班次盘点交接"),
      json_int(obj, "handover_to", 0),
      json_str(obj, "handover_to_name", ""),
      json_str(obj, "handover_note", ""),
      user,
    )
    let items = self.store.list_inventory_count_items(c.id)
    let m : Map[String, Json] = Map([])
    m["count"] = c.to_json()
    m["items"] = Json::array(items.map(it => it.to_json()))
    @plugin_kit.send_json(conn, 201, Json::object(m))
    return
  }
  if segs.length() >= 3 && segs[1] == "counts" {
    require_staff(user)
    let cid = segs[2]
    let existing = match self.store.get_inventory_count(cid) {
      Some(c) if user.can_access_depot(c.depot_id) => c
      _ => raise @plugin_kit.NotFound("未在本园区找到该盘点任务")
    }
    if meth == "GET" && segs.length() == 3 {
      drain_body(body)
      let c = if existing.status == "in_progress" {
        self.store.reconcile_inventory_count(cid, finish=false)
      } else {
        existing
      }
      let items = self.store.list_inventory_count_items(cid)
      let m : Map[String, Json] = Map([])
      m["count"] = c.to_json()
      m["items"] = Json::array(items.map(it => it.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if meth == "POST" && segs.length() == 4 && segs[3] == "scan" {
      let (obj, _) = read_json_obj(body)
      let (c, it) = self.store.scan_inventory_item(
        cid,
        json_str(obj, "code", ""),
        json_str(obj, "shelf_code", ""),
        user,
      )
      let m : Map[String, Json] = Map([])
      m["count"] = c.to_json()
      m["item"] = it.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if meth == "POST" && segs.length() == 4 && segs[3] == "reconcile" {
      drain_body(body)
      let c = self.store.reconcile_inventory_count(cid, finish=false)
      let items = self.store.list_inventory_count_items(cid)
      let m : Map[String, Json] = Map([])
      m["count"] = c.to_json()
      m["items"] = Json::array(items.map(it => it.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if meth == "POST" && segs.length() == 4 && segs[3] == "complete" {
      drain_body(body)
      let c = self.store.reconcile_inventory_count(cid, finish=true)
      let items = self.store.list_inventory_count_items(cid)
      let m : Map[String, Json] = Map([])
      m["count"] = c.to_json()
      m["items"] = Json::array(items.map(it => it.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
  }

  // POST /api/maintenance/sweep
  if meth == "POST" && path == "/api/maintenance/sweep" {
    drain_body(body)
    require_staff(user)
    let r = self.run_maintenance_sweep(operator_token=Some(user.token))
    let m : Map[String, Json] = Map([])
    m["reminders_sent"] = Json::number(r.reminders_sent.to_double())
    m["photos_cleaned"] = Json::number(r.photos_cleaned.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // CSV Exports (UTF-8 BOM + formula injection protection)
  if meth == "GET" && path == "/api/exports/parcels.csv" {
    drain_body(body)
    require_staff(user)
    let did = query_int(query, "depot_id", 0)
    let status = query_str(query, "status")
    let overdue = query_int(query, "overdue_hours", 0)
    if did > 0 && !user.can_access_depot(did) {
      raise @plugin_kit.Forbidden("无权导出非所属园区包裹报表")
    }
    let list = self.store.list_parcels(
      depot_ids=if did > 0 { [did] } else { user.depot_ids },
      allow_all_depots=user.is_admin && did <= 0,
      status~,
      overdue_hours=overdue,
      limit=500,
    )
    let buf = StringBuilder()
    buf.write_string("\u{FEFF}包裹单号,站点,承运商,运单号,件数,已领件数,收件人,部门,货架,状态,冷藏,贵重,破损,入库时间,退回回执\n")
    for p in list {
      buf.write_string(
        [
          safe_csv_cell(p.parcel_no),
          safe_csv_cell(p.depot_name),
          safe_csv_cell(p.carrier),
          safe_csv_cell(p.tracking_no),
          p.unit_count.to_string(),
          p.picked_unit_count.to_string(),
          safe_csv_cell(p.recipient_name),
          safe_csv_cell(p.recipient_dept),
          safe_csv_cell(p.shelf_code),
          safe_csv_cell(p.status),
          if p.is_cold { "是" } else { "否" },
          if p.is_valuable { "是" } else { "否" },
          if p.is_damaged { "是" } else { "否" },
          safe_csv_cell(p.arrived_at),
          safe_csv_cell(p.returned_receipt_no),
        ].join(",") + "\n",
      )
    }
    let hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    hdr[@http.CaseInsensitiveString("Content-Disposition")] = "attachment; filename=\"mailroom-parcels.csv\""
    @plugin_kit.send_text(
      conn,
      200,
      buf.to_string(),
      content_type="text/csv; charset=utf-8",
      extra_headers=hdr,
    )
    return
  }

  if meth == "GET" && path == "/api/exports/outbound.csv" {
    drain_body(body)
    if !user.is_admin && !user.is_finance && !user.is_supervisor {
      raise @plugin_kit.Forbidden("寄件费用导出仅限财务、主管或管理员")
    }
    let did = query_int(query, "depot_id", 0)
    let list = self.store.list_outbound_shipments(
      depot_ids=if did > 0 { [did] } else { [] },
      allow_all=did <= 0,
    )
    let buf = StringBuilder()
    buf.write_string("\u{FEFF}寄件单号,站点,寄件人,部门,成本中心,收件方,目的地,承运商,运单号,重量(kg),费用(元),状态,交接时间\n")
    for o in list {
      let yuan = (o.fee_cents.to_double() / 100.0).to_string()
      buf.write_string(
        [
          safe_csv_cell(o.shipment_no),
          safe_csv_cell(o.depot_name),
          safe_csv_cell(o.sender_name),
          safe_csv_cell(o.department_name),
          safe_csv_cell(o.cost_center),
          safe_csv_cell(o.recipient_name),
          safe_csv_cell(o.destination),
          safe_csv_cell(o.carrier),
          safe_csv_cell(o.tracking_no),
          o.weight_kg.to_string(),
          yuan,
          safe_csv_cell(o.status),
          safe_csv_cell(o.handed_at),
        ].join(",") + "\n",
      )
    }
    let hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    hdr[@http.CaseInsensitiveString("Content-Disposition")] = "attachment; filename=\"mailroom-outbound-billing.csv\""
    @plugin_kit.send_text(
      conn,
      200,
      buf.to_string(),
      content_type="text/csv; charset=utf-8",
      extra_headers=hdr,
    )
    return
  }

  // GET /api/audit-logs
  if meth == "GET" && path == "/api/audit-logs" {
    drain_body(body)
    require_staff(user)
    let logs = self.store.list_audit_logs(limit=100)
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(logs.map(l => l.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  drain_body(body)
  raise @plugin_kit.NotFound("未找到接口：\{meth} \{path}")
}

///|
priv struct UnifiedSearchRow {
  id : String
  activity : String
  json : Json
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

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(tone)
  Json::object(m)
}

///|
fn compact_summary(raw : String, max_chars : Int) -> String {
  let cleaned = raw
    .replace_all(old="\r\n", new=" ")
    .replace_all(old="\n", new=" ")
    .replace_all(old="\r", new=" ")
    .trim()
    .to_owned()
  if cleaned == "" {
    return ""
  }
  let chars = cleaned.to_array()
  if chars.length() <= max_chars {
    return cleaned
  }
  let buf = StringBuilder()
  for i in 0..<max_chars {
    buf.write_char(chars[i])
  }
  buf.write_string("…")
  buf.to_string()
}

///|
fn parcel_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "ready" => (if is_en { "Ready" } else { "待领取" }, "info")
    "partial_picked" => (if is_en { "Partial" } else { "部分领取" }, "warning")
    "picked" => (if is_en { "Picked" } else { "已领取" }, "success")
    "unclaimed" => (if is_en { "Unclaimed" } else { "待认领" }, "warning")
    "quarantined" => (if is_en { "Quarantined" } else { "异常隔离" }, "danger")
    "disputed" => (if is_en { "Disputed" } else { "争议冻结" }, "danger")
    "returned" => (if is_en { "Returned" } else { "已退回" }, "muted")
    "voided" => (if is_en { "Voided" } else { "已作废" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn outbound_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "requested" => (if is_en { "Requested" } else { "已申请" }, "warning")
    "received_at_desk" => (if is_en { "At Desk" } else { "前台已收" }, "info")
    "handed_to_carrier" => (if is_en { "Dispatched" } else { "已交承运" }, "info")
    "completed" => (if is_en { "Completed" } else { "已完成" }, "success")
    "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "muted")
    _ => (status, "muted")
  }
}
