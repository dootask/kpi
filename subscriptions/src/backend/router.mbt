///|
/// Shared application state and HTTP router for the Subscriptions MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_user_hook : ((Int32, String) -> Bool)?
  mut notify_group_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : ((String?) -> Array[DepartmentLite])?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    skip_seed=config.skip_seed,
    default_alert_dialog_id=config.default_alert_dialog_id,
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
    notify_user_hook: None,
    notify_group_hook: None,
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
pub fn AppState::set_notify_group_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_group_hook = hook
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
  if pathname == "/apps/subscriptions/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/subscriptions/api/") {
    return pathname[19:].to_owned()
  }
  pathname
}

///|
fn is_image_upload(ext : String, mime : String) -> Bool {
  match ext.to_lower() {
    ".jpg" | ".jpeg" | ".png" | ".webp" => true
    _ =>
      match mime {
        "image/jpeg" | "image/png" | "image/webp" => true
        _ => false
      }
  }
}

///|
fn can_manage_subscription(user : AuthUser, sub : Subscription) -> Bool {
  if user.is_admin {
    return true
  }
  sub.owner_id == 0 || sub.owner_id == user.userid || sub.created_by == user.userid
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
fn make_search_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
fn truncate_snippet(raw : String, max_chars : Int) -> String {
  let cleaned = raw
    .replace(old="\r", new=" ")
    .replace(old="\n", new=" ")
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
fn subscription_category_label(cat : String, is_en : Bool) -> String {
  if !is_en {
    return category_label_zh(cat)
  }
  match cat {
    "domain" => "Domain"
    "ssl" => "SSL Certificate"
    "cloud" => "Cloud Server"
    "saas" => "SaaS"
    "ai_api" => "AI / API"
    "broadband_rent" => "Broadband & Rent"
    _ => "Other"
  }
}

///|
fn subscription_cycle_label(
  cycle : String,
  custom_days : Int32,
  is_en : Bool,
) -> String {
  match cycle {
    "monthly" => if is_en { "Monthly" } else { "月付" }
    "quarterly" => if is_en { "Quarterly" } else { "季付" }
    "semiannual" => if is_en { "Semiannual" } else { "半年付" }
    "annual" => if is_en { "Annual" } else { "年付" }
    "custom" =>
      if is_en {
        "Every \{custom_days}d"
      } else {
        "每 \{custom_days} 天"
      }
    _ => cycle
  }
}

///|
fn subscription_status_tag(sub : Subscription, is_en : Bool) -> (String, String) {
  match sub.status {
    "paused" => (if is_en { "Paused" } else { "已暂停" }, "muted")
    "archived" => (if is_en { "Archived" } else { "已归档" }, "muted")
    _ =>
      if sub.is_overdue {
        (if is_en { "Overdue" } else { "已逾期" }, "danger")
      } else if sub.effective_status == "expiring" {
        (if is_en { "Expiring Soon" } else { "即将到期" }, "warning")
      } else {
        (if is_en { "Active" } else { "生效中" }, "success")
      }
  }
}

///|
fn parse_allocations_from_json(body : Map[String, Json]) -> Array[CostAllocation] {
  let out : Array[CostAllocation] = []
  match body.get("allocations") {
    Some(Array(arr)) =>
      for item in arr {
        if item is Object(m) {
          let dept = json_str(m, "department", "").trim().to_owned()
          let pct = json_double(m, "percent", 0.0)
          if dept != "" && pct > 0.0 {
            out.push({ department: dept, percent: pct })
          }
        }
      }
    _ => ()
  }
  out
}

///|
fn parse_save_subscription_input(
  body : Map[String, Json],
  user : AuthUser,
) -> SaveSubscriptionInput {
  let currency = normalize_currency(json_str(body, "currency", "CNY"))
  let rate_raw = json_double(body, "exchangeRate", 0.0)
  let exchange_rate = if rate_raw > 0.0 {
    rate_raw
  } else {
    default_exchange_rate(currency)
  }
  let owner_id_raw = json_int(body, "ownerId", 0)
  let owner_name_raw = json_str(body, "ownerName", "").trim().to_owned()
  let owner_avatar_raw = json_str(body, "ownerAvatar", "").trim().to_owned()
  let (owner_id, owner_name, owner_avatar) = if owner_id_raw > 0 {
    (
      owner_id_raw,
      if owner_name_raw == "" { "用户#\{owner_id_raw}" } else { owner_name_raw },
      owner_avatar_raw,
    )
  } else if owner_name_raw != "" {
    (0, owner_name_raw, owner_avatar_raw)
  } else {
    (user.userid, user.nickname, user.avatar)
  }
  {
    name: json_str(body, "name", ""),
    vendor: json_str(body, "vendor", ""),
    category: json_str(body, "category", "other"),
    department: json_str(body, "department", ""),
    billing_cycle: json_str(body, "billingCycle", "monthly"),
    custom_cycle_days: json_int(body, "customCycleDays", 30),
    amount: json_double(body, "amount", 0.0),
    currency,
    exchange_rate,
    auto_renew: json_bool(body, "autoRenew", false),
    start_date: json_str(body, "startDate", today_iso_date()),
    next_billing_date: json_str(body, "nextBillingDate", ""),
    owner_id,
    owner_name,
    owner_avatar,
    notify_dialog_id: json_int(body, "notifyDialogId", 0),
    notify_dialog_name: json_str(body, "notifyDialogName", ""),
    account_info: json_str(body, "accountInfo", ""),
    notes: json_str(body, "notes", ""),
    seat_managed: json_bool(body, "seatManaged", false),
    seat_total: json_int(body, "seatTotal", 0),
    seat_unit_price: json_double(body, "seatUnitPrice", 0.0),
    allocations: parse_allocations_from_json(body),
  }
}

///|
fn parse_save_seat_input(body : Map[String, Json]) -> SaveSeatInput {
  {
    userid: json_int(body, "userid", 0),
    user_name: json_str(body, "userName", ""),
    user_avatar: json_str(body, "userAvatar", ""),
    account_email: json_str(body, "accountEmail", ""),
    assigned_date: json_str(body, "assignedDate", today_iso_date()),
    last_active_date: json_str(body, "lastActiveDate", ""),
    status: json_str(body, "status", "active"),
    note: json_str(body, "note", ""),
  }
}

///|
fn parse_record_renewal_input(body : Map[String, Json]) -> RecordRenewalInput {
  let attachment_ids : Array[String] = []
  match body.get("attachmentIds") {
    Some(Array(arr)) =>
      for v in arr {
        if v is String(s) && s.trim().to_owned() != "" {
          attachment_ids.push(s.trim().to_owned())
        }
      }
    _ => ()
  }
  {
    paid_date: json_str(body, "paidDate", today_iso_date()),
    amount: json_double(body, "amount", 0.0),
    currency: json_str(body, "currency", ""),
    exchange_rate: json_double(body, "exchangeRate", 0.0),
    next_billing_date: json_str(body, "nextBillingDate", ""),
    invoice_no: json_str(body, "invoiceNo", ""),
    note: json_str(body, "note", ""),
    attachment_ids,
  }
}

///|
fn filter_subscriptions(
  items : Array[Subscription],
  status_filter : String,
  category_filter : String,
  department_filter : String,
  cycle_filter : String,
  auto_renew_filter : String,
  keyword : String,
) -> Array[Subscription] {
  let st = status_filter.trim().to_owned().to_lower()
  let cat = category_filter.trim().to_owned().to_lower()
  let dept = department_filter.trim().to_owned()
  let cyc = cycle_filter.trim().to_owned().to_lower()
  let ar = auto_renew_filter.trim().to_owned().to_lower()
  let kw = keyword.trim().to_owned().to_lower()

  let out : Array[Subscription] = []
  for s in items {
    if st != "" && st != "all" {
      if st == "expiring" {
        if s.effective_status != "expiring" {
          continue
        }
      } else if st == "active" {
        if s.status != "active" {
          continue
        }
      } else if st == "zombie" {
        if !s.is_zombie_risk {
          continue
        }
      } else if s.status != st {
        continue
      }
    }
    if cat != "" && cat != "all" && s.category != cat {
      continue
    }
    if dept != "" && dept != "all" {
      let mut matched = s.department == dept
      if !matched {
        for a in s.allocations {
          if a.department == dept {
            matched = true
            break
          }
        }
      }
      if !matched {
        continue
      }
    }
    if cyc != "" && cyc != "all" && s.billing_cycle != cyc {
      continue
    }
    if ar == "true" && !s.auto_renew {
      continue
    }
    if ar == "false" && s.auto_renew {
      continue
    }
    if kw != "" {
      let haystack = "\{s.sub_no} \{s.name} \{s.vendor} \{s.department} \{s.owner_name} \{s.account_info} \{s.notes}".to_lower()
      if !haystack.contains(kw) {
        continue
      }
    }
    out.push(s)
  }
  out
}

///|
fn collect_distinct_departments(items : Array[Subscription]) -> Array[String] {
  let out : Array[String] = []
  for s in items {
    let d = s.department.trim().to_owned()
    if d != "" && !out.contains(d) {
      out.push(d)
    }
    for a in s.allocations {
      let ad = a.department.trim().to_owned()
      if ad != "" && !out.contains(ad) {
        out.push(ad)
      }
    }
  }
  out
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

  if req.meth is @http.RequestMethod::Options {
    drain_body(body_reader)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Allow")] = "GET, POST, PUT, DELETE, OPTIONS"
    @plugin_kit.send_bytes(conn, 204, Default::default(), extra_headers=hdrs)
    return
  }

  // Public health check
  if api_path == "/api/health" &&
    (req.meth is @http.RequestMethod::Get || req.meth is @http.RequestMethod::Head) {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("subscriptions")
    obj["version"] = Json::string(self.config.version)
    obj["today"] = Json::string(today_iso_date())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Public 60s one-time download short link
  if api_path.has_prefix("/api/downloads/") &&
    (req.meth is @http.RequestMethod::Get || req.meth is @http.RequestMethod::Head) {
    drain_body(body_reader)
    let token = api_path[15:].to_owned()
    let is_head = req.meth is @http.RequestMethod::Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // Non-API routes -> static SPA
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    let is_head = req.meth is @http.RequestMethod::Head
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/subscriptions",
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  // Authenticated API routes
  let result : Result[Unit, @plugin_kit.ApiFail] = try {
    let user = self.authenticate_request(req.headers)
    self.dispatch_api(req, api_path, query, body_reader, conn, user)
    Ok(())
  } catch {
    e => Err(@plugin_kit.to_api_fail(e))
  }
  match result {
    Ok(_) => ()
    Err(api_err) => {
      drain_body(body_reader)
      send_err(conn, api_err)
    }
  }
}

///|
async fn AppState::dispatch_api(
  self : AppState,
  req : @http.Request,
  api_path : String,
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  user : AuthUser,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(api_path)
  // segs[0] == "api"
  if segs.length() < 2 {
    raise @plugin_kit.NotFound("接口不存在")
  }

  match (req.meth, segs.length(), segs[1]) {
    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
    (@http.RequestMethod::Get, 2, "unified-search") => {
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
        let today = today_iso_date()
        let subs = self.store.list_all_subscriptions(today~)
        let renewals = self.store.list_all_renewals()
        let seats_by_sub = self.store.list_all_seats_grouped()
        let budgets = self.store.list_department_budgets()
        let settings = self.store.get_alert_settings()

        let sub_by_id : Map[String, Subscription] = Map([])
        for s in subs {
          sub_by_id[s.id] = s
        }

        // 1. Subscriptions (core recurring billing ledger)
        for s in subs {
          let alloc_buf = StringBuilder()
          for a in s.allocations {
            alloc_buf.write_char(' ')
            alloc_buf.write_string(a.department)
          }
          let hay = (
            s.sub_no +
            " " +
            s.name +
            " " +
            s.vendor +
            " " +
            s.category +
            " " +
            category_label_zh(s.category) +
            " " +
            subscription_category_label(s.category, true) +
            " " +
            s.department +
            alloc_buf.to_string() +
            " " +
            s.owner_name +
            " " +
            s.account_info +
            " " +
            s.notes +
            " " +
            s.notify_dialog_name
          ).to_lower()
          if hay.contains(kw) {
            let tags : Array[Json] = []
            let (st_lbl, st_tone) = subscription_status_tag(s, is_en)
            tags.push(make_search_tag(st_lbl, st_tone))
            let cat_lbl = subscription_category_label(s.category, is_en)
            if cat_lbl != "" && tags.length() < 3 {
              tags.push(make_search_tag(cat_lbl, "info"))
            }
            if tags.length() < 3 {
              if s.is_zombie_risk {
                tags.push(
                  make_search_tag(
                    if is_en { "Auto-Renew Risk" } else { "自动续费预警" },
                    "danger",
                  ),
                )
              } else if s.auto_renew {
                tags.push(
                  make_search_tag(
                    if is_en { "Auto-Renew" } else { "自动续费" },
                    "warning",
                  ),
                )
              } else if s.department != "" {
                tags.push(make_search_tag(s.department, "muted"))
              }
            }

            let desc_parts : Array[String] = []
            if s.sub_no != "" {
              desc_parts.push(s.sub_no)
            }
            if s.vendor != "" {
              desc_parts.push(s.vendor)
            }
            if s.department != "" {
              desc_parts.push(s.department)
            }
            if s.amount > 0.0 {
              let cyc = subscription_cycle_label(
                s.billing_cycle,
                s.custom_cycle_days,
                is_en,
              )
              desc_parts.push(
                "\{format_money(s.amount, currency=s.currency)} / \{cyc}",
              )
            }
            if s.notes != "" {
              desc_parts.push(truncate_snippet(s.notes, 60))
            }
            let desc = desc_parts.join(" · ")

            let open_query : Map[String, Json] = Map([])
            open_query["subscriptionId"] = Json::string(s.id)
            let open_obj : Map[String, Json] = Map([])
            open_obj["key"] = Json::string("home")
            open_obj["query"] = Json::object(open_query)

            let entry : Map[String, Json] = Map([])
            entry["id"] = Json::string("sub:\{s.id}")
            entry["title"] = Json::string(s.name)
            entry["desc"] = Json::string(desc)
            entry["activity"] = Json::string(s.updated_at)
            entry["icon"] = Json::string("")
            entry["tags"] = Json::array(tags)
            entry["open"] = Json::object(open_obj)
            all_entries.push(Json::object(entry))
          }
        }

        // 2. Renewal billing records
        for r in renewals {
          let sub = match sub_by_id.get(r.subscription_id) {
            Some(s) => s
            None => continue
          }
          let ren_hay = (
            r.invoice_no +
            " " +
            r.note +
            " " +
            r.paid_date +
            " " +
            r.recorded_by_name
          ).to_lower()
          if ren_hay.contains(kw) {
            let tags : Array[Json] = []
            tags.push(
              make_search_tag(
                if is_en { "Renewal" } else { "续费账单" },
                "info",
              ),
            )
            if r.invoice_no != "" && tags.length() < 3 {
              tags.push(make_search_tag(r.invoice_no, "muted"))
            }
            if r.paid_date != "" && tags.length() < 3 {
              tags.push(make_search_tag(r.paid_date, "success"))
            }

            let title = if r.invoice_no != "" {
              "\{r.invoice_no} · \{sub.name}"
            } else {
              "\{r.paid_date} · \{sub.name}"
            }
            let desc_parts : Array[String] = []
            if sub.sub_no != "" {
              desc_parts.push(sub.sub_no)
            }
            if sub.vendor != "" {
              desc_parts.push(sub.vendor)
            }
            if r.amount > 0.0 {
              desc_parts.push(format_money(r.amount, currency=r.currency))
            }
            if r.paid_date != "" {
              desc_parts.push(r.paid_date)
            }
            if r.note != "" {
              desc_parts.push(truncate_snippet(r.note, 60))
            }
            let desc = desc_parts.join(" · ")

            let open_query : Map[String, Json] = Map([])
            open_query["subscriptionId"] = Json::string(r.subscription_id)
            let open_obj : Map[String, Json] = Map([])
            open_obj["key"] = Json::string("home")
            open_obj["query"] = Json::object(open_query)

            let entry : Map[String, Json] = Map([])
            entry["id"] = Json::string("renewal:\{r.id}")
            entry["title"] = Json::string(title)
            entry["desc"] = Json::string(desc)
            entry["activity"] = Json::string(
              if r.created_at != "" { r.created_at } else { r.paid_date },
            )
            entry["icon"] = Json::string("")
            entry["tags"] = Json::array(tags)
            entry["open"] = Json::object(open_obj)
            all_entries.push(Json::object(entry))
          }
        }

        // 3. Software seats assignments
        for s in subs {
          match seats_by_sub.get(s.id) {
            Some(seats) =>
              for seat in seats {
                let seat_hay = (
                  seat.user_name +
                  " " +
                  seat.account_email +
                  " " +
                  seat.note
                ).to_lower()
                if seat_hay.contains(kw) {
                  let tags : Array[Json] = []
                  tags.push(
                    make_search_tag(
                      if is_en { "Seat" } else { "软件席位" },
                      "info",
                    ),
                  )
                  let (ss_lbl, ss_tone) = match seat.status {
                    "idle" =>
                      (if is_en { "Idle" } else { "闲置待回收" }, "warning")
                    "reclaimed" =>
                      (if is_en { "Reclaimed" } else { "已回收" }, "muted")
                    _ =>
                      (if is_en { "Active" } else { "使用中" }, "success")
                  }
                  tags.push(make_search_tag(ss_lbl, ss_tone))
                  if s.department != "" && tags.length() < 3 {
                    tags.push(make_search_tag(s.department, "muted"))
                  }

                  let who = if seat.user_name != "" {
                    seat.user_name
                  } else {
                    seat.account_email
                  }
                  let desc_parts : Array[String] = []
                  if seat.account_email != "" {
                    desc_parts.push(seat.account_email)
                  }
                  if s.vendor != "" {
                    desc_parts.push(s.vendor)
                  }
                  if s.department != "" {
                    desc_parts.push(s.department)
                  }
                  if seat.note != "" {
                    desc_parts.push(truncate_snippet(seat.note, 60))
                  }
                  let desc = desc_parts.join(" · ")

                  let open_query : Map[String, Json] = Map([])
                  open_query["subscriptionId"] = Json::string(s.id)
                  let open_obj : Map[String, Json] = Map([])
                  open_obj["key"] = Json::string("home")
                  open_obj["query"] = Json::object(open_query)

                  let entry : Map[String, Json] = Map([])
                  entry["id"] = Json::string("seat:\{seat.id}")
                  entry["title"] = Json::string("\{who} · \{s.name}")
                  entry["desc"] = Json::string(desc)
                  entry["activity"] = Json::string(seat.updated_at)
                  entry["icon"] = Json::string("")
                  entry["tags"] = Json::array(tags)
                  entry["open"] = Json::object(open_obj)
                  all_entries.push(Json::object(entry))
                }
              }
            None => ()
          }
        }

        // 4. Department annual budgets
        if !budgets.is_empty() {
          let summary = compute_dashboard_summary(
            subs,
            zombie_warning_days=settings.zombie_warning_days,
            budgets~,
          )
          let budget_status_by_dept : Map[String, DepartmentBudgetStatus] = Map(
            [],
          )
          for bs in summary.department_budgets {
            budget_status_by_dept[bs.department] = bs
          }
          for b in budgets {
            let b_hay = (
              b.department + " " + b.note + " 预算 budget"
            ).to_lower()
            if b_hay.contains(kw) {
              let bs_opt = budget_status_by_dept.get(b.department)
              let tags : Array[Json] = []
              tags.push(
                make_search_tag(
                  if is_en { "Dept Budget" } else { "部门预算" },
                  "info",
                ),
              )
              let (bs_lbl, bs_tone) = match bs_opt {
                Some(bs) if bs.status == "over_budget" =>
                  (if is_en { "Over Budget" } else { "已超支" }, "danger")
                Some(bs) if bs.status == "warning" =>
                  (if is_en { "Near Limit" } else { "接近上限" }, "warning")
                _ => (if is_en { "Healthy" } else { "预算健康" }, "success")
              }
              tags.push(make_search_tag(bs_lbl, bs_tone))
              if b.annual_limit_cny > 0.0 && tags.length() < 3 {
                tags.push(
                  make_search_tag(
                    format_money(b.annual_limit_cny, currency="CNY"),
                    "muted",
                  ),
                )
              }

              let desc_parts : Array[String] = []
              if is_en {
                desc_parts.push(
                  "Limit \{format_money(b.annual_limit_cny, currency="CNY")}",
                )
              } else {
                desc_parts.push(
                  "年度上限 \{format_money(b.annual_limit_cny, currency="CNY")}",
                )
              }
              if bs_opt is Some(bs) {
                if is_en {
                  desc_parts.push(
                    "Annual \{format_money(bs.annual_spend_cny, currency="CNY")} (\{bs.usage_percent}%)",
                  )
                } else {
                  desc_parts.push(
                    "年化已用 \{format_money(bs.annual_spend_cny, currency="CNY")} (\{bs.usage_percent}%)",
                  )
                }
              }
              if b.note != "" {
                desc_parts.push(truncate_snippet(b.note, 60))
              }
              let desc = desc_parts.join(" · ")

              let open_query : Map[String, Json] = Map([])
              open_query["tab"] = Json::string("dashboard")
              let open_obj : Map[String, Json] = Map([])
              open_obj["key"] = Json::string("home")
              open_obj["query"] = Json::object(open_query)

              let entry : Map[String, Json] = Map([])
              entry["id"] = Json::string("budget:\{b.department}")
              entry["title"] = Json::string(
                if is_en {
                  "\{b.department} Annual Budget"
                } else {
                  "\{b.department} 年度预算"
                },
              )
              entry["desc"] = Json::string(desc)
              entry["activity"] = Json::string(b.updated_at)
              entry["icon"] = Json::string("")
              entry["tags"] = Json::array(tags)
              entry["open"] = Json::object(open_obj)
              all_entries.push(Json::object(entry))
            }
          }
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

      let out : Map[String, Json] = Map([])
      out["entries"] = Json::array(entries)
      out["isPaginated"] = Json::boolean(has_more)
      out["cursor"] = if has_more {
        Json::string((offset + limit).to_string())
      } else {
        Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // GET /api/me
    (@http.RequestMethod::Get, 2, "me") => {
      drain_body(body_reader)
      let expiring_badge = self.store.count_user_expiring_badge(
        user.userid,
        user.is_admin,
      )
      let settings = self.store.get_alert_settings()
      let user_obj : Map[String, Json] = Map([])
      user_obj["userid"] = Json::number(user.userid.to_double())
      user_obj["nickname"] = Json::string(user.nickname)
      user_obj["email"] = Json::string(user.email)
      user_obj["avatar"] = Json::string(user.avatar)
      let out : Map[String, Json] = Map([])
      out["user"] = Json::object(user_obj)
      out["isAdmin"] = Json::boolean(user.is_admin)
      out["expiringBadgeCount"] = Json::number(expiring_badge.to_double())
      out["zombieWarningDays"] = Json::number(
        settings.zombie_warning_days.to_double(),
      )
      out["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // GET /api/dashboard
    (@http.RequestMethod::Get, 2, "dashboard") => {
      drain_body(body_reader)
      let today = today_iso_date()
      let all = self.store.list_all_subscriptions(today~)
      let settings = self.store.get_alert_settings()
      let budgets = self.store.list_department_budgets()
      let price_histories = self.store.list_all_price_history_grouped()
      let summary = compute_dashboard_summary(
        all,
        zombie_warning_days=settings.zombie_warning_days,
        budgets~,
        price_histories~,
      )
      @plugin_kit.send_json(conn, 200, summary.to_json())
    }

    // GET /api/subscriptions
    (@http.RequestMethod::Get, 2, "subscriptions") => {
      drain_body(body_reader)
      let today = today_iso_date()
      let all = self.store.list_all_subscriptions(today~)
      let settings = self.store.get_alert_settings()
      let budgets = self.store.list_department_budgets()
      let price_histories = self.store.list_all_price_history_grouped()
      let summary = compute_dashboard_summary(
        all,
        zombie_warning_days=settings.zombie_warning_days,
        budgets~,
        price_histories~,
      )
      let filtered = filter_subscriptions(
        all,
        query.get("status").unwrap_or("all"),
        query.get("category").unwrap_or("all"),
        query.get("department").unwrap_or("all"),
        query.get("cycle").unwrap_or("all"),
        query.get("autoRenew").unwrap_or("all"),
        query.get("keyword").unwrap_or(""),
      )
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(filtered.map(s => s.to_json()))
      out["kpi"] = summary.kpi.to_json()
      out["departments"] = Json::array(
        collect_distinct_departments(all).map(d => Json::string(d)),
      )
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // POST /api/subscriptions
    (@http.RequestMethod::Post, 2, "subscriptions") => {
      let body = read_optional_json_object(body_reader)
      let input = parse_save_subscription_input(body, user)
      let id = "sub-\{@plugin_kit.random_hex(6)}"
      let created = self.store.create_subscription(id, input, user.userid)
      self.refresh_all_user_badges(extra_user_ids=[user.userid, created.owner_id])
      let out : Map[String, Json] = Map([])
      out["subscription"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(out))
    }

    // POST /api/subscriptions/import
    (@http.RequestMethod::Post, 3, "subscriptions") if segs[2] == "import" => {
      let body = read_optional_json_object(
        body_reader,
        max_bytes=8 * 1024 * 1024,
      )
      let skip_duplicates = json_bool(body, "skipDuplicates", true)
      let inputs : Array[SaveSubscriptionInput] = []
      match body.get("items") {
        Some(Array(arr)) =>
          for item in arr {
            if item is Object(m) {
              inputs.push(parse_save_subscription_input(m, user))
            }
          }
        _ =>
          raise @plugin_kit.BadRequest(
            "ITEMS_REQUIRED",
            "请提供需要批量导入的订阅数据列表",
          )
      }
      if inputs.is_empty() {
        raise @plugin_kit.BadRequest(
          "EMPTY_IMPORT",
          "导入列表为空，请检查模板数据",
        )
      }
      if inputs.length() > 500 {
        raise @plugin_kit.BadRequest(
          "IMPORT_LIMIT_EXCEEDED",
          "单次最多导入 500 条订阅记录，请分批提交",
        )
      }
      let result = self.store.import_subscriptions(
        inputs,
        user.userid,
        skip_duplicates~,
      )
      self.refresh_all_user_badges(extra_user_ids=[user.userid])
      @plugin_kit.send_json(conn, 200, result.to_json())
    }

    // GET /api/subscriptions/:id
    (@http.RequestMethod::Get, 3, "subscriptions") => {
      drain_body(body_reader)
      let id = segs[2]
      let sub = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      let renewals = self.store.list_renewals(id)
      let logs = self.store.list_alert_logs(subscription_id=id, limit=20)
      let seats = self.store.list_seats(id)
      let price_history = self.store.list_price_history(id)
      let out : Map[String, Json] = Map([])
      out["subscription"] = sub.to_json()
      out["renewals"] = Json::array(renewals.map(r => r.to_json()))
      out["alertLogs"] = Json::array(logs.map(l => l.to_json()))
      out["seats"] = Json::array(seats.map(s => s.to_json()))
      out["priceHistory"] = Json::array(price_history.map(p => p.to_json()))
      out["canManage"] = Json::boolean(can_manage_subscription(user, sub))
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // PUT /api/subscriptions/:id
    (@http.RequestMethod::Put, 3, "subscriptions") => {
      let id = segs[2]
      let existing = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      if !can_manage_subscription(user, existing) {
        raise @plugin_kit.Forbidden("无权限修改他人的订阅记录")
      }
      let body = read_optional_json_object(body_reader)
      let input = parse_save_subscription_input(body, user)
      let updated = self.store.update_subscription(id, input)
      self.refresh_all_user_badges(
        extra_user_ids=[user.userid, existing.owner_id, updated.owner_id],
      )
      let out : Map[String, Json] = Map([])
      out["subscription"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // DELETE /api/subscriptions/:id
    (@http.RequestMethod::Delete, 3, "subscriptions") => {
      drain_body(body_reader)
      let id = segs[2]
      let existing = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      if !can_manage_subscription(user, existing) {
        raise @plugin_kit.Forbidden("无权限删除该订阅记录")
      }
      self.store.delete_subscription(id)
      self.refresh_all_user_badges(extra_user_ids=[user.userid, existing.owner_id])
      let out : Map[String, Json] = Map([])
      out["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // POST /api/subscriptions/:id/renew
    (@http.RequestMethod::Post, 4, "subscriptions") if segs[3] == "renew" => {
      let id = segs[2]
      let existing = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      if !can_manage_subscription(user, existing) {
        raise @plugin_kit.Forbidden("无权限登记该订阅的续费记录")
      }
      let body = read_optional_json_object(body_reader)
      let input = parse_record_renewal_input(body)
      let renewal_id = "ren-\{@plugin_kit.random_hex(6)}"
      let (updated_sub, renewal) = self.store.record_renewal(
        renewal_id,
        id,
        input,
        user,
      )
      self.refresh_all_user_badges(extra_user_ids=[user.userid, updated_sub.owner_id])
      let out : Map[String, Json] = Map([])
      out["subscription"] = updated_sub.to_json()
      out["renewal"] = renewal.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(out))
    }

    // POST /api/subscriptions/:id/status
    (@http.RequestMethod::Post, 4, "subscriptions") if segs[3] == "status" => {
      let id = segs[2]
      let existing = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      if !can_manage_subscription(user, existing) {
        raise @plugin_kit.Forbidden("无权限变更该订阅状态")
      }
      let body = read_optional_json_object(body_reader)
      let action = json_str(body, "action", "")
      let reason = json_str(body, "reason", "")
      let updated = self.store.change_subscription_status(id, action, reason~)
      self.refresh_all_user_badges(extra_user_ids=[user.userid, updated.owner_id])
      let out : Map[String, Json] = Map([])
      out["subscription"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // GET /api/subscriptions/:id/seats
    (@http.RequestMethod::Get, 4, "subscriptions") if segs[3] == "seats" => {
      drain_body(body_reader)
      let id = segs[2]
      let sub = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      let seats = self.store.list_seats(id)
      let out : Map[String, Json] = Map([])
      out["seats"] = Json::array(seats.map(s => s.to_json()))
      out["seatSummary"] = sub.seat_summary.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // POST /api/subscriptions/:id/seats
    (@http.RequestMethod::Post, 4, "subscriptions") if segs[3] == "seats" => {
      let id = segs[2]
      let existing = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      if !can_manage_subscription(user, existing) {
        raise @plugin_kit.Forbidden("无权限分配该订阅的席位")
      }
      let body = read_optional_json_object(body_reader)
      let input = parse_save_seat_input(body)
      let seat_id = "seat-\{@plugin_kit.random_hex(6)}"
      let created = self.store.create_seat(seat_id, id, input)
      let updated_sub = match self.store.get_subscription(id) {
        Some(s) => s
        None => existing
      }
      let out : Map[String, Json] = Map([])
      out["seat"] = created.to_json()
      out["subscription"] = updated_sub.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(out))
    }

    // PUT /api/subscriptions/:id/seats/:seatId
    (@http.RequestMethod::Put, 5, "subscriptions") if segs[3] == "seats" => {
      let id = segs[2]
      let seat_id = segs[4]
      let existing = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      if !can_manage_subscription(user, existing) {
        raise @plugin_kit.Forbidden("无权限更新该订阅的席位状态")
      }
      let body = read_optional_json_object(body_reader)
      let input = parse_save_seat_input(body)
      let updated = self.store.update_seat(id, seat_id, input)
      let updated_sub = match self.store.get_subscription(id) {
        Some(s) => s
        None => existing
      }
      let out : Map[String, Json] = Map([])
      out["seat"] = updated.to_json()
      out["subscription"] = updated_sub.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // DELETE /api/subscriptions/:id/seats/:seatId
    (@http.RequestMethod::Delete, 5, "subscriptions") if segs[3] == "seats" => {
      drain_body(body_reader)
      let id = segs[2]
      let seat_id = segs[4]
      let existing = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      if !can_manage_subscription(user, existing) {
        raise @plugin_kit.Forbidden("无权限删除该订阅的席位记录")
      }
      self.store.delete_seat(id, seat_id)
      let updated_sub = match self.store.get_subscription(id) {
        Some(s) => s
        None => existing
      }
      let out : Map[String, Json] = Map([])
      out["ok"] = Json::boolean(true)
      out["subscription"] = updated_sub.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // POST /api/subscriptions/:id/seats/:seatId/reclaim
    (@http.RequestMethod::Post, 6, "subscriptions") if segs[3] == "seats" &&
      segs[5] == "reclaim" => {
      let id = segs[2]
      let seat_id = segs[4]
      let existing = match self.store.get_subscription(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("订阅记录不存在")
      }
      if !can_manage_subscription(user, existing) {
        raise @plugin_kit.Forbidden("无权限回收该订阅的席位")
      }
      let body = read_optional_json_object(body_reader)
      let note = json_str(body, "note", "")
      let reclaimed = self.store.reclaim_seat(id, seat_id, note~)
      let updated_sub = match self.store.get_subscription(id) {
        Some(s) => s
        None => existing
      }
      let out : Map[String, Json] = Map([])
      out["seat"] = reclaimed.to_json()
      out["subscription"] = updated_sub.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // GET /api/budgets
    (@http.RequestMethod::Get, 2, "budgets") => {
      drain_body(body_reader)
      let today = today_iso_date()
      let all = self.store.list_all_subscriptions(today~)
      let settings = self.store.get_alert_settings()
      let budgets = self.store.list_department_budgets()
      let summary = compute_dashboard_summary(
        all,
        zombie_warning_days=settings.zombie_warning_days,
        budgets~,
      )
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(
        summary.department_budgets.map(b => b.to_json()),
      )
      out["rawBudgets"] = Json::array(budgets.map(b => b.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // PUT /api/budgets
    (@http.RequestMethod::Put, 2, "budgets") => {
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅订阅账单管理员可配置部门年度预算上限")
      }
      let body = read_optional_json_object(body_reader)
      let dept = json_str(body, "department", "")
      let annual_limit = json_double(body, "annualLimitCny", 0.0)
      let threshold = json_int(body, "warningThresholdPct", 85)
      let note = json_str(body, "note", "")
      let saved = self.store.upsert_department_budget(
        dept,
        annual_limit,
        threshold,
        note,
        user.userid,
      )
      let out : Map[String, Json] = Map([])
      out["budget"] = saved.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // POST /api/budgets/delete
    (@http.RequestMethod::Post, 3, "budgets") if segs[2] == "delete" => {
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅订阅账单管理员可删除部门预算配置")
      }
      let body = read_optional_json_object(body_reader)
      let dept = json_str(body, "department", "")
      self.store.delete_department_budget(dept)
      let out : Map[String, Json] = Map([])
      out["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // DELETE /api/budgets?department=...
    (@http.RequestMethod::Delete, 2, "budgets") => {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅订阅账单管理员可删除部门预算配置")
      }
      let dept = query.get("department").unwrap_or("")
      self.store.delete_department_budget(dept)
      let out : Map[String, Json] = Map([])
      out["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // GET /api/calendar?month=YYYY-MM
    (@http.RequestMethod::Get, 2, "calendar") => {
      drain_body(body_reader)
      let today = today_iso_date()
      let (year, month) = parse_year_month(
        query.get("month").unwrap_or(""),
        today,
      )
      let all = self.store.list_all_subscriptions(today~)
      let events = project_calendar_events_for_month(all, year, month, today)
      let mut month_total_cny = 0.0
      let mut auto_renew_cny = 0.0
      for ev in events {
        month_total_cny += ev.amount_cny
        if ev.auto_renew {
          auto_renew_cny += ev.amount_cny
        }
      }
      let ym_str = "\{year}-\{if month < 10 { "0" + month.to_string() } else { month.to_string() }}"
      let out : Map[String, Json] = Map([])
      out["month"] = Json::string(ym_str)
      out["year"] = Json::number(year.to_double())
      out["monthNumber"] = Json::number(month.to_double())
      out["daysInMonth"] = Json::number(days_in_month(year, month).to_double())
      out["firstWeekday"] = Json::number(
        @plugin_kit.utc_weekday_from_ymd(year, month, 1).to_double(),
      )
      out["monthTotalCny"] = Json::number(round_money(month_total_cny))
      out["autoRenewTotalCny"] = Json::number(round_money(auto_renew_cny))
      out["eventCount"] = Json::number(events.length().to_double())
      out["events"] = Json::array(events.map(e => e.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // GET /api/settings/alerts
    (@http.RequestMethod::Get, 3, "settings") if segs[2] == "alerts" => {
      drain_body(body_reader)
      let settings = self.store.get_alert_settings()
      let logs = self.store.list_alert_logs(limit=40)
      let out : Map[String, Json] = Map([])
      out["settings"] = settings.to_json()
      out["logs"] = Json::array(logs.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // PUT /api/settings/alerts
    (@http.RequestMethod::Put, 3, "settings") if segs[2] == "alerts" => {
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅订阅账单管理员可修改全局提醒规则")
      }
      let body = read_optional_json_object(body_reader)
      let cur = self.store.get_alert_settings()
      let enabled = json_bool(body, "enabled", cur.enabled)
      let notify_owner_dm = json_bool(body, "notifyOwnerDm", cur.notify_owner_dm)
      let notify_group = json_bool(body, "notifyGroup", cur.notify_group)
      let default_dialog_id = json_int(
        body,
        "defaultDialogId",
        cur.default_dialog_id,
      )
      let default_dialog_name = json_str(
        body,
        "defaultDialogName",
        cur.default_dialog_name,
      )
      let zombie_warning_days = json_int(
        body,
        "zombieWarningDays",
        cur.zombie_warning_days,
      )
      let tiers : Array[Int32] = match body.get("tiers") {
        Some(Array(arr)) => {
          let parsed : Array[Int32] = []
          for v in arr {
            match v {
              Number(n, ..) => {
                let iv = n.to_int()
                if iv > 0 && iv <= 365 && !parsed.contains(iv) {
                  parsed.push(iv)
                }
              }
              String(s) => {
                let iv = @string.parse_int(s.trim().to_owned()) catch {
                  _ => continue
                }
                if iv > 0 && iv <= 365 && !parsed.contains(iv) {
                  parsed.push(iv)
                }
              }
              _ => ()
            }
          }
          if parsed.is_empty() { cur.tiers } else { parsed }
        }
        _ => cur.tiers
      }
      let updated = self.store.update_alert_settings(
        enabled,
        tiers,
        notify_owner_dm,
        notify_group,
        default_dialog_id,
        default_dialog_name,
        zombie_warning_days,
      )
      let out : Map[String, Json] = Map([])
      out["settings"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // POST /api/alerts/scan
    (@http.RequestMethod::Post, 3, "alerts") if segs[2] == "scan" => {
      drain_body(body_reader)
      let otok = if user.token != "" { Some(user.token) } else { None }
      let res = self.run_alert_scan(operator_token=otok)
      let logs = self.store.list_alert_logs(limit=40)
      let out : Map[String, Json] = Map([])
      out["result"] = res.to_json()
      out["logs"] = Json::array(logs.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // POST /api/alerts/test
    (@http.RequestMethod::Post, 3, "alerts") if segs[2] == "test" => {
      drain_body(body_reader)
      let (delivered, message) = self.send_test_alert(user)
      let logs = self.store.list_alert_logs(limit=40)
      let out : Map[String, Json] = Map([])
      out["delivered"] = Json::boolean(delivered)
      out["message"] = Json::string(message)
      out["logs"] = Json::array(logs.map(l => l.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // GET /api/departments
    (@http.RequestMethod::Get, 2, "departments") => {
      drain_body(body_reader)
      let otok = if user.token != "" { Some(user.token) } else { None }
      let org_depts = self.list_departments(otok)
      let all_subs = self.store.list_all_subscriptions()
      let existing_names = collect_distinct_departments(all_subs)
      let out : Map[String, Json] = Map([])
      out["departments"] = Json::array(org_depts.map(d => d.to_json()))
      out["existingNames"] = Json::array(
        existing_names.map(s => Json::string(s)),
      )
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // POST /api/uploads
    (@http.RequestMethod::Post, 2, "uploads") => {
      let ct = req.headers
        .get(@http.CaseInsensitiveString("content-type"))
        .unwrap_or("")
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
      let part = match file_part {
        Some(p) => p
        None => raise @plugin_kit.BadRequest("FILE_REQUIRED", "请上传凭证文件")
      }
      let orig_name = part.filename.unwrap_or("receipt.bin")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          part.content_type,
          part.data,
          allowed_exts=[".jpg", ".jpeg", ".png", ".webp", ".pdf"],
          max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        ) {
        Ok(v) => v
        Err(e) => raise e
      }
      let file_id = "upl-\{@plugin_kit.random_hex(8)}"
      let storage_path = "\{self.config.uploads_dir}/\{file_id}\{validated.ext}"
      @fs.write_file(storage_path, part.data) catch {
        e =>
          raise @plugin_kit.Internal(
            "保存凭证文件失败: \{@debug.to_string(e)}",
          )
      }
      let rec : UploadedFile = {
        id: file_id,
        filename: validated.filename,
        ext: validated.ext,
        mime: validated.content_type,
        size: validated.size,
        is_image: is_image_upload(validated.ext, validated.content_type),
        storage_path,
        uploaded_by: user.userid,
        created_at: @plugin_kit.now_iso(),
      }
      self.store.save_upload(rec)
      let out : Map[String, Json] = Map([])
      out["file"] = rec.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(out))
    }

    // POST /api/uploads/:id/link
    (@http.RequestMethod::Post, 4, "uploads") if segs[3] == "link" => {
      let id = segs[2]
      let body = read_optional_json_object(body_reader)
      let inline = json_bool(body, "inline", false)
      let file = match self.store.get_upload(id) {
        Some(f) => f
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      let safe_inline = inline && @plugin_kit.is_safe_inline_mime(file.mime)
      let token = self.downloads.create_file(
        file.filename,
        file.storage_path,
        mime=file.mime,
        inline=safe_inline,
      )
      let out : Map[String, Json] = Map([])
      out["token"] = Json::string(token)
      out["url"] = Json::string("/apps/subscriptions/api/downloads/\{token}")
      out["expiresInSeconds"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    // POST /api/exports
    (@http.RequestMethod::Post, 2, "exports") => {
      let body = read_optional_json_object(
        body_reader,
        max_bytes=12 * 1024 * 1024,
      )
      let filename = @plugin_kit.sanitize_filename(
        json_str(body, "filename", "subscriptions-export.xlsx"),
        fallback="subscriptions-export.xlsx",
      )
      let mime = json_str(
        body,
        "mime",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      )
      let b64 = json_str(body, "base64", "")
      if b64 == "" {
        raise @plugin_kit.BadRequest("EMPTY_EXPORT", "导出文件内容不能为空")
      }
      let token = self.downloads.create_base64(
        filename,
        b64,
        mime~,
        inline=false,
      )
      let out : Map[String, Json] = Map([])
      out["token"] = Json::string(token)
      out["url"] = Json::string("/apps/subscriptions/api/downloads/\{token}")
      out["expiresInSeconds"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(out))
    }

    _ => raise @plugin_kit.NotFound("接口不存在")
  }
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    e => println("[subscriptions] server stopped: \{e}")
  }
}
