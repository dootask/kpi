///|
/// Shared application state and HTTP router for the DooTask Quotes & Statements MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut projects_hook : ((String?) -> Array[DooTaskProjectLite])?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    default_company_name=config.default_company_name,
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
  let downloads = @plugin_kit.ShortLinkStore::new()
  {
    config,
    store,
    auth,
    service_tokens,
    downloads,
    user_cache: Map([]),
    auth_hook: None,
    notify_hook: None,
    badge_hook: None,
    projects_hook: None,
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
pub fn AppState::set_projects_hook(
  self : AppState,
  hook : ((String?) -> Array[DooTaskProjectLite])?,
) -> Unit {
  self.projects_hook = hook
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
  let status = if code == "QUOTE_EXPIRED" {
    410
  } else {
    @plugin_kit.api_fail_status(err)
  }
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
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/quotes/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/quotes/api/") {
    return pathname[12:].to_owned()
  }
  pathname
}

///|
fn parse_catalog_input(body : Map[String, Json]) -> CatalogItemInput {
  {
    code: json_str(body, "code", ""),
    name: json_str(body, "name", ""),
    spec: json_str(body, "spec", ""),
    category: json_str(body, "category", "software"),
    unit: json_str(body, "unit", "项"),
    unit_price: json_double(body, "unitPrice", 0.0),
    cost_price: json_double(body, "costPrice", 0.0),
    tax_rate: json_double(body, "taxRate", 6.0),
    currency: json_str(body, "currency", "CNY"),
    active: json_bool(body, "active", true),
  }
}

///|
fn parse_quote_input(body : Map[String, Json]) -> SaveQuoteInput {
  let items : Array[QuoteItemInput] = []
  match body.get("items") {
    Some(Array(arr)) =>
      for it in arr {
        if it is Object(im) {
          items.push({
            catalog_item_id: json_str(im, "catalogItemId", ""),
            code: json_str(im, "code", ""),
            name: json_str(im, "name", ""),
            spec: json_str(im, "spec", ""),
            unit: json_str(im, "unit", "项"),
            quantity: json_double(im, "quantity", 1.0),
            unit_price: json_double(im, "unitPrice", 0.0),
            cost_price: json_double(im, "costPrice", 0.0),
            discount_percent: json_double(im, "discountPercent", 0.0),
            tax_rate: json_double(im, "taxRate", 0.0),
          })
        }
      }
    _ => ()
  }
  {
    doc_type: json_str(body, "docType", "quote"),
    title: json_str(body, "title", ""),
    customer_name: json_str(body, "customerName", ""),
    customer_contact: json_str(body, "customerContact", ""),
    customer_email: json_str(body, "customerEmail", ""),
    customer_phone: json_str(body, "customerPhone", ""),
    customer_address: json_str(body, "customerAddress", ""),
    currency: json_str(body, "currency", "CNY"),
    discount_type: json_str(body, "discountType", "none"),
    discount_value: json_double(body, "discountValue", 0.0),
    issue_date: json_str(body, "issueDate", ""),
    valid_until: json_str(body, "validUntil", ""),
    billing_period: json_str(body, "billingPeriod", ""),
    company_name: json_str(body, "companyName", ""),
    bank_info: json_str(body, "bankInfo", ""),
    terms: json_str(body, "terms", ""),
    notes: json_str(body, "notes", ""),
    internal_notes: json_str(body, "internalNotes", ""),
    owner_userid: json_int(body, "ownerUserid", 0),
    owner_name: json_str(body, "ownerName", ""),
    owner_avatar: json_str(body, "ownerAvatar", ""),
    cc_userids: json_int_array(body, "ccUserIds"),
    project_id: json_int(body, "projectId", 0),
    send_now: json_bool(body, "sendNow", false),
    share_passcode: json_str(body, "sharePasscode", ""),
    share_expires_at: json_int64(body, "shareExpiresAt", 0L),
    items,
  }
}

///|
fn extract_passcode(
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body : Map[String, Json]?,
) -> String {
  match body {
    Some(m) => {
      let bp = json_str(m, "passcode", "").trim().to_owned()
      if bp != "" {
        return bp
      }
    }
    None => ()
  }
  match query.get("passcode") {
    Some(p) if p.trim().to_owned() != "" => return p.trim().to_owned()
    _ => ()
  }
  match headers.get("x-passcode") {
    Some(p) if p.trim().to_owned() != "" => p.trim().to_owned()
    _ => ""
  }
}

///|
fn parse_non_neg_int(raw : String, fallback : Int32) -> Int32 {
  let t = raw.trim().to_owned()
  if t == "" {
    return fallback
  }
  let v = @string.parse_int(t) catch { _ => return fallback }
  if v < 0 { 0 } else { v }
}

///|
fn pad2(n : Int64) -> String {
  if n < 10L { "0\{n}" } else { n.to_string() }
}

///|
fn format_ms_activity(ms : Int64, fallback_date : String) -> String {
  if ms <= 0L {
    return fallback_date
  }
  let prc_ms = ms + 8L * 3_600_000L
  let date_part = @plugin_kit.format_date_utc(prc_ms)
  let day_ms = prc_ms % 86_400_000L
  let sec_in_day = if day_ms < 0L {
    (day_ms + 86_400_000L) / 1000L
  } else {
    day_ms / 1000L
  }
  let hh = sec_in_day / 3600L
  let mm = (sec_in_day % 3600L) / 60L
  let ss = sec_in_day % 60L
  "\{date_part} \{pad2(hh)}:\{pad2(mm)}:\{pad2(ss)}"
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
fn quote_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "confirmed" => (if is_en { "Confirmed" } else { "已确认" }, "success")
    "sent" => (if is_en { "Sent" } else { "待确认" }, "warning")
    "revision_requested" =>
      (if is_en { "Revision Requested" } else { "待修订" }, "warning")
    "expired" => (if is_en { "Expired" } else { "已过期" }, "danger")
    "void" => (if is_en { "Void" } else { "已作废" }, "muted")
    _ => (if is_en { "Draft" } else { "草稿" }, "muted")
  }
}

///|
fn catalog_category_label(cat : String, is_en : Bool) -> String {
  match cat.to_lower() {
    "software" => if is_en { "Software" } else { "软件许可" }
    "service" => if is_en { "Service" } else { "实施服务" }
    "support" => if is_en { "Support" } else { "运维保障" }
    "hardware" => if is_en { "Hardware" } else { "硬件设备" }
    _ => cat
  }
}

///|
fn truncate_text(raw : String, max_chars : Int) -> String {
  let cleaned = raw
    .replace(old="\r", new=" ")
    .replace(old="\n", new=" ")
    .trim()
    .to_owned()
  if cleaned.length() <= max_chars {
    cleaned
  } else {
    cleaned[:max_chars].to_owned() + "…"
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

  // Non-API paths -> pre-compressed static SPA hosting (including /apps/quotes/q/:token)
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/quotes",
      raw_path,
      req.meth == @http.Head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)

  try {
    // 1. Public health check
    if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
      drain_body(body_reader)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["status"] = Json::string("ok")
      res["app"] = Json::string("quotes")
      res["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // 2. Public 60s one-time download short link
    if segs.length() == 3 &&
      segs[1] == "downloads" &&
      (req.meth == @http.Get || req.meth == @http.Head) {
      drain_body(body_reader)
      self.downloads.serve(
        segs[2],
        conn,
        consume=req.meth == @http.Get,
        is_head=req.meth == @http.Head,
      )
      return
    }

    // 3. Public login-free customer quote portal (/api/public/quotes/:token*)
    if segs.length() >= 4 &&
      segs[1] == "public" &&
      segs[2] == "quotes" {
      let token = segs[3]

      // GET /api/public/quotes/:token
      if segs.length() == 4 && req.meth == @http.Get {
        drain_body(body_reader)
        let q = match self.store.get_quote_by_share_token(token) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("分享链接无效或已失效")
        }
        let supplied_passcode = extract_passcode(query, req.headers, None)
        if q.share_passcode != "" &&
          !@plugin_kit.constant_time_eq_str(q.share_passcode, supplied_passcode) {
          let gate : Map[String, Json] = Map([])
          gate["requiresPasscode"] = Json::boolean(true)
          gate["invalidPasscode"] = Json::boolean(supplied_passcode != "")
          gate["quoteNo"] = Json::string(q.quote_no)
          gate["docType"] = Json::string(q.doc_type)
          gate["title"] = Json::string(q.title)
          gate["companyName"] = Json::string(q.company_name)
          gate["status"] = Json::string(q.status)
          @plugin_kit.send_json(conn, 200, Json::object(gate))
          return
        }
        self.store.record_public_view(q.id) catch { _ => () }
        let now = @plugin_kit.now_ms()
        let today = today_iso_date()
        let expired = is_quote_expired(q, now, today)
        let res : Map[String, Json] = Map([])
        res["requiresPasscode"] = Json::boolean(false)
        res["quote"] = q.to_public_json(is_expired=expired)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/public/quotes/:token/confirm
      if segs.length() == 5 &&
        segs[4] == "confirm" &&
        req.meth == @http.Post {
        let body = read_optional_json_object(body_reader, max_bytes=2 * 1024 * 1024)
        let passcode = extract_passcode(query, req.headers, Some(body))
        let confirmed_by_name = json_str(body, "confirmedByName", "")
        let confirmed_by_contact = json_str(body, "confirmedByContact", "")
        let confirmed_remark = json_str(body, "confirmedRemark", "")
        let signature_data = json_str(body, "signatureData", "")
        let signature_mode = json_str(body, "signatureMode", "stamp")
        let updated = self.store.confirm_quote_public(
          token,
          passcode,
          confirmed_by_name,
          confirmed_by_contact,
          confirmed_remark,
          signature_data,
          signature_mode,
        )
        // Notify sales owner via DooTask bot message
        let link = build_open_quote_link(
          Some(updated.id),
          "查看已确认单据",
          app_id=self.config.app_id,
        )
        let doc_label = if updated.doc_type == "statement" {
          "对账单"
        } else {
          "报价单"
        }
        let short_sha = if updated.content_sha256.length() >= 12 {
          updated.content_sha256[:12].to_owned()
        } else {
          updated.content_sha256
        }
        let msg = "**客户已在线签字确认\{doc_label}**\n\n- 单号：\{updated.quote_no} (v\{updated.version})\n- 客户：\{updated.customer_name}\n- 确认人：\{updated.confirmed_by_name}\n- 含税总额：\{currency_symbol(updated.currency)}\{fmt2(updated.grand_total)}\n- 防篡改摘要：`\{short_sha}...`\n\n\{link}"
        let notify_targets : Array[Int32] = []
        if updated.owner_userid > 0 {
          notify_targets.push(updated.owner_userid)
        }
        if updated.created_by > 0 && !notify_targets.contains(updated.created_by) {
          notify_targets.push(updated.created_by)
        }
        for uid in updated.cc_userids {
          if uid > 0 && !notify_targets.contains(uid) {
            notify_targets.push(uid)
          }
        }
        for uid in notify_targets {
          let _ = self.notify_user(uid, msg)
        }
        self.refresh_badges(extra_user_ids=notify_targets)
        let res : Map[String, Json] = Map([])
        res["quote"] = updated.to_public_json(is_expired=false)
        res["contentSha256"] = Json::string(updated.content_sha256)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/public/quotes/:token/request-revision
      if segs.length() == 5 &&
        segs[4] == "request-revision" &&
        req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let passcode = extract_passcode(query, req.headers, Some(body))
        let requester_name = json_str(body, "requesterName", "")
        let comment = json_str(body, "comment", "")
        let updated = self.store.request_revision_public(
          token,
          passcode,
          requester_name,
          comment,
        )
        let link = build_open_quote_link(
          Some(updated.id),
          "前往另存为新版本修订",
          app_id=self.config.app_id,
        )
        let msg = "**客户对报价提出修改意见**\n\n- 单号：\{updated.quote_no} (v\{updated.version})\n- 客户：\{updated.customer_name}\n- 反馈人：\{updated.revision_requested_by}\n- 修改意见：\{updated.revision_comment}\n\n\{link}"
        if updated.owner_userid > 0 {
          let _ = self.notify_user(updated.owner_userid, msg)
          self.refresh_badges(extra_user_ids=[updated.owner_userid])
        }
        let res : Map[String, Json] = Map([])
        res["quote"] = updated.to_public_json(is_expired=false)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
    }

    // 4. All remaining /api/* endpoints require Bearer token authentication
    let user = self.authenticate_request(req.headers)

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => {
          let t = v.trim().to_owned()
          if t != "" { t } else { query.get("q").unwrap_or("").trim().to_owned() }
        }
        None => query.get("q").unwrap_or("").trim().to_owned()
      }
      let limit_raw = parse_non_neg_int(query.get("limit").unwrap_or("10"), 10)
      let limit : Int = if limit_raw < 1 {
        1
      } else if limit_raw > 50 {
        50
      } else {
        limit_raw
      }
      let offset : Int = parse_non_neg_int(query.get("cursor").unwrap_or("0"), 0)
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let all_entries : Array[Json] = []
      if raw_term != "" {
        let kw = raw_term.to_lower()
        // 1. Quotes & Statements (respecting exact Store::can_user_access_quote visibility)
        let (accessible_quotes, _) = self.store.list_quotes(
          user,
          include_all_versions=false,
        )
        for q in accessible_quotes {
          let mut hay = (
            q.quote_no +
            " " +
            q.title +
            " " +
            q.customer_name +
            " " +
            q.customer_contact +
            " " +
            q.customer_email +
            " " +
            q.owner_name +
            " " +
            q.notes +
            " " +
            q.billing_period
          ).to_lower()
          for it in q.items {
            hay = hay + " " + it.code.to_lower() + " " + it.name.to_lower()
          }
          if !hay.contains(kw) {
            continue
          }
          let tags : Array[Json] = []
          let doc_lbl = if q.doc_type == "statement" {
            if is_en { "Statement" } else { "对账单" }
          } else {
            if is_en { "Quote" } else { "报价单" }
          }
          tags.push(make_search_tag(doc_lbl, "info"))
          let (st_lbl, st_tone) = quote_status_tag(q.status, is_en)
          tags.push(make_search_tag(st_lbl, st_tone))
          if tags.length() < 3 {
            tags.push(make_search_tag("v\{q.version}", "muted"))
          }

          let desc_parts : Array[String] = []
          if q.quote_no != "" {
            desc_parts.push(q.quote_no)
          }
          if q.customer_name != "" {
            desc_parts.push(q.customer_name)
          }
          desc_parts.push("\{currency_symbol(q.currency)}\{fmt2(q.grand_total)}")
          if q.notes != "" {
            desc_parts.push(truncate_text(q.notes, 50))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["quote_id"] = Json::string(q.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(q.id)
          entry["title"] = Json::string(q.title)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(
            format_ms_activity(q.updated_at, q.issue_date),
          )
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }

        // 2. Active Catalog Products (accessible to all authenticated users)
        let catalog_hits = self.store.list_catalog(
          keyword=raw_term,
          active_only=true,
        )
        for item in catalog_hits {
          let tags : Array[Json] = []
          tags.push(
            make_search_tag(if is_en { "Catalog" } else { "产品目录" }, "info"),
          )
          let cat_lbl = catalog_category_label(item.category, is_en)
          if cat_lbl != "" && tags.length() < 3 {
            tags.push(make_search_tag(cat_lbl, "muted"))
          }
          let desc_parts : Array[String] = [
            item.code,
            "\{currency_symbol(item.currency)}\{fmt2(item.unit_price)}/\{item.unit}",
          ]
          if item.spec != "" {
            desc_parts.push(truncate_text(item.spec, 60))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("catalog")
          open_query["catalog_id"] = Json::string(item.id)
          open_query["q"] = Json::string(item.code)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(item.id)
          entry["title"] = Json::string(item.name)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(
            format_ms_activity(item.updated_at, ""),
          )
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
        Json::string("")
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let settings = self.store.get_company_settings(
        fallback_company=self.config.default_company_name,
      )
      let badge_count = self.store.count_user_badge(user.userid, user.is_admin)
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["isAdmin"] = Json::boolean(user.is_admin)
      res["settings"] = settings.to_json()
      res["badgeCount"] = Json::number(badge_count.to_double())
      res["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/catalog
    if segs.length() == 2 && segs[1] == "catalog" && req.meth == @http.Get {
      drain_body(body_reader)
      let category = query.get("category").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let active_only = query.get("activeOnly").unwrap_or("") == "true"
      let items = self.store.list_catalog(category~, keyword~, active_only~)
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(fn(it) { it.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/catalog
    if segs.length() == 2 && segs[1] == "catalog" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let input = parse_catalog_input(body)
      let id = "cat-" + @plugin_kit.random_hex(8)
      let created = self.store.create_catalog_item(id, input, user.userid)
      let res : Map[String, Json] = Map([])
      res["item"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/catalog/import (bulk upsert from .xlsx)
    if segs.length() == 3 &&
      segs[1] == "catalog" &&
      segs[2] == "import" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=8 * 1024 * 1024)
      let mut imported : Int32 = 0
      match body.get("items") {
        Some(Array(arr)) =>
          for it in arr {
            if it is Object(im) {
              let inp = parse_catalog_input(im)
              if inp.code.trim().to_owned() != "" &&
                inp.name.trim().to_owned() != "" {
                let id = "cat-" + @plugin_kit.random_hex(8)
                self.store.upsert_catalog_by_code(id, inp, user.userid)
                imported += 1
              }
            }
          }
        _ => raise @plugin_kit.BadRequest("INVALID_IMPORT", "请提供 items 数组")
      }
      let res : Map[String, Json] = Map([])
      res["imported"] = Json::number(imported.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT /api/catalog/:id
    if segs.length() == 3 && segs[1] == "catalog" && req.meth == @http.Put {
      let body = read_optional_json_object(body_reader)
      let input = parse_catalog_input(body)
      let updated = self.store.update_catalog_item(segs[2], input)
      let res : Map[String, Json] = Map([])
      res["item"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/catalog/:id
    if segs.length() == 3 && segs[1] == "catalog" && req.meth == @http.Delete {
      drain_body(body_reader)
      let deleted = self.store.delete_catalog_item(segs[2])
      if !deleted {
        raise @plugin_kit.NotFound("产品条目不存在")
      }
      let res : Map[String, Json] = Map([])
      res["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/quotes
    if segs.length() == 2 && segs[1] == "quotes" && req.meth == @http.Get {
      drain_body(body_reader)
      let doc_type = query.get("docType").unwrap_or("all")
      let status = query.get("status").unwrap_or("all")
      let currency = query.get("currency").unwrap_or("all")
      let scope = query.get("scope").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let include_all = query.get("includeAllVersions").unwrap_or("") == "true"
      let (items, kpi) = self.store.list_quotes(
        user,
        doc_type~,
        status~,
        currency~,
        scope~,
        keyword~,
        include_all_versions=include_all,
      )
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(fn(q) { q.to_internal_json() }))
      res["kpi"] = kpi.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/quotes
    if segs.length() == 2 && segs[1] == "quotes" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let input = parse_quote_input(body)
      let settings = self.store.get_company_settings(
        fallback_company=self.config.default_company_name,
      )
      let id = "qt-" + @plugin_kit.random_hex(10)
      let group_id = "grp-" + @plugin_kit.random_hex(8)
      let share_token = if input.send_now {
        @plugin_kit.generate_token(bytes=16)
      } else {
        ""
      }
      let created = self.store.create_quote(
        id,
        group_id,
        share_token,
        input,
        user,
        settings,
      )
      self.refresh_badges(extra_user_ids=[created.owner_userid, user.userid])
      let res : Map[String, Json] = Map([])
      res["quote"] = created.to_internal_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET /api/quotes/:id
    if segs.length() == 3 && segs[1] == "quotes" && req.meth == @http.Get {
      drain_body(body_reader)
      let q = match self.store.get_quote(segs[2]) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("报价单不存在")
      }
      if !Store::can_user_access_quote(user, q) {
        raise @plugin_kit.Forbidden("无权查看该报价单")
      }
      let res : Map[String, Json] = Map([])
      res["quote"] = q.to_internal_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT /api/quotes/:id (confirmed quote -> HTTP 409 QUOTE_LOCKED)
    if segs.length() == 3 && segs[1] == "quotes" && req.meth == @http.Put {
      let body = read_optional_json_object(body_reader)
      let input = parse_quote_input(body)
      let updated = self.store.update_quote(segs[2], input, user)
      let res : Map[String, Json] = Map([])
      res["quote"] = updated.to_internal_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/quotes/:id (confirmed quote -> HTTP 409 QUOTE_LOCKED)
    if segs.length() == 3 && segs[1] == "quotes" && req.meth == @http.Delete {
      drain_body(body_reader)
      self.store.delete_quote(segs[2], user)
      self.refresh_badges(extra_user_ids=[user.userid])
      let res : Map[String, Json] = Map([])
      res["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/quotes/:id/send
    if segs.length() == 4 &&
      segs[1] == "quotes" &&
      segs[3] == "send" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let passcode = match body.get("sharePasscode") {
        Some(String(s)) => Some(s)
        _ => None
      }
      let expires_at = match body.get("shareExpiresAt") {
        Some(Number(n, ..)) => Some(n.to_int64())
        _ => None
      }
      let new_token = @plugin_kit.generate_token(bytes=16)
      let updated = self.store.send_quote(
        segs[2],
        new_token,
        passcode,
        expires_at,
        user,
      )
      // Optional internal DooTask notification to selected users/dialogs
      let notify_users = json_int_array(body, "notifyUserIds")
      let notify_dialogs = json_int_array(body, "notifyDialogIds")
      if notify_users.length() > 0 || notify_dialogs.length() > 0 {
        let link = build_open_quote_link(
          Some(updated.id),
          "查看报价单详情",
          app_id=self.config.app_id,
        )
        let msg = "**\{user.nickname} 分享了报价单**\n\n- 单号：\{updated.quote_no} (v\{updated.version})\n- 标题：\{updated.title}\n- 客户：\{updated.customer_name}\n- 含税总额：\{currency_symbol(updated.currency)}\{fmt2(updated.grand_total)}\n\n\{link}"
        for uid in notify_users {
          let _ = self.notify_user(uid, msg, operator_token=Some(user.token))
        }
        for did in notify_dialogs {
          let _ = self.send_dialog_message(user.token, did, msg)
        }
      }
      self.refresh_badges(extra_user_ids=[updated.owner_userid, user.userid])
      let res : Map[String, Json] = Map([])
      res["quote"] = updated.to_internal_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/quotes/:id/share-settings
    if segs.length() == 4 &&
      segs[1] == "quotes" &&
      segs[3] == "share-settings" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let passcode = json_str(body, "sharePasscode", "")
      let expires_at = json_int64(body, "shareExpiresAt", 0L)
      let regen = json_bool(body, "regenerateToken", false)
      let new_tok = if regen {
        Some(@plugin_kit.generate_token(bytes=16))
      } else {
        None
      }
      let updated = self.store.update_share_settings(
        segs[2],
        passcode,
        expires_at,
        new_tok,
        user,
      )
      let res : Map[String, Json] = Map([])
      res["quote"] = updated.to_internal_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/quotes/:id/revise (clone into v+1 draft)
    if segs.length() == 4 &&
      segs[1] == "quotes" &&
      segs[3] == "revise" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let new_id = "qt-" + @plugin_kit.random_hex(10)
      let revised = self.store.revise_quote(segs[2], new_id, user)
      let res : Map[String, Json] = Map([])
      res["quote"] = revised.to_internal_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/quotes/:id/void (confirmed quote -> HTTP 409 QUOTE_LOCKED)
    if segs.length() == 4 &&
      segs[1] == "quotes" &&
      segs[3] == "void" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let reason = json_str(body, "reason", "")
      let updated = self.store.void_quote(segs[2], reason, user)
      self.refresh_badges(extra_user_ids=[updated.owner_userid, user.userid])
      let res : Map[String, Json] = Map([])
      res["quote"] = updated.to_internal_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/settings
    if segs.length() == 2 && segs[1] == "settings" && req.meth == @http.Get {
      drain_body(body_reader)
      let settings = self.store.get_company_settings(
        fallback_company=self.config.default_company_name,
      )
      let res : Map[String, Json] = Map([])
      res["settings"] = settings.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PUT /api/settings
    if segs.length() == 2 && segs[1] == "settings" && req.meth == @http.Put {
      let body = read_optional_json_object(body_reader)
      let saved = self.store.save_company_settings({
        company_name: json_str(
          body,
          "companyName",
          self.config.default_company_name,
        ),
        bank_info: json_str(body, "bankInfo", ""),
        default_terms: json_str(body, "defaultTerms", ""),
        default_currency: json_str(body, "defaultCurrency", "CNY"),
        default_tax_rate: json_double(body, "defaultTaxRate", 6.0),
      })
      let res : Map[String, Json] = Map([])
      res["settings"] = saved.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/projects
    if segs.length() == 2 && segs[1] == "projects" && req.meth == @http.Get {
      drain_body(body_reader)
      let projects = self.list_dootask_projects(Some(user.token))
      let res : Map[String, Json] = Map([])
      res["projects"] = Json::array(projects.map(fn(p) { p.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports (60s one-time download short link for .xlsx)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=16 * 1024 * 1024)
      let filename = @plugin_kit.sanitize_filename(
        json_str(body, "filename", "quotes-export.xlsx"),
        fallback="quotes-export.xlsx",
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
      let res : Map[String, Json] = Map([])
      res["token"] = Json::string(token)
      res["url"] = Json::string("/apps/quotes/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["expiresInSec"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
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
    e => println("[quotes] server stopped: \{e}")
  }
}
