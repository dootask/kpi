///|
/// Shared application state and HTTP router for the DooTask Inventory & Warehouse MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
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
  let service_tokens = @plugin_kit.ServiceTokenManager::new(
    dootask_server=config.dootask_server,
    appid=config.app_id,
    secret=config.app_secret,
  )
  let downloads = @plugin_kit.ShortLinkStore::new()
  {
    config,
    store,
    auth,
    service_tokens,
    downloads,
    auth_hook: None,
    notify_hook: None,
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
async fn send_err_code(
  conn : @http.ServerConnection,
  status : Int32,
  code : String,
  msg : String,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(msg)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 4 * 1024 * 1024,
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
  let resolved_nick = if nick == "" { "用户#\{u.userid}" } else { nick }
  if u.is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin: u.is_admin,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/inventory/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/inventory/api/") {
    return pathname[15:].to_owned()
  }
  pathname
}

///|
fn compact_date_str(iso_date : String) -> String {
  iso_date.replace_all(old="-", new="")
}

///|
fn parse_non_neg_int(raw : String, fallback : Int) -> Int {
  let s = raw.trim().to_owned()
  if s == "" {
    return fallback
  }
  let v = @string.parse_int(s) catch { _ => return fallback }
  if v < 0 { 0 } else { v }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
fn truncate_snippet(raw : String, max_chars : Int) -> String {
  let cleaned = raw
    .replace_all(old="\r", new=" ")
    .replace_all(old="\n", new=" ")
    .trim()
    .to_owned()
  let buf = StringBuilder()
  let mut count = 0
  let mut truncated = false
  for ch in cleaned {
    if count >= max_chars {
      truncated = true
      break
    }
    buf.write_char(ch)
    count += 1
  }
  if truncated {
    buf.write_char('…')
  }
  buf.to_string()
}

///|
fn format_num_compact(v : Double) -> String {
  let r = round2(v)
  let i = r.to_int64()
  if (r - i.to_double()).abs() < 0.0001 {
    i.to_string()
  } else {
    r.to_string()
  }
}

///|
fn order_type_tag(order_type : String, is_en : Bool) -> (String, String) {
  match order_type {
    "purchase_in" => (if is_en { "Purchase In" } else { "采购入库" }, "success")
    "sale_out" => (if is_en { "Sale Out" } else { "销售出库" }, "warning")
    "transfer" => (if is_en { "Transfer" } else { "跨仓调拨" }, "info")
    "stocktake" => (if is_en { "Stocktake" } else { "库存盘点" }, "muted")
    _ => (order_type, "muted")
  }
}

///|
fn sku_stock_tag(s : Sku, is_en : Bool) -> (String, String) {
  if s.is_low_stock {
    (if is_en { "Low Stock" } else { "低库存" }, "danger")
  } else if s.is_over_stock {
    (if is_en { "Overstock" } else { "库存偏高" }, "warning")
  } else if s.total_stock <= 0.0 {
    (if is_en { "Out of Stock" } else { "无库存" }, "muted")
  } else {
    (if is_en { "In Stock" } else { "库存正常" }, "success")
  }
}

///|
fn partner_type_tag(pt : String, is_en : Bool) -> (String, String) {
  match pt {
    "supplier" => (if is_en { "Supplier" } else { "供应商" }, "info")
    "customer" => (if is_en { "Customer" } else { "客户" }, "success")
    "both" =>
      (if is_en { "Supplier & Customer" } else { "供需往来" }, "warning")
    _ => (pt, "muted")
  }
}

///|
fn format_activity_ms(ts_ms : Int64, fallback_date~ : String = "") -> String {
  if ts_ms > 0L {
    @plugin_kit.format_iso_ms(ts_ms)
  } else {
    fallback_date
  }
}

///|
fn parse_save_warehouse(body : Map[String, Json]) -> SaveWarehouseInput {
  {
    code: json_str(body, "code", ""),
    name: json_str(body, "name", ""),
    location: json_str(body, "location", ""),
    manager_id: json_int(body, "managerId", 0),
    manager_name: json_str(body, "managerName", ""),
    remark: json_str(body, "remark", ""),
  }
}

///|
fn parse_save_partner(body : Map[String, Json]) -> SavePartnerInput {
  {
    partner_type: json_str(body, "partnerType", "supplier"),
    code: json_str(body, "code", ""),
    name: json_str(body, "name", ""),
    contact_name: json_str(body, "contactName", ""),
    phone: json_str(body, "phone", ""),
    email: json_str(body, "email", ""),
    payment_terms: json_str(body, "paymentTerms", ""),
    address: json_str(body, "address", ""),
    remark: json_str(body, "remark", ""),
  }
}

///|
fn parse_save_sku(body : Map[String, Json]) -> SaveSkuInput {
  {
    sku_code: json_str(body, "skuCode", ""),
    name: json_str(body, "name", ""),
    spec: json_str(body, "spec", ""),
    category: json_str(body, "category", "未分类"),
    unit: json_str(body, "unit", "件"),
    min_stock: json_double(body, "minStock", 0.0),
    max_stock: json_double(body, "maxStock", 0.0),
    ref_purchase_price: json_double(body, "refPurchasePrice", 0.0),
    ref_sale_price: json_double(body, "refSalePrice", 0.0),
    barcode: json_str(body, "barcode", ""),
    remark: json_str(body, "remark", ""),
  }
}

///|
fn parse_create_order(body : Map[String, Json]) -> CreateOrderInput {
  let items : Array[CreateOrderItemInput] = []
  match body.get("items") {
    Some(Array(arr)) =>
      for it in arr {
        if it is Object(im) {
          items.push({
            sku_id: json_str(im, "skuId", ""),
            quantity: json_double(im, "quantity", 0.0),
            actual_qty: json_double(im, "actualQty", 0.0),
            unit_price: json_double(im, "unitPrice", 0.0),
            remark: json_str(im, "remark", ""),
          })
        }
      }
    _ => ()
  }
  {
    order_type: json_str(body, "orderType", ""),
    warehouse_id: json_str(body, "warehouseId", ""),
    target_warehouse_id: json_str(body, "targetWarehouseId", ""),
    partner_id: json_str(body, "partnerId", ""),
    recipient_id: json_int(body, "recipientId", 0),
    recipient_name: json_str(body, "recipientName", ""),
    biz_date: json_str(body, "bizDate", today_iso_date()),
    remark: json_str(body, "remark", ""),
    items,
  }
}

///|
/// Main HTTP request dispatcher for API routes and static SPA files.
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
          "/apps/inventory",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/inventory",
          raw_pathname,
          true,
          req.headers,
          conn,
        )
      _ => send_err_code(conn, 405, "METHOD_NOT_ALLOWED", "Method not allowed")
    }
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)

  // ---- 1. Public unauthenticated endpoints ----

  // GET /api/health
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let data : Map[String, Json] = Map([])
    data["ok"] = Json::boolean(true)
    data["app"] = Json::string("inventory")
    data["version"] = Json::string(self.config.version)
    data["timestamp"] = Json::number(@plugin_kit.now_ms().to_double())
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // GET|HEAD /api/downloads/:token (60s one-time short link)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // ---- 2. Authenticate all remaining /api/* endpoints ----
  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }

  try {
    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => {
          let t = v.trim().to_owned()
          if t != "" {
            t
          } else {
            query.get("q").unwrap_or("").trim().to_owned()
          }
        }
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
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let all_entries : Array[Json] = []
      if raw_term != "" {
        let kw = raw_term.to_lower()
        let skus = self.store.list_skus()
        let orders = self.store.list_all_orders_with_items()
        let warehouses = self.store.list_warehouses()
        let partners = self.store.list_partners()

        // Map sku_id -> associated partner/supplier names from stock orders
        let sku_partners : Map[String, Array[String]] = Map([])
        for ord in orders {
          if ord.partner_name == "" {
            continue
          }
          for it in ord.items {
            match sku_partners.get(it.sku_id) {
              Some(arr) =>
                if !arr.contains(ord.partner_name) {
                  arr.push(ord.partner_name)
                }
              None => sku_partners[it.sku_id] = [ord.partner_name]
            }
          }
        }

        // 1. Active SKUs
        for s in skus {
          let wh_names : Array[String] = []
          let wh_tokens : Array[String] = []
          for ws in s.warehouse_stocks {
            if ws.quantity > 0.0 {
              wh_names.push(ws.warehouse_name)
              wh_tokens.push(ws.warehouse_name)
              wh_tokens.push(ws.warehouse_code)
            }
          }
          let p_names = sku_partners.get(s.id).unwrap_or([])
          let hay = (
            s.sku_code +
            " " +
            s.name +
            " " +
            s.spec +
            " " +
            s.category +
            " " +
            s.barcode +
            " " +
            s.remark +
            " " +
            wh_tokens.join(" ") +
            " " +
            p_names.join(" ")
          ).to_lower()
          if !hay.contains(kw) {
            continue
          }

          let tags : Array[Json] = []
          tags.push(
            make_search_tag(if is_en { "SKU" } else { "货品 SKU" }, "info"),
          )
          let (st_lbl, st_tone) = sku_stock_tag(s, is_en)
          tags.push(make_search_tag(st_lbl, st_tone))
          if s.category != "" && tags.length() < 3 {
            tags.push(make_search_tag(s.category, "muted"))
          }

          let desc_parts : Array[String] = [s.sku_code]
          if s.spec != "" {
            desc_parts.push(truncate_snippet(s.spec, 48))
          }
          let qty_str = format_num_compact(s.total_stock)
          desc_parts.push(
            if is_en {
              "Stock: \{qty_str} \{s.unit}"
            } else {
              "库存 \{qty_str} \{s.unit}"
            },
          )
          if wh_names.length() > 0 {
            let shown_whs : Array[String] = []
            for i = 0; i < wh_names.length() && i < 2; i = i + 1 {
              shown_whs.push(wh_names[i])
            }
            desc_parts.push(shown_whs.join("/"))
          }
          if s.remark != "" {
            desc_parts.push(truncate_snippet(s.remark, 40))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("skus")
          open_query["skuId"] = Json::string(s.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("sku:\{s.id}")
          entry["title"] = Json::string(s.name)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(format_activity_ms(s.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }

        // 2. Stock Orders (Purchase In, Sale Out, Transfer, Stocktake)
        for o in orders {
          let item_tokens : Array[String] = []
          let item_names : Array[String] = []
          for it in o.items {
            item_tokens.push(it.sku_code)
            item_tokens.push(it.sku_name)
            if it.remark != "" {
              item_tokens.push(it.remark)
            }
            if item_names.length() < 2 {
              item_names.push(it.sku_name)
            }
          }
          let (type_lbl_en, _) = order_type_tag(o.order_type, true)
          let (type_lbl_zh, _) = order_type_tag(o.order_type, false)
          let hay = (
            o.order_no +
            " " +
            o.order_type +
            " " +
            type_lbl_zh +
            " " +
            type_lbl_en +
            " " +
            o.warehouse_name +
            " " +
            o.target_warehouse_name +
            " " +
            o.partner_name +
            " " +
            o.recipient_name +
            " " +
            o.operator_name +
            " " +
            o.biz_date +
            " " +
            o.remark +
            " " +
            item_tokens.join(" ")
          ).to_lower()
          if !hay.contains(kw) {
            continue
          }

          let (t_lbl, t_tone) = order_type_tag(o.order_type, is_en)
          let tags : Array[Json] = []
          tags.push(make_search_tag(t_lbl, t_tone))
          if o.warehouse_name != "" && tags.length() < 3 {
            tags.push(make_search_tag(o.warehouse_name, "muted"))
          }
          if o.partner_name != "" && tags.length() < 3 {
            tags.push(make_search_tag(o.partner_name, "muted"))
          } else if o.biz_date != "" && tags.length() < 3 {
            tags.push(make_search_tag(o.biz_date, "muted"))
          }

          let desc_parts : Array[String] = []
          if o.order_type == "transfer" && o.target_warehouse_name != "" {
            desc_parts.push("\{o.warehouse_name} → \{o.target_warehouse_name}")
          } else if o.warehouse_name != "" {
            desc_parts.push(o.warehouse_name)
          }
          let party = if o.partner_name != "" {
            o.partner_name
          } else {
            o.recipient_name
          }
          if party != "" {
            desc_parts.push(party)
          }
          if item_names.length() > 0 {
            let suffix = if o.items.length() > 2 {
              if is_en {
                " (+\{o.items.length() - 2})"
              } else {
                " 等\{o.items.length()}项"
              }
            } else {
              ""
            }
            desc_parts.push(item_names.join(", ") + suffix)
          }
          if o.operator_name != "" {
            desc_parts.push(o.operator_name)
          }
          if o.remark != "" {
            desc_parts.push(truncate_snippet(o.remark, 48))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("orders")
          open_query["orderId"] = Json::string(o.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("order:\{o.id}")
          entry["title"] = Json::string("\{o.order_no} · \{t_lbl}")
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(
            format_activity_ms(o.created_at, fallback_date=o.biz_date),
          )
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }

        // 3. Active Warehouses
        for w in warehouses {
          if !w.is_active {
            continue
          }
          let hay = (
            w.code +
            " " +
            w.name +
            " " +
            w.location +
            " " +
            w.manager_name +
            " " +
            w.remark +
            " 仓库 warehouse"
          ).to_lower()
          if !hay.contains(kw) {
            continue
          }

          let tags : Array[Json] = []
          tags.push(
            make_search_tag(if is_en { "Warehouse" } else { "仓库" }, "info"),
          )
          if w.code != "" && tags.length() < 3 {
            tags.push(make_search_tag(w.code, "muted"))
          }
          if w.manager_name != "" && tags.length() < 3 {
            tags.push(make_search_tag(w.manager_name, "muted"))
          }

          let desc_parts : Array[String] = [w.code]
          if w.location != "" {
            desc_parts.push(truncate_snippet(w.location, 48))
          }
          let qty_str = format_num_compact(w.total_qty)
          desc_parts.push(
            if is_en {
              "\{w.sku_count} SKUs / \{qty_str}"
            } else {
              "在库 \{w.sku_count} SKU / 共 \{qty_str} 件"
            },
          )
          if w.remark != "" {
            desc_parts.push(truncate_snippet(w.remark, 40))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("skus")
          open_query["warehouseId"] = Json::string(w.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("warehouse:\{w.id}")
          entry["title"] = Json::string(w.name)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(format_activity_ms(w.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }

        // 4. Partners (Suppliers & Customers)
        for p in partners {
          let (pt_zh, _) = partner_type_tag(p.partner_type, false)
          let (pt_en, _) = partner_type_tag(p.partner_type, true)
          let hay = (
            p.code +
            " " +
            p.name +
            " " +
            p.contact_name +
            " " +
            p.phone +
            " " +
            p.email +
            " " +
            p.payment_terms +
            " " +
            p.address +
            " " +
            p.remark +
            " " +
            pt_zh +
            " " +
            pt_en
          ).to_lower()
          if !hay.contains(kw) {
            continue
          }

          let (pt_lbl, pt_tone) = partner_type_tag(p.partner_type, is_en)
          let tags : Array[Json] = []
          tags.push(make_search_tag(pt_lbl, pt_tone))
          if p.code != "" && tags.length() < 3 {
            tags.push(make_search_tag(p.code, "muted"))
          }
          if p.payment_terms != "" && tags.length() < 3 {
            tags.push(make_search_tag(p.payment_terms, "muted"))
          }

          let desc_parts : Array[String] = [p.code]
          if p.contact_name != "" {
            desc_parts.push(p.contact_name)
          }
          if p.phone != "" {
            desc_parts.push(p.phone)
          }
          if p.address != "" {
            desc_parts.push(truncate_snippet(p.address, 48))
          }
          if p.remark != "" {
            desc_parts.push(truncate_snippet(p.remark, 40))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("partners")
          open_query["partnerId"] = Json::string(p.id)
          open_query["keyword"] = Json::string(p.code)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("partner:\{p.id}")
          entry["title"] = Json::string(p.name)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(format_activity_ms(p.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }
      }

      let total = all_entries.length()
      let entries : Array[Json] = []
      let mut has_more = false
      if offset < total {
        let end_idx = if offset + limit < total {
          has_more = true
          offset + limit
        } else {
          total
        }
        for i = offset; i < end_idx; i = i + 1 {
          entries.push(all_entries[i])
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

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      self.sync_user_badge(user.userid, 0)
      let low_count = self.store.count_low_stock_skus()
      let settings = self.store.get_app_settings(
        self.config.default_alert_dialog_id,
      )
      let data : Map[String, Json] = Map([])
      data["user"] = user.to_json()
      data["isAdmin"] = Json::boolean(user.is_admin)
      data["lowStockCount"] = Json::number(low_count.to_double())
      data["settings"] = settings.to_json()
      data["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // GET /api/dashboard?days=7|30
    if segs.length() == 2 && segs[1] == "dashboard" && req.meth == @http.Get {
      drain_body(body_reader)
      let days = match query.get("days") {
        Some(s) => @string.parse_int(s) catch { _ => 7 }
        None => 7
      }
      let dash = self.store.get_dashboard(days_req=days)
      @plugin_kit.send_json(conn, 200, dash.to_json())
      return
    }

    // ---- SKUs ----

    // GET /api/skus
    if segs.length() == 2 && segs[1] == "skus" && req.meth == @http.Get {
      drain_body(body_reader)
      let category = query.get("category").unwrap_or("all")
      let warehouse_id = query.get("warehouseId").unwrap_or("all")
      let stock_status = query.get("stockStatus").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let items = self.store.list_skus(
        category~,
        warehouse_id~,
        stock_status~,
        keyword~,
      )
      let cats : Array[String] = []
      let all_skus = self.store.list_skus()
      for s in all_skus {
        if !cats.contains(s.category) {
          cats.push(s.category)
        }
      }
      let data : Map[String, Json] = Map([])
      data["items"] = Json::array(items.map(s => s.to_json()))
      data["categories"] = Json::array(cats.map(c => Json::string(c)))
      data["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // POST /api/skus
    if segs.length() == 2 && segs[1] == "skus" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let id = "sku_" + @plugin_kit.random_hex(6)
      let created = self.store.create_sku(id, parse_save_sku(body))
      let _ = self.refresh_low_stock_badges(extra_user_ids=[user.userid])
      let data : Map[String, Json] = Map([])
      data["item"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(data))
      return
    }

    // POST /api/skus/import (batch import from parsed .xlsx rows with XSS + formula-injection guard)
    if segs.length() == 3 &&
      segs[1] == "skus" &&
      segs[2] == "import" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=8 * 1024 * 1024)
      let rows = match body.get("rows") {
        Some(Array(arr)) => arr
        _ => raise @plugin_kit.BadRequest("EMPTY_IMPORT", "导入数据不能为空")
      }
      if rows.length() > 500 {
        raise @plugin_kit.BadRequest("TOO_MANY_ROWS", "单次批量导入最多支持 500 行")
      }
      let mut imported : Int32 = 0
      let mut skipped : Int32 = 0
      let errors : Array[SkuImportError] = []
      let mut row_num : Int32 = 1
      for r in rows {
        row_num += 1
        match r {
          Object(rm) => {
            let raw_code = json_str(rm, "skuCode", "")
            try {
              let safe_code = sanitize_import_cell("SKU编码", raw_code, max_len=60)
              let safe_name = sanitize_import_cell(
                "商品名称",
                json_str(rm, "name", ""),
                max_len=120,
              )
              let safe_spec = sanitize_import_cell(
                "规格型号",
                json_str(rm, "spec", ""),
                max_len=120,
              )
              let safe_cat = sanitize_import_cell(
                "分类",
                json_str(rm, "category", "未分类"),
                max_len=60,
              )
              let safe_unit = sanitize_import_cell(
                "单位",
                json_str(rm, "unit", "件"),
                max_len=20,
              )
              let safe_barcode = sanitize_import_cell(
                "条码",
                json_str(rm, "barcode", ""),
                max_len=64,
              )
              let safe_remark = sanitize_import_cell(
                "备注",
                json_str(rm, "remark", ""),
                max_len=300,
              )
              let id = "sku_" + @plugin_kit.random_hex(6)
              let _ = self.store.create_sku(id, {
                sku_code: safe_code,
                name: safe_name,
                spec: safe_spec,
                category: safe_cat,
                unit: safe_unit,
                min_stock: json_double(rm, "minStock", 0.0),
                max_stock: json_double(rm, "maxStock", 0.0),
                ref_purchase_price: json_double(rm, "refPurchasePrice", 0.0),
                ref_sale_price: json_double(rm, "refSalePrice", 0.0),
                barcode: safe_barcode,
                remark: safe_remark,
              })
              imported += 1
            } catch {
              e => {
                skipped += 1
                errors.push({
                  row: row_num,
                  sku_code: raw_code,
                  message: @plugin_kit.api_fail_message(e),
                })
              }
            }
          }
          _ => {
            skipped += 1
            errors.push({ row: row_num, sku_code: "", message: "无效行格式" })
          }
        }
      }
      let _ = self.refresh_low_stock_badges(extra_user_ids=[user.userid])
      let res : SkuImportResult = { imported, skipped, errors }
      @plugin_kit.send_json(conn, 200, res.to_json())
      return
    }

    // GET /api/skus/:id
    if segs.length() == 3 && segs[1] == "skus" && req.meth == @http.Get {
      drain_body(body_reader)
      let sid = segs[2]
      let sku = match self.store.get_sku(sid) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("商品 SKU 不存在")
      }
      let ledger = self.store.list_ledger(sku_id=sid, limit=50)
      let data : Map[String, Json] = Map([])
      data["item"] = sku.to_json()
      data["ledger"] = Json::array(ledger.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // PUT /api/skus/:id
    if segs.length() == 3 && segs[1] == "skus" && req.meth == @http.Put {
      let sid = segs[2]
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_sku(sid, parse_save_sku(body))
      let _ = self.refresh_low_stock_badges(extra_user_ids=[user.userid])
      let data : Map[String, Json] = Map([])
      data["item"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // DELETE /api/skus/:id
    if segs.length() == 3 && segs[1] == "skus" && req.meth == @http.Delete {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅仓库管理员可删除商品 SKU")
      }
      self.store.delete_sku(segs[2])
      let _ = self.refresh_low_stock_badges(extra_user_ids=[user.userid])
      let data : Map[String, Json] = Map([])
      data["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // ---- Warehouses ----

    // GET /api/warehouses
    if segs.length() == 2 && segs[1] == "warehouses" && req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.store.list_warehouses()
      let data : Map[String, Json] = Map([])
      data["items"] = Json::array(items.map(w => w.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // POST /api/warehouses
    if segs.length() == 2 && segs[1] == "warehouses" && req.meth == @http.Post {
      if !user.is_admin {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅仓库管理员可新建仓库")
      }
      let body = read_optional_json_object(body_reader)
      let id = "wh_" + @plugin_kit.random_hex(6)
      let created = self.store.create_warehouse(id, parse_save_warehouse(body))
      let data : Map[String, Json] = Map([])
      data["item"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(data))
      return
    }

    // PUT /api/warehouses/:id
    if segs.length() == 3 && segs[1] == "warehouses" && req.meth == @http.Put {
      if !user.is_admin {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅仓库管理员可编辑仓库")
      }
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_warehouse(
        segs[2],
        parse_save_warehouse(body),
      )
      let data : Map[String, Json] = Map([])
      data["item"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // DELETE /api/warehouses/:id
    if segs.length() == 3 &&
      segs[1] == "warehouses" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅仓库管理员可删除仓库")
      }
      self.store.delete_warehouse(segs[2])
      let data : Map[String, Json] = Map([])
      data["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // ---- Stock Orders (Purchase In, Sale Out, Transfer, Stocktake) ----

    // GET /api/orders
    if segs.length() == 2 && segs[1] == "orders" && req.meth == @http.Get {
      drain_body(body_reader)
      let order_type = query.get("orderType").unwrap_or("all")
      let warehouse_id = query.get("warehouseId").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let limit = match query.get("limit") {
        Some(s) => @string.parse_int(s) catch { _ => 200 }
        None => 200
      }
      let items = self.store.list_orders(
        order_type~,
        warehouse_id~,
        keyword~,
        limit~,
      )
      let data : Map[String, Json] = Map([])
      data["items"] = Json::array(items.map(o => o.to_json()))
      data["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // POST /api/orders
    if segs.length() == 2 && segs[1] == "orders" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let input = parse_create_order(body)
      let order_id = "ord_" + @plugin_kit.random_hex(6)
      let suffix = @plugin_kit.random_hex(2).to_upper()
      let prefix = order_type_prefix(input.order_type)
      let date_part = compact_date_str(normalize_biz_date(input.biz_date))
      let order_no = "\{prefix}-\{date_part}-\{suffix}"
      let created = self.store.create_order(order_id, order_no, input, user)
      let low_count = self.refresh_low_stock_badges(extra_user_ids=[user.userid])
      let data : Map[String, Json] = Map([])
      data["item"] = created.to_json()
      data["lowStockCount"] = Json::number(low_count.to_double())
      @plugin_kit.send_json(conn, 201, Json::object(data))
      return
    }

    // GET /api/orders/:id
    if segs.length() == 3 && segs[1] == "orders" && req.meth == @http.Get {
      drain_body(body_reader)
      let ord = match self.store.get_order(segs[2]) {
        Some(o) => o
        None => raise @plugin_kit.NotFound("库存单据不存在")
      }
      let data : Map[String, Json] = Map([])
      data["item"] = ord.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // ---- Immutable Stock Ledger ----

    // GET /api/ledger
    if segs.length() == 2 && segs[1] == "ledger" && req.meth == @http.Get {
      drain_body(body_reader)
      let sku_id = query.get("skuId").unwrap_or("")
      let warehouse_id = query.get("warehouseId").unwrap_or("all")
      let order_type = query.get("orderType").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let limit = match query.get("limit") {
        Some(s) => @string.parse_int(s) catch { _ => 300 }
        None => 300
      }
      let items = self.store.list_ledger(
        sku_id~,
        warehouse_id~,
        order_type~,
        keyword~,
        limit~,
      )
      let data : Map[String, Json] = Map([])
      data["items"] = Json::array(items.map(l => l.to_json()))
      data["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // ---- Partners (Suppliers & Customers) ----

    // GET /api/partners
    if segs.length() == 2 && segs[1] == "partners" && req.meth == @http.Get {
      drain_body(body_reader)
      let partner_type = query.get("partnerType").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let items = self.store.list_partners(partner_type~, keyword~)
      let data : Map[String, Json] = Map([])
      data["items"] = Json::array(items.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // POST /api/partners
    if segs.length() == 2 && segs[1] == "partners" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let id = "ptn_" + @plugin_kit.random_hex(6)
      let created = self.store.create_partner(id, parse_save_partner(body))
      let data : Map[String, Json] = Map([])
      data["item"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(data))
      return
    }

    // PUT /api/partners/:id
    if segs.length() == 3 && segs[1] == "partners" && req.meth == @http.Put {
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_partner(segs[2], parse_save_partner(body))
      let data : Map[String, Json] = Map([])
      data["item"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // DELETE /api/partners/:id
    if segs.length() == 3 &&
      segs[1] == "partners" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅仓库管理员可删除往来单位")
      }
      self.store.delete_partner(segs[2])
      let data : Map[String, Json] = Map([])
      data["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // ---- Settings & Low-Stock Alerts ----

    // GET /api/settings
    if segs.length() == 2 && segs[1] == "settings" && req.meth == @http.Get {
      drain_body(body_reader)
      let settings = self.store.get_app_settings(
        self.config.default_alert_dialog_id,
      )
      @plugin_kit.send_json(conn, 200, settings.to_json())
      return
    }

    // PUT /api/settings
    if segs.length() == 2 && segs[1] == "settings" && req.meth == @http.Put {
      if !user.is_admin {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅仓库管理员可修改预警群配置")
      }
      let body = read_optional_json_object(body_reader)
      let dialog_id = json_int(body, "alertDialogId", 0)
      let dialog_name = json_str(body, "alertDialogName", "")
      let saved = self.store.save_app_settings(dialog_id, dialog_name)
      @plugin_kit.send_json(conn, 200, saved.to_json())
      return
    }

    // POST /api/alerts/low-stock
    if segs.length() == 3 &&
      segs[1] == "alerts" &&
      segs[2] == "low-stock" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let override_dialog_id = json_int(body, "dialogId", 0)
      let log = self.trigger_low_stock_alert(user, override_dialog_id~)
      let data : Map[String, Json] = Map([])
      data["log"] = log.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // GET /api/alerts/logs
    if segs.length() == 3 &&
      segs[1] == "alerts" &&
      segs[2] == "logs" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.store.list_alert_logs()
      let data : Map[String, Json] = Map([])
      data["items"] = Json::array(items.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // ---- 60s One-Time Export Short Link ----

    // POST /api/exports
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = read_optional_json_object(
        body_reader,
        max_bytes=16 * 1024 * 1024,
      )
      let filename = @plugin_kit.sanitize_filename(
        json_str(body, "filename", "inventory-report.xlsx"),
        fallback="inventory-report.xlsx",
      )
      let content_b64 = json_str(body, "contentBase64", "")
      if content_b64 == "" {
        raise @plugin_kit.BadRequest("EMPTY_EXPORT", "导出内容不能为空")
      }
      let mime = json_str(
        body,
        "mime",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      )
      let token = self.downloads.create_base64(
        filename,
        content_b64,
        mime~,
        inline=false,
      )
      let data : Map[String, Json] = Map([])
      data["token"] = Json::string(token)
      data["url"] = Json::string("/apps/inventory/api/downloads/\{token}")
      data["filename"] = Json::string(filename)
      data["expiresInSec"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found")
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
/// Run the HTTP server loop bound to `srv`.
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    e => println("[inventory] server stopped: \{e}")
  }
}
