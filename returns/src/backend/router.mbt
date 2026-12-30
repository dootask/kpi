///|
/// Shared application state and HTTP router for the Returns & RMA MoonBit Native server.

///|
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
  max_bytes~ : Int = 8 * 1024 * 1024,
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
  match headers.get(@http.CaseInsensitiveString(name)) {
    Some(v) => v.trim().to_owned()
    None => ""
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
  let any_role_configured = self.config.support_user_ids.length() > 0 ||
    self.config.warehouse_user_ids.length() > 0 ||
    self.config.finance_user_ids.length() > 0 ||
    self.config.qc_user_ids.length() > 0

  let is_support = u.is_admin ||
    self.config.support_user_ids.contains(u.userid) ||
    db_roles.contains("support") ||
    !any_role_configured
  let is_warehouse = u.is_admin ||
    self.config.warehouse_user_ids.contains(u.userid) ||
    db_roles.contains("warehouse") ||
    !any_role_configured
  let is_finance = u.is_admin ||
    self.config.finance_user_ids.contains(u.userid) ||
    db_roles.contains("finance") ||
    !any_role_configured
  let is_qc = u.is_admin ||
    self.config.qc_user_ids.contains(u.userid) ||
    db_roles.contains("qc") ||
    !any_role_configured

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
    is_support,
    is_warehouse,
    is_finance,
    is_qc,
    token: u.token,
  }
}

///|
fn require_role(allowed : Bool, label : String) -> Unit raise @plugin_kit.ApiFail {
  if !allowed {
    raise @plugin_kit.Forbidden("无权限执行该操作（需要\{label}权限）")
  }
}

///|
fn parse_search_non_neg_int(raw : String, fallback : Int) -> Int {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return fallback
  }
  let mut acc = 0
  for ch in trimmed {
    if ch < '0' || ch > '9' {
      return fallback
    }
    acc = acc * 10 + (ch.to_int() - '0'.to_int())
    if acc > 1000000 {
      return 1000000
    }
  }
  acc
}

///|
fn clean_search_snippet(raw : String, max_chars : Int) -> String {
  let buf = StringBuilder()
  let mut prev_space = true
  let mut count = 0
  let mut truncated = false
  for ch in raw {
    let is_ws = ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
    if is_ws {
      if !prev_space && count > 0 {
        if count >= max_chars {
          truncated = true
          break
        }
        buf.write_char(' ')
        count += 1
        prev_space = true
      }
    } else {
      if count >= max_chars {
        truncated = true
        break
      }
      buf.write_char(ch)
      count += 1
      prev_space = false
    }
  }
  let out = buf.to_string().trim().to_owned()
  if truncated && out != "" {
    "\{out}…"
  } else {
    out
  }
}

///|
fn format_search_activity(iso : String) -> String {
  let s = iso.trim().to_owned()
  if s.length() >= 19 && s[10] == 'T' {
    let date_part = s[:10].to_owned()
    let time_part = s[11:19].to_owned()
    "\{date_part} \{time_part}"
  } else {
    s
  }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
fn rma_status_tag(status : String, is_en : Bool) -> Json {
  match status {
    "pending_review" =>
      make_search_tag(if is_en { "Pending Review" } else { "待审核" }, "warning")
    "approved" =>
      make_search_tag(if is_en { "Approved" } else { "已批准" }, "info")
    "in_transit" =>
      make_search_tag(if is_en { "In Transit" } else { "退货在途" }, "info")
    "partially_received" =>
      make_search_tag(
        if is_en { "Partially Received" } else { "部分签收" },
        "warning",
      )
    "received" =>
      make_search_tag(if is_en { "Received" } else { "已收货" }, "info")
    "inspecting" =>
      make_search_tag(if is_en { "Inspecting" } else { "验货中" }, "info")
    "disputed" | "discrepancy_hold" =>
      make_search_tag(if is_en { "Disputed" } else { "质控裁决" }, "danger")
    "pending_refund" =>
      make_search_tag(if is_en { "Pending Refund" } else { "待退款" }, "warning")
    "pending_replacement" =>
      make_search_tag(
        if is_en { "Pending Replacement" } else { "待换发" },
        "warning",
      )
    "completed" | "refunded" | "replaced" =>
      make_search_tag(if is_en { "Completed" } else { "已完成" }, "success")
    "rejected" =>
      make_search_tag(if is_en { "Rejected" } else { "已驳回" }, "danger")
    "cancelled" =>
      make_search_tag(if is_en { "Cancelled" } else { "已取消" }, "muted")
    _ => make_search_tag(status, "muted")
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/returns/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/returns/api/") {
    return pathname[13:].to_owned()
  }
  pathname
}

///|
fn build_portal_order_payload(
  store : Store,
  ord : OrderRecord,
  session_token~ : String = "",
) -> Json {
  let lines = store.list_order_lines(ord.id)
  let rmas = store.list_rmas(order_id=ord.id)
  let rma_items : Array[Json] = []
  for r in rmas {
    let rm : Map[String, Json] = Map([])
    rm["rma"] = r.to_json(public_safe=true)
    rm["lines"] = Json::array(
      store.list_rma_lines(r.id).map(fn(l) { l.to_json() }),
    )
    rm["parcels"] = Json::array(
      store.list_parcels(rma_id=r.id).map(fn(p) { p.to_json() }),
    )
    rm["timeline"] = Json::array(
      store
      .list_audit_events("rma", r.id)
      .map(fn(ev) { ev.to_json(public_safe=true) }),
    )
    rma_items.push(Json::object(rm))
  }

  let m : Map[String, Json] = Map([])
  if session_token != "" {
    m["sessionToken"] = Json::string(session_token)
  }
  m["order"] = ord.to_json(public_safe=true)
  m["lines"] = Json::array(lines.map(fn(l) { l.to_json() }))
  m["rmas"] = Json::array(rma_items)
  Json::object(m)
}

///|
fn build_rma_detail_payload(store : Store, rma : RmaRecord) -> Json {
  let lines = store.list_rma_lines(rma.id)
  let parcels = store.list_parcels(rma_id=rma.id)
  let inspections = store.list_inspections(rma_id=rma.id)
  let receipts = store.list_refund_receipts(rma_id=rma.id)
  let replacements = store.list_replacements(rma_id=rma.id)
  let timeline = store.list_audit_events("rma", rma.id)
  let preview = store.preview_refund(rma.id, scope="inspected_only") catch {
    _ =>
      {
        rma_id: rma.id,
        rma_no: rma.rma_no,
        order_no: rma.order_no,
        scope: "inspected_only",
        can_full_refund: false,
        full_refund_block_reason: "",
        expected_parcel_count: rma.expected_parcel_count,
        received_parcel_count: rma.received_parcel_count,
        item_refund_cents: 0L,
        shipping_refund_cap_cents: 0L,
        shipping_refund_cents: 0L,
        total_refund_cents: 0L,
        already_refunded_cents: rma.total_refunded_cents,
        order_remaining_net_cents: 0L,
        lines: [],
      }
  }
  let ord = store.get_order_by_id(rma.order_id)

  let m : Map[String, Json] = Map([])
  m["rma"] = rma.to_json(public_safe=false)
  m["order"] = match ord {
    Some(o) => o.to_json(public_safe=false)
    None => Json::null()
  }
  m["lines"] = Json::array(lines.map(fn(l) { l.to_json() }))
  m["parcels"] = Json::array(parcels.map(fn(p) { p.to_json() }))
  m["inspections"] = Json::array(inspections.map(fn(i) { i.to_json() }))
  m["refundReceipts"] = Json::array(receipts.map(fn(r) { r.to_json() }))
  m["replacements"] = Json::array(replacements.map(fn(r) { r.to_json() }))
  m["refundPreview"] = preview.to_json()
  m["timeline"] = Json::array(
    timeline.map(fn(ev) { ev.to_json(public_safe=false) }),
  )
  Json::object(m)
}

///|
async fn AppState::handle_upload_multipart(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  owner_order_id : String,
  rma_id : String,
  uploaded_by : Int32,
) -> Json raise @plugin_kit.ApiFail {
  let ct = header_val(headers, "content-type")
  let raw_bytes = @plugin_kit.read_body_bytes(
    body_reader,
    @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
  )
  let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
  let mut file_part : @plugin_kit.MultipartPart? = None
  for p in parts {
    if p.filename is Some(_) {
      file_part = Some(p)
      break
    }
  }
  let fp = match file_part {
    Some(x) => x
    None => raise @plugin_kit.BadRequest("MISSING_FILE", "未找到上传文件字段")
  }
  let orig_name = fp.filename.unwrap_or("evidence.jpg")
  let validated = match
    @plugin_kit.validate_upload(
      orig_name,
      fp.content_type,
      fp.data,
      allowed_exts=[".jpg", ".jpeg", ".png", ".webp", ".pdf"],
      max_bytes=15 * 1024 * 1024,
    ) {
    Ok(v) => v
    Err(e) => raise e
  }

  let att_id = next_id("att") + "_" + @plugin_kit.random_hex(4)
  let safe_ext = validated.ext.to_lower()
  let stored_path = "\{self.config.uploads_dir}/\{att_id}\{safe_ext}"
  @fs.write_file(stored_path, fp.data) catch {
    e =>
      raise @plugin_kit.Internal(
        "写入附件失败: \{@debug.to_string(e)}",
      )
  }

  self.store.save_attachment_meta(
    att_id,
    owner_order_id,
    rma_id,
    validated.filename,
    validated.content_type,
    validated.size,
    stored_path,
    uploaded_by,
  )

  let res : Map[String, Json] = Map([])
  res["id"] = Json::string(att_id)
  res["filename"] = Json::string(validated.filename)
  res["mime"] = Json::string(validated.content_type)
  res["size"] = Json::number(validated.size.to_double())
  res["url"] = Json::string("/apps/returns/api/uploads/\{att_id}")
  Json::object(res)
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = normalize_api_pathname(raw_path)
  let is_api = path == "/api" || path.has_prefix("/api/")
  let is_head = req.meth is @http.Head

  if !is_api {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/returns",
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  try {
    // Public unauthenticated endpoints
    if path == "/api/health" && (req.meth is @http.Get || is_head) {
      drain_body(body_reader)
      let m : Map[String, Json] = Map([])
      m["status"] = Json::string("ok")
      m["app"] = Json::string("returns")
      m["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // Short-link download endpoint (one-time/short-TTL token)
    if path.has_prefix("/api/downloads/") && (req.meth is @http.Get || is_head) {
      drain_body(body_reader)
      let tok = path[15:].to_owned()
      self.downloads.serve(tok, conn, consume=false, is_head=is_head)
      return
    }

    // ==================== Public Customer Portal Endpoints ====================
    if path == "/api/portal/lookup" && req.meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let order_no = json_str(body, "orderNo", "")
      let verify_code = json_str(body, "verifyCode", "")
      let ord = self.store.verify_order_lookup(order_no, verify_code)
      let sess_tok = @plugin_kit.generate_token(bytes=24)
      self.store.create_portal_session(ord.id, sess_tok, "code")
      let no_cache : Map[@http.CaseInsensitiveString, String] = Map([])
      no_cache[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
      @plugin_kit.send_json(
        conn,
        200,
        build_portal_order_payload(self.store, ord, session_token=sess_tok),
        extra_headers=no_cache,
      )
      return
    }

    if path.has_prefix("/api/portal/invite/") && req.meth is @http.Post {
      drain_body(body_reader)
      let tok = @plugin_kit.url_decode(path[19:].to_owned())
      let ord = self.store.verify_invite_token(tok)
      let sess_tok = @plugin_kit.generate_token(bytes=24)
      self.store.create_portal_session(ord.id, sess_tok, "invite")
      let no_cache : Map[@http.CaseInsensitiveString, String] = Map([])
      no_cache[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
      no_cache[@http.CaseInsensitiveString("Referrer-Policy")] = "no-referrer"
      @plugin_kit.send_json(
        conn,
        200,
        build_portal_order_payload(self.store, ord, session_token=sess_tok),
        extra_headers=no_cache,
      )
      return
    }

    if path == "/api/portal/session" && req.meth is @http.Get {
      drain_body(body_reader)
      let st = header_val(req.headers, "x-portal-session")
      let ord = self.store.resolve_portal_session(st)
      let no_cache : Map[@http.CaseInsensitiveString, String] = Map([])
      no_cache[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
      @plugin_kit.send_json(
        conn,
        200,
        build_portal_order_payload(self.store, ord),
        extra_headers=no_cache,
      )
      return
    }

    if path == "/api/portal/rmas" && req.meth is @http.Post {
      let st = header_val(req.headers, "x-portal-session")
      let ord = self.store.resolve_portal_session(st)
      let body = read_optional_json_object(body_reader)
      let (rma, lines) = self.store.create_rma(
        body,
        0,
        "\{ord.customer_name}（自助）",
        source="portal",
        forced_order_id=ord.id,
      )
      let res : Map[String, Json] = Map([])
      res["rma"] = rma.to_json(public_safe=true)
      res["lines"] = Json::array(lines.map(fn(l) { l.to_json() }))
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    if path.has_prefix("/api/portal/rmas/") &&
      path.has_suffix("/logistics") &&
      req.meth is @http.Post {
      let st = header_val(req.headers, "x-portal-session")
      let ord = self.store.resolve_portal_session(st)
      let rma_id = path[17:path.length() - 10].to_owned()
      let rma = match self.store.get_rma_by_id(rma_id) {
        Some(r) if r.order_id == ord.id => r
        _ => raise @plugin_kit.NotFound("未找到对应的售后单")
      }
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_rma_logistics(
        rma.id,
        json_str(body, "carrier", ""),
        json_str(body, "trackingNo", ""),
        json_int(body, "expectedParcelCount", rma.expected_parcel_count),
        0,
        "\{ord.customer_name}（自助）",
      )
      @plugin_kit.send_json(conn, 200, updated.to_json(public_safe=true))
      return
    }

    if path == "/api/portal/uploads" && req.meth is @http.Post {
      let st = header_val(req.headers, "x-portal-session")
      let ord = self.store.resolve_portal_session(st)
      let res = self.handle_upload_multipart(
        req.headers,
        body_reader,
        ord.id,
        "",
        0,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }

    // Authenticated or portal-scoped attachment download
    if path.has_prefix("/api/uploads/") && (req.meth is @http.Get || is_head) {
      drain_body(body_reader)
      let att_id = path[13:].to_owned()
      let meta = match self.store.get_attachment_meta(att_id) {
        Some(m) => m
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      let (owner_order_id, filename, mime, stored_path) = meta
      // Allow either authenticated workspace staff OR valid portal session for same order
      let portal_hdr = header_val(req.headers, "x-portal-session")
      let portal_q = query.get("portal_session").unwrap_or("")
      let portal_tok = if portal_hdr != "" { portal_hdr } else { portal_q }
      if portal_tok != "" {
        let ord = self.store.resolve_portal_session(portal_tok)
        if owner_order_id != "" && owner_order_id != ord.id {
          raise @plugin_kit.Forbidden("无权查看该附件")
        }
      } else {
        let _ = self.authenticate_request(req.headers)
      }
      let data = @fs.read_file(stored_path) catch {
        _ => raise @plugin_kit.NotFound("附件文件已清理或不存在")
      }
      let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
      hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
        if @plugin_kit.is_safe_inline_mime(mime) { "inline" } else { "attachment" },
        filename,
      )
      hdrs[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
      hdrs[@http.CaseInsensitiveString("Cache-Control")] = "private, max-age=300"
      @plugin_kit.send_bytes(
        conn,
        200,
        data.binary(),
        content_type=mime,
        extra_headers=hdrs,
        is_head=is_head,
      )
      return
    }

    // ==================== Authenticated Workspace Staff Endpoints ====================
    let user = self.authenticate_request(req.headers)

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
    if path == "/api/unified-search" && req.meth is @http.Get {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => v.trim().to_owned()
        None => query.get("q").unwrap_or("").trim().to_owned()
      }
      let limit_raw = parse_search_non_neg_int(
        query.get("limit").unwrap_or("10"),
        10,
      )
      let limit = if limit_raw < 1 {
        1
      } else if limit_raw > 50 {
        50
      } else {
        limit_raw
      }
      let offset = parse_search_non_neg_int(
        query.get("cursor").unwrap_or("0"),
        0,
      )
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")
      let is_staff = user.is_admin ||
        user.is_support ||
        user.is_warehouse ||
        user.is_finance ||
        user.is_qc

      let all_entries : Array[Json] = []
      if raw_term != "" {
        let kw = raw_term.to_lower()

        // 1. RMAs / Return & Exchange requests
        let rmas = self.store.list_rmas()
        for rma in rmas {
          if !is_staff &&
            rma.created_by != user.userid &&
            rma.assigned_to_id != user.userid {
            continue
          }
          let lines = self.store.list_rma_lines(rma.id)
          let mut line_hit = false
          let item_summaries : Array[String] = []
          for l in lines {
            if l.sku.to_lower().contains(kw) ||
              l.item_name.to_lower().contains(kw) ||
              l.variant.to_lower().contains(kw) ||
              l.exchange_sku.to_lower().contains(kw) ||
              l.serial_no.to_lower().contains(kw) {
              line_hit = true
            }
            if item_summaries.length() < 2 {
              item_summaries.push("\{l.item_name} ×\{l.requested_qty}")
            }
          }
          let notes_hit = is_staff && rma.internal_notes.to_lower().contains(kw)
          let hit = line_hit ||
            notes_hit ||
            rma.rma_no.to_lower().contains(kw) ||
            rma.order_no.to_lower().contains(kw) ||
            rma.customer_name.to_lower().contains(kw) ||
            rma.customer_contact.to_lower().contains(kw) ||
            rma.tracking_no.to_lower().contains(kw) ||
            rma.carrier.to_lower().contains(kw) ||
            rma.reason_code.to_lower().contains(kw) ||
            rma.reason_detail.to_lower().contains(kw) ||
            rma.assigned_to_name.to_lower().contains(kw)
          if !hit {
            continue
          }
          let tags : Array[Json] = []
          tags.push(rma_status_tag(rma.status, is_en))
          tags.push(
            make_search_tag(
              if rma.request_type == "exchange" {
                if is_en { "Exchange" } else { "换货" }
              } else if is_en {
                "Return & Refund"
              } else {
                "退货退款"
              },
              if rma.request_type == "exchange" { "info" } else { "muted" },
            ),
          )
          if rma.order_no != "" {
            tags.push(make_search_tag(rma.order_no, "muted"))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("rmas")
          open_query["rma_id"] = Json::string(rma.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let title = if rma.customer_name != "" {
            "\{rma.rma_no} · \{rma.customer_name}"
          } else {
            "\{rma.rma_no} · \{rma.order_no}"
          }
          let parts : Array[String] = []
          if item_summaries.length() > 0 {
            parts.push(item_summaries.join(" / "))
          }
          if rma.reason_detail != "" {
            parts.push(rma.reason_detail)
          }
          if rma.tracking_no != "" {
            parts.push(rma.tracking_no)
          }
          let desc = clean_search_snippet(parts.join(" · "), 140)
          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("rma:\{rma.id}")
          entry["title"] = Json::string(title)
          entry["desc"] = Json::string(desc)
          entry["activity"] = Json::string(format_search_activity(rma.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }

        // 2. Orders (staff only)
        if is_staff {
          let orders = self.store.list_orders_with_lines()
          for pair in orders {
            let ord = pair.0
            let olines = pair.1
            let mut line_hit = false
            let line_names : Array[String] = []
            for ol in olines {
              if ol.sku.to_lower().contains(kw) ||
                ol.item_name.to_lower().contains(kw) ||
                ol.variant.to_lower().contains(kw) ||
                ol.category.to_lower().contains(kw) {
                line_hit = true
              }
              if line_names.length() < 2 {
                line_names.push(ol.item_name)
              }
            }
            let hit = line_hit ||
              ord.order_no.to_lower().contains(kw) ||
              ord.customer_name.to_lower().contains(kw) ||
              ord.customer_contact.to_lower().contains(kw) ||
              ord.channel.to_lower().contains(kw) ||
              ord.notes.to_lower().contains(kw)
            if !hit {
              continue
            }
            let tags : Array[Json] = []
            tags.push(
              make_search_tag(if is_en { "Order" } else { "订单" }, "info"),
            )
            if ord.channel != "" {
              tags.push(make_search_tag(ord.channel, "muted"))
            }
            let open_query : Map[String, Json] = Map([])
            open_query["tab"] = Json::string("rmas")
            open_query["order_no"] = Json::string(ord.order_no)
            let open_obj : Map[String, Json] = Map([])
            open_obj["key"] = Json::string("home")
            open_obj["query"] = Json::object(open_query)

            let title = if ord.customer_name != "" {
              "\{ord.order_no} · \{ord.customer_name}"
            } else {
              ord.order_no
            }
            let desc_parts : Array[String] = []
            if line_names.length() > 0 {
              desc_parts.push(line_names.join(" / "))
            }
            if ord.notes != "" {
              desc_parts.push(ord.notes)
            }
            let entry : Map[String, Json] = Map([])
            entry["id"] = Json::string("order:\{ord.id}")
            entry["title"] = Json::string(title)
            entry["desc"] = Json::string(
              clean_search_snippet(desc_parts.join(" · "), 140),
            )
            entry["activity"] = Json::string(
              format_search_activity(
                if ord.created_at != "" { ord.created_at } else { ord.delivered_at },
              ),
            )
            entry["icon"] = Json::string("")
            entry["tags"] = Json::array(tags)
            entry["open"] = Json::object(open_obj)
            all_entries.push(Json::object(entry))
          }
        }

        // 3. Return Policies (staff see all; non-staff see active policies only)
        let policies = self.store.list_policies()
        for pol in policies {
          if !is_staff && !pol.is_active {
            continue
          }
          let hit = pol.name.to_lower().contains(kw) ||
            pol.channel.to_lower().contains(kw) ||
            pol.sku_pattern.to_lower().contains(kw) ||
            pol.category.to_lower().contains(kw) ||
            pol.notes.to_lower().contains(kw)
          if !hit {
            continue
          }
          let tags : Array[Json] = []
          tags.push(
            make_search_tag(if is_en { "Policy" } else { "退换政策" }, "info"),
          )
          tags.push(
            make_search_tag(
              if pol.is_active {
                if is_en { "Active" } else { "启用中" }
              } else if is_en {
                "Inactive"
              } else {
                "已停用"
              },
              if pol.is_active { "success" } else { "muted" },
            ),
          )
          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("policies")
          open_query["policy_id"] = Json::string(pol.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let desc = if pol.notes != "" {
            clean_search_snippet(pol.notes, 140)
          } else if is_en {
            "Return window: \{pol.return_window_days}d · Exchange window: \{pol.exchange_window_days}d"
          } else {
            "退货窗口 \{pol.return_window_days} 天 · 换货窗口 \{pol.exchange_window_days} 天"
          }
          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("policy:\{pol.id}")
          entry["title"] = Json::string(pol.name)
          entry["desc"] = Json::string(desc)
          entry["activity"] = Json::string(format_search_activity(pol.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }
      }

      let entries : Array[Json] = []
      let end_idx = if offset + limit < all_entries.length() {
        offset + limit
      } else {
        all_entries.length()
      }
      if offset < end_idx {
        for i = offset; i < end_idx; i = i + 1 {
          entries.push(all_entries[i])
        }
      }
      let has_more = entries.length() > 0 && all_entries.length() > offset + limit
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

    if path == "/api/me" && req.meth is @http.Get {
      drain_body(body_reader)
      let pending = self.store.pending_badge_count_for_user(
        user.userid,
        user.is_admin || user.is_support || user.is_warehouse || user.is_finance || user.is_qc,
      )
      let m : Map[String, Json] = Map([])
      m["user"] = user.to_json()
      m["pendingBadgeCount"] = Json::number(pending.to_double())
      m["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if path == "/api/dashboard" && req.meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.get_dashboard())
      return
    }

    if path == "/api/departments" && req.meth is @http.Get {
      drain_body(body_reader)
      let depts = self.fetch_departments(Some(user.token))
      let m : Map[String, Json] = Map([])
      m["departments"] = Json::array(depts.map(fn(d) { d.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if path == "/api/roles" && req.meth is @http.Post {
      require_role(user.is_admin, "管理员")
      let body = read_optional_json_object(body_reader)
      let target_uid = json_int(body, "userid", 0)
      if target_uid <= 0 {
        raise @plugin_kit.BadRequest("INVALID_USER", "请指定有效成员")
      }
      let roles = json_str_array(body, "roles")
      self.store.set_user_roles(target_uid, roles, user.userid)
      let m : Map[String, Json] = Map([])
      m["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // ---- Policies ----
    if path == "/api/policies" && req.meth is @http.Get {
      drain_body(body_reader)
      let list = self.store.list_policies()
      let m : Map[String, Json] = Map([])
      m["policies"] = Json::array(list.map(fn(p) { p.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if path == "/api/policies" && req.meth is @http.Post {
      require_role(user.is_admin || user.is_support, "管理员或客服")
      let body = read_optional_json_object(body_reader)
      let pol = self.store.save_policy("", body, user)
      @plugin_kit.send_json(conn, 201, pol.to_json())
      return
    }

    if path.has_prefix("/api/policies/") && (req.meth is @http.Put || req.meth is @http.Post) {
      require_role(user.is_admin || user.is_support, "管理员或客服")
      let pol_id = path[14:].to_owned()
      let body = read_optional_json_object(body_reader)
      let pol = self.store.save_policy(pol_id, body, user)
      @plugin_kit.send_json(conn, 200, pol.to_json())
      return
    }

    // ---- Orders & CSV Import ----
    if path == "/api/orders" && req.meth is @http.Get {
      drain_body(body_reader)
      let q = query.get("q").unwrap_or("")
      let pairs = self.store.list_orders_with_lines(query_str=q)
      let items : Array[Json] = []
      for pair in pairs {
        let m : Map[String, Json] = Map([])
        m["order"] = pair.0.to_json(public_safe=false)
        m["lines"] = Json::array(pair.1.map(fn(l) { l.to_json() }))
        items.push(Json::object(m))
      }
      let out : Map[String, Json] = Map([])
      out["orders"] = Json::array(items)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    if path == "/api/orders/template-csv" && req.meth is @http.Get {
      drain_body(body_reader)
      let tpl = "\u{FEFF}order_no,channel,customer_name,customer_contact,verify_code,delivered_at,shipping_paid_yuan,order_discount_yuan,sku,item_name,variant,category,fulfilled_qty,gross_yuan,is_gift,bundle_group,serial_required\r\n" +
        "ORD-202612-9001,direct,示例客户,138****9001,669001,2026-12-25,15.00,20.00,SKU-DEMO-01,示例无线键盘,雾灰 / 84键,electronics,2,220.00,false,,true\r\n" +
        "ORD-202612-9001,direct,示例客户,138****9001,669001,2026-12-25,15.00,20.00,SKU-DEMO-GIFT,防尘收纳袋（赠品）,通用,accessories,1,0.00,true,,false\r\n"
      let tok = self.downloads.create_bytes(
        "returns-orders-template.csv",
        @utf8.encode(tpl),
        mime="text/csv; charset=utf-8",
      )
      let m : Map[String, Json] = Map([])
      m["downloadUrl"] = Json::string("/apps/returns/api/downloads/\{tok}")
      m["csv"] = Json::string(tpl)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if path == "/api/orders/import-csv" && req.meth is @http.Post {
      require_role(user.is_admin || user.is_support, "管理员或客服")
      let body = read_optional_json_object(body_reader, max_bytes=12 * 1024 * 1024)
      let csv = json_str(body, "csv", "")
      let res = self.store.import_orders_csv(csv, user)
      @plugin_kit.send_json(conn, 200, res)
      return
    }

    if path.has_prefix("/api/orders/") &&
      path.has_suffix("/invite") &&
      req.meth is @http.Post {
      require_role(user.is_admin || user.is_support, "管理员或客服")
      let oid = path[12:path.length() - 7].to_owned()
      let body = read_optional_json_object(body_reader)
      let expires_at = json_str(body, "expiresAt", "2027-06-30")
      let tok = "inv_" + @plugin_kit.generate_token(bytes=18)
      let updated = self.store.issue_order_invite(oid, tok, expires_at, user)
      @plugin_kit.send_json(conn, 200, updated.to_json(public_safe=false))
      return
    }

    if path.has_prefix("/api/orders/") &&
      path.has_suffix("/revoke-invite") &&
      req.meth is @http.Post {
      require_role(user.is_admin || user.is_support, "管理员或客服")
      let oid = path[12:path.length() - 14].to_owned()
      drain_body(body_reader)
      let updated = self.store.revoke_order_invite(oid, user)
      @plugin_kit.send_json(conn, 200, updated.to_json(public_safe=false))
      return
    }

    // ---- Eligibility Check (OpenAPI: checkEligibility) ----
    if path == "/api/eligibility/check" && req.meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let order_ref = json_str(body, "orderNo", json_str(body, "orderId", ""))
      let req_type = json_str(body, "requestType", "return_refund")
      let reason = json_str(body, "reasonCode", "quality_defect")
      let reqs : Array[(String, Int32)] = []
      match body.get("lines") {
        Some(Array(arr)) =>
          for item in arr {
            if item is Object(m) {
              let lid = json_str(m, "orderLineId", json_str(m, "sku", ""))
              let q = json_int(m, "requestedQty", 1)
              if lid != "" {
                reqs.push((lid, q))
              }
            }
          }
        _ => ()
      }
      let results = self.store.check_order_eligibility(
        order_ref, req_type, reason, reqs,
      )
      let m : Map[String, Json] = Map([])
      m["orderNo"] = Json::string(order_ref)
      m["results"] = Json::array(results.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // ---- RMAs ----
    if path == "/api/rmas" && req.meth is @http.Get {
      drain_body(body_reader)
      let status = query.get("status").unwrap_or("")
      let search = query.get("q").unwrap_or("")
      let order_id = query.get("orderId").unwrap_or("")
      let list = self.store.list_rmas(status=status, order_id=order_id, search=search)
      let m : Map[String, Json] = Map([])
      m["rmas"] = Json::array(list.map(fn(r) { r.to_json(public_safe=false) }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if (path == "/api/rmas" || path == "/api/rmas/draft") && req.meth is @http.Post {
      require_role(user.is_admin || user.is_support, "管理员或客服")
      let body = read_optional_json_object(body_reader)
      let src = if path == "/api/rmas/draft" { "ai_draft" } else { "staff" }
      let (rma, lines) = self.store.create_rma(
        body,
        user.userid,
        user.nickname,
        source=src,
      )
      let res : Map[String, Json] = Map([])
      res["rma"] = rma.to_json(public_safe=false)
      res["lines"] = Json::array(lines.map(fn(l) { l.to_json() }))
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    if path.has_prefix("/api/rmas/") {
      let rest = path[10:].to_owned()
      let segs = @plugin_kit.split_path_segments(rest)
      if segs.length() == 1 && req.meth is @http.Get {
        drain_body(body_reader)
        let rma = match self.store.get_rma_by_id(segs[0]) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("售后单不存在")
        }
        @plugin_kit.send_json(conn, 200, build_rma_detail_payload(self.store, rma))
        return
      }
      if segs.length() == 2 {
        let rma_id = segs[0]
        let action = segs[1]

        if action == "timeline" && req.meth is @http.Get {
          drain_body(body_reader)
          let rma = match self.store.get_rma_by_id(rma_id) {
            Some(r) => r
            None => raise @plugin_kit.NotFound("售后单不存在")
          }
          let evs = self.store.list_audit_events("rma", rma.id)
          let m : Map[String, Json] = Map([])
          m["rma"] = rma.to_json(public_safe=false)
          m["timeline"] = Json::array(
            evs.map(fn(ev) { ev.to_json(public_safe=false) }),
          )
          @plugin_kit.send_json(conn, 200, Json::object(m))
          return
        }

        if action == "review" && req.meth is @http.Post {
          require_role(user.is_admin || user.is_support, "管理员或客服")
          let body = read_optional_json_object(body_reader)
          let updated = self.store.review_rma(
            rma_id,
            json_str(body, "decision", ""),
            json_str(body, "reason", ""),
            json_str(body, "returnAddress", ""),
            json_int(body, "expectedParcelCount", 0),
            user,
          )
          @plugin_kit.send_json(conn, 200, build_rma_detail_payload(self.store, updated))
          return
        }

        if action == "cancel" && req.meth is @http.Post {
          require_role(user.is_admin || user.is_support, "管理员或客服")
          let body = read_optional_json_object(body_reader)
          let updated = self.store.cancel_rma(
            rma_id,
            json_str(body, "reason", "客服撤销"),
            user.userid,
            user.nickname,
          )
          @plugin_kit.send_json(conn, 200, build_rma_detail_payload(self.store, updated))
          return
        }

        if action == "reopen" && req.meth is @http.Post {
          require_role(user.is_admin || user.is_support, "管理员或客服")
          let body = read_optional_json_object(body_reader)
          let updated = self.store.reopen_rma(
            rma_id,
            json_str(body, "reason", ""),
            user,
          )
          @plugin_kit.send_json(conn, 200, build_rma_detail_payload(self.store, updated))
          return
        }

        if action == "logistics" && req.meth is @http.Post {
          require_role(user.is_admin || user.is_support || user.is_warehouse, "客服或仓检员")
          let body = read_optional_json_object(body_reader)
          let updated = self.store.update_rma_logistics(
            rma_id,
            json_str(body, "carrier", ""),
            json_str(body, "trackingNo", ""),
            json_int(body, "expectedParcelCount", 0),
            user.userid,
            user.nickname,
          )
          @plugin_kit.send_json(conn, 200, build_rma_detail_payload(self.store, updated))
          return
        }

        if action == "assign" && req.meth is @http.Post {
          require_role(user.is_admin || user.is_support, "管理员或客服")
          let body = read_optional_json_object(body_reader)
          let updated = self.store.assign_rma(
            rma_id,
            json_int(body, "assignedToId", 0),
            json_str(body, "assignedToName", ""),
            json_int(body, "warehouseDeptId", 0),
            json_str(body, "warehouseDeptName", ""),
            json_str(body, "internalNotes", ""),
            user,
          )
          @plugin_kit.send_json(conn, 200, build_rma_detail_payload(self.store, updated))
          return
        }

        if action == "link-task" && req.meth is @http.Post {
          let body = read_optional_json_object(body_reader)
          let tid = json_int(body, "taskId", 0)
          let title = json_str(body, "taskTitle", "")
          if tid <= 0 {
            raise @plugin_kit.BadRequest("INVALID_TASK", "任务 ID 无效")
          }
          let updated = self.store.link_rma_task(rma_id, tid, title, user)
          @plugin_kit.send_json(conn, 200, build_rma_detail_payload(self.store, updated))
          return
        }
      }
    }

    // ---- Parcels & Unauthorized Staging ----
    if path == "/api/parcels" && req.meth is @http.Get {
      drain_body(body_reader)
      let rma_id = query.get("rmaId").unwrap_or("")
      let unauth = query.get("unauthorized").unwrap_or("") == "1"
      let list = self.store.list_parcels(rma_id=rma_id, unauthorized_only=unauth)
      let m : Map[String, Json] = Map([])
      m["parcels"] = Json::array(list.map(fn(p) { p.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if path == "/api/parcels" && req.meth is @http.Post {
      require_role(user.is_admin || user.is_support || user.is_warehouse, "客服或仓检员")
      let body = read_optional_json_object(body_reader)
      let p = self.store.register_parcel(
        json_str(body, "rmaId", ""),
        json_str(body, "carrier", ""),
        json_str(body, "trackingNo", ""),
        json_int(body, "expectedQty", 1),
        json_str(body, "notes", ""),
        user,
      )
      @plugin_kit.send_json(conn, 201, p.to_json())
      return
    }

    if path == "/api/parcels/unauthorized" && req.meth is @http.Post {
      require_role(user.is_admin || user.is_warehouse, "仓检员或管理员")
      let body = read_optional_json_object(body_reader)
      let p = self.store.create_unauthorized_parcel(
        json_str(body, "carrier", ""),
        json_str(body, "trackingNo", ""),
        json_int(body, "receivedQty", 1),
        json_str(body, "notes", ""),
        user,
      )
      @plugin_kit.send_json(conn, 201, p.to_json())
      return
    }

    if path.has_prefix("/api/parcels/") &&
      path.has_suffix("/receive") &&
      req.meth is @http.Post {
      require_role(user.is_admin || user.is_warehouse, "仓检员或管理员")
      let pid = @plugin_kit.url_decode(path[13:path.length() - 8].to_owned())
      let body = read_optional_json_object(body_reader)
      let p = self.store.receive_parcel(
        pid,
        json_int(body, "receivedQty", 0),
        json_str(body, "notes", ""),
        user,
      )
      @plugin_kit.send_json(conn, 200, p.to_json())
      return
    }

    if path.has_prefix("/api/parcels/") &&
      path.has_suffix("/match") &&
      req.meth is @http.Post {
      require_role(user.is_admin || user.is_warehouse || user.is_support, "仓检员或客服")
      let pid = path[13:path.length() - 6].to_owned()
      let body = read_optional_json_object(body_reader)
      let p = self.store.match_unauthorized_parcel(
        pid,
        json_str(body, "rmaId", ""),
        user,
      )
      @plugin_kit.send_json(conn, 200, p.to_json())
      return
    }

    // ---- Inspections & QC Adjudication ----
    if path == "/api/inspections" && req.meth is @http.Get {
      drain_body(body_reader)
      let rma_id = query.get("rmaId").unwrap_or("")
      let list = self.store.list_inspections(rma_id=rma_id)
      let m : Map[String, Json] = Map([])
      m["inspections"] = Json::array(list.map(fn(i) { i.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if path == "/api/inspections" && req.meth is @http.Post {
      require_role(user.is_admin || user.is_warehouse, "仓检员或管理员")
      let body = read_optional_json_object(body_reader)
      let rec = self.store.record_inspection(body, user)
      @plugin_kit.send_json(conn, 201, rec.to_json())
      return
    }

    if path.has_prefix("/api/inspections/") &&
      path.has_suffix("/adjudicate") &&
      req.meth is @http.Post {
      require_role(user.is_admin || user.is_qc, "质控或管理员")
      let ins_id = path[17:path.length() - 11].to_owned()
      let body = read_optional_json_object(body_reader)
      let rec = self.store.adjudicate_inspection(
        ins_id,
        json_int(body, "approvedPassedQty", 0),
        json_str(body, "disposition", ""),
        json_str(body, "decisionNote", ""),
        user,
      )
      @plugin_kit.send_json(conn, 200, rec.to_json())
      return
    }

    // ---- Refund Preview & Receipts ----
    if path == "/api/refunds/preview" && req.meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let rma_id = json_str(body, "rmaId", json_str(body, "rmaNo", ""))
      let scope = json_str(body, "scope", "inspected_only")
      let inc_ship = json_bool(body, "includeShipping", false)
      let prev = self.store.preview_refund(
        rma_id,
        scope=scope,
        include_shipping=inc_ship,
      )
      @plugin_kit.send_json(conn, 200, prev.to_json())
      return
    }

    if path == "/api/refunds/receipts" && req.meth is @http.Get {
      drain_body(body_reader)
      let rma_id = query.get("rmaId").unwrap_or("")
      let list = self.store.list_refund_receipts(rma_id=rma_id)
      let m : Map[String, Json] = Map([])
      m["receipts"] = Json::array(list.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if path == "/api/refunds/receipts" && req.meth is @http.Post {
      require_role(user.is_admin || user.is_finance, "财务或管理员")
      let body = read_optional_json_object(body_reader)
      let rec = self.store.record_refund_receipt(body, user)
      @plugin_kit.send_json(conn, 201, rec.to_json())
      return
    }

    // ---- Replacements & Exchange-to-Refund Conversion ----
    if path == "/api/replacements" && req.meth is @http.Get {
      drain_body(body_reader)
      let rma_id = query.get("rmaId").unwrap_or("")
      let list = self.store.list_replacements(rma_id=rma_id)
      let m : Map[String, Json] = Map([])
      m["replacements"] = Json::array(list.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if path == "/api/replacements" && req.meth is @http.Post {
      require_role(user.is_admin || user.is_support || user.is_warehouse, "客服/仓检员或管理员")
      let body = read_optional_json_object(body_reader)
      let rec = self.store.ship_replacement(body, user)
      @plugin_kit.send_json(conn, 201, rec.to_json())
      return
    }

    if path.has_prefix("/api/replacements/") &&
      path.has_suffix("/deliver") &&
      req.meth is @http.Post {
      require_role(user.is_admin || user.is_support || user.is_warehouse, "客服/仓检员或管理员")
      drain_body(body_reader)
      let rep_id = path[18:path.length() - 8].to_owned()
      let rec = self.store.deliver_replacement(rep_id, user)
      @plugin_kit.send_json(conn, 200, rec.to_json())
      return
    }

    if path.has_prefix("/api/rma-lines/") &&
      path.has_suffix("/convert-to-refund") &&
      req.meth is @http.Post {
      require_role(user.is_admin || user.is_support || user.is_qc, "客服/质控或管理员")
      let rl_id = path[15:path.length() - 18].to_owned()
      let body = read_optional_json_object(body_reader)
      let (line, rem) = self.store.convert_exchange_to_refund(
        rl_id,
        json_str(body, "reason", ""),
        user,
      )
      let m : Map[String, Json] = Map([])
      m["rmaLine"] = line.to_json()
      m["remedy"] = rem.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // ---- Staff Uploads ----
    if path == "/api/uploads" && req.meth is @http.Post {
      let rma_id = query.get("rmaId").unwrap_or("")
      let res = self.handle_upload_multipart(
        req.headers,
        body_reader,
        "",
        rma_id,
        user.userid,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }

    // ---- Analytics & CSV Exports ----
    if path == "/api/analytics" && req.meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.get_analytics())
      return
    }

    if path == "/api/exports/inspections" && req.meth is @http.Get {
      drain_body(body_reader)
      let csv = self.store.export_inspections_csv()
      let tok = self.downloads.create_bytes(
        "returns-inspections.csv",
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let m : Map[String, Json] = Map([])
      m["downloadUrl"] = Json::string("/apps/returns/api/downloads/\{tok}")
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if path == "/api/exports/inventory-moves" && req.meth is @http.Get {
      drain_body(body_reader)
      let csv = self.store.export_inventory_moves_csv()
      let tok = self.downloads.create_bytes(
        "returns-inventory-moves.csv",
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let m : Map[String, Json] = Map([])
      m["downloadUrl"] = Json::string("/apps/returns/api/downloads/\{tok}")
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    drain_body(body_reader)
    send_err(conn, @plugin_kit.NotFound("接口不存在: \{path}"))
  } catch {
    e => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(e))
    }
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    _ => ()
  }
}
