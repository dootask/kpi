///|
/// HTTP router, host Bearer auth, Idempotency-Key middleware, restricted external
/// vendor portal endpoints, watermarked drawing downloads, short-link CSV exports,
/// and precompressed static SPA server for Subcontract Collaboration (`subcontract`).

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
  let is_vendor_listed = contains_uid(self.config.vendor_contact_user_ids, uid)
  let scoped_vendor_id = self.store.find_vendor_id_for_user(uid)
  let is_vendor_contact = is_vendor_listed || scoped_vendor_id != ""
  let has_internal_role_cfg = self.config.planner_user_ids.length() > 0 ||
    self.config.receiver_user_ids.length() > 0 ||
    self.config.quality_user_ids.length() > 0
  let is_planner = is_admin ||
    contains_uid(self.config.planner_user_ids, uid) ||
    (!has_internal_role_cfg && !is_vendor_contact)
  let is_receiver = is_admin ||
    contains_uid(self.config.receiver_user_ids, uid) ||
    (!has_internal_role_cfg && !is_vendor_contact)
  let is_quality = is_admin ||
    contains_uid(self.config.quality_user_ids, uid) ||
    (!has_internal_role_cfg && !is_vendor_contact)
  {
    userid: uid,
    nickname: ctx.nickname,
    email: ctx.email,
    avatar: ctx.userimg,
    is_admin,
    is_planner,
    is_receiver,
    is_quality,
    is_vendor_contact,
    scoped_vendor_id,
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
fn q_str(query : Map[String, String], key : String, def : String) -> String {
  match query.get(key) {
    Some(v) => v.trim().to_owned()
    None => def
  }
}

///|
fn q_int(query : Map[String, String], key : String, def : Int32) -> Int32 {
  match query.get(key) {
    Some(v) => @string.parse_int(v.trim().to_owned()) catch { _ => def }
    None => def
  }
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
fn render_watermarked_drawing_svg(att : AttachmentRecord) -> Bytes {
  let wm = if att.watermark_text != "" {
    att.watermark_text
  } else {
    "CONTROLLED DRAWING · DO NOT DISTRIBUTE"
  }
  let svg =
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
    "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"960\" height=\"600\" viewBox=\"0 0 960 600\">\n" +
    "  <rect width=\"960\" height=\"600\" fill=\"#F8FAFC\" stroke=\"#CBD5E1\" stroke-width=\"2\"/>\n" +
    "  <rect x=\"40\" y=\"40\" width=\"880\" height=\"520\" fill=\"none\" stroke=\"#334155\" stroke-width=\"2\"/>\n" +
    "  <rect x=\"140\" y=\"130\" width=\"460\" height=\"240\" rx=\"12\" fill=\"none\" stroke=\"#0F172A\" stroke-width=\"2.5\"/>\n" +
    "  <circle cx=\"210\" cy=\"190\" r=\"18\" fill=\"none\" stroke=\"#0F172A\" stroke-width=\"2\"/>\n" +
    "  <circle cx=\"530\" cy=\"190\" r=\"18\" fill=\"none\" stroke=\"#0F172A\" stroke-width=\"2\"/>\n" +
    "  <circle cx=\"210\" cy=\"310\" r=\"18\" fill=\"none\" stroke=\"#0F172A\" stroke-width=\"2\"/>\n" +
    "  <circle cx=\"530\" cy=\"310\" r=\"18\" fill=\"none\" stroke=\"#0F172A\" stroke-width=\"2\"/>\n" +
    "  <text x=\"60\" y=\"84\" font-family=\"sans-serif\" font-size=\"18\" font-weight=\"bold\" fill=\"#0F172A\">\{att.filename} (\{att.drawing_version})</text>\n" +
    "  <text x=\"640\" y=\"480\" font-family=\"sans-serif\" font-size=\"13\" fill=\"#334155\">TOLERANCE: ISO 2768-mK | AQL 0.65</text>\n" +
    "  <text x=\"640\" y=\"505\" font-family=\"sans-serif\" font-size=\"13\" fill=\"#334155\">REV: \{att.drawing_version} | CONTROLLED COPY</text>\n" +
    "  <g opacity=\"0.22\" transform=\"rotate(-24 480 300)\">\n" +
    "    <text x=\"120\" y=\"240\" font-family=\"sans-serif\" font-size=\"26\" font-weight=\"bold\" fill=\"#B91C1C\">\{wm}</text>\n" +
    "    <text x=\"160\" y=\"360\" font-family=\"sans-serif\" font-size=\"26\" font-weight=\"bold\" fill=\"#B91C1C\">\{wm}</text>\n" +
    "  </g>\n" +
    "</svg>\n"
  @utf8.encode(svg)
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
  let rel = @plugin_kit.strip_app_prefix("/apps/subcontract", raw_path)
  let path = if rel == "" { "/" } else { "/\{rel}" }
  let is_head = req.meth == @http.Head

  if path == "/api/health" || path == "/health" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["app"] = Json::string("subcontract")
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

  // Restricted external vendor portal endpoints (token-hash validated, NO Bearer required)
  if path.has_prefix("/api/portal/") {
    self.handle_portal(req, path, body_reader, conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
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
    "/apps/subcontract",
    raw_path,
    is_head,
    req.headers,
    conn,
  )
}

///|
async fn AppState::handle_portal(
  self : AppState,
  req : @http.Request,
  path : String,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(path)
  // /api/portal/{token} or /api/portal/{token}/confirm or /api/portal/{token}/shipments
  if segs.length() < 3 {
    drain_body(body_reader)
    raise @plugin_kit.NotFound("对象不存在或访问链接已失效")
  }
  let token = segs[2]
  if segs.length() == 3 && req.meth == @http.Get {
    drain_body(body_reader)
    let payload = self.store.get_portal_payload(token)
    @plugin_kit.send_json(conn, 200, payload)
    return
  }
  if segs.length() == 4 && segs[3] == "confirm" && req.meth == @http.Post {
    let (_, body) = read_body_raw_and_json(body_reader)
    let (_, oid, vid, scope, _) = self.store.resolve_portal_grant(token)
    if scope != "order_collaborate" {
      raise @plugin_kit.Forbidden("当前链接仅具只读权限，不可提交确认")
    }
    let portal_actor : AuthUser = {
      userid: 0,
      nickname: json_str(body, "submittedBy", "外协联系人"),
      email: "",
      avatar: "",
      is_admin: false,
      is_planner: false,
      is_receiver: false,
      is_quality: false,
      is_vendor_contact: true,
      scoped_vendor_id: vid,
      token: "",
    }
    let updated = self.store.confirm_sub_order(
      portal_actor,
      oid,
      json_int(body, "version", 0),
      json_i64(body, "offeredQty", 0L),
      json_str(body, "promisedDate", ""),
      json_str(body, "priceNote", ""),
      json_str(body, "processCommitment", ""),
      2.0,
      submitted_by_label=portal_actor.nickname,
    )
    let out : Map[String, Json] = Map([])
    out["order"] = updated.to_json(include_price_note=false)
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if segs.length() == 4 && segs[3] == "shipments" && req.meth == @http.Post {
    let (_, body) = read_body_raw_and_json(body_reader)
    let (_, oid, vid, scope, _) = self.store.resolve_portal_grant(token)
    if scope != "order_collaborate" {
      raise @plugin_kit.Forbidden("当前链接仅具只读权限，不可登记发货")
    }
    let portal_actor : AuthUser = {
      userid: 0,
      nickname: json_str(body, "submittedBy", "外协发货员"),
      email: "",
      avatar: "",
      is_admin: false,
      is_planner: false,
      is_receiver: false,
      is_quality: false,
      is_vendor_contact: true,
      scoped_vendor_id: vid,
      token: "",
    }
    let shp = self.store.create_shipment(portal_actor, {
      sub_order_id: oid,
      sub_order_line_id: json_str(body, "subOrderLineId", ""),
      box_no: json_str(body, "boxNo", ""),
      lot_no: json_str(body, "lotNo", ""),
      shipped_qty: json_i64(body, "shippedQty", 0L),
      prod_date: json_str(body, "prodDate", ""),
      tracking_no: json_str(body, "trackingNo", ""),
      carrier: json_str(body, "carrier", ""),
      auto_dispatch: json_bool(body, "autoDispatch", true),
    })
    let out : Map[String, Json] = Map([])
    out["shipment"] = shp.to_json()
    @plugin_kit.send_json(conn, 201, Json::object(out))
    return
  }
  drain_body(body_reader)
  raise @plugin_kit.NotFound("对象不存在或访问链接已失效")
}

///|
async fn AppState::send_idempotent_json(
  self : AppState,
  conn : @http.ServerConnection,
  idem_key : String,
  http_method : String,
  path : String,
  actor_id : Int32,
  payload_hash : String,
  status : Int32,
  body : Json,
) -> Unit {
  let encoded = body.stringify()
  if idem_key != "" {
    self.store.save_idempotency(
      idem_key, http_method, path, actor_id, payload_hash, status, encoded,
    )
  }
  @plugin_kit.send_json(conn, status, body)
}

///|
async fn AppState::handle_api(
  self : AppState,
  req : @http.Request,
  path : String,
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let actor = self.authenticate_request(req.headers)
  let segs = @plugin_kit.split_path_segments(path)
  let idem_key = header_val(req.headers, "Idempotency-Key")

  // GET /api/me
  if path == "/api/me" && req.meth == @http.Get {
    drain_body(body_reader)
    let out : Map[String, Json] = Map([])
    out["user"] = actor.to_json()
    out["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // GET /api/dashboard
  if path == "/api/dashboard" && req.meth == @http.Get {
    drain_body(body_reader)
    let dash = self.store.get_dashboard(actor)
    @plugin_kit.send_json(conn, 200, dash)
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if path == "/api/unified-search" && req.meth == @http.Get {
    drain_body(body_reader)
    let raw_term = {
      let t = q_str(query, "term", "")
      if t != "" {
        t
      } else {
        q_str(query, "q", "")
      }
    }
    let limit_raw = parse_non_neg_int(q_str(query, "limit", "10"), 10)
    let limit = if limit_raw < 1 {
      1
    } else if limit_raw > 50 {
      50
    } else {
      limit_raw
    }
    let offset = parse_non_neg_int(q_str(query, "cursor", "0"), 0)
    let lang_header = header_val(req.headers, "Accept-Language").to_lower()
    let is_en = lang_header.has_prefix("en")

    let (entries, has_more) = self.store.unified_search(
      actor, raw_term, limit, offset, is_en,
    )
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

  // GET/POST /api/vendors
  if path == "/api/vendors" {
    if req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.store.list_vendors(
        actor,
        status_filter=q_str(query, "status", ""),
      )
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(items.map(fn(v) { v.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if req.meth == @http.Post {
      let (raw, body) = read_body_raw_and_json(body_reader)
      let phash = @plugin_kit.sha256_hex(raw)
      if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
        @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
        return
      }
      let v = self.store.create_vendor(
        actor,
        json_str(body, "vendorCode", ""),
        json_str(body, "name", ""),
        json_str(body, "factoryCode", ""),
        json_str(body, "factoryName", ""),
        json_str(body, "contactName", ""),
        json_str(body, "contactPhone", ""),
        json_str(body, "contactEmail", ""),
        json_str(body, "linkedUserIds", ""),
        json_str(body, "capabilities", ""),
        json_str(body, "notes", ""),
      )
      let out : Map[String, Json] = Map([])
      out["vendor"] = v.to_json()
      self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 201, Json::object(out))
      return
    }
  }

  // GET/POST /api/sub-orders
  if path == "/api/sub-orders" {
    if req.meth == @http.Get {
      drain_body(body_reader)
      let (items, total) = self.store.list_sub_orders(
        actor,
        order_no=q_str(query, "orderNo", ""),
        lot_no=q_str(query, "lotNo", ""),
        status=q_str(query, "status", ""),
        vendor_id=q_str(query, "vendorId", ""),
        page=q_int(query, "page", 1),
        page_size=q_int(query, "pageSize", 50),
      )
      let show_price = actor.can_view_internal_quotes()
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(
        items.map(fn(o) { o.to_json(include_price_note=show_price) }),
      )
      out["total"] = Json::number(total.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if req.meth == @http.Post {
      let (raw, body) = read_body_raw_and_json(body_reader)
      let phash = @plugin_kit.sha256_hex(raw)
      if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
        @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
        return
      }
      let lines : Array[SubOrderLineInput] = []
      match body.get("lines") {
        Some(Array(arr)) =>
          for item in arr {
            if item is Object(lm) {
              lines.push({
                part_code: json_str(lm, "partCode", ""),
                part_name: json_str(lm, "partName", ""),
                spec: json_str(lm, "spec", ""),
                uom_code: json_str(lm, "uomCode", "PCS"),
                qty_precision: json_int(lm, "qtyPrecision", 0),
                ordered_qty: json_i64(lm, "orderedQty", 0L),
                notes: json_str(lm, "notes", ""),
              })
            }
          }
        _ => ()
      }
      let created = self.store.create_sub_order(actor, {
        order_no: json_str(body, "orderNo", ""),
        vendor_id: json_str(body, "vendorId", ""),
        factory_id: json_str(body, "factoryId", "FAC-SZ-01"),
        factory_name: json_str(body, "factoryName", "深圳一厂总装线"),
        title: json_str(body, "title", ""),
        process_type: json_str(body, "processType", ""),
        drawing_code: json_str(body, "drawingCode", ""),
        drawing_version: json_str(body, "drawingVersion", "V1.0"),
        watermark_enabled: json_bool(body, "watermarkEnabled", true),
        quality_threshold: json_str(body, "qualityThreshold", ""),
        packaging_spec: json_str(body, "packagingSpec", ""),
        promised_date: json_str(body, "promisedDate", ""),
        due_date: json_str(body, "dueDate", ""),
        lines,
      })
      let out : Map[String, Json] = Map([])
      out["order"] = created.to_json(include_price_note=actor.can_view_internal_quotes())
      self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 201, Json::object(out))
      return
    }
  }

  // /api/sub-orders/{id}[/action]
  if segs.length() >= 3 && segs[0] == "api" && segs[1] == "sub-orders" {
    let oid = segs[2]
    if segs.length() == 3 && req.meth == @http.Get {
      drain_body(body_reader)
      let detail = self.store.get_sub_order_detail(actor, oid)
      @plugin_kit.send_json(conn, 200, detail)
      return
    }
    if segs.length() == 4 {
      let action = segs[3]
      if action == "audit" && req.meth == @http.Get {
        drain_body(body_reader)
        let ord = self.store.get_sub_order_raw(oid)
        check_vendor_scope(actor, ord.vendor_id)
        let evs = self.store.list_audit_events(ord.id)
        let out : Map[String, Json] = Map([])
        out["items"] = Json::array(evs.map(fn(e) { e.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if action == "invite" && req.meth == @http.Post {
        let (raw, body) = read_body_raw_and_json(body_reader)
        let phash = @plugin_kit.sha256_hex(raw)
        if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
          @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
          return
        }
        let updated = self.store.invite_sub_order(
          actor,
          oid,
          json_int(body, "version", 0),
          json_str(body, "note", ""),
        )
        let out : Map[String, Json] = Map([])
        out["order"] = updated.to_json(include_price_note=actor.can_view_internal_quotes())
        self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 200, Json::object(out))
        return
      }
      if action == "confirm" && req.meth == @http.Post {
        let (raw, body) = read_body_raw_and_json(body_reader)
        let phash = @plugin_kit.sha256_hex(raw)
        if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
          @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
          return
        }
        let updated = self.store.confirm_sub_order(
          actor,
          oid,
          json_int(body, "version", 0),
          json_i64(body, "offeredQty", 0L),
          json_str(body, "promisedDate", ""),
          json_str(body, "priceNote", ""),
          json_str(body, "processCommitment", ""),
          json_i64(body, "responseHours", 0L).to_double(),
          submitted_by_label=json_str(body, "submittedBy", ""),
        )
        let out : Map[String, Json] = Map([])
        out["order"] = updated.to_json(include_price_note=actor.can_view_internal_quotes())
        self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 200, Json::object(out))
        return
      }
      if action == "change-requests" && req.meth == @http.Post {
        let (raw, body) = read_body_raw_and_json(body_reader)
        let phash = @plugin_kit.sha256_hex(raw)
        if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
          @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
          return
        }
        let cr = self.store.create_change_request(
          actor,
          oid,
          json_str(body, "changeType", "drawing_revision"),
          json_str(body, "newDrawingVersion", ""),
          json_str(body, "summary", ""),
          json_str(body, "reason", ""),
          json_int(body, "version", 0),
        )
        let out : Map[String, Json] = Map([])
        out["changeRequest"] = cr.to_json()
        self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 201, Json::object(out))
        return
      }
      if (action == "hold" || action == "resume" || action == "cancel" || action == "close") &&
        req.meth == @http.Post {
        let (raw, body) = read_body_raw_and_json(body_reader)
        let phash = @plugin_kit.sha256_hex(raw)
        if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
          @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
          return
        }
        let updated = self.store.transition_sub_order(
          actor,
          oid,
          action,
          json_str(body, "reason", ""),
          json_int(body, "version", 0),
        )
        let out : Map[String, Json] = Map([])
        out["order"] = updated.to_json(include_price_note=actor.can_view_internal_quotes())
        self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 200, Json::object(out))
        return
      }
      if action == "attachments" && req.meth == @http.Post {
        let ct = header_val(req.headers, "Content-Type")
        let raw_bytes = @plugin_kit.read_body_bytes(
          body_reader,
          @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        )
        let mut filename = ""
        let mut file_bytes : Bytes = b""
        let mut mime = "application/octet-stream"
        let mut entity_type = "sub_order_drawing"
        let mut wm_req = true
        if ct.to_lower().contains("multipart/form-data") {
          let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
          for p in parts {
            if p.name == "file" {
              filename = p.filename.unwrap_or("drawing.pdf")
              file_bytes = p.data
              mime = p.content_type
            } else if p.name == "entityType" {
              entity_type = @utf8.decode(p.data) catch { _ => "sub_order_drawing" }
            } else if p.name == "watermarkRequired" {
              let v = @utf8.decode(p.data) catch { _ => "true" }
              wm_req = v.trim().to_owned() != "false"
            }
          }
        } else {
          let raw_str = @utf8.decode(raw_bytes) catch {
            _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体编码无效")
          }
          let parsed = @json.parse(raw_str) catch {
            _ => raise @plugin_kit.BadRequest("INVALID_JSON", "附件请求体无效")
          }
          if parsed is Object(m) {
            filename = json_str(m, "filename", "drawing.pdf")
            mime = json_str(m, "mimeType", "application/pdf")
            entity_type = json_str(m, "entityType", "sub_order_drawing")
            wm_req = json_bool(m, "watermarkRequired", true)
            let b64 = json_str(m, "contentBase64", "")
            match @plugin_kit.base64_decode(b64) {
              Some(b) => file_bytes = b
              None => raise @plugin_kit.BadRequest("INVALID_BASE64", "附件 Base64 数据无效")
            }
          }
        }
        let validated = match @plugin_kit.validate_upload(
          filename,
          mime,
          file_bytes,
          allowed_exts=["pdf", "png", "jpg", "jpeg", "webp", "svg", "csv", "txt"],
          max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        ) {
          Ok(v) => v
          Err(fail) => raise fail
        }
        let digest = @plugin_kit.sha256_hex(file_bytes)
        let safe_name = "\{next_id("file")}_\{validated.filename}"
        let stored_path = "\{self.config.uploads_dir}/\{safe_name}"
        @fs.write_file(stored_path, file_bytes) catch {
          e => raise @plugin_kit.Internal("附件写入失败: \{e}")
        }
        let rec = self.store.save_attachment_record(
          actor,
          oid,
          entity_type,
          validated.filename,
          stored_path,
          validated.content_type,
          validated.size,
          digest,
          wm_req,
        )
        let out : Map[String, Json] = Map([])
        out["attachment"] = rec.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }
    }
  }

  // GET /api/attachments/{id}/download
  if segs.length() == 4 && segs[0] == "api" && segs[1] == "attachments" &&
    segs[3] == "download" && req.meth == @http.Get {
    drain_body(body_reader)
    let att = self.store.get_attachment(actor, segs[2])
    let data = if att.stored_path != "" {
      @fs.read_file(att.stored_path).binary() catch {
        _ => render_watermarked_drawing_svg(att)
      }
    } else {
      render_watermarked_drawing_svg(att)
    }
    let headers : Map[@http.CaseInsensitiveString, String] = Map([])
    headers[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "inline",
      att.filename,
    )
    headers[@http.CaseInsensitiveString("X-Drawing-Version")] = att.drawing_version
    headers[@http.CaseInsensitiveString("X-Watermark-Required")] = if att.watermark_required {
      "1"
    } else {
      "0"
    }
    if att.watermark_text != "" {
      headers[@http.CaseInsensitiveString("X-Watermark-Text")] = @plugin_kit.url_encode(
        att.watermark_text,
      )
    }
    @plugin_kit.send_bytes(
      conn,
      200,
      data,
      content_type=att.mime_type,
      extra_headers=headers,
    )
    return
  }

  // GET/POST /api/shipments and POST /api/shipments/{id}/dispatch
  if path == "/api/shipments" {
    if req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.store.list_shipments(
        actor,
        sub_order_id=q_str(query, "subOrderId", ""),
        lot_no=q_str(query, "lotNo", ""),
        status=q_str(query, "status", ""),
      )
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(items.map(fn(s) { s.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if req.meth == @http.Post {
      let (raw, body) = read_body_raw_and_json(body_reader)
      let phash = @plugin_kit.sha256_hex(raw)
      if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
        @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
        return
      }
      let shp = self.store.create_shipment(actor, {
        sub_order_id: json_str(body, "subOrderId", ""),
        sub_order_line_id: json_str(body, "subOrderLineId", ""),
        box_no: json_str(body, "boxNo", ""),
        lot_no: json_str(body, "lotNo", ""),
        shipped_qty: json_i64(body, "shippedQty", 0L),
        prod_date: json_str(body, "prodDate", ""),
        tracking_no: json_str(body, "trackingNo", ""),
        carrier: json_str(body, "carrier", ""),
        auto_dispatch: json_bool(body, "autoDispatch", false),
      })
      let out : Map[String, Json] = Map([])
      out["shipment"] = shp.to_json()
      self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 201, Json::object(out))
      return
    }
  }
  if segs.length() == 4 && segs[0] == "api" && segs[1] == "shipments" &&
    segs[3] == "dispatch" && req.meth == @http.Post {
    let (raw, body) = read_body_raw_and_json(body_reader)
    let phash = @plugin_kit.sha256_hex(raw)
    if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
      @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
      return
    }
    let shp = self.store.dispatch_shipment(
      actor,
      segs[2],
      json_str(body, "trackingNo", ""),
      json_str(body, "carrier", ""),
    )
    let out : Map[String, Json] = Map([])
    out["shipment"] = shp.to_json()
    self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 200, Json::object(out))
    return
  }

  // GET/POST /api/receipts and POST /api/receipts/{id}/exception
  if path == "/api/receipts" {
    if req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.store.list_receipts(
        actor,
        sub_order_id=q_str(query, "subOrderId", ""),
        status=q_str(query, "status", ""),
      )
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(items.map(fn(r) { r.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if req.meth == @http.Post {
      let (raw, body) = read_body_raw_and_json(body_reader)
      let phash = @plugin_kit.sha256_hex(raw)
      if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
        @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
        return
      }
      let (rec, replayed) = self.store.create_receipt(actor, {
        sub_order_id: json_str(body, "subOrderId", ""),
        shipment_id: json_str(body, "shipmentId", ""),
        box_no: json_str(body, "boxNo", ""),
        received_ok: json_i64(body, "receivedOk", 0L),
        received_ng: json_i64(body, "receivedNg", 0L),
        short_qty: json_i64(body, "shortQty", 0L),
        exception_type: json_str(body, "exceptionType", ""),
        exception_note: json_str(body, "exceptionNote", ""),
      })
      let out : Map[String, Json] = Map([])
      out["receipt"] = rec.to_json()
      out["idempotentReplay"] = Json::boolean(replayed)
      let st = if replayed { 200 } else { 201 }
      self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, st, Json::object(out))
      return
    }
  }
  if segs.length() == 4 && segs[0] == "api" && segs[1] == "receipts" &&
    segs[3] == "exception" && req.meth == @http.Post {
    let (raw, body) = read_body_raw_and_json(body_reader)
    let phash = @plugin_kit.sha256_hex(raw)
    if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
      @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
      return
    }
    let rec = self.store.update_receipt_exception(
      actor,
      segs[2],
      json_str(body, "exceptionType", ""),
      json_str(body, "exceptionNote", ""),
      json_bool(body, "resolve", false),
    )
    let out : Map[String, Json] = Map([])
    out["receipt"] = rec.to_json()
    self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 200, Json::object(out))
    return
  }

  // GET/POST /api/quality-feedback and POST /api/quality-feedback/{id}/respond
  if path == "/api/quality-feedback" {
    if req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.store.list_quality_feedback(
        actor,
        sub_order_id=q_str(query, "subOrderId", ""),
        status=q_str(query, "status", ""),
      )
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(items.map(fn(q) { q.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if req.meth == @http.Post {
      let (raw, body) = read_body_raw_and_json(body_reader)
      let phash = @plugin_kit.sha256_hex(raw)
      if self.store.check_idempotency(idem_key, phash) is Some((st, resp)) {
        @plugin_kit.send_text(conn, st, resp, content_type="application/json; charset=utf-8")
        return
      }
      let qf = self.store.create_quality_feedback(
        actor,
        json_str(body, "subOrderId", ""),
        json_str(body, "receiptId", ""),
        json_str(body, "boxNo", ""),
        json_str(body, "lotNo", ""),
        json_i64(body, "defectQty", 0L),
        json_str(body, "defectDesc", ""),
        json_str(body, "severity", "major"),
        json_str(body, "disposition", "rework"),
        json_str(body, "rectificationDueDate", ""),
      )
      let out : Map[String, Json] = Map([])
      out["feedback"] = qf.to_json()
      self.send_idempotent_json(conn, idem_key, "POST", path, actor.userid, phash, 201, Json::object(out))
      return
    }
  }
  if segs.length() == 4 && segs[0] == "api" && segs[1] == "quality-feedback" &&
    segs[3] == "respond" && req.meth == @http.Post {
    let (_, body) = read_body_raw_and_json(body_reader)
    let qf = self.store.respond_quality_feedback(
      actor,
      segs[2],
      json_str(body, "vendorResponse", ""),
      json_str(body, "status", "in_rectification"),
    )
    let out : Map[String, Json] = Map([])
    out["feedback"] = qf.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // GET /api/vendor-scorecards
  if path == "/api/vendor-scorecards" && req.meth == @http.Get {
    drain_body(body_reader)
    let cards = self.store.compute_vendor_scorecards(
      actor,
      vendor_id=q_str(query, "vendorId", ""),
    )
    let out : Map[String, Json] = Map([])
    out["items"] = Json::array(cards.map(fn(c) { c.to_json() }))
    out["denominatorPolicy"] = Json::string("closed_orders_only")
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // GET/POST /api/share-grants and POST /api/share-grants/{id}/revoke
  if path == "/api/share-grants" {
    if req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.store.list_share_grants(
        actor,
        sub_order_id=q_str(query, "subOrderId", ""),
      )
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(items.map(fn(g) { g.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    if req.meth == @http.Post {
      let (_, body) = read_body_raw_and_json(body_reader)
      let rand_tok = @plugin_kit.generate_token(bytes=24)
      let raw_tok = "sc_\{rand_tok}"
      let (rec, plain) = self.store.create_share_grant(
        actor,
        json_str(body, "subOrderId", ""),
        json_str(body, "scopeLevel", "order_collaborate"),
        json_int(body, "expiresInHours", 72),
        json_str(body, "watermarkText", ""),
        raw_tok,
      )
      let out : Map[String, Json] = Map([])
      out["grant"] = rec.to_json()
      out["token"] = Json::string(plain)
      out["portalPath"] = Json::string("/apps/subcontract/?grant=\{plain}")
      @plugin_kit.send_json(conn, 201, Json::object(out))
      return
    }
  }
  if segs.length() == 4 && segs[0] == "api" && segs[1] == "share-grants" &&
    segs[3] == "revoke" && req.meth == @http.Post {
    drain_body(body_reader)
    let rec = self.store.revoke_share_grant(actor, segs[2])
    let out : Map[String, Json] = Map([])
    out["grant"] = rec.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  // CSV Exports (UTF-8 BOM, formula-injection neutralized)
  if path == "/api/exports/sub-orders" && req.meth == @http.Get {
    drain_body(body_reader)
    let csv = self.store.export_sub_orders_csv(
      actor,
      status=q_str(query, "status", ""),
      vendor_id=q_str(query, "vendorId", ""),
    )
    if q_str(query, "mode", "") == "link" {
      let dl_tok = self.downloads.create_bytes(
        "subcontract-orders.csv",
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
        inline=false,
      )
      let out : Map[String, Json] = Map([])
      out["downloadUrl"] = Json::string("/apps/subcontract/api/downloads/\{dl_tok}")
      out["filename"] = Json::string("subcontract-orders.csv")
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    let headers : Map[@http.CaseInsensitiveString, String] = Map([])
    headers[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      "subcontract-orders.csv",
    )
    @plugin_kit.send_bytes(
      conn,
      200,
      @utf8.encode(csv),
      content_type="text/csv; charset=utf-8",
      extra_headers=headers,
    )
    return
  }
  if path == "/api/exports/scorecards" && req.meth == @http.Get {
    drain_body(body_reader)
    let csv = self.store.export_scorecards_csv(actor)
    if q_str(query, "mode", "") == "link" {
      let dl_tok = self.downloads.create_bytes(
        "vendor-scorecards.csv",
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
        inline=false,
      )
      let out : Map[String, Json] = Map([])
      out["downloadUrl"] = Json::string("/apps/subcontract/api/downloads/\{dl_tok}")
      out["filename"] = Json::string("vendor-scorecards.csv")
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }
    let headers : Map[@http.CaseInsensitiveString, String] = Map([])
    headers[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      "vendor-scorecards.csv",
    )
    @plugin_kit.send_bytes(
      conn,
      200,
      @utf8.encode(csv),
      content_type="text/csv; charset=utf-8",
      extra_headers=headers,
    )
    return
  }

  // Outbox list & retry
  if path == "/api/outbox" && req.meth == @http.Get {
    drain_body(body_reader)
    let items = self.store.list_outbox(actor)
    let out : Map[String, Json] = Map([])
    out["items"] = Json::array(items.map(fn(o) { o.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }
  if segs.length() == 4 && segs[0] == "api" && segs[1] == "outbox" &&
    segs[3] == "retry" && req.meth == @http.Post {
    drain_body(body_reader)
    let rec = self.store.retry_outbox(actor, segs[2])
    let out : Map[String, Json] = Map([])
    out["event"] = rec.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(out))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("未找到对应的 API 路由")
}
